/* Invite-only sign-up (www/config.js signupMode; features/signup; docs/invite-signup.md), with the accounts service
   replaced by a stand-in (no network, no real Supabase; tests/cloud.test.js checks js/cloud.js's side, and
   supabase/tests/signup_invite_check.sql the database's).
   1. "open", as shipped: the module and its wording are never fetched; sign-in is exactly as before (one argument,
      no code field). "invite" with accounts off: nothing fetched either.
   2. "invite", English: a note on the card; an existing account gets its link with no code; a new address gets a
      plain message and the invite code field (focused, labelled, with a hint); no code, a wrong code, then a good one;
      "Use a different email" starts again; the waitlist link; everything else (the Road, a lesson, the game) works
      without an account or a code.
   3. Keyboard only; 320 px with no sideways scroll; light and dark with axe (WCAG 2.2 AA); reduced motion.
   4. German and Welsh: the wording from strings-signup.json, nothing in English.
   Run with: NODE_PATH=$(npm root -g) node tests/signup.js */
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
  JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings.json'), 'utf8')),
  JSON.parse(fs.readFileSync(path.join(ROOT, 'content', l, 'strings-signup.json'), 'utf8')))]));
const plain = (s) => String(s).replace(/[\u2060\u00a0]/g, (c) => (c === '\u00a0' ? ' ' : '')).replace(/\s+/g, ' ').trim();
const deTag = (s) => plain(String(s).replace(/<[^>]+>/g, ''));

/* The stand-in accounts service: old@example.test has an account; GOODCODE01 is the one valid invite code. It answers
   as js/cloud.js does (signup_invite_required / pilot_code_invalid in invite mode; tests/cloud.test.js). */
const STUB = `(function () {
  var log = window.__cloudLog = [], u = null;
  var ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  var no = function (code, message) { return Promise.resolve({ ok: false, error: { code: code, message: message } }); };
  window.TRCloud = {
    enabled: true,
    init: function () { return ok({ user: u }); },
    user: function () { return u; },
    onChange: function () { return function () {}; },
    signIn: function (e, code) {
      log.push(arguments.length > 1 ? ["signIn", e, code] : ["signIn", e]);
      if (!/@/.test(e)) return no("invalid_email", "That email address does not look right.");
      if ((window.TR_CONFIG || {}).signupMode !== "invite" || e === "old@example.test") return ok();
      var c = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!c) return no("signup_invite_required", "There is no account for that email address yet. New accounts need an invite code at the moment.");
      return c === "GOODCODE01" ? ok() : no("pilot_code_invalid", "That pilot code did not work.");
    },
    verifyCode: function () { return no("invalid_code", "That code is not right."); },
    signOut: function () { return ok(); },
    pushProgress: function () { return ok(); },
    listHousehold: function () { return ok({ household: null }); }
  };
})();`;

(async () => {
  await new Promise((r) => web.listen(0, r));
  const URL = 'http://localhost:' + web.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };
  const mk = async ({ mode = 'open', accounts = true, lang = 'en', width = 390, scheme = 'light', reducedMotion = 'no-preference' } = {}) => {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, timezoneId: 'Europe/London', locale: LOCALE[lang], colorScheme: scheme, reducedMotion, serviceWorkers: 'block' });
    await ctx.addInitScript(({ s, lang }) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify(Object.assign({}, s, { locale: lang }))); } }, { s: SAVE, lang });
    const body = CONFIG + `\nObject.assign(window.TR_CONFIG.flags, { locales: ['en', 'de', 'cy'] });` + (mode === null ? '\ndelete window.TR_CONFIG.signupMode;' : `\nwindow.TR_CONFIG.signupMode = ${JSON.stringify(mode)};`);
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body }));
    if (accounts) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ status: 204, body: '' }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.fetched = [];
    p.on('request', (r) => p.fetched.push(r.url()));
    p.on('pageerror', (e) => errs.push(`FAIL uncaught (${mode} ${lang} ${width}px ${scheme}): ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(`FAIL console error (${mode} ${lang}): ${m.text().slice(0, 300)}`); });
    await p.goto(URL);
    await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 30000 });
    return { ctx, p };
  };
  const toMe = async (p) => {
    await p.evaluate(() => { TR.S.view = 'me'; TR.render(); });
    await ME.openMeFor(p, '#acct');
  };
  /* the module loads after the first screen: wait for its wording to be there */
  const loaded = (p) => p.waitForFunction(() => performance.getEntriesByType('resource').some((e) => /features\/signup\/index\.js/.test(e.name)), null, { timeout: 15000 }).then(() => p.waitForTimeout(300));
  const fetchedSignup = (p) => p.fetched.some((u) => /features\/signup\/|strings-signup/.test(u));
  const card = (p) => p.evaluate(() => {
    const c = document.getElementById('acct'); if (!c) return null;
    const f = c.querySelector('#acct-invite-code'), lab = f && c.querySelector('label[for="acct-invite-code"]');
    const hint = f && document.getElementById(f.getAttribute('aria-describedby') || '');
    return { text: c.textContent.replace(/\s+/g, ' '), note: (c.querySelector('.signup-invite > p.small') || {}).textContent || '', field: !!f, label: lab ? lab.textContent : '',
      hint: hint ? hint.textContent : '', focused: document.activeElement === f, msg: (c.querySelector('#acct-msg') || {}).textContent || '',
      create: (c.querySelector('[data-act="asignup"]') || {}).textContent || '', sent: !!c.querySelector('#acct-code'),
      waitlist: (c.querySelector('.signup-invite a') || {}).getAttribute ? c.querySelector('.signup-invite a').getAttribute('href') : null,
      boxes: c.querySelectorAll('.signup-invite').length, beforeMsg: !!(c.querySelector('.signup-invite') && c.querySelector('.signup-invite').nextElementSibling === c.querySelector('#acct-msg')) };
  });
  const axe = async (p, label) => {
    const r = await new AxeBuilder({ page: p }).include('#acct').withTags(TAGS).setLegacyMode(true).analyze();
    const bad = [];
    for (const v of r.violations) for (const n of v.nodes) if (!(await falsePositive(p, v.id, n))) bad.push(`${v.id} ${n.target.join(' ')} ${n.html.slice(0, 120)}`);
    check(!bad.length, `axe (WCAG 2.2 AA) finds nothing on the account card: ${label}`, bad);
  };
  const wide = (p) => p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > document.documentElement.clientWidth + 1; }).map((e) => e.tagName + '.' + e.className).slice(0, 5));
  const log = (p) => p.evaluate(() => window.__cloudLog.slice());

  /* ---------- 1. Open, as shipped; invite without accounts ---------- */
  check(/^\s*signupMode: "open",/m.test(CONFIG), 'shipped open: config.js has signupMode: "open"');
  for (const mode of ['open', null]) {
    const { ctx, p } = await mk({ mode });
    await toMe(p);
    await p.waitForTimeout(800);
    check(!fetchedSignup(p), `${mode === null ? 'no signupMode at all' : 'open'}: the sign-up module and its wording are never fetched`);
    const c = await card(p);
    check(c && !c.field && c.boxes === 0, `${mode || 'unset'}: no invite note and no code field on the card`, c);
    await p.fill('#acct-email', 'new@example.test');
    await p.click('button[data-act="asend"]');
    await p.waitForSelector('#acct-code');
    check(JSON.stringify(await log(p)) === JSON.stringify([['signIn', 'new@example.test']]), `${mode || 'unset'}: a new address gets its link as before (signIn with the email only)`, await log(p));
    await ctx.close();
  }
  {
    const { ctx, p } = await mk({ mode: 'invite', accounts: false });
    await p.waitForTimeout(1500);
    check(!fetchedSignup(p) && await p.locator('#acct').count() === 0, 'invite with accounts off: nothing fetched, no account card');
    await ctx.close();
  }

  /* ---------- 2. Invite, English ---------- */
  {
    const { ctx, p } = await mk({ mode: 'invite' });
    await loaded(p);
    check(fetchedSignup(p), 'invite: the module and its wording load (after the first screen)');
    await toMe(p);
    let c = await card(p);
    check(c.note === W.en['signup.note'] && !c.field && c.beforeMsg, 'the card says new accounts need an invite code, and that everything on this phone works without one', c);
    /* an existing account: no code asked for */
    await p.fill('#acct-email', 'old@example.test');
    await p.click('button[data-act="asend"]');
    await p.waitForSelector('#acct-code');
    check(JSON.stringify(await log(p)) === JSON.stringify([['signIn', 'old@example.test', '']]), 'an existing account gets its sign-in link with no code', await log(p));
    await p.click('button[data-act="aagain"]');
    c = await card(p);
    check(!c.sent && !c.field && c.boxes === 1, '"Use a different email" starts again, without the code field', c);
    /* a new address: the code field */
    await p.fill('#acct-email', 'new@example.test');
    await p.click('button[data-act="asend"]');
    await p.waitForSelector('#acct-invite-code');
    c = await card(p);
    check(plain(c.msg) === plain(W.en['cloud.error.signup_invite_required']), 'a new address: told plainly that new accounts need an invite code', c.msg);
    check(c.field && c.label === W.en['signup.code_label'] && c.hint === W.en['signup.code_hint'] && c.focused, 'the invite code field appears, labelled, with its hint, and has the focus', c);
    check(c.create === W.en['signup.create'] && deTag(c.text).includes(deTag(W.en['signup.no_code'].replace('{waitlist}', W.en['signup.waitlist']))) && c.waitlist === 'join.html',
      '"Create my account", and no code: carry on without an account or join the waitlist (join.html)', c);
    check(await p.$eval('#acct-email', (e) => e.value) === 'new@example.test', 'the email stays filled in');
    await p.click('button[data-act="asignup"]');
    c = await card(p);
    check(c.msg === W.en['signup.code_needed'] && c.focused && (await log(p)).length === 2, 'no code typed: asked for it, nothing sent', c);
    await p.fill('#acct-invite-code', 'wrong-code-1');
    await p.click('button[data-act="asignup"]');
    await p.waitForFunction((m) => (document.getElementById('acct-msg') || {}).textContent === m, W.en['signup.code_invalid']);
    c = await card(p);
    check(c.field && c.focused && await p.$eval('#acct-invite-code', (e) => e.value) === 'wrong-code-1', 'a wrong code: a plain message, the code kept to correct, focus back on it', c);
    await p.fill('#acct-invite-code', 'goodcode-01');
    await p.click('button[data-act="asignup"]');
    await p.waitForSelector('#acct-code');
    const l = await log(p);
    check(JSON.stringify(l[l.length - 1]) === JSON.stringify(['signIn', 'new@example.test', 'goodcode-01']), 'a good code: sent with the email, and the link is on its way', l);
    c = await card(p);
    check(c.sent && !c.field && c.boxes === 0, 'then the usual "code from the email" step, with no invite box', c);
    /* everything else needs no account and no code */
    await p.evaluate(() => { TR.S.view = 'road'; TR.render(); });
    check(await p.locator('#view h1').count() === 1 && !(await p.locator('#acct-invite-code').count()), 'the Road works without an account or code');
    await p.evaluate(() => { TR.S.view = 'learn'; TR.render(); });
    check(await p.locator('#view h1').count() === 1 && await p.locator('#view [data-act], #view button').count() > 0, 'the Learn tab (lessons and the game) works without an account or code');
    await ctx.close();
  }

  /* ---------- 2b. Arrived from a pilot link: the code field starts with its code ---------- */
  {
    const { ctx, p } = await mk({ mode: 'invite' });
    await p.evaluate(() => localStorage.setItem('trialrun.pilot.v1', JSON.stringify({ outbox: [], code: 'ABCDE12345', want: false, joined: null, gone: [] })));
    await p.reload(); await p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 30000 });
    await loaded(p);
    await toMe(p);
    await p.fill('#acct-email', 'linked@example.test');
    await p.click('button[data-act="asend"]');
    await p.waitForSelector('#acct-invite-code');
    check(await p.$eval('#acct-invite-code', (e) => e.value) === 'ABCDE-12345', 'from a pilot link (#pilot=CODE): the invite code field is already filled in with that code');
    await p.click('button[data-act="asignup"]');
    await p.waitForFunction(() => (document.getElementById('acct-msg') || {}).textContent !== '');
    const sent = (await log(p)).slice(-1)[0] || [];
    check(sent[0] === 'signIn' && sent[1] === 'linked@example.test' && /ABCDE-?12345/.test(sent[2] || ''), 'and "Create my account" sends that code', sent);
    await ctx.close();
  }

  /* ---------- 3. Keyboard, 320 px, light and dark, axe, reduced motion ---------- */
  for (const [width, scheme] of [[320, 'light'], [320, 'dark'], [390, 'dark'], [1280, 'light']]) {
    const { ctx, p } = await mk({ mode: 'invite', width, scheme, reducedMotion: 'reduce' });
    await loaded(p);
    await toMe(p);
    await axe(p, `invite note, ${width}px ${scheme}`);
    await p.focus('#acct-email');
    await p.keyboard.type('new@example.test');
    await p.keyboard.press('Tab');
    await p.keyboard.press('Enter');
    await p.waitForSelector('#acct-invite-code');
    check(await p.evaluate(() => document.activeElement && document.activeElement.id) === 'acct-invite-code', `keyboard (${width}px ${scheme}): Enter on "Email me" brings the code field, focused`);
    await axe(p, `code field, ${width}px ${scheme}`);
    check(!(await wide(p)).length, `${width}px ${scheme}: nothing wider than the screen`, await wide(p));
    const t = await p.$eval('[data-act="asignup"]', (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
    check(t[0] >= 24 && t[1] >= 24, `${width}px: "Create my account" is at least 24 px`, t);
    await p.keyboard.type('GOODCODE01');
    await p.keyboard.press('Tab');
    check(await p.evaluate(() => document.activeElement && document.activeElement.dataset.act) === 'asignup', `keyboard (${width}px): Tab from the field reaches "Create my account"`);
    await p.keyboard.press('Enter');
    await p.waitForSelector('#acct-code');
    check(true, `keyboard (${width}px ${scheme}): the account is asked for with the code`);
    await ctx.close();
  }

  /* ---------- 4. German and Welsh (drafts) ---------- */
  for (const lang of ['de', 'cy']) {
    const { ctx, p } = await mk({ mode: 'invite', lang });
    await loaded(p);
    await toMe(p);
    let c = await card(p);
    check(c.note === W[lang]['signup.note'] && c.note !== W.en['signup.note'], `${lang}: the note in ${lang}`, c.note);
    await p.fill('#acct-email', 'new@example.test');
    await p.click('button[data-act="asend"]');
    await p.waitForSelector('#acct-invite-code');
    c = await card(p);
    check(plain(c.msg) === plain(W[lang]['cloud.error.signup_invite_required']) && c.label === W[lang]['signup.code_label'] && c.hint === W[lang]['signup.code_hint'] && c.create === W[lang]['signup.create'],
      `${lang}: the message, label, hint and button in ${lang}`, c);
    const english = ['signup.note', 'signup.code_label', 'signup.code_hint', 'signup.create', 'signup.no_code'].filter((k) => deTag(c.text).includes(deTag(W.en[k]).slice(0, 30)));
    check(!english.length, `${lang}: no English sign-up wording on the card`, english);
    await p.fill('#acct-invite-code', 'nope');
    await p.click('button[data-act="asignup"]');
    await p.waitForFunction((m) => (document.getElementById('acct-msg') || {}).textContent === m, W[lang]['signup.code_invalid']);
    check(true, `${lang}: a wrong code, in ${lang}`);
    await axe(p, `${lang}, code field`);
    await ctx.close();
  }

  await b.close(); web.close();
  if (errs.length) { console.log(errs.join('\n')); process.exit(1); }
  console.log('signup: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
