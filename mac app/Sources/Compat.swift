// What the app needs from macOS 13 and later, with a way to do it on macOS 12
// (Monterey, the newest macOS for many 2015–2016 Macs).
import AppKit
import ServiceManagement
import SwiftUI

extension View {
    /// System Settings-style grouped form (macOS 13+); the plain form before.
    @ViewBuilder func groupedForm() -> some View {
        if #available(macOS 13, *) { formStyle(.grouped) } else { padding(.horizontal, 20).padding(.vertical, 12) }
    }

    /// Lets the window's own background show through a form (macOS 13+).
    @ViewBuilder func clearScrollBackground() -> some View {
        if #available(macOS 13, *) { scrollContentBackground(.hidden) } else { self }
    }
}

/// Label–value rows: a Grid on macOS 13+, aligned stacks before.
struct InfoRows: View {
    struct Row {
        let label: String
        let value: AnyView
        init<V: View>(_ label: String, @ViewBuilder value: () -> V) {
            self.label = label
            self.value = AnyView(value())
        }
    }

    let rows: [Row]

    var body: some View {
        if #available(macOS 13, *) {
            Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 8) {
                ForEach(rows.indices, id: \.self) { i in
                    GridRow {
                        Text(rows[i].label).foregroundStyle(.secondary)
                        rows[i].value
                    }
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(rows.indices, id: \.self) { i in
                    HStack(alignment: .firstTextBaseline, spacing: 16) {
                        Text(rows[i].label).foregroundStyle(.secondary).frame(width: 76, alignment: .leading)
                        rows[i].value
                    }
                }
            }
        }
    }
}

extension Locale {
    /// The Mac is set to India (its region).
    var isIndia: Bool {
        if #available(macOS 13, *) { return region?.identifier == "IN" }
        return regionCode == "IN"
    }

    /// Temperatures in °F (the US measurement system).
    var usesFahrenheit: Bool {
        if #available(macOS 13, *) { return measurementSystem == .us }
        return (self as NSLocale).object(forKey: .measurementSystem) as? String == "U.S."
    }
}

/// Open at Login. macOS 13+ registers the app as a login item (System Settings
/// → General → Login Items). macOS 12 has no API for that without a helper app,
/// so there it's a LaunchAgent that opens the app with `--launched-at-login`.
@MainActor
enum LoginItem {
    static let launchedAtLoginArgument = "--launched-at-login"

    static var isEnabled: Bool {
        if #available(macOS 13, *) { return SMAppService.mainApp.status == .enabled }
        return FileManager.default.fileExists(atPath: agentURL.path)
    }

    /// Registering from the disk image would point at a copy that's gone after
    /// it's ejected: remember the wish, and register once the app is installed.
    struct NotInstalled: LocalizedError {
        var errorDescription: String? { "mac3D Wallpaper is running from the disk image, not from Applications." }
    }
    static var wantedOnceInstalled: Bool {
        get { UserDefaults.standard.bool(forKey: "openAtLoginOnceInstalled") }
        set { UserDefaults.standard.set(newValue, forKey: "openAtLoginOnceInstalled") }
    }

    static func setEnabled(_ on: Bool) throws {
        if on && AppLocation.isTemporary {
            wantedOnceInstalled = true
            throw NotInstalled()
        }
        wantedOnceInstalled = false
        if #available(macOS 13, *) {
            if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
            return
        }
        if on {
            guard let exe = Bundle.main.executablePath else { return }
            let agent: [String: Any] = [
                "Label": label,
                "ProgramArguments": [exe, launchedAtLoginArgument],
                "RunAtLoad": true,
                "LimitLoadToSessionType": "Aqua",
                "ProcessType": "Interactive",
            ]
            let data = try PropertyListSerialization.data(fromPropertyList: agent, format: .xml, options: 0)
            try FileManager.default.createDirectory(at: agentURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: agentURL, options: .atomic)
        } else if FileManager.default.fileExists(atPath: agentURL.path) {
            // Only the file: unloading the agent would quit the app it started.
            try FileManager.default.removeItem(at: agentURL)
        }
    }

    /// At launch from Applications: register if that was asked for while the
    /// app ran from the disk image, and (macOS 12) keep the LaunchAgent
    /// pointing at this copy if the app moved.
    static func refresh() {
        guard !AppLocation.isTemporary else { return }
        if wantedOnceInstalled {
            try? setEnabled(true)
            return
        }
        if #available(macOS 13, *) { return }
        guard let exe = Bundle.main.executablePath,
              let data = try? Data(contentsOf: agentURL),
              let agent = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
              let args = agent["ProgramArguments"] as? [String], args.first != exe else { return }
        try? setEnabled(true)
    }

    private static let label = "com.mac3d.wallpaper.login"
    static var agentURL: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/LaunchAgents/\(label).plist")
    }
}
