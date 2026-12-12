// The API routes end to end, against an in-memory store and fake Razorpay,
// Firebase and mail. Run: npm run test:api
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { beforeEach, describe, test } from 'node:test'
import { checkoutCurrency, confirmCheckout, createCheckout, getCheckout } from './checkout.js'
import { route } from './http.js'
import { activate, deactivate, validate } from './license.js'
import { licenseEmail, resendMailer } from './mail.js'
import { hashKey, newLicenseKey, normalizeKey } from './orders.js'
import { getPro, linkKey } from './pro.js'
import { receiveWebhook } from './webhook.js'

const KEY_ID = 'rzp_test_abc123'
const KEY_SECRET = 'test-key-secret'
const WEBHOOK_SECRET = 'test-webhook-secret'
const NOW = new Date('2026-12-07T12:00:00Z')
const PRO = {
  keyId: KEY_ID,
  macs: 3,
  defaultCurrency: 'USD',
  prices: { USD: { amount: 999, label: '$9.99' }, INR: { amount: 79900, label: '₹799' } },
}

function memoryStore() {
  const orders = new Map()
  const licenses = new Map()
  const events = new Map()
  const copy = (v) => (v == null ? null : structuredClone(v))
  return {
    orders,
    licenses,
    eventSeen: async (id) => events.has(id),
    markEvent: async (id, info) => void events.set(id, info),
    getOrder: async (id) => copy(orders.get(id)),
    createOrder: async (id, fields) => {
      if (orders.has(id)) throw new Error('exists')
      orders.set(id, copy(fields))
    },
    mergeOrder: async (id, fields) => void orders.set(id, { ...orders.get(id), ...copy(fields) }),
    updateOrder: async (id, change) => {
      const current = copy(orders.get(id))
      const update = change(current)
      if (!update) return current
      orders.set(id, { ...current, ...copy(update.fields) })
      if (update.license) {
        if (licenses.has(update.license[0])) throw new Error('license exists')
        licenses.set(update.license[0], copy(update.license[1]))
      }
      return copy(orders.get(id))
    },
    ordersByUid: async (uid) => [...orders.values()].filter((o) => o.uid === uid).map(copy),
    ordersByEmail: async (email) => [...orders.values()].filter((o) => o.emailLower === email).map(copy),
    ordersByPayment: async (id) => [...orders.values()].filter((o) => o.paymentId === id).map(copy),
    getLicense: async (hash) => copy(licenses.get(hash)),
    updateLicense: async (hash, change) => {
      const current = copy(licenses.get(hash))
      const next = change(current)
      if (next && next !== current) licenses.set(hash, copy(next))
      return copy(next)
    },
  }
}

const USERS = {
  'token-ana': { uid: 'uid-ana', email: 'Ana@Example.com', emailVerified: true, name: 'Ana' },
  'token-bo': { uid: 'uid-bo', email: 'bo@example.com', emailVerified: true, name: 'Bo' },
  'token-unverified': { uid: 'uid-eve', email: 'ana@example.com', emailVerified: false, name: 'Eve' },
}

/** A fake Razorpay account: orders made, payments by id. */
function fakeRazorpay() {
  let n = 0
  const rz = {
    calls: [],
    payments: new Map(),
    createOrder: async (order) => {
      rz.calls.push(['createOrder', order])
      return { id: `order_${++n}`, entity: 'order', status: 'created', ...order }
    },
    fetchPayment: async (id) => {
      rz.calls.push(['fetchPayment', id])
      if (!rz.payments.has(id)) throw new Error('no such payment')
      return { ...rz.payments.get(id) }
    },
    capturePayment: async (id) => {
      rz.calls.push(['capturePayment', id])
      const p = rz.payments.get(id)
      if (p.status !== 'authorized') throw new Error('not authorized')
      p.status = 'captured'
      return { ...p }
    },
  }
  return rz
}

let deps
let sent
beforeEach(() => {
  sent = []
  deps = {
    env: { RAZORPAY_KEY_SECRET: KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET },
    pro: PRO,
    mode: 'test',
    now: () => NOW,
    store: memoryStore(),
    razorpay: fakeRazorpay(),
    mailer: { send: async (message) => void sent.push(message) },
    verifyToken: async (token) => {
      if (!USERS[token]) throw new Error('bad token')
      return USERS[token]
    },
  }
})

// ---- helpers ----

async function call(handler, method, { token, body, url = 'https://mac3dwallpaper.com/api/x', headers: extra = {} } = {}) {
  const headers = { ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra }
  const res = await route({ [method]: (r) => handler(r, deps) }).fetch(
    new Request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
  )
  return { status: res.status, body: await res.json() }
}

const hmac = (message, secret) => createHmac('sha256', secret).update(message).digest('hex')

/** Starts a checkout (as the site, or the app with a token) → the order id. */
async function startCheckout({ token, source = 'site', currency } = {}) {
  const res = await call(createCheckout, 'POST', { token, body: { source, ...(currency ? { currency } : {}) } })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  return res.body.orderId
}

/** Razorpay takes a payment for the order. */
function pay(orderId, { id = `pay_${orderId}`, status = 'captured', email = 'ana@example.com', ...extra } = {}) {
  const payment = { id, entity: 'payment', order_id: orderId, amount: 999, currency: 'USD', status, method: 'card', email, contact: '+15555550100', international: true, amount_refunded: 0, refund_status: null, notes: [], ...extra }
  deps.razorpay.payments.set(id, payment)
  return payment
}

/** What the page sends after Razorpay's checkout succeeds. */
const confirm = (orderId, paymentId, signature = hmac(`${orderId}|${paymentId}`, KEY_SECRET)) =>
  call(confirmCheckout, 'POST', { body: { orderId, paymentId, signature } })

let eventN = 0
async function webhook(event, payload, { secret = WEBHOOK_SECRET, id = `evt_${++eventN}` } = {}) {
  const body = JSON.stringify({ entity: 'event', account_id: 'acc_1', event, contains: Object.keys(payload), payload, created_at: NOW / 1000 })
  const res = await route({ POST: (r) => receiveWebhook(r, deps) }).fetch(
    new Request('https://mac3dwallpaper.com/api/webhooks/razorpay', {
      method: 'POST',
      body,
      headers: { 'x-razorpay-signature': hmac(body, secret), 'x-razorpay-event-id': id },
    }),
  )
  return { status: res.status, body: await res.json() }
}
const entity = (x) => ({ entity: x })

/** A paid order, through the page → { orderId, key }. */
async function buy(opts = {}) {
  const orderId = await startCheckout(opts)
  const payment = pay(orderId, opts.payment)
  const res = await confirm(orderId, payment.id)
  assert.equal(res.body.status, 'paid')
  return { orderId, key: res.body.licenseKey, payment }
}

// ---- checkout ----

describe('/api/checkout', () => {
  test('a guest checkout from the site makes and records a Razorpay order', async () => {
    const res = await call(createCheckout, 'POST', { body: { source: 'site' }, url: 'http://localhost:5173/api/checkout' })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body, {
      orderId: 'order_1',
      keyId: KEY_ID,
      amount: 999,
      currency: 'USD',
      prefill: { email: '', name: '' },
      url: 'http://localhost:5173/?buy=order_1',
    })
    const [, order] = deps.razorpay.calls[0]
    assert.equal(order.amount, 999)
    assert.equal(order.currency, 'USD')
    assert.match(order.receipt, /^pro_[\w-]{16}$/)
    assert.ok(order.receipt.length <= 40)
    assert.deepEqual(order.notes, { product: 'mac3D Wallpaper Pro', source: 'site' })
    assert.equal(deps.store.orders.get('order_1').status, 'created')
    assert.equal(deps.store.orders.get('order_1').mode, 'test')
  })
  test('signed in from the app: email filled in, tied to the account', async () => {
    const res = await call(createCheckout, 'POST', { token: 'token-bo', body: { source: 'app' } })
    assert.deepEqual(res.body.prefill, { email: 'bo@example.com', name: 'Bo' })
    assert.deepEqual(deps.razorpay.calls[0][1].notes, { product: 'mac3D Wallpaper Pro', source: 'app', uid: 'uid-bo' })
    assert.equal(deps.store.orders.get('order_1').uid, 'uid-bo')
    // the site opens the checkout for that order
    const opened = await call(getCheckout, 'GET', { url: 'https://mac3dwallpaper.com/api/checkout?order=order_1' })
    assert.equal(opened.body.status, 'created')
    assert.equal(opened.body.orderId, 'order_1')
    assert.equal(opened.body.prefill.email, 'bo@example.com')
  })
  test('a paid order’s link doesn’t give out the key', async () => {
    const { orderId } = await buy()
    const res = await call(getCheckout, 'GET', { url: `https://x/api/checkout?order=${orderId}` })
    assert.deepEqual(res.body, { status: 'paid' })
    assert.equal((await call(getCheckout, 'GET', { url: 'https://x/api/checkout?order=order_nope' })).status, 404)
    assert.equal((await call(getCheckout, 'GET', { url: 'https://x/api/checkout?order=../x' })).status, 404)
  })
  test('someone who already owns Pro isn’t charged twice', async () => {
    const { key } = await buy({ token: 'token-bo', source: 'app' })
    const res = await call(createCheckout, 'POST', { token: 'token-bo', body: { source: 'app' } })
    assert.equal(res.status, 409)
    assert.equal(res.body.error, 'already_pro')
    assert.equal(res.body.licenseKey, key)
    assert.equal(deps.razorpay.calls.filter(([c]) => c === 'createOrder').length, 1)
  })
  test('401 for a bad token, 503 when not set up, 405 for PUT', async () => {
    assert.equal((await call(createCheckout, 'POST', { token: 'forged' })).status, 401)
    deps.env = {}
    assert.equal((await call(createCheckout, 'POST')).status, 503)
    deps.env = { RAZORPAY_KEY_SECRET: KEY_SECRET }
    deps.pro = { ...PRO, keyId: '' }
    assert.equal((await call(createCheckout, 'POST')).status, 503)
    const res = await route({ POST: () => {} }).fetch(new Request('https://x/api/checkout', { method: 'PUT' }))
    assert.equal(res.status, 405)
  })
  test('a Razorpay failure becomes a clean 500', async () => {
    deps.razorpay.createOrder = async () => {
      throw new Error('boom')
    }
    const original = console.error
    console.error = () => {}
    try {
      const res = await call(createCheckout, 'POST', { body: {} })
      assert.equal(res.status, 500)
      assert.equal(res.body.error, 'server_error')
    } finally {
      console.error = original
    }
  })
})

describe('₹ in India, $ elsewhere', () => {
  test('the page asks for ₹: a ₹799 order, recorded with its price', async () => {
    const res = await call(createCheckout, 'POST', { body: { source: 'site', currency: 'INR' } })
    assert.equal(res.body.amount, 79900)
    assert.equal(res.body.currency, 'INR')
    assert.deepEqual(deps.razorpay.calls[0][1].amount, 79900)
    assert.equal(deps.razorpay.calls[0][1].currency, 'INR')
    const order = deps.store.orders.get(res.body.orderId)
    assert.equal(order.currency, 'INR')
    assert.equal(order.priceLabel, '₹799')
  })
  test('no choice sent: ₹ for an Indian IP, $ otherwise; unknown currencies fall back', () => {
    const req = (country) => new Request('https://x/api/checkout', { headers: country ? { 'x-vercel-ip-country': country } : {} })
    assert.equal(checkoutCurrency(undefined, req('IN'), PRO), 'INR')
    assert.equal(checkoutCurrency(undefined, req('US'), PRO), 'USD')
    assert.equal(checkoutCurrency(undefined, req(), PRO), 'USD')
    assert.equal(checkoutCurrency('USD', req('IN'), PRO), 'USD') // the buyer switched to $
    assert.equal(checkoutCurrency('EUR', req('US'), PRO), 'USD')
    assert.equal(checkoutCurrency('toString', req('US'), PRO), 'USD')
    assert.equal(checkoutCurrency(undefined, req('IN'), { ...PRO, prices: { USD: PRO.prices.USD } }), 'USD')
  })
  test('a "coming soon" currency makes no order; ₹ still sells', async () => {
    deps.pro = { ...PRO, comingSoon: ['USD'] }
    const usd = await call(createCheckout, 'POST', { body: { source: 'app', currency: 'USD' } })
    assert.equal(usd.status, 409)
    assert.equal(usd.body.error, 'coming_soon')
    assert.match(usd.body.message, /India/)
    const guessed = await call(createCheckout, 'POST', { body: { source: 'site' } }) // no choice, no Indian IP → $
    assert.equal(guessed.status, 409)
    assert.equal(deps.razorpay.calls.length, 0)
    assert.equal(deps.store.orders.size, 0)
    const inr = await call(createCheckout, 'POST', { body: { source: 'site', currency: 'INR' } })
    assert.equal(inr.status, 200)
    assert.equal(inr.body.currency, 'INR')
  })
  test('a ₹ purchase gets its key and a ₹799 email', async () => {
    const orderId = await startCheckout({ currency: 'INR' })
    const payment = pay(orderId, { amount: 79900, currency: 'INR', method: 'upi', international: false })
    const res = await confirm(orderId, payment.id)
    assert.equal(res.body.status, 'paid')
    assert.equal(deps.store.orders.get(orderId).method, 'upi')
    assert.ok(sent[0].text.includes('₹799'))
    assert.ok(!sent[0].text.includes('$9.99'))
  })
})

describe('/api/checkout/confirm', () => {
  test('a verified, captured payment gets its key, on the page and by email', async () => {
    const orderId = await startCheckout()
    pay(orderId, { email: 'Ana@Example.com' })
    const res = await confirm(orderId, `pay_${orderId}`)
    assert.equal(res.status, 200)
    assert.equal(res.body.status, 'paid')
    assert.match(res.body.licenseKey, /^M3D(-[0-9A-HJKMNP-TV-Z]{5}){4}$/)
    assert.equal(res.body.email, 'Ana@Example.com')
    assert.equal(res.body.emailed, true)
    assert.equal(res.body.macs, 3)
    const order = deps.store.orders.get(orderId)
    assert.equal(order.status, 'paid')
    assert.equal(order.paymentId, `pay_${orderId}`)
    assert.equal(order.emailLower, 'ana@example.com')
    assert.equal(order.paidAt, NOW.toISOString())
    assert.deepEqual(deps.store.licenses.get(hashKey(res.body.licenseKey)), { orderId, activations: {} })
    assert.equal(sent.length, 1)
    assert.equal(sent[0].to, 'Ana@Example.com')
    assert.ok(sent[0].text.includes(res.body.licenseKey))
  })
  test('a forged or mismatched signature is refused, and nothing is issued', async () => {
    const orderId = await startCheckout()
    pay(orderId)
    assert.equal((await confirm(orderId, `pay_${orderId}`, 'ab'.repeat(32))).status, 400)
    assert.equal((await confirm(orderId, `pay_${orderId}`, hmac(`${orderId}|pay_other`, KEY_SECRET))).status, 400)
    assert.equal((await confirm(orderId, `pay_${orderId}`, 'not-hex')).status, 400)
    assert.equal((await call(confirmCheckout, 'POST', { body: { orderId } })).status, 400)
    assert.equal(deps.store.orders.get(orderId).status, 'created')
    assert.equal(deps.store.licenses.size, 0)
  })
  test('a payment for another order, or an order we didn’t make, is refused', async () => {
    const orderId = await startCheckout()
    const other = pay('order_elsewhere', { id: 'pay_x' })
    assert.equal((await confirm(orderId, other.id, hmac(`${orderId}|${other.id}`, KEY_SECRET))).status, 400)
    assert.equal((await confirm('order_elsewhere', other.id)).status, 404)
  })
  test('an authorized payment is captured; one still pending says so', async () => {
    const orderId = await startCheckout()
    pay(orderId, { status: 'authorized' })
    const res = await confirm(orderId, `pay_${orderId}`)
    assert.equal(res.body.status, 'paid')
    assert.ok(deps.razorpay.calls.some(([c]) => c === 'capturePayment'))

    const later = await startCheckout()
    pay(later, { status: 'authorized' })
    deps.razorpay.capturePayment = async () => {
      throw new Error('try later')
    }
    const original = console.warn
    console.warn = () => {}
    try {
      const pending = await confirm(later, `pay_${later}`)
      assert.equal(pending.body.status, 'pending')
      assert.equal(pending.body.licenseKey, undefined)
    } finally {
      console.warn = original
    }
  })
  test('confirming twice gives the same key and sends one email', async () => {
    const { orderId, key, payment } = await buy()
    const again = await confirm(orderId, payment.id)
    assert.equal(again.body.licenseKey, key)
    assert.equal(sent.length, 1)
    assert.equal(deps.store.licenses.size, 1)
  })
  test('without mail settings the key still comes back, not emailed', async () => {
    deps.mailer = null
    const orderId = await startCheckout()
    pay(orderId)
    const res = await confirm(orderId, `pay_${orderId}`)
    assert.equal(res.body.status, 'paid')
    assert.equal(res.body.emailed, false)
  })
  test('a failing mail server doesn’t lose the key, and the email is retried later', async () => {
    const original = console.error
    console.error = () => {}
    try {
      deps.mailer = {
        send: async () => {
          throw new Error('Resend 500: Internal server error')
        },
      }
      const orderId = await startCheckout()
      const payment = pay(orderId)
      const res = await confirm(orderId, payment.id)
      assert.equal(res.body.status, 'paid')
      assert.equal(res.body.emailed, false)
      assert.equal(deps.store.orders.get(orderId).emailError, 'Resend 500: Internal server error')
      deps.mailer = { send: async (m) => void sent.push(m) }
      await webhook('order.paid', { payment: entity(payment), order: entity({ id: orderId }) })
      assert.equal(sent.length, 1)
      assert.equal(sent[0].text.includes(res.body.licenseKey), true)
    } finally {
      console.error = original
    }
  })
})

// ---- webhooks ----

describe('the Razorpay webhook', () => {
  test('checks the signature (401) and needs its secret (503)', async () => {
    assert.equal((await webhook('payment.captured', {}, { secret: 'wrong' })).status, 401)
    deps.env = { RAZORPAY_KEY_SECRET: KEY_SECRET }
    assert.equal((await webhook('payment.captured', {})).status, 503)
  })
  test('a captured payment issues and emails the key, even if the page never confirmed', async () => {
    const orderId = await startCheckout({ token: 'token-bo', source: 'app' })
    const payment = pay(orderId, { email: 'bo@example.com' })
    const res = await webhook('payment.captured', { payment: entity(payment) })
    assert.equal(res.status, 200)
    assert.match(res.body.result, /paid, key emailed/)
    const order = deps.store.orders.get(orderId)
    assert.equal(order.status, 'paid')
    assert.equal(sent.length, 1)
    // then the app picks it up from the account
    const pro = await call(getPro, 'GET', { token: 'token-bo' })
    assert.equal(pro.body.licenseKey, order.licenseKey)
    // and the page, confirming late, gets the same key, with no second email
    assert.equal((await confirm(orderId, payment.id)).body.licenseKey, order.licenseKey)
    await webhook('order.paid', { payment: entity(payment), order: entity({ id: orderId }) })
    assert.equal(sent.length, 1)
  })
  test('an authorized payment is captured from the webhook', async () => {
    const orderId = await startCheckout()
    const payment = pay(orderId, { status: 'authorized' })
    const res = await webhook('payment.authorized', { payment: entity(payment) })
    assert.match(res.body.result, /paid/)
    assert.equal(deps.store.orders.get(orderId).status, 'paid')
  })
  test('the same event twice is applied once', async () => {
    const orderId = await startCheckout()
    const payment = pay(orderId)
    await webhook('payment.captured', { payment: entity(payment) }, { id: 'evt_same' })
    const again = await webhook('payment.captured', { payment: entity(payment) }, { id: 'evt_same' })
    assert.equal(again.body.duplicate, true)
  })
  test('payments for orders we didn’t make are ignored', async () => {
    const payment = pay('order_shop', { id: 'pay_shop' })
    const res = await webhook('payment.captured', { payment: entity(payment) })
    assert.match(res.body.result, /not a Pro order/)
    assert.equal(deps.store.orders.size, 0)
  })
  test('a failed attempt is noted, and doesn’t stop a retry from paying', async () => {
    const orderId = await startCheckout()
    const failed = pay(orderId, { id: 'pay_f', status: 'failed', error_code: 'BAD_REQUEST_ERROR', error_reason: 'payment_failed' })
    await webhook('payment.failed', { payment: entity(failed) })
    assert.equal(deps.store.orders.get(orderId).lastFailure.reason, 'payment_failed')
    assert.equal(deps.store.orders.get(orderId).status, 'created')
    const ok = pay(orderId, { id: 'pay_ok' })
    await webhook('payment.captured', { payment: entity(ok) })
    assert.equal(deps.store.orders.get(orderId).status, 'paid')
    await webhook('payment.failed', { payment: entity(failed) }) // late
    assert.equal(deps.store.orders.get(orderId).status, 'paid')
  })
  test('a full refund ends Pro; a partial one or another payment’s refund doesn’t', async () => {
    const { orderId, key, payment } = await buy()
    const refund = (p, amount, type = 'refund.processed') =>
      webhook(type, { refund: entity({ id: `rfnd_${amount}`, payment_id: p.id, amount }), payment: entity(p) })
    await refund({ ...payment, amount_refunded: 500, refund_status: 'partial' }, 500)
    assert.equal(deps.store.orders.get(orderId).status, 'paid')
    await refund({ ...payment, id: 'pay_dupe', amount_refunded: 999, refund_status: 'full' }, 999)
    assert.equal(deps.store.orders.get(orderId).status, 'paid')
    await refund({ ...payment, amount_refunded: 999, refund_status: 'full' }, 999, 'refund.created')
    assert.equal(deps.store.orders.get(orderId).status, 'paid') // until it's processed
    await refund({ ...payment, amount_refunded: 999, refund_status: 'full' }, 999)
    assert.equal(deps.store.orders.get(orderId).status, 'refunded')
    // a late capture event doesn't bring it back
    await webhook('payment.captured', { payment: entity(payment) })
    assert.equal(deps.store.orders.get(orderId).status, 'refunded')
    const v = await call(validate, 'POST', { body: { licenseKey: key, instanceId: 'ins_x' } })
    assert.deepEqual(v.body, { valid: false, reason: 'inactive_key' })
  })
  test('a lost dispute ends Pro; a won one doesn’t', async () => {
    const first = await buy()
    const dispute = (type, p) => webhook(type, { dispute: entity({ id: 'disp_1', payment_id: p.id }), payment: entity(p) })
    await dispute('payment.dispute.created', first.payment)
    await dispute('payment.dispute.won', first.payment)
    assert.equal(deps.store.orders.get(first.orderId).status, 'paid')
    const second = await buy()
    await dispute('payment.dispute.lost', second.payment)
    assert.equal(deps.store.orders.get(second.orderId).status, 'chargeback')
    assert.equal(deps.store.orders.get(second.orderId).dispute.status, 'lost')
    // a dispute event without the order id still finds the order
    const third = await buy()
    await dispute('payment.dispute.lost', { ...third.payment, order_id: null })
    assert.equal(deps.store.orders.get(third.orderId).status, 'chargeback')
  })
})

// ---- the license API ----

describe('/api/license', () => {
  const activateOn = (licenseKey, name) => call(activate, 'POST', { body: { licenseKey, name } })

  test('a key works on up to 3 Macs, and moves after deactivating one', async () => {
    const { key } = await buy()
    const ids = []
    for (const name of ['Studio', 'Air', 'Mini']) {
      const res = await activateOn(key, name)
      assert.equal(res.status, 200)
      assert.match(res.body.id, /^ins_/)
      assert.equal(res.body.email, 'ana@example.com')
      ids.push(res.body.id)
    }
    const fourth = await activateOn(key, 'Pro')
    assert.equal(fourth.status, 422)
    assert.equal(fourth.body.error, 'limit_reached')
    assert.equal((await call(deactivate, 'POST', { body: { licenseKey: key, instanceId: ids[0] } })).status, 200)
    assert.equal((await activateOn(key, 'Pro')).status, 200)
    assert.equal((await call(deactivate, 'POST', { body: { licenseKey: key, instanceId: ids[0] } })).status, 404)
  })
  test('keys match ignoring case and spaces', async () => {
    const { key } = await buy()
    assert.equal((await activateOn(`  ${key.toLowerCase().replaceAll('-', ' - ')} `, 'Air')).status, 200)
    assert.equal(normalizeKey(' m3d-abcde '), 'M3D-ABCDE')
  })
  test('validate: good while paid and active on this Mac', async () => {
    const { key } = await buy()
    const { body } = await activateOn(key, 'Air')
    const check = (instanceId) => call(validate, 'POST', { body: { licenseKey: key, instanceId } })
    assert.deepEqual((await check(body.id)).body, { valid: true })
    assert.deepEqual((await check('ins_other')).body, { valid: false, reason: 'deactivated' })
    const unknown = await call(validate, 'POST', { body: { licenseKey: newLicenseKey(), instanceId: body.id } })
    assert.deepEqual(unknown.body, { valid: false, reason: 'unknown_key' })
  })
  test('unknown, unpaid and missing keys are refused', async () => {
    assert.equal((await activateOn(newLicenseKey(), 'Air')).status, 404)
    assert.equal((await activateOn('', 'Air')).status, 400)
    assert.equal((await call(validate, 'POST', { body: { licenseKey: 'K' } })).status, 400)
  })
  test('test-mode keys stop working once the site sells in live mode', async () => {
    const { key } = await buy()
    deps.mode = 'live'
    assert.equal((await activateOn(key, 'Air')).status, 404)
  })
  test('generated keys look right and differ', () => {
    const keys = new Set(Array.from({ length: 200 }, newLicenseKey))
    assert.equal(keys.size, 200)
    for (const k of keys) assert.match(k, /^M3D(-[0-9A-HJKMNP-TV-Z]{5}){4}$/)
  })
})

// ---- Pro on the account ----

describe('/api/pro', () => {
  test('needs a valid sign-in', async () => {
    assert.equal((await call(getPro, 'GET')).status, 401)
    assert.equal((await call(getPro, 'GET', { token: 'forged' })).status, 401)
  })
  test('a server that isn’t set up says so (503), not “sign in again”', async () => {
    const { HttpError } = await import('./http.js')
    deps.verifyToken = async () => {
      throw new HttpError(503, 'not_configured', 'FIREBASE_SERVICE_ACCOUNT isn’t set on the server.')
    }
    const res = await call(getPro, 'GET', { token: 'token-ana' })
    assert.equal(res.status, 503)
    assert.equal(res.body.error, 'not_configured')
  })
  test('a purchase started while signed in belongs to that account', async () => {
    const { orderId, key } = await buy({ token: 'token-bo', source: 'app', payment: { email: 'someone-else@example.com' } })
    const res = await call(getPro, 'GET', { token: 'token-bo' })
    assert.deepEqual(res.body, {
      pro: true,
      licenseKey: key,
      email: 'someone-else@example.com',
      orderId,
      purchasedAt: NOW.toISOString(),
    })
    assert.equal((await call(getPro, 'GET', { token: 'token-ana' })).body.pro, false)
  })
  test('a purchase with the account’s verified email is found and linked', async () => {
    const { orderId, key } = await buy() // ana@example.com, no uid
    assert.equal((await call(getPro, 'GET', { token: 'token-unverified' })).body.pro, false)
    const res = await call(getPro, 'GET', { token: 'token-ana' }) // Ana@Example.com, verified
    assert.equal(res.body.licenseKey, key)
    assert.equal(deps.store.orders.get(orderId).uid, 'uid-ana')
  })
  test('refunded purchases and unpaid checkouts don’t count', async () => {
    const { payment } = await buy({ token: 'token-ana' })
    await webhook('refund.processed', { refund: entity({ id: 'rfnd_1', payment_id: payment.id, amount: 999 }), payment: entity({ ...payment, amount_refunded: 999, refund_status: 'full' }) })
    await startCheckout({ token: 'token-ana' })
    assert.equal((await call(getPro, 'GET', { token: 'token-ana' })).body.pro, false)
  })
  test('activating a key while signed in links it; not twice to different accounts', async () => {
    const { orderId, key } = await buy({ payment: { email: 'gift@example.com' } })
    const linked = await call(linkKey, 'POST', { token: 'token-bo', body: { licenseKey: ` ${key} ` } })
    assert.equal(linked.status, 200)
    assert.equal(deps.store.orders.get(orderId).uid, 'uid-bo')
    assert.equal((await call(getPro, 'GET', { token: 'token-bo' })).body.licenseKey, key)
    const again = await call(linkKey, 'POST', { token: 'token-ana', body: { licenseKey: key } })
    assert.equal(again.status, 409)
    assert.equal((await call(linkKey, 'POST', { token: 'token-ana', body: { licenseKey: 'NOPE' } })).status, 404)
    assert.equal((await call(linkKey, 'POST', { token: 'token-ana', body: {} })).status, 400)
  })
})

// ---- the email ----

test('the license email has the key, the activation link and escapes what it shows', () => {
  const mail = licenseEmail({
    order: { orderId: 'order_<1>', licenseKey: 'M3D-AAAAA-BBBBB-CCCCC-DDDDD', email: 'a@example.com' },
    macs: 3,
    price: '$9.99',
  })
  assert.equal(mail.to, 'a@example.com')
  assert.ok(mail.text.includes('M3D-AAAAA-BBBBB-CCCCC-DDDDD'))
  assert.ok(mail.text.includes('mac3dwallpaper://activate?key=M3D-AAAAA-BBBBB-CCCCC-DDDDD'))
  assert.ok(mail.html.includes('order_&lt;1&gt;'))
  assert.ok(!mail.html.includes('order_<1>'))
  // a no-reply address: the email mustn't ask for replies
  assert.ok(!/reply to this email/i.test(mail.text + mail.html))
})

describe('sending through Resend', () => {
  const message = { to: 'a@example.com', subject: 'Hi', text: 'Hello', html: '<p>Hello</p>' }
  test('needs RESEND_API_KEY', () => {
    assert.equal(resendMailer({}), null)
  })
  test('posts the email with the key, from the no-reply address', async () => {
    const calls = []
    const mailer = resendMailer({ RESEND_API_KEY: 're_test' }, async (url, init) => {
      calls.push({ url, init })
      return new Response(JSON.stringify({ id: 'email_1' }), { status: 200 })
    })
    assert.deepEqual(await mailer.send(message), { id: 'email_1' })
    assert.equal(calls[0].url, 'https://api.resend.com/emails')
    assert.equal(calls[0].init.headers.authorization, 'Bearer re_test')
    assert.deepEqual(JSON.parse(calls[0].init.body), { from: 'mac3D Wallpaper <noreply@mac3dwallpaper.com>', ...message })
  })
  test('MAIL_FROM changes the sender', async () => {
    let body
    const mailer = resendMailer({ RESEND_API_KEY: 're_test', MAIL_FROM: 'Keys <keys@example.com>' }, async (_, init) => {
      body = JSON.parse(init.body)
      return new Response('{"id":"x"}')
    })
    await mailer.send(message)
    assert.equal(body.from, 'Keys <keys@example.com>')
  })
  test('a refused email throws with Resend’s reason', async () => {
    const mailer = resendMailer({ RESEND_API_KEY: 're_test' }, async () =>
      new Response(JSON.stringify({ statusCode: 403, name: 'validation_error', message: 'The mac3dwallpaper.com domain is not verified.' }), { status: 403 }),
    )
    await assert.rejects(mailer.send(message), /Resend 403: The mac3dwallpaper.com domain is not verified/)
  })
})


describe('Firebase ID tokens', () => {
  const PROJECT = 'mac3d-wallpaper'
  let keys
  let sign
  beforeEach(async () => {
    const { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } = await import('jose')
    const { privateKey, publicKey } = await generateKeyPair('RS256')
    keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }] })
    sign = (claims = {}, { iss = `https://securetoken.google.com/${PROJECT}`, aud = PROJECT, exp = '1h', sub = 'uid-1' } = {}) =>
      new SignJWT({ email: 'a@example.com', email_verified: true, name: 'A', auth_time: Math.floor(Date.now() / 1000) - 60, ...claims })
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setIssuer(iss)
        .setAudience(aud)
        .setSubject(sub)
        .setIssuedAt()
        .setExpirationTime(exp)
        .sign(privateKey)
  })

  test('a valid token gives the uid and email', async () => {
    const { verifyFirebaseToken } = await import('./firebase.js')
    assert.deepEqual(await verifyFirebaseToken(await sign(), PROJECT, keys), {
      uid: 'uid-1',
      email: 'a@example.com',
      emailVerified: true,
      name: 'A',
    })
  })
  test('rejects another project, another issuer, expired, no subject, unknown key', async () => {
    const { verifyFirebaseToken } = await import('./firebase.js')
    const { SignJWT, generateKeyPair } = await import('jose')
    await assert.rejects(verifyFirebaseToken(await sign({}, { aud: 'other-project' }), PROJECT, keys))
    await assert.rejects(verifyFirebaseToken(await sign({}, { iss: 'https://evil.example' }), PROJECT, keys))
    await assert.rejects(verifyFirebaseToken(await sign({}, { exp: Math.floor(Date.now() / 1000) - 120 }), PROJECT, keys))
    await assert.rejects(verifyFirebaseToken(await sign({}, { sub: '' }), PROJECT, keys))
    const other = (await generateKeyPair('RS256')).privateKey
    const forged = await new SignJWT({ auth_time: 1 })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(`https://securetoken.google.com/${PROJECT}`)
      .setAudience(PROJECT)
      .setSubject('uid-1')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(other)
    await assert.rejects(verifyFirebaseToken(forged, PROJECT, keys))
  })
})

// ---- the routes load the way Vercel runs them ----

test('every API route loads without require() of ES modules (Vercel’s Node runtime refuses it)', async () => {
  const { execFileSync } = await import('node:child_process')
  const { readdirSync } = await import('node:fs')
  const routes = readdirSync(new URL('../api', import.meta.url), { recursive: true }).filter((f) => f.endsWith('.js'))
  assert.ok(routes.length >= 7)
  for (const route of routes) {
    const out = execFileSync(
      process.execPath,
      ['--no-experimental-require-module', '--input-type=module', '-e',
        `const m = await import(${JSON.stringify(new URL(`../api/${route}`, import.meta.url).href)}); console.log(typeof m.default.fetch)`],
      { encoding: 'utf8' },
    )
    assert.equal(out.trim(), 'function', route)
  }
})
