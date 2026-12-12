/* Regional wording, without the app: which variant a page load uses, and the reviewed rules that turn German into its
   Austrian or Swiss form and British English into US English. Pure (no imports, no browser globals), so the Node side
   of tests/langs.js and scripts can use it too. The data (word lists, conventions, units) is content:
   content/<locale>/us-edition.json and content/<locale>/regional-german.json. docs/i18n/us-edition.md and
   docs/i18n/regional-german.md say what each rule does and who checks it.

   Nothing here guesses. A word is changed only when it is on a reviewed list, matched as a whole word with its case kept
   (colour -> color, Colour -> Color), never by a pattern; phrases on the keep list (names of organisations, titles of
   books) are left as they are. Numbers get a US unit beside them only for the units listed, with the metric figure
   kept first. */

export const VARIANTS = ["de-AT", "de-CH", "en-US"];

/* Which variant this page load uses: German in an Austrian place or a Swiss canton (regionalGerman flag), English in the
   United States (usEdition flag). "" means none: everything stays as it is. */
export function variantFor({ locale, place, flags, places }) {
  const f = flags || {}, p = String(place || "");
  if (locale === "de" && f.regionalGerman === true) {
    for (const v of places || []) if (v && Array.isArray(v.places) && v.places.includes(p) && /^de-/.test(v.id)) return v.id;
    return "";
  }
  if (locale === "en" && f.usEdition === true && p === "us") return "en-US";
  return "";
}

/* Keys that never hold reader-facing text (ids, enums, links, review fields, the rules' own data), and values that look
   like identifiers. Everything else in a content file is text. Wording files (strings*.json) are all text. */
export const NOT_TEXT = new Set(["id", "type", "version", "about", "status", "reviewer", "reviewedAt", "sources", "url", "href", "src", "image",
  "pic", "icon", "card", "skill", "kind", "tag", "tags", "lesson", "block", "answer", "nation", "places", "variant", "uk", "us", "metric",
  "from", "to", "apply", "intl", "currency", "category", "f", "mood", "pose", "coat", "ear", "size", "good", "safe", "flag", "patch",
  "sourceIds", "hz", "checked", "first", "points", "stopWhen", "otherNudges", "factor", "offset", "round", "check"]);
/* Objects under these keys are kept whole (the titles of cited sources stay as published). Under any other key in
   NOT_TEXT only plain values are kept: an object there (the simulation's "card", say) still holds text. */
const KEEP_WHOLE = new Set(["sources"]);
const ID_RX = /^[a-z0-9][a-z0-9_.:/-]*$/;
export const isWording = (name) => /^strings(-[\w-]+)?$/.test(name);

/* A copy of data with every text value passed through fn (arrays and objects are copied; numbers and the rest kept). */
export function mapText(name, data, fn) {
  const all = isWording(name);
  const walk = (v, k) => {
    if (typeof v === "string") return !all && (NOT_TEXT.has(k) || ID_RX.test(v)) ? v : fn(v);
    if (Array.isArray(v)) return v.map((x) => walk(x, k));
    if (v && typeof v === "object") { if (!all && KEEP_WHOLE.has(k)) return v; const o = {}; for (const kk of Object.keys(v)) o[kk] = walk(v[kk], kk); return o; }
    return v;
  };
  return walk(data, "");
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LETTER = "\\p{L}\\p{N}";
/* Keeps the case of the word it replaces: colour -> color, Colour -> Color, COLOUR -> COLOR. */
function keepCase(found, to) {
  if (found === found.toUpperCase() && found !== found.toLowerCase()) return to.toUpperCase();
  if (found[0] === found[0].toUpperCase()) return to[0].toUpperCase() + to.slice(1);
  return to;
}

/* Replaces each listed word ({ from: to }, lower case), as a whole word, in any case. Phrases in keep are left alone. */
export function wordMapper(pairs, keep = []) {
  const map = new Map(Object.entries(pairs || {}).map(([a, b]) => [a.toLowerCase(), b]));
  if (!map.size) return (s) => s;
  const words = [...map.keys()].sort((a, b) => b.length - a.length).map(esc).join("|");
  const rx = new RegExp(`(?<![${LETTER}])(?:${words})(?![${LETTER}])`, "giu");
  const kept = (keep || []).filter(Boolean).sort((a, b) => b.length - a.length);
  /* also never inside a {placeholder} or an HTML tag */
  const krx = new RegExp(`\\{\\w+\\}|<[^>]*>${kept.length ? `|(?<![${LETTER}])(?:${kept.map(esc).join("|")})(?![${LETTER}])` : ""}`, "gu");
  const swap = (s) => s.replace(rx, (m) => keepCase(m, map.get(m.toLowerCase())));
  return (s) => {
    let out = "", at = 0;
    for (const m of s.matchAll(krx)) { out += swap(s.slice(at, m.index)) + m[0]; at = m.index + m[0].length; }
    return out + swap(s.slice(at));
  };
}

/* "20 kg" -> "20 kg (44 lb)", "5 to 10 kg" -> "5 to 10 kg (11 to 22 lb)", "25°C" -> "25°C (77°F)", for the units listed
   ({ metric, us, factor, offset, round }). A figure that already has a bracket after it is left alone. */
export function unitMapper(units) {
  const list = (units || []).filter((u) => u && u.metric && u.us && typeof u.factor === "number");
  if (!list.length) return (s) => s;
  const by = new Map(list.map((u) => [u.metric, u]));
  const names = list.map((u) => esc(u.metric)).sort((a, b) => b.length - a.length).join("|");
  const num = "\\d+(?:[.,]\\d+)?";
  const rx = new RegExp(`(${num})(?:(\\s?(?:–|-|to)\\s?)(${num}))?(\\s?)(${names})(?![${LETTER}])(?!\\s?\\()`, "gu");
  const conv = (u, n) => { const v = Number(String(n).replace(",", ".")) * u.factor + (u.offset || 0); const r = Math.pow(10, u.round || 0); return String(Math.round(v * r) / r); };
  return (s) => s.replace(rx, (m, a, dash, b, sp, unit) => {
    const u = by.get(unit);
    return `${m} (${conv(u, a)}${b ? dash + conv(u, b) : ""}${sp}${u.us})`;
  });
}

/* Swiss standard German writes ss for ß (and SS for the capital ẞ). */
export const eszett = (s) => s.replace(/ß/g, "ss").replace(/ẞ/g, "SS");
/* Swiss quotation marks: „…“ -> «…» and ‚…‘ -> ‹…›, only as pairs, so English quotes in a fallback are never touched. */
export function swissQuotes(s) {
  for (let i = 0, prev = null; i < 4 && prev !== s; i++) { prev = s; s = s.replace(/„([^„“”"]*)“/g, "«$1»").replace(/‚([^‚‘’']*)‘/g, "‹$1›"); }   /* inner pairs first */
  return s;
}

/* The text function for a variant from its data, applying only the rules marked apply: true.
   us: the content of us-edition.json; de: the content of regional-german.json. */
export function textRules(variant, { us, de } = {}) {
  const fns = [];
  if (variant === "en-US" && us) {
    const on = (l) => (Array.isArray(l) ? l : []).filter((x) => x && x.apply !== false);
    const pairs = {}; for (const w of on(us.spelling)) if (w.uk && w.us) pairs[w.uk] = w.us;
    fns.push(wordMapper(pairs, on(us.keep).map((k) => k.text)));
    fns.push(unitMapper(on(us.units)));
  }
  if ((variant === "de-AT" || variant === "de-CH") && de) {
    for (const c of (de.items || []).filter((x) => x && x.variant === variant && x.apply === true)) {
      if (c.kind === "eszett") fns.push(eszett);
      else if (c.kind === "quotes") fns.push(swissQuotes);
      else if (c.kind === "word" && c.from && c.to) fns.push(wordMapper({ [c.from]: c.to }));
    }
  }
  return (s) => fns.reduce((x, fn) => fn(x), s);
}

/* The wording keys a variant replaces outright (regional-german.json variants[].strings), on top of the rules. */
export function stringOverrides(variant, { de } = {}) {
  const v = ((de && de.variants) || []).find((x) => x && x.id === variant);
  return (v && v.strings && typeof v.strings === "object") ? v.strings : {};
}
