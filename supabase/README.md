# Supabase: accounts, progress sync, households, certificates and meet-ups

Pawprentice works fully without this. Until a Supabase address and key are put in `www/config.js`, the app
never contacts Supabase and stores progress on the device only, exactly as before.

This folder holds the database set-up. The browser side is `www/js/cloud.js`, which uses the copy of the
Supabase library in `www/vendor/supabase.js`.

## What gets stored

| Table | What is in it | Who can see it |
|---|---|---|
| `profiles` | First name, where you live, when you plan to get a dog, "I am 18 or over" | Only that person |
| `consents` | Every consent given or withdrawn, with the exact wording and time. Rows are never changed or deleted by the app | Only that person |
| `progress` | One saved copy of the app's progress | Only that person |
| `households`, `household_members` | Shared puppy trials and who is in them | Members of that household |
| `household_invites` | Single-use invite codes, valid for 7 days | The household owner |
| `certificates` | One row per pass certificate | Only that person. Anyone with a code can check it, but sees only the first initial, nation, date and whether it is valid |
| `waitlist` | Sign-ups from the public waitlist form | Nobody through the app. Read it in the Supabase dashboard |
| `meetups` (0002) | Puppy prep circles: title, kind, date and time, a named public place, an area (postcode district or town), 2 to 12 people, cancelled or not, and an admin `hidden` flag | Signed-in adults, only through `list_meetups()` for the area they ask for. The organiser can read and edit their own rows |
| `meetup_attendees` (0002) | Who is going, with their first name only | Fellow attendees see first names only, through `list_meetups()`. Each person can read their own rows |
| `reports` (0002) | Reports about a meet-up or a person: reason, optional note, status | Nobody through the app. The moderator reads them in the dashboard |
| `blocks` (0002) | People someone has blocked | Only the person who blocked |
| `entitlements` (0003) | Passes: which pass (Learner or Household), where it was bought (Stripe, App Store, Google Play, partner, admin), the payment or store reference, market, price-test variant, granted and revoked dates. No card details | Only that person can read their own rows. **Nobody can write from the app**: only the payments Worker, with the service role key |
| `payment_events` (0003) | Ids of Stripe and RevenueCat webhook events already handled, so a repeat changes nothing | Nobody through the app |
| `partner_plans` (0004) | The partner plans: price, staff seats, invites a year | Anyone (it is the price list) |
| `partner_orgs` (0004) | Partner organisations: name, type, area, website, registration number, verification (pending, verified, rejected), plan, branding | Its own staff. Verification and plan are changed only in the dashboard |
| `partner_members`, `partner_staff_invites` (0004) | Staff (owner or staff, first name) and single-use colleague links | Staff of that organisation; links only its owners |
| `partner_invites` (0004) | Invites for people about to adopt or buy: a first name or reference, and an email only if the person agreed | Staff of that organisation. Who accepted is never shown to them |
| `cohort_memberships` (0004) | People who joined an organisation's group, and the progress they chose to share (stops done, test parts, certificate code) | The person. Staff see the progress only while it is shared, through `partner_dashboard()` |
| `partner_consents` (0004) | Every "share my progress" choice and withdrawal, with the exact wording, version and time. Never changed | Only that person |
| `partner_audit` (0004) | What happened in an organisation (invites, downloads, colleague changes) | Its owners see staff actions; consent changes only in the dashboard |
| `admin_users` (0005) | Who may use the admin console, and as what (`moderator` or `admin`) | Nobody through the app. Added and removed only with SQL in the dashboard (see "Admins" below) |
| `admin_audit` (0005) | Every admin action: who (id, email, role), what, on what, why, when, and details. Append-only: a trigger refuses any change or delete | Admins, through the console's audit log |
| `concern_reports` (0005) | The "Report a concern" form on `support.html`: category, what it is about, details, an optional reply email, a reference | Moderators and admins, through the console |
| `moderation_notes`, `moderation_actions` (0005) | Notes and escalation records on reports and concerns; every moderation action | Moderators and admins |
| `community_sanctions` (0005) | Warnings, suspensions (with an end date) and bans from meet-ups, with the reason. A ban also keeps a sha256 hash of the email, so it still applies if the person signs up again | The person sees their own; moderators and admins see all (never the hash) |
| `word_filter_terms`, `filter_reviews` (0005) | The word filter (block, review and allow terms, from `supabase/word-filter.json`), and meet-ups that hit a review term | Moderators and admins |
| `admin_stats_*` views (0005) | Counts only (sign-ups per week, starts, completions, certificates, passes by product and channel, partner organisations by status, open reports): no names, emails or ids | Nobody directly; read through `admin_dashboard()` by moderators and admins |

| `email_preferences` (0006) | Email choices per address (reminders, marketing, "never email me"), keyed by a hash of the address, with the wording and time of a marketing opt-in | The person, through the email Worker's signed links or `/me/prefs`. Nobody writes from the app |
| `email_suppression` (0006) | Hashed addresses that must not be emailed: bounces, complaints, "never email me" | Nobody through the app. Only the email Worker |
| `scheduled_sends` (0006) | The email outbox: which email, to whom, when, sent or skipped. One row per email (a unique key stops repeats) | Nobody through the app. `queue_email()` lets a signed-in person queue a few named emails about themselves |
| `email_events` (0006) | Delivered, bounced, complained and similar events from the provider, address hashed | Nobody through the app |
| `partners_insurers` (0007) | Insurers we have a signed referral agreement with. Ships empty | Nobody through the app (the public list is `www/data/insurers.json`) |
| `insurer_consents` (0007) | Every "share my details with this insurer" consent and withdrawal, with the exact wording, version, fields and time. Never changed | The person who gave it |
| `insurer_leads` (0007) | The details shared with an insurer (first name, email, puppy age, breed, postcode district), cleared after the retention period | Nobody through the app. Only the insurer Worker |
| `insurer_referrals` (0007) | One row per lead sent, for fee reconciliation: insurer, status, when sent, withdrawal notice | Nobody through the app. Read it in the dashboard or the Worker's admin CSV |
| `test_answer_key` (0017) | The theory questions' answer key: question id, topic, nation, right option, number of options (no wording). Loaded from the app's question files by `supabase/answer-key.sql` | Nobody through the app. Only the marking functions |
| `test_attempts` (0017) | Theory attempts marked on the server: the questions drawn, when it closes, the answers, the score per topic and pass or fail | Nobody directly. Through `start_test_attempt()` and `submit_test_attempt()`, each person only their own |
| `marking_settings` (0017) | One row: `require_server_marking` (off until you switch it on, section 13) | Nobody through the app. Changed with SQL |
| `pilot_cohorts`, `pilot_codes` (0018) | Pilot groups and their invite codes (uses, limit, last day, cancelled) | Nobody through the app. Admins through the console's Pilot tab (section 14) |
| `pilot_members` (0018) | Which pilot group an account is in (one at most) | Each person reads only their own row; joining and leaving through `pilot_join()` and `pilot_leave()` |
| `pilot_code_tries` (0018) | Wrong codes typed (account and time, not the code), for the rate limit; kept 2 days | Nobody |
| `pilot_feedback` (0018) | "Send feedback": text, rating, screen and device details, optional picture, the sender's group. 12 months, pictures 90 days | The sender (read and delete) and admins (read). Sent only through `pilot_send_feedback()` |
| `account_deletions` (0021) | One row per deleted account: the account's random id, when, and whether by the person or an admin. No name or email. Lets you delete an account again after restoring a backup | Nobody through the app |
| `retention_settings`, `retention_runs` (0021) | The period for each clean-up (empty = off, the default) and what each daily run deleted (counts only) | Nobody through the app. Changed with SQL (section 15) |
| `companion_pets`, `companion_entries` (0023) | "Puppy's here" companion (`docs/companion.md`): one record per animal (species, name, date of birth or estimated age, arrival date, owner, the household it is shared with) and its entries (toilet, sleep, meals, weight, checklist ticks, dates the owner entered, notes) | The owner, and household members when shared. Written only through `companion_save_pet()`, `companion_push()` and `companion_delete_pet()` (section 16) |
| `ai_answer_reports` (0009) | "Report this answer" under an AI helper answer: reason, optional note, the question and answer, the answer id, a reference, and who reported it if signed in | Nobody directly. Written through `report_ai_answer()`; moderators and admins read and close them in the console |

Every table has row-level security switched on, so the public key in `config.js` can only do what the
policies in `migrations/0001_init.sql`, `migrations/0002_community.sql`, `migrations/0003_entitlements.sql`,
`migrations/0004_partners.sql`, `migrations/0005_admin.sql`, `migrations/0006_email.sql`,
`migrations/0007_insurer.sql` and `migrations/0009_store.sql` allow.

## 1. Create the project (London)

1. Sign in at https://supabase.com/dashboard and choose **New project**.
2. Name it, for example `pawprentice`.
3. Set a strong **database password** and keep it in a password manager. It is not needed in the app.
4. **Region: West EU (London)**, `eu-west-2`. Region cannot be changed later.
5. Choose **Create new project** and wait a minute or two.

## 2. Run the migration

Pick one way.

**Option A: SQL editor (no tools needed)**

1. In the dashboard open **SQL Editor → New query**.
2. Paste the whole of `supabase/migrations/0001_init.sql` and choose **Run**.
3. It should finish with "Success. No rows returned". Run it only once: a second run stops with
   "relation already exists", which is harmless.
4. When you are ready for meet-ups (see "Before you switch meet-ups on" below), do the same with
   `supabase/migrations/0002_community.sql`. It must run after 0001.
5. When you are ready for the partner portal (the `partnerPortal` flag), run
   `supabase/migrations/0004_partners.sql`. It must run after 0001 and 0002; it does not need 0003 (payments).
6. For the admin console (`www/admin/`), the support page's form and the word filter, run
   `supabase/migrations/0005_admin.sql` (after 0001 to 0004), then `supabase/word-filter.sql` (the filter's
   terms). Run `word-filter.sql` again whenever `supabase/word-filter.json` changes (see "The word filter" below).
   Then add the first admin (see "Admins" below).

**Option B: Supabase command-line tool (for a developer)**

```
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

The project ref is the part of the project URL before `.supabase.co`.

After either option, **Table Editor** lists the eight tables, each marked with RLS on. **Database → Functions**
lists `accept_invite`, `create_household`, `delete_my_account`, `issue_certificate` and `verify_certificate`.
After 0002 there are twelve tables, and the functions include `list_meetups`, `create_meetup`, `join_meetup`,
`leave_meetup`, `cancel_meetup`, `report_meetup`, `report_user`, `block_user` and `purge_old_meetups`.
0004 adds eight tables (seven `partner_*` tables and `cohort_memberships`), and functions such as `create_partner_org`,
`create_partner_invite`, `partner_dashboard`, `partner_counts`, `accept_partner_invite`, `set_partner_sharing`
and `purge_old_partner_invites`.

## 3. Turn on email magic-link sign-in

1. **Authentication → Sign In / Providers → Email**: make sure **Email** is enabled. Leave
   "Confirm email" on. Passwords are not used: the app only sends magic links.
2. **Authentication → URL Configuration**:
   - **Site URL**: the live address, for example `https://rossfarrow83.github.io/My-pup/`
     (later your Cloudflare Pages or own domain).
   - **Redirect URLs**: add every address the app runs from, with `**` on the end, for example
     - `https://rossfarrow83.github.io/My-pup/**`
     - `https://<your-project>.pages.dev/**` and any custom domain
     - `http://localhost:5173/**` for local testing
     The link in the email takes people back to the page they asked from. If that address is not on this
     list, Supabase sends them to the Site URL instead.
3. **Authentication → Emails → Magic Link** (email template): the default template is fine for the
   website. For the iPhone app, add the six-digit code as well, because a link in an email opens Safari,
   not the app. For example, add the line `Or type this code in the app: {{ .Token }}`. The app can then
   sign in with `TRCloud.verifyCode(email, code)`.
4. **Before launch, set up your own email sender** under **Authentication → Emails → SMTP Settings**
   (for example Postmark, Resend or Amazon SES in an EU region). Supabase's built-in sender is for
   testing only and sends just a few emails an hour.
5. Optional: **Authentication → Rate Limits** to adjust how often one address can ask for a link.

Sign-in uses the PKCE flow: the link must be opened in the same browser the person asked for it from.
If they open it somewhere else, the app shows a friendly message asking them to request a new link
there, or to type the code.

## 4. Put the address and key into the app

1. In the dashboard open **Project Settings → API** (or **Connect**).
2. Copy the **Project URL** (looks like `https://abcdefgh.supabase.co`) and the **anon public** key
   (also called the publishable key).
3. Paste them into `www/config.js`:

```js
supabaseUrl: "https://abcdefgh.supabase.co",
supabaseAnonKey: "eyJhbGciOi...",
```

The anon key is meant to be public. **Never** put the `service_role` (secret) key in `config.js` or
anywhere in `www/`: it bypasses all the security rules.

## 5. Check it works

- In the browser console on the live site: `await TRCloud.verifyCertificate("TEST")` should return
  `{ ok: true, valid: false, ... }`.
- Sign in with your own email, make some progress, then open **Table Editor → progress**: your row
  appears within a few seconds.
- `delete_my_account()` deletes the person's row in `auth.users`. This works on Supabase today because
  the function runs as the `postgres` role. If Supabase ever blocks that, the developer should move
  account deletion to an Edge Function that uses the admin API.

## 6. Later: delete inactive accounts

The privacy notice says this is "Not set yet": no deletion of accounts nobody uses is built. The commented-out
pg_cron job at the end of `0001_init.sql` (`trialrun-retention-24-months`) is an old sketch: **do not paste it**.
Every clean-up now runs through one nightly job, `trialrun-retention`, set up by `0045_retention_schedule.sql`
(section 15 and `docs/retention.md`). If deleting unused accounts is decided (decision D10, legal-review list
P151), add it there as a retention item in a new migration, with an email warning first, and test it on a copy.

## 7. Old meet-ups after 90 days

`0002_community.sql` ends with a commented-out nightly job for `purge_old_meetups()`. Do not paste it: old meet-ups
are the retention item `meetups_past` (90 days after they ended, not while a report is open), run by the nightly
`trialrun-retention` job from 0045 once deleting is switched on (`docs/retention.md`). How long to keep reports is
still to be agreed with whoever does safeguarding (items `moderation_reports`, empty until then).

## 8. Payments: passes (0003)

Run `supabase/migrations/0003_entitlements.sql` in the SQL editor, after 0001 and 0002, when you set up
payments (see `docs/payments.md` and `worker/payments/README.md`). It adds `entitlements` and
`payment_events`, and `household_pass_for_me()`, which says whether someone is covered by a Household pass (since `0052_subscriptions.sql`: the monthly plan's second-person seat, covering one more person)
held by them or by a member of their household (the holder and the first 3 others to join).

The browser can only **read its own** passes. Inserts, updates and deletes are refused for everyone except the
`service_role`, which only the payments Worker holds, as a Cloudflare secret. Never put the service role key in
`www/config.js` or anywhere in the app.

## 9. Unused partner invites

`0004_partners.sql` ends with a commented-out nightly job for `purge_old_partner_invites()`. Do not paste it: unused
invites are the retention item `partner_invites_unused` (12 months after they expired or were cancelled), run by the
nightly `trialrun-retention` job from 0045 once deleting is switched on (`docs/retention.md`). Invites someone
accepted stay while the organisation and the person's group membership exist.

## 10. Admins and the admin console (0005)

The admin and moderation console is `www/admin/` on the same site (for example
`https://<your-site>/admin/`). It is never linked from the app, never cached for offline use and marked
`noindex`. People sign in with the same magic link as the app, so add the console's address
(`https://<your-site>/admin/`), and `https://<your-site>/delete-account.html`, to **Authentication → URL
Configuration → Redirect URLs**.

Only people in `admin_users` get anything: everyone else sees "This account is not an admin", and every
`admin_*` function checks the role itself, so the page cannot be tricked into showing data. There are two
roles:

- **moderator**: the dashboard (counts only), the report queue, concerns from the support page, the word
  filter and the escalation guide. Can hide meet-ups, warn, suspend, ban, lift, dismiss and add notes.
- **admin**: all of that, plus partner verification and plans, finding a person by email, revoking
  certificates, granting and revoking passes, data exports (subject access), deleting accounts, the waitlist
  and the audit log.

**Adding an admin** (only ever with SQL; the app and the console cannot add one). The person first signs in
once (in the app or on `/admin/`) so their account exists. Then, in **SQL Editor**:

```sql
insert into public.admin_users (user_id, role, note)
select id, 'admin', 'Founder, added by <your name> on <date>' from auth.users where email = 'name@example.com';
```

Use `'moderator'` for a moderator. To change a role: `update public.admin_users set role = 'moderator' where
user_id = (select id from auth.users where email = 'name@example.com');`. To remove someone:
`delete from public.admin_users where user_id = (select id from auth.users where email = 'name@example.com');`.
Keep the list short, use work email addresses, and review it every quarter. Changes made in the SQL editor are
not in `admin_audit` (only console actions are), so record them in your own log.

**Every console action is audited**: `admin_audit` holds who did it (id, email and role at the time), what,
on what, the reason they typed (required, at least 3 characters) and when. Nobody can change or delete these
rows, not even an admin (a trigger refuses it; only the database owner could drop the trigger). Destructive
actions also need a typed confirmation in the console and in the function: `BAN` for a ban, `REVOKE` for a
pass, the certificate code to revoke a certificate, and the person's email to delete an account. Admins and
moderators cannot be deleted from the console (remove their role first).

**Deleting an account**: the console's "Delete account", the app's "Delete my account" and
`www/delete-account.html` all use the same path, `delete_user_data()`. Entitlement rows stay without the
account (sales records), reports about the person stay without the link, and a ban keeps only the email hash.

**The word filter**: `supabase/word-filter.json` lists `block` terms (meet-up titles, places and areas with
these are refused with `objectionable`, and first names with `name_not_allowed`), `review` terms (the meet-up
is listed but goes in the console's review queue) and `allow` terms (words that contain a blocked word but are
fine, such as "rapeseed"). A `*` at the end matches the start of a word. Letters are lower-cased, common number
and symbol swaps are undone (`5h1t`) and stretched letters shortened (`fuuuck`). It extends the contact-detail
checks from 0002 (phone numbers, emails, links), which still run first. To change the list, edit the JSON, run
`node scripts/word-filter.mjs` (CI checks the SQL is up to date with `--check`), and run
`supabase/word-filter.sql` in the SQL editor. A moderator can try text in the console's "Try the filter" box.

**Rate limits on "Report a concern"** (`submit_concern`, callable without signing in): 5 a day per signed-in
person, 3 an hour per reply email, and 60 an hour from everyone not signed in together. Cloudflare Turnstile
can be added in front: set `concernUrl` in `www/config.js` to the email Worker's `/forms/concern`, which checks the
Turnstile token and then calls `submit_concern`, and set `turnstileSiteKey` (`docs/store-review.md`, item 8).

## 11. Emails (0006) and the insurer hand-off (0007)

Both are **off** and need nothing until you switch them on.

- `0006_email.sql` (after 0001 to 0005) adds the four email tables, `confirmed_at` and a confirmation token to
  `waitlist` (double opt-in), `queue_email()`, `confirm_waitlist()` and the outbox functions the email Worker
  uses. A welcome email is only queued for accounts made in the last 2 days, so switching emails on does not
  greet everyone who signed up earlier. Set-up: `docs/emails.md` and `worker/email/README.md`.
- `0007_insurer.sql` (after 0006) adds the insurer tables. Only the insurer Worker, with the service role key,
  writes leads and referrals. **Do not run it until the legal review in `docs/insurer-handoff.md` is done.**

Each ends with an optional nightly clean-up job, commented out like the others. For subject access requests,
`email_export_for(user_id)` and `insurer_export_for(user_id)` return what these tables hold about an account; they
are closed to the app, and the admin console's `admin_export_user()` does not include them yet (one line each to
add when emails or the insurer hand-off are switched on).

## 12. Store readiness (0009) and moderator alerts (0010)

Both are safe to run before the flags are on (`docs/store-review.md`).

- `0009_store.sql` (after 0008) adds `ai_answer_reports` with `report_ai_answer()` (callable without signing in,
  rate limited), `admin_ai_reports()` and `admin_ai_report_action()` for the console, the `ai_helper` consent kind,
  and `review_demo_reset()`, which only the service role (the email Worker) can call, for the App Review demo
  account.
- `0010_moderator_alerts.sql` (after 0006 and 0009) queues a `moderator_alert` email in the outbox for each new
  meet-up, person, concern or AI answer report, folded together while one is waiting and at most 20 an hour. The
  address is the email Worker's `MODERATOR_EMAIL`; nothing is sent while that is empty.

Checks: `supabase/tests/store_check.sql`. `admin_export_user()` does not include `ai_answer_reports` yet.
## 12. Live households (0011)

**Off** and needs nothing until the `liveHouseholds` flag is on. `0011_live_households.sql` (after 0001) adds the
shared live trial (`live_trials`, `live_moments`, the append-only `live_actions` log, `live_swaps`), reminder devices
and choices (`push_subscriptions`, `push_prefs`) and `live_pings`. Members read their household's rows; each person
reads only their own devices and choices; nobody writes directly (every change goes through `live_act()` and the
other functions). After running it, enable Realtime and run `select public.live_enable_realtime();`. Retention:
`purge_old_live_data()`, run daily by the push Worker (the commented pg_cron line is superseded: the same periods are
items of the nightly `trialrun-retention` job from 0045, `docs/retention.md`). Subject access:
`live_export_for(user_id)`. Set-up: `docs/live-households.md` and `worker/push/README.md`.

## 13. Server-side marking of the theory questions (0017)

**Off** until the `serverMarking` flag is on (it also needs accounts). Until then the app marks the test on the phone, as
before, and certificates are issued as before.

Without it, anyone signed in could give themselves a certificate by editing the app's saved progress, because
`issue_certificate()` trusted the phone (`docs/security-review.md`). With it, the server draws the 20 theory questions
(`start_test_attempt`), marks the answers (`submit_test_attempt`) with the app's rules (at least 17 of 20, and at least 3 of
5 in each of the 4 topics), and keeps the result. An attempt is open for 60 minutes, one at a time per person, at most 5
new ones an hour and 20 a day; answers to questions that were not drawn are refused. A certificate issued after a passing
attempt is linked to it, with the server's score, and `verify_certificate()` (and `verify.html`) say it was marked online.

To switch it on:

1. Run `supabase/migrations/0017_server_marking.sql` (after 0001 to 0016), then `supabase/answer-key.sql` (the answer
   key). Run `answer-key.sql` again whenever the questions change: it is generated by `node scripts/answer-key.mjs` from
   `www/content/en/question-bank.json` and `cat-question-bank.json`, and CI fails if it is out of date, if the German or
   Welsh banks mark differently from the English, or if the pass rules differ from `features/test/theory.js`. Ship the
   app and the key together: the app falls back to practice if the server draws a question it does not have.
2. Set `serverMarking: true` under `flags` in `www/config.js` and release the app.
3. Once that version is what people use (store builds included), make the server insist on it:

```sql
update public.marking_settings set require_server_marking = true, updated_at = now();
```

   From then on `issue_certificate()` refuses anyone without a passing server-marked attempt (`server_marking_required`),
   whatever the app says. Certificates already issued stay valid; the check page shows them as marked on the phone. To
   undo, set it back to `false`.

Still trusted: the other two test parts (spot the hazards, reading your dog) and the puppy trial run on the phone and are
only reported; the certificate's `parts` records them as the app sent them. The question bank is public in the app by
design (people practise with it), so server marking stops forged passes, not someone looking answers up.

Retention: `purge_old_test_attempts()` deletes attempts older than 24 months, except those a certificate was issued on
(the commented pg_cron line at the end of the migration is superseded: it is the item `test_attempts` of the nightly
`trialrun-retention` job from 0045, `docs/retention.md`). Subject access: `marking_export_for(user_id)`, closed to the app;
`admin_export_user()` does not include it yet (one line to add). Deleting an account deletes its attempts.

## 14. The pilot kit (0018)

**Off** until the `pilot` flag is on. Run `supabase/migrations/0018_pilot.sql` (after 0014; it does not need 0017), then
set `pilot: true` in `www/config.js`. Admins make invite codes, see the weekly report and read feedback in the admin
console's Pilot tab; everything else (what people see, what is kept and for how long) is in `docs/pilot.md`. The
purge (`pilot_purge()`) runs whenever someone sends feedback; nightly, the same periods are items of the
`trialrun-retention` job from 0045 (`docs/retention.md`), so leave the commented `cron.schedule` line alone. The admin data export (`admin_export_user`) includes the pilot.

## 15. Privacy: download my data, delete my data, retention clean-ups (0021)

Run `supabase/migrations/0021_privacy.sql` after 0020. Nothing changes for people until the app version with "Download
my data" ships, and **nothing is deleted on a schedule until you set a period** (below).

**Download my data.** `export_my_data()` (signed in) returns everything the database holds about the caller as one JSON
object (`trial-run-my-data-v1`); the app saves it with what the device keeps (Me, Your account, "Download my data").
`admin_export_user()` (subject access requests in the console) now returns the same sections, plus reports other people
made about the person. Sections, and the tables behind them:

| Section | Tables |
|---|---|
| `account`, `profile`, `consents`, `progress` | `auth.users` (email, created, last sign-in), `profiles`, `consents`, `progress` |
| `households`, `household_invites_created` | `households`, `household_members` (members as a count), `household_invites` (no codes) |
| `certificates`, `test_attempts` | `certificates`, `test_attempts` |
| `waitlist`, `emails` | `waitlist` (by email), `email_preferences`, `scheduled_sends`, `email_events`, `email_suppression` (by hash) |
| `meetups_organised`, `meetups_joined`, `reports_made`, `blocks_made` (count), `concerns_submitted`, `sanctions` | `meetups`, `meetup_attendees`, `reports`, `blocks`, `concern_reports`, `community_sanctions`, `moderation_actions` |
| `ai_answer_reports`, `entitlements` | `ai_answer_reports`, `entitlements` |
| `partner_staff`, `partner_colleague_links_created` (count), `partner_groups`, `partner_consents`, `partner_invites_received` | `partner_orgs`, `partner_members`, `partner_staff_invites`, `cohort_memberships`, `partner_consents`, `partner_invites` |
| `insurance` | `insurer_consents`, `insurer_leads` (`insurer_referrals` holds no personal data) |
| `live_households` | `live_actions` (every start, moment, cover and swap they made in a shared trial: what `live_trials.started_by` and `live_moments.done_by` also record), `live_swaps`, `live_pings` (count), `push_subscriptions` (not the addresses), `push_prefs` |
| `pilot` | `pilot_members` (with the group), `pilot_feedback`, `pilot_code_tries` (count) |
| `backers` | `backers`, `backer_votes`, `backer_attempts` |
| `staff` | `admin_users` |

Left out of the person's own download, to protect others: reports about them, other people's blocks, partner
invitations and the organisation activity log written by staff, and invitation emails sent to other people.
`supabase/tests/privacy_check.sql` fails if a new column pointing at `auth.users` is not in one of these sections or
the withheld list.

**Delete my data.** `delete_user_data()` (used by `delete_my_account()` and the console) now also clears the email
typed on support-page concerns and on partner invitations sent to the person, and adds a row to `account_deletions`.
Households the person set up: if others remain, ownership passes to the member who joined first and, if the
household's name contains the person's first or display name, it is renamed "Our household"; with nobody else, the
household and everything shared in it is deleted. Kept without the account: AI answer report and concern text,
their actions in a shared live trial (shown as "Someone"), sales and reward records, sanctions, the audit log.

**Retention clean-ups (decision D10: periods not set yet).** Since 0045 (`docs/retention.md`, the full list of items,
periods and tables): `run_retention(null)` (service role, or the pg_cron job) deletes, for each item in
`retention_settings` with a period, the rows older than that period, **only once the switch
`retention_control.retention_enabled` is on**; while it is off (the default) it is a dry run that only counts, and
`run_retention(false)` is refused. Items with no period are skipped and reported as `"off"`. The counts are under
`items` in its answer. 0021's items start with no period:

| Item | Deletes |
|---|---|
| `waitlist_unconfirmed` | Waitlist sign-ups never confirmed, counted from sign-up (at least 8 days; switch on only once confirmation emails are sent) |
| `household_invites`, `partner_staff_invites` | Codes and links, counted from when they were used or ran out |
| `pilot_codes` | Pilot invite codes, counted from when they were cancelled or ran out (members keep their group) |
| `pilot_feedback` | Pilot feedback, counted from when it was sent (0018 already deletes it at 12 months) |
| `ai_answer_reports` | Closed AI answer reports, counted from closing |
| `consent_history` | Consent answers replaced by a later answer of the same kind, counted from the later answer |
| `account_deletions` | Deleted-account notes (keep at least as long as your backups) |
| `moderation_reports`, `moderation_reports_escalated` | Closed reports and concerns (with their notes), counted from closing; escalated ones have their own period |

Hand-over links are never stored; the AI question log is in Cloudflare's logs, not the database; usage statistics
consent is kept on the device (`analytics_events` already has its 13-month purge).

To switch one on, preview it first, then set the period and a note of the decision:

```sql
select public.retention_preview('household_invites', interval '90 days');   -- how many rows would go now
update public.retention_settings set period = interval '90 days', note = 'D10, agreed <date>' where item = 'household_invites';
select public.run_retention(true);    -- dry run: counts per item, deletes nothing
select public.retention_switch(true, 'D10 agreed on <date> by <who>');   -- then deleting starts at the next nightly run
```

Set `period = null` to switch an item off again; `select public.retention_switch(false, '<why>');` stops all deleting
by the nightly job. 0045 schedules `run_retention(null)` daily at 03:23 UTC (job `trialrun-retention`) with pg_cron
if the extension is installed (Database, Extensions; after enabling it later, run `select public.retention_schedule();`);
without it, call it from a Worker's daily job with the service role (`POST /rest/v1/rpc/run_retention` with
`{"p_dry_run": null}`). Each run is logged in `retention_runs` (kept 2 years). The admin console's Retention tab shows
the switch, the last run and the dry-run counts, and turns it on (ENABLE and a reason) or off.
`supabase/tests/retention_check.sql` checks each item deletes exactly the rows due, and nothing while off;
`retention_schedule_check.sql` checks the switch, the schedule, the inventory and who may call what.

## 16. The "Puppy's here" companion (0023)

Run `supabase/migrations/0023_companion.sql` after 0022. It adds `companion_pets` and `companion_entries` and the
functions the app calls (`companion_save_pet`, `companion_push`, `companion_pull`, `companion_delete_pet`), and wraps
`user_data_export` and `delete_user_data` (0021) so Download my data has a `companion` section and deleting an account
deletes the person's records, passing a record shared with a household to the member who joined first. Nothing shows
in the app until the `companion` flag is on (`docs/companion.md`, which also lists what the vet must review first).
Checks: `supabase/tests/companion_check.sql` and `privacy_check.sql` (both in `supabase/tests/run.sh`).

## 17. Native notifications (0027)

Run `supabase/migrations/0027_native_push.sql` after 0011 (and after 0026, if you have it). It adds
`push_prefs.categories` (which kinds of remote reminder a person allows: `moments`, `nights`, `handovers`; the
default keeps 0011's behaviour), `push_set_categories()` for the app, and returns the categories from
`live_push_due()` so the push Worker leaves out the kinds someone turned off. No new table: the apps' device tokens
are rows in `push_subscriptions` (platform `apns` or `fcm`), which go when the account is deleted. Nothing changes in
the app until the `nativePush` flag is on (`docs/notifications.md`).
Checks: `supabase/tests/native_push_check.sql` (in `supabase/tests/run.sh`).

## Testing the rules on your own computer

`supabase/tests/run.sh` loads a small stand-in for Supabase's `auth` schema and roles
(`supabase/tests/supabase-shim.sql`), then every migration in order, then the checks. `partners_check.sql` has 107 checks of the partner portal: staff see only their own
organisation and only shared progress, people see and withdraw their own consents, admin-only verification
and plans, branding limits, rate and plan limits, small-number totals, and account deletion.
`rls_check.sql` has 70 checks
of the 18+ gate, text rules, area filtering, names only after joining, organiser-only changes, the hidden
flag, rate limits, reports, blocks, leaving, cancelling, the 90-day purge and account deletion. It needs
PostgreSQL 15 or later and a superuser, and it creates and drops a database called `trialrun_rls_test`
(or `TEST_DB` if set):

```
PGHOST=localhost PGPORT=5432 PGUSER=postgres bash supabase/tests/run.sh
```

It runs `rls_check.sql` and `entitlements_check.sql` on one database (the second reuses the first's helpers),
ending with "All community RLS checks passed." and "All entitlement RLS checks passed." (21 checks: people
read only their own passes, cannot write any, one pass per payment, the Household pass covers at most 4, then 2 from 0052), then
`partners_check.sql` on a fresh database, ending with "All partner RLS checks passed.", then `admin_check.sql`
on another fresh database, ending with "All admin RLS checks passed." (128 checks: only listed admins get
anything, moderators cannot use admin-only functions, every action needs a reason and is audited, the audit log
cannot be changed, typed confirmations, suspensions and bans enforced in listing, creating, joining and
editing meet-ups, a ban surviving a new sign-up, the word filter (blocking, review queue, allow list, tricks),
concern reports and their rate limits, partner verification and plans with seats, certificate and pass
revocation, the subject access export, account deletion through the shared path, the waitlist, and views
that hold counts only). Never point it at a real project. If other people use the same PostgreSQL server,
set `TEST_DB` to a name of your own. Then `email_check.sql` and `insurer_check.sql`, each on a fresh
database, end with "All email RLS checks passed." and "All insurer RLS checks passed." `marking_check.sql` (97 checks of
server-side marking: the answer key unreadable through the app, the draw, scoring and the pass rules with the per-topic
minimum, the time limit, rate limits, other people's attempts, answers to questions not drawn, certificates with and
without a passing attempt, direct inserts, the public check, retention and account deletion) ends with "All server marking
checks passed." CI runs all of this on PostgreSQL 16 (the `database` job in
`.github/workflows/tests.yml`).

## Before you switch meet-ups on

Meet-ups put strangers in touch, so they have their own flag, `meetups` in `www/config.js` (off by default,
and off in the first store builds even with accounts on). Keep it off until all of this is in place
(`docs/moderation-policy.md` is the draft process, and the admin console is the tool):

1. **A moderation process and a named moderator.** One named person (and a back-up) who reads new
   reports every day, hides meet-ups, removes people, replies to the person who reported, and knows when to
   pass something to the police or a welfare body. Write the process down: how fast reports are read, what
   gets a meet-up hidden or an account removed, and how decisions are recorded.
2. **Legal and safeguarding review** of the organiser code of conduct (`conduct` in `www/content/en/local.json`), the
   privacy notice (areas, first names, attendance, reports and blocks are new personal data), the terms
   (meet-ups are arranged by members, not by us) and the 18+ rule (it is self-declared; there is no age check).
3. **Insurance and liability**: whether the company's cover extends to meet-ups arranged through the app,
   especially walks with puppies.
4. **How long to keep reports.** Today a report is deleted if the person who made it deletes their account,
   and loses its link if the person reported deletes theirs. Decide whether that is right, and set the reports
   line in the nightly job.
5. Run `0002_community.sql`, then try the whole flow on a test project with two accounts.

## Admin tasks

Most of these are now done in the admin console (`www/admin/`, section 10), which records each one with a
reason. The dashboard ways below still work, but are not audited: prefer the console.


- **Revoke a certificate**: Table Editor → `certificates` → set `revoked` to true. It then shows as
  not valid when checked.
- **Export the waitlist**: Table Editor → `waitlist` → Export to CSV. Remove duplicate emails, and only
  email people whose `marketing_consent` is true. Once 0006 is run and emails are on, also only email rows
  with a `confirmed_at` date (they confirmed their address), and skip anyone in `email_suppression`.
- **Handle an erasure request by email**: Authentication → Users → find the person → Delete user. Also
  delete their rows in `waitlist`. Their meet-ups, attendance and blocks go with the account.
- **Read reports**: Table Editor → `reports`, newest first. `meetup_id` and `reported_user_id` say what and
  who it is about. Set `status` to `reviewed` or `actioned` when done.
- **Hide a meet-up**: Table Editor → `meetups` → set `hidden` to true. It disappears from every list
  (the organiser still sees it) and nobody new can join. Only the dashboard can change this flag.
- **Verify a partner organisation**: Table Editor → `partner_orgs` → check the name, website and charity or
  registration number (Charity Commission, OSCR or CCNI register; the council's licence list for breeders),
  then set `verification` to `verified`, or to `rejected` with a short `verification_note` the partner sees.
  Its invite links open only once verified. The change is recorded in `partner_audit`.
- **Change a partner's plan** once paid or agreed: Table Editor → `partner_orgs` → set `plan` (pilot, rescue,
  breeder, club or council) and `plan_until`. The payments branch will do this from Stripe with the service key.
- **Remove a person** after a serious report: Authentication → Users → Delete user. Everything they
  created goes with them; reports they made are deleted too, so copy anything you need to keep first.
