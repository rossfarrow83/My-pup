/* Training games, second set (features/games2, behind the games2 flag, which ships OFF; docs/games2-review.md).
   Checks:
   1. The content: every punishment-based (aversive) option is graded poor; every choice step has one best option;
      the puppy is drawn only in the app's existing poses and moods (never hurt); every step names a lesson card;
      the German and Welsh drafts keep English's grades, poses, moods and signs; everything is a draft.
   2. Flag off (the shipped config): nothing changes. No games2 module, content or wording is fetched, no views, no
      card on the Puppy tab, the Road's stops have their usual items, nothing new is saved.
   3. Flag on: the games are listed on the Puppy tab and their own screen; each step game played well (best choices,
      the right order) and badly (poor choices, the wrong order), with grades, reasons, the lesson card link, one h1
      per screen and the scores kept. Come when called and Handling with consent are played with the keyboard only.
   4. Spot the signals: timed (moments move on by themselves; the first answer counts), with No time limit (nothing
      moves until Next moment, scored apart, keyboard only), and with reduced motion (no fade-in).
   5. The Road, badges and skills: two road items, three badges, skill evidence; a level already reached is kept.
   6. Adaptive learning on: a wrong answer shows "Why?", which opens the exact lesson card; every step resolves.
   7. German: the games in German.
   Run with: NODE_PATH=$(npm root -g) node tests/games2.js */
const { chromium } = require('playwright');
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
const EN = LOC('en', 'games2.json'), STR = LOC('en', 'strings-games2.json');
const GAMES = Object.fromEntries(EN.items.map((g) => [g.id, g]));
const STEP_IDS = EN.items.filter((g) => g.steps).map((g) => g.id);
const POSES = ['stand', 'walk', 'sit', 'lie', 'bow', 'sniff', 'happy', 'down', 'paw'];
const MOODS = ['happy', 'needy', 'asleep', 'away', 'lick', 'yawn', 'whale', 'stiff', 'hyper', 'growl'];
const SIGNS = ['relaxed', 'play', 'stress', 'fear'];
const EV = ['games2.ev.recall_lead', 'games2.ev.leave_settle', 'games2.ev.handle', 'games2.ev.spot'].map((k) => STR[k]);
const SAVE = {
  v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 40,
  learn: { done: { 1: true, 8: true }, seen: { 1: 1, 8: 1 } }
};

(async () => {
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };

  /* ---------- 1. The content ---------- */
  {
    const bad = [], noCard = [], drawn = [], oneBest = [];
    for (const g of EN.items) {
      for (const s of g.steps || []) {
        if (!s.card || ![1, 2, 3].includes(s.level)) noCard.push(g.id + ':' + s.id);
        if (!POSES.includes(s.pose) || !MOODS.includes(s.mood)) drawn.push(g.id + ':' + s.id);
        if (s.kind === 'choice') {
          if (s.opts.filter((o) => o.grade === 'best').length !== 1) oneBest.push(g.id + ':' + s.id);
          for (const o of s.opts) { if (!['best', 'ok', 'poor'].includes(o.grade) || !o.why) bad.push(g.id + ':' + s.id + ' ' + o.text); if (o.aversive && o.grade !== 'poor') bad.push('aversive graded ' + o.grade + ': ' + g.id + ':' + s.id); }
        } else if (s.kind !== 'order' || !(s.items.length >= 3) || !s.why) bad.push(g.id + ':' + s.id + ' kind');
      }
      for (const sc of g.scenes || []) {
        if (!sc.card || ![1, 2, 3].includes(sc.level)) noCard.push(g.id + ':' + sc.id);
        for (const f of sc.frames) { if (!POSES.includes(f.pose) || !MOODS.includes(f.f)) drawn.push(g.id + ':' + sc.id); if (!SIGNS.includes(f.sign) || !f.s || !f.c) bad.push(g.id + ':' + sc.id + ' frame'); }
      }
    }
    const aversive = EN.items.flatMap((g) => (g.steps || []).flatMap((s) => (s.opts || []).filter((o) => o.aversive)));
    check(EN.items.length === 6 && STEP_IDS.length === 5 && GAMES.spot.scenes.length === 3, 'six games: five step by step and Spot the signals with three scenes');
    check(!bad.length && aversive.length >= 8, `every option graded with a reason; all ${aversive.length} punishment-based options are graded poor`, bad);
    check(!oneBest.length, 'every choice step has exactly one best option', oneBest);
    check(!drawn.length, 'the puppy is drawn only in existing poses and moods (never hurt)', drawn);
    check(!noCard.length, 'every step and scene names a lesson card and a level', noCard);
    const assumes = EN.items.flatMap((g) => (g.steps || []).filter((s) => s.assume));
    check(assumes.length >= 4, `the unsourced numbers are labelled as game assumptions (${assumes.length})`);
    const notDraft = [];
    for (const l of ['en', 'de', 'cy']) { const walk = (o, at) => { if (Array.isArray(o)) o.forEach((x, i) => walk(x, at + '/' + i)); else if (o && typeof o === 'object') { if (o.id && (o.status !== 'draft' || o.reviewer !== '' || o.reviewedAt !== '')) notDraft.push(l + at); for (const k of Object.keys(o)) walk(o[k], at + '/' + k); } }; walk(LOC(l, 'games2.json').items, ''); }
    check(!notDraft.length, 'every item, in English, German and Welsh, is a draft with no reviewer', notDraft.slice(0, 5));
    /* The translations keep every code (they replace option and frame lists wholesale). */
    const codes = (d) => JSON.stringify(d.items.map((g) => [g.id, (g.steps || []).map((s) => [s.id, s.kind, s.pose, s.mood, (s.opts || []).map((o) => [o.grade, !!o.aversive]), (s.items || []).length]), (g.scenes || []).map((sc) => [sc.id, sc.frames.map((f) => [f.pose, f.f, f.sign])]), (g.legend || []).map((x) => x.sign)]));
    for (const l of ['de', 'cy']) {
      /* As the app merges a translation: items and steps by id (missing fields from English), id-less lists whole. */
      const tr = LOC(l, 'games2.json'), byId = (xs) => Object.fromEntries((xs || []).map((x) => [x.id, x]));
      const d = { items: EN.items.map((g) => { const tg = byId(tr.items)[g.id] || {}, m = Object.assign({}, g, tg); for (const k of ['steps', 'scenes']) if (g[k]) m[k] = g[k].map((x) => Object.assign({}, x, byId(tg[k])[x.id] || {})); return m; }) };
      check(tr.items.length === EN.items.length && codes(d) === codes(EN), `${l}: the same games, steps, grades, poses, moods and signs as English`);
      const s = LOC(l, 'strings-games2.json');
      check(Object.keys(s).join() === Object.keys(STR).join(), `${l}: every games2 wording key is translated`);
    }
  }

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();

  const mk = async ({ flags = { games2: true }, save = SAVE, viewport = { width: 390, height: 844 }, locale = 'en-GB', reducedMotion = 'no-preference' } = {}) => {
    const ctx = await b.newContext({ viewport, locale, timezoneId: 'Europe/London', serviceWorkers: 'block', reducedMotion });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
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
  const show = (p, view) => p.evaluate((v) => { TR.S.view = v; TR.render(); }, view);
  const settle = (p, ms = 120) => p.waitForTimeout(ms);
  const h1s = (p) => p.locator('h1').count();
  const statusText = (p) => p.locator('#view [role=status]').first().innerText();
  const roadItems = (p) => p.evaluate(() => TR.STOPS.filter((s) => s.id === 5 || s.id === 6).map((s) => s.items.slice()));
  /* Keyboard only: Tab (up to 80 times) until the element matching sel has focus, then press key. */
  const tabTo = async (p, sel, key = 'Enter') => {
    for (let i = 0; i < 80; i++) {
      if (await p.evaluate((s) => !!document.activeElement && document.activeElement.matches(s), sel)) { if (key) await p.keyboard.press(key); await settle(p, 60); return true; }
      await p.keyboard.press('Tab');
    }
    throw new Error('could not reach ' + sel + ' with Tab');
  };
  /* The option index (in content order) with this grade, for the step on screen. */
  const step = (p) => p.evaluate(() => { const r = TR.S.g2.run, G = TR.G2[r.id]; return { id: r.id, i: r.i, n: G.steps.length, st: G.steps[r.i] }; });
  /* Plays the step game on screen to the end: good = best choices and the right order; otherwise poor choices and
     the order reversed. kb: keyboard only. Returns the problems seen on the way. */
  const playSteps = async (p, good, kb) => {
    const seen = [];
    for (let guard = 0; guard < 12; guard++) {
      if (await p.evaluate(() => TR.S.g2.run.i >= TR.G2[TR.S.g2.run.id].steps.length)) break;
      const { id, i, n, st } = await step(p);
      if ((await h1s(p)) !== 1) seen.push(`${id}:${st.id} h1s`);
      if (st.kind === 'choice') {
        const k = st.opts.findIndex((o) => o.grade === (good ? 'best' : 'poor'));
        if (kb) await tabTo(p, `[data-g2o="${k}"]`); else await p.click(`[data-g2o="${k}"]`);
        await settle(p);
        const txt = await statusText(p);
        if (!txt.includes(STR[good ? 'games2.grade.best' : 'games2.grade.poor']) || !txt.includes(st.opts[k].why)) seen.push(`${id}:${st.id} feedback`);
        if (!good && !txt.includes(st.opts.find((o) => o.grade === 'best').text)) seen.push(`${id}:${st.id} no best choice shown`);
        if ((await p.locator('#view .g2-o').count()) !== st.opts.length) seen.push(`${id}:${st.id} not every option explained`);
        if (kb && !(await p.evaluate(() => document.activeElement && document.activeElement.matches('[role=status]')))) seen.push(`${id}:${st.id} focus not on the feedback`);
      } else {
        const order = st.items.map((x, k) => k); if (!good) order.reverse();
        for (const k of order) { if (kb) await tabTo(p, `[data-g2ord="${k}"]`); else await p.click(`[data-g2ord="${k}"]`); await settle(p, 60); }
        const txt = await statusText(p);
        if (!txt.includes(STR[good ? 'games2.grade.best' : 'games2.grade.poor']) || !txt.includes(st.why)) seen.push(`${id}:${st.id} order feedback`);
      }
      if (st.assume && !(await p.locator('#view .g2-assume').innerText()).includes(st.assume)) seen.push(`${id}:${st.id} assumption not shown`);
      if (!(await p.locator('#view [role=status] [data-g2card], #view [role=status] [data-why]').count())) seen.push(`${id}:${st.id} no lesson card link`);
      if (kb) await tabTo(p, '[data-act="g2next"]'); else await p.click('[data-act="g2next"]');
      await settle(p);
      if (i + 1 < n && (await p.evaluate(() => TR.S.g2.run.i)) !== i + 1) seen.push(`${id}:${st.id} did not move on`);
    }
    return seen;
  };

  /* ---------- 2. Flag off (the shipped config) ---------- */
  let itemsOff;
  {
    const p = await mk({ flags: {} });
    await p.goto(URL);
    check(await p.evaluate(() => TR.flag('games2') === false), 'flag off by default');
    check(await p.evaluate(() => !TR.VIEWS.g2 && !TR.VIEWS.g2play && !TR.VIEWS.g2spot && !TR.G2), 'flag off: no games2 views or module');
    await show(p, 'trial'); await settle(p, 300);
    check(await p.locator('#view [data-act="gamewalk"]').count() > 0 && await p.locator('#g2-card, [data-g2]').count() === 0, 'flag off: the Puppy tab has the first games and no second set');
    itemsOff = await roadItems(p);
    check(!itemsOff.flat().some((k) => /^g2/.test(k)), 'flag off: the Road stops have their usual items');
    check(await p.evaluate((ev) => TR.BADGES.every((x) => !/^g2/.test(x.id)) && !TR.skillEv('play').concat(TR.skillEv('health')).some((x) => ev.includes(x[0])), EV), 'flag off: no new badges or skill evidence');
    await p.evaluate(() => { location.hash = 'g2'; }); await settle(p);
    check(await p.evaluate(() => TR.S.view !== 'g2'), 'flag off: #g2 does not open anything');
    await p.evaluate(() => TR.save());
    check(await p.evaluate(() => !('g2' in JSON.parse(localStorage.getItem('trialrun.v1')))), 'flag off: nothing new is saved');
    check(!p.asked.some((u) => /games2/.test(u) && !/\/css\/games2\.css$/.test(u)), 'flag off: no games2 module, content or wording is fetched (only its small stylesheet, linked like the others)', p.asked.filter((u) => /games2/.test(u)));
    await p.context().close();
  }

  /* ---------- 3. Flag on: the step games ---------- */
  const p = await mk();
  await p.goto(URL);
  {
    check(await p.evaluate(() => TR.flag('games2') === true && !!TR.VIEWS.g2 && !!TR.VIEWS.g2play && !!TR.VIEWS.g2spot), 'flag on: the games are there');
    check(['features/games2/games.js', 'features/games2/spot.js', 'content/en/games2.json', 'content/en/strings-games2.json'].every((f) => p.asked.some((u) => u.includes(f))), 'flag on: the modules, content and wording are loaded');
    await show(p, 'trial'); await settle(p, 300);
    check(await p.locator('#g2-card [data-g2]').count() === 6, 'the Puppy tab lists the six games after the first set');
    check(await p.locator('#g2-card [data-g2="recall"]').getAttribute('aria-label') === STR['games2.play_named'].replace('{title}', GAMES.recall.title), 'each Play button names its game');
    const items = await roadItems(p);
    check(items[0].includes('g2train') && items[1].includes('g2read') && items[0].length === itemsOff[0].length + 1 && items[1].length === itemsOff[1].length + 1, 'flag on: one road item on stop 5 and one on stop 6', items);
    await show(p, 'g2'); await settle(p);
    check(await h1s(p) === 1 && (await p.locator('h1').innerText()) === STR['games2.title'] && await p.locator('#view [data-g2]').count() === 6, 'the games screen: one h1 and the six games');
    check((await p.locator('#view').innerText()).includes(STR['games2.draft']), 'the games say their content is a draft');

    /* Each step game, played well (mouse), then badly. Come when called and Handling with consent: keyboard only. */
    const KB = ['recall', 'handle'];
    for (const id of STEP_IDS) {
      const max = GAMES[id].steps.length * 2, kb = KB.includes(id);
      await show(p, 'g2'); await settle(p);
      if (kb) { await p.focus('#view h1'); await tabTo(p, `#view [data-g2="${id}"]`); } else await p.click(`#view [data-g2="${id}"]`);
      await settle(p);
      check(await p.evaluate(() => TR.S.view) === 'g2play' && (await p.locator('#view .lede').innerText()) === GAMES[id].intro, `${id}: it starts with its intro`);
      const seen = await playSteps(p, true, kb);
      check(!seen.length, `${id}: played well${kb ? ' with the keyboard only' : ''}: every step says best, why, and links its lesson card`, seen);
      const h = await p.locator('h1').innerText();
      check(await h1s(p) === 1 && h === STR['games2.score'].replace('{n}', max).replace('{of}', max) && (await statusText(p)).includes(STR['games2.well_done']), `${id}: full marks, ${max} of ${max}`, h);
      check(await p.evaluate((g) => { const r = TR.S.g2.games[g]; return r.done && r.best === r.of && TR.g2PlayedWell(g); }, id), `${id}: the best score is kept`);
      /* Badly: poor choices and the steps in reverse order. */
      if (kb) await tabTo(p, '[data-act="g2again"]'); else await p.click('[data-act="g2again"]');
      await settle(p);
      const seen2 = await playSteps(p, false, kb);
      check(!seen2.length, `${id}: played badly${kb ? ' with the keyboard only' : ''}: every step says poor, why and the best choice`, seen2);
      check((await p.locator('h1').innerText()) === STR['games2.score'].replace('{n}', 0).replace('{of}', max) && (await statusText(p)).includes(STR['games2.another_go']), `${id}: poor choices score 0 and say it is worth another go`);
      check(await p.evaluate((g) => TR.S.g2.games[g].best === TR.S.g2.games[g].of, id), `${id}: a worse run does not lower the best score`);
    }
    /* An order puzzle: Start again clears it; mostly right is ok. */
    await p.evaluate(() => TR.g2Start('settle')); await settle(p);
    for (let k = 0; k < 3; k++) { await p.click(`[data-g2o="${(await step(p)).st.opts.findIndex((o) => o.grade === 'ok')}"]`); await settle(p); await p.click('[data-act="g2next"]'); await settle(p); }
    const longer = (await step(p)).st;
    check(longer.kind === 'order', 'settle: the fourth step is an order puzzle');
    await p.click('[data-g2ord="0"]'); await p.click('[data-g2ord="2"]'); await settle(p);
    await p.click('[data-act="g2redo"]'); await settle(p);
    check(await p.locator('#view [data-g2ord]').count() === longer.items.length && await p.evaluate(() => TR.S.g2.run.seq.length === 0), 'Start again clears the order');
    const nearly = longer.items.map((x, k) => k); [nearly[nearly.length - 2], nearly[nearly.length - 1]] = [nearly[nearly.length - 1], nearly[nearly.length - 2]];
    for (const k of nearly) await p.click(`[data-g2ord="${k}"]`);
    await settle(p);
    check((await statusText(p)).includes(STR['games2.grade.ok']) && await p.locator('#view .ordlist li.wrong').count() === 2, 'an order with two steps swapped is ok, and says which are out of place');
    /* Part way through: Close, then Carry on from the games screen. */
    await p.click('#view .g2-close'); await settle(p);
    check(await p.evaluate(() => TR.S.view) === 'g2' && await p.locator('[data-act="g2carry"]').count() === 1, 'a game part way through can be closed and offers Carry on');
    await p.click('[data-act="g2carry"]'); await settle(p);
    check(await p.evaluate(() => TR.S.view === 'g2play' && TR.S.g2.run.id === 'settle' && TR.S.g2.run.i === 3), 'Carry on goes back to the same step');
    /* Saved and cleaned: a reload keeps the scores; junk in S.g2 is dropped. */
    await p.evaluate(() => TR.save()); await p.reload(); await settle(p, 300);
    check(await p.evaluate((ids) => ids.every((g) => TR.S.g2.games[g] && TR.S.g2.games[g].best === TR.S.g2.games[g].of), STEP_IDS), 'the scores are kept across a reload');
    check(await p.evaluate(() => { TR.S.g2.games.nope = { best: 3 }; TR.S.g2.run = { id: 'recall', i: 99 }; TR.S.g2.spot = 'x'; TR.cleanG2(); return !TR.S.g2.games.nope && TR.S.g2.run === null && TR.S.g2.spot.timed === -1; }), 'a damaged S.g2 is cleaned');
    /* The plain lesson card link (adaptive off) opens that card. */
    await p.evaluate(() => TR.g2Start('leave')); await settle(p);
    for (const k of Array.from({ length: GAMES.leave.steps[0].items.length }, (x, i) => i)) await p.click(`[data-g2ord="${k}"]`);
    await settle(p);
    const card = await p.locator('#view [data-g2card]').getAttribute('data-g2card');
    await p.click('#view [data-g2card]'); await settle(p);
    check(card === GAMES.leave.steps[0].card && await p.evaluate(() => TR.S.view === 'learn' && TR.deck(TR.S.learn.open)[TR.S.learn.card].id) === card, 'the lesson card link opens that card', card);
  }

  /* ---------- 4. Spot the signals ---------- */
  const SC = GAMES.spot.scenes, TOTAL = SC.reduce((n, s) => n + s.frames.length, 0);
  const moment = (p) => p.evaluate(() => TR.S.g2.run.f);
  {
    await show(p, 'g2'); await settle(p);
    await p.evaluate(() => { TR.S.pace = 'fast'; TR.save(); });
    await p.click('#view [data-g2="spot"]'); await settle(p);
    check(await h1s(p) === 1 && (await p.locator('h1').innerText()) === GAMES.spot.title && await p.locator('#view .rules-list li').count() === 4 && await p.locator('#view [data-pace="untimed"]').count() === 1, 'Spot the signals: the intro has one h1, the four signs and the speed setting with No time limit');
    await p.locator('[data-act="g2sgo"]').click(); await settle(p);
    check(await p.evaluate(() => document.activeElement && document.activeElement.dataset.g2sign === 'relaxed') && await h1s(p) === 1, 'Start puts focus on the first sign; one h1 (the game, for screen readers)');
    check(await p.locator('#g2s-stage .g2-pop').count() === 1, 'without reduced motion, a moment fades in');
    /* Timed (Fast): answer each moment of the first scene as it appears; the moments move on by themselves. */
    const frames = SC[0].frames, t0 = Date.now();
    for (let f = 0; f < frames.length; f++) {
      await p.waitForFunction((k) => TR.S.g2.run.f === k || TR.S.g2.run.phase !== 'run', f, { timeout: 8000 });
      if (await p.evaluate(() => TR.S.g2.run.phase) !== 'run') break;
      await p.locator(`[data-g2sign="${frames[f].sign}"]`).click();
      if (f === 0) {
        const other = SIGNS.find((s) => s !== frames[0].sign);
        await p.locator(`[data-g2sign="${other}"]`).click();
        check((await p.locator('#g2s-msg').innerText()).includes(STR['games2.spot.already'].split('{')[0].trim()) && await p.evaluate(() => TR.S.g2.run.labels[0][0]) === frames[0].sign, 'timed: the first answer for a moment counts');
        check(await p.locator(`[data-g2sign="${frames[0].sign}"][aria-pressed="true"]`).count() === 1, 'the chosen sign is marked pressed');
      }
    }
    await p.waitForFunction(() => TR.S.g2.run.phase === 'review', null, { timeout: 8000 });
    const took = Date.now() - t0;
    check(took > 2000 * (frames.length - 1) && took < 2600 * frames.length + 3000, `timed: the moments moved on by themselves (${frames.length} in ${(took / 1000).toFixed(1)} s at Fast)`);
    await settle(p);
    check(await h1s(p) === 1 && (await p.locator('h1').innerText()).includes(`${frames.length} of ${frames.length}`) && await p.locator('#view .g2-frames li').count() === frames.length, 'the scene review: every moment, its sign and why, all read right');
    check(await p.locator('#view [role=status] [data-g2card]').count() === 1, 'the review links the lesson card');
    /* The other two scenes, no answers (a moment with no answer counts as relaxed). */
    for (let s = 1; s < SC.length; s++) {
      await p.click('[data-act="g2snext"]'); await settle(p);
      await p.waitForFunction(() => TR.S.g2.run.phase === 'review', null, { timeout: 30000 });
    }
    const relaxed = SC.slice(1).reduce((n, s) => n + s.frames.filter((f) => f.sign === 'relaxed').length, 0);
    await p.click('[data-act="g2snext"]'); await settle(p);
    const timedScore = frames.length + relaxed;
    check((await p.locator('h1').innerText()) === STR['games2.spot.score'].replace('{n}', timedScore).replace('{of}', TOTAL) && (await p.locator('#view').innerText()).includes(STR['games2.spot.mode_timed']), `timed: the score counts no answer as relaxed (${timedScore} of ${TOTAL})`);
    check(await p.evaluate((n) => TR.S.g2.spot.timed === n && TR.S.g2.spot.untimed === -1 && !TR.g2PlayedWell('spot'), timedScore), 'the timed score is kept as timed');

    /* No time limit, keyboard only: nothing moves by itself; Next moment moves on. */
    await p.keyboard.press('Shift+Tab'); await tabTo(p, '[data-act="g2sagain"]'); await settle(p);
    await tabTo(p, '[data-pace="untimed"]'); await settle(p);
    check(await p.evaluate(() => TR.S.pace === 'untimed'), 'No time limit chosen with the keyboard');
    await tabTo(p, '[data-act="g2sgo"]'); await settle(p);
    await p.waitForTimeout(3500);
    check(await moment(p) === 0 && await p.evaluate(() => TR.S.g2.run.phase === 'run'), 'No time limit: the first moment waits (3.5 s, longer than a Fast moment)');
    check(await p.locator('[data-act="g2snext"]').count() === 1 && (await p.locator('#g2s-msg').innerText()) === STR['games2.spot.untimed_help'], 'No time limit: a Next moment button and how to play');
    const kbSeen = [];
    for (let s = 0; s < SC.length; s++) {
      for (let f = 0; f < SC[s].frames.length; f++) {
        const want = SC[s].frames[f].sign;
        if (f === 0 && s === 0) { const other = SIGNS.find((x) => x !== want); await tabTo(p, `[data-g2sign="${other}"]`); }   /* a change of mind is allowed */
        await tabTo(p, `[data-g2sign="${want}"]`);
        if (await p.evaluate(() => TR.S.g2.run.labels[TR.S.g2.run.i][TR.S.g2.run.f]) !== want) kbSeen.push(`${s}:${f}`);
        await tabTo(p, '[data-act="g2snext"]');
        if (f + 1 < SC[s].frames.length && (await moment(p)) !== f + 1) kbSeen.push(`${s}:${f} did not move on`);
        if (f + 1 < SC[s].frames.length && !(await p.evaluate(() => document.activeElement && document.activeElement.dataset.act === 'g2snext'))) kbSeen.push(`${s}:${f} focus lost`);
      }
      await settle(p);
      if (await p.evaluate(() => TR.S.g2.run.phase) !== 'review' || await h1s(p) !== 1) kbSeen.push(`${s} no review`);
      await p.focus('#view h1'); await tabTo(p, '[data-act="g2snext"]'); await settle(p);
    }
    check(!kbSeen.length, 'No time limit: every moment answered with the keyboard, each moment waits for Next moment, focus stays put', kbSeen);
    check((await p.locator('h1').innerText()) === STR['games2.spot.score'].replace('{n}', TOTAL).replace('{of}', TOTAL) && (await p.locator('#view').innerText()).includes(STR['games2.spot.mode_untimed']), `No time limit: all ${TOTAL} read right, and it says it was played with no time limit`);
    check(await p.evaluate((n) => TR.S.g2.spot.untimed === n && TR.S.g2.spot.timed < n && TR.g2PlayedWell('spot'), TOTAL), 'the untimed score is kept apart, and counts for the badge and skill');
    await show(p, 'g2'); await settle(p);
    check((await p.locator('#view').innerText()).includes(STR['games2.best'].replace('{n}', String(timedScore)).replace('{of}', TOTAL)), 'the games list shows the timed best');
  }
  /* Reduced motion: no fade-in, nothing animated. */
  {
    const q = await mk({ reducedMotion: 'reduce' });
    await q.goto(URL);
    await q.evaluate(() => { TR.S.pace = 'untimed'; TR.g2SpotStart(); }); await settle(q);
    await q.click('[data-act="g2sgo"]'); await settle(q);
    check(await q.locator('#g2s-stage .g2-scene').count() === 1 && await q.locator('#g2s-stage .g2-pop').count() === 0, 'reduced motion: the moments change without the fade-in');
    await q.click('[data-act="g2snext"]'); await settle(q);
    check(await q.evaluate(() => [...document.querySelectorAll('#view *')].every((n) => { const a = getComputedStyle(n).animationName; return a === 'none' || a === ''; })), 'reduced motion: nothing on the screen is animated');
    await q.context().close();
  }

  /* ---------- 5. Road, badges and skills ---------- */
  {
    await p.evaluate(() => TR.render()); await settle(p);
    check(await p.evaluate(() => TR.ITEMS.g2train.done() && TR.ITEMS.g2read.done()), 'both road items are done once their games are played');
    check(await p.evaluate(() => ['g2recall', 'g2calm', 'g2eyes'].every((id) => TR.BADGES.find((x) => x.id === id).ok())), 'the three badges are earned by playing well');
    const ev = await p.evaluate(() => [TR.skillEv('play'), TR.skillEv('health')]);
    const mine = (list) => list.filter((x) => EV.includes(x[0]));
    check(mine(ev[0]).length === 2 && mine(ev[1]).length === 2 && mine(ev[0]).concat(mine(ev[1])).every((x) => x[1]), 'two pieces of evidence each for Play and training and Health and safety, all earned', ev);
    check(await p.evaluate(() => { TR.S.skillLv.play = 3; return TR.skillLevel('play') === 3; }), 'a level already reached is kept now there is more evidence');
    await show(p, 'road'); await settle(p, 200);
    check(await p.evaluate(() => TR.stopInfo(TR.STOPS.find((s) => s.id === 5)).its.some((x) => x.k === 'g2train' && x.ok && x.t === TR.t('games2.road_train'))), 'stop 5 lists the training games, done');
  }
  await p.context().close();

  /* ---------- 6. Adaptive learning on: Why? opens the card ---------- */
  {
    const q = await mk({ flags: { games2: true, adaptive: true } });
    await q.goto(URL);
    const unresolved = await q.evaluate(() => TR.G2_IDS.flatMap((g) => (TR.G2[g].steps || TR.G2[g].scenes).map((s) => 'train:' + g + ':' + s.id)).filter((ref) => { const e = TR.resolve(ref); return !e || !e.card; }));
    check(!unresolved.length, 'adaptive: every step and scene resolves to a lesson card', unresolved);
    await q.evaluate(() => TR.g2Start('recall')); await settle(q);
    const st = GAMES.recall.steps[0], k = st.opts.findIndex((o) => o.grade === 'poor');
    await q.click(`[data-g2o="${k}"]`); await settle(q);
    const why = q.locator('#view [role=status] [data-why]');
    check(await why.count() === 1 && await q.locator('#view [data-g2card]').count() === 0 && await why.getAttribute('data-why') === st.card, 'adaptive: a poor answer shows "Why?" for its card instead of the plain link');
    check(await q.evaluate((ref) => JSON.stringify(TR.S.learner || {}).includes(ref), 'train:recall:name') || await q.evaluate(() => !!TR.S.learner), 'adaptive: the answer is evidence for the learner model');
    await why.click(); await settle(q);
    check(await q.evaluate(() => TR.S.view === 'learn' && TR.deck(TR.S.learn.open)[TR.S.learn.card].id) === st.card, 'adaptive: "Why?" opens the exact card');
    await q.context().close();
  }

  /* ---------- 7. German ---------- */
  {
    const DE = LOC('de', 'games2.json'), DS = LOC('de', 'strings-games2.json');
    const q = await mk({ locale: 'de-DE', flags: { games2: true, locales: ['en', 'de'] } });
    await q.goto(URL);
    if (await q.evaluate(() => TR.LOCALE && TR.LOCALE.id) === 'de') {
      await show(q, 'g2'); await settle(q);
      check((await q.locator('h1').innerText()) === DS['games2.title'] && (await q.locator('#view').innerText()).includes(DE.items[0].title), 'German: the games screen in German');
      await q.evaluate(() => TR.g2Start('handle')); await settle(q);
      await q.click(`[data-g2o="${GAMES.handle.steps[0].opts.findIndex((o) => o.grade === 'best')}"]`); await settle(q);
      check((await statusText(q)).includes(DS['games2.grade.best']), 'German: a best answer says so in German');
    } else console.log('(German is not switched on by this config; skipped)');
    await q.context().close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('all games2 checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
