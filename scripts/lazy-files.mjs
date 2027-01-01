/* What each flag-gated module needs fetched with it, for www/js/app/core/lazy-files.js (written by scripts/sw-list.mjs,
   npm run sw; checked by npm run sw:check). Read from main.js's later(...) lines and the modules' own source:
     flag     the flag, when the line's when() is on("flag") alone (js/app/hints.js can then fetch it early); dog
              too when it is that flag on a dog page load, not the kitten course's (whenFlag())
     after    the line ends { after: true }: it loads after the first screen (core/lazy.js)
     deps     the files it imports, followed through the files, that are not loaded up front nor by a later(...) line
              with the same when(): without a hint each would be found only when its importer runs, a round trip later
     content  the content and wording files it and its deps ask for by name as they run (asks(), below), so they
              can be fetched with it instead of once it has run
     css      the line ends { css: "name" }: the feature's stylesheet, css/<name>.css, loaded with it (core/lazy.js
              loadCss), so js/app/hints.js can start it with the module
     media    the line has { media: "query" }: wanted only when the window matches it at start-up (core/lazy.js), so
              js/app/hints.js checks it too, and features/devices/watch.js reads it
     screen   the line ends { screen: true }: one of the course's screens (core/lazy.js), after the first screen unless
              the page load needs them before it; their deps stop at each other, as lines with the same when() do (the
              kitten and rescue courses' screens import the puppy's, which are always wanted and fetched with them)
     screens  a line that is not one of them imports one (followed through the files), or registers a view or an action
              of the same name as one of them (it would replace it, or be replaced by it, in a different order): with
              that module wanted before the first screen, the screens load before it, first (core/lazy.js loadLater).
              Its deps stop at the screens, which are fetched with their own lines
   Only an optimisation: core/content.js still loads exactly what the modules ask for when they run. */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
export const LAZY_FILES = path.join(WWW, "js/app/core/lazy-files.js");

const source = (rel) => (fs.existsSync(path.join(WWW, rel)) ? fs.readFileSync(path.join(WWW, rel), "utf8").replace(/\/\*[\s\S]*?\*\//g, "") : "");
/* Static imports (and re-exports) of a module, from www/. */
const importsOf = (rel) => [...source(rel).matchAll(/^\s*(?:import|export)\s+(?:[^"'();]*?from\s+)?["'](\.{1,2}\/[^"']+)["']/gm)]
  .map((m) => path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
const tree = (start, stop) => {
  const seen = new Set(), todo = [start];
  while (todo.length) { const f = todo.pop(); if (seen.has(f)) continue; seen.add(f); if (f === start || !stop(f)) todo.push(...importsOf(f)); }
  return seen;
};

/* The content a module asks for as it runs: onContent("x") and addStrings("x") (strings-x) at the start of a line, or
   under an if at the start of a line whose condition is a flag alone (flag("x"), FLAGS.x, or a name the module or a
   module it imports defines as one, such as ON = flag("payments")): written "name@flag", fetched early only with that
   flag on; or the module's own when() (catMode, for the kitten course's modules). Asks under any other condition (the
   native app, for features/widgets/index.js) are left to the module, so no page load fetches wording it does not use. */
const flagOf = (expr) => { const m = /^(?:\(\) => )?(?:flag\("(\w+)"\)|FLAGS\.(\w+))(?: === true)?$/.exec(expr.trim()); return m ? m[1] || m[2] : null; };
/* "" when the condition holds whenever the module runs, a flag's name when it is that flag, else null. One exception:
   the simulation's own condition, SIM_WANTED (features/simui/load.js: sim2 on a puppy page load that is not the rescue
   course), counts as its flag, sim2, so the life events' wording is fetched with their module, not a round trip after
   the others have run (tests/perf.js). On a kitten or rescue page load with sim2 and lifeEvents on, that one small file
   (strings-lifeevents) is then fetched and not used; the module still adds it only when the simulation is wanted. A
   name defined as another name (LIFE_WANTED = SIM_WANTED) is followed. */
function guardFlag(guard, file, when, depth = 0) {
  const g = guard.trim();
  if (when === "() => " + g || when.endsWith("." + g)) return "";
  if (flagOf(g)) return flagOf(g);
  const name = /^(\w+)(?:\(\))?$/.exec(g);
  if (!name) return null;
  if (name[1] === "SIM_WANTED") return "sim2";
  for (const f of [file, ...importsOf(file)]) {
    const d = new RegExp(`(?:^(?:export )?const|,) ${name[1]} = ([^,;\\n]+)[,;]`, "m").exec(source(f));
    if (d) return flagOf(d[1]) || (depth < 2 && /^\w+$/.test(d[1].trim()) ? guardFlag(d[1], file, when, depth + 1) : null);
  }
  return null;
}
function asks(file, when) {
  const out = [];
  const add = (kind, x, flag) => { if (flag !== null) out.push((kind === "addStrings" ? "strings-" + x : x) + (flag ? "@" + flag : "")); };
  let guard = null;   // the condition of the if block at the start of a line that the line is in
  for (const line of source(file).split("\n")) {
    if (guard !== null && /^\}/.test(line)) { guard = null; continue; }
    const block = /^if \((.*)\) \{$/.exec(line);
    if (block) { guard = block[1]; continue; }
    let m = /^(onContent|addStrings)\(\s*"([\w-]+)"/.exec(line);
    if (m) { add(m[1], m[2], ""); continue; }
    m = /^if \((.*)\) (onContent|addStrings)\(\s*"([\w-]+)"/.exec(line);
    if (m) { add(m[2], m[3], guardFlag(m[1], file, when)); continue; }
    m = /^ {2}(onContent|addStrings)\(\s*"([\w-]+)"/.exec(line);
    if (m && guard !== null) add(m[1], m[2], guardFlag(guard, file, when));
  }
  return out;
}

/* The views and actions a module registers by name ("view:name", "act:name"): registerView("name", ...) and
   registerAction("name" or ["name", ...], ...). */
function registers(file) {
  const src = source(file), out = [];
  for (const m of src.matchAll(/\bregisterView\(\s*"([\w-]+)"/g)) out.push("view:" + m[1]);
  for (const m of src.matchAll(/\bregisterAction\(\s*(\[[^\]]*\]|"[\w-]+")/g)) for (const n of m[1].matchAll(/"([\w-]+)"/g)) out.push("act:" + n[1]);
  return out;
}

/* The flag of a when() that is that flag alone, on("x"), or that flag on a puppy or rescue dog page load
   (flag("x") === true && !catsSpecies.catMode: dog), written out or as a name main.js defines (games2On). */
function whenFlag(when, main) {
  const named = /^(\w+)$/.exec(when), def = named && new RegExp(`^const ${named[1]} = (.*);$`, "m").exec(main);
  const w = def ? def[1] : when;
  let m = /^on\("(\w+)"\)$/.exec(w);
  if (m) return { flag: m[1] };
  m = /^\(\) => flags\.flag\("(\w+)"\) === true && !catsSpecies\.catMode$/.exec(w);
  if (m) return { flag: m[1], dog: true };
  return {};
}

export function lazyFiles() {
  const main = fs.readFileSync(path.join(WWW, "js/app/main.js"), "utf8");
  const lines = [...main.matchAll(/^later\((.*?), "\w+", \(\) => import\("\.\/([^"]+)"\)(?:, (\{.*\}))?\);$/gm)]
    .map((m) => ({ when: m[1], file: "js/app/" + m[2], after: /\bafter: true\b/.test(m[3] || ""), screen: /\bscreen: true\b/.test(m[3] || ""), css: (/\bcss: "([\w-]+)"/.exec(m[3] || "") || [])[1], media: (/\bmedia: "([^"]+)"/.exec(m[3] || "") || [])[1] }));
  const upFront = tree("js/app/main.js", () => false), whenOf = new Map(lines.map((l) => [l.file, l.when]));
  const screenFiles = new Set(lines.filter((l) => l.screen).map((l) => l.file));
  const screenNames = new Set([...screenFiles].flatMap(registers));
  const out = {};
  for (const l of lines) {
    /* Left out: what is loaded up front, and the files of later(...) lines with the same when(), wanted whenever this
       one is and fetched with their own line. A later(...) line's file it imports with another when() is a dep, with
       what that imports: it runs with this one whether or not its own line is wanted (live/sync.js, which
       cats/share.js imports, with liveHouseholds off). */
    const skip = (f) => f !== l.file && (upFront.has(f) || whenOf.get(f) === l.when || screenFiles.has(f));
    const reached = tree(l.file, skip), own = [...reached].filter((f) => !skip(f));
    const content = new Set();
    for (const f of own) for (const name of asks(f, l.when)) content.add(name);
    const x = whenFlag(l.when, main);
    if (l.after) x.after = true;
    if (l.screen) x.screen = true;
    else if ([...reached].some((f) => screenFiles.has(f)) || own.flatMap(registers).some((n) => screenNames.has(n))) x.screens = true;
    if (l.css) x.css = l.css;
    if (l.media) x.media = l.media;
    x.deps = own.filter((f) => f !== l.file).sort().map((f) => "./" + f.slice("js/app/".length));
    x.content = [...content].sort();
    Object.defineProperty(x, "batch", { value: [l.when, l.after, l.screen, l.media].join("|") });
    out["./" + l.file.slice("js/app/".length)] = x;
  }
  return out;
}

/* Written compact, on one line, with only what the app reads (it is fetched before the first screen, and counts
   against the JavaScript budget before the Road, tests/lib/perf-load.js): deps, content and screens for every line
   (core/lazy.js), without empty lists (readers treat a missing list as empty); flag, dog, css and media only for the
   lines js/app/hints.js starts early (a flag alone, not after the first screen, not one of the course's screens), as
   after and screen come from main.js itself (core/lazy.js reads its opts); a line left with nothing is left out
   (core/lazy.js and the hints treat a missing entry as empty). Two more things are left out: screens for a line
   marked after (core/lazy.js reads it only for the lines wanted before the first screen), and a dep or content file
   that a line before it with the same when(), after, screen and media lists already: such lines are wanted together
   and hinted together, all before any of them runs (core/lazy.js loadLater and loadAfter, js/app/hints.js), as the
   course's screens are (they share features/screens-ext.js and features/tablock.js). What each field means is above. */
export function lazyFilesJs() {
  const out = {}, listed = new Map();
  for (const [file, x] of Object.entries(lazyFiles())) {
    const y = {}, seen = listed.get(x.batch) || new Set();
    listed.set(x.batch, seen);
    if (x.flag && !x.after && !x.screen) for (const k of ["flag", "dog", "css", "media"]) if (x[k]) y[k] = x[k];
    if (x.screens && !x.after) y.screens = true;
    for (const k of ["deps", "content"]) { const list = x[k].filter((f) => !seen.has(k + f)); list.forEach((f) => seen.add(k + f)); if (list.length) y[k] = list; }
    if (Object.keys(y).length) out[file] = y;
  }
  return `/* Generated by npm run sw from main.js's later(...) lines and the modules (scripts/lazy-files.mjs): do not edit. */
export const LATER_FILES = ${JSON.stringify(out)};
`;
}
