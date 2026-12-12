#!/usr/bin/env node
/* Writes the two files that let a link on the site open the app (docs/store-polish.md, docs/store-review.md item 6):
     www/.well-known/apple-app-site-association   universal links (iOS)
     www/.well-known/assetlinks.json              App Links (Android)
   from www/brand.json (appId) and deploy/app-links.json (Apple team id, bundle id and package if they differ from
   appId, the SHA-256 fingerprints of the Play app signing key, the site's path). The fragments the app answers to come
   from the router itself (www/js/app/features/polish/linkmap.js), so the files and the app cannot drift apart.

     node scripts/app-links.mjs            write them
     node scripts/app-links.mjs --check    exit 1 if either file is out of date (tests/store-polish.js runs it)
     node scripts/app-links.mjs --ready    exit 0 only when every value is real (no placeholder, no com.example id);
                                           pages.yml publishes the two files only then
     node scripts/app-links.mjs --print    show what would be written, change nothing
   Placeholders are fine to commit: the files are templates until --ready passes. */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const has = (a) => args.includes(a);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
/* --root lets the tests run this against a copy. */
const BASE = path.resolve(opt("--root", ROOT));
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(BASE, rel), "utf8"));
/* The app's own router module (an ES module in a folder Node reads as CommonJS: loaded from its source). */
const { aasaComponents } = await import("data:text/javascript;base64," + fs.readFileSync(path.join(ROOT, "www/js/app/features/polish/linkmap.js")).toString("base64"));

function appLinkFiles(brand, cfg) {
  const ios = (cfg.iosBundleId || brand.appId || "").trim(), android = (cfg.androidPackage || brand.appId || "").trim();
  const prefix = typeof cfg.pathPrefix === "string" && cfg.pathPrefix.startsWith("/") ? cfg.pathPrefix : "/";
  const aasa = { applinks: { details: [{ appIDs: [String(cfg.appleTeamId || "TEAMID").trim() + "." + ios], components: aasaComponents(prefix) }] } };
  const fingerprints = Array.isArray(cfg.sha256CertFingerprints) && cfg.sha256CertFingerprints.length ? cfg.sha256CertFingerprints.map((s) => String(s).trim()) : ["REPLACE_WITH_THE_APP_SIGNING_KEY_SHA256_FINGERPRINT"];
  const assetlinks = [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: android, sha256_cert_fingerprints: fingerprints } }];
  return {
    /* One component per line, as the hand-written templates were. */
    ".well-known/apple-app-site-association": JSON.stringify(aasa, null, 2).replace(/\{\n\s+"\/"[^}]*?("\?": \{[^}]*\}[^}]*?)?\}/g, (m) => m.replace(/\s*\n\s*/g, " ")).replace(/"appIDs": \[\s+("[^"]+")\s+\]/, '"appIDs": [$1]') + "\n",
    ".well-known/assetlinks.json": JSON.stringify(assetlinks, null, 2).replace(/\[\s+("[^"\n]+")\s+\]/g, "[$1]") + "\n"
  };
}

/* What still stands between the templates and real files ([] when ready). */
function notReady(brand, cfg) {
  const out = [], ios = cfg.iosBundleId || brand.appId || "", android = cfg.androidPackage || brand.appId || "";
  if (!/^[A-Z0-9]{10}$/.test(String(cfg.appleTeamId || ""))) out.push("appleTeamId is not a 10-character Apple team ID");
  for (const [k, v] of [["iOS bundle id", ios], ["Android package", android]]) {
    if (!/^[a-zA-Z][\w]*(\.[a-zA-Z][\w]*)+$/.test(v)) out.push(k + " is not a valid id: " + v);
    else if (/^com\.example\./.test(v)) out.push(k + " is still " + v + " (set the real appId in www/brand.json)");
  }
  const fps = Array.isArray(cfg.sha256CertFingerprints) ? cfg.sha256CertFingerprints : [];
  if (!fps.length) out.push("no sha256CertFingerprints");
  for (const f of fps) if (!/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(String(f))) out.push("not a SHA-256 fingerprint (AA:BB:... 32 pairs, capitals): " + f);
  return out;
}

const brand = readJson("www/brand.json"), cfg = readJson("deploy/app-links.json");
const files = appLinkFiles(brand, cfg);
if (has("--ready")) {
  const why = notReady(brand, cfg);
  if (why.length) { console.log("App link files are templates, not published:\n- " + why.join("\n- ")); process.exit(1); }
  console.log("App link files have real values: publish them.");
  process.exit(0);
}
if (has("--print")) { for (const [f, s] of Object.entries(files)) console.log("== www/" + f + "\n" + s); process.exit(0); }
const stale = [];
for (const [rel, text] of Object.entries(files)) {
  const file = path.join(BASE, "www", rel);
  const old = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  if (old === text) continue;
  if (has("--check")) { stale.push("www/" + rel); continue; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  console.log("wrote www/" + rel);
}
if (has("--check")) {
  if (stale.length) { console.error("Out of date with deploy/app-links.json and www/brand.json: " + stale.join(", ") + ". Run: node scripts/app-links.mjs"); process.exit(1); }
  console.log("App link files match deploy/app-links.json and www/brand.json.");
}
