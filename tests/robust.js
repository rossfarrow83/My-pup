/* Robustness (docs/robustness.md): before real pilot households use the app, it survives bad conditions without losing
   progress or getting stuck. Each part drives the app as shipped (sim2, art2, lessonClips, meGroups, soundEngine on)
   and, where outside services matter, with the pilot's switches and stand-ins for every service (tests/lib/standins.js).
   For every condition: no uncaught error, never a blank screen, a plain message where something cannot work, and the
   progress made before (and during) it still there afterwards.
   1. Offline, through the service worker (after one online visit has cached the app): offline from the start of the
      next visit (every tab, a lesson, the test, the snack game, the simulation), going offline in the middle of a
      lesson, of the theory test and of a game, reloading while offline, then back online.
   2. A slow network (answers held back several seconds) and failing requests (500, timed out, connection failed) for
      every outside call the app makes with the pilot's switches on: accounts and syncing progress, the AI question box,
      usage statistics, the remote switches file, the draft lesson clips and meet-ups.
   3. Storage problems: saving refused (private mode, storage full), storage switched off altogether, a save that is not
      JSON, a save with the wrong shapes in it, a save from an older version, IndexedDB missing.
   4. A new version of the service worker arriving mid-session, and the app open in two tabs at once.
   5. A 320 x 480 phone, 200% zoom, text twice as large, and the browser's default font size set to 24px (at 320, 390
      and 1280 wide): the text follows that setting (the app's sizes are in rem), and nothing is off the side; the
      simulation's action bar is compact with large text (and unchanged at the usual 16px).
   6. Two tabs, beyond the progress: every trialrun.* key the app writes has a way of being shared with another tab
      (each store merges or takes over the other tab's copy), checked for the companion's logs, the pilot's feedback
      outbox and the sound settings; and the simulation played in two tabs at once (the second says the game is open
      in another tab, "Play here instead" moves it, and neither saves over the other); likewise the old hour-by-hour
      trial (sim2 off), the kitten's hour-by-hour trial and the realistic kitten trial (kitSim).
   Part 2 also checks the wording: a 5xx from accounts ("the server had a problem") apart from not reaching it, and
   the AI helper's errors in German and Welsh in the app's own words, not the Worker's English.
   Run with: NODE_PATH=$(npm root -g) node tests/robust.js   (ROBUST_ONLY=1,3 runs only those parts, ROBUST_TRIAL=1,3
   only those trials of part 6's second half;
   SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { until } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'robust');
fs.mkdirSync(SHOTS, { recursive: true });
const ONLY = (process.env.ROBUST_ONLY || '').split(',').filter(Boolean);
const part = (n) => !ONLY.length || ONLY.includes(String(n));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.vtt': 'text/vtt', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.webm': 'video/webm' };
/* The server can be told to answer a file differently (OVR: a new service worker, other settings in config.js) and
   counts what it served. */
const OVR = {};
const served = [];
const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  served.push(u);
  if (OVR[u] != null) { res.writeHead(200, { 'Content-Type': TYPES[path.extname(u)] || 'text/plain', 'Cache-Control': 'no-store' }); return res.end(OVR[u]); }
  const f = path.join(ROOT, decodeURIComponent(u.replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); fs.createReadStream(f).pipe(res);
});
let URL = '';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SW = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const KEY = 'trialrun.v1';

const errs = [];
const check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
const note = (m) => console.log('  ·', m);

/* ---------- One phone ---------- */
/* problems: uncaught errors and console errors on this page, other than a request that failed (which is what several
   parts do on purpose: the app must carry on without it). */
async function phone(b, { viewport = { width: 400, height: 820 }, sw = false, init, ctxOpts = {}, font = 0 } = {}) {
  const ctx = await b.newContext(Object.assign({ viewport, deviceScaleFactor: 1, serviceWorkers: sw ? 'allow' : 'block', reducedMotion: 'reduce' }, ctxOpts));
  if (init) await ctx.addInitScript(init);
  /* every toast shown, kept (a toast can be gone again before a slow check looks: the axe hook's scans take time) */
  await ctx.addInitScript(() => { window.__toasts = []; new MutationObserver(() => { const n = document.getElementById('toast'); const x = n && !n.hidden && n.textContent; if (x && window.__toasts[window.__toasts.length - 1] !== x) window.__toasts.push(x); }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] }); });
  const p = await ctx.newPage();
  /* the browser's default font size (Settings, Appearance, Font size), as a person sets it */
  if (font) await (await ctx.newCDPSession(p)).send('Page.setFontSizes', { fontSizes: { standard: font, fixed: 13 } });
  require('./lib/ready')(p);
  watch(p);
  return { ctx, p };
}
function watch(p) {
  p.problems = [];
  p.on('pageerror', (e) => p.problems.push('PAGEERR ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_|ERR_INTERNET_DISCONNECTED|status of 5\d\d|status of 404/.test(m.text())) p.problems.push('CONSOLE ' + m.text().slice(0, 300)); });
  return p;
}
/* No uncaught errors since the last look, and something readable on the screen (not blank, not stuck on Loading). */
async function healthy(p, what) {
  const s = await p.evaluate(() => {
    const v = document.getElementById('view'), txt = (v && v.innerText || '').trim();
    const r = v ? v.getBoundingClientRect() : { height: 0 };
    return { txt: txt.slice(0, 80), len: txt.length, h: r.height, loading: /^Loading/.test(txt), failed: !!document.querySelector('[data-act="retryload"]') || (window.TR && window.TR.ready === 'failed') };
  }).catch((e) => ({ len: 0, err: String(e.message) }));
  check(!p.problems.length, what + ': no uncaught errors', p.problems.splice(0));
  check(s.len > 20 && s.h > 50 && !s.loading, what + ': the screen is drawn, not blank', s);
}
const shot = (p, n) => p.screenshot({ path: path.join(SHOTS, n + '.png') }).catch(() => {});
const S = (p) => p.evaluate(() => JSON.parse(JSON.stringify({ xp: TR.S.xp, learn: TR.S.learn.done, mc: { status: TR.S.test.mc.status, i: TR.S.test.mc.i, n: (TR.S.test.mc.ans || []).length, passed: TR.S.test.mc.passed }, road: TR.S.road.done, snack: TR.S.snack, view: TR.S.view, pup: TR.S.pup.name, onboard: TR.S.onboard.done, breed: TR.S.breed })));
const savedNow = (p) => p.evaluate((k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return 'unreadable'; } }, KEY);
/* puts a save in place before the app's first start in this tab (not again on a reload) */
const seed = (x) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('trialrun.v1', x); sessionStorage.setItem('seeded', '1'); } };
const toasted = (p, rx) => p.evaluate((src) => (window.__toasts || []).some((x) => new RegExp(src).test(x)), rx.source);
const tab = async (p, v) => { await p.click(`.tab[data-go="${v}"]`); await until(p, (x) => TR.S.view === x, v); };

/* ---------- Driving the course ---------- */
async function skipFirstRun(p) {
  if (await p.locator('button[data-act="obskip"]').count()) await p.click('button[data-act="obskip"]');
  await until(p, () => TR.S.onboard.done === true, { must: 'the first run skipped' });
}
/* A lesson card by card. upTo: stop after that many cards (to go offline in the middle). */
async function lesson(p, n, { from = 0, upTo = Infinity, open = true } = {}) {
  if (open) { if ((await p.evaluate(() => TR.S.view)) !== 'learn') await tab(p, 'learn'); await p.click(`button[data-lesson="${n}"]`); }
  const info = await p.evaluate((n) => ({ d: deck(n).map((c) => c.k), T: TRY[n], a: checkQ(n).a }), n);
  for (let i = from; i < info.d.length && i < upTo; i++) {
    const k = info.d[i];
    if (k === 'try') {
      const T = info.T;
      if (T.kind === 'sort') for (let j = 0; j < T.items.length; j++) await p.click(`button[data-sort="${j}:${T.items[j][1]}"]`);
      if (T.kind === 'feel') for (let j = 0; j < T.items.length; j++) await p.click(`button[data-feel="${j}:${T.items[j][2]}"]`);
      if (T.kind === 'spot') for (let j = 0; j < T.items.length; j++) if (T.items[j][1]) await p.click(`button[data-spot="${j}"]`);
      if (T.kind === 'order') for (let j = 0; j < T.items.length; j++) await p.click(`button[data-ord="${j}"]`);
      else await p.click('button[data-act="trycheck"]');
    }
    if (k === 'check') await p.click(`button[data-lq="${info.a}"]`);
    await p.click('button[data-act="lnext"]');
  }
  return info.d.length;
}
async function pickBreed(p) {
  await tab(p, 'road'); await p.click('button[data-go="match"]');
  for (const a of [1, 1, 1, 0, 1, 0, 0]) await p.click(`button[data-ans="${a}"]`);
  await p.click('button[data-pick="cockapoo"]');
  await until(p, () => TR.S.breed === 'cockapoo', { must: 'a breed picked' });
}
async function toTest(p) {
  await tab(p, 'road'); await p.click('[data-stop="9"]'); await p.click('#view .items [data-go="test"] >> nth=0');
  await until(p, () => TR.S.view === 'test', { must: 'the Test screen' });
}
async function mcAnswer(p, k) {
  for (let i = 0; i < k; i++) {
    const a = await p.evaluate(() => { const m = TR.S.test.mc; return m.status === 'run' ? bankQ(m.qs[m.i].id).a : null; });
    if (a == null) return;
    await p.click(`button[data-tq="${a}"]`);
  }
}
async function snack(p, k) {
  for (let i = 0; i < k; i++) {
    const safe = await p.evaluate(() => (TR.S.snack.done ? null : SNACKS[TR.S.snack.order[TR.S.snack.i]].safe));
    if (safe == null) return;
    await p.click(`button[data-snack="${safe ? 1 : 0}"]`); await p.click('button[data-act="snacknext"]');
  }
}

(async () => {
  await new Promise((r) => server.listen(0, r)); URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();

  /* ---------- 1. Offline, through the service worker ---------- */
  if (part(1)) {
    const { ctx, p } = await phone(b, { sw: true });
    await p.goto(URL);
    /* the first visit: the service worker installs (it caches the whole app before it takes over) */
    await p.evaluate(() => navigator.serviceWorker.ready);
    await until(p, () => !!navigator.serviceWorker.controller, { must: 'the service worker in control', timeout: 30000 });
    check(await p.evaluate(async () => (await caches.keys()).some((k) => /^trialrun-shell-/.test(k))), 'online visit: the service worker has cached the app');
    await skipFirstRun(p);
    await pickBreed(p);
    await lesson(p, 1);
    await p.click('button[data-act="lclose"]');
    const before = await S(p);
    check(before.learn[1] === true, 'online visit: lesson 1 done');

    /* offline from the start of the next visit */
    await ctx.setOffline(true);
    await p.reload();
    await healthy(p, 'offline from the start');
    check((await S(p)).learn[1] === true, 'offline from the start: the lesson done online is still done');
    for (const v of ['learn', 'trial', 'me', 'road']) { await tab(p, v); await healthy(p, 'offline, the ' + v + ' tab'); }
    await shot(p, '1-offline-road');

    /* a lesson done offline, start to end, including its draft clip */
    await tab(p, 'learn'); await p.click('button[data-lesson="2"]');
    if (await p.locator('#view [data-act="lcplay"]').count()) {
      await p.click('#view [data-act="lcplay"]');
      check(await until(p, () => /could not load/i.test(document.getElementById('view').innerText)), 'offline: a lesson clip (never kept offline) says it could not load');
      await healthy(p, 'offline: the lesson clip asked to play');
    } else note('offline: no clip on the lesson card');
    await lesson(p, 2, { open: false });
    await p.click('button[data-act="lclose"]');
    check((await S(p)).learn[2] === true, 'offline: lesson 2 done');

    /* mid-lesson: offline after the second card, reload while offline, carry on */
    await ctx.setOffline(false);
    await tab(p, 'learn'); await p.click('button[data-lesson="3"]');
    await lesson(p, 3, { open: false, upTo: 2 });
    await ctx.setOffline(true);
    const card = await p.evaluate(() => [TR.S.learn.open, TR.S.learn.card]);
    await p.reload(); await healthy(p, 'offline in the middle of a lesson, reloaded');
    const back = await p.evaluate(() => [TR.S.view, TR.S.learn.open, TR.S.learn.card]);
    note('lesson 3 before ' + JSON.stringify(card) + ' after reload ' + JSON.stringify(back));
    check(back[0] === 'learn' && back[1] === 3, 'offline mid-lesson: the reload comes back to the same lesson', back);
    await lesson(p, 3, { open: false, from: back[2] });
    await p.click('button[data-act="lclose"]');
    check((await S(p)).learn[3] === true, 'offline mid-lesson: lesson 3 finished offline');

    /* mid-test: the theory test started online, offline after a few answers, reloaded offline, finished */
    await ctx.setOffline(false);
    await toTest(p);
    await p.click('button[data-act="mcstart"]');
    await mcAnswer(p, 3);
    await ctx.setOffline(true);
    await mcAnswer(p, 2);
    const mid = (await S(p)).mc;
    await p.reload(); await healthy(p, 'offline in the middle of the theory test, reloaded');
    const mid2 = (await S(p)).mc;
    check(mid2.status === 'run' && mid2.n === mid.n, 'offline mid-test: the answers given are kept over a reload', { mid, mid2 });
    if (mid2.status === 'run') { if ((await p.evaluate(() => TR.S.view)) !== 'test') await toTest(p); await mcAnswer(p, 40); }
    const done = (await S(p)).mc;
    check(done.status === 'done', 'offline mid-test: the test finished offline', done);
    await healthy(p, 'offline: the theory test result');

    /* mid-game: the snack game, offline half-way */
    await ctx.setOffline(false);
    await tab(p, 'learn'); await p.click('button[data-lesson="snack"]');
    await snack(p, 4);
    await ctx.setOffline(true);
    await snack(p, 2);
    const sn = (await S(p)).snack;
    await p.reload(); await healthy(p, 'offline in the middle of the snack game, reloaded');
    const sn2 = (await S(p)).snack;
    check(sn2.i === sn.i && sn2.right === sn.right, 'offline mid-game: the snack game is where it was', { sn, sn2 });

    /* the simulation (the main game), offline: start a quick trial, play a session, reload offline */
    await tab(p, 'trial');
    await p.waitForSelector('[data-sim="start"]');
    if (await p.locator('[data-sim-mode="quick"][aria-pressed="false"]').count()) await p.click('[data-sim-mode="quick"]');
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
    await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-bar [data-sim-act]');
    await p.waitForTimeout(1500);
    const simBefore = await p.evaluate(() => TR.S.sim && { phase: TR.S.sim.phase, seq: TR.S.sim.save && TR.S.sim.save.saveSeq });
    await p.reload(); await healthy(p, 'offline in the middle of the simulation, reloaded');
    const simAfter = await p.evaluate(() => TR.S.sim && { phase: TR.S.sim.phase, seq: TR.S.sim.save && TR.S.sim.save.saveSeq });
    note('sim ' + JSON.stringify(simBefore) + ' -> ' + JSON.stringify(simAfter));
    check(!!simAfter && simAfter.phase === simBefore.phase, 'offline mid-simulation: the trial carries on after a reload', { simBefore, simAfter });
    await tab(p, 'road'); await healthy(p, 'offline: back on the Road');

    /* back online */
    await ctx.setOffline(false);
    await p.reload(); await healthy(p, 'back online');
    const after = await S(p);
    check(after.learn[1] && after.learn[2] && after.learn[3] && after.mc.status === 'done', 'back online: everything done offline is kept', after);
    await ctx.close();

    /* a file of the app does not arrive (a first visit on a bad connection, before the service worker has a copy) */
    {
      const SAVE = { v: 1, ver: 2, view: 'road', onboard: { done: true, step: 'done' }, breed: 'lab', match: { step: 7, a: {}, done: true }, xp: 90, learn: { done: { 1: true } } };
      /* one of the modules the first screen needs: a plain message with Try again, not "Loading…" for ever */
      {
        const { ctx, p } = await phone(b);
        await ctx.addInitScript(seed, JSON.stringify(SAVE));
        let block = true;
        await ctx.route('**/js/app/core/router.js', (r) => (block ? r.abort('failed') : r.fallback()));
        await p.goto(URL, { waitUntil: 'domcontentloaded' });
        const msg = await until(p, () => /Could not load the course/.test(document.getElementById('view').innerText) && document.getElementById('view').innerText, { timeout: 10000 });
        check(!!msg, 'a start-up file missing: the screen says the course could not load, with Try again', await p.locator('#view').innerText());
        p.problems.length = 0;
        block = false;
        await p.click('#view [data-retry]');
        await until(p, () => window.TR && TR.ready === true, { timeout: 20000 });
        await healthy(p, 'a start-up file missing: Try again once it is back');
        check((await S(p)).learn[1] === true, 'a start-up file missing: the progress is still there');
        await ctx.close();
      }
      /* a file the start-up is waiting for never comes: after a while, a plain message with Try again */
      {
        const { ctx, p } = await phone(b);
        await ctx.addInitScript(seed, JSON.stringify(SAVE));
        let hang = true;
        await ctx.route('**/content/en/strings.json', (r) => (hang ? null : r.fallback()));
        await p.goto(URL, { waitUntil: 'load' });
        const msg = await until(p, () => /taking a long time/.test(document.getElementById('view').innerText), { timeout: 30000 });
        check(!!msg, 'a start-up file never comes: the screen says so after a while, with Try again', await p.locator('#view').innerText());
        hang = false;
        await p.click('#view [data-retry]');
        await until(p, () => window.TR && TR.ready === true, { timeout: 20000 });
        await healthy(p, 'a start-up file never comes: Try again once it does');
        await ctx.close();
      }
      /* one of the course's screens, loaded after the first screen: its tab says it could not load, Try again works */
      {
        const { ctx, p } = await phone(b);
        await ctx.addInitScript(seed, JSON.stringify(SAVE));
        let block = true;
        await ctx.route('**/js/app/features/learn/view.js', (r) => (block ? r.abort('failed') : r.fallback()));
        await p.goto(URL);
        const said = p.problems.splice(0);
        check(said.length === 1 && /learnView could not be loaded/.test(said[0]), 'a screen file missing: only the expected report of it in the console', said);
        await healthy(p, 'a screen file missing: the Road');
        await p.click('.tab[data-go="learn"]');
        const txt = await p.locator('#view').innerText();
        check(/couldn.t load/.test(txt) && (await p.locator('#view [data-act="rbreload"]').count()) === 1 && (await p.locator('#view h1').count()) === 1, 'a screen file missing: the Learn tab says it could not load, with Try again (not the Road)', txt.slice(0, 200));
        p.problems.length = 0;
        block = false;
        await p.click('#view [data-act="rbreload"]');
        await until(p, () => window.TR && TR.ready === true && TR.S.view === 'learn', { timeout: 20000 });
        await healthy(p, 'a screen file missing: Try again once it is back');
        check(await p.locator('button[data-lesson="2"]').count() > 0 && (await S(p)).learn[1] === true, 'a screen file missing: the lessons are back and the progress is still there');
        await ctx.close();
      }
    }
  }

  /* ---------- 2. Slow and failing outside services, with the pilot's switches on ---------- */
  if (part(2)) {
    const SI = require('./lib/standins');
    const CLOUDJS = fs.readFileSync(path.join(ROOT, 'js', 'cloud.js'), 'utf8');
    const MSG = Object.fromEntries([...CLOUDJS.slice(CLOUDJS.indexOf('var MESSAGES = {')).split('\n  };')[0].matchAll(/\n\s+(\w+): ?"([^"]*)"/g)].map((m) => [m[1], m[2]]));
    /* the pilot preset (tests/pilot-dryrun.js) with meet-ups, the AI question box and the remote switches file too */
    const FLAGS = { pilot: true, analytics: true, cats: true, rescue: true, meetups: true };
    const CFG = Object.assign({}, SI.SERVICES, { remoteFlagsUrl: 'flags.json' });
    const SAVE = { v: 1, ver: 2, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 7, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 150, learn: { done: { 1: true, 2: true } } };
    const ASK = 'https://ask.example.test/ask';
    /* every outside call: the accounts service (Supabase), the AI helper, usage statistics, the remote switches file and
       the lesson clips (same site, but fetched only when wanted) */
    const outside = (u) => u.startsWith(SI.SUPA) || /^https:\/\/[a-z.]*example\.test\//.test(u) || /\/flags\.json(\?|$)/.test(u) || /\/video\/lessons\//.test(u);
    for (const mode of ['slow', '500', 'failed', 'timedout']) {
      const { ctx, p } = await phone(b);
      const log = await SI.installStandIns(ctx, { config: CFG, flags: FLAGS });
      await ctx.route(ASK, (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 200, headers: SI.CORS, contentType: 'application/json', body: JSON.stringify({ answer: 'Short, calm sessions work best. [1]', sources: [], safety: 'ok' }) }) : r.fallback()));
      const hit = new Set();
      await ctx.route((u) => outside(u.href), async (r) => {
        const u = r.request().url(); hit.add(u.replace(/\?.*$/, '').replace(/^https?:\/\/[^/]*/, (h) => (/localhost/.test(h) ? '' : h)));
        if (r.request().method() === 'OPTIONS') return r.fallback();
        if (mode === 'slow') { await new Promise((res) => setTimeout(res, 5000)); return r.fallback().catch(() => {}); }
        if (mode === '500') return r.fulfill({ status: 500, headers: SI.CORS, contentType: 'application/json', body: '{"message":"internal error"}' });
        return r.abort(mode);
      });
      /* the accounts service itself (window.TRCloud, the stand-in): slow, or answering with the errors js/cloud.js gives */
      const stub = SI.cloudStub().split('window.__cloud(').join('window.__robustCloud(');
      await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: stub }));
      await ctx.addInitScript(([mode, MSG]) => {
        window.__robustCloud = (n, a) => {
          if (n === 'init') return window.__cloud(n, a);   /* the sign-in kept on the phone needs no network */
          if (mode === 'slow') return new Promise((r) => setTimeout(r, 5000)).then(() => window.__cloud(n, a));
          const code = mode === '500' ? 'server' : 'network';
          return new Promise((r) => setTimeout(r, mode === 'timedout' ? 3000 : 200)).then(() => ({ ok: false, error: { code, message: MSG[code] } }));
        };
      }, [mode, MSG]);
      await ctx.addInitScript(seed, JSON.stringify(SAVE));
      const t0 = Date.now();
      await p.goto(URL, { waitUntil: 'domcontentloaded' });
      if (!(await until(p, () => !!(window.TR && TR.interactive), { timeout: 20000 }))) note('NOT INTERACTIVE ' + JSON.stringify(p.problems) + ' ' + (await p.evaluate(() => document.body.innerText.slice(0, 300) + ' __cloud ' + typeof window.__cloud)));
      const first = Date.now() - t0;
      note(mode + ': first screen after ' + first + ' ms');
      check(first < 4500, mode + ': the first screen does not wait for the outside services', first);
      await until(p, () => window.TR && TR.ready === true, { timeout: 20000 });
      await healthy(p, mode + ': start-up');
      /* usage statistics: agree, so events are sent (and fail) */
      if (await p.locator('button[data-act="anyes"]').count()) await p.click('button[data-act="anyes"]');
      await p.evaluate(() => TR.flushAnalytics && TR.flushAnalytics()).catch(() => {});
      await healthy(p, mode + ': usage statistics sent');
      /* a lesson with its draft clip, and the clip asked to play */
      await tab(p, 'learn'); await p.click('button[data-lesson="3"]');
      await p.waitForTimeout(mode === 'slow' ? 6000 : 800);
      if (await p.locator('#view [data-act="lcplay"]').count()) {
        await p.click('#view [data-act="lcplay"]');
        if (mode !== 'slow') {
          const said = await until(p, () => /could not load|Check your connection/i.test(document.getElementById('view').innerText));
          check(said, mode + ': the lesson clip that cannot load says so');
        }
      } else note(mode + ': no clip on the lesson card (its list could not be fetched)');
      await healthy(p, mode + ': the lesson card with its clip');
      await lesson(p, 3, { open: false });
      await p.click('button[data-act="lclose"]');
      /* the AI question box */
      if (await p.locator('#ask-box textarea').count()) {
        await p.fill('#ask-box textarea', 'How do I settle my puppy at night?');
        await p.click('#ask-box button[type="submit"]');
        const txt = await until(p, (m) => { const t = document.getElementById('ask-box').innerText; return (m === 'slow' ? /calm sessions/ : /Couldn't reach|too long|try again/i).test(t) && t; }, mode, { timeout: 25000 });
        check(!!txt, mode + ': the question box answers or says plainly it could not', txt || (await p.locator('#ask-box').innerText()));
      } else check(false, mode + ': the question box is there with askUrl set');
      await healthy(p, mode + ': the question box');
      /* meet-ups in Near you */
      await tab(p, 'road');
      const local = p.locator('#view [data-go="local"]').first();
      if (await local.count()) {
        await local.click(); await until(p, () => TR.S.view === 'local');
        await p.waitForTimeout(mode === 'slow' ? 11000 : 3500);
        const busy = await p.evaluate(() => [...document.querySelectorAll('#view [aria-busy="true"], #view .loading')].filter((e) => e.offsetParent).length);
        check(!busy, mode + ': Near you is not left loading');
        await healthy(p, mode + ': Near you with meet-ups');
        { const lt = (await p.locator('#view').innerText()).replace(/\s+/g, ' '), i = lt.search(/Ask before giving treats/i); note(mode + ' local: ' + lt.slice(i, i + 900)); }
      } else note('no Near you link on the Road');
      /* Me: the account card, then a reload with the outside still failing: the progress made is kept */
      await tab(p, 'me'); await healthy(p, mode + ': Me');
      await p.reload({ waitUntil: 'domcontentloaded' });
      await until(p, () => window.TR && TR.ready === true, { timeout: 30000 });
      await healthy(p, mode + ': reloaded');
      const s = await S(p);
      check(s.learn[1] && s.learn[2] && s.learn[3] && s.xp > 150, mode + ': progress kept on the phone while the services fail', s);
      note(mode + ' outside calls: ' + [...hit].sort().join(' '));
      await ctx.close();
    }
    /* the real accounts module (js/cloud.js with the Supabase library) when signing in cannot reach the service */
    for (const mode of ['500', 'failed', 'timedout', 'slow']) {
      const { ctx, p } = await phone(b);
      await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: SI.configJs({ supabaseUrl: SI.SUPA, supabaseAnonKey: 'anon' }, {}) }));
      await ctx.route((u) => u.href.startsWith(SI.SUPA), async (r) => {
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: SI.CORS });
        if (mode === 'slow') { await new Promise((res) => setTimeout(res, 5000)); return r.fulfill({ status: 200, headers: SI.CORS, contentType: 'application/json', body: '{}' }).catch(() => {}); }
        if (mode === '500') return r.fulfill({ status: 500, headers: SI.CORS, contentType: 'application/json', body: '{"message":"internal error"}' });
        return r.abort(mode);
      });
      await ctx.addInitScript(seed, JSON.stringify(SAVE));
      await p.goto(URL); await healthy(p, 'accounts module, ' + mode + ': start-up');
      await tab(p, 'me');
      const ME = require('./lib/me'); await ME.openMeFor(p, '#acct-email');
      await p.fill('#acct-email', 'robust@example.test'); await p.click('button[data-act="asend"]');
      const said = await until(p, () => { const m = document.getElementById('acct-msg'), x = m && m.innerText.trim(); return (x && !/^Sending/.test(x) && x) || (document.getElementById('acct-code') && 'code asked for'); }, { timeout: 25000 });
      note('accounts, ' + mode + ': ' + said);
      check(!!said, 'accounts module, ' + mode + ': sending the sign-in code gives a plain message', said);
      /* a 5xx: the server was reached but had a problem; failed or timed out: it could not be reached */
      if (mode === '500') check(/server had a problem/.test(said) && !/could not reach/.test(said), 'accounts module, 500: the message says the server had a problem (not that it could not be reached)', said);
      if (mode === 'failed' || mode === 'timedout') check(/could not reach/.test(said), 'accounts module, ' + mode + ': the message says the server could not be reached', said);
      await healthy(p, 'accounts module, ' + mode + ': after sign-in was tried');
      check((await S(p)).xp === 150, 'accounts module, ' + mode + ': progress untouched');
      await ctx.close();
    }
    /* The AI helper's errors in German and Welsh: the Worker answers in English (worker/ask), with a stable code for
       each error; the app shows its own wording, chosen by the code (with the values it needs, max and limit), and for
       a Worker without the codes (deployed before them) by the status (and the Worker's fixed English where one status
       covers several cases). Each case's English and code are checked against the Worker's source, so a change there
       shows up here. Each case is answered twice: as the Worker does now (its code, with the English changed, so the
       code is what counts) and as the Worker did before the codes. */
    {
      const WK = ['index.ts', 'validate.ts'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'worker', 'ask', 'src', f), 'utf8')).join('\n');
      const RESTING = /RESTING_MESSAGE = "([^"]+)"/.exec(WK)[1];
      const CODES = JSON.parse('{' + /ERROR_CODES = \{([\s\S]*?)\} as const/.exec(WK)[1].replace(/(\w+):/g, '"$1":') + '}');
      /* [status, the Worker's body before the codes, the source form of its English, the app's key, its values, the code and its values] */
      const CASES = [
        [429, { error: "You've asked 20 questions this hour. Please try again later. If you're worried about your puppy's health, call your vet." }, "You've asked ${limit} questions this hour. Please try again later. If you're worried about your puppy's health, call your vet.", 'ask.err_rate_limited', { n: 20 }, 'rate_limited', { limit: 20 }],
        [503, { error: RESTING, resting: true }, RESTING, 'ask.helper_resting', null, 'resting'],
        [503, { error: 'Lots of people are asking right now. Please try again in a minute.' }, null, 'ask.err_busy', null, 'busy'],
        [503, { error: 'The question service is not set up correctly.' }, null, 'ask.err_set_up_wrong', null, 'set_up_wrong'],
        [503, { error: 'The question service is not set up yet.' }, null, 'ask.err_not_set_up', null, 'not_set_up'],
        [504, { error: 'That took too long. Please try again.' }, null, 'ask.that_took_too_long_please', null, 'timeout'],
        [502, { error: 'Sorry, something went wrong. Please try again in a minute.' }, null, 'ask.sorry_something_went_wrong_please', null, 'failed'],
        [400, { error: 'Please keep your question under 500 characters.' }, 'Please keep your question under ${MAX_QUESTION} characters.', 'ask.err_question_too_long', { n: 500 }, 'question_too_long', { max: 500 }],
        [400, { error: 'Please type a question.' }, null, 'ask.err_no_question', null, 'no_question'],
        [400, { error: 'Unknown place.' }, null, 'ask.err_bad_request', null, 'unknown_place'],
        [403, { error: 'This site is not allowed to use this service.' }, null, 'ask.err_not_allowed', null, 'origin_not_allowed'],
        [413, { error: 'That request is too large.' }, null, 'ask.err_too_large', null, 'too_large'],
        [500, null, null, 'ask.sorry_something_went_wrong_please'],
        /* a code this app does not know yet (a newer Worker): the wording for its status, as before the codes */
        [503, { error: 'Something new.' }, null, 'ask.sorry_something_went_wrong_please', null, 'something_new_later']
      ];
      for (const c of CASES) if (c[1] && c[1].error && c[5] !== 'something_new_later') check(WK.includes(c[2] || c[1].error), "AI helper: the Worker still says \"" + (c[2] || c[1].error).slice(0, 50) + "...\"");
      for (const c of CASES) if (c[5] && c[5] !== 'something_new_later') check(CODES[c[5]] === c[0], 'AI helper: the Worker has the code ' + c[5] + ' with status ' + c[0], CODES[c[5]]);
      const ASKJS = fs.readFileSync(path.join(ROOT, 'js', 'ask.js'), 'utf8');
      const known = Object.keys(CODES).filter((k) => !['not_found', 'unauthorised', 'usage_unavailable', 'method_not_allowed'].includes(k));
      check(known.every((k) => new RegExp('\\n\\s+' + k + ': function').test(ASKJS)), 'AI helper: the app has wording for every code the question box can get', known.filter((k) => !new RegExp('\\n\\s+' + k + ': function').test(ASKJS)));
      const ANSWERS = [];
      for (const c of CASES) {
        if (c[5]) ANSWERS.push({ c, body: Object.assign({}, c[1], { error: 'Changed English the app must not need.', code: c[5] }, c[6] || {}) });
        if (c[5] !== 'something_new_later') ANSWERS.push({ c, body: c[1], old: true });
      }
      const words = (loc) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content', loc, 'strings.json'), 'utf8'));
      const EN = words('en');
      for (const loc of ['en', 'de', 'cy']) {
        const W = words(loc), fill = (k, v) => String(W[k]).replace(/\{(\w+)\}/g, (m, x) => (v && x in v ? String(v[x]) : m));
        const { ctx, p } = await phone(b, { ctxOpts: { locale: loc === 'en' ? 'en-GB' : loc === 'de' ? 'de-DE' : 'cy-GB' } });
        await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: SI.configJs({ askUrl: ASK }, { locales: ['en', 'de', 'cy'] }) }));
        let k = 0;
        await ctx.route(ASK, (r) => {
          if (r.request().method() !== 'POST') return r.fulfill({ status: 204, headers: SI.CORS });
          const a = ANSWERS[k];
          return r.fulfill({ status: a.c[0], headers: SI.CORS, contentType: 'application/json', body: a.body ? JSON.stringify(a.body) : 'Internal Server Error' });
        });
        await ctx.addInitScript(seed, JSON.stringify(SAVE));
        await p.goto(URL); await until(p, () => window.TR && TR.ready === true, { timeout: 20000 });
        await tab(p, 'learn');
        if (!(await p.locator('#ask-box textarea').count())) { check(false, loc + ': the question box is there with askUrl set'); await ctx.close(); continue; }
        const bad = [];
        for (k = 0; k < ANSWERS.length; k++) {
          const c = ANSWERS[k].c, want = fill(c[3], c[4]);
          await p.fill('#ask-box textarea', 'How do I settle my puppy at night?');
          await p.click('#ask-box button[type="submit"]');
          const got = await until(p, () => { const a = document.querySelector('#ask-box [role="alert"]'); return a && a.innerText.trim(); }, { timeout: 10000 });
          if (got !== want) bad.push({ status: c[0], code: ANSWERS[k].old ? '(none)' : c[5], want, got });
          await p.evaluate(() => { const a = document.querySelector('#ask-box [role="alert"]'); if (a) a.remove(); });
        }
        check(!bad.length, loc + ': every error from the AI helper is shown in the app\'s ' + (loc === 'en' ? 'wording' : 'own words, not the Worker\'s English') + ', by its code and, from a Worker without codes, by its status (' + ANSWERS.length + ' answers)', bad.slice(0, 3));
        if (loc !== 'en') {
          const shown = await p.locator('#ask-box').innerText();
          check(shown.includes(W['ask.ask']) && W['ask.ask'] !== EN['ask.ask'], loc + ': the question box\'s button is translated too (' + W['ask.ask'] + ')');
        }
        await healthy(p, loc + ': the question box after its errors');
        await ctx.close();
      }
    }
  }

  /* ---------- 3. Storage problems ---------- */
  if (part(3)) {
    const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 120, learn: { done: { 1: true, 2: true } }, ver: 2 };
    /* saving refused: private mode or storage full (setItem throws QuotaExceededError) */
    {
      const { ctx, p } = await phone(b, { init: () => { Storage.prototype.setItem = function () { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); }; } });
      await p.goto(URL); await healthy(p, 'storage full: first visit');
      await skipFirstRun(p);
      await lesson(p, 1); await p.click('button[data-act="lclose"]');
      await healthy(p, 'storage full: a lesson done');
      check((await S(p)).learn[1] === true, 'storage full: the lesson counts for this visit');
      const msg = await p.evaluate(() => document.body.innerText);
      note('storage full shows: ' + (/sav/i.test(msg) ? msg.split('\n').filter((l) => /sav/i.test(l)).slice(0, 3).join(' | ') : '(nothing about saving)'));
      check(/can.t be saved|cannot be saved|not being saved|can.t save/i.test(msg), 'storage full: a plain message says progress is not being saved on this device');
      await ctx.close();
    }
    /* storage that fills up in the middle of a visit, then has room again */
    {
      const { ctx, p } = await phone(b, { init: () => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (window.__full) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); return set.call(this, k, v); }; } });
      await p.goto(URL); await skipFirstRun(p);
      check(!(await p.locator('#rb-bar').count()), 'storage filling up: no notice while saving works');
      await p.evaluate(() => { window.__full = true; });
      await lesson(p, 1); await p.click('button[data-act="lclose"]');
      check((await p.locator('#rb-bar').count()) === 1 && (await toasted(p, /can't be saved/)), 'storage filling up: the notice and a toast as soon as a save is refused');
      await healthy(p, 'storage filling up: the app carries on');
      await p.evaluate(() => { window.__full = false; });
      await tab(p, 'learn'); await tab(p, 'road');
      check(!(await p.locator('#rb-bar').count()), 'storage filling up: the notice goes once saving works again');
      check((await savedNow(p)).learn.done[1] === true, 'storage filling up: the lesson done while it was full is saved once there is room');
      await ctx.close();
    }
    /* storage switched off altogether (window.localStorage itself throws, as with cookies blocked) */
    {
      const { ctx, p } = await phone(b, { init: () => { Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('Access is denied for this document.', 'SecurityError'); } }); } });
      await p.goto(URL); await healthy(p, 'storage off: first visit');
      await skipFirstRun(p);
      await lesson(p, 1); await p.click('button[data-act="lclose"]');
      await healthy(p, 'storage off: a lesson done');
      for (const v of ['trial', 'me', 'road']) { await tab(p, v); await healthy(p, 'storage off: the ' + v + ' tab'); }
      await ctx.close();
    }
    /* a save that is not JSON (cut short) */
    {
      const broken = JSON.stringify(SAVE).slice(0, 60);
      const { ctx, p } = await phone(b);
      await ctx.addInitScript(seed, broken);
      await p.goto(URL); await healthy(p, 'unreadable save: the app starts');
      const kept = await p.evaluate(() => Object.keys(localStorage).filter((k) => /^trialrun\.v1/.test(k)).map((k) => [k, localStorage.getItem(k).slice(0, 80)]));
      note('keys after: ' + JSON.stringify(kept));
      check(kept.some(([, v]) => v === broken.slice(0, 80)), 'unreadable save: the unreadable copy is kept, not overwritten', kept);
      const msg = await p.evaluate(() => document.body.innerText);
      check(/could not be read|couldn.t be read|can.t be read/i.test(msg), 'unreadable save: a plain message says the saved progress could not be read');
      check((await p.locator('#rb-bar[role="region"] #rb-bar-h').count()) === 1, 'unreadable save: the notice is a labelled region outside the screen');
      await p.focus('#rb-bar [data-act="rbok"]'); await p.keyboard.press('Enter');
      check(!(await p.locator('#rb-bar').count()) && (await p.evaluate(() => document.activeElement && document.activeElement.id)) === 'view', 'unreadable save: OK by keyboard closes the notice and moves focus to the screen');
      await skipFirstRun(p);
      await p.reload(); await healthy(p, 'unreadable save: the next visit');
      check(!(await p.locator('#rb-bar').count()) && (await S(p)).onboard === true, 'unreadable save: the next visit carries on from the new start, without the notice');
      check(await p.evaluate((x) => localStorage.getItem('trialrun.v1.unreadable') === x, broken), 'unreadable save: the copy is still kept on the next visit');
      await ctx.close();
    }
    /* a save with the wrong shapes in it (valid JSON) */
    {
      const bad = Object.assign({}, SAVE, { learn: 'x', test: { mc: null, hz: 5 }, trial: [], road: null, best: 'x', daily: 7, snack: [], house: { people: 'x' }, liveSetup: null, media: 3, local: [], sim: 'x', badges: [1], qr: null, review: [], pup: { name: 5 } });
      const q = await phone(b);
      await q.ctx.addInitScript(seed, JSON.stringify(bad));
      await q.p.goto(URL); await healthy(q.p, 'damaged save: the app starts');
      const s = await S(q.p).catch((e) => ({ err: e.message }));
      check(s.xp === 120 && s.pup !== undefined, 'damaged save: what could be read (points) is kept', s);
      for (const v of ['learn', 'trial', 'me', 'road']) { await tab(q.p, v); await healthy(q.p, 'damaged save: the ' + v + ' tab'); }
      await q.ctx.close();
    }
    /* a save from an older version (before the road, lessons as numbered pages, the old test) */
    {
      const old = { v: 1, view: 'home', name: 'Sam', xp: 340, breed: 'lab', match: { step: 7, a: {}, done: true }, trial: { status: 'done', day: 3, hour: 22, m: { food: 70, toilet: 70, play: 60, company: 80, rest: 80 }, st: { feeds: 9, toilets: 8, plays: 5, trains: 3, accidents: 1, chews: 0, nightOk: 2, nightBad: 0, hazOk: 2, hazBad: 0, okHours: 40, wakeHours: 45 }, log: [], ledger: [], result: { score: 80 } },
        learn: { done: { 1: true, 2: true, 3: true, 4: true }, open: 2, card: 3 }, test: { mc: { status: 'done', i: 12, ans: [], passed: true, score: 11 }, hz: { status: 'idle' }, rd: { status: 'run', clip: 1 } }, code: null, nation: 'sco', pace: 'fast' };
      const q = await phone(b);
      await q.ctx.addInitScript(seed, JSON.stringify(old));
      await q.p.goto(URL); await healthy(q.p, 'older save: the app starts');
      const s = await S(q.p);
      check(s.xp === 340 && s.learn[4] === true && s.mc.passed === true && s.breed === 'lab' && s.onboard === true && s.view === 'road', 'older save: points, lessons, the test pass and the breed are kept', s);
      for (const v of ['learn', 'trial', 'me', 'road']) { await tab(q.p, v); await healthy(q.p, 'older save: the ' + v + ' tab'); }
      await q.ctx.close();
    }
    /* IndexedDB missing (some private modes) */
    {
      const { ctx, p } = await phone(b, { init: () => { try { Object.defineProperty(window, 'indexedDB', { configurable: true, get() { return undefined; } }); } catch (e) { /* ignore */ } } });
      await p.goto(URL); await healthy(p, 'no IndexedDB: first visit');
      await skipFirstRun(p);
      await lesson(p, 1); await p.click('button[data-act="lclose"]');
      await p.reload(); await healthy(p, 'no IndexedDB: reloaded');
      check((await S(p)).learn[1] === true, 'no IndexedDB: progress kept over a reload');
      await ctx.close();
    }
  }

  /* ---------- 4. A new service worker mid-session; two tabs at once ---------- */
  if (part(4)) {
    /* a new version deployed while the app is open, in the middle of a lesson */
    {
      const { ctx, p } = await phone(b, { sw: true });
      await p.goto(URL);
      await p.evaluate(() => navigator.serviceWorker.ready);
      await until(p, () => !!navigator.serviceWorker.controller, { must: 'the service worker in control', timeout: 30000 });
      await skipFirstRun(p);
      await tab(p, 'learn'); await p.click('button[data-lesson="1"]');
      await lesson(p, 1, { open: false, upTo: 2 });
      const at = await p.evaluate(() => TR.S.learn.card);
      await p.evaluate(() => { window.__changes = 0; navigator.serviceWorker.addEventListener('controllerchange', () => { window.__changes++; }); });
      OVR['/sw.js'] = SW.replace(/const CACHE = "trialrun-shell-(\d+)";/, 'const CACHE = "trialrun-shell-$1-next";');
      await p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
      const changed = await until(p, () => window.__changes > 0, { timeout: 60000 });
      check(changed, 'new version: the new service worker takes over in the middle of the session');
      /* the new version's cache holds the whole app (the old one is deleted; files the old worker was still answering
         as it handed over can make a small copy of it again, which the next version deletes: docs/robustness.md) */
      const kept = await p.evaluate(async () => { const k = (await caches.keys()).find((x) => /-next$/.test(x)); return k ? (await (await caches.open(k)).keys()).length : 0; });
      const shellN = JSON.parse(/const SHELL = (\[.*\]);/.exec(SW)[1]).length;
      check(kept >= shellN, 'new version: the new cache holds the whole app', { kept, shellN });
      await healthy(p, 'new version: the lesson on screen carries on');
      check((await p.evaluate(() => [TR.S.learn.open, TR.S.learn.card])).join() === '1,' + at, 'new version: still on the same lesson card');
      await lesson(p, 1, { open: false, from: at });
      await p.click('button[data-act="lclose"]');
      for (const v of ['trial', 'me', 'road', 'learn']) { await tab(p, v); await healthy(p, 'new version: the ' + v + ' tab'); }
      check((await S(p)).learn[1] === true, 'new version: the lesson finished after the update counts');
      await ctx.setOffline(true);
      await p.reload(); await healthy(p, 'new version: offline straight after the update');
      check((await S(p)).learn[1] === true, 'new version: progress kept offline after the update');
      await ctx.setOffline(false);
      delete OVR['/sw.js'];
      await ctx.close();
    }
    /* two tabs at once: progress made in one is not undone by the other */
    {
      const { ctx, p } = await phone(b);
      await p.goto(URL); await skipFirstRun(p);
      const q = watch(await ctx.newPage()); require('./lib/ready')(q);
      await q.goto(URL); await healthy(q, 'two tabs: the second tab opens');
      await lesson(p, 1); await p.click('button[data-act="lclose"]');
      check((await S(p)).learn[1] === true, 'two tabs: lesson 1 done in the first tab');
      await q.bringToFront();
      await lesson(q, 2); await q.click('button[data-act="lclose"]');
      const both = await savedNow(q);
      check(both && both.learn.done[1] === true && both.learn.done[2] === true, 'two tabs: the saved progress has both lessons (the second tab did not undo the first)', both && both.learn.done);
      await healthy(q, 'two tabs: the second tab');
      await p.bringToFront();
      await healthy(p, 'two tabs: back in the first tab');
      const inP = await S(p);
      check(inP.learn[1] === true && inP.learn[2] === true, 'two tabs: the first tab shows the lesson done in the second', inP.learn);
      /* the first tab in the middle of a lesson while the second finishes another: it keeps its place */
      await lesson(p, 4, { upTo: 2 });
      const place = await p.evaluate(() => [TR.S.view, TR.S.learn.open, TR.S.learn.card]);
      await q.bringToFront(); await lesson(q, 5); await q.click('button[data-act="lclose"]');
      await p.bringToFront();
      check((await p.evaluate(() => [TR.S.view, TR.S.learn.open, TR.S.learn.card])).join() === place.join() && (await S(p)).learn[5] === true, 'two tabs: a lesson finished in the other tab does not move this one off its lesson card', place);
      check(await toasted(p, /another tab/), 'two tabs: a toast says progress from another tab is shown');
      await lesson(p, 4, { open: false, from: place[2] }); await p.click('button[data-act="lclose"]');
      await lesson(p, 3); await p.click('button[data-act="lclose"]');
      const all = await savedNow(p);
      check(all && [1, 2, 3, 4, 5].every((n) => all.learn.done[n] === true), 'two tabs: and the first tab\'s next lessons do not undo it either', all && all.learn.done);
      await p.reload();
      const r = await S(p);
      check([1, 2, 3, 4, 5].every((n) => r.learn[n] === true), 'two tabs: all five lessons after a reload', r.learn);
      await ctx.close();
    }
  }

  /* ---------- 5. Small screens and large text ---------- */
  if (part(5)) {
    const wide = (p) => p.evaluate(() => {
      const W = window.innerWidth, out = [];
      if (document.documentElement.scrollWidth > W + 1) out.push('page ' + document.documentElement.scrollWidth);
      for (const e of document.querySelectorAll('#view *, #top *, #tabs *')) {
        const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
        const cs = getComputedStyle(e); if (cs.position === 'fixed' || e.closest('.sr-only,[aria-hidden="true"],svg')) continue;
        let clip = false; for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') { clip = true; break; } }
        if (!clip && (r.right > W + 1 || r.left < -1)) out.push((e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + [...e.classList].join('.')) + ' ' + Math.round(r.left) + '-' + Math.round(r.right));
      }
      return out.slice(0, 5);
    });
    /* Text sizes follow the browser's default font size (the app's sizes are in rem): set as a person would set it in
       the browser's settings (Page.setFontSizes), at twice the usual 16px, and at 24px on a phone, a small phone and a
       desktop window. The page's text must be that much larger (proof the setting is honoured), and still fit. */
    const startSim = async (p) => {
      await tab(p, 'trial');
      await p.waitForSelector('[data-sim="start"]');
      if (await p.locator('[data-sim-mode="quick"][aria-pressed="false"]').count()) await p.click('[data-sim-mode="quick"]');
      await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
      await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-bar [data-sim-act]');
    };
    /* The simulation's action bar with large text: folded to "Phone the vet" and one row (the rest under More), so it
       takes no more than a quarter of the screen; every button at least 44 x 44; More opens and closes; and paused,
       the paused card is not under the bar (features/a11y.js unobscure). */
    const barCompact = async (p, name, large) => {
      /* paused first, so time stands still for the checks (the axe hook's scans take a while); a card that came up
         meanwhile is answered first (the bar then holds only "Phone the vet", and the paused card waits behind it) */
      for (let i = 0; i < 3 && (await p.locator('#sim-card [data-sim-opt]').count()); i++) { await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('#sim-card [data-sim="choose"]'); }
      if (!(await p.evaluate(() => !!TR.S.sim.paused))) await p.click('[data-sim="pause"]');
      await p.waitForSelector('#sim-pausedcard');
      await p.waitForTimeout(150);
      const m = await p.evaluate(() => {
        const bar = document.getElementById('sim-bar'), r = bar.getBoundingClientRect();
        const small = [...bar.querySelectorAll('button')].map((x) => x.getBoundingClientRect()).filter((q) => q.width < 44 || q.height < 44).length;
        return { folded: !!bar.querySelector('.sim-acts.folded'), pct: Math.round(100 * r.height / innerHeight), small, n: bar.querySelectorAll('button').length };
      });
      if (large) check(m.folded && m.pct <= 25, name + ': the simulation\'s action bar is compact (folded, ' + m.pct + '% of the screen)', m);
      check(m.n >= 3 && !m.small, name + ': every button in the action bar is at least 44 x 44', m);
      const under = () => {
        const c = document.getElementById('sim-pausedcard').getBoundingClientRect(), bar = document.getElementById('sim-bar'), b = bar.getBoundingClientRect();
        return getComputedStyle(bar).position === 'sticky' && c.bottom > b.top && c.top < b.bottom ? [Math.round(c.top), Math.round(c.bottom), Math.round(b.top)] : null;
      };
      /* the app clears the card after the next frame and again once layout has settled (up to 0.8 s) */
      await p.waitForFunction(() => {
        const c = document.getElementById('sim-pausedcard').getBoundingClientRect(), bar = document.getElementById('sim-bar'), b = bar.getBoundingClientRect();
        return !(getComputedStyle(bar).position === 'sticky' && c.bottom > b.top && c.top < b.bottom);
      }, null, { timeout: 3000 }).catch(() => {});
      const hid = await p.evaluate(under);
      check(!hid, name + ': paused, the paused card is not under the action bar', hid);
      await p.click('#sim-bar [data-sim-act="more"]');
      const menu = await p.evaluate(() => { const n = document.getElementById('sim-menu'); return n ? [n.querySelectorAll('button').length, Math.round(n.getBoundingClientRect().height), innerHeight] : null; });
      check(!!menu && menu[0] > 10 && menu[1] <= menu[2] * 0.5 + 1, name + ': More opens with the other commands, scrolling within half the screen', menu);
      await p.click('#sim-bar [data-sim-act="more"]');
      await p.click('#sim-pausedcard [data-sim="pause"]');
      await p.waitForSelector('#sim-bar [data-sim-act]');
    };
    const CASES = [['320x480', { width: 320, height: 480 }], ['200% zoom', { width: 640, height: 360 }], ['text twice as large', { width: 390, height: 844 }, 32],
      ['24px default font, 320 wide', { width: 320, height: 640 }, 24], ['24px default font, 390 wide', { width: 390, height: 844 }, 24], ['24px default font, 1280 wide', { width: 1280, height: 800 }, 24]];
    for (const [name, vp, font] of CASES) {
      const { ctx, p } = await phone(b, { viewport: vp, font });
      await p.goto(URL); await healthy(p, name + ': the first run');
      if (font) {
        const sz = await p.evaluate(() => [getComputedStyle(document.body).fontSize, getComputedStyle(document.querySelector('#view h1, #view h2') || document.body).fontSize, getComputedStyle(document.querySelector('.btn') || document.body).fontSize]);
        check(sz[0] === font + 'px' && parseFloat(sz[1]) > font * 1.2 && parseFloat(sz[2]) >= font * 0.8, name + ': the text follows the browser\'s font size (body ' + sz[0] + ', heading ' + sz[1] + ', button ' + sz[2] + ')', sz);
      }
      check(!(await wide(p)).length, name + ': nothing off the side of the first run', await wide(p));
      await shot(p, '5-' + name.replace(/\W+/g, '-') + '-intro');
      await skipFirstRun(p); await pickBreed(p);
      for (const v of ['road', 'learn', 'trial', 'me']) { await tab(p, v); await healthy(p, name + ': the ' + v + ' tab'); const w = await wide(p); check(!w.length, name + ': nothing off the side of the ' + v + ' tab', w); }
      await shot(p, '5-' + name.replace(/\W+/g, '-') + '-me');
      await lesson(p, 1, { upTo: 3 }); const w1 = await wide(p); check(!w1.length, name + ': nothing off the side of a lesson card', w1);
      await lesson(p, 1, { open: false, from: 3 }); await p.click('button[data-act="lclose"]');
      check((await S(p)).learn[1] === true, name + ': a lesson can be finished');
      await toTest(p); await p.click('button[data-act="mcstart"]'); await mcAnswer(p, 2);
      const w2 = await wide(p); check(!w2.length, name + ': nothing off the side of the theory test', w2);
      await shot(p, '5-' + name.replace(/\W+/g, '-') + '-test');
      await startSim(p);
      const w3 = await wide(p); check(!w3.length, name + ': nothing off the side of the simulation', w3);
      await barCompact(p, name, !!font);
      await p.locator('#sim-bar [data-sim-act]').first().click();
      await healthy(p, name + ': the simulation answers a tap');
      await shot(p, '5-' + name.replace(/\W+/g, '-') + '-sim');
      await ctx.close();
    }
    /* At the usual 16px nothing changes: the bar folds on a screen 700 px tall or less, exactly as before the fold
       followed the text size (43.75em), and keeps every command on a taller one. */
    for (const [h, folded] of [[700, true], [701, false], [844, false]]) {
      const { ctx, p } = await phone(b, { viewport: { width: 390, height: h } });
      await p.goto(URL); await skipFirstRun(p); await pickBreed(p);
      await startSim(p);
      const f = await p.evaluate(() => !!document.querySelector('#sim-bar .sim-acts.folded'));
      check(f === folded, 'the 16px default, 390 x ' + h + ': the simulation\'s action bar is ' + (folded ? 'folded, as before' : 'in full, as before'), f);
      await ctx.close();
    }
  }

  /* ---------- 6. Two tabs: the stores kept apart from the progress, and the simulation ---------- */
  if (part(6)) {
    const SI = require('./lib/standins');
    /* Every trialrun.* key in the app's code, and how a second tab shares it (docs/robustness.md, "Two tabs"):
       merge (both tabs' items kept), take over (the other tab's copy replaces this one's when it saves), read (read
       from storage each time it is used, so there is nothing in memory to go stale), session (sessionStorage: one tab
       only), own (the progress, features/robust.js), lock (the simulation, features/simui/tablock.js) or library (the
       sign-in, which the Supabase library shares between tabs itself). A new key fails here until it is added. */
    const KEYS = {
      'trialrun.v1': 'own', 'trialrun.v1.unreadable': 'read', 'trialrun.v1.backup': 'read', 'trialrun.v1.changedAt': 'read', 'trialrun.v1.syncedAt': 'read', 'trialrun.auth': 'library',
      'trialrun.simtab.v1': 'lock', 'trialrun.companion.v1': 'merge', 'trialrun.pilot.v1': 'merge', 'trialrun.pay.v1': 'merge', 'trialrun.live.v1': 'merge',
      'trialrun.checkins.v1': 'take over', 'trialrun.lifecycle.v1': 'take over', 'trialrun.me.v1': 'take over', 'trialrun.notify.v1': 'take over',
      'trialrun.offline.v1': 'take over', 'trialrun.pilotsurveys.v1': 'take over', 'trialrun.podcasts.v1': 'take over', 'trialrun.rating.v1': 'take over',
      'trialrun.research.v1': 'take over', 'trialrun.sound.v1': 'take over', 'trialrun.widgets.v1': 'take over',
      'trialrun.ai.v1': 'read', 'trialrun.analytics.v1': 'read', 'trialrun.analytics.marks.v1': 'read', 'trialrun.council.v1': 'read', 'trialrun.experiments.v1': 'read',
      'trialrun.flags.remote.v1': 'read', 'trialrun.insurer.v1': 'read', 'trialrun.launch.v1': 'read', 'trialrun.push.v1': 'read', 'trialrun.referrals.v1': 'read',
      'trialrun.status.v1': 'read', 'trialrun.video.v1': 'read', 'trialrun.partners2.pack.v1': 'read',
      'trialrun.analytics.held.v1': 'session', 'trialrun.backer.code': 'session', 'trialrun.refocus': 'session', 'trialrun.review': 'session', 'trialrun.review.unreviewed': 'session',
      'trialrun.seasons.date': 'session', 'trialrun.species.reload': 'session', 'trialrun.track.reload': 'session'
    };
    {
      const found = new Set(), walk = (d) => { for (const f of fs.readdirSync(d)) { const x = path.join(d, f); if (fs.statSync(x).isDirectory()) { if (!/[\\/](admin|partners)$/.test(x)) walk(x); } else if (/\.js$/.test(f)) for (const m of fs.readFileSync(x, 'utf8').matchAll(/["'`](trialrun\.[\w.]+)["'`]/g)) found.add(m[1]); } };
      walk(path.join(ROOT, 'js'));
      const unknown = [...found].filter((k) => !KEYS[k]);
      check(!unknown.length, 'two tabs: every trialrun.* key the app keeps says how another tab shares it (' + found.size + ' keys)', unknown);
      const TAKERS = { merge: 0, 'take over': 0 };
      /* the key, or the constant holding it, handed to onOtherTab() somewhere in the app */
      const files = []; const w = (d) => { for (const f of fs.readdirSync(d)) { const x = path.join(d, f); if (fs.statSync(x).isDirectory()) w(x); else if (/\.js$/.test(f)) files.push(fs.readFileSync(x, 'utf8')); } }; w(path.join(ROOT, 'js', 'app'));
      const src = (k) => {
        const names = new Set(); for (const t of files) for (const m of t.matchAll(new RegExp('(\\w+)\\s*=\\s*["\'`]' + k.replace(/\./g, '\\.') + '["\'`]', 'g'))) names.add(m[1]);
        return files.some((t) => t.includes('onOtherTab("' + k + '"') || [...names].some((n) => new RegExp('onOtherTab\\((\\w+\\.)?' + n + '\\b').test(t)));
      };
      const missing = Object.entries(KEYS).filter(([k, how]) => how in TAKERS && found.has(k) && !src(k)).map(([k]) => k);
      check(!missing.length, 'two tabs: each store that merges or takes over registers with core/tabs.js', missing);
    }
    /* The stores themselves: the companion's logs, the pilot's outbox and the sound settings, with two tabs open */
    {
      const SAVE = { v: 1, ver: 2, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 7, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 50, learn: { done: {} } };
      const { ctx, p } = await phone(b);
      await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: SI.configJs({}, { companion: true, pilot: true }) }));
      await ctx.addInitScript(seed, JSON.stringify(SAVE));
      /* storage events for each key, counted, to see the tabs settle (no endless saving back and forth) */
      await ctx.addInitScript(() => { window.__ev = {}; window.addEventListener('storage', (e) => { window.__ev[e.key] = (window.__ev[e.key] || 0) + 1; }); });
      await p.goto(URL); await until(p, () => window.TR && TR.ready === true && typeof TR.addEntry === 'function' && typeof TR.pilotStore === 'function', { timeout: 20000 });
      const q = watch(await ctx.newPage()); require('./lib/ready')(q);
      await q.goto(URL); await until(q, () => window.TR && TR.ready === true && typeof TR.addEntry === 'function' && typeof TR.pilotStore === 'function', { timeout: 20000 });
      const CK = 'trialrun.companion.v1', PK = 'trialrun.pilot.v1';
      const stored = (pg, k) => pg.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), k);
      const ids = (d) => (d ? d.entries.filter((e) => !e.del).map((e) => e.id).sort() : []);
      /* the companion: the record set up in one tab, entries logged in both */
      await p.evaluate(() => TR.savePet({ species: 'dog', name: 'Biscuit', arrived: '2026-12-20', born: '' }));
      check(await until(q, () => TR.D.pet && TR.D.pet.name === 'Biscuit'), 'two tabs, companion: the record set up in one tab is in the other');
      const e1 = await q.evaluate(() => TR.addEntry('toilet', { what: 'wee', place: 'outside' }).id);
      await until(p, (id) => TR.D.entries.some((e) => e.id === id), e1);
      const e2 = await p.evaluate(() => TR.addEntry('meal', { ate: 'all' }).id);
      await until(q, (id) => TR.D.entries.some((e) => e.id === id), e2);
      check(JSON.stringify(ids(await stored(p, CK))) === JSON.stringify([e1, e2].sort()), 'two tabs, companion: entries logged in each tab are all kept (the last tab to save does not undo the other)', ids(await stored(p, CK)));
      /* both tabs saving at the same moment: the second tab writes a copy that lacks the first tab's latest entry */
      const e3 = await p.evaluate(() => TR.addEntry('sleep', { type: 'nap', end: null }).id);
      await until(q, (id) => TR.D.entries.some((e) => e.id === id), e3);
      const e4 = await q.evaluate(([k, e3]) => { const d = JSON.parse(localStorage.getItem(k)); const x = JSON.parse(JSON.stringify(d.entries.find((e) => e.id === e3))); d.entries = d.entries.filter((e) => e.id !== e3); x.id = crypto.randomUUID(); x.at = Date.now(); x.upd = Date.now(); d.entries.push(x); localStorage.setItem(k, JSON.stringify(d)); return x.id; }, [CK, e3]);
      await until(q, (id) => TR.D.entries.some((e) => e.id === id), e4);
      await p.waitForTimeout(500);
      const both = ids(await stored(p, CK));
      check([e1, e2, e3, e4].every((id) => both.includes(id)) && JSON.stringify(ids(await p.evaluate(() => TR.D))) === JSON.stringify(both) && JSON.stringify(ids(await q.evaluate(() => TR.D))) === JSON.stringify(both), 'two tabs, companion: two saves at the same moment are merged, in storage and in both tabs', { both, e3, e4 });
      /* an entry removed in one tab stays removed, even though the other tab still had it */
      await q.evaluate((id) => TR.removeEntry(id), e1);
      await until(p, (id) => !TR.D.entries.some((e) => e.id === id && !e.del), e1);
      await p.evaluate(() => TR.addEntry('meal', { ate: 'some' }));
      await p.waitForTimeout(400);
      check(!ids(await stored(p, CK)).includes(e1) && !ids(await q.evaluate(() => TR.D)).includes(e1), 'two tabs, companion: an entry removed in one tab does not come back from the other');
      /* the pilot's feedback outbox */
      const item = (w) => ({ id: crypto.randomUUID(), what: w, rating: null, context: {} });
      const a = await p.evaluate((it) => { const st = TR.pilotStore(); st.outbox.push(it); TR.savePilot(); return it.id; }, item('from the first tab'));
      await until(q, (id) => TR.pilotStore().outbox.some((x) => x.id === id), a);
      const bb = await q.evaluate((it) => { const st = TR.pilotStore(); st.outbox.push(it); TR.savePilot(); return it.id; }, item('from the second tab'));
      await until(p, (id) => TR.pilotStore().outbox.some((x) => x.id === id), bb);
      check(JSON.stringify((await stored(p, PK)).outbox.map((x) => x.id)) === JSON.stringify([a, bb]), 'two tabs, pilot: feedback waiting from both tabs is all kept');
      await q.evaluate((id) => { TR.dropFromOutbox([id]); TR.savePilot(); }, a);
      await until(p, (id) => !TR.pilotStore().outbox.some((x) => x.id === id), a);
      const c = await p.evaluate((it) => { const st = TR.pilotStore(); st.outbox.push(it); TR.savePilot(); return it.id; }, item('later, from the first tab'));
      await q.waitForTimeout(400);
      const ob = (await stored(p, PK)).outbox.map((x) => x.id);
      check(JSON.stringify(ob) === JSON.stringify([bb, c]) && JSON.stringify(await q.evaluate(() => TR.pilotStore().outbox.map((x) => x.id))) === JSON.stringify([bb, c]), 'two tabs, pilot: feedback sent from one tab is not sent again from the other', ob);
      /* settings (sound): changed in one tab, then another setting in the other: both kept */
      await q.evaluate(() => { TR.sndPrefs().fewer = true; TR.sndSave(); });
      await until(p, () => TR.sndPrefs().fewer === true);
      await p.evaluate(() => { TR.sndPrefs().captions = true; TR.sndSave(); });
      await q.waitForTimeout(300);
      const snd = await stored(p, 'trialrun.sound.v1');
      check(snd && snd.fewer === true && snd.captions === true && (await q.evaluate(() => TR.sndPrefs().captions === true)), 'two tabs, settings: a setting changed in each tab is kept (the other tab\'s is taken over first)', snd);
      /* The same setting changed in both tabs within the same few milliseconds: each tab gets the other's storage event
         after saving its own. Both must end with the copy saved last (not each with the other's): here the second
         tab's event for the first tab's older copy arrives after the second tab has saved its own. */
      const crossed = await q.evaluate(() => {
        const K = 'trialrun.sound.v1', older = Object.assign({}, TR.sndPrefs(), { fewer: false }), last = Object.assign({}, TR.sndPrefs(), { fewer: true, captions: false });
        localStorage.setItem(K, JSON.stringify(last));
        window.dispatchEvent(new StorageEvent('storage', { key: K, oldValue: null, newValue: JSON.stringify(older), storageArea: localStorage }));
        return [TR.sndPrefs().fewer, TR.sndPrefs().captions];
      });
      check(crossed.join() === 'true,false', 'two tabs, settings: the same setting changed in both tabs within milliseconds ends as the copy saved last (not the other tab\'s older one)', crossed);
      /* and they settle: nothing more is saved back and forth */
      const ev0 = [await p.evaluate(() => JSON.stringify(window.__ev)), await q.evaluate(() => JSON.stringify(window.__ev))];
      await p.waitForTimeout(1500);
      const ev1 = [await p.evaluate(() => JSON.stringify(window.__ev)), await q.evaluate(() => JSON.stringify(window.__ev))];
      check(ev0.join() === ev1.join(), 'two tabs: the tabs settle (no saving back and forth)', { ev0, ev1 });
      await healthy(p, 'two tabs, stores: the first tab'); await healthy(q, 'two tabs, stores: the second tab');
      await ctx.close();
    }
    /* The simulation played in two tabs at once */
    {
      const { ctx, p } = await phone(b);
      await p.goto(URL); await skipFirstRun(p); await pickBreed(p);
      await tab(p, 'trial');
      await p.waitForSelector('[data-sim="start"]');
      if (await p.locator('[data-sim-mode="quick"][aria-pressed="false"]').count()) await p.click('[data-sim-mode="quick"]');
      await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
      await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-bar [data-sim-act]');
      await p.waitForTimeout(2500);
      const q = watch(await ctx.newPage()); require('./lib/ready')(q);
      await q.goto(URL); await until(q, () => window.TR && TR.ready === true, { timeout: 20000 });
      await tab(q, 'trial');
      const said = await until(q, () => /open in another tab/.test(document.getElementById('view').innerText) && !!document.querySelector('#view [data-act="simhere"]'), { timeout: 10000 });
      check(said && !(await q.locator('#sim-play').count()), 'two tabs, simulation: the second tab says the game is open in another tab, with Play here instead (and does not show the game)', (await q.locator('#view').innerText()).slice(0, 200));
      await shot(q, '6-sim-other-tab');
      await healthy(q, 'two tabs, simulation: the second tab');
      check((await p.locator('#sim-play').count()) === 1, 'two tabs, simulation: the first tab carries on playing');
      /* the second tab does not save the game over the first */
      const seq0 = (await savedNow(p)).sim.saveSeq;
      await q.evaluate(() => { TR.save(); });
      await p.locator('#sim-bar [data-sim-act]').first().click();
      await p.waitForTimeout(2500);
      const s1 = await savedNow(p), inP = await p.evaluate(() => TR.S.sim.saveSeq);
      check(s1.sim.saveSeq >= seq0 && s1.sim.saveSeq === inP, 'two tabs, simulation: the saved game is the playing tab\'s, not the other tab\'s', { seq0, saved: s1.sim.saveSeq, inP });
      /* Play here instead: the game moves to the second tab, the first says so in turn */
      const tBefore = await p.evaluate(() => TR.sim().s.t);
      await q.click('#view [data-act="simhere"]');
      await q.waitForSelector('#sim-play');
      check(await until(p, () => /open in another tab/.test(document.getElementById('view').innerText) && !document.querySelector('#sim-play')), 'two tabs, simulation: after Play here instead, the first tab says the game is open in another tab');
      const tAfter = await q.evaluate(() => TR.sim().s.t);
      check(tAfter >= tBefore - 5, 'two tabs, simulation: the second tab carries on from where the first got to', { tBefore, tAfter });
      if (await q.locator('#sim-session').count()) await q.click('[data-sim-session="0"]');
      await q.waitForSelector('#sim-bar [data-sim-act]');
      await q.locator('#sim-bar [data-sim-act]').first().click();
      await q.waitForTimeout(2500);
      const s2 = await savedNow(q), inQ = await q.evaluate(() => TR.S.sim.saveSeq);
      check(s2.sim.saveSeq === inQ && s2.sim.saveSeq > s1.sim.saveSeq, 'two tabs, simulation: now the second tab\'s game is the one saved', { saved: s2.sim.saveSeq, inQ, before: s1.sim.saveSeq });
      await healthy(p, 'two tabs, simulation: the first tab after handing over'); await healthy(q, 'two tabs, simulation: the second tab playing');
      /* the second tab closed: the game comes back to the first */
      await q.close();
      check(await until(p, () => !!document.querySelector('#sim-play'), { timeout: 10000 }), 'two tabs, simulation: when the other tab is closed, the game is back in the first');
      await healthy(p, 'two tabs, simulation: the first tab again');
      await ctx.close();
    }
  }

  /* ---------- 6b. The other trials in two tabs at once: the old hour-by-hour trial (sim2 off), the kitten's
     hour-by-hour trial and the realistic kitten trial (kitSim). One tab plays at a time, as for the simulation
     (features/tablock.js): the second tab says so and never saves the game, "Play here instead" moves it, and closing
     the other tab gives it back. ---------- */
  if (part(6)) {
    const SI = require('./lib/standins');
    const PUPPY = { v: 1, ver: 2, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 7, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, house: { people: ['Ada'], duty: 0 }, xp: 50, learn: { done: {} } };
    const KITTEN = { v: 1, ver: 2, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', species: 'cat', speciesSet: true, pup: { name: 'Mog', look: 1 }, house: { people: ['Ada'], duty: 0 }, xp: 40, learn: { done: {} } };
    /* a card waiting for an answer stops the hour-by-hour clock: answer it (the first option, then carry on). The
       game on screen: the clock, or such a card. */
    const answerCard = async (p) => {
      for (let i = 0; i < 3; i++) {
        const opt = p.locator('#view [data-ev], #view [data-kev]').first();
        if (!(await opt.count())) return;
        await opt.click();
        const done = p.locator('#view [data-act="evdone"], #view [data-act="kevdone"]');
        if (await done.count()) await done.first().click();
      }
    };
    const TRIALS = [
      { name: 'the hour-by-hour trial (sim2 off)', flags: { sim2: false }, save: PUPPY, says: /puppy's trial/, game: '#live-clock, #view [data-ev], #view [data-act="evdone"]', clock: true, move: answerCard,
        start: async (p) => { await p.click('button[data-mode="quick"]'); await p.click('button[data-act="tstart"]'); },
        state: (p) => p.evaluate(() => JSON.stringify([TR.S.trial.day, TR.S.trial.hour, TR.S.trial.log[0]])),
        saved: (d) => JSON.stringify([d.trial.day, d.trial.hour, d.trial.log[0]]) },
      { name: 'the kitten\'s hour-by-hour trial', flags: { cats: true }, save: KITTEN, says: /kitten's trial/, game: '#live-clock, #k-event', clock: true, move: answerCard,
        start: async (p) => { await p.click('button[data-mode="quick"]'); await p.click('button[data-act="tstart"]'); },
        state: (p) => p.evaluate(() => JSON.stringify([TR.S.cat.trial.day, TR.S.cat.trial.hour, TR.S.cat.trial.log[0]])),
        saved: (d) => JSON.stringify([d.cat.trial.day, d.cat.trial.hour, d.cat.trial.log[0]]) },
      { name: 'the realistic kitten trial (kitSim)', flags: { cats: true, kitSim: true }, save: KITTEN, says: /kitten's trial/, game: '#ks',
        start: async (p) => { await until(p, () => window.TR && TR.kitsimReady === true, { timeout: 20000 }); await p.evaluate(() => { TR.S.view = 'trial'; TR.render(); }); await p.click('[data-act="ksstart"]'); },
        /* time moves only when asked: a quarter of an hour, or the first answer to a card that is waiting */
        move: async (p) => { const opt = p.locator('#ks [data-act="ksopt"]').first(); if (await opt.count()) await opt.click(); else await p.click('#ks [data-act="kswait"][data-min="15"]'); },
        state: (p) => p.evaluate(() => JSON.stringify(TR.S.cat.ksim.save)),
        saved: (d) => JSON.stringify(d.cat.ksim.save) }
    ];
    for (const T of TRIALS.filter((x, i) => !process.env.ROBUST_TRIAL || process.env.ROBUST_TRIAL.split(',').includes(String(i + 1)))) {
      const { ctx, p } = await phone(b);
      await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: SI.configJs({}, T.flags) }));
      await ctx.addInitScript(seed, JSON.stringify(T.save));
      /* the progress saved by the other tab, counted (the storage event fires only in the tabs that did not save) */
      await ctx.addInitScript(() => { window.__saves = 0; window.addEventListener('storage', (e) => { if (e.key === 'trialrun.v1') window.__saves++; }); });
      await p.goto(URL); await until(p, () => window.TR && TR.ready === true, { timeout: 20000 });
      await T.start(p); await p.waitForSelector(T.game);
      const q = watch(await ctx.newPage()); require('./lib/ready')(q);
      await q.goto(URL); await until(q, () => window.TR && TR.ready === true, { timeout: 20000 });
      if ((await q.evaluate(() => TR.S.view)) !== 'trial') await q.evaluate(() => { TR.S.view = 'trial'; TR.render(); });
      const said = await until(q, () => /open in another tab/.test(document.getElementById('view').innerText) && !!document.querySelector('#view [data-act="simhere"]'), { timeout: 10000 });
      check(said && !(await q.locator(T.game).count()) && T.says.test(await q.locator('#view').innerText()), T.name + ', two tabs: the second tab says the game is open in another tab (' + T.says.source + '), with Play here instead', (await q.locator('#view').innerText()).slice(0, 200));
      await shot(q, '6b-' + T.name.replace(/\W+/g, '-') + '-other-tab');
      check((await p.locator(T.game).count()) === 1, T.name + ', two tabs: the first tab carries on playing');
      /* the second tab never saves the game: nothing saved by it while the first plays on */
      await p.evaluate(() => { window.__saves = 0; });
      const before = await T.state(p);
      if (T.move) await T.move(p);
      await p.waitForTimeout(T.clock ? 6000 : 1500);
      const now = await T.state(p), saved = T.saved(await savedNow(p));
      check(now !== before, T.name + ', two tabs: the game moves on in the first tab', { before, now });
      check((await p.evaluate(() => window.__saves)) === 0 && saved === now, T.name + ', two tabs: the second tab saves nothing, and the saved game is the first tab\'s', { saves: await p.evaluate(() => window.__saves), saved: String(saved).slice(0, 80), now: String(now).slice(0, 80) });
      check((await T.state(q)) === saved, T.name + ', two tabs: the second tab has the first tab\'s game, taken over as it was saved');
      /* Play here instead: the game moves to the second tab, the first says so in turn and stops */
      await q.click('#view [data-act="simhere"]');
      await q.waitForSelector(T.game);
      check(await until(p, () => /open in another tab/.test(document.getElementById('view').innerText) && !!document.querySelector('#view [data-act="simhere"]')), T.name + ', two tabs: after Play here instead, the first tab says the game is open in another tab');
      const handed = await T.state(q);
      check(handed === saved || T.clock, T.name + ', two tabs: the second tab carries on from where the first got to');
      await q.evaluate(() => { window.__saves = 0; });
      if (T.move) await T.move(q);
      await q.waitForTimeout(T.clock ? 6000 : 1500);
      const qNow = await T.state(q), saved2 = T.saved(await savedNow(q));
      check(qNow !== handed && saved2 === qNow && (await q.evaluate(() => window.__saves)) === 0, T.name + ', two tabs: now the second tab plays and saves it, and the first saves nothing', { handed: String(handed).slice(0, 60), qNow: String(qNow).slice(0, 60), saves: await q.evaluate(() => window.__saves) });
      check((await T.state(p)) === saved2, T.name + ', two tabs: the first tab follows the second tab\'s game');
      await healthy(p, T.name + ', two tabs: the first tab after handing over'); await healthy(q, T.name + ', two tabs: the second tab playing');
      /* the second tab closed: the game comes back to the first, where the second left it */
      await q.close();
      check(await until(p, (sel) => !!document.querySelector(sel), T.game, { timeout: 10000 }), T.name + ', two tabs: when the other tab is closed, the game is back in the first', await p.evaluate(() => document.getElementById('view').innerText.slice(0, 120)));
      check((await T.state(p)) === saved2 || T.clock, T.name + ', two tabs: carrying on from the other tab\'s game');
      await healthy(p, T.name + ', two tabs: the first tab again');
      await ctx.close();
    }
  }

  await b.close(); server.close();
  if (errs.length) { console.log('\n' + errs.join('\n')); console.log(errs.length + ' problems'); process.exit(1); }
  console.log('robust: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
