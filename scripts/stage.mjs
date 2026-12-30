#!/usr/bin/env node
/* Builds a staging (or preview) copy of the web app: www/ as it is, plus the settings in an overlay file
   (deploy/staging.json), a visible "Staging" label, its own offline caches and its own remote switches (docs/release.md).

     node scripts/stage.mjs --out _site/staging                      staging copy of www/, with deploy/staging.json
     node scripts/stage.mjs --from other/www --out DIR --label TEXT  another checkout's www/ (the staging branch)
     node scripts/stage.mjs --out DIR --set siteUrl=                 override one config.js setting (repeatable)

   The overlay: { config: { setting: value }, flags: { flag: value }, flagsIf: { setting: { flag: value } },
   remoteFlags: { flags: {...} }, banner: "Staging" (false: no label) }.
   - A config value "$NAME" is read from the environment variable NAME (empty when unset, which leaves that service
     off), so the workflow can pass repository variables without writing them into the repo.
   - flagsIf switches flags on only when that setting ended up non-empty (payments only with a payments Worker...).
   - Nothing here is secret: config.js ships to every browser. Never put a secret key in the overlay or a variable it reads. */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const all = (n) => args.flatMap((a, i) => (a === n ? [args[i + 1]] : []));
const FROM = path.resolve(opt("--from", path.join(ROOT, "www")));
const OUT = opt("--out") ? path.resolve(opt("--out")) : null;
const OVERLAY = path.resolve(opt("--overlay", path.join(ROOT, "deploy/staging.json")));
const LABEL = opt("--label", "");
if (!OUT) { console.error("stage: --out DIR is required"); process.exit(1); }
if (!fs.existsSync(path.join(FROM, "index.html"))) { console.error("stage: no index.html in " + FROM); process.exit(1); }
if (OUT === FROM || OUT.startsWith(FROM + path.sep)) { console.error("stage: --out must be outside " + FROM); process.exit(1); }

const overlay = JSON.parse(fs.readFileSync(OVERLAY, "utf8"));
const env = (v) => (typeof v === "string" && /^\$[A-Z0-9_]+$/.test(v) ? process.env[v.slice(1)] || "" : v);
const config = {};
for (const [k, v] of Object.entries(overlay.config || {})) config[k] = env(v);
for (const s of all("--set")) { const i = s.indexOf("="); if (i > 0) config[s.slice(0, i)] = s.slice(i + 1); }
const flags = Object.assign({}, overlay.flags || {});
for (const [setting, extra] of Object.entries(overlay.flagsIf || {})) {
  const v = config[setting];
  if (typeof v === "string" ? v.trim() : v) Object.assign(flags, extra);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(FROM, OUT, { recursive: true });

/* config.js: the overlay's settings and flags over the shipped ones. flags.js still checks every flag's type. */
const cfgFile = path.join(OUT, "config.js");
fs.appendFileSync(cfgFile, `
/* Staging settings, added by scripts/stage.mjs from ${path.relative(ROOT, OVERLAY)}${LABEL ? " (" + LABEL.replace(/\*\//g, "") + ")" : ""}. */
(function (c, set, flags) {
  Object.keys(set).forEach(function (k) { c[k] = set[k]; });
  c.flags = c.flags || {};
  Object.keys(flags).forEach(function (k) { c.flags[k] = flags[k]; });
})(window.TR_CONFIG, ${JSON.stringify(config)}, ${JSON.stringify(flags)});
`);

/* Its own remote switches. */
if (overlay.remoteFlags) fs.writeFileSync(path.join(OUT, "flags.json"), JSON.stringify(overlay.remoteFlags, null, 2) + "\n");

/* A label on every app page, so nobody mistakes staging for the live app. Plain HTML and an inline style (the
   Content-Security-Policy allows inline styles, not inline scripts). It does not catch clicks. */
const version = (() => { try { return /APP_VERSION = "([^"]+)"/.exec(fs.readFileSync(path.join(FROM, "js/app/core/version.js"), "utf8"))[1]; } catch (e) { return ""; } })();
const text = [overlay.banner || "Staging", version && "v" + version, LABEL].filter(Boolean).join(" · ");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const badge = `<div id="staging-label" role="note" style="position:fixed;top:0;right:0;z-index:2147483647;pointer-events:none;background:#7a2e00;color:#fff;font:600 11px/1.4 system-ui,sans-serif;padding:2px 8px;border-bottom-left-radius:6px;opacity:.92">${esc(text)}</div>`;
let labelled = 0;
for (const f of overlay.banner === false ? [] : fs.readdirSync(OUT).filter((f) => f.endsWith(".html"))) {
  const file = path.join(OUT, f), html = fs.readFileSync(file, "utf8");
  const out = html.replace(/<body([^>]*)>/, (m) => m + "\n" + badge);
  if (out !== html) { fs.writeFileSync(file, out); labelled++; }
}

/* Search pages (www/guides/, docs/seo.md): a staging or preview copy is never to be indexed, whatever the live site's
   config.js seo says, so every page there is noindex (its canonical address still points at the live page). */
/* The public website (www/site/, docs/site.md) likewise, and the app's own pages, which lose their noindex at the launch
   (config.js seo.launched, docs/launch.md). */
const pagesIn = (dir, deep) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: deep }).map(String).filter((f) => f.endsWith(".html")).map((f) => path.join(dir, f)) : []);
for (const file of [...pagesIn(path.join(OUT, "guides"), true), ...pagesIn(path.join(OUT, "site"), true), ...pagesIn(OUT, false)]) {
  const html = fs.readFileSync(file, "utf8");
  const out = html.replace(/<meta name="robots" content="[^"]*">/, '<meta name="robots" content="noindex, nofollow">');
  if (out !== html) fs.writeFileSync(file, out);
}

/* Offline caches: the browser keeps one set per site, and staging shares the live site's address. Staging's service
   worker uses its own cache names and only ever deletes its own, so it never empties the live app's offline copy. */
const swFile = path.join(OUT, "sw.js");
if (fs.existsSync(swFile)) {
  let sw = fs.readFileSync(swFile, "utf8");
  const before = sw;
  sw = sw.replace(/const CACHE = "trialrun-shell-/, 'const CACHE = "trialrun-staging-shell-')
    .replace(/const MEDIA = "trialrun-media"/, 'const MEDIA = "trialrun-staging-media"')
    .replace(/keys\.filter\(\(k\) => k !== CACHE && k !== MEDIA\)/, 'keys.filter((k) => k.startsWith("trialrun-staging-") && k !== CACHE && k !== MEDIA)');
  if ((sw.match(/trialrun-staging-/g) || []).length < 3) { console.error("stage: sw.js has changed shape; update the cache renaming in scripts/stage.mjs"); process.exit(1); }
  if (sw !== before) fs.writeFileSync(swFile, sw);
}

console.log(`Staged ${path.relative(ROOT, FROM) || FROM} -> ${path.relative(ROOT, OUT) || OUT}: ${Object.keys(config).filter((k) => config[k] !== "").length} settings, flags ${JSON.stringify(flags)}, label "${text}" on ${labelled} pages.`);
