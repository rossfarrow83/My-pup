/* Adaptive learning (features/adaptive, behind the adaptive flag, which ships OFF; docs/adaptive-learning.md).
   Checks:
   1. Flag off: nothing changes. No adaptive module or wording is fetched, no learner model is saved, no "Why?" link
      on a wrong answer, practice and the daily question are picked exactly as before, no "Your learning" anywhere,
      no difficulty suggestion in the simulation's set-up.
   2. Flag on, existing progress: the model is built from it once; medals, right answers and Puppy remembers are
      exactly as before; the model is saved and kept across a reload.
   3. Item choice: due reviews first, then the weakest skill, at a level that suits; the daily question stays the
      same all day; "Practise my weakest skill" asks about that skill.
   4. Mistake -> card: a wrong answer in a lesson check, practice, the daily question, Puppy remembers, the theory
      test's results, the food game, the hazards and reading parts and the simulation shows "Why?", which opens the
      exact lesson card; #card= opens a card from a link; "Back" returns. Every content item and simulation tag has a
      link that opens a card that exists. Kitten course: a kitten game mistake opens a kitten lesson card.
   5. "Your learning": one h1, a band in words for every skill (not colour alone), what to practise next, how it works.
   6. The theory test is the same for everyone: 20 questions, 5 from each block, the same draw as with the flag off.
   7. The simulation's set-up shows a suggested difficulty, and does not change the choice.
   Run with: NODE_PATH=$(npm root -g) node tests/adaptive.js */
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
const EN = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en', f), 'utf8'));
const BANK = EN('question-bank.json').items.filter((q) => !q.nation || q.nation === 'eng');
/* Some right answers and two questions in Puppy remembers (due today), as someone part way through would have. */
const RIGHT = BANK.slice(0, 8).map((q) => q.id), WRONG = BANK.slice(10, 12).map((q) => q.id);
const SAVE = {
  v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 140,
  learn: { done: { 1: true, 2: true, 5: true }, seen: { 1: 1, 2: 1, 5: 1 } },
  qr: Object.fromEntries(RIGHT.concat(['L1.0', 'L2.0']).map((id) => [id, true])),
  review: Object.fromEntries(WRONG.map((id) => [id, { sk: 'law', due: '2020-01-01', step: 0, n: 0, last: '2019-12-31' }])),
  snack: { order: null, i: 0, picked: null, right: 0, done: true, best: 12 }
};

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };

  const mk = async ({ flags = { adaptive: true }, save = SAVE, viewport = { width: 390, height: 844 } } = {}) => {
    const ctx = await b.newContext({ viewport, timezoneId: 'Europe/London', serviceWorkers: 'block' });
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
  const settle = (p, ms = 150) => p.waitForTimeout(ms);
  const h1s = (p) => p.locator('h1').count();
  const cardNow = (p) => p.evaluate(() => TR.S.view === 'learn' && typeof TR.S.learn.open === 'number' ? TR.deck(TR.S.learn.open)[TR.S.learn.card].id : null);
  /* Clicks the first "Why?" link in the feedback and says whether it opened that exact card. */
  const followWhy = async (p, scope = '#view') => {
    const btn = p.locator(scope + ' [data-why]').first();
    if (!(await btn.count())) return { ok: false, why: 'no link' };
    const want = await btn.getAttribute('data-why'), label = await btn.innerText();
    await btn.click(); await settle(p);
    const got = await cardNow(p), hash = await p.evaluate(() => location.hash);
    return { ok: got === want && hash === '#card=' + want, want, got, hash, label };
  };
  const goBack = async (p) => { await p.click('#ad-back'); await settle(p); return p.evaluate(() => TR.S.view); };
  /* The daily question as it was picked before this feature (features/daily.js). */
  const oldDaily = (p) => p.evaluate(() => { const qs = TR.pool().map((q) => q.id).sort(), r = TR.seeded(TR.today() + TR.S.nation), due = TR.reviewDue(); return due.length ? due[0] : qs[Math.floor(r() * qs.length)]; });
  const freshDaily = (p) => p.evaluate(() => { TR.S.daily.day = null; TR.ensureDaily(); return TR.S.daily.q; });
  const medals = (p) => p.evaluate(() => TR.SKILLS.map((s) => [s.id, TR.skillLevel(s.id)]));
  /* The theory draw with a fixed random sequence, so the flag on and off can be compared. */
  const drawFixed = (p) => p.evaluate(() => {
    const real = Math.random; let x = 12345; Math.random = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
    try { return TR.drawTest().map((q) => q.id); } finally { Math.random = real; }
  });

  /* ---------- 1. Flag off (the shipped config): exactly as before ---------- */
  let medalsBefore, drawOff;
  {
    const p = await mk({ flags: {} });
    await p.goto(URL);
    check(await p.evaluate(() => TR.flag('adaptive') === false), 'flag off by default');
    medalsBefore = await medals(p);
    drawOff = await drawFixed(p);
    check(await p.evaluate(() => !TR.VIEWS.learning && !TR.VIEWS.practise && !TR.S.learner), 'flag off: no Your learning view and no learner model');
    check(await p.evaluate(() => TR.whyLink('q:' + TR.pool()[0].id) === '' && TR.pickLearning('practice', TR.pool()) === null), 'flag off: the learning hooks do nothing');
    check(await freshDaily(p) === await oldDaily(p), 'flag off: the daily question is picked as before (a due review first)');
    /* A wrong daily answer: no Why? link */
    await show(p, 'road'); await settle(p);
    const wrongDaily = await p.evaluate(() => { const q = TR.qOf(TR.S.daily.q); return TR.S.daily.o.find((o) => o !== q.a); });
    await p.click(`[data-daily="${wrongDaily}"]`); await settle(p);
    check(await p.locator('.alert').count() > 0 && await p.locator('[data-why]').count() === 0, 'flag off: a wrong daily answer has no Why? link');
    /* Practice: a wrong answer, no link */
    await p.evaluate(() => { TR.S.view = 'test'; TR.S.prac.on = true; TR.pracNext(); TR.render(); });
    const wrongP = await p.evaluate(() => TR.S.prac.o.find((o) => o !== TR.bankQ(TR.S.prac.cur).a));
    await p.click(`[data-pq="${wrongP}"]`); await settle(p);
    check(await p.locator('[data-why]').count() === 0, 'flag off: a wrong practice answer has no Why? link');
    for (const v of ['me', 'learn', 'trial']) { await show(p, v); await settle(p, 300); }
    check(await p.locator('#ad-me, #ad-simsug').count() === 0, 'flag off: no Your learning card in Me and no suggestion in the simulation');
    await p.evaluate(() => TR.save());
    check(await p.evaluate(() => !('learner' in JSON.parse(localStorage.getItem('trialrun.v1')))), 'flag off: nothing new is saved');
    check(!p.asked.some((u) => /features\/adaptive\/|strings-adaptive/.test(u)), 'flag off: no adaptive module or wording is fetched', p.asked.filter((u) => /adaptive/.test(u)));
    await p.context().close();
  }

  /* ---------- 2. Flag on: the model is built from existing progress, nothing is lost ---------- */
  const p = await mk();
  await p.goto(URL);
  {
    check(await p.evaluate(() => TR.flag('adaptive') === true && !!TR.VIEWS.learning), 'flag on: Your learning is there');
    check(p.asked.some((u) => /features\/adaptive\/index\.js/.test(u)) && p.asked.some((u) => /strings-adaptive\.json/.test(u)), 'flag on: the modules and wording are loaded');
    const L = await p.evaluate(() => TR.S.learner);
    check(L && L.v === 1 && L.seeded >= RIGHT.length + WRONG.length, 'the model is built from the progress already there', L && L.seeded);
    check(L && L.items['q:' + WRONG[0]] && L.items['q:' + WRONG[0]].last === false && L.items['q:' + RIGHT[0]].last === true, 'right answers and Puppy remembers both count');
    check(L && L.items['food:0'] && L.sk.feeding && L.sk.feeding.n > 0, 'the food game best run counts (for feeding)');
    check(JSON.stringify(await medals(p)) === JSON.stringify(medalsBefore), 'medals are exactly the same as with the flag off', [medalsBefore, await medals(p)]);
    check(await p.evaluate(([r, w]) => r.every((id) => TR.S.qr[id]) && w.every((id) => TR.S.review[id] && TR.S.review[id].due === '2020-01-01'), [RIGHT, WRONG]), 'right answers and Puppy remembers are untouched');
    await p.evaluate(() => TR.save());
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.v1')).learner);
    check(saved && JSON.stringify(saved) === JSON.stringify(L), 'the model is saved with the progress');
    await p.reload();
    check(JSON.stringify(await p.evaluate(() => TR.S.learner)) === JSON.stringify(L), 'a reload keeps the same model (it is not built twice)');
    /* An unreadable saved model is rebuilt, never trusted */
    const rebuilt = await p.evaluate(() => { TR.S.learner = { v: 9, junk: true }; return TR.model(); });
    check(rebuilt.v === 1 && rebuilt.seeded === L.seeded, 'an unreadable saved model is built again from progress');
  }

  /* ---------- 3. Choosing questions ---------- */
  {
    const r = await p.evaluate(() => {
      const due = TR.reviewDue();
      const prac = TR.pickLearning('practice', TR.pool());
      return { due, prac: prac && prac.id };
    });
    check(r.due.length === 2 && r.due.includes(r.prac), 'practice: a due Puppy remembers question comes first', r);
    check(await freshDaily(p) === (await p.evaluate(() => TR.reviewDue()))[0] || (await p.evaluate(() => TR.reviewDue())).includes(await p.evaluate(() => TR.S.daily.q)), 'daily: a due review comes first');
    /* With nothing due: the weakest skill, at a level that suits */
    const w = await p.evaluate(() => {
      const keep = TR.S.review; TR.S.review = {};
      const m = TR.model(), skills = [...new Set(TR.pool().map((q) => TR.skOfQ(q.id)))];
      const weak = TR.M.weakest(m, skills)[0];
      const picks = []; for (let i = 0; i < 6; i++) { const q = TR.pickLearning('practice', TR.pool()); picks.push([q.id, TR.skOfQ(q.id), (TR.QTAG[q.id] || {}).level]); }
      const target = TR.M.mastery(m, weak).level, levels = TR.pool().filter((q) => TR.skOfQ(q.id) === weak).map((q) => TR.QTAG[q.id].level);
      TR.S.review = keep;
      return { weak, picks, target, hasTarget: levels.includes(target) };
    });
    check(w.picks.every((x) => x[1] === w.weak), 'practice: the weakest skill comes first when nothing is due', w);
    check(!w.hasTarget || w.picks.every((x) => x[2] === w.target), 'practice: at the level that suits the person', w);
    const d1 = await freshDaily(p);
    await show(p, 'road'); await settle(p); await show(p, 'me'); await settle(p);
    check(await p.evaluate(() => TR.S.daily.q) === d1 && await freshDaily(p) === d1, 'daily: the same question all day');
  }

  /* ---------- 4. Mistake -> the card that explains it ---------- */
  {
    /* The daily question (on the Road) */
    await p.evaluate(() => { TR.S.daily.day = null; TR.S.daily.last = null; TR.S.view = 'road'; TR.render(); });
    await settle(p);
    const dq = await p.evaluate(() => TR.S.daily.q);
    const wrongD = await p.evaluate(() => { const q = TR.qOf(TR.S.daily.q); return TR.S.daily.o.find((o) => o !== q.a); });
    await p.click(`[data-daily="${wrongD}"]`); await settle(p);
    let r = await followWhy(p);
    check(r.ok && r.want === (await p.evaluate((id) => TR.QTAG[id].card, dq)), 'daily: a wrong answer links to the exact card', r);
    check(/^Why\? Lesson \d+: /.test(r.label || ''), 'the link says Why? and names the lesson and card', r.label);
    check(await p.locator('#ad-back').count() === 1 && await h1s(p) === 1, 'the card shows a Back button and one h1');
    check(await goBack(p) === 'road', 'Back returns to the Road');
    check(await p.evaluate(() => TR.S.learn.open == null || TR.S.learn.open !== 'review'), 'the lessons are as they were');

    /* Practice */
    await p.evaluate(() => { TR.S.view = 'test'; TR.S.prac.on = true; TR.pracNext(); TR.render(); });
    const pq = await p.evaluate(() => TR.S.prac.cur);
    const wrongP = await p.evaluate(() => TR.S.prac.o.find((o) => o !== TR.bankQ(TR.S.prac.cur).a));
    await p.click(`[data-pq="${wrongP}"]`); await settle(p);
    r = await followWhy(p);
    check(r.ok && r.want === (await p.evaluate((id) => TR.QTAG[id].card, pq)), 'practice: a wrong answer links to the exact card', r);
    check(await goBack(p) === 'test' && await p.evaluate(() => TR.S.prac.on && TR.S.prac.cur) === pq, 'Back returns to the same practice question');

    /* A lesson's check question */
    await p.evaluate(() => { TR.S.view = 'learn'; Object.assign(TR.S.learn, { open: 4, card: TR.deck(4).length - 1, picked: null }); TR.openLesson(); TR.render(); });
    const lq = await p.evaluate(() => 'L4.' + TR.checkIndex(4)), wrongL = await p.evaluate(() => TR.checkQ(4).opts.findIndex((o, k) => k !== TR.checkQ(4).a));
    await p.click(`[data-lq="${wrongL}"]`); await settle(p);
    r = await followWhy(p, '#dcard');
    check(r.ok && r.want === (await p.evaluate((id) => TR.QTAG[id].card, lq)), 'lesson check: a wrong answer links to the exact card', r);
    check(await p.locator('#dcard').count() === 1 && await goBack(p) === 'learn' && await p.evaluate(() => TR.S.learn.open === 4 && TR.deck(4)[TR.S.learn.card].id === 'l4-check'), 'Back returns to the check card');

    /* Puppy remembers */
    await p.evaluate((id) => { TR.S.review[id] = { sk: 'law', due: '2020-01-01', step: 0, n: 0, last: '2019-12-31' }; TR.revStart(); }, BANK[20].id);
    await settle(p);
    const rid = await p.evaluate(() => TR.S.rev && TR.S.rev.ids[TR.S.rev.i]);
    const wrongR = await p.evaluate(() => { const q = TR.qOf(TR.S.rev.ids[TR.S.rev.i]); return TR.S.rev.o.find((o) => o !== q.a); });
    await p.click(`[data-rq="${wrongR}"]`); await settle(p);
    r = await followWhy(p);
    check(rid && r.ok && r.want === (await p.evaluate((id) => TR.QTAG[id].card, rid)), 'Puppy remembers: a wrong answer links to the exact card', r);
    check(await goBack(p) === 'learn' && await p.evaluate(() => TR.S.learn.open) === 'review', 'Back returns to Puppy remembers');

    /* The theory test's results */
    await p.evaluate(() => { TR.S.view = 'test'; TR.S.prac.on = false; TR.S.test.mc = Object.assign(TR.S.test.mc, { status: 'run', i: 0, ans: [], qs: TR.drawTest() }); TR.render(); });
    for (let i = 0; i < 20; i++) {
      const o = await p.evaluate(() => { const mc = TR.S.test.mc, it = mc.qs[mc.i]; return it.o.find((x) => x !== TR.bankQ(it.id).a); });
      await p.click(`[data-tq="${o}"]`);
    }
    await settle(p);
    const res = await p.evaluate(() => ({ status: TR.S.test.mc.status, passed: TR.S.test.mc.passed, links: [...document.querySelectorAll('#view [data-why]')].map((x) => x.dataset.why), want: TR.S.test.mc.qs.map((q) => TR.QTAG[q.id].card) }));
    check(res.status === 'done' && !res.passed && res.links.length === 20 && res.links.every((c, i) => c === res.want[i]), 'theory results: every wrong answer links to its card', res);
    r = await followWhy(p);
    check(r.ok, 'theory results: the link opens the card', r);
    await goBack(p);

    /* The food game */
    await p.evaluate(() => { TR.S.view = 'learn'; TR.S.learn.open = 'snack'; TR.S.snack.order = null; TR.render(); });
    await settle(p);
    const food = await p.evaluate(() => { const K = TR.S.snack; return { i: K.order[K.i], safe: TR.SNACKS[K.order[K.i]].safe }; });
    await p.click(`[data-snack="${food.safe ? 0 : 1}"]`); await settle(p);
    r = await followWhy(p);
    check(r.ok && r.want === EN('game-food.json').items[food.i].card, 'food game: a wrong call links to the exact card', r);

    /* Hazards and reading: the results list links what was missed */
    const hz = await p.evaluate(() => { TR.S.view = 'test'; TR.S.test.hz = Object.assign(TR.S.test.hz, { status: 'done', found: [], wrong: [] }); TR.render(); return [...document.querySelectorAll('#view [data-why]')].length; });
    check(hz > 0, 'hazards results: each missed hazard links to its card', hz);

    /* Every content item, sim tag and coaching step has a link to a card that exists (the content side is in
       tests/adaptive.test.mjs; this is the app's side) */
    const more = EN('game-walk.json').items.map((x) => 'walk:' + x.id).concat(EN('hazards.json').items.map((x) => 'hz:' + x.id),
      EN('game-advert.json').items.map((x, i) => 'advert:' + i), EN('reading-clips.json').items.map((x, i) => 'rd:' + i));
    const all = await p.evaluate((more) => {
      const refs = more.concat(TR.pool().map((q) => 'q:' + q.id)).concat(Object.keys(TR.LESSONS).flatMap((n) => TR.LESSONS[n].quiz.map((x, i) => 'q:L' + n + '.' + i)),
        TR.SNACKS.map((x, i) => 'food:' + i), ['sit'], Object.keys(TR.SIM_TAGS).map((k) => 'sim:' + k), Object.keys(TR.COACH_TAGS).map((k) => 'coach:' + k));
      const bad = refs.filter((ref) => { const m = /data-why="([^"]+)"/.exec(TR.whyLink(ref)); if (!m) return true; const n = TR.lessonOfCard(m[1]); return !TR.deck(n).some((c) => c.id === m[1]); });
      return { n: refs.length, bad };
    }, more);
    check(all.bad.length === 0 && all.n > 120, `all ${all.n} questions, game items, simulation tags and coaching steps link to a card that exists`, all.bad);

    /* The simulation: its lesson links become Why? links, plain next to what went well */
    const sim = await p.evaluate(() => ({ why: TR.lessonLink('L5-toilet'), plain: TR.lessonLink('L5-toilet', true) }));
    check(/data-why="l5-c3"/.test(sim.why) && />Why\? Lesson 5: /.test(sim.why) && /data-why="l5-c3"/.test(sim.plain) && />Lesson 5: /.test(sim.plain), 'simulation: lesson links open the card; "Why?" only for mistakes', sim);
    /* The simulation's choices count as evidence (once each) */
    const simEv = await p.evaluate(() => { const before = (TR.S.learner.sk.toilet || { n: 0 }).n; TR.noteLearning('sim:L5-toilet', false); return [before, TR.S.learner.sk.toilet.n, TR.S.learner.cards['l5-c3'].s]; });
    check(simEv[1] === simEv[0] + 1 && simEv[2] === 'toilet', 'simulation evidence counts towards its skill and card', simEv);

    /* A deep link straight to a card */
    await p.goto(URL + '#card=l6-c2'); await settle(p, 300);
    check(await cardNow(p) === 'l6-c2' && await p.locator('#ad-back').count() === 0, '#card=l6-c2 opens that card (no Back from a link)');
  }

  /* ---------- 5. Your learning ---------- */
  {
    await show(p, 'me'); await settle(p);
    check(await p.locator('#ad-me').count() === 1 && /Practise my weakest skill/.test(await p.locator('#ad-me').innerText()), 'Me has a Your learning card with one-tap practice');
    await p.click('#ad-me [data-go="learning"]'); await settle(p);
    check(await p.evaluate(() => TR.S.view) === 'learning' && await h1s(p) === 1 && /Your learning/.test(await p.locator('h1').innerText()), 'Your learning: one h1');
    const sk = await p.evaluate(() => [...document.querySelectorAll('.ad-skill')].map((li) => ({ id: li.id, txt: li.innerText })));
    const BANDW = /Not enough answers yet|Just starting|Getting there|Solid|Strong/;
    check(sk.length === 6 && sk.every((s) => BANDW.test(s.txt)), 'every skill has its band in words, not colour alone', sk.map((s) => s.id));
    check(await p.locator('.ad-bar[aria-hidden="true"]').count() === 6, 'the bars are decoration only (hidden from screen readers)');
    check(await p.locator('.ad-skill [data-why]').count() > 0, 'a skill with a mistake offers its card to read again');
    check(/What to practise next/.test(await p.locator('#ad-next').innerText()) && await p.locator('#ad-next [data-act="adpractise"]').count() === 1, 'what to practise next');
    await p.evaluate((id) => { TR.S.review[id] = { sk: 'law', due: '2020-01-01', step: 0, n: 0, last: '2019-12-31' }; TR.render(); }, BANK[21].id);
    check(/One question from Puppy remembers is due today/.test(await p.locator('#ad-next').innerText()) && await p.locator('#ad-next [data-act="revgo"]').count() === 1, 'and the reviews due today');
    check(/never changes the theory test/i.test(await p.locator('#view details').textContent()) && /not shared with partners/.test(await p.locator('#view details').textContent()), 'how it works, what it never does, and privacy');
    /* Practise my weakest skill */
    const weak = await p.evaluate(() => TR.weakestSkill());
    await p.click('#ad-next [data-act="adpractise"]'); await settle(p);
    const ses = await p.evaluate(() => { const V = TR.practiseSession(); return V && Object.assign({ skills: V.ids.map((id) => TR.skOfQ(id)) }, V); });
    check(await p.evaluate(() => TR.S.view) === 'practise' && ses && ses.skill === weak && ses.ids.length > 0 && ses.skills.every((x) => x === weak), 'one tap starts five questions about the weakest skill', ses);
    check(await h1s(p) === 1, 'practise: one h1');
    for (let i = 0; i < ses.ids.length; i++) {
      const wrong = i === 0;
      const o = await p.evaluate((w) => { const V = TR.practiseSession(), q = TR.qOf(V.ids[V.i]); return w ? V.o.find((x) => x !== q.a) : q.a; }, wrong);
      await p.click(`[data-adq="${o}"]`); await settle(p, 80);
      if (wrong) check(await p.locator('#view [role=status] [data-why]').count() === 1, 'practise: a wrong answer has its Why? link');
      await p.click('[data-act="adnext"]'); await settle(p, 80);
    }
    check(/right/.test(await p.locator('#view [role=status]').innerText()) && await h1s(p) === 1, 'practise: the end says how it went');
  }

  /* ---------- 6. The theory test is fixed and fair ---------- */
  {
    const drawOn = await drawFixed(p);
    const per = await p.evaluate(() => { const qs = TR.drawTest(), n = [0, 0, 0, 0]; qs.forEach((q) => n[TR.bankQ(q.id).b]++); return { len: qs.length, n, pass: TR.MC_PASS, block: TR.MC_BLOCK_PASS }; });
    check(JSON.stringify(drawOn) === JSON.stringify(drawOff), 'the theory test draws the same questions as with the flag off');
    check(per.len === 20 && per.n.every((x) => x === 5) && per.pass === 17 && per.block === 3, 'the theory test: 20 questions, 5 per block, the same pass marks', per);
  }

  /* ---------- 7. The simulation's difficulty suggestion ---------- */
  {
    await p.evaluate(() => { TR.S.view = 'trial'; TR.render(); });
    await p.waitForSelector('#sim-mode-h', { timeout: 15000 }).catch(() => {});
    await settle(p, 400);
    const sug = p.locator('#ad-simsug');
    check(await sug.count() === 1 && /Suggested for you: (Gentle|Realistic|Real-life)/i.test(await sug.innerText()) && /you choose/.test(await sug.innerText()), 'the simulation suggests a difficulty and says it is your choice', await sug.count() ? await sug.innerText() : null);
    check(await h1s(p) === 1, 'simulation set-up: still one h1');
    check(await p.locator('[data-sim-mode][aria-pressed="true"]').count() === 1, 'the suggestion does not choose for you: the set-up keeps its own selection');
    /* A choice in the simulation counts as evidence, once */
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
    await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-bar [data-sim-act]');
    const simNote = await p.evaluate(() => {
      const before = TR.S.learner.simSeen.length, n0 = (TR.S.learner.cards['l8-c3'] || { n: 0 }).n;
      const tries = [];
      for (const type of ['tellOff', 'pushAway']) { tries.push(type); TR.doAct({ type }); if (TR.S.learner.simSeen.length > before) break; }
      return { before, after: TR.S.learner.simSeen.length, n0, n1: (TR.S.learner.cards['l8-c3'] || { n: 0 }).n, tries };
    });
    check(simNote.after === simNote.before + 1 && simNote.n1 === simNote.n0 + 1, 'simulation: telling the puppy off counts as a mistake for the rewards card, once', simNote);
  }
  await p.context().close();

  /* ---------- Kitten course: a kitten game mistake opens a kitten lesson card ---------- */
  {
    const k = await mk({ flags: { adaptive: true, cats: true }, save: { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', species: 'cat', speciesSet: true, pup: { name: 'Mog', look: 1 } } });
    await k.goto(URL);
    check(await k.evaluate(() => TR.catMode), 'kitten course on');
    const g = await k.evaluate(() => { const id = Object.keys(TR.CAT_GAMES).find((x) => TR.CAT_GAMES[x].steps[0].opts && TR.CAT_GAMES[x].steps[0].opts.length && !TR.CAT_GAMES[x].steps[0].kind); TR.catGameStart(id); return id; });
    const wrongK = await k.evaluate(() => { const g = TR.S.cat.g, st = TR.CAT_GAMES[g.id].steps[0]; return st.opts.findIndex((x) => !x.good); });
    await k.click(`[data-kgo="${wrongK}"]`); await settle(k);
    const want = EN('cat-games.json').items.find((x) => x.id === g).steps[0].card;
    const r = await followWhy(k);
    check(r.ok && r.want === want, 'kitten game: a wrong choice links to the exact kitten lesson card', r);
    const kq = await k.evaluate(() => { const id = TR.pool()[0].id; const m = /data-why="([^"]+)"/.exec(TR.whyLink('q:' + id)); return [id, m && m[1]]; });
    check(kq[1] === EN('cat-question-bank.json').items.find((x) => x.id === kq[0]).card, 'kitten questions link to kitten cards', kq);
    await k.context().close();
  }

  await b.close(); server.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('adaptive: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
