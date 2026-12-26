#!/usr/bin/env node
/* A short walkthrough video of the investor demo (docs/demo.md, "The walkthrough video"), for the owner to send to
   investors and to use on a crowdfunding page. Run it on your own computer; it is slow, so it is not in CI.

     npm run demo:video                    English: builds the demo, records it, writes dist/demo-video/
     npm run demo:video -- --lang de       German (or cy, Welsh): the demo switched to that language, captions too
     ... --out DIR                         somewhere else than dist/demo-video/
     ... --no-build                        use the dist/demo/ already there (npm run demo) instead of building it
     ... --keep-raw                        keep Playwright's raw recording (.webm) next to the outputs
     ... --help                            this text

   What it does:
   1. builds the demo (scripts/demo.mjs) and serves dist/demo/ on this computer only (localhost);
   2. walks the presenter tour's 13 stops (window.TRDemo.go, as the "Demo tour" panel does) with Playwright in a
      phone-sized window (390 x 844 at device scale 2), recorded with Playwright's recordVideo. Each stop stays on
      screen 4 to 7 seconds, with a few real taps (the puppy game: play, feed, a decision card; the next lesson card;
      a theory answer; the draft lesson clip playing) and gentle scrolls, so it is not a slide show;
   3. draws a caption per stop (scripts/demo/video-captions.json; en, with de and cy drafts) and the first and last
      cards into the page with an overlay injected only while recording: the demo build itself is unchanged. The
      first card has the title and "Demo with sample data. Draft content, not yet reviewed by a vet."; the last card
      the same notice and "Prototype, December 2026";
   4. checks that no request left localhost (every request is recorded; anything else is also blocked);
   5. cuts the recording to the stops (no loading in between) and converts it with ffmpeg: an H.264 MP4 (yuv420p,
      faststart, no sound, 1080 pixels tall), a 1080 x 1080 square version (the phone picture whole, centred on a
      dark background: a square crop would cut off the demo banner and the captions), a poster JPG (the title card)
      and a GIF of the first 10 seconds (under 8 MB).
   Needs Playwright with its Chromium (as the browser tests: NODE_PATH=$(npm root -g) is found on its own) and ffmpeg
   with ffprobe. Every name and figure on screen is the demo's sample data. */
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { spawnSync, execFileSync } from "child_process";
import { createRequire } from "module";
import { fileURLToPath } from "url";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEMO = path.join(ROOT, "dist", "demo");
export const CAPTIONS_FILE = path.join(ROOT, "scripts", "demo", "video-captions.json");
export const LANGS = ["en", "de", "cy"];
export const VIEWPORT = { width: 390, height: 844, scale: 2 };
export const OUT_HEIGHT = 1080;
export const SQUARE = 1080;
export const GIF_SECONDS = 10;
export const GIF_MAX_BYTES = 8 * 1024 * 1024;
export const USAGE = `Usage: npm run demo:video [-- --lang en|de|cy] [--out DIR] [--no-build] [--keep-raw]
  --lang L     the demo's language and the captions' (default en; de and cy are drafts)
  --out DIR    where the files go (default dist/demo-video/)
  --no-build   use the dist/demo/ already built (npm run demo)
  --keep-raw   keep the raw recording (.webm)
  --help       this text`;

/* ---------- arguments ---------- */
export class ArgError extends Error {}
export function parseArgs(argv) {
  const o = { lang: "en", out: path.join(ROOT, "dist", "demo-video"), build: true, keepRaw: false, help: false };
  const value = (a, i, name) => {
    const eq = a.indexOf("=");
    if (eq >= 0) return { v: a.slice(eq + 1), skip: 0 };
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) throw new ArgError(`${name} needs a value`);
    return { v, skip: 1 };
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], name = a.split("=")[0];
    if (name === "--lang" || name === "--out") {
      const { v, skip } = value(a, i, name); i += skip;
      if (!v) throw new ArgError(`${name} needs a value`);
      if (name === "--lang") o.lang = v; else o.out = path.resolve(v);
    } else if (a === "--no-build") o.build = false;
    else if (a === "--keep-raw") o.keepRaw = true;
    else if (a === "--help" || a === "-h") o.help = true;
    else if (a.startsWith("-")) throw new ArgError(`unknown option ${a}`);
    else throw new ArgError(`unexpected argument ${a}`);
  }
  if (!LANGS.includes(o.lang)) throw new ArgError(`--lang must be one of ${LANGS.join(", ")}, not ${o.lang}`);
  const www = path.join(ROOT, "www");
  if (o.out === ROOT || o.out === www || o.out.startsWith(www + path.sep) || o.out === DEMO || o.out.startsWith(DEMO + path.sep)) throw new ArgError("--out must not be the repository, www/ or dist/demo/");
  return o;
}

/* ---------- the plan: what is on screen, in order, and for how long ---------- */
/* Each segment: the tour stop it shows (window.TRDemo.go), its caption (video-captions.json key = id), seconds on
   screen, what is set up before it is recorded (before) and what is done while it is (during). Cards have no stop. */
export const SEGMENTS = [
  { id: "title", card: "title", seconds: 4.5 },
  { id: "first", stop: "first", seconds: 4.5 },
  /* The puppy game: played on until the puppy is awake and showing that it needs the toilet (sniffing, circling);
     the player goes to the room the puppy is in (if not there already), takes it outside and says "Yes!"; then on to
     the next decision card, answered with its first choice, and back to the room. The card is shown with the room
     above it and its bottom just above the caption. */
  { id: "sim", stop: "sim", seconds: 7.5, before: [["awake"]], during: [["wait", 1000], ["maybe", ".sim-room:has(.paw):not(.here)"], ["wait", 1500], ["tap", '[data-sim-act="takeOut"]'], ["wait", 2600], ["tap", '[data-sim-act="mark"]']] },
  { id: "decision", stop: "sim", seconds: 6.5, before: [["decision"]], during: [["wait", 1600], ["tap", "#sim-card [data-sim-opt]"], ["wait", 1000], ["tap", '[data-sim="choose"]'], ["wait", 400], ["scroll", "#view", -3000]] },
  { id: "lesson", stop: "lesson", seconds: 6, during: [["wait", 2600], ["tap", '#view [data-act="lnext"]']] },
  /* The draft lesson clip: the tour stop presses Watch on lesson 1's first card; it plays, with its captions and badge. */
  { id: "clip", stop: "clip", seconds: 5.5, during: [["wait", 1200]] },
  { id: "theory", stop: "theory", seconds: 5.5, during: [["wait", 2300], ["tap", "#view [data-tq]"]] },
  { id: "certificate", stop: "certificate", seconds: 5.5, before: [["into", "#view .cert"]] },
  /* The household panel: wait for the sharing choice to be there and stay (the demo's live connection now says it is
     up at once, demo-kit/net.js, so the panel no longer falls back to "Live sharing is not available right now"). */
  { id: "household", stop: "household", seconds: 5, before: [["steady", '#lh-panel [data-act="lhshareon"]', 1500], ["into", "#lh-panel"]] },
  { id: "companion", stop: "companion", seconds: 5, during: [["wait", 2000], ["glide", "#view .cmp-fieldset"]] },
  { id: "meetups", stop: "meetups", seconds: 5.5, during: [["wait", 1800], ["scroll", "#view", 230]] },
  { id: "qa", stop: "qa", seconds: 5, during: [["wait", 2200], ["scroll", "#view", 150]] },
  { id: "cohort", stop: "cohort", seconds: 5.5, during: [["wait", 2000], ["scroll", "", 260]] },
  { id: "council", stop: "council", seconds: 5, during: [["wait", 2000], ["scroll", "", 220]] },
  { id: "insights", stop: "insights", seconds: 5.5, before: [["into", "#tab-insights"]], during: [["wait", 2000], ["scroll", "", 200]] },
  { id: "end", card: "end", seconds: 4.5 }
];
export const plannedSeconds = (segs = SEGMENTS) => segs.reduce((s, x) => s + x.seconds, 0);
export const outputNames = (lang, out) => {
  const base = path.join(out, `${BUNDLE}-${lang}`);
  return { mp4: base + ".mp4", square: base + "-square.mp4", poster: base + "-poster.jpg", gif: base + `-first-${GIF_SECONDS}s.gif`, raw: base + "-raw.webm" };
};

/* The captions for a language, every key there (English stands in for nothing: a missing one is an error). */
export function readCaptions(lang, file = CAPTIONS_FILE) {
  const all = JSON.parse(fs.readFileSync(file, "utf8"));
  const c = all[lang];
  if (!c) throw new Error(`video-captions.json has no ${lang}`);
  const want = ["title", "draft", "end", ...SEGMENTS.filter((s) => !s.card).map((s) => s.id)];
  const missing = want.filter((k) => typeof c[k] !== "string" || !c[k].trim());
  if (missing.length) throw new Error(`video-captions.json ${lang} lacks ${missing.join(", ")}`);
  return c;
}

/* ---------- helpers ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rel = (f) => path.relative(process.cwd(), f) || f;
const mb = (n) => (n / 1048576).toFixed(2) + " MB";
function loadPlaywright() {
  const require = createRequire(import.meta.url);
  try { return require("playwright"); } catch (e) { /* not local: try the global packages, as the browser tests use */ }
  try {
    const root = execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim();
    return createRequire(path.join(root, "noop.js"))("playwright");
  } catch (e) { throw new Error("Playwright is needed (npm i -g playwright && npx playwright install chromium), as for the browser tests"); }
}
const has = (cmd) => spawnSync(cmd, ["-version"], { encoding: "utf8" }).status === 0;
function ffmpeg(args, what) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`ffmpeg (${what}) failed: ${(r.stderr || "").slice(-1500)}`);
}
export function probe(file) {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=width,height,codec_name,pix_fmt,codec_type", "-of", "json", file], { encoding: "utf8" });
  const j = JSON.parse(r.stdout || "{}");
  const v = (j.streams || []).find((s) => s.codec_type === "video") || {};
  let duration = parseFloat((j.format || {}).duration);
  if (!isFinite(duration)) {
    /* A recording without a duration in its header: decode it and read the last time. */
    const d = spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-f", "null", "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const m = [...(d.stderr || "").matchAll(/time=(\d+):(\d+):(\d+\.\d+)/g)].pop();
    duration = m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : NaN;
  }
  return { duration, width: v.width, height: v.height, codec: v.codec_name, pix: v.pix_fmt, audio: (j.streams || []).some((s) => s.codec_type === "audio") };
}

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".vtt": "text/vtt", ".txt": "text/plain", ".mp3": "audio/mpeg", ".webp": "image/webp", ".mp4": "video/mp4", ".m4a": "audio/mp4" };
const serve = (root) => http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(req.url.split("?")[0].replace(/\/$/, "/index.html")));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
});

/* ---------- the overlay, drawn in the page while recording (never part of the demo build) ---------- */
/* The cards' colours are the brand's (www/brand.json: light ink, paper and sun); the plate is the brand's mark, drawn by the
   page's own .plate rule (css/brand.css, written by scripts/brand.mjs). */
const BRAND_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, "www", "brand.json"), "utf8"));
const BRAND_C = BRAND_JSON.colours.light;
/* The files' names start with the product's name from brand.json, in lower case, as the demo bundle's (scripts/demo.mjs). */
const BUNDLE = BRAND_JSON.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") + "-demo";
const OVERLAY_CSS = `
#toast { visibility: hidden !important; }
#dv-caption { position: fixed; left: 16px; right: 16px; bottom: 96px; z-index: 2147483646; box-sizing: border-box; margin: 0;
  padding: 12px 16px; border-radius: 14px; background: ${BRAND_C.ink}F0; color: #fff; text-align: center; text-wrap: balance;
  font: 700 21px/1.3 'Atkinson Hyperlegible', Verdana, sans-serif; letter-spacing: 0.005em; box-shadow: 0 6px 22px rgba(0, 0, 0, 0.35); pointer-events: none; }
#dv-card { position: fixed; inset: 0; z-index: 2147483647; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center;
  align-items: center; gap: 26px; padding: 56px 36px; background: ${BRAND_C.ink}; color: #fff; text-align: center; }
#dv-caption[hidden], #dv-card[hidden] { display: none; }
#dv-card .dv-plate { width: 92px; height: 92px; }
#dv-card .dv-title { margin: 0; font: 800 33px/1.15 'Bricolage Grotesque', 'Trebuchet MS', sans-serif; text-wrap: balance; }
#dv-card .dv-big { margin: 0; font: 800 30px/1.2 'Bricolage Grotesque', 'Trebuchet MS', sans-serif; }
#dv-card .dv-line { margin: 0; font: 700 23px/1.3 'Atkinson Hyperlegible', Verdana, sans-serif; color: ${BRAND_C.sun}; }
#dv-card .dv-note { margin: 0; padding-top: 22px; border-top: 2px solid rgba(255, 255, 255, 0.35); max-width: 318px;
  font: 400 19px/1.4 'Atkinson Hyperlegible', Verdana, sans-serif; color: ${BRAND_C.paper}; text-wrap: balance; }`;
/* Runs in the page: puts the overlay in (once per page) and shows a caption or a card. Returns where the caption is. */
function overlay(o) {
  const doc = document;
  if (!doc.getElementById("dv-style")) { const st = doc.createElement("style"); st.id = "dv-style"; st.textContent = o.css; doc.head.appendChild(st); }
  let cap = doc.getElementById("dv-caption"), card = doc.getElementById("dv-card");
  if (!cap) { cap = doc.createElement("p"); cap.id = "dv-caption"; cap.setAttribute("aria-hidden", "true"); doc.body.appendChild(cap); }
  if (!card) { card = doc.createElement("div"); card.id = "dv-card"; card.setAttribute("aria-hidden", "true"); doc.body.appendChild(card); }
  cap.textContent = o.caption || ""; cap.hidden = !o.caption;
  card.hidden = !o.card;
  if (o.card) {
    const el = (tag, cls, text) => { const e = doc.createElement(tag); e.className = cls; e.textContent = text; return e; };
    card.replaceChildren(el("div", "dv-plate plate", o.plate), ...(o.card === "title" ? [el("h1", "dv-title", o.title)] : [el("p", "dv-big", o.brand), el("p", "dv-line", o.end)]), el("p", "dv-note", o.draft));
    const head = card.querySelector(".dv-title, .dv-big"); if (head) head.setAttribute("lang", o.lang);
  }
  card.setAttribute("lang", o.lang); cap.setAttribute("lang", o.lang);
  const shown = o.card ? card : cap, r = shown.getBoundingClientRect();
  const lh = parseFloat(getComputedStyle(cap).lineHeight) || 27;
  const inner = [...shown.querySelectorAll("*")].concat(shown).map((e) => e.getBoundingClientRect());
  return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: innerWidth, h: innerHeight,
    lines: o.card ? 0 : Math.round((r.height - 24) / lh), out: inner.some((q) => q.width && (q.left < 0 || q.right > innerWidth || q.top < 0 || q.bottom > innerHeight)) };
}

/* ---------- recording ---------- */
async function record(opts, URL, captions, rawDir) {
  const { chromium } = loadPlaywright();
  const strings = JSON.parse(fs.readFileSync(path.join(ROOT, "www", "content", opts.lang, "strings.json"), "utf8"));
  const brand = JSON.parse(fs.readFileSync(path.join(ROOT, "www", "brand.json"), "utf8"));
  const card = { css: OVERLAY_CSS, lang: opts.lang, plate: strings["mark.learner_letter"] || "L", title: captions.title, draft: captions.draft, end: captions.end, brand: brand.name };
  const browser = await chromium.launch();
  const W = VIEWPORT.width, H = VIEWPORT.height, S = VIEWPORT.scale;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: S, colorScheme: "light", reducedMotion: "no-preference",
    locale: { en: "en-GB", de: "de-DE", cy: "cy-GB" }[opts.lang], timezoneId: "Europe/London", recordVideo: { dir: rawDir, size: { width: W * S, height: H * S } } });
  const origin = new globalThis.URL(URL).origin;
  const net = { all: 0, outside: [] }, problems = [], notes = [];
  /* Every request of the context: nothing may go anywhere but the demo's own server on this computer. */
  ctx.on("request", (r) => { net.all++; const u = r.url(); if (!u.startsWith(origin + "/") && !/^(data|blob):/.test(u)) net.outside.push(r.method() + " " + u); });
  await ctx.route(/^(?!https?:\/\/localhost[:/])[a-z]+:\/\//i, (r) => r.abort());
  const page = await ctx.newPage();
  const t0 = Date.now();
  /* Chromium's screencast (what recordVideo records) sends frames the size of the window in CSS pixels, whatever the
     device scale: a 390 x 844 picture. So the page keeps its 390 x 844 layout at scale 2, and the picture the
     screencast sees is drawn twice as large (780 x 1688, every pixel of the scale-2 rendering). The page itself
     sees nothing of this (innerWidth 390, devicePixelRatio 2); taps are DOM clicks, so no coordinates are involved. */
  const cdp = await ctx.newCDPSession(page);
  const sharp = async () => {
    try {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: S, mobile: false, scale: S, dontSetVisibleSize: true });
      await cdp.send("Emulation.setVisibleSize", { width: W * S, height: H * S });
    } catch (e) { notes.push("could not record at full resolution (" + e.message.split("\n")[0] + "): the video is upscaled"); }
  };
  await sharp();
  page.on("pageerror", (e) => notes.push("page error: " + e.message.slice(0, 200)));
  page.on("console", (m) => { if (m.type() === "error") notes.push("console error: " + m.text().slice(0, 200)); });
  const now = () => (Date.now() - t0) / 1000;
  const ready = () => page.waitForFunction(() => !document.getElementById("app") || (window.TR && window.TR.ready === true), null, { timeout: 30000 }).catch(() => {});
  const settle = async () => { await ready(); await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {}); };
  const show = async (o) => {
    const at = await page.evaluate(overlay, Object.assign({}, card, o));
    if (at.w !== W || at.h !== H) problems.push(`the page is laid out at ${at.w} x ${at.h}, not ${W} x ${H}`);
    const what = o.card || o.caption;
    if (at.out) problems.push(`the overlay for "${what}" does not fit on the screen`);
    if (!o.card && (at.left < 12 || at.right > at.w - 12 || at.bottom > at.h - 12 || at.lines > 3)) problems.push(`the caption "${what}" is outside the safe margins or longer than 3 lines (${JSON.stringify(at)})`);
  };
  const go = async (id) => {
    await page.evaluate((id) => window.TRDemo.go(id), id).catch(() => { /* the page moved on to another one */ });
    const ok = await page.waitForFunction((id) => document.documentElement.getAttribute("data-demo-stop") === id, id, { timeout: 60000 }).then(() => true, () => false);
    if (!ok) problems.push(`the tour stop "${id}" did not finish setting up`);
    await sharp();
    await settle();
    await sleep(600);
  };
  const steps = async (list) => {
    for (const [what, a, b] of list || []) {
      if (what === "wait") await sleep(a);
      else if (what === "tap" || what === "maybe") {
        /* A tap (a DOM click on the control, as a finger would); "maybe" only if the control is there. */
        const ok = await page.evaluate((sel) => { const el = document.querySelector(sel); if (!el || !el.getClientRects().length || el.disabled) return false; el.click(); return true; }, a);
        if (!ok && what === "tap") notes.push(`tap ${a}: not on screen`);
      }
      else if (what === "steady") {
        /* Until the element has been on screen for b milliseconds without a break (at most 20 s). */
        const until = Date.now() + 20000; let since = 0;
        while (Date.now() < until) {
          const here = await page.evaluate((sel) => !!document.querySelector(sel), a);
          if (!here) since = 0; else if (!since) since = Date.now(); else if (Date.now() - since >= b) break;
          await sleep(150);
        }
        if (!since || Date.now() - since < b) notes.push(`${a} did not settle`);
      } else if (what === "scroll") await page.evaluate(([sel, dy]) => { const el = sel ? document.querySelector(sel) : document.scrollingElement; if (el) el.scrollBy({ top: dy, behavior: "smooth" }); }, [a, b]);
      else if (what === "glide") await page.evaluate((sel) => {
        /* A smooth scroll that brings the element to the top of the app's screen. */
        const el = document.querySelector(sel), v = document.querySelector("#view"); if (!el || !v) return;
        v.scrollBy({ top: el.getBoundingClientRect().top - v.getBoundingClientRect().top - 8, behavior: "smooth" });
      }, a);
      else if (what === "into") {
        /* Scrolls the element to the top of its scrolling box (the app's screen, or the page under the sticky banner). */
        await page.evaluate((sel) => {
          const el = document.querySelector(sel); if (!el) return;
          const v = document.querySelector("#view");
          if (v && v.contains(el)) { v.scrollTop += el.getBoundingClientRect().top - v.getBoundingClientRect().top - 8; return; }
          const bar = document.getElementById("demo-banner"), top = bar ? bar.getBoundingClientRect().bottom : 0;
          window.scrollBy(0, el.getBoundingClientRect().top - top - 12);
        }, a);
        await sleep(400);
      } else if (what === "awake") {
        /* The game's own engine runs on, minute by minute, until the puppy is awake and free (cards on the way are
           answered with their first choice through the screen, as the tour's midDay() does). */
        const state = await page.evaluate(async () => {
          const T = window.TR, m = T.sim && T.sim(); if (!m) return "no game";
          const pause = (ms) => new Promise((r) => setTimeout(r, ms));
          for (let n = 0; n < 600; n++) {
            const v = m.getView({});
            if (v.decision) {
              T.rerender(); await pause(60);
              const o = document.querySelector("#sim-card [data-sim-opt]"); if (o) o.click(); await pause(40);
              const c = document.querySelector('[data-sim="choose"]'); if (c) c.click(); await pause(80);
              continue;
            }
            const free = !v.puppy.asleep && !v.activity && !v.player.away && !v.clock.isNight;
            if (free && (n > 300 || (v.puppy.signals || []).some((g) => /circl|noseDown|sniff/i.test(g.id)))) break;
            m.step(1);
          }
          T.rerender(); await pause(100);
          const main = document.querySelector("#view"); if (main) main.scrollTop = 0;
          return m.getView({}).puppy.asleep ? "asleep" : "awake";
        });
        if (state !== "awake") notes.push("the puppy game: the puppy is " + state);
        await sleep(500);
      } else if (what === "decision") {
        /* The puppy game's own engine runs on, minute by minute, until the next decision card comes up (as the
           tour's midDay() does), and the card is scrolled into view. */
        const got = await page.evaluate(() => {
          const m = window.TR.sim && window.TR.sim(); if (!m) return false;
          for (let n = 0; n < 900 && !m.getView({}).decision; n++) m.step(1);
          window.TR.rerender();
          return !!m.getView({}).decision;
        });
        if (!got) problems.push("no decision card came up in the puppy game");
        await page.waitForSelector("#sim-card [data-sim-opt]", { timeout: 10000 }).catch(() => {});
        await page.evaluate(() => {
          /* The card's bottom just above where the caption goes (what lies under the card stays behind the caption),
             but never its top under the app's top bar. */
          const v = document.querySelector("#view"), c = document.querySelector("#sim-card"); if (!v || !c) return;
          const r = c.getBoundingClientRect(), top = v.getBoundingClientRect().top + 8;
          v.scrollTop += Math.min(r.bottom - (innerHeight - 190), r.top - top);
        });
        await sleep(500);
      }
    }
  };

  const marks = [];
  /* The demo, fresh, in the chosen language (the presenter panel's switch reloads the app in it). */
  await page.goto(URL + "?reset=1"); await sharp(); await settle();
  if (opts.lang !== "en") {
    await Promise.all([page.waitForNavigation({ timeout: 30000 }).catch(() => {}), page.evaluate((l) => window.TRDemo.setLang(l), opts.lang)]);
    await sharp(); await settle();
    const l = await page.evaluate(() => document.documentElement.lang.split("-")[0]);
    if (l !== opts.lang) problems.push(`the demo did not switch to ${opts.lang} (${l})`);
  }
  for (const seg of SEGMENTS) {
    if (seg.card) await show({ card: seg.card, caption: "" });
    else {
      const here = await page.evaluate(() => document.documentElement.getAttribute("data-demo-stop"));
      if (here !== seg.stop) await go(seg.stop);
      await steps(seg.before);
      await show({ card: "", caption: captions[seg.id] });
    }
    await sleep(350);
    const start = now();
    await steps(seg.during);
    const left = seg.seconds - (now() - start);
    if (left > 0) await sleep(left * 1000);
    marks.push({ id: seg.id, start, end: now() });
    console.log(`  ${seg.id.padEnd(12)} ${(marks.at(-1).end - start).toFixed(1)} s`);
  }
  const closing = now();
  const video = page.video();
  await ctx.close();
  const raw = await video.path();
  await browser.close();
  return { raw, marks, closing, net, problems, notes };
}

/* ---------- converting ---------- */
function convert(rec, files, opts) {
  /* The recording starts a moment after the page is made: the difference between the time measured here and the
     recording's own length puts the marks on the recording's timeline. */
  const len = probe(rec.raw).duration;
  const shift = isFinite(len) ? Math.max(0, rec.closing - len) : 0;
  const cut = rec.marks.map((m) => ({ id: m.id, a: Math.max(0, m.start - shift), b: Math.max(0, m.end - shift) }));
  const parts = cut.map((c, i) => `[0:v]trim=start=${c.a.toFixed(3)}:end=${c.b.toFixed(3)},setpts=PTS-STARTPTS[s${i}]`).join(";");
  const join = cut.map((c, i) => `[s${i}]`).join("") + `concat=n=${cut.length}:v=1:a=0,fps=25,split=2[p][q]`;
  const portrait = `[p]scale=-2:${OUT_HEIGHT}:flags=lanczos,setsar=1,format=yuv420p[mp4]`;
  const square = `[q]scale=-2:${SQUARE}:flags=lanczos,pad=${SQUARE}:${SQUARE}:(ow-iw)/2:0:color=0x17201B,setsar=1,format=yuv420p[sq]`;
  const x264 = ["-c:v", "libx264", "-preset", "slow", "-crf", "20", "-profile:v", "high", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", "-map_metadata", "-1"];
  ffmpeg(["-i", rec.raw, "-filter_complex", `${parts};${join};${portrait};${square}`, "-map", "[mp4]", ...x264, files.mp4, "-map", "[sq]", ...x264, files.square], "MP4s");
  /* The poster: the middle of the title card. */
  const title = cut.find((c) => c.id === "title");
  ffmpeg(["-ss", ((title.b - title.a) / 2).toFixed(2), "-i", files.mp4, "-frames:v", "1", "-q:v", "2", files.poster], "poster");
  /* The GIF: the first 10 seconds, a palette made for them; smaller until it is under 8 MB. */
  for (const [w, fps] of [[360, 12], [320, 10], [270, 8]]) {
    ffmpeg(["-t", String(GIF_SECONDS), "-i", files.mp4, "-vf", `fps=${fps},scale=${w}:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[pal];[b][pal]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, "-loop", "0", files.gif], "GIF");
    if (fs.statSync(files.gif).size < GIF_MAX_BYTES) break;
  }
  if (!opts.keepRaw) fs.rmSync(rec.raw, { force: true }); else fs.renameSync(rec.raw, files.raw);
  return { shift, cut };
}

/* ---------- main ---------- */
async function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (e) {
    if (!(e instanceof ArgError)) throw e;
    console.error("demo-video: " + e.message + "\n" + USAGE); process.exit(2);
  }
  if (opts.help) { console.log(USAGE); return; }
  for (const c of ["ffmpeg", "ffprobe"]) if (!has(c)) { console.error(`demo-video: ${c} is needed (https://ffmpeg.org/download.html)`); process.exit(2); }
  const captions = readCaptions(opts.lang);
  console.log(`demo-video: ${opts.lang}, ${SEGMENTS.length} segments, about ${plannedSeconds().toFixed(0)} s planned`);

  if (opts.build) {
    const b = spawnSync(process.execPath, [path.join(ROOT, "scripts", "demo.mjs")], { cwd: ROOT, encoding: "utf8" });
    if (b.status !== 0) { console.error("demo-video: the demo build failed\n" + (b.stderr || b.stdout)); process.exit(1); }
    console.log((b.stdout || "").trim());
  } else if (!fs.existsSync(path.join(DEMO, "index.html"))) { console.error("demo-video: no dist/demo/: run npm run demo first, or leave out --no-build"); process.exit(1); }

  fs.mkdirSync(opts.out, { recursive: true });
  const files = outputNames(opts.lang, opts.out);
  const rawDir = fs.mkdtempSync(path.join(os.tmpdir(), "tr-demo-video-"));
  const srv = serve(DEMO);
  await new Promise((res, rej) => { srv.once("error", rej); srv.listen(0, "localhost", res); });
  const URL = `http://localhost:${srv.address().port}/`;
  let rec;
  try { rec = await record(opts, URL, captions, rawDir); } finally { srv.close(); }

  for (const n of [...new Set(rec.notes)]) console.warn("  note: " + n);
  if (rec.net.outside.length) {
    console.error(`demo-video: ${rec.net.outside.length} request(s) tried to leave localhost (blocked); nothing written:\n- ` + rec.net.outside.slice(0, 20).join("\n- "));
    fs.rmSync(rawDir, { recursive: true, force: true }); process.exit(1);
  }
  console.log(`demo-video: ${rec.net.all} requests, every one to localhost`);
  const { shift } = convert(rec, files, opts);
  fs.rmSync(rawDir, { recursive: true, force: true });

  /* What was written, checked. */
  const problems = rec.problems.slice();
  const m = probe(files.mp4), s = probe(files.square), g = probe(files.gif);
  if (m.codec !== "h264" || m.pix !== "yuv420p" || m.audio || m.height > OUT_HEIGHT) problems.push(`the MP4 is ${m.codec} ${m.pix} ${m.width}x${m.height}${m.audio ? " with sound" : ""}`);
  if (s.codec !== "h264" || s.width !== SQUARE || s.height !== SQUARE || s.audio) problems.push(`the square MP4 is ${s.codec} ${s.width}x${s.height}`);
  if (!(m.duration >= 60 && m.duration <= 100)) problems.push(`the video is ${m.duration.toFixed(1)} s long, not 60 to 100`);
  if (fs.statSync(files.gif).size >= GIF_MAX_BYTES) problems.push("the GIF is 8 MB or more");
  const row = (f, extra) => console.log(`  ${rel(f).padEnd(44)} ${mb(fs.statSync(f).size).padStart(9)}  ${extra}`);
  console.log(`demo-video: written (recording started ${shift.toFixed(2)} s after the page opened):`);
  row(files.mp4, `${m.width}x${m.height}, ${m.duration.toFixed(1)} s, H.264 ${m.pix}, no sound`);
  row(files.square, `${s.width}x${s.height}, ${s.duration.toFixed(1)} s, H.264 ${s.pix}, no sound`);
  row(files.poster, "the title card");
  row(files.gif, `${g.width}x${g.height}, ${g.duration.toFixed(1)} s`);
  if (opts.keepRaw) row(files.raw, "raw recording");
  if (problems.length) { console.error("demo-video: problems:\n- " + problems.join("\n- ")); process.exit(1); }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error(e); process.exit(1); });
