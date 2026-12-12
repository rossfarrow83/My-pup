/* Your prepared buyer record (the Pass screen) and the handover checklist. */
import { money } from "../core/format.js";
import { flag } from "../core/flags.js";
import { formatDate, plainText, t } from "../core/i18n.js";
import { learnerLetter } from "../core/mark.js";
import { onInput, registerAction, registerClick, registerRoadItem, registerView } from "../core/registry.js";
import { render } from "../core/router.js";
import { S, save } from "../core/state.js";
import { $, esc } from "../core/ui.js";
import { certOnline } from "./account.js";
import { shared, who } from "./household.js";
import { lessonsDone } from "./learn/lessons.js";
import { QUESTIONS, breed } from "./match.js";
import { GEN_STEPS, jur } from "./places.js";
import { certStamp } from "./test/marking.js";
import { RD_MAX } from "./test/reading.js";
import { allPassed } from "./test/view.js";
import { isLive, trialTotals } from "./trial/quick.js";

export const certReady = () => allPassed() && S.trial.status === "done";
/* What kind of trial was run, after "Needs met ...": the hour-by-hour live trial's days and moments, or the realistic
   simulation's key days (by age) or live days, which features/simui/store.js keeps in S.trial.simTrial. */
export function trialLine(tt) {
  if (isLive(tt)) return t("certificate.live_trial_over_real_days", { count: tt.live.days, length: tt.live.moments.filter((x) => x.st === "done").length, length2: tt.live.moments.filter((x) => x.st !== "due").length });
  const st = tt.sim && tt.simTrial;
  if (!st) return "";
  /* Figures that were not kept (an old or partial save) leave the line out rather than show "undefined". */
  if (st.mode === "live") return st.days > 0 && Number.isFinite(st.met) && Number.isFinite(st.total) ? t("certificate.sim_live", { count: st.days, met: st.met, total: st.total }) : "";
  const w = (Array.isArray(st.weeks) ? st.weeks : []).filter(Number.isFinite).slice(0, 3);
  return w.length === 1 ? t("certificate.sim_quick_1", { a: w[0] }) : w.length === 2 ? t("certificate.sim_quick_2", { a: w[0], b: w[1] }) : w.length === 3 ? t("certificate.sim_quick_3", { a: w[0], b: w[1], c: w[2] }) : "";
}
/* Which message to a breeder fits the trial that was run (certificate.message.*). */
/* One answer to the breed questions (content/<lang>/matcher.json, by id) as the record shows it. The questions can be
   marked done with no answers kept (an old or partial save, the App Review demo account's seed): such a row says
   "Not answered", as other rows say "Not taken" or "Not chosen", never "undefined". */
export function answerText(a, id) {
  const q = QUESTIONS.find((x) => x.id === id), v = a && a[id];
  return q && Number.isInteger(v) && q.opts[v] != null ? q.opts[v] : t("certificate.not_answered");
}
const experienceText = (a) => (!a || !Number.isInteger(a.exp) ? t("certificate.not_answered") : a.exp ? t("certificate.has_had_a_dog_before") : t("certificate.first_dog"));
/* The "Puppy trial" row: the needs met and the spend, or, when a finished trial's figures were not kept, says so
   rather than show 0% and £0.00 (trialTotals().missing). */
export function trialRow(tt) {
  if (tt.status !== "done") return t("certificate.not_finished");
  const { spent, care, missing } = trialTotals();
  return missing ? t("certificate.trial_summary_unavailable", { v1: trialLine(tt) }) : t("certificate.needs_met_of_waking_hours", { care, spent: money(spent), v1: trialLine(tt) });
}
const messageKind = (tt) => (isLive(tt) ? (tt.live.days === 7 ? "7" : "3") : tt.sim && tt.simTrial ? (tt.simTrial.mode === "live" ? (tt.simTrial.days === 7 ? "7" : "3") : "sim") : "quick");
export function vPass() {
  const mc = S.test.mc, hz = S.test.hz, rd = S.test.rd, tt = S.trial, a = S.match.a, b = breed(), J = jur();
  const ready = allPassed() && tt.status === "done";
  const need = [[t("certificate.choose_a_breed"), !!b, "match"], [t("certificate.finish_the_trial"), tt.status === "done", "trial"], [t("certificate.pass_the_theory_questions"), mc.passed, "test"], [t("certificate.pass_spot_the_hazards"), hz.passed, "test"], [t("certificate.pass_reading_your_dog"), rd.passed, "test"]];
  if (ready && !S.code) { S.code = "TR-" + Math.random().toString(36).slice(2, 6).toUpperCase() + "-" + Math.random().toString(36).slice(2, 6).toUpperCase(); S.passDate = Date.now(); save(); }
  const prof = S.match.done ? `<dt>${t("certificate.alone_on_weekdays")}</dt><dd>${answerText(a, "alone")}</dd><dt>${t("certificate.daily_exercise")}</dt><dd>${answerText(a, "ex")}</dd><dt>${t("certificate.home")}</dt><dd>${answerText(a, "home")}</dd><dt>${t("certificate.monthly_budget")}</dt><dd>${answerText(a, "budget")}</dd><dt>${t("certificate.experience")}</dt><dd>${experienceText(a)}</dd>` : `<dt>${t("certificate.buyer_profile")}</dt><dd>${t("certificate.answer_the_breed_questions_to")}</dd>`;
  const date = formatDate(S.passDate || Date.now(), { day: "numeric", month: "long", year: "numeric" });
  const allSteps = GEN_STEPS.map(([k, l]) => ["g:" + k, l]).concat((J.steps || []).map(([k, l]) => [J.id + ":" + k, l]));
  const ticks = allSteps.filter(([k]) => S.jsteps[k]).length;
  const stepBtn = ([k, l]) => `<button class="btn opt ${S.jsteps[k] ? "sel" : ""}" data-jstep="${k}" role="checkbox" aria-checked="${!!S.jsteps[k]}">${S.jsteps[k] ? "✓ " : ""}${esc(l)}</button>`;
  const stepsCard = `<div class="card"><h3>${t("certificate.before_the_puppy_comes_home")}</h3><p class="small">${t("certificate.tick_these_off_as_you")}</p><div class="stack">${GEN_STEPS.map(([k, l]) => stepBtn(["g:" + k, l])).join("")}</div>${J.steps ? `<h3>${t("certificate.steps", { name: esc(J.name) })}</h3><p class="small">${esc(J.stepsNote || "")}</p><div class="stack">${J.steps.map(([k, l]) => stepBtn([J.id + ":" + k, l])).join("")}</div>` : ""}</div>`;
  return `<h1 class="h2">${ready ? t("certificate.you_passed") : t("certificate.your_certificate")}</h1>
    ${ready ? "" : `<div class="card"><h3>${t("certificate.still_to_do")}</h3><div class="stack">${need.map((n) => `<div class="row"><span class="grow">${n[0]}</span>${n[1] ? `<span class="chip good">${t("certificate.done")}</span>` : `<button class="btn ghost" data-go="${n[2]}">${t("certificate.go")}</button>`}</div>`).join("")}</div></div>`}
    <div><label for="owner-name">${t("certificate.name_on_the_certificate")}</label><input type="text" id="owner-name" value="${esc(S.name)}" placeholder="${t("certificate.your_name")}" autocomplete="name" maxlength="40"></div>
    <div class="cert">${ready ? "" : `<span class="sample">${t("certificate.sample")}</span>`}<div class="row"><div class="plate big ${ready ? "p" : ""}">${ready ? "P" : learnerLetter()}</div><div class="grow"><h2>${t("certificate.prepared_buyer_record")}</h2><p class="small">${t("certificate.prototype_syllabus_v0_3", { name: esc(J.name), v1: J.region !== J.name && J.id !== "other" ? ", " + esc(J.region) : "" })}</p></div></div>
      <p><b id="cert-name">${esc(S.name || t("certificate.your_name"))}</b> ${t("certificate.passed_the_knowledge_test_on", { date })}</p>
      <dl><dt>${t("certificate.breed_studied")}</dt><dd>${b ? esc(b.name) : t("certificate.not_chosen")}</dd><dt>${t("certificate.theory_questions")}</dt><dd>${mc.status === "done" ? t("certificate.of", { score: mc.score, total: mc.total }) : t("certificate.not_taken")}</dd><dt>${t("certificate.spot_the_hazards")}</dt><dd>${hz.status === "done" ? t("certificate.of_6_found", { length: hz.found.length }) : t("certificate.not_taken")}</dd><dt>${t("certificate.reading_your_dog")}</dt><dd>${rd.status === "done" ? t("certificate.of_2", { score: rd.score, RD_MAX }) : t("certificate.not_taken")}</dd><dt>${t("certificate.lessons_completed")}</dt><dd>${t("certificate.of_12", { v1: lessonsDone() })}</dd><dt>${t("certificate.puppy_trial")}</dt><dd>${trialRow(tt)}</dd>${shared() ? `<dt>${t("certificate.household")}</dt><dd>${S.house.people.map((n, i) => esc(who(i))).join(", ")}</dd>` : ""}${prof}<dt>${t("certificate.handover_steps")}</dt><dd>${t("certificate.of_ticked", { ticks, length: allSteps.length })}</dd><dt>${t("certificate.check_code")}</dt><dd>${ready ? S.code : t("certificate.issued_when_you_pass")}</dd></dl>
      ${certStamp(ready)}<p class="small">${t("certificate.this_records_knowledge_and_completed")}</p></div>
    ${ready ? `<button class="btn" data-act="copy">${t("certificate.copy_a_message_for_a")}</button><p class="small" id="copy-status" aria-live="polite"></p>` : ""}${certOnline(ready)}${ready && flag("insurer") ? `<button class="btn ghost" data-act="insopen" id="ins-cert">${t("insurer.cert_button")}</button>` : ""}${stepsCard}`;
}
registerClick((d) => d.jstep, (d, b, e) => {
  S.jsteps[d.jstep] = !S.jsteps[d.jstep]; save(); return render();
}, 220);
registerAction("copy", (d, b, e) => {
  {
      const b2 = breed(), days = messageKind(S.trial);
      const msg = plainText(t("certificate.message." + days, { v1: b2 ? b2.name : t("certificate.dog"), v2: lessonsDone(), code: S.code }));
      const st = $("#copy-status");
      try { navigator.clipboard.writeText(msg).then(() => { st.textContent = t("certificate.copied_paste_it_into_your"); }, () => { st.textContent = msg; }); } catch (err) { st.textContent = msg; }
      return;
    }
});
registerView("pass", vPass);
onInput("#owner-name", (el) => { S.name = el.value; const n = $("#cert-name"); if (n) n.textContent = S.name || t("certificate.your_name"); save(); });

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("cert", { done: () => certReady(), attrs: 'data-go="pass"' });
