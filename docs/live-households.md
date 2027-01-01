# Live households and server reminders

Household members on different phones share one live trial in real time, see who is online and whose turn it is,
swap duties, and get reminders from the server on every device. Behind the `liveHouseholds` flag, **off** by
default: with it off, nothing here runs and the app is exactly as before. It also needs accounts (Supabase in
`www/config.js`) and a household; without them the flag changes nothing either.

Without this, a household plays one phone at a time: hand-over links (`features/handover.js`) carry the state from
one phone to the next, and the live trial's reminders are local notifications on one device
(`features/trial/reminders.js`). Both still work, and are what the app falls back to.

## Pieces

| Where | What |
|---|---|
| `supabase/migrations/0011_live_households.sql` | Tables, row-level security, the functions every change goes through, Realtime rules, retention |
| `supabase/migrations/0022_live_kittens.sql` | The kitten routine's kinds of moment, and the species kept in a trial's settings |
| `supabase/tests/live_check.sql` | Checks of the rules (run by `supabase/tests/run.sh`) |
| `www/js/cloud.js` | `TRCloud.liveLoad / liveStart / liveAct / liveSince / liveSnapshot / liveConnect` and `pushSubscribe / pushUnsubscribe / pushPrefs / pushSetPrefs` |
| `www/js/app/features/live/sync.js` | The data flow: share, join, apply the log, offline queue, catch-up, snapshots, fallback |
| `www/js/app/features/live/panel.js` | The household panel on the Trial screen: online now, on duty now, rota and swaps, who did what |
| `www/js/app/features/live/push.js` | The "Reminders" card on the Me screen: this device on or off, quiet hours |
| `www/content/en/strings-live.json` | Every English word of the above |
| `www/sw.js` | Shows a Web Push reminder and opens the Trial screen when it is tapped |
| `worker/push/` | The Cloudflare Worker that sends reminders (cron), with Web Push, APNs and FCM adapters |
| `tests/live-households.js`, `tests/live-cloud.test.js` | Two browsers against a stubbed realtime layer; `TRCloud`'s live calls |

`features/trial/live.js` has two small hooks (`liveExt` and `liveEffect`) so a moment answered on another phone
updates this one without the score, sounds or games of answering it here.

## How a shared trial works

1. Someone in the household starts a live trial as usual, with "Share with the household" on (the default when
   the flag is on). `live_start()` stores its settings, routine moments, who takes part (every current member, up
   to 6) and the duty rota (morning, daytime, evening, night: each given to one person), and the app uploads a
   snapshot of the simulation.
2. The others see "Join" in the household panel. Joining loads the snapshot and the log since it (`live_load()`),
   so the trial looks the same on every phone. A phone whose app is already open learns of the new trial without
   reloading: the trial's first log row (`start`) arrives over Realtime and the app loads the household again
   (`lhDiscover()` in `features/live/sync.js`). In case that row is missed, the open Trial screen also loads the
   household again every 30 seconds or so while it follows no trial, and whenever the app comes back into view.
3. Every change is an **action** sent to `live_act()`: a moment answered, a duty given to someone, a swap asked,
   accepted, refused or cancelled, the trial ended. The server checks it, applies it and appends it to the log with
   the next sequence number. Every phone applies the log in order, so every phone ends in the same state.
4. Realtime brings each new log row to the others at once. A phone that missed some (asleep, offline) notices the
   gap in sequence numbers and asks for the rest (`live_since()`).

### With the realistic simulation (sim2)

`features/live/sync.js` works through a **host**: the live trial on this phone. The hour-by-hour trial is the
default host; with `sim2` on (the default), `features/simui/share.js` is the host for a simulation live trial (an hour-by-hour
trial still running on the phone keeps the old host until it ends). Nothing on the server changes:

- the moments sent to `live_start()` are the simulation's planned routine moments still to come (same keys as
  `live-schedule.json`, so the push Worker's wording is the same) and the night wakings the model expects
  (`YYYY-MM-DD-nightN`, kind `night`), at most 200;
- the snapshot holds the simulation save, seed, plan and answers; joining adopts it, and every phone runs the same
  seeded puppy;
- an answer from another phone is applied to the simulation at the minute it was given (the sim steps to that
  minute, then does the moment's care), and credited to that person;
- ending the trial on the owner's phone ends it for everyone, as before.

### The kitten course

With a kitten (`cats` flag), `features/cats/share.js` is the host (`lhHosts.kitten`): the household shares the
kitten's live trial the same way, in kitten wording (`cats.over.live.*` in `strings-cats.json`).

- The household in the kitten trial itself (`features/cats/trial.js`), with or without live households: "Who will
  look after the kitten?" on the set-up screen, "On duty" in the quick trial, the rota for the four parts of the day
  in the live trial (the parts' kitten wording is `cover` in `cat-live-schedule.json`), whose turn each moment is
  (on the Today panel and in the phone reminders), credit by person, and "Who did what" at the end.
- The moments sent to `live_start()` are the kitten routine's still to come: meals (`meal`), litter checks
  (`litter`), play (`play`), the game and supper before bed (`bedtime`), the first vet visit (`vet`) and the night of
  zoomies (`night`), ids `YYYY-MM-DD-key` as for the puppy. **Migration `0022_live_kittens.sql`** allows these kinds
  and keeps `species: "cat"` in the trial's settings; run it after 0011 before sharing kitten trials.
- The snapshot is the kitten trial (`S.cat.trial`), cleaned against the shape of a new kitten trial before another
  phone adopts it (`cleanKitten`). An answer from another phone does the same care here, quietly, credited to them.
  Decisions (lilies, the window...) and care from the tray between moments stay on the phone where they happen.
- A phone with the other species (a puppy phone and a kitten trial, or the other way round) is told whose trial it
  is and to choose that animal in Me to join (`live.join.other_kitten`, `other_puppy`), with no join button.
- The push Worker labels the kitten's moments from `cat-live-schedule.json`; its night reminder does not say a puppy
  is crying.

### Why two people feeding at once is counted once

- The browser never writes the tables. `live_act()` locks the trial row, so actions on one trial are applied one
  after the other.
- A moment is answered once. The second "Give breakfast" gets `already_done` with the first person's name; the
  phone takes back the credit it showed and says "Breakfast: Ada had already done it."
- Every action has an id chosen by the phone, unique per trial. Sending it again (after a lost connection) returns
  `duplicate` and changes nothing.
- Times are checked on the server: an action says when it happened (for the offline queue), which must be within
  12 hours before and 2 minutes after now, and within the moment's window (2 minutes' grace either side).
- Limits: 30 actions a minute per person, 10 new trials a day per household, snapshots up to 300 KB.

### Offline and fallbacks

- **Offline:** actions are answered on the phone at once and queued in this device's storage
  (`trialrun.live.v1`), then sent in order when the connection is back. If the server says a moment was already
  done by someone else meanwhile, the phone corrects itself. Actions the server refuses for good (window closed,
  not allowed) are dropped from the queue with a message; network errors are kept and retried.
- **Offline-first** (`offlineHouseholds` flag, off): the queue is replayed with the phone's clock through
  `live_replay()` (0032), conflicts are settled by deterministic rules whatever order phones reconnect in, and the
  phone shows an offline banner, what is waiting, "Synced", and a plain note for anything that did not stand. See
  `docs/offline-households.md`.
- **No Realtime** (blocked network, the service down, the channel refused): the phone checks the log every 20
  seconds instead, while online.
- **Reconnecting** (joining a trial, coming back online, a retry): only the newest connection attempt may change the
  status. A replaced channel's late "closed" (Realtime sends it once the server has let the channel go, which can be
  after the new one is live) and an earlier attempt's 10-second connect timeout are ignored, so a working connection
  never flips to "Live sharing is not available".
- **No server at all** (Supabase not set up, signed out, no household, or `realtime_unavailable` with no log
  either): the panel offers the one-phone flow, the existing hand-over link, so the household can carry on with
  one phone at a time.
- Ending a shared trial early on one phone ends it for everyone only if that person started it or owns the
  household; otherwise it ends on that phone only and the others carry on.

## Presence and duty rota

- **Online now:** members connected to the household's private Realtime channel `live:<household id>`. Each phone
  shares only its member's id and first name. Nothing else, and never a place.
- **On duty now:** the person given the current part of the day (the same four parts as the existing live trial
  rota: morning before 10:00, daytime to 17:00, evening, night).
- **Rota:** the trial's starter or the household owner can give any part to anyone; the person holding a part can
  give it away. Anyone can ask the holder to swap ("Can you take the night?"); the holder answers yes or no; the
  asker can take the request back. One open request per part at a time.
- **Who did what:** the log, newest first, with first names and times.

## Reminders

The person on duty for a moment is reminded when it opens. If it is still not done after `ESCALATE_AFTER_MIN`
minutes (10 by default, never later than half the moment's window), the others are reminded too. If nobody on duty
can be reached (nobody holds that part, they turned reminders off, or they have no device), the others are reminded
at once. Each person chooses on the Me screen:

- reminders on this device (a browser's Web Push subscription, or the app's push token);
- "Remind me during shared live trials" (off stops all of them, on every device);
- **quiet hours**: in these hours they are only reminded about the parts of the day they are on duty for.

The Worker never reminds anyone twice for one moment, and stops once the moment is done or its window has closed.
Wording is the same as the app's own reminders, with first names only. See `worker/push/README.md`.

With the `nativePush` flag (docs/notifications.md), the apps show one Notifications card in Me in place of this one,
and the person also chooses which kinds the server sends (training moments, night wakings, household hand-overs;
`push_prefs.categories`, 0027).

## Privacy

- **First names only.** Other members see the first word of a member's household display name (at most 20
  characters), in the panel, the log, presence and reminders. Nothing else from the account.
- **No location.** Nothing here stores or sends a place. Quiet hours use the time zone name the phone reports
  (for example `Europe/London`), only to work out the hour.
- **Who can read what (row-level security):** members read their own household's trial, moments, log and swap
  requests; each person reads only their own devices and reminder choices. Nobody writes any of these tables
  directly. The Realtime channel accepts only members of that household. Which reminder went to whom
  (`live_pings`) is not readable through the app at all.
- **What the server keeps:** the trial's settings and rota, the moments and who answered each, the log (member,
  action, time, a random device id), swap requests, the latest snapshot of the simulation (the same data the app
  keeps on the phone for a trial, without reminder settings), push endpoints or device tokens with their keys, and
  reminder choices.
- **Logs** of the Worker hold counts and outcomes only: never names, endpoints, tokens or IP addresses.
- **Subject access:** `live_export_for(user_id)` returns what these tables hold about one account (service role
  only, like `email_export_for`).

### Retention

| What | Kept until |
|---|---|
| A trial: settings, moments, log, swaps, snapshot, reminders sent | 30 days after it ends. A trial nobody ended counts as ended a day after its scheduled end |
| A device for reminders | Turned off on that device; the push service says it is gone; 10 failures in a row; nothing reached it for 6 months; or the account is deleted |
| Reminder choices | The account is deleted |
| A member's own log rows after they delete their account | The rows stay for the household's trial with the member removed (shown as "Someone"), and go with the trial |
| A member who leaves the household | Their past actions stay in that trial's log until it is deleted |
| The offline queue, and the household's names and log on the phone | On the phone only. The queue is cleared when the trial ends or is left; the rest is replaced by the next shared trial |

`purge_old_live_data()` does this. It runs daily from the push Worker (03:41 UTC) whenever the Worker has the
Supabase settings; the same periods are items of the nightly `trialrun-retention` job from 0045 (`docs/retention.md`; deleting waits for decision D10) (not the commented line at the end of the migration). Update `privacy.html` before
switching the flag on: it should say that household members see each other's first names and actions during a
shared trial, and list these retention periods.

## Set-up

Nothing here is needed while the flag is off. No key or secret goes in the repository: the VAPID public key and
the Supabase anon key are public by design; everything else is a Worker secret.

### 1. Database

1. Run `supabase/migrations/0011_live_households.sql` in the Supabase SQL editor (after 0001; it does not need 0002
   to 0010), then `0022_live_kittens.sql` (for the kitten course; harmless without it).
2. **Realtime:** Supabase dashboard, Project Settings, Realtime: make sure Realtime is enabled and **turn off
   "Allow public access"** (so private channels need the rules in the migration). Then, in the SQL editor:
   `select public.live_enable_realtime();` It adds `live_actions` to the `supabase_realtime` publication and the
   channel rules to `realtime.messages`, and returns what it did. The migration already ran it once; run it again
   if Realtime was switched on later. Check under Database, Publications that `supabase_realtime` includes
   `live_actions`.
3. If the push Worker will not run: the same periods are items of the nightly `trialrun-retention` job from 0045 (`docs/retention.md`; deleting waits for decision D10); do not
   paste the commented line at the end of the migration.

### 2. Web Push (browsers and the installed web app)

1. Make a VAPID key pair once: `npx web-push generate-vapid-keys` (or any P-256 key pair, base64url).
2. The **public** key goes in `www/config.js` as `vapidPublicKey` and in `worker/push/wrangler.toml` as
   `VAPID_PUBLIC_KEY`.
3. The **private** key: `cd worker/push && npx wrangler secret put VAPID_PRIVATE_KEY`. Never in the repository.
4. `VAPID_SUBJECT` in `wrangler.toml`: `mailto:` an address you read, or an `https:` page. Push services use it to
   contact you about problems.
5. On iPhone, Web Push works only for the web app added to the Home Screen (iOS 16.4 and later).

### 3. iPhone app (APNs)

The app has `@capacitor/push-notifications` and the Push Notifications capability (`App.entitlements`) and uses them
with the `nativePush` flag (docs/notifications.md). It needs an APNs key from the Apple Developer account (`.p8`,
its Key ID and the Team ID). Steps and the open TODOs (the adapter is
untested against Apple, and Apple's API needs HTTP/2) are in `worker/push/README.md`, "APNs".

### 4. Android app (FCM)

Needs a Firebase project with the Android app added, `google-services.json` in `android/app/` (never committed: the
release workflow writes it from `GOOGLE_SERVICES_JSON_BASE64`), and a service account key for the Worker. The app
has `@capacitor/push-notifications` (docs/notifications.md). Steps and TODOs are in
`worker/push/README.md`, "FCM".

### 5. The push Worker

```sh
cd worker/push && npm ci
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put VAPID_PRIVATE_KEY
# and, when set up: APNS_KEY, FCM_SERVICE_ACCOUNT
# wrangler.toml: SUPABASE_URL, VAPID_PUBLIC_KEY, VAPID_SUBJECT (and the APNS_* / FCM_PROJECT_ID settings)
npx wrangler deploy
```

**Master switch:** `PUSH_SENDING` in `wrangler.toml`, `"off"` by default. `"log"` works out who would be reminded
and logs the counts without sending; `"on"` sends. Setting it back to `"off"` and deploying stops all reminders.

### 6. Turn it on

1. `www/config.js`: Supabase settings (already needed for accounts), `vapidPublicKey`, and
   `flags.liveHouseholds = true`. Try it on a preview first.
2. Run `npm run sw` if `www/` files changed, as usual.
3. Update `privacy.html` (see Privacy above).

The order to switch these on, with the dashboard clicks and the checks after each: `docs/switch-on-accounts.md`.

## Tests

- `node tests/live-households.js`: two browser contexts (two members) against a stubbed Realtime and Supabase
  layer: flag off changes nothing; each sees the other's actions; two simultaneous answers count once; the offline
  queue syncs; the hand-over fallback works when realtime is unavailable; with `sim2`, two phones share the
  simulation's live trial; with a kitten, two phones share the kitten's live trial (and a puppy phone is told it
  is a kitten trial).
- `node --test tests/live-cloud.test.js`: `TRCloud`'s live calls and error codes.
- `bash supabase/tests/run.sh` (as a PostgreSQL superuser): `live_check.sql`, in its own fresh database.
- `tests/integration/journeys.mjs`, journeys `live` and `notifications`: a real local Supabase with Realtime, and
  the push Worker in Miniflare sending to APNs, FCM and Web Push stand-ins (`tests/integration/README.md`).
- `cd worker/push && npm test`: who is reminded and when, the Web Push encryption against RFC 8291's example,
  VAPID, the Worker run against a fake database and push services, and the APNs and FCM adapters against fakes.

## Not done yet

- APNs and FCM adapters are untested against Apple and Google (tested against mocks; see `worker/push/README.md`).
  The app includes `@capacitor/push-notifications`, used only with the `nativePush` flag.
- Reminder wording from the Worker is English only.
- The panel's wording is in `strings-live.json` (English); other languages fall back to English until translated.
