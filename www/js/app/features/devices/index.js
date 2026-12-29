/* Every screen size (wideLayouts flag, on as shipped; docs/devices.md). main.js loads this with later(...) before the
   first screen, with the flag on and a wide or landscape window, together with css/devices.css; on a phone in portrait
   features/devices/watch.js brings both in after the Road once the window turns wide (a rotation, a fold opened). With
   the flag off nothing here is fetched and the app is the phone-shaped column it always was.

   The layouts themselves are CSS (css/devices.css: media queries on the window, container queries on #view). This
   module does the little the CSS cannot:
   1. html.wl, which every rule in css/devices.css hangs from (the single-file build has that stylesheet inline even
      with the flag off), and #app's data-wl-view, the screen on show ("lesson" for an open lesson, "game" while a key
      day of the simulation is played), so each screen can have its own reading width and columns.
   2. The side panel #wl-side, beside #view from 900 px (hidden below by the CSS): the Road's next stop (an <aside>)
      after #view, or the list of lessons (a <nav>) before #view while a lesson is open, so the reading and focus order
      follow what is on screen. It is filled on every render, only when its contents change (so focus in it stays),
      and empty (hidden) on every other screen. core/ui.js keeps focus in it across render() like #view's.
   3. The scroll position across a change of window size (a foldable opened or closed, Split View, a desktop window
      dragged wider): #view stays the one scrolling box at every width, and the element at the top of it is kept at
      the top when the layout changes under it. The screen and a game under way are untouched: resizing never redraws.
   4. The game's keyboard shortcuts made visible (#wl-keys, under the game while a key day is played): the keys the
      simulation already has (simui/controls.js onKey), the "Letter keys" setting beside them (single keys, with
      Alt+Shift, or off: WCAG 2.1.4), shown with a keyboard or a mouse or trackpad (css/devices.css). It reads the
      setting from the saved progress rather than importing the simulation, which loads after the first screen.
   5. onboarding2's tip that the tabs are "at the bottom" also says "on the left", for the rail (css/devices.css shows
      the one that fits). */
import { addStrings } from "../../core/content.js";
import { t, whenStrings } from "../../core/i18n.js";
import { onAfterRender, onBoot } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { esc } from "../../core/ui.js";
import { MODULES } from "../learn/lessons.js";
import { roadState, trialLabel } from "../road.js";

addStrings("devices");

const doc = typeof document !== "undefined" ? document : null;
if (doc) doc.documentElement.classList.add("wl");

/* ---------- 1. The screen on show ---------- */
export const wideView = () => (S.view === "learn" && S.learn && typeof S.learn.open === "number" ? "lesson"
  : S.view === "trial" && S.sim && S.sim.phase === "play" && doc && doc.getElementById("sim-play") ? "game" : S.view);

/* ---------- 2. The side panel ---------- */
/* The Road's next stop, as its own screen shows it (road.js vStop): what is on it, each with Start or Review. */
export function nextStopHtml() {
  const R = roadState(), x = R.find((y) => !y.done);
  if (!x) return "";
  const state = { done: t("road.done"), next: t("road.next_step"), part: t("road.in_progress"), locked: t("road.coming_up") }[x.state];
  const btn = (it) => (it.k === "place" ? "" : `<button class="btn ${it.ok ? "ghost" : ""}" ${it.attrs}>${it.ok ? t("road.review") : it.k === "trial" ? trialLabel() : t("road.start")}</button>`);
  const rows = x.its.map((it) => `<li><span class="grow"><b>${esc(it.t)}</b><span class="small" style="display:block">${it.ok ? t("road.done") : t("road.not_done_yet")}</span></span>${btn(it)}</li>`).join("");
  return `<aside class="card wl-next" id="wl-next" aria-labelledby="wl-next-h"><h2 class="h3" id="wl-next-h">${t("devices.side.label")}</h2>
    <p class="small">${t("road.stop_of_10", { id: x.st.id, v1: state })}</p><h3>${esc(x.st.t)}</h3><p class="small">${esc(x.st.d || "")}</p>
    <ul>${rows}</ul><button class="btn ghost" data-stop="${x.st.id}">${t("devices.side.open")}</button></aside>`;
}
/* Learn's lessons beside the open lesson; the open one is marked (aria-current). A tap opens that lesson, as the
   Start button on Learn's list does (learn/view.js, data-lesson). */
export function lessonsNavHtml() {
  const open = S.learn.open, done = S.learn.done || {};
  return `<nav class="wl-lessons" aria-labelledby="wl-lessons-h"><h2 class="h3" id="wl-lessons-h">${t("devices.lessons.label")}</h2><ol>${MODULES.map((m, i) => {
    const n = i + 1;
    /* its name is what it shows (2.5.3 Label in Name): "3 Getting your pet safely and legally Done" */
    return `<li><button class="wl-lesson" data-lesson="${n}"${open === n ? ' aria-current="true"' : ""}><span class="n">${n}</span> <span class="t">${esc(m)}</span>${done[n] ? ` <span class="chip good">${t("learn.lessons.done")}</span>` : ""}</button></li>`;
  }).join("")}</ol></nav>`;
}
function sideFor(v) {
  if (v === "road") return { html: nextStopHtml(), start: false };
  if (v === "lesson") return { html: lessonsNavHtml(), start: true };
  return { html: "", start: false };
}
function side() {
  let n = doc.getElementById("wl-side");
  if (!n) { n = doc.createElement("div"); n.id = "wl-side"; n.hidden = true; }
  return n;
}
function layout() {
  const app = doc.getElementById("app"), view = doc.getElementById("view"); if (!app || !view) return;
  const v = wideView(), s = sideFor(v), n = side();
  app.dataset.wlView = v;
  app.classList.toggle("wl-side-start", !!s.html && s.start);
  app.classList.toggle("wl-side-end", !!s.html && !s.start);
  /* before #view for the lessons (they come first on screen), after it for the Road's next stop */
  const want = s.start ? view : view.nextSibling;
  if (n.parentNode !== app || (s.start ? n.nextSibling !== view : n.previousSibling !== view)) app.insertBefore(n, want);
  if (n.__h !== s.html) { n.innerHTML = s.html; n.__h = s.html; }
  n.hidden = !s.html;
}

/* ---------- 3. The scroll position across a resize ---------- */
let anchor = null, moved = null;
function noteAnchor() {
  const view = doc.getElementById("view"); if (!view) return;
  /* A scroll made here to keep the place is not a new place: through several resizes in a row (a window dragged, a
     fold opened and closed) the place the person chose is kept, not one picked in a layout passed through. */
  if (moved !== null) { const mine = Math.abs(view.scrollTop - moved) < 1; moved = null; if (mine) return; }
  if (view.scrollTop < 2) { anchor = { top: true }; return; }
  const top = view.getBoundingClientRect().top;
  /* The element under the top edge of the screen: one of #view's children, or one of theirs if that child is taller
     than the screen (two levels at most, which the game's running redraws inside #sim-play do not replace). */
  let pick = null;
  const walk = (box, depth) => { for (const c of box.children) { const r = c.getBoundingClientRect(); if (r.bottom > top + 1 && r.height) { pick = c; if (depth < 2 && r.height > view.clientHeight && c.children.length) walk(c, depth + 1); return; } } };
  walk(view, 1);
  anchor = pick ? { el: pick, off: pick.getBoundingClientRect().top - top } : null;
}
function keepAnchor() {
  const view = doc.getElementById("view"); if (!view || !anchor) return;
  if (anchor.top) { if (view.scrollTop) { view.scrollTop = 0; moved = view.scrollTop; } return; }
  if (!anchor.el.isConnected || !view.contains(anchor.el)) return;
  const d = anchor.el.getBoundingClientRect().top - view.getBoundingClientRect().top - anchor.off;
  if (Math.abs(d) >= 1) { view.scrollTop += d; moved = view.scrollTop; }
}
export const scrollAnchor = () => anchor;

/* ---------- 4. The game's keyboard shortcuts ---------- */
let keysOpen = false;
const keysMode = () => { const k = S.sim && S.sim.settings && S.sim.settings.keys; return k === "modifier" || k === "off" ? k : "single"; };
export function keysHtml() {
  const mode = keysMode(), letter = (k) => (mode === "modifier" ? "Alt+Shift+" + k : k);
  const kb = (k) => `<kbd>${esc(k)}</kbd>`;
  const row = (k, what) => `<dt>${k}</dt><dd>${what}</dd>`;
  const L = (k, what) => (mode === "off" ? "" : row(kb(letter(k)), what));
  const main = [L(t("devices.keys.space"), t("sim.ui.act.yes")), L("O", `${t("sim.ui.act.out")} (${t("devices.keys.night", { what: t("sim.ui.act.night_trip") })})`), L("S", t("sim.ui.act.stroke")), L("T", t("sim.ui.act.play")),
    L("D", t("sim.ui.act.drop_it")), L("L", t("sim.ui.act.train")), L("R", t("sim.ui.act.reward")), L("V", t("sim.ui.act.phone_vet")), L("P", t("devices.keys.pup")),
    row(kb(t("devices.keys.escape")), t("sim.ui.pause")), row(kb(t("devices.keys.undo_key")), t("devices.keys.undo"))].join("");
  const training = row(kb(t("devices.keys.arrows")), `${t("sim.ui.act.lure_sit")} / ${t("sim.ui.act.lure_down")}`);
  const walk = [L(t("devices.keys.space"), t("sim.ui.act.lead_tree")), L("F", t("sim.ui.act.lead_sniff")), L("A", t("sim.ui.act.lead_away"))].join("");
  const seg = ["single", "modifier", "off"].map((v) => `<button class="btn opt ${mode === v ? "sel" : ""}" data-sim-set="keys:${v}" aria-pressed="${mode === v}">${esc(t("sim.ui.set.keys." + v))}</button>`).join("");
  return `<details class="card wl-keys" id="wl-keys"${keysOpen ? " open" : ""}><summary>${t("devices.keys.title")}</summary>
    <p class="small">${mode === "off" ? t("devices.keys.off") : t("devices.keys.intro")}</p>
    <dl>${main}</dl><h4>${t("devices.keys.training")}</h4><dl>${training}</dl>${walk ? `<h4>${t("devices.keys.walk")}</h4><dl>${walk}</dl>` : ""}
    <p class="small" id="wl-keys-set">${t("devices.keys.setting")}</p><div class="seg" role="group" aria-labelledby="wl-keys-set">${seg}</div></details>`;
}
function keysCard() {
  const play = doc.getElementById("sim-play");
  if (S.view !== "trial" || !play || !S.sim || S.sim.phase !== "play") return;
  const old = doc.getElementById("wl-keys"); if (old) old.remove();
  play.insertAdjacentHTML("afterend", keysHtml());
  const d = doc.getElementById("wl-keys");
  d.addEventListener("toggle", () => { keysOpen = d.open; });
}

/* ---------- 5. Wording that names where the tabs are ----------
   onboarding2's tip on the Road says the tabs are at the bottom; with the rail they are on the left. Both sentences are
   kept, and css/devices.css shows the one that matches the layout, so it stays right when the window is resized. */
function railWording() {
  const p = doc.querySelector("#ob2-tour p"); if (!p || p.querySelector(".wl-at-bottom")) return;
  p.innerHTML = `<span class="wl-at-bottom">${p.innerHTML}</span><span class="wl-at-left">${t("devices.ob2.tour_rail")}</span>`;
}

/* The Space key's name on the game's buttons (css/devices.css draws it from this variable, in the page's language). */
whenStrings(() => { if (doc) doc.documentElement.style.setProperty("--wl-key-space", JSON.stringify(t("devices.keys.space"))); });

/* Before the Road draws its line (road.js, 54), which measures the Road's width with the side panel in place. */
onAfterRender(() => { layout(); noteAnchor(); }, 40);
onAfterRender(keysCard, 90);
onAfterRender(railWording, 91);
onBoot(() => {
  const view = doc.getElementById("view"); if (!view) return;
  view.addEventListener("scroll", noteAnchor, { passive: true });
  /* After the layout has changed, before it is painted: the element that was at the top is put back at the top. */
  if (typeof ResizeObserver === "function") new ResizeObserver(() => keepAnchor()).observe(view);
});
