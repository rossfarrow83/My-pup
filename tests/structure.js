/* Structure checks for the modular app (docs/ARCHITECTURE.md):
   1. every module in www/js/app loads (the flag-gated ones only with their flag on), and the app starts, with no
      console errors or warnings;
   2. every content item has a stable id and a review status (draft, in_review, approved), reviewer and reviewedAt;
   3. every wording key the code uses exists in content/en/strings.json, and every translation (content/<locale>)
      has every English key and item, with matching placeholders and the plural forms its language needs;
   4. the offline file list (sw.js) and the brand copies are up to date;
   5. the single-file build (dist/single/index.html) works with every network request blocked: it renders and the
      first run can be finished.
   Run with: NODE_PATH=$(npm root -g) node tests/structure.js   (builds dist/single first if esbuild is installed) */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const REPO = path.join(__dirname, '..'), ROOT = path.join(REPO, 'www'), APP = path.join(ROOT, 'js/app');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
const walk = (d, rx) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name), rx) : rx.test(e.name) ? [path.join(d, e.name)] : []));
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');

const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5191, URL = `http://localhost:${PORT}/`;
/* The flag-gated modules: main.js lists them with later(...) and fetches them only when they are wanted (core/lazy.js);
   those ending { after: true } after the first screen. The course's screens are later(...) lines too, ending
   { screen: true }: always wanted (course), after the first screen unless the page load needs them before it. The
   kitten and rescue courses' own screens end { screen: true } as well and load with them, but only on their course's
   page load (catsSpecies.catMode, rescuePage): they are flag-gated lines here (the cats and rescue flags). */
const ALL_LATER_LINES = [...fs.readFileSync(path.join(APP, 'main.js'), 'utf8').matchAll(/^later\(.*?import\("\.\/([^"]+)"\)(?:, (\{.*\}))?\);$/gm)]
  .map((m) => ({ file: 'js/app/' + m[1], when: /^later\((.*?), "\w+", \(\) => import\(/.exec(m[0])[1], after: /\bafter: true\b/.test(m[2] || ''), screen: /\bscreen: true\b/.test(m[2] || ''), css: (/\bcss: "([\w-]+)"/.exec(m[2] || '') || [])[1], media: (/\bmedia: "([^"]+)"/.exec(m[2] || '') || [])[1], flag: (/^later\((?:on\("(\w+)"\)|\(\) => flags\.flag\("(\w+)"\) === true && !catsSpecies\.catMode,)/.exec(m[0]) || []).slice(1).find(Boolean) }));
const courseScreen = (l) => l.screen && l.when === 'course';
/* The kitten and rescue courses' screens: their when(), and their folder. */
const COURSE_SCREENS = { '() => catsSpecies.catMode': 'cats', rescuePage: 'rescue' };
/* What scripts/lazy-files.mjs wrote to core/lazy-files.js (npm run sw). */
const LATER_FILES_NOW = () => { const x = fs.readFileSync(path.join(APP, 'core', 'lazy-files.js'), 'utf8'); return JSON.parse(x.slice(x.indexOf('{'), x.lastIndexOf('}') + 1)); };
const LATER_LINES = ALL_LATER_LINES.filter((l) => !courseScreen(l)), SCREEN_LINES = ALL_LATER_LINES.filter(courseScreen);
const LATER = LATER_LINES.map((l) => l.file), SCREENS = SCREEN_LINES.map((l) => l.file);
/* Flag-gated modules whose flag ships on (true in config.js, as soundEngine: docs/sound.md, and art2: docs/art2.md, on a
   puppy page, the line's when() being on("flag") or the flag and a puppy): fetched as shipped. */
const CONFIG_SRC = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SHIPPED_ON = LATER_LINES.filter((l) => l.flag && new RegExp('^\\s+' + l.flag + ': true,?\\s*$', 'm').test(CONFIG_SRC)).map((l) => l.file);
/* Of those, the ones with a media query (later(..., { media }): wideLayouts' layouts, on a wide or landscape window) are
   not fetched on the phone in portrait these checks use (390 x 844); tests/devices.js checks them where they are. */
const WIDE_ONLY = LATER_LINES.filter((l) => l.media && SHIPPED_ON.includes(l.file));
/* The flag-gated features' stylesheets (later(..., { css: "name" }), core/lazy.js loadCss): fetched only with them. */
const LAZY_CSS = [...new Set(LATER_LINES.map((l) => l.css).filter(Boolean))].map((n) => 'css/' + n + '.css');
/* Those whose flag ships on (onboarding2: docs/onboarding2.md): fetched as shipped. */
const SHIPPED_CSS = [...new Set(LATER_LINES.filter((l) => l.css && SHIPPED_ON.includes(l.file)).map((l) => 'css/' + l.css + '.css'))];
/* The simulation's stylesheet: loaded with the simulation, after the first screen (features/simui/load.js loadSim,
   core/lazy.js loadCss("sim")), in its place in index.html (a <meta name="lazy-css" content="sim">). */
const SIM_CSS = 'css/sim.css';
/* Imported only by flag-gated modules, statically (core/lazy-files.js lists these as their importers' deps) or with
   import() once they run (the kitten trial, replay): every module they reach that main.js's own imports do not, and
   that is not part of the simulation (checked on its own, features/simui/load.js). */
const importsIn = (m, dynamic) => { const f = path.join(ROOT, m); if (!fs.existsSync(f)) return []; const re = dynamic ? /(?:^\s*(?:import|export)\s+(?:[^"'();]*?from\s+)?|\bimport\()\s*["'](\.{1,2}\/[^"']+)["']/gm : /^\s*(?:import|export)\s+(?:[^"'();]*?from\s+)?["'](\.{1,2}\/[^"']+)["']/gm; return [...fs.readFileSync(f, 'utf8').matchAll(re)].map((x) => path.relative(ROOT, path.resolve(path.dirname(f), x[1])).split(path.sep).join('/')); };
const reach = (from, dynamic) => { const seen = new Set(from), todo = [...from]; while (todo.length) for (const d of importsIn(todo.pop(), dynamic)) if (!seen.has(d)) { seen.add(d); todo.push(d); } return seen; };
const UP_FRONT = reach(['js/app/main.js'], false);
/* The course's screens and what only they bring (core/untrusted.js with the hand-over, core/version.js with Me). */
const SCREEN_SET = new Set([...reach(SCREENS, false)].filter((m) => !UP_FRONT.has(m)));
const LATER_DEPS = [...reach(LATER, true)].filter((m) => fs.existsSync(path.join(ROOT, m)) && !LATER.includes(m) && !UP_FRONT.has(m) && !SCREEN_SET.has(m) && !/^js\/app\/features\/(sim|simui)\//.test(m));
const GATED = (m) => LATER.includes(m) || LATER_DEPS.includes(m);
/* What the modules that ship on import, statically (fetched with them) and with import() as well (may be). */
const SHIPPED_DEPS = [...reach(SHIPPED_ON, false)].filter((m) => GATED(m) && !SHIPPED_ON.includes(m));
const SHIPPED_PHONE = SHIPPED_ON.filter((m) => !WIDE_ONLY.some((l) => l.file === m));
const SHIPPED_PHONE_CSS = SHIPPED_CSS.filter((c) => !WIDE_ONLY.some((l) => 'css/' + l.css + '.css' === c));
const SHIPPED_MAY = new Set([...SHIPPED_ON, ...[...reach(SHIPPED_ON, true)].filter(GATED)]);

(async () => {
  /* ---------- 1. Modules load and the app starts cleanly ---------- */
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();
  const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
  {
    /* sim2 is on by default (www/config.js); switched off here, so the old trial's modules run and the simulation's
       stay unfetched, as for a deployer who sets sim2: false. */
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + '\nwindow.TR_CONFIG.flags.sim2 = false;' }));
    const p = await ctx.newPage(); require('./lib/ready')(p);
    const logs = [];
    p.on('pageerror', (e) => logs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Failed to load resource|ERR_|fonts/.test(m.text())) logs.push(m.type() + ': ' + m.text()); });
    const loaded = new Set();
    p.on('request', (r) => { const u = r.url(); if (u.startsWith(URL)) loaded.add(u.slice(URL.length).split('?')[0]); });
    await p.goto(URL);
    check(await p.evaluate(() => window.TR && window.TR.ready === true), 'the app starts (window.TR.ready)');
    const modules = walk(APP, /\.js$/).map(rel);
    /* The simulation (features/sim, features/simui) loads only when the sim2 flag is on (features/simui/load.js): checked
       in 1b. Its loader and the save migration (core/state.js uses it) always load. */
    const LAZY = (m) => /^js\/app\/features\/(sim|simui)\//.test(m) && !['js/app/features/simui/load.js', 'js/app/features/sim/migrate.js'].includes(m);
    const missing = modules.filter((m) => !LAZY(m) && !GATED(m) && !loaded.has(m));
    check(missing.length === 0, `every module in www/js/app is loaded from main.js (${modules.filter((m) => !LAZY(m) && !GATED(m)).length} modules; ${LATER.length} more only with their flags on)`, missing);
    check(modules.filter(LAZY).every((m) => !loaded.has(m)), 'with sim2 off, no simulation module is fetched', modules.filter((m) => LAZY(m) && loaded.has(m)));
    check(LATER.length > 20 && modules.filter((m) => GATED(m) && !SHIPPED_MAY.has(m)).every((m) => !loaded.has(m)), `with their flags off (as shipped), no flag-gated module is fetched (${SHIPPED_ON.length} ship on, with ${SHIPPED_DEPS.length} modules they import)`, modules.filter((m) => GATED(m) && !SHIPPED_MAY.has(m) && loaded.has(m)));
    check(SHIPPED_ON.length >= 5 && [...SHIPPED_PHONE, ...SHIPPED_DEPS].every((m) => loaded.has(m)), 'the flag-gated modules whose flag ships on, and what they import, are fetched', [...SHIPPED_PHONE, ...SHIPPED_DEPS].filter((m) => !loaded.has(m)));
    check(WIDE_ONLY.length >= 1 && WIDE_ONLY.every((l) => !loaded.has(l.file) && !loaded.has('css/' + l.css + '.css')), `those for wide or landscape windows only (${WIDE_ONLY.map((l) => l.file).join(', ')}) are not fetched on a phone in portrait`, WIDE_ONLY.filter((l) => loaded.has(l.file)).map((l) => l.file));
    check(LAZY_CSS.length >= 14 && LAZY_CSS.filter((c) => !SHIPPED_CSS.includes(c)).every((c) => !loaded.has(c)), `with their flags off, none of the ${LAZY_CSS.length - SHIPPED_CSS.length} flag-gated features' stylesheets is fetched (${SHIPPED_CSS.length} ship on)`, LAZY_CSS.filter((c) => !SHIPPED_CSS.includes(c) && loaded.has(c)));
    check(SHIPPED_PHONE_CSS.length >= 1 && SHIPPED_PHONE_CSS.every((c) => loaded.has(c)), `the stylesheets of the flags that ship on are fetched (${SHIPPED_PHONE_CSS.join(', ')})`, SHIPPED_PHONE_CSS.filter((c) => !loaded.has(c)));
    check(!loaded.has(SIM_CSS), 'with sim2 off, the simulation\'s stylesheet is not fetched');
    /* Every module the first screen needs is imported by main.js itself (a bare import line where nothing else needs it
       there), so all of them are fetched as soon as main.js arrives, not a round trip or more later (tests/perf.js). */
    const importsOf = (f) => [...fs.readFileSync(f, 'utf8').matchAll(/^\s*import\s+(?:[^"'();]*?from\s+)?["']([^"']+)["']/gm)].map((m) => rel(path.resolve(path.dirname(f), m[1])));
    const direct = new Set(importsOf(path.join(APP, 'main.js'))), deep = new Set(), todo = [...direct];
    while (todo.length) { const m = todo.pop(); for (const d of importsOf(path.join(ROOT, m))) if (!direct.has(d) && !deep.has(d)) { deep.add(d); todo.push(d); } }
    check(deep.size === 0, `every module loaded up front is imported by main.js itself (${direct.size}), so all are fetched in one round trip`, [...deep]);
    // visit every view, in two states, so every view function runs at least once
    const views = await p.evaluate(() => Object.keys(TR.VIEWS));
    for (const v of views) await p.evaluate((v) => { TR.S.view = v; TR.render(); }, v);
    await p.evaluate(() => { const S = TR.S; S.onboard.done = true; S.breed = TR.BREEDS[0].id; S.match.done = true; for (let n = 1; n <= 12; n++) S.learn.done[n] = true; S.test.mc.passed = S.test.hz.passed = S.test.rd.passed = true; S.road.trialDone = true; });
    for (const v of views) await p.evaluate((v) => { TR.S.view = v; TR.render(); }, v);
    for (let n = 1; n <= 12; n++) for (let c = 0; c < 7; c++) await p.evaluate(([n, c]) => { const S = TR.S; S.view = 'learn'; S.learn.open = n; S.learn.card = c; TR.render(); }, [n, c]);
    check(logs.length === 0, `no console errors or warnings (including missing wording) across ${views.length} views and 84 lesson cards`, logs);
    check(await p.evaluate(() => ['S', 'go', 'render', 'save', 'BREEDS', 'PACE', 'bankQ', 'allPassed', 'BANK', 'STOPS'].every((k) => k in window && window[k] === window.TR[k])), 'test hooks: window aliases match window.TR');
    check(await p.evaluate(() => { const before = TR.S; const copy = Object.assign({}, before); window.S = copy; const ok = TR.S === copy; TR.S = before; return ok && window.S === before; }), 'writing window.S or TR.S replaces the state through setS');
    await ctx.close();
  }
  /* ---------- 1b. As shipped (sim2 on by default), the simulation modules load too, and every view still renders cleanly ---------- */
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    check(/\bsim2: true\b/.test(CONFIG), 'www/config.js ships with sim2 on (the simulation is the default trial)');
    const p = await ctx.newPage(); require('./lib/ready')(p);
    const logs = [], loaded = new Set();
    p.on('pageerror', (e) => logs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Failed to load resource|ERR_|fonts/.test(m.text())) logs.push(m.type() + ': ' + m.text()); });
    p.on('request', (r) => { const u = r.url(); if (u.startsWith(URL)) loaded.add(u.slice(URL.length).split('?')[0]); });
    await p.goto(URL);
    check(await p.evaluate(() => window.TR && window.TR.ready === true && TR.interactive === true && TR.simLoadedOk === true), 'sim2 on: the app starts, and the simulation loads after the first screen');
    /* simui/load.js hints every module of the simulation at once (SIM_FILES), so its import tree is one round trip. */
    const simFiles = (await p.evaluate(() => TR.SIM_FILES)).map((f) => 'js/app/' + f.slice(2));
    const simAll = walk(path.join(APP, 'features/sim'), /\.js$/).concat(walk(path.join(APP, 'features/simui'), /\.js$/)).map(rel)
      .filter((m) => !['simui/load.js', 'simui/skills.js', 'sim/migrate.js', 'sim/evidence-ids.js'].some((x) => m.endsWith('/features/' + x)));
    check(simAll.length > 30 && simAll.every((m) => simFiles.includes(m)) && simFiles.every((m) => simAll.includes(m)), `simui/load.js SIM_FILES lists every module of the simulation (${simAll.length})`, { missing: simAll.filter((m) => !simFiles.includes(m)), extra: simFiles.filter((m) => !simAll.includes(m)) });
    /* ... and what it imports from outside them that is not loaded up front (live/sync.js, flag-gated: SIM_ALSO). */
    const simAlso = (await p.evaluate(() => TR.SIM_ALSO)).map((f) => 'js/app/' + f.slice(2));
    /* (the course's screens it imports have run before it: core/lazy.js laterLoaded) */
    const simOut = [...reach(simFiles, false)].filter((m) => !UP_FRONT.has(m) && !SCREEN_SET.has(m) && !simFiles.includes(m) && !/^js\/app\/features\/(sim|simui)\//.test(m));
    check(simAlso.length > 0 && simOut.every((m) => simAlso.includes(m)) && simAlso.every((m) => simOut.includes(m) && loaded.has(m)), `simui/load.js SIM_ALSO lists what the simulation imports that is not loaded up front nor with the course's screens (${simAlso.join(', ')}), and it loads with it`, { simOut, simAlso });
    const modules = walk(APP, /\.js$/).map(rel), missing = modules.filter((m) => !GATED(m) && !loaded.has(m));
    check(missing.length === 0, `sim2 on: every module in www/js/app but the flag-gated ones is loaded (${modules.length - modules.filter(GATED).length} modules)`, missing);
    /* Its stylesheet comes with it, once, in its place in the cascade (right after its <meta name="lazy-css">). */
    const simSheet = await p.evaluate(() => [...document.querySelectorAll('link[data-css="sim"]')].map((l) => [l.previousElementSibling && l.previousElementSibling.getAttribute('content'), !!l.sheet, l.nextElementSibling && l.nextElementSibling.outerHTML.slice(0, 40)]));
    check(loaded.has(SIM_CSS) && simSheet.length === 1 && simSheet[0][0] === 'sim' && simSheet[0][1], 'sim2 on: the simulation\'s stylesheet loads with it, once, in its place', simSheet);
    const views = await p.evaluate(() => Object.keys(TR.VIEWS));
    for (const v of views) await p.evaluate((v) => { TR.S.view = v; TR.render(); }, v);
    await p.evaluate(() => { const S = TR.S; S.onboard.done = true; S.breed = TR.BREEDS[0].id; S.match.done = true; for (let n = 1; n <= 12; n++) S.learn.done[n] = true; S.test.mc.passed = S.test.hz.passed = S.test.rd.passed = true; S.road.trialDone = true; });
    for (const v of views) await p.evaluate((v) => { TR.S.view = v; TR.render(); }, v);
    check(logs.length === 0, `sim2 on: no console errors or warnings across ${views.length} views`, logs);
    await ctx.close();
  }

  /* ---------- 1c. Every flag on: the flag-gated modules load too (the kitten course's on a kitten page load), the app
     starts and every view renders cleanly ---------- */
  {
    const all = {};
    for (const m of CONFIG.slice(CONFIG.indexOf('flags: {')).matchAll(/^\s+(\w+): (true|false),?$/gm)) all[m[1]] = true;
    const loaded = new Set();
    /* a puppy, a kitten, and the adult rescue dog course (features/rescue/week.js and trial.js load only there) */
    for (const course of ['dog', 'cat', 'rescue']) {
      const species = course === 'cat' ? 'cat' : 'dog';
      const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
      await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(all)});\nwindow.TR_CONFIG.statusText = "A test notice.";\nwindow.TR_CONFIG.signupMode = "invite";` }));   /* the status banner loads only with a notice; invite-only sign-up only with accounts too */
      if (species === 'cat') await ctx.addInitScript(() => { if (!localStorage.getItem('trialrun.v1')) localStorage.setItem('trialrun.v1', JSON.stringify({ v: 1, species: 'cat', speciesSet: true })); });
      if (course === 'rescue') await ctx.addInitScript(() => { if (!localStorage.getItem('trialrun.v1')) localStorage.setItem('trialrun.v1', JSON.stringify({ v: 1, track: 'rescue' })); });
      const p = await ctx.newPage(); require('./lib/ready')(p);
      const logs = [];
      p.on('pageerror', (e) => logs.push('PAGEERR ' + e.message));
      p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Failed to load resource|ERR_|fonts/.test(m.text())) logs.push(m.type() + ': ' + m.text()); });
      p.on('request', (r) => { const u = r.url(); if (u.startsWith(URL)) loaded.add(u.slice(URL.length).split('?')[0]); });
      await p.goto(URL);
      check(await p.evaluate((sp) => window.TR && window.TR.ready === true && TR.speciesNow() === sp && TR.catMode === (sp === 'cat'), species), `every flag on (${Object.keys(all).length}), ${course === 'cat' ? 'a kitten' : course === 'rescue' ? 'the rescue course' : 'a puppy'}: the app starts`);
      /* the puppy course turned on its side, so the layouts for wide windows come in too (features/devices/watch.js),
         then opened out to a tablet's width, so the game's bigger room does (features/bigroom/watch.js) */
      if (course === 'dog') { await p.setViewportSize({ width: 844, height: 390 }); await p.waitForFunction(() => !!TR.wideLoaded, null, { timeout: 10000 }); await p.evaluate(() => TR.wideLoaded); }
      if (course === 'dog') { await p.setViewportSize({ width: 1024, height: 768 }); await p.waitForFunction(() => !!TR.bigRoomLoaded, null, { timeout: 10000 }); await p.evaluate(() => TR.bigRoomLoaded); await p.setViewportSize({ width: 844, height: 390 }); }
      const views = await p.evaluate(() => Object.keys(TR.VIEWS));
      for (const v of views) await p.evaluate((v) => { TR.S.view = v; TR.render(); }, v);
      check(logs.length === 0, `every flag on, ${course === 'cat' ? 'a kitten' : course === 'rescue' ? 'the rescue course' : 'a puppy'}: no console errors or warnings across ${views.length} views`, logs);
      /* Each feature's stylesheet is in the page once, in its place in the cascade (right after its <meta name="lazy-css">) */
      const placed = await p.evaluate(() => [...document.querySelectorAll('link[data-css]')].map((l) => [l.dataset.css, l.previousElementSibling && l.previousElementSibling.getAttribute('content'), !!l.sheet, document.querySelectorAll(`link[data-css="${l.dataset.css}"]`).length]));
      check(placed.length > 0 && placed.every(([n, before, sheet, count]) => n === before && sheet && count === 1), `every flag on, ${course}: the features' stylesheets (${placed.length}) are loaded once each, in their places in the cascade`, placed);
      await ctx.close();
    }
    /* Fallbacks: fetched only when what they stand in for is off or fails, so never with every flag on (the stand-in
       puppy drawing, pupanim/art.js loadStandin, with art2 off or its art failing: tests/artpolish.js). */
    const FALLBACK = ['js/app/features/pupanim/art/standin.js'];
    /* Gated on a setting and on accounts being set up (www/config.js supabaseUrl), not on a flag: invite-only sign-up
       (signupMode "invite"; tests/signup.js loads it with a stand-in TRCloud). Not fetched here, where accounts are off. */
    const NOT_A_FLAG = ['js/app/features/signup/index.js'];
    const gated = walk(APP, /\.js$/).map(rel).filter(GATED).filter((m) => !FALLBACK.includes(m) && !NOT_A_FLAG.includes(m));
    check(gated.every((m) => loaded.has(m)), `every flag on: all ${gated.length} flag-gated modules are loaded`, gated.filter((m) => !loaded.has(m)));
    check(FALLBACK.every((m) => !loaded.has(m)), `every flag on: the fallbacks (${FALLBACK.length}) are not fetched`, FALLBACK.filter((m) => loaded.has(m)));
    check(NOT_A_FLAG.every((m) => !loaded.has(m)), `every flag on, accounts off: invite-only sign-up is not fetched`, NOT_A_FLAG.filter((m) => loaded.has(m)));
    check(LAZY_CSS.every((c) => loaded.has(c)), `every flag on: all ${LAZY_CSS.length} flag-gated stylesheets are loaded`, LAZY_CSS.filter((c) => !loaded.has(c)));
  }

  /* ---------- 1d. Lazy loading, without a browser (core/lazy.js) ---------- */
  {
    const importsOf = (f) => [...fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/^\s*(?:import|export)\s+(?:[^"'();]*?from\s+)?["'](\.{1,2}\/[^"']+)["']/gm)].map((m) => path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1])));
    const tree = (start) => { const seen = new Set(), todo = [start]; while (todo.length) { const f = todo.pop(); if (seen.has(f)) continue; seen.add(f); todo.push(...importsOf(f)); } return seen; };
    check(LATER_LINES.length > 60 && ALL_LATER_LINES.length === (fs.readFileSync(path.join(APP, 'main.js'), 'utf8').match(/^later\(/gm) || []).length, `every later(...) line in main.js is read (${ALL_LATER_LINES.length}: ${LATER_LINES.length} flag-gated, ${LATER_LINES.filter((l) => l.after).length} of them after the first screen, and ${SCREEN_LINES.length} of the course's screens)`);
    /* The course's screens (main.js later(..., { screen: true })): none is imported by a module that always loads, or
       it would load before the first screen anyway; they come before every other later(...) line (core/lazy.js runs
       them first when they load before the first screen); each is always wanted; and what only they import is not
       left out of the offline list. */
    const main = fs.readFileSync(path.join(APP, 'main.js'), 'utf8');
    const upFrontScreens = SCREENS.filter((m) => UP_FRONT.has(m));
    check(SCREENS.length >= 20 && !upFrontScreens.length, `no module loaded up front imports one of the course's ${SCREENS.length} screens`, upFrontScreens);
    check(ALL_LATER_LINES.findIndex((l) => !courseScreen(l)) > ALL_LATER_LINES.findLastIndex(courseScreen) && [...main.matchAll(/^later\(course, "\w+", \(\) => import\("[^"]+"\), \{ screen: true \}\);$/gm)].length === SCREENS.length && /^const course = \(\) => true;$/m.test(main) && ALL_LATER_LINES.filter((l) => l.screen).every((l) => courseScreen(l) || COURSE_SCREENS[l.when]),
      'the course\'s screens are the first later(...) lines in main.js, each always wanted (course)');
    /* The kitten and rescue courses' screens ({ screen: true } too, docs/code-notes.md "The course's screens"): wanted
       only on their course's page load, and every module wanted before the first screen then reaches the screens through
       features/screens-ext.js, never by importing one, so none brings them in before the Road (core/lazy-files.js
       screens, which scripts/lazy-files.mjs sets for such a line; tests/perf.js measures those page loads). */
    const other = ALL_LATER_LINES.filter((l) => l.screen && !courseScreen(l));
    check(other.length >= 5 && other.every((l) => COURSE_SCREENS[l.when] && l.file.startsWith('js/app/features/' + COURSE_SCREENS[l.when] + '/')), `the kitten and rescue courses' ${other.length} screens are wanted only on their course's page load`, other.map((l) => l.file + ' ' + l.when));
    const pulled = Object.entries(LATER_FILES_NOW()).filter(([, x]) => x.screens).map(([f]) => f);
    check(!pulled.length, 'no module wanted before the first screen, on any course\'s page load, imports one of the screens (core/lazy-files.js)', pulled);
    /* A module needed for the first screen must not import one that loads after it: that would run it early anyway. */
    const afterFiles = LATER_LINES.filter((l) => l.after).map((l) => l.file);
    const early = LATER_LINES.filter((l) => !l.after).flatMap((l) => [...tree(l.file)].filter((f) => afterFiles.includes(f)).map((f) => l.file + ' -> ' + f));
    check(!early.length, 'no module loaded before the first screen imports one marked { after: true }', early);
    /* A module that always loads must not import a flag-gated one, or it is fetched with its flag off (the prep circles'
       shared state is in features/circles-state.js, the kitten drawings reach cats/species.js through catArt). */
    /* Every stylesheet is linked from index.html or is a flag-gated feature's (a <meta name="lazy-css"> in its place
       there, and a later(..., { css }) line that loads it); none is both, and every one is in the offline list. */
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const linked = [...html.matchAll(/<link rel="stylesheet" href="(css\/[\w-]+\.css)">/g)].map((x) => x[1]);
    const slots = [...html.matchAll(/<meta name="lazy-css" content="([\w-]+)">/g)].map((x) => 'css/' + x[1] + '.css');
    const sheets = walk(path.join(ROOT, 'css'), /\.css$/).map(rel), sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const PLACED = LAZY_CSS.concat([SIM_CSS]);
    check(sheets.every((c) => linked.includes(c) !== PLACED.includes(c)) && PLACED.every((c) => sheets.includes(c)) && slots.length === PLACED.length && slots.every((c) => PLACED.includes(c)) && sheets.every((c) => sw.includes('"' + c + '"')),
      `every stylesheet is linked from index.html (${linked.length}) or loaded with its feature (${LAZY_CSS.length}) or the simulation from its place there, and all are in the offline list`, { notPlaced: sheets.filter((c) => linked.includes(c) === PLACED.includes(c)), slots, PLACED });
    check(/loadCss\("sim"\)/.test(fs.readFileSync(path.join(APP, 'features/simui/load.js'), 'utf8')), 'features/simui/load.js loads the simulation\'s stylesheet with it');
    const upFrontGated = [...UP_FRONT].filter(GATED);
    check(!upFrontGated.length && !UP_FRONT.has('js/app/features/circles.js') && !UP_FRONT.has('js/app/features/cats/drawing.js'), 'no module loaded up front imports a flag-gated one (prep circles and the kitten drawings included)', upFrontGated);
  }

  /* ---------- 2. Content items: id and review status ---------- */
  const STATUSES = ['draft', 'in_review', 'approved'];
  const contentFiles = walk(path.join(ROOT, 'content'), /\.json$/);
  let items = 0;
  const bad = [];
  for (const f of contentFiles) {
    const d = JSON.parse(fs.readFileSync(f, 'utf8')), name = rel(f);
    if (/\/(strings(-[\w-]+)?|meta)\.json$/.test(name)) continue;
    if (!Array.isArray(d.items)) { bad.push(name + ': no items list'); continue; }
    const ids = new Set();
    const one = (it, where) => {
      items++;
      if (typeof it.id !== 'string' && typeof it.id !== 'number') bad.push(where + ': no id');
      if (!STATUSES.includes(it.status)) bad.push(where + ': status ' + it.status);
      if (typeof it.reviewer !== 'string' || typeof it.reviewedAt !== 'string') bad.push(where + ': reviewer or reviewedAt missing');
    };
    for (const it of d.items) { one(it, name + '#' + it.id); if (ids.has(it.id)) bad.push(name + ': duplicate id ' + it.id); ids.add(it.id); }
    // nested items with ids (cards, rules, options...) carry the same fields
    const nested = (o, where, depth) => { if (Array.isArray(o)) return o.forEach((x) => nested(x, where, depth)); if (o && typeof o === 'object') { if ('id' in o && depth > 0) one(o, where + '>' + o.id); for (const k of Object.keys(o)) nested(o[k], where, depth + 1); } };
    for (const it of d.items) for (const k of Object.keys(it)) nested(it[k], name + '#' + it.id, 1);
    for (const k of Object.keys(d)) if (k !== 'items') nested(d[k], name, 1);
  }
  check(bad.length === 0, `every content item has an id, a review status, reviewer and reviewedAt (${items} items in ${contentFiles.length - 2} files)`, bad);

  /* ---------- 3. Wording keys used in code exist ---------- */
  // strings.json plus any strings-<name>.json a workstream added with addStrings(name)
  const strings = Object.assign({}, ...fs.readdirSync(path.join(ROOT, 'content/en')).filter((f) => /^strings(-[\w-]+)?\.json$/.test(f)).sort().map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en', f), 'utf8'))));
  const used = new Set(), prefixes = new Set();
  // the app, ask.js, the partner portal page (www/partners/) and the launch kit's part of join.html (www/js/launch/), which use the same wording files
  const sources = walk(APP, /\.js$/).concat([path.join(ROOT, 'js/ask.js')], fs.existsSync(path.join(ROOT, 'partners')) ? walk(path.join(ROOT, 'partners'), /\.js$/) : [],
    fs.existsSync(path.join(ROOT, 'js/launch')) ? walk(path.join(ROOT, 'js/launch'), /\.js$/) : []);
  for (const f of sources) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\b(?:t|L)\("([a-z][\w-]*(?:\.[\w-]+)+)"/g)) used.add(m[1]);
    for (const m of src.matchAll(/\bt\("([a-z][\w.-]*\.)"\s*\+/g)) prefixes.add(m[1]);
  }
  /* status.html's wording, which js/status.js swaps in by its data-s attributes (docs/status.md) */
  for (const m of fs.readFileSync(path.join(ROOT, 'status.html'), 'utf8').matchAll(/data-s="([a-z][\w.-]+)"/g)) used.add(m[1]);
  const cloudSrc = fs.readFileSync(path.join(ROOT, 'js/cloud.js'), 'utf8');
  const codes = [...cloudSrc.slice(cloudSrc.indexOf('var MESSAGES = {')).split('\n  };')[0].matchAll(/\n\s+(\w+): "/g)].map((m) => 'cloud.error.' + m[1]);
  codes.forEach((k) => used.add(k));
  const lost = [...used].filter((k) => !(k in strings));
  check(lost.length === 0, `every wording key used in code is in content/en/strings.json (${used.size} keys)`, lost);
  const lostPrefix = [...prefixes].filter((p) => !Object.keys(strings).some((k) => k.startsWith(p)));
  check(lostPrefix.length === 0, 'every built key (t("prefix." + id)) has wording under its prefix', lostPrefix);
  const unused = Object.keys(strings).filter((k) => !used.has(k) && ![...prefixes].some((p) => k.startsWith(p)));
  check(unused.length === 0, 'no wording in strings.json is left unused', unused);
  // kitten versions of interface wording (cats.over.<key>, features/cats/species.js) replace a key that exists
  const staleOver = Object.keys(strings).filter((k) => k.startsWith('cats.over.') && !(k.slice(10) in strings));
  check(staleOver.length === 0, 'every kitten version of a wording key (cats.over.<key>) replaces a key that exists', staleOver);
  // plural keys are objects of forms ({ one, other }); every form is checked like a plain string
  const forms = Object.entries(strings).flatMap(([k, v]) => (v && typeof v === 'object' ? Object.entries(v).map(([f, x]) => [k + '#' + f, x]) : [[k, v]]));
  const braces = forms.filter(([, v]) => typeof v !== 'string' || /\{(?!\w+\})|(^|[^}\w])\}/.test(v.replace(/\{\w+\}/g, '')));
  check(braces.length === 0, 'no stray { or } in wording (placeholders are {name})', braces);
  const plurals = Object.entries(strings).filter(([, v]) => v && typeof v === 'object');
  const badPlurals = plurals.filter(([, v]) => typeof v.other !== 'string' || Object.keys(v).some((f) => !['zero', 'one', 'two', 'few', 'many', 'other'].includes(f)));
  check(badPlurals.length === 0, `plural wording has an "other" form and only Intl.PluralRules categories (${plurals.length} plural keys)`, badPlurals);

  /* ---------- 3b. Translations (www/content/<locale>/) are complete and match English ---------- */
  // Every key and every content item in English is translated, with the same placeholders, the same spaces at the
  // ends (pieces are joined), the plural forms the language needs, and the same item ids (core/content.js overlay).
  // Pages outside the app that load English wording only are not translated: the partner portal (www/partners/).
  const ENGLISH_ONLY = /^portal\./;
  // Content not translated yet, per locale (listed in the check's output, and in docs/i18n/glossary-<locale>.md). None
  // since December 2026: the public website's wording (site.json) has German and Welsh drafts, though its pages are
  // still made in English only (docs/site.md). Missing texts inside files: npm run i18n:gaps (docs/i18n/translation-gaps.md).
  const NOT_YET = {};
  const locales = fs.readdirSync(path.join(ROOT, 'content'), { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== 'en').map((e) => e.name).sort();
  const holes = (v) => new Set([...String(v).matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
  const ends = (v) => [/^\s*/.exec(v)[0], /\s*$/.exec(v)[0]].join('|');
  // Lists of plain values (gates, keywords...) are taken from a translation only when they have the same length.
  const lists = (a, b, where, out) => { if (Array.isArray(a)) { if (a.length && a.every((x) => x === null || typeof x !== 'object')) { if (!Array.isArray(b) || b.length !== a.length) out.push(where + ' has ' + (Array.isArray(b) ? b.length : 'no') + ' entries, English ' + a.length); return; } const byId = a.length && a[0] && typeof a[0] === 'object' && 'id' in a[0]; a.forEach((x, i) => lists(x, Array.isArray(b) ? (byId ? b.find((y) => y && y.id === x.id) : b[i]) : undefined, where + (byId ? '>' + x.id : '[' + i + ']'), out)); } else if (a && typeof a === 'object' && b && typeof b === 'object') for (const k of Object.keys(a)) lists(a[k], b[k], where + '.' + k, out); };
  const idsOf = (o, out = new Set(), where = '') => { if (Array.isArray(o)) o.forEach((x) => idsOf(x, out, where)); else if (o && typeof o === 'object') { if ('id' in o) { where += '>' + o.id; out.add(where); } for (const k of Object.keys(o)) idsOf(o[k], out, where); } return out; };
  for (const loc of locales) {
    const dir = path.join(ROOT, 'content', loc), probs = [];
    const meta = fs.existsSync(path.join(dir, 'meta.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')) : null;
    if (!meta || meta.id !== loc) probs.push('meta.json missing or its id is not ' + loc);
    const cats = new Intl.PluralRules(loc).resolvedOptions().pluralCategories;
    let keys = 0, files = 0; const later = [];
    for (const f of fs.readdirSync(path.join(ROOT, 'content/en')).filter((f) => f.endsWith('.json')).sort()) {
      if (f === 'meta.json') continue;
      const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en', f), 'utf8'));
      if (NOT_YET[loc] && NOT_YET[loc].test(f)) { later.push(f); continue; }
      if (!fs.existsSync(path.join(dir, f))) { probs.push(f + ' is not translated'); continue; }
      const tr = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      files++;
      if (/^strings(-[\w-]+)?\.json$/.test(f)) {
        for (const k of Object.keys(tr)) if (!(k in en)) probs.push(f + ': ' + k + ' is not in English');
        for (const [k, v] of Object.entries(en)) {
          if (ENGLISH_ONLY.test(k)) continue;
          keys++;
          const x = tr[k];
          if (x === undefined) { probs.push(f + ': ' + k + ' is missing'); continue; }
          const plural = v && typeof v === 'object';
          if (plural !== !!(x && typeof x === 'object')) { probs.push(f + ': ' + k + (plural ? ' needs plural forms' : ' should be one string')); continue; }
          if (plural) {
            const want = new Set(Object.values(v).flatMap((s) => [...holes(s)])), got = new Set(Object.values(x).flatMap((s) => [...holes(s)]));
            const lack = cats.filter((c) => typeof x[c] !== 'string'), extra = Object.keys(x).filter((c) => !cats.includes(c));
            if (lack.length || extra.length) probs.push(f + ': ' + k + ' plural forms for ' + loc + ' are ' + cats.join(', ') + (lack.length ? ' (missing ' + lack + ')' : '') + (extra.length ? ' (not used: ' + extra + ')' : ''));
            for (const h of got) if (!want.has(h)) probs.push(f + ': ' + k + ' has {' + h + '}, which English does not');
            for (const h of want) if (h !== 'count' && !got.has(h)) probs.push(f + ': ' + k + ' drops {' + h + '}');
            for (const c of Object.keys(x)) if (ends(x[c]) !== ends(v.other)) probs.push(f + ': ' + k + '#' + c + ' starts or ends with different spaces');
          } else {
            const a = [...holes(v)].sort().join(), b = [...holes(x)].sort().join();
            if (a !== b) probs.push(f + ': ' + k + ' placeholders {' + b + '} instead of {' + a + '}');
            if (typeof v === 'string' && ends(v) !== ends(x)) probs.push(f + ': ' + k + ' starts or ends with different spaces');
          }
        }
      } else {
        const body = (d) => Object.fromEntries(Object.entries(d).filter(([k]) => !['type', 'version', 'about'].includes(k)));
        const a = idsOf(body(en)), b = idsOf(body(tr));
        for (const id of a) if (!b.has(id)) probs.push(f + ': item ' + id + ' is missing');
        for (const id of b) if (!a.has(id)) probs.push(f + ': item ' + id + ' is not in English');
        keys += a.size;
        lists(body(en), body(tr), f.replace('.json', ''), probs);
      }
    }
    check(probs.length === 0, `${loc}: every English wording key and content item is translated, with matching placeholders and plural forms (${files} files, ${keys} keys and items${later.length ? '; not translated yet: ' + later.join(', ') : ''})`, probs);

    // The simulation's wording: content/<locale>/sim/<file>.json holds only the text fields (features/sim/data.js)
    const sim = await import(require('url').pathToFileURL(path.join(ROOT, 'js/app/features/sim/data.js')).href);
    const sprobs = []; let texts = 0;
    const isText = (k, v) => sim.SIM_TEXT_KEYS.has(k) && typeof v === 'string' && (k !== 'value' || /\s/.test(v));
    const walk = (a, b, k, where) => {
      if (typeof a === 'string') { if (!isText(k, a)) return; texts++; if (typeof b !== 'string' || !b.trim()) sprobs.push(where + ' is missing'); else if ([...holes(a)].sort().join() !== [...holes(b)].sort().join()) sprobs.push(where + ' placeholders differ'); return; }
      if (Array.isArray(a)) { const byId = a.length && a.every((x) => x && typeof x === 'object' && 'id' in x); a.forEach((x, i) => walk(x, Array.isArray(b) ? (byId ? b.find((y) => y && y.id === x.id) : b[i]) : undefined, k, where + (byId ? '>' + x.id : '[' + i + ']'))); return; }
      if (a && typeof a === 'object') for (const kk of Object.keys(a)) if (!['about', 'note', 'sources'].includes(kk)) walk(a[kk], b && typeof b === 'object' ? b[kk] : undefined, kk, where + '.' + kk);
    };
    // and nothing else: no numbers or rules (they always come from the English)
    const rules = (b, where) => { if (Array.isArray(b)) b.forEach((x, i) => rules(x, where + '[' + i + ']')); else if (b && typeof b === 'object') for (const [kk, v] of Object.entries(b)) { if (v && typeof v === 'object') rules(v, where + '.' + kk); else if (v !== null && !['id', 'type', 'about', 'status', 'reviewer', 'reviewedAt'].includes(kk) && !sim.SIM_TEXT_KEYS.has(kk)) sprobs.push(where + '.' + kk + ' is not wording'); } };
    for (const f of sim.SIM_TEXT_FILES) {
      const file = path.join(dir, 'sim', f + '.json');
      if (!fs.existsSync(file)) { sprobs.push('sim/' + f + '.json is not translated'); continue; }
      const tr = JSON.parse(fs.readFileSync(file, 'utf8'));
      walk(JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/sim', f + '.json'), 'utf8')), tr, '', 'sim/' + f);
      rules(tr, 'sim/' + f);
    }
    check(sprobs.length === 0, `${loc}: the simulation's wording is translated (${texts} texts in content/${loc}/sim/), with matching placeholders and no numbers or rules`, sprobs);
    // The realistic kitten trial's wording (features/kitsim, kitSim flag): content/<locale>/kitsim/<file>.json, the same rules
    const kit = await import(require('url').pathToFileURL(path.join(ROOT, 'js/app/features/kitsim/data.js')).href);
    const kprobs = sprobs.length, ktexts = texts;
    for (const f of kit.KITSIM_TEXT_FILES) {
      const file = path.join(dir, 'kitsim', f + '.json');
      if (!fs.existsSync(file)) { sprobs.push('kitsim/' + f + '.json is not translated'); continue; }
      const tr = JSON.parse(fs.readFileSync(file, 'utf8'));
      walk(JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/kitsim', f + '.json'), 'utf8')), tr, '', 'kitsim/' + f);
      rules(tr, 'kitsim/' + f);
    }
    check(sprobs.length === kprobs, `${loc}: the realistic kitten trial's wording is translated (${texts - ktexts} texts in content/${loc}/kitsim/), with matching placeholders and no numbers or rules`, sprobs.slice(kprobs));
    // The life events in the puppy simulation (features/lifeevents, lifeEvents flag): content/<locale>/lifeevents/scenarios.json, the same rules
    const lprobs = sprobs.length, ltexts = texts;
    {
      const file = path.join(dir, 'lifeevents', 'scenarios.json');
      if (!fs.existsSync(file)) sprobs.push('lifeevents/scenarios.json is not translated');
      else {
        const tr = JSON.parse(fs.readFileSync(file, 'utf8'));
        walk(JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/lifeevents/scenarios.json'), 'utf8')), tr, '', 'lifeevents/scenarios');
        rules(tr, 'lifeevents/scenarios');
      }
    }
    check(sprobs.length === lprobs, `${loc}: the life events' wording is translated (${texts - ltexts} texts in content/${loc}/lifeevents/), with matching placeholders and no numbers or rules`, sprobs.slice(lprobs));
    // The three more life events (lifeEvents2 flag): content/<locale>/lifeevents/scenarios2.json, the same rules
    const l2probs = sprobs.length, l2texts = texts;
    {
      const file = path.join(dir, 'lifeevents', 'scenarios2.json');
      if (!fs.existsSync(file)) sprobs.push('lifeevents/scenarios2.json is not translated');
      else {
        const tr = JSON.parse(fs.readFileSync(file, 'utf8'));
        walk(JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/lifeevents/scenarios2.json'), 'utf8')), tr, '', 'lifeevents/scenarios2');
        rules(tr, 'lifeevents/scenarios2');
      }
    }
    check(sprobs.length === l2probs, `${loc}: the three more life events' wording is translated (${texts - l2texts} texts in content/${loc}/lifeevents/scenarios2.json), with matching placeholders and no numbers or rules`, sprobs.slice(l2probs));
    // The two more life events (lifeEvents3 flag): content/<locale>/lifeevents/scenarios3.json, the same rules
    const l3probs = sprobs.length, l3texts = texts;
    {
      const file = path.join(dir, 'lifeevents', 'scenarios3.json');
      if (!fs.existsSync(file)) sprobs.push('lifeevents/scenarios3.json is not translated');
      else {
        const tr = JSON.parse(fs.readFileSync(file, 'utf8'));
        walk(JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/lifeevents/scenarios3.json'), 'utf8')), tr, '', 'lifeevents/scenarios3');
        rules(tr, 'lifeevents/scenarios3');
      }
    }
    check(sprobs.length === l3probs, `${loc}: the two more life events' wording is translated (${texts - l3texts} texts in content/${loc}/lifeevents/scenarios3.json), with matching placeholders and no numbers or rules`, sprobs.slice(l3probs));
  }

  /* ---------- 4. Generated files are up to date ---------- */
  for (const [script, what] of [['scripts/sw-list.mjs', 'the offline file list in sw.js lists every file the app needs, and core/lazy-files.js what each flag-gated module needs fetched with it'], ['scripts/brand.mjs', 'brand copies (css/brand.css, manifest, index.html, capacitor.config.json) match brand.json']]) {
    let ok = true; try { execFileSync(process.execPath, [path.join(REPO, script), '--check'], { stdio: 'pipe' }); } catch (e) { ok = false; }
    check(ok, what);
  }

  /* ---------- 5. The single-file build, fully offline ---------- */
  const SINGLE = path.join(REPO, 'dist/single/index.html');
  try { require.resolve('esbuild', { paths: [REPO] }); execFileSync(process.execPath, [path.join(REPO, 'scripts/build-single.mjs')], { stdio: 'pipe' }); } catch (e) { if (!fs.existsSync(SINGLE)) console.log('note: esbuild is not installed and dist/single is missing'); }
  check(fs.existsSync(SINGLE), 'dist/single/index.html is built');
  if (fs.existsSync(SINGLE)) {
    const html = fs.readFileSync(SINGLE, 'utf8');
    check(!/<(link|script)\b[^>]*\s(href|src)="(?!data:|https?:)/.test(html.replace(/<(script|style)>[\s\S]*?<\/\1>/g, '')), 'the single file refers to no other files');
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const asked = [];
    await ctx.route('**/*', (r) => { const u = r.request().url(); if (u.startsWith('file:') && u.split('#')[0].endsWith('/dist/single/index.html')) return r.continue(); asked.push(u); return r.abort(); });
    const p = await ctx.newPage();
    const logs = [];
    p.on('pageerror', (e) => logs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) logs.push(m.text()); });
    await p.goto('file://' + SINGLE);
    await p.waitForFunction(() => window.TR && window.TR.ready, null, { timeout: 15000 }).catch(() => {});
    check(await p.evaluate(() => window.TR && window.TR.ready === true && TR.S.view === 'intro'), 'offline single file: the app renders and starts with the first run');
    check(await p.evaluate(() => document.fonts.check("16px 'Atkinson Hyperlegible'") && [...document.fonts].some((f) => f.family.includes('Bricolage') && f.status === 'loaded')), 'offline single file: the fonts are inlined');
    /* the first run as shipped (onboarding2, docs/onboarding2.md): Meet (name and look), About you, then the first job */
    check(await p.locator('#ob2-pup').count() === 1, 'offline single file: the first run starts with Meet (onboarding2, on as shipped)');
    await p.fill('#ob2-name', 'Biscuit');
    await p.click('button[data-ob2look="1"]');
    await p.click('button[data-act="ob2next"]');
    await p.click('button[data-act="ob2next"]');
    await p.waitForSelector('#ob-coach:not([hidden])', { timeout: 20000 });
    { const d = await (await p.$('#ob-dog')).boundingBox(), dr = await (await p.$('#ob-door')).boundingBox();
      await p.mouse.move(d.x + d.width / 2, d.y + d.height / 2); await p.mouse.down(); await p.mouse.move(dr.x + dr.width / 2, dr.y + dr.height / 2, { steps: 12 }); await p.mouse.up(); }
    await p.waitForSelector('#ob-yay');
    await p.click('button[data-act="obsave"]');
    check(await p.evaluate(() => TR.S.view === 'road' && TR.S.onboard.done && TR.S.pup.name === 'Biscuit') && await p.locator('#view').innerText().then((s) => /Biscuit/.test(s)), 'offline single file: the first run can be finished and lands on the Road');
    for (const v of ['trial', 'learn', 'me', 'local']) { await p.click(v === 'local' ? 'button[data-go="road"]' : `#tabs button[data-go="${v}"]`); }
    check(logs.length === 0, 'offline single file: no page errors', logs);
    check(asked.filter((u) => !/^data:/.test(u)).every((u) => !/\/(content|js|css|fonts)\//.test(u) && !/brand\.json/.test(u)), 'offline single file: no app file is requested from the network', asked);
    await p.screenshot({ path: path.join(__dirname, 'shots', 'single-offline-road.png') }).catch(() => {});
    await ctx.close();
  }

  await b.close(); server.close();
  console.log('errors', errs);
  process.exit(errs.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
