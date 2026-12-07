// POST /api/license/activate — the Mac app's license API (server/license.js)
import { productionDeps } from '../../server/deps.js'
import { route } from '../../server/http.js'
import { activate } from '../../server/license.js'

export default route({ POST: (request) => activate(request, productionDeps()) })
