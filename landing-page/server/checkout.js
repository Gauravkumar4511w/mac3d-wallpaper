import { randomBytes } from 'node:crypto'
import { HttpError, json, readJson } from './http.js'
import { emailKey, fulfil } from './orders.js'
import { requestUser, resolvePro } from './pro.js'
import { paymentSignatureValid } from './razorpay.js'

/* Checkout with Razorpay (Standard Checkout, which opens over the page).

   POST /api/checkout { source: "site" | "app", currency?: "USD" | "INR" }
     Makes a Razorpay order for Pro and records it (orders/{order id}), in the
     currency the buyer's page asked for (₹ in India, $ elsewhere: see
     checkoutCurrency). Signed
     in (the app sends its Firebase ID token): the email is filled in from the
     Google account, the purchase is tied to the account, and someone who
     already owns Pro gets a 409 instead of paying twice. Answers what the
     site needs to open Razorpay's checkout, and a `url` the app opens in the
     browser: the site, which opens the checkout for that order.

   GET /api/checkout?order=order_…
     The checkout for an order the app started (the site opens it).

   POST /api/checkout/confirm { orderId, paymentId, signature }
     Razorpay's checkout hands the page a payment id and a signature; this
     checks them, makes sure the payment is captured, and answers the license
     key (and emails it). The webhook does the same, in case the page closes. */

/** The checkout's currency: the one the site or app asked for (it shows ₹ in
    India and lets the buyer switch), else ₹ when Vercel places the visitor in
    India (x-vercel-ip-country), else the default. Only currencies in pro.json. */
export function checkoutCurrency(requested, request, pro) {
  if (typeof requested === 'string' && Object.hasOwn(pro.prices, requested)) return requested
  if (request.headers.get('x-vercel-ip-country') === 'IN' && pro.prices.INR) return 'INR'
  return pro.defaultCurrency
}

const sellable = (deps) => Boolean(deps.pro.keyId && deps.env.RAZORPAY_KEY_SECRET)

function requireSellable(deps) {
  if (!sellable(deps)) throw new HttpError(503, 'checkout_unavailable', 'Checkout isn’t set up on the server.')
}

/** What the site passes to Razorpay's checkout. */
const checkoutOptions = (order, deps) => ({
  orderId: order.orderId,
  keyId: deps.pro.keyId,
  amount: order.amount,
  currency: order.currency,
  prefill: { email: order.prefillEmail ?? '', name: order.prefillName ?? '' },
})

export async function createCheckout(request, deps) {
  requireSellable(deps)
  const { source, currency: requested } = await readJson(request)
  const user = await requestUser(request, deps)

  if (user) {
    const owned = await resolvePro(user, deps)
    if (owned.pro) return json(409, { error: 'already_pro', message: 'You already own mac3D Wallpaper Pro.', ...owned })
  }

  const from = source === 'app' ? 'app' : 'site'
  const currency = checkoutCurrency(requested, request, deps.pro)
  if (deps.pro.comingSoon?.includes(currency)) {
    // shown on the site and in the app, but Razorpay can't take these payments yet (pro.json)
    throw new HttpError(409, 'coming_soon', 'Pro is on sale in India for now. Payments from other countries open soon.')
  }
  const price = deps.pro.prices[currency]
  const receipt = `pro_${randomBytes(12).toString('base64url')}`
  const created = await deps.razorpay.createOrder({
    amount: price.amount,
    currency,
    receipt,
    notes: { product: 'mac3D Wallpaper Pro', source: from, ...(user ? { uid: user.uid } : {}) },
  })
  if (!created?.id) throw new HttpError(502, 'no_order', 'Razorpay didn’t make an order.')

  const order = {
    orderId: created.id,
    status: 'created',
    mode: deps.mode,
    amount: price.amount,
    currency,
    priceLabel: price.label,
    receipt,
    source: from,
    createdAt: deps.now().toISOString(),
    ...(user ? { uid: user.uid } : {}),
    ...(user?.email ? { prefillEmail: user.email } : {}),
    ...(user?.name ? { prefillName: user.name } : {}),
  }
  await deps.store.createOrder(order.orderId, order)
  const site = new URL(request.url).origin
  return json(200, { ...checkoutOptions(order, deps), url: `${site}/?buy=${encodeURIComponent(order.orderId)}` })
}

export async function getCheckout(request, deps) {
  requireSellable(deps)
  const orderId = new URL(request.url).searchParams.get('order')
  const order = orderId && /^order_\w+$/.test(orderId) ? await deps.store.getOrder(orderId) : null
  if (!order || order.mode !== deps.mode) throw new HttpError(404, 'unknown_order', 'That checkout has expired. Start again.')
  // once paid, the key only goes to the email and the signed-in app, not to whoever has the link
  if (order.status !== 'created') return json(200, { status: order.status })
  return json(200, { status: 'created', ...checkoutOptions(order, deps) })
}

export async function confirmCheckout(request, deps) {
  requireSellable(deps)
  const { orderId, paymentId, signature } = await readJson(request)
  if (![orderId, paymentId, signature].every((v) => typeof v === 'string' && v.length < 100)) {
    throw new HttpError(400, 'bad_request', 'Send orderId, paymentId and signature from Razorpay’s checkout.')
  }
  if (!paymentSignatureValid(orderId, paymentId, signature, deps.env.RAZORPAY_KEY_SECRET)) {
    throw new HttpError(400, 'bad_signature', 'That payment couldn’t be verified.')
  }
  const order = await deps.store.getOrder(orderId)
  if (!order || order.mode !== deps.mode) throw new HttpError(404, 'unknown_order', 'That order isn’t a mac3D Wallpaper Pro order.')

  let payment = await deps.razorpay.fetchPayment(paymentId)
  if (payment.order_id !== orderId) throw new HttpError(400, 'bad_payment', 'That payment is for another order.')
  if (payment.status === 'authorized') payment = await capture(payment, deps)
  if (payment.status !== 'captured') {
    return json(200, { status: 'pending', email: order.prefillEmail ?? payment.email ?? null })
  }

  const paid = (await fulfil(orderId, payment, deps)) ?? order
  if (paid.status !== 'paid') return json(200, { status: paid.status })
  const emailed = await emailKey(paid, deps)
  return json(200, {
    status: 'paid',
    licenseKey: paid.licenseKey,
    email: paid.email ?? null,
    emailed: emailed === 'sent',
    macs: deps.pro.macs,
  })
}

/** Captures an authorized payment (Razorpay auto-captures order payments, but
    not always at once). Answers the payment as it is afterwards. */
export async function capture(payment, deps) {
  try {
    return await deps.razorpay.capturePayment(payment.id, payment.amount, payment.currency)
  } catch (error) {
    console.warn(`[checkout] capture of ${payment.id} failed:`, error.message)
    return deps.razorpay.fetchPayment(payment.id) // e.g. captured meanwhile by auto-capture
  }
}
