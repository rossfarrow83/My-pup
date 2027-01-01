/* Stripe Payment Links on the website (features/payments/links.js; the paymentLinks flag with payments;
   docs/launch-by-hand.md). The accounts service and Stripe are stand-ins: a page at https://buy.stripe.com/... is
   answered here and never reaches Stripe; nothing leaves the machine.
   1. Flag off: as shipped nothing new is fetched; with payments on and paymentLinks off (the default), even with link
      addresses in config.js, the paywall and Me are exactly as before (byte for byte against the same config without
      the links) and the payments Worker's checkout is what the button uses; paymentLinks on with payments off fetches
      nothing either.
   2. Flag on: accounts off says so; signed out asks to sign in first (the choices disabled); signed in, choosing a plan
      moves focus to the tick, the button waits for the tick, and Continue opens the plan's link with
      client_reference_id = the account's id (and the add-on's link for the second person); no call to the payments
      Worker; purchase_started without personal data. Addresses that are not Stripe Payment Links are ignored.
      Back with ?paylink=done: the "switched on by hand" message, and the address cleaned. Me: Stripe's billing page
      through the portal login link, for a plan on the account.
   3. Keyboard only; 320 px with no sideways scroll; light and dark with axe (WCAG 2.2 AA).
   4. German and Welsh: the wording from strings-paylinks.json.
   Run with: NODE_PATH=$(npm root -g) node tests/paylinks.js */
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
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, xp: 40 };
const LOCALE = { en: 'en-GB', de: 'de-DE', cy: 'cy-GB' };
const W = Object.fromEntries(['en', 'de', 'cy'].map((l) => [l, Object.assign({},
  JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings-payments.json'), 'utf8')),
  JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings-paylinks.json'), 'utf8')))]));
const plain = (s) => String(s).replace(/<[^>]+>/g, '').replace(/[\u2060\u00a0]/g, (c) => (c === '\u00a0' ? ' ' : '')).replace(/\s+/g, ' ').trim();
const UID = '11111111-1111-4111-8111-111111111111';
const LINKS = { paymentLinkPlan: 'https://buy.stripe.com/test_plan0001', paymentLinkSecondPerson: 'https://buy.stripe.com/test_seat0002', paymentLinkPortal: 'https://billing.stripe.com/p/login/test_portal03' };
const PAY = 'https://pay.test';

/* The stand-in accounts service: signed out until window.__signIn(); passes as given. */
const CLOUD = (passes) => `(function () {
  var u = null, subs = [];
  var ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.__signIn = function () { u = { id: '${UID}', email: 'a@example.test' }; subs.forEach(function (f) { f(u, 'SIGNED_IN'); }); };
  window.TRCloud = { enabled: true, init: function () { return ok({ user: u }); }, user: function () { return u; }, onChange: function (f) { subs.push(f); return function () {}; },
    signIn: function () { return ok(); }, signOut: function () { return ok(); }, pushProgress: function () { return ok(); }, mergeOnFirstSignIn: function () { return ok({ source: 'local' }); },
    listHousehold: function () { return ok({ household: null }); }, listEntitlements: function () { return ok({ passes: ${JSON.stringify(passes || [])} }); },
    householdPass: function () { return ok({ covered: false }); }, accessToken: function () { return ok({ token: 'jwt-test' }); } };
})();`;

(async () => {
  await new Promise((r) => web.listen(0, r));
  const URL = 'http://localhost:' + web.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };
  /* flags/config over the shipped config.js; accounts: the stand-in (null: accounts off). */
  const mk = async ({ flags = {}, config = {}, accounts = null, lang = 'en', width = 390, scheme = 'light', hash = '', query = '', signedIn = false } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, timezoneId: 'Europe/London', locale: LOCALE[lang], colorScheme: scheme, serviceWorkers: 'block' });
    await ctx.addInitScript(({ s, lang }) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(Object.assign({}, s, { locale: lang }))); } }, { s: SAVE, lang });
    await ctx.addInitScript(() => { let real; window.__ev = [];
      Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => real, set: (v) => { real = v; v.track = (n, p) => { window.__ev.push([n, p || {}]); }; } }); });
    const body = CONFIG + `\nObject.assign(window.TR_CONFIG, ${JSON.stringify(config)}); Object.assign(window.TR_CONFIG.flags, ${JSON.stringify(Object.assign({ locales: ['en', 'de', 'cy'] }, flags))});`;
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body }));
    if (accounts) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: accounts }));
    const outside = [];
    /* Stripe's pages: answered here. The payments Worker: recorded, so a call to it would show. Anything else outside: empty. */
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => {
      const u = r.request().url(); outside.push(u);
      if (/^https:\/\/(buy|billing)\.stripe\.com\//.test(u)) return r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html lang="en"><title>Stripe stand-in</title><h1>Stripe stand-in</h1></html>' });
      return r.fulfill({ status: 204, body: '' });
    });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.fetched = []; p.outside = outside;
    p.on('request', (r) => p.fetched.push(r.url()));
    p.on('pageerror', (e) => errs.push(`FAIL uncaught (${lang} ${width}px ${scheme}): ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(`FAIL console error (${lang}): ${m.text().slice(0, 300)}`); });
    await p.goto(URL + query + hash);
    await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 30000 });
    if (signedIn) { await p.evaluate(() => window.__signIn()); await p.waitForTimeout(200); }
    return { ctx, p };
  };
  const fetchedLinks = (p) => p.fetched.some((u) => /features\/payments\/links\.js|strings-paylinks/.test(u));
  const paywall = async (p) => { await p.evaluate(() => { TR.S.view = 'paywall'; TR.render(); }); await p.waitForSelector('.pay-passes'); };
  const viewHtml = (p) => p.evaluate(() => document.getElementById('view').innerHTML);
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).include('#view').withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(`${v.id} ${n.target.join(' ')} ${n.html.slice(0, 120)}`);
    check(!bad.length, `axe (WCAG 2.2 AA) finds nothing on the paywall: ${label}`, bad);
  };
  const wide = (p) => p.evaluate(() => [...document.querySelectorAll('#view *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > document.documentElement.clientWidth + 1; }).map((e) => e.tagName + '.' + e.className).slice(0, 5));
  const ON = { payments: true, paymentLinks: true };

  /* ---------- 1. Flag off ---------- */
  check(/^\s*paymentLinks: false,?\s*$/m.test(CONFIG) && /^\s*payments: false,/m.test(CONFIG) && /paymentLinkPlan: "",/.test(CONFIG) && /paymentLinkSecondPerson: "",/.test(CONFIG) && /paymentLinkPortal: "",/.test(CONFIG),
    'shipped: config.js has paymentLinks: false, payments: false and empty Payment Link addresses');
  const flagsJs = fs.readFileSync(path.join(ROOT, 'js/app/core/flags.js'), 'utf8'), remote = fs.readFileSync(path.join(ROOT, 'js/app/core/remote-flags.js'), 'utf8');
  check(/^\s*paymentLinks: false,/m.test(flagsJs) && /paymentLinks:\s*\{ off: true,\s*on: false \}/.test(remote), 'the default is off, and the remote switches may only switch it off');
  {
    const { ctx, p } = await mk({ accounts: CLOUD() });
    await p.evaluate(() => { TR.S.view = 'me'; TR.render(); }); await p.waitForTimeout(400);
    check(!fetchedLinks(p) && !(await p.evaluate(() => !!TR.VIEWS.paywall)), 'as shipped: no Payment Link module or wording is fetched, no paywall');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: { paymentLinks: true }, config: LINKS, accounts: CLOUD() });
    await p.waitForTimeout(400);
    check(!fetchedLinks(p) && !(await p.evaluate(() => !!TR.VIEWS.paywall)), 'paymentLinks on with payments off: nothing fetched, no paywall');
    await ctx.close();
  }
  {
    /* payments on, paymentLinks off: the same screens with and without link addresses in config.js */
    const shots = {};
    for (const [k, config] of [['plain', { paymentsUrl: PAY }], ['links', Object.assign({ paymentsUrl: PAY }, LINKS)]]) {
      const { ctx, p } = await mk({ flags: { payments: true }, config, accounts: CLOUD(), signedIn: true });
      await paywall(p);
      shots[k] = { paywall: await viewHtml(p) };
      await p.click('button[data-act="paypick"][data-pass="learner"]');
      shots[k].picked = await viewHtml(p);
      shots[k].button = await p.locator('#pay-consent').count() + ':' + await p.locator('[data-act="paycheckout"]').count() + ':' + await p.locator('[data-act="paylinkgo"]').count();
      await p.evaluate(() => { TR.S.view = 'me'; TR.render(); }); await p.waitForTimeout(300);
      shots[k].me = await viewHtml(p);
      shots[k].fetched = fetchedLinks(p);
      await ctx.close();
    }
    check(!shots.plain.fetched && !shots.links.fetched, 'payments on, paymentLinks off (the default): links.js and its wording are never fetched, even with link addresses set');
    check(shots.plain.paywall === shots.links.paywall && shots.plain.picked === shots.links.picked && shots.plain.me === shots.links.me, 'payments on, paymentLinks off: the paywall, the chosen plan and Me are byte for byte as without the link addresses');
    check(shots.links.button === '1:1:0', 'payments on, paymentLinks off: the Worker\'s tick and checkout button, no Payment Link button', shots.links.button);
  }

  /* ---------- 2. Flag on ---------- */
  {
    const { ctx, p } = await mk({ flags: ON, config: LINKS });
    await paywall(p);
    const t = plain(await p.textContent('#view'));
    check(t.includes(plain(W.en['paylinks.needs_accounts'])) && (await p.locator('button[data-act="paypick"]:disabled').count()) === 2, 'accounts off: says subscribing needs accounts, the choices are disabled');
    check(fetchedLinks(p), 'flag on: links.js and its wording are fetched');
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: ON, config: Object.assign({ paymentsUrl: PAY }, LINKS), accounts: CLOUD() });
    await paywall(p);
    const t = plain(await p.textContent('#view'));
    check(t.includes(plain(W.en['paylinks.sign_in_first'])) && (await p.locator('button[data-act="paypick"]:disabled').count()) === 2 && (await p.locator('#paylink-signin button[data-go="me"]').count()) === 1, 'signed out: asks to sign in first, with a Sign in button; the choices are disabled');
    check(/\$6\.99 a month/.test(t) && /\+\$3 a month/.test(t), 'the plan at $6.99 a month and +$3 a month for a second person', t.slice(0, 300));
    check(!(await p.locator('.pay-code').count()), 'no code box (a promotion code is typed on Stripe\'s page)');
    await p.click('#paylink-signin button[data-go="me"]'); await p.waitForTimeout(300);
    check(await p.evaluate(() => TR.S.view) === 'me', 'Sign in goes to Me');
    await ctx.close();
  }
  for (const [pass, link] of [['learner', LINKS.paymentLinkPlan], ['household', LINKS.paymentLinkSecondPerson]]) {
    const { ctx, p } = await mk({ flags: ON, config: Object.assign({ paymentsUrl: PAY }, LINKS), accounts: CLOUD(), signedIn: true });
    await paywall(p);
    await p.click(`button[data-act="paypick"][data-pass="${pass}"]`);
    check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'pay-link-consent', `${pass}: choosing it moves focus to the tick box`);
    check(await p.locator('[data-act="paylinkgo"]').isDisabled(), `${pass}: Continue waits for the tick`);
    const t = plain(await p.textContent('#view'));
    check(t.includes(plain(W.en['paylinks.by_hand'])) && t.includes(plain(W.en['payments.stripe_note'])), `${pass}: says the plan is switched on by hand, not straight away`);
    await p.check('#pay-link-consent');
    await Promise.all([p.waitForURL(/buy\.stripe\.com/), p.click('[data-act="paylinkgo"]')]);
    check(p.url() === link + '?client_reference_id=' + UID, `${pass}: Continue opens its Payment Link with client_reference_id (the account's id) and nothing else`, p.url());
    check(!p.outside.some((u) => u.startsWith(PAY)), `${pass}: the payments Worker is never called`, p.outside.filter((u) => u.startsWith(PAY)));
    await ctx.close();
  }
  {
    /* purchase_started: no personal data (read before leaving for Stripe) */
    const { ctx, p } = await mk({ flags: ON, config: LINKS, accounts: CLOUD(), signedIn: true });
    await paywall(p);
    await p.click('button[data-act="paypick"][data-pass="learner"]');
    await p.check('#pay-link-consent');
    await p.route(/buy\.stripe\.com/, (r) => r.abort());
    const started = await p.evaluate(() => new Promise((res) => {
      const orig = window.TRTelemetry.track;
      window.TRTelemetry.track = (n, x) => { orig(n, x); if (n === 'purchase_started') res([n, x]); };
      document.querySelector('[data-act="paylinkgo"]').click();
    }));
    check(started && JSON.stringify(started[1]) === JSON.stringify({ pass: 'learner', channel: 'web', market: 'uk' }), 'purchase_started: pass, channel and market only (no id, email or address)', started);
    await ctx.close();
  }
  {
    const bad = { paymentLinkPlan: 'http://buy.stripe.com/test_plan0001', paymentLinkSecondPerson: 'https://buy.stripe.example/test_seat0002', paymentLinkPortal: 'https://billing.stripe.com/p/login/x?y=1' };
    const { ctx, p } = await mk({ flags: ON, config: bad, accounts: CLOUD(), signedIn: true });
    await paywall(p);
    check((await p.locator('button[data-act="paypick"]:disabled').count()) === 2 && plain(await p.textContent('#view')).includes(plain(W.en['payments.web_not_set_up'])), 'addresses that are not Stripe Payment Links (http, another host) are ignored: nothing to buy');
    const more = { paymentLinkPlan: 'https://buy.stripe.com/test_plan0001?prefilled_email=a%40example.test', paymentLinkSecondPerson: 'https://buy.stripe.com/../evil' };
    await ctx.close();
    const r2 = await mk({ flags: ON, config: more, accounts: CLOUD(), signedIn: true });
    await paywall(r2.p);
    check((await r2.p.locator('button[data-act="paypick"]:disabled').count()) === 2, 'a link with its own query, or an odd path, is ignored too');
    await r2.ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: ON, config: LINKS, accounts: CLOUD(), signedIn: true, query: '?paylink=done', hash: '#paywall' });
    await p.waitForSelector('#pay-msg');
    await p.waitForFunction((m) => (document.getElementById('pay-msg') || {}).textContent === m, W.en['paylinks.thanks'], { timeout: 5000 }).catch(() => {});
    check(await p.textContent('#pay-msg') === W.en['paylinks.thanks'], 'back with ?paylink=done: "switched on by hand" in the status line', await p.textContent('#pay-msg'));
    check(!/paylink=/.test(p.url()), 'and the address no longer has ?paylink=', p.url());
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ flags: ON, config: LINKS, accounts: CLOUD([{ pass: 'learner', source: 'admin' }]), signedIn: true });
    await p.waitForTimeout(300);
    await p.evaluate(() => { TR.S.view = 'me'; TR.render(); });
    await ME.openMeFor(p, '#pay-me');
    const a = await p.evaluate(() => { const l = document.querySelector('#pay-me a.btn'); return l ? { href: l.getAttribute('href'), target: l.target, rel: l.rel, text: l.textContent } : null; });
    check(a && a.href === LINKS.paymentLinkPortal && a.target === '_blank' && /noopener/.test(a.rel) && a.text === W.en['payments.manage'], 'Me, a plan on the account: Manage subscription opens Stripe\'s billing page (the portal login link)', a);
    check(plain(await p.textContent('#pay-me')).includes(plain(W.en['paylinks.manage'])), 'Me: says cancelling is on Stripe\'s billing page');
    await ctx.close();
  }

  /* ---------- 3. Keyboard, 320 px, light and dark, axe ---------- */
  {
    const { ctx, p } = await mk({ flags: ON, config: LINKS, accounts: CLOUD(), signedIn: true });
    await paywall(p);
    await p.focus('button[data-act="paypick"][data-pass="learner"]');
    await p.keyboard.press('Enter');
    check(await p.evaluate(() => document.activeElement.id) === 'pay-link-consent', 'keyboard: Enter on Choose moves focus to the tick');
    await p.keyboard.press('Space');
    await p.keyboard.press('Tab');
    check(await p.evaluate(() => document.activeElement.dataset.act) === 'paylinkgo', 'keyboard: Space ticks, Tab reaches Continue');
    await Promise.all([p.waitForURL(/buy\.stripe\.com/), p.keyboard.press('Enter')]);
    check(p.url().startsWith(LINKS.paymentLinkPlan + '?'), 'keyboard: Enter opens the Payment Link');
    await ctx.close();
  }
  for (const [width, scheme] of [[320, 'light'], [320, 'dark'], [1280, 'dark']]) {
    for (const signedIn of [false, true]) {
      const { ctx, p } = await mk({ flags: ON, config: LINKS, accounts: CLOUD(), signedIn, width, scheme });
      await paywall(p);
      if (signedIn) { await p.click('button[data-act="paypick"][data-pass="household"]'); }
      check(!(await wide(p)).length, `${width}px ${scheme} ${signedIn ? 'signed in, chosen' : 'signed out'}: nothing wider than the screen`, await wide(p));
      await axe(p, `${width}px ${scheme}, ${signedIn ? 'signed in with the tick' : 'signed out'}`);
      await ctx.close();
    }
  }

  /* ---------- 4. German and Welsh ---------- */
  for (const lang of ['de', 'cy']) {
    const { ctx, p } = await mk({ flags: ON, config: LINKS, accounts: CLOUD(), lang });
    await paywall(p);
    let t = plain(await p.textContent('#view'));
    check(t.includes(plain(W[lang]['paylinks.sign_in_first'])) && !t.includes(plain(W.en['paylinks.sign_in_first'])), `${lang}: "sign in first" in ${lang}`);
    await p.evaluate(() => window.__signIn()); await p.waitForTimeout(200);
    await paywall(p);
    await p.click('button[data-act="paypick"][data-pass="learner"]');
    t = plain(await p.textContent('#view'));
    check(t.includes(plain(W[lang]['paylinks.by_hand'])) && !t.includes(plain(W.en['paylinks.by_hand'])), `${lang}: "switched on by hand" in ${lang}`);
    await axe(p, lang);
    await ctx.close();
  }

  await b.close(); web.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('paylinks: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
