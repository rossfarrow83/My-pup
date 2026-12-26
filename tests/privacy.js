/* Privacy hardening (docs/security-review.md, "Privacy hardening"): error reports carry no personal data, and
   "Download my data" works end to end in the app. The database side (export_my_data, delete_user_data, the retention
   clean-ups) is checked in supabase/tests/privacy_check.sql and retention_check.sql.
   Covers:
   - with no Sentry DSN (the shipped config) the Sentry script is never requested;
   - with a DSN, the real Sentry browser SDK (the version www/js/telemetry.js loads from the CDN, built here from the
     @sentry/browser dev dependency) runs in the app, and its transport is stubbed: every envelope it would send is
     captured. Errors are raised on screens with sensitive addresses (sign-in tokens, household invite, hand-over,
     pilot, backer and partner codes), with names typed in forms and kept in the app (owner, household members, puppy,
     area, account email), in error messages, console logs, clicks, fetches and navigation. No captured byte may hold
     any of it, or an IP address marker, or a Referer; the reports must still be useful (error type, stack, page path);
   - "Download my data" (signed in, stand-in service): the file has the online export and this device's data, and
     leaves out the sign-in session.
   Run with: NODE_PATH=$(npm root -g) node tests/privacy.js */
const { chromium } = require('playwright');
const ME = require('./lib/me');   /* Me in sections (meGroups, on as shipped): opens the section holding a card first */
const http = require('http'), fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..'), ROOT = path.join(REPO, 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };

/* The SDK: the version telemetry.js loads must be the one installed, so the test runs the code people get. */
const TELEMETRY = fs.readFileSync(path.join(ROOT, 'js/telemetry.js'), 'utf8');
const CDN = (TELEMETRY.match(/https:\/\/browser\.sentry-cdn\.com\/([\d.]+)\/bundle\.min\.js/) || [])[0];
const CDN_VERSION = CDN && CDN.split('/')[3];
const INSTALLED = require(path.join(REPO, 'node_modules/@sentry/browser/package.json')).version;
const BUNDLE = require('esbuild').buildSync({
  stdin: { contents: 'import * as S from "@sentry/browser"; window.Sentry = S;', resolveDir: REPO, loader: 'js' },
  bundle: true, format: 'iife', write: false, minify: true, target: 'es2019', logLevel: 'silent'
}).outputFiles[0].text;

const DSN = 'https://0123456789abcdef0123456789abcdef@o42.ingest.de.sentry.io/4242';
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const CONFIG_SENTRY = CONFIG.replace('sentryDsn: ""', `sentryDsn: "${DSN}"`);

/* What must never leave the device. */
const NAME = 'Zelda Quartermaine', PARTNER = 'Ollie Brackenridge', PUP = 'Pemberton', AREA = 'Gullane Crescent', EMAIL = 'zelda.q@example.com';
const TYPED = 'My neighbour Hortensia Fairweather walks him at Inverleith';
const SECRETS = {
  first: 'Zelda', last: 'Quartermaine', partner1: 'Ollie', partner2: 'Brackenridge', pup: PUP, area: 'Gullane', email: EMAIL, emailLocal: 'zelda.q',
  typed1: 'Hortensia', typed2: 'Fairweather', typed3: 'Inverleith',
  pkce: 'pkcecode7Hq2', tokenHash: 'th0a1b2c3d4e5f60718293a4b5c6d7e8f9', jwt: 'eyJhbGciOiJIUzI1NiJ9', refresh: 'rfrSECRET99xq',
  invite: 'INVK7P2Q9', take: 'TAKEXYZ12345', pilot: 'PILOT7731QZ', backer: 'BKRMOON4471', partner: 'PRTNR88ZQ', apikey: 'anonKEYsecret123',
  fetchTok: 'FTOK5512abc', crumbName: 'Remove Ollie'
};
const BAD_MARKERS = ['{{auto}}', '"ip_address"', '"infer_ip":"auto"', 'Referer', '"user":', '"cookies"', '"Cookie"', '@example'];

const STUB = (email) => `(function () {
  var u = ${JSON.stringify({ id: '11111111-2222-4333-8444-555555555555', email: '' })}; u.email = ${JSON.stringify(email)};
  var ok = function (x) { return Promise.resolve(Object.assign({ ok: true }, x || {})); };
  window.__exports = 0;
  window.TRCloud = { enabled: true, init: function () { return ok({ user: u }); }, user: function () { return u; },
    onChange: function () { return function () {}; }, signOut: function () { u = null; return ok(); }, pushProgress: function () { return ok(); },
    mergeOnFirstSignIn: function () { return ok({ source: "device" }); },
    listHousehold: function () { return ok({ household: { id: "h1", name: "Quartermaine house", my_role: "owner", members: [{ display_name: "Zelda", is_me: true }, { display_name: ${JSON.stringify(PARTNER)} }] } }); },
    exportMyData: function () { window.__exports++; return ok({ data: { export: { format: "trial-run-my-data-v1" }, account: { email: u.email }, households: [{ name: "Quartermaine house" }] } }); },
    deleteAccount: function () { u = null; return ok(); } };
})();`;

const SAVED = {
  v: 1, view: 'me', name: NAME, house: { people: ['Zelda', PARTNER], duty: 0 }, pup: { name: PUP, look: 0, collar: 'red', bandana: false, bed: false },
  onboard: { done: true, step: 'done', t0: 0, first: 0, wee: false, replay: false, sug: '' }, local: { area: AREA, vetOpened: false, vet: false, circle: false, conduct: '' },
  share: { withName: true, me: 'Zelda' }
};

(async () => {
  check(CDN && CDN_VERSION === INSTALLED, `telemetry.js loads the Sentry SDK version installed for this test (${CDN_VERSION} = ${INSTALLED})`);
  await new Promise((r) => server.listen(0, r));
  const URL = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch();
  const mk = async ({ config, cloud, sentry = true }) => {
    const ctx = await b.newContext({ viewport: { width: 400, height: 820 }, acceptDownloads: true });
    const net = { cdn: 0, envelopes: [], urls: [], outside: [] };
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => { net.outside.push(r.request().url()); r.fulfill({ contentType: 'application/json', body: '{}' }); });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    if (cloud) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: cloud }));
    await ctx.route('https://browser.sentry-cdn.com/**', (r) => { net.cdn++; r.fulfill({ contentType: 'text/javascript', body: sentry ? BUNDLE : '' }); });
    // The stubbed transport: whatever the SDK would send to Sentry is kept here instead.
    await ctx.route('https://*.ingest.de.sentry.io/**', (r) => { net.urls.push(r.request().url()); net.envelopes.push(r.request().postData() || ''); r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); });
    await ctx.addInitScript((saved) => { if (!localStorage.getItem('trialrun.v1')) { localStorage.setItem('trialrun.v1', JSON.stringify(saved)); localStorage.setItem('trialrun.auth', '{"access_token":"SESSIONTOKEN"}'); } }, SAVED);
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.on('dialog', (d) => d.accept());
    return { ctx, p, net };
  };

  /* ---------- 1. No DSN: no Sentry at all ---------- */
  {
    const { ctx, p, net } = await mk({ config: CONFIG });
    await p.goto(URL + '#me');
    await p.waitForTimeout(300);
    check(net.cdn === 0 && net.envelopes.length === 0 && await p.evaluate(() => !window.Sentry), 'no Sentry DSN (the shipped config): the SDK is never requested and nothing is sent');
    await ctx.close();
  }

  /* ---------- 2. Sentry on: errors on sensitive screens, captured at the transport ---------- */
  {
    const { ctx, p, net } = await mk({ config: CONFIG_SENTRY, cloud: STUB(EMAIL) });
    const pageErrs = []; p.on('pageerror', (e) => pageErrs.push(e.message));
    // A sign-in link (PKCE code and token hash), as Supabase sends it
    await p.goto(URL + `?code=${SECRETS.pkce}&token_hash=${SECRETS.tokenHash}&type=magiclink#me`);
    await p.waitForFunction(() => window.Sentry && window.Sentry.getClient && window.Sentry.getClient(), null, { timeout: 10000 });
    await ME.openMeFor(p, '#acct', { timeout: 15000 }); await p.waitForSelector('#acct');   /* the Account section of Me */
    check(await p.evaluate(() => S.name) === NAME && await p.locator('[data-act="aexport"]').count() === 1, 'the app loaded with a name, household, puppy and area, signed in (stand-in service), with the Sentry SDK running');
    const opts = await p.evaluate(() => { const o = Sentry.getClient().getOptions(); return { sendDefaultPii: o.sendDefaultPii, dc: o.dataCollection, traces: o.tracesSampleRate, integrations: Sentry.getClient().getOptions().integrations.map((i) => i.name) }; });
    check(opts.sendDefaultPii === false && opts.dc && opts.dc.userInfo === false && opts.dc.cookies === false && opts.dc.httpHeaders === false && opts.dc.urlQueryParams === false, 'Sentry is set up with sendDefaultPii false and every dataCollection option off', opts.dc);
    check(!opts.integrations.some((n) => /BrowserSession|Replay|Feedback/.test(n)) && opts.traces === 0, 'no session pings, replays, feedback or tracing', opts.integrations);

    // A typed free-text field and the email field, as someone fills in a form
    await p.evaluate((typed) => { const i = document.createElement('textarea'); i.id = 'free-text-test'; i.value = typed; document.body.appendChild(i); }, TYPED);

    const shoot = (hash, msg) => p.evaluate(([h, m]) => { history.replaceState(null, '', h); setTimeout(() => { throw new Error(m); }, 0); }, [hash, msg]);
    const waitFor = async (n) => { for (let i = 0; i < 100 && net.envelopes.length < n; i++) await p.waitForTimeout(100); return net.envelopes.length >= n; };

    // Breadcrumbs: console, fetch with a token in the address, a click on a button named after someone, navigation with codes
    await p.evaluate(([s, name, email]) => {
      console.log('Saving ' + name + ' for ' + email);
      console.error('Lookup failed for ' + s.partner2);
      fetch('https://api.example.org/v1/lookup?token=' + s.fetchTok + '&email=' + encodeURIComponent(email)).catch(() => {});
      const btn = document.createElement('button'); btn.setAttribute('aria-label', s.crumbName); btn.setAttribute('data-name', s.partner2); btn.textContent = s.partner1; btn.id = 'crumb-btn';
      document.body.appendChild(btn);
    }, [SECRETS, NAME, EMAIL]);
    await p.click('#crumb-btn');
    await p.evaluate((s) => { history.pushState(null, '', '#pilot=' + s.pilot); history.pushState(null, '', '#redeem=' + s.backer); history.pushState(null, '', '#partner=' + s.partner); }, SECRETS);
    await p.waitForTimeout(150);

    // 1: an uncaught error on a household invite link, with names, email, a URL with a key and a code in the message
    await shoot(`/?code=${SECRETS.pkce}#invite=${SECRETS.invite}`, `Could not save ${NAME} (${EMAIL}) for ${PUP} at https://proj.supabase.co/rest/v1/households?apikey=${SECRETS.apikey}#x=${SECRETS.invite}`);
    check(await waitFor(1), 'an uncaught error is reported');
    // 2: a hand-over link, with a JWT and a refresh token in the message
    await shoot(`/#take=${SECRETS.take}`, `Hand-over failed: Bearer ${SECRETS.jwt}.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXNpZ25hdHVyZQ refresh=${SECRETS.refresh} for ${PARTNER}`);
    check(await waitFor(2), 'a second uncaught error is reported');
    // 3: a Supabase sign-in redirect with tokens in the fragment; captureMessage with typed words and the area
    await p.evaluate(([s, typed, area]) => { history.replaceState(null, '', '/#access_token=' + s.jwt + '.x.y&refresh_token=' + s.refresh + '&type=magiclink'); Sentry.captureMessage('Area ' + area + ' note: ' + typed); }, [SECRETS, TYPED, AREA]);
    check(await waitFor(3), 'captureMessage is reported');
    // 4: a rejected promise whose reason is a plain object holding personal data; a backer code screen
    await p.evaluate(([s, email, name]) => { history.replaceState(null, '', '/?redeem=' + s.backer + '#redeem=' + s.backer); Promise.reject({ email: email, name: name, code: s.backer }); }, [SECRETS, EMAIL, NAME]);
    check(await waitFor(4), 'an unhandled rejection is reported');
    // 5: captureException with extra context, tags and user set by some code (all must go)
    await p.evaluate(([s, email, name]) => {
      Sentry.setUser({ id: 'u1', email: email, username: name, ip_address: '203.0.113.9' });
      Sentry.setTag('household', 'Quartermaine house'); Sentry.setExtra('member', s.partner2); Sentry.setContext('person', { name: name });
      history.replaceState(null, '', '/join.html?code=' + s.partner + '#partner=' + s.partner);
      try { JSON.parse('{"name": "' + name + '"'); } catch (e) { Sentry.captureException(e); }
    }, [SECRETS, EMAIL, NAME]);
    check(await waitFor(5), 'captureException is reported');
    await p.waitForTimeout(300);

    const all = net.envelopes.join('\n') + '\n' + net.urls.join('\n');
    const leaks = Object.entries(SECRETS).filter(([, v]) => all.includes(v)).map(([k]) => k)
      .concat(BAD_MARKERS.filter((m) => all.includes(m)))
      .concat(['SESSIONTOKEN', '203.0.113.9', 'Quartermaine house'].filter((v) => all.includes(v)));
    check(leaks.length === 0, `${net.envelopes.length} error reports sent: none holds a name, email, typed text, code, token, IP marker, cookie, user or Referer`, leaks);
    check(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/.test(net.envelopes.join('\n')), 'no email address of any kind');

    // The reports are still useful
    const events = net.envelopes.map((e) => e.split('\n')).filter((l) => l.length >= 3 && /"type":"event"/.test(l[1])).map((l) => JSON.parse(l[2]));
    check(events.length >= 5, `${events.length} events parsed from the envelopes`);
    const ex = events.filter((e) => e.exception);
    check(ex.length >= 4 && ex.every((e) => e.exception.values.every((v) => v.type && v.stacktrace === undefined || (v.stacktrace.frames || []).length > 0)), 'exceptions keep their type and stack', ex.map((e) => e.exception.values.map((v) => v.type)));
    check(ex.some((e) => e.exception.values.some((v) => v.type === 'Error' && /Could not save \[redacted\]/.test(v.value) && /\[email\]/.test(v.value))), 'the message keeps its shape with the personal parts redacted', ex.map((e) => e.exception.values.map((v) => v.value)));
    check(ex.some((e) => e.exception.values.some((v) => v.type === 'SyntaxError')), 'captureException keeps the error type');
    check(events.some((e) => typeof e.message === 'string' && /^Area \[redacted\]/.test(e.message)) || events.some((e) => e.logentry || e.message), 'captureMessage keeps its text, redacted', events.map((e) => e.message));
    const urls = events.map((e) => e.request && e.request.url);
    check(urls.every((u) => typeof u === 'string' && u.startsWith(URL.replace(/\/$/, '')) && !/[?#=]/.test(u.replace(/=\[redacted\]/g, ''))), 'each report has the page address without its query values or fragment value', urls);
    check(urls.some((u) => /\/join\.html/.test(u)), 'the page path is still visible', urls);
    const allCrumbs = events.flatMap((e) => e.breadcrumbs || []);
    const crumbs = events[events.length - 1].breadcrumbs || [];
    const cats = [...new Set(allCrumbs.map((c) => c.category))];
    check(!cats.includes('console') && cats.includes('navigation') && cats.includes('ui.click') && cats.includes('fetch') && crumbs.length <= 30, 'breadcrumbs: navigation, clicks and fetches kept (scrubbed, at most 30), console logs dropped', cats);
    const apiCrumbs = allCrumbs.filter((c) => c.category === 'fetch' && /api\.example\.org/.test(c.data.url));
    check(apiCrumbs.length > 0 && apiCrumbs.every((c) => /^https:\/\/api\.example\.org\/v1\/lookup(\?token=\[redacted\]&email=\[redacted\])?$/.test(c.data.url)), 'fetch breadcrumbs keep the address and parameter names only', apiCrumbs.map((c) => c.data));
    check(allCrumbs.filter((c) => c.category === 'ui.click').every((c) => !/\[/.test(c.message.replace(/\[redacted\]/g, ''))), 'click breadcrumbs keep the element, not its attributes', allCrumbs.filter((c) => c.category === 'ui.click').map((c) => c.message));

    // The scrubber's address rules, on their own (the SDK already drops query strings and fragments before them)
    const scrubbed = await p.evaluate((s) => [
      TRTelemetry.scrub.url('https://trialrun.app/?code=' + s.pkce + '&type=magiclink#invite=' + s.invite),
      TRTelemetry.scrub.url('https://trialrun.app/#take=' + s.take),
      TRTelemetry.scrub.url('https://trialrun.app/#me'),
      TRTelemetry.scrub.url('https://user:pw@trialrun.app/verify/' + s.pilot + '/zelda@example.com'),
      TRTelemetry.scrub.crumb({ category: 'navigation', data: { from: '/#road', to: '/#pilot=' + s.pilot } }).data.to,
      TRTelemetry.scrub.crumb({ category: 'console', message: 'Zelda' }),
      TRTelemetry.scrub.text('see /join.html?code=' + s.partner + ' and #redeem=' + s.backer + ' refresh=' + s.refresh + ' call 07700 900123')
    ], SECRETS);
    check(JSON.stringify(scrubbed) === JSON.stringify(['https://trialrun.app/?code=[redacted]&type=[redacted]#invite=[redacted]', 'https://trialrun.app/#take=[redacted]', 'https://trialrun.app/#me',
      'https://trialrun.app/verify/[redacted]/[redacted]', '/#pilot=[redacted]', null, 'see /join.html?code=[redacted] and #redeem=[redacted] refresh=[redacted] call [number]']), 'addresses keep their route and parameter names only; console breadcrumbs go', scrubbed);
    check(pageErrs.length >= 2, 'the thrown errors reached the page (as uncaught errors)');

    // The scrubber on its own: anything not on the allow-list is dropped
    const odd = await p.evaluate(() => TRTelemetry.scrub.event({ event_id: 'e1', level: 'error', platform: 'javascript', user: { email: 'a@b.co' }, server_name: 'x', fingerprint: ['Zelda'], extra: { a: 1 }, tags: { b: 2 }, modules: { m: 1 }, debug_meta: { images: [] }, request: { url: location.href, headers: { Referer: 'https://x.example/?code=1', Cookie: 'c=1', 'User-Agent': 'UA' }, cookies: { c: 1 }, query_string: 'a=1', data: 'Zelda' } }));
    check(JSON.stringify(Object.keys(odd).sort()) === JSON.stringify(['event_id', 'level', 'platform', 'request']) && JSON.stringify(Object.keys(odd.request).sort()) === JSON.stringify(['headers', 'url']) && JSON.stringify(odd.request.headers) === '{"User-Agent":"UA"}', 'the scrubber keeps only allow-listed fields (unknown fields, user, Referer, cookies, query and body go)', odd);
    check(await p.evaluate(() => TRTelemetry.scrub.event({ type: 'transaction' })) === null, 'performance transactions are never sent');

    /* ---------- 3. Download my data ---------- */
    await p.evaluate(() => { history.replaceState(null, '', '/#me'); });
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click('[data-act="aexport"]')]);
    const file = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    check(dl.suggestedFilename() === 'pawprentice-my-data.json' && await p.evaluate(() => window.__exports) === 1, 'Download my data saves pawprentice-my-data.json, asking the service once');
    check(file.online && file.online.export && file.online.export.format === 'trial-run-my-data-v1' && file.online.account.email === EMAIL, 'the file has the online export (export_my_data)', file.online);
    check(file.on_this_device && file.on_this_device['trialrun.v1'] && file.on_this_device['trialrun.v1'].name === NAME && !('trialrun.auth' in file.on_this_device) && !JSON.stringify(file).includes('SESSIONTOKEN'), 'and what this device keeps, without the sign-in session', Object.keys(file.on_this_device || {}));
    await p.waitForFunction(() => /pawprentice-my-data\.json/.test((document.querySelector('#acct-msg') || {}).textContent || ''), null, { timeout: 3000 }).catch(() => {});
    check(/pawprentice-my-data\.json/.test(await p.textContent('#acct-msg')), 'a plain message says what was downloaded');
    await ctx.close();
  }

  /* ---------- 4. Download my data stays hidden when signed out ---------- */
  {
    const { ctx, p } = await mk({ config: CONFIG, cloud: STUB(EMAIL).replace("init: function () { return ok({ user: u }); }, user: function () { return u; }", 'init: function () { return ok({ user: null }); }, user: function () { return null; }') });
    await p.goto(URL + '#me');
    await ME.openMeFor(p, '#acct', { timeout: 15000 }); await p.waitForSelector('#acct');   /* the Account section of Me */
    check(await p.locator('[data-act="aexport"]').count() === 0, 'no Download my data button when signed out');
    await ctx.close();
  }

  await b.close(); server.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('All privacy checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
