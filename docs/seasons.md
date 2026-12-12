# Seasons and weekly challenges (B7)

A small challenge each week, made from things already in the course, and seasonal tips when they matter where the
learner lives: fireworks season, Christmas hazards and summer heat. Behind the `seasons` flag, **off** by default.
**Streaks pause, never punish; rewards are cosmetic.** Every seasonal tip and quick-check question is a **draft**
waiting for a vet (and, for the fireworks and visitors items, a behaviourist); the review list is at the end.

## Where it is

| Piece | Where |
|---|---|
| Calendar | `www/js/app/features/seasons/calendar.js`: pure functions (no app state), so Node tests can import it. Seasonal windows, ISO weeks, the weekly rotation, the challenge streak |
| Rules and state | `features/seasons/index.js`: content, the date and its test hook, what is on, `S.seasons`, completion rules (watching the existing games, the daily question, Try its and the practice room), stickers, the badge |
| Screens | `features/seasons/view.js`: the This week card (Road, above the road; Me, above the badges), the This week screen, the quick checks, the seasonal look (`data-season` on `<html>`) |
| Loading | `main.js`: three `later(on("seasons"), ...)` lines. Flag off: no module, content or wording is fetched |
| Content | `www/content/<locale>/seasons.json`: three events (`fireworks`, `christmas`, `summer`), each with an intro, four tip cards and three quick-check questions (puppy and kitten versions), and the five weekly `challenges`. Every item `draft` |
| Wording | `www/content/<locale>/strings-seasons.json` (English; German and Welsh drafts) |
| Style | `www/css/seasons.css` |
| Review | Area `seasons` in `features/review-plan.js` (vet and behaviourist; the challenges, which only name existing activities, go to the native speaker for translations) |
| Adaptive | `SEASON_TAGS` in `features/adaptive/map.js` (each question to its lesson card, per course); `noteLearning("season:<id>")` on each answer; the Why? link opens that card. Checked by `tests/adaptive.test.mjs` |
| Tests | `tests/seasons.js` (browser, in the app job and in `tests/a11y.js` section 8) |
| Flags | `seasons` (off) and `seasonEvents` (`["fireworks", "christmas", "summer"]`) in `core/flags.js` and `www/config.js`; `REMOTE_POLICY` lets the remote switches turn `seasons` **off** only, and **narrow** `seasonEvents` (switch an event off, never add one) |

## Weekly challenges

One challenge a week, the same for everyone: the week number (Monday to Sunday, counted from the learner's local
date) picks it from a fixed rotation, so it needs no server and works offline. It changes on Monday.

| Order | Id | Done when (this week, after the feature is on) | Links to |
|---|---|---|---|
| 1 | `food-perfect` | A full run of Safe to eat? with every food right | the game; lesson 6 |
| 2 | `daily-three` | The daily question answered on three different days (two on one day count once) | the daily question; today's question's lesson |
| 3 | `fireworks-calm` | Puppy course with the simulation: the practice room's fireworks scenario handled carefully (its report says it went well), **or** all three fireworks quick-check questions right. Kitten course (or no simulation): the quick check | the scenario (when unlocked); the quick check; lesson 8 (kitten: lesson 9) |
| 4 | `advert-perfect` | Spot the dodgy advert checked with every warning sign and nothing else | the game; lesson 3 |
| 5 | `try-three` | Three lessons' Try it checked all right | the first lesson whose Try it is not yet right |

Rules:

- Progress counts from the first time the app runs with the flag on (for each course): earlier runs, answers and
  Try its are a baseline, not a completion.
- Wrong or partial attempts never count, and never lose anything; try again as often as you like.
- Out of fireworks season, the fireworks challenge carries its own quick check on the This week screen.
- **Challenge streak**: the number of weeks with a challenge done. It is *going* if last week's was done, *this week*
  if this week's is, and *paused* otherwise. A paused streak keeps its number and carries on with the next challenge
  done. It never resets, and nothing is taken away.
- **Rewards**: a sticker per challenge week ("Every food right, week starting 30 November") and one per seasonal
  window for an all-right quick check; one badge, "Challenge taken", for the first challenge. Stickers are a label and
  a date. They give no points, skill levels, road progress, accessories or test credit, cannot be bought, and nothing
  is random.

## Seasonal events

By the learner's local date (`ymd(new Date())`) and their nation and language (`S.nation`, `S.locale`).

| Window (key) | Event | Dates | Where |
|---|---|---|---|
| `bonfire` | fireworks | 24 October to 15 November (Northern Ireland: from 15 October, as Halloween is its main fireworks night) | UK nations (`eng`, `sco`, `wal`, `ni`), not in German |
| `newyear` | fireworks | 28 December to 2 January | everywhere |
| `christmas` | christmas | 1 to 31 December | everywhere |
| `summer` | summer | 1 June to 31 August (New Zealand: 1 December to the end of February) | everywhere |

- Each event shows once even if two of its windows overlap; the window gives the sticker its key (`bonfire-2026`,
  `newyear-2026`, which runs into January 2027).
- Each event: a short intro (the UK fireworks window adds a line about Bonfire Night and Halloween), four tip cards,
  a three-question quick check (Why? / lesson links on wrong answers), and links to practise: the practice room's
  fireworks, visitors and car travel scenarios (puppy course, simulation on), Safe to eat? at Christmas.
- **Look**: a thin accent line under the top bar and an accent border on the cards (fireworks purple, Christmas red,
  summer amber), with lighter accents in dark mode (at least 3:1 against the card). The fireworks icon twinkles
  slowly, only when the device has no reduced-motion request. Nothing flashes, and colour never carries meaning on
  its own.

### German and Welsh

Seasonal events are UK-centric. In **German** (`locale` `de`, whatever the nation) only the universal events show:
Christmas, summer heat and the New Year fireworks (Silvester). Bonfire Night does not exist in Germany, Austria or
Switzerland, and its October-November window would be wrong there. Outside the UK in English (e.g. `nation` `us`),
the same universal set applies. **Welsh** follows the UK calendar (Bonfire Night included). The German and Welsh
wording are drafts for the native speakers (`docs/i18n`).

## Switching off

- `seasons: false` (as shipped) in `config.js`; remote switches may set it to `false` but never `true`.
- One event off without a release: the remote flags file sets `seasonEvents` to the others, e.g.
  `{"flags": {"seasonEvents": ["christmas", "summer"]}}` switches fireworks season off. The remote file can only
  remove events.

## Testing and debugging

- `TR.setSeasonDate("2026-12-24")` sets the date the seasons use, for this tab only (sessionStorage
  `trialrun.seasons.date`), and redraws; `TR.setSeasonDate(null)` goes back to the real date. `TR.seasonsInfo()`
  shows the date, ISO week, challenge, active windows and events switched on. The hook exists only with the flag on.
- `tests/seasons.js` fixes the browser clock (Playwright) as well, so the real-date path is tested too.

## What it never does

- Never takes anything away: no lost streaks, stickers or progress for a missed week.
- Never sells anything: no paying to skip, no loot boxes, no random rewards, no countdown pressure.
- Never rewards time spent: challenges finish on understanding (all right), not on minutes or taps.
- Never changes the test, the certificate, the road or points.
- Never invents statistics, doses or temperatures; health tips say to phone the vet.
- Never sends anything: the calendar and challenges run on the device.

## For the vet (and behaviourist) to check

All in `content/en/seasons.json`, area `seasons` in the review system, every item `draft`. Please check each claim:

**Fireworks** (vet and behaviourist)
- fw-c1: a den with a blanket over and a chew, used daily beforehand; kitten: hiding places, some high up.
- fw-c2: walk before dark on a lead; curtains, windows, radio/TV, stay home; kitten: indoors before dark, tray inside,
  cat flap shut.
- fw-c3: let it hide; comforting a frightened pet does not make the fear worse; never tell off, never make it face
  the bangs; kitten: do not pull it out of hiding.
- fw-c4: see the vet well before the season (rule out other causes, referral to a qualified behaviourist, options);
  never give human medicines; keep microchip details up to date.
- Questions fw-q1 (get ready before; never take a puppy to watch fireworks), fw-q2 (hiding is how it copes; forcing
  or telling off can make loud noises harder later), fw-q3 (dog: fireworks usually start after dark, so walk before
  dark on the lead), fw-q3k (cat: indoors, tray inside, windows and cat flap shut).

**Christmas** (vet; xm-c3 and xm-q3 behaviourist too)
- xm-c1: chocolate and raisins, sultanas and currants (mince pies, Christmas pudding, Christmas cake) can poison dogs;
  so can onions in stuffing and gravy, and xylitol sweets; cooked bones splinter. Kitten: chocolate, onion or garlic
  in stuffing or gravy; cooked bones.
- xm-c2: tinsel, ribbon, baubles, wrapping swallowed; chewed fairy-light cables; food presents under the tree.
  Kitten: **lilies highly toxic to cats, every part, pollen and vase water**; tinsel, ribbon, string; climbing the tree.
- xm-c3: quiet room, choice to say hello, visitors not to feed, never leave a young child alone with it.
- xm-c4: keep routine; know the vet's out-of-hours arrangements; phone straight away if it eats something.
- Questions xm-q1 (dog: mince pies, pudding and cake, for the dried fruit, "some contain alcohol too"), xm-q1k (cat: lilies), xm-q2 (puppy ate chocolate: phone the vet
  now, with the wrapper; do not wait for signs, do not make it sick at home), xm-q3 (visitors).

**Summer heat** (vet)
- su-c1: heatstroke signs (heavy panting, drooling, weakness, vomiting, wobbling, collapse); move somewhere cool, cool
  with cool, not ice-cold, water, phone the vet straight away; flat-faced, overweight, very young or old dogs more at
  risk. Kitten: move somewhere cool, offer water, phone the vet.
- su-c2: cars heat up very quickly even on a mild day with a window open; never leave a dog (kitten: on the way to the
  vet) in a car, not even for a few minutes.
- su-c3 (dog): pavements can burn paws; the back-of-the-hand check; walk early or late; skip the walk on very hot days.
- su-c3k (cat): falls from windows and balconies; screens, safe openings, balcony doors shut.
- su-c4: water and shade; sunburn on pale or thin fur (cats: white ears and noses), ask the vet how to protect them.
- Questions su-q1 / su-q1k, su-q2 / su-q2k, su-q3 (heatstroke first aid).

Also for the reviewer: the dates of the windows (above), and whether summer heat should depend on the weather rather
than the calendar (it does not: there is no weather service).
