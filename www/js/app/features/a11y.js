/* Accessibility helpers that belong to no single feature (docs/accessibility.md).
   - Wording for the accessibility fixes: strings-a11y.json (German and Welsh drafts in content/de and content/cy).
   - Focus not obscured (WCAG 2.4.11): the Road's Next step bar and the simulation's action bar stick to the bottom
     of #view. When the keyboard moves focus to something underneath one of them, #view scrolls just enough to show it.
     A toast (core/ui.js) that covers the newly focused control goes early: it has been read out already. */
import { addStrings } from "../core/content.js";
import { onBoot } from "../core/registry.js";
import { toastAt, toastNext } from "../core/ui.js";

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
onBoot(() => {
  document.addEventListener("focusin", (e) => { requestAnimationFrame(() => { unobscure(e.target); if (toastCovers(e.target)) toastNext(); }); });
});
