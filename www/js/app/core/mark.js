/* The mark: an L-plate that flips over to a P-plate. Shapes and colours come from brand.json (mark). */
import { BRAND } from "./brand.js";
import { t } from "./i18n.js";
export const plateSvg = (k, label) => { const M = BRAND.mark, P = M.paths;
  return `<svg viewBox="3 5 60 60" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}><path d="${P.box}" fill="${M.plate}" stroke="${M.outline}" stroke-width="5"/><path d="${k === "P" ? P.passed : P.learner}" fill="${k === "P" ? M.passed : M.learner}" fill-rule="evenodd"/></svg>`; };
export const flipHtml = (on, cls, label) => `<div class="flip ${cls || ""} ${on ? "on" : ""}" role="img" aria-label="${label || (on ? t("mark.p_plate_passed") : t("mark.l_plate_learner_owner"))}"><div class="flip-in"><div class="face front">${plateSvg("L")}</div><div class="face back">${plateSvg("P")}</div></div></div>`;
