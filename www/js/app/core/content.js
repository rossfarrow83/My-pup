/* Content: everything people read that is not interface wording (lessons, questions, breeds, places, badges...).
   It lives in www/content/<locale>/<name>.json, and every item has a stable id and a review status:
   "draft" | "in_review" | "approved", with "reviewer" and "reviewedAt" (all current content is "draft").

   A module says which content it needs with onContent(name, fn). At start-up loadContent() fetches every file
   asked for, plus strings.json (interface wording) and meta.json (locale details), and then calls each fn with
   that file's data, in the order the modules registered. Items missing from a translation fall back to English
   one by one (matched by id), so a partly translated locale still works.

   The single-file build (scripts/build-single.mjs) puts all English content in window.TR_CONTENT and the brand
   in window.TR_BRAND, so nothing is fetched there. */
import { setBrand } from "./brand.js";
import { FLAGS } from "./flags.js";
import { chooseLocale, moreStrings, noteFallback, setStrings } from "./i18n.js";

const NEEDS = [];
export const CONTENT = {};
export function onContent(name, fn) { NEEDS.push({ name, fn }); }

/* Extra wording files: addStrings("payments") loads content/<locale>/strings-payments.json and merges it into the
   wording, so a workstream keeps its interface wording in its own file (fewer merge conflicts in strings.json). */
const STRING_FILES = [];
export function addStrings(name) { STRING_FILES.push("strings-" + name); }

export const REVIEW_STATUSES = ["draft", "in_review", "approved"];

/* Content filters: addContentFilter(fn, order) runs fn(name, data) on every loaded file, after the wording has loaded
   and before any onContent handler sees it. fn returns the data to use instead, or nothing to keep it as it is.
   Filters run in order (lower first; the same order in the order they were added), not in the order modules happen
   to load, since flag-gated modules load later (main.js). Content review uses this in launch mode (order 10), to keep
   unapproved safety-critical text out of the app before the kitten course swaps its files in (500). */
const FILTERS = [];
export function addContentFilter(fn, order = 500) { FILTERS.push({ fn, order }); FILTERS.sort((a, b) => a.order - b.order); }

/* Regional wording (features/langs/: the usEdition and regionalGerman flags, both off). A flag-gated module may set one
   function, called once every file has loaded and been laid over English, with the files and the locale, before the
   wording is set: it returns (name, data) => data to rewrite each file's text for where the person lives (US spelling,
   Swiss ss), or nothing to leave them as they are. Unset, as shipped, nothing changes. varyText(name, data) applies
   the same to wording loaded later (the simulation's own text). */
let VARIANT = null, vary = null;
export function setTextVariant(fn) { VARIANT = fn; }
export const varyText = (name, data) => tieAll(vary && data ? vary(name, data) : data);

/* Typography, for every wording and content file as it loads (and the simulations' own text, varyText): a one-letter
   prefix stays with its word ("P-plate", "L-Schild", "E-Mail": an invisible word joiner after the hyphen, so a line
   never ends in "P-"; the hyphen itself stays the font's own, which has no non-breaking hyphen), and a number stays
   with its per cent sign ("30 %" in German and Welsh: a no-break space). Ids and addresses are left alone. */
const NO_TIE = new Set(["id", "ids", "lesson", "lessons", "card", "cards", "url", "href", "src", "img", "icon", "type", "kind", "key", "tags", "about", "version", "status", "reviewer", "reviewedAt", "source", "sources", "sk", "skill"]);
const TIE_HYPHEN = /(^|[^\p{L}\p{N}\u2060-])(\p{Lu})-(?=\p{L})/gu, TIE_PERCENT = /([\p{N}}]) %/gu;
export const tie = (s) => String(s).replace(TIE_HYPHEN, "$1$2-\u2060").replace(TIE_PERCENT, "$1\u00A0%");
export function tieAll(d, key) {
  if (typeof d === "string") return NO_TIE.has(key) ? d : tie(d);
  if (Array.isArray(d)) return d.map((x) => tieAll(x, key));
  if (!d || typeof d !== "object") return d;
  const o = {};
  for (const k of Object.keys(d)) o[k] = tieAll(d[k], k);
  return o;
}

/* English inside a German or Welsh page (WCAG 3.1.2): every piece of text a translation does not have yet, and so
   shows in English (overlay below), is noted (core/i18n.js noteFallback), so the screen can mark it lang="en"
   (features/a11y.js). Prose only (words with spaces, or one capitalised word): not codes, ids or the fields above. */
const PROSE = /\p{L}\s+\p{L}|^\p{Lu}\p{Ll}+[.!?…]?$/u;
function noteFallbacks(en, loc, key) {
  if (typeof en === "string") { if (loc == null && !NO_TIE.has(key) && PROSE.test(en)) noteFallback(en); return; }
  if (!en || typeof en !== "object") return;
  if (Array.isArray(en)) {
    const byId = Array.isArray(loc) && en.every((x) => x && typeof x === "object" && "id" in x);
    const ok = Array.isArray(loc) && (byId || loc.length === en.length);
    en.forEach((x, i) => noteFallbacks(x, !ok ? null : byId ? loc.find((y) => y && y.id === x.id) : loc[i], key));
    return;
  }
  const lo = loc && typeof loc === "object" && !Array.isArray(loc) ? loc : null;
  if (isPlural(en) && isPlural(lo)) return;
  for (const k of Object.keys(en)) noteFallbacks(en[k], lo ? lo[k] : null, k);
}

const PLURAL_FORMS = ["zero", "one", "two", "few", "many", "other"];
const isPlural = (o) => !!o && typeof o === "object" && !Array.isArray(o) && typeof o.other === "string" && Object.keys(o).every((k) => PLURAL_FORMS.includes(k));

/* Translation over English, item by item. Arrays of objects with ids merge by id (English order); other values
   are taken from the translation when it has them. */
export function overlay(en, loc) {
  if (loc == null) return en;
  if (Array.isArray(en)) {
    if (!Array.isArray(loc)) return en;
    if (en.every((x) => x && typeof x === "object" && "id" in x)) {
      const byId = new Map(loc.filter((x) => x && typeof x === "object").map((x) => [x.id, x]));
      return en.map((x) => overlay(x, byId.get(x.id)));
    }
    return loc.length === en.length ? loc : en;
  }
  if (en && typeof en === "object") {
    if (!loc || typeof loc !== "object") return en;
    // plural wording ({ one, other }): a language may need other forms (zero, two, few, many), so take it whole
    if (isPlural(en)) return isPlural(loc) ? loc : en;
    const o = {};
    for (const k of Object.keys(en)) o[k] = overlay(en[k], loc[k]);
    return o;
  }
  return typeof loc === typeof en ? loc : en;
}

function savedLocale() {
  try { const d = JSON.parse(localStorage.getItem("trialrun.v1") || "null"); return d && typeof d.locale === "string" ? d.locale : ""; } catch (e) { return ""; }
}

/* The locale the content is loaded in: the saved choice, else the browser's language if offered, else English. */
export const contentLocale = () => chooseLocale(savedLocale(), FLAGS.locales);

/* What has been loaded so far: after the first call, loadContent() loads only the files asked for since (by the
   flag-gated modules that load after the first screen, core/lazy.js), and calls only the new onContent handlers. */
let done = null;
const fetched = new Map();
const getJson = (url) => {
  if (!fetched.has(url)) fetched.set(url, fetch(url, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  return fetched.get(url);
};
const getFile = (loc, name) => {
  const inline = window.TR_CONTENT || null;
  return inline ? Promise.resolve((inline[loc] && inline[loc][name]) || null) : getJson(`content/${loc}/${name}.json`);
};
/* Starts fetching files without waiting: names, or else brand.json and every file asked for so far (main.js, while
   the flag-gated modules load, so the content the modules loaded up front need does not wait for them; core/lazy.js
   and js/app/hints.js, the files those modules will ask for). loadContent() then uses what came. */
export function prefetchContent(names) {
  if (window.TR_CONTENT) return;
  const locale = done ? done.locale : contentLocale();
  if (!names) { if (done) return; getJson("brand.json"); }
  for (const n of new Set(names || ["meta", "strings"].concat(STRING_FILES, NEEDS.map((x) => x.name)))) { getFile("en", n); if (locale !== "en") getFile(locale, n); }
}

export async function loadContent() {
  if (done) return loadMore();
  const inline = window.TR_CONTENT || null;
  const locale = contentLocale();
  const names = [...new Set(["meta", "strings"].concat(STRING_FILES, NEEDS.map((n) => n.name)))];
  const [brand, en, loc] = await Promise.all([
    inline ? Promise.resolve(window.TR_BRAND || null) : getJson("brand.json"),
    Promise.all(names.map((n) => getFile("en", n))),
    locale === "en" ? Promise.resolve([]) : Promise.all(names.map((n) => getFile(locale, n)))
  ]);
  const lost = names.filter((n, i) => !en[i]);
  if (!brand || lost.length) throw new Error("Could not load " + (brand ? "" : "brand.json ") + lost.join(", "));
  names.forEach((n, i) => { CONTENT[n] = overlay(en[i], loc[i]); });
  vary = VARIANT ? VARIANT(CONTENT, loc[0] ? locale : "en") || null : null;
  if (vary) for (const n of names) CONTENT[n] = vary(n, CONTENT[n]);
  for (const n of names) CONTENT[n] = tieAll(CONTENT[n]);
  const enT = en.map((x) => tieAll(x));
  if (loc[0]) names.forEach((n, i) => noteFallbacks(enT[i], loc[i]));
  setBrand(brand);
  const merged = (list) => Object.assign({}, ...["strings"].concat(STRING_FILES).map((n) => list[names.indexOf(n)] || {}));
  setStrings(merged(names.map((n) => CONTENT[n])), merged(enT), Object.assign({ id: loc[0] ? locale : "en" }, CONTENT.meta));
  for (const n of names) for (const { fn } of FILTERS) { const r = fn(n, CONTENT[n]); if (r !== undefined) CONTENT[n] = r; }
  for (const { name, fn } of NEEDS) fn(CONTENT[name]);
  done = { names: new Set(names), needs: NEEDS.length, locale: loc[0] ? locale : "en" };
  return CONTENT;
}

/* The same steps for the files asked for since: laid over English, the regional wording, their wording added to the
   rest (core/i18n.js moreStrings), the content filters, then the new onContent handlers in the order they were added
   (a file loaded already is handed over as it is). */
async function loadMore() {
  const names = [...new Set(STRING_FILES.concat(NEEDS.map((n) => n.name)))].filter((n) => !done.names.has(n));
  const locale = done.locale;
  const [en, loc] = await Promise.all([
    Promise.all(names.map((n) => getFile("en", n))),
    locale === "en" ? Promise.resolve([]) : Promise.all(names.map((n) => getFile(locale, n)))
  ]);
  const lost = names.filter((n, i) => !en[i]);
  if (lost.length) throw new Error("Could not load " + lost.join(", "));
  names.forEach((n, i) => { CONTENT[n] = overlay(en[i], loc[i]); if (vary) CONTENT[n] = vary(n, CONTENT[n]); CONTENT[n] = tieAll(CONTENT[n]); done.names.add(n); });
  const enT = en.map((x) => tieAll(x));
  if (locale !== "en") names.forEach((n, i) => noteFallbacks(enT[i], loc[i]));
  /* (also with no new wording file: the whenStrings functions of modules loaded since, the course's screens', run) */
  const words = names.filter((n) => STRING_FILES.includes(n));
  moreStrings(Object.assign({}, ...words.map((n) => CONTENT[n])), Object.assign({}, ...words.map((n) => enT[names.indexOf(n)])));
  for (const n of names) for (const { fn } of FILTERS) { const r = fn(n, CONTENT[n]); if (r !== undefined) CONTENT[n] = r; }
  const fresh = NEEDS.slice(done.needs); done.needs = NEEDS.length;
  for (const { name, fn } of fresh) fn(CONTENT[name]);
  return CONTENT;
}

/* Deep copies of content items without the review fields, for code that keeps the old shapes. */
const REVIEW_FIELDS = ["status", "reviewer", "reviewedAt"];
export function plain(item) {
  if (Array.isArray(item)) return item.map(plain);
  if (!item || typeof item !== "object") return item;
  const o = {};
  for (const k of Object.keys(item)) if (!REVIEW_FIELDS.includes(k)) o[k] = plain(item[k]);
  return o;
}
