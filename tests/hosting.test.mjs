/* Launch hosting, without a browser (docs/hosting-cloudflare.md, docs/launch-capacity.md):
   - deploy/cloudflare/_headers: cache rules (no-cache for the shell, the service worker, config.js, the status page and
     the remote switches; a year for fonts; a week for icons and the lesson clips; the app's code and content left to
     the default revalidation), each path's Cache-Control from one rule only, security headers on every path beside
     the pages' own Content-Security-Policy <meta>, flags.json readable by the apps;
   - deploy/cloudflare/_redirects: well-formed;
   - .github/workflows/cloudflare-pages.yml: inert without its repository variable, actions pinned, Wrangler pinned;
   - the lesson clips are never pre-cached and their player fetches nothing before a play;
   - the service worker keeps redirect-free copies (a host that drops ".html");
   - core/site.js takes the live address from config.js siteUrl;
   - scripts/load-check.mjs: the header parser and the estimate's arithmetic.
   Run with: node --test tests/hosting.test.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";
import { parseHeaders, headersFor, matches, maxAge, estimate, firstScreen, shellList } from "../scripts/load-check.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const RULES = parseHeaders(read("deploy/cloudflare/_headers"));
const cc = (p) => (headersFor(RULES, p)["cache-control"] || {}).value;

test("_headers: the shell, the service worker, config.js, the status page and the remote switches are always checked", () => {
  for (const p of ["/", "/index.html", "/sw.js", "/config.js", "/status.html", "/flags.json"]) assert.equal(cc(p), "no-cache", p);
  assert.equal(cc("/admin/index.html"), "no-store");
});

test("_headers: long cache only for files that never change in place; the app's code and content revalidate", () => {
  assert.ok(maxAge(cc("/fonts/atkinson-hyperlegible-400-latin.woff2")) >= 31536000 && /immutable/.test(cc("/fonts/x.woff2")));
  assert.equal(maxAge(cc("/icons/icon-192.png")), 604800);
  for (const p of ["/video/lessons/puppy/lesson-1/clip.mp4", "/video/lessons/kitten/lesson-12/de/captions.vtt", "/video/lessons/puppy/lesson-1/poster.jpg"]) assert.equal(maxAge(cc(p)), 604800, p);
  for (const p of ["/js/app/main.js", "/js/app/core/flags.js", "/css/base.css", "/content/en/strings.json", "/brand.json", "/join.html", "/js/status.js"]) assert.equal(cc(p), undefined, p + " keeps the default (revalidated with its ETag)");
});

test("_headers: every path gets its Cache-Control from one rule at most (Cloudflare joins repeated headers)", () => {
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else files.push("/" + path.relative(WWW, p).split(path.sep).join("/")); } };
  walk(WWW);
  for (const p of files.concat(["/"])) for (const [k, v] of Object.entries(headersFor(RULES, p))) assert.equal(v.rules, 1, `${p}: ${k} set by ${v.rules} rules`);
});

test("_headers: security headers on every path, beside each page's own CSP <meta>", () => {
  for (const p of ["/", "/index.html", "/join.html", "/admin/index.html", "/js/app/main.js", "/status.html"]) {
    const h = headersFor(RULES, p);
    assert.equal(h["content-security-policy"].value, "frame-ancestors 'none'", p);
    assert.equal(h["x-frame-options"].value, "DENY");
    assert.equal(h["x-content-type-options"].value, "nosniff");
    assert.ok(h["referrer-policy"] && h["strict-transport-security"] && h["permissions-policy"]);
  }
  /* the header carries only what a <meta> cannot; the policy itself stays in each page */
  const pages = fs.readdirSync(WWW).filter((f) => f.endsWith(".html")).concat(["admin/index.html", "partners/index.html"]);
  for (const f of pages) assert.match(fs.readFileSync(path.join(WWW, f), "utf8"), /<meta http-equiv="Content-Security-Policy" content="default-src/, f);
  /* nothing the app uses is switched off */
  const pp = headersFor(RULES, "/")["permissions-policy"].value;
  for (const api of ["clipboard", "web-share", "fullscreen", "autoplay", "picture-in-picture", "payment"]) assert.ok(!pp.includes(api), api);
  assert.equal(headersFor(RULES, "/flags.json")["access-control-allow-origin"].value, "*", "the apps read the live flags.json from their own origin");
});

test("_headers: the splat matches like Cloudflare's; patterns point at real files", () => {
  assert.ok(matches("/video/lessons/*", "/video/lessons/a/b/c.mp4") && !matches("/video/lessons/*", "/video/x.mp4") && matches("/", "/") && !matches("/", "/a"));
  for (const r of RULES) {
    if (r.pattern === "/*" || r.pattern === "/") continue;
    const base = r.pattern.replace(/\*$/, "").replace(/^\//, "");
    assert.ok(fs.existsSync(path.join(WWW, base)), r.pattern);
  }
  assert.throws(() => parseHeaders("  Orphan: header"));
});

test("_redirects: source, target and a redirect status on each line", () => {
  const lines = read("deploy/cloudflare/_redirects").split("\n").filter((l) => l.trim() && !l.startsWith("#"));
  assert.ok(lines.length >= 1);
  for (const l of lines) { const f = l.trim().split(/\s+/); assert.equal(f.length, 3, l); assert.match(f[0], /^\//); assert.match(f[1], /^\//); assert.match(f[2], /^30[1278]$/); }
});

test("the Cloudflare Pages workflow is inert until its variable is set, with pinned actions and Wrangler", () => {
  const wf = read(".github/workflows/cloudflare-pages.yml");
  const jobs = wf.split(/\njobs:\n/)[1].split(/\n  (?=[a-z][\w-]*:\n)/).filter((j) => j.trim());
  assert.ok(jobs.length >= 1);
  for (const j of jobs) assert.match(j, /\n    if: \$\{\{ vars\.CLOUDFLARE_PAGES_PROJECT != '' \}\}\n/);
  for (const m of wf.matchAll(/uses: ([^\s]+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, m[1]);
  assert.match(wf, /wrangler@\d+\.\d+\.\d+ pages deploy _site/);
  assert.match(wf, /cp deploy\/cloudflare\/_headers deploy\/cloudflare\/_redirects _site\//);
  assert.ok(!/echo[^\n]*secrets\./.test(wf), "no secret is printed");
  assert.match(wf, /^permissions:\n  contents: read$/m);
});

test("lesson clips: never pre-cached, and the player fetches nothing before a play", () => {
  assert.ok(!shellList().some((f) => f.startsWith("video/")));
  const src = fs.readFileSync(path.join(WWW, "js/app/features/lessonclips/index.js"), "utf8");
  assert.match(src, /<video class="lclip-video" controls playsinline preload="none"/);
  assert.ok(!/preload="(auto|metadata)"/.test(src));
});

test("the service worker keeps redirect-free copies, on install and as it goes", () => {
  const sw = fs.readFileSync(path.join(WWW, "sw.js"), "utf8");
  assert.match(sw, /const plain = async \(res\) => \(res\.redirected \? new Response/);
  assert.match(sw, /c\.addAll\(SHELL\)\.then\(\(\) => Promise\.all\(SHELL\.filter\(\(u\) => \/\\\.html\$\/\.test\(u\)\)/);
  assert.match(sw, /r && r\.redirected \? plain\(r\)\.then\(\(x\) => Promise\.all\(\[c\.put\(u, x\.clone\(\)\), c\.put\(r\.url, x\)\]\)\)/);
  assert.match(sw, /await plain\(copy\)/);
});

test("core/site.js: the live address from config.js siteUrl, else the GitHub Pages one", () => {
  const src = fs.readFileSync(path.join(WWW, "js/app/core/site.js"), "utf8").replace(/export const /g, "var ");
  const run = (siteUrl) => { const ctx = { window: { TR_CONFIG: siteUrl === undefined ? {} : { siteUrl } }, location: { protocol: "https:", hostname: "x" } }; vm.runInNewContext(src, ctx); return ctx.HOSTED; };
  assert.equal(run("https://trialrun.example/"), "https://trialrun.example/");
  assert.equal(run("https://rossfarrow83.github.io/My-pup/"), "https://rossfarrow83.github.io/My-pup/");
  for (const bad of [undefined, "", "http://trialrun.example/", "https://trialrun.example", "javascript:alert(1)//", "https://a.example/x?y/"]) assert.equal(run(bad), "https://rossfarrow83.github.io/My-pup/", String(bad));
});

test("load check: the first screen from the code, and the estimate's arithmetic", () => {
  const fsList = firstScreen();
  for (const f of ["index.html", "js/app/main.js", "js/app/core/flags.js", "config.js", "content/en/strings.json", "css/base.css"]) assert.ok(fsList.includes(f), f);
  assert.ok(!fsList.some((f) => /features\/(status|payments|lessonclips)\//.test(f)), "no flag-gated module (main.js loads them with import())");
  const e = estimate({ first: 2e6, repeat: 50e3, clip: 1.2e6 }, { users: 10000, repeat: 3, clips: 2, clipFactor: 2 });
  assert.equal(e.parts.repeat, 150e3);
  assert.equal(e.parts.clips, 4.8e6);
  assert.equal(e.perUser, 2e6 + 150e3 + 4.8e6);
  assert.equal(e.total, e.perUser * 10000);
});
