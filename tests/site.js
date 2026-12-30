/* The public website (www/site/, scripts/site-pages.mjs, docs/site.md), in the browser. Node-only checks are in
   tests/site.test.mjs.
   1. The app as before ("flag off": the site is separate and the app never opens it): the app starts, fetches nothing
      from site/ or site.json, and no screen links to the site.
   2. Every page (home, how it works, rescues and breeders, pricing, about, questions) at a 390 px phone and a 1280 px
      desktop: no console errors or warnings (the Content-Security-Policy included), no request to another site and
      none that fails, every link and file on it answers, one h1, English, noindex while unpublished, the brand's
      name in the title; no horizontal scrolling at 320 px; images below the fold load lazily; axe with no WCAG 2.2 AA
      violations at 320, 390 and 1280 px in light and dark; dark mode uses the brand's dark colours; screenshots at
      390 and 1280 px (light, and the home page dark) in tests/shots/site/ (SITE_SHOTS to put them elsewhere).
   3. Keyboard: the skip link first and into the content; every link and button reachable by Tab with a visible
      focus outline; on a phone the menu opens with Enter and its links follow; the current page is marked.
   4. Reduced motion: no transitions.
   5. Brand-driven: the pages built with a stand-in brand (scripts/site-pages.mjs build({ brand })) show its name and
      tagline, and no "Pawprentice" is left in any page's source.
   6. "Try it free" opens the app; "Join the waitlist" the waitlist page.
   Run with: NODE_PATH=$(npm root -g) node tests/site.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const SHOTS = process.env.SITE_SHOTS || path.join(__dirname, 'shots', 'site');
const BRAND = JSON.parse(fs.readFileSync(path.join(ROOT, 'brand.json'), 'utf8'));
/* The launch (npm run launch, docs/launch.md) may index pages with drafts: then they are index, follow. Nothing is
   approved yet, so otherwise every page stays noindex. */
const SEO_CFG = (() => { const w = {}; require('vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8'), { window: w }); return (w.TR_CONFIG && w.TR_CONFIG.seo) || {}; })();
const SITE_DRAFTS_OPEN = SEO_CFG.publish === true && (SEO_CFG.includeDrafts === true || SEO_CFG.siteDrafts === true);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.txt': 'text/plain', '.mp3': 'audio/mpeg' };
/* OVERLAY: a folder whose site/ is served instead of www/'s (the stand-in brand in part 5). */
let OVERLAY = null;
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html'));
  let f = path.join(ROOT, rel);
  if (OVERLAY && /^\/site\/[^/]+\.(html|css)$|^\/site\/img\/mark\.svg$/.test(rel)) f = path.join(OVERLAY, rel);
  if (!f.startsWith(ROOT) && !(OVERLAY && f.startsWith(OVERLAY))) { res.writeHead(404); return res.end(); }
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 700) : '')); else console.log('ok', m); };
const PAGES = ['index.html', 'how-it-works.html', 'partners.html', 'pricing.html', 'about.html', 'faq.html'];
const hex = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c); return m ? '#' + [m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, '0')).join('').toUpperCase() : c; };

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const mk = async (width = 390, opts = {}) => {
    const ctx = await b.newContext(Object.assign({ viewport: { width, height: 844 }, serviceWorkers: 'block', locale: 'en-GB', timezoneId: 'Europe/London' }, opts));
    const net = { asked: [], failed: [], off: [], console: [] };
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => { net.off.push(r.request().url()); return r.abort(); });
    ctx.on('request', (r) => net.asked.push(r.url()));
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
    await p.emulateMedia({ colorScheme: null });
    check(!bad.length, 'axe: no WCAG 2.2 AA violations at 320, 390 and 1280 px, light and dark, on ' + label, bad.slice(0, 6));
  };
  /* Every image decoded (lazy ones too) before a full-page screenshot. */
  const settle = (p) => p.evaluate(async () => { await document.fonts.ready; for (const i of document.images) { i.loading = 'eager'; await i.decode().catch(() => {}); } });

  /* ---------- 1. The app as before: it never opens or links the site ---------- */
  {
    const { ctx, p, net } = await mk();
    await p.goto(URL + 'index.html');
    check(await p.evaluate(() => window.TR && window.TR.ready === true), 'the app starts as before');
    const links = [];
    for (const v of ['road', 'learn', 'me', 'match', 'trial', 'test']) {
      await p.evaluate((v) => { TR.go(v); }, v).catch(() => {});
      await p.waitForTimeout(150);
      links.push(...(await p.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')).filter((h) => /(^|\/)site\//.test(h)))));
    }
    check(links.length === 0, 'no screen of the app links to the website', links);
    check(!net.asked.some((u) => /\/site\/|site\.json/.test(u)), 'the app fetches nothing from site/ and not the website\'s wording', net.asked.filter((u) => /site/.test(u)));
    await ctx.close();
  }

  /* ---------- 2. Every page, phone and desktop ---------- */
  for (const u of PAGES) {
    const name = u.replace('.html', '');
    for (const width of [390, 1280]) {
      const { ctx, p, net } = await mk(width, { colorScheme: 'light' });
      await p.goto(URL + 'site/' + u);
      const r = await p.evaluate(() => ({
        h1: document.querySelectorAll('h1').length, lang: document.documentElement.lang, scripts: document.scripts.length,
        robots: document.querySelector('meta[name=robots]').content, title: document.title, canonical: document.querySelector('link[rel=canonical]').href,
        links: [...document.querySelectorAll('a[href], link[href], img[src]')].map((a) => a.href || a.src).filter((h) => h.startsWith(location.origin)),
        lazy: [...document.images].filter((i) => i.getBoundingClientRect().top > innerHeight * 1.5).every((i) => i.loading === 'lazy'),
        current: [...document.querySelectorAll('[aria-current="page"]')].map((a) => a.getAttribute('href'))
      }));
      if (width === 390) {
        check(r.h1 === 1 && r.lang === 'en-GB' && r.scripts === 0, `${u}: one h1, English, no script`, r);
        check(r.robots === (SITE_DRAFTS_OPEN ? 'index, follow' : 'noindex, nofollow'), `${u}: ${SITE_DRAFTS_OPEN ? 'indexable (launched with its drafts)' : 'noindex while unpublished'}`);
        check(r.title.includes(BRAND.name) && /\/site\//.test(r.canonical), `${u}: the brand in the title, canonical address`, [r.title, r.canonical]);
        check(r.lazy, `${u}: images below the fold load lazily`);
        check(r.current.length >= 1, `${u}: the current page is marked in the menu`, r.current);
        const bad = [];
        for (const h of [...new Set(r.links)]) { const res = await p.request.get(h.split('#')[0]); if (res.status() !== 200) bad.push(res.status() + ' ' + h); }
        check(!bad.length, `${u}: every link and file answers`, bad);
        await p.setViewportSize({ width: 320, height: 700 });
        check(await p.evaluate(() => document.documentElement.scrollWidth <= 320), `${u}: no horizontal scrolling at 320 px`);
        await p.setViewportSize({ width: 390, height: 844 });
      }
      await settle(p);
      await p.screenshot({ path: path.join(SHOTS, `${name}-${width === 390 ? 'phone-390' : 'desktop-1280'}.png`), fullPage: true });
      if (u === 'index.html') {
        await p.emulateMedia({ colorScheme: 'dark' });
        const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
        check(hex(bg) === BRAND.colours.dark.paper.toUpperCase(), `dark mode at ${width} px: the brand's dark paper colour`, [bg, BRAND.colours.dark.paper]);
        await p.screenshot({ path: path.join(SHOTS, `${name}-${width === 390 ? 'phone-390' : 'desktop-1280'}-dark.png`), fullPage: true });
        await p.emulateMedia({ colorScheme: null });
      }
      check(!net.off.length && !net.failed.length, `${u} at ${width} px: nothing from another site, nothing fails`, net.off.concat(net.failed));
      check(!net.console.length, `${u} at ${width} px: no console errors or warnings`, net.console);
      if (width === 390) await axe(p, u);
      await ctx.close();
    }
  }

  /* ---------- 3. Keyboard ---------- */
  for (const width of [390, 1280]) {
    const { ctx, p } = await mk(width);
    await p.goto(URL + 'site/index.html');
    await p.keyboard.press('Tab');
    check(await p.evaluate(() => document.activeElement.classList.contains('skip')), `keyboard ${width}: the skip link comes first`);
    await p.keyboard.press('Enter');
    check(await p.evaluate(() => document.activeElement.id === 'main' || location.hash === '#main'), `keyboard ${width}: the skip link goes to the content`);
    await p.goto(URL + 'site/index.html');
    await p.evaluate(() => document.querySelectorAll('a[href], summary, button').forEach((e, i) => { e.dataset.k = i; }));
    const seen = [], noRing = [];
    for (let i = 0; i < 120; i++) {
      await p.keyboard.press('Tab');
      const a = await p.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e); return { key: e.dataset.k || e.tagName, ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 }; });
      if (!a) break;
      seen.push(a.key); if (!a.ring) noRing.push(a.key);
    }
    const want = await p.evaluate(() => [...document.querySelectorAll('a[href], summary, button')].filter((e) => e.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true }) && !e.closest('details:not([open]) > :not(summary)')).length);
    check(new Set(seen).size >= want - 1, `keyboard ${width}: Tab reaches every visible link and control (${new Set(seen).size} of ${want})`);
    check(!noRing.length, `keyboard ${width}: every focused element shows a focus outline`, noRing.slice(0, 5));
    if (width === 390) {
      await p.goto(URL + 'site/index.html');
      await p.focus('.nav-narrow summary'); await p.keyboard.press('Enter');
      check(await p.evaluate(() => document.querySelector('.nav-narrow').open), 'keyboard 390: Enter opens the menu');
      await p.keyboard.press('Tab');
      check(await p.evaluate(() => !!document.activeElement.closest('.menu-list')), 'keyboard 390: Tab moves into the menu\'s links');
      await Promise.all([p.waitForURL(/how-it-works\.html$/, { timeout: 5000 }).catch(() => {}), p.keyboard.press('Enter')]);
      check(/how-it-works\.html$/.test(p.url()), 'keyboard 390: a menu link opens its page', p.url());
      await p.setViewportSize({ width: 1280, height: 844 });
      check(await p.evaluate(() => getComputedStyle(document.querySelector('.nav-narrow')).display === 'none' && getComputedStyle(document.querySelector('.nav-wide')).display !== 'none'), 'at 1280 px the menu is a row of links, not a button');
    }
    await ctx.close();
  }

  /* ---------- 4. Reduced motion ---------- */
  {
    const { ctx, p } = await mk(1280, { reducedMotion: 'reduce' });
    await p.goto(URL + 'site/index.html');
    check(await p.evaluate(() => [...document.querySelectorAll('.btn, .nav-wide a')].every((e) => parseFloat(getComputedStyle(e).transitionDuration) === 0)), 'reduced motion: no transitions');
    await ctx.close();
    const m = await mk(1280, { reducedMotion: 'no-preference' });
    await m.p.goto(URL + 'site/index.html');
    check(await m.p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.btn')).transitionDuration) > 0), 'without reduced motion, buttons ease their hover colour');
    await m.ctx.close();
  }

  /* ---------- 5. A stand-in brand ---------- */
  {
    const S = await import(path.join(__dirname, '..', 'scripts', 'site-pages.mjs'));
    const brand = Object.assign(JSON.parse(JSON.stringify(BRAND)), { name: 'Example Pets', tagline: 'Practise first, then decide.' });
    const r = await S.build({ brand });
    OVERLAY = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-site-web-'));
    for (const [f, t] of r.files) { fs.mkdirSync(path.dirname(path.join(OVERLAY, f)), { recursive: true }); fs.writeFileSync(path.join(OVERLAY, f), t); }
    const { ctx, p, net } = await mk(1280);
    const left = [];
    for (const u of PAGES) {
      await p.goto(URL + 'site/' + u);
      const src = await p.content();
      if (/trial[ -]?run/i.test(src)) left.push(u + ': ' + /.{0,40}trial[ -]?run.{0,40}/i.exec(src)[0]);
      if (u === 'index.html') check((await p.textContent('h1')) === 'Practise first, then decide.' && (await p.textContent('.logo span')) === 'Example Pets' && /^Example Pets/.test(await p.title()), 'stand-in brand: its name, tagline and title on the home page');
    }
    check(!left.length, 'stand-in brand: no "Pawprentice" left in any page\'s source', left);
    check(!net.console.length, 'stand-in brand: no console errors', net.console);
    await ctx.close();
    fs.rmSync(OVERLAY, { recursive: true, force: true }); OVERLAY = null;
  }

  /* ---------- 6. Into the app and the waitlist ---------- */
  {
    const { ctx, p } = await mk(390);
    await p.goto(URL + 'site/index.html');
    await p.click('.hero a.btn:not(.ghost)');
    await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 15000 }).catch(() => {});
    check(await p.evaluate(() => !!document.getElementById('app') && window.TR.ready === true), '"Try it free" opens the app');
    await p.goto(URL + 'site/index.html');
    await p.click('.hero a.btn.ghost'); await p.waitForLoadState();
    check(/\/join\.html$/.test(p.url()), '"Join the waitlist" opens the waitlist page', p.url());
    await ctx.close();
  }

  await b.close(); server.close();
  console.log('screenshots in ' + SHOTS);
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('All website checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
