# Push Worker (worker/push)

A Cloudflare Worker that reminds the members of a household during a shared live trial (the `liveHouseholds` flag).
Off until set up: it sends nothing unless `PUSH_SENDING = "on"`, the Supabase settings are set and at least one
adapter (Web Push, APNs or FCM) has its keys. The design, privacy notes and full set-up are in
[docs/live-households.md](../../docs/live-households.md).

## How it works

```
cron "* * * * *"  live_push_due(now) -> plan -> live_push_claim -> adapter.send (per device) -> push_report
cron "41 3 * * *" purge_old_live_data()   (retention; runs whenever Supabase is set, whatever PUSH_SENDING says)
GET  /health      {ok, sending}
POST /native/test one test notification to the signed-in person's iPhone and Android app devices (nativePush flag)
```

- **Who is reminded** (`src/plan.ts`): the person on duty for that part of the day as soon as the moment opens (their
  quiet hours do not apply: they are on duty); the others if it is still not done after `ESCALATE_AFTER_MIN` minutes
  (never later than half the moment's window) and outside their own quiet hours; everyone at once if nobody on duty
  can be reached. Nobody who turned live reminders off. Nothing once the moment is done or its window has closed.
- **Categories** (`0027_native_push.sql`, the app's Notifications card with the `nativePush` flag): the person on
  duty needs `moments` (`nights` for a night waking), the others `handovers` (and `nights`). Someone on duty who
  turned theirs off counts as unreachable. Before 0027, or for someone who never chose, all three are allowed.
- **Tapping a reminder** opens the trial screen: the payload carries `url`, `route` and `cat` (APNs: top-level keys;
  FCM: `data`), which `www/js/app/features/notify/push.js` reads on a cold or warm start.
- **Never twice.** Each (trial, moment, person) is claimed in `public.live_pings` before anything is sent, so
  overlapping runs and retries cannot remind anyone twice. A claimed reminder that fails is not retried: the moment
  is short and the app shows it anyway.
- **Devices.** `push_report` resets the failure count of devices that worked, counts failures, and deletes devices
  the push service says are gone (Web Push 404/410, APNs 410 or `BadDeviceToken`, FCM 404 or `UNREGISTERED`).
  The database also deletes devices with 10 failures in a row or unused for 6 months.
- **Limits.** At most `MAX_SENDS` sends a run (default 40, inside the free plan's 50 requests); the rest go a minute
  later. People on duty go first.
- **Logs** hold counts and outcomes only: never names, endpoints, tokens or IP addresses.
- **Wording** (`src/messages.ts`): English, from `www/content/en/live-schedule.json` (the moment's label; for a
  kitten's trial, `cat-live-schedule.json`) and `www/brand.json`, matching the app's own reminders. First names only.

## Adapters (`src/adapters.ts`)

| Platform | Status | Needs |
|---|---|---|
| `web` (browsers, the PWA) | Complete. Tested against RFC 8291's worked example and by decrypting what it sends. | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (secret), `VAPID_SUBJECT` |
| `apns` (iPhone app) | Written to Apple's documentation, tested against a fake only. | `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_TOPIC`, `APNS_ENV`, `APNS_KEY` (secret) |
| `fcm` (Android app) | Written to Google's documentation, tested against a fake only. | `FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT` (secret) |

An adapter without its settings skips its devices; people whose only devices are skipped are not claimed (so they
are reminded once it is set up) and count as unreachable (so the others are reminded at once).

### APNs

TODO before turning it on:

1. The app has `@capacitor/push-notifications` and the Push Notifications capability (`ios/App/App/App.entitlements`).
   It registers only with the `nativePush` flag on, signed in, and after the person turns the app's remote
   reminders on (docs/notifications.md). Your App ID needs Push Notifications ticked, and the provisioning profile
   regenerated after that.
2. In the Apple Developer account: Certificates, Identifiers & Profiles, Keys, create a key with Apple Push
   Notifications service. Download the `.p8` once (Apple will not show it again). Note its Key ID and your Team ID.
3. `npx wrangler secret put APNS_KEY` and paste the whole `.p8` text. Set `APNS_KEY_ID`, `APNS_TEAM_ID`, and
   `APNS_TOPIC` (the app's bundle id) in `wrangler.toml`.
4. Apple's API only speaks HTTP/2. Check from a development build with `APNS_ENV = "sandbox"` that the Worker's
   requests reach Apple (a successful send returns 200). If they do not, either send iPhone reminders through FCM
   (upload the APNs key to Firebase, use `@capacitor-firebase/messaging` so iPhones register an FCM token, and
   store them as `fcm`), or put a small HTTP/2 relay in front.

### FCM

TODO before turning it on:

1. Create a Firebase project, add the Android app (the `appId` in `www/brand.json`), and put `google-services.json`
   in `android/app/` on the build machine (git ignores it; in CI, the `GOOGLE_SERVICES_JSON_BASE64` secret). Without
   it the app never asks for a token: `nativePushReady` stays false (docs/notifications.md).
2. Firebase console, Project settings, Service accounts: generate a new private key (a JSON file).
3. `npx wrangler secret put FCM_SERVICE_ACCOUNT` and paste the whole JSON. Set `FCM_PROJECT_ID`.
4. Send a test reminder to a real Android device (Android 13 and later also asks for notification permission): the
   app's Me, Notifications, "Send a test" calls `POST /native/test`.

## Set-up

```sh
cd worker/push
npm ci
npx web-push generate-vapid-keys            # once; or any P-256 key pair in base64url
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put VAPID_PRIVATE_KEY
# wrangler.toml: SUPABASE_URL, VAPID_PUBLIC_KEY, VAPID_SUBJECT ("mailto:" an address you read, or an https: page)
# www/config.js: vapidPublicKey (the same public key), flags.liveHouseholds = true when ready
npx wrangler deploy
# try PUSH_SENDING = "log" first (logs who would be reminded, sends nothing), then "on"
```

Changing the VAPID key pair invalidates every browser subscription: people turn reminders on again.

## Tests

`npm test` (vitest) and `npm run typecheck`. Supabase and the push services are fakes: no network and no keys.
The SQL side (`live_push_due`, `live_push_claim`, `push_report`, retention) is checked by
`supabase/tests/live_check.sql`, the categories by `supabase/tests/native_push_check.sql`. `test/native.test.ts`
covers the categories, the apps' payload and `POST /native/test` against mocked APNs, FCM and Supabase Auth.
