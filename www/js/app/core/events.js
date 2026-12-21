/* One delegated listener per event type. Features register what they handle in registry.js:
   registerClick and registerAction for buttons, onInput and onChange for form fields.
   A tap on a button that nothing has registered yet, while modules are still loading after the first screen (the
   course's screens, and the flag-gated features marked after: core/lazy.js), is kept: the button is marked busy and
   the tap is handled once they are in (a "Next step" on the Road that starts a game or a lesson, for one). */
import { laterLoaded, laterPending } from "./lazy.js";
import { ACTIONS, CHANGES, CLICKS, INPUTS, RENDER } from "./registry.js";
import { render } from "./router.js";
import { save } from "./state.js";
import { $ } from "./ui.js";

/* Handles a click on button b; false when nothing has registered it. */
function handle(b, e) {
  const d = b.dataset;
  for (const h of CLICKS) if (h.when(d, b, e)) { h.fn(d, b, e); return true; }
  const a = ACTIONS[d.act]; if (!a) return false;
  if (a.fn(d, b, e) !== RENDER) return true;
  save(); render();
  if (a.top) $("#view").scrollTop = 0;
  return true;
}

export function installEvents() {
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (handle(b, e) || !laterPending() || !Object.keys(b.dataset).length || b.hasAttribute("aria-busy")) return;
    b.setAttribute("aria-busy", "true");
    laterLoaded.then(() => { b.removeAttribute("aria-busy"); if (b.isConnected) handle(b, e); }, () => b.removeAttribute("aria-busy"));
  });
  const delegate = (type, list) => document.addEventListener(type, (e) => {
    const el = e.target; if (!el || !el.matches) return;
    for (const h of list) if (el.matches(h.selector)) return h.fn(el, e);
  });
  delegate("input", INPUTS);
  delegate("change", CHANGES);
}
