# mac3D Wallpaper

Layered, living 3D wallpapers for the Mac — the landing page and the macOS app.

**[Download the latest release](https://github.com/Gauravkumar4511w/mac3d-wallpaper/releases/latest)** · [Website](https://mac3d-wallpaper.vercel.app)

| Folder | What it is |
| --- | --- |
| [`landing-page/`](landing-page) | The website (React + Vite). Every world lives in `src/worlds/` (SVG/CSS) or `src/gl/worlds/` (GPU shaders). |
| [`mac app/`](mac%20app) | The menu bar app (Swift). It bundles the site's worlds and shows them on the desktop. See its [README](mac%20app/README.md). |

## Website

```bash
cd landing-page
npm install
npm run dev        # http://localhost:5173
npm run build      # → dist/ (regenerates src/world-meta.json first)
```

Dev-only pages: `preview.html?world=<file>` (one SVG world, with card / layers / parallax modes) and `lab.html?world=<id>` (GPU shader lab).

The website shows every world as a pre-rendered, hardware-decoded video (so a page full of worlds stays smooth on any Mac); the app still renders them live. After adding or changing a world, re-render its media into `public/media/<id>/`:

```bash
node scripts/render-media.mjs <id> [<id> …]   # hd/card MP4 loops, posters, layer images (needs Chrome + ffmpeg)
node scripts/gl-check.mjs <id> --bench        # GPU worlds: compile check, snapshots, ms per frame
```

Deploy: Vercel, with **Root Directory** set to `landing-page` (framework: Vite).

## Mac app

```bash
cd "mac app"
./build.sh --dmg --install   # build, refresh the site's DMG, install to /Applications
```

## Selling Pro

mac3D Wallpaper Pro (one-time: ₹799 in India, $9.99 elsewhere) is paid with [Razorpay](https://razorpay.com). Razorpay only takes the payment: a small backend on Vercel makes the orders, issues and emails the license keys, and runs the license API the Mac app activates keys with (`mac app/Sources/License.swift`).

| Route (`landing-page/api/`) | What it does |
| --- | --- |
| `POST /api/checkout` | Makes a Razorpay order and records it in Firestore (`orders/{order id}`). The site opens Razorpay's checkout over the page; the app opens the site at `/?buy=order_…`, with your Google email filled in and the purchase tied to your account. Someone who already owns Pro gets their key back instead of paying twice. |
| `GET /api/checkout?order=…` | The checkout for an order the app started (the site opens it). |
| `POST /api/checkout/confirm` | After paying, the page sends Razorpay's payment id and signature; the server checks the signature, makes sure the payment is captured, issues the license key, emails it and answers it so the page can show it. |
| `POST /api/webhooks/razorpay` | Razorpay's webhook: does the same if the page closed early, and records failed attempts, refunds and disputes. A full refund or a lost dispute turns the key off. |
| `POST /api/license/activate`, `/validate`, `/deactivate` | The app's license API: a key works on up to 3 Macs at a time (`licenses/{sha256(key)}`), and only while its order is paid. |
| `GET /api/pro` | Signed in with Google: the account's Pro purchase and key (bought while signed in, or with the account's email). The app activates it, so Pro follows the account to every Mac. |
| `POST /api/pro` | Links a key activated while signed in to the account. |

The code is in `landing-page/server/` (`npm run test:api` runs it against fakes). Keys look like `M3D-XXXXX-XXXXX-XXXXX-XXXXX`. Orders and keys made with a `rzp_test_` key id don't count once the site sells with a live key.

Both the site and the app read [`landing-page/src/pro.json`](landing-page/src/pro.json): the Razorpay key id, the Macs per key, and `prices` per currency (`amount` in the smallest unit, cents or paise, and the `label` shown). Like most apps sold in India, visitors in India see and pay ₹799 (UPI, Indian cards, netbanking) and everyone else $9.99 (`defaultCurrency`): the site and app pick ₹ from the time zone (Asia/Kolkata) or an India locale and offer a switch, and the server falls back to Vercel's visitor country. While `keyId` is empty, Pro shows as "Coming soon" everywhere. To put it on sale:

1. **Razorpay account.** Sign up and finish KYC. ₹ payments work on an activated account. Charging in USD, and taking foreign cards in any currency, needs **International Payments** turned on (Account & Settings), which Razorpay approves separately. Until then only buyers paying with Indian methods can complete a purchase; setting `defaultCurrency` to `INR` shows everyone the ₹ price. Keep **auto-capture** on (the default) under Account & Settings → Payment capture.
2. **Server settings.** In Vercel → the `mac3d-wallpaper` project → Settings → Environment Variables, add:
   - `RAZORPAY_KEY_SECRET`: Razorpay → Account & Settings → API Keys → generate a key (start in **Test Mode**); its secret. The key id goes in `pro.json`.
   - `RAZORPAY_WEBHOOK_SECRET`: Razorpay → Account & Settings → Webhooks → add `https://mac3dwallpaper.com/api/webhooks/razorpay` with a secret you make up, and the events `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed` and all `payment.dispute.*`.
   - `FIREBASE_SERVICE_ACCOUNT`: Firebase console → `mac3d-wallpaper` → Project settings → Service accounts → Generate new private key; paste the whole JSON.
   - `RESEND_API_KEY`: a [Resend](https://resend.com) API key with Sending access, which emails the keys from `noreply@mac3dwallpaper.com` (`MAIL_FROM` changes the sender). The domain must be verified in Resend → Domains, whose DNS records go in at Hostinger. Without it no email is sent; the key still shows after checkout and restores through Google sign-in.

   For local runs, put the same settings in `landing-page/.env.local` (git-ignored); `npm run dev` serves the API too.
3. **Try it in test mode.** Put the `rzp_test_…` key id in `pro.json`, deploy, buy with a Razorpay test card (e.g. `4100 2800 0000 1007`, any future date and CVV) or the UPI id `success@razorpay`, and check the order appears in Firestore, the key arrives by email and activates in an app built with that `pro.json` (`./build.sh`).
4. **Go live.** Generate live API keys (and a live webhook with its own secret), put the `rzp_live_…` key id in `pro.json` and the live secrets in Vercel, run `./build.sh --dmg` so the downloadable app has the Pro page, and push to `main`.

## License

[MIT](LICENSE) © 2026 Gauravkumar4511w
