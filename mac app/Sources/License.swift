import AppKit
import SystemConfiguration

/// mac3D Wallpaper Pro: a one-time purchase, paid with Razorpay. The site's
/// backend (landing-page/api, server/) makes the Razorpay order, issues the
/// license key once the payment is captured and emails it. This Mac activates
/// the key with that backend's license API (POST /api/license/activate, up to
/// `macs` Macs per key), remembers the activation, and checks it about once a
/// day. Offline, Pro stays on.
///
/// Buy asks the backend for a checkout tied to the Google account you're signed
/// in with and opens it in the browser (the site, with Razorpay's checkout over
/// it). Signing in restores Pro bought with that account or its email
/// (GET /api/pro). A key activated while signed in is linked to the account
/// (POST /api/pro), so your other Macs get it too.
///
/// The settings come from `pro.json` (the landing page's `src/pro.json`,
/// bundled by build.sh). With no Razorpay key id in it, Pro isn't on sale and
/// the Pro page says it's coming.
struct ProConfig: Decodable {
    struct Price: Decodable {
        let amount: Int
        let label: String
    }

    let keyId: String
    let macs: Int
    let defaultCurrency: String
    let prices: [String: Price]
    /// Currencies shown but not sold yet ("coming soon"): no Buy button, and the server makes no order in them.
    let comingSoon: [String]?

    /// Razorpay's test mode: activations made with it mean nothing to a live build, and vice versa.
    var testMode: Bool { keyId.hasPrefix("rzp_test_") }

    /// Like most apps sold in India: ₹ on a Mac set to India (its time zone or
    /// region), with UPI and Indian cards at checkout; the default ($) elsewhere.
    var currency: String {
        let india = ["Asia/Kolkata", "Asia/Calcutta"].contains(TimeZone.current.identifier)
            || Locale.current.region?.identifier == "IN"
        return india && prices["INR"] != nil ? "INR" : defaultCurrency
    }

    var price: String { prices[currency]?.label ?? prices[defaultCurrency]?.label ?? "" }

    /// False while this Mac's currency is only coming soon (e.g. $ until Razorpay takes cards from outside India).
    var onSaleHere: Bool { !(comingSoon ?? []).contains(currency) }

    /// The site and its API. MAC3D_SITE points the app at another one (e.g. http://localhost:5173).
    static let site = URL(string: ProcessInfo.processInfo.environment["MAC3D_SITE"] ?? "https://mac3dwallpaper.com")!

    static let current: ProConfig? = {
        let url = ProcessInfo.processInfo.environment["MAC3D_PRO_CONFIG"].map { URL(fileURLWithPath: $0) }
            ?? Bundle.main.url(forResource: "pro", withExtension: "json")
        guard let url, let data = try? Data(contentsOf: url),
              let config = try? JSONDecoder().decode(ProConfig.self, from: data), !config.keyId.isEmpty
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
        /// The Google account (Firebase uid) this key is linked to, once the backend has said so.
        var linkedUID: String?
        /// A Google account the backend wouldn't link it to (it belongs to another account).
        var linkRefusedUID: String?
    }

    enum State: Equatable {
        case unavailable // Pro isn't on sale in this build
        case free
        case activating
        case pro(Activation)
    }

    @Published private(set) var state: State
    @Published private(set) var deactivating = false
    @Published private(set) var openingCheckout = false
    @Published private(set) var restoring = false
    @Published var error: String?
    /// Good news for the Pro page, e.g. "Restored from your Google account."
    @Published var notice: String?
    /// The Pro page's key field (this toolchain has no SwiftUI @State).
    @Published var keyInput = ""

    let config = ProConfig.current
    /// Account & Sync's Google sign-in, for restoring Pro and linking keys to it.
    weak var account: Account?
    private var timer: Timer?
    private var checkoutOpenedAt: Date?

    init() {
        if let config {
            // An activation made with a test-mode product means nothing to a live build, and vice versa.
            if let saved = Self.load(), saved.testMode == config.testMode { state = .pro(saved) } else { state = .free }
        } else {
            state = .unavailable
        }
        // Back from the browser after buying: pick the purchase up from the account.
        NotificationCenter.default.addObserver(forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated {
                if let opened = self.checkoutOpenedAt, -opened.timeIntervalSinceNow < 2 * 3600, self.state == .free {
                    self.syncWithAccount()
                }
            }
        }
    }

    var isPro: Bool { if case .pro = state { true } else { false } }
    var macs: Int { config?.macs ?? 3 }
    var price: String { config?.price ?? "" }
    var onSaleHere: Bool { config?.onSaleHere ?? false }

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

    /// Opens checkout in the browser: an order from our backend (email filled
    /// in, tied to your Google account), on the site with Razorpay's checkout.
    func openCheckout() {
        guard let config, !openingCheckout else { return }
        openingCheckout = true
        error = nil
        notice = nil
        Task {
            defer { openingCheckout = false }
            let token = account?.isSignedIn == true ? try? await account?.idToken() : nil
            do {
                let (status, body) = try await send(ProConfig.site.appendingPathComponent("api/checkout"), "POST",
                                                    ["source": "app", "currency": config.currency], token: token)
                if status == 409, body["error"] as? String == "already_pro" {
                    restore(from: body, manual: true)
                    return
                }
                guard status == 200, let link = body["url"] as? String, let url = URL(string: link) else {
                    throw LicenseError.http(status, body)
                }
                NSWorkspace.shared.open(url)
                checkoutOpenedAt = Date()
            } catch {
                self.error = "Couldn’t open checkout: \(Self.describeSite(error))"
            }
        }
    }

    // MARK: Google account

    /// Signed in: turns on Pro bought with this account (or its email), or links
    /// this Mac's key to the account so your other Macs get it. Quiet unless `manual`.
    func syncWithAccount(manual: Bool = false) {
        guard config != nil, let account, account.isSignedIn, !restoring else { return }
        switch state {
        case .free:
            restoring = true
            if manual {
                error = nil
                notice = nil
            }
            Task {
                defer { restoring = false }
                do {
                    let token = try await account.idToken()
                    let (status, body) = try await send(ProConfig.site.appendingPathComponent("api/pro"), "GET", nil, token: token)
                    guard status == 200 else { throw LicenseError.http(status, body) }
                    if body["pro"] as? Bool == true {
                        restore(from: body, manual: manual)
                    } else if manual {
                        error = "No Pro purchase found for \(account.email). Bought it with another email? Paste the key from that email."
                    }
                } catch {
                    if manual { self.error = Self.describeSite(error) }
                }
            }
        case let .pro(activation) where activation.linkedUID != account.uid && activation.linkRefusedUID != account.uid:
            Task { await link(activation) }
        default:
            break
        }
    }

    /// Activates the key the backend has for this account.
    private func restore(from body: [String: Any], manual: Bool) {
        guard state == .free else { return }
        guard let key = body["licenseKey"] as? String, !key.isEmpty else {
            // paid, but the key isn't issued yet (the payment is still being captured)
            if manual { notice = "Your purchase is still being processed. Try again in a minute." }
            return
        }
        notice = "Restored from your Google account."
        activate(key)
    }

    /// Tells the backend this key belongs to the signed-in account.
    private func link(_ activation: Activation) async {
        guard let account, let uid = account.uid, let token = try? await account.idToken(),
              let reply = try? await send(ProConfig.site.appendingPathComponent("api/pro"), "POST",
                                          ["licenseKey": activation.key], token: token)
        else { return }
        // 404 (the key's webhook may not have arrived yet) is tried again next time
        guard reply.0 == 200 || reply.0 == 409, case var .pro(current) = state, current.instanceID == activation.instanceID
        else { return }
        if reply.0 == 200 { current.linkedUID = uid } else { current.linkRefusedUID = uid }
        Self.save(current)
        state = .pro(current)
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
                let (status, body) = try await post("activate", ["licenseKey": key, "name": Self.macName])
                guard (200..<300).contains(status) else { throw LicenseError.http(status, body) }
                guard let instance = body["id"] as? String else {
                    throw LicenseError.message("mac3dwallpaper.com sent a reply this version doesn’t understand. Try again in a moment.")
                }
                let email = body["email"] as? String ?? ""
                let activation = Activation(key: key, instanceID: instance, email: email, activatedAt: Date(),
                                            checkedAt: Date(), testMode: config.testMode)
                Self.save(activation)
                keyInput = ""
                state = .pro(activation)
                if account?.isSignedIn == true { await link(activation) }
            } catch {
                state = .free
                notice = nil
                self.error = Self.describe(error)
            }
        }
    }

    /// Frees this Mac's activation, so the key can be used on another Mac.
    func deactivate() {
        guard config != nil, case let .pro(activation) = state, !deactivating else { return }
        deactivating = true
        error = nil
        Task {
            defer { deactivating = false }
            do {
                let (status, body) = try await post("deactivate", [
                    "licenseKey": activation.key, "instanceId": activation.instanceID,
                ])
                // 404: the server no longer has this activation, so there's nothing left to free.
                guard (200..<300).contains(status) || status == 404 else { throw LicenseError.http(status, body) }
                Self.save(nil)
                state = .free
            } catch {
                self.error = "Couldn’t deactivate: \(Self.describe(error))"
            }
        }
    }

    // MARK: Daily check

    private func checkIfDue(after interval: TimeInterval) {
        guard case let .pro(activation) = state, -activation.checkedAt.timeIntervalSinceNow > interval else { return }
        Task { await validate() }
    }

    /// Asks our server whether this activation is still good. Only a clear "no"
    /// turns Pro off; offline, rate-limited or server trouble keeps it on.
    func validate() async {
        guard config != nil, case let .pro(activation) = state else { return }
        guard let reply = try? await post("validate", [
            "licenseKey": activation.key, "instanceId": activation.instanceID,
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
        }
    }

    private func revoke() {
        Self.save(nil)
        state = .free
        error = "Pro was turned off on this Mac: its license is no longer active (it was deactivated, refunded or disabled). If that’s a mistake, activate your key again."
    }

    // MARK: HTTP

    /// Our license API: POST /api/license/{activate,validate,deactivate}.
    private func post(_ action: String, _ body: [String: String]) async throws -> (Int, [String: Any]) {
        try await send(ProConfig.site.appendingPathComponent("api/license/\(action)"), "POST", body, token: nil)
    }

    private func send(_ url: URL, _ method: String, _ body: [String: Any]?, token: String?) async throws -> (Int, [String: Any]) {
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = 20
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        return ((response as? HTTPURLResponse)?.statusCode ?? 0, object)
    }

    /// Errors from our backend (it sends { error, message }).
    private static func describeSite(_ error: Error) -> String {
        if case let LicenseError.http(status, body) = error {
            return body["message"] as? String ?? "mac3dwallpaper.com had a problem (error \(status)). Try again in a moment."
        }
        if let code = (error as? URLError)?.code, [URLError.Code.notConnectedToInternet, .networkConnectionLost, .dataNotAllowed].contains(code) {
            return "You’re offline. Connect to the internet and try again."
        }
        return "Couldn’t reach mac3dwallpaper.com. Try again in a moment."
    }

    /// License API errors: the server's own message (limit reached, refunded, unknown key…).
    private static func describe(_ error: Error) -> String {
        if case let LicenseError.message(text) = error { return text }
        if case LicenseError.http(429, _) = error { return "Too many tries. Wait a minute, then try again." }
        return describeSite(error)
    }

    /// The name this Mac is listed under on the key (so support can tell your Macs apart).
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
        state = .pro(Activation(key: "M3D-7KQ2P-XW9DF-3MZ8R-TB4NH", instanceID: "ins_preview",
                                email: "you@example.com", activatedAt: Date(), checkedAt: Date(),
                                testMode: config?.testMode ?? false, linkedUID: account?.uid))
        error = nil
    }
}

enum LicenseError: Error {
    case message(String)
    case http(Int, [String: Any])
}
