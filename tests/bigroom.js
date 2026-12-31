/* The game's bigger room on tablets and computers (bigRoom flag, with wideLayouts; features/bigroom, css/bigroom.css,
   docs/bigroom.md).
   Checks:
   1. Flag off (as shipped): nothing of it is fetched at 1366 x 1024, before or after a key day; the game is laid out as
      the layouts for every screen size draw it (no room next door, no keys line, the stage unmarked, the puppy in your
      room); with bigRoom on but wideLayouts off, nothing either. config.js and the defaults ship it off, main.js wants
      both flags and a 900 px window, and the remote switches may turn it off, never on.
   2. A phone in portrait with it on (390 x 844, touch): nothing of it before the Road or after it, only the small
      watcher after the Road; the key day as before. A foldable opened mid-game (to 1024 x 768): the watcher brings the
      module, stylesheet and wording in, and the room next door appears in the same game (not redrawn, the clock kept).
      320 x 568: as before.
   3. Tablets and computers (1024 x 768 touch, 1366 x 1024 with a mouse, 1280 x 800, 1920 x 1080): your room and the room
      next door side by side, the needs and actions beside them (not below), larger targets (56 px actions, rooms bar
      and tools; the room's things at 56 px where the room is wide enough), nothing sideways, nothing cut off or on top of
      another, targets at least 24 px; the stage fits a 768 px tall screen. The puppy next door is drawn there (the same
      puppy button), "Go to the kitchen" sends the rooms bar's own command; at night only your room, as before.
   4. Keys on hover and focus: pointing at an action, the pause button or the puppy, or moving to one with Tab, shows its
      key in the line under the rooms ("Key O: Take outside"); Alt+Shift and off follow the Letter keys setting; the
      line is hidden from screen readers and on a touch-only tablet.
   5. Same simulation: one saved key day played with the same inputs (keys, a tap on the bowl, going next door by the
      room's own button with the flag on and by the rooms bar with it off, time passing, cards answered), then finished
      on the plan, with the flag on at 1366 x 1024 and off: the same inputs at the same minutes, the same engine state
      after every step, the same end-of-day save and debrief. The module never imports or calls the simulation.
   6. Resizing mid-game (a running key day at 1366 x 1024 through 600 x 960, 390 x 844 and back, a foldable folded and
      opened): the same game, not redrawn, still running; the room next door hidden while narrow, the puppy back in
      your room, and shown again.
   7. Light, dark, forced colours, reduced motion: drawn, axe (WCAG 2.2 AA) finds nothing, at 1024 x 768 and
      1366 x 1024; German and Welsh: the room next door and the keys line in the language, no wording key left.
   Screenshots in tests/shots/bigroom/.
   Run with: NODE_PATH=$(npm root -g) node tests/bigroom.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const ROOT = path.join(__dirname, '..', 'www'), DIR = path.join(__dirname, 'shots', 'bigroom') + path.sep;
fs.mkdirSync(DIR, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.vtt': 'text/vtt', '.mp4': 'video/mp4', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const LOCALE = { en: 'en-GB', de: 'de-DE', cy: 'cy-GB' };
const W = Object.fromEntries(['en', 'de', 'cy'].map((l) => [l, Object.assign({}, JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings-bigroom.json'), 'utf8')), JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings-sim.json'), 'utf8')))]));
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done', wee: true }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 40 };
const ON = { bigRoom: true };
const ours = (u) => /features\/bigroom\/|css\/bigroom\.css|strings-bigroom/.test(u);
const rel = (u) => u.replace(/^.*?\/\/[^/]+\//, '').split('?')[0];
/* BIGROOM_ONLY=3,5 runs only those sections (while working on them). */
const want = (n) => !process.env.BIGROOM_ONLY || process.env.BIGROOM_ONLY.split(',').includes(String(n));
/* Under tests/a11y.js (its hook) every screen is also drawn at 1280 px and put back, which brings the bigger room in on
   a phone as a window widened would: the checks that a phone has fetched none of it are this suite's own run's. */
const HOOKED = !!process.env.A11Y_OUT;

(async () => {
  await new Promise((r) => server.listen(0, r));
  const URL = 'http://localhost:' + server.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };
  const mk = async ({ flags = ON, lang = 'en', width = 1366, height = 1024, scheme = 'light', save = SAVE, touch = false, hash = '', motion = 'no-preference' } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, timezoneId: 'Europe/London', locale: LOCALE[lang], colorScheme: scheme, reducedMotion: motion, serviceWorkers: 'block' });
    if (save) await ctx.addInitScript(({ s, lang }) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', typeof s === 'string' ? s : JSON.stringify(Object.assign({}, s, { locale: lang }))); } }, { s: save, lang });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ locales: ['en', 'de', 'cy'] }, flags))});` }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ status: 204, body: '' }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.fetched = [];
    p.on('request', (r) => p.fetched.push(rel(r.url())));
    p.on('pageerror', (e) => errs.push(`FAIL uncaught (${lang} ${width}x${height}): ${e.message}`));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Failed to load resource|Service Worker|fonts|ERR_/.test(m.text())) errs.push(`FAIL console ${m.type()} (${lang} ${width}x${height}): ${m.text().slice(0, 300)}`); });
    p.on('dialog', (d) => d.accept());
    await p.goto(URL + hash);
    await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 20000 });
    return p;
  };
  const close = (p) => p.context().close();
  const shot = (p, n) => p.screenshot({ path: DIR + n.replace(/[^\w.-]+/g, '-') + '.png' });
  const frames = (p) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(`${v.id} ${n.target.join(' ')} ${n.html.slice(0, 120)}`);
    check(!bad.length, `axe (WCAG 2.2 AA) finds nothing: ${label}`, bad);
  };
  const tab = async (p, v) => { await p.click(`#tabs [data-go="${v}"]`); await p.waitForFunction((v) => TR.S.view === v && !document.getElementById('later-loading'), v); await p.waitForTimeout(150); };
  const startDay = async (p) => {
    await tab(p, 'trial');
    await p.waitForSelector('[data-sim="start"]');
    if (await p.locator('[data-sim-mode="quick"][aria-pressed="false"]').count()) await p.click('[data-sim-mode="quick"]');
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
    await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-bar [data-sim-act]');
    await p.waitForTimeout(300);
  };
  /* Cards answered with their first choice, through the card's own buttons. */
  const answerCards = async (p) => {
    for (let i = 0; i < 6 && (await p.locator('#sim-card [data-sim-opt]').count()); i++) {
      await p.locator('#sim-card [data-sim-opt]').first().click();
      await p.click('#sim-card [data-sim="choose"]'); await p.waitForTimeout(120);
    }
  };
  const pause = async (p) => {
    if (!(await p.evaluate(() => !!TR.S.sim.paused))) await p.click('[data-sim="pause"]');
    await answerCards(p);
    await p.waitForSelector('#sim-pausedcard', { timeout: 8000 });
  };
  /* What a person would notice (as tests/devices.js): sideways scrolling, controls cut off or on top of each other, small
     targets. Controls inside a room are left out of the overlap check (the puppy walks over the bowl on purpose). */
  const audit = async (p) => { await frames(p); return p.evaluate(() => {
    const vw = document.documentElement.clientWidth, view = document.getElementById('view');
    const SEL = 'a[href], button, input, select, textarea, summary, [role="button"], [tabindex]:not([tabindex="-1"])';
    const shown = (e) => { if (e.closest('.sr-only, [hidden], [inert]')) return false; if (e.checkVisibility && !e.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true, opacityProperty: true })) return false; const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const seen = (e) => { let r = e.getBoundingClientRect(), L = r.left, T = r.top, Rr = r.right, B = r.bottom; for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const s = getComputedStyle(a); if (!/auto|scroll|hidden|clip/.test(s.overflowY + s.overflowX)) continue; const q = a.getBoundingClientRect(); L = Math.max(L, q.left); T = Math.max(T, q.top); Rr = Math.min(Rr, q.right); B = Math.min(B, q.bottom); } return { left: L, top: Math.max(T, 0), right: Rr, bottom: Math.min(B, innerHeight) }; };
    const name = (e) => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.dataset.simAct ? '[sim=' + e.dataset.simAct + ']' : '') + '.' + [...e.classList].slice(0, 2).join('.')) + ' "' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24) + '"';
    const els = [...document.querySelectorAll('#app ' + SEL.split(', ').join(', #app '))].filter(shown);
    const clipped = [], small = [], overlaps = [];
    for (const e of els) {
      const r = e.getBoundingClientRect();
      if (r.left < -1 || r.right > vw + 1) { clipped.push(name(e) + ' off the screen'); continue; }
      for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
        const s = getComputedStyle(a); if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
        const q = a.getBoundingClientRect(), scroller = /auto|scroll/.test(s.overflowY);
        if (r.left < q.left - 1 || r.right > q.right + 1 || (!scroller && (r.top < q.top - 1 || r.bottom > q.bottom + 1))) { clipped.push(name(e) + ' cut off by ' + (a.id || a.className)); break; }
      }
      if (getComputedStyle(e).display !== 'inline' && (r.width < 23.5 || r.height < 23.5)) small.push(name(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    }
    const free = els.filter((e) => !e.closest('#sim-scene, #br-next') && !(getComputedStyle(e.closest('.sim-bar') || e).position === 'sticky'));
    for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) {
      const A = free[i], B = free[j]; if (A.contains(B) || B.contains(A)) continue;
      const a = seen(A), c = seen(B), w = Math.min(a.right, c.right) - Math.max(a.left, c.left), h = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
      if (w > 2 && h > 2) overlaps.push(name(A) + ' / ' + name(B));
    }
    const sideways = document.scrollingElement.scrollWidth > vw + 1 || (view && view.scrollWidth > view.clientWidth + 1);
    return { sideways, clipped: clipped.slice(0, 6), small: small.slice(0, 6), overlaps: overlaps.slice(0, 6) };
  }); };
  const healthy = async (p, label) => {
    const a = await audit(p);
    check(!a.sideways, label + ': nothing scrolls sideways');
    check(!a.clipped.length, label + ': no control cut off', a.clipped);
    check(!a.overlaps.length, label + ': no control on top of another', a.overlaps);
    check(!a.small.length, label + ': every target at least 24 x 24 (2.5.8)', a.small);
  };
  /* Where the game's parts are, and what the bigger room has drawn. */
  const geo = (p) => p.evaluate(() => {
    const R = (s) => { const n = typeof s === 'string' ? document.querySelector(s) : s; if (!n || !n.getClientRects().length) return null; const r = n.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
    const stage = document.getElementById('sim-stage'), pane = document.getElementById('br-next'), pup = document.getElementById('sim-pup');
    const min = (sel) => Math.min(...[...document.querySelectorAll(sel)].filter((n) => n.getClientRects().length).map((n) => n.getBoundingClientRect().height));
    return { vw: innerWidth, vh: innerHeight, br: document.documentElement.classList.contains('br'), mark: stage && stage.dataset.br, stage: R(stage), scene: R('#sim-scene'), pane: pane && !pane.hidden ? R(pane) : null, paneRoom: pane && !pane.hidden ? pane.dataset.room : null, go: R('#br-next .br-go'), bar: R('#sim-bar'), rooms: R('#sim-rooms'), tip: R('#br-keytip'),
      pupIn: pup && pup.parentElement.id, pupShown: !!pup && !pup.hidden && !!pup.getClientRects().length, room: document.getElementById('sim-scene').dataset.room,
      acts: min('#sim-bar [data-sim-act]'), roomBtn: min('#sim-rooms .sim-room'), tools: min('.sim-tools .btn'), obj: min('#sim-scene .sim-obj') };
  });
  const sim = (p) => p.evaluate(() => { const v = TR.sim().getView(); return { t: TR.sim().s.t, here: v.player.room, pup: v.puppy.room, night: v.clock.isNight, clock: document.querySelector('#sim-status .clock').textContent.trim() }; });

  /* ---------- 1. Flag off (as shipped) ---------- */
  if (want(1)) {
    check(/^\s+bigRoom: false,?\s*$/m.test(CONFIG), 'www/config.js ships with bigRoom off');
    check(/^\s+bigRoom: false,/m.test(fs.readFileSync(path.join(ROOT, 'js', 'app', 'core', 'flags.js'), 'utf8')), 'core/flags.js DEFAULTS has bigRoom off');
    const MAIN = fs.readFileSync(path.join(ROOT, 'js', 'app', 'main.js'), 'utf8');
    const line = /^later\(\(\) => on\("bigRoom"\)\(\) && on\("wideLayouts"\)\(\), "bigRoom", \(\) => import\("\.\/features\/bigroom\/index\.js"\), \{ after: true, css: "bigroom", media: "([^"]+)" \}\);$/m.exec(MAIN);
    const watchLine = /^later\(\(\) => on\("bigRoom"\)\(\) && on\("wideLayouts"\)\(\), "bigRoomWatch", \(\) => import\("\.\/features\/bigroom\/watch\.js"\), \{ after: true, media: "not all and ([^"]+)" \}\);$/m.exec(MAIN);
    const WATCH = fs.readFileSync(path.join(ROOT, 'js', 'app', 'features', 'bigroom', 'watch.js'), 'utf8'), INDEX = fs.readFileSync(path.join(ROOT, 'js', 'app', 'features', 'bigroom', 'index.js'), 'utf8');
    const q = (src, name) => (new RegExp(`export const ${name} = "([^"]+)"`).exec(src) || [])[1];
    check(!!line && !!watchLine && line[1] === '(min-width: 56.25em)' && watchLine[1] === line[1] && q(WATCH, 'BR_WATCH_MEDIA') === line[1] && q(INDEX, 'BR_WIDE') === line[1],
      'main.js wants it with bigRoom and wideLayouts on, after the first screen, on a window 900 px (56.25 em) wide only; the watcher only on a narrower one; the queries agree');
    const LAST = MAIN.indexOf('import "./core/remote-flags.js";');
    check(LAST > MAIN.indexOf('"bigRoomWatch"'), 'the later(...) lines come before the final fetch hints');
    /* drawing only: the module reaches the simulation through the screen parts play.js registers, never by import */
    check(!/from\s+"\.\.\/(sim|simui)\//.test(INDEX + WATCH) && !/import\("\.\.\/(sim|simui)\//.test(INDEX + WATCH) && !/\.act\(|\.step\(|doAct|command\(/.test(INDEX + WATCH), 'features/bigroom imports nothing of the simulation and sends it no command');
    const RF = await import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(ROOT, 'js', 'app', 'core', 'remote-flags.js'))).toString('base64'));
    check(RF.REMOTE_POLICY.bigRoom && RF.REMOTE_POLICY.bigRoom.off === true && RF.REMOTE_POLICY.bigRoom.on === false, 'the remote switches may turn it off, never on');
    const on = RF.applyRemote({ bigRoom: false }, { bigRoom: true }, {}), off = RF.applyRemote({ bigRoom: true }, { bigRoom: false }, {});
    check(on.flags.bigRoom === false && off.flags.bigRoom === false, 'a remote switch on is refused, a remote switch off is applied', [on.refused, off.applied]);

    for (const [label, flags] of [['flag off (as shipped)', {}], ['bigRoom on, wideLayouts off', { bigRoom: true, wideLayouts: false }]]) {
      const p = await mk({ flags });
      await startDay(p); await pause(p);
      const g = await geo(p);
      check(!p.fetched.some(ours), `${label}, 1366x1024: nothing of it is fetched, before or after a key day`, p.fetched.filter(ours));
      check(!g.br && !g.mark && !g.pane && !g.tip && g.pupIn === 'sim-scene' && !(await p.$('#br-next')), `${label}: the game as before (no room next door, no keys line, the stage unmarked, the puppy in your room)`, g);
      if (!flags.wideLayouts && flags.wideLayouts !== false) {
        /* as the layouts for every screen size draw it: the room beside the panel (css/devices.css), 48 px actions */
        check(g.bar.l >= g.stage.r - 1 && g.acts < 56, `${label}: the room beside its panel as css/devices.css lays it out, the actions their usual size`, g);
        await shot(p, 'flag-off-1366x1024-game');
      } else check(g.stage.w <= 460, `${label}: the phone column`, g.stage);
      await close(p);
    }
  }

  /* ---------- 2. A phone in portrait, and a foldable opened mid-game ---------- */
  if (want(2)) {
    {
      const p = await mk({ width: 390, height: 844, touch: true });
      await p.evaluate(() => TR.laterLoaded); await p.waitForTimeout(300);
      if (!HOOKED) check(!p.fetched.some((u) => ours(u) && !/bigroom\/watch\.js/.test(u)) && p.fetched.includes('js/app/features/bigroom/watch.js'), 'flag on, a phone in portrait (390x844): none of it is fetched, only the small watcher after the Road', p.fetched.filter(ours));
      await startDay(p); await pause(p);
      const g = await geo(p);
      check((HOOKED || !g.br) && !g.pane && !g.tip && g.pupIn === 'sim-scene', 'flag on, a phone in portrait: the key day as before', g);
      if (!HOOKED) check(!p.fetched.some((u) => ours(u) && !/bigroom\/watch\.js/.test(u)), 'flag on, a phone in portrait: still nothing of it after a key day');
      /* a foldable opened (or a tablet turned, a window widened) while the game runs */
      await p.click('[data-sim="pause"]'); await p.waitForTimeout(300);
      await p.evaluate(() => { document.getElementById('sim-play').__mark = 1; });
      const before = await sim(p);
      await p.setViewportSize({ width: 1024, height: 768 });
      await p.waitForFunction(() => document.documentElement.classList.contains('br') && document.getElementById('br-next'), null, { timeout: 10000 });
      await p.evaluate(() => TR.bigRoomLoaded);
      await p.waitForTimeout(1500);
      const after = await sim(p), g2 = await geo(p);
      check(['js/app/features/bigroom/index.js', 'css/bigroom.css', 'content/en/strings-bigroom.json'].every((f) => p.fetched.includes(f)), 'opened to 1024x768: the module, its stylesheet and wording come in', p.fetched.filter(ours));
      check(await p.evaluate(() => document.getElementById('sim-play').__mark === 1 && !TR.S.sim.paused) && after.t > before.t, 'opened mid-game: the same game, not redrawn, still running', [before, after]);
      check(g2.mark === 'two' && !!g2.pane && g2.pane.l >= g2.scene.r - 1, 'opened mid-game: the room next door beside yours', g2);
      await p.click('[data-sim="pause"]');
      await close(p);
    }
    {
      const p = await mk({ width: 320, height: 568, touch: true });
      await startDay(p); await pause(p);
      const g = await geo(p);
      check((HOOKED || (!g.br && !g.mark)) && !g.pane && !g.tip && g.pupIn === 'sim-scene', '320x568 with it on: the game as before', g);
      if (!HOOKED) check(!p.fetched.some((u) => ours(u) && !/bigroom\/watch\.js/.test(u)), '320x568 with it on: none of it fetched');
      await healthy(p, '320x568 with it on, a key day');
      await close(p);
    }
  }

  /* ---------- 3. Tablets and computers ---------- */
  if (want(3)) for (const [w, h, touch] of [[1024, 768, true], [1366, 1024, false], [1280, 800, false], [1920, 1080, false]]) {
    const label = `${w}x${h}${touch ? ' touch' : ''}`;
    const p = await mk({ width: w, height: h, touch });
    await startDay(p);
    check(['js/app/features/bigroom/index.js', 'css/bigroom.css', 'content/en/strings-bigroom.json'].every((f) => p.fetched.includes(f)) && !p.fetched.includes('js/app/features/bigroom/watch.js'), `${label}: the module, stylesheet and wording, not the watcher`, p.fetched.filter(ours));
    await pause(p);
    const g = await geo(p);
    check(g.mark === 'two' && !!g.pane && Math.abs(g.pane.t - g.scene.t) <= 1 && g.pane.l >= g.scene.r - 1 && Math.abs(g.pane.h - g.scene.h) <= 1, `${label}: your room and the room next door side by side, the same height`, g);
    check(g.bar.l >= g.stage.r - 1 && g.bar.t < g.scene.b, `${label}: the needs and actions beside the rooms, not below`, g);
    check(g.stage.w >= (g.stage.w + g.bar.w) * 0.6, `${label}: the stage takes about two thirds of the game's width`, [g.stage.w, g.bar.w]);
    check(g.acts >= 55.5 && g.roomBtn >= 55.5 && g.tools >= 55.5 && g.go.h >= 47.5, `${label}: larger targets (actions, rooms bar and tools 56 px, "Go to..." 48 px)`, g);
    if (g.scene.w >= 360) check(g.obj >= 55.5, `${label}: the room's things at 56 px (the room is ${g.scene.w} px wide)`, g.obj);
    check(g.rooms.b <= h, `${label}: the rooms and the rooms bar fit the screen without scrolling (${g.rooms.b} of ${h} px)`, g.rooms);
    await healthy(p, label + ', a key day');
    await shot(p, `${w}x${h}-game`);
    /* the room next door: its things are pictures, its one control is the rooms bar's command */
    const pane = await p.evaluate(() => { const n = document.getElementById('br-next'); return { role: n.getAttribute('role'), label: n.getAttribute('aria-label'), controls: [...n.querySelectorAll('button, [tabindex], [data-sim-obj]')].map((x) => x.className), go: n.querySelector('.br-go').dataset.simRoom, text: n.querySelector('.br-go').textContent, art: n.querySelector('.br-art').getAttribute('aria-hidden') }; });
    check(pane.role === 'group' && /next door/.test(pane.label) && pane.controls.length === 1 && pane.controls[0] === 'br-go' && pane.art === 'true' && pane.text === 'Go to the ' + (pane.go === 'living' ? 'living room' : pane.go), `${label}: the room next door is a named group, its things pictures (hidden from screen readers), one "Go to the..." button`, pane);
    if (w === 1366) {
      /* the puppy next door, drawn there: go next door (the room's own button: the rooms bar's command), the puppy stays */
      const s0 = await sim(p), next = g.paneRoom;
      await p.click('#br-next .br-go'); await p.waitForTimeout(300);
      const s1 = await sim(p), g1 = await geo(p);
      check(s1.here === next && s1.t === s0.t, `${label}: "Go to the ${next}" next door moves you there, as the rooms bar does`, [s0, s1]);
      check(s1.pup === s0.pup && g1.paneRoom === s0.pup && g1.pupIn === 'br-next' && g1.pupShown, `${label}: the puppy, left in the ${s0.pup}, is drawn next door, the same puppy button`, [s1, g1]);
      const inputs = await p.evaluate(() => TR.sim().s.inputs.slice(-1).map((r) => r.a));
      check(inputs.length === 1 && inputs[0].type === 'goTo' && inputs[0].room === next, `${label}: the command sent is the rooms bar's (goTo ${next})`, inputs);
      await healthy(p, label + ', the puppy next door');
      await shot(p, `${w}x${h}-puppy-next-door`);
      /* and back through the rooms bar: the puppy in your room again */
      await p.click(`#sim-rooms [data-sim-room="${s0.here}"]`); await p.waitForTimeout(300);
      const g2 = await geo(p);
      check(g2.pupIn === 'sim-scene' && g2.pupShown, `${label}: back in the ${s0.here}, the puppy in your room`, g2);
      /* at night (the bedroom), only your room, as before */
      await p.evaluate(() => { const m = TR.sim(); for (let i = 0; i < 300 && !m.getView().clock.isNight; i++) { const r = m.step(60); if (m.cardView()) { const c = m.cardView(); m.act({ type: 'decide', option: c.options[0].id }); } } TR.refresh(true); });
      await p.waitForTimeout(200);
      const night = await p.evaluate(() => TR.sim().getView().clock.isNight), g3 = await geo(p);
      check(night && g3.mark === 'one' && !g3.pane && g3.pupIn === 'sim-scene', `${label}: at night only your room (the bedroom), as before`, g3);
      await shot(p, `${w}x${h}-night`);
    }
    await close(p);
  }

  /* ---------- 4. Keys on hover and focus ---------- */
  if (want(4)) {
    const p = await mk();
    await startDay(p); await pause(p);
    const tip = () => p.evaluate(() => document.getElementById('br-keytip').textContent);
    check(await p.evaluate(() => { const n = document.getElementById('br-keytip'); return n.getAttribute('aria-hidden') === 'true' && getComputedStyle(n).display === 'block'; }), 'the keys line is shown with a mouse, hidden from screen readers (they have aria-keyshortcuts)');
    await p.hover('#sim-status .clock');
    check(await tip() === W.en['bigroom.keytip_idle'], 'away from the controls it says how to see a key', await tip());
    await p.hover('#sim-bar [data-sim-act="takeOut"]');
    check(await tip() === 'Key O: Take outside', 'pointing at Take outside: "Key O: Take outside"', await tip());
    await p.hover('[data-sim="pause"]');
    check(/^Key Esc: /.test(await tip()), 'pointing at the pause button: Esc', await tip());
    await p.hover('#sim-pup');
    check(await tip() === 'Key P: ' + W.en['bigroom.pup'], 'pointing at the puppy: P', await tip());
    /* by keyboard: Tab to an action */
    await p.focus('#sim-bar [data-sim-act="phoneVet"]'); await p.keyboard.press('Tab');
    const focused = await p.evaluate(() => document.activeElement.getAttribute('aria-keyshortcuts'));
    check(!!focused && (await tip()).startsWith('Key ' + (focused === 'Space' ? 'Space' : focused) + ': '), 'moving to an action with Tab shows its key', [focused, await tip()]);
    /* the Letter keys setting: Alt+Shift, then off */
    await p.evaluate(() => { TR.simS().settings.keys = 'modifier'; TR.rerender(); });
    await p.hover('#sim-bar [data-sim-act="takeOut"]');
    check(await tip() === 'Key Alt+Shift+O: Take outside', 'with letter keys on Alt+Shift: "Key Alt+Shift+O"', await tip());
    await p.evaluate(() => { TR.simS().settings.keys = 'off'; TR.rerender(); });
    await p.hover('#sim-bar [data-sim-act="takeOut"]');
    check(await tip() === W.en['bigroom.keytip_idle'], 'with letter keys off: no letter shown', await tip());
    await p.hover('[data-sim="pause"]');
    check(/^Key Esc: /.test(await tip()), 'with letter keys off: Esc still shown (it still works)', await tip());
    await p.evaluate(() => { TR.simS().settings.keys = 'single'; TR.rerender(); });
    await close(p);
    /* a touch-only tablet: no line */
    const t = await mk({ width: 1024, height: 768, touch: true });
    await startDay(t); await pause(t);
    check(await t.evaluate(() => getComputedStyle(document.getElementById('br-keytip')).display === 'none'), 'a touch-only tablet: no keys line');
    await close(t);
  }

  /* ---------- 5. Same simulation: a seed plays the same with it on or off ---------- */
  if (want(5)) {
    /* one saved key day, paused at its start */
    let saved;
    {
      const p = await mk({ flags: {} });
      await startDay(p); await pause(p);
      await p.evaluate(() => TR.persist(true));
      saved = await p.evaluate(() => localStorage.getItem('trialrun.v1'));
      await close(p);
    }
    /* The same script each time: time passes in steps of the simulation's own clock (the game stays paused, so no real
       time slips in), with keys, taps and the rooms. "next" goes next door: with the flag on by the room next door's own
       button, with it off by the rooms bar (the room the flag-on run went to). */
    const SCRIPT = [['key', 'o'], ['step', 6], ['next'], ['step', 4], ['key', 's'], ['step', 12], ['back'], ['obj', 'bowl'], ['step', 9], ['key', 't'], ['step', 5], ['key', 'd'], ['next'], ['step', 30], ['key', 'r'], ['back'], ['step', 45], ['obj', 'water'], ['key', 'o'], ['step', 60]];
    const play = async (flags, rooms) => {
      const p = await mk({ flags, save: saved, hash: '#trial' });
      await p.waitForSelector('#sim-play'); await p.waitForTimeout(300);
      await answerCards(p);
      const trace = [], went = [];
      let i = 0, lastFrom = null;
      const state = () => p.evaluate(() => { const m = TR.sim(); return JSON.stringify(m.s); });
      for (const [k, arg] of SCRIPT) {
        if (k === 'key') { await p.keyboard.press(arg); }
        else if (k === 'step') { await p.evaluate((n) => { TR.sim().step(n); TR.refresh(true); }, arg); }
        else if (k === 'obj') { const n = p.locator(`#sim-scene [data-sim-obj="${arg}"]`); if (await n.count()) await n.dispatchEvent('click'); }
        else {
          const here = await p.evaluate(() => TR.sim().getView().player.room);
          let to;
          if (rooms) to = rooms[i];
          else if (k === 'next') to = await p.evaluate(() => { const n = document.getElementById('br-next'); return n && !n.hidden ? n.dataset.room : null; });
          else to = lastFrom;
          if (k === 'next') lastFrom = here;
          if (to && to !== here) { if (!rooms && k === 'next') await p.click('#br-next .br-go'); else await p.click(`#sim-rooms [data-sim-room="${to}"]`); }
          went.push(to); i++;
        }
        await answerCards(p);
        await p.waitForTimeout(60);
        trace.push(await state());
      }
      const inputs = await p.evaluate(() => TR.sim().s.inputs.map((r) => JSON.stringify(r)));
      await p.click('[data-sim="endDay"]'); await p.waitForFunction(() => TR.S.sim.phase !== 'play', null, { timeout: 15000 });
      await p.waitForTimeout(300);
      const end = await p.evaluate(() => ({ save: JSON.stringify(TR.S.sim.save), phase: TR.S.sim.phase, debrief: document.getElementById('view').innerText.replace(/\s+/g, ' ').slice(0, 4000) }));
      const usedPane = flags.bigRoom ? await p.evaluate(() => !!document.documentElement.classList.contains('br')) : false;
      await close(p);
      return { trace, inputs, end, rooms: went, usedPane };
    };
    const A = await play({ bigRoom: true }, null);
    const B = await play({}, A.rooms);
    const C = await play({ bigRoom: true, wideLayouts: false }, A.rooms);
    check(A.usedPane && A.rooms.filter(Boolean).length >= 3, 'with the flag on, the script went next door by the room next door\'s own button', A.rooms);
    check(A.inputs.length >= 8 && JSON.stringify(A.inputs) === JSON.stringify(B.inputs), `the same inputs at the same minutes, flag on and off (${A.inputs.length})`, [A.inputs.slice(-3), B.inputs.slice(-3)]);
    const diverged = A.trace.findIndex((s, k) => s !== B.trace[k]);
    check(diverged === -1 && A.trace.length === SCRIPT.length, `the same engine state after every one of the ${SCRIPT.length} steps, flag on and off`, diverged);
    if (process.env.BIGROOM_DEBUG) { const d = (x, y) => { let k = 0; while (k < x.length && x[k] === y[k]) k++; return [k, x.slice(k - 80, k + 120), y.slice(k - 80, k + 120)]; }; console.log('save', A.end.save === B.end.save, d(A.end.save, B.end.save)); console.log('debrief', d(A.end.debrief, B.end.debrief)); }
    check(A.end.phase === B.end.phase && A.end.save === B.end.save && A.end.debrief === B.end.debrief, 'finished on the plan: the same end-of-day save and the same debrief, flag on and off', [A.end.phase, B.end.phase]);
    check(JSON.stringify(C.inputs) === JSON.stringify(A.inputs) && C.end.save === A.end.save, 'and with wideLayouts off too (the phone column): the same');
  }

  /* ---------- 6. Resizing mid-game ---------- */
  if (want(6)) {
    const p = await mk();
    await startDay(p); await pause(p);
    await p.click('[data-sim="pause"]'); await p.waitForTimeout(400);
    await p.evaluate(() => { document.getElementById('sim-play').__mark = 1; });
    let last = await sim(p);
    for (const [w, h] of [[600, 960], [390, 844], [844, 390], [1366, 1024], [1024, 768], [1280, 800]]) {
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(600);
      /* the next minute on its clock, or a card that stops it (a game minute takes about a second) */
      await p.waitForFunction((t) => TR.sim().s.t !== t || !!document.getElementById('sim-card'), last.t, { timeout: 10000 }).catch(() => {});
      const s = await sim(p), g = await geo(p), wide = w / 16 >= 56.25, card = await p.evaluate(() => !!document.getElementById('sim-card'));
      check(await p.evaluate(() => document.getElementById('sim-play').__mark === 1 && !TR.S.sim.paused) && (s.t > last.t || card), `resized to ${w}x${h}: the same game, not redrawn, still running`, [last, s, card]);
      if (wide) check(g.mark === 'two' && !!g.pane, `resized to ${w}x${h}: the room next door`, g);
      else check(!g.pane && (g.pupIn === 'sim-scene') && (!g.tip), `resized to ${w}x${h}: your room alone, the puppy in it, no keys line`, g);
      if (!wide) await healthy(p, `resized to ${w}x${h} mid-game`);
      if (card) await answerCards(p);
      last = await sim(p);
    }
    await p.click('[data-sim="pause"]');
    await close(p);
  }

  /* ---------- 7. Light, dark, forced colours, reduced motion; German and Welsh ---------- */
  if (want(7)) {
    for (const [w, h] of [[1024, 768], [1366, 1024]]) for (const [scheme, forced, motion] of [['light', 'none', 'no-preference'], ['dark', 'none', 'no-preference'], ['light', 'active', 'reduce']]) {
      const label = `${w}x${h} ${scheme}${forced === 'active' ? ', forced colours' : ''}${motion === 'reduce' ? ', reduced motion' : ''}`;
      const p = await mk({ width: w, height: h, scheme, motion });
      await startDay(p); await pause(p);
      const g = await geo(p);
      check(g.mark === 'two' && !!g.pane, `${label}: the two rooms`, g);
      if (motion === 'reduce') check(await p.evaluate(() => [...document.querySelectorAll('#sim-stage *')].every((n) => getComputedStyle(n).animationName === 'none' || n.closest('.sim-pup'))), `${label}: nothing of it moves`);
      /* forced colours (Windows contrast themes) switched on for the look only: the system picks the colours there, so
         axe's contrast check does not apply (and the accessibility hook's scans run without it) */
      if (forced === 'active') {
        await p.emulateMedia({ forcedColors: 'active' }); await frames(p);
        const f = await p.evaluate(() => ({ go: getComputedStyle(document.querySelector('.br-go')).borderTopStyle, pics: [...document.querySelectorAll('#br-next .sim-obj')].every((n) => getComputedStyle(n).borderTopStyle === 'none' || getComputedStyle(n).borderTopWidth === '0px'), two: document.getElementById('sim-stage').dataset.br }));
        check(f.go !== 'none' && f.pics && f.two === 'two', `${label}: the two rooms, the "Go to..." button keeps its border, the pictures next door none (they are not buttons)`, f);
      } else await axe(p, label + ', a key day');
      await shot(p, `${w}x${h}-${scheme}${forced === 'active' ? '-forced' : ''}${motion === 'reduce' ? '-reduced' : ''}`);
      await close(p);
    }
    for (const lang of ['de', 'cy']) {
      const p = await mk({ lang });
      await startDay(p); await pause(p); await p.hover('#sim-status .clock');
      const r = await p.evaluate(() => ({ go: document.querySelector('#br-next .br-go').textContent, label: document.getElementById('br-next').getAttribute('aria-label'), tip: document.getElementById('br-keytip').textContent, text: document.getElementById('view').innerText }));
      check(r.tip === W[lang]['bigroom.keytip_idle'] && r.go.startsWith(W[lang]['sim.ui.room_button'].split('{room}')[0]) && r.label.endsWith(W[lang]['bigroom.next_door'].split('{room}')[1]), `${lang}: the room next door and the keys line in ${lang}`, r);
      await p.hover('#sim-bar [data-sim-act="takeOut"]');
      const tip = await p.evaluate(() => document.getElementById('br-keytip').textContent);
      check(tip.startsWith(W[lang]['bigroom.keytip'].split('{key}')[0] + 'O'), `${lang}: "${tip}"`);
      check(!/\bbigroom\.|sim\.ui\./.test(r.text + r.go + r.label + tip), `${lang}: no wording key left on screen`);
      await axe(p, `${lang}, a key day`);
      await shot(p, `1366x1024-${lang}`);
      await close(p);
    }
    const en = Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'en', 'strings-bigroom.json'), 'utf8')));
    for (const lang of ['de', 'cy']) {
      const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', lang, 'strings-bigroom.json'), 'utf8'));
      check(en.every((k) => typeof d[k] === 'string' && d[k]) && Object.keys(d).length === en.length, `${lang}: every English key translated (draft)`);
    }
  }

  await b.close(); server.close();
  if (errs.length) { console.log('\n' + errs.join('\n')); process.exit(1); }
  console.log('\nbigroom: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
