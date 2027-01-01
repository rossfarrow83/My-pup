# Content review

How lessons, questions, rules, games and the rest get checked by a vet, a behaviourist, a lawyer and a native speaker before launch, without a CMS, and with git as the source of truth. For the reviewers themselves, see `docs/reviewer-guide.md`.

## The workflow in one picture

```
 www/content (git)                       private folder (not in this repo)          reviewer
 ───────────────────                     ─────────────────────────────────          ────────
 npm run review:export -- --out DIR  ──▶ index.html, packs/*.html, sheets/*.csv ──▶ email or shared drive
 npm run review:sent -- --role vet       briefs/brief-<role>.md, summary.md         opens a pack in a browser,
   (draft -> in_review), commit                                                       decides, downloads a CSV
                                                                                      (or fills in the sheet)
 npm run review:import -- FILE.csv   ◀── the returned CSV                        ◀── emails it back
   --reviewer "Name" --role vet
   statuses, reviewer, review-log.json
   summary of changes requested (opens)
 git diff, commit
 edit what was asked, send again
 launchMode: true once CI is green
```

Why this shape:

- **Reviewers never touch code or git.** They get web pages that show each item as it looks in the app (the card, or the question with its options, the right answer and the explanation), and either decide in the page and press **Download my review**, or fill in a spreadsheet.
- **No CMS and no backend.** Packs are plain HTML files with a little JavaScript; decisions come back as CSV by email. Nothing to host or pay for.
- **Git stays the source of truth.** Statuses live in the content files; every decision is a line in `www/content/review-log.json`; both change only through `scripts/content-review.mjs` and are committed like any other change, so the history shows who approved what, when, and which wording.
- **Approvals cannot go stale silently.** Each item has a version (a short hash of its text, options and right answer). A decision is recorded against the version the reviewer saw. If the wording changes after approval, CI fails until `npm run review:refresh` puts the item back to draft for another review.
- **Privacy.** This repository is public, so reviewers appear only as initials and role ("AB (vet)"). The script turns names into initials on import, and CI refuses anything else in the `reviewer` fields. Full names, fees and emails stay in the private business folder.

## Statuses

| Status | Means | Set by |
|---|---|---|
| `draft` | Written, not yet with a reviewer, or a reviewer asked for changes | default; `import` after a change or reject |
| `in_review` | Sent to reviewers, or approved by some but not all of the reviewers it needs | `review:sent`; `import` |
| `approved` | Every reviewer it needs has approved this exact wording | `import` only |

`reviewer` holds the initials and roles of the latest decisions on the current wording, and `reviewedAt` the latest date. Do not edit these three fields by hand: CI checks every `approved` against the log.

## What each item needs, and what blocks launch

The review plan is `www/js/app/features/review-plan.js` (shared by the app and the scripts). Each item gets an **area** (its pack) and the **reviewers** it needs:

- a default per content file and area (for example, theory questions in the law block go to legal, health to the vet);
- hand-placed items (for example, lesson 5's night cards go to the Sleep pack; lesson 9, reading your dog, to the behaviourist);
- keyword rules that only ever **add** a reviewer: text about the law, fines, licences or contracts also goes to legal; toxic foods, vaccines, illness or pain to the vet; behaviour, training, bites or being left alone to the behaviourist.

**An item blocks launch if it needs a vet, a behaviourist or a lawyer.** That is all user-facing health, safety, behaviour and law content. Items that only need a native speaker (labels, titles, badge names, road item names, sample names) do not block launch, but should still be read.

| Area (pack) | Blocks launch | Reviewers |
|---|---|---|
| Toilet training | yes | behaviourist (vet for hazards at home) |
| Feeding and food dangers | yes | vet |
| Sleep and the first nights | yes | behaviourist |
| Play, training and behaviour | yes | behaviourist (vet, legal where the text needs it) |
| Health and safety (incl. reading your dog, the trial's vet and insurance events) | yes | vet, behaviourist |
| The law: lessons 3 and 4, the handover checklist, and one pack per place (20) | yes | legal (a lawyer for that place) |
| Choosing a dog: breeds, lessons 1 and 2 | yes; the matcher's questions are wording only | vet (behaviourist, legal where needed) |
| Games: Safe to eat?, Spot the dodgy advert, A short walk | yes | vet, legal, behaviourist |
| Training games, second set (`games2` flag, off): recall, loose lead, settle, leave it, handling with consent, Spot the signals; questions in `docs/games2-review.md` | yes | behaviourist (vet for handling, chocolate and swallowed objects; legal where the text needs it) |
| The realistic kitten trial (`kitSim` flag, off): the kitten's numbers, behaviour, body language, cards, hazards and the careful carer in `content/en/kitsim/`; sources K1 to K15 named only; questions in `docs/kitten-sim.md` | yes | vet and behaviourist (labels and room names: native speaker) |
| Life events in the puppy simulation (`lifeEvents` flag, on as shipped since December 2026, with a draft note in the app): a work day, a family party, a thunderstorm night, something it ate, a weekend away; each card's options, grades, why lines, carry-forward effects and "What we learned" lines in `content/en/lifeevents/scenarios.json`, with a question for the reviewer on each assumption; questions in `docs/life-events.md` | yes | vet and behaviourist |
| Three more life events (`lifeEvents2` flag, off; HOLD-FOR-REVIEW): moving house, a toddler visiting, a first trip in the car; options, grades, why lines, carry-forward effects and "What we learned" in `content/en/lifeevents/scenarios2.json` (same `lifeevents` area), a question on each assumption; questions in `docs/life-events.md` | yes | vet and behaviourist (legal for the car restraint and microchip wording: P170, P171) |
| Two more life events (`lifeEvents3` flag, off; HOLD-FOR-REVIEW): a holiday (who looks after it, getting ready, coming home) and a new baby arriving (preparing, the first meeting, never alone together); options, grades, why lines, carry-forward effects and "What we learned" in `content/en/lifeevents/scenarios3.json` (same `lifeevents` area), a question on each assumption; questions in `docs/life-events.md` | yes | vet and behaviourist (legal for the vaccination and kennel wording and the baby supervision wording: P176, P177) |
| The weekend challenge (`weekendChallenge` flag, off): its screen and share wording in `strings-challenge.json`; the situations are the puppy simulation's own scenarios (reviewed with them) | wording only | editor (legal for what is shared: P172) |
| Test questions: theory, hazards, reading your dog | yes; block titles are wording only | vet, behaviourist, legal |
| Local help and meet-ups: how to choose, partner criteria, the code of conduct | yes; link group names and report reasons are wording only | vet, behaviourist, legal |
| App wording: road, badges, skills, the puppy, sample ranking | no | native speaker |
| Search pages (`seo.json`, `docs/seo.md`): page wording and "in <place>" phrases for `www/guides/` | the disclaimer and the Checked / To check key only (legal) | native speaker (lawyer for those two) |
| "Puppy's here" companion: the plan to 16 weeks and the socialisation checklist, puppy and kitten (`companion.json`, `docs/companion.md`) | yes | vet and behaviourist |
| Podcasts and panels (`podcasts` flag, off): each episode's title, summary, chapters, guests and their declared interests, with the audio and transcript sent alongside (`docs/podcasts.md`). An episode cannot be approved without a transcript and audio (the import refuses it, `review-plan.js notReady`), and drafts do not block launch because they are never shown | no | vet and behaviourist |
| Not yet sorted (a new content file the plan does not know) | yes | vet and behaviourist, until it is given an area |

Run `npm run review:check` to see the counts per area. A new content file (for example the simulation's data) works straight away: its items block launch and go to a vet and a behaviourist, and `check` warns until you give the file an area in `review-plan.js`. The simulation's files in `content/en/sim/` are read as `sim/<name>` and have their own pack ("The puppy simulation"); `SIM_ROLES` in `review-plan.js` says who checks each file.

Pass prices (`prices.json`) are business settings, not course content, and are not in the packs: `docs/payments.md` sends prices and the withdrawal terms to the accountant and lawyer. What is free (`access.json`) is in the app wording pack. Interface wording in `strings*.json` has no review fields and is not in the packs; read it through in the app with a native speaker before launch. Translations (`www/content/<locale>/`) carry their own statuses and also need a native speaker for every item (`--locale de`).

Questions, game items, hazards, reading clips and kitten game steps carry two draft tags for adaptive learning (`adaptive` flag, `docs/adaptive-learning.md`): `card`, the lesson card that explains the item (a wrong answer links to it), and `level`, 1 (easy) to 3 (hard); lesson cards carry `level`. Reviewers can correct either while reviewing the item; `tests/adaptive.test.mjs` checks that each card exists. Translations take them from English.

## Commands

| Command | What it does |
|---|---|
| `npm run review:export -- --out ../trial-run-business/review-packs` | Writes `index.html`, one pack (`packs/NN-area.html`) and sheet (`sheets/NN-area.csv`) per area and per place, one sheet per reviewer (`sheets/for-vet.csv`...), a brief per reviewer type (`briefs/`, from `docs/reviewer-brief-template.md`), the reviewer guide, the sources report and `summary.md` (counts and estimated hours). Without `--out` it writes `review-packs/` here, which git ignores. |
| `npm run review:sent -- --role vet` | Marks the draft items for that role (or `--pack law-sco,law-eng`) as `in_review`. Run it when you send the packs, then commit. |
| `npm run review:import -- FILE.csv --reviewer "Jane Smith" --role vet` | Records a returned sheet. Checks every row first: an unknown id, a decision other than approve, change or reject, a change or reject without a comment, a missing name or role, a bad or future date, a duplicate row, or a sheet without the `id`, `decision` or `version` columns stops the import and nothing is written. Rows whose item changed since the sheet was made are skipped and listed (send those again). Reviewer name, role and date come from the sheet's columns (the pack's download fills them) or from `--reviewer`, `--role` and `--date`. Writes the statuses and the log, then writes and opens `FILE-summary.html`: changes requested, rejections and comments, with the current text. `--dry-run` checks and summarises without writing. |
| `npm run review:check` | CI. Prints counts per status per area, and fails if a status, reviewer or date field is malformed, an `approved` item has no matching approval of its current wording in the log, or `launchMode` is on and any blocking item is not approved. `-- --launch` checks as if launch mode were on. |
| `npm run review:refresh` | Recomputes every status from the log: items edited after approval go back to draft. |
| `npm run review:sources` | The sources report (below). `-- --out DIR` also writes HTML and Markdown. |

## Sending packs and getting them back (for Ross)

1. `npm run review:export -- --out ../trial-run-business/review-packs`.
2. Read `summary.md` for item counts and hours, and edit `briefs/brief-<role>.md` (name, fee, dates).
3. Send each reviewer the brief, `reviewer-guide.html`, `index.html` and the packs and sheets for their role. Zip the folder, or share it from a private drive; it is all static files, so it works offline.
4. `npm run review:sent -- --role vet` (and so on), then commit: the app's review mode now shows those items as In review.
5. When a CSV comes back, save it in the private folder and run `npm run review:import -- path/to/file.csv` (add `--reviewer` and `--role` if the reviewer used the sheet and left those columns empty). Read the summary that opens.
6. `git diff www/content`, then commit ("Content review: AB (vet), packs 01-05").
7. Edit the items with changes requested. They are back to draft; export again and send just those (the reviewer's earlier decisions on unchanged items still count).
8. When `npm run review:check -- --launch` passes, set `launchMode: true` in `www/config.js`.

If two reviewers return the same item, both decisions are kept; an item needing a vet and a lawyer is approved only when both have approved its current wording.

## Launch mode

`launchMode` in `www/config.js` (not a feature flag: it is a deployment decision).

- **CI:** `tests.yml` runs `review:check` on every push and pull request, and `pages.yml` runs it before deploying, so with launch mode on, the site cannot be deployed while any blocking item is unapproved. The iOS and Android workflows do not run it yet: run `npm run review:check` before a store build.
- **In the app:** as a safety net, every blocking item that is not approved is replaced by a placeholder ("Being checked by a specialist. Back soon."). Questions become a one-option "carry on" question so lessons and the test still work; rules lose their *Checked* mark. Approved items and wording-only items show as written. With launch mode off, the app shows everything, as before.

## Lesson clips

Short lesson videos (`videoHub` flag, `docs/video.md`) follow the same gate in the admin console's Videos tab rather
than the sheet: draft, in review, approved (or changes asked, or rejected), with the reviewer roles they need (vet,
behaviourist), reviewers shown by initials and role, and a note required to ask for changes or reject. Only approved
clips appear in lessons; any change makes a new version that needs approving again; withdrawing takes a clip out at once.

## Review mode in the app

For reviewers who want to see content in place, and for the team. Set the `reviewMode` flag to `true` in `www/config.js` on a preview deployment (or locally), then open the app with `?review=1` (for example `https://…/?review=1#learn`). It stays on for that browser tab; `?review=0` switches it off. With the flag off, `?review=1` does nothing, so the public site cannot be put into review mode.

- A banner shows how many items are approved, overall and of those that block launch.
- Each item on screen has a badge: status, the reviewers it needs, "Blocks launch", and **Comment on this**, which copies the item's id, status and text to the clipboard to paste into an email or the sheet.
- Learn has **Show unreviewed only**: lessons, games and rules that are fully approved are hidden.

## Sources

Content can cite sources in an optional field on any item:

```json
"sources": [{ "title": "PDSA Animal Wellbeing Report 2025", "url": "https://www.pdsa.org.uk/..." }]
```

`npm run review:sources` lists every source URL and the items using it, the organisations and studies named in the text without a link, every item that makes a factual claim (figures, dates, the law, studies, what is toxic) with no source, and the Local help links in `www/data/local-links.json`. The packs show the same notes on each item, and reviewers can suggest a source in the sheet (it is kept in the log and in the import summary). Add the links they suggest to `sources`. CI checks that sources are https links. Today no item has a link: 51 name a source in their text, and 110 make a claim with none.

## Effort estimates

`summary.md` and the briefs estimate hours per reviewer from item and word counts: per item, a fixed time plus reading at a set speed (vet and behaviourist 2 minutes + 30 words a minute, legal 4 minutes + 25 words a minute, native speaker 0.5 minutes + 120 words a minute), plus 30 minutes to start and 10 minutes a pack. Adjust `RATES` in `scripts/review/lib.mjs` once the first reviewer reports real times.

## Files

| File | What it is |
|---|---|
| `www/js/app/features/review-plan.js` | Areas, reviewers, what blocks launch, item refs. Shared by the app and the scripts |
| `www/js/app/features/review-mode.js`, `www/css/review.css`, `www/content/en/strings-review.json` | Review mode and launch mode in the app |
| `scripts/content-review.mjs`, `scripts/review/` | Export, import, check, refresh, mark as sent |
| `scripts/content-sources.mjs` | The sources report |
| `www/content/review-log.json` | Every decision, newest last |
| `docs/reviewer-guide.md`, `docs/reviewer-brief-template.md` | For reviewers; copied into every export |
| `tests/content-review.test.js`, `tests/review.js` | Tests for the scripts and for the app |
