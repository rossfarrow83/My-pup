/* Experiment points: the only places an experiment (A/B test; docs/experiments.md) can change anything.

   A point is declared in code with every variant it can show, shipped in the app:
     const P = experimentPoint("onboarding.intro", { control: "", b: "intro_b" }, { about: "...", courses: ["puppy"] });
   and read where it is drawn with P.value(), which gives the control's value unless an experiment that is running
   has put this person in another variant. The remote switches file (www/flags.json) can only say which of these
   variants to show and to whom: it can never bring text, HTML, an address or a number into the app, because a
   variant's value always comes from here.

   Without the experiments flag (and its engine, features/experiments/index.js) nothing registers a chooser, so every
   point shows its control: the app is exactly as before.

   Some things may never be tested, whatever a definition says (docs/experiments.md, "What may never be tested"): the
   theory test and its pass marks, the certificate, safety and health content, consent and privacy wording, and the
   prices actually charged. A point whose id starts with one of DENIED_PREFIXES, or has one of DENIED_WORDS as a part
   (split at "." "_" and "-"), is refused: it is not registered, always shows its control, and logs an error that the
   tests catch. tests/experiments.test.mjs checks the list.

   This module imports nothing and touches no browser object at load, so the admin console and the Node tests import it. */

export const DENIED_PREFIXES = ["test.", "theory.", "hazards.", "reading.", "marking.", "passmark.", "certificate.", "cert.", "safety.", "health.", "vet.",
  "emergency.", "medical.", "price.", "prices.", "pricing.", "checkout.", "purchase.", "consent.", "privacy.", "legal.", "terms."];
export const DENIED_WORDS = ["test", "theory", "exam", "passmark", "mark", "marks", "score", "certificate", "cert", "safety", "safe", "health", "vet", "medical",
  "emergency", "price", "prices", "pricing", "amount", "charge", "cost", "consent", "privacy", "legal"];

const POINT_ID = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9_]*){1,3}$/;
const VARIANT_ID = /^[a-z][a-z0-9_]{0,15}$/;
const COURSES = ["puppy", "kitten", "rescue"];
const own = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);

/* Why a point id may not be used ("" when it may). */
export function deniedPoint(id) {
  const s = String(id || "").toLowerCase();
  const pre = DENIED_PREFIXES.find((p) => s.startsWith(p));
  if (pre) return "denied_prefix:" + pre;
  const word = s.split(/[._-]+/).find((w) => DENIED_WORDS.includes(w));
  return word ? "denied_word:" + word : "";
}

/* The registered points: { id: { id, variants: [names], about, courses } }. */
export const POINTS = {};
let chooser = null;
/* The engine (features/experiments/index.js) sets this: fn(pointId) -> a variant name, or null for the control. */
export function setExperimentChooser(fn) { chooser = typeof fn === "function" ? fn : null; }

/* Declares a point. variants: { control: value, b: value, ... } (2 to 4, control first); the values are anything the
   code needs (a wording key's ending, a layout name). opts: { about: what it changes, in words; courses: the courses
   it can be tested in (puppy, kitten, rescue), when its variants only suit some }. Returns { id, variants, value() }. */
export function experimentPoint(id, variants, opts = {}) {
  const names = variants && typeof variants === "object" ? Object.keys(variants) : [];
  const courses = Array.isArray(opts.courses) ? opts.courses.filter((c) => COURSES.includes(c)) : null;
  const problem = !POINT_ID.test(String(id)) ? "bad_id" : deniedPoint(id) || (!own(variants, "control") ? "no_control"
    : names.length < 2 || names.length > 4 || !names.every((n) => VARIANT_ID.test(n)) ? "bad_variants" : own(POINTS, id) ? "duplicate" : "");
  const value = () => {
    if (problem || !chooser) return variants.control;
    let v = null;
    try { v = chooser(id); } catch (e) { v = null; }   // an experiment must never break the screen
    return typeof v === "string" && own(variants, v) ? variants[v] : variants.control;
  };
  const point = Object.freeze({ id, variants: Object.freeze(names), about: String(opts.about || ""), courses: courses && courses.length ? Object.freeze(courses) : null, value });
  if (problem) { if (typeof console !== "undefined") console.error("Pawprentice: experiment point " + id + " refused (" + problem + "); it always shows its control"); }
  else POINTS[id] = point;
  return point;
}
