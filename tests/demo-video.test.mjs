/* The demo walkthrough video (scripts/demo-video.mjs, docs/demo.md), without recording anything:
   1. The captions (scripts/demo/video-captions.json): the same keys in en, de and cy, one for every segment and the
      two cards; one line each, short; English title, draft notice and end line exactly as agreed; German and Welsh
      translated; no figure that is not on screen (only 20 questions, 16 weeks and 2026).
   2. The plan: the 13 tour stops of scripts/demo/demo.js it shows (all but the newer ones in NOT_IN_VIDEO), in
      the tour's order, between the title card and the end card; 4 to 7 seconds a stop (the puppy game longer, for its
      taps); 60 to 100 seconds in all.
   3. The arguments: defaults, --lang (en, de, cy, both "--lang de" and "--lang=de"), --out, --no-build, --keep-raw,
      --help; anything else is refused with exit code 2 before anything is built or recorded.
   The recording itself is slow and needs Chromium and ffmpeg, so it is not in CI: run npm run demo:video by hand.
   Run with: node --test tests/demo-video.test.mjs */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs, ArgError, SEGMENTS, plannedSeconds, outputNames, readCaptions, LANGS, CAPTIONS_FILE, DEMO } from "../scripts/demo-video.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts", "demo-video.mjs");
const ALL = JSON.parse(fs.readFileSync(CAPTIONS_FILE, "utf8"));
/* The tour's stops, in order, from the presenter panel's own list. */
const ALL_STOPS = [...fs.readFileSync(path.join(ROOT, "scripts", "demo", "demo.js"), "utf8").matchAll(/\{ id: "([a-z]+)", page: "(app|partners|admin|guides?)"/g)].map((m) => m[1]);
/* Stops added to the tour after the walkthrough was cut, and left out of it on purpose (the video stays within 60 to
   100 seconds): Me in sections, the pilot's entry survey, the Pilot tab's Trends and the Retention tab (22 December);
   the adult rescue dog, the older dog, the game open in another tab, large text, the busy AI helper, a topic guide
   page and the guides index (25 December; they are in the business pack's "what's new" clip instead). A stop added
   later must be put in the video or named here. */
const NOT_IN_VIDEO = ["me", "psurvey", "pilottrends", "retention", "rescue", "older", "tabs", "bigtext", "askerror", "guide", "guides"];
const TOUR = ALL_STOPS.filter((id) => !NOT_IN_VIDEO.includes(id));
const KEYS = ["title", "draft", "end", ...SEGMENTS.filter((s) => !s.card).map((s) => s.id)];

test("captions: en, de and cy have exactly the same keys, one for every segment and both cards", () => {
  assert.deepEqual(Object.keys(ALL).filter((k) => !k.startsWith("_")).sort(), [...LANGS].sort());
  for (const l of LANGS) {
    assert.deepEqual(Object.keys(ALL[l]).sort(), [...KEYS].sort(), l);
    assert.doesNotThrow(() => readCaptions(l), l);
  }
});

test("captions: one line each, short, plain text; the agreed English cards", () => {
  for (const l of LANGS) for (const [k, v] of Object.entries(ALL[l])) {
    assert.equal(typeof v, "string", `${l} ${k}`);
    assert.equal(v, v.trim(), `${l} ${k}: no leading or trailing space`);
    assert.doesNotMatch(v, /[\n\r\t<>]/, `${l} ${k}: one line of plain text`);
    assert.ok(v.length >= 8 && v.length <= (k === "title" || k === "draft" ? 110 : l === "en" ? 60 : 80), `${l} ${k}: ${v.length} characters`);
  }
  assert.equal(ALL.en.title, "Pawprentice: a learner's course for future dog and cat owners");
  assert.equal(ALL.en.draft, "Demo with sample data. Draft content, not yet reviewed by a vet.");
  assert.equal(ALL.en.end, "Prototype, December 2026");
});

test("captions: German and Welsh are translated (drafts), not English copies", () => {
  for (const l of ["de", "cy"]) for (const k of KEYS) assert.notEqual(ALL[l][k], ALL.en[k], `${l} ${k}`);
  assert.match(ALL.de.draft, /Beispieldaten/); assert.match(ALL.cy.draft, /enghreifftiol/);
});

test("captions: no figure that is not on screen (20 theory questions, a plan to 16 weeks, the date)", () => {
  const allowed = { theory: ["20"], companion: ["16"], end: ["2026"] };
  for (const l of LANGS) for (const [k, v] of Object.entries(ALL[l])) {
    const nums = v.match(/\d+/g) || [];
    assert.deepEqual(nums, nums.length ? allowed[k] : [], `${l} ${k}: ${v}`);
    assert.doesNotMatch(v, /%|£|€|\$/, `${l} ${k}: no percentages or money`);
  }
});

test("plan: the title card, the 13 tour stops in the tour's order, the end card; 4 to 7 s a stop; 60 to 100 s", () => {
  assert.equal(TOUR.length, 13, TOUR.join());
  assert.ok(NOT_IN_VIDEO.every((id) => ALL_STOPS.includes(id)), "every stop left out of the video is a tour stop");
  assert.equal(SEGMENTS[0].card, "title");
  assert.equal(SEGMENTS.at(-1).card, "end");
  const stops = SEGMENTS.filter((s) => s.stop).map((s) => s.stop);
  assert.deepEqual([...new Set(stops)], TOUR);
  for (const id of TOUR) {
    const secs = SEGMENTS.filter((s) => s.stop === id).reduce((n, s) => n + s.seconds, 0);
    if (id === "sim") assert.ok(secs >= 4 && secs <= 15, `the puppy game: ${secs} s`);
    else assert.ok(secs >= 4 && secs <= 7, `${id}: ${secs} s`);
  }
  for (const s of SEGMENTS.filter((x) => x.card)) assert.ok(s.seconds >= 3 && s.seconds <= 6, s.id);
  const total = plannedSeconds();
  assert.ok(total >= 60 && total <= 100, `${total} s planned`);
  /* The game stop does something: taps, and a decision card. */
  const game = SEGMENTS.filter((s) => s.stop === "sim");
  assert.ok(game.some((s) => (s.during || []).some(([w]) => w === "tap")) && game.some((s) => (s.before || []).some(([w]) => w === "decision")));
  for (const s of SEGMENTS) for (const [what] of [...(s.before || []), ...(s.during || [])]) assert.ok(["wait", "tap", "maybe", "scroll", "into", "decision", "steady", "awake", "glide"].includes(what), `${s.id}: ${what}`);
});

test("arguments: defaults and every option", () => {
  const d = parseArgs([]);
  assert.deepEqual(d, { lang: "en", out: path.join(ROOT, "dist", "demo-video"), build: true, keepRaw: false, help: false });
  assert.equal(parseArgs(["--lang", "de"]).lang, "de");
  assert.equal(parseArgs(["--lang=cy"]).lang, "cy");
  const tmp = path.join(os.tmpdir(), "tr-video-out");
  assert.equal(parseArgs(["--out", tmp]).out, tmp);
  assert.equal(parseArgs([`--out=${tmp}`]).out, tmp);
  assert.equal(parseArgs(["--out", "rel/dir"]).out, path.resolve("rel/dir"));
  assert.equal(parseArgs(["--no-build"]).build, false);
  assert.equal(parseArgs(["--keep-raw"]).keepRaw, true);
  assert.equal(parseArgs(["--help"]).help, true);
  assert.equal(parseArgs(["-h"]).help, true);
  const all = parseArgs(["--keep-raw", "--lang", "cy", "--no-build", "--out", tmp]);
  assert.deepEqual(all, { lang: "cy", out: tmp, build: false, keepRaw: true, help: false });
});

test("arguments: anything else is refused", () => {
  for (const bad of [["--lang", "fr"], ["--lang"], ["--lang", "--no-build"], ["--lang="], ["--out"], ["--lang", "EN"], ["--fast"], ["video.mp4"], ["-x"],
    ["--out", path.join(ROOT, "www")], ["--out", path.join(ROOT, "www", "video")], ["--out", DEMO], ["--out", ROOT]]) {
    assert.throws(() => parseArgs(bad), ArgError, bad.join(" "));
  }
});

test("output names: in the chosen folder, by language", () => {
  const n = outputNames("de", "/tmp/x");
  assert.deepEqual(n, { mp4: "/tmp/x/pawprentice-demo-de.mp4", square: "/tmp/x/pawprentice-demo-de-square.mp4", poster: "/tmp/x/pawprentice-demo-de-poster.jpg", gif: "/tmp/x/pawprentice-demo-de-first-10s.gif", raw: "/tmp/x/pawprentice-demo-de-raw.webm" });
  const git = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8");
  assert.match(git, /^dist\/$/m, "dist/ (and so dist/demo-video/) is not committed");
});

test("readCaptions refuses a language with a caption missing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tr-video-cap-"));
  const f = path.join(dir, "c.json");
  const broken = JSON.parse(JSON.stringify(ALL)); delete broken.de.qa;
  fs.writeFileSync(f, JSON.stringify(broken));
  assert.throws(() => readCaptions("de", f), /lacks qa/);
  assert.throws(() => readCaptions("fr", f), /no fr/);
  assert.doesNotThrow(() => readCaptions("en", f));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the command line: --help prints the usage; a bad option exits 2 before building or recording", () => {
  const h = spawnSync(process.execPath, [SCRIPT, "--help"], { cwd: ROOT, encoding: "utf8", timeout: 20000 });
  assert.equal(h.status, 0, h.stderr);
  assert.match(h.stdout, /Usage: npm run demo:video/);
  assert.match(h.stdout, /--lang/);
  for (const bad of [["--lang", "xx"], ["--wat"]]) {
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [SCRIPT, ...bad], { cwd: ROOT, encoding: "utf8", timeout: 20000 });
    assert.equal(r.status, 2, bad.join(" ") + ": " + r.stderr);
    assert.match(r.stderr, /demo-video: .*\nUsage:/);
    assert.doesNotMatch(r.stdout, /demo: dist/, "nothing was built");
    assert.ok(Date.now() - t0 < 10000);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.scripts["demo:video"], "node scripts/demo-video.mjs");
});
