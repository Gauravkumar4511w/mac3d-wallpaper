import { createHmac, timingSafeEqual } from 'node:crypto'

// Razorpay's API (https://razorpay.com/docs/api/), with HTTP Basic auth: the
// key id (public, in src/pro.json) and the key secret (server only).

export class RazorpayError extends Error {
  constructor(status, code, message) {
    super(message || `Razorpay answered ${status}`)
    this.status = status
    this.code = code
  }
}

export function razorpayClient({ keyId, keySecret, base = 'https://api.razorpay.com/v1', fetch = globalThis.fetch }) {
  const auth = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`
  async function call(method, path, body) {
    const response = await fetch(base + path, {
      method,
      headers: { authorization: auth, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()
    let data = {}
    try {
      data = text ? JSON.parse(text) : {}
    } catch {
      // not JSON: keep {}
    }
    if (!response.ok) throw new RazorpayError(response.status, data.error?.code, data.error?.description)
    return data
  }

  return {
    /** POST /orders { amount, currency, receipt, notes } → { id: "order_…", … } */
    createOrder: (order) => call('POST', '/orders', order),
    /** GET /payments/{id} → { id, order_id, status, amount, currency, email, … } */
    fetchPayment: (id) => call('GET', `/payments/${encodeURIComponent(id)}`),
    /** POST /payments/{id}/capture — for a payment that's only authorized (auto-capture off or late). */
    capturePayment: (id, amount, currency) =>
      call('POST', `/payments/${encodeURIComponent(id)}/capture`, { amount, currency }),
  }
}

/** Hex HMAC-SHA256, compared in constant time. */
export function hmacMatches(message, secret, signature) {
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/i.test(signature)) return false
  const expected = createHmac('sha256', secret).update(message).digest()
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'))
}

/** Checkout's handler gets { razorpay_payment_id, razorpay_order_id, razorpay_signature };
    the signature is HMAC-SHA256("{order_id}|{payment_id}") with the key secret, where
    order_id is the one our server made (docs: Standard Checkout → verify the signature). */
export const paymentSignatureValid = (orderId, paymentId, signature, keySecret) =>
  hmacMatches(`${orderId}|${paymentId}`, keySecret, signature)

/** Webhooks: X-Razorpay-Signature is HMAC-SHA256 of the raw body with the webhook secret. */
export const webhookSignatureValid = (rawBody, signature, webhookSecret) =>
  hmacMatches(rawBody, webhookSecret, signature)
