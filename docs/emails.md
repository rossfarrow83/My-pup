# Lifecycle emails

Behind the `emails` flag (off) and the email Worker's `SENDING` switch (off). Nothing is sent until both are on and
the steps under "What Ross needs to set up" are done.

| Part | Where |
|---|---|
| Outbox, preferences, suppression list, events, double opt-in, RLS | `supabase/migrations/0006_email.sql`, checks in `supabase/tests/email_check.sql` |
| Sending, scheduling, unsubscribe, webhooks | `worker/email` (Cloudflare Worker; why a Worker: `worker/email/README.md`) |
| Wording (one file per email, plus the layout) | `www/content/en/emails/*.json` |
| Email preferences page (no sign-in needed) | `www/email-preferences.html` |
| Waitlist double opt-in | `www/join.html` (`?confirm=TOKEN`, only with the flag) |
| Emails card in Me, household invite by email | `www/js/app/features/emails.js` |
| Triggers (welcome, certificate, partner invite, household invite) | `www/js/cloud.js` (`queueEmail`, `emailHouseholdInvite`) |
| Tests | `worker/email/test` (vitest), `tests/engage.js` (Playwright) |

## The emails, and which kind each one is

Every email belongs to one category, fixed in the database (`email_category`) and checked again by the Worker at the
moment of sending. Service emails never carry offers, prices or anything promotional: that is what keeps them
outside the marketing rules.

| Category | Emails | Who gets them | Unsubscribe |
|---|---|---|---|
| service | waitlist confirmation, welcome, certificate issued (with the verify.html check link), pass receipt (off: Stripe sends receipts) | The person who did the thing | Not needed; "Do not email me at all" on the preferences page stops them too |
| reminders | three "carry on" emails at day 2, 5 and 12 of inactivity | People who started, have not passed, and have not turned reminders off. With `REMINDERS_NEED_CONSENT = "on"`, only people with marketing consent | One-click link and header |
| marketing | "Your puppy misses you" (at most every 90 days, after the reminders) | **Only** people with recorded marketing consent | One-click link and header; Postmark's broadcast stream |
| invite | household invite (an owner typed the address), partner invite (only when the partner ticked that the person agreed to give their email, 0005) | Someone who is not a user yet, once | One-click "never email me" |
| checkins | "Your N-month check-in is ready" (`checkin_due`), at most one per outcome check-in at 1, 6 and 12 months (0024, `docs/outcomes.md`; `checkins` flag, off) | **Only** signed-in people who agreed to check-ins and ticked "Email me when a check-in is ready". Answering, skipping, turning the emails off or stopping check-ins cancels what is waiting | One-click "Stop check-in emails" (`c=checkins`, which calls `checkin_emails_off`); "all" and "never" stop them too |
| service | Kickstarter reward code (`backer_code`, 0028, `backers` flag): a new single-use code with the redeem link | A backer from the imported backer report, only when an admin sends it from the console's Campaign tab (typed `SEND <number>`; at most 500 a press, 2,000 a day). The code goes only if it is still the backer's live code (`docs/kickstarter-operations.md`) | Not needed; a suppressed address is never sent it |
| marketing | "We are live on Kickstarter" (`campaign_live`, 0028), once per address, ever | **Only** people who used "Tell me when it launches" on back.html and confirmed their address, are not suppressed and have not unsubscribed since; sent by an admin action (typed `SEND <number>`), checked again at sending | One-click link and header |
| lifecycle | Progress nudges and the puppy day countdown (`lifecycle_first_stop`, `lifecycle_test_ready`, `lifecycle_week`, `lifecycle_tomorrow`; service in kind) and one email after puppy day (`lifecycle_arrival`; marketing in kind: marketing sender and stream) (0031, `docs/lifecycle.md`; `lifecycle` flag, off) | **Only** signed-in people who turned these emails on in the app (their own consent wording, recorded); `lifecycle_arrival` also needs recorded marketing consent. At most 2 a week, one nudge a week (the "carry on" reminders count), none after 3 ignored, checked when queued and again at sending; queued by `lifecycle_queue_due` (daily cron with `LIFECYCLE_EMAILS = "on"`, or pg_cron) | One-click "Stop these emails" (`c=lifecycle`, which calls `lifecycle_emails_off`); "all" and "never" stop them too |
| service | Withdrawal acknowledgement (`withdrawal_ack`, 0056, `withdrawalButton` flag, off): what the person sent through the EU withdrawal function and the date and time it was received (UTC), what happened to the subscription and any refund (`docs/withdrawal.md`) | The address typed into the withdrawal function, read from the statement at sending time; no preference row is made for it | Not needed (required by law). A suppressed address gets nothing, as for every email (legal item P175) |
| auth | Supabase's magic link and sign-up confirmation | Sent by Supabase via custom SMTP, not the Worker | Not applicable |

Stopping: reminders stop when the person passes (a certificate, or a pass recorded in their progress), turns
reminders off, unsubscribes, bounces or complains. Each reminder goes at most once per person, ever.

## Consent and suppression

- **Marketing consent** lives in `email_preferences` with the exact wording shown, where it was given
  (`waitlist`, `app`, `preferences`) and when. The database refuses `marketing = true` without all three.
  - Waitlist: the tick box on join.html is stored with the sign-up, but only becomes consent when the address is
    confirmed through the double opt-in link (`confirm_waitlist`).
  - App: the existing marketing consent (0001 `consents`, kind `marketing`) is copied across by a trigger, and the
    Emails card in Me sends the exact sentence when it is turned on.
  - The same sentence is used everywhere: "Yes, send me occasional emails with news, tips and offers from Trial
    Run. I can unsubscribe at any time."
- **Unsubscribing** is one click from every reminder, marketing and invite email: the footer link opens the
  preferences page (a GET never changes anything, because mail scanners open links), and the `List-Unsubscribe`
  and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers (RFC 8058) let mail apps unsubscribe directly.
  Links carry a signed token (`<preferences row id>.<HMAC>`), not the address.
- **Suppression list** (`email_suppression`): hard bounces, spam complaints (from the provider webhooks or
  Postmark's inactive-recipient error), "do not email me at all", and manual entries. Only a SHA-256 hash of the
  address is kept, so the list can outlive an account deletion and still stop us emailing that address again.
  Nothing is sent to a suppressed address, service emails included. A bounce or complaint is never lifted by the
  person's own preferences; only an admin can remove it.
- **Retention:** outbox rows 90 days after they are handled, events 24 months, waitlist confirmation tokens a day
  after they expire (`purge_old_email_data()`, from the Worker's daily cron; the same periods are items of the nightly `trialrun-retention` job from 0045 (`docs/retention.md`; deleting waits for decision D10),
  so leave the commented pg_cron job alone). Deleting an account deletes its preferences and events (trigger on `auth.users`).

## PECR and GDPR notes (for the lawyer; not legal advice)

- **PECR regulation 22**: marketing emails to individuals need prior consent. The "soft opt-in" (reg. 22(3)) needs
  the address to have been collected in the course of a sale or negotiations for a sale; a free waitlist sign-up is
  unlikely to qualify, so everything marketing here relies on consent. **Ask:** could buyers of a pass be emailed
  about similar products under the soft opt-in? Not built.
- **PECR regulation 23**: every email names the sender and gives a working way to opt out. The footer shows
  `COMPANY_NAME` and `COMPANY_ADDRESS` (Worker settings) and the unsubscribe or preferences link.
- **Reminders and PECR**: the ICO treats messages that encourage people to use a service as possibly direct
  marketing, while purely service messages are not. The three "carry on" reminders contain no offers or prices.
  **Ask:** are they service messages for someone who signed up for the course, or direct marketing that needs
  consent? If the latter, set `REMINDERS_NEED_CONSENT = "on"` in `worker/email/wrangler.toml` (they then go only to
  people with marketing consent). Default: off (reminders on for signed-up users, one click to stop).
- **UK GDPR**: lawful basis for service emails is the contract or legitimate interests (to check in the privacy
  notice); for marketing it is consent (Art. 6(1)(a)), which must be as easy to withdraw as to give (Art. 7(3)) and
  recorded (Art. 7(1)). Objection to direct marketing is absolute (Art. 21(3)): the unsubscribe takes effect
  before the next send because the Worker checks preferences at the moment of sending.
- **Fines**: the Data (Use and Access) Act 2025 raises PECR fines to UK GDPR levels (**to check** the commencement
  date).
- **Germany and Austria**: email advertising needs prior express consent (German UWG §7), and German courts expect
  double opt-in as proof, which the waitlist now has. The confirmation email itself contains no advertising.
- **Mailbox providers**: Gmail, Yahoo and Microsoft require bulk senders to authenticate with SPF, DKIM and DMARC,
  to support one-click unsubscribe on marketing, and to keep complaint rates low (Google: under 0.3%). The Worker
  sends the headers; the DNS records are Ross's job (below).
- **Processors**: the email provider (Resend or Postmark, both US companies) must be added to the processor table
  in the business set-up checklist (step 20): its DPA and the basis for the transfer (UK IDTA or addendum, or the
  UK extension to the Data Privacy Framework). Keep open and click tracking off (no pixels, no
  rewritten links): the Worker turns it off on every Postmark message; in Resend it is a per-domain setting, off by
  default, so leave it off. That avoids a cookie-style consent question (PECR regulation 6).
- **Privacy notice** (`www/privacy.html`): add the email provider, what each category of email is, the suppression
  list (hash kept after deletion, and why), and how to unsubscribe. Not done here: the privacy notice belongs to
  the legal review (business checklist step 16).

## What Ross needs to set up

1. **Email provider account**: Resend (first choice) or Postmark. Verify the sending domain (for example
   `mail.<domain>`; ideally a separate subdomain such as `news.<domain>` for marketing) and add the DNS records it
   gives: SPF (TXT), DKIM (TXT or CNAME), a return-path / bounce domain, and a DMARC record
   (`_dmarc.<domain>  TXT  "v=DMARC1; p=none; rua=mailto:<you>"`, tightened to `quarantine` once reports are clean).
2. **Cloudflare Worker** `worker/email`: fill in `[vars]` in `wrangler.toml` (EMAIL_FROM, COMPANY_NAME,
   COMPANY_ADDRESS, SUPABASE_URL, WORKER_URL) and set the secrets: `SUPABASE_SERVICE_ROLE_KEY`,
   `UNSUBSCRIBE_SECRET` (long random string; never change it, or old unsubscribe links stop working),
   `RESEND_API_KEY` + `RESEND_WEBHOOK_SECRET`, or `POSTMARK_SERVER_TOKEN` + `POSTMARK_WEBHOOK_AUTH`.
3. **Provider webhooks** pointing at the Worker (`/webhooks/resend` or `/webhooks/postmark`), see the Worker README.
4. **Supabase**: run `0006_email.sql`; set up custom SMTP and paste the auth templates (next section).
5. **Switch on**, in this order: `SENDING = "on"` with `EMAIL_PROVIDER = "log"` (logs only), check the logs; then the
   real provider; then `flags.emails = true` and `emailUrl` in `www/config.js`.

## Supabase auth emails (magic link, sign-up confirmation) through custom SMTP

Supabase's built-in email is for testing only (a few emails an hour). Point it at the same provider:

- Supabase dashboard: Authentication, Emails, SMTP settings (or Project settings, Authentication). Turn on custom
  SMTP. Sender email: the verified address (for example `hello@mail.<domain>`); sender name: Pawprentice.
  - Resend: host `smtp.resend.com`, port `465` (or `587`), username `resend`, password: a Resend API key (make a
    separate "sending only" key for this).
  - Postmark: host `smtp.postmarkapp.com`, port `587`, username and password: the Server API token. Messages go
    on the default transactional stream.
- Raise the auth email rate limit (Authentication, Rate limits) to suit, once custom SMTP is on.
- Templates (Authentication, Emails, Templates): paste `worker/email/auth-templates/magic_link.html` into "Magic
  Link" and `confirm_signup.html` into "Confirm signup", with the subjects from `auth-templates/subjects.txt`.
  They use Supabase's `{{ .ConfirmationURL }}` and `{{ .Token }}` (the app accepts the six-digit code too). To
  change the wording, edit `www/content/en/emails/auth_*.json`, then `npm run templates && npm run auth-templates`
  in `worker/email`, and paste again. They carry no unsubscribe link (they are not optional) and no tracking.

## Languages

Every email is i18n-ready: the wording lives in `www/content/<locale>/emails/*.json` with the same ids and review
fields as the rest of the content. A locale only needs the items it translates; anything missing falls back to
English item by item (`de-at` falls back to `de`, then `en`). The outbox row keeps the person's locale (from their
saved progress). After adding a locale: `npm run templates` in `worker/email`. German and Welsh have every email, as
drafts for the native reviewers (`docs/i18n/translation-gaps.md`); `npm run content:lint` fails if an email file or
item is missing in either. The waitlist confirmation is sent in
English for now (join.html is English only).

## GetResponse (not integrated)

Ross has a GetResponse account, but it belongs to another venture (GOE Wellness). **Do not use it for Pawprentice**:
the people on Pawprentice's lists consented to emails from Pawprentice, not from that business, and mixing the two
would make it unclear who the controller is. Nothing here talks to GetResponse.

If Pawprentice later opens **its own** GetResponse account for marketing broadcasts (newsletters), keep lifecycle,
service and invite emails in the Worker, and connect only marketing, one of two ways:

- **API** (GetResponse API v3, `https://api.getresponse.com/v3`, header `X-Auth-Token: api-key <key>`): a small
  scheduled job (for example a third cron in the email Worker) that adds contacts with `POST /contacts` (email,
  name, campaign id, a tag for the source) for rows where `email_preferences.marketing = true`, and removes or
  unsubscribes them when marketing turns false. Read GetResponse's unsubscribes back (its callbacks/webhooks, or
  by polling) and set `marketing = false` here, so both sides agree. Keep the key a Worker secret.
- **Zapier** (no code): a Supabase database webhook on `email_preferences` (insert or update) to "Webhooks by
  Zapier", then GetResponse "Create or update contact" when `marketing` is true, or "Unsubscribe" when false; and a
  second Zap from GetResponse's unsubscribe trigger back to the email Worker (`POST /prefs` needs a token, so add a
  small admin endpoint first). Zapier then becomes a processor (add it to step 20).

Either way: send only confirmed addresses with recorded consent, never suppressed ones, and use a separate
sending subdomain for broadcasts.
