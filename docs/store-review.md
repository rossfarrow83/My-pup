# Store readiness: App Review, Google Play review and the native-only pieces

Everything here is built and **off**. The website is unchanged until a flag or setting below is switched on. The
store listing text, privacy label and data safety answers are in the private business repo
(`trial-run-business/docs/store-listing.md`).

| Item | Switch | Code | Needs before it can go on |
|---|---|---|---|
| 1. App Review demo account | `flags.reviewerDemo`, `config.js` `reviewUrl`; Worker `REVIEW_DEMO = "on"` | `features/store/review.js`, `js/cloud.js` `signInWithTokenHash`, `worker/email/src/store.ts` (`/review/sign-in`), `review_demo_reset()` in migration 0009 | A demo account in Supabase, two Worker secrets, migration 0009 |
| 2. AI helper consent and "Report this answer" | `flags.aiConsent` | `features/store/ai.js`, `js/ask.js` (hooks), `strings-store.json`, migration 0009, admin console "AI answers" tab | Migration 0009; privacy notice update (below) |
| 3. Native share sheet | `flags.nativeShare` | `features/store/native.js` | A native build (`npx cap sync`) |
| 4. No exact alarms on Android | always (native Android only) | `AndroidManifest.xml`, `features/store/native.js` | Nothing |
| 5. iPhone and iPad | always (iOS project) | `ios/App/App.xcodeproj/project.pbxproj`, `ios/App/App/Info.plist` | iPad screenshots (13-inch); the iPad layout check below |
| 6. Universal links and App Links | `flags.appLinks`, `config.js` `appLinkHosts` | `features/store/links.js`, `www/.well-known/` | A custom domain, Apple team ID, Android signing fingerprint, native project changes (below) |
| 7. Moderator email alerts | Worker `MODERATOR_EMAIL` | migration 0010, `worker/email` | Migrations 0006 and 0010, the email Worker running |
| 8. Turnstile checked on the server | `config.js` `turnstileSiteKey` + `waitlistUrl` (and `concernUrl`); Worker `TURNSTILE_SECRET` | `join.html`, `js/pages.js`, `worker/email/src/store.ts` (`/forms/waitlist`, `/forms/concern`) | A Turnstile widget in Cloudflare |
| 9. Notifications and remote push | `flags.nativePush`, `config.js` `nativePushReady`; Worker `PUSH_SENDING` + APNs/FCM keys | `features/notify/`, `worker/push`, migration 0027, `App.entitlements`, `scripts/native-config.mjs` | APNs key, Firebase project, privacy label and data safety answers (below) |
| 11. Privacy manifest, export compliance, store pictures | always (iOS project; scripts) | `ios/App/App/PrivacyInfo.xcprivacy`, `Info.plist`, `scripts/store-screenshots.mjs`, `scripts/feature-graphic.mjs` | Xcode's privacy report and the encryption answer confirmed (below) |

Tests: `tests/store.js` (browser, every item with stand-ins), `worker/email/test/store.test.ts`,
`supabase/tests/store_check.sql`, `tests/admin-api.test.mjs`.

## 1. The App Review demo account

**Why.** Apple (guideline 2.1) and Google Play ("App access") need working sign-in details. Our sign-in is a magic
link or a one-time code sent by email, which a reviewer cannot receive. Supabase's built-in "test OTP" setting
(`auth.sms.test_otp`) only works for **phone** sign-in, and the app has no phone sign-in, so it cannot be used here.
Instead, one configured address may sign in with a fixed code, checked on the server.

**How it works.** The reviewer uses the normal account card in Me: types the demo address, taps "Email me a sign-in
link", then types the fixed code where the emailed code goes. The app first asks Supabase as usual. Only if Supabase
says the code is wrong, and the code is 8 to 10 digits, the app sends the address and code once to the email
Worker's `/review/sign-in`. The Worker:

- answers 404 unless `REVIEW_DEMO = "on"`, both secrets are set and the `REVIEW_LIMITER` rate limiting binding is there;
- compares the address and the code with `REVIEW_DEMO_EMAIL` and `REVIEW_DEMO_CODE` in constant time, and answers
  401 for anything else (10 tries a minute in all with the `REVIEW_LIMITER` binding; a limiter error refuses the try);
- calls `review_demo_reset(email)` (service role only), which puts the demo account back to a known, part-way state:
  first name Alex, England, a Labrador, a puppy called Biscuit, the breed matcher and lessons 1 to 4 done;
- asks Supabase Auth for a one-time sign-in token for that address (`generate_link`, service role) and returns only
  the token hash, which the app exchanges with `verifyOtp` (`TRCloud.signInWithTokenHash`).

Nothing in the app or the repository knows the address or the code. Everyone else's codes behave exactly as before.

**Set-up (once).**

1. Use an address you control that is only for App Review, for example a new mailbox on your own domain. Do not use a
   personal address.
2. Supabase dashboard → Authentication → Users → **Add user** → that address, "Auto confirm user" ticked. It needs no
   password. Do **not** add it to `admin_users`.
3. Run migration `0009_store.sql` (and `0010_moderator_alerts.sql`) in the SQL editor, after 0001 to 0008.
4. Email Worker (`worker/email`):
   ```
   npx wrangler secret put REVIEW_DEMO_EMAIL     # the address from step 1
   npx wrangler secret put REVIEW_DEMO_CODE      # 10 random digits (8 is the minimum), e.g. node -e "console.log(require('crypto').randomInt(1000000000, 9999999999))"
   ```
   In `wrangler.toml` set `REVIEW_DEMO = "on"` and add the app's origins to `ALLOWED_ORIGINS`:
   `capacitor://localhost` (iOS) and `https://localhost` (Android). Keep the `[[ratelimits]]` `REVIEW_LIMITER` block
   (the demo sign-in is off without it). Deploy with `npx wrangler deploy`.
5. `www/config.js`: `reviewUrl: "https://<your email Worker>/review/sign-in"` and `flags.reviewerDemo: true`. This
   also switches it on for the website, which is harmless: only the demo address with the demo code gets in.
6. Build the app and try it on a real phone before you submit.

**Between reviews.** Change the code for each submission (`wrangler secret put REVIEW_DEMO_CODE`) and paste the new
one into the review notes. When no review is waiting you can set `REVIEW_DEMO = "off"`; the route then answers 404.

### App Review notes (App Store Connect → App Review Information → Notes)

Fill the sign-in fields with the demo address and the current code, then paste:

> Sign-in is optional: the whole course, the puppy simulation and the test work without an account.
>
> To see a signed-in account with progress: open the Me tab, type the demo email address above in "Email", tap
> "Email me a sign-in link", then type the code above in "Code from the email" and tap "Sign in with the code". (The
> app normally emails a one-time code; this demo address accepts the fixed code instead, so no email is needed.)
>
> The AI helper ("Ask about your puppy", in the Learn tab) asks for consent before the first question, and names
> Anthropic as the company that writes the answers. Each answer has a "Report this answer" link. Consent can be
> withdrawn in Me. The app gives general preparation information, not veterinary advice.
>
> Accounts are made by signing in with an email address; there are no passwords. A signed-in person can delete their
> account in the Me tab ("Delete my account"), and on the web at delete-account.html.

Check the last paragraph against the build you submit (the account card wording, and that account deletion is
reachable) before pasting.

### Google Play (Play Console → App content → App access)

Choose "All or some functionality is restricted", add one set of instructions named "Demo account", with the demo
address as the username, the code as the password, and the same steps as above.

## 2. AI helper consent and "Report this answer"

- **Consent (Apple 5.1.2(i)).** With `aiConsent` on, the question box first shows a screen that names Anthropic, says
  what is sent (the question, the chosen place, up to four earlier questions and answers from the same visit) and
  what is not (name, email, account), links to the privacy notice and says the answers are not veterinary advice.
  Nothing is sent until the person taps "I agree". The choice is kept on the device (`trialrun.ai.v1`: granted,
  version `ai-helper-1`, time) and, when signed in, in `consents` (kind `ai_helper`, with the exact wording). Me shows
  the choice and its date with "Withdraw consent"; after withdrawing, the consent screen comes back before anything
  else is sent. Changing `CONSENT_VERSION` in `features/store/ai.js` asks everyone again.
- **Report this answer (Google Play AI-generated content policy).** Under each answer. The person picks a reason
  (could cause harm, wrong or misleading, offensive, something else) and may add a note. `report_ai_answer()` saves
  the question, the answer, the note, the reason, the answer id (also in the ask Worker's log), the safety flag and
  the place, and returns a reference. Limits: 20 a day per signed-in person, 100 an hour from everyone not signed
  in. Without Supabase it becomes a "Report this answer by email" link to `supportEmail`.
- **Moderation.** Admin console → **AI answers** (shown with `aiConsent` on): oldest first, close with "action taken"
  or "nothing to do" and a reason, recorded in the audit log. A new report also queues a moderator alert (item 7).
- **Still to do by the owner:** update the privacy notice for the consent record, the earlier questions sent for
  context, and the reports table (what, why, how long); decide how long closed reports are kept (there is no
  automatic clean-up yet); `admin_export_user()` does not include `ai_answer_reports` yet (one line to add for
  subject access requests).

## 3. Native share sheet

With `nativeShare` on, in the iOS and Android apps the share card picture is written to the app's cache folder
(`@capacitor/filesystem`) and shared through the system share sheet (`@capacitor/share`) with the line and the site
link. If the picture cannot be written, the line and the link are shared alone. On the website, or with the flag
off, the card works as before: Web Share with the picture where the browser allows it, otherwise "Download the
picture" and "Copy the link". Android's `FileProvider` (`res/xml/file_paths.xml`) already covers the cache folder.

## 4. No exact alarms on Android

Google Play only allows `SCHEDULE_EXACT_ALARM` and `USE_EXACT_ALARM` for alarm clock and calendar apps. The
local-notifications plugin declares `SCHEDULE_EXACT_ALARM`, so `AndroidManifest.xml` now removes both with
`tools:node="remove"`. In the Android app every reminder is scheduled with `isExactNotification: false` (the plugin
is wrapped in `features/store/native.js`, so the trial's reminders code is unchanged), and the trial no longer offers
"Allow reminders on time". Android may deliver a reminder a few minutes late, especially when the phone is idle.
In Play Console you no longer need an exact alarm declaration.

## 5. iPhone and iPad (approved by the owner, 29 December 2026)

Version 1 is offered for **iPhone and iPad**. Earlier it was iPhone only; the owner approved iPad at launch on
29 December 2026.

- `project.pbxproj`: `TARGETED_DEVICE_FAMILY = "1,2"` in both of the App target's build configurations (Debug and
  Release). There is no other target.
- `Info.plist`: `UISupportedInterfaceOrientations~ipad` lists all four orientations (portrait, upside-down portrait,
  landscape left and right), there is a launch storyboard (`LaunchScreen`), and there is no `UIRequiresFullScreen`, so
  the app works in Split View, Slide Over and Stage Manager (iPadOS asks for exactly these three things). The App icon
  is a single universal 1024 px image, which covers iPad.
- `tests/store.js` checks all of this, so it cannot slip back to iPhone only by accident.
- Android needed no change for tablets, foldables and Chromebooks (`docs/devices.md`, "Android").

**Before submitting:**

1. Look at every screen at iPad sizes, including Split View and Slide Over. The app's own layouts for tablets and
   computers (the `wideLayouts` flag, `docs/devices.md`) are **on as shipped** since December 2026 (the owner's
   decision), so an iPad gets its own layout: the navigation rail, the Road beside its next stop, a lesson beside the
   list of lessons, Me in two columns (App Review guideline 2.4.1: a native iPad app is judged on its iPad layout).
   Keep it on for the iPad submission: switched off (`wideLayouts: false` in `www/config.js`, or remotely), an iPad
   would show the phone-shaped column in the middle of the screen.
2. Take the 13-inch iPad screenshots (`ipad-13` in `scripts/store/screenshots.json`, now taken by default;
   `docs/store-polish.md`), with the flags as they will ship, and add them in App Store Connect.
3. Fill in the iPad parts of App Store Connect (screenshots; the description says nothing about iPhone only).

Once a version with iPad support is on the App Store, a later version cannot drop iPad again.

## 6. Universal links (iOS) and App Links (Android)

**What it does.** With `appLinks` on, when a phone with the app installed opens one of our links, the app opens and
`features/store/links.js` routes it to the place the website would: `#partner=CODE` (partner invitation),
`#invite=CODE` (household invitation), `#take=...` (hand-over) and `verify.html?code=CODE` (certificate check).
Addresses on other hosts are ignored. Sign-in links are deliberately left out: they keep opening in the browser.

**The files.** `www/.well-known/apple-app-site-association` and `www/.well-known/assetlinks.json` are templates, now
written by `node scripts/app-links.mjs` from `deploy/app-links.json` and `brand.json`, and published by `pages.yml`
only once every value is real (`docs/store-polish.md`, section 3). The values it needs:

- `appleTeamId`: the Apple Developer team ID; the real app ID in `brand.json` `appId` (or `iosBundleId` /
  `androidPackage` if they differ);
- `sha256CertFingerprints`: the SHA-256 fingerprint of the **app signing key** from Play Console → Setup → App
  signing (not the upload key; add both if you also test locally signed builds);
- `pathPrefix`: `/` when the site is at the root of its domain, else its folder.

**Hosting limits (GitHub Pages).** The files must be served from the root of the domain
(`https://example.org/.well-known/...`) over HTTPS with no redirects. The current site is a GitHub Pages project
site (`rossfarrow83.github.io/My-pup/`), which can only serve files under `/My-pup/`, so the files cannot work there.
Also, `actions/upload-pages-artifact@v4` (used by `pages.yml`) leaves out every file and folder whose name starts with
a dot, so `.well-known` is not deployed at all today. To use links:

1. Put the site on a custom domain (GitHub Pages custom domain, or another host such as Cloudflare Pages).
2. Make sure `.well-known` is deployed (for GitHub Pages, build the artifact yourself or use a host that keeps dot
   folders) and served with `Content-Type: application/json` (check with `curl -I`). Apple fetches the file through
   its CDN, so changes can take a while to reach phones.
3. Set `brand.json` `siteUrl` to the new domain (`npm run brand`), or add the domain to `config.js` `appLinkHosts`.

**Native projects (not done yet, because the domain is not known):**

- iOS: Xcode → App target → Signing & Capabilities → add **Associated Domains** with `applinks:example.org`. This
  creates `App.entitlements`, and the App ID needs the Associated Domains capability in the developer portal.
- Android: inside the `MainActivity` `<activity>` in `AndroidManifest.xml`:
  ```xml
  <intent-filter android:autoVerify="true">
      <action android:name="android.intent.action.VIEW" />
      <category android:name="android.intent.category.DEFAULT" />
      <category android:name="android.intent.category.BROWSABLE" />
      <data android:scheme="https" android:host="example.org" />
  </intent-filter>
  ```
  Check verification with `adb shell pm get-app-links <app id>` after installing.

## 7. Moderator email alerts

Migration `0010_moderator_alerts.sql` adds triggers on `reports` (meet-ups and people), `concern_reports` and
`ai_answer_reports`. Each new report queues one `moderator_alert` email in the outbox from 0006 (category `staff`).
While an alert is waiting, further reports are folded into it (counts per kind), with at most 20 alerts an hour. The
email holds counts and a link to the admin console, never the report text, names or addresses. A failure in the
trigger never stops a report being saved.

The address is never in the database or the code: set `MODERATOR_EMAIL` in the email Worker's `wrangler.toml`
(`[vars]`). While it is empty, alerts are marked skipped (`no_address`). Use a shared moderation mailbox.

## 8. Turnstile checked on the server

Before this, the Turnstile widget on `join.html` was only checked in the browser. Now, when `config.js` has both
`turnstileSiteKey` and `waitlistUrl` (`https://<your email Worker>/forms/waitlist`), the page sends the details and
the token to the email Worker, which checks the token with Cloudflare (`siteverify`, without the IP address), checks
the action (`waitlist`) and, if `TURNSTILE_HOSTNAMES` is set, the hostname, and only then saves the row with the
service role key. A failed check returns 403 and the page says nothing was saved. Without both settings, the page
posts to Supabase exactly as before.

The same Worker offers `/forms/concern` for the support page's "Report a concern": set `concernUrl` to
`https://<your email Worker>/forms/concern` (support.js already sends the token there when `turnstileSiteKey` is set).

Set-up: create a Turnstile widget in the Cloudflare dashboard for the site's hostname; put the site key in
`config.js` `turnstileSiteKey` and the secret with `npx wrangler secret put TURNSTILE_SECRET`; set
`SUPABASE_ANON_KEY` in `wrangler.toml` for the concern route; add the site's origin to `ALLOWED_ORIGINS`.

Once it works, close the direct path so the check cannot be skipped:

```sql
drop policy "waitlist: anyone can join" on public.waitlist;   -- the Worker (service role) still inserts
```

`submit_concern()` is still callable with the public key (with its own rate limits), so for concerns Turnstile is a
check on the page's path only; moving that grant to the service role would need a small change to the Worker.

## 9. Notifications and remote push

Built and **off** (`nativePush`; full description and owner set-up in `docs/notifications.md`). With it on, every
local reminder goes through one explain-first permission flow (never on the first launch on its own, "Not now" for 7
days), with categories, quiet hours and a daily cap in Me; in the apps, signed-in people can also turn on remote
reminders from their household (APNs, FCM).

- **App Review (Guideline 4.5.4):** push is not required to use the app, is never used for advertising or marketing,
  and the permission prompt only follows the person's own tap on "Allow notifications" after the explain-first card.
  Review notes can say: "Notifications are optional reminders during a live trial; Me, Notifications turns each kind
  on or off."
- **iOS:** `App.entitlements` has `aps-environment`; the App ID needs Push Notifications and a regenerated profile.
  If the profile lacks it, the release lane builds without the entitlement and remote push stays off (warning in the
  build log).
- **Android 13+:** `POST_NOTIFICATIONS` (already declared) is asked for at run time, after the card. FCM needs
  `google-services.json`, never committed (CI secret `GOOGLE_SERVICES_JSON_BASE64`); without it the app never asks
  for a token.
- **Privacy label and data safety** (in the business repo, `trial-run-business/docs/store-listing.md`; update there
  before a build with `nativePush` on and push set up):
  - App Store privacy label: **Identifiers, Device ID** (the push token), **linked to the user**, used for **App
    Functionality**, not for tracking. Notification choices (categories, quiet hours, time zone) are already covered
    by the live households' reminder choices (Other User Content / App Functionality, as the listing has it).
  - Google Play data safety: **Device or other IDs**, collected, not shared (FCM is a service provider), required only
    if the person turns remote reminders on, purpose **App functionality**; deleted with the account or on sign-out.
- **Privacy notice:** `www/privacy.html` (shared live trials and reminders) now says which kinds of reminder the person
  chooses, that signing out removes the phone's token, and lists `trialrun.notify.v1` (LEGAL P62).

## 10. Gifts, invites and partner codes (web only where it matters)

Built and **off** (`referrals`; full description in `docs/referrals.md`). What the iOS and Android apps do with it on:

- **Buying a gift is website only, and hidden in the apps.** A pass bought for someone else is a digital good used in
  the app, so in the apps Apple and Google would expect it to go through their own in-app purchase (App Store Review
  Guideline 3.1.1, which also covers gifting digital content; Google Play's payments policy). We do not sell gifts in
  the apps at all: Me shows no "Gift a pass" or "Your gifts", the gift screens say it is website only, and the app
  never links to the website to buy (3.1.1 and 3.1.3 forbid steering to other ways to pay). `storeBuild()` decides.
- **Redeeming a code follows the backer-code approach.** Gift and partner codes are typed in on the website's redeem
  screen only; in the apps the redeem screen shows no code box, just a sentence that codes are used on the Pawprentice
  website. A pass given by a code is honoured in the apps like any pass on the account (as for backer codes in
  `docs/backers.md`, and RevenueCat purchases in reverse). This needs the same check as backer codes: Guideline 3.1.3
  allows content bought elsewhere to be used in the app when the app does not point people to buy it.
- **Invite a friend** shows in the apps only while the reward rule says so (`store_ok`, on by default because the
  default reward is a badge, with no money or paid content involved). If the owner chooses a lesson pack or a discount
  as the reward, check Guideline 3.1.1 (unlocking content with a referral or code) and 3.2.2 (incentives) first, and
  untick "Show Invite a friend in the iOS and Android apps" in the admin tab if in doubt.
- **To check before turning `referrals` on in a store build** (LEGAL P84): read the current Guideline 3.1.1, 3.1.3 and
  Google Play's payments policy again; they change, and this note is our reading of them, not advice. The review notes
  can say: "Codes from gifts and partner organisations are redeemed on our website; the app does not sell or link to
  them."

## 11. Privacy manifest, export compliance and the store pictures (January 2027)

From the store-listing review of 1 January 2027 (the business pack's `store/CHECKLIST.md`, "App build items" and
"Pictures"). No flag: these are native project files and scripts, and the app behaves exactly as before.

### The iOS privacy manifest (`ios/App/App/PrivacyInfo.xcprivacy`)

In the App target's resources (`project.pbxproj`: a file reference, the App group and the Resources build phase), so
it is bundled. `tests/store.js` checks it is bundled, parses (with Info.plist, through Python's `plistlib`), says no
tracking, and declares no collected data while `config.js` switches on no service that collects any.

| Key | Value | Why |
|---|---|---|
| `NSPrivacyTracking` | false | No advertising identifier, no tracking SDK, no data broker; no `NSUserTrackingUsageDescription` |
| `NSPrivacyTrackingDomains` | empty | No tracking |
| `NSPrivacyAccessedAPITypes` | File timestamp, reason `C617.1` | `@capacitor/filesystem` (the native share sheet, `nativeShare`) reads files' creation and modification times (`IONFileStructures+Converters.swift`, its `stat`), for files in the app's own container |
| `NSPrivacyCollectedDataTypes` | empty | As shipped nothing leaves the phone to be kept by us (business pack `privacy/data-inventory.md`: every service is off or empty in `config.js`) |

**What was searched** (1 January 2027, the versions in `package-lock.json`): the app's own Swift (`AppDelegate`,
`SceneDelegate`) and the iOS sources of every plugin in `ios/App/CapApp-SPM/Package.swift` (app, filesystem, haptics,
local-notifications, push-notifications, share, RevenueCat's Capacitor wrapper) for the required-reason APIs: user
defaults, file timestamps, system boot time (`systemUptime`, `mach_absolute_time`), disk space and active keyboards.
Only the filesystem plugin's file timestamps turned up. `@capacitor/preferences` (user defaults) is **not** installed:
the app keeps its data in the web view's storage, which is not a required-reason API. Capacitor itself ships its own
manifests (both empty; `node_modules/@capacitor/ios/**/PrivacyInfo.xcprivacy`).

**Uncertain, to check before each submission:**

- Two Swift packages are fetched by Xcode at build time and could not be read here: `ion-ios-filesystem` (under the
  filesystem plugin) and RevenueCat's `purchases-hybrid-common` (with the RevenueCat SDK under it). RevenueCat publishes
  its own privacy manifest; whether `ion-ios-filesystem` has one is not known. Their manifests, if any, are bundled with
  them. After archiving, open Xcode's privacy report (Organizer, right-click the archive, **Generate Privacy Report**)
  and add here anything it lists that no manifest covers. App Store Connect also emails a list of missing reasons after
  an upload.
- `C617.1` is our reading of Apple's reasons for file timestamps (files inside the app container). If Apple's upload
  check asks for another, change it.
- The home-screen widgets (`widgets` flag, `docs/widgets.md`) are not in the Xcode project yet. When the owner adds
  `TrialRunWidgetsPlugin.swift` and the widget extension, the App Group's `UserDefaults(suiteName:)` needs
  `NSPrivacyAccessedAPICategoryUserDefaults` with reason `1C8F.1` in this manifest, and the extension needs a manifest
  of its own.
- The web view itself (WebKit) is Apple's, and covered by Apple.

**When a service is switched on for a store build**, add entries to `NSPrivacyCollectedDataTypes` that match the App
Privacy answers in App Store Connect (the business pack's `privacy/apple-app-privacy.md`, rows A1 to A16). Each entry:

```xml
<dict>
	<key>NSPrivacyCollectedDataType</key><string>NSPrivacyCollectedDataTypeEmailAddress</string>
	<key>NSPrivacyCollectedDataTypeLinked</key><true/>
	<key>NSPrivacyCollectedDataTypeTracking</key><false/>
	<key>NSPrivacyCollectedDataTypePurposes</key>
	<array><string>NSPrivacyCollectedDataTypePurposeAppFunctionality</string></array>
</dict>
```

| Switched on | Add (data type, linked, purpose) | Label rows |
|---|---|---|
| Accounts (`supabaseUrl`, `supabaseAnonKey`) | `EmailAddress`, `Name`, `CoarseLocation`, `GameplayContent`, `OtherUserContent`, `CustomerSupport`, `UserID`: linked, App Functionality | A1 to A6, A8 |
| In-app purchases (`payments` with the RevenueCat keys) | `PurchaseHistory` and `UserID`: linked, App Functionality | A8, A10 |
| Marketing or lifecycle emails (`emails`) | add `NSPrivacyCollectedDataTypePurposeDeveloperAdvertising` to `EmailAddress` | A1 |
| AI helper (`askUrl` with `aiConsent`) | `OtherUserContent`: not linked, App Functionality | A11 |
| Usage statistics (`analytics` or `posthogKey`) | `ProductInteraction`, `PerformanceData`, `DeviceID`: not linked, Analytics | A12 to A14 |
| Error reports (`sentryDsn`) | `CrashData`, `OtherDiagnosticData`: not linked, App Functionality | A15, A16 |
| `pilot`; `liveHouseholds`, `nativePush` or `referrals` | `PhotosorVideos`; `DeviceID` linked | A7; A9 |

The identifiers are `NSPrivacyCollectedDataType` plus the name in the table (for example
`NSPrivacyCollectedDataTypeCoarseLocation`). Keep the manifest, the App Privacy answers and the privacy notice in
step; the business pack's answers are the source.

### Export compliance (`ITSAppUsesNonExemptEncryption = false` in `Info.plist`)

Set so App Store Connect stops asking on every upload. **An assumption for the owner to confirm** when App Store
Connect asks once more (App Information, App Encryption Documentation: "None of the algorithms mentioned above"). What
was checked (1 January 2027):

- The app's JavaScript (`www/`): Web Crypto only for random ids (`crypto.randomUUID`, `crypto.getRandomValues`, in
  telemetry, the pilot, live trials, the companion, referrals, payments and the insurer hand-off); no `crypto.subtle`,
  no encryption library. The only `crypto.subtle` use is in the Workers (an HMAC for the ask Worker's rate limit, a
  SHA-256 of an address in the email Worker), which run on Cloudflare, not in the app.
- The native code: no CryptoKit, CommonCrypto or Security-framework encryption in the app's Swift or in the plugins'
  sources.
- Every network call is HTTPS through the operating system (the web view, and `URLSession` in the plugins and the
  RevenueCat SDK), which is exempt.
- Not read: the RevenueCat SDK's own code (fetched by Xcode). If it, or any SDK added later, uses encryption beyond
  HTTPS, or the app ever encrypts data itself, set this to true and answer the export questions.

### The store pictures

- **The trial screenshot** (`03-trial`) used to show the Puppy tab's tricks, because `#trial` opens the Puppy tab at the
  top. The screen now has `"play": "simMidDay"` in `scripts/store/screenshots.json`: in a phone of its own, the script
  starts the quick Practice week, plays its first key day to just after noon through the game's own engine (answering
  each decision card with its first choice), waits for the puppy to be awake, free and in the room you are in, holds page
  time still, and checks that the puppy and the action bar are both on screen (on a screen shorter than 560 px it
  answers the coaching tip's "Got it" to make room). Its caption is now "Look after a realistic puppy, minute by minute,
  before you commit" (German and Welsh drafts from the business pack; native review).
- **"Official registers" on the 6.9-inch Road.** It is the **Local help** card (`localRoadCard()` in
  `features/local.js`), which `road.js` puts after stop 2 for everyone. It has **no flag**: Local help is part of the
  app as shipped (only the prep circles, `meetups`, and the verified directory, `directory`, are off). So showing it is
  correct, and the screenshots were not changed to hide it; the business pack's press-kit note that it is "switched
  off in the public build" is mistaken. It no longer appears in the phone Road pictures anyway (the "Your next step"
  card now fills the top of the Road), but it does on the tablets. If the owner wants to keep the word "official" out of
  store pictures, the fix is the card's wording (`local.official_registers_for_vets_reward`, reviewed as content), not
  the screenshot.
- **Captions fit the band.** `captionMax: 65` in `screenshots.json` (three lines on the narrowest device, as the business
  pack measured); `--captions` refuses a longer caption before taking anything, each picture is checked for at most three
  lines, and `node scripts/store-screenshots.mjs --check-captions` checks every language (`tests/store-polish.js` runs
  it). The German Road caption (71 characters) is now "Erlebe Station für Station das Leben mit einem Welpen" (draft;
  native review).
- **The Google Play feature graphic** (1024 x 500 PNG, no alpha): `NODE_PATH=$(npm root -g) node
  scripts/feature-graphic.mjs` draws the mark, the name and the tagline from `www/brand.json` and the home page's puppy
  (`www/site/img/puppy.svg`) on the brand green, and writes `store-screenshots/en/feature-graphic/feature-graphic.png`.
  English only: the tagline has no German or Welsh version yet.
- **A full set** (1 January 2027): every device in `screenshots.json` (iPhone 6.9, 6.3 and 6.5 inch, iPad 13-inch,
  Android phone, Android 10-inch tablet), English, German and Welsh, with captions, 90 pictures, plus the feature
  graphic. Not committed (`store-screenshots/` is gitignored, as before); take them again with:

  ```sh
  NODE_PATH=$(npm root -g) node scripts/store-screenshots.mjs --device all --locale en,de,cy --captions
  NODE_PATH=$(npm root -g) node scripts/feature-graphic.mjs
  ```

  The pictures are taken with the flags as shipped (`payments` off, so no locks). Take them again with the store
  build's flags before uploading (Apple 2.3.3). German and Welsh only once those languages ship.

### Still for the owner (not changed here)

- **Version:** `package.json` and `MARKETING_VERSION` are 0.2.0; the first store version is to be 1.0.0. Set it with
  `npm run release` when the release is decided (`docs/release.md`), not by hand.
- **`config.js` `supportEmail`** is the placeholder `support@trialrun.example`, and **`siteUrl`** (in `config.js` and
  `brand.json`) is still the GitHub Pages address. Both change with the domain (`docs/launch.md`, step 1 "The address",
  `npm run launch`), once it is registered.
- Confirm the export compliance answer and read Xcode's privacy report (above) for the first upload.

## Owner checklist

- [ ] Apple Developer Program and Google Play developer accounts; the real app ID in `brand.json` (`npm run brand`).
- [ ] Demo account: mailbox, Supabase user, Worker secrets `REVIEW_DEMO_EMAIL` and `REVIEW_DEMO_CODE`, `REVIEW_DEMO`,
      `ALLOWED_ORIGINS`, `config.js` `reviewUrl` and `reviewerDemo`; review notes in App Store Connect and Play Console.
- [ ] Run migrations 0009 and 0010.
- [ ] Privacy notice: AI consent record, earlier questions sent for context, AI answer reports and their retention,
      moderator alert emails; confirm Anthropic's current terms and retention (already marked in `privacy.html`).
- [ ] `MODERATOR_EMAIL` (a shared moderation mailbox).
- [ ] Turnstile widget: site key in `config.js`, `TURNSTILE_SECRET`, `waitlistUrl`, `concernUrl`, `SUPABASE_ANON_KEY`;
      then drop the waitlist's anonymous insert policy.
- [ ] Links: custom domain, Apple team ID, Play app signing SHA-256 fingerprint, Associated Domains, Android intent
      filter, `appLinks` on.
- [ ] `npx cap sync` after pulling (new plugins: app, filesystem, share).
- [ ] Turn on `aiConsent`, `nativeShare` and `appLinks` for the store builds once each is checked on a device.
- [ ] Store polish (`docs/store-polish.md`): screenshots after the rebrand, an in-app review plugin and then
      `ratingPrompt` (LEGAL P109), `deploy/app-links.json` and `deepLinks`, icons from the chosen logo.
- [ ] Notifications (`docs/notifications.md`): migration 0027; Push Notifications on the App ID and a new profile; APNs
      key and Worker settings; Firebase project, `GOOGLE_SERVICES_JSON_BASE64`, `FCM_SERVICE_ACCOUNT`; privacy label
      and data safety answers in the business repo; then `nativePush` on for the store builds once tested on devices.
- [ ] Referrals and gifting (`docs/referrals.md`): before `referrals` is on in a store build, check item 10 against the
      current store rules (LEGAL P84).
- [ ] Item 11: confirm "no non-exempt encryption" in App Store Connect; read Xcode's privacy report for the first archive;
      add collected data types to `PrivacyInfo.xcprivacy` with each service switched on; version 1.0.0 with
      `npm run release`; `supportEmail` and `siteUrl` with the domain (`npm run launch`); screenshots with the store
      build's flags.
