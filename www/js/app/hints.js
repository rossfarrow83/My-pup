/* Fetch hints for the flag-gated modules (docs/ARCHITECTURE.md, "Lazy loading"). index.html runs this small module
   just before main.js. It runs as soon as the page is parsed, while main.js's own imports are still on their way, so
   the flag-gated modules needed for the first screen are fetched alongside them instead of after them: each module in
   main.js whose when() is a flag alone (on("x"); or that flag on a dog page load), that flag on and the module not
   marked { after: true } (with a media query, only when the window matches it), with its
   imports, the content and wording files it asks for (core/lazy-files.js) and its stylesheet (core/lazy.js loadCss,
   which loadLater() then waits for). Hints only: what runs, and when, is still decided by main.js and core/lazy.js, which read the same flags. It
   imports only modules main.js loads too. */
import { prefetchContent } from "./core/content.js";
import { flag } from "./core/flags.js";
import { contentFiles, loadCss, preloadModule } from "./core/lazy.js";
import { LATER_FILES } from "./core/lazy-files.js";

/* A kitten course page load (features/cats/species.js, catMode: the cats flag on and a kitten saved). */
const catPage = (() => { try { const d = JSON.parse(localStorage.getItem("trialrun.v1") || "null"); return flag("cats") === true && !!d && d.species === "cat"; } catch (e) { return false; } })();

for (const [path, x] of Object.entries(LATER_FILES)) {
  if (!x.flag || flag(x.flag) !== true || (x.dog && catPage) || (x.media && !matchMedia(x.media).matches)) continue;
  preloadModule(path);
  (x.deps || []).forEach(preloadModule);
  prefetchContent(contentFiles(x.content || []));
  if (x.css) loadCss(x.css);
}
