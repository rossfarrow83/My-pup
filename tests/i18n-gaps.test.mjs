/* Translation gaps (scripts/i18n-gaps.mjs, npm run i18n:gaps): no German or Welsh text is missing beyond the ones
   documented as on purpose in docs/i18n/gaps-allowlist.json, and the checker itself on a small throwaway content folder
   (a new gap fails, an allowed one does not, data fields and portal wording are never gaps, a stale or reasonless
   allow-list entry fails). Run with: node --test tests/i18n-gaps.test.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";
import { findGaps, readAllow, DEFAULT_ALLOW } from "../scripts/i18n-gaps.mjs";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(REPO, "scripts/i18n-gaps.mjs");

test("the app's content: no German or Welsh text is missing except the documented ones", () => {
  const r = findGaps();
  assert.deepEqual(r.probs, [], "the allow-list is well formed");
  for (const [l, x] of Object.entries(r.locales)) {
    assert.deepEqual(x.gaps.map((s) => s.key), [], `${l}: new missing texts; translate them (drafts, docs/i18n/translation-gaps.md) or add them to docs/i18n/gaps-allowlist.json with the reason`);
  }
  assert.deepEqual(r.unused, [], "allow-list entries that no longer match a missing text: take them out");
});

test("the allow-list: every entry has a reason, and only UK data or notes are left to English", () => {
  const a = JSON.parse(fs.readFileSync(DEFAULT_ALLOW, "utf8"));
  assert.ok(a.items.length > 0 && a.items.every((x) => typeof x.reason === "string" && x.reason.length >= 10));
  assert.ok(Array.isArray(a.excluded) && a.excluded.every((x) => x.what && x.reason), "the rule-based exclusions are documented");
  /* Nothing a learner reads is allowed to stay English: only the data and developer notes named here. */
  for (const x of a.items) assert.match(x.key, /^(prices\.json#|lifecycle\.json#items\[countdown\]\.device\.days$)/, x.key);
  assert.deepEqual(readAllow().probs, []);
});

test("site.json: German and Welsh drafts with every item, placeholder and link of the English", () => {
  const read = (l) => JSON.parse(fs.readFileSync(path.join(REPO, "www/content", l, "site.json"), "utf8"));
  const en = read("en");
  const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
  const links = (s) => [...s.matchAll(/\]\((\w+)\)/g)].map((m) => m[1]).sort().join();
  const digits = (s) => (s.match(/\d/g) || []).join("");
  for (const l of ["de", "cy"]) {
    const t = read(l);
    assert.deepEqual(t.items.map((i) => i.id), en.items.map((i) => i.id), l);
    for (const i of en.items) {
      const x = t.items.find((y) => y.id === i.id);
      assert.equal(x.status, "draft", `${l} ${i.id}: a draft`);
      assert.equal(x.reviewer, "", `${l} ${i.id}: not reviewed`);
      assert.equal(holes(x.text), holes(i.text), `${l} ${i.id}: placeholders`);
      assert.equal(links(x.text), links(i.text), `${l} ${i.id}: links`);
      assert.equal(digits(x.text), digits(i.text), `${l} ${i.id}: no figure of its own (figures come from the course)`);
    }
  }
});

/* ---------- The checker on a throwaway content folder ---------- */
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "i18n-gaps-"));
  const put = (rel, data) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), JSON.stringify(data, null, 1)); };
  const en = { "hello": "Hello there", "bye": "Goodbye for now", "portal.title": "Partner portal" };
  const things = (texts) => ({ type: "things", version: 1, about: "Test things.", items: [{ id: "a", kind: "card", n: 3, text: texts[0], status: "draft", reviewer: "", reviewedAt: "" }, { id: "b", kind: "card", n: 4, text: texts[1], status: "draft", reviewer: "", reviewedAt: "" }] });
  put("content/en/strings.json", en);
  put("content/en/things.json", things(["A first thing", "A second thing"]));
  for (const l of ["de", "cy"]) {
    put(`content/${l}/strings.json`, { hello: l + " hello", bye: l + " bye" });
    /* the data fields (kind, n) are left out, as the real translations do: they come from the English */
    put(`content/${l}/things.json`, { type: "things", version: 1, about: "x", items: [{ id: "a", text: l + " first", status: "draft", reviewer: "", reviewedAt: "" }, { id: "b", text: l + " second", status: "draft", reviewer: "", reviewedAt: "" }] });
  }
  const allow = (items) => { fs.writeFileSync(path.join(dir, "allow.json"), JSON.stringify({ about: "test", version: 1, items })); return path.join(dir, "allow.json"); };
  return { dir, content: path.join(dir, "content"), put, allow, read: (rel) => JSON.parse(fs.readFileSync(path.join(dir, rel), "utf8")) };
}
const cli = (f, allow) => spawnSync(process.execPath, [SCRIPT, "--content", f.content, "--allow", allow], { encoding: "utf8" });

test("checker: a complete translation has no gaps; data fields and portal.* wording are never gaps", (t) => {
  const f = fixture();
  t.after(() => fs.rmSync(f.dir, { recursive: true, force: true }));
  const r = findGaps({ content: f.content, allow: f.allow([]) });
  assert.deepEqual(r.locales.de.gaps, []);
  assert.deepEqual(r.locales.cy.gaps, []);
  assert.equal(cli(f, f.allow([])).status, 0);
});

test("checker: a new English text missing in one language fails, by language and file", (t) => {
  const f = fixture();
  t.after(() => fs.rmSync(f.dir, { recursive: true, force: true }));
  const en = f.read("content/en/strings.json");
  f.put("content/en/strings.json", Object.assign(en, { fresh: "A brand new sentence" }));
  f.put("content/cy/strings.json", Object.assign(f.read("content/cy/strings.json"), { fresh: "cy fresh" }));
  const things = f.read("content/de/things.json");
  things.items[1].text = "";   /* an empty translation is missing too */
  f.put("content/de/things.json", things);
  const r = findGaps({ content: f.content, allow: f.allow([]) });
  assert.deepEqual(r.locales.de.gaps.map((s) => s.key).sort(), ["strings.json#fresh", "things.json#items[b].text"]);
  assert.deepEqual(r.locales.cy.gaps, []);
  const run = cli(f, f.allow([]));
  assert.equal(run.status, 1);
  assert.match(run.stderr, /FAIL de strings\.json#fresh: "A brand new sentence"/);
  assert.match(run.stdout, /de: 2 missing texts/);
  assert.match(run.stdout, /cy: 0 missing texts/);
});

test("checker: a gap on the allow-list passes, per locale; a stale or reasonless entry fails", (t) => {
  const f = fixture();
  t.after(() => fs.rmSync(f.dir, { recursive: true, force: true }));
  f.put("content/en/strings.json", Object.assign(f.read("content/en/strings.json"), { uk_only: "Only in the United Kingdom" }));
  f.put("content/cy/strings.json", Object.assign(f.read("content/cy/strings.json"), { uk_only: "cy uk" }));
  const ok = f.allow([{ key: "strings.json#uk_*", locales: ["de"], reason: "UK-only wording, documented as by design." }]);
  const r = findGaps({ content: f.content, allow: ok });
  assert.deepEqual(r.locales.de.gaps, []);
  assert.deepEqual(r.locales.de.allowed.map((a) => a.seg.key), ["strings.json#uk_only"]);
  assert.deepEqual(r.unused, []);
  assert.equal(cli(f, ok).status, 0);
  /* the same entry for both locales: Welsh has it translated, so the entry is stale there */
  const both = f.allow([{ key: "strings.json#uk_*", reason: "UK-only wording, documented as by design." }]);
  assert.deepEqual(findGaps({ content: f.content, allow: both }).unused, [{ key: "strings.json#uk_*", locales: ["cy"] }]);
  assert.equal(cli(f, both).status, 1);
  /* an entry with no reason */
  const bare = f.allow([{ key: "strings.json#uk_only", locales: ["de"] }]);
  assert.match(findGaps({ content: f.content, allow: bare }).probs.join(), /needs a reason/);
  assert.equal(cli(f, bare).status, 1);
});
