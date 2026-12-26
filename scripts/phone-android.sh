#!/usr/bin/env bash
# Puts Pawprentice on an Android phone over USB as a real app (docs/phone-install.md). No Google Play account needed.
#
#   npm run phone:android              build a debug APK and install it on the phone plugged in
#   npm run phone:android -- --apk     build the APK only (to send to a phone another way)
#
# Needs Android Studio (for its SDK and Java 21) or ANDROID_HOME and JAVA_HOME set. Works on a Mac, Linux or Windows
# (Git Bash). Without Android Studio, download the APK that every push builds instead: GitHub > Actions > Android
# build > the latest run > trial-run-debug-apk.
set -uo pipefail
cd "$(dirname "$0")/.."
APK_ONLY=0
for a in "$@"; do
  case "$a" in
    --apk) APK_ONLY=1;;
    *) echo "phone:android: unknown option $a (use --apk)"; exit 2;;
  esac
done
step() { printf '\n==> %s\n' "$1"; }
fail() { printf '\nSTOPPED: %s\n' "$1"; shift; for l in "$@"; do printf '  %s\n' "$l"; done; printf 'Guide: docs/phone-install.md\n'; exit 1; }

step "1/4 Checking tools"
command -v node >/dev/null || fail "Node.js wasn't found." "Install the LTS version from https://nodejs.org."
if [ -z "${ANDROID_HOME:-}" ]; then
  for d in "$HOME/Library/Android/sdk" "$HOME/Android/Sdk" "${LOCALAPPDATA:-/nonexistent}/Android/Sdk"; do [ -d "$d" ] && { export ANDROID_HOME="$d"; break; }; done
fi
[ -n "${ANDROID_HOME:-}" ] && [ -d "$ANDROID_HOME" ] || fail "the Android SDK wasn't found." "Install Android Studio and open it once (it downloads the SDK), or set ANDROID_HOME."
if [ -z "${JAVA_HOME:-}" ]; then
  for d in "/Applications/Android Studio.app/Contents/jbr/Contents/Home" "/opt/android-studio/jbr" "$HOME/android-studio/jbr"; do [ -d "$d" ] && { export JAVA_HOME="$d"; break; }; done
fi
JAVA="${JAVA_HOME:+$JAVA_HOME/bin/}java"
command -v "$JAVA" >/dev/null 2>&1 || [ -x "$JAVA" ] || fail "Java wasn't found." "Android Studio includes it; or set JAVA_HOME to a Java 21."
JV="$("$JAVA" -version 2>&1 | head -1 | grep -oE '"[0-9]+' | tr -d '"')"
[ "${JV:-0}" -ge 21 ] || fail "Java 21 or later is needed (found ${JV:-none})." "Set JAVA_HOME to Android Studio's: /Applications/Android Studio.app/Contents/jbr/Contents/Home"
ADB="$ANDROID_HOME/platform-tools/adb"
echo "SDK $ANDROID_HOME, Java $JV"

step "2/4 Copying the app into the Android project"
if [ -f package-lock.json ]; then npm ci --no-audit --no-fund || fail "npm ci failed."; else npm install --no-audit --no-fund || fail "npm install failed."; fi
npx cap sync android || fail "Capacitor sync failed."

step "3/4 Building the APK (the first build downloads Gradle and takes a few minutes)"
(cd android && ./gradlew assembleDebug) || fail "the Android build failed. Look for 'error' or 'FAILURE' above."
APK="$(ls android/app/build/outputs/apk/debug/*.apk 2>/dev/null | head -1)"
[ -n "$APK" ] || fail "the build finished but no APK was found."
echo "Built $APK"
if [ "$APK_ONLY" = 1 ]; then
  printf '\nDone. Send %s to the phone (email, Drive, cable) and open it there; Android asks once to allow installs from that app.\n' "$APK"
  exit 0
fi

step "4/4 Installing on the phone"
[ -x "$ADB" ] || fail "adb wasn't found in $ANDROID_HOME/platform-tools." "In Android Studio: Settings > Android SDK > SDK Tools > Android SDK Platform-Tools."
PHONES="$("$ADB" devices | awk 'NR>1 && $2=="device"{print $1}')"
UNAUTH="$("$ADB" devices | awk 'NR>1 && $2=="unauthorized"{print $1}')"
[ -z "$UNAUTH" ] || fail "the phone hasn't allowed this computer yet." "Unlock it and tap Allow on 'Allow USB debugging?', then run this again."
N="$(printf '%s' "$PHONES" | grep -c . || true)"
[ "$N" != 0 ] || fail "no phone found." "On the phone: Settings > About phone > tap Build number 7 times, then Developer options > USB debugging on." "Plug it in with a cable, then run this again. Or use --apk and send the file to the phone."
SERIAL="${ANDROID_SERIAL:-$(printf '%s' "$PHONES" | head -1)}"
[ "$N" = 1 ] || [ -n "${ANDROID_SERIAL:-}" ] || fail "more than one phone is connected." "Choose one, for example: export ANDROID_SERIAL=$SERIAL"
"$ADB" -s "$SERIAL" install -r "$APK" || fail "the install failed." "If it says the signatures don't match, uninstall the old Pawprentice from the phone first."
PKG="$(grep -oE 'applicationId +"[^"]+"' android/app/build.gradle | grep -oE '"[^"]+"' | tr -d '"')"
"$ADB" -s "$SERIAL" shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true
printf '\nDone. Pawprentice is on the phone as a real app. Run this again to update it; progress is kept.\n'
