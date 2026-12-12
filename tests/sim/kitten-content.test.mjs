/* The kitten's data (www/content/en/kitsim, docs/kitten-sim.md) follows the same content rules as the puppy's: review fields,
   every number tagged S, RT or GA with sources that exist, the bundle matches the JSON, nothing shows a kitten hurt, every health
   card offers "Phone the vet" graded best or good. Also: the puppy's data is untouched by the kitten's rules. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DATA_FILES, prepareData } from "../../www/js/app/features/sim/data.js";
import { SIM_DATA } from "../../www/js/app/features/sim/defaults.generated.js";
import { kittenRaw, kittenData, KITSIM_WORDS } from "../../www/js/app/features/kitsim/data.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dir = root + "www/content/en/kitsim/";
const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
const raw = Object.fromEntries(files.map((f) => [f.replace(/\.json$/, ""), JSON.parse(readFileSync(dir + f, "utf8"))]));
const STATUSES = ["draft", "in_review", "approved"];
function walk(node, fn, path = "") {
  if (Array.isArray(node)) node.forEach((x, i) => walk(x, fn, path + "[" + i + "]"));
  else if (node && typeof node === "object") { fn(node, path); for (const [k, v] of Object.entries(node)) walk(v, fn, path + "." + k); }
}

test("kitten files: known names, an overlay mode, type, version, about and review fields", () => {
  for (const [name, f] of Object.entries(raw)) {
    assert.ok(DATA_FILES.includes(name) || name === "species", name + " is a sim data file or species.json");
    if (name !== "species") assert.ok(["replace", "merge"].includes(f.overlay), name + ".overlay");
    assert.equal(f.type, "sim-" + name, name + ".type");
    assert.ok(Number.isInteger(f.version) && typeof f.about === "string" && f.about.length > 10, name + " version and about");
    assert.ok(Array.isArray(f.items), name + ".items");
    walk(f, (o, p) => {
      if (!("id" in o) || p === "") return; /* species.json's own id names the species */
      assert.ok(STATUSES.includes(o.status), `${name}${p} (${o.id}) status`);
      assert.equal(typeof o.reviewer, "string", `${name}${p} (${o.id}) reviewer`);
      assert.equal(typeof o.reviewedAt, "string", `${name}${p} (${o.id}) reviewedAt`);
    });
  }
});

test("kitten numbers are tagged S, RT or GA; sources exist, are named only (no links) and unverified until checked", () => {
  const merged = kittenRaw();
  const sources = new Set(merged.sources.items.map((s) => s.id));
  for (const s of raw.sources.items) {
    assert.equal(s.url, "", s.id + ": no link until a reviewer has checked the page");
    assert.equal(s.seen, false, s.id + ": not marked as seen");
    assert.ok(s.org && s.title && s.supports, s.id + ": organisation, title and what it supports");
  }
  let tagged = 0;
  for (const [name, f] of Object.entries(raw)) {
    if (name === "sources") continue;
    walk(f, (o, p) => {
      if (!("tag" in o)) return;
      tagged++;
      assert.ok(["S", "RT", "GA"].includes(o.tag), `${name}${p} tag ${o.tag}`);
      assert.ok(Array.isArray(o.sourceIds), `${name}${p} sourceIds`);
      for (const id of o.sourceIds) assert.ok(sources.has(id), `${name}${p} cites unknown source ${id}`);
      if (o.tag === "S" || o.tag === "RT") assert.ok(o.sourceIds.length > 0, `${name}${p} (${o.id}) is ${o.tag} but cites nothing`);
    });
    for (const it of f.items) if ("value" in it || "points" in it || "ranges" in it) assert.ok(it.tag, `${name}: ${it.id} has a number but no tag`);
  }
  assert.ok(tagged > 50, "tagged " + tagged);
});

test("the kitten bundle (kitsim/data.generated.js) matches the JSON and strings-kitsim.json", () => {
  execFileSync(process.execPath, [root + "tools/kitsim-bundle-data.mjs", "--check"], { cwd: root });
  const D = kittenData();
  assert.equal(D.species.id, "kitten");
  assert.ok(D.rules && D.rules.actions && D.rules.actions.scoopTray, "the kitten's rules are registered");
  assert.equal(D.keyDays.length, 3);
  assert.deepEqual(D.keyDays.map((k) => k.ageDays), [63, 77, 98], "key days at 9, 11 and 14 weeks");
});

test("the puppy's data is not changed by the kitten: no species, no rules", () => {
  const P = prepareData(SIM_DATA);
  assert.equal(P.species, undefined);
  assert.equal(P.rules, undefined);
  assert.ok(!("species" in SIM_DATA));
});

test("every engine line the kitten's rules use has English wording", () => {
  const src = readFileSync(root + "www/js/app/features/kitsim/rules.js", "utf8");
  const keys = [...src.matchAll(/L\("([\w.]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length > 20);
  for (const k of keys) if (k.startsWith("k.")) assert.ok(KITSIM_WORDS[k], "kitsim.w." + k);
  for (const [k, v] of Object.entries(KITSIM_WORDS)) assert.ok(!/puppy|puppies|garden|lead\b/i.test(v) || /garden/.test(k), "kitten wording mentions a puppy: " + k + " = " + v);
});

test("kindness: no death, injury or blood in the kitten's data or wording; health cards offer Phone the vet", () => {
  const words = JSON.parse(readFileSync(root + "www/content/en/strings-kitsim.json", "utf8"));
  const text = JSON.stringify(Object.assign({}, raw, { sources: null, words })).toLowerCase();
  for (const word of ["die", "dies", "died", "dying", "death", "dead", "injured", "injury", "injuries", "bleeding", "blood", "wound", "euthanasia", "put down", "broken bone", "limping"]) {
    assert.ok(!new RegExp("\\b" + word + "\\b").test(text), "kitten content mentions " + word);
  }
  for (const p of raw.bodylang.items) assert.ok(!/injur|limp|hurt|dead/.test(p.id.toLowerCase()), p.id);
  const health = raw.events.cards.filter((c) => c.health);
  assert.ok(health.length >= 5);
  for (const c of health) {
    const phone = c.card.options.filter((o) => o.isPhoneVet || /^phone/.test(o.id));
    assert.ok(phone.length > 0, c.id + " has a Phone the vet option");
    for (const o of phone) assert.ok(["best", "good"].includes(o.grade), c.id + "." + o.id + " is graded " + o.grade);
  }
  for (const c of raw.events.items.concat(raw.events.cards)) if (c.card) for (const o of c.card.options) assert.ok(["best", "good", "poor", "harmful"].includes(o.grade), c.id + "." + o.id);
  /* Punishment is never graded better than poor (spraying water, telling off). */
  for (const c of raw.events.items.concat(raw.events.cards)) if (c.card) for (const o of c.card.options) if (JSON.stringify(o.effects || []).match(/"type":"(spray|tellOff|pullOut|pushAway)"/)) assert.ok(["poor", "harmful"].includes(o.grade), c.id + "." + o.id);
});
