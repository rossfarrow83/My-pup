/* Fetch hints for the flag-gated modules wanted before the first screen (docs/code-notes.md). */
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
