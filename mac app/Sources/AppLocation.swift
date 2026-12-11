import AppKit

/// Where this copy of the app runs from, and getting it into Applications.
///
/// Opened straight from the disk image, the app runs from a read-only volume,
/// or (downloaded, so quarantined) from a random "App Translocation" folder
/// that macOS makes for it. Either way it stops working once the disk image
/// is ejected, and can't open at login, so it offers to move itself.
@MainActor
enum AppLocation {
    /// `MAC3D_APPLICATIONS_DIR` (tests): move there instead, and
    /// `MAC3D_MOVE_ANSWER=move|later` answers the question without showing it.
    static let applicationsFolder = URL(fileURLWithPath: ProcessInfo.processInfo.environment["MAC3D_APPLICATIONS_DIR"]
                                            ?? "/Applications", isDirectory: true)

    /// This copy is in a place it can't stay: a disk image or a translocation.
    static var isTemporary: Bool { isTemporary(Bundle.main.bundleURL) }

    static func isTemporary(_ bundle: URL) -> Bool {
        if bundle.path.contains("/AppTranslocation/") { return true }
        return (try? bundle.resourceValues(forKeys: [.volumeIsReadOnlyKey]))?.volumeIsReadOnly == true
    }

    /// The bundle as the person sees it: for a translocated app, its real
    /// place (usually in the disk image), not the translocation folder.
    static var originalBundleURL: URL {
        let url = Bundle.main.bundleURL
        guard url.path.contains("/AppTranslocation/"),
              let original = translocationOriginal(url) else { return url }
        return original
    }

    /// Security.framework's SecTranslocateCreateOriginalPathForURL (macOS 10.12+;
    /// exported but not in a public header, so looked up at run time).
    private static func translocationOriginal(_ url: URL) -> URL? {
        typealias Fn = @convention(c) (CFURL, UnsafeMutablePointer<Unmanaged<CFError>?>?) -> Unmanaged<CFURL>?
        guard let lib = dlopen("/System/Library/Frameworks/Security.framework/Security", RTLD_LAZY),
              let sym = dlsym(lib, "SecTranslocateCreateOriginalPathForURL") else { return nil }
        let fn = unsafeBitCast(sym, to: Fn.self)
        return fn(url as CFURL, nil)?.takeRetainedValue() as URL?
    }

    // MARK: Move to Applications

    /// Asks to move a copy that runs from the disk image into Applications.
    /// Returns true when the app is moving (and this copy is about to quit).
    static func offerMove() -> Bool {
        guard isTemporary, !UserDefaults.standard.bool(forKey: "skipMoveToApplications") else { return false }
        NSApp.setActivationPolicy(.regular)
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "Move mac3D Wallpaper to Applications?"
        alert.informativeText = "It’s running from the disk image, so it stops when the disk image is ejected and can’t open at login. In Applications it keeps your wallpaper running."
        alert.addButton(withTitle: "Move to Applications")
        alert.addButton(withTitle: "Not Now")
        alert.showsSuppressionButton = true
        alert.suppressionButton?.title = "Don’t ask again"
        let answer: NSApplication.ModalResponse
        switch ProcessInfo.processInfo.environment["MAC3D_MOVE_ANSWER"] {
        case "move": answer = .alertFirstButtonReturn
        case "later": answer = .alertSecondButtonReturn
        default: answer = alert.runModal()
        }
        if alert.suppressionButton?.state == .on { UserDefaults.standard.set(true, forKey: "skipMoveToApplications") }
        guard answer == .alertFirstButtonReturn else { return false }
        do {
            try moveToApplications()
            return true
        } catch {
            let failed = NSAlert()
            failed.messageText = "Couldn’t move mac3D Wallpaper"
            failed.informativeText = "\(error.localizedDescription)\n\nDrag mac3D Wallpaper from the disk image onto the Applications folder, then open it from there."
            failed.runModal()
            NSWorkspace.shared.activateFileViewerSelecting([originalBundleURL])
            return false
        }
    }

    /// Copies the app into Applications (an older copy there goes to the
    /// Trash), opens the new copy and quits this one.
    private static func moveToApplications() throws {
        let source = originalBundleURL
        let fm = FileManager.default
        let target = applicationsFolder.appendingPathComponent(source.lastPathComponent)
        let staging = applicationsFolder.appendingPathComponent(".\(source.lastPathComponent).moving")
        try? fm.removeItem(at: staging)
        // Copy first, under another name, so a failure leaves the old copy alone.
        try fm.copyItem(at: source, to: staging)
        if fm.fileExists(atPath: target.path) {
            for app in NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "")
            where app != .current && app.bundleURL?.standardizedFileURL == target.standardizedFileURL {
                app.terminate()
            }
            do {
                try fm.trashItem(at: target, resultingItemURL: nil)
            } catch {
                try? fm.removeItem(at: staging)
                throw error
            }
        }
        try fm.moveItem(at: staging, to: target)
        relaunch(target)
    }

    private static func relaunch(_ app: URL) {
        let config = NSWorkspace.OpenConfiguration()
        config.createsNewApplicationInstance = true
        NSWorkspace.shared.openApplication(at: app, configuration: config) { _, error in
            DispatchQueue.main.async {
                if let error {
                    NSLog("[mac3d] couldn't open %@: %@", app.path, error.localizedDescription)
                    NSWorkspace.shared.activateFileViewerSelecting([app])
                }
                NSApp.terminate(nil)
            }
        }
    }

    // MARK: One copy at a time

    /// Another copy of mac3D is already running: say one opened from the disk
    /// image and one from Applications, or the old version after an update.
    /// The newer or properly installed one stays; otherwise this one hands
    /// over (the running copy shows its window, as when opened again) and quits.
    /// Returns true when this copy should quit.
    static func handOffToRunningCopy() -> Bool {
        let me = NSRunningApplication.current
        let others = NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "")
            .filter { $0 != me && !$0.isTerminated }
        guard let other = others.first else { return false }
        let mine = Bundle.main.bundleURL.standardizedFileURL
        let theirs = other.bundleURL?.standardizedFileURL
        let myBuild = Int(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "") ?? 0
        let theirBuild = theirs.flatMap { Bundle(url: $0)?.infoDictionary?["CFBundleVersion"] as? String }.flatMap(Int.init) ?? 0
        let replaceThem = theirs == nil
            || theirs == mine // the bundle was replaced on disk while the old one ran
            || (isTemporary(theirs!) && !isTemporary)
            || myBuild > theirBuild
        if replaceThem {
            NSLog("[mac3d] another copy is running (%@): quitting it", theirs?.path ?? "?")
            others.forEach { $0.terminate() }
            return false
        }
        NSLog("[mac3d] already running from %@: showing that copy", theirs!.path)
        NSWorkspace.shared.openApplication(at: theirs!, configuration: NSWorkspace.OpenConfiguration()) { _, _ in
            DispatchQueue.main.async { NSApp.terminate(nil) }
        }
        return true
    }
}
