/* A trial game in two tabs or windows at once (docs/robustness.md). A game under way would otherwise be played in both,
   each saving over the other: the simulation (it runs in memory and saves about every two seconds), the old
   hour-by-hour trial (sim2 off; its clock ticks and saves every few seconds), the kitten's hour-by-hour trial and the
   realistic kitten trial (kitSim; it saves at each step). Only one tab plays at a time: the one showing a game under
   way, in view, holds trialrun.simtab.v1 ({ tab, at }) and says so every few seconds while it does; it lets go when it
   is hidden or leaves the trial. Another tab that opens the trial meanwhile says plainly that the game is open in
   another tab or window, with "Play here instead", which takes it over (the other tab then shows the same message).
   Switching between tabs needs nothing: the hidden one has let go.

   Each game registers with lockGame({ underWay, stop, keep, drop }):
     underWay()       true while that game is under way (a trial started and not finished)
     stop()           stops its clock or loop here, when another tab has it (the view then shows the message)
     keep(next, cur)  copies this tab's game from cur into next, when another tab's progress comes in while this tab
                      plays it (features/robust.js KEEP_OWN), so the game is not put back to the other tab's copy
     drop()           forgets anything kept in memory, before "Play here instead" carries on from the saved game
     words()          the message's wording, when not the puppy's (robust.sim_elsewhere): the kitten's, a rescue
                      dog's
   The trial screen asks gameBlocked() before drawing a game, and blockedHtml() is what it shows instead. A game's own
   saves and clock check otherTabPlays(): while another tab holds the game, this tab never saves it, and takes the
   other tab's progress over as it comes (features/robust.js). Storage switched off: every tab plays, as before. */
import { t } from "../core/i18n.js";
import { onBoot, registerAction } from "../core/registry.js";
import { render } from "../core/router.js";
import { S } from "../core/state.js";
import { onOtherTab, parseRaw } from "../core/tabs.js";
import { esc, focusView } from "../core/ui.js";
import { KEEP_OWN } from "./robust.js";

export const LOCK_KEY = "trialrun.simtab.v1";
export const LOCK_BEAT_MS = 2500, LOCK_STALE_MS = 8000;
const ME = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const GAMES = [];

const read = () => { try { const l = parseRaw(localStorage.getItem(LOCK_KEY)); return l && typeof l.tab === "string" && typeof l.at === "number" ? l : null; } catch (e) { return null; } };
const write = (l) => { try { if (l) localStorage.setItem(LOCK_KEY, JSON.stringify(l)); else localStorage.removeItem(LOCK_KEY); } catch (e) { /* storage off: every tab plays */ } };
const live = (l, now = Date.now()) => !!l && now - l.at < LOCK_STALE_MS && l.at <= now + LOCK_STALE_MS;
const each = (fn) => { for (const g of GAMES) { try { fn(g); } catch (e) { /* one game's trouble never stops the others */ } } };
/* A game is under way (any of those registered: only the course's own are). */
export const underWay = () => !!S && GAMES.some((g) => { try { return !!g.underWay(); } catch (e) { return false; } });
/* Another tab holds the game, and it is still there. */
export const heldElsewhere = () => { const l = read(); return !!l && l.tab !== ME && live(l); };
export const heldHere = () => { const l = read(); return !!l && l.tab === ME; };
/* For a game's saves and clock: another tab is playing it, so this one must not save it or move it on. */
export const otherTabPlays = () => underWay() && heldElsewhere();
const showing = () => S.view === "trial" && underWay() && !document.hidden;
function claim() { write({ tab: ME, at: Date.now() }); }
function letGo() { if (heldHere()) write(null); }
const stopAll = () => each((g) => g.stop && g.stop());

/* The trial screen asks first: true when it should show the message instead of the game. Otherwise this tab takes the
   game, when one is under way and the tab is in view. */
export function gameBlocked() {
  if (!underWay()) return false;
  if (heldElsewhere()) { stopAll(); return true; }
  if (!document.hidden) claim();
  return false;
}
export function blockedHtml() {
  const g = GAMES.find((x) => { try { return x.words && x.underWay(); } catch (e) { return false; } });
  return `<h1>${esc(t("robust.sim_elsewhere_title"))}</h1>
    <div class="card rb-simtab" role="region" aria-labelledby="rb-simtab-h"><h2 id="rb-simtab-h" class="sr-only">${esc(t("robust.sim_elsewhere_title"))}</h2>
    <p>${esc((g && g.words()) || t("robust.sim_elsewhere"))}</p>
    <button type="button" class="btn" data-act="simhere">${esc(t("robust.sim_play_here"))}</button>
    <p class="small">${esc(t("robust.sim_play_here_note"))}</p></div>`;
}

let started = false;
export function lockGame(game) {
  GAMES.push(game);
  if (started) return;
  started = true;
  /* "Play here instead": the game as the other tab last saved it (taken over already), played from here. */
  registerAction("simhere", () => { claim(); each((g) => g.drop && g.drop()); render(); focusView(); });
  KEEP_OWN.push((next, cur) => { if (heldHere()) each((g) => g.keep && g.keep(next, cur)); });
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
      stopAll();
      return true;
    });
  });
}
