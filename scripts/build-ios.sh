#!/usr/bin/env bash
# Builds Pawprentice for the iOS Simulator from the command line, then opens it in the Simulator.
# Run from the repo folder on a Mac with Xcode:   bash scripts/build-ios.sh
# Build only, no Simulator (used by CI):          bash scripts/build-ios.sh --no-run
# Everything is also written to build-ios.log, so the whole output can be shared if something fails.
set -uo pipefail
cd "$(dirname "$0")/.."
LOG="$PWD/build-ios.log"
: > "$LOG"
exec > >(tee -a "$LOG") 2>&1

RUN=1; [ "${1:-}" = "--no-run" ] && RUN=0
step() { printf '\n==> %s\n' "$1"; }
fail() { printf '\nSTOPPED: %s\nThe full output is in %s\n' "$1" "$LOG"; exit 1; }

step "Checking tools"
[ "$(uname)" = "Darwin" ] || fail "this script needs macOS."
command -v xcodebuild >/dev/null || fail "Xcode command-line tools not found. Open Xcode once, or run: xcode-select --install"
xcodebuild -version || fail "xcodebuild is not working. If Xcode was just installed, run: sudo xcodebuild -license accept"
DEV_DIR="$(xcode-select -p)"; echo "Developer directory: $DEV_DIR"
case "$DEV_DIR" in *CommandLineTools*) fail "the command-line tools are selected instead of Xcode. Run: sudo xcode-select -s /Applications/Xcode.app/Contents/Developer";; esac
command -v node >/dev/null || fail "Node.js not found. Install the LTS version from https://nodejs.org, then run this again."
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
echo "Node $(node -v), npm $(npm -v)"
[ "$NODE_MAJOR" -ge 22 ] || fail "Node 22 or later is needed (found $(node -v)). Install the LTS version from https://nodejs.org."

step "Installing JavaScript packages"
if [ -f package-lock.json ]; then npm ci --no-audit --no-fund || fail "npm ci failed."
else npm install --no-audit --no-fund || fail "npm install failed."; fi

step "Copying the web app into the iOS project"
npx cap sync ios || fail "Capacitor sync failed."

step "Building for the iOS Simulator (the first build downloads the Capacitor package and takes a few minutes)"
DERIVED="$PWD/ios/DerivedData"
xcodebuild \
  -project ios/App/App.xcodeproj \
  -scheme App \
  -configuration Debug \
  -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$DERIVED" \
  CODE_SIGNING_ALLOWED=NO \
  build || fail "the Xcode build failed. Look for lines containing 'error:' above."

APP="$DERIVED/Build/Products/Debug-iphonesimulator/App.app"
[ -d "$APP" ] || fail "the build finished but App.app was not found at $APP"
BUNDLE_ID="$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$APP/Info.plist")"
echo "Built $APP ($BUNDLE_ID)"
[ "$RUN" = 1 ] || { step "Build succeeded"; exit 0; }

step "Starting a simulator"
UDID="$(xcrun simctl list devices booted | grep -m1 -E 'iPhone' | grep -oE '[0-9A-F]{8}-([0-9A-F]{4}-){3}[0-9A-F]{12}' || true)"
if [ -z "$UDID" ]; then
  UDID="$(xcrun simctl list devices available | grep -m1 -E '^\s+iPhone' | grep -oE '[0-9A-F]{8}-([0-9A-F]{4}-){3}[0-9A-F]{12}' || true)"
  [ -n "$UDID" ] || fail "no iPhone simulator is installed. In Xcode open Settings > Components and download an iOS simulator."
  xcrun simctl boot "$UDID" || fail "could not start the simulator."
fi
echo "Simulator: $(xcrun simctl list devices | grep "$UDID" | sed -E 's/^ +//')"
open -a Simulator --args -CurrentDeviceUDID "$UDID" || true

step "Installing and launching Pawprentice"
xcrun simctl install "$UDID" "$APP" || fail "could not install the app on the simulator."
xcrun simctl launch "$UDID" "$BUNDLE_ID" || fail "the app installed but did not launch."
step "Done. Pawprentice is running in the Simulator."
