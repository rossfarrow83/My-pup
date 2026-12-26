/* The prepared buyer record for a kitten (the Pass screen). Same rules as the puppy record (the trial and all three
   parts of the test), worded for a kitten. Only with the cats flag and a kitten. */
import { money } from "../../core/format.js";
import { formatDate, hasT, plainText, t } from "../../core/i18n.js";
import { plateSvg } from "../../core/mark.js";
import { registerAction, registerView } from "../../core/registry.js";
import { S, save } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { certOnline } from "../account.js";
import { shared, who } from "../household.js";
import { lessonsDone } from "../learn/lessons.js";
import { GEN_STEPS, jur } from "../places.js";
import { certReady } from "../screens.js";
import { certStamp } from "../test/marking.js";
import { RD_MAX } from "../test/reading.js";
import { CAT_TYPES } from "./games.js";
import { catMode } from "./species.js";
import { catLive, catTotals } from "./trial.js";

/* One answer to the cat-type questions, or "Not answered" when none was kept (as the puppy record, certificate.js). */
const catAnswer = (q, a) => { const v = a && a[q.id], o = Number.isInteger(v) ? q.opts[v] : null; return o && typeof o.text === "string" ? o.text : t("certificate.not_answered"); };
export function vCatPass() {
  const mc = S.test.mc, hz = S.test.hz, rd = S.test.rd, kt = S.cat.trial, J = jur(), ready = certReady(), C = S.cat.ctype;
  const need = [[t("cats.cert.need_type"), C.done, "ctype"], [t("cats.cert.need_trial"), S.trial.status === "done", "trial"], [t("cats.cert.need_mc"), mc.passed, "test"], [t("cats.cert.need_hz"), hz.passed, "test"], [t("cats.cert.need_rd"), rd.passed, "test"]];
  if (ready && !S.code) { S.code = "TR-" + Math.random().toString(36).slice(2, 6).toUpperCase() + "-" + Math.random().toString(36).slice(2, 6).toUpperCase(); S.passDate = Date.now(); save(); }
  const { spent, care, missing } = catTotals(), done = kt.status === "done";
  const date = formatDate(S.passDate || Date.now(), { day: "numeric", month: "long", year: "numeric" });
  const allSteps = GEN_STEPS.map(([k, l]) => ["g:" + k, l]).concat((J.steps || []).map(([k, l]) => [J.id + ":" + k, l])), ticks = allSteps.filter(([k]) => S.jsteps[k]).length;
  const stepBtn = ([k, l]) => `<button class="btn opt ${S.jsteps[k] ? "sel" : ""}" data-jstep="${k}" role="checkbox" aria-checked="${!!S.jsteps[k]}">${S.jsteps[k] ? "✓ " : ""}${esc(l)}</button>`;
  const prof = C.done ? CAT_TYPES.map((q) => `<dt>${esc(q.q)}</dt><dd>${esc(catAnswer(q, C.a))}</dd>`).join("") : `<dt>${t("cats.cert.profile")}</dt><dd>${t("cats.cert.answer_type")}</dd>`;
  /* The realistic kitten trial (features/kitsim, kitSim flag) is named as such; its wording is only there with the flag on. */
  const sim = done && kt.kitsim && hasT("kitsim.cert_line");
  const trialLine = done && missing ? t("certificate.trial_summary_unavailable", { v1: "" }) : sim ? t("kitsim.cert_line", { care, good: kt.kitsim.good, n: kt.kitsim.decisions, spent: money(spent) }) : done ? t("cats.cert.trial_line", { care, spent: money(spent), v1: catLive(kt) ? t("cats.cert.live_days", { n: kt.live.days }) : "" }) : t("cats.cert.not_finished");
  return `<h1 class="h2">${ready ? t("cats.cert.you_passed") : t("cats.cert.your_certificate")}</h1>
    ${ready ? "" : `<div class="card"><h3>${t("cats.cert.still_to_do")}</h3><div class="stack">${need.map((n) => `<div class="row"><span class="grow">${n[0]}</span>${n[1] ? `<span class="chip good">${t("cats.cert.done")}</span>` : `<button class="btn ghost" data-go="${n[2]}">${t("cats.cert.go")}</button>`}</div>`).join("")}</div></div>`}
    <div><label for="owner-name">${t("cats.cert.name_on")}</label><input type="text" id="owner-name" value="${esc(S.name)}" placeholder="${t("cats.cert.your_name")}" autocomplete="name" maxlength="40"></div>
    <div class="cert" id="k-cert">${ready ? "" : `<span class="sample">${t("cats.cert.sample")}</span>`}<div class="row"><div class="mark big">${plateSvg(ready ? "P" : "L", ready ? t("mark.p_plate_passed") : t("mark.l_plate_learner_owner"))}</div><div class="grow"><h2>${t("cats.cert.title")}</h2><p class="small">${t("cats.cert.syllabus", { name: esc(J.name) })}</p></div></div>
      <p><b id="cert-name">${esc(S.name || t("cats.cert.your_name"))}</b> ${t("cats.cert.passed_on", { date })}</p>
      <dl><dt>${t("cats.cert.preparing_for")}</dt><dd>${t("cats.cert.a_kitten")}</dd><dt>${t("cats.cert.theory")}</dt><dd>${mc.status === "done" ? `${mc.score} / ${mc.total}` : t("cats.cert.not_taken")}</dd><dt>${t("cats.cert.hazards")}</dt><dd>${hz.status === "done" ? t("cats.cert.of_6", { n: hz.found.length }) : t("cats.cert.not_taken")}</dd><dt>${t("cats.cert.reading")}</dt><dd>${rd.status === "done" ? `${rd.score} / ${RD_MAX}` : t("cats.cert.not_taken")}</dd><dt>${t("cats.cert.lessons")}</dt><dd>${t("cats.cert.of_12", { n: lessonsDone() })}</dd><dt>${t("cats.cert.kitten_trial")}</dt><dd>${trialLine}</dd>${shared() ? `<dt>${t("cats.cert.household")}</dt><dd>${S.house.people.map((n, i) => esc(who(i))).join(", ")}</dd>` : ""}${prof}<dt>${t("cats.cert.handover")}</dt><dd>${t("cats.cert.ticked", { n: ticks, of: allSteps.length })}</dd><dt>${t("cats.cert.code")}</dt><dd>${ready ? S.code : t("cats.cert.issued")}</dd></dl>
      ${certStamp(ready)}<p class="small">${t("cats.cert.records")}</p></div>
    ${ready ? `<button class="btn" data-act="copy">${t("cats.cert.copy")}</button><p class="small" id="copy-status" aria-live="polite"></p>` : ""}${certOnline(ready)}
    <div class="card"><h3>${t("cats.cert.before_home")}</h3><p class="small">${t("cats.cert.tick_these")}</p><div class="stack">${GEN_STEPS.map(([k, l]) => stepBtn(["g:" + k, l])).join("")}</div>${J.steps ? `<h3>${t("cats.cert.steps_in", { name: esc(J.name) })}</h3><p class="small">${esc(J.stepsNote || "")}</p><div class="stack">${J.steps.map(([k, l]) => stepBtn([J.id + ":" + k, l])).join("")}</div>` : ""}</div>`;
}
export const catCertMessage = () => t("cats.cert.message", { n: lessonsDone(), trial: catLive(S.cat.trial) ? t("cats.cert.msg_live", { n: S.cat.trial.live.days }) : S.cat.trial.kitsim && hasT("kitsim.cert_msg") ? t("kitsim.cert_msg") : t("cats.cert.msg_quick"), code: S.code || "" });
if (catMode) {
  registerView("pass", vCatPass);
  registerAction("copy", () => {
    const msg = plainText(catCertMessage()), st = $("#copy-status");
    try { navigator.clipboard.writeText(msg).then(() => { st.textContent = t("cats.cert.copied"); }, () => { st.textContent = msg; }); } catch (err) { st.textContent = msg; }
  });
}
