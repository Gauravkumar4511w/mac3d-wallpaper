// POST /api/webhooks/dodo — sales, refunds and disputes from Dodo Payments (server/webhook.js)
import { productionDeps } from '../../server/deps.js'
import { route } from '../../server/http.js'
import { receiveWebhook } from '../../server/webhook.js'

export default route({ POST: (request) => receiveWebhook(request, productionDeps()) })
