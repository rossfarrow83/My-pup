/* Locale, interface wording and formatting.
   t(key, vars) returns the wording for key in the current locale, falling back to English (then to MISSING, never
   the key), with {name} placeholders filled from vars ({brand} is always the product name). The wording lives in
   www/content/<locale>/strings.json; keys are grouped by the module that uses them (road.*, me.*, ...).
   The result is inserted as HTML, as the wording was before: keep markup out of translations except the simple
   tags the English already has (<b>, <i>, <br>), and never use a double quote in wording used inside an attribute.
   Numbers, money and dates go through Intl with the locale's own conventions (content/<locale>/meta.json).

   Plurals: a key whose value is an object ({ "one": "...", "other": "..." }, plus "zero", "two", "few" or "many"
   where a language needs them) picks its form with Intl.PluralRules from vars.count, so each language can say
   "1 stop" and "3 stops" its own way. Write the number in the text as {count}. Missing forms fall back to "other".

   Never build a sentence from pieces: give each sentence its own key, with placeholders only for names, numbers
   and dates, so translations can put the words in their own order. */
import { BRAND } from "./brand.js";

/* Text that leaves the app. The content loader (core/content.js tie) puts an invisible word joiner (U+2060) after the
   hyphen of a one-letter prefix ("P-plate", "E-Mail") and a no-break space before a per cent sign ("30 %"), for
   line breaking on screen. Neither belongs in text that goes anywhere else: the clipboard, a share sheet, a calendar
   file, a download, an email link, a Worker or the database (where "E-Mail" with a joiner would not match "E-Mail"
   and a spreadsheet would not read "30 %" as a number). plainText(s) takes them out again; plainJson(v) is
   JSON.stringify(v) with the same done to every string in it (U+2060 and U+00A0 are never escaped by JSON, so this
   is safe on the JSON text). Every such exit goes through one of these (tests/plain-text.test.mjs looks for exits
   that do not). The classic scripts (js/cloud.js for every Supabase request, js/ask.js) use window.TRPlainText,
   set here: the joiners only exist on pages that load this module, as core/content.js does. */
const JOINER = /⁠/g, NBSP_PERCENT = / %/g;
export const plainText = (s) => (s == null ? "" : String(s)).replace(JOINER, "").replace(NBSP_PERCENT, " %");
export const plainJson = (v, space) => { const s = JSON.stringify(v, null, space); return s === undefined ? s : plainText(s); };
try { globalThis.TRPlainText = plainText; } catch (e) { /* no global object to set it on */ }

let strings = {}, english = {};
const missing = new Set();
export const LOCALE = { id: "en", intl: "en-GB", currency: "GBP", name: "English" };
/* The locale's own settings from meta.json, before any regional variant (setPlace) is applied. */
const BASE = { intl: "en-GB", currency: "GBP" };

const whenSet = [];
/* For wording kept in module-level constants (tab names, speed labels...): fn runs once the wording has loaded,
   and again if it is ever reloaded. Wording used inside functions needs nothing: just call t(). */
export function whenStrings(fn) { whenSet.push(fn); }
const overlays = [];
/* For a course that rewrites all the wording (features/cats/course.js, features/rescue/track.js): fn(map) returns the
   map rewritten, and is applied to wording files loaded later too (moreStrings). */
export function overlayStrings(fn) { overlays.push(fn); }

export function setStrings(current, en, meta) {
  english = en || {};
  strings = current || english;
  Object.assign(LOCALE, meta || {});
  BASE.intl = LOCALE.intl; BASE.currency = LOCALE.currency;
  setLang(LOCALE.id);
  for (const fn of whenSet) fn();
  whenRan = whenSet.length;
}
let whenRan = 0;
/* Wording files loaded later (core/content.js, for the modules that load after the first screen): added to the rest,
   then the whenStrings functions added since run (with no new file too). */
export function moreStrings(current, en) {
  Object.assign(english, en || {});
  if (strings !== english) Object.assign(strings, current || {});
  /* A course that rewrote the wording into one map (setStrings(map, map): the kitten course, the rescue track) gets
     the new wording in the person's language, rewritten the same way (overlayStrings), not the English. */
  else Object.assign(strings, overlays.reduce((m, fn) => fn(m) || m, Object.assign({}, current || {})));
  for (const fn of whenSet.slice(whenRan)) fn();
  whenRan = whenSet.length;
}

/* The page's lang attribute follows the locale (and its regional variant), so screen readers and hyphenation use
   the right language. */
function setLang(lang) { try { if (document.documentElement.lang !== lang) document.documentElement.lang = lang; } catch (e) { /* no document */ } }

/* Regional variants: the same wording, with numbers, dates and money in the conventions of the country the person
   lives in (Where you live in Settings). German-speaking places in Austria use de-AT; Swiss cantons use de-CH and
   Swiss francs. English is never changed. Wording differences (Swiss ss for ß, Austrian words) are not handled
   here: see docs/i18n/glossary-de.md. */
const REGIONS = {
  de: { AT: { intl: "de-AT" }, CH: { intl: "de-CH", currency: "CHF" } },
};
export const countryOf = (place) => (place === "at" ? "AT" : place === "us" ? "US" : /^ch-/.test(place || "") ? "CH" : /^de-/.test(place || "") ? "DE" : "");
/* A regional variant added by a flag-gated module (features/langs/: en-US for the United States with the usEdition
   flag). Without one, a place keeps the locale's own conventions, as before. */
export function addRegion(lang, country, r) { (REGIONS[lang] = REGIONS[lang] || {})[country] = r; }
export function setPlace(place) {
  const r = (REGIONS[LOCALE.id] || {})[countryOf(place)] || null;
  LOCALE.intl = (r && r.intl) || BASE.intl;
  LOCALE.currency = (r && r.currency) || BASE.currency;
  setLang(r && r.intl ? r.intl : LOCALE.id);
}

/* The plural form of an object value for vars.count, with the current locale's rules. */
const rules = {};
function pluralOf(forms, vars) {
  const n = vars && vars.count != null ? Number(vars.count) : NaN;
  let cat = "other";
  if (Number.isFinite(n)) { try { cat = (rules[LOCALE.intl] = rules[LOCALE.intl] || new Intl.PluralRules(LOCALE.intl)).select(n); } catch (e) { cat = n === 1 ? "one" : "other"; } }
  const s = forms[cat] != null ? forms[cat] : forms.other;
  return s == null ? "" : String(s);
}

/* Fills {name} placeholders. Unknown placeholders are left as they are. */
export function fill(text, vars) {
  const out = String(text).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : k === "brand" ? BRAND.name : m));
  if (ENGLISH_SHOWN.size && out !== text && ENGLISH_SHOWN.has(String(text).trim())) noteFallback(out);
  return out;
}

/* Wording missing in the locale and in English shows this, never the key (an internal name on screen), and never
   nothing (a button or heading keeps a visible name). On a development or test server (localhost) each missing key
   is also logged once as a console warning, which the browser suites fail on. */
export const MISSING = "…";
const devServer = () => {
  try { return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (e) { return false; }
};
/* English shown in a German or Welsh page because the translation has no text for it yet (core/content.js notes each
   such string as it loads), as it appears on screen: features/a11y.js marks it lang="en" (WCAG 3.1.2). Wording with
   placeholders is noted again filled in, each time t() fills it. */
export const ENGLISH_SHOWN = new Set();
export function noteFallback(s) {
  if (typeof s !== "string" || !s.trim()) return;
  ENGLISH_SHOWN.add(s.trim());
  if (/[<\n]/.test(s)) for (const x of s.split(/<[^>]*>|\n/)) if (/\p{L}{2}/u.test(x)) ENGLISH_SHOWN.add(x.trim());
}
export function t(key, vars) {
  let s = strings[key], en = false;
  if (s == null) { s = english[key]; en = s != null && LOCALE.id !== "en"; }
  if (s == null) { if (!missing.has(key)) { missing.add(key); if (devServer()) console.warn("Missing wording: " + key); } return MISSING; }
  if (typeof s === "object") s = pluralOf(s, vars);
  const out = s.indexOf("{") < 0 ? s : fill(s, vars);
  if (en) noteFallback(out);
  return out;
}
/* A label (a level, a part of the day, a moment) used in the middle of a sentence: English lowercases it
   ("Toilet: silver."), German keeps its capital because those labels are nouns. Set by midSentenceLowercase in
   content/<locale>/meta.json. */
export const midSentence = (s) => (LOCALE.midSentenceLowercase === false ? String(s) : String(s).toLowerCase());
export const hasT = (key) => key in strings || key in english;
/* Data that is only in English (the official links on Local, partners: www/data/*.json) shown in a German or Welsh
   page: langEn() is the attribute to put on the element that holds it, inEnglish(html) wraps it (WCAG 3.1.2). */
export const langEn = () => (LOCALE.id === "en" ? "" : ' lang="en"');
export const inEnglish = (html) => (LOCALE.id === "en" || !html ? html : `<span lang="en">${html}</span>`);
/* For the classic scripts (js/ask.js, js/cloud.js), which are not modules: they use this when it is there. */
window.TRI18n = { t, has: hasT };

/* The locale to load: the saved choice, else the browser's language if we have it, else English. */
export function chooseLocale(saved, available) {
  if (saved && available.includes(saved)) return saved;
  const langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ""]).map((l) => String(l).toLowerCase());
  for (const l of langs) { if (available.includes(l)) return l; const base = l.split("-")[0]; if (available.includes(base)) return base; }
  return "en";
}

export const formatNumber = (n, opts) => new Intl.NumberFormat(LOCALE.intl, opts).format(n);
/* Money with two decimals: £1234.50, 1.234,50 €, CHF 1’234.50. English keeps no thousands separator, as the app
   has always shown it; other locales group thousands as their readers expect. */
export const formatMoney = (n) => new Intl.NumberFormat(LOCALE.intl, { style: "currency", currency: LOCALE.currency, minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: LOCALE.id !== "en" }).format(Math.round(n * 100) / 100 + 0);
/* Whole amounts with thousands separators: £6,200. */
export const formatAmount = (n) => new Intl.NumberFormat(LOCALE.intl, { style: "currency", currency: LOCALE.currency, minimumFractionDigits: 0, maximumFractionDigits: 3 }).format(n);
export const formatDate = (ms, opts) => new Date(ms).toLocaleDateString(LOCALE.intl, opts);
export const formatDateTime = (ms, opts) => new Date(ms).toLocaleString(LOCALE.intl, opts);
