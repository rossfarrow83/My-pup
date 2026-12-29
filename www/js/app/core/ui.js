/* Shared UI helpers: $, esc, sound and vibration (fx), toasts, focus, icons. */
import { flag } from "./flags.js";
import { t } from "./i18n.js";
import { soundCue } from "./registry.js";
import { S } from "./state.js";

export const ICON_TICK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 L10 17 L19 7" stroke="currentColor" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const ICON_LOCK = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10.5 V8 a4 4 0 0 1 8 0 V10.5" stroke="currentColor" stroke-width="2.2" fill="none"/></svg>`;
export let audio = null;
export const $ = (s) => document.querySelector(s);
/* Card headings on Me, one level for every feature's card. Me is a flat list of cards under the page's h1, so a card's
   own heading is an h2, drawn at h3 size (class "h3"), and a heading inside a card is an h3. With the meGroups flag
   (Me in sections, each with its own h2) a card's heading is an h3 and one inside it an h4. cls adds classes (as
   "grow"), attrs other attributes (as 'id="x-h"'). Use these only for markup drawn on Me: a card that is also drawn on
   another screen keeps its own heading there. */
const meLevel = (sub) => (flag("meGroups") === true ? 3 : 2) + (sub ? 1 : 0);
const hTag = (n, cls, attrs, html) => `<h${n}${cls ? ` class="${cls}"` : ""}${attrs ? " " + attrs : ""}>${html}</h${n}>`;
export const meHead = (html, cls = "", attrs = "") => { const n = meLevel(false); return hTag(n, (n === 2 ? "h3 " + cls : cls).trim(), attrs, html); };
export const meSubHead = (html, cls = "", attrs = "") => hTag(meLevel(true), cls, attrs, html);
/* Escapes text for HTML: element content and attribute values in double or single quotes. */
export const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export function fx(kind) {
  if (soundCue("fx", kind)) return; /* the sound engine (soundEngine flag) plays it, or stays quiet */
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
/* ---------- Feedback: toasts and the first-run celebration ----------
   Toasts (docs/accessibility.md): #toast is a polite status region (role=status) that stays in the accessibility tree
   between messages (css/a11y.css draws it off screen, empty, while it is hidden), so every message is read out (4.1.3).
   It never takes focus. A message stays at least 5 seconds, longer when it is long (toastMs); the countdown waits while
   the app is in the background; with No time limit a message stays until you next press a key or tap (2.2.1). It goes
   early only when keyboard focus moves under it after a second, once it has been read out (features/a11y.js, 2.4.11). */
export let toastQ = [], toastT = null, toastMore = 0, toastAt = 0;
export const TOAST_MIN_MS = 5000;
export const toastMs = (m) => Math.min(15000, TOAST_MIN_MS + Math.max(0, String(m).length - 50) * 60);
/* At most three messages in a row; anything more is summed up, so a burst of progress never floods the screen. */
export function toast(msg) {
  if (toastQ.length >= 2) toastMore++; else toastQ.push(msg);
  if (toastT) return;
  toastNext();
}
const TOAST_HOLD = ["keydown", "pointerdown"];
function toastHeld() { TOAST_HOLD.forEach((e) => document.removeEventListener(e, toastHeld, true)); toastNext(); }
/* Shows the next message, or hides the toast when there is none. */
export function toastNext() {
  clearTimeout(toastT); toastT = null;
  TOAST_HOLD.forEach((e) => document.removeEventListener(e, toastHeld, true));
  const n = document.getElementById("toast"); if (!n) return;
  let m = toastQ.shift();
  if (m == null && toastMore) { m = t("ui.and_see_me_for_your", { count: toastMore }); toastMore = 0; }
  if (m == null) { n.hidden = true; n.textContent = ""; return; }
  n.setAttribute("aria-atomic", "true");
  n.textContent = m; n.hidden = false; toastAt = Date.now();
  placeToast();
  let left = toastMs(m);
  const tick = () => {
    if (!document.hidden) left -= 250;
    if (left > 0) { toastT = setTimeout(tick, 250); return; }
    if (S.pace === "untimed") { toastT = "held"; TOAST_HOLD.forEach((e) => document.addEventListener(e, toastHeld, true)); return; }
    toastNext();
  };
  toastT = setTimeout(tick, 250);
}
/* Where a toast goes: at the foot of the screen, just above the tab bar and above a bar that sticks to the bottom of
   the screen (the Road's Next step, the simulation's actions), so it never covers the page's title, and within the
   part of the screen the on-screen keyboard leaves (visualViewport). If that would cover the field or control that has
   focus (a name being typed near the foot of the screen), it goes under the top bar instead. Run when a message shows
   and again when the screen, its size, its scroll or the focus changes (features/a11y.js). */
const GAP = 8;
const rectOf = (e) => (e && e.getBoundingClientRect ? e.getBoundingClientRect() : null);
const overlaps = (a, b) => !!(a && b && b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom);
export function placeToast() {
  const n = document.getElementById("toast"); if (!n || n.hidden) return;
  const vv = window.visualViewport;
  let foot = vv ? Math.min(window.innerHeight, vv.offsetTop + vv.height) : window.innerHeight;
  const bars = [document.getElementById("tabs")].concat([...document.querySelectorAll("#view .nextbar, #view .sim-bar")].filter((b) => getComputedStyle(b).position === "sticky"));
  for (const b of bars) { const r = rectOf(b); if (r && r.height && r.top < foot && r.bottom > foot - 48 && r.top > window.innerHeight / 3) foot = Math.min(foot, r.top); }
  n.style.top = "auto"; n.style.bottom = Math.max(GAP, window.innerHeight - foot + GAP) + "px";
  const f = document.activeElement, fr = rectOf(f);
  if (f && f !== document.body && f.id !== "view" && fr && fr.height < window.innerHeight / 2 && overlaps(rectOf(n), fr)) {
    const top = rectOf(document.getElementById("top"));
    n.style.bottom = "auto"; n.style.top = ((top && top.height ? top.bottom : 0) + GAP) + "px";
  }
}
/* A reload the person asked for (another course or species, another language): the new page starts with focus on the
   control named (a CSS selector) or else on its heading, instead of at the top of the document, which would lose
   their place (WCAG 2.4.3). features/a11y.js puts the focus there after the first screen is drawn. */
export const REFOCUS_KEY = "trialrun.refocus";
export function reloadFocused(sel) {
  try { sessionStorage.setItem(REFOCUS_KEY, sel || ""); } catch (e) { /* private mode: a plain reload */ }
  location.reload();
}
/* After an answer moves on to the next question (the breed matcher, the theory test, practice questions), focus goes to
   the new question's heading (id "q-now"), so a screen reader reads the new question, and not only the option that
   now sits where the answered one was (WCAG 2.4.3, 4.1.3). Returns false when there is no question on screen. */
export function focusQuestion() {
  const h = document.getElementById("q-now"); if (!h) return false;
  h.setAttribute("tabindex", "-1");
  try { h.focus(); } catch (e) { /* old browser */ }
  return true;
}
export function focusView() {
  const h = document.querySelector("#view h1, #view h2"); if (!h) return;
  if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
  try { h.focus({ preventScroll: true }); } catch (e) { /* old browser */ }
}

/* ---------- Keeping focus across render() (WCAG 2.4.3, 2.1.1) ----------
   render() replaces the top bar, #view and the tab bar, whether the person moved or something else redrew the screen
   (a sign-in finishing, an account or council portal answer arriving). That would drop keyboard and screen reader
   focus back to the top of the page. focusKey() notes the focused control by its id or data-* attributes, or, if it
   has neither, by its place under the nearest element that has; restoreFocus() puts focus back on the same control
   in the new screen. If that control is now disabled (an answered question), focus goes to the feedback that follows
   it, or else to the next control; if it is gone, or focus was on the screen's heading, to the screen's heading.
   Focus anywhere else (a dialog, the page itself) is left alone, and code that moves focus itself (after render, or
   in an onAfterRender hook) wins. */
const SKIP_DATA = /^data-(wired)$/;
const REDRAWN = "#top, #view, #tabs, #wl-side";   /* #wl-side: the side panel on wide screens (wideLayouts flag; features/devices) */
function keyOf(el) {
  if (el.id) return "#" + CSS.escape(el.id);
  let sel = "";
  for (const at of el.attributes) if (/^data-/.test(at.name) && !SKIP_DATA.test(at.name)) sel += `[${at.name}="${CSS.escape(at.value)}"]`;
  return sel ? el.tagName.toLowerCase() + sel : "";
}
export function focusKey() {
  const a = document.activeElement;
  if (!a || a === document.body || !a.closest || !a.closest(REDRAWN) || a.matches(REDRAWN)) return null;
  const inView = !!a.closest("#view");
  if (a.matches("#view h1, #view h2, #view .kicker, #view [role=status]")) return { sel: "", i: 0, inView, caret: null };
  let sel = keyOf(a);
  /* No key of its own: its place among the same tags under the nearest keyed ancestor inside the redrawn part. */
  if (!sel) for (let up = a.parentElement; up && !up.matches(REDRAWN); up = up.parentElement) { const k = keyOf(up); if (k) { sel = k + " " + a.tagName.toLowerCase(); break; } }
  if (!sel) { const box = a.closest(REDRAWN); sel = "#" + box.id + " " + a.tagName.toLowerCase(); }
  const all = [...document.querySelectorAll(sel)];
  let caret = null; try { if (/^(INPUT|TEXTAREA)$/.test(a.tagName) && a.selectionStart != null) caret = [a.value, a.selectionStart, a.selectionEnd]; } catch (e) { /* no selection on this input type */ }
  return { sel, i: Math.max(0, all.indexOf(a)), inView, caret };
}
const FOCUSABLE = "button, [href], input, select, textarea, summary, [tabindex]:not([tabindex='-1'])";
const usable = (n) => n && !n.disabled && n.getAttribute("aria-hidden") !== "true" && !n.closest("[hidden], [inert]") && n.getClientRects().length > 0;
export function restoreFocus(k) {
  if (!k) return;
  const a = document.activeElement; if (a && a !== document.body && document.contains(a)) return;
  const all = k.sel ? [...document.querySelectorAll(k.sel)] : [], n = all[Math.min(k.i, all.length - 1)];
  const put = (x) => { if (x.matches && !x.matches(FOCUSABLE) && !x.hasAttribute("tabindex")) x.setAttribute("tabindex", "-1"); try { x.focus({ preventScroll: true }); } catch (e) { /* old browser */ } };
  if (usable(n)) { put(n); if (k.caret && n.value === k.caret[0]) try { n.setSelectionRange(k.caret[1], k.caret[2]); } catch (e) { /* not a text field */ } return; }
  if (n) {
    const view = document.getElementById("view"), walk = document.createTreeWalker(view || document.body, NodeFilter.SHOW_ELEMENT);
    walk.currentNode = n; let x;
    while ((x = walk.nextNode())) {
      if (x.matches("[role=status], [role=alert], .ok, .alert") && x.getClientRects().length) return put(x);
      if (x.matches(FOCUSABLE) && usable(x)) return put(x);
    }
  }
  focusView();
}

/* ---------- Screen reader announcements ----------
   One polite live region for short messages that have no place on screen of their own (time left in the hazard
   room, the newest line of the trial log). announceNew(key, text) says text only when it differs from the last one
   said for that key, so a log redrawn every hour is not read out again. */
const said = {};
export function announce(msg) {
  if (!msg) return;
  let n = document.getElementById("a11y-live");
  if (!n) { n = document.createElement("div"); n.id = "a11y-live"; n.className = "sr-only"; n.setAttribute("role", "status"); n.setAttribute("aria-live", "polite"); document.body.appendChild(n); }
  n.textContent = ""; setTimeout(() => { n.textContent = msg; }, 50);
}
export function announceNew(key, text) { if (!text || said[key] === text) return; const first = !(key in said); said[key] = text; if (!first) announce(text); }
