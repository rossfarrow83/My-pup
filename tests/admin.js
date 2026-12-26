/* The admin and moderation console (www/admin/), the support page's "Report a concern" form (www/support.html), the web
   account deletion page (www/delete-account.html) and the meetups flag, with a stand-in database.
   The stand-in answers the same database functions the console calls (POST /rest/v1/rpc/<name>, from js/admin/api.js),
   keyed by the session token, with the same rules as supabase/migrations/0005_admin.sql in small: roles, reasons,
   typed confirmations and the audit log. The real rules are tested in supabase/tests/admin_check.sql.
   Covers: no accounts, a non-admin refused (and the server refusing too), sign-in, moderators not seeing admin areas,
   the queue (oldest first, SLA, context, escalation guidance, notes, hide, warn, suspend, ban with BAN, dismiss, lift),
   concerns from the support page, the word filter (tester and review queue), partner verification and plans, finding
   a person, revoking a certificate (typed code), granting and revoking a pass (REVOKE), the data export (JSON),
   deleting an account (typed email), the waitlist (consent filter, safe CSV), the audit log, the dashboard, the
   support form (validation, reference, rate limit, Turnstile), the deletion page, the meetups flag, and that the admin
   console is never in the offline cache or indexed.
   Run with: NODE_PATH=$(npm root -g) node tests/admin.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'admin');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5199, URL = `http://localhost:${PORT}/`, ADMIN = URL + 'admin/';
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const ON = (c) => c.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const CONFIG_ON = ON(CONFIG);
const CONFIG_TS = ON(CONFIG).replace('turnstileSiteKey: ""', 'turnstileSiteKey: "1x00000000000000000000AA"').replace('concernUrl: ""', 'concernUrl: "https://concern.example.workers.dev/"');
const CONFIG_MEETUPS_OFF = CONFIG.replace('meetups: true', 'meetups: false');
const CONFIG_MEETUPS_ON = CONFIG.replace('meetups: false', 'meetups: true');
const WF = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'word-filter.json'), 'utf8'));
const CERT = 'TRC7Q4K9MZP';

/* ---------- The stand-in database ---------- */
const H = 3600e3, now = Date.now(), ago = (h) => new Date(now - h * H).toISOString(), ahead = (h) => new Date(now + h * H).toISOString();
const DB = {
  sessions: {},
  users: [
    { id: 'u-admin', email: 'admin@trialrun.example', role: 'admin', first_name: 'Ada' },
    { id: 'u-mod', email: 'mod@trialrun.example', role: 'moderator', first_name: 'Mo' },
    { id: 'u-sam', email: 'sam@example.com', role: null, first_name: 'Sam' },
    { id: 'u-alice', email: 'alice@example.com', role: null, first_name: 'Alice' },
    { id: 'u-bob', email: 'bob@example.com', role: null, first_name: 'Bob' },
    { id: 'u-cat', email: 'cat@example.com', role: null, first_name: 'Cat' }
  ],
  meetups: [
    { id: 'm-1', title: 'Puppy walk at Inverleith Park', format: 'walk', starts_at: ahead(30), duration_minutes: 60, venue: 'Inverleith Park gates', area: 'EH3', status: 'open', hidden: false, max_people: 6, organiser: 'u-alice', going: 3 },
    { id: 'm-2', title: 'Come to mine for tea', format: 'before', starts_at: ahead(50), duration_minutes: 45, venue: 'My house', area: 'EH6', status: 'open', hidden: false, max_people: 4, organiser: 'u-cat', going: 2 },
    { id: 'm-3', title: 'Pups for sale meet', format: 'walk', starts_at: ahead(70), duration_minutes: 30, venue: 'Leith Links', area: 'EH6', status: 'open', hidden: false, max_people: 6, organiser: 'u-cat', going: 1 }
  ],
  reports: [
    { id: 'r-old', kind: 'meetup', meetup: 'm-2', reporter: 'u-bob', reported: 'u-cat', reason: 'home_address', note: 'They want us to come to their flat.', status: 'open', created_at: ago(30), notes: [] },
    { id: 'r-new', kind: 'person', meetup: 'm-1', reporter: 'u-bob', reported: 'u-alice', reason: 'harassment', note: 'Kept messaging me after I said no.', status: 'open', created_at: ago(2), notes: [] },
    { id: 'r-mid', kind: 'meetup', meetup: 'm-1', reporter: 'u-sam', reported: 'u-alice', reason: 'spam', note: null, status: 'open', created_at: ago(10), notes: [] },
    { id: 'r-done', kind: 'meetup', meetup: 'm-1', reporter: 'u-sam', reported: 'u-alice', reason: 'other', note: 'Old one', status: 'closed', resolution: 'dismissed', created_at: ago(200), notes: [] }
  ],
  concerns: [],
  reviews: [{ id: 'fr-1', meetup: 'm-3', terms: ['for sale', 'pups for sale'], title: 'Pups for sale meet', venue: 'Leith Links', status: 'open', created_at: ago(5) }],
  sanctions: [],
  orgs: [
    { id: 'org-1', name: 'Happy Paws Rescue', type: 'rescue', area: 'Bristol', website: 'https://happypaws.example', reg_number: '1234567', verification: 'pending', verification_note: null, plan: 'pilot', plan_until: null, seats_override: null, created_at: ago(48), owner: 'u-sam', staff: 1, invites: 0 },
    { id: 'org-2', name: 'Shady Breeders', type: 'breeder', area: 'Leeds', website: 'javascript:alert(1)', reg_number: null, verification: 'pending', verification_note: null, plan: 'pilot', plan_until: null, seats_override: null, created_at: ago(24), owner: 'u-cat', staff: 1, invites: 0 }
  ],
  certificates: [{ code: CERT, user: 'u-alice', issued_at: ago(400), revoked: false, revoked_at: null, revoke_reason: null }],
  entitlements: [{ id: 'ent-1', user: 'u-alice', pass: 'learner', source: 'stripe', source_ref: 'cs_test_1', market: 'GB', granted_at: ago(300), revoked_at: null, revoke_reason: null, sandbox: false }],
  waitlist: [
    { email: 'keen@example.com', first_name: 'Keen', nation: 'eng', plans_when: 'next_month', marketing_consent: true, created_at: ago(100) },
    { email: 'KEEN@example.com', first_name: 'Keen again', nation: 'eng', plans_when: 'next_month', marketing_consent: true, created_at: ago(50) },
    { email: 'quiet@example.com', first_name: 'Quiet', nation: 'sco', plans_when: 'exploring', marketing_consent: false, created_at: ago(40) },
    { email: 'evil@example.com', first_name: '=HYPERLINK("https://bad.example","x")', nation: 'wal', plans_when: 'exploring', marketing_consent: true, created_at: ago(30) }
  ],
  audit: [], calls: [], deleted: []
};
let seq = 0;
const id = (p) => p + '-' + (++seq);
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
const active = (s) => !s.lifted_at && s.kind !== 'warning' && (!s.ends_at || Date.parse(s.ends_at) > Date.now());
function person(uid) {
  if (!uid) return null;
  return { id: uid, first_name: user(uid) ? user(uid).first_name : null, deleted: !user(uid),
    recent_meetups: DB.meetups.filter((m) => m.organiser === uid).map((m) => ({ id: m.id, title: m.title, area: m.area, starts_at: m.starts_at, status: m.status, hidden: m.hidden, organiser: true })),
    reports_about: DB.reports.filter((r) => r.reported === uid).length, open_reports_about: DB.reports.filter((r) => r.reported === uid && r.status === 'open').length,
    sanctions: DB.sanctions.filter((s) => s.user === uid).map((s) => ({ id: s.id, kind: s.kind, reason: s.reason, starts_at: s.starts_at, ends_at: s.ends_at, lifted_at: s.lifted_at })),
    suspended: DB.sanctions.some((s) => s.user === uid && active(s)) };
}
const notesOut = (n) => n.map((x) => ({ kind: x.kind, note: x.note, created_at: x.created_at, author: x.author }));
function reportOut(r) {
  const m = DB.meetups.find((x) => x.id === r.meetup);
  return { id: r.id, kind: r.kind, reason: r.reason, note: r.note, status: r.status, resolution: r.resolution || null, created_at: r.created_at,
    note_filter: r.note ? hits(r.note) : null,
    reporter: user(r.reporter) ? { first_name: user(r.reporter).first_name, reports_sent_30_days: DB.reports.filter((x) => x.reporter === r.reporter).length } : null,
    meetup: m ? { id: m.id, title: m.title, format: m.format, starts_at: m.starts_at, duration_minutes: m.duration_minutes, venue: m.venue, area: m.area, status: m.status, hidden: m.hidden, max_people: m.max_people, going: m.going, organiser_first_name: (user(m.organiser) || {}).first_name } : null,
    reported: person(r.reported), other_open_reports_same_meetup: DB.reports.filter((x) => x.meetup === r.meetup && x.id !== r.id && x.status === 'open').length, notes: notesOut(r.notes) };
}
/* The word filter, the same steps as wf_normalise and word_filter_hits. */
const norm = (t) => ' ' + String(t || '').toLowerCase().replace(/[0134578@$!]/g, (c) => 'oieastbasi'['0134578@$!'.indexOf(c)]).replace(/[^a-z0-9äöüßéèêàâîôûçñ]+/g, ' ').replace(/([a-zäöüßéèêàâîôûçñ])\1\1+/g, '$1').replace(/\s+/g, ' ').trim() + ' ';
function hits(t) {
  let s = norm(t); const out = { block: [], review: [] };
  for (const a of WF.allow) { const n = norm(a.replace(/\*$/, '')).trim(); s = s.split(' ' + n + (a.endsWith('*') ? '' : ' ')).join(' '); }
  for (const kind of ['block', 'review']) for (const list of Object.values(WF[kind])) for (const term of list) {
    const n = norm(term.replace(/\*$/, '')).trim();
    if (term.endsWith('*') ? s.includes(' ' + n) : s.includes(' ' + n + ' ')) out[kind].push(term);
  }
  return out;
}
function sanction(uid, target, kind, reason, days, report) {
  const s = { id: id('s'), user: target, kind, reason, starts_at: new Date().toISOString(), ends_at: kind === 'suspension' ? new Date(Date.now() + days * 864e5).toISOString() : null, lifted_at: null, report };
  DB.sanctions.push(s);
  if (kind !== 'warning') DB.meetups.filter((m) => m.organiser === target && m.status === 'open').forEach((m) => { m.status = 'cancelled'; });
  log(uid, 'sanction_' + kind, 'user', target, reason, { days, report });
  return s.id;
}
const RPC = {
  my_admin_role: (uid) => roleOf(uid),
  admin_dashboard: (uid) => {
    need(uid, 'moderator');
    const open = DB.reports.filter((r) => r.status === 'open');
    return { signups_weekly: [{ week: '2026-11-30', signups: 4 }, { week: '2026-12-07', signups: 9 }],
      learning: { accounts_with_progress: 12, starts: 10, completions: 3 },
      certificates: { issued: DB.certificates.length, valid: DB.certificates.filter((c) => !c.revoked).length, revoked: DB.certificates.filter((c) => c.revoked).length, last_7_days: 0 },
      passes: [{ pass: 'learner', channel: 'stripe', active: 5, revoked: 1 }, { pass: 'household', channel: 'apple', active: 2, revoked: 0 }],
      partners: ['pending', 'verified', 'rejected'].map((s) => ({ status: s, orgs: DB.orgs.filter((o) => o.verification === s).length })).filter((x) => x.orgs),
      moderation: { open_reports: open.length, oldest_open_report: open.map((r) => r.created_at).sort()[0] || null, open_concerns: DB.concerns.filter((c) => c.status === 'open').length,
        open_filter_reviews: DB.reviews.filter((f) => f.status === 'open').length, active_sanctions: DB.sanctions.filter(active).length, upcoming_meetups: DB.meetups.filter((m) => m.status === 'open' && !m.hidden).length } };
  },
  admin_report_queue: (uid, a) => {
    need(uid, 'moderator');
    return DB.reports.filter((r) => a.p_status === 'all' || (a.p_status === 'closed' ? r.status !== 'open' : r.status === 'open')).sort((x, y) => x.created_at.localeCompare(y.created_at)).map(reportOut);
  },
  admin_report_action: (uid, a) => {
    need(uid, 'moderator', a.p_reason);
    const r = DB.reports.find((x) => x.id === a.p_report); if (!r) raise('not_found'); if (r.status !== 'open') raise('already_closed');
    const res = { hide_meetup: 'hidden', warn: 'warned', suspend: 'suspended', ban: 'banned', dismiss: 'dismissed' }[a.p_action]; if (!res) raise('invalid_input');
    if (a.p_action === 'ban' && a.p_confirm !== 'BAN') raise('confirm_required');
    if (a.p_action === 'suspend' && !(a.p_days >= 1 && a.p_days <= 365)) raise('invalid_input');
    if (a.p_action === 'hide_meetup') { const m = DB.meetups.find((x) => x.id === r.meetup); if (!m) raise('meetup_not_found'); m.hidden = true; log(uid, 'meetup_hidden', 'meetup', m.id, a.p_reason, { report: r.id }); }
    if (a.p_action === 'warn') sanction(uid, r.reported, 'warning', a.p_reason, null, r.id);
    if (a.p_action === 'suspend') sanction(uid, r.reported, 'suspension', a.p_reason, a.p_days, r.id);
    if (a.p_action === 'ban') sanction(uid, r.reported, 'ban', a.p_reason, null, r.id);
    Object.assign(r, { status: 'closed', resolution: res, resolved_by: uid });
    log(uid, 'report_' + a.p_action, 'report', r.id, a.p_reason);
    return null;
  },
  admin_add_note: (uid, a) => {
    need(uid, 'moderator', a.p_note);
    const x = a.p_kind === 'report' ? DB.reports.find((r) => r.id === a.p_id) : DB.concerns.find((c) => c.id === a.p_id); if (!x) raise('not_found');
    x.notes.push({ kind: a.p_note_kind, note: a.p_note, created_at: new Date().toISOString(), author: user(uid).email });
    log(uid, a.p_note_kind === 'escalation' ? 'escalation_recorded' : 'note_added', a.p_kind, a.p_id, a.p_note);
    return null;
  },
  admin_lift_sanction: (uid, a) => {
    need(uid, 'moderator', a.p_reason);
    const s = DB.sanctions.find((x) => x.id === a.p_sanction); if (!s || s.lifted_at) raise('not_found');
    s.lifted_at = new Date().toISOString(); log(uid, 'sanction_lifted', 'user', s.user, a.p_reason); return null;
  },
  admin_contact_email: (uid, a) => { need(uid, 'moderator', a.p_reason); const u = user(a.p_user); if (!u) raise('user_not_found'); log(uid, 'contact_email_viewed', 'user', u.id, a.p_reason); return u.email; },
  admin_concerns: (uid, a) => { need(uid, 'moderator'); return DB.concerns.filter((c) => a.p_status === 'all' || (a.p_status === 'closed' ? c.status !== 'open' : c.status === 'open')).map((c) => Object.assign({}, c, { notes: notesOut(c.notes) })); },
  admin_concern_action: (uid, a) => {
    need(uid, 'moderator', a.p_reason);
    const c = DB.concerns.find((x) => x.id === a.p_concern); if (!c || c.status !== 'open') raise('not_found');
    c.status = a.p_status; log(uid, 'concern_' + a.p_status, 'concern', c.id, a.p_reason); return null;
  },
  admin_filter_queue: (uid) => {
    need(uid, 'moderator');
    return DB.reviews.filter((f) => f.status === 'open').map((f) => { const m = DB.meetups.find((x) => x.id === f.meetup); return { id: f.id, meetup_id: f.meetup, terms: f.terms, title: f.title, venue: f.venue, status: f.status, created_at: f.created_at, meetup: m ? { area: m.area, starts_at: m.starts_at, format: m.format, hidden: m.hidden, status: m.status, organiser: person(m.organiser) } : null }; });
  },
  admin_filter_decision: (uid, a) => {
    need(uid, 'moderator', a.p_reason);
    const f = DB.reviews.find((x) => x.id === a.p_review); if (!f || f.status !== 'open') raise('not_found');
    f.status = a.p_decision === 'hide' ? 'hidden' : 'approved';
    if (a.p_decision === 'hide') DB.meetups.find((m) => m.id === f.meetup).hidden = true;
    log(uid, a.p_decision === 'hide' ? 'meetup_hidden' : 'filter_approved', 'meetup', f.meetup, a.p_reason); return null;
  },
  admin_word_filter_test: (uid, a) => { need(uid, 'moderator'); return Object.assign(hits(a.p_text), { normalised: norm(a.p_text).trim() }); },
  admin_word_filter_terms: (uid) => {
    need(uid, 'moderator');
    const out = [];
    for (const kind of ['block', 'review']) for (const [cat, list] of Object.entries(WF[kind])) for (const term of list) out.push({ term, action: kind, category: cat, source: 'file' });
    for (const term of WF.allow) out.push({ term, action: 'allow', category: null, source: 'file' });
    return out;
  },
  admin_partner_orgs: (uid, a) => {
    need(uid, 'admin');
    return DB.orgs.filter((o) => a.p_status === 'all' || o.verification === a.p_status).map((o) => Object.assign({}, o, { owner_first_name: user(o.owner).first_name, owner_email: user(o.owner).email }));
  },
  admin_partner_verify: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    const o = DB.orgs.find((x) => x.id === a.p_org); if (!o) raise('not_found');
    if (a.p_status === 'rejected' && String(a.p_note || '').trim().length < 3) raise('note_required');
    o.verification = a.p_status; o.verification_note = a.p_note || null; log(uid, 'partner_' + a.p_status, 'partner_org', o.id, a.p_reason, { note: a.p_note }); return null;
  },
  admin_partner_plan: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    const o = DB.orgs.find((x) => x.id === a.p_org); if (!o) raise('not_found');
    if (!['pilot', 'rescue', 'breeder', 'club', 'council'].includes(a.p_plan)) raise('invalid_input');
    Object.assign(o, { plan: a.p_plan, plan_until: a.p_until, seats_override: a.p_seats }); log(uid, 'partner_plan_changed', 'partner_org', o.id, a.p_reason, { plan: a.p_plan, seats: a.p_seats }); return null;
  },
  admin_find_user: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    const u = DB.users.find((x) => x.email.toLowerCase() === String(a.p_email).trim().toLowerCase());
    log(uid, 'user_lookup', 'user', u ? u.id : 'not_found', a.p_reason, { found: !!u });
    if (!u) return null;
    return { id: u.id, email: u.email, created_at: ago(500), last_sign_in_at: ago(3), is_admin: !!u.role,
      profile: { first_name: u.first_name, nation: 'sco', plans_when: 'next_month', adult_confirmed: true }, progress_updated_at: ago(3),
      entitlements: DB.entitlements.filter((e) => e.user === u.id).map((e) => Object.assign({}, e, { user: undefined })),
      certificates: DB.certificates.filter((c) => c.user === u.id).map((c) => ({ code: c.code, issued_at: c.issued_at, revoked: c.revoked, revoked_at: c.revoked_at, revoke_reason: c.revoke_reason })),
      partner_staff: DB.orgs.filter((o) => o.owner === u.id).map((o) => ({ org: o.name, org_id: o.id, role: 'owner', verification: o.verification })), partner_groups: [], households: 1,
      meetups: { organised: DB.meetups.filter((m) => m.organiser === u.id).length, joined: 2, reports_made: DB.reports.filter((r) => r.reporter === u.id).length, reports_about: DB.reports.filter((r) => r.reported === u.id).length, blocks_made: 0, blocked_by: 1 },
      sanctions: person(u.id).sanctions, suspended: person(u.id).suspended };
  },
  admin_revoke_certificate: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    const n = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (n(a.p_confirm) !== n(a.p_code)) raise('confirm_required');
    const c = DB.certificates.find((x) => x.code === n(a.p_code)); if (!c || c.revoked) raise('not_found');
    Object.assign(c, { revoked: true, revoked_at: new Date().toISOString(), revoke_reason: a.p_reason }); log(uid, 'certificate_revoked', 'certificate', c.code, a.p_reason); return null;
  },
  admin_grant_pass: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    const e = { id: id('ent'), user: a.p_user, pass: a.p_pass, source: 'admin', source_ref: 'admin:x', market: null, granted_at: new Date().toISOString(), revoked_at: null, revoke_reason: null, sandbox: false };
    DB.entitlements.push(e); log(uid, 'pass_granted', 'user', a.p_user, a.p_reason, { pass: a.p_pass }); return e.id;
  },
  admin_revoke_pass: (uid, a) => {
    need(uid, 'admin', a.p_reason); if (a.p_confirm !== 'REVOKE') raise('confirm_required');
    const e = DB.entitlements.find((x) => x.id === a.p_entitlement); if (!e || e.revoked_at) raise('not_found');
    Object.assign(e, { revoked_at: new Date().toISOString(), revoke_reason: a.p_reason }); log(uid, 'pass_revoked', 'entitlement', e.id, a.p_reason); return null;
  },
  admin_export_user: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    const u = user(a.p_user); if (!u) raise('user_not_found');
    log(uid, 'data_exported', 'user', u.id, a.p_reason);
    return { export: { version: 1, created_at: new Date().toISOString() }, account: { id: u.id, email: u.email }, profile: { first_name: u.first_name },
      certificates: DB.certificates.filter((c) => c.user === u.id), entitlements: DB.entitlements.filter((e) => e.user === u.id),
      reports_made: DB.reports.filter((r) => r.reporter === u.id).map((r) => ({ reason: r.reason, note: r.note })),
      reports_about_them: DB.reports.filter((r) => r.reported === u.id).map((r) => ({ reason: r.reason, created_at: r.created_at })) };
  },
  admin_delete_user: (uid, a) => {
    need(uid, 'admin', a.p_reason);
    const u = user(a.p_user); if (!u) raise('user_not_found');
    if (u.id === uid || u.role) raise('not_allowed');
    if (String(a.p_confirm_email || '').trim().toLowerCase() !== u.email.toLowerCase()) raise('confirm_required');
    DB.users = DB.users.filter((x) => x !== u); DB.deleted.push(u.id); log(uid, 'account_deleted', 'user', u.id, a.p_reason); return null;
  },
  admin_waitlist: (uid, a) => { need(uid, 'admin'); log(uid, 'waitlist_viewed', 'waitlist', null, 'Viewed in the admin console'); return DB.waitlist.filter((w) => !a.p_consented_only || w.marketing_consent); },
  admin_log_export: (uid, a) => { need(uid, 'admin', a.p_reason); log(uid, a.p_kind, 'export', null, a.p_reason, { rows: a.p_rows }); return null; },
  admin_audit_log: (uid, a) => { need(uid, 'admin'); return DB.audit.filter((x) => !a.p_target || x.target_id === a.p_target).slice().reverse().slice(0, a.p_limit || 200); },
  /* support.html (anyone) */
  submit_concern: (uid, a) => {
    if (!['meetup', 'person', 'safeguarding', 'animal_welfare', 'account', 'privacy', 'content', 'other'].includes(a.p_category)) raise('invalid_input');
    if (String(a.p_details || '').trim().length < 10) raise('invalid_input');
    const em = a.p_email ? String(a.p_email).toLowerCase() : null;
    if (em && DB.concerns.filter((c) => c.contact_email === em).length >= 3) raise('too_many_reports');
    const c = { id: id('c'), reference: 'REF' + (DB.concerns.length + 1).toString().padStart(5, '0'), category: a.p_category, about: a.p_about || null, details: a.p_details, contact_email: em, signed_in: !!uid, status: 'open', created_at: new Date().toISOString(), notes: [] };
    DB.concerns.push(c); return c.reference;
  }
};
const KNOWN_TOKENS = {};   /* session token -> user id, like a JWT */
function rpc(name, auth, args) {
  DB.calls.push(name);
  const tok = String(auth || '').replace(/^Bearer /, '');
  const uid = tok === 'anon' ? null : KNOWN_TOKENS[tok];
  if (tok !== 'anon' && !uid) return { status: 401, body: { code: 'PGRST301', message: 'JWT expired' } };
  if (!RPC[name]) return { status: 404, body: { code: 'PGRST202', message: 'Could not find the function' } };
  if (name !== 'submit_concern' && !uid) return { status: 401, body: { code: '42501', message: 'permission denied for function ' + name } };
  try { return { status: 200, body: RPC[name](uid, args) }; } catch (e) { if (e instanceof Fail) return { status: 400, body: { code: 'P0001', message: e.message } }; throw e; }
}

/* The browser half: TRCloud with sign-in, the session token and account deletion going to the stand-in above. */
const STUB = `(function () {
  var uid = window.__uid || "", u = null, subs = [];
  var call = function (m) { return function () { var a = [].slice.call(arguments); return window.__backend(uid, m, JSON.parse(JSON.stringify(a))); }; };
  var notify = function (ev) { subs.forEach(function (f) { try { f(u, ev); } catch (e) { console.error(e); } }); };
  window.TRCloud = {
    enabled: true,
    init: function () { return call("session")().then(function (r) { u = r.user; return { ok: true, user: u }; }); },
    user: function () { return u; },
    onChange: function (f) { subs.push(f); return function () {}; },
    signIn: call("signIn"),
    verifyCode: function (e, c) { return call("verifyCode")(e, c).then(function (r) { if (r.ok) { u = r.user; uid = u.id; notify("SIGNED_IN"); } return r; }); },
    signOut: function () { return call("signOut")().then(function (r) { u = null; notify("SIGNED_OUT"); return r; }); },
    accessToken: function () { return u ? Promise.resolve({ ok: true, token: "tok-" + u.id }) : Promise.resolve({ ok: false, error: { code: "signed_out", message: "Please sign in." } }); },
    deleteAccount: function () { return call("deleteAccount")().then(function (r) { if (r.ok) { u = null; notify("SIGNED_OUT"); } return r; }); }
  };
})();`;
const CLOUD_API = {
  session: (uid) => ({ ok: true, user: DB.sessions[uid] || null }),
  signIn: (uid, email) => (/@/.test(email || '') ? { ok: true } : { ok: false, error: { code: 'invalid_email', message: 'That email address does not look right.' } }),
  verifyCode: (uid, email, c) => {
    if (c !== '123456') return { ok: false, error: { code: 'invalid_code', message: 'That code is not right.' } };
    const u = DB.users.find((x) => x.email === email); if (!u) return { ok: false, error: { code: 'invalid_code', message: 'That code is not right.' } };
    DB.sessions[u.id] = { id: u.id, email: u.email }; KNOWN_TOKENS['tok-' + u.id] = u.id; return { ok: true, user: DB.sessions[u.id] };
  },
  signOut: (uid) => { delete DB.sessions[uid]; return { ok: true }; },
  deleteAccount: (uid) => { if (!DB.sessions[uid]) return { ok: false, error: { code: 'signed_out', message: 'Please sign in first.' } }; DB.users = DB.users.filter((x) => x.id !== uid); DB.deleted.push(uid); delete DB.sessions[uid]; return { ok: true }; }
};
const signedIn = (uid) => { const u = user(uid); DB.sessions[uid] = { id: uid, email: u.email }; KNOWN_TOKENS['tok-' + uid] = uid; };

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const outside = [];
  const mk = async ({ uid = '', config = CONFIG_ON, stub = true, width = 1366, height = 900 } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale: 'en-GB', acceptDownloads: true });
    await ctx.addInitScript((x) => { window.__uid = x; }, uid);
    await ctx.exposeFunction('__backend', (who, m, args) => (CLOUD_API[m] ? JSON.parse(JSON.stringify(CLOUD_API[m](who, ...args))) : { ok: false, error: { code: 'unknown', message: 'unknown' } }));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    if (stub) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    await ctx.route(SUPA + '/rest/v1/rpc/*', (r) => {
      const req = r.request(), name = req.url().split('/rpc/')[1];
      const out = rpc(name, req.headers()['authorization'], JSON.parse(req.postData() || '{}'));
      if (req.headers()['apikey'] !== 'anon') return r.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"No API key"}' });
      r.fulfill({ status: out.status, contentType: 'application/json', body: JSON.stringify(out.body) });
    });
    await ctx.route(/^https?:\/\/(?!localhost)(?!proj\.supabase\.co\/rest)/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'text/plain', body: '' }); });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    return p;
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name), fullPage: true });
  const text = (p, sel) => p.locator(sel).first().innerText();
  const until = (p, fn, arg) => waitUntil(p, fn, arg, { must: true });   /* tests/lib/until.js: a predicate that throws is "not yet" */
  const audits = (action) => DB.audit.filter((a) => a.action === action);
  /* Opens the action dialog with a click, fills it in and presses the main button. Returns whether the button was
     enabled before the confirmation was typed (it must not be, for destructive actions). */
  async function act(p, sel, { reason, confirm, fields = {}, cancel = false } = {}) {
    await p.click(sel);
    await p.waitForSelector('#dlg[open]');
    for (const [k, v] of Object.entries(fields)) { const f = p.locator('#dlg-' + k); if ((await f.evaluate((e) => e.tagName)) === 'SELECT') await f.selectOption(v); else await f.fill(String(v)); }
    const emptyDisabled = await p.locator('#dlg-ok').isDisabled();
    if (reason) await p.fill('#dlg-reason', reason);
    const beforeConfirm = await p.locator('#dlg-ok').isDisabled();
    if (confirm !== undefined) await p.fill('#dlg-confirm', confirm);
    if (cancel) { await p.click('#dlg-cancel'); return { emptyDisabled, beforeConfirm }; }
    const enabled = !(await p.locator('#dlg-ok').isDisabled());
    if (enabled) await p.click('#dlg-ok'); else await p.click('#dlg-cancel');
    await p.waitForFunction(() => !document.querySelector('#dlg') || !document.querySelector('#dlg').open);
    return { emptyDisabled, beforeConfirm, enabled };
  }

  /* ---------- 0. Static: never cached offline, never indexed ---------- */
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const shell = JSON.parse(/^const SHELL = (\[.*\]);$/m.exec(sw)[1]);
  check(!shell.some((f) => /admin/.test(f)), 'the admin console is not in the offline file list');
  check(/\\\/\(js\\\/\)\?admin\\\//.test(sw) && /if \(\/\\\/\(js\\\/\)\?admin\\\/\/\.test\(url\.pathname\)\) return;/.test(sw), 'sw.js never answers or caches admin requests');
  check(['support.html', 'js/support.js', 'delete-account.html', 'js/delete-account.js'].every((f) => shell.includes(f)), 'support.html and delete-account.html work offline (in the list)');
  const adminHtml = fs.readFileSync(path.join(ROOT, 'admin', 'index.html'), 'utf8');
  check(/<meta name="robots" content="noindex, nofollow/.test(adminHtml) && /name="referrer" content="no-referrer"/.test(adminHtml), 'the admin page is noindex and sends no referrer');
  check(!fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).some((f) => /admin\//.test(fs.readFileSync(path.join(ROOT, f), 'utf8'))), 'no public page links to the admin console');

  /* ---------- 1. Accounts off, and people without a role ---------- */
  let p = await mk({ config: CONFIG, stub: false });
  await p.goto(ADMIN);
  await p.waitForSelector('#main h2');
  check(/not switched on/i.test(await text(p, '#main')), 'accounts off: the console says it cannot work', await text(p, '#main'));
  await p.context().close();

  signedIn('u-sam');
  DB.calls.length = 0;
  p = await mk({ uid: 'u-sam' });
  await p.goto(ADMIN);
  await p.waitForSelector('#denied');
  check(/not an admin/i.test(await text(p, '#denied')), 'a signed-in person without a role is refused');
  check(await p.locator('.anav').count() === 0 && await p.locator('[data-tab]').count() === 0, 'refused: no sections are drawn');
  check(DB.calls.join() === 'my_admin_role', 'refused: only the role was asked for', DB.calls);
  const direct = await p.evaluate(async () => { const r = await window.TRAdmin.API.reports(); const d = await window.TRAdmin.API.findUser('alice@example.com', 'curious'); return [r, d]; });
  check(!direct[0].ok && direct[0].error.code === 'not_admin' && !direct[1].ok && direct[1].error.code === 'not_admin', 'refused: the server refuses the queue and a lookup too', direct);
  check(!audits('user_lookup').length, 'refused: nothing was looked up');
  await shot(p, '1-denied.png');
  await p.context().close();

  /* ---------- 2. A moderator signs in with the emailed code ---------- */
  p = await mk({ uid: 'u-mod' });
  await p.goto(ADMIN);
  await p.waitForSelector('#a-email');
  await p.fill('#a-email', 'mod@trialrun.example');
  await p.click('form[data-form="signin"] button[type="submit"]');
  await p.waitForSelector('#a-code');
  await p.fill('#a-code', '000000');
  await p.click('form[data-form="signin"] button[type="submit"]');
  await p.waitForSelector('#amsg.alert:not([hidden])');
  check(/code/i.test(await text(p, '#amsg')), 'sign-in: a wrong code says so');
  await p.fill('#a-code', '123456');
  await p.click('form[data-form="signin"] button[type="submit"]');
  await p.waitForSelector('.anav');
  const modTabs = await p.locator('.anav [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));
  check(modTabs.join() === 'dashboard,reports,concerns,support,filter,health,guide', 'moderator: dashboard, reports, concerns, the support inbox, word filter, service health and the guide only (operations tabs: tests/ops.js)', modTabs);
  check(/Moderator/.test(await text(p, '#role')), 'moderator: the role is shown');
  await p.waitForSelector('#t-reports');
  check(/3/.test(await text(p, '#t-reports b')) && /Overdue/.test(await text(p, '#t-reports')), 'dashboard: 3 open reports, and the oldest is overdue', await text(p, '#t-reports'));
  const modPeople = await p.evaluate(async () => (await window.TRAdmin.API.findUser('alice@example.com', 'Ticket 1')).error.code);
  check(modPeople === 'not_admin', 'moderator: looking up an account is refused by the server', modPeople);

  /* The queue */
  await p.click('[data-tab="reports"]');
  await p.waitForSelector('#report-list');
  const order = await p.locator('#report-list article').evaluateAll((n) => n.map((x) => x.dataset.report));
  check(order.join() === 'r-old,r-mid,r-new', 'queue: open reports only, oldest first', order);
  const old = p.locator('article[data-report="r-old"]');
  check(/Overdue by/.test(await old.locator('[data-sla]').innerText()) && await old.locator('[data-sla].late').count() === 1, 'queue: a 30-hour-old report is marked overdue against 24 hours');
  check(/Due in/.test(await p.locator('article[data-report="r-new"] [data-sla]').innerText()), 'queue: a 2-hour-old report shows the time left');
  check(await old.evaluate((e) => e.classList.contains('priority')) && /Priority/.test(await old.innerText()), 'queue: a home address report is marked priority');
  const oldText = await old.innerText();
  check(/Come to mine for tea/.test(oldText) && /My house, EH6/.test(oldText) && /At a home, or asks for one/.test(oldText) && /come to their flat/.test(oldText), 'queue: the meet-up (title, place, area) and the reason and note are shown', oldText);
  check(/Cat/.test(oldText) && /Recent meet-ups/.test(oldText) && /Pups for sale meet/.test(oldText) && !/cat@example.com/.test(oldText), "queue: the reported person's first name and recent meet-ups, but not their email", oldText);
  check(/From Bob/.test(oldText), "queue: the reporter's first name");
  await old.locator('details.guide summary').count().then((n) => check(n === 1, 'queue: escalation guidance on each open report'));
  check(/999/.test(await old.locator('details.guide').innerText()) && /RSPCA/.test(await old.locator('details.guide').innerText()) && /Scottish SPCA/.test(await old.locator('details.guide').innerText()) && /NSPCC/.test(await old.locator('details.guide').innerText()), 'guidance: police, RSPCA, Scottish SPCA and child safeguarding contacts');
  check(await old.locator('details.guide').evaluate((d) => d.open), 'guidance: open straight away on priority reports');
  await shot(p, '2-queue.png');

  /* Notes and escalation records */
  await old.locator('textarea').fill('Checked the venue: it is a private flat.');
  await old.locator('form[data-form="note"] button').click();
  await until(p, () => /private flat/.test(document.querySelector('article[data-report="r-old"]').innerText));
  await p.locator('article[data-report="r-old"] select').selectOption('escalation');
  await p.locator('article[data-report="r-old"] textarea').fill('Told Police Scotland on 101, ref 123.');
  await p.locator('article[data-report="r-old"] form[data-form="note"] button').click();
  await until(p, () => /ref 123/.test(document.querySelector('article[data-report="r-old"]').innerText));
  check(DB.reports[0].notes.length === 2 && DB.reports[0].notes[1].kind === 'escalation' && audits('escalation_recorded').length === 1, 'queue: notes and escalation records are saved and audited');

  /* Hide: needs a reason */
  let d = await act(p, 'article[data-report="r-old"] [data-act="r-hide"]', { reason: 'Meets at a private home' });
  check(d.emptyDisabled && d.enabled, 'hide: the button waits for a reason');
  await p.waitForSelector('article[data-report="r-old"]', { state: 'detached' });
  check(DB.meetups[1].hidden === true && DB.reports[0].resolution === 'hidden', 'hide: the meet-up is hidden and the report closed');
  const hideLog = audits('meetup_hidden')[0];
  check(hideLog && hideLog.actor_email === 'mod@trialrun.example' && hideLog.reason === 'Meets at a private home' && hideLog.created_at, 'audit: who, what, when and why for hiding', hideLog);
  check(/hidden/i.test(await text(p, '#amsg')), 'hide: confirmation message');

  /* Suspend for N days */
  d = await act(p, 'article[data-report="r-mid"] [data-act="r-suspend"]', { reason: 'Selling puppies at meet-ups', fields: { days: 14 } });
  await p.waitForSelector('article[data-report="r-mid"]', { state: 'detached' });
  const susp = DB.sanctions.find((s) => s.kind === 'suspension');
  check(susp && susp.user === 'u-alice' && Math.round((Date.parse(susp.ends_at) - Date.now()) / 864e5) === 14, 'suspend: Alice is suspended from meet-ups for 14 days', susp);
  check(DB.meetups[0].status === 'cancelled', "suspend: the suspended person's upcoming meet-ups are cancelled");

  /* Ban needs BAN typed */
  d = await act(p, 'article[data-report="r-new"] [data-act="r-ban"]', { reason: 'Repeated harassment after a warning', confirm: 'ban' });
  check(d.beforeConfirm && !d.enabled, 'ban: the button stays off until BAN is typed (lower case is not enough)');
  check(!DB.sanctions.some((s) => s.kind === 'ban'), 'ban: nothing happened without the confirmation');
  const bypass = await p.evaluate(async () => (await window.TRAdmin.API.reportAction('r-new', 'ban', 'Bypass', { confirm: 'nope' })).error.code);
  check(bypass === 'confirm_required', 'ban: the API refuses without BAN too', bypass);
  d = await act(p, 'article[data-report="r-new"] [data-act="r-ban"]', { reason: 'Repeated harassment after a warning', confirm: 'BAN' });
  check(d.enabled, 'ban: typing BAN turns the button on');
  await p.waitForSelector('#no-reports');
  check(DB.sanctions.some((s) => s.kind === 'ban' && s.user === 'u-alice') && audits('sanction_ban').length === 1, 'ban: recorded and audited');
  check(/No open reports/.test(await text(p, '#no-reports')), 'queue: empty once everything is dealt with');

  /* Closed reports, and lifting the suspension */
  await p.selectOption('#r-status', 'closed');
  await p.waitForSelector('article[data-report="r-done"]');
  check(await p.locator('#report-list article').count() === 4, 'closed view: every dealt-with report is listed');
  await act(p, 'article[data-report="r-mid"] [data-act="lift"] >> nth=0', { reason: 'Appeal upheld' });
  await until(p, () => /Lifted/.test((document.querySelector('#amsg') || {}).textContent || ''));
  check(DB.sanctions.filter((s) => s.lifted_at).length === 1 && audits('sanction_lifted')[0].reason === 'Appeal upheld', 'lift: a sanction is lifted with a reason (appeals)');

  /* Showing an email needs a reason and is audited */
  await act(p, 'article[data-report="r-mid"] [data-act="contact"]', { reason: 'Write to her about the suspension' });
  await until(p, () => /alice@example.com/.test(document.querySelector('article[data-report="r-mid"]').innerText));
  check(audits('contact_email_viewed').length === 1, "contact: showing someone's email is audited");

  /* Word filter */
  await p.click('[data-tab="filter"]');
  await p.waitForSelector('#filter-list');
  check(/Pups for sale meet/.test(await text(p, '#filter-list')) && /pups for sale/.test(await text(p, '#filter-list')), 'filter: a borderline meet-up waits for review with the words it hit');
  await p.fill('#ft-text', 'F*U*C*K off, walk in the rapeseed field');
  await p.click('form[data-form="filtertest"] button');
  await p.waitForSelector('#ft-out');
  let ft = await text(p, '#ft-out');
  check(/Nothing caught|Blocked/.test(ft), 'filter tester: answers', ft);
  await p.fill('#ft-text', 'Fuuuck this, and 5h1t');
  await p.click('form[data-form="filtertest"] button');
  await until(p, () => /Blocked/.test(document.querySelector('#ft-out').innerText));
  ft = await text(p, '#ft-out');
  check(/Blocked/.test(ft) && /fuck/.test(ft) && /shit/.test(ft), 'filter tester: stretched letters and number swaps are still blocked', ft);
  await p.fill('#ft-text', 'Puppy walk at the rapeseed field, Scunthorpe');
  await p.click('form[data-form="filtertest"] button');
  await until(p, () => /Nothing caught/.test(document.querySelector('#ft-out').innerText));
  check(true, 'filter tester: allowed words (rapeseed) and place names pass');
  await p.fill('#ft-text', 'Stud dog available, deposit needed');
  await p.click('form[data-form="filtertest"] button');
  await until(p, () => /For review/.test(document.querySelector('#ft-out').innerText));
  check(!/Blocked/.test(await text(p, '#ft-out')), 'filter tester: puppy trade words go to review, not blocked');
  check(await p.locator('details summary', { hasText: 'block: profanity' }).count() === 1, 'filter: the word list is shown by group');
  await act(p, 'article[data-review="fr-1"] [data-act="f-hide"]', { reason: 'Selling puppies' });
  await p.waitForSelector('#no-filter');
  check(DB.meetups[2].hidden && DB.reviews[0].status === 'hidden', 'filter: hiding from the review queue hides the meet-up');
  await shot(p, '3-filter.png');
  await p.context().close();

  /* ---------- 3. The support page: report a concern ---------- */
  p = await mk({ config: CONFIG, stub: false, width: 390, height: 844 });
  await p.goto(URL + 'support.html');
  check(!(await p.locator('#closed').isHidden()) && await p.locator('#concern').isHidden(), 'support: with no server set up, the form is off and says so');
  check(await p.locator('a.support-email').first().getAttribute('href') === 'mailto:support@trialrun.example', 'support: the published support email comes from config.js');
  check(/999/.test(await text(p, 'main')) && /24 hours/.test(await text(p, 'main')), 'support: emergency numbers and the 24-hour response time');
  await p.context().close();

  p = await mk({ stub: false, width: 390, height: 844 });
  await p.goto(URL + 'support.html');
  await p.waitForSelector('#concern:not([hidden])');
  await p.click('#submit');
  await p.waitForSelector('#summary:not([hidden])');
  check(/Choose what it is about/.test(await text(p, '#summary')) && /at least 10/.test(await text(p, '#summary')), 'support: empty form explains what is missing');
  await p.selectOption('#category', 'safeguarding');
  await p.fill('#about', 'Puppy walk at Inverleith Park, Saturday');
  await p.fill('#details', 'A teenager came alone and an adult asked for her number.');
  await p.fill('#email', 'worried@example.com');
  await p.click('#submit');
  await p.waitForSelector('#done:not([hidden])');
  check(/REF00001/.test(await text(p, '#done-ref')) && /worried@example.com/.test(await text(p, '#done')), 'support: the report is sent and a reference shown');
  check(DB.concerns.length === 1 && DB.concerns[0].category === 'safeguarding' && DB.concerns[0].contact_email === 'worried@example.com' && !DB.concerns[0].signed_in, 'support: saved with the category and email');
  await p.click('#again');
  await p.selectOption('#category', 'other');
  await p.fill('#details', 'And another thing to add here.');
  await p.fill('#email', 'worried@example.com');
  await p.click('#submit');
  await p.waitForSelector('#fail:not([hidden])');
  check(/wait a few seconds/.test(await text(p, '#fail')) && DB.concerns.length === 1, 'support: a second report straight away is held back in the page');
  await shot(p, '4-support.png');
  /* the server's limit (3 an hour per email address) */
  DB.concerns.push(...[2, 3].map((n) => ({ id: 'c-x' + n, reference: 'X' + n, category: 'other', details: 'filler text', contact_email: 'worried@example.com', status: 'reviewed', notes: [], created_at: new Date().toISOString() })));
  await p.evaluate(() => { /* skip the page's own 30-second wait */ const t = Date.now; Date.now = () => t() + 60000; });
  await p.click('#submit');
  await until(p, () => /a lot of reports/.test(document.querySelector('#fail').innerText));
  check(DB.concerns.length === 3, 'support: the server rate limit is explained (too many reports)');
  await p.context().close();

  p = await mk({ config: CONFIG_TS, stub: false, width: 390, height: 844 });
  await p.goto(URL + 'support.html');
  await p.waitForSelector('#concern:not([hidden])');
  check(!(await p.locator('#ts-field').isHidden()), 'support: Turnstile shows when concernUrl and a site key are set');
  await p.selectOption('#category', 'other'); await p.fill('#details', 'Testing the spam check here.');
  await p.click('#submit');
  await p.waitForSelector('#summary:not([hidden])');
  check(/spam check/.test(await text(p, '#summary')) && DB.concerns.length === 3, 'support: without a Turnstile token nothing is sent');
  check(outside.some((u) => /challenges\.cloudflare\.com\/turnstile/.test(u)), 'support: the Turnstile script is asked for');
  await p.context().close();

  /* ---------- 4. An admin: concerns, partners, people, waitlist, audit ---------- */
  signedIn('u-admin');
  p = await mk({ uid: 'u-admin' });
  await p.goto(ADMIN + '#concerns');
  await p.waitForSelector('#concern-list');
  const adminTabs = await p.locator('.anav [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));
  check(adminTabs.join() === 'dashboard,reports,concerns,support,filter,partners,people,purchases,waitlist,insights,switches,health,content,retention,audit,guide', 'admin: every section', adminTabs);
  check(/teenager came alone/.test(await text(p, '#concern-list')) && /REF00001/.test(await text(p, '#concern-list')), 'concerns: the support form report is in the console');
  check(await p.locator('article.concern.priority').count() === 1, 'concerns: safeguarding is marked priority');
  await act(p, '[data-act="c-actioned"]', { reason: 'Organiser banned, police told' });
  await until(p, () => !document.querySelector('article[data-concern]'));
  check(DB.concerns[0].status === 'actioned' && audits('concern_actioned').length === 1, 'concerns: closed with a reason');

  /* Partners */
  await p.click('[data-tab="partners"]');
  await p.waitForSelector('#org-list');
  const orgText = await text(p, 'article[data-org="org-1"]');
  check(/Happy Paws Rescue/.test(orgText) && /1234567/.test(orgText) && /sam@example.com/.test(orgText) && /Bristol/.test(orgText), 'partners: a pending organisation with its details and owner', orgText);
  check(await p.locator('article[data-org="org-1"] a[href*="register-of-charities.charitycommission"]').count() === 1, 'partners: links to the charity registers for rescues');
  check(await p.locator('article[data-org="org-2"] a[href^="javascript"]').count() === 0, 'partners: an unsafe website address is not linked');
  await act(p, 'article[data-org="org-1"] [data-act="p-verify"]', { reason: 'Charity 1234567 checked on the register' });
  await until(p, () => !document.querySelector('article[data-org="org-1"]'));
  check(DB.orgs[0].verification === 'verified' && audits('partner_verified')[0].reason === 'Charity 1234567 checked on the register', 'partners: verified, with the reason in the audit log');
  d = await act(p, 'article[data-org="org-2"] [data-act="p-reject"]', { reason: 'No licence', fields: { note: '' } });
  await p.waitForSelector('#amsg.alert:not([hidden])');
  check(/note for the organisation/i.test(await text(p, '#amsg')) && DB.orgs[1].verification === 'pending', 'partners: rejecting needs a note for the organisation');
  await act(p, 'article[data-org="org-2"] [data-act="p-reject"]', { reason: 'No licence', fields: { note: 'We could not find a breeding licence. Send us the licence number.' } });
  await until(p, () => !document.querySelector('article[data-org="org-2"]'));
  check(DB.orgs[1].verification === 'rejected' && /licence number/.test(DB.orgs[1].verification_note), 'partners: rejected with a note');
  await p.selectOption('#o-status', 'verified');
  await p.waitForSelector('article[data-org="org-1"]');
  await act(p, 'article[data-org="org-1"] [data-act="p-plan"]', { reason: 'Invoice INV-001 paid', fields: { plan: 'rescue', until: '2027-12-31', seats: 12 } });
  await until(p, () => /rescue until/.test(document.querySelector('article[data-org="org-1"]').innerText));
  check(DB.orgs[0].plan === 'rescue' && DB.orgs[0].plan_until === '2027-12-31' && DB.orgs[0].seats_override === 12 && audits('partner_plan_changed').length === 1, 'partners: plan, end date and seats changed and audited', DB.orgs[0]);
  await shot(p, '5-partners.png');

  /* People: lookup */
  await p.click('[data-tab="people"]');
  await p.fill('#u-email', 'alice@example.com');
  await p.click('form[data-form="lookup"] button');
  await p.waitForSelector('#amsg.alert:not([hidden])');
  check(/reason/i.test(await text(p, '#amsg')) && !audits('user_lookup').length, 'people: a lookup needs a reason');
  await p.fill('#u-reason', 'Support ticket 42');
  await p.click('form[data-form="lookup"] button');
  await p.waitForSelector('#person');
  const pt = await text(p, '#person');
  check(/alice@example.com/.test(pt) && /learner/.test(pt) && new RegExp(CERT).test(pt) && /1 organised, 2 joined/.test(pt) && /3 reports about them/.test(pt), 'people: passes, certificates and meet-up counts', pt);
  check(audits('user_lookup')[0].reason === 'Support ticket 42', 'people: the lookup is audited with its reason');

  /* Revoke a certificate: type the code */
  d = await act(p, `[data-act="u-revokecert"][data-code="${CERT}"]`, { reason: 'Certificate obtained by cheating', confirm: 'TRC0000000' });
  check(d.beforeConfirm && !d.enabled && !DB.certificates[0].revoked, 'certificate: the wrong code keeps the button off');
  d = await act(p, `[data-act="u-revokecert"][data-code="${CERT}"]`, { reason: 'Certificate obtained by cheating', confirm: 'trc-7q4k-9mzp' });
  check(d.enabled, 'certificate: the code typed in any case, with dashes, turns it on');
  await until(p, () => /revoked/.test(document.querySelector('#u-certs').innerText));
  check(DB.certificates[0].revoked && DB.certificates[0].revoke_reason === 'Certificate obtained by cheating' && audits('certificate_revoked').length === 1, 'certificate: revoked with the reason, audited');

  /* Passes */
  await act(p, '[data-act="u-grant"][data-pass="household"]', { reason: 'Purchase did not arrive, ticket 42' });
  await until(p, () => /household/.test(document.querySelector('#u-passes').innerText));
  check(DB.entitlements.some((e) => e.user === 'u-alice' && e.pass === 'household' && e.source === 'admin') && audits('pass_granted').length === 1, 'pass: granted by an admin, logged');
  d = await act(p, '[data-act="u-revokepass"][data-id="ent-1"]', { reason: 'Refunded in Stripe', confirm: 'revoke' });
  check(!d.enabled && !DB.entitlements[0].revoked_at, 'pass: revoking needs REVOKE in capitals');
  d = await act(p, '[data-act="u-revokepass"][data-id="ent-1"]', { reason: 'Refunded in Stripe', confirm: 'REVOKE' });
  await until(p, () => /Revoked/.test(document.querySelector('#u-passes').innerText));
  check(DB.entitlements[0].revoked_at && audits('pass_revoked')[0].reason === 'Refunded in Stripe', 'pass: revoked (support refund), logged');

  /* Subject access export */
  const dl = p.waitForEvent('download');
  await act(p, '[data-act="u-export"]', { reason: 'SAR-2026-001 by email' });
  const file = await dl;
  const exported = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
  check(/^pawprentice-data-u-alice/.test(file.suggestedFilename()) && /\.json$/.test(file.suggestedFilename()), 'export: a JSON file named for the account', file.suggestedFilename());
  check(exported.account.email === 'alice@example.com' && exported.certificates.length === 1 && exported.entitlements.length === 2 && Array.isArray(exported.reports_about_them), 'export: the account, certificates, passes and reports', exported);
  check(!JSON.stringify(exported.reports_about_them).includes('u-bob') && !JSON.stringify(exported.reports_about_them).includes('Bob'), 'export: reports about them do not name who reported');
  check(audits('data_exported')[0].reason === 'SAR-2026-001 by email', 'export: audited');

  /* Delete: type the email; admins cannot be deleted here */
  d = await act(p, '[data-act="u-delete"]', { reason: 'Erasure request ER-9', confirm: 'alice@example.co' });
  check(d.beforeConfirm && !d.enabled && user('u-alice'), 'delete: a mistyped email keeps the button off');
  d = await act(p, '[data-act="u-delete"]', { reason: 'Erasure request ER-9', confirm: 'Alice@Example.com' });
  await until(p, () => !document.querySelector('#person'));
  check(!user('u-alice') && DB.deleted.includes('u-alice') && audits('account_deleted')[0].reason === 'Erasure request ER-9', 'delete: the account is deleted and audited');
  await p.fill('#u-email', 'mod@trialrun.example');
  await p.click('form[data-form="lookup"] button');
  await p.waitForSelector('#person');
  check(await p.locator('[data-act="u-delete"]').count() === 0, 'delete: not offered for admins and moderators');
  const selfDelete = await p.evaluate(async () => (await window.TRAdmin.API.deleteUser('u-admin', 'Testing', 'admin@trialrun.example', 'admin@trialrun.example')).error.code);
  check(selfDelete === 'not_allowed', 'delete: the server refuses an admin account', selfDelete);
  await p.fill('#u-email', 'nobody@example.com');
  await p.click('form[data-form="lookup"] button');
  await p.waitForSelector('#u-none');
  check(true, 'people: an unknown email says so');

  /* The action dialog (docs/security-review.md, finding 30): intro and confirmLabel are text, escaped inside ask(),
     unless built with html`...`, which escapes each value. A name holding markup shows as typed and runs nothing. */
  const evil = '<img src=x onerror="window.__pwned=1">Eve\'s';
  const dlgRuns = await p.evaluate(async (name) => {
    const C = await import(location.origin + '/js/admin/console.js'), U = await import(location.origin + '/js/admin/util.js');
    const out = [];
    for (const [intro, confirmLabel] of [[name + ' is warned.', 'Type ' + name], [U.html`<b>${name}</b> is warned.`, U.html`Type <b>${name}</b>`]]) {
      const done = C.ask({ title: 'Warn ' + name, intro, okLabel: 'Warn', confirmWord: 'WARN', confirmLabel });
      await new Promise((r) => setTimeout(r, 100));
      const d = document.getElementById('dlg');
      out.push({ imgs: d.querySelectorAll('img').length, intro: d.querySelector('#dlg-intro').textContent, bold: d.querySelectorAll('#dlg-intro b, label[for="dlg-confirm"] b').length,
        label: d.querySelector('label[for="dlg-confirm"]').textContent, title: d.querySelector('#dlg-title').textContent });
      document.getElementById('dlg-cancel').click();
      out[out.length - 1].result = await done;
    }
    await new Promise((r) => setTimeout(r, 300));
    return { out, pwned: !!window.__pwned };
  }, evil);
  const [asText, asHtml] = dlgRuns.out;
  check(asText.imgs === 0 && asText.intro === evil + ' is warned.' && asText.label === 'Type ' + evil && asText.title === 'Warn ' + evil && asText.bold === 0 && asText.result === null,
    'dialog: a plain intro and confirmation label with <img onerror> in a name show as text', asText);
  check(asHtml.imgs === 0 && asHtml.intro === evil + ' is warned.' && asHtml.label === 'Type ' + evil && asHtml.bold === 2,
    'dialog: html`...` keeps its own bold but shows the name inside it as text', asHtml);
  check(!dlgRuns.pwned, 'dialog: the onerror never ran');

  /* Waitlist */
  await p.click('[data-tab="waitlist"]');
  await p.waitForSelector('#w-table');
  check(await p.locator('#w-table tbody tr').count() === 3, 'waitlist: only people who agreed to marketing by default');
  await p.uncheck('#w-consent');
  await until(p, () => document.querySelectorAll('#w-table tbody tr').length === 4);
  check(/quiet@example.com/.test(await text(p, '#w-table')), 'waitlist: unticking shows everyone');
  const dl2 = p.waitForEvent('download');
  await act(p, '[data-act="w-csv"]', { reason: 'Launch email' });
  const csv = fs.readFileSync(await (await dl2).path(), 'utf8');
  const lines = csv.replace(/^﻿/, '').trim().split('\r\n');
  check(lines.length === 3 && !/quiet@/.test(csv), 'CSV: only people who agreed to marketing, one row per email', lines);
  check(/"Keen again"/.test(csv) && !/"Keen",/.test(csv), 'CSV: the newest sign-up wins for a repeated email');
  check(/"'=HYPERLINK/.test(csv) && !/(^|,)"=/.test(csv), 'CSV: a cell that starts with = cannot run as a formula', lines[2]);
  check(audits('waitlist_csv')[0] && audits('waitlist_csv')[0].detail.rows === 2 && audits('waitlist_csv')[0].reason === 'Launch email', 'CSV: the download is audited with its row count and purpose');

  /* Audit log */
  await p.click('[data-tab="audit"]');
  await p.waitForSelector('#audit-table');
  const at = await text(p, '#audit-table');
  check(/account_deleted/.test(at) && /Erasure request ER-9/.test(at) && /admin@trialrun.example/.test(at) && /mod@trialrun.example/.test(at), 'audit: who, what and why for every action');
  await p.fill('#au-target', 'u-alice');
  await p.click('form[data-form="audit"] button');
  await until(p, () => document.querySelectorAll('#audit-table tbody tr').length > 0 && ![...document.querySelectorAll('#audit-table tbody tr')].some((r) => !/u-alice/.test(r.innerText)));
  check(true, 'audit: filter by target');
  await shot(p, '6-audit.png');

  /* Dashboard */
  await p.click('[data-tab="dashboard"]');
  await p.waitForSelector('#passes');
  check(/stripe/.test(await text(p, '#passes')) && /apple/.test(await text(p, '#passes')) && /verified/.test(await text(p, '#partner-counts')) && /9/.test(await text(p, '#signups')), 'dashboard: passes by product and channel, partners by status, sign-ups per week');
  check(/0/.test(await text(p, '#t-reports b')) && /1 valid|0 valid/.test(await text(p, '#t-certs')), 'dashboard: open reports and certificates');
  await shot(p, '7-dashboard.png');
  /* Narrow screens still work */
  await p.setViewportSize({ width: 800, height: 900 });
  check(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'narrow: no sideways scrolling at 800px');
  await p.context().close();

  /* ---------- 5. Deleting an account on the web ---------- */
  p = await mk({ config: CONFIG, stub: false, width: 390, height: 844 });
  await p.goto(URL + 'delete-account.html');
  check(!(await p.locator('#web-off').isHidden()) && /Me/.test(await text(p, 'main ol')) && /Delete my account/.test(await text(p, 'main ol')), 'delete page: explains the in-app steps; web deletion off without accounts');
  check(/Kept:/.test(await text(p, 'main')) && /support@trialrun.example/.test(await text(p, 'main')), 'delete page: what is kept, and the support email');
  await p.context().close();
  p = await mk({ uid: 'u-bob', width: 390, height: 844 });
  await p.goto(URL + 'delete-account.html');
  await p.waitForSelector('#signin:not([hidden])');
  await p.fill('#email', 'bob@example.com');
  await p.click('#signin-btn');
  await p.waitForSelector('#code-field:not([hidden])');
  await p.fill('#code', '123456');
  await p.click('#signin-btn');
  await p.waitForSelector('#confirm:not([hidden])');
  check(/bob@example.com/.test(await text(p, '#who')) && await p.locator('#delete-btn').isDisabled(), 'delete page: signed in, the button waits for DELETE');
  await p.fill('#typed', 'delet');
  check(await p.locator('#delete-btn').isDisabled(), 'delete page: a partial word is not enough');
  await p.fill('#typed', 'DELETE');
  await p.click('#delete-btn');
  await p.waitForSelector('#deleted:not([hidden])');
  check(!user('u-bob') && DB.deleted.includes('u-bob'), 'delete page: the account is deleted through deleteAccount (the same path as the app)');
  await shot(p, '8-delete.png');
  await p.context().close();

  /* ---------- 6. The meetups flag ---------- */
  const SAVE = { v: 1, ver: 2, view: 'road', onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, nation: 'sco', road: { seeded: true } };
  for (const [cfg, on] of [[CONFIG_MEETUPS_OFF, false], [CONFIG_MEETUPS_ON, true]]) {
    p = await mk({ config: cfg, stub: false, width: 390, height: 844 });
    await p.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, SAVE);
    await p.goto(URL);
    await p.evaluate(() => go('local'));
    await p.waitForSelector('#local-find');
    const n = await p.locator('#circles').count();
    check(on ? n === 1 && await p.locator('#circles-support a[href="support.html"]').count() === 1 : n === 0, on ? 'meetups flag on: prep circles, with a link to report a concern' : 'meetups flag off: no prep circles card at all');
    await p.context().close();
  }

  check(!outside.some((u) => !/challenges\.cloudflare\.com|fonts/.test(u)), 'nothing else is sent anywhere', outside);
  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('admin: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
