/* Life events in the puppy simulation (lifeEvents flag, features/lifeevents, docs/life-events.md).
   Checks:
   1. On with the shipped config (since December 2026): the life events load and the set-up screen lists them.
      Switched off (config.js lifeEvents: false, as a remote switch can): nothing in features/lifeevents or
      content/<locale>/lifeevents is fetched, no wording file, the set-up screen has no "Life events" list and the
      practice room lists its ten scenarios, as before; the remote switches may only turn it off.
   2. Flag on: the set-up screen lists the five life events, each with "Practise" (named for screen readers); keyboard
      only, Practise opens the event in the practice room with focus on its heading.
   3. Each event played through in the practice room: a work day and the storm handled well (as good as a careful
      owner, nothing left for later, "What we learned"); the family party handled poorly (worth rethinking, something
      left for later); the illness scare with "Phone the vet" and the right answer; every choice explains why with a
      lesson link; the weekend away planned well.
   4. In the trial: a life event comes up by itself on key day 2, its card is answered on the trial's own card, the
      debrief lists "Life events today" with "What we learned"; the only usage event is the simulation's own
      sim_decision (card id, grade, timing: no free text).
   5. 320 px wide (no sideways scrolling), dark mode, reduced motion; axe (WCAG 2.2 AA) light and dark on the set-up,
      a card and the report; German and Welsh show their drafts; no console errors.
   SHOTS=<dir> saves phone screenshots (390 x 844 at 2x) of the life events there.
   Run with: NODE_PATH=$(npm root -g) node tests/life-events.js */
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
const EN = LOC('en', 'lifeevents/scenarios.json'), STR = LOC('en', 'strings-lifeevents.json');
const DE = LOC('de', 'lifeevents/scenarios.json'), CY = LOC('cy', 'lifeevents/scenarios.json');
const IDS = EN.items.map((x) => x.id);
const TITLE = Object.fromEntries(EN.items.map((x) => [x.id, x.title]));
const SAVE = { v: 1, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const ON = { sim2: true, lifeEvents: true };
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
  const ready = (p) => p.waitForFunction(() => window.TR && TR.simLoadedOk === true && TR.lifeEventsReady === true, null, { timeout: 20000 });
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
  const best = (card, opts) => { for (const it of EN.items) for (const bt of it.beats) if (bt.card.title === card) return bt.card.options.find((o) => o.grade === 'best').id; return opts[0]; };
  const worst = (card, opts) => { const rank = { harmful: 0, poor: 1, good: 2, best: 3 }; for (const it of EN.items) for (const bt of it.beats) if (bt.card.title === card) return bt.card.options.slice().sort((a, c) => rank[a.grade] - rank[c.grade])[0].id; return opts[0]; };

  /* ---------- 1. On as shipped; switched off (config.js lifeEvents: false, or remotely): as before ---------- */
  {
    const p = await mk({ flags: {} });
    await p.goto(URL);
    await ready(p);
    await p.waitForSelector('#le-setup');
    check(await p.evaluate(() => TR.FLAGS.lifeEvents === true && TR.FLAGS.sim2 === true), 'on by default: lifeEvents is on with the shipped config');
    check(p.asked.some((u) => /features\/lifeevents\/load\.js/.test(u)) && await p.locator('#le-setup [data-le-try]').count() === IDS.length, 'shipped config: the life events load and the set-up screen lists them');
    check((await p.locator('#le-setup').innerText()).includes(STR['lifeevents.draft_note']), 'shipped config: the list still says the situations are a draft waiting for the vet and behaviourist');
    await p.context().close();
  }
  {
    const p = await mk({ flags: { sim2: true, lifeEvents: false } });
    await p.goto(URL);
    await p.waitForFunction(() => window.TR && TR.simLoadedOk === true, null, { timeout: 20000 });
    await p.waitForSelector('[data-sim="practice"]');
    check(await p.evaluate(() => TR.FLAGS.lifeEvents) === false, 'switched off: lifeEvents is off');
    check(await p.locator('#le-setup').count() === 0, 'switched off: the set-up screen has no life events list');
    check(!p.asked.some((u) => /features\/lifeevents\/|content\/\w+\/lifeevents\/|strings-lifeevents/.test(u)), 'switched off: nothing of the life events is fetched', p.asked.filter((u) => /lifeevents/.test(u)));
    check(await p.evaluate(() => window.TR.lifeEventsReady === undefined), 'switched off: the life events never start');
    const pol = await p.evaluate(async () => (await import('/js/app/core/remote-flags.js')).REMOTE_POLICY.lifeEvents);
    check(pol && pol.off === true && pol.on === false, 'remote switches may turn lifeEvents off, never on', pol);
    await p.click('[data-sim="practice"]'); await p.waitForSelector('#sim-scenarios');
    check(await p.locator('#sim-scenarios li').count() === 10, 'switched off: the practice room lists its ten scenarios, as before');
    await p.context().close();
  }

  /* ---------- 2. Flag on: the set-up screen ---------- */
  const p = await mk({ scale: SHOTS ? 2 : 1 });
  await p.goto(URL);
  await ready(p);
  await p.waitForSelector('#le-setup');
  check(p.asked.some((u) => /features\/lifeevents\/load\.js/.test(u)) && p.asked.some((u) => /strings-lifeevents\.json/.test(u)), 'flag on: the life events and their wording are loaded');
  const listed = await p.locator('#le-setup [data-le-try]').evaluateAll((ns) => ns.map((n) => n.dataset.leTry));
  check(JSON.stringify(listed) === JSON.stringify(IDS), 'the set-up screen lists the five life events', listed);
  const setupText = await p.locator('#le-setup').innerText();
  check(setupText.includes(STR['lifeevents.setup_title']) && IDS.every((id) => setupText.includes(TITLE[id])), 'each with its title, and the list its heading');
  check(/Draft/.test(setupText), 'the list says the situations are drafts waiting for review');
  check(await p.locator('[data-le-try="stormNight"] .sr-only').innerText() === ': ' + TITLE.stormNight, 'each Practise button names its event for screen readers');
  check(await p.evaluate(() => { const a = document.getElementById('le-setup'), b = document.querySelector('[data-sim="practice"]'); return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); }), 'the list comes before "Open practice room"');
  check(await p.locator('#view h1').count() === 1, 'one h1 on the set-up screen');
  await shot(p, '1-life-events-setup', '#le-setup');
  await axe(p, 'the set-up screen with the life events');

  /* Keyboard only: Practise on the work day. */
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await tabTo(p, '[data-le-try="workDay"]');
  await p.waitForSelector('#sc-h');
  check(await focused(p, '#sc-h') && await p.locator('#sc-h').innerText() === TITLE.workDay, 'keyboard: Practise opens the work day in the practice room, focus on its heading');
  check(await p.locator('[data-sc="vet"]').count() === 1, '"Phone the vet" is there, as on every scenario');

  /* ---------- 3. Each event in the practice room ---------- */
  /* A work day, handled well, keyboard only for the first card. */
  if (!(await p.locator('#sc-card').count())) await p.click('#sc-go');
  await p.waitForSelector('#sc-card');
  const body = await p.locator('#sc-card p').first().innerText();
  check(/from 9 until 1/.test(body) && /\d+ minutes on its own/.test(body), 'the work day card says how long it has coped alone', body);
  await shot(p, '2-work-day-card', '#sc-card');
  await axe(p, 'a life event card');
  await tabTo(p, '[data-sc-opt="familySits"]');
  check(await p.getAttribute('[data-sc-opt="familySits"]', 'aria-pressed') === 'true', 'keyboard: the option is marked pressed');
  await tabTo(p, '[data-sc="choose"]');
  const wd = await playThrough(p, best);
  check(wd.some((x) => /^The rest of the week:rota$/.test(x)), 'the work day plays on to planning the rest of the week', wd);
  await p.waitForSelector('#sc-report');
  /* the verdict line is part of the report; wait for it rather than read a half-drawn screen */
  await p.waitForFunction(() => /careful owner/.test((document.querySelector('#sc-report') || {}).innerText || ''), null, { timeout: 10000 }).catch(() => {});
  let rep = await view(p);
  check(/as well as a careful owner/.test(rep) && /Nothing was left for later/.test(rep), 'work day handled well: as good as a careful owner, nothing left for later',
    { choices: wd, report: (await p.locator('#sc-report').innerText().catch(() => '')).slice(0, 500) });
  check(await p.locator('#le-learned').count() === 1 && (await p.locator('#le-learned').innerText()).includes(EN.items[0].debrief), 'the report has "What we learned"');
  await shot(p, '3-work-day-learned', '#le-learned');
  await axe(p, 'a life event report');
  await p.click('[data-sc="back"]');

  /* The storm at night, handled well; the thunder card comes in the night. */
  await p.click('[data-pr="close"]').catch(() => {});
  await p.waitForSelector('#le-setup');
  await p.click('[data-le-try="stormNight"]'); await p.waitForSelector('#sc-h');
  check(/Shown gently/.test(await view(p)), 'the storm says it is shown gently');
  const sn = await playThrough(p, best, async (card) => { if (card === 'Thunder in the night') { await shot(p, '4-storm-night-card', '#sc-card'); check(/Night|night|\b0[0-5]:\d\d\b|\b2[2-3]:\d\d\b/.test(await p.locator('#sc-status').innerText()), 'the thunder card comes in the night', await p.locator('#sc-status').innerText()); } });
  check(sn.some((x) => /^Thunder in the night:calmClose/.test(x)), 'the thunder card came up and was answered calmly', sn);
  rep = await view(p);
  check(/as well as a careful owner/.test(rep) && /talk to your vet/.test(await p.locator('#le-learned').innerText()), 'storm handled well; "What we learned" says when to talk to the vet');
  await p.click('[data-sc="back"]');

  /* The family party, handled poorly. */
  await p.click('[data-pr="close"]').catch(() => {});
  await p.waitForSelector('#le-setup');
  await p.click('[data-le-try="familyParty"]'); await p.waitForSelector('#sc-h');
  const fp = await playThrough(p, worst);
  check(fp.some((x) => /pushDown/.test(x)), 'the party: the "too much" card came up', fp);
  rep = await view(p);
  check(/A careful owner would have done some things differently/.test(rep) && /worth rethinking/.test(rep), 'party handled poorly: not as good, choices worth rethinking');
  check(!/Nothing was left for later/.test(rep), 'party handled poorly: something is left for later');
  await shot(p, '5-party-handled-poorly', '#sc-report');
  await p.click('[data-sc="back"]');

  /* The illness scare: "Phone the vet" on the card is the right answer. */
  await p.click('[data-pr="close"]').catch(() => {});
  await p.waitForSelector('#le-setup');
  await p.click('[data-le-try="sickScare"]'); await p.waitForSelector('#sc-h');
  const ss = await playThrough(p, best, async (card, seen) => {
    if (card === 'A chewed wrapper' && !seen.includes('phoned')) {
      check(await p.locator('#sc-card [data-sc-opt="phoneNow"].vetopt').count() === 1, 'the wrapper card offers phoning the vet as an option');
      await shot(p, '6-illness-scare-card', '#sc-card');
      await p.click('[data-sc="vet"]'); seen.push('phoned');
      check(await p.locator('#sc-line').innerText().then((t) => t.length > 20), 'phoning the vet gives the nurse\'s answer');
      return (await p.locator('#sc-card-h').innerText().catch(() => '')) !== card;
    }
  });
  check(ss.includes('phoned') && ss.some((x) => /phoneNow|outOfReach/.test(x)), 'the illness scare: phoned, then chose', ss);
  check(/as well as a careful owner/.test(await view(p)), 'phoning the vet is never marked down');
  await p.click('[data-sc="back"]');

  /* A weekend away, planned well. */
  await p.click('[data-pr="close"]').catch(() => {});
  await p.waitForSelector('#le-setup');
  await p.click('[data-le-try="weekendAway"]'); await p.waitForSelector('#sc-h');
  const wa = await playThrough(p, best);
  check(wa.some((x) => /homeSitter/.test(x)) && wa.some((x) => /practise/.test(x)), 'weekend away: planned and practised', wa);
  check(/as well as a careful owner/.test(await view(p)), 'weekend away planned well: as good as a careful owner');
  check(await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('trialrun.v1') || '{}'); return !s.sim || !s.sim.save; }), 'practising life events saves no trial');
  await p.click('[data-sc="back"]');
  await p.click('[data-pr="close"]').catch(() => {});

  /* ---------- 4. In the trial: a life event comes up by itself on key day 2 ---------- */
  await p.waitForSelector('[data-sim="start"]');
  if (await p.locator('[data-sim-mode="quick"][aria-pressed="false"]').count()) await p.click('[data-sim-mode="quick"]');
  await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
  check(await p.locator('#le-setup').count() === 0, 'the life events list is only on the set-up screen');
  await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-bar [data-sim-act]');
  /* Key day 1 on the plan, then the skip to key day 2. */
  for (let i = 0; i < 6 && await p.locator('#sim-card').count(); i++) { if (!(await p.locator('[data-sim="choose"]').count())) await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('[data-sim="choose"]'); await settle(p, 150); }
  await p.click('[data-sim="endDay"]'); await p.waitForSelector('[data-sim="toPlanner"]', { timeout: 30000 });
  await p.click('[data-sim="toPlanner"]'); await p.click('[data-sim="runSkip"]'); await p.waitForSelector('[data-sim="startDay"]', { timeout: 30000 });
  await p.click('[data-sim="startDay"]'); await p.waitForSelector('#sim-session');
  await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-bar [data-sim-act]');
  /* Through the day fast, as a careful owner (cards answered with their best option) until a life event's card is up. */
  const life = await p.evaluate((ids) => {
    const sim = TR.sim(), cards = new Set(ids.flatMap((id) => sim.D.scenarios[id].beatIds));
    for (let i = 0; i < 1440; i++) {
      const pe = sim.s.events.pending;
      if (pe && cards.has(pe.card)) return pe.card;
      if (pe) { const o = sim.D.cards[pe.card].card.options; sim.act({ type: 'decide', option: (o.find((x) => x.isPhoneVet) || o.find((x) => x.grade === 'best') || o[0]).id }); continue; }
      sim.step(1);
    }
    return null;
  }, IDS);
  check(['leSickWrapper', 'leStormForecast'].includes(life), 'a life event comes up by itself on key day 2 (the illness scare or the storm)', life);
  await p.evaluate(() => TR.rerender());
  await p.waitForSelector('#sim-card');
  const cardTitle = await p.locator('#sim-card h2, #sim-card h3').first().innerText();
  check(EN.items.some((it) => it.beats.some((bt) => bt.card.title === cardTitle)), 'its card shows on the trial\'s own card', cardTitle);
  const pick = life === 'leSickWrapper' ? 'phoneNow' : 'den';
  await p.click(`#sim-card [data-sim-opt="${pick}"]`); await p.click('[data-sim="choose"]'); await settle(p, 200);
  const dec = await p.evaluate((card) => window.__ev.filter(([n, pr]) => n === 'sim_decision' && pr.id === card).map(([, pr]) => pr), life);
  check(dec.length === 1 && dec[0].grade === 'best' && Object.keys(dec[0]).every((k) => ['id', 'grade', 'expired', 'seconds'].includes(k)), 'the decision is reported like every other card (id, grade, timing: no free text)', dec);
  /* (not lifecycle_message: the first session's tips send that, onboarding2 on as shipped) */
  check(!(await p.evaluate(() => window.__ev.map(([n]) => n))).some((n) => /life_?event|^life_/i.test(n)), 'no usage event of its own');
  /* The rest of the day on the plan, then the debrief. */
  for (let i = 0; i < 6 && await p.locator('#sim-card').count(); i++) { if (!(await p.locator('[data-sim="choose"]').count())) await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('[data-sim="choose"]'); await settle(p, 150); }
  await p.click('[data-sim="endDay"]'); await p.waitForSelector('[data-sim="toPlanner"]', { timeout: 30000 });
  await p.waitForSelector('#le-debrief');
  const db = await p.locator('#le-debrief').innerText();
  const met = EN.items.find((it) => it.beats.some((bt) => bt.id === life));
  check(db.includes(STR['lifeevents.debrief_title']) && db.includes(met.title) && db.includes(met.debrief), 'the debrief lists the life event with "What we learned"', db.slice(0, 300));
  check(/careful choice/.test(db) && await p.locator('#le-debrief [data-lesson]').count() >= 1, 'with the choice made and a lesson link');
  await shot(p, '7-trial-debrief', '#le-debrief');
  await axe(p, 'the debrief with a life event');
  await p.context().close();

  /* ---------- 5. 320 px, dark, reduced motion; German and Welsh ---------- */
  {
    const q = await mk({ viewport: { width: 320, height: 640 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await q.goto(URL); await ready(q); await q.waitForSelector('#le-setup');
    check(await overflow(q) === '', '320 px, dark: the set-up screen does not scroll sideways', await overflow(q));
    await q.click('[data-le-try="familyParty"]'); await q.waitForSelector('#sc-h');
    if (!(await q.locator('#sc-card').count())) await q.click('#sc-go');
    await q.waitForSelector('#sc-card');
    check(await overflow(q) === '', '320 px, dark: a life event card does not scroll sideways', await overflow(q));
    await q.context().close();
  }
  for (const [lang, tr, locale] of [['de', DE, 'de-DE'], ['cy', CY, 'cy-GB']]) {
    const q = await mk({ flags: Object.assign({ locales: ['en', lang] }, ON), locale, viewport: { width: 320, height: 720 } });
    await q.goto(URL); await ready(q); await q.waitForSelector('#le-setup');
    const t = await q.locator('#le-setup').innerText();
    const strs = LOC(lang, 'strings-lifeevents.json');
    check(t.includes(strs['lifeevents.setup_title']) && tr.items.every((it) => t.includes(it.title)), `${lang}: the life events are listed in the draft translation`, t.slice(0, 200));
    await q.click('[data-le-try="sickScare"]'); await q.waitForSelector('#sc-h');
    if (!(await q.locator('#sc-card').count())) await q.click('#sc-go');
    await q.waitForSelector('#sc-card');
    check((await q.locator('#sc-card-h').innerText()) === tr.items[3].beats[0].card.title, `${lang}: a card in the draft translation`);
    check(await overflow(q) === '', `${lang}, 320 px: no sideways scrolling`, await overflow(q));
    await q.context().close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('life-events: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
