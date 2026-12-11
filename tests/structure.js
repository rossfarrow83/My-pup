/* Structure checks for the modular app (docs/ARCHITECTURE.md):
   1. every module in www/js/app loads, and the app starts, with no console errors or warnings;
   2. every content item has a stable id and a review status (draft, in_review, approved), reviewer and reviewedAt;
   3. every wording key the code uses exists in content/en/strings.json;
   4. the offline file list (sw.js) and the brand copies are up to date;
   5. the single-file build (dist/single/index.html) works with every network request blocked: it renders and the
      first run can be finished.
   Run with: NODE_PATH=$(npm root -g) node tests/structure.js   (builds dist/single first if esbuild is installed) */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const REPO = path.join(__dirname, '..'), ROOT = path.join(REPO, 'www'), APP = path.join(ROOT, 'js/app');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
const walk = (d, rx) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name), rx) : rx.test(e.name) ? [path.join(d, e.name)] : []));
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');

const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5191, URL = `http://localhost:${PORT}/`;

(async () => {
  /* ---------- 1. Modules load and the app starts cleanly ---------- */
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage(); require('./lib/ready')(p);
    const logs = [];
    p.on('pageerror', (e) => logs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Failed to load resource|ERR_|fonts/.test(m.text())) logs.push(m.type() + ': ' + m.text()); });
    const loaded = new Set();
    p.on('request', (r) => { const u = r.url(); if (u.startsWith(URL)) loaded.add(u.slice(URL.length).split('?')[0]); });
    await p.goto(URL);
    check(await p.evaluate(() => window.TR && window.TR.ready === true), 'the app starts (window.TR.ready)');
    const modules = walk(APP, /\.js$/).map(rel);
    const missing = modules.filter((m) => !loaded.has(m));
    check(missing.length === 0, `every module in www/js/app is loaded from main.js (${modules.length} modules)`, missing);
    // visit every view, in two states, so every view function runs at least once
    const views = await p.evaluate(() => Object.keys(TR.VIEWS));
    for (const v of views) await p.evaluate((v) => { TR.S.view = v; TR.render(); }, v);
    await p.evaluate(() => { const S = TR.S; S.onboard.done = true; S.breed = TR.BREEDS[0].id; S.match.done = true; for (let n = 1; n <= 12; n++) S.learn.done[n] = true; S.test.mc.passed = S.test.hz.passed = S.test.rd.passed = true; S.road.trialDone = true; });
    for (const v of views) await p.evaluate((v) => { TR.S.view = v; TR.render(); }, v);
    for (let n = 1; n <= 12; n++) for (let c = 0; c < 7; c++) await p.evaluate(([n, c]) => { const S = TR.S; S.view = 'learn'; S.learn.open = n; S.learn.card = c; TR.render(); }, [n, c]);
    check(logs.length === 0, `no console errors or warnings (including missing wording) across ${views.length} views and 84 lesson cards`, logs);
    check(await p.evaluate(() => ['S', 'go', 'render', 'save', 'BREEDS', 'PACE', 'bankQ', 'allPassed', 'BANK', 'STOPS'].every((k) => k in window && window[k] === window.TR[k])), 'test hooks: window aliases match window.TR');
    check(await p.evaluate(() => { const before = TR.S; const copy = Object.assign({}, before); window.S = copy; const ok = TR.S === copy; TR.S = before; return ok && window.S === before; }), 'writing window.S or TR.S replaces the state through setS');
    await ctx.close();
  }

  /* ---------- 2. Content items: id and review status ---------- */
  const STATUSES = ['draft', 'in_review', 'approved'];
  const contentFiles = walk(path.join(ROOT, 'content'), /\.json$/);
  let items = 0;
  const bad = [];
  for (const f of contentFiles) {
    const d = JSON.parse(fs.readFileSync(f, 'utf8')), name = rel(f);
    if (/\/(strings(-[\w-]+)?|meta)\.json$/.test(name)) continue;
    if (!Array.isArray(d.items)) { bad.push(name + ': no items list'); continue; }
    const ids = new Set();
    const one = (it, where) => {
      items++;
      if (typeof it.id !== 'string' && typeof it.id !== 'number') bad.push(where + ': no id');
      if (!STATUSES.includes(it.status)) bad.push(where + ': status ' + it.status);
      if (typeof it.reviewer !== 'string' || typeof it.reviewedAt !== 'string') bad.push(where + ': reviewer or reviewedAt missing');
    };
    for (const it of d.items) { one(it, name + '#' + it.id); if (ids.has(it.id)) bad.push(name + ': duplicate id ' + it.id); ids.add(it.id); }
    // nested items with ids (cards, rules, options...) carry the same fields
    const nested = (o, where, depth) => { if (Array.isArray(o)) return o.forEach((x) => nested(x, where, depth)); if (o && typeof o === 'object') { if ('id' in o && depth > 0) one(o, where + '>' + o.id); for (const k of Object.keys(o)) nested(o[k], where, depth + 1); } };
    for (const it of d.items) for (const k of Object.keys(it)) nested(it[k], name + '#' + it.id, 1);
    for (const k of Object.keys(d)) if (k !== 'items') nested(d[k], name, 1);
  }
  check(bad.length === 0, `every content item has an id, a review status, reviewer and reviewedAt (${items} items in ${contentFiles.length - 2} files)`, bad);

  /* ---------- 3. Wording keys used in code exist ---------- */
  // strings.json plus any strings-<name>.json a workstream added with addStrings(name)
  const strings = Object.assign({}, ...fs.readdirSync(path.join(ROOT, 'content/en')).filter((f) => /^strings(-[\w-]+)?\.json$/.test(f)).sort().map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en', f), 'utf8'))));
  const used = new Set(), prefixes = new Set();
  // the app, ask.js and the partner portal page (www/partners/), which uses the same wording files
  const sources = walk(APP, /\.js$/).concat([path.join(ROOT, 'js/ask.js')], fs.existsSync(path.join(ROOT, 'partners')) ? walk(path.join(ROOT, 'partners'), /\.js$/) : []);
  for (const f of sources) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\b(?:t|L)\("([a-z][\w-]*(?:\.[\w-]+)+)"/g)) used.add(m[1]);
    for (const m of src.matchAll(/\bt\("([a-z][\w.-]*\.)"\s*\+/g)) prefixes.add(m[1]);
  }
  const cloudSrc = fs.readFileSync(path.join(ROOT, 'js/cloud.js'), 'utf8');
  const codes = [...cloudSrc.slice(cloudSrc.indexOf('var MESSAGES = {')).split('\n  };')[0].matchAll(/\n\s+(\w+): "/g)].map((m) => 'cloud.error.' + m[1]);
  codes.forEach((k) => used.add(k));
  const lost = [...used].filter((k) => !(k in strings));
  check(lost.length === 0, `every wording key used in code is in content/en/strings.json (${used.size} keys)`, lost);
  const lostPrefix = [...prefixes].filter((p) => !Object.keys(strings).some((k) => k.startsWith(p)));
  check(lostPrefix.length === 0, 'every built key (t("prefix." + id)) has wording under its prefix', lostPrefix);
  const unused = Object.keys(strings).filter((k) => !used.has(k) && ![...prefixes].some((p) => k.startsWith(p)));
  check(unused.length === 0, 'no wording in strings.json is left unused', unused);
  // plural keys are objects of forms ({ one, other }); every form is checked like a plain string
  const forms = Object.entries(strings).flatMap(([k, v]) => (v && typeof v === 'object' ? Object.entries(v).map(([f, x]) => [k + '#' + f, x]) : [[k, v]]));
  const braces = forms.filter(([, v]) => typeof v !== 'string' || /\{(?!\w+\})|(^|[^}\w])\}/.test(v.replace(/\{\w+\}/g, '')));
  check(braces.length === 0, 'no stray { or } in wording (placeholders are {name})', braces);
  const plurals = Object.entries(strings).filter(([, v]) => v && typeof v === 'object');
  const badPlurals = plurals.filter(([, v]) => typeof v.other !== 'string' || Object.keys(v).some((f) => !['zero', 'one', 'two', 'few', 'many', 'other'].includes(f)));
  check(badPlurals.length === 0, `plural wording has an "other" form and only Intl.PluralRules categories (${plurals.length} plural keys)`, badPlurals);

  /* ---------- 4. Generated files are up to date ---------- */
  for (const [script, what] of [['scripts/sw-list.mjs', 'the offline file list in sw.js lists every file the app needs'], ['scripts/brand.mjs', 'brand copies (css/brand.css, manifest, index.html, capacitor.config.json) match brand.json']]) {
    let ok = true; try { execFileSync(process.execPath, [path.join(REPO, script), '--check'], { stdio: 'pipe' }); } catch (e) { ok = false; }
    check(ok, what);
  }

  /* ---------- 5. The single-file build, fully offline ---------- */
  const SINGLE = path.join(REPO, 'dist/single/index.html');
  try { require.resolve('esbuild', { paths: [REPO] }); execFileSync(process.execPath, [path.join(REPO, 'scripts/build-single.mjs')], { stdio: 'pipe' }); } catch (e) { if (!fs.existsSync(SINGLE)) console.log('note: esbuild is not installed and dist/single is missing'); }
  check(fs.existsSync(SINGLE), 'dist/single/index.html is built');
  if (fs.existsSync(SINGLE)) {
    const html = fs.readFileSync(SINGLE, 'utf8');
    check(!/<(link|script)\b[^>]*\s(href|src)="(?!data:|https?:)/.test(html.replace(/<(script|style)>[\s\S]*?<\/\1>/g, '')), 'the single file refers to no other files');
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const asked = [];
    await ctx.route('**/*', (r) => { const u = r.request().url(); if (u.startsWith('file:') && u.split('#')[0].endsWith('/dist/single/index.html')) return r.continue(); asked.push(u); return r.abort(); });
    const p = await ctx.newPage();
    const logs = [];
    p.on('pageerror', (e) => logs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) logs.push(m.text()); });
    await p.goto('file://' + SINGLE);
    await p.waitForFunction(() => window.TR && window.TR.ready, null, { timeout: 15000 }).catch(() => {});
    check(await p.evaluate(() => window.TR && window.TR.ready === true && TR.S.view === 'intro'), 'offline single file: the app renders and starts with the first run');
    check(await p.evaluate(() => document.fonts.check("16px 'Atkinson Hyperlegible'") && [...document.fonts].some((f) => f.family.includes('Bricolage') && f.status === 'loaded')), 'offline single file: the fonts are inlined');
    await p.fill('#ob-name', 'Biscuit');
    await p.click('button[data-act="obname"]');
    await p.click('button[data-look="1"]');
    await p.waitForSelector('#ob-coach:not([hidden])', { timeout: 20000 });
    { const d = await (await p.$('#ob-dog')).boundingBox(), dr = await (await p.$('#ob-door')).boundingBox();
      await p.mouse.move(d.x + d.width / 2, d.y + d.height / 2); await p.mouse.down(); await p.mouse.move(dr.x + dr.width / 2, dr.y + dr.height / 2, { steps: 12 }); await p.mouse.up(); }
    await p.waitForSelector('#ob-yay');
    await p.click('button[data-act="obsave"]');
    check(await p.evaluate(() => TR.S.view === 'road' && TR.S.onboard.done && TR.S.pup.name === 'Biscuit') && await p.locator('#view').innerText().then((s) => /Biscuit/.test(s)), 'offline single file: the first run can be finished and lands on the Road');
    for (const v of ['trial', 'learn', 'me', 'local']) { await p.click(v === 'local' ? 'button[data-go="road"]' : `#tabs button[data-go="${v}"]`); }
    check(logs.length === 0, 'offline single file: no page errors', logs);
    check(asked.filter((u) => !/^data:/.test(u)).every((u) => !/\/(content|js|css|fonts)\//.test(u) && !/brand\.json/.test(u)), 'offline single file: no app file is requested from the network', asked);
    await p.screenshot({ path: path.join(__dirname, 'shots', 'single-offline-road.png') }).catch(() => {});
    await ctx.close();
  }

  await b.close(); server.close();
  console.log('errors', errs);
  process.exit(errs.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
