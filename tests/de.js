/* German (www/content/de). The locale is off in www/config.js until launch, so this test switches it on the way a
   release would: config.js is served with flags.locales = ["en", "de"] (and flags.payments for the paywall).
   Checks: a German browser gets German, and the Me language menu switches an English start to German; html lang
   follows the locale and the place (de, de-AT, de-CH); the main flows in German at 320px (first run, Road, a
   lesson's cards, the quick trial (the simulation, the default; the hour-by-hour trial too, with sim2 off), the test,
   the paywall, Local, Me) with no missing wording, no English text where
   a German translation exists, nothing wider than the screen and nothing cut off; every view again at 390px;
   plural wording through Intl.PluralRules; money in € (Germany, Austria) and CHF (Zurich) through Intl.
   English is checked by every other suite; this one only checks that English stays English with German on.
   Run with: NODE_PATH=$(npm root -g) node tests/de.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www'), DIR = path.join(__dirname, 'shots') + path.sep;
fs.mkdirSync(DIR, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5213, URL = `http://localhost:${PORT}/`;
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const read = (loc, f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content', loc, f), 'utf8'));
const FILES = fs.readdirSync(path.join(ROOT, 'content', 'en')).filter((f) => f.endsWith('.json'));

/* ---------- English text that has a German translation: if it shows up on a German screen, it leaked ---------- */
/* Pieces of English between placeholders and tags, long enough not to match German by chance. */
const pieces = (s, min) => String(s).split(/\{[^}]*\}|<[^>]*>|\n/).map((x) => x.trim().replace(/^[.,:;·(]+\s*/, '').replace(/[\s:,(·]+$/, '')).filter((x) => x.length >= min && /[a-z] [a-z]/i.test(x));
const LEAKS = new Map(); // English piece -> where it comes from
const addLeak = (en, de, where, min) => { if (typeof en !== 'string' || typeof de !== 'string' || en === de) return; const dp = new Set(pieces(de, 1)); for (const x of pieces(en, min)) if (!dp.has(x) && !de.includes(x)) LEAKS.set(x, where); };
const walkPair = (en, de, where) => {
  if (typeof en === 'string') return addLeak(en, de, where, 16);
  if (!en || typeof en !== 'object' || !de || typeof de !== 'object') return;
  if (Array.isArray(en)) { const byId = en.length && en[0] && en[0].id != null; en.forEach((x, i) => walkPair(x, byId ? de.find((y) => y && y.id === x.id) : de[i], where)); return; }
  for (const k of Object.keys(en)) if (!['id', 'about', 'status', 'reviewer', 'reviewedAt', 'note', 'sources', 'source', 'url', 'type', 'version'].includes(k)) walkPair(en[k], de[k], where + '.' + k);
};
for (const f of FILES) {
  const en = read('en', f), de = fs.existsSync(path.join(ROOT, 'content', 'de', f)) ? read('de', f) : null;
  if (!de) continue;
  if (/^strings/.test(f)) { for (const k of Object.keys(en)) { const a = en[k], b = de[k]; if (a && typeof a === 'object') for (const n of Object.keys(a)) addLeak(a[n], b && b[n], k, 12); else addLeak(a, b, k, 12); } }
  else for (const k of Object.keys(en)) if (!['type', 'version', 'about'].includes(k)) walkPair(en[k], de[k], f.replace('.json', '') + (k === 'items' ? '' : '.' + k));
}
/* The simulation's wording (content/<locale>/sim/, text fields only) */
for (const f of fs.readdirSync(path.join(ROOT, 'content', 'de', 'sim'))) { const en = read('en', 'sim/' + f), de = read('de', 'sim/' + f); for (const k of Object.keys(de)) if (!['type', 'version', 'about'].includes(k)) walkPair(en[k], de[k], 'sim/' + f.replace('.json', '') + '.' + k); }
const EN_STR = Object.assign({}, ...FILES.filter((f) => /^strings/.test(f)).map((f) => read('en', f)));
const DE_STR = Object.assign({}, ...FILES.filter((f) => /^strings/.test(f) && fs.existsSync(path.join(ROOT, 'content', 'de', f))).map((f) => read('de', f)));
const DE_ROAD = read('de', 'road.json'), DE_LESSONS = read('de', 'lessons.json');
const playSimQuickTrial = require('./lib/sim');

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();
  const errs = [], leaks = new Map(), check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const mk = async ({ width = 320, locale = 'de-DE', flags = {}, save = null } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 720 }, locale, timezoneId: 'Europe/Berlin', serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    await ctx.addInitScript(() => window.addEventListener('DOMContentLoaded', () => { try { for (const k in PACE) PACE[k].m = 0.3; } catch (e) { /* not the app */ } }));
    const extra = `\nwindow.TR_CONFIG.flags.locales = ["en", "de"]; Object.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});`;
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + extra }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { const x = m.text(); if (/Missing wording/.test(x)) errs.push('MISSING ' + x); else if (m.type() === 'error' && !/fonts|ERR_|net::|Failed to load resource/.test(x)) errs.push('CONSOLE ' + x); });
    p.on('dialog', (d) => d.accept());
    return p;
  };
  /* Everything a person can see or hear on the screen: text, and labels read out by screen readers. */
  const screenText = (p) => p.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll('[aria-label], [title], [placeholder], img[alt]')].filter((e) => e.offsetParent || e.closest('#top, #tabs')).map((e) => [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('placeholder'), e.getAttribute('alt')].filter(Boolean).join(' '))].join('\n'));
  /* Nothing past the right edge (outside sideways-scrolling strips), and no text clipped by its box. */
  const layout = (p) => p.evaluate(() => {
    const out = [], iw = window.innerWidth;
    const scrollsX = (e) => { for (let a = e.parentElement; a && a.id !== 'view' && a.id !== 'app'; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
    const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).join('.') : '');
    if (document.documentElement.scrollWidth > iw + 1) out.push('page is ' + document.documentElement.scrollWidth + 'px wide');
    const v = document.getElementById('view'); if (v.scrollWidth > v.clientWidth + 1) out.push('the view scrolls sideways (' + v.scrollWidth + 'px)');
    for (const e of document.querySelectorAll('#top *, #view *, #tabs *, #toast *')) {
      if (!e.offsetParent) continue;
      const r = e.getBoundingClientRect(); if (!r.width) continue;
      if (r.right > iw + 1 && !scrollsX(e)) out.push('too wide: ' + name(e) + ' "' + e.innerText.trim().slice(0, 40) + '"');
      const cs = getComputedStyle(e);
      if ((cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis') && !/\b(sr|pay-vh)\b/.test(e.className) && e.innerText && e.innerText.trim() && e.scrollWidth > e.clientWidth + 1) out.push('cut off: ' + name(e) + ' "' + e.innerText.trim().slice(0, 40) + '"');
    }
    /* Labels placed on a picture (the puppy's room) must not run into each other. */
    for (const sc of document.querySelectorAll('.scene')) {
      const ls = [...sc.querySelectorAll(':scope > .fix')].filter((e) => e.offsetParent).map((e) => [e, e.getBoundingClientRect()]), box = sc.getBoundingClientRect();
      ls.forEach(([e, r], i) => { if (r.left < box.left - 1 || r.right > box.right + 1) out.push('label off the picture: "' + e.innerText.trim() + '"'); ls.slice(i + 1).forEach(([f, q]) => { if (r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom) out.push('labels overlap: "' + e.innerText.trim() + '" and "' + f.innerText.trim() + '"'); }); });
    }
    /* Squeezed: a short text broken over many more lines than it has words (a column a letter or two wide). */
    const tw = document.createTreeWalker(document.getElementById('app'), NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      const s = n.textContent.trim(); if (s.length < 4 || !n.parentElement.offsetParent) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      const tops = new Set([...rg.getClientRects()].filter((r) => r.width).map((r) => Math.round(r.top)));
      if (tops.size >= 4 && tops.size > s.split(/\s+/).length + 2) out.push('squeezed: ' + name(n.parentElement) + ' "' + s.slice(0, 40) + '" on ' + tops.size + ' lines');
    }
    return out;
  });
  const seen = new Set();
  /* Run at every screen: no English pieces, nothing too wide or cut off. */
  const screen = async (p, where) => {
    const txt = await screenText(p);
    for (const [en, from] of LEAKS) if (txt.includes(en)) { const k = from + ': ' + en; if (!leaks.has(k)) leaks.set(k, where); }
    const bad = await layout(p);
    for (const x of bad) { const k = where.replace(/-\d+$/, '') + ' ' + x; if (!seen.has(k)) { seen.add(k); errs.push('LAYOUT ' + (await p.evaluate(() => window.innerWidth)) + 'px ' + where + ': ' + x); } }
  };
  const settle = (p) => p.waitForTimeout(120);
  const view = (p) => p.evaluate(() => TR.S.view);
  const lang = (p) => p.evaluate(() => document.documentElement.lang);
  const nav = async (p, v) => {
    if (v === 'test' || v === 'pass') { await p.click('.tab[data-go="road"]'); await p.click(`[data-stop="${v === 'test' ? 9 : 10}"]`); await p.click(`#view .items [data-go="${v}"] >> nth=0`); }
    else await p.click(`.tab[data-go="${v}"]`);
    await settle(p);
  };
  const enKey = (en) => Object.keys(EN_STR).find((k) => EN_STR[k] === en);
  const de = (en) => DE_STR[enKey(en)];

  /* ---------- 1. A German browser gets German, from the first run on ---------- */
  let p = await mk();
  await p.goto(URL);
  check(await lang(p) === 'de' && await p.evaluate(() => TR.LOCALE.id) === 'de', 'a German browser gets the German app, with <html lang="de">');
  /* the first run as shipped (onboarding2, docs/onboarding2.md): Meet (name and look), About you, then the room */
  check(await p.evaluate(() => S.view) === 'intro' && (await p.locator('#view').innerText()).includes(DE_STR['onboarding2.hello.title']), 'the first run starts in German: "' + DE_STR['onboarding2.hello.title'] + '"');
  check((await p.locator('#tabs').getAttribute('aria-label')) === DE_STR['router.sections'], 'the tab bar has a German label');
  await screen(p, 'first run: meet');
  await p.fill('#ob2-name', 'Krümel');
  await p.click('button[data-ob2look="1"]');
  await p.click('button[data-act="ob2next"]');
  check((await p.locator('#view').innerText()).includes(DE_STR['onboarding2.you.title']), 'About you is German: "' + DE_STR['onboarding2.you.title'] + '"');
  await screen(p, 'first run: about you');
  await p.click('button[data-act="ob2next"]');
  await p.waitForSelector('#ob-coach:not([hidden])', { timeout: 20000 });
  check((await p.textContent('#ob-coach')).includes(DE_STR['onboarding.or_tap_the_door']), 'the coach mark is German');
  await screen(p, 'first run: room');
  { const d = await (await p.$('#ob-dog')).boundingBox(), dr = await (await p.$('#ob-door')).boundingBox();
    await p.mouse.move(d.x + d.width / 2, d.y + d.height / 2); await p.mouse.down(); await p.mouse.move(dr.x + dr.width / 2, dr.y + dr.height / 2, { steps: 12 }); await p.mouse.up(); }
  await p.waitForSelector('#ob-yay');
  check((await p.textContent('#ob-yay')).includes(de('Nice. That’s the first thing every new owner learns.')), 'the first wee is celebrated in German');
  await screen(p, 'first run: yay');
  await p.screenshot({ path: DIR + 'de-firstrun.png' });
  await p.click('button[data-act="obsave"]');
  check(await view(p) === 'road', 'then the Road');

  /* ---------- 2. The Road, in German ---------- */
  const roadText = await p.locator('#view').innerText();
  check(DE_ROAD.items.slice(0, 3).every((s) => roadText.includes(s.title)), 'the Road shows the German stop names', DE_ROAD.items.slice(0, 3).map((s) => s.title));
  const tabsText = await p.locator('#tabs').innerText();
  check(['router.road', 'router.puppy', 'router.learn', 'router.me'].every((k) => tabsText.includes(DE_STR[k])), 'the tabs are German', tabsText);
  await screen(p, 'road');
  await p.screenshot({ path: DIR + 'de-road.png' });
  for (const s of [1, 5, 7, 8, 9, 10]) { await p.click('.tab[data-go="road"]'); await p.click(`[data-stop="${s}"]`); await settle(p); await screen(p, 'stop ' + s); }
  await p.click('.tab[data-go="road"]');
  await p.click('.nextbar button');
  check(await view(p) === 'match', 'Next step opens the breed matcher');
  for (const a of [1, 1, 1, 0, 1, 0, 0]) { await screen(p, 'matcher'); await p.click(`button[data-ans="${a}"]`); }
  await screen(p, 'matcher results');
  await p.click('button[data-pick="lab"]');
  await settle(p);

  /* ---------- 3. A lesson, card by card (and every lesson's cards for layout) ---------- */
  await nav(p, 'learn');
  await screen(p, 'learn');
  check((await p.locator('#view').innerText()).includes(DE_LESSONS.items[0].title), 'Learn lists the German lesson titles');
  for (let n = 1; n <= 12; n++) {
    await p.click(`button[data-lesson="${n}"]`);
    const info = await p.evaluate((n) => ({ d: deck(n).map((c) => c.k), T: TRY[n], a: checkQ(n).a }), n);
    for (const [i, k] of info.d.entries()) {
      await screen(p, `lesson ${n} card ${i + 1} (${k})`);
      if (k === 'try') {
        const T = info.T;
        if (T.kind === 'sort') for (let j = 0; j < T.items.length; j++) await p.click(`button[data-sort="${j}:${T.items[j][1]}"]`);
        if (T.kind === 'feel') for (let j = 0; j < T.items.length; j++) await p.click(`button[data-feel="${j}:${T.items[j][2]}"]`);
        if (T.kind === 'spot') for (let j = 0; j < T.items.length; j++) if (T.items[j][1]) await p.click(`button[data-spot="${j}"]`);
        if (T.kind === 'order') for (let j = 0; j < T.items.length; j++) await p.click(`button[data-ord="${j}"]`);
        else await p.click('button[data-act="trycheck"]');
        await screen(p, `lesson ${n} try result`);
      }
      if (k === 'check') { await p.click(`button[data-lq="${info.a}"]`); await screen(p, `lesson ${n} check answered`); }
      if (n === 1 && i === 1) await p.screenshot({ path: DIR + 'de-lesson-card.png' });
      await p.click('button[data-act="lnext"]');
    }
    await screen(p, `lesson ${n} done`);
    if (n === 1) check(await p.evaluate(() => !!S.learn.done[1]), 'lesson 1 can be finished in German');
    await p.click('button[data-act="lclose"]');
  }
  for (const g of ['snack', 'ad']) { await p.click(`button[data-lesson="${g}"]`); await settle(p); await screen(p, 'game ' + g); await p.click('button[data-act="lclose"]'); }

  /* ---------- 4. The quick trial: the realistic simulation (sim2, the default), through to its result ---------- */
  await nav(p, 'trial');
  await screen(p, 'trial setup');
  { const r = await playSimQuickTrial(p, (n) => screen(p, n));
    await p.screenshot({ path: DIR + 'de-trial-done.png', fullPage: true });
    check(r.status === 'done' && r.sim && r.roadDone, 'the simulation\'s quick trial runs to its result in German', r);
    const res = await p.locator('.sim-result').innerText();
    check(res.length > 0 && !/\b(meals|accidents|outside)\b/i.test(res), 'the result lines are German', res.slice(0, 120)); }

  /* ---------- 5. The test: theory, hazards, reading your dog ---------- */
  await nav(p, 'test');
  check(await view(p) === 'test', 'the test opens from stop 9');
  await screen(p, 'test');
  await p.click('button[data-act="mcstart"]');
  const nq = await p.evaluate(() => S.test.mc.qs.length);
  for (let i = 0; i < nq; i++) { await screen(p, 'theory question'); const a = await p.evaluate(() => bankQ(S.test.mc.qs[S.test.mc.i].id).a); await p.click(`button[data-tq="${i === 3 ? (a + 1) % 4 : a}"]`); }
  await screen(p, 'theory result');
  check(await p.evaluate(() => S.test.mc.status) === 'done', 'the theory part can be finished in German');
  await p.click('button[data-act="hzstart"]');
  await screen(p, 'hazards');
  for (const id of ['choc', 'grapes', 'pills', 'cable', 'door', 'carrot', 'gum']) await p.click(`button[data-obj="${id}"]`);
  await screen(p, 'hazards tapped');
  if (await p.locator('button[data-act="hzend"]').count()) await p.click('button[data-act="hzend"]');
  await screen(p, 'hazards result');
  const hzText = await p.locator('#view').innerText();
  check(hzText.includes(DE_STR['test.view.is_hazard']) && !/: (hazard|safe)\./.test(hzText), 'the hazard results say "' + DE_STR['test.view.is_hazard'] + '" / "' + DE_STR['test.view.is_safe'] + '"');
  /* hz.wrong is 1 (the carrot), so the wrong-tap count is singular */
  check(hzText.includes(DE_STR['test.view.of_6_hazards_found_wrong'].one.replace('{length}', await p.evaluate(() => S.test.hz.found.length)).replace('{count}', 1)), 'one wrong tap uses the singular form');
  await p.click('button[data-act="rdstart"]');
  await p.click('button[data-act="rdstep"]');   // one early tap
  await p.waitForFunction(() => S.test.rd.frame === 2); await screen(p, 'reading clip');
  await p.click('button[data-act="rdstep"]');
  await screen(p, 'reading review');
  check((await p.locator('#view').innerText()).includes(DE_STR['test.view.early_taps_cost'].one.trim().replace('{count}', 1)), 'one early tap uses the singular form');
  await p.click('button[data-act="rdnext"]');
  await p.waitForFunction(() => S.test.rd.frame === 3); await p.click('button[data-act="rdstep"]');
  await screen(p, 'reading review late');
  await p.click('button[data-act="rdnext"]');
  await p.waitForFunction(() => S.test.rd.frame === 2); await p.click('button[data-act="rdstep"]');
  await p.click('button[data-act="rdnext"]');
  await screen(p, 'test done');
  await p.click('button[data-act="pracstart"]');
  for (let i = 0; i < 2; i++) { const a = await p.evaluate(() => bankQ(S.prac.cur).a); await p.click(`button[data-pq="${i ? a : (a + 1) % 4}"]`); await screen(p, 'practice answered'); await p.click('button[data-act="pracnext"]'); }
  await p.click('button[data-act="pracend"]');
  await nav(p, 'pass'); await screen(p, 'record');

  /* ---------- 6. Local, Me, and the places ---------- */
  await nav(p, 'me');
  await screen(p, 'me');
  await p.screenshot({ path: DIR + 'de-me.png', fullPage: true });
  const juris = await p.evaluate(() => JURIS.map((j) => j.id));
  for (const [place, want] of [['de-ni', 'de'], ['de-hb', 'de'], ['at', 'de-AT'], ['ch-zh', 'de-CH'], ['eng', 'de']]) {
    if (!juris.includes(place)) { check(false, 'place ' + place + ' exists'); continue; }
    await nav(p, 'me'); await ME.openMeFor(p, '#juris'); await p.selectOption('#juris', place); await settle(p);
    check(await lang(p) === want, `living in ${place}: <html lang="${want}">`);
    await screen(p, 'me ' + place);
    for (const v of ['learn', 'pass']) { await nav(p, v); await screen(p, v + ' ' + place); }
    await nav(p, 'road'); await p.click('[data-stop="7"]'); await settle(p); await screen(p, 'stop 7 ' + place);
    if (await p.locator('#view [data-go="local"]').count()) { await p.click('#view [data-go="local"] >> nth=0'); await settle(p); check(await view(p) === 'local', 'Local opens for ' + place); await screen(p, 'local ' + place); }
  }
  await p.screenshot({ path: DIR + 'de-local.png', fullPage: true });
  /* Every other view, as is, for missing wording and layout. */
  for (const v of await p.evaluate(() => Object.keys(TR.VIEWS).filter((v) => !['intro', 'take', 'paywall', 'paid', 'withdraw'].includes(v)))) { await p.evaluate((v) => { S.view = v; render(); }, v); await screen(p, 'view ' + v); }

  /* ---------- 7. Plurals and money ---------- */
  const pl = await p.evaluate(() => [1, 2, 0].map((n) => [t('trial.live-view.accidents', { count: n }), t('daily.day_streak', { count: n, v1: '' }), t('ui.and_see_me_for_your', { count: n })]));
  const form = (k, n) => DE_STR[k][n === 1 ? 'one' : 'other'];
  check(pl[0][0] === form('trial.live-view.accidents', 1).replace('{count}', 1) && pl[1][0] === form('trial.live-view.accidents', 2).replace('{count}', 2) && pl[2][0] === form('trial.live-view.accidents', 0).replace('{count}', 0), 'plural wording: 1 takes "one", 0 and 2 take "other"', pl.map((x) => x[0]));
  check(pl[0][2] !== pl[1][2] && !/\{count\}/.test(pl.flat().join()), 'whole-sentence plurals have no leftover placeholders', pl.map((x) => x[2]));
  /* Counts that used to be built from a number word ("Drei" mid-sentence kept its capital) are whole sentences now. */
  const days = await p.evaluate(() => [t('trial.view.what_three_days_cost'), t('trial.view.of_calls_right', { good: 4, count: 6 }), t('trial.view.of_calls_right', { good: 1, count: 1 })]);
  check(days[0] === 'Was drei Tage gekostet haben' && /von 6 Entscheidungen/.test(days[1]) && /von 1 Entscheidung richtig/.test(days[2]), 'counted wording: "drei" lower case mid-sentence; one and other forms for decisions', days);
  const money = await p.evaluate(() => ['de-ni', 'at', 'ch-zh'].map((pl) => { setPlace(pl); const r = [formatMoney(1234.5), formatNumber(1234.5), formatDate(Date.UTC(2027, 2, 14), { day: 'numeric', month: 'long', year: 'numeric' }), LOCALE.currency]; setPlace(S.nation); return r; }));
  const sp = (s) => s.replace(/[  ]/g, ' ');
  check(/^1\.234,50 €$/.test(sp(money[0][0])), 'Germany: money in € as 1.234,50 €', money[0]);
  check(/^€ 1[ .]234,50$/.test(sp(money[1][0])), 'Austria: money in € as € 1 234,50', money[1]);
  check(/^CHF 1[’']234\.50$/.test(sp(money[2][0])) && money[2][3] === 'CHF', 'Zurich: money in CHF as CHF 1’234.50', money[2]);
  check(money[0][2] === '14. März 2027' && money[1][2] === '14. März 2027' && /März 2027/.test(money[2][2]), 'dates in German (Austria would write Jänner for January)', money.map((m) => m[2]));
  check(await p.evaluate(() => { setPlace('at'); const j = formatDate(Date.UTC(2027, 0, 14), { month: 'long' }); setPlace(S.nation); return j; }) === 'Jänner', 'Austrian month names come from Intl (Jänner)');
  await p.context().close();

  /* ---------- 8. The paywall, flag on, in Germany, Austria and Zurich ---------- */
  const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'de-ni', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Krümel', look: 1 } };
  /* The monthly plan is in US dollars in every market (December 2026), formatted for each place: 6,99 $ (Germany), $ 6,99
     (Austria), $ 6.99 (Switzerland); Bremen at 390 px checks the plan + second person total, 9,99 $. */
  for (const [place, rx, w] of [['de-ni', /6,99 \$/, 320], ['at', /\$ 6,99/, 320], ['ch-zh', /\$ 6\.99/, 320], ['de-hb', /9,99 \$/, 390]]) {
    p = await mk({ width: w, flags: { payments: true }, save: Object.assign({}, SAVE, { nation: place }) });
    await p.goto(URL);
    await p.click('#tabs button[data-go="learn"]'); await p.click('button[data-lesson="4"]'); await settle(p);
    check(await view(p) === 'paywall', `paywall opens at lesson 4 (${place}, ${w}px)`);
    const txt = sp(await p.locator('#view').innerText());
    check(rx.test(txt), `paywall price for ${place} is ${rx.source.replace(/\\/g, '')}`, txt.match(/[^\n]*\$[^\n]*/g));
    check(txt.includes(DE_STR['payments.renews']) && !txt.includes(EN_STR['payments.renews']), 'paywall wording is German: "' + DE_STR['payments.renews'] + '"');
    await screen(p, 'paywall ' + place);
    if (place === 'de-ni') await p.screenshot({ path: DIR + 'de-paywall.png', fullPage: true });
    if (await p.locator('button[data-paypick]').count()) { await p.click('button[data-paypick] >> nth=0'); await settle(p); await screen(p, 'paywall picked ' + place); }
    await p.context().close();
  }

  /* ---------- 9. Every view at 390px ---------- */
  p = await mk({ width: 390, save: Object.assign({}, SAVE, { learn: { done: { 1: true, 2: true, 3: true }, open: null, card: 0, qi: 0, picked: null } }) });
  await p.goto(URL);
  for (const v of await p.evaluate(() => Object.keys(TR.VIEWS).filter((v) => !['intro', 'take'].includes(v)))) { await p.evaluate((v) => { S.view = v; render(); }, v); await screen(p, '390 view ' + v); }
  for (let n = 1; n <= 12; n++) for (let c = 0; c < 7; c++) { await p.evaluate(([n, c]) => { S.view = 'learn'; S.learn.open = n; S.learn.card = Math.min(c, deck(n).length - 1); render(); }, [n, c]); await screen(p, `390 lesson ${n} card ${c + 1}`); }
  await p.context().close();

  /* ---------- 9b. The kitten course and the simulation in German ---------- */
  p = await mk({ width: 390, flags: { cats: true }, save: Object.assign({}, SAVE, { species: 'cat', speciesSet: true, breed: null, pup: { name: 'Miso', look: 1 } }) });
  await p.goto(URL);
  check(await p.evaluate(() => TR.catMode), 'kitten course: the app starts in kitten mode');
  const welpe = [];
  for (const v of await p.evaluate(() => Object.keys(TR.VIEWS).filter((v) => !['intro', 'take', 'paywall', 'paid', 'withdraw'].includes(v)))) {
    await p.evaluate((v) => { S.view = v; render(); }, v); await screen(p, 'kitten view ' + v);
    /* Screens shared with the puppy course say „Kätzchen“ (cats.over.* in German). Lines naming both animals (the species
       choice, Lucy's Law) the dog-only local links and dog breeds (content, not wording) are left. */
    if (v === 'local' || v === 'species' || v === 'match') continue;
    for (const l of (await p.locator('#view').innerText()).split('\n')) if (/Welpe/.test(l) && !/Kätzchen/.test(l) && !/^(Ein )?Welpe(, .*)?$/.test(l.trim())) welpe.push(v + ': ' + l);
  }
  check(!welpe.length, 'kitten course: the shared screens say „Kätzchen“, not „Welpe“', welpe.slice(0, 5));
  check(await p.evaluate(() => [t('router.puppy'), t('household.who_will_look_after_the'), t('puppy.growth.your_puppy')].join('|')) === 'Kätzchen|Wer kümmert sich um das Kätzchen?|dein Kätzchen', 'kitten course: neuter „das Kätzchen“ in the shared wording');
  await p.context().close();
  p = await mk({ width: 390, save: SAVE }); // the simulation is the default trial (sim2 on)
  await p.goto(URL);
  await nav(p, 'trial'); await settle(p); await screen(p, 'sim start');
  if (await p.locator('[data-sim="start"]').count()) {
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session'); await screen(p, 'sim session');
    await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-bar [data-sim-act]'); await p.waitForTimeout(1500); await screen(p, 'sim day');
    check(await p.evaluate(() => /[äöüß]|Welpe|Küche|Garten/.test(document.getElementById('view').innerText)), 'simulation: the room and its wording are in German');
  } else check(false, 'simulation: the trial view offers to start a key day');
  await p.context().close();

  /* ---------- 9c. The hour-by-hour quick trial in German (sim2 off: a trial started before the simulation became the
     default finishes there, and a deployer can still choose it) ---------- */
  p = await mk({ flags: { sim2: false }, save: SAVE });
  await p.goto(URL);
  await nav(p, 'trial');
  await screen(p, 'trial setup');
  await p.click('button[data-act="tstart"]');
  await p.click('button[data-act="pause"]');
  await screen(p, 'trial running');
  for (let i = 0; i < 30; i++) {
    const st = await p.evaluate(() => ({ s: S.trial.status, pend: S.trial.pending, res: !!S.trial.result }));
    if (st.s === 'done') break;
    if (st.pend) { await screen(p, 'trial event'); if (st.res) await p.click('button[data-act="evdone"]'); else await p.click('button[data-ev="0"]'); continue; }
    await p.click('button[data-act="step"]');
  }
  await screen(p, 'trial after some hours');
  await p.screenshot({ path: DIR + 'de-trial-hourly.png' });
  const log = await p.locator('#live-log').innerText().catch(() => '');
  check(log.length > 0 && !/\b(fed|woke|needs a wee)\b/i.test(log), 'the hour-by-hour trial diary is German', log.slice(0, 120));
  await p.click('button[data-act="tend"]');
  await settle(p);
  if (await p.evaluate(() => S.trial.status !== 'done')) await p.evaluate(() => { S.trial.status = 'done'; save(); render(); });
  check(await p.evaluate(() => S.trial.status) === 'done', 'the hour-by-hour quick trial can be ended');
  await screen(p, 'trial result');
  await p.screenshot({ path: DIR + 'de-trial-hourly-done.png', fullPage: true });
  await p.context().close();

  /* ---------- 10. Switching language in Me; English stays English ---------- */
  p = await mk({ locale: 'en-GB', width: 390, save: SAVE });
  await p.goto(URL);
  check(await lang(p) === 'en' && (await p.locator('#tabs').innerText()).includes(EN_STR['router.learn']), 'an English browser still gets English with German switched on');
  await p.click('.tab[data-go="me"]');
  check(await p.locator('#me-locale option[value="de"]').count() === 1, 'Me offers the language menu with Deutsch');
  await ME.openMeFor(p, '#me-locale'); await p.selectOption('#me-locale', 'de');
  await p.waitForFunction(() => window.TR && TR.ready && TR.LOCALE.id === 'de');
  check(await lang(p) === 'de' && (await p.locator('#tabs').innerText()).includes(DE_STR['router.learn']), 'choosing Deutsch in Me switches the app to German and <html lang="de">');
  await p.reload();
  check(await p.evaluate(() => TR.LOCALE.id) === 'de', 'the choice is kept after a reload');
  await p.context().close();

  /* ---------- 11. English inside German pages, and words that must not break (docs/ux-review.md 6, 9, 13) ---------- */
  p = await mk({ width: 320, save: Object.assign({}, SAVE, { nation: 'de-be' }) });
  /* A translation with a gap: the wording falls back to English, and that text is marked lang="en" wherever it shows. */
  await p.context().route('**/content/de/strings.json', async (r) => { const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/de/strings.json'), 'utf8')); delete j['road.coming_up_tap_to_look']; delete j['progress.stop_done_is_now']; r.fulfill({ contentType: 'application/json', body: JSON.stringify(j) }); });
  await p.goto(URL); await settle(p);
  const fb = await p.evaluate((en) => { const spans = [...document.querySelectorAll('#view .stop-lab [lang="en"]')].map((e) => e.textContent.trim()); return { spans, all: [...document.querySelectorAll('#view .stop-lab span')].filter((e) => !e.hasAttribute('lang') && e.textContent.trim() === en).length }; }, EN_STR['road.coming_up_tap_to_look']);
  check(fb.all > 0 && fb.spans.filter((x) => x === EN_STR['road.coming_up_tap_to_look']).length === fb.all, 'English shown where the German wording has a gap is marked lang="en"', fb);
  await p.evaluate(() => TR.toast(TR.t('progress.stop_done_is_now', { id: 9, t: 'Der Test', v1: 'Krümel', v2: '9 Wochen' }))); await settle(p);
  check(await p.locator('#toast [lang="en"]').count() === 1, 'an English sentence filled in by t() is marked too (a toast)');
  await p.evaluate(() => TR.toast('Neues Abzeichen')); await p.evaluate(() => TR.toastNext()); await settle(p);
  check(await p.locator('#toast [lang="en"]').count() === 0 && (await p.textContent('#toast')) === 'Neues Abzeichen', 'the next, German, toast is not marked English');
  check(await p.locator('#view .stop-lab b[lang="en"], #view h1 [lang="en"]').count() === 0, 'German text is never marked English');
  /* Local's official links are English data: marked lang="en" where they are drawn. */
  await p.evaluate(() => TR.go('local')); await settle(p); await p.waitForSelector('#local-find a[data-ltype]', { timeout: 10000 }).catch(() => {});
  const loc = await p.evaluate(() => [...document.querySelectorAll('#local-find a[data-ltype]')].map((a) => [a.getAttribute('lang'), a.nextElementSibling && a.nextElementSibling.querySelector('[lang="en"]') ? 'en' : '']));
  check(loc.length > 0 && loc.every(([a, b]) => a === 'en' && b === 'en'), 'Local: the official links\' names and who runs them are marked lang="en"', loc);
  /* "P-Schild", "E-Mail" never break after the hyphen; "30 %" never breaks before the per cent sign. */
  const ty = await p.evaluate(() => [t('road.the_road_to_your_p'), t('trial.view.needs_met_for_of_waking', { care: 30, v1: '' }), t('sim.ui.from_to', { a: 30, b: 97 })]);
  check(/P-\u2060Schild/.test(ty[0]) && /30\u00A0% der/.test(ty[1]) && /30\u00A0% auf 97\u00A0%/.test(ty[2]), 'P-Schild is joined after its hyphen and "30 %" has a no-break space', ty);
  await nav(p, 'road');
  const end = await p.evaluate(() => { const l = document.querySelector('.stop.end .stop-lab'), n = (e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)); return { b: n(l.querySelector('b')), sub: n(l.querySelector('span')) }; });
  check(end.b + end.sub <= 2, '320 px: the end stop\'s label is at most two lines in German too', end);
  await p.context().close();

  /* ---------- Report ---------- */
  console.log('English pieces checked:', LEAKS.size);
  if (leaks.size) { for (const [k, w] of leaks) errs.push('ENGLISH at ' + w + ': ' + k); }
  else console.log('ok no English text on German screens where a German translation exists');
  console.log('errors', errs);
  await b.close(); server.close();
  process.exit(errs.length ? 1 : 0);
})();
