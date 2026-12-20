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
   With the flag off nothing here runs, and nothing else changes. This module always loads (it decides catMode, and puts
   a puppy's progress back after a kitten's with the flag off); the content swap and the choice of species are in
   course.js, which main.js loads with the flag only. */
import { flag } from "../../core/flags.js";
import { t } from "../../core/i18n.js";
import { onBeforeRender, registerMeCard } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { DEF, S, save } from "../../core/state.js";
import { focusView } from "../../core/ui.js";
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

export const catName = () => S.pup.name || t("cats.kitten.your_kitten");
