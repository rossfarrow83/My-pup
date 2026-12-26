/* Lifecycle emails and the insurer hand-off (Wave 3), both behind flags that ship OFF.
   Checks: with both flags off nothing changes at all (every main screen identical to the app with the two modules
   taken out, nothing extra loaded, join.html as before); the waitlist double opt-in (join.html?confirm=TOKEN) with
   a stubbed Supabase; the email preferences page (email-preferences.html) with a stubbed email Worker, including
   one-click-style unsubscribe and consent wording; the Emails card in Me; the insurer guide is neutral and comes
   first; with the shipped (empty) insurer list there is no offer at all; with a partner insurer the offer is
   labelled as a paid partnership, comes after the guide, and nothing is sent until the box is ticked; the exact
   consent wording goes with the request; withdrawal from Me.
   Supabase, the email Worker and the insurer Worker are stand-ins: nothing leaves the machine.
   Run with: NODE_PATH=$(npm root -g) node tests/engage.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');
const { until } = require('./lib/until');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const STR = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/strings-insurer.json'), 'utf8'));
const GUIDE = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/en/insurer.json'), 'utf8'));
const SHIPPED_INSURERS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/insurers.json'), 'utf8'));
const SB = 'https://fake-project.supabase.co', EMAIL = 'https://email.test', INS = 'https://insurer.test';
const CONSENT = 'Yes, send me occasional emails with news, tips and offers from Pawprentice. I can unsubscribe at any time.';
const PREF_TOKEN = '22222222-2222-4222-8222-222222222222.abcdefghijklmnopqrstuvwxyz012345';
const SAVE = { v: 1, view: 'road', onboard: { done: true, step: 'done' }, nation: 'eng', breed: 'lab', match: { step: 0, a: {}, done: true }, pup: { name: 'Biscuit', look: 1 }, name: 'Rosie Smith', local: { area: 'EH6 4AB', vetOpened: false, vet: false, circle: false, conduct: '' } };
const PARTNER = { version: 1, insurers: [{ id: 'example-pet', name: 'Example Pet Insurance', fca_frn: '123456', places: ['eng', 'sco', 'wal', 'ni'] }] };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'apikey, authorization, content-type, prefer', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Content-Type': 'application/json' };

/* A signed-in accounts stand-in (like tests/payments.js), with the one new cloud.js function. */
const CLOUD = `(function () {
  var u = { id: '11111111-1111-4111-8111-111111111111', email: 'rosie@example.org' }, log = window.__cloudLog = [];
  var ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.TRCloud = { enabled: true, init: function () { return ok({ user: u }); }, user: function () { return u; }, onChange: function () { return function () {}; },
    pushProgress: function () { return ok(); }, mergeOnFirstSignIn: function () { return ok({ source: 'local' }); }, listHousehold: function () { return ok({ household: null }); },
    getProfile: function () { return ok({ profile: null }); }, accessToken: function () { return ok({ token: 'jwt-test' }); },
    emailHouseholdInvite: function (code, email) { log.push(['emailHouseholdInvite', code, email]); return ok(); } };
})();`;

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${server.address().port}/`;
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };

  /* One page. W records what reached the stand-in Workers and Supabase. */
  const mk = async ({ flags = {}, config = {}, save = SAVE, cloud = false, insurers = null, stub = [], viewport = { width: 390, height: 844 }, locale = 'en-GB', W = { email: [], ins: [], sb: [], prefs: { reminders: true, marketing: false, never: false }, insReply: null, confirm: true } } = {}) => {
    const ctx = await b.newContext({ viewport, locale, timezoneId: 'Europe/London', serviceWorkers: 'block' });
    if (save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(s)); } }, save);
    await ctx.addInitScript(() => { let real; window.__ev = []; Object.defineProperty(window, 'TRTelemetry', { configurable: true, get: () => real, set: (v) => { real = v; v.track = (n, p) => window.__ev.push([n, p || {}]); } }); });
    const extra = `\nObject.assign(window.TR_CONFIG, ${JSON.stringify(config)}); window.TR_CONFIG.flags = Object.assign(window.TR_CONFIG.flags || {}, ${JSON.stringify(flags)});`;
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + extra }));
    if (cloud) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CLOUD }));
    if (insurers) await ctx.route('**/data/insurers.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(insurers) }));
    for (const s of stub) await ctx.route(`**/js/app/features/${s}.js`, (r) => r.fulfill({ contentType: 'text/javascript', body: 'export {};' }));
    const asked = [];
    ctx.on('request', (r) => asked.push(r.url()));
    const reply = (r, status, data) => r.fulfill({ status, headers: CORS, body: JSON.stringify(data) });
    await ctx.route(EMAIL + '/**', (r) => {
      const req = r.request(), u = new globalThis.URL(req.url());
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      const body = req.postData() ? JSON.parse(req.postData()) : null;
      W.email.push({ method: req.method(), path: u.pathname, query: u.search, body, auth: req.headers().authorization || '' });
      const tok = u.pathname === '/me/prefs' ? 'ok' : (u.searchParams.get('t') || (body && body.t));
      if (tok !== 'ok' && tok !== PREF_TOKEN) return reply(r, 400, { error: 'bad_token' });
      if (req.method() === 'POST' && u.pathname === '/unsubscribe') {
        if (body.c === 'marketing' || body.c === 'all' || body.c === 'never') W.prefs.marketing = false;
        if (body.c === 'reminders' || body.c === 'all' || body.c === 'never') W.prefs.reminders = false;
        if (body.c === 'never') W.prefs.never = true;
      } else if (req.method() === 'POST') {
        for (const k of ['reminders', 'marketing', 'never']) if (typeof body[k] === 'boolean') W.prefs[k] = body[k];
      }
      return reply(r, 200, W.prefs);
    });
    await ctx.route(INS + '/**', (r) => {
      const req = r.request(), u = new globalThis.URL(req.url());
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      const body = req.postData() ? JSON.parse(req.postData()) : null;
      W.ins.push({ path: u.pathname, body, auth: req.headers().authorization || '' });
      if (u.pathname === '/lead') return reply(r, 200, W.insReply || { ok: true, lead_id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001', withdraw_token: 'wt-1', forwarded: true });
      if (u.pathname === '/withdraw') return reply(r, 200, { ok: true, insurer_told: true });
      return reply(r, 404, {});
    });
    await ctx.route(SB + '/**', (r) => {
      const req = r.request(), u = new globalThis.URL(req.url());
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      W.sb.push({ path: u.pathname, body: req.postData(), headers: req.headers() });
      if (u.pathname === '/rest/v1/waitlist') return r.fulfill({ status: 201, headers: CORS, body: '' });
      if (u.pathname === '/rest/v1/rpc/confirm_waitlist') return reply(r, 200, W.confirm);
      return reply(r, 404, {});
    });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load resource|Service Worker registration blocked/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.W = W; p.asked = asked;
    return p;
  };
  const text = (p) => p.locator('#view').innerText();
  const settle = (p, ms = 200) => p.waitForTimeout(ms);
  const show = (p, view, stop) => p.evaluate(([v, s]) => { TR.S.view = v; if (s) TR.S.stop = s; TR.render(); }, [view, stop || null]);
  const overflow = (p) => p.evaluate(() => { const w = document.documentElement.clientWidth; return document.documentElement.scrollWidth > w + 1 || [...document.querySelectorAll('body *')].some((e) => { if (e.classList.contains('skip')) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.right > w + 1; }); });

  /* ---------- 1. Both flags off (the shipped config): no change at all ---------- */
  {
    const snap = async (p) => {
      const out = {};
      for (const v of ['road', 'learn', 'me', 'trial', 'test', 'pass', 'match', 'local']) { await show(p, v); out[v] = await p.evaluate(() => document.getElementById('view').innerHTML); }
      await show(p, 'stop', 10); out.stop10 = await p.evaluate(() => document.getElementById('view').innerHTML);
      return out;
    };
    const p = await mk({ cloud: true, config: { emailUrl: EMAIL, insurerUrl: INS }, insurers: PARTNER });
    await p.goto(URL);
    const a = await snap(p);
    check(await p.evaluate(() => !TR.VIEWS.insurer), 'flags off: no insurer view is registered');
    check(!p.asked.some((u) => /strings-(emails|insurer)\.json|content\/en\/insurer\.json|data\/insurers\.json/.test(u)), 'flags off: no email or insurer wording, guide or insurer list is loaded', p.asked.filter((u) => /insurer|emails/.test(u)));
    check(await p.locator('#ins-stop, #ins-me, #ins-cert, #em-me, #em-invite').count() === 0, 'flags off: no insurer or email cards anywhere');
    const q = await mk({ cloud: true, config: { emailUrl: EMAIL, insurerUrl: INS }, insurers: PARTNER, stub: ['insurer', 'emails'] });
    await q.goto(URL);
    const c = await snap(q);
    const diff = Object.keys(a).filter((k) => a[k] !== c[k]);
    check(diff.length === 0, 'flags off: every main screen (and stop 10) is identical to the app with the email and insurer code taken out', diff);
    check(!p.W.email.length && !p.W.ins.length, 'flags off: neither Worker is ever called');
    check(await p.evaluate(() => localStorage.getItem('trialrun.insurer.v1') === null), 'flags off: nothing is stored for the insurer hand-off');
    await p.context().close(); await q.context().close();

    const j = await mk({ save: null, config: { supabaseUrl: SB, supabaseAnonKey: 'anon' } });
    await j.goto(URL + 'join.html?confirm=sometoken');
    check(await j.isVisible('#join') && !(await j.isVisible('#confirm')), 'flags off: join.html ignores ?confirm= and shows the form as before');
    await j.fill('#email', 'rosie@example.org'); await j.fill('#first_name', 'Rosie'); await j.selectOption('#nation', 'sco');
    await j.check('input[name="plans_when"][value="1_3_months"]'); await j.check('#adult'); await j.click('#submit');
    await j.waitForSelector('#done:not([hidden])');
    check(/We will email rosie@example\.org when Pawprentice opens\./.test(await j.textContent('#done-msg')), 'flags off: the thank-you message is unchanged');
    check(!j.W.sb.some((c) => /confirm_waitlist/.test(c.path)), 'flags off: nothing is confirmed');
    await j.context().close();
  }

  /* ---------- 2. Waitlist double opt-in (emails flag on, Supabase stand-in) ---------- */
  {
    const cfg = { supabaseUrl: SB, supabaseAnonKey: 'anon' };
    const p = await mk({ save: null, flags: { emails: true }, config: cfg });
    await p.goto(URL + 'join.html');
    await p.fill('#email', 'Rosie@Example.org'); await p.fill('#first_name', 'Rosie'); await p.selectOption('#nation', 'eng');
    await p.check('input[name="plans_when"][value="next_month"]'); await p.check('#adult'); await p.check('#marketing'); await p.click('#submit');
    await p.waitForSelector('#done:not([hidden])');
    const msg = await p.textContent('#done-msg');
    check(/We have sent an email to rosie@example\.org/.test(msg) && /confirm your place/.test(msg) && /will not email you again until you do/.test(msg), 'join: after joining, people are asked to confirm by email', msg);
    const ins = p.W.sb.find((c) => c.path === '/rest/v1/waitlist');
    check(ins && JSON.parse(ins.body).consent_wording === CONSENT && JSON.parse(ins.body).marketing_consent === true, 'join: the marketing wording still goes with the sign-up (it counts only once confirmed)');
    await p.context().close();

    const c = await mk({ save: null, flags: { emails: true }, config: cfg });
    await c.goto(URL + 'join.html?confirm=tok_ABC-123');
    check(await c.isVisible('#confirm') && !(await c.isVisible('#join')), 'confirm link: shows a confirm button, not the form');
    check(!/confirm=/.test(c.url()), 'confirm link: the token is taken out of the address bar', c.url());
    check(!c.W.sb.some((x) => /confirm_waitlist/.test(x.path)), 'confirm link: opening the link alone confirms nothing (mail scanners open links)');
    await c.click('#confirm-btn');
    await c.waitForFunction(() => /confirmed/.test(document.getElementById('confirm-h').textContent));
    const call = c.W.sb.find((x) => x.path === '/rest/v1/rpc/confirm_waitlist');
    check(call && JSON.parse(call.body).p_token === 'tok_ABC-123' && call.headers.apikey === 'anon', 'confirm: the token goes to confirm_waitlist with the public key only');
    check(/Your place on the waitlist is confirmed/.test(await c.textContent('#confirm-msg')) && !(await c.isVisible('#confirm-btn')), 'confirm: says it is confirmed');
    await c.context().close();

    const W = { email: [], ins: [], sb: [], prefs: {}, confirm: false };
    const e = await mk({ save: null, flags: { emails: true }, config: cfg, W });
    await e.goto(URL + 'join.html?confirm=old');
    await e.click('#confirm-btn');
    await e.waitForFunction(() => /run out/.test(document.getElementById('confirm-h').textContent));
    check(await e.isVisible('#join'), 'expired link: says so and shows the form to join again');
    await e.fill('#email', 'rosie@example.org'); await e.fill('#first_name', 'Rosie'); await e.selectOption('#nation', 'eng');
    await e.check('input[name="plans_when"][value="exploring"]'); await e.check('#adult'); await e.click('#submit');
    await e.waitForSelector('#done:not([hidden])');
    check(e.W.sb.some((x) => x.path === '/rest/v1/waitlist'), 'expired link: joining again works from the same page');
    await e.context().close();
  }

  /* ---------- 3. The email preferences page (email Worker stand-in) ---------- */
  {
    const n = await mk({ save: null, flags: { emails: true } });
    await n.goto(URL + 'email-preferences.html?t=' + encodeURIComponent(PREF_TOKEN));
    check(await n.isVisible('#closed') && !(await n.isVisible('#prefs')), 'preferences: says it is not available while the email Worker is not set up');
    await n.context().close();

    const bad = await mk({ save: null, config: { emailUrl: EMAIL } });
    await bad.goto(URL + 'email-preferences.html?t=nonsense');
    check(await bad.isVisible('#bad') && !bad.W.email.length, 'preferences: a malformed link is refused without asking the Worker');
    await bad.context().close();

    const W = { email: [], ins: [], sb: [], prefs: { reminders: true, marketing: true, never: false } };
    const p = await mk({ save: null, config: { emailUrl: EMAIL }, W, viewport: { width: 320, height: 640 } });
    await p.goto(URL + 'email-preferences.html?c=marketing&t=' + encodeURIComponent(PREF_TOKEN));
    await p.waitForSelector('#prefs:not([hidden])');
    check(!/t=/.test(p.url()), 'preferences: the token is taken out of the address bar', p.url());
    check(await p.isChecked('#reminders') && await p.isChecked('#marketing') && !(await p.isChecked('#never')), 'preferences: shows the current choices');
    check((await p.textContent('#marketing-text')) === CONSENT, 'preferences: the marketing box shows the same consent sentence as join.html');
    check(await p.isVisible('#quick') && /Stop news and offers/.test(await p.textContent('#quick-h')), 'from an unsubscribe link: one clear button first');
    await p.click('#quick-btn');
    await p.waitForSelector('#status:not([hidden])');
    const un = p.W.email.find((x) => x.path === '/unsubscribe');
    check(un && un.body.t === PREF_TOKEN && un.body.c === 'marketing', 'unsubscribe: one press sends the choice with the token');
    check(!(await p.isChecked('#marketing')) && await p.isChecked('#reminders') && /unsubscribed from news and offers/.test(await p.textContent('#status')), 'unsubscribe: confirmed on screen, other choices untouched');
    await p.check('#marketing'); await p.click('#save');
    await p.waitForFunction(() => /Saved/.test(document.getElementById('status').textContent));
    let save = p.W.email.filter((x) => x.path === '/prefs' && x.method === 'POST').pop();
    check(save.body.marketing === true && save.body.wording === CONSENT, 'turning news back on sends the exact consent sentence', save.body);
    await p.click('#save');
    await p.waitForTimeout(200);
    save = p.W.email.filter((x) => x.path === '/prefs' && x.method === 'POST').pop();
    check(!('marketing' in save.body) && !('wording' in save.body), 'saving again with news still on does not record consent a second time', save.body);
    await p.check('#never'); await p.click('#save');
    await p.waitForFunction(() => /not email this address again/.test(document.getElementById('status').textContent));
    save = p.W.email.filter((x) => x.path === '/prefs' && x.method === 'POST').pop();
    check(save.body.never === true && save.body.reminders === false && save.body.marketing === false, '"Do not email me at all" turns everything off', save.body);
    check(!(await overflow(p)), 'preferences: no sideways scrolling at 320px');
    check(await p.evaluate(() => [...document.querySelectorAll('#prefs input')].every((i) => i.closest('label') || document.querySelector(`label[for="${i.id}"]`))), 'preferences: every box has a label');
    check(!p.asked.some((u) => !u.startsWith(URL) && !u.startsWith(EMAIL)), 'preferences: nothing else is contacted', p.asked.filter((u) => !u.startsWith(URL) && !u.startsWith(EMAIL)));
    await p.context().close();
  }

  /* ---------- 4. Emails in Me (signed in) ---------- */
  {
    const W = { email: [], ins: [], sb: [], prefs: { reminders: true, marketing: false, never: false } };
    const p = await mk({ cloud: true, flags: { emails: true }, config: { emailUrl: EMAIL }, W });
    await p.goto(URL + '#me');
    await ME.openMeFor(p, '#em-reminders'); await p.waitForSelector('#em-reminders');
    check(p.W.email[0].path === '/me/prefs' && p.W.email[0].auth === 'Bearer jwt-test', 'Me: choices load from the Worker with the session token');
    check(await p.isChecked('#em-reminders') && !(await p.isChecked('#em-marketing')), 'Me: reminders on, marketing off (the defaults)');
    await p.check('#em-marketing');
    await p.waitForFunction(() => /Saved/.test((document.getElementById('em-msg') || {}).textContent || ''));
    const s = p.W.email.filter((x) => x.method === 'POST').pop();
    check(s.body.marketing === true && s.body.wording === CONSENT, 'Me: turning marketing on sends the exact consent sentence', s.body);
    await p.evaluate(() => { TR.acct.invite = 'https://example.org/#invite=ABCD2345'; TR.render(); });
    await ME.openMeFor(p, '#em-invite'); await p.waitForSelector('#em-invite');
    await p.fill('#em-invite-to', 'sam@example.org'); await p.click('button[data-act="eminvite"]');
    await p.waitForFunction(() => /on its way/.test(document.getElementById('em-invite-msg').textContent));
    check(JSON.stringify(await p.evaluate(() => window.__cloudLog)) === JSON.stringify([['emailHouseholdInvite', 'ABCD2345', 'sam@example.org']]), 'household invite: emailed through cloud.js with the code and the typed address');
    await p.context().close();
  }

  /* ---------- 4b. The consent sentence leaves as written, without the screen's word joiner ----------
     German "E-Mails" gets an invisible word joiner after its hyphen on screen (core/content.js tie); the sentence
     recorded with the consent must be the wording itself (core/i18n.js plainText), so it matches what was agreed. */
  {
    const DE = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/de/strings-emails.json'), 'utf8'))['emails.marketing_wording'];
    const W = { email: [], ins: [], sb: [], prefs: { reminders: true, marketing: false, never: false } };
    const p = await mk({ cloud: true, flags: { emails: true, locales: ['en', 'de'] }, config: { emailUrl: EMAIL }, locale: 'de-DE', W });
    await p.goto(URL + '#me');
    await ME.openMeFor(p, '#em-marketing'); await p.waitForSelector('#em-marketing');
    check(await p.evaluate(() => /E-\u2060Mails/.test(document.querySelector('label:has(#em-marketing)')?.textContent || '')), 'German: on screen, "E-Mails" keeps its word joiner (the line never ends in "E-")');
    await p.check('#em-marketing');
    await until.node(() => p.W.email.some((x) => x.method === 'POST'));
    const s = p.W.email.filter((x) => x.method === 'POST').pop() || { body: {} };
    check(s.body.wording === DE && !/[\u2060]/.test(JSON.stringify(s.body)), 'German: the consent sentence sent to the email Worker is the wording as written, with no word joiner', s.body.wording);
    await p.context().close();
  }

  /* ---------- 5. Insurer: the shipped (empty) list: neutral guide only ---------- */
  {
    const p = await mk({ flags: { insurer: true }, config: { insurerUrl: INS } });
    await p.goto(URL);
    await show(p, 'stop', 10); await settle(p);
    check(await p.isVisible('#ins-stop') && (await p.textContent('#ins-stop h3')) === 'Thinking about pet insurance?', 'stop 10: an optional "Thinking about pet insurance?" card');
    await p.click('#ins-stop button[data-act="insopen"]'); await settle(p, 400);
    const t = await text(p);
    check(await p.evaluate(() => TR.S.view === 'insurer'), 'the card opens the guide');
    check(/not a legal requirement in the UK/.test(t), 'guide (England): says insurance is not a legal requirement');
    check(GUIDE.items.filter((i) => i.kind === 'cover').every((i) => t.includes(i.title)) && /Accident-only/.test(t) && /Time-limited/.test(t) && /Maximum benefit/.test(t) && /Lifetime/.test(t), 'guide: the four types of cover');
    check(GUIDE.items.filter((i) => i.kind === 'check').every((i) => t.includes(i.title)), 'guide: the things to check');
    check(await p.locator('#ins-independent a[href^="https://www.moneyhelper.org.uk/"]').count() === 1, 'guide: the MoneyHelper link from local-links.json');
    check(/not an insurance document/.test(t) && !/(you (must|need to) (have|buy|get) (pet )?insurance)|(certificate (will |can |may )?(lower|reduce|cut|change|affect)s? (your )?(premium|price))/i.test(t), 'guide: never says insurance is required or that the certificate changes the price');
    check(SHIPPED_INSURERS.insurers.length === 0, 'data/insurers.json ships empty');
    check(await p.locator('.ins-offer').count() === 0 && !/Paid partnership/.test(t), 'empty insurer list: no offer, no partnership label');
    check(!p.W.ins.length, 'empty insurer list: the insurer Worker is never called');
    check(!(await overflow(p)), 'guide: no sideways scrolling');
    await p.click('#view button[data-go="stop"]'); await settle(p);
    await p.click('#ins-stop button[data-act="insdismiss"]'); await settle(p);
    await show(p, 'stop', 10);
    check(await p.locator('#ins-stop').count() === 0, '"Not now" hides the card for good on this device');
    await p.evaluate(() => { TR.S.nation = 'de-ni'; TR.S.view = 'insurer'; TR.render(); });
    check(/Lower Saxony/.test(await text(p)) && !/not a legal requirement in the UK/.test(await text(p)), 'guide (Lower Saxony): says to check local rules instead of the UK line');
    await p.context().close();
  }

  /* ---------- 6. Insurer: a partner insurer (a test fixture), consent and withdrawal ---------- */
  {
    const p = await mk({ flags: { insurer: true }, config: { insurerUrl: INS }, insurers: PARTNER });
    await p.goto(URL + '#insurer'); await settle(p, 400);
    const order = await p.evaluate(() => [...document.querySelectorAll('#view .card')].map((c) => c.id));
    check(order.indexOf('ins-offer-example-pet') > order.indexOf('ins-independent') && order.indexOf('ins-neutral') === 0, 'offer: comes after all of the neutral guide', order);
    const first = await p.evaluate(() => document.querySelector('.ins-offer').firstElementChild.textContent);
    check(first === 'Paid partnership — we may earn a fee', 'offer: the first thing in the card is "Paid partnership — we may earn a fee"', first);
    check(/123456/.test(await p.textContent('.ins-offer')), 'offer: shows the insurer\'s FCA number');
    check(!(await p.isChecked('#ins-consent')) && await p.isDisabled('#ins-share'), 'consent: the box starts unticked and the button is disabled');
    const wording = STR['insurer.consent_wording'].replace(/\{insurer\}/g, 'Example Pet Insurance');
    check((await p.textContent('#ins-consent-text')) === wording, 'consent: the sentence names the insurer, the fields and the fee');
    check(await p.inputValue('#ins-first') === 'Rosie' && await p.inputValue('#ins-district') === 'EH6', 'fields: first name and postcode district (never the full postcode) are filled in to check');
    await p.evaluate(() => { const b = document.getElementById('ins-share'); b.disabled = false; b.click(); });
    await settle(p);
    check(!p.W.ins.length && /Tick the box/.test(await p.textContent('#ins-msg')), 'without the tick nothing is sent, even if the button is forced');
    await p.fill('#ins-email', 'rosie@example.org'); await p.fill('#ins-age', '9');
    await p.check('#ins-consent');
    check(!(await p.isDisabled('#ins-share')), 'ticking the box enables the button');
    await p.click('#ins-share');
    await p.waitForSelector('.ins-offer .ok');
    const lead = p.W.ins.find((x) => x.path === '/lead');
    check(lead && lead.body.consent.granted === true && lead.body.consent.wording === wording && lead.body.consent.version === '1' && lead.body.consent.fields.join() === 'first_name,email,puppy_age,breed,postcode_district', 'the exact wording, version and fields go with the request', lead && lead.body.consent);
    check(lead.body.insurer === 'example-pet' && lead.body.first_name === 'Rosie' && lead.body.email === 'rosie@example.org' && lead.body.puppy_age_weeks === 9 && lead.body.postcode_district === 'EH6' && /^[A-Za-z0-9-]{8,64}$/.test(lead.body.requestId), 'the five named fields, the district only', lead.body);
    check(Object.keys(lead.body).sort().join() === 'breed,consent,email,first_name,insurer,locale,postcode_district,puppy_age_weeks,requestId', 'nothing else is sent');
    const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.insurer.v1')));
    check(stored.leads.length === 1 && stored.leads[0].token === 'wt-1' && stored.leads[0].insurer === 'example-pet', 'the withdraw token stays on this device');
    check((await p.evaluate(() => window.__ev)).some(([n, pr]) => n === 'insurer_shared' && JSON.stringify(pr) === '{"insurer":"example-pet"}'), 'analytics: one event, no personal data');
    await show(p, 'me'); await settle(p); await ME.openMeFor(p, '#ins-me');
    check(await p.isVisible('#ins-me') && /Shared with Example Pet Insurance/.test(await p.textContent('#ins-me')), 'Me: lists what was shared, with whom');
    await p.click('#ins-me button[data-act="inswithdraw"]');
    await p.waitForFunction(() => /Withdrawn/.test(document.getElementById('ins-me').textContent));
    const w = p.W.ins.find((x) => x.path === '/withdraw');
    check(w && w.body.lead_id === 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001' && w.body.token === 'wt-1', 'Me: withdrawing sends the lead id and the device\'s token');
    check(await p.evaluate(() => JSON.parse(localStorage.getItem('trialrun.insurer.v1')).leads[0].token === ''), 'after withdrawing, the token is forgotten');
    await p.evaluate(() => { Object.assign(TR.S.test.mc, { passed: true, status: 'done' }); Object.assign(TR.S.test.hz, { passed: true, status: 'done' }); Object.assign(TR.S.test.rd, { passed: true, status: 'done' }); TR.S.trial.status = 'done'; TR.S.view = 'pass'; TR.render(); });
    check(await p.locator('#ins-cert').count() === 1, 'Pass screen: one "Thinking about pet insurance?" button once passed');
    await p.context().close();

    const none = await mk({ flags: { insurer: true }, config: { insurerUrl: '' }, insurers: PARTNER });
    await none.goto(URL + '#insurer'); await settle(none, 400);
    check(await none.locator('.ins-offer').count() === 0, 'no insurer Worker set up: no offer');
    await none.context().close();
    const elsewhere = await mk({ flags: { insurer: true }, config: { insurerUrl: INS }, insurers: { version: 1, insurers: [{ id: 'other', name: 'Other Cover', places: ['us'] }] } });
    await elsewhere.goto(URL + '#insurer'); await settle(elsewhere, 400);
    check(await elsewhere.locator('.ins-offer').count() === 0, 'an insurer for another place: no offer here');
    await elsewhere.context().close();
  }

  await b.close(); server.close();
  console.log('errors', errs);
  process.exit(errs.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
