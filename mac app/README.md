# mac3D Wallpaper — macOS app

A Mac app that puts the landing page's layered, living worlds on your
desktop: behind your icons and windows, following your cursor, with the Depth
Clock. It has a window for choosing and setting things up, and otherwise lives
in the menu bar. Universal (Apple silicon + Intel), macOS 12 or later.

## Build and run

```bash
./build.sh            # → build/mac3D Wallpaper.app
./build.sh --dmg      # also build/mac3D-Wallpaper.dmg, copied to the landing page's public/downloads/
./build.sh --install  # also replace /Applications/mac3D Wallpaper.app and relaunch it
open "build/mac3D Wallpaper.app"
```

Needs the Xcode Command Line Tools (`swiftc`), Node (the landing page's
`node_modules`), and Google Chrome the first time (it renders the app icon from
`icon/icon.html`; delete `build/AppIcon.icns` to re-render).

## How it works

- **Same worlds as the site.** `build.sh` runs the landing page's
  `npm run build:app`, which builds `wallpaper.html` (one world full screen, see
  `landing-page/src/wallpaper.jsx`) with every world in its own chunk. The app
  bundles that output in `Contents/Resources/web` and serves it to a `WKWebView`
  under `mac3d://app/…` (`BundleSchemeHandler.swift`), so it works offline.
  Add or change a world on the site, rebuild, and the app has it.
- **Desktop level.** One borderless window per display at the desktop window
  level: above the system wallpaper, below desktop icons and every app. It
  ignores clicks and appears on every Space (`DesktopWallpaper.swift`).
- **Parallax.** The app polls the cursor 60 times a second (no permissions
  needed), sends it to the page only when it moves, and the page eases toward it.
- **Power.** WebKit stops drawing whenever the desktop is fully covered by
  windows, so a hidden wallpaper costs nothing. The app also pauses while the
  displays sleep, the screen is locked or the Mac is in Low Power Mode. GPU
  ("Ultra-real") worlds draw at 30 fps and up to 1.5× resolution on the desktop.
- **Reduce Motion.** With macOS Reduce Motion on, the scene and parallax hold still.

## Window, menu and settings

**The window** opens whenever you open the app yourself (Finder, Launchpad,
Spotlight, or again while it's running), so it never seems to do nothing, even
when its menu bar icon is hidden behind the notch. On first launch it walks you
through a short setup (welcome → choose a world or "Match the time of day" →
open at login, clock, parallax, optional sign-in). After that it's Settings:

- **Wallpaper**: the world on your desktop, a gallery of every world (click to
  set, ♥ to favourite), and **Changes automatically**: keep my pick / match the
  time of day / a new world every hour / every day (hourly and daily cycle
  through your favourites, or every world if there are none).
- **Motion & Clock**: Depth Clock, parallax (Off / Subtle / Normal / Strong), pause.
- **Lock Screen**: put a world on the Mac's own Lock Screen (and screen saver)
  with widgets: weather, today's calendar, a message, the world's name. See below.
- **General**: open at login, show the menu bar icon, show the setup again.
- **Account & Sync**: optional Google sign-in (below).
- **Pro**: buy mac3D Wallpaper Pro or enter its license key (below).

While the window is open the app is in the Dock and ⌘-Tab; closing it returns
it to the menu bar. Opened by Open at Login, it starts quietly without the window.

**The menu bar menu** has the same controls: Open mac3D Wallpaper… (⌘,),
Buy mac3D Pro… (until Pro is on), Worlds, Next World, Change Automatically, Show on Lock Screen, Show Depth Clock,
Parallax, Pause Animations, Open at Login, About, Quit.

Settings live in `defaults read com.mac3d.wallpaper`.

`--render-ui <dir> [--dark] [--lock-demo]` renders every page of the window
and the setup steps to PNGs (off screen, nothing changed) — handy for checking
the design.

## Lock Screen

macOS 26 and later. **Show mac3D on the Lock Screen** plays a world behind
the Mac's own clock and password field, and as the screen saver; unlocking
works as before. The Lock Screen can follow the desktop's world (including its
automatic changes) or keep one of its own.

- **How it gets there.** The Lock Screen and screen saver play an "aerial", a
  video from macOS's catalog in `~/Library/Application Support/com.apple.wallpaper/aerials`.
  The catalog accepts local videos, so the app adds one entry, "mac3D
  Wallpaper", points it at its own video, selects it in the wallpaper store
  (`Store/Index.plist`) and restarts the wallpaper services
  (`Sources/AerialCatalog.swift`). The store is backed up first; turning the
  option off removes the entry and brings the previous wallpaper back. None of
  this is public API, so each step checks what it finds and touches nothing else.
- **The video.** Each world's 8-second loop comes from the site
  (`media/<id>/hd.mp4`, downloaded once into `~/Library/Caches`), filled to the
  main display's shape, repeated to 32 s and encoded as HEVC Main 10 at up to
  2560 px wide (`Sources/LockVideo.swift`, about 10 s on an M2).
- **Widgets** (`Sources/LockWidgets.swift`): weather (place search with Apple
  Maps, forecast from [MET Norway](https://api.met.no), free for commercial use
  with attribution), the rest of today's calendar (asks for calendar access),
  a message ("If found, please call…") and the world's name, on frosted glass,
  under the clock or in a column on the left or right. macOS only plays videos
  there, so the widgets are drawn into the video; it's redrawn while the Mac is
  unlocked whenever what they show changes: the world, the forecast (fetched
  every 30 minutes), the calendar, the day.
- **Guard.** Every 10 minutes, on unlock and after each install, the app checks
  the entry is still there (macOS rewrites the catalog when it updates its own
  aerials) and still selected, and puts it back if not. Pick another wallpaper
  in System Settings and mac3D steps back; if another app keeps taking the Lock
  Screen, it steps back and says so.
- **After macOS updates.** An update can ship a built-in catalog
  (`WallpaperAerialsExtension.appex/Contents/Resources/entries.json`) with a
  higher `version` than the downloaded one. The wallpaper service then ignores
  the downloaded catalog, and every entry added to it, until it downloads the
  next ("Loading fallback manifest" in `log show --predicate 'process ==
  "WallpaperAerialsExtension"'`). Seen with macOS 27.2.1. The app then rebuilds
  the catalog from the built-in list, keeping other apps' entries.
- Lock Screen settings stay on this Mac (`defaults read com.mac3d.wallpaper lockScreen`).

To try it without touching the real Lock Screen:

```bash
APP="build/mac3D Wallpaper.app/Contents/MacOS/mac3DWallpaper"
"$APP" --render-lock /tmp/lock --world summit --demo [--position left]   # video + PNG, installs nothing
MAC3D_UI_HEIGHT=1500 "$APP" --render-ui /tmp/ui --lock-demo                 # the settings page with sample widgets
```

`MAC3D_WALLPAPER_ROOT=<copy of the com.apple.wallpaper folder>` points the
catalog code at a copy (and skips restarting the wallpaper services).

## Sign-in and sync

Optional: sign in with Google and the world, automatic changes, favourites,
clock and parallax follow you to every Mac (pause, open at login and the menu
bar icon stay per Mac). Google sign-in runs in the system's web sign-in sheet
with PKCE; the Google ID token signs in to Firebase Auth, and the settings are
one Firestore document, `users/{uid}`, readable and writable only by that
person (`firebase/firestore.rules`). The newest change wins; a new Mac takes
the cloud copy on first sign-in. The Firebase refresh token is kept in
`~/Library/Application Support/mac3D Wallpaper/account.json` (mode 600).

To turn it on (once, in the [Firebase console](https://console.firebase.google.com)):

1. Create a project (Analytics not needed).
2. **Add app → Apple (iOS+)**, bundle ID `com.mac3d.wallpaper`, and download
   `GoogleService-Info.plist` into this folder (`mac app/`) or
   `~/.config/mac3d/`. It's git-ignored: the key ships inside the app anyway,
   but it needn't sit in the public repo.
3. **Authentication → Sign-in method → Google → Enable** (before downloading
   the plist, so it includes `CLIENT_ID`).
4. **Firestore → Create database** (Standard edition, ID `(default)`,
   production mode, no backups needed), then paste `firebase/firestore.rules`
   into **Rules** and publish.
5. `./build.sh --dmg`. The build bundles the plist; without it the Account page
   says sync isn't set up and everything else works the same.

The plist's keys identify the app, they aren't secrets: access is guarded by
the Firestore rules.

## Pro

The **Pro** page sells mac3D Wallpaper Pro and activates its license key
(`Sources/License.swift`). Pro can be bought right in the app: **Buy Pro** on
the Pro page, the **mac3D Pro** card at the bottom of the sidebar (shown until
Pro is on), **Buy mac3D Pro…** in the menu bar menu and **Buy mac3D Wallpaper
Pro…** in the app menu. Each asks the site's backend for a Razorpay order
(`POST /api/checkout`) and opens Razorpay's checkout in a window of the app
(`Sources/CheckoutWindow.swift`): a small page loaded with the site as its base
URL, so Razorpay sees the website it approved; bank pages it opens in a popup
get a window of their own. When the payment goes through, the app gets the key
for it (`POST /api/checkout/confirm`) and activates it, so Pro turns on by
itself. A payment still processing is asked about again for a few minutes, and
kept in `pending-payment.json` (mode 600) until its key is activated, so a
quit or restart doesn't lose it. **Pay in your browser** (at the bottom of the
checkout window) opens the site's checkout for the same order instead
(`/?buy=order_…`); afterwards the site shows the key with an **Activate in the
app** button, which opens `mac3dwallpaper://activate?key=…` (the URL scheme is
in `Info.plist`). The app activates the key with the backend's license API
(`POST /api/license/activate`, up to 3 Macs per key) and keeps the activation
in `~/Library/Application Support/mac3D Wallpaper/license.json` (mode 600). It
checks the key about once a day (`/api/license/validate`); only a clear "not
valid" (refunded, charged back or deactivated) turns Pro off, so it keeps
working offline. **Copy key** copies the whole key (the page shows only part
of it), to activate another Mac. **Deactivate on this Mac** frees the
activation for another Mac (`/api/license/deactivate`).

**With your Google account** (Account & Sync): Buy asks the site's backend
for a checkout with your email filled in and the purchase tied to the account
(`POST /api/checkout`); after signing in, and when you come back from the
browser after buying, the app asks `GET /api/pro` for Pro bought with the
account or its email and activates that key by itself (**Restore purchase**
does it on demand); a key activated while signed in is linked to the account
(`POST /api/pro`), so your other Macs pick it up.
`MAC3D_SITE` points the app at another site (e.g. `http://localhost:5173`).

`build.sh` bundles the landing page's `src/pro.json` (the Razorpay key id,
whose `rzp_test_` prefix means test mode, the prices and Macs per license); with
no key id the page says Pro is coming. A Mac set to India (time zone
Asia/Kolkata or region India) sees and pays ₹799, others $9.99. To try another config without rebuilding, set `MAC3D_PRO_CONFIG` to a
JSON file. Nothing is gated on Pro yet: `License.isPro` is there for the Pro
features as they're built. See the main README, "Selling Pro", to put it on sale.

## Self-test

```bash
"build/mac3D Wallpaper.app/Contents/MacOS/mac3DWallpaper" --self-test /tmp/mac3d-shots [--worlds neon,flowervalley]
```

Shows each world, saves `/tmp/mac3d-shots/<id>.png`, prints frame rate,
running animations and WebGL status, then quits.

## Installing, and one copy at a time

Opened straight from the disk image (or from a downloaded copy macOS runs
from an "App Translocation" folder), the app offers to move itself to
Applications, then opens from there (`Sources/AppLocation.swift`); Open at
Login waits until it's installed. If another copy is already running, the
newer one, or the one in Applications, stays and the other quits.

It runs on macOS 12 Monterey or later, Apple silicon and Intel. macOS 12 has
no `SMAppService`, so there Open at Login is a LaunchAgent
(`~/Library/LaunchAgents/com.mac3d.wallpaper.login.plist`); the other macOS 13
bits fall back in `Sources/Compat.swift`. The wallpaper page is built for
Safari 15 (`landing-page/vite.app.config.js`), the WebKit of macOS 12.

## Sharing it

The build is signed ad hoc, which is fine on this Mac. Every other Mac blocks
a downloaded copy the first time ("Apple could not verify 'mac3D Wallpaper'
is free of malware"): the person has to click **Open Anyway** in System
Settings → Privacy & Security (macOS 15+), or Control-click → Open (macOS
12–14). The disk image carries a short "If it won't open" note, and the site's
FAQ explains it (`#open-anyway`).

To make it open everywhere with no warning, sign it with a Developer ID and
have Apple notarize it. That needs the Apple Developer Program (paid, yearly):

1. In Xcode → Settings → Accounts (or developer.apple.com → Certificates),
   create a **Developer ID Application** certificate; it lands in the login
   keychain (`security find-identity -v -p codesigning` shows it).
2. Make an app-specific password at account.apple.com, then store the notary
   credentials once:
   `xcrun notarytool store-credentials mac3d --apple-id <email> --team-id <TEAMID>`
3. Build:

   ```bash
   MAC3D_SIGN_IDENTITY="Developer ID Application: Your Name (TEAMID)" \
   MAC3D_NOTARY_PROFILE=mac3d ./build.sh --dmg
   ```

   It signs with the Hardened Runtime (`mac3D.entitlements`: calendar access
   for the Lock Screen widget), notarizes and staples the app, then signs,
   notarizes and staples the disk image, and checks both with `spctl`. The
   "If it won't open" note is left out of a notarized disk image.
