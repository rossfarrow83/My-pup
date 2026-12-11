/* Accessibility helpers that belong to no single feature (docs/accessibility.md).
   - Wording for the accessibility fixes: strings-a11y.json (not translated yet; English is used until it is).
   - Focus not obscured (WCAG 2.4.11): the Road's Next step bar and the simulation's action bar stick to the bottom
     of #view. When the keyboard moves focus to something underneath one of them, #view scrolls just enough to show it. */
import { addStrings } from "../core/content.js";
import { onBoot } from "../core/registry.js";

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
onBoot(() => {
  document.addEventListener("focusin", (e) => { requestAnimationFrame(() => unobscure(e.target)); });
});
