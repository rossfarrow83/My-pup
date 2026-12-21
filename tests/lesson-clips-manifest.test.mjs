/* Draft lesson clips (lessonClips flag; docs/lesson-clips.md), without a browser: www/video/lessons/manifest.json and
   every clip it lists, so the owner can check the files they copy in before switching the flag on.
     node --test tests/lesson-clips-manifest.test.mjs
   Checks: the manifest's shape and fields (course, lesson, lang, duration 20 to 40 s, needs, status), no clip listed
   twice, and for each listed clip its three files: clip.mp4 is an MP4 with H.264 video and AAC sound and fast start
   (moov before mdat), at most 25 MB; captions.vtt is WebVTT with at least one cue; poster.jpg is a JPEG. Nothing under
   www/video/ is in the service worker's offline list. The stand-in fixture (tests/fixtures/lesson-clips/) passes the
   same file checks (its clips are 4 s, so not the length). */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const LESSONS = path.join(ROOT, "www", "video", "lessons");
const FIX = path.join(ROOT, "tests", "fixtures", "lesson-clips");
const COURSES = ["puppy", "kitten"], NEEDS = ["vet", "behaviourist", "both"], LANGS = ["en", "de", "cy"], STATUSES = ["draft", "withdrawn"];

/* The top-level MP4 boxes in order, and the sample entry types anywhere in the first bytes. */
function mp4Info(buf) {
  const boxes = [];
  for (let at = 0; at + 8 <= buf.length && boxes.length < 50;) {
    let size = buf.readUInt32BE(at); const type = buf.toString("latin1", at + 4, at + 8);
    if (size === 1 && at + 16 <= buf.length) size = Number(buf.readBigUInt64BE(at + 8));
    boxes.push(type);
    if (size < 8) break;
    at += size;
  }
  const text = buf.toString("latin1");
  return { boxes, avc: /avc1|avc3/.test(text), aac: /mp4a/.test(text) };
}
const dirOf = (base, c) => path.join(base, c.course, c.lesson, (c.lang || "en") === "en" ? "" : c.lang);
function checkFiles(base, c, where) {
  const d = dirOf(base, c);
  for (const f of ["clip.mp4", "captions.vtt", "poster.jpg"]) assert.ok(fs.existsSync(path.join(d, f)), `${where}: ${path.relative(ROOT, path.join(d, f))} is missing`);
  const mp4 = fs.readFileSync(path.join(d, "clip.mp4")), info = mp4Info(mp4);
  assert.ok(mp4.length <= 26214400, `${where}: clip.mp4 is over 25 MB`);
  assert.equal(info.boxes[0], "ftyp", `${where}: clip.mp4 is not an MP4`);
  assert.ok(info.avc && info.aac, `${where}: clip.mp4 needs H.264 video and AAC sound`);
  assert.ok(info.boxes.indexOf("moov") > 0 && info.boxes.indexOf("moov") < info.boxes.indexOf("mdat"), `${where}: clip.mp4 is not fast start (encode with -movflags +faststart)`);
  const vtt = fs.readFileSync(path.join(d, "captions.vtt"), "utf8");
  assert.match(vtt, /^\uFEFF?WEBVTT/, `${where}: captions.vtt does not start with WEBVTT`);
  assert.match(vtt, /(?:\d\d:)?\d\d:\d\d\.\d\d\d --> (?:\d\d:)?\d\d:\d\d\.\d\d\d/, `${where}: captions.vtt has no cue`);
  const jpg = fs.readFileSync(path.join(d, "poster.jpg"));
  assert.ok(jpg[0] === 0xff && jpg[1] === 0xd8, `${where}: poster.jpg is not a JPEG`);
}
function checkManifest(m, where, { lengths = true } = {}) {
  assert.ok(m && typeof m === "object" && Array.isArray(m.clips), `${where}: needs a "clips" list`);
  const seen = new Set();
  for (const [i, c] of m.clips.entries()) {
    const at = `${where} clips[${i}]`;
    assert.ok(COURSES.includes(c.course), `${at}: course must be puppy or kitten`);
    assert.match(String(c.lesson), /^lesson-([1-9]|1[0-2])$/, `${at}: lesson must be lesson-1 to lesson-12`);
    assert.ok(LANGS.includes(c.lang || "en"), `${at}: lang must be en, de or cy`);
    assert.ok(NEEDS.includes(c.needs), `${at}: needs must be vet, behaviourist or both`);
    assert.ok(STATUSES.includes(c.status), `${at}: status must be draft (shown) or withdrawn (hidden)`);
    assert.ok(typeof c.duration === "number" && c.duration > 0, `${at}: duration in seconds`);
    if (lengths) assert.ok(c.duration >= 20 && c.duration <= 40, `${at}: a lesson clip is 20 to 40 seconds`);
    const key = `${c.course}/${c.lesson}/${c.lang || "en"}`;
    assert.ok(!seen.has(key), `${at}: ${key} is listed twice`); seen.add(key);
  }
}

test("the shipped manifest is well formed and every clip it lists is there", () => {
  const m = JSON.parse(fs.readFileSync(path.join(LESSONS, "manifest.json"), "utf8"));
  checkManifest(m, "www/video/lessons/manifest.json");
  for (const c of m.clips.filter((x) => x.status === "draft")) checkFiles(LESSONS, c, `${c.course}/${c.lesson}/${c.lang || "en"}`);
});

test("nothing in www/video/lessons/ is left unlisted (a clip copied in but not in the manifest is never shown)", () => {
  const m = JSON.parse(fs.readFileSync(path.join(LESSONS, "manifest.json"), "utf8"));
  const listed = new Set(m.clips.map((c) => path.relative(LESSONS, path.join(dirOf(LESSONS, c), "clip.mp4"))));
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const clips = walk(LESSONS).filter((f) => /clip\.mp4$/.test(f)).map((f) => path.relative(LESSONS, f));
  assert.deepEqual(clips.filter((f) => !listed.has(f)), []);
});

test("the stand-in fixture passes the same file checks", () => {
  const m = JSON.parse(fs.readFileSync(path.join(FIX, "manifest.json"), "utf8"));
  checkManifest(m, "tests/fixtures/lesson-clips/manifest.json", { lengths: false });
  for (const c of m.clips.filter((x) => x.status === "draft")) checkFiles(FIX, c, "fixture " + c.course);
});

test("the service worker never pre-caches www/video/", () => {
  const sw = fs.readFileSync(path.join(ROOT, "www", "sw.js"), "utf8");
  const shell = JSON.parse(/^const SHELL = (\[.*\]);$/m.exec(sw)[1]);
  assert.deepEqual(shell.filter((f) => /^video\//.test(f)), []);
  assert.match(sw, /\/\(media\|video\)\\\//, "sw.js treats /video/ as media");
});
