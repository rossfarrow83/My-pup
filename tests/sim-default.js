/* The realistic simulation as the default trial (sim2 is on in www/config.js and in core/flags.js): the key flows
   with the shipped config, and the upgrade from the hour-by-hour trial.
   1. A learner's whole course: lessons and tests, the simulation's quick trial through to its result, the Road,
      skills evidence and badges, and the certificate issued with a check code.
   2. Payments (payments flag): the quick trial stays free, the live trial opens the paywall at the same gate.
   3. Saves from before the simulation: a finished hour-by-hour trial keeps its certificate and its "needs met" line;
      skill levels reached are kept; a quick or live hour-by-hour trial that is still running (started with sim2 off)
      finishes in the old trial after the update, with its own reminders; then the simulation takes over.
   4. Switching it off: with sim2: false in config.js, the Trial tab is the hour-by-hour trial again; a simulation trial
      under way is kept on hold (the Road offers the quick trial instead of "Carry on") and comes back with the flag.
   5. Loading after the first screen: the Road is on screen and answers taps before the simulation has loaded (with a
      key day under way it still says "Carry on", and the skills evidence and badges are in place); the Puppy tab and a
      deep link to it show a loading state until it is there; Me catches up without being drawn again; and if it
      cannot be loaded, the old trial and the "on hold" card, never a blank screen.
   Section 1 also checks the go-ahead question on the result and the certificate's line for a realistic trial.
   Every other suite runs with the shipped config, so with the simulation; the ones that are about the hour-by-hour
   trial set sim2: false themselves. The simulation's own screens (sim-ui.js) and shared households
   (live-households.js part 4) have their own suites.
   Run with: NODE_PATH=$(npm root -g) node tests/sim-default.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
/* The legacy save from smoke.js: a finished hour-by-hour trial and a check code. */
const OLD = { v: 1, view: 'trial', name: 'Old Saver', xp: 222, match: { step: 0, a: { alone: 1, ex: 1, home: 1, groom: 0, budget: 1, exp: 0, kids: 1 }, done: true }, breed: 'lab',
  trial: { status: 'done', day: 3, hour: 22, speed: 1, paused: false, m: { food: 70, toilet: 70, play: 60, company: 80, rest: 80 }, ledger: [{ d: 1, label: 'Bed, crate, bowls, lead and toys', amount: 150 }], log: [], st: { feeds: 5, toilets: 9, plays: 4, trains: 2, accidents: 1, chews: 0, nightOk: 2, nightBad: 0, hazOk: 2, hazBad: 0, okHours: 30, wakeHours: 40 }, insured: true, pending: null, result: null, fired: [], napUntil: null, lastChew: -99, decision: 'yes' },
  learn: { done: { 3: true, 6: true }, open: null, card: 0, qi: 0, picked: null }, nation: 'sco', sco: { visit: true },
  test: { mc: { status: 'done', i: 12, ans: [0, 1, 2, 2, 2, 1, 3, 0, 3, 1, 2, 0], passed: true, score: 12, blocks: [3, 3, 3, 3] }, hz: { status: 'done', found: ['choc'], wrong: [], left: 20, passed: true, score: 6 } }, code: 'TR-OLD1-OLD2' };
/* A stand-in Android app with the local notifications plugin, recording what is scheduled. */
const NATIVE = () => { window.__sched = []; window.__cancel = [];
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { LocalNotifications: {
    requestPermissions: async () => ({ display: 'granted' }), checkPermissions: async () => ({ display: 'granted' }), getPending: async () => ({ notifications: [] }),
    cancel: async (o) => { window.__cancel.push(o); }, schedule: async (o) => { window.__sched.push(o); return {}; }, addListener: () => ({ remove() {} }) } } }; };

(async () => {
  await new Promise((r) => server.listen(0, r));
  const URL = 'http://localhost:' + server.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 400) : '')); else console.log('ok', m); };

  /* One phone, with the shipped config unless flags say otherwise; flags can change between reloads (P.flags), to load
     an old save into the new default. */
  const mk = async ({ flags = {}, config = {}, save = SAVE, init = null } = {}) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/London', locale: 'en-GB', serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    if (init) await ctx.addInitScript(init);
    const P = { flags };
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG, ${JSON.stringify(config)}); Object.assign(window.TR_CONFIG.flags, ${JSON.stringify(P.flags)});` }));
    await ctx.route('https://pay.test/**', (r) => r.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' }));
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.log = []; p.P = P;
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Service Worker registration blocked|Failed to load resource|ERR_|fonts/.test(m.text())) p.log.push(m.type() + ': ' + m.text()); });
    p.on('pageerror', (e) => p.log.push('pageerror: ' + e.message));
    p.on('dialog', (d) => d.accept());
    return p;
  };
  const noErrors = (p, where) => check(p.log.length === 0, 'no console errors or warnings: ' + where, p.log.slice(0, 5));
  const view = (p) => p.evaluate(() => TR.S.view);
  const clearCard = async (p) => { for (let i = 0; i < 4 && await p.locator('#sim-card').count(); i++) { if (!(await p.locator('[data-sim="choose"]').count())) await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('[data-sim="choose"]'); await p.waitForTimeout(150); } };
  const ALL_TESTS = () => { const S = TR.S; for (let i = 1; i <= 12; i++) S.learn.done[i] = true; ['mc', 'hz', 'rd'].forEach((k) => { S.test[k].passed = true; S.test[k].status = 'done'; }); S.test.mc.score = 12; S.test.mc.total = 12; TR.save(); TR.render(); };

  /* ---------- 1. A whole course with the simulation ---------- */
  {
    const p = await mk();
    await p.goto(URL);
    check(await p.evaluate(() => TR.FLAGS.sim2 === true && TR.simLoadedOk === true), 'as shipped, sim2 is on and the simulation loads');
    await p.evaluate(ALL_TESTS);
    await p.evaluate(() => TR.go('trial'));
    await p.waitForSelector('[data-sim="start"]');
    check(await p.locator('button[data-act="tstart"]').count() === 0, 'the Trial tab is the simulation (no hour-by-hour start button)');
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
    await p.evaluate(() => { TR.S.stop = TR.roadState().find((x) => x.its.some((i) => i.k === 'trial')).st.id; TR.go('stop'); });
    check(/Carry on/.test(await p.locator('#view').innerText()), 'the Road says carry on while the simulation is under way');
    await p.evaluate(() => TR.go('trial')); await p.waitForSelector('#sim-session');
    for (let day = 1; day <= 3; day++) {
      if (day > 1) { await p.click('[data-sim="startDay"]'); await p.waitForSelector('#sim-session'); }
      await p.click('[data-sim-session="0"]'); await clearCard(p);
      await p.click('[data-sim="endDay"]');
      if (day < 3) { await p.waitForSelector('[data-sim="toPlanner"]'); await p.click('[data-sim="toPlanner"]'); await p.click('[data-sim="runSkip"]'); await p.waitForSelector('[data-sim="startDay"]', { timeout: 20000 }); }
    }
    await p.waitForSelector('[data-sim="toResult"]'); await p.click('[data-sim="toResult"]'); await p.waitForSelector('.sim-result', { timeout: 20000 });
    const st = await p.evaluate(() => ({ trial: TR.S.trial.status, sim: TR.S.trial.sim, road: TR.S.road.trialDone, cert: TR.certReady(), care: TR.trialTotals().care, ev: TR.S.sim.result.evidence }));
    check(st.trial === 'done' && st.sim === true && st.road === true && st.cert === true, 'the simulation\'s result finishes the trial for the Road and the certificate', st);
    check(st.care > 0 && st.care <= 100, '"needs met" comes from the simulation\'s welfare share', st.care);
    /* The go-ahead question, as at the end of the hour-by-hour trial, recorded in the same place (S.trial.decision). */
    check(/Do you still want this breed\?/.test(await p.locator('#sim-goahead').innerText().catch(() => '')) && await p.evaluate(() => TR.S.trial.decision) === null, 'the result asks "Do you still want this breed?", with no answer yet');
    await p.click('[data-sim-dec="other"]');
    const dec = await p.evaluate(() => ({ d: TR.S.trial.decision, pressed: document.querySelector('[data-sim-dec="other"]').getAttribute('aria-pressed'), focus: document.activeElement && document.activeElement.dataset.simDec, shortlist: !!document.querySelector('#view [data-go="match"]') }));
    check(dec.d === 'other' && dec.pressed === 'true' && dec.focus === 'other' && dec.shortlist, '"Try another breed" is recorded as the old trial records it, keeps focus and offers the shortlist', dec);
    await p.reload(); await p.evaluate(() => TR.go('trial'));
    await p.click('[data-sim-dec="yes"]');
    check(await p.evaluate(() => TR.S.trial.decision) === 'yes' && /going ahead/i.test(await p.locator('#sim-goahead').innerText()) && await p.locator('#view [data-go="learn"]').count() === 1, 'the answer survives a reload and can be changed; "Yes" points to the lessons');
    await p.evaluate(() => TR.go('pass'));
    const pass = await p.locator('#view').innerText();
    check(/TR-[A-Z0-9]{4}-[A-Z0-9]{4}/.test(pass) && new RegExp('Needs met ' + st.care + '%').test(pass), 'the certificate issues a check code and shows the trial', pass.slice(0, 300));
    check(/realistic trial: key days at 8, 10 and 13 weeks old/.test(pass) && !/live trial over/.test(pass), 'the certificate names the realistic trial and the key days played, not a live trial', pass.slice(0, 600));
    check(await p.evaluate(() => JSON.stringify(TR.S.trial.simTrial)) === JSON.stringify({ mode: 'quick', weeks: [8, 10, 13] }), 'the key days are kept with the trial for the certificate');
    await p.evaluate(() => TR.go('me'));
    const me = await p.locator('#view').textContent();
    check(/Simulation: /.test(me) && /Puppy-proofed/.test(me) && /Kind teacher/.test(me), 'Me: the skills board lists the simulation\'s evidence, and its badges are on the shelf');
    await p.evaluate(() => TR.go('trial'));
    check(await p.locator('.sim-result').count() === 1, 'the Trial tab shows the result after a reload too');
    noErrors(p, 'whole course');
    await p.context().close();
  }

  /* ---------- 2. Payments: the gates do not change ---------- */
  {
    const p = await mk({ flags: { payments: true }, config: { paymentsUrl: 'https://pay.test' } });
    await p.goto(URL + '#trial');
    await p.waitForSelector('[data-sim="start"]');
    await p.click('[data-sim-mode="live"]'); await p.waitForTimeout(300);
    const ev = await p.evaluate(() => (TR.S.view));
    check(ev === 'paywall', 'choosing the live trial opens the paywall (gate "live")', ev);
    await p.evaluate(() => TR.go('trial')); await p.waitForSelector('[data-sim="start"]');
    if (await p.locator('[data-sim-mode="quick"]').count()) await p.click('[data-sim-mode="quick"]');
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session', { timeout: 10000 }).catch(() => {});
    check(await view(p) === 'trial' && await p.locator('#sim-session').count() === 1, 'the quick trial is free and starts');
    await p.goto(URL + '#pass');
    check(await view(p) === 'paywall', 'the certificate still needs a pass');
    await p.context().close();
  }

  /* ---------- 3. Saves from before the simulation ---------- */
  {
    const p = await mk({ save: OLD });
    await p.goto(URL);
    const o = await p.evaluate(() => ({ status: TR.S.trial.status, code: TR.S.code, care: TR.trialTotals().care, road: TR.S.road.trialDone, view: TR.S.view }));
    check(o.status === 'done' && o.code === 'TR-OLD1-OLD2' && o.care === 75 && o.road === true, 'an old save with a finished trial keeps it, its code and its "needs met" figure', o);
    await p.evaluate(() => TR.go('trial'));
    check(await p.locator('[data-sim="start"]').count() === 1, 'its Trial tab offers the simulation');
    noErrors(p, 'old finished trial');
    await p.context().close();
  }
  {
    /* Skill levels reached before are kept, though the simulation's evidence replaces the old trial's. */
    const lv = { v: 1, onboard: { done: true, step: 'done' }, breed: 'lab', match: { step: 0, a: {}, done: true }, learn: { done: { 5: true }, open: null, card: 0, qi: 0, picked: null }, onboard2: 1,
      best: { sit: -1, walk: -1, toilets: 9, feeds: 9, acc: 0, nightOk: 2, nightClean: true, nightLive: false }, qr: { 'L5.0': true }, skillLv: { toilet: 3, sleep: 2 }, skillSeeded: true, badges: { gardendoor: 1 }, badgesSeeded: true };
    lv.onboard = { done: true, step: 'done', wee: true };
    const p = await mk({ save: lv });
    await p.goto(URL);
    const s = await p.evaluate(() => ({ toilet: TR.skillLevel('toilet'), sleep: TR.skillLevel('sleep'), ev: TR.skillEv('toilet').map((e) => e[0]), badge: !!TR.S.badges.gardendoor }));
    check(s.toilet === 3 && s.sleep === 2 && s.badge, 'gold and silver reached with the old trial stay gold and silver, and badges stay', s);
    check(s.ev.some((l) => /^Simulation: /.test(l)) && !s.ev.some((l) => /6 or more toilet trips/.test(l)), 'the board lists the simulation\'s evidence instead of the old trial\'s', s.ev);
    noErrors(p, 'skill levels kept');
    await p.context().close();
  }
  {
    /* An hour-by-hour quick trial still running: it finishes in the old trial, then the simulation takes over. */
    const p = await mk({ flags: { sim2: false } });
    await p.goto(URL + '#trial');
    await p.click('button[data-act="tstart"]');
    check(await p.evaluate(() => TR.S.trial.status === 'running' && TR.S.trial.mode === 'quick'), 'set-up: an hour-by-hour quick trial is running (sim2 off)');
    p.P.flags = {}; // the update: the shipped config, with the simulation on
    await p.reload();
    check(await p.evaluate(() => TR.simLoadedOk === true && TR.S.trial.status === 'running'), 'after the switch the old trial is still running');
    await p.evaluate(() => TR.go('trial'));
    for (let i = 0; i < 6 && await p.locator('button[data-ev]').count(); i++) { await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]'); }
    check(await p.locator('button[data-act="tend"]').count() === 1 && await p.locator('[data-sim="start"]').count() === 0, 'the Trial tab carries on with it');
    await p.click('button[data-act="tend"]');
    await p.waitForTimeout(300);
    check(await p.evaluate(() => TR.S.trial.status === 'done'), 'it can be finished there');
    await p.evaluate(() => TR.go('trial'));
    check(await p.locator('[data-sim="start"]').count() === 1, 'then the Trial tab offers the simulation');
    noErrors(p, 'old quick trial');
    await p.context().close();
  }
  {
    /* An hour-by-hour live trial still running, on a phone: its reminders stay its own. */
    const p = await mk({ flags: { sim2: false }, init: NATIVE });
    await p.clock.install({ time: new Date('2026-12-14T07:50:00Z') });
    await p.goto(URL + '#trial');
    await p.click('button[data-mode="live"]');
    await p.click('button[data-act="tstart"]');
    check(await p.evaluate(() => TR.S.trial.status === 'running' && TR.S.trial.mode === 'live'), 'set-up: an hour-by-hour live trial is running (sim2 off)');
    p.P.flags = {}; // the update: the shipped config, with the simulation on
    await p.reload();
    await p.evaluate(() => TR.go('trial'));
    for (let i = 0; i < 6 && await p.locator('button[data-ev]').count(); i++) { await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]'); }
    check(await p.locator('#today').count() === 1 && await p.locator('#sim-bar, [data-sim="start"]').count() === 0, 'after the switch the old live trial carries on');
    await p.click('#rem-card [data-act="remindon"]');
    await p.waitForFunction(() => window.__sched.length > 0, null, { timeout: 5000 }).catch(() => {});
    const r = await p.evaluate(() => { const ids = new Set(TR.S.trial.live.moments.map((x) => x.id)), n = (window.__sched[window.__sched.length - 1] || { notifications: [] }).notifications; return { n: n.length, own: n.every((x) => ids.has(x.extra.moment)), inexact: n.every((x) => x.isExactNotification === false) }; });
    check(r.n > 0 && r.own && r.inexact, 'its reminders are its own moments, still inexact on Android', r);
    noErrors(p, 'old live trial');
    await p.context().close();
  }

  /* ---------- 4. Switching it off: sim2: false brings back the hour-by-hour trial for new trials ---------- */
  {
    /* Part-way through a simulation trial when the flag goes off: no "Carry on" that leads nowhere; the quick trial is
       offered, and the simulation trial is kept for when the flag comes back. */
    const p = await mk();
    await p.goto(URL + '#trial');
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
    await p.click('[data-sim-session="0"]'); await p.waitForTimeout(1500); await clearCard(p);
    await p.click('[data-sim="pause"]').catch(() => {});
    const before = await p.evaluate(() => { TR.persist(true); return { phase: TR.S.sim.phase, seed: TR.S.sim.seed, t: JSON.parse(localStorage.getItem('trialrun.v1')).sim.save.state.t }; });
    check(before.phase === 'play' && before.t > 0, 'set-up: a simulation key day is under way', before);
    p.P.flags = { sim2: false };
    await p.evaluate(() => { location.hash = 'road'; }); await p.reload();
    check(await p.evaluate(() => TR.simLoadedOk === false && TR.simPaused() === true), 'sim2 switched off: the simulation trial is on hold, not lost');
    /* the stops before the trial's count as done, so the trial is the next step */
    await p.evaluate(() => { const n = TR.roadState().find((x) => x.its.some((i) => i.k === 'trial')).st.id; for (let i = 1; i < n; i++) TR.S.road.done[i] = true; TR.render(); });
    const road = await p.locator('#view').innerText();
    check(/Your realistic trial is on hold/.test(road) && /Next step: Start the quick trial/.test(road) && !/Carry on/.test(road), 'the Road says the realistic trial is on hold and offers the quick trial, not "Carry on"', road.slice(0, 400));
    await p.evaluate(() => { TR.S.stop = TR.roadState().find((x) => x.its.some((i) => i.k === 'trial')).st.id; TR.go('stop'); });
    const stop = await p.locator('#view').innerText();
    check(/Start the quick trial/.test(stop) && !/Carry on/.test(stop) && await p.locator('#sim-paused').count() === 1, 'the trial\'s stop offers the quick trial too', stop.slice(0, 400));
    await p.click('#sim-paused [data-go="trial"]');
    check(await view(p) === 'trial' && await p.locator('button[data-act="tstart"]').count() === 1 && await p.locator('#sim-paused').count() === 1, 'it leads to the quick trial\'s set-up, which says the realistic trial is kept');
    await p.click('button[data-act="tstart"]');
    check(await p.evaluate(() => TR.S.trial.status === 'running' && TR.S.sim.phase === 'play' && TR.S.sim.seed) === before.seed, 'the quick trial runs; the simulation trial stays as it was');
    await p.evaluate(() => TR.go('road'));
    check(/Carry on with the trial/.test(await p.locator('.nextbar').innerText()), 'while the quick trial runs, the Road carries on with it');
    await p.click('button[data-go="trial"][data-next]');
    for (let i = 0; i < 6 && await p.locator('button[data-ev]').count(); i++) { await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]'); }
    await p.click('button[data-act="tend"]'); await p.waitForTimeout(300);
    noErrors(p, 'sim2 off part-way');
    p.P.flags = {};
    await p.evaluate(() => { location.hash = 'trial'; }); await p.reload();
    await p.waitForSelector('#sim-play, #sim-session', { timeout: 10000 }).catch(() => {});
    const back = await p.evaluate(() => ({ ok: TR.simLoadedOk, paused: TR.simPaused(), phase: TR.S.sim.phase, seed: TR.S.sim.seed, t: TR.sim() && TR.sim().s.t }));
    check(back.ok && !back.paused && back.phase === 'play' && back.seed === before.seed && back.t >= before.t && await p.locator('#sim-play').count() === 1, 'with sim2 back on, the simulation trial carries on where it was', back);
    noErrors(p, 'sim2 back on');
    await p.context().close();
  }
  {
    const p = await mk({ flags: { sim2: false } });
    await p.goto(URL + '#trial');
    check(await p.evaluate(() => TR.FLAGS.sim2 === false && !TR.simLoadedOk && !TR.S.sim), 'sim2: false: the simulation is not loaded');
    check(await p.locator('button[data-act="tstart"]').count() === 1 && await p.locator('[data-sim="start"]').count() === 0, 'sim2: false: the Trial tab is the hour-by-hour trial');
    noErrors(p, 'sim2 off');
    await p.context().close();
  }

  /* ---------- 5. The simulation loads after the first screen (features/simui/load.js) ---------- */
  {
    /* A returning visitor part-way through a key day, with the trial the next step on the Road. */
    const p0 = await mk();
    await p0.goto(URL + '#trial');
    await p0.click('[data-sim="start"]'); await p0.waitForSelector('#sim-session');
    await p0.click('[data-sim-session="0"]'); await p0.waitForTimeout(1500); await clearCard(p0);
    await p0.click('[data-sim="pause"]').catch(() => {});
    const mid = await p0.evaluate(() => { const n = TR.roadState().find((x) => x.its.some((i) => i.k === 'trial')).st.id; for (let i = 1; i < n; i++) TR.S.road.done[i] = true; TR.persist(true); TR.save(); return Object.assign(JSON.parse(localStorage.getItem('trialrun.v1')), { view: 'road' }); });
    await p0.context().close();
    check(mid.sim && mid.sim.phase === 'play', 'set-up: a key day under way, saved');
    /* A page whose simulation modules are held back (until p.release()) or cannot be loaded (fail). Not lib/ready: it
       waits for TR.ready, which comes only once the simulation has loaded. */
    const held = async (hash, { fail = false } = {}) => {
      const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/London', locale: 'en-GB', serviceWorkers: 'block' });
      await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, mid);
      await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG }));
      let release; const gate = new Promise((r) => { release = r; });
      await ctx.route('**/features/simui/all.js', async (r) => { if (fail) return r.abort(); await gate; return r.continue(); });
      const p = await ctx.newPage(); p.log = []; p.release = release;
      p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Service Worker registration blocked|Failed to load resource|ERR_|fonts|simulation could not be loaded/.test(m.text())) p.log.push(m.type() + ': ' + m.text()); });
      p.on('pageerror', (e) => p.log.push('pageerror: ' + e.message));
      await p.goto(URL + hash);
      await p.waitForFunction(() => window.TR && TR.interactive === true, null, { timeout: 15000 });
      return p;
    };
    const loaded = (p) => p.waitForFunction(() => TR.ready === true, null, { timeout: 15000 });
    const loadingState = (p) => p.evaluate(() => { const l = document.getElementById('sim-loading'), a = document.activeElement; return { on: !!l, busy: l && l.getAttribute('aria-busy'), status: l && (l.querySelector('[role=status]') || {}).textContent, focus: !!(a && a.closest && a.closest('#sim-loading')), tabs: document.querySelectorAll('#tabs .tab').length, current: (document.querySelector('#tabs [aria-current="page"]') || {}).textContent }; });

    /* The Road first; then the Puppy tab while the simulation is still loading. */
    {
      const p = await held('');
      const st = await p.evaluate(() => ({ view: TR.S.view, ready: TR.ready, ok: TR.simLoadedOk, paused: TR.simPaused(), road: !!document.querySelector('#road'), skills: TR.SKILLS.find((x) => x.id === 'toilet').replaced, badge: TR.BADGES.some((x) => x.id === 'simproof'), next: (document.querySelector('.nextbar') || {}).innerText || '', onHold: !!document.getElementById('sim-paused') }));
      check(st.view === 'road' && st.road && st.ready !== true && st.ok === false, 'the Road is on screen (TR.interactive) before the simulation has loaded', st);
      check(/Carry on with the trial/.test(st.next) && !st.paused && !st.onHold, 'with a key day under way it says "Carry on" while the simulation loads, not "on hold"', st);
      check(st.skills === true && st.badge === true, 'the simulation\'s skills evidence and badges are in place before it loads', st);
      await p.click('button[data-go="trial"][data-next]');
      /* The course's screens load after the Road (docs/ARCHITECTURE.md, "Screens after the Road"): a tap that comes
         before them is held and replayed, so wait for the loading state rather than reading it at once. */
      await p.waitForFunction(() => !!document.getElementById('sim-loading'), null, { timeout: 3000 }).catch(() => {});
      const ld = await loadingState(p);
      check(await view(p) === 'trial' && ld.on && ld.busy === 'true' && /Getting your puppy ready/.test(ld.status) && ld.focus && ld.tabs === 4 && /Puppy/.test(ld.current), '"Carry on" before it has loaded: the Puppy tab shows a loading state (aria-busy, a status line, focus on it, tabs in place)', ld);
      p.release(); await loaded(p);
      const after = await p.evaluate(() => { const a = document.activeElement; return { loading: !!document.getElementById('sim-loading'), play: !!document.getElementById('sim-play'), phase: TR.S.sim.phase, seed: TR.S.sim.seed, ok: TR.simLoadedOk, focus: !!(a && a.closest && a.closest('#view') && /^H[12]$/.test(a.tagName)) }; });
      check(!after.loading && after.play && after.phase === 'play' && after.seed === mid.sim.seed && after.ok && after.focus, 'once it has loaded, the key day carries on where it was, with focus on the screen\'s heading', after);
      noErrors(p, 'loading after the Road');
      await p.context().close();
    }
    /* A deep link straight into the trial, and the certificate of a simulation trial. */
    {
      const p = await held('#trial');
      const ld = await loadingState(p);
      check(await view(p) === 'trial' && ld.on && ld.busy === 'true', 'a deep link to the trial shows the loading state first', ld);
      p.release(); await loaded(p);
      check(await p.locator('#sim-loading').count() === 0 && await p.locator('#sim-play').count() === 1, 'then the key day');
      noErrors(p, 'deep link to the trial');
      await p.context().close();
    }
    /* Me while it loads: its play settings arrive without the screen being drawn again (nothing typed is lost). */
    {
      const p = await held('#me');
      await p.evaluate(() => { document.querySelector('#view > *').dataset.kept = '1'; });
      check(await p.locator('#sim-settings-me').count() === 0, 'Me before it has loaded: no play settings yet');
      p.release(); await loaded(p);
      check(await p.locator('#sim-settings-me').count() === 1 && await p.locator('#view > [data-kept="1"]').count() === 1, 'once it has loaded, Me gains the play settings in place, without being drawn again');
      noErrors(p, 'Me while loading');
      await p.context().close();
    }
    /* It cannot be loaded (offline before it was cached): the old trial, and the key day on hold. */
    {
      const p = await held('#trial', { fail: true });
      await loaded(p);
      const st = await p.evaluate(() => ({ ok: TR.simLoadedOk, paused: TR.simPaused(), loading: !!document.getElementById('sim-loading'), old: !!document.querySelector('button[data-act="tstart"]'), onHold: !!document.getElementById('sim-paused'), seed: TR.S.sim.seed }));
      check(!st.ok && st.paused && !st.loading && st.old && st.onHold && st.seed === mid.sim.seed, 'if it cannot be loaded, the Trial tab is the hour-by-hour trial and the key day is on hold, not lost', st);
      noErrors(p, 'simulation not loaded');
      await p.context().close();
    }
  }

  await b.close(); server.close();

  console.log('errors', JSON.stringify(errs));
  process.exit(errs.length ? 1 : 0);
})();
