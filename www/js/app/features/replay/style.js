/* Styles for the replay (replay flag), added to the page only when the flag is on, so nothing is fetched or drawn
   otherwise (and the single-file build needs no extra stylesheet). Colours come from the brand variables, so dark mode
   follows them. Every mark has its own shape as well as its colour (WCAG 1.4.1), and the key lists them in words. */
const CSS = `
.rp-lanes { position: relative; padding: 2px 0 4px; border-radius: 10px; cursor: pointer; overflow-x: auto; overscroll-behavior-x: contain; }
.rp-lanes:focus-visible { outline: 3px solid var(--sun); outline-offset: 4px; }
.rp-vis { position: relative; min-width: 960px; } /* about 40 px an hour: the day scrolls sideways in its own box on a phone */
.rp-axis { position: relative; height: 16px; font-size: 0.75rem; color: var(--muted); }
.rp-axis span { position: absolute; top: 0; transform: translateX(-50%); white-space: nowrap; }
.rp-axis span:first-child { transform: none; }
.rp-axis span:last-child { transform: translateX(-100%); }
.rp-lane { margin-top: 6px; }
.rp-name { position: sticky; left: 0; z-index: 1; display: inline-block; margin: 0 0 2px; padding-right: 6px; background: var(--surface); font-size: 0.875rem; font-weight: 700; }
.rp-track { position: relative; height: 40px; background: var(--paper); border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.rp-m, .rp-r { position: absolute; display: block; box-sizing: border-box; }
.rp-m { top: 4px; width: 10px; height: 10px; transform: translateX(-50%); }
.rp-r { bottom: 3px; height: 9px; min-width: 3px; border-radius: 3px; }
.rp-act { background: var(--ink); border-radius: 50%; }
.rp-trip { background: var(--green); border: 1px solid var(--ink); }
.rp-meal { background: #B8691F; border-radius: 0 0 7px 7px; height: 7px; top: 6px; }
.rp-dec { background: var(--ink); width: 9px; height: 9px; transform: translateX(-50%) rotate(45deg); }
.rp-out { top: 16px; border: 2px solid var(--green); border-radius: 50%; background: transparent; }
.rp-acc { top: 15px; width: 12px; height: 11px; background: var(--red); clip-path: polygon(50% 0, 100% 100%, 0 100%); }
.rp-sig { top: 15px; width: 4px; height: 11px; background: var(--sun); border: 1px solid var(--ink); }
.rp-nap { background: #5F82AD; }
.rp-uns { background: repeating-linear-gradient(45deg, var(--red) 0 2px, transparent 2px 5px); border: 1px solid var(--red); }
.rp-alone { background: transparent; border: 2px dotted var(--muted); }
.rp-plan { position: absolute; top: 0; bottom: 0; right: 0; background: repeating-linear-gradient(-45deg, rgba(128, 128, 128, 0.18) 0 4px, transparent 4px 8px); border-left: 1px dashed var(--muted); }
.rp-plan i { position: absolute; right: 3px; top: 1px; font-size: 0.625rem; font-style: normal; color: var(--muted); white-space: nowrap; }
.rp-strip { display: block; width: 100%; height: 14px; margin-top: 2px; }
.rp-need0, .rp-calm0 { fill: var(--line); }
.rp-need1 { fill: #C27A2C; }
.rp-calm1 { fill: #8C6A4A; }
.rp-need2, .rp-calm2 { fill: var(--red); }
.rp-cursor { position: absolute; top: 14px; bottom: 0; width: 0; border-left: 3px solid var(--ink); transform: translateX(-1.5px); pointer-events: none; box-shadow: 0 0 0 1px var(--sun); }
.rp-legend { margin-top: 6px; }
.rp-legend summary { cursor: pointer; font-weight: 700; min-height: 24px; }
.rp-legend ul { list-style: none; margin: 8px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 6px 12px; }
.rp-legend li { display: flex; align-items: center; gap: 8px; font-size: 0.875rem; }
.rp-legend .rp-key { position: relative; top: auto; left: auto; bottom: auto; transform: none; flex: none; }
.rp-legend .rp-key.rp-dec { transform: rotate(45deg); }
.rp-legend .rp-key.rp-r { width: 22px; }
.rp-big { margin: 0; padding-left: 22px; display: flex; flex-direction: column; gap: 10px; }
.rp-big p { margin: 0 0 4px; }
.rp-big .btn, .rp-table .btn { width: auto; min-height: 36px; margin: 0; padding: 4px 12px; }
#rp-detail h3 { margin: 6px 0 0; font-size: 1rem; }
#rp-detail ul { margin: 0; padding-left: 20px; }
.rp-body { display: grid; grid-template-columns: auto 1fr; gap: 2px 12px; margin: 0; }
.rp-body dt { font-weight: 700; }
.rp-body dd { margin: 0; }
.rp-outcome { width: 100%; border-collapse: collapse; }
.rp-outcome th, .rp-outcome td { padding: 4px 6px; border-bottom: 1px solid var(--line); text-align: left; }
.rp-outcome .n { text-align: right; }
.rp-try { background: var(--green-soft); border-radius: 10px; padding: 8px 12px; }
.rp-scenes { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.rp-scene-w { margin: 0; }
.rp-scene-w figcaption { margin-top: 4px; text-align: center; }
.sim-scene.rp-scene { height: 150px; touch-action: auto; }
.rp-bg { position: absolute; inset: 0; }
.rp-bg .sim-bg { width: 100%; height: 100%; display: block; }
.sim-pup.rp-pup { left: calc(50% - 48px); width: 96px; cursor: default; touch-action: auto; }
.rp-steps { display: flex; flex-wrap: wrap; gap: 8px; }
.rp-steps .btn { flex: 1 1 auto; width: auto; min-height: 44px; margin: 0; padding: 8px 12px; white-space: nowrap; }
.rp-table { overflow-x: auto; }
.rp-table table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
.rp-table th, .rp-table td { padding: 6px 4px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
.rp-table tr[aria-current="true"] { background: var(--green-soft); }
.rp-table tr[aria-current="true"] th { box-shadow: inset 4px 0 0 var(--green); padding-left: 8px; }
@media (max-width: 360px) { .rp-scenes { grid-template-columns: 1fr; } .rp-table table { font-size: 0.8125rem; } }
`;
export function addStyle() {
  if (typeof document === "undefined" || document.getElementById("rp-style")) return;
  const s = document.createElement("style");
  s.id = "rp-style"; s.textContent = CSS;
  document.head.appendChild(s);
}
