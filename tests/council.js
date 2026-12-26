/* The council and examiner portal (the councilPortal flag; docs/council-portal.md): council links and the examiner
   hand-off in the app (js/app/features/council/), the Area dashboard, Invite links and Hand-offs tabs in the partner
   portal (www/partners/council.js) and the admin console's Councils & examiners tab (js/admin/council.js).
   A stand-in answers the 0035_council.sql functions in small, in Node; the real rules (suppression under 5, aggregate
   only, consent versions, examiner isolation, expiry and deletion, row-level security) are tested in
   supabase/tests/council_check.sql.
   Covers: the flag off (no new file, wording, call, tab or stored key anywhere), the link screen (what the council sees
   and never sees, consent wording and version, nothing linked without the box, signed out, bad links), stopping in Me,
   progress while linked, the "not the official test" card from the content files only, the examiner list empty by
   default, choosing exactly which fields to share (nothing ticked to start, the wording follows), the examiner's view
   of only its own hand-offs with only those fields, marking booked, expiry, withdrawing (the copy is deleted), the
   council's totals with "fewer than 5" and its CSV of totals only, invite links, the pending gate, the admin tab
   (set up, verify, a rejection needs a note, the examiner list, the audit log), the keyboard, 320 px, German, Welsh,
   and axe (light and dark) on every new screen.
   All people and organisations are made up (example.test addresses).
   Run with: NODE_PATH=$(npm root -g) node tests/council.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'council');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const served = [];
const server = http.createServer((req, res) => {
  served.push(req.url.split('?')[0]);
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let URL = '';
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const ACCOUNTS = (c) => c.replace('partnerPortal: false', 'partnerPortal: true').replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const ON = (c) => c.replace('councilPortal: false', 'councilPortal: true');
const LOCALES = (c, l) => c + `\nwindow.TR_CONFIG.flags.locales = ["en", "${l}"];`;
const MIGRATION = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '0035_council.sql'), 'utf8');
const VERSION = '2026-12-c1', CERT = 'TRC7Q4K9MZP', GOOD = 'CXGOOD1234', OLD = 'CXOLD56789';
const json = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const EN = json('content/en/strings-council.json'), DE = json('content/de/strings-council.json'), CY = json('content/cy/strings-council.json');
const EXAMINERS = json('content/en/examiners.json'), PLACES = json('content/en/places.json');

/* ---------- The stand-in: 0004's portal functions (through TRCloud) and 0035's (through PostgREST) ---------- */
const months = () => { const now = new Date(), out = []; for (let i = 11; i >= 0; i--) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)); out.push(d.toISOString().slice(0, 7)); } return out; };
const DB = {
  sessions: { cora: { id: 'cora', email: 'cora@example.test' }, evan: { id: 'evan', email: 'evan@example.test' }, fay: { id: 'fay', email: 'fay@example.test' },
    pia: { id: 'pia', email: 'pia@example.test' }, person1: { id: 'person1', email: 'ash@example.test' }, admin1: { id: 'admin1', email: 'ada@example.test' } },
  orgs: [{ id: 'org-co', name: 'Example Borough Council', type: 'council', area: 'Example Borough', verification: 'verified', plan: 'council' },
    { id: 'org-pc', name: 'Sample District Council', type: 'council', area: 'Sample District', verification: 'pending', plan: 'council' },
    { id: 'org-ex', name: 'Example Examiners', type: 'examiner', area: 'Hanover (example)', verification: 'verified', plan: 'council' },
    { id: 'org-ex2', name: 'Other Examiners', type: 'examiner', area: 'Bremen (example)', verification: 'verified', plan: 'council' }],
  members: [{ org: 'org-co', user: 'cora', role: 'owner' }, { org: 'org-pc', user: 'pia', role: 'owner' }, { org: 'org-ex', user: 'evan', role: 'owner' }, { org: 'org-ex2', user: 'fay', role: 'owner' }],
  enabled: { 'org-co': 'council', 'org-pc': 'council', 'org-ex': 'examiner', 'org-ex2': 'examiner' },
  listed: { 'de-ni': [], 'de-hb': [], 'de-nw': [], 'de-be': [] },
  links: [], consents: [], progress: [], codes: [{ code: 'CXOLDLINK1', label: 'Old leaflet', created_at: '2026-01-10T10:00:00Z', expires_at: '2027-01-10T10:00:00Z', revoked_at: null, linked: null }],
  handoffs: [], audit: [], admin: { created: [], verify: [], listing: [] }, rpc: [], calls: []
};
const ok = (x) => Object.assign({ ok: true }, x || {});
const bad = (c) => ({ ok: false, error: { code: c, message: c } });
const member = (uid, org) => DB.members.find((m) => m.user === uid && m.org === org);
const orgOf = (id) => DB.orgs.find((o) => o.id === id);
const API = {
  session: (uid) => ok({ user: DB.sessions[uid] || null }),
  signOut: () => ok(),
  partnerOrgs: (uid) => ok({ orgs: DB.members.filter((m) => m.user === uid).map((m) => Object.assign({}, orgOf(m.org), { my_role: m.role, logo_url: null, colour: null, welcome: null })) }),
  partnerDashboard: (uid, id) => member(uid, id) ? ok({ counts: { invites: 0, starts: null, completions: null }, people: [] }) : bad('not_partner_member'),
  listPartnerMembers: (uid, id) => ok({ members: DB.members.filter((m) => m.org === id).map((m) => ({ user_id: m.user, display_name: m.user, role: m.role, joined_at: '2026-11-01T10:00:00Z', is_me: m.user === uid })) }),
  partnerActivity: () => ok({ items: [{ action: 'council_code_created', created_at: '2026-12-02T10:00:00Z' }, { action: 'handoff_received', created_at: '2026-12-03T10:00:00Z' }] }),
  myPartnerCohorts: () => ok({ cohorts: [] }),
  verifyCertificate: () => ok({ valid: true, first_initial: 'A', nation: 'de-ni', issued_at: '2026-12-01T10:00:00Z' })
};
class Fail extends Error {}
const no = (c) => { throw new Fail(c); };
const staff = (uid, org, kind, live) => {
  if (!member(uid, org)) no('not_partner_member');
  if (DB.enabled[org] !== kind) no('council_not_enabled');
  const v = orgOf(org).verification;
  if (live && v === 'pending') no('org_pending');
  if (live && v === 'rejected') no('org_rejected');
};
const contact = (s) => /@|https?:|www\.|\d{6,}/i.test(s || '');
const FIELDS = ['first_name', 'email', 'completed_on', 'scores'];
const PREVIEW = { first_name: 'Ash', email: 'ash@example.test', completed_on: '2026-12-01', scores: { theory: 23, theory_total: 25, hazards: 6, reading: 2 }, retention_days: 90 };
const MONTHS = months();
const RPC = {
  /* people */
  council_link: (uid, a) => {
    if (a.p_version !== VERSION || !(a.p_wording || '').trim()) no('consent_required');
    const k = DB.codes.find((c) => c.code === a.p_code); if (!k && a.p_code !== GOOD) no('invite_invalid');
    if (!DB.links.some((l) => l.user === uid && l.org === 'org-co')) DB.links.push({ user: uid, org: 'org-co', linked_at: new Date().toISOString() });
    DB.consents.push({ scope: 'link', granted: true, wording: a.p_wording, version: a.p_version });
    return [{ org_id: 'org-co', org_name: 'Example Borough Council', area: 'Example Borough' }];
  },
  council_unlink: (uid, a) => { DB.links = DB.links.filter((l) => !(l.user === uid && l.org === a.p_org)); DB.consents.push({ scope: 'link', granted: false, wording: a.p_wording }); return null; },
  council_my_links: (uid) => DB.links.filter((l) => l.user === uid).map((l) => ({ org_id: l.org, org_name: orgOf(l.org).name, area: orgOf(l.org).area, linked_at: l.linked_at })),
  council_progress: (uid, a) => { if (!Number.isInteger(a.p_stops) || a.p_stops < 0 || a.p_stops > 10) no('invalid_input'); DB.progress.push(a); return null; },
  examiner_list: (uid, a) => (DB.listed[a.p_place] || []).map((id) => ({ org_id: id, name: orgOf(id).name, area: orgOf(id).area, website: null })),
  handoff_preview: () => PREVIEW,
  handoff_create: (uid, a) => {
    if (a.p_version !== VERSION || !(a.p_wording || '').trim()) no('consent_required');
    if (!Array.isArray(a.p_fields) || !a.p_fields.length || a.p_fields.some((f) => !FIELDS.includes(f))) no('invalid_input');
    if (!(DB.listed[a.p_place] || []).includes(a.p_org)) no('examiner_not_listed');
    if (DB.handoffs.some((h) => h.user === uid && h.org === a.p_org)) no('already_sent');
    const h = { id: 'h-' + (DB.handoffs.length + 1) + '-0000-4000-8000-000000000000', user: uid, org: a.p_org, place: a.p_place, fields: a.p_fields.slice(), status: 'sent', created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 90 * 864e5).toISOString(), wording: a.p_wording };
    for (const f of FIELDS) h[f] = a.p_fields.includes(f) ? PREVIEW[f] : null;
    DB.handoffs.push(h);
    DB.consents.push({ scope: 'handoff', granted: true, fields: a.p_fields, wording: a.p_wording, version: a.p_version });
    return h.id;
  },
  handoff_mine: (uid) => DB.handoffs.filter((h) => h.user === uid).map((h) => ({ id: h.id, org_id: h.org, org_name: orgOf(h.org).name, place: h.place, fields: h.fields, status: h.status, created_at: h.created_at, expires_at: h.expires_at })),
  handoff_withdraw: (uid, a) => { const h = DB.handoffs.find((x) => x.id === a.p_id && x.user === uid); if (!h) no('not_found'); DB.handoffs = DB.handoffs.filter((x) => x !== h); DB.consents.push({ scope: 'handoff', granted: false, wording: a.p_wording }); return null; },
  /* staff */
  council_overview: (uid, a) => {
    if (!member(uid, a.p_org)) no('not_partner_member');
    const o = orgOf(a.p_org), kind = DB.enabled[a.p_org] || null;
    return { version: VERSION, kind, enabled: !!kind, live: !!kind && o.verification === 'verified', verification: o.verification, places: Object.keys(DB.listed).filter((p) => DB.listed[p].includes(a.p_org)), retention_days: 90 };
  },
  council_dashboard: (uid, a) => {
    staff(uid, a.p_org, 'council', true);
    return { totals: { started: 6, finished: 5, passed: null, certificates: null },
      months: MONTHS.map((m, i) => ({ month: m, started: i === 11 ? 6 : null, finished: i === 11 ? 5 : null, passed: null, certificates: null })) };
  },
  council_export: (uid, a) => {
    staff(uid, a.p_org, 'council', true); DB.audit.push({ action: 'council_csv_exported', org: a.p_org });
    return MONTHS.map((m, i) => ({ period: m, started: i === 11 ? 6 : null, finished: i === 11 ? 5 : null, passed: null, certificates: null })).concat([{ period: 'total', started: 6, finished: 5, passed: null, certificates: null }]);
  },
  council_create_code: (uid, a) => {
    staff(uid, a.p_org, 'council', true);
    if (!a.p_label || a.p_label.length > 40) no('invalid_input'); if (contact(a.p_label)) no('contact_details');
    const k = { code: 'CXNEW' + (DB.codes.length + 1) + 'ABCD', label: a.p_label, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 365 * 864e5).toISOString(), revoked_at: null, linked: null };
    DB.codes.unshift(k); return [{ code: k.code, expires_at: k.expires_at }];
  },
  council_codes: (uid, a) => { staff(uid, a.p_org, 'council', false); return DB.codes; },
  council_revoke_code: (uid, a) => { staff(uid, a.p_org, 'council', false); const k = DB.codes.find((c) => c.code === a.p_code); if (!k) no('not_found'); k.revoked_at = new Date().toISOString(); return null; },
  examiner_handoffs: (uid, a) => {
    staff(uid, a.p_org, 'examiner', true);
    return DB.handoffs.filter((h) => h.org === a.p_org && Date.parse(h.expires_at) > Date.now()).map((h) => ({ id: h.id, place: h.place, fields: h.fields, first_name: h.first_name, email: h.email, completed_on: h.completed_on, scores: h.scores, status: h.status, status_at: null, created_at: h.created_at, expires_at: h.expires_at }));
  },
  examiner_set_status: (uid, a) => {
    staff(uid, a.p_org, 'examiner', true); if (!['booked', 'attended', 'withdrawn'].includes(a.p_status)) no('invalid_input');
    const h = DB.handoffs.find((x) => x.id === a.p_id && x.org === a.p_org); if (!h) no('not_found'); h.status = a.p_status; return null;
  },
  /* admins */
  my_admin_role: (uid) => (uid === 'admin1' ? 'admin' : null),
  admin_dashboard: () => ({ signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: { open_reports: 0, open_concerns: 0 } }),
  admin_council_overview: (uid) => {
    if (uid !== 'admin1') no('not_admin');
    return { places: ['de-ni', 'de-hb', 'de-nw', 'de-be'], retention_days: 90,
      orgs: DB.orgs.map((o) => ({ org_id: o.id, name: o.name, type: o.type, area: o.area, website: null, reg_number: null, verification: o.verification, verification_note: o.note || null, created_at: '2026-12-01T10:00:00Z',
        enabled: !!DB.enabled[o.id], staff: DB.members.filter((m) => m.org === o.id).length, invites: 0, places: Object.keys(DB.listed).filter((p) => DB.listed[p].includes(o.id)), links: null, handoffs: null })),
      audit: [{ at: '2026-12-02T10:00:00Z', who: null, action: 'council_code_created', org_id: 'org-co', reason: null, detail: { label: 'Library poster' }, source: 'organisation' },
        { at: '2026-12-01T10:00:00Z', who: 'ada@example.test', action: 'council_verified', org_id: 'org-co', reason: 'Checked on the council website', detail: {}, source: 'admin' }] };
  },
  admin_council_create_org: (uid, a) => {
    if (!a.p_reason || a.p_reason.length < 3) no('reason_required');
    if (!['council', 'examiner'].includes(a.p_kind) || !a.p_name || a.p_name.length < 2 || !a.p_area || a.p_area.length < 2) no('invalid_input');
    const id = 'org-new' + DB.orgs.length; DB.orgs.push({ id, name: a.p_name, type: a.p_kind, area: a.p_area, verification: 'pending' }); DB.enabled[id] = a.p_kind;
    DB.admin.created.push(a); return { org_id: id, owner_code: 'OWNERCODE123' };
  },
  admin_council_owner_link: () => 'OWNERCODE456',
  admin_council_verify: (uid, a) => {
    if (!a.p_reason || a.p_reason.length < 3) no('reason_required');
    if (a.p_decision === 'rejected' && !(a.p_note || '').trim()) no('note_required');
    const o = orgOf(a.p_org); o.verification = a.p_decision; o.note = a.p_note || null; DB.admin.verify.push(a); return null;
  },
  admin_examiner_listing: (uid, a) => {
    if (!a.p_reason || a.p_reason.length < 3) no('reason_required');
    const l = DB.listed[a.p_place]; if (!l) no('invalid_input');
    DB.listed[a.p_place] = a.p_listed ? l.concat(l.includes(a.p_org) ? [] : [a.p_org]) : l.filter((x) => x !== a.p_org);
    DB.admin.listing.push(a); return null;
  }
};
/* Called with the public key (the link screen): only this. */
const PUBLIC = {
  council_code_info: (a) => (a.p_code === GOOD ? [{ valid: true, reason: null, org_name: 'Example Borough Council', area: 'Example Borough', colour: '#1B4F8A', logo: null }]
    : a.p_code === OLD ? [{ valid: false, reason: 'invite_expired', org_name: null, area: null, colour: null, logo: null }] : [{ valid: false, reason: 'invite_invalid', org_name: null, area: null, colour: null, logo: null }])
};
function rpc(name, auth, args) {
  const uid = (/^Bearer tok-(.+)$/.exec(auth || '') || [])[1];
  DB.rpc.push({ name, args, uid: uid || null, anon: /^Bearer anon$/.test(auth || '') });
  if (PUBLIC[name] && /^Bearer anon$/.test(auth || '')) return { status: 200, body: PUBLIC[name](args) };
  if (!uid || !DB.sessions[uid]) return { status: 401, body: { code: 'PGRST301', message: 'JWT expired' } };
  if (!RPC[name]) return { status: 404, body: { code: 'PGRST202', message: 'Could not find the function' } };
  try { return { status: 200, body: RPC[name](uid, args) }; } catch (e) { if (e instanceof Fail) return { status: 400, body: { code: 'P0001', message: e.message } }; throw e; }
}

/* TRCloud in the browser: every call goes to API above, and accessToken gives the stand-in's token. */
const STUB = `(function () {
  var uid = window.__uid || "nobody", u = null, subs = [];
  var call = function (m) { return function () { var a = [].slice.call(arguments); return window.__backend(uid, m, JSON.parse(JSON.stringify(a))); }; };
  var notify = function (ev) { subs.forEach(function (f) { try { f(u, ev); } catch (e) { console.error(e); } }); };
  var okP = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = {
    enabled: true,
    init: function () { return call("session")().then(function (r) { var had = !!u; u = r.user; if (u && !had) setTimeout(function () { notify("INITIAL_SESSION"); }, 0); return { ok: true, user: u }; }); },
    user: function () { return u; },
    onChange: function (f) { subs.push(f); return function () {}; },
    accessToken: function () { return u ? Promise.resolve({ ok: true, token: "tok-" + u.id }) : Promise.resolve({ ok: false, error: { code: "signed_out", message: "Please sign in." } }); },
    signIn: function () { return okP(); }, verifyCode: function () { return okP({ user: u }); },
    signOut: function () { return call("signOut")().then(function (r) { u = null; notify("SIGNED_OUT"); return r; }); },
    pushProgress: function () { return okP(); }, pullProgress: function () { return okP({ progress: null }); },
    mergeOnFirstSignIn: function () { return okP({ source: "device" }); }, listHousehold: function () { return okP({ household: null }); },
    getProfile: function () { return okP({ profile: null }); }, saveProfile: function () { return okP(); },
    listMeetups: function () { return okP({ meetups: [] }); },
    issueCertificate: function () { return okP({ code: "${CERT}", link: "x" }); },
    verifyCertificate: call("verifyCertificate"),
    partnerOrgs: call("partnerOrgs"), listPartnerMembers: call("listPartnerMembers"), partnerActivity: call("partnerActivity"),
    partnerDashboard: call("partnerDashboard"), myPartnerCohorts: call("myPartnerCohorts"),
    updatePartnerOrg: function (id, f) { window.__orgUpdate = f; return okP(); },
    partnerInviteInfo: function () { return okP({ valid: false, reason: "invite_invalid", org: null }); },
    contrastWithWhite: function () { return 5; }, partnerColourOk: function (c) { return /^#[0-9a-f]{6}$/i.test(c || ""); }, PARTNER_SHARE_VERSION: "2026-12"
  };
})();`;

/* Someone in Lower Saxony who passed the test and finished the trial, with the certificate's check code. */
const DONE = { v: 1, ver: 2, view: 'road', name: 'Ash Example', onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, nation: 'de-ni', road: { seeded: true }, breed: 'lab', match: { step: 0, a: {}, done: true },
  trial: { status: 'done' }, test: { mc: { status: 'done', passed: true, score: 23, total: 25 }, hz: { status: 'done', passed: true, found: [1, 2, 3, 4, 5, 6] }, rd: { status: 'done', passed: true, score: 2 } },
  certOnline: { code: CERT, link: 'x' } };

(async () => {
  await new Promise((r) => server.listen(0, r)); URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const outside = [];
  const mk = async ({ uid = 'nobody', config = ON(ACCOUNTS(CONFIG)), save = null, width = 1280, height = 900, locale = 'en-GB' } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale, acceptDownloads: true, serviceWorkers: 'block' });
    await ctx.addInitScript((id) => { window.__uid = id; }, uid);
    if (save) await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } } catch (e) { /* about:blank */ } }, save);
    await ctx.exposeFunction('__backend', (id, m, args) => { DB.calls.push(m); if (!API[m]) return bad('unknown'); return JSON.parse(JSON.stringify(API[m](id, ...args))); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => {
      const req = r.request(), u = req.url();
      if (u.startsWith(SUPA + '/rest/v1/rpc/')) { const out = rpc(u.split('/rpc/')[1], req.headers()['authorization'], JSON.parse(req.postData() || '{}')); return r.fulfill({ status: out.status, contentType: 'application/json', body: JSON.stringify(out.body) }); }
      if (u.startsWith(SUPA)) return r.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
      outside.push(u); r.fulfill({ contentType: 'text/plain', body: '' });
    });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || /Missing wording/.test(m.text())) && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    return p;
  };
  const axe = async (p, label) => {
    for (const scheme of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: scheme });
      await p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
      const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
      const found = [];
      for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) found.push(v.id + ' ' + n.target.join(' ') + (process.env.AXE_DEBUG ? ' ' + n.failureSummary + ' ' + n.html : ''));
      check(!found.length, `axe: no WCAG 2.2 AA violations on ${label} (${scheme})`, found.slice(0, 6));
    }
    await p.emulateMedia({ colorScheme: null });
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name), fullPage: true }).catch(() => null);
  const text = (p, sel = 'body') => p.locator(sel).first().innerText();
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const calls = (name) => DB.rpc.filter((x) => x.name === name);
  const newRpc = () => DB.rpc.filter((x) => /^(council_|examiner_|handoff_|admin_council|admin_examiner)/.test(x.name));
  const tab = async (p, id) => { await p.click(`[data-tab="${id}"]`); await p.waitForFunction((t) => !!document.querySelector('#tab-' + t) && !document.querySelector('#tab-' + t + ' .loading'), id); };
  const download = async (p, sel) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); return fs.readFileSync(await d.path(), 'utf8'); };
  const tabTo = async (p, sel, max = 60) => { for (let i = 0; i < max; i++) { await p.keyboard.press('Tab'); if (await p.evaluate((s) => document.activeElement && document.activeElement.matches(s), sel)) return true; } return false; };
  const isNew = (u) => /features\/council\/|partners\/council\.js|admin\/council\.js|strings-council|examiners\.json/.test(u);

  /* ---------- 1. The flag off: nothing new anywhere ---------- */
  {
    const OFF = ACCOUNTS(CONFIG);
    check(/councilPortal: false/.test(fs.readFileSync(path.join(ROOT, 'js/app/core/flags.js'), 'utf8')) && /councilPortal: false,?\s*\n/.test(CONFIG), 'flag off by default in flags.js and config.js');
    check(/councilPortal:\s*\{ off: true,\s*on: false \}/.test(fs.readFileSync(path.join(ROOT, 'js/app/core/remote-flags.js'), 'utf8')), 'the remote switches can only turn councilPortal off');
    served.length = 0; DB.rpc.length = 0;
    let p = await mk({ uid: 'person1', save: DONE, config: OFF, width: 390, height: 844 });
    await p.goto(URL + '#council=' + GOOD);
    await p.waitForTimeout(400);
    check(await p.evaluate(() => TR.S.view) !== 'council' && await p.locator('#cx-band').count() === 0, 'flag off: a council link opens nothing new');
    check(await p.evaluate(() => localStorage.getItem('trialrun.council.v1')) === null, 'flag off: nothing is stored for a council link');
    await p.evaluate(() => TR.go('me')); await p.waitForTimeout(300);
    check(await p.locator('#me-council, #me-handoffs').count() === 0, 'flag off: no new card in Me');
    await p.evaluate(() => TR.go('pass')); await p.waitForSelector('.cert');
    check(await p.locator('#cx-pass').count() === 0, 'flag off: no examiner card on the certificate');
    check(!served.some(isNew), 'flag off: the app fetches no council file or wording', served.filter(isNew));
    check(!newRpc().length, 'flag off: the app makes no council or hand-off calls', newRpc().map((x) => x.name));
    await p.context().close();

    served.length = 0;
    p = await mk({ uid: 'cora', config: OFF });
    await p.goto(URL + 'partners/');
    await p.waitForSelector('.ptabs');
    const tabs = await p.locator('.ptabs [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));
    check(JSON.stringify(tabs) === JSON.stringify(['people', 'invite', 'check', 'org', 'plan']), 'flag off: a council in the portal has the usual five tabs', tabs);
    check(!served.some(isNew) && !newRpc().length, 'flag off: the portal fetches no council file or wording and makes no council call', served.filter(isNew));
    await p.context().close();

    served.length = 0;
    p = await mk({ uid: 'admin1', config: OFF });
    await p.goto(URL + 'admin/');
    await p.waitForSelector('.anav');
    check(!(await p.locator('.anav [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab))).includes('council'), 'flag off: no Councils & examiners tab in the admin console');
    check(!served.some(isNew) && !newRpc().length, 'flag off: the admin console fetches no council file', served.filter(isNew));
    await p.context().close();
  }

  /* ---------- 2. A council link in the app ---------- */
  DB.rpc.length = 0;
  let p = await mk({ save: DONE, width: 390, height: 844 });
  await p.goto(URL + '#council=' + GOOD);
  await p.waitForSelector('#cx-band');
  check(/Example Borough Council/.test(await text(p, '#cx-band')), 'link: the council\'s name, in its band');
  check(calls('council_code_info').length >= 1 && calls('council_code_info').every((x) => x.anon), 'link: its details come with the public key only');
  check(/sign in first/i.test(await text(p, '#cx-consent')) && await p.locator('#cx-agree').count() === 0, 'link: signed out, it asks to sign in first and offers no box');
  check(await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.council.v1')).code) === GOOD && !(await p.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('trialrun.v1'))).includes('CXGOOD'))), 'link: the waiting link is kept on this device, not in the saved progress');
  await axe(p, 'council link, signed out');
  await p.context().close();

  p = await mk({ uid: 'person1', save: DONE, width: 390, height: 844 });
  await p.goto(URL + '#council=' + OLD);
  await p.waitForSelector('#cx-bad');
  check(/expired/.test(await text(p, '#cx-bad')) && !calls('council_link').length, 'link: an expired link says so and links nothing');
  await p.context().close();

  p = await mk({ uid: 'person1', save: DONE, width: 390, height: 844 });
  await p.goto(URL + '#council=' + GOOD);
  await p.waitForSelector('#cx-agree');
  const body = await text(p, '#view');
  check(/how many people linked/.test(body) && /how many finished all 10 stops/.test(body) && /how many passed the test/.test(body) && /how many got a certificate/.test(body), 'link: says exactly what the council sees');
  check(/your name or email address/.test(body) && /your answers, scores or diary/.test(body) && /fewer than 5/.test(body), 'link: says what it never sees, and the small-number rule');
  const wording = await text(p, '#cx-wording');
  check(wording === EN['council.wording'].replace(/\{org\}/g, 'Example Borough Council').replace('{brand}', 'Pawprentice') || /^I agree to link my progress in .+ to Example Borough Council\./.test(wording), 'link: the consent wording names the council', wording);
  check(!(await p.isChecked('#cx-agree')), 'link: the box starts unticked');
  await axe(p, 'council link, signed in');
  check(!(await overflow(p)), 'link: fits 390 px');
  await p.click('[data-act="cxlink"]');
  check(/Tick the box/.test(await text(p, '#cx-msg')) && !calls('council_link').length && await p.evaluate(() => document.activeElement.id) === 'cx-agree', 'link: nothing is linked without the box, and focus goes to it');
  /* by keyboard alone */
  await p.evaluate(() => document.activeElement.blur());
  check(await tabTo(p, '#cx-agree'), 'keyboard: the box can be reached with Tab');
  await p.keyboard.press('Space');
  check(await tabTo(p, '[data-act="cxlink"]', 5), 'keyboard: then the Link button');
  await p.keyboard.press('Enter');
  await p.waitForSelector('#me-council [data-act="cxstop"]');
  const ln = calls('council_link').pop().args;
  check(ln.p_code === GOOD && ln.p_version === VERSION && ln.p_wording === wording, 'link: records the exact wording shown and its version', ln);
  check(await p.evaluate(() => TR.S.view) === 'me' && /Example Borough Council: linked since/.test(await text(p, '#me-council')), 'Me: the council, and since when');
  check(await p.evaluate(() => localStorage.getItem('trialrun.council.v1')) === null, 'link: the waiting link is gone once used');
  await p.waitForFunction(() => true);
  await p.waitForTimeout(1900);
  const pr = calls('council_progress').pop();
  check(pr && pr.args.p_stops >= 0 && pr.args.p_stops <= 10 && JSON.stringify(pr.args.p_parts) === JSON.stringify(['theory', 'hazards', 'reading']) && Object.keys(pr.args).length === 2, 'progress: only the stops done and the test parts passed are sent while linked', pr && pr.args);
  await axe(p, 'Me with a council');
  await p.click('[data-act="cxstop"]');
  await p.waitForFunction(() => !document.querySelector('#me-council [data-act="cxstop"]'));
  const un = calls('council_unlink').pop().args;
  check(un.p_org === 'org-co' && /Please delete my link/.test(un.p_wording) && !DB.links.length, 'Me: stopping records the wording and deletes the link', un);
  const before = calls('council_progress').length;
  await p.evaluate(() => { TR.S.test.mc.passed = false; TR.go('road'); TR.go('me'); });
  await p.waitForTimeout(1900);
  check(calls('council_progress').length === before, 'progress: nothing is sent once stopped');
  await p.context().close();

  /* ---------- 3. The examiner hand-off ---------- */
  DB.rpc.length = 0;
  p = await mk({ uid: 'person1', save: DONE, width: 390, height: 844 });
  await p.goto(URL);
  await p.evaluate(() => TR.go('pass'));
  await p.waitForSelector('#cx-pass');
  const card = await text(p, '#cx-pass');
  const ni = PLACES.items.find((x) => x.id === 'de-ni').rules.find((r) => r.id === 'de-ni-r1');
  check(/not the official test/.test(card) && card.includes(EXAMINERS.general[0].text.replace('{brand}', 'Pawprentice').slice(0, 60)) && card.includes(ni.text) && /To check/.test(card), 'Pass: "not the official test", and the Lower Saxony rule from places.json with its own To check mark', card);
  await axe(p, 'Pass with the examiner card');
  await p.click('#cx-pass [data-go="handoff"]');
  await p.waitForSelector('#ho-none');
  check(/No examiner organisations are listed for Lower Saxony yet/.test(await text(p, '#ho-none')) && await p.locator('input[name="ho-org"]').count() === 0, 'hand-off: the examiner list is empty by default, and says so');
  check(!calls('handoff_create').length, 'hand-off: nothing is sent with no examiner listed');
  await axe(p, 'hand-off, no examiner listed');
  await p.context().close();

  DB.listed['de-ni'] = ['org-ex', 'org-ex2'];
  p = await mk({ uid: 'person1', save: DONE, width: 390, height: 844 });
  await p.goto(URL);
  await p.evaluate(() => TR.go('handoff'));
  await p.waitForSelector('input[name="ho-org"]');
  check(await p.locator('input[name="ho-field"]:checked').count() === 0, 'hand-off: no field is ticked to start');
  check(/(tick at least one)/.test(await text(p, '#ho-wording')), 'hand-off: the wording says nothing is chosen yet');
  const fieldsText = await text(p, '#ho-form');
  check(/First name: Ash/.test(fieldsText) && /Email address: ash@example\.test/.test(fieldsText) && /Course completion date: 1 December 2026/.test(fieldsText) && /theory questions 23\/25, hazards 6, reading your dog 2/.test(fieldsText), 'hand-off: each field shows exactly what it would share');
  await p.check('input[name="ho-org"][value="org-ex"]');
  await p.check('input[name="ho-field"][value="email"]');
  await p.check('input[name="ho-field"][value="completed_on"]');
  const hw = await text(p, '#ho-wording');
  check(/gives Example Examiners my email address and course completion date, so that Example Examiners can contact me about the official test/.test(hw) && /deleted on .+ at the latest/.test(hw), 'hand-off: the wording follows the examiner and the fields chosen', hw);
  await p.click('[data-act="hosend"]');
  check(/Tick the box/.test(await text(p, '#ho-msg')) && !calls('handoff_create').length, 'hand-off: nothing is sent without agreeing');
  await axe(p, 'hand-off, choosing');
  check(!(await overflow(p)), 'hand-off: fits 390 px');
  await p.check('#ho-agree');
  await p.click('[data-act="hosend"]');
  await p.waitForSelector('[data-act="howithdraw"]');
  const hc = calls('handoff_create').pop().args;
  check(hc.p_org === 'org-ex' && hc.p_place === 'de-ni' && JSON.stringify(hc.p_fields) === '["email","completed_on"]' && hc.p_version === VERSION && hc.p_wording === hw, 'hand-off: exactly the fields chosen, with the wording shown and its version', hc);
  check(DB.handoffs[0].first_name === null && DB.handoffs[0].scores === null && DB.handoffs[0].email === 'ash@example.test', 'hand-off: the shared copy holds only those fields');
  await p.evaluate(() => TR.go('me'));
  await ME.openMeFor(p, '#me-handoffs'); await p.waitForSelector('#me-handoffs');
  check(/Example Examiners \(Sent\): email address and course completion date/.test(await text(p, '#me-handoffs')), 'Me: the hand-off, its status and what was shared');
  await p.context().close();

  /* The examiner sees only its own, with only those fields */
  p = await mk({ uid: 'evan' });
  await p.goto(URL + 'partners/');
  await p.waitForSelector('#cx-handoffs');
  let tabs = await p.locator('.ptabs [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));
  check(JSON.stringify(tabs) === '["handoffs","org"]', 'examiner: only Hand-offs and Organisation', tabs);
  const row = await text(p, '#cx-handoffs tbody tr');
  check(/ash@example\.test/.test(row) && /Lower Saxony/.test(row) && (row.match(/Not shared/g) || []).length === 2 && !/Ash\b(?!@)/.test(row.replace('ash@example.test', '')), 'examiner: the email and date only; the first name and scores say Not shared', row);
  check(/Listed for: Lower Saxony/.test(await text(p, '#cx-listed')), 'examiner: where it is listed');
  await axe(p, 'examiner Hand-offs');
  await p.selectOption('select[id^="cx-st-"]', 'booked');
  await p.click('[data-act="cxmark"]');
  await p.waitForFunction(() => /Booked/.test(document.querySelector('#cx-handoffs .chip')?.textContent || ''));
  check(calls('examiner_set_status').pop().args.p_status === 'booked' && DB.handoffs[0].status === 'booked', 'examiner: marks it booked');
  await tab(p, 'org');
  check(await p.isDisabled('#o-type') && /Examiner organisation/.test(await text(p, '#o-type')), 'examiner: its type is shown and cannot be changed');
  await p.setViewportSize({ width: 320, height: 720 });
  await tab(p, 'handoffs');
  check(!(await overflow(p)), 'examiner: fits 320 px');
  await p.context().close();
  p = await mk({ uid: 'fay' });
  await p.goto(URL + 'partners/');
  await p.waitForSelector('#cx-none');
  check(!/ash@example/.test(await text(p, '#main')), 'examiner: another examiner sees none of it');
  await p.context().close();

  /* Expiry, then withdrawing */
  const keep = DB.handoffs[0].expires_at;
  DB.handoffs[0].expires_at = new Date(Date.now() - 1000).toISOString();
  p = await mk({ uid: 'evan' });
  await p.goto(URL + 'partners/');
  await p.waitForSelector('#cx-none');
  check(true, 'expiry: an expired hand-off is no longer shown to the examiner');
  await p.context().close();
  p = await mk({ uid: 'person1', save: DONE, width: 390, height: 844 });
  await p.goto(URL);
  await p.evaluate(() => TR.go('me'));
  await ME.openMeFor(p, '#me-handoffs'); await p.waitForSelector('#me-handoffs');
  check(/\(Expired\)/.test(await text(p, '#me-handoffs')), 'expiry: the person sees it expired');
  DB.handoffs[0].expires_at = keep;
  await p.click('[data-act="howithdraw"]');
  await p.waitForFunction(() => !document.querySelector('#me-handoffs'));
  check(!DB.handoffs.length && /delete my details/.test(calls('handoff_withdraw').pop().args.p_wording), 'withdraw: deletes the shared copy, recorded with its wording');
  check(!outside.length, 'nothing is sent anywhere but the stand-in', outside.slice(0, 5));
  await p.context().close();

  /* ---------- 4. The council in the portal ---------- */
  DB.rpc.length = 0;
  p = await mk({ uid: 'cora' });
  await p.goto(URL + 'partners/');
  await p.waitForSelector('#cx-n-started');
  tabs = await p.locator('.ptabs [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));
  check(JSON.stringify(tabs) === '["area","links","org"]', 'council: Area dashboard, Invite links and Organisation only (no per-person tabs)', tabs);
  check(await text(p, '#cx-n-started') === '6' && await text(p, '#cx-n-finished') === '5', 'council: counts of 5 or more are shown');
  check(/fewer than 5/.test(await text(p, '#cx-n-passed')) && /fewer than 5/.test(await text(p, '#cx-n-certificates')), 'council: counts under 5 show "fewer than 5"');
  check(await p.locator('#cx-months tbody tr').count() === 12 && /fewer than 5/.test(await text(p, '#cx-months tbody tr:nth-child(2)')), 'council: 12 months, small numbers suppressed there too');
  check(!/@/.test(await text(p, '#tab-area')) && !calls('partnerDashboard').length, 'council: no email address or person anywhere on the dashboard');
  await axe(p, 'council Area dashboard');
  const csv = await download(p, '[data-act="cxcsv"]');
  const lines = csv.replace(/^﻿/, '').trim().split(/\r\n/);
  check(lines[0] === '"period","started","finished","passed","certificates"' && lines.length === 14 && /"fewer than 5 or hidden"/.test(csv) && /"Total","6","5"/.test(csv) && !/@/.test(csv), 'council: the CSV holds the totals only, suppressed the same way', lines.slice(0, 3));
  await tab(p, 'links');
  check(/Old leaflet/.test(await text(p, '#cx-links')), 'links: the council\'s links, with how many linked through each');
  await p.fill('#cx-label', 'call 01234 567890');
  await p.click('form[data-form="cxcode"] button[type="submit"]');
  await p.waitForSelector('#pmsg.alert');
  check(/Leave out names and contact details/.test(await text(p, '#pmsg')), 'links: no contact details in a label');
  await p.fill('#cx-label', 'Library poster');
  await p.click('form[data-form="cxcode"] button[type="submit"]');
  await p.waitForFunction(() => /Library poster/.test((document.querySelector('#cx-links') || {}).textContent || ''));
  check(/#council=CXNEW/.test(await text(p, '#cx-links')), 'links: a new link opens the app with #council=');
  await axe(p, 'council Invite links');
  await p.click('[data-act="cxrevoke"]');
  await p.waitForFunction(() => /Stopped/.test(document.querySelector('#cx-links')?.textContent || ''));
  check(calls('council_revoke_code').length === 1, 'links: a link can be stopped');
  await p.setViewportSize({ width: 320, height: 720 });
  await tab(p, 'area');
  check(!(await overflow(p)), 'council: fits 320 px');
  await p.context().close();
  p = await mk({ uid: 'pia' });
  await p.goto(URL + 'partners/');
  await p.waitForSelector('#cx-pending');
  check(/Waiting for Pawprentice/.test(await text(p, '#cx-pending')) && !calls('council_dashboard').some((x) => x.uid === 'pia'), 'council: a pending council sees the wait, not numbers');
  await p.context().close();

  /* ---------- 5. The admin console ---------- */
  served.length = 0; DB.rpc.length = 0;
  p = await mk({ uid: 'admin1' });
  await p.goto(URL + 'admin/');
  await p.waitForSelector('.anav');
  const nav = await p.locator('.anav [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));
  check(nav.includes('council') && nav.indexOf('council') === nav.indexOf('audit') - 1, 'admin: a Councils & examiners tab, before the audit log', nav);
  check(!served.some((u) => /admin\/council\.js/.test(u)), 'admin: its module is fetched only when the tab is opened');
  await p.click('[data-tab="council"]');
  await p.waitForSelector('#cx-orgs');
  check(served.some((u) => /admin\/council\.js/.test(u)) && await p.locator('#cx-orgs tbody tr').count() === 4, 'admin: the council and examiner organisations');
  check(/fewer than 5|Linked people/.test(await text(p, '#cx-orgs')) && /90 days/.test(await text(p, '#tab-council')), 'admin: suppressed use counts, and the placeholder retention period');
  check(/Library poster|council code created/.test(await text(p, '#cx-audit')) && /Checked on the council website/.test(await text(p, '#cx-audit')), 'admin: the audit log, with the organisations\' actions and admin decisions');
  await axe(p, 'admin Councils & examiners');
  await p.click('[data-act="cx-create"]');
  await p.selectOption('#dlg-kind', 'examiner');
  await p.fill('#dlg-name', 'New Examiners');
  await p.fill('#dlg-area', 'Celle (example)');
  await p.fill('#dlg-reason', 'Asked by the authority');
  await p.click('#dlg-ok');
  await p.waitForSelector('#cx-made-link');
  check(/\/partners\/#join=OWNERCODE123$/.test(await p.inputValue('#cx-made-link')) && DB.admin.created[0].p_kind === 'examiner' && DB.admin.created[0].p_reason === 'Asked by the authority', 'admin: set up an examiner organisation, with a one-time owner link and the reason');
  await p.click('[data-act="cx-made-done"]');
  await p.click('tr[data-org="org-pc"] [data-act="cx-reject"]');
  await p.fill('#dlg-reason', 'Could not confirm');
  await p.click('#dlg-ok');
  await p.waitForSelector('#amsg.alert');
  check(/Write a note/.test(await text(p, '#amsg')) && !DB.admin.verify.length, 'admin: a rejection needs a note for the organisation');
  await p.click('tr[data-org="org-pc"] [data-act="cx-verify"]');
  await p.fill('#dlg-reason', 'Checked on the council website');
  await p.click('#dlg-ok');
  await p.waitForFunction(() => /Saved/.test((document.querySelector('#amsg') || {}).textContent || ''));
  check(DB.admin.verify[0].p_decision === 'verified' && DB.admin.verify[0].p_org === 'org-pc', 'admin: verifying records the decision and reason');
  await p.click('#cx-place-de-ni [data-act="cx-unlist"][data-id="org-ex2"]');
  await p.fill('#dlg-reason', 'No longer recognised');
  await p.click('#dlg-ok');
  await p.waitForFunction(() => /Removed/.test((document.querySelector('#amsg') || {}).textContent || ''));
  check(JSON.stringify(DB.listed['de-ni']) === '["org-ex"]' && DB.admin.listing[0].p_listed === false, 'admin: an examiner can be taken off a place\'s list');
  await p.selectOption('#cx-add-de-hb', 'org-ex2');
  await p.click('#cx-place-de-hb [data-act="cx-list"]');
  await p.fill('#dlg-reason', 'Recognised by the authority');
  await p.click('#dlg-ok');
  await p.waitForFunction(() => /Added/.test((document.querySelector('#amsg') || {}).textContent || ''));
  check(DB.listed['de-hb'].includes('org-ex2'), 'admin: and listed for another place');
  await p.context().close();

  /* ---------- 6. German and Welsh ---------- */
  for (const [loc, browser, S] of [['de', 'de-DE', DE], ['cy', 'cy-GB', CY]]) {
    DB.links = [];
    p = await mk({ uid: 'person1', save: DONE, width: 320, height: 720, config: LOCALES(ON(ACCOUNTS(CONFIG)), loc), locale: browser });
    await p.goto(URL + '#council=' + GOOD);
    await p.waitForSelector('#cx-agree');
    const v = await text(p, '#view');
    check(v.includes(S['council.title']) && v.includes(S['council.see.finished']) && !v.includes(EN['council.what_title']), `${loc}: the link screen is translated`);
    check((await text(p, '#cx-wording')).includes('Example Borough Council') && !(await text(p, '#cx-wording')).includes('I agree'), `${loc}: so is the consent wording`);
    check(!(await overflow(p)), `${loc}: the link screen fits 320 px`);
    await axe(p, `council link (${loc})`);
    await p.evaluate(() => TR.go('pass'));
    await p.waitForSelector('#cx-pass');
    check((await text(p, '#cx-pass')).includes(S['council.ho.card_title']) && !/not the official test/.test(await text(p, '#cx-pass')), `${loc}: the examiner card is translated`);
    await p.evaluate(() => TR.go('handoff'));
    await p.waitForSelector('#ho-wording');
    check((await text(p, '#ho-form')).includes(S['council.ho.fields']) && !(await overflow(p)), `${loc}: the hand-off screen is translated and fits 320 px`);
    await axe(p, `hand-off (${loc})`);
    await p.context().close();
  }

  /* ---------- 7. The app, the content files and the database agree ---------- */
  check(new RegExp("'" + VERSION + "'").test(MIGRATION) && fs.readFileSync(path.join(ROOT, 'js/app/features/council/index.js'), 'utf8').includes('"' + VERSION + '"'), 'the consent version matches council_version()');
  const places = /council_examiner_places\(\)[\s\S]*?array\[([^\]]+)\]/.exec(MIGRATION)[1].replace(/'/g, '').split(',').map((s) => s.trim());
  check(JSON.stringify(places) === JSON.stringify(EXAMINERS.items.map((x) => x.id)), 'examiners.json lists the places council_examiner_places() allows', places);
  check(EXAMINERS.items.every((x) => x.rules.every((r) => PLACES.items.find((pl) => pl.id === x.id).rules.some((pr) => pr.id === r))), 'every rule examiners.json shows is a rule in places.json (no new legal fact)');
  check(/council_handoff_fields\(\)[\s\S]*?array\['first_name', 'email', 'completed_on', 'scores'\]/.test(MIGRATION), 'the four fields match council_handoff_fields()');
  check(/PLACEHOLDER/.test(MIGRATION) && /interval '90 days'/.test(MIGRATION), 'the retention period is a marked placeholder');
  check(!JSON.stringify(EXAMINERS).match(/https?:|@|\+49|\d{4,} \d{3,}/), 'examiners.json names no examiner, phone number, address or URL');

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('errors []');
})().catch((e) => { console.error(e); process.exit(1); });
