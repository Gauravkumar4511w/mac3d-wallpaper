import pro from './pro.json'

/* mac3D Wallpaper Pro: a one-time purchase through Dodo Payments, the merchant
   of record (it takes the payment, handles sales tax and VAT, and emails the
   buyer a license key). The site needs no server: the Buy button opens Dodo's
   hosted checkout, and Dodo sends the buyer back here with their key. The Mac
   app activates the key itself (mac app/Sources/License.swift).

   src/pro.json is shared with the Mac app (build.sh bundles it):
     productId  the Dodo product ("pdt_…"). Empty = Pro isn't on sale yet.
     testMode   true for a product made in Dodo's test mode.
     price      shown on the site and in the app.
     macs       how many Macs one key works on. Keep it equal to the product's
                license key "Activations Limit" in Dodo. */

export const PRO = pro
export const PRO_ON_SALE = Boolean(pro.productId)

const CHECKOUT = pro.testMode ? 'https://test.checkout.dodopayments.com' : 'https://checkout.dodopayments.com'

// Dodo's hosted checkout for the Pro product. After paying, the buyer comes
// back to this page with ?payment_id=…&status=…&email=…&license_key=….
export function checkoutUrl() {
  const back = `${location.origin}/`
  return `${CHECKOUT}/buy/${encodeURIComponent(pro.productId)}?quantity=1&redirect_url=${encodeURIComponent(back)}`
}
