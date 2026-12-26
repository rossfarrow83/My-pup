# The demo

A self-contained demo of Pawprentice with **every feature switched on**, sample data and **no real services**, for the
owner to show investors, partners and reviewers. It is built from `www/` without changing it; the app people use is
unaffected.

Every page carries a dark banner at the top:

> Demo with sample data. Draft content, not yet reviewed by a vet. Nothing you enter is sent anywhere.

(in German and Welsh too, as drafts: see [Wording](#wording)).

## What it is

`npm run demo` writes `dist/demo/` (gitignored): a copy of `www/` in which

- **every feature flag is on.** The list comes from `DEFAULTS` in `www/js/app/core/flags.js`, read from the file as
  `tests/all-flags.js` does (`tests/lib/standins.js` `everyFlagOn()`), so a flag added later is in the demo without
  changing anything. German and Welsh are switched on.
- **every outside service is a stand-in, answered in the page.** The database (Supabase), the Workers (payments,
  email, insurer, AI helper, push, reports) and the accounts client answer from `tests/lib/standin-answers.js`, the
  same file `tests/all-flags.js` uses, copied into the demo as it is (`demo-kit/standins.js`). `scripts/demo/net.js`
  replaces `fetch` and `sendBeacon` for any other origin, so the answer never leaves the browser; `js/cloud.js` is the
  stand-in accounts client (`cloudStub()`), signed in as a sample person who is also an admin and runs three sample
  organisations (a rescue, a council, examiners). `scripts/demo/sample-data.js` lays a little more over those answers
  so the tour has something to show: a household of three, three meet-ups, an answered expert question, a partner's
  cohort, two directory listings, admin insights, the payments Worker confirming the sample pass, server marking
  using the app's own question bank, and the closed pilot (see [The pilot's sample data](#the-pilots-sample-data)). Every name, place, organisation and figure is made up and labelled "sample".
  The household's live connection (`TRDemoCloud` in `scripts/demo/net.js`, applied to the stand-in client by
  `js/cloud.js`) says it is up at once, with two of the three online: the stand-in client copies its answers as data,
  so it cannot call the app back, and without this the app gave up after its 10-second connect timeout and the panel
  said "Live sharing is not available right now" again and again. Sharing a live trial with the household works too:
  `TRDemoSample.LIVE` in `sample-data.js` is a one-phone version of the server's live rules (start, load, actions
  and their replay from the offline queue, catch-up, snapshot; the shapes of `tests/live-households.js`'s fake server), kept under the demo's storage prefix
  (so "Reset demo" clears it), and `TRDemoCloud` hands each new log row to the open connection, as Realtime would, so
  the diary and the rota follow at once. The other two sample people never act.
- **the new art, sounds and lesson clips are in it** as in the app: the redrawn puppy, kitten and game room (`art2`),
  the 40 sound files (`www/sounds/`) and the 24 draft lesson clips (`www/video/lessons/`, 12 puppy, 12 kitten, English)
  are copied with the rest of `www/`; same-origin files, so the policy below needs nothing more. `serve.mjs` answers
  byte ranges, which Safari needs to play the clips.
- **the adult rescue dog and the topic guide pages are in it.** Every flag is on, so the rescue course (off in the app
  as shipped) runs with its own adult dog (`art2/adult*.js`, [adult-dog-art.md](adult-dog-art.md)), grey muzzle
  included; the demo turns the rescue course on in its own build only (`config.js` of the copy), never in `www/`. The
  topic guide pages and their index (`www/guides/`, [seo.md](seo.md)) are copied as they are, with the banner, and stay
  `noindex` like every page of the demo; the tour links to one guide and to the index.
- **nothing leaves the browser.** Every page has a strict Content-Security-Policy: `default-src 'self'`,
  `connect-src 'self'`, no outside address anywhere (the fonts' online fallback copies are dropped). Anything the
  stand-ins miss is blocked and shows as an error, which `tests/demo.js` fails on.
- **no real keys, no personal data.** Analytics, error reporting, Turnstile, RevenueCat and the remote switches are
  off; the build fails if anything in the copy looks like a secret key. Email and name fields are filled with
  `sam@example.test` and `Sam`; submitting sends nothing anywhere (the stand-ins answer in the page). Paying is not
  possible: checkout answers that it cannot start, and the tour gives the sample learner a pass instead.
- **not for search engines, not mixed with the real app.** Every page is `noindex`, `robots.txt` disallows
  everything, and the demo keeps all it stores under its own `trialrun-demo:` prefix, so on a site that also serves
  the real app it never reads, overwrites or resets real progress. Its service worker caches nothing.
- **the partner portal and the admin console** are in it too (`partners/`, `admin/`), signed in as the demo admin.

### The pilot's sample data

Every flag is on, so the admin console has a Pilot tab and the app the pilot and its surveys. Without data the tab
showed zeros and the survey was never offered, so `scripts/demo/sample-data.js` adds, in the shapes of
`tests/pilot-trends.js` and `tests/pilot-surveys.js`:

- **two made-up pilot groups**, "Sampleton rescue group (sample)" (13 joined) and "Example vets group (sample)" (7):
  `admin_pilot_report` (counts, last stops, the last 8 weeks, survey counts per group), `admin_pilot_snapshots` (five
  saved ISO weeks before this one, Monday to Sunday UTC, the second group starting a week later, and the counts now;
  the all-groups rows carry the return after the first day), `admin_pilot_surveys` (choices only, numbered people:
  17 entry and 5 exit surveys) and one quote, labelled as a sample.
- **the sample learner in a group**: the stand-in accounts client's `pilotMe` answers "Sampleton rescue group
  (sample)", joined two days ago, so the entry survey is offered on the Road and the pilot surveys card is in Me.
  Answers given in the demo stay in the demo's storage ("Reset demo" clears them).

Weeks are counted back from the day the demo is opened, so the dates always look current. Every figure is invented
for the demo; none is a result of the pilot.

## Build it, zip it

```sh
npm run demo        # dist/demo/
npm run demo:zip    # dist/demo/ and dist/pawprentice-demo.zip (about 35 MB, most of it the 24 draft lesson clips)
```

Both need only Node (no packages). The zip (named after the product in `www/brand.json`, so a rebrand renames it) holds `pawprentice-demo/README.txt`, `serve.mjs` (a static server using only
Node, for this computer only) and `site/` (the demo). To open it anywhere:

```sh
unzip pawprentice-demo.zip && cd pawprentice-demo && node serve.mjs     # then open http://localhost:8080/
```

To try it from the repository: `npm run demo`, then `npx serve dist/demo` (or copy `scripts/demo/serve.mjs` next to a
`site` link to `dist/demo`). Opening `index.html` from the folder does not work: browsers do not run modules from files.

## Present it

"Demo tour" in the banner opens the presenter panel. Each stop sets up the sample learner (the App Review demo
account's progress, `scripts/store/screenshots.json` `demoState`, with a learner pass) through the app's own helpers
(`window.TR`: `DEF`, `merge`, `setS`, `save`, `go`, `addWebPass`, the simulation's engine), the way the tests do:

| Stop | What it shows |
|---|---|
| First run | Everything cleared, the course choice and the first run |
| The realistic puppy game, mid-day | The redrawn puppy and game room (`art2`, [art2.md](art2.md)): key day 1 of the realistic simulation, played on to just after noon (cards on the way answered with their first choice, as `tests/lib/sim.js` does) |
| A lesson card | Lesson 1 open in Learn (its first card has the draft clip's poster and badge) |
| Watch a lesson clip (draft) | Lesson 1's draft narrated clip playing on its first card, with its captions and the "Draft – not yet reviewed" badge (`lessonClips`, [lesson-clips.md](lesson-clips.md)). English only: German and Welsh have no clips, so there the lesson opens without one |
| The theory test | The theory part under way, drawn and marked by the stand-in "server" |
| The certificate | The three test parts and the trial passed: the certificate and its cards |
| Me, in sections | Me with its contents list and five sections, the first open (`meGroups`, [me-groups.md](me-groups.md)); the sample learner's pilot group ("Sampleton rescue group (sample)") is in the pilot card in Community |
| The pilot's entry survey | The entry survey's first question ([pilot-surveys.md](pilot-surveys.md)), opened with Start on its offer on the Road; once the tour has finished the course (the certificate stop) the Road offers the exit survey instead, so the stop opens the entry survey from Me's Pilot surveys card |
| Shared households | The trial's set-up in live mode with the household panel (Sam, Alex and Jo, two online) |
| The companion | "My puppy has arrived" |
| Meet-ups | Local help for "Sampleton", scrolled to three sample meet-ups |
| Expert Q&A | The board with an answered sample question |
| A partner's cohort | The partner portal, Example Rescue, Cohort tab |
| A council's dashboard | The partner portal, Example Borough Council, Area dashboard |
| Admin insights | The admin console's Insights tab with sample figures |
| Pilot trends, week by week | The admin console's Pilot tab for the two sample pilot groups (their counts, last stops, weeks and survey counts), scrolled to Trends: five saved weeks and "Now" for each group and for all groups, with the charts and the return after the first day ([pilot-trends.md](pilot-trends.md)) |
| Data retention | The admin console's Retention tab: the scheduled deletion, off, with the stand-in's dry run ([retention.md](retention.md)) |
| The adult rescue dog (draft art) | The rescue course (switched to with the app's own `swapTrack`; the puppy progress waits in `S.spare` and comes back at the next puppy stop), the dog tab: the sample adult dog "Rex", alive in its room, drawn in the puppy's style ([adult-dog-art.md](adult-dog-art.md)) |
| An older dog: the grey muzzle (draft art) | Me in the rescue course: "Grey muzzle (an older dog)" pressed with its own button, the coat patterns above it drawn as the older dog |
| Game open in another tab (simulated) | The puppy game under way, and the message another tab would cause: "The game is open in another tab", with Play here instead ([robustness.md](robustness.md)). The demo writes the lock another tab would hold (`trialrun.simtab.v1`, a made-up tab id) and keeps it fresh until Play here instead is pressed or another stop is chosen |
| Large text, 24 px (simulated) | The puppy game as with the browser's text size at 24 px: the action bar folded into one row and More. Emulated in the page (a page cannot change the browser's setting): the root's font size at 150% (the app sizes text in rem, so this is what a 24 px default does) and the bar's one em-sized media query read as 1050 px (`demo.js` wraps `matchMedia`, `demo.css` repeats the rule). Any other stop puts it back |
| A busy service, said plainly (simulated) | Learn's AI helper: a sample question (the consent screen agreed with its own button first) answered by the stand-in as the helper's Worker answers when it is busy (503, code `busy`), so the box shows the app's own wording, in the app's language ("Lots of people are asking right now. Please try again in a minute."). Asked again, the demo's helper answers "not set up yet" (code `not_set_up`), which is true of the demo |
| A topic guide page (draft) | `guides/how-to-toilet-train-a-puppy.html` (in German and Welsh, `guides/de/…`, `guides/cy/…`): lesson cards word for word with their draft notices and, in English, lesson 5's draft clip |
| The guides index (draft) | `guides/`: the topic guides, "Coming soon" and the breed and place checklists |

The stops added on 25 December are at the end of the app's list and in a new **Guide pages** group. The three
marked "simulated" pretend something the presenter cannot do on one screen (a second tab, a browser setting, a busy
service); their labels say so, in the three languages.

**Sound.** A stop that sets up the sample learner also switches the app's sound on, with sound captions
(`trialrun.sound.v1`, [sound.md](sound.md)), so the new puppy, room and interface sounds play after the presenter's
first tap and can be read in a room with the sound off. The app's own default (off, with the first run's "Turn on
sounds?") is unchanged, and the "First run" stop still starts from it. Me, Settings, "Sound and vibration" turns it off.

The panel also has the **language switch** (English, German, Welsh: the app reloads in that language; the partner
portal and admin console are English only, their banner follows the switch) and **Reset demo**, which clears
everything the demo saved in this browser and goes back to the first run, keeping the language. While the panel is open the page behind it is
inert (it lies over most of a phone screen); Escape, Close or a click outside closes it. Everything else is the app as it is: any screen can be reached by hand.

Tips: present from a private window, at 390 px (a phone in the browser's device mode) or full width; press Reset demo
before each session.

## The walkthrough video

`npm run demo:video` records a short walkthrough of the demo (about 85 seconds) for sending to investors and for a
crowdfunding page. It runs on your own computer (it takes about two minutes) and is **not** in CI.

```sh
npm run demo:video                     # English
npm run demo:video -- --lang de        # German (or cy, Welsh): drafts, see below
npm run demo:video -- --no-build       # use the dist/demo/ already built
npm run demo:video -- --out ~/Desktop/video --keep-raw   # elsewhere; keep the raw recording too
```

It needs Playwright with Chromium (as the browser tests; it finds the global install on its own) and `ffmpeg` with
`ffprobe`. It writes to `dist/demo-video/` (gitignored, like all of `dist/`):

| File | What |
|---|---|
| `pawprentice-demo-en.mp4` | the video: H.264, yuv420p, faststart, no sound, 500 x 1080 (a phone screen, 1080 pixels tall) |
| `pawprentice-demo-en-square.mp4` | the same, 1080 x 1080: the phone screen whole, centred on a dark background |
| `pawprentice-demo-en-poster.jpg` | a still of the title card, for a player's poster image |
| `pawprentice-demo-en-first-10s.gif` | the first 10 seconds as a GIF (under 8 MB), for places that take no video |

How it is made (`scripts/demo-video.mjs`): it builds the demo, serves `dist/demo/` on `localhost`, and walks 13 of the
tour's stops (the presenter panel's own `TRDemo.go`; Me in sections, the pilot survey, Pilot trends and Retention, and
the seven stops of 25 December, came later and are not in it: `NOT_IN_VIDEO` in `tests/demo-video.test.mjs`) with Playwright in a 390 x 844 window at device scale 2, recorded
with Playwright's `recordVideo` at 780 x 1688. Each stop stays on screen 4 to 7 seconds, with real taps: in the puppy
game the puppy is taken outside when it shows it needs the toilet, then a decision card is answered; the next lesson
card; a theory answer; gentle scrolls elsewhere.
The recording is then cut to the stops (no loading in between) and converted with ffmpeg. Every request is recorded and
anything not to `localhost` is blocked: if one is tried, the script stops and writes nothing.

The captions and the two cards are drawn into the page by an overlay the script injects while recording; the demo build
is unchanged. The first card says "Pawprentice: a learner's course for future dog and cat owners" and "Demo with sample
data. Draft content, not yet reviewed by a vet."; the last card the same notice and "Prototype, December 2026". The
demo banner stays at the top of every stop. The caption wording is in `scripts/demo/video-captions.json` (English,
with German and Welsh **drafts** for a native speaker): one short line per stop, saying only what is on screen, with
no figures beyond the ones shown (20 questions, 16 weeks, the date). The numbers on screen are the demo's sample data.

What each part shows (English captions):

| Seconds | Shows | Caption |
|---|---|---|
| 4.5 | title card | Pawprentice: a learner's course for future dog and cat owners |
| 4.5 | the course choice (first run) | Pick a course: a puppy, an adult rescue dog or a kitten. |
| 7.5 | the realistic puppy game, mid-day: the puppy shows it needs the toilet, is taken outside, "Yes!" | The puppy game: read the puppy's signals and act. |
| 6.5 | a decision card (the first vet visit, on the sample day) answered, with the reason | Decision cards: choose what to do, then see why. |
| 6 | lesson 1, card 1, then card 2 | Lessons come as short cards, one idea at a time. |
| 5.5 | lesson 1's draft clip playing on its first card, with its captions and draft badge (German and Welsh: no clip) | Some lessons open with a short narrated clip (draft). |
| 5.5 | the theory test, a question answered | The theory test: 20 questions, marked at the end. |
| 5.5 | the certificate (prepared buyer record) | Pass the tests and the trial for a buyer record. |
| 5 | the trial set-up's household panel | Share the trial: everyone sees the same puppy. |
| 5 | the companion ("My puppy has arrived"), scrolling to its set-up form | Once the puppy is home: a plan up to 16 weeks old. |
| 5.5 | sample meet-ups near Sampleton | Local meet-ups to join (sample listings). |
| 5 | expert Q&A with sample questions | Ask an expert: questions and answers (samples). |
| 5.5 | partner portal, Example Rescue, cohort | For rescues: how their adopters are getting on. |
| 5 | partner portal, Example Borough Council, area dashboard | For councils: an area dashboard, small groups hidden. |
| 5.5 | admin console, Insights | For the team: counts only from people who agreed. |
| 4.5 | end card | Prototype, December 2026 (and the draft notice) |

Before sending it: watch it through. The content in it is draft and not yet reviewed by a vet, which the cards and the
banner say; do not cut them off. To change a caption, edit `video-captions.json` (all three languages) and run it again;
`tests/demo-video.test.mjs` (`node --test`, in CI) checks the captions in the three languages match, are one line each,
carry no figure that is not on screen, and that the plan and the script's options are as described here. To change
what a stop does or how long it stays, edit `SEGMENTS` in `scripts/demo-video.mjs`.

## Publish it (off)

GitHub Pages can publish the demo at `/demo/` of the site (for example
`https://rossfarrow83.github.io/My-pup/demo/`), next to the live app. It is **off**: `www/config.js` has

```js
demo: { publish: false },
```

and the step in `.github/workflows/pages.yml` (`node scripts/demo.mjs --out _site/demo --if-published`) builds and
publishes nothing while it is false. To publish, set `publish: true` on `main` and push; set it back to `false` to
take the demo down at the next deploy.

Why it is off:

- the content is draft and not yet reviewed by a vet, a behaviourist or a lawyer: a public link to every feature at
  once shows all of it, including features that are off in the app for that reason (meet-ups, the insurer hand-off,
  expert Q&A, the regional editions);
- a public address can be shared and found, and taken for the real app, whatever the banner says (the pages are
  `noindex`, but a link travels);
- it shows the admin console and the partner portal, with sample data, which invites questions about real access;
- the zip is enough for a meeting: it works offline, on any computer with Node, and nobody else can open it.

When it is published it shares the live site's address: its storage is kept apart (`trialrun-demo:`), its own service
worker (which caches nothing) controls `/demo/`, and the live site is unchanged.

## Wording

The banner and panel wording is in `scripts/demo/strings.json` (not in `www/content`, as the app never loads it):
English, and German and Welsh **drafts** that need a native speaker (`docs/i18n/glossary-de.md`, `glossary-cy.md`;
German uses du, as the app does). The app's own wording in the demo is the app's, with its drafts.

## Tests

`tests/demo.js` (in the app job of `tests.yml` and in `tests/a11y.js` SUITES) builds the demo and checks, without a
browser: `www/` unchanged by the build (every file hashed) and holding no demo or stand-in code; every flag on; the
policy, `noindex` and the banner on every page; no secret-looking key; the wording in three languages; publishing off
by default; the zip's contents and its server. Then it serves `dist/demo` and walks the tour in English at 390 and
1280 px and in German at 390 px (switched with the banner): on every stop the banner is there, in the language, and
covers nothing (also at 320 px); the simulated other tab lets go when Play here instead is pressed, and the large text
is gone at the next stop; every request is recorded and none leaves the origin; no console error; every call
has a sample answer; axe (WCAG 2.2 AA) finds nothing, the open panel included; Reset demo works. Finally the shipped
`www/` app, used normally, fetches no demo or stand-in file.

## Keeping it up to date

- **A new flag** is in the demo automatically. If its feature calls a new database function or Worker address, add a
  small answer to `tests/lib/standin-answers.js` (as `tests/all-flags.js` already asks); `tests/demo.js` fails on a call
  with no answer on any tour stop.
- **A new key moment** for the tour: add a stop to `STOPS` in `scripts/demo/demo.js`, its label to
  `scripts/demo/strings.json` (en, de, cy) and what it must show to `EXPECT` in `tests/demo.js`. The walkthrough video
  shows its own selection: put the stop in `scripts/demo-video.mjs` (with a caption) or name it in `NOT_IN_VIDEO` in
  `tests/demo-video.test.mjs`.
- **Richer sample data** goes in `scripts/demo/sample-data.js`, in the shape of the feature's own suite, labelled as a
  sample, never a real person, contact, organisation or statistic.

## What needs review

- German and Welsh banner and panel wording (native speakers).
- Whether to publish at all (see above), and if so, the address to share.
