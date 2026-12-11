import AppKit
import SwiftUI

/// The app's window: the first-launch setup, then Settings (wallpaper gallery,
/// motion, general, account, Pro). While it's open the app shows in the Dock and
/// ⌘-Tab like any other app; closed, it goes back to living in the menu bar.
@MainActor
final class MainWindow: NSObject, NSWindowDelegate {
    private var window: NSWindow?
    private let model: AppModel

    init(model: AppModel) {
        self.model = model
    }

    var isVisible: Bool { window?.isVisible == true }
    var nsWindow: NSWindow? { window }

    func show(page: AppModel.Page? = nil) {
        if let page {
            if model.onboarding { model.pageAfterSetup = page } else { model.page = page }
        }
        let window = window ?? makeWindow()
        self.window = window
        NSApp.setActivationPolicy(.regular)
        NSApp.activate(ignoringOtherApps: true)
        if !window.isVisible { window.center() }
        window.makeKeyAndOrderFront(nil)
    }

    private func makeWindow() -> NSWindow {
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 960, height: 680),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered, defer: false)
        window.title = "mac3D Wallpaper"
        window.titlebarAppearsTransparent = true
        window.isReleasedWhenClosed = false
        window.setFrameAutosaveName("mac3D Wallpaper main window")
        window.contentMinSize = NSSize(width: 820, height: 580)
        window.contentView = NSHostingView(rootView: RootView(model: model))
        window.delegate = self
        return window
    }

    func windowWillClose(_ notification: Notification) {
        Self.backToMenuBarIfNoWindows()
    }

    /// Back to a menu bar app (no Dock icon) once no window of the app is open,
    /// so a checkout or a bank's page left open can still be found with ⌘-Tab.
    static func backToMenuBarIfNoWindows() {
        DispatchQueue.main.async {
            // Titled windows: not the wallpapers (borderless) or the menu bar icon.
            let open = NSApp.windows.contains { $0.isVisible && $0.styleMask.contains(.titled) }
            if !open { NSApp.setActivationPolicy(.accessory) }
        }
    }
}
