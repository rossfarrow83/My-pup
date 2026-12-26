# Pilot surveys (`pilotSurveys` flag)

The closed pilot's entry and exit surveys, inside the app, so the pilot can measure how confidence changes and how
people answer the price questions (since December 2026: the monthly plan at $6.99 a month and +$3 a month for a second
person; before that the £15 Learner pass and the £25 Household pass) without a separate survey tool.
The questions are the research plan's own wording (`trial-run-business/pilot/research-plan.md`, "Entry survey" S1 to
S6 and "Exit survey" E1 to E14); only button labels are shortened. Part of the pilot kit (`docs/pilot.md`).

Code: `www/js/app/features/pilotsurveys/` (`questions.js` the questions and the answer rules, `store.js` what the phone
keeps and sends, `index.js` the offer, the form and the Me card, `style.js`), `www/js/admin/pilot-surveys.js` (the
Surveys section of the admin Pilot tab), `www/content/{en,de,cy}/strings-pilotsurveys.json`,
`supabase/migrations/0043_pilot_surveys.sql`. Tests: `tests/pilot-surveys.js` (browser, stand-ins) and
`supabase/tests/pilot_surveys_check.sql` (database rules and grants, run by `supabase/tests/run.sh`).

## Flag behaviour

- `pilotSurveys` is off in `www/config.js` and `core/flags.js`. It needs the `pilot` flag on too. With either off,
  nothing of this loads (the module is never fetched), nothing shows and nothing is kept or sent; the admin Pilot tab
  has no Surveys section and its CSV is as before. Remote flags (`core/remote-flags.js`) can only switch it off.
- With both on, only **pilot participants** see anything: someone whose account joined a pilot group, or, with
  accounts switched off, someone who opened a pilot link or typed a pilot code (the code kept on the phone). Nobody
  else sees an offer or a Me card.

## What participants see

- **Entry survey** (6 questions, about 5 minutes): offered once on the Road after the first run. "Not now" puts it
  away for good on the Road; it stays in Me (Community section, "Pilot surveys") to start at any time.
- **Exit survey** (14 questions, about 10 minutes): offered on the Road from day 26 of the pilot (day 1 is the day the
  code was redeemed: the join date from the account, or with accounts off the first day the survey kit saw the code),
  or as soon as the course is finished (all three test parts passed and the trial done), whichever comes first. Set
  the day with `pilotExitDay` in `www/config.js` (1 to 365; 26 by default). Before then Me says when it opens.
- **The form**: one question a page; radio groups are fieldsets whose legend starts "Question 3 of 14"; the two
  confidence grids (S6, E6) and E4 put each topic in its own fieldset on one page. Back, Next (Finish on the last),
  Skip on every question (it clears that answer), Close keeps everything. Each answer is saved on the phone as it is
  chosen, so a reload or coming back later carries on where they stopped. Free text is always optional, up to 1,000
  characters with a live counter. The price questions (E8 to E10) carry "This is a question, not an offer". Works at
  320 px, keyboard only (Tab, Space, arrows, Enter; focus moves to each new question), with a screen reader, in dark
  mode and with reduced motion.
- **Me**: each survey's state (not started, on question n, finished and whether sent), Start or Carry on, **Export my
  answers** (a JSON file: choices, free text apart, the E14 answer as its own field) and **Delete my answers** (also
  from the account, if they were sent).

## Where answers go

- **On the phone** (`localStorage` `trialrun.pilotsurveys.v1`) always, as they are given.
- **With accounts configured** and the person signed in, Finish sends one row to `pilot_survey_responses` (0043):
  choices in `answers`, free text in `free_text`, E14 in `quote_consent` (exit survey only). The server sets the account
  and pilot group; the row is checked against the questions (no made-up options, no free text among the choices,
  1,000 characters at most); one row per person per survey; rows cannot be changed, only deleted by their owner. If
  sending fails it is tried again when they sign in or come back online. Only people in a pilot group can send.
- **Without accounts** nothing is sent; Export my answers gives them a file to send to the pilot team. The admin
  console imports nothing.
- **Usage statistics** (only with consent, through the usual module): `survey_shown`, `survey_started`,
  `survey_completed`, each with the survey id and its question count only. Never an answer or anything typed.
- **Retention**: rows older than 12 months are deleted when the next answers are sent (`pilot_survey_purge()`; an
  assumption, legal item P140), and by the item `pilot_surveys` of the nightly `trialrun-retention` job from 0045 (`docs/retention.md`; deleting waits for decision D10). Deleting the account deletes them; Download my data includes them.

## The admin console (Pilot tab, Surveys)

Admins only (moderators get nothing). Opening it is recorded in the audit log. Shows: entry and exit surveys done,
people who did both, how many said yes to quotes; completion per pilot group against who joined; confidence before
and after per topic (S6 against E6, only people who answered that topic in both, paired by a respondent number that
is the same person within one view, never the account), with how many rose; the E8, E9 and E10 answers with skips
apart; and the languages answered in, as counts per pilot group. Since 0049 (`docs/security-review-2.md`)
`admin_pilot_surveys()` gives each answer the **day** it was started and finished (`started_on`, `completed_on`, UTC),
never the time, and no answer carries its language (`locales` gives counts per group instead): in a group of a handful
of people a time or a Welsh answer could point at one person. **Download answers CSV** has the choices only (no free
text, no language; the day finished; a "wrote_text" yes or no), needs a reason and is logged. **Show quotes** needs a reason, is logged with the number of rows, and returns free text only from exit
surveys whose E14 answer is yes; those can then be downloaded as their own CSV (also logged). An admin's session
cannot read the table itself (since 0048, `docs/security-review-2.md` #32): everything an admin sees comes through
these functions, so free text is never read in bulk or without a record.

The weekly report (`admin_pilot_report()`, the Pilot tab and its CSV) gains each group's entry, exit and both counts
and those of the last 7 days, under `surveys` (the CSV rows appear only with the flag on).

## Owner steps

1. Run `supabase/migrations/0043_pilot_surveys.sql` (after 0018 and 0042).
2. Have the lawyer review P139 to P142 (`docs/legal-review-list.md`) and the draft privacy paragraph
   (`www/privacy.html`, "Pilot surveys"); settle the retention period (P140).
3. Have the German and Welsh survey wording reviewed by native speakers (`docs/i18n/translation-gaps.md`).
4. Switch on: `pilot: true` and `pilotSurveys: true` in `www/config.js`; optionally set `pilotExitDay`.
5. Update the pilot playbook (business repo), which today says surveys run outside the app.

## Needs review

- Legal: consent wording and lawful basis (P139), retention (P140), quoting (P141), price questions (P142).
- Research: confirm the topic names (S6/E6) and part names (E4) shortened from the plan's table rows, and that S2's
  "how many days ago" is asked as an optional number.
- Translation: German and Welsh are drafts.
