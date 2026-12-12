/* The kitten's data (docs/kitten-sim.md): the puppy's data files (features/sim, content/en/sim) with the kitten's files from
   content/en/kitsim laid over them. Each kitten file says how: "overlay": "replace" (the kitten's file is used instead of the
   puppy's), "merge" (its items replace the puppy's items with the same id and the rest are added). species.json is the
   kitten's own numbers and names the rules (rules.js). Files the kitten does not have (needs, difficulty, world) are the
   puppy's: a kitten's needs work the same way, only the numbers in ages.json differ. Pure: no DOM. */
import { SIM_DATA, SIM_STRINGS } from "../sim/defaults.generated.js";
import { DATA_FILES, localiseSimData, prepareData } from "../sim/data.js";
import { fillWords } from "../sim/words.js";
import { KITSIM_DATA, KITSIM_WORDS } from "./data.generated.js";
import "./rules.js"; /* registers the kitten's rules (registerSpecies) */

/* The kitten files that carry text people see, translated in content/<locale>/kitsim/ (the same fields as the puppy's, data.js SIM_TEXT_KEYS). */
export const KITSIM_TEXT_FILES = ["behaviours", "bodylang", "events", "hazards", "rooms", "schedule", "scoring", "social", "traits"];

function mergeItems(base, extra) {
  const out = (base || []).map((x) => {
    const e = (extra || []).find((y) => y.id === x.id);
    return e ? e : x;
  });
  for (const e of extra || []) if (!out.some((x) => x.id === e.id)) out.push(e);
  return out;
}

/* Builds the kitten's raw data from the puppy's raw data and the kitten files ({ <file>: json }). */
export function kittenFrom(puppy, kit) {
  const raw = {};
  for (const f of DATA_FILES) {
    const k = kit[f];
    if (!k) raw[f] = puppy[f];
    else if (k.overlay === "merge") raw[f] = Object.assign({}, puppy[f], { items: mergeItems(puppy[f].items, k.items) });
    else raw[f] = k;
  }
  raw.species = kit.species;
  return raw;
}

let RAW = null, LOCAL = null;
/* The kitten's raw data in English (memoised: one object, so prepareData's cache and the careful carer share it). */
export const kittenRaw = () => RAW || (RAW = kittenFrom(SIM_DATA, KITSIM_DATA));
export const kittenData = () => prepareData(kittenData.raw());
kittenData.raw = () => LOCAL || kittenRaw();
/* Lays a translation over the kitten's text (text: { <file>: json } from content/<locale>/kitsim/). Numbers and rules stay English. */
export function useKittenText(text) { LOCAL = text && Object.keys(text).length ? Object.assign(localiseSimData(kittenRaw(), text), { species: kittenRaw().species }) : null; return kittenData.raw(); }

/* The engine's wording for the kitten in English: the kitten's own (strings-kitsim.json "kitsim.w.*") or else the puppy's. */
export function kittenEnglish(key, vars) {
  const s = KITSIM_WORDS[key] != null ? KITSIM_WORDS[key] : SIM_STRINGS[key];
  return s == null ? key : fillWords(s, vars);
}
export { KITSIM_WORDS };
