/* The demo build (docs/demo.md): npm run demo, the app with every flag on, sample data and no real services.
   1. Without a browser: the build writes dist/demo/ and leaves www/ exactly as it was (every file's hash); www/ holds
      no stand-in or demo code; every flag in core/flags.js DEFAULTS is on in the demo's config.js; every page has the
      strict policy (connect-src 'self', no outside address), noindex and the banner's script; robots.txt keeps
      everything out; no secret-looking key; the banner's wording is in en, de and cy; publishing is off by default
      (config.js demo.publish false, and the Pages workflow's step builds nothing then); demo:zip writes the zip with
      its README, serve.mjs and the site, and serve.mjs serves it.
   2. The tour, in English at 390 and 1280 px and in German at 390 px: every stop of the presenter panel (the first run,
      the realistic puppy game mid-day, a lesson card, a draft lesson clip playing, the theory test, the certificate, Me
      in sections, the pilot's entry survey, shared households (sharing a live trial with them, a rota change), the
      companion, meet-ups, expert Q&A, the adult rescue dog, an older dog's grey muzzle, the game open in another tab
      (simulated: Play here instead takes it back), large text at 24 px (emulated: the action bar folded), a busy AI
      helper said plainly (simulated), a partner's cohort, a council's dashboard, admin insights, the Pilot tab's
      Trends with the sample groups, the Retention tab, a topic guide page and the guides index), opened from the
      banner. On every screen: the banner is there, in the chosen language, and in the page's flow above the app (it
      covers nothing, also at 320 px); no request leaves the demo's own origin (every request is recorded); no console
      error and no uncaught error; every call the app makes has a sample answer; axe (WCAG 2.2 AA, the allow-list in
      tests/lib/a11y-rules.js) finds nothing, the open panel included. The language switch reloads in German; Reset
      demo clears what the demo saved and goes back to the first run, keeping the language; storage is kept under the
      demo's own prefix.
   3. The shipped app (www/) in normal use loads no stand-in or demo code: no demo-kit file is fetched, no TRStandIns,
      no TR_DEMO, no banner.
   Run with: NODE_PATH=$(npm root -g) node tests/demo.js */
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), vm = require('vm'), os = require('os');
const { spawnSync, spawn } = require('child_process');
const SI = require('./lib/standins');
const { until } = require('./lib/until');
const { TAGS, falsePositive } = require('./lib/a11y-rules');
const REPO = path.join(__dirname, '..'), WWW = path.join(REPO, 'www'), DEMO = path.join(REPO, 'dist', 'demo');
const STRINGS = JSON.parse(fs.readFileSync(path.join(REPO, 'scripts', 'demo', 'strings.json'), 'utf8'));
const HOOKED = !!process.env.A11Y_OUT;
const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 900) : '')); else console.log('ok', m); };

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.vtt': 'text/vtt', '.txt': 'text/plain' };
const serve = (root) => http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const listen = (srv) => new Promise((res, rej) => { srv.once('error', rej); srv.listen(0, 'localhost', () => res(`http://localhost:${srv.address().port}/`)); });
const files = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort();
const hashTree = (dir) => { const h = crypto.createHash('sha256'); for (const f of files(dir)) h.update(f + '\0').update(fs.readFileSync(path.join(dir, f))); return h.digest('hex'); };
const node = (args) => spawnSync(process.execPath, args, { cwd: REPO, encoding: 'utf8' });

/* ---------- 1. Without a browser ---------- */
function staticChecks() {
  const before = hashTree(WWW);
  const r = node(['scripts/demo.mjs']);
  check(r.status === 0 && fs.existsSync(path.join(DEMO, 'index.html')), 'npm run demo builds dist/demo/', (r.stderr || r.stdout).slice(-600));
  check(hashTree(WWW) === before, 'the demo build leaves www/ exactly as it was (every file hashed before and after)');

  /* www/ holds none of the demo's code, and nothing there names it. */
  const inWww = files(WWW).filter((f) => /\.(js|html|json|css)$/.test(f) && /TRStandIns|TRDemoSample|TR_DEMO|demo-kit|window\.__cloud/.test(fs.readFileSync(path.join(WWW, f), 'utf8')));
  check(!inWww.length, 'www/ holds no stand-in or demo code (TRStandIns, the sample data, TR_DEMO, demo-kit, the stand-in TRCloud)', inWww);

  /* Every flag on, derived from flags.js DEFAULTS. */
  const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(DEMO, 'config.js'), 'utf8'), ctx);
  const cfg = ctx.window.TR_CONFIG, defaults = SI.flagDefaults();
  const off = Object.keys(defaults).filter((k) => (typeof defaults[k] === 'boolean' ? cfg.flags[k] !== true : !Array.isArray(cfg.flags[k])));
  check(!off.length && ['en', 'de', 'cy'].every((l) => cfg.flags.locales.includes(l)), `every flag in flags.js DEFAULTS is on in the demo (${Object.keys(defaults).length} flags, en, de and cy)`, off);
  check(ctx.window.TR_DEMO === true && cfg.remoteFlagsUrl === '' && !cfg.posthogKey && !cfg.sentryDsn && !fs.existsSync(path.join(DEMO, 'flags.json')), 'the demo fetches no remote switches and has no analytics or error reporting keys');
  const services = ['supabaseUrl', 'paymentsUrl', 'emailUrl', 'insurerUrl', 'askUrl', 'cspReportUrl', 'pushUrl'].filter((k) => cfg[k] && !/^https:\/\/([\w-]+\.example\.test|proj\.supabase\.co)(\/|$)/.test(cfg[k]));
  check(!services.length, 'every service address in the demo is a stand-in (example.test, the Supabase stand-in host), answered in the page', services);
  check(fs.readFileSync(path.join(DEMO, 'js', 'cloud.js'), 'utf8').includes('window.__cloud') && !fs.existsSync(path.join(DEMO, 'vendor', 'supabase.js')), 'the demo\'s accounts client is the stand-in, without the Supabase library');
  check(fs.readFileSync(path.join(DEMO, 'demo-kit', 'standins.js'), 'utf8') === fs.readFileSync(path.join(REPO, 'tests', 'lib', 'standin-answers.js'), 'utf8'), 'the demo answers with the same stand-ins file as tests/all-flags.js (tests/lib/standin-answers.js), not a copy that can drift');

  /* Every page: the policy, noindex, the banner. */
  const pages = files(DEMO).filter((f) => f.endsWith('.html'));
  const bad = [];
  for (const f of pages) {
    const html = fs.readFileSync(path.join(DEMO, f), 'utf8');
    const pol = (/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html) || [])[1] || '';
    if (!/(^|; )connect-src 'self'(;|$)/.test(pol) || /https?:|wss?:|\*/.test(pol) || !/default-src 'self'/.test(pol)) bad.push(f + ': policy ' + pol.slice(0, 80));
    if (!/<meta name="robots" content="noindex, nofollow">/.test(html)) bad.push(f + ': not noindex');
    if (!/demo-kit\/net\.js/.test(html) || !/demo-kit\/demo\.js/.test(html)) bad.push(f + ': no demo scripts');
    const firstOther = html.search(/<script[^>]+src="(?!(\.\.\/)*demo-kit\/)/), firstInline = html.search(/<script>/);
    if ([firstOther, firstInline].some((i) => i >= 0 && i < html.indexOf('demo-kit/net.js'))) bad.push(f + ': a script runs before the demo\'s network');
  }
  check(pages.length > 15 && !bad.length, `every one of the ${pages.length} pages has the strict policy (connect-src 'self'), noindex and the banner, with the demo's network loaded first`, bad.slice(0, 8));
  check(/Disallow: \/\s*$/.test(fs.readFileSync(path.join(DEMO, 'robots.txt'), 'utf8')), 'robots.txt keeps search engines out of the demo');
  check(!/addEventListener\("fetch"/.test(fs.readFileSync(path.join(DEMO, 'sw.js'), 'utf8')), 'the demo\'s service worker caches and answers nothing');
  const SECRET = /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{8,}|\bphc_[0-9A-Za-z]{20,}|\bsk-ant-|\beyJ[\w-]{10,}\.eyJ|-----BEGIN [A-Z ]*PRIVATE KEY/;
  const keys = files(DEMO).filter((f) => /\.(js|json|html)$/.test(f) && SECRET.test(fs.readFileSync(path.join(DEMO, f), 'utf8')));
  check(!keys.length, 'no secret-looking key anywhere in the demo', keys);

  /* Wording: the banner in the three languages, German and Welsh translated (drafts). */
  const en = Object.keys(STRINGS.en);
  check(['de', 'cy'].every((l) => en.every((k) => STRINGS[l][k]) && STRINGS[l].banner !== STRINGS.en.banner) && STRINGS.en.banner === 'Demo with sample data. Draft content, not yet reviewed by a vet. Nothing you enter is sent anywhere.',
    'the banner and the panel have their wording in English, German and Welsh');

  /* Publishing: off by default. */
  const live = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(WWW, 'config.js'), 'utf8'), live);
  check(live.window.TR_CONFIG.demo && live.window.TR_CONFIG.demo.publish === false, 'www/config.js has demo: { publish: false } by default');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-demo-'));
  const pub = node(['scripts/demo.mjs', '--out', path.join(tmp, 'demo'), '--if-published']);
  check(pub.status === 0 && !fs.existsSync(path.join(tmp, 'demo')), 'with publish off, the Pages workflow\'s demo step builds nothing', pub.stdout);
  const wf = fs.readFileSync(path.join(REPO, '.github', 'workflows', 'pages.yml'), 'utf8');
  check(/node scripts\/demo\.mjs --out _site\/demo --if-published/.test(wf), 'the Pages workflow publishes the demo at /demo/ only through --if-published');

  /* The zip: the folder, a README and the Node-only server. */
  const z = node(['scripts/demo.mjs', '--zip']);
  const ZIP = path.join(REPO, 'dist', 'pawprentice-demo.zip');
  check(z.status === 0 && fs.existsSync(ZIP), 'npm run demo:zip writes dist/pawprentice-demo.zip', (z.stderr || '').slice(-300));
  const names = zipNames(fs.readFileSync(ZIP));
  check(['pawprentice-demo/README.txt', 'pawprentice-demo/serve.mjs', 'pawprentice-demo/site/index.html', 'pawprentice-demo/site/demo-kit/net.js', 'pawprentice-demo/site/partners/index.html', 'pawprentice-demo/site/admin/index.html'].every((n) => names.includes(n)) &&
    names.filter((n) => n.startsWith('pawprentice-demo/site/')).length === files(DEMO).length, `the zip holds the README, serve.mjs and the whole site (${names.length} files, ${(fs.statSync(ZIP).size / 1048576).toFixed(1)} MB)`);
  const readme = fs.readFileSync(path.join(REPO, 'scripts', 'demo', 'README.txt'), 'utf8');
  check(/node serve\.mjs/.test(readme) && /localhost:8080/.test(readme), 'the README says how to open it with one line and nothing but Node');
  fs.rmSync(tmp, { recursive: true, force: true });
  return names.length;
}
/* The file names in a zip's central directory. */
function zipNames(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const n = buf.readUInt16LE(end + 10); let at = buf.readUInt32LE(end + 16); const out = [];
  for (let i = 0; i < n; i++) { const len = buf.readUInt16LE(at + 28), extra = buf.readUInt16LE(at + 30), comment = buf.readUInt16LE(at + 32); out.push(buf.toString('utf8', at + 46, at + 46 + len)); at += 46 + len + extra + comment; }
  return out;
}

/* serve.mjs, as the README runs it, next to a site/ folder. */
async function serveMjs() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-demo-serve-'));
  fs.copyFileSync(path.join(REPO, 'scripts', 'demo', 'serve.mjs'), path.join(tmp, 'serve.mjs'));
  fs.symlinkSync(DEMO, path.join(tmp, 'site'));
  let ok = false, text = '';
  for (let attempt = 0; attempt < 3 && !ok; attempt++) {
    const port = 20000 + Math.floor(Math.random() * 20000);
    const child = spawn(process.execPath, [path.join(tmp, 'serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
    for (let i = 0; i < 40 && !/localhost|EADDRINUSE|in use/.test(out); i++) await new Promise((r) => setTimeout(r, 100));
    if (/in use/.test(out)) { child.kill(); continue; }
    try { const r = await fetch(`http://localhost:${port}/`); text = await r.text(); ok = r.ok && /demo-kit\/demo\.js/.test(text); const r2 = await fetch(`http://localhost:${port}/../../etc/passwd`); ok = ok && r2.status !== 200; } catch (e) { text = String(e); }
    child.kill();
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  check(ok, 'serve.mjs (in the zip) serves the demo with nothing but Node', text.slice(0, 200));
}

/* ---------- 2. The tour ---------- */
const report = { axe: new Map(), seen: new Set(), screens: 0, requests: 0 };
async function axe(p, label) {
  const sig = await p.evaluate(() => { const s = location.pathname + '|' + document.documentElement.className + '|' + document.body.innerHTML.replace(/\d+/g, '#'); let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; });
  if (report.seen.has(sig)) return; report.seen.add(sig);
  let timer;
  const r = await Promise.race([new AxeBuilder({ page: p }).withTags(TAGS).setLegacyMode(true).analyze(), new Promise((res) => { timer = setTimeout(() => res(null), 30000); })]);
  clearTimeout(timer);
  if (!r) { errs.push(`FAIL ${label}: axe did not finish`); return; }
  for (const v of r.violations) for (const n of v.nodes) {
    if (await falsePositive(p, v.id, n)) continue;
    const k = v.id + ' ' + n.target.join(' ');
    if (!report.axe.has(k)) report.axe.set(k, { id: v.id, html: n.html.slice(0, 160), msg: (n.failureSummary || '').split('\n').slice(1, 2).join(' ').slice(0, 200), where: [] });
    report.axe.get(k).where.push(label);
  }
}

async function open(b, URL, { width }, combo) {
  const ctx = await b.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, locale: 'en-GB', timezoneId: 'Europe/London', reducedMotion: HOOKED ? 'reduce' : 'no-preference' });
  const info = { combo, where: 'start', outside: [], all: 0 };
  const origin = new globalThis.URL(URL).origin;
  /* Every request any page or worker of the context makes: anything not to the demo's own origin is a failure. */
  ctx.on('request', (r) => { info.all++; report.requests++; const u = r.url(); if (!u.startsWith(origin + '/') && !/^(data|blob):/.test(u)) info.outside.push(`${info.where}: ${r.method()} ${u}`); });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`FAIL ${combo} ${info.where}: uncaught ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /^Demo:/.test(m.text()))) errs.push(`FAIL ${combo} ${info.where}: console ${m.type()} ${m.text().slice(0, 300)}`); });
  p.on('response', (res) => { if (res.status() >= 400) errs.push(`FAIL ${combo} ${info.where}: ${res.status()} for ${res.url()}`); });
  return { ctx, p, info };
}
const ready = (p) => p.waitForFunction(() => !document.getElementById('app') || (window.TR && window.TR.ready === true), null, { timeout: 30000 }).catch(() => {});

/* The banner on this screen: there, in the language, readable, in the page's flow above everything else. */
async function banner(p, info, lang) {
  const b = await p.evaluate(() => {
    const el = document.getElementById('demo-banner'); if (!el) return null;
    const r = el.getBoundingClientRect(), text = el.querySelector('.demo-text');
    const app = document.getElementById('app');
    /* What comes after it in the page's flow (not a skip link or anything else taken out of the flow). */
    const next = app || [...document.body.children].slice(1).find((c) => c !== el && !/absolute|fixed/.test(getComputedStyle(c).position) && c.getBoundingClientRect().height > 0);
    /* Nothing that can be used sits under the banner: no control whose centre point is on screen (not scrolled out of
       its own scrolling box, such as the app's screen) is behind the banner. */
    const clipped = (c, x, y) => { for (let a = c.parentElement; a && a !== document.body; a = a.parentElement) { const s = getComputedStyle(a); if (/(auto|scroll|hidden)/.test(s.overflowY)) { const b = a.getBoundingClientRect(); if (y < b.top || y > b.bottom || x < b.left || x > b.right) return true; } } return false; };
    const covered = [...document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((c) => !el.contains(c) && c.offsetParent)
      .filter((c) => { const q = c.getBoundingClientRect(); const x = q.left + q.width / 2, y = q.top + q.height / 2; return q.width && y >= r.top && y < r.bottom && x >= r.left && x <= r.right && !clipped(c, x, y) && el.contains(document.elementFromPoint(x, y)); })
      .map((c) => c.outerHTML.slice(0, 80));
    /* In the page's coordinates (scrollY is 0 on the app page, which scrolls inside its own screen): a stop on a page
       that scrolls as a whole (Pilot trends) is scrolled down, and the banner, first in the page (checked below), sticks to the top over it. */
    return { text: text && text.textContent, lang: el.getAttribute('lang'), first: document.body.firstElementChild === el, bottom: (scrollY ? 0 : r.top) + r.height, top: r.top, nextTop: next ? next.getBoundingClientRect().top + scrollY : 0, covered,
      visible: r.height > 0 && getComputedStyle(el).visibility !== 'hidden', fixedish: app ? true : getComputedStyle(el).position === 'sticky' };
  });
  const where = `${info.combo} ${info.where}`;
  if (!b) { errs.push(`FAIL ${where}: no demo banner`); return; }
  if (b.text !== STRINGS[lang].banner || b.lang !== lang) errs.push(`FAIL ${where}: the banner says ${JSON.stringify(b.text)} (${b.lang}), not the ${lang} wording`);
  if (!b.visible || !b.first || b.top > 0.5 || !b.fixedish) errs.push(`FAIL ${where}: the banner is not at the top of the page (${JSON.stringify(b)})`);
  if (b.nextTop < b.bottom - 0.5) errs.push(`FAIL ${where}: the page starts under the banner (${b.nextTop} < ${b.bottom})`);
  if (b.covered.length) errs.push(`FAIL ${where}: the banner covers ${b.covered.join(', ')}`);
}

async function stop(p, info, id, lang) {
  info.where = id;
  const label = `${info.combo} ${id}`;
  await p.click('#demo-tour-btn');
  await p.waitForSelector('#demo-panel:not([hidden])');
  await p.click(`#demo-panel [data-demo-stop="${id}"]`);
  const ok = await p.waitForFunction((id) => document.documentElement.getAttribute('data-demo-stop') === id, id, { timeout: 45000 }).then(() => true).catch(() => false);
  await ready(p);
  await p.waitForTimeout(700);
  report.screens++;
  const st = await p.evaluate(() => ({ url: location.pathname, view: window.TR && TR.S ? TR.S.view : null, h1: [...document.querySelectorAll('h1')].filter((h) => h.offsetParent || h.getClientRects().length).map((h) => h.textContent.trim().slice(0, 60)),
    unanswered: window.TRDemoLog ? TRDemoLog.unanswered.slice() : ['no TRDemoLog'], busy: document.documentElement.getAttribute('data-demo-busy') }));
  if (!ok) errs.push(`FAIL ${label}: the stop did not finish setting up (${JSON.stringify(st)})`);
  if (st.unanswered.length) errs.push(`FAIL ${label}: no sample answer for ${st.unanswered.join(', ')}`);
  await banner(p, info, lang);
  await axe(p, label);
  return st;
}

/* What each stop must show. */
const EXPECT = {
  first: (s) => s.view === 'track',
  sim: (s, p) => s.view === 'trial' && p.evaluate(() => !!document.querySelector('#sim-bar [data-sim-act]') && TR.sim().getView({}).clock.minuteOfDay >= 12 * 60),
  lesson: (s, p) => s.view === 'learn' && p.evaluate(() => TR.S.learn.open === 1 || TR.S.learn.open === '1'),
  /* the draft lesson clip playing on lesson 1's first card, with its draft badge; German and Welsh have no clips (no
     English fallback for drafts, docs/lesson-clips.md), so there the lesson is open without one */
  clip: (s, p) => s.view === 'learn' && p.evaluate(() => {
    const v = document.querySelector('#view .lclip video'), en = document.documentElement.lang.split('-')[0] === 'en';
    return en ? !!v && !v.error && !!document.querySelector('#view .lclip-badge') && v.currentSrc.endsWith('/video/lessons/puppy/lesson-1/clip.mp4') : !document.querySelector('#view .lclip');
  }),
  theory: (s, p) => s.view === 'test' && p.evaluate(() => TR.S.test.mc.status === 'run' && !!document.querySelector('#view [data-tq]')),
  certificate: (s, p) => s.view === 'pass' && p.evaluate(() => !!document.querySelector('#view .cert')),
  /* Me in sections, the first open; the sample learner is in the sample pilot group (the pilot card names it) */
  me: (s, p) => s.view === 'me' && p.evaluate(() => !!document.querySelector('#view #me-toc') && document.querySelectorAll('#view .me-sec').length >= 4 &&
    document.querySelector('#view .me-sec-btn').getAttribute('aria-expanded') === 'true' && /Sampleton rescue group \(sample\)/.test((document.querySelector('#me-pilot') || {}).textContent || '') && !!document.querySelector('#me-psv')),
  /* the pilot's entry survey open at its first question (after the certificate stop the Road offers the exit survey,
     so the stop opens the entry survey from Me) */
  psurvey: (s, p) => s.view === 'psurvey' && p.evaluate(() => { const f = document.getElementById('psv-form'); return !!f && f.dataset.q === 'S1' && !!document.getElementById('q-now'); }),
  /* the demo's live connection is up (demo-kit/net.js TRDemoCloud), not stuck "connecting" until the app gives up */
  household: (s, p) => s.view === 'trial' && p.evaluate(() => !!document.querySelector('#lh-panel') && TR.RT.status === 'live'),
  companion: (s) => s.view === 'companion',
  meetups: (s, p) => s.view === 'local' && p.evaluate(() => document.querySelectorAll('#meetups .meetup').length >= 2),
  qa: (s, p) => s.view === 'qa' && p.evaluate(() => document.querySelectorAll('#view .qa-list > li').length >= 2),
  /* the rescue course (its page load), the dog tab's room with the adult dog, not the puppy and not the older dog */
  rescue: (s, p) => s.view === 'trial' && p.evaluate(() => { const d = document.querySelector('#view svg.pr-adult'); return TR.rescueMode === true && !!d && !d.classList.contains('pr-senior') && /adult|Rex/.test(d.getAttribute('aria-label') || document.querySelector('#view').innerText); }),
  /* Me in the rescue course: "Grey muzzle (an older dog)" pressed, kept, and the looks drawn as the older dog */
  older: (s, p) => s.view === 'me' && p.evaluate(() => { const b = document.querySelector('[data-act="a2grey"]'), r = b && b.getBoundingClientRect(), v = document.getElementById('view').getBoundingClientRect();
    return TR.rescueMode === true && TR.S.pup.greyMuzzle === true && !!b && b.getAttribute('aria-pressed') === 'true' && r.top >= v.top && r.bottom <= v.bottom + 1 && document.querySelectorAll('#view svg.pr-senior').length >= 2; }),
  /* the puppy game under way, the made-up other tab holding it: the message and Play here instead (pressed further down) */
  tabs: (s, p) => s.view === 'trial' && p.evaluate(() => !!document.querySelector('#view .rb-simtab [data-act="simhere"]') && !document.querySelector('#sim-bar') && JSON.parse(localStorage.getItem('trialrun.simtab.v1') || '{}').tab === 'demo-other-tab'),
  /* large text, emulated at a 24 px default: the root's text 1.5 times as large, the puppy game's action bar folded
     (one row and More) and at most about a quarter of the screen */
  bigtext: (s, p) => s.view === 'trial' && p.evaluate(() => { const bar = document.getElementById('sim-bar');
    /* the game's clock runs on: on a slow machine the bar can be a moment's or a walk's by now, with no More to fold
       into. Judge the bar that is showing: folded wherever it has a More, and never over about a quarter. */
    /* (a busy puppy leaves only More in the row, with nothing to fold: judged by size then) */
    const acts = bar ? bar.querySelectorAll('.sim-acts [data-sim-act]').length : 0, more = !!bar && !!bar.querySelector('[data-sim-act="more"]');
    return document.documentElement.classList.contains('demo-bigtext') && parseFloat(getComputedStyle(document.documentElement).fontSize) === 24 && !!bar && (!more || acts <= 2 || !!bar.querySelector('.sim-acts.folded [data-sim-act="more"]')) && bar.getBoundingClientRect().height <= innerHeight * 0.27; }),
  /* the AI helper's busy answer (503, code busy) shown in the app's own wording, in the app's language */
  askerror: (s, p) => s.view === 'learn' && p.evaluate(() => { const a = document.querySelector('#ask-box .alert'); return !!a && a.innerText.trim() === TR.t('ask.err_busy'); }),
  cohort: (s, p) => /\/partners\/$/.test(s.url) && p.evaluate(() => !!document.querySelector('.ptabs .tab[data-tab="cohort"][aria-current="page"]') && /18/.test(document.querySelector('main').innerText)),
  council: (s, p) => /\/partners\/$/.test(s.url) && p.evaluate(() => !!document.querySelector('.ptabs .tab[data-tab="area"][aria-current="page"]')),
  insights: (s, p) => /\/admin\/$/.test(s.url) && p.evaluate(() => !!document.querySelector('.anav .tab[data-tab="insights"][aria-current="page"]')),
  /* the Pilot tab with the two sample groups' counts (not zeros), their weekly snapshots in Trends (five saved weeks
     and "Now" for each group and all groups) and the survey counts; Trends scrolled to, below the banner */
  pilottrends: (s, p) => /\/admin\/$/.test(s.url) && p.evaluate(() => {
    const txt = (id) => ((document.getElementById(id) || {}).innerText || '');
    const rows = [...document.querySelectorAll('#pi-trends table[id$="-table"] tbody tr')].length, top = document.getElementById('pi-trends').getBoundingClientRect().top;
    return !!document.querySelector('.anav .tab[data-tab="pilot"][aria-current="page"]') && /Sampleton rescue group \(sample\)/.test(txt('pi-cohorts')) && /Example vets group \(sample\)/.test(txt('pi-cohorts')) &&
      /\b13\b/.test(txt('pi-cohorts')) && rows >= 6 * 2 + 5 && !!document.getElementById('pi-tr-return') && /^17/.test(txt('pi-sv-entry')) &&
      top >= document.getElementById('demo-banner').getBoundingClientRect().bottom && top < innerHeight / 2;
  }),
  retention: (s, p) => /\/admin\/$/.test(s.url) && p.evaluate(() => !!document.querySelector('.anav .tab[data-tab="retention"][aria-current="page"]') && !!document.getElementById('rt-state') && !!document.getElementById('rt-items')),
  /* the demo's copy of a topic guide (www/guides/, still noindex), in the demo's language; in English with the lesson's
     draft clip */
  guide: (s, p) => p.evaluate(() => { const l = document.documentElement.lang.split('-')[0], en = l === 'en';
    return location.pathname.endsWith('/guides/' + (en ? '' : l + '/') + 'how-to-toilet-train-a-puppy.html') && !!document.querySelector('h1') && /noindex/.test(document.querySelector('meta[name="robots"]').content) && (!en || !!document.querySelector('video')); }),
  guides: (s, p) => p.evaluate(() => { const l = document.documentElement.lang.split('-')[0];
    return /\/guides\/((de|cy)\/)?(index\.html)?$/.test(location.pathname) && (l === 'en' ? !/\/(de|cy)\//.test(location.pathname) : location.pathname.includes('/' + l + '/')) && !!document.querySelector('a[href="how-to-toilet-train-a-puppy.html"]') && document.querySelectorAll('a[href$=".html"]:not([href*="/"])').length >= 13; })
};

async function tour(b, URL, o) {
  const combo = `${o.width}px ${o.lang}`;
  const { ctx, p, info } = await open(b, URL, o, combo);
  await p.goto(URL); await ready(p);
  info.where = 'first screen';
  await banner(p, info, 'en');
  /* The language switch (German): the app reloads in German, the banner follows. */
  if (o.lang !== 'en') {
    info.where = 'language switch';
    await p.click('#demo-tour-btn');
    await axe(p, combo + ' panel open');
    await Promise.all([p.waitForNavigation(), p.selectOption('#demo-lang', o.lang)]);
    await ready(p);
    check(await p.evaluate(() => document.documentElement.lang.split('-')[0]) === o.lang, `${combo}: the language switch reloads the app in ${o.lang}`);
    await banner(p, info, o.lang);
  } else {
    await p.click('#demo-tour-btn');
    info.where = 'panel open';
    const panel = await p.evaluate(() => ({ stops: [...document.querySelectorAll('#demo-panel [data-demo-stop]')].map((x) => x.dataset.demoStop), focus: document.activeElement && document.activeElement.dataset.demoStop,
      langs: [...document.querySelectorAll('#demo-lang option')].map((x) => x.value), reset: !!document.getElementById('demo-reset'), expanded: document.getElementById('demo-tour-btn').getAttribute('aria-expanded') }));
    check(panel.stops.join() === Object.keys(EXPECT).join() && panel.focus === 'first' && panel.langs.join() === 'en,de,cy' && panel.reset && panel.expanded === 'true',
      `${combo}: "Demo tour" opens the panel: ${panel.stops.length} stops, the language switch (en, de, cy) and Reset demo, focus on the first stop`, panel);
    await axe(p, combo + ' panel open');
    await p.keyboard.press('Escape');
    check(await p.evaluate(() => document.getElementById('demo-panel').hidden && document.activeElement.id === 'demo-tour-btn'), `${combo}: Escape closes the panel and puts focus back on its button`);
  }
  for (const id of Object.keys(EXPECT)) {
    const st = await stop(p, info, id, o.lang);
    /* a slower machine (GitHub's) can still be laying the screen out after the stop's pause: look again for up to 5 s */
    let good = await EXPECT[id](st, p);
    for (let i = 0; !good && i < 10; i++) { await p.waitForTimeout(500); good = await EXPECT[id](st, p); }
    if (!good && id === 'bigtext') console.log(`${combo}: bigtext stop`, JSON.stringify(await p.evaluate(() => { const bar = document.getElementById('sim-bar'), acts = bar && bar.querySelector('.sim-acts');
      return { cls: document.documentElement.classList.contains('demo-bigtext'), fs: getComputedStyle(document.documentElement).fontSize, bar: !!bar, acts: acts ? acts.className : null,
        buttons: bar ? [...bar.querySelectorAll('[data-sim-act]')].map((b) => b.dataset.simAct) : [], h: bar ? Math.round(bar.getBoundingClientRect().height) : null, ih: innerHeight }; })));
    check(good, `${combo}: tour stop "${id}" shows its screen (${st.url} ${st.view || ''} ${st.h1.join(' | ')})`);
    /* The household panel stays as it is past the app's connect timeout (10 s, features/live/sync.js): before the demo's
       live connection said it was up, the panel then said "Live sharing is not available right now" and kept coming
       back to it (seen after the puppy game's clock had been run on). */
    if (id === 'household' && o.width === 390 && o.lang === 'en') {
      await p.waitForTimeout(11500);
      const lh = await p.evaluate(() => ({ status: TR.RT.status, panel: (document.querySelector('#lh-panel') || {}).innerText || '', share: !!document.querySelector('#lh-panel [data-act="lhshareon"]') }));
      check(lh.status === 'live' && lh.share && !/not available/i.test(lh.panel), `${combo}: the household panel still offers sharing after the connect timeout (never "Live sharing is not available")`, lh);
      /* Sharing a live trial with the household works in the demo: live_start, live_since and the snapshot have sample
         answers (TRDemoSample.LIVE), and an action comes back on the connection (demo-kit/net.js), as Realtime would. */
      await p.click('#lh-panel [data-act="lhshareon"]');
      await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-bar', { timeout: 15000 }).catch(() => {});
      const shared = await until(p, () => TR.LH.trial && TR.LH.seq >= 1 && TR.LH.snapSeq >= 1 && !!document.querySelector('#lh-panel .diary li') && TR.lhLinked(), { timeout: 15000 });
      const sh = await p.evaluate(() => ({ trial: TR.LH.trial, seq: TR.LH.seq, snap: TR.LH.snapSeq, linked: TR.lhLinked(), panel: (document.querySelector('#lh-panel') || {}).innerText || '',
        calls: TRDemoLog.calls.filter((c) => /cloud live/.test(c)), unanswered: TRDemoLog.unanswered.slice() }));
      check(!!shared && sh.calls.includes('cloud liveStart') && !sh.unanswered.length && !/not available|went wrong/i.test(sh.panel),
        `${combo}: "Share with the household" then Start shares the live trial (liveStart answered, the start in the diary, a snapshot stored)`, sh);
      /* A rota change goes through live_act and comes back on the connection. */
      const grp = await p.evaluate(() => { const H = TR.LH, alex = '00000000-0000-4000-8000-0000000000b2'; const g = ['morning', 'day', 'evening', 'night'].find((x) => H.cover[x] !== alex); TR.lhSetCover(g, alex); return g; });
      const moved = await until(p, (g) => TR.LH.cover[g] === '00000000-0000-4000-8000-0000000000b2' && !TR.LH.queue.length, grp, { timeout: 10000 });
      check(!!moved && !(await p.evaluate(() => TRDemoLog.unanswered.length)), `${combo}: a rota change in the shared trial is answered (liveReplay, offline households being on) and comes back on the demo's connection`, await p.evaluate(() => ({ cover: TR.LH.cover, queue: TR.LH.queue.length, unanswered: TRDemoLog.unanswered })));
    }
    /* The made-up other tab lets go when this one takes the game over; the large text is the bigtext stop's alone. */
    if (id === 'tabs') {
      await p.click('#view [data-act="simhere"]');
      const back = await until(p, () => !!document.querySelector('#sim-bar [data-sim-act]') && JSON.parse(localStorage.getItem('trialrun.simtab.v1') || '{}').tab !== 'demo-other-tab', { timeout: 8000 });
      check(!!back, `${combo}: "Play here instead" takes the game back from the made-up other tab, which then lets go`);
    }
    if (id === 'askerror') check(await p.evaluate(() => !document.documentElement.classList.contains('demo-bigtext') && getComputedStyle(document.documentElement).fontSize === '16px'), `${combo}: the next stop puts the text size back (the large text is the bigtext stop's alone)`);
    /* 320 px: the banner still covers nothing (it wraps onto more lines and pushes the page down). */
    if (o.width === 390 && ['first', 'sim', 'certificate', 'rescue', 'bigtext', 'cohort', 'insights', 'guide'].includes(id)) {
      await p.setViewportSize({ width: 320, height: 640 }); await p.waitForTimeout(200);
      info.where = id + ' at 320 px'; await banner(p, info, o.lang);
      if (o.lang === 'en') await axe(p, `${combo} ${id} at 320 px`);
      await p.setViewportSize({ width: o.width, height: 844 });
    }
  }
  /* Storage: only under the demo's own prefix, never the real app's keys. */
  const raw = await p.evaluate(() => Object.keys(window.localStorage));
  check(raw.length > 0 && raw.every((k) => k.startsWith('trialrun-demo:')), `${combo}: everything the demo saved is under its own prefix (${raw.length} keys), apart from a real app on the same site`, raw.filter((k) => !k.startsWith('trialrun-demo:')));
  /* Reset demo: back to the first run, nothing of the tour kept, the language kept. */
  info.where = 'reset';
  await p.click('#demo-tour-btn');
  await Promise.all([p.waitForNavigation(), p.click('#demo-reset')]);
  await ready(p);
  const after = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('trialrun.v1') || '{"onboard":{}}');
    return { view: TR.S.view, onboard: !!(s.onboard && s.onboard.done), xp: s.xp || 0, track: !!s.trackSet, pass: typeof TR.hasPass === 'function' ? TR.hasPass() : !!localStorage.getItem('trialrun.pay.v1'), companion: !!localStorage.getItem('trialrun.companion.v1'),
      lang: document.documentElement.lang.split('-')[0], url: location.search }; });
  check(after.view === 'track' && !after.onboard && !after.xp && !after.track && !after.pass && after.lang === o.lang && after.url === '', `${combo}: Reset demo goes back to the first run with nothing of the tour kept (progress, pass) and the language kept`, after);
  await banner(p, info, o.lang);
  check(!info.outside.length, `${combo}: no request left the demo's own origin (${info.all} requests recorded)`, info.outside.slice(0, 10));
  await ctx.close();
}

/* ---------- 3. The shipped app, in normal use ---------- */
async function shipped(b) {
  const srv = serve(WWW); const URL = await listen(srv);
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const seen = [];
  ctx.on('request', (r) => seen.push(r.url()));
  await ctx.route(/^https?:\/\/(?!localhost[:/])/, (r) => r.abort());
  const p = await ctx.newPage();
  await p.goto(URL); await ready(p);
  for (const v of ['road', 'learn', 'me']) { await p.evaluate((v) => TR.go(v), v); await p.waitForTimeout(150); }
  await p.goto(URL + 'partners/'); await p.waitForTimeout(500);
  await p.goto(URL + 'admin/'); await p.waitForTimeout(500);
  const g = await p.evaluate(() => ({ si: typeof window.TRStandIns, demo: typeof window.TR_DEMO, sample: typeof window.TRDemoSample, banner: !!document.getElementById('demo-banner') }));
  // pupanim/art/standin.js is the placeholder puppy drawing (the rig's fallback art), not a stand-in service.
  const demoFiles = seen.filter((u) => /demo-kit|standin|sample-data/.test(u) && !/\/pupanim\/art\/standin\.js$/.test(u));
  check(!demoFiles.length && g.si === 'undefined' && g.demo === 'undefined' && g.sample === 'undefined' && !g.banner, `the shipped app (www/) in normal use loads no stand-in or demo code (${seen.length} requests)`, { demoFiles, g });
  await ctx.close(); srv.close();
}

(async () => {
  const zipped = staticChecks();
  await serveMjs();
  let srv, URL;
  for (let attempt = 0; attempt < 3 && !URL; attempt++) { try { srv = serve(DEMO); URL = await listen(srv); } catch (e) { if (e.code !== 'EADDRINUSE') throw e; await new Promise((r) => setTimeout(r, 2000)); } }
  const b = await chromium.launch();
  for (const o of [{ width: 390, lang: 'en' }, { width: 1280, lang: 'en' }, { width: 390, lang: 'de' }]) {
    const t0 = Date.now();
    await tour(b, URL, o);
    console.log(`${o.width}px ${o.lang}: toured in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  await shipped(b);
  await b.close(); srv.close();
  const list = [...report.axe.values()];
  for (const f of list) console.error(`axe ${f.id} ${f.html}\n   ${f.msg}\n   in ${f.where.slice(0, 4).join(', ')}`);
  check(!list.length, `axe (WCAG 2.2 AA) finds no violations on ${report.seen.size} distinct demo screens`, list.map((f) => f.id));
  console.log(`\nsummary: ${report.screens} tour screens, ${report.requests} requests recorded, ${report.seen.size} distinct screens through axe, zip of ${zipped} files`);
  if (errs.length) { console.error([...new Set(errs)].join('\n')); process.exit(1); }
  console.log('demo: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
