import { HttpError, json, readJson } from './http.js'
import { requestUser, resolvePro } from './pro.js'

/* POST /api/checkout { source: "site" | "app" } → { url }

   Creates a Dodo checkout session for Pro. Signed in (the app sends its
   Firebase ID token): the email is filled in from the Google account, the
   purchase is tied to the account, and someone who already owns Pro gets a
   409 instead of paying twice. After paying, Dodo sends the buyer back to
   this site with ?payment_id=…&status=…&license_key=… (see src/Pro.jsx).

   Any failure here and the site and app fall back to Dodo's plain payment
   link, so a broken backend never stops a sale. */

export async function createCheckout(request, deps) {
  if (!deps.productId || !deps.env.DODO_API_KEY) {
    throw new HttpError(503, 'checkout_unavailable', 'Checkout isn’t set up on the server.')
  }
  const { source } = await readJson(request)
  const user = await requestUser(request, deps)

  if (user) {
    const owned = await resolvePro(user, deps.store)
    if (owned.pro) return json(409, { error: 'already_pro', message: 'You already own mac3D Wallpaper Pro.', ...owned })
  }

  const session = await deps.dodo.createCheckout({
    product_cart: [{ product_id: deps.productId, quantity: 1 }],
    ...(user?.email ? { customer: { email: user.email, ...(user.name ? { name: user.name } : {}) } } : {}),
    return_url: `${new URL(request.url).origin}/`,
    metadata: { source: source === 'app' ? 'app' : 'site', ...(user ? { uid: user.uid } : {}) },
  })
  if (!session.checkout_url) throw new HttpError(502, 'no_checkout_url', 'Dodo Payments didn’t return a checkout page.')
  return json(200, { url: session.checkout_url, sessionId: session.session_id ?? null })
}
