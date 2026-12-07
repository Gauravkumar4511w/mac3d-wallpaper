import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { HttpError } from './http.js'

/* The Firebase project the Mac app signs in to (mac3d-wallpaper), used with a
   service account (env FIREBASE_SERVICE_ACCOUNT: the JSON key from Firebase
   console → Project settings → Service accounts → Generate new private key).

   Collections written only here (the Admin SDK skips the security rules, and
   the rules give apps no access to them):
     orders/{razorpay order id}   one per Pro checkout (see orders.js)
     licenses/{sha256(key)}       license key → order, and the Macs it's active on
     webhookEvents/{id}           Razorpay webhooks already applied */

let account
function serviceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT
  if (!raw) throw new HttpError(503, 'not_configured', 'FIREBASE_SERVICE_ACCOUNT isn’t set on the server.')
  return (account ??= JSON.parse(raw))
}

function app() {
  return getApps()[0] ?? initializeApp({ credential: cert(serviceAccount()) })
}

/** Firestore paths can't contain "/"; Razorpay ids never do, but don't trust input. */
const safe = (id) => String(id).replaceAll('/', '_')

export function firestoreStore() {
  const db = getFirestore(app())
  const order = (id) => db.doc(`orders/${safe(id)}`)
  const license = (hash) => db.doc(`licenses/${safe(hash)}`)
  const read = async (ref) => {
    const snap = await ref.get()
    return snap.exists ? snap.data() : null
  }
  const stamp = (fields) => ({ ...fields, updatedAt: new Date().toISOString() })
  const ordersWhere = async (field, value) =>
    (await db.collection('orders').where(field, '==', value).get()).docs.map((d) => d.data())

  return {
    eventSeen: async (id) => (await db.doc(`webhookEvents/${safe(id)}`).get()).exists,
    markEvent: (id, info) => db.doc(`webhookEvents/${safe(id)}`).set(info),
    getOrder: (id) => read(order(id)),
    createOrder: (id, fields) => order(id).create(stamp(fields)),
    mergeOrder: (id, fields) => order(id).set(stamp(fields), { merge: true }),
    /** In a transaction: change(order) → { fields, license?: [hash, doc] } or null for
        no change. Answers the order as it is afterwards (null if there's none). */
    updateOrder: (id, change) =>
      db.runTransaction(async (t) => {
        const snap = await t.get(order(id))
        const current = snap.exists ? snap.data() : null
        const update = change(current)
        if (!update) return current
        t.set(order(id), stamp(update.fields), { merge: true })
        if (update.license) t.create(license(update.license[0]), update.license[1])
        return { ...current, ...update.fields }
      }),
    ordersByUid: (uid) => ordersWhere('uid', uid),
    ordersByEmail: (emailLower) => ordersWhere('emailLower', emailLower),
    ordersByPayment: (paymentId) => ordersWhere('paymentId', paymentId),
    getLicense: (hash) => read(license(hash)),
    /** In a transaction: change(license) → the new license, or the same one for no change. */
    updateLicense: (hash, change) =>
      db.runTransaction(async (t) => {
        const snap = await t.get(license(hash))
        const current = snap.exists ? snap.data() : null
        const next = change(current)
        if (next && next !== current) t.set(license(hash), next)
        return next
      }),
  }
}

/* A Firebase ID token from the Mac app → who it is. Checked the way Firebase
   documents for third-party JWT libraries (firebase.google.com/docs/auth/admin/verify-id-tokens):
   RS256, signed by one of Google's securetoken keys, issuer and audience the
   project, not expired, issued in the past, a non-empty subject (the uid).
   (Not firebase-admin/auth: its jwks-rsa require()s the ES-module-only jose,
   which Vercel's Node runtime refuses — every route crashed on load.) */
const GOOGLE_KEYS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
)

export async function verifyFirebaseToken(token, projectId = serviceAccount().project_id, keys = GOOGLE_KEYS) {
  const { payload } = await jwtVerify(token, keys, {
    algorithms: ['RS256'],
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
    clockTolerance: 30,
  })
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) throw new Error('bad subject')
  if (typeof payload.auth_time !== 'number' || payload.auth_time > Date.now() / 1000 + 30) throw new Error('bad auth_time')
  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : null,
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === 'string' ? payload.name : null,
  }
}
