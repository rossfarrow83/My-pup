/* Collars, a bandana and a bed. Cosmetic, unlocked by stops on the road. Nothing is for sale. */
import { registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { bedSvg } from "./drawing.js";
import { ageText, pupWeeks } from "./growth.js";
import { stopsDone } from "../road.js";

/* Accessories are cosmetic and unlock with stops on the road. Nothing is for sale. */
export const ACC = [
  { id: "red", kind: "collar", t: "Red collar", c: "#C8202F", need: 0 },
  { id: "green", kind: "collar", t: "Green collar", c: "#2F6B4F", need: 2 },
  { id: "blue", kind: "collar", t: "Blue collar", c: "#2D5DA8", need: 4 },
  { id: "bandana", kind: "bandana", t: "Yellow bandana", c: "#F2C230", need: 6 },
  { id: "bed", kind: "bed", t: "A comfy bed", need: 8 }
];
export const accOn = (a) => stopsDone() >= a.need;
export function meExtrasPup() {
  const P = S.pup, n = stopsDone();
  const btn = (a) => { const on = accOn(a), sel = a.kind === "collar" ? P.collar === a.id : !!P[a.id];
    return `<button class="acc ${sel ? "sel" : ""}" data-acc="${a.id}" aria-pressed="${on && sel}" ${on ? "" : "disabled"}>${a.kind === "collar" ? `<i style="background:${a.c}"></i>` : a.kind === "bandana" ? `<i class="tri" style="border-top-color:${a.c}"></i>` : bedSvg()}<span>${esc(a.t)}</span><small>${on ? (sel ? "On" : "Off") : "After " + a.need + " stops"}</small></button>`; };
  return `<p class="small" style="margin-top:6px"><b>Accessories</b> · ${ageText(pupWeeks())}</p><div class="accs" role="group" aria-label="Accessories">${ACC.map(btn).join("")}</div><p class="small">Accessories unlock as you go along the road (${n} of 10 stops). They are just for fun and never for sale.</p>`;
}
registerClick((d) => d.acc, (d, b, e) => {
  const a = ACC.find((x) => x.id === d.acc); if (!a || !accOn(a)) return; if (a.kind === "collar") S.pup.collar = S.pup.collar === a.id ? "" : a.id; else S.pup[a.id] = !S.pup[a.id]; save(); render(); const f = $(`[data-acc="${a.id}"]`); if (f) f.focus(); return;
}, 60);
