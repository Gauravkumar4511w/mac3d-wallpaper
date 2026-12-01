// GET  /api/pro — does the signed-in account own Pro? (server/pro.js)
// POST /api/pro — link a license key to the signed-in account
import { productionDeps } from '../server/deps.js'
import { route } from '../server/http.js'
import { getPro, linkKey } from '../server/pro.js'

export default route({
  GET: (request) => getPro(request, productionDeps()),
  POST: (request) => linkKey(request, productionDeps()),
})
