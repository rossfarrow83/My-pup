/* Styles for draft lesson clips (lessonClips flag), added to the page only when the module loads (after the Road), so
   nothing is fetched or drawn otherwise. Colours come from the brand variables, so dark mode follows them. The poster
   button and the player fit the card's width; nothing scrolls sideways at 320 px. */
const CSS = `
.lclip { margin: 12px 0 0; display: grid; gap: 8px; min-width: 0; }
.lclip-badge { margin: 0; }
.lclip-badge span { display: inline-block; max-width: 100%; padding: 4px 10px; border: 2px solid var(--ink); border-left-width: 8px; border-left-color: var(--sun); border-radius: 8px; background: var(--surface); color: var(--ink); font-size: 0.875rem; font-weight: 700; line-height: 1.3; overflow-wrap: anywhere; }
.lclip-review { margin: 0; }
.lclip-play { display: grid; width: 100%; padding: 0; margin: 0; border: 2px solid var(--line); border-radius: 12px; overflow: hidden; background: var(--surface); color: var(--ink); font: inherit; cursor: pointer; text-align: left; }
.lclip-play img { display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; object-fit: cover; background: #000; }
.lclip-play img[hidden] { display: none; }
.lclip-label { display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 8px 12px; font-weight: 700; overflow-wrap: anywhere; }
.lclip-label svg { flex: 0 0 auto; color: var(--green); }
.lclip-play:hover { border-color: var(--ink); }
.lclip-play:focus-visible, .lclip-video:focus-visible, .lclip-tx:focus-visible { outline: 3px solid var(--sun); outline-offset: 2px; }
.lclip-video { display: block; width: 100%; max-height: 70vh; border-radius: 10px; background: #000; }
.lclip-note, .lclip-err { margin: 0; }
.lclip-err:empty { display: none; }
.lclip-credit { margin: 6px 0 0; color: var(--muted); }
.lclip-txbtn { justify-self: start; margin: 0; }
.lclip-tx { white-space: normal; }
.lclip-tx p { margin: 0 0 6px; }
@media (prefers-reduced-motion: reduce) { .lclip-play, .lclip-play * { transition: none !important; animation: none !important; } }
`;
export function addStyle() {
  if (typeof document === "undefined" || document.getElementById("lclip-style")) return;
  const s = document.createElement("style");
  s.id = "lclip-style"; s.textContent = CSS;
  document.head.appendChild(s);
}
