/* Security checks in a real browser (docs/security-review.md).
   1. A crafted hand-over link (#take=...) cannot run script or add markup when someone takes the puppy over: the trial
      inside the link is untrusted, so numbers must be numbers and strings cannot break out of the page's HTML.
   2. The same for a live household's shared snapshot (live_save_snapshot lets any member store any JSON), joined from
      another member's phone.
   3. Neither can change Object.prototype or the trial's prototype ("__proto__" keys).
   4. The Content-Security-Policy on index.html, admin/index.html, partners/index.html and back.html: the hash of each page's
      inline script matches, the app runs through its main screens without a single violation, and script that
      reaches the page some other way (an injected inline script, an inline event handler) does not run. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const web = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

const XSS = '<img src=x onerror="window.__xss=(window.__xss||0)+1">';
const ATTR = '50%"><img src=x onerror="window.__xss=(window.__xss||0)+1">';
/* The trial a hostile link or snapshot carries. "__proto__" has to be written into the JSON text by hand: in a
   JavaScript object literal it would set the prototype instead of making a key. */
const hostileTrial = (extra) => {
  const t = Object.assign({
    status: 'running', day: 1, hour: 9, paused: false, tr: null, walk: null, mess: { kind: 'chew', what: XSS, until: 999 }, away: null, petHour: -1,
    m: { food: ATTR, toilet: ATTR, play: 60, company: 80, rest: 80 },
    ledger: [{ label: XSS, amount: XSS }, { label: 'Food', amount: ATTR }], log: [XSS, XSS],
    st: { feeds: ATTR, walks: XSS }, insured: null, pending: null, result: { good: true, text: XSS }, fired: [], napUntil: null, lastChew: -99,
    decision: null, by: { 0: { acts: XSS, nights: ATTR, calls: 0 } }, mode: 'quick', live: null, abs: 0
  }, extra || {});
  return JSON.stringify(t).replace(/^\{/, '{"__proto__":{"polluted":"yes","status":"done"},"constructor":{"prototype":{"polluted2":"yes"}},');
};
const handLink = (base) => {
  const json = `{"v":1,"from":0,"to":1,"breed":"lab","people":["Ada","Ben <b>"],"nation":"eng","trial":${hostileTrial()}}`;
  return base + '#take=z' + zlib.deflateRawSync(Buffer.from(json)).toString('base64url');
};

const HID = 'b2200000-0000-0000-0000-000000000001';
const ADA = 'a1100000-0000-0000-0000-00000000000a', BEN = 'a1100000-0000-0000-0000-00000000000b';
const HOUSE = [{ user_id: ADA, display_name: 'Ada Lovelace', role: 'owner' }, { user_id: BEN, display_name: 'Ben Smith', role: 'member' }];
/* The accounts service (js/cloud.js) replaced by a stub, as in tests/live-households.js; liveLoad hands out a
   running trial whose snapshot another member wrote. */
const STUB = (snapshot) => `(function () {
  var uid = "${BEN}", ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  var now = Date.now(), snap = ${snapshot};
  snap.live = { id: "L1", days: 3, start: now - 3600000, end: now + 3 * 86400000, h0: 0, last: now, moments: [], diary: [${JSON.stringify(XSS)}],
    sums: [{ d: ${JSON.stringify(XSS)}, met: ${JSON.stringify(XSS)}, total: ${JSON.stringify(XSS)}, by: { 0: [${JSON.stringify(XSS)}, ${JSON.stringify(XSS)}] },
             missed: [], night: null, acc: ${JSON.stringify(XSS)}, chews: 0, spent: ${JSON.stringify(XSS)} }], seenSum: 0, ended: null };
  window.TRCloud = {
    enabled: true,
    init: function () { return ok({ user: { id: uid } }); },
    user: function () { return { id: uid }; },
    onChange: function () { return function () {}; },
    pushProgress: function () { return ok(); },
    mergeOnFirstSignIn: function (s) { return ok({ source: "local", state: s }); },
    acceptInvite: function () { return ok({}); },
    listHousehold: function () { return ok({ household: { id: "${HID}", name: "Us", my_role: "member",
      members: ${JSON.stringify(HOUSE)}.map(function (m) { return Object.assign({ is_me: m.user_id === uid }, m); }) } }); },
    liveLoad: function () { return ok({ data: { me: uid,
      trial: { id: "c3300000-0000-0000-0000-000000000001", household_id: "${HID}", status: "running", config: { breed: "lab", days: 3 },
               cover: {}, seq: 1, snapshot: snap, snapshot_seq: 1, started_by: "${ADA}" },
      members: [{ id: "${ADA}", name: "Ada", is_me: false, owner: true }, { id: uid, name: "Ben", is_me: true, owner: false }],
      moments: [], swaps: [], actions: [] } }); },
    liveStart: function () { return ok({}); },
    liveAct: function () { return ok({ result: { status: "applied", seq: 2 } }); },
    liveSince: function () { return ok({ data: { status: "running", seq: 1, cover: {}, swaps: [], actions: [] } }); },
    liveSnapshot: function () { return ok({ stored: false }); },
    liveConnect: function () { return Promise.resolve({ ok: false, error: { code: "realtime_unavailable" } }); },
    pushPrefs: function () { return ok({ prefs: null }); },
    pushSetPrefs: function () { return ok(); },
    pushSubscribe: function () { return ok({ id: "s1" }); },
    pushUnsubscribe: function () { return ok(); }
  };
})();`;

(async () => {
  await new Promise((r) => web.listen(0, r));
  const URL = 'http://localhost:' + web.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };
  const csp = [];
  const page = async (setup) => {
    const ctx = await b.newContext({ viewport: { width: 400, height: 860 }, serviceWorkers: 'block' });
    if (setup) await setup(ctx);
    await ctx.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => { (window.__csp = window.__csp || []).push(e.violatedDirective + ' ' + e.blockedURI); }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) csp.push(m.text()); });
    p.on('dialog', (d) => d.accept());
    return p;
  };
  const hurt = (p) => p.evaluate(() => ({
    xss: window.__xss || 0, imgs: document.querySelectorAll('img[src="x"]').length,
    polluted: ({}).polluted || ({}).polluted2 || null, protoOk: Object.getPrototypeOf(S.trial) === Object.prototype && !('polluted' in S.trial)
  }));

  /* 1 and 3. The hand-over link. */
  {
    const p = await page();
    await p.goto(handLink(URL));
    await p.waitForSelector('button[data-act="take"]');
    await p.click('button[data-act="take"]');
    await p.waitForFunction(() => S.view === 'trial');
    await p.waitForTimeout(600);
    const h = await hurt(p);
    check(h.xss === 0 && h.imgs === 0, 'hand-over link: no script runs and no markup is added, on the trial screen', h);
    check(h.polluted === null && h.protoOk, 'hand-over link: "__proto__" and "constructor" keys change no prototype', h);
    const tt = await p.evaluate(() => ({ m: S.trial.m, feeds: S.trial.st.feeds, status: S.trial.status, people: S.house.people }));
    check(Object.values(tt.m).every((v) => typeof v === 'number' && Number.isFinite(v)) && typeof tt.feeds === 'number', 'the meters and counts are numbers again', tt);
    check(tt.status === 'running' && !tt.people.some((n) => /[<>"]/.test(n)), 'the trial is still running, and the names carry no markup', tt);
    /* Pass through every screen the trial's data reaches. */
    for (const v of ['trial', 'road', 'me', 'trial']) { await p.evaluate((x) => go(x), v); await p.waitForTimeout(200); }
    await p.evaluate(() => { S.trial.status = 'done'; render(); }); await p.waitForTimeout(300);
    const h2 = await hurt(p);
    check(h2.xss === 0 && h2.imgs === 0, 'and none on the other screens or the result', h2);
    await p.context().close();
  }

  /* 2 and 3. A live household snapshot from another member. */
  {
    const p = await page(async (ctx) => {
      await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB(hostileTrial({ mode: 'live' })) }));
      await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.TR_CONFIG = { supabaseUrl: "https://demo.supabase.co", supabaseAnonKey: "public", siteUrl: "", flags: { liveHouseholds: true } };' }));
    });
    await p.goto(URL + '#trial');
    await p.waitForSelector('#lh-panel [data-act="lhjoin"]', { timeout: 10000 });
    await p.click('button[data-act="lhjoin"]');
    await p.waitForFunction(() => S.trial.mode === 'live' && S.trial.live && S.trial.live.id === 'L1', null, { timeout: 8000 });
    await p.waitForTimeout(600);
    for (const v of ['trial', 'me', 'road', 'trial']) { await p.evaluate((x) => go(x), v); await p.waitForTimeout(200); }
    const h = await hurt(p);
    check(h.xss === 0 && h.imgs === 0, 'live snapshot: no script runs and no markup is added', h);
    check(h.polluted === null && h.protoOk, 'live snapshot: no prototype is changed', h);
    const sum = await p.evaluate(() => JSON.stringify(S.trial.live.sums));
    check(!/[<>"]img/.test(sum) && !/<img/.test(sum), 'the summaries it carried hold no markup', sum.slice(0, 200));
    await p.context().close();
  }

  /* 4. Content-Security-Policy. */
  {
    const pages = ['index.html', 'admin/index.html', 'partners/index.html', 'back.html'];
    for (const f of pages) {
      const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
      const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
      check(!!meta, f + ': has a Content-Security-Policy');
      if (!meta) continue;
      const policy = meta[1];
      check(/script-src 'self'/.test(policy) && !/'unsafe-inline'[^;]*;/.test(policy.match(/script-src[^;]*;/)[0]) && !/unsafe-eval/.test(policy), f + ': scripts only from known places, no unsafe-inline or eval for scripts');
      check(/object-src 'none'/.test(policy) && /base-uri 'self'/.test(policy) && /frame-ancestors|form-action/.test(policy), f + ': no plugins, no <base> elsewhere, forms stay here');
      const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => "'sha256-" + crypto.createHash('sha256').update(m[1]).digest('base64') + "'");
      check(inline.every((h) => policy.includes(h)), f + ': every inline script is allowed by its hash (update the hash if you change the script)', inline);
    }
    const p = await page();
    await p.goto(URL);
    const ob = await p.locator('button[data-act="obskip"]').count(); if (ob) await p.click('button[data-act="obskip"]');
    for (const v of ['road', 'trial', 'learn', 'me', 'road']) { await p.evaluate((x) => go(x), v); await p.waitForTimeout(250); }
    await p.evaluate(() => { const s = document.createElement('script'); s.textContent = 'window.__inline = 1'; document.body.appendChild(s);
      const d = document.createElement('div'); d.innerHTML = '<img src="not-there.png" onerror="window.__handler = 1">'; document.body.appendChild(d); });
    await p.waitForTimeout(300);
    const got = await p.evaluate(() => ({ inline: window.__inline || 0, handler: window.__handler || 0, ready: !!(window.TR && window.TR.ready) }));
    check(got.ready && got.inline === 0 && got.handler === 0, 'index.html: an injected inline script or event handler does not run', got);
    const v = await p.evaluate(() => (window.__csp || []).filter((x) => !/^script-src(-elem|-attr)? inline/.test(x)));
    check(v.length === 0, 'index.html: the app\'s own screens cause no violations', v);
    for (const f of ['admin/index.html', 'partners/index.html', 'back.html']) {
      await p.goto(URL + f); await p.waitForTimeout(500);
      const v2 = await p.evaluate(() => window.__csp || []);
      check(v2.length === 0, f + ': loads with no violations', v2);
    }
    await p.context().close();
  }

  await b.close(); web.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('All security browser checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
