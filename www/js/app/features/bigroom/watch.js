/* The game's bigger room, on a window that starts narrower than 900 px (bigRoom flag, with wideLayouts;
   docs/bigroom.md). main.js loads features/bigroom/index.js and css/bigroom.css after the first screen only on a window
   900 px wide or more; on a narrower one this small module loads instead (after the Road, never before it) and brings
   them in the moment the window is that wide (a foldable opened, a tablet turned, a window widened), without redrawing
   the screen or a game under way: the wording first, then the module and stylesheet, then their boot hooks once.
   Once in they stay, whatever the window does next. */
import { addStrings, loadContent } from "../../core/content.js";
import { exposeDebug } from "../../core/debug.js";
import { laterLoaded, loadCss, preloadModule } from "../../core/lazy.js";
import { hookMark, runHooksSince } from "../../core/registry.js";

/* the same query as main.js's later(...) line for index.js (tests/bigroom.js checks they agree) */
export const BR_WATCH_MEDIA = "(min-width: 56.25em)";
let brought = false;
/* For tests: a promise that settles once the bigger room has been brought in (or failed to). */
export let bigRoomLoaded = null;

function bring() {
  if (brought || document.documentElement.classList.contains("br")) return;
  brought = true;
  preloadModule("./features/bigroom/index.js");
  const css = loadCss("bigroom");
  addStrings("bigroom");
  let mark = 0;
  bigRoomLoaded = loadContent()
    .then(() => { mark = hookMark(); return Promise.all([import("./index.js"), css]); })
    .then(([m]) => { exposeDebug({ bigRoom: m }); runHooksSince("boot", mark); })
    .catch((e) => { console.error("Pawprentice: the bigger room could not be loaded", e); });
}

if (typeof matchMedia === "function" && !document.documentElement.classList.contains("br")) {
  const q = matchMedia(BR_WATCH_MEDIA);
  const check = () => { if (q.matches) { q.removeEventListener("change", check); bring(); } };
  laterLoaded.then(() => { q.addEventListener("change", check); check(); }, () => { /* reported by main.js */ });
}
