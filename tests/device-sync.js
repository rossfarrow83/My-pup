/* Progress follows a person between devices while each is open (deviceSync flag, off by default; docs/device-sync.md).
   The accounts service is a stand-in here: window.TRCloud in each browser talks to one "account copy" kept in this
   test (the real cloud.js against a real Supabase is tests/integration/journeys.mjs, the devices journey). Checks:
   1. Flag off (as shipped), signed in: the module and its wording are never fetched, nothing sets the upload hooks,
      coming back into view reads nothing; flag on without accounts: fetched, and does nothing. The remote switches
      may only turn it off.
   2. Flag on, a phone (390 x 844) and a computer (1280 x 800) on one account: the first check only notes the time;
      a lesson finished on the computer is taken in on the phone when it comes back into view, without a reload, the
      phone staying in the lesson it had open, with a toast that says so (polite, never taking focus); the phone's
      local-help area stays on the phone; a phone not brought back into view that finishes a lesson of its own puts
      the two together before uploading (both lessons in the account, the larger points), and shows the other's too;
      signed out, nothing is read.
   3. German and Welsh: the toasts' wording.
   4. 320 px, light and dark, reduced motion: the toast fits, axe (WCAG 2.2 AA) finds nothing on the Road with it.
   Run with: NODE_PATH=$(npm root -g) node tests/device-sync.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const web = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SAVE = { v: 1, view: 'road', name: 'Dee Rao', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 40, learn: { done: { 1: true } }, local: { area: 'EH6', vetOpened: false, vet: false, circle: false, conduct: '' } };
const LOCALE = { en: 'en-GB', de: 'de-DE', cy: 'cy-GB' };
const STRINGS = Object.fromEntries(['en', 'de', 'cy'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings-devicesync.json'), 'utf8'))]));
const UID = 'd1100000-0000-4000-8000-00000000000d';

/* The stand-in accounts service: the same calls features/devicesync/index.js makes of www/js/cloud.js. pushProgress
   runs the upload guard and tells the listener, as cloud.js does (without its 3-second pause). */
const STUB = (signedIn) => `(function () {
  var u = ${signedIn ? `{ id: "${UID}", email: "dee@example.test" }` : 'null'}, guard = null, uploaded = null, subs = [];
  var ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.__sync = { pulls: 0, pushes: 0, hooks: 0 };
  window.TRCloud = { enabled: true, init: function () { return ok({ user: u }); }, user: function () { return u; },
    onChange: function (f) { subs.push(f); return function () {}; }, signOut: function () { u = null; subs.forEach(function (f) { f(null); }); return ok(); },
    mergeOnFirstSignIn: function (s) { return ok({ source: "same", state: s }); },
    listHousehold: function () { return ok({ household: null }); },
    pullProgress: function () { window.__sync.pulls++; return window.__serverPull(); },
    pushProgress: async function (state) {
      if (!u) return { ok: false };
      window.__sync.pushes++;
      try { localStorage.setItem("trialrun.v1.changedAt", new Date().toISOString()); } catch (e) {}
      var st = JSON.parse(JSON.stringify(state));
      if (guard) { var g = await guard(st); if (g) st = JSON.parse(JSON.stringify(g)); }
      if (st.local) delete st.local.area;
      var r = await window.__serverPush(st);
      if (uploaded) uploaded(r.updated_at);
      return ok(r);
    },
    setSyncHooks: function (g, l) { window.__sync.hooks++; guard = g; uploaded = l; } };
})();`;

(async () => {
  await new Promise((r) => web.listen(0, r));
  const URL = 'http://localhost:' + web.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };
  /* The account's copy: one row, its time on the "server's" clock. */
  let server = { state: null, at: null, n: 0 };
  const tick = () => new Date(Date.now() + (++server.n)).toISOString();
  const mk = async ({ flags = {}, lang = 'en', width = 390, height = 844, scheme = 'light', reducedMotion = 'no-preference', save = SAVE, cloud = true, signedIn = true } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale: LOCALE[lang], colorScheme: scheme, reducedMotion, serviceWorkers: 'block' });
    if (save) await ctx.addInitScript(({ s, lang }) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(Object.assign({}, s, { locale: lang }))); } }, { s: save, lang });
    const body = CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ locales: ['en', 'de', 'cy'] }, flags))});`
      + (cloud ? '\nwindow.TR_CONFIG.supabaseUrl = "https://demo.supabase.co"; window.TR_CONFIG.supabaseAnonKey = "public-anon-stand-in";' : '');
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body }));
    if (cloud) {
      await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB(signedIn) }));
      await ctx.route('**/vendor/supabase.js', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
    }
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ status: 204, body: '' }));
    await ctx.exposeFunction('__serverPull', () => ({ ok: true, state: server.state, updated_at: server.at }));
    await ctx.exposeFunction('__serverPush', (st) => { server.state = st; server.at = tick(); return { ok: true, updated_at: server.at }; });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.fetched = [];
    p.on('request', (r) => p.fetched.push(r.url()));
    p.on('pageerror', (e) => errs.push(`FAIL uncaught (${lang} ${width}px ${scheme}): ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(`FAIL console error (${lang} ${width}px): ${m.text().slice(0, 300)}`); });
    await p.goto(URL + '#road');
    await p.waitForFunction(() => window.TR && window.TR.ready, null, { timeout: 20000 });
    return p;
  };
  const fetchedSync = (p) => p.fetched.some((u) => /features\/devicesync\/|strings-devicesync/.test(u));
  const loaded = (p) => p.waitForFunction(() => window.__sync && window.__sync.hooks > 0, null, { timeout: 15000 }).then(() => true, () => false);
  const hidden = (p, h) => p.evaluate((h) => {
    if (h) { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); }
    else { delete document.hidden; delete document.visibilityState; }
    document.dispatchEvent(new Event('visibilitychange'));
  }, h);
  const recordToasts = (p) => p.evaluate(() => { const n = document.getElementById('toast'); window.__toasts = []; new MutationObserver(() => { if (n.textContent) window.__toasts.push(n.textContent); }).observe(n, { childList: true, characterData: true, subtree: true }); });
  const toastSaid = (p, text) => p.waitForFunction((t) => window.__toasts.includes(t), text, { timeout: 15000 }).then(() => true, () => false);

  /* ---------- 1. Flag off, as shipped ---------- */
  {
    const p = await mk({});
    await p.waitForTimeout(1500);
    await hidden(p, true); await hidden(p, false); await p.evaluate(() => window.dispatchEvent(new Event('focus')));
    await p.waitForTimeout(1800);
    const s = await p.evaluate(() => window.__sync);
    check(!fetchedSync(p) && s.hooks === 0 && s.pulls === 0, 'flag off, signed in: nothing of it is fetched, no upload hook is set, coming back into view reads nothing', s);
    const remote = await p.evaluate(async () => { const m = await import('./js/app/core/remote-flags.js'); return { on: m.applyRemote({ deviceSync: false }, { deviceSync: true }, window.TR_CONFIG).flags.deviceSync, off: m.applyRemote({ deviceSync: true }, { deviceSync: false }, window.TR_CONFIG).flags.deviceSync }; });
    check(remote.on === false && remote.off === false, 'the remote switches may turn it off, never on', remote);
    await p.context().close();
    const q = await mk({ flags: { deviceSync: true }, cloud: false });
    await q.waitForTimeout(2500);
    check(await q.evaluate(() => !window.TRCloud || !window.TRCloud.enabled) && !errs.length, 'flag on without accounts: it does nothing (no errors)');
    await q.context().close();
  }

  /* ---------- 2. A phone and a computer ---------- */
  {
    server = { state: JSON.parse(JSON.stringify(Object.assign({}, SAVE, { local: { area: '' } }))), at: new Date(Date.now() - 60000).toISOString(), n: 0 };
    const phone = await mk({ flags: { deviceSync: true } });
    const desk = await mk({ flags: { deviceSync: true }, width: 1280, height: 800 });   /* signed in earlier: it has the same progress */
    check(await loaded(phone) && await loaded(desk) && fetchedSync(phone), 'flag on: the module is fetched after the first screen and sets the upload hooks');
    await phone.waitForFunction(() => !!localStorage.getItem('trialrun.v1.syncedAt'), null, { timeout: 8000 }).catch(() => {});
    const first = await phone.evaluate(() => JSON.parse(localStorage.getItem('trialrun.v1.syncedAt') || 'null'));
    check(first && first.u === UID && !isNaN(Date.parse(first.at)) && Date.parse(first.at) <= Date.parse(server.at), 'the first check after signing in only notes the account copy\'s time (with the account it belongs to)', first);
    /* The computer finishes lesson 2, while the phone has a lesson open in the background. */
    await desk.waitForFunction(() => !!localStorage.getItem('trialrun.v1.syncedAt'), null, { timeout: 8000 }).catch(() => {});
    await phone.evaluate(() => { go('learn'); window.__sameLoad = true; });
    await phone.waitForTimeout(300);
    await recordToasts(phone);
    await hidden(phone, true);
    const before = await phone.evaluate(() => ({ view: S.view, done2: !!S.learn.done[2] }));
    await desk.evaluate(() => { S.learn.done[2] = true; S.xp += 20; save(); });
    await desk.waitForFunction(() => window.__sync.pushes > 0, null, { timeout: 5000 }).catch(() => {});
    await desk.waitForTimeout(500);
    check(server.state && server.state.learn.done[2] && server.state.xp === 60, 'the computer finishes lesson 2: the account copy has it', server.state && { xp: server.state.xp, done: server.state.learn.done });
    /* The phone comes back into view. */
    await hidden(phone, false);
    await phone.waitForFunction(() => !!S.learn.done[2], null, { timeout: 8000 }).catch(() => {});
    const after = await phone.evaluate(() => ({ same: window.__sameLoad === true, view: S.view, done2: !!S.learn.done[2], xp: S.xp, area: S.local.area, focus: document.activeElement && document.activeElement.id, live: document.getElementById('toast').getAttribute('aria-live') || document.getElementById('toast').getAttribute('role') }));
    check(!before.done2 && after.done2 && after.xp === 60 && after.view === before.view && after.same, 'the phone takes in lesson 2 when it comes back into view, without a reload, staying on the screen it had open', { before, after });
    check(await toastSaid(phone, STRINGS.en['devicesync.took_in']) && after.focus !== 'toast', 'and says so in a toast that does not take focus', after);
    check(after.area === 'EH6' && !JSON.stringify(server.state).includes('EH6'), 'the phone\'s local-help area stays on the phone, and is never in the account copy');
    /* The phone, not brought back into view, is behind again: the computer finishes lesson 3, then the phone lesson 4. */
    await desk.evaluate(() => { S.learn.done[3] = true; S.xp += 30; save(); });
    await desk.waitForTimeout(600);
    check(server.state.learn.done[3], 'the computer finishes lesson 3');
    await recordToasts(phone);
    await phone.evaluate(() => { S.learn.done[4] = true; S.xp += 5; save(); });
    await phone.waitForFunction(() => !!S.learn.done[3], null, { timeout: 8000 }).catch(() => {});
    await phone.waitForTimeout(400);
    const acct = server.state;
    check(acct.learn.done[3] && acct.learn.done[4] && acct.learn.done[2] && acct.xp === 90, 'the phone\'s upload puts the two together: lessons 3 and 4 both in the account, the larger points', { done: acct.learn.done, xp: acct.xp });
    check(await phone.evaluate(() => !!S.learn.done[3] && !!S.learn.done[4]) && await toastSaid(phone, STRINGS.en['devicesync.merged']), 'and the phone shows lesson 3 from the computer too, and says so');
    /* Signed out: nothing is read. */
    await phone.evaluate(() => TRCloud.signOut());
    const pulls = await phone.evaluate(() => window.__sync.pulls);
    await hidden(phone, true); await hidden(phone, false); await phone.waitForTimeout(2500);
    check(await phone.evaluate((n) => window.__sync.pulls === n, pulls), 'signed out: coming back into view reads nothing');
    await phone.context().close(); await desk.context().close();
  }

  /* ---------- 3. German and Welsh ---------- */
  for (const lang of ['de', 'cy']) {
    server = { state: Object.assign({}, SAVE, { locale: lang, local: { area: '' } }), at: new Date(Date.now() - 60000).toISOString(), n: 0 };
    const p = await mk({ flags: { deviceSync: true }, lang });
    await loaded(p);
    await p.waitForFunction(() => !!localStorage.getItem('trialrun.v1.syncedAt'), null, { timeout: 8000 }).catch(() => {});
    /* then another device saves lesson 9 */
    server.state = Object.assign({}, SAVE, { locale: lang, local: { area: '' }, learn: { done: { 1: true, 9: true } }, xp: 99 }); server.at = tick();
    await recordToasts(p);
    await p.waitForTimeout(2100);
    await hidden(p, true); await hidden(p, false);
    check(await toastSaid(p, STRINGS[lang]['devicesync.took_in']) && STRINGS[lang]['devicesync.took_in'] !== STRINGS.en['devicesync.took_in'], `${lang}: the toast in ${lang === 'de' ? 'German' : 'Welsh'}`, await p.evaluate(() => window.__toasts));
    await p.context().close();
  }

  /* ---------- 4. 320 px, light and dark, reduced motion; axe ---------- */
  for (const scheme of ['light', 'dark']) {
    server = { state: Object.assign({}, SAVE, { local: { area: '' } }), at: new Date(Date.now() - 60000).toISOString(), n: 0 };
    const p = await mk({ flags: { deviceSync: true }, width: 320, height: 640, scheme, reducedMotion: 'reduce' });
    await loaded(p);
    await p.waitForFunction(() => !!localStorage.getItem('trialrun.v1.syncedAt'), null, { timeout: 8000 }).catch(() => {});
    server.state = Object.assign({}, SAVE, { local: { area: '' }, learn: { done: { 1: true, 5: true } }, xp: 120 }); server.at = tick();
    await recordToasts(p);
    await p.waitForTimeout(2100);
    await hidden(p, true); await hidden(p, false);
    check(await toastSaid(p, STRINGS.en['devicesync.took_in']), `320 px ${scheme}: the toast is shown`);
    const fit = await p.evaluate(() => { const t = document.getElementById('toast').getBoundingClientRect(); return { right: t.right, width: innerWidth, scroll: document.documentElement.scrollWidth }; });
    check(fit.right <= fit.width + 1 && fit.scroll <= fit.width + 1, `320 px ${scheme}: the toast fits, nothing scrolls sideways`, fit);
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(`${v.id} ${n.target.join(' ')} ${n.html.slice(0, 120)}`);
    check(!bad.length, `320 px ${scheme}, reduced motion: axe (WCAG 2.2 AA) finds nothing on the Road with the toast`, bad);
    await p.context().close();
  }

  await b.close(); web.close();
  console.log('\nerrors', JSON.stringify(errs, null, 1));
  process.exit(errs.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
