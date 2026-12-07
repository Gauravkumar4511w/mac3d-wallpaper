import pro from './pro.json'

/* mac3D Wallpaper Pro: a one-time purchase, paid with Razorpay. Our server
   (api/, server/) makes the Razorpay order, checks the payment, issues the
   license key and emails it; the Mac app activates the key with our license
   API (mac app/Sources/License.swift).

   src/pro.json is shared with the server and the Mac app (build.sh bundles it):
     keyId     the Razorpay key id ("rzp_test_…" or "rzp_live_…"; public, the
               checkout needs it). Empty = Pro isn't on sale yet.
     price     shown on the site and in the app.
     amount    what Razorpay charges, in the currency's smallest unit (cents).
     currency  ISO code, e.g. "USD".
     macs      how many Macs one key works on at a time. */

export const PRO = pro
export const PRO_ON_SALE = Boolean(pro.keyId)
export const PRO_TEST_MODE = pro.keyId.startsWith('rzp_test_')
