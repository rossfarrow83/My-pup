/* Every screen size: the device test lab (wideLayouts flag, on as shipped; features/devices, css/devices.css,
   docs/devices.md).
   Checks:
   1. As shipped: a phone in portrait (touch, 390 x 844 and 360 x 800) fetches nothing of the layouts before the Road,
      only the small watcher after it, and is the phone column as before; turned on its side (844 x 390) the layouts
      come in without redrawing the Road or a key day under way (the rail on the left, the same screen and scroll),
      and stay when it turns back. A tablet (1024 x 768, touch) has them before the first screen, and the watcher does
      nothing. Switched off (wideLayouts: false): nothing of it is fetched, the watcher included; at 1280 px and on a
      phone on its side the app is the phone column it always was (460 px, the tab bar at the bottom, no side panel,
      no shortcut list, no key on the game's buttons). The remote switches may only turn it off.
   2. The lab (with onboarding2 and lifeEvents, as shipped): 14 viewports from a 320 x 568 phone to a
      1920 x 1080 desktop, portrait and landscape, foldable and iPads. At each: the first run, the Road, a lesson, a key
      day of the game and Me are drawn; nothing scrolls sideways; no button, link or field is cut off by the screen or
      a box, or overlaps another; every target is at least 24 x 24 (WCAG 2.5.8); lines of text stay at a reading width;
      and the layout is the one for that width: the bottom tab bar on phones and small tablets, the navigation rail on
      tablets, computers and phones on their side, the Road beside its next stop and a lesson beside the list of
      lessons from 900 px, Me and the game in two columns where the screen allows (on a phone on its side, the game's
      actions on the screen without scrolling); a phone in portrait without the layouts' files. A screenshot of each is saved in tests/shots/devices/.
   3. Larger text: text twice as large (the browser's text size at 32 px) and the largest setting (48 px, as Safari's
      300 %) at 390 and 1280 px, and 200 % page zoom at 1280 px: nothing sideways, the screens drawn, targets big enough
      (at 390 px the watcher brings the layouts in after the Road: the window is under 20 em).
   4. Resizing mid-flow (a foldable opened, Split View, a window dragged): the Road keeps its screen and the stop at the
      top of the screen; a lesson keeps its card; a key day keeps its clock, room and pause, and runs on.
   5. Keyboard, mouse and trackpad: a focus ring on the rail and the lesson list, the lesson list before the lesson in
      the tab order, Enter on a lesson opens it; hover changes a button; the game's shortcut list opens by keyboard and
      lists the keys, each action button shows its key, and the list's own "Letter keys" choice switches them to
      Alt+Shift or off (WCAG 2.1.4); a touch-only phone shows neither (in portrait it has not fetched them; on its side
      they are hidden).
   6. German and Welsh: the side panel, the lesson list and the shortcut list in the language, no wording key left.
   7. axe (WCAG 2.2 AA) at 320, 768, 1024 and 1440 px, light and dark, on the Road, a lesson, a key day and Me.
   8. The game's bigger room (bigRoom on, off as shipped): a key day at each of the lab's tablet and computer sizes, the
      same checks, a screenshot of each (bigroom-<size>-game.png; tests/bigroom.js has the rest).
   Run with: NODE_PATH=$(npm root -g) node tests/devices.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const ROOT = path.join(__dirname, '..', 'www'), DIR = path.join(__dirname, 'shots', 'devices') + path.sep;
fs.mkdirSync(DIR, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.vtt': 'text/vtt', '.mp4': 'video/mp4', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const LOCALE = { en: 'en-GB', de: 'de-DE', cy: 'cy-GB' };
const W = Object.fromEntries(['en', 'de', 'cy'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings-devices.json'), 'utf8'))]));
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done', wee: true }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 40 };
const ON = { wideLayouts: true, onboarding2: true, lifeEvents: true };
/* DEVICES_ONLY=2,5 runs only those sections (while working on them); the default runs everything. */
const want = (n) => !process.env.DEVICES_ONLY || process.env.DEVICES_ONLY.split(',').includes(String(n));
const ours = (u) => /features\/devices\/|css\/devices\.css|strings-devices/.test(u);
/* Under tests/a11y.js (its hook) every screen is also drawn at 1280 px and put back: on a phone in portrait that brings
   the layouts in, as a window widened would, so the checks that a phone in portrait has fetched none of them are this
   suite's own run's (npm test, CI's device lab step) and are skipped there. */
const HOOKED = !!process.env.A11Y_OUT;
/* The lab's viewports: [name, width, height]. */
const LAB = [['320x568 small phone', 320, 568], ['360x800 small Android', 360, 800], ['390x844 phone', 390, 844], ['430x932 large phone', 430, 932],
  ['844x390 phone landscape', 844, 390], ['600x960 foldable inner', 600, 960], ['768x1024 iPad portrait', 768, 1024], ['1024x768 iPad landscape', 1024, 768],
  ['820x1180 iPad Air portrait', 820, 1180], ['1024x1366 13-inch iPad portrait', 1024, 1366], ['1366x1024 13-inch iPad landscape', 1366, 1024],
  ['1280x800 laptop', 1280, 800], ['1440x900 desktop', 1440, 900], ['1920x1080 desktop', 1920, 1080]];

(async () => {
  await new Promise((r) => server.listen(0, r));
  const URL = 'http://localhost:' + server.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };
  const mk = async ({ flags = ON, lang = 'en', width = 390, height = 844, scheme = 'light', save = SAVE, font = 0, dsf = 1, touch = false, hash = '' } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: dsf, hasTouch: touch, isMobile: touch, timezoneId: 'Europe/London', locale: LOCALE[lang], colorScheme: scheme, serviceWorkers: 'block' });
    if (save) await ctx.addInitScript(({ s, lang }) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(Object.assign({}, s, { locale: lang }))); } }, { s: save, lang });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ locales: ['en', 'de', 'cy'] }, flags))});` }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ status: 204, body: '' }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    if (font) await (await ctx.newCDPSession(p)).send('Page.setFontSizes', { fontSizes: { standard: font, fixed: 13 } });
    p.fetched = [];
    p.on('request', (r) => p.fetched.push(r.url()));
    p.on('pageerror', (e) => errs.push(`FAIL uncaught (${lang} ${width}x${height}): ${e.message}`));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Failed to load resource|Service Worker|fonts|ERR_/.test(m.text())) errs.push(`FAIL console ${m.type()} (${lang} ${width}x${height}): ${m.text().slice(0, 300)}`); });
    p.on('dialog', (d) => d.accept());
    await p.goto(URL + hash);
    await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 30000 });
    /* the layouts the watcher brings in after the Road (features/devices/watch.js), when it does */
    await p.evaluate(() => window.TR.wideLoaded);
    await p.waitForTimeout(200);
    return p;
  };
  const close = (p) => p.context().close();
  const shot = (p, n) => p.screenshot({ path: DIR + n.replace(/[^\w.-]+/g, '-') + '.png' });
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(`${v.id} ${n.target.join(' ')} ${n.html.slice(0, 120)}`);
    check(!bad.length, `axe (WCAG 2.2 AA) finds nothing: ${label}`, bad);
  };
  const tab = async (p, v) => { await p.click(`#tabs [data-go="${v}"]`); await p.waitForFunction((v) => TR.S.view === v && !document.getElementById('later-loading'), v); await p.waitForTimeout(150); };
  const openLesson = async (p, n) => { await tab(p, 'learn'); await p.click(`#view [data-lesson="${n}"]`); await p.waitForSelector('#view .dcard'); await p.waitForTimeout(150); };
  const startDay = async (p) => {
    await tab(p, 'trial');
    await p.waitForSelector('[data-sim="start"]');
    if (await p.locator('[data-sim-mode="quick"][aria-pressed="false"]').count()) await p.click('[data-sim-mode="quick"]');
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
    await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-bar [data-sim-act]');
    await p.waitForTimeout(300);
  };
  /* the game paused, so time stands still for the checks, and any card that came up answered (the paused card waits
     behind it) */
  const pause = async (p) => {
    if (!(await p.evaluate(() => !!TR.S.sim.paused))) await p.click('[data-sim="pause"]');
    for (let i = 0; i < 4 && (await p.locator('#sim-card [data-sim-opt]').count()); i++) { await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('#sim-card [data-sim="choose"]'); await p.waitForTimeout(150); }
    await p.waitForSelector('#sim-pausedcard', { timeout: 8000 });
  };
  /* What a person would notice at this size: sideways scrolling, controls cut off or on top of each other, small targets,
     lines of text too long to read. Controls inside the game's room are left to the overlap check of their own suites
     (the puppy walks over the bowl on purpose), but must still be inside the room. */
  /* checked as drawn: a frame after anything just done (under tests/a11y.js the hook has just put the window back from
     1280 px, and the game places its puppy on the next frame) */
  const audit = async (p) => { await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); return audit1(p); };
  const audit1 = (p) => p.evaluate(() => {
    const vw = document.documentElement.clientWidth, view = document.getElementById('view');
    const SEL = 'a[href], button, input, select, textarea, summary, [role="button"], [tabindex]:not([tabindex="-1"])';
    const shown = (e) => { if (e.closest('.sr-only, [hidden], [inert]')) return false; if (e.checkVisibility && !e.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true, opacityProperty: true })) return false; const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    /* the part of an element a person can see: inside every scrolling box round it (#view, the side panel, a menu) */
    const seen = (e) => { let r = e.getBoundingClientRect(), L = r.left, T = r.top, Rr = r.right, B = r.bottom; for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const s = getComputedStyle(a); if (!/auto|scroll|hidden|clip/.test(s.overflowY + s.overflowX)) continue; const q = a.getBoundingClientRect(); L = Math.max(L, q.left); T = Math.max(T, q.top); Rr = Math.min(Rr, q.right); B = Math.min(B, q.bottom); } return { left: L, top: Math.max(T, 0), right: Rr, bottom: Math.min(B, innerHeight) }; };
    const name = (e) => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.dataset.act ? '[act=' + e.dataset.act + ']' : e.dataset.go ? '[go=' + e.dataset.go + ']' : e.dataset.simAct ? '[sim=' + e.dataset.simAct + ']' : '') + '.' + [...e.classList].slice(0, 2).join('.')) + ' "' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24) + '"';
    const els = [...document.querySelectorAll('#app ' + SEL.split(', ').join(', #app '))].filter(shown);
    const clipped = [], small = [], overlaps = [];
    for (const e of els) {
      const r = e.getBoundingClientRect();
      if (r.left < -1 || r.right > vw + 1) { clipped.push(name(e) + ' off the screen ' + Math.round(r.left) + '-' + Math.round(r.right)); continue; }
      for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
        const s = getComputedStyle(a); if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
        const q = a.getBoundingClientRect(), scroller = /auto|scroll/.test(s.overflowY);
        if (r.left < q.left - 1 || r.right > q.right + 1 || (!scroller && (r.top < q.top - 1 || r.bottom > q.bottom + 1))) { clipped.push(name(e) + ' cut off by ' + (a.id || a.className)); break; }
      }
      const inline = getComputedStyle(e).display === 'inline';
      if (!inline && (r.width < 24 - 0.5 || r.height < 24 - 0.5)) small.push(name(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    }
    /* overlaps: not counting a control inside another, the game's room, or a bar stuck to the screen's edge (the Road's
       Next step, the game's actions on a phone), which the content scrolls under on purpose */
    const free = els.filter((e) => !e.closest('#sim-scene, .nextbar') && !(getComputedStyle(e.closest('.sim-bar') || e).position === 'sticky'));
    for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) {
      const A = free[i], B = free[j]; if (A.contains(B) || B.contains(A)) continue;
      const a = seen(A), c = seen(B);
      const w = Math.min(a.right, c.right) - Math.max(a.left, c.left), h = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
      if (w > 2 && h > 2) overlaps.push(name(A) + ' / ' + name(B));
    }
    /* lines of text: paragraphs, and list items holding text of their own (not the Road's stops, which are drawings) */
    const lines = [...document.querySelectorAll('#view p, #view li, #wl-side p')].filter((e) => shown(e) && (e.tagName === 'P' || [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()))).map((e) => e.getBoundingClientRect().width);
    const sideways = document.scrollingElement.scrollWidth > vw + 1 || (view && view.scrollWidth > view.clientWidth + 1);
    return { sideways, clipped: clipped.slice(0, 6), small: small.slice(0, 6), overlaps: overlaps.slice(0, 6), longest: Math.round(Math.max(0, ...lines)) };
  });
  const healthy = async (p, label) => {
    const a = await audit(p);
    check(!a.sideways, label + ': nothing scrolls sideways');
    check(!a.clipped.length, label + ': no control cut off', a.clipped);
    check(!a.overlaps.length, label + ': no control on top of another', a.overlaps);
    check(!a.small.length, label + ': every target at least 24 x 24 (2.5.8)', a.small);
    return a;
  };
  /* Where things are: the tabs (a bottom bar or the rail), the side panel, #view's content width. */
  const geo = (p) => p.evaluate(() => {
    const R = (s) => { const n = document.querySelector(s); if (!n || !n.getClientRects().length) return null; const r = n.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
    const v = document.getElementById('view'), cs = getComputedStyle(v);
    return { vw: innerWidth, vh: innerHeight, tabs: R('#tabs'), side: R('#wl-side'), view: R('#view'), content: Math.round(v.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)), wl: document.documentElement.classList.contains('wl'), app: R('#app') };
  });

  /* ---------- 1. As shipped, and switched off ---------- */
  if (want(1)) {
    check(/^\s+wideLayouts: true,?\s*$/m.test(CONFIG), 'www/config.js ships with wideLayouts on');
    const LF = fs.readFileSync(path.join(ROOT, 'js', 'app', 'core', 'lazy-files.js'), 'utf8');
    const MAIN = fs.readFileSync(path.join(ROOT, 'js', 'app', 'main.js'), 'utf8');
    check(/^later\(on\("wideLayouts"\), "devicesWatch", \(\) => import\("\.\/features\/devices\/watch\.js"\), \{ after: true \}\);$/m.test(MAIN) && /"\.\/features\/devices\/index\.js":\{[^}]*"media":"\(min-width: 37\.5em\), \(orientation: landscape\)"/.test(LF), 'the layouts are wanted before the first screen only on a wide or landscape window (core/lazy-files.js has the query for the hints and the watcher); the watcher loads after it');
    const layouts = (p) => p.fetched.filter((u) => ours(u) && !/devices\/watch\.js/.test(u)).map((u) => u.replace(/^.*?\/\/[^/]+\//, ''));
    const watcher = (p) => p.fetched.some((u) => /features\/devices\/watch\.js/.test(u));
    const mark = (p) => p.evaluate(() => { const n = document.querySelector('#view > *'); n.__mark = 1; });
    const same = (p) => p.evaluate(() => { const n = document.querySelector('#view > *'); return !!n && n.__mark === 1; });
    /* a phone in portrait: none of the layouts, only the watcher (after the Road), the phone column as before */
    for (const [w, h] of [[390, 844], [360, 800]]) {
      const p = await mk({ width: w, height: h, touch: true });
      const g = await geo(p);
      if (!HOOKED) check(!layouts(p).length && watcher(p), `as shipped, a phone in portrait (${w}x${h}): none of the layouts is fetched, only the watcher`, layouts(p));
      check((HOOKED || !g.wl) && !g.side && g.app.w <= 460 && g.tabs.b >= g.vh - 1 && g.tabs.w > 300, `as shipped, a phone in portrait (${w}x${h}): the phone column as before (the tab bar at the bottom, no side panel)`, g);
      if (w === 390) {
        /* turned on its side: the layouts come in, the Road is not redrawn, the rail is on the left */
        await p.evaluate(() => { const v = document.getElementById('view'); v.scrollTop = 120; });
        await mark(p);
        await p.setViewportSize({ width: 844, height: 390 });
        await p.waitForFunction(() => !!window.TR.wideLoaded, null, { timeout: 10000 }); await p.evaluate(() => window.TR.wideLoaded); await p.waitForTimeout(250);
        const r = await geo(p), tip = await p.evaluate(() => { const n = document.querySelector('#ob2-tour p'); return n ? n.innerText : null; });
        check(['js/app/features/devices/index.js', 'css/devices.css', 'content/en/strings-devices.json'].every((f) => layouts(p).includes(f)), 'turned on its side: the layouts, their stylesheet and wording come in', layouts(p));
        check(r.wl && r.tabs && r.tabs.l <= 1 && r.tabs.h >= r.vh * 0.9 && r.tabs.w <= 130, 'turned on its side: the tabs are a rail on the left', r.tabs);
        check(await p.evaluate(() => TR.S.view) === 'road' && await same(p), 'turned on its side: still the Road, not redrawn');
        if (tip !== null) check(/on the left/.test(tip) && !/at the bottom/.test(tip), 'turned on its side: the tip says the tabs are on the left', tip);
        await healthy(p, 'turned on its side, the Road');
        await shot(p, 'rotated-844x390-road');
        await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(250);
        const back = await geo(p);
        check(back.wl && back.tabs.b >= back.vh - 1 && back.tabs.w > 300 && await same(p), 'turned back upright: the tab bar at the bottom again, the layouts kept, the Road not redrawn', back.tabs);
        check(await p.evaluate(() => getComputedStyle(document.querySelector('#ob2-tour p .wl-at-left') || document.body).display === 'none' || !document.querySelector('#ob2-tour')), 'turned back upright: the tip says "at the bottom" again');
      }
      await close(p);
    }
    /* a key day under way when the phone turns: the same game, paused, its clock; no shortcut list on a touch screen */
    {
      const p = await mk({ width: 390, height: 844, touch: true });
      await startDay(p); await pause(p);
      await p.evaluate(() => { document.getElementById('sim-play').__mark = 1; });
      const game = () => p.evaluate(() => ({ paused: !!TR.S.sim.paused, clock: (document.querySelector('#sim-status .clock') || { textContent: '' }).textContent.trim(), same: document.getElementById('sim-play').__mark === 1 }));
      const g0 = await game();
      await p.setViewportSize({ width: 844, height: 390 });
      await p.waitForFunction(() => !!window.TR.wideLoaded, null, { timeout: 10000 }); await p.evaluate(() => window.TR.wideLoaded); await p.waitForTimeout(300);
      const g1 = await game(), k = await p.evaluate(() => ({ wl: document.documentElement.classList.contains('wl'), list: document.getElementById('wl-keys') ? getComputedStyle(document.getElementById('wl-keys')).display : 'absent', two: getComputedStyle(document.querySelector('.sim-play')).display }));
      check(g1.paused && g1.same && g1.clock === g0.clock && k.wl, `a key day when the phone turns on its side: the same game, paused at ${g0.clock}, in the new layout`, [g0, g1, k]);
      check(k.list === 'none' || k.list === 'absent', 'a key day on a touch phone on its side: no shortcut list', k);
      await shot(p, 'rotated-844x390-game');
      await close(p);
    }
    /* a tablet: the layouts before the first screen; the watcher has nothing to do */
    {
      const p = await mk({ width: 1024, height: 768, touch: true });
      const g = await geo(p);
      check(g.wl && !!g.side && ['js/app/features/devices/index.js', 'css/devices.css'].every((f) => layouts(p).includes(f)) && await p.evaluate(() => window.TR.wideLoaded === null), 'as shipped, a tablet (1024x768): the layouts from the start (the rail, the side panel); the watcher does nothing', g);
      await close(p);
    }
    /* switched off */
    {
      const p = await mk({ flags: { wideLayouts: false }, width: 390, height: 844, touch: true });
      await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(400);
      check(!p.fetched.some(ours) && !(await geo(p)).wl, 'switched off, a phone in portrait turned on its side: nothing of it is fetched, the watcher neither');
      await close(p);
    }
    for (const [w, h] of [[1280, 800], [844, 390]]) {
      const p = await mk({ flags: { wideLayouts: false }, width: w, height: h });
      const g = await geo(p);
      check(!p.fetched.some(ours), `flag off, ${w}x${h}: nothing of it is fetched`);
      check(!g.wl && !g.side && g.app.w <= 460 && g.tabs.b >= g.vh - 1 && g.tabs.w > 300, `flag off, ${w}x${h}: the phone column as before (460 px, the tab bar at the bottom, no side panel)`, g);
      await startDay(p);
      const k = await p.evaluate(() => ({ list: !!document.getElementById('wl-keys'), after: getComputedStyle(document.querySelector('#sim-bar [aria-keyshortcuts]'), '::after').content }));
      check(!k.list && (k.after === 'none' || k.after === 'normal'), `flag off, ${w}x${h}: no shortcut list and no key drawn on the game's buttons`, k);
      check(!p.fetched.some(ours), `flag off, ${w}x${h}: still nothing fetched after the game`);
      if (w === 1280) await shot(p, 'flag-off-1280-game');
      await close(p);
    }
    /* loaded as a data: URL, so Node reads it as the ES module it is (as tests/remote-flags.test.js does) */
    const RF = await import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(ROOT, 'js', 'app', 'core', 'remote-flags.js'))).toString('base64'));
    check(RF.REMOTE_POLICY.wideLayouts && RF.REMOTE_POLICY.wideLayouts.off === true && RF.REMOTE_POLICY.wideLayouts.on === false, 'the remote switches may turn it off, never on');
    const on = RF.applyRemote({ wideLayouts: false }, { wideLayouts: true }, {}), off = RF.applyRemote({ wideLayouts: true }, { wideLayouts: false }, {});
    check(on.flags.wideLayouts === false && off.flags.wideLayouts === false, 'a remote switch on is refused, a remote switch off is applied', [on.refused, off.applied]);
  }

  /* ---------- 2. The lab ---------- */
  if (want(2)) for (const [label, width, height] of LAB) {
    const em = width / 16, rail = em >= 56.25 || (em >= 37.5 && height / 16 <= 31.25), sideOn = em >= 56.25;
    /* the first run (onboarding2: Meet first) */
    {
      const p = await mk({ width, height, save: null });
      check(await p.$('.ob2-prog') !== null && await p.$('#view h1') !== null, `${label}: the first run is drawn (Meet, step 1 of 3)`);
      const g = await geo(p);
      check(!(await p.$eval('#tabs', (n) => n.getClientRects().length)), `${label}: the first run has no tabs`);
      check(g.content > 200 && g.content <= 760, `${label}: the first run at a reading width (${g.content} px)`, g.content);
      await healthy(p, label + ', the first run');
      await shot(p, `${width}x${height}-onboarding`);
      await close(p);
    }
    const p = await mk({ width, height });
    /* the Road */
    {
      check(await p.$('#road .stop-btn') !== null && await p.$('#view h1') !== null, `${label}: the Road is drawn`);
      const g = await geo(p);
      if (rail) check(g.tabs && g.tabs.l <= 1 && g.tabs.h >= g.vh * 0.9 && g.tabs.w <= 130 && g.view.l >= g.tabs.r - 1, `${label}: the tabs are a navigation rail on the left`, g.tabs);
      else check(g.tabs && g.tabs.b >= g.vh - 1 && g.tabs.h <= 90, `${label}: the tab bar is at the bottom`, g.tabs);
      if (sideOn) check(!!g.side && g.side.l >= g.view.r - 1 && (await p.$('#wl-side aside#wl-next h2')) !== null, `${label}: the Road's next stop sits beside the Road`, g);
      else check(!g.side, `${label}: no side panel at this width`, g.side);
      /* onboarding2's tip names where the tabs are, so it says "on the left" beside the rail */
      const tip = await p.evaluate(() => { const n = document.querySelector('#ob2-tour p'); return n ? n.innerText : null; });
      if (tip !== null) check(rail ? /on the left/.test(tip) && !/at the bottom/.test(tip) : /at the bottom/.test(tip) && !/on the left/.test(tip), `${label}: the tip says where the tabs are (${rail ? 'on the left' : 'at the bottom'})`, tip);
      if (width >= 600) check(g.content <= 840, `${label}: the Road at a reading width (${g.content} px)`, g.content);
      const a = await healthy(p, label + ', the Road');
      check(a.longest <= 800, `${label}: no line of text wider than 800 px on the Road (${a.longest})`, a.longest);
      await shot(p, `${width}x${height}-road`);
    }
    /* a lesson */
    {
      await openLesson(p, 2);
      const g = await geo(p), nav = await p.evaluate(() => { const n = document.querySelector('#wl-side nav.wl-lessons'); const c = n && n.querySelector('[aria-current="true"]'); return n && n.getClientRects().length ? { cur: c && c.dataset.lesson, n: n.querySelectorAll('.wl-lesson').length, before: !!(n.compareDocumentPosition(document.getElementById('view')) & Node.DOCUMENT_POSITION_FOLLOWING) } : null; });
      if (sideOn) check(!!nav && nav.cur === '2' && nav.n === 12 && nav.before && g.side.r <= g.view.l + 1, `${label}: the lesson sits beside the list of lessons (lesson 2 marked, the list first)`, [nav, g.side, g.view]);
      else check(!nav, `${label}: no list beside the lesson at this width`, nav);
      const a = await healthy(p, label + ', a lesson');
      check(a.longest <= 800, `${label}: no line of text wider than 800 px in a lesson (${a.longest})`, a.longest);
      await shot(p, `${width}x${height}-lesson`);
    }
    /* a key day of the game */
    {
      await startDay(p);
      const g = await geo(p), m = await p.evaluate(() => { const s = document.getElementById('sim-stage').getBoundingClientRect(), bar = document.getElementById('sim-bar').getBoundingClientRect(), sc = document.getElementById('sim-scene').getBoundingClientRect(); return { stageR: Math.round(s.right), barL: Math.round(bar.left), barT: Math.round(bar.top), barW: Math.round(bar.width), stageB: Math.round(s.bottom), room: Math.round(sc.height), roomW: Math.round(sc.width) }; });
      const two = g.content >= 640;
      if (two) check(m.stageR <= m.barL + 1 && m.room >= 190, `${label}: the room sits beside the needs and actions (room ${m.roomW}x${m.room})`, m);
      /* one column, as on a phone: the actions span the room's width (below it; the bar sticks to the bottom of the
         screen, so with a card open it can sit over the room's lower edge, as it always has on a phone) */
      else check(m.barL < m.stageR - 100 && m.barW >= m.roomW - 2, `${label}: the actions under the room, as on a phone`, m);
      if (width >= 1024 && height >= 768) check(m.room >= 280, `${label}: the room is larger on a large screen (${m.room} px tall)`, m);
      /* a phone on its side: with any card answered, the line, Phone the vet and the four actions on the screen
         without scrolling (devices.css, the denser panel) */
      if (two && height <= 500) {
        for (let i = 0; i < 4 && (await p.locator('#sim-card [data-sim-opt]').count()); i++) { await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('#sim-card [data-sim="choose"]'); await p.waitForTimeout(150); }
        const f = await p.evaluate(() => { const v = document.getElementById('view'); v.scrollTop = 0; window.scrollTo(0, 0); const b = [...document.querySelectorAll('#sim-bar [data-sim-act]')].map((n) => n.getBoundingClientRect()); return { n: b.length, bottom: Math.round(Math.max(...b.map((r) => r.bottom))), vh: innerHeight }; });
        check(f.n >= 5 && f.bottom <= f.vh, `${label}: the actions are on the screen without scrolling (${f.n} buttons, the lowest ends at ${f.bottom} of ${f.vh} px)`, f);
      }
      await pause(p);
      await healthy(p, label + ', a key day (paused)');
      await shot(p, `${width}x${height}-game`);
    }
    /* Me */
    {
      await tab(p, 'me');
      const g = await geo(p), cols = await p.evaluate(() => { const body = document.querySelector('.me-sec-body:not([hidden])'); if (!body) return null; return new Set([...body.children].filter((c) => c.getClientRects().length).map((c) => Math.round(c.getBoundingClientRect().left))).size; });
      check(cols === (g.content >= 720 ? 2 : 1), `${label}: Me in ${g.content >= 720 ? 'two columns' : 'one column'}`, [cols, g.content]);
      await healthy(p, label + ', Me');
      await shot(p, `${width}x${height}-me`);
    }
    /* a phone in portrait has none of it (features/devices/watch.js brings it in when it turns) */
    if (width >= 600 || width > height) check(p.fetched.some((u) => /css\/devices\.css/.test(u)), `${label}: the stylesheet came with the flag`);
    else if (!HOOKED) check(!p.fetched.some((u) => /css\/devices\.css|features\/devices\/index\.js/.test(u)), `${label}: a phone in portrait fetches none of the layouts`);
    await close(p);
  }

  /* ---------- 3. Larger text ---------- */
  if (want(3)) for (const [label, width, height, font, dsf] of [['text twice as large, 390', 390, 844, 32, 1], ['text twice as large, 1280', 1280, 800, 32, 1], ['the largest text, 390', 390, 844, 48, 1], ['the largest text, 1280', 1280, 800, 48, 1], ['200% page zoom, 1280', 640, 400, 0, 2]]) {
    const p = await mk({ width, height, font, dsf });
    if (font) check((await p.evaluate(() => getComputedStyle(document.body).fontSize)) === font + 'px', `${label}: the text follows the browser's text size`);
    await healthy(p, label + ', the Road'); await shot(p, 'text-' + label + '-road');
    await openLesson(p, 1); await healthy(p, label + ', a lesson'); await shot(p, 'text-' + label + '-lesson');
    await startDay(p); await pause(p); await healthy(p, label + ', a key day'); await shot(p, 'text-' + label + '-game');
    await tab(p, 'me'); await healthy(p, label + ', Me'); await shot(p, 'text-' + label + '-me');
    await close(p);
  }

  /* ---------- 4. Resizing mid-flow ---------- */
  if (want(4)) {
    const SIZES = [[600, 960], [390, 844], [844, 390], [1366, 1024], [1280, 800]];
    const p = await mk({ width: 1280, height: 800 });
    /* the Road, scrolled: the stop at the top of the screen stays there */
    await p.evaluate(() => { const v = document.getElementById('view'), st = document.querySelector('#road [data-stop="5"]').closest('.stop'); v.scrollTop += st.getBoundingClientRect().top - v.getBoundingClientRect().top - 10; });
    await p.waitForTimeout(150);
    /* the first stop on the Road whose top is on screen, and how far below the top of the screen it is */
    const top = () => p.evaluate(() => { const v = document.getElementById('view'), vt = v.getBoundingClientRect().top; const s = [...document.querySelectorAll('#road .stop')].find((n) => n.getBoundingClientRect().top >= vt - 1); return s ? { id: s.querySelector('[data-stop]').dataset.stop, off: Math.round(s.getBoundingClientRect().top - vt), st: Math.round(v.scrollTop) } : null; });
    const t0 = await top();
    for (const [w, h] of SIZES) {
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(250);
      const t1 = await top();
      /* the stop that was near the top of the screen is still near the top (the layout above it may have changed) */
      check(await p.evaluate(() => TR.S.view) === 'road' && t0 && t1 && t1.st > 0 && Math.abs(+t1.id - +t0.id) <= 1 && t1.off <= Math.max(160, t0.off + 120), `resized to ${w}x${h}: still the Road, scrolled to the same place (stop ${t0 && t0.id} near the top: ${t0 && t0.off} px, now stop ${t1 && t1.id} at ${t1 && t1.off} px)`, [t0, t1]);
    }
    /* back at the size it started at (1280 x 800) after four others: exactly the place the person scrolled to, not one
       picked in a layout passed through on the way */
    const back = await top();
    check(back && t0 && back.id === t0.id && Math.abs(back.off - t0.off) <= 2, `resized back to 1280x800 after four other sizes: stop ${t0 && t0.id} exactly where it was (${t0 && t0.off} px, now ${back && back.off} px)`, [t0, back]);
    /* a lesson on its third card */
    await openLesson(p, 3); await p.click('[data-act="lnext"]'); await p.click('[data-act="lnext"]'); await p.waitForTimeout(150);
    const card = await p.evaluate(() => [TR.S.learn.open, TR.S.learn.card, document.querySelector('#view .dcard h2, #view .dcard h3') && document.querySelector('#view .dcard h2, #view .dcard h3').textContent]);
    for (const [w, h] of SIZES) {
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(200);
      const now = await p.evaluate(() => [TR.S.learn.open, TR.S.learn.card, document.querySelector('#view .dcard h2, #view .dcard h3') && document.querySelector('#view .dcard h2, #view .dcard h3').textContent]);
      check(JSON.stringify(now) === JSON.stringify(card), `resized to ${w}x${h}: the lesson keeps its card (lesson ${card[0]}, card ${card[1] + 1})`, [card, now]);
    }
    /* a key day: paused, then running */
    await startDay(p);
    for (let i = 0; i < 3 && (await p.locator('#sim-card [data-sim-opt]').count()); i++) { await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('#sim-card [data-sim="choose"]'); await p.waitForTimeout(150); }
    await pause(p);
    const game = () => p.evaluate(() => { const el = document.getElementById('sim-play'); return { phase: TR.S.sim.phase, paused: !!TR.S.sim.paused, clock: (document.querySelector('#sim-status .clock') || { textContent: '' }).textContent.trim(), room: document.getElementById('sim-scene').dataset.room, same: el.__mark === 1, card: !!document.getElementById('sim-pausedcard') }; });
    await p.evaluate(() => { document.getElementById('sim-play').__mark = 1; });
    const g0 = await game();
    for (const [w, h] of SIZES) {
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(250);
      const g1 = await game();
      check(g1.phase === 'play' && g1.paused && g1.clock === g0.clock && g1.room === g0.room && g1.same && g1.card, `resized to ${w}x${h}: the paused key day is untouched (clock ${g0.clock}, the same game on screen)`, [g0, g1]);
    }
    await p.click('#sim-pausedcard [data-sim="pause"]');
    const running = await game(); await p.waitForTimeout(400);
    await p.setViewportSize({ width: 600, height: 960 }); await p.waitForTimeout(1200);
    await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(1200);
    /* the next minute on its clock (a game minute takes a few seconds; under tests/a11y.js the hook's checks after the
       click can leave less of one before this point) */
    await p.waitForFunction((c) => (document.querySelector('#sim-status .clock') || { textContent: c }).textContent.trim() !== c, running.clock, { timeout: 10000 }).catch(() => {});
    const after = await game();
    check(after.phase === 'play' && !after.paused && after.clock !== running.clock && after.clock >= '07:', `resized while running: the key day runs on (${running.clock} to ${after.clock})`, [running, after]);
    await close(p);
  }

  /* ---------- 5. Keyboard, mouse and trackpad ---------- */
  if (want(5)) {
    const p = await mk({ width: 1280, height: 800 });
    const ring = (sel) => p.evaluate((s) => { const n = document.activeElement; if (!n || !n.matches(s)) return null; const c = getComputedStyle(n); return { outline: c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2, w: c.outlineWidth }; }, sel);
    let r = null;
    for (let i = 0; i < 80 && !(r = await ring('#tabs .tab')); i++) await p.keyboard.press('Tab');
    check(!!r && r.outline, 'keyboard: the rail\'s tabs are reached by Tab, with a focus ring', r);
    await openLesson(p, 1);
    await p.evaluate(() => document.querySelector('#top').focus && document.body.focus());
    await p.evaluate(() => { const h = document.querySelector('#top'); h.setAttribute('tabindex', '-1'); h.focus(); });
    let order = [];
    for (let i = 0; i < 30; i++) { await p.keyboard.press('Tab'); const at = await p.evaluate(() => { const a = document.activeElement; return a.closest('#wl-side') ? 'side' : a.closest('#view') ? 'view' : a.closest('#tabs') ? 'tabs' : 'other'; }); if (!order.includes(at)) order.push(at); if (at === 'view') break; }
    check(order.indexOf('side') >= 0 && order.indexOf('side') < order.indexOf('view'), 'keyboard: the list of lessons comes before the lesson in the tab order', order);
    await p.focus('#wl-side [data-lesson="3"]'); await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Tab');
    const lr = await ring('.wl-lesson');
    check(!!lr && lr.outline, 'keyboard: a focus ring on the list of lessons', lr);
    await p.keyboard.press('Enter'); await p.waitForTimeout(200);
    check(await p.evaluate(() => TR.S.learn.open === 3 && document.querySelector('#wl-side [aria-current="true"]').dataset.lesson === '3' && !!document.activeElement.closest('#view')), 'keyboard: Enter on lesson 3 opens it, marks it in the list, and moves focus to the lesson');
    /* hover */
    await tab(p, 'road');
    const btn = '#view .btn.ghost';
    const before = await p.$eval(btn, (n) => getComputedStyle(n).borderColor);
    await p.hover(btn); await p.waitForTimeout(100);
    check(await p.$eval(btn, (n) => getComputedStyle(n).borderColor) !== before, 'mouse: a button changes when the pointer is over it');
    /* the game's shortcuts */
    await startDay(p);
    for (let i = 0; i < 3 && (await p.locator('#sim-card [data-sim-opt]').count()); i++) { await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('#sim-card [data-sim="choose"]'); await p.waitForTimeout(150); }
    await pause(p);
    const badge = () => p.evaluate(() => { const n = document.querySelector('#sim-bar [data-sim-act="stroke"]'); return n ? [n.getAttribute('aria-keyshortcuts'), getComputedStyle(n, '::after').content] : null; });
    check(await p.$('#wl-keys') !== null && await p.$eval('#wl-keys', (n) => getComputedStyle(n).display !== 'none'), 'the game: a "Keyboard shortcuts" list under the game');
    let bd = await badge();
    check(!!bd && bd[0] === 'S' && /S/.test(bd[1]), 'the game: the Stroke button shows its key (S), its name unchanged', bd);
    check(await p.evaluate(() => { const n = document.querySelector('#sim-bar [data-sim-act="stroke"]'); return !/S$/.test((n.textContent || '').trim()) || n.textContent.trim() === 'Stroke'; }), 'the game: the key is not part of the button\'s text');
    await p.focus('#wl-keys summary'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
    const list = await p.evaluate(() => { const d = document.getElementById('wl-keys'); return { open: d.open, keys: [...d.querySelectorAll('kbd')].map((k) => k.textContent) }; });
    check(list.open && ['O', 'S', 'V', 'Esc'].every((k) => list.keys.includes(k)), 'the game: the list opens with Enter and lists the keys (O, S, V, Esc...)', list);
    await p.click('#wl-keys [data-sim-set="keys:modifier"]'); await p.waitForTimeout(150);
    bd = await badge();
    const l2 = await p.evaluate(() => ({ open: document.getElementById('wl-keys').open, keys: [...document.querySelectorAll('#wl-keys kbd')].map((k) => k.textContent), mode: TR.S.sim.settings.keys, focus: document.activeElement.dataset.simSet }));
    check(l2.mode === 'modifier' && l2.open && l2.keys.includes('Alt+Shift+O') && bd[0] === 'Alt+Shift+S' && /Alt\+Shift\+S/.test(bd[1]) && l2.focus === 'keys:modifier', 'the game: "With Alt+Shift" from the list: the keys need Alt+Shift, on the list and the buttons, and focus stays on the choice', [l2, bd]);
    await p.click('#wl-keys [data-sim-set="keys:off"]'); await p.waitForTimeout(150);
    bd = await badge();
    const l3 = await p.evaluate(() => ({ keys: [...document.querySelectorAll('#wl-keys kbd')].map((k) => k.textContent), mode: TR.S.sim.settings.keys, text: document.getElementById('wl-keys').textContent }));
    check(l3.mode === 'off' && !l3.keys.includes('O') && l3.keys.includes('Esc') && bd[0] === null && (bd[1] === 'none' || bd[1] === 'normal') && /Letter keys are off/.test(l3.text), 'the game: letter keys off from the list (WCAG 2.1.4): no letter on the list or the buttons; Escape still listed', [l3.keys, bd]);
    await p.click('#wl-keys [data-sim-set="keys:single"]'); await p.waitForTimeout(150);
    check((await badge())[0] === 'S', 'the game: letter keys back on');
    await shot(p, 'keys-1280');
    await close(p);
    /* a touch-only phone: neither the list nor the keys on the buttons */
    const q = await mk({ width: 390, height: 844, touch: true });
    await startDay(q);
    const tq = await q.evaluate(() => { const n = document.querySelector('#sim-bar [aria-keyshortcuts]'); return { list: document.getElementById('wl-keys') ? getComputedStyle(document.getElementById('wl-keys')).display : 'absent', after: n ? getComputedStyle(n, '::after').content : 'none' }; });
    check((tq.list === 'none' || tq.list === 'absent') && (tq.after === 'none' || tq.after === 'normal'), 'a touch-only phone: no shortcut list and no key on the buttons', tq);
    await close(q);
  }

  /* ---------- 6. German and Welsh ---------- */
  if (want(6)) for (const lang of ['de', 'cy']) {
    const p = await mk({ lang, width: 1280, height: 800 });
    const raw = () => p.evaluate(() => /\bdevices\.[a-z_.]+/.test(document.getElementById('app').innerText));
    check(await p.$eval('#wl-next-h', (n) => n.textContent) === W[lang]['devices.side.label'], `${lang}: the side panel's heading in the language`);
    await openLesson(p, 1);
    check(await p.$eval('#wl-lessons-h', (n) => n.textContent) === W[lang]['devices.lessons.label'], `${lang}: the list of lessons in the language`);
    await startDay(p); await pause(p);
    check(await p.$eval('#wl-keys summary', (n) => n.textContent) === W[lang]['devices.keys.title'] && await p.evaluate((s) => getComputedStyle(document.querySelector('#sim-bar [aria-keyshortcuts="Space"]') || document.body, '::after').content.includes(s), W[lang]['devices.keys.space']), `${lang}: the shortcut list and the Space key's name in the language`);
    check(!(await raw()), `${lang}: no wording key left on screen`);
    await shot(p, 'lang-' + lang + '-game');
    await close(p);
  }
  if (want(6)) check(['de', 'cy'].every((l) => Object.keys(W.en).every((k) => typeof W[l][k] === 'string' && W[l][k].length)), 'German and Welsh have every key of the English wording');

  /* ---------- 7. axe at several widths ---------- */
  if (want(7)) for (const [w, h] of [[320, 640], [768, 1024], [1024, 768], [1440, 900]]) {
    for (const scheme of ['light', 'dark']) {
      const p = await mk({ width: w, height: h, scheme });
      await axe(p, `the Road, ${w}x${h} ${scheme}`);
      await openLesson(p, 1); await axe(p, `a lesson, ${w}x${h} ${scheme}`);
      await startDay(p); await pause(p);
      await p.evaluate(() => { const d = document.getElementById('wl-keys'); if (d) d.open = true; });
      await axe(p, `a key day with the shortcut list open, ${w}x${h} ${scheme}`);
      await tab(p, 'me'); await axe(p, `Me, ${w}x${h} ${scheme}`);
      await close(p);
    }
  }

  /* ---------- 8. The game's bigger room (bigRoom flag, off as shipped; docs/bigroom.md, tests/bigroom.js) ----------
     The tablet and computer sizes of the lab with it on: a key day drawn with your room and the room next door side by
     side and the needs and actions beside them (900 px and wider), or as before (narrower); the same checks as the
     lab's; a screenshot of each (bigroom-<size>-game.png). */
  if (want(8)) for (const [label, width, height] of LAB.filter(([, w]) => w >= 768)) {
    const p = await mk({ flags: Object.assign({}, ON, { bigRoom: true }), width, height });
    await startDay(p); await pause(p);
    const two = await p.evaluate(() => { const s = document.getElementById('sim-stage'), n = document.getElementById('br-next'); return { mark: s.dataset.br || '', pane: !!n && !n.hidden && !!n.getClientRects().length }; });
    if (width / 16 >= 56.25) check(two.mark === 'two' && two.pane, `${label}, bigRoom on: a key day with the room next door beside yours`, two);
    else check(!two.pane, `${label}, bigRoom on: narrower than 900 px, the game as before`, two);
    await healthy(p, `${label}, bigRoom on, a key day`);
    await shot(p, `bigroom-${width}x${height}-game`);
    await close(p);
  }

  await b.close(); server.close();
  if (errs.length) { console.log('\n' + errs.join('\n')); process.exit(1); }
  console.log('\nAll devices checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
