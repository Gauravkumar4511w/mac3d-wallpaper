// The API routes end to end, against an in-memory store and fake Dodo and
// Firebase. Run: npm run test:api
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { beforeEach, describe, test } from 'node:test'
import { createCheckout } from './checkout.js'
import { route } from './http.js'
import { getPro, hashKey, linkKey } from './pro.js'
import { receiveWebhook, verifyWebhook } from './webhook.js'

const PRODUCT = 'pdt_pro'
const SECRET = `whsec_${Buffer.from('a-test-signing-secret-32-bytes!!').toString('base64')}`
const NOW = new Date('2026-12-01T12:00:00Z')

function memoryStore() {
  const orders = new Map()
  const licenses = new Map()
  const events = new Map()
  return {
    orders,
    licenses,
    eventSeen: async (id) => events.has(id),
    markEvent: async (id, info) => void events.set(id, info),
    getOrder: async (id) => (orders.has(id) ? { ...orders.get(id) } : null),
    mergeOrder: async (id, fields) => void orders.set(id, { ...orders.get(id), ...fields }),
    ordersByUid: async (uid) => [...orders.values()].filter((o) => o.uid === uid),
    ordersByEmail: async (email) => [...orders.values()].filter((o) => o.emailLower === email),
    getLicense: async (hash) => licenses.get(hash) ?? null,
    setLicense: async (hash, fields) => void licenses.set(hash, fields),
  }
}

const USERS = {
  'token-ana': { uid: 'uid-ana', email: 'Ana@Example.com', emailVerified: true, name: 'Ana' },
  'token-bo': { uid: 'uid-bo', email: 'bo@example.com', emailVerified: true, name: 'Bo' },
  'token-unverified': { uid: 'uid-eve', email: 'ana@example.com', emailVerified: false, name: 'Eve' },
}

let deps
let dodoCalls
beforeEach(() => {
  dodoCalls = []
  deps = {
    env: { DODO_API_KEY: 'dodo_test_x', DODO_WEBHOOK_SECRET: SECRET },
    productId: PRODUCT,
    testMode: true,
    now: () => NOW,
    store: memoryStore(),
    verifyToken: async (token) => {
      if (!USERS[token]) throw new Error('bad token')
      return USERS[token]
    },
    dodo: {
      createCheckout: async (session) => {
        dodoCalls.push(['createCheckout', session])
        return { session_id: 'cks_1', checkout_url: 'https://test.checkout.dodopayments.com/session/cks_1' }
      },
      disableLicenseKey: async (id) => void dodoCalls.push(['disableLicenseKey', id]),
    },
  }
})

// ---- helpers ----

function sign(body, { id = `msg_${Math.random()}`, timestamp = Math.floor(NOW / 1000), secret = SECRET } = {}) {
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64')
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')
  return { 'webhook-id': id, 'webhook-timestamp': String(timestamp), 'webhook-signature': `v1,${signature}` }
}

async function webhook(type, data, opts) {
  const body = JSON.stringify({ business_id: 'bus_1', type, timestamp: NOW.toISOString(), data })
  const res = await route({ POST: (r) => receiveWebhook(r, deps) }).fetch(
    new Request('https://mac3dwallpaper.com/api/webhooks/dodo', { method: 'POST', body, headers: sign(body, opts) }),
  )
  return { status: res.status, body: await res.json() }
}

async function call(handler, method, { token, body, url = 'https://mac3dwallpaper.com/api/x' } = {}) {
  const headers = token ? { authorization: `Bearer ${token}` } : {}
  const res = await route({ [method]: (r) => handler(r, deps) }).fetch(
    new Request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
  )
  return { status: res.status, body: await res.json() }
}

const paid = (id, extra = {}) =>
  webhook('payment.succeeded', {
    payment_id: id,
    total_amount: 1499,
    currency: 'USD',
    product_cart: [{ product_id: PRODUCT, quantity: 1 }],
    customer: { customer_id: 'cus_1', email: 'ana@example.com', name: 'Ana' },
    metadata: {},
    ...extra,
  })

const grant = (paymentId, key) =>
  webhook('entitlement_grant.created', {
    id: `grant_${paymentId}`,
    payment_id: paymentId,
    customer_id: 'cus_1',
    status: 'Delivered',
    integration_type: 'license_key',
    license_key: { id: `lic_${paymentId}`, key, status: 'active' },
  })

// ---- signatures ----

describe('webhook signatures', () => {
  const body = '{"type":"payment.succeeded"}'
  const h = (o) => new Headers(sign(body, o))

  test('accepts a valid signature, also among several', () => {
    assert.equal(verifyWebhook(body, h(), SECRET, NOW / 1000).type, 'payment.succeeded')
    const headers = h()
    headers.set('webhook-signature', `v1,AAAA ${headers.get('webhook-signature')}`)
    assert.ok(verifyWebhook(body, headers, SECRET, NOW / 1000))
  })
  test('rejects a wrong secret, a changed body, an old timestamp, missing headers', () => {
    const other = `whsec_${Buffer.from('another-secret').toString('base64')}`
    assert.throws(() => verifyWebhook(body, h({ secret: other }), SECRET, NOW / 1000))
    assert.throws(() => verifyWebhook(body.replace('succeeded', 'failed'), h(), SECRET, NOW / 1000))
    assert.throws(() => verifyWebhook(body, h({ timestamp: NOW / 1000 - 600 }), SECRET, NOW / 1000))
    assert.throws(() => verifyWebhook(body, new Headers(), SECRET, NOW / 1000))
  })
  test('the route answers 401 to a bad signature and 503 without a secret', async () => {
    const body = JSON.stringify({ type: 'payment.succeeded', data: {} })
    const res = await route({ POST: (r) => receiveWebhook(r, deps) }).fetch(
      new Request('https://x/api/webhooks/dodo', { method: 'POST', body, headers: sign(body + ' ') }),
    )
    assert.equal(res.status, 401)
    deps.env = {}
    assert.equal((await webhook('payment.succeeded', {})).status, 503)
  })
})

// ---- orders from webhooks ----

describe('webhooks record orders', () => {
  test('a paid order with its key, in either order of arrival', async () => {
    await paid('pay_1')
    await grant('pay_1', 'KEY-ONE')
    await grant('pay_2', 'KEY-TWO') // key first…
    await paid('pay_2') // …then the payment
    for (const [id, key] of [['pay_1', 'KEY-ONE'], ['pay_2', 'KEY-TWO']]) {
      const o = deps.store.orders.get(id)
      assert.equal(o.status, 'paid')
      assert.equal(o.licenseKey, key)
      assert.equal(o.amount, 1499)
      assert.equal(o.emailLower, 'ana@example.com')
      assert.equal(o.mode, 'test')
      assert.deepEqual(deps.store.licenses.get(hashKey(key)), { paymentId: id, licenseKeyId: `lic_${id}` })
    }
  })
  test('legacy license_key.created works too, and other products are ignored', async () => {
    await paid('pay_3')
    await webhook('license_key.created', { id: 'lic_3', key: 'KEY-3', payment_id: 'pay_3', product_id: PRODUCT })
    assert.equal(deps.store.orders.get('pay_3').licenseKey, 'KEY-3')
    const other = await paid('pay_x', { product_cart: [{ product_id: 'pdt_other', quantity: 1 }] })
    assert.match(other.body.result, /another product/)
    assert.equal(deps.store.orders.has('pay_x'), false)
  })
  test('the same webhook twice is applied once', async () => {
    const first = await paid('pay_4', {}, {})
    assert.equal(first.status, 200)
    const body = JSON.stringify({ type: 'refund.succeeded', data: { payment_id: 'pay_4', is_partial: false } })
    const headers = sign(body, { id: 'msg_same' })
    const send = () =>
      route({ POST: (r) => receiveWebhook(r, deps) }).fetch(
        new Request('https://x/api/webhooks/dodo', { method: 'POST', body, headers }),
      )
    assert.equal((await (await send()).json()).duplicate, undefined)
    assert.equal((await (await send()).json()).duplicate, true)
  })
  test('late or repeated payment events never undo a payment or a refund', async () => {
    await paid('pay_5')
    await webhook('payment.failed', { payment_id: 'pay_5', product_cart: [{ product_id: PRODUCT }] })
    assert.equal(deps.store.orders.get('pay_5').status, 'paid')
    await webhook('refund.succeeded', { payment_id: 'pay_5', refund_id: 'ref_1', is_partial: false, amount: 1499 })
    await paid('pay_5')
    assert.equal(deps.store.orders.get('pay_5').status, 'refunded')
  })
  test('a partial refund keeps Pro; a full refund ends it', async () => {
    await paid('pay_6')
    await webhook('refund.succeeded', { payment_id: 'pay_6', is_partial: true, amount: 500 })
    assert.equal(deps.store.orders.get('pay_6').status, 'paid')
    assert.equal(deps.store.orders.get('pay_6').lastRefund.partial, true)
    await webhook('refund.succeeded', { payment_id: 'pay_6', is_partial: false })
    assert.equal(deps.store.orders.get('pay_6').status, 'refunded')
  })
  test('a lost dispute turns the key off at Dodo', async () => {
    await paid('pay_7')
    await grant('pay_7', 'KEY-7')
    await webhook('dispute.opened', { payment_id: 'pay_7', dispute_id: 'dis_1' })
    assert.equal(deps.store.orders.get('pay_7').status, 'paid')
    await webhook('dispute.lost', { payment_id: 'pay_7', dispute_id: 'dis_1' })
    const o = deps.store.orders.get('pay_7')
    assert.equal(o.status, 'chargeback')
    assert.equal(o.licenseStatus, 'disabled')
    assert.deepEqual(dodoCalls, [['disableLicenseKey', 'lic_pay_7']])
  })
  test('if Dodo refuses to turn the key off, the order is flagged', async () => {
    deps.dodo.disableLicenseKey = async () => {
      throw new Error('nope')
    }
    await paid('pay_8')
    await grant('pay_8', 'KEY-8')
    await webhook('dispute.lost', { payment_id: 'pay_8' })
    assert.equal(deps.store.orders.get('pay_8').needsManualRevoke, true)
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
    await paid('pay_10', { customer: { email: 'someone-else@example.com' }, metadata: { uid: 'uid-bo', source: 'app' } })
    await grant('pay_10', 'KEY-10')
    const res = await call(getPro, 'GET', { token: 'token-bo' })
    assert.deepEqual(res.body, {
      pro: true,
      licenseKey: 'KEY-10',
      email: 'someone-else@example.com',
      paymentId: 'pay_10',
      purchasedAt: NOW.toISOString(),
    })
    assert.equal((await call(getPro, 'GET', { token: 'token-ana' })).body.pro, false)
  })
  test('a purchase with the account’s verified email is found and linked', async () => {
    await paid('pay_11') // ana@example.com, no uid
    await grant('pay_11', 'KEY-11')
    assert.equal((await call(getPro, 'GET', { token: 'token-unverified' })).body.pro, false)
    const res = await call(getPro, 'GET', { token: 'token-ana' }) // Ana@Example.com, verified
    assert.equal(res.body.licenseKey, 'KEY-11')
    assert.equal(deps.store.orders.get('pay_11').uid, 'uid-ana')
  })
  test('refunded purchases don’t count', async () => {
    await paid('pay_12', { metadata: { uid: 'uid-ana' } })
    await webhook('refund.succeeded', { payment_id: 'pay_12', is_partial: false })
    assert.equal((await call(getPro, 'GET', { token: 'token-ana' })).body.pro, false)
  })
  test('activating a key while signed in links it; not twice to different accounts', async () => {
    await paid('pay_13', { customer: { email: 'gift@example.com' } })
    await grant('pay_13', 'KEY-13')
    const linked = await call(linkKey, 'POST', { token: 'token-bo', body: { licenseKey: ' KEY-13 ' } })
    assert.equal(linked.status, 200)
    assert.equal(deps.store.orders.get('pay_13').uid, 'uid-bo')
    assert.equal((await call(getPro, 'GET', { token: 'token-bo' })).body.licenseKey, 'KEY-13')
    const again = await call(linkKey, 'POST', { token: 'token-ana', body: { licenseKey: 'KEY-13' } })
    assert.equal(again.status, 409)
    assert.equal((await call(linkKey, 'POST', { token: 'token-ana', body: { licenseKey: 'NOPE' } })).status, 404)
    assert.equal((await call(linkKey, 'POST', { token: 'token-ana', body: {} })).status, 400)
  })
})

// ---- checkout ----

describe('/api/checkout', () => {
  test('a guest checkout from the site', async () => {
    const res = await call(createCheckout, 'POST', { body: { source: 'site' }, url: 'http://localhost:5173/api/checkout' })
    assert.equal(res.status, 200)
    assert.equal(res.body.url, 'https://test.checkout.dodopayments.com/session/cks_1')
    assert.deepEqual(dodoCalls[0][1], {
      product_cart: [{ product_id: PRODUCT, quantity: 1 }],
      return_url: 'http://localhost:5173/',
      metadata: { source: 'site' },
    })
  })
  test('signed in from the app: email filled in, tied to the account', async () => {
    const res = await call(createCheckout, 'POST', { token: 'token-bo', body: { source: 'app' } })
    assert.equal(res.status, 200)
    assert.deepEqual(dodoCalls[0][1].customer, { email: 'bo@example.com', name: 'Bo' })
    assert.deepEqual(dodoCalls[0][1].metadata, { source: 'app', uid: 'uid-bo' })
  })
  test('someone who already owns Pro isn’t charged twice', async () => {
    await paid('pay_20', { metadata: { uid: 'uid-bo' } })
    await grant('pay_20', 'KEY-20')
    const res = await call(createCheckout, 'POST', { token: 'token-bo', body: { source: 'app' } })
    assert.equal(res.status, 409)
    assert.equal(res.body.error, 'already_pro')
    assert.equal(res.body.licenseKey, 'KEY-20')
    assert.equal(dodoCalls.length, 0)
  })
  test('401 for a bad token, 503 when not set up, 405 for GET', async () => {
    assert.equal((await call(createCheckout, 'POST', { token: 'forged' })).status, 401)
    deps.env = {}
    assert.equal((await call(createCheckout, 'POST')).status, 503)
    const res = await route({ POST: () => {} }).fetch(new Request('https://x/api/checkout'))
    assert.equal(res.status, 405)
  })
  test('a Dodo failure becomes a clean 500', async () => {
    deps.dodo.createCheckout = async () => {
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

// ---- Firebase sign-in tokens (server/firebase.js) ----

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
  assert.ok(routes.length >= 3)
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
