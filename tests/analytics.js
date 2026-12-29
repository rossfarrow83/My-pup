/* Usage statistics (docs/analytics.md): consent, the event catalogue, what leaves the device, and the admin console's
   Insights tab, with stand-ins for PostHog, the first-party store (Supabase analytics_ingest), the AI question
   Worker and the admin database functions. The real database rules are checked in supabase/tests/analytics_check.sql.
   Covers:
   - the catalogue, the migration's catalogue and docs/analytics.md list the same events; every event the code sends
     is in the catalogue; the places match the app's; the device-side filter drops what is not allowed;
   - off by default: with nothing set up there is no question, no Me card and nothing is requested;
   - before anyone answers, events wait in memory: no PostHog script, no request to the store;
   - "Yes": what waited is sent, then events at the right moments (first stop, lesson, test passed, P-plate ready,
     AI question, day-1 return), each milestone once; every payload is checked for personal data;
   - turning it off in Me: the install's rows are forgotten, the id deleted, and nothing more is sent;
   - "No thanks": nothing is ever sent or kept but the choice;
   - Insights (admins only): sample counts render as accessible SVG charts with table views, light and dark; the date
     filter and presets ask for the right range; the CSV has counts only, is formula-safe and is audit-logged;
     moderators do not get the tab.
   Run with: NODE_PATH=$(npm root -g) node tests/analytics.js   (SHOTS=/some/folder saves screenshots there) */
const { chromium } = require('playwright');
const toRoom = require('./lib/firstrun');   /* the first run up to its room, as shipped (onboarding2) or switched off */
const ME = require('./lib/me');
const http = require('http'), fs = require('fs'), path = require('path');
/* The brand's colours as the browser reports them (www/brand.json), so a palette change needs no edit here. */
const BRAND_C = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'www', 'brand.json'), 'utf8')).colours;
const rgb = (h) => 'rgb(' + [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', ') + ')';
const REPO = path.join(__dirname, '..'), ROOT = path.join(REPO, 'www');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots', 'analytics');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const SUPA = 'https://proj.supabase.co', ASK = 'https://ask.example.workers.dev/';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const CONFIG_ON = CONFIG.replace('posthogKey: ""', 'posthogKey: "phc_test"').replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`)
  .replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"').replace('askUrl: ""', `askUrl: "${ASK}"`).replace('analytics: false', 'analytics: true');
const CONFIG_ADMIN = CONFIG.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"');
const PUP = 'Biscuit', QUESTION = 'Can Biscuit sleep in our bedroom at 23:30 near 12 Leith Walk?';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 700) : '')); else console.log('ok', m); };

/* ---------- Personal data checks, run on every payload that leaves the device ---------- */
const ALLOWED_EVENT_KEYS = ['name', 'props', 'species', 'place', 'locale'];
function piiProblems(name, props, extra = {}) {
  const out = [], all = Object.assign({}, props, extra);
  const s = JSON.stringify(all);
  if (/@/.test(s)) out.push('an @ (email?)');
  if (/https?:|www\./i.test(s)) out.push('an address (URL)');
  if (/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}\b|T\d{2}:\d{2}/.test(s)) out.push('a date or clock time');
  if (new RegExp(PUP, 'i').test(s) || /Leith|bedroom|Tester/i.test(s)) out.push('a name or typed text');
  for (const [k, v] of Object.entries(all)) {
    if (typeof v === 'string' && !/^([A-Za-z0-9][A-Za-z0-9_.:-]{0,39})?$/.test(v)) out.push(`${k} is not a short code: ${v}`);
    if (typeof v === 'number' && Math.abs(v) > 1e6) out.push(`${k} looks like a timestamp: ${v}`);
    if (v && typeof v === 'object') out.push(`${k} is nested`);
    if (/^(user|uid|email|name_text|ip|lat|lng|lon|time|timestamp|ts|at)$/i.test(k)) out.push(`${k} is not allowed`);
  }
  return out.map((x) => name + ': ' + x);
}

/* ---------- The admin stand-in ---------- */
const SAMPLE = (from, to) => {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1, k = Math.min(days, 30) / 30;
  const n = (x) => Math.round(x * k);
  return {
    from, to, min_group: 3, installs: n(60), events: n(2400),
    funnel: [['onboarding', 60], ['first_stop', 48], ['lesson', 41], ['test', 22], ['trial', 18], ['certificate', 15], ['purchase', 6]].map(([step, v]) => ({ step, installs: n(v) })),
    first_action: { installs: n(58), median_seconds: 21, p75_seconds: 38 }, onboarding_done: n(55), lessons_completed: n(160), certificate_issued: n(9),
    retention: { cohort: n(60), d1_eligible: n(55), d1: n(30), d7_eligible: n(40), d7: n(14), d1_7: n(26) },
    tests: [{ part: 'theory', done: n(40), passed: n(28), installs: n(30) }, { part: 'hazards', done: n(35), passed: n(26), installs: n(29) }, { part: 'reading', done: n(30), passed: n(24), installs: n(27) }],
    paywall: { shown_installs: n(30), shown: n(52), started_installs: n(10), started: n(11), completed_installs: n(6), completed: n(6), restored: 0 },
    partners: { opened: n(12), joined: n(9), sharing: n(7) },
    ai: { installs: n(20), questions: n(64), answered: n(60), failed: n(4), vet_or_emergency: n(5), consent_yes: n(21), consent_no: n(2), reported: 1 },
    sim: { installs: n(25), sessions: n(70), session_ends: n(66), median_real_seconds: 540, scenes: n(60), accidents: n(90), accidents_signalled: n(50), accidents_punished: n(3),
      decisions: n(120), hints: n(80), hints_resolved: n(55), vet_calls: n(9), vet_calls_needed: n(4), marks_hit: n(200), marks_late: n(60), debriefs: n(30) },
    sim_grades: [{ grade: 'good', n: n(70) }, { grade: 'ok', n: n(35) }, { grade: 'poor', n: n(15) }],
    sim_perf: [{ device: 'high', n: n(10), median_fps: 60 }, { device: 'low', n: n(6), median_fps: 41.5 }, { device: 'mid', n: n(9), median_fps: 57 }],
    segments: {
      species: [{ k: 'dog', installs: n(48), onboarding: n(48), first_stop: n(40), lesson: n(33), test: n(18), trial: n(15), certificate: n(12), purchase: n(5) },
        { k: 'cat', installs: n(12), onboarding: n(12), first_stop: n(8), lesson: n(8), test: n(4), trial: n(3), certificate: n(3), purchase: n(1) }],
      place: [{ k: 'eng', installs: n(30), onboarding: n(30), first_stop: n(25), lesson: n(20), test: n(11), trial: n(9), certificate: n(8), purchase: n(3) },
        { k: 'sco', installs: n(20), onboarding: n(20), first_stop: n(16), lesson: n(14), test: n(8), trial: n(6), certificate: n(5), purchase: n(2) },
        { k: '_small', installs: n(10), onboarding: n(10), first_stop: n(7), lesson: n(7), test: n(3), trial: n(3), certificate: n(2), purchase: n(1) }],
      locale: [{ k: 'en', installs: n(60), onboarding: n(60), first_stop: n(48), lesson: n(41), test: n(22), trial: n(18), certificate: n(15), purchase: n(6) }]
    },
    daily: Array.from({ length: Math.min(days, 30) }, (_, i) => ({ day: new Date(Date.parse(to) - (Math.min(days, 30) - 1 - i) * 864e5).toISOString().slice(0, 10), installs: 5 + ((i * 7) % 11) })),
    records: { certificates_issued: n(9), passes: [{ channel: 'stripe', n: n(5) }, { channel: '=HYPERLINK("x")', n: 1 }], partner_invites_created: n(20), partner_invites_accepted: n(11), partner_joins: n(10) }
  };
};
const ADMIN = { calls: [], exports: [] };
function adminRpc(name, auth, args) {
  const tok = String(auth || '').replace(/^Bearer /, ''), role = tok === 'tok-admin' ? 'admin' : tok === 'tok-mod' ? 'moderator' : null;
  ADMIN.calls.push([name, args]);
  if (!role) return { status: 401, body: { code: '42501', message: 'permission denied' } };
  if (name === 'my_admin_role') return { status: 200, body: role };
  if (name === 'admin_dashboard') return { status: 200, body: { signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: {} } };
  if (name === 'admin_insights' || name === 'admin_insights_export') {
    if (role !== 'admin') return { status: 400, body: { code: 'P0001', message: 'not_admin' } };
    if (name === 'admin_insights_export') { ADMIN.exports.push(args); return { status: 200, body: null }; }
    if (!args.p_from || !args.p_to || args.p_from > args.p_to) return { status: 400, body: { code: 'P0001', message: 'invalid_input' } };
    return { status: 200, body: SAMPLE(args.p_from, args.p_to) };
  }
  return { status: 200, body: [] };
}
const STUB = (who) => `(function () {
  var u = ${JSON.stringify(who ? { id: 'u-' + who, email: who + '@trialrun.example' } : null)};
  window.TRCloud = { enabled: true, init: function () { return Promise.resolve({ ok: true, user: u }); }, user: function () { return u; },
    onChange: function () { return function () {}; }, signOut: function () { u = null; return Promise.resolve({ ok: true }); },
    accessToken: function () { return Promise.resolve(u ? { ok: true, token: "tok-${who}" } : { ok: false }); } };
})();`;

(async () => {
  /* ---------- 1. The catalogue, the migration and the docs agree; the code sends only listed events ---------- */
  const { ANALYTICS_EVENTS, ANALYTICS_PLACES, cleanEvent, cleanContext } = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'js/app/features/analytics/catalogue.js')).toString('base64'));
  const names = Object.keys(ANALYTICS_EVENTS).sort();
  const sql = fs.readFileSync(path.join(REPO, 'supabase/migrations/0014_analytics.sql'), 'utf8');
  // 0014 seeds the catalogue; later migrations add their own events with more inserts
  const MIG = path.join(REPO, 'supabase/migrations');
  const sqlCat = {};
  for (const f of fs.readdirSync(MIG).filter((n) => /^\d{4}_.*\.sql$/.test(n)).sort()) {
    const src = fs.readFileSync(path.join(MIG, f), 'utf8');
    for (let i = src.indexOf('insert into public.analytics_catalogue'); i >= 0; i = src.indexOf('insert into public.analytics_catalogue', i + 1)) {
      const seed = src.slice(i, src.indexOf(';', i));
      for (const m of seed.matchAll(/\('([a-z0-9_]+)', '(\{[^']*\})'\)/g)) sqlCat[m[1]] = JSON.parse(m[2]);
    }
  }
  check(JSON.stringify(Object.keys(sqlCat).sort()) === JSON.stringify(names), `the migrations' catalogue lists the same ${names.length} events`, names.filter((n) => !sqlCat[n]).concat(Object.keys(sqlCat).filter((n) => !ANALYTICS_EVENTS[n])));
  check(names.every((n) => JSON.stringify(sqlCat[n]) === JSON.stringify(ANALYTICS_EVENTS[n])), 'with the same properties and types', names.filter((n) => JSON.stringify(sqlCat[n]) !== JSON.stringify(ANALYTICS_EVENTS[n])));
  const doc = fs.readFileSync(path.join(REPO, 'docs/analytics.md'), 'utf8');
  const docNames = [...new Set([...doc.matchAll(/^\| `([a-z0-9_]+)` \|/gm)].map((m) => m[1]))].sort();
  check(JSON.stringify(docNames) === JSON.stringify(names), 'docs/analytics.md lists every event, and no others', names.filter((n) => !docNames.includes(n)).concat(docNames.filter((n) => !names.includes(n))));
  const docProps = names.filter((n) => Object.keys(ANALYTICS_EVENTS[n]).some((k) => !new RegExp('^\\| `' + n + '` \\|[^\\n]*`' + k + '`', 'm').test(doc)));
  check(docProps.length === 0, 'and every property of each event', docProps);
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'vendor' ? [] : walk(path.join(d, e.name))) : /\.js$/.test(e.name) ? [path.join(d, e.name)] : []));
  const sent = new Map();
  // the app and the question box (js/cloud.js uses event: for Realtime, which is not analytics)
  for (const f of walk(path.join(ROOT, 'js/app')).concat([path.join(ROOT, 'js/ask.js')])) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\b(?:track|tel)\(\s*"([a-z][a-z0-9_]*)"|\bevent:\s*"([a-z][a-z0-9_]*)"/g)) sent.set(m[1] || m[2], path.relative(ROOT, f));
  }
  const unlisted = [...sent.keys()].filter((n) => !ANALYTICS_EVENTS[n]);
  check(sent.size > 40 && unlisted.length === 0, `every event the code sends (${sent.size}) is in the catalogue`, unlisted.map((n) => n + ' in ' + sent.get(n)));
  const unused = names.filter((n) => !sent.has(n));
  check(unused.length === 0, 'and every catalogue event is sent somewhere', unused);
  const places = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en', f), 'utf8')).items.map((x) => x.id).sort();
  const sqlPlaces = (sql.match(/select array\[([^\]]+)\]/) || [])[1].match(/'([a-z-]+)'/g).map((x) => x.slice(1, -1)).sort();
  check(JSON.stringify(places('places.json')) === JSON.stringify([...ANALYTICS_PLACES].sort()) && JSON.stringify(places('cat-places.json')) === JSON.stringify([...ANALYTICS_PLACES].sort())
    && JSON.stringify(sqlPlaces) === JSON.stringify([...ANALYTICS_PLACES].sort()), 'the places allowed are exactly the app\'s 20 places (app, kitten course, migration)');
  check(cleanEvent('made_up', { a: 1 }) === null && cleanEvent('trial started', {}) === null, 'device filter: events not in the catalogue are dropped');
  const c1 = cleanEvent('skill_level', { skill: 'Sam Tester', level: 'good', email: 'sam@example.com' });
  check(JSON.stringify(c1) === '{"name":"skill_level","props":{"level":"good"}}', 'device filter: free text and unlisted properties are left out', c1);
  const c2 = cleanEvent('sim_accident', { ageWeeks: 9.456, minutesSinceTrip: 12.6, signalled: 'yes', cause: 'late' });
  check(JSON.stringify(c2.props) === '{"ageWeeks":9.46,"minutesSinceTrip":13,"cause":"late"}', 'device filter: numbers rounded to their type, wrong types left out', c2);
  check(cleanEvent('lesson_completed', { lesson: Date.now() }).props.lesson === undefined, 'device filter: a timestamp-sized number is refused');
  check(JSON.stringify(cleanContext({ species: 'dog', place: 'EH3 5LR', locale: 'en-GB' })) === '{"species":"dog"}', 'context: only the species, one of the 20 places and a two-letter language');

  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const net = { ingest: [], forget: [], ph: [], phScript: 0, ask: 0, outside: [] };
  const mk = async (config, { width = 390, height = 844, scheme = 'light', admin = null } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height }, timezoneId: 'Europe/London', locale: 'en-GB', colorScheme: scheme, acceptDownloads: true });
    // Playwright tries the newest route first, so this catch-all goes first.
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => { const u = r.request().url(); if (!u.startsWith(SUPA)) net.outside.push(u); r.fulfill({ contentType: 'application/json', body: '{}' }); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    if (admin !== null) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB(admin) }));
    await ctx.exposeFunction('__ph', (ev) => { net.ph.push(ev); });
    await ctx.route('https://eu-assets.i.posthog.com/**', (r) => { net.phScript++; r.fulfill({ contentType: 'text/javascript', body: `window.posthog = { opts: null, out: false,
      init: function (k, o) { this.opts = o; }, opt_out_capturing: function () { this.out = true; }, reset: function () {},
      capture: function (n, p) { if (this.out) return; var ev = { event: n, properties: Object.assign({ $current_url: location.href, $pathname: location.pathname, $referrer: "https://www.example.com/?q=Biscuit", $set: { email: "x@y.z" } }, p) };
        var o = this.opts || {}; if (o.sanitize_properties) ev.properties = o.sanitize_properties(ev.properties, n); if (o.before_send) ev = o.before_send(ev); if (ev) window.__ph(JSON.parse(JSON.stringify(ev))); } };` }); });
    await ctx.route(SUPA + '/rest/v1/rpc/*', (r) => {
      const req = r.request(), name = req.url().split('/rpc/')[1], body = JSON.parse(req.postData() || '{}'), h = req.headers();
      if (name === 'analytics_ingest') { net.ingest.push({ body, auth: h.authorization, apikey: h.apikey }); return r.fulfill({ contentType: 'application/json', body: String(body.p_events.length) }); }
      if (name === 'analytics_forget') { net.forget.push(body); return r.fulfill({ contentType: 'application/json', body: '0' }); }
      const out = adminRpc(name, h.authorization, body);
      r.fulfill({ status: out.status, contentType: 'application/json', body: JSON.stringify(out.body) });
    });
    await ctx.route(ASK + '**', (r) => { net.ask++; r.fulfill({ contentType: 'application/json', body: JSON.stringify({ answer: 'Yes, near you at first is kind [1].', sources: [{ title: 'Guide', url: 'https://example.org/guide' }], safety: 'ok', id: '11111111-2222-4333-8444-555555555555' }) }); });
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    return { ctx, p };
  };
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name), fullPage: true });
  const firstRun = async (p) => {
    await p.goto(URL);
    await toRoom(p, { name: PUP, look: 0 });   /* the first run as shipped (onboarding2: Meet, About you), then its room */
    await p.click('button[data-act="obdoor"]'); await p.click('button[data-act="obdone"]');
    await p.waitForFunction(() => TR.S.view === 'road');
  };
  const reset = () => { net.ingest.length = 0; net.forget.length = 0; net.ph.length = 0; net.phScript = 0; };
  const ingested = () => net.ingest.flatMap((x) => x.body.p_events);

  /* ---------- 2. Off by default ---------- */
  {
    reset();
    const { ctx, p } = await mk(CONFIG);
    await firstRun(p);
    check(await p.locator('#an-ask').count() === 0, 'off by default: no question on the Road when nothing is set up');
    await p.evaluate(() => TR.go('me'));
    check(await p.locator('#an-me').count() === 0, 'off by default: no usage statistics card in Me');
    check(await p.evaluate(() => TRTelemetry.available() === false && TRTelemetry.consent() === 'unset' && !localStorage.getItem('trialrun.analytics.v1') && !localStorage.getItem('trialrun.analytics.marks.v1')), 'off by default: nothing set up, nothing stored');
    check(net.phScript === 0 && net.ingest.length === 0, 'off by default: nothing is requested');
    await ctx.close();
  }

  /* ---------- 3. Asked, then "Yes" ---------- */
  let installId = null;
  {
    reset();
    const { ctx, p } = await mk(CONFIG_ON);
    await firstRun(p);
    await p.waitForSelector('#an-ask');
    check(await p.locator('#an-ask button[data-act="anyes"]').count() === 1 && await p.locator('#an-ask button[data-act="anno"]').count() === 1, 'the Road asks once the first run is done, with Yes and No thanks of equal standing');
    const askText = await p.locator('#an-ask').innerText();
    check(/name/i.test(askText) && /email/i.test(askText) && /random number/i.test(askText) && /change your mind/i.test(askText), 'the question says what is sent, what never is, the random id and how to change it');
    await shot(p, 'ask-road.png');
    await p.evaluate(() => { const S = TR.S; S.breed = TR.BREEDS[0].id; S.match.done = true; S.learn.done[1] = S.learn.done[2] = true; TR.render(); });
    await p.waitForTimeout(300);
    check(net.phScript === 0 && net.ingest.length === 0 && net.ph.length === 0, 'before an answer: no PostHog script and nothing sent, though events happened (first run, first stop)');
    check(await p.evaluate(() => TRTelemetry.consent() === 'unset' && !localStorage.getItem('trialrun.analytics.v1') && !localStorage.getItem('trialrun.analytics.marks.v1')), 'before an answer: nothing about usage is stored on the device beyond this tab');
    /* A reload before the answer (choosing the kitten or rescue course makes one): what waits is kept in this tab's
       session storage, still not sent, and a milestone already waiting is not counted again (docs/pilot-dryrun.md). */
    const heldBefore = await p.evaluate(() => JSON.parse(sessionStorage.getItem('trialrun.analytics.held.v1')).events.map((e) => e.name));
    await p.reload(); await p.waitForSelector('#an-ask'); await p.waitForTimeout(300);
    const heldAfter = await p.evaluate(() => JSON.parse(sessionStorage.getItem('trialrun.analytics.held.v1')).events.map((e) => e.name));
    check(heldBefore.includes('onboarding_start') && heldBefore.includes('app_opened') && heldAfter.filter((n) => n === 'app_opened').length === 1 && heldAfter.filter((n) => n === 'onboarding_start').length === 1
      && net.ingest.length === 0 && net.phScript === 0, 'a reload before the answer keeps what waits (this tab only), sends nothing and counts day 0 once', heldAfter);
    await p.click('#an-ask button[data-act="anyes"]');
    await p.waitForFunction(() => window.posthog && window.posthog.opts);
    check(await p.locator('#an-ask').count() === 0, '"Yes" closes the question');
    const rec = await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.analytics.v1')));
    installId = rec && rec.id;
    check(rec && rec.granted === true && rec.version === 'analytics-1' && UUID.test(installId) && typeof rec.at === 'number', 'the choice is kept with its version and time, and a random install id is made', rec);
    const phOpts = await p.evaluate(() => { const o = window.posthog.opts; return { persistence: o.persistence, autocapture: o.autocapture, pageview: o.capture_pageview, rec: o.disable_session_recording, id: o.bootstrap && o.bootstrap.distinctID }; });
    check(phOpts.persistence === 'memory' && phOpts.autocapture === false && phOpts.pageview === false && phOpts.rec === true && phOpts.id === installId, 'PostHog loads only now: memory only, no autocapture, page views or recording, the install id as its id', phOpts);
    await p.evaluate(() => TR.flushAnalytics());
    const held = ingested().map((e) => e.name);
    check(['onboarding_start', 'onboarding_first_action', 'onboarding_done', 'app_opened', 'stop_completed'].every((n) => held.includes(n)) && held.filter((n) => n === 'app_opened').length === 1
      && await p.evaluate(() => !sessionStorage.getItem('trialrun.analytics.held.v1')), 'what waited (across the reload) is sent after "Yes", day 0 once, and nothing is left waiting (first run, time to first action, day 0, first stop)', held);
    check(net.ingest.every((x) => x.body.p_install === installId && x.apikey === 'anon' && x.auth === 'Bearer anon'), 'the store gets the install id and the public key only, never a session');
    const opened = ingested().find((e) => e.name === 'app_opened');
    check(opened && opened.props.days === 0 && opened.species === 'dog' && opened.place === 'eng' && opened.locale === 'en', 'app_opened: day 0, with species, place and language', opened);
    const first = ingested().find((e) => e.name === 'onboarding_first_action');
    check(first && Number.isInteger(first.props.seconds) && first.props.seconds >= 0 && first.props.seconds < 600, 'time to first action is a whole number of seconds', first);
    check(ingested().filter((e) => e.name === 'stop_completed').map((e) => e.props.stop).join() === '1', 'the first stop is sent once, as stop 1');

    // Moments after agreeing: a lesson, the test passed, the P-plate ready, an AI question, a return on day 1.
    reset();
    await p.evaluate(() => TR.finishLesson(3));
    await p.evaluate(() => { const S = TR.S; S.test.mc.passed = S.test.hz.passed = S.test.rd.passed = true; TR.render(); });
    await p.evaluate(() => { TR.S.trial.status = 'done'; TR.render(); TR.render(); });
    await p.evaluate(() => { TR.S.view = 'learn'; TR.S.learn.open = null; TR.render(); });
    await p.waitForSelector('#tr-ask-q');
    await p.fill('#tr-ask-q', QUESTION); await p.click('.tr-ask button[type=submit]');
    await p.waitForFunction(() => document.querySelectorAll('.tr-ask-turn, .tr-ask .answer, .tr-ask li').length > 0 || !document.querySelector('.tr-ask [aria-busy="true"]'));
    await p.waitForTimeout(200);
    await p.evaluate(() => TR.flushAnalytics());
    // The next day: the first run started yesterday, and the app is opened again.
    await p.evaluate(() => { const m = JSON.parse(localStorage.getItem('trialrun.analytics.marks.v1')); m.opened = 'yesterday'; localStorage.setItem('trialrun.analytics.marks.v1', JSON.stringify(m)); TR.S.onboard.t0 = Date.now() - 864e5; TR.save(); });
    await p.reload();
    await p.evaluate(() => TR.flushAnalytics());
    const now = ingested();
    const count = (n) => now.filter((e) => e.name === n).length;
    check(count('lesson_completed') === 1 && now.find((e) => e.name === 'lesson_completed').props.lesson === 3, 'a finished lesson is sent at that moment');
    check(count('test_passed') === 1, 'passing all three test parts is sent once, however often the screen is drawn');
    check(count('certificate_earned') === 1, 'the P-plate being ready is sent once');
    const aq = now.find((e) => e.name === 'ai_question');
    check(net.ask === 1 && aq && aq.props.result === 'answered' && aq.props.safety === 'ok' && aq.props.turn === 1, 'an AI question is sent as its outcome only', aq);
    check(now.some((e) => e.name === 'app_opened' && e.props.days === 1), 'coming back the next day sends app_opened with days 1 (day-1 return)');
    check(net.ph.length >= now.length && net.ph.every((e) => !Object.keys(e.properties).some((k) => /^\$(current_url|pathname|referrer|host)/.test(k)) && !e.$set), 'PostHog gets the same events with the page address, referrer and $set removed', net.ph.slice(0, 2));
    await shot(p, 'learn-after-yes.png');

    // Turning it off in Me.
    const beforeOff = net.ingest.length;
    await p.evaluate(() => TR.go('me'));
    await ME.openMeFor(p, '#an-me');   /* in its section of Me (meGroups) */
    await p.waitForSelector('#an-me');
    check(/On since/.test(await p.locator('#an-me').innerText()), 'Me shows usage statistics as on, with the date');
    await shot(p, 'me-on.png');
    await p.click('#an-me button[data-act="anoff"]');
    await p.waitForFunction(() => /Turned off/.test(document.querySelector('#an-me-msg')?.textContent || ''));
    check(net.forget.length === 1 && net.forget[0].p_install === installId, 'turning it off asks the store to forget this install', net.forget);
    check(await p.evaluate(() => { const r = JSON.parse(localStorage.getItem('trialrun.analytics.v1')); return r.granted === false && !('id' in r) && !localStorage.getItem('trialrun.analytics.marks.v1') && TRTelemetry.installId() === null; }), 'the install id and the milestone marks are deleted from the device');
    check(await p.evaluate(() => window.posthog.out === true), 'PostHog stops capturing');
    const phBefore = net.ph.length;
    await p.evaluate(() => { TR.finishLesson(4); TRTelemetry.track('signed_in'); return TR.flushAnalytics(); });
    check(net.ingest.length === beforeOff && net.ph.length === phBefore, 'after turning it off nothing more is sent');
    await p.reload();
    await p.evaluate(() => TR.go('road'));
    check(await p.locator('#an-ask').count() === 0, 'and the Road does not ask again');
    await p.evaluate(() => TR.go('me'));
    await ME.openMeFor(p, '#an-me');   /* in its section of Me (meGroups) */
    await p.click('#an-me button[data-act="anon"]');
    const again = await p.evaluate(() => TRTelemetry.installId());
    check(UUID.test(again) && again !== installId, 'turning it back on makes a new install id, unlinked to the old one');
    await ctx.close();
  }

  /* ---------- 4. "No thanks" ---------- */
  {
    reset();
    const { ctx, p } = await mk(CONFIG_ON);
    await firstRun(p);
    await p.waitForSelector('#an-ask');
    check(await p.evaluate(() => !!sessionStorage.getItem('trialrun.analytics.held.v1')), 'before the answer, events wait on this tab');
    await p.click('#an-ask button[data-act="anno"]');
    check(await p.locator('#an-ask').count() === 0, '"No thanks" closes the question');
    check(await p.evaluate(() => !sessionStorage.getItem('trialrun.analytics.held.v1')), '"No thanks" throws away what was waiting, from the tab too');
    await p.evaluate(() => { TR.finishLesson(1); const S = TR.S; S.test.mc.passed = S.test.hz.passed = S.test.rd.passed = true; TR.render(); return TR.flushAnalytics(); });
    await p.reload();
    await p.evaluate(() => TR.flushAnalytics());
    check(net.phScript === 0 && net.ingest.length === 0 && net.ph.length === 0, '"No thanks": no PostHog script and nothing is ever sent, now or after a reload');
    check(await p.evaluate(() => { const r = JSON.parse(localStorage.getItem('trialrun.analytics.v1')); return r.granted === false && !r.id && !localStorage.getItem('trialrun.analytics.marks.v1'); }), '"No thanks": only the choice itself is kept');
    check(await p.locator('#an-ask').count() === 0, 'and the Road does not ask again');
    await p.evaluate(() => TR.go('me'));
    await ME.openMeFor(p, '#an-me');   /* in its section of Me (meGroups) */
    check(/Off\. Nothing about how you use the app is sent/.test(await p.locator('#an-me').innerText()) && await p.locator('#an-me button[data-act="anon"]').count() === 1, 'Me says it is off and offers to turn it on');
    await ctx.close();
  }

  /* ---------- 5. Every payload, checked for personal data ---------- */
  {
    reset();
    const { ctx, p } = await mk(CONFIG_ON);
    await firstRun(p);
    await p.click('#an-ask button[data-act="anyes"]');
    // A busy session: names typed everywhere, then many moments, through the real code paths.
    await p.evaluate((pup) => {
      const S = TR.S; S.pup.name = pup; S.name = 'Sam Tester'; S.share = Object.assign(S.share || {}, { me: 'Sam Tester', withName: true });
      TR.track('share_card', { method: 'link', stops: 3, name: true, who: 'Sam Tester' });
      TR.track('skill_level', { skill: 'feeding', level: 'Sam Tester' });
      TR.track('lesson_completed', { lesson: 5, email: 'sam@example.com', at: new Date().toISOString(), when: Date.now() });
      TR.track('local_link_opened', { type: 'https://example.com/12 Leith Walk' });
      TR.track('trial_finished', { day: 3, household: 2, mode: 'quick', note: 'Biscuit was great' });
      TR.track('not_an_event', { anything: 1 });
      TR.finishLesson(6); S.learn.done[3] = true;
      S.test.mc.passed = S.test.hz.passed = S.test.rd.passed = true; S.trial.status = 'done'; TR.render();
      return TR.flushAnalytics();
    }, PUP);
    await p.waitForFunction(() => window.posthog && window.posthog.opts);
    await p.waitForFunction(() => true);
    await p.waitForTimeout(300);
    const evs = ingested(), problems = [];
    for (const x of net.ingest) {
      if (!UUID.test(x.body.p_install) || Object.keys(x.body).sort().join() !== 'p_events,p_install') problems.push('batch shape ' + Object.keys(x.body));
      for (const e of x.body.p_events) {
        const extra = Object.keys(e).filter((k) => !ALLOWED_EVENT_KEYS.includes(k));
        if (extra.length) problems.push(e.name + ': extra keys ' + extra);
        if (!ANALYTICS_EVENTS[e.name]) problems.push('unknown event ' + e.name);
        if (Object.keys(e.props).some((k) => !(k in ANALYTICS_EVENTS[e.name]))) problems.push(e.name + ': unlisted property');
        problems.push(...piiProblems(e.name, e.props, { species: e.species, place: e.place, locale: e.locale }));
      }
    }
    for (const e of net.ph) problems.push(...piiProblems(e.event, Object.fromEntries(Object.entries(e.properties).filter(([k]) => !k.startsWith('$') || !/^\$(lib|lib_version|insert_id)$/.test(k)))));
    check(evs.length >= 8 && problems.length === 0, `no personal data in any payload (${net.ingest.length} batch(es), ${evs.length} events to the store, ${net.ph.length} to PostHog)`, problems);
    check(!evs.some((e) => e.name === 'not_an_event'), 'an event not in the catalogue never leaves the device');
    const share = evs.find((e) => e.name === 'share_card');
    check(share && JSON.stringify(share.props) === '{"method":"link","stops":3,"name":true}', 'share_card keeps only whether a name was on the card (true/false), never the name', share);
    const lf = evs.find((e) => e.name === 'local_link_opened');
    check(lf && !('type' in lf.props), 'a free-text value is dropped from an event', lf);
    await ctx.close();
  }
  check(net.outside.filter((u) => !/posthog|ask\.example/.test(u)).length === 0, 'nothing else is contacted', net.outside);

  /* ---------- 6. Insights in the admin console ---------- */
  {
    ADMIN.calls.length = 0;
    const { ctx, p } = await mk(CONFIG_ADMIN, { width: 1366, height: 900, admin: 'admin' });
    await p.goto(URL + 'admin/#insights');
    await p.waitForSelector('#in-funnel svg');
    check(await p.locator('.anav [data-tab="insights"]').count() === 1, 'admins get the Insights tab');
    const first = ADMIN.calls.filter(([n]) => n === 'admin_insights');
    const today = new Date().toISOString().slice(0, 10), d30 = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
    check(first.length === 1 && first[0][1].p_to === today && first[0][1].p_from === d30, 'the default range is the last 30 days', first);
    const bars = await p.locator('#in-funnel .ibar-row').count();
    check(bars === 7, 'the funnel has seven steps, onboarding to purchase', bars);
    check(await p.locator('#in-funnel svg[role="img"]').count() === 1 && await p.evaluate(() => { const s = document.querySelector('#in-funnel svg'); return s.getAttribute('aria-labelledby').split(' ').every((id) => document.getElementById(id) && document.getElementById(id).textContent.trim()); }), 'charts are labelled images with a description');
    const funnelText = await p.locator('#in-funnel').innerText();
    check(/Started the first run/.test(funnelText) && /Bought a pass/.test(funnelText) && /10%/.test(funnelText), 'each bar has its label, count and share as text', funnelText.slice(0, 300));
    check(await p.locator('#in-funnel title').first().textContent() === 'Started the first run: 60 (100%)', 'each bar has a hover title');
    await p.click('#in-funnel summary');
    check(await p.locator('#in-funnel-table tbody tr').count() === 7, '"Show as a table" gives the same numbers as a table');
    check(await p.locator('#in-d1 b').innerText() === '55%' && await p.locator('#in-d7 b').innerText() === '35%', 'day-1 and day-7 return as shares of those whose day has come');
    check(await p.locator('#in-retention .ibar-row').count() === 4 && /Back on any day 1 to 7/.test(await p.locator('#in-retention').innerText()) && /65%/.test(await p.locator('#in-retention').innerText()),
      'next to exactly day 7, back on any day 1 to 7 (0047), as a share of those whose day 7 has come', await p.locator('#in-retention').innerText());
    check(await p.locator('#in-first b').innerText() === '21 s', 'median time to first action');
    check((await p.locator('#in-tests').innerText()).includes('70%'), 'test pass rate per part');
    check(await p.locator('#in-paywall .ibar-row').count() === 3 && await p.locator('#in-partners .ibar-row').count() === 3, 'paywall views to purchases, and partner invite conversions');
    check(/64/.test(await p.locator('#in-ai').innerText()) && /70/.test(await p.locator('#in-sim').innerText()), 'AI helper use and simulation counts');
    check(await p.locator('#in-by-species tbody tr').count() === 2 && /Kitten/.test(await p.locator('#in-by-species').innerText()) && /fewer than 3/.test(await p.locator('#in-by-place').innerText()), 'by species, place (small groups merged) and language');
    check(await p.locator('#in-daily svg rect.ibar').count() === 30, 'installs per day as columns');
    check(/stripe: 5/.test(await p.locator('#in-records').innerText()), 'counts from the service records');
    const fill = await p.evaluate(() => getComputedStyle(document.querySelector('#in-funnel .ibar')).fill);
    check(fill === rgb(BRAND_C.light.green), 'bars use the brand green in light mode', fill);
    await shot(p, 'insights-light.png');

    // The date filter and presets.
    await p.fill('#in-from', '2026-11-01'); await p.fill('#in-to', '2026-11-07');
    await p.click('form[data-form="insights"] button[type="submit"]');
    await p.waitForFunction(() => /2026-11-01 to 2026-11-07/.test(document.querySelector('#in-range') ? document.querySelector('#in-range').textContent : ''));
    const last = ADMIN.calls.filter(([n]) => n === 'admin_insights').pop()[1];
    check(last.p_from === '2026-11-01' && last.p_to === '2026-11-07', 'the date filter asks for the chosen range', last);
    check(await p.locator('#in-daily svg rect.ibar').count() === 7, 'and the charts redraw for it');
    await p.fill('#in-from', '2026-11-09'); await p.fill('#in-to', '2026-11-08');
    const n0 = ADMIN.calls.length;
    await p.click('form[data-form="insights"] button[type="submit"]');
    check(ADMIN.calls.length === n0 && /on or before/.test(await p.locator('#in-error').innerText()), 'a backwards range is refused before asking the server');
    await p.click('button[data-act="in-preset"][data-days="7"]');
    await p.waitForFunction(() => document.querySelectorAll('#in-daily svg rect.ibar').length === 7 && !document.querySelector('#in-error'));
    const p7 = ADMIN.calls.filter(([n]) => n === 'admin_insights').pop()[1];
    check(p7.p_to === today && (Date.parse(p7.p_to) - Date.parse(p7.p_from)) / 864e5 === 6, '"Last 7 days" asks for 7 days to today', p7);

    // The CSV.
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#in-csv')]);
    const csv = fs.readFileSync(await dl.path(), 'utf8');
    const lines = csv.replace(/^﻿/, '').trim().split(/\r\n/);
    check(lines[0] === '"section","measure","group","value"' && lines.length > 100, 'the CSV has a header and one row per count', lines.slice(0, 3));
    check(lines.some((l) => l === '"funnel","onboarding","","14"') && lines.some((l) => l === '"by_species","installs","cat","3"'), 'it holds the funnel and the groups');
    check(!/@|[0-9a-f]{8}-[0-9a-f]{4}-/.test(csv) && lines.every((l) => l.split('","').length === 4), 'counts only: no emails or install ids');
    check(lines.some((l) => l.includes(`"'=HYPERLINK`)), 'a value that could run as a spreadsheet formula is made safe');
    check(ADMIN.exports.length === 1 && ADMIN.exports[0].p_rows === lines.length - 1 && ADMIN.exports[0].p_from === p7.p_from, 'the download is recorded in the audit log with its row count', ADMIN.exports);
    check(/Downloaded \d+ row/.test(await p.locator('#amsg').innerText()), 'and the admin is told so');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk(CONFIG_ADMIN, { width: 1366, height: 900, scheme: 'dark', admin: 'admin' });
    await p.goto(URL + 'admin/#insights');
    await p.waitForSelector('#in-funnel svg');
    const [fill, lab, track] = await p.evaluate(() => ['.ibar', '.ilab', '.itrack'].map((s) => getComputedStyle(document.querySelector('#in-funnel ' + s)).fill));
    check(fill === rgb(BRAND_C.dark.green) && lab === rgb(BRAND_C.dark.ink) && track === rgb(BRAND_C.dark['green-soft']), 'dark mode: the charts take the dark colours', [fill, lab, track]);
    await shot(p, 'insights-dark.png');
    await p.setViewportSize({ width: 390, height: 844 });
    check(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'at 390 px wide the tab fits without sideways scrolling');
    await shot(p, 'insights-390.png');
    await ctx.close();
  }
  {
    ADMIN.calls.length = 0;
    const { ctx, p } = await mk(CONFIG_ADMIN, { width: 1366, height: 900, admin: 'mod' });
    await p.goto(URL + 'admin/#insights');
    await p.waitForSelector('.anav');
    check(await p.locator('.anav [data-tab="insights"]').count() === 0 && !ADMIN.calls.some(([n]) => n === 'admin_insights'), 'moderators do not get the Insights tab, and it is not loaded for them');
    await ctx.close();
  }

  await b.close(); server.close();
  if (errs.length) { console.error('errors', errs); process.exit(1); }
  console.log('\nall analytics checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
