/* The Test screen. */
import { midSentence, t } from "../../core/i18n.js";
import { PACE, pace, paceHtml } from "../../core/pace.js";
import { registerView, whyLink } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { esc } from "../../core/ui.js";
import { pracNext } from "../learn/practice.js";
import { jur } from "../places.js";
import { puppy } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { allPassed } from "../screens.js";
import { OBJECTS } from "./hazards.js";
import { mcNote } from "./marking.js";
import { CLIPS, RD_MAX, RD_PASS } from "./reading.js";
import { BLOCKS, LEAVE, MC_BLOCK_PASS, MC_PASS, MC_TOTAL, PER_BLOCK, bankQ, pool } from "./theory.js";

export { allPassed };
export function vTest() {
  const mc = S.test.mc, hz = S.test.hz, rd = S.test.rd, P = S.prac, b = pupDog();
  if (mc.status === "run" && mc.qs) {
    const it = mc.qs[mc.i], q = bankQ(it.id);
    return `<h1 class="sr-only">${t("test.view.theory_questions")}</h1><p class="small" id="q-count">${t("test.view.question_of", { v1: BLOCKS[q.b], v2: mc.i + 1, length: mc.qs.length })}</p><div class="progress" aria-hidden="true"><i style="width:${Math.round(100 * mc.i / mc.qs.length)}%"></i></div>${LEAVE.asking
      ? `<div class="card" id="mc-leave"><h2 class="h3" id="mc-leave-h">${t("test.view.leave_title")}</h2><p>${t("test.view.leave_body")}</p><button class="btn" data-act="mcleaveyes">${t("test.view.leave_yes")}</button><button class="btn ghost" data-act="mcleaveno">${t("test.view.leave_no")}</button></div>`
      : `<div class="card"><h3 id="q-now" aria-describedby="q-count">${esc(q.q)}</h3><div class="stack">${it.o.map((oi) => `<button class="btn opt" data-tq="${oi}">${esc(q.opts[oi])}</button>`).join("")}</div></div><p class="small">${t("test.view.no_feedback_until_the_end")}</p><button class="btn ghost" data-act="mcleave" id="mc-leave-btn">${t("test.view.leave")}</button>`}`;
  }
  if (hz.status === "run") {
    return `<div class="row"><h1 class="h2 grow">${t("test.view.spot_the_hazards")}</h1><span class="clock" id="hz-time">${hz.untimed ? PACE.untimed.label : hz.left + "s"}</span></div><p class="small">${t("test.view.tap_everything_that_is_dangerous")}</p>
      <div class="room">${OBJECTS.map((o) => `<button class="obj ${hz.found.includes(o.id) ? "found" : hz.wrong.includes(o.id) ? "safe" : ""}" style="left:${o.x}%;top:${o.y}%" data-obj="${o.id}">${esc(o.label)}${hz.found.includes(o.id) ? `<br>${t("test.view.hazard")}` : hz.wrong.includes(o.id) ? `<br>${t("test.view.safe")}` : ""}</button>`).join("")}</div>
      <button class="btn" data-act="hzend">${t("test.view.i_have_found_them_all")}</button>`;
  }
  if (rd.status === "run") {
    const clip = CLIPS[rd.clip], fr = clip.frames[rd.frame];
    return `<p class="small">${t("test.view.reading_your_dog_clip_of", { v1: rd.clip + 1, length: CLIPS.length })}</p><h1 class="h2">${esc(clip.title)}</h1>
      <div class="card stage"><div class="puppy" id="rd-face">${puppy(b, fr.f)}</div><p class="cap" id="rd-cap" aria-live="polite">${esc(fr.c)}</p></div>
      <button class="btn" data-act="rdstep">${t("test.view.step_in_now")}</button>${pace().untimed ? `<button class="btn ghost" data-act="rdframe">${t("a11y.next_moment")}</button>` : ""}${paceHtml("")}
      <p class="small" id="rd-msg" aria-live="polite">${rd.early ? t("test.view.too_early_nothing_has_happened") : t("test.view.tap_at_the_first_warning")}</p>`;
  }
  if (rd.status === "review") {
    const k = rd.clip, clip = CLIPS[k], pick = rd.picks[k], sc = rd.scores[k];
    const head = pick == null ? t("test.view.you_did_not_step_in") : pick === clip.first ? t("test.view.you_stepped_in_at_the") : t("test.view.you_stepped_in_after_the", { count: pick - clip.first });
    return `<p class="small">${t("test.view.reading_your_dog_clip_of", { v1: k + 1, length: CLIPS.length })}</p><h1 class="h2">${t("test.view.of_5", { title: esc(clip.title), sc })}</h1>
      <div class="${sc >= 4 ? "ok" : "alert"}"><p><b>${head}</b>${rd.early ? t("test.view.early_taps_cost", { count: rd.early }) : ""}</p></div>
      <div class="card"><h3>${t("test.view.what_the_puppy_was_telling")}</h3><div class="stack">${clip.frames.map((f, i) => `<div class="row"><div class="puppy" style="width:48px">${puppy(b, f.f)}</div><p class="small grow">${esc(f.c)}${f.s ? ` <b>${i === clip.first ? t("test.view.first_warning_sign") : ""}${esc(f.s)}.</b>` : ""}${i === pick ? ` <span class="chip good">${t("test.view.you_stepped_in")}</span>` : ""}</p></div>`).join("")}</div><p class="note">${esc(clip.after)}${sc >= 4 ? "" : whyLink("rd:" + k)}</p></div>
      <button class="btn" data-act="rdnext">${k + 1 < CLIPS.length ? t("test.view.next_clip") : t("test.view.see_the_result")}</button>`;
  }
  if (P.on) {
    let q = bankQ(P.cur); if (!q) { pracNext(); q = bankQ(P.cur); }
    const n = pool().filter((x) => P.right[x.id]).length;
    return `<div class="row"><h1 class="h2 grow">${t("test.view.practice")}</h1><span class="chip ${n ? "good" : ""}">${t("test.view.of_right", { n, length: pool().length })}</span></div><p class="small">${BLOCKS[q.b]}</p>
      <div class="card"><h3 id="q-now">${esc(q.q)}</h3><div class="stack">${P.o.map((oi) => `<button class="btn opt ${P.picked == null ? "" : oi === q.a ? "right" : oi === P.picked ? "wrong" : ""}" data-pq="${oi}" ${P.picked == null ? "" : "disabled"}>${esc(q.opts[oi])}${P.picked != null && oi === q.a ? t("test.view.correct") : ""}</button>`).join("")}</div>
      ${P.picked == null ? "" : `<div class="${P.picked === q.a ? "ok" : "alert"}"><p><b>${P.picked === q.a ? t("test.view.correct_2") : t("test.view.not_quite")}</b> ${esc(q.why)}</p>${P.picked === q.a ? "" : whyLink("q:" + q.id)}</div><button class="btn" data-act="pracnext">${t("test.view.next_question")}</button>`}</div>
      <button class="btn ghost" data-act="pracend">${t("test.view.finish_practice")}</button>`;
  }
  const per = mc.qs ? PER_BLOCK : 3;
  const mcRes = mc.status === "done" ? `<div class="${mc.passed ? "ok" : "alert"}"><p><b>${mc.passed ? t("test.view.passed") : t("test.view.not_passed")}:</b> ${t("test.view.of", { score: mc.score, total: mc.total })}</p></div><table>${BLOCKS.map((n, i) => `<tr><td>${n}</td><td class="n">${t("test.view.of_2", { v1: mc.blocks[i], per })}</td></tr>`).join("")}</table>
    ${mc.qs ? `<div class="stack">${mc.qs.map((it, i) => { const q = bankQ(it.id); return !q || mc.ans[i] === q.a ? "" : `<p class="small"><b>${esc(q.q)}</b> ${t("test.view.correct_answer", { v1: esc(q.opts[q.a]), why: esc(q.why) })}${whyLink("q:" + q.id)}</p>`; }).join("")}</div>` : `<p class="small">${t("test.view.taken_on_the_earlier_12")}</p>`}` : "";
  const hzRes = hz.status === "done" ? `<div class="${hz.passed ? "ok" : "alert"}"><p><b>${hz.passed ? t("test.view.passed") : t("test.view.not_passed")}:</b> ${t("test.view.of_6_hazards_found_wrong", { length: hz.found.length, count: hz.wrong.length })}</p></div>
    <div class="stack">${OBJECTS.map((o) => `<p class="small"><b>${esc(o.label)}:</b> ${o.hz ? t("test.view.is_hazard") : t("test.view.is_safe")}. ${esc(o.why)}${(o.hz ? hz.found.includes(o.id) : !hz.wrong.includes(o.id)) ? "" : whyLink("hz:" + o.id)}</p>`).join("")}</div>` : "";
  const rdRes = rd.status === "done" ? `<div class="${rd.passed ? "ok" : "alert"}"><p><b>${rd.passed ? t("test.view.passed") : t("test.view.not_passed")}:</b> ${t("test.view.of_3", { score: rd.score, RD_MAX })}</p></div><table>${CLIPS.map((c, i) => `<tr><td>${esc(c.title)}</td><td class="n">${t("test.view.of_5_2", { v1: rd.scores[i] })}</td></tr>`).join("")}</table>` : "";
  const right = pool().filter((x) => P.right[x.id]).length;
  return `<h1 class="h2">${t("test.view.the_test")}</h1><p class="lede">${t("test.view.three_parts_modelled_on_the")}</p>
    <div class="card"><h3>${t("test.view.speed_for_the_timed_parts")}</h3>${paceHtml(t("test.view.slow_gives_more_time_in"))}</div>
    <div class="card"><div class="row"><div class="step-n">1</div><div class="grow"><h3>${t("test.view.theory_questions")}</h3><p class="small">${t("test.view.questions_drawn_from_a_bank", { v1: jur().uk ? "" : t("test.view.law_questions_use_uk_law"), MC_TOTAL, length: pool().length, MC_PASS, MC_BLOCK_PASS, PER_BLOCK })}</p></div>${mc.passed ? `<span class="chip good">${t("test.view.passed")}</span>` : ""}</div>${LEAVE.left ? `<p class="small" id="mc-left" role="status">${t("test.view.left")}</p>` : ""}${mcRes}${mcNote()}<button class="btn ${mc.passed ? "ghost" : ""}" data-act="mcstart">${mc.status === "done" ? t("test.view.take_it_again") : t("test.view.start")}</button></div>
    <div class="card"><div class="row"><div class="step-n">2</div><div class="grow"><h3>${t("test.view.spot_the_hazards")}</h3><p class="small">${(pace().untimed ? t("a11y.hz_untimed") : t("test.view.seconds_in_a_living_room", { hz: pace().hz, v1: midSentence(pace().label) }))}</p></div>${hz.passed ? `<span class="chip good">${t("test.view.passed")}</span>` : ""}</div>${hzRes}<button class="btn ${hz.passed ? "ghost" : ""}" data-act="hzstart">${hz.status === "done" ? t("test.view.take_it_again") : t("test.view.start")}</button></div>
    <div class="card"><div class="row"><div class="step-n">3</div><div class="grow"><h3>${t("test.view.reading_your_dog")}</h3><p class="small">${t("test.view.three_short_scenes_step_in", { RD_PASS, RD_MAX })}</p></div>${rd.passed ? `<span class="chip good">${t("test.view.passed")}</span>` : ""}</div>${rdRes}<button class="btn ${rd.passed ? "ghost" : ""}" data-act="rdstart">${rd.status === "done" ? t("test.view.take_it_again") : t("test.view.start")}</button><p class="small">${t("test.view.the_full_version_uses_filmed")}</p></div>
    <div class="card"><div class="row"><div class="grow"><h3>${t("test.view.practice_first")}</h3><p class="small">${t("test.view.every_question_is_public_with")}</p></div><span class="chip ${right ? "good" : ""}">${t("test.view.of_4", { right, length: pool().length })}</span></div><button class="btn ghost" data-act="pracstart">${t("test.view.practise")}</button></div>`;
}
registerView("test", vTest); /* its tab: features/screens.js */
