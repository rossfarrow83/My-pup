/* Collars, a bandana and a bed. Cosmetic, unlocked by stops on the road. Nothing is for sale. */
import { onContent } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { stopsDone } from "../road.js";
import { bedSvg } from "./drawing.js";
import { ageText, pupWeeks } from "./growth.js";

/* Accessories are cosmetic and unlock with stops on the road. Nothing is for sale. */
/* What each accessory is and how many stops unlock it. Names: content/en/puppy.json. */
const ACC_RULES = { red: { kind: "collar", c: "#C8202F", need: 0 }, green: { kind: "collar", c: "#2F6B4F", need: 2 }, blue: { kind: "collar", c: "#2D5DA8", need: 4 }, bandana: { kind: "bandana", c: "#F2C230", need: 6 }, bed: { kind: "bed", need: 8 } };
export const ACC = [];
onContent("puppy", (c) => { for (const x of c.accessories) { const r = ACC_RULES[x.id]; if (!r) continue; const a = { id: x.id, kind: r.kind, t: x.name }; if (r.c) a.c = r.c; a.need = r.need; ACC.push(a); } });
export const accOn = (a) => stopsDone() >= a.need;
export function meExtrasPup() {
  const P = S.pup, n = stopsDone();
  const btn = (a) => { const on = accOn(a), sel = a.kind === "collar" ? P.collar === a.id : !!P[a.id];
    return `<button class="acc ${sel ? "sel" : ""}" data-acc="${a.id}" aria-pressed="${on && sel}" ${on ? "" : "disabled"}>${a.kind === "collar" ? `<i style="background:${a.c}"></i>` : a.kind === "bandana" ? `<i class="tri" style="border-top-color:${a.c}"></i>` : bedSvg()}<span>${esc(a.t)}</span><small>${on ? (sel ? t("puppy.accessories.on") : t("puppy.accessories.off")) : t("puppy.accessories.after_stops", { count: a.need })}</small></button>`; };
  return `<p class="small" style="margin-top:6px"><b>${t("puppy.accessories.accessories")}</b> · ${ageText(pupWeeks())}</p><div class="accs" role="group" aria-label="${t("puppy.accessories.accessories")}">${ACC.map(btn).join("")}</div><p class="small">${t("puppy.accessories.accessories_unlock_as_you_go", { n })}</p>`;
}
registerClick((d) => d.acc, (d, b, e) => {
  const a = ACC.find((x) => x.id === d.acc); if (!a || !accOn(a)) return; if (a.kind === "collar") S.pup.collar = S.pup.collar === a.id ? "" : a.id; else S.pup[a.id] = !S.pup[a.id]; save(); render(); const f = $(`[data-acc="${a.id}"]`); if (f) f.focus(); return;
}, 60);
