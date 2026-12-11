/* Content tests (spec 11.3, docs/ARCHITECTURE.md): every sim data file follows the content rules, every
   number is tagged S, RT or GA, every [S] and [RT] item cites a source that exists, the bundled defaults
   match the JSON, and nothing in the data can show a puppy dying or injured. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DATA_FILES, prepareData } from "../../www/js/app/features/sim/data.js";
import { SIM_DATA } from "../../www/js/app/features/sim/defaults.generated.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dir = root + "www/content/en/sim/";
const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
const raw = Object.fromEntries(files.map((f) => [f.replace(/\.json$/, ""), JSON.parse(readFileSync(dir + f, "utf8"))]));
const STATUSES = ["draft", "in_review", "approved"];

function walk(node, fn, path = "", depth = 0) {
  if (Array.isArray(node)) node.forEach((x, i) => walk(x, fn, path + "[" + i + "]", depth + 1));
  else if (node && typeof node === "object") { fn(node, path, depth); for (const [k, v] of Object.entries(node)) walk(v, fn, path + "." + k, depth + 1); }
}

test("every data file the engine loads exists, and every file is loaded", () => {
  assert.deepEqual(files.map((f) => f.replace(/\.json$/, "")).sort(), DATA_FILES.slice().sort());
});

test("files follow the content conventions: type, version, about, items with id and review fields", () => {
  for (const [name, f] of Object.entries(raw)) {
    assert.equal(f.type, "sim-" + name, name + ".type");
    assert.ok(Number.isInteger(f.version), name + ".version");
    assert.ok(typeof f.about === "string" && f.about.length > 10, name + ".about");
    assert.ok(Array.isArray(f.items) && f.items.length > 0, name + ".items");
    const ids = new Set();
    for (const it of f.items) { assert.ok(it.id, name + ": item without id"); assert.ok(!ids.has(it.id), name + ": duplicate id " + it.id); ids.add(it.id); }
    walk(f, (o, p) => {
      if (!("id" in o)) return;
      assert.ok(STATUSES.includes(o.status), `${name}${p} (${o.id}) status`);
      assert.equal(typeof o.reviewer, "string", `${name}${p} (${o.id}) reviewer`);
      assert.equal(typeof o.reviewedAt, "string", `${name}${p} (${o.id}) reviewedAt`);
    });
  }
});

test("every number is tagged S, RT or GA, and S and RT items cite sources that exist", () => {
  const sources = new Set(raw.sources.items.map((s) => s.id));
  let tagged = 0, cited = 0;
  for (const [name, f] of Object.entries(raw)) {
    if (name === "sources") continue;
    walk(f, (o, p, depth) => {
      if (!("tag" in o)) return;
      tagged++;
      assert.ok(["S", "RT", "GA"].includes(o.tag), `${name}${p} tag ${o.tag}`);
      assert.ok(Array.isArray(o.sourceIds), `${name}${p} sourceIds`);
      for (const id of o.sourceIds) { assert.ok(sources.has(id), `${name}${p} cites unknown source ${id}`); cited++; }
      if (o.tag === "S" || o.tag === "RT") assert.ok(o.sourceIds.length > 0, `${name}${p} (${o.id}) is ${o.tag} but cites nothing`);
    });
    /* Every top-level item that carries a value or curve is tagged. */
    for (const it of f.items) if ("value" in it || "points" in it || "ranges" in it) assert.ok(it.tag, `${name}: ${it.id} has a number but no tag`);
  }
  console.log(`# tagged items ${tagged}, source citations ${cited}, sources ${sources.size}`);
});

test("ages.json carries the spec's curves with S/RT/GA tags", () => {
  const ages = Object.fromEntries(raw.ages.items.map((x) => [x.id, x]));
  for (const id of ["bladderAwakeMinutes", "nightTimeToWakingMinutes", "sleepNeedHours", "mealsPerDay", "socialWeight", "fearPeriods"]) assert.ok(ages[id] && ages[id].tag, id);
  const b = ages.bladderAwakeMinutes.points;
  for (let i = 1; i < b.length; i++) assert.ok(b[i][1] > b[i - 1][1], "bladder interval grows with age");
});

test("breeds-traits.json maps only energy and size", () => {
  for (const b of raw["breeds-traits"].items) {
    const keys = Object.keys(b).filter((k) => !["id", "label", "status", "reviewer", "reviewedAt", "tag", "sourceIds", "note"].includes(k));
    assert.deepEqual(keys.sort(), ["energyPrior", "size"], b.id);
  }
});

test("the bundled defaults (defaults.generated.js) match the JSON files", () => {
  execFileSync(process.execPath, [root + "tools/sim-bundle-data.mjs", "--check"], { cwd: root });
  assert.deepEqual(Object.keys(SIM_DATA).sort(), DATA_FILES.slice().sort());
  assert.ok(prepareData(SIM_DATA).N.toiletUrgentAt > 0);
});

test("kindness: no death, injury or blood anywhere in the data, poses or texts", () => {
  /* Health facts may mention the body (e.g. "red blood cells"); nothing may describe the puppy dying or hurt. */
  const words = JSON.parse(readFileSync(root + "www/content/en/strings-sim.json", "utf8"));
  const text = JSON.stringify(Object.assign({}, raw, { sources: null, words })).toLowerCase();
  for (const word of ["die", "dies", "died", "dying", "death", "dead", "injured", "injury", "injuries", "bleeding", "wound", "euthanasia", "put down", "broken bone", "limping"]) {
    assert.ok(!new RegExp("\\b" + word + "\\b").test(text), "content mentions " + word);
  }
  const poses = raw.bodylang.items.map((p) => p.id.toLowerCase());
  for (const p of poses) assert.ok(!/injur|limp|hurt|dead/.test(p), p);
  /* Every health card offers "Phone the vet", and it is never graded poor or harmful. */
  const ev = raw.events;
  const healthCards = ev.cards.filter((c) => c.health);
  assert.ok(healthCards.length >= 5);
  for (const c of healthCards) {
    const phone = c.card.options.filter((o) => o.isPhoneVet || /^phone/.test(o.id));
    assert.ok(phone.length > 0, c.id + " has a Phone the vet option");
    for (const o of phone) assert.ok(["best", "good"].includes(o.grade), c.id + "." + o.id + " is graded " + o.grade);
  }
  for (const c of Object.values(Object.fromEntries(ev.conditions.map((x) => [x.id, x])))) assert.ok(c.durationMinutes > 0, c.id + " resolves with time");
});

test("every decision option has a grade from the rubric", () => {
  for (const c of raw.events.items.concat(raw.events.cards)) {
    if (!c.card) continue;
    for (const o of c.card.options) assert.ok(["best", "good", "poor", "harmful"].includes(o.grade), c.id + "." + o.id);
  }
});
