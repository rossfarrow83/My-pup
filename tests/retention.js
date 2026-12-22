/* The admin console's Retention tab (www/js/admin/retention.js; docs/retention.md), with a stand-in database.
   The stand-in answers admin_retention_status, admin_retention_dry_run and admin_retention_switch the way
   supabase/migrations/0045_retention_schedule.sql does, in small (roles, reasons, ENABLE, the audit log); the real rules
   are checked in supabase/tests/retention_schedule_check.sql.
   Covers: the app never loads the tab's code; a moderator has no Retention tab and the server refuses them; an admin
   sees the switch (off: counting only), the schedule, the last run, each item with its period, "to be confirmed (off)"
   and assumption flags, the last dry run's counts per item and per table, and the recent runs; a dry run needs a
   reason and is recorded; turning on needs the typed word ENABLE and a reason (refused without either), is recorded
   with the reason, and turning off needs only a reason; the console says when 0045 has not been run, and when pg_cron
   is missing; nothing is written anywhere but the database calls; keyboard only; 320 px; light and dark.
   Run with: NODE_PATH=$(npm root -g) node tests/retention.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'retention');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const served = [];
const server = http.createServer((req, res) => {
  served.push(req.url);
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5263, URL = `http://localhost:${PORT}/`, ADMIN = URL + 'admin/';
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const CONFIG_ON = CONFIG.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');

/* ---------- The stand-in database ---------- */
const H = 3600e3, now = Date.now(), ago = (h) => new Date(now - h * H).toISOString();
const ITEMS = [
  { item: 'pilot_surveys', what: 'Pilot entry and exit survey answers, counted from when they were sent.', months: 12, days: 0, assumption: true, tables: ['public.pilot_survey_responses'], source: 'privacy.html 4; P140 (an ASSUMPTION)' },
  { item: 'analytics_events', what: 'Usage statistics events (never linked to an account).', months: 13, days: 0, assumption: false, tables: ['public.analytics_events'], source: 'privacy.html 7' },
  { item: 'backer_emails_redeemed', what: "Kickstarter backers' email addresses, cleared 30 days after redemption.", months: 0, days: 30, assumption: false, tables: ['public.backers'], source: 'privacy.html 7' },
  { item: 'household_invites', what: 'Household invite codes.', months: null, days: null, assumption: true, tables: ['public.household_invites'], source: 'privacy.html 7: "to be confirmed" (D10)' }
];
const DB = {
  sessions: {},
  users: [
    { id: 'u-admin', email: 'ada@example.test', role: 'admin' },
    { id: 'u-mod', email: 'mo@example.test', role: 'moderator' },
    { id: 'u-sam', email: 'sam@example.test', role: null }
  ],
  enabled: false, changed_at: null, changed_by: null, reason: null, pgCron: true, scheduled: true, setUp: true,
  /* what the tables hold past their period: [item, table, action, rows] */
  due: [['pilot_surveys', 'public.pilot_survey_responses', 'delete', 3], ['analytics_events', 'public.analytics_events', 'delete', 120], ['backer_emails_redeemed', 'public.backers', 'clear', 2]],
  runs: [], audit: [], calls: []
};
class Fail extends Error {}
const raise = (code) => { throw new Fail(code); };
const user = (uid) => DB.users.find((u) => u.id === uid);
const roleOf = (uid) => (user(uid) || {}).role || null;
function need(uid, min, reason) {
  if (!uid) raise('not_signed_in');
  const r = roleOf(uid);
  if (!r || (min === 'admin' && r !== 'admin')) raise('not_admin');
  if (reason !== undefined && String(reason || '').trim().length < 3) raise('reason_required');
}
const log = (uid, action, target, reason, detail) => DB.audit.push({ actor_email: uid ? user(uid).email : null, action, target_type: 'retention', target_id: target, reason, detail: detail || {}, created_at: new Date().toISOString() });
function run(dry, via) {
  const items = {}, rows = [];
  for (const i of ITEMS) {
    if (i.months == null) { items[i.item] = 'off'; continue; }
    const due = DB.due.filter((d) => d[0] === i.item);
    items[i.item] = due.reduce((n, d) => n + d[3], 0);
    for (const d of due) rows.push({ item: d[0], table: d[1], action: d[2], rows: d[3] });
  }
  if (!dry) DB.due = [];
  const r = { id: DB.runs.length + 1, ran_at: new Date().toISOString(), dry_run: dry, enabled: DB.enabled, via, items, rows, total: Object.values(items).filter((v) => typeof v === 'number').reduce((a, b) => a + b, 0) };
  DB.runs.push(r);
  return r;
}
run(true, 'database');                        /* last night's scheduled dry run */
DB.runs[0].ran_at = ago(8);
const RPC = {
  my_admin_role: (uid) => roleOf(uid),
  admin_dashboard: (uid) => { need(uid, 'moderator'); return { signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: { open_reports: 0, open_concerns: 0, open_filter_reviews: 0, active_sanctions: 0, upcoming_meetups: 0 } }; },
  admin_retention_status: (uid) => {
    if (!DB.setUp) return undefined;
    need(uid, 'admin');
    const last = (f) => DB.runs.filter(f).slice(-1)[0] || null;
    return { enabled: DB.enabled, changed_at: DB.changed_at, changed_by: DB.changed_by, reason: DB.reason, pg_cron: DB.pgCron, scheduled: DB.pgCron && DB.scheduled,
      last_run: last(() => true), last_dry_run: last((r) => r.dry_run), last_real_run: last((r) => !r.dry_run), items: ITEMS,
      runs: DB.runs.slice(-10).reverse().map((r) => ({ id: r.id, ran_at: r.ran_at, dry_run: r.dry_run, via: r.via, total: r.total })) };
  },
  admin_retention_dry_run: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    const r = run(true, 'admin');
    log(uid, 'retention_dry_run', String(r.id), a.p_reason, { total: r.total });
    return { run_id: r.id, dry_run: true, enabled: DB.enabled, items: r.items, rows: r.rows };
  },
  admin_retention_switch: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    if (typeof a.p_on !== 'boolean') raise('invalid_input');
    if (a.p_on && String(a.p_confirm || '').trim() !== 'ENABLE') raise('confirm_required');
    Object.assign(DB, { enabled: a.p_on, changed_at: new Date().toISOString(), changed_by: user(uid).email, reason: a.p_reason });
    log(uid, a.p_on ? 'retention_enabled' : 'retention_disabled', 'retention_enabled', a.p_reason, { enabled: a.p_on });
    return { enabled: a.p_on };
  }
};
const KNOWN_TOKENS = {};
function rpc(name, auth, args) {
  DB.calls.push(name);
  const tok = String(auth || '').replace(/^Bearer /, ''), uid = KNOWN_TOKENS[tok];
  if (!uid) return { status: 401, body: { code: 'PGRST301', message: 'JWT expired' } };
  if (!RPC[name] || (name === 'admin_retention_status' && !DB.setUp)) return { status: 404, body: { code: 'PGRST202', message: 'Could not find the function' } };
  try { return { status: 200, body: RPC[name](uid, args) }; } catch (e) { if (e instanceof Fail) return { status: 400, body: { code: 'P0001', message: e.message } }; throw e; }
}
const STUB = `(function () {
  var uid = window.__uid || "", u = null, subs = [];
  var call = function (m) { return function () { var a = [].slice.call(arguments); return window.__backend(uid, m, JSON.parse(JSON.stringify(a))); }; };
  window.TRCloud = {
    enabled: true,
    init: function () { return call("session")().then(function (r) { u = r.user; return { ok: true, user: u }; }); },
    user: function () { return u; },
    onChange: function (f) { subs.push(f); return function () {}; },
    signIn: function () { return Promise.resolve({ ok: true }); },
    verifyCode: function () { return Promise.resolve({ ok: false, error: { code: "invalid_code", message: "That code is not right." } }); },
    signOut: function () { u = null; subs.forEach(function (f) { f(null, "SIGNED_OUT"); }); return Promise.resolve({ ok: true }); },
    accessToken: function () { return u ? Promise.resolve({ ok: true, token: "tok-" + u.id }) : Promise.resolve({ ok: false, error: { code: "signed_out", message: "Please sign in." } }); }
  };
})();`;
const signedIn = (uid) => { DB.sessions[uid] = { id: uid, email: user(uid).email }; KNOWN_TOKENS['tok-' + uid] = uid; };

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const { periodText, perTable } = await import(pathToFileURL(path.join(ROOT, 'js', 'admin', 'retention.js')).href);
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const outside = [], writes = [];
  const mk = async ({ uid = '', config = CONFIG_ON, width = 1366, scheme = 'light' } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 900 }, timezoneId: 'Europe/London', locale: 'en-GB', colorScheme: scheme });
    await ctx.addInitScript((x) => { window.__uid = x; }, uid);
    await ctx.exposeFunction('__backend', (who, m) => (m === 'session' ? { ok: true, user: DB.sessions[who] || null } : { ok: false, error: { code: 'unknown', message: 'unknown' } }));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    await ctx.route(SUPA + '/rest/v1/rpc/*', (r) => {
      const req = r.request(), name = req.url().split('/rpc/')[1];
      if (req.headers()['apikey'] !== 'anon') return r.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"No API key"}' });
      const out = rpc(name, req.headers()['authorization'], JSON.parse(req.postData() || '{}'));
      r.fulfill({ status: out.status, contentType: 'application/json', body: JSON.stringify(out.body === undefined ? null : out.body) });
    });
    await ctx.route(/^https?:\/\/(?!localhost)(?!proj\.supabase\.co\/rest)/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'text/plain', body: '' }); });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('request', (q) => { if (q.method() !== 'GET' && !q.url().startsWith(SUPA + '/rest/v1/rpc/')) writes.push(q.method() + ' ' + q.url()); });
    return p;
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name), fullPage: true });
  const until = (p, fn, arg) => waitUntil(p, fn, arg, { must: true });
  const text = (p, sel) => p.locator(sel).first().innerText();
  const audits = (action) => DB.audit.filter((a) => a.action === action);
  /* Opens the dialog with sel, fills it in, and presses OK if it can (else Cancel). Returns whether OK could be pressed. */
  async function act(p, sel, { reason, confirm } = {}) {
    await p.click(sel);
    await p.waitForSelector('#dlg[open]');
    if (reason !== undefined) await p.fill('#dlg-reason', reason);
    if (confirm !== undefined) await p.fill('#dlg-confirm', confirm);
    const enabled = !(await p.locator('#dlg-ok').isDisabled());
    if (enabled) await p.click('#dlg-ok'); else await p.click('#dlg-cancel');
    await p.waitForFunction(() => !document.querySelector('#dlg') || !document.querySelector('#dlg').open);
    return enabled;
  }
  const openTab = async (p) => { await p.click('[data-tab="retention"]'); await p.waitForSelector('#rt-switch, #tab-retention .card'); };

  /* ---------- 0. Helpers, without a browser ---------- */
  check(periodText(12, 0) === '12 months' && periodText(0, 90) === '90 days' && periodText(0, 1) === '1 day' && periodText(1, 2) === '1 month and 2 days' && periodText(null, null) === null,
    'periods read as months or days; an empty one is null (to be confirmed)');
  check(JSON.stringify(perTable([{ table: 'a', action: 'delete', rows: 2 }, { table: 'b', action: 'clear', rows: 5 }, { table: 'a', action: 'clear', rows: 1 }])) === '[["b",0,5],["a",2,1]]',
    'counts add up per table, deleted and cleared apart, largest first');

  /* ---------- 1. The app never loads the tab ---------- */
  let p = await mk();
  await p.goto(URL);
  await p.waitForSelector('#app');
  check(!served.some((u) => /admin\//.test(u)), 'the app loads nothing of the admin console (and so nothing of the Retention tab)', served.filter((u) => /admin/.test(u)));
  await p.context().close();

  /* ---------- 2. A moderator ---------- */
  signedIn('u-mod');
  p = await mk({ uid: 'u-mod' });
  await p.goto(ADMIN);
  await p.waitForSelector('.anav');
  const modTabs = await p.locator('.anav [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));
  check(!modTabs.includes('retention'), 'moderator: no Retention tab', modTabs);
  const modDirect = await p.evaluate(async () => {
    const A = window.TRAdmin.API;
    return [(await A.rpc('admin_retention_status', {})).error.code, (await A.rpc('admin_retention_dry_run', { p_reason: 'curious' })).error.code,
      (await A.rpc('admin_retention_switch', { p_on: true, p_reason: 'curious', p_confirm: 'ENABLE' })).error.code];
  });
  check(modDirect.every((c) => c === 'not_admin'), 'moderator: the server refuses the status, a dry run and the switch', modDirect);
  check(!DB.enabled && !DB.audit.length, 'and nothing changed');
  await p.context().close();

  /* ---------- 3. An admin: what the tab shows ---------- */
  signedIn('u-admin');
  p = await mk({ uid: 'u-admin' });
  await p.goto(ADMIN);
  await p.waitForSelector('.anav');
  const tabs = await p.locator('.anav [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));
  check(tabs.indexOf('retention') > tabs.indexOf('content') && tabs.indexOf('retention') === tabs.indexOf('audit') - 1, 'admin: a Retention tab with the operations tabs, after Content status and before the audit log', tabs);
  await openTab(p);
  check(/^Off: counting only$/.test((await text(p, '#rt-state')).trim()), 'the switch shows off: counting only');
  let t = await text(p, '#rt-switch');
  check(/only counts what it would delete/.test(t) && /decision D10/.test(t) && /Never \(off since the start\)/.test(t), 'it says what off means, and that it waits for D10', t);
  check(/Every night at 03:23 UTC/.test(await text(p, '#rt-schedule')), 'the nightly pg_cron job is shown');
  check(/a dry run from the nightly schedule or the SQL editor: 125 rows would go/.test(await text(p, '#rt-last')), 'the last run: last night\'s dry run and its total', await text(p, '#rt-last'));
  const rowText = async (item) => p.locator(`#rt-items tr[data-item="${item}"]`).innerText();
  t = await rowText('pilot_surveys');
  check(/12 months/.test(t) && /Assumption/.test(t) && /public\.pilot_survey_responses/.test(t) && /\b3\b/.test(t) && /P140/.test(t), 'an item: its period, the assumption flag, its table, the dry run\'s count and where the period comes from', t);
  t = await rowText('household_invites');
  check(/To be confirmed \(off\)/.test(t) && /–/.test(t), 'an item to be confirmed shows off, with no count', t);
  t = await rowText('backer_emails_redeemed');
  check(/30 days/.test(t) && !/Assumption/.test(t), 'a period the privacy notice states is not marked as an assumption', t);
  const perT = await p.locator('#rt-tables tbody tr').evaluateAll((n) => n.map((r) => [...r.children].map((c) => c.innerText.trim()).join('|')));
  check(perT.join(';') === 'public.analytics_events|120|0;public.pilot_survey_responses|3|0;public.backers|0|2', 'per table: rows deleted and rows with a field cleared, largest first', perT);
  check(await p.locator('#rt-runs li').count() === 1, 'the recent runs');
  check(await p.locator('[data-act="rt-on"]').count() === 1 && await p.locator('[data-act="rt-off"]').count() === 0, 'while off: a Turn on button, no Turn off');
  check(!DB.audit.length, 'looking at the tab is not recorded (counts only)');
  await shot(p, '1-retention-off.png');

  /* ---------- 4. A dry run ---------- */
  let okd = await act(p, '[data-act="rt-dry"]', {});
  check(!okd && !audits('retention_dry_run').length, 'a dry run needs a reason');
  DB.due.push(['pilot_surveys', 'public.pilot_survey_responses', 'delete', 1]);   /* one more is due today */
  okd = await act(p, '[data-act="rt-dry"]', { reason: 'Figures for the D10 meeting' });
  await until(p, () => /Dry run done/.test((document.getElementById('amsg') || {}).textContent || ''));
  check(okd && audits('retention_dry_run').length === 1 && audits('retention_dry_run')[0].reason === 'Figures for the D10 meeting', 'the dry run runs, with the reason in the audit log');
  check(/\b4\b/.test(await rowText('pilot_surveys')) && /from the admin console: 126 rows would go/.test(await text(p, '#rt-last')), 'the counts and the last run are updated', await text(p, '#rt-last'));
  check(!DB.enabled && DB.due.length === 4, 'and nothing was deleted');

  /* ---------- 5. Turning it on: ENABLE and a reason ---------- */
  await p.click('[data-act="rt-on"]');
  await p.waitForSelector('#dlg[open]');
  t = await text(p, '#dlg');
  check(/deleted for good/.test(t) && /decision D10/.test(t) && /Type ENABLE to confirm/.test(t), 'the dialog says what turning on does, that it waits for D10, and asks for ENABLE', t);
  check(await p.locator('#dlg-ok').isDisabled(), 'Turn on is disabled at first');
  await p.fill('#dlg-reason', 'Owner agreed the periods on 15 January');
  check(await p.locator('#dlg-ok').isDisabled(), 'and still with a reason but no word');
  await p.fill('#dlg-confirm', 'enable');
  check(await p.locator('#dlg-ok').isDisabled(), 'or with the word in lower case');
  await p.fill('#dlg-reason', '');
  await p.fill('#dlg-confirm', 'ENABLE');
  check(await p.locator('#dlg-ok').isDisabled(), 'or with the word but no reason');
  await p.click('#dlg-cancel');
  check(!DB.enabled && !audits('retention_enabled').length, 'cancelled: still off, nothing recorded');
  const direct = await p.evaluate(async () => (await window.TRAdmin.API.rpc('admin_retention_switch', { p_on: true, p_reason: 'Sneaking past the dialog', p_confirm: 'yes' })).error.code);
  check(direct === 'confirm_required' && !DB.enabled, 'the server refuses it too without ENABLE', direct);
  okd = await act(p, '[data-act="rt-on"]', { reason: 'Owner agreed the periods on 15 January (D10)', confirm: 'ENABLE' });
  await until(p, () => /On: deleting/.test((document.getElementById('rt-state') || {}).textContent || ''));
  check(okd && DB.enabled && audits('retention_enabled').length === 1 && audits('retention_enabled')[0].reason === 'Owner agreed the periods on 15 January (D10)',
    'turned on with ENABLE and the reason in the audit log');
  t = await text(p, '#rt-switch');
  check(/deleted for good/.test(t) && /ada@example\.test/.test(t) && /Owner agreed the periods on 15 January \(D10\)/.test(t), 'the tab says it is on, with who and why', t);
  check(await p.locator('[data-act="rt-off"]').count() === 1 && await p.locator('[data-act="rt-on"]').count() === 0, 'now a Turn off button');
  check(DB.due.length === 4, 'turning it on deletes nothing by itself (the nightly run does)');
  await shot(p, '2-retention-on.png');

  /* ---------- 6. Turning it off: a reason is enough ---------- */
  okd = await act(p, '[data-act="rt-off"]', {});
  check(!okd && DB.enabled, 'turning off needs a reason');
  check(await p.locator('#dlg-confirm').count() === 0, 'but no typed word');
  okd = await act(p, '[data-act="rt-off"]', { reason: 'Paused while we check the backups' });
  await until(p, () => /Off: counting only/.test((document.getElementById('rt-state') || {}).textContent || ''));
  check(okd && !DB.enabled && audits('retention_disabled')[0].reason === 'Paused while we check the backups', 'turned off, recorded');

  /* ---------- 7. Keyboard only ---------- */
  await p.focus('[data-act="rt-dry"]');
  await p.keyboard.press('Enter');
  await p.waitForSelector('#dlg[open]');
  check(await p.evaluate(() => document.activeElement && document.activeElement.id === 'dlg-reason'), 'from the keyboard: the dialog opens with the reason box focused');
  await p.keyboard.type('Keyboard check');
  await p.keyboard.press('Tab');
  check(await p.evaluate(() => document.activeElement && document.activeElement.id === 'dlg-ok'), 'Tab reaches the button');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('#dlg').open);
  check(audits('retention_dry_run').length === 1, 'Escape closes it without running anything');
  check(!writes.length && !outside.length, 'nothing is written anywhere but the database calls, and no other site is contacted', writes.concat(outside));
  await p.context().close();

  /* ---------- 8. 320 px, dark ---------- */
  p = await mk({ uid: 'u-admin', width: 320, scheme: 'dark' });
  await p.goto(ADMIN + '#retention');
  await p.waitForSelector('#rt-switch');
  const wide = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(!wide, '320 px: the page does not scroll sideways (tables scroll on their own)');
  const reach = await p.evaluate(() => [...document.querySelectorAll('#rt-items, #rt-tables')].every((t) => t.scrollWidth <= t.clientWidth + 1 || t.closest('[tabindex="0"]') || t.getAttribute('tabindex') === '0'));
  check(reach, '320 px: a table that scrolls can be reached by keyboard');
  await shot(p, '3-retention-320-dark.png');
  await p.context().close();

  /* ---------- 9. pg_cron missing; 0045 not run ---------- */
  DB.pgCron = false;
  p = await mk({ uid: 'u-admin' });
  await p.goto(ADMIN + '#retention');
  await p.waitForSelector('#rt-schedule');
  check(/pg_cron is not installed/.test(await text(p, '#rt-schedule')) && /retention_schedule\(\)/.test(await text(p, '#rt-schedule')), 'without pg_cron the tab says how to schedule it');
  DB.setUp = false;
  await p.click('[data-act="rt-reload"]');
  await until(p, () => /0045_retention_schedule\.sql/.test((document.getElementById('tab-retention') || {}).innerText || ''));
  check(/Run supabase\/migrations\/0045_retention_schedule\.sql/.test(await text(p, '#tab-retention')), 'before 0045 is run, the tab says which migration to run');
  await p.context().close();

  await b.close(); server.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('All retention tab checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
