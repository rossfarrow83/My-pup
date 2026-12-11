/* Release tooling in the browser: remote switches (www/flags.json, core/remote-flags.js) and the version in Me.
   Checks: the shipped flags.json changes nothing; a remote file is fetched past the caches in the background and applied
   at the next start; unsafe or unprepared switches are refused; a kill switch turns a feature off; a missing, broken or
   slow file never delays start-up and keeps the last good copy; nothing is fetched with remoteFlagsUrl empty; the
   version under Me is package.json's; the staging copy starts under /staging/ with its own flags and caches.
   Run with: NODE_PATH=$(npm root -g) node tests/release.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const web = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const CONFIG = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const PKG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

(async () => {
  await new Promise((r) => web.listen(0, r));
  const URL = 'http://localhost:' + web.address().port + '/';
  const b = await chromium.launch();
  const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); else console.log('ok', m); };

  /* One phone. remote: what flags.json answers (an object, a status number, or "hang"). more: config.js additions. */
  const phone = async (more) => {
    const ctx = await b.newContext({ viewport: { width: 400, height: 820 } });
    const state = { remote: null, asked: [] };
    await ctx.route('**/flags.json*', async (r) => {
      state.asked.push(r.request().url());
      const v = state.remote;
      if (v === null) return r.continue();
      if (v === 'hang') return;   // never answers
      if (typeof v === 'number') return r.fulfill({ status: v, body: '' });
      if (typeof v === 'string') return r.fulfill({ status: 200, contentType: 'application/json', body: v });
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(v) });
    });
    if (more) await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG + `\n(function (c, m) { var f = m.flags; delete m.flags; Object.assign(c, m); if (f) Object.assign(c.flags, f); })(window.TR_CONFIG, ${JSON.stringify(more)});` }));
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/fonts|ERR_|net::|Failed to load|Service Worker/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    return { p, state, ctx };
  };
  const refreshed = (p) => p.evaluate(() => TR.REMOTE_REFRESH);
  const flags = (p) => p.evaluate(() => ({ remote: TR.REMOTE_FLAGS, pilot: TR.FLAGS.pilot, insurer: TR.FLAGS.insurer, payments: TR.FLAGS.payments, emails: TR.FLAGS.emails, aiConsent: TR.FLAGS.aiConsent, locales: TR.FLAGS.locales }));

  /* 1. The shipped config and flags.json: fetched in the background, past the caches; nothing switched. */
  {
    const { p, state, ctx } = await phone();
    await p.goto(URL);
    const r = await refreshed(p);
    check(r.ok && r.kept, 'the shipped flags.json is fetched and kept', r);
    check(state.asked.length === 1 && /\/flags\.json\?t=\d+$/.test(state.asked[0]), 'the request has a cache-busting query string', state.asked);
    await p.reload();
    const f = await flags(p);
    check(f.remote.source === 'cache' && Object.keys(f.remote.applied).length === 0 && f.remote.refused.length === 0, 'the shipped flags.json switches nothing', f.remote);
    await p.evaluate(() => go('me'));
    const ver = (await p.locator('#app-version').innerText()).trim();
    check(ver === 'Version ' + PKG.version, 'Me shows the version from package.json', ver);
    await ctx.close();
  }

  /* 2. A remote file: applied at the next start, within the allow-list. */
  {
    const { p, state, ctx } = await phone();
    state.remote = { flags: { pilot: true, insurer: true, meetups: true, payments: true, aiConsent: false, brandNew: true, locales: ['en', 'fr'] } };
    await p.goto(URL);
    let f = await flags(p);
    check(f.remote.source === 'none' && f.pilot === false, 'the first start does not wait for the file: built-in flags', f);
    await refreshed(p);
    await p.reload();
    f = await flags(p);
    check(f.remote.source === 'cache' && f.pilot === true && f.remote.applied.pilot === true, 'the next start applies the file: pilot switched on remotely', f.remote);
    check(await p.evaluate(() => TR.pilotOn()), 'the pilot kit really is on (pilotOn reads the remote switch)');
    const why = Object.fromEntries(f.remote.refused.map((x) => [x.flag, x.why]));
    check(f.insurer === false && why.insurer === 'on_not_allowed' && why.meetups === 'on_not_allowed', 'insurer and meet-ups can never be switched on remotely', why);
    check(f.payments === false && why.payments === 'needs_config', 'payments is not switched on without paymentsUrl and accounts', why);
    check(f.aiConsent === false && why.aiConsent === undefined, 'aiConsent off in the file is not a change when it is already off');
    check(why.brandNew === 'not_switchable' && why.locales === 'not_offered' && f.locales.join() === 'en', 'unknown flags and extra languages are refused', why);

    /* 3. A missing, broken or slow file: start-up is not held up, and the last good copy stays. */
    const WHY = { 404: 'status', 500: 'status', 'not json': 'invalid', '[1,2]': 'invalid', hang: 'timeout' };
    for (const bad of [404, 500, 'not json', '[1,2]', 'hang']) {
      state.remote = bad;
      const t0 = Date.now(); await p.reload(); const ms = Date.now() - t0;
      const r = await refreshed(p);
      f = await flags(p);
      check(f.pilot === true && f.remote.source === 'cache' && !r.ok && r.why === WHY[bad] && ms < 8000, `flags.json ${JSON.stringify(bad)}: the app starts at once and keeps the last good copy (${r.why})`, { ms, r });
    }
    /* An expired file clears the copy: back to the built-in flags at the next start. */
    state.remote = { flags: { pilot: true }, expires: '2020-01-01' };
    await p.reload(); await refreshed(p); await p.reload();
    f = await flags(p);
    check(f.pilot === false && f.remote.source === 'none', 'a file past its expires date clears the switches', f.remote);
    await ctx.close();
  }

  /* 4. A kill switch: payments on in config.js (with its Worker), switched off remotely. aiConsent cannot be. */
  {
    const { p, state, ctx } = await phone({ paymentsUrl: 'https://pay.invalid', supabaseUrl: 'https://x.invalid', supabaseAnonKey: 'anon', flags: { payments: true, aiConsent: true } });
    state.remote = { flags: { payments: false, aiConsent: false } };
    await p.goto(URL);
    check((await flags(p)).payments === true, 'payments on from config.js');
    await refreshed(p); await p.reload();
    const f = await flags(p);
    check(f.payments === false && f.aiConsent === true && f.remote.refused.some((x) => x.flag === 'aiConsent' && x.why === 'off_not_allowed'), 'the remote file switches payments off, never the AI consent', f);
    check(await p.locator('#paywall, [data-act="buy"]').count() === 0, 'no paywall once payments is switched off');
    await ctx.close();
  }

  /* 5. remoteFlagsUrl empty: nothing is fetched. */
  {
    const { p, state, ctx } = await phone({ remoteFlagsUrl: '' });
    await p.goto(URL);
    const r = await refreshed(p);
    await p.waitForTimeout(300);
    check(r.why === 'off' && state.asked.length === 0, 'with remoteFlagsUrl empty, flags.json is never requested', { r, asked: state.asked });
    await ctx.close();
  }

  /* 6. The service worker leaves flags.json to the network. */
  {
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    check(/\\\/flags\\\.json\$\/\.test\(url\.pathname\)\) return;/.test(sw) && !/"flags\.json"/.test(/const SHELL = (\[.*\]);/.exec(sw)[1]), 'sw.js never caches or pre-caches flags.json');
  }

  /* 7. The staging copy (scripts/stage.mjs) under /staging/ beside the live site: starts, labelled, staging flags on,
     its own offline caches, and the live app's caches left alone. */
  {
    const os = require('os'), { execFileSync } = require('child_process');
    const site = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-site-'));
    fs.cpSync(ROOT, site, { recursive: true });
    execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts/stage.mjs'), '--out', path.join(site, 'staging'), '--label', 'test'], { stdio: 'pipe' });
    const srv = http.createServer((req, res) => {
      const f = path.join(site, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
      if (!f.startsWith(site) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
    });
    await new Promise((r) => srv.listen(0, r));
    const base = 'http://localhost:' + srv.address().port + '/';
    const ctx = await b.newContext({ viewport: { width: 400, height: 820 } });
    const live = await ctx.newPage(); require('./lib/ready')(live);
    live.on('pageerror', (e) => errs.push('PAGEERR live ' + e.message));
    await live.goto(base);
    await live.evaluate(() => navigator.serviceWorker.ready);
    await live.waitForFunction(() => caches.keys().then((k) => k.some((x) => /^trialrun-shell-/.test(x))), null, { timeout: 15000 });
    const p = await ctx.newPage(); require('./lib/ready')(p);
    p.on('pageerror', (e) => errs.push('PAGEERR staging ' + e.message));
    await p.goto(base + 'staging/');
    const f = await p.evaluate(() => ({ pilot: TR.FLAGS.pilot, reviewMode: TR.FLAGS.reviewMode, locales: TR.FLAGS.locales }));
    check(f.pilot && f.reviewMode && f.locales.length === 3, 'staging starts under /staging/ with its staging flags', f);
    check(/^Staging · v\d+\.\d+\.\d+ · test$/.test(await p.locator('#staging-label').innerText()), 'staging is labelled with its version');
    check(await live.locator('#staging-label').count() === 0 && (await live.evaluate(() => TR.FLAGS.pilot)) === false, 'the live site has no label and its own flags');
    await p.waitForFunction(() => caches.keys().then((k) => k.some((x) => /^trialrun-staging-shell-/.test(x))), null, { timeout: 15000 }).catch(() => {});
    const reg = await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope).find((s) => /\/staging\/$/.test(s)));
    const keys = await p.evaluate(() => caches.keys());
    check(/\/staging\/$/.test(reg || '') && keys.some((k) => /^trialrun-staging-shell-/.test(k)) && keys.some((k) => /^trialrun-shell-/.test(k)), 'staging has its own service worker and caches, and the live app keeps its own', { reg, keys });
    await ctx.close(); srv.close(); fs.rmSync(site, { recursive: true, force: true });
  }

  await b.close(); web.close();
  console.log('errors', JSON.stringify(errs, null, 1));
  process.exit(errs.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
