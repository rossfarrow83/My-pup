#!/usr/bin/env node
/* Builds the demo (docs/demo.md): the web app with every feature flag on, sample data and no real services, for
   showing to investors, partners and reviewers. www/ is copied, never changed.

     npm run demo                          writes dist/demo/
     npm run demo:zip                      also writes dist/<name>-demo.zip (the folder, a README and serve.mjs), <name>
                                           being the product's name from www/brand.json in lower case (pawprentice-demo.zip)
     node scripts/demo.mjs --out DIR       somewhere else
     node scripts/demo.mjs --out _site/demo --if-published
                                           the Pages workflow: only when www/config.js has demo: { publish: true }

   What the copy gets:
   - config.js: every flag in core/flags.js DEFAULTS switched on (tests/lib/standins.js everyFlagOn(), as
     tests/all-flags.js uses, so a new flag joins without changing this file), the services pointed at stand-in
     addresses (example.test), the remote switches, analytics and error reporting off.
   - js/cloud.js: the stand-in accounts client (tests/lib/standins.js cloudStub()), signed in as the demo admin.
   - demo-kit/: the stand-ins' answers (tests/lib/standin-answers.js, the same file the tests use), the demo's sample
     data, the in-page network (net.js: answers every call to another origin, keeps storage apart), and the banner,
     the presenter's "Demo tour" and its wording (scripts/demo/).
   - every HTML page: a strict Content-Security-Policy (connect-src 'self': nothing but the demo's own files),
     noindex, the demo-kit scripts first, and the banner.
   - sw.js: a service worker that caches nothing (it keeps a live site's worker out of /demo/ when published);
     robots.txt: everything disallowed; vendor/supabase.js and the Supabase loader lines: left out.
   Then it checks the copy: no secret-looking key, no page without the banner's script or the policy, and no outside
   address in any policy. */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import vm from "vm";
import zlib from "zlib";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const KIT_SRC = path.join(ROOT, "scripts", "demo");
const require = createRequire(import.meta.url);
const SI = require(path.join(ROOT, "tests", "lib", "standins.js"));

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const OUT = path.resolve(opt("--out", path.join(ROOT, "dist", "demo")));
/* The bundle's name, from the product's name in brand.json (so a rebrand renames it too): pawprentice-demo. */
const BUNDLE = JSON.parse(fs.readFileSync(path.join(WWW, "brand.json"), "utf8")).name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") + "-demo";
const ZIP = args.includes("--zip") ? path.join(ROOT, "dist", BUNDLE + ".zip") : "";
const QUIET = args.includes("--quiet");
const fail = (m) => { console.error("demo: " + m); process.exit(1); };
if (OUT === WWW || OUT.startsWith(WWW + path.sep)) fail("--out must be outside www/");

/* --if-published (the Pages workflow): build only when www/config.js has demo: { publish: true }; otherwise do nothing. */
if (args.includes("--if-published")) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(WWW, "config.js"), "utf8"), ctx);
  const d = (ctx.window.TR_CONFIG || {}).demo;
  if (!(d && d.publish === true)) { console.log("demo: config.js demo.publish is not true, so the demo is not built or published (docs/demo.md)."); process.exit(0); }
}

/* ---------- 1. A copy of www/ ---------- */
fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(WWW, OUT, { recursive: true });
fs.rmSync(path.join(OUT, "vendor", "supabase.js"), { force: true });
fs.rmSync(path.join(OUT, "flags.json"), { force: true });   /* the remote switches are off in the demo */

/* ---------- 2. Settings: every flag on, stand-in services ---------- */
const FLAGS = SI.everyFlagOn();
const SETTINGS = Object.assign({}, SI.SERVICES, {
  remoteFlagsUrl: "", posthogKey: "", sentryDsn: "", turnstileSiteKey: "", revenuecatIosKey: "", revenuecatAndroidKey: "",
  concernUrl: "", waitlistUrl: "", nativePushReady: false, kickstarterUrl: "", podcastOwnerEmail: "",
  demo: { publish: false, build: true }
});
fs.appendFileSync(path.join(OUT, "config.js"), `
/* Demo settings, added by scripts/demo.mjs (docs/demo.md): every feature flag on, every service a stand-in answered in
   the page (demo-kit/net.js). Nothing here is a real address or key. */
window.TR_DEMO = true;
Object.assign(window.TR_CONFIG, ${JSON.stringify(SETTINGS)});
window.TR_CONFIG.flags = Object.assign({}, window.TR_CONFIG.flags, ${JSON.stringify(FLAGS)});
`);
fs.writeFileSync(path.join(OUT, "js", "cloud.js"), "/* The demo's accounts client (scripts/demo.mjs): tests/lib/standins.js cloudStub(), answered in the page by demo-kit/net.js. */\n" + SI.cloudStub() +
  "\n/* The demo's live connection says it is up (demo-kit/net.js TRDemoCloud). */\nif (window.TRDemoCloud) window.TRDemoCloud(window.TRCloud);\n");

/* ---------- 3. The demo kit ---------- */
const KIT = path.join(OUT, "demo-kit");
fs.mkdirSync(KIT, { recursive: true });
fs.copyFileSync(path.join(ROOT, "tests", "lib", "standin-answers.js"), path.join(KIT, "standins.js"));
for (const f of ["sample-data.js", "net.js", "demo.js", "demo.css"]) fs.copyFileSync(path.join(KIT_SRC, f), path.join(KIT, f));
const STRINGS = JSON.parse(fs.readFileSync(path.join(KIT_SRC, "strings.json"), "utf8"));
for (const l of Object.keys(STRINGS.en)) for (const loc of ["de", "cy"]) if (!STRINGS[loc] || !STRINGS[loc][l]) fail(`scripts/demo/strings.json: ${loc} has no "${l}"`);
/* The sample learner the tour's stops start from: the App Review demo account's progress, as the store screenshots use it. */
const SEED = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts", "store", "screenshots.json"), "utf8")).demoState.state;
fs.writeFileSync(path.join(KIT, "strings.js"), "/* scripts/demo/strings.json (German and Welsh are drafts: docs/demo.md) and the sample learner (scripts/store/screenshots.json demoState). */\n" +
  "window.TR_DEMO_STRINGS = " + JSON.stringify({ en: STRINGS.en, de: STRINGS.de, cy: STRINGS.cy }) + ";\nwindow.TR_DEMO_SEED = " + JSON.stringify(SEED) + ";\n");

/* ---------- 4. Every page ---------- */
const sha = (s) => "'sha256-" + crypto.createHash("sha256").update(s, "utf8").digest("base64") + "'";
const csp = (hashes) => ["default-src 'self'", "script-src 'self'" + hashes.map((h) => " " + h).join(""), "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "font-src 'self' data:", "media-src 'self' blob:", "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'", "frame-src 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"].join("; ");
const pages = fs.readdirSync(OUT, { recursive: true }).map(String).filter((f) => f.endsWith(".html"));
for (const rel of pages) {
  const file = path.join(OUT, rel);
  let html = fs.readFileSync(file, "utf8");
  const up = "../".repeat(rel.split(path.sep).length - 1);
  /* The Supabase loader lines: the demo's accounts client needs no library. */
  html = html.replace(/<script>if \(window\.TR_CONFIG && TR_CONFIG\.supabaseUrl[^\n]*<\/script>\n?/, "");
  html = html.replace(/<link rel="preload" href="[^"]*vendor\/supabase\.js"[^>]*>\n?/, "");
  html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n?/, "");
  html = html.replace(/<meta name="robots"[^>]*>\n?/, "");
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => sha(m[1]));
  const head = `<meta http-equiv="Content-Security-Policy" content="${csp(inline)}">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<script src="${up}demo-kit/standins.js"></script>
<script src="${up}demo-kit/sample-data.js"></script>
<script src="${up}demo-kit/net.js"></script>
<script src="${up}demo-kit/strings.js"></script>
<link rel="stylesheet" href="${up}demo-kit/demo.css">
<script src="${up}demo-kit/demo.js" defer></script>
`;
  const out = html.replace(/(<meta charset="utf-8">\n?)/i, (m) => m + head);
  if (out === html) fail(rel + ": no <meta charset> to put the demo's scripts after");
  fs.writeFileSync(file, out);
}

/* Styles: the fonts' online fallback copies are dropped (as scripts/build-single.mjs does); the demo's own copies are there. */
for (const rel of fs.readdirSync(OUT, { recursive: true }).map(String).filter((f) => f.endsWith(".css"))) {
  const file = path.join(OUT, rel), css = fs.readFileSync(file, "utf8");
  const out = css.replace(/,\s*url\(https:\/\/[^)]+\)\s*format\('woff2'\)/g, "");
  if (out !== css) fs.writeFileSync(file, out);
}

/* ---------- 5. No offline cache, no indexing ---------- */
fs.writeFileSync(path.join(OUT, "sw.js"), `/* The demo's service worker (scripts/demo.mjs): it caches nothing and answers nothing, so every file comes from the
   demo's own folder, and a live site's worker (when the demo is published under /demo/) does not handle the demo's pages. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
`);
fs.writeFileSync(path.join(OUT, "robots.txt"), "# The Pawprentice demo (sample data): not for search engines.\nUser-agent: *\nDisallow: /\n");

/* ---------- 6. Checks ---------- */
const problems = [];
const files = fs.readdirSync(OUT, { recursive: true }).map(String).filter((f) => fs.statSync(path.join(OUT, f)).isFile());
/* Secret-looking strings: Stripe, RevenueCat, PostHog, Anthropic, AWS, Google keys, JWTs (a Supabase key is one), private keys. */
const SECRET = /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{8,}|\b(?:appl|goog)_[0-9A-Za-z]{20,}|\bphc_[0-9A-Za-z]{20,}|\bsk-ant-[\w-]{10,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{30,}|\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;
for (const f of files.filter((x) => /\.(js|json|html|css|txt|webmanifest|xml)$/.test(x))) {
  const m = SECRET.exec(fs.readFileSync(path.join(OUT, f), "utf8"));
  if (m) problems.push(`${f}: looks like a key (${m[0].slice(0, 12)}…)`);
}
for (const rel of pages) {
  const html = fs.readFileSync(path.join(OUT, rel), "utf8");
  const pol = (/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html) || [])[1] || "";
  if (!/connect-src 'self';/.test(pol)) problems.push(rel + ": no connect-src 'self' policy");
  if (/https?:|wss?:|\*/.test(pol)) problems.push(rel + ": the policy names an outside address");
  if (!html.includes("demo-kit/demo.js")) problems.push(rel + ": no banner script");
  if (!/<meta name="robots" content="noindex, nofollow">/.test(html)) problems.push(rel + ": not noindex");
  if ((html.match(/http-equiv="Content-Security-Policy"/g) || []).length !== 1) problems.push(rel + ": more than one policy");
}
for (const f of files.filter((x) => x.endsWith(".css"))) if (/url\(\s*["']?(?:https?:)?\/\//.test(fs.readFileSync(path.join(OUT, f), "utf8"))) problems.push(f + ": loads something from another site");
const cfg = fs.readFileSync(path.join(OUT, "config.js"), "utf8");
if (!/window\.TR_DEMO = true/.test(cfg)) problems.push("config.js: no demo settings");
if (problems.length) fail("the demo build has problems:\n- " + problems.join("\n- "));

const size = files.reduce((n, f) => n + fs.statSync(path.join(OUT, f)).size, 0);
const on = Object.keys(FLAGS).filter((k) => FLAGS[k] === true).length;
if (!QUIET) console.log(`demo: ${path.relative(process.cwd(), OUT) || OUT}: ${files.length} files, ${(size / 1048576).toFixed(1)} MB, ${pages.length} pages, ${on} flags on (${FLAGS.locales.join(", ")}).`);

/* ---------- 7. The zip ---------- */
if (ZIP) {
  /* A plain zip (deflate), written here so nothing needs installing: <bundle>/README.txt, serve.mjs and site/. */
  const entries = [
    [BUNDLE + "/README.txt", fs.readFileSync(path.join(KIT_SRC, "README.txt"))],
    [BUNDLE + "/serve.mjs", fs.readFileSync(path.join(KIT_SRC, "serve.mjs"))],
    ...files.sort().map((f) => [BUNDLE + "/site/" + f.split(path.sep).join("/"), fs.readFileSync(path.join(OUT, f))])
  ];
  const parts = [], central = [];
  let offset = 0;
  const dosTime = (() => { const d = new Date(2026, 0, 1); return { time: 0, date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() }; })();
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, "utf8"), packed = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = packed.length < data.length, body = useDeflate ? packed : data, crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(dosTime.time, 10); local.writeUInt16LE(dosTime.date, 12); local.writeUInt32LE(crc >>> 0, 14);
    local.writeUInt32LE(body.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, body);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(useDeflate ? 8 : 0, 10);
    c.writeUInt16LE(dosTime.time, 12); c.writeUInt16LE(dosTime.date, 14); c.writeUInt32LE(crc >>> 0, 16); c.writeUInt32LE(body.length, 20);
    c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nameBuf.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  fs.mkdirSync(path.dirname(ZIP), { recursive: true });
  fs.writeFileSync(ZIP, Buffer.concat([...parts, cd, end]));
  console.log(`demo: ${path.relative(process.cwd(), ZIP)}: ${(fs.statSync(ZIP).size / 1048576).toFixed(1)} MB, ${entries.length} files. Unzip it, then in the ${BUNDLE} folder: node serve.mjs`);
}
