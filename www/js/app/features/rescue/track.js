/* The adult rescue dog course: a third course beside the puppy course (and the kitten course, cats flag), for people
   planning to adopt a dog of about a year or older, seniors included, from a rescue. Behind the rescue flag (off by
   default; docs/rescue-track.md). All its content is a draft for vet, behaviourist and legal review.

   It works the way the kitten course does (features/cats/species.js), without touching the puppy code paths:
   - The course is fixed for a page load (rescueMode), read from the saved progress. Switching saves, puts the other
     course's progress in place and reloads.
   - Content: in the rescue course each content file X with a rescue version is replaced by content/<locale>/rescue-X.json
     (same shape) before any module reads it: lessons, check questions, things to try, the test bank, the road, skills,
     badges, the rescue listing and the trial's events. Places keep their rules, with adoption handover steps and a few
     rules to check added (rescue-places.json). Hazards, reading clips and the two walk and food games are reused with
     "puppy" worded as "dog". Interface wording comes from strings-rescue.json ("rescue.over.<key>"), else puppy
     words become dog words.
   - Saved progress: S.track says which dog course the dog progress belongs to ("rescue", or absent for the puppy);
     the other dog course's copy waits in S.spare.puppy or S.spare.rescue. The kitten keeps S.spare.cat as before.
   With the flag off this module is only loaded for a save left in the rescue course, and puts the puppy course back. */
import { CONTENT, addContentFilter, addStrings, onContent } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { LOCALE, hasT, midSentence, overlayStrings, setStrings, t } from "../../core/i18n.js";
import { RENDER, onAfterRender, onBeforeRender, onBoot, registerAction, registerBadge, registerMeCard, registerSkillSource, registerView, screenPart } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { DEF, S, loadSaved, save } from "../../core/state.js";
import { focusView, meHead, reloadFocused } from "../../core/ui.js";
import { catMode, catsOn, SHARED_KEYS, speciesNow, swapProgress, switchSpecies } from "../cats/species.js";
import { KLOOKS, kittenBody } from "../cats/drawing.js";
import { BREEDS } from "../match.js";
import { adultBody, pupBody } from "../puppy/drawing.js";
import { skillLevel } from "../skills.js";
import { isLive } from "../screens.js";
registerMeCard("track-card", "progress");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

export const rescueOn = flag("rescue") === true;
const savedTrack = () => ((loadSaved() || {}).track === "rescue" ? "rescue" : "puppy");
/* The dog course this page load runs as ("puppy" on a kitten page load). */
export const pageTrack = rescueOn && !catMode && savedTrack() === "rescue" ? "rescue" : "puppy";
export const rescueMode = pageTrack === "rescue";
export const trackNow = () => (S.track === "rescue" ? "rescue" : "puppy");
/* The course a person is on now: puppy, rescue or cat. */
export const courseNow = () => (speciesNow() === "cat" ? "cat" : trackNow());

/* ---------- Content and wording ---------- */
export const RESCUE_FILES = { lessons: "rescue-lessons", "check-questions": "rescue-check-questions", "lesson-try": "rescue-lesson-try", "question-bank": "rescue-question-bank", road: "rescue-road", skills: "rescue-skills", badges: "rescue-badges", "game-advert": "rescue-game-advert", "trial-events": "rescue-trial-events" };
/* Puppy content reused for an adult dog, with puppy worded as dog (and without links to the puppy course's lesson cards). */
const REWORD = ["hazards", "reading-clips", "game-food", "game-walk"];
const FROM = {}; for (const [k, v] of Object.entries(RESCUE_FILES)) FROM[v] = k;
const ORIGINAL = {};
let worded = false, booted = false;

/* Puppy words as dog words, per language. A wording key with its own rescue version (rescue.over.<key>) uses that. */
const DE_GEN = "des|eines|deines|meines|Ihres|seines|ihres|unseres";
const DE_ACC = "den|dem|einen|einem|deinen|deinem|meinen|meinem|Ihren|Ihrem|seinen|seinem|ihren|ihrem|zum|vom|denselben|demselben|diesen|diesem|jungen|realistischen|gemeinsamen|dreitägigen|echten";
const CY_LETTER = "a-zA-Z0-9_âêîôûŵŷÂÊÎÔÛŴŶ";
export function dogWords(s, loc = LOCALE.id) {
  if (typeof s !== "string") return s;
  if (loc === "de") {
    return s.replace(new RegExp(`\\b(${DE_GEN}) Welpen\\b`, "g"), "$1 Hundes").replace(/\bbei Welpen\b/g, "bei Hunden")
      .replace(new RegExp(`\\b(${DE_ACC}) Welpen\\b`, "g"), "$1 Hund").replace(/Welpen(?=[a-zäöüß])/g, "Hunde").replace(/Welpen/g, "Hunde").replace(/Welpe/g, "Hund");
  }
  if (loc === "cy") return s.replace(new RegExp(`(^|[^${CY_LETTER}])([Cc]i|[Gg]i|[Nn]ghi|[Cc]hi|[Cc]ŵn|[Gg]ŵn|[Nn]ghŵn|[Cc]hŵn) bach(?![${CY_LETTER}])`, "g"), "$1$2");
  return s.replace(/\b(P|p)upp(y|ies)('s|’s)?/g, (m, p, end, poss) => (p === "P" ? "D" : "d") + "og" + (end === "ies" ? "s" : "") + (poss || ""));
}
const deep = (o, fn) => (Array.isArray(o) ? o.map((x) => deep(x, fn)) : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).filter(([k]) => k !== "card").map(([k, v]) => [k, deep(v, fn)])) : fn(o));
function rescueMap(map) {
  for (const k of Object.keys(map)) {
    if (k.startsWith("rescue.")) continue;
    if (hasT("rescue.over." + k)) map[k] = t("rescue.over." + k);
    else map[k] = map[k] && typeof map[k] === "object" ? deep(map[k], (s) => dogWords(s)) : dogWords(map[k]);
  }
  return map;
}
function rescueWording() {
  const map = {};
  for (const k of Object.keys(CONTENT)) if (/^strings(-[\w-]+)?$/.test(k) && CONTENT[k]) Object.assign(map, CONTENT[k]);
  setStrings(rescueMap(map), map, Object.assign({}, LOCALE));
  overlayStrings(rescueMap); // wording loaded later (the modules after the Road) is rewritten too
}
/* Places: the adoption handover steps replace the buying steps; rules to check are added to each place they name. */
function withRescuePlaces(places, extra) {
  const o = Object.assign({}, places, { general: extra.general });
  o.items = places.items.map((p) => Object.assign({}, p, { rules: extra.items.filter((r) => r.places.includes("*") || r.places.includes(p.id)).concat(p.rules) }));
  return o;
}

if (rescueOn) addStrings("rescue");
if (rescueMode) {
  for (const f of Object.values(RESCUE_FILES).concat(["rescue-places"])) onContent(f, () => {});
  addContentFilter((name, data) => {
    if (!worded) { worded = true; rescueWording(); }
    if (!data) return undefined;
    const x = FROM[name];
    if (x) { ORIGINAL[x] = CONTENT[x]; CONTENT[x] = data; return undefined; }
    if (name === "rescue-places" && CONTENT.places) { ORIGINAL.places = CONTENT.places; CONTENT.places = withRescuePlaces(CONTENT.places, data); return undefined; }
    /* a puppy file first asked for after the first screen (the course's screens load after the Road): the modules
       that asked for it get the rescue version (in since start-up) or the reworded file, then it is put back */
    const later = booted && (REWORD.includes(name) || (RESCUE_FILES[name] && CONTENT[RESCUE_FILES[name]]));
    if (later) Promise.resolve().then(() => { CONTENT[name] = ORIGINAL[name]; });
    if (later && !REWORD.includes(name)) { ORIGINAL[name] = data; return CONTENT[RESCUE_FILES[name]]; }
    if (REWORD.includes(name)) { ORIGINAL[name] = data; return deep(data, (s) => dogWords(s)); }
    return undefined;
  }, 510);
  /* Content review lists the real files: once every module has its content, put the puppy files back. */
  onBoot(() => { for (const x of Object.keys(ORIGINAL)) CONTENT[x] = ORIGINAL[x]; booted = true; }, 0);
}

/* ---------- Saved progress per dog course ---------- */
const ownKeys = () => Object.keys(DEF()).filter((k) => !SHARED_KEYS.includes(k)).concat(["code", "passDate", "rweek"]);
/* Puts the other dog course's progress in place (or a fresh start) and keeps this one in S.spare. */
export function swapTrack(to) {
  const from = trackNow(), spare = S.spare && typeof S.spare === "object" ? S.spare : {};
  if (isLive(S.trial) && S.trial.status === "running") screenPart("liveCancel");   // a running live trial: the screens are in (main.js)
  const mine = {}; for (const k of ownKeys()) if (k in S) mine[k] = S[k];
  spare[from] = JSON.parse(JSON.stringify(mine));
  const next = spare[to], fresh = DEF();
  for (const k of ownKeys()) { if (next && k in next) S[k] = next[k]; else if (k in fresh) S[k] = fresh[k]; else delete S[k]; }
  delete spare[to];
  S.spare = spare; S.track = to;
  S.view = S.onboard.done ? "road" : "intro";
  if (!S.onboard.done) { S.onboard.step = "name"; S.onboard.replay = false; }
}
/* With the flag off, a save left in the rescue course goes back to the puppy course; the rescue copy is kept. */
function backToPuppy() {
  if (speciesNow() === "dog") { swapTrack("puppy"); return; }
  const spare = S.spare && typeof S.spare === "object" ? S.spare : {};
  if (spare.dog) spare.rescue = spare.dog;
  if (spare.puppy) { spare.dog = spare.puppy; delete spare.puppy; } else delete spare.dog;
  S.spare = spare; S.track = "puppy";
}
/* Choose a course: "puppy", "rescue" or "cat". Reloads when the page runs as another course. */
export function switchCourse(to) {
  const home = () => { if (S.view === "track" || S.view === "species") S.view = S.onboard.done ? "road" : "intro"; };
  S.trackSet = true;
  if (to === "cat") { home(); switchSpecies("cat"); return; }
  const tr = to === "rescue" ? "rescue" : "puppy";
  if (speciesNow() === "cat") swapProgress("dog");
  if (trackNow() !== tr) swapTrack(tr);
  S.species = "dog"; S.speciesSet = true; S.track = tr; S.trackSet = true;
  home(); save();
  if (catMode || tr !== pageTrack) { try { reloadFocused(); } catch (e) { /* no reload: carry on */ } return; }
  render(); focusView();
}
/* Whether a course has saved progress waiting: with a kitten on, the dog course last used waits in S.spare.dog. */
const hasSpare = (k) => { const sp = S.spare || {}; if (k === "cat") return !!sp.cat; if (speciesNow() === "cat") return !!(k === trackNow() ? sp.dog : sp[k]); return !!sp[k]; };

/* A save in another course than this page runs as (another tab), or left in the rescue course with the flag off:
   put the right course in place once. Runs after the kitten course's own check (order 1). */
let checked = false;
onBeforeRender(() => {
  if (checked) return; checked = true;
  if (!rescueOn) { if (trackNow() === "rescue") { backToPuppy(); save(); } return; }
  if (catMode || speciesNow() === "cat") return;
  if (trackNow() === pageTrack) { try { sessionStorage.removeItem("trialrun.track.reload"); } catch (e) { /* private mode */ } return; }
  if (S.trackSet) {
    let tried = null; try { tried = sessionStorage.getItem("trialrun.track.reload"); sessionStorage.setItem("trialrun.track.reload", "1"); } catch (e) { /* private mode */ }
    if (!tried) { save(); location.reload(); }
  }
}, 2);

/* ---------- Choosing: first run and Me ---------- */
const COURSES = () => ["puppy", "rescue"].concat(catsOn ? ["cat"] : []);
const courseName = (k) => t("rescue.track." + k);
export const coursePic = (k) => {
  if (k === "cat") return kittenBody(Object.assign({}, KLOOKS[0] || { coat: "#9C7B5B", pattern: "tabby", eye: "#7FA83A" }, { label: courseName(k) }), "tailup");
  const b = (k === "rescue" ? BREEDS.find((x) => x.size === "L") : BREEDS[0]) || { coat: "#E3C078", ear: "drop" };
  /* the redrawn adult dog for the rescue course when art2 has it (features/art2/adult.js), else the puppy drawing */
  return k === "rescue" ? adultBody(Object.assign({}, b, { label: courseName(k) }), "stand") : pupBody(Object.assign({}, b, { label: courseName(k) }), "sit");
};
export function vTrack() {
  const cur = S.trackSet || S.speciesSet ? courseNow() : "";
  return `<div class="intro-wrap"><h1>${t("rescue.track.which_course")}</h1><p class="lede">${t("rescue.track.choose")}</p>
    <div class="looks track-pick" role="group" aria-label="${t("rescue.track.courses")}">${COURSES().map((k) => `<button class="look" data-act="course" data-course="${k}" aria-pressed="${cur === k}">${coursePic(k)}<span><b>${courseName(k)}</b><span class="small">${t("rescue.track.why." + k)}</span></span></button>`).join("")}</div>
    <p class="small">${t("rescue.track.each_keeps_its_own")}</p></div>`;
}
export function trackCardHtml() {
  const cur = courseNow();
  const btn = (k) => `<button class="btn opt ${cur === k ? "sel" : ""}" data-act="course" data-course="${k}" aria-pressed="${cur === k}">${courseName(k)}</button>`;
  const kept = COURSES().filter((k) => k !== cur && hasSpare(k));
  return `<div class="card" id="track-card">${meHead(t("rescue.track.your_course"))}<p class="small">${t("rescue.track.you_are_preparing_for", { v1: midSentence(courseName(cur)) })}</p>
    <div class="stack" role="group" aria-label="${t("rescue.track.courses")}">${COURSES().map(btn).join("")}</div>
    <p class="small">${kept.length ? t("rescue.track.progress_kept", { v1: kept.map((k) => midSentence(courseName(k))).join(", ") }) : t("rescue.track.each_keeps_its_own")}</p></div>`;
}
const CSS = `.track-pick { grid-template-columns: 1fr; }
.track-pick .look { display: flex; align-items: center; gap: 12px; text-align: left; }
.track-pick .look svg { width: 84px; max-width: 84px; flex: none; margin: 0; }
.track-pick .look > span { display: block; }
.track-pick .look .small { display: block; font-weight: normal; }
.rescue-note { border-left: 4px solid var(--green, #1C7150); }`;
function addStyle() {
  if (typeof document === "undefined" || document.getElementById("rescue-style")) return;
  const s = document.createElement("style"); s.id = "rescue-style"; s.textContent = CSS; document.head.appendChild(s);
}

if (rescueOn) {
  addStyle();
  registerView("track", vTrack);
  registerAction("course", (d) => {
    const to = COURSES().includes(d.course) ? d.course : "puppy";
    if (to !== courseNow() && S.onboard.done && S.view === "me" && typeof window.confirm === "function" && !window.confirm(t("rescue.track.switch_confirm"))) return;
    switchCourse(to);
  });
  registerAction("trackgo", () => { S.view = "track"; return RENDER; });
  /* New people (and a fresh start) choose a course first; on a dog page the course choice stands in for puppy or kitten. */
  onBeforeRender(() => {
    if (catMode) return;
    if (S.view === "intro" && !S.onboard.done && !S.trackSet && !S.speciesSet) S.view = "track";
    if (S.view === "species") S.view = "track";
  }, 4);
  onAfterRender(() => {
    const app = document.getElementById("app"); if (app && S.view === "track") app.classList.add("intro");
    if (S.view !== "me" || document.getElementById("track-card")) return;
    const sp = document.getElementById("species-card"), first = document.querySelector("#view .card");
    if (sp) sp.insertAdjacentHTML("beforebegin", trackCardHtml()), sp.remove();
    else if (first) first.insertAdjacentHTML("beforebegin", trackCardHtml());
  }, 61);
}

/* ---------- The rescue course's extras ---------- */
if (rescueMode) {
  document.documentElement.classList.add("rescue-course");
  /* Lesson evidence for the relabelled skills (content/en/rescue-skills.json lists which count where). */
  for (const sk of ["law", "toilet", "sleep", "play", "health", "feeding"]) for (let n = 1; n <= 12; n++) registerSkillSource(sk, "r-lesson-" + n, () => !!S.learn.done[n]);
  registerBadge("decompress", { ok: () => skillLevel("sleep") >= 3 });
  onAfterRender(() => {
    /* The certificate names the course. */
    if (S.view === "pass" && !document.getElementById("rescue-course")) {
      const dl = document.querySelector("#view .cert dl");
      if (dl) dl.insertAdjacentHTML("afterbegin", `<dt id="rescue-course">${t("rescue.cert.course")}</dt><dd>${t("rescue.cert.adult_rescue_dog")}</dd>`);
    }
    /* The matcher: breed is a guide to energy and size; the dog's own character matters more. */
    if (S.view === "match" && !document.getElementById("rescue-match")) {
      const h = document.querySelector("#view h1, #view h2");
      if (h) h.insertAdjacentHTML("afterend", `<div class="card rescue-note" id="rescue-match"><h3>${t("rescue.match.title")}</h3><p class="small">${t("rescue.match.text")}</p></div>`);
    }
  }, 62);
}
