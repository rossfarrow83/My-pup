/* The app loads its content (www/content) before it draws anything, so "load" no longer means "on screen".
   ready(page) makes page.goto and page.reload also wait until the app says it is ready (window.TR.ready),
   on pages that have the app. Other pages (join.html, certificate.html, about:blank) return as before.
   TR_FLAGS='{"sim2":false}' in the environment sets feature flags for every page set up here, over www/config.js (for
   example, to run a suite against the hour-by-hour trial now that the simulation is the default); flags a test sets on
   TR_CONFIG.flags afterwards still win.
   TR_CPU_THROTTLE=4 slows every page set up here 4 times (Chrome's CPU throttling), to shake out timing flakes the way
   a slow CI runner does (scripts/flaky-hunt.mjs --throttle; docs/testing.md). */
module.exports = function ready(p) {
  const wait = () => p.waitForFunction(() => !document.getElementById('app') || !!(window.TR && window.TR.ready), null, { timeout: 15000 }).catch(() => {});
  if (process.env.TR_FLAGS) {
    const flags = JSON.parse(process.env.TR_FLAGS);
    p.addInitScript((f) => {
      let v;
      Object.defineProperty(window, 'TR_CONFIG', { configurable: true, enumerable: true, get: () => v, set: (x) => { v = x; if (x && typeof x === 'object') x.flags = Object.assign({}, x.flags || {}, f); } });
    }, flags).catch(() => {});
  }
  const rate = +process.env.TR_CPU_THROTTLE || 0;
  const slow = rate > 1 ? p.context().newCDPSession(p).then((s) => s.send('Emulation.setCPUThrottlingRate', { rate })).catch(() => {}) : null;
  for (const m of ['goto', 'reload']) {
    const orig = p[m].bind(p);
    p[m] = async (...args) => { if (slow) await slow; const r = await orig(...args); if (!/^about:/.test(p.url())) await wait(); return r; };
  }
  return p;
};
