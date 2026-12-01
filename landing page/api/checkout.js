// POST /api/checkout — a Dodo checkout session for Pro (server/checkout.js)
import { createCheckout } from '../server/checkout.js'
import { productionDeps } from '../server/deps.js'
import { route } from '../server/http.js'

export default route({ POST: (request) => createCheckout(request, productionDeps()) })
