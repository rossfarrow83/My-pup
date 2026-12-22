/* Test part 1: theory questions from the bank, by block. */
import { onContent } from "../../core/content.js";
import { RENDER, onBeforeRender, registerAction, registerClick, registerRoadItem } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { $, focusQuestion, focusView } from "../../core/ui.js";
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
/* ---------- Leaving the test part-way (docs/ux-ideas.md idea 5) ----------
   keepBefore(mc), called as an attempt starts, notes the theory part as it was (an earlier result, or not taken). "Leave
   the test", after a confirmation, puts that back: the attempt is not marked (no score, no points, nothing noted for
   review), exactly as if it had not been started. Scoring is unchanged. LEAVE is what the screen shows meanwhile (not
   kept): the confirmation, and after leaving a line saying nothing was marked. */
export const LEAVE = { asking: false, left: false };
export function keepBefore(mc) {
  LEAVE.asking = false; LEAVE.left = false;
  if (mc.status === "run" || mc.status === "marking") return;
  const was = Object.assign({}, mc); delete was.was;
  mc.was = JSON.parse(JSON.stringify(was));
}
function leaveTest() {
  const mc = S.test.mc, was = mc.was;
  if (was) { for (const k of Object.keys(mc)) delete mc[k]; Object.assign(mc, was); }
  /* An attempt started before this was added has no note: it closes unmarked, and a pass already earned stays. */
  if (!was || mc.status === "run" || mc.status === "marking") Object.assign(mc, { status: "idle", i: 0, ans: [], qs: null });
  LEAVE.asking = false; LEAVE.left = true;
}
onBeforeRender(() => { if (S.view !== "test") { LEAVE.asking = false; LEAVE.left = false; } });
const focusOn = (sel) => { const n = $(sel); if (!n) return false; if (!n.matches("button")) n.setAttribute("tabindex", "-1"); try { n.focus(); } catch (e) { /* old browser */ } return true; };
registerAction("mcleave", () => {
  if (S.test.mc.status !== "run") return;
  LEAVE.asking = true; render(); focusOn("#mc-leave-h");
});
registerAction("mcleaveno", () => {
  LEAVE.asking = false; render(); if (!focusQuestion()) focusView();
});
registerAction("mcleaveyes", () => {
  if (S.test.mc.status !== "run") { LEAVE.asking = false; return render(); }
  leaveTest(); save(); render(); $("#view").scrollTop = 0;
  if (!focusOn("#mc-left")) focusView();
});

export function gradeMc() {
  const mc = S.test.mc; delete mc.was; LEAVE.asking = false; mc.blocks = [0, 0, 0, 0]; mc.score = 0;
  mc.qs.forEach((it, i) => { const q = bankQ(it.id); if (q && mc.ans[i] === q.a) { mc.score++; mc.blocks[q.b]++; } if (q) noteAnswer(q.id, mc.ans[i] === q.a); });
  const was = mc.passed; mc.passed = mc.score >= MC_PASS && mc.blocks.every((n) => n >= MC_BLOCK_PASS); mc.status = "done"; mc.total = mc.qs.length; track("test_theory_done", { passed: !!mc.passed, score: mc.score });
  addXp(mc.score * 2 + (mc.passed && !was ? 50 : 0));
}
registerClick((d) => d.tq != null, (d, b, e) => {
  const mc = S.test.mc; mc.ans[mc.i] = +d.tq; mc.i++; if (mc.i >= mc.qs.length) gradeMc(); save(); render();
  if (mc.status === "run") focusQuestion();   /* the next question, read out */
}, 310);
registerAction("mcstart", (d, b, e) => {
  keepBefore(S.test.mc);
  S.test.mc = Object.assign(S.test.mc, { status: "run", i: 0, ans: [], qs: drawTest() }); return RENDER;
}, { top: true });

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("mc", { done: () => !!S.test.mc.passed, attrs: 'data-go="test"' });
