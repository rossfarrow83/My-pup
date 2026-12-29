/* Experiments (A/B tests; experiments flag; docs/experiments.md), in the browser, with stand-ins for the remote
   switches file (flags.json), the first-party usage statistics store and the admin database.
   1. Flag off (as shipped), even with a running experiment in flags.json and usage statistics agreed: no experiments
      module or wording is fetched, the first run's headline is the control, nothing is stored or sent.
   2. Flag on, agreed to usage statistics: the definitions apply from the copy of flags.json kept at the previous start;
      the variant is the one the app's own hash gives for the install id; the headline shows it; experiment_exposure is
      sent once, with only the experiment and the variant; it is sticky across a reload (no second exposure); someone
      who started before the experiment is left out of a "new people only" one; withdrawing deletes the record and
      brings back the control.
   2b. With the first run as shipped (onboarding2 on; the other sections switch it off, as the headline point is on the
      earlier first run's "Name your puppy" screen): Meet has its own heading and no exposure is sent for the point.
   3. Flag on, not agreed (unanswered, then "No thanks"): the control, no draw, nothing stored, no event.
   4. A remote file with invalid definitions (unknown keys, bad weights, an unknown event, a denied point, a list that is
      not a list): each is ignored with its reason, the control shows, nothing is sent.
   5. The paywall explainer point (payments flag): "Always free" above the passes in variant b, below for the control;
      the prices are the same.
   6. The admin console's Experiments section under Insights (admins only, the flag): the live definitions and their
      states, results per variant from the stand-in data with the z-test, "No data yet", the warnings, the proposal
      builder (rules broken, a valid diff and download, "Change or stop"), nothing written; moderators and the flag
      off see nothing; axe.
   7. German: the variant's wording in German, no missing wording.
   Run with: NODE_PATH=$(npm root -g) node tests/experiments.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const ME = require('./lib/me');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const SUPA = 'https://proj.supabase.co';
/* The first run's headline point (onboarding.intro) is on the earlier first run's "Name your puppy" screen, so the new
   first run (onboarding2, on as shipped) is switched off here, as config.js onboarding2: false can; section 2b checks
   that as shipped the point is not shown and nothing is sent for it. */
const SHIPPED = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const CONFIG = SHIPPED + '\nwindow.TR_CONFIG.flags.onboarding2 = false;';
const STORE = (c) => c.replace('supabaseUrl: ""', `supabaseUrl: "${SUPA}"`).replace('supabaseAnonKey: ""', 'supabaseAnonKey: "anon"').replace('analytics: false', 'analytics: true');
const ON = (c) => c.replace('experiments: false', 'experiments: true');
const EN = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings-experiments.json'), 'utf8'));
const DE = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/de/strings-experiments.json'), 'utf8'));
const EN_MAIN = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings.json'), 'utf8'));
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 700) : '')); else console.log('ok', m); };

const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const INTRO = { id: 'intro-headline-1', status: 'running', point: 'onboarding.intro', variants: [{ id: 'control', weight: 50 }, { id: 'b', weight: 50 }],
  targeting: { course: ['puppy'], newUsersOnly: true }, start: day(-1), end: day(27), metric: 'onboarding_done' };
const PAYX = { id: 'paywall-free-first', status: 'running', point: 'paywall.explainer', variants: [{ id: 'control', weight: 50 }, { id: 'b', weight: 50 }], start: day(-1), end: day(27), metric: 'purchase_started' };
const FILE = (experiments, flags = {}) => ({ about: 'Live switches', flags, experiments });

(async () => {
  const model = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'js/app/features/experiments/model.js')).toString('base64'));
  /* Install ids the app's own hash puts in b, and in the control, for an experiment. */
  const idFor = (exp, want) => { for (;;) { const id = crypto.randomUUID(); if (model.assignVariant(id, exp) === want) return id; } };

  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const mk = async ({ config, remote = FILE([]), locale = 'en-GB', admin = null, rpc = null, width = 390 }) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, locale, timezoneId: 'Europe/London', serviceWorkers: 'block', acceptDownloads: true });
    const net = { asked: [], ingest: [], writes: [], info: [] };
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ contentType: 'application/json', body: '{}' }));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    await ctx.route('**/flags.json*', (r) => r.fulfill({ contentType: 'application/json', body: typeof remote === 'string' ? remote : JSON.stringify(remote) }));
    if (admin) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `(function () {
      var u = { id: "u-${admin}", email: "${admin}@trialrun.example" };
      window.TRCloud = { enabled: true, init: function () { return Promise.resolve({ ok: true, user: u }); }, user: function () { return u; },
        onChange: function () { return function () {}; }, signOut: function () { return Promise.resolve({ ok: true }); },
        accessToken: function () { return Promise.resolve({ ok: true, token: "tok-${admin}" }); } };
    })();` }));
    await ctx.route(SUPA + '/rest/v1/rpc/*', (r) => {
      const req = r.request(), name = req.url().split('/rpc/')[1], body = JSON.parse(req.postData() || '{}');
      if (name === 'analytics_ingest') { net.ingest.push(...body.p_events.map((e) => Object.assign({ install: body.p_install }, e))); return r.fulfill({ contentType: 'application/json', body: String(body.p_events.length) }); }
      if (name === 'analytics_forget') return r.fulfill({ contentType: 'application/json', body: '0' });
      if (rpc) { const out = rpc(name, body, req.headers().authorization || ''); return r.fulfill({ status: out.status || 200, contentType: 'application/json', body: JSON.stringify(out.body === undefined ? [] : out.body) }); }
      r.fulfill({ contentType: 'application/json', body: '[]' });
    });
    ctx.on('request', (r) => { net.asked.push(r.url()); if (r.method() !== 'GET' && r.url().startsWith(SUPA) && !/rpc\/(analytics_ingest|analytics_forget|my_admin_role|admin_dashboard|admin_insights|admin_experiment_results)$/.test(r.url())) net.writes.push(r.url()); });
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => {
      if (m.type() === 'info' && /experiment/.test(m.text())) net.info.push(m.text());
      if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|favicon|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.type() + ' ' + m.text());
    });
    return { ctx, p, net };
  };
  const firstRun = async (p) => {
    await p.goto(URL);
    await p.fill('#ob-name', 'Biscuit'); await p.click('button[data-act="obname"]'); await p.click('button[data-look="0"]');
    await p.click('button[data-act="obdoor"]'); await p.click('button[data-act="obdone"]');
    await p.waitForFunction(() => TR.S.view === 'road');
  };
  const agree = async (p) => { await p.waitForSelector('#an-ask'); await p.click('#an-ask button[data-act="anyes"]'); await p.waitForFunction(() => TRTelemetry.consent() === 'granted'); };
  /* Puts this phone's install id to a chosen one (as if the random id had come out that way). */
  const setId = (p, id) => p.evaluate((id) => { const r = JSON.parse(localStorage.getItem('trialrun.analytics.v1')); r.id = id; localStorage.setItem('trialrun.analytics.v1', JSON.stringify(r)); }, id);
  /* "Replay the first run", as the road item does. */
  const replay = (p) => p.evaluate(() => { Object.assign(TR.S.onboard, { step: 'name', replay: TR.S.onboard.done, done: false, cue: false }); TR.go('intro'); });
  /* Back to the Road as if the replayed first run had been finished. */
  const toRoad = (p) => p.evaluate(() => { Object.assign(TR.S.onboard, { done: true, step: 'done', replay: false }); TR.go('road'); });
  /* the content loader ties "P-plate" with a word joiner and "30 %" with a no-break space (core/content.js tie()); compare without them */
  const plain = (x) => x.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
  const headline = async (p) => (await p.evaluate(() => [document.querySelector('.intro-wrap h1').textContent, document.querySelector('.intro-wrap .lede').textContent])).map(plain);
  const exposures = async (p, net) => { await p.evaluate(() => TR.flushAnalytics && TR.flushAnalytics()); return net.ingest.filter((e) => e.name === 'experiment_exposure'); };
  const fetchedEngine = (net) => net.asked.filter((u) => /features\/experiments\/(index|model)\.js|strings-experiments\.json/.test(u));
  const axe = async (p, label, include) => {
    let a = new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true); if (include) a = a.include(include);
    const r = await a.analyze(), bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(v.id + ' ' + n.target.join(' '));
    check(!bad.length, 'axe: no WCAG 2.2 AA violations on ' + label, bad.slice(0, 6));
  };
  const CONTROL = [EN_MAIN['onboarding.name_your_puppy'], EN_MAIN['onboarding.you_will_look_after_it']], B = [EN['experiments.intro_b_title'], EN['experiments.intro_b_lede']];

  /* ---------- 1. Flag off ---------- */
  {
    const { ctx, p, net } = await mk({ config: STORE(CONFIG), remote: FILE([INTRO]) });
    await firstRun(p);
    await agree(p);
    await p.evaluate(() => TR.REMOTE_REFRESH);
    await p.reload();
    await replay(p);
    check(JSON.stringify(await headline(p)) === JSON.stringify(CONTROL), 'flag off: the first run shows its headline as it always was, with a running experiment in flags.json', await headline(p));
    check(fetchedEngine(net).length === 0, 'flag off: no experiments module or wording is fetched', fetchedEngine(net));
    check(net.asked.some((u) => /features\/experiments\/points\.js/.test(u)), 'flag off: only the list of points loads (every point shows its control)');
    check(await p.evaluate(() => typeof TR.experimentsState === 'undefined' && localStorage.getItem('trialrun.experiments.v1') === null), 'flag off: no engine and nothing stored');
    check((await exposures(p, net)).length === 0 && net.ingest.length > 0, 'flag off: no experiment_exposure among the usage statistics sent');
    await ctx.close();
  }
  { /* As shipped: no store, no analytics, nothing. */
    const { ctx, p, net } = await mk({ config: CONFIG, remote: FILE([INTRO]) });
    await p.goto(URL);
    check(JSON.stringify(await headline(p)) === JSON.stringify(CONTROL) && fetchedEngine(net).length === 0, 'as shipped: the control headline and no experiments module fetched');
    await ctx.close();
  }

  /* ---------- 2. Flag on, agreed ---------- */
  {
    const { ctx, p, net } = await mk({ config: ON(STORE(CONFIG)), remote: FILE([INTRO]) });
    await firstRun(p);
    await replay(p);
    check(JSON.stringify(await headline(p)) === JSON.stringify(CONTROL), 'flag on, not answered yet: the control (and no copy of flags.json was kept before this start)');
    await toRoad(p);
    await agree(p);
    check((await exposures(p, net)).length === 0, 'agreeing later sends no exposure for what was shown before');
    await p.evaluate(() => TR.REMOTE_REFRESH);
    const idB = idFor(INTRO, 'b');
    await setId(p, idB);
    net.asked.length = 0;
    await p.reload();
    check(fetchedEngine(net).length === 3, 'flag on: the engine, the rules and the variant wording load', fetchedEngine(net));
    const st = await p.evaluate(() => TR.experimentsState());
    check(st.running.join() === 'intro-headline-1' && st.rejected.length === 0, 'the definition from flags.json (kept at the previous start) is running', st);
    await replay(p);
    check(JSON.stringify(await headline(p)) === JSON.stringify(B), 'variant b (from the app\'s hash of the install id): the second headline and line', await headline(p));
    await p.evaluate(() => { TR.render(); TR.render(); });
    let ex = await exposures(p, net);
    check(ex.length === 1 && JSON.stringify(ex[0].props) === JSON.stringify({ experiment: 'intro-headline-1', variant: 'b' }) && ex[0].install === idB, 'experiment_exposure is sent once, with only the experiment and the variant', ex);
    check(ex.every((e) => Object.keys(e).sort().join() === 'install,locale,name,place,props,species'), 'and the usual context only (species, place, language)', ex[0]);
    const rec = await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.experiments.v1')));
    check(rec && rec.by === idB && rec.a['intro-headline-1'].v === 'b' && rec.a['intro-headline-1'].x === true, 'the draw is kept on the phone while they agree', rec);
    await axe(p, 'the first run in variant b', '#view');
    await p.reload();
    await replay(p);
    ex = await exposures(p, net);
    check(JSON.stringify(await headline(p)) === JSON.stringify(B) && ex.length === 1, 'sticky across a reload: still b, and no second exposure');
    // Someone who started before the experiment's first day is not in a "new people only" experiment.
    await p.evaluate((id) => { localStorage.removeItem('trialrun.experiments.v1'); const s = JSON.parse(localStorage.getItem('trialrun.v1')); s.onboard.t0 = Date.now() - 30 * 864e5; localStorage.setItem('trialrun.v1', JSON.stringify(s)); }, null);
    await setId(p, idFor(INTRO, 'b'));
    await p.reload();
    await replay(p);
    ex = await exposures(p, net);
    check(JSON.stringify(await headline(p)) === JSON.stringify(CONTROL) && ex.length === 1 && !(await p.evaluate(() => (JSON.parse(localStorage.getItem('trialrun.experiments.v1') || '{"a":{}}').a['intro-headline-1']))), 'started before the experiment: left out of a "new people only" experiment (control, no draw, no exposure)');
    // Back to a new person, in the control group: the control is drawn and recorded too.
    await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('trialrun.v1')); s.onboard.t0 = Date.now(); localStorage.setItem('trialrun.v1', JSON.stringify(s)); });
    const idC = idFor(INTRO, 'control');
    await setId(p, idC);
    await p.reload();
    await replay(p);
    ex = await exposures(p, net);
    check(JSON.stringify(await headline(p)) === JSON.stringify(CONTROL) && ex.length === 2 && ex[1].props.variant === 'control' && ex[1].install === idC, 'the control group is drawn and exposed too, so the groups compare', ex[1]);
    // Withdrawing in Me.
    await p.evaluate(() => TR.go('me')); await ME.openMeFor(p, '#an-me');
    await p.click('#an-me button[data-act="anoff"]');
    await p.waitForFunction(() => TRTelemetry.consent() === 'declined');
    check(await p.evaluate(() => localStorage.getItem('trialrun.experiments.v1') === null), 'withdrawing deletes the draw from the phone at once');
    await replay(p);
    check(JSON.stringify(await headline(p)) === JSON.stringify(CONTROL) && (await exposures(p, net)).length === 2, 'and brings back the control, with nothing sent');
    await ctx.close();
  }

  /* ---------- 2b. Flag on, agreed, with the first run as shipped (onboarding2): the point is not on its screens ---------- */
  {
    const OB2 = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings-onboarding2.json'), 'utf8'));
    const { ctx, p, net } = await mk({ config: ON(STORE(SHIPPED)), remote: FILE([INTRO]) });
    await p.goto(URL);
    await p.waitForSelector('#ob2-pup');
    await p.click('button[data-act="obskip"]');
    await p.waitForFunction(() => TR.S.view === 'road');
    await agree(p);
    await p.evaluate(() => TR.REMOTE_REFRESH);
    await setId(p, idFor(INTRO, 'b'));
    await p.reload();
    check((await p.evaluate(() => TR.experimentsState())).running.join() === 'intro-headline-1', 'onboarding2 on (as shipped): the experiment on the first run\'s headline is running');
    await replay(p);
    check((await headline(p))[0] === plain(OB2['onboarding2.hello.title']) && await p.locator('#ob2-pup').count() === 1, 'onboarding2 on: the replayed first run is Meet, with its own heading (the point is on the earlier first run only)', await headline(p));
    check((await exposures(p, net)).length === 0, 'onboarding2 on: no experiment_exposure is sent for a point that was not shown');
    await ctx.close();
  }

  /* ---------- 3. Flag on, not agreed ---------- */
  {
    const { ctx, p, net } = await mk({ config: ON(STORE(CONFIG)), remote: FILE([Object.assign({}, INTRO, { targeting: { course: ['puppy'] } })]) });
    await firstRun(p);
    await p.evaluate(() => TR.REMOTE_REFRESH);
    await p.reload();
    check((await p.evaluate(() => TR.experimentsState())).running.length === 1, 'not agreed: the experiment is running');
    for (let i = 0; i < 3; i++) { await replay(p); check(JSON.stringify(await headline(p)) === JSON.stringify(CONTROL), `not answered (page load ${i + 1}): the control`); await p.reload(); }
    await toRoad(p);
    await p.waitForSelector('#an-ask'); await p.click('#an-ask button[data-act="anno"]');
    await replay(p);
    check(JSON.stringify(await headline(p)) === JSON.stringify(CONTROL), '"No thanks": the control');
    check(await p.evaluate(() => localStorage.getItem('trialrun.experiments.v1') === null && Object.keys(TR.experimentsState().assigned).length === 0), 'not agreed: no draw, nothing stored');
    check((await exposures(p, net)).length === 0 && net.ingest.length === 0, 'not agreed: no exposure and nothing sent at all');
    await ctx.close();
  }

  /* ---------- 4. Invalid definitions ---------- */
  {
    const bad = [
      Object.assign({}, INTRO, { id: 'has-html', html: '<b>Name your puppy NOW</b>' }),
      Object.assign({}, INTRO, { id: 'bad-weights', variants: [{ id: 'control', weight: 80 }, { id: 'b', weight: 80 }] }),
      Object.assign({}, INTRO, { id: 'bad-metric', metric: 'clicked_buy_now' }),
      Object.assign({}, INTRO, { id: 'denied-point', point: 'test.theory.order' }),
      Object.assign({}, INTRO, { id: 'new-variant', variants: [{ id: 'control', weight: 50 }, { id: 'c', weight: 50 }] }),
      Object.assign({}, PAYX, { id: 'draft-one', status: 'draft' })
    ];
    const { ctx, p, net } = await mk({ config: ON(STORE(CONFIG)), remote: FILE(bad) });
    await firstRun(p); await agree(p);
    await p.evaluate(() => TR.REMOTE_REFRESH);
    net.info.length = 0;
    await p.reload();
    const st = await p.evaluate(() => TR.experimentsState());
    const why = Object.fromEntries(st.rejected.map((r) => [r.id, r.why]));
    check(why['has-html'] === 'unknown_key:html' && why['bad-weights'] === 'weights_not_100' && why['bad-metric'] === 'unknown_metric' && why['denied-point'] === 'unknown_point' && why['new-variant'] === 'unknown_variant',
      'invalid definitions are each ignored with their reason (unknown key, weights, event, denied point, a variant not in the code)', st.rejected);
    check(st.valid.map((v) => v.id).join() === 'draft-one' && st.running.length === 0, 'the valid draft is kept and runs for nobody', st.valid);
    check(net.info.filter((m) => /ignored/.test(m)).length === 5, 'each is noted in the console', net.info);
    await replay(p);
    check(JSON.stringify(await headline(p)) === JSON.stringify(CONTROL) && !/NOW/.test(await p.locator('#view').innerText()), 'the control shows; no text from the file reaches the screen');
    check((await exposures(p, net)).length === 0, 'and no exposure is sent');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ config: ON(STORE(CONFIG)), remote: { about: 'x', flags: {}, experiments: { id: 'intro-headline-1' } } });
    await firstRun(p); await agree(p);
    await p.evaluate(() => TR.REMOTE_REFRESH);
    await p.reload();
    const st = await p.evaluate(() => TR.experimentsState());
    check(st.rejected.length === 1 && st.rejected[0].why === 'not_a_list' && st.running.length === 0, 'a list that is not a list is ignored as a whole', st);
    await ctx.close();
  }

  /* ---------- 5. The paywall explainer ---------- */
  {
    const PAYCFG = ON(STORE(CONFIG)).replace('payments: false', 'payments: true').replace('paymentsUrl: ""', 'paymentsUrl: "https://pay.example.workers.dev"');
    const { ctx, p, net } = await mk({ config: PAYCFG, remote: FILE([PAYX]) });
    await firstRun(p); await agree(p);
    await p.evaluate(() => TR.REMOTE_REFRESH);
    const order = () => p.evaluate(() => { const v = document.getElementById('view'), at = (s) => [...v.querySelectorAll('*')].indexOf(v.querySelector(s)); return { free: at('.pay-free'), passes: at('.pay-passes'), price: [...v.querySelectorAll('.pay-price')].map((x) => x.textContent).join('|') }; });
    await setId(p, idFor(PAYX, 'control'));
    await p.reload();
    await p.evaluate(() => TR.openPaywall('l4', 'learn'));
    const c = await order();
    check(c.free > c.passes && c.passes > 0, 'paywall, control: "Always free" below the passes, as it was', c);
    await exposures(p, net); // send the control's exposure before the install id changes
    await p.evaluate(() => localStorage.removeItem('trialrun.experiments.v1'));
    await setId(p, idFor(PAYX, 'b'));
    await p.reload();
    await p.evaluate(() => TR.openPaywall('l4', 'learn'));
    const v = await order();
    check(v.free < v.passes && v.free > 0, 'paywall, variant b: "Always free" above the passes', v);
    check(v.price === c.price && /\$6\.99 a month/.test(v.price), 'the same passes at the same prices in both', { c: c.price, b: v.price });
    const ex = await exposures(p, net);
    check(ex.map((e) => e.props.variant).join() === 'control,b' && ex.every((e) => e.props.experiment === 'paywall-free-first'), 'one exposure per install, when the paywall is shown', ex.map((e) => e.props));
    await axe(p, 'the paywall in variant b', '#view');
    await ctx.close();
  }

  /* ---------- 6. The admin console ---------- */
  {
    const LIVE = FILE([
      Object.assign({}, INTRO, { start: day(-20), end: day(8) }),
      Object.assign({}, PAYX, { start: day(-10), end: day(20) }),
      { id: 'onboarding-later', status: 'draft', point: 'onboarding.intro', variants: [{ id: 'control', weight: 50 }, { id: 'b', weight: 50 }], targeting: { course: ['puppy'] }, start: day(40), end: day(60), metric: 'onboarding_done' },
      Object.assign({}, PAYX, { id: 'broken-one', weight: 3 })
    ], { cats: true });
    const RESULTS = { 'intro-headline-1': { variants: [{ variant: 'control', exposed: 1200, converted: 840 }, { variant: 'b', exposed: 1180, converted: 885 }], mixed: 0 } };
    const calls = [];
    const rpc = (name, body, auth) => {
      calls.push([name, body]);
      const role = auth === 'Bearer tok-admin' ? 'admin' : auth === 'Bearer tok-mod' ? 'moderator' : null;
      if (name === 'my_admin_role') return { body: role };
      if (name === 'admin_dashboard') return { body: { signups_weekly: [], learning: {}, certificates: {}, passes: [], partners: [], moderation: {} } };
      if (name === 'admin_insights') return { body: { from: body.p_from, to: body.p_to, installs: 0, events: 0, funnel: [], tests: [], segments: {}, daily: [], records: {} } };
      if (name === 'admin_experiment_results') { if (role !== 'admin') return { status: 400, body: { code: 'P0001', message: 'not_admin' } }; const r = RESULTS[body.p_experiment]; return { body: r ? Object.assign({ experiment: body.p_experiment, metric: body.p_metric, from: body.p_from, to: body.p_to }, r) : { experiment: body.p_experiment, variants: [], mixed: 0 } }; }
      return { body: [] };
    };
    const ADMIN_CFG = ON(STORE(CONFIG));
    const { ctx, p, net } = await mk({ config: ADMIN_CFG, remote: LIVE, admin: 'admin', rpc, width: 1280 });
    await p.goto(URL + 'admin/#insights');
    await p.waitForSelector('#ex-table');
    await p.waitForSelector('#ex-r-intro-headline-1 tbody tr');
    await p.waitForFunction(() => !document.querySelector('#ex-section .loading'));
    const rows = await p.$$eval('#ex-table tbody tr', (t) => t.map((r) => [r.dataset.exp, r.querySelector('.chip').textContent]));
    check(JSON.stringify(rows.map((r) => r[0])) === JSON.stringify(['intro-headline-1', 'paywall-free-first', 'onboarding-later']) && /^Running/.test(rows[0][1]) && /^Draft/.test(rows[2][1]), 'admin: the live definitions with their state today', rows);
    check(/broken-one/.test(await p.locator('#ex-rejected').innerText()) && /field the app does not know/.test(await p.locator('#ex-rejected').innerText()), 'admin: an invalid definition is shown as ignored by the app, with the reason');
    const res = calls.filter(([n]) => n === 'admin_experiment_results').map(([, b]) => b);
    check(res.length === 2 && res.every((x) => x.p_to <= day(0) && x.p_from) && res.find((x) => x.p_experiment === 'intro-headline-1').p_metric === 'onboarding_done', 'admin: results are asked for each experiment that has started, with its primary metric and dates', res);
    const t = model.twoProportion({ n: 1200, x: 840 }, { n: 1180, x: 885 });
    const bRow = await p.$eval('#ex-r-intro-headline-1 tr[data-variant="b"]', (r) => [...r.children].map((c) => c.textContent));
    check(bRow[1] === '1180' && bRow[2] === '885' && bRow[3] === '75.0%' && bRow[4] === '+5.0 points' && bRow[6] === t.z.toFixed(2) && bRow[7] === t.p.toFixed(3), 'admin: per variant, exposed, converted, rate, difference, z and p (two-proportion z-test)', { bRow, z: t.z, p: t.p });
    check(await p.locator('#ex-r-intro-headline-1 ~ .ex-small').count() === 0, 'admin: no small-sample note when every variant is large enough');
    check(/No data yet/.test(await p.locator('#ex-r-paywall-free-first').innerText()), 'admin: an experiment with no exposures says "No data yet"');
    check(/Small samples mislead/.test(await p.locator('#ex-warn').innerText()) && /peek/i.test(await p.locator('#ex-warn').innerText()), 'admin: the warning about small samples and peeking is always there');
    await axe(p, 'the Experiments section', '#ex-section');

    // The builder: a rule broken, then a valid proposal.
    await p.fill('#exb-id', 'paywall-free-first-2');
    await p.selectOption('#exb-point', 'paywall.explainer');
    await p.waitForSelector('#exb-w-b');
    await p.fill('#exb-w-control', '70'); await p.fill('#exb-w-b', '70');
    await p.selectOption('#exb-status', 'draft');
    await p.click('#ex-build button[type="submit"]');
    check(/add up to 100/.test(await p.locator('#ex-errors').innerText()) && await p.locator('[data-act="ex-download"]').count() === 0, 'builder: weights that do not add up to 100 are refused, with no download');
    await p.fill('#exb-w-control', '50'); await p.fill('#exb-w-b', '50');
    await p.fill('#exb-start', day(30)); await p.fill('#exb-end', day(50));
    await p.check('[data-exb="locale"][value="en"]');
    await p.selectOption('#exb-metric', 'purchase_completed');
    await p.click('#ex-build button[type="submit"]');
    await p.waitForSelector('#ex-diff');
    check(/\+ /.test(await p.locator('#ex-diff').innerText()) && /paywall-free-first-2/.test(await p.locator('#ex-diff').innerText()), 'builder: a valid proposal shows the change from the live file');
    let [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="ex-download"]')]);
    let file = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    check(dl.suggestedFilename() === 'flags.json' && file.about === 'Live switches' && file.flags.cats === true && file.experiments.length === 5
      && JSON.stringify(file.experiments[4]) === JSON.stringify({ id: 'paywall-free-first-2', status: 'draft', point: 'paywall.explainer', variants: [{ id: 'control', weight: 50 }, { id: 'b', weight: 50 }], targeting: { locale: ['en'] }, start: day(30), end: day(50), metric: 'purchase_completed' }),
      'builder: the downloaded flags.json keeps the live file and adds the new experiment', file.experiments[4]);
    // Change or stop a running one.
    await p.click('#ex-table tr[data-exp="intro-headline-1"] [data-act="ex-edit"]');
    check(await p.inputValue('#exb-status') === 'stopped' && await p.inputValue('#exb-id') === 'intro-headline-1', 'builder: "Change or stop" copies a running experiment in, set to stopped');
    await p.click('#ex-build button[type="submit"]');
    await p.waitForSelector('#ex-diff');
    [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="ex-download"]')]);
    file = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    check(file.experiments[0].id === 'intro-headline-1' && file.experiments[0].status === 'stopped' && file.experiments.length === 4, 'builder: stopping it changes only its status, in place', file.experiments.map((e) => [e.id, e.status]));
    check(net.writes.length === 0, 'admin: nothing is written anywhere (only reads)', net.writes);
    await axe(p, 'the proposal builder with a result', '#ex-section');
    await ctx.close();

    // Moderators get no Insights tab, so no experiments; with the flag off admins see Insights without the section.
    const mod = await mk({ config: ADMIN_CFG, remote: LIVE, admin: 'mod', rpc });
    await mod.p.goto(URL + 'admin/#insights');
    await mod.p.waitForSelector('.anav');
    check(await mod.p.locator('#ex-section').count() === 0, 'moderators: no Experiments section');
    await mod.ctx.close();
    const before = calls.filter(([n]) => n === 'admin_experiment_results').length;
    const off = await mk({ config: STORE(CONFIG), remote: LIVE, admin: 'admin', rpc });
    await off.p.goto(URL + 'admin/#insights');
    await off.p.waitForSelector('#in-range, #in-error, .ifilters');
    await off.p.waitForTimeout(300);
    check(await off.p.locator('#ex-section').count() === 0 && calls.filter(([n]) => n === 'admin_experiment_results').length === before, 'flag off: Insights has no Experiments section and asks for no results');
    await off.ctx.close();
  }
  { /* No data at all: the stand-in answers [] as the analytics suite's does */
    const { ctx, p } = await mk({ config: ON(STORE(CONFIG)), remote: FILE([INTRO]), admin: 'admin', rpc: (name, body, auth) => (name === 'my_admin_role' ? { body: 'admin' } : { body: [] }) });
    await p.goto(URL + 'admin/#insights');
    await p.waitForSelector('#ex-r-intro-headline-1');
    await p.waitForFunction(() => !document.querySelector('#ex-section .loading'));
    check(/No data yet/.test(await p.locator('#ex-r-intro-headline-1').innerText()), 'admin: with no data from the store it says so');
    await ctx.close();
  }

  /* ---------- 7. German ---------- */
  {
    const exp = Object.assign({}, INTRO, { id: 'intro-headline-de', targeting: { course: ['puppy'], locale: ['de'] } });
    const cfg = ON(STORE(CONFIG)) + '\nwindow.TR_CONFIG.flags.locales = ["en", "de"];';
    const { ctx, p, net } = await mk({ config: cfg, remote: FILE([exp]), locale: 'de-DE', width: 320 });
    await p.goto(URL);
    await p.fill('#ob-name', 'Bello'); await p.click('button[data-act="obname"]'); await p.click('button[data-look="0"]');
    await p.click('button[data-act="obdoor"]'); await p.click('button[data-act="obdone"]');
    await agree(p);
    await p.evaluate(() => TR.REMOTE_REFRESH);
    await setId(p, idFor(exp, 'b'));
    await p.reload();
    await replay(p);
    check(JSON.stringify(await headline(p)) === JSON.stringify([DE['experiments.intro_b_title'], DE['experiments.intro_b_lede']]), 'German: variant b in German', await headline(p));
    const ex = await exposures(p, net);
    check(ex.length === 1 && ex[0].locale === 'de' && ex[0].props.variant === 'b', 'German: one exposure, with the language as context', ex);
    check(await p.evaluate(() => document.documentElement.scrollWidth <= 320), 'German: nothing wider than 320 px');
    await ctx.close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('\nexperiments: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
