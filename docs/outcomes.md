# Outcome check-ins: what they measure and how to read them

Plan item C5. Behind the `checkins` flag, **off**. The consent wording needs a lawyer's review first
(`docs/legal-review-list.md`, OC01 to OC10), so the flag can only be switched on by a release, never remotely
(`REMOTE_POLICY` in `www/js/app/core/remote-flags.js`).

This note says what the check-ins ask, how the numbers in the admin console are worked out, and what they can and
cannot support. It contains no results: there are none yet.

## What is asked, and when

People who agree are asked six optional questions **1, 6 and 12 months** after their puppy or kitten came home. If they
give no date, the months count from the day their certificate was issued. The companion ("Puppy's here") supplies
the date: the check-ins read the arrival day from its record on the phone (`trialrun.companion.v1`, read only, same
species), and also accept a `tr:puppy-arrived` event (`{ detail: { date: "YYYY-MM-DD" } }`). The person can change it
in Me.

| Measure | Question (dog wording; kitten wording in `strings-checkins.json`) | Answers |
|---|---|---|
| `still_have` | Do you still have your dog? | yes, no |
| `not_kept_reason` | What happened? (only if "no") | rehomed (by the owner), returned (to the breeder or a rescue), died, other |
| `vet_registered` | Is your dog registered with a vet? | yes, not yet, no |
| `insured` | Is your dog insured? | yes, no, not sure |
| `microchip_ok` | Are your dog's microchip details up to date (your address and phone number)? | yes, no, not sure |
| `behaviour` | Have you had any of these with your dog? | any of 12 problems (dogs) or 9 (cats), or "none of these" |
| `confidence` | How confident do you feel looking after your dog right now? | 0 to 10 |

Every question can be left blank, and a whole check-in can be skipped (recorded as a skip with no answers). When the
answer to the first question is "no", questions 2 to 5 are not asked and are not stored. Each check-in takes under 2
minutes.

A check-in's card shows from its day until the next one's (the 12-month card for 3 months). A check-in that is
missed is not asked later. "Not now" brings the card back after a week. There are no push notifications for
check-ins; there is one email per check-in only for people who ticked "Email me when a check-in is ready".

## Who is counted

Only answers from people who **agreed** and were **signed in** reach the server. Without an account the answers stay
on the phone and are never sent (the wording says so); they are not in any report.

So every figure describes **people who chose to answer**, not everyone who took the course, and not owners in general.

## Definitions (admin console: Insights, Outcomes; `admin_checkin_outcomes()` in 0024)

For each wave (1, 6, 12 months), and each species when that is safe:

- **Taking part, check-in due** (`due`): enrolled people whose check-in day for this wave has come.
- **Answered** (`answered`): people who saved this check-in, not counting skips. All the shares below are out of this.
- **Skipped** (`skipped`): people who chose "Skip this check-in".
- **Still have the animal**: counts of yes, no and not answered, out of everyone who answered.
- **If not, what happened**: out of those who said no.
- **Vet, insurance, microchip**: out of those who still have the animal and answered the check-in. A blank answer
  counts in none of the options, so the options can add up to less than the total.
- **Behaviour problems**: each problem's count, out of those who answered that question (`behaviour_answered`).
  People can tick several, so the counts add up to more than the total.
- **Confidence**: the number of answers, the median and the mean (one decimal place).
- **Not answering** a wave is not the same as skipping it. Neither is a "no".

Response rate for a wave = answered / due. Retention at 12 months = still have (yes) / answered, among those who
answered at 12 months. These are not the same people as at 1 month.

## The minimum group size

No number is shown for a group with **fewer than 10 answers** (`checkin_min_group()`). The whole group is returned as
"suppressed", with no counts, including the zero ones. Species are shown separately only when each species is either
absent or has at least 10 answers. Otherwise "both together" minus "dogs" would reveal the cats. The number taking
part is hidden below 10 too.

Partners (`partner_checkin_outcomes(org)`) get the same totals for their own group only. These count only people who
share their progress with that partner, both species together, with the same minimum. The partner portal does not
show them yet.

The CSV download holds the same counts and nothing else, with formula-safe cells, and each download is recorded in the
audit log.

## How to read the numbers

- **Response bias.** People who agree to check-ins, sign in and answer are likely to differ from those who do not.
  They may be more engaged, more organised and more confident. People whose animal has gone, or who are struggling, may
  be less likely to answer. Any rate here may be better than the truth. Report the response rate next to every figure.
- **Attrition.** Fewer people will reach and answer the 6- and 12-month waves. Comparing waves compares different
  groups, so do not read a change between waves as change over time for the same people, unless the analysis is
  limited to people who answered both.
- **Self-report.** Answers are what people say. Nobody checks vet registration, insurance or microchip records.
  "Behaviour problems" is the owner's judgement, not a diagnosis.
- **No causal claims.** There is no comparison group. These figures cannot show that the course caused any outcome.
  A high retention rate among people who did the course does not mean the course raised retention. Do not write
  "Pawprentice reduces relinquishment" or similar.
- **Small numbers.** Even above the minimum, a group of 10 to 30 gives wide uncertainty. Show counts with percentages,
  and do not quote a percentage without its denominator.
- **Timing.** The months count from the arrival date when given, otherwise from the certificate. The certificate can
  come weeks or months before the animal does, or the animal may never come.
- **Kittens and puppies** differ (lifespan, insurance norms, behaviour list), so compare species with care.

## What comparison data would need

To say anything about the course's effect, we would need, at least:

- **A comparison group**, for example people who started the course but did not finish it, or a randomised waiting
  list in a partner pilot. Each needs its own consent and ethics thinking.
- **External baselines**, quoted with their source and method. Examples are published figures on relinquishment, vet
  registration, insurance and microchip compliance (such as the PDSA Animal Wellbeing (PAW) report, or rescue intake
  data). They must never be mixed into our tables as if they were the same measure.
- **Pre-registered measures and waves**, fixed before looking at the data, with the response rate and the
  characteristics of people who answer reported alongside.

## Where it lives

| Part | Where |
|---|---|
| App | `www/js/app/features/checkins/` (`model.js`: storage on the phone under `trialrun.checkins.v1`, dates, server calls; `index.js`: offer, consent, due cards, questions, Me), `css/checkins.css`, `content/*/strings-checkins.json` |
| Database | `supabase/migrations/0024_checkins.sql`: `checkin_enrolments`, `checkin_consents` (the exact wording of every yes, change and stop), `checkin_answers`; row-level security (own rows only; staff never read rows); `checkin_enrol`, `checkin_submit`, `checkin_set_emails`, `checkin_withdraw`, `checkin_mine`; reports `admin_checkin_outcomes`, `admin_checkin_export`, `partner_checkin_outcomes`; the "checkins" section of Download my data; retention item `checkin_answers` (off) |
| Email | template `checkin_due` (category `checkins`), queued by `checkin_requeue`; one-click unsubscribe `c=checkins` calls `checkin_emails_off` (`worker/email`) |
| Admin | `www/js/admin/outcomes.js`, under Insights (admins only, with the flag) |
| Tests | `tests/checkins.js`, `supabase/tests/checkins_check.sql`, `worker/email/test/checkins.test.ts` |
