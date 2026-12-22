/* Service status (statusBanner flag, off by default; config.js statusText; status.html; docs/status.md), and the AI
   helper's "resting" answer (worker/ask spend cap; js/ask.js).
   Checks:
   1. Flag off, with a notice in config.js: the banner module and its wording are never fetched, no banner, the screen
      is as before. Flag on with no notice: nothing fetched either. The remote switches may only turn it off.
   2. Flag on with a notice, English, 390 px: a labelled region between the top bar and the screen, after the first
      screen; the notice as plain text (markup in config.js stays text); a link to status.html; Dismiss by keyboard
      hides it, focus goes to the screen, and it stays hidden after a reload for that notice only: a changed notice
      shows again. A render does not remove or duplicate it.
   3. German and Welsh: the banner's wording translated; a notice given per language in that language; English
      used when there is none, marked lang="en".
   4. 320 px, light and dark: nothing wider than the screen; axe (WCAG 2.2 AA) finds nothing; reduced motion.
   5. status.html: no notice (everything normal) and with a notice, in en, de and cy (?lang= and the app's saved
      language), at 320 px light and dark, axe; the notice set as text; a German page with an English-only notice
      marks it lang="en-GB"; the page reads without JavaScript.
   6. The AI helper resting: a stand-in Worker answers 503 { resting: true }; the question box shows the resting
      message in the page's language (en and de), not the Worker's English.
   Run with: NODE_PATH=$(npm root -g) node tests/status.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const web = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 40 };
const LOCALE = { en: 'en-GB', de: 'de-DE', cy: 'cy-GB' };
const NOTICE = 'The AI helper is slow today. <b>We are on it.</b>';
const ASK = 'https://ask.example.test/ask';
const STRINGS = Object.fromEntries(['en', 'de', 'cy'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings-status.json'), 'utf8'))]));
const MAIN = Object.fromEntries(['en', 'de', 'cy'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings.json'), 'utf8'))]));
const plain = (s) => String(s).replace(/[\u2060\u00a0]/g, (c) => (c === '\u00a0' ? ' ' : ''));

(async () => {
  await new Promise((r) => web.listen(0, r));
  const URL = 'http://localhost:' + web.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };
  const mk = async ({ flags = {}, statusText = '', lang = 'en', width = 390, scheme = 'light', reducedMotion = 'no-preference', save = SAVE, page = '', ask = null, js = true } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, timezoneId: 'Europe/London', locale: LOCALE[lang], colorScheme: scheme, reducedMotion, serviceWorkers: 'block', javaScriptEnabled: js });
    if (save) await ctx.addInitScript(({ s, lang }) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(Object.assign({}, s, { locale: lang }))); } }, { s: save, lang });
    const body = CONFIG + `\nObject.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ locales: ['en', 'de', 'cy'] }, flags))});`
      + `\nwindow.TR_CONFIG.statusText = ${JSON.stringify(statusText)};` + (ask ? `\nwindow.TR_CONFIG.askUrl = ${JSON.stringify(ASK)};` : '');
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => {
      if (ask && r.request().url().startsWith(ASK)) return ask(r);
      return r.fulfill({ status: 204, body: '' });
    });
    const p = await ctx.newPage();
    if (!page) require('./lib/ready')(p);
    p.fetched = [];
    p.on('request', (r) => p.fetched.push(r.url()));
    p.on('pageerror', (e) => errs.push(`FAIL uncaught (${lang} ${width}px ${scheme}): ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(`FAIL console error (${lang} ${width}px): ${m.text().slice(0, 300)}`); });
    await p.goto(URL + page);
    if (!page) { await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 30000 }); await p.waitForTimeout(300); }
    return { ctx, p };
  };
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(`${v.id} ${n.target.join(' ')} ${n.html.slice(0, 120)}`);
    check(!bad.length, `axe (WCAG 2.2 AA) finds nothing: ${label}`, bad);
  };
  const wide = (p) => p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > document.documentElement.clientWidth + 1; }).map((e) => e.tagName + '.' + e.className).slice(0, 5));
  const bar = (p) => p.evaluate(() => {
    const s = document.getElementById('st-bar'); if (!s) return null;
    const h = document.getElementById(s.getAttribute('aria-labelledby') || '');
    const t = s.querySelector('.st-text'), a = s.querySelector('a'), btn = s.querySelector('button');
    return { role: s.getAttribute('role'), label: h ? h.textContent : '', text: t.textContent, lang: t.getAttribute('lang'), html: t.innerHTML, href: a && a.getAttribute('href'), more: a && a.textContent, btn: btn && btn.textContent,
      before: s.nextElementSibling && s.nextElementSibling.id, after: s.previousElementSibling && s.previousElementSibling.id, live: s.getAttribute('aria-live'), count: document.querySelectorAll('#st-bar').length };
  });

  /* ---------- 1. Flag off; flag on with no notice; remote switches ---------- */
  {
    const { ctx, p } = await mk({ statusText: NOTICE });
    check(!p.fetched.some((u) => /features\/status\/|strings-status/.test(u)), 'flag off (a notice in config.js): the banner module and its wording are never fetched');
    check(await bar(p) === null && !(await p.$('#st-style')), 'flag off: no banner and no banner styles');
    const road = await p.evaluate(() => [document.getElementById('top').nextElementSibling.id, !!document.querySelector('#view .stop, #view [data-stop]')]);
    check(road[0] === 'view' && road[1], 'flag off: the screen sits straight under the top bar, as before', road);
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: { statusBanner: true }, statusText: '' });
    check(!p.fetched.some((u) => /features\/status\/|strings-status/.test(u)) && await bar(p) === null, 'flag on, statusText empty: nothing fetched, no banner');
    await ctx.close();
  }
  {
    const rf = await import(require('url').pathToFileURL(path.join(ROOT, 'js/app/core/remote-flags.js')).href);
    check(JSON.stringify(rf.REMOTE_POLICY.statusBanner) === JSON.stringify({ off: true, on: false }), 'remote switches: statusBanner may only be switched off', rf.REMOTE_POLICY.statusBanner);
    const flagsSrc = fs.readFileSync(path.join(ROOT, 'js/app/core/flags.js'), 'utf8');
    check(/statusBanner: false/.test(flagsSrc) && /statusBanner: false/.test(CONFIG) && /statusText: ""/.test(CONFIG), 'shipped off: statusBanner false in flags.js and config.js, statusText empty');
  }

  /* ---------- 2. Flag on with a notice, English ---------- */
  {
    const { ctx, p } = await mk({ flags: { statusBanner: true }, statusText: NOTICE });
    await p.waitForSelector('#st-bar');
    const s = await bar(p);
    check(s.role === 'region' && s.label === STRINGS.en['status.banner.title'] && !s.live, 'a labelled region ("Service notice"), not a live region', s);
    check(s.text === NOTICE && !/<b>/.test(s.html.replace(/&lt;b&gt;/g, '')) && !(await p.$('#st-bar b')), 'the notice as plain text: markup in config.js stays text', s.html);
    check(s.after === 'top' && s.before === 'view', 'between the top bar and the screen', s);
    check(s.href === 'status.html' && s.more === STRINGS.en['status.banner.more'] && s.btn === STRINGS.en['status.banner.dismiss'], 'a link to the status page and a Dismiss button', s);
    check(!s.lang, 'English page, English notice: no lang mark');
    await p.evaluate(() => { TR.S.view = 'learn'; TR.render(); TR.S.view = 'road'; TR.render(); });
    check((await bar(p)).count === 1, 'renders keep one banner');
    /* keyboard: Tab to Dismiss, Enter */
    await p.focus('#st-bar a');
    await p.keyboard.press('Tab');
    check(await p.evaluate(() => document.activeElement && document.activeElement.dataset.act === 'stdismiss'), 'Dismiss is reached by Tab from the link');
    const ring = await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
    check(ring && ring !== 'none', 'a visible focus outline on Dismiss', ring);
    await p.keyboard.press('Enter');
    check(await bar(p) === null, 'Dismiss hides the banner');
    check(await p.evaluate(() => document.activeElement && document.activeElement.id === 'view'), 'focus goes to the screen');
    await p.reload(); await p.waitForFunction(() => window.TR && window.TR.ready === true); await p.waitForTimeout(500);
    check(await bar(p) === null, 'after a reload the dismissed notice stays hidden');
    await ctx.close();
    /* the same device, a changed notice */
    const c2 = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await c2.addInitScript(({ s }) => { localStorage.setItem('trialrun.v1', JSON.stringify(s)); localStorage.setItem('trialrun.status.v1', JSON.stringify({ dismissed: 'nope' })); }, { s: SAVE });
    await c2.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + '\nwindow.TR_CONFIG.flags.statusBanner = true; window.TR_CONFIG.statusText = "Planned work tonight.";' }));
    await c2.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ status: 204, body: '' }));
    const q = await c2.newPage(); require('./lib/ready')(q);
    await q.goto(URL); await q.waitForSelector('#st-bar');
    check((await bar(q)).text === 'Planned work tonight.', 'a new or changed notice shows again after an earlier one was dismissed');
    await c2.close();
  }

  /* ---------- 3. German and Welsh ---------- */
  for (const lang of ['de', 'cy']) {
    {
      const { ctx, p } = await mk({ lang, flags: { statusBanner: true }, statusText: { en: 'English notice.', de: 'Deutscher Hinweis.', cy: 'Hysbysiad Cymraeg.' } });
      await p.waitForSelector('#st-bar');
      const s = await bar(p);
      check(plain(s.label) === STRINGS[lang]['status.banner.title'] && plain(s.btn) === STRINGS[lang]['status.banner.dismiss'] && plain(s.more) === STRINGS[lang]['status.banner.more'], `${lang}: the banner's wording is translated`, s);
      check(s.text === (lang === 'de' ? 'Deutscher Hinweis.' : 'Hysbysiad Cymraeg.') && !s.lang, `${lang}: the notice in ${lang}, when config.js has one`, s);
      await ctx.close();
    }
    {
      const { ctx, p } = await mk({ lang, flags: { statusBanner: true }, statusText: { en: 'English only.' } });
      await p.waitForSelector('#st-bar');
      const s = await bar(p);
      check(s.text === 'English only.' && s.lang === 'en', `${lang}: an English-only notice is shown, marked lang="en"`, s);
      await ctx.close();
    }
  }

  /* ---------- 4. 320 px, light and dark; reduced motion ---------- */
  for (const scheme of ['light', 'dark']) {
    for (const lang of ['en', 'cy']) {
      const { ctx, p } = await mk({ lang, width: 320, scheme, reducedMotion: 'reduce', flags: { statusBanner: true }, statusText: 'A rather long notice about the AI helper resting for the day while we sort out a problem with our supplier, back tomorrow morning.' });
      await p.waitForSelector('#st-bar');
      check(!(await wide(p)).length, `320 px ${scheme} ${lang}: nothing wider than the screen`, await wide(p));
      const anims = await p.evaluate(() => document.getAnimations().filter((a) => { const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : {}; return t.iterations !== Infinity && a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#st-bar'); }).length);
      check(anims === 0, `320 px ${scheme} ${lang}: the banner does not animate`);
      const target = await p.$eval('#st-bar button', (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
      check(target[0] >= 44 && target[1] >= 44, `320 px ${scheme} ${lang}: Dismiss is at least 44 by 44 px`, target);
      await axe(p, `the app with the banner, 320 px ${scheme} ${lang}`);
      await ctx.close();
    }
  }

  /* ---------- 5. status.html ---------- */
  {
    const page = async (o) => mk(Object.assign({ page: 'status.html', save: null }, o));
    const read = (p) => p.evaluate(() => ({ lang: document.documentElement.lang, h1: document.querySelector('h1').textContent, ok: !document.getElementById('st-ok').hidden, notice: !document.getElementById('st-notice').hidden,
      text: document.getElementById('st-text').textContent, textLang: document.getElementById('st-text').getAttribute('lang'), bold: !!document.querySelector('#st-text b'), current: (document.querySelector('[aria-current]') || {}).textContent, title: document.title }));
    {
      const { ctx, p } = await page({});
      const r = await read(p);
      check(r.ok && !r.notice && r.lang === 'en-GB' && r.h1 === 'Service status' && r.current === 'English', 'status.html with no notice: "Everything is running normally", in English', r);
      await ctx.close();
    }
    {
      const { ctx, p } = await page({ statusText: NOTICE });
      const r = await read(p);
      check(!r.ok && r.notice && r.text === NOTICE && !r.bold && !r.textLang, 'status.html with a notice: the notice as plain text, the "normal" box hidden', r);
      await ctx.close();
    }
    for (const lang of ['de', 'cy']) {
      for (const via of ['param', 'saved']) {
        const { ctx, p } = await mk({ page: via === 'param' ? 'status.html?lang=' + lang : 'status.html', save: via === 'saved' ? SAVE : null, lang: via === 'saved' ? lang : 'en', statusText: { en: 'English only.' } });
        await p.waitForFunction((l) => document.documentElement.lang.startsWith(l), lang, { timeout: 5000 }).catch(() => {});
        const r = await read(p);
        check(r.lang === LOCALE[lang] && r.h1 === STRINGS[lang]['status.page.title'] && r.title.startsWith(STRINGS[lang]['status.page.title']), `status.html in ${lang} (${via === 'param' ? '?lang=' : 'the app\'s saved language'})`, r);
        check(r.notice && r.text === 'English only.' && r.textLang === 'en-GB', `status.html in ${lang}: an English-only notice marked lang="en-GB"`, r);
        await ctx.close();
      }
    }
    for (const scheme of ['light', 'dark']) {
      for (const [lang, text] of [['en', ''], ['de', { de: 'Heute Abend Wartungsarbeiten von 22 bis 23 Uhr.' }], ['cy', 'Planned work tonight between 10pm and 11pm, the AI helper may be slow.']]) {
        const { ctx, p } = await page({ page: 'status.html?lang=' + lang, width: 320, scheme, statusText: text });
        await p.waitForTimeout(300);
        check(!(await wide(p)).length, `status.html 320 px ${scheme} ${lang}: nothing wider than the screen`, await wide(p));
        const small = await p.evaluate(() => [...document.querySelectorAll('.st-langs a')].filter((a) => a.getBoundingClientRect().height < 44).length);
        check(small === 0, `status.html 320 px ${scheme} ${lang}: the language links are 44 px tall`);
        await axe(p, `status.html 320 px ${scheme} ${lang} ${text ? 'with a notice' : 'no notice'}`);
        await ctx.close();
      }
    }
    {
      const { ctx, p } = await page({ js: false, statusText: NOTICE });
      const r = await p.evaluate(() => ({ h1: document.querySelector('h1').textContent, support: !!document.querySelector('a[href="support.html"]') }));
      check(r.h1 === 'Service status' && r.support, 'status.html without JavaScript: readable in English, with the support link', r);
      await ctx.close();
    }
    const html = fs.readFileSync(path.join(ROOT, 'status.html'), 'utf8');
    check(/http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self';/.test(html) && /noindex/.test(html), 'status.html: strict Content-Security-Policy (scripts from the site only), noindex');
  }

  /* ---------- 6. The AI helper resting ---------- */
  for (const lang of ['en', 'de']) {
    const ask = (r) => (r.request().method() === 'OPTIONS'
      ? r.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } })
      : r.fulfill({ status: 503, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Retry-After': '3600' }, body: JSON.stringify({ error: "The helper is resting right now. Please try again later. If you're worried about your pet's health, call your vet.", resting: true }) }));
    const { ctx, p } = await mk({ lang, ask });
    await p.evaluate(() => { TR.S.view = 'learn'; TR.render(); });
    await p.waitForSelector('#tr-ask-q');
    await p.fill('#tr-ask-q', 'When can my puppy go for walks?');
    await p.click('.tr-ask button[type=submit]');
    await p.waitForSelector('.tr-ask .alert');
    const msg = plain(await p.textContent('.tr-ask .alert'));
    check(msg === MAIN[lang]['ask.helper_resting'], `${lang}: a resting helper says so in the page's language`, msg);
    await ctx.close();
  }

  await b.close(); web.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('status: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
