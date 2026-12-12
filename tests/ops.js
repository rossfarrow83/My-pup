/* The admin console's operations tabs (www/js/admin/ops.js; docs/operations.md), with a stand-in database.
   The stand-in answers the database functions in supabase/migrations/0025_ops.sql in small (roles, reasons, the audit
   log, data requests for admins only); the real rules are tested in supabase/tests/ops_check.sql.
   Covers, for a moderator and an admin: which tabs each sees; the support inbox (what each role sees, assign, status,
   kind, notes, a data request logged by hand with its due date, overdue first, reply templates marked as drafts and
   copied to the clipboard, never sent, and the person's record in People); purchases (lookup needs a reason, passes
   with links to the Stripe and RevenueCat dashboards, Kickstarter rewards, grant and revoke audited, revoke needs
   REVOKE, no refund calls); feature switches (the live file next to config.js and REMOTE_POLICY, refused entries,
   a proposal that breaks the rules, a valid one with its diff and download, remote switches off, a missing file,
   and that nothing is written anywhere); service health (every service "Not set up" when config.js has no
   addresses, then stubbed Workers: working, failing, not https, unset; the app version and deploy time; the queues);
   and content status per area and language (the same counts as scripts/content-review.mjs coverage).
   Run with: NODE_PATH=$(npm root -g) node tests/ops.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'ops');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const DEPLOYED = new Date('2026-12-01T09:30:00Z');
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  const head = { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' };
  if (/version\.js$/.test(f)) head['Last-Modified'] = DEPLOYED.toUTCString();   /* as a static host sends it */
  res.writeHead(200, head); fs.createReadStream(f).pipe(res);
});
const PORT = 5223, URL = `http://localhost:${PORT}/`, ADMIN = URL + 'admin/';
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const CONFIG_ON = CONFIG.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const CONFIG_WORKERS = CONFIG_ON.replace('askUrl: ""', 'askUrl: "https://ask.example.workers.dev/ask"').replace('paymentsUrl: ""', 'paymentsUrl: "https://pay.example.workers.dev"')
  .replace('emailUrl: ""', 'emailUrl: "https://email.example.workers.dev/"').replace('insurerUrl: ""', 'insurerUrl: "http://insurer.example.com"');
const CONFIG_NO_REMOTE = CONFIG_ON.replace('remoteFlagsUrl: "flags.json"', 'remoteFlagsUrl: ""');
const APP_VERSION = /APP_VERSION\s*=\s*"([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, 'js', 'app', 'core', 'version.js'), 'utf8'))[1];
const FLAGS_ON_DISK = fs.readFileSync(path.join(ROOT, 'flags.json'), 'utf8');
/* The live remote switches file, as served: cats on (allowed), meetups on (refused: never on remotely), one seasonal event. */
const LIVE = { about: 'Live switches', flags: { cats: true, meetups: true, seasonEvents: ['fireworks', 'summer'] } };

/* ---------- The stand-in database ---------- */
const H = 3600e3, D = 24 * H, now = Date.now(), ago = (h) => new Date(now - h * H).toISOString();
const DB = {
  sessions: {},
  users: [
    { id: 'u-admin', email: 'admin@trialrun.example', role: 'admin', first_name: 'Ada' },
    { id: 'u-mod', email: 'mod@trialrun.example', role: 'moderator', first_name: 'Mo' },
    { id: 'u-sam', email: 'sam@example.com', role: null, first_name: 'Sam' },
    { id: 'u-alice', email: 'alice@example.com', role: null, first_name: 'Alice' }
  ],
  feedback: [{ id: 'fb-1', user: 'u-alice', cohort: 'Pilot A', rating: 4, text: 'The road map is lovely but the quiz timer is too short.', context: { screen: 'quiz', app_version: '1.0.0', platform: 'web' }, image: false, created_at: ago(30) }],
  concerns: [
    { id: 'c-acc', category: 'account', about: 'Sign-in code', details: 'The sign-in code never arrives in my inbox.', contact_email: 'sam@example.com', reporter: 'u-sam', reference: 'REF00001', status: 'open', created_at: ago(80) },
    { id: 'c-safe', category: 'safeguarding', about: 'A meet-up', details: 'A child came alone to a meet-up.', contact_email: null, reporter: null, reference: 'REF00002', status: 'open', created_at: ago(5) },
    { id: 'c-priv', category: 'privacy', about: null, details: 'What do you keep about me?', contact_email: null, reporter: null, reference: 'REF00003', status: 'open', created_at: ago(10) }
  ],
  items: {},         /* 'source:id' -> { kind, status, assignee, due_at, closed_at, notes } (support_items) */
  manual: [],        /* items logged by hand */
  entitlements: [
    { id: 'ent-1', user: 'u-alice', pass: 'learner', source: 'stripe', source_ref: 'cs_live_1', payment_ref: 'pi_3Abc', market: 'GB', price_variant: null, granted_at: ago(300), revoked_at: null, revoke_reason: null, sandbox: false },
    { id: 'ent-2', user: 'u-alice', pass: 'household', source: 'app_store', source_ref: 'rc_1000000123', payment_ref: null, market: 'GB', price_variant: null, granted_at: ago(200), revoked_at: null, revoke_reason: null, sandbox: false }
  ],
  backers: [{ id: 'bk-1', user: 'u-alice', backer_ref: 'KS-0042', tier: 'founder', founding: true, redeemed_at: ago(100), revoked_at: null, licence_org: null }],
  reports: 2, aiReports: 1, filterReviews: 0, pendingPartners: 3,
  audit: [], calls: []
};
let seq = 0;
const nid = (p) => p + '-' + (++seq);
const user = (uid) => DB.users.find((u) => u.id === uid);
const roleOf = (uid) => (user(uid) || {}).role || null;
class Fail extends Error {}
const raise = (code) => { throw new Fail(code); };
function need(uid, min, reason) {
  if (!uid) raise('not_signed_in');
  const r = roleOf(uid);
  if (!r || (min === 'admin' && r !== 'admin')) raise('not_admin');
  if (reason !== undefined && String(reason || '').trim().length < 3) raise('reason_required');
}
const log = (uid, action, type, target, reason, detail) => DB.audit.push({ id: DB.audit.length + 1, actor_email: user(uid).email, actor_role: roleOf(uid), action, target_type: type, target_id: target, reason, detail: detail || null, created_at: new Date().toISOString() });
const isData = (k) => /^data_/.test(k || '');
const concernKind = (c) => ({ account: 'account', privacy: 'privacy', content: 'content', other: 'general' })[c] || null;
const month = (t) => { const d = new Date(t); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString(); };
/* Every item in the inbox, as admin_support_inbox builds it (before the role and status filters). */
function allItems(uid) {
  const out = [];
  const meta = (key) => { const s = DB.items[key]; return s ? { kind: s.kind, status: s.status, assignee: s.assignee ? user(s.assignee).email : null, mine: s.assignee === uid, due_at: s.due_at, overdue: !!s.due_at && Date.parse(s.due_at) < Date.now() && s.status !== 'closed', closed_at: s.closed_at, notes: s.notes } : {}; };
  for (const f of DB.feedback) out.push(Object.assign({ key: 'feedback:' + f.id, source: 'feedback', source_id: f.id, received_at: f.created_at, subject: 'Pilot feedback', text: f.text, rating: f.rating, cohort: f.cohort, context: f.context, has_picture: f.image, has_person: true, kind: 'general', status: 'new', assignee: null, mine: false, due_at: null, overdue: false, notes: [] }, meta('feedback:' + f.id)));
  for (const c of DB.concerns) {
    if (!concernKind(c.category)) continue;
    out.push(Object.assign({ key: 'concern:' + c.id, source: 'concern', source_id: c.id, received_at: c.created_at, subject: c.about || 'Concern from the support page', text: c.details, category: c.category, reference: c.reference, contact_email: c.contact_email, has_person: !!c.reporter,
      kind: concernKind(c.category), status: c.status === 'open' ? 'new' : 'closed', assignee: null, mine: false, due_at: null, overdue: false, notes: [] }, meta('concern:' + c.id)));
  }
  for (const m of DB.manual) out.push(Object.assign({ key: 'manual:' + m.id, source: 'manual', source_id: m.id, received_at: m.received_at, subject: m.subject, text: m.details, contact_email: m.contact_email, has_person: !!m.contact_email }, meta('manual:' + m.id)));
  return out;
}
function findItem(uid, source, id) {
  const it = allItems(uid).find((x) => x.source === source && x.source_id === id); if (!it) raise('not_found');
  if (roleOf(uid) !== 'admin' && (source === 'feedback' || isData(it.kind))) raise('not_admin');
  return it;
}
function itemRow(uid, source, id) {
  const it = findItem(uid, source, id), key = source + ':' + id;
  return DB.items[key] = DB.items[key] || { kind: it.kind, status: it.status, assignee: null, due_at: null, closed_at: null, notes: [], received_at: it.received_at };
}
function lookupUser(uid, a) {
  const u = DB.users.find((x) => x.email.toLowerCase() === String(a.p_email).trim().toLowerCase());
  log(uid, 'user_lookup', 'user', u ? u.id : 'not_found', a.p_reason, { found: !!u });
  if (!u) return null;
  return { id: u.id, email: u.email, created_at: ago(500), last_sign_in_at: ago(3), is_admin: !!u.role, profile: { first_name: u.first_name, nation: 'sco', plans_when: 'next_month', adult_confirmed: true }, progress_updated_at: ago(3),
    entitlements: DB.entitlements.filter((e) => e.user === u.id).map((e) => Object.assign({}, e, { user: undefined })), certificates: [], partner_staff: [], partner_groups: [], households: 1,
    meetups: { organised: 0, joined: 0, reports_made: 0, reports_about: 0, blocks_made: 0, blocked_by: 0 }, sanctions: [], suspended: false };
}
const RPC = {
  my_admin_role: (uid) => roleOf(uid),
  admin_dashboard: (uid) => {
    need(uid, 'moderator');
    return { signups_weekly: [], learning: { accounts_with_progress: 0, starts: 0, completions: 0 }, certificates: { issued: 0, valid: 0, revoked: 0, last_7_days: 0 }, passes: [], partners: [],
      moderation: { open_reports: DB.reports, oldest_open_report: ago(30), open_concerns: DB.concerns.filter((c) => c.status === 'open').length, open_filter_reviews: 0, active_sanctions: 0, upcoming_meetups: 0 } };
  },
  admin_support_inbox: (uid, a) => {
    need(uid, 'moderator');
    const st = a.p_status || 'open'; if (!['open', 'closed', 'mine', 'all'].includes(st)) raise('invalid_input');
    log(uid, 'support_inbox_viewed', 'support', st, 'Viewed in the admin console');
    const admin = roleOf(uid) === 'admin';
    return allItems(uid).filter((x) => (admin || (x.source !== 'feedback' && !isData(x.kind))))
      .filter((x) => st === 'all' || (st === 'closed' ? x.status === 'closed' : x.status !== 'closed' && (st !== 'mine' || x.mine)))
      .sort((x, y) => (y.overdue - x.overdue) || x.received_at.localeCompare(y.received_at));
  },
  admin_support_update: (uid, a) => {
    need(uid, 'moderator', a.p_reason);
    const s = itemRow(uid, a.p_source, a.p_source_id), admin = roleOf(uid) === 'admin';
    if (a.p_kind) { if (isData(a.p_kind) && !admin) raise('not_admin'); s.kind = a.p_kind; s.due_at = isData(a.p_kind) ? month(s.received_at) : null; }
    if (a.p_assign === 'me') s.assignee = uid; else if (a.p_assign === 'none') s.assignee = null;
    if (a.p_status) {
      s.status = a.p_status; s.closed_at = a.p_status === 'closed' ? new Date().toISOString() : null;
      if (a.p_status === 'closed' && a.p_source === 'concern') DB.concerns.find((c) => c.id === a.p_source_id).status = 'actioned';
    }
    log(uid, 'support_updated', a.p_source, a.p_source_id, a.p_reason, { status: a.p_status, assign: a.p_assign, kind: a.p_kind });
    return null;
  },
  admin_support_note: (uid, a) => {
    need(uid, 'moderator', a.p_note);
    itemRow(uid, a.p_source, a.p_source_id).notes.push({ note: a.p_note, created_at: new Date().toISOString(), author: user(uid).email });
    log(uid, 'support_note', a.p_source, a.p_source_id, a.p_note);
    return null;
  },
  admin_support_create: (uid, a) => {
    need(uid, 'moderator', a.p_reason);
    if (isData(a.p_kind) && roleOf(uid) !== 'admin') raise('not_admin');
    if (String(a.p_subject || '').trim().length < 3) raise('invalid_input');
    const id = nid('m'), received = a.p_received ? new Date(a.p_received + 'T12:00:00Z').toISOString() : new Date().toISOString();
    DB.manual.push({ id, subject: a.p_subject, details: a.p_details, contact_email: a.p_contact_email, received_at: received });
    DB.items['manual:' + id] = { kind: a.p_kind, status: 'new', assignee: null, due_at: isData(a.p_kind) ? month(received) : null, closed_at: null, notes: [], received_at: received };
    log(uid, 'support_created', 'manual', id, a.p_reason, { kind: a.p_kind });
    return id;
  },
  admin_support_person: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    const it = findItem(uid, a.p_source, a.p_source_id);
    log(uid, 'support_person_viewed', a.p_source, a.p_source_id, a.p_reason);
    if (a.p_source === 'feedback') return user(DB.feedback.find((f) => f.id === a.p_source_id).user).email;
    if (a.p_source === 'concern') { const c = DB.concerns.find((x) => x.id === a.p_source_id); return c.reporter ? user(c.reporter).email : null; }
    return it.contact_email || null;
  },
  admin_find_user: (uid, a) => { need(uid, 'admin', a.p_reason); return lookupUser(uid, a); },
  admin_purchases: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(a.p_email || '').trim())) raise('invalid_email');
    const u = DB.users.find((x) => x.email.toLowerCase() === String(a.p_email).trim().toLowerCase());
    log(uid, 'purchases_lookup', 'user', u ? u.id : 'not_found', a.p_reason, { found: !!u });
    if (!u) return null;
    return { id: u.id, email: u.email, created_at: ago(500), is_admin: !!u.role,
      entitlements: DB.entitlements.filter((e) => e.user === u.id).map((e) => Object.assign({}, e, { user: undefined })),
      backers: DB.backers.filter((b) => b.user === u.id).map((b) => Object.assign({}, b, { user: undefined })) };
  },
  admin_grant_pass: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    const e = { id: nid('ent-granted'), user: a.p_user, pass: a.p_pass, source: 'admin', source_ref: 'admin:x', payment_ref: null, market: null, price_variant: null, granted_at: new Date().toISOString(), revoked_at: null, revoke_reason: null, sandbox: false };
    DB.entitlements.push(e); log(uid, 'pass_granted', 'user', a.p_user, a.p_reason, { pass: a.p_pass }); return e.id;
  },
  admin_revoke_pass: (uid, a) => {
    need(uid, 'admin', a.p_reason); if (a.p_confirm !== 'REVOKE') raise('confirm_required');
    const e = DB.entitlements.find((x) => x.id === a.p_entitlement); if (!e || e.revoked_at) raise('not_found');
    Object.assign(e, { revoked_at: new Date().toISOString(), revoke_reason: a.p_reason }); log(uid, 'pass_revoked', 'entitlement', e.id, a.p_reason); return null;
  },
  admin_ops_backlog: (uid) => {
    need(uid, 'moderator');
    const admin = roleOf(uid) === 'admin', items = allItems(uid).filter((x) => admin || (x.source !== 'feedback' && !isData(x.kind)));
    const open = items.filter((x) => x.status !== 'closed'), data = allItems(uid).filter((x) => isData(x.kind) && x.status !== 'closed');
    return { checked_at: new Date().toISOString(), open_reports: DB.reports, oldest_open_report: ago(30), open_concerns: DB.concerns.filter((c) => c.status === 'open').length, open_ai_reports: DB.aiReports,
      open_filter_reviews: DB.filterReviews, pending_partners: DB.pendingPartners, support_open: open.length, support_unassigned: open.filter((x) => !x.assignee).length,
      data_requests_open: admin ? data.length : null, data_requests_overdue: admin ? data.filter((x) => x.overdue).length : null, data_requests_due_7_days: admin ? 0 : null };
  },
  admin_audit_log: (uid, a) => { need(uid, 'admin'); return DB.audit.filter((x) => !a.p_target || x.target_id === a.p_target).slice().reverse().slice(0, a.p_limit || 200); }
};
const KNOWN_TOKENS = {};
function rpc(name, auth, args) {
  DB.calls.push(name);
  const tok = String(auth || '').replace(/^Bearer /, ''), uid = KNOWN_TOKENS[tok];
  if (!uid) return { status: 401, body: { code: 'PGRST301', message: 'JWT expired' } };
  if (!RPC[name]) return { status: 404, body: { code: 'PGRST202', message: 'Could not find the function' } };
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
  const { coverage, contentFiles, proposeFlags } = await import(pathToFileURL(path.join(ROOT, 'js', 'admin', 'ops-lib.js')).href);
  const { applyRemote } = await import(pathToFileURL(path.join(ROOT, 'js', 'app', 'core', 'remote-flags.js')).href);
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const outside = [], writes = [];
  /* workers: { host: (url) => { status, body } } answered for https://<host>/..., with the CORS header the Workers send. */
  const mk = async ({ uid = '', config = CONFIG_ON, live = LIVE, workers = {} } = {}) => {
    const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, timezoneId: 'Europe/London', locale: 'en-GB', acceptDownloads: true });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL.replace(/\/$/, '') });
    await ctx.addInitScript((x) => { window.__uid = x; }, uid);
    await ctx.exposeFunction('__backend', (who, m) => (m === 'session' ? { ok: true, user: DB.sessions[who] || null } : { ok: false, error: { code: 'unknown', message: 'unknown' } }));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    await ctx.route(/\/flags\.json(\?|$)/, (r) => (live === 404 ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ contentType: 'application/json', body: JSON.stringify(live, null, 2) + '\n' })));
    await ctx.route(SUPA + '/rest/v1/rpc/*', (r) => {
      const req = r.request(), name = req.url().split('/rpc/')[1];
      if (req.headers()['apikey'] !== 'anon') return r.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"No API key"}' });
      const out = rpc(name, req.headers()['authorization'], JSON.parse(req.postData() || '{}'));
      r.fulfill({ status: out.status, contentType: 'application/json', body: JSON.stringify(out.body) });
    });
    await ctx.route(/^https?:\/\/(?!localhost)(?!proj\.supabase\.co\/rest)/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'text/plain', body: '' }); });
    for (const [host, fn] of Object.entries(workers)) {
      await ctx.route(`https://${host}/**`, (r) => { const a = fn(r.request().url()); r.fulfill({ status: a.status || 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: typeof a.body === 'string' ? a.body : JSON.stringify(a.body) }); });
    }
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('request', (q) => { if (q.method() !== 'GET' && !q.url().startsWith(SUPA + '/rest/v1/rpc/')) writes.push(q.method() + ' ' + q.url()); });
    return p;
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name), fullPage: true });
  const text = (p, sel) => p.locator(sel).first().innerText();
  const until = (p, fn, arg) => waitUntil(p, fn, arg, { must: true });   /* tests/lib/until.js: a predicate that throws is "not yet" */
  const audits = (action) => DB.audit.filter((a) => a.action === action);
  async function act(p, sel, { reason, confirm, fields = {} } = {}) {
    await p.click(sel);
    await p.waitForSelector('#dlg[open]');
    for (const [k, v] of Object.entries(fields)) { const f = p.locator('#dlg-' + k); if ((await f.evaluate((e) => e.tagName)) === 'SELECT') await f.selectOption(v); else await f.fill(String(v)); }
    if (reason) await p.fill('#dlg-reason', reason);
    const beforeConfirm = await p.locator('#dlg-ok').isDisabled();
    if (confirm !== undefined) await p.fill('#dlg-confirm', confirm);
    const enabled = !(await p.locator('#dlg-ok').isDisabled());
    if (enabled) await p.click('#dlg-ok'); else await p.click('#dlg-cancel');
    await p.waitForFunction(() => !document.querySelector('#dlg') || !document.querySelector('#dlg').open);
    return { beforeConfirm, enabled };
  }
  const open = async (p, tab, sel) => { await p.click(`[data-tab="${tab}"]`); await p.waitForSelector(sel); };
  const item = (p, key) => p.locator(`article[data-item="${key}"]`);

  /* ---------- 1. A moderator ---------- */
  signedIn('u-mod');
  let p = await mk({ uid: 'u-mod' });
  await p.goto(ADMIN);
  await p.waitForSelector('.anav');
  const modTabs = await p.locator('.anav [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));
  check(modTabs.includes('support') && modTabs.includes('health') && !['purchases', 'switches', 'content'].some((t) => modTabs.includes(t)), 'moderator: the support inbox and service health, but not purchases, switches or content', modTabs);
  const modDirect = await p.evaluate(async () => {
    const A = window.TRAdmin.API;
    return [(await A.rpc('admin_purchases', { p_email: 'alice@example.com', p_reason: 'curious' })).error.code, (await A.rpc('admin_support_person', { p_source: 'concern', p_source_id: 'c-acc', p_reason: 'curious' })).error.code,
      (await A.rpc('admin_support_create', { p_kind: 'data_erasure', p_subject: 'Erase me', p_reason: 'By email' })).error.code];
  });
  check(modDirect.every((c) => c === 'not_admin'), 'moderator: the server refuses purchases, the person behind an item and logging a data request', modDirect);

  /* Support inbox */
  await open(p, 'support', '#support-list');
  let keys = await p.locator('#support-list article').evaluateAll((n) => n.map((x) => x.dataset.item));
  check(keys.join() === 'concern:c-acc,concern:c-priv', 'support (moderator): support-page concerns only, oldest first; no pilot feedback, no safeguarding concern', keys);
  check(audits('support_inbox_viewed').length >= 1, 'support: opening the inbox is in the audit log');
  const acc = item(p, 'concern:c-acc');
  let t = await acc.innerText();
  check(/Sign-in code/.test(t) && /never arrives/.test(t) && /REF00001/.test(t) && /sam@example.com/.test(t) && /Nobody assigned/.test(t) && /Waiting over 3 days/.test(t), 'support: subject, text, reference, reply address, nobody assigned and over 3 days old', t);
  check(await acc.locator('[data-act="s-person"]').count() === 0, "support (moderator): no button to open the person's record");
  let d = await act(p, 'article[data-item="concern:c-acc"] [data-act="s-assign"]', {});
  check(!d.enabled && !audits('support_updated').length, 'support: assigning needs a reason');
  await act(p, 'article[data-item="concern:c-acc"] [data-act="s-assign"]', { reason: 'I will take this one' });
  await until(p, () => /Assigned to you/.test((document.querySelector('article[data-item="concern:c-acc"]') || {}).innerText || ''));
  check(DB.items['concern:c-acc'].assignee === 'u-mod' && audits('support_updated')[0].reason === 'I will take this one', 'support: assigned to me, with the reason in the audit log');
  await act(p, 'article[data-item="concern:c-acc"] [data-act="s-status"][data-status="waiting"]', { reason: 'Replied, asked for their provider' });
  await until(p, () => /Waiting for them/.test((document.querySelector('article[data-item="concern:c-acc"] [data-status]') || {}).innerText || ''));
  check(DB.items['concern:c-acc'].status === 'waiting', 'support: marked waiting for them');
  await p.fill('#snote-c-acc', 'Checked the email logs: delivered at 09:12.');
  await p.click('article[data-item="concern:c-acc"] form[data-form="s-note"] button');
  await until(p, () => /delivered at 09:12/.test((document.querySelector('article[data-item="concern:c-acc"]') || {}).innerText || ''));
  check(audits('support_note').length === 1 && /mod@trialrun\.example/.test(await item(p, 'concern:c-acc').innerText()), 'support: an internal note, with who wrote it, in the audit log');
  await p.click('article[data-item="concern:c-acc"] [data-act="s-kind"]');
  await p.waitForSelector('#dlg[open]');
  const modKinds = await p.locator('#dlg-kind option').evaluateAll((n) => n.map((x) => x.value));
  check(!modKinds.some((k) => /^data_/.test(k)) && modKinds.includes('billing'), 'support (moderator): data request kinds are not offered', modKinds);
  await p.click('#dlg-cancel');
  /* A reply template: a draft, filled in with the reference, copied, never sent. */
  await p.click('article[data-item="concern:c-acc"] details.sreply summary');
  const tpls = await p.locator('#stpl-c-acc option').evaluateAll((n) => n.map((x) => x.textContent));
  check(tpls.slice(1).every((x) => /\(draft\)$/.test(x)), 'support: every template is marked as a draft', tpls);
  check(/DRAFT, not reviewed/.test(await text(p, 'article[data-item="concern:c-acc"] details.sreply')) && /never sent from here/.test(await text(p, 'article[data-item="concern:c-acc"] details.sreply')), 'support: the reply box says it is a draft and never sent from here');
  await p.selectOption('#stpl-c-acc', 'signin');
  await p.waitForSelector('#stext-c-acc');
  const reply = await p.inputValue('#stext-c-acc');
  check(/Sorry you are having trouble signing in/.test(reply) && /\[support email\]/.test(reply), 'support: the template fills the reply box, with [placeholders] left to fill in', reply.slice(0, 120));
  await p.fill('#stext-c-acc', reply.replace('[first name]', 'Sam'));
  const callsBefore = DB.calls.length;
  await p.click('[data-act="s-copy"]');
  await p.waitForSelector('#amsg:not([hidden])');
  const clip = await p.evaluate(() => navigator.clipboard.readText());
  check(/^Hello Sam,/.test(clip) && /Copied/.test(await text(p, '#amsg')), 'support: the edited reply is copied to the clipboard', clip.slice(0, 40));
  check(DB.calls.length === callsBefore, 'support: copying a reply sends nothing anywhere');
  await shot(p, '1-support-moderator.png');
  await act(p, 'article[data-item="concern:c-acc"] [data-act="s-status"][data-status="closed"]', { reason: 'They found the email in spam' });
  await until(p, () => document.querySelector('#support-list, #no-support') && !document.querySelector('article[data-item="concern:c-acc"]'));
  check(DB.concerns[0].status === 'actioned' && DB.items['concern:c-acc'].status === 'closed', 'support: closing a support-page item closes the concern too');
  await p.selectOption('#s-status', 'closed');
  await p.waitForSelector('article[data-item="concern:c-acc"]');
  check(/Closed/.test(await text(p, 'article[data-item="concern:c-acc"] [data-status]')) && await p.locator('article[data-item="concern:c-acc"] [data-act="s-status"][data-status="in_progress"]').count() === 1, 'support: closed items are listed under Closed, and can be reopened');

  /* Service health with no Worker addresses: every Worker "Not set up", never an error. */
  await open(p, 'health', '#h-services');
  await until(p, () => !document.querySelector('[data-state="checking"]') && document.querySelector('#h-backlog'));
  const unset = await p.locator('#h-services tr[data-service]').evaluateAll((n) => n.map((x) => [x.dataset.service, x.querySelector('[data-state]').dataset.state]));
  check(unset.map((x) => x.join(':')).join() === 'supabase:ok,ask:unset,payments:unset,email:unset,insurer:unset,push:unset', 'health (moderator): the database works and every Worker is "Not set up"', unset);
  check(!/Problem|error/i.test(await text(p, '#h-services')), 'health: nothing unset is shown as a problem');
  check(await text(p, '#h-version') === APP_VERSION && /2026|Dec|ago|day/.test(await text(p, '#h-deployed')), 'health: the deployed version, and the deploy time from the version file', [await text(p, '#h-version'), await text(p, '#h-deployed')]);
  check((await text(p, '#hb-reports b')) === '2' && (await text(p, '#hb-partners b')) === '3' && (await text(p, '#hb-data b')) === '–', 'health (moderator): the queues, without data requests', await text(p, '#h-backlog'));
  await shot(p, '2-health-unset.png');
  await p.context().close();

  /* ---------- 2. An admin ---------- */
  signedIn('u-admin');
  p = await mk({ uid: 'u-admin', config: CONFIG_WORKERS, workers: {
    'ask.example.workers.dev': (u) => (/\/health$/.test(u) ? { body: { ok: true, version: '0.3.0', configured: true } } : { status: 404, body: '{}' }),
    'pay.example.workers.dev': () => ({ body: { ok: true, version: '0.2.0', configured: false } }),
    'email.example.workers.dev': () => ({ status: 500, body: 'oops' })
  } });
  await p.goto(ADMIN);
  await p.waitForSelector('.anav');
  const adminTabs = await p.locator('.anav [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));
  check(['support', 'purchases', 'switches', 'health', 'content'].every((x) => adminTabs.includes(x)), 'admin: all five operations tabs', adminTabs);

  /* Support inbox: pilot feedback and data requests too */
  await open(p, 'support', '#support-list');
  keys = await p.locator('#support-list article').evaluateAll((n) => n.map((x) => x.dataset.item));
  check(keys.join() === 'feedback:fb-1,concern:c-priv', 'support (admin): pilot feedback as well, oldest first', keys);
  check(/quiz timer/.test(await item(p, 'feedback:fb-1').innerText()) && /screen: quiz/.test(await item(p, 'feedback:fb-1').innerText()), 'support: feedback with its screen and version');
  /* A data request that arrived by email 40 days ago: overdue, so first. */
  await act(p, '[data-act="s-new"]', { reason: 'Email from the person', fields: { kind: 'data_erasure', subject: 'Erasure request by email', details: 'Please delete everything.', email: 'alice@example.com', received: new Date(now - 40 * D).toISOString().slice(0, 10) } });
  await until(p, () => document.querySelectorAll('#support-list article').length === 3);
  keys = await p.locator('#support-list article').evaluateAll((n) => n.map((x) => x.dataset.item));
  const man = DB.manual[0];
  check(keys[0] === 'manual:' + man.id && audits('support_created').length === 1, 'support: a data request logged by hand, overdue, comes first', keys);
  check(/Overdue by/.test(await item(p, 'manual:' + man.id).locator('[data-due]').innerText()) && /Data request: deletion/.test(await item(p, 'manual:' + man.id).innerText()), 'support: its due date (one month after it arrived) is shown as overdue');
  /* Reclassify the privacy concern as an access request: due one month after it arrived. */
  await act(p, 'article[data-item="concern:c-priv"] [data-act="s-kind"]', { reason: 'They want a copy of their data', fields: { kind: 'data_access' } });
  await until(p, () => /Due in/.test((document.querySelector('article[data-item="concern:c-priv"] [data-due]') || {}).innerText || ''));
  check(DB.items['concern:c-priv'].kind === 'data_access' && Math.abs(Date.parse(DB.items['concern:c-priv'].due_at) - Date.parse(month(DB.concerns[2].created_at))) < 1000, 'support: an access request is due one month after it arrived');
  await p.click('article[data-item="concern:c-priv"] details.sreply summary');
  await p.selectOption('#stpl-c-priv', 'dsar-received');
  await p.waitForSelector('#stext-c-priv');
  const dsar = await p.inputValue('#stext-c-priv');
  check(/REF00003/.test(dsar) && !/\[due date/.test(dsar) && /\[first name\]/.test(dsar), 'support: the data request template has the reference and due date filled in', dsar.slice(0, 200));
  check(await item(p, 'concern:c-priv').locator('[data-act="s-person"]').count() === 0 && await item(p, 'feedback:fb-1').locator('[data-act="s-person"]').count() === 1, "support: the record link only where there is a person (not an anonymous concern)");
  await shot(p, '3-support-admin.png');
  /* The person's record */
  await act(p, 'article[data-item="feedback:fb-1"] [data-act="s-person"]', { reason: 'They asked about their pass' });
  await p.waitForSelector('#person');
  check(/alice@example.com/.test(await text(p, '#person')) && audits('support_person_viewed').length === 1 && audits('user_lookup').slice(-1)[0].reason === 'They asked about their pass', "support: opens the person's record in People, audited with the reason");
  check(await p.locator('.anav [data-tab="people"][aria-current="page"]').count() === 1, 'support: People is the open tab');

  /* Purchases */
  await open(p, 'purchases', 'form[data-form="pu-lookup"]');
  await p.fill('#pu-email', 'alice@example.com');
  await p.click('form[data-form="pu-lookup"] button[type="submit"]');
  await p.waitForSelector('#amsg.alert:not([hidden])');
  check(/reason/i.test(await text(p, '#amsg')) && !audits('purchases_lookup').length, 'purchases: a lookup needs a reason');
  await p.fill('#pu-email', 'nobody@example.com'); await p.fill('#pu-reason', 'Refund request 7');
  await p.click('form[data-form="pu-lookup"] button[type="submit"]');
  await p.waitForSelector('#pu-none');
  check(audits('purchases_lookup').length === 1 && audits('purchases_lookup')[0].target_id === 'not_found', 'purchases: no account, and the lookup is still audited');
  await p.fill('#pu-email', 'alice@example.com');
  await p.click('form[data-form="pu-lookup"] button[type="submit"]');
  await p.waitForSelector('#pu-person');
  const pass1 = p.locator('#pu-passes tr[data-ent="ent-1"]'), pass2 = p.locator('#pu-passes tr[data-ent="ent-2"]');
  check(/Learner pass/.test(await pass1.innerText()) && /pi_3Abc/.test(await pass1.innerText()) && await pass1.locator('a[href="https://dashboard.stripe.com/payments/pi_3Abc"][target="_blank"]').count() === 1, 'purchases: a web pass with its payment, linked to the Stripe dashboard');
  check(await pass2.locator('a[href="https://app.revenuecat.com/"]').count() === 1 && /rc_1000000123/.test(await pass2.innerText()), 'purchases: an App Store pass with its transaction, linked to RevenueCat');
  check(/KS-0042/.test(await text(p, '#pu-backers')) && /founding/.test(await text(p, '#pu-backers')), 'purchases: the Kickstarter reward');
  check(/never refunds/i.test(await text(p, '#main')), 'purchases: says refunds are made in Stripe, Apple or Google, never here');
  await act(p, '[data-act="pu-grant"][data-pass="household"]', { reason: 'Goodwill after the outage' });
  await until(p, () => document.querySelectorAll('#pu-passes tr[data-ent]').length === 3);
  const granted = DB.entitlements.slice(-1)[0];
  check(granted.user === 'u-alice' && granted.pass === 'household' && audits('pass_granted')[0].reason === 'Goodwill after the outage', 'purchases: a pass granted, with the reason in the audit log');
  d = await act(p, `[data-act="pu-revoke"][data-id="${granted.id}"]`, { reason: 'Granted by mistake', confirm: 'revoke' });
  check(d.beforeConfirm && !d.enabled && !audits('pass_revoked').length, 'purchases: revoking needs REVOKE typed');
  await act(p, `[data-act="pu-revoke"][data-id="${granted.id}"]`, { reason: 'Granted by mistake', confirm: 'REVOKE' });
  await until(p, (id) => /Revoked/.test((document.querySelector(`#pu-passes tr[data-ent="${id}"]`) || {}).innerText || ''), granted.id);
  check(!!granted.revoked_at && audits('pass_revoked')[0].reason === 'Granted by mistake' && audits('pass_revoked')[0].target_id === granted.id, 'purchases: revoked, with the reason in the audit log');
  check(!outside.some((u) => /stripe|revenuecat/.test(u)), 'purchases: nothing is sent to Stripe or RevenueCat', outside);
  await shot(p, '4-purchases.png');

  /* Feature switches */
  await open(p, 'switches', '#sw-table');
  await until(p, () => !document.querySelector('#sw-live .loading'));
  const row = (k) => p.locator(`#sw-table tr[data-flag="${k}"]`);
  check(/refused/.test(await row('meetups').innerText()) && /off$/.test((await row('meetups').locator('td').nth(2).innerText()).trim()), 'switches: the live file turning meetups on is shown as refused, and it stays off', await row('meetups').innerText());
  check(/on/.test(await row('cats').locator('td').nth(2).innerText()) && /1 entry is refused/.test(await text(p, '#sw-live')), 'switches: cats is on from the live file; one entry refused');
  check(await row('meetups').locator('select option[value="on"]').count() === 0 && await row('cats').locator('select option[value="on"]').count() === 1, 'switches: a flag that is never switched on remotely has no "on" choice');
  check(await row('locales').locator('input[type="checkbox"]').count() === 1 && await row('reviewMode').locator('option[value="on"]').count() === 0, 'switches: lists can only be narrowed (only the values config.js offers)');
  /* Payments on needs paymentsUrl and Supabase in config.js: this admin deployment has paymentsUrl and Supabase, so try insurer... which is never on. Use priceTest: needs payments on as well. */
  await row('priceTest').locator('select').selectOption('on');
  await p.click('form[data-form="sw-check"] button[type="submit"]');
  await p.waitForSelector('#sw-result');
  check(/breaks the rules/.test(await text(p, '#sw-result')) && /priceTest/.test(await text(p, '#sw-errors')) && /payments/.test(await text(p, '#sw-errors')) && await p.locator('[data-act="sw-download"]').count() === 0, 'switches: a proposal that breaks the rules says why and cannot be downloaded', await text(p, '#sw-result'));
  await p.click('[data-act="sw-reset"]');
  await until(p, () => !document.querySelector('#sw-result'));
  check(await row('priceTest').locator('select').inputValue() === '' && await row('cats').locator('select').inputValue() === 'on', 'switches: start again from the live file');
  await row('animatedPuppy').locator('select').selectOption('on');
  await row('seasonEvents').locator('input[value="summer"]').uncheck();
  await p.fill('#sw-expires', new Date(now + 60 * D).toISOString().slice(0, 10));
  await p.click('form[data-form="sw-check"] button[type="submit"]');
  await p.waitForSelector('#sw-diff');
  const diff = await text(p, '#sw-diff');
  check(/follows the rules/.test(await text(p, '#sw-result')) && /^\+ .*"animatedPuppy": true/m.test(diff) && /^- .*"meetups": true/m.test(diff) && /^\+ .*"expires"/m.test(diff), 'switches: a valid proposal, with a diff from the live file (meetups dropped, animatedPuppy added, an expiry)', diff);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="sw-download"]')]);
  const file = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  const box = { window: {} }; require('vm').runInNewContext(CONFIG_WORKERS, box);
  const applied = applyRemote(box.window.TR_CONFIG.flags, file.flags, box.window.TR_CONFIG);
  check(dl.suggestedFilename() === 'flags.json' && file.flags.cats === true && file.flags.animatedPuppy === true && !('meetups' in file.flags) && file.flags.seasonEvents.join() === 'fireworks' && /^\d{4}-\d{2}-\d{2}$/.test(file.expires) && file.about === 'Live switches', 'switches: the downloaded flags.json', file);
  check(applied.refused.length === 0, 'switches: the app accepts every entry of the downloaded file', applied.refused);
  check(/Nothing has changed yet/.test(await text(p, '#amsg')), 'switches: says nothing has changed until it is committed');
  check(fs.readFileSync(path.join(ROOT, 'flags.json'), 'utf8') === FLAGS_ON_DISK && !writes.length, 'switches: nothing is written anywhere (no POST, PUT or DELETE; www/flags.json unchanged)', writes);
  /* The same checks as the app, called directly: an off-only flag cannot go on, a narrow-only list cannot grow. */
  const direct = proposeFlags({ base: { meetups: false, locales: ['en'], seasonEvents: ['fireworks'] }, wanted: { meetups: true, locales: ['en', 'de'], seasonEvents: ['fireworks', 'easter'] }, cfg: {} });
  check(!direct.ok && direct.errors.map((e) => e.flag).sort().join() === 'locales,meetups,seasonEvents', 'switches: off-only flags cannot be switched on and lists cannot grow', direct.errors);
  await shot(p, '5-switches.png');

  /* Service health with Workers set up */
  await open(p, 'health', '#h-services');
  await until(p, () => !document.querySelector('[data-state="checking"]') && document.querySelector('#h-backlog'));
  const states = Object.fromEntries(await p.locator('#h-services tr[data-service]').evaluateAll((n) => n.map((x) => [x.dataset.service, [x.querySelector('[data-state]').dataset.state, x.innerText]])));
  check(states.ask[0] === 'ok' && /0\.3\.0/.test(states.ask[1]) && /configured: true/.test(states.ask[1]), 'health: the AI Worker answers /health (from askUrl without /ask) with its version', states.ask);
  check(states.payments[0] === 'ok' && /configured: false/.test(states.payments[1]), 'health: the payments Worker answers, and says it is not configured', states.payments);
  check(states.email[0] === 'problem' && /HTTP 500/.test(states.email[1]), 'health: a failing Worker is a problem, with the status', states.email);
  check(states.insurer[0] === 'problem' && /not an https address/.test(states.insurer[1]) && states.push[0] === 'unset', 'health: an address that is not https is a problem; push is not set up', [states.insurer, states.push]);
  check(!outside.some((u) => /insurer\.example\.com/.test(u)), 'health: a plain http address is never called');
  check((await text(p, '#hb-data b')) === '2' && (await text(p, '#hb-overdue b')) === '1' && await p.locator('#hb-overdue b.late').count() === 1, 'health (admin): data requests open and overdue', await text(p, '#h-backlog'));
  await shot(p, '6-health.png');

  /* Content status */
  await open(p, 'content', '#ct-en');
  const swText = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), files = contentFiles(swText);
  const en = {}; for (const n of files.en) en[n] = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'en', n + '.json'), 'utf8'));
  const want = coverage(en, 'en');
  const allRow = (await p.locator('#ct-en tr[data-area="all"] td').allInnerTexts()).map((x) => x.trim());
  check(allRow.slice(0, 4).join() === [want.total.draft, want.total.in_review, want.total.approved, want.total.total].join() && allRow[4] === `${want.total.blockingOpen} of ${want.total.blocking}`, 'content: English counts match scripts/content-review.mjs coverage', [allRow, want.total]);
  check(await p.locator('#ct-en tr[data-area]').count() === want.rows.length + 1 && await p.locator('#main [data-locale]').count() === Object.keys(files).length, 'content: one row per area, a table per language', Object.keys(files));
  check(/content-review\.md/.test(await text(p, '#main')) && await p.locator('#main a[href$="docs/content-review.md"]').count() === 1, 'content: links to docs/content-review.md');
  check(await p.locator('#main .card button, #main form').count() === 0, 'content: read-only (no buttons or forms)');
  await shot(p, '7-content.png');

  /* Signing out forgets what was looked up */
  await p.click('[data-act="signout"]');
  await p.waitForSelector('form[data-form="signin"]');
  const left = await p.evaluate(() => { const O = window.TRAdmin.OPS.O; return [O.support.items, O.purchases.person, O.purchases.email, O.health.backlog]; });
  check(left.every((x) => x === null || x === ''), 'sign-out: nothing about anyone stays in memory', left);
  await p.context().close();

  /* ---------- 3. Remote switches off, and a missing live file ---------- */
  p = await mk({ uid: 'u-admin', config: CONFIG_NO_REMOTE });
  await p.goto(ADMIN + '#switches');
  await p.waitForSelector('.anav');
  await open(p, 'switches', '#sw-table');
  check(/Remote switches are off/.test(await text(p, '#sw-live')), 'switches: with remoteFlagsUrl empty, says remote switches are off');
  await p.context().close();
  p = await mk({ uid: 'u-admin', live: 404 });
  await p.goto(ADMIN);
  await p.waitForSelector('.anav');
  await open(p, 'switches', '#sw-live-error');
  check(/no file at that address/.test(await text(p, '#sw-live-error')), 'switches: a missing live file is explained, not an error page');
  /* 0025 not run on the project yet: the new tabs say so, and the database still counts as working. */
  const saved = { inbox: RPC.admin_support_inbox, backlog: RPC.admin_ops_backlog };
  delete RPC.admin_support_inbox; delete RPC.admin_ops_backlog;
  await p.click('[data-tab="support"]');
  await p.waitForSelector('#amsg.alert:not([hidden])');
  check(/0025_ops\.sql/.test(await text(p, '#amsg')), 'not run yet: the support inbox says to run 0025_ops.sql', await text(p, '#amsg'));
  await open(p, 'health', '#h-services');
  await p.waitForSelector('#h-nobacklog');
  check(await p.locator('tr[data-service="supabase"] [data-state="ok"]').count() === 1 && /0025_ops\.sql/.test(await text(p, '#h-nobacklog')), 'not run yet: service health says the queues need 0025_ops.sql', await text(p, '#h-nobacklog'));
  Object.assign(RPC, { admin_support_inbox: saved.inbox, admin_ops_backlog: saved.backlog });
  await p.context().close();

  check(!outside.some((u) => !/fonts/.test(u)), 'nothing else is sent anywhere', outside);
  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('ops: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
