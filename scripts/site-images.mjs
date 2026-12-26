#!/usr/bin/env node
/* The public website's pictures (docs/site.md): fresh screenshots of the live app and the share picture, written to
   www/site/img/ with img/manifest.json. Needs Playwright's Chromium, as the browser tests do:

     NODE_PATH=$(npm root -g) node scripts/site-images.mjs          (npm run site:images)

   The screenshots: the app as it is in www/ (config.js flags as shipped), in the App Review demo state of
   scripts/store/screenshots.json (no sign-in, nothing from the network), light mode, reduced motion, at a 390 x 844
   phone, below the app's header (so the product's name and logo are not in them), saved as WebP: the road, the Learn screen, the test, and the realistic puppy trial (set-up, a key day, a
   decision card, the day's debrief). SHOTS in scripts/site-pages.mjs names them; site.json shot-<id> captions them.
   The puppy (img/puppy.svg): the app's own puppy drawing as a self-contained SVG, for the home page's first screen.
   The share picture (1200 x 630 PNG): the mark, the tagline and the key-day screenshot on the brand's colours, in the
   display font. Not the product's name (it is in og:site_name), so a rebrand needs no new picture unless the tagline,
   colours or mark change; img/manifest.json records what it was drawn from and `site-pages.mjs --check` fails while
   it is out of date. Run it again after a visible change to the app, then npm run site and commit both. */
import fs from "fs";
import http from "http";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { DIR, OG, SHOTS, IMG_MANIFEST, ogHash } from "./site-pages.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const IMG = path.join(WWW, DIR, "img");
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/store/screenshots.json"), "utf8"));
const brand = JSON.parse(fs.readFileSync(path.join(WWW, "brand.json"), "utf8"));
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch (e) { console.error("site-images: Playwright is needed: run with NODE_PATH=$(npm root -g), as the browser tests do"); process.exit(2); }

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".mp3": "audio/mpeg", ".m4a": "audio/mp4" };
const server = http.createServer((req, res) => {
  const f = path.join(WWW, decodeURIComponent(req.url.split("?")[0].replace(/\/$/, "/index.html")));
  if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL = `http://127.0.0.1:${server.address().port}/`;
const W = 390, H = 844, SCALE = 1.5, QUALITY = 0.8;

const browser = await chromium.launch();
const shots = {};
let puppy = null;
try {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE, colorScheme: "light", reducedMotion: "reduce",
    locale: "en-GB", timezoneId: "Europe/London", serviceWorkers: "block", isMobile: true, hasTouch: true });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
  await ctx.addInitScript((seed) => { try { if (!localStorage.getItem("trialrun.v1")) localStorage.setItem("trialrun.v1", JSON.stringify(seed)); } catch (e) { /* no storage */ } }, CFG.demoState.state);
  const page = await ctx.newPage();
  const settle = async () => {
    await page.evaluate(async () => { await document.fonts.ready; const t = document.getElementById("toast"); if (t) t.style.visibility = "hidden"; });
    await page.waitForTimeout(400);
  };
  /* A PNG screenshot made into WebP by the browser itself (no image tools needed). */
  const webp = async (id) => {
    await settle();
    /* Below the app's own header: its name and logo are not in the pictures, so a rebrand does not date them. */
    const top = await page.evaluate(() => { const h = document.getElementById("top"); return h ? Math.ceil(h.getBoundingClientRect().bottom) : 0; });
    const png = await page.screenshot({ type: "png", clip: { x: 0, y: top, width: W, height: H - top } });
    const conv = await browser.newPage();
    const data = await conv.evaluate(async ({ src, q }) => {
      const img = new Image(); img.src = src; await img.decode();
      const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext("2d").drawImage(img, 0, 0);
      return { url: c.toDataURL("image/webp", q), w: c.width, h: c.height };
    }, { src: "data:image/png;base64," + png.toString("base64"), q: QUALITY });
    await conv.close();
    if (!data.url.startsWith("data:image/webp")) throw new Error("this Chromium cannot write WebP");
    const file = `img/${id}.webp`;
    fs.mkdirSync(IMG, { recursive: true });
    fs.writeFileSync(path.join(WWW, DIR, file), Buffer.from(data.url.split(",")[1], "base64"));
    shots[id] = { file, w: data.w, h: data.h };
    console.log(`wrote www/${DIR}/${file} (${data.w} x ${data.h}, ${Math.round(fs.statSync(path.join(WWW, DIR, file)).size / 1024)} KB)`);
  };
  const open = async (hash) => {
    await page.goto(URL + "#" + hash);
    await page.waitForFunction(() => window.TR && (window.TR.ready === true || window.TR.ready === "failed"), null, { timeout: 30000 });
    await page.evaluate(() => window.scrollTo(0, 0));
  };
  for (const [id, hash] of [["road", "road"], ["learn", "learn"], ["test", "test"]]) { await open(hash); await webp(id); }
  /* The realistic puppy trial: the set-up, key day 1, its first decision card, and the day's debrief (the same steps
     as the smoke test's quick trial, tests/lib/sim.js). */
  await open("trial");
  await page.waitForSelector('[data-sim="start"]');
  if (await page.locator('[data-sim-mode="quick"][aria-pressed="false"]').count()) await page.click('[data-sim-mode="quick"]');
  /* from the set-up's opening line ("A puppy that behaves like a real one...") down to its Start button */
  await page.locator("[data-sim-mode]").first().evaluate((el) => { (el.closest(".card, section") || el).scrollIntoView({ block: "start" }); window.scrollBy(0, -96); });
  await webp("setup");
  await page.click('[data-sim="start"]'); await page.waitForSelector("#sim-session");
  await page.click('[data-sim-session="0"]'); await page.waitForSelector("#sim-bar [data-sim-act]");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1200);
  await webp("day");
  await page.waitForSelector("#sim-card", { timeout: 60000 });
  await page.locator("#sim-card").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await webp("card");
  for (let i = 0; i < 6 && await page.locator("#sim-card").count(); i++) {
    if (!(await page.locator('[data-sim="choose"]').count())) await page.locator("#sim-card [data-sim-opt]").first().click();
    await page.click('[data-sim="choose"]'); await page.waitForTimeout(150);
  }
  await page.click('[data-sim="endDay"]');
  await page.waitForSelector('[data-sim="toPlanner"]', { timeout: 30000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await webp("debrief");
  /* The puppy for the home page's first screen: the app's own drawing (cardBody, the self-contained SVG the share card
     uses), standing, as the demo state's puppy looks on the road. Decoration only: the page gives it no text. */
  await open("road");
  const pup = await page.evaluate(async () => {
    const d = await import("/js/app/features/puppy/drawing.js"), g = await import("/js/app/features/puppy/growth.js");
    return d.cardBody(g.pupDog(), "stand");
  });
  if (!/^<svg[\s>]/.test(pup) || !/<style>/.test(pup)) throw new Error("the puppy drawing is not a self-contained SVG");
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(pup);
  const pupSvg = pup.replace(/^<svg /, '<svg xmlns="http://www.w3.org/2000/svg" ').replace(/ (role|aria-label|focusable)="[^"]*"/g, "") + "\n";
  fs.writeFileSync(path.join(IMG, "puppy.svg"), pupSvg);
  puppy = { file: "img/puppy.svg", w: vb ? +vb[1] : 180, h: vb ? +vb[2] : 140 };
  console.log(`wrote www/${DIR}/img/puppy.svg (${Math.round(pupSvg.length / 1024)} KB)`);

  await ctx.close();
  const missing = SHOTS.filter((id) => !shots[id]);
  if (missing.length) throw new Error("not taken: " + missing.join(", "));

  /* The share picture. */
  const og = await browser.newPage({ viewport: { width: OG.w, height: OG.h }, deviceScaleFactor: 1, colorScheme: "light" });
  const M = brand.mark, P = M.paths, L = brand.colours.light;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  await og.setContent(`<!doctype html><html lang="en-GB"><head><base href="${URL}${DIR}/"><link rel="stylesheet" href="../css/brand.css"><link rel="stylesheet" href="site.css">
<style>html,body{margin:0;width:${OG.w}px;height:${OG.h}px;overflow:hidden;background:${L.paper};color:${L.ink}}
.og{display:grid;grid-template-columns:1fr 330px;gap:56px;align-items:center;height:100%;padding:0 72px 0 80px;box-sizing:border-box}
.og h1{font-family:var(--display);font-weight:800;font-size:76px;line-height:1;letter-spacing:-0.03em;color:${L.ink};margin:28px 0 0}
.og .phone{transform:rotate(3deg);margin-top:90px;border-width:10px;border-radius:36px}
.og .bar{position:absolute;left:0;right:0;bottom:0;height:18px;background:${L.green}}</style></head>
<body><div class="og"><div><svg viewBox="3 5 60 60" width="120" height="120"><path d="${P.box}" fill="${M.plate}" stroke="${M.outline}" stroke-width="4"/><path d="${P.learner}" fill="${M.learner}"/></svg>
<h1>${esc(brand.tagline)}</h1></div><div class="phone"><img src="img/day.webp" width="${shots.day.w}" height="${shots.day.h}" alt=""></div></div><div class="bar"></div></body></html>`);
  await og.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode().catch(() => {}))); });
  await og.screenshot({ path: path.join(WWW, DIR, OG.file), type: "png" });
  await og.close();
  console.log(`wrote www/${DIR}/${OG.file} (${OG.w} x ${OG.h})`);
} finally {
  await browser.close();
  server.close();
}
const version = (/APP_VERSION = "([^"]+)"/.exec(fs.readFileSync(path.join(WWW, "js/app/core/version.js"), "utf8")) || [])[1] || "";
fs.writeFileSync(path.join(WWW, IMG_MANIFEST), JSON.stringify({
  about: "Written by scripts/site-images.mjs (docs/site.md): the website's screenshots of the app, the app's puppy drawing for the home page, and its share picture. og.hash is what the share picture was drawn from (scripts/site-pages.mjs ogHash); --check fails when it no longer matches.",
  taken: new Date().toISOString().slice(0, 10), app: version, size: `${W} x ${H} at ${SCALE}x, light`,
  shots, puppy, og: { file: OG.file, w: OG.w, h: OG.h, hash: ogHash(WWW, brand) }
}, null, 2) + "\n");
console.log(`wrote www/${IMG_MANIFEST}. Now run npm run site, look at the pictures, and commit them.`);
