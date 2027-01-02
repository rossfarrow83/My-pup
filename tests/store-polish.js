/* Store polish (docs/store-polish.md): the rating prompt (ratingPrompt flag), one router for links and notification taps
   (deepLinks flag), the app link files, the icon and splash pipeline and the store screenshot generator. In the
   browser, with a stand-in for the native wrapper (Capacitor: App, LocalNotifications, InAppReview); no outside
   service is called.
   1. Flags off (as shipped): no store polish module is fetched, nothing is stored, the store's prompt is never asked
      for (even in a native build with a review plugin and a certificate just earned); with appLinks and nativePush on,
      the old link and tap routing stay in charge.
   2. Rating prompt rules (pure): moments, first run, errors, trials, offline, 120 days, 3 a year, no store prompt.
   3. Rating prompt in the app: never on the first run; after the certificate on a later start, the store's prompt is
      asked for once, after a pause, with nothing drawn by the app; not again for the test passed (too soon); not in a
      session with an error, nor while a trial is under way; not for something already true when the app started;
      on the website (no store prompt) nothing at all; a good day in the simulation counts.
   4. Deep links: the router's map, checked in the browser for links and notification data; a link that opens the app
      goes to its screen, invitation or certificate check, other hosts and sign-in links are ignored, a link is followed
      once; notification taps go through the same map (unknown -> trial, never the hand-over); old listener stands down.
   5. App link files: in step with the router and brand.json (--check), templates until real values (--ready), real
      values written correctly.
   6. Icons and splash screens: every file the right size with no alpha where the stores refuse it; a preview set
      drawn from the master is complete.
   7. Screenshots: the demo state matches the App Review seed in 0009; a run writes exact store sizes in English and
      German with caption bands; captions are drafts with no claims.
   8. axe on the screens touched (the Road and Me with both flags on).
   Run with: NODE_PATH=$(npm root -g) node tests/store-polish.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');
const REPO = path.join(__dirname, '..'), ROOT = path.join(REPO, 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SITE = JSON.parse(fs.readFileSync(path.join(ROOT, 'brand.json'), 'utf8')).siteUrl;
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 120, learn: { done: { 1: true, 2: true } } };
const DAY = 864e5;
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 700) : '')); else console.log('ok', m); };
const node = (args, opts = {}) => spawnSync(process.execPath, args, Object.assign({ cwd: REPO, encoding: 'utf8', env: Object.assign({}, process.env), timeout: 180000 }, opts));

/* A native wrapper stand-in: App (links), LocalNotifications (taps) and, unless review is false, InAppReview. */
const capacitor = (o) => {
  window.__cap = { review: 0, listeners: {} };
  const listen = (name, fn) => { (window.__cap.listeners[name] = window.__cap.listeners[name] || []).push(fn); return Promise.resolve({ remove() {} }); };
  window.__fire = (name, data) => (window.__cap.listeners[name] || []).forEach((f) => f(data));
  const Plugins = {
    App: { addListener: listen, getLaunchUrl: async () => (o.launch ? { url: o.launch } : undefined) },
    LocalNotifications: { checkPermissions: async () => ({ display: 'granted' }), requestPermissions: async () => ({ display: 'granted' }), schedule: async () => ({}), getPending: async () => ({ notifications: [] }), cancel: async () => {}, addListener: listen }
  };
  if (o.review !== false) Plugins.InAppReview = { requestReview: async () => { window.__cap.review++; } };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => o.platform || 'ios', Plugins };
};

(async () => {
  const rules = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'js/app/features/polish/rating-rules.js')).toString('base64'));
  const map = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'js/app/features/polish/linkmap.js')).toString('base64'));
  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const mk = async ({ flags = {}, config = {}, save = SAVE, cap = null, record = null, width = 390 } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, timezoneId: 'Europe/London', serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    if (record) await ctx.addInitScript((r) => { if (!sessionStorage.getItem('rated')) { sessionStorage.setItem('rated', '1'); localStorage.setItem('trialrun.rating.v1', JSON.stringify(r)); } }, record);
    if (cap) await ctx.addInitScript(capacitor, cap);
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG, ${JSON.stringify(config)}); Object.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ sim2: false }, flags))});` }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ status: 404, body: '' }));
    const asked = [];
    ctx.on('request', (r) => asked.push(r.url()));
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.on('pageerror', (e) => { if (!/__planted__/.test(e.message)) errs.push('PAGEERR ' + e.message); });
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|Service Worker registration blocked|status of 4\d\d|__planted__/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.asked = asked;
    return p;
  };
  const polishFetched = (p) => p.asked.filter((u) => /features\/polish\//.test(u));
  const reviews = (p) => p.evaluate(() => window.__cap.review);
  const earnCert = (p) => p.evaluate(() => { TR.S.test.mc.passed = TR.S.test.hz.passed = TR.S.test.rd.passed = true; TR.S.trial.status = 'done'; TR.render(); });
  const passTest = (p) => p.evaluate(() => { TR.S.test.mc.passed = TR.S.test.hz.passed = TR.S.test.rd.passed = true; TR.render(); });
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze(), bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(v.id + ' ' + n.target.join(' '));
    check(!bad.length, 'axe: no WCAG 2.2 AA violations on ' + label, bad.slice(0, 6));
  };

  /* ---------- 1. Flags off (as shipped) ---------- */
  {
    const p = await mk({ cap: { platform: 'ios' }, record: { v: 1, launches: 5, firstAt: Date.now() - 400 * DAY, asked: [] } });
    await p.goto(URL);
    await earnCert(p);
    await p.waitForTimeout(2200);
    check(polishFetched(p).length === 0, 'flags off: no store polish module is fetched', polishFetched(p));
    check(await reviews(p) === 0, 'flags off: the store\'s rating prompt is never asked for, even in a native build with a review plugin and a certificate just earned');
    check(await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.rating.v1')).launches === 5 && typeof TR.ratingState === 'undefined' && typeof TR.dlOpen === 'undefined'), 'flags off: the rating record is not touched and nothing new is on window.TR');
    check(await p.evaluate(() => TR.FLAGS.ratingPrompt === false && TR.FLAGS.deepLinks === false), 'flags off: ratingPrompt and deepLinks are false in the shipped config');
    await p.context().close();
    const q = await mk({ flags: { appLinks: true, nativePush: true }, cap: { platform: 'ios', launch: SITE + '#me' } });
    await q.goto(URL);
    await q.waitForTimeout(300);
    check(polishFetched(q).length === 0, 'flags off, appLinks and nativePush on: no store polish module is fetched');
    check(await q.evaluate(() => TR.notifyExt.routeTo === TR.ntRouteTo && typeof TR.routeFor === 'function' && TR.S.view === 'road'), 'flags off: notification taps use notify\'s own router and links use store/links.js (which ignores #me, as before)', await q.evaluate(() => TR.S.view));
    await q.evaluate(() => window.__fire('localNotificationActionPerformed', { notification: { extra: { route: 'me' } } }));
    await q.waitForFunction(() => TR.S.view === 'me', null, { timeout: 3000 }).catch(() => {});
    check(await q.evaluate(() => TR.S.view === 'me'), 'flags off: a reminder tap still opens its screen through notify');
    check(await q.evaluate(() => (window.__cap.listeners.appUrlOpen || []).length === 1), 'flags off: one appUrlOpen listener (store/links.js)');
    await q.context().close();
    const rf = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'js/app/core/remote-flags.js')).toString('base64'));
    check(rf.REMOTE_POLICY.ratingPrompt.off === true && rf.REMOTE_POLICY.ratingPrompt.on === false && rf.REMOTE_POLICY.deepLinks.off === true && rf.REMOTE_POLICY.deepLinks.on === false, 'remote switches can only turn ratingPrompt and deepLinks off');
  }

  /* ---------- 2. Rating rules (pure) ---------- */
  {
    const now = Date.UTC(2026, 11, 12);
    const rec = (o) => rules.ratingRecord(Object.assign({ launches: 3, firstAt: now - 30 * DAY, asked: [] }, o), now);
    const ok = { moment: 'certificate', available: true };
    const why = (r, c) => rules.ratingAllowed(r, Object.assign({}, ok, c), now).why;
    check(rules.ratingAllowed(rec({}), ok, now).ok, 'rules: a certificate on a later start, nothing asked before: allowed');
    check(why(rec({}), { moment: 'opened' }) === 'not_a_moment' && why(rec({}), { moment: 'error' }) === 'not_a_moment', 'rules: only certificate, test and good day are moments');
    check(why(rec({ launches: 1 }), {}) === 'first_run' && why(rec({}), { firstRunThisSession: true }) === 'first_run', 'rules: never on the first run (first launch, or the session the first run happened in)');
    check(why(rec({}), { errorThisSession: true }) === 'error', 'rules: never after an error in the session');
    check(why(rec({}), { trialUnderWay: true }) === 'trial', 'rules: never while a trial is under way');
    check(why(rec({}), { offline: true }) === 'offline', 'rules: never offline');
    check(why(rec({}), { available: false }) === 'no_store_prompt', 'rules: nothing without the store\'s own prompt (the website, or no plugin)');
    check(why(rec({ asked: [now - 119 * DAY] }), {}) === 'too_soon' && !why(rec({ asked: [now - 121 * DAY] }), {}), 'rules: at most once in 120 days');
    check(why(rec({ asked: [now - 362 * DAY, now - 241 * DAY, now - 121 * DAY] }), {}) === 'year_limit' && !why(rec({ asked: [now - 366 * DAY, now - 241 * DAY, now - 121 * DAY] }), {}), 'rules: at most 3 in any 365 days');
    check(rules.RATING_GAP_DAYS === 120 && rules.RATING_MAX_PER_YEAR === 3, 'rules: 120 days and 3 a year');
    const r0 = rules.ratingRecord({ launches: -1, asked: ['x', now + 9 * DAY, now - DAY], firstAt: 'no' }, now);
    check(r0.launches === 0 && r0.asked.length === 1 && r0.firstAt === now, 'rules: a damaged record is read safely');
    check(rules.ratingMomentOf({ cert: false, test: true }, { cert: true, test: true }) === 'certificate' && rules.ratingMomentOf({ test: false }, { test: true }) === 'test'
      && rules.ratingMomentOf({ goodDayAt: 0 }, { goodDayAt: 5 }) === 'goodDay' && rules.ratingMomentOf({ cert: true, test: true, goodDayAt: 5 }, { cert: true, test: true, goodDayAt: 5 }) === '', 'rules: moments are changes, not states');
  }

  /* ---------- 3. Rating prompt in the app ---------- */
  {
    const p = await mk({ flags: { ratingPrompt: true }, cap: { platform: 'ios' }, record: { v: 1, launches: 0, firstAt: Date.now(), asked: [] } });
    await p.goto(URL);
    check(polishFetched(p).some((u) => /rating\.js/.test(u)) && !polishFetched(p).some((u) => /deeplinks|linkmap/.test(u)), 'on: the rating modules load, the router does not');
    const dom0 = await p.evaluate(() => document.querySelectorAll('dialog, [role="dialog"], [role="alertdialog"]').length);
    await earnCert(p);
    await p.waitForTimeout(2200);
    const s1 = await p.evaluate(() => TR.ratingState());
    check(await reviews(p) === 0 && s1.record.launches === 1 && s1.log.some((x) => x.moment === 'certificate' && x.why === 'first_run'), 'first launch: a certificate earned does not ask (never on the first run)', s1);
    /* A later start, with the certificate not yet earned. */
    await p.evaluate(() => { TR.S.test.mc.passed = TR.S.test.hz.passed = TR.S.test.rd.passed = false; TR.S.trial.status = 'idle'; TR.save(); });
    await p.reload();
    await earnCert(p);
    await p.waitForTimeout(500);
    check(await reviews(p) === 0, 'second launch: not asked straight away (a pause after the moment)');
    await p.waitForTimeout(1500);
    const s2 = await p.evaluate(() => TR.ratingState());
    check(await reviews(p) === 1 && s2.record.launches === 2 && s2.record.asked.length === 1, 'second launch: after the certificate, the store\'s prompt is asked for once', s2);
    check(await p.evaluate(() => document.querySelectorAll('dialog, [role="dialog"], [role="alertdialog"]').length) === dom0 && !/rate (this|us|the app)|enjoy(ing)? (the|this) app|are you happy|5 stars|five stars/i.test(await p.evaluate(() => document.body.innerText)), 'nothing drawn by the app: no dialog, no "are you happy?" question');
    check(JSON.stringify(Object.keys(JSON.parse(await p.evaluate(() => localStorage.getItem('trialrun.rating.v1')))).sort()) === JSON.stringify(['asked', 'firstAt', 'launches', 'v']), 'the record on the phone holds only counts and times');
    /* Too soon: the test passed again on the next start. */
    await p.evaluate(() => { TR.S.test.mc.passed = false; TR.save(); });
    await p.reload();
    await passTest(p); await p.waitForTimeout(2000);
    check(await reviews(p) === 0 && (await p.evaluate(() => TR.ratingState())).log.some((x) => x.why === 'too_soon'), 'a later moment within 120 days: not asked');
    /* An error in the session. */
    await p.evaluate(() => { const r = JSON.parse(localStorage.getItem('trialrun.rating.v1')); r.asked = [Date.now() - 200 * 864e5]; localStorage.setItem('trialrun.rating.v1', JSON.stringify(r)); TR.S.test.mc.passed = false; TR.save(); });
    await p.reload();
    await p.evaluate(() => setTimeout(() => { throw new Error('__planted__ error'); }, 0));
    await p.waitForTimeout(100);
    await passTest(p); await p.waitForTimeout(2000);
    check(await reviews(p) === 0 && (await p.evaluate(() => TR.ratingState())).log.some((x) => x.why === 'error'), 'after an error in the session: not asked');
    /* A trial under way. */
    await p.evaluate(() => { TR.S.test.mc.passed = false; TR.save(); });
    await p.reload();
    await p.evaluate(() => { TR.S.trial.status = 'running'; });
    await passTest(p); await p.waitForTimeout(2000);
    check(await reviews(p) === 0 && (await p.evaluate(() => TR.ratingState())).log.some((x) => x.why === 'trial'), 'during a trial: not asked');
    /* Already true when the app started: not a moment. */
    await p.evaluate(() => { TR.S.trial.status = 'done'; TR.save(); });
    await p.reload();
    await p.evaluate(() => TR.render()); await p.waitForTimeout(1800);
    check(await reviews(p) === 0 && (await p.evaluate(() => TR.ratingState())).log.length === 0, 'a certificate earned before this start does not count');
    /* A good day in the simulation (the welfare grade "as good as a careful carer"). */
    await p.evaluate(() => { TR.S.sim = { phase: 'result', result: { grades: { welfare: 'asGood' }, at: Date.now() } }; TR.render(); });
    await p.waitForTimeout(2000);
    check(await reviews(p) === 1 && (await p.evaluate(() => TR.ratingState())).log.some((x) => x.moment === 'goodDay' && x.ok), 'a good day in the simulation: asked for once', await p.evaluate(() => TR.ratingState()));
    await axe(p, 'the Road with the rating prompt on');
    await p.context().close();
    /* The website: no store prompt, nothing at all. */
    const w = await mk({ flags: { ratingPrompt: true }, record: { v: 1, launches: 4, firstAt: Date.now() - 50 * DAY, asked: [] } });
    await w.goto(URL);
    await earnCert(w); await w.waitForTimeout(2000);
    check((await w.evaluate(() => TR.ratingState())).log.some((x) => x.why === 'no_store_prompt') && await w.evaluate(() => TR.ratingAdapter() === null), 'website: no store prompt, so nothing is asked and nothing is shown');
    await w.context().close();
    /* A native build without a review plugin: the stub adapter is null. */
    const n = await mk({ flags: { ratingPrompt: true }, cap: { platform: 'android', review: false } });
    await n.goto(URL);
    check(await n.evaluate(() => TR.ratingAdapter() === null), 'native build without an in-app review plugin: no adapter, nothing asked');
    await n.context().close();
  }

  /* ---------- 4. Deep links: one router ---------- */
  {
    const p = await mk({ flags: { deepLinks: true, appLinks: true, nativePush: true, partnerPortal: true }, config: { appLinkHosts: ['trialrun.example'] }, cap: { platform: 'android', launch: SITE + '#learn' } });
    await p.goto(URL);
    await p.waitForFunction(() => TR.S.view === 'learn', null, { timeout: 5000 }).catch(() => {});
    check(await p.evaluate(() => TR.S.view === 'learn'), 'a link that starts the app (#learn) opens that screen');
    check(await p.evaluate(() => (window.__cap.listeners.appUrlOpen || []).length === 1 && TR.notifyExt.routeTo !== TR.ntRouteTo), 'with deepLinks on, one appUrlOpen listener (the router) and notify\'s taps go through it');
    const links = await p.evaluate((s) => [
      s + '#me', s + 'index.html#trial', s + '#home', s + '#partner=ABCDEFGHJK', s + '#invite=HOUSE123', s + '#take=abc', s + 'verify.html?code=TR-AB12-CD34', s + 'verify.html?code=<x>',
      s + '#paywall', s + '#intro', s + '#access_token=abc&type=magiclink', s, 'https://trialrun.example/#test', 'https://evil.example.com/My-pup/#me', 'http://rossfarrow83.github.io/My-pup/#me', 'javascript:alert(1)', ''
    ].map((u) => [u, TR.dlRouteOfUrl(u)]), SITE);
    const want = ['me', 'trial', 'road', 'partner=ABCDEFGHJK', 'invite=HOUSE123', 'take=abc', 'verify.html?code=TR-AB12-CD34', 'verify.html', '', '', '', '', 'test', '', '', '', ''];
    check(JSON.stringify(links.map((x) => x[1])) === JSON.stringify(want), 'map, links: screens in the list, invitations, hand-overs and certificate checks on the site\'s hosts; nothing else (other hosts, http, sign-in links, the first run, screens not listed)', links);
    const notes = await p.evaluate((s) => [{ route: 'me' }, { route: '#learn' }, { route: 'take' }, { route: 'intro' }, { route: 'nope' }, { url: './#test' }, { url: s + '#invite=HOUSE123' }, { url: s + '#take=abc' }, { url: 'https://evil.example.com/#me' }, { route: 'partner=ABCDEFGHJK' }, {}, null]
      .map((d) => TR.dlRouteOfNotification(d)), SITE);
    check(JSON.stringify(notes) === JSON.stringify(['me', 'learn', 'trial', 'trial', 'trial', 'test', 'invite=HOUSE123', 'trial', 'trial', 'partner=ABCDEFGHJK', 'trial', 'trial']), 'map, notifications: a named route or the #view in the url; invitations on the site; never the hand-over or the first run; unknown -> trial', notes);
    check(await p.evaluate(() => JSON.stringify([TR.targetOf('me', Object.keys(TR.VIEWS)), TR.targetOf('take', Object.keys(TR.VIEWS)), TR.targetOf('nope', Object.keys(TR.VIEWS))])) === JSON.stringify([{ view: 'me' }, null, null]), 'map: a route is opened only if its screen exists (and is not the hand-over)');
    await p.evaluate((u) => window.__fire('appUrlOpen', { url: u }), SITE + '#me');
    await p.waitForFunction(() => TR.S.view === 'me', null, { timeout: 3000 }).catch(() => {});
    check(await p.evaluate(() => TR.S.view === 'me'), 'a link opened while the app runs (#me) goes to that screen');
    await p.evaluate(() => window.__fire('appUrlOpen', { url: 'https://evil.example.com/My-pup/#learn' })); await p.waitForTimeout(200);
    await p.evaluate((u) => window.__fire('appUrlOpen', { url: u }), SITE + '#access_token=abc');  await p.waitForTimeout(200);
    check(await p.evaluate(() => TR.S.view === 'me'), 'links on other hosts and sign-in links are ignored');
    await p.evaluate((u) => window.__fire('appUrlOpen', { url: u }), SITE + '#partner=QRSTUVWXYZ');
    await p.waitForFunction(() => TR.S.view === 'partner', null, { timeout: 5000 }).catch(() => {});
    check(await p.evaluate(() => TR.S.view === 'partner' && TR.S.partner.code === 'QRSTUVWXYZ'), 'an invitation link goes through the website\'s own link route', await p.evaluate(() => [TR.S.view, TR.S.partner]));
    await p.evaluate(() => TR.go('road'));
    await p.evaluate((u) => { window.__fire('appUrlOpen', { url: u }); }, SITE + '#test');
    await p.waitForFunction(() => TR.S.view === 'test', null, { timeout: 3000 }).catch(() => {});
    await p.evaluate(() => TR.go('road'));
    await p.evaluate((u) => { window.__fire('appUrlOpen', { url: u }); }, SITE + '#test'); await p.waitForTimeout(300);
    check(await p.evaluate(() => TR.S.view === 'road'), 'the same link twice within 3 seconds (launch address and appUrlOpen) is followed once');
    /* Notification taps through the same router. */
    const tap = async (extra) => { await p.evaluate((x) => window.__fire('localNotificationActionPerformed', { notification: { id: 41002, extra: x } }), extra); await p.waitForTimeout(250); return p.evaluate(() => TR.S.view); };
    check(await tap({ route: 'learn' }) === 'learn', 'a reminder tap opens its screen through the router');
    check(await tap({ route: 'take' }) === 'trial', 'a reminder never opens the hand-over (the trial screen instead)');
    check(await tap({ url: './#me' }) === 'me', 'a reminder\'s #view in its url works as before');
    check(await tap({}) === 'trial', 'a reminder with no route opens the trial screen, as before');
    await p.evaluate(() => TR.go('me'));
    await axe(p, 'Me with deepLinks on');
    await p.evaluate((u) => window.__fire('appUrlOpen', { url: u }), SITE + 'verify.html?code=TR-AB12-CD34');
    await p.waitForURL(/verify\.html\?code=TR-AB12-CD34$/, { timeout: 5000 }).catch(() => {});
    check(/verify\.html\?code=TR-AB12-CD34$/.test(p.url()), 'a certificate link opens the check page in the app', p.url());
    await p.context().close();
    /* Cold start from a reminder tap: held until the app is interactive. */
    const c = await mk({ flags: { deepLinks: true, nativePush: true }, cap: { platform: 'ios' } });
    await c.goto(URL + '#road');
    await c.evaluate(() => { window.TR.interactive = false; TR.notifyExt.routeTo('me'); });
    check(await c.evaluate(() => TR.S.view === 'road'), 'cold start: a tap before the app is interactive waits');
    await c.evaluate(() => { window.TR.interactive = true; });
    await c.waitForFunction(() => TR.S.view === 'me', null, { timeout: 3000 }).catch(() => {});
    check(await c.evaluate(() => TR.S.view === 'me'), 'cold start: then opens the screen');
    await c.context().close();
  }

  /* ---------- 5. App link files ---------- */
  {
    const chk = node(['scripts/app-links.mjs', '--check']);
    check(chk.status === 0, 'app links: www/.well-known files match deploy/app-links.json, brand.json and the router (--check)', chk.stderr);
    const ready = node(['scripts/app-links.mjs', '--ready']);
    /* The app id is a placeholder (com.example.*) until the rebrand sets the real one with --app-id; the team id and the
       signing key's fingerprint stay placeholders until the store accounts exist. */
    const placeholderId = /^com\.example\./.test(JSON.parse(fs.readFileSync(path.join(ROOT, 'brand.json'), 'utf8')).appId);
    check(ready.status === 1 && /TEAMID|team ID/i.test(ready.stdout) && /SHA-256|sha256/i.test(ready.stdout) && /com\.example/.test(ready.stdout) === placeholderId, 'app links: placeholders are not ready, so pages.yml leaves the files out (and a placeholder app id is named only while there is one)', ready.stdout);
    const aasa = JSON.parse(fs.readFileSync(path.join(ROOT, '.well-known/apple-app-site-association'), 'utf8'));
    const frags = aasa.applinks.details[0].components.map((c) => c['#']).filter(Boolean);
    check(map.LINK_VIEWS.every((v) => frags.includes(v)) && ['partner=*', 'invite=*', 'take=*'].every((v) => frags.includes(v)) && !frags.some((f) => f === '*' || /access_token/.test(f)),
      'app links: apple-app-site-association claims exactly the router\'s screens and link routes, never every fragment (sign-in links stay in the browser)', frags);
    const yml = fs.readFileSync(path.join(REPO, '.github/workflows/pages.yml'), 'utf8');
    check(/app-links\.mjs --ready/.test(yml) && yml.indexOf('app-links.mjs --ready') < yml.indexOf('Pack the site'), 'pages.yml removes the files before packing unless --ready passes');
    /* Real values (made up for the test) in a copy. */
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'applinks-'));
    fs.mkdirSync(path.join(tmp, 'www'), { recursive: true }); fs.mkdirSync(path.join(tmp, 'deploy'));
    const brand = JSON.parse(fs.readFileSync(path.join(ROOT, 'brand.json'), 'utf8')); brand.appId = 'org.test.placeholderapp';
    fs.writeFileSync(path.join(tmp, 'www/brand.json'), JSON.stringify(brand));
    const fp = Array.from({ length: 32 }, (x, i) => ((i * 7) % 256).toString(16).toUpperCase().padStart(2, '0')).join(':');
    fs.writeFileSync(path.join(tmp, 'deploy/app-links.json'), JSON.stringify({ appleTeamId: 'ABCDE12345', sha256CertFingerprints: [fp], pathPrefix: '/' }));
    const w = node(['scripts/app-links.mjs', '--root', tmp]), r2 = node(['scripts/app-links.mjs', '--root', tmp, '--ready']);
    const a2 = JSON.parse(fs.readFileSync(path.join(tmp, 'www/.well-known/apple-app-site-association'), 'utf8')), l2 = JSON.parse(fs.readFileSync(path.join(tmp, 'www/.well-known/assetlinks.json'), 'utf8'));
    check(w.status === 0 && r2.status === 0 && a2.applinks.details[0].appIDs[0] === 'ABCDE12345.org.test.placeholderapp' && l2[0].target.package_name === 'org.test.placeholderapp' && l2[0].target.sha256_cert_fingerprints[0] === fp,
      'app links: with real values the files carry the team id, package and fingerprint, and --ready passes', [w.stderr, r2.stdout]);
    fs.writeFileSync(path.join(tmp, 'deploy/app-links.json'), JSON.stringify({ appleTeamId: 'ABCDE12345', sha256CertFingerprints: ['ab:cd'] }));
    check(node(['scripts/app-links.mjs', '--root', tmp, '--ready']).status === 1, 'app links: a malformed fingerprint is not ready');
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  /* ---------- 6. Icons and splash screens ---------- */
  {
    const c = node(['scripts/app-icons.mjs', '--check']);
    check(c.status === 0, 'icons: every iOS, Android and web icon and splash file is there, the right size, no alpha where the stores refuse it', c.stderr);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'icons-'));
    const svg = path.join(tmp, 'logo.svg');
    fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#1B7A4B"/></svg>');
    const g = node(['scripts/app-icons.mjs', '--master', svg, '--out', tmp, '--background', '#FFFFFF'], { env: Object.assign({}, process.env, { NODE_PATH: process.env.NODE_PATH || '' }) });
    const c2 = node(['scripts/app-icons.mjs', '--check', '--out', tmp]);
    /* The generator's exit, signal and output are in the failure (a CI run once had it fail with nothing printed:
       the missing colour file below threw before the failures were listed). */
    check(g.status === 0 && c2.status === 0, 'icons: a new master logo produces the complete set, each the right size', [g.status, g.signal, g.error && g.error.message, (g.stderr || '').slice(-600), (g.stdout || '').slice(-200), c2.stderr]);
    const bgFile = path.join(tmp, 'android/app/src/main/res/values/ic_launcher_background.xml');
    check(fs.existsSync(bgFile) && /#FFFFFF/.test(fs.readFileSync(bgFile, 'utf8')), 'icons: the adaptive icon background colour follows --background');
    fs.rmSync(tmp, { recursive: true, force: true });
    const xml = fs.readFileSync(path.join(REPO, 'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml'), 'utf8');
    check(/@mipmap\/ic_launcher_foreground/.test(xml) && /@color\/ic_launcher_background/.test(xml), 'icons: the adaptive icon uses the drawn foreground and the background colour');
  }

  /* ---------- 7. Screenshots ---------- */
  {
    const cfg = JSON.parse(fs.readFileSync(path.join(REPO, 'scripts/store/screenshots.json'), 'utf8'));
    const sql = fs.readFileSync(path.join(REPO, 'supabase/migrations/0009_store.sql'), 'utf8');
    const seed = cfg.demoState.state;
    check(sql.includes(`'name', 'Alex'`) && sql.includes(`'breed', '${seed.breed}'`) && sql.includes(`'xp', ${seed.xp}`) && sql.includes(`jsonb_build_object('name', '${seed.pup.name}', 'look', ${seed.pup.look}, 'collar', '${seed.pup.collar}')`) && seed.name === 'Alex'
      && sql.includes(`'1', true, '2', true, '3', true, '4', true`) && Object.keys(seed.learn.done).length === 4, 'screenshots: the demo state is the App Review demo account\'s (review_demo_reset in 0009)');
    for (const d of cfg.devices) check(d.width % d.scale === 0 && d.height % d.scale === 0 && (d.store !== 'google' || Math.max(d.width, d.height) <= 2 * Math.min(d.width, d.height)) && d.note, `screenshots: ${d.id} is a whole CSS viewport (within 2:1 for Google Play), with a note on the store rule`);
    check(cfg.devices.some((d) => d.id === 'iphone-6.9' && d.width === 1320 && d.height === 2868) && cfg.devices.some((d) => d.id === 'android-phone' && d.width === 1080 && d.height === 1920), 'screenshots: the 6.9-inch iPhone and the Android phone sizes');
    check(cfg.devices.some((d) => d.id === 'ipad-13' && d.width === 2064 && d.height === 2752 && d.tablet && d.default) && cfg.devices.some((d) => d.id === 'android-tablet-10' && d.store === 'google' && d.tablet && d.default && Math.min(d.width, d.height) >= 1080 && Math.max(d.width, d.height) <= 7680 && d.width * 16 === d.height * 9 && d.width / d.scale >= 600), 'screenshots: the 13-inch iPad (2064 x 2752) and an Android 10-inch tablet (9:16, 1,080 to 7,680 px), taken by default as tablets, wide enough for the tablet layout');
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-'));
    /* The trial screen is the realistic puppy game (sim2, on as shipped), played to mid-day with the puppy and the
       action bar on screen (the script checks both and fails otherwise), not the Puppy tab's tricks. */
    /* No first-run tip in the pictures: the app's own "seen" marks for every tip (onboarding2 tips and tab dots, the
       puppy game's coaching lines) are put on the phone, and the script fails if one still shows. */
    const hintsSrc = fs.readFileSync(path.join(ROOT, 'js/app/features/simui/hints.js'), 'utf8');
    const homeSrc = fs.readFileSync(path.join(ROOT, 'js/app/features/onboarding2/home.js'), 'utf8');
    const coachIds = [...hintsSrc.slice(hintsSrc.indexOf('const COACH'), hintsSrc.indexOf('export function coachStep')).matchAll(/\{ id: "([a-zA-Z]+)"/g)].map((m) => m[1]);
    const tipIds = [...new Set([...homeSrc.matchAll(/data-tip="([a-z]+)"/g)].map((m) => m[1]).concat(JSON.parse(/const TIP_TABS = (\[[^\]]*\])/.exec(homeSrc)[1])))];
    const seen = (cfg.seen && cfg.seen.state) || {};
    check(coachIds.length >= 5 && coachIds.every((id) => seen.sim && seen.sim.coach && seen.sim.coach[id] === true), 'screenshots: every coaching line of the puppy game is marked seen (screenshots.json "seen")', { coachIds, seen: seen.sim });
    check(tipIds.includes('tour') && tipIds.every((id) => seen.ob2 && seen.ob2.tips && seen.ob2.tips[id] === 1) && ['road', 'trial', 'learn', 'me'].every((k) => seen.ob2.tabs[k] === 1), 'screenshots: every first-run tip and tab dot is marked seen', { tipIds, seen: seen.ob2 });
    const shotSrc = fs.readFileSync(path.join(REPO, 'scripts/store-screenshots.mjs'), 'utf8');
    check(/a first-run tip still shows/.test(shotSrc) && !/ok\.click\(\)/.test(shotSrc), 'screenshots: tips are dismissed by the saved marks, never by tapping "Got it", and a tip left showing fails the run');
    const trialScreen = cfg.screens.find((s) => s.id === 'trial');
    check(trialScreen && trialScreen.hash === 'trial' && trialScreen.play === 'simMidDay', 'screenshots: the trial screen plays the puppy game to mid-day');
    const r = node(['scripts/store-screenshots.mjs', '--device', 'android-phone', '--screens', 'road,trial,me', '--locale', 'en,de', '--captions', '--out', out]);
    const files = ['en', 'de'].flatMap((l) => ['01-road', '02-trial', '03-me'].map((f) => path.join(out, l, 'android-phone', f + '.png')));
    const info = files.filter((f) => fs.existsSync(f)).map((f) => { const x = fs.readFileSync(f); return [x.readUInt32BE(16), x.readUInt32BE(20), x[25]]; });
    check(r.status === 0 && info.length === 6 && info.every((i) => i[0] === 1080 && i[1] === 1920 && i[2] === 2), 'screenshots: English and German, with captions, at exactly 1080 x 1920, no alpha; the puppy game mid-day with the puppy and the action bar', [r.stderr.slice(-400), info]);
    fs.rmSync(out, { recursive: true, force: true });
    /* The action bar sticks to the bottom and draws over what is behind it: the script fails when it covers a room
       button. The iPhone 6.5-inch picture with its caption band, where it once did, now places the room clear of it. */
    check(/the action bar or the tab bar covers room buttons/.test(shotSrc) && /simLayout, "none"/.test(shotSrc), 'screenshots: a room button under the action bar (or off screen) in the puppy game fails the run');
    const r65 = node(['scripts/store-screenshots.mjs', '--device', 'iphone-6.5', '--screens', 'trial', '--locale', 'en', '--captions', '--out', out]);
    check(r65.status === 0 && fs.existsSync(path.join(out, 'en', 'iphone-6.5', '01-trial.png')), 'screenshots: iPhone 6.5-inch with captions, the puppy game with every room button clear of the action bar', (r65.stderr || '').slice(-400));
    fs.rmSync(out, { recursive: true, force: true });
    /* Every caption fits the band (three lines at most: 65 characters, captionMax), and the script refuses one that does not. */
    check(cfg.captionMax === 65, 'screenshots: captions are limited to 65 characters (captionMax)');
    const cc = node(['scripts/store-screenshots.mjs', '--check-captions']);
    check(cc.status === 0, 'captions: every caption in every language fits the band (--check-captions)', (cc.stderr || '').slice(-600));
    const tight = node(['scripts/store-screenshots.mjs', '--check-captions', '--caption-max', '40']);
    check(tight.status !== 0 && /en road: the caption is 63 characters, over 40/.test(tight.stderr), 'captions: a caption over the limit is refused, named with its length', (tight.stderr || '').slice(0, 300));
    const enCaps = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'en', 'store-captions.json'), 'utf8')).items;
    check(!/hour by hour/i.test(enCaps.find((i) => i.id === 'trial').caption), 'captions: the trial caption describes the realistic game, not the old hour-by-hour trial');
    /* The Google Play feature graphic: 1024 x 500, PNG, no alpha, from the brand's own assets. */
    const fgOut = fs.mkdtempSync(path.join(os.tmpdir(), 'fg-'));
    const fg = node(['scripts/feature-graphic.mjs', '--out', fgOut]);
    const fgFile = path.join(fgOut, 'en', 'feature-graphic', 'feature-graphic.png');
    const fgc = fs.existsSync(fgFile) ? node(['scripts/feature-graphic.mjs', '--check', fgFile]) : { status: 1 };
    check(fg.status === 0 && fgc.status === 0, 'feature graphic: 1024 x 500, PNG, no alpha, with the name and the tagline clear of the edges', [(fg.stderr || '').slice(-400)]);
    const src = fs.readFileSync(path.join(REPO, 'scripts/feature-graphic.mjs'), 'utf8');
    check(/brand\.name/.test(src) && /brand\.tagline/.test(src) && /site\/img\/puppy\.svg/.test(src) && !/\bfree\b|£|\bbest\b/i.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'feature graphic: drawn from brand.json and the home page puppy, with no other wording');
    fs.rmSync(fgOut, { recursive: true, force: true });
    const ign = fs.readFileSync(path.join(REPO, '.gitignore'), 'utf8');
    check(/^store-screenshots\/$/m.test(ign), 'screenshots: the output folder is gitignored');
    const CLAIM = /#\s*1|\bbest\b|\btop\b|\bstars?\b|\brated\b|\baward|\bmillion|\d|%|£|€|\bfree\b|\bvet[- ]approved\b|\bguarantee|\bbeste|\bgorau\b|\bkostenlos|\bam ddim\b/i;
    for (const loc of ['en', 'de', 'cy']) {
      const c = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', loc, 'store-captions.json'), 'utf8'));
      check(c.items.length === cfg.screens.length && c.items.every((i) => cfg.screens.some((s) => s.id === i.id) && i.status === 'draft' && !CLAIM.test(i.caption)), `captions (${loc}): one draft per screen, no rankings, ratings, numbers, prices or "free"`, c.items.map((i) => i.caption));
    }
  }

  await b.close(); server.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('store-polish: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
