# Putting Pawprentice on your own phone

Three ways, from quickest to most app-like. None needs an app store, and none changes the project.

| Way | Needs | Lasts | Reminders at night |
|---|---|---|---|
| Home-screen web app | Safari or Chrome | Until you delete it | Only while it is open |
| **Real app over the cable, free Apple ID** (`npm run phone:ios`) | A Mac with Xcode, a cable, your Apple ID | 7 days, then run it again | Yes (local notifications) |
| TestFlight | The paid Apple Developer Program ($99 a year) | 90 days per build | Yes, plus push |

This is the same route Flick XI took onto the phone: a cable install signed with a free Apple ID now, TestFlight once the
paid account exists.

## 1. Home-screen web app (one minute, any phone)

Open https://rossfarrow83.github.io/My-pup/ in Safari, tap **Share**, then **Add to Home Screen**. On Android, open it
in Chrome and choose **Install app**. It opens full screen and works offline. It is the website, so a few things only the
real app does (reminders while the app is closed, haptics, the native share sheet) are missing.

## 2. Real app over the cable with a free Apple ID: `npm run phone:ios`

### Once, before the first run

1. **On the Mac:** open Xcode > Settings > Accounts, click **+**, and sign in with your Apple ID. Select it, then the team
   ending in "(Personal Team)", then **Manage Certificates > + > Apple Development**. Close the window.
2. **On the iPhone:** plug it into the Mac, unlock it and tap **Trust This Computer**.
3. **Developer Mode:** on the iPhone, Settings > Privacy & Security > **Developer Mode** > on. The phone restarts; confirm
   when it asks. (The setting only appears after the phone has been plugged into a Mac with Xcode.)

### Every time

In Terminal, in the project folder (`git pull` first to get the latest):

```
npm run phone:ios
```

It checks the Mac and the phone, copies the latest app into the iOS project, builds and signs it for your iPhone, installs
it and opens it. It takes a few minutes the first time and about a minute after that. If anything is missing it stops and
says what to do; everything it printed is also in `phone-ios.log`.

The **first time only**, iOS won't open an app from a new Apple ID until you trust it: Settings > General > **VPN & Device
Management** > your Apple ID > **Trust**. Then tap Pawprentice on the home screen.

### What to know about a free Apple ID

- **7 days.** The app stops opening after 7 days. Plug the phone in and run `npm run phone:ios` again: it renews it and
  your progress is kept.
- **The app ID.** A free Apple ID can't use the store app's id `com.pawprentice.app`, so the script makes one from this
  Mac's user and host name (for example `com.ross.trialrun.t1a2b3c`) and uses the same one every time. To choose your
  own: `export TR_BUNDLE_ID=com.yourname.trialrun`. Changing it later installs a second copy with empty progress.
- **No push notifications.** A free Apple ID can't sign them, so this build leaves them out (only for this build; the
  project is unchanged). Trial reminders still work: they are local notifications scheduled on the phone.
- **Three apps.** A free Apple ID can have 3 of its own apps on a phone at once (Flick XI counts as one).
- **Settings, if needed:** `TR_TEAM_ID` (when the Mac has certificates for more than one team), `TR_DEVICE` (the
  phone's name, when more than one is plugged in). Options: `--no-launch` installs without opening it.

### Or in the Xcode window

`npm run ios` opens the project in Xcode. Select the **App** target > **Signing & Capabilities**, choose your Personal
Team, change the bundle identifier to your own, remove **Push Notifications** from the capabilities, pick the iPhone at the
top and press **Run**. The script does the same without the clicks and without changing the project.

## 3. Android: `npm run phone:android`

Needs Android Studio (opened once, so it downloads the SDK). On the phone: Settings > About phone > tap **Build number**
7 times, then Developer options > **USB debugging** on. Plug it in, tap **Allow**, then:

```
npm run phone:android
```

It builds a debug APK and installs it. Without a cable: `npm run phone:android -- --apk` and send the file to the phone,
or download the APK GitHub builds on every push (Actions > Android build > the latest run > `trial-run-debug-apk`).
Debug builds don't expire.

## 4. TestFlight (later, with the paid account)

Once the Apple Developer Program membership, the app's real ID and the App Store Connect record exist, the release
workflow builds, signs and uploads to TestFlight on every version tag (`docs/release.md`, "App Store and Google Play
uploads"). Testers then install it from Apple's TestFlight app, with no cable and no 7-day limit, and push works.

## Tests

`node --test tests/phone-install.test.js` runs both scripts on Linux against stand-ins for the Mac's tools (`xcodebuild`,
`xcrun devicectl`, `security`): the team found from the certificate, the signing settings, push left out, the stable app
ID, each stop message, and that a failed build never installs. The real check is the first run on a Mac with an iPhone.
