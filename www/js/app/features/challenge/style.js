/* Styles for the weekend challenge (weekendChallenge flag), added to the page by index.js only when the flag is on.
   Colours come from the brand variables, so dark mode follows them; nothing moves, so reduced motion needs nothing; the
   code and the link wrap at 320 px. */
export const CH_CSS = `
.ch-code { font-size: 1.05rem; }
.ch-code-v { font-weight: 800; letter-spacing: 0.08em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.ch-verdict { font-size: 1.25rem; font-weight: 800; margin: 6px 0 10px; overflow-wrap: anywhere; }
.ch-lines, .ch-sits { padding-left: 1.2em; }
.ch-sits > li { margin-bottom: 10px; }
.ch-sits ul { padding-left: 1.1em; }
.ch-bad { color: var(--ink); font-weight: 700; border-left: 6px solid var(--sun); padding-left: 8px; }
.ch-link input, #ch-code-in { width: 100%; max-width: 100%; box-sizing: border-box; min-height: 44px; font-size: 1rem; }
#ch-code-in { text-transform: uppercase; letter-spacing: 0.08em; max-width: 16em; }
.ch-intro .btn, .ch-result .btn { max-width: 100%; white-space: normal; }
#ch-share-out p { overflow-wrap: anywhere; }
`;
