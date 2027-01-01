# Code notes: the longer explanations of the modules that load before the Road

Comments ship to the browser: every byte of a module that loads before the Road (the home screen) counts against the
speed budget in tests/lib/perf-load.js, read by tests/perf.js. So the longer explanations of those modules live here,
word for word as they were in the code, and each module keeps a one-line comment pointing to this file (December
2026; tests/perf.js has the numbers). Short comments next to the line they explain stay in the code.

Keep a note here up to date when you change what it describes. A module that loads only after the Road, or only with
a flag that ships off, can keep long comments in the code: they cost the first screen nothing with the shipped flags
(with every flag on they still count, against ALL_BUDGET).

Each section is one file, its notes in the order they come in the file, each with the line of code it was above.

## www/js/app/core/content.js

At the top of the file:

```text
Content: everything people read that is not interface wording (lessons, questions, breeds, places, badges...).
It lives in www/content/<locale>/<name>.json, and every item has a stable id and a review status:
"draft" | "in_review" | "approved", with "reviewer" and "reviewedAt" (all current content is "draft").

A module says which content it needs with onContent(name, fn). At start-up loadContent() fetches every file
asked for, plus strings.json (interface wording) and meta.json (locale details), and then calls each fn with
that file's data, in the order the modules registered. Items missing from a translation fall back to English
one by one (matched by id), so a partly translated locale still works.

The single-file build (scripts/build-single.mjs) puts all English content in window.TR_CONTENT and the brand
in window.TR_BRAND, so nothing is fetched there.
```

Above `const FILTERS = [];`:

```text
Content filters: addContentFilter(fn, order) runs fn(name, data) on every loaded file, after the wording has loaded
and before any onContent handler sees it. fn returns the data to use instead, or nothing to keep it as it is.
Filters run in order (lower first; the same order in the order they were added), not in the order modules happen
to load, since flag-gated modules load later (main.js). Content review uses this in launch mode (order 10), to keep
unapproved safety-critical text out of the app before the kitten course swaps its files in (500).
```

Above `let VARIANT = null, vary = null;`:

```text
Regional wording (features/langs/: the usEdition and regionalGerman flags, both off). A flag-gated module may set one
function, called once every file has loaded and been laid over English, with the files and the locale, before the
wording is set: it returns (name, data) => data to rewrite each file's text for where the person lives (US spelling,
Swiss ss), or nothing to leave them as they are. Unset, as shipped, nothing changes. varyText(name, data) applies
the same to wording loaded later (the simulation's own text).
```

Above `const NO_TIE = new Set(["id", "ids", "lesson", "lessons", "card", "cards", "url", "href", `:

```text
Typography, for every wording and content file as it loads (and the simulations' own text, varyText): a one-letter
prefix stays with its word ("P-plate", "L-Schild", "E-Mail": an invisible word joiner after the hyphen, so a line
never ends in "P-"; the hyphen itself stays the font's own, which has no non-breaking hyphen), and a number stays
with its per cent sign ("30 %" in German and Welsh: a no-break space). Ids and addresses are left alone.
```

## www/js/app/core/debug.js

At the top of the file:

```text
A deliberate debug and test namespace. window.TR holds every export of every app module, read live, so
TR.S is always the current state. The same names are also set on window (S, go, render, BANK, PACE...)
because the browser tests, and people poking at the console, used them when the app was one inline script.
A name is only aliased onto window if the browser does not already use it. Writing TR.S (or window.S)
goes through the module's setter (setS) where one exists.
```

## www/js/app/core/events.js

At the top of the file:

```text
One delegated listener per event type. Features register what they handle in registry.js:
registerClick and registerAction for buttons, onInput and onChange for form fields.
A tap on a button that nothing has registered yet, while modules are still loading after the first screen (the
course's screens, and the flag-gated features marked after: core/lazy.js), is kept: the button is marked busy and
the tap is handled once they are in (a "Next step" on the Road that starts a game or a lesson, for one).
```

## www/js/app/core/experiment-points.js

At the top of the file:

```text
Experiment points: the only places an experiment (A/B test; docs/experiments.md) can change anything.

A point is declared in code with every variant it can show, shipped in the app:
  const P = experimentPoint("onboarding.intro", { control: "", b: "intro_b" }, { about: "...", courses: ["puppy"] });
and read where it is drawn with P.value(), which gives the control's value unless an experiment that is running
has put this person in another variant. The remote switches file (www/flags.json) can only say which of these
variants to show and to whom: it can never bring text, HTML, an address or a number into the app, because a
variant's value always comes from here.

Without the experiments flag (and its engine, features/experiments/index.js) nothing registers a chooser, so every
point shows its control: the app is exactly as before.

Some things may never be tested, whatever a definition says (docs/experiments.md, "What may never be tested"): the
theory test and its pass marks, the certificate, safety and health content, consent and privacy wording, and the
prices actually charged. A point whose id starts with one of DENIED_PREFIXES, or has one of DENIED_WORDS as a part
(split at "." "_" and "-"), is refused: it is not registered, always shows its control, and logs an error that the
tests catch. tests/experiments.test.mjs checks the list.

This module imports nothing and touches no browser object at load, so the admin console and the Node tests import it.
```

## www/js/app/core/flags.js

At the top of the file:

```text
Feature flags: switches for work that is built but not yet launched. Values come from window.TR_CONFIG.flags
in www/config.js, over the defaults below. A flag set to a value of the wrong type is ignored (with a warning).

To add a flag:
1. add it to DEFAULTS with its safe value (almost always false; sim2 is on by default, as a launched feature that can still be switched off) and a one-line comment saying what it switches;
2. add it, set to the same value, under flags in www/config.js, so deployers can see it;
3. read it where needed with flag("name"), and keep the "off" path exactly as it was;
4. if it may be switched remotely, add it to REMOTE_POLICY in core/remote-flags.js (until then it never is).
Flags are read once at start-up; changing config.js needs a reload. Remote switches (flags.json, config.js
remoteFlagsUrl) are applied over config.js within REMOTE_POLICY, from the copy fetched at the previous start: see
docs/release.md.
```

## www/js/app/core/i18n.js

At the top of the file:

```text
Locale, interface wording and formatting.
t(key, vars) returns the wording for key in the current locale, falling back to English (then to MISSING, never
the key), with {name} placeholders filled from vars ({brand} is always the product name). The wording lives in
www/content/<locale>/strings.json; keys are grouped by the module that uses them (road.*, me.*, ...).
The result is inserted as HTML, as the wording was before: keep markup out of translations except the simple
tags the English already has (<b>, <i>, <br>), and never use a double quote in wording used inside an attribute.
Numbers, money and dates go through Intl with the locale's own conventions (content/<locale>/meta.json).

Plurals: a key whose value is an object ({ "one": "...", "other": "..." }, plus "zero", "two", "few" or "many"
where a language needs them) picks its form with Intl.PluralRules from vars.count, so each language can say
"1 stop" and "3 stops" its own way. Write the number in the text as {count}. Missing forms fall back to "other".

Never build a sentence from pieces: give each sentence its own key, with placeholders only for names, numbers
and dates, so translations can put the words in their own order.
```

Above `const JOINER = /⁠/g, NBSP_PERCENT = / %/g;`:

```text
Text that leaves the app. The content loader (core/content.js tie) puts an invisible word joiner (U+2060) after the
hyphen of a one-letter prefix ("P-plate", "E-Mail") and a no-break space before a per cent sign ("30 %"), for
line breaking on screen. Neither belongs in text that goes anywhere else: the clipboard, a share sheet, a calendar
file, a download, an email link, a Worker or the database (where "E-Mail" with a joiner would not match "E-Mail"
and a spreadsheet would not read "30 %" as a number). plainText(s) takes them out again; plainJson(v) is
JSON.stringify(v) with the same done to every string in it (U+2060 and U+00A0 are never escaped by JSON, so this
is safe on the JSON text). Every such exit goes through one of these (tests/plain-text.test.mjs looks for exits
that do not). The classic scripts (js/cloud.js for every Supabase request, js/ask.js) use window.TRPlainText,
set here: the joiners only exist on pages that load this module, as core/content.js does.
```

## www/js/app/core/lazy.js

At the top of the file:

```text
Lazy loading for flag-gated features (docs/ARCHITECTURE.md, "Lazy loading"). A feature that is built but switched
off (payments, the partner portal, the kitten course, live households, the pilot kit...) is not fetched or run at
all, so the first screen only waits for what it shows.

main.js lists each such module as later(when, name, load, opts):
  when()  true when this page load needs the module: its flag is on (or, for a few, something else that switches
          it on, such as a native app build). Read once at start-up, like the flags.
  name    its name in window.TR's module list (core/debug.js), as for the modules main.js imports up front.
  load    () => import("./features/...") with the path written out, so the single-file build (esbuild) can bundle it.
  opts    optional: { after: true } when it is not needed to draw the Road or the first run: it loads after the
          first screen (below). { css: "name" }: its stylesheet, loaded with it and in before it draws (loadCss).
          { screen: true }: one of the course's screens (below). { media: "query" }: wanted only when the window
          matches it at start-up as well (the layouts for wide screens: not fetched on a phone in portrait).
What each one needs fetched with it, its own imports and the content and wording files it asks for, is in
core/lazy-files.js (written by npm run sw from these lines and the modules): fetched at once with it, so a module
costs one round trip, and its content does not wait until it has run. js/app/hints.js (from index.html) starts on
the modules whose when() is a flag alone while main.js's own imports are still on their way.

Before the first screen, loadLater() runs the modules wanted that are not marked after, one at a time in the order
main.js lists them, so each registers its views, clicks, hooks, link routes, content and wording exactly as if it
had been imported up front, after the modules that are. They are fetched all at once (a modulepreload hint each),
so the order costs no extra round trips. main.js waits for this before it loads the content, because a module asks
for its content and wording files (onContent, addStrings) as it runs.

After the first screen, loadAfter() runs the ones marked after, the same way (fetched at once, run in order). Until
they have run (laterPending()), core/router.js draws only the Road and the first run; any other screen shows a short
loading state and main.js draws it again once they are in, after their content and boot hooks (see main.js). A
page load that opens on a link they may handle (#name=value, or a screen no module loaded so far has) runs them
before the first screen instead (loadLater's now()).

The course's screens (the Puppy tab and the hour-by-hour trial, the lessons, the Test, the certificate, Me...) are
later(...) lines too, marked { screen: true }, with a when() that is always true: they used to be imported up front,
but neither the Road nor the first run draws them. They come first in main.js, and load after the first screen
like the ones marked after, before those (in their order), unless loadLater's screensNow() says this page load needs
them before it (a live trial under way, the puppy's or the kitten's, or a page opening on one of their screens) or a
flag-gated module wanted before it imports one (core/lazy-files.js "screens"): then they run first of all, before the
other modules wanted then, as they did when they were imported up front. Either way they run in the order main.js
lists them. No flag-gated module wanted before the first screen imports one now (tests/structure.js checks
core/lazy-files.js): they reach them through features/screens-ext.js (core/registry.js, "The course's screens",
below), so with every flag on the screens still load after the Road.

The kitten and rescue courses' own screens are { screen: true } lines too, in their place further down, wanted only on
their course's page load (when() catsSpecies.catMode, rescuePage): the Kitten tab and its trial, the kitten's
certificate and its live trial's reminders (cats/room.js, trial.js, cert.js, reminders.js), and the rescue course's
quick trial (rescue/trial.js). They used to be ordinary lines, and as they import the puppy's screens (which they
extend or replace), every kitten or rescue page load brought all the screens in before the Road. Now they load with
the puppy's, after the Road or before it, in the same order as before either way. What the kitten's Road needs from
them is the kitten's state (catState(), put right before every render at order 2, first of all, as the Kitten tab's
hook did): that is cats/state.js, a line of its own before the first screen, which cats/trial.js re-exports; the
kitten's road items, badges and skills were already in cats/games.js. The puppy content files the screens ask for
(the lessons' cards, the hazards, the games...) now come after the Road, after the kitten and rescue courses' content
filters (cats/course.js, rescue/track.js) have swapped their own versions in and put the puppy files back at boot: so
a puppy file first asked for after boot is handed to the modules that asked for it as the course's version (or, for
the rescue course's reworded files, reworded), and put back once they have had it, as at start-up. A page load that
opens on one of their screens by its address (#me, #learn) brings everything in before the first screen (linkFirst,
as on a puppy page), so art2/adult.js, which chose the grey muzzle's art from S as it ran, chooses it just before the
first render when S is not set yet. (January 2027; measured in tests/perf.js, "The kitten and rescue courses".)

earlyLoaded resolves once the modules before the first screen have run (the simulation's skills evidence waits for
it). laterLoaded resolves once every wanted module has run, the after ones too: the simulation
(features/simui/load.js, which loads after the first screen) and the realistic kitten trial wait for it before their
own modules run, so they still come after all of these, in the same order as before. With every flag off, only the
course's screens are fetched, after the first screen.
```

Above `const sheets = new Map();`:

```text
A feature's stylesheet, css/<name>.css (later(..., { css: "name" }); js/app/hints.js starts it early). The <link> goes
right after index.html's <meta name="lazy-css" content="name">, its old place, so the cascade order is unchanged.
Resolves once loaded (or failed, logged: unstyled beats not at all); loadLater() and loadAfter() wait for it. The
single-file build has it inline (<style data-css>).
```

Above `export const drawsNow = (v) => opened !== null && screensIn && !rest.some((x) => x.views.includes(v));`:

```text
screenFirst (docs/screenfirst.md): whether the screen v can be drawn while the modules marked after are still on
their way: the flag is on, the course's screens and their content came before the first screen, and none of the
modules still to come is one it needs (later(..., { views })). Always false with the flag off, so every screen but the
Road and the first run waits for them, as before.
```

Above `export async function loadLater(M, { now, screensNow = () => false, prefetch = () => {}, screen } `:

```text
Before the first screen: loads the modules wanted that are not marked after, adds them to M and to window.TR, and
resolves with them (earlyLoaded too). prefetch(names) is given the content they will ask for, to start fetching it
(core/content.js prefetchContent). now(), asked once they have run, true: the after ones too, straight away.
The course's screens ({ screen: true }) count as after, unless screensNow() is true or a module wanted before the
first screen imports one of them (core/lazy-files.js screens).
screen(), given by main.js only with the screenFirst flag on (docs/screenfirst.md): the course's screen this page load
opens on, or "". With one, the course's screens come first too, and so do the modules marked after whose views list
it, after the others (in their order, as they would have come).
```

## www/js/app/core/registry.js

At the top of the file:

```text
Registration points. Features add themselves here instead of editing shared switch statements, so a new
feature is a new file plus one import line in main.js. This module imports nothing, so it is always ready
before any feature module runs.

Views      registerView(name, fn, { tab })   fn() returns the view's HTML; tab is the tab it sits under
                                             (a tab id, or a function returning one). Default tab: "road".
Clicks     registerClick(when, fn, order)     buttons only. when is a data-* attribute name (matches when
                                             present) or a function (dataset, button, event) -> boolean.
                                             The first match (lowest order) handles the click.
Actions    registerAction(names, fn, opts)    data-act="name". fn(dataset, button, event) may return RENDER
                                             to save and re-render afterwards; opts.top scrolls the view to the
                                             top after that re-render.
Inputs     onInput(selector, fn) / onChange(selector, fn)   delegated input and change events.
Hooks      onBoot(fn, order)                  once, after content has loaded and before the first render.
           onBeforeRender(fn, order)          at the start of every render, after the view name is settled.
           onAfterRender(fn, order)           after the view's HTML is on the page (wire up timers, drag, etc.).
Order numbers keep the old single-file order; lower runs first. New code can leave them at the default.
A module loaded after the first render (the simulation, features/simui/load.js) registers in the same way. It has
missed boot, so its loader takes hookMark() before importing it and then runs runHooksSince("boot", mark): the boot
hooks it added, in order. runHooksSince("after", mark) runs its after-render hooks once on the screen as it is.
The course's screens load after the Road too (main.js, core/lazy.js): see "The course's screens" below.
```

Above `export const ROAD_ITEMS = {};`:

```text
Road, badges and skills. Each is keyed by an id that also appears in content/en (road.json, badges.json,
skills.json), which holds the words; the code here holds only the rule.

Road items  registerRoadItem(id, { done, attrs, title })   one tick-box on a stop. done() -> boolean; attrs are
                                             the button's data-* attributes that open it. title overrides
                                             road.json's roadItems title (lessons use their lesson title).
Road stops  registerRoadStop({ n, title, description, items })   an extra stop; stops are shown in n order.
Badges      registerBadge(id, { ok, shown })  ok() -> earned; shown() -> whether it is on the shelf at all.
            title() and description() give the words of a badge that is not in content/en/badges.json.
Skills      registerSkillSource(skill, id, fn, opts)   one piece of evidence for a skill; fn() -> boolean. Evidence
            not in content/en/skills.json gives opts.label() for its words; opts.replaces lists content
            evidence ids it stands in for (the simulation's evidence replaces the old trial's, spec 9.2).
```

Above `export const LINK_ROUTES = {};`:

```text
Link routes: deep links that carry a value, such as #partner=CODE.
registerLinkRoute(name, fn)   when the app opens, or the address changes, with #name=value, fn(value) runs
                              instead of the usual routing. fn sets S.view (and may tidy the address); the
                              app then renders. The older #invite= and #take= links are handled in main.js.
```

Above `const LEARNING = { note: null, why: null, pick: null };`:

```text
Learning (the adaptive flag, features/adaptive/; docs/adaptive-learning.md). Every answer, game call and
simulation choice is reported with noteLearning(ref, right), and a wrong one can show whyLink(ref): a "Why?" button
to the lesson card that explains it. ref names the item: "q:<question id>", "food:<n>", "advert:<n>",
"walk:<moment>", "sit", "hz:<object>", "rd:<n>", "catgame:<game>:<n>", "sim:<lesson tag>". pickLearning(kind,
options) lets the adaptive module choose the next practice or daily question. With nothing registered (the flag
off) noteLearning does nothing, whyLink returns "" and pickLearning returns null, so every screen is as before.
```

Above `const SOUND = { cue: null, html: null };`:

```text
Sound and haptics (the soundEngine flag, features/sound/; docs/sound.md). soundCue(name, data) hands a moment to the
sound engine: "fx" (core/ui.js fx(kind)), "vibrate" (a one-off buzz, such as the first-run celebration), "haptic"
(the simulation's haptic(kind)), "sim" (the simulation's view after each minute and action) and "owns" (does the
engine take over a simulation setting, "captions" or "haptics"?). It returns true when the engine dealt with it.
soundHtml(where) is the engine's settings section for Me or the game's settings panel. With nothing registered (the
flag off) soundCue returns false and soundHtml returns "", so every caller does exactly what it did before.
```

Above `export const ME_SECTIONS = ["progress", "reminders", "settings", "community", "account"];`:

```text
---------- Me cards ----------
Every card a feature adds to Me says which part of Me it belongs to, so that with the meGroups flag (features/me-groups/,
docs/me-groups.md) Me can be shown as a few sections that open and close:
  registerMeCard(id, section)   id: the card's element id. section: "progress" (your puppy and progress; the default,
                                and the section that is open at first, so a card that names none is never hidden),
                                "reminders", "settings", "community" or "account".
The card is still added the way it always was (an onAfterRender hook, before the "Start over" card); this only labels
it. showMeCard(id, opts) opens the section holding that card and scrolls it into view (opts.focus: and moves focus to
its heading); call it after go("me") from code that sends someone to a particular card. With the flag off nothing
reads the labels and showMeCard does nothing, so Me is exactly as before.
```

Above `const PARTS = {};`:

```text
---------- The course's screens ----------
The Puppy tab and the hour-by-hour trial, the lessons, the Test, the certificate, the games, Me and the rest load
after the Road (main.js, the later(...) lines marked { screen: true }; core/lazy.js). What the always-loaded modules
need from them is in features/screens.js, or, when it is drawn or done by a screen's own code, goes through here:
registerScreenPart(name, fn) in the screen's module; screenPart(name, ...args) runs it and returns what it returns,
or "" while that module has not loaded. Each one can only matter once the screens are in (a live trial under way
loads them before the first screen: main.js):
  liveHome    the live trial's card on the Road and at its eighth stop (features/trial/live-view.js liveHomeHtml)
  liveCancel  cancels the reminders of a running live trial that is being replaced (features/trial/reminders.js)
  roomArt     the game room's background, redrawn (art2 flag: features/art2/room.js; simui/scene.js roomBg)
A flag-gated module wanted before the Road does not import a screen's module either (it would bring every screen in
before the Road: core/lazy.js); it imports features/screens-ext.js instead (January 2027), which holds:
  the extension points the screens read and those modules fill: notifyExt (notify/, lifecycle/, polish/deeplinks.js),
    liveExt (live/sync.js) and SHARE_DRAW (backers.js), re-exported by features/trial/reminders.js, trial/live.js
    and share.js, so each is one object; and small helpers: lnPlugin, webNote (reminders.js) and shared
    (household.js), moved there word for word;
  screenMod(name): a screen's module by its name in main.js once it is in (it has run and its content has loaded:
    from earlyLoaded when the screens loaded before the first screen, else once the modules after it are in,
    laterPending() false), otherwise null; whenScreen(name, fn, button) runs fn once it is (the button marked busy
    meanwhile, as core/events.js does).
The live trial's routine and its wording (COVER, MOMENTS, mdef) moved to features/trial/schedule.js, so live
households name the parts of the day before the screens load. What each module does until the screens are in: live
households connect, catch up and send only once the hour-by-hour trial's modules are in (as they already waited for
the simulation); a notification tap or an app link is routed once they are in, so it can open one of their screens
(on a cold start it used to wait for the first screen); "Why?" (adaptive) waits for the lesson cards, and a #card=
link followed meanwhile opens Learn, then the card; the seasons' challenges notice progress in the games and the
Try its once those are in (a first look waits for them); the rescue course's switch cancels a running live trial's
reminders with screenPart("liveCancel"), as the breed matcher does. The rest (the games2 card links, the trial
screen's reminder offer, the weekly challenge's lesson) is drawn only once the screens are in (core/router.js).
```

## www/js/app/core/remote-flags.js

At the top of the file:

```text
Remote switches: a small JSON file (www/flags.json, or the address in config.js remoteFlagsUrl) read once at start-up,
which can switch some feature flags on or off without a release. docs/release.md says how to use it.

Safe by design:
- only the flags listed in REMOTE_POLICY can be switched, and only in the directions it allows. A flag that is not
  listed (a new flag included) is never switched remotely until someone adds it here on purpose;
- a flag is switched on remotely only when its prerequisites are in place: the config.js settings it needs are filled
  in, and the flags it builds on end up on as well. Some flags can never be switched on remotely (they need a review
  first, or open a back door), and some can never be switched off (aiConsent: the consent before the first AI question);
- locales can only be narrowed to languages config.js already offers (English always stays);
- nothing else in config.js (addresses, keys, launchMode) can be changed remotely;
- start-up never waits for the network: it applies the copy fetched last time (kept on the device for
  REMOTE_MAX_AGE_DAYS), then fetches a fresh one in the background for the next start. So a change takes effect on
  the next start after the app has seen it (on the web, usually the second page load). A file that cannot be fetched
  in time, is not JSON or is too large changes nothing: the last good copy stays, so a switch that turned something
  off stays off while offline. A file past its "expires" date clears it, and with no copy the built-in flags apply.

This module has no side effects at load time, so the Node tests (tests/remote-flags.test.js) import it directly.
```

Above `export async function refreshRemoteFlags(cfg, root, deps = {}) {`:

```text
Fetches the remote file in the background, with a time limit and past every cache (a fresh query string and
cache: "no-store"; the service worker leaves flags.json alone), and keeps it as the copy the next start-up uses.
A file past its expires date clears that copy; anything else that goes wrong (offline, timeout, an error status,
not JSON, too large) keeps the last good copy. Resolves, never rejects, to { ok, kept, why }.
deps: { fetch, storage, now } for the tests; the app passes nothing. root: where a relative address starts from.
```

## www/js/app/core/router.js

Above `const FIRST_VIEWS = ["road", "intro"];`:

```text
While the flag-gated modules that load after the first screen are on their way (core/lazy.js), only the Road and
the first run are drawn: every other screen may hold a card, a view or a lock from one of them. Any other screen
shows this instead (the top and tabs in place, a heading for focusView() and a status line), and main.js draws it
again once they have run. A screen one of them adds is not known yet, so it is not sent back to the Road.
With the screenFirst flag on (docs/screenfirst.md), a registered screen is drawn at once when core/lazy.js drawsNow()
says what it needs is in; main.js draws it again once the rest is in (catchUp).
```

## www/js/app/core/state.js

Above `export const STORE = { saveFailed: false, unreadable: false };`:

```text
Storage trouble on this visit, told to the person by features/robust.js: saveFailed, the last save was refused
(private browsing, storage switched off or full); unreadable, the progress saved on this device could not be read
at start-up, so it was put aside under UNREADABLE_KEY (with ".last" for a second one) instead of being overwritten
by the fresh start. Download my data (features/privacy.js) includes the copy.
```

## www/js/app/core/tabs.js

At the top of the file:

```text
The app open in two tabs or windows at once (docs/robustness.md, "Two tabs"). Every store keeps a copy in memory of
what it saved under its own trialrun.* key, so without this the tab that saved last would put its older copy back
over the other tab's. When another tab saves one of these keys (the browser's storage event, which never fires in
the tab that saved), the store's handler takes the other tab's copy over, or merges it with its own: logs and
outboxes as the union of their items by id, the newer copy of an item (by its own timestamp) winning, and items
deleted in either tab kept deleted. A merge that adds something the other tab did not have is saved again, so the
other tab gets it in turn; one that adds nothing is not, so the two settle at once.

  onOtherTab(key, fn)  fn(raw) gets the other tab's saved text, or null when it removed the key (or cleared all
                       storage); it returns true when the screen should be drawn again.
  setTabRedraw(fn)     how to draw it again (features/robust.js: not under a field being typed in).

The progress itself (trialrun.v1) is features/robust.js's takeOver(); the simulation, which runs in memory, is not
merged at all: only one tab plays it at a time (features/tablock.js), as with the other trials.
```

## www/js/app/core/ui.js

Above `const meLevel = (sub) => (flag("meGroups") === true ? 3 : 2) + (sub ? 1 : 0);`:

```text
Card headings on Me, one level for every feature's card. Me is a flat list of cards under the page's h1, so a card's
own heading is an h2, drawn at h3 size (class "h3"), and a heading inside a card is an h3. With the meGroups flag
(Me in sections, each with its own h2) a card's heading is an h3 and one inside it an h4. cls adds classes (as
"grow"), attrs other attributes (as 'id="x-h"'). Use these only for markup drawn on Me: a card that is also drawn on
another screen keeps its own heading there.
```

Above `export let toastQ = [], toastT = null, toastMore = 0, toastAt = 0;`:

```text
---------- Feedback: toasts and the first-run celebration ----------
Toasts (docs/accessibility.md): #toast is a polite status region (role=status) that stays in the accessibility tree
between messages (css/a11y.css draws it off screen, empty, while it is hidden), so every message is read out (4.1.3).
It never takes focus. A message stays at least 5 seconds, longer when it is long (toastMs); the countdown waits while
the app is in the background; with No time limit a message stays until you next press a key or tap (2.2.1). It goes
early only when keyboard focus moves under it after a second, once it has been read out (features/a11y.js, 2.4.11).
```

Above `const GAP = 8;`:

```text
Where a toast goes: at the foot of the screen, just above the tab bar and above a bar that sticks to the bottom of
the screen (the Road's Next step, the simulation's actions), so it never covers the page's title, and within the
part of the screen the on-screen keyboard leaves (visualViewport). If that would cover the field or control that has
focus (a name being typed near the foot of the screen), it goes under the top bar instead. Run when a message shows
and again when the screen, its size, its scroll or the focus changes (features/a11y.js).
```

Above `const SKIP_DATA = /^data-(wired)$/;`:

```text
---------- Keeping focus across render() (WCAG 2.4.3, 2.1.1) ----------
render() replaces the top bar, #view and the tab bar, whether the person moved or something else redrew the screen
(a sign-in finishing, an account or council portal answer arriving). That would drop keyboard and screen reader
focus back to the top of the page. focusKey() notes the focused control by its id or data-* attributes, or, if it
has neither, by its place under the nearest element that has; restoreFocus() puts focus back on the same control
in the new screen. If that control is now disabled (an answered question), focus goes to the feedback that follows
it, or else to the next control; if it is gone, or focus was on the screen's heading, to the screen's heading.
Focus anywhere else (a dialog, the page itself) is left alone, and code that moves focus itself (after render, or
in an onAfterRender hook) wins.
```

## www/js/app/core/util.js

Above `export const MIN = 60000;`:

```text
---------- Live trial: the same puppy, on the real clock ----------
The person picks 3 or 7 days. Moments (meals, toilet trips, training, a walk and one night trip) open at real times,
each with a short window to respond. Nothing runs while the app is closed: when it opens, liveAdvance() replays
every hour (with tick()) and every window that closed since the last update, in time order, and stops at the
planned end, so a phone left for weeks catches up in one short loop. Routine and wording are a draft for vet review.
```

## www/js/app/features/a11y.js

At the top of the file:

```text
Accessibility helpers that belong to no single feature (docs/accessibility.md).
- Wording for the accessibility fixes: strings-a11y.json (German and Welsh drafts in content/de and content/cy).
- Focus not obscured (WCAG 2.4.11): the Road's Next step bar and the simulation's action bar stick to the bottom
  of #view. When the keyboard moves focus to something underneath one of them, #view scrolls just enough to show it.
  A toast (core/ui.js) that covers the newly focused control goes early: it has been read out already.
- Toasts sit at the foot of the screen, above the tab bar and the bars stuck to the bottom (core/ui.js placeToast),
  and move under the top bar when they would cover the focused field; placed again whenever the screen, its size,
  its scroll or the focus changes.
- English inside a German or Welsh page (3.1.2): text a translation does not have yet shows in English, and the
  content loader notes it (core/content.js, core/i18n.js ENGLISH_SHOWN). Whatever draws it, markEnglish() marks it
  lang="en" where it appears on the page (wrapped in a span, which goes when that text is replaced), so screen readers
  say it in English and it is hyphenated as English. It watches
  the page for changes (a MutationObserver), and only does anything in a page that is not in English. English-only
  data (Local's official links) is marked where it is drawn (core/i18n.js langEn, inEnglish).
```

## www/js/app/features/cats/species.js

At the top of the file:

```text
Puppy or kitten. Behind the cats flag (off by default), a person chooses a species at the first run and in Me,
and each species keeps its own saved progress, so a person can do both.

How it works, without touching the puppy code paths:
- The species is fixed for a page load (catSpecies), read from the saved progress like the locale is. Switching
  saves, puts the other species' progress in place and reloads, like changing language does.
- Content: with a kitten, each content file X is replaced by content/en/cat-X.json (same shape) before any module
  reads it, so lessons, questions, tests, road, skills, badges and places all adapt. Interface wording is
  overlaid from strings-cats.json ("cats.over.<key>"), and remaining "puppy" wording becomes "kitten".
- Saved progress: the fields everyone shares (name, place, household, settings...) stay as they are; everything
  else belongs to one species and the other species' copy waits in S.spare. Existing saves are a puppy's.
With the flag off nothing here runs, and nothing else changes. This module always loads (it decides catMode, and puts
a puppy's progress back after a kitten's with the flag off); the content swap and the choice of species are in
course.js, which main.js loads with the flag only.
```

## www/js/app/features/circles-state.js

At the top of the file:

```text
What the modules that always load share with the puppy prep circles (features/circles.js, loaded with the meetups
flag only, after the first screen): the flag, the meet-ups state that signing in or out and changing the area reset
(features/account.js, features/local.js), and the slot circles.js fills with its card for Near you. Kept apart so
those modules do not import circles.js, which would fetch it with the flag off.
```

## www/js/app/features/experiments/points.js

At the top of the file:

```text
Every experiment point the app ships (docs/experiments.md, "Adding a point"). One place to read for the review:
these are the only things an experiment can change, and every variant's value is here, in code. A point always
shows its control unless the experiments flag is on, a running experiment in www/flags.json names it, and the
person agreed to usage statistics (features/experiments/index.js).

Imports only core/experiment-points.js, so it always loads (the first run uses it) at no cost, and the admin
console's Experiments section and the Node tests import it too.
```

Above `export const INTRO_POINT = experimentPoint("onboarding.intro", { control: "", b: "intro_b"`:

```text
The first run's first screen: its headline and the line under it. control: the wording as it is
(onboarding.name_your_puppy, onboarding.you_will_look_after_it); b: strings-experiments.json's
experiments.intro_b_title and experiments.intro_b_lede (drafts in en, de and cy). Puppy course only: the kitten and
rescue courses reword "puppy" through their own overlays, which do not cover this wording.
```

## www/js/app/features/lifeevents/load.js

At the top of the file:

```text
Life events in the puppy simulation (lifeEvents flag, on as shipped since December 2026; docs/life-events.md): real-life disruptions a new owner
meets (a morning at work, a family party, a thunderstorm at night, something it should not have eaten, a weekend away),
built as life scenarios on the simulation's own cards, director and scoring.

main.js loads this small module only with the flag on (later(...)). It does nothing unless the simulation will be used
(simui/load.js SIM_WANTED: sim2 on, a puppy, not the rescue course). Then it asks for its wording file and registers a
scenario pack (simui/load.js SIM_PACKS), which the simulation applies as it loads: the pack's data and the screens'
part (pack.js, ui.js) are fetched only then, after the first screen, with the simulation. With the flag off none of
this is fetched, the simulation's data is the bundled one and every seed plays exactly as before.
```

## www/js/app/features/local.js

Above `export let LOCAL, PARTNERS = [], localFrom = "road";`:

```text
Near you: official registers and directories for where you live (www/data/local-links.json), "How to choose" cards
built from the lessons, puppy prep circles (meet-ups, only when accounts are on) and partners (www/data/partners.json,
hidden while empty). The area someone types stays on this phone. It only leaves it as a search term in a link they tap,
and only for sites where data/local-links.json names a confirmed search parameter.
```

## www/js/app/features/onboarding2/home.js

At the top of the file:

```text
After the first run, second version (onboarding2 flag, on as shipped since December 2026; docs/onboarding2.md). Loaded with index.js,
only with the flag on; with it off nothing here is fetched and the Road and the tabs are exactly as before.

- The Road's "Your next step" card, under the title: the next step itself, the stop it belongs to, a time estimate
  where there is one ("About 2 min", ESTIMATES below), how much is left on the stop, and Start. For someone coming
  back after a while (RETURN_AFTER) it opens with "Welcome back. Pick up where you left off" and Carry on. With an
  answer from the first run: "Picked for you" (the lesson or exercise that matches what they are most unsure
  about, WORRY_ITEMS) and, for a household, a pointer to the household card in Me. Once, after the first run: a
  one-line tip about the tabs. The stops stay in their order: suggestions never lock or unlock anything.
- A celebration when a stop is finished: on the next visit to the Road, a card with the puppy happy, a burst of
  paws (not with reduced motion), the stop's sound and a buzz only when the person has them on, and "Next up".
- A reminder offer, only after something of value (a lesson or a stop finished), only in the iOS and Android apps
  with the notifications flag (nativePush) on, through its one permission flow (features/notify, read through
  window.TR so this module never loads it): one reminder tomorrow at about the same time, then nothing. Never
  offered again after an answer.
- First-visit cards on Puppy, Learn and Me for someone new to that tab, each with one action and "Got it"; a small
  dot on tabs not visited yet. Me gets a "Getting started" card (change the answers, show the tips again).
- Small motion: a short fade when the screen changes, a press on buttons and the loading state as a skeleton;
  none of it with reduced motion (css/onboarding2.css).
```

## www/js/app/features/onboarding2/index.js

At the top of the file:

```text
The first run, second version (onboarding2 flag, on as shipped since December 2026; docs/onboarding2.md). main.js loads this with
later(...) before the first screen, only with the flag on, so with it off nothing here is fetched and the first run
is exactly as before (features/onboarding.js).

With the flag on, the first run is three short steps with a visible "Step n of 3 · under a minute":
  1. Meet ("hello"): the puppy (kitten, adult dog) is on screen at once and reacts to a tap or a stroke (a happy pose,
     a wag, hearts; its sound and a buzz only when the person has them on). The name (suggested) and the look are
     on the same screen, already filled in, so "Next" is the only decision needed.
  2. About you ("you"): who is getting ready (me / my household) and what they are most unsure about. Both
     optional; they only change what the Road suggests first (home.js), and can be changed in Me.
  3. First job: the first toilet trip, features/onboarding.js's own room and "Nice." card, unchanged.
Every step can be skipped ("Skip the intro"). The person's progress keeps the answers in S.ob2 (codes only).
The steps are measured with the existing events (features/analytics/catalogue.js), so no new event is needed:
onboarding_start, onboarding_first_action and onboarding_done as before, and lifecycle_message with step
"ob2_hello" / "ob2_you" / "ob2_room" and action "shown", "pet", "next" or "skip" (codes only, never the name).
```

## www/js/app/features/privacy.js

At the top of the file:

```text
Privacy (docs/security-review.md, "Privacy hardening"; supabase/README.md section 15).

- Download my data: in the account card when signed in. One JSON file with everything the database holds about the
  person (export_my_data, supabase/migrations/0021_privacy.sql) and what this device keeps (the trialrun.* keys,
  except the sign-in session). Made on the device; nothing is uploaded.
- Error reports (www/js/telemetry.js) are rebuilt from an allow-list before they are sent. This adds the names and
  other words people type that the app keeps (their name, household, puppy, area, account email and household
  member names), so they are blanked wherever they turn up in an error message, even outside a form field.
```

## www/js/app/features/robust.js

At the top of the file:

```text
Bad conditions on the phone (docs/robustness.md, tests/robust.js), so progress is never lost or silently reset:
- Storage trouble (core/state.js STORE): when saving is refused (private browsing, storage switched off or full),
  a notice says progress cannot be kept on this device, with a short toast the first time; when the progress saved
  here could not be read at start-up, a notice says the course started again and that a copy was kept. The notice
  sits between the top bar and the screen, outside #view so a render never wipes it, as a labelled region with an
  OK button; it goes once saving works again, or for this visit once OK is pressed.
- Two tabs or windows at once: both save to the same place, so the one with older progress in memory would undo
  the other's on its next save. When another tab saves, this one takes that progress over at once (without saving
  it again), keeping its own screen and the place in the lesson on it, and says so once a visit (at once, or the
  next time the tab is looked at). The stores features keep under their own keys (the companion, the pilot's
  outbox, settings...) do the same through core/tabs.js, each merging or taking over the other tab's copy; the
  screen is then drawn again here, in the same way.
- A trial game in two tabs (the simulation, the hour-by-hour trials, the kitten trial): features/tablock.js lets
  one tab play it at a time.
```

## www/js/app/features/screens.js

At the top of the file:

```text
What the always-loaded modules need from the course's screens, which load after the Road (main.js, the later(...)
lines marked { screen: true }; docs/ARCHITECTURE.md, "Screens after the Road"): the Road, the top bar, badges and
the breed matcher read these, so they live here and the screens' modules import them from here (and export them
again under their old names, for the flag-gated modules and window.TR). Pure reads of the saved progress only.
```

## www/js/app/features/simui/load.js

At the top of the file:

```text
The realistic simulation (sim2 flag) is loaded only when it will be used: the flag on, and a puppy rather than the
kitten course. Otherwise none of features/sim or features/simui is fetched or run, and the trial is the
hour-by-hour one in features/trial, exactly as before.

It loads after the first screen, so the Road does not wait for it (about 190 KB on the wire): as soon as the browser
is idle after the first render, or at once when a screen needs it (SIM_VIEWS: the Puppy tab, with the trial, its
debrief and result and the practice room; the certificate of a simulation trial; and the replay, replay/index.js). Until it is there those
screens show a short loading state (simLoadingHtml), and they are drawn again once it is. What the first screen does
need loads before it, with the content: the wording (strings-sim.json), and the skills evidence and badges
(skills.js, with sim/evidence-ids.js), so skill levels, badges and the skills board are the same as before.

Its modules still run after the flag-gated modules that are switched on (core/lazy.js, laterLoaded: those that load
after the first screen too; its files are fetched alongside theirs). Their boot hooks
run as soon as they have loaded (core/registry.js, runHooksSince), and then the screen catches up: drawn again if it
is one of SIM_VIEWS, otherwise their after-render hooks run once on it as it is (the play settings on Me, the live
trial's reminders), so nothing the person is typing is lost. Every module of the simulation is hinted at once
(SIM_FILES), so its import tree costs one round trip, not four.
If the modules cannot be loaded (offline before they were cached), the app carries on with the old trial.
```

Above `const UNDER_WAY = ["play", "debrief", "planner", "skip"];`:

```text
A simulation trial saved part-way while the simulation is switched off (sim2: false) or could not be loaded: it stays
in S.sim untouched, and carries on where it was when the simulation is back. Meanwhile the Road and the Trial tab say
so and offer the quick (hour-by-hour) trial, instead of a "Carry on" that leads to nothing. While it is still loading
it is not on hold: the Trial tab shows the loading state, and "Carry on" waits for it there.
```

## www/js/app/features/simui/skills.js

At the top of the file:

```text
The simulation's results on the skills board and the badge shelf (spec 9.2; sim2 flag). features/sim/evidence.js
works out what a finished trial earned; finishSimTrial (store.js) keeps each piece in S.best.simEv once earned.
Here each piece becomes skills evidence, standing in for the old trial's "finished a trial with..." items, and two
badges. The old trial fields the certificate reads (S.trial, S.best) are still filled by finishSimTrial. Levels
already reached stay (features/skills.js).
Loaded before the first screen, ahead of the rest of the simulation (load.js simBoot), so the skills board, skill
levels and badges are complete from the start: it needs only the evidence ids (sim/evidence-ids.js), not the engine.
```

## www/js/app/features/test/marking.js

At the top of the file:

```text
Server-side marking of the theory questions (serverMarking flag; supabase/migrations/0017_server_marking.sql).
With the flag off, or without accounts (config.js), nothing here runs and the test works exactly as before.
With it on and signed in, the server draws the 20 questions and marks the answers, and only a pass it marked can get
a checkable certificate. Offline or signed out, people can still take the questions as practice, marked on this
phone; the certificate then says it needs to be confirmed online.
Saved in S.test.mc: mk ("server" once the server has marked it, "practice" when this phone did), srvPass (the server
has marked a pass before), att (the server's attempt id while one is running), exp (when it closes), pend
({ att, exp, answers } when the answers could not be sent), and status "marking" while the answers are with the server.
This module always loads (the Test screen, the certificate and account.js use it): what it draws, empty with the flag
off. Starting, sending and marking online are in marking-online.js, which main.js loads with the flag only.
```

## www/js/app/features/test/theory.js

Above `export const LEAVE = { asking: false, left: false };`:

```text
---------- Leaving the test part-way (docs/ux-ideas.md idea 5) ----------
keepBefore(mc), called as an attempt starts, notes the theory part as it was (an earlier result, or not taken). "Leave
the test", after a confirmation, puts that back: the attempt is not marked (no score, no points, nothing noted for
review), exactly as if it had not been started. Scoring is unchanged. LEAVE is what the screen shows meanwhile (not
kept): the confirmation, and after leaving a line saying nothing was marked.
```

## www/js/app/hints.js

At the top of the file:

```text
Fetch hints for the flag-gated modules (docs/ARCHITECTURE.md, "Lazy loading"). index.html runs this small module
just before main.js. It runs as soon as the page is parsed, while main.js's own imports are still on their way, so
the flag-gated modules needed for the first screen are fetched alongside them instead of after them: each module in
main.js whose when() is a flag alone (on("x"); or that flag on a dog page load), that flag on and the module not
marked { after: true } (with a media query, only when the window matches it), with its
imports, the content and wording files it asks for (core/lazy-files.js) and its stylesheet (core/lazy.js loadCss,
which loadLater() then waits for). Hints only: what runs, and when, is still decided by main.js and core/lazy.js, which read the same flags. It
imports only modules main.js loads too.
```

## www/js/app/main.js

At the top of the file:

```text
Entry point: loads every module, wires the shared event listeners and starts the app.
A new feature is one more import line below (in its own slot, so parallel branches do not touch the same
lines). Everything else it needs, it registers itself: see core/registry.js and docs/ARCHITECTURE.md.
A feature behind a flag that is off by default is a later(...) line instead, so it is only fetched when switched on
(core/lazy.js, and "Lazy loading" in docs/ARCHITECTURE.md). One that draws nothing on the Road or in the first run,
and does not need to hear the start-up, ends with { after: true }: it loads after the first screen.  Its stylesheet, if any:
{ css: "name" } on one of its lines (core/lazy.js loadCss).
```

Above `const course = () => true;`:

```text
---------- The course's screens ----------
The Puppy tab and the hour-by-hour trial, the Learn tab's lessons and games, the Test, the certificate, Me, the
household and the hand-over (docs/ARCHITECTURE.md, "Screens after the Road"). Neither the Road nor the first run draws
them, so they load once the Road is on screen (core/lazy.js): until then their screens show the loading state
(core/router.js) and a tap on one of their buttons waits for them (core/events.js). They load before the first screen
instead when this page load needs them there (screensNow(), below), or when a flag-gated module wanted before it
imports one of them (core/lazy-files.js). What the Road and the rest read from them is in features/screens.js.
In the order they ran in when main.js imported them, and before every other later(...) line.
```

Above `later(on("wideLayouts"), "devices", () => import("./features/devices/index.js"), { css: "d`:

```text
every screen size (wideLayouts flag; features/devices, docs/devices.md): tablet and desktop layouts, landscape phones,
hover and focus, the game's keyboard shortcuts. Before the first screen on a wide or landscape window (it lays out the
Road); a phone in portrait fetches none of it before the Road, only the watcher after it, which brings it in once the
window turns wide or landscape (a rotation, a fold opened).
```

Above `function boot() {`:

```text
Start-up: content first (core/content.js), then state, events and every feature's boot hook, then the first
render. window.TR.interactive turns true once the app is on screen and answers taps (tests/perf.js times it);
window.TR.ready once everything this page load wants has loaded too, the simulation included, which comes after
the first screen (features/simui/load.js). The browser tests wait for TR.ready.
```

Above `function afterFirstScreen() {`:

```text
After the first screen: the flag-gated modules marked { after: true } (core/lazy.js) run, in order; then the content
and wording they asked for load, and their boot hooks run (core/registry.js runHooksSince), as the simulation's do.
Then the screen catches up: one that waited for them (core/router.js, the loading state) is drawn again, with focus
moved to its heading if it was on that screen; the Road or the first run is not redrawn under the person,
only their after-render hooks run once on it. If some cannot be loaded, the app carries on without them.
```

Above `const linkFirst = () => { const v = location.hash.slice(1); return /^[a-z][\w-]*=/.test(v)`:

```text
The flag-gated modules that are switched on and needed for the first screen run first (core/lazy.js): they ask for
content and wording as they load (fetched with them, core/lazy-files.js; those the modules loaded up front asked
for meanwhile). Then the
content, and the simulation's skills evidence (which waits for them too);
the rest of the simulation, and the flag-gated modules marked { after: true }, load after the first screen. Opening
on a link (#name=value) or on a screen none of the modules so far has, they all run first: the link or screen may be
one of theirs.
```

Above `const SCREENS = ["trial", "learn", "test", "pass", "me", "local", "rweek"];`:

```text
screenFirst (docs/screenfirst.md): a page load opening on one of these screens, by its address or (no address) the one
it last showed, loads the course's screens and what that one needs (later(..., { views })) before it, the rest after
it (core/lazy.js loadLater's screen). Once the rest is in, the screen drawn before it is drawn again with them
(catchUp: where it was scrolled to, focus kept by render()). With the flag off none of this runs: such a page load
loads every module first (linkFirst), or the screens first and then the loading state (screensNow), as before.
```

## www/js/ask.js

At the top of the file:

```text
"Ask about your puppy": the question box that talks to the Cloudflare Worker in worker/ask.
Plain script, no build step. Exposes window.TRAsk.

  TRAsk.mount(containerEl, { nation: "sco" })  -> true when mounted, false when switched off
  TRAsk.setHooks({ gate, answerFooter })       -> optional, set by the app (features/store/ai.js, aiConsent flag)
    gate()                  a DOM node to show instead of the question box (the consent screen), or null
    answerFooter(turn, nation)  a DOM node to add under an answer ("Report this answer"), or null
  TRAsk.refresh()                               -> redraws the box where it is mounted

It is switched off (renders nothing, returns false) while TR_CONFIG.askUrl is empty, so the app works
exactly as before until the Worker is deployed.

The app redraws whole screens, so the conversation lives here at module level, not in the DOM: calling
mount() again after a redraw shows the same questions and answers, the half-typed question, and any answer
still on its way. The last four questions and answers are kept in memory only: nothing is saved to the
device, and everything is gone when the page is closed.
```

Above `var BY_CODE = {`:

```text
The Worker's errors (worker/ask/src/index.ts and validate.ts) come with English wording. The app shows its own
wording instead, chosen first by the Worker's stable error code (its "code" field, worker/ask ERROR_CODES), with
the values that wording needs (max, limit) from the answer. A Worker deployed before the codes (or one that
answers without a code) is matched as before: by the HTTP status, the resting flag, and for a status that covers
several cases the Worker's (fixed) English. The English here matches the Worker's, so English is unchanged; German
and Welsh get their translations (content/<locale>/strings.json, ask.err_*). An error neither knows falls back to
the plain wording for its status, never to the Worker's English in another language.
```

## www/js/cloud.js

At the top of the file:

```text
Pawprentice accounts and sync (Supabase): optional accounts (email magic link), progress saved online, shared
households, certificates anyone can check. OFF until www/config.js has supabaseUrl and supabaseAnonKey: then every
function does nothing and the app works offline as before.

Load order: config.js, js/cloud.js, the app; init() fetches vendor/supabase.js unless the page has it (index.html
does not, so the first screen does not wait). All on window.TRCloud; every function returns a Promise that never
rejects: { ok: true, ...data } or { ok: false, error: { code: "offline", message: "A sentence to show people." } }.
user() and onChange() are ordinary (not async) and never throw.

Privacy: nothing is written to the console; errors carry a code and a friendly sentence, never an email address,
name or the server's raw message. Progress is sent without hand-over links (fields called "away", "#take=" text),
which hold a copy of the trial meant for one other phone. Meet-ups (0002_community.sql) show attendees by first
name only, to people in the same meet-up. Database: supabase/migrations/. Set-up: supabase/README.md.
```

Above `// Must match partner_share_version() in 0004_partners.sql. Bump both when the sharing wor`:

```text
---------- Partner portal (supabase/migrations/0004_partners.sql) ----------
Rescues, breeders, breed clubs and councils invite people about to adopt or buy. Staff functions are used by
www/partners/; the person's functions by www/js/app/features/partners/. A partner sees a person's progress
only while that person shares it, and only: road stops done, test parts passed, certificate code.
```

Above `var LIVE_CODES = ["trial_running", "trial_ended", "trial_not_found", "not_household_member`:

```text
---------- Live households (supabase/migrations/0011_live_households.sql, liveHouseholds flag) ----------
One shared live trial per household. Every change goes through live_act(), which applies it once and logs it;
devices hear about new log rows through Supabase Realtime (postgres changes on live_actions) and see who is online
through presence on the private channel "live:<household id>". Errors keep their own codes (LIVE_CODES), which the
app words itself (strings-live.json, live.error.*). Members appear by first name only.
```

Above `var COMPANION_CODES = ["not_household_member", "too_many_pets", "too_many_entries"];`:

```text
---------- "Puppy's here" companion (0023_companion.sql; companion flag, docs/companion.md) ----------
The records of the first weeks after the animal comes home. The app keeps them on the device and, signed in, a copy
here: companionSavePet (add or update a record; only the owner shares it with the household), companionPush
(entries changed on this device), companionPull (records and entries changed since a time) and companionDeletePet.
Errors keep their own codes (COMPANION_CODES), which the app words itself (strings-companion.json, companion.error.*).
```

## www/js/telemetry.js

At the top of the file:

```text
Usage analytics (PostHog, EU hosting, and the optional first-party store) and error reports (Sentry).
Each stays off until it is set up (config.js keys, or flags.analytics for the first-party store), so the prototype
sends nothing anywhere. Event list and privacy rules: docs/analytics.md.

Consent (PECR and GDPR): nothing about how someone uses the app is sent until they agree. The choice is asked on
the Road and can be changed in Me (features/analytics); it is kept on this device (trialrun.analytics.v1, with the
version of the wording and the time). Until they answer, events wait (at most 50, for at most an hour) in memory
and in this tab's session storage (trialrun.analytics.held.v1), so a page reload such as the course choice's does
not lose them, and are sent only if they agree; "No thanks", closing the tab or an hour without an answer throws
them away. They are never sent without consent. After "No thanks" nothing is kept or sent.
- Only events in the catalogue (features/analytics/catalogue.js) leave the device, with only their listed
  properties. Until the app has loaded the catalogue, a strict fallback lets through numbers, true/false and short
  codes with no spaces.
- The only identifier is a random install id, made when someone agrees and deleted when they withdraw. It is never
  linked to an account.
- PostHog loads only after consent, keeps its id in memory (no cookies), and has the page address, referrer and
  other automatic properties removed before anything is sent (links can carry invite codes). Session recording
  and autocapture are off. Turn on "Discard client IP data" in the PostHog project settings as well.
- Sentry (errors only) is not covered by the usage consent; see docs/analytics.md. Each report is rebuilt from an
  allow-list and scrubbed before it is sent (below, "Error reports"): no IP address, no address query or #fragment,
  no email, code, name or anything typed.
```

Above `var REDACTED = "[redacted]";`:

```text
---------- Error reports (Sentry): nothing personal leaves the device ----------
An allow-list, not a deny-list: a report is rebuilt from the few parts listed here (the error's type, message and
stack, the page without its query or #fragment, the browser and a short trail of navigation, taps and requests),
and everything else the SDK adds (user, IP, tags, extra data, headers, cookies, console messages, form values) is
dropped. The text that is kept is scrubbed too:
- addresses lose their query and fragment: hand-over links (#take=), invite, partner, pilot and backer codes,
  sign-in links (?code=, token_hash, access_token) become "#take=[redacted]" and so on;
- email addresses, long tokens, codes such as ABCD2345XY, values after "name=" and long numbers are replaced;
- anything typed in a field on the page, and the names the app knows (yours, your household's, your puppy's,
  your area, your account's email; set by features/privacy.js), is replaced wherever it appears.
Sentry SDK 11 no longer reads sendDefaultPii: its dataCollection option says what is collected, and is set to
nothing below (and infer_ip "never" is forced on each report). tests/privacy.js checks the reports really sent.
```

Above `(function () {`:

```text
Start-up watchdog (docs/robustness.md): if the app never starts because a file of it did not arrive (a first visit
on a bad connection, before the service worker has kept a copy), say so with Try again instead of leaving
"Loading…" on the screen for ever. Here, in a classic script, because a module that cannot be fetched stops
main.js and everything it imports. Fixed English, as main.js loadFailed: the wording files may be what is missing.
It only replaces the start-up "Loading…" (#view .loading), never a screen the app has drawn.
```
