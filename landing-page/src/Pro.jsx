import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { CURRENCIES, PRO, localCurrency, priceLabel, sellsIn } from './pro.js'

/* Buying Pro with Razorpay's Standard Checkout, which opens over the page.

   The Buy button asks our server for a Razorpay order (POST /api/checkout) and
   opens the checkout for it. When the payment goes through, Razorpay hands the
   page a payment id and signature; the server checks them and answers the
   license key (POST /api/checkout/confirm), and ProThanks shows it. The Mac
   app's Buy button opens this page as /?buy=order_…, and the checkout opens
   for that order on its own. */

/* The currency the page sells in: ₹ for visitors in India, $ elsewhere (like
   most apps sold in India), or whichever the visitor switched to, remembered
   in this browser. */
const CURRENCY_KEY = 'mac3d-pro-currency'
let currency = (() => {
  try {
    const saved = localStorage.getItem(CURRENCY_KEY)
    if (saved && PRO.prices[saved]) return saved
  } catch {
    // no storage (private window, blocked): use the local default
  }
  return localCurrency()
})()
const currencyListeners = new Set()
function setCurrency(next) {
  currency = next
  try {
    localStorage.setItem(CURRENCY_KEY, next)
  } catch {
    // not remembered, still switched
  }
  for (const listener of currencyListeners) listener()
}
const subscribeCurrency = (l) => (currencyListeners.add(l), () => currencyListeners.delete(l))
export const useCurrency = () => useSyncExternalStore(subscribeCurrency, () => currency, () => PRO.defaultCurrency)

/** "In India? Pay ₹799 …" / "Outside India? Pay $9.99" ("… $9.99 soon" while that
    currency is only coming soon: nothing to switch to yet). */
export function CurrencySwitch({ className = 'currency-switch' }) {
  const current = useCurrency()
  const other = CURRENCIES.find((c) => c !== current)
  if (!other) return null
  if (!sellsIn(other)) return <p className="currency-soon">Outside India? Pro is {priceLabel(other)} there, coming soon.</p>
  return (
    <button type="button" className={className} onClick={() => setCurrency(other)}>
      {other === 'INR'
        ? `In India? Pay ${priceLabel('INR')} with UPI or Indian cards`
        : `Outside India? Pay ${priceLabel(other)}`}
    </button>
  )
}

// What ProThanks shows: null, or { outcome, licenseKey?, email?, emailed?, orderId? }
let result = null
const listeners = new Set()
function show(next) {
  result = next
  for (const listener of listeners) listener()
}
const subscribe = (listener) => (listeners.add(listener), () => listeners.delete(listener))
const useResult = () => useSyncExternalStore(subscribe, () => result, () => null)

async function api(path, init) {
  const res = await fetch(path, init)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(body.message || `${path} answered ${res.status}`), { status: res.status })
  return body
}
const post = (path, body) =>
  api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

let script
function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay)
  script ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://checkout.razorpay.com/v1/checkout.js'
    s.onload = () => resolve(window.Razorpay)
    s.onerror = () => {
      script = null
      s.remove()
      reject(new Error('Razorpay’s checkout didn’t load'))
    }
    document.head.append(s)
  })
  return script
}

/** Opens Razorpay's checkout for one of our orders. Resolves once it's open. */
async function openCheckout(order) {
  const Razorpay = await loadRazorpay()
  const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim()
  const checkout = new Razorpay({
    key: order.keyId,
    order_id: order.orderId,
    amount: order.amount,
    currency: order.currency,
    name: 'mac3D Wallpaper',
    description: 'mac3D Wallpaper Pro · one-time purchase',
    image: new URL('/apple-touch-icon.png', location.origin).href,
    // only what we know (an empty email would show as an empty, filled-in field)
    prefill: Object.fromEntries(Object.entries(order.prefill ?? {}).filter(([, value]) => value)),
    theme: { color: /^#[0-9a-f]{6}$/i.test(ink) ? ink : '#b8326c' },
    handler: async (response) => {
      show({ outcome: 'confirming' })
      try {
        // the order id we made, not the one in the response (as Razorpay's docs say)
        const done = await post('/api/checkout/confirm', {
          orderId: order.orderId,
          paymentId: response.razorpay_payment_id,
          signature: response.razorpay_signature,
        })
        show({ ...done, outcome: done.status === 'paid' ? 'paid' : 'pending', orderId: order.orderId })
      } catch {
        // paid at Razorpay, but we couldn't confirm it here: the webhook issues and emails the key
        show({ outcome: 'delayed', email: order.prefill?.email, orderId: order.orderId })
      }
    },
  })
  // A failed attempt: Razorpay shows why and lets the buyer try again in the same window.
  checkout.on('payment.failed', () => {})
  checkout.open()
}

export function BuyProButton({ className, children }) {
  const current = useCurrency()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const buy = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await openCheckout(await post('/api/checkout', { source: 'site', currency: current }))
    } catch {
      setError('Checkout couldn’t open. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className={className} onClick={buy} aria-busy={busy}>
        {busy ? 'Opening checkout…' : children}
      </button>
      {error && (
        <p className="buy-error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

// Opens the Mac app on its Pro page with the key filled in (Info.plist
// registers the scheme).
const appLink = (key) => `mac3dwallpaper://activate?key=${encodeURIComponent(key)}`

/** /?buy=order_… — the Mac app started this checkout: open it. */
async function openFromApp(orderId) {
  try {
    const order = await api(`/api/checkout?order=${encodeURIComponent(orderId)}`)
    if (order.status === 'created') await openCheckout(order)
    else if (order.status === 'paid') show({ outcome: 'done' })
    else show({ outcome: 'expired' })
  } catch {
    show({ outcome: 'expired' })
  }
}

/* What the buyer sees after paying: their license key and how to activate it,
   or what's happening with the payment. */
export function ProThanks({ onPhone, download }) {
  const ret = useResult()
  const current = useCurrency()
  const [copied, setCopied] = useState(false)
  const dialog = useRef(null)

  useEffect(() => {
    const q = new URLSearchParams(location.search)
    const orderId = q.get('buy')
    if (!orderId) return
    // out of the address bar, so a reload doesn't start it again
    q.delete('buy')
    history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : '') + location.hash)
    openFromApp(orderId)
  }, [])

  useEffect(() => {
    if (!ret || dialog.current?.open) return
    dialog.current?.showModal()
    // focus the card rather than the first button (the ×), so no focus ring shows on open
    dialog.current?.querySelector('.pro-thanks-card')?.focus()
  }, [ret])

  if (!ret) return null

  const close = () => {
    dialog.current?.close()
    show(null)
  }
  const copy = async (key) => {
    try {
      await navigator.clipboard.writeText(key)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      prompt('Copy your license key:', key)
    }
  }
  const to = ret.email ? <b>{ret.email}</b> : 'you'
  const support = <a href="mailto:support@mac3dwallpaper.com">support@mac3dwallpaper.com</a>

  return (
    // closing by clicking the backdrop: the click lands on the <dialog> itself
    <dialog
      className="pro-thanks"
      ref={dialog}
      onClose={() => show(null)}
      onCancel={(e) => ret.outcome === 'confirming' && e.preventDefault()}
      onClick={(e) => e.target === e.currentTarget && ret.outcome !== 'confirming' && close()}
    >
      <div className="pro-thanks-card" tabIndex={-1}>
        {ret.outcome !== 'confirming' && (
          <button type="button" className="pro-thanks-x" onClick={close} aria-label="Close">
            ×
          </button>
        )}

        {ret.outcome === 'confirming' && (
          <>
            <span className="kicker">Payment received</span>
            <h2>Getting your license key…</h2>
            <p>This takes a few seconds.</p>
          </>
        )}

        {ret.outcome === 'paid' && (
          <>
            <span className="kicker">Thank you</span>
            <h2>You own mac3D Wallpaper Pro.</h2>
            <p>
              Here’s your license key —{' '}
              {ret.emailed ? <>we’ve also emailed it to {to}.</> : <>copy it somewhere safe.</>} It works on up to{' '}
              {ret.macs ?? PRO.macs} of your Macs.
            </p>
            <div className="license">
              <code>{ret.licenseKey}</code>
              <button type="button" className="btn small ghost" onClick={() => copy(ret.licenseKey)}>
                {copied ? 'Copied ✓' : 'Copy'}
              </button>
            </div>
            <ol className="pro-steps">
              {onPhone ? (
                <li>On your Mac, download and open mac3D Wallpaper.</li>
              ) : (
                <li>Open mac3D Wallpaper (the latest version from this site).</li>
              )}
              <li>
                Go to <b>Pro</b>, paste the key and click <b>Activate</b>.
              </li>
            </ol>
            <div className="store-row">
              {!onPhone && (
                <a className="btn primary" href={appLink(ret.licenseKey)}>
                  Activate in the app
                </a>
              )}
              {download}
            </div>
          </>
        )}

        {(ret.outcome === 'pending' || ret.outcome === 'delayed') && (
          <>
            <span className="kicker">Almost there</span>
            <h2>{ret.outcome === 'pending' ? 'Your payment is processing.' : 'Your payment went through.'}</h2>
            <p>
              {ret.outcome === 'pending'
                ? 'Some payments take a few minutes to confirm. '
                : 'We couldn’t load your license key on this page. '}
              We’ll email it to {to} as soon as it’s ready. If it hasn’t arrived within 15 minutes (check your spam
              folder too), write to {support}
              {ret.orderId ? (
                <>
                  {' '}
                  with your order number <b>{ret.orderId}</b>
                </>
              ) : null}
              .
            </p>
            <button type="button" className="btn primary" onClick={close}>
              Got it
            </button>
          </>
        )}

        {ret.outcome === 'done' && (
          <>
            <span className="kicker">mac3D Wallpaper Pro</span>
            <h2>This purchase is complete.</h2>
            <p>
              Your license key is in your email. If you bought it while signed in with Google, open mac3D Wallpaper, go
              to <b>Pro</b> and click <b>Restore purchase</b>.
            </p>
            <button type="button" className="btn primary" onClick={close}>
              Got it
            </button>
          </>
        )}

        {ret.outcome === 'expired' && (
          <>
            <span className="kicker">Checkout</span>
            <h2>That checkout link has expired.</h2>
            <p>You haven’t been charged. Start again from the Buy button.</p>
            <div className="store-row">
              {/* the checkout can't open over this dialog (a modal dialog makes the page behind it inert) */}
              <a className="btn primary" href="#pricing" onClick={close}>
                Buy Pro — {priceLabel(current)}
              </a>
              <button type="button" className="btn ghost" onClick={close}>
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  )
}
