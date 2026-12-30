/* Search pages (www/guides/, scripts/seo-pages.mjs, docs/seo.md), in the browser. Node-only checks are in
   tests/seo.test.mjs.
   1. Publish off, as shipped ("flag off"): the app starts as before, fetches nothing from guides/ or seo.json, and no
      screen links to the pages; robots.txt disallows everything, the sitemap is empty, every page is noindex.
   2. The pages (English, German and Welsh: indexes, a breed, a place with its own steps, a breed and place): one h1,
      the page's language, no script and no console or policy errors, every link and file answers, no horizontal
      scrolling at 320 px, the skip link first by keyboard, axe with no WCAG 2.2 AA violations at 320 and 1280 px in
      light and dark; "Try a 3-day puppy trial" opens the app.
   3. Published on a stand-in domain with one breed page's items approved: that page is index, follow with Article
      data the browser reads without a policy error, the others stay noindex; the sitemap lists only it and the
      index; robots.txt allows /guides/ and names the sitemap.
   4. Topic guides (the sample above has three, one per language): the lesson clip loads nothing before a play and
      has captions; "Open lesson N in the app" opens the Learn screen and the breed matcher button the matcher (flag
      off: features/guides/links.js is never fetched). guideLinks on (config.js, and the pages built with it): the
      button opens that lesson's cards and the game link its exercise; an unknown #lesson= opens the Learn list.
   5. The rescue guides' share pictures (rescue is off as shipped, so none is committed): drawn by
      scripts/guide-images.mjs with rescue on (a copy of config.js) into a copy of guides/og/, only the six rescue
      pictures are drawn, each with the adult dog's face (art2/face.js adultFace, read from the drawing page), 1200 x
      630, and not the puppy's (their art differs from a puppy guide's in the same mood); the puppy pictures are
      left byte for byte as they were.
   Run with: NODE_PATH=$(npm root -g) node tests/seo.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.txt': 'text/plain' };
/* OVERLAY: a folder whose guides/ and robots.txt are served instead of www/'s (the published build in part 3). */
let OVERLAY = null;
/* CONFIG: config.js as served (part 4 switches guideLinks on). */
let CONFIG = null;
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html'));
  if (CONFIG && rel === '/config.js') { res.writeHead(200, { 'Content-Type': TYPES['.js'] }); return res.end(CONFIG); }
  let f = path.join(ROOT, rel);
  if (OVERLAY && /^\/(guides\/|robots\.txt$)/.test(rel)) f = path.join(OVERLAY, rel);
  if (!f.startsWith(ROOT) && !(OVERLAY && f.startsWith(OVERLAY))) { res.writeHead(404); return res.end(); }
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 700) : '')); else console.log('ok', m); };

const SAMPLE = ['guides/', 'guides/labrador-retriever.html', 'guides/scotland.html', 'guides/labrador-retriever-in-wales.html', 'guides/de/', 'guides/de/wales.html', 'guides/cy/', 'guides/cy/labrador-retriever-in-wales.html',
  'guides/how-to-toilet-train-a-puppy.html', 'guides/de/how-to-buy-a-puppy-safely.html', 'guides/cy/puppy-body-language.html'];
/* The launch (npm run launch, docs/launch.md) may index pages with drafts: then they are index, follow. Nothing is
   approved yet, so otherwise every page stays noindex. */
const SEO_CFG = (() => { const w = {}; require('vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8'), { window: w }); return (w.TR_CONFIG && w.TR_CONFIG.seo) || {}; })();
const GUIDE_DRAFTS_OPEN = SEO_CFG.publish === true && SEO_CFG.includeDrafts === true;
const LANG = (u) => (/guides\/de\//.test(u) ? 'de-DE' : /guides\/cy\//.test(u) ? 'cy-GB' : 'en-GB');

(async () => {
  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const mk = async (width = 390) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block', locale: 'en-GB', timezoneId: 'Europe/London' });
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
    for (const scheme of ['light', 'dark']) for (const width of [320, 1280]) {
      await p.emulateMedia({ colorScheme: scheme }); await p.setViewportSize({ width, height: 844 });
      const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
      for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(`${scheme} ${width}: ${v.id} ${n.target.join(' ')}`);
    }
    await p.emulateMedia({ colorScheme: null });
    check(!bad.length, 'axe: no WCAG 2.2 AA violations at 320 and 1280 px, light and dark, on ' + label, bad.slice(0, 6));
  };

  /* ---------- 1. Publish off, as shipped: the app is unchanged and never reaches the pages ---------- */
  {
    const { ctx, p, net } = await mk();
    await p.goto(URL + 'index.html');
    check(await p.evaluate(() => window.TR && window.TR.ready === true), 'publish off: the app starts as before');
    const views = ['road', 'learn', 'me', 'match', 'local'];
    const links = [];
    for (const v of views) {
      await p.evaluate((v) => { TR.go(v); }, v).catch(() => {});
      await p.waitForTimeout(150);
      links.push(...(await p.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')).filter((h) => /guides\//.test(h)))));
    }
    check(links.length === 0, 'publish off: no screen of the app links to the search pages (' + views.join(', ') + ')', links);
    check(!net.asked.some((u) => /\/guides\/|seo\.json/.test(u)), 'publish off: the app fetches nothing from guides/ and not the pages\' wording', net.asked.filter((u) => /guides|seo/.test(u)));
    check(!net.asked.some((u) => /features\/guides\//.test(u)), 'guideLinks off: features/guides/links.js is never fetched');
    const robots = await (await p.request.get(URL + 'robots.txt')).text();
    check(robots.replace(/^#.*\n/gm, '') === 'User-agent: *\nDisallow: /\n', 'publish off: robots.txt disallows everything, as before', robots);
    const sm = await (await p.request.get(URL + 'guides/sitemap.xml')).text();
    check(/<urlset/.test(sm) && !/<url>/.test(sm), 'publish off: the sitemap lists nothing');
    await ctx.close();
  }

  /* ---------- 2. The pages ---------- */
  for (const u of SAMPLE) {
    const { ctx, p, net } = await mk();
    await p.goto(URL + u);
    const r = await p.evaluate(() => ({
      h1: document.querySelectorAll('h1').length, lang: document.documentElement.lang, scripts: [...document.scripts].filter((s) => s.type !== 'application/ld+json').length,
      robots: document.querySelector('meta[name=robots]').content, canonical: document.querySelector('link[rel=canonical]').href, title: document.title,
      links: [...document.querySelectorAll('a[href]')].map((a) => a.href).filter((h) => h.startsWith(location.origin)),
      cta: [...document.querySelectorAll('.cta a.btn')].map((a) => a.textContent)
    }));
    check(r.h1 === 1 && r.lang === LANG(u) && r.scripts === 0, `${u}: one h1, lang ${LANG(u)}, no script`, r);
    check(r.robots === (GUIDE_DRAFTS_OPEN ? 'index, follow' : 'noindex, nofollow'), `${u}: ${GUIDE_DRAFTS_OPEN ? 'indexable (launched with drafts)' : 'noindex while unpublished'}`);
    check(/\/guides\//.test(r.canonical) && r.title.length > 10, `${u}: canonical and title`, r.canonical);
    check(r.cta.length === 1, `${u}: one main button into the app`, r.cta);
    const bad = [];
    for (const h of [...new Set(r.links)]) { const res = await p.request.get(h.split('#')[0]); if (res.status() !== 200) bad.push(res.status() + ' ' + h); }
    check(!bad.length && !net.failed.length && !net.off.length, `${u}: every link and file answers, nothing off-site`, bad.concat(net.failed, net.off));
    check(!net.console.length, `${u}: no console errors or warnings (Content-Security-Policy included)`, net.console);
    await p.setViewportSize({ width: 320, height: 700 });
    check(await p.evaluate(() => document.documentElement.scrollWidth <= 320), `${u}: no horizontal scrolling at 320 px`);
    await p.keyboard.press('Tab');
    check(await p.evaluate(() => document.activeElement.classList.contains('skip')), `${u}: the skip link comes first by keyboard`);
    await p.keyboard.press('Enter');
    check(await p.evaluate(() => document.activeElement.id === 'main' || location.hash === '#main'), `${u}: the skip link goes to the content`);
    await axe(p, u);
    await ctx.close();
  }
  {
    const { ctx, p } = await mk();
    await p.goto(URL + 'guides/de/labrador-retriever-in-wales.html');
    await p.click('a.btn');
    await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 15000 }).catch(() => {});
    check(await p.evaluate(() => !!document.getElementById('app') && window.TR.ready === true), '"Try a 3-day puppy trial" opens the app (from a German page, two folders down)');
    await ctx.close();
  }

  /* ---------- 3. Published on a stand-in domain, one breed page approved ---------- */
  {
    const L = await import(path.join(__dirname, '..', 'scripts', 'review', 'lib.mjs'));
    const { build } = await import(path.join(__dirname, '..', 'scripts', 'seo-pages.mjs'));
    const brand = Object.assign(JSON.parse(fs.readFileSync(path.join(ROOT, 'brand.json'), 'utf8')), { siteUrl: 'https://puppy.example.test/' });
    const config = L.readConfig(path.join(ROOT, 'config.js')); config.seo = Object.assign({}, config.seo, { publish: true });
    const shown = (await build({ brand })).pages.filter((x) => x.path === 'guides/labrador-retriever.html' || x.path === 'guides/index.html').flatMap((x) => x.units).filter((r) => !/^breeds\/(?!lab$)/.test(r));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-seo-web-'));
    const content = path.join(dir, 'content'); fs.cpSync(path.join(ROOT, 'content'), content, { recursive: true });
    const P = await L.loadPlan(), { content: data, files } = L.readContent(content, 'en');
    for (const [name, d] of Object.entries(data)) { if (P.isSkipped(name)) continue; let ch = false; for (const u of P.units(name, d)) if (shown.includes(u.ref)) { Object.assign(u.item, { status: 'approved', reviewer: 'AB (vet)', reviewedAt: '2026-12-20' }); ch = true; } if (ch) L.writeJson(files[name], d); }
    const r = await build({ config, brand, content });
    OVERLAY = path.join(dir, 'site');
    for (const [f, t] of r.files) { fs.mkdirSync(path.dirname(path.join(OVERLAY, f)), { recursive: true }); fs.writeFileSync(path.join(OVERLAY, f), t); }
    const { ctx, p, net } = await mk(1280);
    await p.goto(URL + 'guides/labrador-retriever.html');
    const got = await p.evaluate(() => ({ robots: document.querySelector('meta[name=robots]').content, ld: JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent), draft: !!document.querySelector('.draft, .flag'), reviewed: document.querySelector('.intro .small').textContent }));
    check(got.robots === 'index, follow' && got.ld['@type'] === 'Article' && got.ld.dateModified === '2026-12-20' && !got.draft && /20 December 2026/.test(got.reviewed), 'published: the approved breed page is indexable, with Article data, no draft notices and its review date', got);
    check(!net.console.length, 'published: the structured data causes no Content-Security-Policy error', net.console);
    await axe(p, 'a published page');
    await p.goto(URL + 'guides/labrador-retriever-in-wales.html');
    check(await p.evaluate(() => document.querySelector('meta[name=robots]').content === 'noindex, nofollow' && !document.querySelector('script[type="application/ld+json"]')), 'published: a page with draft items stays noindex, without structured data');
    const sm = await (await p.request.get(URL + 'guides/sitemap.xml')).text();
    const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
    check(JSON.stringify(locs) === JSON.stringify(['https://puppy.example.test/guides/', 'https://puppy.example.test/guides/labrador-retriever.html']), 'published: the sitemap lists only the indexable pages', locs);
    const bad = [];
    for (const l of locs) { const res = await p.request.get(l.replace('https://puppy.example.test/', URL)); if (res.status() !== 200) bad.push(l); }
    check(!bad.length, 'published: every sitemap address is a page that exists', bad);
    const robots = await (await p.request.get(URL + 'robots.txt')).text();
    check(/^Allow: \/guides\/$/m.test(robots) && /^Disallow: \/$/m.test(robots) && /^Sitemap: https:\/\/puppy\.example\.test\/guides\/sitemap\.xml$/m.test(robots), 'published: robots.txt allows the search pages only and names the sitemap', robots);
    await ctx.close();
    OVERLAY = null; fs.rmSync(dir, { recursive: true, force: true });
  }

  /* ---------- 4. Topic guides: the clip, and the links into the app ---------- */
  {
    const { ctx, p, net } = await mk();
    await p.goto(URL + 'guides/how-to-toilet-train-a-puppy.html');
    const v = await p.evaluate(() => { const v = document.querySelector('video'); const tr = v && v.querySelector('track'); return v && { preload: v.preload, controls: v.controls, autoplay: v.autoplay, track: tr && tr.kind, def: tr && tr.default, label: v.getAttribute('aria-labelledby'), w: v.getBoundingClientRect().width }; });
    check(v && v.preload === 'none' && v.controls && !v.autoplay && v.track === 'captions' && v.def && v.label === 'clip' && v.w > 200, 'guide: the lesson clip has captions on, controls, and does not play by itself', v);
    await p.waitForTimeout(300);
    check(!net.asked.some((x) => /clip\.mp4/.test(x)), 'guide: the clip itself does not load before a play (the poster and the captions only)', net.asked.filter((x) => /video\//.test(x)));
    check(await p.evaluate(() => [...document.querySelectorAll('section.lesson p[data-ref]')].length >= 4 && [...document.querySelectorAll('section.lesson .item')].every((i) => !!i.querySelector('.flag'))), 'guide: the lesson cards, each with its draft notice');
    await p.click('a.btn.ghost');
    await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 15000 }).catch(() => {});
    check(await p.evaluate(() => TR.S.view === 'learn'), '"Open lesson 5 in the app" (flag off) opens the Learn screen', await p.evaluate(() => window.TR && TR.S && TR.S.view));
    check(!net.asked.some((u) => /features\/guides\//.test(u)), 'guideLinks off: the app opened from a guide does not fetch features/guides/links.js');
    await p.goto(URL + 'guides/cy/puppy-body-language.html');
    await p.click('.cta a.btn');
    await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 15000 }).catch(() => {});
    check(await p.evaluate(() => TR.S.view === 'match'), 'the breed matcher button opens the matcher (from a Welsh guide)', await p.evaluate(() => window.TR && TR.S && TR.S.view));
    await ctx.close();
  }
  {
    const L = await import(path.join(__dirname, '..', 'scripts', 'review', 'lib.mjs'));
    const { build } = await import(path.join(__dirname, '..', 'scripts', 'seo-pages.mjs'));
    const src = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
    CONFIG = src.replace(/guideLinks: false/, 'guideLinks: true');
    const config = L.readConfig(path.join(ROOT, 'config.js')); config.flags = Object.assign({}, config.flags, { guideLinks: true });
    const r = await build({ config });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-seo-links-'));
    OVERLAY = dir;
    for (const [f, t] of r.files) { fs.mkdirSync(path.dirname(path.join(OVERLAY, f)), { recursive: true }); fs.writeFileSync(path.join(OVERLAY, f), t); }
    const { ctx, p, net } = await mk();
    await p.goto(URL + 'guides/how-to-buy-a-puppy-safely.html');
    check(await p.evaluate(() => document.querySelector('a.btn.ghost').getAttribute('href') === '../#lesson=3'), 'guideLinks on: the guide links to #lesson=3');
    await p.click('a.btn.ghost');
    await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 15000 }).catch(() => {});
    await p.waitForSelector('#dcard', { timeout: 10000 }).catch(() => {});
    check(await p.evaluate(() => TR.S.view === 'learn' && TR.S.learn.open === 3 && !!document.getElementById('dcard') && location.hash === '#learn'), 'guideLinks on: "Open lesson 3 in the app" opens lesson 3\'s cards', await p.evaluate(() => ({ view: TR.S.view, open: TR.S.learn.open, hash: location.hash })));
    check(net.asked.some((u) => /features\/guides\/links\.js/.test(u)), 'guideLinks on: features/guides/links.js is loaded');
    await p.goto(URL + 'guides/how-to-buy-a-puppy-safely.html');
    await p.click('text=Exercise: spot the dodgy advert');
    await p.waitForFunction(() => window.TR && window.TR.ready === true && TR.S.view === 'learn', null, { timeout: 15000 }).catch(() => {});
    check(await p.evaluate(() => TR.S.view === 'learn' && TR.S.learn.open === 'ad'), 'guideLinks on: the game link opens the exercise', await p.evaluate(() => ({ view: TR.S.view, open: TR.S.learn.open })));
    await p.evaluate(() => { location.hash = 'lesson=99'; });
    await p.waitForFunction(() => location.hash === '#learn' && TR.S.learn.open === null, null, { timeout: 5000 }).catch(() => {});
    check(await p.evaluate(() => TR.S.view === 'learn' && TR.S.learn.open === null), 'guideLinks on: an unknown #lesson= opens the Learn list', await p.evaluate(() => ({ view: TR.S.view, open: TR.S.learn.open })));
    const noise = net.console.filter((m) => !/Service Worker registration blocked by Playwright/.test(m));
    check(!noise.length, 'guideLinks on: no console errors or warnings', noise);
    await ctx.close();
    OVERLAY = null; CONFIG = null; fs.rmSync(dir, { recursive: true, force: true });
  }

  /* ---------- 5. The rescue guides' share pictures: the adult dog ---------- */
  {
    const { spawnSync } = require('child_process');
    const L = await import(path.join(__dirname, '..', 'scripts', 'review', 'lib.mjs'));
    const { build, TOPICS } = await import(path.join(__dirname, '..', 'scripts', 'seo-pages.mjs'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-seo-rescue-'));
    const cfg = path.join(dir, 'config.js');
    fs.writeFileSync(cfg, fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8').replace(/rescue: false/, 'rescue: true'));
    const config = L.readConfig(cfg);
    check(config.flags.rescue === true, 'rescue pictures: the copy of config.js has rescue on');
    const { images } = await build({ config });
    const slugs = TOPICS.filter((t) => t.course === 'rescue').map((t) => t.slug);
    const rescue = images.filter((i) => slugs.some((s) => i.file.endsWith('/' + s + '.png') || i.file.endsWith('-' + s + '.png')));
    check(rescue.length === 6 && rescue.every((i) => i.draw.face === 'adult'), 'rescue pictures: six (en, de, cy), each to show the adult dog', rescue.map((i) => [i.file, i.draw.face]));
    check(images.filter((i) => !rescue.includes(i)).every((i) => i.draw.face !== 'adult'), 'rescue pictures: no other guide shows the adult dog');
    const out = path.join(dir, 'www');
    fs.cpSync(path.join(ROOT, 'guides', 'og'), path.join(out, 'guides', 'og'), { recursive: true });
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'guide-images.mjs'), '--config', cfg, '--out', out], { encoding: 'utf8', env: process.env, timeout: 300000 });
    check(r.status === 0, 'rescue pictures: guide-images.mjs runs with rescue on', (r.stderr || '').slice(-600));
    const drew = (r.stdout || '').split('\n').filter((l) => l.startsWith('drew '));
    check(drew.length === rescue.length && rescue.every((i) => drew.includes('drew ' + i.file + ' (adult dog)')), 'rescue pictures: only the rescue ones are drawn, each with the adult dog\'s face', drew);
    const pngSize = (f) => { const x = fs.readFileSync(f); return [x.readUInt32BE(16), x.readUInt32BE(20)]; };
    check(rescue.every((i) => fs.existsSync(path.join(out, i.file)) && pngSize(path.join(out, i.file)).join('x') === '1200x630'), 'rescue pictures: 1200 x 630');
    const pup = images.filter((i) => i.draw.face === 'puppy');
    check(pup.every((i) => fs.readFileSync(path.join(out, i.file)).equals(fs.readFileSync(path.join(ROOT, i.file)))), 'rescue pictures: the puppy pictures are unchanged, byte for byte');
    /* the art circle of a rescue picture against a puppy guide's in the same mood: a different face */
    const mine = rescue.find((i) => i.draw.mood === 'happy'), theirs = pup.find((i) => i.draw.mood === 'happy');
    const { ctx, p } = await mk();
    const diff = await p.evaluate(async ([a, c]) => {
      const px = async (src) => { const img = new Image(); img.src = src; await img.decode(); const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 630; const g = cv.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(737, 118, 380, 380).data; };
      const [x, y] = [await px(a), await px(c)];
      let n = 0; for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 48) n++;
      return n / (x.length / 4);
    }, [mine, theirs].map((i) => 'data:image/png;base64,' + fs.readFileSync(path.join(out, i.file)).toString('base64')));
    check(mine && theirs && diff > 0.03, 'rescue pictures: the face differs from the puppy\'s in the same mood (share of art pixels changed)', diff);
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  await b.close(); server.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('All search page checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
