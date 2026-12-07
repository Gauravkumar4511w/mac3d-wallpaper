// POST /api/checkout — a Razorpay order for Pro (server/checkout.js)
// GET  /api/checkout?order=… — the checkout for an order the app started
import { createCheckout, getCheckout } from '../server/checkout.js'
import { productionDeps } from '../server/deps.js'
import { route } from '../server/http.js'

export default route({
  GET: (request) => getCheckout(request, productionDeps()),
  POST: (request) => createCheckout(request, productionDeps()),
})
