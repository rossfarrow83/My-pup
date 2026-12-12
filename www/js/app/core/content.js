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
import { chooseLocale, setStrings } from "./i18n.js";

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
export const varyText = (name, data) => (vary && data ? vary(name, data) : data);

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

export async function loadContent() {
  const inline = window.TR_CONTENT || null;
  const locale = contentLocale();
  const getJson = (url) => fetch(url, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const get = (loc, name) => (inline ? Promise.resolve((inline[loc] && inline[loc][name]) || null) : getJson(`content/${loc}/${name}.json`));
  const names = [...new Set(["meta", "strings"].concat(STRING_FILES, NEEDS.map((n) => n.name)))];
  const [brand, en, loc] = await Promise.all([
    inline ? Promise.resolve(window.TR_BRAND || null) : getJson("brand.json"),
    Promise.all(names.map((n) => get("en", n))),
    locale === "en" ? Promise.resolve([]) : Promise.all(names.map((n) => get(locale, n)))
  ]);
  const lost = names.filter((n, i) => !en[i]);
  if (!brand || lost.length) throw new Error("Could not load " + (brand ? "" : "brand.json ") + lost.join(", "));
  names.forEach((n, i) => { CONTENT[n] = overlay(en[i], loc[i]); });
  vary = VARIANT ? VARIANT(CONTENT, loc[0] ? locale : "en") || null : null;
  if (vary) for (const n of names) CONTENT[n] = vary(n, CONTENT[n]);
  setBrand(brand);
  const merged = (list) => Object.assign({}, ...["strings"].concat(STRING_FILES).map((n) => list[names.indexOf(n)] || {}));
  setStrings(merged(names.map((n) => CONTENT[n])), merged(en), Object.assign({ id: loc[0] ? locale : "en" }, CONTENT.meta));
  for (const n of names) for (const { fn } of FILTERS) { const r = fn(n, CONTENT[n]); if (r !== undefined) CONTENT[n] = r; }
  for (const { name, fn } of NEEDS) fn(CONTENT[name]);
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
