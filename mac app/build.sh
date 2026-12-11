#!/bin/bash
# Builds "build/mac3D Wallpaper.app" (universal: Apple silicon + Intel).
#
#   ./build.sh          build the app
#   ./build.sh --dmg    also make build/mac3D-Wallpaper.dmg and copy it to the
#                       landing page (public/downloads/) for its Download buttons
#   ./build.sh --install   also replace /Applications/mac3D Wallpaper.app and relaunch it
#
# Needs: Xcode Command Line Tools (swiftc), Node (for the web build), and
# Google Chrome (only the first time, to render the app icon).
#
# Signing. Without a Developer ID the app is signed ad hoc: it runs on this Mac,
# but on every other Mac macOS refuses to open the download ("Apple could not
# verify…") until the person clicks Open Anyway in System Settings → Privacy &
# Security. To ship a build that opens everywhere (needs the Apple Developer
# Program, see README.md, "Sharing it"):
#   MAC3D_SIGN_IDENTITY="Developer ID Application: Your Name (TEAMID)"  sign with it
#   MAC3D_NOTARY_PROFILE=mac3d   also notarize and staple (a notarytool keychain
#                                profile: xcrun notarytool store-credentials mac3d)
set -euo pipefail
cd "$(dirname "$0")"

NAME="mac3D Wallpaper"
EXE="mac3DWallpaper"
APP="build/$NAME.app"
SITE="../landing-page"
SDK=$(xcrun --sdk macosx --show-sdk-path)
# The oldest macOS it runs on, from Info.plist (LSMinimumSystemVersion).
MIN_MACOS=$(plutil -extract LSMinimumSystemVersion raw Info.plist)
SIGN_ID="${MAC3D_SIGN_IDENTITY:-}"
NOTARY="${MAC3D_NOTARY_PROFILE:-}"
if [ -n "$NOTARY" ] && [ -z "$SIGN_ID" ]; then
  echo "✗ MAC3D_NOTARY_PROFILE needs MAC3D_SIGN_IDENTITY (a Developer ID Application certificate)" >&2
  exit 1
fi

echo "› web: building the wallpaper page from the landing page's worlds"
(cd "$SITE" && npm run --silent build:app >/dev/null)

echo "› swift: compiling (arm64 + x86_64, macOS $MIN_MACOS and later)"
for arch in arm64 x86_64; do
  extra=()
  if [ "$arch" = x86_64 ]; then
    # Below macOS 13 swiftc links libswiftCompatibility56.a, the Swift 5.6
    # runtime's back-deployed concurrency fixes, but the Command Line Tools now
    # ship it for Apple silicon only. Link the Intel slice without it and turn
    # off run-time exclusivity checks, whose false alarms in async code on
    # macOS 12 are the main thing it fixes. macOS 13+ has the fixes built in.
    extra=(-runtime-compatibility-version none -enforce-exclusivity=unchecked)
  fi
  swiftc -O -swift-version 5 -target "$arch-apple-macos$MIN_MACOS" -sdk "$SDK" ${extra[@]+"${extra[@]}"} \
    Sources/*.swift -o "build/$EXE-$arch"
done
lipo -create -output "build/$EXE" "build/$EXE-arm64" "build/$EXE-x86_64"

[ -f build/AppIcon.icns ] || ./icon/make-icon.sh

echo "› bundle: $APP"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "build/$EXE" "$APP/Contents/MacOS/$EXE"
cp Info.plist "$APP/Contents/Info.plist"
cp build/AppIcon.icns "$APP/Contents/Resources/AppIcon.icns"
cp -R build/web "$APP/Contents/Resources/web"

# World thumbnails for the window's gallery: the site's card posters, shrunk.
mkdir -p "$APP/Contents/Resources/thumbs"
for card in "$SITE"/public/media/*/card.jpg; do
  id=$(basename "$(dirname "$card")")
  sips -Z 480 -s formatOptions 80 "$card" --out "$APP/Contents/Resources/thumbs/$id.jpg" >/dev/null
done

# Google sign-in + settings sync: the Firebase app config, when present (see
# README.md, "Sign-in and sync"). Without it the app works, sync is just off.
# Looked for here, then in ~/.config/mac3d/ (kept out of git: it holds the
# Firebase API key, which ships inside the app but needn't sit in a public repo).
SYNC_CONFIG=""
for f in GoogleService-Info.plist "$HOME/.config/mac3d/GoogleService-Info.plist"; do
  [ -f "$f" ] && { SYNC_CONFIG="$f"; break; }
done
if [ -n "$SYNC_CONFIG" ]; then
  cp "$SYNC_CONFIG" "$APP/Contents/Resources/GoogleService-Info.plist"
  echo "› sync: bundled $SYNC_CONFIG"
else
  echo "› sync: no GoogleService-Info.plist — Google sign-in is off in this build"
fi

# mac3D Wallpaper Pro: the Razorpay key id, price and Macs per key, shared with
# the site (see the landing page's src/pro.js). Without a keyId, Pro isn't on sale.
cp "$SITE/src/pro.json" "$APP/Contents/Resources/pro.json"
PRO_KEY=$(plutil -extract keyId raw "$SITE/src/pro.json" 2>/dev/null || true)
if [ -n "$PRO_KEY" ]; then
  case "$PRO_KEY" in rzp_test_*) PRO_MODE="TEST mode" ;; *) PRO_MODE="live" ;; esac
  echo "› pro: on sale — Razorpay $PRO_KEY ($PRO_MODE)"
else
  echo "› pro: not on sale (no keyId in landing-page/src/pro.json)"
fi

# No stray extended attributes (Finder info, quarantine): codesign refuses them.
xattr -cr "$APP"
if [ -n "$SIGN_ID" ]; then
  # Developer ID + Hardened Runtime + secure timestamp: what notarization needs.
  codesign --force --options runtime --timestamp --entitlements mac3D.entitlements --sign "$SIGN_ID" "$APP"
  echo "› signed: $SIGN_ID"
else
  # Ad-hoc signature: fine on this Mac; other Macs block the download (above).
  codesign --force --sign - "$APP"
  echo "› signed ad hoc (no MAC3D_SIGN_IDENTITY): other Macs will ask for Open Anyway"
fi
codesign --verify --deep --strict "$APP"

# Notarize the app and staple its ticket, so it opens offline too once copied
# out of the disk image.
notarize() { # file
  echo "› notarize: $(basename "$1") (a few minutes)"
  xcrun notarytool submit "$1" --keychain-profile "$NOTARY" --wait --timeout 30m
}
if [ -n "$NOTARY" ]; then
  ZIP="build/$EXE-notarize.zip"
  rm -f "$ZIP"
  ditto -c -k --keepParent "$APP" "$ZIP"
  notarize "$ZIP"
  rm -f "$ZIP"
  xcrun stapler staple "$APP"
  spctl --assess --type execute -vv "$APP"
fi
echo "✓ $APP ($(du -sh "$APP" | cut -f1))"

if [[ " $* " == *" --dmg "* ]]; then
  DMG="build/mac3D-Wallpaper.dmg"
  STAGE=$(mktemp -d)
  ditto "$APP" "$STAGE/$NAME.app"
  ln -s /Applications "$STAGE/Applications"
  if [ -z "$NOTARY" ]; then
    # Not notarized: say how to get past macOS's first-open block.
    cp dmg/How-to-open.txt "$STAGE/If it won’t open.txt"
  fi
  rm -f "$DMG"
  # HFS+ mounts on every macOS; compressed (UDZO).
  hdiutil create -quiet -volname "$NAME" -fs HFS+ -srcfolder "$STAGE" -ov -format UDZO "$DMG"
  rm -rf "$STAGE"
  if [ -n "$SIGN_ID" ]; then
    codesign --force --timestamp --sign "$SIGN_ID" "$DMG"
  fi
  if [ -n "$NOTARY" ]; then
    notarize "$DMG"
    xcrun stapler staple "$DMG"
    spctl --assess --type open --context context:primary-signature -vv "$DMG"
  fi
  hdiutil verify -quiet "$DMG"
  mkdir -p "$SITE/public/downloads"
  cp "$DMG" "$SITE/public/downloads/mac3D-Wallpaper.dmg"
  echo "✓ $DMG → landing-page/public/downloads/"
fi

if [[ " $* " == *" --install "* ]]; then
  # Replace the whole bundle: copying over it would leave stale files behind
  # and break its signature.
  pkill -f "/Applications/$NAME.app/Contents/MacOS/$EXE" || true
  sleep 1
  rm -rf "/Applications/$NAME.app"
  ditto "$APP" "/Applications/$NAME.app"
  codesign --verify --deep "/Applications/$NAME.app"
  open "/Applications/$NAME.app"
  echo "✓ installed and launched /Applications/$NAME.app"
fi
