import { createHash } from 'node:crypto'
import { capture } from './checkout.js'
import { HttpError, json } from './http.js'
import { emailKey, fulfil } from './orders.js'
import { webhookSignatureValid } from './razorpay.js'

/* POST /api/webhooks/razorpay — Razorpay tells us about payments.

   Every event is verified (X-Razorpay-Signature), applied once (by its
   x-razorpay-event-id) and recorded on our order, orders/{order id}. Events
   for orders we didn't make (other things sold on the same Razorpay account)
   are ignored.

     payment.authorized              captured, if Razorpay didn't do it itself
     payment.captured, order.paid    the order is paid: its key is issued and emailed
     payment.failed                  noted (the buyer can still retry in the checkout)
     refund.created / processed      noted; a full refund makes the order "refunded"
     payment.dispute.*               noted; a lost dispute makes it "chargeback"

   A refunded or charged-back order's key stops working (license.js). Any
   non-2xx answer makes Razorpay retry, for up to 24 hours, and then it turns
   the webhook off. */

export async function receiveWebhook(request, deps) {
  const secret = deps.env.RAZORPAY_WEBHOOK_SECRET
  if (!secret) throw new HttpError(503, 'not_configured', 'The webhook secret isn’t set on the server.')
  const raw = await request.text()
  if (!webhookSignatureValid(raw, request.headers.get('x-razorpay-signature'), secret)) {
    console.warn('[webhook] rejected: bad signature')
    return json(401, { error: 'invalid_signature' })
  }
  let event
  try {
    event = JSON.parse(raw)
  } catch {
    return json(400, { error: 'bad_json' })
  }
  const id = request.headers.get('x-razorpay-event-id') || createHash('sha256').update(raw).digest('hex')
  const { store } = deps
  if (await store.eventSeen(id)) return json(200, { ok: true, duplicate: true })
  const result = await applyEvent(event, deps)
  await store.markEvent(id, { type: event.event ?? null, result, at: deps.now().toISOString() })
  console.log(`[webhook] ${event.event}: ${result}`)
  return json(200, { ok: true, result })
}

/** Applies one verified event; returns what it did, for the log. */
export async function applyEvent(event, deps) {
  const type = event?.event ?? ''
  const payment = event?.payload?.payment?.entity
  if (!payment?.id) return 'ignored: no payment'
  // some events (disputes) can come with order_id null: then find the order by its payment
  const order = payment.order_id
    ? await deps.store.getOrder(payment.order_id)
    : (await deps.store.ordersByPayment(payment.id))[0]
  if (!order || order.mode !== deps.mode) return 'ignored: not a Pro order'

  if (type === 'payment.authorized') {
    if (order.licenseKey) return 'ignored: already paid'
    const after = await capture(payment, deps)
    return after.status === 'captured' ? onPaid(after, deps) : `payment ${payment.id} ${after.status}`
  }
  if (type === 'payment.captured' || type === 'order.paid') return onPaid(payment, deps)
  if (type === 'payment.failed') {
    if (order.licenseKey) return 'ignored: already paid'
    await deps.store.mergeOrder(order.orderId, {
      lastFailure: {
        paymentId: payment.id,
        code: payment.error_code ?? null,
        reason: payment.error_reason ?? payment.error_description ?? null,
        at: deps.now().toISOString(),
      },
    })
    return `payment ${payment.id} failed`
  }
  if (type.startsWith('refund.')) return onRefund(type, event.payload.refund?.entity ?? {}, payment, order, deps)
  if (type.startsWith('payment.dispute.')) return onDispute(type, event.payload.dispute?.entity ?? {}, payment, order, deps)
  return 'ignored: not a Pro event'
}

async function onPaid(payment, deps) {
  const order = await fulfil(payment.order_id, payment, deps)
  if (order?.status !== 'paid') return `order ${payment.order_id} ${order?.status}`
  // A failed email still answers 200: Razorpay turns a webhook off after a day of
  // failures, and one broken mailbox mustn't stop sales being recorded. The
  // order keeps `emailError`, and the next event for it (order.paid follows
  // payment.captured) tries the email again.
  const emailed = await emailKey(order, deps)
  return `order ${order.orderId} paid, key ${emailed === 'sent' ? 'emailed' : `not emailed (${emailed})`}`
}

async function onRefund(type, refund, payment, order, deps) {
  // a refund of another payment on the same order (e.g. a duplicate Razorpay refunded) doesn't touch Pro
  if (order.paymentId && payment.id !== order.paymentId) return 'ignored: another payment'
  const full = payment.amount_refunded >= payment.amount || payment.refund_status === 'full'
  const fields = {
    lastRefund: {
      id: refund.id ?? null,
      amount: refund.amount ?? null,
      status: type.slice('refund.'.length),
      full,
      at: deps.now().toISOString(),
    },
  }
  if (full && type === 'refund.processed') fields.status = 'refunded'
  await deps.store.mergeOrder(order.orderId, fields)
  return `refund ${fields.lastRefund.status} on ${order.orderId}${fields.status ? ': refunded' : ''}`
}

async function onDispute(type, dispute, payment, order, deps) {
  if (order.paymentId && payment.id !== order.paymentId) return 'ignored: another payment'
  const outcome = type.slice('payment.dispute.'.length)
  const fields = { dispute: { id: dispute.id ?? null, status: outcome, at: deps.now().toISOString() } }
  if (outcome === 'lost') fields.status = 'chargeback'
  await deps.store.mergeOrder(order.orderId, fields)
  return `dispute ${outcome} on ${order.orderId}`
}
