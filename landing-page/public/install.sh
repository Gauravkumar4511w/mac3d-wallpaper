#!/bin/bash
# mac3D Wallpaper: install from Terminal.
#
#   curl -fsSL https://mac3dwallpaper.com/install.sh | bash
#
# What it does:
#   1. downloads the same disk image as the site's Download button,
#   2. checks the app inside is intact (its code signature),
#   3. puts it in /Applications (in ~/Applications if you can't write to
#      /Applications), replacing an older copy, and opens it.
#
# It needs no password and changes no system settings. macOS only asks you to
# approve apps that a web browser downloaded, so an app installed this way
# opens straight away. (A browser download asks once, until mac3D Wallpaper
# is notarized by Apple.)
set -euo pipefail

APP="mac3D Wallpaper"
EXE="mac3DWallpaper"
DMG_URL="https://mac3dwallpaper.com/downloads/mac3D-Wallpaper.dmg"

if [ -t 1 ]; then B=$'\033[1m'; G=$'\033[32m'; R=$'\033[31m'; N=$'\033[0m'; else B=""; G=""; R=""; N=""; fi
say() { printf '%s›%s %s\n' "$B" "$N" "$1"; }
fail() { printf '%s✗ %s%s\n' "$R" "$1" "$N" >&2; exit 1; }

# Everything runs from main(), called on the last line, so a download cut off
# halfway through never runs half a script.
main() {
  [ "$(uname -s)" = "Darwin" ] || fail "mac3D Wallpaper is a Mac app: run this in Terminal on a Mac."
  MAJOR=$(sw_vers -productVersion | cut -d. -f1)
  [ "$MAJOR" -ge 12 ] || fail "mac3D Wallpaper needs macOS 12 Monterey or later (this Mac has $(sw_vers -productVersion))."

  TMP=$(mktemp -d -t mac3d-install)
  MOUNT="$TMP/volume"
  cleanup() {
    if [ -d "$MOUNT" ]; then hdiutil detach -quiet "$MOUNT" 2>/dev/null || hdiutil detach -quiet -force "$MOUNT" 2>/dev/null || true; fi
    rm -rf "$TMP"
  }
  trap cleanup EXIT

  say "Downloading $APP…"
  curl -fL --progress-bar --retry 2 -o "$TMP/mac3D-Wallpaper.dmg" "$DMG_URL" || fail "Couldn't download $DMG_URL. Check your internet connection and try again."

  say "Checking the download…"
  mkdir -p "$MOUNT"
  hdiutil attach -quiet -nobrowse -readonly -noautoopen -mountpoint "$MOUNT" "$TMP/mac3D-Wallpaper.dmg" ||
    fail "Couldn't open the downloaded disk image. Try again."
  SRC="$MOUNT/$APP.app"
  [ -d "$SRC" ] || fail "The disk image doesn't contain $APP.app. Try again."
  codesign --verify --deep --strict "$SRC" 2>/dev/null || fail "The downloaded app is damaged (its signature doesn't check out). Try again."
  VERSION=$(/usr/bin/defaults read "$SRC/Contents/Info" CFBundleShortVersionString 2>/dev/null || echo "")

  DEST_DIR="/Applications"
  if [ ! -w "$DEST_DIR" ]; then
    DEST_DIR="$HOME/Applications"
    mkdir -p "$DEST_DIR"
  fi
  DEST="$DEST_DIR/$APP.app"

  # Quit a running copy before replacing it.
  if pgrep -x "$EXE" >/dev/null; then
    say "Quitting the running copy…"
    pkill -x "$EXE" || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do pgrep -x "$EXE" >/dev/null || break; sleep 0.3; done
  fi

  say "Installing in $DEST_DIR…"
  if [ -e "$DEST" ]; then rm -rf "$DEST" || fail "Couldn't replace the old copy in $DEST_DIR. Quit $APP and try again."; fi
  ditto "$SRC" "$DEST" || fail "Couldn't copy $APP to $DEST_DIR."

  hdiutil detach -quiet "$MOUNT" 2>/dev/null || true
  open "$DEST" || fail "Installed, but couldn't open it. Open $APP from $DEST_DIR."

  printf '%s✓ %s%s is installed and open. Look for it in the menu bar.\n' "$G" "$APP${VERSION:+ $VERSION}" "$N"
}

main "$@"
