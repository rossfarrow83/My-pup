/* Styles for Listen (podcasts flag), added to the page only when the flag is on, so nothing is fetched or drawn
   otherwise. Colours come from the brand variables, so dark mode follows them. The transcript sits beside the player
   on a wide screen and under it on a phone; nothing scrolls sideways at 320 px. */
const CSS = `
.pc-wrap { display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr); }
@media (min-width: 900px) { .pc-wrap.pc-two { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; } .pc-wrap.pc-two .pc-tx { position: sticky; top: 8px; } }
.pc-eps { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.pc-eps li { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; border-top: 1px solid var(--line); padding-top: 10px; }
.pc-eps li:first-child { border-top: 0; padding-top: 0; }
.pc-eps .grow { flex: 1 1 200px; min-width: 0; overflow-wrap: anywhere; }
.pc-eps .btn { margin: 0; flex: 0 0 auto; }
.pc-player h2, .pc-tx h2 { margin-top: 0; }
.pc-player h3 { font-size: 1rem; margin: 14px 0 6px; }
.pc-ctl { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.pc-ctl .btn { margin: 0; min-height: 44px; padding: 6px 14px; flex: 0 0 auto; }
.pc-ctl .btn.pc-play { min-width: 96px; }
.pc-seek { display: grid; gap: 4px; margin: 10px 0; }
.pc-seek input[type="range"] { width: 100%; min-height: 32px; accent-color: var(--green); }
.pc-seek input[type="range"]:focus-visible, .pc-tx input:focus-visible, .pc-follow input:focus-visible, .pc-at:focus-visible, .pc-ch:focus-visible, .pc-keys summary:focus-visible { outline: 3px solid var(--sun); outline-offset: 2px; }
.pc-time { font-variant-numeric: tabular-nums; }
.pc-sets { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); margin-top: 10px; }
.pc-sets label { display: grid; gap: 4px; font-size: 0.875rem; font-weight: 700; }
.pc-chaps { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.pc-ch { font: inherit; display: flex; gap: 10px; width: 100%; text-align: left; align-items: baseline; padding: 8px 10px; min-height: 44px; border: 2px solid var(--line); border-radius: 10px; background: var(--surface); color: var(--ink); cursor: pointer; }
.pc-ch[aria-current="true"] { border-color: var(--green); background: var(--green-soft); font-weight: 700; }
.pc-ch .pc-t, .pc-at { font-variant-numeric: tabular-nums; }
.pc-guests { margin: 0; padding-left: 20px; display: grid; gap: 6px; }
.pc-tx .pc-q { display: grid; gap: 4px; font-weight: 700; font-size: 0.875rem; }
.pc-tx input[type="search"] { font: inherit; width: 100%; padding: 10px 12px; min-height: 44px; border-radius: 10px; border: 2px solid var(--line); background: var(--surface); color: var(--ink); }
.pc-follow { display: flex; gap: 8px; align-items: center; min-height: 44px; font-size: 0.875rem; }
.pc-follow input { width: 22px; height: 22px; accent-color: var(--green); }
.pc-cues { max-height: 60vh; overflow-y: auto; border: 1px solid var(--line); border-radius: 10px; padding: 6px 10px; background: var(--paper); overscroll-behavior: contain; }
.pc-cue { margin: 0; padding: 6px 4px; border-radius: 6px; overflow-wrap: anywhere; }
.pc-cue.pc-on { background: var(--green-soft); box-shadow: inset 4px 0 0 var(--green); }
.pc-cue.pc-on .pc-at { color: var(--ink); }
.pc-cue .pc-who { font-weight: 700; }
.pc-at { font: inherit; font-size: 0.8125rem; font-weight: 700; color: var(--green); background: none; border: 1px solid transparent; border-radius: 6px; padding: 2px 6px; min-height: 24px; min-width: 24px; cursor: pointer; text-decoration: underline; }
.pc-cue mark { background: var(--sun); color: #17201B; border-radius: 2px; }
.pc-keys { margin-top: 10px; font-size: 0.875rem; }
.pc-keys summary { cursor: pointer; min-height: 32px; font-weight: 700; }
.pc-keys kbd { font: inherit; font-weight: 700; border: 1px solid var(--line); border-radius: 4px; padding: 0 5px; background: var(--paper); }
#pc-msg:empty, #pc-sleep-left:empty { margin: 0; }
@media (prefers-reduced-motion: reduce) { .pc-cues { scroll-behavior: auto; } }
`;
export function addStyle() {
  if (typeof document === "undefined" || document.getElementById("pc-style")) return;
  const s = document.createElement("style");
  s.id = "pc-style"; s.textContent = CSS;
  document.head.appendChild(s);
}
