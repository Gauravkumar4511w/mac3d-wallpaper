// POST /api/webhooks/razorpay — payments, refunds and disputes from Razorpay (server/webhook.js)
import { productionDeps } from '../../server/deps.js'
import { route } from '../../server/http.js'
import { receiveWebhook } from '../../server/webhook.js'

export default route({ POST: (request) => receiveWebhook(request, productionDeps()) })
