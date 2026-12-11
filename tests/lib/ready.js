/* The app loads its content (www/content) before it draws anything, so "load" no longer means "on screen".
   ready(page) makes page.goto and page.reload also wait until the app says it is ready (window.TR.ready),
   on pages that have the app. Other pages (join.html, certificate.html, about:blank) return as before.
   TR_FLAGS='{"sim2":true}' in the environment turns feature flags on for every page set up here (tests/sim-default.js
   runs suites that way), over www/config.js; flags a test sets on TR_CONFIG.flags afterwards still win. */
module.exports = function ready(p) {
  const wait = () => p.waitForFunction(() => !document.getElementById('app') || !!(window.TR && window.TR.ready), null, { timeout: 15000 }).catch(() => {});
  if (process.env.TR_FLAGS) {
    const flags = JSON.parse(process.env.TR_FLAGS);
    p.addInitScript((f) => {
      let v;
      Object.defineProperty(window, 'TR_CONFIG', { configurable: true, enumerable: true, get: () => v, set: (x) => { v = x; if (x && typeof x === 'object') x.flags = Object.assign({}, x.flags || {}, f); } });
    }, flags).catch(() => {});
  }
  for (const m of ['goto', 'reload']) {
    const orig = p[m].bind(p);
    p[m] = async (...args) => { const r = await orig(...args); if (!/^about:/.test(p.url())) await wait(); return r; };
  }
  return p;
};
