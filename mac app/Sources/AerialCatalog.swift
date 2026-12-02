import Foundation

/// macOS's own Lock Screen wallpapers (macOS 26 and later).
///
/// Since Sonoma the Lock Screen and screen saver play an "aerial": a video
/// from the catalog in ~/Library/Application Support/com.apple.wallpaper/aerials
/// (manifest/entries.json, videos/, thumbnails/). The catalog takes local
/// file:// videos too, so mac3D adds one entry of its own, "mac3D Wallpaper",
/// points it at a video of the chosen world with its widgets drawn in, and
/// selects it in the wallpaper store (Store/Index.plist). macOS keeps drawing
/// the clock and the password field on top, so nothing about unlocking changes.
///
/// None of this is public API, so every step checks what it finds and leaves
/// everything else in the files untouched. Apple rewrites entries.json when it
/// updates its aerials; LockScreen's guard notices and puts the entry back.
enum AerialCatalog {
    static let categoryID = "3D000000-0000-4000-8000-000000000001"
    static let subcategoryID = "3D000000-0000-4000-8000-000000000002"
    static let assetID = "3D000000-0000-4000-8000-000000000010"
    private static let prefix = "3D000000-0000-4000-8000-"
    private static let provider = "com.apple.wallpaper.choice.aerials"
    static let title = "mac3D Wallpaper"

    enum Failure: LocalizedError {
        case unsupported(String)
        case badFile(String)

        var errorDescription: String? {
            switch self {
            case let .unsupported(text), let .badFile(text): text
            }
        }
    }

    /// MAC3D_WALLPAPER_ROOT points this at a copy of the folder (for trying it
    /// out without touching the real Lock Screen; the wallpaper services aren't restarted then).
    private static let override = ProcessInfo.processInfo.environment["MAC3D_WALLPAPER_ROOT"].map { URL(fileURLWithPath: $0) }
    private static var root: URL {
        override ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/com.apple.wallpaper")
    }
    static var manifest: URL { root.appendingPathComponent("aerials/manifest/entries.json") }
    /// The list built into macOS (what the wallpaper service falls back to).
    private static let builtInManifest = URL(fileURLWithPath:
        "/System/Library/ExtensionKit/Extensions/WallpaperAerialsExtension.appex/Contents/Resources/entries.json")
    static var video: URL { root.appendingPathComponent("aerials/videos/\(assetID).mov") }
    static var thumbnail: URL { root.appendingPathComponent("aerials/thumbnails/\(assetID).png") }
    static var store: URL { root.appendingPathComponent("Store/Index.plist") }
    /// The wallpaper store as it was before mac3D took the Lock Screen.
    static var backup: URL {
        (override ?? LockMedia.support).appendingPathComponent("previous-wallpaper-store.plist")
    }

    /// Why this Mac can't show mac3D on the Lock Screen, or nil if it can.
    static var unsupportedReason: String? {
        guard #available(macOS 26, *) else {
            return "Showing a world on the Lock Screen needs macOS Tahoe 26 or later."
        }
        guard FileManager.default.fileExists(atPath: manifest.path), FileManager.default.fileExists(atPath: store.path) else {
            return "macOS hasn’t set up its Lock Screen wallpapers on this Mac yet. Open System Settings → Wallpaper once, then come back."
        }
        return nil
    }

    // MARK: State

    /// The entry is in the catalog, the wallpaper service reads that catalog,
    /// and the video is on disk.
    static var isInstalled: Bool {
        guard FileManager.default.fileExists(atPath: video.path),
              let root = try? readManifest(), let assets = root["assets"] as? [[String: Any]],
              builtIn().map({ version(of: $0) <= version(of: root) }) ?? true
        else { return false }
        return assets.contains { $0["id"] as? String == assetID }
    }

    /// Puts the entry back (and selects it) after macOS replaced its list,
    /// without redrawing the video. False if the video is gone too.
    static func repair() throws -> Bool {
        guard FileManager.default.fileExists(atPath: video.path), unsupportedReason == nil else { return false }
        try upsertEntry(label: nil)
        restart("WallpaperAerialsExtension")
        try select()
        return true
    }

    /// The aerial the Lock Screen shows now (nil if it isn't an aerial).
    static func selectedAssetID() -> String? {
        guard let plist = try? readStore() else { return nil }
        let top = plist["AllSpacesAndDisplays"] as? [String: Any]
        return top.flatMap(assetID(in:)) ?? firstAssetID(in: plist)
    }

    static var isSelected: Bool { selectedAssetID() == assetID }

    /// The catalog's name for an aerial (e.g. another app's category), for messages.
    static func owner(of id: String) -> String? {
        guard let root = try? readManifest(),
              let asset = (root["assets"] as? [[String: Any]])?.first(where: { $0["id"] as? String == id }),
              let category = (asset["categories"] as? [String])?.first,
              let match = (root["categories"] as? [[String: Any]])?.first(where: { $0["id"] as? String == category })
        else { return nil }
        let name = match["localizedNameKey"] as? String ?? ""
        return name.hasPrefix("AerialCategory") || name.isEmpty ? nil : name
    }

    // MARK: Install

    /// Puts `newVideo` (moved, not copied) and its thumbnail in the catalog and
    /// selects it. `label` is the name System Settings shows for it.
    static func install(video newVideo: URL, thumbnail png: Data, label: String) throws {
        if let reason = unsupportedReason { throw Failure.unsupported(reason) }
        let fm = FileManager.default
        try fm.createDirectory(at: video.deletingLastPathComponent(), withIntermediateDirectories: true)
        try fm.createDirectory(at: thumbnail.deletingLastPathComponent(), withIntermediateDirectories: true)

        // Swap the file in place: the wallpaper service keeps reading the old
        // one until it restarts below.
        if fm.fileExists(atPath: video.path) {
            _ = try fm.replaceItemAt(video, withItemAt: newVideo)
        } else {
            try fm.moveItem(at: newVideo, to: video)
        }
        try png.write(to: thumbnail, options: .atomic)
        for url in [video, thumbnail] { removexattr(url.path, "com.apple.quarantine", 0) }

        try upsertEntry(label: label)
        restart("WallpaperAerialsExtension")
        try select()
    }

    /// Selects mac3D's aerial for the Lock Screen and screen saver (and the
    /// desktop under mac3D's own window, where it isn't seen). The first time,
    /// the store is backed up so turning this off brings the old wallpaper back.
    static func select() throws {
        let data = try Data(contentsOf: store)
        var plist = try decodeStore(data)
        if firstAssetID(in: plist) != assetID {
            try FileManager.default.createDirectory(at: backup.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: backup, options: .atomic)
        }
        let configuration = try PropertyListSerialization.data(fromPropertyList: ["assetID": assetID], format: .binary, options: 0)
        let options = try PropertyListSerialization.data(fromPropertyList: ["values": [String: Any]()], format: .binary, options: 0)
        let choice: [String: Any] = ["Configuration": configuration, "Files": [Any](), "Provider": provider]
        var changed = false
        for key in plist.keys where key != "SystemDefault" {
            plist[key] = rewrite(plist[key]!, choice: choice, options: options, changed: &changed)
        }
        guard changed else { throw Failure.badFile("The wallpaper settings file has a shape mac3D doesn’t know.") }
        try writeStore(plist)
        restart("WallpaperAgent")
    }

    /// Takes mac3D off the Lock Screen: removes its entry and files, and puts
    /// back the wallpaper that was there before (unless you've picked another one since).
    static func uninstall(restorePrevious: Bool) {
        let fm = FileManager.default
        if var root = try? readManifest() {
            root["assets"] = (root["assets"] as? [[String: Any]] ?? []).filter { !(($0["id"] as? String)?.hasPrefix(prefix) ?? false) }
            root["categories"] = (root["categories"] as? [[String: Any]] ?? []).filter { !(($0["id"] as? String)?.hasPrefix(prefix) ?? false) }
            if root["initialAssetCount"] != nil, let assets = root["assets"] as? [[String: Any]] { root["initialAssetCount"] = assets.count }
            try? writeManifest(root)
        }
        try? fm.removeItem(at: video)
        try? fm.removeItem(at: thumbnail)
        restart("WallpaperAerialsExtension")
        if restorePrevious, isSelected, let saved = try? Data(contentsOf: backup), (try? decodeStore(saved)) != nil {
            try? saved.write(to: store, options: .atomic)
        }
        try? fm.removeItem(at: backup)
        restart("WallpaperAgent")
    }

    // MARK: entries.json

    /// Adds (or replaces) mac3D's entry. `label` nil keeps the current one's name.
    private static func upsertEntry(label newLabel: String?) throws {
        var root = try readManifest()
        // After a macOS update its built-in list can be newer than the downloaded
        // one; the wallpaper service then ignores the downloaded list, and every
        // entry added to it, until it downloads the next. So start from the newer
        // built-in list, keeping entries other apps added.
        if let builtIn = builtIn(), version(of: builtIn) > version(of: root) {
            root = merge(root, into: builtIn)
        }
        guard var assets = root["assets"] as? [[String: Any]], var categories = root["categories"] as? [[String: Any]] else {
            throw Failure.badFile("macOS’s list of Lock Screen wallpapers has a shape mac3D doesn’t know.")
        }
        let label = newLabel ?? assets.first { $0["id"] as? String == assetID }?["accessibilityLabel"] as? String ?? title
        let preview = thumbnail.absoluteString
        assets.removeAll { ($0["id"] as? String)?.hasPrefix(prefix) ?? false }
        categories.removeAll { ($0["id"] as? String)?.hasPrefix(prefix) ?? false }
        assets.append([
            "accessibilityLabel": label,
            "categories": [categoryID],
            "id": assetID,
            "includeInShuffle": false,
            "localizedNameKey": label,
            "pointsOfInterest": [String: Any](),
            "preferredOrder": 0,
            "previewImage": preview,
            "shotID": "MAC3D_WALLPAPER",
            "showInTopLevel": true,
            "subcategories": [subcategoryID],
            "url-4K-SDR-240FPS": video.absoluteString,
        ])
        categories.append([
            "id": categoryID,
            "localizedDescriptionKey": title,
            "localizedNameKey": title,
            "preferredOrder": 0,
            "previewImage": preview,
            "representativeAssetID": assetID,
            "subcategories": [[
                "id": subcategoryID,
                "localizedDescriptionKey": title,
                "localizedNameKey": title,
                "preferredOrder": 0,
                "previewImage": preview,
                "representativeAssetID": assetID,
            ]],
        ])
        root["assets"] = assets
        root["categories"] = categories
        if root["initialAssetCount"] != nil { root["initialAssetCount"] = assets.count }
        try writeManifest(root)
    }

    private static func builtIn() -> [String: Any]? {
        (try? Data(contentsOf: builtInManifest)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    }

    private static func version(of root: [String: Any]) -> Int { (root["version"] as? NSNumber)?.intValue ?? 0 }

    /// `base` plus the assets and categories of `extra` that `base` doesn't have.
    private static func merge(_ extra: [String: Any], into base: [String: Any]) -> [String: Any] {
        var out = base
        for key in ["assets", "categories"] {
            let mine = base[key] as? [[String: Any]] ?? []
            let ids = Set(mine.compactMap { $0["id"] as? String })
            out[key] = mine + (extra[key] as? [[String: Any]] ?? []).filter { !ids.contains($0["id"] as? String ?? "") }
        }
        return out
    }

    private static func readManifest() throws -> [String: Any] {
        let data = try Data(contentsOf: manifest)
        guard let root = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw Failure.badFile("macOS’s list of Lock Screen wallpapers couldn’t be read.")
        }
        return root
    }

    private static func writeManifest(_ root: [String: Any]) throws {
        let data = try JSONSerialization.data(withJSONObject: root, options: [.prettyPrinted, .sortedKeys])
        try data.write(to: manifest, options: .atomic)
    }

    // MARK: Index.plist

    private static func readStore() throws -> [String: Any] {
        try decodeStore(Data(contentsOf: store))
    }

    private static func decodeStore(_ data: Data) throws -> [String: Any] {
        guard let plist = try PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any] else {
            throw Failure.badFile("The wallpaper settings file couldn’t be read.")
        }
        return plist
    }

    private static func writeStore(_ plist: [String: Any]) throws {
        let data = try PropertyListSerialization.data(fromPropertyList: plist, format: .binary, options: 0)
        try data.write(to: store, options: .atomic)
    }

    /// Replaces the Lock Screen's choice wherever the store keeps one: "Linked"
    /// (desktop and Lock Screen share a wallpaper) or "Idle" (the Lock Screen
    /// and screen saver's own). "Desktop" alone is left as it is.
    private static func rewrite(_ node: Any, choice: [String: Any], options: Data, changed: inout Bool) -> Any {
        guard var dict = node as? [String: Any] else { return node }
        for key in ["Linked", "Idle"] {
            guard var mode = dict[key] as? [String: Any], var content = mode["Content"] as? [String: Any] else { continue }
            content["Choices"] = [choice]
            content["EncodedOptionValues"] = options
            if content["Shuffle"] == nil { content["Shuffle"] = "$null" }
            mode["Content"] = content
            mode["LastSet"] = Date()
            mode["LastUse"] = Date()
            dict[key] = mode
            changed = true
        }
        for (key, value) in dict where !["Linked", "Idle", "Desktop"].contains(key) {
            dict[key] = rewrite(value, choice: choice, options: options, changed: &changed)
        }
        return dict
    }

    /// The aerial chosen in one store entry ("Linked", else "Idle").
    private static func assetID(in entry: [String: Any]) -> String? {
        for key in ["Linked", "Idle"] {
            guard let content = (entry[key] as? [String: Any])?["Content"] as? [String: Any],
                  let first = (content["Choices"] as? [[String: Any]])?.first else { continue }
            guard first["Provider"] as? String == provider, let data = first["Configuration"] as? Data,
                  let config = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any]
            else { return nil }
            return config["assetID"] as? String
        }
        return nil
    }

    private static func firstAssetID(in node: [String: Any]) -> String? {
        if let id = assetID(in: node) { return id }
        for (key, value) in node where key != "SystemDefault" {
            if let child = value as? [String: Any], let id = firstAssetID(in: child) { return id }
        }
        return nil
    }

    // MARK: Services

    /// Restarts a wallpaper process so it reads the files again (launchd brings it straight back).
    private static func restart(_ name: String) {
        guard override == nil else { return }
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/killall")
        task.arguments = [name]
        task.standardOutput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        try? task.run()
        task.waitUntilExit()
    }
}
