# Pilot dry run

Step D of the pilot checklist (business repo, `pilot/checklist.md`): before 30 to 50 real households join the closed
pilot, the whole pilot was played through by pretend households, and what broke was fixed. The run is a test suite,
`tests/pilot-dryrun.js`, so it can be played again before the pilot starts and after any change to the pilot's
screens or measures. It runs in CI at the end of the `app3` job and under the accessibility hook (`tests/a11y.js`,
section 8).

Run it with `NODE_PATH=$(npm root -g) node tests/pilot-dryrun.js` (about 5 minutes). `DRYRUN_ONLY=a,c` plays only
those households and skips the totals. Under `tests/a11y.js` only the 320 px phone, the German phone and the admin
console are scanned (the course screens are scanned by `tests/a11y.js` itself), so the run fits in its time.

## What was simulated

**Set-up.** `www/config.js` with the pilot preset from the business repo's `pilot/README.md`: `pilot` and `analytics`
on, `cats` and `rescue` on (the kitten and rescue variants), accounts on, everything else as shipped (`sim2`, `art2`,
`lessonClips` and the rest). Docker is not available here, so the services are stand-ins, as in the other browser
suites: a stand-in for `js/cloud.js` (accounts by emailed code, progress sync, the pilot functions and certificates,
following the rules of `0018_pilot.sql`), the usage statistics endpoint (`analytics_ingest`, `analytics_forget`), the
admin console's functions, and browser notifications. Every address is `@example.test`. Any request to another
outside address is recorded and fails the run. Where the local Supabase stack runs (CI's Integration job), `tests/integration/journeys.mjs`
also opens the Pilot tab against the real `admin_pilot_report()` after its `pilot` journey; it was not run here.

**Time.** Playwright's clock, from Monday 11 January 2027 (a made-up start date) to day 28, with each household opening
the app at its own times of day. The admin's report is read on day 28 at 21:00.

**Groups and codes.** Three pilot groups made by the admin: "Pilot puppy" (six codes, one shared by a couple, one
spare), "Pilot kitten" and "Pilot rescue" (one code each).

| Household | Course and device | What they did |
|---|---|---|
| a | Puppy, phone | Joined from the invite link on the evening of day 0; first run; Yes to usage statistics; breed matcher; lessons 1 to 12 over days 0 to 5; the four puppy games (advert, Safe to eat?, the walk, Catch the sit) and "This is where I live" on day 2; the realistic puppy trial on day 3 (one decision made in real time); the three test parts on day 7; the online certificate on day 9; feedback with a screenshot (rating 4) on day 0 and without (rating 5) on day 12; came back on days 1, 2, 3, 5, 6, 7, 9, 12, 14, 21 and 28. |
| b1, b2 | Puppy, a couple on two phones | b1 found the site first, signed in, then typed the shared code in lower case with a space. b2 joined from the link the same evening. Both did the first run and lessons. b2 came back on days 1, 3 and 5, then stopped. b1 played the trial on day 4, finished all lessons on day 10, sent feedback on days 10 and 27, and never took the test. |
| c | Kitten, phone | New visitor: chose the kitten course, Yes, signed in and typed the code; kitten lessons, the "What kind of cat?" quiz, two kitten games; the live three-day kitten trial from day 3 with web reminders shown as browser notifications and moments answered on days 3 to 5; all lessons on day 7; the three test parts and feedback with a screenshot on day 8; came back on day 15. No online certificate. |
| d | Rescue (adult dog), phone | Joined from the link, then chose the rescue course; Yes; lessons; the first-week guide; the adult-dog trial; failed the theory test on day 7 (6 wrong), passed all three parts on day 8; online certificate; came back on days 13 and 20. |
| e | Puppy, phone | Joined from the link, answered **No thanks** to usage statistics; lessons 1 to 3; feedback with a screenshot (rating 5); the realistic trial on day 1; came back on days 7 and 8. |
| f | Puppy, phone at 320 x 640 px | Reduced motion, dark mode, keyboard only (focus and Enter); turned on the play settings a screen reader user needs (the puppy described in words, more time) in Me; first run, Yes, the feedback dialog by keyboard (rating 3), lessons 1 to 3; came back on days 1, 2 and 7. Every screen checked for sideways scrolling; nothing animating for ever. |
| g | Puppy, German (`de-DE`) | Locales `en` and `de` in the config; the invite page, the app and the feedback in German; came back on days 1 and 7. |

The admin console's Pilot tab was then opened at 1366 px on day 28 and its tables, tiles, feedback list, a picture
and the CSV download were checked against the numbers the scripts add up to.

## What each measure showed

The numbers the scripts add up to by hand, which the app produced exactly (each line below is a check in the suite).

**The weekly pilot report** (`admin_pilot_report()`, the Pilot tab and its CSV):

| Measure (research plan, question 1 and 2) | Pilot puppy | Pilot kitten | Pilot rescue |
|---|---|---|---|
| `joined` | 6 | 1 | 1 |
| `with_progress` ÷ `joined` | 6 of 6 (100%) | 1 of 1 | 1 of 1 |
| `trial_started` / `trial_finished` | 3 / 3 | 1 / 1 | 1 / 1 |
| `lesson_any` / `lessons_all` | 6 / 2 | 1 / 1 | 1 / 1 |
| `test_passed` | 1 (17%) | 1 | 1 |
| `certificate` | 1 | 0 | 1 |
| `last_stop` | 3 at stop 1, 2 at stop 8, 1 at stop 10 | 1 at stop 10 | 1 at stop 10 |
| `feedback`, `avg_rating` (`rated`) | 7, 4.0 (7) | 1, 4.0 (1) | 0, none |
| `feedback_7_days` | 1 | 0 | 0 |
| `codes_open` of `codes` | 1 of 6 | 0 of 1 | 0 of 1 |
| Weeks (Mondays, UTC) | all 6 joined in the week of 11 January; feedback 4, 2, 0, 1, 0 in the five pilot weeks | | |

Pilot-wide usage in the last 7 days (on day 28): 2 installs active, 1 feedback opened and sent, 0 joined.

Mid-pilot, on day 3, the kitten household's live trial was running: the report now counts it as started (see bug 3).

**Usage statistics** (Insights; from the 7 installs that said Yes, never from e):

| Measure | Result |
|---|---|
| Installs | 7 (e sent nothing at all: no event, no "forget me", only the choice kept on the phone) |
| Funnel | first run 7, stop 1 7, a lesson 7, test passed 3 (a, c, d), trial finished 4 (a, b1, c, d), P-plate 3 |
| Day-1 return | 7 of 7 |
| Day-7 return | 6 of 7 (b2 stopped after day 5) |
| Test pass rates by part | theory 3 of 4 tries (d failed once), hazards 3 of 3, reading 3 of 3 |
| Time to first action | one per install that did the first run (seconds are 0 here: the script clicks at once) |
| Feedback | 7 opened, 7 sent, 2 with a picture (a and c; e's is not counted) |
| Lessons | 56 `lesson_completed`, each lesson once, with its number |

Every event the research plan's questions 1 to 3 read was sent at least once with the fields it reads
(`app_opened` days, `onboarding_start`, `onboarding_first_action` seconds, `stop_completed`, `lesson_completed`, the
three test parts with `passed` and `score`, `test_passed`, `trial_finished`, `certificate_earned`, the two feedback
events, `sim_session_start` session, `sim_session_end` realSeconds and reason, `sim_decision` grade, `game_finished`).
`app_opened` was sent once a day per install, with whole days since first use.

**Personal data.** None of the 716 events carried an `@`, an address, a date or clock time, a name (the
households' or their pets'), typed feedback text, an invite code, a timestamp, a nested value or a session token:
every value was a short code or a small number, and every request used the public key. The feedback text and
pictures reached the pilot team only through `pilot_send_feedback`, and the Pilot tab never showed who sent them.

**People.** The German participant saw the invite page, the app and the feedback dialog in German and every event
carried `de`. The 320 px phone had no sideways scrolling on the Road, Learn, Me with the pilot card, or any day's first
screen; the feedback dialog opened with focus in the text box, worked by keyboard and closed with Escape. Reminders
for the live kitten trial showed as browser notifications when a moment opened.

## Bugs found and fixed

1. **The realistic puppy trial sent no trial events.** `sim2` (on as shipped) never sent `trial_started` or
   `trial_finished`, so the funnel's trial step and the research plan's trial measure missed every puppy household:
   the funnel showed 2 (kitten and rescue) instead of 4. Fixed in `features/simui/store.js` (mode `sim`, or `live`
   with its days). Check: household a, and the funnel's trial step.
2. **A key day played to its end left its session open.** `sim_session_end` was sent only on a time-up, a natural
   break or a closed page, so whole days played (or "End the day now") never counted as ended, and Insights'
   average session length left them out. Fixed in `features/simui/view.js` (reason `dayEnd`, as kitSim already
   does); closing the page no longer sends a second end for a session already ended. Check: household a.
3. **The Pilot tab counted a running kitten trial as not started.** `admin_pilot_report()` read the trial only from the
   puppy's places; the kitten course keeps its trial in `cat.trial` (and `cat.ksim`). Fixed by migration
   `0044_pilot_report_kitten.sql` (the same function with those two places added, same grants), with
   `supabase/tests/pilot_report_check.sql`. Check: the report on day 3 of the kitten trial.

## Open issues, most important first

Not fixed here: each is bigger than a small fix, a judgement call, or in files other builds own.

1. **A German participant sees English unless the config has German.** The pilot preset keeps `locales: ["en"]`.
   If any participant wants German (or Welsh), set `locales` to include it at switch-on (owner: the switch-on build).
2. **Joining from the invite link on a new phone skips the first run.** The person lands on the Road with a "Meet your
   puppy" card; a kitten or rescue participant has to press Start to reach "Which course?". Choosing kitten or rescue
   then reloads the page, and events held while the analytics question was unanswered are lost, so `pilot_joined` was
   missing for d and usage statistics' "joined" undercounts (the Pilot tab's own count, from accounts, is right).
   Suggest: start the first run after joining on a fresh phone, and keep held events across the course reload.
3. **`signed_in` is sent on every app start while signed in** (48 events from 7 people), not only when someone signs
   in, as `docs/analytics.md` says. Anything reading it as sign-ins overcounts. Changing it changes what the event
   means, so it is left for a decision.
4. **Day-7 return means exactly day 7.** `app_opened` with `days` 7; someone who comes back on days 6 and 8 counts as
   not returned, and the day-0 group is only installs that said Yes on day 0. Agree the definition in the research
   plan (or ask for a "days 7 to 9" measure) before reading the result.
5. **Sign-in shows "Sending...", "Checking..." and "Deleting..." in English** to German and Welsh users
   (`features/account.js`). Needs strings in `www/content` (owned by the wording build).
6. **`sim_debrief` is sent only when "What if?" is tapped**, so its `opened` is always true and the research plan's
   "choices in the simulation" cannot tell who read the debrief without trying a What if.
7. **The kitten course's stop 1 is the "What kind of cat?" quiz**, so a kitten household that skips it shows in the
   funnel as stopping before stop 1 even if they did lessons.

## Gaps between the research plan and what the app measures

- **Willingness to pay, partner value, confidence before and after, would recommend, enjoyed the simulation and
  doing something differently** come only from surveys and calls (as the plan says): payments and the partner portal
  are off, so no paywall or partner events fire.
- **Day-7 return** is an exact day (issue 4); **usage "joined"** undercounts (issue 2); **`sim_debrief`** (issue 6).
- **Report counts are "right now"**: the weeks table has only joins and feedback, so completion by week needs the CSV
  downloaded on the same day each week, as the plan says.
- **Not exercised in the dry run**: `share_card`, `review_done`, `lesson_clip_play` and `lesson_clip_complete` (no
  clips here), and the pilot surveys (`pilotSurveys`, another build). They are covered by their own suites.
- **Usage statistics cannot be split by pilot group** (never linked to accounts), and include anyone on the live site
  who says Yes, so the team's own devices should answer No thanks (the plan's caution).
