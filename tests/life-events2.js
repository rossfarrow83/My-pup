/* Three more life events (lifeEvents2 flag, with lifeEvents; features/lifeevents/more.js, docs/life-events.md): moving
   house, a toddler visiting and a first trip in the car.
   Checks:
   1. Off as shipped (lifeEvents on, lifeEvents2 off): nothing of the second pack (more.js, pack2.js,
      data2.generated.js, scenarios2.json) is fetched, the set-up screen lists the first five, as before; with
      lifeEvents2 on but lifeEvents off, nothing of either is fetched; the remote switches may only turn it off.
   2. Flag on: nothing of it before the Road; the set-up screen lists all eight, the three new ones after the five,
      each with Practise (named for screen readers); keyboard only, Practise on the new home opens it with focus on
      its heading; "Draft" is still said.
   3. Each new event in the practice room: the new home and the car trip handled well (as good as a careful owner,
      nothing left for later, "What we learned"); the toddler's visit handled poorly (worth rethinking, something left
      for later); every choice explains why with a lesson link; "Phone the vet" is there; nothing is saved.
   4. 320 px wide, dark mode, reduced motion; axe (WCAG 2.2 AA) light and dark on the set-up, a card and the report;
      German and Welsh show their drafts; no console errors.
   Run with: NODE_PATH=$(npm root -g) node tests/life-events2.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const LOC = (l, f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, f), 'utf8'));
const EN1 = LOC('en', 'lifeevents/scenarios.json'), EN = LOC('en', 'lifeevents/scenarios2.json'), STR = LOC('en', 'strings-lifeevents.json');
const DE = LOC('de', 'lifeevents/scenarios2.json'), CY = LOC('cy', 'lifeevents/scenarios2.json');
const IDS1 = EN1.items.map((x) => x.id), IDS = EN.items.map((x) => x.id);
const TITLE = Object.fromEntries(EN.items.map((x) => [x.id, x.title]));
const SAVE = { v: 1, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const ON = { sim2: true, lifeEvents: true, lifeEvents2: true };
const SHOTS = process.env.SHOTS || '';

(async () => {
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();

  const mk = async ({ flags = ON, save = SAVE, viewport = { width: 390, height: 844 }, locale = 'en-GB', reducedMotion = 'no-preference', colorScheme = 'light', scale = 1 } = {}) => {
    const ctx = await b.newContext({ viewport, locale, timezoneId: 'Europe/London', serviceWorkers: 'block', reducedMotion, colorScheme, deviceScaleFactor: scale });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    /* analytics: every track() call is recorded (the catalogue and consent are tested in tests/analytics.js) */
    await ctx.addInitScript(() => { let real; window.__ev = []; Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => real, set: (v) => { real = v; v.track = (n, pr) => { window.__ev.push([n, pr || {}]); }; } }); });
    const extra = `\nwindow.TR_CONFIG.flags = Object.assign(window.TR_CONFIG.flags || {}, ${JSON.stringify(flags)});`;
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + extra }));
    const asked = [];
    ctx.on('request', (r) => asked.push(r.url()));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.asked = asked;
    return p;
  };
  const settle = (p, ms = 80) => p.waitForTimeout(ms);
  const ready = (p) => p.waitForFunction(() => window.TR && TR.simLoadedOk === true && TR.lifeEventsReady === true && (!TR.FLAGS.lifeEvents2 || TR.lifeEvents2Ready === true), null, { timeout: 20000 });
  const view = (p) => p.locator('#view').innerText();
  const focused = (p, sel) => p.evaluate((s) => !!document.activeElement && document.activeElement.matches(s), sel);
  const overflow = (p) => p.evaluate(() => { const e = [...document.querySelectorAll('#view *')].find((x) => { const r = x.getBoundingClientRect(); return r.width && r.right > window.innerWidth + 1 && !x.closest('details:not([open])'); }); return e ? e.tagName + '.' + e.className + ' ' + (e.textContent || '').slice(0, 40) : document.documentElement.scrollWidth > window.innerWidth + 1 ? 'page' : ''; });
  const axe = async (p, label) => {
    for (const scheme of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: scheme });
      const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
      const bad = [];
      for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(v.id + ' ' + n.target.join(' ') + ' ' + n.html.slice(0, 120));
      check(!bad.length, `axe: no WCAG 2.2 AA violations on ${label} (${scheme})`, bad.slice(0, 6));
    }
    await p.emulateMedia({ colorScheme: 'light' });
  };
  const shot = async (p, name, sel) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    if (sel) await p.locator(sel).first().scrollIntoViewIfNeeded().catch(() => {});
    await settle(p, 150);
    await p.screenshot({ path: path.join(SHOTS, name + '.png') });
  };
  /* Keyboard only: Tab (from where focus is) until the element matching sel has focus, then press key. */
  const tabTo = async (p, sel, key = 'Enter') => {
    for (let i = 0; i < 200; i++) {
      if (await focused(p, sel)) { if (key) await p.keyboard.press(key); await settle(p, 60); return true; }
      await p.keyboard.press('Tab');
    }
    throw new Error('could not reach ' + sel + ' with Tab');
  };
  /* Plays a practice-room scenario through the screens with pick(cardTitle, optionIds) -> option id; onCard(title)
     runs first on each card (for screenshots or "Phone the vet"). Returns the cards seen. */
  const playThrough = async (p, pick, onCard = async () => {}) => {
    const seen = [];
    for (let i = 0; i < 24 && !(await p.locator('#sc-report').count()); i++) {
      if (await p.locator('#sc-card').count()) {
        const card = await p.locator('#sc-card-h').innerText();
        if (await onCard(card, seen)) continue;   /* the card was dealt with (phoning the vet answers a health card) */
        const opts = await p.locator('#sc-card [data-sc-opt]').evaluateAll((ns) => ns.map((n) => n.dataset.scOpt));
        check(opts.length >= 2 && opts.length <= 4, 'the card has 2 to 4 options: ' + card, opts);
        const id = pick(card, opts);
        await p.click(`[data-sc-opt="${id}"]`);
        await p.click('[data-sc="choose"]');
        seen.push(card + ':' + id);
        const where = (await p.locator('#sc-report').count()) ? '#sc-report li:last-child' : '#sc-line';
        const why = await p.locator(where).innerText().catch(() => '');
        check(why.length > 30 && await p.locator(where + ' [data-lesson]').count() === 1, 'the choice explains why, with its lesson: ' + card, why.slice(0, 60));
      } else await p.click('#sc-go');
    }
    return seen;
  };
  /* The grade-best option of a card, from the pack (the screen never shows grades). */
  const best = (card, opts) => { for (const it of EN.items.concat(EN1.items)) for (const bt of it.beats) if (bt.card.title === card) return bt.card.options.find((o) => o.grade === 'best').id; return opts[0]; };
  const worst = (card, opts) => { const rank = { harmful: 0, poor: 1, good: 2, best: 3 }; for (const it of EN.items.concat(EN1.items)) for (const bt of it.beats) if (bt.card.title === card) return bt.card.options.slice().sort((a, c) => rank[a.grade] - rank[c.grade])[0].id; return opts[0]; };

  /* ---------- 1. Off as shipped; on without the first five ---------- */
  {
    const p = await mk({ flags: {} });
    await p.goto(URL);
    await ready(p);
    await p.waitForSelector('#le-setup');
    check(await p.evaluate(() => TR.FLAGS.lifeEvents === true && TR.FLAGS.lifeEvents2 === false), 'as shipped: lifeEvents on, lifeEvents2 off');
    check(!p.asked.some((u) => /lifeevents\/more\.js|pack2\.js|data2\.generated|scenarios2\.json/.test(u)), 'flag off: nothing of the three new events is fetched', p.asked.filter((u) => /lifeevents/.test(u)));
    const listed = await p.locator('#le-setup [data-le-try]').evaluateAll((ns) => ns.map((n) => n.dataset.leTry));
    check(JSON.stringify(listed) === JSON.stringify(IDS1), 'flag off: the set-up screen lists the first five, as before', listed);
    check(await p.evaluate(() => window.TR.lifeEvents2Ready === undefined), 'flag off: TR.lifeEvents2Ready is never set');
    const pol = await p.evaluate(async () => (await import('/js/app/core/remote-flags.js')).REMOTE_POLICY.lifeEvents2);
    check(pol && pol.off === true && pol.on === false, 'remote switches may turn lifeEvents2 off, never on', pol);
    await p.context().close();
  }
  {
    const p = await mk({ flags: { sim2: true, lifeEvents: false, lifeEvents2: true } });
    await p.goto(URL);
    await p.waitForFunction(() => window.TR && TR.simLoadedOk === true, null, { timeout: 20000 });
    await p.waitForSelector('[data-sim="practice"]');
    check(!p.asked.some((u) => /features\/lifeevents\/|content\/\w+\/lifeevents\//.test(u)), 'lifeEvents2 on without lifeEvents: nothing of either is fetched', p.asked.filter((u) => /lifeevents/.test(u)));
    check(await p.locator('#le-setup').count() === 0 && await p.evaluate(() => window.TR.lifeEvents2Ready === undefined), 'and there is no life events list');
    await p.context().close();
  }

  /* ---------- 2. Flag on: the set-up screen ---------- */
  {
    const p = await mk();
    await p.addInitScript(() => { const TR = {}; let v; Object.defineProperty(TR, 'interactive', { configurable: true, enumerable: true, get: () => v, set: (x) => { v = x; if (x === true && !window.__readyAt) window.__readyAt = performance.now(); } }); window.TR = TR; });
    await p.goto(URL.replace(/\/$/, '/') + '#road');
    await ready(p);
    const first = await p.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.startTime < window.__readyAt).map((e) => e.name));
    check(first.length > 5 && !first.some((u) => /lifeevents\/more\.js|pack2\.js|data2\.generated|scenarios2\.json/.test(u)), 'flag on: nothing of it is fetched before the Road', first.filter((u) => /lifeevents/.test(u)));
    check(p.asked.some((u) => /lifeevents\/more\.js/.test(u)) && p.asked.some((u) => /lifeevents\/pack2\.js/.test(u)), 'flag on: it loads after the Road, with the simulation');
    await p.context().close();
  }
  const p = await mk();
  await p.goto(URL);
  await ready(p);
  await p.waitForSelector('#le-setup');
  const listed = await p.locator('#le-setup [data-le-try]').evaluateAll((ns) => ns.map((n) => n.dataset.leTry));
  check(JSON.stringify(listed) === JSON.stringify(IDS1.concat(IDS)), 'flag on: the set-up screen lists all eight, the three new ones after the five', listed);
  const setupText = await p.locator('#le-setup').innerText();
  check(IDS.every((id) => setupText.includes(TITLE[id])) && /Draft/.test(setupText), 'each with its title; the list says they are drafts waiting for review');
  check(await p.locator('[data-le-try="toddlerVisit"] .sr-only').innerText() === ': ' + TITLE.toddlerVisit, 'each Practise button names its event for screen readers');
  await axe(p, 'the set-up screen with eight life events');

  /* Keyboard only: Practise on the new home. */
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await tabTo(p, '[data-le-try="newHome"]');
  await p.waitForSelector('#sc-h');
  check(await focused(p, '#sc-h') && await p.locator('#sc-h').innerText() === TITLE.newHome, 'keyboard: Practise opens the new home in the practice room, focus on its heading');
  check(await p.locator('[data-sc="vet"]').count() === 1, '"Phone the vet" is there, as on every scenario');

  /* ---------- 3. Each new event in the practice room ---------- */
  if (!(await p.locator('#sc-card').count())) await p.click('#sc-go');
  await p.waitForSelector('#sc-card');
  await axe(p, 'a new life event card');
  await tabTo(p, '[data-sc-opt="friendMinds"]');
  check(await p.getAttribute('[data-sc-opt="friendMinds"]', 'aria-pressed') === 'true', 'keyboard: the option is marked pressed');
  await tabTo(p, '[data-sc="choose"]');
  const nh = await playThrough(p, best);
  check(nh.some((x) => /:sameRoutine$/.test(x)), 'the new home plays on to the first night there', nh);
  await p.waitForSelector('#sc-report');
  await p.waitForFunction(() => /careful owner/.test((document.querySelector('#sc-report') || {}).innerText || ''), null, { timeout: 10000 }).catch(() => {});
  let rep = await view(p);
  check(/as well as a careful owner/.test(rep) && /Nothing was left for later/.test(rep), 'the new home handled well: as good as a careful owner, nothing left for later');
  check(await p.locator('#le-learned').count() === 1 && (await p.locator('#le-learned').innerText()).includes(EN.items[0].debrief), 'the report has "What we learned"');
  await axe(p, 'a new life event report');
  await p.click('[data-sc="back"]');

  /* The first car trip, handled well. */
  await p.click('[data-pr="close"]').catch(() => {});
  await p.waitForSelector('#le-setup');
  await p.click('[data-le-try="firstCarTrip"]'); await p.waitForSelector('#sc-h');
  const ct = await playThrough(p, best);
  check(ct.some((x) => /:practiseFirst$/.test(x)), 'the car trip: practised first', ct);
  rep = await view(p);
  check(/as well as a careful owner/.test(rep) && /Nothing was left for later/.test(rep), 'the car trip handled well: as good as a careful owner');
  check(/restrain/i.test(await p.locator('#le-learned').innerText()), '"What we learned" says the puppy travels safely restrained');
  await p.click('[data-sc="back"]');

  /* The toddler's visit, handled poorly. */
  await p.click('[data-pr="close"]').catch(() => {});
  await p.waitForSelector('#le-setup');
  await p.click('[data-le-try="toddlerVisit"]'); await p.waitForSelector('#sc-h');
  const tv = await playThrough(p, worst);
  check(tv.some((x) => /:floorPlay$/.test(x)), 'the toddler: playing on the floor together', tv);
  rep = await view(p);
  check(/A careful owner would have done some things differently/.test(rep) && /worth rethinking/.test(rep) && !/Nothing was left for later/.test(rep), 'the toddler handled poorly: not as good, worth rethinking, something left for later');
  check((await p.locator('#le-learned').innerText()).includes(EN.items[1].debrief) && /adult with them every moment/.test(EN.items[1].debrief), '"What we learned": an adult with them every moment');
  check(await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('trialrun.v1') || '{}'); return !s.sim || !s.sim.save; }), 'practising saves no trial');
  check(!(await p.evaluate(() => window.__ev.map(([n]) => n))).some((n) => /life_?event|^life_/i.test(n)), 'no usage event of its own');
  await p.click('[data-sc="back"]');
  await p.context().close();

  /* ---------- 4. 320 px, dark, reduced motion; German and Welsh ---------- */
  {
    const q = await mk({ viewport: { width: 320, height: 640 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await q.goto(URL); await ready(q); await q.waitForSelector('#le-setup');
    check(await overflow(q) === '', '320 px, dark: the set-up screen does not scroll sideways', await overflow(q));
    await q.click('[data-le-try="firstCarTrip"]'); await q.waitForSelector('#sc-h');
    if (!(await q.locator('#sc-card').count())) await q.click('#sc-go');
    await q.waitForSelector('#sc-card');
    check(await overflow(q) === '', '320 px, dark: a new life event card does not scroll sideways', await overflow(q));
    await q.context().close();
  }
  for (const [lang, tr, locale] of [['de', DE, 'de-DE'], ['cy', CY, 'cy-GB']]) {
    const q = await mk({ flags: Object.assign({ locales: ['en', lang] }, ON), locale, viewport: { width: 320, height: 720 } });
    await q.goto(URL); await ready(q); await q.waitForSelector('#le-setup');
    const t = await q.locator('#le-setup').innerText();
    check(tr.items.every((it) => t.includes(it.title)), `${lang}: the three new events are listed in the draft translation`, t.slice(0, 300));
    await q.click('[data-le-try="toddlerVisit"]'); await q.waitForSelector('#sc-h');
    if (!(await q.locator('#sc-card').count())) await q.click('#sc-go');
    await q.waitForSelector('#sc-card');
    check((await q.locator('#sc-card-h').innerText()) === tr.items[1].beats[0].card.title, `${lang}: a card in the draft translation`);
    check(await overflow(q) === '', `${lang}, 320 px: no sideways scrolling`, await overflow(q));
    await q.context().close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('life-events2: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
