/* The expert Q&A board (the expertQA flag; docs/expert-qa.md): the Learn card, the public board, a question with its
   expert answers, asking (18+, the emergency and health screen, personal data refused), My questions, helpful votes,
   reports, the expert area (declaration, answering), and the admin console's Q&A tab (the queue, experts, the audit
   log) and Q&A reports in Reports, with a stand-in database. The stand-in answers the 0036_expert_qa.sql functions in
   small; the real rules (RLS, grants, the screen in the database, rate limits, pre-moderation, experts' dates and
   bodies, retention, download and delete) are tested in supabase/tests/expert_qa_check.sql.
   Covers: the flag off (nothing fetched, Learn unchanged, #qa= ignored, no Q&A tab, no calls); the screen's rules are
   the AI helper's own and the same in the database; the app's text rules agree with the database's on the same samples;
   reading signed out (the public key, nobody's identity, the "not a substitute for your vet" line on every answer, the
   badge, the one listing link, Report through the support page); asking (the 18+ step, contact details and "DM me"
   stopped before sending, an emergency never sent with "Phone your vet now", a health question needing the "not a
   diagnosis" tick); My questions and deleting with a confirm step; helpful votes (aria-pressed, no downvote, not your
   own); reporting an answer; the expert declaration and answering (self-promotion and links stopped); the admin tab
   (approve, reject with a category, hide an answer, grant an expert, revoke needs REVOKE, the audit log); a Q&A report
   in Reports hidden from there; German and Welsh; 320 px; dark mode.
   All people are made up (example.test addresses). Nothing leaves the test server and the stand-ins.
   Run with: NODE_PATH=$(npm root -g) node tests/expert-qa.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', 'www'), REPO = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'expert-qa');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const served = [];
const server = http.createServer((req, res) => {
  served.push(req.url);
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let URL = '';
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const cfg = (flags = {}) => CONFIG + `\nObject.assign(window.TR_CONFIG, ${JSON.stringify({ supabaseUrl: SUPA, supabaseAnonKey: 'anon' })}); Object.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});`;
const OFF = cfg({}), ON = cfg({ expertQA: true });

/* ---------- The stand-in database (0036 in small) ---------- */
class Fail extends Error {}
const raise = (c) => { throw new Fail(c); };
const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const TODAY = new Date().toISOString().slice(0, 10);
const DB = {
  users: { 'u-ann': { email: 'ann@example.test', adult: false }, 'u-bob': { email: 'bob@example.test', adult: true }, 'u-vet': { email: 'vera@example.test', adult: true },
    'u-mod': { email: 'mo@example.test', role: 'moderator', adult: true }, 'u-admin': { email: 'adele@example.test', role: 'admin', adult: true }, 'u-tom': { email: 'tom@example.test', adult: true } },
  experts: {}, questions: [], answers: [], votes: [], reports: [], audit: [], calls: [],
  bodies: [{ id: uuid(), name: 'Example Trainers Guild', types: ['trainer', 'behaviourist'], active: true }]
};
DB.experts['u-vet'] = { profession: 'vet', name: 'Dr Vera Example', number: '1234567', evidence: 'RCVS register checked by hand on ' + TODAY, verified: TODAY, recheck: '2099-01-01', status: 'active', conflicts_none: null, conflicts: null,
  listing: { name: 'Example Vets', url: 'https://vets.example.test/', town: 'Testville' }, ref: 'DVET0001' };
DB.experts['u-tom'] = { profession: 'trainer', name: 'Tom Example', number: 'M-555', evidence: 'Guild register checked', verified: TODAY, recheck: '2099-01-01', status: 'active', conflicts_none: false, conflicts: 'Paid talks for a pet food company', listing: null, body: 'Example Trainers Guild' };
const expertPublic = (uid) => { const e = DB.experts[uid]; return e && { name: e.name, profession: e.profession, verified_on: e.verified, current: e.recheck >= TODAY, conflicts_none: e.conflicts_none, conflicts: e.conflicts, body: e.body || null, listing: e.listing }; };
const shows = (a) => !a.hidden && DB.experts[a.expert] && DB.experts[a.expert].status === 'active';
const visible = (q) => q.status === 'published' && !q.hidden;
const helpful = (a) => DB.votes.filter((v) => v.answer === a.id).length;
const answerJson = (a, uid) => ({ id: a.id, body: a.body, created_at: a.created_at, helpful: helpful(a), voted: DB.votes.some((v) => v.answer === a.id && v.user === uid), mine: a.expert === uid, expert: expertPublic(a.expert) });
const member = (uid) => { if (!uid) raise('not_signed_in'); if (!DB.users[uid].adult) raise('adult_required'); return uid; };
const admin = (uid, min, reason) => { const r = (DB.users[uid] || {}).role; if (!r || (min === 'admin' && r !== 'admin')) raise('not_admin'); if (reason !== undefined && String(reason || '').trim().length < 3) raise('reason_required'); };
const log = (uid, action, type, id, reason) => DB.audit.unshift({ id: DB.audit.length + 1, actor_email: DB.users[uid].email, actor_role: DB.users[uid].role, action, target_type: type, target_id: id, reason, created_at: now() });
/* The same order of checks as qa_ask; the text patterns are the app's own (tested against the database's samples below). */
let RULES = null, SCREEN = null;
const adminQ = (q) => ({ id: q.id, title: q.title, body: q.body, topic: q.topic, age_band: q.age_band, health: q.health, status: q.status, hidden: q.hidden, reject_category: q.reject_category || null,
  review_reason: q.review_reason || null, reviewed_at: q.reviewed_at || null, created_at: q.created_at, published_at: q.published_at || null, screen: SCREEN.healthScreen(q.title + ' ' + q.body), filter: { title: {}, body: {} },
  open_reports: DB.reports.filter((r) => r.q === q.id && !r.a && r.status === 'open').length, report_reasons: [], oldest_open_report_at: null,
  asker: { id: q.user, first_name: 'Ann', deleted: false, suspended: false, sanctions: [], reports_about: 0, open_reports_about: 0, questions_30_days: 1, rejected_30_days: 0 },
  answers: DB.answers.filter((a) => a.q === q.id).map((a) => ({ id: a.id, body: a.body, created_at: a.created_at, hidden: !!a.hidden, hidden_reason: a.hidden_reason || null, helpful: helpful(a),
    open_reports: DB.reports.filter((r) => r.a === a.id && r.status === 'open').length, report_reasons: DB.reports.filter((r) => r.a === a.id && r.status === 'open').map((r) => r.reason), filter: {},
    expert: Object.assign(expertPublic(a.expert) || {}, { id: a.expert, status: (DB.experts[a.expert] || {}).status }) })) });
const RPC = {
  my_admin_role: (uid) => ((DB.users[uid] || {}).role || null),
  admin_dashboard: (uid) => { admin(uid, 'moderator'); return {}; },
  qa_me: (uid) => {
    if (!uid) raise('not_signed_in');
    const e = DB.experts[uid];
    return { adult: !!DB.users[uid].adult, suspended: false, questions_per_day: 3, pending_max: 3, pending: DB.questions.filter((q) => q.user === uid && q.status === 'pending').length,
      expert: e && e.status !== 'revoked' ? Object.assign(expertPublic(uid), { status: e.status, recheck_by: e.recheck, can_answer: e.status === 'active' && e.recheck >= TODAY && e.conflicts_none !== null }) : null };
  },
  qa_confirm_adult: (uid) => { if (!uid) raise('not_signed_in'); DB.users[uid].adult = true; return null; },
  qa_board: (uid, a) => {
    if (a.p_topic && !RULES.TOPICS.includes(a.p_topic)) raise('invalid_input');
    const s = (a.p_search || '').toLowerCase();
    const list = DB.questions.filter(visible).filter((q) => (!a.p_topic || q.topic === a.p_topic) && (!s || (q.title + ' ' + q.body).toLowerCase().includes(s)))
      .sort((x, y) => (x.published_at < y.published_at ? 1 : -1));
    return { items: list.slice(0, 20).map((q) => ({ id: q.id, title: q.title, excerpt: q.body.slice(0, 160), topic: q.topic, age_band: q.age_band, health: q.health, published_at: q.published_at,
      answers: DB.answers.filter((x) => x.q === q.id && shows(x)).length, professions: [...new Set(DB.answers.filter((x) => x.q === q.id && shows(x)).map((x) => DB.experts[x.expert].profession))] })), more: list.length > 20 };
  },
  qa_question: (uid, a) => {
    const q = DB.questions.find((x) => x.id === a.p_id);
    if (!q || !(visible(q) || q.user === uid)) raise('question_not_found');
    return { id: q.id, title: q.title, body: q.body, topic: q.topic, age_band: q.age_band, health: q.health, published_at: q.published_at || null, mine: q.user === uid,
      status: q.user === uid ? (q.hidden ? 'hidden' : q.status) : null, reject_category: q.user === uid ? q.reject_category || null : null,
      answers: DB.answers.filter((x) => x.q === q.id && shows(x)).sort((x, y) => helpful(y) - helpful(x)).map((x) => answerJson(x, uid)),
      answered_by_me: DB.answers.some((x) => x.q === q.id && x.expert === uid) };
  },
  qa_ask: (uid, a) => {
    member(uid);
    if (!a.p_title || a.p_title.length < 10 || !a.p_body || a.p_body.length < 20 || !RULES.TOPICS.includes(a.p_topic) || !RULES.AGE_BANDS.includes(a.p_age_band)) raise('invalid_input');
    const bad = RULES.textProblem(a.p_title) || RULES.textProblem(a.p_body); if (bad) raise(bad);
    const sc = SCREEN.healthScreen(a.p_title + '\n' + a.p_body);
    if (sc === 'emergency') raise('health_emergency');
    if (sc === 'vet' && a.p_health_ack !== true) raise('health_ack_required');
    if (DB.questions.filter((q) => q.user === uid && q.status === 'pending').length >= 3) raise('too_many_pending');
    const q = { id: uuid(), user: uid, title: a.p_title, body: a.p_body, topic: a.p_topic, age_band: a.p_age_band, health: sc === 'vet' ? 'vet' : 'none', status: 'pending', hidden: false, created_at: now() };
    DB.questions.push(q); return q.id;
  },
  qa_my_questions: (uid) => { if (!uid) raise('not_signed_in'); return DB.questions.filter((q) => q.user === uid).map((q) => ({ id: q.id, title: q.title, topic: q.topic, age_band: q.age_band, status: q.hidden ? 'hidden' : q.status, reject_category: q.reject_category || null, created_at: q.created_at, published_at: q.published_at || null, answers: DB.answers.filter((x) => x.q === q.id && shows(x)).length })); },
  qa_withdraw: (uid, a) => { const q = DB.questions.find((x) => x.id === a.p_id && x.user === uid); if (!q) raise('question_not_found'); if (DB.reports.some((r) => r.q === q.id && r.status === 'open')) raise('under_review'); DB.questions = DB.questions.filter((x) => x !== q); DB.answers = DB.answers.filter((x) => x.q !== q.id); return null; },
  qa_vote: (uid, a) => {
    member(uid);
    const x = DB.answers.find((y) => y.id === a.p_answer); if (!x || !shows(x)) raise('answer_not_found'); if (x.expert === uid) raise('own_answer');
    DB.votes = DB.votes.filter((v) => !(v.answer === x.id && v.user === uid)); if (a.p_helpful === true) DB.votes.push({ answer: x.id, user: uid });
    return { helpful: helpful(x), voted: a.p_helpful === true };
  },
  qa_report: (uid, a) => {
    if (!uid) raise('not_signed_in');
    if (!['unsafe', 'home_address', 'contact_details', 'under_18', 'harassment', 'dog_welfare', 'spam', 'other', 'harmful_advice'].includes(a.p_reason)) raise('invalid_input');
    const q = DB.questions.find((x) => x.id === a.p_question); if (!q) raise('question_not_found');
    const ans = a.p_answer ? DB.answers.find((x) => x.id === a.p_answer) : null;
    DB.reports.push({ id: uuid(), reporter: uid, q: q.id, a: ans ? ans.id : null, reported: ans ? ans.expert : q.user, reason: a.p_reason, note: a.p_note, status: 'open', created_at: now() });
    return null;
  },
  qa_expert_declare: (uid, a) => {
    const e = DB.experts[uid]; if (!e) raise('not_expert');
    if (typeof a.p_none !== 'boolean' || (!a.p_none && (!a.p_conflicts || a.p_conflicts.length < 3))) raise('invalid_input');
    if (a.p_conflicts) { const bad = RULES.textProblem(a.p_conflicts, true); if (bad) raise(bad); }
    e.conflicts_none = a.p_none; e.conflicts = a.p_none ? null : a.p_conflicts; return RPC.qa_me(uid);
  },
  qa_answer_post: (uid, a) => {
    member(uid);
    const e = DB.experts[uid]; if (!e || e.status !== 'active') raise('not_expert'); if (e.conflicts_none === null) raise('conflicts_required');
    const q = DB.questions.find((x) => x.id === a.p_question); if (!q || !visible(q)) raise('question_not_found');
    if (DB.answers.some((x) => x.q === q.id && x.expert === uid)) raise('already_answered');
    if (!a.p_body || a.p_body.length < 20) raise('invalid_input');
    const bad = RULES.textProblem(a.p_body, true); if (bad) raise(bad);
    const x = { id: uuid(), q: q.id, expert: uid, body: a.p_body, created_at: now() }; DB.answers.push(x); return x.id;
  },
  admin_qa_queue: (uid, a) => {
    admin(uid, 'moderator');
    const f = { pending: (q) => q.status === 'pending', reported: (q) => DB.reports.some((r) => r.q === q.id && r.status === 'open'), published: (q) => visible(q), hidden: (q) => q.hidden, rejected: (q) => q.status === 'rejected' }[a.p_view];
    if (!f) raise('invalid_input');
    return DB.questions.filter(f).map(adminQ);
  },
  admin_qa_decision: (uid, a) => {
    admin(uid, 'moderator', a.p_reason);
    const q = DB.questions.find((x) => x.id === a.p_question); if (!q) raise('question_not_found');
    if (a.p_decision === 'reject' && !RULES.REJECT_CATEGORIES.includes(a.p_category)) raise('invalid_input');
    if (['approve', 'reject'].includes(a.p_decision) && q.status !== 'pending') raise('already_closed');
    if (a.p_decision === 'approve') Object.assign(q, { status: 'published', published_at: now() });
    else if (a.p_decision === 'reject') Object.assign(q, { status: 'rejected', reject_category: a.p_category });
    else q.hidden = a.p_decision === 'hide';
    Object.assign(q, { review_reason: a.p_reason, reviewed_at: now() });
    log(uid, 'qa_question_' + { approve: 'approved', reject: 'rejected', hide: 'hidden', unhide: 'unhidden' }[a.p_decision], 'qa_question', q.id, a.p_reason);
    return null;
  },
  admin_qa_answer_hide: (uid, a) => { admin(uid, 'moderator', a.p_reason); const x = DB.answers.find((y) => y.id === a.p_answer); if (!x) raise('answer_not_found'); x.hidden = a.p_hidden; x.hidden_reason = a.p_hidden ? a.p_reason : null; log(uid, a.p_hidden ? 'qa_answer_hidden' : 'qa_answer_unhidden', 'qa_answer', x.id, a.p_reason); return null; },
  admin_qa_experts: (uid) => { admin(uid, 'admin'); return Object.entries(DB.experts).map(([id, e]) => ({ id, email: DB.users[id].email, name: e.name, profession: e.profession, register_number: e.number, body: e.body || null, body_active: true,
    evidence: e.evidence, verified_at: e.verified, recheck_by: e.recheck, status: e.status, status_reason: e.status_reason || null, state: e.status !== 'active' ? e.status : 'active', directory_ref: e.ref || null, listing: e.listing,
    conflicts_none: e.conflicts_none, conflicts: e.conflicts, answers: DB.answers.filter((x) => x.expert === id).length, answers_hidden: 0, open_reports: 0, suspended: false })); },
  admin_directory_bodies: (uid) => { admin(uid, 'moderator'); return DB.bodies; },
  admin_qa_expert_grant: (uid, a) => {
    admin(uid, 'admin', a.p_reason);
    const id = Object.keys(DB.users).find((k) => DB.users[k].email === a.p_email); if (!id) raise('user_not_found');
    if (DB.experts[id] && DB.experts[id].status !== 'revoked') raise('already_expert');
    if (!a.p_evidence || a.p_evidence.length < 10 || !a.p_display_name || !a.p_register_number) raise('invalid_input');
    if (a.p_profession !== 'vet' && !DB.bodies.some((b) => b.id === a.p_body)) raise('body_not_accepted');
    DB.experts[id] = { profession: a.p_profession, name: a.p_display_name, number: a.p_register_number, evidence: a.p_evidence, verified: a.p_verified_on || TODAY, recheck: a.p_recheck_by || '2099-01-01', status: 'active', conflicts_none: null, conflicts: null, listing: null, body: (DB.bodies.find((b) => b.id === a.p_body) || {}).name };
    log(uid, 'qa_expert_granted', 'qa_expert', id, a.p_reason); return null;
  },
  admin_qa_expert_status: (uid, a) => { admin(uid, 'admin', a.p_reason); if (a.p_status === 'revoked' && a.p_confirm !== 'REVOKE') raise('confirm_required'); const e = DB.experts[a.p_user]; if (!e || e.status === 'revoked') raise('expert_not_found'); e.status = a.p_status; log(uid, 'qa_expert_' + a.p_status, 'qa_expert', a.p_user, a.p_reason); return null; },
  admin_qa_audit: (uid) => { admin(uid, 'admin'); return DB.audit; },
  admin_report_queue: (uid, a) => {
    admin(uid, 'moderator');
    return DB.reports.filter((r) => a.p_status === 'all' || (a.p_status === 'open') === (r.status === 'open')).map((r) => {
      const q = DB.questions.find((x) => x.id === r.q), ans = DB.answers.find((x) => x.id === r.a);
      return { id: r.id, kind: 'qa', reason: r.reason, note: r.note, status: r.status, resolution: r.resolution || null, created_at: r.created_at, meetup: null, notes: [], note_filter: {},
        reporter: { first_name: 'Bob', reports_sent_30_days: 1 }, reported: { id: r.reported, first_name: 'Vera', deleted: false, sanctions: [], reports_about: 1, open_reports_about: 1, recent_meetups: [] },
        qa: { question: q ? { id: q.id, title: q.title, body: q.body, status: q.status, hidden: q.hidden, health: q.health } : null, answer: ans ? { id: ans.id, body: ans.body, hidden: !!ans.hidden, expert: expertPublic(ans.expert) } : null } };
    });
  },
  admin_report_action: (uid, a) => {
    admin(uid, 'moderator', a.p_reason);
    const r = DB.reports.find((x) => x.id === a.p_report); if (!r) raise('not_found'); if (r.status !== 'open') raise('already_closed');
    if (a.p_action === 'hide_qa') { const ans = DB.answers.find((x) => x.id === r.a); if (ans) ans.hidden = true; r.status = 'actioned'; r.resolution = 'hidden'; log(uid, 'report_hidden_qa', 'report', r.id, a.p_reason); return null; }
    r.status = 'reviewed'; r.resolution = 'dismissed'; return null;
  }
};
const OPEN = new Set(['qa_board', 'qa_question']);

const STUB = `(function () {
  var uid = window.__uid || "", u = uid ? { id: uid, email: uid + "@example.test" } : null, subs = [];
  var okP = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = {
    enabled: true,
    init: function () { return okP({ user: u }); }, user: function () { return u; },
    onChange: function (f) { subs.push(f); if (u) setTimeout(function () { f(u, "INITIAL_SESSION"); }, 0); return function () {}; },
    signIn: function () { return okP(); }, signOut: function () { u = null; subs.forEach(function (f) { f(null, "SIGNED_OUT"); }); return okP(); },
    accessToken: function () { return u ? okP({ token: "tok-" + u.id }) : Promise.resolve({ ok: false, error: { code: "signed_out" } }); },
    pushProgress: function () { return okP(); }, pullProgress: function () { return okP({ progress: null }); }, mergeOnFirstSignIn: function () { return okP({ source: "device" }); },
    listHousehold: function () { return okP({ household: null }); }, getProfile: function () { return okP({ profile: null }); }, saveProfile: function () { return okP(); },
    listMeetups: function () { return okP({ meetups: [] }); }, listEntitlements: function () { return okP({ passes: [] }); }, householdPass: function () { return okP({ covered: false }); }
  };
})();`;
const DONE = { v: 1, ver: 2, view: 'road', onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, nation: 'eng', road: { seeded: true } };

(async () => {
  /* Both are plain modules with no imports: loaded from their text, so Node does not guess their type. */
  const esm = (f) => import('data:text/javascript;charset=utf-8,' + encodeURIComponent(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  RULES = await esm('js/app/features/qa/rules.js');
  SCREEN = await esm('js/app/features/qa/screen.js');
  await new Promise((r) => server.listen(0, r));
  URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const outside = [];
  const mk = async ({ uid = '', config = ON, width = 390, height = 844, locale = 'en-GB', dark = false } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale, serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light' });
    await ctx.addInitScript((x) => { window.__uid = x; }, uid);
    await ctx.addInitScript((s) => { try { if (!localStorage.getItem('trialrun.v1')) localStorage.setItem('trialrun.v1', JSON.stringify(s)); } catch (e) { /* about:blank */ } }, DONE);
    await ctx.route(/^https?:\/\/(?!localhost)(?!proj\.supabase\.co\/rest)/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Stand-in</title><p>Stand-in page</p>' }); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    await ctx.route(SUPA + '/rest/v1/**', (r) => {
      const req = r.request(), url = req.url(), auth = (req.headers()['authorization'] || '').replace(/^Bearer /, '');
      if (req.headers()['apikey'] !== 'anon') return r.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"No API key"}' });
      const name = (url.split('/rpc/')[1] || url.split('/rest/v1/')[1]).split('?')[0], who = auth.startsWith('tok-') ? auth.slice(4) : '';
      const args = JSON.parse(req.postData() || '{}');
      DB.calls.push({ name, who, auth, args });
      if (!RPC[name]) return r.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"PGRST202"}' });
      if (!who && !(OPEN.has(name) && auth === 'anon')) return r.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"42501","message":"permission denied"}' });
      try { r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(RPC[name](who, args)) }); }
      catch (e) { if (e instanceof Fail) r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: e.message }) }); else throw e; }
    });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || /Missing wording/.test(m.text())) && !/fonts|ERR_|net::|Failed to load resource|Service Worker/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    return p;
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name), fullPage: true });
  const text = (p, sel) => p.locator(sel).first().innerText();
  const until = (p, fn, arg) => waitUntil(p, fn, arg, { must: true });   /* tests/lib/until.js: a predicate that throws is "not yet" */
  const view = (p) => p.evaluate(() => TR.S.view);
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const calls = (name) => DB.calls.filter((c) => c.name === name);
  const open = async (p, hash) => { await p.goto(URL + (hash ? '#' + hash : '')); await until(p, () => window.TR && TR.ready === true); };
  const qaFetched = () => served.some((u) => /features\/qa\//.test(u));
  const dialog = async (p, sel, { reason = 'Q&A moderation test', confirm, fields = {} } = {}) => {
    await p.click(sel); await p.waitForSelector('#dlg[open]');
    for (const [id, v] of Object.entries(fields)) { const el = p.locator('#dlg-' + id); if ((await el.evaluate((x) => x.tagName)) === 'SELECT') await el.selectOption(v); else await el.fill(v); }
    await p.fill('#dlg-reason', reason);
    if (confirm !== undefined) await p.fill('#dlg-confirm', confirm);
    await p.click('#dlg-ok'); await p.waitForFunction(() => !document.querySelector('#dlg') || !document.querySelector('#dlg').open);
  };

  /* ---------- 0. Static: the flag, the shared screen, the text rules ---------- */
  const FLAGS = fs.readFileSync(path.join(ROOT, 'js/app/core/flags.js'), 'utf8'), REMOTE = fs.readFileSync(path.join(ROOT, 'js/app/core/remote-flags.js'), 'utf8'), MAIN = fs.readFileSync(path.join(ROOT, 'js/app/main.js'), 'utf8');
  check(/\n\s*expertQA: false,/.test(FLAGS) && /\n\s*expertQA: false,?\n/.test(CONFIG), 'the expertQA flag defaults to false in flags.js and config.js');
  check(/expertQA:\s*\{ off: true,\s*on: false \}/.test(REMOTE), 'remote flags may only switch expertQA off');
  const iQa = MAIN.indexOf('import("./features/qa/index.js")'), iHints = MAIN.indexOf('import "./core/remote-flags.js";');
  check(iQa > 0 && iQa < iHints && /later\(on\("expertQA"\), "qaScreen"/.test(MAIN) && /later\(on\("expertQA"\), "qaRules"/.test(MAIN), 'the Q&A modules are later(...) lines before the fetch hints');
  const SAFETY = fs.readFileSync(path.join(REPO, 'worker/ask/src/safety.ts'), 'utf8');
  check(/import \{ EMERGENCY, VET \} from "\.\.\/\.\.\/\.\.\/www\/js\/app\/features\/qa\/screen\.js"/.test(SAFETY) && !/const EMERGENCY\s*=|const VET\s*=/.test(SAFETY), 'the AI helper (worker/ask) uses the same emergency and vet rules as the board, from one file');
  const SQL = fs.readFileSync(path.join(REPO, 'supabase/migrations/0036_expert_qa.sql'), 'utf8');
  const sqlList = (which) => { const m = new RegExp(`-- health-screen:${which}:begin([\\s\\S]*?)-- health-screen:${which}:end`).exec(SQL); return m ? [...m[1].matchAll(/\$re\$([\s\S]*?)\$re\$/g)].map((x) => x[1]) : []; };
  const jsE = SCREEN.EMERGENCY.map(SCREEN.toPostgres), jsV = SCREEN.VET.map(SCREEN.toPostgres);
  check(jsE.length >= 10 && JSON.stringify(sqlList('emergency')) === JSON.stringify(jsE), `the database's emergency patterns are the app's ${jsE.length}, in order`, sqlList('emergency').filter((x, i) => x !== jsE[i]));
  check(jsV.length >= 5 && JSON.stringify(sqlList('vet')) === JSON.stringify(jsV), `the database's vet patterns are the app's ${jsV.length}, in order`);
  check(SCREEN.healthScreen('My puppy ate chocolate an hour ago') === 'emergency' && SCREEN.healthScreen('He has been vomiting since yesterday') === 'vet' && SCREEN.healthScreen('Can puppies eat chocolate at all?') === 'ok'
    && SCREEN.healthScreen('How do I stop him biting my hands?') === 'ok', 'the screen: an emergency, a vet question, a hypothetical, a training question');
  /* The same samples supabase/tests/expert_qa_check.sql runs through qa_contact_details, qa_personal_data, qa_self_promotion. */
  const SAMPLES = [['Please ring me on 07700 900123 to talk it through.', 'contact_details'], ['Email me at ada@example.org with any tips please.', 'contact_details'],
    ['I read about it on puppytips.co.uk but it did not help.', 'contact_details'], ['We live at 12 Sample Road and the neighbours complain.', 'contact_details'],
    ['Can a trainer DM me about this? He cries all night.', 'personal_data'], ['Follow me on insta @adapuppy for videos of the crying.', 'personal_data'],
    ['My name is Ada Quistworth and he cries every night.', 'personal_data'], ['He cries all night in the crate in my house. How do we help him settle in our home?', ''],
    ['Visit www.example.test', 'contact_details'], ['Flat 3 above the shop', 'contact_details'], ['postcode ZZ1 1AA', 'contact_details'], ['He is 9 weeks old and weighs 4 kg', ''],
    ['Message me privately and I will explain the steps.', 'personal_data'], ['Book a session with me and we will sort the crate out.', 'self_promotion'],
    ['Make the crate cosy, keep it next to your bed for the first nights.', '']];
  const wrong = SAMPLES.filter(([s, want]) => RULES.textProblem(s, true) !== want);
  check(!wrong.length, `the app's text rules give the database's answers on its ${SAMPLES.length} test samples`, wrong);
  const STR = {}; for (const l of ['en', 'de', 'cy']) STR[l] = JSON.parse(fs.readFileSync(path.join(ROOT, `content/${l}/strings-qa.json`), 'utf8'));
  const keys = Object.keys(STR.en);
  check(['de', 'cy'].every((l) => keys.every((k) => typeof STR[l][k] === 'string' && STR[l][k].trim())), `German and Welsh drafts have all ${keys.length} wording keys`);
  check(!/\b0\d{3}|\b999\b|\b111\b|£|https?:/.test(Object.values(STR.en).join(' ')), 'the wording names no phone number, price or web address (people are told to phone their own vet)');
  const CAT = fs.readFileSync(path.join(ROOT, 'js/app/features/analytics/catalogue.js'), 'utf8');
  check(/qa_question_sent: \{ topic: D, health: B \}/.test(CAT) && /qa_screen_shown: \{ level: D \}/.test(CAT), 'the two analytics events carry only a topic id, a yes/no and a level');

  /* ---------- 1. Flag off: nothing loads, Learn unchanged, #qa= ignored, no Q&A tab ---------- */
  const qid0 = uuid();
  let p = await mk({ uid: 'u-bob', config: OFF });
  await open(p, 'qa=' + qid0);
  await p.waitForTimeout(400);
  check(!qaFetched(), 'flag off: no Q&A module is fetched');
  check(!['qa', 'qaq'].includes(await view(p)), 'flag off: a #qa= link is ignored');
  await p.click('#tabs button[data-go="learn"]');
  await p.waitForSelector('[data-act="pracgo"]');
  check(await p.locator('#qa-learn').count() === 0 && !/Ask an expert/.test(await text(p, '#view')), 'flag off: Learn has no Ask an expert card');
  check(DB.calls.every((c) => !/^qa_|admin_qa/.test(c.name)), 'flag off: no Q&A calls', DB.calls.map((c) => c.name));
  await p.context().close();
  p = await mk({ uid: 'u-admin', config: OFF, width: 1280 });
  await p.goto(URL + 'admin/#qa');
  await p.waitForFunction(() => window.TRAdmin && TRAdmin.ST.phase === 'main', null, { timeout: 8000 });
  await p.waitForTimeout(300);
  check(await p.locator('[data-tab="qa"]').count() === 0, 'flag off: no Q&A tab, even for an admin');
  await p.context().close();

  /* Two published questions, one answered by the vet and the trainer. */
  const q1 = { id: uuid(), user: 'u-tom', title: 'Crate training at night', body: 'He cries all night in the crate. How do we help him settle in the first week?', topic: 'sleep', age_band: 'under_12w', health: 'none', status: 'published', hidden: false, created_at: now(), published_at: new Date(Date.now() - 3600e3).toISOString() };
  const q2 = { id: uuid(), user: 'u-bob', title: 'Lead pulling on walks', body: 'He pulls so hard on the lead that walks are no fun. What can we try?', topic: 'training', age_band: '3_6m', health: 'none', status: 'published', hidden: false, created_at: now(), published_at: now() };
  DB.questions.push(q1, q2);
  DB.experts['u-vet'].conflicts_none = false; DB.experts['u-vet'].conflicts = 'Paid talks for a pet food company';
  const aVet = { id: uuid(), q: q1.id, expert: 'u-vet', body: 'Keep the crate next to your bed for the first nights.\n\nTake him out to toilet just before bed.', created_at: now() };
  const aTom = { id: uuid(), q: q1.id, expert: 'u-tom', body: 'Practise short, calm crate sessions in the day with a chew.', created_at: now() };
  DB.answers.push(aVet, aTom);
  DB.experts['u-vet'].conflicts_none = null; DB.experts['u-vet'].conflicts = null;

  /* ---------- 2. Reading, signed out ---------- */
  p = await mk({ uid: '' });
  await open(p);
  await p.click('#tabs button[data-go="learn"]');
  await p.waitForSelector('#qa-learn');
  check(/Ask an expert/.test(await text(p, '#qa-learn')), 'flag on: Learn has the Ask an expert card');
  await p.click('#qa-learn [data-act="qago"]');
  await p.waitForSelector('.qa-item');
  check(await view(p) === 'qa' && await p.locator('#view h1').count() === 1 && /Ask an expert/.test(await text(p, '#view h1')), 'the board: one heading');
  const bc = calls('qa_board').at(-1);
  check(bc.auth === 'anon' && !bc.who, 'signed out, the board is read with the public key only');
  check(await p.locator('.qa-item').count() === 2 && /phone your vet now/.test(await text(p, '#qa-safety')) && /no private messages/.test(await text(p, '#qa-safety')), 'two questions, with the emergency line and "no private messages"');
  check(await p.locator('[data-act="qago"][data-to="qamine"]').count() === 0, 'signed out: no My questions');
  await p.selectOption('#qa-topic', 'training');
  await p.click('[data-act="qafilter"]');
  await until(p, () => document.querySelectorAll('.qa-item').length === 1);
  check(calls('qa_board').at(-1).args.p_topic === 'training' && /Lead pulling/.test(await text(p, '.qa-item')), 'browse by topic');
  await p.selectOption('#qa-topic', '');
  await p.fill('#qa-search', 'crate');
  await p.click('[data-act="qafilter"]');
  await until(p, () => document.querySelectorAll('.qa-item').length === 1 && /Crate/.test(document.querySelector('.qa-item').innerText));
  check(calls('qa_board').at(-1).args.p_search === 'crate', 'search');
  check(/Answers: 2 \(Vet, Dog trainer\)/.test(await text(p, '.qa-item')), 'the list says who answered, by profession', await text(p, '.qa-item'));
  await shot(p, 'board.png');
  await p.click('.qa-item [data-act="qaopen"]');
  await p.waitForSelector('.qa-answer');
  check(await view(p) === 'qaq' && /#qa=/.test(p.url()) && /Crate training at night/.test(await text(p, '#view h1')), 'a question opens with its own link (#qa=ID)');
  const answers = await p.locator('.qa-answer').allInnerTexts();
  check(answers.length === 2 && answers.every((t) => /not a substitute for your vet/.test(t)), 'every answer says it is not a substitute for your vet');
  const vetCard = answers.find((t) => /Vera/.test(t)) || '';
  check(/Dr Vera Example, Vet/.test(vetCard) && /Verified on \d{1,2} \w+ \d{4}/.test(vetCard), 'the badge: name, profession, "Verified on <date>"', vetCard);
  check(/Tom Example/.test(answers.join(' ')) && /member of Example Trainers Guild/.test(answers.join(' ')) && /Declared interests: Paid talks/.test(answers.join(' ')), 'a trainer\'s badge names the accepted body and the declared interests');
  const link = p.locator('.qa-answer a[href^="https://vets.example.test"]');
  check(await link.count() === 1 && /noopener/.test(await link.getAttribute('rel')) && /nofollow/.test(await link.getAttribute('rel')), 'the expert\'s one link is their directory listing (noopener, nofollow)');
  check(!/tom@|u-tom|u-bob|Ann|ann@/.test(await text(p, '#view')), 'nobody\'s account, email or the asker is shown');
  check(await p.locator('[data-act="qavote"]').count() === 0 && /Sign in to mark answers/.test(await text(p, '#view')), 'signed out: no vote button');
  const rep = await p.locator('a[href^="support.html?category=content"]').first().getAttribute('href');
  check(await p.locator('a[href^="support.html?category=content"]').count() === 3 && /about=/.test(rep), 'signed out: Report on the question and on every answer opens the support form', rep);
  check(!(await overflow(p)), 'question: no sideways scrolling');
  await shot(p, 'question.png');
  await p.context().close();

  /* ---------- 3. Asking ---------- */
  p = await mk({ uid: 'u-ann' });
  await open(p, 'qaask');
  await p.waitForSelector('#qa-gate');
  check(DB.users['u-ann'].adult === false && await p.locator('#qa-title').count() === 0, 'not confirmed 18+: the 18+ step comes first');
  await p.click('[data-act="qaadult"]');
  await p.waitForSelector('#qa-msg');
  check(!calls('qa_confirm_adult').length, 'without the tick nothing is sent');
  await p.check('#qa-adult');
  await p.click('[data-act="qaadult"]');
  await p.waitForSelector('#qa-title');
  check(DB.users['u-ann'].adult === true, '"I am 18 or over" is recorded');
  await shot(p, 'ask.png');
  await p.fill('#qa-title', 'Crate training at night');
  await p.fill('#qa-body', 'Please ring me on 07700 900123, he cries all night.');
  await p.selectOption('#qa-ask-topic', 'sleep');
  await p.selectOption('#qa-age', 'under_12w');
  await p.click('[data-act="qasend"]');
  await p.waitForSelector('#qa-msg');
  check(/phone numbers/.test(await text(p, '#qa-msg')) && !calls('qa_ask').length, 'a phone number is stopped in the app, nothing sent');
  check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'qa-msg', 'the message gets the focus');
  await p.fill('#qa-body', 'Can a trainer DM me about this? He cries all night.');
  await p.click('[data-act="qasend"]');
  await until(p, () => /private messages/.test((document.querySelector('#qa-msg') || {}).innerText || ''));
  check(!calls('qa_ask').length, '"DM me" is stopped in the app');
  await p.fill('#qa-title', 'Help, my puppy swallowed some grapes');
  await p.fill('#qa-body', 'Our 10 week old just ate grapes from the table. Is that bad?');
  await p.selectOption('#qa-ask-topic', 'feeding');
  await p.click('[data-act="qasend"]');
  await p.waitForSelector('#qa-emergency');
  check(/Phone your vet now/.test(await text(p, '#qa-emergency')) && /not been sent/.test(await text(p, '#qa-emergency')) && !calls('qa_ask').length, 'an emergency: "Phone your vet now", and nothing is sent');
  check(await p.locator('#qa-ask').count() === 0 && await p.evaluate(() => document.activeElement && document.activeElement.id) === 'qa-emergency', 'no way to post it from there; the guidance gets the focus');
  check(!/\b0\d{3}|\b999\b|\b111\b/.test(await text(p, '#qa-emergency')), 'no phone number is made up: their own vet, or the out-of-hours service their practice names');
  await shot(p, 'emergency.png');
  await p.click('[data-act="qaeditask"]');
  await p.waitForSelector('#qa-body');
  await p.fill('#qa-title', 'Puppy limping after a walk');
  await p.fill('#qa-body', 'She is limping on her front leg after a long walk today.');
  await p.selectOption('#qa-ask-topic', 'health_care');
  await p.click('[data-act="qasend"]');
  await p.waitForSelector('#qa-health');
  check(/not a diagnosis/.test(await text(p, '#qa-health')) && !(await p.isChecked('#qa-ack')) && !calls('qa_ask').length, 'a health question: the "not a diagnosis" notice, unticked, nothing sent yet');
  await p.click('[data-act="qasend"]');
  await p.waitForSelector('#qa-msg');
  check(/tick the box/i.test(await text(p, '#qa-msg')) && !calls('qa_ask').length, 'without the tick it is not sent');
  await p.check('#qa-ack');
  await p.click('[data-act="qasend"]');
  await p.waitForSelector('#qa-ok');
  const ak = calls('qa_ask').at(-1).args;
  check(ak.p_health_ack === true && ak.p_topic === 'health_care' && ak.p_age_band === 'under_12w' && await view(p) === 'qamine', 'sent with the tick; My questions opens', ak);
  check(/Waiting for a moderator/.test(await text(p, '#view')) && /Nobody else can see it yet/.test(await text(p, '#view')), 'My questions: waiting for a moderator, nobody else can see it');
  const myQ = DB.questions.at(-1);
  await shot(p, 'mine.png');
  await p.click('[data-act="qadeleteask"]');
  await p.waitForSelector('#qa-confirm');
  check(await p.evaluate(() => document.activeElement && document.activeElement.dataset.act) === 'qadelete' && DB.questions.includes(myQ), 'deleting needs a second, confirming tap');
  await p.click('[data-act="qadeletecancel"]');
  check(await p.locator('#qa-confirm').count() === 0 && DB.questions.includes(myQ), 'Cancel keeps it');
  await p.context().close();

  /* ---------- 4. Helpful votes and reports ---------- */
  p = await mk({ uid: 'u-bob' });
  await open(p, 'qa=' + q1.id);
  await p.waitForSelector('[data-act="qavote"]');
  const vb = p.locator(`[data-act="qavote"][data-id="${aTom.id}"]`);
  check(await vb.getAttribute('aria-pressed') === 'false' && /Helpful \(0\)/.test(await vb.innerText()), 'Helpful is a toggle button, not pressed');
  check(await p.locator('[data-act*="down"], [aria-label*="ownvote"]').count() === 0, 'there is no downvote');
  await vb.click();
  await until(p, (id) => document.querySelector(`[data-act="qavote"][data-id="${id}"]`).getAttribute('aria-pressed') === 'true', aTom.id);
  check(/Helpful \(1\)/.test(await p.locator(`[data-act="qavote"][data-id="${aTom.id}"]`).innerText()) && calls('qa_vote').at(-1).args.p_helpful === true, 'pressed: counted, and the button says so');
  check(await p.evaluate((id) => document.activeElement && document.activeElement.dataset.id === id, aTom.id), 'focus stays on the button');
  await p.locator(`[data-act="qavote"][data-id="${aTom.id}"]`).click();
  await until(p, (id) => document.querySelector(`[data-act="qavote"][data-id="${id}"]`).getAttribute('aria-pressed') === 'false', aTom.id);
  check(calls('qa_vote').at(-1).args.p_helpful === false && !DB.votes.length, 'pressed again: the vote is taken back');
  await p.locator(`[data-act="qareport"][data-answer="${aTom.id}"]`).click();
  await p.waitForSelector('#qa-report');
  check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'qa-report-reason' && await p.locator(`[data-act="qareport"][data-answer="${aTom.id}"]`).getAttribute('aria-expanded') === 'true', 'Report opens a small form and moves focus to it');
  await p.selectOption('#qa-report-reason', 'harmful_advice');
  await p.fill('#qa-report-note', 'This could make the crying worse');
  await p.click('[data-act="qareportsend"]');
  await p.waitForSelector('#qa-ok');
  const rp = calls('qa_report').at(-1).args;
  check(rp.p_question === q1.id && rp.p_answer === aTom.id && rp.p_reason === 'harmful_advice' && DB.reports.length === 1 && /moderator will look/.test(await text(p, '#qa-ok')), 'the report is sent about that answer', rp);
  check(await p.locator('[data-act="qareport"][data-answer=""]').count() === 1, 'the question has its own Report button');
  await p.context().close();

  /* ---------- 5. The expert area: declaration first, then answering ---------- */
  p = await mk({ uid: 'u-vet' });
  await open(p, 'qa=' + q2.id);
  await p.waitForSelector('#qa-answer-blocked');
  check(/declare your interests/.test(await text(p, '#qa-answer-blocked')), 'before declaring interests, no answer form');
  await p.click('#qa-answer-blocked [data-act="qago"]');
  await p.waitForSelector('#qa-declare');
  check(/Dr Vera Example/.test(await text(p, '#qa-expert-badge')) && /We check your registration/.test(await text(p, '#qa-expert-badge')), 'the expert area shows the badge and the re-check date');
  await p.check('input[name="qa-coi"][value="some"]');
  await p.fill('#qa-coi-text', 'Visit my website for discounts');
  await p.click('[data-act="qadeclare"]');
  await p.waitForSelector('#qa-msg');
  check(!calls('qa_expert_declare').length, 'a declaration that advertises is stopped in the app');
  await p.check('input[name="qa-coi"][value="none"]');
  await p.click('[data-act="qadeclare"]');
  await p.waitForSelector('#qa-ok');
  check(calls('qa_expert_declare').at(-1).args.p_none === true && DB.experts['u-vet'].conflicts_none === true, 'declared: nothing to declare');
  await shot(p, 'expert.png');
  await open(p, 'qa=' + q2.id);
  await p.waitForSelector('#qa-answer-form');
  await p.fill('#qa-answer-body', 'Book a session with me and we will sort the lead pulling out.');
  await p.click('[data-act="qaanswer"]');
  await p.waitForSelector('#qa-msg');
  check(/advertises/.test(await text(p, '#qa-msg')) && !calls('qa_answer_post').length && /Book a session/.test(await p.inputValue('#qa-answer-body')), 'self-promotion is stopped in the app; the text is kept');
  await p.fill('#qa-answer-body', 'See https://vets.example.test/leads for the full guide.');
  await p.click('[data-act="qaanswer"]');
  await until(p, () => /links/.test((document.querySelector('#qa-msg') || {}).innerText || ''));
  check(!calls('qa_answer_post').length, 'links in answers are stopped in the app');
  await p.fill('#qa-answer-body', 'Stop walking when he pulls, and reward him when the lead is loose.');
  await p.click('[data-act="qaanswer"]');
  await p.waitForSelector('#qa-ok');
  check(DB.answers.some((a) => a.q === q2.id && a.expert === 'u-vet') && /published/.test(await text(p, '#qa-ok')) && await p.locator('#qa-answer-form').count() === 0, 'the answer is published at once, and the form goes');
  check(await p.locator('.qa-answer [data-act="qavote"]').count() === 0 && /Found helpful: 0/.test(await text(p, '.qa-answer')), 'an expert cannot vote for their own answer');
  await p.context().close();

  /* ---------- 6. The admin console: the Q&A tab ---------- */
  p = await mk({ uid: 'u-mod', width: 1280, height: 900 });
  await p.goto(URL + 'admin/#qa');
  await p.waitForSelector('#qa-list');
  check(await p.locator('[data-tab="qa"]').count() === 1, 'flag on: moderators get the Q&A tab');
  check(/Puppy limping/.test(await text(p, '#qa-list')) && /Screen: health question/.test(await text(p, '#qa-list')) && /ticked "not a diagnosis"/.test(await text(p, '#qa-list')), 'the queue shows the waiting question with the screen result');
  check(await p.locator('#qa-view option[value="experts"]').count() === 0, 'moderators do not get Experts or the Q&A audit log');
  await shot(p, 'admin-queue.png');
  await dialog(p, `[data-act="qa-reject"][data-id="${myQ.id}"]`, { reason: 'Lameness: needs examining', fields: { category: 'urgent' } });
  await until(p, () => /Rejected/.test((document.querySelector('#amsg') || {}).innerText || ''));
  const dj = calls('admin_qa_decision').at(-1).args;
  check(dj.p_decision === 'reject' && dj.p_category === 'urgent' && dj.p_reason === 'Lameness: needs examining' && myQ.reject_category === 'urgent', 'reject: a category the asker sees, a reason only staff see', dj);
  const q3 = { id: uuid(), user: 'u-ann', title: 'Chewing the table legs', body: 'How do we stop our puppy chewing the table legs every evening?', topic: 'chewing_biting', age_band: '3_6m', health: 'none', status: 'pending', hidden: false, created_at: now() };
  DB.questions.push(q3);
  await p.click('[data-act="qa-reload"]');
  await p.waitForSelector(`[data-act="qa-approve"][data-id="${q3.id}"]`);
  await dialog(p, `[data-act="qa-approve"][data-id="${q3.id}"]`, { reason: 'Ordinary training question' });
  await until(p, () => /Approved/.test((document.querySelector('#amsg') || {}).innerText || ''));
  check(q3.status === 'published' && DB.audit.some((x) => x.action === 'qa_question_approved' && x.target_id === q3.id), 'approve: on the board, in the audit log');
  await p.selectOption('#qa-view', 'reported');
  await p.waitForSelector(`[data-act="qa-answer-hide"][data-id="${aTom.id}"]`);
  check(/1 open report\(s\): Advice could harm a puppy/.test(await text(p, '#qa-list')), 'reported: the answer with its open report');
  await p.selectOption('#qa-view', 'published');
  await p.waitForSelector('#qa-list');
  await p.context().close();

  /* Reports: the Q&A report, hidden from there. */
  p = await mk({ uid: 'u-mod', width: 1280, height: 900 });
  await p.goto(URL + 'admin/#reports');
  await p.waitForSelector('#report-list');
  check(/Q&A/.test(await text(p, '#report-list')) && /On the Q&A board/i.test(await text(p, '#report-list')) && /Practise short, calm crate sessions/.test(await text(p, '#report-list')) && /The expert/i.test(await text(p, '#report-list')), 'Reports shows a Q&A report with the answer beside it', await text(p, '#report-list'));
  await shot(p, 'admin-report.png');
  await dialog(p, '[data-act="r-hide-qa"]', { reason: 'Contradicts the course' });
  await until(p, () => /Hidden on the board/.test((document.querySelector('#amsg') || {}).innerText || ''));
  check(calls('admin_report_action').at(-1).args.p_action === 'hide_qa' && aTom.hidden === true && DB.reports[0].resolution === 'hidden', '"Hide on the board" hides the answer and closes the report');
  await p.context().close();

  /* Admins: experts and the audit log. */
  p = await mk({ uid: 'u-admin', width: 1280, height: 900 });
  await p.goto(URL + 'admin/#qa');
  await p.waitForSelector('#qa-view');
  await p.selectOption('#qa-view', 'experts');
  await p.waitForSelector('#qa-experts');
  check(/RCVS register checked by hand/.test(await text(p, '#qa-experts')) && /1234567/.test(await text(p, '#qa-experts')), 'admins see each expert\'s evidence and register number');
  await dialog(p, '[data-act="qa-grant"]', { reason: 'New behaviourist expert', fields: { email: 'bob@example.test', profession: 'behaviourist', name: 'Bob Example', number: 'B-1', body: DB.bodies[0].id, evidence: 'Membership confirmed on the guild register' } });
  await until(p, () => /Expert added/.test((document.querySelector('#amsg') || {}).innerText || ''));
  const gr = calls('admin_qa_expert_grant').at(-1).args;
  check(gr.p_email === 'bob@example.test' && gr.p_profession === 'behaviourist' && gr.p_body === DB.bodies[0].id && /guild register/.test(gr.p_evidence) && gr.p_verified_on === TODAY && gr.p_recheck_by === null, 'granting records the evidence, the body and "verified on" (re-check by: the default)', gr);
  await shot(p, 'admin-experts.png');
  await p.click('[data-act="qa-expert-status"][data-status="revoked"]');
  await p.waitForSelector('#dlg[open]');
  await p.fill('#dlg-reason', 'Membership lapsed');
  await p.fill('#dlg-confirm', 'revoke');
  check(await p.locator('#dlg-ok').isDisabled(), 'revoking an expert needs REVOKE typed');
  await p.click('#dlg-cancel');
  await p.selectOption('#qa-view', 'audit');
  await p.waitForSelector('#qa-audit');
  check(/qa_expert_granted/.test(await text(p, '#qa-audit')) && /qa_question_approved/.test(await text(p, '#qa-audit')), 'the Q&A audit log lists the decisions');
  await p.context().close();

  /* ---------- 7. German, Welsh, 320 px, dark ---------- */
  p = await mk({ uid: 'u-bob', config: cfg({ expertQA: true, locales: ['en', 'de', 'cy'] }), locale: 'de-DE', width: 320, height: 700 });
  await open(p, 'qa=' + q1.id);
  await p.waitForSelector('.qa-answer');
  check(/kein Ersatz/.test(await text(p, '.qa-answer')) && /Hilfreich/.test(await text(p, '.qa-answer')), 'German wording', await text(p, '.qa-answer'));
  check(!(await overflow(p)), 'German at 320 px: no sideways scrolling');
  await shot(p, 'question-de-320.png');
  await p.context().close();
  p = await mk({ uid: 'u-bob', config: cfg({ expertQA: true, locales: ['en', 'de', 'cy'] }), locale: 'cy-GB', width: 320, height: 700, dark: true });
  await open(p, 'qaask');
  await p.waitForSelector('#qa-title');
  check(/Gofyn cwestiwn/.test(await text(p, '#view h1')), 'Welsh wording');
  check(!(await overflow(p)), 'Welsh at 320 px, dark: no sideways scrolling');
  await shot(p, 'ask-cy-320-dark.png');
  await p.context().close();

  check(!outside.length, 'nothing leaves the test server and the stand-ins', outside.slice(0, 5));
  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('All expert-qa checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
