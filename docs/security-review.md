# Security review (December 2026)

> The second review, of what merged after this one (0041 to 0045, the go-live and rebrand tools, the launch kit,
> launch capacity and CI; findings 31 to 36), is in `docs/security-review-2.md`.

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

**Security programme** (E8, branch `feat/security-programme`; findings 21 to 24): dependency and secret scanning in a
new Security workflow, Dependabot, actions pinned by commit SHA, security headers on every Worker response, a
Content-Security-Policy on every page, policy-violation reports (`worker/reports`, `cspReports` flag, off), a page for
reporting security problems with a draft disclosure policy and `security.txt`, the pen-test preparation pack
(`docs/pentest-prep.md`) and a security smoke suite (`tests/security-smoke.js`). Sections from "Dependency scanning"
on describe each.

**Review of the features from 0030 to 0039** (branch `feat/secreview`, findings 25 to 27): meet-ups, lifecycle
messages, offline households, referrals and gifts, partner portal v2, councils and examiners, expert Q&A, lesson
videos, research data and the follow-ups, with their admin tabs, partner pages, app modules, the Workers they touch and
the native widget and plugin sources. Fixes: migration `0040_secreview.sql`, a new `supabase/tests/secreview_check.sql`
(run by `run.sh`), more fixtures and checks in `privacy_check.sql`, and corrected wording in `docs/video.md` and the
council portal. What was looked at and found fine is under "Review of 0030 to 0039: found fine" below.

Every confirmed issue below had a check that failed before its fix. "Hardening" means nothing was shown to be
exploitable; the change or setting just narrows what could go wrong.

## Findings

| # | Severity | Area | Issue | Status |
|---|---|---|---|---|
| 1 | **High** | App: hand-over links | A `#take=` link carries the whole trial, and `validHand()` checked only its shape. The trial screen writes some values without `esc()` (meter widths in a `style` attribute, counts, ledger amounts). A crafted link ran its own script as soon as the person tapped "Take over the puppy", with access to everything in the page, including the Supabase session in `localStorage`. Shown by `tests/security.js` (4 script runs on the trial screen, 15 across screens). | Fixed: `core/untrusted.js` (`cleanTrial`) in `handover.js`; also the CSP (#16) |
| 2 | Medium | App and DB: live households | `live_save_snapshot()` lets any household member store any JSON (up to 300 KB) as the shared trial, and other members' phones merged it straight into `S.trial` (`live/sync.js`). Same effect as #1 on every phone that joins (40 script runs in the test). Needs a household member, so Medium. | Fixed on the client (`cleanTrial` in `lhJoin`). The server still stores any JSON: accepted, since every reader now cleans it |
| 3 | Medium | Email Worker: review demo sign-in | With `REVIEW_DEMO = "on"`, the 8 to 10 digit code was protected only by an optional rate limiter (commented out in `wrangler.toml`), and a limiter error let the try through. Without it the code could be brute-forced in hours. | Fixed: the route is off without `REVIEW_LIMITER`, a limiter error refuses the try, the binding is on (10 a minute in all), docs suggest 10 digits |
| 4 | Medium | DB: waitlist | `anon` can insert waitlist rows directly (the Turnstile path in the email Worker is optional), and each row queues a confirmation email (one a day per address, no overall cap). A script could send one to any number of addresses from Pawprentice's domain (harm to them and to sender reputation). | Mitigated in 0012: through the public key, the same address is saved at most 3 times a day (extra rows dropped quietly, so nothing is revealed) and at most 300 sign-ups an hour in all (`too_many_requests`). The service role (Worker, after Turnstile) is not limited. **Owner action**: switch to the Turnstile path and drop the anon insert policy (see below); the global cap means a flood can block direct sign-ups for up to an hour |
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
| 21 | Low (privacy) | App: offline cache | The service worker stored every same-origin response under its full address, so `email-preferences.html?t=<token>` (the signed link that changes someone's email choices) and `join.html?confirm=<token>` stayed on the device as Cache Storage keys, readable by anyone with the device or by any script on the origin. Shown by `tests/security-smoke.js` (fails on the old `sw.js`). | Fixed: `sw.js` stores responses without the query string (the cache was already read with `ignoreSearch`) |
| 22 | Hardening | Public pages: CSP | `privacy`, `terms`, `verify`, `join`, `support`, `delete-account` and `email-preferences` had no Content-Security-Policy (the email preferences page handles a token, join and verify have inline scripts). | Added: a strict `<meta>` policy on each (inline scripts by hash, Turnstile only where used, `form-action 'none'` where there is no form); `tests/security-smoke.js` checks every page |
| 23 | Hardening | Workers: headers | Worker responses set `nosniff` on JSON only; no HSTS, CSP, `Referrer-Policy`, `Permissions-Policy` or framing protection, and the push Worker set none. | Added: `worker/shared/security-headers.ts` on every response of every Worker, tested per Worker |
| 24 | Hardening | CI and dependencies | Actions pinned to major tags; Workers' lockfiles out of step (`npm install` in CI); Playwright unpinned; no dependency or secret scanning (the "Hardening, CI" row below). | Fixed: actions pinned to commit SHAs, lockfiles synced and `npm ci` everywhere, Playwright 1.63.0, the Security workflow (npm audit with threshold and allow-list, secret scan over the history) and Dependabot |
| 25 | Low (privacy, test gap) | DB: download and delete my data | `privacy_check.sql` is meant to prove that every table holding someone's data is in their download and is cleared on deletion, but its test person (Zelda) had no rows in any table added from 0030 on (meet-up organisers, waitlists and check-ins, lifecycle settings, referrals, gifts, partner codes, partner v2 names, council links and consents, examiner hand-offs, expert Q&A, video staff, research). Its coverage check only proves each link is *named* in the export, so a function that named a table but returned nothing, or a deletion that missed it, would have passed. No such gap was found once the rows were there: the problem was the test, not the data. | Fixed: Zelda now has rows in every table from 0030 to 0039 (and the older `live_swaps`, `moderation_actions` and `partner_staff_invites` links she had none in); new checks on what her download shows and what deletion clears or keeps without her; and a guard that fails if any link the download covers has no row of hers in the file, so the next new table cannot be missed the same way |
| 26 | Medium (privacy) | DB: council dashboard and its CSV (0035) | Months and invite links with fewer than 5 people showed as "fewer than 5", but the totals were shown exactly, so the total minus the months (or links) shown gave the hidden number back. With one month hidden, its count was exact (in the test: 58 started, 55 across the months shown, so 3 started this month). The same held for finished, passed and certificates, and for the invite-link table. | Fixed: `0040_secreview.sql` adds `council_hide_parts()` (secondary suppression): after the small parts are hidden, while what is hidden adds up to 1 to 4, the next smallest part is hidden too, so the rest is 0 or at least 5. `council_dashboard()` and `council_codes()` use it; the CSV shows exactly what the dashboard shows. The wording reads "fewer than 5 or hidden". Shown by `supabase/tests/secreview_check.sql` (failed before 0040). Comparing the same table on two days is still open (P124, below) |
| 27 | Low (privacy) | Storage: lesson videos (0037) | The bucket is private and only approved clips' files can be signed, but the storage service lets the caller choose a signed link's lifetime, so anyone with the public key could ask for a link valid for years to an approved clip while it was approved; withdrawing the clip does not end it. `docs/video.md` said links already given out last "at most an hour". The clips show no learner data, but a clip withdrawn because someone in it withdrew consent, or for a welfare concern, would stay reachable to whoever saved such a link. | Documented, not changed in code: `docs/video.md` now says so, and that **deleting** the clip (which removes its files) is what ends every link. Whether withdrawal should also delete or move the files is an owner decision (below). Not testable in the local database (there is no storage service), so no automated check |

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
| Hardening | Hosting | GitHub Pages cannot send response headers: no `frame-ancestors` (clickjacking protection), no CSP reporting endpoint, CSP only as `<meta>`; and the live site, `/staging/` and any other Pages site of the account share the `rossfarrow83.github.io` origin (storage). Accepted for the pilot; a custom domain or a host with headers fixes it (owner action 18, `docs/pentest-prep.md` section 8). |
| Hardening | CSP | `style-src 'unsafe-inline'` (the app sets `style` attributes) and `connect-src https: wss:` (the Supabase and Worker addresses come from `config.js`). If `posthogHost` is self-hosted or changed, add its assets host to `script-src`. |
| Low (privacy) | Councils (P124) | After #26 nothing can be worked out from one look at the dashboard, but a council that downloads the CSV on two days can subtract them: a month or invite link that moves from hidden to 5 may have gained only one person. Closing it needs counts that only change in steps (for example rounding to 5) or a delay. An owner decision; the same applies to `partner_counts` (above). The research exports (0038) have the same property between two exports made at different times. |
| Info (privacy) | Councils | Started and finished are each shown when 5 or more, so their difference (people who have not finished yet) can be 1 to 4. It names nobody and is the complement of a number already shown; accepted. |
| Low (privacy) | Videos (#27) | Withdrawing a clip should perhaps also delete or move its files, so that long-lived links stop working. An owner decision; until then, delete the clip when it must stop being reachable. Editors can also delete the files of a clip in review (only approved clips' files are protected), which the audit log records. |
| Low | Referrals and codes | Each account is held to 5 failed tries in 15 minutes and 20 a day, and everyone is paused after 300 failed tries in 10 minutes (referral codes; gift, partner and backer codes share the redeem box's limit). About 15 accounts trying together can pause the box for everyone for ten minutes. The same trade-off as the report caps above; accepted for the pilot. Codes are 10 to 16 characters from a 32-letter alphabet (about 50 to 80 bits), so guessing them is not practical. |
| Info | Staff records after deletion | Reviewer and actor ids in `video_reviews`, `video_audit`, the expert Q&A review fields and `research_exports.actor_email` are kept when a staff account is deleted, like `admin_audit`. An audit trail by design; the owner may want it stated in the privacy notice. |
| Hardening | App escaping | **Resolved by findings 28 to 30.** `esc()` escapes `& < > "` but not `'`, and `t()` returns its key, unescaped, when a string is missing. Nothing in scope puts user text in a single-quoted attribute or builds a key from user text, so neither is a sink today. The admin console's `ask()` puts `intro` in as HTML; every caller escapes the names it includes (meet-up and Q&A sanctions included). |
| Hardening | Partner webhooks | The webhook sender (0034's queue) is not built yet. When it is, it must check the resolved address of each delivery is public (not only the URL when it was saved), as `docs/partners2.md` says. |
| Hardening | CI | Resolved by #24: actions pinned by SHA (Dependabot updates them), Worker lockfiles synced and `npm ci` everywhere, Playwright pinned. Still open: branch protection with the Tests and Security workflows required, and GitHub secret scanning with push protection (owner action 15). |

### App hardening (findings 28 to 30, branch `feat/harden`)

Numbered after the review of migrations 0030 to 0039 (findings 25 to 27, branch `feat/secreview`), whose "App escaping" note above these fixes resolve.

| # | Severity | Area | Issue | Status |
|---|---|---|---|---|
| 28 | Hardening | App: escaping | The app's shared `esc()` (`core/ui.js`) escaped `& < > "` but not the single quote, unlike the admin console's and the partner portal's. No attribute in the app is written in single quotes today, so nothing was exploitable, but one written that way later would have been open to an injected `' onfocus='...`. One caller also put `esc()`'s output into `textContent` (the insurer's Share button), which showed `&amp;` for a name with an ampersand. | Fixed: `esc()` escapes `'` as `&#39;`; the insurer button uses the plain name. `tests/escape.test.mjs` checks the escaping and fails if any HTML escaper in `www/` leaves the quote out |
| 29 | Hardening | App: missing wording | `t()` returned the key itself (`road.stop`, `council.ho.wording`) when a string was missing in the locale and in English, so internal names reached the screen, and any key ever built from outside data would have been inserted as HTML unescaped. | Fixed: it falls back to English, then to a placeholder (`…`, never the key, never empty). On a development or test server (localhost) each missing key is still logged once as `Missing wording: <key>`, which the browser suites fail on. `tests/i18n.test.mjs` |
| 30 | Hardening | Admin console: action dialog | `ask()` (`js/admin/console.js`) inserted its `intro` and `confirmLabel` as raw HTML, so every one of its 80-odd callers had to remember to `esc()` each name it included (organisation, business, meet-up and question titles, first names, emails). All did, but one forgotten `esc()` would have run a moderator-supplied or user-supplied name as markup in an admin's session. | Fixed: both are text, escaped inside `ask()`; a caller that wants bold or code builds the value with `html\`...\`` (`js/admin/util.js`), which escapes every value it is given. Every caller updated (and the values they had escaped by hand, which would now be escaped twice, unwrapped). `tests/admin-api.test.mjs` checks the builder and fails on a caller passing markup as a plain string or escaping inside a dialog text; `tests/admin.js` shows a name holding `<img onerror>` as text in both forms, with the handler never run |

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
- **Admin console and partner portal**: every value from the database goes through `esc()` (the console's action dialog escapes its own text, finding 30); CSV exports quote cells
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

## Review of 0030 to 0039: found fine

- **Functions**: every SECURITY DEFINER function from 0030 to 0039 pins `search_path = ''` (`security_check.sql`
  checks all of them). The public key can run only `partner_invite_info`, `partners2_certificate_brand`,
  `council_code_info`, `qa_board`, `qa_question`, `video_published` and `video_object_public` from these, and none
  returns per-person data: published questions without the asker, approved clips, an organisation's public name, area
  and approved logo. The helpers that take a person's id (`meetup_rows`, `lifecycle_*`, `referral_step_done`,
  `gift_checkout_info`, `partner_code_redeem_for`, `research_study_id` and the rest) cannot be run by signed-in users
  at all. Council, examiner, partner v2, Q&A expert and video functions check the caller's role or membership first;
  `live_replay` (0032) checks household membership.
- **RLS and grants**: every new table has RLS on and no policy that lets a member read another's rows; the app
  reaches them only through functions.
- **Small numbers**: partner v2 cohorts (`partner2_small`) and the research export (k-anonymity with secondary
  suppression) were already safe against one-look differencing; the council dashboard was not (#26).
- **Untrusted text**: Q&A questions and answers, meet-up titles, partner and council names and logos (PNG checked by
  its first bytes, served as an image), video alt text and captions, podcast transcripts and offline notes are put on
  the page through `esc()` or `textContent`; the certificate check's partner line uses `textContent`. Lifecycle email
  templates are rendered by the email Worker, which escapes all five characters and allows only `https:` links.
- **Links**: `#partner=` and `#council=` codes are normalised to the code alphabet before use; deep links
  (`polish/linkmap.js`) map to in-app routes only; the Android widget uses explicit, immutable intents and its
  receivers are not exported; the iOS widget and Live Activity set no tap address (a tap opens the app), and the
  plugin only stores the widget state the app hands it.
- **Codes**: gift, referral, partner, council and backer codes come from `random_code()` (crypto random), with the
  rate limits above.
- **Workers**: the payments Worker's `/gift` route and webhook check the gift and amount on the server; the ask
  Worker's emergency screen now shares its phrases with the Q&A board without weakening them (its vitest suite
  covers them); the push Worker was not changed.
- **CSP**: every HTML page has one, including the partner, admin, certificate check and guide pages.

## Content-Security-Policy

`index.html` (and, without the analytics hosts, `admin/index.html` and `partners/index.html`):

```
default-src 'self' capacitor://localhost; script-src 'self' capacitor://localhost https://eu-assets.i.posthog.com
https://us-assets.i.posthog.com https://browser.sentry-cdn.com; style-src 'self' capacitor://localhost 'unsafe-inline';
img-src 'self' capacitor://localhost data: blob: https:; font-src 'self' capacitor://localhost data: https://fonts.gstatic.com;
media-src 'self' capacitor://localhost blob: https:; connect-src 'self' capacitor://localhost blob: data: https: wss:; worker-src 'self';
manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'
```

`admin/index.html` also has `media-src 'self' blob: https:` (the micro-video hub, `docs/video.md`): the Videos tab plays
a chosen file from a `blob:` address to measure it and make its poster before upload, and reviewers watch clips through
short-lived signed `https:` links to the private bucket. The app's clips come through the same signed links
(`media-src ... https:` above, unchanged).

`index.html` has no inline script (since December 2026 `js/cloud.js` fetches `vendor/supabase.js` itself, instead of
an inline line writing it into the page), so its policy has no hash. **If you add an inline script, add its hash**:
`tests/security.js` fails and prints the right one. `scripts/build-single.mjs` removes the policy from
the single-file build (everything is inline there). A `<meta>` policy cannot set `frame-ancestors`; set
`Content-Security-Policy: frame-ancestors 'none'` as a header where the host allows it (not on GitHub Pages).

Since #22 every other page has its own policy too (`privacy`, `terms`, `verify`, `join`, `support`, `delete-account`,
`email-preferences`, `security`, `security-policy`): scripts from the site only, each inline script by its hash,
Turnstile (`https://challenges.cloudflare.com`, script and frame) only on `join` and `support`, `object-src 'none'`,
`base-uri 'self'`, `form-action` set. `tests/security-smoke.js` checks every HTML page in `www/`, including new ones:
a page without a policy, with `'unsafe-inline'` or `'unsafe-eval'` for scripts, a wildcard or scheme-wide script
source, a missing or stale hash, or the policy after a script fails it (and the message gives the right hash).

## Dependency scanning

`scripts/security/audit.mjs` runs `npm audit` from each lockfile (nothing is installed, so no install script runs) for
the app (`package.json`: the Capacitor plugins that ship in the apps, and the build tools), every Worker in `worker/*`
and `tests/integration`, twice each: `--omit=dev` (what ships or runs in production) and in full.

| Scope | Fails the build at | Listed as a warning |
|---|---|---|
| Production dependencies | **high** or **critical** | moderate, low |
| Development-only (build and test tools, wrangler, vitest) | **critical** | high, moderate, low |

Development tools never reach people's phones or Cloudflare, but they run in CI and on developers' machines with the
repository checked out, so a critical one still stops the build. It runs in `.github/workflows/security.yml` on every
push to `main`, every pull request and every Monday (new advisories appear for packages that have not changed).

**Accepting an advisory**: only when it cannot affect Pawprentice (for example the vulnerable function is never called,
or only on a developer's machine on trusted input). Add it to `security/audit-allowlist.json` with the GHSA id, the
package, optionally the folders (`"where": ["worker/ask"]`), a reason, and `expires` at most 180 days ahead. An expired
entry fails the build, so each acceptance is looked at again; entries that no longer match are listed for removal.
`tests/security-tools.test.js` checks these rules.

**Dependabot** (`.github/dependabot.yml`): weekly (Mondays) grouped pull requests for npm (the app, with Capacitor's
packages grouped and majors apart; the Workers together; the integration suite), GitHub Actions (which keeps the
SHA pins current) and, monthly, the fastlane Gemfile. Gradle gets security updates only: Capacitor owns those versions
(`npx cap migrate`). The iOS app uses Swift Package Manager through `ios/App/CapApp-SPM`, which the Capacitor CLI writes
from the npm packages, so the npm updates cover it. `@sentry/browser` is left out: it must match the version
`telemetry.js` loads (owner action 14). Turn on Dependabot alerts and security updates in the repository settings
(owner action 15).

Today: no advisory in any of the 7 packages (production or development).

## Secret scanning

`scripts/security/secrets.mjs` looks for documented key formats only, so a match is almost always real: private keys
with key material after the header, AWS, GitHub, Anthropic, OpenAI, Stripe secret and restricted keys, webhook signing
secrets (`whsec_`), Supabase secret keys and any JWT whose payload says `service_role`, Resend, Slack, Google API keys,
npm, Sentry auth tokens, PostHog personal keys; and files that should never be committed (`.env`, `.dev.vars`,
`.p8`, `.p12`, `.pfx`, `.mobileprovision`, `.cer`, `.jks`, `.keystore`). The public keys the app is meant to ship (the
Supabase anon key, PostHog `phc_`, RevenueCat `appl_`/`goog_`, the Turnstile site key, the VAPID public key) are not
flagged. It prints a fingerprint (the first 12 hex characters of the SHA-256), never the value. The Security
workflow scans every tracked file and every line ever added in the history (full clone) on each push, pull request
and weekly; `tests/security-smoke.js` also scans `www/` and the single-file build. A false positive goes in
`security/secret-scan-allowlist.json` (fingerprint, path, reason).

Today: nothing in any tracked file or in the history. (Two test files build a PEM header around a key generated at
run time; the pattern needs key material after the header, so they are not findings.)

GitHub's own secret scanning and push protection (free for public repositories) catch more provider formats and
block a push before it lands: switch them on too (owner action 15).

### If a secret is committed

1. **Treat it as leaked** the moment it is pushed, even if the commit is reverted, the branch deleted or the pull
   request closed: the repository is public and mirrored.
2. **Revoke and replace it with the provider first** (Stripe, Supabase service role or JWT secret, Anthropic,
   Resend or Postmark, Cloudflare API token, Apple or Google keys, VAPID, webhook secrets), then put the new value
   where it belongs: `npx wrangler secret put <NAME>` for a Worker, Settings > Secrets for GitHub Actions. Never in
   the repository or `config.js`.
3. **Check the provider's logs** for use between the leak and the revocation (Stripe events, Supabase API and auth
   logs, Anthropic usage, email provider activity), and decide whether it is a personal data breach (72 hours to tell
   the ICO if it is likely to affect people).
4. **Remove it from the code**; rewriting history is optional and does not un-leak it. Record what happened here.

## Policy-violation reports

A `<meta>` Content-Security-Policy cannot name a `report-uri` or `report-to` endpoint, and GitHub Pages cannot send
the `Content-Security-Policy` or `Reporting-Endpoints` headers, so the browser never reports violations by itself.
Instead, with the `cspReports` flag on and `cspReportUrl` set in `config.js`, the app loads
`www/js/app/features/security/csp-reports.js` (lazily: with the flag off it is not even fetched), which listens for
`securitypolicyviolation` events and sends each new kind to `worker/reports`:

- **Cut down on the phone**: what was blocked as a keyword (`inline`, `eval`), a scheme (`data`, `blob`) or an origin,
  never a path or query; the page's and the script's path on this site, never the query string or `#fragment` (where
  hand-over, invite and sign-in codes live), or only the origin of another site; directive, enforce or report, line,
  column, status, app version. No code sample, referrer or policy text. Violations caused by browser extensions are
  ignored. At most 20 a page load, each kind once, in batches of up to 10, without cookies or a referrer, as a
  `text/plain` simple request (no preflight).
- **Cleaned again by the Worker** (`worker/reports`): the same fields only, page paths only on `ALLOWED_ORIGINS`,
  reports from other sites' pages and extensions dropped; 16 KB and 10 reports per request; 30 requests a minute per IP
  (Workers rate limiting; the IP is the key and is never logged; over the limit or on a limiter error the batch is
  dropped); off (503) until `REPORTS = "on"` and without the limiter binding. One `console.log` line per report
  (Workers Logs, a few days), optionally Analytics Engine. It also accepts the browsers' native formats
  (`application/csp-report`, `application/reports+json`) for a future host that can send headers.
- **Reading them**: Cloudflare dashboard > Workers > trial-run-reports > Logs, `event: "csp_report"`. A burst of
  `inline` on `script-src-elem` from the app's own pages after a release usually means a changed inline script whose
  hash was not updated; anything else blocked from an unknown origin is worth a look.

To switch on: deploy `worker/reports` (its README), then set `cspReportUrl` and `flags.cspReports: true` (owner
action 17). The flag is not remotely switchable (`REMOTE_POLICY`): a release switches it.

## Worker headers

`worker/shared/security-headers.ts` adds, to every response of every Worker (each `handle()` passes its route's
response through it, so preflights, errors and redirects get them too):

```
Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: no-referrer
Permissions-Policy: accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()
Cross-Origin-Opener-Policy: same-origin
```

The Workers serve JSON, CSV and redirects, never HTML, so the policy allows nothing. A header a route set itself is
kept (CORS, the unsubscribe redirect's `Referrer-Policy`). Each Worker's `test/security-headers.test.ts` (and
`worker/reports`'s tests) checks them on each kind of response; `tests/security-smoke.js` checks every Worker is wired.
A new Worker should import it the same way.

## Reporting security problems

- `www/security.html`: how to report privately, what to include, and the response targets (acknowledge in 3 working
  days, assessment in 10, updates every 2 weeks, serious fixes in 30 days, others in 90). Linked from the privacy,
  terms and support footers.
- `www/security-policy.html`: the vulnerability disclosure policy (scope, out of scope, how to test safely, safe
  harbour, 90-day disclosure, no rewards). **A draft for legal review**: LEGAL S01 to S06 in
  `docs/legal-review-list.md`, where the safe-harbour wording is quoted.
- `www/.well-known/security.txt` (RFC 9116): `Contact` is a placeholder (`security@trialrun.example`, marked
  `TODO(owner)`), `Expires` 2027-06-12, `Policy`, `Canonical`, `Preferred-Languages`. `pages.yml` publishes it
  (`actions/upload-pages-artifact` leaves out hidden folders, so the workflow packs the site itself). RFC 9116 wants
  it at the root of the host (`https://<host>/.well-known/security.txt`): on GitHub Pages this copy is under
  `/My-pup/`, so it becomes fully compliant with a custom domain (or a copy in the `rossfarrow83.github.io` site).
  `tests/security-smoke.js` fails once `Expires` has passed and warns 30 days before; renew it every 6 months.

## Security smoke suite and the pen test

`tests/security-smoke.js` (Security workflow): a strict CSP on every page; no inline event handlers, `javascript:`
links or `http://` addresses; no secrets in `www/` or the single-file build; every Worker wired to the shared headers;
`security.txt` valid; every page loads with no violation in Chromium; CSP reports off, on without an address, and on
(cleaned, each kind once, no cookies or referrer); the service worker caches nothing cross-origin, nothing under
`admin/` and no query string (#21).

`docs/pentest-prep.md` is the pack for the outside test: system overview and data flow, assets, trust boundaries,
STRIDE per component, the auth and RLS model, every endpoint with its expected access, known issues, the staging
stack with test accounts and seed data, a rules-of-engagement template and the owner's checklist.

## Remaining items

- **The outside pen test itself** (owner action 16): a tester, a signed scope and a separate staging stack on its
  own origin (`docs/pentest-prep.md` sections 9 to 11).
- **Security contact**: the real, monitored address in `security.html`, `security-policy.html` and `security.txt`.
- **Legal review** of the disclosure policy (S01 to S06) before it is linked from the app.
- **GitHub settings**: secret scanning with push protection, Dependabot alerts and security updates, private
  vulnerability reporting, branch protection requiring Tests and Security.
- **Hosting with headers** (custom domain or another static host): `frame-ancestors`, native CSP reporting, HSTS
  under our control, `security.txt` at the root, and an origin not shared with staging.
- **CSP reports**: deploy `worker/reports` and switch `cspReports` on, first on staging.
- **The app's CSP** still allows `style-src 'unsafe-inline'` and `connect-src https: wss:` (accepted above);
  narrowing `connect-src` to the configured service hosts needs the policy built per deployment.
- **Admin MFA** in the database (`aal2` in `require_admin()`), once every admin uses MFA (owner action 3).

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
10. **CI**: done (#24): actions pinned by commit SHA with Dependabot, Worker lockfiles synced, `npm ci` everywhere.
11. **Insurer**: decide whether a lead's email must be the account's own.
12. **Certificates** (#17): run `0017_server_marking.sql` and `supabase/answer-key.sql`, turn on `serverMarking` (with
    accounts), and once that app version is what people use, `update public.marking_settings set require_server_marking =
    true;` (`supabase/README.md` section 13). Re-run `answer-key.sql` whenever the questions change (CI checks it is up to
    date). Decide whether the hazards, reading and trial parts need server checks before partners rely on certificates.
13. **Retention** (#20, decision D10): run `0021_privacy.sql`; for each item in `retention_settings`, preview with
    `retention_preview()`, then set its period (`supabase/README.md` section 15, `docs/retention.md`). Check pg_cron runs the
    `trialrun-retention` job (or call `run_retention(null)` from a Worker's daily job), turn deleting on with
    `retention_switch` once D10 is agreed (0045), and keep `account_deletions` at least as long as backups. After
    restoring a backup, delete again every account listed in `account_deletions` since the backup was taken.
14. **Sentry** (#18): when setting `sentryDsn`, keep the SDK version in `telemetry.js` and the `@sentry/browser` dev
    dependency the same (`tests/privacy.js` checks), and in Sentry's project settings also turn on "Prevent storing of
    IP addresses" and data scrubbing, and set the data region and retention.
15. **GitHub settings** (Settings > Code security): secret scanning and push protection, Dependabot alerts and
    Dependabot security updates, private vulnerability reporting; branch protection on `main` (and `staging`) with the
    Tests and Security workflows required and at least one review.
16. **Pen test**: choose a tester, sign off the scope and rules of engagement, and stand up the separate staging stack
    (`docs/pentest-prep.md` sections 9 to 11), before launch.
17. **Security contact and reports**: set up a monitored role address (for example `security@` on the company domain)
    and put it in `www/security.html`, `www/security-policy.html` and `www/.well-known/security.txt` (renew `Expires`);
    have the lawyer review `security-policy.html` (S01 to S06); deploy `worker/reports` with `REPORTS = "on"` and its
    own `namespace_id`, then set `cspReportUrl` and `flags.cspReports`.
18. **Hosting**: consider a custom domain or a static host that can send headers (`frame-ancestors 'none'`, a CSP
    header with `report-to`, HSTS), which also gives the site an origin not shared with staging and puts
    `security.txt` at the root.
