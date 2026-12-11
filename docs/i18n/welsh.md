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
| Interface wording (`strings.json`, `strings-payments.json`, `strings-review.json`, `strings-partners.json`, `strings-emails.json`, `strings-insurer.json`, `strings-cats.json`) | all 1,862 keys, about 11,400 English words; plural keys have all six Welsh forms |
| Puppy course content (22 files: lessons, questions, try-its, games, breeds, places and their rules, local help, trial events, live schedule, road, badges, skills, puppy, cohort, access, prices) | 479 items, about 9,700 English words |
| Kitten course (`cats` flag: the seventeen `cat-*.json` files) | 409 items, about 1,330 texts and 10,800 English words |
| Pet insurance guide (`insurer.json`, `insurer` flag) | 13 items, about 340 English words |
| Email templates (`emails/*.json`, 13 emails; `worker/email/src/templates.gen.json` rebuilt) | 107 items, about 970 English words |
| `meta.json` | `cy`, `cy-GB`, GBP, labels lowercased mid-sentence (as in English) |
| `prices.json` | market names, and the places lists copied from English (the translation check wants every plain list); prices, currencies and notes always come from the English file |

Codes, ids, answers, numbers and media addresses are copied from the English. Developer notes (`about`) stay in
English. The partner portal (`www/partners/`) still loads English only; its Welsh wording is ready for when it follows
the locale.

## Review

- **Packs:** `trial-run-business/review-packs/cy/` (Welsh text, 35 packs and sheets per area and place, including four
  kitten-course packs, plus briefs and the reviewer guide), made with
  `node scripts/content-review.mjs export --locale cy --out <dir>`. The native speaker needs all 896 items (about 17.5
  hours by the script's estimate); the vet (261 items), behaviourist (183) and lawyer (245) need the Welsh of their
  items too, or a bilingual colleague's check that the Welsh says the same as the approved English.
- **Side by side:** `review-packs/cy/side-by-side/ui-wording.csv` (all interface wording, which is not in the packs;
  plural keys have one row per form) and `content.csv` (English and Welsh for every content text, including the email
  templates and the insurance guide, which the packs do not cover).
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
5. **Code that still writes English** (each needs a wording key; the German i18n work fixed the plate labels, the
   message to a breeder, the chewed things, lines, taps and the "You" comparisons): the puppy's mood in
   the room (`puppy/drawing.js`: "relaxed", "asleep", "yawning", "overexcited"); the room's item labels "feed",
   "play", "training"; "Done: " on the skill board (`skills.js`, screen reader text); "Next: ... at ..." in the live
   trial card (`trial/live-view.js`); the plate letter "L" drawn in the top bar, the certificate, the kitten record
   and the share card (`router.js`, `certificate.js`, `cats/cert.js`, `share.js`: a Welsh learner has a **D** plate);
   the media captions' `srclang="en"`. The certificate compares the saved region
   with the English word "Other" (`certificate.js`), so the Welsh "Arall" shows as a region name: the code should
   compare the region id instead.
6. **Other English:** the brand name and tagline (`brand.json`); answers from "Ask about your puppy" (the AI service
   answers in English); app store listings; the `about` notes in the content files (developer notes, not shown).
   The Supabase sign-in email templates (`worker/email/auth-templates/`) are one English file each: the Welsh
   wording is in `emails/auth_*.json`, but Supabase sends one template for everyone.
7. **Number wording** that is not a plural key yet, listed below.
8. **The kitten course in Welsh** (behind the `cats` flag): all its content and `strings-cats.json` are in Welsh, but
   with a kitten the English swaps "puppy" for "kitten" in the rest of the interface wording by pattern
   (`cats/species.js`, `kittenWords`), which does nothing to the Welsh: about 100 keys still say "ci bach" (puppy) in
   kitten mode (for example "Eich ci bach" in Me, the live trial and hand-over wording). Welsh needs a real kitten
   version of each (cath fach is feminine: "y gath fach", "ei chath fach", pronouns hi/iddi/amdani), so the fix is a
   `cats.over.<key>` entry in English for every key that mentions a puppy, which Welsh then translates, rather than a
   Welsh pattern. `tests/cy.js` counts what is left.

9. **The puppy simulation** (`sim2` flag, off): its wording (`strings-sim.json`, 574 keys, about 2,500 English words)
   and its data files (`www/content/en/sim/`) are not translated yet, because they are still changing. Keep `sim2`
   off for Welsh until they are; `tests/structure.js` and `tests/cy.js` list `strings-sim.json` as not yet translated.

## Wording that needed a structural fix

Welsh needs every sentence whole (word order, and mutations after "a", "i", "o", numbers and possessives) and plural
forms for zero, one, two, few, many and other.

**Fixed by the German i18n work (on main), and the Welsh now uses the new keys:** plural keys with all six Welsh
forms for `ui.and_see_me_for_your`, `daily.day_streak`, `daily.best_streak_days`,
`learn.review.you_found_hard_back_for`, `test.view.you_stepped_in_after_the`, `test.view.early_taps_cost`,
`test.view.of_6_hazards_found_wrong`, `trial.live-view.accidents`, `trial.live-view.chewed`,
`games.advert.and_harmless_flagged`, `share.we_are_from_p_plate`, `share.they_are_from_p_plate`; whole sentences for
the hand-over (`household.hand_over_now_on_duty`, `household.hand_over_you_are_on_duty`), night duty
(`trial.live.woke_and_cried_*`), cover (`trial.live-view.you_now_cover_moments`, `now_covers_moments`), the P-plate
share lines (`share.we_have_earned_p_plate`, `share.they_have_earned_p_plate`), the message to a breeder
(`certificate.message.quick`, `.3`, `.7`), the chewed things (`trial.quick.shoe`, `phone_charger`, `cushion`) and the
plate labels (`mark.*`). The Welsh no longer drops any placeholder.

**Still built from pieces or counted in code (a German-style fix is still needed):**

- *Counts that should be plural keys:* `router.points`, `router.pts`, `me.pts`, `onboarding.10_points`,
  `circles.minutes`, `circles.min_up_to_people`, `learn.lessons.cards`, `trial.live-view.days`,
  `trial.live-view.min`, `trial.reminders.you_have_minutes`, `puppy.accessories.after_stops`, `util.h_min`,
  `util.min_s`, `certificate.live_trial_over_real_days`, `trial.view.days_with_a_puppy`, `trial.view.days_with_a`,
  `trial.view.what_days_cost`, `trial.reminders.calendar_file_downloaded_open_it`,
  `games.sit.training_of_sits_marked_on`, `games.walk.walk_of_calls_right_and`, `trial.view.of_calls_right`. The
  Welsh avoids the mutation by putting the number after a label or using "{n} o {m}"; a plural key would read better.
- *Sentences from pieces:* `account.weve_emailed_a_sign_in` + `open_it_on_this_device`;
  `account.a_breeder_or_rescue_can` + `the_certificate_check_page` + `it_shows_your_first_initial`;
  `account.youve_joined` + `the_household`; `local.your_area` + `saved_on_this_phone_only`; `local.saved`;
  `local.links_below_are_for` + `you_can_change_where_you` + `me_settings`; `local.search_there_for`;
  `local.opens_with` + `filled_in`; `local.links_checked` (filled with the English `how_checked` from the links data);
  `handover.has_handed_you_the_puppy_2`; `trial.live.by`, `your_turn`, `s_turn`; `trial.reminders.your_turn` /
  `s_turn`; `daily.paused`; `games.advert.missed`, `flagged_by_mistake`; `onboarding.happy` +
  `drag_to_the_garden_door` (screen reader text); `trial.view.say` + `yes` + `the_moment_its_bottom_touches`;
  `trial.live.with_a_game_expect_more`, `calm_and_quiet_then_back`; `me.unless_you_sign_in`;
  `places.and_its_handover_steps_are`; `test.view.law_questions_use_uk_law`; `puppy.room.tap_to` + `show_a_trick` /
  `say_hello`; `puppy.tricks.in`; `road.is`; `progress.stop_done_is_now`; `share.and`, `and_i`;
  `test.view.seconds_in_a_living_room` and `trial.view.at_speed_one_puppy_hour` (the speed label goes through
  `midSentence`); `trial.live-view.missed`, `missed_today`.
