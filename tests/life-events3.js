/* Two more life events (lifeEvents3 flag, with lifeEvents; features/lifeevents/more3.js, docs/life-events.md): a holiday
   and a new baby arriving.
   Checks:
   1. Off as shipped (lifeEvents on, lifeEvents3 off): nothing of the third pack (more3.js, pack3.js, data3.generated.js,
      scenarios3.json) is fetched, the set-up screen lists the first five, as before; with lifeEvents2 on too, the eight,
      and still nothing of the third pack; with lifeEvents3 on but lifeEvents off, nothing of either is fetched; the remote
      switches may only turn it off.
   2. Flag on: nothing of it before the Road; the set-up screen lists the two new ones after the others (after the five
      alone, or after all eight with lifeEvents2), each with Practise (named for screen readers); keyboard only, Practise
      on the holiday opens it with focus on its heading; "Draft" is still said.
   3. Each new event in the practice room: the holiday and the new baby handled well, every card with the best answer
      (as good as a careful owner, nothing left for later, "What we learned"); the new baby handled poorly (worth
      rethinking, something left for later); every choice explains why with a lesson link; "Phone the vet" is there;
      nothing is saved; no usage event of its own. SHOTS=<dir> saves a 390 px screenshot of each new event's first card.
   4. 320 px wide, dark mode, reduced motion; axe (WCAG 2.2 AA) light and dark on the set-up, a card and the report;
      German and Welsh show their drafts; no console errors.
   Run with: NODE_PATH=$(npm root -g) node tests/life-events3.js */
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
const EN1 = LOC('en', 'lifeevents/scenarios.json'), EN2 = LOC('en', 'lifeevents/scenarios2.json'), EN = LOC('en', 'lifeevents/scenarios3.json');
const DE = LOC('de', 'lifeevents/scenarios3.json'), CY = LOC('cy', 'lifeevents/scenarios3.json');
const IDS1 = EN1.items.map((x) => x.id), IDS2 = EN2.items.map((x) => x.id), IDS = EN.items.map((x) => x.id);
const TITLE = Object.fromEntries(EN.items.map((x) => [x.id, x.title]));
const SAVE = { v: 1, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const ON = { sim2: true, lifeEvents: true, lifeEvents3: true };
const SHOTS = process.env.SHOTS || '';
const THIRD = /lifeevents\/more3\.js|pack3\.js|data3\.generated|scenarios3\.json/;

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
  const ready = (p) => p.waitForFunction(() => window.TR && TR.simLoadedOk === true && TR.lifeEventsReady === true && (!TR.FLAGS.lifeEvents2 || TR.lifeEvents2Ready === true) && (!TR.FLAGS.lifeEvents3 || TR.lifeEvents3Ready === true), null, { timeout: 20000 });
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
  const best = (card, opts) => { for (const it of EN.items.concat(EN1.items, EN2.items)) for (const bt of it.beats) if (bt.card.title === card) return bt.card.options.find((o) => o.grade === 'best').id; return opts[0]; };
  const worst = (card, opts) => { const rank = { harmful: 0, poor: 1, good: 2, best: 3 }; for (const it of EN.items.concat(EN1.items, EN2.items)) for (const bt of it.beats) if (bt.card.title === card) return bt.card.options.slice().sort((a, c) => rank[a.grade] - rank[c.grade])[0].id; return opts[0]; };

  /* ---------- 1. Off as shipped; with lifeEvents2 only; on without the first five ---------- */
  {
    const p = await mk({ flags: {} });
    await p.goto(URL);
    await ready(p);
    await p.waitForSelector('#le-setup');
    check(await p.evaluate(() => TR.FLAGS.lifeEvents === true && TR.FLAGS.lifeEvents3 === false), 'as shipped: lifeEvents on, lifeEvents3 off');
    check(!p.asked.some((u) => THIRD.test(u)), 'flag off: nothing of the two new events is fetched', p.asked.filter((u) => /lifeevents/.test(u)));
    const listed = await p.locator('#le-setup [data-le-try]').evaluateAll((ns) => ns.map((n) => n.dataset.leTry));
    check(JSON.stringify(listed) === JSON.stringify(IDS1), 'flag off: the set-up screen lists the first five, as before', listed);
    check(await p.evaluate(() => window.TR.lifeEvents3Ready === undefined), 'flag off: TR.lifeEvents3Ready is never set');
    const pol = await p.evaluate(async () => (await import('/js/app/core/remote-flags.js')).REMOTE_POLICY.lifeEvents3);
    check(pol && pol.off === true && pol.on === false, 'remote switches may turn lifeEvents3 off, never on', pol);
    check(/\n  lifeEvents3: false,/.test(fs.readFileSync(path.join(ROOT, 'js/app/core/flags.js'), 'utf8')) && /\n    lifeEvents3: false\b/.test(CONFIG), 'lifeEvents3 is false in DEFAULTS and config.js');
    await p.context().close();
  }
  {
    const p = await mk({ flags: { sim2: true, lifeEvents: true, lifeEvents2: true } });
    await p.goto(URL);
    await ready(p);
    await p.waitForSelector('#le-setup');
    const listed = await p.locator('#le-setup [data-le-try]').evaluateAll((ns) => ns.map((n) => n.dataset.leTry));
    check(JSON.stringify(listed) === JSON.stringify(IDS1.concat(IDS2)) && !p.asked.some((u) => THIRD.test(u)), 'lifeEvents2 on, lifeEvents3 off: the eight as before, nothing of the two new ones fetched', listed);
    await p.context().close();
  }
  {
    const p = await mk({ flags: { sim2: true, lifeEvents: false, lifeEvents3: true } });
    await p.goto(URL);
    await p.waitForFunction(() => window.TR && TR.simLoadedOk === true, null, { timeout: 20000 });
    await p.waitForSelector('[data-sim="practice"]');
    check(!p.asked.some((u) => /features\/lifeevents\/|content\/\w+\/lifeevents\//.test(u)), 'lifeEvents3 on without lifeEvents: nothing of either is fetched', p.asked.filter((u) => /lifeevents/.test(u)));
    check(await p.locator('#le-setup').count() === 0 && await p.evaluate(() => window.TR.lifeEvents3Ready === undefined), 'and there is no life events list');
    await p.context().close();
  }

  /* ---------- 2. Flag on: the set-up screen ---------- */
  {
    const p = await mk();
    await p.addInitScript(() => { const TR = {}; let v; Object.defineProperty(TR, 'interactive', { configurable: true, enumerable: true, get: () => v, set: (x) => { v = x; if (x === true && !window.__readyAt) window.__readyAt = performance.now(); } }); window.TR = TR; });
    await p.goto(URL.replace(/\/$/, '/') + '#road');
    await ready(p);
    const first = await p.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.startTime < window.__readyAt).map((e) => e.name));
    check(first.length > 5 && !first.some((u) => THIRD.test(u)), 'flag on: nothing of it is fetched before the Road', first.filter((u) => /lifeevents/.test(u)));
    check(p.asked.some((u) => /lifeevents\/more3\.js/.test(u)) && p.asked.some((u) => /lifeevents\/pack3\.js/.test(u)), 'flag on: it loads after the Road, with the simulation');
    check(!p.asked.some((u) => /lifeevents\/more\.js|pack2\.js|data2\.generated|scenarios2\.json/.test(u)), 'flag on without lifeEvents2: nothing of the second pack is fetched');
    await p.context().close();
  }
  {
    const p = await mk({ flags: Object.assign({ lifeEvents2: true }, ON) });
    await p.goto(URL);
    await ready(p);
    await p.waitForSelector('#le-setup');
    const listed = await p.locator('#le-setup [data-le-try]').evaluateAll((ns) => ns.map((n) => n.dataset.leTry));
    check(JSON.stringify(listed) === JSON.stringify(IDS1.concat(IDS2, IDS)), 'with lifeEvents2 as well: all ten, the two new ones last', listed);
    await p.context().close();
  }
  const p = await mk();
  await p.goto(URL);
  await ready(p);
  await p.waitForSelector('#le-setup');
  const listed = await p.locator('#le-setup [data-le-try]').evaluateAll((ns) => ns.map((n) => n.dataset.leTry));
  check(JSON.stringify(listed) === JSON.stringify(IDS1.concat(IDS)), 'flag on: the set-up screen lists seven, the two new ones after the five', listed);
  const setupText = await p.locator('#le-setup').innerText();
  check(IDS.every((id) => setupText.includes(TITLE[id])) && /Draft/.test(setupText), 'each with its title; the list says they are drafts waiting for review');
  check(await p.locator('[data-le-try="newBaby"] .sr-only').innerText() === ': ' + TITLE.newBaby, 'each Practise button names its event for screen readers');
  await axe(p, 'the set-up screen with the two new life events');

  /* Keyboard only: Practise on the holiday. */
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await tabTo(p, '[data-le-try="holiday"]');
  await p.waitForSelector('#sc-h');
  check(await focused(p, '#sc-h') && await p.locator('#sc-h').innerText() === TITLE.holiday, 'keyboard: Practise opens the holiday in the practice room, focus on its heading');
  check(await p.locator('[data-sc="vet"]').count() === 1, '"Phone the vet" is there, as on every scenario');

  /* ---------- 3. Each new event in the practice room ---------- */
  if (!(await p.locator('#sc-card').count())) await p.click('#sc-go');
  await p.waitForSelector('#sc-card');
  check(await p.locator('#sc-card-h').innerText() === EN.items[0].beats[0].card.title, 'the holiday opens on its first card');
  const plan = await p.locator('#sc-card').innerText();
  check(/take it with you/i.test(plan) && /dog sitter/i.test(plan) && /trusted friend or family/i.test(plan) && /kennels/i.test(plan), 'the holiday: take it, a sitter, a friend or family, or kennels');
  await shot(p, 'life3-holiday-card', '#sc-card');
  await axe(p, 'a new life event card');
  await tabTo(p, '[data-sc-opt="familiar"]');
  check(await p.getAttribute('[data-sc-opt="familiar"]', 'aria-pressed') === 'true', 'keyboard: the option is marked pressed');
  await tabTo(p, '[data-sc="choose"]');
  const ho = await playThrough(p, best);
  check(ho.some((x) => /:prepare$/.test(x)) && ho.some((x) => /:calmReturn$/.test(x)), 'the holiday plays on to getting ready and coming home', ho);
  await p.waitForSelector('#sc-report');
  await p.waitForFunction(() => /careful owner/.test((document.querySelector('#sc-report') || {}).innerText || ''), null, { timeout: 10000 }).catch(() => {});
  let rep = await view(p);
  check(/as well as a careful owner/.test(rep) && /Nothing was left for later/.test(rep), 'the holiday, every best answer: handled as well as a careful owner, nothing left for later');
  check(await p.locator('#le-learned').count() === 1 && (await p.locator('#le-learned').innerText()).includes(EN.items[0].debrief), 'the report has "What we learned"');
  await axe(p, 'a new life event report');
  await p.click('[data-sc="back"]');

  /* The new baby, every best answer. */
  await p.click('[data-pr="close"]').catch(() => {});
  await p.waitForSelector('#le-setup');
  await p.click('[data-le-try="newBaby"]'); await p.waitForSelector('#sc-h');
  if (!(await p.locator('#sc-card').count())) await p.click('#sc-go');
  await p.waitForSelector('#sc-card');
  await shot(p, 'life3-newBaby-card', '#sc-card');
  const nb = await playThrough(p, best);
  check(nb.some((x) => /:calmMeet$/.test(x)) && nb.some((x) => /:takeOrGate$/.test(x)), 'the new baby: the first meeting, then never alone together', nb);
  await p.waitForSelector('#sc-report');
  await p.waitForFunction(() => /careful owner/.test((document.querySelector('#sc-report') || {}).innerText || ''), null, { timeout: 10000 }).catch(() => {});
  rep = await view(p);
  check(/as well as a careful owner/.test(rep) && /Nothing was left for later/.test(rep), 'the new baby, every best answer: handled as well as a careful owner, nothing left for later');
  check(/never leave a dog and a baby alone together/i.test(await p.locator('#le-learned').innerText()), '"What we learned": never leave a dog and a baby alone together');
  await p.click('[data-sc="back"]');

  /* The new baby, handled poorly. */
  await p.click('[data-pr="close"]').catch(() => {});
  await p.waitForSelector('#le-setup');
  await p.click('[data-le-try="newBaby"]'); await p.waitForSelector('#sc-h');
  const nbp = await playThrough(p, worst);
  check(nbp.some((x) => /:quickDash$/.test(x)), 'the new baby: left alone together for a moment', nbp);
  rep = await view(p);
  check(/A careful owner would have done some things differently/.test(rep) && /worth rethinking/.test(rep) && !/Nothing was left for later/.test(rep), 'the new baby handled poorly: not as good, worth rethinking, something left for later');
  check(await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('trialrun.v1') || '{}'); return !s.sim || !s.sim.save; }), 'practising saves no trial');
  check(!(await p.evaluate(() => window.__ev.map(([n]) => n))).some((n) => /life_?event|^life_|holiday|baby/i.test(n)), 'no usage event of its own');
  await p.click('[data-sc="back"]');
  await p.context().close();

  /* ---------- 4. 320 px, dark, reduced motion; German and Welsh ---------- */
  {
    const q = await mk({ viewport: { width: 320, height: 640 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await q.goto(URL); await ready(q); await q.waitForSelector('#le-setup');
    check(await overflow(q) === '', '320 px, dark: the set-up screen does not scroll sideways', await overflow(q));
    for (const id of IDS) {
      await q.click(`[data-le-try="${id}"]`); await q.waitForSelector('#sc-h');
      if (!(await q.locator('#sc-card').count())) await q.click('#sc-go');
      await q.waitForSelector('#sc-card');
      check(await overflow(q) === '', `320 px, dark: the ${id} card does not scroll sideways`, await overflow(q));
      await q.click('[data-sc="back"]').catch(() => {});
      await q.click('[data-pr="close"]').catch(() => {});
      await q.waitForSelector('#le-setup');
    }
    await q.context().close();
  }
  for (const [lang, tr, locale] of [['de', DE, 'de-DE'], ['cy', CY, 'cy-GB']]) {
    const q = await mk({ flags: Object.assign({ locales: ['en', lang] }, ON), locale, viewport: { width: 320, height: 720 } });
    await q.goto(URL); await ready(q); await q.waitForSelector('#le-setup');
    const t = await q.locator('#le-setup').innerText();
    check(tr.items.every((it) => t.includes(it.title)), `${lang}: the two new events are listed in the draft translation`, t.slice(0, 300));
    await q.click('[data-le-try="newBaby"]'); await q.waitForSelector('#sc-h');
    if (!(await q.locator('#sc-card').count())) await q.click('#sc-go');
    await q.waitForSelector('#sc-card');
    check((await q.locator('#sc-card-h').innerText()) === tr.items[1].beats[0].card.title, `${lang}: a card in the draft translation`);
    check(await overflow(q) === '', `${lang}, 320 px: no sideways scrolling`, await overflow(q));
    await q.context().close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('life-events3: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
