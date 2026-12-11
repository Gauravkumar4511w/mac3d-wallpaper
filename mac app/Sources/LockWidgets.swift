import SwiftUI

// MARK: - Weather (MET Norway)

/// A forecast from MET Norway's Locationforecast API (free, also for
/// commercial use, with attribution; it asks apps to identify themselves).
/// Temperatures are kept in °C and converted for display.
struct WeatherReport: Codable, Equatable {
    struct Hour: Codable, Equatable {
        var time: Date
        var temperature: Double
        var symbol: String
    }

    var latitude: Double
    var longitude: Double
    var temperature: Double
    /// Highest and lowest over the next 24 hours.
    var high: Double
    var low: Double
    /// MET symbol code, e.g. "partlycloudy_day".
    var symbol: String
    var hours: [Hour]
    var fetchedAt: Date

    func matches(_ place: LockScreenSettings.Place) -> Bool {
        abs(latitude - place.latitude) < 0.01 && abs(longitude - place.longitude) < 0.01
    }
}

enum Weather {
    static func fetch(_ place: LockScreenSettings.Place) async throws -> WeatherReport {
        var url = URLComponents(string: "https://api.met.no/weatherapi/locationforecast/2.0/compact")!
        // ~100 m is plenty for a forecast, and kinder to MET's cache.
        url.queryItems = [
            URLQueryItem(name: "lat", value: String(format: "%.3f", place.latitude)),
            URLQueryItem(name: "lon", value: String(format: "%.3f", place.longitude)),
        ]
        var request = URLRequest(url: url.url!)
        request.timeoutInterval = 20
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1"
        request.setValue("mac3DWallpaper/\(version) (+https://mac3dwallpaper.com)", forHTTPHeaderField: "User-Agent")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let series = (json["properties"] as? [String: Any])?["timeseries"] as? [[String: Any]]
        else { throw URLError(.badServerResponse) }

        struct Point { var time: Date; var temperature: Double; var symbol: String? }
        let iso = ISO8601DateFormatter()
        let points: [Point] = series.compactMap { entry in
            guard let time = (entry["time"] as? String).flatMap(iso.date(from:)),
                  let data = entry["data"] as? [String: Any],
                  let temp = ((data["instant"] as? [String: Any])?["details"] as? [String: Any])?["air_temperature"] as? Double
            else { return nil }
            let symbol = ["next_1_hours", "next_6_hours", "next_12_hours"].lazy.compactMap { key in
                ((data[key] as? [String: Any])?["summary"] as? [String: Any])?["symbol_code"] as? String
            }.first
            return Point(time: time, temperature: temp, symbol: symbol)
        }
        let now = Date()
        guard let current = points.last(where: { $0.time <= now }) ?? points.first else { throw URLError(.cannotParseResponse) }
        let day = points.filter { $0.time >= current.time && $0.time < current.time.addingTimeInterval(86400) }.map(\.temperature)
        let symbol = current.symbol ?? "cloudy"
        let hours = points.filter { $0.time > current.time }.prefix(8).map {
            WeatherReport.Hour(time: $0.time, temperature: $0.temperature, symbol: $0.symbol ?? symbol)
        }
        return WeatherReport(latitude: place.latitude, longitude: place.longitude, temperature: current.temperature,
                             high: day.max() ?? current.temperature, low: day.min() ?? current.temperature,
                             symbol: symbol, hours: Array(hours), fetchedAt: now)
    }

    /// An SF Symbol and a few words for a MET symbol code.
    static func describe(_ code: String) -> (symbol: String, text: String) {
        let night = code.hasSuffix("_night") || code.hasSuffix("_polartwilight")
        let base = code.split(separator: "_").first.map(String.init) ?? code
        if base.contains("thunder") { return ("cloud.bolt.rain.fill", "Thunderstorms") }
        if base.contains("sleet") { return ("cloud.sleet.fill", "Sleet") }
        if base.contains("snow") {
            if base.hasPrefix("light") { return ("cloud.snow.fill", "Light snow") }
            return (base.hasPrefix("heavy") ? "snowflake" : "cloud.snow.fill", base.hasPrefix("heavy") ? "Heavy snow" : "Snow")
        }
        if base.contains("rainshowers") {
            let symbol = night ? "cloud.moon.rain.fill" : "cloud.sun.rain.fill"
            if base.hasPrefix("light") { return (symbol, "Light showers") }
            return (base.hasPrefix("heavy") ? "cloud.heavyrain.fill" : symbol, base.hasPrefix("heavy") ? "Heavy showers" : "Showers")
        }
        switch base {
        case "clearsky": return (night ? "moon.stars.fill" : "sun.max.fill", "Clear")
        case "fair": return (night ? "moon.stars.fill" : "sun.max.fill", "Mostly clear")
        case "partlycloudy": return (night ? "cloud.moon.fill" : "cloud.sun.fill", "Partly cloudy")
        case "cloudy": return ("cloud.fill", "Cloudy")
        case "fog": return ("cloud.fog.fill", "Fog")
        case "lightrain": return ("cloud.drizzle.fill", "Light rain")
        case "rain": return ("cloud.rain.fill", "Rain")
        case "heavyrain": return ("cloud.heavyrain.fill", "Heavy rain")
        default: return ("cloud.fill", "Cloudy")
        }
    }
}

// MARK: - Calendar

struct CalendarEvent: Codable, Equatable {
    var title: String
    var start: Date
    var end: Date
    var allDay: Bool
    /// The calendar's colour, "#rrggbb".
    var color: String
}

// MARK: - What the widgets show

/// Everything the Lock Screen's widgets draw. The same text helpers make both
/// the picture and its signature, so the video is redrawn exactly when what it
/// shows would change.
struct LockWidgetContent: Equatable {
    enum WeatherCard: Equatable {
        case report(place: String, WeatherReport)
        case placeholder(String)
    }

    enum AgendaCard: Equatable {
        case events([CalendarEvent])
        case placeholder(String)
    }

    var position: LockScreenSettings.Position = .underClock
    var unit: LockScreenSettings.TemperatureUnit = .celsius
    var weather: WeatherCard?
    var agenda: AgendaCard?
    var message: String?
    var world: WorldInfo?
    var now = Date()

    var hasCards: Bool { weather != nil || agenda != nil || message != nil }
    var isEmpty: Bool { !hasCards && world == nil }

    func temperature(_ celsius: Double) -> String {
        let value = unit == .fahrenheit ? celsius * 9 / 5 + 32 : celsius
        return "\(Int(value.rounded()))°"
    }

    func hours(_ report: WeatherReport) -> [WeatherReport.Hour] {
        Array(report.hours.filter { $0.time > now }.prefix(4))
    }

    static func hourLabel(_ date: Date) -> String { date.formatted(.dateTime.hour()) }

    static func eventTime(_ event: CalendarEvent) -> String {
        event.allDay ? "All day" : event.start.formatted(date: .omitted, time: .shortened)
    }

    var weekday: String { now.formatted(.dateTime.weekday(.wide)).uppercased() }
    var dateLine: String { now.formatted(.dateTime.day().month(.wide)) }

    /// Changes whenever the drawn widgets would.
    var signature: String {
        var parts = [position.rawValue, unit.rawValue]
        switch weather {
        case let .report(place, w)?:
            parts += [place, w.symbol, temperature(w.temperature), temperature(w.high), temperature(w.low)]
            parts += hours(w).map { "\(Self.hourLabel($0.time)) \(temperature($0.temperature)) \($0.symbol)" }
        case let .placeholder(text)?: parts.append(text)
        case nil: parts.append("-")
        }
        switch agenda {
        case let .events(list)?:
            parts += [weekday, dateLine] + list.prefix(3).map { "\($0.title) \(Self.eventTime($0)) \($0.color)" } + ["\(list.count)"]
        case let .placeholder(text)?: parts.append(text)
        case nil: parts.append("-")
        }
        parts += [message ?? "-", world.map { "\($0.name) \($0.tag)" } ?? "-"]
        return parts.joined(separator: "\u{1F}")
    }
}

// MARK: - The widgets

/// The Lock Screen's widgets, laid out over a whole display (in points). The
/// video (and the settings page's preview) is drawn from two renders of it:
/// `.glass`, where the frosted cards go, and `.content`, everything on top.
struct LockWidgetsView: View {
    enum Layer { case content, glass }

    let content: LockWidgetContent
    let layer: Layer
    let size: CGSize

    private var row: Bool { content.position == .underClock }
    private var cardWidth: CGFloat { row ? 300 : 320 }

    var body: some View {
        ZStack(alignment: .topLeading) {
            Color.clear
            cards
            if let world = content.world, layer != .glass {
                VStack(alignment: .leading, spacing: 2) {
                    Text(world.name).font(.system(size: 15, weight: .semibold))
                    Text(world.tag).font(.system(size: 12.5, weight: .medium)).opacity(0.78)
                }
                .foregroundStyle(.white)
                .shadow(color: .black.opacity(0.55), radius: 8, y: 1)
                .padding(.leading, 40).padding(.bottom, 34)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
            }
        }
        .frame(width: size.width, height: size.height)
        .environment(\.colorScheme, .dark)
    }

    @ViewBuilder private var cards: some View {
        let list = cardList
        if !list.isEmpty {
            switch content.position {
            case .underClock:
                HStack(alignment: .top, spacing: 16) {
                    ForEach(list.indices, id: \.self) { list[$0] }
                }
                .frame(maxWidth: .infinity)
                .padding(.top, (size.height * 0.33).rounded())
            case .left, .right:
                VStack(spacing: 14) {
                    ForEach(list.indices, id: \.self) { list[$0] }
                }
                .padding(.horizontal, 52)
                .frame(maxWidth: .infinity, maxHeight: .infinity,
                       alignment: content.position == .left ? .leading : .trailing)
            }
        }
    }

    private var cardList: [AnyView] {
        var list: [AnyView] = []
        if let weather = content.weather { list.append(AnyView(card { weatherCard(weather) })) }
        if let agenda = content.agenda { list.append(AnyView(card { agendaCard(agenda) })) }
        if let message = content.message { list.append(AnyView(card { messageCard(message) })) }
        return list
    }

    // MARK: Card frame

    private func card<C: View>(@ViewBuilder _ inner: () -> C) -> some View {
        let shape = RoundedRectangle(cornerRadius: 24, style: .continuous)
        // Side columns: each card as tall as its content. Under the clock: one height for the row.
        let filled = inner()
            .foregroundStyle(.white)
            .padding(18)
            .frame(width: cardWidth, height: row ? 188 : nil, alignment: .topLeading)
            .fixedSize(horizontal: false, vertical: !row)
        return Group {
            switch layer {
            case .glass:
                filled.hidden().background(shape.fill(.white))
            case .content:
                filled
                    .background(shape.fill(Color.black.opacity(0.26)))
                    .overlay(shape.strokeBorder(LinearGradient(colors: [.white.opacity(0.38), .white.opacity(0.08)],
                                                               startPoint: .top, endPoint: .bottom), lineWidth: 1))
            }
        }
    }

    // MARK: Weather

    @ViewBuilder private func weatherCard(_ card: LockWidgetContent.WeatherCard) -> some View {
        switch card {
        case let .report(place, report):
            let now = Weather.describe(report.symbol)
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 5) {
                    Image(systemName: "location.fill").font(.system(size: 9.5, weight: .bold))
                    Text(place).font(.system(size: 13, weight: .semibold)).lineLimit(1)
                }
                .opacity(0.86)
                HStack(alignment: .center, spacing: 6) {
                    Text(content.temperature(report.temperature))
                        .font(.system(size: 46, weight: .medium, design: .rounded))
                    Spacer(minLength: 4)
                    Image(systemName: now.symbol).symbolRenderingMode(.multicolor).font(.system(size: 32))
                }
                Text("\(now.text) · H \(content.temperature(report.high))  L \(content.temperature(report.low))")
                    .font(.system(size: 12.5, weight: .medium)).opacity(0.82).lineLimit(1)
                let hours = content.hours(report)
                if !hours.isEmpty {
                    Spacer(minLength: 10)
                    HStack(spacing: 0) {
                        ForEach(hours, id: \.time) { hour in
                            VStack(spacing: 4) {
                                Text(LockWidgetContent.hourLabel(hour.time)).font(.system(size: 11, weight: .medium)).opacity(0.7)
                                Image(systemName: Weather.describe(hour.symbol).symbol)
                                    .symbolRenderingMode(.multicolor).font(.system(size: 15)).frame(height: 18)
                                Text(content.temperature(hour.temperature)).font(.system(size: 13, weight: .semibold, design: .rounded))
                            }
                            .frame(maxWidth: .infinity)
                        }
                    }
                }
            }
        case let .placeholder(text):
            placeholder("cloud.sun.fill", "Weather", text)
        }
    }

    // MARK: Calendar

    @ViewBuilder private func agendaCard(_ card: LockWidgetContent.AgendaCard) -> some View {
        switch card {
        case let .events(events):
            VStack(alignment: .leading, spacing: 0) {
                Text(content.weekday).font(.system(size: 12, weight: .bold)).tracking(0.7)
                    .foregroundStyle(Color(red: 1, green: 0.4, blue: 0.36))
                    .shadow(color: .black.opacity(0.35), radius: 3)
                Text(content.dateLine).font(.system(size: 21, weight: .semibold)).padding(.top, 1)
                VStack(alignment: .leading, spacing: 8) {
                    if events.isEmpty {
                        Label("No more events today", systemImage: "checkmark.circle")
                            .font(.system(size: 13, weight: .medium)).opacity(0.78)
                    }
                    ForEach(Array(events.prefix(3).enumerated()), id: \.offset) { _, event in
                        HStack(spacing: 9) {
                            RoundedRectangle(cornerRadius: 1.5, style: .continuous)
                                .fill(Color(hex: event.color) ?? .white).frame(width: 3.5, height: 18)
                            Text(LockWidgetContent.eventTime(event))
                                .font(.system(size: 12.5, weight: .medium).monospacedDigit()).opacity(0.72)
                                .frame(width: 64, alignment: .leading)
                            Text(event.title).font(.system(size: 13.5, weight: .semibold)).lineLimit(1)
                        }
                    }
                    if events.count > 3 {
                        Text("\(events.count - 3) more today").font(.system(size: 12, weight: .medium)).opacity(0.65)
                    }
                }
                .padding(.top, 12)
            }
        case let .placeholder(text):
            placeholder("calendar", "Today", text)
        }
    }

    // MARK: Message

    private func messageCard(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 18, weight: .semibold))
            .lineSpacing(3)
            .lineLimit(row ? 6 : 8)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, maxHeight: row ? .infinity : nil, alignment: .leading)
    }

    private func placeholder(_ symbol: String, _ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(title, systemImage: symbol).font(.system(size: 13, weight: .semibold)).opacity(0.86)
            Text(text).font(.system(size: 14, weight: .medium)).opacity(0.72).fixedSize(horizontal: false, vertical: true)
        }
    }
}

extension Color {
    /// "#rrggbb"
    init?(hex: String) {
        let s = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard s.count == 6, let v = UInt32(s, radix: 16) else { return nil }
        self.init(red: Double((v >> 16) & 0xff) / 255, green: Double((v >> 8) & 0xff) / 255, blue: Double(v & 0xff) / 255)
    }
}

/// Renders the widgets to images for the video.
@MainActor
enum LockOverlay {
    static func render(_ content: LockWidgetContent, points: CGSize, pixels: CGSize) -> (overlay: CGImage?, glass: CGImage?) {
        // The Lock Screen needs macOS 26; ImageRenderer is macOS 13+.
        guard #available(macOS 13, *) else { return (nil, nil) }
        func image(_ layer: LockWidgetsView.Layer) -> CGImage? {
            let renderer = ImageRenderer(content: LockWidgetsView(content: content, layer: layer, size: points))
            renderer.scale = pixels.width / points.width
            renderer.isOpaque = false
            return renderer.cgImage
        }
        return (content.isEmpty ? nil : image(.content), content.hasCards ? image(.glass) : nil)
    }
}
