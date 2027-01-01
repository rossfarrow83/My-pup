# Notifications (C1, the `nativePush` flag)

One way of reminding people, the same on the website and in the iPhone and Android apps: every reminder the app
schedules on the device goes through one module, which asks for permission once (explain first), keeps per-category
switches, quiet hours and a daily cap, and opens the right screen when a reminder is tapped. In the apps it can also
take remote push from the household's server reminders (APNs on iPhone, FCM on Android).

**Off by default.** `flags.nativePush` is `false` in `www/js/app/core/flags.js` and `www/config.js`, and the remote
switch (`flags.json`) may only turn it off (`REMOTE_POLICY` in `core/remote-flags.js`). With the flag off the three
modules are never fetched (`later(...)` in `main.js`), nothing new is requested, and every reminder works exactly as
before. Even with the flag on, **nothing is sent from a server** until the owner sets up APNs or FCM (below), and an
Android build never asks Firebase for a token without `google-services.json`.

| Piece | Where |
|---|---|
| Policy (categories, quiet hours, cap; pure) | `www/js/app/features/notify/policy.js` |
| The one flow: explain-first card, scheduling, Me card, taps | `www/js/app/features/notify/index.js` |
| Remote push in the apps | `www/js/app/features/notify/push.js` |
| Hook the existing reminders use | `notifyExt` in `www/js/app/features/trial/reminders.js` (used by the trial, `companion/dates.js`) |
| Wording | `www/content/{en,de,cy}/strings-notify.json` |
| Server: categories | `supabase/migrations/0027_native_push.sql` |
| Server: sending, `POST /native/test` | `worker/push` (`src/plan.ts`, `src/adapters.ts`, `src/index.ts`) |
| Native projects | `ios/App/App/App.entitlements`, `AppDelegate.swift`, `AndroidManifest.xml`, `scripts/native-config.mjs`, `fastlane/Fastfile` |
| Tests | `tests/notifications.js`, `worker/push/test/native.test.ts`, `supabase/tests/native_push_check.sql` |

## What goes through it

| Source | Category | When | Opens |
|---|---|---|---|
| Live trial moments (hour-by-hour trial, the simulation's live mode, the kitten's) | `moments` | When each moment opens | Trial |
| Night wakings in a live trial | `nights` | When the puppy or kitten wakes | Trial |
| A moment that is someone else's turn (shared household trial) | `handovers` | When it opens | Trial |
| Check-in due (`checkins` flag, only after the person agreed to check-ins) | `checkins` | 10:00 on the day it is due | Check-in |
| Companion care dates the person entered (`companion` flag) | `dates` | As before | Companion dates |
| Seasonal tips (`seasons` flag) | `seasonal` | Nothing schedules these yet: the switch is there for when the seasons feature plans reminders | - |
| Server reminders for a shared live trial (apps only, remote push) | `moments`, `nights`, `handovers` | As `worker/push` decides (docs/live-households.md) | Trial |
| Puppy day countdown (`lifecycle` flag, only when the person turns on "Remind me on this phone before puppy day" in Me, Messages; `docs/lifecycle.md`) | `lifecycle` | 09:00 seven days before, the day before and on the day the person entered | Pass |
| Meet-ups the person is going to (`meetups` flag; `docs/meetups.md`) | `meetups` | 24 hours before the start (still useful for 12 hours if quiet hours move it) | Near you |
| One reminder to carry on, the day after the first lesson or stop (`onboarding2` flag, only if the person presses "Remind me tomorrow" on the Road; `docs/onboarding2.md`) | `lifecycle` | About 24 hours after they pressed it, once | Road |

Each source keeps its own notification ids (live trial 41000-41999, companion 43000-43099, check-in 44000, meet-ups 45000-45049, lifecycle 46000-46009, the onboarding2 reminder 47000), so
rescheduling or cancelling one source never touches another. Everything is scheduled together, at most 60 at a time
(iOS keeps 64). Ending or abandoning a trial cancels its reminders; turning a category off cancels that category's.
On Android every reminder is inexact, as before (docs/store-review.md section 4).

## Consent

- **Explain first.** Before the system prompt, a card ("Reminders on this phone") says what will come, the quiet
  hours, the daily cap, and that the phone or browser will ask next. Only "Allow notifications" leads to the system
  prompt.
- **Never on first launch.** The card is offered on its own (on the trial screen, during a live trial) only from the
  second launch. Pressing a reminder button the person chose themselves (for example "Remind me" on a trial) shows
  it at once: that is their own request.
- **"Not now"** is remembered for 7 days: no offer before then (Me shows the date). It can be turned on in Me at any
  time.
- **Night wakings** are off until the person ticks them, on the card (during a live trial) or in Me.
- **Remote push** needs, in addition: the app (not the website), signed in, the hand-overs category on, and "Turn on
  for this phone" in Me. Only then does the app call `PushNotifications.register()`.
- Denied on the device: Me says how to allow it in the phone's or browser's settings; nothing asks again.

## Categories, quiet hours and the cap (Me, "Notifications")

- **Categories**: Training moments, Night wakings, Household hand-overs, Check-ins, Seasonal tips, Care dates,
  Countdown to puppy day, Meet-ups. Each is shown only where its feature is on (check-ins with `checkins`, seasonal tips with
  `seasons`, care dates with `companion`, the countdown with `lifecycle`, meet-ups with `meetups`, hand-overs with
  `liveHouseholds` or a shared household). Defaults: on, except night wakings and
  seasonal tips.
- **Quiet hours**: 22:00 to 07:00 by default, any whole hours, or "No quiet hours". A reminder in quiet hours moves
  to when they end if its window is still open then (the moment's own window; 12 hours for care dates, 8 for a
  check-in), and is dropped otherwise. Night wakings the person opted into are the only reminders that come in quiet hours.
- **Daily cap**: 6, 10, 16 (default) or 24 a day. Over the cap, the most important kinds win (night wakings, then
  moments, hand-overs, dates, meet-ups, check-ins, seasonal, the countdown), then the earliest. On the website, where reminders are shown while
  the app is open, the same cap counts what was shown today.
- The server follows the same choices for remote push: categories with `push_set_categories` (0027), quiet hours and
  time zone with `push_set_prefs` (0011). On the server, the person on duty is reminded for `moments` (`nights` at
  night) whatever their quiet hours, as before (they are on duty); the others for `handovers` (and `nights`) outside
  their quiet hours. Someone on duty who turned their kind off counts as unreachable, so the others are told at once.

Settings stay on the device (`trialrun.notify.v1`, listed in `www/privacy.html`), not in the synced progress: each
phone can differ. The server's copy of the remote categories is per person.

## Tapping a notification

Each reminder carries a route (`extra.route` for local reminders; `route` and `url` in the APNs payload and FCM
`data` for remote ones). The app opens that screen: on a warm start straight away, on a cold start once the app has
finished starting (`TR.interactive`). Unknown routes open the trial screen; the hand-over and onboarding screens are
never opened from a notification. The website's Web Push keeps using `url` in the service worker, as before.

## Remote push: what is stored, and when it goes

- The device token is a row in `push_subscriptions` (platform `apns` or `fcm`), as 0011 made for Web Push.
- `push_prefs.categories` (0027) holds which kinds the person allows.
- **Signing out** removes this phone's token from the server first (while the session still works) and unregisters
  the phone. **Deleting the account** does the same, and the database deletes every token and choice with the
  account (`on delete cascade`). Turning push off in Me, or turning off hand-overs (or every remote category), also
  removes the token. The server drops tokens Apple or Google say are gone, after 10 failures, or after 6 months.
- Payloads hold the moment's label, first names and the screen to open (P23: APNs and FCM can read them).

## Owner setup

Nothing below is needed for the flag-off app, the website, or the CI builds.

1. **Database.** Run `supabase/migrations/0027_native_push.sql` (after 0011).
2. **Apple (iPhone).**
   - Apple Developer, Certificates, Identifiers & Profiles: on the App ID, tick **Push Notifications**. Regenerate
     the App Store provisioning profile and update the `IOS_PROVISIONING_PROFILE_BASE64` secret. (Without push in
     the profile, the release lane builds without `App.entitlements` and the app's remote push stays off.)
   - Keys: create a key with **Apple Push Notifications service (APNs)**, download the `.p8` once, note its Key ID
     and your Team ID.
   - Push Worker: `npx wrangler secret put APNS_KEY` (paste the whole `.p8`), and in `wrangler.toml` set
     `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_TOPIC` (the bundle id) and `APNS_ENV` (`sandbox` for development builds
     from Xcode, `production` for TestFlight and the App Store).
   - No `GoogleService-Info.plist` is needed: the iPhone app registers with APNs directly. (It is git-ignored in case
     you add Firebase later.)
3. **Firebase (Android).**
   - Create a Firebase project and add an Android app with the `appId` from `www/brand.json`.
   - Download `google-services.json`. **Never commit it** (git-ignored). For a local build put it in `android/app/`;
     for the release workflow, store it base64-encoded in the GitHub secret `GOOGLE_SERVICES_JSON_BASE64`
     (`base64 -w0 google-services.json`). The release workflow writes it before the build, and
     `scripts/native-config.mjs android` then sets `nativePushReady: true`. Without it the build still passes and the
     app never registers (on Android, registering without Firebase would stop the app).
   - Project settings, Service accounts: generate a private key (JSON). Push Worker:
     `npx wrangler secret put FCM_SERVICE_ACCOUNT` (paste the JSON) and `FCM_PROJECT_ID` in `wrangler.toml`.
4. **Push Worker.** As docs/live-households.md (Supabase URL and service role key), then `PUSH_SENDING = "log"` to
   see who would be reminded, then `"on"`. Until the Supabase settings, `PUSH_SENDING = "on"` and the APNs or FCM keys
   are all set, `POST /native/test` answers `not_configured` and nothing is sent. Set `config.js` `pushUrl` to the
   Worker's address for the "Send a test notification" button.
5. **Flag.** Turn `nativePush` on in `www/config.js` for a build (with `liveHouseholds` for remote push). The remote
   switch can only turn it off again.
6. **Store and legal.** docs/store-review.md section 9 (privacy label and data safety answers in the business repo);
   docs/legal-review-list.md P62 and P63.

**Proven locally, and the order to switch on:** `docs/switch-on-accounts.md` (steps 4 and 5, with the table of what
the owner must add for real push and when). The integration journey `notifications` (`tests/integration/`) runs the
push Worker in Miniflare against a local Supabase: it reminds the person on duty through APNs, FCM and Web Push
stand-ins that check the ES256 and RS256 signatures and decrypt the Web Push message with the browser's own keys.

## Testing on real devices

- **iPhone** (use a real device; the Simulator only receives push on an Apple silicon Mac with iOS 16 or later): build from Xcode
  with your team, `APNS_ENV = "sandbox"`, `nativePushReady: true` and the flags on. Sign in, Me, Notifications, "Turn
  on for this phone", allow. "Send a test notification" should arrive within seconds. Then lock the phone, start a
  shared live trial from a second account, and check: the duty reminder, the hand-over after `ESCALATE_AFTER_MIN`,
  quiet hours (set them around now), turning hand-overs off (the token is removed: Supabase, `push_subscriptions`),
  tapping with the app closed (cold start opens the trial) and open (warm start), signing out (token gone).
- **Android 13+**: a debug build with `google-services.json` in `android/app/` and `nativePushReady: true`. The
  system permission prompt only comes after the explain-first card. Repeat the checks above; also check a build
  *without* the file starts and shows "Not available in this version of the app yet".
- **Local reminders** (no server needed): start a live trial with a moment a minute away; check the explain-first
  card, "Not now" (no offer for 7 days; Me shows the date), quiet hours moving a reminder, the cap, and that ending the
  trial cancels everything pending.
- **Website**: the same card and Me settings; browser notifications show while the app is open, within the cap.
- Automated: `node tests/notifications.js` (browser, with Capacitor stand-ins), `cd worker/push && npx vitest run`
  (mocked APNs, FCM and Supabase Auth), `supabase/tests/run.sh` (0027 checks).
