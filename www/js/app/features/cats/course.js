/* The kitten course's switch (cats flag; main.js loads this module with the flag only, before the first screen): on a
   kitten page load, the kitten's content files in place of the puppy's and kitten wording; with the flag, the choice of
   species at the first run and in Me. cats/species.js, which always loads, decides the species (catMode) and keeps
   each species' progress; see there for how it works. */
import { CONTENT, addContentFilter, addStrings, onContent, plain, prefetchContent } from "../../core/content.js";
import { LOCALE, hasT, midSentence, overlayStrings, setStrings, t } from "../../core/i18n.js";
import { RENDER, onAfterRender, onBeforeRender, onBoot, registerAction, registerView } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { meHead } from "../../core/ui.js";
import { BREEDS } from "../match.js";
import { ICONS, dogBody, setAltDrawing } from "../puppy/drawing.js";
import { catArt, catMode, hasSpare, speciesNow, switchSpecies } from "./species.js";

/* ---------- Content and wording ---------- */
/* Content files with a kitten version, and the file that replaces each. */
export const CAT_FILES = { lessons: "cat-lessons", "check-questions": "cat-check-questions", "lesson-try": "cat-lesson-try", "question-bank": "cat-question-bank", hazards: "cat-hazards", "reading-clips": "cat-reading-clips", "game-food": "cat-game-food", "game-advert": "cat-game-advert", puppy: "cat-kitten", road: "cat-road", skills: "cat-skills", badges: "cat-badges", places: "cat-places" };
const FROM = {}; for (const [k, v] of Object.entries(CAT_FILES)) FROM[v] = k;
const ORIGINAL = {};
/* The kitten drawing stands in for the puppy everywhere, with the coat pattern of its look. */
const fit = (b) => { const lk = catArt.KLOOKS.find((l) => l.coat === b.coat) || catArt.KLOOKS[0] || {}; return Object.assign({}, b, { coat: lk.coat || b.coat, pattern: b.pattern || lk.pattern, eye: b.eye || lk.eye }); };
const KITTEN = { face: (b, m) => catArt.kittenFace(fit(b), m), body: (b, p) => catArt.kittenBody(fit(b), p), bed: () => catArt.kittenBed(), card: (b, p) => catArt.kittenCard(fit(b), p) };
let worded = false, booted = false;

/* Wording with a kitten: an explicit kitten version where there is one, else puppy words become kitten words. */
function kittenWords(s) {
  return s.replace(/\b(P|p)upp(y|ies)(’s|'s)?/g, (m, p, end, poss) => (p === "P" ? "K" : "k") + "itten" + (end === "ies" ? "s" : "") + (poss || ""));
}
function kittenMap(map) {
  for (const k of Object.keys(map)) {
    if (k.startsWith("cats.")) continue;
    if (hasT("cats.over." + k)) map[k] = t("cats.over." + k);
    else if (/upp(y|ies)/.test(map[k])) map[k] = kittenWords(map[k]);
  }
  return map;
}
function catWording() {
  const map = {};
  for (const k of Object.keys(CONTENT)) if (/^strings(-[\w-]+)?$/.test(k) && CONTENT[k]) Object.assign(map, CONTENT[k]);
  setStrings(kittenMap(map), map, Object.assign({}, LOCALE));
  overlayStrings(kittenMap); // wording loaded later (the modules after the Road) gets kitten words too
}

addStrings("cats");
if (catMode) {
  for (const f of Object.values(CAT_FILES)) onContent(f, () => {});
  /* fetched now, while the other modules before the first screen run, as when this was in species.js (main.js's
     prefetchContent() at start-up) */
  prefetchContent(Object.values(CAT_FILES));
  onContent("cat-kitten", (c) => { catArt.KLOOKS.push(...c.looks.map(plain)); });
  addContentFilter((name, data) => {
    if (!worded) { worded = true; catWording(); }
    const x = FROM[name];
    if (x && data) { ORIGINAL[x] = CONTENT[x]; CONTENT[x] = data; }
    /* a puppy file first asked for after the first screen (the course's screens load after the Road): the modules
       that asked for it get its kitten version, in since start-up, and the puppy file is put back once they have */
    else if (booted && data && CAT_FILES[name] && CONTENT[CAT_FILES[name]]) { ORIGINAL[name] = data; Promise.resolve().then(() => { CONTENT[name] = ORIGINAL[name]; }); return CONTENT[CAT_FILES[name]]; }
    return undefined;
  });
  /* Content review lists the real files: once every module has its content, put the puppy files back. */
  onBoot(() => { for (const x of Object.keys(ORIGINAL)) CONTENT[x] = ORIGINAL[x]; booted = true; }, 0);
  setAltDrawing(KITTEN);
  /* The first run's room: a litter tray instead of the garden door. */
  onBoot(() => { const I = catArt.CAT_ICONS; ICONS.toilet = I.litter; ICONS.feed = I.food; ICONS.nap = I.bed; });
}

/* ---------- Choosing: first run and Me ---------- */
const realDog = (fn) => { setAltDrawing(null); try { return fn(); } finally { if (catMode) setAltDrawing(KITTEN); } };
const pupPic = () => realDog(() => dogBody(Object.assign({}, BREEDS[0] || { coat: "#E3C078", ear: "drop" }, { label: t("cats.species.a_puppy") }), "sit"));
const kitPic = () => catArt.kittenBody(Object.assign({}, catArt.KLOOKS[0] || { coat: "#9C7B5B", pattern: "tabby", eye: "#7FA83A" }, { label: t("cats.species.a_kitten") }), "tailup");
export function vSpecies() {
  const sp = S.speciesSet ? speciesNow() : "";
  return `<div class="intro-wrap"><h1>${t("cats.species.getting_a_puppy_or_a_kitten")}</h1><p class="lede">${t("cats.species.choose_which_course")}</p>
    <div class="looks species-pick" role="group" aria-label="${t("cats.species.puppy_or_kitten")}">
      <button class="look" data-act="species" data-species="dog" aria-pressed="${sp === "dog"}">${pupPic()}<span>${t("cats.species.a_puppy")}</span></button>
      <button class="look" data-act="species" data-species="cat" aria-pressed="${sp === "cat"}">${kitPic()}<span>${t("cats.species.a_kitten")}</span></button></div>
    <p class="small">${t("cats.species.you_can_do_both")}</p></div>`;
}
export function speciesCardHtml() {
  const sp = speciesNow(), other = sp === "cat" ? "dog" : "cat";
  const btn = (k, l) => `<button class="btn opt ${sp === k ? "sel" : ""}" data-act="species" data-species="${k}" aria-pressed="${sp === k}">${l}</button>`;
  return `<div class="card" id="species-card">${meHead(t("cats.species.puppy_or_kitten"))}<p class="small">${t("cats.species.you_are_preparing_for", { v1: sp === "cat" ? midSentence(t("cats.species.a_kitten")) : midSentence(t("cats.species.a_puppy")) })}</p>
    <div class="seg" role="group" aria-label="${t("cats.species.puppy_or_kitten")}">${btn("dog", t("cats.species.a_puppy"))}${btn("cat", t("cats.species.a_kitten"))}</div>
    <p class="small">${hasSpare(other) ? t("cats.species.progress_kept", { v1: other === "cat" ? t("cats.species.kitten") : t("cats.species.puppy") }) : t("cats.species.each_keeps_its_own")}</p></div>`;
}
registerView("species", vSpecies);
registerAction("species", (d) => {
  const to = d.species === "cat" ? "cat" : "dog";
  if (to !== speciesNow() && S.onboard.done && typeof window.confirm === "function" && S.view === "me" && !window.confirm(t("cats.species.switch_confirm"))) return;
  switchSpecies(to);
});
/* New people (and a fresh start) choose first. */
onBeforeRender(() => { if (S.view === "intro" && !S.onboard.done && !S.speciesSet) S.view = "species"; }, 5);
onAfterRender(() => {
  const app = document.getElementById("app"); if (app && S.view === "species") app.classList.add("intro");
  if (S.view === "me" && !document.getElementById("species-card")) { const first = document.querySelector("#view .card"); if (first) first.insertAdjacentHTML("beforebegin", speciesCardHtml()); }
  /* Kittens have no breed coat to fall back on: the looks are the choice. */
  if (catMode && S.view === "me") { const b = document.querySelector('#view button[data-look="-1"]'); if (b) b.remove(); }
}, 60);
registerAction("speciesgo", () => { S.view = "species"; return RENDER; });
