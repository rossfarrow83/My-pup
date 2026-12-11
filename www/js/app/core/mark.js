/* The mark: an L-plate that flips over to a P-plate. */
/* The mark: an L-plate that flips over to a P-plate (Paw Permit concept 2, drawn square). */
export const PLATE_BOX = "M16 8H50A10 10 0 0 1 60 18V52A10 10 0 0 1 50 62H16A10 10 0 0 1 6 52V18A10 10 0 0 1 16 8Z";
export const PLATE_L = "M17 18H27V38H41V48H17Z";
export const PLATE_P = "M21.5 19H32.38A11.2 11.2 0 0 1 32.38 41.4H32V51H21.5ZM32 27.4V33H32.38A2.8 2.8 0 0 0 32.38 27.4Z";
export const plateSvg = (k, label) => `<svg viewBox="3 5 60 60" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}><path d="${PLATE_BOX}" fill="#FFFFFF" stroke="#17201B" stroke-width="5"/><path d="${k === "P" ? PLATE_P : PLATE_L}" fill="${k === "P" ? "#2F6B4F" : "#C8202F"}" fill-rule="evenodd"/></svg>`;
export const flipHtml = (on, cls, label) => `<div class="flip ${cls || ""} ${on ? "on" : ""}" role="img" aria-label="${label || (on ? "P-plate: passed" : "L-plate: learner owner")}"><div class="flip-in"><div class="face front">${plateSvg("L")}</div><div class="face back">${plateSvg("P")}</div></div></div>`;
