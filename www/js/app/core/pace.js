/* Speed: Slow, Normal or Fast. Every timed part (trial clock, hazard room, reading clips, games) stretches with it. */
import { t, whenStrings } from "./i18n.js";
import { registerClick } from "./registry.js";
import { render } from "./router.js";
import { S, save } from "./state.js";
import { $ } from "./ui.js";

/* Timed parts run at the chosen speed. The multiplier stretches every delay; the hazard room gets more seconds. */
export const PACE = { slow: { m: 2.5, label: "", hz: 90 }, normal: { m: 1.5, label: "", hz: 60 }, fast: { m: 0.75, label: "", hz: 40 } };
whenStrings(() => { for (const k in PACE) PACE[k].label = t("pace." + k); });
export const pace = () => PACE[S.pace] || PACE.normal;

/* ---------- Speed, sound and feedback ---------- */
export function paceHtml(note) {
  return `<div><div class="seg pace" role="group" aria-label="${t("pace.speed")}">${Object.keys(PACE).map((k) => `<button class="btn opt ${S.pace === k ? "sel" : ""}" data-pace="${k}" aria-pressed="${S.pace === k}">${PACE[k].label}</button>`).join("")}</div>${note ? `<p class="small">${note}</p>` : ""}</div>`;
}
registerClick((d) => d.pace, (d, b, e) => {
  if (PACE[d.pace] && S.pace !== d.pace) { S.pace = d.pace; save(); render(); const n = $(`[data-pace="${d.pace}"]`); if (n) n.focus(); } return;
}, 180);
