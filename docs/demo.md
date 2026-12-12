# The demo

A self-contained demo of Trial Run with **every feature switched on**, sample data and **no real services**, for the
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
  cohort, two directory listings, admin insights, the payments Worker confirming the sample pass, and server marking
  using the app's own question bank. Every name, place, organisation and figure is made up and labelled "sample".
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

## Build it, zip it

```sh
npm run demo        # dist/demo/
npm run demo:zip    # dist/demo/ and dist/trial-run-demo.zip (about 3 MB)
```

Both need only Node (no packages). The zip holds `trial-run-demo/README.txt`, `serve.mjs` (a static server using only
Node, for this computer only) and `site/` (the demo). To open it anywhere:

```sh
unzip trial-run-demo.zip && cd trial-run-demo && node serve.mjs     # then open http://localhost:8080/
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
| The realistic puppy game, mid-day | Key day 1 of the realistic simulation, played on to just after noon (cards on the way answered with their first choice, as `tests/lib/sim.js` does) |
| A lesson card | Lesson 1 open in Learn |
| The theory test | The theory part under way, drawn and marked by the stand-in "server" |
| The certificate | The three test parts and the trial passed: the certificate and its cards |
| Shared households | The trial's set-up in live mode with the household panel (Sam, Alex and Jo, two online) |
| The companion | "My puppy has arrived" |
| Meet-ups | Local help for "Sampleton", scrolled to three sample meet-ups |
| Expert Q&A | The board with an answered sample question |
| A partner's cohort | The partner portal, Example Rescue, Cohort tab |
| A council's dashboard | The partner portal, Example Borough Council, Area dashboard |
| Admin insights | The admin console's Insights tab with sample figures |

The panel also has the **language switch** (English, German, Welsh: the app reloads in that language; the partner
portal and admin console are English only, their banner follows the switch) and **Reset demo**, which clears
everything the demo saved in this browser and goes back to the first run, keeping the language. While the panel is open the page behind it is
inert (it lies over most of a phone screen); Escape, Close or a click outside closes it. Everything else is the app as it is: any screen can be reached by hand.

Tips: present from a private window, at 390 px (a phone in the browser's device mode) or full width; press Reset demo
before each session.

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
covers nothing (also at 320 px); every request is recorded and none leaves the origin; no console error; every call
has a sample answer; axe (WCAG 2.2 AA) finds nothing, the open panel included; Reset demo works. Finally the shipped
`www/` app, used normally, fetches no demo or stand-in file.

## Keeping it up to date

- **A new flag** is in the demo automatically. If its feature calls a new database function or Worker address, add a
  small answer to `tests/lib/standin-answers.js` (as `tests/all-flags.js` already asks); `tests/demo.js` fails on a call
  with no answer on any tour stop.
- **A new key moment** for the tour: add a stop to `STOPS` in `scripts/demo/demo.js`, its label to
  `scripts/demo/strings.json` (en, de, cy) and what it must show to `EXPECT` in `tests/demo.js`.
- **Richer sample data** goes in `scripts/demo/sample-data.js`, in the shape of the feature's own suite, labelled as a
  sample, never a real person, contact, organisation or statistic.

## What needs review

- German and Welsh banner and panel wording (native speakers).
- Whether to publish at all (see above), and if so, the address to share.
