/* Trials that come from somewhere else: a hand-over link (#take=, features/handover.js) or a live household's shared
   snapshot (features/live/sync.js, saved by any member with live_save_snapshot). Either can be written by someone
   else, so before it becomes S.trial it is cleaned against the shape of a new trial:
   - where a new trial has a number, a true/false or a string, only that type is kept (otherwise the default);
   - anything else is plain JSON data, kept to a sane size and depth;
   - "__proto__", "constructor" and "prototype" keys are dropped;
   - every string loses the characters that could end an HTML attribute or start a tag (< > " `), swapped for
     look-alikes, so a value rendered without esc() still cannot add markup. Apostrophes and & are kept.
   docs/security-review.md; tests/security.js tries it. */
import { LIVE_DEF, newTrial } from "./state.js";

const BAD = new Set(["__proto__", "constructor", "prototype"]);
const MAX_STR = 2000, MAX_LIST = 1000, MAX_KEYS = 200, MAX_DEPTH = 8;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = (v) => !!v && typeof v === "object" && !Array.isArray(v);

export function safeText(s) {
  return String(s).slice(0, MAX_STR).replace(/</g, "‹").replace(/>/g, "›").replace(/"/g, "”").replace(/`/g, "ʼ");
}

/** Any JSON value, cleaned: finite numbers, true/false, null, safe strings, and lists and objects of those. */
export function cleanAny(v, depth = 0) {
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") return safeText(v);
  if (depth >= MAX_DEPTH || typeof v !== "object") return null;
  if (Array.isArray(v)) return v.slice(0, MAX_LIST).map((x) => cleanAny(x, depth + 1));
  const o = {};
  for (const k of Object.keys(v).slice(0, MAX_KEYS)) if (!BAD.has(k)) o[safeText(k)] = cleanAny(v[k], depth + 1);
  return o;
}

/** v cleaned against def: def's types win where def has a number, boolean, string or object. */
export function cleanLike(v, def, depth = 0) {
  if (typeof def === "number") return typeof v === "number" && Number.isFinite(v) ? v : def;
  if (typeof def === "boolean") return typeof v === "boolean" ? v : def;
  if (typeof def === "string") return typeof v === "string" ? safeText(v) : def;
  if (Array.isArray(def)) return Array.isArray(v) ? cleanAny(v, depth) : def;
  if (plain(def)) {
    if (!plain(v) || depth >= MAX_DEPTH) return def;
    const o = {};
    for (const k of Object.keys(def)) o[k] = def[k];
    for (const k of Object.keys(v).slice(0, MAX_KEYS)) {
      if (BAD.has(k)) continue;
      o[safeText(k)] = own(def, k) ? cleanLike(v[k], def[k], depth + 1) : cleanAny(v[k], depth + 1);
    }
    return o;
  }
  return cleanAny(v, depth);   // def is null: any JSON value
}

/** A trial from a link or another phone, safe to become S.trial (merge() with newTrial() is no longer needed). */
export function cleanTrial(src) {
  const t = cleanLike(src, newTrial());
  /* by: one entry per person, each a set of counts. */
  const by = {};
  if (plain(t.by)) for (const k of Object.keys(t.by)) if (/^\d{1,2}$/.test(k) && plain(t.by[k])) by[k] = cleanLike(t.by[k], { acts: 0, nights: 0, calls: 0 });
  t.by = by;
  t.ledger = Array.isArray(t.ledger) ? t.ledger.filter(plain).map((l) => Object.assign({}, l, { label: typeof l.label === "string" ? l.label : "", amount: typeof l.amount === "number" ? l.amount : 0 })) : [];
  t.log = Array.isArray(t.log) ? t.log.filter((l) => typeof l === "string") : [];
  if (src && plain(src.live)) t.live = cleanLike(src.live, LIVE_DEF());
  return t;
}
