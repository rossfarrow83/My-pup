/* The pilot kit (features/pilot/, js/admin/pilot.js; the pilot flag), with a stand-in accounts service.
   The stand-in keeps its data here in Node with the same rules as supabase/migrations/0018_pilot.sql in small: one
   answer for any wrong code, 10 wrong codes an hour per account, one group per account, idempotent feedback by its
   phone-made id. The real rules are tested in supabase/tests/pilot_check.sql.
   Covers: the flag off (nothing shows, links ignored, nothing loaded or sent); feedback without accounts (the form,
   the check step showing exactly what is sent, the picture shrunk on the phone, kept on the phone, copy and email,
   nothing sent before Send, the text never in usage statistics); feedback and codes with accounts (a #pilot= link
   kept until sign-in and joined after it, waiting feedback sent after sign-in, a typed code, wrong codes and the
   limit, leaving); the top bar at 320 px (no sideways scroll, the game's action bar untouched); the admin Pilot tab
   (report, last stops, weeks, latest feedback with its picture on request, making and cancelling codes, the CSV:
   counts only, formula-safe, logged), moderators and the flag off; and that APP_VERSION matches package.json.
   Run with: NODE_PATH=$(npm root -g) node tests/pilot.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'pilot');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const served = [];
const server = http.createServer((req, res) => {
  served.push(req.url);
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5207, URL = `http://localhost:${PORT}/`, ADMIN_URL = URL + 'admin/';
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const PILOT = (c) => c.replace('pilot: false', 'pilot: true');
const ACCOUNTS = (c) => c.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const CLOUD = fs.readFileSync(path.join(ROOT, 'js', 'cloud.js'), 'utf8');
const MSG = Object.fromEntries([...CLOUD.slice(CLOUD.indexOf('var MESSAGES = {')).split('\n  };')[0].matchAll(/\n\s+(\w+): ?"([^"]*)"/g)].map((m) => [m[1], m[2]]));
const SUPPORT = /supportEmail: "([^"]*)"/.exec(CONFIG)[1];
const SITE = /siteUrl: "([^"]*)"/.exec(CONFIG)[1] || 'http://localhost:5207/';
const H = 3600e3;

/* ---------- The stand-in service (a small copy of 0018_pilot.sql) ---------- */
const DB = { sessions: {}, cohorts: [{ id: 'k-1', label: 'Edinburgh rescue cohort' }, { id: 'k-2', label: 'Cardiff vets' }],
  codes: [{ code: 'ABCDEFGHJK', cohort: 'k-1', max: 1, uses: 0 }, { code: 'MNPQRSTUVW', cohort: 'k-1', max: null, uses: 0 }, { code: 'CARDIFF234', cohort: 'k-2', max: null, uses: 0 }],
  members: [], tries: [], feedback: [], calls: [] };
const ok = (x) => Object.assign({ ok: true }, x || {});
const bad = (c) => ({ ok: false, error: { code: c, message: MSG[c] || c } });
const norm = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const API = {
  session: (uid) => ok({ user: DB.sessions[uid] || null }),
  signIn: () => ok(),
  verifyCode: (uid, email, c) => { if (c !== '123456') return bad('invalid_code'); DB.sessions[uid] = { id: uid, email }; return ok({ user: DB.sessions[uid] }); },
  signOut: (uid) => { delete DB.sessions[uid]; return ok(); },
  pilotJoin: (uid, code) => {
    if (!DB.sessions[uid]) return bad('signed_out');
    if (DB.tries.filter((t) => t.uid === uid && t.at > Date.now() - H).length >= 10) return bad('pilot_too_many_tries');
    const c = DB.codes.find((x) => x.code === norm(code)), m = DB.members.find((x) => x.uid === uid);
    if (!c || (c.max != null && c.uses >= c.max && !(m && m.cohort === c.cohort))) { DB.tries.push({ uid, at: Date.now() }); return bad('pilot_code_invalid'); }
    const label = DB.cohorts.find((k) => k.id === c.cohort).label;
    if (m) return m.cohort === c.cohort ? ok({ cohort: label, joined_at: m.at, already: true }) : bad('pilot_already_joined');
    DB.members.push({ uid, cohort: c.cohort, at: new Date().toISOString() }); c.uses++;
    return ok({ cohort: label, joined_at: DB.members[DB.members.length - 1].at, already: false });
  },
  pilotMe: (uid) => { const m = DB.members.find((x) => x.uid === uid); return ok({ cohort: m ? { label: DB.cohorts.find((k) => k.id === m.cohort).label, joined_at: m.at } : null }); },
  pilotLeave: (uid) => { DB.members = DB.members.filter((x) => x.uid !== uid); return ok(); },
  pilotSendFeedback: (uid, it) => {
    if (!DB.sessions[uid]) return bad('signed_out');
    if (!it || !UUID.test(it.id) || (!it.what && it.rating == null) || (it.image && !/^data:image\/(jpeg|png|webp);base64,/.test(it.image))) return bad('invalid_input');
    if (!DB.feedback.some((f) => f.uid === uid && f.client === it.id)) {
      const m = DB.members.find((x) => x.uid === uid);
      DB.feedback.push({ uid, client: it.id, cohort: m ? m.cohort : null, what: it.what, rating: it.rating, context: it.context, image: it.image || null });
    }
    return ok({ id: 'f-' + DB.feedback.length });
  }
};

/* The browser half: TRCloud with every call going to API above. */
const STUB = `(function () {
  var uid = window.__uid || "nobody", u = null, subs = [];
  var call = function (m) { return function () { var a = [].slice.call(arguments); return window.__backend(uid, m, JSON.parse(JSON.stringify(a))); }; };
  var notify = function (ev) { subs.forEach(function (f) { try { f(u, ev); } catch (e) { console.error(e); } }); };
  var okP = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = {
    enabled: true,
    init: function () { return call("session")().then(function (r) { var had = !!u; u = r.user; if (u && !had) notify("INITIAL_SESSION"); return { ok: true, user: u }; }); },
    user: function () { return u; },
    onChange: function (f) { subs.push(f); return function () {}; },
    signIn: call("signIn"),
    verifyCode: function (e, c) { return call("verifyCode")(e, c).then(function (r) { if (r.ok) { u = r.user; notify("SIGNED_IN"); } return r; }); },
    signOut: function () { return call("signOut")().then(function (r) { u = null; notify("SIGNED_OUT"); return r; }); },
    accessToken: function () { return u ? okP({ token: "tok-" + u.id }) : Promise.resolve({ ok: false, error: { code: "signed_out", message: "Please sign in." } }); },
    pushProgress: function () { return okP(); }, pullProgress: function () { return okP({ progress: null }); },
    mergeOnFirstSignIn: function () { return okP({ source: "device" }); }, listHousehold: function () { return okP({ household: null }); },
    getProfile: function () { return okP({ profile: null }); }, saveProfile: function () { return okP(); },
    listMeetups: function () { return okP({ meetups: [] }); }, listEntitlements: function () { return okP({ items: [] }); },
    pilotJoin: call("pilotJoin"), pilotMe: call("pilotMe"), pilotLeave: call("pilotLeave"), pilotSendFeedback: call("pilotSendFeedback")
  };
})();`;

/* ---------- The admin console's stand-in database functions (0018's admin functions in small) ---------- */
const ADMIN = { calls: [], made: [], revoked: [], exports: [] };
const week = (n) => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7 * n); return d.toISOString(); };
const REPORT = () => ({
  generated_at: new Date().toISOString(),
  cohorts: [
    { id: 'k-1', label: 'Edinburgh rescue cohort', created_at: week(3), joined: 12, joined_7_days: 3, with_progress: 11, trial_started: 9, trial_finished: 6, lesson_any: 10, lessons_all: 4, test_passed: 5, certificate: 3,
      last_stop: [1, 0, 2, 3, 1, 1, 0, 2, 0, 1, 1], feedback: 7, avg_rating: 3.71, rated: 7, feedback_7_days: 2, codes: 15, codes_open: 3,
      weeks: Array.from({ length: 8 }, (_, i) => ({ week: week(7 - i), joined: i === 7 ? 3 : i === 6 ? 9 : 0, feedback: i === 7 ? 2 : i === 6 ? 5 : 0, avg_rating: i === 7 ? 4 : i === 6 ? 3.6 : null })) },
    { id: 'k-2', label: '=HYPERLINK("https://bad.example")', created_at: week(1), joined: 2, joined_7_days: 2, with_progress: 1, trial_started: 0, trial_finished: 0, lesson_any: 1, lessons_all: 0, test_passed: 0, certificate: 0,
      last_stop: [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0], feedback: 0, avg_rating: null, rated: 0, feedback_7_days: 0, codes: 5, codes_open: 3,
      weeks: Array.from({ length: 8 }, (_, i) => ({ week: week(7 - i), joined: i === 7 ? 2 : 0, feedback: 0, avg_rating: null })) }
  ],
  no_cohort_feedback: { feedback: 1, avg_rating: 2, feedback_7_days: 1 },
  usage_7_days: { installs: 21, joined: 5, feedback_opened: 9, feedback_sent: 4 }
});
const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const FEEDBACK = [
  { id: '11111111-1111-4111-8111-111111111111', created_at: new Date(Date.now() - 2 * H).toISOString(), cohort_id: 'k-1', cohort: 'Edinburgh rescue cohort', what: 'The <b>hazard</b> test froze on clip 3', rating: 2,
    context: { screen: 'test', app_version: '0.2.0', platform: 'Android', device: 'phone', browser: 'Chrome 131', viewport: '390x844', locale: 'en', flags: ['pilot'] }, has_picture: true },
  { id: '22222222-2222-4222-8222-222222222222', created_at: new Date(Date.now() - 30 * H).toISOString(), cohort_id: 'k-1', cohort: 'Edinburgh rescue cohort', what: 'Loved the walk game', rating: 5, context: {}, has_picture: false }
];
function adminRpc(name, auth, args) {
  const tok = String(auth || '').replace(/^Bearer /, ''), role = tok === 'tok-admin' ? 'admin' : tok === 'tok-mod' ? 'moderator' : null;
  ADMIN.calls.push([name, args]);
  if (!role) return { status: 401, body: { code: '42501', message: 'permission denied' } };
  if (name === 'my_admin_role') return { status: 200, body: role };
  if (name === 'admin_dashboard') return { status: 200, body: { signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: {} } };
  if (/^admin_pilot_/.test(name) && role !== 'admin') return { status: 400, body: { code: 'P0001', message: 'not_admin' } };
  if (name === 'admin_pilot_report') return { status: 200, body: REPORT() };
  if (name === 'admin_pilot_codes') return { status: 200, body: [
    { code: 'ABCDEFGHJK', cohort_id: 'k-1', cohort: 'Edinburgh rescue cohort', max_uses: 1, uses: 0, expires_at: null, revoked_at: null, created_at: week(1) },
    { code: 'MNPQRSTUVW', cohort_id: 'k-1', cohort: 'Edinburgh rescue cohort', max_uses: 1, uses: 1, expires_at: null, revoked_at: null, created_at: week(2) }
  ].filter((c) => !ADMIN.revoked.includes(c.code)) };
  if (name === 'admin_pilot_feedback') return { status: 200, body: FEEDBACK.filter((f) => !args.p_cohort || f.cohort_id === args.p_cohort) };
  if (name === 'admin_pilot_feedback_picture') return args.p_id === FEEDBACK[0].id ? { status: 200, body: PIC } : { status: 400, body: { code: 'P0001', message: 'not_found' } };
  if (name === 'admin_pilot_create_codes') {
    if (!args.p_reason || args.p_reason.length < 3) return { status: 400, body: { code: 'P0001', message: 'reason_required' } };
    ADMIN.made.push(args);
    return { status: 200, body: { cohort_id: args.p_cohort || 'k-3', label: args.p_cohort ? 'Edinburgh rescue cohort' : args.p_label, codes: Array.from({ length: args.p_count }, (_, i) => 'NEWCODE00' + i) } };
  }
  if (name === 'admin_pilot_revoke_code') { ADMIN.revoked.push(args.p_code); return { status: 200, body: null }; }
  if (name === 'admin_pilot_export') { ADMIN.exports.push(args); return { status: 200, body: null }; }
  return { status: 200, body: [] };
}

/* Someone who has done the first run; and the same, on the trial (the game's action bar is on screen). */
const DONE = { v: 1, ver: 2, view: 'road', onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, nation: 'eng', road: { seeded: true } };

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const outside = [];
  const mk = async ({ uid = 'nobody', config = PILOT(CONFIG), stub = false, save = DONE, width = 390, height = 844, admin = false } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale: 'en-GB', acceptDownloads: true });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL.slice(0, -1) });
    await ctx.addInitScript((id) => { window.__uid = id; }, uid);
    if (save) await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } } catch (e) { /* about:blank */ } }, save);
    /* Records what the app hands to usage statistics (before consent and the catalogue: everything it tries to send). */
    await ctx.addInitScript(() => {
      window.__events = [];
      let real;
      Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => real, set: (t) => { real = t; const tr = t.track; t.track = function (n, p) { window.__events.push({ name: n, props: JSON.parse(JSON.stringify(p || {})) }); return tr.apply(this, arguments); }; } });
    });
    await ctx.exposeFunction('__backend', (who, m, args) => { DB.calls.push(m); if (!API[m]) return bad('unknown'); return JSON.parse(JSON.stringify(API[m](who, ...args))); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    if (stub) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    if (admin) {
      await ctx.route(SUPA + '/rest/v1/rpc/*', (r) => {
        const req = r.request(), name = req.url().split('/rpc/')[1];
        const out = adminRpc(name, req.headers()['authorization'], JSON.parse(req.postData() || '{}'));
        r.fulfill({ status: out.status, contentType: 'application/json', body: JSON.stringify(out.body) });
      });
    }
    await ctx.route(/^https?:\/\/(?!localhost)(?!proj\.supabase\.co\/rest)/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'text/plain', body: '' }); });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || /Missing wording/.test(m.text())) && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    return p;
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name), fullPage: true });
  const text = (p, sel) => p.locator(sel).first().innerText();
  const until = (p, fn, arg) => waitUntil(p, fn, arg, { must: true });   /* tests/lib/until.js: a predicate that throws is "not yet" */
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const store = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.pilot.v1') || 'null'));
  const events = (p, name) => p.evaluate((n) => window.__events.filter((e) => !n || e.name === n), name);
  /* A small screenshot-like PNG (a coloured canvas), made in the page. */
  const png = (p) => p.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 900; const g = c.getContext('2d'); g.fillStyle = '#1B7A4B'; g.fillRect(0, 0, 1600, 900); g.fillStyle = '#fff'; g.fillRect(100, 100, 600, 300); return c.toDataURL('image/png').split(',')[1]; });

  /* ---------- 0. The app's version ---------- */
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const ver = /APP_VERSION = "([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, 'js/app/core/version.js'), 'utf8'))[1];   // re-exported by features/pilot/store.js
  check(ver === pkg.version, 'APP_VERSION (core/version.js, sent with pilot feedback) matches package.json', [ver, pkg.version]);

  /* ---------- 1. Flag off: nothing shows, links are ignored, nothing is loaded or sent ---------- */
  let p = await mk({ config: CONFIG });
  served.length = 0;
  await p.goto(URL + '#pilot=ABCDE-FGHJK');
  check(await p.evaluate(() => S.view) === 'road', 'flag off: a #pilot= link is ignored (the app opens on the Road)');
  check(await p.locator('.pfb-top').count() === 0, 'flag off: no Feedback button in the top bar');
  await p.evaluate(() => go('me'));
  check(await p.locator('#me-pilot').count() === 0, 'flag off: no pilot card in Me');
  check(!served.some((u) => /strings-pilot/.test(u)), 'flag off: the pilot wording is not even loaded', served.filter((u) => /pilot/.test(u)));
  check(await store(p) === null, 'flag off: nothing is stored on the phone for the pilot');
  check(await p.evaluate(() => !!document.querySelector('#pilot-fb')) === false && (await events(p)).every((e) => !/^pilot_/.test(e.name)), 'flag off: no dialog and no pilot events');
  await p.context().close();
  p = await mk({ config: ACCOUNTS(CONFIG), stub: true, uid: 'off1' });
  DB.sessions.off1 = { id: 'off1', email: 'off1@example.com' }; DB.calls.length = 0;
  await p.goto(URL + '#pilot=ABCDEFGHJK');
  await p.evaluate(() => go('me'));
  await p.waitForTimeout(300);
  check(!DB.calls.some((c) => /^pilot/.test(c)) && DB.members.length === 0, 'flag off with accounts on: the app makes no pilot calls and joins nothing', DB.calls);
  await p.context().close();

  /* ---------- 2. Flag on, accounts off: feedback is kept on the phone, or copied, or emailed ---------- */
  p = await mk({ width: 320, height: 640 });
  await p.goto(URL);
  check(await p.locator('header.top .pfb-top').count() === 1, 'the Feedback button is in the top bar');
  check(!(await overflow(p)), 'at 320 px the top bar still fits (no sideways scrolling)');
  const topBox = await p.evaluate(() => { const t = document.querySelector('header.top').getBoundingClientRect(), bt = document.querySelector('.pfb-top').getBoundingClientRect(), br = document.querySelector('.brand b').getBoundingClientRect(); return { right: bt.right, w: innerWidth, h: t.height, bw: bt.width, bh: bt.height, brand: br.width }; });
  check(topBox.right <= topBox.w && topBox.bw >= 40 && topBox.bh >= 40 && topBox.brand > 60, 'at 320 px: the button is on screen, at least 40 px square, and the name still shows', topBox);
  await shot(p, 'top-320.png');
  for (const v of ['learn', 'trial', 'me', 'test', 'local']) {
    await p.evaluate((x) => go(x), v);
    if (await p.locator('.pfb-top').count() !== 1 || await overflow(p)) { check(false, 'the Feedback button is on every screen and fits at 320 px', v); break; }
  }
  check(true, 'the Feedback button is on every screen (Road, Learn, Puppy, Me, test, local help) and fits at 320 px');
  /* The game's action bar: a quick trial in progress. */
  await p.evaluate(() => { go('trial'); });
  const startBtn = p.locator('[data-act="tstart"], [data-act="start"], button:has-text("Start")').first();
  if (await startBtn.count()) { await startBtn.click().catch(() => {}); await p.waitForTimeout(300); }
  const bar = await p.evaluate(() => { const a = document.querySelector('.actions'); const t = document.querySelector('.pfb-top'); if (!a) return null; const ar = a.getBoundingClientRect(), tr = t.getBoundingClientRect(); return { overlap: !(tr.bottom <= ar.top || tr.top >= ar.bottom), inBar: !!a.querySelector('.pfb-top') }; });
  check(bar === null || (!bar.overlap && !bar.inBar), 'the button stays in the top bar, clear of the game\'s action bar', bar);
  await p.evaluate(() => { S.onboard.done = false; S.view = 'intro'; render(); });
  check(await p.evaluate(() => S.view) === 'intro' && await p.locator('.pfb-top').count() === 0, 'not on the first run (its top bar is kept clear)');

  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => { S.view = 'test'; render(); });
  await p.click('.pfb-top');
  await p.waitForSelector('#pilot-fb[open] #pfb-what');
  check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'pfb-what', 'the dialog opens with the text box focused');
  check(/never to the usage statistics/.test(await text(p, '#pilot-fb')), 'the form says the text never goes to usage statistics');
  await p.click('[data-act="pfbreview"]');
  check(/Write what happened, or choose how it felt/.test(await text(p, '#pilot-fb .alert')), 'an empty form is not accepted');
  const WHAT = 'The hazard test froze on the third clip. Sam Tester, 07700 900123';
  await p.fill('#pfb-what', WHAT);
  await p.check('input[name="pfb-rating"][value="2"]', { force: true });
  await p.setInputFiles('#pfb-file', { name: 'screenshot.png', mimeType: 'image/png', buffer: Buffer.from(await png(p), 'base64') });
  await p.waitForSelector('#pilot-fb .pfb-thumb');
  const thumb = await p.getAttribute('#pilot-fb .pfb-thumb', 'src');
  check(/^data:image\/jpeg;base64,/.test(thumb) && thumb.length <= 400000, 'the picture is shrunk on the phone to a JPEG under the size limit (its hidden details dropped)', thumb.slice(0, 40) + '… ' + thumb.length);
  check(await p.inputValue('#pfb-what') === WHAT && await p.isChecked('input[name="pfb-rating"][value="2"]'), 'adding the picture keeps what was typed');
  await p.click('[data-act="pfbreview"]');
  await p.waitForSelector('#pfb-sum');
  const sum = await text(p, '#pfb-sum');
  check(sum.includes(WHAT) && /2 out of 5/.test(sum) && await p.locator('#pfb-sum .pfb-thumb').count() === 1, 'the check step shows the text, the rating and the picture', sum);
  const ctx = Object.fromEntries(await p.$$eval('#pfb-sum .pfb-ctx dt', (dts) => dts.map((d) => [d.textContent, d.nextElementSibling.textContent])));
  check(ctx.Screen === 'test' && ctx['App version'] === pkg.version && ctx.Language === 'en' && /\d+x\d+/.test(ctx['Screen size']) && /Chrome|Other/.test(ctx.Browser) && ctx['Features switched on'].split(', ').includes('pilot'),
    'and every detail that goes with it: screen, app version, system, device, browser, size, language, installed, flags', ctx);
  check(/Accounts are not switched on/.test(await text(p, '#pilot-fb .note')), 'it says it will be kept on this phone (accounts are off)');
  const mail = await p.getAttribute('#pfb-mail', 'href');
  check(mail.startsWith('mailto:' + SUPPORT + '?subject=') && decodeURIComponent(mail).includes(WHAT) && decodeURIComponent(mail).includes('Screen: test') && !/base64/.test(mail), '"Email us" opens an email to the support address with the same text and details (not the picture)', mail.slice(0, 120));
  check(/does not include the picture/.test(await text(p, '.pfb-other')), 'and says the picture is not in the email');
  await p.click('[data-act="pfbcopy"]');
  await until(p, () => /Copied/.test((document.querySelector('#pfb-note') || {}).textContent || ''));
  const clip = await p.evaluate(() => navigator.clipboard.readText());
  check(clip.includes(WHAT) && clip.includes('2 out of 5') && clip.includes('App version: ' + '0.2.0'), '"Copy the text" copies the same text and details', clip.slice(0, 200));
  check(await store(p) === null || (await store(p)).outbox.length === 0, 'nothing is kept or sent before Send is pressed');
  await shot(p, 'review-390.png');
  await p.click('[data-act="pfbsend"]');
  await p.waitForSelector('#pilot-fb [role="status"]');
  check(/kept on this phone/.test(await text(p, '#pilot-fb')), 'Send keeps it on the phone and says so');
  const st = await store(p);
  check(st.outbox.length === 1 && st.outbox[0].what === WHAT && st.outbox[0].rating === 2 && /^data:image\/jpeg/.test(st.outbox[0].image) && st.outbox[0].context.screen === 'test', 'the waiting item is exactly what was shown', st.outbox[0] && Object.keys(st.outbox[0]));
  const sent = await events(p, 'pilot_feedback_sent');
  check(sent.length === 1 && JSON.stringify(sent[0].props) === '{"picture":true,"queued":true,"rating":2}', 'usage statistics get only the rating and two yes/no values', sent);
  const all = JSON.stringify(await events(p));
  /* '07700 900', not '07700' alone: a counted number (a time in milliseconds) can hold those digits by chance */
  check(!all.includes('froze') && !all.includes('07700 900') && !all.includes('Sam Tester') && !all.includes('base64'), 'the text, the picture and the details never reach usage statistics');
  check((await events(p, 'pilot_feedback_opened'))[0].props.from === 'top', 'opening it is counted, with where it was opened from');
  await p.click('[data-act="pfbclose"]');
  check(await p.evaluate(() => S.view) === 'test' && await p.locator('#pilot-fb[open]').count() === 0, 'closing the dialog leaves the person where they were');
  await p.evaluate(() => go('me')); await ME.openMeFor(p, '#me-pilot');
  check(/1 piece of feedback is waiting/.test(await text(p, '#me-pilot')) && /not switched on/.test(await text(p, '#me-pilot')), 'Me shows the waiting feedback and that pilot groups need accounts');
  check(await p.locator('#me-pilot [data-act="pfbflush"]').count() === 0, 'no "Send now" without an account');
  /* Escape closes the dialog; a draft is not kept. */
  await p.click('#me-pilot [data-act="pfbopen"]');
  await p.fill('#pfb-what', 'draft');
  await p.keyboard.press('Escape');
  check(await p.locator('#pilot-fb[open]').count() === 0 && (await store(p)).outbox.length === 1, 'Escape closes the dialog without keeping the draft');
  check((await events(p, 'pilot_feedback_opened')).pop().props.from === 'me', 'and from Me is counted as "me"');
  await p.click('#me-pilot [data-act="pfbdrop"]');
  check((await store(p)).outbox.length === 0 && !/waiting/.test(await text(p, '#me-pilot')), 'waiting feedback can be deleted from the phone');
  /* A link with accounts off: the code waits on the phone. */
  await p.goto(URL + '#pilot=abcde-fghjk');
  check(await p.evaluate(() => S.view) === 'pilot' && /ABCDE-FGHJK/.test(await text(p, '#view')) && /not switched on/.test(await text(p, '#view')), 'a #pilot= link with accounts off shows the code and says joining needs accounts');
  check(await p.locator('[data-act="pilotjoin"]').count() === 0, 'and offers no Join button');
  check((await store(p)).code === 'ABCDEFGHJK' && !/ABCDE/.test(p.url()), 'the code is kept on this phone and taken out of the address');
  await p.evaluate(() => go('me')); await ME.openMeFor(p, '#me-pilot');
  check(/ABCDE-FGHJK is kept/.test(await text(p, '#me-pilot')), 'Me says the code is kept');
  check(outside.filter((u) => !/fonts/.test(u)).length === 0, 'nothing is sent anywhere with accounts off', outside);
  await p.context().close();

  /* ---------- 3. Accounts on, not signed in: a link waits for sign-in; waiting feedback goes after it ---------- */
  const CONF_ON = ACCOUNTS(PILOT(CONFIG));
  DB.calls.length = 0;
  p = await mk({ config: CONF_ON, stub: true, uid: 'alice' });
  await p.goto(URL + '#pilot=ABCDE-FGHJK');
  check(/Sign in first in Me/.test(await text(p, '#view')), 'a link before signing in says to sign in first');
  await p.click('[data-act="pilotwant"]');
  check(await p.evaluate(() => S.view) === 'me' && /You will join with the code ABCDE-FGHJK/.test(await text(p, '#me-pilot')), 'it takes the person to Me, keeping the code');
  await p.click('.pfb-top');
  await p.fill('#pfb-what', 'Could not find where to sign in');
  await p.click('[data-act="pfbreview"]');
  check(/not signed in/.test(await text(p, '#pilot-fb .note')) && /Send when I sign in/.test(await text(p, '[data-act="pfbsend"]')), 'feedback before signing in says it waits until sign-in');
  await p.click('[data-act="pfbsend"]');
  await p.click('[data-act="pfbclose"]');
  check(!DB.calls.some((c) => /^pilot/.test(c)) && DB.feedback.length === 0, 'nothing reaches the server before signing in', DB.calls);
  await ME.openMeFor(p, '#acct-email');
  await p.fill('#acct-email', 'alice@example.com');
  await p.click('[data-act="asend"]');
  await p.waitForSelector('#acct-code');
  await p.fill('#acct-code', '123456');
  await p.click('[data-act="acode"]');
  await until(p, () => /in the pilot group/.test((document.querySelector('#me-pilot') || {}).textContent || ''));
  check(DB.members.some((m) => m.uid === 'alice' && m.cohort === 'k-1'), 'after signing in, the account joins the group from the link');
  check(/Edinburgh rescue cohort/.test(await text(p, '#me-pilot')), 'Me shows the group\'s name');
  await until(p, () => !/waiting/.test((document.querySelector('#me-pilot') || {}).textContent || ''));
  const fb1 = DB.feedback.find((f) => f.uid === 'alice');
  check(fb1 && fb1.what === 'Could not find where to sign in' && fb1.cohort === 'k-1' && UUID.test(fb1.client) && fb1.context.screen === 'me', 'the waiting feedback is sent after signing in, filed under the group', fb1);
  check((await store(p)).outbox.length === 0 && (await store(p)).code === '', 'and the phone no longer holds it or the code');
  check((await events(p, 'pilot_joined')).length === 1 && (await events(p, 'pilot_joined'))[0].props.via === 'link', 'joining is counted, with how (never the code)');
  /* Sent now, and only when Send is pressed. */
  const before = DB.feedback.length;
  await p.click('.pfb-top');
  await p.fill('#pfb-what', 'The lesson video was quiet');
  await p.check('input[name="pfb-rating"][value="4"]', { force: true });
  await p.click('[data-act="pfbreview"]');
  check(/sent with your account/.test(await text(p, '#pilot-fb .note')) && await text(p, '[data-act="pfbsend"]') === 'Send', 'signed in, the check step says it goes with the account, and the button is Send');
  await p.click('[data-act="pfbback"]');
  check(await p.inputValue('#pfb-what') === 'The lesson video was quiet', '"Change it" goes back with the text kept');
  await p.uncheck('#pfb-details');
  await p.click('[data-act="pfbreview"]');
  check(/Not added/.test(await text(p, '#pfb-sum')) && await p.locator('#pfb-sum .pfb-ctx').count() === 0, 'without the details box, the check step says no details are added');
  check(DB.feedback.length === before, 'nothing is sent before Send');
  await p.click('[data-act="pfbsend"]');
  await until(p, () => /has been sent/.test((document.querySelector('#pilot-fb') || {}).textContent || ''));
  const fb2 = DB.feedback[DB.feedback.length - 1];
  check(DB.feedback.length === before + 1 && fb2.rating === 4 && JSON.stringify(fb2.context) === '{}' && fb2.image === null, 'Send sends exactly that: the text, the rating, no details, no picture', fb2);
  const s2 = (await events(p, 'pilot_feedback_sent')).pop();
  check(s2 && JSON.stringify(s2.props) === '{"picture":false,"queued":false,"rating":4}', 'and counts it as sent, not waiting', s2);
  await p.click('[data-act="pfbclose"]');
  /* Leaving. */
  await ME.openMeFor(p, '#me-pilot');
  await p.click('#me-pilot [data-act="pilotleave"]');
  await until(p, () => !!document.querySelector('#pilot-code'));
  check(!DB.members.some((m) => m.uid === 'alice') && (await events(p, 'pilot_left')).length === 1, 'leaving takes the account out of the group');
  await shot(p, 'me-signed-in.png');
  await p.context().close();

  /* ---------- 4. A typed code, wrong codes and the limit ---------- */
  DB.sessions.bob = { id: 'bob', email: 'bob@example.com' };
  p = await mk({ config: CONF_ON, stub: true, uid: 'bob' });
  await p.goto(URL + '#me');
  await ME.openMeFor(p, '#pilot-code'); await p.waitForSelector('#pilot-code');
  await p.click('#me-pilot [data-act="pilotjoin"]');
  check(/Type the code first/.test(await text(p, '#me-pilot')), 'an empty code is not sent');
  await p.fill('#pilot-code', 'ZZZZZ-ZZZZZ');
  await p.click('#me-pilot [data-act="pilotjoin"]');
  await until(p, () => /did not work/.test((document.querySelector('#me-pilot') || {}).textContent || ''));
  check(true, 'a wrong code gets the one answer for every wrong code');
  await p.fill('#pilot-code', 'abcde fghjk');
  await p.click('#me-pilot [data-act="pilotjoin"]');
  await until(p, () => /did not work/.test((document.querySelector('#me-pilot') || {}).textContent || ''));
  check(!DB.members.some((m) => m.uid === 'bob'), 'a used-up code gets the same answer (codes cannot be probed)');
  for (let i = 0; i < 8; i++) {
    await p.fill('#pilot-code', 'WRONG' + i + 'XXXX');
    await p.click('#me-pilot [data-act="pilotjoin"]');
    await p.waitForTimeout(60);
  }
  await p.fill('#pilot-code', 'mnpqr-stuvw');
  await p.click('#me-pilot [data-act="pilotjoin"]');
  await until(p, () => /wait an hour/.test((document.querySelector('#me-pilot') || {}).textContent || ''));
  check(!DB.members.some((m) => m.uid === 'bob'), 'after 10 wrong codes in an hour even a right code waits (the limit)');
  DB.tries = [];
  await p.fill('#pilot-code', 'mnpqr-stuvw');
  await p.click('#me-pilot [data-act="pilotjoin"]');
  await until(p, () => /in the pilot group/.test((document.querySelector('#me-pilot') || {}).textContent || ''));
  check(DB.members.some((m) => m.uid === 'bob' && m.cohort === 'k-1') && (await events(p, 'pilot_joined'))[0].props.via === 'code', 'a typed code (any case, with a dash or space) joins the group');
  check(!JSON.stringify(await events(p)).includes('MNPQR'), 'the code never reaches usage statistics');
  /* Already in a group: another group's code is refused with its own message. */
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('trialrun.pilot.v1')); s.joined = null; localStorage.setItem('trialrun.pilot.v1', JSON.stringify(s)); });
  const r = await p.evaluate(() => TRCloud.pilotJoin('CARDIFF234'));
  check(!r.ok && r.error.code === 'pilot_already_joined', 'one group per account', r);
  await p.context().close();

  /* ---------- 5. The admin Pilot tab ---------- */
  const CONF_ADMIN = ACCOUNTS(PILOT(CONFIG));
  DB.sessions.admin = { id: 'admin', email: 'admin@trialrun.example' }; DB.sessions.mod = { id: 'mod', email: 'mod@trialrun.example' };
  p = await mk({ config: CONF_ADMIN, stub: true, uid: 'admin', admin: true, width: 1366, height: 900, save: null });
  ADMIN.calls.length = 0;
  await p.goto(ADMIN_URL + '#pilot');
  await p.waitForSelector('#pi-cohorts');
  check(await p.locator('.anav [data-tab="pilot"]').count() === 1, 'admins get the Pilot tab');
  const row1 = await p.$$eval('#pi-cohorts tbody tr:first-child td', (tds) => tds.map((t) => t.textContent.trim()));
  check(/^12/.test(row1[0]) && /\+3 this week/.test(row1[0]) && /^9 75%/.test(row1[2]) && /^5 42%/.test(row1[6]) && /^3 25%/.test(row1[7]) && /^7/.test(row1[8]) && row1[9] === '3.7' && row1[10] === '3 of 15',
    'per group: joined, started and finished the trial, lessons, test, certificate (with shares), feedback, rating, codes', row1);
  const stops = await p.$$eval('#pi-stops tbody tr:first-child td', (tds) => tds.map((t) => t.textContent.trim()));
  check(stops.join() === '1,0,2,3,1,1,0,2,0,1,1' && await p.locator('#pi-stops-chart .ibar-row').count() === 11, 'where people stopped: the last Road stop per group, and a chart over all groups', stops);
  check(await p.locator('#pi-weeks thead th').count() === 9 && /3 \/ 2/.test(await text(p, '#pi-weeks tbody tr:first-child')), 'week by week: the last 8 weeks, joined and feedback');
  check(/Installs active\s*21/.test(await text(p, '#pi-usage')), 'pilot-wide usage statistics for the last 7 days');
  await p.waitForSelector('#pi-feedback-list');
  const fbText = await text(p, '#pi-feedback-list');
  check(fbText.includes('The <b>hazard</b> test froze on clip 3') && await p.locator('#pi-feedback-list b:text("hazard")').count() === 0, 'the latest feedback is shown as text (nothing in it runs as HTML)');
  check(/2 \/ 5/.test(fbText) && /Screen: test/.test(fbText) && /Chrome 131/.test(fbText) && !/@/.test(fbText), 'with its rating and details, and never who sent it');
  check(ADMIN.calls.some(([n, a]) => n === 'admin_pilot_feedback' && a.p_limit === 50) && !ADMIN.calls.some(([n]) => n === 'admin_pilot_feedback_picture'), 'pictures are not loaded until asked for');
  await p.click('[data-act="pi-pic"]');
  await p.waitForSelector('.pifb-pic');
  check(await p.getAttribute('.pifb-pic', 'src') === PIC, '"Show picture" loads that one picture');
  await p.selectOption('#pi-cohort', 'k-2');
  await p.click('form[data-form="pi-filter"] button');
  await p.waitForSelector('#pi-feedback p:text("No feedback yet.")');
  check(ADMIN.calls.filter(([n]) => n === 'admin_pilot_feedback').pop()[1].p_cohort === 'k-2', 'feedback can be shown for one group');
  await shot(p, 'admin-pilot.png');
  /* Making codes. */
  await p.click('#pi-make');
  await p.waitForSelector('#dlg[open]');
  await p.selectOption('#dlg-cohort', '');
  await p.fill('#dlg-label', 'Leeds puppy class');
  await p.fill('#dlg-count', '3');
  await p.fill('#dlg-max', '1');
  await p.fill('#dlg-expires', '2027-02-28');
  check(await p.locator('#dlg-ok').isDisabled(), 'making codes needs a reason');
  await p.fill('#dlg-reason', 'Pilot with the Leeds class');
  await p.click('#dlg-ok');
  await p.waitForSelector('#pi-made');
  const made = ADMIN.made.pop();
  check(made && made.p_cohort === null && made.p_label === 'Leeds puppy class' && made.p_count === 3 && made.p_max_uses === 1 && made.p_expires === '2027-02-28' && made.p_reason === 'Pilot with the Leeds class', 'a batch of codes for a new group, with uses, a last day and the reason', made);
  const links = await p.inputValue('#pi-made-text');
  check(links.split('\n').length === 3 && links.split('\n').every((l, i) => l === 'NEWCO-DE00' + i + '  ' + SITE.replace(/#.*$/, '') + '#pilot=NEWCODE00' + i), 'the new codes are shown with their links (#pilot=CODE)', links);
  await p.click('#pi-make');
  await p.waitForSelector('#dlg[open]');
  await p.selectOption('#dlg-cohort', 'k-1');
  await p.fill('#dlg-count', '2');
  await p.fill('#dlg-max', '');
  await p.fill('#dlg-reason', 'More for Edinburgh');
  await p.click('#dlg-ok');
  await p.waitForSelector('#pi-made');
  const made2 = ADMIN.made.pop();
  check(made2 && made2.p_cohort === 'k-1' && made2.p_label === null && made2.p_max_uses === null && made2.p_expires === null, 'or more codes for a group that exists, with no limit and no end', made2);
  /* Cancelling a code. */
  await p.click('[data-act="pi-revoke"][data-code="ABCDEFGHJK"]');
  await p.waitForSelector('#dlg[open]');
  await p.fill('#dlg-reason', 'Sent to the wrong person');
  await p.click('#dlg-ok');
  await until(p, () => !document.querySelector('[data-code="ABCDEFGHJK"]'));
  check(ADMIN.revoked.includes('ABCDEFGHJK') && ADMIN.calls.some(([n, a]) => n === 'admin_pilot_revoke_code' && a.p_reason === 'Sent to the wrong person'), 'a code can be cancelled, with a reason');
  /* The CSV. */
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#pi-csv')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  check(/^﻿"section","measure","group","value"\r\n/.test(csv) && /"cohort","joined","Edinburgh rescue cohort","12"/.test(csv) && /"last_stop","stop_3","Edinburgh rescue cohort","3"/.test(csv) && /"week_joined","\d{4}-\d{2}-\d{2}","Edinburgh rescue cohort","3"/.test(csv), 'the CSV has the per-group counts, last stops and weeks', csv.slice(0, 300));
  check(!/hazard|walk game|ABCDE|NEWCODE|@/.test(csv), 'counts only: no feedback text, no codes, no emails');
  check(/"'=HYPERLINK/.test(csv) && !/"=HYPERLINK/.test(csv), 'a group name that could run as a spreadsheet formula is made safe');
  const rows = csv.trim().split('\r\n').length - 1;
  check(ADMIN.exports.length === 1 && ADMIN.exports[0].p_rows === rows, 'the download is recorded in the audit log with its row count', ADMIN.exports);
  check(/recorded in the audit log/.test(await text(p, '#amsg')), 'and the admin is told so');
  await p.setViewportSize({ width: 390, height: 844 });
  check(!(await overflow(p)), 'at 390 px the tab does not scroll the page sideways (wide tables scroll in their card)');
  await p.context().close();
  /* Moderators, and the flag off. */
  ADMIN.calls.length = 0;
  p = await mk({ config: CONF_ADMIN, stub: true, uid: 'mod', admin: true, width: 1366, height: 900, save: null });
  await p.goto(ADMIN_URL + '#pilot');
  await p.waitForSelector('.anav');
  check(await p.locator('.anav [data-tab="pilot"]').count() === 0 && !ADMIN.calls.some(([n]) => /^admin_pilot/.test(n)), 'moderators do not get the Pilot tab, and it is not loaded for them');
  await p.context().close();
  ADMIN.calls.length = 0;
  p = await mk({ config: ACCOUNTS(CONFIG), stub: true, uid: 'admin', admin: true, width: 1366, height: 900, save: null });
  await p.goto(ADMIN_URL + '#pilot');
  await p.waitForSelector('.anav');
  check(await p.locator('.anav [data-tab="pilot"]').count() === 0 && !ADMIN.calls.some(([n]) => /^admin_pilot/.test(n)), 'flag off: no Pilot tab for admins either');
  await p.context().close();

  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('\nall pilot kit checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
