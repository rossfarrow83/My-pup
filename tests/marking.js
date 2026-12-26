/* Server-side marking of the theory questions (serverMarking flag; supabase/migrations/0017_server_marking.sql), with the
   accounts service replaced by a stand-in (no network, no real Supabase).
   Checks: flag off (with or without accounts) and flag on without accounts behave exactly as before; flag on and signed
   out, people practise and the certificate says it needs confirming online; flag on and signed in, the server draws the
   questions and its mark wins over this phone's; answers that could not be sent can be sent again; out-of-date questions
   and a refused certificate are explained.
   Run with: NODE_PATH=$(npm root -g) node tests/marking.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let URL = '';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const config = (on) => CONFIG + (on ? '\nwindow.TR_CONFIG.flags.serverMarking = true;' : '');
/* The accounts service. window.__mark holds what the stand-in server answers; window.__cloudLog what was asked. */
const STUB = `(function () {
  var u = window.__signedIn ? { id: "u1" } : null, subs = [], log = window.__cloudLog = [];
  var ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  var bad = function (code, message) { return Promise.resolve({ ok: false, error: { code: code, message: message } }); };
  var M = window.__mark = { start: null, submit: null, cert: null };
  window.__setUser = function (v) { u = v; subs.forEach(function (f) { f(u, v ? "SIGNED_IN" : "SIGNED_OUT"); }); };
  window.TRCloud = {
    enabled: true,
    init: function () { return ok({ user: u }); },
    user: function () { return u; },
    onChange: function (f) { subs.push(f); return function () {}; },
    pushProgress: function () { return ok(); },
    mergeOnFirstSignIn: function () { return ok({ source: "local" }); },
    listHousehold: function () { return ok({ household: null }); },
    issueCertificate: function (d) { log.push("cert:" + JSON.stringify(d.parts)); return M.cert ? M.cert(d) : ok({ code: "SRVMARKED12", link: location.origin + "/verify.html?code=SRVMARKED12" }); },
    startTestAttempt: function (d) { log.push("start:" + d.bank + ":" + d.nation); return M.start ? M.start(d) : bad("network", "We could not reach the server."); },
    submitTestAttempt: function (id, answers) { log.push("submit:" + id); window.__lastAnswers = answers; return M.submit ? M.submit(id, answers) : bad("network", "We could not reach the server."); }
  };
})();`;
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 400) : '')); else console.log('ok', m); };
const ATT = '3f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';

(async () => {
  await new Promise((r) => server.listen(0, r));
  URL = 'http://localhost:' + server.address().port + '/';
  const b = await chromium.launch();
  const mk = async ({ flag, stub, signedIn }) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config(flag) }));
    if (stub) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    if (signedIn) await p.addInitScript(() => { window.__signedIn = true; });
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('dialog', (d) => d.accept());
    await p.goto(URL);
    await p.evaluate(() => { S.onboard.done = true; S.breed = BREEDS[0].id; S.name = 'Sam Lee'; save(); go('test'); });
    return p;
  };
  /* Answers every question, right unless wrong(i) says otherwise. */
  const answerAll = (p, wrong) => p.evaluate((w) => {
    const mc = S.test.mc;
    while (mc.status === 'run' && mc.i < mc.qs.length) {
      const q = bankQ(mc.qs[mc.i].id), pick = w && w.includes(mc.i) ? (q.a + 1) % q.opts.length : q.a;
      document.querySelector('button[data-tq="' + pick + '"]').click();
    }
  }, wrong || null);
  /* The other two parts and the trial, passed on this phone (they are not server-marked), then the Pass screen. */
  const otherParts = (p) => p.evaluate(() => {
    S.trial.status = 'done';
    ['hz', 'rd'].forEach((k) => { S.test[k].passed = true; S.test[k].status = 'done'; });
    S.test.rd.score = 12; save(); go('pass');
  });
  const log = (p) => p.evaluate(() => window.__cloudLog || []);

  /* ---------- 1. Flag off, accounts on: exactly as before ---------- */
  let p = await mk({ flag: false, stub: true, signedIn: true });
  check(await p.locator('#mark-note').count() === 0, 'flag off: no marking note on the Test screen');
  await p.click('button[data-act="mcstart"]');
  check(await p.evaluate(() => S.test.mc.status === 'run' && S.test.mc.qs.length === 20 && !('att' in S.test.mc)), 'flag off: the phone draws the 20 questions');
  await answerAll(p);
  check(await p.evaluate(() => S.test.mc.passed && S.test.mc.score === 20 && !('mk' in S.test.mc)), 'flag off: marked on the phone as before');
  check(!(await log(p)).some((x) => /^(start|submit):/.test(x)), 'flag off: the server is never asked to draw or mark');
  await otherParts(p);
  check(await p.locator('#cert-unconfirmed, #mark-cert').count() === 0, 'flag off: the certificate does not mention confirming online');
  await p.click('button[data-act="acert"]');
  await p.waitForSelector('.certqr');
  check(/SRVMARKED12/.test(await p.textContent('.certqr')), 'flag off: "Get a code breeders can check" works as before');
  await p.context().close();

  /* ---------- 2. Flag on, accounts off (the shipped config): exactly as before ---------- */
  p = await mk({ flag: true, stub: false });
  check(await p.evaluate(() => FLAGS.serverMarking === true && !(window.TRCloud && TRCloud.enabled)), 'flag on, accounts off');
  check(await p.locator('#mark-note').count() === 0, 'no accounts: no marking note');
  await p.click('button[data-act="mcstart"]');
  await answerAll(p, [0]);
  check(await p.evaluate(() => S.test.mc.passed && S.test.mc.score === 19 && !S.test.mc.mk), 'no accounts: marked on the phone as before');
  await otherParts(p);
  check(await p.locator('#cert-unconfirmed, #mark-cert, button[data-act="acert"]').count() === 0, 'no accounts: the certificate is as before');
  await p.context().close();

  /* ---------- 3. Flag on, signed out: practise; the certificate needs confirming online ---------- */
  p = await mk({ flag: true, stub: true, signedIn: false });
  check(/practise without signing in/.test(await p.textContent('#mark-note')), 'signed out: says practice does not count until signed in');
  await p.click('button[data-act="mcstart"]');
  await answerAll(p);
  check(await p.evaluate(() => S.test.mc.passed && S.test.mc.mk === 'practice'), 'signed out: the questions can be taken as practice');
  check(!(await log(p)).some((x) => /^start:/.test(x)), 'signed out: the server is not asked');
  check(/Practice result, marked on this phone/.test(await p.textContent('#mark-note')), 'the result says it is practice');
  await otherParts(p);
  check(/Needs to be confirmed online/.test(await p.textContent('#cert-unconfirmed')), 'the certificate says it needs to be confirmed online');
  check(/Sign in on the Me tab/.test(await p.textContent('#mark-cert')) && await p.locator('button[data-act="acert"]').count() === 0, 'and offers sign-in instead of a check code');
  await p.context().close();

  /* ---------- 4. Flag on, signed in: the server draws and marks ---------- */
  p = await mk({ flag: true, stub: true, signedIn: true });
  await p.evaluate((att) => {
    const ids = []; BLOCKS.forEach((n, bl) => pool().filter((q) => q.b === bl).slice(0, 5).forEach((q) => ids.push(q.id)));
    window.__ids = ids;
    window.__mark.start = () => new Promise((r) => setTimeout(() => r({ ok: true, attempt_id: att, question_ids: ids, expires_at: new Date(Date.now() + 3600e3).toISOString(), resumed: false }), 200));
    /* the stand-in server marks 18, whatever the phone thinks */
    window.__mark.submit = () => new Promise((r) => setTimeout(() => r({ ok: true, score: 18, total: 20, blocks: [5, 5, 5, 3], passed: true }), 200));
  }, ATT);
  check(/marks your answers when you finish/.test(await p.textContent('#mark-note')), 'signed in: says the answers are marked online');
  await p.click('button[data-act="mcstart"]');
  await p.waitForFunction(() => /Getting your questions/.test((document.querySelector('#mark-note') || {}).textContent || ''));
  check(true, 'shows that it is getting the questions');
  await p.waitForSelector('button[data-tq]');
  check(await p.evaluate(() => S.test.mc.att === '3f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f' && S.test.mc.qs.map((x) => x.id).join() === window.__ids.join()), 'the server\'s questions are asked, in its order');
  check((await log(p)).includes('start:dog:eng'), 'the server is asked for a dog attempt for this nation');
  await answerAll(p);
  await p.waitForFunction(() => /Marking your answers/.test((document.querySelector('#mark-note') || {}).textContent || ''));
  check(true, 'shows that it is marking');
  await p.waitForFunction(() => S.test.mc.mk === 'server');
  check(await p.evaluate(() => { const sent = window.__lastAnswers; return Object.keys(sent).length === 20 && Object.entries(sent).every(([id, a]) => bankQ(id).a === a); }),
    'every answer is sent, by question id and option index');
  check(await p.evaluate(() => S.test.mc.score === 18 && S.test.mc.passed && S.test.mc.blocks.join() === '5,5,5,3' && !S.test.mc.att && !S.test.mc.pend), 'the server\'s mark wins over the phone\'s (18, not 20)');
  check(/Marked online by Pawprentice/.test(await p.textContent('#mark-note')) && /18 of 20/.test(await p.textContent('#view')), 'the result says it was marked online');
  await otherParts(p);
  check(await p.locator('#cert-unconfirmed, #mark-cert').count() === 0, 'a server-marked pass: nothing to confirm on the certificate');
  await p.click('button[data-act="acert"]');
  await p.waitForSelector('.certqr');
  check(/SRVMARKED12/.test(await p.textContent('.certqr')), 'and a code breeders can check is issued');
  // The server's mark can also be a fail, whatever this phone counted.
  await p.evaluate(() => { window.__mark.submit = () => Promise.resolve({ ok: true, score: 15, total: 20, blocks: [5, 5, 3, 2], passed: false }); go('test'); });
  await p.click('button[data-act="mcstart"]');
  await p.waitForSelector('button[data-tq]');
  await answerAll(p);
  await p.waitForFunction(() => S.test.mc.status === 'done');
  check(await p.evaluate(() => !S.test.mc.passed && S.test.mc.score === 15 && S.test.mc.mk === 'server'), 'a fail from the server stands');
  await p.context().close();

  /* ---------- 5. Answers that could not be sent; out-of-date questions; a refused certificate ---------- */
  p = await mk({ flag: true, stub: true, signedIn: true });
  await p.evaluate((att) => {
    const ids = []; BLOCKS.forEach((n, bl) => pool().filter((q) => q.b === bl).slice(0, 5).forEach((q) => ids.push(q.id)));
    window.__mark.start = () => Promise.resolve({ ok: true, attempt_id: att, question_ids: ids, expires_at: new Date(Date.now() + 3600e3).toISOString(), resumed: false });
  }, ATT);
  await p.click('button[data-act="mcstart"]');
  await p.waitForSelector('button[data-tq]');
  await answerAll(p);
  await p.waitForFunction(() => S.test.mc.status === 'done');
  check(await p.evaluate(() => S.test.mc.mk === 'practice' && S.test.mc.passed && !!S.test.mc.pend), 'not sent (offline): marked on the phone as practice, answers kept');
  check(/not marked online/.test(await p.textContent('#mark-msg')) && await p.locator('button[data-act="mcsend"]').count() === 1, 'says so, and offers to send them again');
  await p.evaluate(() => { window.__mark.submit = () => Promise.resolve({ ok: true, score: 20, total: 20, blocks: [5, 5, 5, 5], passed: true }); });
  await p.click('button[data-act="mcsend"]');
  await p.waitForFunction(() => S.test.mc.mk === 'server');
  check(await p.evaluate(() => S.test.mc.passed && !S.test.mc.pend) && await p.locator('button[data-act="mcsend"]').count() === 0, 'sent again: now marked online');
  // A pending send past the attempt's time is not sent.
  await p.evaluate(() => { Object.assign(S.test.mc, { mk: 'practice', pend: { att: '3f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f', exp: Date.now() - 1000, answers: {} } }); window.__cloudLog.length = 0; render(); });
  await p.click('button[data-act="mcsend"]');
  check(/time for that test ran out/.test(await p.textContent('#mark-msg')) && !(await log(p)).some((x) => /^submit:/.test(x)), 'answers past the time limit are not sent, and it says why');
  // Questions the app does not have: practice, with a message to update.
  await p.evaluate(() => { window.__mark.start = () => Promise.resolve({ ok: true, attempt_id: '3f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f', question_ids: ['zz1', 'zz2'], expires_at: null, resumed: false }); });
  await p.click('button[data-act="mcstart"]');
  await p.waitForSelector('button[data-tq]');
  check(await p.evaluate(() => S.test.mc.mk === 'practice' && !S.test.mc.att && S.test.mc.qs.length === 20), 'unknown questions from the server: practice on the phone instead');
  await p.evaluate(() => go('test'));
  await p.evaluate(() => { S.test.mc.status = 'idle'; render(); });
  check(/Update the app/.test(await p.textContent('#mark-msg')), 'and asks to update the app');
  // Too many attempts: practice, with the server's message.
  await p.evaluate(() => { window.__mark.start = () => Promise.resolve({ ok: false, error: { code: 'too_many_attempts', message: 'That is a lot of tries at the test in a short time. Please wait an hour and try again.' } }); });
  await p.click('button[data-act="mcstart"]');
  await p.waitForSelector('button[data-tq]');
  await p.evaluate(() => { S.test.mc.status = 'idle'; render(); });
  check(/wait an hour/.test(await p.textContent('#mark-msg')), 'too many attempts: says to wait, and lets them practise');
  // Editing the saved state does not make a certificate: the server refuses it.
  await p.evaluate(() => {
    Object.assign(S.test.mc, { status: 'done', passed: true, score: 20, total: 20, blocks: [5, 5, 5, 5], mk: 'server' });
    window.__mark.cert = () => Promise.resolve({ ok: false, error: { code: 'server_marking_required', message: 'Take the theory questions online first, signed in. Your certificate needs a result marked by the server.' } });
  });
  await otherParts(p);
  await p.click('button[data-act="acert"]');
  await p.waitForFunction(() => /Take the theory questions online first/.test((document.querySelector('#acct-msg') || {}).textContent || ''));
  check(await p.locator('.certqr').count() === 0, 'a pass edited into the saved state gets no code: the server\'s refusal is shown');
  // Accessible and fits at 320 px.
  await p.setViewportSize({ width: 320, height: 700 });
  await p.evaluate(() => { Object.assign(S.test.mc, { mk: 'practice', srvPass: true }); S.certOnline = null; render(); });
  check(await p.locator('#mark-cert, #cert-unconfirmed').count() === 0, 'practising again after a pass the server marked does not undo it');
  await p.evaluate(() => { S.test.mc.srvPass = false; render(); });
  check(await p.locator('#mark-cert').count() === 1, 'an unconfirmed pass shows the confirm-online card');
  check(!(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'nothing runs off the side at 320 px');
  await p.context().close();

  /* ---------- 6. German and Welsh wording is there (draft) ---------- */
  for (const [loc, re] of [['de', /Muss noch online bestätigt werden/], ['cy', /Angen ei chadarnhau ar-lein/]]) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: loc });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config(true) + `\nwindow.TR_CONFIG.flags.locales = ["en", "${loc}"];` }));
    await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    const q = await ctx.newPage(); require('./lib/ready')(q);
    q.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    await q.goto(URL);
    await q.evaluate(() => { S.onboard.done = true; S.breed = BREEDS[0].id; S.name = 'Sam'; S.trial.status = 'done'; ['mc', 'hz', 'rd'].forEach((k) => { S.test[k].passed = true; S.test[k].status = 'done'; }); S.test.mc.total = 20; save(); go('pass'); });
    check(await q.evaluate(() => LOCALE.id) === loc && re.test(await q.textContent('#cert-unconfirmed')), `${loc}: the certificate says it needs confirming online`);
    await ctx.close();
  }

  console.log('errors', JSON.stringify(errs));
  await b.close(); server.close();
  process.exit(errs.length ? 1 : 0);
})();
