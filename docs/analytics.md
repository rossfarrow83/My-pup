# Usage statistics (analytics)

How Pawprentice measures the closed pilot without collecting anything personal: the events the app can send, the
privacy rule they follow, how consent works, the optional first-party store in Supabase, and the admin console's
Insights tab. The decisions that need legal review are collected at the end.

Code: `www/js/telemetry.js` (consent and sending), `www/js/app/features/analytics/` (the catalogue, the consent
question and Me card, milestone events, the first-party sender), `supabase/migrations/0014_analytics.sql` (the store
and the Insights counts; 0047 the "started the course" step and "back on any day 1 to 7"), `www/js/admin/insights.js` (the tab). Tests: `tests/analytics.js` and
`supabase/tests/analytics_check.sql`.

## Switching it on

Nothing is collected until one of these is set up, and even then only from people who agree:

- **PostHog** (EU hosting): put the project key in `config.js` `posthogKey`. In the PostHog project, turn on
  "Discard client IP data".
- **First-party store** (Supabase, no third party): run `0014_analytics.sql`, set `supabaseUrl` and
  `supabaseAnonKey` in `config.js`, and set `flags.analytics: true`.

Either one, or both. For the pilot, the first-party store alone is the simpler choice: the data stays in the
project's own database, withdrawal deletes it automatically, and only the UTC date is stored (see the decisions below).

With neither set up the app behaves exactly as before: no question, no Me card, nothing stored or sent.

## The privacy rule

Every event follows it; the catalogue enforces it on the device and the database enforces it again.

- **Never sent:** names (the person's, their pet's, anyone's), email addresses, account ids, free text of any kind
  (questions, notes, search terms), exact locations (addresses, postcodes, the local help area, coordinates), dates or
  clock times, page addresses (links can carry invite and certificate codes), IP addresses.
- **Sent:** the event name and its listed properties only. A property is a whole number, a number, true or false, or
  a short code from the app itself (letters, digits and `_ . : -`, no spaces, at most 40 characters), so a name or a
  sentence cannot get through even by mistake. Durations are whole seconds (or simulated minutes).
- **Context on every event:** species (`dog` or `cat`), place (one of the app's 20 places, such as `sco` or
  `de-be`, never anything finer) and the app's language (`en`, `de`, `cy`).
- **One identifier:** a random install id (a UUID made on the phone when the person agrees). It is not linked to the
  account, even when signed in: the first-party store is always called with the public key, never the person's
  session. Withdrawing deletes it; agreeing again makes a new, unrelated one.

An event that is not in the catalogue is dropped on the device. A property that is not listed for its event, or has
the wrong type, is left out. `tests/analytics.js` checks every payload in a busy session for anything personal.

### Changes made to existing events

- **No consent before:** PostHog used to load on every visit and send events from everyone once a key was set. It now
  loads only after the person agrees, and nothing is sent otherwise.
- **Page addresses:** PostHog adds the page address, referrer and similar to every event by itself. Links into the app
  can carry partner invite codes, household hand-over data and certificate codes in the address, so these are now
  removed before anything is sent (`before_send`, `sanitize_properties`, `property_denylist`).
- **Free text:** the old filter let through any string up to 40 characters, which could have included a name. Only the
  catalogue's short codes are allowed now.
- **`share_card`'s `name`** is true or false (whether a first name was printed on the card), never the name. It
  keeps its property name so existing dashboards still work.

## Consent

- **Who is asked, and when:** everyone, once the first run is done, on the Road: "Help us improve Pawprentice?" with
  "Yes, send usage counts" and "No thanks", side by side, no pre-ticked box, and what is and is not sent in plain words.
  It is not asked before the first run, so the first screen is the course itself.
- **Default:** off, everywhere. See decision 1.
- **Changing it:** a "Usage statistics" card in Me shows whether it is on (and since when) and turns it on or off.
- **What is kept on the phone:** `trialrun.analytics.v1` holds the answer, the wording version (`analytics-1`), the
  time, and, only while it is on, the install id. `trialrun.analytics.marks.v1` (only while it is on) remembers which
  once-only milestones were sent and the last day `app_opened` was sent. Neither leaves the phone. "Start again from
  scratch" in Me keeps the choice.
- **Before an answer:** events wait (at most 50, for at most an hour) in memory and in the browser tab's session
  storage (`trialrun.analytics.held.v1`), so the reload that choosing the kitten or rescue course makes does not lose
  them, and are sent only if the person agrees; "No thanks", closing the tab or an hour without an answer throws them
  away, and they are never sent without a Yes. A once-only milestone (`app_opened`, `test_passed`,
  `certificate_earned`) already waiting is not counted again after the reload. This is how the first run's events
  (time to first action) can be measured at all, since the question comes after it. See decision 3 (legal review P156).
- **Withdrawing:** sending stops at once, anything waiting is thrown away, PostHog stops capturing, the install id and
  the milestone marks are deleted from the phone, and the first-party store deletes every row for that install
  (`analytics_forget`).
- **New wording or purposes:** change `VERSION` in `js/telemetry.js`; everyone is asked again.

## The first-party store (Supabase, `0014_analytics.sql`)

- **`analytics_events`:** one row per event: install id, UTC date (no time of day), event, properties, species, place,
  language. No account id, IP address or timestamp column.
- **`analytics_ingest(p_install, p_events)`:** the only way in, callable with the public key. A batch is 1 to 50
  events. Each must be in `analytics_catalogue` with only its listed properties of the right types, and a known species,
  place and language; anything else is left out (the function returns how many it saved).
- **Rate limits:** 500 events a day per install and 20,000 an hour in all (`too_many_requests`).
- **`analytics_forget(p_install)`:** deletes an install's rows (only the phone knows the id).
- **Retention:** rows older than 13 months are deleted by `analytics_purge()`, which the first batch of each hour runs.
  Nightly, the same 13 months is the item `analytics_events` of the nightly `trialrun-retention` job from 0045 (`docs/retention.md`; deleting waits for decision D10); leave the
  migration's commented pg_cron line alone.
- **Who can read:** row-level security is on. Only admins (the admin role in `admin_users`, not moderators) can read
  the rows; aggregates come from `admin_insights(p_from, p_to)`, admins only, and no install id leaves it. Nobody can
  write except through the two functions.
- **The app side:** events are sent in batches of up to 50, after 8 seconds or when the page is hidden (with
  `keepalive`). If the phone is offline they wait in memory for this visit only.

## The Insights tab (admin console, admins only)

A date range (UTC days; last 7, 30 or 90 days, or any range up to 400 days) and these counts:

| Measure | How it is counted |
|---|---|
| Installs | Installs that sent anything in the range (people who agreed, not all users). |
| Funnel | Installs that reached each step in the range: started the first run (`onboarding_start`), started the course (finished stop 1, `stop_completed` 1, or both of its lessons, `lesson_completed` 1 and 2: stop 1's chooser, the breed matcher or the kitten course's "What kind of cat?" quiz, can be left for later; 0047; the step's key stays `first_stop`), finished a lesson (`lesson_completed`), passed the test (`test_passed`), finished a trial (`trial_finished`), P-plate ready (`certificate_earned`), bought a pass (`purchase_completed`). Shares are of the first step. The steps are not strictly nested: someone who agrees after the first run is counted from then on. |
| Time to first action | Median and 75th percentile of `onboarding_first_action` seconds. |
| Day-1 and day-7 return | Of installs whose day 0 (`app_opened` with `days` 0) is in the range, the share with `app_opened` `days` 1 (or 7). Only those whose day 1 (or day 7) has already come are counted. Days are the phone's calendar days. Day 7 is **exactly** the seventh day after the first: someone back on days 6 and 8 counts as not returned. |
| Back on any day 1 to 7 | `retention.d1_7` (0047): of the same installs whose day 7 has come, those with `app_opened` `days` 1 to 7 (at least once in the first week). From the same events: no new data. The research plan says which of the two (exactly day 7, or any day 1 to 7) its question reads; both are shown. |
| Lessons | Lessons finished. |
| Test pass rate | Per part: attempts and passes, from the `test_*_done` events. |
| Trial and certificate | From the funnel; online certificates from `certificate_issued`. |
| Paywall to purchase | Installs that saw the paywall, started checkout and bought, and the number of views. |
| Partner invites | Installs that opened an invite link, joined the group and share progress. |
| AI helper | Questions, answered, failed or timed out, answers flagged vet or emergency, consents, reports. |
| Simulation | Sessions, median session length, accidents (signalled, punished), marks on time, hints, vet calls, decisions by grade, frame rate by device class. |
| By species, place and language | The funnel per group. Each install counts once, under the value it sent most. Groups of fewer than 3 installs are merged into one row. |
| Installs per day | Installs that sent anything on each day. |
| From the service's records | Certificates issued, passes bought (not test purchases or admin grants), partner invites made and accepted, partner group joins. These come from the tables the service keeps to work, so they include everyone, whatever they chose about usage statistics; counts only. |

The charts are plain SVG in the page's own colours (light and dark), with a hover title on each bar, the value as text
and a "Show as a table" view. "Download CSV" gives the same counts (section, measure, group, value) and nothing else;
each download is recorded in the audit log (`admin_insights_export`).

With the `checkins` flag on, the tab ends with an **Outcomes** section: counts from the outcome check-ins at 1, 6
and 12 months, which have their own consent, separate from usage statistics, and a minimum group of 10. See
`docs/outcomes.md`.

## The events

Types: `int` whole number, `num` number (2 decimal places), `bool` true or false, `id` a short code (see above).
"Sent when" is the moment in the app; the file is under `www/js/app/` unless it starts with `js/`.

| Event | Properties | Sent when | From |
|---|---|---|---|
| `onboarding_start` | none | The first run opens for the first time (not on a replay). | features/onboarding.js |
| `onboarding_first_action` | `seconds` int | The first wee in the garden: seconds since the first run opened (time to first action). | features/onboarding.js |
| `onboarding_done` | `replay` bool, `saved` bool, `skipped` bool | The first run is finished or skipped. | features/onboarding.js |
| `app_opened` | `days` int | The first screen of each calendar day: whole days since first use (0 on the first day; 1 and 7 give day-1 and day-7 return). | features/analytics |
| `stop_completed` | `stop` int | A road stop is finished (stop 1 is the funnel's first stop). | features/progress.js |
| `skill_level` | `skill` id, `level` id | A skill goes up a level. | features/progress.js |
| `lesson_card_completed` | `lesson` int, `card` int, `kind` id | A lesson card is finished. | features/learn/cards.js |
| `lesson_completed` | `lesson` int | A lesson is finished. | features/learn/cards.js |
| `review_done` | `count` int, `right` int | A "Puppy remembers" review round ends. | features/learn/review.js |
| `game_finished` | `game` id, `score` int | A kitten game ends. | features/cats/games.js |
| `test_theory_done` | `passed` bool, `score` int | The theory part is marked. | features/test/theory.js |
| `test_hazard_done` | `passed` bool, `score` int | The hazard part is marked. | features/test/hazards.js |
| `test_reading_done` | `passed` bool, `score` int | The reading part is marked. | features/test/reading.js |
| `test_passed` | none | All three test parts are passed (once per install). | features/analytics |
| `trial_started` | `mode` id, `days` int, `species` id | A quick or live trial starts (`sim`: the realistic puppy trial's key days). | features/trial, features/simui/store.js, features/cats/trial.js |
| `trial_finished` | `day` int, `household` int, `mode` id, `species` id | A trial ends. | features/trial/quick.js, features/simui/store.js, features/cats/trial.js |
| `certificate_earned` | none | The P-plate is ready: test passed and trial done (once per install). | features/analytics |
| `certificate_issued` | none | An online certificate is made (signed in). | features/account.js |
| `signed_in` | none | Someone signs in: the emailed code, or the page opened from the sign-in link. Not when the app starts on a phone that is already signed in. | features/account.js |
| `share_card` | `method` id, `stops` int, `name` bool, `picture` bool | The share card is shared, downloaded or its link copied. name is only whether a first name was on the card. | features/share.js, features/store/native.js |
| `local_area_set` | none | The local help area is set (the area itself is not sent). | features/local.js |
| `local_link_opened` | `type` id | A local help link is opened. | features/local.js |
| `meetup_created` | `format` id | A meet-up is listed. | features/circles.js |
| `meetup_joined` | none | Someone joins a meet-up. | features/circles.js |
| `report_sent` | `kind` id | A meet-up or person is reported, or (`qa`) something on the expert Q&A board. | features/circles.js, features/qa/index.js |
| `paywall_shown` | `stop` int, `gate` id, `channel` id, `market` id, `price_test` id, `variant` id | The paywall opens. | features/payments/paywall.js |
| `price_test_assigned` | `test` id, `variant` id | The web price test picks a price for this install. | features/payments/paywall.js |
| `purchase_started` | `pass` id, `channel` id, `market` id, `variant` id | Checkout or the store purchase starts. | features/payments/paywall.js |
| `purchase_completed` | `pass` id, `channel` id, `market` id | A pass is bought, or a partner code redeemed. | features/payments/paywall.js |
| `purchase_restored` | `pass` id, `channel` id | A pass is restored. | features/payments/paywall.js |
| `partner_invite_opened` | none | A partner invite link (#partner=) is opened. The code is not sent. | features/partners/invite.js |
| `partner_joined` | none | Someone joins a partner's group. | features/partners/invite.js |
| `partner_sharing` | `on` bool | Progress sharing with a partner is turned on or off. | features/partners/invite.js |
| `backer_code_redeemed` | `tier` id | A Kickstarter backer code is redeemed (the reward tier, never the code). | features/backers.js |
| `backer_vote_cast` | none | A founding backer votes on what we build next (never which option). | features/backers.js |
| `ai_consent` | `granted` bool, `version` id | The AI helper consent is given or withdrawn. | features/store/ai.js |
| `ai_consent_later` | none | "Not now" on the AI helper consent. | features/store/ai.js |
| `ai_question` | `result` id, `safety` id, `turn` int | An AI question gets an answer, an error or a time-out. Never the question or the answer. | js/ask.js |
| `ai_answer_reported` | `reason` id | An AI answer is reported. | features/store/ai.js |
| `insurer_guide_opened` | `from` id | The insurance guide opens. | features/insurer.js |
| `insurer_shared` | `insurer` id | Details are shared with an insurer (with its own consent). | features/insurer.js |
| `insurer_withdrawn` | `insurer` id | That consent is withdrawn. | features/insurer.js |
| `sim_session_start` | `mode` id, `difficulty` id, `keyDay` int, `ageWeeks` num, `session` int, `indicators` id, `input` id | A simulation session starts. | features/simui/view.js |
| `sim_session_end` | `simMinutes` int, `realSeconds` int, `reason` id | A simulation session ends: `timeUp`, `naturalBreak`, `dayEnd` (the key day played to its end or "End the day now"; kitSim too) or `closed` (the page closed mid-session). | features/simui/play.js, view.js |
| `sim_scene_summary` | `accidents` int, `hiddenAccidents` int, `trips` int, `tripsInWindow` int, `meals` int, `naps` int, `aloneSessions` int, `maxAloneMinutes` int, `nightWakings` int, `nightCalm` int, `minutes` int | A simulated day ends: counts in simulated time. | features/sim/telemetry.js |
| `sim_scene_extra` | `hints` int, `undos` int | With the scene summary: hints and undos. | features/simui/view.js |
| `sim_accident` | `ageWeeks` num, `minutesSinceTrip` int, `signalled` bool, `cause` id, `punished` bool, `hidden` bool | Per accident in the simulated day. | features/sim/telemetry.js |
| `sim_decision` | `id` id, `grade` id, `expired` bool, `seconds` int | A decision card is answered (grade only). | features/simui/play.js |
| `sim_vet_call` | `situation` id, `needed` bool | The vet is phoned in the simulation. | features/simui/play.js |
| `sim_mark` | `result` id, `timingAssist` bool | A reward mark, on time or late. | features/simui/play.js |
| `sim_hint` | `trigger` id, `level` int, `resolved` bool | A hint is closed. | features/simui/hints.js |
| `sim_setting` | `name` id, `value` id or num | A simulation setting changes. | features/simui/settings.js, practice.js |
| `sim_debrief` | `opened` bool, `whyTaps` int, `whatIf` bool | Once when an end-of-day debrief is shown (`opened` false, `whatIf` false), and again each time "What if?" is tried in it (`opened` true, `whatIf` true). `whyTaps`: the "Why?" chains opened so far in this trial. So debriefs shown, and those where a What if? was tried, can both be counted. | features/simui/view.js |
| `sim_perf` | `device` id, `fpsMedian` num, `fpsP5` num, `catchUpMs` int | Frame rate at the end of a scene. | features/simui/view.js |
| `pilot_feedback_opened` | `from` id | "Send feedback" opens (pilot flag): `top` (the top bar) or `me`. | features/pilot/feedback.js |
| `pilot_feedback_sent` | `rating` int, `picture` bool, `queued` bool | Send is pressed on the check screen. Only the 1 to 5 rating (when chosen), whether a picture was attached and whether it waits on the phone. Never the text, the picture or the details. | features/pilot/feedback.js |
| `pilot_joined` | `via` id | An account joins a pilot group: `link` (#pilot=) or `code` (typed in Me). Never the code or the group. | features/pilot/cohort.js |
| `pilot_left` | none | Someone leaves their pilot group. | features/pilot/cohort.js |
| `experiment_exposure` | `experiment` id, `variant` id | The first time a point in a running experiment is shown to someone taking part (experiments flag; only people who agreed take part). Once per experiment and install, the control included. | features/experiments/index.js |
| `lifecycle_message` | `step` id, `action` id | A lifecycle message card (lifecycle flag) is `shown` (once per step and install), `opened` (its button) or `dismissed`. The step's id only (`welcome`, `first_stop`, `test_ready`, `certificate`, `countdown`, `arrived`): never a date, a name or anything typed. Also sent by the first run's second version (onboarding2 flag, `docs/onboarding2.md`) with steps `ob2_hello`, `ob2_you`, `ob2_room`, `ob2_yay`, `ob2_cel_<stop number>`, `ob2_resume`, `ob2_remind`, `ob2_tip_<tab>` and actions `shown`, `pet`, `next`, `skip`, `go`, `dismiss`, `yes`, `no`: ids only, never the puppy's name or an answer typed. | features/lifecycle/index.js, features/onboarding2/ |

| `qa_question_sent` | `topic` id, `health` bool | A question is sent to the expert Q&A board for moderation (expertQA flag). Only the topic from the fixed list and whether it was marked as a health question. Never the title, the text or the age band. | features/qa/index.js |
| `qa_screen_shown` | `level` id | The health screen stops or warns before a question is sent: `emergency` ("phone your vet now", nothing is sent) or `vet` (the "not a diagnosis" notice). Never the words that triggered it. | features/qa/index.js |
| `lesson_clip_play` | `course` id, `lesson` int | A draft lesson clip starts playing (lessonClips flag): the first play in a visit, and again after it played to its end; `puppy` or `kitten`, and the lesson number. Never the clip's words. | features/lessonclips/index.js |
| `lesson_clip_complete` | `course` id, `lesson` int | A draft lesson clip plays to its end (lessonClips flag): the same two. | features/lessonclips/index.js |
| `campaign_arrived` | `source` id, `medium` id, `campaign` id, `content` id, `invite` bool | The app is opened from a link with campaign tags (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, cleaned to short codes) or a waitlist invite (launchKit flag), once per page load. Only whether an invite came, never its code; never the page address. | features/launch/index.js |
| `launch_invite_shared` | `method` id | The share card is shared, downloaded or its link copied while it carries the person's waitlist invite link (launchKit flag): `share`, `download` or `link`. Never the link or the code. | features/launch/index.js |
| `survey_shown` | `survey` id, `questions` int | A pilot survey's offer card is shown on the Road (pilotSurveys flag), once per survey and install: `entry` or `exit`, and its number of questions (6 or 14). | features/pilotsurveys/index.js |
| `survey_started` | `survey` id, `questions` int | A pilot survey is opened for the first time (from the Road or Me). The same two. | features/pilotsurveys/index.js |
| `survey_completed` | `survey` id, `questions` int | Finish is pressed on a pilot survey's last question. The same two: never an answer, a choice or anything typed (the answers go only to `pilot_survey_responses`, 0043, or stay on the phone). | features/pilotsurveys/index.js |

The simulation events follow `docs/SIMULATION-ENGINE.md` (section 10): simulated time only, grades never free text.

The pilot events are added to `analytics_catalogue` by `supabase/migrations/0018_pilot.sql`. Feedback itself (what
happened, the picture, the screen and device details) goes only to the `pilot_feedback` table when the person presses
Send (`docs/pilot.md`), never through usage statistics; the pilot report's "usage in the last 7 days" counts these
events for the whole pilot, not per group, because events are never linked to an account.

### Adding an event

1. Add it, with its properties and types, to `www/js/app/features/analytics/catalogue.js`.
2. Add a row to the table above.
3. For the first-party store, insert it into `analytics_catalogue` in a new migration
   (`insert into public.analytics_catalogue (event, props) values ('my_event', '{"count": "int"}');`).
4. Send it with `track("my_event", { count: 3 })` from `core/util.js`. `tests/analytics.js` fails if an event the code
   sends is missing from the catalogue, the migration or this page.

Never rename an existing event (dashboards depend on the names).

## Decisions for legal review

These are the choices made, and the reasons, for the lawyer to confirm or change. Nothing here is legal advice.

1. **Opt-in everywhere, default off.** Under PECR (regulation 6) and the ePrivacy Directive, storing the install id
   and the consent marks on the phone, and reading them back, needs consent unless strictly necessary, and analytics
   is not strictly necessary. GDPR then needs a lawful basis for the processing; consent is used. The same opt-in is
   used outside the UK and EU (Switzerland, the US, New Zealand, "other"), because the place defaults to England until
   the person chooses one, so the app cannot reliably tell who is in the UK or EU at the first run, and one rule is
   simpler to explain. It could be relaxed for some places later.
2. **No event is treated as strictly necessary.** Usage statistics are for improving the course, not for providing
   it. The UK's Data (Use and Access) Act 2025 adds a PECR exception for storage used only for statistics to improve
   a service, with clear information and an easy way to object; it is not relied on here (commencement and conditions
   to be checked, and it would not cover EU users). Things the service must keep to work (certificates, passes,
   partner memberships) are not usage statistics; the Insights tab shows counts of them separately.
3. **Holding events before the answer.** Events from the first run wait in the page's memory and, so that a reload
   (choosing the kitten or rescue course reloads the page) does not lose them, in the browser tab's session storage:
   at most 50, at most an hour, deleted when the tab closes, on "No thanks" and once any answer is given, and sent
   only if the person agrees. Until the pilot dry run they were in memory only, for one page load (see P156). Please
   confirm this is acceptable. If not, set `HOLD_MAX` to 0 in `js/telemetry.js`: nothing is held, and time to first
   action and the first run's events will no longer be measured.
4. **Proof of consent.** The answer, the wording version and the time are kept on the phone only, not on the server,
   so that usage statistics are never linked to an account. The server has rows only for installs that agreed (the
   app sends nothing otherwise). Please confirm this is enough to show consent was given (GDPR article 7(1)).
5. **The install id is pseudonymous personal data.** It is random and not linked to an account, but it singles out a
   phone's events, so it is treated as personal data: consent as the basis, 13 months' retention, deletion on
   withdrawal. Combined with species, place (20 broad places) and language and a date, re-identification needs other
   information about a small group; the Insights tab merges groups under 3 installs, and only admins can read rows.
6. **PostHog (if used)** is a processor (a data processing agreement and the EU host are needed). It records when it
   receives each event, so with PostHog the time of day is known to PostHog even though the app never sends it.
   Withdrawal stops sending at once but does not delete what PostHog already holds for that install id; that needs a
   PostHog deletion (not automated) or a short PostHog retention setting. For these reasons the first-party store is
   recommended for the pilot, with PostHog left off.
7. **Sentry (error reports)** is not covered by the usage consent: it reports crashes only, on the basis of legitimate
   interests (keeping the app working). Please confirm. Each report is rebuilt on the device from an allow-list
   (`www/js/telemetry.js`, "Error reports"): the page address without query values or the part after `#` (invite,
   hand-over and sign-in codes), no IP address, user, cookies or headers but the browser's, no console messages, and
   emails, codes, tokens, typed text and the names the app holds replaced. SDK 11 ignores `sendDefaultPii`, so its
   `dataCollection` options are all off. `tests/privacy.js` checks what the real SDK would send (legal review P39).
8. **The privacy notice** (`www/privacy.html`) describes usage statistics as consent-based: what is sent, the random
   install id, the choice in Me, 13 months in our own database, PostHog (if used) as a processor, and the two storage
   keys. Its LEGAL P10 note (and `docs/legal-review-list.md`) points here.
9. **Children.** The course is for adults (accounts confirm 18 or over); nothing here changes that.
