/* Every screen size, on a phone in portrait (wideLayouts flag; docs/devices.md). main.js loads the layouts
   (features/devices/index.js and css/devices.css) before the first screen only when the window is wide or landscape at
   start-up (its later(...) line's media query), so a phone in portrait fetches none of it before the Road. This small
   module comes after the Road instead and brings them in the moment the window matches (the phone turned on its side,
   a foldable opened, a window widened), without redrawing the screen: the module and stylesheet, their wording, then
   their boot and after-render hooks once, as for the modules that load after the first screen (main.js). Once in they
   stay, whatever the window does next. With the layouts already in (a wide window at start-up) it does nothing.
   It also brings them in, after the Road, on a window under 20 em: very large text (a 390 px phone with text at 20 px
   or more), or a screen narrower than any usual phone (a Galaxy Fold's outer screen, 280 px), where css/devices.css
   lets rows of buttons wrap so nothing runs off the screen. A 320 px phone at the usual text size is not. */
import { addStrings, loadContent } from "../../core/content.js";
import { exposeDebug } from "../../core/debug.js";
import { laterLoaded, loadCss, preloadModule } from "../../core/lazy.js";
import { LATER_FILES } from "../../core/lazy-files.js";
import { hookMark, runHooksSince } from "../../core/registry.js";

const wide = (LATER_FILES["./features/devices/index.js"] || {}).media;
const media = wide && wide + ", (max-width: 19.99em)";
let brought = false, mark = 0;
/* For tests: a promise that settles once the layouts have been brought in (or failed to). */
export let wideLoaded = null;

function bring() {
  if (brought || document.documentElement.classList.contains("wl")) return;
  brought = true;
  /* its wording first (fetched with the module and stylesheet, which do not run yet), so the module's hooks never draw
     without it */
  preloadModule("./features/devices/index.js");
  const css = loadCss("devices");
  addStrings("devices");
  wideLoaded = loadContent()
    .then(() => { mark = hookMark(); return Promise.all([import("./index.js"), css]); })
    .then(([m]) => {
      exposeDebug({ devices: m });
      runHooksSince("boot", mark);
      runHooksSince("after", mark);
      /* what measures the screen on a resize (the Road's line) measures it again in the new layout */
      window.dispatchEvent(new Event("resize"));
    })
    .catch((e) => { console.error("Pawprentice: the layouts for wide screens could not be loaded", e); });
}

if (media && typeof matchMedia === "function" && !document.documentElement.classList.contains("wl")) {
  const q = matchMedia(media);
  const check = () => { if (q.matches) { q.removeEventListener("change", check); bring(); } };
  /* once the modules after the first screen have all run (main.js), so its hooks run on their own */
  laterLoaded.then(() => { q.addEventListener("change", check); check(); }, () => { /* reported by main.js */ });
}
