import AppKit
@preconcurrency import AVFoundation
import CoreImage
import VideoToolbox

/// The worlds' video loops for the Lock Screen. The site renders every world to
/// an 8-second seamless loop (landing-page/scripts/render-media.mjs →
/// media/<id>/hd.mp4, 1920×1200, no clock); the app downloads the one it needs
/// once and keeps it in Caches.
enum LockMedia {
    /// ~/Library/Application Support/mac3D Wallpaper/LockScreen
    static let support: URL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("mac3D Wallpaper/LockScreen", isDirectory: true)
    static let cache: URL = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("com.mac3d.wallpaper/LockScreen", isDirectory: true)

    enum Failure: LocalizedError {
        case missing(String)
        case offline
        case server(Int)

        var errorDescription: String? {
            switch self {
            case let .missing(id): "There’s no Lock Screen video for “\(id)” yet."
            case .offline: "You’re offline. The Lock Screen needs the internet once per world to download its video."
            case let .server(status): "mac3dwallpaper.com had a problem (error \(status)). Try again in a moment."
            }
        }
    }

    /// The world's loop, downloaded if it isn't cached (or is a month old).
    static func source(for id: String) async throws -> URL {
        let file = cache.appendingPathComponent("\(id).mp4")
        let fm = FileManager.default
        if let date = (try? fm.attributesOfItem(atPath: file.path))?[.modificationDate] as? Date,
           -date.timeIntervalSinceNow < 30 * 86400 {
            return file
        }
        let url = ProConfig.site.appendingPathComponent("media/\(id)/hd.mp4")
        var request = URLRequest(url: url)
        request.timeoutInterval = 60
        do {
            let (temp, response) = try await URLSession.shared.download(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            let type = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Type") ?? ""
            guard status == 200, type.hasPrefix("video/") else {
                try? fm.removeItem(at: temp)
                if status == 404 || (status == 200 && !type.hasPrefix("video/")) { throw Failure.missing(id) }
                throw Failure.server(status)
            }
            try fm.createDirectory(at: cache, withIntermediateDirectories: true)
            if fm.fileExists(atPath: file.path) { _ = try fm.replaceItemAt(file, withItemAt: temp) } else { try fm.moveItem(at: temp, to: file) }
            return file
        } catch let error as URLError {
            // Offline with an old copy: the old copy will do.
            if fm.fileExists(atPath: file.path) { return file }
            if [.notConnectedToInternet, .networkConnectionLost, .dataNotAllowed, .timedOut, .cannotFindHost].contains(error.code) {
                throw Failure.offline
            }
            throw error
        }
    }
}

/// Draws the Lock Screen video: the world's loop, filled to the display's shape,
/// with the widgets on frosted glass, encoded as HEVC (what the wallpaper
/// service plays best). The 8-second loop repeats to about half a minute, so the
/// Lock Screen and screen saver don't restart it every few seconds.
final class LockVideoRenderer: @unchecked Sendable {
    struct Job: @unchecked Sendable {
        var source: URL
        var output: URL
        /// Output size in pixels (even numbers).
        var size: CGSize
        /// The widgets (transparent), drawn at `size`.
        var overlay: CGImage?
        /// Where the frosted glass goes (opaque where a card is), at `size`.
        var glass: CGImage?
        /// The glass blur radius in output pixels.
        var blur: CGFloat
        var minimumSeconds: Double = 30
    }

    enum Failure: LocalizedError {
        case unreadable
        case encoder(String)
        case cancelled

        var errorDescription: String? {
            switch self {
            case .unreadable: "The world’s video couldn’t be read."
            case let .encoder(why): "The Lock Screen video couldn’t be made (\(why))."
            case .cancelled: "Cancelled."
            }
        }
    }

    private let lock = NSLock()
    private var _cancelled = false
    var isCancelled: Bool { lock.withLock { _cancelled } }
    func cancel() { lock.withLock { _cancelled = true } }

    private let context = CIContext(options: [.cacheIntermediates: false, .name: "mac3d.lockscreen"])

    /// Renders the video; returns a PNG of its first frame (for the wallpaper picker).
    func render(_ job: Job) async throws -> Data {
        let asset = AVURLAsset(url: job.source)
        guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw Failure.unreadable }
        let duration = try await asset.load(.duration).seconds
        var fps = Double(try await track.load(.nominalFrameRate))
        if !(fps > 1 && fps < 121) { fps = 30 }
        guard duration > 0.5 else { throw Failure.unreadable }
        let passes = max(1, Int((job.minimumSeconds / duration).rounded(.up)))

        // HEVC Main 10 (as Apple's own aerials), then plain HEVC, then H.264.
        let attempts: [(AVVideoCodecType, String?)] = [
            (.hevc, kVTProfileLevel_HEVC_Main10_AutoLevel as String),
            (.hevc, kVTProfileLevel_HEVC_Main_AutoLevel as String),
            (.h264, AVVideoProfileLevelH264HighAutoLevel),
        ]
        // The encode loop blocks while the encoder catches up, so it runs on its
        // own queue rather than Swift's shared threads.
        return try await withCheckedThrowingContinuation { done in
            DispatchQueue.global(qos: .utility).async {
                var lastError: Error = Failure.encoder("no encoder")
                for (codec, profile) in attempts {
                    try? FileManager.default.removeItem(at: job.output)
                    do {
                        let png = try self.encode(job, asset: asset, track: track, fps: fps, passes: passes, codec: codec, profile: profile)
                        return done.resume(returning: png)
                    } catch Failure.cancelled {
                        return done.resume(throwing: Failure.cancelled)
                    } catch {
                        lastError = error
                        NSLog("[mac3d] lock screen: %@ %@ failed: %@", codec.rawValue, profile ?? "", error.localizedDescription)
                    }
                }
                done.resume(throwing: lastError)
            }
        }
    }

    private func encode(_ job: Job, asset: AVAsset, track: AVAssetTrack, fps: Double, passes: Int,
                        codec: AVVideoCodecType, profile: String?) throws -> Data {
        let width = Int(job.size.width), height = Int(job.size.height)
        let writer = try AVAssetWriter(outputURL: job.output, fileType: .mov)
        var compression: [String: Any] = [
            AVVideoAverageBitRateKey: Int(Double(width * height) * fps * 0.085),
            AVVideoExpectedSourceFrameRateKey: Int(fps.rounded()),
            AVVideoMaxKeyFrameIntervalKey: Int(fps.rounded()) * 2,
        ]
        if let profile { compression[AVVideoProfileLevelKey] = profile }
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: codec,
            AVVideoWidthKey: width,
            AVVideoHeightKey: height,
            AVVideoCompressionPropertiesKey: compression,
            AVVideoColorPropertiesKey: [
                AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
            ],
        ])
        input.expectsMediaDataInRealTime = false
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: width,
            kCVPixelBufferHeightKey as String: height,
            kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any](),
            kCVPixelBufferMetalCompatibilityKey as String: true,
        ])
        guard writer.canAdd(input) else { throw Failure.encoder("the encoder refused the settings") }
        writer.add(input)
        guard writer.startWriting() else { throw Failure.encoder(writer.error?.localizedDescription ?? "couldn’t start") }
        writer.startSession(atSourceTime: .zero)

        let extent = CGRect(x: 0, y: 0, width: width, height: height)
        let overlay = job.overlay.map { Self.fit(CIImage(cgImage: $0), to: extent) }
        let glass = job.glass.map { Self.fit(CIImage(cgImage: $0), to: extent) }
        let space = CGColorSpace(name: CGColorSpace.itur_709) ?? CGColorSpaceCreateDeviceRGB()
        var thumbnail: Data?
        var frame: Int64 = 0
        let timescale = CMTimeScale((fps * 100).rounded())
        let step = CMTimeValue(100)

        for _ in 0..<passes {
            let reader = try AVAssetReader(asset: asset)
            let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
                kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
            ])
            output.alwaysCopiesSampleData = false
            reader.add(output)
            guard reader.startReading() else { throw Failure.unreadable }
            while let sample = output.copyNextSampleBuffer() {
                if isCancelled { reader.cancelReading(); writer.cancelWriting(); throw Failure.cancelled }
                guard let source = CMSampleBufferGetImageBuffer(sample) else { continue }
                var image = Self.fit(CIImage(cvPixelBuffer: source), to: extent)
                if let glass {
                    // Frosted glass: the frame, blurred and a little darker and richer,
                    // shown only inside the cards.
                    let small = image.transformed(by: CGAffineTransform(scaleX: 0.25, y: 0.25))
                    let blurred = small.clampedToExtent()
                        .applyingGaussianBlur(sigma: Double(job.blur) * 0.25)
                        .transformed(by: CGAffineTransform(scaleX: 4, y: 4))
                        .cropped(to: extent)
                        .applyingFilter("CIColorControls", parameters: [
                            kCIInputSaturationKey: 1.3, kCIInputBrightnessKey: -0.13, kCIInputContrastKey: 0.94,
                        ])
                    image = blurred.applyingFilter("CIBlendWithAlphaMask", parameters: [
                        kCIInputBackgroundImageKey: image, kCIInputMaskImageKey: glass,
                    ])
                }
                if let overlay { image = overlay.composited(over: image) }

                while !input.isReadyForMoreMediaData {
                    if isCancelled { reader.cancelReading(); writer.cancelWriting(); throw Failure.cancelled }
                    if writer.status == .failed { throw Failure.encoder(writer.error?.localizedDescription ?? "failed") }
                    usleep(2000)
                }
                guard let pool = adaptor.pixelBufferPool else { throw Failure.encoder(writer.error?.localizedDescription ?? "no buffers") }
                var buffer: CVPixelBuffer?
                CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer)
                guard let buffer else { throw Failure.encoder("out of memory") }
                CVBufferSetAttachment(buffer, kCVImageBufferColorPrimariesKey, kCVImageBufferColorPrimaries_ITU_R_709_2, .shouldPropagate)
                CVBufferSetAttachment(buffer, kCVImageBufferTransferFunctionKey, kCVImageBufferTransferFunction_ITU_R_709_2, .shouldPropagate)
                CVBufferSetAttachment(buffer, kCVImageBufferYCbCrMatrixKey, kCVImageBufferYCbCrMatrix_ITU_R_709_2, .shouldPropagate)
                context.render(image, to: buffer, bounds: extent, colorSpace: space)
                if thumbnail == nil { thumbnail = Self.png(image, context: context, width: 900) }
                guard adaptor.append(buffer, withPresentationTime: CMTime(value: frame * step, timescale: timescale)) else {
                    throw Failure.encoder(writer.error?.localizedDescription ?? "a frame was refused")
                }
                frame += 1
            }
            if reader.status == .failed { throw Failure.unreadable }
        }
        input.markAsFinished()
        writer.endSession(atSourceTime: CMTime(value: frame * step, timescale: timescale))
        let done = DispatchSemaphore(value: 0)
        writer.finishWriting { done.signal() }
        done.wait()
        guard writer.status == .completed, frame > 0 else {
            throw Failure.encoder(writer.error?.localizedDescription ?? "unfinished")
        }
        return thumbnail ?? Data()
    }

    /// Scales and centres an image to fill `extent` (cropping the overflow).
    static func fit(_ image: CIImage, to extent: CGRect) -> CIImage {
        let e = image.extent
        guard e.width > 0, e.height > 0 else { return image }
        if abs(e.width - extent.width) < 1, abs(e.height - extent.height) < 1, e.origin == .zero { return image }
        let s = max(extent.width / e.width, extent.height / e.height)
        let scaled = image.transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY).scaledBy(x: s, y: s))
        let dx = (extent.width - e.width * s) / 2, dy = (extent.height - e.height * s) / 2
        return scaled.transformed(by: CGAffineTransform(translationX: dx, y: dy)).cropped(to: extent)
    }

    private static func png(_ image: CIImage, context: CIContext, width: CGFloat) -> Data? {
        let s = width / image.extent.width
        let small = image.transformed(by: CGAffineTransform(scaleX: s, y: s))
        guard let cg = context.createCGImage(small, from: small.extent.integral) else { return nil }
        return NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:])
    }
}
