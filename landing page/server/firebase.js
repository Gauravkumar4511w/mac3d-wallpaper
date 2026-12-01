import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { HttpError } from './http.js'

/* The Firebase project the Mac app signs in to (mac3d-wallpaper), used with a
   service account (env FIREBASE_SERVICE_ACCOUNT: the JSON key from Firebase
   console → Project settings → Service accounts → Generate new private key).

   Collections written only here (the Admin SDK skips the security rules, and
   the rules give apps no access to them):
     orders/{payment_id}      one per Pro purchase (see webhook.js, pro.js)
     licenses/{sha256(key)}   license key → payment_id
     webhookEvents/{id}       Dodo webhooks already applied */

function app() {
  const existing = getApps()[0]
  if (existing) return existing
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT
  if (!raw) throw new HttpError(503, 'not_configured', 'FIREBASE_SERVICE_ACCOUNT isn’t set on the server.')
  return initializeApp({ credential: cert(JSON.parse(raw)) })
}

/** Firestore paths can't contain "/"; Dodo ids never do, but don't trust input. */
const safe = (id) => String(id).replaceAll('/', '_')

export function firestoreStore() {
  const db = getFirestore(app())
  const read = async (path) => {
    const snap = await db.doc(path).get()
    return snap.exists ? snap.data() : null
  }
  const ordersWhere = async (field, value) =>
    (await db.collection('orders').where(field, '==', value).get()).docs.map((d) => d.data())

  return {
    eventSeen: async (id) => (await db.doc(`webhookEvents/${safe(id)}`).get()).exists,
    markEvent: (id, info) => db.doc(`webhookEvents/${safe(id)}`).set(info),
    getOrder: (paymentId) => read(`orders/${safe(paymentId)}`),
    mergeOrder: (paymentId, fields) =>
      db.doc(`orders/${safe(paymentId)}`).set({ ...fields, updatedAt: new Date().toISOString() }, { merge: true }),
    ordersByUid: (uid) => ordersWhere('uid', uid),
    ordersByEmail: (emailLower) => ordersWhere('emailLower', emailLower),
    getLicense: (hash) => read(`licenses/${safe(hash)}`),
    setLicense: (hash, fields) => db.doc(`licenses/${safe(hash)}`).set(fields, { merge: true }),
  }
}

/** A Firebase ID token from the Mac app → who it is. */
export async function verifyFirebaseToken(token) {
  const t = await getAuth(app()).verifyIdToken(token)
  return { uid: t.uid, email: t.email ?? null, emailVerified: t.email_verified === true, name: t.name ?? null }
}
