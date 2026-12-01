# mac3D Wallpaper

Layered, living 3D wallpapers for the Mac — the landing page and the macOS app.

**[Download the latest release](https://github.com/Gauravkumar4511w/mac3d-wallpaper/releases/latest)** · [Website](https://mac3d-wallpaper.vercel.app)

| Folder | What it is |
| --- | --- |
| [`landing page/`](landing%20page) | The website (React + Vite). Every world lives in `src/worlds/` (SVG/CSS) or `src/gl/worlds/` (GPU shaders). |
| [`mac app/`](mac%20app) | The menu bar app (Swift). It bundles the site's worlds and shows them on the desktop. See its [README](mac%20app/README.md). |

## Website

```bash
cd "landing page"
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

Deploy: Vercel, with **Root Directory** set to `landing page` (framework: Vite).

## Mac app

```bash
cd "mac app"
./build.sh --dmg --install   # build, refresh the site's DMG, install to /Applications
```

## Selling Pro

mac3D Wallpaper Pro ($14.99 one-time) is sold through [Dodo Payments](https://dodopayments.com), the merchant of record: it takes the payment, handles sales tax and VAT, and emails the buyer a license key. The Mac app activates keys with Dodo's public license API (`mac app/Sources/License.swift`), and a small backend on Vercel adds the rest:

| Route (`landing page/api/`) | What it does |
| --- | --- |
| `POST /api/checkout` | Makes a Dodo checkout session. The site opens it over the page (Dodo's overlay); the app opens it in the browser with your Google email filled in and the purchase tied to your account. Someone who already owns Pro gets their key back instead of paying twice. |
| `POST /api/webhooks/dodo` | Dodo's webhook: records every order, its license key, refunds and disputes in Firestore (`orders/{payment_id}`). Dodo turns keys off after a refund; a lost dispute turns the key off through Dodo's API. |
| `GET /api/pro` | Signed in with Google: the account's Pro purchase and key (bought while signed in, or with the account's email). The app activates it, so Pro follows the account to every Mac. |
| `POST /api/pro` | Links a key activated while signed in to the account. |

The code is in `landing page/server/` (`npm run test:api` runs it against fakes). If the backend is down or not set up, the site and app fall back to Dodo's plain payment link and keys still activate, so a sale never depends on it.

Both the site and the app read [`landing page/src/pro.json`](landing%20page/src/pro.json). While its `productId` is empty, Pro shows as "Coming soon" everywhere. To put it on sale:

1. **Dodo product.** In the Dodo dashboard, create a **one-time** product at the price in `pro.json`, with a **license key**: Activations Limit `3` (the `macs` value in `pro.json`), no expiration. Start in **test mode**.
2. **Server settings.** In Vercel → the `mac3d-wallpaper` project → Settings → Environment Variables, add:
   - `DODO_API_KEY`: Dodo → Developer → API Keys (a test key for a test product).
   - `DODO_WEBHOOK_SECRET`: Dodo → Developer → Webhooks → add the endpoint `https://mac3dwallpaper.com/api/webhooks/dodo` (all payment, refund, dispute, license key and entitlement grant events) → its signing secret.
   - `FIREBASE_SERVICE_ACCOUNT`: Firebase console → `mac3d-wallpaper` → Project settings → Service accounts → Generate new private key; paste the whole JSON.

   For local runs, put the same three in `landing page/.env.local` (git-ignored); `npm run dev` serves the API too.
3. **Try it in test mode.** Set `productId` to the test product's `pdt_…` id and `testMode` to `true`, deploy, buy with Dodo's test card, and check the order appears in Firestore and the key activates in an app built with that `pro.json` (`./build.sh`).
4. **Go live.** Switch to the live product's id, `testMode: false` and live Dodo keys (a live webhook endpoint has its own secret), run `./build.sh --dmg` so the downloadable app has the Pro page, and push to `main`.

## License

[MIT](LICENSE) © 2026 Gauravkumar4511w
