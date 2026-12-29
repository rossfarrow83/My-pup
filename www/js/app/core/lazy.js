/* Lazy loading for flag-gated features (docs/ARCHITECTURE.md, "Lazy loading"). A feature that is built but switched
   off (payments, the partner portal, the kitten course, live households, the pilot kit...) is not fetched or run at
   all, so the first screen only waits for what it shows.

   main.js lists each such module as later(when, name, load, opts):
     when()  true when this page load needs the module: its flag is on (or, for a few, something else that switches
             it on, such as a native app build). Read once at start-up, like the flags.
     name    its name in window.TR's module list (core/debug.js), as for the modules main.js imports up front.
     load    () => import("./features/...") with the path written out, so the single-file build (esbuild) can bundle it.
     opts    optional: { after: true } when it is not needed to draw the Road or the first run: it loads after the
             first screen (below). { css: "name" }: its stylesheet, loaded with it and in before it draws (loadCss).
             { screen: true }: one of the course's screens (below). { media: "query" }: wanted only when the window
             matches it at start-up as well (the layouts for wide screens: not fetched on a phone in portrait).
   What each one needs fetched with it, its own imports and the content and wording files it asks for, is in
   core/lazy-files.js (written by npm run sw from these lines and the modules): fetched at once with it, so a module
   costs one round trip, and its content does not wait until it has run. js/app/hints.js (from index.html) starts on
   the modules whose when() is a flag alone while main.js's own imports are still on their way.

   Before the first screen, loadLater() runs the modules wanted that are not marked after, one at a time in the order
   main.js lists them, so each registers its views, clicks, hooks, link routes, content and wording exactly as if it
   had been imported up front, after the modules that are. They are fetched all at once (a modulepreload hint each),
   so the order costs no extra round trips. main.js waits for this before it loads the content, because a module asks
   for its content and wording files (onContent, addStrings) as it runs.

   After the first screen, loadAfter() runs the ones marked after, the same way (fetched at once, run in order). Until
   they have run (laterPending()), core/router.js draws only the Road and the first run; any other screen shows a short
   loading state and main.js draws it again once they are in, after their content and boot hooks (see main.js). A
   page load that opens on a link they may handle (#name=value, or a screen no module loaded so far has) runs them
   before the first screen instead (loadLater's now()).

   The course's screens (the Puppy tab and the hour-by-hour trial, the lessons, the Test, the certificate, Me...) are
   later(...) lines too, marked { screen: true }, with a when() that is always true: they used to be imported up front,
   but neither the Road nor the first run draws them. They come first in main.js, and load after the first screen
   like the ones marked after, before those (in their order), unless loadLater's screensNow() says this page load needs
   them before it (a live trial under way, or a page opening on one of their screens) or a flag-gated module wanted
   before it imports one (core/lazy-files.js "screens"): then they run first of all, before the other modules wanted
   then, as they did when they were imported up front. Either way they run in the order main.js lists them.

   earlyLoaded resolves once the modules before the first screen have run (the simulation's skills evidence waits for
   it). laterLoaded resolves once every wanted module has run, the after ones too: the simulation
   (features/simui/load.js, which loads after the first screen) and the realistic kitten trial wait for it before their
   own modules run, so they still come after all of these, in the same order as before. With every flag off, only the
   course's screens are fetched, after the first screen. */
import { exposeDebug } from "./debug.js";
import { flag } from "./flags.js";
import { LATER_FILES } from "./lazy-files.js";

const LATER = [];
export function later(when, name, load, opts = {}) {
  const m = /\bimport\(\s*["']([^"']+)["']\s*\)/.exec(String(load));
  const q = opts.media;
  LATER.push({ when: q ? () => when() && matchMedia(q).matches : when, name, load, after: opts.after === true, screen: opts.screen === true, css: typeof opts.css === "string" ? opts.css : "", files: (m && LATER_FILES[m[1]]) || {}, path: m && m[1] });
}

/* A feature's stylesheet, css/<name>.css (later(..., { css: "name" }); js/app/hints.js starts it early). The <link> goes
   right after index.html's <meta name="lazy-css" content="name">, its old place, so the cascade order is unchanged.
   Resolves once loaded (or failed, logged: unstyled beats not at all); loadLater() and loadAfter() wait for it. The
   single-file build has it inline (<style data-css>). */
const sheets = new Map();
export function loadCss(name) {
  if (!name) return Promise.resolve();
  if (!sheets.has(name)) sheets.set(name, new Promise((resolve) => {
    if (typeof document === "undefined" || document.querySelector(`style[data-css="${name}"], link[data-css="${name}"]`)) return resolve();
    const l = document.createElement("link");
    l.rel = "stylesheet"; l.href = "css/" + name + ".css"; l.dataset.css = name;
    l.onload = () => resolve();
    l.onerror = () => { console.error("Pawprentice: css/" + name + ".css could not be loaded"); resolve(); };
    const slot = document.querySelector(`meta[name="lazy-css"][content="${name}"]`);
    if (slot) slot.after(l); else document.head.appendChild(l);
  }));
  return sheets.get(name);
}
const cssOf = (list) => Promise.all(list.map((x) => loadCss(x.css)));

/* Fetch hints only. preloadModule(path) hints a module by its path from js/app/ ("./features/..."); preload(x) hints
   x and what it imports (lazy-files.js). In the single-file build esbuild has replaced the import()s and there is no
   module script, so nothing is hinted (nothing needs fetching there). */
const hinted = new Set();
export function preloadModule(path) {
  if (hinted.has(path)) return;
  hinted.add(path);
  const entry = document.querySelector('script[type="module"][src$="main.js"]');
  if (!entry) return;
  const l = document.createElement("link");
  l.rel = "modulepreload"; l.href = new URL(path, entry.src).href;
  document.head.appendChild(l);
}
function preload(x) {
  if (x.path) [x.path].concat(x.files.deps || []).forEach(preloadModule);
  loadCss(x.css);
}
/* The content and wording files these modules ask for (lazy-files.js): "name@flag" only with that flag on. */
export const contentFiles = (names) => names.filter((n) => !n.includes("@") || flag(n.split("@")[1]) === true).map((n) => n.split("@")[0]);
const contentOf = (list) => [...new Set(contentFiles(list.flatMap((x) => x.files.content || [])))];

let settleEarly, settleAll, rest = [], pending = false;
export const earlyLoaded = new Promise((resolve, reject) => { settleEarly = { resolve, reject }; });
export const laterLoaded = new Promise((resolve, reject) => { settleAll = { resolve, reject }; });
laterLoaded.catch(() => { /* reported once, through earlyLoaded (main.js loadFailed) */ });
/* True from the start until the modules marked after have run (or failed), when any are wanted. */
export const laterPending = () => pending;
const loaded = {};

/* Before the first screen: loads the modules wanted that are not marked after, adds them to M and to window.TR, and
   resolves with them (earlyLoaded too). prefetch(names) is given the content they will ask for, to start fetching it
   (core/content.js prefetchContent). now(), asked once they have run, true: the after ones too, straight away.
   The course's screens ({ screen: true }) count as after, unless screensNow() is true or a module wanted before the
   first screen imports one of them (core/lazy-files.js screens). */
export async function loadLater(M, { now, screensNow = () => false, prefetch = () => {} } = {}) {
  try {
    const wanted = LATER.filter((x) => x.when());
    const screensFirst = wanted.some((x) => !x.after && !x.screen && x.files.screens) || !!screensNow();
    const early = (x) => (x.screen ? screensFirst : !x.after);
    const first = wanted.filter(early);
    rest = wanted.filter((x) => !early(x));
    pending = rest.length > 0;
    first.forEach(preload);
    prefetch(contentOf(first));
    for (const x of first) loaded[x.name] = M[x.name] = await x.load();
    await cssOf(first);
    if (pending && now && now()) {
      rest.forEach(preload);
      prefetch(contentOf(rest));
      for (const x of rest) loaded[x.name] = M[x.name] = await x.load();
      await cssOf(rest);
      rest = []; pending = false;
    }
    exposeDebug(loaded);
    settleEarly.resolve(loaded);
    if (!pending) settleAll.resolve(loaded);
  } catch (e) { settleEarly.reject(e); settleAll.reject(e); }
  return earlyLoaded;
}

/* After the first screen: loads the modules marked after, in order, each on its own (one that cannot be loaded is
   left out, with an error in the console), and resolves with those that ran. laterDone() then ends the wait. */
/* The names of the modules marked after that could not be loaded (a file that did not arrive): core/router.js then
   says their screens could not load, instead of quietly showing the Road. */
export const laterFailed = [];
export async function loadAfter(M, { prefetch = () => {} } = {}) {
  const ran = {};
  if (!pending) return ran;
  rest.forEach(preload);
  prefetch(contentOf(rest));
  for (const x of rest) {
    try { loaded[x.name] = ran[x.name] = M[x.name] = await x.load(); } catch (e) { laterFailed.push(x.name); console.error("Pawprentice: " + x.name + " could not be loaded", e); }
  }
  await cssOf(rest);
  exposeDebug(ran);
  return ran;
}
export function laterDone() {
  if (!pending) return;
  pending = false; rest = [];
  settleAll.resolve(loaded);
}
