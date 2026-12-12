/* Speed budget for the first screen (docs/ARCHITECTURE.md, "Lazy loading").
   A returning visitor opens the app cold (empty cache, no service worker) on a mid-range Android phone, emulated with
   Chrome's CPU throttling (4x) and its "Slow 4G" network profile (562.5 ms latency, 1.6 Mbps down, 750 kbps up).
   Files are served over HTTP/2 and gzipped, as GitHub Pages does. With the shipped flags (www/config.js) it measures:
     fcp        first contentful paint ("Loading…" on the page)
     ready      the Road on screen with its features registered (window.TR.interactive), and the main thread then
                free to answer a tap: the Road screen is interactive
     jsBytes    JavaScript fetched by then (uncompressed bytes, and on the wire), and how many files
     loaded     everything else this page load wants loaded too (window.TR.ready): the simulation, which loads after
                the Road (features/simui/load.js); also the longest main-thread task after the Road, for the report
   and fails if the median of RUNS loads is over BUDGET. It also checks that no flag-gated module (payments, partner
   portal, review tools, kitten course, live households, insurer, emails, store readiness, backers, pilot, usage
   statistics) is fetched with its flag off, and no simulation module before the Road is interactive.
   Run with: NODE_PATH=$(npm root -g) node tests/perf.js
   PERF_RUNS=n changes the number of loads, PERF_NO_BUDGET=1 only reports, PERF_DEBUG=1 prints each load's waterfall. */
const { chromium } = require('playwright');
const http2 = require('http2'), fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const PORT = 5217, URL = `https://localhost:${PORT}/`;
const RUNS = +process.env.PERF_RUNS || 3;

/* Budgets for the median load, from what this suite measured on a 4x-throttled dev container (December 2026):
     before lazy loading     fcp 4.5 s, Road interactive 10.4 s, 1356 KB of JavaScript (488 KB gzipped) in 135 files
     flag-gated modules lazy fcp 4.5 s, Road interactive  9.9 s, 1085 KB (385 KB gzipped) in 107 files
     + index.html fetch hints fcp 1.7 s, Road interactive  6.3 s, the same JavaScript; 497 KB on the wire in all
     (main since then)       fcp 1.8 s, Road interactive  6.3 s, 1216 KB (426 KB gzipped) in 112 files; 546 KB on the wire
     + simulation after Road fcp 1.8 s, Road interactive  4.7 s,  635 KB (243 KB gzipped) in  78 files; 378 KB on the
       and one-trip imports  wire in all; the simulation is in by 6.7 s, with no long task (50 ms or more) after the Road
   (three loads each: Road interactive 6379, 6320, 6315 ms before; 4722, 4701, 4689 ms after)
   What is left, and why the 2.5 s goal is still out of reach on this profile: the Road needs about 370 KB on the wire
   (HTML; 23 stylesheets, 6 classic scripts and a font, 100 KB; 70 modules, 190 KB; 26 content and wording files,
   85 KB), which at Slow 4G's 1.44 Mbps is 2.1 s of transfer on its own, and it comes in three waves one after the
   other, each a 0.56 s round trip plus its bytes: what index.html names (to 1.7 s), the modules main.js imports (to
   3.5 s: main.js arrives at 1.6 s), then the content, whose names the modules give as they run (to 4.6 s), then
   boot and the first render (4.7 s). Hinting all 70 modules from index.html brings the Road to 4.2 s but delays
   the first paint to 2.9 s (they share the line with the stylesheets), so it is not done. Getting near 2.5 s needs
   both fewer bytes before the Road (about half: the course features it does not show, such as the lessons, tests,
   games and the hour-by-hour trial, with their content and wording, loaded after it as the simulation now is) and
   fewer waves (a build that bundles the modules, or a content list known to index.html).
   Times have about a third of headroom for slower CI machines; bytes and files less, so an always-loaded import of a
   flag-gated module or of the simulation, or a big new module, fails here. */
const BUDGET = { fcp: 2500, ready: 6300, loaded: 9000, jsBytes: 750 * 1024, jsFiles: 90 };

/* Static server over HTTP/2 with gzip, like the hosted site (GitHub Pages). Browsers speak HTTP/2 only over TLS, so
   a throwaway self-signed certificate for localhost is made with openssl. Compressed copies are kept in memory. */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-perf-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', path.join(TMP, 'key.pem'), '-out', path.join(TMP, 'cert.pem')], { stdio: 'ignore' });
const gz = new Map();
const server = http2.createSecureServer({ key: fs.readFileSync(path.join(TMP, 'key.pem')), cert: fs.readFileSync(path.join(TMP, 'cert.pem')), allowHTTP1: true }, (req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  const type = TYPES[path.extname(f)] || 'application/octet-stream';
  if (/gzip/.test(req.headers['accept-encoding'] || '') && /text|json|javascript|svg/.test(type)) {
    if (!gz.has(f)) gz.set(f, zlib.gzipSync(fs.readFileSync(f), { level: 9 }));
    res.writeHead(200, { 'Content-Type': type, 'Content-Encoding': 'gzip', 'Cache-Control': 'no-cache' });
    return res.end(gz.get(f));
  }
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }); res.end(fs.readFileSync(f));
});

const errs = [], check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 800) : '')); else console.log('ok', m); };
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/* Modules that must not load with their flag off (www/config.js ships them all off). */
/* The simulation (sim2, on as shipped) loads after the Road (features/simui/load.js), all but these three. */
const SIM = /^js\/app\/features\/(sim|simui)\/(?!(load|skills|migrate|evidence-ids)\.js$)/;
const GATED = /^js\/app\/features\/(payments|partners|store|pilot|analytics)\/|^js\/app\/features\/live\/(push|panel)\.js$|^js\/app\/features\/(review-mode|review-plan|insurer|emails|backers)\.js$|^js\/app\/features\/cats\/(?!species|drawing)/;

(async () => {
  await new Promise((r, j) => { server.once('error', j); server.listen(PORT, r); });
  const b = await chromium.launch();

  /* A returning visitor's saved progress: the first run done, so the app opens on the Road. */
  let save;
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
    const p = await ctx.newPage(); require('./lib/ready')(p);
    await p.goto(URL);
    await p.click('button[data-act="obskip"]');
    save = await p.evaluate(() => localStorage.getItem('trialrun.v1'));
    await ctx.close();
  }
  check(!!save, 'a saved returning visitor (first run skipped)');

  async function load() {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', ignoreHTTPSErrors: true });
    await ctx.addInitScript((s) => {
      localStorage.setItem('trialrun.v1', s);
      /* The moment the app says it is on screen (TR.interactive), then the first moment after it that the main thread is
         free; and when everything else this page load wants has loaded too (TR.ready: the simulation, after the Road). */
      const TR = {}; let interactive, ready;
      Object.defineProperty(TR, 'interactive', { configurable: true, enumerable: true, get: () => interactive, set: (v) => {
        interactive = v; if (v !== true) return;
        window.__readyAt = performance.now();
        setTimeout(() => requestAnimationFrame(() => { window.__idleAt = performance.now(); }), 0);
      } });
      Object.defineProperty(TR, 'ready', { configurable: true, enumerable: true, get: () => ready, set: (v) => { ready = v; if (v === true) window.__loadedAt = performance.now(); } });
      window.TR = TR;
      /* Long tasks (50 ms or more), for the report: the longest once the Road is interactive (the simulation loading
         behind it) shows whether that load keeps a tap waiting. */
      window.__longest = 0; window.__lt = [];
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); if (window.__readyAt && e.startTime >= window.__readyAt) window.__longest = Math.max(window.__longest, e.duration); } }).observe({ type: 'longtask', buffered: true }); } catch (e) { /* no long task timing */ }
    }, save);
    const p = await ctx.newPage();
    const pageErrs = [];
    p.on('pageerror', (e) => pageErrs.push(e.message));
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 562.5, downloadThroughput: 1.6 * 1024 * 1024 / 8 * 0.9, uploadThroughput: 750 * 1024 / 8 * 0.9 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await p.goto(URL, { waitUntil: 'commit' });
    await p.waitForFunction(() => window.__idleAt, null, { timeout: 30000, polling: 50 });
    const idle = await p.evaluate(() => ({ view: window.TR.S && window.TR.S.view, road: !!document.querySelector('#view .stop, #view [data-stop]') }));
    await p.waitForFunction(() => window.__loadedAt, null, { timeout: 60000, polling: 100 });
    const r = await p.evaluate(() => {
      const fcp = (performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime;
      const js = performance.getEntriesByType('resource').filter((e) => /\.js(\?|$)/.test(e.name) && e.startTime < window.__readyAt);
      const all = performance.getEntriesByType('resource').filter((e) => e.startTime < window.__readyAt).concat(performance.getEntriesByType('navigation'));
      return {
        wire: all.reduce((s, e) => s + e.transferSize, 0), requests: all.length,
        fcp: Math.round(fcp), ready: Math.round(window.__idleAt), loaded: Math.round(window.__loadedAt), longest: Math.round(window.__longest), lt: window.__lt, simOk: window.TR.simLoadedOk === true,
        jsBytes: js.reduce((s, e) => s + e.decodedBodySize, 0), jsWire: js.reduce((s, e) => s + e.transferSize, 0), jsFiles: js.length,
        files: js.map((e) => new URL(e.name).pathname.slice(1)),
        proto: (performance.getEntriesByType('navigation')[0] || {}).nextHopProtocol,
        waterfall: performance.getEntriesByType('resource').map((e) => [Math.round(e.startTime), Math.round(e.responseEnd), e.transferSize, new URL(e.name).pathname.slice(1)]),
      };
    });
    await ctx.close();
    return Object.assign(r, idle, { pageErrs });
  }

  const runs = [];
  for (let i = 0; i < RUNS; i++) {
    const r = await load(); runs.push(r);
    if (process.env.PERF_DEBUG) { console.log(r.proto, JSON.stringify(r.lt)); for (const w of r.waterfall) console.log(w.join('\t')); }
    console.log(`load ${i + 1}: fcp ${r.fcp} ms, Road interactive ${r.ready} ms, JS ${(r.jsBytes / 1024).toFixed(0)} KB (${(r.jsWire / 1024).toFixed(0)} KB gzipped) in ${r.jsFiles} files; ${r.requests} requests, ${(r.wire / 1024).toFixed(0)} KB on the wire in all; then everything (the simulation) loaded at ${r.loaded} ms, ${r.longest ? `longest main-thread task after the Road ${r.longest} ms` : 'no long task (50 ms or more) after the Road'}`);
  }
  const first = runs[0];
  check(runs.every((r) => r.proto === 'h2'), 'the page came over HTTP/2', runs.map((r) => r.proto));
  check(runs.every((r) => r.view === 'road' && r.road), 'each load ends on the Road', runs.map((r) => r.view));
  check(runs.every((r) => !r.pageErrs.length), 'no page errors', runs.map((r) => r.pageErrs));
  check(runs.every((r) => r.simOk), 'the simulation then loads behind the Road (TR.ready, TR.simLoadedOk)', runs.map((r) => r.simOk));
  const gated = first.files.filter((f) => GATED.test(f));
  check(!gated.length, 'no flag-gated module is fetched with its flag off', gated);
  const sim = first.files.filter((f) => SIM.test(f));
  check(!sim.length, 'the Road does not wait for the simulation: none of its modules is fetched before the Road is interactive (but its skills evidence)', sim);
  const m = { fcp: median(runs.map((r) => r.fcp)), ready: median(runs.map((r) => r.ready)), loaded: median(runs.map((r) => r.loaded)), jsBytes: median(runs.map((r) => r.jsBytes)), jsFiles: median(runs.map((r) => r.jsFiles)) };
  console.log('median', JSON.stringify(m), 'budget', JSON.stringify(BUDGET));
  if (!process.env.PERF_NO_BUDGET) for (const k of Object.keys(BUDGET)) check(m[k] <= BUDGET[k], `${k} ${m[k]} within the budget of ${BUDGET[k]}`);

  await b.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true });
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('perf: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
