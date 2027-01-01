#!/usr/bin/env node
/* Google Play's feature graphic (docs/store-polish.md, section 1): 1024 x 500 PNG, no alpha, drawn from the brand's
   own assets only: the colours, the name, the tagline and the mark (the paw L-plate) from www/brand.json, and the
   illustrated puppy from the website's home page (www/site/img/puppy.svg, written by scripts/site-images.mjs from the
   app's own puppy drawing). No other words: no claims, prices, "free" or rankings. Needs Playwright's Chromium, as the
   browser tests do. Run it on your own computer; nothing here runs in CI:

     NODE_PATH=$(npm root -g) node scripts/feature-graphic.mjs                 writes store-screenshots/en/feature-graphic/feature-graphic.png
     ... --out <folder>            somewhere else than store-screenshots/ (the same folder as the store screenshots)
     ... --check <file>            only checks a picture: exactly 1024 x 500, PNG, no alpha

   English only: brand.json's tagline has no German or Welsh version yet (the German and Welsh listings are drafts and
   wait for the app to ship those languages). Google may crop the edges or lay its own play button over the middle on
   some surfaces, so the words keep well inside the edges. Check it by eye, and against Google's current guidance,
   before uploading. */
import fs from "fs";
import http from "http";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const W = 1024, H = 500;
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const fail = (m) => { console.error("feature-graphic: " + m); process.exit(2); };

/* PNG header: size and whether it has an alpha channel (colour types 4 and 6). */
export function pngInfo(file) {
  const b = fs.readFileSync(file);
  if (b.length < 26 || b.toString("latin1", 1, 4) !== "PNG") return { png: false, w: 0, h: 0, alpha: false };
  return { png: true, w: b.readUInt32BE(16), h: b.readUInt32BE(20), alpha: b[25] === 4 || b[25] === 6 };
}
const problemsOf = (file) => {
  const i = pngInfo(file), out = [];
  if (!i.png) out.push(file + " is not a PNG");
  else { if (i.w !== W || i.h !== H) out.push(`${file} is ${i.w} x ${i.h}, not ${W} x ${H}`); if (i.alpha) out.push(file + " has an alpha channel"); }
  return out;
};

if (args.includes("--check")) {
  const f = opt("--check", ""); if (!f || !fs.existsSync(f)) fail("--check needs a file");
  const p = problemsOf(f); if (p.length) fail(p.join("; "));
  console.log(`feature-graphic: ${f} is ${W} x ${H}, PNG, no alpha`); process.exit(0);
}

const brand = JSON.parse(fs.readFileSync(path.join(WWW, "brand.json"), "utf8"));
const PUPPY = path.join(WWW, "site/img/puppy.svg");
if (!fs.existsSync(PUPPY)) fail("www/site/img/puppy.svg is missing: run npm run site:images first");
const OUT = path.resolve(opt("--out", path.join(ROOT, "store-screenshots")));
const FILE = path.join(OUT, "en", "feature-graphic", "feature-graphic.png");

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch (e) { fail("Playwright is needed: run with NODE_PATH=$(npm root -g), as the browser tests do"); }

const TYPES = { ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
const server = http.createServer((req, res) => {
  const f = path.join(WWW, decodeURIComponent(req.url.split("?")[0]));
  if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  /* The picture is drawn with setContent (no origin), so the fonts are fetched cross-origin. */
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream", "Access-Control-Allow-Origin": "*" }); fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL = `http://127.0.0.1:${server.address().port}/`;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const L = brand.colours.light, M = brand.mark, P = M.paths;

const browser = await chromium.launch();
let problems = [];
try {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1, colorScheme: "light" });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
  /* The brand's green with the name and tagline in white on the left; the puppy on a paper-coloured disc on the right.
     Everything sits at least 64 px from the edges. */
  await page.setContent(`<!doctype html><html lang="en-GB"><head><base href="${URL}"><link rel="stylesheet" href="css/brand.css"><link rel="stylesheet" href="css/base.css">
<style>html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:${L.green}}
.fg{position:relative;display:grid;grid-template-columns:minmax(0,1fr) 320px;align-items:center;gap:36px;height:100%;padding:0 72px 0 80px;box-sizing:border-box}
.name{display:flex;align-items:center;gap:20px}
.name svg{flex:none;filter:drop-shadow(0 3px 0 rgba(0,0,0,.18))}
h1{margin:0;font-family:var(--display);font-weight:800;font-size:68px;line-height:1;letter-spacing:-0.02em;color:${L["on-green"]}}
p{margin:30px 0 0;font-family:var(--display);font-weight:600;font-size:36px;line-height:1.2;color:${L["on-green"]};max-width:520px;text-wrap:balance}
.pup{width:320px;height:320px;border-radius:50%;background:${L.paper};display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 10px ${L.sun}}
.pup img{width:270px;height:auto;transform:translateY(6px)}</style></head>
<body><div class="fg"><div><div class="name"><svg viewBox="3 5 60 60" width="92" height="92" aria-hidden="true"><path d="${P.box}" fill="${M.plate}" stroke="${M.outline}" stroke-width="4"/><path d="${P.learner}" fill="${M.learner}"/></svg>
<h1>${esc(brand.name)}</h1></div><p>${esc(brand.tagline)}</p></div>
<div class="pup"><img alt="" src="site/img/puppy.svg"></div></div></body></html>`);
  const fonts = await page.evaluate(async () => {
    await Promise.all(['800 68px "Bricolage Grotesque"', '600 36px "Bricolage Grotesque"'].map((f) => document.fonts.load(f)));
    await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    return document.fonts.check('800 68px "Bricolage Grotesque"');
  });
  if (!fonts) problems.push("the display font (Bricolage Grotesque) did not load");
  /* Nothing may spill past the picture or crowd its edges. */
  const fit = await page.evaluate(() => {
    const out = [], edge = 56;
    for (const el of document.querySelectorAll("h1, p, .name svg, .pup")) { const r = el.getBoundingClientRect(); if (r.left < edge || r.top < edge || r.right > innerWidth - edge || r.bottom > innerHeight - edge) out.push(el.tagName.toLowerCase() + " is within " + edge + " px of an edge"); }
    const h1 = document.querySelector("h1"); if (h1.scrollWidth > h1.clientWidth + 1 || h1.getBoundingClientRect().height > 100) out.push("the name does not fit on one line");
    if (!document.querySelector(".pup img").naturalWidth) out.push("the puppy did not load");
    return out;
  });
  problems = problems.concat(fit);
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  await page.screenshot({ path: FILE, type: "png" });
  problems = problems.concat(problemsOf(FILE));
} finally {
  await browser.close();
  server.close();
}
if (problems.length) { console.error("Problems:\n- " + problems.join("\n- ")); process.exit(1); }
console.log(`wrote ${path.relative(process.cwd(), FILE)} (${W} x ${H}, no alpha). Check it by eye before uploading.`);
