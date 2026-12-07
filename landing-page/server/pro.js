import { HttpError, bearerToken, json, readJson } from './http.js'
import { hashKey, isPaid, proInfo } from './orders.js'

/* Pro on a Google account.

   An account owns Pro when one of its orders (orders.js) is paid; an order
   belongs to an account (`uid`) when:
     - the checkout was started while signed in (checkout.js records the uid), or
     - the buyer's email is the account's verified Google email, or
     - the person activates the order's license key while signed in.

   The app asks GET /api/pro after signing in and activates the key it gets
   back, so a purchase follows the account to every Mac. */

/** Newest paid order. */
const best = (orders, deps) =>
  orders.filter((o) => isPaid(o, deps)).sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt)))[0]

/** The account's Pro purchase, linking orders bought with its verified email. */
export async function resolvePro(user, deps) {
  const { store } = deps
  const own = best(await store.ordersByUid(user.uid), deps)
  if (own) return proInfo(own)
  if (!user.email || !user.emailVerified) return { pro: false }
  const unclaimed = (await store.ordersByEmail(user.email.toLowerCase())).filter((o) => isPaid(o, deps) && !o.uid)
  for (const order of unclaimed) await store.mergeOrder(order.orderId, { uid: user.uid })
  return proInfo(best(unclaimed, deps))
}

/** The signed-in person (a verified Firebase ID token), or null when no token was sent. */
export async function requestUser(request, deps, { required = false } = {}) {
  const token = bearerToken(request)
  if (!token) {
    if (required) throw new HttpError(401, 'sign_in_required', 'Sign in with Google first.')
    return null
  }
  try {
    return await deps.verifyToken(token)
  } catch (error) {
    if (error instanceof HttpError) throw error // e.g. the server isn't set up (503), not the person's fault
    throw new HttpError(401, 'invalid_token', 'Your sign-in has expired. Sign in again.')
  }
}

/** GET /api/pro — does this account own Pro? (and its license key) */
export async function getPro(request, deps) {
  const user = await requestUser(request, deps, { required: true })
  return json(200, await resolvePro(user, deps))
}

/** POST /api/pro { licenseKey } — link a key activated while signed in to the account. */
export async function linkKey(request, deps) {
  const user = await requestUser(request, deps, { required: true })
  const { licenseKey } = await readJson(request)
  if (typeof licenseKey !== 'string' || !licenseKey.trim()) {
    throw new HttpError(400, 'missing_key', 'Send the license key to link.')
  }
  const license = await deps.store.getLicense(hashKey(licenseKey))
  const order = license && (await deps.store.getOrder(license.orderId))
  if (!isPaid(order, deps)) throw new HttpError(404, 'unknown_key', 'That key isn’t a paid mac3D Wallpaper Pro purchase.')
  if (order.uid && order.uid !== user.uid) {
    throw new HttpError(409, 'linked_elsewhere', 'This purchase is already linked to another Google account.')
  }
  if (!order.uid) await deps.store.mergeOrder(order.orderId, { uid: user.uid })
  return json(200, proInfo(order))
}
