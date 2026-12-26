/* Podcasts and panels, rules and feed (docs/podcasts.md): features/podcasts/model.js and scripts/podcast-feed.mjs.
   - The shipped content has no episodes and no audio: nothing pretends to be a real recording.
   - The episode rules: an episode without a transcript (or audio, guests' declared interests, a valid chapter list)
     is never ready; only approved, ready episodes of the course are shown, newest first; review mode shows the rest.
   - Transcripts: WebVTT cues with voices and times; plain text by paragraph; search ignores case and accents.
   - The review plan: podcast episodes have their own area for a vet and a behaviourist, do not block launch while
     unpublished drafts, and one without a transcript cannot be approved (import and check).
   - The feed from the test fixture: valid RSS 2.0 with the iTunes and Podcasting 2.0 tags, approved and ready episodes
     only, deterministic; written only when published; --check fails when out of date or there while unpublished.
   - The remote switch can only turn the flag off.
   Run with: node --test tests/podcasts.test.mjs */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import * as F from "../scripts/podcast-feed.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www"), FX = path.join(ROOT, "tests/fixtures/podcasts");
const M = await F.loadModel(WWW);
const fixture = () => JSON.parse(fs.readFileSync(path.join(FX, "podcasts-example.json"), "utf8"));
const json = (f) => JSON.parse(fs.readFileSync(f, "utf8"));

/* A scratch copy of the files the feed reads, with the fixture's media in place (the audio is silence made here). */
function scratch({ publish = false } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "podcast-feed-"));
  for (const f of ["brand.json", "content/en/meta.json", "content/en/strings-podcasts.json"]) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.copyFileSync(path.join(WWW, f), path.join(d, f)); }
  fs.mkdirSync(path.join(d, "media/podcasts"), { recursive: true });
  fs.writeFileSync(path.join(d, "media/podcasts/example-test-only.wav"), Buffer.alloc(44 + 8000, 128));
  for (const f of ["example-test-only.vtt", "example-plain-test-only.txt"]) fs.copyFileSync(path.join(FX, f), path.join(d, "media/podcasts", f));
  fs.writeFileSync(path.join(d, "config.js"), fs.readFileSync(path.join(WWW, "config.js"), "utf8") + (publish ? "\nwindow.TR_CONFIG.flags.podcasts = true; window.TR_CONFIG.podcastFeed = true; window.TR_CONFIG.podcastOwnerEmail = \"owner@example.test\";\n" : ""));
  fs.copyFileSync(path.join(FX, "podcasts-example.json"), path.join(d, "podcasts.json"));
  return d;
}
const quiet = async (fn) => { const o = [console.log, console.warn, console.error], lines = []; console.log = console.warn = console.error = (...a) => lines.push(a.join(" ")); try { return { code: await fn(), lines }; } finally { [console.log, console.warn, console.error] = o; } };

test("shipped: no episodes, no audio files, flag and feed off, remote switch off-only", async () => {
  for (const loc of ["en", "de", "cy"]) {
    const c = json(path.join(WWW, "content", loc, "podcasts.json"));
    assert.equal(c.type, "podcasts"); assert.deepEqual(c.items, [], loc + ": podcasts.json ships empty");
    assert.ok(fs.existsSync(path.join(WWW, "content", loc, "strings-podcasts.json")), loc + ": wording");
  }
  assert.ok(!fs.existsSync(path.join(WWW, "media/podcasts")) || fs.readdirSync(path.join(WWW, "media/podcasts")).length === 0, "no audio in www/media/podcasts");
  assert.ok(!fs.existsSync(path.join(WWW, "podcast/feed.xml")), "no feed file while unpublished");
  const cfg = F.readConfig(path.join(WWW, "config.js"));
  assert.equal(cfg.flags.podcasts, false); assert.equal(cfg.podcastFeed, false); assert.equal(F.published(cfg), false);
  assert.match(fs.readFileSync(path.join(WWW, "js/app/core/flags.js"), "utf8"), /\n  podcasts: false,/);
  const R = await import(path.join(WWW, "js/app/core/remote-flags.js"));
  assert.deepEqual(R.REMOTE_POLICY.podcasts, { off: true, on: false });
  assert.equal(R.applyRemote({ podcasts: true }, { podcasts: false }, {}).flags.podcasts, false, "can be switched off");
  const on = R.applyRemote({ podcasts: false }, { podcasts: true }, {});
  assert.equal(on.flags.podcasts, false, "never switched on remotely"); assert.equal(on.refused[0].flag, "podcasts");
});

test("episode rules: ready only with audio, a transcript, guests' declared interests and valid chapters", () => {
  const [panel, plain, draft, none] = fixture().items;
  assert.deepEqual(M.problems(panel), []); assert.deepEqual(M.problems(plain), []); assert.deepEqual(M.problems(draft), []);
  assert.match(M.problems(none).join(), /no transcript/);
  const bad = (f) => { const x = structuredClone(panel); f(x); return M.problems(x).join("; "); };
  assert.match(bad((x) => { x.transcript = "media/podcasts/x.mp3"; }), /no transcript/);
  assert.match(bad((x) => { x.transcript = "javascript:alert(1).vtt"; }), /no transcript/);
  assert.match(bad((x) => { delete x.audio.src; }), /no audio/);
  assert.match(bad((x) => { x.audio.src = "http://example.test/a.mp3"; }), /no audio/);
  assert.match(bad((x) => { x.audio.src = "../secret.mp3"; }), /no audio/);
  assert.match(bad((x) => { x.guests[2].conflicts = ""; }), /declared conflicts/);
  assert.match(bad((x) => { x.guests = []; }), /no guests/);
  assert.match(bad((x) => { x.guests[0].kind = "celebrity"; }), /kind must be/);
  assert.match(bad((x) => { x.chapters[0].t = 5; }), /first chapter starts at 0/);
  assert.match(bad((x) => { x.chapters[2].t = 30; }), /starts before/);
  assert.match(bad((x) => { x.chapters[3].t = 400; }), /after the end/);
  assert.match(bad((x) => { x.topics = [{ lesson: 13 }]; }), /lesson \(1 to 12\)/);
  assert.match(bad((x) => { x.courses = ["parrot"]; }), /courses/);
  assert.match(bad((x) => { x.published = "1 Dec"; }), /published/);
  assert.match(bad((x) => { x.id = "Has Spaces"; }), /id must be/);
  const ids = (o) => M.shown(fixture().items, o).map((x) => x.id);
  assert.deepEqual(ids({}), ["example-panel", "example-plain"], "approved and ready, newest first");
  assert.deepEqual(ids({ preview: true }), ["example-draft", "example-panel", "example-plain"], "review mode adds the draft, never the one without a transcript");
  assert.deepEqual(ids({ course: "kitten" }), [], "puppy episodes are not shown in the kitten course");
  assert.deepEqual(M.shown([], {}), []);
});

test("transcripts: WebVTT cues, plain paragraphs, search, marks, times", () => {
  const cues = M.parseTranscript(fs.readFileSync(path.join(FX, "example-test-only.vtt"), "utf8"));
  assert.equal(cues.length, 8, "NOTE block skipped");
  assert.deepEqual([cues[0].start, cues[0].end, cues[0].who], [0, 20, "Example Host"]);
  assert.equal(cues[6].text, "A second line about the crate & settling in.", "entities decoded, voice tag removed");
  assert.equal(M.indexAt(cues, 155), 5); assert.equal(M.indexAt(cues, 0), 0); assert.equal(M.indexAt(cues, 999), 7);
  assert.deepEqual(M.search(cues, "CRATE"), [5, 6]);
  assert.deepEqual(M.search(cues, "cafe"), [4], "accents ignored");
  assert.deepEqual(M.search(cues, "example vet hello"), [1], "every word, the speaker included");
  assert.deepEqual(M.search(cues, "  "), []);
  assert.deepEqual(M.marks("The crate, the Crate.", "crate"), [[4, 9], [15, 20]]);
  const plain = M.parseTranscript(fs.readFileSync(path.join(FX, "example-plain-test-only.txt"), "utf8"));
  assert.equal(plain.length, 3); assert.equal(plain[0].start, null);
  assert.equal(M.parseTime("01:02:03.5"), 3723.5); assert.equal(M.parseTime("2:03"), 123); assert.ok(isNaN(M.parseTime("soon")));
  assert.equal(M.clock(75), "1:15"); assert.equal(M.clock(3725), "1:02:05");
  assert.deepEqual(M.cleanStore({ cur: "a", pos: { a: 12.7, b: -1, c: "x" }, done: { a: true, b: 1 }, rate: 3, follow: false }), { cur: "a", pos: { a: 12 }, done: { a: true }, rate: 1, follow: false });
  assert.deepEqual(M.SPEEDS, [0.75, 1, 1.25, 1.5, 1.75, 2]);
});

test("review plan: own area for a vet and a behaviourist; no transcript, no approval; drafts do not block launch", async () => {
  const P = await import("data:text/javascript;base64," + Buffer.from(fs.readFileSync(path.join(WWW, "js/app/features/review-plan.js"), "utf8")).toString("base64"));
  const us = P.plan({ podcasts: fixture() });
  assert.equal(us.length, 4, "one unit per episode (guests and chapters are part of it)");
  for (const u of us) { assert.equal(u.area, "podcasts"); assert.ok(u.roles.includes("vet") && u.roles.includes("behaviourist")); assert.equal(u.blocking, false); }
  assert.equal(P.notReady(us.find((u) => u.id === "example-panel")), "");
  assert.match(P.notReady(us.find((u) => u.id === "example-no-transcript")), /transcript/);
  const CR = await import("../scripts/content-review.mjs");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "podcast-review-"));
  fs.mkdirSync(path.join(d, "en"));
  const c = fixture(); c.items.forEach((x) => { x.status = "draft"; x.reviewer = ""; x.reviewedAt = ""; });
  fs.writeFileSync(path.join(d, "en/podcasts.json"), JSON.stringify(c, null, 2));
  fs.writeFileSync(path.join(d, "review-log.json"), JSON.stringify({ type: "review-log", version: 1, items: [] }));
  const { units } = await (await import("../scripts/review/lib.mjs")).collect(d, "en");
  const v = (id) => units.find((u) => u.id === id).version;
  const sheet = path.join(d, "sheet.csv");
  fs.writeFileSync(sheet, `id,decision,version,reviewer_name,reviewer_role,review_date\npodcasts/example-no-transcript,approve,${v("example-no-transcript")},Ann Example,vet,2026-12-01\n`);
  const bad = await CR.importSheet(sheet, { content: d });
  assert.match(bad.errors.join(), /cannot be approved: an episode needs a transcript/);
  fs.writeFileSync(sheet, `id,decision,version,reviewer_name,reviewer_role,review_date\npodcasts/example-panel,approve,${v("example-panel")},Ann Example,vet,2026-12-01\npodcasts/example-panel,approve,${v("example-panel")},Bea Example,behaviourist,2026-12-01\n`);
  const ok = await CR.importSheet(sheet, { content: d });
  assert.deepEqual(ok.errors, []);
  assert.equal(json(path.join(d, "en/podcasts.json")).items[0].status, "approved");
  /* approved, then the transcript taken away by hand: the check fails */
  const after = json(path.join(d, "en/podcasts.json")); after.items[0].transcript = "";
  fs.writeFileSync(path.join(d, "en/podcasts.json"), JSON.stringify(after, null, 2));
  const r = await CR.check({ content: d, config: path.join(WWW, "config.js") });
  assert.ok(r.errors.some((e) => /example-panel: approved, but an episode needs a transcript/.test(e)), r.errors.join("\n"));
  const launch = await CR.check({ content: d, config: path.join(WWW, "config.js"), launch: true });
  assert.ok(!launch.errors.some((e) => /launchMode is on/.test(e)), "unpublished drafts do not hold back launch");
  fs.rmSync(d, { recursive: true, force: true });
});

test("feed: valid podcast RSS 2.0, approved and ready episodes only, Podcasting 2.0 tags, deterministic", async () => {
  const d = scratch();
  const { episodes, errors } = F.feedEpisodes(M, fixture().items, d);
  assert.deepEqual(episodes.map((x) => x.id), ["example-panel", "example-plain"]);
  assert.equal(errors.length, 1); assert.match(errors[0], /example-no-transcript.*no transcript/);
  const args = { M, episodes, strings: json(path.join(d, "content/en/strings-podcasts.json")), brand: json(path.join(d, "brand.json")), meta: json(path.join(d, "content/en/meta.json")), www: d, ownerEmail: "owner@example.test" };
  const feed = F.buildFeed(args);
  assert.deepEqual(F.validateFeed(feed.xml), []);
  assert.equal(F.buildFeed(args).xml, feed.xml, "the same content gives the same feed");
  const x = feed.xml, SITE = args.brand.siteUrl.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");   /* brand.json's site address */
  assert.match(x, /<rss version="2.0" xmlns:itunes="http:\/\/www.itunes.com\/dtds\/podcast-1.0.dtd" xmlns:podcast="https:\/\/podcastindex.org\/namespace\/1.0"/);
  assert.match(x, /<title>Pawprentice: the podcast<\/title>/);
  assert.match(x, /<language>en-gb<\/language>/);
  assert.match(x, /<itunes:category text="Kids &amp; Family"><itunes:category text="Pets &amp; Animals"\/><\/itunes:category>/);
  assert.match(x, /<itunes:owner><itunes:name>Pawprentice<\/itunes:name><itunes:email>owner@example.test<\/itunes:email><\/itunes:owner>/);
  assert.equal((x.match(/<item>/g) || []).length, 2);
  assert.ok(!/example-draft|example-no-transcript/.test(x), "no draft or unready episode");
  assert.match(x, new RegExp(`<enclosure url="${SITE}media\\/podcasts\\/example-test-only.wav" length="8044" type="audio\\/wav"\\/>`));
  assert.match(x, /<podcast:transcript url="[^"]+example-test-only.vtt" type="text\/vtt" language="en" rel="captions"\/>/);
  assert.match(x, /<podcast:transcript url="[^"]+example-plain-test-only.txt" type="text\/plain" language="en"\/>/);
  assert.match(x, new RegExp(`<podcast:chapters url="${SITE}podcast\\/chapters\\/example-panel.json" type="application\\/json\\+chapters"\\/>`));
  assert.match(x, /<podcast:person role="host">Example Host<\/podcast:person>/);
  assert.match(x, /<podcast:person role="guest">Example Behaviourist<\/podcast:person>/);
  assert.match(x, /Declared interests: Example declared interest: paid talks/);
  assert.match(x, /<pubDate>Tue, 01 Dec 2026 00:00:00 GMT<\/pubDate>/);
  assert.match(x, /<itunes:duration>300<\/itunes:duration>/);
  assert.match(x, /<podcast:guid>[0-9a-f-]{36}<\/podcast:guid>/);
  assert.equal(F.podcastGuid("https://mp3s.nashownotes.com/pc20rss.xml"), "917393e3-1b1e-5cef-ace4-edaa54e1f810", "the Podcasting 2.0 spec's own example");
  assert.deepEqual(F.validateChapters(feed.chapters["example-panel"]), []);
  assert.deepEqual(JSON.parse(feed.chapters["example-panel"]).chapters[1], { startTime: 60, title: "The first night" });
  assert.ok(!feed.chapters["example-plain"], "no chapter file for an episode without chapters");
  const empty = F.buildFeed(Object.assign({}, args, { episodes: [] }));
  assert.deepEqual(F.validateFeed(empty.xml), [], "a feed with no episodes is still valid");
  /* the validator catches what it should */
  const broken = (from, to) => F.validateFeed(feed.xml.replace(from, to)).join("; ");
  assert.match(broken("<channel>", "<channel><x>"), /never closed|does not close/);
  assert.match(broken(/<podcast:transcript[^>]*\/>/g, ""), /podcast:transcript/);
  assert.match(broken(/length="8044"/, 'length="0"'), /length/);
  assert.match(broken("Kids &amp; Family", "Kids & Family"), /bare &/);
  assert.match(broken(' xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"', ""), /itunes: prefix/);
  assert.match(broken(/<pubDate>Tue, 01 Dec 2026 00:00:00 GMT<\/pubDate>/, "<pubDate>2026-12-01</pubDate>"), /RFC 822/);
  fs.rmSync(d, { recursive: true, force: true });
});

test("feed files: written only when published; --check fails when out of date or there while unpublished", async () => {
  const d = scratch({ publish: true }), out = path.join(d, "podcast");
  const base = ["--www", d, "--content", path.join(d, "podcasts.json"), "--out", out, "--config", path.join(d, "config.js")];
  /* the fixture has an approved episode with no transcript: nothing is written */
  let r = await quiet(() => F.run(base));
  assert.equal(r.code, 1); assert.ok(!fs.existsSync(out)); assert.match(r.lines.join("\n"), /example-no-transcript/);
  const c = json(path.join(d, "podcasts.json")); c.items = c.items.filter((x) => x.id !== "example-no-transcript");
  fs.writeFileSync(path.join(d, "podcasts.json"), JSON.stringify(c, null, 2));
  r = await quiet(() => F.run(base)); assert.equal(r.code, 0, r.lines.join("\n"));
  assert.ok(fs.existsSync(path.join(out, "feed.xml"))); assert.deepEqual(fs.readdirSync(path.join(out, "chapters")), ["example-panel.json"]);
  assert.match(r.lines.join("\n"), /podcast-cover.png/, "warns about the artwork size");
  r = await quiet(() => F.run(base.concat("--check"))); assert.equal(r.code, 0, r.lines.join("\n"));
  /* a change to an approved episode's title: out of date until written again */
  c.items[0].title = "Example panel, renamed (test fixture)"; fs.writeFileSync(path.join(d, "podcasts.json"), JSON.stringify(c, null, 2));
  r = await quiet(() => F.run(base.concat("--check"))); assert.equal(r.code, 1); assert.match(r.lines.join("\n"), /feed.xml is out of date/);
  /* unpublished: the files must go */
  fs.writeFileSync(path.join(d, "config.js"), fs.readFileSync(path.join(WWW, "config.js"), "utf8"));
  r = await quiet(() => F.run(base.concat("--check"))); assert.equal(r.code, 1); assert.match(r.lines.join("\n"), /feed is not published/);
  r = await quiet(() => F.run(base)); assert.equal(r.code, 0); assert.ok(!fs.existsSync(out), "removed");
  r = await quiet(() => F.run(base.concat("--check"))); assert.equal(r.code, 0);
  fs.rmSync(d, { recursive: true, force: true });
});

test("the repository's own feed check passes (shipped: nothing published)", async () => {
  const r = await quiet(() => F.run(["--check"]));
  assert.equal(r.code, 0, r.lines.join("\n"));
  assert.match(r.lines.join("\n"), /not published, so no feed file: correct/);
});
