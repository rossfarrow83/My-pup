#!/usr/bin/env node
/* Every app icon and splash screen from one master picture (docs/store-polish.md, "Icons and splash screens").
   By default the master is the brand's own mark, from www/brand.json: the icons are the paw L-plate's paw
   (mark.paths.icon, in the learner red) full bleed on the plate's white (mark.plate), so the icon itself is the plate
   and the store or launcher rounds its corners; the splash screens show the whole plate on the app's paper colour
   (colours.light.paper). A different logo can still be passed (--master logo.svg or a square PNG of at least 1024 px,
   drawn on --background, else colours.light.paper, splash screens included); run this once and commit what it writes.

     node scripts/app-icons.mjs                         write every file below from brand.json's mark
     node scripts/app-icons.mjs --master logo.svg       the same from another logo (SVG, or a square PNG)
     node scripts/app-icons.mjs --background "#FFFFFF"  a different background behind the icon
     node scripts/app-icons.mjs --only ios|android|web  just one set
     node scripts/app-icons.mjs --out /tmp/icons        write under another folder (same layout), for a preview
     node scripts/app-icons.mjs --check                 exit 1 if a file is missing, the wrong size, or has an alpha
                                                        channel where the store refuses one (changes nothing)
     node scripts/app-icons.mjs --list                  print the table of files and sizes

   Drawing uses Playwright's Chromium (already used by the browser tests; run with NODE_PATH=$(npm root -g)): no new
   dependency. Neither @capacitor/assets nor sharp is a dependency of this repo; if you prefer, the Capacitor tool does
   much the same from assets/icon.png and assets/splash.png: npx @capacitor/assets generate (docs/store-polish.md).
   --check and --list only read PNG headers and need nothing.

   Not covered: the Android notification icon (res/drawable/ic_stat_pawprentice.xml, a one-colour vector: it is the paw,
   mark.paths.icon, drawn by hand there; on a new logo redraw it; npm run rebrand renames the file, not the drawing), and iOS dark and tinted icon variants (optional; add them in Xcode if wanted). */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const has = (a) => args.includes(a);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const OUT = path.resolve(opt("--out", ROOT));
const ONLY = opt("--only", "");
const B = JSON.parse(fs.readFileSync(path.join(ROOT, "www/brand.json"), "utf8"));
const OWN = !opt("--master", "") && !!(B.mark.paths && B.mark.paths.icon);
const BG = opt("--background", OWN ? B.mark.plate : B.colours.light.paper);
/* The splash screens: the brand's own plate on the paper colour, or the given master on the icons' background. */
const SPLASH_BG = OWN && !opt("--background", "") ? B.colours.light.paper : BG;
if (!/^#[0-9a-fA-F]{6}$/.test(BG)) { console.error("app-icons: --background must be a colour like #E9EEE8"); process.exit(2); }

/* The files. kind: square (logo on the background, full bleed: the store or the system rounds the corners),
   rounded (a rounded square, for Android before adaptive icons), round (a circle, Android launcher_round),
   foreground (the logo alone on transparency, Android adaptive icon layer, 108 dp with a 66 dp safe circle),
   maskable (web: the logo inside the 80% safe zone), splash (the logo small in the middle of the background).
   scale: the logo's width as a share of the picture's (splash: of its shorter side). alpha: may the file be
   transparent? App Store icons must not have an alpha channel; launch pictures are kept opaque too.
   The brand's own paw is drawn in a box as wide as the circle round it, so scale is twice how far it reaches from the
   middle: 0.74 on the full-bleed icons (the paw spans about 62% of the icon), 0.6 on the maskable web icon (inside the
   80% safe circle) and 0.58 on the Android foreground (a 31 dp reach: inside the 66 dp safe circle of the 108 dp layer).
   Sizes: Apple's single 1024 x 1024 App Store icon (Xcode 14 and later builds the rest); Android launcher icons at
   48 dp per density (mdpi 1x, hdpi 1.5x, xhdpi 2x, xxhdpi 3x, xxxhdpi 4x) and adaptive layers at 108 dp; the
   splash pictures and the web icons keep the sizes already in this repo (Capacitor's templates, manifest.webmanifest). */
const DENS = [["mdpi", 1], ["hdpi", 1.5], ["xhdpi", 2], ["xxhdpi", 3], ["xxxhdpi", 4]];
const SPLASH_PORT = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };
const RES = "android/app/src/main/res";
const IOS = "ios/App/App/Assets.xcassets";
export const FILES = [
  { set: "ios", file: IOS + "/AppIcon.appiconset/AppIcon-512@2x.png", w: 1024, h: 1024, kind: "square", scale: 0.74, alpha: false },
  ...["splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"].map((f) => ({ set: "ios", file: IOS + "/Splash.imageset/" + f, w: 2732, h: 2732, kind: "splash", scale: 0.2, alpha: false })),
  ...DENS.flatMap(([d, x]) => [
    { set: "android", file: `${RES}/mipmap-${d}/ic_launcher.png`, w: 48 * x, h: 48 * x, kind: "rounded", scale: 0.72, alpha: true },
    { set: "android", file: `${RES}/mipmap-${d}/ic_launcher_round.png`, w: 48 * x, h: 48 * x, kind: "round", scale: 0.62, alpha: true },
    { set: "android", file: `${RES}/mipmap-${d}/ic_launcher_foreground.png`, w: 108 * x, h: 108 * x, kind: "foreground", scale: 0.58, alpha: true }
  ]),
  { set: "android", file: `${RES}/drawable/splash.png`, w: 480, h: 320, kind: "splash", scale: 0.3, alpha: false },
  ...DENS.flatMap(([d]) => [
    { set: "android", file: `${RES}/drawable-port-${d}/splash.png`, w: SPLASH_PORT[d][0], h: SPLASH_PORT[d][1], kind: "splash", scale: 0.3, alpha: false },
    { set: "android", file: `${RES}/drawable-land-${d}/splash.png`, w: SPLASH_PORT[d][1], h: SPLASH_PORT[d][0], kind: "splash", scale: 0.3, alpha: false }
  ]),
  { set: "web", file: "www/icons/favicon-32.png", w: 32, h: 32, kind: "square", scale: 0.9, alpha: false },
  { set: "web", file: "www/icons/apple-touch-icon.png", w: 180, h: 180, kind: "square", scale: 0.74, alpha: false },
  { set: "web", file: "www/icons/icon-192.png", w: 192, h: 192, kind: "square", scale: 0.74, alpha: false },
  { set: "web", file: "www/icons/icon-512.png", w: 512, h: 512, kind: "square", scale: 0.74, alpha: false },
  { set: "web", file: "www/icons/icon-1024.png", w: 1024, h: 1024, kind: "square", scale: 0.74, alpha: false },
  { set: "web", file: "www/icons/icon-maskable-512.png", w: 512, h: 512, kind: "maskable", scale: 0.6, alpha: false }
].filter((f) => !ONLY || f.set === ONLY);
/* Android's adaptive icon background colour (res/values/ic_launcher_background.xml). */
const ANDROID_BG = RES + "/values/ic_launcher_background.xml";

/* PNG header: width, height and whether it has an alpha channel (colour types 4 and 6, or a tRNS chunk). */
export function pngInfo(file) {
  const b = fs.readFileSync(file);
  if (b.length < 33 || b.toString("latin1", 1, 4) !== "PNG") return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), alpha: b[25] === 4 || b[25] === 6 || b.includes(Buffer.from("tRNS")) };
}

if (has("--list")) {
  for (const f of FILES) console.log(`${f.set.padEnd(8)} ${String(f.w + "x" + f.h).padEnd(10)} ${f.kind.padEnd(10)} ${f.file}`);
  process.exit(0);
}

if (has("--check")) {
  const probs = [];
  for (const f of FILES) {
    const p = path.join(OUT, f.file);
    if (!fs.existsSync(p)) { probs.push(f.file + " is missing"); continue; }
    const i = pngInfo(p);
    if (!i) probs.push(f.file + " is not a PNG");
    else {
      if (i.w !== f.w || i.h !== f.h) probs.push(`${f.file} is ${i.w}x${i.h}, should be ${f.w}x${f.h}`);
      if (i.alpha && !f.alpha) probs.push(f.file + " has an alpha channel (the store refuses it)");
    }
  }
  if (!ONLY || ONLY === "ios") {
    const cf = [OUT, ROOT].map((d) => path.join(d, IOS, "AppIcon.appiconset/Contents.json")).find((x) => fs.existsSync(x));
    const c = JSON.parse(fs.readFileSync(cf, "utf8"));
    if (!c.images.some((x) => x.filename === "AppIcon-512@2x.png" && x.size === "1024x1024")) probs.push("AppIcon.appiconset/Contents.json does not name the 1024 x 1024 icon");
  }
  if (probs.length) { console.error("App icons and splash screens:\n- " + probs.join("\n- ") + "\nRun: NODE_PATH=$(npm root -g) node scripts/app-icons.mjs"); process.exit(1); }
  console.log(`App icons and splash screens: ${FILES.length} files, each the right size.`);
  process.exit(0);
}

/* The master picture as a data address: the given file, or the L-plate from brand.json. */
function master() {
  const file = opt("--master", "");
  if (file) {
    const ext = path.extname(file).toLowerCase();
    if (ext === ".png") {
      const i = pngInfo(file);
      if (!i || i.w !== i.h || i.w < 1024) { console.error("app-icons: a PNG master must be square and at least 1024 px"); process.exit(2); }
      return "data:image/png;base64," + fs.readFileSync(file).toString("base64");
    }
    if (ext === ".svg") return "data:image/svg+xml;base64," + fs.readFileSync(file).toString("base64");
    console.error("app-icons: the master must be .svg or .png"); process.exit(2);
  }
  const m = B.mark;
  const svg = OWN ? iconSvg(m) : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="3 5 60 60" width="1024" height="1024">` +
    `<path d="${m.paths.box}" fill="${m.plate}" stroke="${m.outline}" stroke-width="4"/>` +
    `<path d="${m.paths.learner}" fill="${m.learner}"/></svg>`;
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}
/* The paw alone (mark.paths.icon, centred at 50,50 in a 100 box), in a box just as wide as the circle round it
   (mark.iconReach: the farthest the paw reaches from the middle, measured when it was drawn). */
function iconSvg(m) {
  const R = Math.min(50, Number(m.iconReach) || 50);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${50 - R} ${50 - R} ${2 * R} ${2 * R}" width="1024" height="1024">` +
    `<path d="${m.paths.icon}" fill="${m.learner}"/></svg>`;
}
/* The whole plate, for the splash screens. */
function plateSvg(m) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="3 5 60 60" width="1024" height="1024">` +
    `<path d="${m.paths.box}" fill="${m.plate}" stroke="${m.outline}" stroke-width="3"/><path d="${m.paths.learner}" fill="${m.learner}"/></svg>`;
}

function pageFor(f, src, splashSrc) {
  if (f.kind === "splash" && splashSrc) src = splashSrc;
  const short = Math.min(f.w, f.h), logo = Math.round((f.kind === "splash" ? short : f.w) * f.scale);
  const shape = f.kind === "rounded" ? `border-radius:${Math.round(f.w * 0.18)}px;width:${Math.round(f.w * 0.92)}px;height:${Math.round(f.h * 0.92)}px;`
    : f.kind === "round" ? `border-radius:50%;width:${Math.round(f.w * 0.92)}px;height:${Math.round(f.h * 0.92)}px;`
    : `width:${f.w}px;height:${f.h}px;`;
  const fill = f.kind === "foreground" ? "transparent" : f.kind === "splash" ? SPLASH_BG : BG;
  return `<!doctype html><html><head><style>html,body{margin:0;background:transparent}
    .c{position:absolute;inset:0;display:grid;place-items:center}.b{${shape}background:${fill};display:grid;place-items:center}
    img{width:${logo}px;height:${logo}px;display:block}</style></head>
    <body><div class="c"><div class="b"><img src="${src}" alt=""></div></div></body></html>`;
}

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch (e) {
  console.error("app-icons: Playwright is needed to draw the files. Run with NODE_PATH=$(npm root -g), as the browser tests do,\n" +
    "or use the Capacitor tool instead: npx @capacitor/assets generate (docs/store-polish.md).");
  process.exit(2);
}
const src = master();
const splashSrc = OWN ? "data:image/svg+xml;base64," + Buffer.from(plateSvg(B.mark)).toString("base64") : "";
const browser = await chromium.launch();
try {
  for (const f of FILES) {
    const page = await browser.newPage({ viewport: { width: f.w, height: f.h }, deviceScaleFactor: 1 });
    await page.setContent(pageFor(f, src, splashSrc));
    await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
    const out = path.join(OUT, f.file);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await page.screenshot({ path: out, omitBackground: f.alpha, type: "png" });
    await page.close();
    console.log("wrote " + path.relative(OUT, out) + ` (${f.w}x${f.h})`);
  }
} finally { await browser.close(); }
if (!ONLY || ONLY === "android") {
  const p = path.join(OUT, ANDROID_BG);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BG.toUpperCase()}</color>\n</resources>\n`);
  console.log("wrote " + ANDROID_BG);
}
