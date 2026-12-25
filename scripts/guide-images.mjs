#!/usr/bin/env node
/* The topic guides' share pictures (Open Graph and Twitter): www/guides/og/<slug>.png, and <loc>-<slug>.png for German
   and Welsh, 1200 x 630, one per guide page that scripts/seo-pages.mjs makes (docs/seo.md, "Topic guides").

     NODE_PATH=$(npm root -g) node scripts/guide-images.mjs           draw the missing and out-of-date ones (npm run seo:images)
     NODE_PATH=$(npm root -g) node scripts/guide-images.mjs --all     draw every one again
     NODE_PATH=$(npm root -g) node scripts/guide-images.mjs --out DIR the same under DIR instead of www/ (previews)
     NODE_PATH=$(npm root -g) node scripts/guide-images.mjs --config FILE   with another config.js's flags (tests and
                                                                  previews of a course that is off, with --out)

   Drawn with Playwright's Chromium (as scripts/app-icons.mjs and the browser tests do; no new dependency) from the app's
   own art: the course's front-on face (seo-pages.mjs COURSES face): the puppy's (features/art2/face.js face), the adult
   dog's for the rescue course (face.js adultFace, docs/adult-dog-art.md) or the kitten's (features/art2/kitten-art.js),
   in the mood of the lesson's "Through your puppy's eyes" card, the L-plate mark and colours from brand.json, the display font
   from www/fonts/, the guide's title and the word "Guides" in the page's language (seo.json). Nothing else: no claim,
   no figure, no draft marking (a picture is only seen once a page is shared, and pages are only published once
   approved), and not the product's name (it is in og:site_name beside the picture), so a rebrand needs no redraw.

   Which pictures, and what each shows, come from the build itself (seo-pages.mjs build().images): each carries a hash
   of everything drawn on it. guides/og/manifest.json records the hash each file was drawn from, and
   node scripts/seo-pages.mjs --check fails while a picture is missing or its hash differs (a new title, new colours or new
   art), so CI says when to run this. Pictures no page uses any more are removed. */
import fs from "fs";
import http from "http";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { build, OG_DIR, OG_H, OG_W, staleImages } from "./seo-pages.mjs";
import { readConfig } from "./review/lib.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const args = process.argv.slice(2);
const outAt = args.indexOf("--out");
const OUT = outAt >= 0 ? path.resolve(args[outAt + 1]) : WWW;
const ALL = args.includes("--all");
const cfgAt = args.indexOf("--config");
const CONFIG = cfgAt >= 0 ? readConfig(path.resolve(args[cfgAt + 1])) : null;
const require = createRequire(import.meta.url);

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".woff2": "font/woff2", ".css": "text/css" };
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* The picture: a page the size of the picture, drawn in the browser from the app's modules. */
function card(brand) {
  const c = brand.colours.light, m = brand.mark;
  const plate = `<svg viewBox="3 5 60 60" width="92" height="92" aria-hidden="true"><path d="${m.paths.box}" fill="${m.plate}" stroke="${m.outline}" stroke-width="3"/><path d="${m.paths.learner}" fill="${m.learner}"/></svg>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@font-face { font-family: "Bricolage Grotesque"; font-weight: 400 800; src: url(/fonts/bricolage-grotesque-400-800-latin.woff2) format("woff2"); unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }
@font-face { font-family: "Bricolage Grotesque"; font-weight: 400 800; src: url(/fonts/bricolage-grotesque-400-800-latin-ext.woff2) format("woff2"); unicode-range: U+0100-02AF, U+0304, U+0308, U+0329, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF; }
html, body { margin: 0; }
body { width: ${OG_W}px; height: ${OG_H}px; background: ${c.paper}; font-family: ${brand.fonts.display}; color: ${c.ink}; overflow: hidden; }
.card { position: absolute; inset: 40px; background: ${c.surface}; border: 3px solid ${c.line}; border-bottom: 18px solid ${c.green}; border-radius: 36px; display: flex; align-items: center; gap: 24px; padding: 48px 40px 48px 56px; box-sizing: border-box; }
.text { flex: 1; display: flex; flex-direction: column; gap: 26px; min-width: 0; }
.brand { display: flex; align-items: center; gap: 18px; font-size: 40px; font-weight: 700; }
.label { font-size: 30px; font-weight: 700; color: ${c.green}; text-transform: uppercase; letter-spacing: 0.06em; }
h1 { margin: 0; font-size: 66px; line-height: 1.06; font-weight: 800; overflow-wrap: break-word; hyphens: auto; }
h1.long { font-size: 54px; }
.art { width: 380px; height: 380px; border-radius: 50%; background: ${c["green-soft"]}; display: grid; place-items: center; flex: none; }
.art svg { width: 300px; height: auto; }
</style></head><body><div class="card"><div class="text"><div class="brand">${plate}</div><div class="label" id="label"></div><h1 id="title"></h1></div><div class="art" id="art"></div></div></body></html>`;
}

(async () => {
  const brand = JSON.parse(fs.readFileSync(path.join(WWW, "brand.json"), "utf8"));
  const { images } = await build(CONFIG ? { config: CONFIG } : {});
  const want = ALL ? images : images.filter((i) => staleImages([i], OUT).stale.length);
  const dir = path.join(OUT, OG_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const page0 = card(brand);
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split("?")[0]);
    if (u === "/__og.html") { res.writeHead(200, { "Content-Type": TYPES[".html"] }); return res.end(page0); }
    const f = path.join(WWW, u);
    if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const { chromium } = require("playwright");
  const b = await chromium.launch();
  try {
    const p = await b.newPage({ viewport: { width: OG_W, height: OG_H }, deviceScaleFactor: 1 });
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    await p.goto(base + "__og.html");
    await p.evaluate(async () => {
      const F = await import("/js/app/features/art2/face.js"), K = await import("/js/app/features/art2/kitten-art.js");
      /* each course's face (seo-pages.mjs COURSES face), in the lesson's mood */
      window.__art = { puppy: (m) => F.face({}, m), adult: (m) => F.adultFace({}, m, ""), kitten: (m) => K.kittenFaceSvg({}, m, "") };
      await document.fonts.load('800 66px "Bricolage Grotesque"', "ŵŷâ"); await document.fonts.load('700 40px "Bricolage Grotesque"');
    });
    for (const img of want) {
      const d = img.draw;
      const adult = await p.evaluate((d) => {
        document.getElementById("label").textContent = d.label;
        const h = document.getElementById("title"); h.textContent = d.title; h.className = d.title.length > 42 ? "long" : "";
        const art = document.getElementById("art");
        art.innerHTML = window.__art[d.face](d.mood);
        return !!art.querySelector("svg.a2-adult-face");
      }, d);
      await p.evaluate(() => document.fonts.ready);
      fs.writeFileSync(path.join(OUT, img.file), await p.screenshot({ type: "png", clip: { x: 0, y: 0, width: OG_W, height: OG_H } }));
      /* which face is on it, read from the page (tests/seo.js checks the rescue guides' is the adult dog's) */
      console.log("drew " + img.file + (adult ? " (adult dog)" : ""));
    }
  } finally { await b.close(); server.close(); }
  /* The record of what each picture was drawn from, and pictures no page names any more. */
  const mf = path.join(dir, "manifest.json");
  const old = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf, "utf8")).images || {} : {};
  const rec = {};
  for (const i of images) rec[i.file] = want.includes(i) ? i.hash : old[i.file] || "";
  for (const f of staleImages(images, OUT).extra) { fs.rmSync(path.join(OUT, f)); console.log("removed " + f); }
  fs.writeFileSync(mf, JSON.stringify({ about: "Written by scripts/guide-images.mjs: the hash of what each share picture was drawn from (scripts/seo-pages.mjs ogOf). seo-pages.mjs --check fails when one differs. Do not edit.", width: OG_W, height: OG_H, images: Object.fromEntries(Object.keys(rec).sort().map((k) => [k, rec[k]])) }, null, 2) + "\n");
  console.log(`Share pictures: ${want.length} drawn, ${images.length} in all.`);
})().catch((e) => { console.error(e); process.exit(1); });
