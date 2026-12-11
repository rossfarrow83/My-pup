/* Test part 1: theory questions from the bank, by block. */
import { onContent } from "../../core/content.js";
import { RENDER, registerAction, registerClick, registerRoadItem } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { shuffle, track } from "../../core/util.js";
import { noteAnswer } from "../learn/review.js";

export const BLOCKS = [];
export const BANK = [];
onContent("question-bank", (c) => {
  BLOCKS.push(...c.blocks.map((b) => b.title));
  for (const x of c.items) { const q = { id: x.id, b: x.block }; if (x.nation) q.n = x.nation; BANK.push(Object.assign(q, { q: x.q, opts: x.opts, a: x.a, why: x.why })); }
});
export const PER_BLOCK = 5, MC_TOTAL = 20, MC_PASS = 17, MC_BLOCK_PASS = 3;
export const bankQ = (id) => BANK.find((q) => q.id === id);
export const pool = () => BANK.filter((q) => !q.n || q.n === S.nation);

/* ---------- Tests ---------- */
export function drawTest() {
  const qs = [];
  BLOCKS.forEach((name, b) => {
    const picked = shuffle(pool().filter((q) => q.b === b)).sort((x, y) => (y.n ? 1 : 0) - (x.n ? 1 : 0)).slice(0, PER_BLOCK);
    shuffle(picked).forEach((q) => qs.push({ id: q.id, o: shuffle(q.opts.map((o, i) => i)) }));
  });
  return qs;
}
export function gradeMc() {
  const mc = S.test.mc; mc.blocks = [0, 0, 0, 0]; mc.score = 0;
  mc.qs.forEach((it, i) => { const q = bankQ(it.id); if (q && mc.ans[i] === q.a) { mc.score++; mc.blocks[q.b]++; } if (q) noteAnswer(q.id, mc.ans[i] === q.a); });
  const was = mc.passed; mc.passed = mc.score >= MC_PASS && mc.blocks.every((n) => n >= MC_BLOCK_PASS); mc.status = "done"; mc.total = mc.qs.length; track("test_theory_done", { passed: !!mc.passed, score: mc.score });
  addXp(mc.score * 2 + (mc.passed && !was ? 50 : 0));
}
registerClick((d) => d.tq != null, (d, b, e) => {
  const mc = S.test.mc; mc.ans[mc.i] = +d.tq; mc.i++; if (mc.i >= mc.qs.length) gradeMc(); save(); return render();
}, 310);
registerAction("mcstart", (d, b, e) => {
  S.test.mc = Object.assign(S.test.mc, { status: "run", i: 0, ans: [], qs: drawTest() }); return RENDER;
}, { top: true });

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("mc", { done: () => !!S.test.mc.passed, attrs: 'data-go="test"' });
