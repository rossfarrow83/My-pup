/* Store readiness (features/store/*, join.html, the admin console's AI answers tab), all behind flags that ship OFF.
   Checks: with every store flag off nothing changes (every main screen identical to the app with the store modules
   taken out, no store wording loaded, nothing stored, no Worker called, the share card and the admin console as
   before, even inside a native wrapper); the AI helper consent gate (names Anthropic, nothing is sent before
   agreeing, "Not now", consent stored with version and time, recorded in the account when signed in, withdrawn in
   Me); "Report this answer" (reason required, what is sent, the reference, the email fallback); the share card on
   the web (download and copy link) and in the app (system share sheet with the picture, cancel, no picture);
   ordinary reminders on Android; universal links routed to the existing link routes (and other hosts ignored); the
   App Review demo sign-in; the waitlist going through the Worker when Turnstile is set up; the AI answers tab.
   The ask Worker, the email Worker, Supabase, Turnstile and Capacitor are stand-ins: nothing leaves the machine.
   Run with: NODE_PATH=$(npm root -g) node tests/store.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const STR = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings-store.json'), 'utf8'));
const SB = 'https://fake-project.supabase.co', ASK = 'https://ask.test', EMAIL = 'https://email.test';
const SITE = JSON.parse(fs.readFileSync(path.join(ROOT, 'brand.json'), 'utf8')).siteUrl;   /* the site address (npm run rebrand may change it) */
const ANSWER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'sco', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, name: 'Rosie Smith' };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'apikey, authorization, content-type, prefer', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Content-Type': 'application/json' };
const STORE_MODULES = ['store/ai', 'store/review', 'store/native', 'store/links'];
const FLAGS_OFF = { aiConsent: false, nativeShare: false, appLinks: false, reviewerDemo: false };

/* A signed-in accounts stand-in. verifyCode accepts 123456 only; signInWithTokenHash accepts one token. */
const CLOUD = `(function () {
  var u = window.__signedIn ? { id: '11111111-1111-4111-8111-111111111111', email: 'rosie@example.org' } : null, log = window.__cloudLog = [];
  var ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = { enabled: true, init: function () { return ok({ user: u }); }, user: function () { return u; }, onChange: function () { return function () {}; },
    pushProgress: function () { return ok(); }, mergeOnFirstSignIn: function () { return ok({ source: 'local' }); }, listHousehold: function () { return ok({ household: null }); },
    getProfile: function () { return ok({ profile: null }); }, accessToken: function () { return ok({ token: 'jwt-test' }); },
    signIn: function (e) { log.push(['signIn', e]); return ok(); },
    verifyCode: function (e, c) { log.push(['verifyCode', e, c]); if (c === '123456') { u = { id: 'u-1', email: e }; return ok({ user: u }); } return Promise.resolve({ ok: false, error: { code: 'invalid_code', message: 'That code is not right, or it has expired. Ask for a new one.' } }); },
    signInWithTokenHash: function (h, t) { log.push(['signInWithTokenHash', h, t]); if (h === 'demo-token-hash-123') { u = { id: 'u-demo', email: 'review@example.org' }; return ok({ user: u }); } return Promise.resolve({ ok: false, error: { code: 'invalid_code', message: 'x' } }); },
    recordConsent: function (k, g, w) { log.push(['recordConsent', k, g, w]); return ok(); } };
})();`;

/* A native wrapper stand-in: Capacitor with the Share, Filesystem, App and LocalNotifications plugins. */
const capacitor = (o) => {
  const log = window.__cap = [];
  const ln = { schedule: async (x) => { log.push(['schedule', x]); return { notifications: [] }; }, getPending: async () => ({ notifications: [] }), cancel: async () => {},
    changeExactNotificationSetting: async () => { log.push(['exactSettings']); }, requestPermissions: async () => ({ display: 'granted' }), addListener: () => Promise.resolve({ remove() {} }) };
  window.Capacitor = {
    isNativePlatform: () => true, getPlatform: () => o.platform,
    Plugins: {
      Share: { share: async (x) => { log.push(['share', x]); if (o.shareCancel) throw new Error('Share canceled'); return {}; } },
      Filesystem: { writeFile: async (x) => { log.push(['writeFile', x.path, x.directory, (x.data || '').slice(0, 8)]); if (o.fsFail) throw new Error('no space'); return { uri: 'file:///cache/' + x.path }; } },
      App: { addListener: (n, cb) => { log.push(['listen', n]); window.__appOpen = cb; return Promise.resolve({ remove() {} }); }, getLaunchUrl: async () => (o.launch ? { url: o.launch } : undefined) },
      LocalNotifications: ln
    },
    registerPlugin: (n) => window.Capacitor.Plugins[n]
  };
};

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };

  const mk = async ({ flags = {}, config = {}, save = SAVE, cloud = false, signedIn = false, stub = [], cap = null, W = null, viewport = { width: 390, height: 844 } } = {}) => {
    W = W || { ask: [], sb: [], email: [], reportReply: { status: 200, body: 'ABCD2345' }, waitReply: { status: 201, body: { ok: true } } };
    const ctx = await b.newContext({ viewport, timezoneId: 'Europe/London', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    await ctx.addInitScript(() => { let real; window.__ev = []; Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => real, set: (v) => { real = v; v.track = (n, p) => window.__ev.push([n, p || {}]); } }); });
    if (signedIn) await ctx.addInitScript(() => { window.__signedIn = true; });
    if (cap) await ctx.addInitScript(capacitor, cap);
    const extra = `\nObject.assign(window.TR_CONFIG, ${JSON.stringify(config)}); window.TR_CONFIG.flags = Object.assign(window.TR_CONFIG.flags || {}, ${JSON.stringify(flags)});`;
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + extra }));
    if (cloud) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CLOUD }));
    for (const s of stub) await ctx.route(`**/js/app/features/${s}.js`, (r) => r.fulfill({ contentType: 'text/javascript', body: 'export {};' }));
    const asked = [];
    ctx.on('request', (r) => asked.push(r.url()));
    const reply = (r, status, data) => r.fulfill({ status, headers: CORS, body: data === undefined ? '' : JSON.stringify(data) });
    await ctx.route(ASK + '/**', (r) => {
      const req = r.request(); if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      W.ask.push(JSON.parse(req.postData() || '{}'));
      return reply(r, 200, { id: ANSWER_ID, answer: 'Start with short spells in the crate with the door open [1].', sources: [{ title: 'Dogs Trust', url: 'https://www.dogstrust.org.uk/' }], safety: 'ok' });
    });
    await ctx.route(SB + '/**', (r) => {
      const req = r.request(), u = new globalThis.URL(req.url()); if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      W.sb.push({ path: u.pathname, body: req.postData() ? JSON.parse(req.postData()) : null, headers: req.headers() });
      if (u.pathname === '/rest/v1/rpc/report_ai_answer') return reply(r, W.reportReply.status, W.reportReply.body);
      if (u.pathname === '/rest/v1/waitlist') return reply(r, 201);
      return reply(r, 404, {});
    });
    await ctx.route(EMAIL + '/**', (r) => {
      const req = r.request(), u = new globalThis.URL(req.url()); if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      const body = req.postData() ? JSON.parse(req.postData()) : null;
      W.email.push({ path: u.pathname, body });
      if (u.pathname === '/review/sign-in') return body && body.email === 'review@example.org' && body.code === '24681357' ? reply(r, 200, { token_hash: 'demo-token-hash-123', type: 'magiclink' }) : reply(r, 401, { error: 'invalid_code' });
      if (u.pathname === '/forms/waitlist') return reply(r, W.waitReply.status, W.waitReply.body);
      return reply(r, 404, {});
    });
    /* Turnstile stand-in: renders nothing and hands over a token at once. */
    await ctx.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ contentType: 'text/javascript',
      body: 'window.turnstile = { render: function (el, o) { setTimeout(function () { o.callback("ts-token-1"); }, 10); return "w1"; }, reset: function () {} }; setTimeout(function () { window.trTurnstileReady && window.trTurnstileReady(); }, 0);' }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|Service Worker registration blocked|status of 4\d\d/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.W = W; p.asked = asked;
    return p;
  };
  const settle = (p, ms = 200) => p.waitForTimeout(ms);
  const show = (p, view, stop) => p.evaluate(([v, s]) => { TR.S.view = v; if (s) TR.S.stop = s; TR.render(); }, [view, stop || null]);
  const cap = (p) => p.evaluate(() => window.__cap || []);
  const ev = (p) => p.evaluate(() => window.__ev);

  /* ---------- 1. Every store flag off (the shipped config): no change at all ---------- */
  {
    const snap = async (p) => {
      const out = {};
      for (const v of ['road', 'learn', 'me', 'trial', 'test', 'match', 'local']) { await show(p, v); await settle(p, 50); out[v] = await p.evaluate(() => document.getElementById('view').innerHTML); }
      await show(p, 'stop', 10); out.stop10 = await p.evaluate(() => document.getElementById('view').innerHTML);
      return out;
    };
    const cfg = { askUrl: ASK, supabaseUrl: SB, supabaseAnonKey: 'anon', reviewUrl: EMAIL + '/review/sign-in' };
    const shipped = /aiConsent: false,\s*nativeShare: false,\s*appLinks: false,\s*reviewerDemo: false/.test(CONFIG);
    check(shipped, 'config.js ships with aiConsent, nativeShare, appLinks and reviewerDemo off');
    const p = await mk({ cloud: true, config: cfg, flags: FLAGS_OFF });
    await p.goto(URL);
    const a = await snap(p);
    const q = await mk({ cloud: true, config: cfg, flags: FLAGS_OFF, stub: STORE_MODULES });
    await q.goto(URL);
    const c = await snap(q);
    const diff = Object.keys(a).filter((k) => a[k] !== c[k]);
    check(diff.length === 0, 'flags off: every main screen (and stop 10) is identical to the app with the store modules taken out', diff);
    check(!p.asked.some((u) => /strings-store\.json/.test(u)), 'flags off: the store wording is not loaded');
    await show(p, 'learn');
    check(await p.locator('#tr-ask-q').count() === 1 && await p.locator('#ai-consent, #ai-off').count() === 0, 'flags off: the question box shows straight away, with no consent screen');
    await p.fill('#tr-ask-q', 'How do I start crate training?'); await p.click('.tr-ask button[type=submit]');
    await p.waitForSelector('.tr-ask-a');
    check(p.W.ask.length === 1 && await p.locator('.ai-report').count() === 0, 'flags off: questions go as before and there is no "Report this answer"');
    check(await p.evaluate(() => localStorage.getItem('trialrun.ai.v1') === null), 'flags off: nothing is stored for the AI helper');
    check(!p.W.sb.length && !p.W.email.length, 'flags off: neither Supabase nor the email Worker is called');
    const cv = await p.evaluate(() => TRCloud.verifyCode('review@example.org', '24681357'));
    check(!cv.ok && !p.W.email.length, 'flags off: a wrong code is just a wrong code (the review Worker is not asked)');
    await p.context().close(); await q.context().close();

    /* Inside a native wrapper with the flags off: the share card is the web one and no link is followed. */
    const n = await mk({ flags: FLAGS_OFF, cap: { platform: 'ios', launch: SITE + '#partner=ABCDEFGHJK' } });
    await n.goto(URL);
    await settle(n, 300);
    check(await n.evaluate(() => TR.S.view) === 'road' && !(await cap(n)).some((x) => x[0] === 'listen'), 'flags off: the app does not listen for opened links, and a launch link is ignored');
    await show(n, 'me'); await ME.openMeFor(n, '[data-act="share"]');
    await n.click('[data-act="share"]');
    await n.waitForSelector('#share-img');
    check(await n.locator('#share-native').count() === 0 && !(await cap(n)).some((x) => x[0] === 'share' || x[0] === 'writeFile'), 'flags off: the share card does not use the system share sheet');
    await n.context().close();
  }

  /* ---------- 2. AI helper consent ---------- */
  {
    const cfg = { askUrl: ASK, supabaseUrl: SB, supabaseAnonKey: 'anon' };
    const p = await mk({ flags: { aiConsent: true }, config: cfg });
    await p.goto(URL);
    await show(p, 'learn');
    await p.waitForSelector('#ai-consent');
    const gate = await p.locator('#ai-consent').innerText();
    check(/Anthropic/.test(gate) && /your question/.test(gate) && /not veterinary advice/.test(gate) && /Me/.test(gate), 'consent: the screen names Anthropic, says what is sent, and that it is not veterinary advice', gate);
    check(await p.locator('#tr-ask-q').count() === 0, 'consent: no question box until the person agrees');
    check(await p.locator('#ai-consent a[href="privacy.html"]').count() === 1, 'consent: links to the privacy notice');
    await p.click('[data-act="ainotnow"]');
    await p.waitForSelector('#ai-off');
    check(await p.evaluate(() => localStorage.getItem('trialrun.ai.v1') === null) && !p.W.ask.length, '"Not now": nothing is stored and nothing is sent');
    check(await p.evaluate(() => document.activeElement && document.activeElement.closest('#ai-off') !== null), '"Not now": focus stays in the box');
    await p.click('[data-act="aiagain"]');
    await p.waitForSelector('#ai-consent');
    const before = Date.now();
    await p.click('[data-act="aiagree"]');
    await p.waitForSelector('#tr-ask-q');
    const st = await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.ai.v1')));
    check(st && st.consent && st.consent.granted === true && st.consent.version === 'ai-helper-1' && st.consent.at >= before - 1000, 'agree: the consent is kept with its version and time', st);
    check(await p.evaluate(() => document.activeElement && document.activeElement.id === 'tr-ask-q'), 'agree: focus moves to the question box');
    check((await ev(p)).some(([n, x]) => n === 'ai_consent' && x.granted === true), 'agree: counted (no personal details)');
    await p.fill('#tr-ask-q', 'How do I start crate training?'); await p.click('.tr-ask button[type=submit]');
    await p.waitForSelector('.tr-ask-a');
    check(p.W.ask.length === 1 && p.W.ask[0].nation === 'sco', 'agree: the question goes to the ask Worker as before');

    /* Report this answer */
    check(await p.locator('.ai-report-open').count() === 1 && (await p.locator('.ai-report-open').innerText()) === STR['store.report'], 'report: each answer has "Report this answer"');
    await p.click('.ai-report-open');
    check(await p.evaluate(() => document.activeElement && document.activeElement.type === 'radio'), 'report: opening it moves focus to the first reason');
    await p.click('.ai-report [data-ai="send"]');
    check((await p.locator('.ai-report-msg').innerText()) === STR['store.report_pick'] && !p.W.sb.length, 'report: a reason is required before anything is sent');
    await p.check('.ai-report input[value="wrong"]');
    await p.fill('.ai-report textarea', 'The crate advice is out of date.');
    await p.click('.ai-report [data-ai="send"]');
    await p.waitForSelector('.ai-report-done');
    const call = p.W.sb.find((x) => x.path === '/rest/v1/rpc/report_ai_answer');
    check(call && call.body.p_reason === 'wrong' && call.body.p_answer_id === ANSWER_ID && call.body.p_question === 'How do I start crate training?'
      && call.body.p_answer === 'Start with short spells in the crate with the door open.' && call.body.p_note === 'The crate advice is out of date.' && call.body.p_safety === 'ok' && call.body.p_nation === 'sco',
      'report: sends the reason, the question, the answer (without citation marks), the note and the answer id', call && call.body);
    check(call && call.headers.apikey === 'anon' && call.headers.authorization === 'Bearer anon', 'report: not signed in, so only the public key is used');
    check(/ABCD2345/.test(await p.locator('.ai-report-done').innerText()), 'report: shows the reference');
    check((await ev(p)).some(([n, x]) => n === 'ai_answer_reported' && x.reason === 'wrong' && !('note' in x)), 'report: counted without the note');

    /* Me: withdraw */
    await show(p, 'me'); await ME.openMeFor(p, '#ai-me');
    await p.waitForSelector('#ai-me');
    check(/On\. You agreed on/.test(await p.locator('#ai-me').innerText()), 'Me: shows that the AI helper is on, and since when');
    await p.click('[data-act="aiwithdraw"]');
    await p.waitForSelector('#ai-me');
    check(/Off\. You withdrew/.test(await p.locator('#ai-me').innerText()) && (await p.locator('#ai-me-msg').innerText()) === STR['store.me_withdrawn'], 'Me: withdrawing says so');
    check(await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.ai.v1')).consent.granted === false), 'Me: the withdrawal is kept with its time');
    await show(p, 'learn');
    await p.waitForSelector('#ai-consent');
    check(await p.locator('#tr-ask-q').count() === 0, 'after withdrawing: the consent screen comes back before anything else is sent');
    await p.context().close();

    /* Signed in: the consent goes in the account, the report uses the person's session */
    const s = await mk({ flags: { aiConsent: true }, config: cfg, cloud: true, signedIn: true });
    await s.goto(URL);
    await show(s, 'learn');
    await s.click('[data-act="aiagree"]');
    await s.fill('#tr-ask-q', 'Is chocolate safe?'); await s.click('.tr-ask button[type=submit]');
    await s.waitForSelector('.ai-report-open');
    const log = await s.evaluate(() => window.__cloudLog);
    const rc = log.find((x) => x[0] === 'recordConsent');
    check(rc && rc[1] === 'ai_helper' && rc[2] === true && /^\[ai-helper-1\] /.test(rc[3]) && /Anthropic/.test(rc[3]), 'signed in: the consent is recorded in the account with its exact wording', rc);
    await s.click('.ai-report-open'); await s.check('.ai-report input[value="harmful"]'); await s.click('.ai-report [data-ai="send"]');
    await s.waitForSelector('.ai-report-done');
    check(s.W.sb.find((x) => x.path === '/rest/v1/rpc/report_ai_answer').headers.authorization === 'Bearer jwt-test', 'signed in: the report goes with the person\'s session');
    await s.context().close();

    /* A server error, and no Supabase at all (email fallback) */
    const W = { ask: [], sb: [], email: [], reportReply: { status: 400, body: { message: 'too_many_reports' } } };
    const e = await mk({ flags: { aiConsent: true }, config: cfg, W });
    await e.goto(URL); await show(e, 'learn'); await e.click('[data-act="aiagree"]');
    await e.fill('#tr-ask-q', 'Crates?'); await e.click('.tr-ask button[type=submit]'); await e.waitForSelector('.ai-report-open');
    await e.click('.ai-report-open'); await e.check('.ai-report input[value="other"]'); await e.click('.ai-report [data-ai="send"]');
    await e.waitForFunction((m) => document.querySelector('.ai-report-msg') && document.querySelector('.ai-report-msg').textContent === m, STR['store.report_failed']);
    check(await e.locator('.ai-report [data-ai="send"]').isEnabled(), 'report failed: says so and can be tried again');
    await e.context().close();

    const m = await mk({ flags: { aiConsent: true }, config: { askUrl: ASK, supportEmail: 'help@example.org' } });
    await m.goto(URL); await show(m, 'learn'); await m.click('[data-act="aiagree"]');
    await m.fill('#tr-ask-q', 'Crates?'); await m.click('.tr-ask button[type=submit]'); await m.waitForSelector('.tr-ask-a');
    const href = await m.locator('.ai-report a').getAttribute('href');
    check(/^mailto:help@example\.org\?subject=/.test(href) && href.includes(ANSWER_ID), 'no Supabase: "Report this answer by email" to the support address', href);
    await m.context().close();
  }

  /* ---------- 3. Share card ---------- */
  {
    const w = await mk({ flags: { nativeShare: true } });
    await w.goto(URL);
    await show(w, 'me'); await ME.openMeFor(w, '[data-act="share"]');
    await w.click('[data-act="share"]');
    await w.waitForSelector('#share-img');
    check(await w.locator('#share-native').count() === 0 && (await w.locator('#share-dl, #share-go').count()) === 1, 'web (flag on): the usual share, or download and copy link');
    if (await w.locator('#share-copy').count()) {
      await w.click('#share-copy');
      await w.waitForFunction(() => document.getElementById('share-st').textContent.length > 0);
      check((await w.locator('#share-st').innerText()).includes(SITE.replace(/^https:\/\//, '').replace(/\/$/, '')), 'web: copy link gives the site address');
    }
    await w.context().close();

    const n = await mk({ flags: { nativeShare: true }, cap: { platform: 'ios' } });
    await n.goto(URL);
    await show(n, 'me'); await ME.openMeFor(n, '[data-act="share"]');
    await n.click('[data-act="share"]');
    await n.waitForSelector('#share-native');
    const wrote = (await cap(n)).find((x) => x[0] === 'writeFile');
    check(wrote && wrote[1] === 'pawprentice-progress.png' && wrote[2] === 'CACHE' && wrote[3] === 'iVBORw0K', 'app: the picture is written to the cache folder as a PNG', wrote);
    await n.click('#share-native');
    await n.waitForFunction(() => document.getElementById('share-st').textContent.length > 0);
    const sh = (await cap(n)).find((x) => x[0] === 'share');
    check(sh && sh[1].files && sh[1].files[0] === 'file:///cache/pawprentice-progress.png' && sh[1].url === SITE && /Biscuit/.test(sh[1].text), 'app: the system share sheet gets the picture, the line and the site link', sh);
    check((await ev(n)).some(([k, x]) => k === 'share_card' && x.method === 'native' && x.picture === true), 'app: counted as a native share');
    await n.context().close();

    const c = await mk({ flags: { nativeShare: true }, cap: { platform: 'android', shareCancel: true, fsFail: true } });
    await c.goto(URL);
    await show(c, 'me'); await ME.openMeFor(c, '[data-act="share"]');
    await c.click('[data-act="share"]');
    await c.waitForSelector('#share-native');
    await c.click('#share-native');
    await c.waitForFunction(() => document.getElementById('share-st').textContent.length > 0);
    const sh2 = (await cap(c)).find((x) => x[0] === 'share');
    check(sh2 && !sh2[1].files && sh2[1].url === SITE, 'app: if the picture cannot be saved, the line and the link are still shared');
    check(/not shared/i.test(await c.locator('#share-st').innerText()), 'app: closing the share sheet says it was not shared', await c.locator('#share-st').innerText());
    await c.context().close();
  }

  /* ---------- 4. Ordinary reminders on Android ---------- */
  {
    const a = await mk({ cap: { platform: 'android' } });
    await a.goto(URL);
    const r = await a.evaluate(async () => {
      const ln = window.Capacitor.Plugins.LocalNotifications;
      await ln.schedule({ notifications: [{ id: 1, title: 'x', body: 'y', schedule: { at: new Date(Date.now() + 60000), allowWhileIdle: true } }] });
      return { exactFn: typeof ln.changeExactNotificationSetting, pending: typeof ln.getPending };
    });
    const sc = (await cap(a)).find((x) => x[0] === 'schedule');
    check(sc && sc[1].notifications[0].isExactNotification === false && sc[1].notifications[0].schedule.allowWhileIdle === true, 'Android: every reminder is scheduled as an ordinary (inexact) alarm', sc);
    check(r.exactFn === 'undefined' && r.pending === 'function', 'Android: no "allow reminders on time" (exact alarms) is offered; other calls work as before', r);
    await a.context().close();
    const i = await mk({ cap: { platform: 'ios' } });
    await i.goto(URL);
    check(await i.evaluate(() => typeof window.Capacitor.Plugins.LocalNotifications.changeExactNotificationSetting === 'function'), 'iOS: the notifications plugin is left alone');
    await i.context().close();
    const manifest = fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    check(/SCHEDULE_EXACT_ALARM" tools:node="remove"/.test(manifest) && /USE_EXACT_ALARM" tools:node="remove"/.test(manifest)
      && !/<uses-permission android:name="android\.permission\.(SCHEDULE|USE)_EXACT_ALARM"\s*\/>/.test(manifest), 'Android manifest: exact alarm permissions are removed');
    const pbx = fs.readFileSync(path.join(__dirname, '..', 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
    /* iPhone and iPad (the owner's decision, 29 December 2026; docs/store-review.md item 5): both of the App target's build
       configurations, every iPad orientation, and nothing that asks for the whole screen, so Split View and Slide Over work */
    check((pbx.match(/TARGETED_DEVICE_FAMILY = "1,2";/g) || []).length === 2 && !/TARGETED_DEVICE_FAMILY = 1;/.test(pbx), 'iOS project: iPhone and iPad');
    const plist = fs.readFileSync(path.join(__dirname, '..', 'ios/App/App/Info.plist'), 'utf8');
    const ipad = (/<key>UISupportedInterfaceOrientations~ipad<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(plist) || [])[1] || '';
    check(['Portrait', 'PortraitUpsideDown', 'LandscapeLeft', 'LandscapeRight'].every((o) => ipad.includes('UIInterfaceOrientation' + o + '<')) && !/<key>UIRequiresFullScreen<\/key>\s*<true\/>/.test(plist), 'iOS Info.plist: every iPad orientation, and no full-screen requirement (Split View works)');
    /* The privacy manifest and export compliance (docs/store-review.md, "Privacy manifest and export compliance"): the
       manifest is in the App target's resources, says no tracking, and declares the file timestamp reason the filesystem
       plugin needs; Info.plist answers the encryption question (standard HTTPS only). Both must parse as property lists
       (Python's plistlib, when python3 is there; macOS runners and Ubuntu both have it). */
    const priv = fs.readFileSync(path.join(__dirname, '..', 'ios/App/App/PrivacyInfo.xcprivacy'), 'utf8');
    check(/PrivacyInfo\.xcprivacy in Resources \*\/ = \{isa = PBXBuildFile/.test(pbx) && (pbx.match(/\/\* PrivacyInfo\.xcprivacy in Resources \*\//g) || []).length === 2
      && /path = PrivacyInfo\.xcprivacy;/.test(pbx), 'iOS project: PrivacyInfo.xcprivacy is bundled with the app (Resources)');
    check(/<key>NSPrivacyTracking<\/key>\s*<false\/>/.test(priv) && /<key>NSPrivacyTrackingDomains<\/key>\s*<array\/>/.test(priv)
      && /NSPrivacyAccessedAPICategoryFileTimestamp<\/string>\s*<key>NSPrivacyAccessedAPITypeReasons<\/key>\s*<array>\s*<string>C617\.1<\/string>/.test(priv), 'iOS privacy manifest: no tracking, no tracking domains, file timestamps for the app\'s own files (C617.1)');
    const py = require('child_process').spawnSync('python3', ['-c', 'import plistlib,sys\nfor f in sys.argv[1:]: plistlib.load(open(f, "rb"))', path.join(__dirname, '..', 'ios/App/App/Info.plist'), path.join(__dirname, '..', 'ios/App/App/PrivacyInfo.xcprivacy')], { encoding: 'utf8' });
    if (py.error) console.log('note: python3 not found, the plist parse check is skipped');
    else check(py.status === 0, 'iOS: Info.plist and PrivacyInfo.xcprivacy parse as property lists', py.stderr);
    const cfgSrc = fs.readFileSync(path.join(__dirname, '..', 'www/config.js'), 'utf8');
    const nothingCollected = /supabaseUrl: "",/.test(cfgSrc) && /askUrl: "",/.test(cfgSrc) && /sentryDsn: "",/.test(cfgSrc) && /posthogKey: "",/.test(cfgSrc) && /revenuecatIosKey: "",/.test(cfgSrc);
    check(!nothingCollected || /<key>NSPrivacyCollectedDataTypes<\/key>\s*<array\/>/.test(priv), 'iOS privacy manifest: no collected data declared while config.js switches on no service that collects any', { nothingCollected });
    check(/<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/.test(plist), 'iOS Info.plist: ITSAppUsesNonExemptEncryption is false (standard HTTPS only)');
    check(!/<key>NSUserTrackingUsageDescription<\/key>/.test(plist), 'iOS Info.plist: no tracking permission text (no tracking)');
    check(!/android:screenOrientation=|android:resizeableActivity="false"|<uses-feature[^>]*android:required="true"|android\.hardware\.telephony"(?![^>]*required="false")/.test(manifest), 'Android manifest: tablets, foldables and Chromebooks are not shut out (no fixed orientation, resizable, no required hardware)');
  }

  /* ---------- 5. Universal links and App Links ---------- */
  {
    const l = await mk({ flags: { appLinks: true, partnerPortal: true }, cap: { platform: 'ios', launch: SITE + '#partner=ABCDEFGHJK' } });
    await l.goto(URL);
    await l.waitForFunction(() => TR.S.view === 'partner', null, { timeout: 5000 }).catch(() => {});
    check(await l.evaluate(() => TR.S.view === 'partner' && TR.S.partner.code === 'ABCDEFGHJK'), 'links: a partner link that starts the app opens the partner invitation', await l.evaluate(() => [TR.S.view, TR.S.partner]));
    await l.evaluate(() => { TR.S.view = 'road'; TR.render(); history.replaceState(null, '', '#road'); });
    await l.evaluate(() => window.__appOpen({ url: 'https://evil.example.com/My-pup/#partner=ZZZZZZZZZZ' }));
    await settle(l);
    check(await l.evaluate(() => TR.S.view === 'road' && TR.S.partner.code === 'ABCDEFGHJK'), 'links: an address on another host is ignored');
    await l.evaluate((u) => window.__appOpen({ url: u }), SITE + '#partner=QRSTUVWXYZ');
    await l.waitForFunction(() => TR.S.view === 'partner' && TR.S.partner.code === 'QRSTUVWXYZ', null, { timeout: 5000 }).catch(() => {});
    check(await l.evaluate(() => TR.S.view === 'partner' && TR.S.partner.code === 'QRSTUVWXYZ'), 'links: a link opened while the app is running goes to the same route');
    const r = await l.evaluate((s) => [TR.routeFor(s + 'verify.html?code=TR-AB12-CD34'), TR.routeFor(s + '#invite=HOUSE123'), TR.routeFor(s + '#take=abc'), TR.routeFor(s + '#me'), TR.routeFor('http://rossfarrow83.github.io/My-pup/#partner=X'), TR.routeFor('javascript:alert(1)')], SITE);
    check(JSON.stringify(r) === JSON.stringify([{ page: 'verify.html?code=TR-AB12-CD34' }, { hash: 'invite=HOUSE123' }, { hash: 'take=abc' }, null, null, null]), 'links: certificate checks, household invitations and hand-overs are routed; nothing else is', r);
    await l.evaluate((u) => window.__appOpen({ url: u }), SITE + 'verify.html?code=TR-AB12-CD34');
    await l.waitForURL(/verify\.html\?code=TR-AB12-CD34$/, { timeout: 5000 }).catch(() => {});
    check(/verify\.html\?code=TR-AB12-CD34$/.test(l.url()), 'links: a certificate link opens the check page in the app', l.url());
    await l.context().close();
    const h = await mk({ flags: { appLinks: true }, config: { appLinkHosts: ['trialrun.example'] }, cap: { platform: 'android' } });
    await h.goto(URL);
    check(await h.evaluate(() => !!TR.routeFor('https://trialrun.example/#invite=ABC') && !TR.routeFor('https://other.example/#invite=ABC')), 'links: config.js appLinkHosts adds a custom domain');
    await h.context().close();
    const aasa = JSON.parse(fs.readFileSync(path.join(ROOT, '.well-known/apple-app-site-association'), 'utf8'));
    const al = JSON.parse(fs.readFileSync(path.join(ROOT, '.well-known/assetlinks.json'), 'utf8'));
    check(aasa.applinks.details[0].appIDs[0] === 'TEAMID.com.pawprentice.app' && al[0].target.package_name === 'com.pawprentice.app' && /^REPLACE_/.test(al[0].target.sha256_cert_fingerprints[0]), '.well-known templates are valid JSON with placeholders, not real IDs');
  }

  /* ---------- 6. App Review demo sign-in ---------- */
  {
    const cfg = { supabaseUrl: SB, supabaseAnonKey: 'anon', reviewUrl: EMAIL + '/review/sign-in' };
    const p = await mk({ flags: { reviewerDemo: true }, config: cfg, cloud: true });
    await p.goto(URL);
    const real = await p.evaluate(() => TRCloud.verifyCode('rosie@example.org', '123456'));
    check(real.ok && !p.W.email.length, 'demo: a real code signs in through Supabase as before, without asking the review Worker');
    const wrong = await p.evaluate(() => TRCloud.verifyCode('rosie@example.org', '654321'));
    check(!wrong.ok && !p.W.email.length, 'demo: a wrong 6-digit code is just wrong (the review Worker only sees 8 to 10 digits)');
    const bad = await p.evaluate(() => TRCloud.verifyCode('someone@example.org', '24681357'));
    check(!bad.ok && bad.error.code === 'invalid_code' && p.W.email.length === 1, 'demo: the Worker refuses anyone but the demo address, and the usual message shows');
    const ok = await p.evaluate(() => TRCloud.verifyCode('review@example.org', '24681357'));
    const log = await p.evaluate(() => window.__cloudLog);
    check(ok.ok && log.some((x) => x[0] === 'signInWithTokenHash' && x[1] === 'demo-token-hash-123' && x[2] === 'magiclink'), 'demo: the demo address with the fixed code signs in with the one-time token from the Worker', ok);
    check(p.W.email[1].path === '/review/sign-in' && p.W.email[1].body.email === 'review@example.org', 'demo: only the address and the code go to the Worker');
    await p.context().close();
    const off = await mk({ flags: { reviewerDemo: true }, config: { supabaseUrl: SB, supabaseAnonKey: 'anon' }, cloud: true });
    await off.goto(URL);
    const r2 = await off.evaluate(() => TRCloud.verifyCode('review@example.org', '24681357'));
    check(!r2.ok && !off.W.email.length, 'demo: without reviewUrl nothing changes');
    await off.context().close();
  }

  /* ---------- 7. Waitlist with Turnstile checked on the server ---------- */
  {
    const fill = async (j) => {
      await j.fill('#email', 'rosie@example.org'); await j.fill('#first_name', 'Rosie'); await j.selectOption('#nation', 'sco');
      await j.check('input[name="plans_when"][value="1_3_months"]'); await j.check('#adult');
      await j.waitForFunction(() => !!window.turnstile);
      await j.waitForTimeout(100);
      await j.click('#submit');
    };
    const base = { supabaseUrl: SB, supabaseAnonKey: 'anon', turnstileSiteKey: '1x00000000000000000000AA' };
    const j = await mk({ save: null, config: Object.assign({ waitlistUrl: EMAIL + '/forms/waitlist' }, base) });
    await j.goto(URL + 'join.html');
    await fill(j);
    await j.waitForSelector('#done:not([hidden])');
    const sent = j.W.email.find((x) => x.path === '/forms/waitlist');
    check(sent && sent.body.turnstile_token === 'ts-token-1' && sent.body.email === 'rosie@example.org' && typeof sent.body.consent_wording === 'string', 'waitlist: with Turnstile and waitlistUrl, the form and the token go to the Worker');
    check(!j.W.sb.some((x) => x.path === '/rest/v1/waitlist'), 'waitlist: and not straight to Supabase');
    await j.context().close();

    const W = { ask: [], sb: [], email: [], waitReply: { status: 403, body: { error: 'turnstile_failed' } } };
    const f = await mk({ save: null, config: Object.assign({ waitlistUrl: EMAIL + '/forms/waitlist' }, base), W });
    await f.goto(URL + 'join.html');
    await fill(f);
    await f.waitForSelector('#fail:not([hidden])');
    check(/spam check did not work/.test(await f.locator('#fail').innerText()) && /not saved/.test(await f.locator('#fail').innerText()), 'waitlist: a failed server check says so, and that nothing was saved');
    await f.context().close();

    const s = await mk({ save: null, config: base });
    await s.goto(URL + 'join.html');
    await fill(s);
    await s.waitForSelector('#done:not([hidden])');
    check(s.W.sb.some((x) => x.path === '/rest/v1/waitlist') && !s.W.email.length, 'waitlist: without waitlistUrl the page posts to Supabase as before');
    await s.context().close();
  }

  /* ---------- 8. Admin console: the AI answers tab ---------- */
  {
    const ADMIN_CLOUD = `window.TRCloud = { enabled: true, init: function () { return Promise.resolve({ ok: true, user: { id: 'm1', email: 'mod@example.org' } }); }, user: function () { return { id: 'm1' }; },
      onChange: function () { return function () {}; }, accessToken: function () { return Promise.resolve({ ok: true, token: 'tok-m1' }); } };`;
    const REPORTS = [{ id: '33333333-3333-4333-8333-333333333333', reference: 'ABCD2345', answer_id: ANSWER_ID, reason: 'harmful', note: 'Says grapes are fine', question: 'Can dogs eat grapes?', answer: 'Yes <b>sometimes</b>', safety: 'ok', nation: 'eng', signed_in: false, status: 'open', created_at: new Date().toISOString() }];
    const admin = async (flags) => {
      const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
      const calls = [];
      await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\nObject.assign(window.TR_CONFIG, { supabaseUrl: '${SB}', supabaseAnonKey: 'anon' }); Object.assign(window.TR_CONFIG.flags, ${JSON.stringify(flags)});` }));
      await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: ADMIN_CLOUD }));
      await ctx.route('**/vendor/supabase.js', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
      await ctx.route(SB + '/rest/v1/rpc/*', (r) => {
        const name = r.request().url().split('/rpc/')[1], body = JSON.parse(r.request().postData() || '{}'); calls.push([name, body]);
        const out = name === 'my_admin_role' ? 'moderator' : name === 'admin_dashboard' ? { moderation: {} } : name === 'admin_ai_reports' ? (body.p_status === 'open' ? REPORTS : []) : null;
        r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
      });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errs.push('PAGEERR admin ' + e.message));
      p.calls = calls;
      await p.goto(URL + 'admin/');
      await p.waitForSelector('.anav');
      return p;
    };
    const off = await admin({});
    check(await off.locator('[data-tab="ai"]').count() === 0, 'admin, flag off: no AI answers tab');
    await off.context().close();
    const p = await admin({ aiConsent: true });
    await p.click('[data-tab="ai"]');
    await p.waitForSelector('[data-ai-report]');
    const txt = await p.locator('[data-ai-report]').innerText();
    check(/Could be harmful/.test(txt) && /Can dogs eat grapes\?/.test(txt) && /Says grapes are fine/.test(txt) && /ABCD2345/.test(txt) && /Yes <b>sometimes<\/b>/.test(txt), 'admin: the report shows the reason, question, answer (as text), note and reference', txt);
    await p.click('[data-act="ai-reviewed"]');
    await p.waitForSelector('#dlg[open]');
    await p.fill('#dlg-reason', 'Checked: the answer was right to say no.');
    await p.click('#dlg-ok');
    await p.waitForFunction(() => !document.querySelector('#dlg') || !document.querySelector('#dlg').open);
    await settle(p);
    const act = p.calls.find((c) => c[0] === 'admin_ai_report_action');
    check(act && act[1].p_report === REPORTS[0].id && act[1].p_status === 'reviewed' && /Checked/.test(act[1].p_reason), 'admin: closing a report sends the reason', act);
    await p.context().close();
  }

  await b.close(); server.close();
  console.log('errors', errs);
  if (errs.length) { console.log('store: FAILED'); process.exit(1); }
  console.log('store: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
