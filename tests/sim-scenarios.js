/* Life scenarios in the practice room (plan item B2, features/simui/scenarios.js on features/sim/scenarios.js).
   Checks: the list shows all ten (and the five life events, lifeEvents on as shipped, open from the start), open only
   once they have come up in a trial (or a trial is finished); three
   scenarios played through the screens: fireworks handled well (as good as a careful owner, nothing left for later,
   shown gently), the crate at night handled poorly ("May be harder later" with its lesson), and the first vet visit
   with "Phone the vet" pressed on a card; every choice explains why with a lesson link; focus moves to each new
   heading or card; Try again and Back work; the debrief lists carry-forward effects; nothing is saved or sent; no console errors.
   Run with: NODE_PATH=$(npm root -g) node tests/sim-scenarios.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SEEN = ['firstVetVisit', 'fireworks', 'crateNight'];
/* The five life events (lifeEvents, on as shipped since December 2026; docs/life-events.md): listed with the ten, open
   from the start (simui/scenarios.js SC_OPEN). tests/life-events.js has the list with the flag switched off. */
const LIFE = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/lifeevents/scenarios.json'), 'utf8')).items.map((x) => x.id);
const SAVE = { v: 1, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, sim: { v: 1, phase: 'idle', scenSeen: SEEN } };

(async () => {
  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [];
  const check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/London', locale: 'en-GB', serviceWorkers: 'block' });
  await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, SAVE);
  await ctx.addInitScript(() => { let real; window.__ev = [];
    Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => real, set: (v) => { real = v; v.track = (n, p) => { window.__ev.push([n, p || {}]); }; } }); });
  await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify({ sim2: true })});` }));
  const p = await ctx.newPage(); require('./lib/ready')(p);
  const log = [];
  p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Service Worker registration blocked/.test(m.text())) log.push(m.type() + ': ' + m.text()); });
  p.on('pageerror', (e) => log.push('pageerror: ' + e.message));
  await p.goto(URL);
  const focused = () => p.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.dataset.scOpt || document.activeElement.tagName));

  /* The practice room, from the trial's first screen. */
  await p.waitForSelector('[data-sim="practice"]');
  await p.click('[data-sim="practice"]');
  await p.waitForSelector('#sim-scenarios');
  const items = await p.locator('#sim-scenarios li').count();
  check(items === 10 + LIFE.length && LIFE.length === 5, 'the practice room lists the ten life scenarios and the five life events', items);
  const tries = await p.locator('[data-sc-try]').evaluateAll((ns) => ns.map((n) => n.dataset.scTry));
  check(JSON.stringify(tries.sort()) === JSON.stringify(SEEN.concat(LIFE).sort()), 'only scenarios that came up in a trial can be tried (and the life events, open from the start)', tries);
  check(await p.locator('#sim-scenarios li', { hasText: 'Rainy-day boredom' }).innerText().then((t) => /Comes up in the trial first/.test(t)), 'a scenario not met yet says it comes up in the trial first');
  check(await p.locator('[data-sc-try="fireworks"]').evaluate((n) => /Fireworks/.test(n.textContent)), 'each Try button names its scenario for screen readers');

  /* Answers the cards with a chooser until the report shows. */
  const playThrough = async (pick, { phoneOn } = {}) => {
    const seen = [];
    for (let i = 0; i < 20 && !(await p.locator('#sc-report').count()); i++) {
      if (await p.locator('#sc-card').count()) {
        const card = await p.locator('#sc-card-h').innerText();
        const f = await focused();
        check(seen.length === 0 ? f === 'sc-h' : seen[seen.length - 1] === 'phoned' ? f === 'sc-line' : f === 'sc-card-h', 'focus moves to the new heading, card or line: ' + card, f);
        if (phoneOn && card === phoneOn && !seen.includes('phoned')) {
          await p.click('[data-sc="vet"]');
          seen.push('phoned');
          check(await p.locator('#sc-line').innerText().then((t) => t.length > 20), 'phoning the vet gives the nurse\'s answer');
          continue;
        }
        const opts = await p.locator('#sc-card [data-sc-opt]').evaluateAll((ns) => ns.map((n) => n.dataset.scOpt));
        const id = pick(opts, card);
        await p.click(`[data-sc-opt="${id}"]`);
        check(await p.getAttribute(`[data-sc-opt="${id}"]`, 'aria-pressed') === 'true', 'the picked option is marked pressed');
        await p.click('[data-sc="choose"]');
        seen.push(card + ':' + id);
        /* The why shows under the next card; after the last card, in the report with every choice. */
        const where = (await p.locator('#sc-report').count()) ? '#sc-report li:last-child' : '#sc-line';
        const why = await p.locator(where).innerText().catch(() => '');
        check(why.length > 40, 'the choice explains why: ' + card, why.slice(0, 60));
        check(await p.locator(where + ' [data-lesson]').count() === 1, 'with a link to its lesson: ' + card);
      } else await p.click('#sc-go');
    }
    return seen;
  };

  /* ---------- 1. Fireworks, handled well ---------- */
  await p.click('[data-sc-try="fireworks"]');
  await p.waitForSelector('#sc-h');
  check(await focused() === 'sc-h', 'focus moves to the scenario heading');
  check(await p.locator('#view').innerText().then((t) => /Shown gently/.test(t)), 'fireworks says it is shown gently');
  check(await p.locator('[data-sc="vet"]').count() === 1, '"Phone the vet" is always there');
  const fw = await playThrough((opts, card) => (card === 'Fireworks tonight' ? 'den' : 'calm'));
  check(fw.length === 2, 'fireworks: two cards answered', fw);
  check(await p.locator('#sc-report').innerText().then((t) => /as well as a careful owner/.test(t)), 'fireworks handled well: as good as a careful owner');
  check(await p.locator('#view').innerText().then((t) => /Nothing was left for later/.test(t)), 'fireworks handled well: nothing left for later');
  check(await focused() === 'sc-report-h', 'focus moves to the report');
  check(await p.locator('#sc-report [data-lesson]').count() >= 2, 'the report links each choice to its lesson');

  /* Try again starts the same scenario afresh. */
  await p.click('#view [data-sc-try="fireworks"]');
  check(await p.locator('#sc-report').count() === 0 && await p.locator('#sc-h').innerText() === 'Fireworks and loud noises', 'Try again starts the scenario afresh');
  await p.click('[data-sc="back"]');
  check(await p.locator('#sim-scenarios').count() === 1 && await focused() === 'sim-scenarios-h', 'Back returns to the list, with focus on it');

  /* ---------- 2. The crate at night, handled poorly ---------- */
  await p.click('[data-sc-try="crateNight"]');
  await p.waitForSelector('#sc-h');
  const cn = await playThrough((opts, card) => (opts.includes('kitchenShut') ? 'kitchenShut' : opts.includes('ignore') ? 'ignore' : opts[0]));
  check(cn.some((x) => /ignore/.test(x)), 'crate at night: the night crying card came up', cn);
  const rep = await p.locator('#view').innerText();
  check(/A careful owner would have done some things differently/.test(rep), 'crate at night handled poorly: not as good');
  check(/May be harder later/.test(rep) && /crate and nights apart from you/.test(rep), 'crate at night: the carry-forward effect is shown', rep.slice(0, 400));
  check(/worth rethinking/.test(rep), 'poor choices are marked worth rethinking');
  check(/Keep the crate beside your bed/.test(rep), 'the report says what good handling looks like');
  await p.click('#sc-report ~ .row [data-sc="back"]').catch(() => p.click('[data-sc="back"]'));

  /* ---------- 3. First vet visit, phoning the vet on the exam card ---------- */
  await p.waitForSelector('[data-sc-try="firstVetVisit"]');
  await p.click('[data-sc-try="firstVetVisit"]');
  await p.waitForSelector('#sc-h');
  const fv = await playThrough((opts) => (opts.includes('carryTreats') ? 'carryTreats' : opts.includes('slowly') ? 'slowly' : opts[0]), { phoneOn: 'In the consulting room' });
  check(fv.includes('phoned') && fv.some((x) => /slowly/.test(x)), 'first vet visit: phoned the vet, then chose', fv);
  check(await p.locator('#sc-report').innerText().then((t) => /as well as a careful owner/.test(t)), 'phoning the vet is never marked down');

  /* Nothing from the practice room is saved with the trial. */
  check(await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('trialrun.v1') || '{}'); return !s.sim || !s.sim.save; }), 'trying scenarios saves no trial');

  /* ---------- 4. The debrief lists what poor handling has left for later ---------- */
  await p.click('[data-sc="back"]').catch(() => {});
  await p.click('[data-pr="close"]');
  await p.waitForSelector('[data-sim="start"]');
  await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
  await p.click('[data-sim-session="0"]');
  await p.waitForSelector('#sim-play');
  await p.evaluate(() => { window.TR.sim().s.carry.noiseSensitivity = 0.4; window.TR.S.sim.paused = true; window.TR.S.sim.phase = 'debrief'; window.TR.render(); });
  await p.waitForSelector('#sim-carry');
  const carry = await p.locator('#sim-carry').innerText();
  check(/May be harder later/.test(carry) && /loud noises/.test(carry), 'the debrief lists carry-forward effects', carry.slice(0, 120));
  check(await p.locator('#sim-carry [data-lesson]').count() === 1, 'each with a link to its lesson');

  /* The practice room sends no usage events of its own (the analytics catalogue has none for it). */
  const ev = await p.evaluate(() => window.__ev.map(([n]) => n));
  check(!ev.some((n) => /scenario/.test(n)), 'no scenario telemetry is sent', ev);
  check(log.length === 0, 'no console errors or warnings', log.slice(0, 5));

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('sim-scenarios: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
