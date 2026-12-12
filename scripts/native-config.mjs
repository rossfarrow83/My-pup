#!/usr/bin/env node
/* For the iOS and Android release builds only (.github/workflows/release.yml), before `npx cap sync`: the apps carry
   their own copy of www/, so a relative remoteFlagsUrl ("flags.json") would only ever read the copy inside the app.
   This points it at the live site's flags.json (siteUrl + "flags.json"), so remote switches reach the apps too
   (docs/release.md). Changes the working copy of www/config.js; never commit the result.
   With a platform it also sets nativePushReady (docs/notifications.md): the app may register for remote push only
   when the build can take a token without crashing:
     android  android/app/google-services.json is there (Firebase; never committed: CI writes it from a secret)
     ios      ios/App/App/App.entitlements has aps-environment (the release lane turns it off again if the
              provisioning profile has no Push Notifications)
     node scripts/native-config.mjs [ios|android]           rewrite www/config.js
     node scripts/native-config.mjs [ios|android] --print   show what it would use, change nothing */
import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "www", "config.js");
const src = fs.readFileSync(FILE, "utf8");
const w = {};
vm.runInNewContext(src, { window: w });
const c = w.TR_CONFIG || {};
const ROOT = path.join(path.dirname(FILE), "..");
const print = process.argv.includes("--print");
const platform = process.argv.slice(2).find((a) => a === "ios" || a === "android") || "";
let out = src;

/* Remote switches: the live site's flags.json. */
const rel = typeof c.remoteFlagsUrl === "string" ? c.remoteFlagsUrl.trim() : "";
if (!rel) console.log("remoteFlagsUrl is empty: the apps fetch no remote switches.");
else if (/^https:\/\//.test(rel)) console.log("remoteFlagsUrl is already absolute: " + rel);
else {
  if (!/^https:\/\/.+\/$/.test(c.siteUrl || "")) { console.error("native-config: siteUrl must be the live https address ending in / (www/config.js)"); process.exit(1); }
  const abs = new URL(rel, c.siteUrl).href;
  if (print) console.log(abs);
  else {
    out = out.replace(/(remoteFlagsUrl:\s*)"[^"]*"/, (m, a) => a + JSON.stringify(abs));
    if (out === src) { console.error("native-config: remoteFlagsUrl not found in www/config.js"); process.exit(1); }
    console.log("remoteFlagsUrl for the apps: " + abs);
  }
}

/* Remote push in the apps (nativePush flag): only where the build can take a device token. */
function pushReady(p, root = ROOT) {
  if (p === "android") return fs.existsSync(path.join(root, "android", "app", "google-services.json"));
  if (p === "ios") {
    const f = path.join(root, "ios", "App", "App", "App.entitlements");
    return fs.existsSync(f) && /<key>aps-environment<\/key>/.test(fs.readFileSync(f, "utf8"));
  }
  return false;
}
if (platform) {
  const ready = pushReady(platform);
  if (print) console.log("nativePushReady (" + platform + "): " + ready);
  else {
    const next = out.replace(/(nativePushReady:\s*)(true|false)/, (m, a) => a + ready);
    if (!/nativePushReady:\s*(true|false)/.test(out)) { console.error("native-config: nativePushReady not found in www/config.js"); process.exit(1); }
    out = next;
    console.log("nativePushReady for " + platform + ": " + ready + (ready ? "" : platform === "android"
      ? " (no android/app/google-services.json: remote push stays off; docs/notifications.md)"
      : " (no aps-environment in App.entitlements)"));
  }
}
if (!print && out !== src) fs.writeFileSync(FILE, out);
