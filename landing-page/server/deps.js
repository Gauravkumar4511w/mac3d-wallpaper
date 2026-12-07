import pro from '../src/pro.json' with { type: 'json' }
import { firestoreStore, verifyFirebaseToken } from './firebase.js'
import { smtpMailer } from './mail.js'
import { razorpayClient } from './razorpay.js'

/* What the API routes run with in production. The handlers take these as an
   argument, so server/api.test.js can run them against fakes.

   src/pro.json holds the Razorpay key id (public: the checkout needs it too),
   the prices (₹ in India, $ elsewhere) and Macs per license. Server environment (Vercel → Project →
   Settings → Environment Variables):
     RAZORPAY_KEY_SECRET       Razorpay dashboard → Account & Settings → API Keys:
                               the secret of the key id in src/pro.json (test or live)
     RAZORPAY_WEBHOOK_SECRET   Razorpay dashboard → Account & Settings → Webhooks →
                               https://mac3dwallpaper.com/api/webhooks/razorpay → the secret you set
     FIREBASE_SERVICE_ACCOUNT  Firebase service account key (JSON), see firebase.js
     SMTP_USER, SMTP_PASS      the support@ mailbox that emails license keys, see mail.js */

// A static import, so Vercel's file tracing bundles pro.json with each function
// (a createRequire() call isn't followed, and the routes crashed without it).

/** "test" for a rzp_test_ key: orders and keys made in one mode don't count in the other. */
export const modeOf = (keyId) => (String(keyId).startsWith('rzp_test_') ? 'test' : 'live')

let deps
export function productionDeps() {
  if (deps) return deps
  let store, razorpay, mailer
  deps = {
    env: process.env,
    pro,
    mode: modeOf(pro.keyId),
    now: () => new Date(),
    verifyToken: verifyFirebaseToken,
    // made on first use, so a route that doesn't need them works without their settings
    get store() {
      return (store ??= firestoreStore())
    },
    get razorpay() {
      return (razorpay ??= razorpayClient({ keyId: pro.keyId, keySecret: process.env.RAZORPAY_KEY_SECRET }))
    },
    get mailer() {
      return (mailer ??= smtpMailer(process.env))
    },
  }
  return deps
}
