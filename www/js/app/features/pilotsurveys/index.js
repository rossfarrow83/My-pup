/* The closed pilot's entry and exit surveys in the app (pilotSurveys flag, with the pilot flag; docs/pilot-surveys.md).
   Loaded only with both flags on, after the first screen (main.js), so with either off nothing here is fetched or run.

   - Who: pilot participants only (store.js isParticipant: their account joined a pilot group with an invite code, or,
     with accounts off, a pilot code from a link waits on this phone).
   - Entry survey (S1 to S6): offered once on the Road after the first run. "Not now" puts it away; it stays in Me
     (the Pilot surveys card, in the Community section).
   - Exit survey (E1 to E14): offered on the Road from the pilot day in config.js pilotExitDay (26 unless set; day 1 is
     the day the code was used) or once the course is finished (the P-plate), whichever comes first; also in Me.
   - The form: one question per page (the six confidence topics, and the five parts of the course, as one page of
     radio groups), "Question 3 of 14", Back, Next, Skip on every question, free text optional with a 1,000-character
     limit and a counter. Every change is saved on the phone at once, so the person can stop and carry on later.
   - Where answers go: Finish keeps them on the phone; with accounts configured and signed in they are sent to
     pilot_survey_responses (0043), otherwise they wait until sign-in, or, with accounts off, stay here ("Export my
     answers" downloads them as JSON). Usage statistics (only with consent, js/telemetry.js) get survey_shown,
     survey_started and survey_completed with the survey's id and question count: never an answer or any free text. */
import { addStrings } from "../../core/content.js";
import { LOCALE, formatDate, formatNumber, plainJson, t } from "../../core/i18n.js";
import { RENDER, onAfterRender, onBoot, onInput, registerAction, registerMeCard, registerView, showMeCard } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc, focusQuestion, meHead, toast } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { cloudOn } from "../account.js";
import { QUOTE, SURVEYS, SURVEY_IDS, TEXT_MAX, questionCount } from "./questions.js";
import { exitDay, exitOpen, exitOpensAt, hasAnswers, isParticipant, serverConfigured, signedIn, svDeleteServer, svExport, svFlush, svForget, svSave, svStore } from "./store.js";
import { addStyle } from "./style.js";
registerMeCard("me-psv", "community");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

addStrings("pilotsurveys");
addStyle();

/* Runtime state, not saved: which survey the form shows, the thank-you page, the Me card's message. */
export const SV = { id: "entry", thanks: false, msg: "", from: "road" };
const total = (s) => questionCount(s);
const longDate = (ms) => formatDate(ms, { day: "numeric", month: "long", year: "numeric" });

/* ---------- Usage statistics: the survey's id and question count only ---------- */
const ev = (s) => ({ survey: s, questions: total(s) });

/* ---------- Where answers go, said plainly ---------- */
const privacyLine = () => (serverConfigured() ? t("pilotsurveys.privacy_server") : t("pilotsurveys.privacy_device"));

/* ---------- The offer on the Road ---------- */
function offerFor() {
  if (!isParticipant() || !S.onboard.done) return null;
  const st = svStore();
  if (exitOpen() && !st.exit.done && !st.exit.dismissed) return "exit";
  if (!st.entry.done && !st.entry.dismissed && !exitOpen()) return "entry";
  return null;
}
function offerCard(s) {
  const x = svStore()[s], going = x.started && !x.done;
  return `<div class="card psv-offer" id="psv-offer" role="region" aria-labelledby="psv-offer-h"><h3 id="psv-offer-h">${t("pilotsurveys.offer_title." + s)}</h3>
    <p>${t("pilotsurveys.offer_body." + s)}</p><p class="small">${privacyLine()}</p>
    <div class="row wrap"><button class="btn" data-act="psvopen" data-survey="${s}" data-from="road">${going ? t("pilotsurveys.resume") : t("pilotsurveys.start")}</button>
      <button class="btn ghost" data-act="psvnotnow" data-survey="${s}">${t("pilotsurveys.not_now")}</button></div>
    <p class="small">${t("pilotsurveys.not_now_note")}</p></div>`;
}

/* ---------- Me: the Pilot surveys card ---------- */
function statusLine(s) {
  const x = svStore()[s];
  if (x.done) {
    const where = x.synced === true ? t("pilotsurveys.status_sent") : serverConfigured() && x.synced !== "refused" ? t("pilotsurveys.status_waiting") : t("pilotsurveys.status_on_phone");
    return `${t("pilotsurveys.status_done", { date: esc(longDate(x.done)) })} ${where}`;
  }
  if (x.started) return t("pilotsurveys.status_in_progress", { n: x.at + 1, total: total(s) });
  return t("pilotsurveys.status_not_started");
}
function surveyRow(s) {
  const x = svStore()[s], open = s === "entry" || exitOpen();
  let act = "";
  if (!x.done && isParticipant()) {
    if (open) act = `<button class="btn ghost" data-act="psvopen" data-survey="${s}" data-from="me">${x.started ? t("pilotsurveys.resume") : t("pilotsurveys.start")}</button>`;
    else { const at = exitOpensAt(); act = at ? `<p class="small">${t("pilotsurveys.exit_opens", { date: esc(longDate(at)), day: exitDay() })}</p>` : ""; }
  }
  return `<div class="psv-me-row"><p><b>${t("pilotsurveys.name." + s)}</b><br><span class="small">${statusLine(s)}</span></p>${act}</div>`;
}
export function meCard() {
  const any = hasAnswers();
  return `<div class="card" id="me-psv">${meHead(t("pilotsurveys.me_title"))}<p class="small">${privacyLine()}</p>
    ${SURVEY_IDS.map(surveyRow).join("")}
    ${any ? `<div class="row wrap"><button class="btn ghost" data-act="psvexport">${t("pilotsurveys.export")}</button><button class="linkbtn" data-act="psvdelete">${t("pilotsurveys.delete")}</button></div>` : ""}
    <p class="small" id="psv-me-msg" role="status" aria-live="polite">${esc(SV.msg)}</p></div>`;
}

onAfterRender(() => {
  const view = $("#view"); if (!view) return;
  if (S.view === "road" && !$("#psv-offer")) {
    const s = offerFor();
    if (s) {
      const head = view.querySelector(".road-head");
      if (head) head.insertAdjacentHTML("afterend", offerCard(s)); else view.insertAdjacentHTML("afterbegin", offerCard(s));
      const x = svStore()[s];
      if (!x.shown) { x.shown = true; svSave(); track("survey_shown", ev(s)); }
    }
  }
  if (S.view === "me" && !$("#me-psv") && (isParticipant() || hasAnswers())) {
    /* beside the pilot card when it is there, else just before "Start over" */
    const pilot = $("#me-pilot"), reset = view.querySelector(':scope > .card [data-act="reset"]'), last = reset && reset.closest(".card");
    if (pilot) pilot.insertAdjacentHTML("afterend", meCard()); else if (last) last.insertAdjacentHTML("beforebegin", meCard()); else view.insertAdjacentHTML("beforeend", meCard());
  }
  if (S.view !== "me") SV.msg = "";
  if (S.view !== "psurvey") SV.thanks = false;
}, 660);

/* ---------- The form (view "psurvey") ---------- */
/* "Question 3 of 14", at the start of the question's legend (or label), so a screen reader hears it with the question. */
let PROG = "";
const optLabel = (q, o) => t("pilotsurveys.opt." + q.labels + "." + o);
function choiceHtml(q, a) {
  const name = "psv-" + q.id;
  const opts = q.options.map((o) => `<label class="check"><input type="radio" name="${name}" value="${o}" ${a[q.id] === o ? "checked" : ""}> ${optLabel(q, o)}</label>`).join("");
  let extra = "";
  if (q.extra && q.extra.kind === "number") {
    extra = `<div class="psv-extra"><label for="psv-${q.extra.id}">${t("pilotsurveys.q." + q.extra.id)}</label>
      <input type="number" inputmode="numeric" id="psv-${q.extra.id}" name="${q.extra.id}" min="${q.extra.min}" max="${q.extra.max}" step="1" value="${esc(a[q.extra.id] == null ? "" : a[q.extra.id])}"></div>`;
  } else if (q.extra && q.extra.kind === "text") extra = `<div class="psv-extra">${textHtml(q.extra.id, a, false)}</div>`;
  const note = q.price ? `<p class="small psv-note" id="psv-price-note">${t("pilotsurveys.price_note")}</p>` : "";
  return `<fieldset class="psv-q"${q.price ? ' aria-describedby="psv-price-note"' : ""}><legend id="q-now">${PROG}${t("pilotsurveys.q." + q.id)}</legend>${note}<div class="psv-opts">${opts}</div></fieldset>${extra}`;
}
function textHtml(id, a, main) {
  const v = typeof a[id] === "string" ? a[id] : "";
  const label = main ? `<label for="psv-${id}" id="q-now" class="psv-legend">${PROG}${t("pilotsurveys.q." + id)}</label>` : `<label for="psv-${id}">${t("pilotsurveys.q." + id)}</label>`;
  return `${label}<p class="small" id="psv-${id}-hint">${t("pilotsurveys.text_optional")}</p>
    <textarea id="psv-${id}" name="${id}" rows="${main ? 5 : 3}" maxlength="${TEXT_MAX}" aria-describedby="psv-${id}-hint psv-${id}-count">${esc(v)}</textarea>
    <p class="small psv-count" id="psv-${id}-count">${t("pilotsurveys.counter", { used: formatNumber(v.length), max: formatNumber(TEXT_MAX) })}</p>`;
}
function gridHtml(q, a) {
  const g = a[q.id] && typeof a[q.id] === "object" ? a[q.id] : {};
  const rows = q.rows.map((r) => {
    const name = `psv-${q.id}-${r}`;
    const cells = q.scale.map((v) => {
      const lab = t("pilotsurveys.opt." + q.scaleLabels + "." + v), short = typeof v === "number" ? String(v) : lab;
      const sr = typeof v === "number" && lab !== short ? `<span class="sr-only"> ${esc(lab.replace(/^\d+\s*/, ""))}</span>` : "";
      return `<label class="${typeof v === "number" ? "psv-num" : "psv-word"}"><input type="radio" name="${name}" value="${v}" ${String(g[r]) === String(v) ? "checked" : ""}><span>${esc(short)}${sr}</span></label>`;
    }).join("");
    return `<fieldset class="psv-row"><legend>${t("pilotsurveys.row." + q.rowLabels + "." + r)}</legend><div class="psv-scale">${cells}</div></fieldset>`;
  }).join("");
  const ends = q.scaleLabels === "confidence" ? `<p class="small psv-ends" aria-hidden="true"><span>${t("pilotsurveys.opt.confidence.1")}</span><span>${t("pilotsurveys.opt.confidence.5")}</span></p>` : "";
  return `<fieldset class="psv-q psv-grid" aria-describedby="psv-${q.id}-hint"><legend id="q-now">${PROG}${t("pilotsurveys.q." + q.id)}</legend>
    <p class="small" id="psv-${q.id}-hint">${t("pilotsurveys.hint." + q.id)}</p>${ends}${rows}</fieldset>`;
}
function questionHtml(q, a) {
  if (q.kind === "choice") return choiceHtml(q, a);
  if (q.kind === "grid") return gridHtml(q, a);
  return textHtml(q.id, a, true);
}
function vSurvey() {
  const s = SURVEYS[SV.id] ? SV.id : "entry", x = svStore()[s], n = total(s);
  const back = `<button class="btn ghost" data-act="psvclose" style="align-self:flex-start">${x.done || SV.thanks ? t("pilotsurveys.back") : t("pilotsurveys.close")}</button>`;
  if (SV.thanks || x.done) {
    const body = x.synced === true ? t("pilotsurveys.done_sent") : serverConfigured() ? (signedIn() && x.synced === "refused" ? t("pilotsurveys.done_refused") : t("pilotsurveys.done_waiting")) : t("pilotsurveys.done_device");
    return `${back}<h1 class="h2">${t("pilotsurveys.thanks_title")}</h1>
      <div class="card" role="status" id="psv-thanks"><p>${body}</p></div>
      <div class="row wrap"><button class="btn" data-go="road">${t("pilotsurveys.to_road")}</button><button class="btn ghost" data-act="psvexport">${t("pilotsurveys.export")}</button></div>`;
  }
  if (!isParticipant() || (s === "exit" && !exitOpen())) return `${back}<h1 class="h2">${t("pilotsurveys.title." + s)}</h1><div class="card"><p>${t("pilotsurveys.not_open")}</p></div>`;
  const i = Math.max(0, Math.min(x.at, n - 1)), q = SURVEYS[s][i], last = i === n - 1;
  const pct = Math.round(((i + 1) / n) * 100);
  PROG = `<span class="psv-progress" id="psv-progress">${t("pilotsurveys.progress", { n: i + 1, total: n })}</span>`;
  return `${back}<h1 class="h2">${t("pilotsurveys.title." + s)}</h1>
    <div class="psv-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
    <form class="card psv-form" id="psv-form" data-survey="${s}" data-q="${q.id}" novalidate>
      ${questionHtml(q, x.a)}
      <div class="row wrap psv-nav">
        ${i > 0 ? `<button class="btn ghost" type="button" data-act="psvback">${t("pilotsurveys.prev")}</button>` : ""}
        <button class="btn" type="button" data-act="psvnext">${last ? t("pilotsurveys.finish") : t("pilotsurveys.next")}</button>
        <button class="btn ghost" type="button" data-act="psvskip">${last ? t("pilotsurveys.skip_finish") : t("pilotsurveys.skip")}</button>
      </div>
      <p class="small">${t("pilotsurveys.saved_note")}</p>
    </form>`;
}
registerView("psurvey", vSurvey, { tab: () => (SV.from === "me" ? "me" : "road") });

/* What the current page holds now, written into the saved answers (every change, and before moving on). */
function readPage() {
  const f = $("#psv-form"); if (!f) return;
  const s = f.dataset.survey, x = svStore()[s], q = SURVEYS[s].find((y) => y.id === f.dataset.q); if (!q) return;
  if (q.kind === "choice") {
    const c = f.querySelector(`input[name="psv-${q.id}"]:checked`);
    if (c) x.a[q.id] = c.value; else delete x.a[q.id];
    if (q.extra) { const e = f.querySelector(`#psv-${q.extra.id}`); if (e && e.value !== "") x.a[q.extra.id] = q.extra.kind === "number" ? e.value : e.value.slice(0, TEXT_MAX); else delete x.a[q.extra.id]; }
  } else if (q.kind === "grid") {
    const g = {};
    for (const r of q.rows) { const c = f.querySelector(`input[name="psv-${q.id}-${r}"]:checked`); if (c) g[r] = /^\d+$/.test(c.value) ? Number(c.value) : c.value; }
    if (Object.keys(g).length) x.a[q.id] = g; else delete x.a[q.id];
  } else {
    const e = f.querySelector(`#psv-${q.id}`); if (e && e.value) x.a[q.id] = e.value.slice(0, TEXT_MAX); else delete x.a[q.id];
  }
  svSave();
}
/* Clears the current page's answers (Skip). */
function clearPage() {
  const f = $("#psv-form"); if (!f) return;
  const s = f.dataset.survey, x = svStore()[s], q = SURVEYS[s].find((y) => y.id === f.dataset.q); if (!q) return;
  delete x.a[q.id]; if (q.extra) delete x.a[q.extra.id];
  svSave();
}
function show() { render(); if (!focusQuestion()) { const h = $("#psv-thanks"); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); } } }
function move(step) {
  const s = SV.id, x = svStore()[s], n = total(s);
  const next = x.at + step;
  if (next >= n) return finish(s);
  x.at = Math.max(0, next); svSave(); show();
  const v = $("#view"); if (v) v.scrollTop = 0;
}
async function finish(s) {
  const x = svStore()[s];
  x.done = Date.now(); if (!x.started) x.started = x.done; x.at = 0; svSave();
  track("survey_completed", ev(s));
  SV.thanks = true; show();
  if (serverConfigured() && signedIn()) { await svFlush(LOCALE.id); if (S.view === "psurvey") show(); }
}

onInput("#psv-form textarea", (el) => {
  const c = document.getElementById(el.id + "-count"); if (c) c.textContent = t("pilotsurveys.counter", { used: formatNumber(el.value.length), max: formatNumber(TEXT_MAX) });
  readPage();
});
onInput("#psv-form input", () => readPage());
/* radios: change, not input, in some browsers */
document.addEventListener("change", (e) => { if (e.target && e.target.closest && e.target.closest("#psv-form")) readPage(); });

registerAction("psvopen", (d) => {
  const s = SURVEYS[d.survey] ? d.survey : "entry", x = svStore()[s];
  SV.id = s; SV.thanks = false; SV.from = d.from === "me" ? "me" : "road";
  if (!x.started && !x.done) { x.started = Date.now(); x.at = 0; svSave(); track("survey_started", ev(s)); }
  go("psurvey"); focusQuestion();
});
registerAction("psvnotnow", (d) => {
  const s = SURVEYS[d.survey] ? d.survey : "entry"; svStore()[s].dismissed = true; svSave();
  toast(t("pilotsurveys.not_now_toast"));
  return RENDER;
});
registerAction("psvnext", () => { readPage(); move(1); });
registerAction("psvback", () => { readPage(); move(-1); });
registerAction("psvskip", () => { clearPage(); move(1); });
registerAction("psvclose", () => {
  readPage();
  const from = SV.from; SV.thanks = false;
  if (from === "me") { go("me"); showMeCard("me-psv"); } else go("road");
});
registerAction("psvexport", () => {
  const file = svExport(LOCALE.id);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([plainJson(file, 2)], { type: "application/json" }));
  a.download = "pawprentice-pilot-survey-answers.json"; a.hidden = true;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  SV.msg = t("pilotsurveys.exported");
  if (S.view === "me") { const m = $("#psv-me-msg"); if (m) m.textContent = SV.msg; } else toast(SV.msg);
});
registerAction("psvdelete", async () => {
  const server = serverConfigured() && signedIn() && SURVEY_IDS.some((s) => svStore()[s].synced === true);
  if (typeof window.confirm === "function" && !window.confirm(server ? t("pilotsurveys.delete_confirm_server") : t("pilotsurveys.delete_confirm"))) return;
  if (server) { const r = await svDeleteServer(); if (!r.ok) { SV.msg = t("pilotsurveys.delete_failed"); return render(); } }
  svForget(); SV.msg = t("pilotsurveys.deleted");
  render();
});

/* ---------- Start-up: send what waits, after sign-in and when back online ---------- */
const flush = () => svFlush(LOCALE.id).then((n) => { if (n && ["me", "psurvey"].includes(S.view)) render(); });
onBoot(() => {
  if (cloudOn()) TRCloud.onChange((u) => { if (u) setTimeout(flush, 500); });
  window.addEventListener("online", flush);
  setTimeout(flush, 1500);
});

/* For tests and the console (window.TR.pilotSurveys): the state, and the questions. */
export const PSV = { SV, svStore, QUOTE, isParticipant, exitOpen };
