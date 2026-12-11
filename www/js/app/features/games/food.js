/* Safe to eat? Sort foods by tapping or swiping. */
import { onContent, plain } from "../../core/content.js";
import { RENDER, onAfterRender, registerAction, registerClick, registerRoadItem } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { esc, fx } from "../../core/ui.js";
import { shuffle } from "../../core/util.js";

export const SNACKS = [];
onContent("game-food", (c) => { SNACKS.push(...c.items.map((x) => { const o = plain(x); delete o.id; return o; })); });
export function vSnack() {
  const K = S.snack; if (!K.order) { K.order = shuffle(SNACKS.map((x, i) => i)); K.i = 0; K.right = 0; K.picked = null; }
  if (K.i >= SNACKS.length) {
    return `<p class="small">Game · Food and dangers</p><h2>${K.right} of ${SNACKS.length} right</h2><div class="${K.right === SNACKS.length ? "ok" : "alert"}"><p>${K.right === SNACKS.length ? "Perfect. Keep the dangerous ones out of reach, not just off the menu." : "Worth another go. If a dog eats something toxic, call a vet straight away, even if it seems fine."}</p></div><button class="btn" data-act="snackagain">Play again</button><button class="btn ghost" data-act="lclose">Back to lessons</button>`;
  }
  const it = SNACKS[K.order[K.i]], ans = K.picked;
  const fb = ans == null ? "" : `<div class="${ans === it.safe ? "ok" : "alert"}"><p><b>${ans === it.safe ? "Right." : "Not quite."} ${it.safe ? "Safe in moderation." : "Not safe."}</b> ${esc(it.why)}</p></div><button class="btn" data-act="snacknext">${K.i + 1 < SNACKS.length ? "Next food" : "See your score"}</button>`;
  return `<p class="small">Game · Food and dangers · ${K.i + 1} of ${SNACKS.length} · ${K.right} right</p><div class="progress" aria-hidden="true"><i style="width:${Math.round(100 * K.i / SNACKS.length)}%"></i></div>
    <div class="card snack" id="snack-card"><p class="small">Can a dog eat…</p><h2>${esc(it.t)}</h2>${ans == null ? `<div class="hint"><span>← Not safe</span><span>Safe →</span></div>` : ""}</div>
    ${ans == null ? `<div class="seg"><button class="btn opt" data-snack="0">Not safe</button><button class="btn opt" data-snack="1">Safe</button></div>` : fb}
    <p class="note">Draft content for the prototype, to be checked by a vet.</p><button class="btn ghost" data-act="lclose">Back to lessons</button>`;
}
export function snackAnswer(safe) {
  const K = S.snack; if (!K.order || K.picked != null || K.i >= SNACKS.length) return;
  const it = SNACKS[K.order[K.i]]; K.picked = safe; if (safe === it.safe) { K.right++; addXp(2); fx("good"); } else fx("bad");
  save(); render();
}
export function snackDrag() {
  const c = document.getElementById("snack-card"); if (!c || S.snack.picked != null) return;
  let x0 = null, dx = 0;
  c.addEventListener("pointerdown", (e) => { x0 = e.clientX; dx = 0; c.classList.add("dragging"); c.setPointerCapture(e.pointerId); });
  c.addEventListener("pointermove", (e) => { if (x0 == null) return; dx = e.clientX - x0; c.style.transform = `translateX(${dx}px) rotate(${dx / 20}deg)`; });
  const end = () => { if (x0 == null) return; x0 = null; c.classList.remove("dragging"); if (Math.abs(dx) > 80) snackAnswer(dx > 0); else c.style.transform = ""; };
  c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end);
}
registerClick((d) => d.snack != null, (d, b, e) => {
  return snackAnswer(d.snack === "1");
}, 190);
registerAction("snacknext", (d, b, e) => {
  S.snack.i++; S.snack.picked = null; if (S.snack.i >= SNACKS.length) { S.snack.best = Math.max(S.snack.best, S.snack.right); if (!S.snack.done) { S.snack.done = true; addXp(15); } } return RENDER;
});
registerAction("snackagain", (d, b, e) => {
  S.snack.order = null; return RENDER;
});
onAfterRender(() => { if (S.view === "learn" && S.learn.open === "snack") snackDrag(); }, 51);

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("snack", { done: () => !!S.snack.done, attrs: 'data-lesson="snack"' });
