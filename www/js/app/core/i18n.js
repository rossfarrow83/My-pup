/* Locale, interface wording and formatting.
   t(key, vars) returns the wording for key in the current locale, falling back to English, with {name}
   placeholders filled from vars ({brand} is always the product name). The wording lives in
   www/content/<locale>/strings.json; keys are grouped by the module that uses them (road.*, me.*, ...).
   The result is inserted as HTML, as the wording was before: keep markup out of translations except the simple
   tags the English already has (<b>, <i>, <br>), and never use a double quote in wording used inside an attribute.
   Numbers, money and dates go through Intl with the locale's own conventions (content/<locale>/meta.json). */
import { BRAND } from "./brand.js";

let strings = {}, english = {};
const missing = new Set();
export const LOCALE = { id: "en", intl: "en-GB", currency: "GBP", name: "English" };

const whenSet = [];
/* For wording kept in module-level constants (tab names, speed labels...): fn runs once the wording has loaded,
   and again if it is ever reloaded. Wording used inside functions needs nothing: just call t(). */
export function whenStrings(fn) { whenSet.push(fn); }

export function setStrings(current, en, meta) {
  english = en || {};
  strings = current || english;
  Object.assign(LOCALE, meta || {});
  for (const fn of whenSet) fn();
}

/* Fills {name} placeholders. Unknown placeholders are left as they are. */
export function fill(text, vars) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : k === "brand" ? BRAND.name : m));
}

export function t(key, vars) {
  let s = strings[key];
  if (s == null) s = english[key];
  if (s == null) { if (!missing.has(key)) { missing.add(key); console.warn("Missing wording: " + key); } return key; }
  return s.indexOf("{") < 0 ? s : fill(s, vars);
}
export const hasT = (key) => key in strings || key in english;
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
/* Money with two decimals and no thousands separator, as the app has always shown it: £1234.50. */
export const formatMoney = (n) => new Intl.NumberFormat(LOCALE.intl, { style: "currency", currency: LOCALE.currency, minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }).format(Math.round(n * 100) / 100);
/* Whole amounts with thousands separators: £6,200. */
export const formatAmount = (n) => new Intl.NumberFormat(LOCALE.intl, { style: "currency", currency: LOCALE.currency, minimumFractionDigits: 0, maximumFractionDigits: 3 }).format(n);
export const formatDate = (ms, opts) => new Date(ms).toLocaleDateString(LOCALE.intl, opts);
export const formatDateTime = (ms, opts) => new Date(ms).toLocaleString(LOCALE.intl, opts);
