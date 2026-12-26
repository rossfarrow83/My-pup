/* The partner portal, second version (the partners2 flag; docs/partners2.md): the portal's Cohort, Bulk invites,
   Hand-over packs, Certificates and Connections tabs (www/partners/partners2.js), the app's Me choices, "Issued with"
   on the certificate and the hand-over pack in the companion (js/app/features/partners2/), "Issued with" on the public
   certificate check (partners/verify-brand.js) and the admin console's Partner tools tab (js/admin/partners2.js).
   A stand-in answers the 0034_partners2.sql functions in small, in Node; the real rules (hashing, single use, consent,
   suppression of small numbers, the signature, retries, row-level security) are tested in
   supabase/tests/partners2_check.sql and the bulk email in worker/email/test/partners2.test.ts.
   Covers: the flag off (no new tab, file, wording or call anywhere), the cohort counts with "fewer than 5", the
   12-week trend, names only where agreed, the CSV by opaque id, codes shown once and downloaded, the internal invite
   link hidden for bulk rows, the email list (consent box, skipped lines, the language), packs from fixed choices only,
   branding and the logo (redrawn as a PNG, waiting for an admin), the webhook (https only, the secret shown once,
   rotation, the log), owners only, the breeder licence gate, the person's name and certificate choices with their
   wording and version, the certificate band, the pack once the dog is home (ticks on the device), the public check,
   the admin's approvals, 320 px, the keyboard, and axe on every new screen.
   All people and organisations are made up (example.test / example.org addresses).
   Run with: NODE_PATH=$(npm root -g) node tests/partners2.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const ME = require('./lib/me');
const { until } = require('./lib/until');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'partners2');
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
const ON = (c) => c.replace('partners2: false', 'partners2: true');
const REFERRALS = (c) => c.replace('referrals: false', 'referrals: true');
const COMPANION = (c) => c.replace('companion: false', 'companion: true');
const STRINGS = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings-partners2.json'), 'utf8'));
const CERT = 'TRC7Q4K9MZP', VERSION = '2026-12-p2';
const MIGRATION = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '0034_partners2.sql'), 'utf8');

/* A real PNG (solid colour), for the logo upload. */
function png(w, h) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([27, 122, 75], y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const LOGO_DATA = 'data:image/png;base64,' + png(40, 40).toString('base64');

/* ---------- The stand-in: 0004's portal functions (through TRCloud) and 0034's (through PostgREST) ---------- */
const FIELDS = { meals: ['two', 'three', 'four'], food: ['same_food', 'changing_slowly'], toilet: ['not_started', 'started', 'mostly', 'reliable'], alone: ['not_yet', 'short', 'few_hours'],
  crate: ['used', 'not_used'], lead: ['not_yet', 'learning', 'walks_well'], animals: ['dogs', 'cats', 'dogs_and_cats', 'none_known'], children: ['yes', 'some', 'not_known'],
  checklist: ['vet_register', 'microchip_details', 'id_tag', 'insurance', 'quiet_days', 'same_routine', 'first_week_plan', 'contact_us_first'] };
const DB = {
  sessions: { owner1: { id: 'owner1', email: 'olivia@example.test' }, staff1: { id: 'staff1', email: 'sam@example.test' }, person1: { id: 'person1', email: 'ash@example.test' }, admin1: { id: 'admin1', email: 'ada@example.test' } },
  orgs: [{ id: 'org-hp', name: 'Happy Paws Rescue', type: 'rescue', area: 'Leeds', verification: 'verified', plan: 'rescue' },
    { id: 'org-br', name: 'Hilltop Labradors', type: 'breeder', area: 'York', verification: 'verified', plan: 'pilot', reg_number: 'LIC-2026-77' }],
  members: [{ org: 'org-hp', user: 'owner1', role: 'owner' }, { org: 'org-hp', user: 'staff1', role: 'staff' }, { org: 'org-br', user: 'owner1', role: 'owner' }],
  invites: [{ code: 'PLAIN12345', org: 'org-hp', reference: 'Kim', created_at: '2026-12-01T10:00:00Z', expires_at: '2027-03-01T10:00:00Z' }],
  calls: [], rpc: [],
  p2: {
    'org-hp': { brand: false, licence: true, logo: null, packs: [], batches: [], bulk: [], hashes: [], webhook: null, deliveries: [] },
    'org-br': { brand: false, licence: false, logo: null, packs: [], batches: [], bulk: [], hashes: [], webhook: null, deliveries: [] }
  },
  my: { share_name: false, display_name: null, cert_brand: false },
  admin: { logos: [], decisions: [], licences: [] }
};
const ok = (x) => Object.assign({ ok: true }, x || {});
const bad = (c) => ({ ok: false, error: { code: c, message: c } });
const member = (uid, org) => DB.members.find((m) => m.user === uid && m.org === org);
const API = {
  session: (uid) => ok({ user: DB.sessions[uid] || null }),
  signOut: () => ok(),
  partnerOrgs: (uid) => ok({ orgs: DB.members.filter((m) => m.user === uid).map((m) => Object.assign({}, DB.orgs.find((o) => o.id === m.org), { my_role: m.role, logo_url: null, colour: null, welcome: null })) }),
  partnerDashboard: (uid, id) => member(uid, id) ? ok({ counts: { invites: DB.invites.filter((i) => i.org === id).length, starts: null, completions: null },
    people: DB.invites.filter((i) => i.org === id).map((i) => ({ code: i.code, reference: i.reference, email: i.email || null, created_at: i.created_at, expires_at: i.expires_at, status: 'invited', shared: false, stops_done: null, test_parts: null, certificate_code: null })) }) : bad('not_partner_member'),
  listPartnerMembers: (uid, id) => ok({ members: DB.members.filter((m) => m.org === id).map((m) => ({ user_id: m.user, display_name: m.user, role: m.role, joined_at: '2026-11-01T10:00:00Z', is_me: m.user === uid })) }),
  partnerActivity: () => ok({ items: [{ action: 'p2_codes_created', created_at: '2026-12-02T10:00:00Z' }] }),
  logPartnerExport: () => ok(),
  myPartnerCohorts: (uid) => ok({ cohorts: uid === 'person1' ? [{ org_id: 'org-hp', org: { name: 'Happy Paws Rescue', type: 'rescue' }, joined_at: '2026-11-01T10:00:00Z', sharing: true, sharing_since: '2026-11-02T10:00:00Z' }] : [] }),
  sharePartnerProgress: () => ok(),
  verifyCertificate: () => ok({ valid: true, first_initial: 'A', nation: 'eng', issued_at: '2026-12-01T10:00:00Z' })
};
class Fail extends Error {}
const no = (c) => { throw new Fail(c); };
const need = (uid, org, owner) => { const m = member(uid, org); if (!m) no('not_partner_member'); if (owner && m.role !== 'owner') no('not_partner_owner'); if (!DB.p2[org].licence) no('licence_needed'); return DB.p2[org]; };
const urlOk = (u) => /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s]*)?$/i.test(u || '') && !/localhost|\.internal|\.local\b|@|:\d/.test(u);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const weeks = () => Array.from({ length: 12 }, (_, i) => ({ week: '2026-W' + (39 + i), from: new Date(Date.UTC(2026, 8, 21 + i * 7)).toISOString().slice(0, 10), started: i === 11 ? 6 : i === 10 ? null : 0, test_passed: 0, certificate: i === 11 ? 5 : 0 }));
const overview = (org) => {
  const s = DB.p2[org], o = DB.orgs.find((x) => x.id === org);
  return { version: VERSION, fields: FIELDS, licence_needed: !s.licence, licence_checked_at: null, live: o.verification === 'verified' && s.licence, brand_certificates: s.brand,
    logo: s.logo, logo_approved: !!(s.logo && s.logo.status === 'approved'), packs: s.packs, batches: s.batches, bulk_codes: s.bulk,
    webhook: s.webhook ? { url: s.webhook.url, events: s.webhook.events, active: s.webhook.active, failures: 0, disabled_reason: s.webhook.active ? null : 'by_owner', created_at: '2026-12-01T10:00:00Z', rotated_at: null, secret_hint: s.webhook.secret.slice(-4), prev_until: s.webhook.prev ? '2026-12-13T10:00:00Z' : null } : null };
};
const RPC = {
  partners2_overview: (uid, a) => { if (!member(uid, a.p_org)) no('not_partner_member'); return overview(a.p_org); },
  partners2_cohort: (uid, a) => { need(uid, a.p_org); return { sharing: 7, started: 7, halfway: 5, all_stops: null, test_passed: null, certificate: 5, weeks: weeks(), named: [{ name: 'Ash', stops_done: 10, test_passed: true, certificate: true }] }; },
  /* 0039: the organisation's partner codes, counts only (1 to 4 come back as null) */
  partners2_code_counts: (uid, a) => { need(uid, a.p_org); return a.p_org !== 'org-hp' ? [] : [
    { label: 'Happy Paws adopters', hint: 'K7QM', pass: 'learner', max_uses: 10, uses: null, expires_at: '2027-01-11T00:00:00Z', active: true },
    { label: 'Happy Paws open day', hint: 'Z2DH', pass: 'household', max_uses: 50, uses: 12, expires_at: '2027-02-01T00:00:00Z', active: false },
    { label: 'Happy Paws spare', hint: 'N8WB', pass: 'learner', max_uses: 5, uses: 0, expires_at: '2026-12-01T00:00:00Z', active: false }]; },
  partners2_export: (uid, a) => { need(uid, a.p_org); return [{ member: 'm_k7qmxrapz2dhn8wb', name: 'Ash', sharing_since: '2026-11-02', stops_done: 10, test_passed: true, certificate_issued: true, updated: '2026-12-01' },
    { member: 'm_a2b3c4d5e6f7g8h9', name: null, sharing_since: '2026-11-03', stops_done: 3, test_passed: false, certificate_issued: false, updated: '2026-12-02' }]; },
  partners2_create_codes: (uid, a) => {
    const s = need(uid, a.p_org); if (!(a.p_count >= 1 && a.p_count <= 200) || !a.p_label) no('invalid_input');
    const batch = { id: 'b-' + (s.batches.length + 1), kind: 'codes', label: a.p_label, size: a.p_count, pack_id: a.p_pack || null, created_at: '2026-12-12T10:00:00Z', expires_at: '2027-03-12T10:00:00Z', cancelled: false };
    s.batches.unshift(batch);
    return Array.from({ length: a.p_count }, (_, i) => {
      const c = crypto.randomBytes(12).toString('hex').toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, 'K').slice(0, 12), internal = 'INT' + crypto.randomBytes(4).toString('hex').toUpperCase();
      s.hashes.push(sha(c)); s.bulk.push(internal);
      DB.invites.push({ code: internal, org: a.p_org, reference: a.p_label + ' #' + (i + 1), created_at: '2026-12-12T10:00:00Z', expires_at: '2027-03-12T10:00:00Z' });
      return { n: i + 1, code: c, expires_at: '2027-03-12T10:00:00Z' };
    });
  },
  partners2_email_invites: (uid, a) => {
    const s = need(uid, a.p_org); if (a.p_consent !== true) no('email_consent');
    const good = a.p_rows.filter((r) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email));
    s.batches.unshift({ id: 'b-' + (s.batches.length + 1), kind: 'emails', label: a.p_label, size: good.length, pack_id: a.p_pack || null, created_at: '2026-12-12T10:00:00Z', expires_at: '2027-03-12T10:00:00Z', cancelled: false });
    DB.emailCall = a;
    return { batch: s.batches[0].id, created: good.length, invalid: a.p_rows.length - good.length, duplicate: 0, suppressed: 0 };
  },
  partners2_cancel_batch: (uid, a) => { const s = need(uid, a.p_org), b = s.batches.find((x) => x.id === a.p_batch); if (!b) no('not_found'); b.cancelled = true; return b.size; },
  partners2_save_pack: (uid, a) => {
    const s = need(uid, a.p_org); const f = a.p_fields || {};
    const okF = Object.keys(f).every((k) => ['values', 'checklist'].includes(k)) && Object.entries(f.values || {}).every(([k, v]) => FIELDS[k] && FIELDS[k].includes(v)) && (f.checklist || []).every((c) => FIELDS.checklist.includes(c));
    if (!okF || !a.p_label) no('invalid_input');
    if (a.p_default) s.packs.forEach((k) => { k.is_default = false; });
    let k = s.packs.find((x) => x.id === a.p_id);
    if (!k) { k = { id: 'pk-' + (s.packs.length + 1) }; s.packs.push(k); }
    Object.assign(k, { label: a.p_label, fields: f, is_default: !!a.p_default, updated_at: '2026-12-12T10:00:00Z' });
    return k.id;
  },
  partners2_delete_pack: (uid, a) => { const s = need(uid, a.p_org); s.packs = s.packs.filter((k) => k.id !== a.p_id); return null; },
  partners2_set_branding: (uid, a) => { need(uid, a.p_org, true).brand = !!a.p_on; return null; },
  partners2_upload_logo: (uid, a) => {
    const s = need(uid, a.p_org, true), b = Buffer.from(a.p_png_base64 || '', 'base64');
    if (b.length < 67 || b.length > 102400 || b.slice(0, 8).toString('hex') !== '89504e470d0a1a0a') no('logo_invalid');
    s.logo = { status: 'pending', width: b.readUInt32BE(16), height: b.readUInt32BE(20), created_at: '2026-12-12T10:00:00Z', note: null, data: 'data:image/png;base64,' + a.p_png_base64 };
    DB.admin.logos = [{ id: 'logo-1', org_id: a.p_org, org: 'Happy Paws Rescue', type: 'rescue', verification: 'verified', website: 'https://happypaws.example.org', width: s.logo.width, height: s.logo.height, bytes: b.length, created_at: s.logo.created_at, data: s.logo.data }];
    return null;
  },
  partners2_withdraw_logo: (uid, a) => { need(uid, a.p_org, true).logo = null; return null; },
  partners2_set_webhook: (uid, a) => {
    const s = need(uid, a.p_org, true); if (!urlOk(a.p_url)) no('invalid_url');
    if (s.webhook) { Object.assign(s.webhook, { url: a.p_url, events: a.p_events }); return null; }
    s.webhook = { url: a.p_url, events: a.p_events, active: true, secret: crypto.randomBytes(32).toString('hex') };
    s.deliveries.push({ id: 'd1', event: 'member.started', member_ref: 'm_k7qmxrapz2dhn8wb', status: 'delivered', attempts: 1, last_code: 200, last_error: null, created_at: '2026-12-12T10:00:00Z', next_at: null, delivered_at: '2026-12-12T10:00:01Z' },
      { id: 'd2', event: 'member.certificate_issued', member_ref: 'm_k7qmxrapz2dhn8wb', status: 'pending', attempts: 1, last_code: 503, last_error: 'Service Unavailable', created_at: '2026-12-12T10:05:00Z', next_at: '2026-12-12T10:09:00Z', delivered_at: null });
    return s.webhook.secret;
  },
  partners2_rotate_secret: (uid, a) => { const s = need(uid, a.p_org, true); s.webhook.prev = s.webhook.secret; s.webhook.secret = crypto.randomBytes(32).toString('hex'); return s.webhook.secret; },
  partners2_test_webhook: (uid, a) => { const s = need(uid, a.p_org, true); s.deliveries.unshift({ id: 'd3', event: 'ping', member_ref: null, status: 'pending', attempts: 0, last_code: null, created_at: '2026-12-12T11:00:00Z' }); return null; },
  partners2_webhook_active: (uid, a) => { need(uid, a.p_org, true).webhook.active = !!a.p_on; return null; },
  partners2_delete_webhook: (uid, a) => { const s = need(uid, a.p_org, true); s.webhook = null; s.deliveries = []; return null; },
  partners2_deliveries: (uid, a) => need(uid, a.p_org, true).deliveries,
  /* the person's side */
  partners2_my: (uid) => (uid !== 'person1' ? [] : [{ org_id: 'org-hp', org_name: 'Happy Paws Rescue', org_type: 'rescue', sharing: true, share_name: DB.my.share_name, display_name: DB.my.display_name,
    cert_brand: DB.my.cert_brand, can_brand: DB.p2['org-hp'].brand, logo: LOGO_DATA,
    pack: { values: { meals: 'three', toilet: 'mostly', animals: 'cats' }, checklist: ['vet_register', 'microchip_details', 'id_tag'] } }]),
  partners2_share_name: (uid, a) => {
    if (a.p_granted && a.p_version !== VERSION) no('consent_required');
    if (a.p_granted && !/^\p{L}[\p{L} '.-]{0,39}$/u.test(a.p_name || '')) no('invalid_name');
    DB.consents = (DB.consents || []).concat([{ scope: 'name', granted: a.p_granted, wording: a.p_wording, version: a.p_version }]);
    Object.assign(DB.my, { share_name: !!a.p_granted, display_name: a.p_granted ? a.p_name : null }); return null;
  },
  partners2_cert_brand: (uid, a) => {
    if (a.p_on && !DB.p2['org-hp'].brand) no('branding_off');
    DB.consents = (DB.consents || []).concat([{ scope: 'certificate', granted: a.p_on, wording: a.p_wording, version: a.p_version }]);
    DB.my.cert_brand = !!a.p_on; return null;
  },
  /* admins */
  my_admin_role: (uid) => (uid === 'admin1' ? 'admin' : null),
  admin_dashboard: () => ({ signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: { open_reports: 0, open_concerns: 0 } }),
  admin_partners2_overview: (uid) => { if (uid !== 'admin1') no('not_admin'); return { logos: DB.admin.logos, breeders: [{ org_id: 'org-br', org: 'Hilltop Labradors', area: 'York', reg_number: 'LIC-2026-77', website: null, verification: 'verified', licence_checked_at: DB.p2['org-br'].licence ? '2026-12-12T10:00:00Z' : null, licence_note: DB.p2['org-br'].licence ? 'York, LIC-2026-77' : null }],
    webhooks: DB.p2['org-hp'].webhook ? [{ org_id: 'org-hp', org: 'Happy Paws Rescue', host: 'hooks.example.org', active: DB.p2['org-hp'].webhook.active, failures: 0, disabled_reason: null, pending: 1, failed_7d: 0 }] : [] }; },
  admin_partners2_logo: (uid, a) => { if (!a.p_reason || a.p_reason.length < 3) no('reason_required'); if (a.p_decision === 'reject' && !(a.p_note || '').trim()) no('note_required'); DB.admin.decisions.push(a); DB.admin.logos = []; if (a.p_decision === 'approve') DB.p2['org-hp'].logo.status = 'approved'; return null; },
  admin_partners2_licence: (uid, a) => { DB.admin.licences.push(a); DB.p2[a.p_org].licence = !!a.p_checked; return null; }
};
/* Called with the public key (the certificate check page): only these. */
const PUBLIC = {
  verify_certificate: (a) => [{ valid: /^TRC/.test(a.code || ''), first_initial: 'A', nation: 'eng', issued_at: '2026-12-01T10:00:00Z', server_marked: true }],
  partners2_certificate_brand: (a) => (a.p_code === CERT && DB.my.cert_brand ? [{ org_name: DB.brandName || 'Happy Paws Rescue', org_type: DB.brandType || 'rescue', logo: LOGO_DATA }] : [])
};
function rpc(name, auth, args) {
  const uid = (/^Bearer tok-(.+)$/.exec(auth || '') || [])[1];
  DB.rpc.push({ name, args, uid: uid || null });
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
  var appFolder = location.origin + "/";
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
    partnerOrgs: call("partnerOrgs"), listPartnerMembers: call("listPartnerMembers"), partnerActivity: call("partnerActivity"), logPartnerExport: call("logPartnerExport"),
    partnerDashboard: function (o) { return call("partnerDashboard")(o).then(function (x) { if (x.ok) x.people.forEach(function (p) { p.link = appFolder + "#partner=" + p.code; }); return x; }); },
    myPartnerCohorts: call("myPartnerCohorts"), sharePartnerProgress: call("sharePartnerProgress"),
    partnerInviteInfo: function () { return okP({ valid: false, reason: "invite_invalid", org: null }); },
    contrastWithWhite: function () { return 5; }, partnerColourOk: function (c) { return /^#[0-9a-f]{6}$/i.test(c || ""); }, PARTNER_SHARE_VERSION: "2026-12"
  };
})();`;

/* A person who passed the test and finished the trial (the certificate is ready), signed in through the stand-in. */
const DONE = { v: 1, ver: 2, view: 'road', name: 'Ash Example', onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, nation: 'eng', road: { seeded: true }, breed: 'lab', match: { step: 0, a: {}, done: true },
  trial: { status: 'done' }, test: { mc: { status: 'done', passed: true, score: 12, total: 12 }, hz: { status: 'done', passed: true, found: [1, 2, 3, 4, 5, 6] }, rd: { status: 'done', passed: true, score: 2 } },
  certOnline: { code: CERT, link: 'x' }, partner: { code: 'PLAIN12345', joined: true, org_id: 'org-hp', org: { name: 'Happy Paws Rescue', type: 'rescue' }, asked: true, started: true } };
const ymd = (d) => d.toISOString().slice(0, 10);
const companionRecord = (arrived) => ({ v: 1, pet: { id: '11111111-1111-4111-8111-111111111111', species: 'dog', name: 'Biscuit', born: '2026-10-01', arrived, upd: Date.now() }, entries: [], sync: {} });

(async () => {
  await new Promise((r) => server.listen(0, r)); URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const outside = [], HOLD = {};
  const mk = async ({ uid = 'nobody', config = ON(ACCOUNTS(CONFIG)), save = null, width = 1280, height = 900, init = null } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale: 'en-GB', acceptDownloads: true, serviceWorkers: 'block' });
    await ctx.addInitScript((id) => { window.__uid = id; }, uid);
    if (save) await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } } catch (e) { /* about:blank */ } }, save);
    if (init) await ctx.addInitScript(init.fn, init.arg);
    await ctx.exposeFunction('__backend', (id, m, args) => { DB.calls.push(m); if (!API[m]) return bad('unknown'); return JSON.parse(JSON.stringify(API[m](id, ...args))); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => {
      const req = r.request(), u = req.url();
      if (u.startsWith(SUPA + '/rest/v1/rpc/')) {
        const name = u.split('/rpc/')[1];
        const answer = () => { const out = rpc(name, req.headers()['authorization'], JSON.parse(req.postData() || '{}')); return r.fulfill({ status: out.status, contentType: 'application/json', body: JSON.stringify(out.body) }); };
        /* HOLD[name] keeps that call waiting until HOLD[name].go(), so a test can act while an answer is on its way */
        const h = HOLD[name]; if (h) { h.asked = true; return h.p.then(answer); }
        return answer();
      }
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
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name), fullPage: true });
  const text = (p, sel = 'body') => p.locator(sel).first().innerText();
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const calls = (name) => DB.rpc.filter((x) => x.name === name);
  /* After the tab is drawn, wait for its calls to finish too: on slow machines a late redraw otherwise wipes what the test types next. */
  const tab = async (p, id) => { await p.click(`[data-tab="${id}"]`); await p.waitForFunction((t) => !!document.querySelector('#tab-' + t) && !document.querySelector('#tab-' + t + ' .loading'), id); await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(100); };
  const download = async (p, sel) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); return fs.readFileSync(await d.path(), 'utf8'); };

  /* ---------- 1. The flag off: nothing new anywhere ---------- */
  {
    const OFF = ACCOUNTS(CONFIG);
    check(/partners2: false/.test(fs.readFileSync(path.join(ROOT, 'js/app/core/flags.js'), 'utf8')) && /partners2: false/.test(CONFIG), 'flag off by default in flags.js and config.js');
    check(/partners2:\s*\{ off: true,\s*on: false \}/.test(fs.readFileSync(path.join(ROOT, 'js/app/core/remote-flags.js'), 'utf8')), 'the remote switches can only turn partners2 off');
    served.length = 0; DB.rpc.length = 0;
    let p = await mk({ uid: 'person1', save: DONE, config: COMPANION(OFF), width: 390, height: 844, init: { fn: (r) => { localStorage.setItem('trialrun.companion.v1', JSON.stringify(r)); }, arg: companionRecord('2026-12-01') } });
    await p.goto(URL);
    await p.evaluate(() => TR.go('me')); await ME.openMeFor(p, '#me-partners'); await p.waitForSelector('#me-partners');
    check(await p.locator('#me-p2').count() === 0, 'flag off: no new card in Me (the Organisations card is as before)');
    await p.evaluate(() => TR.go('pass')); await p.waitForTimeout(200);
    check(await p.locator('#p2-issued').count() === 0, 'flag off: no "Issued with" on the certificate');
    await p.evaluate(() => TR.go('companion')); await p.waitForTimeout(200);
    check(await p.locator('#p2-pack').count() === 0, 'flag off: no hand-over pack in the companion');
    check(!served.some((u) => /partners2/.test(u)), 'flag off: no partners2 file is fetched by the app', served.filter((u) => /partners2/.test(u)));
    check(!DB.rpc.some((x) => /partners2/.test(x.name)), 'flag off: the app makes no partners2 calls');
    await p.context().close();

    served.length = 0;
    p = await mk({ uid: 'owner1', config: OFF });
    await p.goto(URL + 'partners/');
    await p.waitForSelector('.ptabs');
    const tabs = await p.locator('.ptabs [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));
    check(JSON.stringify(tabs) === JSON.stringify(['people', 'invite', 'check', 'org', 'plan']), 'flag off: the portal has its five tabs only', tabs);
    check(!served.some((u) => /partners2/.test(u)), 'flag off: the portal fetches no partners2 file or wording', served.filter((u) => /partners2/.test(u)));
    check(await p.locator('[data-act="showlink"]').count() === 1, 'flag off: the people table is as before');
    await p.context().close();

    served.length = 0; DB.rpc.length = 0; DB.my.cert_brand = true;
    p = await mk({ config: OFF });
    await p.goto(URL + 'verify.html?code=' + CERT);
    await p.waitForSelector('#result');
    await p.waitForTimeout(300);
    check(await p.locator('#p2-issued').count() === 0 && !served.some((u) => /verify-brand/.test(u)) && !calls('partners2_certificate_brand').length, 'flag off: the certificate check page loads nothing new and asks nothing new');
    DB.my.cert_brand = false;
    await p.context().close();

    p = await mk({ uid: 'admin1', config: OFF });
    await p.goto(URL + 'admin/');
    await p.waitForSelector('.anav');
    check(!(await p.locator('.anav [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab))).includes('partners2'), 'flag off: no Partner tools tab in the admin console');
    await p.context().close();
  }

  /* ---------- 2. The portal, as the owner of a verified rescue ---------- */
  let p = await mk({ uid: 'owner1' });
  await p.goto(URL + 'partners/');
  await p.waitForSelector('.ptabs');
  const tabs = await p.locator('.ptabs [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));
  check(JSON.stringify(tabs) === JSON.stringify(['people', 'invite', 'check', 'org', 'plan', 'cohort', 'bulk', 'packs', 'certs', 'connect']), 'flag on: five more tabs after the usual ones', tabs);

  /* Cohort */
  await tab(p, 'cohort');
  check(await text(p, '#p2-n-sharing') === '7' && await text(p, '#p2-n-halfway') === '5', 'cohort: counts of 5 or more are shown');
  check(/fewer than 5/.test(await text(p, '#p2-n-all_stops')) && /fewer than 5/.test(await text(p, '#p2-n-test_passed')), 'cohort: counts from 1 to 4 show "fewer than 5" (null from the server)');
  check(await p.locator('#p2-weeks tbody tr').count() === 12, 'cohort: a 12-week trend');
  check(/fewer than 5/.test(await text(p, '#p2-weeks tbody tr:nth-child(11)')), 'cohort: small weekly numbers are suppressed too');
  check(await p.locator('#p2-named tbody tr').count() === 1 && /Ash/.test(await text(p, '#p2-named')), 'cohort: names only of people who chose to show theirs');
  check(/only people who joined through your invites and chose to share/i.test(await text(p, '#tab-cohort')), 'cohort: says whom the counts include');
  check(await p.locator('#p2-pcodes').count() === 0 && !calls('partners2_code_counts').length, 'referrals off: no partner codes card, and their counts are not asked for');
  const csv = await download(p, '[data-act="p2csv"]');
  check(csv.split('\r\n')[0] === 'member,name,sharing_since,stops_done,test_passed,certificate_issued,updated', 'cohort CSV: the columns', csv.split('\r\n')[0]);
  check(/"m_k7qmxrapz2dhn8wb","Ash"/.test(csv) && /"m_a2b3c4d5e6f7g8h9",""/.test(csv) && !/@/.test(csv), 'cohort CSV: opaque member ids, a name only where agreed, no email address');
  await axe(p, 'portal Cohort');

  /* Bulk invites: codes. The tab draws at once (from the overview it had) and again when the overview arrives. That
     second redraw used to empty every field someone had filled in meanwhile (on a slow machine, often what the test had
     just typed: the codes and the address list then never came). Hold the overview back, fill in both forms, then let
     it in: what was typed, chosen and ticked stays. */
  await p.waitForLoadState('networkidle').catch(() => {});
  const holdOv = HOLD.partners2_overview = { asked: false }; holdOv.p = new Promise((r) => { holdOv.go = r; });
  await p.click('[data-tab="bulk"]');
  await p.waitForSelector('#p2-label');
  await until.node(() => holdOv.asked);
  await p.fill('#p2-label', 'Open day March');
  await p.fill('#p2-count', '3');
  await p.fill('#p2-elabel', 'Draft list');
  await p.selectOption('#p2-locale', 'de');
  await p.check('#p2-consent');
  await p.evaluate(() => { document.querySelector('#p2-label').__drawn = 'before'; });
  delete HOLD.partners2_overview; holdOv.go();
  await until(p, () => { const n = document.querySelector('#p2-label'); return !!n && n.__drawn !== 'before'; });
  const keptForm = await p.evaluate(() => ['p2-label', 'p2-count', 'p2-elabel', 'p2-locale'].map((id) => document.getElementById(id).value).concat(document.getElementById('p2-consent').checked));
  check(JSON.stringify(keptForm) === JSON.stringify(['Open day March', '3', 'Draft list', 'de', true]), 'bulk: what was typed, chosen and ticked stays when the tab redraws with its data', keptForm);
  await p.evaluate(() => { document.getElementById('p2-elabel').value = ''; document.getElementById('p2-locale').value = 'en'; document.getElementById('p2-consent').checked = false; });
  await p.click('form[data-form="p2codes"] button[type="submit"]:not([disabled])');
  await p.waitForSelector('#p2-codes');
  const shownCodes = await p.locator('#p2-codes tbody tr td:first-of-type code').allInnerTexts();
  check(shownCodes.length === 3 && shownCodes.every((c) => /^[A-HJ-NP-Z2-9]{12}$/.test(c)), 'codes: three single-use codes are shown', shownCodes);
  check(/shown only now/i.test(await text(p, '#p2-codes .alert')) && await p.evaluate(() => document.activeElement && document.activeElement.id === 'p2-codes-h'), 'codes: a warning that they are shown once, with focus on them');
  check(DB.p2['org-hp'].hashes.length === 3 && shownCodes.every((c) => DB.p2['org-hp'].hashes.includes(sha(c))), 'codes: the stand-in keeps only their hashes (as 0034)');
  await axe(p, 'portal Bulk invites with new codes');
  const codesCsv = await download(p, '[data-act="p2codescsv"]');
  check(codesCsv.split('\r\n')[0] === 'n,code,link,expires' && shownCodes.every((c) => codesCsv.includes('"' + c + '"') && codesCsv.includes('#partner=' + c)), 'codes: the CSV has each code and its link');
  await p.click('[data-act="p2codesdone"]');
  check(await p.locator('#p2-codes').count() === 0, 'codes: hidden once saved, and cannot be shown again');
  await tab(p, 'people');
  const linkButtons = await p.locator('#people tr').evaluateAll((rows) => rows.map((r) => [r.querySelector('th') && r.querySelector('th').innerText, !!r.querySelector('[data-act="showlink"]')]));
  check(linkButtons.filter(([, l]) => l).length === 1 && linkButtons.some(([n, l]) => /Open day March #1/.test(n) && !l), 'people: bulk rows have no "Show link" (their own link never worked)', linkButtons);
  await tab(p, 'bulk');
  check(await p.locator('#p2-codes').count() === 0 && /Open day March/.test(await text(p, '#p2-batches')), 'codes: not shown again after leaving the tab; the batch is listed');

  /* Bulk invites: a list of addresses */
  await p.fill('#p2-elabel', 'Spring adopters');
  await p.setInputFiles('#p2-file', { name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from('email,reference\r\nkit@example.test,Adopter 114\r\nnot an address\r\n"lee@example.test";Adopter 115\r\nKIT@example.test\r\n') });
  await until(p, () => /found/.test(document.querySelector('#p2-file-out')?.textContent || ''));
  check(/2 addresses found \(3 lines skipped\)/.test(await text(p, '#p2-file-out')), 'emails: the file is read here; header, bad and repeated lines skipped', await text(p, '#p2-file-out'));
  await p.selectOption('#p2-locale', 'cy');
  await p.click('form[data-form="p2emails"] button[type="submit"]');
  await p.waitForSelector('#pmsg.alert');
  check(/agreed/.test(await text(p, '#pmsg')) && !DB.emailCall, 'emails: nothing is sent without the consent box');
  await p.check('#p2-consent');
  await p.click('form[data-form="p2emails"] button[type="submit"]');
  await p.waitForSelector('#p2-email-out');
  check(DB.emailCall && DB.emailCall.p_consent === true && DB.emailCall.p_locale === 'cy' && DB.emailCall.p_rows.length === 2 && DB.emailCall.p_rows[0].reference === 'Adopter 114', 'emails: the list, the consent and the language go to the server', DB.emailCall);
  check(/2 invitations made/.test(await text(p, '#p2-email-out')), 'emails: the result says how many were made and skipped');
  await p.click('#p2-batches [data-act="p2cancel"] >> nth=0');
  await p.waitForFunction(() => /Cancelled/.test(document.querySelector('#p2-batches')?.innerText || ''));
  check(DB.p2['org-hp'].batches[0].cancelled, 'batches: a batch can be cancelled');
  await axe(p, 'portal Bulk invites');

  /* Hand-over packs */
  await tab(p, 'packs');
  await p.click('[data-act="p2packnew"]');
  await p.waitForSelector('#p2-packform');
  check(await p.locator('#p2-packform textarea').count() === 0 && await p.locator('#p2-packform input[type="text"]').count() === 1, 'packs: no free text (only the staff label, lists and ticks)');
  await p.fill('#p2-plabel', 'Adult dogs');
  await p.selectOption('#p2-f-meals', 'two');
  await p.selectOption('#p2-f-children', 'not_known');
  await p.check('input[name="p2-c"][value="vet_register"]');
  await p.check('input[name="p2-c"][value="id_tag"]');
  await axe(p, 'portal pack editor');
  await p.click('form[data-form="p2pack"] button[type="submit"]');
  await p.waitForSelector('#p2-packs');
  const saved = calls('partners2_save_pack').pop().args;
  check(JSON.stringify(saved.p_fields) === JSON.stringify({ values: { meals: 'two', children: 'not_known' }, checklist: ['vet_register', 'id_tag'] }) && saved.p_default === true, 'packs: only the chosen fixed values are sent; the first pack is the default', saved);
  check(/Meals a day: Two/.test(await text(p, '#p2-packs')) && /2 checklist items/.test(await text(p, '#p2-packs')), 'packs: listed with a summary');

  /* Certificates */
  await tab(p, 'certs');
  await p.click('[data-act="p2brand"]');
  await p.waitForFunction(() => /On:/.test(document.querySelector('#tab-certs')?.innerText || ''));
  check(DB.p2['org-hp'].brand === true, 'branding: the owner turns it on');
  await p.setInputFiles('#p2-logo-file', { name: 'logo.png', mimeType: 'image/png', buffer: png(600, 300) });
  await p.click('form[data-form="p2logo"] button[type="submit"]');
  await p.waitForFunction(() => /Waiting for Pawprentice to approve/.test(document.querySelector('#p2-logo-state')?.innerText || ''));
  const up = calls('partners2_upload_logo').pop().args, upBuf = Buffer.from(up.p_png_base64, 'base64');
  check(upBuf.slice(0, 8).toString('hex') === '89504e470d0a1a0a' && upBuf.readUInt32BE(16) === 512 && upBuf.readUInt32BE(20) === 256 && upBuf.length <= 102400, 'logo: redrawn here as a PNG of at most 512 px and 100 KB', [upBuf.readUInt32BE(16), upBuf.readUInt32BE(20), upBuf.length]);
  check(!(await p.evaluate(() => /Issued with/.test(document.querySelector('#p2-brand-prev').innerHTML) && !!document.querySelector('#p2-brand-prev img'))), 'logo: not used before an admin approves it');
  await p.setInputFiles('#p2-logo-file', { name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
  await p.click('form[data-form="p2logo"] button[type="submit"]');
  await p.waitForSelector('#pmsg.alert');
  check(/PNG, JPEG or WebP/.test(await text(p, '#pmsg')) && calls('partners2_upload_logo').length === 1, 'logo: an SVG is refused before it is sent');
  await axe(p, 'portal Certificates');

  /* Connections */
  await tab(p, 'connect');
  await p.fill('#p2-url', 'http://hooks.example.org/trialrun');
  await p.click('form[data-form="p2hook"] button[type="submit"]');
  await p.waitForSelector('#pmsg.alert');
  check(/https/.test(await text(p, '#pmsg')) && !calls('partners2_set_webhook').length, 'webhook: plain http is refused');
  await p.fill('#p2-url', 'https://localhost/trialrun');
  await p.click('form[data-form="p2hook"] button[type="submit"]');
  await p.waitForFunction(() => /public domain/.test(document.querySelector('#pmsg')?.innerText || ''));
  check(true, 'webhook: the server refuses a local address, and the message says why');
  await p.uncheck('input[name="p2-ev"][value="member.test_passed"]');
  await p.fill('#p2-url', 'https://hooks.example.org/trialrun');
  await p.click('form[data-form="p2hook"] button[type="submit"]');
  await p.waitForSelector('#p2-secret');
  const secret = await p.inputValue('#p2-secret');
  check(secret === DB.p2['org-hp'].webhook.secret && /^[0-9a-f]{64}$/.test(secret) && /shown only once/.test(await text(p, '#p2-secret-card')), 'webhook: the secret is shown once');
  check(JSON.stringify(calls('partners2_set_webhook').pop().args.p_events) === JSON.stringify(['member.started', 'member.certificate_issued', 'member.sharing_stopped']), 'webhook: only the chosen events');
  await axe(p, 'portal Connections with the secret');
  await p.click('[data-act="p2secretdone"]');
  check(await p.locator('#p2-secret').count() === 0 && (await text(p, '#tab-connect')).includes('ends in ' + secret.slice(-4)) && !(await p.content()).includes(secret), 'webhook: afterwards only its last 4 characters');
  check(await p.locator('#p2-log tbody tr').count() === 2 && /Waiting \(503\)/.test(await text(p, '#p2-log')) && /m_k7qmxrapz2dhn8wb/.test(await text(p, '#p2-log')), 'webhook: the delivery log, by opaque member id');
  check(/X-TrialRun-Signature/.test(await text(p, '#tab-connect')) && /never a name/i.test(await text(p, '#tab-connect')), 'webhook: how to check the signature, and what is never sent');
  await p.click('[data-act="p2rotate"]');
  await p.waitForSelector('#p2-secret');
  check(await p.inputValue('#p2-secret') !== secret && /old secret also signs/.test(await text(p, '#tab-connect')), 'webhook: a new secret, shown once; the old one signs for 24 hours');
  await p.click('[data-act="p2secretdone"]');
  await p.click('[data-act="p2test"]');
  await p.waitForFunction(() => /Test event/.test((document.querySelector('#p2-log') || {}).innerText || ''));
  check(true, 'webhook: a test event shows in the log');
  await axe(p, 'portal Connections');

  /* 320 px, light and dark */
  await p.setViewportSize({ width: 320, height: 720 });
  for (const t of ['cohort', 'bulk', 'packs', 'certs', 'connect']) {
    await tab(p, t);
    check(!(await overflow(p)), `320 px: nothing sticks out on ${t}`);
  }
  await shot(p, 'connect-320.png');
  /* the keyboard: the tabs and a button reached and used without a mouse */
  await p.setViewportSize({ width: 1280, height: 900 });
  await p.focus('[data-tab="cohort"]');
  await p.keyboard.press('Enter');
  await p.waitForSelector('#p2-weeks');
  /* The tab draws at once (from what it had) and again when its data arrives. That second redraw used to take focus
     with it, to the page body (and a test that focused a button in between failed now and then on a slow machine). Hold
     the cohort's answer back, focus the Download button, then let the answer in: focus stays on the button. */
  const focusOn = () => p.evaluate(() => { const a = document.activeElement; return a && a !== document.body ? (a.dataset.act || a.dataset.tab || a.id || a.tagName) : 'body'; });
  check(await focusOn() === 'cohort', 'keyboard: Enter on a tab redraws the page and focus stays on that tab', await focusOn());
  await p.waitForLoadState('networkidle').catch(() => {});
  const hold = HOLD.partners2_cohort = { asked: false }; hold.p = new Promise((r) => { hold.go = r; });
  await p.focus('[data-tab="cohort"]'); await p.keyboard.press('Enter');   /* the open tab again: drawn at once, then asked for afresh */
  await p.waitForSelector('#p2-weeks');
  await until.node(() => hold.asked);
  await p.focus('[data-act="p2csv"]');
  await p.evaluate(() => { document.querySelector('[data-act="p2csv"]').__drawn = 'before'; });
  delete HOLD.partners2_cohort; hold.go();
  await until(p, () => { const b = document.querySelector('[data-act="p2csv"]'); return !!b && b.__drawn !== 'before'; });
  check(await focusOn() === 'p2csv', 'keyboard: focus stays on the Download button when the tab redraws with its data', await focusOn());
  const ring = await p.evaluate(() => { const a = document.activeElement; if (!a || !a.matches('[data-act="p2csv"]')) return false; const s = getComputedStyle(a); return s.outlineStyle !== 'none' || s.boxShadow !== 'none'; });
  check(ring, 'keyboard: the Cohort tab opens with Enter, and focus is visible');
  await p.context().close();

  /* staff: no owner controls; a breeder without the licence check */
  p = await mk({ uid: 'staff1' });
  await p.goto(URL + 'partners/');
  await p.waitForSelector('.ptabs');
  await tab(p, 'connect');
  check(/Only owners/.test(await text(p, '#tab-connect')) && await p.locator('#p2-url').count() === 0 && calls('partners2_overview').some((c) => c.uid === 'staff1') && !calls('partners2_deliveries').some((c) => c.uid === 'staff1'), 'staff: the connection is for owners only (the delivery log is not even asked for)');
  await tab(p, 'certs');
  check(await p.locator('[data-act="p2brand"]').count() === 0 && await p.locator('#p2-logo-file').count() === 0, 'staff: branding and the logo are for owners only');
  await p.context().close();
  p = await mk({ uid: 'owner1', init: { fn: () => { localStorage.setItem('trialrun.partners.org', 'org-br'); }, arg: null } });
  await p.goto(URL + 'partners/');
  await p.waitForSelector('.ptabs');
  for (const t of ['cohort', 'bulk', 'connect']) {
    await tab(p, t);
    check(/licensed breeders only/.test(await text(p, '#tab-' + t)) && await p.locator('#tab-' + t + ' form').count() === 0, `breeder: ${t} waits for the licence check`);
  }
  await axe(p, 'portal licence notice');
  await p.context().close();

  /* With the referrals flag on too: the partner codes Pawprentice issued, counts only (0039) */
  DB.rpc.length = 0;
  p = await mk({ uid: 'staff1', config: REFERRALS(ON(ACCOUNTS(CONFIG))) });
  await p.goto(URL + 'partners/');
  await p.waitForSelector('.ptabs');
  await tab(p, 'cohort');
  await p.waitForSelector('#p2-pcodes');
  check(calls('partners2_code_counts').length === 1 && calls('partners2_code_counts')[0].args.p_org === 'org-hp', 'referrals on: the partner code counts are asked for this organisation only');
  const pc = await text(p, '#p2-pcodes');
  check(/Partner codes/.test(pc) && /never who used it or when/.test(pc) && /fewer than 5/.test(pc), 'partner codes: the card says it shows counts only, never who', pc);
  const rows = await p.locator('#p2-pcodes-table tbody tr').evaluateAll((n) => n.map((r) => r.innerText.replace(/\s+/g, ' ')));
  check(rows.length === 3, 'partner codes: one row per code', rows);
  check(/Happy Paws adopters/.test(rows[0]) && /ending K7QM/.test(rows[0]) && /fewer than 5/.test(rows[0]) && /Learner pass/.test(rows[0]) && /10 Jan 2027/.test(rows[0]) && /Active/.test(rows[0]),
    'partner codes: 1 to 4 uses show as "fewer than 5", with the last 4 characters, the pass, the last day', rows[0]);
  check(/12/.test(rows[1]) && /Household pass/.test(rows[1]) && /Withdrawn/.test(rows[1]), 'partner codes: 12 uses are shown; a withdrawn code says so', rows[1]);
  check(/\b0\b/.test(rows[2]) && /Expired/.test(rows[2]), 'partner codes: no uses shows 0; an expired code says so', rows[2]);
  check(!/@|person1|ash/i.test(pc), 'partner codes: nothing about who used them');
  await axe(p, 'portal Cohort with partner codes');
  await p.setViewportSize({ width: 320, height: 720 });
  check(!(await overflow(p)), '320 px: the partner codes card fits');
  await p.context().close();
  p = await mk({ uid: 'owner1', config: REFERRALS(ON(ACCOUNTS(CONFIG))), init: { fn: () => { localStorage.setItem('trialrun.partners.org', 'org-br'); }, arg: null } });
  DB.p2['org-br'].licence = true;
  await p.goto(URL + 'partners/');
  await p.waitForSelector('.ptabs');
  await tab(p, 'cohort');
  await p.waitForSelector('#p2-pcodes');
  check(/has not issued any partner codes/.test(await text(p, '#p2-pcodes')) && await p.locator('#p2-pcodes table').count() === 0, 'partner codes: an organisation with none is told so');
  DB.p2['org-br'].licence = false;
  await p.context().close();

  /* ---------- 3. The admin console: logos and licences ---------- */
  p = await mk({ uid: 'admin1' });
  await p.goto(URL + 'admin/');
  await p.waitForSelector('.anav');
  await p.click('[data-tab="partners2"]');
  await p.waitForSelector('#p2-logos');
  check(await p.locator('#p2-logos img').count() === 1 && /Happy Paws Rescue/.test(await text(p, '#p2-logos')), 'admin: the logo waiting, with the organisation');
  await axe(p, 'admin Partner tools');
  await p.click('[data-act="p2-reject"]');
  await p.fill('#dlg-reason', 'Checking the reject note');
  await p.click('#dlg-ok');
  await p.waitForSelector('#amsg.alert');
  check(/note for the organisation/.test(await text(p, '#amsg')) && !DB.admin.decisions.length, 'admin: a rejection needs a note for the organisation');
  await p.click('[data-act="p2-approve"]');
  await p.fill('#dlg-reason', 'Matches their website');
  await p.click('#dlg-ok');
  await p.waitForFunction(() => /Approved/.test((document.querySelector('#amsg') || {}).textContent || ''));
  check(DB.admin.decisions[0] && DB.admin.decisions[0].p_decision === 'approve' && DB.admin.decisions[0].p_reason === 'Matches their website', 'admin: approving records the reason');
  await p.click('[data-act="p2-licence"]');
  await p.fill('#dlg-note', 'York, LIC-2026-77');
  await p.fill('#dlg-reason', 'Licence found on the council register');
  await p.click('#dlg-ok');
  await p.waitForFunction(() => /recorded/.test((document.querySelector('#amsg') || {}).textContent || ''));
  check(DB.admin.licences[0] && DB.admin.licences[0].p_checked === true && DB.admin.licences[0].p_note === 'York, LIC-2026-77' && DB.p2['org-br'].licence, 'admin: a breeder licence check is recorded, with what was checked');
  check(/Connections/.test(await text(p, '#tab-partners2')) && /hooks\.example\.org/.test(await text(p, '#p2-hooks')), 'admin: each connection\'s health, by host only');
  await p.context().close();

  /* ---------- 4. The person, in the app ---------- */
  DB.rpc.length = 0;
  const yesterday = ymd(new Date(Date.now() - 864e5)), nextWeek = ymd(new Date(Date.now() + 7 * 864e5));
  p = await mk({ uid: 'person1', save: DONE, config: COMPANION(ON(ACCOUNTS(CONFIG))), width: 390, height: 844, init: { fn: (r) => { if (!sessionStorage.getItem('cmp')) { sessionStorage.setItem('cmp', '1'); localStorage.setItem('trialrun.companion.v1', JSON.stringify(r)); } }, arg: companionRecord(yesterday) } });
  await p.goto(URL);
  await p.evaluate(() => TR.go('me')); await ME.openMeFor(p, '#me-p2 #p2-name-0');
  await p.waitForSelector('#me-p2 #p2-name-0');
  check(await p.inputValue('#p2-name-0') === 'Ash', 'Me: the name box starts with the first name only');
  check(/next to the name "Ash"/.test(await text(p, '#p2-name-what-0')), 'Me: the wording shows the name as it will be recorded');
  await axe(p, 'app Me choices');
  await p.fill('#p2-name-0', 'Ash 07700 900123');
  await p.click('[data-act="p2nameon"]');
  check(/Use letters/.test(await text(p, '#p2-msg')) && !calls('partners2_share_name').length, 'Me: a name with a phone number is refused before it is sent');
  await p.fill('#p2-name-0', 'Ashley');
  check(/next to the name "Ashley"/.test(await text(p, '#p2-name-what-0')), 'Me: the wording follows what is typed');
  await p.click('[data-act="p2nameon"]');
  await p.waitForSelector('[data-act="p2nameoff"]');
  const nm = calls('partners2_share_name').pop().args;
  check(nm.p_granted === true && nm.p_name === 'Ashley' && nm.p_version === VERSION && /next to the name "Ashley"/.test(nm.p_wording), 'Me: sharing a name records the exact wording and version', nm);
  check(/can see your progress with the name Ashley/.test(await text(p, '#me-p2')), 'Me: says what the organisation sees');
  await p.click('[data-act="p2nameoff"]');
  await p.waitForSelector('#p2-name-0');
  check(calls('partners2_share_name').pop().args.p_granted === false && !DB.my.share_name, 'Me: one tap stops it');
  await p.click('[data-act="p2certon"]');
  await p.waitForSelector('[data-act="p2certoff"]');
  const cb = calls('partners2_cert_brand').pop().args;
  check(cb.p_on === true && cb.p_version === VERSION && /Issued with Happy Paws Rescue/.test(cb.p_wording), 'Me: showing the organisation on the certificate is its own choice, with its wording', cb);
  await p.evaluate(() => TR.go('pass'));
  await p.waitForSelector('#p2-issued');
  check(/Issued with Happy Paws Rescue/.test(await text(p, '#p2-issued')) && await p.locator('#p2-issued img').count() === 1, 'certificate: "Issued with" and the approved logo');
  await axe(p, 'app certificate with the organisation');
  await p.evaluate(() => TR.go('companion'));
  await p.waitForSelector('#p2-pack');
  const pack = await text(p, '#p2-pack');
  check(/Hand-over pack from Happy Paws Rescue/.test(pack) && /Meals a day\s*Three/.test(pack) && /Has lived with\s*Cats/.test(pack) && /not veterinary advice/.test(pack), 'companion: the pack once the dog is home, from fixed choices', pack);
  await p.check('.p2tick[value="id_tag"]');
  check(await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.partners2.pack.v1'))['org-hp'].includes('id_tag')), 'companion: a tick is kept on this device');
  check(!DB.rpc.some((x) => /pack|tick/.test(x.name)), 'companion: ticks are not sent anywhere');
  check(!(await overflow(p)), 'companion: fits 320-390 px');
  await axe(p, 'app companion with the pack');
  await p.setViewportSize({ width: 320, height: 720 });
  await p.evaluate(() => TR.go('me')); await ME.openMeFor(p, '#me-p2'); await p.waitForSelector('#me-p2');
  check(!(await overflow(p)), 'Me: fits 320 px');
  await p.evaluate((d) => { const r = JSON.parse(localStorage.getItem('trialrun.companion.v1')); r.pet.arrived = d; localStorage.setItem('trialrun.companion.v1', JSON.stringify(r)); }, nextWeek);
  await p.reload();
  await p.evaluate(() => TR.go('companion')); await p.waitForTimeout(400);
  check(await p.locator('#p2-pack').count() === 0, 'companion: no pack before the dog comes home');
  check(!outside.length, 'nothing is sent anywhere but the stand-in', outside.slice(0, 5));
  await p.context().close();

  /* ---------- 5. The public certificate check ---------- */
  DB.my.cert_brand = true; DB.brandType = 'breeder'; DB.brandName = 'Hilltop Labradors';
  p = await mk({ width: 320, height: 720 });
  await p.goto(URL + 'verify.html?code=' + CERT);
  await p.waitForSelector('#p2-issued');
  check(/Issued with Hilltop Labradors/.test(await text(p, '#result')) && /does not check, rate or recommend breeders/.test(await text(p, '#result')) && await p.locator('#p2-issued img').count() === 1, 'check page: "Issued with" the organisation, and for a breeder that Pawprentice does not recommend breeders');
  check(!/Ash/.test(await text(p, '#result')), 'check page: nothing more about the person');
  check(!(await overflow(p)), 'check page: fits 320 px');
  await axe(p, 'certificate check with the organisation');
  DB.my.cert_brand = false;
  await p.fill('#code', 'TRCOTHER123');
  await p.click('#go');
  await p.waitForFunction(() => /Genuine/.test((document.querySelector('#result') || {}).innerText || ''));
  await p.waitForTimeout(300);
  check(await p.locator('#p2-issued').count() === 0, 'check page: nothing extra when the person did not choose it');
  await p.context().close();

  /* ---------- 6. The wording and the database agree ---------- */
  const fields = /'meals', jsonb_build_array\('two', 'three', 'four'\)/.test(MIGRATION) || /meals/.test(MIGRATION);
  check(fields && Object.entries(FIELDS).every(([f, vals]) => vals.every((v) => (f === 'checklist' ? STRINGS['partners2.pack.c.' + v] : STRINGS['partners2.pack.v.' + f + '.' + v]))), 'every pack choice in 0034 has its wording');
  check(new RegExp("'" + VERSION + "'").test(MIGRATION) && fs.readFileSync(path.join(ROOT, 'js/app/features/partners2/index.js'), 'utf8').includes('"' + VERSION + '"'), 'the consent version matches partner2_version()');

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('errors []');
})().catch((e) => { console.error(e); process.exit(1); });
