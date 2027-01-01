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
| Interface wording (all sixteen `strings*.json` files, including the simulation, store readiness, live households, usage statistics consent, kitten live trial, server-side marking, pilot kit and accessibility wording added later) | all 2,824 keys, about 15,500 English words; plural keys have all six Welsh forms |
| Puppy course content (22 files: lessons, questions, try-its, games, breeds, places and their rules, local help, trial events, live schedule, road, badges, skills, puppy, cohort, access, prices) | 479 items, about 9,700 English words |
| Kitten course (`cats` flag: the seventeen `cat-*.json` files) | 409 items, about 1,330 texts and 10,800 English words |
| Pet insurance guide (`insurer.json`, `insurer` flag) | 13 items, about 340 English words |
| Puppy simulation wording (`sim2` flag: `content/cy/sim/`, the text of the ten sim data files that people see) | 387 texts, about 2,600 English words |
| Email templates (`emails/*.json`: every email and `layout.json`; `worker/email/src/templates.gen.json` rebuilt) | every item; the moderator alert and its footer added in December 2026 (`docs/i18n/translation-gaps.md`) |
| `meta.json` | `cy`, `cy-GB`, GBP, labels lowercased mid-sentence (as in English) |
| `prices.json` | market names, and the places lists copied from English (the translation check wants every plain list); prices, currencies and notes always come from the English file |

The simulation's data is not copied: `content/cy/sim/<file>.json` holds only the text fields (card titles, options
and their "why", hazards, rooms and spots, body language, bubbles, debriefs, result lines), with the ids they belong to.
`features/sim/data.js` (`localiseSimData`) lays them over the English data when the simulation loads, so numbers and
rules always come from the English and a translation cannot change how the puppy behaves. `tests/structure.js` checks
every text is there with the same placeholders, and that the translation holds no numbers or rules.

Codes, ids, answers, numbers and media addresses are copied from the English. Developer notes (`about`) stay in
English. The partner portal (`www/partners/`) still loads English only; its Welsh wording is ready for when it follows
the locale.

**Notifications** (`strings-notify.json`, behind the `nativePush` flag; `docs/notifications.md`) are drafted in
Welsh too: "Hysbysiadau" for notifications (the word iOS and Android use in Welsh), "nodiadau atgoffa" for reminders,
"oriau tawel" for quiet hours, "Nid nawr" for "Not now", "Fi" for Me, and the categories "Adegau hyfforddi",
"Deffro yn y nos", "Trosglwyddo yn y cartref", "Gwiriadau", "Awgrymiadau tymhorol", "Dyddiadau gofal", "Cyfarfodydd"
(meet-ups, as "Eich cyfarfodydd" in `strings-meetups.json`; added with `docs/followups.md`, draft for review). *Chi* forms
throughout. The two plural keys (`notify.ask.cap`, `notify.me.cap_n`) have all six forms; "{count} y dydd" does not
mutate. Draft for the reviewer like the rest.

**Referrals and gifting** (`strings-referrals.json` and the new keys in `strings-backers.json`, behind the `referrals`
flag; `docs/referrals.md`) are drafted in Welsh too: "Rhoi tocyn yn rhodd" for "Gift a pass", "Gwahodd ffrind" for
"Invite a friend", "Defnyddio cod" for "Redeem a code", "Tocyn Dysgwr" and "Tocyn Aelwyd" for the passes, "diolch" for
the referral thank-you, the badge "Cymydog da", and "Ddim yn derfynol" for the placeholder label. *Chi* forms
throughout. The gift consent sentence (`referrals.gift_consent`) is legal wording (LEGAL P81). Draft: it needs a
native speaker like the rest.

**Lifecycle messages** (`lifecycle.json`, `strings-lifecycle.json`, the five `emails/lifecycle_*.json` and the two
lifecycle lines of `emails/layout.json`; behind the `lifecycle` flag; `docs/lifecycle.md`) are drafted in Welsh:
"Negeseuon gan {brand}" for the Messages screen, "Y Ffordd" for the Road, "dod adref" for the puppy coming home,
"eich ci bach" when the companion has no name. *Chi* forms throughout, ’ for apostrophes. The plural countdown titles
(`lifecycle.device.title` and the countdown card) have all six forms. They must not read as veterinary advice. Draft:
every item needs the native reviewer.

**Sound and haptics** (`strings-sound.json`, behind the `soundEngine` flag; `docs/sound.md`) are drafted in Welsh:
"Sain a dirgryniad" as in Me, "synau’r ystafell" for room sounds, "Llai o synau" for "Fewer sounds", "capsiynau" for
captions, and the captions in square brackets as verb-nouns ("[cwyno]", "[cyfarth]", "[mewian]", "[canu grwndi]" for
purring). The first run's one-time question is "Troi’r synau ymlaen?" with "Troi’r synau ymlaen" and "Dim diolch", and
the kitten course says "Synau’r gath fach". *Chi* forms throughout. Draft, needs native review like the rest.

**Expert Q&A board** (`strings-qa.json`, behind the `expertQA` flag; `docs/expert-qa.md`) is drafted in Welsh too:
"Gofyn i arbenigwr" for "Ask an expert", "Holi'r arbenigwyr" for the board, "Milfeddyg", "Hyfforddwr cŵn" and
"Ymddygiadwr" for the professions, "Ffoniwch eich milfeddyg nawr" for "Phone your vet now", "Wedi'i wirio ar {date}"
for "Verified on", "Defnyddiol" for the helpful vote, "Datganiad o fuddiannau" for the declaration of interests,
"cymedrolwr" for moderator. *Chi* forms throughout; no plural keys (counts are written "Atebion: {count}"). The
emergency and "not a diagnosis" wording is safety wording (LEGAL P99). Draft: it needs a native speaker like the rest,
and "Ymddygiadwr" in particular should be checked.

**Store screenshot captions** (`store-captions.json`; `docs/store-polish.md`) are drafted in Welsh: one line per
screenshot, drawn by `scripts/store-screenshots.mjs --captions` and never shown in the app; "arhosfan" for a stop,
"prawf theori", *chi* forms, ’ for apostrophes. The trial caption now describes the realistic game ("funud wrth funud",
January 2027); every caption at most 65 characters (`captionMax`). Advertising wording: no rankings, ratings, prices or "am ddim". Draft:
the native reviewer and the legal (advertising) review.

**Micro-video hub** (`strings-video.json`, behind the `videoHub` flag; `docs/video.md`) is drafted in Welsh too:
"capsiynau" for captions, "trawsgrifiad" for transcript, "Arbed data" for Save data, "Fideos y gwersi" for the Me
card, "milfeddyg" and "ymddygiadwr" for the reviewers. *Chi* forms throughout. Draft: it needs a native speaker like
the rest. A clip with Welsh speech needs Welsh captions written by a Welsh speaker; until there is one, Welsh pages
show the English clip with English captions, labelled "English".

**Draft lesson clips** (`strings-lessonclips.json`, behind the `lessonClips` flag; `docs/lesson-clips.md`) are
drafted in Welsh: "Gwylio: tua {n} eiliad" for the button, "Drafft – heb ei adolygu gan filfeddyg eto" for the badge
("ymddygiadwr" for a behaviourist, as in the micro-video hub), "trawsgrifiad" and "capsiynau" as above. *Chi* forms.
Draft: it needs a native speaker. Welsh pages show no draft clip until a clip with Welsh speech and captions is listed.

**Service status** (`strings-status.json`, the `statusBanner` flag and `www/status.html`; `docs/status.md`) is
drafted in Welsh: "Hysbysiad am y gwasanaeth" for the banner's title, "Cau" for Dismiss, "Statws y gwasanaeth" for the
page; and `ask.helper_resting` in `strings.json` ("Mae’r cynorthwyydd yn gorffwys ar hyn o bryd…"). *Chi* forms.
Draft: it needs a native speaker. A notice the owner writes only in English shows in English on Welsh pages, marked
as English.

## Review

- **Packs:** `trial-run-business/review-packs/cy/` (Welsh text, 36 packs and sheets per area and place, including the
  simulation pack and four kitten-course packs, plus briefs and the reviewer guide), made with
  `node scripts/content-review.mjs export --locale cy --out <dir>`. The native speaker needs all 1,121 items (about
  19.5 hours by the script's estimate); the vet (369 items), behaviourist (354) and lawyer (245) need the Welsh of
  their items too, or a bilingual colleague's check that the Welsh says the same as the approved English.
- **Side by side:** `review-packs/cy/side-by-side/ui-wording.csv` (all interface wording, which is not in the packs;
  plural keys have one row per form) and `content.csv` (English and Welsh for every content text that differs from
  the English, including the email templates, the insurance guide and the simulation's text in `sim/`).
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
5. **Code that wrote English: fixed.** The puppy's mood and pose in the room (`puppy.drawing.*`), the tray labels
   (`puppy.room.do_feed`, `do_play`, `do_training`), "Done: " on the skill board (`skills.done`), "Next: … at …" in the
   live trial card (`trial.live-view.next_at`), the plate letter (`mark.learner_letter`: "D" in Welsh, drawn in the top
   bar, the certificate, the kitten record and the share card; the D shape is in `core/mark.js`), the media captions'
   `srclang` (now the caption file's own language, English until there are Welsh captions), and the certificate,
   which now compares the region id, not the English word "Other".
6. **Other English:** the brand name and tagline (`brand.json`); answers from "Ask about your puppy" (the AI service
   answers in English); app store listings; the `about` notes in the content files (developer notes, not shown).
   The Supabase sign-in email templates (`worker/email/auth-templates/`) are one English file each: the Welsh
   wording is in `emails/auth_*.json`, but Supabase sends one template for everyone.
7. **Sentences still built from pieces**, listed below (the counts are all plural keys now).
8. **The kitten course in Welsh** (behind the `cats` flag): all its content and `strings-cats.json` are in Welsh.
   With a kitten, English swaps "puppy" for "kitten" in the rest of the interface wording by pattern
   (`cats/course.js`, `kittenWords`), which does nothing to Welsh, so the screens shared with the puppy course have
   `cats.over.<key>` entries in Welsh (draft): the tab name, Me, the share card, the daily minute, "Cath fach yn
   cofio", the certificate's steps, household, live households, Ask and the insurer card. Cath fach is feminine: "y
   gath fach", "fy nghath fach", "i gath fach", "yr un gath fach", "amdani". **Confirm** these. `tests/cy.js` fails
   if road, learn, trial or Me says "ci bach" in kitten mode (lines naming both animals are fine). Still dog-only in
   kitten mode: the local links (`local.json` is content, with no kitten version) and the dog breeds in Match.

9. **The puppy simulation** (`sim2` flag, on by default: the default trial): translated (`strings-sim.json` and `content/cy/sim/`), draft like
   everything else. Its wording was still changing when it was translated: when the English changes, the structure
   test fails until the Welsh is updated.
10. **Server-side marking** (`serverMarking` flag, off): `strings-marking.json` (the notes on the Test screen, "Angen
    ei chadarnhau ar-lein" on the certificate, which is feminine after *tystysgrif*, and the server's error messages),
    draft like everything else. "marcio" for marking, "gweinydd" for the server. **Confirm** both.
11. **The pilot kit** (`pilot` flag, off; `strings-pilot.json`): "Send feedback", pilot codes and the pilot card in
    Me, draft like everything else. "Adborth" is used for feedback and "grŵp peilot" for a pilot group (cohort).
12. **The accessibility wording** (`strings-a11y.json`): "Dim terfyn amser" (the No time limit speed), "Y foment
    nesaf" (not "eiliad", which is kept for seconds: "{count} eiliad ar ôl", read out in the hazard room; the noun
    stays singular after the number and starts with a vowel, so no form mutates), "Cymorth a rhoi gwybod" for Support
    and reporting (as in "Rhoi gwybod am broblem"), the simulation's "Bysellau llythrennau" setting (Ymlaen, Gydag
    Alt+Shift, I ffwrdd; "Shift" kept, as "Ctrl" is elsewhere) and "Trawsgrifiad: {title}" (a colon, not "o", which
    would mutate a title it cannot change) for a video's transcript link. Draft like everything else. **Confirm**
    "Cymorth a rhoi gwybod" and "Y foment nesaf".
13. **Adaptive learning** (`adaptive` flag, off; `strings-adaptive.json`): "Eich dysgu" (Your learning), the bands
    "Dim digon o atebion eto", "Newydd ddechrau", "Yn dod yn ei flaen", "Cadarn", "Cryf", "Pam? Gwers {n}: {title}"
    for the link from a mistake to its card (a colon, so the title never needs to mutate) and "Ymarfer fy sgil
    gwannaf" (the skill names follow a colon, or "o ran", which does not mutate, for the same reason; "Ci bach yn
    cofio" follows "o'r adran", as elsewhere). Plurals have all six forms. Draft like everything else. **Confirm**
    "Yn dod yn ei flaen" and "Cadarn".
14. **The "Puppy's here" companion** (`companion` flag, off; `strings-companion.json` and `companion.json`, the plan
    and socialisation checklist): draft like everything else, and the English is itself waiting for the vet
    (`docs/companion.md`). "Cydymaith" for the companion, "cofnodion" for logs and records, "rhestr wirio
    cymdeithasoli" for the socialisation checklist, "pi-pi" and "pw-pw" for the toilet buttons, "trin llyngyr" for
    worming, "cyntun" for a nap, "hambwrdd ysbwriel" for a litter tray. Counts in the patterns are written as
    labels ("Damweiniau: 2"), so no number mutates. **Confirm** "cydymaith" and the toilet words.
15. **Seasons and weekly challenges** (`seasons` flag, off; `strings-seasons.json` and `seasons.json`): draft like
    everything else, and the English health tips are waiting for the vet (`docs/seasons.md`). Welsh follows the UK
    calendar, Bonfire Night included ("Noson Tân Gwyllt"). "Yr wythnos hon" for This week, "heriau wythnosol" for
    weekly challenges, "rhediad heriau" for the challenge streak ("wedi oedi, nid wedi'i golli"), "prawf cyflym" for
    the quick check, "sticeri", "Tymor tân gwyllt", "Peryglon y Nadolig", "Gwres yr haf". Plurals have all six
    forms. **Confirm** "rhediad heriau" and "sticeri".
16. **Replay and coaching** (`replay` flag, off; `strings-replay.json`, `docs/replay.md`): "Ailchwarae’r diwrnod",
    "gofalwr gofalus" for the careful carer (as in `strings-sim.json`), "adeg" (fem.) for a moment of the day, as
    "adegau gofal" in the live trial ("Adeg gynharach", "Adeg ddiweddarach"), and the tips as "Y tro nesaf, …". The
    minutes unsettled are a label ("Anniddig: {m} mun"), so no number mutates. Draft like everything else. **Confirm**
    "adeg" and "Ailchwarae".
17. **The realistic kitten trial** (`kitSim` flag, off; `strings-kitsim.json` and `content/cy/kitsim/`,
    `docs/kitten-sim.md`): the puppy simulation's engine with the kitten's data. "Treial cath fach realistig",
    "diwrnod allweddol" and "gofalwr gofalus" as in `strings-sim.json`, "ystafell ddiogel" for the safe room (as in
    `cat-*.json`), "hambwrdd", "postyn crafu", "tegan gwialen", "bocs cuddio", "cawell cario" as in
    `strings-cats.json`, "rasio gwyllt" for the zoomies, "ysbaddu" for neutering. The kitten is feminine throughout
    ("hi", "ei chynffon", "iddi"). Rooms and counts are labels ("Ystafell: cegin", "pethau i’w gwirio ({n})"), and the
    ages are "{weeks} wythnos oed", so no number or article has to mutate. Draft like the English, which waits for the
    vet and behaviourist. **Confirm** "rasio gwyllt" and "tegan gwialen".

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

**Fixed in the i18n follow-up (feat/i18n-more):** plural keys (all six forms) for `router.points`, `router.pts`,
`me.pts`, `circles.minutes`, `learn.lessons.cards`, `trial.live-view.days`, `trial.reminders.you_have_minutes`,
`puppy.accessories.after_stops`, `certificate.live_trial_over_real_days`,
`trial.reminders.calendar_file_downloaded_open_it`, and `daily.day_streak_paused`; whole sentences for the sign-in
email (`account.emailed_sign_in_link`), the certificate check (`account.breeder_can_check`), joining a household
(`account.youve_joined_the_household`), the area in Local (`local.your_area_saved`, `saved_area`, `links_are_for`,
`search_there_for_area`, `opens_with_area`), the hand-over (`handover.someone_handed_you_the_puppy`), the advert
game (`games.advert.warning_sign_missed`, `fine_flagged_by_mistake`), the first-run screen reader text
(`onboarding.dog_happy`, `dog_drag_to_the_garden_door`), the catch-the-sit line (`trial.view.say_yes_the_moment`),
the live trial's game and calm lines (`trial.live.done_game`, `done_calm`), the prototype note in Me
(`me.prototype_lesson_and_test_content_cloud`), the room's tap hint (`puppy.room.tap_to_show_a_trick`,
`tap_to_say_hello`) and the kitten's tricks (`cats.room.trick_done`, so the Welsh can start with "Mae"). English
output is unchanged.

**Fixed in the loose-ends work (feat/loose-ends):** plural keys (all six forms) for `circles.min_up_to_people`,
`trial.live-view.min`, `util.h_min`, `util.min_s` (the countdowns: "2 funud 30 eiliad", "2 awr 02 funud"),
`games.sit.training_of_sits_marked_on` ("2 o 3 gwaith"), `games.walk.walk_of_calls_right_and`,
`trial.view.of_calls_right` ("4 o 6 phenderfyniad", "1 o 2 benderfyniad") and, in the kitten course,
`cats.trial.n_days` ("2 ddiwrnod") and `cats.trial.min`; whole sentences in place of a number word for the trial's
days (`trial.view.three_days_with_a_puppy`, `seven_days_with_a_puppy`, `three_days_with_a`, `seven_days_with_a`,
`what_three_days_cost`, `what_seven_days_cost`) and the kitten course's (`cats.trial.days_with_3`, `days_with_7`,
`title_days_3`, `title_days_7`). `onboarding.10_points` stays as it is: it is always ten ("+10 pwynt"). `tests/cy.js`
checks the mutated forms. English output is unchanged.

**Still built from pieces or counted in code (a German-style fix is still needed):**

- *Sentences from pieces:* `local.links_checked` (filled with the English `how_checked` from the links data);
  `trial.live.by`, `your_turn`, `s_turn`; `trial.reminders.your_turn` / `s_turn`;
  `places.and_its_handover_steps_are`; `test.view.law_questions_use_uk_law`; `puppy.tricks.in`; `road.is`;
  `progress.stop_done_is_now`; `share.and`, `and_i`; `test.view.seconds_in_a_living_room` and
  `trial.view.at_speed_one_puppy_hour` (the speed label goes through `midSentence`); `trial.live-view.missed`,
  `missed_today`, `now_3` + `until`; in the kitten course `cats.cert.trial_line` + `live_days` and
  `cats.cert.message` + `msg_live` / `msg_quick`.

## The adult rescue dog course (`rescue` flag)

All of `rescue-*.json` (13 files) and `strings-rescue.json` are in Welsh, and all of it is draft for the native
speaker (`docs/rescue-track.md`).

**Terms:**
- "canolfan achub" for a rescue
- "mabwysiadu" for adopting
- "ffi fabwysiadu" for the adoption fee and "contract mabwysiadu" for the contract (or should it be "cytundeb mabwysiadu"? to check)
- "gwiriad cartref" for a home check
- "setlo" for settling in
- "datgywasgu" for decompression, with the rule of thumb given in full the first time
- "ymddygiadwr" for a behaviourist (ymddygiadwr cymwys)

**The course name** is "Mabwysiadu ci achub sy’n oedolyn", and the course choice is "Ci achub sy’n oedolyn".

**Rewording in code:** shared screens turn "ci bach" into "ci", keeping the mutation the sentence already has ("ci",
"gi", "nghi"; "cŵn"). Where that reads badly, `rescue.over.<key>` holds Welsh of its own. For example, the age line
uses "oedolyn" so that it reads after "yn" ("Mae Rex yn oedolyn").

**To check:** whether "datgywasgu" is understood, or whether a phrase such as "cyfnod setlo" is better.

## Offline-first households (`strings-offline.json`)

Behind the `offlineHouseholds` flag (off; `docs/offline-households.md`): the offline banner ("Rydych chi all-lein"),
"{count} cam yn aros i gysoni", "Wedi cysoni", and the notes when something done offline did not count ("wnaeth ...
ddim sefyll", "dadwneud", "cofnod yr aelwyd"). Plural keys have all six Welsh forms; the soft and nasal mutations of
"cam" ("gam", "cham") follow the number and need checking. A machine-assisted draft like the rest: **needs a native
speaker** before the flag is switched on for Welsh.


**Search pages** (`seo.json`, `www/guides/cy/`, `docs/seo.md`; not published, `config.js` `seo.publish` off): page
titles ("Cael {breed}: rhestr wirio", "Cael ci bach {in}: rhestr wirio"), notices ("Drafft. Heb ei adolygu eto gan: …")
and the "yn <lle>" phrases with their mutations ("yng Nghymru", "yng Ngogledd Iwerddon", "yng Nghanton Zürich").
Foreign names were left unmutated ("yn Berlin", "yn Bremen"). Draft without a native speaker: to check, especially the
mutations and the titles, which are what people see in search results.

**Topic guides** (`seo.json` `topics` and the `topic-`, `clip-`, `match-`, `eyes-` items; `www/guides/cy/how-to-…html`,
docs/seo.md "Topic guides"): "canllaw" for guide, "gwers" for lesson ("O wers {n}" with the soft mutation, "Agor gwers
{n}"), "paru bridiau" for the breed matcher, "cwrs cath fach", "cwrs ci achub", "hyfforddi i fynd i'r tŷ bach" for toilet
training, "cegu" for mouthing. Draft without a native speaker: to check, especially the mutations after "o" and "am"
and the titles.

## Partner portal, second version (`partners2` flag)

`strings-partners2.json` (the app's `partners2.*` keys: the name and certificate choices in Me, "Issued with" on the
certificate, the hand-over pack) and `emails/partner_bulk_invite.json` are Welsh **drafts** for the native speaker
(`docs/partners2.md`). The portal keys (`portal.*`) in the Welsh file are the English, on purpose: the portal and the
certificate check's "Issued with" line are English only and never read the Welsh file; the keys are there so the key
check passes. Translate them only if the portal is ever offered in Welsh.

**Terms:** "pecyn trosglwyddo" for the hand-over pack; "Cyhoeddwyd gyda {org}" for "Issued with {org}".

**To check:** the two consent sentences recorded word for word (`partners2.name.wording`, `partners2.cert.wording`,
and their "stop" versions), which are a record of what the person agreed to (legal review P85), and the bulk
invitation's footer, which gives the reason for the email (P86).

## Podcasts and panels (`strings-podcasts.json`, `podcasts.json`)

Behind the `podcasts` flag (off; `docs/podcasts.md`). The wording for Listen and its player: "Gwrando" for Listen,
"podlediad" for the podcast, "trafodaeth panel", "trawsgrifiad" (as the existing Listen card), "adrannau" for an
episode's chapters (to keep "pennod" for the episode itself), "amserydd cysgu" for the sleep timer, "Buddiannau a
ddatganwyd" for declared interests, "bysellau hwylus" for keyboard shortcuts. Plural keys have all six forms; the
mutations after numbers ("funud", "ganlyniad", "chanlyniad", "bennod") are a best guess. `podcasts.json` has no
episodes yet; translated titles and summaries go in when there are some. A machine-assisted draft: **needs a native
speaker** before the flag is switched on for Welsh.

## Research data (`strings-research.json`)

Behind the `research` flag (off; `docs/research-data.md`): the research consent card in Me ("Defnyddio eich atebion ar
gyfer ymchwil"), the consent screen, the offer after a check-in ("Un peth arall, os hoffech chi") and withdrawal
("Stopio defnydd ymchwil"). *Chi* forms throughout, ’ for apostrophes. `research.stopped_past` has all six plural
forms. The consent, withdrawal and "cannot be called back" sentences are legal wording (LEGAL P113): the Welsh must say
exactly what the English says once the lawyer has approved it. A machine-assisted draft: **needs a native speaker**
before the flag is switched on for Welsh.

## Added with the regional editions (drafts)

`strings-langs.json` (the variant note and reload offer in Settings) and the Welsh translation of the US edition's
four extra rules (`us-edition.json` items; `usEdition` flag, off; `docs/i18n/us-edition.md`) are drafts for the native
speaker. `regional-german.json` is data and stays as in English. To see what is missing or out of date in Welsh, and to
send it to a translator as XLIFF or CSV: `node scripts/tm.mjs report --locale cy` and `export` (`docs/langs.md`).

## Home-screen widgets (`widgets.json`, `strings-widgets.json`)

Behind the `widgets` flag (off; `docs/widgets.md`), with the Android widget strings in
`android/app/src/main/res/values-cy/trialrun_widget.xml`. "Teclyn" for a widget, "sgrin gartref" for the home screen,
"Sgrin Glo" for the Lock Screen, "Gweithgareddau Byw" for Live Activities (Apple's Welsh term is not confirmed), "shifft
nos" (as the badge), "Nesaf" for the next task. The mood words ("Bodlon", "Eisiau chi", "Yn cysgu", "Ar ddihun") are
the game's, never health states; the note ends "Ffoniwch eich milfeddyg". A machine-assisted draft: **needs a native
speaker** before the flag is switched on for Welsh.

## Council and examiner portal (`councilPortal` flag)

`strings-council.json` (the app's `council.*` keys: a council's link, Me's Councils card, the examiner hand-off) and
`examiners.json` are Welsh **drafts** for the native speaker (`docs/council-portal.md`). The portal keys
(`portal.council.*`, `portal.tab.*`, `portal.type.examiner`, `portal.activity.*`) are the English, on purpose, as for
partners2: the portal is English only.

**Terms:** "cyngor" for a council, "cysylltu" for linking, "sefydliad arholi" for an examiner organisation,
"trosglwyddo" / "trosglwyddiad" for the hand-off, "tynnu'n ôl" for withdraw, "llai na 5" for "fewer than 5".

**To check:** the consent sentences recorded word for word (`council.wording`, `council.me.stop_wording`,
`council.ho.wording`, `council.ho.withdraw_wording`; legal review P123 and P125). "gyda {org}" is used instead of
"â/ag {org}" so that no mutation depends on the organisation's name; confirm that reads naturally. The
"not the official test" text in `examiners.json` is legal wording (P127).

**Me in sections** (`strings-megroups.json`, behind the `meGroups` flag; `docs/me-groups.md`) is drafted in Welsh:
"Eich ci bach a’ch cynnydd" (with a kitten "Eich cath fach a’ch cynnydd"), "Nodiadau atgoffa a hysbysiadau", "Gosodiadau a hygyrchedd", "Cymuned a phartneriaid",
"Cyfrif, preifatrwydd a data", "Neidio i adran" for the contents list, "Rhagor o opsiynau …" for the "More …"
disclosures. Draft, for a native speaker. **To check:** the counts after a number ("{count} math o nodyn atgoffa",
"{count} fath" for two; "{got} o {total} bathodyn"), and "Heb fewngofnodi" / "Wedi mewngofnodi" for the account status.

**Public website** (`site.json`, `www/site/`, `docs/site.md`; December 2026): a machine-assisted Welsh **draft** of all
218 texts (234 since January 2027), for the native-speaker reviewer (and the lawyer, as advertising copy, as for the
English). Since January 2027 `scripts/site-pages.mjs` writes the Welsh pages (`site/cy/`, `docs/sitelangs.md`), hidden
while the `siteLangs` flag is off and with "Cyfieithiad drafft, heb ei adolygu eto." at the top until
`site-settings.json` marks Welsh reviewed. **Confirm** the tagline "Byw gyda’r ci cyn i chi gael y ci." and "Mae’r
wefan hon ar gael yn Saesneg, Almaeneg a Chymraeg." (the languages line once the pages are public). Formal "chi" as in the app; "cwrs i berchnogion sy’n dysgu" for the learner-owner course, "ci bach rhithwir"
for the virtual puppy, "canolfannau achub a bridwyr" for rescues and breeders, "ymweliad cartref" for a home-check
visit, "pecyn mabwysiadu" for an adoption pack, "hysbyseb amheus" as in the game, "Hafan", "Amdanom ni", "Cymorth"
and "Tudalen gymorth" in the footer, "plât D" turning into "plât P" as in the app. Numbers come in through
placeholders, so the noun after them is singular and unmutated ("{lessons} gwers fer", "{days} diwrnod allweddol");
**confirm** these read well with the real figures. **Confirm** "foot-languages" (the site is in English, German and
Welsh versions will follow): change it when the Welsh pages are built. Full list: `docs/i18n/translation-gaps.md`.
