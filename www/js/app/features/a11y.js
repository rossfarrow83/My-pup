/* Accessibility helpers that belong to no single feature (docs/accessibility.md, notes: docs/code-notes.md). */
import { addStrings } from "../core/content.js";
import { ENGLISH_SHOWN, LOCALE } from "../core/i18n.js";
import { onAfterRender, onBoot } from "../core/registry.js";
import { REFOCUS_KEY, focusView, placeToast, toastAt, toastNext } from "../core/ui.js";

addStrings("a11y");

const STICKY = ".nextbar, .sim-bar";
export function unobscure(el) {
  const view = document.getElementById("view");
  /* Not #view itself (focusView() puts focus there after a change of screen; the bar always overlaps it), and not
     something taller than the visible part of #view, which no scroll could clear. */
  if (!view || !el || el === view || !view.contains(el) || el.closest(STICKY)) return 0;
  const r = el.getBoundingClientRect();
  if (r.height >= view.clientHeight / 2) return 0;
  let need = 0;
  for (const bar of view.querySelectorAll(STICKY)) {
    if (getComputedStyle(bar).position !== "sticky") continue;
    const b = bar.getBoundingClientRect();
    if (b.height && r.bottom > b.top && r.top < b.bottom) need = Math.max(need, r.bottom - b.top + 8);
  }
  if (need) view.scrollTop += need;
  return need;
}
/* Whether the toast on show covers part of el, a control the keyboard has moved to (not a heading that focus was put
   on when a screen opened, which the toast often sits over), once the toast has been up for a second. */
const CONTROL = "button, [href], input, select, textarea, summary, [tabindex]:not([tabindex='-1'])";
export function toastCovers(el) {
  const n = document.getElementById("toast");
  if (!n || n.hidden || Date.now() - toastAt < 1000 || !el || !el.matches || !el.matches(CONTROL)) return false;
  try { if (!el.matches(":focus-visible")) return false; } catch (e) { /* old browser: no :focus-visible */ }
  const a = n.getBoundingClientRect(), b = el.getBoundingClientRect();
  return a.width > 1 && b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}
let placing = 0;
const placeSoon = () => { if (!placing) placing = requestAnimationFrame(() => { placing = 0; placeToast(); }); };
onBoot(() => {
  document.addEventListener("focusin", (e) => { requestAnimationFrame(() => { unobscure(e.target); placeToast(); if (toastCovers(e.target)) toastNext(); }); });
  window.addEventListener("resize", placeSoon);
  if (window.visualViewport) { visualViewport.addEventListener("resize", placeSoon); visualViewport.addEventListener("scroll", placeSoon); }
  document.addEventListener("scroll", placeSoon, true);
});
onAfterRender(placeToast);
/* After a reload the person asked for (core/ui.js reloadFocused), focus where they were. The control named may come
   with a screen that loads after the first one (Me), so it is looked for again on the next few draws, as long as the
   person has not moved focus themselves. */
let refocus, refocusTries = 0;
try { refocus = sessionStorage.getItem(REFOCUS_KEY); sessionStorage.removeItem(REFOCUS_KEY); } catch (e) { refocus = null; }
onAfterRender(() => {
  if (refocus == null) return;
  const a = document.activeElement;
  if (refocusTries++ > 0 && a && a !== document.body && !a.matches("#view h1, #view h2")) { refocus = null; return; }
  const sel = refocus, el = sel ? document.querySelector(sel) : null;
  /* a moment later: a screen that has just finished loading moves focus to its heading first (main.js) */
  if (el) { refocus = null; setTimeout(() => { const n = el.isConnected ? el : document.querySelector(sel); if (n) n.focus(); }, 0); return; }
  focusView();
  if (!refocus || refocusTries >= 8) refocus = null;
}, 950);

/* ---------- English text in a German or Welsh page ---------- */
const NOT_TEXT = "svg, script, style, textarea, [contenteditable]";
const englishAlready = (e) => { const l = e.closest("[lang]"); return !!(l && /^en\b/i.test(l.getAttribute("lang"))); };
let longOnes = [], longSize = -1;
/* Noted text long enough to look for inside a longer sentence (shorter text is matched only as a whole). */
const longList = () => {
  if (longSize !== ENGLISH_SHOWN.size) { longSize = ENGLISH_SHOWN.size; longOnes = [...ENGLISH_SHOWN].filter((s) => s.length >= 12 && s.includes(" ") && !/[{<]/.test(s)).sort((a, b) => b.length - a.length); }
  return longOnes;
};
function wrapEnglish(node, start, len) {
  const mid = start ? node.splitText(start) : node;
  if (len < mid.nodeValue.length) mid.splitText(len);
  const span = document.createElement("span"); span.setAttribute("lang", "en");
  mid.replaceWith(span); span.appendChild(mid);
}
export function markEnglish(root) {
  if (!ENGLISH_SHOWN.size || LOCALE.id === "en" || !root) return;
  const texts = [];
  if (root.nodeType === 3) texts.push(root);
  else if (root.nodeType === 1) { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) texts.push(n); }
  for (const n of texts) {
    const p = n.parentElement, v = n.nodeValue, tv = v.trim();
    if (!p || tv.length < 2 || !n.isConnected || p.closest(NOT_TEXT) || englishAlready(p)) continue;
    if (ENGLISH_SHOWN.has(tv)) { if (p.tagName === "OPTION") p.setAttribute("lang", "en"); else wrapEnglish(n, v.indexOf(tv), tv.length); continue; }
    if (tv.length < 12) continue;
    for (const s of longList()) { const i = v.indexOf(s); if (i >= 0) { wrapEnglish(n, i, s.length); break; } }
  }
}
onBoot(() => {
  if (LOCALE.id === "en" || typeof MutationObserver === "undefined") return;
  markEnglish(document.body);
  /* The rest of a text node split by wrapEnglish() comes back here as a new node, so a sentence with two English
     pieces gets both. */
  new MutationObserver((recs) => {
    if (!ENGLISH_SHOWN.size) return;
    for (const r of recs) { if (r.type === "characterData") markEnglish(r.target); else for (const n of r.addedNodes) markEnglish(n); }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
});
