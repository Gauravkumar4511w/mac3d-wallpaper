import pro from './pro.json'

/* mac3D Wallpaper Pro: a one-time purchase, paid with Razorpay. Our server
   (api/, server/) makes the Razorpay order, checks the payment, issues the
   license key and emails it; the Mac app activates the key with our license
   API (mac app/Sources/License.swift).

   src/pro.json is shared with the server and the Mac app (build.sh bundles it):
     keyId            the Razorpay key id ("rzp_test_…" or "rzp_live_…"; public,
                      the checkout needs it). Empty = Pro isn't on sale yet.
     macs             how many Macs one key works on at a time.
     prices           per currency: amount (smallest unit: cents, paise) and the
                      label shown. Like most apps sold in India, buyers in India
                      pay in ₹ (UPI, Indian cards, netbanking), everyone else in $.
     defaultCurrency  for buyers outside India. */

export const PRO = pro
export const PRO_ON_SALE = Boolean(pro.keyId)
export const PRO_TEST_MODE = pro.keyId.startsWith('rzp_test_')
export const CURRENCIES = Object.keys(pro.prices)

const INDIA_TIME_ZONES = new Set(['Asia/Kolkata', 'Asia/Calcutta'])

/** True when this browser looks like it's in India: its time zone, or an "-IN" language. */
export function inIndia() {
  try {
    if (INDIA_TIME_ZONES.has(Intl.DateTimeFormat().resolvedOptions().timeZone)) return true
  } catch {
    // no Intl time zone: fall through
  }
  if (typeof navigator === 'undefined') return false
  return (navigator.languages?.length ? navigator.languages : [navigator.language]).some((l) => /-IN$/i.test(l || ''))
}

/** ₹ in India (when there's an INR price), the default currency elsewhere. */
export const localCurrency = () => (pro.prices.INR && inIndia() ? 'INR' : pro.defaultCurrency)

export const priceLabel = (currency) => (pro.prices[currency] ?? pro.prices[pro.defaultCurrency]).label
