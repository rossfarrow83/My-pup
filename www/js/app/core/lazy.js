/* Lazy loading for flag-gated features (docs/ARCHITECTURE.md, "Lazy loading"). A feature that is built but switched
   off (payments, the partner portal, the kitten course, live households, the pilot kit...) is not fetched or run at
   all, so the first screen only waits for what it shows.

   main.js lists each such module as later(when, name, load):
     when()  true when this page load needs the module: its flag is on (or, for a few, something else that switches
             it on, such as a native app build). Read once at start-up, like the flags.
     name    its name in window.TR's module list (core/debug.js), as for the modules main.js imports up front.
     load    () => import("./features/...") with the path written out, so the single-file build (esbuild) can bundle it.
   loadLater() then runs every module wanted one at a time, in the order main.js lists them, so each registers its
   views, clicks, hooks, link routes, content and wording exactly as if it had been imported up front, after the
   modules that are. They are fetched all at once (a modulepreload hint for each), so the order costs no extra round
   trips. main.js waits for this before it loads the content, because a module asks for its content and wording files
   (onContent, addStrings) as it runs, and the simulation (features/simui/load.js, which loads after the first screen)
   waits for laterLoaded before its own modules run, so they still come after these. With every flag off, nothing is
   fetched and nothing waits. */
import { exposeDebug } from "./debug.js";

const LATER = [];
export function later(when, name, load) { LATER.push({ when, name, load }); }

/* Fetch hints only. preloadModule(path) hints a module by its path from js/app/ ("./features/..."); preload(load) reads
   the path from the import() in load. In the single-file build esbuild has replaced the import()s and there is no
   module script, so nothing is hinted (nothing needs fetching there). */
export function preloadModule(path) {
  const entry = document.querySelector('script[type="module"][src$="main.js"]');
  if (!entry) return;
  const l = document.createElement("link");
  l.rel = "modulepreload"; l.href = new URL(path, entry.src).href;
  document.head.appendChild(l);
}
function preload(load) {
  const m = /\bimport\(\s*["']([^"']+)["']\s*\)/.exec(String(load));
  if (m) preloadModule(m[1]);
}

/* Loads the modules wanted, adds them to M and to window.TR, and resolves with them (laterLoaded too). */
let settle;
export const laterLoaded = new Promise((resolve, reject) => { settle = { resolve, reject }; });
export async function loadLater(M) {
  try {
    const wanted = LATER.filter((x) => x.when());
    wanted.forEach((x) => preload(x.load));
    const loaded = {};
    for (const x of wanted) loaded[x.name] = M[x.name] = await x.load();
    exposeDebug(loaded);
    settle.resolve(loaded);
  } catch (e) { settle.reject(e); }
  return laterLoaded;
}
