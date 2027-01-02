/* Nothing outside this computer: a guard for browser suites that run the app against stand-ins (tests/all-flags.js,
   tests/perf.js). Playwright's routes answer the requests the page makes, but a connection the browser opens on its
   own would go past them to the real service: a request a route lets through, one from a service worker or a worker
   the routes do not see, or a speculative connection (<link rel="preconnect">, "dns-prefetch").
   - start(): a local proxy that answers nothing and records every connection that reaches it (a CONNECT for https,
     or a plain http request). Launch the browser with launchOptions(guard): then every connection to an outside host
     that no route answered goes to this proxy instead of the network (localhost and 127.0.0.1 never do: they are
     in the proxy's bypass list, as Playwright would otherwise send them to it too), and guard.attempts lists it, as
     "host:port" (https) or "host (METHOD)" (http).
   - outsideHints(page): the <link> elements on the page that would make the browser reach another host by itself
     (preconnect, dns-prefetch, prefetch, preload, modulepreload, prerender), as "rel href". A headless browser does
     not open preconnects, so a proxy never sees them: this looks in the page instead.
   The app has no analytics or error-report key in www/config.js, and nothing may reach PostHog (or anything else)
   before the person agrees, or at all without a key (docs/analytics.md). */
const http = require('http');

async function start() {
  const attempts = [];
  const server = http.createServer((req, res) => {
    let host = req.headers.host || '';
    try { host = new URL(req.url).host || host; } catch (e) { /* a relative address: the Host header */ }
    attempts.push(host + ' (' + req.method + ')');
    res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('blocked by tests/lib/outside-guard.js');
  });
  server.on('connect', (req, socket) => {
    attempts.push(String(req.url));
    socket.on('error', () => {});
    socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
  });
  server.on('clientError', (e, socket) => { try { socket.destroy(); } catch (x) { /* gone */ } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server: `http://127.0.0.1:${server.address().port}`, attempts, close: () => new Promise((r) => server.close(() => r())) };
}

/* Chromium's launch options with the guard as its proxy (what is not routed goes to the guard, never the network;
   the app's own server on localhost is reached directly). */
const launchOptions = (guard, more = {}) => Object.assign({}, more, { proxy: { server: guard.server, bypass: 'localhost,127.0.0.1,[::1]' } });

async function outsideHints(page) {
  return page.evaluate(() => [...document.querySelectorAll('link[rel]')]
    .filter((l) => /(^|\s)(preconnect|dns-prefetch|prefetch|preload|modulepreload|prerender)(\s|$)/i.test(l.rel) && l.href)
    .filter((l) => { try { const u = new URL(l.href, location.href); return /^https?:$/.test(u.protocol) && u.origin !== location.origin && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname); } catch (e) { return false; } })
    .map((l) => l.rel + ' ' + l.href)).catch(() => []);
}

module.exports = { start, launchOptions, outsideHints };
