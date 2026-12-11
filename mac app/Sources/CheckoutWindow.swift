import AppKit
import WebKit

/// Buying Pro without leaving the app: Razorpay's Standard Checkout in a window
/// of its own. The page is a small one made here, loaded as if it were on the
/// site (its base URL is the site), so Razorpay sees the website it approved for
/// this account and the checkout behaves as it does there. Bank pages that
/// Razorpay opens in a popup open in a window of their own.
///
/// When a payment goes through, Razorpay hands the page a payment id and a
/// signature; the window passes them on (`.paid`) and closes, and License gets
/// the key for them from the backend and activates it. "Pay in your browser"
/// hands over the site's page for the same order instead (`.browser`).
@MainActor
final class CheckoutWindow: NSObject, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    /// What the backend's POST /api/checkout answered.
    struct Order {
        let orderID: String
        let keyID: String
        let amount: Int
        let currency: String
        let prefill: [String: String]
        /// The site's page for this order (`/?buy=order_…`), to pay in the browser instead.
        let browserURL: URL?

        init?(_ body: [String: Any]) {
            guard let orderID = body["orderId"] as? String, let keyID = body["keyId"] as? String,
                  let amount = body["amount"] as? Int, let currency = body["currency"] as? String
            else { return nil }
            self.orderID = orderID
            self.keyID = keyID
            self.amount = amount
            self.currency = currency
            // only what we know (an empty email would show as an empty, filled-in field)
            prefill = ((body["prefill"] as? [String: Any]) ?? [:]).compactMapValues { ($0 as? String).flatMap { $0.isEmpty ? nil : $0 } }
            browserURL = (body["url"] as? String).flatMap(URL.init(string:))
        }
    }

    enum Outcome {
        case paid(paymentID: String, signature: String)
        case browser(URL)
        case closed
    }

    private var window: NSWindow?
    private var webView: WKWebView?
    /// Windows Razorpay opened (a bank's page, 3-D Secure).
    private var popups: [NSWindow] = []
    private var order: Order?
    private var done: ((Outcome) -> Void)?

    var isOpen: Bool { window != nil }

    func focus() {
        NSApp.activate(ignoringOtherApps: true)
        window?.makeKeyAndOrderFront(nil)
    }

    /// Opens the checkout for `order`, centred over `parent`. `done` is called once.
    func show(_ order: Order, price: String, site: URL, over parent: NSWindow?, done: @escaping (Outcome) -> Void) {
        finish(.closed) // one checkout at a time
        self.order = order
        self.done = done

        let config = WKWebViewConfiguration()
        config.preferences.javaScriptCanOpenWindowsAutomatically = true
        // Like Safari, so Razorpay offers what it offers in a browser.
        config.applicationNameForUserAgent = "Version/\(Self.safariVersion) Safari/605.1.15"
        config.userContentController.add(WeakMessageHandler(self), name: "checkout")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.setValue(false, forKey: "drawsBackground") // no white flash before the page paints
        webView = web

        let size = NSSize(width: 780, height: 660)
        let window = NSWindow(contentRect: NSRect(origin: .zero, size: size),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable],
                              backing: .buffered, defer: false)
        window.title = "Buy mac3D Wallpaper Pro"
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width: 420, height: 560)
        window.contentView = web
        window.delegate = self
        if let parent, parent.isVisible {
            let p = parent.frame
            window.setFrameOrigin(NSPoint(x: p.midX - window.frame.width / 2, y: p.midY - window.frame.height / 2))
        } else {
            window.center()
        }
        self.window = window
        web.loadHTMLString(page(order, price: price), baseURL: site)
        focus()
    }

    /// Closes it without a payment (e.g. the app found Pro meanwhile).
    func cancel() { finish(.closed) }

    private func finish(_ outcome: Outcome, windowClosing: Bool = false) {
        guard let done else { return }
        self.done = nil
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "checkout")
        webView?.stopLoading()
        for popup in popups {
            popup.delegate = nil
            popup.close()
        }
        popups = []
        window?.delegate = nil
        if !windowClosing { window?.close() }
        window = nil
        webView = nil
        order = nil
        MainWindow.backToMenuBarIfNoWindows() // the main window may be closed already
        done(outcome)
    }

    // MARK: The page's messages

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        // only from our own page (not Razorpay's frames or a bank's popup)
        guard message.frameInfo.isMainFrame, message.webView === webView,
              let body = message.body as? [String: Any], let type = body["type"] as? String
        else { return }
        switch type {
        case "paid":
            if let payment = body["paymentId"] as? String, let signature = body["signature"] as? String {
                finish(.paid(paymentID: payment, signature: signature))
            }
        case "dismissed":
            finish(.closed)
        case "browser":
            if let url = order?.browserURL { finish(.browser(url)) }
        default:
            break
        }
    }

    // MARK: Windows

    func windowWillClose(_ notification: Notification) {
        guard let closing = notification.object as? NSWindow else { return }
        if closing === window {
            finish(.closed, windowClosing: true)
        } else {
            popups.removeAll { $0 === closing }
        }
    }

    /// Razorpay opens a bank's page (netbanking, 3-D Secure) with window.open.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        let size = NSSize(width: windowFeatures.width?.doubleValue ?? 560, height: windowFeatures.height?.doubleValue ?? 680)
        let popup = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: configuration)
        popup.navigationDelegate = self
        popup.uiDelegate = self
        let win = NSWindow(contentRect: NSRect(origin: .zero, size: size),
                           styleMask: [.titled, .closable, .miniaturizable, .resizable],
                           backing: .buffered, defer: false)
        win.title = "Secure payment"
        win.isReleasedWhenClosed = false
        win.contentView = popup
        win.delegate = self
        if let parent = window {
            win.setFrameTopLeftPoint(NSPoint(x: parent.frame.minX + 40, y: parent.frame.maxY - 40))
        } else {
            win.center()
        }
        popups.append(win)
        win.makeKeyAndOrderFront(nil)
        return popup
    }

    func webViewDidClose(_ webView: WKWebView) {
        popups.first { $0.contentView === webView }?.close()
    }

    /// Web pages stay in the checkout; anything else (mail links, UPI apps) goes to macOS.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = navigationAction.request.url, let scheme = url.scheme?.lowercased() else { return .allow }
        if ["http", "https", "about", "data", "blob", "javascript"].contains(scheme) { return .allow }
        NSWorkspace.shared.open(url)
        return .cancel
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async {
        let alert = NSAlert()
        alert.messageText = message
        alert.runModal()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async -> Bool {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        return alert.runModal() == .alertFirstButtonReturn
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === self.webView { webView.reload() }
    }

    // MARK: The page

    private static let safariVersion: String = {
        let plist = URL(fileURLWithPath: "/Applications/Safari.app/Contents/Info.plist")
        let info = NSDictionary(contentsOf: plist)
        return info?["CFBundleShortVersionString"] as? String ?? "18.0"
    }()

    /// The app icon as a data: URL (the page is on the site's origin, so it can't load files).
    private static let icon: String = {
        let px = 176
        guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8,
                                         samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                         colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)
        else { return "" }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        NSApp.applicationIconImage.draw(in: NSRect(x: 0, y: 0, width: px, height: px))
        NSGraphicsContext.restoreGraphicsState()
        guard let png = rep.representation(using: .png, properties: [:]) else { return "" }
        return "data:image/png;base64," + png.base64EncodedString()
    }()

    private func page(_ order: Order, price: String) -> String {
        let options: [String: Any] = [
            "keyId": order.keyID, "orderId": order.orderID, "amount": order.amount,
            "currency": order.currency, "prefill": order.prefill, "browser": order.browserURL != nil,
        ]
        let json = (try? JSONSerialization.data(withJSONObject: options)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        let escapedPrice = price.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
        return Self.template
            .replacingOccurrences(of: "__ORDER__", with: json.replacingOccurrences(of: "</", with: "<\\/"))
            .replacingOccurrences(of: "__PRICE__", with: escapedPrice)
            .replacingOccurrences(of: "__ICON__", with: Self.icon)
    }

    private static let template = #"""
    <!doctype html>
    <html lang="en">
    <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>mac3D Wallpaper Pro</title>
    <style>
      :root { --bg: #f6f3f5; --ink: #1d1a1f; --muted: #6f6870; --brand: #d63d87; color-scheme: light dark; }
      @media (prefers-color-scheme: dark) { :root { --bg: #1c1a1e; --ink: #f2eef3; --muted: #a59ea8; } }
      * { box-sizing: border-box; }
      html, body { margin: 0; height: 100%; background: var(--bg); color: var(--ink);
        font: 14px/1.45 -apple-system, BlinkMacSystemFont, system-ui, sans-serif; -webkit-user-select: none; cursor: default; }
      main { min-height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center;
        gap: 6px; padding: 32px 24px 72px; text-align: center; }
      img { width: 88px; height: 88px; filter: drop-shadow(0 10px 22px rgba(214, 61, 135, .35)); }
      h1 { margin: 10px 0 0; font-size: 22px; font-weight: 700; }
      .price { color: var(--muted); }
      .status { display: flex; align-items: center; gap: 9px; margin-top: 16px; color: var(--muted); max-width: 360px; }
      .spin { flex: none; width: 15px; height: 15px; border-radius: 50%; border: 2px solid rgba(214, 61, 135, .25);
        border-top-color: var(--brand); animation: spin .8s linear infinite; }
      @keyframes spin { to { transform: rotate(1turn); } }
      .error .spin { display: none; }
      .error { color: #c0392b; }
      button { font: inherit; font-weight: 600; color: #fff; background: var(--brand); border: 0; border-radius: 8px;
        padding: 7px 18px; margin-top: 10px; cursor: pointer; }
      footer { position: fixed; left: 0; right: 0; bottom: 0; padding: 14px 20px; text-align: center; font-size: 12px; color: var(--muted); }
      a { color: var(--brand); text-decoration: none; cursor: pointer; }
      a:hover { text-decoration: underline; }
      [hidden] { display: none !important; }
    </style>
    </head>
    <body>
    <main>
      <img alt="" src="__ICON__" onerror="this.remove()">
      <h1>mac3D Wallpaper Pro</h1>
      <div class="price">__PRICE__ · one-time purchase</div>
      <div class="status" id="status" role="status"><span class="spin"></span><span id="text">Opening secure checkout…</span></div>
      <button type="button" id="again" hidden>Try again</button>
    </main>
    <footer>Payments are handled by Razorpay.<span id="alt"> Trouble paying here? <a id="browser">Pay in your browser</a></span></footer>
    <script>
      const order = __ORDER__
      const post = (message) => window.webkit.messageHandlers.checkout.postMessage(message)
      const status = document.getElementById('status')
      const text = document.getElementById('text')
      const again = document.getElementById('again')
      document.getElementById('alt').hidden = !order.browser
      document.getElementById('browser').addEventListener('click', () => post({ type: 'browser' }))
      again.addEventListener('click', start)

      function say(message, error) {
        text.textContent = message
        status.classList.toggle('error', Boolean(error))
        again.hidden = !error
      }

      function loadRazorpay() {
        if (window.Razorpay) return Promise.resolve()
        return new Promise((resolve, reject) => {
          const s = document.createElement('script')
          s.src = 'https://checkout.razorpay.com/v1/checkout.js'
          s.onload = resolve
          s.onerror = () => { s.remove(); reject(new Error('no checkout')) }
          document.head.append(s)
        })
      }

      async function start() {
        say('Opening secure checkout…')
        try {
          await loadRazorpay()
        } catch {
          return say('Razorpay’s checkout didn’t load. Check your internet connection and try again.', true)
        }
        const checkout = new Razorpay({
          key: order.keyId,
          order_id: order.orderId,
          amount: order.amount,
          currency: order.currency,
          name: 'mac3D Wallpaper',
          description: 'mac3D Wallpaper Pro · one-time purchase',
          image: new URL('/apple-touch-icon.png', location.href).href,
          prefill: order.prefill,
          theme: { color: '#d63d87' },
          modal: { ondismiss: () => post({ type: 'dismissed' }) },
          handler: (response) => {
            say('Payment received. Activating Pro…')
            post({ type: 'paid', paymentId: response.razorpay_payment_id, signature: response.razorpay_signature })
          },
        })
        // A failed attempt: Razorpay shows why and lets the buyer try again in the same checkout.
        checkout.on('payment.failed', () => {})
        checkout.open()
        say('Complete your payment in the checkout.')
      }
      start()
    </script>
    </body>
    </html>
    """#
}

/// WKUserContentController retains its handlers; this breaks the cycle.
final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}
