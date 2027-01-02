/* Replay and coaching (replay flag, off by default; docs/replay.md). Plan item B6: "After each game day, a timeline of
   your choices beside the careful carer's, tap any moment to see why."

   main.js loads this with later(...) only when the flag is on; with it off nothing here is fetched, no day is recorded
   and every screen is exactly as before. It registers the replay view, its clicks and keys, and the ways in (a card on
   the end-of-day summary and on the result), and adds its wording and styles. The work is in two modules loaded only
   once the simulation has loaded (sim2 on, a puppy): record.js (the recording and the careful carer's day; pure, tested
   in Node) and view.js (the screen). With the simulation off or the kitten course, the view says there is nothing to
   replay and nothing is recorded. */
import { addStrings } from "../../core/content.js";
import { exposeDebug } from "../../core/debug.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, registerClick, registerView } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { simExpected, simLoaded, simLoadingHtml } from "../simui/load.js";
import { addStyle } from "./style.js";

addStrings("replay");
addStyle();

let V = null, waiting = simExpected();
/* The screen's module, once the simulation is there (resolves false without it). The simulation loads after the first
   screen (simui/load.js): until then the screen shows its loading state. */
export const replayLoaded = simLoaded.then((ok) => (!ok ? false : import("./view.js").then((m) => {
  V = m;
  exposeDebug({ replayView: { replayView: m.replayView } });
  return true;
}))).catch((e) => { console.warn("Pawprentice: the replay could not be loaded", e); return false; }).then((ok) => {
  const was = waiting; waiting = false;
  if (S && S.view === "simReplay" && (ok || was) && window.TR && window.TR.interactive) render();
  else if (ok) wayIn();
  return ok;
});

registerView("simReplay", () => (V ? V.replayHtml() : waiting ? simLoadingHtml() : `<h1 class="h2" tabindex="-1">${t("replay.none_title")}</h1><div class="card"><p>${t("replay.none_text")}</p></div><button class="btn ghost" data-rp="back">${t("replay.back")}</button>`), { tab: "trial" });

registerClick((d) => d.rp != null, (d) => {
  if (!V) { if (d.rp === "back") go("trial"); return; }
  if (d.rp === "back") V.back();
  else if (d.rp === "prev") V.step(-1);
  else if (d.rp === "next") V.step(1);
  else if (d.rp === "play") V.togglePlay();
}, 6);
registerClick((d) => d.rpSel != null, (d) => { if (V) V.select(+d.rpSel, { focus: "detail" }); }, 6);
registerClick((d) => d.rpOpen != null, (d) => { if (V) V.open(d.rpOpen, S.sim && S.sim.phase === "result" ? "result" : "debrief"); }, 6);

/* The timeline is one slider: its keys, and a tap or click on it picks the nearest moment. */
document.addEventListener("keydown", (e) => { if (V && S.view === "simReplay" && e.target && e.target.id === "rp-lanes") V.onKey(e); });
document.addEventListener("click", (e) => { const l = V && S.view === "simReplay" && e.target && e.target.closest && e.target.closest("#rp-lanes"); if (l) V.pickAt(e.clientX); });

onAfterRender(() => {
  if (!V) return;
  if (S.view === "simReplay") { V.mount(); return; }
  V.unmount();
  wayIn();
}, 520);

/* The way in from the summary and the result. Also run once when the screen's module arrives, in case the day ended
   before it had loaded (a slow connection): nothing else would draw the card until the next change of screen. */
function wayIn() {
  const st = S && S.sim;
  if (!V || !st || S.view !== "trial") return;
  if (st.phase === "debrief" && st.mode !== "live" && !st.liveDebrief) V.debriefEntry();
  else if (st.phase === "planner") setTimeout(() => { try { V.recordDay(); } catch (e) { /* kept for the next day */ } }, 0);
  else if (st.phase === "result") V.resultEntry();
}

/* For the tests and the console: TR.replay (one name, so nothing here shadows another module's export). */
export const replay = { loaded: () => !!V };
