import { randomBytes } from 'node:crypto'
import { HttpError, json, readJson } from './http.js'
import { hashKey, isPaid } from './orders.js'

/* The license API the Mac app uses (mac app/Sources/License.swift). A key
   works on up to `macs` Macs at a time (src/pro.json); each Mac's activation
   is an instance id kept on licenses/{sha256(key)}.

   POST /api/license/activate   { licenseKey, name }        → { id, email, macs, activations }
   POST /api/license/validate   { licenseKey, instanceId }  → { valid }
   POST /api/license/deactivate { licenseKey, instanceId }  → { ok }

   Only a paid order's key works: after a full refund or a lost dispute,
   validate answers { valid: false } and the app turns Pro off. */

async function readKey(request, { instance = false } = {}) {
  const body = await readJson(request)
  const ok = (v) => typeof v === 'string' && v.trim() && v.length <= 200
  if (!ok(body.licenseKey)) throw new HttpError(400, 'missing_key', 'Paste your license key first.')
  if (instance && !ok(body.instanceId)) throw new HttpError(400, 'missing_instance', 'Send the activation’s instanceId.')
  return body
}

/** The key's license and order, or 404 / 403. */
async function paidLicense(licenseKey, deps) {
  const hash = hashKey(licenseKey)
  const license = await deps.store.getLicense(hash)
  const order = license && (await deps.store.getOrder(license.orderId))
  if (!order || order.mode !== deps.mode) {
    throw new HttpError(404, 'unknown_key', 'That key wasn’t found. Check it matches the one in your email.')
  }
  if (!isPaid(order, deps)) {
    throw new HttpError(403, 'inactive_key', 'This key isn’t active any more — it may have been refunded.')
  }
  return { hash, license, order }
}

export async function activate(request, deps) {
  const { licenseKey, name } = await readKey(request)
  const { hash, order } = await paidLicense(licenseKey, deps)
  const { macs } = deps.pro
  const id = `ins_${randomBytes(12).toString('base64url')}`
  const at = deps.now().toISOString()
  const mac = typeof name === 'string' && name.trim() ? name.trim().slice(0, 100) : 'Mac'
  const updated = await deps.store.updateLicense(hash, (license) => {
    const activations = { ...license?.activations }
    if (Object.keys(activations).length >= macs) {
      throw new HttpError(
        422,
        'limit_reached',
        `This key is already active on ${macs} Macs. Deactivate it on one of them (mac3D Wallpaper → Pro), then try again.`,
      )
    }
    activations[id] = { name: mac, activatedAt: at, checkedAt: at }
    return { ...license, activations }
  })
  return json(200, { id, email: order.email ?? null, macs, activations: Object.keys(updated.activations).length })
}

export async function validate(request, deps) {
  const { licenseKey, instanceId } = await readKey(request, { instance: true })
  let hash
  try {
    ;({ hash } = await paidLicense(licenseKey, deps))
  } catch (error) {
    if (error instanceof HttpError && (error.status === 404 || error.status === 403)) {
      return json(200, { valid: false, reason: error.code })
    }
    throw error
  }
  const at = deps.now().toISOString()
  let found = false
  await deps.store.updateLicense(hash, (license) => {
    found = Boolean(license?.activations?.[instanceId])
    if (!found) return license
    const activations = { ...license.activations, [instanceId]: { ...license.activations[instanceId], checkedAt: at } }
    return { ...license, activations }
  })
  return json(200, found ? { valid: true } : { valid: false, reason: 'deactivated' })
}

export async function deactivate(request, deps) {
  const { licenseKey, instanceId } = await readKey(request, { instance: true })
  const hash = hashKey(licenseKey)
  let found = false
  await deps.store.updateLicense(hash, (license) => {
    found = Boolean(license?.activations?.[instanceId])
    if (!found) return license
    const { [instanceId]: _removed, ...activations } = license.activations
    return { ...license, activations }
  })
  if (!found) throw new HttpError(404, 'unknown_instance', 'This Mac’s activation wasn’t found; it may already be deactivated.')
  return json(200, { ok: true })
}
