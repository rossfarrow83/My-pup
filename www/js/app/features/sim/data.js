/* Loads and normalises the sim's data files (www/content/en/sim/*.json). Every tunable number lives there.
   In the app: await loadSimData() fetches the JSON; if that fails (file://, Claude preview, offline before
   caching) the bundled copy in defaults.generated.js is used, which is generated from the same JSON
   by tools/sim-bundle-data.mjs and checked by tests/sim/content.test.mjs. */

export const DATA_FILES = ["ages", "needs", "learning", "traits", "breeds-traits", "behaviours", "bodylang", "rooms", "hazards", "events", "difficulty", "social", "schedule", "scoring", "sources", "world", "tuning", "scenarios"];

/* Species (docs/kitten-sim.md). The puppy is the default: its data has no "species" file and nothing below changes for it.
   Another species brings its own data (an optional raw.species file, { id, ... }) and registers a rules object with
   registerSpecies(id, rules) before its first sim is made. The engine asks D.rules at a few fixed points (its toilet,
   context, nights, extra commands, the bots and the learning snapshot); with no rules every point does what it always did. */
const SPECIES = Object.create(null);
export function registerSpecies(id, rules) { SPECIES[id] = rules; }
export const speciesRules = (id) => (id && SPECIES[id]) || null;

const byId = (items) => { const m = Object.create(null); for (const it of items || []) m[it.id] = it; return m; };
const values = (items) => { const m = Object.create(null); for (const it of items || []) m[it.id] = it.value; return m; };

const cache = new WeakMap();

/* A copy without the source codes the content keeps for its reviewers, such as " (S61, S63)" or " (S45-S49)": the
   player never sees them, in any language. The raw data, the JSON and the review packs keep them. */
const readable = (x) => JSON.parse(JSON.stringify(x).replace(/ \(S\d[^()"]*\)/g, ""));

/* raw: { ages: <ages.json>, needs: <needs.json>, ... } keyed by file name. */
export function prepareData(raw) {
  if (raw && raw.__prepared) return raw;
  if (cache.has(raw)) return cache.get(raw);
  const missing = DATA_FILES.filter((f) => !raw[f]);
  if (missing.length) throw new Error("Sim data missing: " + missing.join(", "));
  const ev = readable(raw.events), bl = raw.bodylang;
  const D = {
    __prepared: true,
    raw,
    ages: byId(raw.ages.items),
    N: values(raw.needs.items),
    L: values(raw.learning.items),
    S: values(raw.social.items),
    SC: values(raw.scoring.items),
    T: values(raw.tuning.items),
    socialCats: raw.social.categories,
    traitDefs: raw.traits.items,
    sizes: byId(raw.traits.sizes),
    energyPrior: raw.traits.energyPrior,
    individualLine: raw.traits.debriefLine.text,
    breeds: byId(raw["breeds-traits"].items),
    defaultBreed: raw["breeds-traits"].default,
    behaviours: raw.behaviours.items,
    behaviourMap: byId(raw.behaviours.items),
    selection: raw.behaviours.selection,
    poses: byId(bl.items),
    ladder: bl.ladder,
    ladderRules: bl.ladderRules,
    signals: byId(bl.signals),
    tailWag: bl.tailWag,
    valence: bl.valence,
    indicatorLevels: byId(bl.indicatorLevels),
    meterBands: bl.meterBands,
    bubbles: byId(bl.bubbles),
    rooms: byId(raw.rooms.items),
    roomList: raw.rooms.items.map((r) => r.id),
    doors: raw.rooms.doors,
    spots: byId(raw.rooms.spots),
    spotList: raw.rooms.spots,
    objects: byId(raw.rooms.objects),
    hazards: raw.hazards.items,
    hazardMap: byId(raw.hazards.items),
    hazardsPick: raw.hazards.pickPerTrial,
    hazardFindChance: raw.hazards.findChancePerMinute.value,
    milestones: ev.items,
    cards: Object.assign(byId(ev.cards), byId(ev.items)),
    emergent: byId(ev.emergent),
    conditions: byId(ev.conditions),
    director: ev.director,
    phoneVet: ev.phoneVet,
    difficulty: byId(raw.difficulty.items),
    defaultDifficulty: raw.difficulty.default,
    schedule: raw.schedule,
    world: Object.assign({ noises: raw.world.items }, raw.world),
    keyDays: raw.schedule.items,
    visitorStyles: byId(raw.world.visitorStyles),
    sourceIds: new Set(raw.sources.items.map((s) => s.id))
  };
  prepareScenarios(D, readable(raw.scenarios));
  if (raw.species) { D.species = raw.species; D.rules = speciesRules(raw.species.id); }
  cache.set(raw, D);
  return D;
}

/* Life scenarios (scenarios.json): each is a short chain of decision cards ("beats"). A beat is a new card, or a ref to a
   card that already exists in events.json. A beat with its own "when" is a milestone; one with "afterMinutes" follows
   the beat before it. In the practice room every beat follows the one before (afterMinutes or practiceAfterMinutes).
   D.chain says which beat follows a card in the full game, D.practiceChain in the practice room. */
function prepareScenarios(D, sc) {
  D.scenarios = Object.create(null); D.scenarioList = []; D.chain = Object.create(null); D.practiceChain = Object.create(null);
  D.cardScenario = Object.create(null); D.carry = byId(sc.carry); D.carryList = sc.carry || []; D.scenarioRules = sc.rules || {};
  /* Pools (a scenario pack's, such as the life events: features/lifeevents): milestones whose "when" names a pool are
     candidates, and each day only "perDay" of those due that day are picked, by a seeded draw (events.js planMilestones).
     The puppy's own scenarios.json has none. */
  D.pools = byId(sc.pools);
  for (const def of sc.items) {
    const ids = def.beats.map((b) => b.ref || b.id);
    def.beatIds = ids;
    D.scenarios[def.id] = def; D.scenarioList.push(def);
    def.beats.forEach((b, i) => {
      const id = ids[i];
      D.cardScenario[id] = def.id;
      if (!b.ref) {
        const card = Object.assign({}, b, { scenario: def.id });
        D.cards[id] = card;
        if (b.when) D.milestones = D.milestones.concat([card]);
      }
      const next = def.beats[i + 1];
      if (next && next.afterMinutes != null) D.chain[id] = { next: ids[i + 1], afterMinutes: next.afterMinutes, afterReturn: !!next.afterReturn };
      if (next) D.practiceChain[id] = { next: ids[i + 1], afterMinutes: next.afterMinutes != null ? next.afterMinutes : next.practiceAfterMinutes || 60, afterReturn: !!next.afterReturn };
    });
  }
}

/* A scenario pack (a feature's own scenarios, with any pools and carry-forward effects they add) laid onto the raw data:
   a new raw object with the pack's items after the puppy's own; nothing in raw is changed. Used by the life events
   (lifeEvents flag, features/lifeevents/pack.js) only when they are switched on, so without a pack the data, and every
   seed's outcome, are exactly as before. An item whose id the raw data already has is left out. */
export function addScenarioPack(raw, pack) {
  if (!pack || !Array.isArray(pack.items)) return raw;
  const sc = raw.scenarios, have = new Set(sc.items.map((x) => x.id));
  const items = sc.items.concat(pack.items.filter((x) => !have.has(x.id)));
  const out = Object.assign({}, raw, { scenarios: Object.assign({}, sc, { items, pools: (sc.pools || []).concat(pack.pools || []), carry: (sc.carry || []).concat((pack.carry || []).filter((c) => !(sc.carry || []).some((x) => x.id === c.id))) }) });
  return out;
}

/* Browser loader. fetchJson defaults to window.fetch; base is the folder holding the JSON files. */
export async function loadSimData({ base = "content/en/sim/", fetchJson, fallback } = {}) {
  const get = fetchJson || (async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(url + " " + r.status); return r.json(); });
  try {
    const parts = await Promise.all(DATA_FILES.map((f) => get(base + f + ".json")));
    const raw = {}; DATA_FILES.forEach((f, i) => { raw[f] = parts[i]; });
    return prepareData(raw);
  } catch (err) {
    if (!fallback) { const m = await import("./defaults.generated.js"); return prepareData(m.SIM_DATA); }
    return prepareData(fallback);
  }
}

/* Translations of the sim's own wording: content/<locale>/sim/<file>.json for each of SIM_TEXT_FILES (the files
   with text people see: card titles, options and their "why", hazards, room and spot names, body-language captions,
   bubbles, event lines and debriefs, plan options, result lines). A translation holds only the fields named in
   SIM_TEXT_KEYS, at the same place as in the English: items in arrays matched by id (other arrays by position),
   with their ids. Numbers, ids and rules always come from the English, so a translation can never change how the
   puppy behaves; a field it lacks stays English. Developer notes (about, note), the sources list and the tuning
   files are not translated. tests/structure.js checks every translation is complete. */
export const SIM_TEXT_FILES = ["behaviours", "bodylang", "difficulty", "events", "hazards", "rooms", "schedule", "scoring", "social", "traits", "scenarios"];
export const SIM_TEXT_KEYS = new Set(["label", "caption", "text", "title", "body", "why", "fixLabel", "spot", "debrief", "notNeededText", "neededText", "snapCutawayText",
  // scoring.json "lines" (the trial summary) and social.json laterFearNote
  "decisions", "welfareDays", "welfare", "responsiveness", "learning", "nights", "vetCalls", "value"]);

/* en with the text fields of loc laid over it (a new object; en is not changed). */
export function overlaySimText(en, loc, key) {
  if (loc == null) return en;
  // A "value" is text only when it is a sentence (effects also have values such as "gradual", which are rules).
  if (typeof en === "string") return SIM_TEXT_KEYS.has(key) && typeof loc === "string" && (key !== "value" || /\s/.test(en)) ? loc : en;
  if (Array.isArray(en)) {
    if (!Array.isArray(loc)) return en;
    const byId = en.length && en.every((x) => x && typeof x === "object" && "id" in x);
    const m = byId ? new Map(loc.filter((x) => x && typeof x === "object").map((x) => [x.id, x])) : null;
    return en.map((x, i) => overlaySimText(x, byId ? m.get(x.id) : loc[i], key));
  }
  if (en && typeof en === "object") {
    if (!loc || typeof loc !== "object") return en;
    const o = {};
    for (const k of Object.keys(en)) o[k] = overlaySimText(en[k], loc[k], k);
    return o;
  }
  return en;
}

/* The raw data with a translation's text: text is { <file>: <translation> } for any of SIM_TEXT_FILES. */
export function localiseSimData(raw, text) {
  const out = Object.assign({}, raw);
  for (const f of SIM_TEXT_FILES) if (text && text[f]) out[f] = overlaySimText(raw[f], text[f], f);
  return out;
}
