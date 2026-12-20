/* Payments and the free tier (www/js/app/features/payments, behind the payments flag).
   Checks: with the flag off nothing changes at all; what is free and what needs a pass (access.json covers every
   road item, safety content stays free even if listed as paid); the paywall at the right stops, lessons, the test,
   the live trial and the certificate; prices per place (one per country); web checkout with the waiver tick,
   return from Stripe, cancel, codes, restore and refunds; the web price test (stable per install, recorded in
   analytics); store builds (RevenueCat stand-in: store prices only, no web prices, Stripe, code box or web links);
   passes from an account and a household; analytics events without personal data.
   The payments Worker, Stripe and RevenueCat are replaced by stand-ins: nothing leaves the machine.
   Run with: NODE_PATH=$(npm root -g) node tests/payments.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const { until } = require('./lib/until');
const ROOT = path.join(__dirname, '..', 'www'), DIR = path.join(__dirname, 'shots') + path.sep;
fs.mkdirSync(DIR, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PORT = 5193, URL = `http://localhost:${PORT}/`, PAY = 'https://pay.test';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const ROAD = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/road.json'), 'utf8'));
const ACCESS = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/access.json'), 'utf8'));
const PRICES = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/prices.json'), 'utf8'));
const PLACES = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/places.json'), 'utf8'));
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 } };
const ALLOWED_PROPS = ['stop', 'gate', 'channel', 'market', 'price_test', 'variant', 'pass', 'test'];

/* A stand-in for the payments Worker. */
const worker = () => ({ checkouts: [], claims: [], sessions: {}, codes: { PILOT50: { ok: true, kind: 'discount', percentOff: 50 }, 'RESCUE-FREE': { ok: true, kind: 'free_pass', pass: 'learner' } }, calls: [] });
/* A stand-in for RevenueCat's Capacitor plugin (installed before the app loads). */
const CAPACITOR = (platform) => `(function () {
  var owned = [], log = window.__rc = [];
  var info = function () { var a = {}; owned.forEach(function (p) { if (p === 'household_pass') { a.household = {}; a.learner = {}; } if (p === 'learner_pass') a.learner = {}; }); return { entitlements: { active: a }, allPurchasedProductIdentifiers: owned.slice() }; };
  window.__rcOwn = function (p) { owned.push(p); };
  window.Capacitor = { isNativePlatform: function () { return true; }, getPlatform: function () { return '${platform}'; }, Plugins: { Purchases: {
    configure: function (o) { log.push(['configure', o.apiKey, o.appUserID]); return Promise.resolve(); },
    getProducts: function (o) { log.push(['getProducts', o.productIdentifiers.join(','), o.type]); return Promise.resolve({ products: [{ identifier: 'learner_pass', priceString: '£14.99' }, { identifier: 'household_pass', priceString: '£24.99' }] }); },
    getCustomerInfo: function () { return Promise.resolve({ customerInfo: info() }); },
    purchaseStoreProduct: function (o) { log.push(['purchase', o.product.identifier]); if (window.__rcCancel) return Promise.reject({ code: '1', userCancelled: true }); owned.push(o.product.identifier); return Promise.resolve({ customerInfo: info(), productIdentifier: o.product.identifier }); },
    restorePurchases: function () { log.push(['restore']); return Promise.resolve({ customerInfo: info() }); },
    presentCodeRedemptionSheet: function () { log.push(['offerSheet']); return Promise.resolve(); },
    getAppUserID: function () { return Promise.resolve({ appUserID: '$RCAnonymousID:abc123def456' }); },
    logIn: function (o) { log.push(['logIn', o.appUserID]); return Promise.resolve({ customerInfo: info(), created: false }); }
  } } };
})();`;
/* A stand-in accounts service (like tests/account.js), with passes. */
const CLOUD = (passes, covered) => `(function () {
  var u = null, subs = [], log = window.__cloudLog = [];
  var ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.__signIn = function () { u = { id: '11111111-1111-4111-8111-111111111111', email: 'a@example.com' }; subs.forEach(function (f) { f(u, 'SIGNED_IN'); }); };
  window.TRCloud = { enabled: true, init: function () { return ok({ user: u }); }, user: function () { return u; }, onChange: function (f) { subs.push(f); return function () {}; },
    pushProgress: function () { return ok(); }, mergeOnFirstSignIn: function () { return ok({ source: 'local' }); }, listHousehold: function () { return ok({ household: null }); },
    listEntitlements: function () { log.push('list'); return ok({ passes: ${JSON.stringify(passes)} }); },
    householdPass: function () { log.push('household'); return ok({ covered: ${!!covered} }); },
    accessToken: function () { return ok({ token: 'jwt-test' }); } };
})();`;

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const mk = async ({ flags = {}, config = {}, save = SAVE, capacitor = null, cloud = null, stubPayments = false, access = null, W = worker(), viewport = { width: 390, height: 844 } } = {}) => {
    const ctx = await b.newContext({ viewport, timezoneId: 'Europe/London', serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    /* Analytics events, kept across reloads and the trip to Stripe (sessionStorage). */
    await ctx.addInitScript(() => { let real; const keep = () => { try { sessionStorage.setItem('__ev', JSON.stringify(window.__ev)); } catch (e) { /* other origin */ } };
      try { window.__ev = JSON.parse(sessionStorage.getItem('__ev') || '[]'); } catch (e) { window.__ev = []; }
      Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => real, set: (v) => { real = v; v.track = (n, p) => { window.__ev.push([n, p || {}]); keep(); }; } }); });
    if (capacitor) await ctx.addInitScript(capacitor);
    const extra = `\nObject.assign(window.TR_CONFIG, ${JSON.stringify(config)}); Object.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});`;
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + extra }));
    if (cloud) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: cloud }));
    if (stubPayments) await ctx.route('**/js/app/features/payments/*.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'export {};' }));
    if (access) await ctx.route('**/content/en/access.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(access) }));
    const asked = [];
    ctx.on('request', (r) => asked.push(r.url()));
    await ctx.route(PAY + '/**', async (r) => {
      const req = r.request(), u = new globalThis.URL(req.url()), headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Content-Type': 'application/json' };
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
      const body = req.postData() ? JSON.parse(req.postData()) : null;
      W.calls.push({ path: u.pathname, body, auth: req.headers().authorization || '' });
      const send = (status, data) => r.fulfill({ status, headers, body: JSON.stringify(data) });
      if (u.pathname === '/checkout') { W.checkouts.push(body); return send(200, { url: 'https://checkout.stripe.com/c/pay/cs_test_fake', id: 'cs_test_fake' }); }
      if (u.pathname === '/session') { const s = W.sessions[u.searchParams.get('id')]; return s ? send(200, s) : send(404, { error: 'not_found' }); }
      if (u.pathname === '/code') { const c = W.codes[body.code]; return c ? send(200, c) : send(404, { ok: false, error: 'unknown_code' }); }
      if (u.pathname === '/claim') { W.claims.push(body.refs); return send(200, { ok: true, claimed: body.refs.length }); }
      if (u.pathname === '/redeem') return send(200, { ok: true, pass: 'learner' });
      return send(404, {});
    });
    await ctx.route('https://checkout.stripe.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Stripe Checkout (stand-in)</title><p>Pay</p>' }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    p.W = W; p.asked = asked;
    return p;
  };
  const events = (p) => p.evaluate(() => window.__ev);
  const view = (p) => p.evaluate(() => TR.S.view);
  const text = (p) => p.locator('#view').innerText();
  const set = (p, fn, arg) => p.evaluate(([f, a]) => { new Function('S', 'a', f)(TR.S, a); TR.save(); TR.render(); }, [fn.toString().replace(/^[^{]*{|}$/g, ''), arg]);
  const openLesson = async (p, n) => { await p.click('#tabs button[data-go="learn"]'); await p.click(`button[data-lesson="${n}"]`); await until(p, (n) => TR.S.view === 'paywall' || (TR.S.view === 'learn' && String(TR.S.learn.open) === String(n)), n); };

  /* ---------- 1. Data: every road item is classified once; safety items are never in the paid list ---------- */
  {
    const lists = Object.fromEntries(ACCESS.items.map((i) => [i.id, i.gates]));
    const roadItems = ROAD.items.flatMap((s) => s.items);
    const where = (g) => ['free', 'safety', 'pass'].filter((k) => lists[k].includes(g));
    check(roadItems.every((g) => where(g).length === 1), 'access.json: every road item is in exactly one of free, safety and pass', roadItems.filter((g) => where(g).length !== 1));
    check(['live', 'practice'].every((g) => lists.pass.includes(g)) && lists.free.includes('trial'), 'access.json: the quick trial is free; the live trial and practice need a pass');
    check(['match', 'l1', 'l2', 'l3', 'trial'].every((g) => lists.free.includes(g)) && ROAD.items[0].items.every((g) => lists.free.includes(g)), 'free tier: stop 1 (breed matcher), the quick trial and the first three lessons');
    check(['l6', 'l11', 'ad', 'place'].every((g) => lists.safety.includes(g)), 'safety stays free: when to phone the vet (l11), poisons (l6), the dodgy advert check and the law card for your place');
    check(lists.pass.includes('cert'), 'the certificate needs a pass');
    const markets = PRICES.items.filter((m) => m.onSale);
    check(new Set(markets.map((m) => m.country)).size === markets.length, 'prices.json: one price per country');
    const placed = PRICES.items.flatMap((m) => m.places);
    check(new Set(placed).size === placed.length && placed.every((id) => PLACES.items.some((x) => x.id === id)), 'prices.json: each place is in at most one market and every place id exists');
    check(['de-ni', 'de-hb', 'de-be', 'de-nw'].every((id) => PRICES.items.find((m) => m.id === 'de').places.includes(id)), 'every German place (Lower Saxony, Bremen, Berlin, NRW) pays the one German price');
  }

  /* ---------- 2. Flag off (the shipped config): no change at all ---------- */
  {
    const snap = async (p) => {
      const out = {};
      for (const v of ['road', 'learn', 'me', 'trial', 'test', 'pass', 'match', 'local']) { await p.evaluate((v) => { TR.S.view = v; TR.render(); }, v); out[v] = await p.evaluate(() => document.getElementById('view').innerHTML); }
      await p.evaluate(() => { TR.S.view = 'stop'; TR.S.stop = 9; TR.render(); }); out.stop = await p.evaluate(() => document.getElementById('view').innerHTML);
      return out;
    };
    const p = await mk();
    await p.goto(URL);
    check(await p.evaluate(() => !TR.VIEWS.paywall && !TR.VIEWS.paid && !TR.payOn), 'flag off: no paywall views are registered (the payments modules are not even loaded)');
    check(!p.asked.some((u) => /access\.json|prices\.json|strings-payments\.json/.test(u)) && !p.W.calls.length, 'flag off: no payments content or wording is loaded and the Worker is never called', p.asked.filter((u) => /payments|prices|access/.test(u)));
    await openLesson(p, 4);
    check(await p.evaluate(() => TR.S.view === 'learn' && TR.S.learn.open === 4), 'flag off: lesson 4 opens as before');
    await p.goto(URL + '#test');
    check(await view(p) === 'test', 'flag off: the Test screen opens as before');
    const a = await snap(p);
    check(await p.locator('.pay-locked, #pay-me, .pay-lock').count() === 0, 'flag off: no locks and no pass card anywhere');
    check(await p.evaluate(() => localStorage.getItem('trialrun.pay.v1') === null), 'flag off: nothing is stored for payments');
    const q = await mk({ stubPayments: true });
    await q.goto(URL);
    await openLesson(q, 4);
    await q.goto(URL + '#test');
    const c = await snap(q);
    const diff = Object.keys(a).filter((k) => a[k] !== c[k]);
    check(diff.length === 0, 'flag off: every main screen is identical to the app with the payments code taken out', diff);
    check(!(await events(p)).some(([n]) => /paywall|purchase|price_test/.test(n)), 'flag off: no payments analytics events');
    await p.context().close(); await q.context().close();
  }

  /* ---------- 3. Flag on, website, England: what is free, what opens the paywall ---------- */
  {
    const p = await mk({ flags: { payments: true }, config: { paymentsUrl: PAY } });
    await p.goto(URL);
    check(p.asked.some((u) => /access\.json/.test(u)) && p.asked.some((u) => /prices\.json/.test(u)) && p.asked.some((u) => /strings-payments\.json/.test(u)), 'flag on: the access, price and wording files load');
    check(await p.locator('button.stop-btn[data-stop="9"] .pay-lock').count() === 1 && await p.locator('button.stop-btn[data-stop="1"] .pay-lock').count() === 0, 'Road: a lock on a stop that needs a pass (the test), none on stop 1');
    check(/needs a pass/.test(await p.getAttribute('button.stop-btn[data-stop="9"]', 'aria-label')), 'the lock is announced to screen readers');
    for (const n of [1, 2, 3]) { await openLesson(p, n); check(await p.evaluate((n) => TR.S.view === 'learn' && TR.S.learn.open === n, n), `lesson ${n} is free`); }
    for (const n of [6, 11]) { await openLesson(p, n); check(await p.evaluate((n) => TR.S.view === 'learn' && TR.S.learn.open === n, n), `lesson ${n} (safety) is free`); }
    await p.click('#tabs button[data-go="learn"]'); await p.evaluate(() => { TR.S.learn.open = null; TR.render(); });
    check(await p.locator('button[data-lesson="4"].pay-locked').count() === 1 && await p.locator('button[data-lesson="11"].pay-locked').count() === 0 && await p.locator('button[data-lesson="ad"].pay-locked').count() === 0, 'Learn: locked lessons show a lock; safety lessons and the advert check do not');
    check(/Rules where you live/i.test(await text(p)), 'Learn: the rules card for your place is still there');
    await p.click('button[data-lesson="ad"]'); await until(p, () => TR.S.view === 'learn' && TR.S.learn.open === 'ad');
    check(await p.evaluate(() => TR.S.view === 'learn' && TR.S.learn.open === 'ad'), 'Spot the dodgy advert is free');
    await p.click('#tabs button[data-go="learn"]');
    await p.click('button[data-lesson="4"]'); await until(p, () => TR.S.view === 'paywall');
    check(await view(p) === 'paywall' && /This part needs a pass/.test(await text(p)), 'lesson 4 opens the paywall');
    check(/stop 7: The law where you live/.test(await text(p)), 'the paywall says which stop was reached');
    const ev = await events(p), shown = ev.filter(([n]) => n === 'paywall_shown');
    check(shown.length === 1 && shown[0][1].stop === 7 && shown[0][1].gate === 'l4' && shown[0][1].market === 'uk', 'paywall_shown is tracked once, with the stop id', shown);
    const t = await text(p);
    check(/Pay once\. No subscription\./.test(t) && /Restore purchases/.test(t), 'the paywall says pay once, no subscription, and offers Restore purchases');
    check(/£15/.test(t) && /£25/.test(t) && /Learner pass/.test(t) && /Household pass/.test(t) && /up to 4 people/.test(t), 'UK prices: Learner £15 and Household £25 for up to 4 people');
    check(/Always free/.test(t) && /when to phone the vet/.test(t) && /dodgy advert/.test(t) && /rules where you live/.test(t), 'the paywall lists what stays free, safety first');
    check(await p.locator('summary', { hasText: 'pilot or partner code' }).count() === 1, 'web: a pilot or partner code box');
    await p.screenshot({ path: DIR + 'payments-paywall-web.png', fullPage: true });
    await p.click('button[data-go="learn"]');
    check(await view(p) === 'learn', 'Back returns to where they were');
    // the stop screen, deep links, the live trial, the certificate
    await p.evaluate(() => { TR.S.stop = 7; TR.go('stop'); });
    check(await p.locator('#pay-stop').count() === 1 && /Some parts of this stop need a pass/.test(await text(p)) && await p.locator('#juris').count() === 1, 'stop 7: the law card for your place is there, with a note that one part needs a pass');
    await p.goto(URL + '#test');
    check(await view(p) === 'paywall' && (await events(p)).some(([n, x]) => n === 'paywall_shown' && x.gate === 'test' && x.stop === 9), 'a link straight to the test opens the paywall (stop 9)');
    await p.goto(URL + '#pass');
    check(await view(p) === 'paywall' && await p.locator('button[data-jstep]').count() > 3, 'the certificate needs a pass, but the handover checklist stays usable on its paywall');
    await p.click('button[data-jstep="g:see"]');
    check(await p.evaluate(() => TR.S.jsteps['g:see'] === true), 'ticking the checklist works without a pass');
    /* The trial is the realistic simulation (sim2, on by default): its live choice carries data-mode="live" */
    await p.click('#tabs button[data-go="trial"]');
    await p.click('button[data-mode="live"]'); await until(p, () => TR.S.view === 'paywall');
    check(await view(p) === 'paywall' && (await events(p)).some(([n, x]) => n === 'paywall_shown' && x.gate === 'live' && x.stop === 8), 'choosing the live trial opens the paywall');
    await p.click('#tabs button[data-go="trial"]');
    await p.click('button[data-act="gamesit"]'); await until(p, () => TR.S.view === 'paywall');
    check(await view(p) === 'paywall', 'the stand-alone games need a pass');
    await p.click('#tabs button[data-go="trial"]');
    if (await p.locator('[data-sim-mode="quick"][aria-pressed="false"]').count()) await p.click('[data-sim-mode="quick"]');
    await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session', { timeout: 10000 }).catch(() => {});
    check(await p.evaluate(() => TR.S.view === 'trial' && !!TR.S.sim && TR.S.sim.mode === 'quick' && TR.S.sim.phase !== 'idle') && await p.locator('#sim-session').count() === 1, 'the quick trial is free and starts as before');
    // Me
    await p.click('#tabs button[data-go="me"]'); await ME.openMeFor(p, '#pay-me');
    check(await p.locator('#pay-me').count() === 1 && /free version/.test(await p.locator('#pay-me').innerText()), 'Me: a "Your pass" card with Restore purchases');
    await p.screenshot({ path: DIR + 'payments-me-free.png' });
    await p.context().close();
  }

  /* ---------- 3b. The hour-by-hour trial (sim2 off, for a trial started before the simulation): the same gates ---------- */
  {
    const p = await mk({ flags: { payments: true, sim2: false }, config: { paymentsUrl: PAY } });
    await p.goto(URL + '#trial');
    await p.click('button[data-mode="live"]'); await until(p, () => TR.S.view === 'paywall');
    check(await view(p) === 'paywall' && (await events(p)).some(([n, x]) => n === 'paywall_shown' && x.gate === 'live' && x.stop === 8), 'sim2 off: choosing the hour-by-hour live trial opens the paywall');
    await p.click('#tabs button[data-go="trial"]');
    await p.click('button[data-act="tstart"]'); await until(p, () => TR.S.trial.status === 'running');
    check(await p.evaluate(() => TR.S.view === 'trial' && TR.S.trial.status === 'running' && TR.S.trial.mode === 'quick'), 'sim2 off: the hour-by-hour quick trial is free and starts as before');
    await p.evaluate(() => { TR.S.trial = TR.newTrial(); TR.save(); TR.render(); });
    await p.click('button[data-act="gamesit"]'); await until(p, () => TR.S.view === 'paywall');
    check(await view(p) === 'paywall', 'sim2 off: the stand-alone games need a pass');
    await p.context().close();
  }

  /* ---------- 4. Safety stays free even if the data file lists it as paid by mistake ---------- */
  {
    const bad = JSON.parse(JSON.stringify(ACCESS)); bad.items.find((i) => i.id === 'pass').gates.push('l11', 'ad', 'place', 'l6');
    const p = await mk({ flags: { payments: true }, config: { paymentsUrl: PAY }, access: bad });
    await p.goto(URL);
    await openLesson(p, 11);
    check(await p.evaluate(() => TR.S.view === 'learn' && TR.S.learn.open === 11), 'safety wins: "when to phone the vet" stays free even if access.json lists it as paid');
    check(await p.evaluate(() => ['l6', 'ad', 'place'].every((g) => !TR.gateNeedsPass(g))), 'and so do poisons, the advert check and the law card');
    await p.context().close();
  }

  /* ---------- 5. Prices per place ---------- */
  {
    const p = await mk({ flags: { payments: true }, config: { paymentsUrl: PAY } });
    await p.goto(URL + '#paywall');
    const priceAt = async (nation) => { await p.evaluate((n) => { TR.S.nation = n; TR.S.view = 'paywall'; TR.render(); }, nation); return p.locator('.pay-price').allInnerTexts(); };
    check(JSON.stringify(await priceAt('sco')) === JSON.stringify(['£15', '£25']), 'Scotland: £15 and £25', await priceAt('sco'));
    check(JSON.stringify(await priceAt('de-ni')) === JSON.stringify(['€19.99', '€29.99']), 'Lower Saxony: €19.99 and €29.99', await priceAt('de-ni'));
    check(JSON.stringify(await priceAt('de-be')) === JSON.stringify(['€19.99', '€29.99']), 'Berlin pays the same German price (one price per country)');
    check(JSON.stringify(await priceAt('at')) === JSON.stringify(['€19.99', '€29.99']), 'Austria: €19.99 and €29.99');
    const ch = await priceAt('ch-zh');
    check(ch.length === 2 && /CHF\s?19\.90/.test(ch[0]) && /CHF\s?29\.90/.test(ch[1]), 'Canton Zurich: CHF 19.90 and CHF 29.90', ch);
    check(JSON.stringify(await priceAt('ch-bs')) === JSON.stringify(ch), 'every Swiss canton pays the Swiss price');
    check(JSON.stringify(await priceAt('us')) === JSON.stringify(['£15', '£25']), 'United States (no market yet): falls back to the UK price');
    await priceAt('fr');
    check(/not on sale in France yet/.test(await text(p)) && await p.locator('.pay-price').count() === 0, 'France: "not on sale here yet", no price');
    await p.evaluate(() => { TR.S.nation = 'de-ni'; TR.S.view = 'paywall'; TR.render(); });
    await p.click('button[data-act="paypick"][data-pass="learner"]');
    check(/right of withdrawal/.test(await p.locator('.pay-consent').innerText()) && await p.locator('button[data-go="withdraw"]').count() === 1, 'Germany: the EU withdrawal wording and a "withdraw from contract" link');
    await p.click('button[data-go="withdraw"]');
    check(await view(p) === 'withdraw' && /Withdraw from contract/.test(await text(p)), 'the withdrawal link opens its (placeholder) page');
    await p.context().close();
  }

  /* ---------- 6. Web checkout: consent tick, Stripe, back with a pass; cancel; codes ---------- */
  {
    const W = worker();
    W.sessions.cs_test_paid0000001 = { paid: true, refunded: false, pass: 'learner', market: 'uk' };
    const p = await mk({ flags: { payments: true }, config: { paymentsUrl: PAY }, W });
    await p.goto(URL);
    await openLesson(p, 5);
    check(await view(p) === 'paywall', 'lesson 5 needs a pass');
    await p.click('button[data-act="paypick"][data-pass="learner"]');
    const box = p.locator('#pay-consent');
    check(await box.count() === 1 && !(await box.isChecked()), 'the cancellation waiver box is there and not ticked');
    check(/lose my 14-day right to cancel/.test(await p.locator('.pay-consent').innerText()), 'UK waiver wording (draft for legal review)');
    check(await p.locator('button[data-act="paycheckout"]').isDisabled(), 'no checkout without the tick');
    await p.click('summary:has-text("pilot or partner code")');
    await p.fill('#pay-code-in', 'nope');
    await p.click('button[data-act="paycode"]'); await until(p, () => /isn't recognised/.test(document.getElementById('pay-msg')?.innerText || ''));
    check(/isn't recognised/.test(await p.locator('#pay-msg').innerText()), 'an unknown code is refused kindly');
    await p.fill('#pay-code-in', 'pilot50');
    await p.click('button[data-act="paycode"]'); await until(p, () => /Code applied/.test(document.getElementById('pay-msg')?.innerText || ''));
    check(/Code applied/.test(await p.locator('#pay-msg').innerText()) && /50% off/.test(await text(p)), 'a pilot code (Stripe promotion code) is applied');
    await p.check('#pay-consent');
    check(!(await p.locator('button[data-act="paycheckout"]').isDisabled()), 'the tick enables checkout');
    await Promise.all([p.waitForURL(/checkout\.stripe\.com/), p.click('button[data-act="paycheckout"]')]);
    const sent = W.checkouts[0];
    check(sent && sent.pass === 'learner' && sent.market === 'uk' && sent.consent === true && sent.code === 'PILOT50' && /^[\w-]{8,64}$/.test(sent.requestId) && !('amount' in sent), 'checkout asks the Worker for a Learner pass in the UK, with consent and the code, never an amount', sent);
    check(p.url().startsWith('https://checkout.stripe.com/'), 'the browser goes to Stripe Checkout');
    await p.goto(URL + '?checkout=cs_test_paid0000001#paid');
    await p.waitForFunction(() => TR.S.view === 'paid' && /Thank you/.test(document.getElementById('view').innerText), null, { timeout: 5000 }).catch(() => {});
    check(/Thank you/.test(await text(p)) && /receipt comes from Stripe/.test(await text(p)), 'back from Stripe: thank you, and the receipt comes from Stripe');
    check(!/checkout=/.test(p.url()) && /#paid$/.test(p.url()), 'the session id is removed from the address bar', p.url());
    check(await p.evaluate(() => TR.hasPass() && TR.payAccess().pass === 'learner'), 'the Learner pass is on this device');
    await openLesson(p, 5);
    check(await p.evaluate(() => TR.S.view === 'learn' && TR.S.learn.open === 5) && await p.locator('.pay-locked').count() === 0, 'with a pass, lesson 5 opens and nothing shows a lock');
    await p.goto(URL + '#test');
    check(await view(p) === 'test', 'with a pass, the test opens');
    const ev = await events(p);
    const names = ev.map(([n]) => n);
    check(['paywall_shown', 'purchase_started', 'purchase_completed'].every((n) => names.includes(n)), 'events: paywall_shown, purchase_started, purchase_completed', names);
    const pay = ev.filter(([n]) => /paywall|purchase|price_test/.test(n));
    check(pay.every(([, x]) => Object.keys(x).every((k) => ALLOWED_PROPS.includes(k)) && !/@|cs_test|jwt|Biscuit/.test(JSON.stringify(x))), 'events carry no personal data (no names, emails, session ids or tokens)', pay);
    await p.click('#tabs button[data-go="me"]'); await ME.openMeFor(p, '#pay-me');
    check(/Learner pass/.test(await p.locator('#pay-me').innerText()) && /bought on this device/.test(await p.locator('#pay-me').innerText()), 'Me shows the pass');
    // a refund, found by Restore purchases
    W.sessions.cs_test_paid0000001 = { paid: false, refunded: true, pass: 'learner', market: 'uk' };
    await p.click('#pay-me button[data-act="payrestore"]');
    await until(p, () => !TR.hasPass(), { timeout: 15000 });   /* the Worker's answer: on a slow runner it can take a while */
    check(await p.evaluate(() => !TR.hasPass()), 'a refunded web purchase loses the pass');
    W.sessions.cs_test_paid0000001 = { paid: true, refunded: false, pass: 'learner', market: 'uk' };
    await p.click('#pay-me button[data-act="payrestore"]');
    await until(p, () => TR.hasPass() && /Found your Learner pass/.test(document.getElementById('pay-me')?.innerText || ''), { timeout: 15000 });
    check(await p.evaluate(() => TR.hasPass()) && /Found your Learner pass/.test(await p.locator('#pay-me').innerText()) && (await events(p)).some(([n, x]) => n === 'purchase_restored' && x.channel === 'web'), 'Restore purchases finds it again (purchase_restored)');
    // cancelled at Stripe
    await p.evaluate(() => { localStorage.removeItem('trialrun.pay.v1'); });
    await p.goto(URL + '?checkout=cancelled#paywall');
    check(await view(p) === 'paywall' && /No payment was taken/.test(await text(p)) && !/checkout=/.test(p.url()), 'cancelled at Stripe: back on the paywall, "No payment was taken"');
    await p.context().close();
  }

  /* ---------- 7. Price test (web only, priceTest flag) ---------- */
  {
    const p = await mk({ flags: { payments: true, priceTest: true }, config: { paymentsUrl: PAY } });
    await p.goto(URL);
    await openLesson(p, 4);
    const v1 = await p.evaluate(() => TR.priceVariant());
    const shown1 = (await p.locator('.pay-price').allInnerTexts())[0];
    await p.reload();
    const v2 = await p.evaluate(() => TR.priceVariant());
    check(v1 && v2 && v1.key === v2.key && PRICES.priceTest.variants.some((v) => v.key === v1.key), 'price test: the variant is stable for an install across reloads', [v1, v2]);
    check(shown1 === '£' + v1.amount / 100, 'price test: the Learner pass shows the variant price', [shown1, v1]);
    check((await p.locator('.pay-price').allInnerTexts())[1] === '£25', 'price test: the Household pass is unchanged');
    const spread = await p.evaluate(() => { const c = {}; for (let i = 0; i < 300; i++) { const k = TR.hashPick('install-' + i + ':learner-uk-2027a', 3); c[k] = (c[k] || 0) + 1; } return c; });
    check(Object.keys(spread).length === 3 && Object.values(spread).every((n) => n > 60), 'price test: installs spread across all variants', spread);
    const ev = await events(p);
    check(ev.filter(([n]) => n === 'price_test_assigned').length === 1 && ev.some(([n, x]) => n === 'paywall_shown' && x.variant === v1.key && x.price_test === 'learner-uk-2027a'), 'price test: recorded in analytics once, and on paywall_shown', ev);
    await p.click('button[data-act="paypick"][data-pass="learner"]');
    await p.check('#pay-consent');
    await Promise.all([p.waitForURL(/checkout\.stripe\.com/), p.click('button[data-act="paycheckout"]')]);
    check(p.W.checkouts[0].variant === v1.key, 'price test: the variant goes to the Worker (which decides the amount)');
    await p.context().close();
    const q = await mk({ flags: { payments: true }, config: { paymentsUrl: PAY } });
    await q.goto(URL + '#paywall');
    check(await q.evaluate(() => TR.priceVariant() === null) && (await q.locator('.pay-price').allInnerTexts())[0] === '£15', 'price test off: no variant, normal price');
    await q.context().close();
  }

  /* ---------- 8. Store build (iOS): store prices only; no web prices, Stripe, code box or web links ---------- */
  {
    const p = await mk({ flags: { payments: true, priceTest: true }, config: { paymentsUrl: PAY, revenuecatIosKey: 'appl_test_public' }, capacitor: CAPACITOR('ios') });
    await p.goto(URL);
    check(await p.evaluate(() => TR.storeBuild() === true && TR.isNative() === true), 'storeBuild() is true inside the native app');
    await openLesson(p, 4);
    await p.waitForFunction(() => TR.IAP.state === 'ready', null, { timeout: 5000 }).catch(() => {});
    await p.evaluate(() => TR.render());
    const t = await text(p), html = await p.evaluate(() => document.getElementById('view').innerHTML);
    check(await view(p) === 'paywall' && /£14\.99/.test(t) && /£24\.99/.test(t), 'store build: the paywall shows the store prices (from RevenueCat)');
    check(!/£15\b|£25\b|€|CHF/.test(t), 'store build: no web prices');
    check(!/Stripe/i.test(t) && await p.locator('[data-act="paycheckout"], #pay-consent').count() === 0, 'store build: no Stripe checkout');
    check(await p.locator('#pay-code-in, .pay-code').count() === 0 && !/pilot or partner code/.test(t), 'store build: no code entry box');
    check(!/href="https?:/.test(html) && !/website|on the web|cheaper/i.test(t), 'store build: no links or calls to buy on the web');
    check(await p.evaluate(() => TR.priceVariant() === null), 'store build: no price test');
    check(/Pay once\. No subscription\./.test(t) && /Restore purchases/.test(t), 'store build: pay once, no subscription, Restore purchases');
    check(await p.locator('button[data-act="payoffer"]').count() === 1, 'iOS: Apple\'s own offer code sheet is offered');
    const rc = await p.evaluate(() => window.__rc);
    check(rc.some((c) => c[0] === 'configure' && c[1] === 'appl_test_public') && rc.some((c) => c[0] === 'getProducts' && c[1] === 'learner_pass,household_pass' && c[2] === 'NON_SUBSCRIPTION'), 'RevenueCat is configured with the iOS key and the two non-consumable products', rc);
    await p.screenshot({ path: DIR + 'payments-paywall-store.png', fullPage: true });
    await p.evaluate(() => { window.__rcCancel = true; });
    await p.click('button[data-act="paybuy"][data-pass="household"]'); await until(p, () => /No payment was taken/.test(document.getElementById('view').innerText));
    check(/No payment was taken/.test(await text(p)) && await p.evaluate(() => !TR.hasPass()), 'a cancelled store purchase takes nothing and unlocks nothing');
    await p.evaluate(() => { window.__rcCancel = false; });
    await p.click('button[data-act="paybuy"][data-pass="household"]'); await until(p, () => TR.payAccess().pass === 'household');
    check(await p.evaluate(() => TR.payAccess().pass === 'household'), 'buying the Household pass in the app unlocks everything');
    const ev = await events(p);
    check(ev.some(([n, x]) => n === 'purchase_started' && x.channel === 'app_store') && ev.some(([n, x]) => n === 'purchase_completed' && x.pass === 'household' && x.channel === 'app_store'), 'store purchase events (app_store channel)');
    check(!p.W.calls.length, 'store build: the web checkout Worker is never called');
    await p.context().close();
    // a new install: Restore purchases brings the pass back from the store
    const q = await mk({ flags: { payments: true }, config: { revenuecatAndroidKey: 'goog_test_public' }, capacitor: CAPACITOR('android') });
    await q.goto(URL + '#paywall');
    await q.waitForFunction(() => TR.IAP.state === 'ready', null, { timeout: 5000 }).catch(() => {});
    check(await q.locator('button[data-act="payoffer"]').count() === 0, 'Android: no App Store offer code button');
    await q.evaluate(() => window.__rcOwn('learner_pass'));
    await q.click('button[data-act="payrestore"]'); await until(q, () => TR.payAccess().pass === 'learner');
    check(await q.evaluate(() => TR.payAccess().pass === 'learner') && (await events(q)).some(([n, x]) => n === 'purchase_restored' && x.channel === 'play_store'), 'Android: Restore purchases restores the Learner pass (purchase_restored)');
    await q.context().close();
  }

  /* ---------- 9. Passes from the account, a household, and claiming earlier purchases ---------- */
  {
    const W = worker();
    const p = await mk({ flags: { payments: true }, config: { paymentsUrl: PAY }, cloud: CLOUD([], true), W });
    await p.goto(URL);
    await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('trialrun.pay.v1') || '{"v":1}'); s.web = [{ pass: 'learner', ref: 'cs_test_earlier00001', market: 'uk', at: 1, revoked: true }]; localStorage.setItem('trialrun.pay.v1', JSON.stringify(s)); });
    await p.reload();
    check(await p.evaluate(() => !TR.hasPass()), 'signed out, with no pass: locked');
    await p.evaluate(() => window.__signIn());
    await until(p, () => TR.payAccess().pass === 'household' && TR.payAccess().viaHousehold);
    check(await p.evaluate(() => TR.payAccess().pass === 'household' && TR.payAccess().viaHousehold), 'signed in: a household pass held by someone in their household covers them');
    await until.node(() => W.claims.length >= 1);
    check(W.claims.length === 1 && W.claims[0].includes('cs_test_earlier00001') && W.calls.find((c) => c.path === '/claim').auth === 'Bearer jwt-test', 'on sign-in, purchases made on this device are claimed for the account (with the access token)', W.claims);
    await p.click('#tabs button[data-go="me"]'); await ME.openMeFor(p, '#pay-me');
    check(/shared by your household/.test(await p.locator('#pay-me').innerText()), 'Me says the pass is shared by the household');
    await p.context().close();
    const q = await mk({ flags: { payments: true }, config: { paymentsUrl: PAY }, cloud: CLOUD([{ pass: 'learner', source: 'app_store' }], false) });
    await q.goto(URL);
    await q.evaluate(() => window.__signIn());
    await until(q, () => TR.payAccess().pass === 'learner' && TR.payAccess().source === 'account');
    check(await q.evaluate(() => TR.payAccess().pass === 'learner' && TR.payAccess().source === 'account'), 'signed in on the web: a pass bought in the app comes from the account');
    await q.context().close();
  }

  /* ---------- 10. Narrow screens ---------- */
  {
    const p = await mk({ flags: { payments: true }, config: { paymentsUrl: PAY }, viewport: { width: 320, height: 640 } });
    await p.goto(URL + '#paywall');
    await p.click('button[data-act="paypick"][data-pass="household"]');
    await p.click('summary:has-text("pilot or partner code")');
    const over = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#view *')].some((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > window.innerWidth + 1; }));
    check(!over, 'no sideways overflow on the paywall at 320px');
    await p.context().close();
    // With no payments website set, the "not switched on" note is neutral
    // information (.alert.info), not an error.
    const q = await mk({ flags: { payments: true }, config: { paymentsUrl: '' }, viewport: { width: 320, height: 640 } });
    await q.goto(URL + '#paywall');
    await until(q, () => [...document.querySelectorAll('#view .alert')].some((e) => /not switched on in this version yet/.test(e.textContent)));
    const note = await q.evaluate(() => { const a = [...document.querySelectorAll('#view .alert')].find((e) => /not switched on in this version yet/.test(e.textContent)); return a ? { info: a.classList.contains('info'), bg: getComputedStyle(a).backgroundColor } : null; });
    check(note && note.info, 'the "Buying a pass is not switched on" note is styled as information, not an error');
    await q.context().close();
  }

  await b.close(); server.close();
  console.log('errors', errs);
  process.exit(errs.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
