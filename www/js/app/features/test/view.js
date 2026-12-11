/* The Test screen. */
import { pace, paceHtml } from "../../core/pace.js";
import { registerView } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { esc } from "../../core/ui.js";
import { pracNext } from "../learn/practice.js";
import { jur } from "../places.js";
import { puppy } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { OBJECTS } from "./hazards.js";
import { CLIPS, RD_MAX, RD_PASS } from "./reading.js";
import { BLOCKS, MC_BLOCK_PASS, MC_PASS, MC_TOTAL, PER_BLOCK, bankQ, pool } from "./theory.js";

export const allPassed = () => S.test.mc.passed && S.test.hz.passed && S.test.rd.passed;
export function vTest() {
  const mc = S.test.mc, hz = S.test.hz, rd = S.test.rd, P = S.prac, b = pupDog();
  if (mc.status === "run" && mc.qs) {
    const it = mc.qs[mc.i], q = bankQ(it.id);
    return `<p class="small">${BLOCKS[q.b]} · question ${mc.i + 1} of ${mc.qs.length}</p><div class="progress" aria-hidden="true"><i style="width:${Math.round(100 * mc.i / mc.qs.length)}%"></i></div><div class="card"><h3>${esc(q.q)}</h3><div class="stack">${it.o.map((oi) => `<button class="btn opt" data-tq="${oi}">${esc(q.opts[oi])}</button>`).join("")}</div></div><p class="small">No feedback until the end, as in a real theory test.</p>`;
  }
  if (hz.status === "run") {
    return `<div class="row"><h2 class="grow">Spot the hazards</h2><span class="clock" id="hz-time">${hz.left}s</span></div><p class="small">Tap everything that is dangerous for a puppy. There are six. A wrong tap costs a point.</p>
      <div class="room">${OBJECTS.map((o) => `<button class="obj ${hz.found.includes(o.id) ? "found" : hz.wrong.includes(o.id) ? "safe" : ""}" style="left:${o.x}%;top:${o.y}%" data-obj="${o.id}">${esc(o.label)}${hz.found.includes(o.id) ? "<br>Hazard" : hz.wrong.includes(o.id) ? "<br>Safe" : ""}</button>`).join("")}</div>
      <button class="btn" data-act="hzend">I have found them all</button>`;
  }
  if (rd.status === "run") {
    const clip = CLIPS[rd.clip], fr = clip.frames[rd.frame];
    return `<p class="small">Reading your dog · clip ${rd.clip + 1} of ${CLIPS.length}</p><h2>${esc(clip.title)}</h2>
      <div class="card stage"><div class="puppy" id="rd-face">${puppy(b, fr.f)}</div><p class="cap" id="rd-cap" aria-live="polite">${esc(fr.c)}</p></div>
      <button class="btn" data-act="rdstep">Step in now</button>${paceHtml("")}
      <p class="small" id="rd-msg" aria-live="polite">${rd.early ? "Too early. Nothing has happened yet. That costs a point." : "Tap at the first warning sign. The earlier you spot it, the more you score."}</p>`;
  }
  if (rd.status === "review") {
    const k = rd.clip, clip = CLIPS[k], pick = rd.picks[k], sc = rd.scores[k];
    const head = pick == null ? "You did not step in before it went wrong." : pick === clip.first ? "You stepped in at the first warning sign." : "You stepped in " + (pick - clip.first) + (pick - clip.first === 1 ? " sign" : " signs") + " after the first warning.";
    return `<p class="small">Reading your dog · clip ${k + 1} of ${CLIPS.length}</p><h2>${esc(clip.title)}: ${sc} of 5</h2>
      <div class="${sc >= 4 ? "ok" : "alert"}"><p><b>${head}</b>${rd.early ? " Early taps cost " + rd.early + (rd.early === 1 ? " point." : " points.") : ""}</p></div>
      <div class="card"><h3>What the puppy was telling you</h3><div class="stack">${clip.frames.map((f, i) => `<div class="row"><div class="puppy" style="width:48px">${puppy(b, f.f)}</div><p class="small grow">${esc(f.c)}${f.s ? ` <b>${i === clip.first ? "First warning sign: " : ""}${esc(f.s)}.</b>` : ""}${i === pick ? ` <span class="chip good">You stepped in</span>` : ""}</p></div>`).join("")}</div><p class="note">${esc(clip.after)}</p></div>
      <button class="btn" data-act="rdnext">${k + 1 < CLIPS.length ? "Next clip" : "See the result"}</button>`;
  }
  if (P.on) {
    let q = bankQ(P.cur); if (!q) { pracNext(); q = bankQ(P.cur); }
    const n = pool().filter((x) => P.right[x.id]).length;
    return `<div class="row"><h2 class="grow">Practice</h2><span class="chip ${n ? "good" : ""}">${n} of ${pool().length} right</span></div><p class="small">${BLOCKS[q.b]}</p>
      <div class="card"><h3>${esc(q.q)}</h3><div class="stack">${P.o.map((oi) => `<button class="btn opt ${P.picked == null ? "" : oi === q.a ? "right" : oi === P.picked ? "wrong" : ""}" data-pq="${oi}" ${P.picked == null ? "" : "disabled"}>${esc(q.opts[oi])}${P.picked != null && oi === q.a ? " (correct)" : ""}</button>`).join("")}</div>
      ${P.picked == null ? "" : `<div class="${P.picked === q.a ? "ok" : "alert"}"><p><b>${P.picked === q.a ? "Correct." : "Not quite."}</b> ${esc(q.why)}</p></div><button class="btn" data-act="pracnext">Next question</button>`}</div>
      <button class="btn ghost" data-act="pracend">Finish practice</button>`;
  }
  const per = mc.qs ? PER_BLOCK : 3;
  const mcRes = mc.status === "done" ? `<div class="${mc.passed ? "ok" : "alert"}"><p><b>${mc.passed ? "Passed" : "Not passed"}:</b> ${mc.score} of ${mc.total}.</p></div><table>${BLOCKS.map((n, i) => `<tr><td>${n}</td><td class="n">${mc.blocks[i]} of ${per}</td></tr>`).join("")}</table>
    ${mc.qs ? `<div class="stack">${mc.qs.map((it, i) => { const q = bankQ(it.id); return !q || mc.ans[i] === q.a ? "" : `<p class="small"><b>${esc(q.q)}</b> Correct answer: ${esc(q.opts[q.a])}. ${esc(q.why)}</p>`; }).join("")}</div>` : `<p class="small">Taken on the earlier 12-question version.</p>`}` : "";
  const hzRes = hz.status === "done" ? `<div class="${hz.passed ? "ok" : "alert"}"><p><b>${hz.passed ? "Passed" : "Not passed"}:</b> ${hz.found.length} of 6 hazards found, ${hz.wrong.length} wrong ${hz.wrong.length === 1 ? "tap" : "taps"}.</p></div>
    <div class="stack">${OBJECTS.map((o) => `<p class="small"><b>${esc(o.label)}:</b> ${o.hz ? "hazard" : "safe"}. ${esc(o.why)}</p>`).join("")}</div>` : "";
  const rdRes = rd.status === "done" ? `<div class="${rd.passed ? "ok" : "alert"}"><p><b>${rd.passed ? "Passed" : "Not passed"}:</b> ${rd.score} of ${RD_MAX}.</p></div><table>${CLIPS.map((c, i) => `<tr><td>${esc(c.title)}</td><td class="n">${rd.scores[i]} of 5</td></tr>`).join("")}</table>` : "";
  const right = pool().filter((x) => P.right[x.id]).length;
  return `<h2>The test</h2><p class="lede">Three parts, modelled on the driving theory test. Pass all three to earn your P-plate.</p>
    <div class="card"><h3>Speed for the timed parts</h3>${paceHtml("Slow gives more time in the hazard room and plays the scenes more slowly. It does not change the pass mark.")}</div>
    <div class="card"><div class="row"><div class="step-n">1</div><div class="grow"><h3>Theory questions</h3><p class="small">${jur().uk ? "" : "Law questions use UK law for now. "}${MC_TOTAL} questions drawn from a bank of ${pool().length}, a different paper each time. Pass with ${MC_PASS}, and at least ${MC_BLOCK_PASS} of ${PER_BLOCK} in every topic.</p></div>${mc.passed ? `<span class="chip good">Passed</span>` : ""}</div>${mcRes}<button class="btn ${mc.passed ? "ghost" : ""}" data-act="mcstart">${mc.status === "done" ? "Take it again" : "Start"}</button></div>
    <div class="card"><div class="row"><div class="step-n">2</div><div class="grow"><h3>Spot the hazards</h3><p class="small">${pace().hz} seconds in a living room at ${pace().label.toLowerCase()} speed. Pass with a score of 5 or more.</p></div>${hz.passed ? `<span class="chip good">Passed</span>` : ""}</div>${hzRes}<button class="btn ${hz.passed ? "ghost" : ""}" data-act="hzstart">${hz.status === "done" ? "Take it again" : "Start"}</button></div>
    <div class="card"><div class="row"><div class="step-n">3</div><div class="grow"><h3>Reading your dog</h3><p class="small">Three short scenes. Step in at the first warning sign: 5 points for the first sign, fewer the longer you wait. Pass with ${RD_PASS} of ${RD_MAX}.</p></div>${rd.passed ? `<span class="chip good">Passed</span>` : ""}</div>${rdRes}<button class="btn ${rd.passed ? "ghost" : ""}" data-act="rdstart">${rd.status === "done" ? "Take it again" : "Start"}</button><p class="small">The full version uses filmed clips of real dogs.</p></div>
    <div class="card"><div class="row"><div class="grow"><h3>Practice first</h3><p class="small">Every question is public, with the answer explained. Practice does not count towards your result.</p></div><span class="chip ${right ? "good" : ""}">${right} of ${pool().length}</span></div><button class="btn ghost" data-act="pracstart">Practise</button></div>`;
}
registerView("test", vTest, { tab: () => (S.prac.on ? "learn" : "road") });
