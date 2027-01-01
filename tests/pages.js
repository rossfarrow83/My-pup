// Browser checks for the public pages: join, verify, privacy, terms, back (the Kickstarter page), and the QR helper.
// Run: node tests/pages.js   (set JOIN_SHOT=/path/to/file.png to choose where the join screenshot goes)
// Supabase and Cloudflare are never contacted: config.js is replaced per test and their endpoints are stubbed with page.route.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');

const ROOT = path.join(__dirname, '..', 'www');
const SHOT = process.env.JOIN_SHOT || path.join(__dirname, 'shots', 'pages-join.png');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

const SB = 'https://fake-project.supabase.co';
const KEY = 'test-anon-key';
const EMPTY = { supabaseUrl: '', supabaseAnonKey: '', askUrl: '', turnstileSiteKey: '', posthogKey: '', posthogHost: 'https://eu.i.posthog.com', sentryDsn: '', siteUrl: '' };
const FAKE = { ...EMPTY, supabaseUrl: SB, supabaseAnonKey: KEY, siteUrl: 'https://example.org/' };
const CONSENT = 'Yes, send me occasional emails with news, tips and offers from Pawprentice. I can unsubscribe at any time.';
const VIEWPORTS = [{ width: 390, height: 844 }, { width: 1280, height: 800 }];
const PAGES = ['join.html', 'privacy.html', 'terms.html', 'verify.html', 'back.html', 'supporters.html', 'security.html', 'security-policy.html', 'provider-apply.html'];   // provider-apply.html: the directory application (tests/directory.js)
// The email Worker's /forms/waitlist in the tests (config.js waitlistUrl). Stubbed with stubs.worker.
const WL = 'https://email.example.workers.dev/forms/waitlist';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey, authorization, content-type, prefer', 'access-control-allow-methods': 'POST, OPTIONS' };

let BASE, browser, passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('ok  ', name); }
  catch (e) { failures.push(name); console.log('FAIL', name, '\n     ', String(e && e.message || e).split('\n').join('\n      ')); }
}

// A fresh page with a given config. Records console errors, page errors, Supabase calls and any other off-site request.
async function open(config, viewport = VIEWPORTS[0], stubs = {}, ctxOpts = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, ...ctxOpts });
  const p = await ctx.newPage();
  require('./lib/ready')(p);
  const log = { errors: [], calls: [], external: [] };
  p.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  p.on('console', (m) => {
    if (m.type() !== 'error') return;
    // Stubbed failures (500s, aborted requests) are expected to log a resource error; anything else is a real error.
    if (/Failed to load resource/.test(m.text()) && /^(https:\/\/fake-project\.supabase\.co|https:\/\/email\.example\.workers\.dev)/.test(m.location().url || '')) return;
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
    if (url.startsWith(WL) && stubs.worker) {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      log.calls.push({ path: url, method: req.method(), headers: req.headers(), body: req.postData() });
      return stubs.worker(route, req);
    }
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
          if (page === 'back.html') await p.waitForSelector('.tier');
          await p.evaluate(() => document.fonts.ready);
          await noOverflow(p, page);
          assert.deepStrictEqual(log.errors, [], 'errors: ' + log.errors.join(' | '));
          assert.deepStrictEqual(log.external, [], 'unexpected off-site requests: ' + log.external.join(' | '));
          if (page === 'privacy.html' || page === 'terms.html' || page === 'security-policy.html') assert.match(await p.textContent('.draft'), /Draft — to be reviewed by a solicitor before launch/);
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

  await test('verify: says whether the theory questions were marked online (0017 server_marked)', async () => {
    const { p, ctx } = await open(FAKE, VIEWPORTS[0], { [RPC]: rpc([{ first_initial: 'R', nation: 'sco', issued_at: '2026-12-09T10:00:00Z', valid: true, server_marked: true }]) });
    await p.goto(BASE + 'verify.html?code=SERVER12');
    await p.waitForSelector('#result');
    assert.match(await p.textContent('#result'), /Theory questions marked online by Pawprentice/);
    assert.strictEqual(await p.getAttribute('#result', 'data-marked'), 'server');
    await ctx.close();
    const b = await open(FAKE, VIEWPORTS[0], { [RPC]: rpc([{ first_initial: 'R', nation: 'sco', issued_at: '2026-12-09T10:00:00Z', valid: true }]) });
    await b.p.goto(BASE + 'verify.html?code=DEVICE12');
    await b.p.waitForSelector('#result');
    assert.match(await b.p.textContent('#result'), /marked on the owner's phone, not checked by Pawprentice/);
    assert.strictEqual(await b.p.getAttribute('#result', 'data-marked'), 'device');
    await b.ctx.close();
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


  // 5b. back.html: the Kickstarter page (not linked from the app; English only, like join.html).
  const BACKERS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'backers.json'), 'utf8'));
  const KS = 'https://www.kickstarter.com/projects/trialrun/trial-run';
  const TS_KEY = '1x00000000000000000000AA';
  const LIVE = { ...EMPTY, supportEmail: 'hello@trialrun.example', turnstileSiteKey: TS_KEY, waitlistUrl: WL };
  const tsPass = (route) => {
    const onload = new URL(route.request().url()).searchParams.get('onload');
    return route.fulfill({ contentType: 'text/javascript', body: `window.turnstile = { render: function (sel, o) { window.__ts = o; document.querySelector(sel).textContent = 'stub'; setTimeout(function () { o.callback('tok-ks'); }, 0); return 'w1'; }, reset: function () {} }; window[${JSON.stringify(onload)}]();` });
  };
  const created = (route) => route.fulfill({ status: 201, headers: { ...CORS, 'content-type': 'application/json' }, body: '{"ok":true}' });
  const openBack = async (config, vp = VIEWPORTS[0], stubs = {}, ctxOpts = {}) => {
    const o = await open(config, vp, stubs, ctxOpts);
    await o.p.goto(BASE + 'back.html');
    await o.p.waitForSelector('.tier');
    if (stubs.turnstile) await o.p.waitForFunction(() => !!window.__ts);
    return o;
  };

  await test('back: robots noindex, a Content-Security-Policy, not linked from the app, one h1 and every image described', async () => {
    const html = fs.readFileSync(path.join(ROOT, 'back.html'), 'utf8');
    assert.match(html, /<meta name="robots" content="noindex">/);
    assert.match(html, /<meta http-equiv="Content-Security-Policy" content="[^"]*script-src 'self'/);
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html), 'no inline script (the policy allows none)');
    const app = [path.join(ROOT, 'index.html'), ...fs.readdirSync(path.join(ROOT, 'js', 'app'), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => path.join(ROOT, 'js', 'app', f))];
    const linking = app.filter((f) => /back\.html/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
    assert.deepStrictEqual(linking, [], 'the app does not link to back.html yet');
    for (const f of ['join.html', 'privacy.html', 'terms.html', 'support.html', 'verify.html']) assert.ok(!/back\.html/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), f + ' does not link to back.html yet');
    const { p, ctx } = await openBack(EMPTY, VIEWPORTS[1]);
    const r = await p.evaluate(() => ({
      h1: document.querySelectorAll('h1').length,
      imgs: [...document.querySelectorAll('img')].map((i) => (i.getAttribute('alt') || '').length),
      levels: [...document.querySelectorAll('h1, h2, h3')].filter((h) => h.offsetParent).map((h) => +h.tagName[1]),
      foot: [...document.querySelectorAll('footer a')].map((a) => a.getAttribute('href'))
    }));
    assert.strictEqual(r.h1, 1);
    assert.ok(r.imgs.length === 4 && r.imgs.every((n) => n > 40), 'four images, each with a real description: ' + r.imgs);
    assert.ok(r.levels.every((l, i) => i === 0 || l <= r.levels[i - 1] + 1), 'no skipped heading levels: ' + r.levels);
    assert.ok(r.foot.includes('privacy.html') && r.foot.includes('terms.html'), 'footer links to privacy and terms');
    assert.ok(r.foot.includes('supporters.html'), 'footer links to the supporters page (supporters.html, the backers flag; tests/backers.js)');
    await ctx.close();
  });

  await test('back: the reward tiers and the goal come from data/backers.json', async () => {
    const { p, ctx, log } = await openBack(EMPTY);
    const tiers = await p.$$eval('#tiers > li', (ls) => ls.map((l) => ({ name: l.querySelector('h3').textContent, price: l.querySelector('.amount').textContent,
      was: (l.querySelector('.was') || {}).textContent || '', gets: [...l.querySelectorAll('.gets li')].map((x) => x.textContent),
      limit: (l.querySelector('.limit') || {}).textContent || '', delivery: l.querySelector('.delivery').textContent, ph: !!l.querySelector('.delivery .ph') })));
    assert.strictEqual(tiers.length, BACKERS.items.length);
    assert.strictEqual(tiers.length, 8);
    BACKERS.items.forEach((t, i) => {
      const got = tiers[i];
      assert.strictEqual(got.name, t.name);
      assert.strictEqual(got.price, '£' + t.price.toLocaleString('en-GB'));
      assert.deepStrictEqual(got.gets, t.gets);
      assert.strictEqual(got.was, t.normally ? (t.normallyFrom ? 'normally from £' : 'normally £') + t.normally : '');
      assert.strictEqual(got.limit, t.limit ? 'Limited to ' + t.limit + ' backers' : '');
      assert.strictEqual(got.delivery, 'Estimated delivery: ' + t.delivery);
      assert.strictEqual(got.ph, /^\[.*\]$/.test(t.delivery), 'placeholder dates are marked');
    });
    assert.deepStrictEqual(tiers.map((t) => t.price), ['£5', '£12', '£15', '£20', '£25', '£45', '£99', '£250']);
    assert.match(await p.textContent('#cta-soon .goal'), /Our goal is £30,000\. Kickstarter is all-or-nothing: if we do not reach it, nobody is charged\./);
    assert.match(await p.textContent('.faq:nth-of-type(4)'), /goal of £30,000, nobody is charged/);
    assert.match(await p.textContent('#rewards-h + p'), /nothing is posted/);
    assert.deepStrictEqual(log.errors, []);
    await ctx.close();
  });

  await test('back: if the reward list cannot load, the page says so', async () => {
    const { p, ctx } = await open(EMPTY);
    await p.route('**/data/backers.json', (r) => r.fulfill({ status: 500, body: '' }));
    await p.goto(BASE + 'back.html');
    await p.waitForSelector('#tiers-fail', { state: 'visible' });
    assert.strictEqual(await p.$$eval('#tiers > li', (l) => l.length), 0);
    await ctx.close();
  });

  await test('back: kickstarterUrl set: a plain link to the campaign, the launch date, and no sign-up', async () => {
    const { p, ctx, log } = await openBack({ ...LIVE, kickstarterUrl: KS, kickstarterLaunch: '2027-03-01' }, VIEWPORTS[0], { worker: created });
    assert.ok(await visible(p, '#cta-live'));
    assert.strictEqual(await p.getAttribute('#ks-link', 'href'), KS);
    assert.strictEqual((await p.textContent('#ks-link')).trim(), 'Back us on Kickstarter');
    assert.strictEqual(await p.$$eval('#cta-live img, #cta-live svg', (e) => e.length), 0, 'a text button, no Kickstarter logo');
    assert.match(await p.textContent('#cta-live'), /not made or endorsed by Kickstarter/);
    assert.match(await p.textContent('#cta-live .launch'), /1 Mar 2027/);
    assert.match(await p.textContent('#cta-live .goal'), /£30,000/);
    for (const sel of ['#cta-soon', '#notify', '#closed']) assert.ok(!(await visible(p, sel)), sel + ' hidden');
    assert.strictEqual(await p.$$eval('script[src*="challenges.cloudflare.com"]', (s) => s.length), 0, 'no spam check loaded');
    assert.deepStrictEqual(log.calls, []);
    assert.deepStrictEqual(log.external, [], 'nothing loaded from elsewhere');
    assert.deepStrictEqual(log.errors, []);
    await ctx.close();
  });

  await test('back: a kickstarterUrl that is not https is ignored', async () => {
    for (const bad of ['javascript:alert(1)', 'http://www.kickstarter.com/x', 'https://www.kickstarter.com/" onclick="x']) {
      const { p, ctx } = await openBack({ ...EMPTY, kickstarterUrl: bad });
      assert.ok(!(await visible(p, '#cta-live')), bad);
      assert.ok(await visible(p, '#cta-soon'), bad);
      await ctx.close();
    }
  });

  await test('back: empty config: "launching during our pilot", sign-up not open, support email offered, nothing sent', async () => {
    const { p, ctx, log } = await openBack({ ...EMPTY, supportEmail: 'hello@trialrun.example' });
    assert.strictEqual(await p.textContent('#cta-soon-h'), 'Launching on Kickstarter during our pilot');
    assert.ok(await visible(p, '#closed'));
    assert.ok(!(await visible(p, '#notify')), 'no form');
    assert.ok(!(await visible(p, '#cta-live')));
    assert.match(await p.getAttribute('#support-link', 'href'), /^mailto:hello@trialrun\.example\?subject=/);
    assert.strictEqual(await p.textContent('#support-link'), 'hello@trialrun.example');
    assert.strictEqual(await p.$$eval('script[src*="challenges.cloudflare.com"]', (s) => s.length), 0);
    assert.deepStrictEqual(log.calls, []);
    await ctx.close();
    // No usable support address: no mailto, just "come back soon". A launch date replaces "during our pilot".
    const b = await openBack({ ...EMPTY, supportEmail: '', kickstarterLaunch: '2027-03-01' });
    assert.ok(await visible(b.p, '#closed-later'));
    assert.ok(!(await visible(b.p, '#closed-mail')));
    assert.strictEqual(await b.p.textContent('#cta-soon-h'), 'Launching on Kickstarter on 1 Mar 2027');
    await b.ctx.close();
    // A waitlistUrl without a Turnstile site key is not used (as on join.html).
    const c = await openBack({ ...EMPTY, waitlistUrl: WL });
    assert.ok(await visible(c.p, '#closed'));
    assert.ok(!(await visible(c.p, '#notify')));
    await c.ctx.close();
  });

  await test('back: sign-up posts to the email Worker with source "kickstarter", then shows success', async () => {
    const { p, ctx, log } = await openBack(LIVE, VIEWPORTS[0], { turnstile: tsPass, worker: created });
    assert.ok(await visible(p, '#notify'));
    assert.ok(!(await visible(p, '#closed')));
    assert.strictEqual(await p.evaluate(() => window.__ts.action), 'waitlist');
    assert.strictEqual(await p.textContent('#marketing-text'), CONSENT, 'the same consent sentence as join.html');
    await p.fill('#email', ' Kit@Example.org ');
    await p.fill('#first_name', ' Kit ');
    await p.check('#adult');
    await p.click('#submit');
    await p.waitForSelector('#done', { state: 'visible' });
    assert.strictEqual(log.calls.length, 1);
    assert.strictEqual(log.calls[0].method, 'POST');
    assert.strictEqual(log.calls[0].path, WL);
    assert.deepStrictEqual(JSON.parse(log.calls[0].body), { email: 'kit@example.org', first_name: 'Kit', marketing_consent: false, consent_wording: CONSENT, source: 'kickstarter', turnstile_token: 'tok-ks' });
    assert.ok(!log.calls[0].headers['apikey'] && !log.calls[0].headers['authorization'], 'no keys sent to the Worker');
    assert.match(await p.textContent('#done-msg'), /Thanks, Kit\. We will email kit@example\.org when the Kickstarter campaign launches\./);
    assert.ok(!(await visible(p, '#notify')));
    assert.strictEqual(await p.evaluate(() => document.activeElement.id), 'done');
    const stored = await p.evaluate(() => ({ ls: localStorage.length, ss: sessionStorage.length, cookie: document.cookie }));
    assert.deepStrictEqual(stored, { ls: 0, ss: 0, cookie: '' }, 'nothing kept in the browser');
    assert.deepStrictEqual(log.errors, []);
    assert.deepStrictEqual(log.external, []);
    await ctx.close();
  });

  await test('back: sign-up checks the email and age before sending anything', async () => {
    const { p, ctx, log } = await openBack(LIVE, VIEWPORTS[0], { turnstile: tsPass, worker: created });
    await p.click('#submit');
    const items = await p.$$eval('#summary-list a', (as) => as.map((a) => a.getAttribute('href')));
    assert.deepStrictEqual(items, ['#email', '#adult']);
    assert.strictEqual(await p.evaluate(() => document.activeElement.id), 'summary');
    await p.fill('#email', 'kit@example');
    await p.check('#adult');
    await p.click('#submit');
    assert.match(await p.textContent('#email-err'), /right format/);
    assert.strictEqual(await p.getAttribute('#email', 'aria-invalid'), 'true');
    assert.strictEqual(log.calls.length, 0, 'nothing sent');
    await ctx.close();
  });

  for (const [label, handler, rx] of [
    ['server error', (r) => r.fulfill({ status: 500, headers: CORS, body: '{"error":"server"}' }), /error 500\).*not saved/],
    ['refused spam check', (r) => r.fulfill({ status: 403, headers: CORS, body: '{"error":"turnstile_failed"}' }), /spam check did not work/],
    ['network failure', (r) => r.abort('internetdisconnected'), /could not reach our server/]
  ]) {
    await test(`back: sign-up ${label} shows a failure, never success`, async () => {
      const { p, ctx, log } = await openBack(LIVE, VIEWPORTS[0], { turnstile: tsPass, worker: handler });
      await p.fill('#email', 'kit@example.org');
      await p.check('#adult');
      await p.click('#submit');
      await p.waitForSelector('#fail', { state: 'visible' });
      assert.match(await p.textContent('#fail'), rx);
      assert.ok(!(await visible(p, '#done')), 'no success');
      assert.ok(await visible(p, '#notify'), 'form still there to retry');
      assert.ok(!(await p.isDisabled('#submit')), 'button re-enabled');
      assert.strictEqual(log.calls.length, 1);
      assert.deepStrictEqual(log.errors, []);
      await ctx.close();
    });
  }

  await test('back: the game loop plays, can be paused, and is a still image with reduced motion', async () => {
    const src = (p) => p.evaluate(() => { const i = document.getElementById('loop'); return i.currentSrc || i.src; });
    const { p, ctx } = await openBack(EMPTY);
    await p.waitForFunction(() => document.getElementById('loop').complete);
    assert.match(await src(p), /media\/puppy-game-loop\.gif$/);
    assert.strictEqual(await p.textContent('#motion'), 'Pause the animation');
    await p.click('#motion');
    assert.match(await src(p), /media\/puppy-game-still\.webp$/);
    assert.strictEqual(await p.textContent('#motion'), 'Play the animation');
    await p.click('#motion');
    assert.match(await src(p), /puppy-game-loop\.gif$/);
    await ctx.close();
    const r = await openBack(EMPTY, VIEWPORTS[0], {}, { reducedMotion: 'reduce' });
    await r.p.waitForFunction(() => document.getElementById('loop').complete);
    assert.match(await src(r.p), /media\/puppy-game-still\.webp$/, 'reduced motion: the still');
    assert.strictEqual(await r.p.textContent('#motion'), 'Play the animation');
    await r.ctx.close();
    // Without JavaScript the <picture> media query does the same.
    const n = await browser.newContext({ viewport: VIEWPORTS[0], javaScriptEnabled: false, reducedMotion: 'reduce' });
    const np = await n.newPage();
    await np.goto(BASE + 'back.html');
    await np.waitForFunction(() => document.getElementById('loop').complete).catch(() => {});
    assert.match(await src(np), /puppy-game-still\.webp$/, 'no script, reduced motion: the still');
    await n.close();
    const sizes = ['puppy-game-loop.gif', 'puppy-game-still.webp', 'back-road.webp', 'back-training.webp', 'back-certificate.webp'].map((f) => fs.statSync(path.join(ROOT, 'media', f)).size);
    assert.ok(sizes[0] < 400 * 1024 && sizes.slice(1).every((b) => b < 60 * 1024), 'images stay light: ' + sizes);
  });

  for (const [label, cfg, stubs] of [['empty config', EMPTY, {}], ['sign-up open', LIVE, { turnstile: tsPass, worker: created }], ['campaign live', { ...EMPTY, kickstarterUrl: KS, kickstarterLaunch: '2027-03-01' }, {}]]) {
    await test(`back: no sideways scrolling at 320 wide (${label}), FAQ open`, async () => {
      const { p, ctx, log } = await openBack(cfg, { width: 320, height: 640 }, stubs);
      await p.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
      await p.evaluate(() => document.fonts.ready);
      await noOverflow(p, 'back.html 320 ' + label);
      assert.deepStrictEqual(log.errors, []);
      await ctx.close();
    });
  }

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

  // 6b. Every kind of data the code collects is in the notice, with when it applies (tests/lib/privacy-items.json, LEGAL P180).
  const ITEMS = JSON.parse(fs.readFileSync(path.join(__dirname, 'lib', 'privacy-items.json'), 'utf8'));
  const decode = (t) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const cellText = (html) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

  await test('privacy.html: every data item in tests/lib/privacy-items.json has an "At a glance" row saying when it applies, and its section exists', async () => {
    const html = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
    const ids = ITEMS.items.map((i) => i.id);
    assert.strictEqual(new Set(ids).size, ids.length, 'item ids are unique');
    assert.ok(ids.length >= 35, 'the list still covers the features: ' + ids.length);
    const rows = [...html.matchAll(/<tr data-item="([^"]+)">([\s\S]*?)<\/tr>/g)].map((m) => ({ id: m[1], cells: [...m[2].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((c) => c[1]) }));
    assert.deepStrictEqual(rows.map((r) => r.id), ids, 'the "At a glance" rows are the list, in its order (add a row to both)');
    const problems = [];
    for (const it of ITEMS.items) {
      const r = rows.find((x) => x.id === it.id);
      if (cellText(r.cells[0]) !== it.label.en) problems.push(it.id + ': label "' + cellText(r.cells[0]) + '" is not "' + it.label.en + '"');
      if (cellText(r.cells[1]) !== it.when.en) problems.push(it.id + ': "when" is "' + cellText(r.cells[1]) + '", not "' + it.when.en + '"');
      if (!/^(Always|Only|When|In the)\b/.test(it.when.en)) problems.push(it.id + ': "when" does not say when it applies');
      if (!r.cells[2] || !r.cells[2].includes('href="#' + it.section + '"')) problems.push(it.id + ': no link to #' + it.section);
      if (!new RegExp('<h3 id="' + it.section + '">').test(html)) problems.push(it.id + ': no section <h3 id="' + it.section + '">');
    }
    assert.deepStrictEqual(problems, []);
    // Every subsection of "What we collect" says when it applies, in its heading.
    const collect = html.slice(html.indexOf('<h2 id="collect">'), html.indexOf('<h2 id="why">'));
    const heads = [...collect.matchAll(/<h3 id="(c-[^"]+)">([\s\S]*?)<\/h3>/g)].filter((m) => m[1] !== 'c-glance');
    const vague = heads.filter((m) => !/\((only|always|when)\b[^)]*\)$/i.test(cellText(m[2]))).map((m) => m[1]);
    assert.deepStrictEqual(vague, [], 'sections whose heading does not say when they apply');
    const linked = new Set(ITEMS.items.map((i) => i.section));
    assert.deepStrictEqual(heads.map((m) => m[1]).filter((id) => !linked.has(id)), [], 'sections with no item in the list');
  });

  await test('privacy items: German and Welsh labels for every item, and a German or Welsh notice (once one exists) names each one', async () => {
    const missing = [], same = [];
    for (const lang of ['de', 'cy']) {
      for (const it of ITEMS.items) {
        for (const k of ['label', 'when']) {
          const v = it[k] && it[k][lang];
          if (typeof v !== 'string' || !v.trim()) missing.push(lang + ' ' + it.id + ' ' + k);
          else if (k === 'when' && v === it.when.en) same.push(lang + ' ' + it.id);
        }
      }
    }
    assert.deepStrictEqual(missing, [], 'German and Welsh drafts for every item');
    assert.deepStrictEqual(same, [], 'a "when" copied from English, not translated');
    assert.strictEqual(ITEMS.notices.en, 'privacy.html');
    for (const lang of ['de', 'cy']) {
      const f = ITEMS.notices[lang];
      if (!f) { console.log('     (no ' + lang + ' notice yet: LEGAL P180 (d); its labels are checked here once notices.' + lang + ' names it)'); continue; }
      const text = cellText(fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/<!--[\s\S]*?-->/g, ' '));
      const absent = ITEMS.items.filter((it) => !text.includes(it.label[lang]) || !text.includes(it.when[lang])).map((it) => it.id);
      assert.deepStrictEqual(absent, [], lang + ' notice ' + f + ' leaves out');
    }
  });

  await test('privacy.html: the AI helper paragraph matches what worker/ask logs (the question, never the answer)', async () => {
    const src = fs.readFileSync(path.join(REPO, 'worker', 'ask', 'src', 'index.ts'), 'utf8');
    const fn = src.slice(src.indexOf('function logAnswer('), src.indexOf('console.log(JSON.stringify(line))'));
    const keys = [...fn.matchAll(/^\s*([a-z_]+):/gm)].map((m) => m[1]);
    assert.ok(keys.includes('question') && keys.includes('nation') && keys.includes('safety') && keys.includes('history_turns'), 'the log line still has the fields the notice names: ' + keys.join(', '));
    assert.ok(!keys.some((k) => /^(answer|history|ip|user|account|email)$/.test(k)), 'the log line keeps no answer, history, IP or account: ' + keys.join(', '));
    assert.ok(!/blobs: \[[^\]]*r\.answer/.test(fn), 'nor does the optional statistics store');
    const html = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
    const ai = visibleText(html.slice(html.indexOf('<h3 id="c-ai">'), html.indexOf('<h3 id="c-emails">')));
    assert.match(ai, /The log does not keep the answer/, 'the notice says the log does not keep the answer');
    assert.match(ai, /kept only if you report it/);
    const claims = ai.split(/(?<=\.)\s+/).filter((x) => /\blog\b/i.test(x) && /\banswers?\b/.test(x) && !/does not keep|never|not what they said|only if you report/i.test(x));
    assert.deepStrictEqual(claims, [], 'no sentence says the log keeps answers');
    for (const lang of ['en', 'de', 'cy']) {
      const s = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', lang, 'strings-store.json'), 'utf8'))['store.ai_log'];
      assert.ok(typeof s === 'string' && s.length > 20, lang + ': the consent screen describes the log');
    }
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
      const notes = [...new Set([...html.matchAll(/LEGAL ([PT]\d{2,3})/g)].map((m) => m[1]))];
      assert.ok(notes.length >= 10, 'LEGAL notes found: ' + notes.length);
      const unlisted = notes.filter((n) => !new RegExp('\\b' + n + '\\b').test(list));
      assert.deepStrictEqual(unlisted, [], 'LEGAL notes missing from docs/legal-review-list.md: ' + unlisted.join(', '));
      await ctx.close();
    });
  }

  // 8. Reporting security problems (docs/security-review.md): security.html, the disclosure policy and security.txt.
  await test('security pages: linked from privacy, terms and support; one contact address everywhere; security.txt is valid', async () => {
    const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const f of ['privacy.html', 'terms.html', 'support.html']) assert.match(read(f), /<footer class="foot">[\s\S]*href="security\.html"[\s\S]*<\/footer>/, f + ' links to security.html in its footer');
    const { p, ctx, log } = await open(EMPTY);
    await p.goto(BASE + 'security.html');
    const r = await p.evaluate(() => ({
      h1: document.querySelector('h1').textContent, mail: [...document.querySelectorAll('a[href^="mailto:"]')].map((a) => a.getAttribute('href')),
      ph: [...document.querySelectorAll('.ph')].map((e) => e.textContent), policy: !!document.querySelector('main a[href="security-policy.html"]'), txt: !!document.querySelector('a[href=".well-known/security.txt"]')
    }));
    assert.match(r.h1, /Report a security problem/);
    assert.strictEqual(new Set(r.mail).size, 1, 'one security address: ' + r.mail.join(', '));
    assert.ok(r.ph.some((t) => /Placeholder/.test(t)), 'the address is marked as a placeholder until the owner sets it');
    assert.ok(r.policy && r.txt, 'links to the policy and to security.txt');
    const got = await p.evaluate(() => fetch('.well-known/security.txt').then(async (res) => ({ status: res.status, text: await res.text() })));
    assert.strictEqual(got.status, 200);
    const txt = got.text;
    const field = (k) => (new RegExp('^' + k + ': (.+)$', 'm').exec(txt) || [])[1];
    assert.strictEqual(field('Contact'), r.mail[0], 'security.txt Contact is the address on security.html');
    assert.match(field('Policy'), /^https:\/\/.+\/security-policy\.html$/);
    assert.match(field('Canonical'), /^https:\/\/.+\/\.well-known\/security\.txt$/);
    assert.match(field('Preferred-Languages'), /\ben\b/);
    assert.ok(/TODO\(owner\)/.test(txt), 'the placeholder is marked TODO(owner) for the owner');
    await p.goto(BASE + 'security-policy.html');
    const q = await p.evaluate(() => ({ back: !!document.querySelector('main a[href="security.html"]'), harbour: !!document.getElementById('harbour'), scope: !!document.getElementById('scope') }));
    assert.ok(q.back && q.harbour && q.scope, 'the policy has its scope and safe harbour, and links back to the report page');
    assert.deepStrictEqual(log.errors, [], 'errors: ' + log.errors.join(' | '));
    await ctx.close();
  });

  await browser.close();
  server.close();
  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) { console.log('Failed:\n  ' + failures.join('\n  ')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
