# Switching on accounts, progress across devices, households and reminders

The checklist for the moment the owner sends the Supabase **Project URL** and **public key** (the `anon` key, a long
text starting `eyJ`, or the `sb_publishable_...` key). It follows the launch by hand (`docs/launch-by-hand.md`,
section 3): the owner has already made the project in London and pasted `dist/supabase-all-in-one.sql` into the SQL
Editor. Everything below was rehearsed against a local Supabase (see "What was proven locally" at the end).

**In the committed code every switch is off**: `www/config.js` has empty `supabaseUrl` and `supabaseAnonKey`, and
`deviceSync`, `liveHouseholds`, `offlineHouseholds` and `nativePush` are `false`. Each step below is its own branch and
pull request, merged only after its checks pass, so each one can be undone on its own.

"Claude runs" means the commands are run in the repository on a branch (never on `main`; nothing is pushed or merged
without the owner). "Owner clicks" means the Supabase dashboard (menu names as when this was written; Supabase moves
them now and then).

## What comes on with what

| Step | What people get | Switched on by | Needs |
|---|---|---|---|
| 1. Accounts | Sign in with an emailed six-digit code; progress saved to the account and taken in on another device at its next start (the newer copy wins, the other is kept as a backup); make a household and invite by link; checkable certificates | the two values in `www/config.js` (there is no separate flag: accounts, saved progress and households come on together) | the project, the paste, the dashboard clicks in step 2 |
| 2. Progress between open devices | A device left open (a computer, a tablet) takes in what was done on the phone when it comes back into view, and an older device's upload adds to the account's progress instead of replacing it | `flags.deviceSync` | step 1 |
| 3. Live households | A live trial shared by the household: both phones see each moment, duty rota, presence | `flags.liveHouseholds`, then `flags.offlineHouseholds` | step 1; Realtime in the dashboard |
| 4. Reminders on the device | The Notifications card in Me; reminders shown by the device itself (browser notifications while the site is open; local notifications in the apps), with quiet hours and a daily cap | `flags.nativePush` | nothing else (no keys) |
| 5. Reminders from the server | Reminders when the app is closed, to the person on duty: Web Push, iPhone (APNs), Android (FCM) | the push Worker, `pushUrl` and `vapidPublicKey` in `config.js` | a Cloudflare account, and the keys in "Real push" below. **Not part of the launch by hand.** |

## 1. Accounts

### 1a. Claude runs (as soon as the two values arrive)

```sh
git switch main && git pull --ff-only
git switch -c switch-on/accounts
npm run connect:supabase -- --url https://<ref>.supabase.co --key <the public key> --dry-run
npm run connect:supabase -- --url https://<ref>.supabase.co --key <the public key>
npm run golive:check
```

- `connect:supabase` contacts nothing. It refuses a secret key (`service_role`, `sb_secret_...`, a database password or
  connection string), a key for another project and an expired key, changes exactly two lines of `www/config.js`
  (`supabaseUrl`, `supabaseAnonKey`), never prints the key in full, and stops on `main`. It then prints the dashboard
  clicks for step 1b. **If the owner pasted a secret key by mistake**, nothing is written: ask them to make a new one in
  Supabase (Project Settings, API Keys) at once so the pasted one stops working.
- `golive:check` must say **Supabase: Healthy** ("Sign-in service and database answer; the tables are there"). If it
  says the tables are missing, the paste did not run: ask the owner for the SQL Editor's last message.
- Then the usual checks on the branch:

```sh
NODE_PATH=$(npm root -g) node tests/structure.js
NODE_PATH=$(npm root -g) node tests/smoke.js
NODE_PATH=$(npm root -g) node tests/account.js
node --test tests/byhand.test.mjs tests/cloud.test.js
```

### 1b. Owner clicks (Supabase dashboard)

1. **Authentication, URL Configuration.**
   - **Site URL** now: `https://rossfarrow83.github.io/My-pup/` (the GitHub Pages address). Change it to
     `https://<domain>` on the day the domain goes live (the domain `docs/launch-by-hand.md` was written for) (`docs/launch-by-hand.md`, section 5).
   - **Redirect URLs**, **Add URL** for each (keep any already there):
     - now: `https://rossfarrow83.github.io/My-pup/**` (also covers the staging copy at `/My-pup/staging/` and the
       admin console at `/My-pup/admin/`) and `http://localhost:5173/**` (`npm start` on a computer);
     - when the domain is live: `https://<domain>/**` and `https://www.<domain>/**`, and keep the
       GitHub Pages line for a few weeks after.
   - Why: the sign-in email also carries a link. It may only open an address on this list; anything else is sent to
     the Site URL. The six-digit code works either way.
2. **Authentication, Sign In / Providers, Email**: email sign-in **on**, **Confirm email on**. Leave "Email OTP
   Length" at 6 (the app takes 6 to 10 digits) and the expiry at its default (the app asks for the code within the
   hour; to check: the default was 3600 seconds when this was written).
3. **Authentication, Emails, Templates** (subjects must match; the rehearsal checks the app's templates arrive):
   - **Magic Link**: subject `Your Pawprentice sign-in link`; body the whole of
     `worker/email/auth-templates/magic_link.html`.
   - **Confirm signup**: subject `Confirm your email for Pawprentice`; body the whole of
     `worker/email/auth-templates/confirm_signup.html`. With "Confirm email" on, a new person's **first** email is this
     one, so it must carry the code too (it does: `{{ .Token }}`).
4. **Who can get a sign-in email.** Supabase's built-in sender is for trying it yourselves. When this was written it
   sent only a few emails an hour for the whole project and **only to the members of your Supabase organisation**
   (to check: Authentication, Rate Limits, and Supabase's "Auth, SMTP" help page). So:
   - for the owner and team trying the site: nothing more to do;
   - **before inviting anyone else** (pilot households): set Resend as the sender, as `docs/launch-by-hand.md`,
     "Sign-in emails for the pilot": verify the domain in Resend (region Ireland), make a **Sending access** key
     for that domain only, and type it straight into **Authentication, Emails, SMTP Settings**: host `smtp.resend.com`,
     port `465`, user `resend`, password the key, sender `hello@<domain>`, sender name `Pawprentice` (to check
     against Resend's "Send with Supabase SMTP" page). The key goes nowhere else.
5. **Authentication, Rate Limits** (only adjustable for email once custom SMTP is on; to check in the dashboard):
   - *Emails sent per hour*: one sign-in is one email; a new device or a new person is another. Set it to cover the
     pilot's size with room (the owner's choice; Resend's own plan limit applies too).
   - *Token verifications* and *sign-ups and sign-ins*: leave the defaults unless pilot testers report "Too many
     tries". The app says "Too many tries. Please wait a minute and try again." when Supabase refuses.
   - The same address can ask for a new code at most once every 60 seconds (Supabase's default, to check); the app
     shows the same message, as the rehearsal saw.
6. **Make yourself the admin**: sign in once on the site, then the SQL in `supabase/README.md`, section 10.

### 1c. Checks after step 1 (before merging)

1. `npm run golive:check`: Supabase **Healthy**; the Workers "Not set up" (expected on this route).
2. On the branch, `npm start`, then on `http://localhost:5173/`: **Me, Your account**, sign in with the owner's email.
   The email arrives with the Pawprentice subject and a six-digit code; the code signs in; Me shows the account.
3. Sign in on a second browser (or a phone on the same network is not possible with `localhost`: use a private window)
   with the same email: the progress of the first is there.
4. Supabase, **Table Editor**: `profiles` and `progress` each have one row for the owner.
5. Merge the branch (the owner), wait for GitHub Pages, and repeat 2 and 3 on the phone at
   `https://rossfarrow83.github.io/My-pup/`, then the 10-minute phone test (`docs/launch-phone-test.md`).

### 1d. Undo

- Empty the two values again (`supabaseUrl: ""`, `supabaseAnonKey: ""`) on a branch and merge: the app goes back to
  working on the device only, at each person's next start. Progress on each device stays; nothing in Supabase is
  deleted. There is no remote switch for accounts (it is the two values, not a flag).
- If the key leaked with a secret by mistake: rotate it in Supabase first, then this.

## 2. Progress between open devices (`deviceSync`)

Only after step 1 has been live for a few days without surprises.

1. Claude runs, on a branch `switch-on/device-sync`: `www/config.js` `flags.deviceSync: true`, then
   `npm run sw && npm run -s sw:check`, `NODE_PATH=$(npm root -g) node tests/device-sync.js`,
   `node --test tests/device-sync.test.mjs`, structure and smoke.
2. Check: a phone and a computer signed in to the same account. Finish a lesson on the computer; switch back to the
   phone (no reload): the lesson is there, with "Progress from your other device is shown here too." Then leave the
   computer in the background, finish a lesson on the phone, come back to the computer: both lessons on both.
3. Undo: `www/flags.json` `{ "flags": { "deviceSync": false } }` turns it off at each person's next start, with no
   release (`core/remote-flags.js` allows only off). Then set it back to `false` in `config.js` in the next release.

## 3. Live households (`liveHouseholds`, then `offlineHouseholds`)

1. Owner clicks: **Project Settings, Realtime** (or **Realtime, Settings**): Realtime enabled; **turn off "Allow
   public access"** (the household channels then need the rules the paste installed). The paste already ran
   `select public.live_enable_realtime();`; if Realtime was switched on after the paste, run it again in the **SQL
   Editor** (it says what it did). Check: **Database, Publications**, `supabase_realtime` includes `live_actions`.
2. Claude runs, on a branch: `flags.liveHouseholds: true`; `npm run sw`; `NODE_PATH=$(npm root -g) node
   tests/live-households.js`, `node --test tests/live-cloud.test.js`, structure, smoke.
3. Check: two accounts in one household, two phones. Start a live trial on one, join on the other; a moment done on
   one shows on the other within seconds; end it on one, the other sees it end.
4. Then, as its own step, `flags.offlineHouseholds: true` (`NODE_PATH=$(npm root -g) node
   tests/offline-households.js`): switch one phone to airplane mode, do a moment, back online, both agree.
5. Undo: `www/flags.json` with `"liveHouseholds": false` (and `"offlineHouseholds": false`): off at the next start;
   households and invites by link keep working (they are part of accounts).

## 4. Reminders on the device (`nativePush`)

No keys and no server. On the website, reminders show as browser notifications while the site is open; in the apps,
as local notifications.

1. Claude runs, on a branch: `flags.nativePush: true`; `npm run sw`; `NODE_PATH=$(npm root -g) node
   tests/notifications.js`, structure, smoke.
2. Check on the website: Me, **Notifications**: the card explains first; "Turn on" then asks the browser once; start a
   live trial with a moment a minute away: the reminder shows; a night waking that was not opted into is held back;
   quiet hours move a reminder.
3. Undo: `www/flags.json` `"nativePush": false`.

## 5. Reminders from the server (Web Push, iPhone, Android): later, with a Cloudflare account

Not on the launch by hand: it needs the push Worker, which holds the Supabase **service role** key as a Worker secret.
The Worker's code, its Supabase side and its three push services were proven locally with test keys (below). What the
owner must add, and when:

| What | Where it comes from | Where it goes | When |
|---|---|---|---|
| A Cloudflare account | cloudflare.com | `npm run setup:worker -- push` (`docs/switch-on.md`) | before any server reminder |
| Supabase service role key | Supabase, Project Settings, API Keys | typed into `wrangler secret put SUPABASE_SERVICE_ROLE_KEY` (the script asks); never in a file or the chat | with the Worker |
| A VAPID key pair (Web Push) | `npx web-push generate-vapid-keys` | public half: `config.js` `vapidPublicKey` and `wrangler.toml` `VAPID_PUBLIC_KEY`; private half: `wrangler secret put VAPID_PRIVATE_KEY`; `VAPID_SUBJECT` a `mailto:` the owner reads | with the Worker: reminders to browsers and the Home Screen web app (iPhone: iOS 16.4 or later, added to the Home Screen) |
| **APNs key** (`.p8`) with its Key ID, and the Team ID | Apple Developer, Certificates, Identifiers & Profiles, Keys ("Apple Push Notifications service"); download once. Also tick **Push Notifications** on the App ID and regenerate the provisioning profile (`IOS_PROVISIONING_PROFILE_BASE64`) | `wrangler secret put APNS_KEY` (the whole `.p8`); `wrangler.toml` `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_TOPIC` (`com.pawprentice.app`), `APNS_ENV` (`sandbox` for Xcode builds, `production` for TestFlight and the App Store) | before the first iPhone build that should get reminders (TestFlight) |
| **Firebase `google-services.json`** | Firebase console: a project, an Android app with `com.pawprentice.app` | never committed: `android/app/` for a local build; for the release workflow, the GitHub secret `GOOGLE_SERVICES_JSON_BASE64` (`base64 -w0 google-services.json`). The build then sets `nativePushReady: true`; without it the app builds and never registers | before the first Android build that should get reminders |
| Firebase service account key (JSON) | Firebase, Project settings, Service accounts, Generate new private key | `wrangler secret put FCM_SERVICE_ACCOUNT`; `wrangler.toml` `FCM_PROJECT_ID` | with the file above |

Then: `PUSH_SENDING = "log"` in `worker/push/wrangler.toml` (works out who would be reminded, sends nothing), deploy,
watch a day; then `"on"`. `config.js` `pushUrl` = the Worker's address (for "Send a test notification"). Undo:
`PUSH_SENDING = "off"` and deploy stops every server reminder at once; `flags.json` `"nativePush": false` hides the
card. Full detail: `docs/notifications.md` (Owner setup) and `docs/live-households.md` (Set-up).

## What was proven locally

On a local Supabase (the Supabase CLI in Docker: Postgres, Auth, PostgREST, Realtime, Mailpit), with the Workers in
Miniflare and the app in Chromium (`tests/integration/`, `docs`: its README):

- **As provisioned** (`bash tests/integration/run.sh`): every journey, including `devices` (a phone at 390 x 844 and
  a computer at 1280 x 800 on one account: progress both ways, an older phone in the background does not upload over
  newer progress, and with `deviceSync` the open phone catches up without a reload and an older phone's lesson is
  added, not put over) and `notifications` (the card and the browser's question; Ben's browser, iPhone and Android
  registered; the push Worker's cron reminds the person on duty through APNs, FCM and Web Push stand-ins that check
  the ES256 and RS256 signatures and decrypt the Web Push message with the browser's keys; no email address sent to
  Apple or Google; nothing sent twice; the test button needs a sign-in).
- **The launch by hand** (`IT_BYHAND=1 bash tests/integration/run.sh`, and `IT_BYHAND_KEY=publishable` for the newer
  key): a fresh database with no migrations; `dist/supabase-all-in-one.sql` pasted whole as `postgres` (not a
  superuser, as the SQL Editor), every migration once, and a second paste changing nothing; `connect:supabase --local`
  writing only the two values; Auth with "Confirm email" on and the app's templates; then sign-in, saved progress,
  the second device, households by invite link, live households over Realtime, marking, pilot, backers, export and
  delete, and the notifications journey. The `stripe` and `ask` journeys need a Worker in the app, which this route
  does not have.

Not provable locally: Supabase's hosted email limits and dashboard menus, Resend's delivery, and Apple's and Google's
real push services (the adapters are tested against stand-ins only; `worker/push/README.md`).
