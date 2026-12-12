# Expert Q&A board (draft, for a moderated pilot)

Questions from people getting a puppy, answered by vets, trainers and behaviourists whom an admin has checked by
hand. Built and **off** (the `expertQA` flag). There are no private messages anywhere: nobody can contact anyone
through the board, and experts cannot link to their business except one link to their own approved directory listing.

| Part | Where |
| --- | --- |
| Database: tables, rules, limits, the screen, moderation, experts, reports, retention, download and delete | `supabase/migrations/0036_expert_qa.sql`, checked by `supabase/tests/expert_qa_check.sql` |
| The emergency and health rules (one copy, shared with the AI helper) | `www/js/app/features/qa/screen.js`, imported by `worker/ask/src/safety.ts`; the database copy in 0036 is generated from it |
| App: text rules (the app's copy of the database's) | `www/js/app/features/qa/rules.js` |
| App: the board, a question, asking, My questions, the expert area | `www/js/app/features/qa/index.js` (views `qa`, `qaq`, `qaask`, `qamine`, `qaexpert`; links `#qa=<id>`) |
| Admin console: Q&A tab; Q&A reports in Reports | `www/js/admin/qa.js`; `reportHtml` and `r-hide-qa` in `www/js/admin/console.js` |
| Wording | `www/content/{en,de,cy}/strings-qa.json` (de and cy are drafts; `docs/i18n/`) |
| Browser test | `tests/expert-qa.js` (stand-in database; also in `tests/a11y.js`) |

## What it does

**Reading.** Learn gets an "Ask an expert" card under Practice questions. The board lists published questions,
newest first, 20 at a time, by topic (a fixed list) with a search (2 to 60 characters, matched in the title and
details). Anyone can read it, signed in or not (the database functions `qa_board` and `qa_question` are the only ones
the public key may call). The person who asked is never shown, to anyone, and neither is any account id or email.

**Answers and badges.** Each answer shows the expert's name and profession, "Verified on <date>" (or "their re-check
is overdue"), the accepted body for trainers and behaviourists, their declared interests ("none", or what they are),
and at most one link: their own directory listing, only while it is approved and in date (`rel="noopener noreferrer
nofollow"`). Every answer carries "General information, not a substitute for your vet." Answers are ordered by
helpful votes.

**Asking** needs an account and the same "I am 18 or over" step as meet-ups (`profiles.adult_confirmed`). Title (10 to
120 characters), details (20 to 2000), topic, puppy age band. No photos in v1. Before anything is sent:

1. **Personal data:** phone numbers, email addresses, links and bare web addresses, street addresses, "Flat 3", full
   UK postcodes; "message me", "DM me", "my number", "find me on", @handles, "my name is" (and a few German forms).
   Refused in the app (`rules.js`) and again in the database (`qa_contact_details`, `qa_personal_data`, a table
   check), plus the word filter. Unlike meet-ups, "my house" and "my home" are allowed (every second puppy question
   has one).
2. **The emergency and health screen** (`screen.js`, the AI helper's own phrase lists, moved there unchanged from
   `worker/ask/src/safety.ts`). If the text looks like an emergency (something toxic eaten, collapse, breathing,
   choking, bloat, heatstroke, seizures, road accidents, heavy bleeding), the app shows "Phone your vet now" with
   no way to post; the database refuses it too (`health_emergency`). If it looks like a health question (vomiting,
   diarrhoea, limping, not eating, coughing, itching, lumps, worms and fleas, doses), it needs the tick "I understand
   the answers are not a diagnosis and I will ask my vet", and is marked as a health question on the board.
3. **Rate limits** (database, `qa_settings`): 3 questions a day, 10 a week, 3 waiting at once.

**Pre-moderation.** Every question waits for a moderator before anyone else sees it; a moderator alert is queued
(0010, kind `qa`; the email counts it in the total). The asker sees it in **My questions** as "Waiting for a
moderator", then "On the board", "Not published" (with the category the moderator chose) or "Taken off the board".
They can delete a question (with its answers) behind a confirm step, except while a report about it is open.

**Experts' answers publish at once** and can be hidden by a moderator. One answer per expert per question, 20 to
3000 characters, no links or contact details at all, no "book with me", "visit my website", "discount code" and the
like (`qa_self_promotion`), 40 a day. An expert cannot answer their own question or vote for their own answer.

**Helpful votes** from signed-in adults; a toggle (`aria-pressed`), no downvotes, 200 a day.

**Reports** on the question and on every answer: a reason from the list (including "The advice could harm a
puppy", `harmful_advice`, new in 0036) and an optional note. They go into the shared reports queue (kind `qa`, about
the expert or the asker) with a moderator alert. Signed out, Report opens the support form with the item named.

## The experts

An admin grants the role in the Q&A tab (**Add an expert**) after checking by hand. Nothing is looked up
automatically and no register is called.

- **Vets:** check the RCVS register of veterinary surgeons by hand (name, registration number, practice town) and
  write down what you checked and when. The registration number is recorded.
- **Trainers and behaviourists:** a membership body from the directory's accepted list (`directory_bodies`, admins
  edit it in the Directory tab; it starts empty, and which bodies to accept is for the owner and a lawyer). Confirm
  membership with the body or its public register, and write down how.
- **Evidence** (10 to 2000 characters), **Verified on** (today or up to 90 days ago) and **Re-check by** (default 12
  months, `qa_settings.recheck_months_default`; at most 24) are required. Past the re-check date the badge says the
  re-check is overdue and they cannot answer until **Record a re-check**.
- **The one link:** the reference of their own approved, in-date directory listing (`D` and 7 characters). Shown only
  while the listing stays approved and in date.
- **Conflicts of interest:** the expert declares them in the app's Expert area before a first answer ("nothing to
  declare", or what: paid work or sponsorship from food, product or insurance companies, a business they own or work
  for that sells to puppy owners). Shown with every answer.
- **Suspend** hides their answers until reinstated; **Revoke** (typed `REVOKE`) is permanent: to bring them back, add
  them again with new evidence. Every grant, re-check, link change and status change is in the audit log with the
  reason and the evidence.

## Moderator procedures

The admin console's **Q&A** tab (moderators and admins, with `flags.expertQA` on): Waiting for a moderator (oldest
first), Reported, On the board, Hidden (30 days), Rejected (30 days); admins also get **Experts** and the **Q&A audit
log**. Response target: 24 hours, as for Reports (`docs/moderation-policy.md` section 3).

- **Approve** general puppy questions. **Reject** with a category the asker sees: personal or contact details (they can
  ask again without them), urgent or needs a vet to examine (they are told to phone their vet), not a question about a
  puppy, a duplicate, breaks the rules, something else. The reason you type is staff only.
- Each card shows the screen's result ("Screen: emergency words" should be rare, as the app does not send those: if
  it still describes an emergency, reject as urgent), word filter hits, and the asker's context (first name, account
  age, sanctions, questions and rejections in 30 days). Never shown on the board.
- **Hide** an answer that is unsafe, contradicts basic welfare guidance, advertises, or invites contact. **Hide** a
  question that should not have been published. **Warn** or **Suspend** the asker (the same community suspension as
  Reports: it also stops asking, voting and meet-ups).
- **Q&A reports** arrive in **Reports** with the question and the answer beside them; **Hide on the board** hides the
  answer (or the question) and closes the report. Warn, suspend, ban and dismiss work as for any report.
- Every decision goes in `moderation_actions` (new actions `approve_qa`, `reject_qa`, `hide_qa`, `unhide_qa`) and the
  audit log with the reason.

## Privacy

- The board never shows who asked. The question text could still identify someone; the personal-data checks are
  pattern matches, not a guarantee, so moderators read every question first.
- Download my data (`user_data_export`, section `expert_qa`): your questions (with status and rejection category),
  your answers, your helpful votes, and, for experts, the expert record staff keep about you (evidence, register
  number, dates, declaration), never who granted it. Delete my account deletes votes, answers, questions and the
  expert record.
- **Retention:** item `expert_qa`, **off until the owner sets a period** (legal-review list P101). When set, questions
  that are not waiting for a moderator, whose last activity is older than the period and with no open report on them
  or their answers, are deleted with their answers and votes.
- **Analytics** (with consent only): `qa_question_sent` (topic id, whether it is a health question) and
  `qa_screen_shown` (`emergency` or `vet`). Never the text, the age band or who.

## Flag behaviour

`expertQA` is `false` in `www/js/app/core/flags.js` and `www/config.js`; remote flags may only switch it off. With it
off: none of `features/qa/` is fetched, `strings-qa.json` is not loaded, Learn is unchanged, `#qa=` links are ignored,
the admin console has no Q&A tab, and nothing is sent (`tests/expert-qa.js` section 1). The AI helper uses
`screen.js` whatever the flag (bundled into the Worker), with the same behaviour as before.

## Owner steps

1. Run `supabase/migrations/0036_expert_qa.sql` (after 0026 and 0030; it uses the directory's bodies and listings).
2. Decide the accepted membership bodies for trainers and behaviourists (Directory tab), with a lawyer.
3. Recruit experts, agree terms with them (P98), and add them in the Q&A tab with the evidence.
4. Review the limits in `qa_settings` and the retention period for `expert_qa` (P101).
5. Get the legal items P98 to P103 answered, and the German and Welsh drafts reviewed by native speakers.
6. Add a Q&A section to `www/privacy.html` (P102) and check `docs/moderation-policy.md` section 13.
7. Switch `expertQA` on in `config.js` for a moderated pilot, with moderators ready to meet the 24-hour target.

## What needs review

- **Legal:** P98 to P103 in `docs/legal-review-list.md` (expert verification and liability, the health screen and
  disclaimers, pre-moderation and reasons, retention, privacy, conflicts of interest and advertising).
- **A vet:** the wording of the emergency and health notices, and whether the shared phrase lists (unchanged from the
  AI helper) catch enough. They are a keyword screen, not medical logic: they will miss emergencies described in other
  words, which is why every screen also says to phone a vet.
- **Native speakers:** `content/de/strings-qa.json` and `content/cy/strings-qa.json` (drafts).
- **Not built in v1:** photos, notifications when a question is answered, experts editing or deleting an answer in
  the app (`qa_answer_delete` is in the database, with no button yet; a moderator can hide one), appeals in the app
  (by support, as for other moderation decisions).
