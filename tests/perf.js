/* Speed budget for the first screen (docs/ARCHITECTURE.md, "Lazy loading").
   A returning visitor opens the app cold (empty cache, no service worker) on a mid-range Android phone, emulated with
   Chrome's CPU throttling (4x) and its "Slow 4G" network profile (562.5 ms latency, 1.6 Mbps down, 750 kbps up).
   Files are served over HTTP/2 and gzipped, as GitHub Pages does. With the shipped flags (www/config.js) it measures:
     fcp        first contentful paint ("Loading…" on the page)
     ready      the Road on screen with its features registered (window.TR.interactive), and the main thread then
                free to answer a tap: the Road screen is interactive
     jsBytes    JavaScript fetched by then (uncompressed bytes, and on the wire), and how many files
     loaded     everything else this page load wants loaded too (window.TR.ready): the simulation, which loads after
                the Road (features/simui/load.js); also the longest main-thread task after the Road, for the report
   and fails if the median of RUNS loads is over BUDGET. It also checks that no flag-gated module (payments, partner
   portal, review tools, kitten course, live households (live/sync.js comes with the simulation, after the Road),
   insurer, emails, store readiness, backers, pilot, usage statistics, prep circles) is fetched with its flag off, and no simulation module or course screen (main.js's
   { screen: true } lines) before the Road is interactive.
   Then the same with every flag on (read from core/flags.js, as tests/all-flags.js does; accounts and the outside
   services stood in for by tests/lib/standins.js), against ALL_BUDGET, and checks that none of the modules main.js
   marks { after: true } is fetched before the Road is interactive, nor any of the course's screens.
   Then the kitten and rescue courses' Road, with their flag on and with every flag on, against COURSE_BUDGET and
   COURSE_ALL_BUDGET, and that none of the course's screens (the puppy's, nor that course's own) is fetched before it.
   Then, with screenFirst on (docs/screenfirst.md), a page opened at Me or Learn on each course, against SCREEN_BUDGET,
   SCREEN_COURSE_BUDGET and SCREEN_ALL_BUDGET: the screen itself is the first screen, drawn before the modules marked
   { after: true } (but Me's sections, which lay Me out).
   Run with: NODE_PATH=$(npm root -g) node tests/perf.js
   PERF_RUNS=n changes the number of loads, PERF_NO_BUDGET=1 only reports, PERF_DEBUG=1 prints each load's waterfall,
   PERF_NO_RETRY=1 fails the everything-on times on the first batch (no second batch; see below). */
const { chromium } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
const { BUDGET, ALL_BUDGET, COURSE_BUDGET, COURSE_ALL_BUDGET, SCREEN_BUDGET, SCREEN_COURSE_BUDGET, SCREEN_ALL_BUDGET, WIDE_BUDGET, RESIZE_BUDGET, FRAME_BUDGET, describe, medians, startServer, measureLoad: measureOne } = require('./lib/perf-load');
/* No page load reaches an outside host by itself: each is checked for preconnect and prefetch links to one, and the
   browser's proxy is a local guard that answers nothing and lists every connection that reaches it, so one the
   stand-ins did not answer fails the run (tests/lib/outside-guard.js). */
const OG = require('./lib/outside-guard');
const outsideLinks = new Set();
const measureLoad = async (...a) => { const r = await measureOne(...a); for (const h of r.outside || []) outsideLinks.add(h); return r; };
const SI = require('./lib/standins');
const PORT = 5217;
const RUNS = +process.env.PERF_RUNS || 3;

/* Budgets for the median load, from what this suite measured on a 4x-throttled dev container (December 2026):
     before lazy loading     fcp 4.5 s, Road interactive 10.4 s, 1356 KB of JavaScript (488 KB gzipped) in 135 files
     flag-gated modules lazy fcp 4.5 s, Road interactive  9.9 s, 1085 KB (385 KB gzipped) in 107 files
     + index.html fetch hints fcp 1.7 s, Road interactive  6.3 s, the same JavaScript; 497 KB on the wire in all
     (main since then)       fcp 1.8 s, Road interactive  6.3 s, 1216 KB (426 KB gzipped) in 112 files; 546 KB on the wire
     + simulation after Road fcp 1.8 s, Road interactive  4.7 s,  635 KB (243 KB gzipped) in  78 files; 378 KB on the
       and one-trip imports  wire in all; the simulation is in by 6.7 s, with no long task (50 ms or more) after the Road
   (three loads each: Road interactive 6379, 6320, 6315 ms before; 4722, 4701, 4689 ms after)
     + scripts deferred,     fcp 1.6 s, Road interactive  4.7 s,  699 KB (264 KB gzipped) in  82 files (js/app/hints.js
       lazy-files hints        and core/lazy-files.js); everything in by 6.6 s
     + headroom              fcp 1.6 s, Road interactive  4.7 s,  646 KB (253 KB gzipped) in  80 files (from 706 KB in 82:
                               core/lazy-files.js compact, the QR code scripts fetched only for a certificate's check code)
     + circles, kitten art   fcp 1.6 s, Road interactive  4.7 s,  618 KB (244 KB gzipped) in  79 files (from 647 KB in 80:
       behind their flags      features/circles.js after the Road with the meetups flag only, cats/drawing.js with cats only)
     + stylesheets and the   fcp 1.6 s, Road interactive  4.7 s,  620 KB (244 KB gzipped) in  79 files; 11 stylesheets
       circles' wording with   (52 KB, from 79 KB in 25), 375 KB on the wire in all (from 391 KB): css/<feature>.css and
       their flags             strings-circles.json load only with their features (core/lazy.js loadCss, addStrings)
     + sim.css with the      fcp 1.5 s, Road interactive  4.5 s,  637 KB (251 KB gzipped) in  79 files; 10 stylesheets
       simulation              (47 KB, from 58 KB in 11), 372 KB on the wire in all (from 376 KB)
     + live/sync.js, marking fcp 1.5 s, Road interactive  4.4 s,  599 KB (238 KB gzipped) in  78 files (from 637 KB in 79:
       online, kitten switch   live/sync.js with liveHouseholds or the simulation, test/marking-online.js with
       with their flags        serverMarking, cats/course.js with cats); 359 KB on the wire in all (from 372 KB)
     + the course's screens  fcp 1.5 s, Road interactive  3.9 s,  422 KB (167 KB gzipped) in  53 files (from 599 KB in 78:
       after the Road          the hour-by-hour trial, lessons, Test, certificate, games, handover, Me and share, main.js's
                               { screen: true } lines); 275 KB on the wire in all (from 360 KB); everything in by 6.5 s
   (three loads: Road interactive 4419, 4397, 4384 ms before; 3867, 3935, 3895 ms after)
   What is left, and why the 2.5 s goal is still out of reach on this profile: the Road needs about 365 KB on the wire
   (HTML; 10 stylesheets, 6 classic scripts and a font, about 85 KB; 70 modules, 190 KB; 26 content and wording files,
   85 KB), which at Slow 4G's 1.44 Mbps is 2.1 s of transfer on its own, and it comes in three waves one after the
   other, each a 0.56 s round trip plus its bytes: what index.html names (to 1.7 s), the modules main.js imports (to
   3.5 s: main.js arrives at 1.6 s), then the content, whose names the modules give as they run (to 4.6 s), then
   boot and the first render (4.7 s). Hinting all 70 modules from index.html brings the Road to 4.2 s but delays
   the first paint to 2.9 s (they share the line with the stylesheets), so it is not done. Getting near 2.5 s needs
   both fewer bytes before the Road (about half: the course features it does not show, such as the lessons, tests,
   games and the hour-by-hour trial, with their content and wording, loaded after it as the simulation now is) and
   fewer waves (a build that bundles the modules, or a content list known to index.html). The first half is now done
   for the course's screens (December 2026, above); what remains before the Road is mostly the Road itself, its
   lessons data and daily plan, the first-run onboarding and the boot modules, so fewer waves is the next step.
   Every flag on (a pilot with several features on), the same median of three:
     before                  fcp 2.5 s, Road interactive 12.5 s, 1842 KB of JavaScript in 172 files; everything in by 14.6 s:
                             every flag-gated module wanted ran before the Road, one after another
     modules after the Road  fcp 2.5 s, Road interactive  8.1 s, 132 files: the 31 modules marked { after: true }
     + hints and content     fcp 1.9 s, Road interactive  6.5 s, 1217 KB in 133 files; everything in by 9.8 s: each
       with each module,       module fetched with its imports and content (core/lazy-files.js, js/app/hints.js),
       Supabase on demand      the Supabase library fetched by js/cloud.js when it starts, not written into the page
     + scripts deferred      fcp 1.6 s, Road interactive  5.9 s, 1178 KB (451 KB gzipped) in 131 files, about 650 KB
                             on the wire before the Road; everything in by 9.2 s, no long task after the Road
   (three loads: Road interactive 5933, 5808, 5888 ms). ALL_BUDGET keeps first paint and the Road to the shipped
   budget's 2.5 s and 6.3 s (so only about 7% headroom on the Road: what is left is mostly bandwidth, so a flag-gated
   module that has to load before the Road, or more content, shows here first); everything loaded 12 s (about a third
   over 9.2 s, as for the shipped times); 1300 KB of JavaScript in 145 files (about a tenth over 1178 KB and 131, as for
   the shipped bytes), so a module that moves before the Road, or a big new one, fails here.
   Every screen size (wideLayouts on, docs/devices.md; December 2026, median of three, the same 4x CPU and Slow 4G):
     low-end Android phone   fcp 1.5 s, Road interactive 4.0 s, 498 KB of JavaScript (194 KB gzipped) in 57 files,
       (360 x 800)             72 KB of CSS in 11 files, 313 KB on the wire; everything in by 7.1 s. Against the shipped
                               flags in the same run (fcp 1.5 s, Road 4.0 s, 487 KB in 56 files, 56 KB of CSS in 10):
                               one module (11 KB) and one stylesheet (17 KB, 5 KB gzipped) more, no time added
     tablet (1024 x 768)     the same: fcp 1.5 s, Road interactive 4.0 s, everything in by 7.1 s
     a resize (a fold        drawn by the second frame after it in 44 to 57 ms (median 53) on the throttled phone, 360
       opened)                 to 1024 px and back, five times
     the key day, 13-inch    180 frames in 3 s at 4x CPU: median 17 ms, 95th percentile 17 ms, longest 33 ms
       iPad (1366 x 1024)
   WIDE_BUDGET keeps the Road to 5.6 s (about 40% over 4.0 s, like the shipped budget's third plus the flag's files),
   540 KB in 66 files (about 8% and 9 files over); RESIZE_BUDGET 250 ms (over four times the 53 ms measured: a slow
   runner, still far under the 1 s a person waits before a resized window feels stuck); FRAME_BUDGET 50 ms at the
   median (20 frames a second; 17 ms measured), so a layout that makes each frame lay the page out again fails here.
   With every flag on, wideLayouts adds the same module and stylesheet: Road 7.1 s, 1281 KB in 141 files measured
   (ALL_BUDGET 7.5 s, 1300 KB in 145 files: still within, with about 20 KB of JavaScript left).
   wideLayouts on as shipped (December 2026): on a wide or landscape window only (its later(...) line's media query), so
   a phone in portrait fetches none of it before the Road and keeps the shipped BUDGET; the watcher
   (features/devices/watch.js) brings it in after the Road when the window turns. Median of three: shipped profile
   (390 x 844) fcp 1.5 s, Road 4.2 s, everything 7.4 s, 510,641 bytes of JavaScript in 58 files (512,519 just before
   the switch, which added 864 bytes; core/lazy-files.js keeping only what the app reads took 2,730 off); low-end
   Android 360 x 800 the same bytes, Road 4.1 s; tablet 1024 x 768 fcp 1.5 s, Road 4.2 s, everything 7.4 s, 522,403
   bytes in 59 files; a fold opened brings the layouts in and draws them in 121 ms (local server); a resize drawn in 72
   ms at the median; the key day's frames 17 ms at the median. No budget raised.
   Headroom before the Road (31 December 2026; docs/code-notes.md), median of three on the dev container, before and after:
     shipped flags           JavaScript 510,601 to 459,624 bytes, 58 files (52,376 bytes under the 512,000 budget, from
       (390 x 844)             1,399): the 63 longest comments (400 bytes or more) of the 34 files loaded before the Road
                               moved word for word to docs/code-notes.md, a one-line pointer left in each; fcp 1.5 s,
                               Road interactive 4.0 s (4,036 to 3,986 ms), everything 7.3 to 7.2 s, 320 to 300 KB on the
                               wire; the tablet (wideLayouts) 522,363 to 471,386 bytes in 59
     every flag on           Road interactive 7.2 to 6.5 s (7,199 to 6,459 ms), everything 11.5 to 10.8 s, 1,299,516 to
                               1,246,021 bytes of JavaScript in 141 to 140 files, 718 to 700 KB on the wire: the life
                               events' wording (strings-lifeevents) was fetched only once every module had run, about
                               570 ms after the rest of the content, and is now fetched with its module
                               (scripts/lazy-files.mjs reads SIM_WANTED as sim2); the same comments; and the App Review
                               demo sign-in (store/review.js, only Me uses it) after the first screen. No budget changed.
   The course's screens after the Road with every flag on too (January 2027; docs/code-notes.md "The course's screens"),
   median of three, before and after (three runs of this suite after):
     every flag on           Road interactive 6.4 to 6.0 s (6,422 to 5,996, 5,998, 5,997 ms), everything 10.7 to 10.9 s
                               (10,736 to 10,864, 10,890, 10,873 ms: the screens now load after the Road, with the
                               simulation), 1,246,021 to 1,054,100 bytes of JavaScript in 140 to 116 files, 696 to 618 KB
                               on the wire before the Road: the 11 flag-gated modules that imported a screen module (live
                               and offline households, notifications and push, lifecycle, deep links, backers, adaptive,
                               seasons, games2, the rescue course's switch) reach them through features/screens-ext.js;
                               only the kitten course and the rescue course's trial still bring them before the Road
     shipped flags           unchanged: Road interactive 3,856 to 3,864, 3,865, 3,881 ms, everything 7.1 s, 459,624 to
                               459,434 bytes in 58 files (core/lazy-files.js leaves out what an earlier line of the same
                               batch lists). No budget changed.
   The kitten and rescue courses' screens after the Road too (January 2027; docs/code-notes.md "The course's screens"):
   their screens (cats/room.js, trial.js, cert.js, reminders.js; rescue/trial.js) import the puppy's, so each of their
   page loads brought all the screens in before the Road; they are now main.js { screen: true } lines wanted on their
   course's page load, and the kitten's state is put right by cats/state.js before the first screen. Median of six
   loads each, before and after measured in alternation (three and three) on a shared machine:
     kitten, cats on         Road interactive 5.5 to 4.2 s (5,489 to 4,243 ms), everything 6.5 to 6.2 s, first paint
                               1,516 to 1,500 ms, 813,223 to 495,997 bytes of JavaScript in 95 to 60 files, 481 to 345 KB
                               on the wire before the Road
     rescue dog, rescue on   Road interactive 5.3 to 4.6 s (5,311 to 4,643 ms), everything 6.6 s both, first paint
                               1,508 to 1,516 ms, 710,075 to 498,787 bytes in 90 to 59 files, 424 to 327 KB on the wire
     kitten, everything on   Road interactive 7.6 to 6.7 s (7,599 to 6,737 ms), everything 10.1 to 10.0 s, first paint
                               1,592 to 1,556 ms, 1,315,486 to 1,042,617 bytes in 145 to 115 files (over ALL_BUDGET's
                               1,300 KB before), 731 to 622 KB on the wire
     rescue dog, everything on Road interactive 7.4 to 6.8 s (7,387 to 6,829 ms), everything 10.2 s both, first paint
                               1,564 to 1,548 ms, 1,261,968 to 1,061,579 bytes in 142 to 115 files, 705 to 624 KB on the wire
   Those page loads had no budget: they now have COURSE_BUDGET and COURSE_ALL_BUDGET (below). The puppy's page loads
   load 431 bytes more with the shipped flags (459,434 to 459,865: the new main.js lines) and 1,450 with everything on
   (1,054,100 to 1,055,550: the course filters' later files, the adult dog's art); Road interactive 3,965 and 6,169 ms
   in the run with these (a busier machine than the line above; not measured in alternation). No budget changed.
   The budgets are in tests/lib/perf-load.js (BUDGET, ALL_BUDGET, COURSE_BUDGET, COURSE_ALL_BUDGET, WIDE_BUDGET, RESIZE_BUDGET, FRAME_BUDGET), with the load measurement, which tests/all-flags.js
   reuses.
   Times have about a third of headroom for slower CI machines; bytes and files less, so an always-loaded import of a
   flag-gated module or of the simulation, or a big new module, fails here. */

const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 800) : '')); else console.log('ok', m); };

/* Modules that must not load with their flag off (www/config.js ships them all off). */
/* The simulation (sim2, on as shipped) loads after the Road (features/simui/load.js), all but these three. */
const SIM = /^js\/app\/features\/(sim|simui)\/(?!(load|skills|migrate|evidence-ids)\.js$)/;
/* The course's screens (main.js later(..., { screen: true }): the Puppy tab and the hour-by-hour trial, the lessons, the
   Test, the certificate, Me...) and what only they import: after the Road, as shipped. */
const APP = path.join(__dirname, '..', 'www', 'js', 'app');
const staticImports = (rel) => { const f = path.join(APP, rel); return fs.existsSync(f) ? [...fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/^\s*(?:import|export)\s+(?:[^"'();]*?from\s+)?["'](\.{1,2}\/[^"']+)["']/gm)].map((m) => path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1]))) : []; };
const reachFrom = (from) => { const seen = new Set(from), todo = [...from]; while (todo.length) for (const d of staticImports(todo.pop())) if (!seen.has(d)) { seen.add(d); todo.push(d); } return seen; };
const UP_FRONT = reachFrom(['main.js']);
const SCREEN_FILES = [...fs.readFileSync(path.join(APP, 'main.js'), 'utf8').matchAll(/^later\(course, .*?import\("\.\/([^"]+)"\), \{ screen: true \}\);$/gm)].map((m) => m[1]);
/* The kitten and rescue courses' own screens ({ screen: true } too, wanted only on their course's page load). */
const COURSE_SCREEN_FILES = [...fs.readFileSync(path.join(APP, 'main.js'), 'utf8').matchAll(/^later\((?!course,).*?import\("\.\/([^"]+)"\), \{ screen: true \}\);$/gm)].map((m) => m[1]);
const SCREENS = [...reachFrom(SCREEN_FILES)].filter((m) => !UP_FRONT.has(m)).map((m) => 'js/app/' + m);
const GATED = /^js\/app\/features\/(payments|partners|store|pilot|analytics)\/|^js\/app\/features\/live\/(push|panel|sync)\.js$|^js\/app\/features\/(review-mode|review-plan|insurer|emails|backers|circles)\.js$|^js\/app\/features\/cats\/(?!species)/;

(async () => {
  const server = await startServer({ port: PORT }), URL = server.url;
  const guard = await OG.start();
  const b = await chromium.launch(OG.launchOptions(guard));

  /* A returning visitor's saved progress: the first run done, so the app opens on the Road. */
  let save;
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
    const p = await ctx.newPage(); require('./lib/ready')(p);
    await p.goto(URL);
    await p.click('button[data-act="obskip"]');
    save = await p.evaluate(() => localStorage.getItem('trialrun.v1'));
    await ctx.close();
  }
  check(!!save, 'a saved returning visitor (first run skipped)');
  const load = () => measureLoad(b, URL, save);

  const runs = [];
  for (let i = 0; i < RUNS; i++) {
    const r = await load(); runs.push(r);
    if (process.env.PERF_DEBUG) { console.log(r.proto, JSON.stringify(r.lt)); for (const w of r.waterfall) console.log(w.join('\t')); }
    console.log(`load ${i + 1}: ${describe(r)}`);
  }
  const first = runs[0];
  check(runs.every((r) => r.proto === 'h2'), 'the page came over HTTP/2', runs.map((r) => r.proto));
  check(runs.every((r) => r.view === 'road' && r.road), 'each load ends on the Road', runs.map((r) => r.view));
  check(runs.every((r) => !r.pageErrs.length), 'no page errors', runs.map((r) => r.pageErrs));
  check(runs.every((r) => r.simOk), 'the simulation then loads behind the Road (TR.ready, TR.simLoadedOk)', runs.map((r) => r.simOk));
  const gated = first.files.filter((f) => GATED.test(f));
  check(!gated.length, 'no flag-gated module is fetched with its flag off', gated);
  /* The flag-gated features' stylesheets (main.js later(..., { css }), core/lazy.js loadCss) load only with them. */
  const CSS_LINES = [...fs.readFileSync(path.join(__dirname, '..', 'www', 'js', 'app', 'main.js'), 'utf8').matchAll(/^later\((?:on\("(\w+)"\))?.*\bcss: "([\w-]+)".*$/gm)].map((x) => ({ flag: x[1], css: 'css/' + x[2] + '.css', media: /\bmedia: "/.test(x[0]) }));
  const LAZY_CSS = [...new Set(CSS_LINES.map((l) => l.css))];
  /* those whose flag ships on (true in www/config.js; onboarding2: docs/onboarding2.md) load with it, before the Road */
  const CONFIG_SRC = fs.readFileSync(path.join(__dirname, '..', 'www', 'config.js'), 'utf8');
  const SHIPPED_CSS = [...new Set(CSS_LINES.filter((l) => l.flag && new RegExp('^\\s+' + l.flag + ': true,?\\s*$', 'm').test(CONFIG_SRC)).map((l) => l.css))];
  /* (but those for wide or landscape windows only, later(..., { media }): not on this phone in portrait) */
  const WIDE_CSS = CSS_LINES.filter((l) => l.media && SHIPPED_CSS.includes(l.css)).map((l) => l.css);
  const css = first.cssFiles.filter((f) => LAZY_CSS.includes(f) && !SHIPPED_CSS.includes(f));
  check(LAZY_CSS.length >= 14 && !css.length, `none of the ${LAZY_CSS.length - SHIPPED_CSS.length} flag-gated stylesheets is fetched with its flag off (${first.cssFiles.length} stylesheets before the Road; ${SHIPPED_CSS.length} ship on)`, css);
  check(SHIPPED_CSS.filter((f) => !WIDE_CSS.includes(f)).every((f) => first.cssFiles.includes(f)), `the stylesheets whose flag ships on load with it (${SHIPPED_CSS.filter((f) => !WIDE_CSS.includes(f)).join(', ')})`, first.cssFiles);
  /* wideLayouts ships on, but a phone in portrait fetches none of it before the Road (docs/devices.md) */
  const wideEarly = runs.flatMap((r) => r.files.filter((f) => /features\/devices\//.test(f)).concat(r.cssFiles.filter((f) => WIDE_CSS.includes(f))));
  check(WIDE_CSS.length >= 1 && !wideEarly.length, `wideLayouts (on as shipped): a phone in portrait fetches none of it before the Road (${WIDE_CSS.join(', ')}, features/devices)`, [...new Set(wideEarly)]);
  check(runs.every((r) => !r.cssFiles.includes('css/sim.css')), 'the simulation\'s stylesheet is not fetched before the Road (it comes with the simulation)', runs.map((r) => r.cssFiles.filter((f) => /sim/.test(f))));
  const early = runs.flatMap((r) => r.files.filter((f) => SCREENS.includes(f)));
  check(SCREENS.length >= 25 && !early.length, `the course's screens (${SCREENS.length} modules: the Puppy tab and the trial, lessons, Test, certificate, Me...) are not fetched before the Road is interactive`, [...new Set(early)]);
  const sim = first.files.filter((f) => SIM.test(f));
  check(!sim.length, 'the Road does not wait for the simulation: none of its modules is fetched before the Road is interactive (but its skills evidence)', sim);
  const m = medians(runs);
  console.log('median', JSON.stringify(m), 'budget', JSON.stringify(BUDGET));
  if (!process.env.PERF_NO_BUDGET) for (const k of Object.keys(BUDGET)) check(m[k] <= BUDGET[k], `${k} ${m[k]} within the budget of ${BUDGET[k]}`);
  /* Taps before the course's screens are in, on the same phone and network: the Learn tab shows the loading state at
     once (within 100 ms, not an empty screen), then Learn with focus on its heading; a lesson's button, which only the
     screens handle, is kept (marked busy) and opens the lesson once they are in. */
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', ignoreHTTPSErrors: true });
    await ctx.addInitScript((s) => { localStorage.setItem('trialrun.v1', s); }, save);
    const p = await ctx.newPage(), pageErrs = [];
    p.on('pageerror', (e) => pageErrs.push(e.message));
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 562.5, downloadThroughput: 1.6 * 1024 * 1024 / 8 * 0.9, uploadThroughput: 750 * 1024 / 8 * 0.9 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await p.goto(URL, { waitUntil: 'commit' });
    await p.waitForFunction(() => window.TR && window.TR.interactive === true, null, { timeout: 30000, polling: 20 });
    const tab = await p.evaluate(() => {
      const t0 = performance.now(), pending = !window.TR.learnView;
      document.querySelector('.tab[data-go="learn"]').click();
      const w = document.getElementById('later-loading');
      return { pending, ms: performance.now() - t0, loading: !!w && w.getAttribute('aria-busy') === 'true', heading: !!w && !!w.querySelector('h1'), status: !!document.querySelector('#later-loading [role="status"]') };
    });
    check(tab.pending && tab.loading && tab.heading && tab.status && tab.ms < 100, `a tab tapped before the screens are in shows the loading state at once (${Math.round(tab.ms)} ms)`, tab);
    await p.waitForFunction(() => !document.getElementById('later-loading') && !!document.querySelector('#view [data-lesson="1"]'), null, { timeout: 30000, polling: 50 });
    check(await p.evaluate(() => window.TR.S.view === 'learn' && document.activeElement && document.activeElement.matches('#view h1, #view h2, #view [tabindex="-1"]')), 'then Learn is drawn in its place, with focus on its heading');
    await ctx.close();
    const ctx2 = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', ignoreHTTPSErrors: true });
    await ctx2.addInitScript((s) => { localStorage.setItem('trialrun.v1', s); }, save);
    const p2 = await ctx2.newPage();
    p2.on('pageerror', (e) => pageErrs.push(e.message));
    const cdp2 = await ctx2.newCDPSession(p2);
    await cdp2.send('Network.enable');
    await cdp2.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp2.send('Network.emulateNetworkConditions', { offline: false, latency: 562.5, downloadThroughput: 1.6 * 1024 * 1024 / 8 * 0.9, uploadThroughput: 750 * 1024 / 8 * 0.9 });
    await p2.goto(URL, { waitUntil: 'commit' });
    await p2.waitForFunction(() => window.TR && window.TR.interactive === true, null, { timeout: 30000, polling: 20 });
    const kept = await p2.evaluate(() => {
      const pending = !window.TR.learnView, road = document.querySelector('#road');
      road.insertAdjacentHTML('afterend', '<button class="btn" id="perf-lesson" data-lesson="2">2</button>');
      const btn = document.getElementById('perf-lesson'); btn.click();
      return { pending, busy: btn.getAttribute('aria-busy') === 'true', view: window.TR.S.view };
    });
    check(kept.pending && kept.busy && kept.view === 'road', 'a lesson\'s button tapped on the Road before the screens are in is kept, marked busy', kept);
    await p2.waitForFunction(() => window.TR.S.view === 'learn' && window.TR.S.learn.open === 2, null, { timeout: 30000, polling: 50 });
    check(await p2.evaluate(() => !document.querySelector('[aria-busy="true"]#perf-lesson') && !!document.querySelector('#view .deck, #view [data-card], #view h1')), 'and opens that lesson once they are in');
    check(!pageErrs.length, 'no page errors with taps before the screens are in', pageErrs);
    await ctx2.close();
  }
  server.close();

  /* Every screen size (wideLayouts, on as shipped; docs/devices.md): the Road on a low-end Android phone and on a tablet,
     then a fold opened and a resize, and the key day's frames, throttled. On a wide or landscape window the module and
     its stylesheet load before the first screen (the layout is drawn with them, so nothing jumps), so they are measured
     here against WIDE_BUDGET; a phone in portrait fetches none of it before the Road, so it keeps the shipped budget
     (BUDGET). RESIZE_BUDGET and FRAME_BUDGET: tests/lib/perf-load.js; the numbers they come from are in the header. */
  {
    const srv = await startServer({});
    for (const [label, viewport, mobile, budget, wide] of [['low-end Android phone, 360x800', { width: 360, height: 800 }, true, BUDGET, false], ['tablet, 1024x768', { width: 1024, height: 768 }, false, WIDE_BUDGET, true]]) {
      const w = [];
      for (let i = 0; i < RUNS; i++) { const r = await measureLoad(b, srv.url, save, { viewport, mobile }); w.push(r); console.log(`wideLayouts on, ${label}, load ${i + 1}: ${describe(r)}`); }
      check(w.every((r) => r.view === 'road' && r.road && !r.pageErrs.length && r.simOk), `wideLayouts on, ${label}: each load ends on the Road, no page errors, the simulation then loads`, w.map((r) => [r.view, r.pageErrs]));
      if (wide) check(w.every((r) => r.files.includes('js/app/features/devices/index.js') && r.cssFiles.includes('css/devices.css')), `wideLayouts on, ${label}: its module and stylesheet come before the Road (drawn with them, nothing jumps)`);
      else check(w.every((r) => !r.files.some((f) => /features\/devices\//.test(f)) && !r.cssFiles.includes('css/devices.css')), `wideLayouts on, ${label}: none of it before the Road (a phone in portrait)`, w.map((r) => r.files.filter((f) => /devices/.test(f))));
      const wm = medians(w);
      console.log(`wideLayouts on, ${label}, median`, JSON.stringify(wm), 'budget', JSON.stringify(budget));
      if (!process.env.PERF_NO_BUDGET) for (const k of Object.keys(budget)) check(wm[k] <= budget[k], `wideLayouts on, ${label}: ${k} ${wm[k]} within the budget of ${budget[k]}`);
    }
    /* Once loaded on the throttled phone: a fold opened (360 to 1024 px wide), which brings the layouts in
       (features/devices/watch.js) and the time until they are drawn; then resizes back and forth and the time until
       the next frame is drawn in the new layout; then the key day at 1366 x 1024 (a 13-inch iPad), its frames for 3
       seconds, still at 4x. */
    {
      const ctx = await b.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, hasTouch: true, serviceWorkers: 'block', ignoreHTTPSErrors: true });
      /* a learner with a puppy named, past the breed matcher, so the Puppy tab offers the key day */
      const pupSave = JSON.stringify({ v: 1, view: 'road', onboard: { done: true, step: 'done', wee: true }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 40 });
      await ctx.addInitScript((s) => localStorage.setItem('trialrun.v1', s), pupSave);
      const p = await ctx.newPage(); require('./lib/ready')(p);
      await p.goto(srv.url); await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 60000 });
      const cdp = await ctx.newCDPSession(p);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      check(await p.evaluate(() => !document.documentElement.classList.contains('wl') && window.TR.wideLoaded === null), 'wideLayouts on, low-end Android in portrait: the layouts not in');
      await p.evaluate(() => { window.__rs = performance.now(); });
      await p.setViewportSize({ width: 1024, height: 768 });
      await p.waitForFunction(() => !!window.TR.wideLoaded, null, { timeout: 10000 });
      const brought = Math.round(await p.evaluate(() => window.TR.wideLoaded.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(performance.now() - window.__rs)))))));
      console.log(`wideLayouts on, low-end Android: a fold opened, the layouts brought in and drawn in ${brought} ms (local server, no network throttling)`);
      check(await p.evaluate(() => document.documentElement.classList.contains('wl') && !!document.getElementById('wl-side') && !document.getElementById('wl-side').hidden), 'wideLayouts on, low-end Android: a fold opened brings the tablet layout in (the side panel)');
      await p.setViewportSize({ width: 360, height: 800 }); await p.waitForTimeout(300);
      const times = [];
      for (const [w, h] of [[1024, 768], [360, 800], [1024, 768], [360, 800], [1024, 768]]) {
        await p.evaluate(() => { window.__rs = performance.now(); window.__rd = 0; addEventListener('resize', () => requestAnimationFrame(() => requestAnimationFrame(() => { window.__rd = performance.now() - window.__rs; })), { once: true }); });
        await p.setViewportSize({ width: w, height: h });
        await p.waitForFunction(() => window.__rd > 0, null, { timeout: 10000 });
        times.push(Math.round(await p.evaluate(() => window.__rd)));
      }
      const rs = times.slice().sort((x, y) => x - y)[Math.floor(times.length / 2)];
      console.log(`wideLayouts on, low-end Android: a resize drawn in ${times.join(', ')} ms (median ${rs})`);
      check(await p.evaluate(() => document.documentElement.classList.contains('wl') && !!document.getElementById('wl-side')), 'wideLayouts on, low-end Android: after the resizes the tablet layout is drawn (the side panel)');
      if (!process.env.PERF_NO_BUDGET) check(rs <= RESIZE_BUDGET, `wideLayouts on, low-end Android: a resize drawn in ${rs} ms, within the budget of ${RESIZE_BUDGET}`, times);
      await p.setViewportSize({ width: 1366, height: 1024 });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      await p.click('#tabs [data-go="trial"]'); await p.waitForSelector('[data-sim="start"]', { timeout: 60000 });
      if (await p.locator('[data-sim-mode="quick"][aria-pressed="false"]').count()) await p.click('[data-sim-mode="quick"]');
      await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session'); await p.click('[data-sim-session="0"]');
      await p.waitForSelector('#sim-bar [data-sim-act]');
      for (let i = 0; i < 4 && (await p.locator('#sim-card [data-sim-opt]').count()); i++) { await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('#sim-card [data-sim="choose"]'); await p.waitForTimeout(150); }
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      const f = await p.evaluate(() => new Promise((done) => { const d = []; let last = performance.now(); const t0 = last; const step = (n) => { d.push(n - last); last = n; if (n - t0 < 3000) requestAnimationFrame(step); else done(d); }; requestAnimationFrame(step); }));
      const fs2 = f.slice().sort((x, y) => x - y), fm = Math.round(fs2[Math.floor(fs2.length / 2)]), f95 = Math.round(fs2[Math.floor(fs2.length * 0.95)]);
      console.log(`wideLayouts on, the key day at 1366x1024, 4x CPU: ${f.length} frames in 3 s, median ${fm} ms, 95th percentile ${f95} ms, longest ${Math.round(fs2[fs2.length - 1])} ms`);
      check(await p.evaluate(() => !!document.querySelector('#sim-play') && getComputedStyle(document.querySelector('.sim-play')).display === 'grid'), 'wideLayouts on: the key day runs in its side-by-side layout');
      if (!process.env.PERF_NO_BUDGET) check(fm <= FRAME_BUDGET, `wideLayouts on, the key day at 1366x1024, 4x CPU: median frame ${fm} ms, within the budget of ${FRAME_BUDGET}`, f95);
      await ctx.close();
    }
    srv.close();
  }

  /* Everything on: every flag of core/flags.js (read from its defaults, as tests/all-flags.js does), with accounts and
     the outside services stood in for (tests/lib/standins.js), as a pilot with several features on would be. */
  {
    const FLAGS = SI.everyFlagOn();
    const srv = await startServer({ files: { '/config.js': SI.configJs(SI.SERVICES, FLAGS), '/js/cloud.js': SI.cloudStub() } });
    const prepare = (ctx) => SI.installStandIns(ctx, { flags: FLAGS, files: false });
    let allSave;
    {
      const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
      await prepare(ctx);
      const p = await ctx.newPage(); require('./lib/ready')(p);
      await p.goto(srv.url);
      await p.click('[data-course="puppy"]');
      await p.click('button[data-act="obskip"]');
      allSave = await p.evaluate(() => localStorage.getItem('trialrun.v1'));
      await ctx.close();
    }
    check(!!allSave, 'everything on: a saved returning visitor on the puppy course');
    const all = [];
    const loads = async (n) => {
      for (let i = 0; i < n; i++) {
        const r = await measureLoad(b, srv.url, allSave, { prepare }); all.push(r);
        if (process.env.PERF_DEBUG) { console.log(r.proto, JSON.stringify(r.lt)); for (const w of r.waterfall) console.log(w.join('\t')); }
        console.log(`everything on, load ${all.length}: ${describe(r)} (host load average ${os.loadavg()[0].toFixed(2)} on ${os.cpus().length} CPUs)`);
      }
    };
    await loads(RUNS);
    /* One more batch when a time is over (December 2026, docs/ci.md "Flaky checks"): these loads are bound by Slow 4G
       and vary by about 1% on a quiet machine (7,242 to 7,315 ms over five), but a busy host moves a single load by
       400 ms or more (the dev container with four busy processes: 7,704 against 7,307), and on GitHub two such loads
       out of three once put the median 65 ms over (ready 7,565, loaded 12,024). So a time over the budget takes RUNS
       more loads and is judged on the median of all of them, both medians printed. Not a best-of-two: a real slowdown
       is over in every load and still fails, and bytes and files (the same in every load) are never retried. The
       shipped-flags budget above has no second batch. PERF_NO_RETRY=1 turns it off. */
    const TIMES = ['fcp', 'ready', 'loaded'];
    const overTime = (m) => TIMES.filter((k) => m[k] > ALL_BUDGET[k]);
    let am = medians(all);
    if (!process.env.PERF_NO_BUDGET && !process.env.PERF_NO_RETRY && overTime(am).length && Object.keys(ALL_BUDGET).every((k) => TIMES.includes(k) || am[k] <= ALL_BUDGET[k])) {
      const first = am;
      console.log(`everything on: the median of ${all.length} loads is over the budget on ${overTime(first).join(', ')} (${TIMES.map((k) => `${k} ${first[k]}/${ALL_BUDGET[k]}`).join(', ')}); ${RUNS} more loads, judged on the median of all ${all.length + RUNS}`);
      await loads(RUNS);
      am = medians(all);
      console.log(`everything on: median of the first ${RUNS} loads ${JSON.stringify(first)}; of all ${all.length} ${JSON.stringify(am)}`);
      console.log(`::warning title=perf everything on::over the budget on the first ${RUNS} loads (${TIMES.map((k) => `${k} ${first[k]}`).join(', ')}), ${overTime(am).length ? 'still over' : 'within'} on all ${all.length} (${TIMES.map((k) => `${k} ${am[k]}`).join(', ')}); budget ${TIMES.map((k) => `${k} ${ALL_BUDGET[k]}`).join(', ')}`);
    }
    srv.close();
    check(all.every((r) => r.view === 'road' && r.road), 'everything on: each load ends on the Road', all.map((r) => r.view));
    check(all.every((r) => !r.pageErrs.length), 'everything on: no page errors', all.map((r) => r.pageErrs));
    check(all.every((r) => r.simOk), 'everything on: the simulation then loads behind the Road', all.map((r) => r.simOk));
    /* The modules main.js marks { after: true } load after the first screen, never before it. */
    const AFTER = [...fs.readFileSync(path.join(__dirname, '..', 'www', 'js', 'app', 'main.js'), 'utf8').matchAll(/^later\(.*?import\("\.\/([^"]+)"\), \{[^}]*\bafter: true\b[^}]*\}\);$/gm)].map((x) => 'js/app/' + x[1]);
    check(AFTER.length >= 20, `everything on: ${AFTER.length} modules load after the first screen (main.js { after: true })`);
    const early = all[0].files.filter((f) => AFTER.includes(f));
    check(!early.length, 'everything on: none of them is fetched before the Road is interactive', early);
    /* Nor are the course's screens (main.js { screen: true }): a flag-gated module wanted before the Road reaches them
       through features/screens-ext.js, never by importing one (January 2027, docs/code-notes.md "The course's screens"). */
    const SCREEN_MODS = SCREEN_FILES.map((f) => 'js/app/' + f), earlyScreens = all.flatMap((r) => r.files.filter((f) => SCREEN_MODS.includes(f)));
    check(SCREEN_MODS.length >= 25 && !earlyScreens.length, `everything on: none of the course's ${SCREEN_MODS.length} screens is fetched before the Road is interactive`, [...new Set(earlyScreens)]);
    console.log(`everything on, median of ${all.length} loads`, JSON.stringify(am), 'budget', JSON.stringify(ALL_BUDGET));
    if (!process.env.PERF_NO_BUDGET) for (const k of Object.keys(ALL_BUDGET)) check(am[k] <= ALL_BUDGET[k], `everything on: ${k} ${am[k]} within the budget of ${ALL_BUDGET[k]}`);
    /* Little headroom left is said on every run (a warning on GitHub), so the trend shows before it fails: in December
       2026 the Road with everything on was 7.3 s of 7.5 s on the dev container and its JavaScript 1,268 of 1,300 KB
       (6.5 s and 1,217 KB in 140 files since the headroom work of 31 December, in the header). */
    const close = Object.keys(ALL_BUDGET).filter((k) => am[k] <= ALL_BUDGET[k] && am[k] > ALL_BUDGET[k] * 0.97);
    if (close.length) console.log(`::warning title=perf everything on::within 3% of the budget on ${close.map((k) => `${k} (${am[k]} of ${ALL_BUDGET[k]})`).join(', ')}: load less before the Road with every flag on, or re-measure the budget on purpose (tests/lib/perf-load.js)`);
  }

  /* The kitten and rescue courses (January 2027; docs/code-notes.md "The course's screens"): a returning visitor on
     each course's Road, with its flag on (cats, rescue) and with every flag on, against COURSE_BUDGET and
     COURSE_ALL_BUDGET (tests/lib/perf-load.js). None of the course's screens, the puppy's nor that course's own, is
     fetched before the Road is interactive. A time over the budget takes a second batch, as everything on does. */
  {
    const CONFIG = fs.readFileSync(path.join(__dirname, '..', 'www', 'config.js'), 'utf8');
    const flagOn = (f) => CONFIG.replace(new RegExp('^(\\s+' + f + ': )false', 'm'), '$1true');
    const FLAGS = SI.everyFlagOn(), prepareAll = (ctx) => SI.installStandIns(ctx, { flags: FLAGS, files: false });
    const ALL_FILES = { '/config.js': SI.configJs(SI.SERVICES, FLAGS), '/js/cloud.js': SI.cloudStub() };
    const SEEN = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', xp: 40 };
    const COURSES = [
      ['kitten', 'cats', Object.assign({}, SEEN, { species: 'cat', speciesSet: true, pup: { name: 'Mog', look: 1 } }), 'js/app/features/cats/'],
      ['rescue dog', 'rescue', Object.assign({}, SEEN, { track: 'rescue', trackSet: true, pup: { name: 'Rex', look: 1 } }), 'js/app/features/rescue/']
    ];
    const SCREEN_MODS = SCREEN_FILES.concat(COURSE_SCREEN_FILES).map((f) => 'js/app/' + f);
    check(COURSE_SCREEN_FILES.length >= 5, `the kitten and rescue courses' own screens are read from main.js (${COURSE_SCREEN_FILES.join(', ')})`);
    for (const [course, flagName, courseSave, dir] of COURSES) {
      for (const [label, files, prepare, budget] of [[`the ${course} course, ${flagName} on`, { '/config.js': flagOn(flagName) }, undefined, COURSE_BUDGET], [`the ${course} course, everything on`, ALL_FILES, prepareAll, COURSE_ALL_BUDGET]]) {
        const srv = await startServer({ files }), runs = [];
        const loads = async (n) => { for (let i = 0; i < n; i++) { const r = await measureLoad(b, srv.url, JSON.stringify(courseSave), { prepare }); runs.push(r); console.log(`${label}, load ${runs.length}: ${describe(r)}`); } };
        await loads(RUNS);
        const TIMES = ['fcp', 'ready', 'loaded'], overTime = (m) => TIMES.filter((k) => m[k] > budget[k]);
        let cm = medians(runs);
        if (!process.env.PERF_NO_BUDGET && !process.env.PERF_NO_RETRY && overTime(cm).length && Object.keys(budget).every((k) => TIMES.includes(k) || cm[k] <= budget[k])) {
          console.log(`${label}: the median of ${runs.length} loads is over the budget on ${overTime(cm).join(', ')}; ${RUNS} more loads, judged on the median of all`);
          await loads(RUNS); cm = medians(runs);
        }
        srv.close();
        check(runs.every((r) => r.view === 'road' && r.road && !r.pageErrs.length), `${label}: each load ends on the Road, no page errors`, runs.map((r) => [r.view, r.pageErrs]));
        check(runs.every((r) => r.files.some((f) => f.startsWith(dir))), `${label}: it is that course's page load (its modules are fetched)`);
        const early = [...new Set(runs.flatMap((r) => r.files.filter((f) => SCREEN_MODS.includes(f))))];
        check(!early.length, `${label}: none of the course's screens (the puppy's ${SCREEN_FILES.length} and the kitten and rescue courses' ${COURSE_SCREEN_FILES.length}) is fetched before the Road is interactive`, early);
        console.log(`${label}, median of ${runs.length} loads`, JSON.stringify(cm), 'budget', JSON.stringify(budget));
        if (!process.env.PERF_NO_BUDGET) for (const k of Object.keys(budget)) check(cm[k] <= budget[k], `${label}: ${k} ${cm[k]} within the budget of ${budget[k]}`);
      }
    }
  }

  /* A page opened at a screen's address, with screenFirst on (docs/screenfirst.md; January 2027): a returning visitor
     sent to Me or Learn (a link, a reminder) on each course, with the shipped flags (and the course's own) and, on the
     puppy course, with every flag on, against SCREEN_BUDGET, SCREEN_COURSE_BUDGET and SCREEN_ALL_BUDGET (tests/lib/perf-load.js, which has the
     numbers they come from). "ready" is that screen on and answering taps. The first screen is the screen asked for,
     not a loading state, and none of the modules main.js marks { after: true } is fetched before it but Me's sections
     (me-groups, which lays Me out: later(..., { views: ["me"] })). A time over the budget takes a second batch, as above. */
  {
    const CONFIG = fs.readFileSync(path.join(__dirname, '..', 'www', 'config.js'), 'utf8');
    const withFlags = (list) => list.reduce((src, f) => src.replace(new RegExp('^(\\s+' + f + ': )false', 'm'), '$1true'), CONFIG);
    const FLAGS = Object.assign(SI.everyFlagOn(), { screenFirst: true }), prepareAll = (ctx) => SI.installStandIns(ctx, { flags: FLAGS, files: false });
    const SEEN = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', xp: 40 };
    const PUP = Object.assign({}, SEEN, { pup: { name: 'Biscuit', look: 1 } });
    const AFTER = [...fs.readFileSync(path.join(__dirname, '..', 'www', 'js', 'app', 'main.js'), 'utf8').matchAll(/^later\(.*?import\("\.\/([^"]+)"\), \{[^}]*\bafter: true\b[^}]*\}\);$/gm)].map((x) => 'js/app/' + x[1]);
    const ME_GROUPS = 'js/app/features/me-groups/index.js';
    const CASES = [
      ['puppy, the shipped flags, #me', 'me', { '/config.js': withFlags(['screenFirst']) }, undefined, PUP, SCREEN_BUDGET],
      ['puppy, the shipped flags, #learn', 'learn', { '/config.js': withFlags(['screenFirst']) }, undefined, PUP, SCREEN_BUDGET],
      ['kitten, cats on, #me', 'me', { '/config.js': withFlags(['screenFirst', 'cats']) }, undefined, Object.assign({}, SEEN, { species: 'cat', speciesSet: true, pup: { name: 'Mog', look: 1 } }), SCREEN_COURSE_BUDGET],
      ['rescue dog, rescue on, #me', 'me', { '/config.js': withFlags(['screenFirst', 'rescue']) }, undefined, Object.assign({}, SEEN, { track: 'rescue', trackSet: true, pup: { name: 'Rex', look: 1 } }), SCREEN_COURSE_BUDGET],
      ['puppy, every flag on, #me', 'me', { '/config.js': SI.configJs(SI.SERVICES, FLAGS), '/js/cloud.js': SI.cloudStub() }, prepareAll, PUP, SCREEN_ALL_BUDGET]
    ];
    for (const [what, hash, files, prepare, courseSave, budget] of CASES) {
      const label = `screenFirst on, ${what}`;
      const srv = await startServer({ files }), runs = [];
      const loads = async (n) => { for (let i = 0; i < n; i++) { const r = await measureLoad(b, srv.url + '#' + hash, JSON.stringify(courseSave), { prepare }); runs.push(r); console.log(`${label}, load ${runs.length}: ${describe(r).replace('Road interactive', 'screen interactive')}`); } };
      await loads(RUNS);
      const TIMES = ['fcp', 'ready', 'loaded'], overTime = (m) => TIMES.filter((k) => m[k] > budget[k]);
      let sm = medians(runs);
      if (!process.env.PERF_NO_BUDGET && !process.env.PERF_NO_RETRY && overTime(sm).length && Object.keys(budget).every((k) => TIMES.includes(k) || sm[k] <= budget[k])) {
        console.log(`${label}: the median of ${runs.length} loads is over the budget on ${overTime(sm).join(', ')}; ${RUNS} more loads, judged on the median of all`);
        await loads(RUNS); sm = medians(runs);
      }
      srv.close();
      check(runs.every((r) => r.view === hash && !r.waiting && !r.pageErrs.length), `${label}: the first screen is ${hash} itself, not a loading state; no page errors`, runs.map((r) => [r.view, r.waiting, r.pageErrs]));
      const early = [...new Set(runs.flatMap((r) => r.files.filter((f) => AFTER.includes(f) && !(hash === 'me' && f === ME_GROUPS))))];
      check(!early.length, `${label}: none of the modules marked after is fetched before it${hash === 'me' ? ' (but Me\'s sections)' : ''}`, early);
      console.log(`${label}, median of ${runs.length} loads`, JSON.stringify(sm), 'budget', JSON.stringify(budget));
      if (!process.env.PERF_NO_BUDGET) for (const k of Object.keys(budget)) check(sm[k] <= budget[k], `${label}: ${k} ${sm[k]} within the budget of ${budget[k]}`);
    }
  }

  await b.close(); await guard.close();
  check(!guard.attempts.length, 'no connection to an outside host that the stand-ins did not answer, in any load (PostHog included)', guard.attempts);
  check(!outsideLinks.size, 'no page load has a preconnect or prefetch link to an outside host', [...outsideLinks]);
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('perf: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
