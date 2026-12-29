/* Lifecycle messages (features/lifecycle, the lifecycle flag, off by default; docs/lifecycle.md). The database rules
   are checked in supabase/tests/lifecycle_check.sql and the emails in worker/email/test/lifecycle.test.ts; this suite
   covers the app and the admin console's Lifecycle section, with a fake clock and stand-ins for accounts, the database
   functions, the phone's notifications plugin and usage statistics. Nothing reaches a real service.
   Covers:
   1. Flag off (the shipped config): no card, screen, module, wording, style or stored key; Me as before.
   2. The plan (plan.js, pure): windows, priorities, one nudge a week, none after three ignored, the countdown's
      stages, the phone reminder times.
   3. On, without an account: the welcome card on the Road and in Me (a region with a heading, never in the way);
      dismissing it (toast, focus on the heading, kept after a reload); the stop 1 nudge three days later, its button;
      Messages in Me: steps on and off, the puppy day date (checked, kept on the phone only), the countdown card
      (days, tomorrow, today; a dismissal comes back at the next stage), the hand-off after puppy day (Learn, or the
      companion when it is on); turn all off and back on; no email or phone sections without their features; usage
      statistics get the step and the action only; nothing leaves the phone.
   4. 320 px, dark, and reduced motion (no animation).
   5. Signed in (emails flag): the consent sentence is the label, and exactly that wording goes with lifecycle_set;
      the date goes only when they tick "keep my puppy day date"; milestones go to lifecycle_note; turned off from an
      email's link (note says false) shows as off; a failed save is said and undone; signed out: "Sign in".
   6. Phone reminders through features/notify (nativePush, stand-in plugin): asked through notify's own flow, three
      reminders (a week, the day before, the day) at 09:00 in the lifecycle category, cancelled when turned off.
   7. Kitten course: nothing shows. German and Welsh wording.
   8. Admin console: the read-only Lifecycle section under Insights (flag on only), counts only.
   Run with: NODE_PATH=$(npm root -g) node tests/lifecycle.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SUPA = 'https://proj.supabase.co';
const WITH_SUPA = CONFIG.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const EN = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings-lifecycle.json'), 'utf8'));
const PLAN = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/lifecycle.json'), 'utf8'));
const BRAND = JSON.parse(fs.readFileSync(path.join(ROOT, 'brand.json'), 'utf8')).name;
const KEY = 'trialrun.lifecycle.v1';
const DAY = 864e5;
const T0 = '2026-12-01T10:00:00';
const PUP = { v: 1, view: 'road', onboard: { done: true, step: 'done', t0: new Date(T0).getTime() }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const PASSED = { mc: { passed: true, status: 'done', score: 20, total: 24 }, hz: { passed: true, status: 'done' }, rd: { passed: true, status: 'done' } };
const CERT = Object.assign({}, PUP, { name: 'Sam Example', test: PASSED, trial: { status: 'done' }, code: 'TR-ABCD-EFGH', passDate: new Date(T0).getTime() });
const KIT = { v: 1, view: 'road', species: 'cat', speciesSet: true, onboard: { done: true, step: 'done', t0: new Date(T0).getTime() }, nation: 'eng', pup: { name: 'Mog', look: 0 } };
const STUB = (who) => `(function () {
  var u = ${JSON.stringify(who ? { id: 'u-' + who, email: who + '@example.test' } : null)}, subs = [];
  var okP = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = { enabled: true, init: function () { return okP({ user: u }); }, user: function () { return u; },
    onChange: function (f) { subs.push(f); return function () {}; }, signIn: function () { return okP(); }, signOut: function () { u = null; subs.forEach(function (f) { f(null); }); return okP(); },
    accessToken: function () { return u ? okP({ token: "tok-${who}" }) : Promise.resolve({ ok: false }); },
    pushProgress: function () { return okP(); }, pullProgress: function () { return okP({ progress: null }); }, mergeOnFirstSignIn: function () { return okP({ source: "device" }); },
    listHousehold: function () { return okP({ household: null }); }, getProfile: function () { return okP({ profile: null }); }, saveProfile: function () { return okP(); },
    listMeetups: function () { return okP({ meetups: [] }); }, listEntitlements: function () { return okP({ passes: [] }); }, householdPass: function () { return okP({ covered: false }); },
    queueEmail: function () { return Promise.resolve(false); } };
})();`;
/* A stand-in for @capacitor/local-notifications: what is scheduled survives a reload, as on a phone. */
const NATIVE = (perm) => {
  const load = () => { try { return JSON.parse(localStorage.getItem('__ln')) || { perm, req: 0, pending: [] }; } catch (e) { return { perm, req: 0, pending: [] }; } };
  const keep = (s) => localStorage.setItem('__ln', JSON.stringify(s));
  window.__ln = load;
  const LocalNotifications = {
    checkPermissions: async () => ({ display: load().perm }),
    requestPermissions: async () => { const s = load(); s.req++; s.perm = 'granted'; keep(s); return { display: s.perm }; },
    schedule: async (o) => { const s = load(); const list = o.notifications.map((n) => ({ id: n.id, at: +new Date(n.schedule.at), title: n.title, body: n.body, extra: n.extra })); s.pending = s.pending.filter((p) => !list.some((n) => n.id === p.id)).concat(list); keep(s); return {}; },
    getPending: async () => ({ notifications: load().pending.map((n) => ({ id: n.id })) }),
    cancel: async (o) => { const s = load(), ids = o.notifications.map((n) => n.id); s.pending = s.pending.filter((n) => !ids.includes(n.id)); keep(s); },
    addListener: () => Promise.resolve({ remove: async () => {} })
  };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', Plugins: { LocalNotifications } };
};
/* Usage statistics: every track() call is recorded, kept across reloads in sessionStorage (the real module sends only with consent). */
const TRACK = () => {
  window.__tracked = JSON.parse(sessionStorage.getItem('tracked') || '[]');
  let T;
  const rec = (n, p) => { window.__tracked.push([n, p]); sessionStorage.setItem('tracked', JSON.stringify(window.__tracked)); };
  Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => (T ? Object.assign({}, T, { track: rec }) : T), set: (v) => { T = v; } });
};

(async () => {
  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 700) : '')); else console.log('ok', m); };

  const mk = async ({ flags = { lifecycle: true }, save = PUP, config = CONFIG, cloud = null, rpc = null, time = T0, native = null, width = 390, dark = false, reduce = false, locale = 'en-GB', lc = null } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, timezoneId: 'Europe/London', locale, serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light', reducedMotion: reduce ? 'reduce' : 'no-preference', acceptDownloads: true });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    if (lc) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('lcseeded')) { sessionStorage.setItem('lcseeded', '1'); localStorage.setItem(k, JSON.stringify(s)); } }, [KEY, lc]);
    if (native) await ctx.addInitScript(NATIVE, native);
    await ctx.addInitScript(TRACK);
    const extra = `\nwindow.TR_CONFIG.flags = Object.assign(window.TR_CONFIG.flags || {}, { sim2: false }, ${JSON.stringify(flags)});`;
    const outside = [], calls = [];
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost[:/])/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'application/json', body: '{}' }); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config + extra }));
    if (cloud !== null) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB(cloud) }));
    if (rpc) await ctx.route(SUPA + '/rest/v1/rpc/*', (r) => {
      const name = r.request().url().split('/rpc/')[1], args = JSON.parse(r.request().postData() || '{}');
      calls.push({ name, args, auth: r.request().headers().authorization });
      const out = rpc(name, args, r.request().headers().authorization);
      r.fulfill({ status: out.status || 200, contentType: 'application/json', body: JSON.stringify(out.body === undefined ? null : out.body) });
    });
    const asked = [];
    ctx.on('request', (r) => asked.push(r.url()));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    await p.clock.install({ time: new Date(time) });
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    Object.assign(p, { asked, outside, calls });
    return p;
  };
  const settle = (p, ms = 200) => p.waitForTimeout(ms);
  const store = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), KEY);
  const show = async (p, view) => { await p.evaluate((v) => { TR.S.view = v; TR.render(); }, view); await settle(p); };
  const at = async (p, when, view = 'road') => { await p.clock.setSystemTime(new Date(when)); await p.reload(); await show(p, view); };
  const text = (p, sel) => p.locator(sel).innerText().catch(() => '');
  const ymd = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const plus = (iso, days) => new Date(new Date(iso).getTime() + days * DAY).toISOString().replace('Z', '').replace(/\.\d+$/, '');
  const step = (id) => PLAN.items.find((x) => x.id === id);
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (k === 'brand' ? BRAND : k in v ? v[k] : m));
  const cap = (s) => s[0].toUpperCase() + s.slice(1);

  /* ---------- 1. Flag off: nothing changes ---------- */
  {
    const p = await mk({ flags: {} });
    await p.goto(URL);
    await settle(p, 400);
    check(await p.evaluate(() => TR.flag('lifecycle') === false), 'the flag is off by default');
    check(await p.locator('#lc-card').count() === 0, 'no message card on the Road');
    await show(p, 'me'); check(await p.locator('#lc-card, #lc-me').count() === 0, 'nor in Me');
    await p.evaluate(() => { location.hash = 'lifecycle'; }); await settle(p, 300);
    check(await p.evaluate(() => TR.S.view !== 'lifecycle' && !('lifecycle' in TR.VIEWS)), 'there is no Messages screen');
    check(!p.asked.some((u) => /lifecycle/.test(u)), 'no lifecycle module, plan or wording is fetched', p.asked.filter((u) => /lifecycle/.test(u)));
    check(await p.evaluate(() => !document.getElementById('lc-style')), 'no style is added');
    check(await store(p) === null, 'nothing is stored');
    check(await p.evaluate(() => window.__tracked.length === 0 || !window.__tracked.some(([n, pr]) => n === 'lifecycle_message' && !/^ob2_/.test((pr || {}).step))), 'no usage event');
    await p.context().close();
  }

  /* ---------- 2. The plan, on its own ---------- */
  {
    const p = await mk();
    await p.goto(URL);
    await settle(p, 300);
    const r = await p.evaluate(async (plan) => {
      const P = await import('./js/app/features/lifecycle/plan.js');
      const D = 864e5, t0 = new Date(2026, 0, 5, 10).getTime();
      const F = (o) => Object.assign({ start: t0, at: {}, arrival: '', first_stop: false, test_ready: false, test_passed: false, certificate: false, arrival_set: false, arrived: false, companion: false }, o || {});
      const ST = (o) => Object.assign({ off: false, steps: {}, dismissed: {}, nudges: [] }, o || {});
      const pick = (f, st, days) => { const s = P.lcPick(plan, F(f), ST(st), t0 + days * D); return s ? s.id : null; };
      const out = {};
      out.day0 = pick({}, {}, 0); out.day2 = pick({}, {}, 2); out.day3 = pick({}, {}, 3); out.day40 = pick({}, {}, 40);
      out.done = pick({ first_stop: true }, {}, 3);
      out.off = pick({}, { off: true }, 0); out.stepOff = pick({}, { steps: { welcome: false } }, 0);
      out.gap = pick({}, { nudges: [{ id: 'test_ready', at: t0 + 1 * D }] }, 3);
      out.afterGap = pick({}, { nudges: [{ id: 'test_ready', at: t0 - 6 * D, done: true }] }, 3);
      out.ignored = pick({}, { nudges: [1, 2, 3].map((i) => ({ id: 'first_stop', at: t0 - i * 8 * D })) }, 3);
      out.acted = pick({}, { nudges: [{ id: 'first_stop', at: t0 - 30 * D, acted: true }, { id: 'first_stop', at: t0 - 20 * D }, { id: 'first_stop', at: t0 - 10 * D }] }, 3);
      const arr = (n) => P.lcYmd(t0 + n * D);
      out.countdown = pick({ certificate: true, arrival: arr(30), arrival_set: true }, {}, 0);
      out.certificate = pick({ certificate: true, first_stop: true, at: { certificate: t0 } }, {}, 1);
      out.handoff = pick({ certificate: true, first_stop: true, arrival: arr(-1), arrival_set: true, arrived: true }, {}, 0);
      out.handoffDone = pick({ certificate: true, first_stop: true, arrival: arr(-1), arrival_set: true, arrived: true, companion: true }, {}, 0);
      const cdStep = plan.items.find((x) => x.id === 'countdown');
      const key30 = P.lcDismissKey(cdStep, F({ arrival: arr(30) }), t0);
      out.dismissFar = pick({ certificate: true, first_stop: true, arrival: arr(30), arrival_set: true }, { dismissed: { countdown: key30 } }, 10);
      out.dismissWeek = pick({ certificate: true, first_stop: true, arrival: arr(30), arrival_set: true }, { dismissed: { countdown: key30 } }, 24);
      out.times = P.lcDeviceTimes(plan, F({ arrival: arr(10) }), ST(), t0).map((x) => [x.days, new Date(x.at).getHours(), P.lcYmd(x.at)]);
      out.timesLate = P.lcDeviceTimes(plan, F({ arrival: arr(1) }), ST(), t0 + 10 * 36e5).map((x) => x.days);
      out.arr = [arr(3), arr(9), arr(10)];
      return out;
    }, PLAN);
    check(r.day0 === 'welcome' && r.day2 === 'welcome', 'the welcome card from the start', r);
    check(r.day3 === 'first_stop', 'the stop 1 nudge three days later (it comes first)', r);
    check(r.day40 === null, 'and nothing once their windows are over', r);
    check(r.done === null, 'nothing about stop 1 once it is done', r);
    check(r.off === null && r.stepOff === null, 'nothing when all are off, or that step is off', r);
    check(r.gap === 'welcome' && r.afterGap === 'first_stop', 'one nudge a week: another nudge two days ago holds it back, one six days before the start does not', r);
    check(r.ignored === 'welcome', 'three nudges ignored: no more nudges', r);
    check(r.acted === 'first_stop', 'a used nudge breaks the run of ignored ones', r);
    check(r.countdown === 'countdown' && r.certificate === 'certificate', 'the countdown once a date is set; "you passed" before', r);
    check(r.handoff === 'arrived' && r.handoffDone === null, 'after puppy day the hand-off, until the companion is started', r);
    check(r.dismissFar === null && r.dismissWeek === 'countdown', 'a countdown dismissed a month out comes back a week before', r);
    check(JSON.stringify(r.times) === JSON.stringify([[7, 9, r.arr[0]], [1, 9, r.arr[1]], [0, 9, r.arr[2]]]), 'phone reminders a week before, the day before and on the day, at 09:00', r.times);
    check(JSON.stringify(r.timesLate) === '[0]', 'only those still to come (at 20:00 the day before, just the one on the day)', r.timesLate);
    await p.context().close();
  }

  /* ---------- 3. On, without an account ---------- */
  {
    const p = await mk();
    await p.goto(URL);
    await settle(p, 400);
    const welcome = fill(step('welcome').title, {});
    check(await p.locator('#lc-card').count() === 1 && (await text(p, '#lc-card h2')) === welcome, 'the welcome card is on the Road', await text(p, '#lc-card'));
    check(await p.evaluate(() => { const c = document.getElementById('lc-card'); return c.previousElementSibling && c.previousElementSibling.classList.contains('road-head') && c.tagName === 'SECTION' && c.getAttribute('aria-labelledby') === 'lc-card-h'; }),
      'under the Road heading, as a section named by its heading (never a dialog)');
    check(await p.evaluate(() => document.activeElement === document.body || !document.activeElement.closest('#lc-card')), 'it takes no focus');
    check((await p.getAttribute('#lc-card [data-act="lcdismiss"]', 'aria-label')) === fill(EN['lifecycle.dismiss_label'], { title: welcome }), 'the dismiss button says what it dismisses');
    await show(p, 'me'); await ME.openMeFor(p, '#lc-me');
    check(await p.locator('#lc-card').count() === 1 && await p.locator('#lc-me').count() === 1, 'in Me too, with the Messages card');
    check((await text(p, '#lc-me')).includes(EN['lifecycle.me_on']), 'which says cards are on');
    await show(p, 'road');
    await p.click('#lc-card [data-act="lcdismiss"]'); await settle(p);
    check(await p.locator('#lc-card').count() === 0, 'dismissed: the card goes');
    check((await text(p, '#toast')).includes(EN['lifecycle.dismissed']), 'a message says where to choose messages');
    check(await p.evaluate(() => document.activeElement && /^H[12]$/.test(document.activeElement.tagName) && !!document.activeElement.closest('#view')), 'focus goes to the screen heading');
    check((await store(p)).dismissed.welcome === '1', 'and it is kept');
    await p.reload(); await settle(p);
    check(await p.locator('#lc-card').count() === 0, 'it does not come back after a reload');
    /* (the first session's own steps, ob2_*, share the event: onboarding2, on as shipped; docs/onboarding2.md) */
    const tr = await p.evaluate(() => window.__tracked.filter(([n, pr]) => n === 'lifecycle_message' && !/^ob2_/.test((pr || {}).step)));
    check(JSON.stringify(tr) === JSON.stringify([['lifecycle_message', { step: 'welcome', action: 'shown' }], ['lifecycle_message', { step: 'welcome', action: 'dismissed' }]]), 'usage statistics: the step and what happened, once each, nothing else', tr);

    await at(p, plus(T0, 3));
    const nudge = fill(step('first_stop').title, {});
    check((await text(p, '#lc-card h2')) === nudge, 'three days on: the stop 1 nudge', await text(p, '#lc-card'));
    const n1 = (await store(p)).nudges;
    check(n1.length === 1 && n1[0].id === 'first_stop', 'its first showing is noted (one nudge a week)', n1);
    await p.click('#lc-card [data-act="lcgo"]'); await settle(p);
    check(await p.evaluate(() => TR.S.view === 'stop' && TR.S.stop === 1), 'its button opens stop 1');
    check((await store(p)).nudges[0].acted === true, 'and it counts as used');
    await show(p, 'road');
    check(await p.locator('#lc-card').count() === 0, 'used: it waits a week before it comes back');
    await at(p, plus(T0, 11));
    check((await text(p, '#lc-card h2')) === nudge, 'a week later, still not done: back once');

    /* Messages in Me */
    await show(p, 'me'); await ME.openMeFor(p, '#lc-me');
    await p.click('#lc-me [data-go="lifecycle"]'); await settle(p);
    check(await p.evaluate(() => TR.S.view === 'lifecycle') && (await text(p, '#view h1')) === fill(EN['lifecycle.title'], {}), 'Me, Messages opens the settings');
    check(await p.locator('#lc-email-card').count() === 0 && await p.locator('#lc-device-card').count() === 0, 'no email or phone sections without their features');
    check(await p.locator('[data-lcstep]').count() === 6 && await p.locator('fieldset legend').filter({ hasText: EN['lifecycle.cards_h'] }).count() === 1, 'every step can be switched off, in a group with a legend');
    await p.uncheck('[data-lcstep="first_stop"]'); await settle(p);
    check((await store(p)).steps.first_stop === false, 'the stop 1 nudge is turned off');
    await show(p, 'road');
    check(await p.locator('#lc-card').count() === 0, 'and no longer shows');

    /* The puppy day date */
    await show(p, 'lifecycle');
    await p.fill('#lc-date', ymd(new Date(plus(T0, 5)).getTime()));
    await p.click('[data-act="lcdatesave"]'); await settle(p);
    check((await text(p, '#lc-date-msg')) === EN['lifecycle.date_bad'] && (await p.getAttribute('#lc-date', 'aria-invalid')) === 'true', 'a date in the past is refused, and said');
    const today = new Date(plus(T0, 11)).getTime();
    await p.fill('#lc-date', ymd(today + 10 * DAY));
    await p.click('[data-act="lcdatesave"]'); await settle(p);
    check((await text(p, '#lc-date-msg')) === EN['lifecycle.date_saved'] && (await store(p)).arrival === ymd(today + 10 * DAY), 'a date ten days ahead is saved on the phone');
    check(p.outside.length === 0, 'and nothing leaves the phone', p.outside);
    await show(p, 'road');
    const cd = step('countdown');
    check((await text(p, '#lc-card h2')) === fill(cd.title.other, { count: 10, puppy: EN['lifecycle.your_puppy'] }), 'the countdown card: 10 days to go', await text(p, '#lc-card h2'));
    await p.click('#lc-card [data-act="lcdismiss"]'); await settle(p);
    await at(p, plus(T0, 13));
    check(await p.locator('#lc-card').count() === 0, 'dismissed, it stays away while puppy day is more than a week off');
    await at(p, plus(T0, 15));
    check((await text(p, '#lc-card h2')) === fill(cd.title.other, { count: 6, puppy: EN['lifecycle.your_puppy'] }), 'and comes back in the last week', await text(p, '#lc-card h2'));
    await at(p, plus(T0, 20));
    check((await text(p, '#lc-card h2')) === cap(fill(cd.titleTomorrow, { puppy: EN['lifecycle.your_puppy'] })), '"tomorrow"', await text(p, '#lc-card h2'));
    await at(p, plus(T0, 21));
    check((await text(p, '#lc-card h2')) === cap(fill(cd.titleToday, { puppy: EN['lifecycle.your_puppy'] })), '"today"', await text(p, '#lc-card h2'));
    await p.click('#lc-card [data-act="lcgo"]'); await settle(p);
    check(await p.evaluate(() => TR.S.view === 'pass'), 'its button opens the record with the handover checklist');
    await at(p, plus(T0, 22));
    const ho = step('arrived');
    check((await text(p, '#lc-card h2')) === cap(fill(ho.title, { puppy: EN['lifecycle.your_puppy'] })) && (await text(p, '#lc-card')).includes(ho.action), 'the day after: the hand-off, to Learn', await text(p, '#lc-card'));
    await p.click('#lc-card [data-act="lcgo"]'); await settle(p);
    check(await p.evaluate(() => TR.S.view === 'learn'), 'which opens Learn');

    /* All off, and back on */
    await show(p, 'lifecycle');
    await p.click('#lc-alloff'); await settle(p);
    check((await store(p)).off === true && (await text(p, '#toast')).includes(EN['lifecycle.all_off_done']), 'turn all messages off');
    await show(p, 'road');
    check(await p.locator('#lc-card').count() === 0, 'no cards');
    await show(p, 'me'); await ME.openMeFor(p, '#lc-me');
    check((await text(p, '#lc-me')).includes(EN['lifecycle.me_all_off']), 'Me says they are off');
    await show(p, 'lifecycle');
    await p.click('[data-act="lcallon"]'); await settle(p);
    check((await store(p)).off === false, 'and back on');
    await p.click('[data-act="lcdateclear"]'); await settle(p);
    check((await store(p)).arrival === '' && (await text(p, '#lc-date-msg')) === EN['lifecycle.date_removed'], 'the date can be removed');
    check(p.outside.length === 0 && !p.calls.length, 'nothing ever left the phone', p.outside);
    await p.context().close();
  }

  /* The hand-off to the companion, when it is on */
  {
    const p = await mk({ flags: { lifecycle: true, companion: true }, save: CERT, time: '2026-12-20T10:00:00', lc: { v: 1, arrival: '2026-12-18', start: new Date(T0).getTime() } });
    await p.goto(URL); await settle(p, 400);
    check((await text(p, '#lc-card')).includes(step('arrived').actionCompanion), 'with the companion on, the hand-off offers it', await text(p, '#lc-card'));
    await p.click('#lc-card [data-act="lcgo"]'); await settle(p);
    check(await p.evaluate(() => TR.S.view === 'companion-setup'), 'and opens its set-up');
    await p.evaluate(() => localStorage.setItem('trialrun.companion.v1', JSON.stringify({ v: 1, pet: { id: 'x', species: 'dog', name: 'Pip', arrived: '2026-12-18' }, entries: [] })));
    await show(p, 'road');
    check(await p.locator('#lc-card').count() === 0, 'once the companion is started, the hand-off stops');
    await p.context().close();
  }

  /* ---------- 4. 320 px, dark, reduced motion ---------- */
  {
    const p = await mk({ width: 320, dark: true });
    await p.goto(URL); await settle(p, 400);
    check(await p.evaluate(() => { const c = document.getElementById('lc-card'); return !!c && c.scrollWidth <= c.clientWidth + 1 && document.documentElement.scrollWidth <= 321; }), '320 px wide, dark: the card fits, no sideways scrolling');
    check(await p.evaluate(() => getComputedStyle(document.getElementById('lc-card')).animationName === 'lc-in'), 'it eases in when motion is fine');
    await show(p, 'lifecycle');
    check(await p.evaluate(() => document.documentElement.scrollWidth <= 321), 'the Messages screen fits too');
    await p.context().close();
    const q = await mk({ reduce: true });
    await q.goto(URL); await settle(q, 400);
    check(await q.evaluate(() => { const c = document.getElementById('lc-card'); return !!c && getComputedStyle(c).animationName === 'none' && !c.classList.contains('lc-new'); }), 'with reduced motion: no animation');
    await q.context().close();
  }

  /* ---------- 5. Signed in: opt-in emails ---------- */
  {
    let mine = null, noteAnswer = true, failSet = false;
    const rpc = (name, args) => {
      if (name === 'lifecycle_mine') return { body: mine };
      if (name === 'lifecycle_set') { if (failSet) return { status: 500, body: { message: 'down' } }; mine = args.p_emails ? { emails: true, steps_off: args.p_steps_off, arrival_date: args.p_arrival } : null; return { body: mine }; }
      if (name === 'lifecycle_note') return { body: noteAnswer };
      return { body: null };
    };
    const p = await mk({ flags: { lifecycle: true, emails: true }, save: CERT, config: WITH_SUPA, cloud: 'person1', rpc });
    await p.goto(URL + '#lifecycle'); await settle(p, 2000);
    check(await p.evaluate(() => TR.S.view === 'lifecycle'), 'a link to #lifecycle opens Messages');
    check(p.calls.some((c) => c.name === 'lifecycle_mine' && c.auth === 'Bearer tok-person1'), 'signed in: it asks what the account holds, with the person\'s session');
    check((await text(p, '#lc-email-wording')) === EN['lifecycle.email_wording'] && await p.locator('#lc-email').isChecked() === false, 'emails: off until they tick the consent sentence, which is the label');
    check(await p.locator('#lc-sync').isDisabled(), 'keeping the date with the account needs emails on and a date');
    await p.check('#lc-email'); await settle(p, 400);
    const set = p.calls.filter((c) => c.name === 'lifecycle_set').pop();
    check(set && set.args.p_emails === true && set.args.p_wording === EN['lifecycle.email_wording'] && set.args.p_version === 'lc-1' && set.args.p_locale === 'en' && set.args.p_arrival === null && JSON.stringify(set.args.p_steps_off) === '[]',
      'on: exactly the wording shown, its version, and no date', set && set.args);
    check((await text(p, '#lc-email-msg')) === EN['lifecycle.email_saved'] && (await store(p)).email.on === true, 'saved, and said');
    await settle(p, 1500);
    const note = p.calls.filter((c) => c.name === 'lifecycle_note').pop();
    check(note && note.args.p_milestones.includes('certificate') && note.args.p_milestones.every((m) => ['first_stop', 'test_ready', 'certificate', 'arrived', 'companion'].includes(m)), 'the milestones the plan stops on are reported (codes only)', note && note.args);
    await p.fill('#lc-date', '2026-12-20'); await p.click('[data-act="lcdatesave"]'); await settle(p, 400);
    check(!p.calls.filter((c) => c.name === 'lifecycle_set').some((c) => c.args.p_arrival), 'the date stays on the phone until they choose to keep it with the account');
    await p.check('#lc-sync'); await settle(p, 400);
    check(p.calls.filter((c) => c.name === 'lifecycle_set').pop().args.p_arrival === '2026-12-20', 'ticked: the date goes with their settings');
    await p.uncheck('[data-lcstep="countdown"]'); await settle(p, 400);
    check(JSON.stringify(p.calls.filter((c) => c.name === 'lifecycle_set').pop().args.p_steps_off) === '["countdown"]', 'a step turned off goes too');
    failSet = true;
    await p.uncheck('#lc-sync'); await settle(p, 400);
    check((await text(p, '#lc-email-msg')) === EN['lifecycle.email_failed'] && await p.locator('#lc-sync').isChecked() && (await store(p)).email.sync === true, 'a failed save is said, and undone');
    failSet = false;
    /* Turned off from an email's link: the server says so the next time the app reports. */
    noteAnswer = false;
    await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('trialrun.lifecycle.v1')); s.noted = []; localStorage.setItem('trialrun.lifecycle.v1', JSON.stringify(s)); });
    mine = { emails: true, steps_off: ['countdown'], arrival_date: '2026-12-20' };
    await p.reload(); await settle(p, 2000);
    mine = null;
    await show(p, 'lifecycle'); await settle(p, 1500);
    check(await p.locator('#lc-email').isChecked() === false && (await store(p)).email.on === false, 'turned off by the link in an email: shown off here too', await store(p));
    check((await text(p, '#lc-email-msg')) === EN['lifecycle.email_turned_off'], 'and said');
    noteAnswer = true;
    await p.check('#lc-email'); await settle(p, 400);
    await p.uncheck('#lc-email'); await settle(p, 400);
    check(p.calls.filter((c) => c.name === 'lifecycle_set').pop().args.p_emails === false && (await store(p)).email.on === false, 'unticked: off on the server too');
    check(p.outside.every((u) => u.startsWith(SUPA + '/rest/v1/rpc/lifecycle_')), 'only the lifecycle functions were called', p.outside.filter((u) => !u.startsWith(SUPA + '/rest/v1/rpc/lifecycle_')));
    await p.context().close();

    const q = await mk({ flags: { lifecycle: true, emails: true }, save: CERT, config: WITH_SUPA, cloud: '', rpc });
    await q.goto(URL + '#lifecycle'); await settle(q, 400);
    check((await text(q, '#lc-email-card')).includes(EN['lifecycle.email_signin']) && await q.locator('#lc-email').count() === 0, 'signed out: "Sign in" instead of the box');
    await q.context().close();
  }

  /* ---------- 6. Phone reminders through notify ---------- */
  {
    const p = await mk({ flags: { lifecycle: true, nativePush: true }, native: 'granted', time: '2026-12-10T12:00:00', lc: { v: 1, arrival: '2026-12-20', start: new Date(T0).getTime() } });
    await p.goto(URL + '#lifecycle'); await settle(p, 400);
    check(await p.locator('#lc-device-card').count() === 1 && await p.locator('#lc-device').isDisabled() === false, 'with notifications on, the phone section shows');
    await p.check('#lc-device'); await settle(p, 600);
    const ln = await p.evaluate(() => window.__ln().pending.filter((n) => n.id >= 46000 && n.id < 46010));
    check(ln.length === 3 && ln.every((n) => n.extra.cat === 'lifecycle' && n.extra.route === 'pass' && new Date(n.at).getHours() === 9), 'three reminders in the lifecycle category, at 09:00, opening the record', ln);
    check(ln.map((n) => n.title).join(' | ') === [fill(EN['lifecycle.device.title'].other, { count: 7, puppy: EN['lifecycle.your_puppy'] }), cap(fill(EN['lifecycle.device.title_tomorrow'], { puppy: EN['lifecycle.your_puppy'] })), cap(fill(EN['lifecycle.device.title_today'], { puppy: EN['lifecycle.your_puppy'] }))].join(' | '), 'worded for a week, the day before and the day', ln.map((n) => n.title));
    await show(p, 'me'); await ME.openMeFor(p, '#nt-me');
    check((await text(p, '#nt-me')).includes('Countdown to puppy day'), 'the Notifications card in Me lists the category');
    await show(p, 'lifecycle');
    await p.uncheck('#lc-device'); await settle(p, 600);
    check(await p.evaluate(() => window.__ln().pending.filter((n) => n.id >= 46000 && n.id < 46010).length === 0), 'turned off: cancelled');
    await p.context().close();
    const q = await mk({ flags: { lifecycle: true, nativePush: true }, native: 'prompt', time: '2026-12-10T12:00:00', lc: { v: 1, arrival: '2026-12-20', start: new Date(T0).getTime() }, save: Object.assign({}, PUP, { }) });
    await q.goto(URL + '#lifecycle'); await settle(q, 400);
    await q.click('#lc-device'); await settle(q, 400);
    check(await q.evaluate(() => TR.S.view === 'notify'), 'without permission yet: notify\'s own explain-first screen, not a prompt of its own');
    await q.click('[data-act="ntallow"]'); await settle(q, 600);
    check(await q.evaluate(() => TR.S.view === 'lifecycle') && await q.evaluate(() => window.__ln().pending.filter((n) => n.id >= 46000 && n.id < 46010).length === 3), 'allowed: back to Messages, reminders set');
    await q.context().close();
  }

  /* ---------- 7. Kitten course; German and Welsh ---------- */
  {
    const p = await mk({ flags: { lifecycle: true, cats: true }, save: KIT });
    await p.goto(URL); await settle(p, 400);
    check(await p.locator('#lc-card').count() === 0, 'the kitten course shows no puppy messages');
    await p.context().close();
    for (const [loc, intl, word] of [['de', 'de-DE', 'Willkommen bei'], ['cy', 'cy-GB', 'Croeso i']]) {
      const q = await mk({ flags: { lifecycle: true, locales: ['en', loc] }, save: Object.assign({}, PUP, { locale: loc }), locale: intl });
      await q.goto(URL); await settle(q, 400);
      check((await text(q, '#lc-card h2')).startsWith(word + ' ' + BRAND), `${loc}: the welcome card in ${loc === 'de' ? 'German' : 'Welsh'}`, await text(q, '#lc-card'));
      await show(q, 'lifecycle');
      const missing = await q.evaluate(() => [...document.querySelectorAll('#view *')].some((n) => /lifecycle\./.test(n.textContent)));
      check(!missing, `${loc}: the Messages screen has no missing wording`);
      await q.context().close();
    }
  }

  /* ---------- 8. Admin console ---------- */
  const STATS = { generated_at: '2026-12-12T10:00:00Z', people: { emails_on: 12, arrival_synced: 5, steps_off: { welcome: 0, first_stop: 2, test_ready: 1, certificate: 0, countdown: 1, arrived: 0 } },
    emails: [{ template: 'lifecycle_first_stop', step: 'first_stop', type: 'service', kind: 'nudge', pending: 1, sent: 9, skipped: 2, failed: 0, expired: 0, cancelled: 3, reasons: { lifecycle_done: 3, lifecycle_gap: 2 } }],
    opt_outs: { in_app: 4, email_link: 2, all_emails: 1 } };
  const ADMIN = { calls: [] };
  const adminRpc = (name, args, auth) => {
    ADMIN.calls.push(name);
    const role = /tok-admin/.test(auth || '') ? 'admin' : null;
    if (!role) return { status: 401, body: { message: 'permission denied' } };
    if (name === 'my_admin_role') return { body: role };
    if (name === 'admin_dashboard') return { body: { signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: {} } };
    if (name === 'admin_insights') return { body: { from: args.p_from, to: args.p_to, installs: 0, events: 0, funnel: [], tests: [], segments: {}, daily: [], records: {} } };
    if (name === 'admin_lifecycle_stats') return { body: STATS };
    return { body: [] };
  };
  {
    const p = await mk({ flags: { lifecycle: true }, config: WITH_SUPA, cloud: 'admin', rpc: adminRpc, save: null });
    await p.goto(URL + 'admin/#insights');
    await p.waitForSelector('#lifecycle #lc-admin-emails', { timeout: 10000 }).catch(() => {});
    check(await p.locator('#lifecycle').count() === 1 && ADMIN.calls.includes('admin_lifecycle_stats'), 'the Insights tab has a Lifecycle section for admins');
    const t = await text(p, '#lifecycle');
    check(/Emails on\s+12/.test(t) && /Stop these emails" link\s+2/.test(t) && t.includes('lifecycle_done: 3'), 'counts per step, the reasons, and the opt-outs', t);
    check(await p.locator('#lifecycle button, #lifecycle input, #lifecycle form').count() === 0, 'read-only: nothing to press');
    await p.context().close();
  }
  {
    ADMIN.calls.length = 0;
    const p = await mk({ flags: {}, config: WITH_SUPA, cloud: 'admin', rpc: adminRpc, save: null });
    await p.goto(URL + 'admin/#insights');
    await settle(p, 1500);
    check(await p.locator('#lifecycle').count() === 0 && !ADMIN.calls.includes('admin_lifecycle_stats'), 'with the flag off, no Lifecycle section and nothing asked');
    await p.context().close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('lifecycle: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
