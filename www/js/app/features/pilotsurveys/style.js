/* Styles for the pilot surveys (pilotSurveys flag), added to the page only when the module loads (after the Road), so
   nothing is fetched or drawn otherwise. Colours come from the brand variables, so dark mode follows them. Everything
   wraps at 320 px; nothing moves or animates (the progress bar has no transition). */
const CSS = `
.psv-offer { border-left: 6px solid var(--green); }
.psv-offer h3 { margin-top: 0; }
.psv-form { display: flex; flex-direction: column; gap: 14px; }
.psv-q { border: 0; margin: 0; padding: 0; min-width: 0; }
.psv-q > legend, .psv-legend { display: block; font-weight: 700; padding: 0; margin-bottom: 8px; overflow-wrap: anywhere; }
.psv-progress { display: block; font-size: 0.875rem; font-weight: 700; color: var(--muted); margin-bottom: 4px; }
.psv-bar { height: 8px; border-radius: 4px; background: var(--line); overflow: hidden; margin: 0 0 12px; }
.psv-bar span { display: block; height: 100%; background: var(--green); }
.psv-opts { display: flex; flex-direction: column; gap: 2px; }
.psv-opts label.check { font-weight: 400; overflow-wrap: anywhere; }
.psv-extra { display: flex; flex-direction: column; gap: 4px; }
.psv-extra label { font-weight: 700; }
.psv-form textarea, .psv-form input[type="number"] { font: inherit; width: 100%; box-sizing: border-box; min-height: 44px; padding: 10px 12px; border-radius: 10px; border: 2px solid var(--line); background: var(--surface); color: var(--ink); }
.psv-form input[type="number"] { max-width: 160px; }
.psv-form textarea:focus-visible, .psv-form input[type="number"]:focus-visible { outline: 3px solid var(--sun); outline-offset: 2px; }
.psv-form p.small { margin: 0; }
.psv-count { color: var(--muted); }
.psv-row { border: 0; margin: 0 0 10px; padding: 0; min-width: 0; }
.psv-row > legend { font-weight: 400; padding: 0; margin-bottom: 4px; overflow-wrap: anywhere; }
.psv-scale { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 4px; }
.psv-scale label { position: relative; min-width: 0; }
.psv-scale label.psv-word { grid-column: 1 / -1; }
.psv-scale input { position: absolute; opacity: 0; inset: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
.psv-scale label > span { display: grid; place-items: center; min-height: 44px; padding: 0 6px; border: 2px solid var(--line); border-radius: 10px; background: var(--surface); color: var(--ink); font-weight: 700; text-align: center; overflow-wrap: anywhere; }
.psv-scale input:checked + span { border-color: var(--green); background: var(--green-soft); }
.psv-scale input:focus-visible + span { outline: 3px solid var(--sun); outline-offset: 2px; }
.psv-ends { display: flex; justify-content: space-between; gap: 8px; }
.psv-note { border-left: 4px solid var(--sun); padding-left: 8px; }
.psv-nav { gap: 8px; }
.psv-me-row { border-top: 1px solid var(--line); padding-top: 8px; margin-top: 8px; }
.psv-me-row p { margin: 0 0 6px; }
@media (prefers-reduced-motion: reduce) { .psv-form *, .psv-offer * { transition: none !important; animation: none !important; } }
`;
export function addStyle() {
  if (typeof document === "undefined" || document.getElementById("psv-style")) return;
  const s = document.createElement("style");
  s.id = "psv-style"; s.textContent = CSS;
  document.head.appendChild(s);
}
