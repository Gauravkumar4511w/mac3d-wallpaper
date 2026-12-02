import AppKit
import EventKit
import MapKit

/// The Lock Screen's settings. They stay on this Mac (they change the Mac's
/// own wallpaper settings, and the widgets can show private things).
struct LockScreenSettings: Codable, Equatable {
    enum Position: String, Codable, CaseIterable {
        case underClock, left, right
        var title: String {
            switch self {
            case .underClock: "Under the clock"
            case .left: "Left"
            case .right: "Right"
            }
        }
    }

    enum TemperatureUnit: String, Codable, CaseIterable {
        case celsius, fahrenheit
        var title: String { self == .celsius ? "°C" : "°F" }
    }

    struct Place: Codable, Equatable, Hashable {
        var name: String
        var detail: String
        var latitude: Double
        var longitude: Double
    }

    var enabled = false
    /// The world on the Lock Screen; "" follows the desktop.
    var world = ""
    var position: Position = .underClock
    var weather = false
    var place: Place?
    var unit: TemperatureUnit = .celsius
    var calendar = false
    var message = false
    var messageText = ""
    var worldName = true

    init() {
        unit = Locale.current.measurementSystem == .us ? .fahrenheit : .celsius
    }

    init(from decoder: Decoder) throws {
        self.init()
        let c = try decoder.container(keyedBy: CodingKeys.self)
        enabled = try c.decodeIfPresent(Bool.self, forKey: .enabled) ?? enabled
        world = try c.decodeIfPresent(String.self, forKey: .world) ?? world
        position = (try? c.decodeIfPresent(Position.self, forKey: .position)) ?? position
        weather = try c.decodeIfPresent(Bool.self, forKey: .weather) ?? weather
        place = try c.decodeIfPresent(Place.self, forKey: .place)
        unit = (try? c.decodeIfPresent(TemperatureUnit.self, forKey: .unit)) ?? unit
        calendar = try c.decodeIfPresent(Bool.self, forKey: .calendar) ?? calendar
        message = try c.decodeIfPresent(Bool.self, forKey: .message) ?? message
        messageText = try c.decodeIfPresent(String.self, forKey: .messageText) ?? messageText
        worldName = try c.decodeIfPresent(Bool.self, forKey: .worldName) ?? worldName
    }
}

/// mac3D on the Lock Screen: the chosen world (or the desktop's) plays behind
/// macOS's own clock and password field, and as the screen saver, with widgets
/// drawn in. macOS only plays videos there, so the widgets are part of the
/// video: it's redrawn whenever what they show changes (the world, the weather
/// every 30 minutes, the calendar), while the Mac is unlocked. See AerialCatalog
/// for how it gets there.
@MainActor
final class LockScreen: ObservableObject {
    enum Status: Equatable {
        case off
        case working(String)
        case ready(Date)
        case failed(String)
    }

    enum CalendarAccess { case notDetermined, granted, denied }

    @Published private(set) var settings: LockScreenSettings
    @Published private(set) var status: Status = .off
    /// Why mac3D left the Lock Screen by itself, if it did.
    @Published private(set) var notice: String?
    @Published private(set) var weather: WeatherReport?
    @Published private(set) var weatherError: String?
    @Published private(set) var events: [CalendarEvent] = []
    @Published private(set) var calendarAccess: CalendarAccess = .notDetermined
    // The page's own state (this toolchain has no SwiftUI @State).
    @Published var placeQuery = ""
    @Published private(set) var placeResults: [LockScreenSettings.Place] = []
    @Published private(set) var searching = false
    /// The message as typed; saved (and drawn) a moment after typing stops.
    @Published private(set) var messageDraft: String

    weak var app: AppDelegate?

    private struct Installed: Codable {
        var signature: String
        var world: String
        var date: Date
    }

    private let defaults = UserDefaults.standard
    private lazy var eventStore = EKEventStore()
    private var installed: Installed?
    private var debounce: Task<Void, Never>?
    private var messageCommit: Task<Void, Never>?
    private var job: Task<Void, Never>?
    private var renderer: LockVideoRenderer?
    private var rerun = false
    private var rerunForce = false
    private var screenLocked = false
    private var waitingForUnlock = false
    private var selectedAt: Date?
    private var reasserts = 0
    private var foreignChangeAt: Date?
    private var timer: Timer?
    /// `--render-ui --lock-demo`: sample widgets, nothing saved or installed.
    private var demo = false

    private static let catalogQueue = DispatchQueue(label: "mac3d.lockscreen.catalog", qos: .utility)

    init() {
        let saved = UserDefaults.standard.data(forKey: "lockScreen").flatMap { try? JSONDecoder().decode(LockScreenSettings.self, from: $0) }
        let initial = saved ?? LockScreenSettings()
        settings = initial
        messageDraft = initial.messageText
        installed = defaults.data(forKey: "lockScreenInstalled").flatMap { try? JSONDecoder().decode(Installed.self, from: $0) }
        weather = defaults.data(forKey: "lockWeather").flatMap { try? JSONDecoder().decode(WeatherReport.self, from: $0) }
        calendarAccess = Self.currentCalendarAccess()
        if settings.enabled, let installed { status = .ready(installed.date) }
    }

    var unsupportedReason: String? { AerialCatalog.unsupportedReason }

    func start() {
        let timer = Timer(timeInterval: 600, repeats: true) { _ in
            MainActor.assumeIsolated { [weak self] in self?.tick() }
        }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
        let center = NotificationCenter.default
        center.addObserver(forName: .EKEventStoreChanged, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { [weak self] in
                guard let self, self.settings.calendar else { return }
                self.schedule(after: 3)
            }
        }
        center.addObserver(forName: .NSCalendarDayChanged, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { [weak self] in self?.schedule(after: 5) }
        }
        if settings.enabled {
            check()
            schedule(after: 4)
        }
    }

    // MARK: What it shows

    var worldID: String {
        if !settings.world.isEmpty { return settings.world }
        let shown = app?.shownWorldID ?? ""
        return shown.isEmpty ? Settings.shared.worldID : shown
    }

    var world: WorldInfo? { Settings.shared.worlds.first { $0.id == worldID } }

    /// The widgets as they'd be drawn now. The preview shows placeholders for
    /// widgets still waiting on something; the video leaves those out.
    func content(forVideo: Bool) -> LockWidgetContent {
        var c = LockWidgetContent(position: settings.position, unit: settings.unit)
        if settings.weather {
            if let place = settings.place, let weather, weather.matches(place) {
                c.weather = .report(place: place.name, weather)
            } else if !forVideo {
                c.weather = .placeholder(settings.place == nil ? "Choose a place below." : weatherError ?? "Getting the forecast…")
            }
        }
        if settings.calendar {
            if calendarAccess == .granted {
                c.agenda = .events(events)
            } else if !forVideo {
                c.agenda = .placeholder(calendarAccess == .denied ? "Allow calendar access in System Settings." : "Allow calendar access below.")
            }
        }
        let text = (forVideo ? settings.messageText : messageDraft).trimmingCharacters(in: .whitespacesAndNewlines)
        if settings.message, !text.isEmpty { c.message = text }
        if settings.worldName { c.world = world }
        return c
    }

    // MARK: Changes

    func update(_ change: (inout LockScreenSettings) -> Void) {
        var next = settings
        change(&next)
        guard next != settings else { return }
        let placeChanged = next.place != settings.place
        settings = next
        save()
        if placeChanged {
            weatherError = nil
            Task { await refreshWeather(force: true) }
        } else if next.weather, weather == nil, next.place != nil {
            Task { await refreshWeather(force: false) }
        }
        if next.calendar { loadEvents() }
        schedule(after: 1.5, interrupt: true)
    }

    func setEnabled(_ on: Bool) {
        notice = nil
        if on {
            if let reason = unsupportedReason {
                status = .failed(reason)
                return
            }
            update { $0.enabled = true }
            status = .working("Getting ready…")
            schedule(after: 0, force: true)
        } else {
            update { $0.enabled = false }
            stopWork()
            status = .working("Putting your previous wallpaper back…")
            Task {
                await Self.onCatalogQueue { AerialCatalog.uninstall(restorePrevious: true) }
                installed = nil
                saveInstalled()
                if !settings.enabled { status = .off }
            }
        }
        app?.lockScreenChanged()
    }

    func setMessageDraft(_ text: String) {
        messageDraft = String(text.prefix(160))
        messageCommit?.cancel()
        messageCommit = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 1_200_000_000)
            guard !Task.isCancelled, let self else { return }
            self.update { $0.messageText = self.messageDraft }
        }
    }

    /// The desktop changed world: follow it, if the Lock Screen follows the desktop.
    func desktopWorldChanged() {
        objectWillChange.send()
        if settings.world.isEmpty { schedule(after: 2, interrupt: true) }
    }

    func screenLockChanged(locked: Bool) {
        screenLocked = locked
        guard !locked else { return }
        check()
        if waitingForUnlock {
            waitingForUnlock = false
            schedule(after: 2)
        }
    }

    func redrawNow() { schedule(after: 0, force: true, interrupt: true) }

    // MARK: Weather and calendar

    func searchPlaces() {
        let query = placeQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return }
        searching = true
        weatherError = nil
        Task {
            let request = MKLocalSearch.Request()
            request.naturalLanguageQuery = query
            request.resultTypes = .address
            let items = (try? await MKLocalSearch(request: request).start())?.mapItems ?? []
            var seen = Set<String>()
            placeResults = items.compactMap { item -> LockScreenSettings.Place? in
                let mark = item.placemark
                let name = mark.locality ?? item.name ?? query
                var detail: [String] = []
                for part in [mark.administrativeArea, mark.country].compactMap({ $0 }) where part != name && !detail.contains(part) {
                    detail.append(part)
                }
                let place = LockScreenSettings.Place(name: name, detail: detail.joined(separator: ", "),
                                                     latitude: mark.coordinate.latitude, longitude: mark.coordinate.longitude)
                return seen.insert("\(place.name)|\(place.detail)").inserted ? place : nil
            }
            searching = false
            if placeResults.isEmpty { weatherError = "No place called “\(query)” was found." }
        }
    }

    func choose(_ place: LockScreenSettings.Place) {
        placeQuery = ""
        placeResults = []
        update { $0.place = place }
    }

    private func refreshWeather(force: Bool) async {
        guard settings.weather, let place = settings.place else { return }
        if !force, let weather, weather.matches(place), -weather.fetchedAt.timeIntervalSinceNow < 30 * 60 { return }
        do {
            let report = try await Weather.fetch(place)
            guard settings.place == place else { return }
            weather = report
            weatherError = nil
            defaults.set(try? JSONEncoder().encode(report), forKey: "lockWeather")
        } catch {
            weatherError = "Couldn’t get the forecast. It’ll try again in a few minutes."
            // An old forecast is worse than none.
            if let weather, -weather.fetchedAt.timeIntervalSinceNow > 6 * 3600 { self.weather = nil }
        }
    }

    func requestCalendarAccess() {
        if calendarAccess == .denied {
            NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars")!)
            return
        }
        Task {
            if #available(macOS 14, *) {
                _ = try? await eventStore.requestFullAccessToEvents()
            } else {
                _ = try? await eventStore.requestAccess(to: .event)
            }
            calendarAccess = Self.currentCalendarAccess()
            loadEvents()
            schedule(after: 0.5, interrupt: true)
        }
    }

    private static func currentCalendarAccess() -> CalendarAccess {
        let status = EKEventStore.authorizationStatus(for: .event)
        if status == .notDetermined { return .notDetermined }
        if #available(macOS 14, *) { return status == .fullAccess ? .granted : .denied }
        return status.rawValue == 3 ? .granted : .denied // .authorized
    }

    /// The rest of today's events (all-day ones first).
    private func loadEvents() {
        guard !demo else { return }
        calendarAccess = Self.currentCalendarAccess()
        guard settings.calendar, calendarAccess == .granted else {
            if !events.isEmpty { events = [] }
            return
        }
        let cal = Calendar.current
        let now = Date()
        let start = cal.startOfDay(for: now)
        guard let end = cal.date(byAdding: .day, value: 1, to: start) else { return }
        let found = eventStore.events(matching: eventStore.predicateForEvents(withStart: start, end: end, calendars: nil))
            .filter { $0.endDate > now }
            .sorted { ($0.isAllDay ? 0 : 1, $0.startDate) < ($1.isAllDay ? 0 : 1, $1.startDate) }
            .prefix(8)
            .map { event in
                CalendarEvent(title: event.title?.isEmpty == false ? event.title! : "Event", start: event.startDate,
                              end: event.endDate, allDay: event.isAllDay, color: Self.hex(event.calendar?.color))
            }
        if found != events { events = Array(found) }
    }

    private static func hex(_ color: NSColor?) -> String {
        guard let c = color?.usingColorSpace(.sRGB) else { return "#ffffff" }
        return String(format: "#%02x%02x%02x", Int(c.redComponent * 255), Int(c.greenComponent * 255), Int(c.blueComponent * 255))
    }

    // MARK: Drawing and installing

    private func schedule(after delay: Double, force: Bool = false, interrupt: Bool = false) {
        guard settings.enabled, !demo else { return }
        debounce?.cancel()
        debounce = Task { [weak self] in
            if delay > 0 { try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000)) }
            guard !Task.isCancelled else { return }
            self?.startJob(force: force, interrupt: interrupt)
        }
    }

    private func startJob(force: Bool, interrupt: Bool) {
        if job != nil {
            // Busy: go again afterwards, and stop a video that's already out of date.
            rerun = true
            rerunForce = rerunForce || force
            if interrupt { renderer?.cancel() }
            return
        }
        job = Task { [weak self] in
            await self?.run(force: force)
            guard let self else { return }
            self.job = nil
            if self.rerun {
                let again = self.rerunForce
                self.rerun = false
                self.rerunForce = false
                self.startJob(force: again, interrupt: false)
            }
        }
    }

    private func stopWork() {
        debounce?.cancel()
        renderer?.cancel()
        rerun = false
    }

    private func tick() {
        guard settings.enabled else { return }
        check()
        schedule(after: 0)
    }

    /// Brings the Lock Screen video up to date: renders and installs it only
    /// if what it shows has changed (or it went missing).
    private func run(force: Bool) async {
        guard settings.enabled else { return }
        if let reason = unsupportedReason {
            status = .failed(reason)
            return
        }
        if screenLocked {
            waitingForUnlock = true
            return
        }
        let id = worldID
        let name = world?.name ?? id
        var output: URL?
        do {
            if !FileManager.default.fileExists(atPath: LockMedia.cache.appendingPathComponent("\(id).mp4").path) {
                status = .working("Downloading \(name)…")
            }
            let source = try await LockMedia.source(for: id)
            await refreshWeather(force: false)
            loadEvents()
            let content = content(forVideo: true)
            let geometry = Self.geometry()
            let version = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "1"
            let signature = [content.signature, id, "\(Int(geometry.pixels.width))x\(Int(geometry.pixels.height))", version]
                .joined(separator: "|")
            let healthy = await Self.onCatalogQueue { AerialCatalog.isInstalled && AerialCatalog.isSelected }
            if !force, healthy, let installed, installed.signature == signature {
                if case .ready = status {} else { status = .ready(installed.date) }
                return
            }

            status = .working("Drawing \(name) for the Lock Screen…")
            let images = LockOverlay.render(content, points: geometry.points, pixels: geometry.pixels)
            try FileManager.default.createDirectory(at: LockMedia.support, withIntermediateDirectories: true)
            let file = LockMedia.support.appendingPathComponent("render-\(UUID().uuidString).mov")
            output = file
            let renderer = LockVideoRenderer()
            self.renderer = renderer
            let started = Date()
            let png = try await renderer.render(.init(source: source, output: file, size: geometry.pixels,
                                                      overlay: images.overlay, glass: images.glass, blur: 34 * geometry.scale))
            self.renderer = nil
            NSLog("[mac3d] lock screen: drew %@ in %.1f s", id, Date().timeIntervalSince(started))
            guard settings.enabled, !screenLocked else {
                try? FileManager.default.removeItem(at: file)
                if screenLocked { waitingForUnlock = true }
                return
            }

            status = .working("Putting it on the Lock Screen…")
            let label = "mac3D · \(name)"
            try await Self.onCatalogQueueThrowing { try AerialCatalog.install(video: file, thumbnail: png, label: label) }
            output = nil
            // Turned off meanwhile: its uninstall is queued right behind this install.
            guard settings.enabled else { return }
            let now = Date()
            installed = Installed(signature: signature, world: id, date: now)
            saveInstalled()
            selectedAt = now
            reasserts = 0
            status = .ready(now)
            for delay in [4.0, 15.0] {
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                    MainActor.assumeIsolated { self?.check() }
                }
            }
        } catch LockVideoRenderer.Failure.cancelled {
            renderer = nil
        } catch {
            renderer = nil
            status = .failed(error.localizedDescription)
            NSLog("[mac3d] lock screen: %@", error.localizedDescription)
        }
        if let output { try? FileManager.default.removeItem(at: output) }
    }

    /// Keeps mac3D on the Lock Screen: puts its entry back after macOS
    /// refreshes its wallpaper list, and steps back when you pick another
    /// wallpaper in System Settings (or another app keeps taking the Lock Screen).
    func check() {
        guard settings.enabled, !demo, job == nil, !screenLocked, unsupportedReason == nil, installed != nil else { return }
        guard AerialCatalog.isInstalled else {
            // macOS replaced its list (an update, or its own refresh): put the
            // entry back, or draw the video again if that's gone too.
            Task { [weak self] in
                let repaired = (try? await Self.onCatalogQueueThrowing { try AerialCatalog.repair() }) ?? false
                guard let self else { return }
                if repaired {
                    self.selectedAt = Date()
                    self.reasserts = 0
                } else {
                    self.schedule(after: 1, force: true)
                }
            }
            return
        }
        let current = AerialCatalog.selectedAssetID()
        guard current != AerialCatalog.assetID else { return }
        // Just installed: the wallpaper service may not have taken it yet.
        if let at = selectedAt, -at.timeIntervalSinceNow < 40, reasserts < 2 {
            reasserts += 1
            reselect()
            return
        }
        if !NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.systempreferences").isEmpty {
            stepBack("You picked another wallpaper in System Settings, so mac3D left the Lock Screen to it.")
            return
        }
        if let last = foreignChangeAt, -last.timeIntervalSinceNow < 600 {
            if let who = current.flatMap(AerialCatalog.owner(of:)) {
                stepBack("\(who) keeps changing the Lock Screen wallpaper, so mac3D stepped back. Turn off its Lock Screen option, then turn this on again.")
            } else {
                stepBack("macOS keeps putting another wallpaper on the Lock Screen, so mac3D stepped back. Try turning this on again later.")
            }
            return
        }
        foreignChangeAt = Date()
        reselect()
    }

    private func reselect() {
        Task { [weak self] in
            try? await Self.onCatalogQueueThrowing { try AerialCatalog.select() }
            try? await Task.sleep(nanoseconds: 6_000_000_000)
            self?.check()
        }
    }

    private func stepBack(_ why: String) {
        update { $0.enabled = false }
        stopWork()
        notice = why
        status = .off
        Task {
            await Self.onCatalogQueue { AerialCatalog.uninstall(restorePrevious: false) }
            installed = nil
            saveInstalled()
        }
        app?.lockScreenChanged()
    }

    // MARK: Helpers

    /// The main display, in points and in video pixels (at most 2560 wide).
    static func geometry() -> (points: CGSize, pixels: CGSize, scale: CGFloat) {
        let screen = NSScreen.screens.first
        let points = screen?.frame.size ?? CGSize(width: 1512, height: 982)
        var width = points.width * (screen?.backingScaleFactor ?? 2)
        var height = points.height * (screen?.backingScaleFactor ?? 2)
        if width > 2560 {
            height *= 2560 / width
            width = 2560
        }
        width = (width / 2).rounded() * 2
        height = (height / 2).rounded() * 2
        return (points, CGSize(width: width, height: height), width / points.width)
    }

    private static func onCatalogQueueThrowing<T>(_ work: @escaping () throws -> T) async throws -> T {
        try await withCheckedThrowingContinuation { done in
            catalogQueue.async { done.resume(with: Result { try work() }) }
        }
    }

    private static func onCatalogQueue<T>(_ work: @escaping () -> T) async -> T {
        await withCheckedContinuation { done in
            catalogQueue.async { done.resume(returning: work()) }
        }
    }

    private func save() {
        guard !demo else { return }
        defaults.set(try? JSONEncoder().encode(settings), forKey: "lockScreen")
    }

    private func saveInstalled() {
        if let installed { defaults.set(try? JSONEncoder().encode(installed), forKey: "lockScreenInstalled") } else {
            defaults.removeObject(forKey: "lockScreenInstalled")
        }
    }

    // MARK: Tests

    /// Tests (`--render-ui`, `--render-lock`): nothing is saved or installed
    /// from here on.
    func beginTest() { demo = true }

    /// `--lock-demo` / `--demo`: every widget on, with sample data.
    func showDemo() {
        demo = true
        var s = settings
        s.enabled = true
        s.weather = true
        s.calendar = true
        s.message = true
        s.worldName = true
        s.place = .init(name: "Dehradun", detail: "Uttarakhand, India", latitude: 30.316, longitude: 78.032)
        s.messageText = "If found, please call +91 98765 43210"
        settings = s
        messageDraft = s.messageText
        weather = Self.sampleWeather(for: s.place!)
        calendarAccess = .granted
        events = Self.sampleEvents()
        status = .ready(Date())
    }

    static func sampleWeather(for place: LockScreenSettings.Place) -> WeatherReport {
        let hour = Calendar.current.dateInterval(of: .hour, for: Date())?.start ?? Date()
        let symbols = ["partlycloudy_day", "fair_day", "clearsky_day", "partlycloudy_day", "cloudy", "lightrain"]
        return WeatherReport(latitude: place.latitude, longitude: place.longitude, temperature: 23.6, high: 27.2, low: 14.8,
                             symbol: "partlycloudy_day",
                             hours: (1...6).map { .init(time: hour.addingTimeInterval(Double($0) * 3600), temperature: 23.6 + Double($0 % 3), symbol: symbols[$0 - 1]) },
                             fetchedAt: Date())
    }

    static func sampleEvents() -> [CalendarEvent] {
        let base = Calendar.current.dateInterval(of: .hour, for: Date())?.start ?? Date()
        return [
            CalendarEvent(title: "Design review", start: base.addingTimeInterval(3600), end: base.addingTimeInterval(5400), allDay: false, color: "#ff9f0a"),
            CalendarEvent(title: "Lunch with Asha", start: base.addingTimeInterval(3 * 3600), end: base.addingTimeInterval(4 * 3600), allDay: false, color: "#30d158"),
            CalendarEvent(title: "Ship mac3D 1.3", start: base.addingTimeInterval(6 * 3600), end: base.addingTimeInterval(7 * 3600), allDay: false, color: "#0a84ff"),
            CalendarEvent(title: "Gym", start: base.addingTimeInterval(9 * 3600), end: base.addingTimeInterval(10 * 3600), allDay: false, color: "#bf5af2"),
        ]
    }
}

/// `--render-lock <dir> [--world <id>] [--demo] [--position underClock|left|right]`:
/// draws the Lock Screen video (and a PNG of its first frame) into <dir>, then
/// quits. It downloads the world's loop if needed but installs nothing.
@MainActor
enum LockTest {
    static func runIfRequested(lock: LockScreen) -> Bool {
        let args = CommandLine.arguments
        guard let i = args.firstIndex(of: "--render-lock"), i + 1 < args.count else { return false }
        let dir = URL(fileURLWithPath: args[i + 1], isDirectory: true)
        func value(_ flag: String) -> String? {
            args.firstIndex(of: flag).flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil }
        }
        Task {
            do {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                lock.beginTest()
                if args.contains("--demo") { lock.showDemo() }
                if let raw = value("--position"), let position = LockScreenSettings.Position(rawValue: raw) {
                    lock.update { $0.position = position }
                }
                let id = value("--world") ?? lock.worldID
                let source = try await LockMedia.source(for: id)
                var content = lock.content(forVideo: true)
                if content.world != nil || args.contains("--demo") {
                    content.world = Settings.shared.worlds.first { $0.id == id } ?? WorldInfo(id: id, name: id, tag: "", kind: "gpu")
                }
                let geometry = LockScreen.geometry()
                let images = LockOverlay.render(content, points: geometry.points, pixels: geometry.pixels)
                let file = dir.appendingPathComponent("lock-\(id).mov")
                try? FileManager.default.removeItem(at: file)
                let started = Date()
                let png = try await LockVideoRenderer().render(.init(source: source, output: file, size: geometry.pixels,
                                                                     overlay: images.overlay, glass: images.glass, blur: 34 * geometry.scale))
                try png.write(to: dir.appendingPathComponent("lock-\(id).png"))
                if let overlay = images.overlay {
                    try NSBitmapImageRep(cgImage: overlay).representation(using: .png, properties: [:])?
                        .write(to: dir.appendingPathComponent("lock-\(id)-widgets.png"))
                }
                print(String(format: "[render-lock] %@ %dx%d in %.1f s → %@", id, Int(geometry.pixels.width), Int(geometry.pixels.height),
                             Date().timeIntervalSince(started), file.path))
            } catch {
                print("[render-lock] FAILED: \(error.localizedDescription)")
            }
            NSApp.terminate(nil)
        }
        return true
    }
}
