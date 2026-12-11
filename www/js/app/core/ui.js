/* Shared UI helpers: $, esc, sound and vibration (fx), toasts, focus, icons. */
import { t } from "./i18n.js";
import { S } from "./state.js";

export const ICON_TICK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 L10 17 L19 7" stroke="currentColor" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const ICON_LOCK = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10.5 V8 a4 4 0 0 1 8 0 V10.5" stroke="currentColor" stroke-width="2.2" fill="none"/></svg>`;
export let audio = null;
export const $ = (s) => document.querySelector(s);
export const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export function fx(kind) {
  if (!S.sound) return;
  try { if (navigator.vibrate) navigator.vibrate(kind === "bad" ? [60, 40, 60] : kind === "event" ? [30, 30, 30] : 25); } catch (e) { /* no vibration */ }
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const notes = { good: [[660, 0], [880, 0.09]], bad: [[220, 0], [180, 0.12]], tap: [[520, 0]], event: [[440, 0], [440, 0.16]] }[kind] || [[520, 0]];
    notes.forEach(([f, at]) => {
      const o = audio.createOscillator(), g = audio.createGain(), t0 = audio.currentTime + at;
      o.type = kind === "event" ? "square" : "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
      o.connect(g).connect(audio.destination); o.start(t0); o.stop(t0 + 0.18);
    });
  } catch (e) { /* no audio */ }
}
export function floatFx(text, bad) {
  const w = document.getElementById("scene"); if (!w) return;
  const n = document.createElement("span"); n.className = "fx" + (bad ? " bad" : ""); n.textContent = text; n.setAttribute("aria-hidden", "true");
  const d = document.getElementById("live-dog"); n.style.left = Math.min(78, Math.max(22, d ? parseFloat(d.style.left) : 50)) + "%";
  w.appendChild(n); setTimeout(() => n.remove(), 1300);
}
export function wiggle() { const n = document.getElementById("live-dog"); if (!n) return; n.classList.remove("wiggle"); void n.offsetWidth; n.classList.add("wiggle"); }

/* ---------- The road to your P-plate ----------
   First run (name, look, first wee), the Road with ten stops and a Next step button, the Me tab, and the Puppy tab's home room.
   Stops are built from what already exists (lessons, games, trial, test, certificate); the test and certificate rules stay the real gate. */
export const RM = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
/* ---------- Feedback: toasts and the first-run celebration ---------- */
export let toastQ = [], toastT = null, toastMore = 0;
/* At most three messages in a row; anything more is summed up, so a burst of progress never floods the screen. */
export function toast(msg) {
  if (toastQ.length >= 2) toastMore++; else toastQ.push(msg);
  if (toastT) return;
  const show = () => {
    const n = document.getElementById("toast"); if (!n) return;
    let m = toastQ.shift();
    if (m == null && toastMore) { m = t("ui.and_see_me_for_your", { v1: toastMore === 1 ? t("ui.one_more_thing") : t("ui.more_things", { toastMore }) }); toastMore = 0; }
    if (m == null) { n.hidden = true; toastT = null; return; }
    n.textContent = m; n.hidden = false; toastT = setTimeout(show, 3200);
  };
  show();
}
export function focusView() {
  const h = document.querySelector("#view h1, #view h2"); if (!h) return;
  if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
  try { h.focus({ preventScroll: true }); } catch (e) { /* old browser */ }
}
