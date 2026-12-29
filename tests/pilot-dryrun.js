/* The pilot dry run (docs/pilot-dryrun.md; step D of the pilot checklist): before real households join the closed
   pilot, pretend households play the whole four weeks through, with the pilot's switches on, and the numbers the
   research plan relies on are checked against what they did.

   The pilot preset: pilot, analytics, cats and rescue on, accounts on (a stand-in service), everything else as shipped
   (sim2, art2, lessonClips, meGroups, soundEngine). The German participant's phone also has German in `locales`.
   Every outside service is a stand-in in this file: the accounts service (TRCloud, kept in Node with the rules of
   0018_pilot.sql in small), the first-party usage statistics store (analytics_ingest), the admin database functions
   (admin_pilot_report as a port of its SQL, so the Pilot tab shows what the database would work out from the stand-in
   data) and the browser's notifications. Each phone has its own browser context with its clock pinned
   (page.clock) to a Monday in January 2027; a visit on day N sets the phone's clock to that day and reloads.

   Households (all @example.test):
   a  solo puppy owner who finishes everything: invite link on a fresh phone, straight into the first run, lessons (the
      first with its draft clip, a stand-in), the games, the realistic puppy trial over its key days, the three test
      parts, the certificate and the share card, feedback with and without a picture, visits on days 0 to 28;
   b  a couple on one code that adds 2 accounts: b1 carries on all month (lessons, trial, no test); b2 drops off
      after day 5;
   c  kitten course (cats), with the live kitten trial's reminders (notification stand-in); the "What kind of cat?"
      quiz left until day 7 (the funnel still counts the start of the course);
   d  rescue course (rescue), chosen after joining from the link (the page reloads: what waits for the usage answer
      must survive it), with the First week plan, the adult-dog trial and a "Puppy remembers" round;
   e  says "No thanks" to usage statistics: the report still counts them, usage statistics never see them;
   f  a phone at 320 px with reduced motion, driven by the keyboard, with "describe the puppy" on;
   g  German-language participant (browser in German, German in locales).
   Then the admin Pilot tab (and its CSV) is checked against the numbers worked out from the scripts above, and the
   usage statistics against the research plan's measures (day-1 and day-7 return, funnel, test pass, feedback).
   Run with: NODE_PATH=$(npm root -g) node tests/pilot-dryrun.js   (SHOTS=/some/folder saves screenshots there;
   DRYRUN_ONLY=a,e runs only those households, and skips the totals) */
const { chromium } = require('playwright');
const { until: waitUntil } = require('./lib/until');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ME = require('./lib/me');
const playSimQuickTrial = require('./lib/sim');
const ROOT = path.join(__dirname, '..', 'www');
const CLIPS = path.join(__dirname, 'fixtures', 'lesson-clips');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'pilot-dryrun');
fs.mkdirSync(SHOTS, { recursive: true });
const ONLY = (process.env.DRYRUN_ONLY || '').split(',').filter(Boolean);
const runs = (h) => !ONLY.length || ONLY.includes(h);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.vtt': 'text/vtt', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const SUPA = 'https://proj.supabase.co';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
/* The pilot preset (pilot/README.md "App set-up"): pilot and analytics on, the kitten and rescue groups' flags on,
   accounts on; posthogKey, askUrl and launchMode as shipped. */
const PRESET = (c, { locales } = {}) => {
  let out = c.replace('pilot: false', 'pilot: true').replace('analytics: false', 'analytics: true').replace('cats: false', 'cats: true').replace('rescue: false', 'rescue: true')
    .replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
  if (locales) out = out.replace(/locales: \[[^\]]*\]/, 'locales: ' + JSON.stringify(locales));
  return out;
};
for (const k of ['pilot: false', 'analytics: false', 'cats: false', 'rescue: false', 'supabaseUrl: ""', 'supabaseAnonKey: ""', 'locales: [']) if (!CONFIG.includes(k)) throw new Error('config.js no longer has ' + k);
const CLOUD = fs.readFileSync(path.join(ROOT, 'js', 'cloud.js'), 'utf8');
const MSG = Object.fromEntries([...CLOUD.slice(CLOUD.indexOf('var MESSAGES = {')).split('\n  };')[0].matchAll(/\n\s+(\w+): ?"([^"]*)"/g)].map((m) => [m[1], m[2]]));
const SITE = /siteUrl: "([^"]*)"/.exec(CONFIG)[1];
const DAY = 864e5, H = 3600e3;
/* Day 0 of the pilot: Monday 11 January 2027, London (GMT, so local days are UTC days). */
const D0 = Date.parse('2027-01-11T00:00:00Z');
const at = (day, hour = 9, min = 0) => D0 + day * DAY + hour * H + min * 60e3;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

const outside = [];   /* requests to any address that is not this server or a stand-in */
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 700) : '')); else console.log('ok', m); };
const note = (m) => console.log('  ·', m);

/* ---------- The stand-in service: accounts, progress, certificates, the pilot (0018 in small) ---------- */
const BE = { now: D0, sessions: {}, progress: {}, certs: [], tries: [], feedback: [], members: [], calls: [],
  cohorts: [], codes: [], events: [], forgets: [], notes: [] };
const iso = () => new Date(BE.now).toISOString();
const ok = (x) => Object.assign({ ok: true }, x || {});
const bad = (c) => ({ ok: false, error: { code: c, message: MSG[c] || c } });
const norm = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (s) => { const o = JSON.parse(JSON.stringify(s)); if (o && o.local && typeof o.local === 'object') delete o.local.area; return o; };
function cohort(label, day) { const k = { id: crypto.randomUUID(), label, created_at: new Date(at(day, 8)).toISOString() }; BE.cohorts.push(k); return k; }
function makeCode(k, max, day) { const c = { code: Array.from(crypto.randomBytes(10), (x) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join(''), cohort: k.id, max, uses: 0, revoked: null, expires: null, created_at: new Date(at(day, 8)).toISOString() }; BE.codes.push(c); return c; }
const API = {
  session: (uid) => ok({ user: BE.sessions[uid] || null }),
  signIn: (uid, email) => (/@example\.test$/.test(email) ? ok() : bad('invalid_input')),
  verifyCode: (uid, email, c) => { if (c !== '123456') return bad('invalid_code'); BE.sessions[uid] = { id: uid, email }; return ok({ user: BE.sessions[uid] }); },
  signOut: (uid) => { delete BE.sessions[uid]; return ok(); },
  pushProgress: (uid, state) => { if (!BE.sessions[uid]) return bad('signed_out'); BE.progress[uid] = { state: clean(state), updated_at: iso() }; return ok(); },
  pullProgress: (uid) => { const r = BE.progress[uid]; return ok({ state: r ? r.state : null, updated_at: r ? r.updated_at : null }); },
  mergeOnFirstSignIn: (uid, state) => {
    if (!BE.sessions[uid]) return bad('signed_out');
    const r = BE.progress[uid];
    if (!r) { if (!state) return ok({ source: 'none', state: null, backup: false }); BE.progress[uid] = { state: clean(state), updated_at: iso() }; return ok({ source: 'local', state, backup: false }); }
    BE.progress[uid] = { state: clean(state), updated_at: iso() }; return ok({ source: 'same', state, backup: false });
  },
  issueCertificate: (uid, d) => {
    if (!BE.sessions[uid]) return bad('signed_out');
    if (!d || !String(d.first_name || '').trim()) return bad('name_required');
    const code = 'TR-' + crypto.randomBytes(3).toString('hex').toUpperCase() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    BE.certs.push({ uid, code, first_name: d.first_name, nation: d.nation, at: iso(), revoked: false });
    return ok({ code, link: 'http://localhost/verify.html?code=' + code });
  },
  pilotJoin: (uid, code) => {
    if (!BE.sessions[uid]) return bad('signed_out');
    if (BE.tries.filter((t) => t.uid === uid && t.at > BE.now - H).length >= 10) return bad('pilot_too_many_tries');
    const c = BE.codes.find((x) => x.code === norm(code)), m = BE.members.find((x) => x.uid === uid);
    const usable = c && !c.revoked && (!c.expires || c.expires > BE.now) && (c.max == null || c.uses < c.max);
    if (!c || (!usable && !(m && m.cohort === c.cohort))) { BE.tries.push({ uid, at: BE.now }); return bad('pilot_code_invalid'); }
    const label = BE.cohorts.find((k) => k.id === c.cohort).label;
    if (m) return m.cohort === c.cohort ? ok({ cohort: label, joined_at: m.at, already: true }) : bad('pilot_already_joined');
    BE.members.push({ uid, cohort: c.cohort, at: iso() }); c.uses++;
    return ok({ cohort: label, joined_at: iso(), already: false });
  },
  pilotMe: (uid) => { const m = BE.members.find((x) => x.uid === uid); return ok({ cohort: m ? { label: BE.cohorts.find((k) => k.id === m.cohort).label, joined_at: m.at } : null }); },
  pilotLeave: (uid) => { BE.members = BE.members.filter((x) => x.uid !== uid); return ok(); },
  pilotSendFeedback: (uid, it) => {
    if (!BE.sessions[uid]) return bad('signed_out');
    if (!it || !UUID.test(it.id) || (!it.what && it.rating == null) || (it.image && !/^data:image\/(jpeg|png|webp);base64,/.test(it.image))) return bad('invalid_input');
    if (!BE.feedback.some((f) => f.uid === uid && f.client === it.id)) {
      const m = BE.members.find((x) => x.uid === uid);
      BE.feedback.push({ id: crypto.randomUUID(), uid, client: it.id, cohort: m ? m.cohort : null, what: it.what, rating: it.rating == null ? null : it.rating, context: it.context, image: it.image || null, created_at: iso() });
    }
    return ok({ id: 'f-' + BE.feedback.length });
  }
};
/* The browser half: TRCloud with every call going to API above (as tests/pilot.js does). */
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
    pushProgress: function (s) { return u ? call("pushProgress")(s) : okP(); }, pullProgress: call("pullProgress"),
    mergeOnFirstSignIn: call("mergeOnFirstSignIn"), issueCertificate: call("issueCertificate"),
    listHousehold: function () { return okP({ household: null }); },
    getProfile: function () { return okP({ profile: null }); }, saveProfile: function () { return okP(); },
    listMeetups: function () { return okP({ meetups: [] }); }, listEntitlements: function () { return okP({ items: [] }); },
    exportMyData: function () { return okP({ data: {} }); },
    pilotJoin: call("pilotJoin"), pilotMe: call("pilotMe"), pilotLeave: call("pilotLeave"), pilotSendFeedback: call("pilotSendFeedback")
  };
})();`;

/* ---------- admin_pilot_report(), worked out from the stand-in data as 0018_pilot.sql does ---------- */
const truthy = (v) => !(v === false || v === null || v === 0 || v === undefined);
function memberRow(m) {
  const p = BE.progress[m.uid], s = p ? p.state : null, g = (o, ...ks) => ks.reduce((x, k) => (x == null ? undefined : x[k]), o);
  const ld = g(s, 'learn', 'done'), rd = g(s, 'road', 'done'), str = (v) => (v == null ? null : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const simPhase = str(g(s, 'sim', 'phase'));
  return {
    synced: !!p,
    /* 0044_pilot_report_kitten.sql: the kitten course's trials (cat.trial, cat.ksim) count as started too */
    trial_started: ['running', 'done'].includes(str(g(s, 'trial', 'status'))) || str(g(s, 'road', 'trialDone')) === 'true' || (simPhase != null && simPhase !== 'idle')
      || ['running', 'done'].includes(str(g(s, 'cat', 'trial', 'status'))) || (str(g(s, 'cat', 'ksim', 'phase')) != null && str(g(s, 'cat', 'ksim', 'phase')) !== 'idle'),
    trial_done: str(g(s, 'road', 'trialDone')) === 'true' || str(g(s, 'trial', 'status')) === 'done',
    lessons: ld && typeof ld === 'object' && !Array.isArray(ld) ? Object.values(ld).filter(truthy).length : 0,
    test_passed: ['mc', 'hz', 'rd'].every((k) => str(g(s, 'test', k, 'passed')) === 'true'),
    certificate: BE.certs.some((c) => c.uid === m.uid && !c.revoked),
    last_stop: rd && typeof rd === 'object' && !Array.isArray(rd) ? Math.max(0, ...Object.entries(rd).filter(([k, v]) => /\d+$/.test(k) && truthy(v)).map(([k]) => +/(\d+)$/.exec(k)[1])) : 0
  };
}
const weekStart = (ms) => { const d = new Date(ms); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.getTime(); };
const avg = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);
function adminReport() {
  const now = BE.now, mem = BE.members.map((m) => Object.assign({ cohort: m.cohort, joined: Date.parse(m.at) }, memberRow(m)));
  const fbOf = (id) => BE.feedback.filter((f) => f.cohort === id), rated = (fs) => fs.filter((f) => f.rating != null);
  const ev7 = BE.events.filter((e) => e.day > isoDay(now - 7 * DAY));
  return {
    generated_at: new Date(now).toISOString(),
    cohorts: BE.cohorts.map((k) => {
      const ms = mem.filter((m) => m.cohort === k.id), n = (f) => ms.filter(f).length, fb = fbOf(k.id), codes = BE.codes.filter((c) => c.cohort === k.id);
      return { id: k.id, label: k.label, created_at: k.created_at, joined: ms.length, joined_7_days: n((m) => m.joined > now - 7 * DAY), with_progress: n((m) => m.synced),
        trial_started: n((m) => m.trial_started), trial_finished: n((m) => m.trial_done), lesson_any: n((m) => m.lessons > 0), lessons_all: n((m) => m.lessons >= 12),
        test_passed: n((m) => m.test_passed), certificate: n((m) => m.certificate), last_stop: Array.from({ length: 11 }, (_, s) => n((m) => m.last_stop === s)),
        feedback: fb.length, avg_rating: avg(rated(fb).map((f) => f.rating)), rated: rated(fb).length, feedback_7_days: fb.filter((f) => Date.parse(f.created_at) > now - 7 * DAY).length,
        codes: codes.length, codes_open: codes.filter((c) => !c.revoked && (!c.expires || c.expires > now) && (c.max == null || c.uses < c.max)).length,
        weeks: Array.from({ length: 8 }, (_, i) => { const w = weekStart(now) - (7 - i) * 7 * DAY, inW = (t) => weekStart(Date.parse(t)) === w; const wf = fb.filter((f) => inW(f.created_at));
          return { week: new Date(w).toISOString(), joined: BE.members.filter((m) => m.cohort === k.id && inW(m.at)).length, feedback: wf.length, avg_rating: avg(rated(wf).map((f) => f.rating)) }; }) };
    }),
    no_cohort_feedback: { feedback: fbOf(null).length, avg_rating: avg(rated(fbOf(null)).map((f) => f.rating)), feedback_7_days: fbOf(null).filter((f) => Date.parse(f.created_at) > now - 7 * DAY).length },
    usage_7_days: { installs: new Set(ev7.map((e) => e.install)).size, joined: new Set(ev7.filter((e) => e.name === 'pilot_joined').map((e) => e.install)).size,
      feedback_opened: ev7.filter((e) => e.name === 'pilot_feedback_opened').length, feedback_sent: ev7.filter((e) => e.name === 'pilot_feedback_sent').length }
  };
}
/* The Insights funnel's "started the course" step for one install's events (0047_insights_first_stop.sql): finished
   stop 1, or both of its lessons (1 and 2), so the chooser quiz on stop 1 may be left for later. */
const startedCourse = (evs) => evs.some((e) => e.name === 'stop_completed' && e.props.stop === 1)
  || [1, 2].every((n) => evs.some((e) => e.name === 'lesson_completed' && e.props.lesson === n));
/* The usage statistics measures of admin_insights() (0014_analytics.sql, 0047) the research plan uses. */
function insights(from, to) {
  const today = isoDay(BE.now), inR = BE.events.filter((e) => e.day >= from && e.day <= to);
  const installs = (name, k, v) => new Set(inR.filter((e) => e.name === name && (k == null || String(e.props[k]) === v)).map((e) => e.install)).size;
  const d0 = {}; for (const e of inR) if (e.name === 'app_opened' && e.props.days === 0) d0[e.install] = d0[e.install] && d0[e.install] < e.day ? d0[e.install] : e.day;
  const back = (i, d) => BE.events.some((e) => e.install === i && e.name === 'app_opened' && e.props.days === d);
  const minus = (d, n) => isoDay(Date.parse(d + 'T00:00:00Z') - n * DAY);
  const c = Object.entries(d0);
  const pct = (xs, p) => { if (!xs.length) return null; const s = xs.slice().sort((a, b) => a - b), i = (s.length - 1) * p, lo = Math.floor(i); return Math.round(s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo)); };
  const secs = inR.filter((e) => e.name === 'onboarding_first_action').map((e) => e.props.seconds);
  return {
    installs: new Set(inR.map((e) => e.install)).size,
    funnel: { onboarding: installs('onboarding_start'), first_stop: [...new Set(inR.map((e) => e.install))].filter((i) => startedCourse(inR.filter((e) => e.install === i))).length, lesson: installs('lesson_completed'), test: installs('test_passed'), trial: installs('trial_finished'), certificate: installs('certificate_earned') },
    first_action: { installs: new Set(inR.filter((e) => e.name === 'onboarding_first_action').map((e) => e.install)).size, median: pct(secs, 0.5), p75: pct(secs, 0.75) },
    retention: { cohort: c.length, d1_eligible: c.filter(([, d]) => d <= minus(today, 1)).length, d1: c.filter(([i, d]) => d <= minus(today, 1) && back(i, 1)).length,
      d7_eligible: c.filter(([, d]) => d <= minus(today, 7)).length, d7: c.filter(([i, d]) => d <= minus(today, 7) && back(i, 7)).length,
      d1_7: c.filter(([i, d]) => d <= minus(today, 7) && [1, 2, 3, 4, 5, 6, 7].some((n) => back(i, n))).length },
    tests: ['test_theory_done', 'test_hazard_done', 'test_reading_done'].map((n) => ({ ev: n, done: inR.filter((e) => e.name === n).length, passed: inR.filter((e) => e.name === n && e.props.passed === true).length }))
  };
}
function adminRpc(name, auth, args) {
  const tok = String(auth || '').replace(/^Bearer /, '');
  if (tok !== 'tok-admin') return { status: 401, body: { code: '42501', message: 'permission denied' } };
  if (name === 'my_admin_role') return { status: 200, body: 'admin' };
  if (name === 'admin_dashboard') return { status: 200, body: { signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: {} } };
  if (name === 'admin_pilot_report') return { status: 200, body: adminReport() };
  if (name === 'admin_pilot_codes') return { status: 200, body: BE.codes.map((c) => ({ code: c.code, cohort_id: c.cohort, cohort: BE.cohorts.find((k) => k.id === c.cohort).label, max_uses: c.max, uses: c.uses, expires_at: null, revoked_at: c.revoked, created_at: c.created_at })) };
  if (name === 'admin_pilot_feedback') return { status: 200, body: BE.feedback.filter((f) => !args.p_cohort || f.cohort === args.p_cohort).slice().reverse().slice(0, args.p_limit || 50)
    .map((f) => ({ id: f.id, created_at: f.created_at, cohort_id: f.cohort, cohort: (BE.cohorts.find((k) => k.id === f.cohort) || {}).label || null, what: f.what, rating: f.rating, context: f.context, has_picture: !!f.image })) };
  if (name === 'admin_pilot_feedback_picture') { const f = BE.feedback.find((x) => x.id === args.p_id); return f && f.image ? { status: 200, body: f.image } : { status: 400, body: { code: 'P0001', message: 'not_found' } }; }
  if (name === 'admin_pilot_export') { BE.exports = (BE.exports || []).concat([args]); return { status: 200, body: null }; }
  return { status: 200, body: [] };
}

const PUPPY = cohort('Pilot puppy', 0), KITTEN = cohort('Pilot kitten', 0), RESCUE = cohort('Pilot rescue', 0);
const CODE = { a: makeCode(PUPPY, 1, 0), b: makeCode(PUPPY, 2, 0), e: makeCode(PUPPY, 1, 0), f: makeCode(PUPPY, 1, 0), g: makeCode(PUPPY, 1, 0), spare: makeCode(PUPPY, 1, 0), c: makeCode(KITTEN, 1, 0), d: makeCode(RESCUE, 1, 0) };
/* ---------- What a person does (the same buttons a person presses) ---------- */
const PIC_PNG = (p) => p.evaluate(() => { const c = document.createElement('canvas'); c.width = 1170; c.height = 2532; const g = c.getContext('2d'); g.fillStyle = '#1B7A4B'; g.fillRect(0, 0, 1170, 2532); g.fillStyle = '#fff'; g.fillRect(80, 300, 900, 500); return c.toDataURL('image/png').split(',')[1]; });
/* The repeated steps (lesson cards, game rounds, test questions) click through a locator, which
   tests/lib/a11y-hook.js does not wrap: under tests/a11y.js the course screens are scanned by tests/a11y.js itself, and
   this suite's scans go to what it adds (see phone(): the invite page, the feedback dialog, Me's pilot card, the
   Pilot tab, at 320 px and in German). Clicking is the same either way. */
const tap = (ph, sel, o) => ph.p.locator(sel).first().click(o);
const J = {
  /* Opens an invite link on a phone that has never had the app, presses "Sign in to join", signs in with the emailed
     code and lands in the group, then straight on to the first run's course choice (docs/pilot-dryrun.md, issue 2). */
  async joinByLink(T, ph, code, email, day = 0, hour = 9, { keyboard = false } = {}) {
    await T.visit(ph, day, hour, '#pilot=' + code.code.slice(0, 5) + '-' + code.code.slice(5));
    check(await T.view(ph) === 'pilot', `[${ph.id}] the invite link opens "Join the Pawprentice pilot"`);
    if (keyboard) { await ph.p.focus('[data-act="pilotwant"]'); await ph.p.keyboard.press('Enter'); } else await ph.p.click('[data-act="pilotwant"]');
    await J.signIn(T, ph, email);
    await T.until(ph, (u) => TR.S.view === 'track' && !!document.querySelector('button[data-course]'), ph.id);
    const st = await ph.p.evaluate(() => ({ view: TR.S.view, done: TR.S.onboard.done, joined: JSON.parse(localStorage.getItem('trialrun.pilot.v1') || '{}').joined }));
    check(BE.members.some((m) => m.uid === ph.id) && st.view === 'track' && !st.done && st.joined,
      `[${ph.id}] after joining from the link on a new phone, the first run starts at "Which course?" (the group kept)`, st);
  },
  async signIn(T, ph, email) {
    if (await T.view(ph) !== 'me') await T.go(ph, 'me');
    await ME.openMeFor(ph.p, '#acct-email');
    await ph.p.fill('#acct-email', email); await ph.p.click('[data-act="asend"]');
    await ph.p.waitForSelector('#acct-code'); await ph.p.fill('#acct-code', '123456'); await ph.p.click('[data-act="acode"]');
    await T.until(ph, () => !!(window.TRCloud && TRCloud.user()));
  },
  /* The first run, from wherever the person is: the Road's "Meet your puppy" card, the course choice, then Meet (name
     and look) and About you as shipped (onboarding2; name, then look, with it switched off) and the first wee.
     course: puppy, rescue or cat. */
  async firstRun(T, ph, { course = 'puppy', name = 'Biscuit', keyboard = false } = {}) {
    const press = async (sel) => { if (keyboard) { await ph.p.focus(sel); await ph.p.keyboard.press('Enter'); } else await ph.p.click(sel); };
    if (!['intro', 'track'].includes(await T.view(ph))) await press('#view [data-act="intro"]');
    if (await T.view(ph) === 'track') {
      await press(`button[data-course="${course}"]`);
      if (course !== 'puppy') await ph.p.waitForFunction((c) => window.TR && TR.ready && (c === 'cat' ? !!TR.catMode : !!TR.rescueMode), course, { timeout: 20000 });
    }
    await T.until(ph, () => TR.S.view === 'intro' && !!document.querySelector('#ob2-pup, #ob-name, [data-act="obname"]'));
    if (await ph.p.locator('#ob2-pup').count()) {
      /* the first run as shipped (onboarding2, docs/onboarding2.md): Meet (name and look), About you (both optional) */
      await ph.p.fill('#ob2-name', name);
      await press('[data-ob2look="0"]');
      await press('[data-act="ob2next"]');
      await ph.p.waitForSelector('[data-act="ob2youskip"]');
      await press('[data-act="ob2next"]');
    } else {
      await ph.p.fill('#ob-name', name);
      await press('[data-act="obname"]');
      await press('#view .look >> nth=0');
    }
    await press('[data-act="obdoor"]');
    await press('[data-act="obdone"]');
    await T.until(ph, () => TR.S.view === 'road' && TR.S.onboard.done);
  },
  async consent(T, ph, yes) {
    await ph.p.waitForSelector('#an-ask');
    await ph.p.click(`#an-ask [data-act="${yes ? 'anyes' : 'anno'}"]`);
    await T.until(ph, () => !document.querySelector('#an-ask'));
  },
  async chooseDog(T, ph) {
    await T.go(ph, 'match');
    for (const a of [1, 1, 1, 0, 1, 0, 0]) await tap(ph, `button[data-ans="${a}"]`);
    await tap(ph, '#view button[data-pick] >> nth=0');
  },
  /* Lessons n..m as card decks: each card read, the thing to try done right, the check question answered. */
  async lessons(T, ph, ns, { clip = false } = {}) {
    for (const n of ns) {
      await T.go(ph, 'learn');
      await tap(ph, `button[data-lesson="${n}"]`);
      if (clip) {
        /* the draft lesson clip on the first card (lessonClips, the stand-in clip served for this phone): watched to its end */
        await tap(ph, '#dcard .lclip-play');
        await ph.p.waitForSelector('#dcard .lclip video');
        await T.until(ph, () => { const v = document.querySelector('#dcard .lclip video'); if (v && v.paused && !v.ended) v.play().catch(() => {}); return v && v.ended; });
      }
      const info = await ph.p.evaluate((n) => ({ d: TR.deck(n).map((c) => c.k), T: TR.TRY[n], a: TR.checkQ(n).a }), n);
      for (const k of info.d) {
        if (k === 'try') {
          const X = info.T;
          if (X.kind === 'sort') for (let i = 0; i < X.items.length; i++) await tap(ph, `button[data-sort="${i}:${X.items[i][1]}"]`);
          if (X.kind === 'feel') for (let i = 0; i < X.items.length; i++) await tap(ph, `button[data-feel="${i}:${X.items[i][2]}"]`);
          if (X.kind === 'spot') for (let i = 0; i < X.items.length; i++) if (X.items[i][1]) await tap(ph, `button[data-spot="${i}"]`);
          if (X.kind === 'order') for (let i = 0; i < X.items.length; i++) await tap(ph, `button[data-ord="${i}"]`);
          else await tap(ph, 'button[data-act="trycheck"]');
        }
        if (k === 'check') await tap(ph, `button[data-lq="${info.a}"]`);
        await tap(ph, 'button[data-act="lnext"]');
      }
      await T.until(ph, (n) => !!TR.S.learn.done[n], n);
      await tap(ph, 'button[data-act="lclose"]');
    }
  },
  /* The puppy course's games (realistic puppy game days): Spot the dodgy advert, Safe to eat?, Catch the sit and A
     short walk (from the Puppy tab, as practice), and "This is where I live" on stop 7. */
  async games(T, ph) {
    await T.go(ph, 'learn'); await tap(ph, 'button[data-lesson="ad"]');
    const flags = await ph.p.evaluate(() => (TR.AD || []).map((l) => !!l.flag));
    const n = await ph.p.locator('button[data-adline]').count();
    for (let i = 0; i < n; i++) if (!flags.length || flags[i]) await tap(ph, `button[data-adline="${i}"]`);
    await tap(ph, 'button[data-act="adcheck"]'); await tap(ph, 'button[data-act="lclose"]');
    await tap(ph, 'button[data-lesson="snack"]');
    for (let i = 0; i < 10; i++) { const safe = await ph.p.evaluate(() => TR.SNACKS[TR.S.snack.order[TR.S.snack.i]].safe); await tap(ph, `button[data-snack="${safe ? 1 : 0}"]`); await tap(ph, 'button[data-act="snacknext"]'); }
    await tap(ph, 'button[data-act="lclose"]');
    await T.go(ph, 'road'); await tap(ph, 'button[data-stop="5"]'); await tap(ph, '#view [data-act="gamewalk"]');
    await tap(ph, 'button[data-act="walkgo"]');
    for (let k = 0; k < 6; k++) {
      await ph.p.waitForFunction((k) => TR.S.trial.walk && TR.S.trial.walk.i === k && !TR.S.trial.walk.answered, k);
      const good = await ph.p.evaluate(() => TR.WALK[TR.S.trial.walk.cues[TR.S.trial.walk.i]].good);
      await tap(ph, `button[data-call="${good}"]`);
      if (k < 5 && await ph.p.locator('button[data-act="walknext"]').count()) await tap(ph, 'button[data-act="walknext"]');
    }
    await ph.p.waitForFunction(() => TR.S.trial.walk && TR.S.trial.walk.phase === 'done');
    await tap(ph, 'button[data-act="walkdone"]');
    await T.go(ph, 'road'); await tap(ph, 'button[data-stop="5"]'); await tap(ph, '#view [data-act="gamesit"]');
    for (let r = 0; r < 3; r++) { await tap(ph, 'button[data-act="trgo"]'); await ph.p.waitForFunction(() => TR.S.trial.tr && TR.S.trial.tr.phase === 'sit', null, { timeout: 15000 }); await tap(ph, 'button[data-act="mark"]'); }
    await tap(ph, 'button[data-act="trdone"]');
    await T.go(ph, 'road'); await tap(ph, 'button[data-stop="7"]'); await tap(ph, '#view button[data-act="place"]');
  },
  /* The three test parts, passed (wrong answers: how many theory questions to get wrong on purpose). */
  async theory(T, ph, { wrong = 0 } = {}) {
    await T.go(ph, 'test');
    await tap(ph, 'button[data-act="mcstart"]');
    const n = await ph.p.evaluate(() => TR.S.test.mc.qs.length);
    for (let i = 0; i < n; i++) { const a = await ph.p.evaluate(() => TR.bankQ(TR.S.test.mc.qs[TR.S.test.mc.i].id).a); await tap(ph, `button[data-tq="${i < wrong ? (a + 1) % 4 : a}"]`); }
    await T.until(ph, () => TR.S.test.mc.status === 'done');
  },
  async hazards(T, ph) {
    await T.go(ph, 'test');
    await tap(ph, 'button[data-act="hzstart"]');
    const ids = await ph.p.evaluate(() => TR.OBJECTS.filter((o) => o.hz).map((o) => o.id));
    for (const id of ids) await tap(ph, `button[data-obj="${id}"]`);
    await T.until(ph, () => TR.S.test.hz.status === 'done');
  },
  async reading(T, ph) {
    await T.go(ph, 'test');
    await tap(ph, 'button[data-act="rdstart"]');
    for (let c = 0; c < 3; c++) {
      await ph.p.waitForFunction((c) => { const rd = TR.S.test.rd; return rd.clip === c && rd.status === 'run' && rd.frame >= TR.CLIPS[c].first; }, c, { timeout: 30000 });
      await tap(ph, 'button[data-act="rdstep"]');
      await tap(ph, 'button[data-act="rdnext"]');
    }
    await T.until(ph, () => TR.S.test.rd.status === 'done');
  },
  /* "Send feedback" from the top bar: the text, a rating, optionally a picture; checked, then sent. */
  async feedback(T, ph, { what, rating, picture = false, from = 'top' }) {
    await ph.p.click(from === 'top' ? '.pfb-top' : '#me-pilot [data-act="pfbopen"]');
    await ph.p.waitForSelector('#pilot-fb[open] #pfb-what');
    if (what) await ph.p.fill('#pfb-what', what);
    if (rating) await ph.p.check(`input[name="pfb-rating"][value="${rating}"]`, { force: true });
    if (picture) {
      await ph.p.setInputFiles('#pfb-file', { name: 'screenshot.png', mimeType: 'image/png', buffer: Buffer.from(await PIC_PNG(ph.p), 'base64') });
      await ph.p.waitForSelector('#pilot-fb .pfb-thumb');
    }
    await ph.p.click('[data-act="pfbreview"]');
    await ph.p.waitForSelector('#pfb-sum');
    await ph.p.click('[data-act="pfbsend"]');
    await T.until(ph, () => !!document.querySelector('#pilot-fb [role="status"]'));
    const said = await T.text(ph, '#pilot-fb');
    await ph.p.click('[data-act="pfbclose"]');
    return said;
  },
  async catGame(T, ph, id) {
    await ph.p.evaluate((id) => TR.catGameStart(id), id);
    for (let i = 0; i < 20 && await ph.p.evaluate(() => { const g = TR.S.cat.g; return TR.S.view === 'cgame' && g.i < TR.CAT_GAMES[g.id].steps.length; }); i++) {
      const st = await ph.p.evaluate(() => { const g = TR.S.cat.g, s = TR.CAT_GAMES[g.id].steps[g.i]; return s.kind === 'spot' ? { spots: s.spots.map((x) => !!x.good) } : { good: s.opts.findIndex((x) => x.good) }; });
      if (st.spots) { for (let k = 0; k < st.spots.length; k++) if (st.spots[k]) await tap(ph, `[data-kspot="${k}"]`); await tap(ph, '[data-act="kgcheck"]'); }
      else await tap(ph, `[data-kgo="${st.good}"]`);
      await tap(ph, '[data-act="kgnext"]');
    }
  },
  async rescueWeek(T, ph) {
    await T.go(ph, 'learn'); await tap(ph, '#rweek-card [data-act="rweekgo"]');
    const n = await ph.p.evaluate(() => TR.RESCUE_WEEK.length);
    for (let i = 0; i < n; i++) {
      const st = await ph.p.evaluate(() => { const s = TR.RESCUE_WEEK[TR.S.rweek.i]; return { kind: s.kind, n: s.kind === 'order' ? s.items.length : s.opts.length, good: s.kind === 'order' ? -1 : s.opts.findIndex((x) => x.good) }; });
      if (st.kind === 'order') for (let k = 0; k < st.n; k++) await tap(ph, `[data-rword="${k}"]`); else await tap(ph, `[data-rwpick="${st.good}"]`);
      await tap(ph, '[data-act="rweeknext"]');
    }
    await T.until(ph, () => !!(TR.S.rweek && TR.S.rweek.done));
  },
  /* Me's share card with the person's first name on it, then "Download the picture" and "Copy the link". */
  async share(T, ph, first) {
    await T.go(ph, 'me');
    await ME.openMeFor(ph.p, '#share');
    if (await ph.p.isChecked('#share-only')) await ph.p.locator('#share-only').click();
    await ph.p.fill('#share-me', first);
    await tap(ph, '#share [data-act="share"]');
    await ph.p.waitForSelector('#share-dl, #share-go');
    if (await ph.p.locator('#share-dl').count()) {
      await Promise.all([ph.p.waitForEvent('download').catch(() => null), ph.p.locator('#share-dl').click()]);
      await ph.p.locator('#share-copy').click();
    } else await ph.p.locator('#share-go').click();
    await T.until(ph, () => !!document.querySelector('#share-st') && document.querySelector('#share-st').textContent.length > 0 || !document.querySelector('#share-copy'));
  },
  /* "Puppy remembers" from Learn: every question that comes back answered right, to the end of the round. */
  async review(T, ph) {
    await T.go(ph, 'learn');
    await tap(ph, '[data-act="revgo"]');
    const n = await ph.p.evaluate(() => TR.S.rev.ids.length);
    for (let i = 0; i < n; i++) {
      const a = await ph.p.evaluate(() => { const id = TR.S.rev.ids[TR.S.rev.i], q = TR.bankQ(id); return q ? q.a : 0; });
      await tap(ph, `button[data-rq="${a}"]`); await tap(ph, '[data-act="revnext"]');
    }
    return ph.p.evaluate(() => ({ count: TR.S.rev.ids.length, right: TR.S.rev.right }));
  },
  async certificate(T, ph, name) {
    await T.go(ph, 'pass');
    await ph.p.fill('#owner-name', name);
    await ph.p.click('button[data-act="acert"]');
    await T.until(ph, () => !!(TR.S.certOnline && TR.S.certOnline.code));
  }
};
const HOUSEHOLDS = [];

/* ---------- a: solo puppy owner who finishes everything ---------- */
HOUSEHOLDS.push({ id: 'a', run: async (T) => {
  const a = await T.phone('a', { clips: true });
  /* Day 0: the welcome email's link, on a phone that has never had the app. */
  await J.joinByLink(T, a, CODE.a, 'a@example.test', 0, 19);
  check(BE.members.some((m) => m.uid === 'a' && m.cohort === PUPPY.id), '[a] the account joins the puppy group from the link');
  await J.firstRun(T, a, { course: 'puppy', name: 'Biscuit' });
  await J.consent(T, a, true);
  await J.chooseDog(T, a);
  await J.lessons(T, a, [1], { clip: true });
  await J.lessons(T, a, [2]);
  await J.feedback(T, a, { what: 'Joining from the email link worked, and the course started straight away.', rating: 4, picture: true });
  await T.flush(a);
  for (const d of [1, 2, 3, 5, 6, 7, 9, 12, 14, 21, 28]) {
    await T.visit(a, d, 8 + (d % 10));
    if (d === 1) await J.lessons(T, a, [3, 4, 5]);
    if (d === 2) { await J.lessons(T, a, [6, 7, 8]); await J.games(T, a); }
    if (d === 3) {
      /* On the first key day Alex plays in real time until the puppy needs a decision, and makes it. */
      await T.go(a, 'trial');
      const r = await playSimQuickTrial(a.p, async (where) => {
        if (where !== 'sim key day') return;
        for (let i = 0; i < 720 && !(await a.p.locator('#sim-card').count()); i++) await a.p.clock.runFor(500);
        if (await a.p.locator('#sim-card').count()) { await a.p.locator('#sim-card [data-sim-opt]').first().click(); await a.p.locator('[data-sim="choose"]').click(); await a.p.clock.runFor(200); }
      });
      check(r.status === 'done' && r.roadDone, '[a] the realistic puppy trial played over its key days, to the result', r);
    }
    if (d === 5) await J.lessons(T, a, [9, 10, 11, 12]);
    if (d === 7) { await J.theory(T, a); await J.hazards(T, a); await J.reading(T, a); }
    if (d === 9) { await J.certificate(T, a, 'Alex Example'); await J.share(T, a, 'Alex'); }
    if (d === 12) await J.feedback(T, a, { what: 'The certificate page was clear.', rating: 5 });
    await T.flush(a);
  }
  const st = await a.p.evaluate(() => ({ stops: Object.keys(TR.S.road.done).length, all: TR.allPassed(), lessons: TR.lessonsDone(), trial: TR.S.road.trialDone, cert: !!TR.S.certOnline }));
  check(st.stops === 10 && st.all && st.lessons === 12 && st.trial && st.cert, '[a] finished everything: 10 stops, 12 lessons, the trial, the three test parts and an online certificate', st);
  const ends = a.ingested.filter((e) => e.name === 'sim_session_end').map((e) => e.props.reason);
  check(ends.join() === 'dayEnd,dayEnd,dayEnd' && a.ingested.filter((e) => e.name === 'sim_session_start').length === 3 && a.ingested.some((e) => e.name === 'sim_decision' && e.props.grade),
    '[a] each key day\'s session is counted as ended (dayEnd) as well as started, and the decision Alex made is counted with its grade', ends);
  const tr = a.ingested.filter((e) => /^trial_/.test(e.name)).map((e) => e.name + ':' + e.props.mode);
  check(tr.join() === 'trial_started:sim,trial_finished:sim', '[a] the realistic puppy trial sends trial_started and trial_finished (mode sim), for the funnel\'s trial step', tr);
  await a.ctx.close();
} });

/* ---------- b: a couple on one code that adds 2 accounts; b2 drops off after day 5 ---------- */
HOUSEHOLDS.push({ id: 'b', run: async (T) => {
  /* b1 opens the site itself, does the first run, saves the puppy by signing in, then types the code from the email. */
  const b1 = await T.phone('b1');
  await T.visit(b1, 0, 18);
  await J.firstRun(T, b1, { course: 'puppy', name: 'Pepper' });
  await J.consent(T, b1, true);
  await J.signIn(T, b1, 'b1@example.test');
  await ME.openMeFor(b1.p, '#pilot-code');
  await b1.p.fill('#pilot-code', CODE.b.code.toLowerCase().slice(0, 5) + ' ' + CODE.b.code.toLowerCase().slice(5));
  await b1.p.click('#me-pilot [data-act="pilotjoin"]');
  await T.until(b1, () => !!document.querySelector('#me-pilot [data-act="pilotleave"]'));
  check(BE.members.some((m) => m.uid === 'b1' && m.cohort === PUPPY.id), '[b1] a typed code (lower case, with a space) joins the puppy group');
  await J.chooseDog(T, b1);
  await J.lessons(T, b1, [1, 2, 3, 4]);
  await T.flush(b1);
  /* b2, the partner, opens the same code's link on their own phone the same evening. */
  const b2 = await T.phone('b2', { day: 0, hour: 20 });
  await J.joinByLink(T, b2, CODE.b, 'b2@example.test', 0, 20);
  check(BE.members.filter((m) => ['b1', 'b2'].includes(m.uid)).length === 2 && CODE.b.uses === 2, '[b2] the second account joins on the same code (it adds 2)');
  await J.firstRun(T, b2, { course: 'puppy', name: 'Pepper' });
  await J.consent(T, b2, true);
  await J.chooseDog(T, b2);
  await J.lessons(T, b2, [1]);
  await T.flush(b2);
  for (const d of [1, 3, 5]) { await T.visit(b2, d, 21); if (d === 1) await J.lessons(T, b2, [2]); await T.flush(b2); }
  await b2.ctx.close();
  for (const d of [1, 4, 6, 7, 10, 14, 20, 27]) {
    await T.visit(b1, d, 18);
    if (d === 4) { await T.go(b1, 'trial'); const r = await playSimQuickTrial(b1.p); check(r.status === 'done', '[b1] the realistic puppy trial played to the result', r); }
    if (d === 6) await J.lessons(T, b1, [5, 6, 7, 8]);
    if (d === 10) { await J.lessons(T, b1, [9, 10, 11, 12]); await J.feedback(T, b1, { what: 'Lesson 9 felt long on the bus.', rating: 3 }); }
    if (d === 27) await J.feedback(T, b1, { rating: 4 });
    await T.flush(b1);
  }
  await b1.ctx.close();
} });

/* ---------- c: kitten course, with the live kitten trial's reminders ---------- */
HOUSEHOLDS.push({ id: 'c', run: async (T) => {
  const c = await T.phone('c');
  await T.visit(c, 0, 12);
  check(await T.view(c) === 'track', '[c] a new visitor is asked "Which course?" first');
  await J.firstRun(T, c, { course: 'cat', name: 'Miso' });
  await J.consent(T, c, true);
  await J.signIn(T, c, 'c@example.test');
  await ME.openMeFor(c.p, '#pilot-code');
  await c.p.fill('#pilot-code', CODE.c.code);
  await c.p.click('#me-pilot [data-act="pilotjoin"]');
  await T.until(c, () => !!document.querySelector('#me-pilot [data-act="pilotleave"]'));
  check(BE.members.some((m) => m.uid === 'c' && m.cohort === KITTEN.id), '[c] joins the kitten group');
  await J.lessons(T, c, [1, 2, 3]);
  await T.flush(c);
  /* The "What kind of cat?" quiz is left for later (it is part of stop 1, and the P-plate needs it): the Insights
     funnel still counts c as having started the course, from stop 1's two lessons (0047; docs/pilot-dryrun.md, issue 7). */
  const cI = c.ingested;
  check(!cI.some((e) => e.name === 'stop_completed' && e.props.stop === 1) && startedCourse(cI),
    '[c] lessons 1 and 2 done, the cat quiz not yet: not stop 1, but counted as having started the course', cI.filter((e) => /stop_|lesson_completed/.test(e.name)).map((e) => e.name + ':' + JSON.stringify(e.props)));
  for (const d of [1, 2]) { await T.visit(c, d, 12); await J.lessons(T, c, d === 1 ? [4, 5, 6] : [7, 8]); await J.catGame(T, c, d === 1 ? 'litter' : 'wand'); await T.flush(c); }
  /* Day 3: the 3-day live kitten trial, with browser notifications while the page is open. */
  await T.visit(c, 3, 7, '#trial');
  await T.go(c, 'trial');
  await c.p.click('button[data-mode="live"]'); await c.p.click('button[data-days="3"]'); await c.p.click('button[data-act="tstart"]');
  await T.until(c, () => TR.S.cat.trial.status === 'running');
  await c.p.click('#rem-card [data-act="remindweb"]');
  await T.until(c, () => TR.S.cat.trial.live.rem.web === 'on');
  const answerNext = async () => {
    const m = await c.p.evaluate(() => { const L = TR.S.cat.trial.live, x = L.moments.filter((y) => y.st === 'due' && y.at > Date.now()).sort((p, q) => p.at - q.at)[0]; return x ? { id: x.id, at: x.at } : null; });
    if (!m) return null;
    BE.now = m.at + 20e3; await c.p.clock.setSystemTime(new Date(BE.now)); await c.p.clock.runFor(16000);
    const n = c.notes.length;
    for (let i = 0; i < 4 && await c.p.locator('button[data-kev]').count(); i++) { await c.p.click('button[data-kev="0"]'); await c.p.click('button[data-act="kevdone"]'); }
    await T.go(c, 'trial');
    if (await c.p.locator(`[data-kmoment="${m.id}"]`).count()) await c.p.locator(`[data-kmoment="${m.id}"]`).first().click();
    return { m, notes: n };
  };
  const first = await answerNext();
  check(first && first.notes >= 1 && c.notes[0].title.length > 3 && !/@|Miso/.test(JSON.stringify(c.notes[0])), '[c] a reminder shows as a browser notification when a live moment opens', c.notes);
  check(await c.p.evaluate((id) => TR.S.cat.trial.live.moments.find((x) => x.id === id).st === 'done', first.m.id), '[c] the moment is answered from the reminder');
  await T.flush(c);
  BE.snapshots = BE.snapshots || {}; BE.snapshots.kittenMidTrial = adminReport().cohorts.find((k) => k.id === KITTEN.id);
  for (const d of [4, 5]) { await T.visit(c, d, 8); await answerNext(); await T.flush(c); }
  await T.visit(c, 7, 9);
  await T.go(c, 'trial');
  if (await c.p.evaluate(() => TR.S.cat.trial.status === 'running')) await c.p.click('button[data-act="tend"]');
  await T.until(c, () => TR.S.cat.trial.status === 'done');
  await J.lessons(T, c, [9, 10, 11, 12]);
  await T.go(c, 'ctype');
  for (const q of await c.p.evaluate(() => TR.CAT_TYPES.map((x) => x.id))) await c.p.click(`[data-ktype="${q}:0"]`);
  await T.flush(c);
  check(c.ingested.some((e) => e.name === 'stop_completed' && e.props.stop === 1), '[c] the cat quiz on day 7 finishes stop 1');
  await T.visit(c, 8, 10);
  await J.theory(T, c); await J.hazards(T, c); await J.reading(T, c);
  await J.feedback(T, c, { what: 'The kitten test reading part was hard to see on my phone.', rating: 4, picture: true });
  await T.flush(c);
  await T.visit(c, 15, 10); await T.flush(c);
  await c.ctx.close();
} });

/* ---------- d: rescue course ---------- */
HOUSEHOLDS.push({ id: 'd', run: async (T) => {
  const d = await T.phone('d');
  await J.joinByLink(T, d, CODE.d, 'd@example.test', 0, 10);
  await J.firstRun(T, d, { course: 'rescue', name: 'Rex' });
  check(await d.p.evaluate(() => !!TR.rescueMode), '[d] the course choice after joining puts them on the rescue course');
  /* Choosing the rescue course reloaded the page: what waited for the answer (pilot_joined among it) is still waiting,
     on this tab only, and nothing has been sent (docs/pilot-dryrun.md, issue 2). */
  const heldD = await d.p.evaluate(() => { const v = JSON.parse(sessionStorage.getItem('trialrun.analytics.held.v1') || 'null'); return v && v.events.map((e) => e.name); });
  check(heldD && heldD.includes('pilot_joined') && heldD.includes('signed_in') && d.ingested.length === 0 && !(await d.p.evaluate(() => localStorage.getItem('trialrun.analytics.v1'))),
    '[d] after the course choice\'s reload, the events waiting for an answer are kept (this tab only) and none is sent', heldD);
  await J.consent(T, d, true);
  await T.flush(d);
  check(d.ingested.some((e) => e.name === 'pilot_joined' && e.props.via === 'link') && !(await d.p.evaluate(() => sessionStorage.getItem('trialrun.analytics.held.v1'))),
    '[d] "Yes" sends them, pilot_joined included, and nothing is left waiting', d.ingested.map((e) => e.name).slice(0, 12));
  await J.chooseDog(T, d);
  await J.lessons(T, d, [1, 2, 3, 4]);
  await T.flush(d);
  for (const day of [1, 2, 6, 7, 8, 13, 20]) {
    await T.visit(d, day, 20);
    if (day === 1) { await J.lessons(T, d, [5, 6, 7, 8]); await J.rescueWeek(T, d); }
    if (day === 2) { await T.go(d, 'trial'); await d.p.click('button[data-act="tstart"]');
      await d.p.evaluate(() => { for (let k = 0; k < 600; k++) { const t = TR.S.trial; if (t.pending) { TR.chooseEvent(0); t.pending = null; t.result = null; continue; } if (t.status !== 'running') break; TR.tick(); } TR.render(); });
      check(await d.p.evaluate(() => TR.S.trial.status === 'done' && TR.S.road.trialDone), '[d] the adult-dog quick trial runs to its end'); }
    if (day === 6) await J.lessons(T, d, [9, 10, 11, 12]);
    if (day === 7) { await J.theory(T, d, { wrong: 6 }); check(!(await d.p.evaluate(() => TR.S.test.mc.passed)), '[d] the first theory try fails (6 wrong)'); }
    if (day === 8) { await d.p.evaluate(() => { TR.S.test.mc.status = 'idle'; TR.render(); }); await J.theory(T, d); await J.hazards(T, d); await J.reading(T, d); await J.certificate(T, d, 'Dana Example'); }
    if (day === 13) { const r = await J.review(T, d); check(r.count > 0 && r.right === r.count, '[d] "Puppy remembers" brings back the questions missed on day 7, and a round is played', r); }
    await T.flush(d);
  }
  await d.ctx.close();
} });

/* ---------- e: says "No thanks" to usage statistics ---------- */
HOUSEHOLDS.push({ id: 'e', run: async (T) => {
  const e = await T.phone('e');
  await J.joinByLink(T, e, CODE.e, 'e@example.test', 0, 11);
  await J.firstRun(T, e, { course: 'puppy', name: 'Bramble' });
  check(await e.p.evaluate(() => !!sessionStorage.getItem('trialrun.analytics.held.v1')), '[e] before the answer, events wait on this tab');
  await J.consent(T, e, false);
  check(await e.p.evaluate(() => !sessionStorage.getItem('trialrun.analytics.held.v1')), '[e] "No thanks" throws away what was waiting');
  await J.chooseDog(T, e);
  await J.lessons(T, e, [1, 2, 3]);
  await J.feedback(T, e, { what: 'I said no to statistics; is my feedback still sent?', rating: 5, picture: true });
  await T.flush(e);
  for (const day of [1, 7, 8]) { await T.visit(e, day, 11); if (day === 1) { await T.go(e, 'trial'); await playSimQuickTrial(e.p); } await T.flush(e); }
  check(e.ingested.length === 0 && e.forget.length === 0, '[e] nothing at all reaches usage statistics from the phone that said No thanks', e.ingested.slice(0, 3));
  check(await e.p.evaluate(() => { const r = JSON.parse(localStorage.getItem('trialrun.analytics.v1')); return r.granted === false && !r.id && !localStorage.getItem('trialrun.analytics.marks.v1'); }), '[e] only the choice is kept on the phone');
  check(BE.feedback.some((f) => f.uid === 'e' && f.image), '[e] their feedback (with its picture) still reaches the pilot team');
  await e.ctx.close();
} });

/* ---------- f: a phone at 320 px, reduced motion, keyboard only ---------- */
HOUSEHOLDS.push({ id: 'f', run: async (T) => {
  const f = await T.phone('f', { width: 320, height: 640, reducedMotion: 'reduce', colorScheme: 'dark', scan: true });
  const key = async (sel) => { await f.p.focus(sel); await f.p.keyboard.press('Enter'); };
  await J.joinByLink(T, f, CODE.f, 'f@example.test', 0, 13, { keyboard: true });
  check(!(await T.overflow(f)), '[f] "Which course?" after joining fits at 320 px');
  await J.firstRun(T, f, { course: 'puppy', name: 'Juno', keyboard: true });
  await f.p.waitForSelector('#an-ask'); await key('#an-ask [data-act="anyes"]');
  check(!(await T.overflow(f)), '[f] the Road fits at 320 px');
  check(await f.p.evaluate(() => document.getAnimations().every((a) => { const t = a.effect && a.effect.getTiming(); return !t || t.iterations !== Infinity || (+t.duration || 0) <= 1; })), '[f] with reduced motion nothing on the Road animates for ever');
  /* Feedback by keyboard: the button in the top bar, Tab to the text, Escape closes, focus goes back. */
  await key('.pfb-top');
  await f.p.waitForSelector('#pilot-fb[open]');
  check(await f.p.evaluate(() => document.activeElement && document.activeElement.id) === 'pfb-what', '[f] the feedback dialog opens with focus in the text box');
  await f.p.keyboard.type('Hard to reach the Next button with the keyboard on lesson 2');
  await f.p.focus('input[name="pfb-rating"][value="3"]'); await f.p.keyboard.press('Space');
  await key('[data-act="pfbreview"]'); await f.p.waitForSelector('#pfb-sum'); await key('[data-act="pfbsend"]');
  await T.until(f, () => !!document.querySelector('#pilot-fb [role="status"]'));
  await f.p.keyboard.press('Escape');
  check(await f.p.locator('#pilot-fb[open]').count() === 0, '[f] Escape closes the dialog');
  check(BE.feedback.some((x) => x.uid === 'f' && x.rating === 3 && x.context && x.context.viewport && /^320x/.test(x.context.viewport)), '[f] the feedback reached the team with the 320 px screen size', BE.feedback.filter((x) => x.uid === 'f').map((x) => x.context));
  /* The play settings a screen reader user turns on (Me, Settings): the puppy described in words and more time for
     timed moments, by keyboard (captions sit with the sound settings when the sound engine is on); switches that say
     whether they are on. */
  await T.go(f, 'me');
  await ME.openMeFor(f.p, '#me-pilot');
  check(!(await T.overflow(f)) && await f.p.locator('#me-pilot [data-act="pilotleave"]').count() === 1, '[f] Me fits at 320 px with the pilot card (in the group)');
  await ME.openMeFor(f.p, '#sim-settings-me');
  /* They sit behind the card's "More" disclosure: opened by keyboard too. */
  await f.p.waitForTimeout(300);
  for (const d of await f.p.locator('#sim-settings-me details:not([open]) > summary').all()) { await d.focus(); await f.p.keyboard.press('Enter'); }
  for (const k of ['describe', 'timingAssist']) {
    const sel = `#sim-settings-me [data-sim-set^="${k}:"]`;
    if (await f.p.getAttribute(sel, 'aria-checked') !== 'true') await key(sel);
  }
  const sets = await f.p.evaluate(() => ({ s: TR.S.sim.settings, aria: [...document.querySelectorAll('#sim-settings-me [role="switch"]')].every((b) => /^(true|false)$/.test(b.getAttribute('aria-checked'))) }));
  check(sets.s.describe && sets.s.timingAssist && sets.aria && !(await T.overflow(f)), '[f] the play settings for a screen reader (the puppy described, more time) turn on by keyboard and fit at 320 px', sets.s);
  await J.chooseDog(T, f);
  await J.lessons(T, f, [1]);
  check(!(await T.overflow(f)), '[f] Learn fits at 320 px');
  await T.flush(f);
  for (const day of [1, 2, 7]) { await T.visit(f, day, 13); if (day === 2) await J.lessons(T, f, [2, 3]); check(!(await T.overflow(f)), `[f] day ${day}: the screen fits at 320 px`); await T.flush(f); }
  await f.ctx.close();
} });

/* ---------- g: German-language participant ---------- */
HOUSEHOLDS.push({ id: 'g', run: async (T) => {
  const g = await T.phone('g', { locale: 'de-DE', locales: ['en', 'de'], scan: true });
  await T.visit(g, 0, 15, '#pilot=' + CODE.g.code);
  const t0 = await T.text(g);
  check(/Pilot/.test(t0) && !/What joining means/.test(t0), '[g] the invite page is in German', t0.slice(0, 200));
  await g.p.click('[data-act="pilotwant"]');
  await J.signIn(T, g, 'g@example.test');
  await T.until(g, () => TR.S.view === 'track' && !!document.querySelector('button[data-course]'));
  check(/Pilotgruppe/.test(await T.text(g, '#toast')), '[g] the "you are in the group, now start the course" message is in German', await T.text(g, '#toast').catch(() => ''));
  await J.firstRun(T, g, { course: 'puppy', name: 'Fritzi' });
  await J.consent(T, g, true);
  await J.chooseDog(T, g);
  await J.lessons(T, g, [1, 2]);
  await J.feedback(T, g, { what: 'Die Lektion war gut, aber lang.', rating: 4 });
  check(BE.feedback.some((x) => x.uid === 'g' && x.context && x.context.locale === 'de'), '[g] the feedback says the app was in German');
  await T.flush(g);
  for (const day of [1, 7]) { await T.visit(g, day, 15); if (day === 1) await J.lessons(T, g, [3]); await T.flush(g); }
  check(g.ingested.length > 0 && g.ingested.every((e) => e.locale === 'de'), '[g] every usage event carries the language de', [...new Set(g.ingested.map((e) => e.locale))]);
  await g.ctx.close();
} });

/* ---------- The totals: the Pilot tab and usage statistics against what the households did ---------- */
/* Personal data in anything that left a phone for usage statistics (the rule in docs/analytics.md). */
const NAMES = /Biscuit|Pepper|Miso|Rex\b|Bramble|Juno|Fritzi|Alex|Dana|Example|bus|kitten test|Lektion|statistics|keyboard|certificate page|email link/i;
function piiProblems(e) {
  const out = [], all = Object.assign({}, e.props, { species: e.species, place: e.place, locale: e.locale }), s = JSON.stringify(all);
  if (/@/.test(s)) out.push('an @ (email?)');
  if (/https?:|www\./i.test(s)) out.push('an address (URL)');
  if (/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}\b|T\d{2}:\d{2}/.test(s)) out.push('a date or clock time');
  if (NAMES.test(s)) out.push('a name or typed text');
  if (Object.values(CODE).some((c) => s.includes(c.code) || s.includes(c.code.slice(0, 5)))) out.push('an invite code');
  for (const [k, v] of Object.entries(all)) {
    if (typeof v === 'string' && !/^([A-Za-z0-9][A-Za-z0-9_.:-]{0,39})?$/.test(v)) out.push(`${k} is not a short code: ${v}`);
    if (typeof v === 'number' && Math.abs(v) > 1e6) out.push(`${k} looks like a timestamp: ${v}`);
    if (v && typeof v === 'object') out.push(`${k} is nested`);
  }
  if (Object.keys(e.raw).some((k) => !['name', 'props', 'species', 'place', 'locale'].includes(k))) out.push('extra keys ' + Object.keys(e.raw));
  if (e.auth !== 'Bearer anon') out.push('sent with a session, not the public key');
  return out.map((x) => e.phone + ' ' + e.name + ': ' + x);
}
const pick = (k, keys) => Object.fromEntries(keys.map((x) => [x, k[x]]));
const KEYS = ['joined', 'joined_7_days', 'with_progress', 'trial_started', 'trial_finished', 'lesson_any', 'lessons_all', 'test_passed', 'certificate', 'last_stop', 'feedback', 'avg_rating', 'rated', 'feedback_7_days', 'codes', 'codes_open'];
/* What the scripts above add up to (households a to g), by hand:
   puppy  a (everything), b1 (12 lessons, trial, no test), b2 (2 lessons, gone after day 5), e (3 lessons, trial),
          f (3 lessons), g (3 lessons); feedback a 4 and 5, b1 3 and 4 (day 27), e 5, f 3, g 4: 7, average 4;
          last stop: a 10, b1 and e 8 (the trial), b2, f and g 1; codes a, b (2 uses), e, f, g used, one spare open.
   kitten c (12 lessons, live trial, test passed, no online certificate; feedback 4).
   rescue d (12 lessons, adult-dog trial, test passed at the second go, online certificate; no feedback). */
const EXPECT = {
  'Pilot puppy': { joined: 6, joined_7_days: 0, with_progress: 6, trial_started: 3, trial_finished: 3, lesson_any: 6, lessons_all: 2, test_passed: 1, certificate: 1,
    last_stop: [0, 3, 0, 0, 0, 0, 0, 0, 2, 0, 1], feedback: 7, avg_rating: 4, rated: 7, feedback_7_days: 1, codes: 6, codes_open: 1 },
  'Pilot kitten': { joined: 1, joined_7_days: 0, with_progress: 1, trial_started: 1, trial_finished: 1, lesson_any: 1, lessons_all: 1, test_passed: 1, certificate: 0,
    last_stop: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], feedback: 1, avg_rating: 4, rated: 1, feedback_7_days: 0, codes: 1, codes_open: 0 },
  'Pilot rescue': { joined: 1, joined_7_days: 0, with_progress: 1, trial_started: 1, trial_finished: 1, lesson_any: 1, lessons_all: 1, test_passed: 1, certificate: 1,
    last_stop: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], feedback: 0, avg_rating: null, rated: 0, feedback_7_days: 0, codes: 1, codes_open: 0 }
};
async function totals(T) {
  BE.now = at(28, 21);
  const R = adminReport(), I = insights(isoDay(at(0)), isoDay(at(28)));
  console.log('REPORT', JSON.stringify(R.cohorts.map((k) => pick(k, ['label'].concat(KEYS)))), JSON.stringify(R.usage_7_days));
  console.log('INSIGHTS', JSON.stringify(I));

  /* The weekly report (admin_pilot_report), group by group. */
  for (const [label, want] of Object.entries(EXPECT)) {
    const got = R.cohorts.find((k) => k.label === label);
    check(got && JSON.stringify(pick(got, KEYS)) === JSON.stringify(want), `report, ${label}: every count matches what the households did`, got && { got: pick(got, KEYS), want });
  }
  const mid = BE.snapshots && BE.snapshots.kittenMidTrial;
  check(mid && mid.trial_started === 1 && mid.trial_finished === 0, 'report, mid-pilot (day 3): the kitten whose live trial is running counts as started (0044)', mid && pick(mid, ['trial_started', 'trial_finished']));
  check(JSON.stringify(R.usage_7_days) === JSON.stringify({ installs: 2, joined: 0, feedback_opened: 1, feedback_sent: 1 }), 'report: usage in the last 7 days (a on day 28, b1 on day 27 with one piece of feedback)', R.usage_7_days);
  check(R.no_cohort_feedback.feedback === 0, 'report: all feedback came from people in a group');
  const pw = R.cohorts.find((k) => k.label === 'Pilot puppy').weeks;
  check(pw.length === 8 && pw[3].week.startsWith('2027-01-11') && pw[3].joined === 6 && pw.slice(3).map((w) => w.feedback).join() === '4,2,0,1,0' && pw[7].week.startsWith('2027-02-08'),
    'report: week by week (Mondays, UTC), the puppy group all joined in the week of 11 January; feedback 4, 2, 0, 1, 0 in the five pilot weeks', pw.map((w) => [w.week.slice(5, 10), w.joined, w.feedback]));

  /* Usage statistics: the research plan's measures (from people who said yes; e said No thanks). */
  check(I.installs === 7 && !BE.events.some((e) => e.phone === 'e'), 'usage statistics: 7 installs, none from e (No thanks)', I.installs);
  check(JSON.stringify(I.retention) === JSON.stringify({ cohort: 7, d1_eligible: 7, d1: 7, d7_eligible: 7, d7: 6, d1_7: 7 }),
    'day-1 return 7 of 7, day-7 return 6 of 7 (b2 dropped off after day 5); back on any day 1 to 7: 7 of 7 (0047)', I.retention);
  check(JSON.stringify(I.funnel) === JSON.stringify({ onboarding: 7, first_stop: 7, lesson: 7, test: 3, trial: 4, certificate: 3 }), 'the funnel: first run 7, started the course 7, lesson 7, test 3 (a, c, d), trial 4 (a, b1, c, d), P-plate 3', I.funnel);
  const midI = insights(isoDay(at(0)), isoDay(at(3)));
  check(midI.funnel.first_stop === 7 && new Set(BE.events.filter((e) => e.day <= isoDay(at(3)) && e.name === 'stop_completed' && e.props.stop === 1).map((e) => e.install)).size === 6,
    'the funnel on day 3: the kitten household that left "What kind of cat?" for later counts as having started the course (7), though only 6 had finished stop 1', midI.funnel);
  check(JSON.stringify(I.tests) === JSON.stringify([{ ev: 'test_theory_done', done: 4, passed: 3 }, { ev: 'test_hazard_done', done: 3, passed: 3 }, { ev: 'test_reading_done', done: 3, passed: 3 }]), 'test pass rates by part: theory 3 of 4 tries (d failed once), hazards and reading 3 of 3', I.tests);
  check(I.first_action.installs === 7 && Number.isInteger(I.first_action.median), 'time to first action: one per install that did the first run', I.first_action);
  const ev = (n) => BE.events.filter((e) => e.name === n);
  check(ev('app_opened').every((e) => Number.isInteger(e.props.days) && e.props.days >= 0 && e.props.days <= 28) && ev('app_opened').filter((e) => e.props.days === 7).length === 6, 'app_opened carries whole days since first use, at most once a day per install', ev('app_opened').length);
  const perDay = {}; for (const e of ev('app_opened')) { const k = e.install + e.day; perDay[k] = (perDay[k] || 0) + 1; }
  check(Object.values(perDay).every((n) => n === 1), 'app_opened is sent once a day per install');
  check(ev('pilot_feedback_sent').length === BE.feedback.filter((f) => f.uid !== 'e').length && ev('pilot_feedback_sent').every((e) => Object.keys(e.props).sort().join() === 'picture,queued,rating' || Object.keys(e.props).sort().join() === 'picture,queued'),
    'every piece of feedback from people who said yes is counted (rating, picture, queued only)', ev('pilot_feedback_sent').map((e) => e.props));
  check(ev('pilot_feedback_sent').filter((e) => e.props.picture).length === 2 && ev('pilot_feedback_opened').length === ev('pilot_feedback_sent').length, 'with a picture: a and c (e\'s is not counted); every opening ended in a send');
  check(ev('lesson_completed').length === 12 + 12 + 2 + 12 + 12 + 3 + 3 && ev('lesson_completed').every((e) => e.props.lesson >= 1 && e.props.lesson <= 12), 'every lesson finished is counted once, with its number', ev('lesson_completed').length);
  check(ev('pilot_joined').length === 7 && ['a', 'b1', 'b2', 'c', 'd', 'f', 'g'].every((h) => BE.events.some((e) => e.phone === h && e.name === 'pilot_joined')),
    'pilot_joined: 7, one per person who said yes (d\'s survives the course choice\'s reload; e said No thanks)', ev('pilot_joined').map((e) => e.phone + ':' + e.props.via));
  const si = {}; for (const e of ev('signed_in')) si[e.phone] = (si[e.phone] || 0) + 1;
  check(ev('signed_in').length === 7 && Object.values(si).every((n) => n === 1) && ev('signed_in').every((e) => Object.keys(e.props).length === 0),
    'signed_in: once per sign-in (7), not on every start while signed in', si);
  /* The events the dry run did not use to reach (docs/pilot-dryrun.md): the debrief, sharing, "Puppy remembers" and the
     draft lesson clips, with exactly their catalogue fields. */
  const keys = (n) => [...new Set(ev(n).map((e) => Object.keys(e.props).sort().join()))];
  const dbs = BE.events.filter((e) => e.phone === 'a' && e.name === 'sim_debrief');
  check(dbs.length === 3 && dbs.every((e) => e.props.opened === false && e.props.whatIf === false && Number.isInteger(e.props.whyTaps)),
    'sim_debrief: sent when each key day\'s debrief is shown (a: 3), opened false until a What if? is tried', dbs.map((e) => e.props));
  check(ev('share_card').length === 2 && ev('share_card').every((e) => e.phone === 'a' && e.props.name === true && e.props.stops === 10) && JSON.stringify(ev('share_card').map((e) => e.props.method).sort()) === '["download","link"]'
    && keys('share_card').join('|') === 'method,name,stops', 'share_card: the download and the copied link, whether a first name was on the card (never the name), and the stops', ev('share_card').map((e) => e.props));
  check(ev('review_done').length === 1 && ev('review_done')[0].phone === 'd' && keys('review_done').join() === 'count,right' && ev('review_done')[0].props.count === ev('review_done')[0].props.right,
    'review_done: d\'s "Puppy remembers" round, as counts only', ev('review_done').map((e) => e.props));
  check(JSON.stringify(ev('lesson_clip_play').map((e) => e.props)) === '[{"course":"puppy","lesson":1}]' && JSON.stringify(ev('lesson_clip_complete').map((e) => e.props)) === '[{"course":"puppy","lesson":1}]',
    'lesson_clip_play and lesson_clip_complete: the course and the lesson number, nothing else', [ev('lesson_clip_play').map((e) => e.props), ev('lesson_clip_complete').map((e) => e.props)]);
  /* Every event the research plan reads (research-plan.md, questions 1 to 3) fired at least once, with its fields;
     paywall events are not expected (payments off). */
  const counts = {}; for (const e of BE.events) counts[e.name] = (counts[e.name] || 0) + 1;
  console.log('EVENTS', JSON.stringify(Object.fromEntries(Object.entries(counts).sort())));
  const PLAN = { app_opened: ['days'], onboarding_start: [], onboarding_first_action: ['seconds'], stop_completed: ['stop'], lesson_completed: ['lesson'], test_theory_done: ['passed', 'score'],
    test_hazard_done: ['passed', 'score'], test_reading_done: ['passed', 'score'], test_passed: [], trial_finished: ['mode'], certificate_earned: [], pilot_feedback_opened: [], pilot_feedback_sent: ['picture'],
    sim_session_start: ['session'], sim_session_end: ['realSeconds', 'reason'], sim_decision: ['grade'], game_finished: [],
    sim_debrief: ['opened', 'whyTaps', 'whatIf'], share_card: ['method', 'stops', 'name'], review_done: ['count', 'right'], lesson_clip_play: ['course', 'lesson'], lesson_clip_complete: ['course', 'lesson'],
    pilot_joined: ['via'], signed_in: [] };
  const missing = Object.entries(PLAN).filter(([n, keys]) => !BE.events.some((e) => e.name === n && keys.every((k) => k in e.props))).map(([n]) => n);
  check(missing.length === 0, 'every event the research plan\'s measures read was sent, with the fields it reads', missing);
  const pii = BE.events.flatMap(piiProblems);
  check(pii.length === 0 && BE.events.length > 300, `no personal data, free text, codes, dates or sessions in any of the ${BE.events.length} events`, pii.slice(0, 8));
  check(outside.length === 0, 'nothing went to any other outside address', outside.slice(0, 5));

  /* The admin console's Pilot tab shows the same. */
  BE.sessions.admin = { id: 'admin', email: 'admin@example.test' };
  const adm = await T.phone('admin', { width: 1366, height: 900, day: 28, hour: 21, scan: true });
  await adm.p.goto(T.URL + 'admin/#pilot');
  await adm.p.waitForSelector('#pi-cohorts');
  const rows = await adm.p.$$eval('#pi-cohorts tbody tr', (trs) => trs.map((tr) => [tr.querySelector('th').textContent.trim()].concat([...tr.querySelectorAll('td')].map((td) => td.textContent.trim()))));
  const first = (s) => (/^(\S+)/.exec(s) || [])[1];
  for (const [label, want] of Object.entries(EXPECT)) {
    const r = rows.find((x) => x[0] === label) || [];
    const shown = r.slice(1, 9).map(first).map(Number), exp = ['joined', 'with_progress', 'trial_started', 'trial_finished', 'lesson_any', 'lessons_all', 'test_passed', 'certificate'].map((k) => want[k]);
    check(JSON.stringify(shown) === JSON.stringify(exp) && first(r[9]) === String(want.feedback) && r[10] === (want.avg_rating == null ? '–' : want.avg_rating.toFixed(1)) && r[11] === `${want.codes_open} of ${want.codes}`,
      `Pilot tab, ${label}: the row shows the same counts, feedback, rating and codes`, { r, exp });
  }
  check(/100%/.test(rows.find((x) => x[0] === 'Pilot puppy')[2]) && /17%/.test(rows.find((x) => x[0] === 'Pilot puppy')[7]), 'Pilot tab: shares of the people who joined (progress saved 100%, passed the test 1 of 6 = 17%)', rows[0]);
  const stops = await adm.p.$$eval('#pi-stops tbody tr', (trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => +td.textContent.trim())));
  check(JSON.stringify(stops) === JSON.stringify(Object.values(EXPECT).map((x) => x.last_stop)), 'Pilot tab: where people stopped, per group', stops);
  check(/Installs active\s*2/.test(await T.text(adm, '#pi-usage')) && /Sent feedback\s*1/.test(await T.text(adm, '#pi-usage')), 'Pilot tab: usage statistics for the last 7 days');
  check(/people joined/.test(await T.text(adm, '.tiles')) && /^8/.test(await T.text(adm, '#pi-joined')) && /^8/.test(await T.text(adm, '#pi-fb')) && /^4\.0/.test(await T.text(adm, '#pi-avg')), 'Pilot tab: 8 people joined, 8 pieces of feedback, average 4.0');
  await adm.p.waitForSelector('#pi-feedback-list');
  const fl = await T.text(adm, '#pi-feedback-list');
  check(['Lesson 9 felt long on the bus.', 'Die Lektion war gut, aber lang.', 'I said no to statistics'].every((x) => fl.includes(x)) && !/@example\.test/.test(fl), 'Pilot tab: the latest feedback, from every course and language, never who sent it');
  check(await adm.p.locator('#pi-feedback-list [data-act="pi-pic"]').count() === 3, 'Pilot tab: three pieces of feedback have a picture (a, c, e), loaded on request');
  await adm.p.locator('#pi-feedback-list [data-act="pi-pic"]').first().click();
  await adm.p.waitForSelector('.pifb-pic');
  check(/^data:image\/jpeg;base64,/.test(await adm.p.getAttribute('.pifb-pic', 'src')), 'Pilot tab: a picture opens (a JPEG made on the phone)');
  const [dl] = await Promise.all([adm.p.waitForEvent('download'), adm.p.click('#pi-csv')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  check(/"cohort","test_passed","Pilot puppy","1"/.test(csv) && /"cohort","trial_started","Pilot kitten","1"/.test(csv) && /"last_stop","stop_10","Pilot rescue","1"/.test(csv) && !/@|bus|Lektion|example/.test(csv), 'the CSV has the same counts and nothing else', csv.slice(0, 200));
  await T.shot(adm, 'pilot-tab');
  await adm.ctx.close();

  /* For docs/pilot-dryrun.md: the research plan's report measures, as "x of y". */
  for (const k of R.cohorts) console.log(`  ${k.label}: progress saved ${k.with_progress} of ${k.joined}, all lessons ${k.lessons_all}, trial finished ${k.trial_finished}, test passed ${k.test_passed}, certificate ${k.certificate}, average rating ${k.avg_rating} (${k.rated})`);
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();

  /* One phone: its own context, account id, screen and settings. The clock is pinned to day 0 of the pilot. */
  async function phone(id, { width = 390, height = 844, locale = 'en-GB', reducedMotion = 'no-preference', colorScheme = 'light', locales, day = 0, hour = 9, scan = false, clips = false } = {}) {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale, reducedMotion, colorScheme, acceptDownloads: true });
    const ph = { id, ctx, ingested: [], tracked: [], notes: [], forget: [] };
    await ctx.addInitScript((u) => { window.__uid = u; }, id);
    /* What the app hands to usage statistics (before consent and the catalogue), to compare with what leaves the phone. */
    await ctx.addInitScript(() => {
      window.__tracked = [];
      let real;
      Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => real, set: (t) => { real = t; const tr = t.track; t.track = function (n, p) { window.__tracked.push({ name: n, props: JSON.parse(JSON.stringify(p || {})) }); return tr.apply(this, arguments); }; } });
    });
    /* The browser's notifications: a stand-in that records each one (title and body), permission granted when asked. */
    await ctx.addInitScript(() => {
      let perm = 'default';
      function N(title, opt) { window.__note({ title: String(title), body: String((opt && opt.body) || ''), at: Date.now() }); }
      N.requestPermission = () => { perm = 'granted'; return Promise.resolve(perm); };
      Object.defineProperty(N, 'permission', { get: () => perm });
      window.Notification = N;
    });
    await ctx.exposeFunction('__note', (n) => { ph.notes.push(n); BE.notes.push(Object.assign({ phone: id }, n)); });
    await ctx.exposeFunction('__backend', (who, m, args) => { BE.calls.push([who, m]); if (!API[m]) return bad('unknown'); return JSON.parse(JSON.stringify(API[m](who, ...args))); });
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => { const u = r.request().url(); if (!u.startsWith(SUPA)) outside.push(u); r.fulfill({ contentType: 'text/plain', body: '' }); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: PRESET(CONFIG, { locales }) }));
    await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    /* clips: the stand-in draft lesson clips of tests/lesson-clips.js (a 4-second test pattern, never real footage) in
       place of the shipped, empty www/video/lessons/ */
    if (clips) await ctx.route(/\/video\/lessons\//, (r) => {
      const rel = decodeURIComponent(new global.URL(r.request().url()).pathname.replace(/^.*\/video\/lessons\//, '')), f = path.join(CLIPS, rel);
      if (!f.startsWith(CLIPS) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: '' });
      const body = fs.readFileSync(f), range = r.request().headers()['range'], type = TYPES[path.extname(f)] || 'application/octet-stream';
      if (range) { const [, x, z] = /bytes=(\d*)-(\d*)/.exec(range) || []; const a0 = x ? +x : 0, e0 = z ? Math.min(+z, body.length - 1) : body.length - 1;
        return r.fulfill({ status: 206, headers: { 'content-type': type, 'content-range': `bytes ${a0}-${e0}/${body.length}`, 'accept-ranges': 'bytes' }, body: body.subarray(a0, e0 + 1) }); }
      return r.fulfill({ status: 200, headers: { 'content-type': type, 'accept-ranges': 'bytes' }, body });
    });
    await ctx.route(SUPA + '/rest/v1/rpc/*', (r) => {
      const req = r.request(), name = req.url().split('/rpc/')[1], body = JSON.parse(req.postData() || '{}'), h = req.headers();
      if (name === 'analytics_ingest') {
        const day = isoDay(BE.now);
        for (const e of body.p_events) { const row = { phone: id, install: body.p_install, day, name: e.name, props: e.props || {}, species: e.species, place: e.place, locale: e.locale, raw: e, auth: h.authorization }; ph.ingested.push(row); BE.events.push(row); }
        return r.fulfill({ contentType: 'application/json', body: String(body.p_events.length) });
      }
      if (name === 'analytics_forget') { ph.forget.push(body); BE.forgets.push(body); BE.events = BE.events.filter((e) => e.install !== body.p_install); return r.fulfill({ contentType: 'application/json', body: '0' }); }
      const out = adminRpc(name, h.authorization, body);
      r.fulfill({ status: out.status, contentType: 'application/json', body: JSON.stringify(out.body) });
    });
    const p = await ctx.newPage();
    /* Under tests/a11y.js, tests/lib/a11y-hook.js scans the screen after each goto, click and so on. Only the phones
       that add something to check are scanned (scan: the 320 px phone, the German phone, the admin console); on the
       others the hook's wrappers are taken off again, so the run stays within its time. Without the hook this does
       nothing. */
    if (!scan) for (const m of ['goto', 'reload', 'click', 'fill', 'check', 'selectOption']) if (Object.prototype.hasOwnProperty.call(p, m)) delete p[m];
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push(`PAGEERR [${id}] ` + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || /Missing wording/.test(m.text())) && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push(`CONSOLE [${id}] ` + m.text()); });
    p.on('dialog', (d) => d.accept());
    await p.clock.install({ time: new Date(at(day, hour)) });
    BE.now = at(day, hour);
    ph.p = p;
    return ph;
  }
  /* A visit on day N: the phone's clock (and the service's) move to that day, and the app is opened again. */
  async function visit(ph, day, hour = 9, hash = '') {
    BE.now = at(day, hour);
    await ph.p.clock.setSystemTime(new Date(BE.now));
    if (hash || ph.p.url() === 'about:blank') await ph.p.goto(URL + hash); else await ph.p.reload();
    ph.lastDay = day;
  }
  /* Leaving: what waits for usage statistics is sent (the app does this when the page is hidden). */
  const flush = (ph) => ph.p.evaluate(() => (window.TR && TR.flushAnalytics ? TR.flushAnalytics() : 0));
  const view = (ph) => ph.p.evaluate(() => TR.S.view);
  const text = (ph, sel = '#view') => ph.p.locator(sel).first().innerText();
  const until = (ph, fn, arg) => waitUntil(ph.p, fn, arg, { must: true });
  const shot = (ph, name) => ph.p.screenshot({ path: path.join(SHOTS, ph.id + '-' + name + '.png'), fullPage: false });
  const overflow = (ph) => ph.p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const go = (ph, v) => ph.p.evaluate((x) => TR.go(x), v);

  const T = { phone, visit, flush, view, text, until, shot, overflow, go, URL };
  for (const h of HOUSEHOLDS) if (runs(h.id)) await h.run(T);

  if (!ONLY.length) await totals(T);
  await b.close(); server.close();
  if (errs.length) { console.log('\n' + errs.join('\n')); process.exit(1); }
  console.log('\npilot dry run: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });

