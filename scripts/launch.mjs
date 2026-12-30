#!/usr/bin/env node
/* The public launch, in one command (docs/launch.md). Points the whole product at its own domain and opens the public
   pages to search engines. It only edits files in this working copy: it never commits, pushes, deploys or contacts
   anything. Run it on a branch, check what it changed (git diff), run the tests it prints, then commit and merge.

     npm run launch -- --domain pawprentice.com [--dry-run] [--index-drafts none|site|all]

   --domain        the product's own domain, without https:// (the site is served at its root)
   --dry-run       show what would change, change nothing
   --index-drafts  pages whose wording or content is not approved yet (docs/content-review.md) stay noindex, as they do
                   today (none, the default). site: the website's six pages (www/site/) may be indexed with their
                   drafts (config.js seo.siteDrafts). all: every guide too (seo.includeDrafts; not advised: search
                   engines would show health and law content nobody has reviewed)

   What it does (each step is idempotent: a second run changes nothing):
   1. The address, as npm run rebrand -- --domain does it (scripts/rebrand.mjs textRules "contacts" and fileEdits):
      brand.json and config.js siteUrl, config.js appLinkHosts and supportEmail, the support@ and security@ addresses
      (support.html, delete-account.html, security.html, .well-known/security.txt), security-policy.html, the sign-in
      emails' templates, the Workers' SITE_URL and ALLOWED_ORIGINS (the new address first; the old ones stay, so both
      work while people move over) and the Cloudflare forwarding page.
   2. www/CNAME with the domain (GitHub Pages' custom domain file; see docs/launch.md: with the Actions deploy GitHub
      reads the domain from Settings, Pages, so set it there too).
   3. config.js seo: publish and launched on, includeDrafts and siteDrafts from --index-drafts.
   4. The generators, as rebrand runs them: scripts/brand.mjs, seo-pages.mjs (robots.txt, sitemap.xml, the guides, the
      public pages' robots lines and canonical addresses), site-pages.mjs, app-links.mjs, the email Worker's templates,
      sw-list.mjs. Every canonical address, og:url, sitemap entry and structured data comes from brand.json siteUrl.
   5. Checks: the same generators' --check, and no GitHub Pages address left where a person or a crawler would meet it.
   Then a summary: what changed, which pages may now be indexed and which stay private, and what is left to do by hand.

   It never changes: the noindex on the private pages (PRIVATE and KEEP_NOINDEX in scripts/seo-pages.mjs), prices,
   feature flags, launchMode, the app's storage keys or service worker cache names. */
import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";
import * as RB from "./rebrand.mjs";
import { PUBLIC_PAGES, PRIVATE, KEEP_NOINDEX } from "./seo-pages.mjs";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
/* The GitHub Pages address the site has had until the launch. */
export const OLD_SITE = RB.WORKING.siteUrl;
export const DRAFTS = { none: { includeDrafts: false, siteDrafts: false }, site: { includeDrafts: false, siteDrafts: true }, all: { includeDrafts: true, siteDrafts: true } };

/* The generators, in rebrand's order, and their checks. */
const GENERATORS = [["scripts/brand.mjs"], ["scripts/seo-pages.mjs"], ["scripts/site-pages.mjs"], ["scripts/app-links.mjs"], ["worker/email/scripts/build-templates.mjs"], ["scripts/sw-list.mjs"]];
const CHECKS = [["brand:check", "scripts/brand.mjs"], ["seo:check", "scripts/seo-pages.mjs"], ["site:check", "scripts/site-pages.mjs"], ["app-links", "scripts/app-links.mjs"], ["email templates", "worker/email/scripts/build-templates.mjs"], ["sw:check", "scripts/sw-list.mjs"]];

export function parseArgs(argv) {
  const o = { dryRun: false, help: false, indexDrafts: "none" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") o.dryRun = true;
    else if (a === "--help" || a === "-h") o.help = true;
    else if (a === "--domain" || a === "--index-drafts") {
      if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) throw new Error(a + " needs a value");
      o[a === "--domain" ? "domain" : "indexDrafts"] = argv[++i];
    } else throw new Error("unknown option " + a + " (see --help)");
  }
  if (!o.help) {
    if (!o.domain) throw new Error("--domain is required, e.g. --domain pawprentice.com");
    if (!Object.hasOwn(DRAFTS, o.indexDrafts)) throw new Error("--index-drafts must be none, site or all");
    const v = RB.validate({ name: "Launch", domain: o.domain });
    const bad = v.errors.filter((e) => /--domain/.test(e));
    if (bad.length) throw new Error(bad.join("; "));
    o.domain = v.value.domain;
  }
  return o;
}

/* config.js's seo line with the launch's settings; everything else on it (combos) kept. */
export function setSeo(text, drafts) {
  const rx = /^(\s*seo: )\{([^\n]*)\},$/m;
  const m = rx.exec(text);
  if (!m) throw new Error("www/config.js has no one-line seo: { ... } setting to change");
  const combos = /combos: (\[[^\]]*\])/.exec(m[2]);
  return text.replace(rx, `${m[1]}{ publish: true, includeDrafts: ${drafts.includeDrafts}, siteDrafts: ${drafts.siteDrafts}, launched: true${combos ? ", combos: " + combos[1] : ""} },`);
}

const BINARY = /\.(png|jpe?g|gif|webp|ico|icns|mp3|mp4|m4a|aac|wav|ogg|webm|woff2?|ttf|otf|pdf|zip|jar|keystore|jks|p12|car|gz)$/i;
function readText(root, rel) {
  if (BINARY.test(rel)) return null;
  let st; try { st = fs.lstatSync(path.join(root, rel)); } catch { return null; }
  if (!st.isFile() || st.size > 8 * 1024 * 1024) return null;
  const buf = fs.readFileSync(path.join(root, rel));
  return buf.subarray(0, 8000).includes(0) ? null : buf.toString("utf8");
}
const inlineScripts = (html) => [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

/* Every file edit before the generators run: Map(rel -> { text, why }). Writes nothing. */
export function plan(root, o) {
  const brand = JSON.parse(fs.readFileSync(path.join(root, "www/brand.json"), "utf8"));
  const ctx = RB.makeContext({ name: brand.name, short: brand.shortName || brand.name, title: brand.title || brand.name, slug: RB.slugify(brand.name), domain: o.domain }, root);
  const rules = RB.textRules(ctx).filter(([id]) => id === "contacts");
  const edits = RB.fileEdits(ctx);
  const files = new Map();
  const put = (rel, text, why) => { const f = files.get(rel); files.set(rel, { text, why: f ? [...new Set([...f.why, why])] : [why] }); };
  for (const rel of RB.trackedFiles(root)) {
    if (RB.NEVER_REWRITE.some((rx) => rx.test(rel))) continue;
    const old = readText(root, rel);
    if (old === null) continue;
    let s = old;
    for (const [, rx, fn, only] of rules) if (!only || only(rel)) s = s.replace(rx, fn);
    if (s !== old) put(rel, s, "contact addresses");
    if (edits[rel]) { const t = edits[rel](s); if (t !== s) { put(rel, t, "site address"); s = t; } }
    /* A changed inline script would need a new hash in its page's Content-Security-Policy (rebrand handles that); the
       forwarding page has no policy. */
    if (/\.html$/.test(rel) && s !== old && old.includes("'sha256-") && inlineScripts(old).join("\0") !== inlineScripts(s).join("\0")) throw new Error(`${rel}: an inline script would change; its CSP hash needs updating (run npm run rebrand -- --domain instead)`);
  }
  const cfgRel = "www/config.js";
  const cfg0 = files.has(cfgRel) ? files.get(cfgRel).text : readText(root, cfgRel);
  const cfg1 = setSeo(cfg0, DRAFTS[o.indexDrafts]);
  if (cfg1 !== cfg0) put(cfgRel, cfg1, "search engines (seo)");
  const cname = o.domain + "\n";
  if (readText(root, "www/CNAME") !== cname) put("www/CNAME", cname, "GitHub Pages custom domain");
  return { files, ctx };
}

/* Where the GitHub Pages address is still written into something a person or a crawler meets (core/site.js keeps it as
   its fallback on purpose: scripts/rebrand.mjs siteLeft). */
export function leftovers(root) {
  return RB.siteLeft(RB.repoEntries(root), OLD_SITE);
}

function run(root, file, args = []) {
  const r = spawnSync(process.execPath, [file, ...args], { cwd: root, encoding: "utf8" });
  return { ok: r.status === 0, out: ((r.stdout || "") + (r.stderr || "")).trim() };
}
const git = (root, args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });

export const HELP = fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\* ?/, "");

export function main(argv, root = REPO, log = console.log, err = console.error) {
  let o;
  try { o = parseArgs(argv); } catch (e) { err("launch: " + e.message); return 2; }
  if (o.help) { log(HELP); return 0; }
  if (git(root, ["rev-parse", "--is-inside-work-tree"]).status !== 0) { err("launch: this is not a git working copy (it reads the list of files from git)"); return 2; }
  const branch = (git(root, ["rev-parse", "--abbrev-ref", "HEAD"]).stdout || "").trim();
  let p;
  try { p = plan(root, o); } catch (e) { err("launch: " + e.message); return 1; }
  const site = `https://${o.domain}/`;
  log(`Launch: ${p.ctx.oldSiteUrl === site ? "already at" : "from " + p.ctx.oldSiteUrl + " to"} ${site}${o.dryRun ? " (dry run: nothing is changed)" : ""}`);
  if (branch === "main" || branch === "master") log(`  Note: you are on ${branch}. It is safer to run this on a branch (git switch -c launch) and merge it after the tests.`);
  for (const [rel, f] of [...p.files].sort()) log(`  ${o.dryRun ? "would change" : "change"}  ${rel}  (${f.why.join(", ")})`);
  if (!p.files.size) log("  No file needs changing before the generators (already launched at this address?).");
  if (o.dryRun) {
    log("Then it would run: " + GENERATORS.map(([f]) => f).join(", ") + ", and their checks.");
    log("Dry run: nothing was changed.");
    return 0;
  }

  const before = (git(root, ["status", "--porcelain", "--untracked-files=all"]).stdout || "").split("\n").filter(Boolean).sort();
  for (const [rel, { text }] of p.files) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); }
  for (const [file] of GENERATORS) {
    const r = run(root, file);
    if (!r.ok) { err(`launch: ${file} failed:\n${r.out}\nThe files listed above were changed; undo everything with: git checkout -- . && git clean -fd -- www`); return 1; }
  }

  /* What it changed, the checks, and what may be indexed now. */
  const after = (git(root, ["status", "--porcelain", "--untracked-files=all"]).stdout || "").split("\n").filter(Boolean).sort();
  const changed = after.filter((l) => !before.includes(l)).map((l) => l.slice(3)).sort();
  const checks = CHECKS.map(([name, file]) => [name, run(root, file, ["--check"])]);
  const left = leftovers(root);
  const seo = run(root, "scripts/seo-pages.mjs", ["--check"]).out.split("\n")[0];
  const sitePages = run(root, "scripts/site-pages.mjs", ["--check"]).out.split("\n")[0];
  const failed = checks.filter(([, r]) => !r.ok);

  log(changed.length ? `\n${changed.length} files changed by this run (git status and git diff show them; nothing is committed or pushed).` : `\nNothing changed: it was already launched at ${site} with these settings.`);
  if (changed.length) log("  " + changed.slice(0, 40).join("\n  ") + (changed.length > 40 ? `\n  ... and ${changed.length - 40} more` : ""));
  log("\nChecks: " + checks.map(([n, r]) => `${n} ${r.ok ? "passed" : "FAILED"}`).join(", ") + (left.length ? `; ${left.length} places still have the GitHub Pages address` : "; no GitHub Pages address left"));
  for (const [n, r] of failed) err(`  ${n}:\n    ${r.out.split("\n").slice(0, 8).join("\n    ")}`);
  for (const x of left.slice(0, 20)) err(`  old address  ${x.path}:${x.line}  ${x.text}`);
  log(`\nSearch engines:\n  ${seo}\n  ${sitePages}\n  Indexable now: ${PUBLIC_PAGES.map((x) => site + (x === "index.html" ? "" : x)).join(", ")}` +
    (o.indexDrafts === "none" ? "\n  Guides and website pages: only those whose content is approved (none of them until the reviews are in; --index-drafts site or all changes that)." : ""));
  log("  Private (robots.txt disallows them, and they keep noindex): " + PRIVATE.map(([x]) => "/" + x).join(", "));
  log("  Reachable but noindex: " + KEEP_NOINDEX.join(", "));
  log(`\nNext (docs/launch.md, "Launch day"):
  1. Run the tests: npm test, node --test tests/launch.test.mjs tests/seo.test.mjs tests/site.test.mjs, and npm run golive:check.
  2. Commit and merge into main (the Pages workflow deploys main).
  3. By hand: GitHub, Settings, Pages, Custom domain: ${o.domain}, then Enforce HTTPS; the DNS records at the registrar;
     Supabase Auth URL configuration (Site URL ${site} and the redirect address); the Workers redeployed for the new
     ALLOWED_ORIGINS; the support@ and security@ mailboxes at ${o.domain}; Google Search Console with the three sitemaps.`);
  return failed.length || left.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
