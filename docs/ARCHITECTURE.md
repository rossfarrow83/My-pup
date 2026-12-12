# Architecture

The app is plain HTML, CSS and native ES modules in `www/`. There is no framework and no build step at runtime: the hosted site (GitHub Pages) and the iOS and Android apps (Capacitor) serve `www/` as it is. One optional build, `npm run build:single`, turns the same files into a single self-contained HTML file.

The aim of the layout is that several large features can be built at the same time on separate branches without editing the same lines. A feature is a new file (or folder) plus one import line in `www/js/app/main.js`. It registers its views, buttons, road items, badges and wording itself, instead of adding cases to shared switch statements.

## How the app starts

1. `www/index.html` loads the stylesheets (`css/brand.css` first, then one file per area).
2. It then runs the classic scripts: `config.js` (deployment settings and feature flags), `js/cloud.js` (accounts), `js/qr.js`, `js/telemetry.js` and `js/ask.js` (the question box).
3. Then `js/app/main.js`, a module, runs. Importing it evaluates every app module, except the flag-gated ones that are switched off, which are not fetched at all, and the simulation, which loads after the first screen (see Lazy loading below). Each module registers what it provides (see the registration API below). After that, `main.js` exposes `window.TR` and its aliases (see Test hooks below).
4. The flag-gated modules that are switched on load (`core/lazy.js`), then `loadContent()` (`core/content.js`) fetches `brand.json` and `content/<locale>/meta.json` and `strings.json`, plus every content file a module asked for with `onContent(name, fn)`. With the simulation wanted, its skills evidence (`simui/skills.js`) loads alongside; the rest of it comes after the first screen (see Lazy loading). While it runs, the page shows "Loading…". If something cannot be loaded, it shows a "Try again" card instead.
5. `boot()` in `main.js` then:
   - creates the state (`initState()`);
   - installs the shared event listeners (`core/events.js`);
   - runs every `onBoot` hook;
   - runs `start()`, which reads the saved progress, the deep link and the first-run check, then calls `render()`;
   - sets `window.TR.interactive = true` (the first screen is on and answers taps), and `window.TR.ready = true` once the simulation has loaded behind it too (at once when it is not wanted).
6. Every `render()` (`core/router.js`) works in this order:
   - settles the view name;
   - runs the `onBeforeRender` hooks;
   - draws the top bar and tabs;
   - puts `VIEWS[S.view]()` into `#view`;
   - runs the `onAfterRender` hooks, which wire up timers, dragging and so on.

**Inside Capacitor**, the web view serves `www/` from `capacitor://localhost` (iOS) or `https://localhost` (Android). Both are proper origins, so ES modules and `fetch()` of the content files work unchanged. `capacitor.config.json` has `webDir: "www"` and no `server` override. Opening `www/index.html` straight from disk (`file://`) does not work, because browsers block modules and `fetch` there. Use `npm start`, or the single-file build.

**The single file** (`scripts/build-single.mjs`, `dist/single/index.html`) inlines:
- every stylesheet, with the fonts as base64;
- the classic scripts;
- all English content as `window.TR_CONTENT`, and `brand.json` as `window.TR_BRAND`;
- an esbuild bundle of `main.js`.

`loadContent()` uses the inline copies when they are present, so nothing is fetched. `vendor/supabase.js` is left out, as are the lists fetched only when online (`data/*.json` and `media/`); those parts show their offline states. Publish this file as the Claude artifact.

## Module map

`www/js/app/`:

| Module | What it does |
|---|---|
| `main.js` | Entry point. One import line per module, or one `later(...)` line per flag-gated module (and empty slots for upcoming workstreams), start-up, the PWA hooks, `window.TR`. |
| `core/lazy.js` | `later(when, name, load)` and `loadLater()`: flag-gated modules, fetched and run only when switched on. |
| **core/** | Shared by everything. A feature may import these, never the other way round, except where a core module needs a feature's data (see below). |
| `core/registry.js` | The registration API. Imports nothing, so it is always ready. |
| `core/events.js` | The single delegated `click`, `input` and `change` listeners that dispatch to registered handlers. |
| `core/content.js` | Loads content per locale with per-item fallback to English; `onContent`, `addStrings`, `plain`, `REVIEW_STATUSES`. |
| `core/i18n.js` | `t(key, vars)`, `fill`, `whenStrings`, locale choice, and number, money and date formatting with `Intl`. |
| `core/flags.js` | Feature flags from `window.TR_CONFIG.flags`, with defaults. |
| `core/brand.js` | `BRAND`, the contents of `brand.json`. |
| `core/state.js` | `S`, `DEF()`, `save()`, `migrate()`, `KEY`, `addXp`, `setS`. |
| `core/router.js` | `go()`, `render()`, the top bar and tabs, hash routes. |
| `core/ui.js` | `$`, `esc`, sound and vibration (`fx`), toasts, focus, icons. |
| `core/untrusted.js` | `cleanTrial()`: a trial from a hand-over link or a live snapshot, cleaned before it becomes `S.trial` (docs/security-review.md). |
| `core/util.js`, `core/format.js`, `core/site.js` | Dates, shuffling, base64, analytics events; money; the public site address. |
| `core/pace.js` | Slow, Normal and Fast. |
| `core/mark.js` | The L-plate and P-plate mark, drawn from `brand.json`. |
| `core/debug.js` | Builds `window.TR` and the global aliases. |
| **features/** | One file or folder per feature. |
| `road.js` | The Road: stops, road items, the Next step button, the stop screen. |
| `onboarding.js` | First run: name, look, first wee. |
| `match.js` | Breed matcher, costs, shortlist. |
| `places.js` | Where you live: the 20 places, rules, handover steps. |
| `puppy/` | `drawing.js` (the puppy drawings), `growth.js` (age, size, look, name), `tricks.js`, `accessories.js`, `room.js` (the room, the drag tray, the Puppy tab). |
| `pupanim/` | The animated puppy (animatedPuppy flag, loaded with `later(...)`): an SVG rig of named parts (`rig.js`), every engine pose, behaviour and signal mapped to a clip (`states.js`), CSS animation (`style.js`), the learner's look (`looks.js`) and swappable art (`art.js`, `art/standin.js`). When loaded, `puppy/drawing.js` hands it to the game room, the practice room and the Puppy tab. See `docs/puppy-art-spec.md`. |
| `trial/` | `quick.js` (the hour-by-hour simulation), `events.js` (decisions during a trial), `live.js` (the live trial on the real clock), `live-view.js`, `reminders.js` (notifications and calendar files), `view.js` (the Trial screen). |
| `sim/`, `simui/` | The realistic puppy simulation (sim2 flag): the engine and its data, and its screens. `main.js` imports only `simui/load.js`, which loads the rest with a dynamic import when sim2 is on for a puppy, after the first screen (boot waits only for `simui/skills.js`), so none of it is fetched otherwise. See `docs/SIMULATION-ENGINE.md`. |
| `replay/` | Replay and coaching (replay flag, loaded with `later(...)`): after a key day, the player's day beside the careful carer's on the same seed, re-simulated from the day-start snapshot (`record.js`, pure), and the replay screen (`view.js`). See `docs/replay.md`. |
| `games/` | `sit.js`, `walk.js`, `food.js` (Safe to eat?), `advert.js` (Spot the dodgy advert). |
| `games2/` | Behind the `games2` flag, puppy course only, loaded with `later(...)`. `games.js` (Come when called, Loose lead: the next level, Settle on a mat, Leave it, Handling with consent: step-by-step choices and order puzzles, `S.g2`, the hub `#g2`, road items, badges, skill evidence) and `spot.js` (Spot the signals: timed moments, or none with No time limit). Content and questions: `docs/games2-review.md`. |
| `kitsim/` | Behind the `kitSim` flag, kitten course only (`later(...)` loads `load.js`, which fetches `all.js` after the first screen). The realistic kitten trial: the `sim/` engine with the kitten's data (`content/<locale>/kitsim/`, bundled by `tools/kitsim-bundle-data.mjs`) and species rules (`rules.js`, through the engine's optional `D.rules` hooks), key days at 9, 11 and 14 weeks, `S.cat.ksim`, shown through `cats/room.js` `TRIAL_SLOT` (the hour-by-hour kitten trial stays if it cannot load). See `docs/kitten-sim.md`. |
| `learn/` | `lessons.js` (the Learn tab), `cards.js` (lesson cards), `try.js` (the thing to try), `review.js` (Puppy remembers), `practice.js`, `media.js` (videos and episodes). |
| `test/` | `theory.js`, `hazards.js`, `reading.js` (the three parts), `view.js` (the Test screen, `allPassed`). |
| `certificate.js` | The prepared buyer record (Pass screen) and handover checklist. |
| `household.js`, `handover.js` | Who looks after the puppy; passing the trial to another phone in a link. |
| `local.js`, `circles.js` | Local help and partners; puppy prep circles (meet-ups). |
| `insurer.js` | "Thinking about pet insurance?" (insurer flag): neutral guide, a labelled partner offer with explicit consent, withdrawal in Me. |
| `emails.js` | Emails card in Me and household invites by email (emails flag). |
| `live/` | Behind the `liveHouseholds` flag (off, or no accounts or household: nothing changes). `sync.js` (one live trial shared by the household: the server's action log, Realtime, the offline queue, the hand-over fallback), `panel.js` (online now, on duty now, rota and swaps, who did what), `push.js` (the Reminders card in Me). See `docs/live-households.md`. |
| `me.js`, `skills.js`, `badges.js`, `share.js`, `daily.js`, `progress.js` | The Me tab, the skill board, badges, the share card, Today's puppy minute, progress checks and their toasts. |
| `language.js` | The language picker in Me, shown only when more than one locale is switched on. |
| `review-plan.js`, `review-mode.js` | Content review: which reviewers each item needs and what blocks launch (shared with the scripts); review mode (badges, "Comment on this", "Show unreviewed only") and launch mode placeholders. |
| `account.js` | The account card and wiring to `TRCloud` (`js/cloud.js`). |
| `payments/` | Behind the `payments` flag (off: nothing loads or changes). `access.js` (free, safety and pass lists from `access.json`), `entitlements.js` (passes on the device, `trialrun.pay.v1`), `prices.js` (prices per market and the web price test), `store.js` (RevenueCat in the native apps, `storeBuild()`), `web.js` (the payments Worker: Stripe Checkout, codes, claims), `paywall.js` (the paywall, locks, the pass card in Me). See `docs/payments.md`. |
| `partners/` | Behind the `partnerPortal` flag (off: `#partner=` links are ignored and nothing shows, except the Me card for someone who already joined a group, so they can stop sharing). `invite.js` (the `#partner=CODE` link route, the branded welcome, joining a partner's group, the sharing consent screen, the Me card), `progress.js` (sends only stops done, test parts passed and the certificate code, while sharing). The staff side is a separate page, `www/partners/`. See the README's "Partner portal". |
| `store/` | Store readiness, each behind its own flag (off: nothing registers, except that the Android app always schedules reminders as ordinary, inexact alarms). `ai.js` (AI helper consent before the first question, withdrawal in Me, "Report this answer"; `aiConsent`), `review.js` (the App Review demo sign-in; `reviewerDemo`), `native.js` (the system share sheet, `nativeShare`; inexact reminders on Android), `links.js` (universal links and App Links routed to the link routes; `appLinks`). See `docs/store-review.md`. |
| `analytics/` | Usage statistics, off unless PostHog's key or `flags.analytics` (the first-party store) is set, and then only with consent. `catalogue.js` (every event and the only properties it may carry), `index.js` (the consent question on the Road and the Me card, the `app_opened`, `test_passed` and `certificate_earned` milestones, the batched sender to `analytics_ingest`). Consent and sending live in `js/telemetry.js`; `track()` in `core/util.js` stays the way to send. The admin console's Insights tab is `js/admin/insights.js`. See `docs/analytics.md`. |
| `pilot/` | Behind the `pilot` flag (off: no view, hook or link route registers, nothing shows, `#pilot=` links are ignored and `strings-pilot.json` is not loaded). `store.js` (the phone's pilot storage, `trialrun.pilot.v1`: waiting feedback, a code from a link, the group's name; the details attached to feedback; `APP_VERSION`), `feedback.js` ("Send feedback": a dialog over any screen, the check step showing exactly what is sent, the picture shrunk on the phone, sending or keeping it until sign-in, copy and "Email us"), `cohort.js` (the top-bar Feedback button, the `#pilot=CODE` link route and the `pilot` view, the Me card, joining and leaving a pilot group). The admin console's Pilot tab is `js/admin/pilot.js`. See `docs/pilot.md`. |
| `security/` | Behind the `cspReports` flag (off: not fetched). `csp-reports.js` sends cleaned Content-Security-Policy violation reports to `worker/reports` (config.js `cspReportUrl`). See `docs/security-review.md`, "Policy-violation reports". |
| `adaptive/` | Behind the `adaptive` flag (off: nothing loads, the learning hooks in `core/registry.js` do nothing, `strings-adaptive.json` is not loaded). `model.js` (the learner model: Bayesian Knowledge Tracing per skill and lesson card, item choice, the simulation's suggested difficulty; pure, tested in Node), `map.js` (the simulation's lesson tags and coaching steps to lesson cards), `index.js` (`S.learner`, built once from existing progress; "Why?" links to the exact card and `#card=`; practice and daily choice; simulation evidence and the suggestion), `view.js` (Your learning, Practise my weakest skill, the card in Me). Questions, game items, hazards and reading clips carry `card` and `level` in their content. See `docs/adaptive-learning.md`. |
| `companion/` | Behind the `companion` flag (off: nothing is fetched). "Puppy's here": `store.js` (the record on the phone, `trialrun.companion.v1`), `words.js` (wording helpers, the plan and checklist from `companion.json`), `sync.js` (the account's copy and household sharing, 0023), `logs.js` (one-tap logs, plain-fact patterns, the weight chart and its table, "Worried?"), `dates.js` (dates the owner enters, local and browser reminders, .ics), `summary.js` (the printable vet summary), `view.js` (set-up, today, plan, checklist, the Me and certificate cards). See `docs/companion.md`. |
| `checkins/` | Behind the `checkins` flag (off: nothing loads, no wording is fetched). `model.js` (what is kept on the phone under `trialrun.checkins.v1`, never in the synced progress; wave dates; the 0024 database calls when signed in), `index.js` (the offer under the certificate and once the companion knows the puppy is home (its `trialrun.companion.v1` record, read only, or a `tr:puppy-arrived` event), the consent screen `#checkins`, due cards on the Road and in Me, the questions `#checkin`, stopping). See `docs/outcomes.md`. |
| `seasons/` | Behind the `seasons` flag (off: nothing is fetched). Weekly challenges and seasonal events: `calendar.js` (pure: seasonal windows by date, nation and language, ISO weeks, the rotation, the challenge streak), `index.js` (content, the date and `TR.setSeasonDate`, completion rules watching the existing games and practice room, `S.seasons`, stickers, the badge), `view.js` (the This week card on the Road and in Me, the This week screen, quick checks, `data-season`). See `docs/seasons.md`. |
| `cats/` | Behind the `cats` flag (off: the modules register nothing and no cat file is fetched). The kitten course: `species.js` ("Getting a puppy or a kitten?", the species card in Me, progress kept per species in `S.spare`, and on a kitten page load the `cat-*.json` content swapped in for the puppy files through `addContentFilter`, with `strings-cats.json` `cats.over.*` wording and puppy→kitten words), `drawing.js` (the kitten, drawn through `setAltDrawing`), `room.js` (the Kitten tab: body language, care, tricks), `games.js` (litter tray, scratch here not there, wand toy, reading your cat, the home questions), `trial.js` (quick and live kitten trials, `S.cat.trial`, with the household: turns, the rota, who did what), `share.js` (the kitten's live trial shared by a household, `lhHosts.kitten`, liveHouseholds flag), `cert.js` (the kitten certificate). One species per page load: switching reloads. |
| `rescue/` | Behind the `rescue` flag (off: nothing is fetched, except `track.js` for a save left in the rescue course, to put the puppy course back). The adult rescue dog course, a third course on the kitten course's model: `track.js` ("Which course?", the course card in Me, progress kept per course in `S.spare`, the `rescue-*.json` content swapped in through `addContentFilter` at order 510, `strings-rescue.json` `rescue.over.*` wording and puppy→dog words), `week.js` (the First week plan game), `trial.js` (the adult-dog quick trial, through `trial/quick.js` `RATES`). See `docs/rescue-track.md`. |
| `experiments/` | Behind the `experiments` flag (off: only `core/experiment-points.js` and `points.js` load, and every point shows its control; nothing is stored or sent). A/B tests that only pick among variants shipped in code: `core/experiment-points.js` (the registry, `experimentPoint(id, variants)`, and the denylist of points that may never be tested), `points.js` (the shipped points), `model.js` (strict validation of `flags.json` `experiments`, hashed sticky assignment, targeting, the z-test, proposals; pure), `index.js` (the engine: consent first, `trialrun.experiments.v1`, `experiment_exposure` once). The admin section is `js/admin/experiments.js` in Insights. See `docs/experiments.md`. |
| `offline/` | Behind the `offlineHouseholds` flag, with `liveHouseholds` (off: not fetched, and the hooks in `live/sync.js` stay empty). `merge.js` (the merge rules: the phone's clock on the server's, moments counted once for the earliest answer, the rota replayed by time and permission; pure, property-tested in Node), `index.js` (replaying the queue through `TRCloud.liveReplay`, sending before catching up, rota changes shown at once while offline, the offline banner, "N actions waiting to sync", "Synced", notes when something did not stand). `docs/offline-households.md`. |
| `notify/` | Behind the `nativePush` flag (off: none of it is fetched, every reminder works as before). `policy.js` (categories, quiet hours, daily cap; pure), `index.js` (the one explain-first permission flow, scheduling every local reminder through `notifyExt` in `trial/reminders.js`, the Me card, opening the right screen on a tap), `push.js` (remote push in the iOS and Android apps). `docs/notifications.md`. |
| `referrals/` | Behind the `referrals` flag (off: neither file is fetched, `#ref=` links are ignored, Me is unchanged). `index.js` (Me's Gifts and friends card, Invite a friend with a random personal link and counts only, the `#ref=` route with an explicit Link step, the reward rule shown as a placeholder, the Good neighbour badge; a random install id in `trialrun.referrals.v1`), `gifts.js` (Gift a pass through the payments Worker's `/gift`, website only, and Your gifts: the single-use code shown once). The flag also loads `backers.js` for its redeem screen, which redeems gift and partner codes. Every limit is enforced in `0033_referrals.sql`. `docs/referrals.md`. |
| `lifecycle/` | Behind the `lifecycle` flag (off: nothing is fetched, no card, the notify category is hidden). Welcome, nudges and a puppy day countdown: `plan.js` (pure: which card, one nudge a week, none after 3 ignored, phone reminder times), `index.js` (cards on the Road and in Me, the Messages settings `#/lifecycle`, `trialrun.lifecycle.v1`, the email opt-in through `lifecycle_set`, phone reminders through `notifyExt`). The plan is data: `content/<locale>/lifecycle.json`. The admin section is `js/admin/lifecycle.js` in Insights. See `docs/lifecycle.md`. |
| `sound/` | Behind the `soundEngine` flag (off: none of it is fetched, `fx()` and the haptics work exactly as before). Sound and haptics: `cues.js` (what each moment sounds like, rate limits, Fewer sounds, night; pure), `synth.js` (placeholder sounds made in code), `engine.js` (the Web Audio mixer: channels, room loops, `sounds/manifest.json`), `index.js` (settings in Me and the game's panel, captions for puppy sounds, gentle haptics, `soundCue`/`soundHtml` in `core/registry.js`). See `docs/sound.md`. |
| `partners2/` | Behind the `partners2` flag (off: not fetched, nothing changes). `index.js`: in Me, each group's name and certificate choices (recorded with their wording and version); "Issued with <organisation>" on the certificate; the organisation's hand-over pack in the companion once the dog is home (ticks stay on the phone). The portal's side is `www/partners/partners2.js`. `docs/partners2.md`. |

Modules import each other directly (`import { S } from "../core/state.js"`). Circular imports are allowed and used: every cross-module use is inside a function, so it runs after all modules have loaded. Never read another module's data at the top level of your module. Use `onContent`, `onBoot` or `whenStrings` for that. Imported bindings are read-only: to replace a value another module owns, call its setter (`setS`, `setLocalFrom`...).

`www/css/`:
- `brand.css` is generated; do not edit it.
- `base.css` holds the fonts, layout, cards, buttons and forms.
- The rest go one per area: `trial.css`, `road.css`, `learn.css`, `me.css`, `listen.css`, `local.css`, `payments.css`, `partners.css`, `pilot.css`, `adaptive.css`, `checkins.css`.

`www/content/<locale>/`:
- One JSON file per content type, each `{ type, version, about, items: [...] }`.
- `strings.json` (and any `strings-<name>.json`) holds the interface wording, as a flat map of keys to text.
- `meta.json` holds the locale's name, Intl locale and currency.
- `content/review-log.json` (beside the locale folders) records every reviewer decision; see `docs/content-review.md`.

## Registration API (`core/registry.js`)

| Call | Use it for |
|---|---|
| `registerView(name, fn, { tab })` | A screen. `fn()` returns its HTML. `tab` is the tab it sits under (`"road"`, `"trial"`, `"learn"`, `"me"`, or a function returning one). `go(name)` and `#name` then work. |
| `registerAction(names, fn, { top })` | Buttons with `data-act="name"`. `fn(dataset, button, event)`. Return `RENDER` to save and re-render; add `top: true` to also scroll to the top. |
| `registerClick(when, fn, order)` | Other buttons, by a `data-*` attribute name or a test function. The first match (lowest `order`) handles the click, before actions. |
| `onInput(selector, fn)`, `onChange(selector, fn)` | Delegated `input` and `change` events: `fn(element, event)`. |
| `onBoot(fn, order)` | Once, after content has loaded and before the first render (window listeners, building tables from content). A module that loads after the first render (the simulation) has missed boot: its loader takes `hookMark()` before importing it and then calls `runHooksSince("boot", mark)`, and `runHooksSince("after", mark)` to run its after-render hooks once on the screen as it is. |
| `onBeforeRender(fn, order)`, `onAfterRender(fn, order)` | Every render. Existing orders keep the old single-file sequence (before: onboarding 10, progress 20; after: ask box 10, live 20, timers 30 to 33, games 40, drag 50 and 51, cards 52, player 53, road 54, intro 55, home 56, local 57). New code can leave the default (500). |
| `registerRoadItem(id, { done, attrs, title })` | A tick-box on a stop. `done()` returns true when finished; `attrs` are the data attributes that open it (`'data-go="pass"'`). The title comes from `road.json` (`roadItems`) unless given. |
| `registerRoadStop({ n, title, description, items })` | An extra stop. Stops are shown in `n` order. |
| `registerBadge(id, { ok, shown })` | The rule for a badge in `badges.json`: `ok()` means earned, `shown()` decides whether it is on the shelf at all. |
| `registerSkillSource(skill, id, fn)` | One piece of evidence for a skill. Its label is in `skills.json` (`evidence`). |
| `registerLinkRoute(name, fn)` | A deep link that carries a value, such as `#partner=CODE`. `fn(value)` runs at start-up (or when the address changes) instead of the usual routing; it sets `S.view`, then the app renders. `#invite=` and `#take=` predate this and stay in `main.js`. |

Also, in other core modules:
- `onContent(name, fn)` (`core/content.js`): `fn(data)` receives `content/<locale>/<name>.json` once it has loaded.
- `addStrings(name)` loads `strings-<name>.json` as well.
- `whenStrings(fn)` (`core/i18n.js`) runs `fn` once the wording has loaded. Use it for wording kept in module-level constants.
- `t(key, vars)` returns wording. `{name}` placeholders are filled from `vars`, and `{brand}` is always the product name. A key whose value is `{ one, other }` (or any `Intl.PluralRules` category) is plural: the form is picked by `vars.count`.
- `midSentence(s)` lowercases a label used inside a sentence in English, and leaves it alone in German (nouns keep their capital; `midSentenceLowercase` in `meta.json`).
- `formatMoney`, `formatNumber`, `formatDate` (`core/i18n.js`) follow the locale and where the person lives: `setPlace()` picks de-AT or de-CH (and CHF) and sets `<html lang>`.

## Test hooks: `window.TR`

`window.TR` is a deliberate debug and test namespace, built in `core/debug.js` from every module's exports:
- **Live:** values are read live, so `TR.S` is always the current state.
- **Writable through setters:** writing `TR.S = x` goes through `setS`. The same holds for any export with a `setX` function.
- **Aliases:** each name is also put on `window` (`S`, `go`, `render`, `save`, `BREEDS`, `PACE`, `bankQ`, `allPassed`, `BANK`, `STOPS`...), but only if the browser does not already use that name. The existing tests and console habits used these names when the app was one inline script, so they keep working.
- **New code:** use `TR.x` in new tests.
- **Readiness:** `TR.interactive` is `true` once the first render is on screen and the app answers taps (`tests/perf.js` times this). `TR.ready` is `true` once everything this page load wants has loaded too, the simulation included, and `"failed"` if content could not load. `tests/lib/ready.js` makes `page.goto` and `page.reload` wait for `TR.ready`, so the suites see the app as it was when the simulation loaded before the first screen; `tests/sim-default.js` part 5 checks the moments in between.

## How to…

**Add a feature.**
1. Create `www/js/app/features/<name>.js` (or a folder).
2. In it, call `registerView`, `registerAction` and the others at the top level. Put its wording in `strings.json` (keys `<name>.*`), or call `addStrings("<name>")` and keep it in `strings-<name>.json`.
3. Add one line in your slot in `main.js`: `import * as myFeature from "./features/<name>.js"; M.myFeature = myFeature;`. If it is behind a flag that is off by default, use `later(on("myFlag"), "myFeature", () => import("./features/<name>.js"));` instead (see Lazy loading).
4. If it needs styles, add `www/css/<name>.css` and a `<link>` under your heading in `index.html`.
5. Run `npm run sw`, which adds the new files to the offline list.

**Add a view.**
1. Write `registerView("name", () => html, { tab: "me" })`.
2. Link to it with `data-go="name"` or call `go("name")`. `#name` deep links work automatically.

**Add a road stop or item.**
- For an item, call `registerRoadItem("myitem", { done: () => ..., attrs: 'data-go="name"' })` in your feature. Then add `{ "id": "myitem", "title": "..." }` to `roadItems` in `content/en/road.json` and put the id in a stop's `items`.
- For a whole new stop, add it to `road.json`'s `items`. If it belongs to a feature behind a flag, call `registerRoadStop` from the feature instead, so the stop only exists when the feature does.

**Add a badge.**
1. Add `{ id, title, description, status: "draft", reviewer: "", reviewedAt: "" }` to `content/en/badges.json`, in shelf order.
2. In your feature, call `registerBadge(id, { ok: () => ... })`.

A badge without a rule is not shown.

**Add a skill source.** Call `registerSkillSource("feeding", "my-evidence", () => ...)`, then add `{ "id": "my-evidence", "label": "..." }` to that skill's `evidence` in `skills.json`. Its position there is its place in the list.

**Add a content type.**
1. Create `content/en/<name>.json` as `{ "type": "<name>", "version": 1, "about": "...", "items": [...] }`. Every item, and every nested object with an `id`, needs `id`, `status: "draft"`, `reviewer: ""` and `reviewedAt: ""`.
2. Read it with `onContent("<name>", (c) => ...)`. Use `plain(item)` to drop the review fields.
3. Run `npm run sw`. `tests/structure.js` checks the fields.

**Add wording.**
1. Use `t("<module>.<key>")` in code and add the key to `content/en/strings.json` (or your `strings-<name>.json`). Keep markup out of wording, except the simple tags the English already has.
2. Do not build sentences from pieces. Use one key with `{placeholders}`, and a whole sentence per case where the wording changes ("You are on duty" and "{i} is on duty" are two keys). Counts use a plural key, never `n === 1 ? "stop" : "stops"`.
3. Do not call `t()` at the top level of a module, because the wording has not loaded yet. Call it inside functions, or use `whenStrings`.

`tests/structure.js` fails on a missing key, an unused key or a console warning about missing wording.

**Add a locale.**
1. Create `www/content/<locale>/` with `meta.json` (`id`, `name`, `intl`, `currency`), `strings.json`, and any content files you have translated. Anything missing falls back to English: item by item, matched by `id`, and key by key for wording.
2. Add the locale to `flags.locales` in `config.js`. The language picker in Me then appears, and the browser's language is used on first visit if it matches.
3. Run `npm run sw`.
4. `tests/structure.js` checks the folder against English (keys, items, placeholders, plural forms). Longer languages may need rules in `css/i18n.css`, scoped with `:lang()`. German: `tests/de.js` and `docs/i18n/glossary-de.md`.

`build-single` inlines English only.

**Add a feature flag.**
1. Add it to `DEFAULTS` in `core/flags.js`, with its safe value (almost always `false`) and a comment. When a flagged feature launches, its default can become `true` in both places while `false` still switches it off: `sim2` (the realistic simulation, the default trial; `docs/SIMULATION-ENGINE.md`) is the one so far.
2. Add the same value under `flags` in `www/config.js`.
3. Read it with `flag("name")`. Keep the off path exactly as it was.
4. If the feature's modules do nothing with the flag off, load them with `later(...)` in `main.js` (see Lazy loading), so the first screen does not wait for them.

Flags are read once at start-up.

## Lazy loading

The first screen should not wait for features that are switched off. `main.js` lists each flag-gated module as `later(when, name, () => import("./features/..."))` instead of an `import` line: payments, the partner portal, review mode, the kitten course (all but `cats/species.js` and `cats/drawing.js`), the live households panel and reminders, usage statistics, the insurer hand-off, emails, store readiness, backer rewards, the pilot kit, adaptive learning, the "Puppy's here" companion, the animated puppy and outcome check-ins. `when()` is the flag, plus whatever else switches the module on with the flag off: accounts or a joined group (partner portal, so people can stop sharing), launch mode (review mode's placeholders), a kitten page load (`catMode`), PostHog's key (usage statistics), a native app build (`store/native.js`).
The first screen should not wait for features that are switched off. `main.js` lists each flag-gated module as `later(when, name, () => import("./features/..."))` instead of an `import` line: payments, the partner portal, review mode, the kitten course (all but `cats/species.js` and `cats/drawing.js`), the live households panel and reminders, usage statistics, the insurer hand-off, emails, store readiness, backer rewards, the pilot kit, adaptive learning and the training games' second set (`games2`). `when()` is the flag, plus whatever else switches the module on with the flag off: accounts or a joined group (partner portal, so people can stop sharing), launch mode (review mode's placeholders), a kitten page load (`catMode`), PostHog's key (usage statistics), a native app build (`store/native.js`).

`loadLater()` (`core/lazy.js`) fetches every module wanted at once (a `modulepreload` hint each), runs them one at a time in the order `main.js` lists them, and adds them to `window.TR`. Then the content loads. So every module registers its views, hooks, link routes, content and wording in the same order as when they were all imported up front, and before the first render. Two consequences for code:
- A module that always loads must not import a flag-gated one (that would fetch it anyway). Share what both need through the registry, or move it into a module that always loads (`live/sync.js`, `cats/species.js` and `test/marking.js` always load for this reason).
- Content filters run in their `order` (`addContentFilter(fn, order)`), not in load order: launch mode's placeholders (10) come before the kitten course's file swap (500).
- The adult rescue dog course's file swap (`rescue/track.js`) runs at 510, after the kitten course's.

The realistic simulation (sim2, on by default for a puppy; 35 modules, about 190 KB on the wire) is not needed for the Road, so it loads after it (`simui/load.js`). Before the first render only its wording (`strings-sim.json`) and its skills evidence and badges (`simui/skills.js` with `sim/evidence-ids.js`, after the flag-gated modules) load, so skill levels, badges and the skills board are as before. The rest loads when the browser is next idle after the first render (`requestIdleCallback`), or at once when a screen needs it: the Puppy tab (the trial, its debrief and result, the practice room, so also "Carry on" for a key day under way and a `#trial` deep link), the certificate of a simulation trial, and the replay. Until then those screens show a short loading state (`simLoadingHtml()`: `aria-busy`, a status line, the top and tabs in place, focus on its heading) and are drawn again when it is there, with focus moved to the new heading. Its modules still run after the flag-gated ones (`laterLoaded`); its boot hooks run as soon as it has loaded (`runHooksSince`), and on a screen that does not need it only its after-render hooks run, once, so a screen is never redrawn under someone typing (Me gains its play settings in place; a live trial's reminders are scheduled). Every module of it is hinted at once (`SIM_FILES`, checked complete by `tests/structure.js`), so its import tree costs one round trip. Meanwhile a key day under way still counts as under way (`simExpected()`: the Road says "Carry on", not "on hold"), the seasons challenge in the practice room waits for it, and household sharing (`live/sync.js`) waits before following any trial, so a shared simulation trial is not dropped. If it cannot be loaded, the screens fall back to the hour-by-hour trial with the "on hold" card, as when sim2 is off; content that cannot be loaded before the first screen still shows the "Try again" card.

`main.js` also imports, last, the few modules that are otherwise only imported further down the tree (`core/remote-flags.js`, `core/untrusted.js`, `core/version.js`, `sim/migrate.js`): everything loaded up front is then fetched as soon as `main.js` arrives, in one round trip (`tests/structure.js` checks none is left out).

With every flag off nothing is fetched and nothing waits. The single-file build bundles the `import()`s like any other import, so every module is in it. `npm run sw` lists them for offline use like every other file in `js/app`. `tests/structure.js` checks that no flag-gated module is fetched with the shipped flags and that each one loads with every flag on; `tests/perf.js` checks the speed budget of the first screen and that no simulation module is fetched before it (`index.html` also has fetch hints for its scripts, because its Content-Security-Policy `<meta>` turns off the browser's look-ahead scanner). On its emulated mid-range Android over Slow 4G the Road is interactive in about 4.7 s (6.3 s when it waited for the simulation); its header says what stands between that and 2.5 s: about 370 KB on the wire in three dependent waves (what `index.html` names, the modules, then the content the modules ask for).

**Review content.** Every content item has a `status`: `draft`, then `in_review`, then `approved`. It also has `reviewer` (initials and role only, like "AB (vet)") and `reviewedAt` (ISO date). Statuses change only through `scripts/content-review.mjs` (export packs for reviewers, import their sheets), which also writes `content/review-log.json`; CI fails if an `approved` item has no matching approval of its current wording. Items may cite `sources` (`[{ title, url }]`). Which reviewers an item needs and whether it blocks launch is in `features/review-plan.js`. The `reviewMode` flag allows review mode in the app (`?review=1`), and `launchMode` in `config.js` holds back unapproved safety-critical content. See `docs/content-review.md`.

## Rebrand

For the web app, a rebrand is one file:
1. Edit `www/brand.json`: name, title, tagline, description, site address, app id, colours (light and dark), fonts, and the mark's paths and colours.
2. Run `npm run brand`. It writes `css/brand.css`, the `index.html` title and theme colours, `manifest.webmanifest` and `capacitor.config.json` (`appId`, `appName`, background colour, notification icon colour). CI checks they match.
3. Wording uses `{brand}`, so the name changes everywhere in the app.
4. Run `npm run seo`: the search pages (`www/guides/`, `docs/seo.md`) carry the name and use `siteUrl` for their canonical addresses. CI fails until they match.

Not covered by `brand.json`, to do by hand:

- **Icons and images:** `www/icons/`, the iOS app icon and splash (`ios/App/App/Assets.xcassets`), the Android launcher icons and splash (`android/app/src/main/res/`), and the notification small icon (`ic_stat_trialrun`).
- **Native projects:**
  - **iOS:** the bundle identifier and display name in the Xcode project (`ios/App/App.xcodeproj`, `Info.plist`).
  - **Android:** `applicationId` and the app name in `android/app/build.gradle` and `res/values/strings.xml`, and the Java package folder if you change it.
  - Run `npx cap sync` afterwards.
- **Static pages and their styles:** `join.html`, `verify.html`, `privacy.html`, `terms.html` and `pages.css`.
- **Outside the repo:** store listings, screenshots, the GitHub Pages address, the Supabase project and email templates, and the Worker name (`worker/ask/wrangler.toml`).
- **Leave these alone:**
  - the storage key `trialrun.v1`, or existing users lose their progress;
  - calendar UIDs (`@trialrun`);
  - cache names in `sw.js`;
  - analytics event names.

## Parallel work: who owns which files

Each workstream works mostly in files it creates. Shared files have fixed places to add to:
- **`main.js`:** one import (or `later(...)`) line under your heading. The headings are separated by blank lines, so separate branches do not edit adjacent lines.
- **`index.html`:** one `<link>` under your heading.
- **Wording:** your own `strings-<name>.json` through `addStrings`, rather than editing the middle of `strings.json`.
- **`config.js` and `core/flags.js`:** one flag line each.
- **`www/sw.js`:** regenerated by `npm run sw`. If two branches both change it, take either side and run `npm run sw` again.

| Workstream | Owns (creates or mainly edits) | Touches, at its fixed place |
|---|---|---|
| Payments | `features/payments/`, `css/payments.css`, `content/en/strings-payments.json`, a checkout Worker or Supabase function | `main.js` slot; `payments` flag; the Road or Me entry point via `registerRoadStop` or a view; `index.html` slot |
| Partner portal | `features/partners/` (or a separate `www/partners.html` with its own modules), `strings-partners.json`, `supabase/migrations/00xx_partners.sql` | `partnerPortal` flag; `features/local.js` only for reading approved partners; `data/partners.json` format notes in README |
| Content review | `features/review-mode.js`, `features/review-plan.js`, `css/review.css`, `strings-review.json`, `scripts/content-review.mjs`, `scripts/content-sources.mjs`, `scripts/review/`, `content/review-log.json`, `docs/content-review.md`, `docs/reviewer-*.md` | the `status`, `reviewer` and `reviewedAt` fields in `content/**` (values only); `reviewMode` flag |
| German and Welsh | `www/content/de/`, `www/content/cy/` (meta, strings, content files) | `flags.locales` in `config.js`; nothing in code unless a string is missing a key |
| Cats | `features/cats/`, `content/en/cat-*.json` (breeds, lessons, hazards for cats), `strings-cats.json` | `cats` flag; `registerRoadStop` and `registerRoadItem` for cat-specific stops; `puppy/drawing.js` only if a cat drawing is added as a sibling module |
| Adult rescue dog course | `features/rescue/`, `content/<locale>/rescue-*.json`, `strings-rescue.json`, `tests/rescue.js`, `docs/rescue-track.md` | `rescue` flag; `main.js` `later` lines; `trial/quick.js` `RATES`; one line in `simui/load.js` (no realistic sim on a rescue page); review-plan areas |
| Realtime households | `features/live/`, `features/cats/share.js`, `strings-live.json`, `supabase/migrations/0011_live_households.sql`, `0022_live_kittens.sql`, `supabase/tests/live_check.sql`, `worker/push/`, `tests/live-households.js`, `tests/live-cloud.test.js`, `docs/live-households.md` | `liveHouseholds` flag and `config.js` `vapidPublicKey`; `js/cloud.js` (the live section); `features/trial/live.js` (the `liveExt` and `liveEffect` hooks only); `www/sw.js` (the `push` and `notificationclick` handlers); the hand-over path stays as the off path |
| Moderation and admin | `www/admin/` (the console page and its CSS), `www/js/admin/` (`console.js`, `api.js`, `util.js`, `guidance.js`), `www/support.html`, `www/js/support.js`, `www/delete-account.html`, `www/js/delete-account.js`, `supabase/migrations/0005_admin.sql`, `supabase/word-filter.json`, `supabase/word-filter.sql`, `scripts/word-filter.mjs`, `supabase/tests/admin_check.sql`, `tests/admin.js`, `tests/admin-api.test.mjs`, `docs/moderation-policy.md` | `meetups` flag; `features/circles.js` (the flag, the support link and the new error codes); `js/cloud.js` (`MESSAGES` only); `www/sw.js` (never caches `admin/`); `pages.css` (textarea, `.row`, `.btn.danger`) |
| Insurer hand-off | `features/insurer.js`, `strings-insurer.json`, `content/en/insurer.json`, `data/insurers.json`, `worker/insurer/`, `supabase/migrations/0007_insurer.sql`, `docs/insurer-handoff.md` | `insurer` flag; `features/certificate.js` (one button, behind the flag); `config.js` `insurerUrl`; `css/engage.css` (shared with Emails) |
| Security review | `docs/security-review.md`, `supabase/migrations/0012_security.sql`, `supabase/tests/security_check.sql`, `supabase/tests/supabase-defaults.sql`, `core/untrusted.js`, `tests/security.js` | the Content-Security-Policy `<meta>` in `index.html`, `admin/index.html` and `partners/index.html` (update its script hash when you change the inline script: `tests/security.js` says which) |
| Emails | `worker/email/`, `content/en/emails/`, `features/emails.js`, `strings-emails.json`, `www/email-preferences.html`, `supabase/migrations/0006_email.sql`, `docs/emails.md` | `js/cloud.js` only to trigger sends; `join.html` (double opt-in, behind the flag); `emails` flag; `config.js` `emailUrl` |
| Rebrand and store readiness | `www/brand.json`, `scripts/brand.mjs`, `www/icons/`, `ios/`, `android/`, store metadata, `features/store/`, `css/store.css`, `strings-store.json`, `www/.well-known/`, `supabase/migrations/0009_store.sql`, `0010_moderator_alerts.sql`, `tests/store.js`, `docs/store-review.md` | `npm run brand` outputs (`css/brand.css`, manifest, `index.html` head, `capacitor.config.json`); `aiConsent`, `nativeShare`, `appLinks`, `reviewerDemo` flags; `config.js` `reviewUrl`, `waitlistUrl`, `appLinkHosts`; `js/ask.js` (hooks), `js/cloud.js` (`signInWithTokenHash`), `join.html` and `js/pages.js` (waitlist through the Worker), the admin console's AI answers tab, `worker/email` (store routes) |
| Usage statistics | `features/analytics/`, `strings-analytics.json`, `supabase/migrations/0014_analytics.sql`, `supabase/tests/analytics_check.sql`, `www/js/admin/insights.js`, `www/admin/insights.css`, `tests/analytics.js`, `docs/analytics.md` | `analytics` flag; `js/telemetry.js` (consent and sending); `js/ask.js` (the `ai_question` event); the admin console's Insights tab (`console.js`, one line each); a new event: the catalogue, the migration's catalogue and `docs/analytics.md` together |
| Pilot kit | `features/pilot/`, `css/pilot.css`, `strings-pilot.json`, `supabase/migrations/0018_pilot.sql`, `supabase/tests/pilot_check.sql`, `www/js/admin/pilot.js`, `www/admin/pilot.css`, `tests/pilot.js`, `docs/pilot.md` | `pilot` flag; `js/cloud.js` (the pilot section and its `MESSAGES`); the admin console's Pilot tab (`console.js`, one line each); its four events in the analytics catalogue, `docs/analytics.md` and 0018's seed; `admin_export_user` (wrapped in 0018 to add the pilot) |
| Adaptive learning | `features/adaptive/`, `css/adaptive.css`, `strings-adaptive.json`, `tests/adaptive.js`, `tests/adaptive.test.mjs`, `docs/adaptive-learning.md` | `adaptive` flag; the learning hooks in `core/registry.js` (`noteLearning`, `whyLink`, `pickLearning`), called one line each from the answer and feedback code (lessons, practice, daily, review, test, games, kitten games, the simulation's lesson links and coaching); `card` and `level` fields in the question and game content |
| "Puppy's here" companion | `features/companion/`, `css/companion.css`, `strings-companion.json`, `content/<locale>/companion.json`, `supabase/migrations/0023_companion.sql`, `supabase/tests/companion_check.sql`, `tests/companion.js`, `docs/companion.md` | `companion` flag; `js/cloud.js` (the companion section); `export_my_data` and `delete_user_data` (wrapped in 0023); the `companion` review area in `features/review-plan.js` |
| Outcome check-ins | `features/checkins/`, `css/checkins.css`, `strings-checkins.json`, `supabase/migrations/0024_checkins.sql`, `supabase/tests/checkins_check.sql`, `www/js/admin/outcomes.js`, `content/*/emails/checkin_due.json`, `tests/checkins.js`, `docs/outcomes.md` | `checkins` flag; the Outcomes section appended to the Insights view in `www/js/admin/console.js`; the `checkins` email category in `worker/email` and `email_category`; `user_data_export` and `retention_targets` wrapped in 0024 |
| Seasons and weekly challenges | `features/seasons/`, `css/seasons.css`, `strings-seasons.json`, `content/<locale>/seasons.json`, `tests/seasons.js`, `docs/seasons.md` | `seasons` and `seasonEvents` flags; `SEASON_TAGS` in `features/adaptive/map.js` and its line in `adaptive/index.js`; the `seasons` review area in `features/review-plan.js` |
| Training games, second set | `features/games2/`, `css/games2.css`, `content/<locale>/games2.json`, `strings-games2.json`, `tests/games2.js`, `docs/games2-review.md` | `games2` flag (off; draft content for the behaviourist); one `onContent` and one `resolve` branch in `features/adaptive/index.js` (`train:` refs); the `games2` area in `features/review-plan.js`; a level reached is kept when a module adds labelled evidence (`features/skills.js`) |
| Realistic kitten trial | `features/kitsim/`, `content/<locale>/kitsim/`, `strings-kitsim.json`, `tools/kitsim-bundle-data.mjs`, `tests/sim/kitten-*.test.mjs`, `tests/kitsim.js`, `docs/kitten-sim.md` | `kitSim` flag (off; draft for the vet and behaviourist); the optional species hooks in `features/sim/` (no-op for the puppy: keep them so); `TRIAL_SLOT` in `cats/room.js` and the realistic-trial line in `cats/cert.js`; the `kitsim` area in `features/review-plan.js` and `CONTENT_FOLDERS` in `scripts/review/lib.mjs` |
| Accessibility | `css/a11y.css`, `features/a11y.js`, `strings-a11y.json`, `tests/a11y.js`, `tests/lib/a11y-hook.js`, `tests/lib/a11y-rules.js`, `docs/accessibility.md` | small, reviewed edits across views (labels and roles in `strings.json` keys, focus handling in `core/ui.js` (`focusKey`, `restoreFocus`, `announce`)); coordinate before touching a feature another stream owns. `render()` keeps keyboard focus on the same control; code that moves focus itself after render wins. Every drag needs a tap alternative and every timed part must honour `pace().untimed` (No time limit). Every screen has exactly one `h1` (`<h1 class="h2">` draws it as an h2; `class="sr-only"` when nothing is on show), messages go through `toast()`, and a video needs a `.vtt` captions file and a transcript (`learn/media.js`) |
| Admin and operations | `www/js/admin/ops.js`, `www/js/admin/ops-lib.js`, `www/admin/ops.css`, `supabase/migrations/0025_ops.sql`, `supabase/tests/ops_check.sql`, `tests/ops.js`, `tests/ops.test.mjs`, `scripts/restore-drill.sh`, `docs/operations.md` | the admin console's tab list and wiring in `www/js/admin/console.js` (one `createOps` block); `pushUrl` in `config.js` (Service health only); `GET /health` in each `worker/*/src/index.ts`; `admin_export_user` wrapped to add a `support` section |
| Verified provider directory | `features/directory.js`, `strings-directory.json`, `www/provider-apply.html`, `www/js/provider-apply.js`, `www/js/admin/directory.js`, `supabase/migrations/0026_directory.sql`, `supabase/tests/directory_check.sql`, `tests/directory.js`, `docs/directory.md` | `directory` flag (off; off-only remotely) and `directoryApplyUrl` in `config.js`; one `later(...)` line in `main.js`; one `createDirectory` block in `www/js/admin/console.js`; `POST /forms/directory` in `worker/email/src/store.ts`; `support.js` fills in the category and subject from the report link; `user_data_export` and `delete_user_data` wrapped in 0026 |
| Experiments | `core/experiment-points.js`, `features/experiments/`, `strings-experiments.json`, `www/js/admin/experiments.js`, `supabase/migrations/0029_experiments.sql`, `supabase/tests/experiments_check.sql`, `tests/experiments.js`, `tests/experiments.test.mjs`, `docs/experiments.md` | `experiments` flag (off; off-only remotely) and the `experiments` list in `flags.json`; one `experimentPoint` read in `onboarding.js` and `payments/paywall.js`; `experiment_exposure` in the analytics catalogue; the Insights view in `admin/console.js`; `proposeFlags` keeps the list (`ops-lib.js`) |
| Kickstarter operations | `www/js/admin/kickops.js`, `www/js/admin/kickops-lib.js`, `www/data/campaign-updates.json`, `supabase/migrations/0028_kickops.sql`, `supabase/tests/kickops_check.sql`, `www/content/*/emails/backer_code.json` and `campaign_live.json`, `worker/email/test/kickops.test.ts`, `tests/kickops.js`, `docs/kickstarter-operations.md` | the existing `backers` flag (no new flag); one `createKickops` block in `www/js/admin/console.js`; the import in `www/js/admin/backers.js` (import only, pledges, semicolon files); `campaignUpdates()` in `www/js/pages.js` (back.html, supporters.html); `backer_code` and `campaign_live` in `worker/email/src/render.ts`, `index.ts` and `policy.ts`; `email_category` and `email_claim_due` wrapped in 0028 |
| Notifications | `features/notify/`, `strings-notify.json`, `supabase/migrations/0027_native_push.sql`, `supabase/tests/native_push_check.sql`, `tests/notifications.js`, `worker/push/test/native.test.ts`, `ios/App/App/App.entitlements`, `docs/notifications.md` | `nativePush` flag (off) and `nativePushReady` in `config.js`; the `notifyExt` hook in `trial/reminders.js` (used by `companion/dates.js`; `live/push.js` hides its card when the apps' card takes over); `worker/push` (categories, `POST /native/test`); `AppDelegate.swift`, `AndroidManifest.xml`, `scripts/native-config.mjs`, `fastlane/Fastfile`, `release.yml` |
| Meet-ups, second version | `features/meetups/`, `css/meetups.css`, `strings-meetups.json`, `supabase/migrations/0030_meetups2.sql`, `supabase/tests/meetups2_check.sql`, `www/js/admin/meetups.js`, `tests/meetups.js`, `docs/meetups.md` | `meetups` flag (existing, off); `main.js` `later` lines; `circles.js` hooks (`circlesExt`, one call at each place); `js/cloud.js` (meet-up calls and `MESSAGES`); `console.js` (wiring, as for the directory); the retention, export and deletion wraps in 0030; `supabase/tests/run.sh`, `rls_check.sql`, `admin_check.sql`, `privacy_check.sql`, `retention_check.sql` (one line each) |
| Offline-first households | `features/offline/`, `strings-offline.json`, `supabase/migrations/0032_offline_households.sql`, `supabase/tests/offline_households_check.sql`, `tests/offline-households.js`, `tests/offline-households.test.mjs`, `docs/offline-households.md` | `offlineHouseholds` flag (off; off-only remotely); the `lhExt` hooks in `live/sync.js` (empty unless the flag is on) and two lines in `live/panel.js` (`lhExt.line`, `lhExt.offline`); `TRCloud.liveReplay` in `js/cloud.js`; the `moment_also` and `cover_superseded` log kinds and `live_trials.cover_start` / `fold_from_seq` (0032) |
| Referrals and gifting | `features/referrals/`, `strings-referrals.json`, `www/js/admin/referrals.js`, `supabase/migrations/0033_referrals.sql`, `supabase/tests/referrals_check.sql`, `tests/referrals.js`, `docs/referrals.md` | `referrals` flag (off; off-only remotely); two `later(...)` lines in `main.js` and the `backers` line's condition (backers or referrals); one `createReferrals` block in `www/js/admin/console.js`; the redeem screen in `features/backers.js` (gift and partner codes, `strings-backers.json`); `POST /gift`, the gift webhook branch, `gift_refunded` and `databasePartnerCodes` in `worker/payments` (behind `GIFTS` and `PARTNER_CODES`, both off); `backer_redeem` and `user_data_export` wrapped in 0033; coverage rows in `supabase/tests/privacy_check.sql`; a section in `www/privacy.html` |
| Lifecycle messages | `features/lifecycle/`, `content/*/lifecycle.json`, `strings-lifecycle.json`, `content/*/emails/lifecycle_*.json`, `www/js/admin/lifecycle.js`, `supabase/migrations/0031_lifecycle.sql`, `supabase/tests/lifecycle_check.sql`, `worker/email/test/lifecycle.test.ts`, `tests/lifecycle.js`, `docs/lifecycle.md` | `lifecycle` flag (off; off-only remotely); the `lifecycle` category in `notify/policy.js` and `notify/index.js` (`NT_RANGES`, ids 45000-45009) and `strings-notify.json`; `lifecycle_message` in the analytics catalogue; one `createLifecycle` block in `www/js/admin/console.js`; `footer_lifecycle` / `unsubscribe_lifecycle` in `emails/layout.json`; the `lifecycle` category in `worker/email/src/render.ts`, `index.ts`, `policy.ts` and `LIFECYCLE_EMAILS` in `wrangler.toml`; the `lifecycle` choice in `email-preferences.html`; `email_category`, `email_claim_due` and `user_data_export` wrapped in 0031; `review-plan.js` |
| Sound and haptics | `features/sound/`, `www/sounds/manifest.json`, `strings-sound.json`, `tests/sound.js`, `docs/sound.md` | `soundEngine` flag (off; off-only remotely); `soundCue` and `soundHtml` in `core/registry.js`, called one line each from `core/ui.js` (`fx`), `onboarding.js` (the celebration buzz), `simui/feedback.js` (`haptic`), `simui/play.js` (the view after each minute), `simui/settings.js` (the panel) and `me.js` (the Settings card); `sounds/manifest.json` in `scripts/sw-list.mjs` |
| Search pages | `scripts/seo-pages.mjs`, `www/guides/` (generated), `www/robots.txt` (generated), `content/<locale>/seo.json`, `tests/seo.js`, `tests/seo.test.mjs`, `docs/seo.md` | `config.js` `seo` (not a feature flag: `publish` off keeps every page noindex, out of the sitemap and robots.txt, and unlinked from the app); the `seo` area in `features/review-plan.js`; `scripts/sw-list.mjs` (leaves `seo.json` out of the offline list); `scripts/stage.mjs` (staging pages noindex); the check in `tests.yml` |

| Partner portal, second version | `features/partners2/`, `strings-partners2.json`, `www/partners/partners2.js`, `www/partners/verify-brand.js`, `www/js/admin/partners2.js`, `content/*/emails/partner_bulk_invite.json`, `supabase/migrations/0034_partners2.sql`, `supabase/tests/partners2_check.sql`, `tests/partners2.js`, `worker/email/test/partners2.test.ts`, `docs/partners2.md` | `partners2` flag (off); `main.js` `later` line; `portal.js` (`EXT` and `PORTAL`, one call at each place); `js/pages.js` (adds `verify-brand.js` to the check page); `console.js` (wiring, as for meet-ups); `css/partners.css`, `partners.css`, `pages.css`, `admin.css` (a few lines each); `worker/email` (`render.ts`, `index.ts`, `policy.ts`: the `partner_bulk_invite` service email); the wraps in 0034 (`accept_partner_invite`, `partner_invite_info`, `email_category`, `email_claim_due`, `user_data_export`); `supabase/tests/run.sh`, `security_check.sql`, `privacy_check.sql` (one line each) |

Files with no single owner, to change only in small, separate commits: `core/state.js` (add new `S` fields at the end of `DEF()`, plus a line in `migrate()`), `core/router.js`, `core/registry.js` and `core/content.js`. Run every test before merging; `tests/structure.js` catches most structural mistakes, such as missing keys, review fields or offline files.
