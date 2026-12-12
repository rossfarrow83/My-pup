/* "Puppy's here" companion: wording and pieces shared by its screens (companion flag; docs/companion.md).
   Wording is in strings-companion.json. Words that differ for a kitten are pairs, companion.s.<key>_dog and
   companion.s.<key>_cat, picked by the record's species (or, before there is a record, the course's: cats flag). */
import { addStrings, onContent, plain } from "../../core/content.js";
import { formatDate, formatNumber, t } from "../../core/i18n.js";
import { S } from "../../core/state.js";
import { esc } from "../../core/ui.js";
import { catMode } from "../cats/species.js";
import { D } from "./store.js";

addStrings("companion");
/* The plan and checklist (content/<locale>/companion.json): { dog: { plan, social }, cat: { plan, social } }. */
export const PLAN = { dog: { weeks: [], groups: [] }, cat: { weeks: [], groups: [] } };
/* Launch mode (features/review-mode.js) puts a "being checked" placeholder in each unapproved checklist item's text;
   a plan week has no field it knows, so an unapproved week is held back here the same way. */
const launch = !!(window.TR_CONFIG && window.TR_CONFIG.launchMode === true);
const held = (w) => Object.assign(plain(w), { title: t("review.launch.being_checked"), focus: "", tries: [] });
onContent("companion", (c) => {
  for (const it of c.items || []) {
    const sp = it.species === "cat" ? "cat" : "dog";
    if (Array.isArray(it.weeks)) PLAN[sp].weeks = it.weeks.map((w) => (launch && w.status !== "approved" ? held(w) : plain(w)));
    if (Array.isArray(it.groups)) PLAN[sp].groups = it.groups.map((g) => Object.assign(plain(g), { items: (g.items || []).map(plain) }));
  }
});

export const sp = () => (D.pet ? D.pet.species : catMode ? "cat" : "dog");
/* Species wording: ts("your_pet") is companion.s.your_pet_dog or _cat. */
export const ts = (k, vars) => t("companion.s." + k + "_" + sp(), vars);
export const petName = () => (D.pet && D.pet.name) || ts("your_pet");
export const nm = () => esc(petName());
export const fmtDay = (ms) => formatDate(ms, { weekday: "short", day: "numeric", month: "short" });
export const fmtDate = (ms) => formatDate(ms, { day: "numeric", month: "long", year: "numeric" });
export const kg = (n) => formatNumber(n, { minimumFractionDigits: 1, maximumFractionDigits: 2 });
export const dur = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return t("companion.dur", { h: Math.floor(m / 60), m: m % 60 }); };

/* The six screens, as a row of links at the top of each. */
const NAV = [["companion", "today"], ["companion-plan", "plan"], ["companion-social", "social"],
  ["companion-logs", "logs"], ["companion-dates", "dates"], ["companion-summary", "summary"]];
export function navHtml() {
  return `<nav class="cmp-nav" aria-label="${t("companion.nav.label", { name: nm() })}">${NAV.map(([v, k]) => `<button class="btn ghost" data-go="${v}"${S.view === v ? ' aria-current="page"' : ""}>${t("companion.nav." + k)}</button>`).join("")}</nav>`;
}
/* Health: the app keeps records only. Shown on every screen with logs, and in the vet summary. */
export const vetNoteHtml = () => `<p class="note cmp-vet">${t("companion.vet_note", { name: nm() })}</p>`;
/* Content not checked yet (every plan and checklist item is a draft for the vet and behaviourist). */
export const draftHtml = () => `<p class="chip warn cmp-draft">${t("companion.draft")}</p>`;

/* One entry in plain words, for lists and the vet summary. */
export function describeEntry(e) {
  const d = e.data;
  switch (e.kind) {
    case "toilet": return t("companion.e.toilet." + d.what + "_" + d.place);
    case "sleep": return d.type === "waking" ? t("companion.e.sleep_waking") : d.end == null ? t("companion.e.sleep_open") : d.type === "night" ? t("companion.e.sleep_night", { dur: dur(d.end - e.at) }) : t("companion.e.sleep_nap", { dur: dur(d.end - e.at) });
    case "meal": return t("companion.e.meal." + d.ate);
    case "weight": return t("companion.e.weight", { kg: kg(d.kg) });
    case "social": return t("companion.e.social", { item: socialText(d.item) });
    case "date": return d.label ? t("companion.e.date_label", { type: t("companion.dtype." + d.type), label: d.label }) : t("companion.dtype." + d.type);
  }
  return "";
}
export function socialText(id) {
  for (const s of ["dog", "cat"]) for (const g of PLAN[s].groups) for (const it of g.items) if (it.id === id) return it.text;
  return id;
}
