#!/usr/bin/env node
/* Keeps the offline file list in www/sw.js (SHELL) in step with the files the app needs.
     node scripts/sw-list.mjs          rewrite SHELL in www/sw.js, and bump CACHE when the list changed
     node scripts/sw-list.mjs --check  exit 1 if www/sw.js is out of date (run in CI)
   What goes in: the pages and their scripts, the styles, every app module (www/js/app), every content file
   (www/content), brand.json, icons for the home screen, and the fonts. Media files never go in (see sw.js), and neither
   does the admin console (www/admin/, www/js/admin/), which sw.js never caches. Nor do the search pages (www/guides/)
   and their wording (content/<locale>/seo.json), nor the public website (www/site/) and its wording
   (content/<locale>/site.json): the app never opens or links them (docs/seo.md, docs/site.md).
   It also writes www/js/app/core/lazy-files.js (scripts/lazy-files.mjs): what each flag-gated module in main.js needs
   fetched with it; --check fails when that is out of date too. */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { LAZY_FILES, lazyFilesJs } from "./lazy-files.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const SW = path.join(WWW, "sw.js");

/* Fixed files, in the order the old hand-written list had them. */
const FIXED = ["./", "index.html", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png",
  "fonts/bricolage-grotesque-400-800-latin.woff2", "fonts/atkinson-hyperlegible-400-latin.woff2", "fonts/atkinson-hyperlegible-700-latin.woff2",
  /* the accented-letter subsets (css/base.css unicode-range): Welsh ŵ and ŷ, and other languages' letters, offline too */
  "fonts/bricolage-grotesque-400-800-latin-ext.woff2", "fonts/atkinson-hyperlegible-400-latin-ext.woff2", "fonts/atkinson-hyperlegible-700-latin-ext.woff2",
  "config.js", "brand.json", "js/telemetry.js", "js/ask.js", "pages.css", "js/pages.js", "join.html", "verify.html", "privacy.html", "terms.html",
  "support.html", "js/support.js", "delete-account.html", "js/delete-account.js", "back.html", "back.css", "js/back.js", "data/backers.json", "supporters.html", "js/supporters.js",
  "vendor/qrcode-generator.js", "js/qr.js", "js/cloud.js", "vendor/supabase.js", "media/manifest.json", "sounds/manifest.json", "data/local-links.json", "data/partners.json"];

/* Content the app never loads: the search pages' wording (scripts/seo-pages.mjs) and the website's (scripts/site-pages.mjs). */
const NOT_OFFLINE = /^content\/[\w-]+\/(seo|site)\.json$/;
/* Never offline up front: videos, audio and the draft lesson clips (www/media/, www/video/) load only when someone
   presses play; sw.js keeps a copy after that, in its size-limited media cache. Nothing under video/ goes in, not even
   its manifest (the app asks for it when a lesson opens). */
export const NEVER_PRECACHE = /^(video\/|media\/(?!manifest\.json$))/;

/* Folders whose files all go in. */
const FOLDERS = [["css", /\.css$/], ["js/app", /\.js$/], ["content", /\.json$/]];

function walk(dir, rx, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p, rx, out);
    else if (rx.test(f)) out.push(path.relative(WWW, p).split(path.sep).join("/"));
  }
  return out;
}

export function shellList() {
  const list = FIXED.filter((f) => f === "./" || fs.existsSync(path.join(WWW, f)));
  for (const [d, rx] of FOLDERS) list.push(...walk(path.join(WWW, d), rx).filter((f) => !NOT_OFFLINE.test(f)));
  return list.filter((f) => !NEVER_PRECACHE.test(f));
}

/* lazy-files.js first: it is one of the app's files, so it must exist before the list is made. */
const lazyWant = lazyFilesJs(), lazySame = fs.existsSync(LAZY_FILES) && fs.readFileSync(LAZY_FILES, "utf8") === lazyWant;
if (!process.argv.includes("--check") && !lazySame) { fs.writeFileSync(LAZY_FILES, lazyWant); console.log("js/app/core/lazy-files.js updated."); }

const sw = fs.readFileSync(SW, "utf8");
/* A merge can leave two copies of a generated line (two "const SHELL", two "const CACHE"); the service worker then
   fails to parse and the app stops working offline, so both runs refuse it rather than update only the first copy. */
for (const [name, rx] of [["const SHELL", /^const SHELL = /gm], ["const CACHE", /^const CACHE = /gm]]) {
  const n = (sw.match(rx) || []).length;
  if (n !== 1) { console.error("www/sw.js has " + n + " \"" + name + "\" lines (a merge left a copy?): keep one, then run node scripts/sw-list.mjs"); process.exit(1); }
}
const shellRx = /^const SHELL = (\[.*\]);$/m, cacheRx = /^const CACHE = "trialrun-shell-(\d+)";$/m;
const current = JSON.parse(shellRx.exec(sw)[1]);
const want = shellList();
const same = JSON.stringify(current) === JSON.stringify(want);

if (process.argv.includes("--check")) {
  const media = current.filter((f) => NEVER_PRECACHE.test(f));
  if (media.length) { console.error("www/sw.js lists media or lesson clips for offline use (never pre-cached): " + media.join(", ") + ". Run: node scripts/sw-list.mjs"); process.exit(1); }
  if (!lazySame) { console.error("www/js/app/core/lazy-files.js is out of date. Run: node scripts/sw-list.mjs"); process.exit(1); }
  if (same) { console.log("sw.js lists all " + want.length + " offline files."); process.exit(0); }
  const missing = want.filter((f) => !current.includes(f)), extra = current.filter((f) => !want.includes(f));
  console.error("www/sw.js is out of date. Run: node scripts/sw-list.mjs");
  if (missing.length) console.error("  missing: " + missing.join(", "));
  if (extra.length) console.error("  no longer needed: " + extra.join(", "));
  if (!missing.length && !extra.length) console.error("  same files, different order");
  process.exit(1);
}
if (same) { console.log("sw.js is up to date (" + want.length + " files)."); process.exit(0); }
const n = +cacheRx.exec(sw)[1] + 1;
fs.writeFileSync(SW, sw.replace(shellRx, "const SHELL = " + JSON.stringify(want) + ";").replace(cacheRx, `const CACHE = "trialrun-shell-${n}";`));
console.log("sw.js updated: " + want.length + " files, CACHE trialrun-shell-" + n + ".");
