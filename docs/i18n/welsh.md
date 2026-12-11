# Welsh (Cymraeg)

A complete Welsh draft of the app for the Wales pilot: every wording key and every content file, in
`www/content/cy/`. Nothing is reviewed yet: **every Welsh item is `draft` and needs a native speaker**, and the
health, behaviour and law items also need the vet, behaviourist and lawyer, as the English do. Style, register
("chi") and terms: `docs/i18n/glossary-cy.md`.

## Switching it on

Welsh is off in `www/config.js`. To offer it, add it to the locales (and run `npm run sw` if files changed):

```js
locales: ["en", "cy"],
```

The language picker then appears in Me, and a browser set to Welsh (`cy`, `cy-GB`) gets Welsh on its first visit. The
page's `lang` attribute is "cy", numbers and dates use `cy-GB`, and prices stay in pounds. `tests/cy.js` switches Welsh
on for itself by serving a changed `config.js`, so the real file stays as it is until launch.

## What is translated

| | Count |
|---|---|
| Interface wording (`strings.json`, `strings-payments.json`, `strings-review.json`, `strings-partners.json`) | all keys, about 9,000 English words |
| Content (22 files: lessons, questions, try-its, games, breeds, places and their rules, local help, trial events, live schedule, road, badges, skills, puppy, cohort, access) | 479 items, about 1,130 texts and 9,600 English words |
| `meta.json` | `cy`, `cy-GB`, GBP |
| `prices.json` | market names only; prices, currencies and notes always come from the English file |

Codes, ids, answers, numbers and media addresses are copied from the English. Developer notes (`about`) stay in
English. The partner portal (`www/partners/`) still loads English only; its Welsh wording is ready for when it follows
the locale.

## Review

- **Packs:** `trial-run-business/review-packs/cy/` (Welsh text, one pack and sheet per area and place, briefs, the
  reviewer guide), made with `node scripts/content-review.mjs export --locale cy --out <dir>`. The native speaker
  needs all 474 items (about 11.5 hours by the script's estimate); the vet, behaviourist and lawyer need the Welsh of
  their items too, or a bilingual colleague's check that the Welsh says the same as the approved English.
- **Side by side:** `review-packs/cy/side-by-side/ui-wording.csv` (interface wording, which is not in the packs; plural
  keys have one row per form) and `content.csv` (English and Welsh for every content text).
- **In the app:** read it through on a phone with Welsh switched on, in review mode (`?review=1`). `tests/cy.js`
  lists any English left on a Welsh screen.
- Returned sheets are imported as usual with `--locale cy` (`docs/content-review.md`).

## Wales, the Welsh Language Standards and partners

The Welsh Language Standards (Welsh Language (Wales) Measure 2011) bind the bodies named in regulations: councils,
national park authorities, the Welsh Government, health boards, many public bodies and some regulated sectors. They do
not usually apply to a private company like us, and nothing obliges this app to be in Welsh.

But many of the partners we want in Wales are bound by the Standards or have their own Welsh language schemes or
policies: councils (animal welfare and licensing teams, libraries), and a number of charities and funders.
A council cannot easily promote, link to or fund an English-only service to the public, and some will ask for Welsh as
a condition of working with us. A Welsh version, offered as an equal choice (not hidden), makes those partnerships
possible and is a courtesy to the people of Wales; about one in six people in Wales speak Welsh, many of them
preferring it for services. If a partner needs a formal statement, the Commissioner's guidance for businesses
(the "Cynnig Cymraeg" recognition scheme) is the place to start.

## Still to do before a Welsh launch

1. **Native-speaker review** of all wording and content (above), and the specialist checks of the Welsh.
2. **Legal pages:** `privacy.html`, `terms.html`, `join.html` (waitlist), `verify.html` (certificate check),
   `support.html` and `delete-account.html` are English only. The privacy notice and terms need a Welsh version
   checked by the lawyer, or a clear statement that the English is the binding text.
3. **Law content for Wales.** The translation is faithful to the English, which is written for England in places
   (Lucy's Law dates, the tenancy rule, "in England" in some questions and lessons, the shock collar advice, though
   they have been banned in Wales since 2010). The lawyer should check every law item from a Welsh reader's view.
4. **Local links data:** `www/data/local-links.json` (organisation names, notes, how the links were checked) and
   `www/data/partners.json` are one English file for every language. They need a Welsh version, and Welsh-language
   pages where the organisation has them (GOV.UK and many councils do, for example). For now English shows in Local
   help.
5. **Code that still writes English** (these need a wording key; most come with the German work, see below):
   the plate letters "L" and "P" in the mark, the certificate and the share card (Welsh learners have a **D** plate);
   the plate labels for screen readers ("L-plate: learner owner", "P-plate: passed"); the puppy's mood in the room
   ("relaxed", "asleep"); the room's labels "feed", "play", "training"; "Done: " on the skill board; "dog", "seven",
   "three" and "three-day" in the message to a breeder; "line"/"lines", "tap"/"taps", "thing"/"things"; "Next: ... at
   ..." in the live trial; comparisons with the English word "You" in the household and live trial code (they break
   when "You" is translated); the media captions' `srclang="en"`.
6. **Other English:** the brand name and tagline (`brand.json`); answers from "Ask about your puppy" (the AI service
   answers in English); emails from the accounts service (sign-in links, invites); app store listings; the
   `about` notes in the content files (developer notes, not shown).
7. **Number wording** that is not a plural key yet, listed below.

## Wording that needed a structural fix

Welsh needs every sentence whole (word order, and mutations after "a", "i", "o", numbers and possessives) and plural
forms for zero, one, two, few, many and other. When the Welsh was written, these English keys built sentences from
pieces or chose singular/plural in code. The Welsh was written to work with the pieces (a colon, "{n} o {m}", a
reordered sentence), but each should become one whole-sentence key or a plural key:

**Plurals and counts**: `router.points`, `router.pts`, `me.pts`, `onboarding.10_points`, `ui.one_more_thing` /
`ui.more_things` / `ui.and_see_me_for_your`, `daily.day_streak`, `daily.best_streak_days`, `circles.minutes`,
`circles.min_up_to_people`, `learn.review.one_question` / `questions` / `you_found_hard_back_for`,
`learn.lessons.cards`, `test.view.sign` / `signs` / `you_stepped_in_after_the`, `test.view.point` / `points` /
`early_taps_cost`, `test.view.of_6_hazards_found_wrong`, `trial.live-view.accident` / `accidents`,
`trial.live-view.days`, `trial.live-view.min`, `trial.live-view.chewed`, `trial.reminders.you_have_minutes`,
`share.stop` / `stops`, `puppy.accessories.after_stops`, `util.h_min`, `util.min_s`,
`certificate.live_trial_over_real_days`, `trial.view.days_with_a_puppy`, `trial.view.days_with_a`,
`trial.view.what_days_cost`, `games.advert.and_harmless_flagged`, `trial.reminders.calendar_file_downloaded_open_it`,
`games.sit.training_of_sits_marked_on`, `games.walk.walk_of_calls_right_and`, `trial.view.of_calls_right`.

**Sentences from pieces**: `account.weve_emailed_a_sign_in` + `open_it_on_this_device`;
`account.a_breeder_or_rescue_can` + `the_certificate_check_page` + `it_shows_your_first_initial`;
`account.youve_joined` + `the_household`; `local.your_area` + `saved_on_this_phone_only`; `local.saved`;
`local.links_below_are_for` + `you_can_change_where_you` + `me_settings`; `local.search_there_for`;
`local.opens_with` + `filled_in`; `local.links_checked` (filled with the English `how_checked` from the links data);
`handover.has_handed_you_the_puppy_2`; `household.are` / `is` + `hand_over_now_on_duty`;
`trial.live.you_were` / `was` + `on_night_duty`; `trial.live-view.now_cover` / `now_covers` + `moments`;
`trial.live.by`, `your_turn`, `s_turn`; `trial.reminders.your_turn` / `s_turn`; `daily.paused`;
`games.advert.missed`, `flagged_by_mistake`; `onboarding.happy` + `drag_to_the_garden_door` (screen reader text);
`trial.view.say` + `yes` + `the_moment_its_bottom_touches`; `trial.live.with_a_game_expect_more`, `calm_and_quiet_then_back`;
`me.unless_you_sign_in`; `places.and_its_handover_steps_are`; `test.view.law_questions_use_uk_law`;
`puppy.room.tap_to` + `show_a_trick` / `say_hello`; `puppy.tricks.in`; `road.is`; `progress.stop_done_is_now`;
`share.and`, `and_i`, `have_earned_p_plate`, `are_from_p_plate` (the code passes the English "their"/"our");
`test.view.seconds_in_a_living_room` and `trial.view.at_speed_one_puppy_hour` (the speed label is lowercased in code);
`trial.live-view.missed`, `missed_today` (labels lowercased in code).

**Placeholders the Welsh leaves out on purpose**, because the code fills them with English words:
`games.advert.and_harmless_flagged` ({v1}: "line"/"lines"), `household.hand_over_now_on_duty` ({v1}: " is"/" are"),
`share.have_earned_p_plate` and `share.are_from_p_plate` ({our}), `test.view.of_6_hazards_found_wrong` ({v1}:
"tap"/"taps"), `trial.live-view.chewed` ({v1}: "thing"/"things"). `tests/cy.js` allows exactly these.
