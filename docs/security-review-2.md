# Security review 2 (December 2026)

A focused security and privacy review of what merged after the first review (`docs/security-review.md`, findings 1 to
30; `docs/pentest-prep.md`): migrations 0041 to 0045 (lesson clip events, the launch kit's waitlist queue, pilot
surveys, the pilot report fix, retention on a schedule), their admin tabs (Launch, the Pilot tab's Surveys section,
Retention), the email Worker's `/forms/waitlist` launch path, the AI helper Worker's spend cap and `/usage`, the status
page and banner, lesson clips, the sound engine, Me in sections, the go-live tools (`scripts/golive*`,
`setup-supabase`, `setup-worker`, `switch-on`), the rebrand tool, and the CI changes (`scripts/ci-paths.mjs`,
`scripts/ci-test.sh`, `tests.yml`, `cloudflare-pages.yml`, `pages.yml`).

Branch `feat/secreview2`. Fixes: migration `0048_secreview2.sql` with `supabase/tests/secreview2_check.sql` (appended
to `supabase/tests/run.sh`), `tests/secreview2.test.mjs` (in the always-run checks job), and new cases in
`tests/golive.test.mjs` and `worker/ask/test/budget.test.ts`. Each fix's check failed before the fix and passes after.
Numbering carries on from the first review.

## Findings

| # | Severity | Area | Issue | Status |
|---|---|---|---|---|
| 31 | **Medium** | DB: launch kit (0042) | The first review's finding 4 left an owner action: once Turnstile is on, drop the `"waitlist: anyone can join"` policy and the anon insert grant, so every sign-up (and the confirmation email it sends) has passed the spam check. 0042's `launch_join()` runs as its owner, inserts into `waitlist` itself and is granted to `anon`, so that step stopped closing anything: with the public key a script could still add sign-ups and send confirmation emails to any address, without Turnstile. Shown on a database with the policy dropped and the grant revoked: `launch_join()` as `anon` still added the row. (0012's caps, 3 a day per address and the hourly total, did still apply.) | Fixed in 0048: `launch_join()` refuses `anon` and signed-in callers (`not_allowed`, 42501) unless they may still insert into `waitlist` themselves (the insert grant **and** a permissive insert policy, `waitlist_public_insert_open()`). The email Worker (service role) is unaffected; nothing changes until the owner takes action 4. `docs/launch-kit.md` says so |
| 32 | Low (privacy) | DB: pilot surveys (0043) | Free text is kept apart so it is never counted or shown, except as quotes from exit surveys whose E14 answer is yes, each read with a reason in the audit log. But the table's read policy (`read own or admin`) let any admin's session `select` every row, free text included (entry surveys, and exit surveys whose author said no to quotes), in one API call with nothing logged. The console never did; a stolen admin session or a script in the console could. | Fixed in 0048: the read policy is own rows only. The admin functions run as the table's owner and work as before; subject access (`admin_export_user`, logged) still includes a person's own rows. `pilot_surveys_check.sql`'s "an admin reads every row" now asserts the opposite |
| 33 | Low | Go-live tools | `maskDbUrl()` (used by `setup:supabase` and `golive:check` to print the connection string) masked the password only up to the first `@`. A password typed with a raw `@` (the URL parser and so `setup:supabase` accept it, reading up to the last `@`) printed its tail in clear, for example `:****@ss:w0rd@db...`. | Fixed: masks up to the last `@`, so it can only hide too much. `tests/golive.test.mjs` checks three such passwords |
| 34 | Low (privacy) | App: launch kit campaign tags | Some mailing tools put the subscriber's address in `utm_content` or `utm_term`. The tag cleaning only turned `@` into `_`, so `sam_example.test` would go into the `campaign_arrived` usage statistics event (meant never to hold personal data) and the waitlist queue. | Fixed: `readArrival()` (`features/launch/campaign.js`, used by the app and `join.html`) drops a tag holding `@`, `%40` or a full-width at sign before anything is kept, sent or counted. `tests/secreview2.test.mjs`; the launch-kit suite passes. Other identifiers in tags: P160 |
| 35 | Low (hardening) | CI: Tests workflow | The changes job printed the changed file names as they are; the names come from the push or pull request, and a line like `::error::...` or `::add-mask::...` is read by the runner as a workflow command. Impact is small (the workflow runs on `pull_request`: no secrets, a read-only token, and a pull request can change the workflow anyway), but it is the one place untrusted text reached the log unguarded. | Fixed: the list is printed between `::stop-commands::<random token>` and `::<token>::`. `tests/secreview2.test.mjs` checks it, that no workflow puts `github.event.*` text (other than numbers and SHAs) straight into a `run:` line, and that none uses `pull_request_target` |
| 36 | Low (availability, cost) | AI helper Worker: spend cap | Each spend check reads 16 KV keys (8 shards, day and month), and `GET /health` is public with no limit: one cheap request became 16 KV reads. On Workers Free (100,000 KV reads a day) about 6,000 requests use up the day's reads, after which every question fails (the per-visitor limit reads KV too) until midnight UTC; on the paid plan it is a 16-fold cost multiplier. `/ask` did the same per request before the per-visitor limit. | Fixed: `readUsageCached()` keeps the last read per KV namespace in the Worker instance for 10 seconds (`CACHE_MS`), and an answer the instance gives is added to it at once; `/usage` (owner, with its token) still reads fresh. KV is up to a minute behind anyway, so the cap is no looser in practice. The README's free-plan note now counts three KV writes per answer. Test: 50 `/health` calls read KV once |

### Accepted, or for the owner to decide

| Severity | Area | Note |
|---|---|---|
| Low (availability) | Launch kit: `launch_status()` | Anyone holding a confirmed status key can call it with the public key as often as they like, and each call computes the whole queue twice (`launch_queue()`: a sort over every confirmed sign-up). Fine at pilot scale; with tens of thousands on the list, a script could load the database. Recommendation: compute the queue once per call (or keep places in a table refreshed on confirm), and add a Cloudflare or Supabase rate limit on the RPC. **Done in 0049 (commit 162df61):** the queue is worked out once per call (a window count beside the person's row), with exactly the same answers (`secreview3_check.sql` compares every key with 0042's way); and a confirmed sign-up's keys may ask 30 times a minute, counted on its `waitlist_queue` row (`status_calls`, `status_window`; no new table), then `too_many_requests` until the minute is over. Unknown and unconfirmed keys are never counted. A Cloudflare rate-limit rule is still worth adding for a large list. |
| Low (fairness) | Launch kit: referrals | A person with a catch-all domain can make addresses, join through their own link and confirm each, moving up to `referral_cap` × `referral_bonus` places (50 by default). Needs a confirmed, different address each time and is capped; the place promises no earlier access (P131, P132). Accepted. |
| Low (privacy) | Admin Pilot tab: Surveys | `admin_pilot_surveys()` returns each respondent's `started_at`/`completed_at` to the second and the `locale`. In a pilot group of a handful of people, a German or Welsh answer, or a time, can point at one person, although the console never names anyone. Recommendation: dates only, and the locale left out or shown only as counts. This is the admin Pilot tab (the pilot trends build's area), so it is reported, not changed here. **Done in 0049 (commit 162df61):** each row has `started_on` and `completed_on` (dates, UTC) and no locale; `locales` gives counts per pilot group, shown as a Languages table; the answers CSV has `completed_on` and no language column. The investor demo's sample data and the stand-in answers have the new shape. (The quotes, consented and read with a reason, keep their finish time.) |
| Info | Pilot kit feedback (0018) | `pilot_feedback` has the same "read own or admin" policy as #32 had. Feedback text is read in full in the console by design (there is no quote consent for it), so it is left as is. **Kept.** |
| Info | Retention (0045) | `run_retention()` is the only retention function the service role may run, and "never the switch" holds for the functions, but with Supabase's default grants the service role can still `update public.retention_control` directly (it bypasses row-level security). The service role is fully trusted already (it can delete any row), so this is not a new power; if the guarantee should hold in the catalogue too, revoke insert, update and delete on `retention_control` and `retention_settings` from `service_role` (no Worker writes them). **Done in 0049 (commit 162df61):** insert, update, delete and truncate revoked from `service_role` on `retention_control`, `retention_settings`, `retention_runs` and `retention_inventory`; `run_retention()` as the service role (dry and real), `retention_switch()` and the admin switch still work (`secreview3_check.sql`). |
| Info | AI helper Worker: `/health` | Public (CORS `*`) and shows whether the helper is answering or resting and the share of each cap used today and this month. Not personal data, but it tells an abuser how close the cap is. Accepted for the admin console's Service health screen; move the percentages behind `/usage` if that matters. A Cloudflare WAF rate-limit rule on `/ask` and `/health` (owner action 5 of the first review) is still the real protection. **Kept, no change** (by decision); `worker/ask/README.md` says so. |
| Low | Go-live tools: `setup:supabase` | psql runs with `PGSSLMODE=require` unless the connection string says otherwise: the connection is encrypted but the server's certificate is not checked, so on an untrusted network a machine in the middle could read the database password. Recommendation: run it on a trusted network, or add `?sslmode=verify-full&sslrootcert=<Supabase's CA certificate>` (Supabase dashboard, Database settings, SSL) to the connection string. **Done (commit 162df61):** without `sslmode` in the string it still uses `require` but prints a one-line `WARNING: TLS ...` saying how to verify; `--verify-ca <file>` sets `verify-full` with that CA (the file must be a PEM certificate); the string's own `sslrootcert` is now passed to psql too (before, only `sslmode` was, so `verify-full` from the string would not find the certificate). `docs/switch-on.md`; `tests/golive.test.mjs`. |
| Info | Go-live tools: config reading | `parseConfig()` runs `www/config.js` (or `--config FILE`) in `node:vm`, which is not a sandbox. Only point `golive:check --config` at config files from this repository. **Kept, no change** (by decision); `docs/switch-on.md`, the `--config` help line and `parseConfig()`'s comment say so. |
| Info | Rebrand: CSP hashes | `scripts/rebrand.mjs` recomputes the hash of each inline script whose wording changes and swaps it everywhere the old hash appears (pages, `_headers`), with the same extraction as `tests/security-smoke.js`, pairing scripts only when a page keeps the same number of them; file paths come from `git ls-files`, symlinks are skipped, every command is run without a shell. Correct as built. One caveat for the whole project, not the tool: browsers hash an inline script after turning CRLF into LF, Node does not, so a checkout with Windows line endings would show every hash as stale. There is no `.gitattributes`; consider `*.html text eol=lf`. Not changed (not in this round). |

## What was checked and found fine

- **Functions and grants (0041 to 0045)**: every new `SECURITY DEFINER` function pins `search_path = ''`
  (`security_check.sql` checks them all). The public key can run only `launch_join`, `launch_confirm`, `launch_status`
  and `launch_public_count` from these; `launch_queue`, the key helpers, the triggers, the `*_before_*` functions that
  0042 to 0045 wrap, and every `admin_*` function are closed to it, and the `admin_*` functions check the admin role
  (not moderators) themselves. The retention functions that delete or flip the switch are closed to the service role
  too; it keeps only `run_retention()`, which deletes nothing while the switch is off.
- **Tables**: `launch_settings`, `waitlist_queue`, `retention_control`, `retention_inventory` and `pilot_survey_responses`
  have row-level security on. Only `pilot_survey_responses` is reachable through the API, and only for signed-in
  people: insert of the answer columns (the account, pilot group and times are set by the trigger), read and delete
  of their own rows (since #32), no update. The status keys of the waitlist queue are stored only as SHA-256 hashes;
  invite codes and keys come from `random_code()` and `gen_random_bytes(32)`; an unknown key looks like an unconfirmed
  one, and a quietly dropped sign-up still answers with a code and key.
- **The waitlist's own limits through `launch_join()`**: shown to apply (the `role` setting stays `anon` inside the
  function), so the public key cannot use it to get round 0012's caps.
- **Dynamic SQL**: the retention clean-up builds its statements with `format('%s')` from `retention_targets()` and
  `retention_clears()`, which are fixed text in the migrations; nothing a caller passes reaches the statement (the
  item name is only compared). `admin_retention_status()` reads `cron.job` with a fixed statement.
- **Privacy**: survey free text never reaches the answers CSV, the weekly report or usage statistics (the three survey
  events carry the survey id and question count only); quotes only from exit surveys with E14 yes, with a reason in
  the audit log. Campaign tags are kept and sent only with usage statistics consent or the unticked box; an invite
  code is never sent in an event. Download my data has `pilot_surveys` and `waitlist_queue`; deleting the account or
  the waitlist row deletes both. The retention inventory test fails when a table is missing from it.
- **Untrusted text on screens**: the admin Launch, Surveys and Retention tabs and the pilot report put every value
  through `esc()` or the `html` builder; campaign tags are cleaned to `[a-z0-9_.:-]`; the survey form, the lesson
  clip transcript (the WebVTT text, escaped line by line), the status banner and the status page (text only, from
  `config.js`) and `join.html`'s launch additions (built with `textContent`) insert nothing as markup. No new
  `javascript:` links, inline handlers or redirects to an address from the URL.
- **CSV exports**: the survey answers and quotes CSVs go through `csvCell()`, which prefixes a cell starting with
  `= + - @`, a tab or a carriage return with `'` (spreadsheet formulas), like every other console export.
- **CSP**: `tests/security.js` and `tests/security-smoke.js` pass: every page keeps its policy, `join.html`'s new
  inline-script hash matches, `status.html` has a strict policy (`script-src 'self'`, `connect-src 'self'`,
  `form-action 'none'`).
- **Email Worker `/forms/waitlist`**: the launch path runs after the same Origin check, body size limit and Turnstile
  check as before; tags are cleaned and kept only with a consent; logs carry outcomes and flags, never an address.
- **AI helper Worker `/usage`**: 404 until `USAGE_TOKEN` is set, constant-time comparison of the bearer token, no
  CORS header, counts only.
- **Go-live tools**: every outside command is run with an argument list (`spawnSync`, no shell); secrets are refused
  for `www/config.js` and `wrangler.toml` (`secretKind()`), are typed into `wrangler secret put` directly (never
  through the script), the database password goes to psql in `PGPASSWORD` and the hidden prompt; values written to
  config files are JSON-quoted (no injection into the file); git work happens on a new `switch-on/...` branch, never on
  `main`, and nothing is pushed. `--run-checks` refuses a Supabase host.
- **Rebrand tool**: input is validated (name characters, slug, domain, reverse-DNS app id without Java keywords), the
  working copy must be clean and off `main`, a failed run is rolled back, nothing is pushed.
- **CI**: `tests.yml` and `cloudflare-pages.yml` default to `contents: read`; no workflow uses `pull_request_target`;
  outside text reaches `run:` lines through `env:` (only pull request numbers and SHAs are written in directly); `checkout` keeps `persist-credentials: false`; the Cloudflare
  secrets are in the deploy step's environment only; `ci-paths.mjs` writes only `name=true|false` lines to
  `$GITHUB_OUTPUT`; `ci-test.sh` retries only on known infrastructure messages and never after an assertion failed;
  its annotations escape `%` and are one line each.
- **Lesson clips, sound engine, Me sections**: clips, captions, posters and sounds come from the site's own files and
  manifests; nothing from the URL is put into a selector or a request.

## Owner actions

1. Run `supabase/migrations/0048_secreview2.sql` after 0045 (it does not need 0046 or 0047).
2. Then take the first review's owner action 4 when Turnstile is set up: with 0048 it now closes `launch_join()` too.
3. Decide the recommendations above (the `launch_status` cost, survey timestamps, the service role's table grants on
   retention, `/health`'s percentages), and add the WAF rate-limit rules for the Workers if not done. **Acted on:** run
   `supabase/migrations/0049_secreview3.sql` after 0048 (the `launch_status` cost and limit, survey dates and
   languages, the retention grants); `/health` and `node:vm` are kept as they are. The WAF rules are still yours to add.
   For `setup:supabase`, download Supabase's CA certificate and use `--verify-ca <file>`.
4. Legal item P160 (`docs/legal-review-list.md`): how campaign-tag consent is evidenced.

## Follow-up: the open points acted on (branch `feat/secreview3`)

Migration `0049_secreview3.sql` with `supabase/tests/secreview3_check.sql` (appended to `supabase/tests/run.sh`); the
admin Surveys section (`www/js/admin/pilot-surveys.js`), `tests/pilot-surveys.js`, `tests/lib/standin-answers.js`
and `scripts/demo/sample-data.js` for the new survey shape; `scripts/setup-supabase.mjs` and `tests/golive.test.mjs` for
TLS. Each line in the table above says done or kept. Tests run: `supabase/tests/run.sh` (every check); `node --test`
over `tests/*.test.js`, `tests/*.test.mjs` and `tests/sim/*.test.mjs`; the browser suites `pilot-surveys`, `admin`,
`retention`, `launch-kit`, `demo`, `structure` and `smoke`.

## Tests run for this review

`supabase/tests/run.sh` (all checks, with the new `secreview2_check.sql`); `node --test tests/golive.test.mjs
tests/secreview2.test.mjs tests/ci-paths.test.mjs tests/ci-tools.test.mjs`; the AI helper Worker's `npx tsc --noEmit`
and `npx vitest run`; the browser suites `structure`, `smoke`, `security`, `security-smoke` and `launch-kit`.
