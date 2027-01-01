# Integration tests: the real app against a real local stack

The other browser suites in `tests/` replace the accounts service, the database and the Workers with stand-ins written
in each test. This suite does not. It runs:

- **Supabase** on this computer with the Supabase CLI (`supabase start`, in Docker). That means Postgres, PostgREST,
  Auth (GoTrue), Realtime and the Mailpit mail catcher. Every migration in `supabase/migrations` is applied, then
  the word filter, the theory answer key and the test data in `stack/seed.sql`.
- **The payments, ask, email and push Workers** in Miniflare. This is workerd, the runtime Cloudflare uses. Each Worker is
  bundled from `worker/<name>/src` the way wrangler bundles it. Every request a Worker makes goes through
  `lib/stubs.mjs`:
  - Requests to the local Supabase go through to it.
  - Requests to Stripe, Anthropic, Resend, Postmark and Turnstile are answered by stubs and recorded. So are those to
    Apple's push service (APNs), Google's token and FCM services, and a browser's Web Push address: the stubs check
    the signatures with the test keys (`pushTestKeys()`), and a Web Push message is decrypted with the test browser's
    own keys (`browserSubscription()`), as the browser would.
  - Anything else is refused, and the run fails.
  - The keys are made-up test values (`TEST_KEYS`). No real key is used anywhere.
- **The web app** as people get it. `scripts/stage.mjs` copies `www/` with `overlay.json`, which fills in the local
  addresses and switches on the flags under test. Chromium (Playwright) drives the copy, one browser context per phone.

`journeys.mjs` then goes through what people do. After each step it checks the database directly:

| Journey | What happens |
|---|---|
| `signin` | Sign-in by the six-digit code in the app's own email. The code is read from Mailpit. Progress is synced both ways between two browsers on one account. |
| `devices` | Dee's progress follows her between a phone (390 x 844) and a computer (1280 x 800), as shipped and with the `deviceSync` flag. As shipped: her phone's lessons reach the account; she signs in on the computer with a new code and sees her name, puppy, lessons and points in the wide layout; a lesson finished on the computer reaches the account; the phone, still holding older progress and sent to the background, uploads nothing over it (the fix in `onboarding2/home.js`); at its next start the phone shows the computer's lesson and keeps its own copy as a backup; a lesson finished on the phone then shows on the computer at its next start. With `deviceSync` (in these two browsers only): the open phone takes in the computer's lesson when it comes back into view, without a reload, and says so; a phone not looked at since that finishes a lesson of its own puts the two together before uploading (both lessons in the account), and both devices end with lessons 1 to 7. |
| `household` | Ada makes a household and emails an invite. The email Worker's cron sends it through the stubbed provider. Ben opens the link from that email, signs in and joins. |
| `stripe` | Ada buys the Household pass. The flow is: payments Worker, then Stripe Checkout (stubbed), then a Stripe webhook signed with the test secret, then the pass in the database and the app. Ben is covered through the household. A repeated webhook grants nothing more. One signed with another secret is refused. Also covers a RevenueCat webhook and its secret. |
| `live` | Ada starts a live trial shared with the household and Ben joins it. Both phones show the same simulated puppy. Ending it reaches Ben's phone through Realtime. |
| `notifications` | Ben switches notifications on (`nativePush`) in a browser: the Notifications card in Me, the explanation before the browser asks, then the browser's question once; a moment is shown and a night waking he did not opt into is held back. His browser, an iPhone and an Android phone are registered for reminders. Ada starts a live trial with Ben on duty and a moment due; the push Worker's cron reminds him on all three: APNs (sandbox, the app's topic, an ES256 token checked), FCM (an OAuth token signed with the service account, checked), Web Push (encrypted for his browser, decrypted here, VAPID-signed). No email address goes to Apple or Google, each delivery is reported back, the next minute's run sends nothing twice, and `POST /native/test` needs his sign-in. |
| `marking` | The database draws the 20 theory questions and marks them. A certificate is issued from that pass and checked on `verify.html`. Without a server-marked pass, the certificate is refused (server marking is required in the seed). |
| `ask` | A question goes to the ask Worker, then to Claude (stubbed), and the answer appears in the app. |
| `pilot` | Ben joins the pilot group with the seeded code and sends feedback. The feedback is stored under the group. |
| `backers` | Cat redeems the seeded Kickstarter code and gets a Household pass. A used code gives nobody else anything. |
| `account` | An admin signs in to the admin console with an emailed code; the Pilot tab shows the pilot group with Ben and his feedback, from the real `admin_pilot_report()` (skipped if the `pilot` journey did not finish). The admin finds Cat and exports her data (JSON, audited). Cat then deletes her account in the app, and it is gone from the database. |

## Run it

You need Docker, Node.js 22, and `npm ci` at the root (for esbuild).

```sh
npm ci --prefix tests/integration
(cd tests/integration && npx playwright install chromium)
bash tests/integration/run.sh
```

`run.sh` does the following:

1. Builds `tests/integration/.stack/supabase/`: `stack/config.jsonc`, the migrations, the seed files and the sign-in
   email templates from `worker/email/auth-templates`.
2. Starts the local Supabase. The first run pulls the images, which takes a few minutes. If `supabase start` fails
   (most often an image registry answering "Rate exceeded"), it stops what started and tries once more.
3. Reads the stack's addresses and keys from `supabase status`.
4. Runs `journeys.mjs`. Before the first journey it waits until Supabase Auth sends the app's own sign-in email
   (see the note below).
5. Stops the stack and deletes its data. If the run failed, it first prints Supabase Auth's log lines about
   templates and mail.

`.stack/` is ignored by git.

The stack has its own project id and ports, so a Supabase you run for development (543xx) is left alone:

| Port | Service |
|---|---|
| 55321 | API |
| 55322 | Database |
| 55324 | Mailpit |
| 55380 | The app |
| 55381 to 55384 | The Workers (payments, ask, email, push) |

Options:

| Setting | What it does |
|---|---|
| `KEEP_STACK=1` | Leaves the stack running afterwards. The next run resets its database (`supabase db reset`) and reuses it. |
| `IT_ONLY=signin,household` | Runs only these journeys. They build on each other in the order above, so list the earlier ones too. A journey (or part of one) whose prerequisite is missing, because the journey that makes it failed or was not run, is reported as skipped with the reason, and the run fails. |
| `IT_HEADED=1` | Shows the browser. |
| `IT_VERBOSE=1` | Shows the Workers' logs. |
| `IT_BYHAND=1` | The launch by hand (`docs/launch-by-hand.md`), see below. |
| `IT_REALTIME=0` | For a stack without Realtime: skips the `live` journey. Sharing a live trial waits for the household's Realtime channel. |

### The launch by hand (`IT_BYHAND=1`)

This is what the owner does on the real project, rehearsed on a fresh local stack (`lib/byhand.mjs`):

1. The stack starts with **no migrations and no seed**, and with "Confirm email" on (as `docs/launch-by-hand.md` has
   the owner set it in the dashboard).
2. `npm run supabase:bundle` writes `dist/supabase-all-in-one.sql`, and the test pastes it whole, as one query, as the
   `postgres` role (not a superuser, like the SQL Editor on a hosted project). It checks every migration ran once,
   then pastes it again and checks nothing ran twice. Then the integration test data (`stack/seed.sql`).
3. `npm run connect:supabase -- --local --url http://127.0.0.1:55321 --key <the local anon key>` writes the two
   values into a scratch copy of `www/config.js` (only those two lines change; the key is masked in what it prints).
   `--local` is only for this rehearsal: without it a local address is refused.
4. The app is staged from that copy with `overlay-byhand.json`, which switches on the accounts-related flags under
   test but sets **no Worker address**, as the launch by hand has none. The journeys that need a Worker in the app
   (`stripe`, `ask`) are not run; the household invite is sent as a link, not by email. The push Worker still runs
   beside the app, for the `notifications` journey's server side.

Nothing here is committed with a flag on: the flags are switched on in the staged copy only.

When a check fails, there is a full-page screenshot of every open page in `tests/integration/.stack/shots/`. In CI
these are uploaded as the `integration-failures` artifact.

## In CI

The `integration` job in `.github/workflows/tests.yml` runs `run.sh` on `ubuntu-latest`, which has Docker, then
`IT_BYHAND=1 run.sh`. It has a 50-minute limit. It needs no secrets.

## Notes

- **Content-Security-Policy.** The browser contexts bypass the app's Content-Security-Policy (`bypassCSP`). The policy
  lists the live service addresses, not `127.0.0.1`. Nothing else about the pages is changed.
- **Why localhost.** The app is served on `http://localhost:55380`. The email Worker puts only `https://` or
  `http://localhost` links in emails, so `127.0.0.1` would break the emailed invite link.
- **Test-only setup.** Only a few steps are done in the test instead of in the app:
  - The test makes the admin account through Auth's admin API and adds it to `admin_users`, as the owner would in the
    dashboard.
  - It marks the hazard and road parts of the test as passed on the phone. Those parts are not marked by the server.
  - It counts a change to progress through the app's own `save()`.
- **Sign-in emails right after start.** The Supabase CLI has Auth fetch the email templates over HTTP from the API
  gateway (Kong). Auth loads them as it starts, usually before Kong answers. Until it tries again, about 10 seconds
  later, it sends its own default email: subject "Your sign-in link", with a link but no six-digit code.
  `supabase start` returns before that. So `journeys.mjs` first asks for a code for a probe address, every 2 seconds
  for up to 90 seconds, until the email has the app's subject and a code. Then the journeys start.
- **One email per address a second.** Auth refuses a second code for the same address within `max_frequency` (1 s
  here; 60 s by default on a hosted project). A device asking straight after another is told to wait, as a person
  would be, and the test asks again (the note "asked again" in the output).
- **The Supabase CLI's usage statistics** are switched off for the run (`DO_NOT_TRACK=1`).
- **Live households need Realtime.** That journey can only run where `supabase start` brings up Realtime, as in CI.
  The seed and `journeys.mjs` both call `live_enable_realtime()`. The CLI can apply the seed before Realtime has
  created its tables.
