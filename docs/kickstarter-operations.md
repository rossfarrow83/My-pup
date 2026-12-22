# Kickstarter operations: runbook from pre-launch to fulfilment

How to run the Kickstarter campaign (£30,000 goal, 8 digital reward tiers, planned for around June 2027, during the
pilot) and get every reward to every backer. This is the operational side. The rewards themselves (what each tier
gives, redeeming, the badge, credits, the vote) are in `docs/backers.md`, and the emails in `docs/emails.md`.

**Nothing here talks to Kickstarter.** We never call Kickstarter's website or API, and we never scrape it. Figures
are typed in by an admin, or taken from the backer report CSV that the owner downloads from Kickstarter. Refunds,
failed payments and pledge changes happen on Kickstarter, not with us.

Everything is behind the existing `backers` flag (off by default; `www/config.js`). Accounts must be on (Supabase).
Emailing from the console also needs the email Worker (`emailUrl` and `flags.emails` in `config.js`, and `SENDING`
on in the Worker). Without the Worker, every step works with a CSV and your own mailing tool.

| Piece | Where |
|---|---|
| Database | `supabase/migrations/0028_kickops.sql` (after 0006, 0019 and 0020); checks in `supabase/tests/kickops_check.sql` |
| Admin: import the backer report | Console, **Backers** tab (`www/js/admin/backers.js`) |
| Admin: dashboard, checklist, sending rewards, launch list, campaign updates | Console, **Campaign** tab (`www/js/admin/kickops.js`, `kickops-lib.js`) |
| Emails | `backer_code` (service) and `campaign_live` (marketing): `www/content/{en,cy,de}/emails/`, `worker/email` |
| Public pages | `www/back.html` (the campaign page, "Tell me when it launches"), `www/supporters.html`, both showing `www/data/campaign-updates.json` |
| Tests | `tests/kickops.js`, `tests/backers.js`, `worker/email/test/kickops.test.ts` |

## Who does what

Placeholders: fill in names before launch.

| Role | Who | Does |
|---|---|---|
| Campaign owner | [Owner] | Runs the Kickstarter page, posts updates on Kickstarter, exports the backer report, decides on refunds (on Kickstarter), signs off each step below |
| Admin (console) | [Admin, with the `admin` role] | Imports the report, sends codes, handles bounces and "my code doesn't work", keeps the dashboard and checklist up to date, deletes files and emails at the end |
| Support | [Support person] | Answers backers through the support inbox (`docs/operations.md`); passes code problems to the admin |
| Accountant | [Accountant] | VAT and income treatment of pledges (see VAT below) |
| Lawyer | [Lawyer] | The LEGAL items in `docs/legal-review-list.md` (P33 to P35 and P57 to P61) |

## Timeline

Dates are relative to launch (L) and the campaign's end (E). Kickstarter campaigns usually run 30 days; funds
usually arrive about two weeks after the end. Check Kickstarter's current rules for your campaign.

### Before launch (L − 8 weeks to L)

1. **Legal and money.** Get the LEGAL items checked (privacy notice for backer data, launch email consent, retention)
   and talk to an accountant about VAT (below). Tick them in the Campaign tab's checklist.
2. **Tiers.** Make sure the 8 tiers in `www/data/backers.json` (ids, names, prices) match the Kickstarter page
   exactly, and the `backer_tiers` rows in the database (`tests/backers.js` checks the file against 0019). The import
   matches reward titles to these names.
3. **Database.** Run `0019_backers.sql`, `0020` and `0028_kickops.sql` on the Supabase project. The backer
   periods are items of the nightly `trialrun-retention` job from 0045 (`docs/retention.md`; deleting waits for decision D10), not the commented pg_cron line at the end
   of 0019; `purge_old_email_data()` runs from the email Worker's daily cron (`docs/emails.md`).
4. **Emails.** Set up the email Worker (`docs/emails.md`, "What Ross needs to set up"): first with the log provider,
   then the real one. Have the `backer_code` and `campaign_live` wording reviewed (en; cy and de are drafts) and set
   `status` to `reviewed` in the JSON files. Without the Worker, plan to send codes with your own mail-merge tool.
5. **The campaign page.** `back.html` stays unlisted until you link to it. Its "Tell me when it launches" form puts
   people on the waitlist with source `kickstarter`; they must confirm their address (double opt-in) before they can
   be emailed.
6. **Switch on** `backers` in `www/config.js` when you are ready for `back.html`'s updates, `supporters.html` and the
   console tabs to appear (remote flags can also switch it on or off, as for other flags: `core/remote-flags.js`).

### Launch day (L)

1. Paste the campaign's Kickstarter address into `kickstarterUrl` in `www/config.js` and deploy: `back.html` turns
   into a "Back us on Kickstarter" button.
2. Campaign tab → **Before launch**: check the counts (signed up, confirmed, may be emailed). **Download CSV** if you
   send from your own tool; otherwise **Send the "we are live" email** (needs the Worker): give the campaign address,
   choose the language and type `SEND <number>`. Only confirmed people who have not unsubscribed and are not
   suppressed get it, each once, ever, with a one-click unsubscribe. Consent is checked again as each one is sent.
3. Add a "We are live" item in **Campaign updates**, download `campaign-updates.json`, replace
   `www/data/campaign-updates.json` and deploy.

### During the campaign (L to E)

- Post updates on Kickstarter as usual. Mirror the important ones (and stretch goals: amount, reached or not) in
  **Campaign updates**. Never put backers' names, emails or amounts there.
- Optionally type the funded total into the dashboard (**Set the funded total**) from Kickstarter's dashboard.
- Prepare the backer survey on Kickstarter: the name for the credits (founding tiers and Thank you), the rescue to
  sponsor (£250), up to 3 household emails (£45). Do not ask for anything the rewards do not need.

### After the campaign (E to E + 6 weeks)

1. **E**: type the final funded total and backer count from Kickstarter (Kickstarter's figure is the one that
   counts: it includes pledges that later fail and is before fees).
2. **Funds in** (about E + 2 weeks): tick "Funds received". Send the backer survey on Kickstarter.
3. **Import the backer report** (Backers tab). On Kickstarter: Backer report → Export (all backers, CSV). Choose
   **Import only** so codes can be sent from the Campaign tab, or **Make codes now** for a one-off mail-merge. See
   "The backer report" below. Re-import later exports (after the survey closes, after late fixes): only new backers
   are added; pledges, corrected emails and survey answers are filled in; a backer whose tier changed is reported,
   not changed (revoke and re-add by hand if that is right).
4. **Revoke** refunded or dropped pledges in Backers (typed REVOKE). Kickstarter handles the money.
5. **Send the rewards** (Campaign tab), one of:
   - **Email codes** (with the Worker): up to 500 a press, 2,000 a day, 10 a minute. Type `SEND <number>`. A new
     code is made for each backer at that moment (any earlier code stops working). Choose the language per batch.
   - **Download codes** for a mail-merge from your own tool. Codes are shown once; delete the file after sending.
   Then watch the **Outstanding** list: email waiting, bounced or failed (flag by hand from the provider's dashboard
   if the Worker did not), suppressed addresses and backers with no email (message them on Kickstarter instead).
6. **Support**: "my code doesn't work" → find the backer (number, email or the last 4 of the code), check its stage,
   **Resend** (new code by email) or **New code** in Backers (shown once, for you to send).
7. **Approve credit names** and **give sponsored licences** (Backers tab), send early access to founding backers.
8. **Tidy up**: once every code is sent and the follow-ups are done, **Delete all backer emails** (Backers, typed
   DELETE), delete every CSV from laptops, shared drives and mailing tools, and tick the last checklist items.

### Late pledges and add-ons

Kickstarter's "late pledges" and anything promised outside the report (a prize, a pledge by bank transfer) can be
added by hand in the Campaign tab (**Add a backer by hand**: number or UID, tier, email, pledge). They then go
through the same stages. Add-ons that are not one of the 8 tiers are set to "Skip" on import.

## The backer report

We expect these columns in Kickstarter's backer report, but **check them against your export**: Kickstarter changes
its export, survey answers appear as extra columns named after your questions, and a spreadsheet saved in another
country may use semicolons and decimal commas (the import handles commas, semicolons and tabs, and amounts like
"£1,234.50", "45,00" or "EUR 25").

| Expected column (check your export) | Used for | Stored |
|---|---|---|
| Backer Number, or Backer UID | Matching re-imports (the same number is never added twice) | Yes |
| Email | Sending the code | Yes, until deleted (retention below) |
| Reward Title (or the reward's minimum) | The tier, matched to the names in `data/backers.json`; unknown titles fall back to the amount, or "Skip" | The tier only |
| Pledge Amount, and a currency column if present | Dashboard totals (pounds only; other currencies are counted but not added) | Yes (amount and currency) |
| Pledged Status | Leaving out dropped or errored pledges (only "collected" by default) | No |
| Survey: name for the credits | Credits, after an admin approves it | Yes (founding tiers and Thank you only) |
| Survey: rescue to sponsor | The £250 tier | Yes |
| Survey: household emails | Only in the codes CSV, for your mailing | **Never** |
| Anything else (backer's Kickstarter name, address, country, notes, other survey answers) | Nothing | **Never**: it does not leave the admin's browser |

The console shows a preview before anything is sent: how many backers per tier, every row left out with its line and
reason (no backer number, an email that is not an email, the same backer twice, a dropped pledge, a reward set to
skip), and rows imported with a warning (no email, a pledge in another currency, an amount it could not read).

## Stages of a backer

`imported` (no code yet) → `issued` (a code exists, not emailed: mail-merged or not sent yet) → `queued` (an email is
waiting for the Worker) → `emailed` → `redeemed`. Any of them can become `revoked`. A **bounced** or **failed** flag
is set automatically when the Worker reports it (failed, or skipped because the address is suppressed), or by hand.
Emailing or downloading a new code clears `emailed`. The status CSV (no codes) lists every backer's stage for your
records.

## Codes and security

- Codes are 16 characters (80 bits), made by the database, and stored only as a SHA-256 hash. They are single use.
- A code shown in a download is shown once. Emailed codes exist in plain text only on the waiting outbox row, which is
  wiped as soon as it is handled (minutes); at sending time the Worker gets the address only if that code is still
  the backer's live code. A waiting email expires after 3 days.
- Every admin action needs the admin role and a reason, and is written to the audit log (including each download).
  Emailing people needs a typed `SEND <number>`.
- Redeeming is rate limited (0019). Redeeming needs an account; signed out, the app keeps the code while they sign in.

## Unredeemed codes

- After the first send, look at **Emailed, not redeemed** each week for a month. Resend once to anyone who has not
  redeemed after 2 weeks [placeholder], and post a reminder update on Kickstarter (without codes).
- Codes do not expire by themselves. Backer emails are deleted 18 months after import if never redeemed (0019,
  `purge_backer_data`; LEGAL P34): after that, a backer who turns up can still be helped by finding their number and
  issuing a new code, sent through a Kickstarter message.
- Decide [placeholder: by whom, when] whether unredeemed rewards are honoured indefinitely. Do not revoke codes just
  because they are unused: the backer paid.

## Refunds

Refunds and pledge disputes go through Kickstarter (and its payment processor), not through us. When Kickstarter
shows a pledge as refunded or dropped, **revoke** that backer in the Backers tab (typed REVOKE): the code stops
working and any pass it gave is removed. Note the reason. We never refund money from the console.

## VAT and income (owner: check with an accountant)

This is not tax advice. Pledges for digital rewards may be treated as payment for a supply of digital services (VAT
due, possibly at the backer's country's rate for consumers outside the UK), or partly as donations; the tax point,
Kickstarter's and the payment processor's fees, and pledges in other currencies all matter. The dashboard's totals
are for running the campaign, not for accounts: use Kickstarter's own reports and statements for those. Tick "VAT
and income treatment checked with an accountant" in the checklist before launch.

## Personal data and retention

Placeholder periods: **each needs the lawyer's sign-off** (LEGAL P34, P57 to P61).

| Data | Where | Kept |
|---|---|---|
| Backer number, tier, pledge amount and currency, source, stage dates | `backers` | The reward record is kept as evidence of fulfilment, without email, after the account is deleted (P34) [placeholder: end date to be set] |
| Backer email | `backers.email` | 30 days after redemption, 18 months after import if never redeemed, or all at once by an admin (0019) |
| Credit name, rescue | `backers` | Until removed or rejected (`docs/backers.md`) |
| Which email carried which code | `backer_sends`, `scheduled_sends` | The outbox row: 90 days after it is handled (address and code wiped when handled) |
| "Tell me when it launches" sign-ups | `waitlist` (source `kickstarter`) | As the waitlist (`docs/emails.md`): [placeholder: delete 3 months after the campaign ends unless they also agreed to news] |
| Funded total, checklist | `kickops_campaign` | No personal data, except the admin's email on checklist ticks |
| Audit log | `admin_audit` | As the audit log (`docs/operations.md`) |
| Downloaded CSVs (codes, status, launch list) | Admins' computers and mailing tools | Delete as soon as the mailing is done [placeholder: at most 30 days] |

`www/privacy.html` sections 3, 4 and 7 cover backers; the launch list and pledge amounts need adding (P57).

## Owner steps (summary)

1. Fill in the roles above; get the LEGAL items and VAT advice done.
2. Check `data/backers.json` against the Kickstarter page.
3. Run 0019, 0020 and 0028; schedule the purge jobs.
4. Set up the email Worker (or plan the mail-merge); review the two emails.
5. Switch on `backers`; on launch day paste `kickstarterUrl`, send the launch email, add the first update.
6. After the campaign: funded total, survey, import, revoke refunds, send codes, follow up, approve names, give
   licences, delete emails and files.
