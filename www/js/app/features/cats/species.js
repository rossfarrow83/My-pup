/* Puppy or kitten. Behind the cats flag (off by default), a person chooses a species at the first run and in Me,
   and each species keeps its own saved progress, so a person can do both.

   How it works, without touching the puppy code paths:
   - The species is fixed for a page load (catSpecies), read from the saved progress like the locale is. Switching
     saves, puts the other species' progress in place and reloads, like changing language does.
   - Content: with a kitten, each content file X is replaced by content/en/cat-X.json (same shape) before any module
     reads it, so lessons, questions, tests, road, skills, badges and places all adapt. Interface wording is
     overlaid from strings-cats.json ("cats.over.<key>"), and remaining "puppy" wording becomes "kitten".
   - Saved progress: the fields everyone shares (name, place, household, settings...) stay as they are; everything
     else belongs to one species and the other species' copy waits in S.spare. Existing saves are a puppy's.
   With the flag off nothing here runs, and nothing else changes. */
import { CONTENT, addContentFilter, addStrings, onContent, plain } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { LOCALE, hasT, midSentence, setStrings, t } from "../../core/i18n.js";
import { RENDER, onAfterRender, onBeforeRender, onBoot, registerAction, registerMeCard, registerView } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { DEF, S, save } from "../../core/state.js";
import { focusView, meHead } from "../../core/ui.js";
import { BREEDS } from "../match.js";
import { dogBody, setAltDrawing } from "../puppy/drawing.js";
import { ICONS } from "../puppy/room.js";
import { isLive } from "../trial/quick.js";
import { liveCancel } from "../trial/reminders.js";
registerMeCard("species-card", "progress");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

export const catsOn = flag("cats");
/* The kitten's drawings (cats/drawing.js: KLOOKS, CAT_ICONS, kittenFace, kittenBody, kittenBed). main.js loads it with
   the cats flag only, before the first screen, and it puts itself here, so this module, which always loads, does not
   fetch it with the flag off. Everything below that draws a kitten runs with the flag on only. */
export const catArt = {};
function savedSpecies() {
  try { const d = JSON.parse(localStorage.getItem("trialrun.v1") || "null"); return d && d.species === "cat" ? "cat" : "dog"; } catch (e) { return "dog"; }
}
/* The species this page load runs as. */
export const catSpecies = catsOn ? savedSpecies() : "dog";
export const catMode = catSpecies === "cat";

/* ---------- Content and wording ---------- */
/* Content files with a kitten version, and the file that replaces each. */
export const CAT_FILES = { lessons: "cat-lessons", "check-questions": "cat-check-questions", "lesson-try": "cat-lesson-try", "question-bank": "cat-question-bank", hazards: "cat-hazards", "reading-clips": "cat-reading-clips", "game-food": "cat-game-food", "game-advert": "cat-game-advert", puppy: "cat-kitten", road: "cat-road", skills: "cat-skills", badges: "cat-badges", places: "cat-places" };
const FROM = {}; for (const [k, v] of Object.entries(CAT_FILES)) FROM[v] = k;
const ORIGINAL = {};
/* The kitten drawing stands in for the puppy everywhere, with the coat pattern of its look. */
const fit = (b) => { const lk = catArt.KLOOKS.find((l) => l.coat === b.coat) || catArt.KLOOKS[0] || {}; return Object.assign({}, b, { coat: lk.coat || b.coat, pattern: b.pattern || lk.pattern, eye: b.eye || lk.eye }); };
const KITTEN = { face: (b, m) => catArt.kittenFace(fit(b), m), body: (b, p) => catArt.kittenBody(fit(b), p), bed: () => catArt.kittenBed() };
let worded = false;

/* Wording with a kitten: an explicit kitten version where there is one, else puppy words become kitten words. */
function kittenWords(s) {
  return s.replace(/\b(P|p)upp(y|ies)(’s|'s)?/g, (m, p, end, poss) => (p === "P" ? "K" : "k") + "itten" + (end === "ies" ? "s" : "") + (poss || ""));
}
function catWording() {
  const map = {};
  for (const k of Object.keys(CONTENT)) if (/^strings(-[\w-]+)?$/.test(k) && CONTENT[k]) Object.assign(map, CONTENT[k]);
  for (const k of Object.keys(map)) {
    if (k.startsWith("cats.")) continue;
    if (hasT("cats.over." + k)) map[k] = t("cats.over." + k);
    else if (/upp(y|ies)/.test(map[k])) map[k] = kittenWords(map[k]);
  }
  setStrings(map, map, Object.assign({}, LOCALE));
}

if (catsOn) {
  addStrings("cats");
  if (catMode) {
    for (const f of Object.values(CAT_FILES)) onContent(f, () => {});
    onContent("cat-kitten", (c) => { catArt.KLOOKS.push(...c.looks.map(plain)); });
    addContentFilter((name, data) => {
      if (!worded) { worded = true; catWording(); }
      const x = FROM[name];
      if (x && data) { ORIGINAL[x] = CONTENT[x]; CONTENT[x] = data; }
      return undefined;
    });
    /* Content review lists the real files: once every module has its content, put the puppy files back. */
    onBoot(() => { for (const x of Object.keys(ORIGINAL)) CONTENT[x] = ORIGINAL[x]; }, 0);
    setAltDrawing(KITTEN);
    /* The first run's room: a litter tray instead of the garden door. */
    onBoot(() => { const I = catArt.CAT_ICONS; ICONS.toilet = I.litter; ICONS.feed = I.food; ICONS.nap = I.bed; });
  }
}

/* ---------- Saved progress per species ---------- */
/* Fields that belong to the person, not to one animal. Everything else is kept per species. */
export const SHARED_KEYS = ["v", "ver", "view", "name", "ranking", "nation", "house", "pace", "sound", "locale", "local", "media", "share", "liveSetup", "species", "speciesSet", "spare", "stop"];
const ownKeys = () => Object.keys(DEF()).filter((k) => !SHARED_KEYS.includes(k)).concat(["cat", "code", "passDate"]);
export const speciesNow = () => (S.species === "cat" ? "cat" : "dog");
/* Puts the other species' progress in place (or a fresh start) and keeps this one in S.spare. */
export function swapProgress(to) {
  const from = speciesNow(), spare = S.spare && typeof S.spare === "object" ? S.spare : {};
  if (isLive(S.trial) && S.trial.status === "running") liveCancel();
  const mine = {}; for (const k of ownKeys()) if (k in S) mine[k] = S[k];
  spare[from] = JSON.parse(JSON.stringify(mine));
  const next = spare[to], fresh = DEF();
  for (const k of ownKeys()) { if (next && k in next) S[k] = next[k]; else if (k in fresh) S[k] = fresh[k]; else delete S[k]; }
  delete spare[to];
  S.spare = spare; S.species = to;
  S.view = S.onboard.done ? "road" : "intro";
  if (!S.onboard.done) { S.onboard.step = "name"; S.onboard.replay = false; }
}
export function switchSpecies(to) {
  to = to === "cat" ? "cat" : "dog";
  const was = speciesNow();
  if (to !== was) swapProgress(to);
  S.species = to; S.speciesSet = true;
  if (S.view === "species") S.view = S.onboard.done ? "road" : "intro";
  save();
  if (to !== catSpecies) { try { location.reload(); } catch (e) { /* no reload: carry on */ } return; }
  render(); focusView();
}
export const hasSpare = (sp) => !!(S.spare && S.spare[sp]);

/* A save made with a kitten when this page runs as a puppy, or the other way round (another tab, or the cats flag
   was switched off): put the right species in place once. */
let checked = false;
onBeforeRender(() => {
  if (checked) return; checked = true;
  const sp = speciesNow();
  if (!catsOn) { if (sp === "cat") { swapProgress("dog"); save(); } return; }
  if (sp === catSpecies) { try { sessionStorage.removeItem("trialrun.species.reload"); } catch (e) { /* private mode */ } return; }
  if (S.speciesSet) {
    let tried = null; try { tried = sessionStorage.getItem("trialrun.species.reload"); sessionStorage.setItem("trialrun.species.reload", "1"); } catch (e) { /* private mode */ }
    if (!tried) { save(); location.reload(); }
  }
}, 1);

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
if (catsOn) {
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
}
export const catName = () => S.pup.name || t("cats.kitten.your_kitten");
