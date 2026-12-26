/* The content lint (scripts/content-lint.mjs): each check on a small set of fixture files
   (tests/fixtures/content-lint/), the text measures on their own, the report, and the command's exit code.
   Run with: node --test tests/content-lint.test.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";
import * as CL from "../scripts/content-lint.mjs";
import * as JS from "../scripts/js-english.mjs";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(REPO, "tests/fixtures/content-lint");
const SCRIPT = path.join(REPO, "scripts/content-lint.mjs");
const run = () => CL.lint({ content: path.join(FIX, "content"), glossary: path.join(FIX, "glossary.md"), www: FIX, views: new Set(["road", "learn", "stop"]) });
const res = await run();
const find = (check, pred = () => true) => res.findings.filter((f) => f.check === check && pred(f));
const has = (check, pred) => find(check, pred).length > 0;

test("key parity: missing and extra keys, items and files, both ways", () => {
  assert.ok(has("parity", (f) => f.locale === "de" && f.key === "t.extra-in-de" && /missing key/.test(f.message)));
  assert.ok(has("parity", (f) => f.locale === "de" && f.key === "t.only-german" && /extra key/.test(f.message)));
  assert.ok(has("parity", (f) => f.locale === "de" && f.file === "lessons.json" && /\[l1-c2\]$/.test(f.key) && /missing item/.test(f.message)));
  assert.ok(has("parity", (f) => f.locale === "de" && f.file === "lessons.json" && /\[l1-c9\]$/.test(f.key) && /extra item/.test(f.message)));
  assert.ok(has("parity", (f) => f.locale === "de" && f.file === "places.json" && /no de\/places\.json/.test(f.message)));
  /* Welsh has every key and the six plural forms; a missing non-text field (lesson n) is not a parity problem */
  assert.ok(!has("parity", (f) => f.locale === "cy"), JSON.stringify(find("parity", (f) => f.locale === "cy")));
  assert.ok(!has("parity", (f) => /\.n$/.test(f.key)));
  for (const f of find("parity")) { assert.equal(f.level, "error"); assert.equal(f.reviewer, f.locale); }
});

test("key parity covers emails/ like the top-level files: a missing email, a missing or extra item", () => {
  assert.ok(has("parity", (f) => f.locale === "de" && f.file === "emails/bye.json" && /no de\/emails\/bye\.json/.test(f.message)));
  assert.ok(has("parity", (f) => f.locale === "de" && f.file === "emails/hello.json" && f.key === "items[p1]" && /missing item/.test(f.message)));
  assert.ok(has("parity", (f) => f.locale === "de" && f.file === "emails/hello.json" && f.key === "items[p9]" && /extra item/.test(f.message)));
  assert.ok(!has("parity", (f) => f.locale === "de" && f.file === "emails/hello.json" && /items\[(subject|button)\]/.test(f.key)), "translated items are fine");
  assert.ok(!has("parity", (f) => f.locale === "cy" && /^emails\//.test(f.file)), "Welsh has every email and item");
});

test("placeholders, markup and numbers in translations", () => {
  assert.ok(has("placeholder", (f) => f.locale === "de" && f.key === "t.hello" && /\{nom\}/.test(f.message)));
  assert.ok(has("number", (f) => f.locale === "de" && f.key === "t.age" && /10/.test(f.message) && /8/.test(f.message)));
  assert.ok(!has("number", (f) => f.locale === "cy"), "Welsh keeps the 8 and the 9");
  assert.ok(!has("number", (f) => f.key === "t.weeks"), "plural placeholders are not numbers");
});

test("numbers: separators, decimals, 12-hour times, codes and local emergency numbers", () => {
  assert.deepEqual(CL.numbers("£1,000 or 1.5 kg at 9pm"), ["1000", "1.5", "21"]);
  assert.deepEqual(CL.numbers("1.000 € oder 1,5 kg um 21 Uhr"), ["1000", "1.5", "21"]);
  assert.deepEqual(CL.numbers("before 03:00, or 7.30am"), ["3", "7:30"]);
  assert.deepEqual(CL.numbers("like EH6 or CF10, Pos1, {count} weeks"), []);
  assert.deepEqual(CL.numbers("call 999 (112 in Germany) at 8 weeks"), ["8"]);
});

test("empty text: English wording, and a translation that is empty where English has text", () => {
  assert.ok(has("empty", (f) => f.locale === "en" && f.key === "t.empty"));
  assert.ok(has("empty", (f) => f.locale === "cy" && f.key === "t.extra-in-de"));
  assert.ok(has("empty", (f) => f.locale === "cy" && f.file === "lessons.json" && /l1-c2\]\.text$/.test(f.key)));
  assert.ok(!has("empty", (f) => f.locale !== "en" && f.key === "t.empty"), "empty in English too: not a translation problem");
});

test("markup the app would not show as written, and links to pages that do not exist", () => {
  for (const loc of ["en", "de", "cy"]) {
    assert.ok(has("markup", (f) => f.locale === loc && f.key === "t.tags" && /<time>/.test(f.message)), loc + " <time>");
    assert.ok(has("markup", (f) => f.locale === loc && f.key === "t.unclosed" && /not closed/.test(f.message)), loc + " unclosed");
    assert.ok(has("link", (f) => f.locale === loc && f.key === "t.page" && /missing\.html/.test(f.message)), loc + " missing page");
  }
  assert.ok(!has("link", (f) => /"page\.html"/.test(f.message)), "a page that exists is fine");
  assert.ok(!has("markup", (f) => f.key === "t.hello"), "<b> is allowed");
  assert.deepEqual(CL.markupProblems("A <b>bold</b> word, a <br> and a <a href=\"x.html\">link</a>.", { wording: true }), []);
  assert.deepEqual(CL.markupProblems("Show &lt;time&gt; as text.", { wording: true }), []);
  assert.equal(CL.markupProblems("x < y", { wording: true }).length, 1);
  assert.equal(CL.markupProblems("<b onclick=\"x\">hi</b>", { wording: true }).length, 1);
  assert.equal(CL.markupProblems("A <b>tag</b> in content", { wording: false }).length, 2);
});

test("references: lesson cards, road items, screens and stops", () => {
  assert.ok(has("link", (f) => f.file === "question-bank.json" && /"l4-c2"/.test(f.message)));
  assert.ok(!has("link", (f) => /"l1-c1"|"l1-eyes"/.test(f.message)), "idea cards and the eyes card resolve");
  assert.ok(has("link", (f) => f.file === "road.json" && /lesson 7 does not exist/.test(f.message)));
  assert.ok(has("link", (f) => f.file === "road.json" && /"quiz" is not in roadItems/.test(f.message)));
  assert.ok(!has("link", (f) => f.file === "road.json" && /"match"|lesson 1 /.test(f.message)));
  assert.ok(has("link", (f) => f.file === "lifecycle.json" && /screen "nowhere"/.test(f.message)));
  assert.ok(has("link", (f) => f.file === "lifecycle.json" && /road stop 9/.test(f.message)));
  assert.ok(!has("link", (f) => f.file === "lifecycle.json" && /"learn"|stop 1 /.test(f.message)));
});

test("duplicate ids within a list", () => {
  assert.ok(has("duplicate-id", (f) => f.locale === "en" && f.file === "lessons.json" && /"l1-c2"/.test(f.message)));
  assert.ok(has("duplicate-id", (f) => f.locale === "cy" && f.file === "lessons.json"));
  assert.ok(!has("duplicate-id", (f) => f.locale === "de"));
});

test("English warnings: long sentences, reading level, US spellings, glossary, claims, external links", () => {
  for (const f of res.findings.filter((x) => ["long-sentence", "reading-level", "us-spelling", "glossary", "claim", "external-link", "same-as-english"].includes(x.check))) assert.equal(f.level, "warning", f.check);
  assert.ok(has("long-sentence", (f) => f.key === "t.long"));
  assert.ok(!has("long-sentence", (f) => f.key === "t.hello"));
  assert.ok(has("reading-level", (f) => f.file === "places.json"));
  assert.ok(has("us-spelling", (f) => f.key === "t.us" && /"favorite".*"favourite"/.test(f.message)));
  assert.ok(has("us-spelling", (f) => f.key === "t.us" && /"color".*"colour"/.test(f.message)));
  const gloss = find("glossary", (f) => f.key === "t.gloss");
  assert.equal(gloss.length, 1, "leash once: the name on the keep list is skipped");
  assert.match(gloss[0].message, /"leash".*"lead"/);
  assert.ok(has("claim", (f) => f.key === "t.law" && f.reviewer === "legal" && /illegal/.test(f.message)));
  assert.ok(has("claim", (f) => f.key === "t.age" && f.reviewer === "editor"), "an absolute in the app's own wording goes to the editor");
  assert.ok(has("claim", (f) => f.ref && /l1-c1/.test(f.ref) && f.reviewer === "vet"), "an absolute in a lesson goes to the vet and behaviourist");
  const links = find("external-link");
  assert.deepEqual([...new Set(links.map((f) => f.message))].sort(), ["example.test"]);
  assert.equal(links.length, 6, "two links in each of three locales");
  assert.ok(has("same-as-english", (f) => f.locale === "de" && f.key === "t.tags"));
});

test("text measures: syllables, sentences and Flesch reading ease", () => {
  assert.equal(CL.syllables("dog"), 1);
  assert.equal(CL.syllables("puppy"), 2);
  assert.equal(CL.syllables("training"), 2);
  assert.equal(CL.syllables("veterinary"), 5);
  assert.equal(CL.syllables("make"), 1);
  assert.equal(CL.sentences("One. Two words! Three? {name} is here.").length, 4);
  const easy = CL.readingEase("The dog is on the mat. It is a good dog."), hard = CL.readingEase("Comprehensive administrative documentation necessitates organisational consideration.");
  assert.ok(easy.ease > 90, String(easy.ease));
  assert.ok(hard.ease < 0, String(hard.ease));
  assert.equal(easy.sentences, 2);
});

test("glossary file: terms and names kept as written", () => {
  const g = CL.readGlossary(path.join(FIX, "glossary.md"));
  assert.deepEqual(g.terms.map((t) => t.use), ["lead", "toilet training"]);
  assert.deepEqual(g.terms[0].avoid, ["leash", "leashes"]);
  assert.deepEqual(g.keep, ["American Society of Leash Studies"]);
  const real = CL.readGlossary(path.join(REPO, "docs/content-glossary.md"));
  assert.ok(real.terms.length >= 10 && real.terms.some((t) => t.use === "lead" && t.avoid.includes("leash")));
});

test("report: counts at the top, a section per reviewer", () => {
  const md = CL.reportMd(res);
  assert.match(md, /^# Content lint report/);
  assert.match(md, new RegExp(`\\*\\*${res.counts.errors} errors, ${res.counts.warnings} warnings\\.\\*\\*`));
  const at = Object.values(CL.REVIEWERS).map((r) => md.indexOf("## " + r));
  assert.ok(at.every((i) => i > 0), "every reviewer has a section");
  assert.deepEqual([...at].sort((a, b) => a - b), at, "in the fixed order");
  assert.match(md, /\| example\.test \| 6 \|/);
  assert.ok(res.counts.errors > 0 && res.counts.byReviewer.de.errors > 0 && res.counts.byReviewer.legal.warnings > 0);
});

test("command line: exit 1 on errors, 0 without, --report writes the file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tr-lint-"));
  const bad = spawnSync(process.execPath, [SCRIPT, "--content", path.join(FIX, "content"), "--glossary", path.join(FIX, "glossary.md"), "--report", "--out", path.join(dir, "r.md")], { encoding: "utf8" });
  assert.equal(bad.status, 1, bad.stderr);
  assert.match(bad.stdout, /ERROR \[parity\]/);
  assert.ok(fs.readFileSync(path.join(dir, "r.md"), "utf8").includes("## German reviewer"));
  /* a clean copy: English only, one good file */
  const clean = path.join(dir, "clean");
  for (const loc of ["en", "de", "cy"]) { fs.mkdirSync(path.join(clean, loc), { recursive: true }); fs.writeFileSync(path.join(clean, loc, "strings.json"), JSON.stringify({ "t.hi": loc === "en" ? "Hello {name}." : loc === "de" ? "Hallo {name}." : "Helo {name}." })); }
  const ok = spawnSync(process.execPath, [SCRIPT, "--content", clean, "--glossary", path.join(FIX, "glossary.md")], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /0 errors/);
});

/* Hard-coded English in the app's code (scripts/js-english.mjs): tests/fixtures/content-lint/js/app/features/sample.js
   has English a person would see (marked FOUND) next to strings that are not shown. */
test("hard-coded English: shown text in the code is an error; logs, errors, keys, classes and comments are not", () => {
  const got = find("hardcoded").filter((f) => f.file === "js/app/features/sample.js");
  for (const f of got) { assert.equal(f.level, "error"); assert.equal(f.reviewer, "editor"); assert.match(f.key, /^line \d+$/); }
  const texts = got.map((f) => f.text).sort();
  assert.deepEqual(texts, ["Close", "Delete this meet-up?", "Done", "Left the meet-up", "Nothing here yet.", "Off", "On", "Open menu",
    "Saved", "Saving...", "Something went wrong, try again.", "Example Brand", "Your name"].sort(), texts.join(" | "));
});

test("hard-coded English: the allowlist lets an entry through, and an entry that matches nothing is an error", async () => {
  const allow = { "features/sample.js": { "Example Brand": "a made-up brand name", "Not in the file": "stale" } };
  const r = await CL.lint({ content: path.join(FIX, "content"), glossary: path.join(FIX, "glossary.md"), www: FIX, views: new Set(["road", "learn", "stop"]), jsAllow: allow });
  const hc = r.findings.filter((f) => f.check === "hardcoded");
  assert.ok(!hc.some((f) => f.text === "Example Brand"), "allowed");
  assert.ok(hc.some((f) => f.text === "Not in the file" && /matches nothing/.test(f.message)), "a stale entry");
  assert.equal(hc.filter((f) => /move it to a wording key/.test(f.message)).length, 12);
});

test("hard-coded English: the reader of the code (strings, templates, regular expressions, comments)", () => {
  const src = 'const re = /it\'s "x"/g, half = w / 2; say(t("k"));\n// toast("No")\nconst a = `<p>${ok ? `<b>${n}</b>` : "None yet"}</p>`;\nel.title = flag ? "Pinned" : "";';
  assert.deepEqual(JS.scanSource(src).map((f) => [f.line, f.text]), [[3, "None yet"], [4, "Pinned"]]);
  assert.deepEqual(JS.htmlTexts('<label for="a">Name</label><input placeholder="Type here" class="x">'), ["Name", "Type here"]);
  assert.ok(JS.scanSource('const x = "unclosed;\nconst y = 1;').some((f) => f.why === "unreadable"), "a quote that runs past its line is reported");
  assert.deepEqual(JS.scanSource('const k = "circles.saving", c = "btn ghost", s = ".a{color:red}"; console.log("Loaded the list ok.");'), []);
});

test("hard-coded English: none in the app (www/js/app) outside the allowlist, and every allowlist entry is used", () => {
  const found = JS.scan();
  assert.deepEqual(found.filter((f) => !f.allowed).map((f) => `${f.file}:${f.line} ${f.text}`), []);
  assert.deepEqual(JS.unusedAllows(found), []);
  for (const [file, texts] of Object.entries(JS.ALLOW)) for (const [text, why] of Object.entries(texts)) assert.ok(why && why.length > 10, `${file} «${text}» needs a reason`);
});

test("the repository's own content has no errors", async () => {
  const r = await CL.lint();
  assert.equal(r.counts.errors, 0, r.findings.filter((f) => f.level === "error").slice(0, 10).map((f) => `${f.locale}/${f.file}#${f.key}: ${f.message}`).join("\n"));
});

/* Consistency rules (docs/content-consistency.md): each fixture text is one of the problems that shipped once, next to
   the agreed wording, which passes. */
const CFIX = path.join(FIX, "consistency");
const cres = await CL.lint({ content: path.join(CFIX, "content"), glossary: path.join(FIX, "glossary.md"), www: CFIX, views: new Set() });
const cfind = (check, pred = () => true) => cres.findings.filter((f) => f.check === check && pred(f));
const chas = (check, pred) => cfind(check, pred).length > 0;

test("consistency: banned phrases (never punished, a wag that means happy or friendly, no licence without Northern Ireland)", () => {
  for (const f of cfind("banned-phrase")) assert.equal(f.level, "error");
  assert.ok(chas("banned-phrase", (f) => f.key === "g.mode" && /never punished/.test(f.message) && f.reviewer === "vet"));
  assert.ok(chas("banned-phrase", (f) => f.key === "g.wag" && f.reviewer === "vet"));
  assert.ok(chas("banned-phrase", (f) => f.key === "g.wag-friendly"), "a happy wag");
  assert.ok(chas("banned-phrase", (f) => f.key === "g.licence" && f.reviewer === "legal"));
  assert.ok(chas("banned-phrase", (f) => f.file === "../page.html" && /licence/.test(f.message)), "a page of the site");
  for (const k of ["g.mode-ok", "g.wag-ok", "g.wag-myth", "g.licence-ok"]) assert.ok(!chas("banned-phrase", (f) => f.key === k), k + " is the agreed wording");
  assert.ok(!chas("banned-phrase", (f) => f.file === "../page-ok.html"), "a page that names Northern Ireland");
  assert.ok(!chas("banned-phrase", (f) => f.locale !== "en"), "English only");
  assert.equal(cfind("banned-phrase").length, 5, cfind("banned-phrase").map((f) => f.key || f.file).join());
  assert.deepEqual(CL.bannedIn("Never punish an accident: clean up and go out more often."), [], "the advice itself is fine");
  assert.deepEqual(CL.bannedIn("Simulation: a whole trial with no accident punished"), []);
  assert.equal(CL.bannedIn("The puppy is never punished.").length, 1);
  assert.equal(CL.bannedIn("Dogs wag when they are happy, and a wagging tail shows a friendly dog.").length, 1);
});

test("consistency: room and place labels in sentence case; room names used inside sentences in small letters", () => {
  for (const f of cfind("label-case")) assert.equal(f.level, "error");
  assert.ok(chas("label-case", (f) => f.locale === "en" && f.key === "sim.ui.room.kitchen" && /capital/.test(f.message)));
  assert.ok(chas("label-case", (f) => f.locale === "en" && f.key === "sim.ui.room.living" && /Title Case/.test(f.message)));
  assert.ok(chas("label-case", (f) => f.locale === "cy" && f.key === "sim.ui.room.kitchen" && f.reviewer === "cy"));
  assert.ok(chas("label-case", (f) => f.locale === "en" && f.file === "sim/rooms.json" && /kitchen/.test(f.key)));
  assert.ok(!chas("label-case", (f) => f.locale === "de"), "German capitalises nouns, inside a sentence too");
  assert.ok(!chas("label-case", (f) => /garden|garden_door|carry_to/.test(f.key) || /\[living\]/.test(f.key)));
  assert.deepEqual(CL.labelCase("{toilet}Garden door"), []);
  assert.deepEqual(CL.labelCase("{what}, chewed"), [], "a placeholder first is not checked");
  assert.equal(CL.labelCase("Stair Gate").length, 1);
});

test("consistency: titles phrased as questions end with a question mark, in English and in translation", () => {
  for (const f of cfind("question-mark")) assert.equal(f.level, "error");
  assert.ok(chas("question-mark", (f) => f.locale === "en" && f.key === "items[stop-1].title"));
  assert.ok(chas("question-mark", (f) => f.locale === "de" && f.key === "items[stop-3].title" && f.reviewer === "de"), "the English asks, the German does not");
  assert.ok(!chas("question-mark", (f) => f.locale === "cy"));
  assert.ok(!chas("question-mark", (f) => /stop-2|place|lesson-1/.test(f.key)), "\"Where you live\" and \"When something is wrong\" are not questions");
  assert.equal(cfind("question-mark").length, 2);
});
