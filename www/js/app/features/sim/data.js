/* Loads and normalises the sim's data files (www/content/en/sim/*.json). Every tunable number lives there.
   In the app: await loadSimData() fetches the JSON; if that fails (file://, Claude preview, offline before
   caching) the bundled copy in defaults.generated.js is used, which is generated from the same JSON
   by tools/sim-bundle-data.mjs and checked by tests/sim/content.test.mjs. */

export const DATA_FILES = ["ages", "needs", "learning", "traits", "breeds-traits", "behaviours", "bodylang", "rooms", "hazards", "events", "difficulty", "social", "schedule", "scoring", "sources", "world", "tuning"];

const byId = (items) => { const m = Object.create(null); for (const it of items || []) m[it.id] = it; return m; };
const values = (items) => { const m = Object.create(null); for (const it of items || []) m[it.id] = it.value; return m; };

const cache = new WeakMap();

/* raw: { ages: <ages.json>, needs: <needs.json>, ... } keyed by file name. */
export function prepareData(raw) {
  if (raw && raw.__prepared) return raw;
  if (cache.has(raw)) return cache.get(raw);
  const missing = DATA_FILES.filter((f) => !raw[f]);
  if (missing.length) throw new Error("Sim data missing: " + missing.join(", "));
  const ev = raw.events, bl = raw.bodylang;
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
  cache.set(raw, D);
  return D;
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
