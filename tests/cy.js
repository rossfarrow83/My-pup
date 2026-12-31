/* Welsh (cy): the wording and content files are complete and well formed, Welsh is chosen from the browser
   language or the picker in Me, html lang is "cy", the main flows (with the simulation, the default trial; the
   hour-by-hour trial too, with sim2 off) run in Welsh at 320 px and 390 px without
   overflow or missing wording, plural forms follow Intl.PluralRules("cy") (zero, one, two, few, many, other),
   and English left on screen is reported (known leaks are listed in docs/i18n/welsh.md; a new one fails).
   "cy" is switched on only here, by serving config.js with flags.locales ["en", "cy"]; www/config.js is untouched.
   Run with: NODE_PATH=$(npm root -g) node tests/cy.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www'), DIR = path.join(__dirname, 'shots') + path.sep;
const EN = path.join(ROOT, 'content', 'en'), CY = path.join(ROOT, 'content', 'cy');
fs.mkdirSync(DIR, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let URL = ''; // a free port, chosen when the server starts (other test files use fixed ports)
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8') + '\nwindow.TR_CONFIG.flags.locales = ["en", "cy"];';
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const playSimQuickTrial = require('./lib/sim');
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };

/* ---------- 1. Files: every wording key and content file, placeholders, plural forms, review status ---------- */
const PH = (s) => [...new Set(String(s).match(/\{\w+\}/g) || [])].sort().join(',');
const forms = (v) => (v && typeof v === 'object' ? Object.values(v) : [v]);
/* Plural wording: every form may show {count} (the Welsh "one" form often does where the English does not) */
const PHK = (v) => (v && typeof v === 'object' ? PH(forms(v).join(' ').replace(/\{count\}/g, '')) : PH(v));
const BRAND = read(path.join(ROOT, 'brand.json')).name;
const fillIn = (text, vars) => String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
const CY_PLURAL = ['zero', 'one', 'two', 'few', 'many', 'other'];
/* Every wording file is translated (the accessibility wording, strings-a11y.json, as a draft too) */
for (const f of fs.readdirSync(EN).filter((n) => /^strings.*\.json$/.test(n))) {
  const en = read(path.join(EN, f)), cy = fs.existsSync(path.join(CY, f)) ? read(path.join(CY, f)) : {};
  const missing = Object.keys(en).filter((k) => !(k in cy)), extra = Object.keys(cy).filter((k) => !(k in en));
  check(!missing.length && !extra.length, `cy/${f}: all ${Object.keys(en).length} keys translated, none extra`, { missing, extra });
  const ph = Object.keys(en).filter((k) => k in cy && PHK(en[k]) !== PHK(cy[k]));
  check(!ph.length, `cy/${f}: placeholders match the English`, ph);
  const plural = Object.keys(en).filter((k) => en[k] && typeof en[k] === 'object');
  const badPlural = plural.filter((k) => !cy[k] || typeof cy[k] !== 'object' || CY_PLURAL.some((c) => typeof cy[k][c] !== 'string'));
  check(!badPlural.length, `cy/${f}: ${plural.length} plural keys have all six Welsh forms (zero, one, two, few, many, other)`, badPlural);
  const same = Object.keys(en).filter((k) => typeof en[k] === 'string' && cy[k] === en[k] && /[a-z]{3,} [a-z]{3,}/i.test(en[k]));
  console.log(`   cy/${f}: ${same.length} values identical to the English`, same.slice(0, 20));
}
const enFiles = fs.readdirSync(EN).filter((n) => n.endsWith('.json')), cyFiles = fs.readdirSync(CY).filter((n) => n.endsWith('.json'));
// English-only content files, on purpose (none since December 2026: the marketing website's wording, site.json, has a
// Welsh draft, docs/i18n/translation-gaps.md). Put a file here only while its Welsh copy is still to be written.
const EN_ONLY = [];
const needCy = enFiles.filter((n) => !EN_ONLY.includes(n));
check(needCy.every((n) => cyFiles.includes(n)), 'every English content file has a Welsh file' + (EN_ONLY.length ? ' (except the English-only ' + EN_ONLY.join(', ') + ')' : ''), needCy.filter((n) => !cyFiles.includes(n)));
check(EN_ONLY.every((n) => !cyFiles.includes(n)), 'no English-only file has a Welsh copy yet (if one does, take it off EN_ONLY)', EN_ONLY.filter((n) => cyFiles.includes(n)));
check(read(path.join(CY, 'meta.json')).id === 'cy' && read(path.join(CY, 'meta.json')).intl === 'cy-GB', 'meta.json: id cy, intl cy-GB');
{ const notDraft = [];
  const walk = (o, where) => { if (Array.isArray(o)) o.forEach((x) => walk(x, where)); else if (o && typeof o === 'object') { if ('status' in o && o.status !== 'draft') notDraft.push(where + ':' + o.id); for (const v of Object.values(o)) walk(v, where); } };
  for (const n of cyFiles) walk(read(path.join(CY, n)), n);
  check(!notDraft.length, 'every Welsh item is a draft waiting for a native speaker', notDraft.slice(0, 10)); }

/* ---------- English on screen ---------- */
/* Proper names and codes that stay in English, removed before looking for English */
const KEEP = ['Pawprentice', 'Puppy Pawprentice', 'Kennel Club', 'The Puppy Contract', 'Puppy Contract', 'Animal Behaviour and Training Council', 'Battersea', 'Action Fraud', 'PDSA', 'Dogs Trust', 'Blue Cross', 'RSPCA', 'Labrador Retriever', 'Cockapoo', 'Border Collie', 'Cavalier King Charles Spaniel', 'XL Bully', 'Stripe', 'Apple Pay', 'Google Pay', 'App Store', 'Google Play', 'PostHog', 'Supabase', 'Cymraeg', 'English', 'Deutsch', 'Ie!'];
const STOP = new Set(['the', 'and', 'you', 'your', 'with', 'of', 'to', 'is', 'are', 'for', 'this', 'that', 'it', 'was', 'were', 'has', 'have', 'not', 'or', 'from', 'will', 'can', 'at', 'by', 'what', 'when', 'how', 'they', 'their', 'we', 'our', 'my', 'next', 'done', 'puppy', 'dog', 'day', 'days', 'stop', 'stops', 'points', 'tap', 'taps', 'thing', 'things', 'line', 'lines', 'seven', 'three', 'relaxed', 'asleep', 'feed', 'play', 'training', 'learner', 'owner', 'plate', 'passed']);
const englishIn = (s) => { let t = ' ' + s + ' '; for (const k of KEEP) t = t.split(k).join(' '); const w = t.toLowerCase().match(/[a-z’'-]+/g) || []; const hits = w.filter((x) => STOP.has(x)); return hits.length >= 2 || (w.length <= 2 && hits.length === 1) ? hits : null; };
/* English that is known to show in Welsh until the code gives it a key (docs/i18n/welsh.md, "Still in English") */
const KNOWN = [/Live with the dog before you get the dog/];
/* The local links (www/data/local-links.json) and partner list are one English file for every language for now */
const DATA_EN = [];
for (const f of ['local-links.json', 'partners.json']) { const fp = path.join(ROOT, 'data', f); if (!fs.existsSync(fp)) continue; (function walk(o) { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') Object.entries(o).forEach(([k, v]) => (typeof v === 'string' ? ['name', 'by', 'note', 'how_checked', 'description', 'summary'].includes(k) && v.length > 8 && DATA_EN.push(v) : walk(v))); })(read(fp)); }
/* Generated codes (household, backer and invite codes such as "TR-YSDI-47IT") are random letters, not wording: a run
   could otherwise fail whenever the letters happened to read as English. */
const CODE = /^[A-Z]{2,4}(-[A-Z0-9]{4}){1,4}$/;
const isKnown = (s) => CODE.test(s.trim()) || KNOWN.some((re) => re.test(s)) || DATA_EN.some((d) => s.includes(d.slice(0, 40)));
const leaks = new Map();
async function audit(p, label) {
  const r = await p.evaluate(() => {
    const W = window.innerWidth, out = [], seen = new Set();
    const vis = (e) => { const s = getComputedStyle(e); return s.display !== 'none' && s.visibility !== 'hidden' && (e.offsetParent !== null || s.position === 'fixed'); };
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) { const s = n.nodeValue.replace(/\s+/g, ' ').trim(); if (s && n.parentElement && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(n.parentElement.tagName) && vis(n.parentElement) && !seen.has(s)) { seen.add(s); out.push(s); } }
    for (const e of document.querySelectorAll('[aria-label],[placeholder],[title],[alt]')) for (const a of ['aria-label', 'placeholder', 'title', 'alt']) { const s = (e.getAttribute(a) || '').trim(); if (s && !seen.has(s)) { seen.add(s); out.push(s); } }
    /* Past the right edge and not clipped by a parent (the other dog waiting off-street is clipped on purpose); the
       floating +points effect (.fx) lasts a second and is as long in English */
    const clipped = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const s = getComputedStyle(a); if (s.overflowX !== 'visible' && a.getBoundingClientRect().right <= W + 1) return true; } return false; };
    const over = [...document.querySelectorAll('#app *, #view *, #tabs *, #top *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.right > W + 1 && vis(e) && !e.closest('.fx') && !clipped(e); }).slice(0, 3).map((e) => e.tagName + '.' + e.className + ': ' + (e.textContent || '').trim().slice(0, 50));
    return { over, wide: document.documentElement.scrollWidth > W + 1, text: out, lang: document.documentElement.lang };
  });
  if (r.wide || r.over.length) errs.push(`OVERFLOW ${label}: ${JSON.stringify(r.over)}`);
  for (const s of r.text) { const hits = englishIn(s); if (hits && !leaks.has(s)) leaks.set(s, label); }
  return r;
}

/* ---------- 2. In the app ---------- */
(async () => {
  await new Promise((r) => server.listen(0, r)); URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const missingWording = new Set();
  const mk = async (opts, save, extra) => {
    const ctx = await b.newContext(Object.assign({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/London', locale: 'cy-GB' }, opts || {}));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + (extra || '') }));
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    await p.addInitScript(() => window.addEventListener('DOMContentLoaded', () => { try { for (const k in PACE) PACE[k].m = 0.3; } catch (e) { /* not the app */ } }));
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (/Missing wording/.test(m.text())) missingWording.add(m.text()); else if (m.type() === 'error' && !/fonts|ERR_|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    return p;
  };

  /* Plural rules: Welsh has six categories, and the app's plural keys use them. With the meetups flag on, so the prep
     circles' wording (strings-circles.json, loaded with them) is checked too. */
  { const p = await mk(null, null, '\nwindow.TR_CONFIG.flags.meetups = true;');
    await p.goto(URL);
    const cats = await p.evaluate(() => { const r = new Intl.PluralRules('cy'); return Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7, 10, 11, 20, 100].map((n) => [n, r.select(n)])); });
    check(cats[0] === 'zero' && cats[1] === 'one' && cats[2] === 'two' && cats[3] === 'few' && cats[6] === 'many' && cats[7] === 'other' && cats[4] === 'other' && cats[11] === 'other', 'Intl.PluralRules("cy"): 0 zero, 1 one, 2 two, 3 few, 6 many, 4, 7, 11 other', cats);
    const cy = Object.assign({}, read(path.join(CY, 'strings.json')), read(path.join(CY, 'strings-circles.json')));
    const keys = Object.entries(cy).filter(([, v]) => v && typeof v === 'object').map(([k]) => k);
    const out = await p.evaluate((keys) => { const r = new Intl.PluralRules('cy'), o = {}; for (const k of keys) o[k] = [0, 1, 2, 3, 6, 7, 11].map((n) => [n, r.select(n), window.TRI18n.t(k, { count: n, who: 'Sam', length: 4, i: 'Sam', v1: '' })]); return o; }, keys);
    const bad = [];
    for (const k of keys) for (const [n, cat, s] of out[k]) {
      const want = fillIn(cy[k][cat], { count: n, who: 'Sam', length: 4, i: 'Sam', v1: '', brand: BRAND });
      if (s !== want || /\{count\}/.test(s)) bad.push([k, n, cat, s]);
    }
    if (keys.length) { console.log('   plural samples:'); for (const k of keys.slice(0, 4)) console.log('   ', k, JSON.stringify(out[k].map(([n, , s]) => n + ': ' + s))); }
    check(!bad.length, `${keys.length} plural keys pick the Welsh form for 0, 1, 2, 3, 6, 7 and 11`, bad.slice(0, 5));
    /* Counts that were numbers in a fixed sentence: the noun now mutates after 2 (munud > funud, diwrnod > ddiwrnod),
       3 and 6 (penderfyniad > phenderfyniad), and the countdowns follow the minutes (welsh.md). */
    const counted = await p.evaluate(() => ({ min2: TRI18n.t('trial.live-view.min', { count: 2 }), min20: TRI18n.t('trial.live-view.min', { count: 20 }), left: TR.left(150000), leftH: TR.left(2 * 3600000 + 2 * 60000), calls6: TRI18n.t('trial.view.of_calls_right', { good: 4, count: 6 }), calls2: TRI18n.t('trial.view.of_calls_right', { good: 1, count: 2 }), sits3: TRI18n.t('games.sit.training_of_sits_marked_on', { hits: 2, count: 3 }), circle: TRI18n.t('circles.min_up_to_people', { v1: 'Dydd Sadwrn', count: 2, venue: 'Parc', area: 'Caerdydd', max_people: 6 }), three: TRI18n.t('trial.view.three_days_with_a_puppy', { name: 'Labrador' }) }));
    check(counted.min2 === '2 funud' && counted.min20 === '20 munud' && counted.left === '2 funud 30 eiliad' && counted.leftH === '2 awr 02 funud', 'Welsh counts: minutes mutate after 2, in the schedule and the countdowns', counted);
    check(/4 o 6 phenderfyniad/.test(counted.calls6) && /1 o 2 benderfyniad/.test(counted.calls2) && /2 o 3 gwaith/.test(counted.sits3) && /2 funud/.test(counted.circle) && counted.three === 'Tri diwrnod yng nghwmni ci bach Labrador', 'Welsh counts: decisions, sits, circles and the trial\'s days read as whole Welsh phrases', counted);
    await p.context().close(); }

  /* Language: a Welsh browser gets Welsh on first visit, with html lang="cy"; the picker in Me switches both ways */
  { const p = await mk({ locale: 'cy-GB' });
    await p.goto(URL);
    const r = await audit(p, 'first run 390');
    check(r.lang === 'cy', 'html lang is "cy"', r.lang);
    /* the first run as shipped (onboarding2, docs/onboarding2.md) starts with Meet */
    const meet = read(path.join(CY, 'strings-onboarding2.json'))['onboarding2.hello.title'];
    check(await p.evaluate(() => TR.S.view === 'intro') && (await p.textContent('#view')).replace(/\u2060/g, '').includes(meet), `a Welsh browser starts the first run in Welsh ("${meet}")`);
    await p.context().close(); }
  { const p = await mk({ locale: 'en-GB' });
    await p.goto(URL);
    check(await p.evaluate(() => document.documentElement.lang) === 'en', 'an English browser still gets English');
    await p.click('button[data-act="obskip"]');
    await p.click('.tab[data-go="me"]');
    check(await p.locator('#me-locale option[value="cy"]').count() === 1, 'Me lists Cymraeg in the language picker');
    await ME.openMeFor(p, '#me-locale'); await Promise.all([p.waitForNavigation(), p.selectOption('#me-locale', 'cy')]);
    await p.waitForFunction(() => window.TR && TR.ready);
    check(await p.evaluate(() => document.documentElement.lang) === 'cy' && await p.locator('.tab[data-go="road"]').innerText().then((s) => /Ffordd/.test(s)), 'choosing Cymraeg reloads in Welsh, with lang="cy" and the Road tab "Y Ffordd"');
    await ME.openMeFor(p, '#me-locale'); await Promise.all([p.waitForNavigation(), p.selectOption('#me-locale', 'en')]);
    await p.waitForFunction(() => window.TR && TR.ready);
    check(await p.evaluate(() => document.documentElement.lang) === 'en', 'and back to English');
    await p.context().close(); }

  /* The main flows in Welsh, at both widths */
  for (const W of [320, 390]) {
    const p = await mk({ viewport: { width: W, height: 740 } });
    const nav = async (v) => {
      if (v === 'test' || v === 'pass') { await p.click('.tab[data-go="road"]'); await p.click(`[data-stop="${v === 'test' ? 9 : 10}"]`); await p.click(`#view .items [data-go="${v}"] >> nth=0`); }
      else await p.click(`.tab[data-go="${v}"]`);
    };
    const at = (label) => audit(p, `${label} ${W}`);
    await p.goto(URL);
    // first run as shipped (onboarding2): Meet (name and look), About you, then drag the puppy to the door
    await at('first run');
    await p.fill('#ob2-name', 'Bisged'); await p.click('button[data-ob2look="1"]'); await p.click('button[data-act="ob2next"]');
    await at('first run about you');
    await p.click('button[data-act="ob2next"]');
    await p.waitForSelector('#ob-coach:not([hidden])', { timeout: 20000 }); await at('first run coach');
    { const d = await (await p.$('#ob-dog')).boundingBox(), dr = await (await p.$('#ob-door')).boundingBox();
      await p.mouse.move(d.x + d.width / 2, d.y + d.height / 2); await p.mouse.down(); await p.mouse.move(dr.x + dr.width / 2, dr.y + dr.height / 2, { steps: 12 }); await p.mouse.up(); }
    await p.waitForSelector('#ob-yay'); await at('first run done');
    await p.click('button[data-act="obsave"]').catch(() => {});
    if (await p.evaluate(() => TR.S.view === 'intro')) await p.click('button[data-act="obskip"]').catch(() => {});
    await p.evaluate(() => { location.hash = 'road'; }); await p.waitForFunction(() => TR.S.view === 'road');
    check(await p.evaluate(() => document.documentElement.lang) === 'cy', `${W} px: lang stays "cy" after the first run`);
    await at('road');
    await nav('me'); await ME.openMeFor(p, '#juris'); await p.selectOption('#juris', 'wal'); await at('me');
    await nav('road');
    { const a = await p.evaluate(() => bankQ(S.daily.q).a); await p.click(`button[data-daily="${a}"]`); await at('daily'); }
    for (let s = 1; s <= 10; s++) { await nav('road'); await p.click(`[data-stop="${s}"]`); await at('stop ' + s); }
    await nav('puppy').catch(() => {}); await at('puppy');
    // breed matcher
    await nav('road'); await p.click('[data-stop="1"]'); await p.click('button[data-go="match"]');
    for (const a of [1, 1, 1, 0, 1, 0, 0]) await p.click(`button[data-ans="${a}"]`);
    await at('matcher results');
    await p.click('button[data-pick="cockapoo"]');
    // the quick trial: the realistic simulation (sim2, the default), to its result; the hour-by-hour trial is below, with sim2 off
    { const r = await playSimQuickTrial(p, at);
      check(r.status === 'done' && r.sim && r.roadDone, `${W} px: the simulation's quick trial runs to its result in Welsh`, r);
      await p.screenshot({ path: `${DIR}cy-trial-done-${W}.png` }); }
    // lessons: every card of lesson 1, 3 and 7, then the snack and advert games
    await nav('learn'); await at('learn');
    for (const n of [1, 3, 7]) {
      await p.click(`button[data-lesson="${n}"]`);
      const info = await p.evaluate((n) => ({ d: deck(n).map((c) => c.k), T: TRY[n], a: checkQ(n).a }), n);
      for (const k of info.d) {
        await at(`lesson ${n} ${k}`);
        if (k === 'try') {
          const T = info.T;
          if (T.kind === 'sort') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-sort="${i}:${T.items[i][1]}"]`);
          if (T.kind === 'feel') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-feel="${i}:${T.items[i][2]}"]`);
          if (T.kind === 'spot') for (let i = 0; i < T.items.length; i++) if (T.items[i][1]) await p.click(`button[data-spot="${i}"]`);
          if (T.kind === 'order') for (let i = 0; i < T.items.length; i++) await p.click(`button[data-ord="${i}"]`);
          else await p.click('button[data-act="trycheck"]');
          await at(`lesson ${n} try checked`);
        }
        if (k === 'check') { await p.click(`button[data-lq="${info.a}"]`); await at(`lesson ${n} check answered`); }
        await p.click('button[data-act="lnext"]');
      }
      check(await p.evaluate((n) => !!S.learn.done[n], n), `${W} px: lesson ${n} done in Welsh`);
      await at(`lesson ${n} end`); await p.click('button[data-act="lclose"]');
    }
    await p.click('button[data-lesson="snack"]'); await at('snack');
    for (let i = 0; i < 10; i++) { const safe = await p.evaluate(() => SNACKS[S.snack.order[S.snack.i]].safe); await p.click(`button[data-snack="${i === 4 ? (safe ? 0 : 1) : (safe ? 1 : 0)}"]`); await at('snack answer'); await p.click('button[data-act="snacknext"]'); }
    await at('snack end'); await p.click('button[data-act="lclose"]');
    await p.click('button[data-lesson="ad"]'); await at('advert');
    for (const i of [0, 1, 2, 3, 4]) await p.click(`button[data-adline="${i}"]`);
    await p.click('button[data-act="adcheck"]'); await at('advert checked'); await p.click('button[data-act="lclose"]');
    // the test: practice, theory, hazards, reading your dog
    await nav('test'); await at('test');
    await p.click('button[data-act="pracstart"]');
    for (let i = 0; i < 3; i++) { const a = await p.evaluate(() => bankQ(S.prac.cur).a); await p.click(`button[data-pq="${i === 1 ? (a + 1) % 4 : a}"]`); await at('practice'); await p.click('button[data-act="pracnext"]'); }
    await p.click('button[data-act="pracend"]');
    await p.click('button[data-act="mcstart"]');
    const n = await p.evaluate(() => S.test.mc.qs.length);
    for (let i = 0; i < n; i++) { const a = await p.evaluate(() => bankQ(S.test.mc.qs[S.test.mc.i].id).a); await at('theory question'); await p.click(`button[data-tq="${i === 3 ? (a + 1) % 4 : a}"]`); }
    check(await p.evaluate(() => S.test.mc.passed), `${W} px: the theory test passes in Welsh`);
    await at('theory done');
    await p.click('button[data-pace="slow"]'); await p.click('button[data-act="hzstart"]'); await at('hazards');
    for (const id of ['choc', 'grapes', 'pills', 'cable', 'door', 'carrot', 'gum']) await p.click(`button[data-obj="${id}"]`);
    await at('hazards done');
    await p.click('button[data-act="rdstart"]');
    await p.click('button[data-act="rdstep"]');
    await p.waitForFunction(() => S.test.rd.frame === 2); await at('clip'); await p.click('button[data-act="rdstep"]'); await at('clip review'); await p.click('button[data-act="rdnext"]');
    await p.waitForFunction(() => S.test.rd.frame === 3); await p.click('button[data-act="rdstep"]'); await p.click('button[data-act="rdnext"]');
    await p.waitForFunction(() => S.test.rd.frame === 2); await p.click('button[data-act="rdstep"]'); await p.click('button[data-act="rdnext"]');
    await at('test done');
    // the prepared buyer record (P-plate), for Wales and Scotland (Scotland has handover steps)
    await nav('pass'); await p.fill('#owner-name', 'Sam Enghraifft'); await p.click('button[data-jstep="g:see"]'); await at('record');
    await p.screenshot({ path: `${DIR}cy-record-${W}.png`, fullPage: true });
    await nav('me'); await ME.openMeFor(p, '#juris'); await p.selectOption('#juris', 'sco'); await nav('pass'); await p.click('button[data-jstep="sco:visit"]'); await at('record scotland');
    await nav('learn'); await at('learn scotland');
    await nav('me'); await ME.openMeFor(p, '#juris'); await p.selectOption('#juris', 'wal');
    await nav('road'); await at('road at the end');
    await nav('me'); await at('me at the end');
    check(await p.evaluate(() => allPassed()), `${W} px: everything passed, the P-plate is earned in Welsh`);
    await p.context().close();
  }

  /* The hour-by-hour quick trial in Welsh, at both widths, with the simulation switched off (sim2: false): a trial
     started before the simulation became the default finishes there, and a deployer can still choose it */
  for (const W of [320, 390]) {
    const p = await mk({ viewport: { width: W, height: 740 } }, { v: 1, view: 'road', locale: 'cy', nation: 'wal', onboard: { done: true, step: 'done' }, pup: { name: 'Bisged', look: 1 } });
    await p.context().route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + '\nwindow.TR_CONFIG.flags.sim2 = false;' }));
    const at = (label) => audit(p, `hour-by-hour ${label} ${W}`);
    await p.goto(URL);
    await p.evaluate(() => { location.hash = 'match'; }); await p.waitForFunction(() => TR.S.view === 'match');
    for (const a of [1, 1, 1, 0, 1, 0, 0]) await p.click(`button[data-ans="${a}"]`);
    await p.click('button[data-pick="cockapoo"]');
    await p.click('button[data-act="careradd"]'); await p.fill('input[data-carer="0"]', 'Sam'); await p.fill('input[data-carer="1"]', 'Alex');
    await at('trial idle');
    // quick trial: start, games, hand-over, run to the end
    await p.click('button[data-act="tstart"]'); await p.click('button[data-act="pause"]'); await p.click('button[data-pace="fast"]');
    await at('trial scene');
    await p.click('button[data-do="walk"]'); await at('walk intro'); await p.click('button[data-act="walkgo"]');
    /* Answer each moment that is still open. On a slow machine a moment can time out before the click (the game then
       records it and moves on), so follow the game's own position instead of assuming one click per moment; the Welsh
       check only needs the moment, feedback and done screens. */
    let fed = false;
    for (let n = 0; n < 12; n++) {
      await p.waitForFunction(() => S.trial.walk && (S.trial.walk.phase === 'done' || !S.trial.walk.answered));
      if (await p.evaluate(() => S.trial.walk.phase === 'done')) break;
      const good = await p.evaluate(() => WALK[S.trial.walk.cues[S.trial.walk.i]].good);
      const ok = await p.click(`button[data-call="${!fed ? (good === 'keep' ? 'stop' : 'keep') : good}"]`, { timeout: 3000 }).then(() => true, () => false);
      if (ok && !fed && await p.evaluate(() => !!S.trial.walk.answered)) { await at('walk feedback'); fed = true; }
      await p.waitForFunction(() => S.trial.walk.phase === 'done' || !!S.trial.walk.answered);
      if (await p.evaluate(() => S.trial.walk.phase === 'run' && !!S.trial.walk.answered)) await p.click('button[data-act="walknext"]', { timeout: 3000 }).catch(() => {});
    }
    await p.waitForFunction(() => S.trial.walk && S.trial.walk.phase === 'done'); await at('walk done'); await p.click('button[data-act="walkdone"]');
    await p.click('button[data-do="train"]'); await at('train intro');
    for (let r = 0; r < 3; r++) { await p.click('button[data-act="trgo"]'); if (r === 0) { await p.click('button[data-act="mark"]'); continue; } await p.waitForFunction(() => S.trial.tr && S.trial.tr.phase !== 'wait'); /* on a slow machine the 0.9 s sit can pass before the click; the Welsh check only needs each result screen */ if (await p.evaluate(() => S.trial.tr.phase === 'sit' || S.trial.tr.phase === 'up')) await p.click('button[data-act="mark"]'); }
    await at('train done'); await p.click('button[data-act="trdone"]');
    await p.click('button[data-handto="1"]'); await at('hand-over link'); await p.click('button[data-act="handback"]');
    await p.click('button[data-act="pause"]');
    let handed = false;
    const tap = (sel) => p.click(sel, { timeout: 3000 }).catch(() => {}); // a game or event can cover the care buttons for a moment
    for (let i = 0; i < 400; i++) {
      const st = await p.evaluate(() => ({ s: S.trial.status, pend: S.trial.pending, res: !!S.trial.result, m: S.trial.m, d: S.trial.day, h: S.trial.hour }));
      if (st.s === 'done') break;
      if (st.pend) { if (st.res) { await at('trial event result'); await p.click('button[data-act="evdone"]'); } else { await at('trial event'); await p.click('button[data-ev="0"]'); } continue; }
      if (st.d === 2 && st.h > 12 && !handed) { handed = true; await p.click('button[data-duty="1"]'); await at('trial duty'); }
      if (st.m.toilet < 45) await tap('button[data-do="toilet"]');
      if (st.m.food < 45) await tap('button[data-do="feed"]');
      if (st.m.play < 45) await tap('button[data-do="play"]');
      if (st.m.rest < 25) await tap('button[data-do="nap"]');
      await p.waitForTimeout(350);
    }
    check(await p.evaluate(() => S.trial.status) === 'done', `${W} px: the hour-by-hour quick trial runs to the end in Welsh`);
    await at('trial done'); await p.screenshot({ path: `${DIR}cy-trial-hourly-done-${W}.png` });
    await p.click('button[data-dec="yes"]');
    await p.context().close();
  }

  /* More screens at 320 px: the hour-by-hour live trial (sim2 off), local help with a Cardiff postcode, and the paywall (payments flag on) */
  { const p = await mk({ viewport: { width: 320, height: 740 } }, { v: 1, view: 'road', locale: 'cy', nation: 'wal', onboard: { done: true } });
    await p.context().route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ contentType: 'text/html', body: '<p>outside page</p>' }));
    await p.context().route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + '\nwindow.TR_CONFIG.flags.sim2 = false;' }));
    await p.goto(URL);
    const at = (label) => audit(p, `${label} 320`);
    await p.evaluate(() => { location.hash = 'match'; }); await p.waitForFunction(() => TR.S.view === 'match');
    for (const a of [1, 1, 1, 0, 1, 0, 0]) await p.click(`button[data-ans="${a}"]`);
    await p.click('button[data-pick="lab"]');
    await p.click('button[data-act="careradd"]'); await p.fill('input[data-carer="0"]', 'Sam'); await p.fill('input[data-carer="1"]', 'Alex');
    await p.click('button[data-mode="live"]'); await at('live setup');
    await p.click('button[data-days="7"]'); await at('live setup 7 days');
    await p.click('button[data-act="tstart"]'); await at('live trial');
    if (await p.locator('button[data-ev="0"]').count()) { await p.click('button[data-ev="0"]'); await at('live event'); await p.click('button[data-act="evdone"]').catch(() => {}); }
    await at('live trial after event');
    await p.evaluate(() => { location.hash = 'local'; }); await p.waitForFunction(() => TR.S.view === 'local'); await at('local');
    await p.fill('#local-area-in', 'CF10 1AA'); await p.click('button[data-act="localarea"]'); await at('local with area');
    await p.context().close(); }
  { const p = await mk({ viewport: { width: 320, height: 740 } }, { v: 1, view: 'road', locale: 'cy', nation: 'wal', onboard: { done: true } });
    await p.context().route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + '\nwindow.TR_CONFIG.flags.payments = true;' }));
    await p.goto(URL);
    const at = (label) => audit(p, `${label} 320`);
    await p.evaluate(() => { location.hash = 'paywall'; }); await p.waitForFunction(() => TR.S.view === 'paywall'); await at('paywall');
    await p.evaluate(() => { location.hash = 'me'; }); await p.waitForFunction(() => TR.S.view === 'me'); await at('me with payments');
    await p.screenshot({ path: `${DIR}cy-me-320.png`, fullPage: true });
    await p.context().close(); }

  /* The kitten course in Welsh (cats flag on, a kitten saved): Welsh content, no overflow at 320px, and the screens
     shared with the puppy course say "cath fach" through Welsh cats.over.* entries (welsh.md) */
  { const p = await mk({ viewport: { width: 320, height: 740 } }, { v: 1, view: 'road', locale: 'cy', species: 'cat', nation: 'wal', onboard: { done: true, step: 'done' }, pup: { name: 'Mali', look: 1 }, learn: { done: {} } });
    await p.context().route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + '\nwindow.TR_CONFIG.flags.cats = true;' }));
    await p.goto(URL);
    const CR = read(path.join(CY, 'cat-road.json')), CL = read(path.join(CY, 'cat-lessons.json'));
    let ci = 0; const shown = {};
    for (const v of ['road', 'learn', 'trial', 'me']) {
      await p.evaluate((v) => TR.go(v), v); await p.waitForTimeout(150);
      await audit(p, `kitten ${v} 320`);
      shown[v] = await p.locator('#view').innerText();
      /* Lines that name both animals (the species choice, Lucy's Law) are right to say "ci bach". */
      const lines = shown[v].split('\n').filter((l) => /\b(c|g|ngh)(i|ŵn) bach/i.test(l) && !/(c|g|ch|ngh)ath(od)? (f|b)ach/i.test(l) && !/^(Ci bach|Ci bach, .*)$/.test(l.trim()));
      ci += lines.length; if (lines.length) console.log(`   kitten ${v}: still "ci bach":`, lines.slice(0, 3));
    }
    check(await p.evaluate(() => TR.catMode && document.documentElement.lang === 'cy') && shown.road.includes(CR.items[0].title) && shown.learn.includes(CL.items[0].title), 'kitten course in Welsh: the kitten road and lessons show the Welsh titles', [CR.items[0].title, CL.items[0].title]);
    await p.evaluate(() => TR.go('learn')); await p.click('button[data-lesson="1"]'); await audit(p, 'kitten lesson 1 320');
    check(/Ymrwymiad hir|Ydy cath/.test(await p.locator('#view').innerText()), 'kitten lesson 1 opens in Welsh');
    check(ci === 0, 'kitten course in Welsh: road, learn, trial and me say "cath fach", not "ci bach" (cats.over.* in Welsh)', ci);
    const ov = await p.evaluate(() => [TRI18n.t('router.puppy'), TRI18n.t('me.your_puppy'), TRI18n.t('household.who_will_look_after_the'), TRI18n.t('share.my_puppy'), TRI18n.t('road.go_to', { v1: 'Mali' })]);
    check(ov.join('|') === 'Cath fach|Eich cath fach|Pwy fydd yn gofalu am y gath fach?|Fy nghath fach|Mynd at y gath fach: Mali', 'kitten wording in Welsh on shared screens: feminine cath fach with its mutations (y gath fach, fy nghath fach)', ov);
    const kc = await p.evaluate(() => [TRI18n.t('cats.trial.n_days', { count: 2 }), TRI18n.t('cats.trial.n_days', { count: 7 }), TRI18n.t('cats.trial.title_days_7'), TRI18n.t('cats.trial.min', { count: 45 })]);
    check(kc[0] === '2 ddiwrnod' && kc[1] === '7 diwrnod' && kc[2] === 'Saith diwrnod cath fach' && kc[3] === '45 mun', 'kitten course in Welsh: day counts and titles are plural keys and whole phrases', kc);
    await p.context().close(); }

  /* The puppy simulation in Welsh (sim2, the default trial): its wording comes from content/cy/sim/ and strings-sim.json */
  { const p = await mk({ viewport: { width: 320, height: 740 } }, { v: 1, view: 'trial', locale: 'cy', nation: 'wal', breed: 'lab', onboard: { done: true, step: 'done' }, match: { step: 0, a: {}, done: true }, pup: { name: 'Mali', look: 1 } });
    await p.goto(URL);
    await p.evaluate(() => TR.go('trial')); await p.waitForTimeout(300);
    if (await p.locator('[data-sim-mode="live"]').count()) { await p.click('[data-sim-mode="live"]'); await audit(p, 'sim live setup 320'); await p.click('[data-sim-days="7"]'); await audit(p, 'sim live setup 7 days 320'); await p.click('[data-sim-mode="quick"]'); }
    await audit(p, 'sim start 320');
    const start = await p.locator('[data-sim="start"]').count();
    if (start) {
      await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session'); await audit(p, 'sim session 320');
      await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-bar [data-sim-act]'); await p.waitForTimeout(1500); await audit(p, 'sim day 320');
    }
    const SR = read(path.join(CY, 'sim', 'rooms.json'));
    check(start && await p.evaluate((labels) => labels.some((l) => document.getElementById('view').innerHTML.toLowerCase().includes(l.toLowerCase())), SR.items.map((r) => r.label).filter(Boolean)), 'simulation in Welsh: a key day starts and its rooms have Welsh names');
    await p.context().close(); }

  /* docs/ux-review.md 9, 13, 14: Local's English links marked lang="en"; the end stop's label in two lines at 320 px;
     the simulation's bar folded on a 320 x 640 screen. */
  { const p = await mk({ viewport: { width: 320, height: 640 } }, { v: 1, view: 'road', locale: 'cy', nation: 'wal', breed: 'lab', onboard: { done: true, step: 'done' }, match: { step: 0, a: {}, done: true }, pup: { name: 'Mali', look: 1 } });
    await p.goto(URL);
    const end = await p.evaluate(() => { const l = document.querySelector('.stop.end .stop-lab'), n = (e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)); return { b: n(l.querySelector('b')), sub: n(l.querySelector('span')) }; });
    check(end.b + end.sub <= 2, '320 px: the end stop\'s label is at most two lines in Welsh', end);
    await p.evaluate(() => TR.go('local')); await p.waitForSelector('#local-find a[data-ltype]', { timeout: 10000 }).catch(() => {});
    const loc = await p.evaluate(() => [...document.querySelectorAll('#local-find a[data-ltype]')].map((a) => a.getAttribute('lang')));
    check(loc.length > 0 && loc.every((x) => x === 'en'), 'Local in Welsh: the official links (English names) are marked lang="en"', loc);
    await p.evaluate(() => TR.go('trial')); await p.waitForSelector('[data-sim="start"]');
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session'); await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-bar [data-sim-act]');
    for (let i = 0; i < 4 && await p.locator('#sim-card').count(); i++) { if (!(await p.locator('[data-sim="choose"]').count())) await p.locator('#sim-card [data-sim-opt]').first().click(); await p.click('[data-sim="choose"]'); await p.waitForTimeout(150); }
    await p.waitForSelector('#sim-bar [data-sim-act="takeOut"]', { timeout: 10000 }).catch(() => {});
    await p.click('[data-sim="pause"]'); await p.waitForTimeout(150);
    const bar = await p.evaluate(() => ({ h: Math.round(document.getElementById('sim-bar').getBoundingClientRect().height), folded: !!document.querySelector('#sim-bar .sim-acts.folded') }));
    check(bar.folded && bar.h <= 640 * 0.3, 'simulation in Welsh at 320 x 640: the action bar folds to one row', bar);
    await p.context().close(); }

  check(!missingWording.size, 'no missing wording', [...missingWording]);
  const report = [...leaks].map(([s, where]) => ({ s, where, known: isKnown(s) }));
  console.log(`English on screen in Welsh: ${report.length} pieces (${report.filter((x) => x.known).length} known)`);
  for (const x of report) console.log(`   ${x.known ? 'known' : 'NEW  '} [${x.where}] ${x.s.slice(0, 140)}`);
  const fresh = report.filter((x) => !x.known);
  check(!fresh.length, 'no English on screen beyond the known list (docs/i18n/welsh.md)', fresh.map((x) => x.s.slice(0, 80)));
  console.log('errors', JSON.stringify(errs, null, 1));
  await b.close(); server.close();
  process.exit(errs.length ? 1 : 0);
})();
