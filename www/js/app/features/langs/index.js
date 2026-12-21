/* Regional editions (usEdition and regionalGerman flags, both off; docs/i18n/us-edition.md, docs/i18n/regional-german.md).
   Loaded only with one of the flags on. Then:
   - German in an Austrian place or a Swiss canton (regionalGerman): the German wording and content with the Austrian or
     Swiss conventions in regional-german.json (Swiss ss for ß and «…» quotes; Jänner), plus any wording keys a native
     speaker has replaced for that variant. Numbers, dates and money already follow the place (core/i18n.js setPlace).
   - English in the United States (usEdition): US spelling from the reviewed list in us-edition.json (whole words, names
     kept), US units beside metric figures, M/D dates through Intl en-US, the United States place's extra rules (all
     "To check", with their sources), and a pass price only from a USD market in prices.json (none today: no price).
   The variant is picked when the content loads, from the saved language and place; a place changed later in Settings
   offers a reload (its formats change at once). Nothing else changes: other languages and places are as before. */
import { CONTENT, addStrings, onContent, setTextVariant } from "../../core/content.js";
import { FLAGS } from "../../core/flags.js";
import { addRegion, t } from "../../core/i18n.js";
import { registerAction, registerRegional } from "../../core/registry.js";
import { S, save } from "../../core/state.js";
import { esc, reloadFocused } from "../../core/ui.js";
import { mapText, stringOverrides, textRules, variantFor } from "./text.js";

const us = FLAGS.usEdition === true, de = FLAGS.regionalGerman === true;
addStrings("langs");

/* The variant this page load uses ("" for none), and the files it came from. */
export let loadedVariant = "";
export let loadedLocale = "en";
const DATA = { us: null, de: null };
if (us) onContent("us-edition", (c) => { DATA.us = c; });
if (de) onContent("regional-german", (c) => { DATA.de = c; });

const savedPlace = () => { try { const d = JSON.parse(localStorage.getItem("trialrun.v1") || "null"); return d && typeof d.nation === "string" ? d.nation : ""; } catch (e) { return ""; } };
const variants = () => ((CONTENT["regional-german"] || DATA.de || {}).variants || []);
export const wantedVariant = (place, locale = loadedLocale) => variantFor({ locale, place, flags: FLAGS, places: variants() });

setTextVariant((files, locale) => {
  loadedLocale = locale;
  const v = variantFor({ locale, place: savedPlace(), flags: FLAGS, places: (files["regional-german"] || {}).variants || [] });
  loadedVariant = v;
  if (!v) return null;
  const rules = textRules(v, { us: files["us-edition"], de: files["regional-german"] });
  const over = stringOverrides(v, { de: files["regional-german"] });
  return (name, data) => {
    if (!data || name === "regional-german") return data;
    let out = mapText(name, data, rules);
    /* wording keys replaced outright for this variant (each written by a native speaker) */
    if (name === "strings") out = Object.assign({}, out, over);
    return out;
  };
});

/* US formats: M/D dates and US number grouping for English in the United States. The currency stays the app's own: its
   illustrative amounts are UK figures, never converted. */
if (us) addRegion("en", "US", { intl: "en-US" });

/* Prices: in the US edition, the United States sees a price only from a market in US dollars that lists it. */
if (us) registerRegional({ market: (place, markets) => (place === "us" ? (markets || []).find((m) => m.currency === "USD" && (m.places || []).includes("us")) || null : undefined) });

/* The US edition's extra rules for the United States, after the place's own: "To check", each with its sources. */
function moreRules(J) {
  if (!us || J.id !== "us") return "";
  const c = CONTENT["us-edition"];
  const list = (c && c.items) || [];
  if (!list.length) return "";
  const src = (s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(t("langs.source", { title: s.title }))}<span class="sr-only"> ${t("langs.new_tab")}</span></a>`;
  return `<h4 class="small">${t("langs.more_rules")}</h4><ul class="rules" id="langs-us-rules">${list.map((r) => `<li><span class="chip ${r.checked ? "good" : ""}">${r.checked ? t("places.checked") : t("places.to_check")}</span> ${esc(r.text)}${(r.sources || []).length ? `<br><span class="small">${r.sources.map(src).join("<br>")}</span>` : ""}</li>`).join("")}</ul>`;
}

/* Under the place's rules: which variant is in use, or a reload when the place chosen now wants another one. */
function variantNote(J) {
  const want = wantedVariant(J.id);
  if (want !== loadedVariant) return `<div class="alert info" id="langs-reload"><p role="status">${t("langs.reload_note")}</p><button class="btn ghost" data-act="langsreload">${t("langs.reload")}</button></div>`;
  return loadedVariant ? `<p class="small" id="langs-in-use">${t("langs.in_use", { variant: t("langs.variant." + loadedVariant) })}</p>` : "";
}

registerRegional({ placeHtml: (J) => moreRules(J) + variantNote(J) });
registerAction("langsreload", () => { save(); reloadFocused(); });

/* For the tests and the console. */
export const langsState = () => ({ variant: loadedVariant, locale: loadedLocale, place: S && S.nation });
