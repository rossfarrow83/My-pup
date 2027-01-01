/* Bad conditions on the phone: storage trouble, unreadable saves, other tabs (docs/robustness.md, notes: docs/code-notes.md). */
import { t } from "../core/i18n.js";
import { onAfterRender, onBoot, registerAction } from "../core/registry.js";
import { render } from "../core/router.js";
import { KEY, S, STORE, migrate, setS } from "../core/state.js";
import { latest, setTabRedraw } from "../core/tabs.js";
import { $, esc, toast } from "../core/ui.js";

/* ---------- The storage notice ---------- */
const shut = { save: false, unreadable: false };
let told = false;
function notice() {
  if (STORE.saveFailed && !shut.save) return { kind: "save", text: t("robust.save_failed") };
  if (STORE.unreadable && !shut.unreadable) return { kind: "unreadable", text: t("robust.unreadable") };
  return null;
}
export function paint() {
  const n = notice(), view = $("#view");
  let bar = $("#rb-bar");
  if (STORE.saveFailed && !told) { told = true; toast(t("robust.save_failed_short")); }
  if (!n || !view) { if (bar) bar.remove(); return; }
  const html = `<p class="rb-head" id="rb-bar-h">${esc(t("robust.title"))}</p><p class="rb-text">${esc(n.text)}</p>
    <p class="rb-row"><button type="button" class="btn ghost" data-act="rbok" data-kind="${n.kind}" aria-describedby="rb-bar-h">${esc(t("robust.ok"))}</button></p>`;
  if (!bar) {
    view.insertAdjacentHTML("beforebegin", `<section id="rb-bar" class="rb-bar" role="region" aria-labelledby="rb-bar-h"></section>`);
    bar = $("#rb-bar");
  }
  if (bar.dataset.sig !== html) { bar.innerHTML = html; bar.dataset.sig = html; }
}
registerAction("rbok", (d) => {
  if (d.kind === "save" || d.kind === "unreadable") shut[d.kind] = true;
  paint();
  const v = $("#view"); if (v) v.focus({ preventScroll: true });
});
onAfterRender(paint, 530);
/* Try again on a screen that could not load (core/router.js): the page again, so the missing file is fetched afresh */
registerAction("rbreload", () => { location.reload(); });

/* ---------- Two tabs ---------- */
/* What belongs to the screen of this tab rather than to the progress: kept when the other tab's progress comes in. */
/* What else stays this tab's own (fn(next, current) may copy it from current to next): the simulation this tab is
   playing, or the hour-by-hour or kitten trial (features/tablock.js). */
export const KEEP_OWN = [];
const OWN = (s) => ({ view: s.view, stop: s.stop, learn: { open: s.learn.open, card: s.learn.card, qi: s.learn.qi, picked: s.learn.picked, tr: s.learn.tr }, prac: s.prac });
let missed = false, toldTabs = false;
const tellTabs = () => { if (!toldTabs) { toldTabs = true; toast(t("robust.other_tab")); } };
/* A field being typed in is not redrawn under the person; the screen catches up with their next tap. */
function redraw() {
  const at = document.activeElement, typing = !!at && /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName) && !!$("#view") && $("#view").contains(at);
  if (!typing) render();
}
setTabRedraw(redraw);
/* opts.quiet: no "another tab" toast (features/devicesync, which says where the progress came from itself) */
export function takeOver(raw, opts = {}) {
  let d = null;
  try { d = JSON.parse(raw); } catch (e) { return false; }
  if (!d || typeof d !== "object" || d.v !== 1) return false;
  let next;
  try { next = migrate(d); } catch (e) { return false; }
  const own = OWN(S);
  next.view = own.view; next.stop = own.stop; next.prac = own.prac;
  Object.assign(next.learn, own.learn);
  for (const fn of KEEP_OWN) { try { fn(next, S); } catch (e) { /* keep the other tab's */ } }
  setS(next);
  redraw();
  if (!opts.quiet) { if (document.hidden) missed = true; else tellTabs(); }
  return true;
}
onBoot(() => {
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY || e.newValue == null) return;
    try { if (e.storageArea && e.storageArea !== window.localStorage) return; } catch (err) { return; }
    /* the progress saved last (core/tabs.js latest): two saves within milliseconds end the same in both tabs */
    const raw = latest(e);
    if (raw != null) takeOver(raw);
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && missed) { missed = false; tellTabs(); } });
});
