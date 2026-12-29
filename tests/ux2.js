/* The "bigger ideas" from the first-time user sweep (docs/ux-ideas.md, ideas 1 to 9 and 11), as built. Pins each one,
   in English, German and Welsh where the wording changed, at 320, 390 and 1280 px, light and dark:
   1. after an answer in the breed matcher, the theory test and practice, focus is on the next question's heading
      (described by "Question 2 of 7"), so a screen reader reads the new question; after the last, on the shortlist;
   2. Me ships in sections (meGroups on), far shorter for a new user; no volume sliders while sound is off, a line
      saying how to get them, and the four sliders once sound is on;
   3. "Lesson complete": the Road's Next step is the first button (after lesson 3 that is the dodgy advert exercise),
      the next lesson second; one button when they are the same place;
   4. the Puppy tab (and the Kitten tab) says "Tricks unlock as you learn" with no skill-medal words; "What unlocks each
      trick" goes to the Skill board, which lists each locked trick with what unlocks it; nothing once all are unlocked;
   5. the theory test has "Leave the test", which asks first and says what is kept; leaving marks nothing (no score, no
      points, nothing for review) and puts an earlier result back as it was; "Keep going" returns to the same question;
   6. the first toast uses the Road's Next step words, one line in German at 390 px (two at most with other fonts, and
      a wrapped toast uses its full width, not half the screen), clear of the next step (its card and stop);
   7. the Learn tab shows "N of 12 lessons done" (the kitten course counts its own lessons);
   8. the first-run room: lower, with a window on the wall and a bigger puppy on a laptop, the puppy clear of the Bowl
      label and the door (tests/firstrun.js checks 320 and 390 px in more languages and courses);
   9. "Pick a look": every puppy in a row at the same height, whatever its label wraps to;
   11. "Untimed" (en), "Ohne Uhr" (de), "Heb gloc" (cy): the speed and session buttons each stay on one line, none
      clipped or outside its card (one row here; two allowed, as fonts differ on other machines).
   And axe (WCAG 2.2 AA) finds nothing on the screens changed, at 320 px, light and dark.
   Nothing here changes scores, game rules, prices or lesson facts.
   Run with: NODE_PATH=$(npm root -g) node tests/ux2.js */
const { chromium } = require('playwright');
const toRoom = require('./lib/firstrun');   /* the first run up to its room, as shipped (onboarding2) or switched off */
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www'), DIR = path.join(__dirname, 'shots') + path.sep;
fs.mkdirSync(DIR, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const LOCALES = { locales: ['en', 'de', 'cy'] };
const LOC = { en: 'en-GB', de: 'de-DE', cy: 'cy-GB' };
const STR = {};
for (const l of ['en', 'de', 'cy']) { STR[l] = {}; for (const f of ['strings', 'strings-sound', 'strings-a11y', 'strings-sim', 'strings-cats']) Object.assign(STR[l], JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, f + '.json'), 'utf8'))); }
const fill = (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => (k in o ? o[k] : m));
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done', wee: true }, nation: 'eng', pup: { name: 'Biscuit', look: 1 }, xp: 10 };
const CHOSEN = Object.assign({}, SAVE, { breed: 'lab', match: { step: 0, a: {}, done: true } });

(async () => {
  await new Promise((r) => server.listen(0, r)); const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };
  const mk = async ({ flags = {}, save = null, viewport = { width: 390, height: 844 }, colorScheme = 'light', lang = 'en', reducedMotion = 'no-preference' } = {}) => {
    const ctx = await b.newContext({ viewport, colorScheme, locale: LOC[lang], reducedMotion, timezoneId: 'Europe/London', serviceWorkers: 'block' });
    const s = save ? Object.assign({}, save, lang === 'en' ? {} : { locale: lang }) : null;
    if (s) await ctx.addInitScript((x) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(x)); } }, s);
    const fl = Object.assign({}, lang === 'en' ? {} : LOCALES, flags);
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(fl)});` }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ status: 204, body: '' }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    await p.goto(URL);
    return p;
  };
  const shot = (p, n) => p.screenshot({ path: DIR + 'ux2-' + n + '.png' });
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(`${v.id} ${n.target.join(' ')} ${n.html.slice(0, 120)}`);
    check(!bad.length, `axe (WCAG 2.2 AA) finds nothing: ${label}`, bad);
  };
  const focused = (p) => p.evaluate(() => { const a = document.activeElement; return a ? { id: a.id, tag: a.tagName, text: (a.textContent || '').trim(), desc: a.getAttribute('aria-describedby') } : {}; });
  const noSideways = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  /* how many lines a button's words take */
  const linesOf = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].map((el) => { const r = document.createRange(); r.selectNodeContents(el); return new Set([...r.getClientRects()].filter((x) => x.width > 1).map((x) => Math.round(x.top))).size; }), sel);
  /* the first run up to its room, as shipped (onboarding2: Meet, About you) or switched off (tests/lib/firstrun.js) */
  const firstRun = (p, look = 2) => toRoom(p, { look });

  /* ---------- 1. The next question is read out ---------- */
  for (const [scheme, viewport] of [['light', { width: 390, height: 844 }], ['dark', { width: 320, height: 700 }], ['light', { width: 1280, height: 800 }]]) {
    const tag = `${viewport.width} px ${scheme}`;
    const p = await mk({ save: SAVE, viewport, colorScheme: scheme });
    await p.evaluate(() => TR.go('match'));
    const q1 = await p.locator('#q-now').innerText();
    await p.focus('[data-ans="0"]'); await p.keyboard.press('Enter');
    let f = await focused(p);
    check(f.id === 'q-now' && f.text && f.text !== q1 && f.desc === 'q-count' && (await p.locator('#q-count').innerText()) === 'Question 2 of 7', `${tag}: breed matcher: after an answer, focus is on the next question's heading, described by "Question 2 of 7"`, f);
    if (viewport.width === 390) {
      for (let i = 1; i < 6; i++) { await p.focus('[data-ans="1"]'); await p.keyboard.press('Enter'); }
      f = await focused(p);
      check(f.id === 'q-now' && (await p.locator('#q-count').innerText()) === 'Question 7 of 7', 'breed matcher: and so on to the last question', f);
      await p.focus('[data-ans="0"]'); await p.keyboard.press('Enter');
      f = await focused(p);
      check(f.tag === 'H1' && /shortlist/i.test(f.text), 'breed matcher: after the last answer, focus is on the shortlist\'s heading', f);
    }
    await p.evaluate(() => TR.go('test')); await p.click('[data-act="mcstart"]');
    const t1 = await p.locator('#q-now').innerText();
    await p.focus('[data-tq]'); await p.keyboard.press('Enter');
    f = await focused(p);
    check(f.id === 'q-now' && f.text !== t1 && f.desc === 'q-count' && / question 2 of 20$/.test(await p.locator('#q-count').innerText()), `${tag}: theory test: after an answer, focus is on the next question, described by its count`, f);
    check(await p.evaluate(() => TR.S.test.mc.i === 1 && TR.S.test.mc.ans.length === 1), `${tag}: theory test: the answer is kept as before`);
    await p.evaluate(() => { TR.S.test.mc.status = 'idle'; TR.go('learn'); });
    await p.click('[data-act="pracgo"]'); await p.click('[data-pq="0"]');
    const p1 = await p.locator('#q-now').innerText();
    await p.focus('[data-act="pracnext"]'); await p.keyboard.press('Enter');
    f = await focused(p);
    check(f.id === 'q-now' && f.text !== p1, `${tag}: practice: "Next question" puts focus on the new question`, f);
    await p.context().close();
  }

  /* ---------- 2. Me in sections, as shipped; no volume sliders while sound is off ---------- */
  for (const [lang, viewport, scheme] of [['en', { width: 390, height: 844 }, 'light'], ['en', { width: 320, height: 700 }, 'dark'], ['de', { width: 390, height: 844 }, 'light'], ['cy', { width: 1280, height: 800 }, 'dark']]) {
    const tag = `${lang} ${viewport.width} px ${scheme}`;
    const p = await mk({ save: Object.assign({}, SAVE, { view: 'me' }), viewport, colorScheme: scheme, lang });
    await p.waitForSelector('#me-start'); await p.waitForTimeout(300);
    const h = await p.evaluate(() => ({ secs: !!document.querySelector('#view .me-secs'), toc: !!document.getElementById('me-toc'), h: document.getElementById('view').scrollHeight }));
    check(h.secs && h.toc, `${tag}: Me is in sections, with the contents list, as shipped`);
    if (viewport.width === 390) { console.log(`Me for a new user, ${lang} 390 px, as it opens: ${h.h} px (the sweep found about 7,200 px in English before)`); check(h.h < 4000, `${tag}: Me for a new user is under 4,000 px as it opens (was about 7,200 px)`, h.h); }
    await ME.openMeFor(p, '#snd-set-me', { inner: true });
    await ME.openAllMe(p);
    check(await p.locator('#view input[type="range"].snd-vol').count() === 0 && (await p.locator('#snd-set-me .snd-vols-off').innerText()) === STR[lang]['sound.set.volumes_off'], `${tag}: sound off: no volume sliders on Me (everything open), a line saying to turn sound on instead`);
    if (scheme === 'light') await shot(p, `me-sound-off-${lang}`);
    if (viewport.width === 320) await axe(p, `Me, everything open, sound off, ${tag}`);
    await p.click('#snd-set-me [data-act="sound"]');
    check(await p.locator('#snd-set-me input[type="range"].snd-vol').count() === 4 && await p.locator('#snd-set-me .snd-vols-off').count() === 0, `${tag}: sound on: the four volume sliders appear`);
    check(await noSideways(p), `${tag}: Me does not scroll sideways`);
    await p.context().close();
  }

  /* ---------- 3. "Lesson complete": the Road's next step first ---------- */
  for (const [lang, viewport, scheme] of [['en', { width: 390, height: 844 }, 'light'], ['en', { width: 320, height: 700 }, 'dark'], ['de', { width: 390, height: 844 }, 'dark'], ['cy', { width: 1280, height: 800 }, 'light']]) {
    const tag = `${lang} ${viewport.width} px ${scheme}`;
    const p = await mk({ save: Object.assign({}, CHOSEN, { learn: { done: { 1: true, 2: true }, open: null, card: 0, qi: 0, picked: null, seen: {}, tr: null, tryOk: {} } }), viewport, colorScheme: scheme, lang });
    await p.evaluate(() => { TR.go('learn'); TR.S.learn.done[3] = true; TR.S.learn.open = 3; TR.S.learn.card = 99; TR.render(); });
    const r = await p.evaluate(() => {
      const bs = [...document.querySelectorAll('#view button')];
      return { h1: document.querySelector('#view h1').textContent, first: bs[0] && bs[0].textContent, firstNext: !!(bs[0] && bs[0].dataset.next), firstGhost: bs[0] && bs[0].classList.contains('ghost'), second: bs[1] && bs[1].id, secondText: bs[1] && bs[1].textContent, secondGhost: bs[1] && bs[1].classList.contains('ghost'), ok: document.querySelector('#view .ok').textContent, label: TR.nextStep().label, m4: TR.MODULES[3], total: TR.MODULES.length };
    });
    const roadNext = await p.evaluate(() => { const h = document.createElement('div'); h.innerHTML = TR.nextBtn(); return h.textContent; });
    check(r.h1 === STR[lang]['learn.cards.lesson_complete'] && r.firstNext && !r.firstGhost && r.first === fill(STR[lang]['road.next_step_2'], { label: r.label }) && r.first === roadNext, `${tag}: "Lesson complete": the first button is the Road's own Next step ("${r.first}")`, r);
    if (lang === 'en') check(r.label === 'Spot the dodgy advert', 'after lesson 3 the Road\'s next step is the dodgy advert exercise, and that is what the first button offers', r.label);
    check(r.second === 'lesson-more' && r.secondGhost && r.secondText === fill(STR[lang]['learn.cards.next_lesson'], { v1: r.m4 }), `${tag}: the next lesson is the second button`, r);
    check(r.ok.trim() === fill(STR[lang]['learn.cards.is_done_of_lessons'], { v1: (await p.evaluate(() => TR.MODULES[2])), v2: 3, total: r.total }), `${tag}: "3 of 12 lessons finished"`, r.ok);
    if (viewport.width === 320) { check(await noSideways(p), `${tag}: no sideways scrolling`); await axe(p, `Lesson complete, ${tag}`); }
    if (lang === 'en' && scheme === 'light') {
      await shot(p, 'lesson-done');
      await p.click('#view [data-next]');
      check(await p.evaluate(() => TR.S.view === 'learn' && TR.S.learn.open === 'ad'), 'the first button opens the dodgy advert exercise');
    }
    await p.context().close();
  }
  {
    /* when the Road's next step is the next lesson, one button, not two */
    const p = await mk({ save: Object.assign({}, CHOSEN, { learn: { done: {}, open: null, card: 0, qi: 0, picked: null, seen: {}, tr: null, tryOk: {} } }) });
    await p.evaluate(() => { TR.go('learn'); TR.S.learn.done[1] = true; TR.S.learn.open = 1; TR.S.learn.card = 99; TR.render(); });
    const r = await p.evaluate(() => ({ next: [...document.querySelectorAll('#view [data-next]')].map((x) => x.getAttribute('data-lesson')), more: document.querySelectorAll('#lesson-more').length, two: document.querySelectorAll('#view [data-lesson="2"]').length }));
    check(r.next.length === 1 && r.next[0] === '2' && r.more === 0 && r.two === 1, 'when the Road\'s next step is the next lesson, it is offered once', r);
    await p.context().close();
  }

  /* ---------- 4. Locked tricks without skill-medal words ---------- */
  const MEDAL = { en: /\b(bronze|silver|gold)\b/i, de: /\b(bronze|silber|gold)\b/i, cy: /\b(efydd|arian|aur)\b/i };
  for (const [lang, viewport, scheme] of [['en', { width: 390, height: 844 }, 'light'], ['en', { width: 320, height: 700 }, 'dark'], ['de', { width: 390, height: 844 }, 'light'], ['cy', { width: 1280, height: 800 }, 'dark']]) {
    const tag = `${lang} ${viewport.width} px ${scheme}`;
    const p = await mk({ save: SAVE, viewport, colorScheme: scheme, lang });
    await p.evaluate(() => TR.go('trial')); await p.waitForSelector('#trick-status');
    const card = await p.evaluate(() => { const c = document.getElementById('trick-status').closest('.card'); return { status: document.getElementById('trick-status').textContent, text: c.innerText, how: (document.getElementById('tricks-how') || {}).textContent }; });
    check(card.status === STR[lang]['puppy.room.tricks_unlock_as_you_learn'] && !MEDAL[lang].test(card.text), `${tag}: the Puppy tab says "${card.status}", with no skill-medal words`, card);
    check(card.how === STR[lang]['puppy.room.what_unlocks_tricks'], `${tag}: "What unlocks each trick" is there while a trick is locked`, card.how);
    if (lang === 'en' && scheme === 'light') await shot(p, 'puppy-tricks');
    if (viewport.width === 320) { check(await noSideways(p), `${tag}: the Puppy tab does not scroll sideways`); await axe(p, `Puppy tab, ${tag}`); }
    await p.click('#tricks-how'); await p.waitForTimeout(200);
    const sk = await p.evaluate(() => { const n = document.getElementById('skills-tricks'); return { view: TR.S.view, text: n && n.textContent, shown: !!(n && n.getClientRects().length), focus: document.activeElement && (document.activeElement.closest('#skills') ? 'skills' : document.activeElement.tagName) }; });
    check(sk.view === 'me' && sk.shown && sk.text.startsWith(fill(STR[lang]['skills.tricks_to_unlock'], { list: '' }).replace(/\.$/, '')) && MEDAL[lang].test(sk.text), `${tag}: it goes to the Skill board on Me, which lists each locked trick and what unlocks it`, sk);
    if (lang === 'en') check(/^Tricks still to unlock: Sit: bronze in Play and training · /.test(sk.text), 'the Skill board: "Tricks still to unlock: Sit: bronze in Play and training · ..."', sk.text);
    if (viewport.width === 320) await axe(p, `Skill board with the tricks, ${tag}`);
    await p.context().close();
  }
  {
    /* every trick unlocked: no link, no list */
    const p = await mk({ save: SAVE });
    await p.evaluate(() => { TR.go('trial'); TR.TRICKS_LOCKED.list = () => []; TR.TRICKS.forEach((tk) => { tk.lv = 0; }); TR.render(); });
    check(await p.locator('#tricks-how').count() === 0 && (await p.locator('#trick-status').innerText()) !== STR.en['puppy.room.tricks_unlock_as_you_learn'], 'with every trick unlocked: no "What unlocks each trick", and the status says to tap for a trick');
    await p.evaluate(() => TR.go('me')); await ME.openMeFor(p, '#skills');
    check(await p.locator('#skills-tricks').count() === 0, 'and no list of locked tricks on the Skill board');
    await p.context().close();
  }
  for (const lang of ['en', 'de']) {
    /* the kitten course: the same */
    const p = await mk({ flags: { cats: true }, save: Object.assign({}, SAVE, { species: 'cat', speciesSet: true }), lang });
    await p.evaluate(() => TR.go('trial')); await p.waitForSelector('#k-home-status');
    const k = await p.evaluate(() => ({ cat: TR.catMode, status: document.getElementById('k-home-status').textContent, text: document.getElementById('k-home-status').closest('.card').innerText, how: !!document.getElementById('tricks-how') }));
    check(k.cat && k.status === STR[lang]['cats.room.tricks_unlock'] && k.status === STR[lang]['puppy.room.tricks_unlock_as_you_learn'] && !MEDAL[lang].test(k.text) && k.how, `${lang} kitten course: the Kitten tab says "${k.status}" with no medal words, and links to the Skill board`, k);
    await p.click('#tricks-how'); await p.waitForTimeout(200);
    const t = await p.evaluate(() => ({ text: (document.getElementById('skills-tricks') || {}).textContent || '', first: TR.CAT_TRICKS[0] && TR.CAT_TRICKS[0].t }));
    check(t.first && t.text.includes(t.first + ': ') && MEDAL[lang].test(t.text), `${lang} kitten course: the Skill board lists the kitten's locked tricks`, t);
    await p.context().close();
  }

  /* ---------- 5. Leaving the theory test ---------- */
  for (const [lang, viewport, scheme] of [['en', { width: 390, height: 844 }, 'light'], ['en', { width: 320, height: 700 }, 'dark'], ['de', { width: 320, height: 700 }, 'light'], ['cy', { width: 1280, height: 800 }, 'dark']]) {
    const tag = `${lang} ${viewport.width} px ${scheme}`;
    const p = await mk({ save: SAVE, viewport, colorScheme: scheme, lang });
    await p.evaluate(() => TR.go('test')); await p.click('[data-act="mcstart"]');
    const before = await p.evaluate(() => ({ xp: TR.S.xp, review: JSON.stringify(TR.S.review || {}), right: JSON.stringify(TR.S.prac.right) }));
    await p.click('[data-tq]'); await p.click('[data-tq]');
    check((await p.locator('#mc-leave-btn').innerText()) === STR[lang]['test.view.leave'], `${tag}: the theory questions have "${STR[lang]['test.view.leave']}"`);
    await p.focus('#mc-leave-btn'); await p.keyboard.press('Enter');
    let r = await p.evaluate(() => ({ card: !!document.getElementById('mc-leave'), opts: document.querySelectorAll('[data-tq]').length, focus: document.activeElement && document.activeElement.id, body: document.querySelector('#mc-leave p').textContent, status: TR.S.test.mc.status }));
    check(r.card && r.opts === 0 && r.focus === 'mc-leave-h' && r.body === STR[lang]['test.view.leave_body'] && r.status === 'run', `${tag}: it asks first, saying what is kept, with focus on the question "${STR[lang]['test.view.leave_title']}"`, r);
    if (lang === 'en') check(/not marked/.test(r.body) && /earlier results, your lessons and your practice stay/.test(r.body), 'the confirmation says the attempt is not marked and that earlier results, lessons and practice are kept', r.body);
    if (lang === 'en' && scheme === 'light') await shot(p, 'leave-test');
    if (viewport.width === 320) { check(await noSideways(p), `${tag}: no sideways scrolling`); await axe(p, `Leave the test?, ${tag}`); }
    await p.focus('[data-act="mcleaveno"]'); await p.keyboard.press('Enter');
    let f = await focused(p);
    check(f.id === 'q-now' && await p.evaluate(() => TR.S.test.mc.status === 'run' && TR.S.test.mc.i === 2) && / 3 /.test(await p.locator('#q-count').innerText()), `${tag}: "${STR[lang]['test.view.leave_no']}" goes back to the same question (3), focus on it`, f);
    await p.click('#mc-leave-btn'); await p.click('[data-act="mcleaveyes"]');
    r = await p.evaluate(() => ({ status: TR.S.test.mc.status, qs: TR.S.test.mc.qs, was: 'was' in TR.S.test.mc, xp: TR.S.xp, review: JSON.stringify(TR.S.review || {}), right: JSON.stringify(TR.S.prac.right), left: (document.getElementById('mc-left') || {}).textContent, focus: document.activeElement && document.activeElement.id, view: TR.S.view }));
    check(r.view === 'test' && r.status === 'idle' && r.qs === null && !r.was && r.xp === before.xp && r.review === before.review && r.right === before.right, `${tag}: leaving marks nothing: the theory part is as before it started (not taken), no points, nothing noted for review`, r);
    check(r.left === STR[lang]['test.view.left'] && r.focus === 'mc-left', `${tag}: the Test screen says so, with focus on that line`, r);
    if (viewport.width === 320) await axe(p, `the Test screen after leaving, ${tag}`);
    await p.evaluate(() => TR.go('road')); await p.evaluate(() => TR.go('test'));
    check(await p.locator('#mc-left').count() === 0, `${tag}: the line goes once you go elsewhere`);
    await p.context().close();
  }
  {
    /* an earlier result is put back exactly; scoring is unchanged */
    const p = await mk({ save: SAVE });
    await p.evaluate(() => TR.go('test')); await p.click('[data-act="mcstart"]');
    await p.evaluate(() => { for (let i = 0; i < 20; i++) document.querySelector('[data-tq]').click(); });
    const done = await p.evaluate(() => { const mc = TR.S.test.mc; return JSON.stringify({ status: mc.status, score: mc.score, passed: mc.passed, blocks: mc.blocks, qs: mc.qs, ans: mc.ans, total: mc.total, xp: TR.S.xp }); });
    check(JSON.parse(done).status === 'done', 'a whole attempt is marked as before');
    await p.click('[data-act="mcstart"]'); await p.click('[data-tq]');
    await p.click('#mc-leave-btn'); await p.click('[data-act="mcleaveyes"]');
    const after = await p.evaluate(() => { const mc = TR.S.test.mc; return JSON.stringify({ status: mc.status, score: mc.score, passed: mc.passed, blocks: mc.blocks, qs: mc.qs, ans: mc.ans, total: mc.total, xp: TR.S.xp }); });
    check(after === done, 'leaving a second attempt puts the first result back exactly (score, blocks, answers, points)');
    check(await p.locator('#view table').count() >= 1 && /Take it again/.test(await p.locator('[data-act="mcstart"]').innerText()), 'and the Test screen shows that result again');
    await p.reload();
    check(await p.evaluate((d) => { const mc = TR.S.test.mc; return JSON.stringify({ status: mc.status, score: mc.score, passed: mc.passed, blocks: mc.blocks, qs: mc.qs, ans: mc.ans, total: mc.total, xp: TR.S.xp }) === d; }, done), 'and it is saved so');
    /* an attempt left over from before this change (no note of the earlier state) is simply closed, unmarked */
    const pass = await p.evaluate(() => { TR.S.test.mc.passed = true; TR.save(); return TR.S.xp; });
    await p.evaluate(() => { TR.go('test'); TR.S.test.mc.status = 'run'; TR.S.test.mc.i = 0; TR.S.test.mc.ans = []; delete TR.S.test.mc.was; TR.render(); });
    await p.click('#mc-leave-btn'); await p.click('[data-act="mcleaveyes"]');
    check(await p.evaluate((xp) => TR.S.test.mc.status === 'idle' && TR.S.test.mc.qs === null && TR.S.test.mc.passed === true && TR.S.xp === xp, pass), 'an attempt with nothing noted from before closes, unmarked, and a pass already earned stays');
    await p.context().close();
  }

  /* ---------- 6. The first toast in the Road's words ---------- */
  for (const [lang, viewport, scheme] of [['en', { width: 390, height: 844 }, 'light'], ['de', { width: 390, height: 844 }, 'light'], ['de', { width: 390, height: 844 }, 'dark'], ['cy', { width: 390, height: 844 }, 'light'], ['de', { width: 320, height: 700 }, 'light'], ['en', { width: 1280, height: 800 }, 'dark']]) {
    const tag = `${lang} ${viewport.width} px ${scheme}`;
    const p = await mk({ viewport, colorScheme: scheme, lang });
    await firstRun(p); await p.click('#ob-door');
    await p.waitForSelector('[data-act="obsave"]'); await p.click('[data-act="obsave"]');
    await p.waitForFunction(() => { const t = document.getElementById('toast'); return t && !t.hidden && t.textContent; }, null, { timeout: 5000 }).catch(() => {});
    await p.waitForTimeout(300);
    const r = await p.evaluate(() => {
      const t = document.getElementById('toast'), tr = t.getBoundingClientRect(), nb = document.querySelector('.nextbar [data-next]'), nbr = document.querySelector('.nextbar').getBoundingClientRect();
      const lh = parseFloat(getComputedStyle(t).lineHeight) || 20, pad = parseFloat(getComputedStyle(t).paddingTop) + parseFloat(getComputedStyle(t).paddingBottom);
      /* what the toast must leave clear: the Road's next step, its "Your next step" card (onboarding2, on as shipped)
         and the next stop's title. Further down the Road, a stop's title may sit where the toast shows for a moment:
         with the card the Road is taller, so stop 2's title is just above the Next step bar at 390 px. */
      const next = TR.nextStep().stop, keep = [...document.querySelectorAll(`#ob2-next, [data-stop="${next}"] .stop-lab b`)];
      const titles = (keep.length ? keep : [...document.querySelectorAll('.stop-lab b')]).map((x) => x.getBoundingClientRect()).filter((x) => x.bottom <= nbr.top && x.top >= 0);
      return { text: t.textContent, label: TR.nextStep().label, next: nb.textContent, lines: Math.round((tr.height - pad) / lh), width: Math.round(tr.width), room: Math.round(Math.min(420, innerWidth * 0.92)), covers: titles.filter((x) => x.left < tr.right && tr.left < x.right && x.top < tr.bottom && tr.top < x.bottom).length };
    });
    check(r.text === fill(STR[lang]['onboarding.saved_next_step'], { label: r.label }) && r.next === fill(STR[lang]['road.next_step_2'], { label: r.label }), `${tag}: the first toast names the Road's Next step in the same words ("${r.text}" / "${r.next}")`, r);
    if (lang === 'en') check(r.text === 'Saved on this phone. Next step: Breed matcher.', 'English: "Saved on this phone. Next step: Breed matcher."', r.text);
    /* Line breaks depend on the fonts installed (GitHub's Linux runners have others than this machine), so up to two
       lines pass; the bug was four lines in German, the toast held to half the screen's width. A toast that wraps
       must use (nearly) all the width it may have. */
    check(r.lines <= 2, `${tag}: the toast is ${r.lines} line(s) (at most two; was four in German)`, r);
    check(r.lines === 1 || r.width >= r.room * 0.8, `${tag}: a toast that wraps uses the width it may have (${r.width} of ${r.room} px), not half the screen`, r);
    check(r.covers === 0, `${tag}: the toast covers neither the Road's next-step card nor the next stop's title`, r);
    if (lang === 'de' && scheme === 'light' && viewport.width === 390) await shot(p, 'toast-de');
    await p.context().close();
  }

  /* ---------- 7. The Learn tab's count ---------- */
  /* (the lessons are the list's buttons, not the first-visit card's "Start lesson 1": onboarding2, on as shipped) */
  for (const [lang, viewport, scheme, done] of [['en', { width: 390, height: 844 }, 'light', {}], ['en', { width: 320, height: 700 }, 'dark', { 1: true, 2: true }], ['de', { width: 390, height: 844 }, 'dark', { 1: true }], ['cy', { width: 1280, height: 800 }, 'light', { 1: true, 2: true, 3: true }]]) {
    const tag = `${lang} ${viewport.width} px ${scheme}`;
    const p = await mk({ save: Object.assign({}, SAVE, { learn: { done, open: null, card: 0, qi: 0, picked: null, seen: {}, tr: null, tryOk: {} } }), viewport, colorScheme: scheme, lang });
    await p.evaluate(() => TR.go('learn'));
    const r = await p.evaluate(() => { const c = document.getElementById('learn-count'), bar = c && c.nextElementSibling; return { text: c && c.textContent, shown: !!(c && c.getClientRects().length && getComputedStyle(c).position !== 'absolute'), barHidden: bar && bar.matches('.progress') && bar.getAttribute('aria-hidden') === 'true', lessons: document.querySelectorAll('#view button[data-lesson]:not([data-lesson="ad"]):not(.ob2-tipcard *):not([data-lesson="snack"])').length }; });
    const n = Object.keys(done).length;
    check(r.shown && r.text === fill(STR[lang]['learn.lessons.of_lessons_done'], { done: n, total: 12 }) && r.lessons === 12 && r.barHidden, `${tag}: the Learn tab shows "${r.text}" above its bar (the bar itself is not read out twice)`, r);
    if (lang === 'en' && !n) check(r.text === '0 of 12 lessons done', 'English: "0 of 12 lessons done"');
    if (viewport.width === 320) await axe(p, `Learn tab, ${tag}`);
    await p.context().close();
  }
  {
    const p = await mk({ flags: { cats: true }, save: Object.assign({}, SAVE, { species: 'cat', speciesSet: true, learn: { done: { 1: true }, open: null, card: 0, qi: 0, picked: null, seen: {}, tr: null, tryOk: {} } }) });
    await p.evaluate(() => TR.go('learn'));
    const r = await p.evaluate(() => ({ cat: TR.catMode, text: (document.getElementById('learn-count') || {}).textContent, total: TR.MODULES.length, lessons: document.querySelectorAll('#view button[data-lesson]:not([data-lesson="ad"]):not(.ob2-tipcard *):not([data-lesson="snack"])').length }));
    check(r.cat && r.text === `1 of ${r.total} lessons done` && r.total === r.lessons, `kitten course: the count comes from its own lessons ("${r.text}")`, r);
    await p.context().close();
  }

  /* ---------- 8. The first-run room ---------- */
  for (const [viewport, scheme] of [[{ width: 1280, height: 800 }, 'light'], [{ width: 1280, height: 800 }, 'dark'], [{ width: 390, height: 844 }, 'dark'], [{ width: 320, height: 700 }, 'light']]) {
    const tag = `${viewport.width} px ${scheme}`;
    for (const look of [0, 2]) {
      const p = await mk({ viewport, colorScheme: scheme });
      await firstRun(p, look); await p.waitForTimeout(600);
      const r = await p.evaluate(() => {
        const sc = document.getElementById('ob-scene'), s = sc.getBoundingClientRect(), dog = document.getElementById('ob-dog');
        const fx = [...sc.querySelectorAll('.fix')].map((f) => f.getBoundingClientRect());
        const parts = [...dog.querySelectorAll('svg *')].filter((e) => !['g', 'defs', 'title'].includes(e.tagName)).map((e) => e.getBoundingClientRect()).filter((x) => x.width);
        /* the wall above the puppy's own box (its size does not change with its pose or a running animation) */
        const top = dog.getBoundingClientRect().top, win = getComputedStyle(sc, '::before');
        return { h: Math.round(s.height), w: Math.round(s.width), dogW: Math.round(dog.getBoundingClientRect().width), wall: +((top - s.top) / s.height).toFixed(2), window: win.content !== 'none' && parseFloat(win.width) > 40, bedR: Math.round(fx[0].right), bowlL: Math.round(fx[1].left), bowlR: Math.round(fx[1].right), dogL: Math.round(Math.min(...parts.map((x) => x.left))), dogR: Math.round(Math.max(...parts.map((x) => x.right))), door: Math.round(document.getElementById('ob-door').getBoundingClientRect().left) };
      });
      check(r.dogL >= r.bowlR && r.dogR <= r.door && r.bowlL >= r.bedR, `${tag}, look ${look}: the puppy covers neither the Bowl label nor the door`, r);
      if (look === 2) {
        check(r.window && r.h <= 200, `${tag}: the room is ${r.h} px tall (was 230) with a window on the wall`, r);
        check(r.wall <= 0.5, `${tag}: the wall above the puppy is ${Math.round(r.wall * 100)}% of the room's height, with the window on it (was 59%: 230 px tall, no window)`, r);
        if (viewport.width === 1280) check(r.dogW >= 120, `${tag}: on a laptop the puppy is drawn bigger (${r.dogW} px)`, r);
        await shot(p, `room-${viewport.width}-${scheme}`);
        if (viewport.width === 320) await axe(p, `first-run room, ${tag}`);
        /* and after the first wee the whole "Nice." card still fits on the screen (320 px: tests/firstrun.js) */
        if (viewport.width === 320) { await p.context().close(); continue; }
        await p.click('#ob-door');
        await p.waitForFunction(() => { const x = document.querySelector('[data-act="obdone"]'); return x && x.getBoundingClientRect().bottom <= innerHeight; }, null, { timeout: 3000 }).catch(() => {});
        check(await p.evaluate(() => document.querySelector('[data-act="obsave"]').getBoundingClientRect().bottom <= innerHeight), `${tag}: after the first wee, "Save your puppy" is on screen`);
      }
      await p.context().close();
    }
  }

  /* ---------- 9. "Pick a look": the puppies line up ---------- */
  /* The earlier first run's look picker, so onboarding2 (on as shipped; its Meet screen has the looks without labels)
     is switched off here, as config.js onboarding2: false can. */
  for (const [lang, viewport, scheme] of [['en', { width: 390, height: 844 }, 'light'], ['en', { width: 320, height: 700 }, 'dark'], ['de', { width: 320, height: 700 }, 'light'], ['cy', { width: 390, height: 844 }, 'dark'], ['en', { width: 1280, height: 800 }, 'light']]) {
    const tag = `${lang} ${viewport.width} px ${scheme}`;
    const p = await mk({ viewport, colorScheme: scheme, lang, flags: { onboarding2: false } });
    await p.click('button[data-act="obname"]');
    const r = await p.evaluate(() => {
      const looks = [...document.querySelectorAll('.looks [data-look]')].map((x) => { const bx = x.getBoundingClientRect(), sv = x.querySelector('svg').getBoundingClientRect(), sp = x.querySelector('span'), rg = document.createRange(); rg.selectNodeContents(sp); return { row: Math.round(bx.top), svg: Math.round(sv.top), lines: new Set([...rg.getClientRects()].filter((q) => q.width > 1).map((q) => Math.round(q.top))).size }; });
      const rows = {}; for (const l of looks) (rows[l.row] = rows[l.row] || []).push(l);
      return { looks, spread: Object.values(rows).map((rw) => Math.max(...rw.map((l) => l.svg)) - Math.min(...rw.map((l) => l.svg))), wraps: looks.some((l) => l.lines > 1) };
    });
    check(r.spread.every((d) => d <= 1), `${tag}: every puppy in a row of "Pick a look" sits at the same height${r.wraps ? ' (with a label on two lines)' : ''}`, r);
    if (lang === 'en' && viewport.width === 390) check(r.wraps, '390 px: "Black and white, folded ears" does wrap, so this is the case from the sweep', r);
    if (lang === 'en' && viewport.width === 390) await shot(p, 'looks');
    if (viewport.width === 320) await axe(p, `Pick a look, ${tag}`);
    await p.context().close();
  }

  /* ---------- 11. "Untimed": the speed and session rows stay even ---------- */
  for (const [lang, viewport, scheme] of [['en', { width: 390, height: 844 }, 'light'], ['en', { width: 320, height: 700 }, 'dark'], ['de', { width: 390, height: 844 }, 'light'], ['cy', { width: 390, height: 844 }, 'dark']]) {
    const tag = `${lang} ${viewport.width} px ${scheme}`;
    const p = await mk({ save: CHOSEN, viewport, colorScheme: scheme, lang });
    await p.evaluate(() => TR.go('test'));
    const label = await p.locator('[data-pace="untimed"]').innerText();
    /* Whether a row of buttons fits, whatever the fonts (GitHub's Linux runners have others than this machine, so one
       row here can be two there): no button's words clipped, every button inside its card and the screen, two rows at most. */
    const fits = (sel) => p.evaluate((x) => {
      const els = [...document.querySelectorAll(x)];
      const rows = new Set(els.map((el) => Math.round(el.getBoundingClientRect().top))).size;
      const bad = els.filter((el) => {
        const r = el.getBoundingClientRect(), c = (el.closest('.card') || el.parentElement).getBoundingClientRect();
        return el.scrollWidth > el.clientWidth + 1 || r.left < c.left - 1 || r.right > c.right + 1 || r.left < 0 || r.right > innerWidth + 1;
      }).map((el) => el.textContent.trim());
      return { rows, bad, ok: !!els.length && rows <= 2 && !bad.length };
    }, sel);
    const pace = await linesOf(p, '[data-pace]');
    check(label === STR[lang]['pace.untimed'] && pace.length === 4 && pace.every((n) => n === 1), `${tag}: the speed row's "${label}" stays on one line, as do the others`, pace);
    if (viewport.width >= 390) { const f = await fits('[data-pace]'); check(f.ok, `${tag}: the four speed buttons fit: none clipped or outside its card, two rows at most (${f.rows} here)`, f); }
    if (lang === 'en') check(label === 'Untimed', 'English: "Untimed"', label);
    await p.evaluate(() => TR.go('trial'));
    await p.click('[data-sim="start"]');
    await p.waitForSelector('[data-sim-session]', { timeout: 5000 }).catch(() => {});
    const ses = await linesOf(p, '[data-sim-session]'), sl = await p.locator('[data-sim-session="0"]').innerText();
    check(sl === STR[lang]['sim.ui.no_limit'] && ses.length === 4 && ses.every((n) => n === 1), `${tag}: the session row's "${sl}" stays on one line, as do the others`, ses);
    if (viewport.width >= 390) { const f = await fits('[data-sim-session]'); check(f.ok, `${tag}: the four session buttons fit: none clipped or outside its card, two rows at most (${f.rows} here)`, f); }
    check(await noSideways(p), `${tag}: no sideways scrolling`);
    if (lang === 'en' && viewport.width === 390) await shot(p, 'session');
    if (viewport.width === 320) await axe(p, `session length, ${tag}`);
    await p.context().close();
  }

  console.log(errs.length ? errs.join('\n') : 'ux2: all checks passed');
  await b.close(); server.close();
  process.exit(errs.length ? 1 : 0);
})();
