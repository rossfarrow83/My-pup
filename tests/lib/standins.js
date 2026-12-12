/* Stand-ins for every outside service at once, for suites that run the app with many features switched on together
   (tests/all-flags.js). Nothing here reaches a real service: every address is on example.test or the Supabase
   stand-in host, and each request is answered in the browser context by installStandIns()'s routes.
   - everyFlagOn(): the feature flags of www/js/app/core/flags.js (read from its DEFAULTS, so a new flag is picked up
     without changing this file), each boolean set to true, locales set to every language in www/content.
   - SERVICES: the config.js settings the features need to run (accounts, payments, emails, insurer, AI helper,
     reports, push, podcasts feed), all pointing at stand-ins.
   - cloudStub(): window.TRCloud for the browser. The real js/cloud.js is run switched off (no accounts), so its
     constants and pure helpers (VENUE_TYPES, looksLikeAddress, partnerLink...) are the real ones; every call that
     would reach Supabase goes to window.__cloud(name, args) instead, answered by CLOUD below.
   - CLOUD, RPC and HTTP: small answers, the shapes the app expects (taken from each feature's own suite), for a
     signed-in person with nothing saved yet, who is also an admin and the owner of a partner organisation (and, for
     the council portal, of a council and an examiner organisation). A call not
     listed gets a "could not reach the server" error (TRCloud) or a 404 (anything else), and is recorded in
     log.unanswered, so a suite can fail on it. The real rules are tested in each feature's own suite and in
     supabase/tests/.
   - installStandIns(ctx): routes a browser context through all of the above. */
const fs = require('fs'), path = require('path');
const WWW = path.join(__dirname, '..', '..', 'www');

/* The DEFAULTS object of core/flags.js, evaluated as the object literal it is (comments and all). */
function flagDefaults() {
  const src = fs.readFileSync(path.join(WWW, 'js', 'app', 'core', 'flags.js'), 'utf8');
  const m = /const DEFAULTS = (\{[\s\S]*?\n\});/.exec(src);
  if (!m) throw new Error('flags.js: DEFAULTS not found');
  return Function('"use strict"; return (' + m[1] + ');')();
}
const LOCALES = fs.readdirSync(path.join(WWW, 'content')).filter((d) => fs.statSync(path.join(WWW, 'content', d)).isDirectory()).sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : a.localeCompare(b)));
function everyFlagOn() {
  const out = {};
  for (const [k, v] of Object.entries(flagDefaults())) {
    if (typeof v === 'boolean') out[k] = true;
    else if (k === 'locales') out[k] = LOCALES.slice();
    else out[k] = v;   /* other lists (seasonEvents) already hold every choice */
  }
  return out;
}

const SUPA = 'https://proj.supabase.co';
const SERVICES = {
  supabaseUrl: SUPA, supabaseAnonKey: 'anon',
  paymentsUrl: 'https://pay.example.test', emailUrl: 'https://mail.example.test', insurerUrl: 'https://insurer.example.test',
  askUrl: 'https://ask.example.test', cspReportUrl: 'https://reports.example.test/csp', reviewUrl: 'https://mail.example.test/review/sign-in',
  pushUrl: 'https://push.example.test', directoryApplyUrl: 'https://mail.example.test/forms/directory',
  /* a P-256 public key's shape (65 bytes, base64url): the push stand-in never checks it */
  vapidPublicKey: 'B' + 'A'.repeat(86),
  podcastFeed: true, remoteFlagsUrl: ''
};
/* config.js with the given settings and flags over the shipped ones. */
function configJs(config = {}, flags = {}) {
  const base = fs.readFileSync(path.join(WWW, 'config.js'), 'utf8');
  return base + `\nObject.assign(window.TR_CONFIG, ${JSON.stringify(config)}); window.TR_CONFIG.flags = Object.assign({}, window.TR_CONFIG.flags, ${JSON.stringify(flags)});`;
}

/* Pure helpers of TRCloud that never reach the network: kept as the real ones. */
const PURE = ['user', 'onChange', 'looksLikeAddress', 'hasContactDetails', 'areaKey', 'partnerLink', 'colleagueLink', 'contrastWithWhite', 'partnerColourOk'];
function cloudStub() {
  const real = fs.readFileSync(path.join(WWW, 'js', 'cloud.js'), 'utf8');
  return `(function () {
  var cfg = window.TR_CONFIG;
  window.TR_CONFIG = Object.assign({}, cfg, { supabaseUrl: "", supabaseAnonKey: "" });
  ${real}
  window.TR_CONFIG = cfg;
  var real = window.TRCloud, PURE = ${JSON.stringify(PURE)}, u = null, subs = [];
  var notify = function (ev) { subs.forEach(function (f) { try { f(u, ev); } catch (e) { console.error(e); } }); };
  var call = function (name) { return function () { var a = [].slice.call(arguments).map(function (x) { return typeof x === "function" ? null : x; });
    return window.__cloud(name, JSON.parse(JSON.stringify(a))); }; };
  var C = {};
  Object.keys(real).forEach(function (k) { C[k] = typeof real[k] === "function" && PURE.indexOf(k) < 0 ? call(k) : real[k]; });
  C.enabled = true;
  C.init = function () { return call("init")().then(function (r) { var had = !!u; u = r.user || null; if (u && !had) setTimeout(function () { notify("INITIAL_SESSION"); }, 0); return r; }); };
  C.user = function () { return u; };
  C.onChange = function (f) { subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; };
  C.accessToken = function () { return Promise.resolve(u ? { ok: true, token: "tok-" + u.id } : { ok: false, error: { code: "signed_out", message: "Please sign in first." } }); };
  C.signOut = function () { return call("signOut")().then(function (r) { u = null; notify("SIGNED_OUT"); return r; }); };
  window.TRCloud = C;
})();`;
}

/* The person signed in through the stand-in: an admin too, so the admin console shows every tab. */
const USER = { id: 'u-all', email: 'ash@example.test' };
const ORG = { id: '00000000-0000-4000-8000-0000000000a1', name: 'Example Rescue', type: 'rescue', area: 'Leeds', verification: 'verified', plan: 'rescue', my_role: 'owner', logo_url: null, colour: null, welcome: null };
/* With councilPortal on, the same person also runs a council and an examiner organisation (verified and set up by an
   admin), so the portal's council and examiner tabs are reached too (shapes from tests/council.js). */
const COUNCIL = Object.assign({}, ORG, { id: '00000000-0000-4000-8000-0000000000c1', name: 'Example Borough Council', type: 'council', area: 'Example Borough', plan: 'council' });
const EXAMINER = Object.assign({}, ORG, { id: '00000000-0000-4000-8000-0000000000e1', name: 'Example Examiners', type: 'examiner', area: 'Hanover (example)', plan: 'council' });
const ORGS = [ORG, COUNCIL, EXAMINER];
const HANDOFF = { id: '00000000-0000-4000-8000-0000000000f1', org_id: EXAMINER.id, org_name: EXAMINER.name, place: 'de-ni', fields: ['first_name', 'email'], status: 'sent', created_at: '2026-12-01T10:00:00Z', expires_at: '2027-03-01T10:00:00Z' };
const MONTHS = (() => { const out = []; for (let i = 11; i >= 0; i--) out.push(new Date(Date.UTC(2026, 11 - i, 1)).toISOString().slice(0, 7)); return out; })();
const CLOUD = {
  init: () => ({ ok: true, user: USER }),
  getProfile: () => ({ ok: true, profile: null }),
  pullProgress: () => ({ ok: true, progress: null }),
  pushProgress: () => ({ ok: true }),
  mergeOnFirstSignIn: () => ({ ok: true, source: 'local', state: null, backup: false }),
  listHousehold: () => ({ ok: true, household: null, households: [] }),
  listEntitlements: () => ({ ok: true, passes: [] }),
  householdPass: () => ({ ok: true, covered: false }),
  listMeetups: (area) => ({ ok: true, area: area || '', meetups: [] }),
  myMeetups: () => ({ ok: true, meetups: [] }),
  meetupNotices: () => ({ ok: true, notices: [] }),
  meetupRules: () => ({ ok: true, rules: {} }),
  organiserStatus: () => ({ ok: true, status: {} }),
  myPartnerCohorts: () => ({ ok: true, cohorts: [] }),
  partnerOrgs: () => ({ ok: true, orgs: ORGS }),
  listPartnerMembers: () => ({ ok: true, members: [{ user_id: USER.id, display_name: 'Ash', role: 'owner', joined_at: '2026-11-01T10:00:00Z', is_me: true }] }),
  partnerDashboard: () => ({ ok: true, counts: { invites: 0, starts: null, completions: null }, people: [] }),
  partnerActivity: () => ({ ok: true, items: [] }),
  partnerInviteInfo: () => ({ ok: true, valid: false, reason: 'invite_invalid', org: null }),
  pilotMe: () => ({ ok: true, cohort: null }),
  companionPull: () => ({ ok: true, data: { pets: [], entries: [] } }),
  pushPrefs: () => ({ ok: true, prefs: null }),
};
/* PostgREST functions (POST /rest/v1/rpc/<name>) called straight from features, pages and the admin console. */
const RPC = {
  /* the app (shapes from each feature's own suite: video-hub, backers, lifecycle, partners2, expert-qa, referrals) */
  video_published: () => [],
  backer_status: () => ({ founding: false, backers: [] }),
  lifecycle_mine: () => null,
  partners2_my: () => [],
  qa_me: () => ({ adult: false, suspended: false, questions_per_day: 3, pending_max: 3, pending: 0, expert: null }),
  qa_board: () => ({ items: [], more: false }),
  gift_mine: () => [],
  research_mine: () => ({ enrolment: null, past_exports: 0 }),
  /* council and examiner portal (0035): linked to one council, one hand-off sent, one examiner listed for de-ni */
  council_my_links: () => [{ org_id: COUNCIL.id, org_name: COUNCIL.name, area: COUNCIL.area, linked_at: '2026-11-20T10:00:00Z' }],
  council_progress: () => null,
  handoff_mine: () => [HANDOFF],
  examiner_list: (a) => (a.p_place === 'de-ni' ? [{ org_id: EXAMINER.id, name: EXAMINER.name, area: EXAMINER.area, website: null }] : []),
  handoff_preview: () => ({ first_name: 'Ash', email: 'ash@example.test', completed_on: '2026-12-01', scores: { theory: 23, theory_total: 25, hazards: 6, reading: 2 }, retention_days: 90 }),
  referral_my_link: () => ({ code: 'K7QMZ2DH4P', revoked: false, rule: { reward: 'learner_pass', step: 'stop_3', monthly_cap: 5, total_cap: 20, placeholder: true, store_ok: false }, joined: 0, waiting: 0, rewarded: 0, month_rewards: 0, capped: false }),
  /* the partner portal */
  partners2_overview: () => ({ version: '2026-12-p2', fields: {}, licence_needed: false, licence_checked_at: null, live: true, brand_certificates: false, logo: null, logo_approved: false, packs: [], batches: [], bulk_codes: [], webhook: null }),
  partners2_cohort: () => ({ sharing: 0, started: null, halfway: null, all_stops: null, test_passed: null, certificate: null, weeks: [], named: [] }),
  partners2_code_counts: () => [],
  council_overview: (a) => { const kind = a.p_org === COUNCIL.id ? 'council' : a.p_org === EXAMINER.id ? 'examiner' : null;
    return { version: '2026-12-c1', kind, enabled: !!kind, live: !!kind, verification: 'verified', places: kind === 'examiner' ? ['de-ni'] : [], retention_days: 90 }; },
  council_dashboard: () => ({ totals: { started: 6, finished: 5, passed: null, certificates: null }, months: MONTHS.map((m, i) => ({ month: m, started: i === 11 ? 6 : null, finished: i === 11 ? 5 : null, passed: null, certificates: null })) }),
  council_codes: () => [{ code: 'CXLINK1234', label: 'Library poster', created_at: '2026-11-10T10:00:00Z', expires_at: '2027-11-10T10:00:00Z', revoked_at: null, linked: null }],
  examiner_handoffs: () => [{ id: HANDOFF.id, place: 'de-ni', fields: HANDOFF.fields, first_name: 'Ash', email: 'ash@example.test', completed_on: null, scores: null, status: 'sent', status_at: null, created_at: HANDOFF.created_at, expires_at: HANDOFF.expires_at }],
  /* the admin console, for an admin with nothing waiting (shapes from admin, ops, meetups, expert-qa, directory,
     partners2, analytics, checkins, lifecycle, pilot, backers, kickops, referrals and video-hub) */
  my_admin_role: () => 'admin',
  video_my_role: () => ({ can_edit: true, review_role: null, initials: 'AE', admin: true }),
  admin_dashboard: () => ({ signups_weekly: [], learning: { accounts_with_progress: 0, starts: 0, completions: 0 }, certificates: { issued: 0, valid: 0, revoked: 0, last_7_days: 0 }, passes: [], partners: [],
    moderation: { open_reports: 0, oldest_open_report: null, open_concerns: 0, open_filter_reviews: 0, active_sanctions: 0, upcoming_meetups: 0 } }),
  admin_report_queue: () => [], admin_meetup_queue: () => [], admin_qa_queue: () => [], admin_concerns: () => [], admin_support_inbox: () => [], admin_ai_reports: () => [],
  admin_filter_queue: () => [], admin_word_filter_terms: () => [], admin_directory_queue: () => [], admin_directory_bodies: () => [], admin_partner_orgs: () => [],
  admin_partners2_overview: () => ({ logos: [], breeders: [], webhooks: [] }),
  admin_waitlist: () => [], admin_audit_log: () => [], admin_backers: () => ({ tiers: [], backers: [] }), admin_backer_credits: () => [], admin_backer_polls: () => ({ voters: 0, polls: [] }),
  admin_insights: (a) => ({ from: a.p_from, to: a.p_to, installs: 0, events: 0, funnel: [], tests: [], segments: {}, daily: [], records: {} }),
  admin_checkin_outcomes: () => ({ min_group: 10, generated_at: '2026-12-12T10:00:00Z', enrolled: 0, waves: [] }),
  admin_lifecycle_stats: () => ({ generated_at: '2026-12-12T10:00:00Z', people: { emails_on: 0, arrival_synced: 0, steps_off: {} }, emails: [], opt_outs: { in_app: 0, email_link: 0, all_emails: 0 } }),
  admin_pilot_report: () => ({ generated_at: '2026-12-12T10:00:00Z', cohorts: [] }), admin_pilot_codes: () => [], admin_pilot_feedback: () => [],
  admin_ops_backlog: () => ({ checked_at: '2026-12-12T10:00:00Z', open_reports: 0, oldest_open_report: null, open_concerns: 0, open_ai_reports: 0, open_filter_reviews: 0, pending_partners: 0, support_open: 0, support_unassigned: 0,
    data_requests_open: 0, data_requests_overdue: 0, data_requests_due_7_days: 0 }),
  admin_kickops_dashboard: () => ({ campaign: { funded_gbp: null, funded_backers: null, funded_source: null, funded_at: null, checklist: {} }, imported: { backers: 0, pledged_gbp: 0, other_currency: 0, no_pledge: 0, late: 0 }, tiers: [],
    flags: { bounced: 0, failed: 0, suppressed: 0 }, outstanding: { no_code: 0, not_emailed: 0, queued: 0, no_email: 0, credits_pending: 0, licences_to_give: 0, emails_held: 0 }, sends: {}, launch: { people: 0, confirmed: 0, eligible: 0, queued: 0, sent: 0 } }),
  admin_kickops_backers: () => [],
  admin_referrals_overview: () => ({ rule: { reward_kind: 'badge', qualifying_step: 'stop_3', monthly_cap: 5, total_cap: 20, placeholder: true, store_ok: false }, referrals: {}, blocked: {}, refused: {}, rewards_month: 0, gifts: {}, refund_after_redeem: 0, partner_codes: [], audit: [] }),
  admin_referrals_list: () => [],
  video_list: () => [],
  /* research data (0038) and councils & examiners (0035), shapes from tests/research.js and tests/council.js */
  admin_research_summary: () => ({ k: 10, max_suppress_pct: 5, updated_at: '2026-12-01T10:00:00Z', consenting: 0, versions: [], exports: [] }),
  admin_council_overview: () => ({ places: ['de-ni', 'de-hb', 'de-nw', 'de-be'], retention_days: 90,
    orgs: [COUNCIL, EXAMINER].map((o) => ({ org_id: o.id, name: o.name, type: o.type, area: o.area, website: null, reg_number: null, verification: 'verified', verification_note: null, created_at: '2026-12-01T10:00:00Z',
      enabled: true, staff: 1, invites: 0, places: o.type === 'examiner' ? ['de-ni'] : [], links: null, handoffs: null })),
    audit: [{ at: '2026-12-01T10:00:00Z', who: 'ada@example.test', action: 'council_verified', org_id: COUNCIL.id, reason: 'Checked on the council website', detail: {}, source: 'admin' }] }),
};
/* Other requests to the stand-in hosts, by "METHOD host/path" (a trailing * matches the rest of the path). */
const HTTP = {
  'GET proj.supabase.co/rest/v1/backer_supporters': () => [],
  'GET mail.example.test/me/prefs': () => ({ reminders: true, marketing: false, never: false }),
  /* the admin console's Service health and Campaign tabs */
  'GET ask.example.test/health': () => ({ ok: true, version: '0.0.0-standin', configured: true }),
  'GET pay.example.test/health': () => ({ ok: true, version: '0.0.0-standin', configured: true }),
  'GET mail.example.test/health': () => ({ ok: true, version: '0.0.0-standin', configured: true }),
  'GET insurer.example.test/health': () => ({ ok: true, version: '0.0.0-standin', configured: true }),
  'GET push.example.test/health': () => ({ ok: true, version: '0.0.0-standin', configured: true }),
};

/* Every request that leaves localhost: answered here, and recorded in log.calls; requests nothing here answers get a
   404 and are recorded in log.unanswered too. */
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey, authorization, content-type, prefer, x-client-info', 'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS' };
function answer(req) {
  const u = new URL(req.url()), method = req.method(), body = (() => { try { return JSON.parse(req.postData() || 'null'); } catch (e) { return req.postData(); } })();
  if (method === 'OPTIONS') return { status: 204 };
  if (u.origin === SUPA && u.pathname.startsWith('/rest/v1/rpc/')) {
    const name = u.pathname.slice('/rest/v1/rpc/'.length);
    if (RPC[name]) return { status: 200, body: RPC[name](body || {}, req.headers().authorization || '') };
    return { status: 404, body: { code: 'PGRST202', message: 'Could not find the function ' + name }, unanswered: 'rpc ' + name };
  }
  const key = method + ' ' + u.host + u.pathname;
  const hit = HTTP[key] || Object.entries(HTTP).find(([k]) => k.endsWith('*') && key.startsWith(k.slice(0, -1)));
  const fn = Array.isArray(hit) ? hit[1] : hit;
  if (fn) { const r = fn(body, u, req); return r && r.status ? r : { status: 200, body: r }; }
  return { status: 404, body: { error: 'not_found' }, unanswered: key };
}
/* Routes the browser context through the stand-ins: config.js with flags and services, TRCloud, every outside host. */
async function installStandIns(ctx, { config = SERVICES, flags = everyFlagOn(), files = true, log = { calls: [], unanswered: [] } } = {}) {
  const cfg = configJs(config, flags), stub = cloudStub();
  await ctx.exposeFunction('__cloud', (name, args) => {
    log.calls.push('cloud ' + name);
    if (CLOUD[name]) return JSON.parse(JSON.stringify(CLOUD[name](...args)));
    log.unanswered.push('cloud ' + name);
    return { ok: false, error: { code: 'network', message: 'We could not reach the server. Your progress is still saved on this device.' } };
  });
  /* files: false when the server itself serves these two (tests/lib/perf-load.js, so they are timed like the rest) */
  if (files) await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: cfg }));
  if (files) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: stub }));
  await ctx.route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/, (r) => {
    const req = r.request(), a = answer(req);
    log.calls.push(req.method() + ' ' + req.url().split('?')[0]);
    if (a.unanswered) log.unanswered.push(a.unanswered);
    /* JSON, unless the answer gives its own contentType (then body is sent as it is) */
    r.fulfill({ status: a.status, headers: Object.assign({}, CORS, a.headers || {}), contentType: a.contentType || 'application/json', body: a.body === undefined ? '' : a.contentType ? a.body : JSON.stringify(a.body) });
  });
  return log;
}

module.exports = { WWW, SUPA, SERVICES, USER, ORG, ORGS, CLOUD, RPC, HTTP, LOCALES, flagDefaults, everyFlagOn, configJs, cloudStub, installStandIns };
