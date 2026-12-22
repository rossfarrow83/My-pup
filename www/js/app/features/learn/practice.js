/* Practice from the public question bank. */
import { RENDER, pickLearning, registerAction, registerClick } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { $, focusQuestion, focusView } from "../../core/ui.js";
import { shuffle } from "../../core/util.js";
import { bankQ, pool } from "../test/theory.js";
import { noteAnswer } from "./review.js";

export function pracNext() {
  const P = S.prac, qs = pool().filter((q) => q.id !== P.cur), fresh = qs.filter((q) => !P.right[q.id]), from = fresh.length ? fresh : qs;
  const q = pickLearning("practice", qs) || from[Math.floor(Math.random() * from.length)];
  P.cur = q.id; P.o = shuffle(q.opts.map((o, i) => i)); P.picked = null;
}
registerClick((d) => d.pq != null, (d, b, e) => {
  const P = S.prac, q = bankQ(P.cur); if (!q || P.picked != null) return; P.picked = +d.pq; P.tried++; if (P.picked === q.a && !P.right[q.id]) { P.right[q.id] = true; addXp(1); } noteAnswer(q.id, P.picked === q.a); save(); return render();
}, 320);
registerAction("pracgo", (d, b, e) => {
  go("test"); S.prac.on = true; pracNext(); save(); render(); return focusView();
});
registerAction("pracstart", (d, b, e) => {
  S.prac.on = true; pracNext(); return RENDER;
});
registerAction("pracnext", (d, b, e) => {
  pracNext(); save(); render(); $("#view").scrollTop = 0; focusQuestion();   /* the next question, read out */
});
registerAction("pracend", (d, b, e) => {
  S.prac.on = false; return RENDER;
});
