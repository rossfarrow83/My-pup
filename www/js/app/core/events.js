/* One delegated listener per event type. Features register what they handle in registry.js:
   registerClick and registerAction for buttons, onInput and onChange for form fields. */
import { ACTIONS, CHANGES, CLICKS, INPUTS, RENDER } from "./registry.js";
import { render } from "./router.js";
import { save } from "./state.js";
import { $ } from "./ui.js";

export function installEvents() {
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
    for (const h of CLICKS) if (h.when(d, b, e)) return h.fn(d, b, e);
    const a = ACTIONS[d.act]; if (!a) return;
    if (a.fn(d, b, e) !== RENDER) return;
    save(); render();
    if (a.top) $("#view").scrollTop = 0;
  });
  const delegate = (type, list) => document.addEventListener(type, (e) => {
    const el = e.target; if (!el || !el.matches) return;
    for (const h of list) if (el.matches(h.selector)) return h.fn(el, e);
  });
  delegate("input", INPUTS);
  delegate("change", CHANGES);
}
