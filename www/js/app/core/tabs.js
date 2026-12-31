/* The app open in two tabs or windows at once (docs/robustness.md, "Two tabs"; notes: docs/code-notes.md). */
const H = new Map();
let redraw = () => {};
let on = false;
export function setTabRedraw(fn) { redraw = typeof fn === "function" ? fn : () => {}; }
export function onOtherTab(key, fn) {
  if (!H.has(key)) H.set(key, []);
  H.get(key).push(fn);
  listen();
}
function listen() {
  if (on || typeof window === "undefined" || !window.addEventListener) return;
  on = true;
  window.addEventListener("storage", (e) => {
    try { if (e.storageArea && e.storageArea !== window.localStorage) return; } catch (err) { return; }
    const keys = e.key == null ? [...H.keys()] : H.has(e.key) ? [e.key] : [];
    let draw = false;
    for (const k of keys) {
      const raw = e.key == null ? null : latest(e);
      for (const fn of H.get(k)) {
        try { if (fn(raw)) draw = true; } catch (err) { console.warn("Pawprentice: another tab's " + k + " could not be taken over", err); }
      }
    }
    if (draw) { try { redraw(); } catch (err) { /* the next tap draws it */ } }
  });
}

/* What is saved under the event's key now, rather than the event's own copy: when both tabs save the same key within
   the same few milliseconds, each gets the other's event, and taking the event's copy would leave each tab with the
   other's version (and storage with the last). Reading storage, both tabs end up with the copy saved last. */
export function latest(e) {
  try { return window.localStorage.getItem(e.key); } catch (err) { return e.newValue; }
}

/* The other tab's saved text as an object: null when there is none, undefined when it cannot be read (then the
   handler keeps its own copy). */
export function parseRaw(raw) {
  if (raw == null) return null;
  try { const d = JSON.parse(raw); return d && typeof d === "object" ? d : undefined; } catch (e) { return undefined; }
}

/* The union of two lists of items by id: the other tab's order first, then this tab's items it does not have. For an
   id in both, keep(a, b) picks one (default: the other tab's). gone: ids deleted in either tab, left out. */
export function unionById(theirs, mine, { id = "id", keep = (a) => a, gone = null } = {}) {
  const out = [], at = new Map();
  const skip = (x) => !x || (gone && gone.has(x[id]));
  for (const x of theirs || []) { if (skip(x) || at.has(x[id])) continue; at.set(x[id], out.length); out.push(x); }
  for (const x of mine || []) {
    if (skip(x)) continue;
    if (at.has(x[id])) { const i = at.get(x[id]); out[i] = keep(out[i], x); } else { at.set(x[id], out.length); out.push(x); }
  }
  return out;
}
/* The union of two lists of plain values, the other tab's first. */
export const unionOf = (theirs, mine) => [...new Set([...(theirs || []), ...(mine || [])])];
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
