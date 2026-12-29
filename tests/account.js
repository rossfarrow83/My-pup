/* Account features in the app, with the accounts service replaced by a stand-in (no network, no real Supabase).
   Checks: the account card is hidden when accounts are off; sign-in by code; progress from the account replaces
   older local progress; household set-up and invite; invite links; checkable certificate with a QR code; delete. */
const { chromium } = require('playwright');
const toRoom = require('./lib/firstrun');   /* the first run up to its room, as shipped (onboarding2) or switched off */
const http = require('http'), fs = require('fs'), path = require('path');
const ME = require('./lib/me');   /* Me in sections (meGroups, on as shipped): opens the section holding a card first */
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const URL = 'http://localhost:5181/';
const STUB = `(function () {
  var u = null, subs = [], log = window.__cloudLog = [];
  var ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  var set = function (v) { u = v; subs.forEach(function (f) { f(u, v ? "SIGNED_IN" : "SIGNED_OUT"); }); };
  window.__cloudFire = set;   /* a sign-in or sign-out arriving from elsewhere (another tab, a link, a token refresh) */
  var house = null;
  window.TRCloud = {
    enabled: true,
    init: function () { return ok({ user: u }); },
    user: function () { return u; },
    onChange: function (f) { subs.push(f); return function () {}; },
    signIn: function (e) { log.push("signIn:" + e); return /@/.test(e) ? ok() : Promise.resolve({ ok: false, error: { code: "invalid_email", message: "That email address does not look right." } }); },
    verifyCode: function (e, c) { log.push("verify:" + c); if (c !== "123456") return Promise.resolve({ ok: false, error: { code: "invalid_code", message: "That code is not right." } }); set({ id: "u1" }); return ok({ user: u }); },
    signOut: function () { set(null); return ok(); },
    pushProgress: function (s) { log.push("push"); return ok(); },
    mergeOnFirstSignIn: function (s) { var st = JSON.parse(JSON.stringify(s)); st.name = "Server Sam"; return ok({ source: "server", state: st, backup: true }); },
    createHousehold: function (n, d) { house = { id: "h1", name: n, my_role: "owner", members: [{ display_name: d || "Me", is_me: true }] }; return ok({ household_id: "h1" }); },
    listHousehold: function () { return ok({ household: house }); },
    createInvite: function () { return ok({ code: "ABCD1234", link: location.origin + "/#invite=ABCD1234" }); },
    acceptInvite: function (c) { log.push("accept:" + c); house = { id: "h2", name: "The Smiths", my_role: "member", members: [{ display_name: "Ann" }, { display_name: "Me", is_me: true }] }; return ok({ name: "The Smiths" }); },
    issueCertificate: function (d) { log.push("cert:" + d.first_name); return ok({ code: "TRC-7K2P-9QXM", link: location.origin + "/verify.html?code=TRC-7K2P-9QXM" }); },
    deleteAccount: function () { set(null); return ok(); }
  };
})();`;
(async () => {
  await new Promise((r) => server.listen(5181, r));
  const b = await chromium.launch();
  const errs = [], check = (c, m) => { if (!c) errs.push(m); else console.log('ok', m); };
  const mk = async (stub) => {
    const ctx = await b.newContext({ viewport: { width: 400, height: 820 } });
    if (stub) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('dialog', (d) => d.accept());
    return p;
  };
  // 1. Accounts off (the shipped config): no card, no AI box, no certificate code button
  let p = await mk(false);
  await p.goto(URL);
  check(await p.locator('#acct').count() === 0, 'no account card while accounts are off');
  await p.goto(URL + '#learn');
  check(await p.locator('#ask-box').count() === 0, 'no AI question box while the AI service is off');
  await p.goto(URL + '#invite=ABCD1234');
  check(await p.evaluate(() => location.hash) === '#road' && await p.locator('#view h1').count() === 1, 'invite link with accounts off just opens the Road');
  await p.context().close();

  // 2. Accounts on (stand-in service)
  p = await mk(true);
  await p.goto(URL);
  // The first run's "Save your puppy" opens the account card when accounts are on
  await toRoom(p, { look: 0 }); await p.click('button[data-act="obdoor"]');
  await p.click('button[data-act="obsave"]');
  check(await p.evaluate(() => S.view) === 'me' && await p.locator('#acct').count() === 1, 'account card shows when accounts are on (Me tab, reached from "Save your puppy")');
  await p.fill('#acct-email', 'nope');
  await p.click('button[data-act="asend"]');
  check(/does not look right/.test(await p.textContent('#acct-msg')), 'bad email gets a plain message');
  await p.fill('#acct-email', 'a@example.com');
  await p.click('button[data-act="asend"]');
  await p.waitForSelector('#acct-code');
  await p.fill('#acct-code', '000000'); await p.click('button[data-act="acode"]');
  await p.waitForFunction(() => /not right/.test(document.querySelector('#acct-msg')?.textContent || ''));
  check(true, 'wrong code gets a plain message');
  await p.fill('#acct-code', '123456'); await p.click('button[data-act="acode"]');
  await p.waitForSelector('button[data-act="ahouse"]');
  check(await p.evaluate(() => S.name) === 'Server Sam', 'newer progress from the account replaces this device\'s');
  check(/kept a copy/.test(await p.textContent('#acct-msg')), 'says a backup was kept');
  await p.click('button[data-act="ahouse"]');
  await p.waitForSelector('button[data-act="ainvite"]');
  await p.click('button[data-act="ainvite"]');
  await p.waitForSelector('#acct-invite');
  check(/#invite=ABCD1234$/.test(await p.inputValue('#acct-invite')), 'invite link is shown');
  // saving pushes progress
  await p.evaluate(() => { window.__cloudLog.length = 0; save(); });
  check((await p.evaluate(() => window.__cloudLog)).includes('push'), 'saving uploads progress when signed in');
  // invite link while signed in joins at once
  await p.evaluate(() => { location.hash = '#invite=XYZ98765'; });
  await p.waitForFunction(() => /joined The Smiths/.test((document.querySelector('#acct-msg') || {}).textContent || ''));
  check((await p.evaluate(() => window.__cloudLog)).includes('accept:XYZ98765'), 'invite link joins the household');
  check(await p.evaluate(() => location.hash) === '#me', 'invite code is removed from the address');
  // certificate: force a passed state, then issue a code
  await p.evaluate(() => {
    S.breed = BREEDS[0].id; S.name = 'Sam Lee'; S.trial.status = 'done';
    ['mc', 'hz', 'rd'].forEach((k) => { S.test[k].passed = true; S.test[k].status = 'done'; });
    S.test.mc.score = 18; S.test.mc.total = 20; S.test.rd.score = 9; save(); go('pass');
  });
  const ready = await p.evaluate(() => allPassed() && S.trial.status === 'done');
  if (ready) {
    check(await p.evaluate(() => !window.TRQR && !document.querySelector('script[src*="qr"]')), 'the QR code scripts are not fetched until a check code is drawn');
    await p.click('button[data-act="acert"]');
    await p.waitForSelector('.certqr svg');
    check((await p.evaluate(() => window.__cloudLog)).includes('cert:Sam'), 'certificate uses the first name only');
    check(/TRC-7K2P-9QXM/.test(await p.textContent('.certqr')), 'certificate shows the check code and a QR code');
  } else errs.push('could not force a passed state for the certificate test');
  // delete account
  await p.evaluate(() => go('me'));
  await p.click('button[data-act="adelete"]');
  await p.waitForSelector('#acct-email');
  check(await p.evaluate(() => S.certOnline === null) && /Account deleted/.test(await p.textContent('#acct-msg')), 'deleting the account signs out and forgets the certificate code');
  const wide = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(!wide, 'nothing runs off the side of the screen');
  await p.context().close();

  // 3. Keyboard focus when a sign-in redraws Me (docs/ARCHITECTURE.md, "Keeping focus"; WCAG 2.4.3). The account
  // listener redraws Me whenever the session changes; focus stays on the same control, or goes to the screen's
  // heading if that control is gone or focus was on the heading, and is left alone when it was elsewhere.
  p = await mk(true);
  await p.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('trialrun.v1', JSON.stringify({ v: 1, ver: 2, view: 'road', onboard: { done: true, step: 'done' }, pup: { name: 'Biscuit', look: 0 }, nation: 'sco', road: { seeded: true } })); } });
  await p.goto(URL);
  const fire = (on) => p.evaluate((v) => window.__cloudFire(v ? { id: 'u1' } : null), on);
  const focused = () => p.evaluate(() => { const a = document.activeElement; return { tag: a.tagName, id: a.id, inView: !!a.closest('#view'), h1: a.matches('#view h1'), text: (a.textContent || '').trim().slice(0, 40), value: a.value, caret: a.selectionStart }; });
  // Open Me from the tab bar with the keyboard: focus goes to its heading
  await p.focus('#tabs [data-go="me"]'); await p.keyboard.press('Enter');
  await ME.openMeFor(p, '#acct');   /* the Account section (it stays open across the redraws below); focus is not moved */
  await p.waitForSelector('#acct-email');
  let f = await focused();
  check(f.h1, 'keyboard: opening Me from the tab bar puts focus on its heading');
  await fire(true);
  await p.waitForSelector('[data-act="aout"], [data-act="ahouse"]');
  f = await focused();
  check(f.h1, 'sign-in redraw: focus on the heading stays on the heading, not the page body', f);
  // A text field keeps focus and the caret
  await p.focus('#me-pup'); await p.keyboard.press('End'); await p.keyboard.type('o'); await p.keyboard.press('ArrowLeft');
  await fire(false);
  await p.waitForSelector('#acct-email');
  f = await focused();
  check(f.id === 'me-pup' && f.value === 'Biscuito' && f.caret === 7, 'sign-out redraw: the puppy name field keeps focus and the caret', f);
  // A link with no id or data key of its own keeps focus too, and Tab goes on from it
  const link = await p.evaluate(() => {
    const keyed = (e) => e.id || [...e.attributes].some((x) => /^data-/.test(x.name));
    const all = [...document.querySelectorAll('#view a[href], #view button')].filter((e) => !keyed(e) && e.getClientRects().length);
    const a = all[all.length - 1]; if (!a) return null; a.focus(); return { text: a.textContent.trim().slice(0, 40), i: all.indexOf(a) };
  });
  check(!!link, 'Me has a control with no id or data key to test with');
  if (link) {
    const nextBefore = await p.evaluate(() => { const r = document.activeElement; const all = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')].filter((e) => !e.disabled && e.getClientRects().length); return (all[all.indexOf(r) + 1] || {}).textContent || ''; });
    await fire(true);
    await p.waitForSelector('[data-act="aout"], [data-act="ahouse"]');
    f = await focused();
    check(f.inView && f.text === link.text, 'sign-in redraw: a control with no id or data key keeps focus', { f, link });
    await p.keyboard.press('Tab');
    const after = await p.evaluate(() => (document.activeElement.textContent || '').trim());
    check(after === nextBefore.trim(), 'keyboard: Tab after the redraw goes on to the next control, not back to the top of the page', { after, nextBefore });
  }
  // Focus elsewhere is not moved: a control outside the redrawn screen, and no focus at all
  await p.evaluate(() => { const b = document.createElement('button'); b.id = 'outside'; b.textContent = 'Outside'; document.body.appendChild(b); b.focus(); });
  await fire(false);
  await p.waitForSelector('#acct-email');
  check((await focused()).id === 'outside', 'sign-out redraw: focus outside the screen (a dialog, say) stays where it is');
  await p.evaluate(() => { document.activeElement.blur(); document.getElementById('outside').remove(); });
  await fire(true);
  await p.waitForSelector('[data-act="aout"], [data-act="ahouse"]');
  check((await focused()).tag === 'BODY', 'sign-in redraw: with nothing focused, focus is not pulled to the screen');
  console.log('errors', JSON.stringify(errs));
  await b.close(); server.close();
  process.exit(errs.length ? 1 : 0);
})();
