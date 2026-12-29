#!/usr/bin/env node
/* Store screenshots (docs/store-polish.md): the key screens of the app in the App Review demo state, at the exact
   pixel sizes the App Store and Google Play ask for, light mode, optionally with a caption band above each picture.
   Run it on your own computer; nothing here runs in CI. It serves www/ itself, blocks every other address (no
   sign-in, no network: the demo progress is put on the "phone" before the app starts) and writes PNG files to
   store-screenshots/ (gitignored).

     NODE_PATH=$(npm root -g) node scripts/store-screenshots.mjs                 the default devices, English
     ... --locale en,de,cy          German and Welsh too (drafts: docs/i18n/)
     ... --device iphone-6.9,android-phone   chosen devices (ids in scripts/store/screenshots.json); --device all for every one
     ... --screens road,learn       chosen screens
     ... --captions                 a caption band above each picture, from content/<locale>/store-captions.json (drafts)
     ... --format jpeg              JPEG instead of PNG (both stores take either; neither takes transparency)
     ... --out <folder>             somewhere else than store-screenshots/
     ... --list                     print the devices and screens, take nothing

   Sizes, the demo state and the screens are in scripts/store/screenshots.json; check the sizes against the stores'
   current rules before each submission (the sources are in docs/store-polish.md). Every picture is checked after it is
   written: exact size, no alpha channel. */
import fs from "fs";
import http from "http";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/store/screenshots.json"), "utf8"));
const args = process.argv.slice(2);
const has = (a) => args.includes(a);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const list = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);
const fail = (m) => { console.error("store-screenshots: " + m); process.exit(2); };

const devArg = list(opt("--device", ""));
const DEVICES = devArg.includes("all") ? CFG.devices : devArg.length ? devArg.map((id) => CFG.devices.find((d) => d.id === id) || fail("unknown device " + id)) : CFG.devices.filter((d) => d.default);
const LOCALES = list(opt("--locale", "en"));
for (const l of LOCALES) if (!CFG.locales[l]) fail("unknown locale " + l + " (one of " + Object.keys(CFG.locales).join(", ") + ")");
const scrArg = list(opt("--screens", ""));
const SCREENS = scrArg.length ? scrArg.map((id) => CFG.screens.find((s) => s.id === id) || fail("unknown screen " + id)) : CFG.screens;
const CAPTIONS = has("--captions");
const FORMAT = opt("--format", "png");
if (!["png", "jpeg"].includes(FORMAT)) fail("--format is png or jpeg");
const OUT = path.resolve(opt("--out", path.join(ROOT, "store-screenshots")));
for (const d of DEVICES) if (d.width % d.scale || d.height % d.scale) fail(d.id + ": width and height must divide by scale");

if (has("--list")) {
  for (const d of CFG.devices) console.log(`${d.default ? "*" : " "} ${d.id.padEnd(14)} ${String(d.width + " x " + d.height).padEnd(12)} ${d.store.padEnd(7)} ${d.label}`);
  console.log("screens: " + CFG.screens.map((s) => s.id).join(", ") + "    (* = taken by default)");
  process.exit(0);
}

/* Captions: content/<locale>/store-captions.json, English for anything missing. */
const captionsFor = (loc) => {
  const read = (l) => { try { return JSON.parse(fs.readFileSync(path.join(WWW, "content", l, "store-captions.json"), "utf8")).items; } catch (e) { return []; } };
  const en = read("en"), mine = read(loc), out = {};
  for (const it of en) out[it.id] = (mine.find((x) => x.id === it.id) || it).caption;
  return out;
};

/* PNG header: width, height, alpha. */
function pngInfo(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), alpha: b[25] === 4 || b[25] === 6 };
}
function jpegSize(file) {
  const b = fs.readFileSync(file); let i = 2;
  while (i < b.length) { const m = b[i + 1], len = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc3) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5), alpha: false }; i += 2 + len; }
  return { w: 0, h: 0, alpha: false };
}

/* A static server for www/, as the browser tests use. */
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const server = http.createServer((req, res) => {
  const f = path.join(WWW, decodeURIComponent(req.url.split("?")[0].replace(/\/$/, "/index.html")));
  if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
});

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch (e) { fail("Playwright is needed: run with NODE_PATH=$(npm root -g), as the browser tests do"); }

const CONFIG = fs.readFileSync(path.join(WWW, "config.js"), "utf8");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const written = [], problems = [];
try {
  for (const loc of LOCALES) {
    const caps = captionsFor(loc);
    for (const d of DEVICES) {
      const W = d.width / d.scale, H = d.height / d.scale;
      const band = CAPTIONS ? Math.round(H * (CFG.captionBand || 0.2)) : 0;
      const ctx = await browser.newContext({ viewport: { width: W, height: H - band }, deviceScaleFactor: d.scale, colorScheme: "light",
        reducedMotion: "reduce", locale: CFG.locales[loc], timezoneId: "Europe/London", serviceWorkers: "block", isMobile: !d.tablet, hasTouch: true });
      /* Nothing outside this computer: the app's own fallbacks show (no accounts, no AI box answers, no remote switches). */
      await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
      /* The chosen language switched on, as a release would (config.js keeps English only until launch). */
      await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "text/javascript", body: CONFIG + `\nwindow.TR_CONFIG.flags.locales = ${JSON.stringify(Array.from(new Set(["en", loc])))};` }));
      await ctx.addInitScript((seed) => { try { if (!localStorage.getItem("trialrun.v1")) localStorage.setItem("trialrun.v1", JSON.stringify(seed)); } catch (e) { /* no storage */ } }, CFG.demoState.state);
      for (const [n, s] of SCREENS.entries()) {
        const page = await ctx.newPage();
        await page.goto(URL + "#" + s.hash);
        await page.waitForFunction(() => window.TR && (window.TR.ready === true || window.TR.ready === "failed"), null, { timeout: 30000 });
        /* a tablet in its own layout (wideLayouts, on as shipped: loaded before the first screen on a wide window) */
        if (d.tablet && !(await page.evaluate(() => document.documentElement.classList.contains("wl")))) problems.push(`${loc} ${d.id} ${s.id}: not in the tablet layout (is wideLayouts off?)`);
        if (await page.evaluate(() => window.TR.ready === "failed")) problems.push(`${loc} ${d.id} ${s.id}: the app could not load its content`);
        await page.evaluate(async () => { await document.fonts.ready; const t = document.getElementById("toast"); if (t) t.style.visibility = "hidden"; window.scrollTo(0, 0); });
        await page.waitForTimeout(500);
        const shot = await page.screenshot({ type: "png" });
        await page.close();
        const dir = path.join(OUT, loc, d.id);
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, String(n + 1).padStart(2, "0") + "-" + s.id + "." + (FORMAT === "jpeg" ? "jpg" : "png"));
        const page2 = await ctx.browser().newPage({ viewport: { width: W, height: H }, deviceScaleFactor: d.scale, colorScheme: "light" });
        /* The final picture: the caption band (if any) above the screen, at the exact store size. */
        await page2.setContent(`<!doctype html><html lang="${loc}"><head><base href="${URL}"><link rel="stylesheet" href="css/brand.css"><link rel="stylesheet" href="css/base.css">
          <style>html,body{margin:0;height:100%;overflow:hidden;background:var(--paper)}
          .band{height:${band}px;display:${band ? "flex" : "none"};align-items:center;justify-content:center;padding:0 ${Math.round(W * 0.08)}px;background:var(--green);color:var(--on-green)}
          .band p{margin:0;font-family:var(--display);font-weight:700;font-size:${Math.round(W * 0.068)}px;line-height:1.2;text-align:center;text-wrap:balance}
          img{display:block;width:${W}px;height:${H - band}px}</style></head>
          <body><div class="band"><p>${esc(caps[s.id] || "")}</p></div><img alt="" src="data:image/png;base64,${shot.toString("base64")}"></body></html>`);
        await page2.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode().catch(() => {}))); });
        await page2.screenshot({ path: file, type: FORMAT, quality: FORMAT === "jpeg" ? 92 : undefined });
        await page2.close();
        const info = FORMAT === "jpeg" ? jpegSize(file) : pngInfo(file);
        if (info.w !== d.width || info.h !== d.height) problems.push(`${path.relative(ROOT, file)} is ${info.w} x ${info.h}, not ${d.width} x ${d.height}`);
        if (info.alpha) problems.push(path.relative(ROOT, file) + " has an alpha channel");
        written.push(file);
        console.log("wrote " + path.relative(process.cwd(), file) + ` (${d.width} x ${d.height})`);
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
if (problems.length) { console.error("Problems:\n- " + problems.join("\n- ")); process.exit(1); }
console.log(`${written.length} screenshots in ${path.relative(process.cwd(), OUT) || "."}. Check each one by eye before uploading.`);
