# Insurer hand-off: "Thinking about pet insurance?"

> **LEGAL REVIEW REQUIRED BEFORE THIS IS SWITCHED ON.**
> Introducing people to an insurer in return for a fee may be a **regulated activity** under the Financial Services
> and Markets Act 2000. Pawprentice is not authorised by the FCA. The feature is built, tested and **off**
> (`flags.insurer = false`, `INSURER_LEADS = "off"`, `partners_insurers` and `www/data/insurers.json` empty). Do not
> add an insurer, sign a referral agreement or turn anything on until a regulatory lawyer has answered the questions
> below in writing.

## What is built

| Part | Where |
|---|---|
| Neutral guide (legal requirement where you live, four types of cover, what to check, independent links) | `www/js/app/features/insurer.js`, `www/content/en/insurer.json`, MoneyHelper / NAIC links from `www/data/local-links.json` |
| Where it appears | a card on stop 10 of the Road ("Not now" hides it), one button on the Pass screen once passed (`certificate.js`, flagged), the "Shared with insurers" card in Me |
| Partner list (ships empty) | `www/data/insurers.json` (app) and `partners_insurers` (database); an offer shows only when both list the insurer, for the person's place, and `insurerUrl` is set |
| Offer card | labelled first, in its own bar: "Paid partnership — we may earn a fee"; says the insurer may pay a fee and that this does not change the price or the guide; shows the insurer's FCA number |
| Consent | an unticked box with the exact sentence (`insurer.consent_wording`): it names the insurer, the five fields (first name, email, puppy's age, breed, postcode district) and the fee. The button stays disabled until it is ticked, and the code refuses to send without the tick |
| Worker | `worker/insurer`: refuses anything without that exact wording and version for an active insurer; stores consent append-only (wording, version, fields, time; the address only as a hash); forwards through an adapter (`api` or `email`, no real insurer); records the referral for fee reconciliation; CSV of referrals by month (no personal data) |
| Withdrawal | Me, "Withdraw consent": a new consent row (granted = false), the lead details deleted, the referral marked withdrawn, the insurer told (retried until it succeeds). Works even with the feature off |
| Data | `supabase/migrations/0007_insurer.sql`; checks in `supabase/tests/insurer_check.sql`. Lead details deleted 30 days after delivery (7 if never delivered) |
| Tests | `worker/insurer/test` (vitest), `tests/engage.js` (neutral first, empty list = no offer, consent capture, withdrawal, flag off = no change) |

What it never does: say or imply that insurance is required for the course or the certificate; say or imply that
the certificate changes what insurance costs (the research found no UK insurer that prices on owner education). An
insurer's own statement about the certificate can be shown only if the insurer confirms it **in writing**: record
the date and exact sentence in `partners_insurers.certificate_confirmed_at` / `certificate_wording` and in
`www/data/insurers.json` (`certificate_wording`), and keep the letter with the agreement.

## 1. FCA: is introducing a regulated activity? (for the lawyer)

- Arranging (bringing about) deals in insurance (RAO article 25(1)) and making arrangements with a view to
  transactions (article 25(2)) are regulated activities when done by way of business. Passing a named, qualified
  lead to an insurer for a fee could fall under article 25(2). See PERG 5 (insurance distribution).
- Possible ways to do it lawfully, to compare:
  1. **An exclusion** applies (for example article 33, introducing, or article 72C, information given on an
     incidental basis). Since the Insurance Distribution Directive several exclusions no longer apply to insurance,
     or apply more narrowly; the lawyer must confirm whether any covers a referral that includes the person's
     details and is paid for.
  2. **Introducer appointed representative (IAR)** of the insurer (or of an authorised broker): the principal
     takes regulatory responsibility; Pawprentice's activity is limited to effecting introductions and distributing
     non-real-time financial promotions approved by the principal. Requires a written appointment and the
     principal adding Pawprentice to the FCA register.
  3. **Appointed representative** (full AR) of the insurer or a broker: more activities allowed, more obligations.
  4. **Own FCA authorisation**: unlikely to be proportionate.
- **Financial promotions**: the offer card is probably a financial promotion. General insurance is usually not a
  "controlled investment", so the financial promotion restriction may not bite, but this must be confirmed, along
  with whether the insurer must approve the wording.
- **The insurer's side**: ICOBS, the Consumer Duty and its fair value assessment apply to the insurer and its
  distribution chain; expect the insurer to ask for distribution information (target market, how the card works,
  what is said). The neutral guide should stay independent of any partner.
- Questions to answer in writing:
  1. Which route (exclusion, IAR, AR) applies, and what must be in the agreement?
  2. May the card show the insurer's name, FCA number and the fee statement as worded?
  3. Must the insurer approve the card and the consent sentence?
  4. Does anything change if Pawprentice receives a fee per lead rather than per policy?
  5. Does the guide (types of cover, what to check) count as advice? It is written as general information.

## 2. Advertising and consumer law (ASA / CMA)

- **CAP Code rule 2.1** (and the ASA's guidance on affiliate marketing): marketing must be obviously identifiable. The label
  "Paid partnership — we may earn a fee" is the first thing in the offer card, in a solid bar, and the card comes
  only after the neutral guide.
- **CMA / Digital Markets, Competition and Consumers Act 2024**: not disclosing a commercial relationship can be an
  unfair commercial practice. The fee is stated next to the offer and again in the consent sentence.
- The guide must not steer: it names no insurer, links only to independent sources (MoneyHelper in the UK, NAIC
  in the US), and says to compare policies.

## 3. Data protection (UK GDPR, PECR)

- **Explicit, separate opt-in** (business checklist step 16; the ICO's £400,000 fine against Bounty in 2019 for
  sharing data without valid consent). The consent is separate from everything else, unticked, specific (one named
  insurer, five named fields), informed (the fee), recorded with the exact wording, version and time, and as easy
  to withdraw (one button in Me) as to give.
- **DPIA before any lead is shared** (business checklist step 20). Points to cover: lawful basis (consent, Art.
  6(1)(a)); data minimisation (postcode district only, never a full postcode; puppy's age in weeks; breed from the
  course); retention (30 days after delivery here; the insurer becomes a separate controller for its copy, so the
  agreement must cover its retention and withdrawal handling); security of delivery (HTTPS API with a per-insurer
  key, or email: prefer the API).
- **Controller-to-controller agreement** with each insurer: purpose limited to contacting the person about pet
  insurance; no onward sharing; acting on withdrawal notices; deleting on request; breach notification.
- **PECR**: the insurer emailing the person is the insurer's marketing; ICO guidance says consent for third-party
  marketing must name the organisation, which the sentence does. The insurer must still identify itself and offer
  an opt-out in every message.
- Privacy notice: add the insurer hand-off (who, what, why, how long, how to withdraw).

## 4. Revenue (unconfirmed)

Insurer referral fees are an **unconfirmed** revenue stream (business checklist; research: insurers pay breeders
and charities at the moment of acquisition, but no per-lead price was found). The `insurer_referrals` table holds,
per lead and without personal data, when it was passed on, the insurer's reference, withdrawal, and fee status
(`unreconciled`, `payable`, `paid`, `not_payable`, `disputed`) and amount, for checking against the insurer's
statements. `GET /admin/referrals?month=YYYY-MM` (admin token) exports them as CSV.

## 5. Turning it on (only after sections 1 to 3 are signed off)

1. Signed agreement (and IAR/AR appointment if that is the route); DPIA done; privacy notice updated.
2. Run `0007_insurer.sql`. Add the insurer in the Supabase dashboard (`partners_insurers`, `active = false`):
   id, name, FCA number, places, delivery (`api` + endpoint, or `email` + leads address), fee terms, agreement
   reference.
3. Deploy `worker/insurer` with its secrets (`wrangler.toml`), and the insurer's API key in `INSURER_KEYS`.
4. Add the same id, name, FCA number and places to `www/data/insurers.json`; set `insurerUrl` in `www/config.js`.
5. Test end to end with the insurer's test endpoint; then `active = true`, `INSURER_LEADS = "on"`,
   `flags.insurer = true`.
6. Changing the consent sentence: change `insurer.consent_wording`, bump `CONSENT_VERSION` in both
   `worker/insurer/src/index.ts` and `www/js/app/features/insurer.js`, and deploy the Worker first. Translations of
   the sentence are not accepted by the Worker yet (it checks the English); add them together with the Worker's
   check when another language needs the offer.
