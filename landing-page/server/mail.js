/* The license key email, sent through Resend's API (resend.com) from
   noreply@mac3dwallpaper.com, a no-reply address: nobody reads replies.
     RESEND_API_KEY   Resend → API Keys → a key with "Sending access"
     MAIL_FROM        optional, default "mac3D Wallpaper <noreply@mac3dwallpaper.com>"
   The from address's domain must be verified in Resend (Domains → its DNS
   records at Hostinger). Without RESEND_API_KEY no email is sent; the buyer
   still sees the key after checkout, and the app restores it from their
   Google account. */

const FROM = 'mac3D Wallpaper <noreply@mac3dwallpaper.com>'

export function resendMailer(env, fetchImpl = fetch) {
  if (!env.RESEND_API_KEY) return null
  return {
    async send(message) {
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: env.MAIL_FROM || FROM, ...message }),
        // a slow mail service mustn't hold the checkout page (or the webhook) for long
        signal: AbortSignal.timeout(15_000),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(`Resend ${res.status}: ${body.message ?? body.name ?? res.statusText}`)
      return body
    },
  }
}

const SITE = 'https://mac3dwallpaper.com'

const escape = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** The email for a paid order: its key, how to activate it, the refund policy. */
export function licenseEmail({ order, macs, price }) {
  const key = order.licenseKey
  const activate = `mac3dwallpaper://activate?key=${encodeURIComponent(key)}`
  const text = `Thanks for buying mac3D Wallpaper Pro!

Your license key:

    ${key}

To activate it:
1. Open mac3D Wallpaper on your Mac (get the latest version at ${SITE}).
2. Go to Pro, paste the key and click Activate.
Or, on your Mac, open this link: ${activate}

One license works on up to ${macs} of your Macs. To move it to another Mac, click "Deactivate on this Mac" on the old one first.

Order ${order.orderId} · ${price} · paid with Razorpay
Changed your mind? You can get a full refund within 14 days, no questions asked: ${SITE}/refunds

This email was sent automatically; replies to it aren’t received.
— mac3D Wallpaper
`
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1d1d1f">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:32px">
<p style="margin:0 0 4px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#6e6e73">Thank you</p>
<h1 style="margin:0 0 16px;font-size:24px">You own mac3D Wallpaper Pro.</h1>
<p style="margin:0 0 8px">Your license key:</p>
<p style="margin:0 0 24px;padding:14px 16px;background:#f4f4f7;border-radius:10px;font:600 17px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.04em">${escape(key)}</p>
<ol style="margin:0 0 16px;padding-left:20px;line-height:1.6">
<li>Open mac3D Wallpaper on your Mac (get the latest version at <a href="${SITE}">mac3dwallpaper.com</a>).</li>
<li>Go to <b>Pro</b>, paste the key and click <b>Activate</b>.</li>
</ol>
<p style="margin:0 0 24px"><a href="${escape(activate)}" style="display:inline-block;padding:10px 18px;border-radius:999px;background:#1d1d1f;color:#fff;text-decoration:none">Activate on this Mac</a></p>
<p style="margin:0 0 16px;color:#424245">One license works on up to ${macs} of your Macs. To move it to another Mac, click <b>Deactivate on this Mac</b> on the old one first.</p>
<p style="margin:0;font-size:13px;color:#6e6e73">Order ${escape(order.orderId)} · ${escape(price)} · paid with Razorpay<br>
Changed your mind? <a href="${SITE}/refunds">Full refund within 14 days</a>, no questions asked.<br>
This email was sent automatically; replies to it aren’t received.</p>
</div></body></html>`
  return { to: order.email, subject: 'Your mac3D Wallpaper Pro license key', text, html }
}
