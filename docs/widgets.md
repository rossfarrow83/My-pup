# Home-screen widgets and the night-shift Live Activity (C2, the `widgets` flag)

A widget on the phone's home screen that shows the practice puppy at a glance: its name, a mood word, the next thing
to do and, during a live trial, the night shift with a countdown. On iPhone, the night-shift countdown can also be a
Live Activity on the Lock Screen and in the Dynamic Island. Small and medium sizes on both platforms. Tapping a widget
opens the app.

**Off by default.** `flags.widgets` is `false` in `www/js/app/core/flags.js` and `www/config.js`, and the remote
switch (`flags.json`) may only turn it off (`REMOTE_POLICY` in `core/remote-flags.js`). With the flag off the module is
never fetched (`later(...)` in `main.js`), no wording is fetched, the app never calls the widget plugin, and on Android
the two widgets are not even offered in the widget list (their receivers are disabled in the manifest until the app,
with the flag on, first calls the plugin). **On the website** the flag changes nothing: the module finds no plugin and
stops (no wording, no card, nothing stored). **On iPhone** nothing happens until the owner adds the extension and the
plugin in Xcode (below); until then the app finds no plugin, exactly as on the website.

| Piece | Where |
|---|---|
| The web side: what the widget shows, when, clearing, the Me card | `www/js/app/features/widgets/index.js` |
| Wording on the widget (mood words, lines, the note) | `www/content/{en,de,cy}/widgets.json` (mapped in `features/review-plan.js`) |
| Wording of the Me card | `www/content/{en,de,cy}/strings-widgets.json` |
| Android plugin and widgets | `android/app/src/main/java/com/example/trialrun/widgets/` (`WidgetsPlugin`, `WidgetState`, `TrialRunWidget`, `TrialRunWidgetSmall`, `TrialRunWidgetMedium`), registered in `MainActivity.java`; `res/layout/trialrun_widget_*.xml`, `res/xml/trialrun_widget_*_info.xml`, `res/drawable/trialrun_widget_bg.xml`, `res/values*/trialrun_widget.xml`; two `<receiver>`s in `AndroidManifest.xml` |
| iOS plugin (App target, **not in the project yet**) | `ios/App/App/TrialRunWidgetsPlugin.swift` (also `TrialRunBridgeViewController`, which registers it) |
| iOS extension and shared files (**not in the project yet**) | `ios/App/TrialRunWidgets/Extension/` (widget bundle, home widget, Live Activity, `Info.plist`, entitlements), `ios/App/TrialRunWidgets/Shared/` (the state model and App Group store, the Live Activity's attributes) |
| Tests | `tests/widgets.js` (browser, with a stand-in plugin) |

## What the widget shows, and what it never shows

The app builds one small state (`widgetState()`) and hands it to its own plugin as JSON. The plugin keeps it on the
phone (Android: the app's SharedPreferences; iPhone: the App Group's UserDefaults, which only the app and its widget
extension can read) and redraws the widgets. **Nothing is sent over the network**, by the app or the widgets.

| Field | What |
|---|---|
| `name` | The puppy's (or kitten's) name as the person typed it, or the app's "Your puppy" |
| `mood`, `moodText` | During a trial, the trial puppy's own face (`liveMood()`: Content, Wants you, Asleep); during another live trial (the simulation's, the kitten's) Awake or Asleep by the night shift; otherwise "Ready when you are". These are game states, never health states. |
| `next` | In a live trial, the next routine moment and its time ("15:00 Walk", or "Now: Walk (until 15:30)"). Night wakings and the simulation's forecast wakings are left out: the night shift covers the night. Outside a live trial, the Road's next step, with no time. |
| `night` | Only while a live trial runs: the current or next night shift (the trial's own quiet hours, by default 23:00 to 07:00; for the simulation, the live set-up's quiet hours, an assumption), with both lines ("Starts at 23:00", "Until 07:00") so the widget switches on its own when it starts, and `activity`: whether the Live Activity should show now. |
| `labels` | Fixed wording in the person's language, including the note "A practice trial, not advice. Worried about a real animal? Phone your vet." |
| `updated`, `expires` | When it was made, and 12 hours later, when the widgets stop showing it (so nothing stale stays on a home screen if the app is not opened again, or after the flag is switched off remotely). |

Never: the person's own name, household members' names or whose turn it is, scores, answers, the account, email or
any device id. `tests/widgets.js` checks the exact fields and that none of these appear.

**When it is updated**: after every render (only if something changed), every 30 seconds while the app is open, and
when the app goes to the background; at least hourly otherwise. Widgets cannot run the app's code, so between updates
each widget moves on by itself: the night-shift countdown runs on the system clock (Android `Chronometer`, iOS
`Text(_, style: .timer)`), a task whose window has closed is hidden, and the whole state goes after `expires`. Android
also redraws every 30 minutes (`updatePeriodMillis`); the iPhone widget has timeline entries at each of these times.

**When it is cleared** (the widgets then show only "Trial Run" and "Open the app to see your puppy."):

- before the first run is finished, and so after "Start again from scratch" in Me;
- when the person unticks "Show my puppy on the widget" in Me;
- when the person signs out or deletes their account. It stays cleared (the box unticked, and Me says why) until they
  tick the box again or sign in again. Signing out keeps progress on the phone (as before), so this is what stops a
  shared phone's home screen from showing the puppy after someone signs out.

Choices are kept on the phone in `trialrun.widgets.v1` (`www/privacy.html`): `show`, `live`, `signedOut`.

## Me: "Home screen widget"

Only in the app, with the plugin there: what the widget is, what it shows right now (a text copy of the widget), the
"Show my puppy on the widget" box (on by default; the hint says anyone who sees the home screen can read the name and
the next task), and on iPhone "Night shift countdown on the Lock Screen" (**off** by default). The card is placed
after the Notifications card, or before the settings card.

## The Live Activity (iPhone, iOS 16.2 and later)

Started, updated and ended by the app through its plugin, never by push, and only when all hold: the person ticked
"Night shift countdown on the Lock Screen", Live Activities are allowed on the phone (Settings), a live trial is running
and the night shift starts within 2 hours or is going on. It shows the night shift's countdown (to the start, then to
the end), the puppy's name and the note. It ends when the night shift ends, the trial ends, the box is unticked, the
person signs out, or the widget is cleared. iOS only lets an app start a Live Activity while it is open; if the app is
in the background at that moment, the next update does it. iOS ends any Live Activity after 8 hours (12 on the Lock
Screen), which covers a night shift.

## Android: what is built, and where it was compiled

Everything is in the project: the plugin is registered in `MainActivity` and the two receivers are in the manifest
(disabled until the app enables them). **Compiled where:** this branch was written on a Linux machine with no Android
SDK (its download host is blocked there), so Gradle could not run. The Java was type-checked with `javac` against the
Android 16 framework classes (Robolectric's `android-all`, from Maven Central) and stubs of the four Capacitor classes it
uses (signatures copied from `@capacitor/android` 8.6.3), with an `R` class generated from the resource files (every
`@id`, `@layout`, `@string`, `@color`, `@drawable` and `@xml` reference checked); every XML file was checked with
`xmllint`. The CI workflow `android.yml` (debug APK) is the first full build with `aapt2`. Run it, or locally
`npx cap sync android && cd android && ./gradlew assembleDebug`, before switching the flag on.

To try it on a phone: a debug build with `widgets: true` in `www/config.js`, open the app once (this enables the
widgets), then long-press the home screen, Widgets, Trial Run. Start a live trial and check the next task, the night
shift countdown, dark mode, a tap opening the app, and that unticking the box in Me clears it.

## iPhone: owner steps in Xcode (needs a Mac and the Apple Developer account)

Nothing here is needed for the flag-off app, the website or the CI builds. The extension target is **not** added to
`ios/App/App.xcodeproj` in this branch: editing `project.pbxproj` by hand from Linux could break the CI build, and the
target needs signing with an App Group that only the account holder can create. The App target is unchanged too: the
plugin is useless without the extension and the App Group, and it is added in the same Xcode session.

1. **Apple Developer account** (Certificates, Identifiers & Profiles):
   - Identifiers, App Groups, **+**: create `group.com.example.trialrun` (or `group.` followed by the real bundle id;
     this id is a **placeholder** in three files, below).
   - The app's App ID (`com.example.trialrun`): tick **App Groups** and choose the group.
   - A new App ID for the extension: `com.example.trialrun.TrialRunWidgets`, with **App Groups** and the same group.
   - Regenerate the app's provisioning profiles and make ones for the extension (development and App Store).
2. **On the Mac**: `npm ci && npx cap sync ios`, then open `ios/App/App.xcodeproj` (`npm run ios`).
3. **Move our sources aside** so Xcode can make the target's folder: in Finder rename `ios/App/TrialRunWidgets` to
   `TrialRunWidgets-src`.
4. **File > New > Target… > iOS > Widget Extension**, Next.
   - Product Name: `TrialRunWidgets`. Team: yours. Bundle identifier: `com.example.trialrun.TrialRunWidgets`.
   - **Include Live Activity** and **Include Configuration App Intent**: both unticked (our files have both widgets).
   - Project: App. Embed in Application: App. Finish, and **Don't Activate** the new scheme (keep building `App`).
5. In the new `TrialRunWidgets` folder, **delete** the Swift files Xcode generated (Move to Trash). Move the contents
   of `TrialRunWidgets-src/Extension/` (the three `.swift` files, `Info.plist`, `TrialRunWidgets.entitlements`) and the
   `TrialRunWidgets-src/Shared/` folder into `ios/App/TrialRunWidgets/`, replacing Xcode's `Info.plist`, then delete
   the empty `TrialRunWidgets-src`. (Xcode 16 picks up files in the target's folder by itself; with an older Xcode,
   drag them into the `TrialRunWidgets` group and tick only the `TrialRunWidgets` target.)
6. **Target TrialRunWidgets**, General: Minimum Deployments **iOS 16.2**. Signing & Capabilities: your team,
   **+ Capability > App Groups**, tick the group. Build Settings: Code Signing Entitlements
   `TrialRunWidgets/TrialRunWidgets.entitlements`, Info.plist File `TrialRunWidgets/Info.plist`.
7. **The two shared files in the App target too**: select `Shared/TRWidgetState.swift` and
   `Shared/TRNightShiftAttributes.swift`, File inspector, Target Membership: tick **App** as well as TrialRunWidgets.
8. **The plugin in the App target**: right-click the `App` group, **Add Files to "App"…**, choose
   `App/TrialRunWidgetsPlugin.swift`, tick only the **App** target.
9. **Register it**: in `App/SceneDelegate.swift` change `CAPBridgeViewController()` to
   `TrialRunBridgeViewController()` (one word; the class is in the plugin file and registers the plugin).
10. **Target App**, Signing & Capabilities: **+ Capability > App Groups**, tick the same group (Xcode adds it to
    `App.entitlements`). Info: add **Supports Live Activities** (`NSSupportsLiveActivities`) = YES to `App/Info.plist`.
11. **The App Group id**, if not `group.com.example.trialrun`: change it in `Shared/TRWidgetState.swift`
    (`TRWidgetStore.appGroup`), `TrialRunWidgets.entitlements` and the App's entitlements.
12. **Build and run on a device** (Live Activities need iOS 16.2 or later; the Dynamic Island needs an iPhone 14 Pro or
    later; the Simulator shows both), with `widgets: true` in `www/config.js`. Then: add the widget (small and
    medium), start a live trial, tick "Night shift countdown on the Lock Screen" in Me and set the phone's clock or the
    trial's quiet hours so the night shift starts within 2 hours; lock the phone and check the Lock Screen; untick and
    check it ends; sign out and check the widget clears.
13. **Release builds**: `fastlane/Fastfile` signs one target today. It needs the extension's provisioning profile too
    (a second `IOS_PROVISIONING_PROFILE_BASE64`-style secret, and `export_options` `provisioningProfiles` for
    `com.example.trialrun.TrialRunWidgets`), and the App Group in both profiles. Note that the release lane removes
    `App.entitlements` when the profile lacks push (docs/notifications.md); with an App Group in that file the lane
    should remove only the push key instead. This is **not done** in this branch.
14. Commit the changed `project.pbxproj`, `SceneDelegate.swift`, `Info.plist` and entitlements, and check the CI
    `ios.yml` build.

The extension's display name and description (`TrialRunHomeWidget.swift`) and its empty-state words are English only;
add a `Localizable.strings` for German and Welsh if those languages ship on iPhone.

## What needs review

- **Wording**: `widgets.json` (mood words, lines, the note) and `strings-widgets.json`, German and Welsh drafts for a
  native speaker; the Android strings in `values-de` and `values-cy` too. The note goes to legal review
  (`review-plan.js`, P129).
- **Legal**: P129 (what shows on a home screen and the Lock Screen), P130 (App Store review notes for widgets and Live
  Activities) in `docs/legal-review-list.md`.
- **Privacy notice**: `www/privacy.html` lists `trialrun.widgets.v1` and says what the widget keeps on the phone; it
  needs the solicitor's review with the rest of the draft notice.
- **Store**: Google Play needs nothing new (no permission). App Store: see P130 and step 13.

## Testing

- Automated: `node tests/widgets.js` (flag off, the website, and the app through a stand-in plugin: the state, its
  fields, privacy, a live trial's ticks, the night shift and the Live Activity window, clearing, keyboard, 320 px,
  German and Welsh), also run through `tests/a11y.js`.
- Devices: the Android and iPhone checks above.
