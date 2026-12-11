import SwiftUI

/// Settings → Lock Screen: the world and widgets on the Mac's Lock Screen.
struct LockScreenPage: View {
    @ObservedObject var model: AppModel
    @ObservedObject var lock: LockScreen

    private var s: LockScreenSettings { lock.settings }

    var body: some View {
        VStack(spacing: 0) {
            PageTitle(text: "Lock Screen")
            Form {
                Section {
                    VStack(spacing: 8) {
                        LockPreview(lock: lock).frame(maxWidth: .infinity)
                        Text("Preview. macOS draws the clock and the password field itself.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    .padding(.vertical, 6)
                    Toggle(isOn: Binding(get: { s.enabled }, set: { lock.setEnabled($0) })) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Show mac3D on the Lock Screen")
                            Text("It’s your screen saver too. Unlocking works just as before.")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    .disabled(lock.unsupportedReason != nil && !s.enabled)
                    status
                }

                Section("World") {
                    Picker("Lock Screen world", selection: Binding(get: { s.world }, set: { id in lock.update { $0.world = id } })) {
                        Text("Same as the desktop" + (model.shownInfo.map { " (\($0.name))" } ?? "")).tag("")
                        Divider()
                        ForEach(model.worlds) { Text($0.name).tag($0.id) }
                    }
                }

                Section {
                    Picker("Position", selection: Binding(get: { s.position }, set: { p in lock.update { $0.position = p } })) {
                        ForEach(LockScreenSettings.Position.allCases, id: \.self) { Text($0.title).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    weather
                    calendar
                    Toggle("Message", isOn: Binding(get: { s.message }, set: { on in lock.update { $0.message = on } }))
                    if s.message {
                        messageField
                    }
                    Toggle("World name", isOn: Binding(get: { s.worldName }, set: { on in lock.update { $0.worldName = on } }))
                } header: {
                    Text("Widgets")
                } footer: {
                    Text("Widgets are drawn into the Lock Screen and refresh while you use your Mac: the weather every 30 minutes, your calendar when it changes. Anyone who can see your screen can read them.")
                }
            }
            .groupedForm()
        }
    }

    @ViewBuilder private var messageField: some View {
        let text = Binding(get: { lock.messageDraft }, set: { lock.setMessageDraft($0) })
        if #available(macOS 13, *) {
            TextField("Text", text: text, prompt: Text("If found, please call…"), axis: .vertical)
                .lineLimit(2...4)
        } else {
            TextField("Text", text: text, prompt: Text("If found, please call…"))
        }
    }

    @ViewBuilder private var status: some View {
        if let reason = lock.unsupportedReason, !s.enabled {
            Label(reason, systemImage: "exclamationmark.triangle").foregroundStyle(.secondary)
        } else if let notice = lock.notice {
            Label(notice, systemImage: "info.circle").foregroundStyle(.secondary)
        }
        switch lock.status {
        case .off:
            EmptyView()
        case let .working(text):
            HStack(spacing: 8) {
                ProgressView().controlSize(.small)
                Text(text).foregroundStyle(.secondary)
            }
        case let .ready(date):
            HStack(spacing: 10) {
                Label("On your Lock Screen · updated \(date.formatted(date: .omitted, time: .shortened))", systemImage: "checkmark.circle.fill")
                    .foregroundStyle(.green)
                Spacer()
                Text("Press ⌃⌘Q to see it").font(.caption).foregroundStyle(.secondary)
                Button("Redraw") { lock.redrawNow() }
            }
        case let .failed(text):
            HStack(spacing: 10) {
                Label(text, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.red)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer()
                if s.enabled { Button("Try again") { lock.redrawNow() } }
            }
        }
    }

    @ViewBuilder private var weather: some View {
        Toggle("Weather", isOn: Binding(get: { s.weather }, set: { on in lock.update { $0.weather = on } }))
        if s.weather {
            HStack(spacing: 8) {
                TextField("Place", text: Binding(get: { lock.placeQuery }, set: { lock.placeQuery = $0 }),
                          prompt: Text(s.place.map { "\($0.name) — search to change" } ?? "Search for your city"))
                    .onSubmit { lock.searchPlaces() }
                if lock.searching { ProgressView().controlSize(.small) }
                Button("Search") { lock.searchPlaces() }
                    .disabled(lock.placeQuery.trimmingCharacters(in: .whitespaces).isEmpty || lock.searching)
            }
            ForEach(lock.placeResults, id: \.self) { place in
                Button { lock.choose(place) } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "mappin.and.ellipse").foregroundStyle(brand)
                        Text(place.name)
                        Text(place.detail).foregroundStyle(.secondary)
                        Spacer()
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            Picker("Units", selection: Binding(get: { s.unit }, set: { u in lock.update { $0.unit = u } })) {
                ForEach(LockScreenSettings.TemperatureUnit.allCases, id: \.self) { Text($0.title).tag($0) }
            }
            .pickerStyle(.segmented)
            if let error = lock.weatherError {
                Text(error).font(.caption).foregroundStyle(.secondary)
            } else if let place = s.place {
                Text("\(place.name)\(place.detail.isEmpty ? "" : ", \(place.detail)") · forecast by MET Norway")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    @ViewBuilder private var calendar: some View {
        Toggle("Today’s calendar", isOn: Binding(get: { s.calendar }, set: { on in
            lock.update { $0.calendar = on }
            if on, lock.calendarAccess == .notDetermined { lock.requestCalendarAccess() }
        }))
        if s.calendar, lock.calendarAccess != .granted {
            HStack {
                Text(lock.calendarAccess == .denied
                     ? "mac3D isn’t allowed to see your calendars."
                     : "mac3D needs to see your calendars to show the rest of today’s events.")
                    .foregroundStyle(.secondary)
                Spacer()
                Button(lock.calendarAccess == .denied ? "Open System Settings" : "Allow Access") { lock.requestCalendarAccess() }
            }
        }
    }
}

/// A small Lock Screen: the world, an approximation of macOS's clock and
/// password field, and the widgets frosted the same way as the video.
struct LockPreview: View {
    @ObservedObject var lock: LockScreen

    var body: some View {
        let points = LockScreen.geometry().points
        let width: CGFloat = 560
        let height = (width * points.height / points.width).rounded()
        let content = lock.content(forVideo: false)
        ZStack(alignment: .topLeading) {
            Thumb(id: lock.worldID).frame(width: points.width, height: points.height).clipped()
            if content.hasCards {
                Thumb(id: lock.worldID).frame(width: points.width, height: points.height).clipped()
                    .blur(radius: 34, opaque: true)
                    .saturation(1.3)
                    .brightness(-0.13)
                    .mask(LockWidgetsView(content: content, layer: .glass, size: points))
            }
            clock(points)
            LockWidgetsView(content: content, layer: .content, size: points)
            VStack(spacing: 12) {
                Image(systemName: "person.crop.circle.fill").font(.system(size: 54)).foregroundStyle(.white.opacity(0.85))
                Text("Enter Password").font(.system(size: 13, weight: .medium)).foregroundStyle(.white.opacity(0.7))
                    .frame(width: 176, height: 30)
                    .background(Capsule().fill(.white.opacity(0.18)))
            }
            .frame(width: points.width, height: points.height, alignment: .bottom)
            .padding(.bottom, 56)
        }
        .frame(width: points.width, height: points.height)
        .scaleEffect(width / points.width, anchor: .topLeading)
        .frame(width: width, height: height, alignment: .topLeading)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(.white.opacity(0.12)))
        .shadow(color: .black.opacity(0.25), radius: 12, y: 6)
    }

    private func clock(_ points: CGSize) -> some View {
        let now = Date()
        return VStack(spacing: 0) {
            Text(now.formatted(.dateTime.weekday(.wide).day().month(.wide)))
                .font(.system(size: 21, weight: .semibold))
            Text(now.formatted(.dateTime.hour(.defaultDigits(amPM: .omitted)).minute()))
                .font(.system(size: 118, weight: .semibold))
        }
        .foregroundStyle(.white.opacity(0.9))
        .shadow(color: .black.opacity(0.2), radius: 10)
        .frame(width: points.width)
        .padding(.top, (points.height * 0.06).rounded())
    }
}
