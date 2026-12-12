# Security review (December 2026)

A review of the database (migrations 0001 to 0011), the five Cloudflare Workers (ask, payments, email, insurer,
push), the web app and its admin and partner pages, the dependencies and the GitHub Actions workflows. Fixes are on
branch `feat/security`: migration `0012_security.sql`, Worker changes with vitest tests, a cleaner for untrusted
trials in the app, a Content-Security-Policy, and three new checks:

- `supabase/tests/security_check.sql` (run by `supabase/tests/run.sh`, on a database with Supabase's default
  privileges from `supabase/tests/supabase-defaults.sql`, so a forgotten `revoke` shows up as it would on a real
  project);
- `tests/security.js` (Playwright: hostile hand-over links and live snapshots, and the CSP);
- new cases in each Worker's vitest suite.

**Privacy hardening** (findings 18 to 20, branch `feat/privacy`): migration `0021_privacy.sql` (download and delete
my data across every table, retention clean-ups that stay off until periods are set), the Sentry scrubber in
`www/js/telemetry.js`, and three more checks: `supabase/tests/privacy_check.sql`, `supabase/tests/retention_check.sql`
and `tests/privacy.js` (the real Sentry SDK with a stubbed transport).

Every confirmed issue below had a check that failed before its fix. "Hardening" means nothing was shown to be
exploitable; the change or setting just narrows what could go wrong.

## Findings

| # | Severity | Area | Issue | Status |
|---|---|---|---|---|
| 1 | **High** | App: hand-over links | A `#take=` link carries the whole trial, and `validHand()` checked only its shape. The trial screen writes some values without `esc()` (meter widths in a `style` attribute, counts, ledger amounts). A crafted link ran its own script as soon as the person tapped "Take over the puppy", with access to everything in the page, including the Supabase session in `localStorage`. Shown by `tests/security.js` (4 script runs on the trial screen, 15 across screens). | Fixed: `core/untrusted.js` (`cleanTrial`) in `handover.js`; also the CSP (#16) |
| 2 | Medium | App and DB: live households | `live_save_snapshot()` lets any household member store any JSON (up to 300 KB) as the shared trial, and other members' phones merged it straight into `S.trial` (`live/sync.js`). Same effect as #1 on every phone that joins (40 script runs in the test). Needs a household member, so Medium. | Fixed on the client (`cleanTrial` in `lhJoin`). The server still stores any JSON: accepted, since every reader now cleans it |
| 3 | Medium | Email Worker: review demo sign-in | With `REVIEW_DEMO = "on"`, the 8 to 10 digit code was protected only by an optional rate limiter (commented out in `wrangler.toml`), and a limiter error let the try through. Without it the code could be brute-forced in hours. | Fixed: the route is off without `REVIEW_LIMITER`, a limiter error refuses the try, the binding is on (10 a minute in all), docs suggest 10 digits |
| 4 | Medium | DB: waitlist | `anon` can insert waitlist rows directly (the Turnstile path in the email Worker is optional), and each row queues a confirmation email (one a day per address, no overall cap). A script could send one to any number of addresses from Trial Run's domain (harm to them and to sender reputation). | Mitigated in 0012: through the public key, the same address is saved at most 3 times a day (extra rows dropped quietly, so nothing is revealed) and at most 300 sign-ups an hour in all (`too_many_requests`). The service role (Worker, after Turnstile) is not limited. **Owner action**: switch to the Turnstile path and drop the anon insert policy (see below); the global cap means a flood can block direct sign-ups for up to an hour |
| 5 | Medium | Insurer Worker | The lead's email is typed in the app and not tied to the account, with no limit per account, so one account could pass any number of other people's addresses to the insurer as consented leads. | Fixed: at most 3 leads a day per account and per address (`429 too_many_requests`). **Owner decision**: whether the address must be the account's own |
| 6 | Low | DB: admin audit log | The `admin_audit` select policy used `is_admin()`, which includes moderators, so a moderator could read the whole audit log (admin emails, reasons, details) with a direct query, although `admin_audit_log()` and `docs/moderation-policy.md` restrict it to admins. `admin_check.sql` asserted the moderator access; it now asserts the opposite. | Fixed in 0012 |
| 7 | Low | DB and push Worker | `push_subscribe()` accepted any `https://` endpoint for Web Push, and the push Worker POSTs (with a VAPID token) to whatever is saved: a signed-in person could make the Worker send requests to any host (blind SSRF from Cloudflare). | Fixed: only FCM, Mozilla, Apple and WNS push hosts, on the default port with no user name, in `push_subscribe()`, a table constraint (existing rows that do not match are deleted) and the Worker |
| 8 | Low | DB: household invite emails | One email per invite code and address, at most 10 a day per sender, but an owner can make any number of codes, so the same address could get 10 invite emails a day. | Fixed in 0012: at most 3 different invites from one person to the same address in 7 days (`too_many_invites`) |
| 9 | Low | Payments Worker | `/code` needs no sign-in and asks Stripe for each code: promotion codes could be tried in bulk, using up Stripe API limits. `/checkout` and `/redeem` had no limit either. | Fixed: `CODE_LIMITER` binding, 20 a minute per IP for `/code`, `/redeem`, `/checkout` (on in `wrangler.toml`; fails open so payments keep working if the limiter errors) |
| 10 | Low | App: `merge()` | `merge()` copied a `__proto__` key from its source, so data from a link or snapshot could set the prototype of the trial object (not `Object.prototype`, so no global pollution). | Fixed: `merge()` and `cleanTrial()` skip `__proto__`, `constructor`, `prototype` |
| 11 | Low | App: hand-over links | A short link could decompress to gigabytes (memory exhaustion on the receiving phone). | Fixed: links over 64 KB, or over 512 KB unpacked, are refused while streaming |
| 12 | Low (npm audit: high) | Dependencies | `tar` < 7.5 under `@capacitor/cli` (path traversal on extraction, npm advisory "high"). Only the build tool uses it, on its own templates, so practical exposure is low. | Fixed: `overrides` to `tar` 8.1.7; `npx cap` and template extraction checked. All five Workers: `npm audit` 0 vulnerabilities |
| 13 | Low | Privacy: subject access | `admin_export_user` did not include what 0011 stores about a person (live trial actions, reminder choices, push devices). | Fixed in 0012 (`live_households`, without the push addresses themselves) |
| 14 | Info | DB: sequences | With Supabase's default privileges, `anon` and `authenticated` had usage and update on `admin_audit_id_seq` and `partner_audit_id_seq` (not reachable through PostgREST). `analytics_events_id_seq` from 0014 (merged after 0012) has the same grants. | Fixed in 0012 for the first two; Fixed in 0016_analytics_sequence.sql |
| 15 | Hardening | CI | `actions/checkout` left the `GITHUB_TOKEN` in `.git/config` for later steps (npm install scripts, the test browser). | Fixed: `persist-credentials: false` everywhere (no workflow pushes) |
| 16 | Hardening | App: CSP | No Content-Security-Policy, so any injection (like #1) could run inline script. | Added: a `<meta>` CSP on `index.html`, `admin/index.html`, `partners/index.html` (below) |
| 17 | Medium (integrity) | Certificates | `issue_certificate()` trusted the app: the test ran and was marked on the phone, so anyone signed in could issue themselves a certificate (and a partner completion) by editing the saved progress. (Listed as accepted for the prototype in the first version of this review.) | Fixed for the theory questions on branch `feat/server-marking`, behind the `serverMarking` flag: `0017_server_marking.sql` keeps the answer key where no app role can read it, draws and marks attempts on the server (time-boxed, rate limited, answers only to the questions drawn), links each certificate to a passing attempt, and with `require_server_marking` on refuses a certificate without one. `verify_certificate()` and `verify.html` say whether a certificate was marked online. Checked by `supabase/tests/marking_check.sql` and `tests/marking.js`. **Owner action** 12 switches it on; what is still trusted is below |
| 18 | Medium (privacy) | App: error reports | Sentry SDK 11 (the version `telemetry.js` loads) no longer reads `sendDefaultPii: false`. Its replacement, `dataCollection`, defaults to collecting user info, so with a DSN set every report asked Sentry to infer the sender's IP address (`sdk.settings.infer_ip: "auto"`, and `{{auto}}` on session pings), and page addresses kept their query string. Reports also carried the page's `#fragment` (invite, hand-over, pilot, backer and partner codes, sign-in tokens), console messages, error messages with names or emails, and clicked elements' `aria-label`s. Shown by `tests/privacy.js`, which runs the real SDK with a stubbed transport. | Fixed: every `dataCollection` option off, no session pings, and `beforeSend` / `beforeBreadcrumb` rebuild each report from an allow-list (error type, message and stack, page address without query values or fragment value, User-Agent, a trail of navigation, taps and requests) with emails, tokens, codes, long numbers, anything typed on the page and the names the app holds (`features/privacy.js`) replaced; `infer_ip` forced to `"never"`. Off until `sentryDsn` is set |
| 19 | Low (privacy) | DB: subject access and erasure | No self-service export, and `admin_export_user` still missed tables added since 0012 (AI answer reports, test attempts, the pilot, backers, partner invitations received, emails and insurer records in one place). Deletion left the email typed on support-page concerns and on partner invitations sent to the person, and a household named after them kept the name. | Fixed in 0021: `export_my_data()` and the app's "Download my data"; `admin_export_user` returns the same sections; `delete_user_data()` clears those emails, renames such households and writes an `account_deletions` note. `supabase/tests/privacy_check.sql` fails if a new column pointing at `auth.users` is not exported or explicitly withheld, and if a deleted person's id, name or email is left anywhere but the records kept on purpose |
| 20 | Info (privacy) | DB: retention | Several kinds of data had no deletion at all (expired invite and pilot codes, unconfirmed waitlist sign-ups, closed reports and concerns, AI answer reports, replaced consent answers). The periods are an open owner decision (D10). | Built, off: `run_retention()` in 0021 with one period per item in `retention_settings` (empty = off), scheduled daily by pg_cron if installed. `supabase/tests/retention_check.sql` checks each item deletes exactly the rows due and nothing while off. **Owner action** 13 |

### Accepted, or for the owner to decide

| Severity | Area | Note |
|---|---|---|
| Medium (integrity) | Certificates: the parts still marked on the phone | After #17 only the theory questions are marked by the server. The other two parts of the test (spot the hazards, reading your dog) and the puppy trial still run on the phone and are only reported: a certificate's `parts` records them as the app sent them, and `issue_certificate()` does not check them. Someone who edits the saved progress can still skip those parts, though not the theory. Closing this needs the server to replay them (for example, the app sends the hazards tapped and the moment of each tap, and the server scores them against its own copy of the rooms and clips), or a proctored version. Until then the check page says "Theory questions marked online", not more. Partner progress (`share_partner_progress`: test parts passed) is also reported by the app. |
| Low | Certificates: the question bank | The theory questions and their answers are public in the app on purpose (people practise with them), so server marking stops forged passes, not someone looking answers up while taking the test. The 60-minute limit and the rate limits keep that to a person taking the test with the bank open. |
| Low | Certificates: before the switch | Until the owner sets `require_server_marking`, `issue_certificate()` still issues without a server-marked pass (so the app with the flag off keeps working); those certificates show on the check page as marked on the phone. Certificates issued before 0017 stay valid and show the same way. |
| Low | Workers: origins | Production `ALLOWED_ORIGINS` in the ask, payments and email Workers includes `http://localhost:5173`. Origin checks only stop other websites in browsers (any script can send any Origin), so this is hygiene: remove it in production. |
| Low | Ask Worker | Abuse is limited by a per-IP rate limit (20 an hour, KV, IP stored as an HMAC) and the Origin check. A distributed client can still spend AI budget: set a spending cap with the provider and a Cloudflare rate-limit rule (below). |
| Low | Reports | The public-key report caps in `submit_concern()` and `report_ai_answer()` can be used up by one person (blocking reports for others for a while). Turnstile (below) fixes this. |
| Low | Partner portal | A verified partner can change its logo and welcome text without being verified again. A moderation process question. |
| Low | Partner counts | `partner_counts` rounds small numbers, but two looks at slightly different moments could tell one person apart. Accepted for the pilot. |
| Low | Live snapshots | The server stores any JSON a member sends (#2): accepted, since readers clean it. |
| Hardening | CSP | `style-src 'unsafe-inline'` (the app sets `style` attributes) and `connect-src https: wss:` (the Supabase and Worker addresses come from `config.js`). If `posthogHost` is self-hosted or changed, add its assets host to `script-src`. |
| Hardening | CI | Actions are pinned to major tags (`@v4`), not commit SHAs; `npm i --no-save playwright` is unpinned; the Workers' lockfiles are out of step with their `package.json` (`npm ci` fails), which is why CI uses `npm install`. Pin by SHA (with Dependabot to update), sync the lockfiles and switch to `npm ci`. |

## What was checked and found fine

- **RLS and grants** (checked by `security_check.sql` with Supabase's defaults): every public table has RLS; every
  `SECURITY DEFINER` function sets `search_path = ''`; the public key can run only `normalise_code`,
  `verify_certificate`, `partner_share_version`, `partner_colour_ok`, `partner_invite_info`, `submit_concern`,
  `email_category`, `confirm_waitlist`, `report_ai_answer`, and 0014's `analytics_ingest` and `analytics_forget`
  (forgetting needs the device's random install id), and can only add waitlist rows (named columns) and read
  the partner price list; signed-in people never get table-wide insert or update, nor truncate, trigger or references;
  the admin statistics views are not readable through the API.
- **Admin functions** all go through `require_admin()` with the right minimum role and a reason, and write the audit
  log; `admin_audit` is append-only (also for the database owner); nobody can add themselves to `admin_users`.
- **Outcome check-ins (0024)**: people read only their own enrolment, consent records and answers, and can add an
  answer directly only for themselves, only for an animal they enrolled, and only in the answer columns; changes go
  through the `checkin_*` functions. Staff never read rows: `admin_checkin_outcomes` (admins only) and
  `partner_checkin_outcomes` (a partner's own sharing group) return counts, with nothing for a group under 10.
  `checkin_emails_off` is the email Worker's (service role) alone. Checked by `supabase/tests/checkins_check.sql`.
- **Households and partners**: members see only their own households, invites are single-use and expire, partner
  staff see only their organisation, partner invite info for the public key shows only verified organisations.
- **Realtime**: live channels are private (`live:<household id>`), and `realtime.messages` policies call
  `live_topic_ok()`, which checks membership. Public channels must be switched off in the dashboard (below).
- **Payments Worker**: Stripe signatures are checked in constant time with a 5-minute tolerance, each event id is
  recorded once (replays do nothing), RevenueCat's Authorization header is compared in constant time, checkout
  session ids are validated, errors say "server" without detail.
- **Email Worker**: Resend (Svix) signatures with a timestamp tolerance, Postmark basic auth in constant time,
  preference and unsubscribe links signed with HMAC, template variables escaped and button links restricted, Turnstile
  checked with Cloudflare (success, action, optional hostnames), logs never hold addresses or tokens.
- **Insurer Worker**: sign-in required by default, the exact consent wording is required, withdrawal tokens are
  stored hashed, the referrals CSV needs the admin token (constant time), has no personal data and neutralises
  formulas.
- **Ask Worker**: inputs are trimmed and capped, source links are filtered to https on allowed hosts, answers are
  drawn with text nodes (`ask.js`), not HTML.
- **Admin console and partner portal**: every value from the database goes through `esc()`; CSV exports quote cells
  and neutralise `= + - @`, tab and CR; the console sets `referrer` to `no-referrer`; the service worker never caches
  `admin/` or cross-origin responses.
- **Links**: `#partner=`, `#invite=` and app links are matched against strict patterns and the site's own hosts
  (`store/links.js`); `verify.html?code=` validates the code and draws results with `textContent`; partner logos are
  only shown from trusted hosts; the only `postMessage` (to the service worker) carries media URLs from the same page.
- **Uploads**: `cloud.js` uses PKCE, and removes hand-over links (and `state.local.area`) before saving progress.
- **Download my data** (#19): `export_my_data()` reads only the caller's rows (`auth.uid()`), refuses the public key,
  and leaves out other people's data (reports about the caller, other people's blocks, staff-written partner records).
  The app builds the file on the device and leaves out the sign-in session. The retention functions run only as the
  service role; their table and condition list is fixed text, never from a caller.
- **Secrets**: none found in the repository or its history (keys in tests are generated at run time); `config.js`
  holds only public values.

## Content-Security-Policy

`index.html` (and, without the analytics hosts, `admin/index.html` and `partners/index.html`):

```
default-src 'self' capacitor://localhost; script-src 'self' capacitor://localhost 'sha256-…' https://eu-assets.i.posthog.com
https://us-assets.i.posthog.com https://browser.sentry-cdn.com; style-src 'self' capacitor://localhost 'unsafe-inline';
img-src 'self' capacitor://localhost data: blob: https:; font-src 'self' capacitor://localhost data: https://fonts.gstatic.com;
media-src 'self' capacitor://localhost blob: https:; connect-src 'self' capacitor://localhost blob: data: https: wss:; worker-src 'self';
manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'
```

The hash is of the one inline script (the line that loads `vendor/supabase.js`). **If you change that script, change
the hash**: `tests/security.js` fails and prints the right one. `scripts/build-single.mjs` removes the policy from
the single-file build (everything is inline there). A `<meta>` policy cannot set `frame-ancestors`; set
`Content-Security-Policy: frame-ancestors 'none'` as a header where the host allows it (not on GitHub Pages).

## Owner actions

1. **Supabase, Realtime**: in Realtime settings, turn off public channel access ("allow public access" off / private
   channels only), so only `live:<household>` channels with the `realtime.messages` policies can be used.
2. **Supabase, Auth**: turn on leaked-password protection (if passwords are ever enabled); keep OTP expiry short and
   the email rate limits on; make the redirect URL allow-list exact (no wildcards) so sign-in links cannot send people
   elsewhere.
3. **Admins**: require MFA for everyone in `admin_users` (Auth → MFA). The database does not yet check the session's
   assurance level; once all admins use MFA, `require_admin()` can also require `auth.jwt()->>'aal' = 'aal2'`.
4. **Turnstile**: set `TURNSTILE_SECRET`, `turnstileSiteKey` and `waitlistUrl`/`concernUrl`, then drop the
   `"waitlist: anyone can join"` policy and the waitlist insert grant to `anon` (a new migration) so sign-ups only come
   through the Worker. The 0012 caps then stop mattering.
5. **Cloudflare**: deploy the email and payments Workers with the new rate limiting bindings (`REVIEW_LIMITER`,
   `CODE_LIMITER`; pick `namespace_id`s unique to the account). Add WAF rate-limit rules for `/ask`, `/checkout`,
   `/code`, `/forms/*` and `/review/sign-in`, and a spending cap with the AI provider.
6. **App Review**: use a 10-digit `REVIEW_DEMO_CODE`, change it for each submission, and set `REVIEW_DEMO = "off"`
   between reviews.
7. **Origins**: remove `http://localhost:5173` from the production `ALLOWED_ORIGINS` of the ask, payments and email
   Workers.
8. **Keys**: no key was found in the repository, so nothing needs rotating because of this review. Rotate any key that
   was ever pasted into a chat, an issue or a screenshot, and the Supabase service role key if it was ever in a
   browser or `config.js`.
9. **Native apps**: build the iOS and Android apps and check they start with the CSP (they serve the app from
   `capacitor://localhost` and `https://localhost`, both allowed; this was not tested on devices here).
10. **CI**: pin actions by commit SHA with Dependabot, sync the Worker lockfiles and use `npm ci`.
11. **Insurer**: decide whether a lead's email must be the account's own.
12. **Certificates** (#17): run `0017_server_marking.sql` and `supabase/answer-key.sql`, turn on `serverMarking` (with
    accounts), and once that app version is what people use, `update public.marking_settings set require_server_marking =
    true;` (`supabase/README.md` section 13). Re-run `answer-key.sql` whenever the questions change (CI checks it is up to
    date). Decide whether the hazards, reading and trial parts need server checks before partners rely on certificates.
13. **Retention** (#20, decision D10): run `0021_privacy.sql`; for each item in `retention_settings`, preview with
    `retention_preview()`, then set its period (`supabase/README.md` section 15). Check pg_cron is installed (or call
    `run_retention()` from a Worker's daily job), and keep `account_deletions` at least as long as backups. After
    restoring a backup, delete again every account listed in `account_deletions` since the backup was taken.
14. **Sentry** (#18): when setting `sentryDsn`, keep the SDK version in `telemetry.js` and the `@sentry/browser` dev
    dependency the same (`tests/privacy.js` checks), and in Sentry's project settings also turn on "Prevent storing of
    IP addresses" and data scrubbing, and set the data region and retention.
