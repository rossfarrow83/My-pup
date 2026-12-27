#!/usr/bin/env node
/* The pictures on the Kickstarter page (www/back.html, docs/backers.md): taken from the app as it is now, so they show
   the current brand (name, the paw L-plate, the palette) and art. Run it on your own computer after a rebrand or a
   change of look; nothing here runs in CI.

     NODE_PATH=$(npm root -g) node scripts/back-media.mjs            write www/media/
     NODE_PATH=$(npm root -g) node scripts/back-media.mjs --out DIR  somewhere else

   It serves www/ itself, blocks every other address and puts the App Review demo progress on the "phone" before the
   app starts (scripts/store/screenshots.json demoState, as scripts/store-screenshots.mjs does). Light mode, English.
   Needs Playwright's Chromium (as the browser tests) and ffmpeg.

     puppy-game-loop.gif     360 x 779, 8 seconds at 12 frames a second: the realistic puppy game, key day 1, a toilet
                             trip (out to the garden, a wee, Yes! and a reward), under 400 KB
     puppy-game-still.webp   360 x 779: the moment marked with Yes!, for reduced motion and the pause button
     back-road.webp          390 x 844: the Road at the trial, the next step
     back-training.webp      390 x 844: the puppy game with training open
     back-certificate.webp   390 x 844: the certificate (every part passed, as a sample)
   Every still is kept under 60 KB (tests/pages.js checks the sizes). */
import { execFileSync } from "child_process";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const OUT = path.resolve(opt("--out", path.join(WWW, "media")));
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/store/screenshots.json"), "utf8"));
const fail = (m) => { console.error("back-media: " + m); process.exit(1); };
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch (e) { fail("Playwright is needed: run with NODE_PATH=$(npm root -g), as the browser tests do"); }
try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch (e) { fail("ffmpeg is needed"); }

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2", ".svg": "image/svg+xml", ".webp": "image/webp", ".jpg": "image/jpeg", ".gif": "image/gif", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".vtt": "text/vtt" };
const server = http.createServer((req, res) => {
  const f = path.join(WWW, decodeURIComponent(req.url.split("?")[0].replace(/\/$/, "/index.html")));
  if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL = `http://127.0.0.1:${server.address().port}/`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "back-media-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ffmpeg = (a) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...a], { stdio: ["ignore", "ignore", "inherit"] });
/* A PNG as WebP, at the highest quality that keeps it under max bytes. */
function webp(png, file, max = 60000) {
  for (let q = 90; q >= 30; q -= 5) {
    ffmpeg(["-i", png, "-c:v", "libwebp", "-quality", String(q), "-compression_level", "6", file]);
    if (fs.statSync(file).size < max) return q;
  }
  fail(path.basename(file) + " stays over " + max + " bytes");
}

const browser = await chromium.launch();
const problems = [];
async function phone(w, h, extra = {}) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: "light", locale: "en-GB",
    timezoneId: "Europe/London", serviceWorkers: "block", isMobile: true, hasTouch: true }, extra));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
  await ctx.addInitScript((seed) => { try { if (!localStorage.getItem("trialrun.v1")) localStorage.setItem("trialrun.v1", JSON.stringify(seed)); } catch (e) { /* no storage */ } }, CFG.demoState.state);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => problems.push("page error: " + e.message.slice(0, 200)));
  return { ctx, page };
}
const ready = (p) => p.waitForFunction(() => window.TR && window.TR.ready === true, null, { timeout: 30000 });
const calm = (p) => p.evaluate(async () => { await document.fonts.ready; const s = document.createElement("style"); s.textContent = "#toast{visibility:hidden!important}"; document.head.appendChild(s); });
/* The realistic game's key day 1 under way (the steps the demo tour's sim stop takes: scripts/demo/demo.js gameOn). */
async function game(p) {
  await p.goto(URL + "#trial"); await ready(p); await calm(p);
  await p.click('[data-sim="start"]');
  await p.click('[data-sim-session="0"]', { timeout: 20000 });
  await p.waitForSelector("#sim-bar [data-sim-act]", { timeout: 20000 });
  await sleep(1500);
  await cards(p);
  await p.evaluate(() => { const v = document.getElementById("view"); if (v) v.scrollTop = 0; window.scrollTo(0, 0); });
  await sleep(600);
}
/* A decision card in the way is answered with its first choice, as tests/lib/sim.js answers them. */
async function cards(p) {
  for (let i = 0; i < 6; i++) {
    const o = await p.$("#sim-card [data-sim-opt]"); if (!o) return;
    await o.click(); await sleep(120);
    const c = await p.$('[data-sim="choose"]'); if (c) await c.click();
    await sleep(500);
    const next = await p.$('#sim-card [data-sim="next"], #sim-card [data-sim="close"], #sim-card [data-sim="ok"]'); if (next) { await next.click(); await sleep(300); }
  }
}
const tap = (p, act) => p.evaluate((a) => { const b = document.querySelector(`#sim-bar [data-sim-act="${a}"]`); if (b && !b.disabled) { b.click(); return true; } return false; }, act);

try {
  /* 1. The game loop and its still: about 8 seconds of the game as screenshots (lossless frames make a small GIF),
     shown at 12 frames a second, then a GIF with one palette for the whole loop. */
  {
    const { ctx, page } = await phone(360, 779);
    await game(page);
    /* The toilet trip: out to the garden, and when the puppy wees (the game holds the clock for the moment) Yes! and a
       reward, as the page's caption says. Frames are taken from just before the trip to a little after the reward. */
    const moment = () => page.evaluate(() => !!document.querySelector("#sim-moment"));
    const shot = (i) => page.screenshot({ path: path.join(TMP, `f${String(i).padStart(3, "0")}.png`) });
    let n = 0, wee = -1, done = -1;
    const t0 = Date.now();
    while (n < 300) {
      const t = Date.now();
      if (n === 8) await tap(page, "takeOut");
      if (await page.$("#sim-card [data-sim-opt]")) await cards(page);
      if (wee < 0 && await moment()) wee = n;
      if (wee >= 0 && n === wee + 6) await tap(page, "mark");
      if (wee >= 0 && n === wee + 12) { await tap(page, "reward"); done = n; }
      await shot(n++);
      if (done >= 0 && n > done + 24 && n >= 96) break;
      const left = 83 - (Date.now() - t); if (left > 0) await sleep(left);
    }
    if (wee < 0) throw new Error("the puppy did not wee in the garden within " + Math.round((Date.now() - t0) / 1000) + " seconds");
    /* The still: the moment marked (Yes! pressed). */
    fs.copyFileSync(path.join(TMP, `f${String(Math.min(n - 1, wee + 8)).padStart(3, "0")}.png`), path.join(TMP, "still.png"));
    /* Keeps 96 frames (8 seconds) around the moment: from a few seconds before the wee. */
    const first = Math.max(0, Math.min(wee - 40, n - 96));
    for (let i = 0; i < n; i++) { const f = path.join(TMP, `f${String(i).padStart(3, "0")}.png`); if (i < first || i >= first + 96) fs.rmSync(f); }
    const frames = path.join(TMP, "f%03d.png");
    await ctx.close();
    const pal = path.join(TMP, "pal.png"), gif = path.join(OUT, "puppy-game-loop.gif");
    let colours = 128;
    for (;;) {
      ffmpeg(["-framerate", "12", "-start_number", String(first), "-i", frames, "-vf", `palettegen=max_colors=${colours}:stats_mode=diff`, pal]);
      ffmpeg(["-framerate", "12", "-start_number", String(first), "-i", frames, "-i", pal, "-lavfi", "paletteuse=dither=none:diff_mode=rectangle", "-loop", "0", gif]);
      if (fs.statSync(gif).size < 400 * 1024 || colours <= 32) break;
      colours -= 32;
    }
    if (fs.statSync(gif).size >= 400 * 1024) problems.push("puppy-game-loop.gif is over 400 KB");
    console.log(`wrote puppy-game-loop.gif (${Math.round(fs.statSync(gif).size / 1024)} KB, ${colours} colours)`);
    webp(path.join(TMP, "still.png"), path.join(OUT, "puppy-game-still.webp"));
    console.log("wrote puppy-game-still.webp");
  }
  /* 2. Training, in the same game. */
  {
    const { ctx, page } = await phone(390, 844);
    await game(page);
    /* Train shows once the puppy is free (no card, no moment, nothing under way): waited for, up to 20 seconds. */
    let trained = false;
    for (let i = 0; i < 60 && !trained; i++) { await cards(page); trained = await tap(page, "train"); if (!trained) await sleep(330); }
    if (!trained) problems.push("training: no Train button in the game");
    await sleep(900);
    await page.evaluate(() => { const t = document.querySelector("#view .card h2, #view .card h3"); const el = [...document.querySelectorAll("#view h2, #view h3")].find((h) => /sit|train/i.test(h.textContent)) || t; if (el) el.scrollIntoView({ block: "center" }); });
    await sleep(400);
    await page.screenshot({ path: path.join(TMP, "training.png") });
    webp(path.join(TMP, "training.png"), path.join(OUT, "back-training.webp"));
    console.log("wrote back-training.webp");
    await ctx.close();
  }
  /* 3. The Road, at the next step. */
  {
    const { ctx, page } = await phone(390, 844);
    await page.goto(URL + "#road"); await ready(page); await calm(page);
    await page.evaluate(() => { const s = document.querySelector("#view .stop.next, #view .stop.cur, #view [aria-current]"); if (s) s.scrollIntoView({ block: "center" }); });
    await sleep(600);
    await page.screenshot({ path: path.join(TMP, "road.png") });
    webp(path.join(TMP, "road.png"), path.join(OUT, "back-road.webp"));
    console.log("wrote back-road.webp");
    await ctx.close();
  }
  /* 4. The certificate: every part passed, as the demo tour's certificate stop sets it (scripts/demo/demo.js). */
  {
    const { ctx, page } = await phone(390, 844);
    await page.goto(URL + "#road"); await ready(page); await calm(page);
    await page.evaluate(() => {
      const T = window.TR, X = T.S.test;
      Object.assign(X.mc, { status: "done", passed: true, score: 18, total: 20 });
      Object.assign(X.hz, { status: "done", passed: true, found: [1, 2, 3, 4, 5, 6] });
      Object.assign(X.rd, { status: "done", passed: true, score: 13 });
      T.S.trial.status = "done"; T.S.road.trialDone = true;
      if (T.S.match && (!T.S.match.a || T.S.match.a.alone === undefined)) T.S.match.a = Object.assign({ alone: 1, ex: 1, home: 1, groom: 1, budget: 1, exp: 0, kids: 1 }, T.S.match.a);
      T.save(); T.go("pass");
    });
    await page.waitForSelector("#view .cert");
    await page.evaluate(() => { const c = document.querySelector("#view .cert"); const v = document.getElementById("view"); if (c && v) v.scrollTop += c.getBoundingClientRect().top - v.getBoundingClientRect().top - 12; });
    await sleep(600);
    await page.screenshot({ path: path.join(TMP, "cert.png") });
    webp(path.join(TMP, "cert.png"), path.join(OUT, "back-certificate.webp"));
    console.log("wrote back-certificate.webp");
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
}
if (problems.length) { console.error("Problems:\n- " + problems.join("\n- ")); process.exit(1); }
