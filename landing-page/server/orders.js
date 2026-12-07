import { createHash, randomBytes } from 'node:crypto'
import { licenseEmail } from './mail.js'

/* Pro orders and their license keys.

   Firestore `orders/{razorpay order id}` is the single source of truth. Our
   server makes the Razorpay order (checkout.js) and records it as "created";
   when Razorpay captures the payment, the first of the checkout page
   (checkout.js → confirm) or the webhook (webhook.js) to hear about it marks
   the order "paid", issues its license key and emails it. A full refund makes
   it "refunded" and a lost dispute "chargeback", and from then on the key stops
   working (license.js only honours paid orders).

   `licenses/{sha256(key)}` maps a key to its order and holds the Macs it's
   active on. */

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // Crockford base32: no I, L, O, U

/** A new key: "M3D-" and 4 groups of 5 (100 random bits). */
export function newLicenseKey() {
  const chars = [...randomBytes(20)].map((b) => ALPHABET[b & 31]) // 256 is a multiple of 32: unbiased
  return `M3D-${[0, 5, 10, 15].map((i) => chars.slice(i, i + 5).join('')).join('-')}`
}

/** Keys are matched ignoring case and spaces, as people paste them. */
export const normalizeKey = (key) => String(key).replace(/\s+/g, '').toUpperCase()
export const hashKey = (key) => createHash('sha256').update(normalizeKey(key)).digest('hex')

/** Paid, and bought in the mode the site sells in now: test-mode purchases stop
    counting once src/pro.json has the live key. */
export const isPaid = (order, deps) => order?.status === 'paid' && order.mode === deps.mode

/** What GET /api/pro answers for an order (or no order). */
export function proInfo(order) {
  if (!order) return { pro: false }
  return {
    pro: true,
    licenseKey: order.licenseKey ?? null,
    email: order.email ?? null,
    orderId: order.orderId,
    purchasedAt: order.paidAt ?? order.createdAt ?? null,
  }
}

// Razorpay puts this in place of an email the buyer didn't give.
const realEmail = (email) => (typeof email === 'string' && email.includes('@') && email !== 'void@razorpay.com' ? email : null)

/** A captured payment for one of our orders → the order is paid and has a key.
    Safe to call any number of times, from the page and the webhook at once:
    only the first call issues the key. Returns the order (null if it isn't ours). */
export async function fulfil(orderId, payment, deps) {
  const key = newLicenseKey()
  const at = deps.now().toISOString()
  return deps.store.updateOrder(orderId, (order) => {
    if (!order || order.licenseKey) return null
    const email = realEmail(payment.email) ?? order.prefillEmail ?? null
    return {
      fields: {
        // a refund or chargeback can't come before the payment, but never undo one
        status: order.status === 'refunded' || order.status === 'chargeback' ? order.status : 'paid',
        paymentId: payment.id,
        method: payment.method ?? null,
        international: payment.international ?? null,
        email,
        emailLower: email ? email.toLowerCase() : null,
        paidAt: at,
        licenseKey: key,
      },
      license: [hashKey(key), { orderId, activations: {} }],
    }
  })
}

/** Emails the order's key to the buyer, once. Returns "sent", "failed",
    "not_configured" (no SMTP settings) or "no_email". */
export async function emailKey(order, deps) {
  if (!order?.licenseKey || !order.email) return 'no_email'
  const now = deps.now()
  // sent, or being sent (a claim older than 5 minutes was abandoned by a crashed call)
  const taken = (o) => {
    const [state, at] = String(o.emailedAt ?? '').split(' ')
    if (!state) return false
    return state !== 'sending' || now - Date.parse(at) < 5 * 60 * 1000
  }
  if (taken(order)) return 'sent'
  if (!deps.mailer) return 'not_configured'
  // claim the email, so the page and the webhook don't both send it
  const claim = `sending ${now.toISOString()} ${randomBytes(6).toString('hex')}`
  const claimed = await deps.store.updateOrder(order.orderId, (o) => (o && !taken(o) ? { fields: { emailedAt: claim } } : null))
  if (claimed?.emailedAt !== claim) return 'sent'
  try {
    const price = order.priceLabel ?? deps.pro.prices[order.currency]?.label ?? `${order.amount} ${order.currency}`
    await deps.mailer.send(licenseEmail({ order, macs: deps.pro.macs, price }))
    await deps.store.mergeOrder(order.orderId, { emailedAt: deps.now().toISOString(), emailError: null })
    return 'sent'
  } catch (error) {
    console.error(`[mail] couldn’t email the key for ${order.orderId}:`, error.message)
    await deps.store.mergeOrder(order.orderId, { emailedAt: null, emailError: String(error.message).slice(0, 300) })
    return 'failed'
  }
}
