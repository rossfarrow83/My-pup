/* npm run launch (scripts/launch.mjs; docs/launch.md), run on a throwaway copy of this repository: never on the
   repository itself, whose www/ stays as shipped (noindex) until launch day.
     1. the input checks and the config.js edit on their own;
     2. on a copy (its own git repository): a dry run changes nothing; the real run with --domain pawprentice.com points
        every address at https://pawprentice.com/ (brand.json, config.js, canonical addresses, og:url, sitemaps,
        robots.txt, security.txt, the support and security addresses, the sign-in emails, the Workers' allowed origins),
        writes www/CNAME, opens only the public pages to search engines and keeps every private one noindex and
        disallowed; seo:check, site:check, sw:check and brand:check pass; no GitHub Pages address is left; a second run
        changes nothing; --index-drafts site opens the website's six pages only; a staging copy of the result is noindex
        everywhere; the search and website tests (tests/seo.test.mjs, tests/site.test.mjs) pass on the launched copy;
     3. base paths: nothing in the app needs to live at /My-pup/ or at a domain root (relative addresses only; the
        manifest's scope and start address and the service worker's scope are the folder the app is served from).
        tests/launch.js loads the app at both in a browser.
   Run with: node --test tests/launch.test.mjs */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync, spawnSync } from "child_process";
import { fileURLToPath } from "url";
import * as LA from "../scripts/launch.mjs";
import { PUBLIC_PAGES, PRIVATE, KEEP_NOINDEX, launchRobots } from "../scripts/seo-pages.mjs";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOMAIN = "pawprentice.com", SITE = "https://pawprentice.com/";
const OLD_BARE = LA.OLD_SITE.replace(/^https?:\/\//, "");
let COPY;
const git = (...a) => execFileSync("git", a, { cwd: COPY, encoding: "utf8" }).trim();
const launch = (...a) => spawnSync(process.execPath, ["scripts/launch.mjs", ...a], { cwd: COPY, encoding: "utf8" });
const read = (rel, root = COPY) => fs.readFileSync(path.join(root, rel), "utf8");
const robotsOf = (html) => (/<meta name="robots" content="([^"]*)">/.exec(html) || [])[1];
const htmlUnder = (root, dir) => fs.readdirSync(path.join(root, dir), { recursive: true }).map(String).filter((f) => f.endsWith(".html")).map((f) => path.posix.join(dir, f.split(path.sep).join("/")));

/* ---------- 1. input ---------- */

test("input: --domain is required and must be a bare domain of the product's own; --index-drafts none, site or all", () => {
  assert.throws(() => LA.parseArgs([]), /--domain is required/);
  assert.throws(() => LA.parseArgs(["--domain", "https://pawprentice.com/"]), /domain only/);
  assert.throws(() => LA.parseArgs(["--domain", "not a domain"]), /not a domain/);
  assert.throws(() => LA.parseArgs(["--domain", "rossfarrow83.github.io"]), /github\.io/);
  assert.throws(() => LA.parseArgs(["--domain", DOMAIN, "--index-drafts", "some"]), /none, site or all/);
  assert.throws(() => LA.parseArgs(["--domain", DOMAIN, "--push"]), /unknown option/);
  assert.throws(() => LA.parseArgs(["--domain"]), /needs a value/);
  assert.deepEqual(LA.parseArgs(["--domain", "PawPrentice.com", "--dry-run"]), { dryRun: true, help: false, indexDrafts: "none", domain: DOMAIN });
  assert.equal(LA.parseArgs(["--help"]).help, true);
  assert.match(LA.HELP, /npm run launch -- --domain/);
});

test("config.js: the seo line gets publish and launched, drafts as asked, combos kept; the same twice", () => {
  const src = read("www/config.js", REPO);
  const a = LA.setSeo(src, LA.DRAFTS.none);
  assert.match(a, /\n {2}seo: \{ publish: true, includeDrafts: false, siteDrafts: false, launched: true, combos: \["eng", "sco", "wal", "ni"\] \},\n/);
  assert.equal(LA.setSeo(a, LA.DRAFTS.none), a, "idempotent");
  assert.match(LA.setSeo(a, LA.DRAFTS.site), /seo: \{ publish: true, includeDrafts: false, siteDrafts: true, launched: true/);
  assert.match(LA.setSeo(a, LA.DRAFTS.all), /seo: \{ publish: true, includeDrafts: true, siteDrafts: true, launched: true/);
  assert.equal(a.replace(/\n {2}seo: [^\n]*/, ""), src.replace(/\n {2}seo: [^\n]*/, ""), "nothing else in config.js changes");
  assert.throws(() => LA.setSeo("window.TR_CONFIG = {};", LA.DRAFTS.none), /no one-line seo/);
});

test("the repository itself is not launched: www/ is as shipped (noindex, robots.txt closed, no CNAME)", () => {
  assert.match(read("www/config.js", REPO), /\n {2}seo: \{ publish: false, includeDrafts: false, combos: /, "seo as shipped (siteDrafts and launched default to false)");
  assert.equal(read("www/robots.txt", REPO).replace(/^#.*\n/gm, ""), "User-agent: *\nDisallow: /\n");
  assert.ok(!fs.existsSync(path.join(REPO, "www/CNAME")) && !fs.existsSync(path.join(REPO, "www/sitemap.xml")));
  for (const f of PUBLIC_PAGES) assert.equal(robotsOf(read("www/" + f, REPO)), "noindex, nofollow", f);
  assert.equal(JSON.parse(read("www/brand.json", REPO)).siteUrl, LA.OLD_SITE);
});

/* ---------- 2. on a copy ---------- */

before(() => {
  COPY = fs.mkdtempSync(path.join(os.tmpdir(), "launch-"));
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: REPO, encoding: "utf8" }).split("\0").filter(Boolean);
  for (const rel of files) {
    const from = path.join(REPO, rel);
    let st; try { st = fs.lstatSync(from); } catch { continue; }
    const to = path.join(COPY, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (st.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(from), to); else if (st.isFile()) fs.copyFileSync(from, to);
  }
  for (const a of [["init", "-q", "-b", "main"], ["config", "user.email", "launch-test@example.test"], ["config", "user.name", "Launch test"], ["config", "commit.gpgsign", "false"], ["add", "-A"], ["commit", "-q", "-m", "base"], ["switch", "-q", "-c", "launch"]]) git(...a);
  if (fs.existsSync(path.join(REPO, "node_modules"))) { fs.symlinkSync(path.join(REPO, "node_modules"), path.join(COPY, "node_modules")); fs.appendFileSync(path.join(COPY, ".git/info/exclude"), "node_modules\n"); }
});
after(() => { if (COPY && !process.env.LAUNCH_KEEP) fs.rmSync(COPY, { recursive: true, force: true }); else if (COPY) console.log("kept " + COPY); });

test("a dry run changes nothing and lists what would change", () => {
  const r = launch("--domain", DOMAIN, "--dry-run");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(git("status", "--porcelain"), "", "no file changed");
  for (const f of ["www/brand.json", "www/config.js", "www/CNAME", "www/support.html", "worker/email/wrangler.toml"]) assert.match(r.stdout, new RegExp("would change {2}" + f.replace(/\./g, "\\.")));
  assert.match(r.stdout, /Dry run: nothing was changed\./);
});

test("the real run: every address at the new domain, CNAME, only the public pages open to search engines", () => {
  const r = launch("--domain", DOMAIN);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Checks: brand:check passed, seo:check passed, site:check passed, app-links passed, email templates passed, sw:check passed; no GitHub Pages address left/);
  assert.match(r.stdout, /Indexable now: https:\/\/pawprentice\.com\/, https:\/\/pawprentice\.com\/join\.html/);
  assert.doesNotMatch(git("log", "--oneline"), /launch/i, "nothing committed");
  assert.equal(git("rev-parse", "--abbrev-ref", "HEAD"), "launch");

  /* (a) the address */
  assert.equal(JSON.parse(read("www/brand.json")).siteUrl, SITE);
  const cfg = read("www/config.js");
  assert.match(cfg, /siteUrl: "https:\/\/pawprentice\.com\/"/);
  assert.match(cfg, /supportEmail: "support@pawprentice\.com"/);
  assert.match(cfg, /appLinkHosts: \["pawprentice\.com"\]/);
  assert.match(cfg, /seo: \{ publish: true, includeDrafts: false, siteDrafts: false, launched: true,/);
  assert.match(cfg, /signupMode: "open"/, "sign-up is not changed by the launch (docs/invite-signup.md)");
  assert.match(read("www/.well-known/security.txt"), /Contact: mailto:security@pawprentice\.com/);
  assert.match(read("www/.well-known/security.txt"), /https:\/\/pawprentice\.com\//);
  for (const f of ["www/support.html", "www/delete-account.html"]) assert.match(read(f), /support@pawprentice\.com/, f);
  assert.match(read("www/security.html"), /security@pawprentice\.com/);
  for (const f of ["www/support.html", "www/delete-account.html", "www/security.html", "www/.well-known/security.txt", "www/config.js"]) assert.doesNotMatch(read(f), /trialrun\.example/, f);
  for (const w of ["ask", "email", "insurer", "payments", "reports"]) {
    const t = read(`worker/${w}/wrangler.toml`);
    const origins = (/^ALLOWED_ORIGINS = "([^"]*)"/m.exec(t) || [])[1];
    if (origins !== undefined) assert.ok(origins.split(",")[0] === "https://pawprentice.com" && origins.includes("https://rossfarrow83.github.io"), `${w}: the new origin first, the old one kept for the switch-over (${origins})`);
    const su = (/^SITE_URL = "([^"]*)"/m.exec(t) || [])[1];
    if (su !== undefined) assert.equal(su, SITE, w + " SITE_URL");
  }
  for (const n of ["confirm_signup", "magic_link"]) assert.doesNotMatch(read(`worker/email/auth-templates/${n}.html`), new RegExp(OLD_BARE.replace(/[./]/g, "\\$&")), n);
  /* canonical, og:url, structured data, sitemaps: all from brand.json */
  const guide = read("www/guides/labrador-retriever.html");
  assert.match(guide, /<link rel="canonical" href="https:\/\/pawprentice\.com\/guides\/labrador-retriever\.html">/);
  assert.match(guide, /<meta property="og:url" content="https:\/\/pawprentice\.com\/guides\/labrador-retriever\.html">/);
  assert.match(read("www/site/index.html"), /<link rel="canonical" href="https:\/\/pawprentice\.com\/site\/">/);
  const left = [];
  for (const rel of git("ls-files", "-co", "--exclude-standard", "www").split("\n")) {
    if (!rel || /\.(png|webp|jpe?g|woff2|mp3|mp4|ico)$/.test(rel) || rel === "www/js/app/core/site.js") continue;
    if (read(rel).includes(OLD_BARE)) left.push(rel);
  }
  assert.deepEqual(left, [], "no GitHub Pages address left in www/ (core/site.js keeps it as its fallback only)");

  /* (b) CNAME at the root of what pages.yml publishes (www/ copied into _site/, non-hidden files packed) */
  assert.equal(read("www/CNAME"), DOMAIN + "\n");
  const pages = read(".github/workflows/pages.yml");
  assert.match(pages, /cp -R www\/\. _site\//);
  assert.doesNotMatch(pages, /exclude=CNAME/);

  /* (c) public pages indexable with their address; private ones untouched */
  for (const f of PUBLIC_PAGES) {
    const html = read("www/" + f);
    assert.equal(robotsOf(html), "index, follow", f);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://pawprentice\\.com/${f === "index.html" ? "" : f.replace(".", "\\.")}">`), f);
  }
  const shipped = (rel) => read(rel, REPO);
  for (const f of ["admin/index.html", "partners/index.html", "verify.html", "email-preferences.html", ...KEEP_NOINDEX]) {
    assert.match(robotsOf(read("www/" + f)), /noindex/, f + " stays noindex");
    assert.equal(read("www/" + f), shipped("www/" + f), f + " is not changed at all");
  }
  /* guides and website pages: nothing approved yet, so all still noindex (the content review gate) */
  for (const f of [...htmlUnder(path.join(COPY, "www"), "guides"), ...htmlUnder(path.join(COPY, "www"), "site")]) assert.equal(robotsOf(read("www/" + f)), "noindex, nofollow", f);

  /* (d) robots.txt and the sitemaps */
  const robots = read("www/robots.txt");
  assert.equal(robots, launchRobots(SITE));
  for (const [p] of PRIVATE) assert.match(robots, new RegExp("^Disallow: /" + p.replace(/[.*?]/g, "\\$&") + "$", "m"), p);
  assert.match(robots, /^Allow: \/$/m);
  assert.doesNotMatch(robots, /^Disallow: \/$/m, "the site is no longer closed");
  for (const s of ["sitemap.xml", "guides/sitemap.xml", "site/sitemap.xml"]) assert.match(robots, new RegExp(`^Sitemap: https://pawprentice\\.com/${s.replace(".", "\\.")}$`, "m"));
  const sm = read("www/sitemap.xml");
  assert.deepEqual([...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), PUBLIC_PAGES.map((f) => SITE + (f === "index.html" ? "" : f)));

  /* (e) manifest and service worker: relative, so the app works at the domain root and at /My-pup/ */
  const mf = JSON.parse(read("www/manifest.webmanifest"));
  assert.equal(mf.start_url, "./"); assert.equal(mf.scope, "./");

  /* the generators' checks, run here too */
  for (const s of ["scripts/seo-pages.mjs", "scripts/site-pages.mjs", "scripts/sw-list.mjs", "scripts/brand.mjs"]) {
    const c = spawnSync(process.execPath, [s, "--check"], { cwd: COPY, encoding: "utf8" });
    assert.equal(c.status, 0, s + ": " + c.stdout + c.stderr);
  }
  git("add", "-A"); git("commit", "-q", "-m", "launch");
});

test("a second run changes nothing", () => {
  const head = git("rev-parse", "HEAD");
  const r = launch("--domain", DOMAIN);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Launch: already at https:\/\/pawprentice\.com\//);
  assert.match(r.stdout, /Nothing changed/);
  assert.equal(git("status", "--porcelain"), "", "the working copy is exactly as after the first run");
  assert.equal(git("rev-parse", "HEAD"), head);
});

test("the search and website tests pass on the launched copy (their launched state)", () => {
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;   /* a test run of its own, reporting as usual */
  const r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "tests/seo.test.mjs", "tests/site.test.mjs"], { cwd: COPY, encoding: "utf8", env });
  assert.equal(r.status, 0, (r.stdout + r.stderr).split("\n").filter((l) => /not ok|fail|Error|expected|actual/i.test(l)).slice(0, 40).join("\n"));
  assert.match(r.stdout, /launched \(npm run launch\)/);
  assert.match(r.stdout, /launched and up to date/);
});

test("a staging copy of the launched site is noindex everywhere (scripts/stage.mjs)", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "launch-stage-"));
  try {
    const r = spawnSync(process.execPath, ["scripts/stage.mjs", "--from", "www", "--out", path.join(out, "staging"), "--overlay", "deploy/staging.json", "--label", "test"], { cwd: COPY, encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const dir = path.join(out, "staging");
    for (const f of [...fs.readdirSync(dir).filter((x) => x.endsWith(".html")), ...htmlUnder(dir, "guides"), ...htmlUnder(dir, "site")]) {
      const m = robotsOf(fs.readFileSync(path.join(dir, f), "utf8"));
      if (m !== undefined) assert.equal(m, "noindex, nofollow", "staging/" + f);
    }
    assert.equal(robotsOf(fs.readFileSync(path.join(dir, "index.html"), "utf8")), "noindex, nofollow", "the app's start page too");
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test("--index-drafts site: the website's six pages become indexable, the guides do not; then back to none", () => {
  let r = launch("--domain", DOMAIN, "--index-drafts", "site");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(read("www/config.js"), /seo: \{ publish: true, includeDrafts: false, siteDrafts: true, launched: true,/);
  /* the German and Welsh pages stay noindex while config.js flags.siteLangs is off (docs/sitelangs.md) */
  for (const f of htmlUnder(path.join(COPY, "www"), "site")) assert.equal(robotsOf(read("www/" + f)), /^site\/(de|cy)\//.test(f) ? "noindex, nofollow" : "index, follow", f);
  assert.equal([...read("www/site/sitemap.xml").matchAll(/<url>/g)].length, 6);
  for (const f of htmlUnder(path.join(COPY, "www"), "guides")) assert.equal(robotsOf(read("www/" + f)), "noindex, nofollow", f);
  r = launch("--domain", DOMAIN);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(git("status", "--porcelain"), "", "running it again without the option puts everything back");
});

/* ---------- 3. base paths ---------- */

test("base paths: the app needs no particular folder (relative addresses, relative manifest and service worker)", () => {
  const www = path.join(REPO, "www");
  const files = fs.readdirSync(www, { recursive: true }).map(String).map((f) => f.split(path.sep).join("/"))
    .filter((f) => /\.(html|js|css|webmanifest)$/.test(f) && !/^(guides|site|vendor)\//.test(f));
  const bad = [];
  for (const f of files) {
    const s = fs.readFileSync(path.join(www, f), "utf8");
    for (const m of s.matchAll(/\b(?:src|href|action)=["']\/(?!\/)[^"']*["']|url\(\s*["']?\/(?!\/)[^)]*\)|(?:fetch|import|register)\(\s*["'`]\/(?!\/)[^"'`]*["'`]/g)) bad.push(`${f}: ${m[0].slice(0, 80)}`);
    /* the address itself is a setting (brand.json, config.js siteUrl) or a fallback (core/site.js), never a path */
    if (/My-pup/.test(s) && !["js/app/core/site.js", "brand.json", "config.js", "security-policy.html", "js/cloud.js", ".well-known/security.txt"].includes(f)) bad.push(`${f}: names /My-pup/`);
  }
  assert.deepEqual(bad, [], "no address from the root of the host, and no /My-pup/ folder written into the app");
  assert.match(fs.readFileSync(path.join(www, "js/app/main.js"), "utf8"), /navigator\.serviceWorker\.register\("sw\.js"\)/, "the service worker is registered by a relative address: its scope is the app's folder");
  const mf = JSON.parse(fs.readFileSync(path.join(www, "manifest.webmanifest"), "utf8"));
  assert.equal(mf.start_url, "./"); assert.equal(mf.scope, "./");
  assert.match(fs.readFileSync(path.join(www, "js/app/core/site.js"), "utf8"), /TR_CONFIG && window\.TR_CONFIG\.siteUrl/, "links that leave the phone use config.js siteUrl");
});
