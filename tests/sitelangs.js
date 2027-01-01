/* The website in German and Welsh (www/site/de/, www/site/cy/; scripts/site-pages.mjs, docs/sitelangs.md), behind
   config.js flags.siteLangs (off) and the reviewers' marks in www/site-settings.json languages.
   1. Without a browser, flag off ("as before"): the committed pages are what the generator writes (--check); the
      English pages, site.css and the sitemap are byte for byte what the English-only generator writes (the same build
      with the German and Welsh wording taken away), and stay so when indexing is on; nothing English links to the
      German or Welsh pages, no hreflang, no langs.css; they are noindex and out of the sitemap even when the English
      pages are indexable; each carries the draft translation notice in its language and in English; the footer keeps
      "German and Welsh versions will follow".
   2. Without a browser, flag on: hreflang en, de, cy and x-default on every page, og:locale alternates, the footer's
      language links and its new line; indexing follows the English pages' (noindex while unpublished; with publish on
      a domain of its own and the drafts allowed, all 18 pages indexable and in the sitemap); the notice stays until
      site-settings.json marks a language reviewed (German needs a native speaker and the lawyer, Welsh a native
      speaker), and the mark is refused without them.
   3. The wording: every site.json item in German and Welsh has the English one's placeholders and links; each page
      shows the same figures as the English one and lists the same sources; no English sentence from site.json, the
      plan names or the course's lesson and road titles is left on a German or Welsh page (the brand's name and tagline,
      marked lang="en-GB", and the English half of the notice aside); every link resolves in both layouts.
   4. In the browser (flag off, the committed pages): each German and Welsh page at 390 px - its lang, one h1, the
      notice visible, noindex, no console errors, nothing from another site, every link and file answers, no English
      left in what is shown, no horizontal scrolling at 320 px; axe with no WCAG 2.2 AA violations at 320, 390 and
      1280 px in light and dark on every page; dark mode's colours; the English home page shows no language link;
      screenshots of the German and Welsh home pages at 390 and 1280 px (SITELANGS_SHOTS, default
      tests/shots/sitelangs/).
   5. Keyboard: on the German home page the skip link comes first and goes to the content, the phone menu opens with
      Enter, the notice's link and the language links are reached by Tab with a focus outline.
   6. In the browser, flag on (built into a folder served in place of www/site/): the English footer's "Deutsch" opens
      the German page and "Cymraeg" on it the Welsh one; axe on the English and German home pages.
   Run with: NODE_PATH=$(npm root -g) node tests/sitelangs.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');
const REPO = path.join(__dirname, '..');
const ROOT = path.join(REPO, 'www');
const SHOTS = process.env.SITELANGS_SHOTS || path.join(__dirname, 'shots', 'sitelangs');
const BRAND = JSON.parse(fs.readFileSync(path.join(ROOT, 'brand.json'), 'utf8'));
const SETTINGS = JSON.parse(fs.readFileSync(path.join(ROOT, 'site-settings.json'), 'utf8'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.txt': 'text/plain', '.mp3': 'audio/mpeg' };
const PAGES = ['index.html', 'how-it-works.html', 'partners.html', 'pricing.html', 'about.html', 'faq.html'];
const LOCS = { de: 'de-DE', cy: 'cy-GB' };
/* OVERLAY: a folder whose site/ pages and styles are served instead of www/'s (part 6, the flag on). */
let OVERLAY = null;
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html'));
  let f = path.join(ROOT, rel);
  if (OVERLAY && /^\/site\/((de|cy)\/)?[^/]+\.(html|css)$/.test(rel)) f = path.join(OVERLAY, rel);
  if (!f.startsWith(ROOT) && !(OVERLAY && f.startsWith(OVERLAY))) { res.writeHead(404); return res.end(); }
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 700) : '')); else console.log('ok', m); };
const hex = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c); return m ? '#' + [m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, '0')).join('').toUpperCase() : c; };
const hrefs = (html) => [...html.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1]).filter((h) => !/^(https?:|mailto:|#)/.test(h));
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
/* English that must not be left on a German or Welsh page: each site.json sentence (placeholders and link targets taken
   out) whose translation differs, the partner plans' names and notes, and the course's lesson and road titles. Pieces
   of three words or more. */
function englishPieces(loc) {
  const en = json(path.join(ROOT, 'content/en/site.json')).items, tr = new Map(json(path.join(ROOT, `content/${loc}/site.json`)).items.map((i) => [i.id, i.text]));
  const out = new Map();
  const add = (id, s) => { for (const piece of String(s).replace(/\[([^\]]+)\]\(\w+\)/g, '$1').split(/\{\w+\}/)) { const t = piece.replace(/\s+/g, ' ').trim().replace(/^[\s.,:;–-]+|[\s.,:;–-]+$/g, ''); if (t.split(' ').length >= 3) out.set(t, id); } };
  for (const i of en) if (tr.get(i.id) !== i.text) add('site/' + i.id, i.text);
  const sp = json(path.join(ROOT, 'content/en/strings-partners.json'));
  for (const [k, v] of Object.entries(sp)) if (/^portal\.(plan_name|plan_about)\.|^portal\.plans_note$/.test(k)) { if (v.split(' ').length >= 2) out.set(v.replace(/\.$/, ''), k); }
  for (const f of ['lessons', 'road']) for (const i of json(path.join(ROOT, `content/en/${f}.json`)).items) if (i.title && i.title.split(' ').length >= 2) out.set(i.title, f + '/' + i.id);
  return out;
}
const visible = (html) => html.replace(/<head>[\s\S]*<\/head>/, '').replace(/<(\w+)[^>]*\slang="en-GB"[^>]*>[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ');

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const S = await import(path.join(REPO, 'scripts', 'site-pages.mjs'));
  const L = await import(path.join(REPO, 'scripts', 'review', 'lib.mjs'));
  const CONFIG = L.readConfig(path.join(ROOT, 'config.js'));
  const cfg = (flags, seo) => Object.assign(JSON.parse(JSON.stringify(CONFIG)), { flags: Object.assign({}, CONFIG.flags, flags), seo: Object.assign({}, CONFIG.seo, seo || {}) });
  const CLOSED = { publish: false, launched: false, includeDrafts: false, siteDrafts: false };
  const DOMAIN = Object.assign({}, BRAND, { siteUrl: 'https://pets.example.test/' });
  const isLang = (f) => /(^|\/)(de|cy)\//.test(f) || /langs\.css$/.test(f);
  const english = (r) => new Map([...r.files].filter(([f]) => !isLang(f)));

  /* ---------- 1. Flag off, without a browser: the English site as before ---------- */
  check(CONFIG.flags.siteLangs === false, 'config.js ships with siteLangs off');
  const flagsSrc = fs.readFileSync(path.join(ROOT, 'js/app/core/flags.js'), 'utf8'), remote = fs.readFileSync(path.join(ROOT, 'js/app/core/remote-flags.js'), 'utf8');
  check(/\bsiteLangs: false,/.test(flagsSrc) && /siteLangs:\s*\{ off: true,\s*on: false \}/.test(remote), 'flags.js defaults siteLangs to off; remote flags may only switch it off');
  check(!SETTINGS.languages.de.reviewed && !SETTINGS.languages.cy.reviewed, 'site-settings.json: neither German nor Welsh is marked reviewed');
  const c = spawnSync(process.execPath, ['scripts/site-pages.mjs', '--check'], { cwd: REPO, encoding: 'utf8' });
  check(c.status === 0, 'the committed pages (English, German, Welsh) are what the generator writes (npm run site -- --check)', c.stdout + c.stderr);
  const off = await S.build({ config: cfg({ siteLangs: false }, CLOSED) });
  /* The English-only generator: the same build with the German and Welsh wording taken away. */
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'sitelangs-en-'));
  fs.cpSync(path.join(ROOT, 'content'), bare, { recursive: true });
  for (const l of Object.keys(LOCS)) fs.rmSync(path.join(bare, l, 'site.json'));
  for (const [label, seo, brand] of [['unpublished', CLOSED, BRAND], ['published on a domain of its own, drafts allowed', { publish: true, siteDrafts: true }, DOMAIN]]) {
    const a = await S.build({ config: cfg({ siteLangs: false }, seo), brand });
    const b = await S.build({ config: cfg({ siteLangs: false }, seo), brand, content: bare });
    check(b.langPages.length === 0 && ![...b.files.keys()].some(isLang), `${label}: without the German and Welsh wording the generator writes English only`);
    const A = english(a), B = english(b);
    const diff = [...new Set([...A.keys(), ...B.keys()])].filter((f) => A.get(f) !== B.get(f));
    check(!diff.length && A.size === B.size && A.size === 9, `flag off, ${label}: the English pages, site.css, the mark and the sitemap are byte for byte the English-only generator's (${A.size} files)`, diff);
    if (seo.publish) {
      check(a.pages.every((p) => p.indexable) && a.langPages.every((p) => !p.indexable), 'flag off, published: the English pages are indexable, the German and Welsh ones not');
      const sm = a.files.get('site/sitemap.xml');
      check(!/\/(de|cy)\//.test(sm) && (sm.match(/<url>/g) || []).length === 6, 'flag off, published: the sitemap lists the six English pages only', sm);
    }
    if (label === 'unpublished') for (const [f, t] of A) if (f.endsWith('.html')) {
      const bad = [/hreflang/.test(t) && 'hreflang', /href="[^"]*\b(de|cy)\/[^"]*"/.test(t.replace(/guides\/(de|cy)\//g, '')) && 'a link to de/ or cy/', /langs\.css/.test(t) && 'langs.css', /og:locale:alternate/.test(t) && 'og:locale:alternate', !/German and Welsh versions will follow/.test(t) && 'the old languages line'].filter(Boolean);
      check(!bad.length, `flag off: ${f} does not point at the German or Welsh pages`, bad);
    }
  }
  fs.rmSync(bare, { recursive: true, force: true });
  /* the committed English files too (CI's --check keeps them current) */
  const committed = [...english(off)].filter(([f, t]) => fs.readFileSync(path.join(ROOT, f), 'utf8') !== t).map(([f]) => f);
  check(!committed.length, 'flag off: the committed English pages are the ones built', committed);
  check(off.langPages.length === 12 && off.langPages.every((p) => !p.indexable && /<meta name="robots" content="noindex, nofollow">/.test(off.files.get(p.path))), 'flag off: 12 German and Welsh pages, all noindex, nofollow');
  check(!/\/(de|cy)\//.test(off.files.get('site/sitemap.xml')), 'flag off: no German or Welsh page in the sitemap');
  const EN_NOTICE = 'Draft translation, not yet reviewed.';
  const siteOf = (l) => new Map(json(path.join(ROOT, `content/${l}/site.json`)).items.map((i) => [i.id, i.text]));
  const W = { en: siteOf('en'), de: siteOf('de'), cy: siteOf('cy') };
  for (const p of off.langPages) {
    const t = off.files.get(p.path);
    check(t.includes(`<html lang="${LOCS[p.loc]}">`) && t.includes(W[p.loc].get('lang-draft')) && t.includes(`<p lang="en-GB"><strong>${EN_NOTICE}</strong>`) && !/rel="alternate"/.test(t), `flag off: ${p.path} - lang ${LOCS[p.loc]}, the notice in its language and in English, no hreflang`);
  }

  /* ---------- 2. Flag on, without a browser ---------- */
  const on = await S.build({ config: cfg({ siteLangs: true }, CLOSED) });
  const all = on.pages.concat(on.langPages);
  check(all.length === 18 && all.every((p) => !p.indexable && /noindex, nofollow/.test(on.files.get(p.path))), 'flag on, unpublished: the 18 pages follow the English ones - noindex until indexing is switched on');
  for (const p of all) {
    const t = on.files.get(p.path);
    const alt = [...t.matchAll(/<link rel="alternate" hreflang="([\w-]+)" href="([^"]+)">/g)].map((m) => m[1] + ' ' + m[2]);
    const page = p.path.replace(/^site\/((de|cy)\/)?/, '').replace(/index\.html$/, '');
    const want = ['en', 'de', 'cy'].map((l) => `${l} ${BRAND.siteUrl}site/${l === 'en' ? '' : l + '/'}${page}`).concat(`x-default ${BRAND.siteUrl}site/${page}`);
    check(JSON.stringify(alt) === JSON.stringify(want), `flag on: ${p.path} - hreflang en, de, cy and x-default`, alt);
    check(/<nav class="langs" aria-label="[^"]+"><ul>/.test(t) && /<link rel="stylesheet" href="(\.\.\/)?langs\.css">/.test(t) && (t.match(/og:locale:alternate/g) || []).length === 2, `flag on: ${p.path} - the footer's language links, langs.css, og:locale alternates`);
  }
  const home = on.files.get('site/index.html');
  check(home.includes(W.en.get('foot-languages-on')) && !/will follow/.test(home) && /<a href="de\/" hreflang="de" lang="de-DE">Deutsch<\/a>/.test(home) && /<a href="cy\/" hreflang="cy" lang="cy-GB">Cymraeg<\/a>/.test(home), 'flag on: the English footer says the site is in three languages and links Deutsch and Cymraeg');
  check(on.langPages.every((p) => on.files.get(p.path).includes(EN_NOTICE)), 'flag on: the draft notice stays while no language is marked reviewed');
  const pub = await S.build({ config: cfg({ siteLangs: true }, { publish: true, siteDrafts: true }), brand: DOMAIN });
  const sm = pub.files.get('site/sitemap.xml');
  check(pub.pages.concat(pub.langPages).every((p) => p.indexable && /index, follow/.test(pub.files.get(p.path))) && (sm.match(/<url>/g) || []).length === 18 && /<loc>https:\/\/pets\.example\.test\/site\/de\/pricing\.html<\/loc>/.test(sm) && /<loc>https:\/\/pets\.example\.test\/site\/cy\/<\/loc>/.test(sm), 'flag on, published with the drafts allowed: all 18 pages index, follow and in the sitemap');
  const strict = await S.build({ config: cfg({ siteLangs: true }, { publish: true }), brand: DOMAIN });
  check(strict.langPages.every((p) => !p.indexable), 'flag on, published but drafts not allowed: the draft German and Welsh pages stay noindex');
  const seo = await import(path.join(REPO, 'scripts', 'seo-pages.mjs'));
  check((await S.indexed({ config: cfg({ siteLangs: true }, { publish: true, siteDrafts: true }), brand: DOMAIN })).length === 18 && /^Allow: \/site\/$/m.test((await seo.build({ brand: DOMAIN, config: cfg({ siteLangs: true }, { publish: true, siteDrafts: true }) })).files.get('robots.txt')), 'flag on, published: robots.txt opens site/ for them');
  /* the reviewers' marks */
  const mark = (de, cy) => Object.assign({}, SETTINGS, { languages: { de, cy } });
  const none = { reviewed: false, reviewer: '', reviewedAt: '' };
  const rev = await S.build({ config: cfg({ siteLangs: true }, CLOSED), settings: mark({ reviewed: true, reviewer: 'AB (native), CD (legal)', reviewedAt: '2027-02-01' }, none) });
  check(rev.langPages.filter((p) => p.loc === 'de').every((p) => !rev.files.get(p.path).includes('class="langdraft"')) && rev.langPages.filter((p) => p.loc === 'cy').every((p) => rev.files.get(p.path).includes('class="langdraft"')), 'German marked reviewed (native speaker and lawyer): its notice goes, the Welsh one stays');
  const cyRev = await S.build({ config: cfg({ siteLangs: true }, CLOSED), settings: mark(none, { reviewed: true, reviewer: 'EF (native)', reviewedAt: '2027-02-01' }) });
  check(cyRev.langPages.filter((p) => p.loc === 'cy').every((p) => !cyRev.files.get(p.path).includes('class="langdraft"')), 'Welsh marked reviewed by a native speaker: its notice goes');
  const refused = [];
  for (const [de, why] of [[{ reviewed: true, reviewer: 'AB (native)', reviewedAt: '2027-02-01' }, 'German without the lawyer'], [{ reviewed: true, reviewer: 'Anna Bauer', reviewedAt: '2027-02-01' }, 'a name, not initials and role'], [{ reviewed: true, reviewer: 'AB (native), CD (legal)', reviewedAt: '' }, 'no date']]) {
    try { await S.build({ settings: mark(de, none) }); refused.push('accepted: ' + why); } catch (e) { if (!/languages\.de\.reviewed/.test(e.message)) refused.push(why + ': ' + e.message); }
  }
  check(!refused.length, 'a reviewed mark is refused without the reviewers\' initials and roles (German: native and legal) and a date', refused);

  /* A stand-in brand: its name on the German and Welsh pages too; with a tagline the translations do not match yet, the
     English one, marked as English (and a warning), never a translation of the old one. */
  {
    const brand = Object.assign(JSON.parse(JSON.stringify(BRAND)), { name: 'Example Pets', tagline: 'Practise first, then decide.' });
    const r = await S.build({ brand, config: cfg({ siteLangs: true }, CLOSED) });
    const left = [];
    for (const p of r.langPages) { const t = r.files.get(p.path); if (t.includes(BRAND.name) || t.includes(W.de.get('tagline')) || t.includes(W.cy.get('tagline'))) left.push(p.path); }
    const de = r.files.get('site/de/index.html');
    check(r.taglineStale && !left.length && /<h1 lang="en-GB">Practise first, then decide\.<\/h1>/.test(de) && /<span>Example Pets<\/span>/.test(de), 'stand-in brand: its name on the German and Welsh pages; a new tagline shows in English, marked lang="en-GB", until site.json tagline is redone', left);
    check(!off.taglineStale && (await S.build()).langPages.every((p) => !/<h1 lang=/.test(off.files.get(p.path))), 'as shipped the German and Welsh taglines translate brand.json\'s');
  }

  /* ---------- 3. The wording: placeholders, links, figures, no English ---------- */
  const shape = (t) => [[...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(), [...t.matchAll(/\]\((\w+)\)/g)].map((m) => m[1]).sort().join()].join('|');
  for (const l of Object.keys(LOCS)) {
    const bad = [...W.en].filter(([id, t]) => !W[l].has(id) || shape(W[l].get(id)) !== shape(t)).map(([id]) => id);
    check(!bad.length && W[l].size === W.en.size, `${l}: every site.json item is there with the English one's placeholders and links (${W[l].size} items)`, bad);
  }
  for (const p of on.langPages) {
    const e = on.pages.find((x) => x.id === p.id);
    check(JSON.stringify(p.figures) === JSON.stringify(e.figures), `${p.path}: the same figures as the English page (${p.figures.join(', ') || 'none'})`);
  }
  const money = (a, cur, loc = 'en-GB') => new Intl.NumberFormat(loc, { style: 'currency', currency: cur, minimumFractionDigits: a % 100 ? 2 : 0 }).format(a / 100);
  const lessons = json(path.join(ROOT, 'content/en/lessons.json')).items.length;
  const plans = json(path.join(ROOT, 'data/partner-plans.json'));
  for (const l of Object.keys(LOCS)) {
    const t = (id) => visible(on.files.get(`site/${l}/${id}`));
    check(t('pricing.html').includes(money(SETTINGS.pricing.monthly, SETTINGS.pricing.currency, SETTINGS.pricing.locale)) && t('pricing.html').includes('+' + money(SETTINGS.pricing.secondPerson, SETTINGS.pricing.currency, SETTINGS.pricing.locale)), `${l}: the launch prices from site-settings.json, as on the English page`);
    check(plans.plans.filter((x) => x.price_per_year).every((x) => t('partners.html').includes(money(x.price_per_year * 100, plans.currency))), `${l}: the partner plans' prices from partner-plans.json`);
    check(new RegExp(`\\b${lessons}\\b`).test(t('how-it-works.html')) && /content\/en\/lessons\.json/.test(on.files.get(`site/${l}/how-it-works.html`)), `${l}: the number of lessons, and where it comes from`);
    const pieces = englishPieces(l), left = [];
    for (const f of PAGES) { const v = visible(on.files.get(`site/${l}/${f}`)); for (const [s, id] of pieces) if (v.includes(s)) left.push(`${f}: "${s}" (${id})`); }
    check(!left.length, `${l}: no English from site.json, the plan names or the course's titles on any page (${pieces.size} English pieces looked for)`, left.slice(0, 8));
  }
  /* every link resolves, in both layouts */
  const missing = [];
  for (const p of on.langPages) for (const h of hrefs(on.files.get(p.path))) {
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(p.path), h.split('#')[0]));
    const file = h.endsWith('/') || h === './' ? target.replace(/\/?$/, '/index.html') : target;
    if (!on.files.has(file) && !fs.existsSync(path.join(ROOT, file))) missing.push(`${p.path}: ${h}`);
  }
  const rootB = await S.build({ root: true, config: cfg({ siteLangs: true }, CLOSED) });
  for (const p of rootB.langPages) for (const h of hrefs(rootB.files.get(p.path))) {
    const dir = h.endsWith('/');
    const t = path.posix.normalize(path.posix.join(path.posix.dirname(p.path), h.split('#')[0]));
    const file = dir ? (t === '.' ? '' : t + '/') + 'index.html' : t;
    const ok = /^app(\/|$)/.test(file) ? fs.existsSync(path.join(ROOT, file.replace(/^app\/?/, ''))) : rootB.files.has(file) || fs.existsSync(path.join(ROOT, 'site', file));
    if (!ok) missing.push(`root ${p.path}: ${h} -> ${file}`);
  }
  check(!missing.length, 'flag on: every link on the German and Welsh pages points at a file, in both layouts', missing.slice(0, 8));

  /* ---------- Browser ---------- */
  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const mk = async (width = 390, opts = {}) => {
    const ctx = await b.newContext(Object.assign({ viewport: { width, height: 844 }, serviceWorkers: 'block', locale: 'de-DE', timezoneId: 'Europe/Berlin' }, opts));
    const net = { asked: [], failed: [], off: [], console: [] };
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => { net.off.push(r.request().url()); return r.abort(); });
    ctx.on('response', (r) => { if (r.status() >= 400) net.failed.push(r.status() + ' ' + r.url()); });
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') net.console.push(m.type() + ' ' + m.text()); });
    return { ctx, p, net };
  };
  const axe = async (p, label) => {
    const bad = [];
    for (const scheme of ['light', 'dark']) for (const width of [320, 390, 1280]) {
      await p.emulateMedia({ colorScheme: scheme }); await p.setViewportSize({ width, height: 844 });
      const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
      for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(`${scheme} ${width}: ${v.id} ${n.target.join(' ')}`);
    }
    await p.emulateMedia({ colorScheme: null }); await p.setViewportSize({ width: 390, height: 844 });
    check(!bad.length, 'axe: no WCAG 2.2 AA violations at 320, 390 and 1280 px, light and dark, on ' + label, bad.slice(0, 6));
  };
  const settle = (p) => p.evaluate(async () => { await document.fonts.ready; for (const i of document.images) { i.loading = 'eager'; await i.decode().catch(() => {}); } });

  /* ---------- 4. Every German and Welsh page, flag off (the committed pages) ---------- */
  {
    const { ctx, p } = await mk(390, { locale: 'en-GB' });
    await p.goto(URL + 'site/index.html');
    const r = await p.evaluate(() => ({ links: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => /^(\.\.\/)*(de|cy)\//.test(h)), alt: document.querySelectorAll('link[rel=alternate]').length, nav: !!document.querySelector('nav.langs') }));
    check(!r.links.length && !r.alt && !r.nav, 'flag off: the English home page shows no language link and no hreflang', r);
    await ctx.close();
  }
  for (const l of Object.keys(LOCS)) {
    const pieces = englishPieces(l);
    for (const u of PAGES) {
      const { ctx, p, net } = await mk(390, { colorScheme: 'light', locale: LOCS[l] });
      await p.goto(URL + `site/${l}/` + u);
      const r = await p.evaluate(() => {
        const copy = document.body.cloneNode(true); copy.querySelectorAll('[lang="en-GB"]').forEach((e) => e.remove());
        const note = document.querySelector('.langdraft');
        return {
          lang: document.documentElement.lang, h1: document.querySelectorAll('h1').length, scripts: document.scripts.length, robots: document.querySelector('meta[name=robots]').content,
          note: note && note.getBoundingClientRect().height > 0 ? note.innerText : '', noteEn: note ? !!note.querySelector('p[lang="en-GB"]') : false,
          text: copy.innerText.replace(/\s+/g, ' '), title: document.title,
          links: [...document.querySelectorAll('a[href], link[href], img[src]')].map((a) => a.href || a.src).filter((h) => h.startsWith(location.origin))
        };
      });
      check(r.lang === LOCS[l] && r.h1 === 1 && r.scripts === 0 && r.robots === 'noindex, nofollow', `${l}/${u}: lang ${LOCS[l]}, one h1, no script, noindex`, [r.lang, r.h1, r.robots]);
      check(r.note.includes(W[l].get('lang-draft')) && r.noteEn && r.note.includes(EN_NOTICE), `${l}/${u}: the draft translation notice shows, in its language and in English`, r.note);
      const left = [...pieces.keys()].filter((s) => r.text.includes(s));
      check(!left.length, `${l}/${u}: nothing English left on screen (the brand and the notice's English half aside)`, left.slice(0, 5));
      check(r.title.includes(BRAND.name), `${l}/${u}: the brand in the title`);
      const bad = [];
      for (const h of [...new Set(r.links)]) { const res = await p.request.get(h.split('#')[0]); if (res.status() !== 200) bad.push(res.status() + ' ' + h); }
      check(!bad.length, `${l}/${u}: every link and file answers`, bad);
      await p.setViewportSize({ width: 320, height: 700 });
      check(await p.evaluate(() => document.documentElement.scrollWidth <= 320), `${l}/${u}: no horizontal scrolling at 320 px`);
      await p.setViewportSize({ width: 1000, height: 800 });
      check(await p.evaluate(() => document.documentElement.scrollWidth <= 1000), `${l}/${u}: no horizontal scrolling at 1000 px (the menu becomes a row)`);
      await p.setViewportSize({ width: 390, height: 844 });
      if (u === 'index.html') {
        for (const width of [390, 1280]) {
          await p.setViewportSize({ width, height: 844 }); await settle(p);
          await p.screenshot({ path: path.join(SHOTS, `${l}-home-${width}.png`), fullPage: true });
        }
        await p.setViewportSize({ width: 390, height: 844 }); await p.emulateMedia({ colorScheme: 'dark' });
        check(hex(await p.evaluate(() => getComputedStyle(document.body).backgroundColor)) === BRAND.colours.dark.paper.toUpperCase(), `${l}: dark mode uses the brand's dark paper colour`);
        await p.screenshot({ path: path.join(SHOTS, `${l}-home-390-dark.png`) });
        await p.emulateMedia({ colorScheme: null }); await p.setViewportSize({ width: 390, height: 844 });
      }
      await axe(p, `${l}/${u}`);
      check(!net.off.length && !net.failed.length && !net.console.length, `${l}/${u}: nothing from another site, nothing fails, no console errors or warnings`, net.off.concat(net.failed, net.console));
      await ctx.close();
    }
  }

  /* ---------- 5. Keyboard ---------- */
  {
    const { ctx, p } = await mk(390);
    await p.goto(URL + 'site/de/index.html');
    await p.keyboard.press('Tab');
    check(await p.evaluate(() => document.activeElement.classList.contains('skip')), 'keyboard: the skip link comes first');
    await p.keyboard.press('Enter');
    check(await p.evaluate(() => document.activeElement.id === 'main' || location.hash === '#main'), 'keyboard: the skip link goes to the content');
    await p.goto(URL + 'site/de/index.html');
    await p.focus('.nav-narrow summary'); await p.keyboard.press('Enter');
    check(await p.evaluate(() => document.querySelector('.nav-narrow').open), 'keyboard: Enter opens the phone menu');
    await p.goto(URL + 'site/de/index.html');
    const seen = new Set(), noRing = [];
    for (let i = 0; i < 160; i++) {
      await p.keyboard.press('Tab');
      const a = await p.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e); return { where: e.closest('.langdraft') ? 'notice' : e.closest('nav.langs') ? 'langs:' + e.textContent : '', ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2, text: e.textContent.trim().slice(0, 30) }; });
      if (!a) break;
      if (a.where) seen.add(a.where);
      if (!a.ring) noRing.push(a.text);
    }
    check(seen.has('notice') && seen.has('langs:English') && seen.has('langs:Cymraeg'), 'keyboard: Tab reaches the notice\'s link and the language links', [...seen]);
    check(!noRing.length, 'keyboard: every focused element shows a focus outline', noRing.slice(0, 5));
    await ctx.close();
  }

  /* ---------- 6. Flag on, in the browser ---------- */
  {
    OVERLAY = fs.mkdtempSync(path.join(os.tmpdir(), 'sitelangs-on-'));
    for (const [f, t] of on.files) { fs.mkdirSync(path.dirname(path.join(OVERLAY, f)), { recursive: true }); fs.writeFileSync(path.join(OVERLAY, f), t); }
    const { ctx, p, net } = await mk(390, { locale: 'en-GB' });
    await p.goto(URL + 'site/index.html');
    check(await p.evaluate(() => document.querySelectorAll('link[rel=alternate][hreflang]').length === 4 && !!document.querySelector('nav.langs a[hreflang="de"]')), 'flag on: the English home page has hreflang and the language links');
    await axe(p, 'the English home page with the language links');
    await Promise.all([p.waitForURL(/\/site\/de\/$/, { timeout: 5000 }).catch(() => {}), p.click('nav.langs a[hreflang="de"]')]);
    check(/\/site\/de\/$/.test(p.url()) && (await p.evaluate(() => document.documentElement.lang)) === 'de-DE', 'flag on: "Deutsch" opens the German home page', p.url());
    await axe(p, 'the German home page, flag on');
    await Promise.all([p.waitForURL(/\/site\/cy\/$/, { timeout: 5000 }).catch(() => {}), p.click('nav.langs a[hreflang="cy"]')]);
    check(/\/site\/cy\/$/.test(p.url()) && (await p.evaluate(() => document.documentElement.lang)) === 'cy-GB', 'flag on: "Cymraeg" on it opens the Welsh home page', p.url());
    await p.click('.langdraft p:not([lang]) a');
    await p.waitForLoadState();
    check(/\/site\/$/.test(p.url()), 'the notice\'s link opens the same page in English', p.url());
    check(!net.off.length && !net.failed.length && !net.console.length, 'flag on: nothing from another site, nothing fails, no console errors', net.off.concat(net.failed, net.console));
    await ctx.close();
    fs.rmSync(OVERLAY, { recursive: true, force: true }); OVERLAY = null;
  }

  await b.close(); server.close();
  console.log('screenshots in ' + SHOTS);
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('All German and Welsh website checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
