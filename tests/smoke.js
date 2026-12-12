const { chromium } = require('playwright');
const ME = require('./lib/me');   /* Me in sections (meGroups): opens the section holding a control first */
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www'), DIR = path.join(__dirname, 'shots') + path.sep;
fs.mkdirSync(DIR, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const URL = 'http://localhost:5179/';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const playSimQuickTrial = require('./lib/sim');
(async () => {
  await new Promise((r) => server.listen(5179, r));
  const b = await chromium.launch();
  const errs = [];
  /* flags: feature flags served over www/config.js (the shipped config otherwise, where sim2, the simulation, is on). */
  const mk = async (flags) => {
    const ctx = await b.newContext({ viewport: { width: 400, height: 820 }, deviceScaleFactor: 1 });
    if (flags) await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});` }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    await p.addInitScript(() => window.addEventListener('DOMContentLoaded', () => { try { for (const k in PACE) PACE[k].m = 0.3; } catch (e) { /* not the app */ } }));
    p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/fonts|ERR_|net::/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    return p;
  };
  let p = await mk();
  const shot = (n, full) => p.screenshot({ path: `${DIR}shot-${n}.png`, fullPage: false });
  /* Screens now sit under four tabs (Road, Puppy, Learn, Me). The test and the record are stops 9 and 10 on the Road. */
  const nav = async (v) => {
    if (v === 'test' || v === 'pass') { await p.click('.tab[data-go="road"]'); await p.click(`[data-stop="${v === 'test' ? 9 : 10}"]`); await p.click(`#view .items [data-go="${v}"] >> nth=0`); }
    else await p.click(`.tab[data-go="${v}"]`);
  };
  const overflow = async (n) => { const o = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#view *')].some(e => e.getBoundingClientRect().right > window.innerWidth + 1)); if (o) errs.push('OVERFLOW ' + n); };
  await p.goto(URL);
  // a new visitor gets the first run; skip it here (tests/road.js covers it)
  await p.click('button[data-act="obskip"]');
  await nav('me'); await ME.openMeFor(p, '#juris'); await p.selectOption('#juris', 'sco'); await nav('road');
  // daily check-in: today's answer starts a streak; an answer the day after a 4-day streak makes 5
  { const a = await p.evaluate(() => bankQ(S.daily.q).a); await p.click(`button[data-daily="${a}"]`);
    const first = await p.evaluate(() => ({ streak: S.daily.streak, last: S.daily.last === today() }));
    await shot('daily'); await overflow('daily');
    await p.evaluate(() => { S.daily.last = yesterday(); S.daily.day = yesterday(); S.daily.streak = 4; render(); });
    const a2 = await p.evaluate(() => bankQ(S.daily.q).a); await p.click(`button[data-daily="${a2}"]`);
    console.log('daily', JSON.stringify({ first, second: await p.evaluate(() => ({ streak: S.daily.streak, best: S.daily.best })) })); }
  await shot('home'); await overflow('home');
  await nav('me'); await overflow('me'); await nav('road');
  await p.click('button[data-go="match"]');
  for (const a of [1, 1, 1, 0, 1, 0, 0]) await p.click(`button[data-ans="${a}"]`);
  await p.click('button[data-pick="cockapoo"]');
  // the trial is the realistic simulation (sim2, on by default); the hour-by-hour trial is further down, with sim2 off
  if (!(await p.locator('[data-sim="start"]').count()) || await p.locator('button[data-act="tstart"]').count()) errs.push('SIM the Trial tab should be the simulation by default');
  await shot('sim-idle'); await overflow('sim-idle');
  { const r = await playSimQuickTrial(p, async (n) => { if (/key day|debrief|result/.test(n)) await shot(n.replace(/ /g, '-')); await overflow(n); });
    console.log('sim trial', JSON.stringify(Object.assign(r, { total: await p.evaluate(() => trialTotals()) })));
    if (!(r.status === 'done' && r.sim && r.roadDone && r.phase === 'result')) errs.push('SIM the simulation\'s quick trial should finish the trial for the Road ' + JSON.stringify(r)); }
  await p.click('#view button[data-go="learn"]');
  // all twelve lessons, as card decks: read each card, do the thing to try by tapping, answer the check correctly
  for (let n = 1; n <= 12; n++) {
    await p.click(`button[data-lesson="${n}"]`);
    const info = await p.evaluate((n) => ({ d: deck(n).map((c) => c.k), T: TRY[n], a: checkQ(n).a }), n);
    if (info.d.length < 5 || info.d.length > 7) errs.push(`lesson ${n} has ${info.d.length} cards`);
    for (const k of info.d) {
      if (k === 'try') {
        const T = info.T;
        if (T.kind === 'sort') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-sort="${i}:${T.items[i][1]}"]`);
        if (T.kind === 'feel') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-feel="${i}:${T.items[i][2]}"]`);
        if (T.kind === 'spot') for (let i = 0; i < T.items.length; i++) if (T.items[i][1]) await p.click(`button[data-spot="${i}"]`);
        if (T.kind === 'order') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-ord="${i}"]`);
        else await p.click('button[data-act="trycheck"]');
        if (!/All right/.test(await p.locator('#dcard').innerText())) errs.push(`lesson ${n}: thing to try not all right`);
        await overflow('lesson' + n + '-try');
      }
      if (k === 'check') { await p.click(`button[data-lq="${info.a}"]`); if (n === 7) await shot('lesson'); }
      await p.click('button[data-act="lnext"]');
    }
    if (!(await p.evaluate((n) => !!S.learn.done[n], n))) errs.push(`lesson ${n} not marked done`);
    await overflow('lesson' + n);
    await p.click('button[data-act="lclose"]');
  }
  // snack game: first answer by swiping, the rest by tapping, one wrong on purpose
  await p.click('button[data-lesson="snack"]');
  await shot('snack'); await overflow('snack');
  { const safe = await p.evaluate(() => SNACKS[S.snack.order[0]].safe); const bx = await (await p.$('#snack-card')).boundingBox();
    await p.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await p.mouse.down(); await p.mouse.move(bx.x + bx.width / 2 + (safe ? 150 : -150), bx.y + bx.height / 2, { steps: 8 }); await p.mouse.up();
    await p.click('button[data-act="snacknext"]'); }
  for (let i = 1; i < 10; i++) { const safe = await p.evaluate(() => SNACKS[S.snack.order[S.snack.i]].safe); await p.click(`button[data-snack="${i === 4 ? (safe ? 0 : 1) : (safe ? 1 : 0)}"]`); if (i === 4) await shot('snack-wrong'); await p.click('button[data-act="snacknext"]'); }
  console.log('snack', await p.evaluate(() => JSON.stringify({ right: S.snack.right, done: S.snack.done, best: S.snack.best })));
  await p.click('button[data-act="lclose"]');
  await p.click('button[data-lesson="ad"]');
  for (const i of [0, 1, 2, 3, 4]) await p.click(`button[data-adline="${i}"]`);
  await p.click('button[data-act="adcheck"]');
  await shot('ad'); await overflow('ad');
  await p.click('button[data-act="lclose"]');
  await nav('test');
  await shot('test'); await overflow('test');
  await p.click('button[data-act="pracstart"]');
  for (let i = 0; i < 3; i++) { const a = await p.evaluate(() => bankQ(S.prac.cur).a); await p.click(`button[data-pq="${i === 1 ? (a + 1) % 4 : a}"]`); if (i === 1) await shot('practice'); await p.click('button[data-act="pracnext"]'); }
  await p.click('button[data-act="pracend"]');
  await p.click('button[data-act="mcstart"]');
  const n = await p.evaluate(() => S.test.mc.qs.length);
  for (let i = 0; i < n; i++) { const a = await p.evaluate(() => bankQ(S.test.mc.qs[S.test.mc.i].id).a); if (i === 0) await shot('mc'); await p.click(`button[data-tq="${i === 3 ? (a + 1) % 4 : a}"]`); }
  console.log('mc', await p.evaluate(() => JSON.stringify({ sc: S.test.mc.score, bl: S.test.mc.blocks, pass: S.test.mc.passed, sco: S.test.mc.qs.some(q => q.id === 'l9') })));
  await p.click('button[data-pace="slow"]');
  await p.click('button[data-act="hzstart"]');
  console.log('hz seconds on slow', await p.evaluate(() => S.test.hz.left));
  for (const id of ['choc', 'grapes', 'pills', 'cable', 'door', 'carrot', 'gum']) await p.click(`button[data-obj="${id}"]`);
  await p.click('button[data-act="rdstart"]');
  // clip 1: one early tap, then step in at the first sign
  await p.click('button[data-act="rdstep"]');
  await p.waitForFunction(() => S.test.rd.frame === 2); await shot('clip'); await overflow('clip');
  await p.click('button[data-act="rdstep"]');
  await shot('clipreview'); await overflow('clipreview');
  await p.click('button[data-act="rdnext"]');
  // clip 2: one sign late
  await p.waitForFunction(() => S.test.rd.frame === 3); await p.click('button[data-act="rdstep"]');
  await p.click('button[data-act="rdnext"]');
  // clip 3: at first sign
  await p.waitForFunction(() => S.test.rd.frame === 2); await p.click('button[data-act="rdstep"]');
  await p.click('button[data-act="rdnext"]');
  console.log('rd', await p.evaluate(() => JSON.stringify(S.test.rd)));
  await p.evaluate(() => document.querySelector('#view').scrollTo(0, 9999)); await shot('testdone');
  await nav('pass');
  await p.fill('#owner-name', 'Sam Example');
  await p.click('button[data-jstep="sco:visit"]');
  await p.click('button[data-jstep="g:see"]');
  await shot('pass'); await overflow('pass');
  await p.evaluate(() => document.querySelector('#view').scrollTo(0, 9999)); await shot('pass2');
  const allJ = await p.evaluate(() => JURIS.map((j) => j.id)); console.log('places', allJ.length);
  for (const j of allJ) {
    await nav('me'); await ME.openMeFor(p, '#juris'); await p.selectOption('#juris', j);
    for (const v of ['learn', 'test', 'pass']) { await nav(v); await overflow(v + '-' + j); }
  }
  await nav('me'); await ME.openMeFor(p, '#juris'); await p.selectOption('#juris', 'fr'); await nav('learn'); await shot('rules-france');
  await nav('pass'); await p.evaluate(() => document.querySelector('#view').scrollTo(0, 9999)); await shot('steps-france');
  await nav('me'); await ME.openMeFor(p, '#juris'); await p.selectOption('#juris', 'sco');
  const fontsOk = await p.evaluate(async () => { await document.fonts.ready; return ['Bricolage Grotesque', 'Atkinson Hyperlegible'].map((f) => document.fonts.check('16px "' + f + '"')); });
  console.log('fonts', JSON.stringify(fontsOk)); if (fontsOk.includes(false)) errs.push('FONTS not loaded');
  console.log('final', await p.evaluate(() => JSON.stringify({ all: allPassed(), xp: S.xp, code: S.code, lessons: lessonsDone() })));

  // missed clip path: let one clip run out
  await nav('test');
  await p.click('button[data-act="rdstart"]');
  await p.waitForFunction(() => S.test.rd.status === 'review', null, { timeout: 30000 });
  console.log('missed', await p.evaluate(() => JSON.stringify({ pick: S.test.rd.picks, sc: S.test.rd.scores })));
  await shot('missed');

  // the hour-by-hour trial, with the simulation switched off (sim2: false): anyone who started one before the
  // simulation became the default finishes it there, and a deployer can still choose it
  p = await mk({ sim2: false });
  await p.goto(URL);
  await p.click('button[data-act="obskip"]');
  await nav('road');
  await p.click('button[data-go="match"]');
  for (const a of [1, 1, 1, 0, 1, 0, 0]) await p.click(`button[data-ans="${a}"]`);
  await p.click('button[data-pick="cockapoo"]');
  await p.click('button[data-act="careradd"]');
  await p.fill('input[data-carer="0"]', 'Sam');
  await p.fill('input[data-carer="1"]', 'Alex');
  await shot('trialidle'); await overflow('trialidle');
  await p.evaluate(() => document.querySelector('#view').scrollTo(0, 9999)); await shot('trialidle2');
  await p.click('button[data-act="tstart"]');
  await p.click('button[data-act="pause"]');
  await p.click('button[data-pace="fast"]');
  // drag the food bowl onto the room
  { const it = await (await p.$('.item[data-do="feed"]')).boundingBox(), sc = await (await p.$('#scene')).boundingBox();
    const f0 = await p.evaluate(() => S.trial.st.feeds); await p.evaluate(() => { S.trial.m.food = 40; });
    await p.mouse.move(it.x + it.width / 2, it.y + it.height / 2); await p.mouse.down(); await p.mouse.move(sc.x + sc.width / 2, sc.y + sc.height / 2, { steps: 10 });
    await shot('drag'); await p.mouse.up();
    console.log('drag feeds', f0, '->', await p.evaluate(() => S.trial.st.feeds)); }
  await shot('scene'); await overflow('scene');
  // pet the puppy, step one hour by hand, then the training game
  await p.click('#live-dog'); await p.click('#live-dog');
  const petted = await p.evaluate(() => ({ fx: document.querySelectorAll('.fx').length, pet: S.trial.petHour >= 0 }));
  await p.click('button[data-act="step"]');
  const stepped = await p.evaluate(() => S.trial.hour);
  if (await p.evaluate(() => !!S.trial.pending)) { await p.click('button[data-ev="0"]'); await p.click('button[data-act="evdone"]'); }
  // walk game: the right call at every moment except one
  await p.click('button[data-do="walk"]');
  await shot('walk-intro'); await overflow('walk-intro');
  await p.click('button[data-act="walkgo"]');
  for (let k = 0; k < 6; k++) {
    await p.waitForFunction((k) => S.trial.walk && S.trial.walk.i === k && !S.trial.walk.answered, k);
    const cue = await p.evaluate(() => S.trial.walk.cues[S.trial.walk.i]);
    const good = await p.evaluate((c) => WALK[c].good, cue);
    if (k === 1) await shot('walk-cue');
    await p.click(`button[data-call="${k === 2 ? (good === 'keep' ? 'stop' : 'keep') : good}"]`);
    if (k === 2) await shot('walk-fb');
  }
  await p.waitForFunction(() => S.trial.walk && S.trial.walk.phase === 'done');
  const walk = await p.evaluate(() => S.trial.walk.res);
  await p.click('button[data-act="walkdone"]');
  console.log('walk', JSON.stringify({ walk, toilet: await p.evaluate(() => S.trial.m.toilet), walks: await p.evaluate(() => S.trial.st.walks) }));
  await p.click('button[data-do="train"]');
  await shot('train-intro'); await overflow('train-intro');
  for (let r = 0; r < 3; r++) {
    await p.click('button[data-act="trgo"]');
    if (r === 0) { await p.click('button[data-act="mark"]'); continue; } // too early on purpose
    await p.waitForFunction(() => S.trial.tr && S.trial.tr.phase === 'sit');
    if (r === 1) await shot('train-sit');
    await p.click('button[data-act="mark"]');
  }
  await shot('train-done'); await overflow('train-done');
  const tr = await p.evaluate(() => ({ hits: S.trial.tr.hits, res: S.trial.tr.res }));
  await p.click('button[data-act="trdone"]');
  // hand the puppy to Alex's phone, take over there, then take it back here
  await p.click('button[data-handto="1"]');
  const link = await p.inputValue('#hand-link');
  await shot('handover'); await overflow('handover');
  /* Alex's phone has the shipped config (the simulation on): a hand-over of an hour-by-hour trial still works there */
  { const p2 = await mk(); await p2.goto(link); await p2.waitForSelector('button[data-act="take"]');
    await p2.screenshot({ path: `${DIR}shot-take.png` });
    const want = await p.evaluate(() => ({ day: S.trial.day, hour: S.trial.hour, feeds: S.trial.st.feeds }));
    await p2.click('button[data-act="take"]');
    const got = await p2.evaluate(() => ({ view: S.view, day: S.trial.day, hour: S.trial.hour, feeds: S.trial.st.feeds, duty: S.house.duty, people: S.house.people, paused: S.trial.paused }));
    console.log('handover', link.length, 'chars', JSON.stringify({ want, got })); await p2.close(); }
  await p.click('button[data-act="handback"]');
  { const p3 = await mk(); await p3.goto(URL + '#take=zNotARealLink'); await p3.waitForFunction(() => /could not be read/.test(document.body.innerText));
    console.log('bad link handled', await p3.evaluate(() => S.view)); await p3.close(); }
  await p.click('button[data-act="pause"]');
  console.log('play', JSON.stringify({ petted, stepped, tr, trains: await p.evaluate(() => S.trial.st.trains) }));
  /* Play on with the clock running. The hour can move on between reading the state and a click (on a slow machine an
     event card can replace the room first, and the care buttons are gone until it is answered): a care click then
     gives up after a few seconds and the next turn reads the state again, as a person would look again. */
  const care = (sel) => p.locator(sel).click({ timeout: 4000 }).then(() => true, () => false);
  let handed = false;
  for (let i = 0; i < 400; i++) {
    const st = await p.evaluate(() => ({ s: S.trial.status, pend: S.trial.pending, res: !!S.trial.result, m: S.trial.m, d: S.trial.day, h: S.trial.hour }));
    if (st.s === 'done') break;
    if (st.pend) { if (st.res) await p.click('button[data-act="evdone"]'); else await p.click('button[data-ev="0"]'); continue; }
    if (i === 6) { await shot('trial'); await overflow('trial'); }
    if (st.d === 2 && st.h > 12 && !handed) handed = await care('button[data-duty="1"]');
    if (st.m.toilet < 45 && !(await care('button[data-do="toilet"]'))) continue;
    if (st.m.food < 45 && !(await care('button[data-do="feed"]'))) continue;
    if (st.m.play < 45 && !(await care('button[data-do="play"]'))) continue;
    if (st.m.rest < 25 && !(await care('button[data-do="nap"]'))) continue;
    await p.waitForTimeout(350);
  }
  console.log('trial', await p.evaluate(() => JSON.stringify({ by: S.trial.by, status: S.trial.status, total: trialTotals(), xp: S.xp })));
  await p.evaluate(() => document.querySelector('#view').scrollTo(0, 420)); await shot('trialdone'); await overflow('trialdone');
  await p.click('button[data-dec="yes"]');

  // saved progress from the previous version must still load
  p = await mk();
  await p.addInitScript(() => {
    const old = { v: 1, view: 'test', name: 'Old Saver', xp: 222, ranking: true, match: { step: 0, a: { alone: 1, ex: 1, home: 1, groom: 0, budget: 1, exp: 0, kids: 1 }, done: true }, breed: 'lab',
      trial: { status: 'done', day: 3, hour: 22, speed: 1, paused: false, m: { food: 70, toilet: 70, play: 60, company: 80, rest: 80 }, ledger: [{ d: 1, label: 'Bed, crate, bowls, lead and toys', amount: 150 }], log: [], st: { feeds: 5, toilets: 9, plays: 4, trains: 2, accidents: 1, chews: 0, nightOk: 2, nightBad: 0, hazOk: 2, hazBad: 0, okHours: 30, wakeHours: 40 }, insured: true, pending: null, result: null, fired: [], napUntil: null, lastChew: -99, decision: 'yes' },
      learn: { done: { 3: true, 6: true }, open: null, card: 0, qi: 0, picked: null }, nation: 'sco', sco: { visit: true },
      test: { mc: { status: 'done', i: 12, ans: [0, 1, 2, 2, 2, 1, 3, 0, 3, 1, 2, 0], passed: true, score: 12, blocks: [3, 3, 3, 3] }, hz: { status: 'done', found: ['choc'], wrong: [], left: 20, passed: true, score: 6 } }, code: 'TR-OLD1-OLD2' };
    localStorage.setItem('trialrun.v1', JSON.stringify(old));
  });
  await p.goto(URL);
  await p.screenshot({ path: `${DIR}shot-legacy-test.png` });
  const legacyIntro = await p.evaluate(() => ({ view: S.view, done: S.onboard.done }));
  if (legacyIntro.view !== 'test' || !legacyIntro.done) errs.push('LEGACY save should skip the first run and keep its view ' + JSON.stringify(legacyIntro));
  for (const v of ['road', 'trial', 'learn', 'me', 'pass', 'test']) await nav(v);
  console.log('legacy', await p.evaluate(() => JSON.stringify({ nation: S.nation, jsteps: S.jsteps, name: S.name, xp: S.xp, mc: S.test.mc.passed, tot: S.test.mc.total, hz: S.test.hz.passed, rd: S.test.rd.status, lessons: lessonsDone(), code: S.code, house: S.house })));
  await p.click('button[data-act="mcstart"]');
  console.log('legacy retake qs', await p.evaluate(() => S.test.mc.qs.length));

  // saved progress with missing fields (old saves, partial saves, the App Review demo account's seed, a damaged
  // simulation result): nothing on the Road, the record, Me or the trial's result says "undefined", "null", "NaN" or
  // "[object Object]", and nothing fails to draw. Breed answers that were not kept say "Not answered"; a finished
  // trial whose figures were not kept says its summary is not available instead of "Needs met 0% ... £0.00".
  {
    const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'store', 'screenshots.json'), 'utf8')).demoState.state;
    const passedAll = { mc: { status: 'done', passed: true, score: 18, total: 20 }, hz: { status: 'done', passed: true, found: ['choc', 'grapes', 'pills', 'cable', 'door', 'gum'] }, rd: { status: 'done', passed: true, score: 2 } };
    const v2 = { v: 1, ver: 2, onboard: { done: true, step: 'done' }, breed: 'lab' };
    const STATES = {
      /* the App Review seed as it is, and with the test and the trial marked done (as the demo's certificate stop) */
      review: { flags: null, state: SEED, pass: { answered: 0 } },
      reviewPassed: { flags: null, state: Object.assign({}, SEED, { test: passedAll, trial: { status: 'done' } }), pass: { answered: 0, noSummary: true } },
      /* an old save: the questions done before answers were kept, a finished hour-by-hour trial without its figures */
      oldSave: { flags: { sim2: false }, state: { v: 1, name: 'Old Saver', match: { step: 0, done: true }, breed: 'lab', trial: { status: 'done', day: 3, hour: 22, ledger: null }, test: passedAll }, pass: { answered: 0, noSummary: true }, trial: /The trial summary is not available/ },
      /* a partial save: answers out of range or empty, a sim live trial without its counts, a hazard list lost, a gap in the household */
      partial: { flags: null, state: Object.assign({}, v2, { name: null, match: { a: { alone: 7, ex: null, home: 1 }, done: true }, house: { people: [null, 'Alex'], duty: 0 }, trial: { status: 'done', sim: true, simTrial: { mode: 'live' } }, test: { mc: passedAll.mc, hz: { status: 'done', passed: true, found: null }, rd: passedAll.rd } }), pass: { answered: 1, noSummary: true } },
      /* a simulation result saved without its lines or totals */
      simResult: { flags: null, state: Object.assign({}, v2, { match: { a: { alone: 1, ex: 1, home: 1, groom: 1, budget: 1, exp: 0, kids: 1 }, done: true }, trial: { status: 'done', sim: true, simTrial: { mode: 'quick', weeks: [] } }, sim: { phase: 'result', mode: 'quick', result: { days: [] } } }), pass: { answered: 5, noSummary: true }, trial: /The trial summary is not available/ },
      /* the kitten course (cats flag): the cat-type questions done with no answers kept, a finished kitten trial without its figures */
      kitten: { flags: { cats: true }, state: Object.assign({}, v2, { species: 'cat', speciesSet: true, trackSet: true, breed: null, cat: { ctype: { a: {}, done: true }, trial: { status: 'done', m: { food: 50, litter: 50, play: 50, company: 50, rest: 50 }, st: null, ledger: null } }, test: passedAll }), pass: { answered: 0, noSummary: true } }
    };
    const BAD = /\b(undefined|null|NaN)\b|\[object Object\]/;
    for (const [name, c] of Object.entries(STATES)) {
      const q = await mk(c.flags);
      await q.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, c.state);
      await q.goto(URL);
      const seen = {};
      for (const v of ['road', 'pass', 'me', 'trial']) {
        try { await q.evaluate((v) => TR.go(v), v); } catch (e) { errs.push(`MISSING ${name}: ${v} could not be drawn: ${e.message.split('\n')[0]}`); continue; }
        await q.waitForTimeout(250);
        seen[v] = await q.evaluate(() => document.body.innerText);
        const bad = seen[v].split('\n').filter((l) => BAD.test(l));
        if (bad.length) errs.push(`MISSING ${name}: ${v} shows ${JSON.stringify(bad.slice(0, 5))}`);
      }
      const rec = seen.pass || '', na = (rec.match(/\bNot answered\b/g) || []).length, want = 5 - c.pass.answered;
      if (na !== want) errs.push(`MISSING ${name}: the record should say "Not answered" ${want} times, not ${na}`);
      if (c.pass.noSummary && (!/the trial summary is not available/.test(rec) || /\b0% of waking hours|0\.00 simulated/.test(rec))) errs.push(`MISSING ${name}: the record should say the trial summary is not available, not show zeros`);
      if (c.trial && !c.trial.test(seen.trial || '')) errs.push(`MISSING ${name}: the trial's result should say its summary is not available`);
      console.log('missing fields', name, JSON.stringify({ notAnswered: na, summary: /the trial summary is not available/.test(rec) }));
      await q.context().close();
    }
  }

  // dark theme look
  p = await mk();
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.goto(URL + '#test');
  await p.click('button[data-act="rdstart"]');
  await p.waitForFunction(() => S.test.rd.frame === 4);
  await p.screenshot({ path: `${DIR}shot-dark-clip.png` });
  // hosted build: install metadata is added, the offline cache registers, and the app reloads with the network off
  p = await mk();
  await p.goto(URL);
  await p.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => errs.push('SW did not take control'));
  const meta = await p.evaluate(() => ({ manifest: !!document.querySelector('link[rel="manifest"]'), touch: !!document.querySelector('link[rel="apple-touch-icon"]') }));
  await p.context().setOffline(true);
  await p.reload();
  const offline = await p.evaluate(() => !!document.querySelector('#view h1'));
  // the first run is what a new visitor sees, online or off
  console.log('hosted', JSON.stringify(Object.assign(meta, { offline })));
  if (!meta.manifest || !offline) errs.push('HOSTED build check failed');
  console.log('errors', JSON.stringify(errs));
  await b.close(); server.close();
  process.exit(errs.length ? 1 : 0);
})();
