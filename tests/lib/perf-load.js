/* The load measurement of tests/perf.js, shared with tests/all-flags.js (the same method with every flag on).
   A returning visitor opens the app cold (empty cache, no service worker) on a mid-range Android phone, emulated with
   Chrome's CPU throttling (4x) and its "Slow 4G" network profile (562.5 ms latency, 1.6 Mbps down, 750 kbps up).
   Files are served over HTTP/2 and gzipped, as GitHub Pages does. tests/perf.js says what each number means.
   startServer({ port, files, root }) serves www/ (or root: another copy of it; files: { "/config.js": "body" } served instead of those files, so they go
   through the same throttled network); measureLoad(browser, url, save, { prepare }) loads the app once (prepare(ctx)
   can add routes, for stand-ins; viewport, mobile and cpu, the throttling rate, change the device: tests/perf.js's
   every-screen-size section) and returns the timings, bytes and files. */
const { outsideHints } = require('./outside-guard');
const http2 = require('http2'), fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), { execFileSync } = require('child_process');
const WWW_ROOT = path.join(__dirname, '..', '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

/* Budgets for the median load (tests/perf.js has the history behind them): with the shipped flags (BUDGET), and with
   every flag on (ALL_BUDGET, tests/perf.js and tests/all-flags.js); the kitten and rescue courses' below (COURSE_BUDGET,
   COURSE_ALL_BUDGET). JavaScript with the shipped flags: 500 KB in 64 files, about a fifth over the 422 KB (431,832
   bytes) in 53 files measured in December 2026 once the course's screens loaded after the Road (it was 700 KB in 90
   over 599 KB in 78). The Road: 5,300 ms, over a third above the 3.9 s
   measured (it was 6,300 ms over 4.4 s), as runners are slower than the dev container. */
const BUDGET = { fcp: 2500, ready: 5300, loaded: 9000, jsBytes: 500 * 1024, jsFiles: 64 };
/* Road with every flag on: 7,500 ms. Measured (median of 3) 5.9 s in the dev container and 6.7 s on GitHub's runners
   (December 2026); the load is bound by about 650 KB over Slow 4G, so runner speed moves it. The shipped flags keep
   the 6,300 ms target; this one guards against modules sliding back before the first screen. By 31 December 2026 the
   features added since had brought it to 7.3 s (7,209 to 7,423 ms over 26 loads, median 7,288) and 1,268 KB in 141
   files on the dev container, under 3% from both budgets, and one GitHub run went 65 ms over: tests/perf.js now takes
   a second batch of loads when a time is over and warns when within 3% (docs/ci.md, "Flaky checks"). Not raised:
   instead, on 31 December 2026 the Road went to 6.5 s and 1,217 KB in 140 files (the life events' wording fetched with
   their module, comments moved to docs/code-notes.md), and the shipped JavaScript from 510,601 to 459,624 bytes. */
const ALL_BUDGET = { fcp: 2500, ready: 7500, loaded: 12000, jsBytes: 1300 * 1024, jsFiles: 145 };
/* The kitten and rescue courses' Road (tests/perf.js, January 2027): a returning visitor on each course, with its flag
   on (cats, rescue; the rest as shipped: COURSE_BUDGET) and with every flag on (COURSE_ALL_BUDGET). Their screens load
   after the Road since January 2027, as the puppy's do (docs/code-notes.md "The course's screens"); measured then on the
   dev container (median of six), the Road interactive with its flag at 4.2 s with the kitten (495,997 bytes of
   JavaScript in 60 files) and 4.6 s with the rescue dog (498,787 in 59), everything on at 6.7 s (1,042,617 in 115) and
   6.8 s (1,061,579 in 115). Times about a third over the slower course, JavaScript about a fifth (its flag) and a tenth
   (everything on) over the larger, and files as much: well under what these page loads
   fetched before the Road while their screens came first (813 KB in 95 files with the kitten, 710 KB in 90 with the
   rescue dog; everything on 1,315 KB in 145 and 1,262 KB in 142), so the screens sliding back before the Road fails. */
const COURSE_BUDGET = { fcp: 2500, ready: 6200, loaded: 9000, jsBytes: 600 * 1024, jsFiles: 72 };
const COURSE_ALL_BUDGET = { fcp: 2500, ready: 9000, loaded: 13500, jsBytes: 1170 * 1024, jsFiles: 128 };
/* A page opened at a screen's address (#me, #learn) with screenFirst on (docs/screenfirst.md; tests/perf.js, January
   2027): the screen loads first, the rest after it. Measured on the dev container, median of three, in alternation with
   the code before it (which loaded every module before such a screen, as the flag off still does): the puppy course with
   the shipped flags, Me interactive at 4.7 s (from 5.3 s) with 693,314 bytes of JavaScript in 89 files (from 871,934 in
   109), Learn 4.6 s (from 5.2 s) with 671,519 in 88; the kitten course (cats on) 5.5 s at Me (from 5.8 s), 839,362 in 97
   (from 954,100 in 109); the rescue course (rescue on) 5.5 s at Me (from 6.6 s), 735,380 in 91 (from 936,501 in 114);
   every flag on, the puppy at Me 6.9 s (from 9.6 s), 1,278,675 in 143 (from 1,963,243 in 215). Times about a third over
   (the slower course for the kitten and rescue budget), JavaScript and files under what the same page loads fetched
   before (so screens loading everything first again fails here), about a sixth over for the puppy (SCREEN_BUDGET), a
   tenth for the other two courses (SCREEN_COURSE_BUDGET) and a fifth with every flag on (SCREEN_ALL_BUDGET). */
const SCREEN_BUDGET = { fcp: 2500, ready: 6200, loaded: 9500, jsBytes: 800 * 1024, jsFiles: 100 };
const SCREEN_COURSE_BUDGET = { fcp: 2500, ready: 7400, loaded: 9000, jsBytes: 900 * 1024, jsFiles: 105 };
const SCREEN_ALL_BUDGET = { fcp: 2500, ready: 9000, loaded: 14500, jsBytes: 1500 * 1024, jsFiles: 165 };
/* Every screen size (wideLayouts on; tests/perf.js "Every screen size", docs/devices.md): the Road on a low-end Android
   phone (360 x 800, the same 4x CPU and Slow 4G) and on a tablet (1024 x 768, the same network and CPU), against the
   shipped budget plus what the flag adds before the Road (one module and one stylesheet, about 30 KB: 40 KB and 2
   files of headroom); and, once loaded on the throttled phone, a window resize (a fold opened: 360 to 1024 px wide)
   drawn within RESIZE_BUDGET ms, and the key day's frames at 1366 x 1024 (4x CPU) with no frame over FRAME_BUDGET ms
   at the median. Measured and why these numbers: tests/perf.js. */
const WIDE_BUDGET = { fcp: 2500, ready: 5600, loaded: 9500, jsBytes: 540 * 1024, jsFiles: 66 };
const RESIZE_BUDGET = 250, FRAME_BUDGET = 50;
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/* Static server over HTTP/2 with gzip, like the hosted site (GitHub Pages). Browsers speak HTTP/2 only over TLS, so
   a throwaway self-signed certificate for localhost is made with openssl. Compressed copies are kept in memory. */
async function startServer({ port = 0, files = {}, root: ROOT = WWW_ROOT } = {}) {
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-perf-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', path.join(TMP, 'key.pem'), '-out', path.join(TMP, 'cert.pem')], { stdio: 'ignore' });
  const gz = new Map();
  const server = http2.createSecureServer({ key: fs.readFileSync(path.join(TMP, 'key.pem')), cert: fs.readFileSync(path.join(TMP, 'cert.pem')), allowHTTP1: true }, (req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html'));
    const f = path.join(ROOT, p);
    const given = Object.prototype.hasOwnProperty.call(files, p) ? Buffer.from(files[p]) : null;
    if (!given && (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory())) { res.writeHead(404); return res.end(); }
    const type = TYPES[path.extname(f)] || 'application/octet-stream';
    if (/gzip/.test(req.headers['accept-encoding'] || '') && /text|json|javascript|svg/.test(type)) {
      if (!gz.has(p)) gz.set(p, zlib.gzipSync(given || fs.readFileSync(f), { level: 9 }));
      res.writeHead(200, { 'Content-Type': type, 'Content-Encoding': 'gzip', 'Cache-Control': 'no-cache' });
      return res.end(gz.get(p));
    }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }); res.end(given || fs.readFileSync(f));
  });
  await new Promise((r, j) => { server.once('error', j); server.listen(port, r); });
  return { url: `https://localhost:${server.address().port}/`, close: () => { server.close(); fs.rmSync(TMP, { recursive: true, force: true }); } };
}

async function measureLoad(b, url, save, { prepare, viewport = { width: 390, height: 844 }, mobile = true, cpu = 4 } = {}) {
  const ctx = await b.newContext({ viewport, deviceScaleFactor: 2, isMobile: mobile, hasTouch: true, serviceWorkers: 'block', ignoreHTTPSErrors: true });
  if (prepare) await prepare(ctx);
  await ctx.addInitScript((s) => {
    localStorage.setItem('trialrun.v1', s);
    /* room for every file: the browser keeps 250 by default, fewer than a page load opened at a screen's address
       fetches with every flag on, and those past it would go uncounted */
    try { performance.setResourceTimingBufferSize(1000); } catch (e) { /* older browser */ }
    /* The moment the app says it is on screen (TR.interactive), then the first moment after it that the main thread is
       free; and when everything else this page load wants has loaded too (TR.ready: the simulation, after the Road). */
    const TR = {}; let interactive, ready;
    Object.defineProperty(TR, 'interactive', { configurable: true, enumerable: true, get: () => interactive, set: (v) => {
      interactive = v; if (v !== true) return;
      window.__readyAt = performance.now();
      /* what the first screen is: a loading state in place of the screen asked for (the course's screens, or the
         simulation, still on their way), or the screen itself (tests/perf.js "Opened at a screen's address") */
      window.__waiting = !!document.querySelector('#later-loading, #sim-loading');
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
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await p.goto(url, { waitUntil: 'commit' });
  await p.waitForFunction(() => window.__idleAt, null, { timeout: 30000, polling: 50 });
  const idle = await p.evaluate(() => ({ view: window.TR.S && window.TR.S.view, road: !!document.querySelector('#view .stop, #view [data-stop]'), waiting: window.__waiting === true }));
  await p.waitForFunction(() => window.__loadedAt, null, { timeout: 60000, polling: 100 });
  const r = await p.evaluate(() => {
    const fcp = (performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime;
    const js = performance.getEntriesByType('resource').filter((e) => /\.js(\?|$)/.test(e.name) && e.startTime < window.__readyAt);
    const css = performance.getEntriesByType('resource').filter((e) => /\.css(\?|$)/.test(e.name) && e.startTime < window.__readyAt);
    const json = performance.getEntriesByType('resource').filter((e) => /\.json(\?|$)/.test(e.name) && e.startTime < window.__readyAt);
    const all = performance.getEntriesByType('resource').filter((e) => e.startTime < window.__readyAt).concat(performance.getEntriesByType('navigation'));
    return {
      wire: all.reduce((s, e) => s + e.transferSize, 0), requests: all.length,
      fcp: Math.round(fcp), ready: Math.round(window.__idleAt), loaded: Math.round(window.__loadedAt), longest: Math.round(window.__longest), lt: window.__lt, simOk: window.TR.simLoadedOk === true,
      jsBytes: js.reduce((s, e) => s + e.decodedBodySize, 0), jsWire: js.reduce((s, e) => s + e.transferSize, 0), jsFiles: js.length,
      files: js.map((e) => new URL(e.name).pathname.slice(1)),
      cssBytes: css.reduce((s, e) => s + e.decodedBodySize, 0), cssWire: css.reduce((s, e) => s + e.transferSize, 0), cssFiles: css.map((e) => new URL(e.name).pathname.slice(1)),
      jsonBytes: json.reduce((s, e) => s + e.decodedBodySize, 0), jsonWire: json.reduce((s, e) => s + e.transferSize, 0), jsonFiles: json.length,
      proto: (performance.getEntriesByType('navigation')[0] || {}).nextHopProtocol,
      waterfall: performance.getEntriesByType('resource').map((e) => [Math.round(e.startTime), Math.round(e.responseEnd), e.transferSize, new URL(e.name).pathname.slice(1)]),
    };
  });
  /* preconnect or prefetch links to another host, which a real browser would open by itself (tests/lib/outside-guard.js) */
  const outside = await outsideHints(p);
  await ctx.close();
  return Object.assign(r, idle, { pageErrs, outside });
}

/* One line per load, as tests/perf.js prints it. */
const describe = (r) => `fcp ${r.fcp} ms, Road interactive ${r.ready} ms, JS ${(r.jsBytes / 1024).toFixed(0)} KB (${(r.jsWire / 1024).toFixed(0)} KB gzipped) in ${r.jsFiles} files; CSS ${(r.cssBytes / 1024).toFixed(1)} KB (${r.cssBytes} bytes, ${(r.cssWire / 1024).toFixed(1)} KB gzipped) in ${r.cssFiles.length} files; content and wording ${(r.jsonBytes / 1024).toFixed(0)} KB (${(r.jsonWire / 1024).toFixed(0)} KB gzipped) in ${r.jsonFiles} files; ${r.requests} requests, ${(r.wire / 1024).toFixed(0)} KB on the wire in all; then everything (the simulation) loaded at ${r.loaded} ms, ${r.longest ? `longest main-thread task after the Road ${r.longest} ms` : 'no long task (50 ms or more) after the Road'}`;
const medians = (runs) => ({ fcp: median(runs.map((r) => r.fcp)), ready: median(runs.map((r) => r.ready)), loaded: median(runs.map((r) => r.loaded)), jsBytes: median(runs.map((r) => r.jsBytes)), jsFiles: median(runs.map((r) => r.jsFiles)), cssBytes: median(runs.map((r) => r.cssBytes)), cssFiles: median(runs.map((r) => r.cssFiles.length)), jsonBytes: median(runs.map((r) => r.jsonBytes)), wire: median(runs.map((r) => r.wire)) });

module.exports = { BUDGET, ALL_BUDGET, COURSE_BUDGET, COURSE_ALL_BUDGET, SCREEN_BUDGET, SCREEN_COURSE_BUDGET, SCREEN_ALL_BUDGET, WIDE_BUDGET, RESIZE_BUDGET, FRAME_BUDGET, median, medians, describe, startServer, measureLoad };
