// Browser checks for the public pages: join, verify, privacy, terms, and the QR helper.
// Run: node tests/pages.js   (set JOIN_SHOT=/path/to/file.png to choose where the join screenshot goes)
// Supabase and Cloudflare are never contacted: config.js is replaced per test and their endpoints are stubbed with page.route.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');

const ROOT = path.join(__dirname, '..', 'www');
const SHOT = process.env.JOIN_SHOT || path.join(__dirname, 'shots', 'pages-join.png');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

const SB = 'https://fake-project.supabase.co';
const KEY = 'test-anon-key';
const EMPTY = { supabaseUrl: '', supabaseAnonKey: '', askUrl: '', turnstileSiteKey: '', posthogKey: '', posthogHost: 'https://eu.i.posthog.com', sentryDsn: '', siteUrl: '' };
const FAKE = { ...EMPTY, supabaseUrl: SB, supabaseAnonKey: KEY, siteUrl: 'https://example.org/' };
const CONSENT = 'Yes, send me occasional emails with news, tips and offers from Trial Run. I can unsubscribe at any time.';
const VIEWPORTS = [{ width: 390, height: 844 }, { width: 1280, height: 800 }];
const PAGES = ['join.html', 'privacy.html', 'terms.html', 'verify.html'];
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey, authorization, content-type, prefer', 'access-control-allow-methods': 'POST, OPTIONS' };

let BASE, browser, passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('ok  ', name); }
  catch (e) { failures.push(name); console.log('FAIL', name, '\n     ', String(e && e.message || e).split('\n').join('\n      ')); }
}

// A fresh page with a given config. Records console errors, page errors, Supabase calls and any other off-site request.
async function open(config, viewport = VIEWPORTS[0], stubs = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  require('./lib/ready')(p);
  const log = { errors: [], calls: [], external: [] };
  p.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  p.on('console', (m) => {
    if (m.type() !== 'error') return;
    // Stubbed failures (500s, aborted requests) are expected to log a resource error; anything else is a real error.
    if (/Failed to load resource/.test(m.text()) && (m.location().url || '').startsWith(SB)) return;
    log.errors.push('console: ' + m.text());
  });
  await ctx.route('**/*', async (route) => {
    const req = route.request(), url = req.url();
    if (url.startsWith(BASE + 'config.js')) return route.fulfill({ contentType: 'text/javascript', body: 'window.TR_CONFIG = ' + JSON.stringify(config) + ';' });
    if (url.startsWith(BASE)) return route.continue();
    if (url.startsWith(SB)) {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const pathOnly = url.slice(SB.length);
      log.calls.push({ path: pathOnly, method: req.method(), headers: req.headers(), body: req.postData() });
      const h = stubs[pathOnly];
      if (!h) return route.fulfill({ status: 404, headers: CORS, body: '' });
      return h(route, req);
    }
    if (url.startsWith('https://challenges.cloudflare.com/') && stubs.turnstile) return stubs.turnstile(route, req);
    log.external.push(url);
    return route.abort();
  });
  return { p, ctx, log };
}

async function noOverflow(p, label) {
  const o = await p.evaluate(() => {
    const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > w + 1) return 'document is ' + document.documentElement.scrollWidth + 'px wide';
    const bad = [...document.querySelectorAll('body *')].filter((e) => {
      if (e.closest('.tablewrap') && !e.classList.contains('tablewrap')) return false; // wide tables scroll inside their own box
      if (e.classList.contains('skip')) return false; // off-screen until focused
      const r = e.getBoundingClientRect(); return r.width > 0 && r.right > w + 1;
    });
    return bad.length ? bad.slice(0, 3).map((e) => e.tagName + '.' + e.className).join(', ') + ' overflow' : '';
  });
  assert.strictEqual(o, '', label + ': ' + o);
}
const visible = (p, sel) => p.isVisible(sel);

async function fillJoin(p, o = {}) {
  await p.fill('#email', o.email ?? 'Rosie@Example.org ');
  await p.fill('#first_name', o.first_name ?? ' Rosie ');
  await p.selectOption('#nation', o.nation ?? 'sco');
  await p.check(`input[name="plans_when"][value="${o.plans_when ?? '1_3_months'}"]`);
  if (o.adult !== false) await p.check('#adult');
  if (o.marketing) await p.check('#marketing');
}
const okInsert = (route) => route.fulfill({ status: 201, headers: CORS, body: '' });

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  BASE = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();

  // 1. Every page, both sizes, with and without config: no console errors, no sideways scrolling.
  for (const cfgName of ['empty', 'configured']) {
    for (const page of PAGES) {
      for (const vp of VIEWPORTS) {
        await test(`${page} ${vp.width}x${vp.height} (${cfgName} config): no errors, no overflow`, async () => {
          const { p, ctx, log } = await open(cfgName === 'empty' ? EMPTY : FAKE, vp);
          await p.goto(BASE + page, { waitUntil: 'load' });
          await p.evaluate(() => document.fonts.ready);
          await noOverflow(p, page);
          assert.deepStrictEqual(log.errors, [], 'errors: ' + log.errors.join(' | '));
          assert.deepStrictEqual(log.external, [], 'unexpected off-site requests: ' + log.external.join(' | '));
          if (page === 'privacy.html' || page === 'terms.html') assert.match(await p.textContent('.draft'), /Draft — to be reviewed by a solicitor before launch/);
          await ctx.close();
        });
      }
    }
  }

  // 2. join.html without config: "opens soon", no form, nothing sent.
  await test('join: empty config shows "sign-up opens soon" and no form', async () => {
    const { p, ctx, log } = await open(EMPTY);
    await p.goto(BASE + 'join.html');
    assert.ok(await visible(p, '#closed'), '#closed visible');
    assert.match(await p.textContent('#closed h2'), /Sign-up opens soon/);
    assert.ok(!(await visible(p, '#join')), 'form hidden');
    assert.strictEqual(log.calls.length, 0);
    await ctx.close();
  });
  await test('join: missing config.js altogether still shows "opens soon"', async () => {
    const { p, ctx } = await open(EMPTY);
    await p.route('**/config.js', (r) => r.fulfill({ status: 404, body: '' }));
    await p.goto(BASE + 'join.html');
    assert.ok(await visible(p, '#closed'));
    await ctx.close();
  });

  // 3. join.html configured: validation, exact payload, success and failure states.
  await test('join: same places as the app, in the same groups', async () => {
    const { p, ctx } = await open(FAKE);
    await p.goto(BASE + 'join.html');
    const opts = await p.$$eval('#nation option', (os) => os.map((o) => o.value + '=' + o.textContent));
    const places = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/places.json'), 'utf8')); // the app's places are content now
    const juris = places.items.map((j) => j.id + '=' + j.name);
    assert.deepStrictEqual(opts.slice(1), juris);
    await ctx.close();
  });

  await test('join: bad email is blocked with an accessible error', async () => {
    const { p, ctx, log } = await open(FAKE, VIEWPORTS[0], { '/rest/v1/waitlist': okInsert });
    await p.goto(BASE + 'join.html');
    await fillJoin(p, { email: 'rosie@example' });
    await p.click('#submit');
    assert.strictEqual(log.calls.length, 0, 'nothing sent');
    assert.strictEqual(await p.getAttribute('#email', 'aria-invalid'), 'true');
    assert.match(await p.textContent('#email-err'), /right format/);
    assert.ok(await visible(p, '#summary'));
    assert.strictEqual(await p.evaluate(() => document.activeElement.id), 'summary', 'error summary focused');
    assert.match(await p.getAttribute('#email', 'aria-describedby'), /email-err/);
    await ctx.close();
  });

  await test('join: empty form lists every required field', async () => {
    const { p, ctx, log } = await open(FAKE);
    await p.goto(BASE + 'join.html');
    await p.click('#submit');
    assert.strictEqual(log.calls.length, 0);
    const items = await p.$$eval('#summary-list a', (as) => as.map((a) => a.getAttribute('href')));
    assert.deepStrictEqual(items, ['#email', '#first_name', '#nation', '#plans_when', '#adult']);
    await ctx.close();
  });

  await test('join: over-18 box is required', async () => {
    const { p, ctx, log } = await open(FAKE, VIEWPORTS[0], { '/rest/v1/waitlist': okInsert });
    await p.goto(BASE + 'join.html');
    await fillJoin(p, { adult: false });
    await p.click('#submit');
    assert.strictEqual(log.calls.length, 0, 'nothing sent');
    assert.match(await p.textContent('#adult-err'), /18 or over/);
    assert.ok(!(await visible(p, '#done')));
    await ctx.close();
  });

  await test('join: successful submit sends exactly the expected JSON and headers (marketing ticked)', async () => {
    const { p, ctx, log } = await open(FAKE, VIEWPORTS[0], { '/rest/v1/waitlist': okInsert });
    await p.goto(BASE + 'join.html');
    assert.strictEqual(await p.textContent('#marketing-text'), CONSENT, 'label shows the wording that is stored');
    assert.ok(!(await p.isChecked('#marketing')), 'marketing box starts unticked');
    await fillJoin(p, { marketing: true });
    await p.click('#submit');
    await p.waitForSelector('#done', { state: 'visible' });
    assert.strictEqual(log.calls.length, 1);
    const c = log.calls[0];
    assert.strictEqual(c.method, 'POST');
    assert.deepStrictEqual(JSON.parse(c.body), { email: 'rosie@example.org', first_name: 'Rosie', nation: 'sco', plans_when: '1_3_months', marketing_consent: true, consent_wording: CONSENT });
    assert.strictEqual(c.headers['apikey'], KEY);
    assert.strictEqual(c.headers['authorization'], 'Bearer ' + KEY);
    assert.strictEqual(c.headers['prefer'], 'return=minimal');
    assert.match(c.headers['content-type'], /^application\/json/);
    assert.match(await p.textContent('#done-msg'), /Thanks, Rosie\. We will email rosie@example\.org/);
    assert.ok(!(await visible(p, '#join')), 'form hidden after success');
    const stored = await p.evaluate(() => ({ ls: localStorage.length, ss: sessionStorage.length, cookie: document.cookie }));
    assert.deepStrictEqual(stored, { ls: 0, ss: 0, cookie: '' }, 'nothing kept in the browser');
    await p.screenshot({ path: path.join(path.dirname(SHOT), 'pages-join-done.png') }).catch(() => {});
    await ctx.close();
  });

  await test('join: marketing unticked sends false (wording still recorded)', async () => {
    const { p, ctx, log } = await open(FAKE, VIEWPORTS[1], { '/rest/v1/waitlist': okInsert });
    await p.goto(BASE + 'join.html');
    await fillJoin(p, { nation: 'nz', plans_when: 'exploring' });
    await p.click('#submit');
    await p.waitForSelector('#done', { state: 'visible' });
    const b = JSON.parse(log.calls[0].body);
    assert.strictEqual(b.marketing_consent, false);
    assert.strictEqual(b.consent_wording, CONSENT);
    assert.strictEqual(b.nation, 'nz');
    assert.strictEqual(b.plans_when, 'exploring');
    await ctx.close();
  });

  await test('join: server error shows a failure, never success', async () => {
    const { p, ctx, log } = await open(FAKE, VIEWPORTS[0], { '/rest/v1/waitlist': (r) => r.fulfill({ status: 500, headers: CORS, body: '{}' }) });
    await p.goto(BASE + 'join.html');
    await fillJoin(p);
    await p.click('#submit');
    await p.waitForSelector('#fail', { state: 'visible' });
    assert.match(await p.textContent('#fail'), /not saved/);
    assert.ok(!(await visible(p, '#done')));
    assert.ok(await visible(p, '#join'), 'form still there to retry');
    assert.ok(!(await p.isDisabled('#submit')), 'button re-enabled');
    assert.deepStrictEqual(log.errors, []);
    await ctx.close();
  });

  await test('join: network failure shows a failure', async () => {
    const { p, ctx } = await open(FAKE, VIEWPORTS[0], { '/rest/v1/waitlist': (r) => r.abort('internetdisconnected') });
    await p.goto(BASE + 'join.html');
    await fillJoin(p);
    await p.click('#submit');
    await p.waitForSelector('#fail', { state: 'visible' });
    assert.match(await p.textContent('#fail'), /could not reach/);
    assert.ok(!(await visible(p, '#done')));
    await ctx.close();
  });

  await test('join: already on the list (409) is shown as success', async () => {
    const { p, ctx } = await open(FAKE, VIEWPORTS[0], { '/rest/v1/waitlist': (r) => r.fulfill({ status: 409, headers: CORS, body: '{"code":"23505"}' }) });
    await p.goto(BASE + 'join.html');
    await fillJoin(p);
    await p.click('#submit');
    await p.waitForSelector('#done', { state: 'visible' });
    await ctx.close();
  });

  await test('join: Turnstile widget only with a site key, and submit waits for its token', async () => {
    const tsStub = (route) => {
      const onload = new URL(route.request().url()).searchParams.get('onload');
      return route.fulfill({ contentType: 'text/javascript', body: `window.turnstile = { render: function (sel, o) { window.__ts = o; document.querySelector(sel).textContent = 'stub'; return 'w1'; }, reset: function () { window.__tsReset = (window.__tsReset || 0) + 1; } }; window[${JSON.stringify(onload)}]();` });
    };
    const { p, ctx, log } = await open({ ...FAKE, turnstileSiteKey: '1x00000000000000000000AA' }, VIEWPORTS[0], { '/rest/v1/waitlist': okInsert, turnstile: tsStub });
    await p.goto(BASE + 'join.html');
    await p.waitForFunction(() => !!window.__ts);
    assert.ok(await visible(p, '#ts-field'));
    assert.strictEqual(await p.evaluate(() => window.__ts.sitekey), '1x00000000000000000000AA');
    await fillJoin(p);
    await p.click('#submit');
    assert.strictEqual(log.calls.length, 0, 'blocked until the spam check passes');
    assert.match(await p.textContent('#ts-err'), /spam check/);
    await p.evaluate(() => window.__ts.callback('tok-123'));
    await p.click('#submit');
    await p.waitForSelector('#done', { state: 'visible' });
    assert.strictEqual(log.calls.length, 1);
    assert.deepStrictEqual(Object.keys(JSON.parse(log.calls[0].body)).sort(), ['consent_wording', 'email', 'first_name', 'marketing_consent', 'nation', 'plans_when']);
    await ctx.close();
    // No site key: no widget and no Cloudflare script.
    const b = await open(FAKE);
    await b.p.goto(BASE + 'join.html');
    assert.ok(!(await visible(b.p, '#ts-field')));
    assert.strictEqual(await b.p.$$eval('script[src*="challenges.cloudflare.com"]', (s) => s.length), 0);
    await b.ctx.close();
  });

  await test('join: screenshot at 390 wide', async () => {
    const { p, ctx } = await open(FAKE, { width: 390, height: 844 });
    await p.goto(BASE + 'join.html');
    await p.evaluate(() => document.fonts.ready);
    fs.mkdirSync(path.dirname(SHOT), { recursive: true });
    await p.screenshot({ path: SHOT, fullPage: true });
    await ctx.close();
  });

  // 4. verify.html
  const rpc = (rows, status = 200) => (route) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(rows) });
  const RPC = '/rest/v1/rpc/verify_certificate';

  await test('verify: empty config explains the check is not switched on, sends nothing', async () => {
    const { p, ctx, log } = await open(EMPTY);
    await p.goto(BASE + 'verify.html?code=ABCD1234');
    assert.ok(await visible(p, '#closed'));
    assert.ok(!(await visible(p, '#check')));
    assert.strictEqual(log.calls.length, 0);
    await ctx.close();
  });

  await test('verify: valid code from the URL shows initial, place and date only', async () => {
    const { p, ctx, log } = await open(FAKE, VIEWPORTS[0], { [RPC]: rpc([{ first_initial: 'Rosie', nation: 'sco', issued_at: '2026-12-09T10:00:00+00:00', valid: true }]) });
    await p.goto(BASE + 'verify.html?code=GOOD1234');
    await p.waitForSelector('#result');
    const t = await p.textContent('#result');
    assert.match(t, /Valid certificate for R\., Scotland, issued 9 Dec 2026/);
    assert.ok(!/Rosie/.test(await p.textContent('body')), 'never more than the first initial');
    assert.strictEqual(log.calls.length, 1);
    assert.deepStrictEqual(JSON.parse(log.calls[0].body), { code: 'GOOD1234' });
    assert.strictEqual(log.calls[0].headers['apikey'], KEY);
    assert.strictEqual(log.calls[0].headers['authorization'], 'Bearer ' + KEY);
    assert.strictEqual(await p.inputValue('#code'), 'GOOD1234');
    await ctx.close();
  });

  await test('verify: unknown code typed into the box shows not found', async () => {
    const { p, ctx, log } = await open(FAKE, VIEWPORTS[1], { [RPC]: rpc([]) });
    await p.goto(BASE + 'verify.html');
    assert.strictEqual(log.calls.length, 0, 'no lookup without a code');
    await p.fill('#code', ' NOPE9999 ');
    await p.click('#go');
    await p.waitForSelector('#result');
    assert.match(await p.textContent('#result'), /Not found/);
    assert.deepStrictEqual(JSON.parse(log.calls[0].body), { code: 'NOPE9999' });
    assert.match(p.url(), /\?code=NOPE9999$/);
    await ctx.close();
  });

  await test('verify: unknown code in the database shape (one row of nulls, valid false) shows not found', async () => {
    const { p, ctx } = await open(FAKE, VIEWPORTS[0], { [RPC]: rpc([{ first_initial: null, nation: null, issued_at: null, valid: false }]) });
    await p.goto(BASE + 'verify.html?code=' + encodeURIComponent('abcd efgh-jk'));
    await p.waitForSelector('#result');
    assert.match(await p.textContent('#result'), /Not found/);
    await ctx.close();
  });

  await test('verify: revoked certificate shows not valid and no details', async () => {
    const { p, ctx } = await open(FAKE, VIEWPORTS[0], { [RPC]: rpc([{ first_initial: 'R', nation: 'sco', issued_at: '2026-12-09T10:00:00Z', valid: false }]) });
    await p.goto(BASE + 'verify.html?code=REVOKED1');
    await p.waitForSelector('#result');
    const t = await p.textContent('#result');
    assert.match(t, /no longer valid/);
    assert.ok(!/R\.|Scotland|2026/.test(t), 'no details for an invalid certificate');
    await ctx.close();
  });

  await test('verify: empty or malformed code is caught before any request', async () => {
    const { p, ctx, log } = await open(FAKE, VIEWPORTS[0], { [RPC]: rpc([]) });
    await p.goto(BASE + 'verify.html');
    await p.click('#go');
    assert.match(await p.textContent('#code-err'), /Enter the certificate code/);
    await p.fill('#code', '<script>');
    await p.click('#go');
    assert.match(await p.textContent('#code-err'), /letters, numbers and dashes/);
    assert.strictEqual(await p.getAttribute('#code', 'aria-invalid'), 'true');
    assert.strictEqual(log.calls.length, 0);
    await ctx.close();
  });

  await test('verify: server error says the check failed (not "not found")', async () => {
    const { p, ctx } = await open(FAKE, VIEWPORTS[0], { [RPC]: rpc({ message: 'boom' }, 500) });
    await p.goto(BASE + 'verify.html?code=GOOD1234');
    await p.waitForSelector('#result');
    assert.match(await p.textContent('#result'), /could not check/);
    await ctx.close();
  });

  // 5. QR helper
  await test('qr.js: TRQR.svg returns a well-formed SVG of the requested size', async () => {
    const { p, ctx, log } = await open(EMPTY);
    await p.goto(BASE + 'terms.html');
    await p.addScriptTag({ url: BASE + 'vendor/qrcode-generator.js' });
    await p.addScriptTag({ url: BASE + 'js/qr.js' });
    const r = await p.evaluate(() => {
      const s = TRQR.svg('https://example.org/verify.html?code=ABCD1234', 160);
      const doc = new DOMParser().parseFromString(s, 'image/svg+xml');
      const svg = doc.documentElement;
      let threw = false; try { TRQR.svg('', 100); } catch (e) { threw = true; }
      const host = document.createElement('div'); host.innerHTML = s; document.body.appendChild(host);
      const box = host.querySelector('svg').getBoundingClientRect();
      return { start: s.slice(0, 4), parseError: !!doc.querySelector('parsererror'), tag: svg.tagName, w: svg.getAttribute('width'), h: svg.getAttribute('height'),
        vb: svg.getAttribute('viewBox'), pathLen: (svg.querySelector('path') || { getAttribute: () => '' }).getAttribute('d').length, threw, box: [box.width, box.height],
        utf8: TRQR.svg('Neuchâtel ✓', 120).length > 0 };
    });
    assert.strictEqual(r.start, '<svg');
    assert.strictEqual(r.parseError, false);
    assert.strictEqual(r.tag, 'svg');
    assert.strictEqual(r.w, '160'); assert.strictEqual(r.h, '160');
    assert.match(r.vb, /^0 0 (\d+) \1$/);
    assert.ok(Number(r.vb.split(' ')[2]) >= 29, 'at least a version 2 code plus quiet zone');
    assert.ok(r.pathLen > 200, 'has modules');
    assert.ok(r.threw, 'empty text throws');
    assert.deepStrictEqual(r.box, [160, 160]);
    assert.ok(r.utf8);
    assert.deepStrictEqual(log.errors, []);
    await ctx.close();
  });

  // 6. Legal pages: the privacy notice names every outside service the code uses, and nothing is an unmarked placeholder.
  const REPO = path.join(__dirname, '..');
  // The services, and how to spot each one in the code. Add a row when the code starts using a new service.
  const SERVICES = [
    ['Supabase', /supabase/i],
    ['Cloudflare', /challenges\.cloudflare\.com|\bwrangler\b|cloudflare/i],
    ['Anthropic', /anthropic/i],
    ['Resend', /resend\.com|RESEND_API_KEY/],
    ['Postmark', /postmarkapp\.com/],
    ['Stripe', /stripe\.com/],
    ['RevenueCat', /revenuecat/i],
    ['PostHog', /posthog\.com|posthogKey/],
    ['Sentry', /sentry-cdn\.com|sentry\.io|sentryDsn/],
    ['Apple', /push\.apple\.com|appstoreconnect|app_store/],
    ['Google', /googleapis\.com|play_store/],
    ['GitHub', /github\.io/]
  ];
  // Hosts that look like a service the app or a Worker talks to (APIs, analytics, error reports, push, auth). Each one
  // found in the code must belong to a row above, so a new service cannot slip in without a line in the notice.
  const SERVICE_HOST = /(^|\.)api\.|^api-|\.i\.posthog\.com$|googleapis\.com$|sentry|push\.|supabase\.co$|challenges\.cloudflare\.com$|anthropic\.com$/;
  function codeFiles() {
    const out = [];
    const skip = new Set(['vendor', 'content', 'data', 'media', 'fonts', 'icons', 'node_modules', 'test', 'evals']);
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const f = path.join(dir, e.name);
        if (e.isDirectory()) { if (!skip.has(e.name) && !e.name.startsWith('.')) walk(f); continue; }
        if (/\.(js|mjs|ts|html|toml)$/.test(e.name) && !/^(privacy|terms)\.html$/.test(e.name)) out.push(f);
      }
    };
    walk(path.join(REPO, 'www'));
    for (const w of fs.readdirSync(path.join(REPO, 'worker'))) {
      const d = path.join(REPO, 'worker', w);
      if (!fs.statSync(d).isDirectory()) continue;
      if (fs.existsSync(path.join(d, 'src'))) walk(path.join(d, 'src'));
      for (const f of ['wrangler.toml', 'package.json']) if (fs.existsSync(path.join(d, f))) out.push(path.join(d, f));
    }
    out.push(path.join(REPO, 'package.json'));
    return out;
  }
  const visibleText = (html) => html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ');

  await test('privacy.html names every outside service the code uses', async () => {
    const code = codeFiles().map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    const notice = visibleText(fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8'));
    const used = SERVICES.filter(([, rx]) => rx.test(code)).map(([name]) => name);
    assert.ok(used.length >= 8, 'the service list still matches the code: ' + used.join(', '));
    const missing = used.filter((name) => !notice.includes(name));
    assert.deepStrictEqual(missing, [], 'used in the code but not named in the privacy notice (outside comments): ' + missing.join(', '));
    const hosts = [...new Set([...code.matchAll(/https:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)].map((m) => m[1].toLowerCase()))];
    const unknown = hosts.filter((h) => SERVICE_HOST.test(h) && !SERVICES.some(([, rx]) => rx.test(h)));
    assert.deepStrictEqual(unknown, [], 'service hosts in the code with no row in SERVICES (add one, and name it in privacy.html): ' + unknown.join(', '));
  });

  for (const page of ['privacy.html', 'terms.html']) {
    await test(`${page}: every placeholder is marked, no invented contact details, every LEGAL note is in docs/legal-review-list.md`, async () => {
      const { p, ctx } = await open(EMPTY);
      await p.goto(BASE + page);
      const r = await p.evaluate(() => {
        const bad = [], phs = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const t = n.textContent;
          if (n.parentElement.closest('.ph')) continue;
          // Square brackets, "TODO"-style markers, made-up addresses and email addresses are only allowed inside a .ph placeholder.
          if (/[[\]]|\b(TODO|TBC|TBD|FIXME|XXX)\b|example\.(com|org|net)|@/.test(t)) bad.push(t.trim().slice(0, 80));
        }
        for (const e of document.querySelectorAll('.ph')) if (!e.closest('.draft')) phs.push(e.textContent.trim());
        const mailto = [...document.querySelectorAll('a[href^="mailto:"]')].map((a) => a.getAttribute('href'));
        return { bad, phs, mailto };
      });
      assert.deepStrictEqual(r.bad, [], 'unmarked placeholder text (wrap it in <span class="ph">[...]</span>): ' + r.bad.join(' | '));
      const shape = r.phs.filter((t) => !/^\[[^[\]]+\]$/.test(t));
      assert.deepStrictEqual(shape, [], 'each placeholder is one [bracketed] note: ' + shape.join(' | '));
      assert.ok(r.phs.length > 0, 'the draft still has its placeholders marked');
      assert.deepStrictEqual(r.mailto, [], 'no contact address until the real one is known');
      const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
      const list = fs.readFileSync(path.join(REPO, 'docs', 'legal-review-list.md'), 'utf8');
      const notes = [...new Set([...html.matchAll(/LEGAL ([PT]\d{2})/g)].map((m) => m[1]))];
      assert.ok(notes.length >= 10, 'LEGAL notes found: ' + notes.length);
      const unlisted = notes.filter((n) => !new RegExp('\\b' + n + '\\b').test(list));
      assert.deepStrictEqual(unlisted, [], 'LEGAL notes missing from docs/legal-review-list.md: ' + unlisted.join(', '));
      await ctx.close();
    });
  }

  await browser.close();
  server.close();
  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) { console.log('Failed:\n  ' + failures.join('\n  ')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
