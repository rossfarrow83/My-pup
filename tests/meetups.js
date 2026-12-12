/* Meet-ups, second version (meetups flag, off; docs/meetups.md; supabase/migrations/0030_meetups2.sql).
   1. Flag off (the default): no prep circles card, and nothing new is fetched (no module, no wording).
   2. Flag on with a stand-in accounts service that has the second-version calls (the real rules are in
      supabase/tests/meetups2_check.sql): in-app notices (a cancellation with the organiser's note, a place that came
      up) and "OK, got it"; "Your meet-ups" with "Did everything go OK?" (yes, and no with a quick safety report) and a
      calendar file with an alarm the day before; a map link that searches for the venue's name and town only;
      attendee names only to people going; the waiting list (join, position, leave); reporting; blocking an organiser
      hides their meet-ups; the organiser step (account age, the first Road stops, the code of conduct); the create
      form's checks (kind of place, town, contact details in the town, a street address or "X's house" as the venue,
      daylight hours, the longest meet-up) with nothing sent; a valid first meet-up held for a moderator; cancelling
      with a note (contact details refused); axe; 320px; German.
   3. The admin console's Meet-ups tab with a stand-in database: no tab with the flag off; the queues (waiting for
      approval, reported, recently cancelled) with response-target chips as in Reports, the organiser panel and no
      attendee names; approve, reject, cancel, hide, warn and suspend each need a reason and are audited; axe.
   Test data is made up: first names only, "Testville", ZZ1, example.org and Ofcom drama numbers.
   Run with: NODE_PATH=$(npm root -g) node tests/meetups.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5251, URL = `http://localhost:${PORT}/`;
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const CLOUD = fs.readFileSync(path.join(ROOT, 'js', 'cloud.js'), 'utf8');
const ON = (c) => c.replace('meetups: false', 'meetups: true');
const ACCOUNTS = (c) => c.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const GERMAN = (c) => c.replace(/locales:\s*\[[^\]]*\]/, 'locales: ["en", "de"]');
const PUSH = (c) => c.replace('nativePush: false', 'nativePush: true');
/* A stand-in for @capacitor/local-notifications on a phone that already allows notifications (another feature asked).
   What it keeps (window.__ln()) survives a reload, as on a phone. notify: the notifications settings to start with. */
const NATIVE = (o) => {
  if (o && o.notify && !localStorage.getItem('trialrun.notify.v1')) localStorage.setItem('trialrun.notify.v1', JSON.stringify(o.notify));
  const load = () => { try { return JSON.parse(localStorage.getItem('__ln')) || { perm: 'granted', pending: [] }; } catch (e) { return { perm: 'granted', pending: [] }; } };
  const keep = (x) => localStorage.setItem('__ln', JSON.stringify(x));
  window.__ln = load; window.__lnl = {};
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { LocalNotifications: {
    checkPermissions: async () => ({ display: load().perm }),
    requestPermissions: async () => ({ display: load().perm }),
    schedule: async (o) => { const x = load(), list = o.notifications.map((n) => ({ id: n.id, at: +new Date(n.schedule.at), title: n.title, body: n.body, extra: n.extra })); x.pending = x.pending.filter((q) => !list.some((n) => n.id === q.id)).concat(list); keep(x); return {}; },
    getPending: async () => ({ notifications: load().pending.map((n) => ({ id: n.id })) }),
    cancel: async (o) => { const x = load(), ids = o.notifications.map((n) => n.id); x.pending = x.pending.filter((n) => !ids.includes(n.id)); keep(x); },
    addListener: (name, fn) => { (window.__lnl[name] = window.__lnl[name] || []).push(fn); return Promise.resolve({ remove: async () => {} }); }
  } } };
};
const EN = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'en', 'strings-meetups.json'), 'utf8'));
const DE = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'de', 'strings-meetups.json'), 'utf8'));
/* A save that has finished the first run, with the first two Road stops done and an area. */
const SAVE = { v: 1, ver: 2, view: 'local', onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, nation: 'eng', road: { seeded: true, done: { 1: true, 2: true } }, local: { area: 'ZZ1' } };

/* The stand-in accounts service: the real cloud.js runs first (accounts off, so it only defines its checks), then this
   replaces TRCloud, keeping the real looksLikeAddress. Olive (the person using the phone) is signed in and 18+. */
const STUB = `(function () {
  var real = window.TRCloud, log = window.__cloudLog = [], o = window.__mu || {};
  var u = { id: "u-olive" };
  var ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  var bad = function (code, message) { return Promise.resolve({ ok: false, error: { code: code, message: message } }); };
  var at = function (days, h, m) { var d = new Date(Date.now() + days * 864e5); d.setHours(h, m || 0, 0, 0); return d.toISOString(); };
  var names = { olive: "Olive", nell: "Nell", bea: "Bea", cal: "Cal", dot: "Dot", gus: "Gus" };
  var M = function (x) { return Object.assign({ format: "before", duration_minutes: 60, area: "ZZ1", town: "Testville", status: "open", approval: "approved", waitlist: [], cancel_note: null, cancelled_by: null, checkin: null }, x); };
  var meetups = [
    M({ id: "m1", title: "Before your puppy: kit and questions", starts_at: at(3, 10, 30), venue_type: "library", venue: "Testville Library", max_people: 2, organiser: "nell", attendees: ["nell", "cal"], waitlist: ["dot"] }),
    M({ id: "m2", title: "Sunday puppy walk", format: "walk", starts_at: at(5, 11, 0), venue_type: "park_entrance", venue: "Example Park, north gate", max_people: 6, organiser: "bea", attendees: ["bea"] }),
    M({ id: "m3", title: "Questions for a vet nurse", starts_at: at(4, 12, 0), venue_type: "cafe", venue: "The Test Café", max_people: 6, organiser: "nell", attendees: ["nell", "olive", "gus"] }),
    M({ id: "p1", title: "Last week's kit swap", starts_at: at(-2, 10, 0), venue_type: "community_hall", venue: "Testville Hall", max_people: 6, organiser: "nell", attendees: ["nell", "olive"] }),
    M({ id: "p2", title: "Last week's walk", format: "walk", starts_at: at(-3, 11, 0), venue_type: "park_entrance", venue: "Example Park, north gate", max_people: 6, organiser: "bea", attendees: ["bea", "olive"] })
  ];
  var blocked = {}, n = 0;
  var notices = o.noNotices ? [] : [
    { id: "n1", kind: "cancelled", by: "organiser", read: false, meetup: { id: "x1", title: "Library chat", starts_at: at(2, 10, 0), cancel_note: "Sorry, the library is closed that day" } },
    { id: "n2", kind: "promoted", read: false, meetup: { id: "x2", title: "Café questions", starts_at: at(6, 10, 0) } }
  ];
  var rules = { require_verification: true, min_account_days: 14, min_road_stops: 2, new_organiser_approval: true, require_venue_type: true, time_zone: "Europe/London",
    winter: { from: "09:00", to: "16:00" }, summer: { from: "08:00", to: "20:00" }, max_duration_minutes: 90, max_upcoming_organised: 3, waitlist_max: 12, checkin_days: 7 };
  var status = { required: true, verified: !!o.verified, account_days: 30, min_account_days: 14, account_ok: true, road_stops: 0, min_road_stops: 2, needs_approval: true };
  var me = "olive", find = function (id) { return meetups.filter(function (m) { return m.id === id; })[0]; };
  var ended = function (m) { return new Date(m.starts_at).getTime() + m.duration_minutes * 60000 < Date.now(); };
  var view = function (m) {
    var joined = m.attendees.indexOf(me) >= 0, w = m.waitlist.indexOf(me);
    return { id: m.id, title: m.title, format: m.format, starts_at: m.starts_at, duration_minutes: m.duration_minutes, venue: m.venue, venue_type: m.venue_type, town: m.town, area: m.area,
      max_people: m.max_people, going: m.attendees.length, joined: joined, mine: m.organiser === me, status: m.status, approval: m.approval,
      waitlist: m.waitlist.length, on_waitlist: w >= 0, waitlist_position: w >= 0 ? w + 1 : null, cancel_note: m.cancel_note, cancelled_by: m.cancelled_by,
      ended: ended(m), checkin_open: ended(m) && joined && !m.checkin, checkin: m.checkin,
      attendees: joined ? m.attendees.map(function (a) { return { id: "att-" + a, first_name: names[a], organiser: a === m.organiser, me: a === me }; }) : null };
  };
  var visible = function (m) { return !blocked[m.organiser] && (m.organiser === me || m.approval === "approved") && !ended(m); };
  window.TRCloud = {
    enabled: true,
    init: function () { return ok({ user: u }); },
    user: function () { return u; },
    onChange: function () { return function () {}; },
    pushProgress: function () { return ok(); },
    mergeOnFirstSignIn: function () { return ok({ source: "device" }); },
    listHousehold: function () { return ok({ household: null }); },
    accessToken: function () { return Promise.resolve({ ok: false, error: { code: "signed_out", message: "Please sign in." } }); },
    getProfile: function () { return ok({ profile: { first_name: "Olive", adult_confirmed: true, nation: "eng", plans_when: "soon" } }); },
    saveProfile: function () { return ok(); },
    listMeetups: function (area) {
      log.push("listMeetups:" + area);
      return ok({ area: area, meetups: meetups.filter(function (m) { return m.area === area && visible(m) && (m.status === "open" || m.attendees.indexOf(me) >= 0); }).map(view) });
    },
    createMeetup: function (m) {
      log.push("createMeetup:" + JSON.stringify(m)); n++;
      meetups.push(M({ id: "new" + n, title: m.title, format: m.format, starts_at: new Date(m.starts_at).toISOString(), duration_minutes: m.duration_minutes, venue: m.venue, venue_type: m.venue_type, town: m.town,
        area: m.area, max_people: m.max_people, organiser: me, attendees: [me], approval: status.needs_approval ? "pending" : "approved" }));
      return ok({ id: "new" + n });
    },
    joinMeetup: function (id) { log.push("joinMeetup:" + id); find(id).attendees.push(me); return ok(); },
    joinMeetupWaitlist: function (id) {
      log.push("joinMeetupWaitlist:" + id); var m = find(id);
      if (m.attendees.length < m.max_people) { m.attendees.push(me); return ok({ state: "going" }); }
      m.waitlist.push(me); return ok({ state: "waitlist" });
    },
    leaveMeetup: function (id) { log.push("leaveMeetup:" + id); var m = find(id); m.attendees = m.attendees.filter(function (a) { return a !== me; }); m.waitlist = m.waitlist.filter(function (a) { return a !== me; }); return ok(); },
    cancelMeetup: function (id, note) { log.push("cancelMeetup:" + id + ":" + (note || "")); var m = find(id); m.status = "cancelled"; m.cancelled_by = "organiser"; m.cancel_note = note || null; return ok(); },
    reportMeetup: function (id, reason, note) { log.push("reportMeetup:" + id + ":" + reason + ":" + (note || "")); return ok(); },
    reportUser: function (id, att, reason) { log.push("reportUser:" + id + ":" + att + ":" + reason); return ok(); },
    blockUser: function (id, att) { log.push("blockUser:" + id + ":" + att); var m = find(id); blocked[att ? att.replace("att-", "") : m.organiser] = true; return ok(); },
    meetupRules: function () { log.push("meetupRules"); return ok({ rules: rules }); },
    organiserStatus: function () { log.push("organiserStatus"); return ok({ status: status }); },
    organiserVerify: function (stops) {
      log.push("organiserVerify:" + stops);
      if (stops < rules.min_road_stops) return bad("road_stops_required", "Finish the first stops on your Road first.");
      status = Object.assign({}, status, { verified: true, road_stops: stops }); return ok({ status: status });
    },
    myMeetups: function () {
      log.push("myMeetups");
      return ok({ meetups: meetups.filter(function (m) { return !blocked[m.organiser] && (m.organiser === me || m.attendees.indexOf(me) >= 0 || m.waitlist.indexOf(me) >= 0); }).map(view) });
    },
    meetupCheckin: function (id, answer, reason, note) { log.push("meetupCheckin:" + id + ":" + answer + ":" + (reason || "") + ":" + (note || "")); find(id).checkin = answer; return ok(); },
    meetupNotices: function () { return ok({ notices: notices }); },
    meetupNoticesSeen: function () { log.push("meetupNoticesSeen"); notices.forEach(function (x) { x.read = true; }); return ok(); },
    looksLikeAddress: real.looksLikeAddress, hasContactDetails: real.hasContactDetails, areaKey: real.areaKey, VENUE_TYPES: real.VENUE_TYPES
  };
})();`;

/* ---------- The admin stand-in database (0030's admin functions, in small) ---------- */
const now = Date.now(), ago = (h) => new Date(now - h * 3600e3).toISOString(), ahead = (h) => new Date(now + h * 3600e3).toISOString();
const ORG = (o) => Object.assign({ id: 'u-nell', first_name: 'Nell', deleted: false, suspended: false, sanctions: [], account_days: 20, verified_at: ago(48), road_stops: 3, first_approved_at: null,
  meetups_organised: 1, cancelled_30_days: 0, reports_about: 0, open_reports_about: 0 }, o);
const Q = (o) => Object.assign({ format: 'before', duration_minutes: 60, venue_type: 'library', town: 'Testville', area: 'ZZ1', max_people: 6, going: 1, waitlist: 0, status: 'open', approval: 'approved', hidden: false,
  reviewed_at: null, cancelled_at: null, cancelled_by: null, cancel_note: null, open_reports: 0, oldest_open_report_at: null, report_reasons: [], checkins_ok: 0, checkins_not_ok: 0, filter: { title: {}, venue: {} } }, o);
const DB = {
  users: [{ id: 'u-admin', email: 'admin@trialrun.example', role: 'admin' }, { id: 'u-mod', email: 'mod@trialrun.example', role: 'moderator' }],
  sessions: {}, audit: [], sanctions: [],
  meetups: [
    Q({ id: 'q1', title: 'First kit swap', starts_at: ahead(72), venue: 'Testville Library', approval: 'pending', created_at: ago(30), organiser: ORG({}) }),
    Q({ id: 'q2', title: 'Late walk', format: 'walk', venue_type: 'park_entrance', starts_at: ahead(50), venue: 'Example Park, north gate', going: 3, waitlist: 2, created_at: ago(100), open_reports: 2, oldest_open_report_at: ago(2),
      report_reasons: ['home_address', 'other'], checkins_not_ok: 1, filter: { title: {}, venue: { review: ['gate'] } }, organiser: ORG({ id: 'u-bea', first_name: 'Bea', first_approved_at: ago(200), meetups_organised: 4, reports_about: 2, open_reports_about: 2 }) }),
    Q({ id: 'q3', title: 'Café chat', venue_type: 'cafe', starts_at: ahead(30), venue: 'The Test Café', status: 'cancelled', cancelled_at: ago(5), cancelled_by: 'organiser', cancel_note: 'Sorry, I am unwell', created_at: ago(80), organiser: ORG({ id: 'u-cal', first_name: 'Cal' }) })
  ]
};
const user = (uid) => DB.users.find((u) => u.id === uid);
const roleOf = (uid) => (user(uid) || {}).role || null;
class Fail extends Error {}
const raise = (c) => { throw new Fail(c); };
function need(uid, min, reason) {
  const r = roleOf(uid);
  if (!r || (min === 'admin' && r !== 'admin')) raise('not_admin');
  if (reason !== undefined && String(reason || '').trim().length < 3) raise('reason_required');
  return r;
}
const log = (uid, action, type, target, reason, detail) => DB.audit.push({ actor_email: user(uid).email, action, target_type: type, target_id: target, reason, detail: detail || null, created_at: new Date().toISOString() });
const RPC = {
  my_admin_role: (uid) => roleOf(uid),
  admin_dashboard: (uid) => { need(uid, 'moderator'); return { signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: { open_reports: 0, open_concerns: 0 } }; },
  admin_meetup_queue: (uid, a) => {
    need(uid, 'moderator');
    const v = a.p_view, L = DB.meetups.filter((m) => (v === 'pending' ? m.status === 'open' && m.approval === 'pending' : v === 'reported' ? m.open_reports > 0
      : v === 'cancelled' ? m.status === 'cancelled' : m.status === 'open' && m.approval === 'approved'));
    if (!['pending', 'reported', 'cancelled', 'upcoming'].includes(v)) raise('invalid_input');
    return L;
  },
  admin_meetup_decision: (uid, a) => {
    need(uid, 'moderator', a.p_reason);
    const m = DB.meetups.find((x) => x.id === a.p_meetup) || raise('not_found');
    const d = a.p_decision;
    if (['approve', 'reject'].includes(d) && m.approval !== 'pending') raise('already_closed');
    if (d === 'approve') { m.approval = 'approved'; m.reviewed_at = new Date().toISOString(); m.organiser.first_approved_at = m.reviewed_at; }
    else if (d === 'reject') { m.approval = 'rejected'; m.status = 'cancelled'; m.cancelled_by = 'moderator'; m.cancelled_at = new Date().toISOString(); }
    else if (d === 'cancel') { m.status = 'cancelled'; m.cancelled_by = 'moderator'; m.cancelled_at = new Date().toISOString(); }
    else if (d === 'hide') m.hidden = true;
    else if (d === 'unhide') m.hidden = false;
    else raise('invalid_input');
    log(uid, { approve: 'approve_meetup', reject: 'reject_meetup', cancel: 'cancel_meetup', hide: 'hide_meetup', unhide: 'unhide_meetup' }[d], 'meetup', m.id, a.p_reason);
    return null;
  },
  admin_sanction_user: (uid, a) => {
    need(uid, 'moderator', a.p_reason);
    if (!['warning', 'suspension'].includes(a.p_kind)) raise('invalid_input');
    DB.sanctions.push({ user: a.p_user, kind: a.p_kind, days: a.p_days, reason: a.p_reason });
    log(uid, 'sanction_' + a.p_kind, 'user', a.p_user, a.p_reason, { days: a.p_days });
    return 's-' + DB.sanctions.length;
  }
};
function rpc(name, auth, args) {
  const uid = (/^Bearer tok-(.+)$/.exec(auth || '') || [])[1];
  if (!uid || !DB.sessions[uid]) return { status: 401, body: { code: 'PGRST301', message: 'JWT expired' } };
  if (!RPC[name]) return { status: 404, body: { code: 'PGRST202', message: 'Could not find the function' } };
  try { return { status: 200, body: RPC[name](uid, args) }; } catch (e) { if (e instanceof Fail) return { status: 400, body: { code: 'P0001', message: e.message } }; throw e; }
}
const ADMIN_STUB = `(function () {
  var uid = window.__uid || "", u = uid ? { id: uid, email: window.__email } : null;
  window.TRCloud = { enabled: true, init: function () { return Promise.resolve({ ok: true, user: u }); }, user: function () { return u; }, onChange: function () { return function () {}; },
    signIn: function () { return Promise.resolve({ ok: true }); }, signOut: function () { u = null; return Promise.resolve({ ok: true }); },
    accessToken: function () { return u ? Promise.resolve({ ok: true, token: "tok-" + u.id }) : Promise.resolve({ ok: false, error: { code: "signed_out", message: "Please sign in." } }); } };
})();`;

(async () => {
  for (let i = 0; ; i++) {
    try { await new Promise((ok, bad) => { server.once('error', bad); server.listen(PORT, ok); }); break; }
    catch (e) { if (e.code !== 'EADDRINUSE' || i > 5) throw e; await new Promise((r) => setTimeout(r, 3000)); }
  }
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(v.id + ' ' + n.target.join(' '));
    check(!bad.length, 'axe: no WCAG 2.2 AA violations on ' + label, bad.slice(0, 6));
  };
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#view *')].some((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > window.innerWidth + 1; }));
  let sent = [];
  const mk = async ({ config = ON(CONFIG), stub = STUB, save = SAVE, width = 390, locale = 'en-GB', init = null, opts = {} } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, timezoneId: 'Europe/London', locale, serviceWorkers: 'block', acceptDownloads: true });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    await ctx.addInitScript((o) => { window.__mu = o; }, opts);
    if (init) await ctx.addInitScript(init.fn, init.arg);
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    if (stub) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: stub === ADMIN_STUB ? stub : CLOUD + '\n' + stub }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => {
      const req = r.request(), u = req.url();
      if (u.startsWith(SUPA + '/rest/v1/rpc/')) { const out = rpc(u.split('/rpc/')[1], req.headers()['authorization'], JSON.parse(req.postData() || '{}')); return r.fulfill({ status: out.status, contentType: 'application/json', body: JSON.stringify(out.body) }); }
      r.fulfill({ contentType: 'text/html', body: '<p>outside page</p>' });
    });
    ctx.on('request', (r) => sent.push(r.url()));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    return p;
  };
  const cloudLog = (p) => p.evaluate(() => window.__cloudLog.slice());
  const logged = (p, rx) => p.evaluate((s) => window.__cloudLog.some((x) => new RegExp(s).test(x)), rx.source);
  const msg = (p) => p.textContent('#comm-msg');
  const item = (p, id) => p.locator(`li.meetup[data-meetup="${id}"]`);
  const ready = async (p) => { await p.goto(URL + '#local'); await p.waitForSelector('ul.meetups'); await p.waitForSelector('#mu-mine'); };
  /* A local date-time for the form: `days` ahead at hh:mm (Europe/London, as the browser context). */
  const local = (days, hh, mm = 0) => { const d = new Date(Date.now() + days * 864e5); const pad = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hh)}:${pad(mm)}`; };

  /* ---------- 1. Flag off: no card, nothing new fetched ---------- */
  sent = [];
  let p = await mk({ config: CONFIG });
  await p.goto(URL + '#local');
  await p.waitForSelector('#local-choose');
  await p.waitForTimeout(400);
  check(await p.locator('#circles').count() === 0, 'flag off: no prep circles card in Near you');
  check(!sent.some((u) => /features\/meetups\/|features\/circles\.js|strings-meetups|strings-circles|css\/meetups/.test(u)), 'flag off: the meet-ups and prep circles modules, wording and stylesheet are not fetched', sent.filter((u) => /meetups/.test(u)));
  check(await p.evaluate(() => window.__cloudLog.length === 0), 'flag off: the accounts service is not asked about meet-ups');
  await p.context().close();

  /* ---------- 2. Flag on: the list, notices, your meet-ups ---------- */
  sent = [];
  p = await mk();
  await ready(p);
  check(sent.some((u) => /features\/meetups\/index\.js/.test(u)) && sent.some((u) => /features\/circles\.js/.test(u)) && sent.some((u) => /en\/strings-meetups\.json/.test(u)), 'flag on: the modules (prep circles, meet-ups) and the wording load');
  // Notices
  const notes = await p.textContent('#mu-notices');
  check(/Library chat/.test(notes) && /cancelled by the organiser/.test(notes) && /Their note: Sorry, the library is closed that day/.test(notes), 'a notice: cancelled by the organiser, with their note', notes);
  check(/A place came up: you're now going to “Café questions”/.test(notes), 'a notice: a place came up on the waiting list');
  await p.click('button[data-mt="noticesseen"]');
  await p.waitForFunction(() => !document.querySelector('#mu-notices'));
  check(await logged(p, /^meetupNoticesSeen$/), '"OK, got it" marks the notices read');
  // Your meet-ups
  const mine = await p.locator('#mu-mine li[data-mine]').evaluateAll((n) => n.map((x) => x.dataset.mine));
  check(['m3', 'p1', 'p2'].every((x) => mine.includes(x)) && !mine.includes('m1'), 'Your meet-ups: the ones you are going to, and the ones that just happened', mine);
  check(/Going/.test(await p.textContent('#mu-mine li[data-mine="m3"]')) && /Finished/.test(await p.textContent('#mu-mine li[data-mine="p1"]')), 'states: going, finished');
  // Check-in: yes
  await p.click('#mu-mine li[data-mine="p2"] button[data-mt="checkinok"]');
  await p.waitForFunction(() => /Thanks for letting us know/.test(document.querySelector('#mu-mine li[data-mine="p2"]')?.textContent || ''));
  check(await logged(p, /^meetupCheckin:p2:ok::$/), '"Did everything go OK?" yes is sent with nothing else');
  // Check-in: no, a quick safety report
  await p.click('#mu-mine li[data-mine="p1"] button[data-mt="checkinno"]');
  await p.waitForSelector('#mu-ck-reason');
  check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'mu-ck-reason', 'no: the report form opens with focus on the reason');
  check(/call 999/.test(await p.textContent('#mu-ck')), 'no: the form says to call 999 if anyone is in danger now');
  await p.selectOption('#mu-ck-reason', 'unsafe'); await p.fill('#mu-ck-note', 'Someone followed us to the bus stop');
  await p.click('button[data-mt="checkinsend"]');
  await p.waitForFunction(() => /moderator will look/.test(document.querySelector('#comm-msg')?.textContent || ''));
  check(await logged(p, /^meetupCheckin:p1:not_ok:unsafe:Someone followed us to the bus stop$/), 'no: the reason and note are sent as a report', await cloudLog(p));
  check(!(await p.locator('#mu-mine li[data-mine="p1"] [data-mt^="checkin"]').count()), 'answered: the question goes away');
  // Calendar file with a reminder the day before
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#mu-mine li[data-mine="m3"] button[data-mt="ics"]')]);
  const ics = fs.readFileSync(await dl.path(), 'utf8');
  check(dl.suggestedFilename() === 'meetup.ics' && /BEGIN:VEVENT/.test(ics) && /TRIGGER:-P1D/.test(ics) && /SUMMARY:Questions for a vet nurse/.test(ics) && /LOCATION:The Test Café\\, Testville/.test(ics), 'a calendar file with an alarm the day before', ics.slice(0, 400));
  check(/reminder the day before/.test(await p.textContent('#mu-cal-status')), 'the calendar file is confirmed in words');
  check(await p.locator('#mu-mine li[data-mine="p1"] button[data-mt="ics"], #mu-mine li[data-mine="p2"] button[data-mt="ics"]').count() === 0, 'no calendar file for meet-ups that have happened');

  // The list: map links (words only), names only to people going
  const map = item(p, 'm1').locator('.mu-where a');
  check(await map.getAttribute('href') === 'https://www.openstreetmap.org/search?query=' + encodeURIComponent('Testville Library, Testville'), 'the map link searches for the venue name and town only', await map.getAttribute('href'));
  check(await map.getAttribute('target') === '_blank' && /noopener/.test(await map.getAttribute('rel')) && /never your location/.test(await map.textContent()), 'the map link opens a new tab and says so');
  check(/Library · Testville/.test(await item(p, 'm1').textContent()), 'the kind of place and town are shown');
  check(!/Nell|Cal|Dot/.test(await item(p, 'm1').textContent()) && /2 going/.test(await item(p, 'm1').textContent()), 'not going: a count, never names');
  check(/Nell \(organiser\)/.test(await item(p, 'm3').textContent()) && /Gus/.test(await item(p, 'm3').textContent()), 'going: the first names of the others going');
  check(/1 person waiting/.test(await item(p, 'm1').textContent()), 'a full meet-up shows how many are waiting');

  // The waiting list
  await item(p, 'm1').locator('button[data-mt="waitlist"]').click();
  await p.waitForFunction(() => /number 2 on the waiting list/.test(document.querySelector('li.meetup[data-meetup="m1"]')?.textContent || ''));
  check(await logged(p, /^joinMeetupWaitlist:m1$/) && /You're on the waiting list/.test(await msg(p)), 'full: joining the waiting list, with your place in it');
  check(!/Nell|Cal|Dot/.test(await item(p, 'm1').textContent()), 'on the waiting list: still no names');
  await p.waitForSelector('#mu-mine li[data-mine="m1"]');
  check(/Waiting list: number 2/.test(await p.textContent('#mu-mine li[data-mine="m1"]')), 'Your meet-ups shows the waiting list place');
  await item(p, 'm1').locator('button[data-mt="leave"]').click();
  await p.waitForSelector('li.meetup[data-meetup="m1"] button[data-mt="waitlist"]');
  check(await logged(p, /^leaveMeetup:m1$/), 'leaving the waiting list');

  // Report and block
  await item(p, 'm2').locator('button[data-mt="reportmeetup"]').click();
  await p.selectOption('#rp-reason', 'home_address'); await p.fill('#rp-note', 'The gate is outside a house');
  await p.click('button[data-mt="sendreport"]');
  await p.waitForFunction(() => /moderator will look/.test(document.querySelector('#comm-msg')?.textContent || ''));
  check(await logged(p, /^reportMeetup:m2:home_address:The gate is outside a house$/), 'a meet-up can be reported');
  await item(p, 'm2').locator('button[data-mt="block"]').click();
  await p.waitForFunction(() => !document.querySelector('li.meetup[data-meetup="m2"]'));
  check(await logged(p, /^blockUser:m2:null$/), 'blocking the organiser hides their meet-ups from the list');
  check(await p.locator('#mu-mine li[data-mine="p2"]').count() === 0, 'and from Your meet-ups');

  // The organiser step
  await p.click('button[data-mt="new"]');
  await p.waitForSelector('#mu-verify');
  check(await p.locator('#mu-title').count() === 0, 'before the organiser step, no create form');
  const v = await p.textContent('#mu-verify');
  check(/at least 14 days old/.test(v) && /first 2 Road stops are done \(you've done 2 in a row\)/.test(v) && /never ask for ID documents/.test(v) && /moderator checks your first meet-up/.test(v), 'the organiser step: account age, Road stops, no ID, first meet-up checked', v);
  await p.click('button[data-mt="verify"]');
  check(/accept/.test(await msg(p)) && !(await logged(p, /^organiserVerify/)), 'the code of conduct must be ticked');
  await p.check('#mu-v-conduct');
  await p.click('button[data-mt="verify"]');
  await p.waitForSelector('#mu-title');
  check(await logged(p, /^organiserVerify:2$/), 'the step sends the Road stops done in a row');
  check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'mu-title', 'then the form opens with focus on the title');
  check(/09:00 to 16:00 from October to March, 08:00 to 20:00/.test(await p.textContent('#mu-hours')) && /At most 90 minutes/.test(await p.textContent('#mu-hours')), 'the form says the daylight hours and the longest meet-up');
  check(await p.locator('#mu-held').count() === 1, 'the form says a first meet-up is checked by a moderator');
  check((await p.locator('#mu-vtype option').evaluateAll((n) => n.map((x) => x.value))).join() === ',cafe,community_hall,park_entrance,library', 'the kinds of public place');

  // The form's checks: nothing is sent
  const creates = () => p.evaluate(() => window.__cloudLog.filter((x) => /^createMeetup/.test(x)).length);
  const tryCreate = async ({ title = 'Puppy prep chat', venue = 'Testville Library', vtype = 'library', town = 'Testville', when = local(5, 11), mins = '60' } = {}) => {
    await p.fill('#mu-title', title); await p.fill('#mu-venue', venue); await p.selectOption('#mu-vtype', vtype); await p.fill('#mu-town', town);
    await p.fill('#mu-when', when); await p.selectOption('#mu-mins', mins); await p.check('#mu-conduct');
    await p.click('button[data-mt="create"]');
    return msg(p);
  };
  check(/what kind of public place/.test(await tryCreate({ vtype: '' })) && await creates() === 0, 'no kind of place: refused');
  check(/Add the town/.test(await tryCreate({ town: '' })) && await creates() === 0, 'no town: refused');
  check(/phone numbers/.test(await tryCreate({ town: 'Testville 01632 960001' })) && await creates() === 0, 'a phone number in the town: refused');
  check(/phone numbers/.test(await tryCreate({ venue: 'olive@example.org' })) && await creates() === 0, 'an email address as the venue: refused');
  check(/home or street address/.test(await tryCreate({ venue: '4 Example Way' })) && await creates() === 0, 'a house number and street as the venue: refused');
  check(/home or street address/.test(await tryCreate({ venue: "Nell's house" })) && await creates() === 0, '"Nell\'s house" as the venue: refused');
  check(/daylight/.test(await tryCreate({ when: local(5, 7) })) && await creates() === 0, 'starting at 07:00: outside daylight, refused');
  check(/daylight/.test(await tryCreate({ when: local(5, 19, 30) })) && await creates() === 0, 'ending after the daylight window (summer or winter): refused');
  check(/longer than meet-ups can be/.test(await tryCreate({ mins: '120' })) && await creates() === 0, '120 minutes with a 90-minute limit: refused');
  await axe(p, 'meet-ups create form (second version)');
  // A valid first meet-up: held for a moderator
  await tryCreate({ title: 'Kit swap and questions', venue: 'Testville Library', vtype: 'library', town: 'Testville', when: local(6, 11) });
  await p.waitForFunction(() => /moderator checks first meet-ups/.test(document.querySelector('#comm-msg')?.textContent || ''));
  const made = JSON.parse((await cloudLog(p)).find((x) => /^createMeetup/.test(x)).slice(13));
  check(made.venue_type === 'library' && made.town === 'Testville' && made.venue === 'Testville Library' && made.area === 'ZZ1' && made.duration_minutes === 60, 'sent with the kind of place and the town', made);
  await p.waitForSelector('li.meetup[data-meetup="new1"] .mu-pending');
  check(/Waiting for a moderator/.test(await item(p, 'new1').textContent()), 'the new meet-up shows as waiting for a moderator (only to its organiser)');

  // Cancel with a note
  await item(p, 'new1').locator('button[data-mt="cancel"]').click();
  await p.waitForSelector('#mu-cancel-note');
  check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'mu-cancel-note', 'cancel: asks for a note, with focus on it');
  await p.fill('#mu-cancel-note', 'Text me on 01632 960002');
  await p.click('button[data-mt="cancelgo"]');
  check(/phone numbers/.test(await msg(p)) && !(await logged(p, /^cancelMeetup/)), 'cancel: a phone number in the note is refused');
  await p.click('button[data-mt="cancelkeep"]');
  await p.waitForFunction(() => !document.querySelector('#mu-cancel'));
  check(!(await logged(p, /^cancelMeetup/)), '"Keep it" cancels nothing');
  await item(p, 'new1').locator('button[data-mt="cancel"]').click();
  await p.fill('#mu-cancel-note', 'Sorry, the library is closed that day');
  await p.click('button[data-mt="cancelgo"]');
  await p.waitForFunction(() => /The organiser says/.test((document.querySelector('li.meetup[data-meetup="new1"]') || {}).textContent || ''));
  check(await logged(p, /^cancelMeetup:new1:Sorry, the library is closed that day$/) && /Meet-up cancelled/.test(await msg(p)), 'cancel: sent with the note; everyone going is told in the app');
  await axe(p, 'meet-ups list, notices and Your meet-ups (second version)');
  check(!(await overflow(p)), 'no sideways overflow at 390px');
  await p.context().close();

  /* ---------- 3. The organiser step refused: not enough Road stops ---------- */
  p = await mk({ save: Object.assign({}, SAVE, { road: { seeded: true, done: { 1: true } } }), opts: { noNotices: true } });
  await ready(p);
  await p.click('button[data-mt="new"]');
  await p.waitForSelector('#mu-verify');
  check(/you've done 1 in a row/.test(await p.textContent('#mu-verify')) && /Not yet/.test(await p.textContent('#mu-verify')), 'one stop done: "Not yet"');
  await p.check('#mu-v-conduct'); await p.click('button[data-mt="verify"]');
  await p.waitForFunction(() => /Finish the first stops/.test(document.querySelector('#comm-msg')?.textContent || ''));
  check(await p.locator('#mu-title').count() === 0, 'refused by the server: still no form');
  await p.context().close();

  /* ---------- 4. 320px ---------- */
  p = await mk({ width: 320, opts: { verified: true } });
  await ready(p);
  await p.click('#mu-mine li[data-mine="p1"] button[data-mt="checkinno"]');
  await p.waitForSelector('#mu-ck-reason');
  await p.click('button[data-mt="new"]');
  await p.waitForSelector('#mu-vtype');
  check(!(await overflow(p)), 'no sideways overflow at 320px with notices, Your meet-ups, the check-in report and the form');
  await p.context().close();

  /* ---------- 5. German ---------- */
  p = await mk({ config: GERMAN(ON(CONFIG)), locale: 'de-DE' });
  await ready(p);
  check(await p.evaluate(() => document.documentElement.lang) === 'de', 'German: the page is in German');
  check((await p.textContent('#mu-notices h4')).trim() === DE['meetups.notice.heading'] && (await p.textContent('#mu-mine h4')).trim() === DE['meetups.mine.heading'], 'German: notices and Your meet-ups headings');
  check((await item(p, 'm1').locator('button[data-mt="waitlist"]').textContent()).trim() === DE['meetups.waitlist.join'], 'German: the waiting list button');
  check((await item(p, 'm1').locator('.mu-where a').textContent()).startsWith(DE['meetups.map']), 'German: the map link');
  check(DE['meetups.map'] !== EN['meetups.map'], 'German differs from English');
  await p.click('button[data-mt="new"]');
  await p.waitForSelector('#mu-verify');
  check((await p.textContent('#mu-verify h4')).trim() === DE['meetups.verify.heading'], 'German: the organiser step');
  await axe(p, 'meet-ups in German');
  await p.context().close();

  /* ---------- 5b. Phone reminders the day before ---------- */
  const pending = (p) => p.evaluate(() => window.__ln().pending);
  const m3At = (p) => p.evaluate(() => { const d = new Date(Date.now() + 4 * 864e5); d.setHours(12, 0, 0, 0); return d.getTime() - 864e5; });
  // nativePush off: as before, scheduled here straight away (where the phone already allows notifications)
  p = await mk({ init: { fn: NATIVE }, opts: { noNotices: true } });
  await ready(p);
  await p.waitForFunction(() => window.__ln().pending.length > 0);
  let rem = await pending(p);
  check(rem.length === 1 && rem[0].id === 45000 && rem[0].at === await m3At(p) && rem[0].extra.meetup === 'm3' && !('cat' in rem[0].extra) && /Questions for a vet nurse/.test(rem[0].body),
    'nativePush off: one reminder the day before the meet-up you are going to, scheduled by meet-ups itself as before', rem);
  await p.context().close();
  // nativePush on: through features/notify, in the "meetups" category
  p = await mk({ config: PUSH(ON(CONFIG)), init: { fn: NATIVE, arg: { notify: { v: 1, launches: 2 } } }, opts: { noNotices: true } });
  await ready(p);
  await p.waitForFunction(() => window.__ln().pending.some((n) => n.id === 45000));
  rem = await pending(p);
  check(rem.length === 1 && rem[0].id === 45000 && rem[0].at === await m3At(p) && rem[0].extra.cat === 'meetups' && rem[0].extra.route === 'local' && rem[0].extra.meetup === 'm3',
    'nativePush on: the same reminder goes through notifications, in the meet-ups category, opening Near you', rem);
  check(await p.evaluate(() => TR.notifyPlanned().some((x) => x.id === 45000 && x.cat === 'meetups')), 'notifications plans it with every other reminder');
  await p.evaluate(() => TR.go('me')); await ME.openMeFor(p, '#nt-me', { inner: true }); await p.waitForSelector('#nt-me');
  check(/Meet-ups/.test(await p.locator('#nt-me').innerText()) && await p.locator('input[data-ntcat="meetups"]').isChecked(), 'Me: a Meet-ups category, on by default');
  await p.selectOption('#nt-qf', '11'); await p.selectOption('#nt-qt', '13');
  await p.waitForFunction((at) => window.__ln().pending.some((n) => n.id === 45000 && n.at !== at), await m3At(p));
  rem = await pending(p);
  const moved = await p.evaluate((x) => [new Date(x.at).getHours(), new Date(x.at).getMinutes(), new Date(x.at).toDateString() === new Date(x.was).toDateString()], { at: rem[0].at, was: await m3At(p) });
  check(rem.length === 1 && JSON.stringify(moved) === '[13,0,true]', 'quiet hours 11:00 to 13:00: the 12:00 reminder moves to 13:00 the same day', moved);
  await p.selectOption('#nt-qf', '22'); await p.selectOption('#nt-qt', '7');
  await p.uncheck('input[data-ntcat="meetups"]');
  await p.waitForFunction(() => !window.__ln().pending.length);
  check(true, 'switching the category off cancels the reminder');
  await p.check('input[data-ntcat="meetups"]');
  await p.waitForFunction(() => window.__ln().pending.some((n) => n.id === 45000));
  check(true, 'and switching it on brings it back');
  await axe(p, 'Me notifications card with meet-ups');
  const capped = await p.evaluate(() => {
    const day = new Date(Date.now() + 2 * 864e5); day.setHours(9, 0, 0, 0);
    const items = Array.from({ length: 6 }, (x, i) => ({ id: 46000 + i, at: day.getTime() + i * 60000, cat: 'lifecycle' })).concat([{ id: 45000, at: day.getTime() + 3600e3, cat: 'meetups' }]);
    return TR.notifyPlan(items, { cap: 6 }, Date.now()).map((x) => x.id);
  });
  check(capped.length === 6 && capped.includes(45000), 'the daily cap counts meet-up reminders too (ranked above the countdown)', capped);
  await p.evaluate(() => TR.go('learn'));
  await p.evaluate(() => (window.__lnl.localNotificationActionPerformed || []).forEach((f) => f({ actionId: 'tap', notification: { id: 45000, extra: { route: 'local', cat: 'meetups', meetup: 'm3' } } })));
  await p.waitForFunction(() => TR.S.view === 'local');
  check(true, 'tapping the reminder opens Near you');
  await p.context().close();
  // nativePush on, meet-ups off: no Meet-ups category in Me
  p = await mk({ config: PUSH(CONFIG), init: { fn: NATIVE }, opts: { noNotices: true } });
  await p.goto(URL + '#me'); await ME.openMeFor(p, '#nt-me', { inner: true }); await p.waitForSelector('#nt-me');
  check(!/Meet-ups/.test(await p.locator('#nt-me').innerText()) && await p.locator('input[data-ntcat="meetups"]').count() === 0, 'meet-ups off: no Meet-ups category in Me');
  await p.context().close();

  /* ---------- 6. The admin console ---------- */
  const asUser = (uid) => { DB.sessions[uid] = true; return { fn: (x) => { window.__uid = x.uid; window.__email = x.email; }, arg: { uid, email: user(uid).email } }; };
  async function act(p, sel, { reason, fields = {} } = {}) {
    await p.click(sel);
    await p.waitForSelector('#dlg[open]');
    for (const [k, val] of Object.entries(fields)) await p.locator('#dlg-' + k).fill(String(val));
    if (reason) await p.fill('#dlg-reason', reason);
    const enabled = !(await p.locator('#dlg-ok').isDisabled());
    if (enabled) await p.click('#dlg-ok'); else await p.click('#dlg-cancel');
    await p.waitForFunction(() => !document.querySelector('#dlg') || !document.querySelector('#dlg').open);
    await p.waitForTimeout(200);
    return { enabled };
  }
  const audits = (a) => DB.audit.filter((x) => x.action === a);
  const card = (p, id) => p.locator(`article[data-meetup="${id}"]`);
  const tabs = async (p) => p.locator('.anav [data-tab]').evaluateAll((n) => n.map((x) => x.dataset.tab));
  const ids = (p) => p.locator('#mu-list article').evaluateAll((n) => n.map((x) => x.dataset.meetup));

  p = await mk({ save: null, config: ACCOUNTS(CONFIG), stub: ADMIN_STUB, init: asUser('u-mod'), width: 1280 });
  await p.goto(URL + 'admin/');
  await p.waitForSelector('.anav');
  check(!(await tabs(p)).includes('meetups'), 'flag off: no Meet-ups tab in the console');
  await p.context().close();

  p = await mk({ save: null, config: ON(ACCOUNTS(CONFIG)), stub: ADMIN_STUB, init: asUser('u-mod'), width: 1280 });
  await p.goto(URL + 'admin/');
  await p.waitForSelector('.anav');
  check((await tabs(p)).includes('meetups'), 'moderator: the Meet-ups tab');
  await p.click('[data-tab="meetups"]');
  await p.waitForSelector('#mu-list');
  check((await ids(p)).join() === 'q1', 'waiting for approval: the new organiser\'s first meet-up');
  let c = await card(p, 'q1').innerText();
  check(/Waiting for approval/.test(c) && /Overdue by 6 h/.test(c) && /Nell/.test(c) && /20 day\(s\) old/.test(c) && /3 Road stop/.test(c) && /a new organiser/.test(c) && /Library: Testville Library, Testville/.test(c), 'the card: SLA overdue, the organiser panel, the place', c.slice(0, 600));
  check(await card(p, 'q1').locator('a[href^="https://www.openstreetmap.org/search?query="]').count() === 1, 'a map search link (words only)');
  let d = await act(p, 'article[data-meetup="q1"] [data-act="mu-approve"]', {});
  check(!d.enabled && !audits('approve_meetup').length, 'approve needs a reason');
  await act(p, 'article[data-meetup="q1"] [data-act="mu-approve"]', { reason: 'Public library in daylight (test)' });
  await p.waitForSelector('#mu-none');
  check(DB.meetups[0].approval === 'approved' && audits('approve_meetup').length === 1 && audits('approve_meetup')[0].reason === 'Public library in daylight (test)', 'approved, with the reason in the audit log');
  check(/Approved/.test(await p.textContent('#amsg')), 'approved: confirmed');
  // Reported
  await p.selectOption('#mu-view', 'reported');
  await p.waitForSelector('article[data-meetup="q2"]');
  c = await card(p, 'q2').innerText();
  check(/Priority/.test(c) && /Due in 22 h/.test(c) && /2 open report\(s\): Home address, Something else/.test(c) && /0 yes, 1 no/.test(c) && /3 of 6 going, 2 waiting/.test(c) && /Word filter/.test(c), 'reported: priority, the SLA from the oldest report, reasons, check-ins, counts', c.slice(0, 700));
  check(!/Olive|Gus|Dot/.test(await p.textContent('#mu-list')), 'never attendees\' names');
  await act(p, 'article[data-meetup="q2"] [data-act="mu-hide"]', { reason: 'Checking the reports (test)' });
  await p.waitForSelector('article[data-meetup="q2"] [data-act="mu-hide"][data-hidden="false"]');
  check(DB.meetups[1].hidden === true && audits('hide_meetup').length === 1, 'hide: audited, and the button becomes "Show again"');
  await act(p, 'article[data-meetup="q2"] [data-act="mu-warn"]', { reason: 'Venue next to houses (test)' });
  check(DB.sanctions.some((s) => s.user === 'u-bea' && s.kind === 'warning') && audits('sanction_warning').length === 1, 'warn the organiser: a sanction with the reason, audited');
  await act(p, 'article[data-meetup="q2"] [data-act="mu-suspend"]', { reason: 'Second report about the venue (test)', fields: { days: 14 } });
  check(DB.sanctions.some((s) => s.user === 'u-bea' && s.kind === 'suspension' && s.days === 14) && audits('sanction_suspension').length === 1, 'suspend the organiser for the days chosen, audited');
  await act(p, 'article[data-meetup="q2"] [data-act="mu-cancel"]', { reason: 'Unsafe venue (test)' });
  check(DB.meetups[1].status === 'cancelled' && DB.meetups[1].cancelled_by === 'moderator' && audits('cancel_meetup').length === 1, 'cancel: audited');
  await axe(p, 'admin Meet-ups tab (reported)');
  // Recently cancelled
  await p.selectOption('#mu-view', 'cancelled');
  await p.waitForSelector('article[data-meetup="q3"]');
  c = await card(p, 'q3').innerText();
  check(/Cancelled by organiser/.test(c) && /Sorry, I am unwell/.test(c) && await card(p, 'q3').locator('[data-act="mu-approve"], [data-act="mu-cancel"]').count() === 0, 'recently cancelled: who cancelled and their note; no approve or cancel');
  check((await ids(p)).includes('q2'), 'the moderator\'s cancellation is in the list too');
  // The server's refusal is shown
  const direct = await p.evaluate(async () => (await window.TRAdmin.API.rpc('admin_meetup_decision', { p_meetup: 'q1', p_decision: 'approve', p_reason: 'Again (test)' })).error.code);
  check(direct === 'already_closed', 'approving twice: refused by the server', direct);
  await p.context().close();

  check(!errs.some((e) => /PAGEERR|CONSOLE/.test(e)), 'no page errors');
  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('meetups: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
