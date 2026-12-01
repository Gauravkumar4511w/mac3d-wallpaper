import { createHmac, timingSafeEqual } from 'node:crypto'
import { HttpError, json } from './http.js'
import { hashKey } from './pro.js'

/* POST /api/webhooks/dodo — Dodo Payments tells us about sales.

   Every event is verified (Standard Webhooks signature), applied once (by its
   webhook-id) and recorded on the order, Firestore `orders/{payment_id}`:

     payment.succeeded / failed / processing / cancelled   order status
     entitlement_grant.* and license_key.created           the order's license key
     refund.succeeded                                      full refund → "refunded"
     dispute.*                                             a lost dispute → "chargeback",
                                                           and the key is turned off

   Dodo turns keys off itself after a refund, but not after a lost dispute.
   A non-2xx answer makes Dodo retry (8 tries over about a day). */

const TOLERANCE_SECONDS = 5 * 60

export class WebhookSignatureError extends Error {}

/** Standard Webhooks: HMAC-SHA256 of "{id}.{timestamp}.{raw body}" with the
    base64 secret after "whsec_"; the header holds space-separated "v1,<sig>". */
export function verifyWebhook(rawBody, headers, secret, nowSeconds = Date.now() / 1000) {
  const id = headers.get('webhook-id')
  const timestamp = headers.get('webhook-timestamp')
  const signatures = headers.get('webhook-signature')
  if (!id || !timestamp || !signatures) throw new WebhookSignatureError('missing signature headers')
  const sent = Number(timestamp)
  if (!Number.isFinite(sent) || Math.abs(nowSeconds - sent) > TOLERANCE_SECONDS) {
    throw new WebhookSignatureError('timestamp too old or too new')
  }
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64')
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest()
  const valid = signatures.split(' ').some((part) => {
    const [version, signature] = part.split(',')
    if (version !== 'v1' || !signature) return false
    const given = Buffer.from(signature, 'base64')
    return given.length === expected.length && timingSafeEqual(given, expected)
  })
  if (!valid) throw new WebhookSignatureError('signature mismatch')
  return JSON.parse(rawBody)
}

export async function receiveWebhook(request, deps) {
  const secret = deps.env.DODO_WEBHOOK_SECRET
  if (!secret) throw new HttpError(503, 'not_configured', 'The webhook secret isn’t set on the server.')
  const raw = await request.text()
  let event
  try {
    event = verifyWebhook(raw, request.headers, secret, deps.now().getTime() / 1000)
  } catch (error) {
    console.warn('[webhook] rejected:', error.message)
    return json(401, { error: 'invalid_signature' })
  }
  const id = request.headers.get('webhook-id')
  const { store } = deps
  if (await store.eventSeen(id)) return json(200, { ok: true, duplicate: true })
  const result = await applyEvent(event, deps)
  await store.markEvent(id, { type: event.type ?? null, result, at: deps.now().toISOString() })
  console.log(`[webhook] ${event.type}: ${result}`)
  return json(200, { ok: true, result })
}

const PAYMENT_STATUS = {
  'payment.succeeded': 'paid',
  'payment.failed': 'failed',
  'payment.processing': 'processing',
  'payment.cancelled': 'cancelled',
}
// Once an order ends up here, later (or late, out-of-order) payment events don't change it.
const SETTLED = new Set(['paid', 'refunded', 'chargeback'])

/** Applies one verified event; returns what it did, for the log. */
export async function applyEvent(event, deps) {
  const type = event?.type ?? ''
  const data = event?.data ?? {}
  if (type in PAYMENT_STATUS) return onPayment(PAYMENT_STATUS[type], data, deps)
  if (type === 'license_key.created') return onKey(data, data, deps)
  if (type.startsWith('entitlement_grant.')) return onGrant(type, data, deps)
  if (type === 'refund.succeeded') return onRefund(data, deps)
  if (type.startsWith('dispute.')) return onDispute(type, data, deps)
  return 'ignored: not a Pro event'
}

async function onPayment(status, d, { store, productId, testMode, now }) {
  if (!d.payment_id) return 'ignored: no payment_id'
  if (Array.isArray(d.product_cart) && !d.product_cart.some((item) => item.product_id === productId)) {
    return 'ignored: another product'
  }
  const order = await store.getOrder(d.payment_id)
  const settled = order && SETTLED.has(order.status)
  const email = d.customer?.email ?? order?.email ?? null
  const fields = {
    paymentId: d.payment_id,
    product: productId,
    mode: testMode ? 'test' : 'live',
    status: settled ? order.status : status,
    amount: d.total_amount ?? order?.amount ?? null, // smallest currency unit (cents)
    currency: d.currency ?? order?.currency ?? null,
    email,
    emailLower: email ? email.toLowerCase() : null,
    name: d.customer?.name ?? order?.name ?? null,
    customerId: d.customer?.customer_id ?? order?.customerId ?? null,
    source: d.metadata?.source ?? order?.source ?? 'link',
    createdAt: d.created_at ?? order?.createdAt ?? now().toISOString(),
  }
  if (status === 'paid' && !order?.paidAt) fields.paidAt = now().toISOString()
  if (d.metadata?.uid && !order?.uid) fields.uid = String(d.metadata.uid)
  await store.mergeOrder(d.payment_id, fields)
  return `order ${d.payment_id} ${fields.status}`
}

/** A license key for a payment (from license_key.created or an entitlement grant). */
async function onKey(d, key, { store, productId }, extra = {}) {
  if (!d.payment_id || !key?.key) return 'ignored: no key'
  if (d.product_id && d.product_id !== productId) return 'ignored: another product'
  await store.mergeOrder(d.payment_id, {
    paymentId: d.payment_id,
    licenseKey: key.key,
    licenseKeyId: key.id ?? null,
    licenseStatus: key.status ?? 'active',
    ...extra,
  })
  await store.setLicense(hashKey(key.key), { paymentId: d.payment_id, licenseKeyId: key.id ?? null })
  return `key for ${d.payment_id}`
}

async function onGrant(type, d, deps) {
  if (d.integration_type && d.integration_type !== 'license_key') return 'ignored: not a license key grant'
  if (type === 'entitlement_grant.revoked') {
    if (!d.payment_id) return 'ignored: no payment_id'
    await deps.store.mergeOrder(d.payment_id, {
      paymentId: d.payment_id,
      licenseStatus: 'revoked',
      revocationReason: d.revocation_reason ?? null,
    })
    return `key revoked for ${d.payment_id}`
  }
  return onKey(d, d.license_key, deps, { grantId: d.id ?? null })
}

async function onRefund(d, { store, now }) {
  const order = d.payment_id && (await store.getOrder(d.payment_id))
  if (!order?.status) return 'ignored: unknown order'
  const refund = { id: d.refund_id ?? null, amount: d.amount ?? null, partial: !!d.is_partial, at: now().toISOString() }
  await store.mergeOrder(d.payment_id, { lastRefund: refund, ...(refund.partial ? {} : { status: 'refunded' }) })
  return `${refund.partial ? 'partial refund' : 'refunded'} ${d.payment_id}`
}

async function onDispute(type, d, { store, dodo, now }) {
  const order = d.payment_id && (await store.getOrder(d.payment_id))
  if (!order?.status) return 'ignored: unknown order'
  const outcome = type.slice('dispute.'.length)
  const fields = { dispute: { id: d.dispute_id ?? null, status: outcome, at: now().toISOString() } }
  if (outcome === 'lost' || outcome === 'accepted') {
    fields.status = 'chargeback'
    if (order.licenseKeyId) {
      try {
        await dodo.disableLicenseKey(order.licenseKeyId)
        fields.licenseStatus = 'disabled'
      } catch (error) {
        console.error(`[webhook] couldn’t disable key ${order.licenseKeyId}:`, error.message)
        fields.needsManualRevoke = true
      }
    } else {
      fields.needsManualRevoke = true
    }
  }
  await store.mergeOrder(d.payment_id, fields)
  return `dispute ${outcome} on ${d.payment_id}`
}
