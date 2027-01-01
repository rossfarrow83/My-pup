/* Lazy loading for flag-gated features: later(when, name, load, opts), loadLater, loadAfter (docs/code-notes.md). */
import { exposeDebug } from "./debug.js";
import { flag } from "./flags.js";
import { LATER_FILES } from "./lazy-files.js";

const LATER = [];
export function later(when, name, load, opts = {}) {
  const m = /\bimport\(\s*["']([^"']+)["']\s*\)/.exec(String(load));
  const q = opts.media;
  LATER.push({ when: q ? () => when() && matchMedia(q).matches : when, name, load, after: opts.after === true, screen: opts.screen === true, views: Array.isArray(opts.views) ? opts.views : [], css: typeof opts.css === "string" ? opts.css : "", files: (m && LATER_FILES[m[1]]) || {}, path: m && m[1] });
}

/* A feature's stylesheet, loaded in its place in the cascade (docs/code-notes.md). */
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

let settleEarly, settleAll, rest = [], pending = false, opened = null, screensIn = false;
export const earlyLoaded = new Promise((resolve, reject) => { settleEarly = { resolve, reject }; });
export const laterLoaded = new Promise((resolve, reject) => { settleAll = { resolve, reject }; });
laterLoaded.catch(() => { /* reported once, through earlyLoaded (main.js loadFailed) */ });
/* True from the start until the modules marked after have run (or failed), when any are wanted. */
export const laterPending = () => pending;
/* screenFirst: whether screen v can be drawn while the modules marked after are on their way (docs/code-notes.md). */
export const drawsNow = (v) => opened !== null && screensIn && !rest.some((x) => x.views.includes(v));
const loaded = {};

/* Before the first screen: loads the modules wanted that are not marked after (docs/code-notes.md). */
export async function loadLater(M, { now, screensNow = () => false, prefetch = () => {}, screen } = {}) {
  try {
    const wanted = LATER.filter((x) => x.when());
    opened = screen ? screen() || "" : null;
    const screensFirst = wanted.some((x) => !x.after && !x.screen && x.files.screens) || !!screensNow() || !!opened;
    screensIn = screensFirst;
    const early = (x) => (x.screen ? screensFirst : !x.after || (!!opened && x.views.includes(opened)));
    const first = wanted.filter((x) => early(x) && !x.after).concat(wanted.filter((x) => early(x) && x.after));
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
