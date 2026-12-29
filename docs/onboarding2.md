# The first run and first session, second version (`onboarding2`)

Behind the `onboarding2` flag. **Status: on by default since December 2026** (the owner's decision): `onboarding2:
true` is set in `core/flags.js` DEFAULTS and `www/config.js`; `onboarding2: false` in `www/config.js` brings back the
earlier first run exactly as it was. The remote switches (`core/remote-flags.js`) can turn it off, never on. The
offline investor demo switches every flag on (`scripts/demo.mjs`), so it already shows it. The wording is still a
**draft**: the German and Welsh texts wait for the native-speaker review, and the puppy's and kitten's reaction lines
and the worries for the content editor or behaviourist (see "Needs review"). Why it exists, the audit, the research it
follows and the ranked list of improvements are in `docs/ux-onboarding-2.md`.

## What it does

| Part | Where | What the person sees |
|---|---|---|
| Meet | `features/onboarding2/index.js` | The first screen is the practice puppy (kitten, or dog for the rescue course). It reacts to a tap, a stroke across it, Enter or Space: a happy pose, a wag and hearts (no wag or hearts with reduced motion), a line in a status region ("Pickle wags and leans in for more."), its sound and a buzz only if the person has switched sound on. A suggested name (with "Another name") and the looks are on the same screen, so Next is the only decision. |
| Progress | `index.js` | "Step 1 of 3 · under a minute" with the steps named (Meet, About you, First job), `aria-current` on this one. The course choice (`cats` and `rescue` flags) says "Then 3 quick steps, under a minute. You can skip any of them." |
| About you | `index.js` | Two optional questions as toggle buttons: who is getting ready (me / me and my household) and what they are most unsure about (six worries per course). "Skip this step" and "Skip the intro". Changeable later in Me ("Getting started", Change your answers: the `ob2you` view). |
| First job | `features/onboarding.js`, unchanged | The existing first toilet trip and "Nice." card; only its "Step 3 of 3" line is replaced by the progress above. |
| Your next step | `features/onboarding2/home.js` | A card at the top of the Road: the next step from `road.js` `nextStep()`, its stop, "About 2 min" (`ESTIMATES`), a small bar of what is left on the stop and Start. After a gap of more than 30 minutes: "Welcome back. Pick up where you left off" and Carry on. |
| Picked for you | `home.js` `WORRY_ITEMS` | From the worry: one lesson or exercise from the course that answers it, with "Because you said: …". It does not reorder or unlock anything: the course order and what is free stay as they are. |
| One note at a time | `home.js` | The first time, a one-line tip about the tabs ("Got it"); after that, for a household, a pointer to the household card in Me. |
| Celebration | `home.js` | When a stop is finished, a card on the Road: the puppy happy, a short burst of paws (none with reduced motion), "Stop 2 done!", the stop's name, the stops done and what is next; the stop sound if sound is on; announced to screen readers. "Nice" moves focus to the next step. Once per stop. A save that already had stops done when the flag was turned on is not celebrated retroactively. |
| First-visit cards | `home.js` | On Puppy, Learn and Me, the first visit shows one sentence, one action (Choose a breed, Start lesson 1, Change your answers) and "Got it". A small green dot marks tabs not visited yet. Me has "Show the welcome tips again". Not a tour, never an overlay, nothing blocks. |
| One reminder | `home.js`, through `features/notify` | Only in the iOS and Android apps with `nativePush` on, only after a lesson or a stop is finished, never during the first run: "A nudge tomorrow?" Remind me tomorrow goes through the existing explain-first notification screen, then schedules one local notification (id 47000, category `lifecycle`) about 24 hours later, opening the Road. Asked once; "No thanks" is final; nothing else is scheduled. |
| Small motion | `css/onboarding2.css` | A press on buttons, a short fade between screens, a skeleton shimmer for the "Loading…" state; all only with `prefers-reduced-motion: no-preference`. |

Ethical guard rails kept: no paying to skip, nothing random to win, no streak changes, no guilt or urgency copy, every
step skippable, nothing asked before the person has had something of value.

## Flag behaviour

- **On (as shipped)**: two `later(on("onboarding2"), …)` lines in `main.js` (the first run's module with its
  stylesheet before the first screen; the Road and tabs module after it). The progress keeps `S.ob2` (`who`, `worry`,
  `tips`, `tabs`, `cel`, `celInit`, `seen`, `remind`, `petted`), ignored when the flag is off again. Someone who
  finished the earlier first run keeps their progress: they go straight to the Road (with the next-step card, the
  one-line tabs tip and the first-visit cards once each); stops they had already finished are not celebrated.
- **Switched off** (`onboarding2: false` in `www/config.js`, or remotely): `main.js` does not load
  `features/onboarding2/`, `css/onboarding2.css` or `strings-onboarding2.json`; the first run, the Road and the tabs
  are exactly as before (`tests/onboarding2.js` part 1 checks the shipped state, then with it switched off that
  nothing is fetched, the old first step, and no new cards, dots or saved keys).
- **Speed as shipped**: its two modules (about 33 KB) and stylesheet load before the first screen, as the first run
  and the Road draw from them. That put the Road over its JavaScript budget (`tests/perf.js`, 532 KB against 500 KB),
  so Me in sections (`meGroups`, used only by Me) now loads after the first screen instead. Shipped flags, median of
  three on a shared machine (December 2026): first paint 1,520 ms, Road interactive 4,260 ms, everything loaded
  7,486 ms (budgets 2,500, 5,300 and 9,000), JavaScript before the Road 499 KB (510,687 bytes) in 58 files (budget
  500 KB, 512,000 bytes, in 64): about 1.3 KB to spare, so the next module before the Road needs room made for it.
- **Turned off after being on**: the person sees the app as before; `S.ob2` stays in the save, harmless. A scheduled
  reminder (id 47000) still fires once; `features/notify` keeps its range so it is cancelled with the `lifecycle`
  category.

## Analytics

No new event (a new event needs a database migration, and none was assigned). It reuses, through the existing
consent-respecting `track()`:

- `onboarding_start`, `onboarding_first_action` (seconds to the first toilet trip, so the funnel stays comparable
  with the flag off) and `onboarding_done` (with `skipped`);
- `lifecycle_message {step, action}` with steps `ob2_hello`, `ob2_you`, `ob2_room`, `ob2_yay`, `ob2_cel_<stop>`,
  `ob2_resume`, `ob2_remind`, `ob2_tip_<tab>` and actions `shown`, `pet`, `next`, `skip`, `go`, `dismiss`, `yes`,
  `no`. Ids only: never the name, the answers' wording or anything typed (`docs/analytics.md`).

The pilot can read: time from `onboarding_start` to the first `ob2_hello pet`; drop-off between `ob2_hello shown`,
`ob2_you shown`, `ob2_room shown` and `onboarding_done`; skips per step; tips dismissed against followed; reminders
accepted.

**Written up, not added**: a dedicated event would make the dashboards cleaner. If wanted, a migration such as

```sql
-- 00xx_onboarding_step.sql (proposal only; number it at the time)
insert into public.analytics_catalogue (event, props) values
  ('onboarding_step', '{"step":"id","action":"id","seconds":"int"}')
on conflict (event) do update set props = excluded.props;
```

with the matching entry in `features/analytics/catalogue.js` and `docs/analytics.md` (tests/analytics.js compares
the three), then `step()` in `features/onboarding2/index.js` sends it instead of `lifecycle_message`.

## Owner steps

1. Read `docs/ux-onboarding-2.md` and the screenshots (`node tests/onboarding2.js` writes them to `tests/shots/`).
2. Get the German and Welsh drafts reviewed (`docs/i18n/translation-gaps.md`, "The first run, second version").
3. Have the content editor check `WORRY_ITEMS` (which lesson answers which worry, per course) and `ESTIMATES` (the
   minutes) in `features/onboarding2/home.js`.
4. Done (December 2026): switched on for release (`www/config.js` `flags.onboarding2: true`). To switch it off
   again: remotely (`flags.json`, off only), or `onboarding2: false` in `www/config.js` for a release. Compare the
   funnel with earlier releases (the first wee is still the first action, decision 4).

## Needs review

- **Native speakers**: every German and Welsh text in `strings-onboarding2.json` (drafts).
- **Content editor or behaviourist**: the puppy's and kitten's reaction lines (light-hearted descriptions of a
  cartoon, not advice), the worry labels per course, and which lesson "Picked for you" chooses.
- **Pilot**: the time estimates; whether the first-visit cards are read or dismissed.

## Decisions for the founder

1. **Worries suggest, they do not reorder the Road.** Reordering stops would fight the course's sequence and the free
   and paid split (`docs/payments.md`); "Picked for you" points at the matching lesson instead.
2. **First-visit cards instead of a tour of the tabs**, because the research finds tours are skipped and do not help
   (`docs/ux-onboarding-2.md`, principle 6).
3. **The reminder is apps only** (`nativePush`): a website cannot reliably deliver tomorrow's reminder without web
   push, which the app does not have.
4. **The first wee stays the "first action"** in the funnel, so numbers compare across the flag; the earlier hello is
   counted separately.
5. **A returning person keeps the screen they left**; the welcome back is on the Road, not a screen in between.
6. **Not built**: a desktop layout for the first run, the course choice inside Meet without a reload, moving the
   account offer later (see the ranked list in `docs/ux-onboarding-2.md`).
