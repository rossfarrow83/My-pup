/* The draft lesson clips' posters (lessonClips flag; docs/lesson-clips.md): www/video/lessons/<course>/<lesson>/poster.jpg,
   one per English clip in www/video/lessons/manifest.json, made from the clip itself so each is different at a glance.
     NODE_PATH=$(npm root -g) node scripts/lesson-posters.mjs            all of them
     NODE_PATH=$(npm root -g) node scripts/lesson-posters.mjs --dry-run  pick the frames and draw, write to a temp folder
   Needs ffmpeg and Playwright's Chromium (as the browser tests do).

   For each clip:
     the frame   a frame of the clip itself: sampled twice a second, after the clip's own title card (its first seconds:
                 they all look the same) and before the last second, leaving out frames in the middle of a cross-fade
                 (still frames only), the one least like the frames already chosen for the other clips, so no two
                 posters share a scene
     burnt in    the lesson's number, large, and its title (www/content/en/lessons.json or cat-lessons.json) on a light
                 card at the top left (over the wall: the puppy or kitten stays in view, below it), with the clip's
                 "Draft – not yet reviewed by ..." marking under it, larger (the wording of the app's badge, strings-lessonclips.json, by the manifest's needs; the clip's own small
                 one stays at the top right), so the poster is legible at the size the app shows it (about 290 px wide
                 on a phone)
     the file    1280 x 720 JPEG, at the highest quality that keeps it under 60 KB
   The manifest holds no poster size or hash, so it is not changed. Then run npm run sw (nothing under www/video/ is in
   the offline list, so it should report no change). */
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www"), LESSONS = path.join(WWW, "video", "lessons");
const DRY = process.argv.includes("--dry-run");
const OUT = DRY ? fs.mkdtempSync(path.join(os.tmpdir(), "posters-")) : LESSONS;
const W = 1280, H = 720, MAX_BYTES = 60000, TW = 64, TH = 36, FPS = 2, SKIP = 3;
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const read = (f) => JSON.parse(fs.readFileSync(path.join(WWW, "content", "en", f), "utf8"));
const listOf = (j) => (Array.isArray(j) ? j : j.lessons || j.items || Object.values(j).find(Array.isArray));
const TITLES = { puppy: listOf(read("lessons.json")), kitten: listOf(read("cat-lessons.json")) };
const STR = read("strings-lessonclips.json");
const COURSE = { puppy: "Puppy course", kitten: "Kitten course" };
const manifest = JSON.parse(fs.readFileSync(path.join(LESSONS, "manifest.json"), "utf8"));
const clips = manifest.clips.filter((c) => (c.lang || "en") === "en" && c.status === "draft");

const ff = (args, opts = {}) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { maxBuffer: 1 << 28, ...opts });

/* Small thumbnails of the clip, twice a second: TW x TH RGB each. */
function thumbs(file) {
  const buf = ff(["-i", file, "-vf", `fps=${FPS},scale=${TW}:${TH}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  const n = TW * TH * 3, out = [];
  for (let i = 0; i + n <= buf.length; i += n) out.push(buf.subarray(i, i + n));
  return out;
}
const dist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return Math.sqrt(s / a.length); };
/* The clip's title card (its first seconds, also caught here if it comes later): a plain white card across the middle,
   whose lower margin (below the text) is white right across. */
function titleCard(t) {
  let white = 0, all = 0;
  for (let y = Math.round(TH * 0.62); y < Math.round(TH * 0.7); y++) for (let x = Math.round(TW * 0.4); x < Math.round(TW * 0.6); x++) {
    const i = (y * TW + x) * 3; all++; if (t[i] > 238 && t[i + 1] > 238 && t[i + 2] > 238) white++;
  }
  return white / all > 0.3;
}

const chosen = [];
const picks = [];
for (const c of clips) {
  const dir = path.join(LESSONS, c.course, c.lesson), T = thumbs(path.join(dir, "clip.mp4"));
  const cands = [];
  for (let i = SKIP * FPS; i < T.length - FPS; i++) {
    const still = dist(T[i - 1], T[i]) < 2.5 && dist(T[i], T[i + 1]) < 2.5;
    if (still && !titleCard(T[i])) cands.push(i);
  }
  if (!cands.length) for (let i = FPS; i < T.length - FPS; i++) cands.push(i);
  let best = cands[0], bestD = -1;
  for (const i of cands) { const d = chosen.length ? Math.min(...chosen.map((x) => dist(x, T[i]))) : dist(T[i], T[0]); if (d > bestD) { bestD = d; best = i; } }
  chosen.push(T[best]);
  picks.push({ c, dir, t: best / FPS, d: Math.round(bestD * 10) / 10 });
}

/* The app's own fonts (www/fonts), inline: the page is drawn from a string, which cannot load files. */
const font = (f) => "data:font/woff2;base64," + fs.readFileSync(path.join(WWW, "fonts", f)).toString("base64");
const esc = (s) => String(s).replace(/[&<>"]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[x]));
const page = (img, n, course, title, draft) => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:B;font-weight:400 800;src:url(${font("bricolage-grotesque-400-800-latin.woff2")}) format('woff2')}
@font-face{font-family:A;font-weight:700;src:url(${font("atkinson-hyperlegible-700-latin.woff2")}) format('woff2')}
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden}
.f{position:absolute;inset:0;width:${W}px;height:${H}px}
.draft{display:inline-flex;align-items:center;gap:12px;margin-top:12px;background:#17201B;color:#FFF;font:700 24px/1 A,sans-serif;padding:11px 20px 11px 16px;border-radius:999px;white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,.25)}
.draft i{width:18px;height:18px;border-radius:50%;background:#F2C230;flex:none}
.wrap{position:absolute;left:16px;top:16px;width:680px}
.card{display:inline-flex;max-width:680px;box-sizing:border-box;align-items:center;gap:26px;background:#FBFCFA;border-radius:26px;padding:18px 34px 18px 18px;box-shadow:0 6px 24px rgba(0,0,0,.28)}
.n{width:150px;height:150px;border-radius:22px;background:#1B7A4B;color:#FFF;display:flex;align-items:center;justify-content:center;font:800 112px/1 B,sans-serif;letter-spacing:-4px;flex:none}
.k{white-space:nowrap;font:700 22px/1.1 A,sans-serif;color:#C8202F;text-transform:uppercase;letter-spacing:1px;margin-bottom:10px}
.t{font:800 50px/1.04 B,sans-serif;color:#17201B;letter-spacing:-.5px}
</style></head><body><img class="f" src="${img}">
<div class="wrap"><div class="card"><div class="n">${n}</div><div><div class="k">${esc(course)} · Lesson ${n}</div><div class="t">${esc(title)}</div></div></div><br><div class="draft"><i></i>${esc(draft)}</div></div></body></html>`;

const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: W, height: H } });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "poster-"));
for (const { c, dir, t, d } of picks) {
  const n = +c.lesson.split("-")[1], L = TITLES[c.course].find((x) => x.id === c.lesson) || {};
  const frame = path.join(tmp, "frame.png");
  ff(["-ss", t.toFixed(2), "-i", path.join(dir, "clip.mp4"), "-frames:v", "1", "-vf", `scale=${W}:${H}`, frame]);
  await pg.setContent(page("data:image/png;base64," + fs.readFileSync(frame).toString("base64"), n, COURSE[c.course], L.title || c.lesson, STR["lessonclips.badge_" + c.needs] || STR["lessonclips.badge_both"]));
  await pg.evaluate(() => document.fonts.ready);
  const png = path.join(tmp, "poster.png");
  await pg.screenshot({ path: png });
  const dest = path.join(OUT, c.course, c.lesson); fs.mkdirSync(dest, { recursive: true });
  const jpg = path.join(dest, "poster.jpg");
  let q = 2;
  for (; q <= 31; q++) { ff(["-i", png, "-q:v", String(q), "-pix_fmt", "yuvj420p", jpg]); if (fs.statSync(jpg).size <= MAX_BYTES) break; }
  console.log(`${c.course}/${c.lesson}: frame at ${t.toFixed(1)} s (difference ${d}), ${fs.statSync(jpg).size} bytes (q ${q})`);
}
await b.close();
fs.rmSync(tmp, { recursive: true, force: true });
if (DRY) console.log("written to " + OUT);
