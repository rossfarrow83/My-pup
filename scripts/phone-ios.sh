#!/usr/bin/env bash
# Puts Pawprentice on your own iPhone over the cable, signed with your Apple ID (docs/phone-install.md).
# Works with a free Apple ID (a "Personal Team"): no paid developer account, no App Store, no TestFlight.
#
#   npm run phone:ios                 build, install and open it on the iPhone plugged into this Mac
#   npm run phone:ios -- --no-launch  install without opening it
#
# Optional settings (environment variables):
#   TR_TEAM_ID    your 10-character team ID. Found by itself when this Mac has exactly one Apple Development certificate.
#   TR_BUNDLE_ID  the app ID to install under. Default: a stable one made from this Mac's user and host name, because a
#                 free Apple ID can't use the store app's id, com.pawprentice.app. Keep it the same between runs, or
#                 the phone gets a second copy of the app with empty progress.
#   TR_DEVICE     the iPhone's name or identifier, when more than one is connected.
#
# What a free Apple ID can't sign is left out of this build only: push notifications (App.entitlements). Reminders
# still work, because they are local notifications. The project files are not changed.
# A free Apple ID's install stops opening after 7 days: run this again to renew it (progress is kept).
# Everything is also written to phone-ios.log.
set -uo pipefail
cd "$(dirname "$0")/.."
LOG="$PWD/phone-ios.log"
: > "$LOG"
exec > >(tee -a "$LOG") 2>&1

LAUNCH=1
for a in "$@"; do
  case "$a" in
    --no-launch) LAUNCH=0;;
    *) echo "phone:ios: unknown option $a (use --no-launch)"; exit 2;;
  esac
done
step() { printf '\n==> %s\n' "$1"; }
fail() { printf '\nSTOPPED: %s\n' "$1"; shift; for l in "$@"; do printf '  %s\n' "$l"; done; printf 'Guide: docs/phone-install.md. Full output: %s\n' "$LOG"; exit 1; }

step "1/6 Checking this Mac"
[ "$(uname)" = "Darwin" ] || fail "this needs a Mac with Xcode."
command -v xcodebuild >/dev/null || fail "Xcode wasn't found." "Install Xcode from the App Store and open it once."
case "$(xcode-select -p)" in *CommandLineTools*) fail "the command-line tools are selected instead of Xcode." "Run: sudo xcode-select -s /Applications/Xcode.app/Contents/Developer";; esac
xcrun devicectl --version >/dev/null 2>&1 || fail "this Xcode is too old to install on a phone from Terminal (needs Xcode 15 or later)." "Use the Xcode window instead: npm run ios (docs/phone-install.md, 'Or in the Xcode window')."
command -v node >/dev/null || fail "Node.js wasn't found." "Install the LTS version from https://nodejs.org, then run this again."
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ] || fail "Node 22 or later is needed (found $(node -v))."
echo "$(xcodebuild -version | head -1), Node $(node -v)"

step "2/6 Finding your team"
TEAM="${TR_TEAM_ID:-}"
if [ -z "$TEAM" ]; then
  # Each Apple Development certificate's subject carries its team ID as OU (LibreSSL and OpenSSL spell it differently).
  TEAMS="$(security find-certificate -a -c "Apple Development" -p 2>/dev/null \
    | awk '/BEGIN CERT/{c=""} {c=c $0 "\n"} /END CERT/{printf "%s", c | "openssl x509 -noout -subject"; close("openssl x509 -noout -subject")}' 2>/dev/null \
    | grep -oE 'OU ?= ?[A-Z0-9]{10}' | grep -oE '[A-Z0-9]{10}$' | sort -u)"
  N="$(printf '%s' "$TEAMS" | grep -c . || true)"
  if [ "$N" = 1 ]; then TEAM="$TEAMS"
  elif [ "$N" = 0 ]; then
    fail "this Mac has no Apple Development certificate yet." \
      "1. Open Xcode > Settings > Accounts, click +, and sign in with your Apple ID." \
      "2. Select the account, then the team ending in '(Personal Team)', then Manage Certificates > + > Apple Development." \
      "Then run this again."
  else
    fail "this Mac has certificates for more than one team: $(echo $TEAMS)." "Choose one, for example: export TR_TEAM_ID=$(printf '%s' "$TEAMS" | head -1)" "then run this again."
  fi
fi
[[ "$TEAM" =~ ^[A-Z0-9]{10}$ ]] || fail "TR_TEAM_ID should be 10 capital letters and digits (got $TEAM)."
SUFFIX="$(printf '%s@%s' "$(id -un)" "$(scutil --get LocalHostName 2>/dev/null || hostname)" | shasum | cut -c1-6)"
USERPART="$(id -un | tr 'A-Z' 'a-z' | tr -cd 'a-z0-9')"; [ -n "$USERPART" ] || USERPART=me
BUNDLE="${TR_BUNDLE_ID:-com.$USERPART.trialrun.t$SUFFIX}"
[[ "$BUNDLE" =~ ^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z][A-Za-z0-9-]*)+$ ]] || fail "TR_BUNDLE_ID should look like com.yourname.trialrun (got $BUNDLE)."
[ "$BUNDLE" != "com.pawprentice.app" ] || fail "com.pawprentice.app is the store app's id: it can't be signed by your Apple ID." "Leave TR_BUNDLE_ID unset, or use your own, such as com.yourname.trialrun."
echo "Team $TEAM, app ID $BUNDLE"

step "3/6 Finding the iPhone"
JSON="$(mktemp -t trdevices).json"
xcrun devicectl list devices --json-output "$JSON" >/dev/null 2>&1 || fail "couldn't list connected devices."
DEV="$(node -e '
const fs=require("fs"); const want=(process.argv[2]||"").toLowerCase();
const ds=((JSON.parse(fs.readFileSync(process.argv[1],"utf8")).result||{}).devices||[])
  .filter(d=>(d.hardwareProperties||{}).platform==="iOS" && (d.hardwareProperties||{}).reality!=="virtual");
const pick=ds.filter(d=>!want||[d.identifier,(d.deviceProperties||{}).name,(d.hardwareProperties||{}).udid].some(v=>String(v||"").toLowerCase()===want));
if(!pick.length){console.log("none\t"+ds.map(d=>(d.deviceProperties||{}).name).join(", "));process.exit(0);}
if(pick.length>1){console.log("many\t"+pick.map(d=>(d.deviceProperties||{}).name).join(", "));process.exit(0);}
const d=pick[0];
console.log(["one",d.identifier,(d.hardwareProperties||{}).udid||"",(d.deviceProperties||{}).name||"iPhone",(d.connectionProperties||{}).pairingState||"",(d.deviceProperties||{}).developerModeStatus||""].join("\t"));
' "$JSON" "${TR_DEVICE:-}")"
rm -f "$JSON"
IFS=$'\t' read -r KIND DEV_ID DEV_UDID DEV_NAME PAIRING DEVMODE <<< "$DEV"
case "$KIND" in
  none) fail "no iPhone found${TR_DEVICE:+ called $TR_DEVICE}." "Plug the iPhone into this Mac with a cable, unlock it and tap Trust if it asks, then run this again.";;
  many) fail "more than one iPhone is connected ($DEV_ID)." "Choose one, for example: export TR_DEVICE=\"$(echo "$DEV_ID" | cut -d, -f1)\"";;
esac
echo "$DEV_NAME ($DEV_ID)"
[ "$PAIRING" = "paired" ] || fail "$DEV_NAME isn't paired with this Mac yet." "Unlock it, tap Trust This Computer, enter the passcode, then run this again."
[ "$DEVMODE" != "disabled" ] || fail "Developer Mode is off on $DEV_NAME." "On the iPhone: Settings > Privacy & Security > Developer Mode > on. It restarts; confirm when it asks. Then run this again."
[ -n "$DEV_UDID" ] || fail "couldn't read $DEV_NAME's hardware ID."

step "4/6 Copying the app into the iOS project"
if [ -f package-lock.json ]; then npm ci --no-audit --no-fund || fail "npm ci failed."; else npm install --no-audit --no-fund || fail "npm install failed."; fi
npx cap sync ios || fail "Capacitor sync failed."

step "5/6 Building and signing for $DEV_NAME (the first build takes a few minutes)"
DERIVED="$PWD/ios/DerivedData"
# CODE_SIGN_ENTITLEMENTS= leaves out push notifications, which a free Apple ID can't sign.
xcodebuild \
  -project ios/App/App.xcodeproj -scheme App -configuration Debug \
  -destination "id=$DEV_UDID" -derivedDataPath "$DERIVED" \
  -allowProvisioningUpdates -allowProvisioningDeviceRegistration \
  DEVELOPMENT_TEAM="$TEAM" PRODUCT_BUNDLE_IDENTIFIER="$BUNDLE" CODE_SIGN_STYLE=Automatic CODE_SIGN_ENTITLEMENTS= \
  build || fail "the Xcode build failed. Look for lines containing 'error:' above." \
    "If it says no account for team $TEAM: open Xcode > Settings > Accounts and sign in with that Apple ID." \
    "If it says the app ID isn't available: set another, for example export TR_BUNDLE_ID=com.yourname.trialrun2"
APP="$DERIVED/Build/Products/Debug-iphoneos/App.app"
[ -d "$APP" ] || fail "the build finished but App.app wasn't found at $APP."

step "6/6 Installing on $DEV_NAME"
xcrun devicectl device install app --device "$DEV_ID" "$APP" || fail "the install failed." \
  "Free Apple IDs can have 3 of their own apps on a phone at once: delete one you made earlier and run this again."
if [ "$LAUNCH" = 1 ]; then
  if ! xcrun devicectl device process launch --device "$DEV_ID" "$BUNDLE" >/dev/null 2>&1; then
    printf '\nInstalled, but iOS won'"'"'t open it until you trust your Apple ID on the phone, once:\n'
    printf '  Settings > General > VPN & Device Management > your Apple ID > Trust.\n'
    printf 'Then tap Pawprentice on the home screen.\n'
    exit 0
  fi
fi
printf '\nDone. Pawprentice is on %s as a real app.\n' "$DEV_NAME"
printf 'With a free Apple ID it stops opening after 7 days: run npm run phone:ios again to renew it. Progress is kept.\n'
