// POST /api/license/validate — the Mac app's license API (server/license.js)
import { productionDeps } from '../../server/deps.js'
import { route } from '../../server/http.js'
import { validate } from '../../server/license.js'

export default route({ POST: (request) => validate(request, productionDeps()) })
