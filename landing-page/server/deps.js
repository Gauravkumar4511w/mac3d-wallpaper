import pro from '../src/pro.json' with { type: 'json' }
import { dodoClient } from './dodo.js'
import { firestoreStore, verifyFirebaseToken } from './firebase.js'

/* What the API routes run with in production. The handlers take these as an
   argument, so server/api.test.js can run them against fakes.

   Server environment (Vercel → Project → Settings → Environment Variables):
     DODO_API_KEY              Dodo dashboard → Developer → API Keys (test or live,
                               matching testMode in src/pro.json)
     DODO_WEBHOOK_SECRET       Dodo dashboard → Developer → Webhooks → the endpoint
                               https://mac3dwallpaper.com/api/webhooks/dodo → signing secret
     FIREBASE_SERVICE_ACCOUNT  Firebase service account key (JSON), see firebase.js */

// A static import, so Vercel's file tracing bundles pro.json with each function
// (a createRequire() call isn't followed, and the routes crashed without it).

let deps
export function productionDeps() {
  if (deps) return deps
  let store, dodo
  deps = {
    env: process.env,
    productId: pro.productId,
    testMode: pro.testMode,
    now: () => new Date(),
    verifyToken: verifyFirebaseToken,
    // made on first use, so a route that doesn't need them works without their settings
    get store() {
      return (store ??= firestoreStore())
    },
    get dodo() {
      return (dodo ??= dodoClient({
        apiKey: process.env.DODO_API_KEY,
        base: pro.testMode ? 'https://test.dodopayments.com' : 'https://live.dodopayments.com',
      }))
    },
  }
  return deps
}
