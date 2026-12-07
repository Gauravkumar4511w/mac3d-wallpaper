// POST /api/license/deactivate — the Mac app's license API (server/license.js)
import { productionDeps } from '../../server/deps.js'
import { route } from '../../server/http.js'
import { deactivate } from '../../server/license.js'

export default route({ POST: (request) => deactivate(request, productionDeps()) })
