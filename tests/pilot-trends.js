/* Pilot trends: the Trends section of the admin console's Pilot tab (www/js/admin/pilot-trends.js, the pilot flag;
   supabase/migrations/0046_pilot_trends.sql; docs/pilot-trends.md), with a stand-in database and stand-in snapshots.
   The stand-in answers admin_pilot_snapshots, admin_take_pilot_snapshot and admin_pilot_snapshot_export the way 0046
   does, in small (admins only, a reason for taking one, one row per ISO week and group, the audit log); the real rules
   are checked in supabase/tests/pilot_snapshots_check.sql.
   Covers: the helpers without a browser (changes with their sign, last week, the CSVs counts-only and formula-safe,
   the line chart's text alternative, a marker shape and dash per line); the flag off (no Pilot tab, the module never
   fetched, nothing asked of the database); a moderator (no tab, the server refuses); an admin sees each group's week
   by week table with changes and a "Now" row against last week, a line chart per group with a legend and end labels,
   all groups with the day-1 and day-7 return and feedback per week as bars; "Take snapshot now" needs a reason, is
   recorded, and taking it twice in a week keeps one row per group; the trends CSV (counts only, logged); the weekly
   report's CSV with this week against last week; no snapshots yet; 0046 not run (the rest of the tab still works);
   keyboard only; 320 px dark without sideways scrolling; and nothing contacts another site.
   Run with: NODE_PATH=$(npm root -g) node tests/pilot-trends.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path');
/* The brand's colours as the browser reports them (www/brand.json), so a palette change needs no edit here. */
const BRAND_C = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'www', 'brand.json'), 'utf8')).colours;
const rgb = (h) => 'rgb(' + [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', ') + ')';
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'pilot-trends');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const served = [];
const server = http.createServer((req, res) => {
  served.push(req.url);
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5271, URL = `http://localhost:${PORT}/`, ADMIN = URL + 'admin/';
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const ACCOUNTS = (c) => c.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const CONFIG_ON = ACCOUNTS(CONFIG.replace('pilot: false', 'pilot: true'));
const CONFIG_OFF = ACCOUNTS(CONFIG);

/* ---------- The stand-in database ---------- */
/* The ISO week's Monday (UTC) n weeks back, as YYYY-MM-DD. */
const monday = (n) => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7 * n); return d.toISOString().slice(0, 10); };
const W0 = monday(0), W1 = monday(1), W2 = monday(2);
const BAD = '=HYPERLINK("https://bad.example")';
const COHORTS = [{ id: 'k-1', label: 'Edinburgh rescue cohort' }, { id: 'k-2', label: BAD }];
const C = (joined, started, finished, test, feedback, entry, exit) => ({ joined, with_progress: joined, trial_started: started, trial_finished: finished, lesson_any: joined, lessons_all: finished,
  test_passed: test, certificate: test, feedback, rated: feedback, survey_entry: entry, survey_exit: exit, survey_both: exit });
const SUMS = ['joined', 'with_progress', 'trial_started', 'trial_finished', 'lesson_any', 'lessons_all', 'test_passed', 'certificate', 'feedback', 'rated', 'survey_entry', 'survey_exit', 'survey_both'];
const all = (rows, extra) => Object.assign(Object.fromEntries(SUMS.map((m) => [m, rows.reduce((a, r) => a + (r[m] || 0), 0)])), extra);
const NOW = { 'k-1': C(12, 9, 6, 5, 7, 9, 2), 'k-2': C(2, 0, 0, 0, 0, 1, 0) };
NOW.all = all([NOW['k-1'], NOW['k-2']], { feedback_no_group: 1, installs_7_days: 21, return_cohort: 16, return_d1_eligible: 15, return_d1: 12, return_d7_eligible: 12, return_d7: 8 });
const SNAP = (week, cohort_id, counts, via = 'database') => ({ week, cohort_id, taken_on: new Date(Date.parse(week) + 6 * 864e5).toISOString().slice(0, 10), via, counts });
const W2K1 = C(6, 2, 0, 0, 2, 4, 0), W1K1 = C(9, 5, 2, 1, 5, 7, 0), W1K2 = C(1, 0, 0, 0, 0, 0, 0);
const START = [
  SNAP(W2, 'k-1', W2K1), SNAP(W2, null, all([W2K1], { feedback_no_group: 0, installs_7_days: 8, return_cohort: 8, return_d1_eligible: 7, return_d1: 6, return_d7_eligible: 3, return_d7: 2 })),
  SNAP(W1, 'k-1', W1K1), SNAP(W1, 'k-2', W1K2), SNAP(W1, null, all([W1K1, W1K2], { feedback_no_group: 1, installs_7_days: 14, return_cohort: 13, return_d1_eligible: 12, return_d1: 10, return_d7_eligible: 8, return_d7: 5 }))
];
const DB = {
  users: [{ id: 'u-admin', email: 'ada@example.test', role: 'admin' }, { id: 'u-mod', email: 'mo@example.test', role: 'moderator' }],
  sessions: {}, snapshots: START.map((s) => JSON.parse(JSON.stringify(s))), setUp: true, pgCron: true, scheduled: true, audit: [], calls: []
};
const REPORT = () => ({
  generated_at: new Date().toISOString(),
  cohorts: COHORTS.map((k) => Object.assign({ id: k.id, label: k.label, created_at: W2 + 'T09:00:00Z', joined_7_days: 3, avg_rating: 4, feedback_7_days: 2, codes: 15, codes_open: 3,
    last_stop: [1, 0, 2, 3, 1, 1, 0, 2, 0, 1, 1], weeks: [] }, NOW[k.id])),
  no_cohort_feedback: { feedback: 1, avg_rating: 2, feedback_7_days: 1 },
  usage_7_days: { installs: 21, joined: 5, feedback_opened: 9, feedback_sent: 4 }
});
class Fail extends Error {}
const raise = (code) => { throw new Fail(code); };
const user = (uid) => DB.users.find((u) => u.id === uid);
function need(uid, min, reason) {
  if (!uid) raise('not_signed_in');
  const r = (user(uid) || {}).role;
  if (!r || (min === 'admin' && r !== 'admin')) raise('not_admin');
  if (reason !== undefined && String(reason || '').trim().length < 3) raise('reason_required');
}
const log = (uid, action, target, reason, detail) => DB.audit.push({ actor_email: user(uid).email, action, target_id: target, reason, detail });
const order = (s) => [s.week, s.cohort_id == null ? 'zz' : String(COHORTS.findIndex((k) => k.id === s.cohort_id))].join('|');
const RPC = {
  my_admin_role: (uid) => (user(uid) || {}).role || null,
  admin_dashboard: (uid) => { need(uid, 'moderator'); return { signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: {} }; },
  admin_pilot_report: (uid) => { need(uid, 'admin'); return REPORT(); },
  admin_pilot_codes: (uid) => { need(uid, 'admin'); return []; },
  admin_pilot_feedback: (uid) => { need(uid, 'admin'); return []; },
  admin_pilot_export: (uid, a) => { need(uid, 'admin'); log(uid, 'export_pilot_csv', 'pilot_csv', 'Pilot report counts (aggregates only)', { rows: a.p_rows }); return null; },
  admin_pilot_snapshots: (uid) => {
    need(uid, 'admin');
    return { generated_at: new Date().toISOString(), week: W0, pg_cron: DB.pgCron, scheduled: DB.pgCron && DB.scheduled, cohorts: COHORTS,
      current: [{ cohort_id: 'k-1', counts: NOW['k-1'] }, { cohort_id: 'k-2', counts: NOW['k-2'] }, { cohort_id: null, counts: NOW.all }],
      snapshots: DB.snapshots.slice().sort((a, b) => order(a).localeCompare(order(b))) };
  },
  admin_take_pilot_snapshot: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    for (const k of ['k-1', 'k-2', null]) {
      const i = DB.snapshots.findIndex((s) => s.week === W0 && s.cohort_id === k), row = SNAP(W0, k, NOW[k || 'all'], 'admin');
      row.taken_on = new Date().toISOString().slice(0, 10);
      if (i >= 0) DB.snapshots[i] = row; else DB.snapshots.push(row);   /* one row per ISO week and group */
    }
    log(uid, 'pilot_snapshot_taken', W0, a.p_reason, { rows: 3 });
    return { week: W0, rows: 3 };
  },
  admin_pilot_snapshot_export: (uid, a) => { need(uid, 'admin'); if (!(a.p_rows >= 0)) raise('invalid_input'); log(uid, 'export_pilot_trends_csv', 'pilot_trends_csv', 'Pilot weekly snapshots (counts only)', { rows: a.p_rows }); return null; }
};
const TOKENS = {};
function rpc(name, auth, args) {
  DB.calls.push(name);
  const uid = TOKENS[String(auth || '').replace(/^Bearer /, '')];
  if (!uid) return { status: 401, body: { code: 'PGRST301', message: 'JWT expired' } };
  if (!RPC[name] || (!DB.setUp && /snapshot/.test(name))) return { status: 404, body: { code: 'PGRST202', message: 'Could not find the function public.' + name + ' without parameters in the schema cache' } };
  try { return { status: 200, body: RPC[name](uid, args) }; } catch (e) { if (e instanceof Fail) return { status: 400, body: { code: 'P0001', message: e.message } }; throw e; }
}
const STUB = `(function () {
  var uid = window.__uid || "", u = null, subs = [];
  window.TRCloud = {
    enabled: true,
    init: function () { return window.__backend(uid).then(function (r) { u = r.user; return { ok: true, user: u }; }); },
    user: function () { return u; },
    onChange: function (f) { subs.push(f); return function () {}; },
    signIn: function () { return Promise.resolve({ ok: true }); },
    verifyCode: function () { return Promise.resolve({ ok: false, error: { code: "invalid_code", message: "That code is not right." } }); },
    signOut: function () { u = null; subs.forEach(function (f) { f(null, "SIGNED_OUT"); }); return Promise.resolve({ ok: true }); },
    accessToken: function () { return u ? Promise.resolve({ ok: true, token: "tok-" + u.id }) : Promise.resolve({ ok: false, error: { code: "signed_out", message: "Please sign in." } }); }
  };
})();`;
const signedIn = (uid) => { DB.sessions[uid] = { id: uid, email: user(uid).email }; TOKENS['tok-' + uid] = uid; };

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const M = await import(pathToFileURL(path.join(ROOT, 'js', 'admin', 'pilot-trends.js')).href);
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const outside = [], writes = [];
  const mk = async ({ uid = '', config = CONFIG_ON, width = 1366, scheme = 'light' } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 900 }, timezoneId: 'Europe/London', locale: 'en-GB', colorScheme: scheme, acceptDownloads: true });
    await ctx.addInitScript((x) => { window.__uid = x; }, uid);
    await ctx.exposeFunction('__backend', (who) => ({ ok: true, user: DB.sessions[who] || null }));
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
  const rowCells = (p, sel) => p.locator(sel).evaluateAll((rows) => rows.map((r) => [...r.children].map((c) => c.innerText.replace(/\s+/g, ' ').trim())));
  const openPilot = async (p) => { await p.goto(ADMIN + '#pilot'); await p.waitForSelector('#pi-trends'); };
  const readCsv = async (p, sel) => { const [dl] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); return fs.readFileSync(await dl.path(), 'utf8'); };

  /* ---------- 0. The helpers, without a browser ---------- */
  check(M.signed(3) === '+3' && M.signed(-2) === '−2' && M.signed(0) === '0' && M.signed(null) === '', 'a change reads with its sign (+3, −2, 0): the sign carries it, not a colour');
  const D = RPC.admin_pilot_snapshots('u-admin');
  check(M.lastWeek(D) === W1 && M.lastWeek(Object.assign({}, D, { snapshots: D.snapshots.filter((s) => s.week === W2) })) === W2 && M.lastWeek(Object.assign({}, D, { snapshots: [] })) === null,
    'last week is the latest week before this one that has a snapshot (none: no comparison)');
  check(JSON.stringify(M.groupKeys(D)) === '["k-1","k-2","all"]', 'groups in the report\'s order, then all groups');
  check(JSON.stringify(M.series(D, 'k-1').map((s) => s.week)) === JSON.stringify([W2, W1]), 'a group\'s weeks, oldest first');
  check(JSON.stringify(M.weeklyNew([{ week: 'a', counts: { f: 2 } }, { week: 'b', counts: { f: 5 } }, { week: 'c', counts: { f: 5 } }], 'f').map((w) => w.value)) === '[2,3,0]', 'feedback each week: the change in the running total');
  const tc = M.trendsCsv(D);
  check(/^\uFEFF"week","group","measure","value"\r\n/.test(tc.text) && tc.rows === tc.text.trim().split('\r\n').length - 1, 'the trends CSV: week, group, measure, value');
  check(new RegExp(`"${W1}","Edinburgh rescue cohort","joined","9"`).test(tc.text) && new RegExp(`"${W2}","All groups","return_d1","6"`).test(tc.text), 'with every group\'s counts and all groups\' return figures');
  check(/"'=HYPERLINK/.test(tc.text) && !/"=HYPERLINK/.test(tc.text), 'a group name that could run as a spreadsheet formula is made safe');
  check(tc.text.split('\r\n').slice(1).filter(Boolean).every((l) => /^"\d{4}-\d{2}-\d{2}","[^"]*(""[^"]*)*","[a-z0-9_]+","\d+"$/.test(l)), 'every row is a week, a group, a measure name and a whole number: counts only');
  const dr = M.weeklyDeltaRows(D);
  check(dr[0].join() === ['vs_last_week', 'last_week', '', W1].join() && dr.some((r) => r.join() === 'change_vs_last_week,joined,Edinburgh rescue cohort,3') && dr.some((r) => r.join() === 'last_week,joined,Edinburgh rescue cohort,9')
    && dr.some((r) => r.join() === 'change_vs_last_week,return_d1,All groups,2'), 'this week against last week: last week\'s counts and the change, per group and for all groups', dr.slice(0, 4));
  check(!M.weeklyDeltaRows(Object.assign({}, D, { snapshots: [] })).length && !M.weeklyDeltaRows(null).length && !M.weeklyDeltaRows([]).length, 'nothing to compare when there is no earlier week, or no snapshots at all');
  const svg = M.lineSvg('t', 'Test chart', [W2, W1, W0], [{ label: 'Joined', values: [1, 2, 3] }, { label: 'Started', values: [0, 1, 2] }, { label: 'Finished', values: [0, 0, 1] }, { label: 'Passed', values: [0, 0, 0] }]);
  check(/role="img"/.test(svg) && /aria-labelledby="t-t t-d"/.test(svg) && /<desc id="t-d">Joined: 1, 2, 3; Started: 0, 1, 2/.test(svg), 'the line chart is an image named by its title and a description with every value');
  check(/<circle class="pitr-pt pitr-s0"/.test(svg) && /<rect class="pitr-pt pitr-s1"/.test(svg) && (svg.match(/<polygon class="pitr-pt pitr-s2"/g) || []).length >= 3 && /<polygon class="pitr-pt pitr-s3"/.test(svg)
    && /pitr-s1" stroke-dasharray="7 4"/.test(svg) && /pitr-s2" stroke-dasharray="2 4"/.test(svg), 'each line has its own marker shape and dash pattern (colour is never the only cue)');
  check((svg.match(/class="ilab pitr-end"/g) || []).length === 4 && (svg.match(/<title>/g) || []).length === 12, 'every line is labelled at its end, every point has a hover title');

  /* ---------- 1. The flag off ---------- */
  signedIn('u-admin'); signedIn('u-mod');
  let p = await mk({ uid: 'u-admin', config: CONFIG_OFF });
  await p.goto(ADMIN);
  await p.waitForSelector('.anav');
  check(await p.locator('.anav [data-tab="pilot"]').count() === 0, 'flag off: no Pilot tab');
  check(!served.some((u) => /pilot-trends/.test(u)) && !DB.calls.some((n) => /snapshot/.test(n)), 'flag off: the Trends code is never fetched and nothing is asked of the database');
  await p.context().close();
  p = await mk({ config: CONFIG_ON });   /* the app, with the flag on, signed out */
  const before = served.length;
  await p.goto(URL);
  await p.waitForSelector('#app');
  check(!served.slice(before).some((u) => /admin\/|pilot-trends/.test(u)), 'and the app never loads it (nor anything of the admin console)', served.slice(before).filter((u) => /admin/.test(u)));
  await p.context().close();

  /* ---------- 2. A moderator ---------- */
  p = await mk({ uid: 'u-mod' });
  await p.goto(ADMIN + '#pilot');
  await p.waitForSelector('.anav');
  check(await p.locator('.anav [data-tab="pilot"]').count() === 0 && !served.some((u) => /pilot-trends/.test(u)), 'moderator: no Pilot tab, and the Trends code is not fetched');
  const modDirect = await p.evaluate(async () => {
    const A = window.TRAdmin.API;
    return [(await A.rpc('admin_pilot_snapshots', {})).error.code, (await A.rpc('admin_take_pilot_snapshot', { p_reason: 'curious about it' })).error.code, (await A.rpc('admin_pilot_snapshot_export', { p_rows: 1 })).error.code];
  });
  check(modDirect.every((c) => c === 'not_admin') && !audits('pilot_snapshot_taken').length, 'moderator: the server refuses the snapshots, taking one and the export', modDirect);
  await p.context().close();

  /* ---------- 3. An admin: what the section shows ---------- */
  p = await mk({ uid: 'u-admin' });
  await openPilot(p);
  check(served.some((u) => /pilot-trends\.js/.test(u)), 'the Trends code is fetched when the Pilot tab opens');
  const order3 = await p.evaluate(() => [...document.querySelectorAll('#tab-pilot .card, #view .card, .card')].map((c) => c.id || (c.querySelector('h3') || {}).id || '').filter(Boolean));
  check(order3.indexOf('pi-trends') > -1 && order3.indexOf('pi-trends') < order3.indexOf('pi-usage'), 'a Trends card after the week-by-week table, before the usage statistics', order3);
  check(/scheduled for Sunday nights \(21:47 UTC\)/.test(await text(p, '#pi-tr-sched')), 'it says the weekly snapshot is scheduled');
  check(/2 week\(s\) saved, the latest taken on \d{1,2} \w{3} \d{4}\./.test(await text(p, '#pi-tr-summary')), 'how many weeks are saved, and the day the latest was taken (a date, never a time)');
  check(D.snapshots.every((s) => !('taken_at' in s)), 'the stand-in, like the database, gives each snapshot\'s day only');
  const heads = await p.locator('#pi-trends h4').allTextContents();
  check(heads.join('|') === `Edinburgh rescue cohort|${BAD}|All groups`, 'one block per group, then all groups (a group name shown as text)', heads);
  const t0 = await rowCells(p, '#pi-tr-0-table tbody tr');
  check(t0.length === 3 && t0[0][1] === '6' && t0[1][1] === '9 +3' && t0[1][2] === '5 +3' && t0[1][4] === '1 +1' && t0[1][5] === '5 +3', 'week by week: joined, started, finished, passed, feedback, surveys, each with its change from the week before', t0);
  check(/^Now \(not saved\)$/.test(t0[2][0]) && t0[2][1] === '12 +3' && t0[2][3] === '6 +4' && t0[2][7] === '2 +2', 'and a "Now" row against last week', t0[2]);
  const th = await p.locator('#pi-tr-0-table thead th').allInnerTexts();
  check(th.join('|') === 'Week of|Joined|Started the trial|Finished the trial|Passed the test|Feedback|Entry survey|Exit survey', 'the columns', th);
  const t1 = await rowCells(p, '#pi-tr-1-table tbody tr');
  check(t1.length === 2 && t1[0][1] === '1' && t1[1][1] === '2 +1', 'a group that started last week has one week and Now', t1);
  check(await p.locator('#pi-tr-0-chart svg[role="img"] desc').count() === 1 && /Joined: 6, 9; Started the trial: 2, 5; Finished the trial: 0, 2; Passed the test: 0, 1/.test(await p.locator('#pi-tr-0-chart desc').textContent()),
    'each group has a line chart whose description reads out every value');
  check(await p.locator('#pi-tr-0-chart .pitr-legend li').count() === 4 && await p.locator('#pi-tr-0-chart .pitr-end').count() === 4, 'with a legend (shape and dash, not colour alone) and a label at the end of each line');
  const ret = await rowCells(p, '#pi-tr-return tbody tr');
  check(ret.length === 3 && ret[0][1] === '6 of 7 86%' && ret[1][2] === '5 of 8 63%' && ret[2][1] === '12 of 15 80%' && ret[2][3] === '21', 'all groups: day-1 and day-7 return as Insights counts them, week by week and now', ret);
  check(/Day 1: 86%, 83%; Day 7: 67%, 63%/.test(await p.locator('#pi-tr-return-chart desc').textContent()), 'with its own chart in percent');
  const fbRows = await p.locator('#pi-tr-fb-chart-table tbody tr').evaluateAll((r) => r.map((x) => [...x.children].map((c) => c.textContent.trim()).filter(Boolean).join(' ')));
  check(fbRows.length === 2 && / 2$/.test(fbRows[0]) && / 4$/.test(fbRows[1]), 'feedback received each week as bars, with a table', fbRows);
  check(await p.locator('#pi-trends svg:not([role="img"]):not([aria-hidden="true"])').count() === 0, 'every drawing is an image with a name, or hidden from screen readers (the legend swatches)');
  const colours = await p.evaluate(() => ['pitr-s0', 'pitr-s1', 'pitr-s2', 'pitr-s3'].map((c) => getComputedStyle(document.querySelector('#pi-tr-0-chart path.' + c)).stroke));
  check(new Set(colours).size === 4, 'the four lines have four colours too', colours);
  check(!DB.audit.length, 'looking at the trends is not recorded (counts only)');
  await shot(p, '1-trends.png');

  /* ---------- 4. The weekly report's CSV: this week against last week ---------- */
  const rep = await readCsv(p, '#pi-csv');
  check(new RegExp(`"vs_last_week","last_week","","${W1}"`).test(rep) && /"change_vs_last_week","joined","Edinburgh rescue cohort","3"/.test(rep) && /"last_week","joined","Edinburgh rescue cohort","9"/.test(rep)
    && /"change_vs_last_week","test_passed","Edinburgh rescue cohort","4"/.test(rep) && /"change_vs_last_week","return_d7","All groups","3"/.test(rep), 'the weekly report\'s CSV has last week\'s counts and this week\'s change', rep.slice(0, 200));
  check(/"cohort","joined","Edinburgh rescue cohort","12"/.test(rep) && /"'=HYPERLINK/.test(rep) && !/"=HYPERLINK/.test(rep) && !/@/.test(rep), 'and still the report\'s counts, formula-safe, with no emails');
  check(audits('export_pilot_csv').length === 1 && audits('export_pilot_csv')[0].detail.rows === rep.trim().split('\r\n').length - 1, 'its download is recorded with every row counted');

  /* ---------- 5. The trends CSV ---------- */
  const tcsv = await readCsv(p, '#pi-tr-csv');
  check(/^\uFEFF"week","group","measure","value"\r\n/.test(tcsv) && new RegExp(`"${W2}","Edinburgh rescue cohort","feedback","2"`).test(tcsv) && /"'=HYPERLINK/.test(tcsv), 'Download trends CSV: every snapshot, counts only, formula-safe');
  check(audits('export_pilot_trends_csv').length === 1 && audits('export_pilot_trends_csv')[0].detail.rows === tcsv.trim().split('\r\n').length - 1, 'recorded in the audit log with its row count');
  check(/recorded in the audit log/.test(await text(p, '#amsg')), 'and the admin is told so');

  /* ---------- 6. Take snapshot now ---------- */
  await p.click('#pi-tr-take');
  await p.waitForSelector('#dlg[open]');
  check(/replaces this week's snapshot/.test(await text(p, '#dlg')) && await p.locator('#dlg-ok').isDisabled(), 'the dialog says what it does, and needs a reason');
  await p.click('#dlg-cancel');
  check(!audits('pilot_snapshot_taken').length && !DB.snapshots.some((s) => s.week === W0), 'cancelled: nothing taken');
  const direct = await p.evaluate(async () => (await window.TRAdmin.API.rpc('admin_take_pilot_snapshot', { p_reason: '' })).error.code);
  check(direct === 'reason_required', 'the server refuses it too without a reason', direct);
  await p.click('#pi-tr-take'); await p.waitForSelector('#dlg[open]');
  await p.fill('#dlg-reason', 'Before the Tuesday pilot call');
  await p.click('#dlg-ok');
  await until(p, () => document.querySelectorAll('#pi-tr-0-table tbody tr').length === 4);
  check(audits('pilot_snapshot_taken').length === 1 && audits('pilot_snapshot_taken')[0].reason === 'Before the Tuesday pilot call', 'taken, with the reason in the audit log');
  check(/Saved this week's snapshot \(3 row\(s\)\)/.test(await text(p, '#amsg')), 'and the admin is told how many rows were saved');
  let t0b = await rowCells(p, '#pi-tr-0-table tbody tr');
  check(t0b[2][1] === '12 +3' && /^Now/.test(t0b[3][0]) && t0b[3][1] === '12 +3', 'this week now has its own row; "Now" is still compared with last week', t0b);
  await p.click('#pi-tr-take'); await p.waitForSelector('#dlg[open]');
  await p.fill('#dlg-reason', 'Again, after a late joiner');
  await p.click('#dlg-ok');
  await until(p, () => /Saved this week's snapshot/.test((document.getElementById('amsg') || {}).textContent || '') && document.querySelectorAll('#dlg[open]').length === 0);
  await p.waitForTimeout(200);
  check(DB.snapshots.filter((s) => s.week === W0).length === 3 && await p.locator('#pi-tr-0-table tbody tr').count() === 4, 'taking it again the same week keeps one row per group (it replaces the week\'s)');

  /* ---------- 7. Keyboard only ---------- */
  await p.focus('#pi-tr-take');
  await p.keyboard.press('Enter');
  await p.waitForSelector('#dlg[open]');
  check(await p.evaluate(() => document.activeElement && document.activeElement.id === 'dlg-reason'), 'from the keyboard: the dialog opens with the reason box focused');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('#dlg').open);
  check(audits('pilot_snapshot_taken').length === 2, 'Escape closes it without taking anything');
  check(!writes.length && !outside.length, 'nothing is written anywhere but the database calls, and no other site is contacted', writes.concat(outside));
  await p.context().close();

  /* ---------- 8. 320 px, dark ---------- */
  p = await mk({ uid: 'u-admin', width: 320, scheme: 'dark' });
  await openPilot(p);
  check(!(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), '320 px: the page does not scroll sideways (tables scroll in their own area, charts shrink)');
  await p.waitForTimeout(100);
  const unreachable = await p.evaluate(() => [...document.querySelectorAll('#pi-trends .ascroll, #pi-trends .atable')].filter((t) => t.scrollWidth > t.clientWidth + 1 && t.getAttribute('tabindex') !== '0').map((t) => t.id || t.className));
  check(!unreachable.length, '320 px: every table that scrolls can be reached by keyboard', unreachable);
  const dark = await p.evaluate(() => ['pitr-s0', 'pitr-s2', 'pitr-s3'].map((c) => getComputedStyle(document.querySelector('#pi-tr-0-chart path.' + c)).stroke));
  check(dark[0] === rgb(BRAND_C.dark.ink) && dark[1] === rgb(BRAND_C.dark.sun) && dark[2] === 'rgb(138, 180, 255)', 'dark mode: the lines take their light-on-dark colours', dark);
  check(await p.evaluate(() => document.getAnimations().length === 0), 'nothing animates');
  await shot(p, '2-trends-320-dark.png');
  await p.context().close();

  /* ---------- 9. No snapshots yet; no pg_cron; 0046 not run ---------- */
  DB.snapshots = []; DB.pgCron = false;
  p = await mk({ uid: 'u-admin' });
  await openPilot(p);
  check(/No snapshots yet/.test(await text(p, '#pi-tr-none')) && await p.locator('#pi-tr-take').count() === 1 && await p.locator('#pi-tr-csv').count() === 0, 'no snapshots yet: it says so, offers Take snapshot now, and no trends CSV');
  check(/pg_cron is not installed/.test(await text(p, '#pi-tr-sched')), 'without pg_cron it says nothing takes a snapshot on its own');
  const repNone = await readCsv(p, '#pi-csv');
  check(!/vs_last_week|change_vs_last_week/.test(repNone), 'and the weekly report\'s CSV has no comparison');
  await p.context().close();
  DB.setUp = false;
  p = await mk({ uid: 'u-admin' });
  await openPilot(p);
  check(/not set up on the database yet/.test(await text(p, '#pi-tr-missing')) && /0046/.test(await text(p, '#pi-tr-missing')) && await p.locator('#pi-tr-take').count() === 0, 'before 0046 is run, the section says which migration to run');
  await p.waitForSelector('#pi-feedback');
  check(/^12/.test((await rowCells(p, '#pi-cohorts tbody tr'))[0][1]) && !(await p.locator('#pi-error').count()), 'and the rest of the Pilot tab works as before');
  await p.context().close();

  await b.close(); server.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('\nAll pilot trends checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
