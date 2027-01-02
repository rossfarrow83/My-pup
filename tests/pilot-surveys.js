/* The pilot surveys (pilotSurveys flag, with pilot; features/pilotsurveys/, js/admin/pilot-surveys.js;
   docs/pilot-surveys.md). The database rules are checked in supabase/tests/pilot_surveys_check.sql; this suite covers
   the app and the admin console's Surveys section with stand-ins (an accounts stub, a stand-in for the
   pilot_survey_responses table and for the admin functions). Nothing reaches a real service.
   Covers:
   1. Flag off (as shipped): the module is never fetched, no offer, no Me card; also with pilot on and pilotSurveys off,
      and with pilotSurveys on and pilot off.
   2. Offered only to pilot participants: nobody else sees an offer or the Me card; a participant (a pilot code with
      accounts off) gets the entry survey on the Road once, after the first run; "Not now" puts it in Me for good.
   3. The form: one question per page, "Question n of 6" inside the legend, radio groups as fieldsets with legends,
      Back, Skip on every question, free text optional with a 1,000-character limit and a counter, saved as it goes and
      resumed after a reload; Finish, the thank-you page and Export my answers (JSON, skipped questions absent).
   4. Usage statistics: survey_shown, survey_started, survey_completed with the survey and question count only; no
      answer and no typed text in any event.
   5. The exit survey: not before the configured day, offered on day 26 (config pilotExitDay, also a custom day) or
      when the course is finished; completed with the keyboard only (Tab, Space, arrows, Enter), focus on each new
      question; E14 kept as its own field.
   6. With accounts: a signed-in participant's answers go to pilot_survey_responses (no account id from the phone; the
      quote answer apart; free text apart), "Sent" in Me; Delete my answers deletes them there too.
   7. The admin Surveys section with stand-in rows: counts, completion, confidence before and after (paired), the E8,
      E9 and E10 counts, the CSV of choices only (with a reason), quotes only with consent; the report CSV's survey rows;
      the same aggregates from the module itself.
   8. German and Welsh render (every key, no English left), 320 px light and dark, reduced motion.
   Run with: NODE_PATH=$(npm root -g) node tests/pilot-surveys.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.vtt': 'text/vtt' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SUPA = 'https://proj.supabase.co';
const WITH_SUPA = CONFIG.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const STR = Object.fromEntries(['en', 'de', 'cy'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings-pilotsurveys.json'), 'utf8'))]));
const EN = STR.en;
const BRAND = JSON.parse(fs.readFileSync(path.join(ROOT, 'brand.json'), 'utf8')).name;
const fill = (s, v = {}) => s.replace(/\{(\w+)\}/g, (m, k) => (k === 'brand' ? BRAND : k in v ? v[k] : m)).replace(/<[^>]+>/g, '');
const KEY = 'trialrun.pilotsurveys.v1', PKEY = 'trialrun.pilot.v1';
const DAY = 86400000;
const T0 = '2026-03-02T10:00:00Z';
const ago = (days) => new Date(Date.parse(T0) - days * DAY).toISOString();
const DONE = { v: 1, ver: 2, view: 'road', onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, nation: 'eng', road: { seeded: true } };
const CODE = { [PKEY]: { outbox: [], code: 'ABCDEFGHJK', want: false, joined: null } };
const BOTH = { pilot: true, pilotSurveys: true };
const SECRET = 'Zebra-crossing-secret-words';

/* ---------- The accounts stub (signed in, in a pilot group) and the table stand-in ---------- */
const STUB = `(function () { var u = window.__user || null, subs = [];
  var okP = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = { enabled: true, init: function () { var had = false; setTimeout(function () { subs.forEach(function (f) { f(u, 'INITIAL_SESSION'); }); }, 0); return okP({ user: u }); },
    user: function () { return u; }, onChange: function (f) { subs.push(f); return function () {}; },
    signIn: function () { return okP(); }, verifyCode: function () { return okP({ user: u }); }, signOut: function () { u = null; return okP(); },
    accessToken: function () { return u ? okP({ token: 'tok-' + u.id }) : Promise.resolve({ ok: false, error: { code: 'signed_out', message: 'Please sign in.' } }); },
    pushProgress: function () { return okP(); }, pullProgress: function () { return okP({ progress: null }); },
    mergeOnFirstSignIn: function () { return okP({ source: 'device' }); }, listHousehold: function () { return okP({ household: null }); },
    getProfile: function () { return okP({ profile: null }); }, saveProfile: function () { return okP(); },
    listMeetups: function () { return okP({ meetups: [] }); }, listEntitlements: function () { return okP({ items: [] }); },
    pilotJoin: function () { return okP({ cohort: 'Edinburgh rescue cohort', joined_at: '${ago(3)}', already: true }); },
    pilotMe: function () { return okP({ cohort: { label: 'Edinburgh rescue cohort', joined_at: '${ago(3)}' } }); },
    pilotLeave: function () { return okP(); }, pilotSendFeedback: function () { return okP({ id: 'f-1' }); } }; })();`;
function makeTable() {
  const T = { rows: [], calls: [] };
  T.handle = (method, url, body, auth) => {
    T.calls.push({ method, url, body, auth });
    if (!/^Bearer tok-/.test(auth || '')) return { status: 401, body: { message: 'JWT' } };
    if (method === 'POST') {
      if (T.rows.some((r) => r.survey === body.survey)) return { status: 409, body: { code: '23505' } };
      T.rows.push(body); return { status: 201, body: '' };
    }
    if (method === 'DELETE') { T.rows = []; return { status: 204, body: '' }; }
    return { status: 404, body: {} };
  };
  return T;
}

/* ---------- The admin console's stand-ins ---------- */
const ADMIN_STUB = `(function () { var u = { id: 'u-admin', email: 'admin@example.test' }; var okP = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = { enabled: true, init: function () { return okP({ user: u }); }, user: function () { return u; }, onChange: function () { return function () {}; }, signIn: function () { return okP(); }, signOut: function () { u = null; return okP(); },
    accessToken: function () { return u ? okP({ token: 'tok-admin' }) : Promise.resolve({ ok: false }); } }; })();`;
const S6 = (t) => ({ toilet: t, nights: 1, alone: 3, body: 2, vet: 4, safe: 3 });
const E6 = (t) => ({ toilet: t, nights: 3, alone: 4, body: 4, vet: 5, safe: 4 });
const ROWS = [
  { respondent: 1, cohort_id: 'k-1', cohort: 'Edinburgh rescue cohort', survey: 'entry', answers: { S1: 'puppy', S6: S6(2) }, quote_consent: null, has_free_text: true, completed_on: ago(28).slice(0, 10) },
  { respondent: 1, cohort_id: 'k-1', cohort: 'Edinburgh rescue cohort', survey: 'exit', answers: { E1: 'puppy', E6: E6(4), E8: 'definitely', E9: 'probably', E10: 'learner', E4: { sim: 5, clips: 'not_tried' } }, quote_consent: 'yes', has_free_text: true, completed_on: ago(1).slice(0, 10) },
  { respondent: 2, cohort_id: 'k-1', cohort: 'Edinburgh rescue cohort', survey: 'entry', answers: { S6: Object.assign(S6(3), { nights: 2 }) }, quote_consent: null, has_free_text: false, completed_on: ago(27).slice(0, 10) },
  { respondent: 2, cohort_id: 'k-1', cohort: 'Edinburgh rescue cohort', survey: 'exit', answers: { E6: E6(3), E8: 'probably_not', E9: 'only_one', E10: 'neither' }, quote_consent: 'no', has_free_text: true, completed_on: ago(2).slice(0, 10) },
  { respondent: 3, cohort_id: 'k-1', cohort: 'Edinburgh rescue cohort', survey: 'entry', answers: { S6: S6(5) }, quote_consent: null, has_free_text: false, completed_on: ago(20).slice(0, 10) },
  { respondent: 4, cohort_id: 'k-2', cohort: 'Cardiff vets', survey: 'exit', answers: { E6: E6(1), E10: 'household' }, quote_consent: null, has_free_text: false, completed_on: ago(1).slice(0, 10) }
];
/* admin_pilot_surveys().locales since 0049: the languages as counts per pilot group, never on a row. */
const LOCALES = [{ cohort_id: 'k-1', cohort: 'Edinburgh rescue cohort', locale: 'cy', surveys: 2 }, { cohort_id: 'k-1', cohort: 'Edinburgh rescue cohort', locale: 'en', surveys: 3 },
  { cohort_id: 'k-2', cohort: 'Cardiff vets', locale: 'en', surveys: 1 }];
const QUOTES = [{ cohort: 'Edinburgh rescue cohort', survey: 'exit', question: 'E7', text: 'Crate before bed', completed_at: ago(1) }];
const REPORT = { generated_at: T0, cohorts: [
  { id: 'k-1', label: 'Edinburgh rescue cohort', joined: 12, joined_7_days: 0, last_stop: [], weeks: [], codes: 1, codes_open: 0, feedback: 0, rated: 0 },
  { id: 'k-2', label: 'Cardiff vets', joined: 2, joined_7_days: 0, last_stop: [], weeks: [], codes: 1, codes_open: 0, feedback: 0, rated: 0 }],
  no_cohort_feedback: { feedback: 0 }, usage_7_days: {},
  surveys: { cohorts: [{ id: 'k-1', label: 'Edinburgh rescue cohort', entry: 3, exit: 2, both: 2, entry_7_days: 0, exit_7_days: 2 }, { id: 'k-2', label: 'Cardiff vets', entry: 0, exit: 1, both: 0, entry_7_days: 0, exit_7_days: 1 }], no_cohort: { entry: 0, exit: 0 } } };

(async () => {
  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 700) : '')); else console.log('ok', m); };

  /* A page: config.js with these flags and settings; the saved progress; what the pilot kit and the surveys keep. */
  const mk = async ({ flags = BOTH, set = {}, seed = CODE, save = DONE, time = T0, width = 390, dark = false, reduce = false, lang = 'en', accounts = false, user = null, table = null, admin = null } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, timezoneId: 'Europe/London', locale: { en: 'en-GB', de: 'de-DE', cy: 'cy-GB' }[lang], serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light', reducedMotion: reduce ? 'reduce' : 'no-preference', acceptDownloads: true });
    await ctx.addInitScript(({ seed, save, lang, user }) => {
      window.__user = user;
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      for (const k in seed || {}) localStorage.setItem(k, JSON.stringify(seed[k]));
      if (save) localStorage.setItem('trialrun.v1', JSON.stringify(Object.assign({}, save, { locale: lang })));
    }, { seed, save, lang, user });
    /* What the app hands to usage statistics (before js/telemetry.js filters by consent: everything it tries to send). */
    await ctx.addInitScript(() => {
      /* kept in sessionStorage, so the events of every load of the page are seen */
      window.__ev = JSON.parse(sessionStorage.getItem('__ev') || '[]'); let tel;
      Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => tel, set: (v) => { const t0 = v.track; v.track = function (n, pr) { window.__ev.push([n, JSON.parse(JSON.stringify(pr || {}))]); sessionStorage.setItem('__ev', JSON.stringify(window.__ev)); return t0.apply(this, arguments); }; tel = v; } });
    });
    const extra = `\nObject.assign(window.TR_CONFIG.flags, { sim2: false, locales: ["en", "de", "cy"] }, ${JSON.stringify(flags)});\nObject.assign(window.TR_CONFIG, ${JSON.stringify(set)});`;
    const outside = [], asked = [];
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost[:/])(?!proj\.supabase\.co\/rest)/, (r) => { outside.push(r.request().url()); r.fulfill({ contentType: 'application/json', body: '{}' }); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: (accounts || admin ? WITH_SUPA : CONFIG) + extra }));
    if (accounts) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    if (admin) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: ADMIN_STUB }));
    if (table) await ctx.route(SUPA + '/rest/v1/pilot_survey_responses**', (r) => {
      const q = r.request(), out = table.handle(q.method(), q.url(), JSON.parse(q.postData() || 'null'), q.headers().authorization);
      r.fulfill({ status: out.status, contentType: 'application/json', body: out.body === '' ? '' : JSON.stringify(out.body) });
    });
    if (admin) await ctx.route(SUPA + '/rest/v1/rpc/*', (r) => {
      const name = r.request().url().split('/rpc/')[1], a = JSON.parse(r.request().postData() || '{}'); admin.push([name, a]);
      const body = name === 'my_admin_role' ? 'admin' : name === 'admin_dashboard' ? { signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: {} }
        : name === 'admin_pilot_report' ? REPORT : name === 'admin_pilot_surveys' ? { generated_at: T0, rows: ROWS, locales: LOCALES } : name === 'admin_pilot_survey_quotes' ? QUOTES : name === 'admin_pilot_survey_export' || name === 'admin_pilot_export' ? null : [];
      r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    });
    ctx.on('request', (r) => asked.push(r.url()));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    await p.clock.install({ time: new Date(time) });
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || /Missing wording/.test(m.text())) && !/fonts|ERR_|net::|Failed to load resource|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    Object.assign(p, { asked, outside });
    return p;
  };
  const settle = (p, ms = 250) => p.waitForTimeout(ms);
  const text = (p, sel) => p.locator(sel).first().innerText().catch(() => '');
  const store = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), KEY);
  const events = (p) => p.evaluate(() => window.__ev);
  const surveyFetched = (p) => p.asked.some((u) => /features\/pilotsurveys\//.test(u));
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const offer = (p) => p.waitForSelector('#psv-offer', { timeout: 4000 }).then(() => true).catch(() => false);
  const openMe = async (p) => { await p.click('[data-go="me"]'); await p.waitForSelector('#me-psv', { state: 'attached', timeout: 6000 }).catch(() => {}); await ME.openMeFor(p, '#me-psv'); };
  const q = (p) => p.evaluate(() => { const f = document.getElementById('psv-form'); const l = document.getElementById('q-now'); return f ? { id: f.dataset.q, legend: l ? l.textContent.replace(/\s+/g, ' ').trim() : '', tag: l ? l.tagName : '', focus: document.activeElement === l } : null; });
  const tabIn = async (p, sel, max = 80) => {
    for (let i = 0; i < max; i++) { if (await p.evaluate((s) => !!document.activeElement && document.activeElement.matches(s), sel)) return true; await p.keyboard.press('Tab'); }
    return false;
  };
  const next = async (p) => { await p.click('[data-act="psvnext"]'); await settle(p, 120); };

  /* ---------- 1. Flag off ---------- */
  for (const [flags, label] of [[{}, 'both flags off (as shipped)'], [{ pilot: true }, 'pilot on, pilotSurveys off'], [{ pilotSurveys: true }, 'pilotSurveys on, pilot off']]) {
    const p = await mk({ flags });
    await p.goto(URL); await settle(p, 1200);
    check(!surveyFetched(p) && await p.locator('#psv-offer').count() === 0 && !(await p.evaluate(() => document.getElementById('psv-style'))), `${label}: the survey module is never fetched and nothing is offered`);
    if (flags.pilot) { await p.click('[data-go="me"]'); await settle(p, 800); check(await p.locator('#me-pilot').count() === 1 && await p.locator('#me-psv').count() === 0, `${label}: Me has the pilot card but no survey card`); }
    check(await store(p) === null && !(await events(p)).some(([n]) => /^survey_/.test(n)), `${label}: nothing kept, no survey events`);
    await p.context().close();
  }
  check(fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8').includes('pilotSurveys: false') && /pilotSurveys: false/.test(fs.readFileSync(path.join(ROOT, 'js/app/core/flags.js'), 'utf8')), 'the flag ships off in config.js and flags.js');
  /* The price questions ask about the current price (owner decision, 25 December 2026: $6.99 a month, $3 a month for a
     second person; legal item P142), in every language, never the old one-off passes. */
  check(['en', 'de', 'cy'].every((l) => /6[.,]99/.test(STR[l]['pilotsurveys.q.E8']) && /\b3\b/.test(STR[l]['pilotsurveys.q.E9']) && /6[.,]99/.test(STR[l]['pilotsurveys.opt.pick.learner']) && STR[l]['pilotsurveys.price_note']
    && !['q.E8', 'q.E9', 'q.E10', 'opt.pick.learner', 'opt.pick.household'].some((k) => /£|15|25/.test(STR[l]['pilotsurveys.' + k]))), 'the price questions (E8 to E10) ask about $6.99 a month and $3 a month more in English, German and Welsh, with no old £ price');
  check(/pilotSurveys:\s*\{ off: true,\s*on: false \}/.test(fs.readFileSync(path.join(ROOT, 'js/app/core/remote-flags.js'), 'utf8')), 'the remote switches can only turn it off');

  /* ---------- 2. Offered only to pilot participants ---------- */
  {
    const p = await mk({ seed: {} });
    await p.goto(URL); await settle(p, 1200);
    check(surveyFetched(p) && !(await offer(p)), 'not in the pilot: no offer on the Road');
    await p.click('[data-go="me"]'); await settle(p, 800);
    check(await p.locator('#me-psv').count() === 0, 'and no survey card in Me');
    await p.context().close();
  }
  {
    const p = await mk({ save: Object.assign({}, DONE, { onboard: { done: false, step: 'name' }, view: 'intro' }) });
    await p.goto(URL); await settle(p, 1200);
    check(await p.locator('#psv-offer').count() === 0, 'a participant still in the first run is not interrupted');
    await p.context().close();
  }
  let p = await mk();
  await p.goto(URL);
  check(await offer(p), 'a pilot participant (a code with accounts off) gets the entry survey on the Road after the first run');
  check(/About 5 minutes/.test(await text(p, '#psv-offer')) && (await text(p, '#psv-offer')).includes(fill(EN['pilotsurveys.privacy_device'])), 'the offer says how long and where answers go');
  await p.reload(); await offer(p);
  let ev = await events(p);
  check(ev.filter(([n]) => n === 'survey_shown').length === 1 && JSON.stringify(ev.find(([n]) => n === 'survey_shown')[1]) === '{"survey":"entry","questions":6}', 'survey_shown once, with the survey and its question count only', ev);
  await p.click('[data-act="psvnotnow"]'); await settle(p);
  check(await p.locator('#psv-offer').count() === 0 && (await store(p)).entry.dismissed === true, '"Not now" puts it away');
  await p.reload(); await settle(p, 1000);
  check(await p.locator('#psv-offer').count() === 0, 'and it is not offered again');
  await openMe(p);
  check(await p.locator('#me-psv').count() === 1 && await p.evaluate(() => !!document.querySelector('#me-psv').closest('#me-sec-community, [id*="community"]')), 'it is in Me, in the Community section');
  check((await text(p, '#me-psv')).includes(EN['pilotsurveys.status_not_started']) && /Opens on .* \(day 26 of the pilot\)/.test(await text(p, '#me-psv')), 'Me: the entry survey not started, and when the exit survey opens', await text(p, '#me-psv'));

  /* ---------- 3. The form: one question a page, skip, resume, free text, export ---------- */
  await p.click('#me-psv [data-act="psvopen"][data-survey="entry"]'); await p.waitForSelector('#psv-form');
  let x = await q(p);
  check(x.id === 'S1' && x.tag === 'LEGEND' && x.legend.startsWith('Question 1 of 6') && x.legend.includes(EN['pilotsurveys.q.S1']) && x.focus, 'question 1: a fieldset whose legend says "Question 1 of 6" and the question, with focus on it', x);
  check(await p.locator('#psv-form fieldset input[type="radio"][name="psv-S1"]').count() === 3 && await p.locator('[data-act="psvback"]').count() === 0 && await p.locator('[data-act="psvskip"]').count() === 1, 'three choices as a radio group, no Back on the first page, Skip there');
  await p.check('input[name="psv-S1"][value="kitten"]'); await next(p);
  x = await q(p);
  check(x.id === 'S2' && x.legend.startsWith('Question 2 of 6') && x.focus, 'Next: question 2, focus on it', x);
  await p.check('input[name="psv-S2"][value="yes"]'); await p.fill('#psv-S2_days', '12'); await settle(p);
  await p.reload(); await p.waitForSelector('[data-go="me"]');
  await openMe(p);
  check(/question 2 of 6/.test(await text(p, '#me-psv')), 'after a reload, Me says where they stopped', await text(p, '#me-psv'));
  await p.click('#me-psv [data-act="psvopen"]'); await p.waitForSelector('#psv-form');
  check((await q(p)).id === 'S2' && await p.isChecked('input[name="psv-S2"][value="yes"]') && (await p.inputValue('#psv-S2_days')) === '12', 'Carry on: back on question 2 with the answer kept');
  await next(p);
  await p.check('input[name="psv-S3"][value="yes"]'); await p.click('[data-act="psvskip"]'); await settle(p, 120);
  x = await q(p);
  check(x.id === 'S4' && x.tag === 'LABEL' && x.legend.includes(EN['pilotsurveys.q.S4'].replace('{brand}', BRAND)), 'Skip clears the answer and moves on; a free-text question is a labelled text box', x);
  check(await p.getAttribute('#psv-S4', 'maxlength') === '1000' && (await text(p, '#psv-S4-count')) === '0 of 1,000 characters' && /psv-S4-count/.test(await p.getAttribute('#psv-S4', 'aria-describedby')), 'free text: 1,000-character limit, a counter tied to the box');
  await p.fill('#psv-S4', SECRET + ' ' + 'x'.repeat(1200)); await settle(p, 100);
  check((await p.inputValue('#psv-S4')).length === 1000 && (await text(p, '#psv-S4-count')) === '1,000 of 1,000 characters', 'typing more stops at 1,000, and the counter says so');
  await p.click('[data-act="psvback"]'); await settle(p, 120);
  check((await q(p)).id === 'S3' && !(await p.isChecked('input[name="psv-S3"][value="yes"]')), 'Back: question 3, skipped (empty)');
  await next(p); await next(p);
  check((await q(p)).id === 'S5', 'free text is optional: Next with nothing written');
  await next(p);
  x = await q(p);
  check(x.id === 'S6' && x.legend.startsWith('Question 6 of 6') && await p.locator('#psv-form fieldset.psv-row').count() === 6 && await p.locator('#psv-form fieldset.psv-row legend').count() === 6,
    'the six confidence topics on one page, each a fieldset with its own legend', x);
  check(await p.evaluate(() => { const i = document.querySelector('input[name="psv-S6-toilet"][value="1"]'); return i.closest('label').textContent.replace(/\s+/g, ' ').trim(); }) === '1 Not at all', 'the 1 says "Not at all" to a screen reader');
  check((await text(p, '[data-act="psvnext"]')) === EN['pilotsurveys.finish'], 'the last page says Finish');
  await p.click('label:has(input[name="psv-S6-toilet"][value="2"])'); await p.click('label:has(input[name="psv-S6-vet"][value="4"])'); await next(p);
  await p.waitForSelector('#psv-thanks');
  check((await text(p, '#psv-thanks')).includes(fill(EN['pilotsurveys.done_device'])) && (await store(p)).entry.done > 0, 'Finish: thanks, and with accounts off it says nothing is sent');
  const dl = p.waitForEvent('download');
  await p.click('#view [data-act="psvexport"]');
  const file = JSON.parse(fs.readFileSync(await (await dl).path(), 'utf8'));
  const e1 = file.surveys.entry;
  check(e1 && e1.finished && e1.answers.S1 === 'kitten' && e1.answers.S2 === 'yes' && e1.answers.S2_days === 12 && !('S3' in e1.answers) && e1.answers.S6.toilet === 2 && e1.answers.S6.vet === 4
    && e1.free_text.S4.startsWith(SECRET) && e1.free_text.S4.length === 1000 && !('S5' in e1.free_text) && e1.quote_consent === null && !file.surveys.exit, 'Export my answers: a JSON file with the choices, the free text apart, skipped questions absent', file);
  check(!p.asked.some((u) => /supabase|rest\/v1/.test(u)) && !p.outside.length, 'with accounts off nothing is sent anywhere', p.outside);

  /* ---------- 4. Usage statistics: no answers, no free text ---------- */
  ev = await events(p);
  const sv = ev.filter(([n]) => /^survey_/.test(n));
  check(sv.map(([n]) => n).join() === 'survey_shown,survey_started,survey_completed' && sv.every(([, pr]) => JSON.stringify(Object.keys(pr).sort()) === '["questions","survey"]' && pr.survey === 'entry' && pr.questions === 6),
    'survey_shown, survey_started and survey_completed carry only the survey and its question count', sv);
  check(!JSON.stringify(ev).includes(SECRET) && !JSON.stringify(ev).includes('kitten') && !/S6|toilet/.test(JSON.stringify(ev)), 'no event holds an answer or anything typed');
  await p.context().close();

  /* ---------- 5. The exit survey: when it opens, keyboard only ---------- */
  const entryDone = (since) => Object.assign({}, CODE, { [KEY]: { since, entry: { a: {}, at: 0, started: 1, done: Date.parse(ago(20)), dismissed: false, shown: true, synced: false } } });
  p = await mk({ seed: entryDone(ago(24)) });   // day 25
  await p.goto(URL); await settle(p, 1200);
  check(await p.locator('#psv-offer').count() === 0, 'day 25: the exit survey is not offered yet');
  await openMe(p);
  check(await p.locator('#me-psv [data-survey="exit"]').count() === 0 && /Opens on 3 March 2026 \(day 26/.test(await text(p, '#me-psv')), 'and Me says it opens tomorrow, day 26', await text(p, '#me-psv'));
  await p.evaluate(() => { TR.S.test.mc.passed = true; TR.S.test.hz.passed = true; TR.S.test.rd.passed = true; TR.S.trial.status = 'done'; TR.go('road'); });
  check(await offer(p) && (await text(p, '#psv-offer')).includes(EN['pilotsurveys.offer_title.exit']), 'finishing the course opens it at once');
  await p.context().close();
  p = await mk({ seed: entryDone(ago(9)), set: { pilotExitDay: 10 } });
  await p.goto(URL);
  check(await offer(p) && (await text(p, '#psv-offer')).includes(EN['pilotsurveys.offer_title.exit']), 'config pilotExitDay: 10 opens it on day 10');
  await p.context().close();

  p = await mk({ seed: entryDone(ago(25)) });   // day 26
  await p.goto(URL);
  check(await offer(p) && (await text(p, '#psv-offer')).includes(EN['pilotsurveys.offer_title.exit']) && (await text(p, '#psv-offer')).includes(EN['pilotsurveys.offer_body.exit']), 'day 26: the exit survey is offered on the Road');
  const tabTo = (sel, max) => tabIn(p, sel, max);
  let kb = await tabTo('#psv-offer [data-act="psvopen"]');
  await p.keyboard.press('Enter'); await p.waitForSelector('#psv-form');
  const steps = [], priceShown = {};
  for (let i = 0; i < 14; i++) {
    const cur = await q(p); steps.push(cur.id + (cur.focus ? '' : ' (no focus)'));
    if (/^E(8|9|10)$/.test(cur.id)) priceShown[cur.id] = await p.evaluate(() => { const n = document.getElementById('psv-price-note'), f = document.querySelector('#psv-form fieldset'); return !!n && !!n.getClientRects().length && f.getAttribute('aria-describedby') === 'psv-price-note' ? f.textContent.replace(/\s+/g, ' ') : ''; });
    if (!cur.focus) kb = false;
    const form = await p.evaluate(() => { const f = document.getElementById('psv-form'); return { radios: [...new Set([...f.querySelectorAll('input[type=radio]')].map((x) => x.name))], text: [...f.querySelectorAll('textarea')].map((x) => x.id) }; });
    if (cur.id === 'E7') { kb = kb && await tabTo('#psv-E7'); await p.keyboard.type('Crate before bed, ' + SECRET); }
    else if (cur.id === 'E10') { kb = kb && await tabTo('input[name="psv-E10"]'); await p.keyboard.press('Space'); }
    else if (cur.id === 'E14') { kb = kb && await tabTo('input[name="psv-E14"]'); await p.keyboard.press('Space'); }
    else if (cur.id === 'E8') { kb = kb && await tabTo('input[name="psv-E8"]'); await p.keyboard.press('Space'); await p.keyboard.press('ArrowDown'); }
    else if (form.radios.length > 1) { for (const n of form.radios.slice(0, 2)) { kb = kb && await tabTo(`input[name="${n}"]`); await p.keyboard.press('Space'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight'); } }
    kb = kb && await tabTo('[data-act="psvnext"]');
    await p.keyboard.press('Enter'); await settle(p, 150);
  }
  await p.waitForSelector('#psv-thanks', { timeout: 3000 }).catch(() => {});
  check(['E8', 'E9', 'E10'].every((k) => (priceShown[k] || '').includes(EN['pilotsurveys.price_note'])) && /\$6\.99 a month/.test(priceShown.E8) && /\$3 a month/.test(priceShown.E9) && /\$6\.99 a month/.test(priceShown.E10) && !/£/.test(Object.values(priceShown).join()),
    'E8, E9 and E10 ask about the current price ($6.99 a month, $3 a month for a second person), each with "This is a question, not an offer"', priceShown);
  check(kb && await p.locator('#psv-thanks').count() === 1 && steps.join() === 'E1,E2,E3,E4,E5,E6,E7,E8,E9,E10,E11,E12,E13,E14', 'the 14-question exit survey can be done with the keyboard only, focus on each new question', steps);
  const ex = (await store(p)).exit;
  check(ex.done > 0 && ex.a.E8 === 'probably' && ex.a.E10 === 'learner' && ex.a.E14 === 'yes' && ex.a.E4 && ex.a.E4.lessons === 3 && ex.a.E6 && ex.a.E6.toilet === 3, 'Space picks, the arrows move the choice; the answers are kept', ex.a);
  const dl2 = p.waitForEvent('download');
  await p.click('#view [data-act="psvexport"]');
  const f2 = JSON.parse(fs.readFileSync(await (await dl2).path(), 'utf8'));
  check(f2.surveys.exit.quote_consent === 'yes' && !('E14' in f2.surveys.exit.answers) && f2.surveys.exit.free_text.E7.includes('Crate before bed'), 'E14 is its own field, never among the answers; free text apart');
  ev = await events(p);
  check(ev.filter(([n]) => /^survey_/.test(n)).map(([n, pr]) => n + ':' + pr.survey + ':' + pr.questions).join() === 'survey_shown:exit:14,survey_started:exit:14,survey_completed:exit:14' && !JSON.stringify(ev).includes(SECRET),
    'exit: the same three events, 14 questions, nothing typed', ev);
  await p.context().close();

  /* ---------- 6. With accounts: sent to pilot_survey_responses, deleted from there ---------- */
  {
    const table = makeTable();
    const seed = { [PKEY]: { outbox: [], code: '', want: false, joined: { label: 'Edinburgh rescue cohort', at: ago(3) } } };
    const p = await mk({ accounts: true, user: { id: 'u-1', email: 'una@example.test' }, table, seed });
    await p.goto(URL);
    check(await offer(p) && (await text(p, '#psv-offer')).includes(fill(EN['pilotsurveys.privacy_server'])), 'signed in and in a pilot group: offered, saying answers are saved with the account');
    await p.click('#psv-offer [data-act="psvopen"]'); await p.waitForSelector('#psv-form');
    await p.check('input[name="psv-S1"][value="puppy"]'); await next(p);
    await p.click('[data-act="psvskip"]'); await settle(p, 100);
    await p.check('input[name="psv-S3"][value="yes"]'); await p.fill('#psv-S3_which', 'A book'); await next(p);
    await p.fill('#psv-S4', 'Calm nights'); await next(p); await next(p);
    await p.click('label:has(input[name="psv-S6-nights"][value="3"])'); await next(p);
    await p.waitForFunction(() => /sent/.test((document.getElementById('psv-thanks') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
    const post = table.calls.find((c) => c.method === 'POST');
    check(post && post.auth === 'Bearer tok-u-1' && post.body.survey === 'entry' && !('user_id' in post.body) && !('cohort_id' in post.body)
      && JSON.stringify(post.body.answers) === '{"S1":"puppy","S3":"yes","S6":{"nights":3}}' && JSON.stringify(post.body.free_text) === '{"S3_which":"A book","S4":"Calm nights"}' && post.body.quote_consent === null && post.body.locale === 'en',
      'Finish sends one row: choices and free text apart, no account id or group from the phone', post && post.body);
    check((await text(p, '#psv-thanks')).includes(fill(EN['pilotsurveys.done_sent'])) && (await store(p)).entry.synced === true, 'the thank-you page says it was sent');
    await openMe(p);
    check((await text(p, '#me-psv')).includes(fill(EN['pilotsurveys.status_sent'])), 'Me: sent');
    await p.click('#me-psv [data-act="psvdelete"]'); await settle(p, 500);
    check(table.calls.some((c) => c.method === 'DELETE' && /survey=in\.\(entry,exit\)/.test(c.url)) && !table.rows.length && (await store(p)).entry.done === 0 && (await text(p, '#psv-me-msg')) === EN['pilotsurveys.deleted'],
      'Delete my answers deletes them on the server and the phone');
    await p.context().close();
  }

  /* ---------- 7. The admin Surveys section ---------- */
  {
    const mod = await import(path.join(ROOT, 'js/admin/pilot-surveys.js'));
    const s = mod.surveyStats(ROWS, REPORT.cohorts);
    const toilet = s.confidence.find((c) => c.topic === 'toilet'), nights = s.confidence.find((c) => c.topic === 'nights');
    check(s.counts.entry === 3 && s.counts.exit === 3 && s.counts.both === 2 && s.counts.quoteYes === 1, 'aggregates: entry, exit, both and quote counts', s.counts);
    check(toilet.n === 2 && toilet.before === 2.5 && toilet.after === 3.5 && toilet.change === 1 && toilet.rose === 1 && nights.before === 1.5 && nights.after === 3,
      'confidence before and after: only people who did both (the exit-only and entry-only people are left out)', s.confidence);
    check(JSON.stringify(s.dist.E8.counts) === '{"definitely":1,"probably":0,"not_sure":0,"probably_not":1,"definitely_not":0}' && s.dist.E8.skipped === 1
      && s.dist.E9.counts.only_one === 1 && JSON.stringify(s.dist.E10.counts) === '{"learner":1,"household":1,"neither":1}', 'E8, E9 and E10 distributions, with skips counted apart', s.dist);
    check(s.completion.groups[0].entry === 3 && s.completion.groups[0].exit === 2 && s.completion.groups[0].both === 2 && s.completion.groups[1].exit === 1 && s.completion.joined === 14, 'completion per group against who joined', s.completion);
    const csv = mod.answersCsv(ROWS);
    check(csv.rows === 6 && !/E7|E11|E12|E13|S4|S5|S3_which|E3_other|Crate/.test(csv.text) && /"E6_toilet"/.test(csv.text) && /"wrote_text"/.test(csv.text), 'the answers CSV has the choices only, never a free-text column');
    check(mod.quotesCsv(QUOTES).rows === 1, 'the quotes CSV holds only what the quotes function returned');
    const head = csv.text.split(/\r?\n/)[0];
    check(/"completed_on"/.test(head) && !/locale|completed_at|started/.test(head) && /"2026-\d\d-\d\d"/.test(csv.text) && !/T\d\d:\d\d/.test(csv.text),
      'the answers CSV has the day each survey was finished, no time and no language column (0049)', head);
    const lc = mod.localeCounts(LOCALES);
    check(JSON.stringify(lc.langs) === '["en","cy"]' && lc.groups.length === 2 && lc.groups[0].counts.cy === 2 && lc.groups[0].total === 5 && lc.groups[1].counts.en === 1
      && mod.localeCounts(undefined).groups.length === 0 && mod.localeCounts([{ cohort_id: 'k', locale: '<b>' }]).groups.length === 0, 'languages: counts per group, odd codes left out', lc);

    const calls = [];
    const p = await mk({ admin: calls, width: 1280, seed: {} });
    await p.goto(URL + 'admin/#pilot');
    await p.waitForSelector('#pi-surveys #pi-sv-confidence', { timeout: 10000 }).catch(() => {});
    check(calls.some(([n]) => n === 'admin_pilot_surveys') && (await text(p, '#pi-sv-entry')).startsWith('3') && (await text(p, '#pi-sv-both')).startsWith('2'), 'the Pilot tab has a Surveys section with counts');
    check(/Toilet training\s+2\s+2\.5\s+3\.5\s+\+1\.0\s+1/.test(await text(p, '#pi-sv-confidence')), 'confidence before and after per topic', await text(p, '#pi-sv-confidence'));
    check(/Definitely\s+1\s+50%/.test(await text(p, '#pi-sv-E8')) && /Only one of us would use it\s+1/.test(await text(p, '#pi-sv-E9')) && /Monthly plan \+ second person, \$9\.99 a month\s+1/.test(await text(p, '#pi-sv-E10')), 'the price questions with the app\'s own wording');
    check(/Edinburgh rescue cohort\s+12\s+3 25%\s+2 17%\s+2/.test(await text(p, '#pi-sv-groups')), 'completion by group', await text(p, '#pi-sv-groups'));
    check(/Group\s+English\s+Welsh\s+Surveys/.test(await text(p, '#pi-sv-langs')) && /Edinburgh rescue cohort\s+3\s+2\s+5/.test(await text(p, '#pi-sv-langs')) && /Cardiff vets\s+1\s+0\s+1/.test(await text(p, '#pi-sv-langs')),
      'the languages as counts per group (no answer shows its own)', await text(p, '#pi-sv-langs'));
    check(!(await text(p, '#pi-surveys')).includes('Crate'), 'no free text before quotes are asked for');
    await p.click('#pi-sv-csv'); await p.waitForSelector('#dlg-reason');
    check(await p.locator('#dlg-ok').isDisabled(), 'the CSV needs a reason');
    await p.fill('#dlg-reason', 'Weekly report (test)');
    const dla = p.waitForEvent('download'); await p.click('#dlg-ok');
    const atext = fs.readFileSync(await (await dla).path(), 'utf8');
    check(calls.some(([n, a]) => n === 'admin_pilot_survey_export' && a.p_kind === 'answers' && a.p_rows === 6 && a.p_reason === 'Weekly report (test)') && atext.includes('"E8"') && !atext.includes('Crate'), 'downloaded and logged with the reason; choices only');
    await p.click('#pi-sv-quotes-btn'); await p.waitForSelector('#dlg-reason');
    await p.fill('#dlg-reason', 'Investor update (test)'); await p.click('#dlg-ok');
    await p.waitForSelector('#pi-sv-quotes', { timeout: 4000 }).catch(() => {});
    check(calls.some(([n, a]) => n === 'admin_pilot_survey_quotes' && a.p_reason === 'Investor update (test)') && (await text(p, '#pi-sv-quotes')).includes('Crate before bed'), 'quotes only on request, with a reason, from the consent-only function');
    const dlr = p.waitForEvent('download'); await p.click('#pi-csv');
    const rtext = fs.readFileSync(await (await dlr).path(), 'utf8');
    check(/"surveys","entry","Edinburgh rescue cohort","3"/.test(rtext) && /"surveys","both","Edinburgh rescue cohort","2"/.test(rtext), 'the weekly report\'s CSV has each group\'s survey counts');
    await p.setViewportSize({ width: 320, height: 800 }); await settle(p, 300);
    check(!(await overflow(p)), 'the Surveys section at 320 px: no sideways scrolling');
    await p.context().close();
    const calls2 = [];
    const p2 = await mk({ admin: calls2, flags: { pilot: true }, seed: {} });
    await p2.goto(URL + 'admin/#pilot'); await p2.waitForSelector('#pi-cohorts', { timeout: 10000 }).catch(() => {});
    await settle(p2, 500);
    check(await p2.locator('#pi-surveys').count() === 0 && !calls2.some(([n]) => /survey/.test(n)) && !p2.asked.some((u) => /pilot-surveys\.js/.test(u)), 'with the flag off the Pilot tab has no Surveys section, no call and no module');
    const dlo = p2.waitForEvent('download'); await p2.click('#pi-csv');
    check(!/"surveys"/.test(fs.readFileSync(await (await dlo).path(), 'utf8')), 'and the report CSV is as before');
    await p2.context().close();
  }

  /* ---------- 8. German and Welsh, 320 px, dark, reduced motion ---------- */
  for (const l of ['de', 'cy']) {
    check(Object.keys(STR[l]).sort().join() === Object.keys(EN).sort().join(), `${l}: the survey wording has every key`);
    const p = await mk({ lang: l, width: 320, reduce: true, dark: l === 'cy' });
    await p.goto(URL);
    check(await offer(p) && (await text(p, '#psv-offer')).includes(fill(STR[l]['pilotsurveys.offer_title.entry'])), `${l}: the offer in ${l}`);
    await p.click('#psv-offer [data-act="psvopen"]'); await p.waitForSelector('#psv-form');
    const x1 = await q(p);
    check(x1.legend.startsWith(fill(STR[l]['pilotsurveys.progress'], { n: 1, total: 6 })) && x1.legend.includes(fill(STR[l]['pilotsurveys.q.S1'])), `${l}: question 1 and its progress in ${l}`, x1);
    for (let i = 0; i < 5; i++) await next(p);
    check((await q(p)).id === 'S6' && (await text(p, '#psv-form')).includes(STR[l]['pilotsurveys.row.topic.vet']), `${l}: the confidence topics in ${l}`);
    check(!(await overflow(p)), `${l}: 320 px${l === 'cy' ? ', dark' : ''}: no sideways scrolling on the grid page`);
    check(await p.evaluate(() => [...document.querySelectorAll('#psv-form *')].every((e) => { const s = getComputedStyle(e); return s.animationName === 'none' && (s.transitionDuration === '0s' || s.transitionDuration === ''); })), `${l}: nothing animates with reduced motion`);
    const small = await p.evaluate(() => [...document.querySelectorAll('#psv-form .psv-scale label > span, #psv-form button')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 44 || r.width < 24; }).map((e) => e.textContent));
    check(!small.length, `${l}: choices and buttons are at least 44 px tall`, small);
    await p.context().close();
  }
  for (const dark of [false, true]) {
    const p = await mk({ width: 320, dark });
    await p.goto(URL); await offer(p);
    check(!(await overflow(p)), `320 px ${dark ? 'dark' : 'light'}: the offer fits`);
    await p.click('#psv-offer [data-act="psvopen"]'); await p.waitForSelector('#psv-form');
    await next(p); await next(p);
    check(!(await overflow(p)) && (await q(p)).id === 'S3', `320 px ${dark ? 'dark' : 'light'}: a page with an extra text box fits`);
    await p.focus('#psv-S3_which'); const reached = await tabIn(p, '[data-act="psvnext"]', 10);
    const ring = reached && await p.evaluate(() => { const e = document.activeElement; const s = getComputedStyle(e); return e.matches(':focus-visible') && (s.outlineStyle !== 'none' || s.boxShadow !== 'none'); });
    check(ring, `320 px ${dark ? 'dark' : 'light'}: focus is visible`);
    await p.context().close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('pilot-surveys: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
