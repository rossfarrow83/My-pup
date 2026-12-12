/* Feedback for the sim screens: the screen-reader live regions (spec 7.8), haptics (spec 6.6), how the player is
   playing (input method, for telemetry), reduced motion, and the sim_* telemetry events (spec 10). Telemetry goes
   through the app's track(), which is off unless keys are set. Only short ids, numbers and booleans are sent:
   never a name, never free text, never a wall-clock time. */
import { soundCue } from "../../core/registry.js";
import { track } from "../../core/util.js";
import { S } from "../../core/state.js";
import { UI } from "./store.js";

/* ---------- Live regions: polite, at most one message every few seconds unless urgent ---------- */
let lastSaid = 0, queued = null, timer = null;
export function announce(text, urgent) {
  if (!text) return;
  const id = urgent ? "sim-alert" : "sim-live";
  const n = document.getElementById(id);
  if (!n) return;
  if (urgent) { n.textContent = ""; n.textContent = text; return; }
  const gap = UI().liveRegionEverySeconds * 1000, now = Date.now();
  if (now - lastSaid >= gap) { n.textContent = text; lastSaid = now; return; }
  queued = text;
  if (!timer) timer = setTimeout(() => { timer = null; const m = document.getElementById("sim-live"); if (m && queued) { m.textContent = queued; lastSaid = Date.now(); } queued = null; }, gap - (now - lastSaid));
}

/* ---------- Haptics: Capacitor Haptics in the native app, navigator.vibrate on the web (iOS web has none) ---------- */
const PATTERNS = { pickUp: ["LIGHT", 12], drop: ["MEDIUM", 24], mark: ["HEAVY", 16], lead: ["LIGHT", 18], urgent: ["LIGHT", [14, 60, 14]], decision: ["MEDIUM", [30, 30, 30]] };
export function haptic(kind) {
  if (soundCue("haptic", kind)) return; /* the sound engine (soundEngine flag) decides */
  const st = S.sim;
  if (!st || !st.settings.haptics) return;
  const p = PATTERNS[kind] || PATTERNS.pickUp;
  try {
    const H = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics;
    if (H && typeof H.impact === "function") { H.impact({ style: p[0] }); if (Array.isArray(p[1])) setTimeout(() => H.impact({ style: p[0] }), 80); return; }
    if (navigator.vibrate) navigator.vibrate(p[1]);
  } catch (e) { /* haptics are never the only signal */ }
}

/* ---------- Reduced motion: the setting, or the system's ---------- */
export function reducedMotion() {
  const m = S.sim && S.sim.settings.motion;
  if (m === "on") return true;
  if (m === "off") return false;
  try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; }
}

/* ---------- Input method (touch, mouse, keyboard), from the last real input ---------- */
let input = "touch";
export const inputMethod = () => input;
export function watchInput() {
  if (watchInput.done) return; watchInput.done = true;
  document.addEventListener("pointerdown", (e) => { input = e.pointerType === "mouse" ? "mouse" : e.pointerType === "pen" ? "touch" : "touch"; }, true);
  document.addEventListener("keydown", (e) => { if (!e.ctrlKey && !e.metaKey) input = "keyboard"; }, true);
}

/* ---------- Telemetry (spec 10.2) ---------- */
export function simTrack(ev) { if (ev && ev.event) track(ev.event, ev.props); }
export function tel(name, props) { track(name, props); }
