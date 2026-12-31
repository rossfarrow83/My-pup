/* The EU withdrawal function (withdrawalButton flag, with payments; features/withdrawal; docs/withdrawal.md), with the
   payments Worker replaced by a stand-in (no network, no Stripe; worker/payments/test/withdrawal.test.ts checks the
   Worker's side, supabase/tests/withdrawal_check.sql the database's).
   1. Flag off: as shipped, with payments on and withdrawalButton off, and with withdrawalButton on but payments off:
      the module, its stylesheet and its wording are never fetched; "Withdraw from contract here" still opens the
      placeholder; the paywall and the "Your plan" card are exactly as before.
   2. On, English, signed out, a place in Germany: the link on the paywall (with or without a plan chosen) and in Me;
      the form (name, email, plan; no sign-in) with its checks (each message tied to its field, focus on the first);
      "Continue" shows a summary and "Confirm withdrawal here"; only that sends; the statement the Worker gets; the
      receipt screen (time received, reference, what happened, the acknowledgement's address); a double tap sends once.
   3. A subscription bought on this device is sent with it (and the Me link shows for it); signed in, the account's
      token goes with it; a failure keeps the same request id for the retry; offline; the Worker's field errors;
      a UK place adds no link; with no Worker address, how to withdraw instead.
   4. Keyboard only; 320 px with no sideways scroll; light and dark with axe (WCAG 2.2 AA); reduced motion.
   5. German and Welsh: the wording from strings-withdrawal.json, nothing in English.
   Run with: NODE_PATH=$(npm root -g) node tests/withdrawal.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const web = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const PAY = 'https://pay.test';
const SAVE = (nation) => ({ v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation, breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 40 });
const LOCALE = { en: 'en-GB', de: 'de-DE', cy: 'cy-GB' };
const W = Object.fromEntries(['en', 'de', 'cy'].map((l) => [l, Object.assign({},
  JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings-payments.json'), 'utf8')),
  JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings-withdrawal.json'), 'utf8')))]));
const plain = (s) => String(s).replace(/[\u2060\u00a0]/g, (c) => (c === '\u00a0' ? ' ' : '')).replace(/\s+/g, ' ').trim();
const SESSION = 'cs_test_devicesub000001';
const ERRS = [];
const RECEIVED = '2027-04-20T10:05:09.000Z';

/* The stand-in accounts service, for "signed in". */
const CLOUD = `(function () {
  var u = { id: '11111111-1111-4111-8111-111111111111', email: 'signed@example.test' };
  var ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = { enabled: true, init: function () { return ok({ user: u }); }, user: function () { return u; }, onChange: function () { return function () {}; },
    pushProgress: function () { return ok(); }, mergeOnFirstSignIn: function () { return ok({ source: 'local' }); }, listHousehold: function () { return ok({ household: null }); },
    listEntitlements: function () { return ok({ passes: [] }); }, householdPass: function () { return ok({ covered: false }); },
    accessToken: function () { return ok({ token: 'jwt-test' }); } };
})();`;

(async () => {
  await new Promise((r) => web.listen(0, r));
  const URL = 'http://localhost:' + web.address().port + '/';
  const b = await chromium.launch();
  const errs = ERRS, check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };
  /* the Worker stand-in: answers /withdraw from W.reply (a function of the body), keeps every call */
  const mk = async ({ flags = { payments: true, withdrawalButton: true }, config = { paymentsUrl: PAY }, nation = 'de-be', lang = 'en', width = 390, scheme = 'light', reducedMotion = 'no-preference', device = false, cloud = false, reply = null, offline = false } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, timezoneId: 'Europe/Berlin', locale: LOCALE[lang], colorScheme: scheme, reducedMotion, serviceWorkers: 'block' });
    await ctx.addInitScript(({ s, lang, device, session }) => {
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('trialrun.v1', JSON.stringify(Object.assign({}, s, { locale: lang })));
      if (device) localStorage.setItem('trialrun.pay.v1', JSON.stringify({ v: 1, install: 'abc', web: [{ pass: 'household', ref: session, market: 'de', at: Date.now(), revoked: false }], store: null, cloud: { passes: [], household: false }, seen: { webCheck: Date.now() } }));
    }, { s: SAVE(nation), lang, device, session: SESSION });
    const body = CONFIG + `\nObject.assign(window.TR_CONFIG, ${JSON.stringify(config)}); Object.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ locales: ['en', 'de', 'cy'] }, flags))});`;
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body }));
    if (cloud) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CLOUD }));
    const Wk = { calls: [], n: 0 };
    await ctx.route(PAY + '/**', async (r) => {
      const req = r.request(), u = new globalThis.URL(req.url()), headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Content-Type': 'application/json' };
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
      if (offline) return r.abort('internetdisconnected');
      const data = req.postData() ? JSON.parse(req.postData()) : null;
      Wk.calls.push({ path: u.pathname, body: data, auth: req.headers().authorization || '' });
      if (u.pathname === '/session') return r.fulfill({ status: 200, headers, body: JSON.stringify({ paid: true, refunded: false, ended: false, renews: true, pass: 'household', market: 'de' }) });
      if (u.pathname === '/withdraw') {
        Wk.n++;
        const [status, out] = reply ? reply(data, Wk.n) : [200, { ok: true, id: 'aaaaaaaa-bbbb-4ccc-8ddd-000000000001', reference: 'W-AAAAAAAA', receivedAt: RECEIVED, outcome: data.ref ? 'cancelled' : 'not_found', refund: data.ref ? 'review' : 'none', matched: data.ref ? 'device' : null }];
        await new Promise((res) => setTimeout(res, 150));
        return r.fulfill({ status, headers, body: JSON.stringify(out) });
      }
      return r.fulfill({ status: 404, headers, body: '{}' });
    });
    await ctx.route(/^https?:\/\/(?!localhost|pay\.test)/, (r) => r.fulfill({ status: 204, body: '' }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.fetched = []; p.W = Wk;
    p.on('request', (r) => p.fetched.push(r.url()));
    p.on('pageerror', (e) => errs.push(`FAIL uncaught (${lang} ${width}px ${scheme}): ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::/.test(m.text())) errs.push(`FAIL console error (${lang}): ${m.text().slice(0, 300)}`); });
    await p.goto(URL);
    await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 30000 });
    return { ctx, p };
  };
  const fetchedMine = (p) => p.fetched.some((u) => /features\/withdrawal\/|strings-withdrawal|css\/withdrawal\.css/.test(u));
  const go = (p, v) => p.evaluate((v) => { TR.S.view = v; TR.render(); }, v);
  const toMe = async (p) => { await go(p, 'me'); await ME.openMeFor(p, '#pay-me'); };
  const paywall = async (p) => { await go(p, 'road'); await p.evaluate(() => { history.replaceState(null, '', location.pathname); location.hash = 'paywall'; }); await p.waitForFunction(() => TR.S.view === 'paywall'); };
  const viewText = async (p) => plain(await p.evaluate(() => document.getElementById('view').innerText));
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).include('#view').withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(`${v.id} ${n.target.join(' ')} ${n.html.slice(0, 120)}`);
    check(!bad.length, `axe (WCAG 2.2 AA) finds nothing: ${label}`, bad);
  };
  const wide = (p) => p.evaluate(() => [...document.querySelectorAll('#view *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > document.documentElement.clientWidth + 1; }).map((e) => e.tagName + '.' + e.className).slice(0, 5));
  const active = (p) => p.evaluate(() => { const a = document.activeElement; return a ? (a.id || a.name || a.dataset.act || a.tagName) : ''; });
  const fill = async (p, { name = 'Anna Müller', email = 'anna@example.test', pass = 'household' } = {}) => {
    await p.fill('#wd-name', name); await p.fill('#wd-email', email);
    if (pass) await p.check(`input[name="wd-pass"][value="${pass}"]`);
  };

  /* ---------- 1. Flag off ---------- */
  check(/^\s*withdrawalButton: false,/m.test(CONFIG), 'shipped off: config.js has withdrawalButton: false');
  {
    const { ctx, p } = await mk({ flags: {}, config: {} });
    await p.waitForTimeout(600);
    check(!fetchedMine(p), 'as shipped: the withdrawal module, stylesheet and wording are never fetched');
    await p.evaluate(() => { location.hash = 'withdraw'; });
    await p.waitForTimeout(300);
    check(await p.evaluate(() => TR.S.view !== 'withdraw' && !document.getElementById('wd-form')), 'as shipped (payments off): #withdraw opens nothing');
    await ctx.close();
  }
  for (const flags of [{ payments: true }, { payments: true, withdrawalButton: false }, { withdrawalButton: true }]) {
    const { ctx, p } = await mk({ flags });
    await p.waitForTimeout(600);
    check(!fetchedMine(p), `${JSON.stringify(flags)}: never fetched`);
    if (flags.payments) {
      await paywall(p);
      check(!(await p.locator('#wd-paywall').count()), `${JSON.stringify(flags)}: the paywall has no added link`);
      await toMe(p);
      check(!(await p.locator('#wd-me').count()), `${JSON.stringify(flags)}: the plan card in Me has no added link`);
      await go(p, 'withdraw');
      const txt = await viewText(p);
      check(txt.includes(plain(W.en['payments.withdraw_placeholder'])) && !(await p.locator('#wd-form').count()), `${JSON.stringify(flags)}: #withdraw is still the placeholder`, txt);
    }
    await ctx.close();
  }

  /* ---------- 2. On, English, signed out, Berlin ---------- */
  {
    const { ctx, p } = await mk();
    check(fetchedMine(p), 'on: the module, its stylesheet and wording load');
    await paywall(p);
    let link = p.locator('#wd-paywall button[data-go="withdraw"]');
    check(await link.count() === 1 && (await link.innerText()).trim() === W.en['payments.withdraw_link'], 'the paywall shows "Withdraw from contract here" before a plan is chosen');
    await p.click('[data-act="paypick"][data-pass="learner"]');
    check(await p.locator('#view [data-go="withdraw"]').count() === 1, 'with a plan chosen, the consent card\'s own link is the only one (no second link)');
    await toMe(p);
    check(await p.locator('#wd-me button[data-go="withdraw"]').count() === 1, 'the "Your plan" card in Me has the link for a place in the EU');
    await paywall(p);
    await p.click('#view [data-go="withdraw"] >> nth=0');
    await p.waitForSelector('#wd-form');
    check(await active(p) === 'wd-h', 'the form opens with focus on its heading');
    let t = await viewText(p);
    check(t.includes(W.en['withdrawal.heading']) && t.includes(W.en['withdrawal.lede']) && t.includes(W.en['withdrawal.other_note']), 'heading, what it is for, and how a subscription elsewhere is found', t);
    check(await p.evaluate(() => { const l = (id) => (document.querySelector(`label[for="${id}"]`) || {}).textContent; return [l('wd-name'), l('wd-email'), document.querySelector('.wd-plans legend').textContent]; }).then((x) => JSON.stringify(x)) === JSON.stringify([W.en['withdrawal.name_label'], W.en['withdrawal.email_label'], W.en['withdrawal.plan_legend']]), 'the fields are labelled, the plans a group with a legend');
    check(await p.$eval('#wd-email', (e) => e.getAttribute('autocomplete') === 'email' && e.getAttribute('aria-describedby') === 'wd-email-hint') && await p.$eval('#wd-name', (e) => e.getAttribute('autocomplete') === 'name'), 'autocomplete for name and email; the email hint is tied to its field');
    /* the checks */
    await p.click('[data-act="wdnext"]');
    check(await active(p) === 'wd-name', 'nothing filled in: focus on the first field with a problem');
    const errs1 = await p.evaluate(() => ['wd-name', 'wd-email'].map((id) => { const e = document.getElementById(id); return [e.getAttribute('aria-invalid'), (document.getElementById(id + '-err') || {}).textContent, (e.getAttribute('aria-describedby') || '').includes(id + '-err')]; }).concat([[document.querySelector('.wd-plans').getAttribute('aria-invalid'), (document.getElementById('wd-pass-err') || {}).textContent, true]]));
    check(JSON.stringify(errs1) === JSON.stringify([['true', W.en['withdrawal.err.name'], true], ['true', W.en['withdrawal.err.email'], true], ['true', W.en['withdrawal.err.pass'], true]]), 'each problem is said in words, next to its field, and tied to it', errs1);
    check(p.W.calls.filter((c) => c.path === '/withdraw').length === 0, 'nothing sent');
    await fill(p, { name: 'Visit example.test/win', email: 'anna@' });
    await p.click('[data-act="wdnext"]');
    check(await active(p) === 'wd-name' && await p.locator('#wd-email-err').count() === 1 && !(await p.locator('#wd-pass-err').count()), 'a name with a link and half an address are refused; the plan is fine now');
    check(await p.$eval('#wd-email', (e) => e.value) === 'anna@', 'what was typed stays to correct');
    await fill(p);
    await p.click('[data-act="wdnext"]');
    await p.waitForSelector('#wd-summary');
    check(await active(p) === 'wd-h', 'Continue: the summary, focus on its heading');
    t = await viewText(p);
    check(t.includes('Anna Müller') && t.includes('anna@example.test') && t.includes(W.en['payments.pass.household']) && t.includes(W.en['withdrawal.confirm_lede']), 'the summary repeats name, email and plan', t);
    const cbtn = p.locator('[data-act="wdconfirm"]');
    check((await cbtn.innerText()).trim() === W.en['withdrawal.confirm'], 'the button says "Confirm withdrawal here"');
    check(p.W.calls.filter((c) => c.path === '/withdraw').length === 0, 'still nothing sent before confirming');
    await p.click('[data-act="wdedit"]');
    check(await p.$eval('#wd-name', (e) => e.value) === 'Anna Müller' && await p.isChecked('input[name="wd-pass"][value="household"]'), '"Change details" goes back with everything kept');
    await p.click('[data-act="wdnext"]');
    await p.waitForSelector('[data-act="wdconfirm"]');
    /* a double tap */
    await p.evaluate(() => { const b = document.querySelector('[data-act="wdconfirm"]'); b.click(); b.click(); });
    await p.waitForSelector('#wd-done');
    const sent = p.W.calls.filter((c) => c.path === '/withdraw');
    check(sent.length === 1, 'a double tap sends one statement', sent.length);
    const s0 = sent[0].body;
    check(s0.name === 'Anna Müller' && s0.email === 'anna@example.test' && s0.pass === 'household' && s0.locale === 'en' && /^[A-Za-z0-9-]{8,64}$/.test(s0.requestId) && !('ref' in s0) && !sent[0].auth,
      'the statement: name, email, plan, language and a request id; no device subscription, no sign-in', s0);
    check(Object.keys(s0).sort().join() === 'email,locale,name,pass,requestId', 'and nothing else', Object.keys(s0));
    t = await viewText(p);
    const when = await p.evaluate((iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }), RECEIVED);
    check(t.includes(W.en['withdrawal.done_heading']) && t.includes(plain(W.en['withdrawal.received'].replace('{when}', when))) && t.includes('W-AAAAAAAA'), 'received: the date and time, and the reference', [t, when]);
    check(t.includes(W.en['withdrawal.outcome.not_found']) && t.includes(plain(W.en['withdrawal.ack'].replace('{email}', 'anna@example.test'))), 'what happens next, and that the acknowledgement goes to that address', t);
    check(await active(p) === 'wd-h' && await p.locator('#wd-done[role="status"]').count() === 1, 'focus on the heading; the result is a status');
    check(await p.evaluate(() => localStorage.getItem('trialrun.pay.v1') === null || !/Anna|example\.test/.test(localStorage.getItem('trialrun.pay.v1'))) && await p.evaluate(() => !/Anna|anna@/.test(JSON.stringify(localStorage))), 'nothing of it is stored on the device');
    await p.click('#view [data-go="paywall"]');
    check(await p.evaluate(() => TR.S.view) === 'paywall', 'Back goes to where they came from (the paywall)');
    await p.click('#view [data-go="withdraw"] >> nth=0');
    await p.waitForSelector('#wd-form');
    check(await p.$eval('#wd-name', (e) => e.value) === 'Anna Müller', 'a new visit starts at the form again, with what was typed');
    await ctx.close();
  }

  /* ---------- 3. A device subscription, signed in, failures, field errors, UK, not set up ---------- */
  {
    const { ctx, p } = await mk({ device: true, nation: 'eng', reply: (d, n) => (n === 1 ? [502, { error: 'server' }] : [200, { ok: true, id: 'aaaaaaaa-bbbb-4ccc-8ddd-000000000002', reference: 'W-AAAAAAAB', receivedAt: RECEIVED, outcome: 'cancelled', refund: 'review', matched: 'device' }]) });
    await toMe(p);
    check(await p.locator('#pay-me [data-go="withdraw"]').count() === 1, 'a subscription bought in Germany on this device: the plan card has one link (in a UK place too)');
    await paywall(p);
    check(!(await p.locator('#wd-paywall').count()), 'a UK place: the paywall gets no withdrawal link');
    await go(p, 'withdraw');
    await p.waitForSelector('#wd-form');
    check((await viewText(p)).includes(W.en['withdrawal.device_note']), 'the form says the device\'s subscription goes with it');
    await fill(p, { pass: 'learner' });
    await p.click('[data-act="wdnext"]');
    check((await viewText(p)).includes(W.en['withdrawal.sum_device']), 'and the summary lists it');
    await p.click('[data-act="wdconfirm"]');
    await p.waitForSelector('#wd-msg');
    check(await active(p) === 'wd-msg' && await p.locator('#wd-msg[role="alert"]').innerText().then((x) => x.trim() === W.en['withdrawal.failed']), 'a failure on our side: said plainly, focused, how to withdraw otherwise');
    await p.click('[data-act="wdconfirm"]');
    await p.waitForSelector('#wd-done');
    const s = p.W.calls.filter((c) => c.path === '/withdraw');
    check(s.length === 2 && s[0].body.requestId === s[1].body.requestId && s[1].body.ref === SESSION, 'the retry has the same request id (one statement), and the device\'s Checkout session', s.map((c) => c.body));
    const t = await viewText(p);
    check(t.includes(W.en['withdrawal.outcome.cancelled']) && t.includes(W.en['withdrawal.refund.review']), 'cancelled, and a person looks at the refund', t);
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ cloud: true });
    await go(p, 'withdraw');
    await p.waitForSelector('#wd-form');
    check((await viewText(p)).includes(W.en['withdrawal.account_note']), 'signed in: the form says the account goes with it');
    await fill(p);
    await p.click('[data-act="wdnext"]'); await p.click('[data-act="wdconfirm"]');
    await p.waitForSelector('#wd-done');
    check(p.W.calls.find((c) => c.path === '/withdraw').auth === 'Bearer jwt-test', 'and the sign-in token is sent');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ offline: true });
    await go(p, 'withdraw'); await p.waitForSelector('#wd-form');
    await fill(p); await p.click('[data-act="wdnext"]'); await p.click('[data-act="wdconfirm"]');
    await p.waitForSelector('#wd-msg');
    check((await p.innerText('#wd-msg')).trim() === W.en['withdrawal.offline'] && await p.locator('[data-act="wdconfirm"]:not([disabled])').count() === 1, 'offline: said so, and Confirm can be pressed again');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ reply: () => [400, { error: 'bad_request', fields: ['email'] }] });
    await go(p, 'withdraw'); await p.waitForSelector('#wd-form');
    await fill(p); await p.click('[data-act="wdnext"]'); await p.click('[data-act="wdconfirm"]');
    await p.waitForSelector('#wd-email-err');
    check(await active(p) === 'wd-email' && (await p.innerText('#wd-email-err')).trim() === W.en['withdrawal.err.email'], 'the Worker refuses a field: back to the form, that field marked and focused');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ config: { paymentsUrl: '' } });
    await go(p, 'withdraw');
    check((await p.innerText('#wd-off')).trim() === W.en['withdrawal.not_set_up'] && !(await p.locator('#wd-form').count()), 'no Worker address: no form, and how to withdraw instead');
    await ctx.close();
  }

  /* ---------- 4. Keyboard, 320 px, light and dark, axe, reduced motion ---------- */
  for (const [width, scheme] of [[320, 'light'], [320, 'dark'], [390, 'dark'], [1280, 'light']]) {
    const { ctx, p } = await mk({ width, scheme, reducedMotion: 'reduce', device: true });
    await paywall(p);
    await axe(p, `paywall with the link, ${width}px ${scheme}`);
    await p.focus('#wd-paywall button[data-go="withdraw"]');
    await p.keyboard.press('Enter');
    await p.waitForSelector('#wd-form');
    await axe(p, `form, ${width}px ${scheme}`);
    check(!(await wide(p)).length, `${width}px ${scheme}: nothing wider than the screen (form)`, await wide(p));
    await p.keyboard.press('Tab');
    check(await active(p) === 'wd-name', `keyboard (${width}px): Tab from the heading reaches the name`);
    await p.keyboard.type('Anna Müller');
    await p.keyboard.press('Tab'); await p.keyboard.type('anna@example.test');
    await p.keyboard.press('Tab');
    check(await active(p) === 'wd-pass', `keyboard (${width}px): then the plans`);
    await p.keyboard.press('Space');
    await p.keyboard.press('Tab');
    check(await active(p) === 'wdnext', `keyboard (${width}px): then Continue`);
    await p.keyboard.press('Enter');
    await p.waitForSelector('#wd-summary');
    await axe(p, `summary, ${width}px ${scheme}`);
    check(!(await wide(p)).length, `${width}px ${scheme}: nothing wider than the screen (summary)`, await wide(p));
    const sz = await p.$eval('[data-act="wdconfirm"]', (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
    check(sz[0] >= 24 && sz[1] >= 24, `${width}px: "Confirm withdrawal here" is at least 24 px`, sz);
    await p.keyboard.press('Tab');
    check(await active(p) === 'wdconfirm', `keyboard (${width}px): Tab reaches "Confirm withdrawal here"`);
    await p.keyboard.press('Enter');
    await p.waitForSelector('#wd-done');
    await axe(p, `received, ${width}px ${scheme}`);
    check(!(await wide(p)).length, `${width}px ${scheme}: nothing wider than the screen (received)`, await wide(p));
    /* errors too */
    await go(p, 'me'); await go(p, 'withdraw'); await p.waitForSelector('#wd-form');
    await p.fill('#wd-name', ''); await p.click('[data-act="wdnext"]');
    await axe(p, `form with errors, ${width}px ${scheme}`);
    if (width === 320 && scheme === 'light') {
      const red = await p.$eval('#wd-name-err', (e) => getComputedStyle(e).color);
      check(red && red !== 'rgb(0, 0, 0)', 'the error text is in the error colour as well as in words', red);
    }
    await ctx.close();
  }

  /* ---------- 5. German and Welsh (drafts) ---------- */
  for (const lang of ['de', 'cy']) {
    const { ctx, p } = await mk({ lang });
    await paywall(p);
    check((await p.innerText('#wd-paywall')).includes(W[lang]['withdrawal.paywall_note']), `${lang}: the paywall link in ${lang}`);
    await go(p, 'withdraw'); await p.waitForSelector('#wd-form');
    let t = await viewText(p);
    check(t.includes(W[lang]['withdrawal.heading']) && t.includes(W[lang]['withdrawal.lede']) && t.includes(W[lang]['withdrawal.plan_legend']), `${lang}: the form in ${lang}`);
    const english = ['withdrawal.lede', 'withdrawal.email_hint', 'withdrawal.waiver_note', 'withdrawal.cancel_note', 'withdrawal.other_note'].filter((k) => t.includes(W.en[k].slice(0, 30)));
    check(!english.length, `${lang}: no English on the form`, english);
    await p.click('[data-act="wdnext"]');
    check((await p.innerText('#wd-name-err')).trim() === W[lang]['withdrawal.err.name'], `${lang}: the checks in ${lang}`);
    await fill(p);
    await p.click('[data-act="wdnext"]');
    check((await p.innerText('[data-act="wdconfirm"]')).trim() === W[lang]['withdrawal.confirm'], `${lang}: "${W[lang]['withdrawal.confirm']}"`);
    await p.click('[data-act="wdconfirm"]');
    await p.waitForSelector('#wd-done');
    t = await viewText(p);
    check(t.includes(plain(W[lang]['withdrawal.done_heading'])) && t.includes(plain(W[lang]['withdrawal.outcome.not_found'])), `${lang}: the result in ${lang}`, t);
    check(p.W.calls.find((c) => c.path === '/withdraw').body.locale === lang, `${lang}: the acknowledgement is asked for in ${lang}`);
    await axe(p, `${lang}, received`);
    await ctx.close();
  }

  await b.close(); web.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('withdrawal: all passed');
})().catch((e) => { console.error(e); console.log(ERRS.join('\n')); process.exit(1); });
