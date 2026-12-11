#!/usr/bin/env node
/* For the iOS and Android release builds only (.github/workflows/release.yml), before `npx cap sync`: the apps carry
   their own copy of www/, so a relative remoteFlagsUrl ("flags.json") would only ever read the copy inside the app.
   This points it at the live site's flags.json (siteUrl + "flags.json"), so remote switches reach the apps too
   (docs/release.md). Changes the working copy of www/config.js; never commit the result.
     node scripts/native-config.mjs           rewrite www/config.js
     node scripts/native-config.mjs --print   show what it would use, change nothing */
import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "www", "config.js");
const src = fs.readFileSync(FILE, "utf8");
const w = {};
vm.runInNewContext(src, { window: w });
const c = w.TR_CONFIG || {};
const rel = typeof c.remoteFlagsUrl === "string" ? c.remoteFlagsUrl.trim() : "";
if (!rel) { console.log("remoteFlagsUrl is empty: the apps fetch no remote switches."); process.exit(0); }
if (/^https:\/\//.test(rel)) { console.log("remoteFlagsUrl is already absolute: " + rel); process.exit(0); }
if (!/^https:\/\/.+\/$/.test(c.siteUrl || "")) { console.error("native-config: siteUrl must be the live https address ending in / (www/config.js)"); process.exit(1); }
const abs = new URL(rel, c.siteUrl).href;
if (process.argv.includes("--print")) { console.log(abs); process.exit(0); }
const out = src.replace(/(remoteFlagsUrl:\s*)"[^"]*"/, (m, a) => a + JSON.stringify(abs));
if (out === src) { console.error("native-config: remoteFlagsUrl not found in www/config.js"); process.exit(1); }
fs.writeFileSync(FILE, out);
console.log("remoteFlagsUrl for the apps: " + abs);
