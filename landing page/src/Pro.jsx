import { useEffect, useRef, useState } from 'react'
import { PRO, PRO_ON_SALE, checkoutUrl } from './pro.js'

/* The Buy button. It asks our server for a checkout session (server/checkout.js)
   and opens Dodo's checkout over the page; when the payment goes through, Dodo
   sends the page to its return URL and ProThanks takes over. If the server or
   the overlay fails, it falls back to the plain payment link, so a sale never
   depends on the backend. Cmd/Ctrl-click still opens the plain link in a new tab. */
let overlayReady = false
let onOverlayEvent = () => {}

export function BuyProButton({ className, children }) {
  const [busy, setBusy] = useState(false)
  const fallback = checkoutUrl()

  const buy = async (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source: 'site' }),
      })
      if (!res.ok) throw new Error(`checkout ${res.status}`)
      const { url } = await res.json()
      const { DodoPayments } = await import('dodopayments-checkout')
      let opened = false
      onOverlayEvent = (event) => {
        if (event.event_type === 'checkout.opened') {
          opened = true
          setBusy(false)
        } else if (event.event_type === 'checkout.closed') {
          setBusy(false)
        } else if ((event.event_type === 'checkout.error' && !opened) || event.event_type === 'checkout.link_expired') {
          location.href = fallback
        }
      }
      if (!overlayReady) {
        DodoPayments.Initialize({
          mode: PRO.testMode ? 'test' : 'live',
          displayType: 'overlay',
          onEvent: (event) => onOverlayEvent(event),
        })
        overlayReady = true
      }
      DodoPayments.Checkout.open({ checkoutUrl: url })
    } catch {
      location.href = fallback
    }
  }

  return (
    <a className={className} href={fallback} onClick={buy} aria-busy={busy}>
      {busy ? 'Opening checkout…' : children}
    </a>
  )
}

// Opens the Mac app on its Pro page with the key filled in (Info.plist
// registers the scheme).
const appLink = (key) => `mac3dwallpaper://activate?key=${encodeURIComponent(key)}`

function readReturn() {
  const q = new URLSearchParams(location.search)
  if (!q.has('payment_id') || !q.has('status')) return null
  const status = q.get('status')
  return {
    outcome: status === 'succeeded' ? 'paid' : status === 'failed' || status === 'cancelled' ? 'failed' : 'pending',
    email: q.get('email') || '',
    keys: (q.get('license_key') || '')
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean),
  }
}

/* What the buyer sees when Dodo's checkout sends them back: their license key
   and how to activate it, or what happened to the payment. */
export function ProThanks({ onPhone, download }) {
  const [ret] = useState(readReturn)
  const [copied, setCopied] = useState('')
  const dialog = useRef(null)

  useEffect(() => {
    if (!ret) return
    // The key is on screen (and in the email): take it out of the address bar
    // and the browser history.
    history.replaceState(null, '', location.pathname + location.hash)
    dialog.current?.showModal()
    // focus the card rather than the first button (the ×), so no focus ring shows on open
    dialog.current?.querySelector('.pro-thanks-card')?.focus()
  }, [ret])

  if (!ret) return null

  const close = () => dialog.current?.close()
  const copy = async (key) => {
    try {
      await navigator.clipboard.writeText(key)
      setCopied(key)
      setTimeout(() => setCopied(''), 2500)
    } catch {
      prompt('Copy your license key:', key)
    }
  }
  const to = ret.email ? <b>{ret.email}</b> : 'you'

  return (
    // closing by clicking the backdrop: the click lands on the <dialog> itself
    <dialog className="pro-thanks" ref={dialog} onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="pro-thanks-card" tabIndex={-1}>
        <button type="button" className="pro-thanks-x" onClick={close} aria-label="Close">
          ×
        </button>

        {ret.outcome === 'paid' && (
          <>
            <span className="kicker">Thank you</span>
            <h2>You own mac3D Wallpaper Pro.</h2>
            {ret.keys.length > 0 ? (
              <>
                <p>
                  Here’s your license key — we’ve also emailed it to {to}. It works on up to {PRO.macs} of your Macs.
                </p>
                {ret.keys.map((key) => (
                  <div className="license" key={key}>
                    <code>{key}</code>
                    <button type="button" className="btn small ghost" onClick={() => copy(key)}>
                      {copied === key ? 'Copied ✓' : 'Copy'}
                    </button>
                  </div>
                ))}
                <ol className="pro-steps">
                  {onPhone ? (
                    <li>On your Mac, download and open mac3D Wallpaper.</li>
                  ) : (
                    <li>Open mac3D Wallpaper (version 1.2 or later).</li>
                  )}
                  <li>
                    Go to <b>Pro</b>, paste the key and click <b>Activate</b>.
                  </li>
                </ol>
                <div className="store-row">
                  {!onPhone && (
                    <a className="btn primary" href={appLink(ret.keys[0])}>
                      Activate in the app
                    </a>
                  )}
                  {download}
                </div>
              </>
            ) : (
              <p>
                Your license key is on its way to {to} — it can take a minute, so check your spam folder too. Then
                open mac3D Wallpaper, go to <b>Pro</b>, paste the key and click <b>Activate</b>.
              </p>
            )}
          </>
        )}

        {ret.outcome === 'pending' && (
          <>
            <span className="kicker">Almost there</span>
            <h2>Your payment is processing.</h2>
            <p>
              Some payment methods take a few minutes to confirm. As soon as yours does, we’ll email your license key
              to {to}.
            </p>
            <button type="button" className="btn primary" onClick={close}>
              Got it
            </button>
          </>
        )}

        {ret.outcome === 'failed' && (
          <>
            <span className="kicker">Payment</span>
            <h2>The payment didn’t go through.</h2>
            <p>You haven’t been charged. You can try again, with the same or another payment method.</p>
            <div className="store-row">
              {PRO_ON_SALE && <BuyProButton className="btn primary">Try again</BuyProButton>}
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
