# Email Worker (worker/email)

A Cloudflare Worker that sends Pawprentice's lifecycle emails from an outbox in Supabase. Off until set up: it sends
nothing unless `SENDING = "on"`, a provider is chosen and its key is set. The app side is behind the `emails` flag
in `www/config.js`. Background, consent rules and the legal notes are in [docs/emails.md](../../docs/emails.md).

## Why a Cloudflare Worker (not a Supabase Edge Function)

- The other back-end pieces (`worker/ask`, `worker/payments`) are Workers: one platform, one way to deploy, one
  place for secrets and logs.
- Workers have cron triggers built in. Edge Functions need pg_cron plus pg_net to call them on a schedule.
- The same vitest set-up as `worker/payments`, with a fake Supabase and a fake provider: no network in tests.
- Supabase stays the system of record: the outbox, preferences and suppression live in Postgres
  (`supabase/migrations/0006_email.sql`), so the app and database triggers queue emails without knowing about the
  Worker.

## How it works

```
app / database trigger --queue_email() or waitlist insert--> public.scheduled_sends (outbox, unique dedupe_key)
cron "* * * * *"  --email_claim_due()--> decide (prefs, suppression, passed?) --> render --> provider --> email_mark()
cron "17 9 * * *" --email_reminder_candidates()--> plan day 2 / 5 / 12 reminders and re-engagement --> outbox
provider webhooks --> email_events; hard bounces and complaints --> email_suppression
```

- **Idempotent.** Every email has a unique `dedupe_key` in the outbox, so queuing twice is harmless. Claiming
  locks rows (`for update skip locked`), so two cron runs never take the same row. The outbox row id is sent as the
  provider's idempotency key (Resend keeps it 24 hours). A crash mid-send leaves the row "sending"; after 15
  minutes it goes back to pending (up to 5 tries). Marking a row twice changes nothing.
- **Checked at send time.** Preferences, suppression and "has passed" are read when the email goes, not only when
  it was queued, so unsubscribing or passing stops anything still waiting.
- **Personal data.** Addresses are read from `auth.users` / `waitlist` at send time and never stored in the email
  tables (only a SHA-256 hash). The household invite address is wiped once handled. Logs hold template, category
  and outcome only.

| Email | Template | Category | Who / when |
|---|---|---|---|
| Waitlist confirmation (double opt-in) | `waitlist_confirm` | service | On joining at join.html (database trigger); at most one a day per address |
| Welcome | `welcome` | service | After sign-up (js/cloud.js, once per account) |
| "Carry on" reminders | `stalled_1/2/3` | reminders | Started, not passed, idle 2 / 5 / 12 days. Stop on passing or "turn off reminders" |
| Your puppy misses you | `reengage` | marketing | Only with marketing consent; idle 21+ days after the reminders; at most every 90 days |
| Pass receipt | `pass_receipt` | service | Off (`PASS_RECEIPTS`): Stripe sends receipts |
| Certificate issued | `certificate` | service | After issuing (js/cloud.js), with the verify.html check link |
| Partner invite | `partner_invite` | invite | Only for invites where the partner ticked the email consent box (0005) |
| Household invite | `household_invite` | invite | When an owner types an address for an invite code (Me, account card) |
| Withdrawal acknowledgement | `withdrawal_ack` | service | When someone uses the EU withdrawal function (payments Worker `/withdraw`, 0056): what they sent and when it was received (UTC). Required by law; sent unless the address is suppressed (`docs/withdrawal.md`) |
| Magic link, confirm sign-up | `auth_*` | auth | Sent by Supabase via custom SMTP; `npm run auth-templates` makes the HTML |

## Set-up

1. Run `supabase/migrations/0006_email.sql` in the Supabase SQL editor (after 0001 to 0005).
2. Make an account with **Resend** (first choice) or **Postmark**, add your sending domain and the DNS records they
   give you (SPF, DKIM, plus a DMARC record; see docs/emails.md). Postmark: also make a "broadcast" message
   stream for marketing.
3. `cd worker/email && npm install`, fill in `[vars]` in `wrangler.toml` (EMAIL_FROM, COMPANY_NAME,
   COMPANY_ADDRESS, SUPABASE_URL, WORKER_URL after the first deploy), then set the secrets:
   ```
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   npx wrangler secret put UNSUBSCRIBE_SECRET          # openssl rand -base64 48; never change it afterwards
   npx wrangler secret put RESEND_API_KEY              # or POSTMARK_SERVER_TOKEN
   npx wrangler secret put RESEND_WEBHOOK_SECRET       # or POSTMARK_WEBHOOK_AUTH ("user:password")
   ```
4. `npm run deploy`. Add webhooks at the provider:
   - Resend: `https://<worker>/webhooks/resend`, events `email.bounced`, `email.complained`, `email.delivered`,
     `email.delivery_delayed`.
   - Postmark: `https://user:password@<worker>/webhooks/postmark` for Bounce, Spam Complaint, Delivery and
     Subscription Change, on both streams.
5. Check with `EMAIL_PROVIDER = "log"` and `SENDING = "on"` first (it logs instead of sending), then switch the
   provider, then set `flags.emails`, `emailUrl` in `www/config.js`.
6. Supabase auth emails: see "Supabase auth emails" in docs/emails.md (custom SMTP and the generated templates in
   `auth-templates/`).

Turning `SENDING` back to `"off"` stops all sending at once; anything waiting expires.

## Endpoints

| Method and path | From | Does |
|---|---|---|
| `GET /u/TOKEN?c=` | footer link | Redirects to email-preferences.html (a GET never changes anything: link scanners) |
| `POST /u/TOKEN?c=` | mail apps (RFC 8058 one-click) | Unsubscribes at once |
| `GET/POST /prefs`, `POST /unsubscribe` | email-preferences.html | Read and change choices with the link's token |
| `GET/POST /me/prefs` | the app's Me screen | The same, signed in (Supabase access token) |
| `POST /webhooks/resend`, `/webhooks/postmark` | provider | Bounces, complaints, deliveries |
| `POST /review/sign-in` | the app (`reviewerDemo` flag) | The App Review demo account: fixed code, then a one-time Supabase token hash (`src/store.ts`) |
| `POST /forms/waitlist` | join.html and back.html (`waitlistUrl` + Turnstile) | Checks the Turnstile token, then saves the waitlist row. Optional `source` ("join" or "kickstarter", 0020_waitlist_source.sql). With `LAUNCH_KIT = "on"` and `launch: true` (join.html with the launch kit): `launch_join()` (0042) with the invite code and consented campaign tags, answering `{ok, code, key}` (docs/launch-kit.md) |
| `POST /forms/concern` | support.html (`concernUrl` + Turnstile) | Checks the Turnstile token, then calls `submit_concern()` |
| `POST /forms/directory` | provider-apply.html (`directoryApplyUrl` + Turnstile, `directory` flag) | Checks the Turnstile token (action "directory"), then calls `directory_apply()` (0026); never approves anything |
| `GET /health` | anyone | `{ok, sending, provider}` |

`c` is `reminders`, `marketing`, `lifecycle`, `all` or `never` (`lifecycle`, `all` and `never` also turn the lifecycle
emails off through `lifecycle_emails_off`; never: the address goes on the suppression list as
"do not contact"; invite emails use this, since the person has no account).

**Lifecycle emails** (category `lifecycle`, 0031, `docs/lifecycle.md`). Off unless `LIFECYCLE_EMAILS = "on"`: then
the daily cron also calls `lifecycle_queue_due()` (or the owner schedules it with pg_cron instead). Only people who
opted in to them in the app get them; `lifecycle_arrival` also needs marketing consent and uses the marketing sender
and stream. The server checks the caps again at claim time and passes `vars.skip` with the reason when an email is
no longer due. `SENDING` still decides whether anything goes out.

### Store readiness (none of these sends an email)

- **Moderator alerts.** `supabase/migrations/0010_moderator_alerts.sql` queues a `moderator_alert` (category `staff`) for
  every new meet-up, person, concern or AI answer report. The row has no address: the Worker sends it to
  `MODERATOR_EMAIL`, and skips it (`no_address`) while that is empty. It holds counts and a link to the admin console,
  never report text, names or addresses.
- **Demo sign-in.** Off unless `REVIEW_DEMO = "on"` and the secrets `REVIEW_DEMO_EMAIL` and `REVIEW_DEMO_CODE` (8 to 10
  digits) are set. See `docs/store-review.md` for the whole set-up and the App Review notes.
- **Turnstile.** `/forms/*` are off until `TURNSTILE_SECRET` is set; `/forms/concern` and `/forms/directory` also need `SUPABASE_ANON_KEY`.
  The token is checked with Cloudflare (no IP address is sent) and must be for the right form (`action`), and for one
  of `TURNSTILE_HOSTNAMES` when that is set.

## Wording

Emails are in `www/content/<locale>/emails/*.json` (one file per email plus `layout.json`), with the same review
fields as the rest of the content. English is complete; another locale only needs the items it translates, and
falls back to English item by item. After changing any of them:

```
npm run templates        # rebuilds src/templates.gen.json (tests and deploy check it is up to date)
npm run auth-templates   # rebuilds auth-templates/*.html for Supabase
```

## Tests

`npm test` (vitest, no network, no keys) and `npm run typecheck`. The SQL side has its own checks in
`supabase/tests/email_check.sql` and, for the moderator alert, `supabase/tests/store_check.sql` (both run by
`supabase/tests/run.sh`). `test/store.test.ts` covers the store readiness routes.
