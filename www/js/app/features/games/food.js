/* Safe to eat? Sort foods by tapping or swiping. */
import { onContent, plain } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { RENDER, noteLearning, onAfterRender, registerAction, registerClick, registerRoadItem, whyLink } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { esc, fx } from "../../core/ui.js";
import { shuffle } from "../../core/util.js";

export const SNACKS = [];
onContent("game-food", (c) => { SNACKS.push(...c.items.map((x) => { const o = plain(x); delete o.id; return o; })); });
export function vSnack() {
  const K = S.snack; if (!K.order) { K.order = shuffle(SNACKS.map((x, i) => i)); K.i = 0; K.right = 0; K.picked = null; }
  if (K.i >= SNACKS.length) {
    return `<p class="small">${t("games.food.game_food_and_dangers")}</p><h1 class="h2">${t("games.food.of_right", { right: K.right, length: SNACKS.length })}</h1><div class="${K.right === SNACKS.length ? "ok" : "alert"}"><p>${K.right === SNACKS.length ? t("games.food.perfect_keep_the_dangerous_ones") : t("games.food.worth_another_go_if_a")}</p></div><button class="btn" data-act="snackagain">${t("games.food.play_again")}</button><button class="btn ghost" data-act="lclose">${t("games.food.back_to_lessons")}</button>`;
  }
  const it = SNACKS[K.order[K.i]], ans = K.picked;
  const fb = ans == null ? "" : `<div class="${ans === it.safe ? "ok" : "alert"}"><p><b>${ans === it.safe ? t("games.food.right") : t("games.food.not_quite")} ${it.safe ? t("games.food.safe_in_moderation") : t("games.food.not_safe")}</b> ${esc(it.why)}</p>${ans === it.safe ? "" : whyLink("food:" + K.order[K.i])}</div><button class="btn" data-act="snacknext">${K.i + 1 < SNACKS.length ? t("games.food.next_food") : t("games.food.see_your_score")}</button>`;
  return `<h1 class="sr-only">${t("puppy.room.safe_to_eat")}</h1><p class="small">${t("games.food.game_food_and_dangers_of", { v1: K.i + 1, length: SNACKS.length, right: K.right })}</p><div class="progress" aria-hidden="true"><i style="width:${Math.round(100 * K.i / SNACKS.length)}%"></i></div>
    <div class="card snack" id="snack-card"><p class="small">${t("games.food.can_a_dog_eat")}</p><h2>${esc(it.t)}</h2>${ans == null ? `<div class="hint"><span>${t("games.food.not_safe_2")}</span><span>${t("games.food.safe")}</span></div>` : ""}</div>
    ${ans == null ? `<div class="seg"><button class="btn opt" data-snack="0">${t("games.food.not_safe_3")}</button><button class="btn opt" data-snack="1">${t("games.food.safe_2")}</button></div>` : fb}
    <p class="note">${t("games.food.draft_content_for_the_prototype")}</p><button class="btn ghost" data-act="lclose">${t("games.food.back_to_lessons")}</button>`;
}
export function snackAnswer(safe) {
  const K = S.snack; if (!K.order || K.picked != null || K.i >= SNACKS.length) return;
  const it = SNACKS[K.order[K.i]]; K.picked = safe; noteLearning("food:" + K.order[K.i], safe === it.safe); if (safe === it.safe) { K.right++; addXp(2); fx("good"); } else fx("bad");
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
