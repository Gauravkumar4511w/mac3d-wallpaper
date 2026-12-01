import AppKit
import SystemConfiguration

/// mac3D Wallpaper Pro: a one-time purchase through Dodo Payments, which takes
/// the payment and emails the buyer a license key. This Mac activates the key
/// with Dodo's public license API (no secret key involved), remembers the
/// activation, and checks it about once a day. Offline, Pro stays on.
///
/// The product comes from `pro.json` (the landing page's `src/pro.json`,
/// bundled by build.sh). With no product id in it, Pro isn't on sale and the
/// Pro page says it's coming.
struct ProConfig: Decodable {
    let productId: String
    let testMode: Bool
    let price: String
    let macs: Int

    var api: URL { URL(string: testMode ? "https://test.dodopayments.com" : "https://live.dodopayments.com")! }

    /// Dodo's hosted checkout. Afterwards it sends the buyer to the site, which
    /// shows their key and a link that opens this app with it.
    var checkout: URL {
        let host = testMode ? "https://test.checkout.dodopayments.com" : "https://checkout.dodopayments.com"
        let id = productId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? productId
        var url = URLComponents(string: "\(host)/buy/\(id)")!
        url.queryItems = [.init(name: "quantity", value: "1"), .init(name: "redirect_url", value: "https://mac3dwallpaper.com/")]
        return url.url!
    }

    static let current: ProConfig? = {
        let url = ProcessInfo.processInfo.environment["MAC3D_PRO_CONFIG"].map { URL(fileURLWithPath: $0) }
            ?? Bundle.main.url(forResource: "pro", withExtension: "json")
        guard let url, let data = try? Data(contentsOf: url),
              let config = try? JSONDecoder().decode(ProConfig.self, from: data), !config.productId.isEmpty
        else { return nil }
        return config
    }()
}

@MainActor
final class License: ObservableObject {
    /// This Mac's activation of a key.
    struct Activation: Codable, Equatable {
        var key: String
        var instanceID: String
        var email: String
        var activatedAt: Date
        var checkedAt: Date
        var testMode: Bool
    }

    enum State: Equatable {
        case unavailable // Pro isn't on sale in this build
        case free
        case activating
        case pro(Activation)
    }

    @Published private(set) var state: State
    @Published private(set) var deactivating = false
    @Published var error: String?
    /// The Pro page's key field (this toolchain has no SwiftUI @State).
    @Published var keyInput = ""

    let config = ProConfig.current
    private var timer: Timer?

    init() {
        if let config {
            // An activation made with a test-mode product means nothing to a live build, and vice versa.
            if let saved = Self.load(), saved.testMode == config.testMode { state = .pro(saved) } else { state = .free }
        } else {
            state = .unavailable
        }
    }

    var isPro: Bool { if case .pro = state { true } else { false } }
    var macs: Int { config?.macs ?? 3 }
    var price: String { config?.price ?? "" }

    /// At launch: check the license if it's due, then about once a day.
    func start() {
        guard config != nil, timer == nil else { return }
        checkIfDue(after: 12 * 3600)
        let timer = Timer(timeInterval: 3600, repeats: true) { _ in
            MainActor.assumeIsolated { self.checkIfDue(after: 24 * 3600) }
        }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    func openCheckout() {
        guard let config else { return }
        NSWorkspace.shared.open(config.checkout)
    }

    // MARK: Activate / deactivate

    func activate(_ key: String? = nil) {
        guard let config, state == .free else { return }
        let key = (key ?? keyInput).trimmingCharacters(in: .whitespacesAndNewlines)
        keyInput = key
        guard !key.isEmpty else {
            error = "Paste the license key from your email first."
            return
        }
        error = nil
        state = .activating
        Task {
            do {
                let (status, body) = try await post(config, "licenses/activate", ["license_key": key, "name": Self.macName])
                guard (200..<300).contains(status) else { throw LicenseError.http(status, body) }
                guard let instance = body["id"] as? String else {
                    throw LicenseError.message("Dodo Payments sent a reply this version doesn’t understand. Try again in a moment.")
                }
                // The license API is shared by every Dodo seller: make sure the key is for this product.
                let product = (body["product"] as? [String: Any])?["product_id"] as? String ?? body["product_id"] as? String
                guard product == config.productId else {
                    _ = try? await post(config, "licenses/deactivate", ["license_key": key, "license_key_instance_id": instance])
                    throw LicenseError.message("That key is for a different product, not mac3D Wallpaper Pro.")
                }
                let email = (body["customer"] as? [String: Any])?["email"] as? String ?? ""
                let activation = Activation(key: key, instanceID: instance, email: email, activatedAt: Date(),
                                            checkedAt: Date(), testMode: config.testMode)
                Self.save(activation)
                keyInput = ""
                state = .pro(activation)
            } catch {
                state = .free
                self.error = Self.describe(error, activating: true, macs: config.macs)
            }
        }
    }

    /// Frees this Mac's activation, so the key can be used on another Mac.
    func deactivate() {
        guard let config, case let .pro(activation) = state, !deactivating else { return }
        deactivating = true
        error = nil
        Task {
            defer { deactivating = false }
            do {
                let (status, body) = try await post(config, "licenses/deactivate", [
                    "license_key": activation.key, "license_key_instance_id": activation.instanceID,
                ])
                // 403/404: Dodo no longer has this activation (or key), so there's nothing left to free.
                guard (200..<300).contains(status) || status == 403 || status == 404 else { throw LicenseError.http(status, body) }
                Self.save(nil)
                state = .free
            } catch {
                self.error = "Couldn’t deactivate: \(Self.describe(error, activating: false, macs: config.macs))"
            }
        }
    }

    // MARK: Daily check

    private func checkIfDue(after interval: TimeInterval) {
        guard case let .pro(activation) = state, -activation.checkedAt.timeIntervalSinceNow > interval else { return }
        Task { await validate() }
    }

    /// Asks Dodo whether this activation is still good. Only a clear "no"
    /// turns Pro off; offline, rate-limited or server trouble keeps it on.
    func validate() async {
        guard let config, case let .pro(activation) = state else { return }
        guard let reply = try? await post(config, "licenses/validate", [
            "license_key": activation.key, "license_key_instance_id": activation.instanceID,
        ]) else { return }
        let (status, body) = reply
        // still the same activation? (it may have been deactivated meanwhile)
        guard case let .pro(current) = state, current.instanceID == activation.instanceID else { return }
        if status == 200, let valid = body["valid"] as? Bool {
            if valid {
                var checked = current
                checked.checkedAt = Date()
                Self.save(checked)
                state = .pro(checked)
            } else {
                revoke()
            }
        } else if status == 404 {
            revoke()
        }
    }

    private func revoke() {
        Self.save(nil)
        state = .free
        error = "Pro was turned off on this Mac: its license is no longer active (it was deactivated, refunded or disabled). If that’s a mistake, activate your key again."
    }

    // MARK: HTTP

    private func post(_ config: ProConfig, _ path: String, _ body: [String: String]) async throws -> (Int, [String: Any]) {
        var request = URLRequest(url: config.api.appendingPathComponent(path))
        request.httpMethod = "POST"
        request.timeoutInterval = 20
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await URLSession.shared.data(for: request)
        let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        return ((response as? HTTPURLResponse)?.statusCode ?? 0, object)
    }

    private static func describe(_ error: Error, activating: Bool, macs: Int) -> String {
        switch error {
        case let LicenseError.message(text):
            return text
        case let LicenseError.http(status, body):
            switch (status, body["code"] as? String) {
            case (_, "LICENSE_KEY_LIMIT_REACHED"?) where activating, (422, _) where activating:
                return "This key is already active on \(macs) Macs. Deactivate it on one of them (mac3D Wallpaper → Pro), then try again."
            case (_, "INACTIVE_LICENSE_KEY"?),
                 (403, _) where activating:
                return "This key isn’t active any more — it may have been refunded or disabled."
            case (404, _) where activating:
                return "That key wasn’t found. Check it matches the one in your email from Dodo Payments."
            case (429, _):
                return "Too many tries. Wait a minute, then try again."
            default:
                return "Dodo Payments had a problem (error \(status)). Try again in a moment."
            }
        default:
            if let code = (error as? URLError)?.code, [URLError.Code.notConnectedToInternet, .networkConnectionLost, .dataNotAllowed].contains(code) {
                return "You’re offline. Connect to the internet and try again."
            }
            return error.localizedDescription
        }
    }

    /// The name this Mac shows under the key in Dodo's customer portal.
    private static var macName: String {
        (SCDynamicStoreCopyComputerName(nil, nil) as String?) ?? Host.current().localizedName ?? "Mac"
    }

    // MARK: Saved activation (Application Support, readable only by you)

    private static var file: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("mac3D Wallpaper", isDirectory: true)
            .appendingPathComponent("license.json")
    }

    private static func load() -> Activation? {
        guard let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(Activation.self, from: data)
    }

    private static func save(_ activation: Activation?) {
        guard let activation, let data = try? JSONEncoder().encode(activation) else {
            try? FileManager.default.removeItem(at: file)
            return
        }
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: file, options: .atomic)
        try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    }

    // MARK: --render-ui

    /// Shows a sample active license (not saved, nothing sent), for screenshots.
    func previewActive() {
        state = .pro(Activation(key: "A1B2C3D4-E5F6-7890-ABCD-EF1234567890", instanceID: "lki_preview",
                                email: "you@example.com", activatedAt: Date(), checkedAt: Date(),
                                testMode: config?.testMode ?? false))
        error = nil
    }
}

enum LicenseError: Error {
    case message(String)
    case http(Int, [String: Any])
}
