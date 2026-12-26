# Running the service: operations runbook (DRAFT)

> **Draft.** Written from the code for the owner (a solo founder) and a moderator. The incident, data breach and
> data request sections describe legal duties in plain words and **need a lawyer's review before they are relied on**
> (`docs/legal-review-list.md`, P43 to P47). Nothing here is legal advice. Everything in `[square brackets]` is a
> placeholder for the owner to fill in: no contact, phone number or organisation here is real.

What this covers: the daily and weekly checks, the admin console's operations tabs, support and data requests,
purchases and refunds, changing a feature switch, incidents, personal data breaches, backups and restore, and
rotating secrets. Moderation itself (reports, concerns, sanctions) is in `docs/moderation-policy.md`; releases in
`docs/release.md`; the pilot in `docs/pilot.md`; payments in `docs/payments.md`; content review in
`docs/content-review.md`.

Everything here only matters once accounts are switched on (Supabase in `www/config.js`). Before that the admin
console says "Accounts are not switched on" and nothing in this runbook applies.

## 1. People and contacts

| Role | Who | How to reach them |
|---|---|---|
| Owner and admin (decides, data protection lead until someone else is named) | [owner name] | [owner phone], [owner email] |
| Moderator | [moderator name] | [moderator contact] |
| Back-up admin when the owner is away | [name, or "none yet"] | [contact] |
| Lawyer (data protection) | [law firm] | [contact] |
| Supabase support | Through the Supabase dashboard (plan-dependent) | [support plan] |
| Cloudflare support | Through the Cloudflare dashboard | [account] |
| Stripe, RevenueCat, the email provider | Through their dashboards | [account owner] |
| Support inbox (where people write to us) | [support email] | read by [who] |
| Data protection contact (in the privacy notice) | [contact email for data protection] | read by [who] |

Keep a copy of this table offline (a printed page or a note on your phone): in an incident the place you keep it
may be the thing that is down.

## 2. The admin console's operations tabs

The console is `www/admin/` (see `supabase/README.md` section 10 to make someone an admin or moderator). Every action
asks for a reason and goes in the audit log; destructive ones need a typed word. Run
`supabase/migrations/0025_ops.sql` on the project first (after 0024); until then the new tabs say it has not been
run.

| Tab | Who | What it does |
|---|---|---|
| **Support inbox** | Moderators and admins | Concerns from the support page in the categories account, privacy, content and other (safety and meet-up concerns stay in **Concerns**), pilot feedback (admins only), and items you log by hand (an email, a letter, a call). Status (New, In progress, Waiting for them, Closed), Assign to me, kind, internal notes, and reply templates. Data requests are admins only and show their due date. Admins can open the person's record in **People and data**. Closing a support-page item also closes its concern. |
| **Purchases** | Admins | One person's passes and Kickstarter rewards by email, with the payment reference and a link to the Stripe or RevenueCat dashboard. Grant a pass (goodwill, or a purchase that did not arrive) or revoke one (typed REVOKE). Never refunds money. |
| **Feature switches** | Admins | The live `flags.json` next to `config.js` and the rules in `REMOTE_POLICY`, and a proposal form that checks your change and gives a file to download. Read-only: see section 7. |
| **Service health** | Moderators and admins | Each Worker's `GET /health`, the database, the version deployed and when, and the queues (open reports, concerns, AI answer reports, meet-ups to review, support items, partners waiting, data requests open and past their due date). A Worker with no address in `config.js` shows "Not set up", which is expected until it is switched on. |
| **Content status** | Admins | Read-only counts of draft, in review and approved content per area and language, and how many items that block the launch are not approved yet. Changes go through `docs/content-review.md`. |

**Reply templates are drafts.** They are marked "DRAFT, not reviewed", have `[brackets]` to fill in, and are copied
to the clipboard. Nothing is ever sent from the console: paste the text into an email from the support inbox
([support email]) and send it there. Have the templates reviewed (P46) before relying on them.

**Service health needs every Worker's address.** The console reads `askUrl`, `paymentsUrl`, `emailUrl`, `insurerUrl`
and `pushUrl` from `config.js`. `pushUrl` is only used by this tab; fill it in with the push Worker's address when
live households are on. The Workers answer `/health` to any site (it holds no data: `ok`, the version, and whether
its keys are set), so no `ALLOWED_ORIGINS` change is needed. The AI helper's line also shows `helper: answering` or
`resting` and `today_pct` / `month_pct`, the share of its daily and monthly spend caps used; past a cap the helper
rests until the next day or month (`docs/launch-capacity.md`). To tell people, post a notice (`docs/status.md`).

## 3. Every day (10 minutes)

1. Open **Service health**. Everything you have switched on should say "Working". Anything "Problem": section 8.
2. **Reports** and **Concerns**: read anything new, priority first, within 24 hours (`docs/moderation-policy.md`
   section 3).
3. **Support inbox**: assign new items to yourself; reply to anything waiting over 3 days; check data requests due
   in the next 7 days.
4. Glance at the payment and email providers' dashboards for failed webhooks or bounces (their own alert emails
   should go to [owner email]).

## 4. Every week (30 to 60 minutes)

1. **Support inbox** set to "All": close what is finished, with a note of what was done.
2. **Service health** queues: partners waiting for verification (**Partners**), meet-ups to review (**Word filter**),
   AI answer reports (**AI answers**, shown when the `aiConsent` flag is on).
3. The pilot weekly report, while the pilot runs (`docs/pilot.md`, "The weekly report").
4. **Audit log**: skim for anything you do not recognise (a lookup or export without a good reason, a role change).
5. **Content status** before a launch decision: what still blocks it.
6. Check the last backup exists (section 10) and, once a quarter, run the restore drill.
7. Check `www/flags.json` (the live switches) still says what you expect, and that its `expires` date, if any, is
   not about to pass unnoticed.

## 5. Support and data requests

**Where things arrive.** The support page's "Report a concern" form (`support.html`) lands in **Concerns**; the
categories account, privacy, content and other also appear in the **Support inbox**. Pilot feedback lands in the
inbox (admins). Anything that arrives another way (email to [support email], a letter, a phone call) is logged by
hand with **Log an item…**, with the day it arrived.

**Statuses.** New (nobody has looked), In progress (someone is on it), Waiting for them (you replied and need an
answer), Closed (done, with a note). Assign an item to yourself before replying so two people do not answer.

**Internal notes** are for staff only (what you checked, what you replied). They are part of the person's data: they
are included when an admin exports their data, so write them as if the person will read them. How long items and
notes are kept is not decided yet (P44).

**Data requests (UK GDPR articles 12 and 15 to 17): needs lawyer review (P45).**

1. Log it in the **Support inbox** (or change the kind of an existing item) as *Data request: a copy (access)*,
   *deletion (erasure)*, *correction* or *other*, with the **day it arrived**. The console sets the due date to one
   month after that day and puts overdue requests first. Only admins see data requests.
2. Confirm who they are, proportionately: a request from the email on the account, or from the signed-in app, is
   normally enough. Do not ask for more than you need. [Lawyer to confirm what is proportionate.]
3. Do it:
   - **Access**: **People and data**, find them, **Export their data (JSON)** (it includes their support items and notes).
     Send it securely: [how: e.g. a password-protected file with the password sent separately]. They can also do it
     themselves in the app (Me, Download my data).
   - **Erasure**: **People and data**, **Delete account** (typed email), or they do it in the app. What is kept is listed in
     the privacy notice and `docs/legal-review-list.md` (Retention gaps). Pass records are kept for accounting.
   - **Correction**: correct it (most details they can change themselves in the app).
4. Reply with the "Data request completed" template, filled in, and close the item with a note of what was sent.
5. If a request is complex or there are many, the deadline can be extended by up to two further months, but you must
   tell them within the first month and say why. [Lawyer to confirm.]

## 6. Purchases and refunds

- **Find a purchase**: **Purchases**, their email and a reason (for example the support item's reference).
- **Refund a web purchase**: in the Stripe dashboard (the link next to the pass). After a **full** refund Stripe
  tells the payments Worker, which revokes the pass by itself; a partial refund leaves it.
- **App Store or Google Play**: the person asks Apple or Google for a refund; RevenueCat tells the payments Worker,
  which revokes the pass. Use the RevenueCat link to look up the transaction.
- **A pass that did not arrive**: check the provider's dashboard first. If they paid, **Grant** a pass with the
  payment reference as the reason. If the webhook later arrives too, they simply have the pass.
- **A pass granted by mistake**: **Revoke** (typed REVOKE). This only removes access; it never refunds.
- **Kickstarter rewards**: shown in **Purchases**; reissue or revoke in the **Backers** tab (`docs/backers.md`).
- The console never calls Stripe, RevenueCat, Apple or Google.

## 7. Changing a feature switch

Remote switches (`www/flags.json`, read by the app at start-up) can switch some flags off, a few on, and narrow
the languages and seasonal events. Which ones is fixed in `REMOTE_POLICY` (`www/js/app/core/remote-flags.js`);
`docs/release.md`, "Remote switches", explains how they reach people.

1. Admin console, **Feature switches**. Check the live file says what you expect: any entry the app refuses is
   marked "refused".
2. Choose the change in the **Proposed** column (only what `REMOTE_POLICY` allows is offered: an off-only flag has no
   "on", a list can only lose values). Optionally set an expiry date. Press **Check the proposal**.
3. If it breaks the rules, it says which and why (for example "needs paymentsUrl filled in config.js first"). Fix
   that with a release instead.
4. If it follows the rules, read the diff and **Download flags.json**.
5. Commit it as `www/flags.json` on a branch, open a pull request, have it reviewed, and merge. `tests/release.js`
   and `tests/remote-flags.test.js` run on it. It reaches people at their next start after the site deploys.
6. For staging, the same change goes in `deploy/staging.json` (`remoteFlags`).

The console never writes the file or calls anything: changing the switches stays a reviewed commit. **In an
emergency** (a feature causing harm), the quickest safe step is still this: an off switch in `flags.json`, merged
by the owner, then a proper fix.

Experiments (A/B tests) use the same file and the same reviewed commit: their definitions are the `experiments`
list in `flags.json`, proposed from Insights, **Experiments** (`docs/experiments.md`). The Feature switches tab keeps
that list as it is.

## 8. Incidents

**Needs lawyer review where it touches personal data (P43).** Severity is about harm to people first, then about
the service.

| Level | Examples | Respond | Who |
|---|---|---|---|
| **SEV1** | Personal data exposed or likely exposed; someone at risk of harm through the app (a meet-up, a message); payments taking money without giving access; the whole app down for everyone | At once, any time | Owner; lawyer if personal data |
| **SEV2** | A feature broken for many (sign-in, sync, payments, emails), a Worker failing, wrong safety content published | Same day | Owner or moderator |
| **SEV3** | A minor bug, one person affected, a slow service | Next working day | Whoever is on support |

**Steps**

1. **Notice and write it down.** Start an incident note: [where incident notes are kept]. Time, what you saw, who
   is affected. Keep adding to it with times.
2. **Decide the level.** If personal data may be involved, it is SEV1 and section 9 applies from this moment: the
   72 hours start when you become aware.
3. **Contain.**
   - A feature: switch it off (section 7) or roll back the site (`docs/release.md`).
   - A Worker: roll back with `npx wrangler rollback` in its folder, or remove its address from `config.js` in a
     release so the app stops calling it.
   - A leaked key: rotate it now (section 11).
   - A person at risk: follow `docs/moderation-policy.md` section 5 (escalation); emergency services first.
4. **Tell people** when they are affected (templates below). Never guess the cause in public.
5. **Fix**, then check **Service health** and the affected journey yourself.
6. **Review** within a week: what happened, why, what changes. Add it to the incident note.

**Message templates (drafts, fill in every bracket)**

> **Something is not working** — We know [feature] is not working for some people since [time]. Your progress is
> safe. We are fixing it and will update you by [time]. Sorry for the trouble. — Pawprentice, [support email]

> **Fixed** — [Feature] is working again since [time]. [If they need to do something: what.] Thank you for your
> patience. If something still looks wrong, reply to this email. — Pawprentice, [support email]

Where to post them: [the app's status line, if one is added], [social account], or an email to those affected
from [support email]. There is no status page yet: [decide whether to have one].

## 9. Personal data breach (UK GDPR)

**Needs lawyer review (P43). This is a summary of the steps, not legal advice.** A personal data breach is any
security incident that leads to personal data being lost, destroyed, changed, disclosed or accessed without
permission: a leaked database key, an email sent to the wrong people, a lost laptop with an export on it, a bug that
shows one person's data to another.

1. **Contain it at once** (section 8, step 3). Rotate any exposed key (section 11).
2. **Start the breach record** in [where the breach log is kept]: when it happened, when you became aware, what
   data, how many people, likely consequences, what you did. Every breach goes in the log, even ones not reported.
3. **Assess the risk to people** (not to the company): what could happen to them (identity theft, embarrassment,
   someone at a meet-up located, financial loss).
4. **Report to the ICO within 72 hours of becoming aware** unless the breach is unlikely to result in a risk to
   people's rights and freedoms (UK GDPR article 33). If you do not have every detail, report what you know and add
   the rest later. The ICO's breach reporting is described on its website (ico.org.uk). Our ICO registration
   number: [ICO registration number]. [Lawyer to confirm, and whether authorities in Germany, Austria or Switzerland
   must also be told for the pilots there (P01).]
5. **Tell the people affected without undue delay** if the risk to them is high (article 34): what happened, what
   it means for them, what we have done, what they can do, and who to contact.
6. **Processors**: Supabase, Cloudflare, Stripe, RevenueCat, the email provider, PostHog and Sentry must tell us of a
   breach on their side; check each one's terms say so, and that we have their breach contacts: [list].
7. **Review** afterwards and update this runbook.

**Draft message to people affected (lawyer to review, P43)**

> Subject: Something happened to your Pawprentice data
>
> Hello [first name],
>
> On [date] we found that [what happened, in plain words]. This affected [what data: for example your email
> address and first name]. [It did not affect: for example passwords, which we do not have, or payment details,
> which we never hold.]
>
> We have [what we did: for example closed the gap and changed our keys]. [What it could mean for you, honestly.]
> [What you can do: for example be careful of emails pretending to be from us; we will never ask for a code by
> email.]
>
> We are sorry. If you have questions, reply to this email or write to [contact email for data protection]. You also
> have the right to complain to the Information Commissioner's Office.
>
> [your name], Pawprentice

## 10. Backups and restore (Supabase)

**How long backups and dumps may be kept, and re-deleting after a restore, need lawyer review (P47).**

**What Supabase keeps depends on the plan.** Daily backups, how many days are kept, whether they can be downloaded,
and point-in-time recovery (PITR, an add-on) all depend on the project's plan and change over time: check the
project's **Database, Backups** page and Supabase's current documentation, and write down here what this project
has: [plan], [backups kept for N days], [PITR on or off]. Do not rely on a free plan for backups.

**Our own copy.** Whatever the plan, keep an independent dump:

```sh
# The connection string is in the Supabase dashboard (Connect). Never commit it, or the dump.
pg_dump -Fc --no-owner -d "$DATABASE_URL" -f trialrun-$(date +%F).dump
```

Store it encrypted, in [where], kept for [how long: no longer than the deletion notes (P38) and the retention
periods (P36) allow]. A dump holds everyone's personal data: treat it like the database.

**Restoring.** From the dashboard (a daily backup or PITR) Supabase restores the project in place: the app is down
meanwhile and everything since the restore point is lost. Or restore a dump into a new project with `pg_restore`.
Then, **before anyone uses it**:

1. **Delete again the accounts that were deleted after the backup.** `account_deletions` (0021) on the live project
   (if it is still readable) lists every deleted account's id. For each id that is back in the restored database,
   as the database owner: `select public.delete_user_data('<id>');` (it deletes the account and writes a new note).
   The drill script below lists them.
2. Check `admin_users` is still the right people.
3. Check the retention settings (`retention_settings`), the switch (`retention_control`) and the scheduled jobs
   (the pg_cron job `trialrun-retention`, Workers' crons) are as before: admin console, Retention tab
   (`docs/retention.md`).
4. Run **Service health** and sign in once as a test person.
5. Record what was lost (the time between the backup and the incident) in the incident note: if personal data was
   lost or changed, that is a breach (section 9).

**Restore drill: once a quarter, and after any change to the database.** `scripts/restore-drill.sh` dumps a database
(or takes a dump file you downloaded), restores it into a new scratch database **on this computer only**, and checks
the row counts per table match, row level security is still on for every public table, the policies and functions
all came back, and no deleted account came back. It prints how long each step took (the restore time you can
promise) and drops the scratch database.

```sh
# Against the local Supabase of the integration tests (left running):
KEEP_STACK=1 bash tests/integration/run.sh
bash scripts/restore-drill.sh
# A dump downloaded from the project, checked against the live project's deletion notes (read only):
DUMP=trialrun-2027-01-01.dump COMPARE=0 TOMBSTONES_URL="$DATABASE_URL" SOURCE_URL="$DATABASE_URL" \
  TARGET_SERVER="postgresql://postgres:postgres@127.0.0.1:55322/postgres" bash scripts/restore-drill.sh
# A plain local PostgreSQL (for example after supabase/tests/run.sh), as a superuser:
SOURCE_URL="dbname=trialrun_rls_test" bash scripts/restore-drill.sh
```

It refuses a target server that is not on this computer, never writes to the source, and exits 1 if a check fails.

## 11. Rotating secrets

Rotate a secret **at once** if it may have leaked (in a log, a screenshot, a commit, a lost laptop) or someone with
access leaves; otherwise [how often: for example once a year]. Never paste a secret into chat, an issue or a commit.

| Secret | Where it lives | Notes |
|---|---|---|
| Supabase service role key | Every Worker that writes to the database (`SUPABASE_SERVICE_ROLE_KEY`) | Bypasses every rule: the most important one. Rotating the project's JWT secret also changes the public (anon) key and signs everyone out; the app needs a release with the new public key. |
| `ANTHROPIC_API_KEY`, `RATE_LIMIT_SECRET`, `USAGE_TOKEN` | worker/ask | `USAGE_TOKEN` is optional: it unlocks `GET /usage` (the spend counters). |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `REVENUECAT_WEBHOOK_AUTH` | worker/payments | Roll the Stripe key in the Stripe dashboard; make a new webhook signing secret and update the Worker before deleting the old endpoint secret. |
| `RESEND_API_KEY` or `POSTMARK_SERVER_TOKEN`, their webhook secrets, `UNSUBSCRIBE_SECRET`, `TURNSTILE_SECRET` | worker/email | A new `UNSUBSCRIBE_SECRET` breaks unsubscribe links in emails already sent: keep the old one until those expire, if the Worker supports two. |
| `INSURER_KEYS`, `ADMIN_TOKEN` | worker/insurer | Tell the insurer partner their new key through [secure channel]. |
| `VAPID_PRIVATE_KEY`, `APNS_KEY`, `FCM_SERVICE_ACCOUNT` | worker/push | A new VAPID key pair also needs the public key in `config.js` (`vapidPublicKey`) and makes every browser subscribe again. |
| `REVIEW_DEMO_CODE`, `REVIEW_DEMO_EMAIL` | worker/email (review builds only) | |
| GitHub Actions secrets (store uploads, signing) | Repository settings | `docs/release.md`, "Secrets the owner must add". |

**Steps for a Worker secret:** make the new value at the provider; in the Worker's folder run
`npx wrangler secret put NAME` and paste it (this deploys it); check **Service health** says "Working" and try the
journey once (a test purchase in Stripe's test mode, a test email); then revoke the old value at the provider; note
the date in [where]. Each Worker's `README.md` lists its secrets.

## 12. Placeholders to fill in

[owner name], [owner phone], [owner email], [moderator name], [moderator contact], [back-up admin], [law firm],
[support email], [contact email for data protection], [ICO registration number], [where incident notes are kept],
[where the breach log is kept], [plan and backup terms], [where dumps are stored and for how long], [secure channel
for partners], [how often secrets are rotated], [status page decision], and the brackets in the reply templates
(`www/js/admin/ops-lib.js`, `TEMPLATES`).
