/* Content review in the app (features/review-mode.js, docs/content-review.md):
   1. review mode is off unless the reviewMode flag allows it, and then only with ?review=1;
   2. review mode shows a banner, status badges, "Comment on this" (copies the id and text) and "Show unreviewed
      only" in Learn;
   3. launch mode (launchMode in config.js) replaces unapproved items that block launch with a placeholder, keeps
      approved ones and wording-only items, and the whole app still works (every view, every lesson card, the test).
   Run with: NODE_PATH=$(npm root -g) node tests/review.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5195, URL = `http://localhost:${PORT}/`;
const SHOTS = path.join(__dirname, 'shots', 'review'); fs.mkdirSync(SHOTS, { recursive: true });
const readJson = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en', n + '.json'), 'utf8'));
const approve = (o) => { o.status = 'approved'; o.reviewer = 'AB (vet)'; o.reviewedAt = '2026-12-10'; };

/* A browser context with config.js changed (flags, launchMode) and, optionally, some content approved. */
async function open(b, { reviewMode = false, launchMode = false, content = {}, width = 390 } = {}) {
  const ctx = await b.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL.slice(0, -1) });
  await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8').replace('reviewMode: false', 'reviewMode: ' + reviewMode).replace('launchMode: false', 'launchMode: ' + launchMode) }));
  for (const [name, data] of Object.entries(content)) await ctx.route(`**/content/en/${name}.json`, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
  const p = await ctx.newPage(); require('./lib/ready')(p);
  const logs = [];
  p.on('pageerror', (e) => logs.push('PAGEERR ' + e.message));
  p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Failed to load resource|ERR_|fonts|Service Worker registration blocked/.test(m.text())) logs.push(m.type() + ': ' + m.text()); });
  return { ctx, p, logs };
}
const learnList = (p) => p.evaluate(() => { const S = TR.S; S.onboard.done = true; S.view = 'learn'; S.learn.open = null; TR.render(); });
const showCard = (p, n, c) => p.evaluate(([n, c]) => { const S = TR.S; S.onboard.done = true; S.view = 'learn'; S.learn.open = n; S.learn.card = c; S.learn.picked = null; TR.render(); }, [n, c]);

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();

  /* ---------- 1. Off unless the flag allows it ---------- */
  {
    const { ctx, p, logs } = await open(b, { reviewMode: false });
    await p.goto(URL + '?review=1#learn'); await learnList(p);
    check(await p.evaluate(() => !TR.reviewModeOn && !document.querySelector('.rv-banner, .rv, .rv-filter')), 'with the reviewMode flag off, ?review=1 shows nothing');
    check(await p.evaluate(() => !('reviewUnits' in TR) && !performance.getEntriesByType('resource').some((e) => /review-mode\.js|review-plan\.js|strings-review\.json/.test(e.name))), 'with the flag and launch mode off, the review modules and their wording are not even fetched');
    check(logs.length === 0, 'flag off: no console errors', logs);
    await ctx.close();
  }
  {
    const { ctx, p } = await open(b, { reviewMode: true });
    await p.goto(URL + '#learn'); await learnList(p);
    check(await p.evaluate(() => TR.reviewModeOn === false && !document.querySelector('.rv-banner, .rv')), 'with the flag on, review mode stays off without ?review=1');
    await ctx.close();
  }

  /* ---------- 2. Review mode ---------- */
  {
    const lessons = readJson('lessons'), tries = readJson('lesson-try'), checks = readJson('check-questions'), places = readJson('places');
    const l1 = lessons.items.find((l) => l.n === 1); approve(l1); l1.cards.forEach(approve); approve(l1.eyes);
    tries.items.filter((x) => x.lesson === 1).forEach(approve); checks.items.filter((x) => x.lesson === 1).forEach(approve);
    const eng = places.items.find((x) => x.id === 'eng'); approve(eng.rules[0]);
    lessons.items.find((l) => l.n === 5).cards[0].status = 'in_review';
    const { ctx, p, logs } = await open(b, { reviewMode: true, content: { lessons, 'lesson-try': tries, 'check-questions': checks, places } });
    await p.goto(URL + '?review=1#learn'); await learnList(p);
    check(await p.evaluate(() => TR.reviewModeOn === true), 'with the flag on, ?review=1 switches review mode on');
    const banner = await p.locator('.rv-banner').innerText();
    check(/Review mode/.test(banner) && /of \d+ items approved/.test(banner), 'a banner says review mode is on, with approval counts', banner);
    check(await p.locator('.rv-filter input#rv-unreviewed').count() === 1, 'Learn has a "Show unreviewed only" switch');
    /* the lessons' own buttons (not the first-visit card's "Start lesson 1": onboarding2, on as shipped) */
    const lessonBadges = await p.evaluate(() => [...document.querySelectorAll('button[data-lesson]')].filter((b) => !b.closest('.ob2-tipcard')).map((b) => { const c = b.closest('.card'); const r = c && c.querySelector('.rv'); return r ? r.className : ''; }));
    check(lessonBadges.length === 14 && lessonBadges.every(Boolean), 'every lesson and game in Learn has a status badge', lessonBadges);
    check(/rv-approved/.test(lessonBadges[0]) && /rv-draft/.test(lessonBadges[1]), 'a fully approved lesson shows Approved, the others Draft', lessonBadges.slice(0, 2));
    const ruleBadges = await p.evaluate(() => [...document.querySelectorAll('ul.rules li')].map((li) => (li.querySelector('.rv') || {}).className || ''));
    check(ruleBadges.length > 1 && ruleBadges.every(Boolean) && /rv-approved/.test(ruleBadges[0]) && /rv-draft/.test(ruleBadges[1]), 'each rule where you live has its own badge', ruleBadges);
    await p.screenshot({ path: path.join(SHOTS, 'learn-badges.png') });

    // Show unreviewed only
    await p.check('#rv-unreviewed');
    const hidden = await p.evaluate(() => ({ l1: document.querySelector('button[data-lesson="1"]').closest('.card').hidden, l2: document.querySelector('button[data-lesson="2"]').closest('.card').hidden, rule0: document.querySelectorAll('ul.rules li')[0].hidden, rule1: document.querySelectorAll('ul.rules li')[1].hidden }));
    check(hidden.l1 && !hidden.l2 && hidden.rule0 && !hidden.rule1, 'Show unreviewed only hides approved lessons and rules and keeps the rest', hidden);
    await p.reload(); await learnList(p);
    check(await p.evaluate(() => TR.reviewModeOn && document.querySelector('#rv-unreviewed').checked && document.querySelector('button[data-lesson="1"]').closest('.card').hidden), 'review mode and the filter stay on after a reload in the same tab');
    await p.uncheck('#rv-unreviewed');
    check(await p.evaluate(() => !document.querySelector('button[data-lesson="1"]').closest('.card').hidden), 'switching the filter off shows everything again');

    // Badges on lesson cards, and Comment on this
    await showCard(p, 5, 0);
    const card = await p.evaluate(() => { const r = document.querySelector('#dcard .rv'); return r && { refs: r.dataset.rv, cls: r.className, text: r.innerText }; });
    check(card && card.refs === 'lessons/lesson-5/cards/l5-c1' && /rv-in_review/.test(card.cls) && /Vet/.test(card.text) && /Blocks launch/.test(card.text), 'a lesson card shows its id, status, reviewers and that it blocks launch', card);
    await p.click('#dcard .rv-copy');
    await p.waitForFunction(() => TR.reviewCopied, null, { timeout: 3000 }).catch(() => {});
    const copied = await p.evaluate(() => TR.reviewCopied);
    check(/lessons\/lesson-5\/cards\/l5-c1/.test(copied) && /Get down to puppy height/.test(copied) && /In review/.test(copied), 'Comment on this copies the item id, status and text', copied);
    const clip = await p.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    check(clip === copied, 'the copied text is on the clipboard');
    check(/Copied lessons\/lesson-5\/cards\/l5-c1/.test(await p.locator('#toast').innerText()), 'a toast confirms the copy');
    await p.screenshot({ path: path.join(SHOTS, 'card-badge.png') });
    await showCard(p, 5, 6);
    check(await p.evaluate(() => { const r = document.querySelector('#dcard .rv'); return !!r && /check-questions\/L5\./.test(r.dataset.rv); }), 'the check question card has the check question’s badge');
    check(await p.evaluate(() => document.querySelectorAll('#dcard button.opt .rv').length === 0), 'no badge is put inside answer buttons');
    await p.goto(URL + '?review=0#learn'); await learnList(p);
    check(await p.evaluate(() => TR.reviewModeOn === false && !document.querySelector('.rv-banner, .rv')), '?review=0 switches review mode off');
    check(logs.length === 0, 'review mode: no console errors or warnings', logs);
    await ctx.close();
  }
  {
    const { ctx, p, logs } = await open(b, { reviewMode: true, width: 320 });
    await p.goto(URL + '?review=1#learn'); await learnList(p);
    const over = async () => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    let wide = await over();
    await showCard(p, 3, 1); wide = wide || await over();
    await p.evaluate(() => { TR.S.view = 'road'; TR.render(); }); wide = wide || await over();
    check(!wide, 'review mode: no sideways overflow at 320px');
    check(logs.length === 0, 'review mode at 320px: no console errors', logs);
    await ctx.close();
  }

  /* ---------- 3. Launch mode ---------- */
  {
    const lessons = readJson('lessons');
    approve(lessons.items.find((l) => l.n === 6).cards[0]);
    const { ctx, p, logs } = await open(b, { launchMode: true, content: { lessons } });
    await p.goto(URL + '#learn');
    check(await p.evaluate(() => TR.launchModeOn === true && TR.launchHidden.length > 100), 'launch mode replaces the unapproved items that block launch', await p.evaluate(() => TR.launchHidden.length));
    await showCard(p, 6, 0);
    const approved = await p.locator('#dcard').innerText();
    check(/Chocolate, grapes and raisins/.test(approved), 'an approved card is shown as written', approved);
    await showCard(p, 6, 2);
    const held = await p.locator('#dcard').innerText();
    check(/Being checked by a specialist/.test(held) && !/Call your vet straight away/.test(held), 'an unapproved card shows the placeholder, not its text', held);
    await p.screenshot({ path: path.join(SHOTS, 'launch-placeholder.png') });
    await showCard(p, 6, 6);
    const q = await p.locator('#dcard').innerText();
    check(/being checked/.test(q) && await p.locator('#dcard button.opt').count() === 1, 'an unapproved check question becomes a placeholder with one way on', q);
    await p.evaluate(() => { TR.S.view = 'learn'; TR.S.learn.open = null; TR.render(); });
    check(await p.evaluate(() => /Lesson|Is now the right time\?/.test(document.querySelector('#view').innerText) && [...document.querySelectorAll('ul.rules li')].every((li) => /Being checked/.test(li.innerText) && /To check/.test(li.innerText))), 'lesson titles (wording only) stay; unapproved rules are held back and marked To check');
    // every view and every lesson card still works
    const views = await p.evaluate(() => Object.keys(TR.VIEWS));
    for (const v of views) await p.evaluate((v) => { TR.S.view = v; TR.render(); }, v);
    await p.evaluate(() => { const S = TR.S; S.onboard.done = true; S.breed = TR.BREEDS[0].id; S.match.done = true; for (let n = 1; n <= 12; n++) S.learn.done[n] = true; S.road.trialDone = true; });
    for (const v of views) await p.evaluate((v) => { TR.S.view = v; TR.render(); }, v);
    for (let n = 1; n <= 12; n++) for (let c = 0; c < 7; c++) await showCard(p, n, c);
    check(logs.length === 0, `launch mode: every view (${views.length}) and lesson card renders with no errors`, logs);
    // the theory test can still be taken
    await p.evaluate(() => { const S = TR.S; S.view = 'test'; S.test.mc.status = 'idle'; TR.render(); });
    await p.evaluate(() => { const b = document.querySelector('button[data-act="mcstart"]'); if (b) b.click(); });
    for (let i = 0; i < 25 && await p.evaluate(() => TR.S.test.mc.status === 'run'); i++) await p.click('button[data-tq]');
    check(await p.evaluate(() => TR.S.test.mc.status === 'done' && TR.S.test.mc.total === 20), 'launch mode: the theory test runs to the end with placeholder questions', await p.evaluate(() => TR.S.test.mc));
    check(logs.length === 0, 'launch mode: no console errors', logs);
    await ctx.close();
  }
  {
    const { ctx, p, logs } = await open(b, { launchMode: false });
    await p.goto(URL); await showCard(p, 6, 2);
    check(await p.evaluate(() => !TR.launchModeOn && !(TR.launchHidden && TR.launchHidden.length)) && /Call your vet straight away/.test(await p.locator('#dcard').innerText()), 'with launch mode off, draft content is shown as before');
    check(logs.length === 0, 'launch mode off: no console errors', logs);
    await ctx.close();
  }
  {
    const { ctx, p, logs } = await open(b, { launchMode: true, reviewMode: true });
    await p.goto(URL + '?review=1#learn'); await showCard(p, 6, 2);
    const t = await p.locator('.rv-banner').innerText();
    const onHeld = await p.evaluate(() => { const el = [...document.querySelectorAll('#dcard p')].find((x) => /Being checked/.test(x.textContent)); return !!el && !(el.nextElementSibling && el.nextElementSibling.classList.contains('rv-row')); });
    check(/Launch mode: \d+ items show a placeholder/.test(t) && onHeld, 'review mode in launch mode says how many items are held back, and puts no badge on placeholders', t);
    check(logs.length === 0, 'launch and review mode together: no console errors', logs);
    await ctx.close();
  }

  /* ---------- 4. A reviewer fills in a pack in the browser; the download imports ---------- */
  {
    const os = require('os');
    const R = await import(path.join(__dirname, '..', 'scripts/content-review.mjs'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-pack-')), content = path.join(dir, 'content'), out = path.join(dir, 'packs');
    fs.cpSync(path.join(ROOT, 'content'), content, { recursive: true });
    const r = await R.exportPacks({ content, out, date: '2026-12-11' });
    const pack = r.packs.find((x) => x.id === 'feeding');
    const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1100, height: 900 } });
    const p = await ctx.newPage(); const logs = []; p.on('pageerror', (e) => logs.push(e.message));
    await p.goto('file://' + path.join(out, 'packs', pack.file + '.html'));
    await p.fill('#who-name', 'Dr Pat Example'); await p.selectOption('#who-role', 'vet'); await p.check('#mine');
    check(await p.evaluate(() => [...document.querySelectorAll('.item')].filter((x) => !x.classList.contains('hide')).every((x) => x.dataset.roles.split(' ').includes('vet'))), 'pack: "Only items for my role" hides the other reviewers’ items');
    const item = (id) => p.locator(`.item[data-id="${id}"]`);
    await item('lessons/lesson-6/cards/l6-c1').locator('input[value="approve"]').check();
    await item('lessons/lesson-6/cards/l6-c3').locator('input[value="change"]').check();
    p.once('dialog', (d) => d.accept());
    await p.click('#dl');
    check(await p.evaluate(() => /0 of|1 of|2 of/.test(document.querySelector('#count').textContent)), 'pack: progress is counted');
    await item('lessons/lesson-6/cards/l6-c3').locator('textarea').fill('Add that no human painkiller is safe without asking a vet.');
    await p.reload();
    check(await item('lessons/lesson-6/cards/l6-c3').locator('textarea').inputValue() === 'Add that no human painkiller is safe without asking a vet.' && await item('lessons/lesson-6/cards/l6-c1').locator('input[value="approve"]').isChecked(), 'pack: decisions are kept in the browser across a reload');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#dl')]);
    const file = path.join(dir, dl.suggestedFilename()); await dl.saveAs(file);
    check(/^\d\d-feeding-vet-\d{4}-\d\d-\d\d\.csv$/.test(dl.suggestedFilename()), 'pack: the download is named after the pack and role', dl.suggestedFilename());
    const res = await R.importSheet(file, { content });
    check(res.errors.length === 0 && res.entries.length === 2, 'pack: the downloaded file imports with no errors', res.errors);
    const l6 = JSON.parse(fs.readFileSync(path.join(content, 'en/lessons.json'), 'utf8')).items.find((l) => l.n === 6), c1 = l6.cards[0], c3 = l6.cards[2];
    const log = JSON.parse(fs.readFileSync(path.join(content, 'review-log.json'), 'utf8')).items;
    check(c1.status === 'approved' && c1.reviewer === 'PE (vet)' && c3.status === 'draft' && log.some((e) => e.decision === 'change' && /no human painkiller/.test(e.comment)) && !/Pat|Example/.test(JSON.stringify(log)), 'pack: the approval and the change request are recorded, with initials only', [c1, c3.status]);
    check(logs.length === 0, 'pack: no page errors', logs);
    await ctx.close();
  }

  await b.close(); server.close();
  console.log('errors', errs);
  process.exit(errs.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
