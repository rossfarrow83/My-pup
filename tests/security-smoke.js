/* Security smoke suite (docs/security-review.md, docs/pentest-prep.md): fast checks that the protections the pen test
   will look for are still in place. Run: node tests/security-smoke.js
   1. Every HTML page in www/ has a Content-Security-Policy <meta> before any script, and it is strict: no
      'unsafe-inline' or 'unsafe-eval' for scripts, no scheme-wide or wildcard script sources, object-src 'none',
      base-uri and form-action set, and each inline script allowed by its own hash (no stale hashes).
   2. No inline event handlers or javascript: links in the pages or in the HTML the app builds; no http:// (mixed
      content) addresses in the pages, scripts, styles or content.
   3. No keys or tokens in www/ or the single-file build (scripts/security/secrets.mjs patterns).
   4. Every Worker passes its responses through the shared security headers and tests them; security.txt is valid
      and not about to expire; every LEGAL Snn note on the policy page is in docs/legal-review-list.md.
   5. In Chromium: every page loads without a single policy violation.
   6. CSP reports (cspReports flag): off, the module is not even fetched; on, violations reach the reports endpoint
      cut down (no query, #fragment, email or code), each kind once, with no cookies or referrer.
   7. The service worker never caches another origin's responses, the admin console, or a query string (tokens). */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const REPO = path.join(__dirname, '..');
const ROOT = path.join(REPO, 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const web = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

const errs = [], warns = [];
const check = (c, m, extra) => { if (!c) errs.push('FAIL ' + m + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); else console.log('ok', m); };
const walk = (d, rx, skip = /^(vendor|node_modules)$/) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(d, e.name);
  return e.isDirectory() ? (skip.test(e.name) ? [] : walk(p, rx, skip)) : rx.test(e.name) ? [p] : [];
});
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
const read = (f) => fs.readFileSync(f, 'utf8');
const HTML = walk(ROOT, /\.html$/).map(rel).sort();

/* ---------- 1. A strict policy on every page ---------- */
function policyProblems(html) {
  const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  if (!meta) return ['no Content-Security-Policy <meta>'];
  const out = [];
  const firstScript = html.search(/<script\b/i);
  if (firstScript >= 0 && meta.index > firstScript) out.push('the policy comes after a script');
  if (meta.index > html.search(/<\/head>/i)) out.push('the policy is not in <head>');
  const d = Object.fromEntries(meta[1].split(';').map((s) => s.trim()).filter(Boolean).map((s) => { const [k, ...v] = s.split(/\s+/); return [k, v]; }));
  const script = d['script-src'] || d['default-src'] || [];
  if (!d['default-src']) out.push('no default-src');
  for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'", "'wasm-unsafe-eval'", 'data:', 'blob:', '*', 'https:', 'http:']) if (script.includes(bad)) out.push('script-src allows ' + bad);
  if (script.some((s) => /^https?:\/\/\*/.test(s) || /^http:/.test(s))) out.push('script-src has a wildcard host or plain http');
  if (!(d['object-src'] || []).includes("'none'")) out.push("object-src is not 'none'");
  if (!d['base-uri'] || !d['base-uri'].every((s) => s === "'self'" || s === "'none'")) out.push("base-uri is not 'self' or 'none'");
  if (!d['form-action']) out.push('no form-action');
  for (const k of ['frame-src', 'child-src']) if ((d[k] || []).some((s) => s === '*' || s === 'https:')) out.push(k + ' allows any site');
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => "'sha256-" + crypto.createHash('sha256').update(m[1]).digest('base64') + "'");
  const missing = inline.filter((h) => !script.includes(h));
  if (missing.length) out.push('inline script not allowed by its hash (put ' + missing.join(' ') + ' in script-src)');
  const stale = script.filter((s) => /^'sha(256|384|512)-/.test(s) && !inline.includes(s));
  if (stale.length) out.push('script-src has hashes for scripts the page no longer has: ' + stale.join(' '));
  return out;
}
for (const f of HTML) {
  const p = policyProblems(read(path.join(ROOT, f)));
  check(p.length === 0, f + ': a strict Content-Security-Policy before any script', p);
}

/* ---------- 2. No inline handlers, javascript: links or mixed content ---------- */
{
  const CODE = HTML.map((f) => path.join(ROOT, f)).concat(walk(ROOT, /\.(js|mjs)$/));
  const handlers = [], jsLinks = [];
  for (const f of CODE) {
    const t = read(f);
    for (const m of t.matchAll(/<[a-zA-Z][^<>]*?\son[a-z]+\s*=/g)) handlers.push(rel(f) + ': ' + m[0].slice(0, 80));
    for (const m of t.matchAll(/(?:href|src|action)\s*=\s*["']?\s*javascript:/gi)) jsLinks.push(rel(f) + ': ' + m[0]);
  }
  check(handlers.length === 0, 'no inline event handlers (onclick=, onerror=...) in the pages or the HTML the app builds', handlers);
  check(jsLinks.length === 0, 'no javascript: links', jsLinks);
  const OK_HTTP = /^http:\/\/(www\.w3\.org\/|localhost[:/*]|127\.0\.0\.1[:/])/;
  const mixed = [];
  for (const f of walk(ROOT, /\.(html|js|mjs|css|json|webmanifest)$/)) {
    for (const m of read(f).matchAll(/http:\/\/[^\s"'`)<>\\]+/g)) if (!OK_HTTP.test(m[0])) mixed.push(rel(f) + ': ' + m[0].slice(0, 80));
  }
  check(mixed.length === 0, 'no http:// addresses (mixed content) in www/ outside vendor/ (XML namespaces and localhost aside)', mixed);
}

/* ---------- 4. Workers, security.txt, the policy's legal notes ---------- */
{
  const workers = fs.readdirSync(path.join(REPO, 'worker')).filter((w) => fs.existsSync(path.join(REPO, 'worker', w, 'src', 'index.ts')));
  for (const w of workers) {
    const src = read(path.join(REPO, 'worker', w, 'src', 'index.ts'));
    const wired = /import \{ withSecurityHeaders \} from "\.\.\/\.\.\/shared\/security-headers"/.test(src) && /export async function handle\([^)]*\)[^{]*\{\s*(?:try \{ )?return withSecurityHeaders\(await route\(/.test(src);
    const tested = fs.readdirSync(path.join(REPO, 'worker', w, 'test')).some((t) => /SECURITY_HEADERS/.test(read(path.join(REPO, 'worker', w, 'test', t))));
    check(wired && tested, `worker/${w}: every response goes through withSecurityHeaders(), and its tests check the headers`, { wired, tested });
  }
  const txt = read(path.join(ROOT, '.well-known', 'security.txt'));
  const field = (k) => (new RegExp('^' + k + ': (.+)$', 'm').exec(txt) || [])[1];
  const exp = Date.parse(field('Expires') || ''), days = (exp - Date.now()) / 86400000;
  check(!isNaN(exp) && days > 0 && days <= 366, 'security.txt: Expires is in the future and less than a year ahead (RFC 9116); renew it in www/.well-known/security.txt', field('Expires'));
  if (days > 0 && days < 30) warns.push('security.txt expires in ' + Math.round(days) + ' days: renew it (www/.well-known/security.txt)');
  check(/^mailto:|^https:/.test(field('Contact') || '') && !!field('Policy') && !!field('Canonical') && !!field('Preferred-Languages'), 'security.txt: Contact, Policy, Canonical and Preferred-Languages are set');
  const mail = [...read(path.join(ROOT, 'security.html')).matchAll(/href="(mailto:[^"]+)"/g)].map((m) => m[1]);
  check(mail.length > 0 && mail.every((m) => m === field('Contact')), 'security.html and security.txt give the same contact address', { mail, txt: field('Contact') });
  if (/trialrun\.example/.test(field('Contact') || '')) warns.push('security.txt and security.html still use the placeholder address ' + field('Contact') + ' (owner action in docs/security-review.md)');
  const policy = read(path.join(ROOT, 'security-policy.html')), list = read(path.join(REPO, 'docs', 'legal-review-list.md'));
  const notes = [...new Set([...policy.matchAll(/LEGAL (S\d{2})/g)].map((m) => m[1]))];
  check(notes.length >= 3 && notes.every((n) => new RegExp('\\| ' + n + ' \\|').test(list)), 'security-policy.html: every LEGAL Snn note is in docs/legal-review-list.md', notes.filter((n) => !new RegExp('\\| ' + n + ' \\|').test(list)));
}

(async () => {
  /* ---------- 3. No secrets in what is published ---------- */
  {
    const { scanFiles, loadAllow } = await import(path.join(REPO, 'scripts', 'security', 'secrets.mjs'));
    const files = walk(ROOT, /./, /^node_modules$/).map((f) => path.relative(REPO, f).split(path.sep).join('/'));
    const single = path.join(REPO, 'dist', 'single', 'index.html');
    if (fs.existsSync(single)) files.push('dist/single/index.html');
    const found = scanFiles(files, (f) => read(path.join(REPO, f)), loadAllow());
    check(found.length === 0, `no keys or tokens in ${files.length} published files (www/${fs.existsSync(single) ? ' and the single-file build' : ''})`, found);
  }

  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const URL = 'http://127.0.0.1:' + web.address().port + '/';
  const b = await chromium.launch();
  const EMPTY = 'window.TR_CONFIG = { supabaseUrl: "", supabaseAnonKey: "", siteUrl: "", flags: {} };';
  const context = async (config, opts = {}) => {
    const ctx = await b.newContext({ viewport: { width: 400, height: 860 }, serviceWorkers: 'block', ...opts });
    await ctx.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => { (window.__csp = window.__csp || []).push(e.effectiveDirective + ' ' + e.blockedURI); }));
    const seen = { requests: [], reports: [], console: [] };
    await ctx.route('**/*', (route) => {
      const u = route.request().url();
      seen.requests.push(u);
      if (u.startsWith(URL + 'config.js') && config) return route.fulfill({ contentType: 'text/javascript', body: config });
      if (u.startsWith(URL)) return route.continue();
      if (u.startsWith('https://reports.example/')) { seen.reports.push({ body: route.request().postData(), headers: route.request().headers() }); return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }); }
      if (u.startsWith('https://api.example/')) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true}' });
      return route.abort();
    });
    const p = await ctx.newPage();
    require('./lib/ready')(p);
    p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') seen.console.push(m.text()); });
    return { ctx, p, seen };
  };

  /* ---------- 5. No violations on any page ---------- */
  {
    const { ctx, p } = await context(EMPTY);
    for (const f of HTML) {
      await p.goto(URL + f, { waitUntil: 'load' });
      await p.waitForTimeout(f === 'index.html' ? 800 : 300);
      const v = await p.evaluate(() => window.__csp || []);
      check(v.length === 0, f + ': loads with no policy violations', v);
    }
    await ctx.close();
  }

  /* ---------- 6. CSP reports ---------- */
  const hostile = async (p) => {
    await p.evaluate(() => {
      const inject = () => { const s = document.createElement('script'); s.textContent = 'window.__ran = 1'; document.body.appendChild(s); };
      inject(); inject();   // the same violation twice: sent once
      const i = document.createElement('img'); i.src = 'http://tracker.example/pixel.png?user=ada@example.org&code=PIXELCODE#frag'; document.body.appendChild(i);
    });
    await p.waitForTimeout(300);
  };
  {
    const { ctx, p, seen } = await context(EMPTY.replace('flags: {}', 'cspReportUrl: "https://reports.example/csp", flags: {}'));
    await p.goto(URL + 'index.html?email=ada%40example.org#road');
    await hostile(p);
    await p.waitForTimeout(3600);
    check(!seen.requests.some((u) => /csp-reports\.js/.test(u)), 'cspReports off: the reporting module is not fetched');
    check(seen.reports.length === 0, 'cspReports off: nothing is sent', seen.reports.length);
    await ctx.close();
  }
  {
    const { ctx, p, seen } = await context(EMPTY.replace('flags: {}', 'flags: { cspReports: true }'));
    await p.goto(URL + 'index.html');
    await hostile(p);
    await p.waitForTimeout(3600);
    check(seen.requests.some((u) => /csp-reports\.js/.test(u)) && seen.reports.length === 0, 'cspReports on without cspReportUrl: the module loads and sends nothing', seen.reports.length);
    check(seen.console.filter((t) => !/Content Security Policy|Refused to|Service Worker registration blocked/.test(t)).length === 0, 'and logs no other errors or warnings', seen.console);
    await ctx.close();
  }
  {
    const { ctx, p, seen } = await context(EMPTY.replace('flags: {}', 'cspReportUrl: "https://reports.example/csp", flags: { cspReports: true }'));
    await ctx.addCookies([{ name: 'sid', value: 'COOKIESECRET', url: 'https://reports.example/' }]);
    await p.goto(URL + 'index.html?email=ada%40example.org&code=QUERYCODE#invite=HASHCODE');
    const ran = await p.evaluate(() => window.TR && window.TR.ready);
    await hostile(p);
    await p.waitForTimeout(3600);
    const bodies = seen.reports.map((r) => r.body || '');
    const reports = bodies.flatMap((t) => { try { return JSON.parse(t).reports || []; } catch (e) { return []; } });
    check(ran && seen.reports.length >= 1, 'cspReports on: violations are sent to cspReportUrl', seen.reports.length);
    const inline = reports.filter((r) => r.blocked === 'inline'), img = reports.filter((r) => r.directive === 'img-src');
    check(inline.length === 1 && img.length === 1, 'each kind of violation is sent once', reports);
    check(img[0] && img[0].blocked === 'http://tracker.example' && reports.every((r) => r.page === '/index.html'), 'only the blocked origin and the page path are kept', reports);
    const all = bodies.join('\n');
    check(!/ada|example\.org|QUERYCODE|HASHCODE|PIXELCODE|frag|window\.__ran|sample/.test(all), 'no query string, #fragment, email, code or script sample in what is sent', all.slice(0, 400));
    const h = (seen.reports[0] || {}).headers || {};
    check(!h.cookie && !h.referer && /^text\/plain/.test(h['content-type'] || ''), 'sent without cookies or a referrer, as a simple request (no preflight)', h);
    check(bodies.every((t) => { try { const j = JSON.parse(t); return j.v === 1 && /^\d+\.\d+\.\d+$/.test(j.app) && j.reports.every((r) => Object.keys(r).sort().join() === 'blocked,column,directive,disposition,line,page,source,status'); } catch (e) { return false; } }), 'each report has exactly the documented fields', bodies);
    await ctx.close();
  }

  /* ---------- 7. The service worker's cache ---------- */
  {
    const { ctx, p } = await context(null, { serviceWorkers: 'allow' });
    await p.goto(URL);
    const controlled = await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 }).then(() => true, () => false);
    check(controlled, 'the service worker installs and controls the page');
    if (controlled) {
      const TOKEN = '0123abcd-0000-4000-8000-00000000abcd.SIGNATURE_abcdefgh';
      for (const u of ['email-preferences.html?t=' + TOKEN + '&c=all', 'join.html?confirm=CONFIRMTOKEN123', 'verify.html?code=ABCD1234', 'admin/']) { await p.goto(URL + u, { waitUntil: 'load' }); await p.waitForTimeout(300); }
      await p.goto(URL);
      await p.evaluate(() => Promise.all([fetch('https://api.example/rest/v1/progress?select=*').then((r) => r.text()), fetch('content/en/meta.json?v=2').then((r) => r.text())]));
      await p.waitForTimeout(800);
      const keys = await p.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(r.url); return out; });
      check(keys.length > 100, 'the offline copy is cached', keys.length);
      check(!keys.some((k) => !k.startsWith(URL)), 'nothing from another origin is cached (accounts, AI, payments, analytics)', keys.filter((k) => !k.startsWith(URL)));
      check(!keys.some((k) => /\/admin\//.test(k)), 'the admin console is never cached', keys.filter((k) => /\/admin\//.test(k)));
      check(!keys.some((k) => k.includes('?')) && !keys.some((k) => /SIGNATURE|CONFIRMTOKEN/.test(k)), 'no cached address keeps a query string (one-time tokens in email links)', keys.filter((k) => k.includes('?')));
      const offline = await p.evaluate(async () => { const r = await caches.match('email-preferences.html', { ignoreSearch: true }); return !!r; });
      check(offline, 'the pages are still there for offline use, under their plain address');
    }
    await ctx.close();
  }

  await b.close(); web.close();
  for (const w of warns) console.log('warning', w);
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log('All security smoke checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
