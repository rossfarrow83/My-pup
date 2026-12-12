/* The adult rescue dog course (www/js/app/features/rescue, content/<locale>/rescue-*.json, behind the rescue flag;
   docs/rescue-track.md).
   Checks: with the flag off nothing changes and no rescue file is fetched, and a save left in the rescue course goes
   back to the puppy course; with it on, the first run offers three courses (with cats on) or two, choosing the
   rescue course reloads into it; the rescue road, a lesson, the rescue listing, the First week plan by keyboard (a
   wrong answer links to the lesson; a full score earns its badge), the theory test's pass rules with the rescue
   bank, the certificate's course line, the adult-dog quick trial, switching back to the puppy course and back again
   with progress kept, German, reduced motion, 320px in light and dark, axe and no console errors.
   Run with: NODE_PATH=$(npm root -g) node tests/rescue.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { AxeBuilder } = require('@axe-core/playwright');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const ROOT = path.join(__dirname, '..', 'www'), DIR = path.join(__dirname, 'shots') + path.sep;
fs.mkdirSync(DIR, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
/* Any free port: other suites may be running at the same time. */
let URL = '';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const read = (n, loc = 'en') => JSON.parse(fs.readFileSync(path.join(ROOT, 'content', loc, n + '.json'), 'utf8'));
const DOG_SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 120, learn: { done: { 1: true, 2: true } } };
const RESCUE_SAVE = Object.assign({}, DOG_SAVE, { track: 'rescue', trackSet: true, pup: { name: 'Rex', look: 1 }, learn: { done: {} }, xp: 0, spare: { puppy: { pup: { name: 'Biscuit', look: 1 }, xp: 120, learn: { done: { 1: true, 2: true } } } } });
const RESCUE_FILES = /content\/[a-z]+\/(rescue-|strings-rescue)/;

(async () => {
  await new Promise((r) => server.listen(0, r)); URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const mk = async ({ flags = { rescue: true }, save = null, viewport = { width: 390, height: 844 }, colorScheme = 'light', reducedMotion = 'no-preference' } = {}) => {
    const ctx = await b.newContext({ viewport, colorScheme, reducedMotion, timezoneId: 'Europe/London', serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    await ctx.addInitScript(() => window.addEventListener('DOMContentLoaded', () => { try { for (const k in PACE) PACE[k].m = 0.15; } catch (e) { /* not the app */ } }));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});` }));
    const p = await ctx.newPage();
    await p.clock.install({ time: new Date('2026-12-14T09:00:00') });
    require('./lib/ready')(p);
    p.asked = []; p.on('request', (r) => p.asked.push(r.url()));
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    await p.goto(URL);
    return p;
  };
  // The page ties "P-plate" with a word joiner and "30 %" with a no-break space; compare as the wording files spell it.
  const text = async (p) => (await p.locator('#view').innerText()).replace(/\u2060/g, '').replace(/\u00a0%/g, ' %');
  const view = (p) => p.evaluate(() => TR.S.view);
  const go = async (p, v) => { await p.evaluate((v) => TR.go(v), v); await p.waitForTimeout(80); };
  /* After a course switch the page reloads: wait for the app on the new page. */
  const reloaded = async (p, mode) => { await p.waitForFunction((m) => window.TR && TR.S && TR.ready ? !!TR.rescueMode === m : false, mode, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(400); };
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#view *')].some((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > window.innerWidth + 1 && !e.closest('.ghost-item'); }));
  const shot = (p, n) => p.screenshot({ path: DIR + 'rescue-' + n + '.png' });
  const axe = async (p, where) => {
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(v.id + ' ' + n.target.join(' ') + ' ' + n.html.slice(0, 120));
    check(!bad.length, 'axe: ' + where, bad.slice(0, 6));
  };

  /* ---------- 1. Flag off (the shipped config): nothing changes ---------- */
  {
    const p = await mk({ flags: {}, save: DOG_SAVE });
    check(await p.evaluate(() => !TR.rescueOn && !TR.rescueMode && !TR.VIEWS.track && !TR.VIEWS.rweek), 'flag off: no course choice, no rescue views');
    check(!p.asked.some((u) => RESCUE_FILES.test(u) || /features\/rescue\//.test(u)), 'flag off: no rescue module or content is fetched', p.asked.filter((u) => /rescue/.test(u)));
    for (const v of ['road', 'learn', 'trial', 'me', 'pass']) await go(p, v);
    const t = await p.evaluate(() => { const out = []; for (const v of ['road', 'learn', 'trial', 'me', 'pass']) { TR.S.view = v; TR.render(); out.push(document.getElementById('view').innerText); } return out.join('\n'); });
    check(!/rescue dog|Which course|First week plan|Decompression/i.test(t) && /puppy/.test(t) && await p.locator('#track-card').count() === 0, 'flag off: the puppy course as before, no rescue wording', (t.match(/.{0,30}(rescue dog|Which course|First week plan|Decompression).{0,30}/i) || [])[0]);
    const fresh = await mk({ flags: {} });
    check(await view(fresh) === 'intro', 'flag off: a new visitor goes straight to the first run');
    await fresh.context().close(); await p.context().close();
  }
  {
    /* A save left in the rescue course when the flag goes off: the puppy course comes back, the rescue progress is kept. */
    const p = await mk({ flags: {}, save: RESCUE_SAVE });
    await p.waitForTimeout(300);
    const st = await p.evaluate(() => ({ track: TR.S.track, mode: !!TR.rescueMode, name: TR.S.pup.name, spare: !!(TR.S.spare && TR.S.spare.rescue), learn: Object.keys(TR.S.learn.done).length }));
    check(st.track === 'puppy' && !st.mode && st.name === 'Biscuit' && st.spare && st.learn === 2, 'flag off: a rescue save goes back to the puppy course, rescue progress kept', st);
    check(!p.asked.some((u) => /content\/[a-z]+\/rescue-/.test(u)), 'flag off: no rescue content is fetched for a rescue save');
    await p.context().close();
  }

  /* ---------- 2. Flag on, existing puppy save: no question, Me has the course card ---------- */
  {
    const p = await mk({ save: DOG_SAVE });
    check(await p.evaluate(() => !TR.rescueMode && TR.S.view === 'road'), 'flag on: an existing save stays on the puppy course without asking');
    check(!p.asked.some((u) => /content\/[a-z]+\/rescue-/.test(u)), 'flag on, puppy course: rescue content is not fetched');
    await go(p, 'me');
    check(await p.locator('#track-card').count() === 1 && await p.locator('#track-card [data-course]').count() === 2, 'Me shows the course card (puppy and rescue)');
    await p.context().close();
  }

  /* ---------- 3. Flag on with cats, new visitor: three courses ---------- */
  {
    const p = await mk({ flags: { rescue: true, cats: true } });
    check(await view(p) === 'track' && /Which course\?/.test(await text(p)), 'first run asks "Which course?"');
    check(await p.locator('.track-pick button[data-course]').count() === 3 && await p.locator('.track-pick button svg').count() === 3, 'three drawn choices with cats on: puppy, rescue dog, kitten');
    await axe(p, 'course choice');
    await p.context().close();
  }

  /* ---------- 4. Choosing the rescue course ---------- */
  const p = await mk();
  check(await view(p) === 'track' && await p.locator('.track-pick button[data-course]').count() === 2, 'without cats: two choices');
  await p.focus('button[data-course="rescue"]'); await p.keyboard.press('Enter');
  await reloaded(p, true);
  check(await p.evaluate(() => TR.rescueMode && TR.S.track === 'rescue' && TR.S.view === 'intro'), 'choosing the rescue course reloads into it, at the first run', await p.evaluate(() => [TR.rescueMode, TR.S.track, TR.S.view]));
  check(/dog/i.test(await text(p)) && !/puppy/i.test(await text(p)), 'the first run talks about a dog, not a puppy', (await text(p)).slice(0, 200));
  check(await p.evaluate(() => document.documentElement.classList.contains('rescue-course')), 'the page is marked as the rescue course');
  await p.evaluate(() => { TR.S.onboard.done = true; TR.S.onboard.step = 'done'; TR.S.pup.name = 'Rex'; TR.S.nation = 'eng'; TR.S.breed = 'lab'; TR.save(); });
  await go(p, 'road');
  const road = read('rescue-road').items;
  const rt = await text(p);
  check(road.every((s) => rt.includes(s.title)), 'the road has the ten rescue stops', road.filter((s) => !rt.includes(s.title)).map((s) => s.title));
  check(!/puppy/i.test(rt), 'the road does not say puppy', (rt.match(/.{0,40}puppy.{0,40}/i) || [])[0]);
  await shot(p, 'road');
  await axe(p, 'rescue road');

  /* ---------- 5. A lesson ---------- */
  await go(p, 'learn');
  const lessons = read('rescue-lessons').items;
  const lt = await text(p);
  check(lessons.length === 12 && lessons.every((l) => lt.includes(l.title)), 'Learn lists the twelve rescue lessons', lessons.filter((l) => !lt.includes(l.title)).map((l) => l.title));
  await p.click('button[data-lesson="6"]');
  const info = await p.evaluate(() => ({ d: TR.deck(6).map((c) => c.k), T: TR.TRY[6], a: TR.checkQ(6).a }));
  let sawRule = false;
  for (const k of info.d) {
    const c = await p.locator('#dcard').innerText();
    if (/rule of thumb/i.test(c)) sawRule = true;
    if (k === 'try') {
      const T = info.T;
      if (T.kind === 'sort') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-sort="${i}:${T.items[i][1]}"]`);
      if (T.kind === 'feel') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-feel="${i}:${T.items[i][2]}"]`);
      if (T.kind === 'spot') for (let i = 0; i < T.items.length; i++) if (T.items[i][1]) await p.click(`button[data-spot="${i}"]`);
      if (T.kind === 'order') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-ord="${i}"]`);
      else await p.click('button[data-act="trycheck"]');
      check(/All right/.test(await p.locator('#dcard').innerText()), 'lesson 6: the thing to try, all right');
    }
    if (k === 'check') await p.click(`button[data-lq="${info.a}"]`);
    await p.click('button[data-act="lnext"]');
  }
  check(sawRule, 'lesson 6 labels 3 days, 3 weeks, 3 months as a rule of thumb');
  check(await p.evaluate(() => !!TR.S.learn.done[6]), 'lesson 6 done');
  check(!(await overflow(p)), 'no overflow in the lesson');
  await p.click('button[data-act="lclose"]');

  /* ---------- 6. The rescue listing (the dodgy advert, re-skinned) ---------- */
  await p.click('button[data-lesson="ad"]');
  check(/rescue/i.test(await text(p)), 'the listing exercise is a rescue listing');
  const ad = read('rescue-game-advert').items;
  for (let i = 0; i < ad.length; i++) if (ad[i].flag) await p.click(`button[data-adline="${i}"]`);
  await p.click('button[data-act="adcheck"]').catch(() => {});
  check(await p.evaluate(() => !!(TR.S.ad.best)), 'the listing: every warning sign found', await p.evaluate(() => TR.S.ad));
  await p.click('button[data-act="lclose"]').catch(() => {});

  /* ---------- 7. First week plan, keyboard only ---------- */
  await go(p, 'learn');
  check(await p.locator('#rweek-card').count() === 1, 'Learn has the First week plan card');
  await p.focus('#rweek-card button'); await p.keyboard.press('Enter'); await p.waitForTimeout(80);
  check(await view(p) === 'rweek' && /First week plan/.test(await text(p)), 'the First week plan opens by keyboard');
  const steps = read('rescue-week').items;
  const play = async (wrongFirst) => {
    for (let i = 0; i < steps.length; i++) {
      const st = await p.evaluate(() => { const r = TR.S.rweek, s = TR.RESCUE_WEEK[r.i]; return { kind: s.kind, n: s.kind === 'order' ? s.items.length : s.opts.length, good: s.kind === 'order' ? -1 : s.opts.findIndex((x) => x.good) }; });
      const wrong = wrongFirst && i === 0;
      if (st.kind === 'order') {
        /* The buttons are shown in a shuffled order but carry their right place; press them in order (or reversed). */
        for (let k = 0; k < st.n; k++) { await p.focus(`[data-rword="${wrong ? st.n - 1 - k : k}"]`); await p.keyboard.press('Enter'); await p.waitForTimeout(30); }
      } else { await p.focus(`[data-rwpick="${wrong ? (st.good + 1) % st.n : st.good}"]`); await p.keyboard.press('Enter'); await p.waitForTimeout(30); }
      if (i === 0) {
        const fb = await p.locator('#rw-fb').innerText();
        check(await p.evaluate(() => document.activeElement && document.activeElement.id === 'rw-fb'), 'focus moves to the feedback after an answer');
        check(fb.length > 40, 'the feedback explains why', fb.slice(0, 80));
        check(wrong ? await p.locator('#view [data-lesson]').count() === 1 : await p.locator('#view [data-lesson]').count() === 0, wrong ? 'a wrong answer links to its lesson' : 'a right answer has no lesson link');
      }
      await p.focus('[data-act="rweeknext"]'); await p.keyboard.press('Enter'); await p.waitForTimeout(40);
    }
  };
  await play(true);
  const r1 = await p.evaluate(() => ({ right: TR.S.rweek.right, done: TR.S.rweek.done, full: TR.S.rweek.full, focus: document.activeElement && document.activeElement.id }));
  check(r1.done && r1.right === steps.length - 1 && !r1.full && r1.focus === 'rw-end', 'one wrong: scored on understanding, not a full score, focus on the result', r1);
  check(!(await p.evaluate(() => !!TR.S.badges.firstweek)), 'no First week badge for a wrong answer');
  await shot(p, 'week-end');
  await axe(p, 'First week plan result');
  await p.focus('[data-act="rweekgo"]'); await p.keyboard.press('Enter'); await p.waitForTimeout(60);
  await axe(p, 'First week plan step');
  await play(false);
  const r2 = await p.evaluate(() => ({ right: TR.S.rweek.right, full: TR.S.rweek.full, badge: !!TR.S.badges.firstweek }));
  check(r2.right === steps.length && r2.full && r2.badge, 'all right: full score and the First week badge', r2);
  await go(p, 'road');
  await p.click('button[data-stop="4"]'); await p.waitForTimeout(80);
  check(await p.locator('[data-act="rweekgo"]').count() >= 1 && /First week plan/.test(await p.locator('body').innerText()), 'stop 4 (Decompression) has the First week plan as an item');
  await p.keyboard.press('Escape'); await go(p, 'road');

  /* ---------- 8. The theory test: the rescue bank, the usual pass rules ---------- */
  await go(p, 'test');
  check(/bank of 32/.test(await text(p)), 'the test says it draws from the 32-question rescue bank', (await text(p)).slice(0, 300));
  const bank = read('rescue-question-bank');
  const tr = await p.evaluate(() => {
    const out = {}, mc = TR.S.test.mc;
    out.bank = TR.BANK.length; out.blocks = TR.BLOCKS.length;
    const set = (wrongIn) => { mc.qs = TR.drawTest(); mc.ans = mc.qs.map((it, i) => { const q = TR.bankQ(it.id); const w = wrongIn(q, i); return w ? (q.a + 1) % q.opts.length : q.a; }); TR.gradeMc(); return { score: mc.score, blocks: mc.blocks.slice(), passed: mc.passed }; };
    out.all = set(() => false);
    out.three = set((q, i) => i % 5 === 0 && i < 15);                                 /* 17 of 20, one wrong in each of three blocks */
    const byBlock = {}; out.twoInBlock = set((q) => { byBlock[q.b] = (byBlock[q.b] || 0) + 1; return q.b === 0 && byBlock[q.b] <= 3; });  /* 17 of 20, only 2 in block 1 */
    out.four = set((q, i) => i % 5 === 0);                                             /* 16 of 20 */
    out.ids = mc.qs.map((q) => q.id);
    return out;
  });
  check(tr.bank === bank.items.length && tr.bank === 32 && tr.blocks === 4, 'the test uses the rescue bank: 32 questions in 4 blocks', [tr.bank, tr.blocks]);
  check(tr.ids.length === 20 && tr.ids.every((id) => bank.items.some((q) => q.id === id)), 'a test draws 20 rescue questions');
  check(tr.all.passed && tr.all.score === 20, 'all right: pass');
  check(tr.three.score === 17 && tr.three.blocks.every((n) => n >= 3) && tr.three.passed, '17 of 20 with at least 3 in each block: pass', tr.three);
  check(tr.twoInBlock.score === 17 && tr.twoInBlock.blocks[0] === 2 && !tr.twoInBlock.passed, '17 of 20 but 2 in one block: fail', tr.twoInBlock);
  check(tr.four.score === 16 && !tr.four.passed, '16 of 20: fail', tr.four);
  /* One question answered by keyboard through the screen. */
  await p.evaluate(() => { TR.S.test.mc.status = 'idle'; TR.render(); });
  await p.click('button[data-act="mcstart"]'); await p.waitForTimeout(60);
  const qtext = await text(p);
  check(bank.items.some((q) => qtext.includes(q.q)), 'the test screen shows a rescue question');
  await p.focus('button[data-tq]'); await p.keyboard.press('Enter'); await p.waitForTimeout(40);
  check(await p.evaluate(() => TR.S.test.mc.i === 1), 'a question can be answered by keyboard');
  await axe(p, 'rescue test question');

  /* ---------- 9. The certificate names the course ---------- */
  await p.evaluate(() => { const T = TR.S.test; T.mc.qs = TR.drawTest(); T.mc.ans = T.mc.qs.map((it) => TR.bankQ(it.id).a); TR.gradeMc(); T.hz.passed = true; T.rd.passed = true; TR.save(); });
  await go(p, 'pass');
  const cert = await text(p);
  check(/Course\s*Adopting an adult rescue dog/.test(cert) && await p.locator('#rescue-course').count() === 1, 'the certificate names the course', cert.slice(0, 400));
  check(!/Before the puppy comes home|Puppy trial/.test(cert), 'the certificate does not say puppy');
  await shot(p, 'cert');
  await axe(p, 'rescue certificate');

  /* ---------- 10. The adult-dog quick trial ---------- */
  await go(p, 'trial');
  check(await p.locator('[data-mode="live"]').count() === 0 && await p.locator('#rescue-live-later').count() === 1, 'the trial: quick only, with a note that the live trial is to come');
  check(await p.evaluate(() => TR.SIM_WANTED === false && TR.RATES.nightToilet === 3 && TR.RATES.dayToilet === 9), 'the trial: adult toilet rates, no realistic sim');
  await p.evaluate(() => { TR.startTrial(); TR.render(); });
  const seen = await p.evaluate(() => { const seen = []; for (let k = 0; k < 600; k++) { const t = TR.S.trial; if (t.pending) { seen.push(t.pending); TR.chooseEvent(0); t.pending = null; t.result = null; continue; } if (t.status !== 'running') break; TR.tick(); } return seen; });
  check(['visitors', 'hide', 'lunge'].every((e) => seen.includes(e)) && seen.indexOf('visitors') < seen.indexOf('hide') && seen.indexOf('hide') < seen.indexOf('lunge'), 'the trial has the adult-dog events: visitors, hiding, a lunge on the lead', seen);
  await p.evaluate(() => TR.render());
  check(!(await overflow(p)), 'no overflow on the trial screen');

  /* ---------- 11. Switch back to the puppy course, and back again ---------- */
  await go(p, 'me');
  check(/preparing for an adult rescue dog/.test(await p.locator('#track-card').innerText()), 'Me says which course you are on');
  await axe(p, 'Me with the course card');
  await p.click('#track-card button[data-course="puppy"]');
  await reloaded(p, false);
  const pup = await p.evaluate(() => ({ mode: !!TR.rescueMode, track: TR.S.track, name: TR.S.pup.name, learn: Object.keys(TR.S.learn.done).length, spare: !!(TR.S.spare && TR.S.spare.rescue && TR.S.spare.rescue.rweek && TR.S.spare.rescue.rweek.full) }));
  check(!pup.mode && pup.track === 'puppy' && pup.spare, 'switching to the puppy course reloads into it, with the rescue progress kept', pup);
  await go(p, 'road');
  check(/puppy/i.test(await text(p)) && !(await text(p)).includes(road[0].title), 'the puppy road is back');
  check(await p.locator('[data-act="rweekgo"]').count() === 0, 'no First week plan in the puppy course');
  await go(p, 'me');
  await p.click('#track-card button[data-course="rescue"]');
  await reloaded(p, true);
  const back = await p.evaluate(() => ({ mode: !!TR.rescueMode, name: TR.S.pup.name, l6: !!TR.S.learn.done[6], full: !!(TR.S.rweek && TR.S.rweek.full) }));
  check(back.mode && back.name === 'Rex' && back.l6 && back.full, 'switching back to the rescue course brings its progress back', back);
  await p.context().close();

  /* ---------- 12. German ---------- */
  {
    const save = Object.assign({}, RESCUE_SAVE, { locale: 'de', rweek: undefined });
    const d = await mk({ flags: { rescue: true, locales: ['en', 'de', 'cy'] }, save });
    await d.waitForTimeout(300);
    check(await d.evaluate(() => TR.rescueMode && document.documentElement.lang.startsWith('de')), 'de: the rescue course in German');
    check(d.asked.some((u) => /content\/de\/rescue-lessons/.test(u)) && d.asked.some((u) => /content\/de\/strings-rescue/.test(u)), 'de: German rescue content and wording are fetched');
    const deRoad = read('rescue-road', 'de').items;
    await go(d, 'road');
    const drt = await text(d);
    check(deRoad.every((s) => drt.includes(s.title)), 'de: the road has the German stops', deRoad.filter((s) => !drt.includes(s.title)).map((s) => s.title));
    check(!/Welpe/.test(drt), 'de: the road does not say „Welpe“', (drt.match(/.{0,40}Welpe.{0,40}/) || [])[0]);
    await go(d, 'learn');
    check(/Plan für die erste Woche/.test(await text(d)), 'de: the First week plan card');
    await d.evaluate(() => { const T = TR.S.test; T.mc.qs = TR.drawTest(); T.mc.ans = T.mc.qs.map((it) => TR.bankQ(it.id).a); TR.gradeMc(); T.hz.passed = true; T.rd.passed = true; TR.save(); });
    await go(d, 'pass');
    check(/Einen erwachsenen Hund aus dem Tierschutz adoptieren/.test(await text(d)), 'de: the certificate names the course');
    await go(d, 'me');
    check(/Tierschutz/.test(await d.locator('#track-card').innerText()), 'de: the course card');
    await axe(d, 'de: Me');
    await d.context().close();
  }

  /* ---------- 13. Reduced motion ---------- */
  {
    const save = Object.assign({}, RESCUE_SAVE, { view: 'rweek' });
    const m = await mk({ save, reducedMotion: 'reduce' });
    await m.evaluate(() => { TR.rescueWeekStart(); TR.render(); });
    await m.waitForTimeout(150);
    const moving = await m.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#view') && (!a.effect.getTiming || a.effect.getTiming().duration > 0.02 * 1000 || a.effect.getTiming().iterations === Infinity)).map((a) => (a.effect.target.id || a.effect.target.className || a.effect.target.tagName) + ''));
    check(!moving.length, 'reduced motion: nothing moves on the First week plan', moving.slice(0, 5));
    await m.focus('[data-rwpick], [data-rword]'); await m.keyboard.press('Enter'); await m.waitForTimeout(60);
    check(await m.evaluate(() => TR.S.rweek.seq.length > 0 || TR.S.rweek.pick != null), 'reduced motion: the game still plays');
    await m.context().close();
  }

  /* ---------- 14. 320px, light and dark ---------- */
  for (const scheme of ['light', 'dark']) {
    const n = await mk({ save: Object.assign({}, RESCUE_SAVE, { trackSet: false }), viewport: { width: 320, height: 640 }, colorScheme: scheme, flags: { rescue: true, cats: true } });
    await n.waitForTimeout(200);
    await go(n, 'track');
    check(!(await overflow(n)), `320px ${scheme}: the course choice fits`);
    if (scheme === 'dark') await axe(n, '320px dark: course choice');
    for (const v of ['road', 'learn', 'me', 'pass', 'trial']) { await go(n, v); check(!(await overflow(n)), `320px ${scheme}: ${v} fits`); }
    await n.evaluate(() => { TR.rescueWeekStart(); TR.render(); });
    check(!(await overflow(n)), `320px ${scheme}: the First week plan fits`);
    await n.focus('[data-rwpick], [data-rword]'); await n.keyboard.press('Enter'); await n.waitForTimeout(60);
    if (await n.locator('[data-rword]').count()) for (let k = 0; k < 6; k++) { if (!(await n.locator(`[data-rword="${k}"]`).count())) break; await n.focus(`[data-rword="${k}"]`).catch(() => {}); await n.keyboard.press('Enter'); }
    check(!(await overflow(n)), `320px ${scheme}: the feedback fits`);
    await shot(n, 'week-320-' + scheme);
    if (scheme === 'dark') await axe(n, '320px dark: First week plan');
    await n.context().close();
  }

  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('rescue: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
