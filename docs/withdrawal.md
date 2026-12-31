# The EU withdrawal function

**Draft for legal review (P173 to P175). Off as shipped.** People in an EU market who subscribed on the website can
withdraw from the contract in the app, without signing in, in two steps, and get an acknowledgement by email with the
date and time their withdrawal was received. It replaces the placeholder page behind "Withdraw from contract here"
(`docs/payments.md`).

## The requirement, and what this is built to

The rule is Article 11a of the Consumer Rights Directive 2011/83/EU, added by Directive (EU) 2023/2673 (financial
services contracts concluded at a distance), which applies from **19 June 2026**. The official text is on EUR-Lex:
<https://eur-lex.europa.eu/eli/dir/2023/2673/oj> (CELEX 32023L2673).

**The article text could not be fetched while building this.** This session's network does not allow
`eur-lex.europa.eu` (or `lawplayer.com`, which republishes it), so nothing below is quoted from the article. To check
it, allow `eur-lex.europa.eu` in the environment's network settings, or read it in a browser, and compare it with the
list below before P173 is closed. What follows is the shape described consistently by these secondary sources (law
firm and vendor summaries, read through a web search in December 2026), and is an **assumption** until checked:

- Hogan Lovells: <https://www.hoganlovells.com/en/publications/eu-consumer-protection-law-update-new-mandatory-withdrawal-button-what-online-traders-need-to-know>
- K&L Gates: <https://www.klgates.com/thought-leadership/New-EU-Withdrawal-Button-Requirement-Practical-Implications-and-Recommendations-for-US-and-Global-Online-Sellers-7-8-2026>
- Greenberg Traurig: <https://www.gtlaw.com/en/insights/2026/5/eu-consumer-law-new-withdrawal-button-requirements-for-online-contracts>
- CMS: <https://cms.law/en/ita/publication/distance-contracts-obligation-of-a-new-digital-function-for-exercising-the-right-of-withdrawal>
- iubenda: <https://www.iubenda.com/en/blog/online-withdrawal-function-eu-directive-2023-2673/>
- Chambers: <https://chambers.com/articles/three-months-into-the-eu-withdrawal-button-regime-operational-impacts-for-online-traders>
- ECIJA: <https://www.ecija.com/en/news-and-insights/nuevas-reglas-de-la-ue-relativas-al-desistimiento-en-los-contratos-celebrados-a-traves-de-interfaces-en-linea/>
- WooCommerce: <https://woocommerce.com/fr/posts/eu-withdrawal-link-requirement/>

| What the sources describe (assumption until checked against the article) | How it is built here |
|---|---|
| For distance contracts concluded through an online interface, the trader provides a **withdrawal function** on that interface | The `withdraw` screen of the app (the website and the installed web app), reached from a link on the paywall and the "Your plan" card in Me |
| It is labelled **"withdraw from contract here"** or an unambiguous equivalent, easily legible, prominent | The links say "Withdraw from contract here" (`payments.withdraw_link`, unchanged); German „Vertrag hier widerrufen“ |
| It is available **throughout the withdrawal period** | For an EU market or a subscription bought in one, the link is shown whenever payments are on, whether or not the person has a plan, also after the 14 days (a late statement is still recorded; see below). It needs no sign-in |
| It lets the consumer give (or confirm) their **name**, **details identifying the contract**, and the **electronic means** for the acknowledgement | Step 1: name, email address, which plan; the subscription bought on this device (its Checkout session) and, signed in, the account are sent with it and said to be |
| Then a **confirmation function**, labelled "confirm withdrawal" or similar (the exact required words are not confirmed) | Step 2: a summary of what will be sent and a button "Confirm withdrawal here" (German „Widerruf bestätigen“). Nothing is sent before it is pressed |
| After confirming, the trader **acknowledges receipt on a durable medium without undue delay**, with the content of the statement and the **date and time** it was received | The database records the time received when the statement arrives and queues an email (`withdrawal_ack`) with the name, address, plan, reference and the date and time (UTC). The screen shows the same at once |

Not covered by the function, as described by the sources: the consumer may still withdraw by any other clear
statement (the receipt email reply route stays in the wording for when the function is not connected).

## Digital content, immediate performance and the loss of the right

The checkout already records the consent and acknowledgement: the paywall's tick box (not pre-ticked, `waiver_eu`)
asks to start the plan straight away and says the right of withdrawal is lost once it starts; the payments Worker
refuses a checkout without it and stores the wording's version, the time and the text on the Stripe subscription
(`consent`, `consent_at`, `consent_text`; `worker/payments/src/consent.ts`). The withdrawal function reads that
record (`waiver_recorded`, `consent_version` in the table) but **does not decide** what it means. Whether the monthly
plan is digital content (the right is lost once supply starts with that consent) or a digital service (the right stays,
and a proportionate amount is owed for what was supplied), whether a confirmation of the consent was given on a
durable medium, and what follows for refunds is P174. Until then:

- a statement within 14 days of the subscription starting ends it at once, and any refund is left to a person
  (`refund` "review"), unless the owner sets `WITHDRAWAL_REFUND` (below);
- a statement after that is treated as the ordinary cancelling the paywall promises: the subscription ends at the end
  of the month paid for, with no refund (an **assumption**, P174);
- the form says "If you asked us to start your plan straight away ... you may no longer have that
  right. You can still send this".

## How it works

1. **Withdraw from contract here** (app, `features/withdrawal/index.js`): name (letters and a little punctuation;
   no digits, links or markup, since it goes into an email to the address given), email address, plan. The checks
   are said next to each field and tied to it, focus goes to the first problem.
2. **Confirm withdrawal here**: a summary, "Confirm withdrawal here" and "Change details". One request id per
   statement, so a double tap or a retry after a failure records one statement.
3. `POST /withdraw` on the payments Worker (`worker/payments/src/withdrawal.ts`), rate limited like `/gift`:
   - `withdrawal_record` (0056) stores the statement with `received_at` from the database clock and queues the
     acknowledgement (due a minute later, so the outcome below is in it);
   - it finds the subscription only from proof of ownership: the device's Checkout session (the same proof `/portal`
     accepts) or the signed-in account's own website plan. **An email address alone never ends a subscription**: such
     a statement is recorded as `not_found` for a person;
   - it ends it in Stripe (`DELETE /v1/subscriptions/:id`; after 14 days `cancel_at_period_end`); Stripe's
     `customer.subscription.deleted` webhook then ends the plan's row as before;
   - refunds only as `WITHDRAWAL_REFUND` says: `off` (as shipped) never refunds here; `full` refunds the latest paid
     invoice; `no_waiver` refunds it only when no consent to start at once was recorded. **Which one to use is P174.**
   - `withdrawal_settle` stores the outcome once; the answer has the reference (`W-` and 8 characters), the time
     received and the outcome.
4. The screen says when it was received (in the person's time zone), the reference, what happened, any refund state
   and that the acknowledgement is on its way. Nothing is kept on the device. Nothing goes to analytics.
5. The email Worker sends `withdrawal_ack` (a service email: no consent needed, no unsubscribe link) in the language
   the statement was sent in, with the time in UTC. **Nothing is sent while the email Worker's `SENDING` is off**, and,
   as for every email, nothing goes to a suppressed address (P173).

Store purchases (iPhone, Android) are not covered: the store sells those, and the app build for the stores says so and
does not add the links.

## Flags and settings

| Setting | Where | As shipped | Effect |
|---|---|---|---|
| `withdrawalButton` | `www/config.js` flags, `core/flags.js` | `false` | Needs `payments` too. Off: nothing is fetched (module, stylesheet, wording), `#withdraw` shows the placeholder exactly as before, no links are added. Remote flags can only switch it off |
| `payments` | `www/config.js` | `false` | Off: no paywall, no `withdraw` screen at all |
| `WITHDRAWAL` | `worker/payments/wrangler.toml` | `"off"` | Off: `/withdraw` answers 404 |
| `WITHDRAWAL_REFUND` | `worker/payments/wrangler.toml` | `"off"` | `off`, `full` or `no_waiver` (above) |
| `SENDING` | `worker/email/wrangler.toml` | `"off"` | Off: acknowledgements wait in the outbox (they expire after 7 days) |

## Owner steps (in order)

1. Have the lawyer answer P173 to P175, and a German lawyer check the German labels and email (they are drafts; the
   Welsh is a draft for the native-speaker reviewer). Check the article text on EUR-Lex against the table above.
2. Run `supabase/migrations/0056_withdrawal.sql` in the Supabase SQL editor (after the earlier migrations).
3. Deploy the email Worker with the new template (`cd worker/email && npm run templates && npm run deploy`).
   **Before the button goes live, `SENDING` must be on** (or acknowledgements sent by hand): the acknowledgement is
   the legal requirement, not an extra.
4. Payments Worker: set `WITHDRAWAL = "on"` and the refund mode the lawyer chose in `wrangler.toml`, deploy, and try
   it in Stripe test mode first (a test subscription, then the function, then check Stripe and the table).
5. Turn on `withdrawalButton` (with `payments`) in `www/config.js` and release.
6. Mention the function in the terms' withdrawal section (lawyer's wording).
7. Look at the table regularly (Supabase, Table Editor, `withdrawal_requests`): rows with `outcome` `not_found`,
   `cancel_failed` or `received`, or `refund` `review` or `refund_failed`, and no `handled_at`, need a person. End the
   subscription or refund in Stripe, reply to the person, then set `handled_at` and a short `handled_note` (no
   personal details in the note).
8. Decide how long statements are kept (P175) and set it in the retention inventory.

## Data

`public.withdrawal_requests` (0056): request id, received time, name, email address, plan, language, signed in or
not, the Checkout session and subscription ids, outcome, whether within 14 days, whether a waiver was recorded and its
version, refund state and Stripe refund id, test mode, handled time and note. No link to the account on purpose: the
record is evidence of a legal statement and is kept if the account is deleted (P175). Row-level security on with no
policies: only the payments Worker (service role) reads it and writes it, and only through the two functions; staff can
set only `handled_at` and `handled_note`. The acknowledgement reads it at sending time; no email preference row is made
for the address. Retention: in the inventory with no period set (`unset`, P175).

## What needs review

- **P173** the function and its wording: labels (English and German), what is asked, the summary, the confirmation,
  the result screen, the acknowledgement email (content, UTC time, sent from the outbox about a minute later,
  nothing to suppressed addresses), and the article text itself.
- **P174** refunds and the waiver: digital content or digital service, what the recorded consent means, the refund
  mode, statements after 14 days ending at the end of the month paid for, proportionate payment.
- **P175** keeping statements: how long, kept after account deletion, whether "Download my data" should include
  them (it does not now: no link to the account), the privacy notice.

## Tests

- `worker/payments/test/withdrawal.test.ts` (vitest, stand-in Stripe and Supabase): route off, validation, rate
  limit, matching by device and by account, an email alone never cancels, within, on and after day 14, already
  ended, foreign or gift sessions, Stripe or database failing, repeats and crash-retry, the three refund modes, logs
  without personal data.
- `worker/email/test/withdrawal.test.ts`: category and policy, the email's content in en, de and cy, outcomes and
  refunds, refusing wrong shapes and names that could carry a message, nothing sent while `SENDING` is off.
- `supabase/tests/withdrawal_check.sql`: row-level security and grants, one statement per request id, refusals,
  settling once, the acknowledgement queued and claimed with the right details, suppression, retention row.
- `tests/withdrawal.js` (Playwright, stand-in Worker): flag off (nothing fetched, placeholder unchanged), the two
  steps, errors, device and account, offline and failure, keyboard, 320 px, light and dark with axe, German and Welsh.
