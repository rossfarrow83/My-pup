/* The app loads its content (www/content) before it draws anything, so "load" no longer means "on screen".
   ready(page) makes page.goto and page.reload also wait until the app says it is ready (window.TR.ready),
   on pages that have the app. Other pages (join.html, certificate.html, about:blank) return as before. */
module.exports = function ready(p) {
  const wait = () => p.waitForFunction(() => !document.getElementById('app') || !!(window.TR && window.TR.ready), null, { timeout: 15000 }).catch(() => {});
  for (const m of ['goto', 'reload']) {
    const orig = p[m].bind(p);
    p[m] = async (...args) => { const r = await orig(...args); if (!/^about:/.test(p.url())) await wait(); return r; };
  }
  return p;
};
