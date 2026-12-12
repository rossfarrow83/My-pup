/* The realistic kitten trial (features/kitsim, behind the kitSim flag, which ships OFF; docs/kitten-sim.md).
   Checks:
   1. Flag off (as shipped, with the kitten course on): nothing changes. No kitsim module, data or wording is fetched,
      the Kitten tab has the hour-by-hour kitten trial exactly as before, nothing new is saved. With the flag on for a
      puppy, nothing is fetched either.
   2. Flag on, but the trial cannot be loaded: the Kitten tab is the hour-by-hour kitten trial, the same as with the
      flag off (the fallback, as for sim2).
   3. Flag on, a kitten: the set-up; key day 1 played to the end with the keyboard only (cards, commands, time, the
      night), focus on each new heading, one h1; the routine planner and "What happened"; the other key days; the
      result beside the careful carer, skill evidence on the skills board, the certificate naming the realistic trial,
      the badge, and analytics (trial_* and sim_* events from the existing catalogue, no free text).
   4. Reduced motion: no tail animation, and nothing moves by itself (no timers: time only passes when asked).
   5. 320 px, light and dark: no sideways scrolling on any of its screens.
   6. German: the trial's wording and the kitten's own text in German.
   7. axe (WCAG 2.2 AA) on each screen, light and dark, as in tests/seasons.js; also run by tests/a11y.js (SUITES).
   Run with: NODE_PATH=$(npm root -g) node tests/kitsim.js */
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
const STR = LOC('en', 'strings-kitsim.json'), DE = LOC('de', 'strings-kitsim.json');
const KITTEN = { v: 1, view: 'trial', onboard: { done: true, step: 'done' }, nation: 'eng', species: 'cat', speciesSet: true, pup: { name: 'Mog', look: 1 }, house: { people: ['Ada'], duty: 0 }, xp: 40 };
const PUPPY = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 40 };
const ON = { cats: true, kitSim: true };

(async () => {
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();

  const mk = async ({ flags = ON, save = KITTEN, viewport = { width: 390, height: 844 }, locale = 'en-GB', reducedMotion = 'no-preference', colorScheme = 'light', block = null } = {}) => {
    const ctx = await b.newContext({ viewport, locale, timezoneId: 'Europe/London', serviceWorkers: 'block', reducedMotion, colorScheme });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    /* analytics: every track() call is recorded (the catalogue and consent are tested in tests/analytics.js) */
    await ctx.addInitScript(() => { let real; window.__ev = []; Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => real, set: (v) => { real = v; v.track = (n, pr) => { window.__ev.push([n, pr || {}]); }; } }); });
    const extra = `\nwindow.TR_CONFIG.flags = Object.assign(window.TR_CONFIG.flags || {}, ${JSON.stringify(flags)});`;
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + extra }));
    if (block) await ctx.route(block, (r) => r.abort());
    const asked = [];
    ctx.on('request', (r) => asked.push(r.url()));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|Service Worker registration blocked|realistic kitten trial could not be loaded/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.asked = asked;
    return p;
  };
  const show = (p, view) => p.evaluate((v) => { TR.S.view = v; TR.render(); }, view);
  const settle = (p, ms = 80) => p.waitForTimeout(ms);
  const ready = (p) => p.waitForFunction(() => window.TR && TR.kitsimReady, null, { timeout: 20000 }).then(() => p.evaluate(() => TR.kitsimReady));
  const h1s = (p) => p.locator('h1').count();
  const view = (p) => p.locator('#view').innerText();
  const phase = (p) => p.evaluate(() => TR.S.cat.ksim.phase);
  /* sideways scrolling: '' if none, else what sticks out */
  const overflow = (p) => p.evaluate(() => { const e = [...document.querySelectorAll('#view *')].find((x) => { const r = x.getBoundingClientRect(); return r.width && r.right > window.innerWidth + 1 && !x.closest('details:not([open])'); }); return e ? e.tagName + '.' + e.className + ' ' + (e.textContent || '').slice(0, 40) : document.documentElement.scrollWidth > window.innerWidth + 1 ? 'page' : ''; });
  const focused = (p, sel) => p.evaluate((s) => !!document.activeElement && document.activeElement.matches(s), sel);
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
  /* Keyboard only: Tab (from where focus is) until the element matching sel has focus, then press key. */
  const tabTo = async (p, sel, key = 'Enter') => {
    for (let i = 0; i < 160; i++) {
      if (await focused(p, sel)) { if (key) await p.keyboard.press(key); await settle(p, 40); return true; }
      await p.keyboard.press('Tab');
    }
    throw new Error('could not reach ' + sel + ' with Tab');
  };
  /* The best option of the card on screen (from the kitten's data; the screen does not show grades). */
  const bestOption = (p) => p.evaluate(() => { const pe = TR.ksim().s.events.pending; const def = TR.kitD().cards[pe.card]; const o = def.card.options.find((x) => x.grade === 'best') || def.card.options.find((x) => x.grade === 'good'); return o.id; });
  /* What a careful player does next on a key day, as a selector for its button. */
  const nextMove = (p) => p.evaluate(() => {
    const sim = TR.ksim(), s = sim.s, has = (sel) => !!document.querySelector(sel);
    if (s.events.pending) return null;
    if (has('[data-ks="clean"]')) return '[data-ks="clean"]';
    if (has('[data-ks="redirectScratch"]')) return '[data-ks="redirectScratch"]';
    if (has('[data-ks="redirect"]')) return '[data-ks="redirect"]';
    if (has('[data-ks="giveSpace"]') && s.beh.id === 'hide') return '[data-ks="giveSpace"]';
    if (s.night && has('[data-ks="comfort"]') && window.__comforted !== s.t) { window.__comforted = s.t; return '[data-ks="comfort"]'; }
    if (has('[data-ks="scoopTray"]')) return '[data-ks="scoopTray"]';
    if (!s.night && s.needs.hunger > 55 && has('[data-ks="feed"]')) return '[data-ks="feed"]';
    if (!s.night && s.needs.boredom > 60 && has('[data-ks="playWand"]')) return '[data-ks="playWand"]';
    if (has('[data-ks="endPlay"]')) return '[data-act="kswait"][data-until="line"], [data-act="kswait"][data-min="15"]';
    return s.night ? '[data-act="kswait"][data-until="night"]' : '[data-act="kswait"][data-until="line"]';
  });
  /* Plays the rest of the current key day as a careful player, through the store (fast). */
  const playDayFast = (p) => p.evaluate(() => {
    for (let i = 0; i < 600 && TR.S.cat.ksim.phase === 'play'; i++) {
      const sim = TR.ksim(), s = sim.s;
      if (s.events.pending) { const def = TR.kitD().cards[s.events.pending.card]; TR.ksAct({ type: 'decide', option: (def.card.options.find((x) => x.grade === 'best') || def.card.options[0]).id }); continue; }
      if (!s.night && s.needs.hunger > 55 && !s.world.bowlFood) TR.ksAct({ type: 'feed' });
      if ((s.kit.trays || []).some((x) => x.dirt > 0.5)) TR.ksAct({ type: 'scoopTray' });
      TR.ksWait(s.night ? 600 : 180, s.night ? 'night' : 'line');
    }
    TR.render();
    return TR.S.cat.ksim.phase;
  });

  /* ---------- 1. Flag off (as shipped): nothing changes ---------- */
  let offHtml;
  {
    const p = await mk({ flags: { cats: true } });
    await p.goto(URL);
    check(await p.evaluate(() => TR.flag('kitSim') === false && TR.catMode === true), 'flag off by default (kitten course on)');
    await show(p, 'trial'); await settle(p, 300);
    offHtml = await p.locator('#view').innerHTML();
    check(await p.locator('#ks-setup, #ks').count() === 0 && await p.locator('#view [data-act="tsetup"], #view [data-act="tstart"]').count() > 0, 'flag off: the Kitten tab has the hour-by-hour kitten trial and nothing new');
    check(await p.evaluate(() => TR.kitsimReady === undefined && !('ksim' in TR)), 'flag off: the realistic kitten trial is not loaded');
    await p.evaluate(() => TR.save());
    check(await p.evaluate(() => { const c = JSON.parse(localStorage.getItem('trialrun.v1')).cat || {}; return !('ksim' in c) && !('ksimEv' in c); }), 'flag off: nothing new is saved');
    check(!p.asked.some((u) => /kitsim/.test(u)), 'flag off: no kitsim module, data or wording is fetched', p.asked.filter((u) => /kitsim/.test(u)));
    await p.context().close();
  }
  {
    const p = await mk({ save: PUPPY });
    await p.goto(URL); await settle(p, 600);
    check(await p.evaluate(() => TR.flag('kitSim') === true && !TR.catMode && TR.kitsimReady === undefined), 'flag on, a puppy: the kitten trial is not loaded');
    check(!p.asked.some((u) => /kitsim/.test(u)), 'flag on, a puppy: nothing of the kitten trial is fetched', p.asked.filter((u) => /kitsim/.test(u)));
    await p.context().close();
  }

  /* ---------- 2. Flag on, the trial cannot be loaded: the hour-by-hour kitten trial stays ---------- */
  {
    const p = await mk({ block: '**/features/kitsim/all.js' });
    await p.goto(URL);
    check(await ready(p) === 'failed', 'a failed load is noticed (TR.kitsimReady = "failed")');
    await show(p, 'trial'); await settle(p, 300);
    check(await p.locator('#view').innerHTML() === offHtml, 'a failed load: the Kitten tab is exactly the hour-by-hour kitten trial, as with the flag off');
    await p.context().close();
  }

  /* ---------- 3. Flag on, a kitten: key day 1 by keyboard, then the rest ---------- */
  const p = await mk();
  await p.goto(URL);
  check(await ready(p) === true, 'flag on: the realistic kitten trial loads after the first screen');
  check(['features/kitsim/load.js', 'features/kitsim/all.js', 'content/en/strings-kitsim.json'].every((f) => p.asked.some((u) => u.includes(f))), 'flag on: its modules and wording are fetched');
  await show(p, 'trial'); await settle(p, 200);
  check(await p.locator('#ks-setup').count() === 1 && (await view(p)).includes(STR['kitsim.setup.title']) && (await view(p)).includes(STR['kitsim.setup.draft']), 'the Kitten tab offers the realistic kitten trial, marked as a draft');
  check(await p.locator('#ks-setup [data-act="ksquick"]').count() === 1 && await p.locator('#ks-setup [data-mode="live"]').count() === 1, 'the hour-by-hour and live kitten trials are still offered');
  await p.click('[data-act="ksquick"]'); await settle(p);
  check(await p.locator('#view [data-act="tsetup"], #view [data-act="tstart"]').count() > 0 && await p.locator('#ks-back [data-act="ksreal"]').count() === 1, 'choosing the shorter trial shows it, with a way back');
  await p.click('[data-act="ksreal"]'); await settle(p);
  await axe(p, 'the set-up');
  await p.locator('[data-act="ksstart"]').focus();
  await p.keyboard.press('Enter'); await settle(p, 150);
  check(await phase(p) === 'play' && await focused(p, '#ks-h') && await h1s(p) === 1, 'Enter starts key day 1; focus moves to its heading; one h1');
  check((await view(p)).includes(STR['kitsim.play.key_day'].replace('{k}', 1).replace('{n}', 3).replace('{weeks}', 9)), 'key day 1 is at 9 weeks old');
  check(await p.locator('#ks-scene .ks-kitten[aria-hidden="true"] svg').count() === 1 && (await p.locator('#ks-say').innerText()).startsWith('Mog, '), 'the kitten is drawn, and described in words under the drawing');
  await axe(p, 'a key day');
  const t0 = await p.evaluate(() => TR.ksim().s.t);
  await p.waitForTimeout(1500);
  check(await p.evaluate((t) => TR.ksim().s.t === t, t0), 'time only passes when asked (no timers)');
  {
    const seen = { cards: 0, cardFocus: 0, acts: new Set(), night: false, h1: 0 };
    for (let i = 0; i < 400 && (await phase(p)) === 'play'; i++) {
      if (await p.locator('#ks-card').count()) {
        seen.cards++;
        if (await focused(p, '#ks-card-h')) seen.cardFocus++;
        if (seen.cards === 1) await axe(p, 'a decision card');
        await tabTo(p, `[data-act="ksopt"][data-opt="${await bestOption(p)}"]`);
        continue;
      }
      if (await h1s(p) !== 1) seen.h1++;
      if (await p.evaluate(() => TR.ksim().s.night)) seen.night = true;
      const sel = await nextMove(p);
      const ks = await p.evaluate((s) => { const e = document.querySelector(s); return e && e.dataset.ks; }, sel);
      if (ks) seen.acts.add(ks);
      await tabTo(p, sel);
    }
    check(await phase(p) === 'planner', 'key day 1 played to the end with the keyboard only', await p.evaluate(() => ({ phase: TR.S.cat.ksim.phase, t: TR.ksim() && TR.ksim().s.t })));
    if ((await phase(p)) !== 'planner') { console.log('errors', errs); process.exit(1); }
    check(seen.cards >= 4 && seen.cardFocus === seen.cards, `every decision card (${seen.cards}) takes focus to its heading`);
    check(seen.night && seen.acts.size >= 2 && seen.h1 === 0, `the night was played; commands used: ${[...seen.acts].join(', ')}; one h1 throughout`);
  }
  check(await focused(p, '#ks-h') && await h1s(p) === 1 && await p.locator('#ks-plan fieldset legend').count() >= 5, 'the routine planner: focus on its heading, one h1, a legend for each choice');
  await axe(p, 'the routine planner');
  /* a choice by keyboard: the arrow keys move along a radio group */
  await p.locator('input[name="ks-play"]:checked').focus();
  await p.keyboard.press('ArrowDown'); await settle(p);
  const chosen = await p.evaluate(() => document.querySelector('input[name="ks-play"]:checked').value);
  await p.keyboard.press('ArrowUp'); await settle(p);
  check(chosen !== 'wandOften' && await p.evaluate(() => document.querySelector('input[name="ks-play"]:checked').value) === 'wandOften', 'the routine is chosen with the arrow keys');
  await tabTo(p, '[data-act="ksskip"]'); await settle(p, 200);
  check(await phase(p) === 'skip' && await focused(p, '#ks-h') && (await view(p)).includes(STR['kitsim.skip.tray']), '"What happened" in the weeks between, focus on its heading');
  await axe(p, '"What happened"');
  await tabTo(p, '[data-act="ksnext"]'); await settle(p, 150);
  check(await phase(p) === 'play' && (await view(p)).includes(STR['kitsim.play.key_day'].replace('{k}', 2).replace('{n}', 3).replace('{weeks}', 11)), 'key day 2 at 11 weeks old');
  check(await playDayFast(p) === 'planner', 'key day 2 played');
  await p.evaluate(() => { TR.ksSkip(TR.S.cat.ksim.plan); TR.ksNextDay(); TR.render(); });
  check((await view(p)).includes(STR['kitsim.play.key_day'].replace('{k}', 3).replace('{n}', 3).replace('{weeks}', 14)), 'key day 3 at 14 weeks old');
  check(await playDayFast(p) === 'result', 'key day 3 played: the result');
  await settle(p, 200);
  {
    const txt = await view(p);
    check(txt.includes(STR['kitsim.result.title']) && txt.includes(STR['kitsim.result.carer_note']) && await h1s(p) === 1, 'the result: compared with a careful carer on the same kitten and events; one h1');
    const r = await p.evaluate(() => ({ t: TR.S.cat.trial, ev: TR.S.cat.ksimEv || {}, r: TR.S.cat.ksim.result }));
    check(r.t.status === 'done' && r.t.mode === 'sim' && r.t.kitsim && r.t.kitsim.decisions > 0 && r.r.grades, 'the kitten trial is recorded as done (mode sim)', r.t);
    check(Object.keys(r.ev).length >= 4 && await p.locator('.ks-ev li.got').count() === Object.keys(r.ev).length, `skills shown: ${Object.keys(r.ev).join(', ')}`);
    const board = await p.evaluate(() => ['toilet', 'feeding', 'sleep', 'play', 'health'].flatMap((s) => TR.skillEv(s)));
    const evLabels = Object.keys(r.ev).map((id) => STR['kitsim.ev.' + id]);
    check(evLabels.every((l) => board.some((x) => x[0] === l && x[1])), 'the evidence is on the skills board', board.filter((x) => /Kitten trial/.test(x[0])));
    check(!board.some((x) => /trial/i.test(x[0]) && !/Kitten trial:/.test(x[0]) && /hour/i.test(x[0])), 'the hour-by-hour trial\'s evidence is replaced, not doubled');
    await axe(p, 'the result');
    await show(p, 'pass'); await settle(p, 200);
    check((await view(p)).includes(STR['kitsim.cert_line'].split(':')[0]), 'the certificate names the realistic kitten trial');
    const ev = await p.evaluate(() => window.__ev);
    const names = new Set(ev.map(([n]) => n));
    for (const n of ['trial_started', 'trial_finished', 'sim_session_start', 'sim_session_end', 'sim_scene_summary', 'sim_decision']) check(names.has(n), 'analytics: ' + n);
    check(ev.filter(([n]) => /^trial_/.test(n)).every(([, pr]) => pr.mode === 'sim' && pr.species === 'cat'), 'analytics: trial events say mode sim, species cat');
    check(ev.filter(([n]) => /^(sim|trial)_/.test(n)).every(([, pr]) => Object.values(pr).every((v) => typeof v !== 'string' || v.length <= 40)), 'analytics: no free text');
    await show(p, 'trial'); await settle(p);
    await p.click('[data-act="ksagain"]'); await settle(p);
    check(await phase(p) === 'idle' && await p.locator('#ks-setup').count() === 1, 'Run it again goes back to the set-up');
  }
  await p.context().close();

  /* ---------- 4. Reduced motion ---------- */
  {
    const q = await mk({ reducedMotion: 'reduce' });
    await q.goto(URL); await ready(q);
    await show(q, 'trial'); await settle(q);
    await q.click('[data-act="ksstart"]'); await settle(q, 150);
    const anim = await q.evaluate(() => [...document.querySelectorAll('#ks-scene *')].map((e) => getComputedStyle(e).animationName).filter((a) => a && a !== 'none'));
    check(!anim.length, 'reduced motion: nothing in the scene is animated', anim);
    const t = await q.evaluate(() => TR.ksim().s.t);
    await q.waitForTimeout(1200);
    check(await q.evaluate((x) => TR.ksim().s.t === x, t), 'reduced motion: nothing moves by itself');
    await q.context().close();
  }

  /* ---------- 5. 320 px, light and dark ---------- */
  for (const colorScheme of ['light', 'dark']) {
    const q = await mk({ viewport: { width: 320, height: 640 }, colorScheme });
    await q.goto(URL); await ready(q);
    await show(q, 'trial'); await settle(q);
    const bad = [], over = async (what) => { const o = await overflow(q); if (o) bad.push(what + ': ' + o); };
    await over('set-up');
    await q.click('[data-act="ksstart"]'); await settle(q, 150);
    await over('key day');
    await q.evaluate(() => { TR.ksWait(180, 'line'); TR.render(); });
    if (await q.locator('#ks-card').count()) await over('card');
    await q.evaluate(() => { TR.S.cat.ksim.meters = true; TR.render(); });
    await over('needs shown');
    await playDayFast(q);
    await over('planner');
    await q.evaluate(() => { TR.ksSkip(TR.S.cat.ksim.plan); TR.render(); });
    await over('what happened');
    await q.evaluate(() => { TR.ksNextDay(); });
    await playDayFast(q); await q.evaluate(() => { TR.ksSkip(TR.S.cat.ksim.plan); TR.ksNextDay(); });
    await playDayFast(q);
    await over('result');
    check(!bad.length, `320 px (${colorScheme}): set-up, key day, card, needs, planner, "What happened" and the result fit`, bad);
    if (colorScheme === 'dark') await axe(q, 'the result at 320 px');
    await q.context().close();
  }

  /* ---------- 6. German ---------- */
  {
    const q = await mk({ locale: 'de-DE', flags: Object.assign({ locales: ['en', 'de'] }, ON) });
    await q.goto(URL); await ready(q);
    check(await q.evaluate(() => TR.lang === 'de' || document.documentElement.lang.startsWith('de')), 'German: the app is in German');
    check(q.asked.some((u) => u.includes('content/de/strings-kitsim.json')) && q.asked.some((u) => u.includes('content/de/kitsim/events.json')), 'German: its wording and the kitten\'s text are fetched in German');
    await show(q, 'trial'); await settle(q);
    check((await view(q)).includes(DE['kitsim.setup.title']) && !(await view(q)).includes(STR['kitsim.setup.title']), 'German: the set-up in German');
    await q.click('[data-act="ksstart"]'); await settle(q, 150);
    await q.evaluate(() => { TR.ksWait(180, 'line'); TR.render(); });
    let txt = await view(q);
    const cardTitles = [...JSON.stringify(LOC('de', 'kitsim/events.json')).matchAll(/"title":"([^"]+)"/g)].map((m) => m[1]);
    check(txt.includes(DE['kitsim.play.key_day'].replace('{k}', 1).replace('{n}', 3).replace('{weeks}', 9)) && cardTitles.some((x) => txt.includes(x)), 'German: the key day and its first card in German', txt.slice(0, 300));
    if (await q.locator('#ks-card').count()) { await q.click(`[data-act="ksopt"][data-opt="${await bestOption(q)}"]`); await settle(q); }
    txt = await view(q);
    check(txt.includes('Kätzchenzimmer') && !/kitten's room|What will you do|Phone the vet/.test(txt), 'German: the room, commands and the kitten\'s description in German', txt.slice(0, 900));
    await q.context().close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log('errors', errs); process.exit(1); }
  console.log('all ok');
})().catch((e) => { console.error(e); process.exit(1); });
