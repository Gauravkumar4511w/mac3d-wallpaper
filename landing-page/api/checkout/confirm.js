// POST /api/checkout/confirm — verify a Razorpay payment, answer its license key (server/checkout.js)
import { confirmCheckout } from '../../server/checkout.js'
import { productionDeps } from '../../server/deps.js'
import { route } from '../../server/http.js'

export default route({ POST: (request) => confirmCheckout(request, productionDeps()) })
