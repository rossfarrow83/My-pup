/* The simulation in two tabs or windows at once (docs/robustness.md). The running game lives in memory (store.js) and
   saves about every two seconds, so two tabs playing the same trial would each save over the other. Only one tab plays
   it at a time: the one showing a trial under way, in view, holds trialrun.simtab.v1 ({ tab, at }) and says so every
   few seconds while it does; it lets go when it is hidden or leaves the trial. Another tab that opens the trial
   meanwhile says plainly that the game is open in another tab or window, with "Play here instead", which takes it
   over (the other tab then shows the same message). Switching between tabs needs nothing: the hidden one has let go.

   While another tab holds the game, this tab never saves the game (store.js SAVE_GUARD) and takes the other tab's
   progress over as it comes (features/robust.js); while this tab holds it, the progress coming in from the other tab
   (a lesson done there) keeps this tab's game (robust.js KEEP_OWN). Storage switched off: every tab plays, as before. */
import { t } from "../../core/i18n.js";
import { onBoot, registerAction } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { onOtherTab, parseRaw } from "../../core/tabs.js";
import { esc, focusView } from "../../core/ui.js";
import { KEEP_OWN } from "../robust.js";
import { SAVE_GUARD, dropSim } from "./store.js";
import { stopLoop } from "./play.js";

export const LOCK_KEY = "trialrun.simtab.v1";
export const LOCK_BEAT_MS = 2500, LOCK_STALE_MS = 8000;
const ME = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const UNDER_WAY = ["play", "planner", "skip", "debrief"];

const read = () => { try { const l = parseRaw(localStorage.getItem(LOCK_KEY)); return l && typeof l.tab === "string" && typeof l.at === "number" ? l : null; } catch (e) { return null; } };
const write = (l) => { try { if (l) localStorage.setItem(LOCK_KEY, JSON.stringify(l)); else localStorage.removeItem(LOCK_KEY); } catch (e) { /* storage off: every tab plays */ } };
const live = (l, now = Date.now()) => !!l && now - l.at < LOCK_STALE_MS && l.at <= now + LOCK_STALE_MS;
export const underWay = () => !!(S && S.sim && typeof S.sim === "object" && UNDER_WAY.includes(S.sim.phase));
/* Another tab holds the game, and it is still there. */
export const heldElsewhere = () => { const l = read(); return !!l && l.tab !== ME && live(l); };
export const heldHere = () => { const l = read(); return !!l && l.tab === ME; };
const showing = () => S.view === "trial" && underWay() && !document.hidden;
function claim() { write({ tab: ME, at: Date.now() }); }
function letGo() { if (heldHere()) write(null); }

/* The trial screen asks first (view.js vSim): true when it should show the message instead of the game. Otherwise
   this tab takes the game, when a trial is under way and the tab is in view. */
export function gameBlocked() {
  if (!underWay()) return false;
  if (heldElsewhere()) { stopLoop(); return true; }
  if (!document.hidden) claim();
  return false;
}
export function blockedHtml() {
  return `<h1>${esc(t("robust.sim_elsewhere_title"))}</h1>
    <div class="card rb-simtab" role="region" aria-labelledby="rb-simtab-h"><h2 id="rb-simtab-h" class="sr-only">${esc(t("robust.sim_elsewhere_title"))}</h2>
    <p>${esc(t("robust.sim_elsewhere"))}</p>
    <button type="button" class="btn" data-act="simhere">${esc(t("robust.sim_play_here"))}</button>
    <p class="small">${esc(t("robust.sim_play_here_note"))}</p></div>`;
}

/* "Play here instead": the game as the other tab last saved it (taken over already), played from here. */
registerAction("simhere", () => { claim(); dropSim(); render(); focusView(); });

SAVE_GUARD.blocked = () => underWay() && heldElsewhere();
KEEP_OWN.push((next, cur) => { if (heldHere() && cur.sim) next.sim = cur.sim; });

onBoot(() => {
  /* Still playing: say so. Not playing any more (another screen, the trial over): let go. */
  setInterval(() => { if (!heldHere()) return; if (showing()) claim(); else letGo(); }, LOCK_BEAT_MS);
  document.addEventListener("visibilitychange", () => { if (document.hidden) letGo(); });
  window.addEventListener("pagehide", letGo);
  /* Another tab took the game: stop here and show the message. */
  onOtherTab(LOCK_KEY, (raw) => {
    const l = parseRaw(raw);
    if (S.view !== "trial" || !underWay()) return false;
    /* the other tab let go (hidden, or gone): the game comes back here, if this tab is in view */
    if (!l) return !document.hidden;
    if (l.tab === ME) return false;
    stopLoop();
    return true;
  });
});
