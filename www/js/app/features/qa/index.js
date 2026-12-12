/* The expert Q&A board (expertQA flag; supabase/migrations/0036_expert_qa.sql; docs/expert-qa.md).

   - Learn gets an "Ask an expert" card. The board (view qa) lists published questions by topic, with a search; anyone
     may read it, signed in or not. A question (view qaq, link #qa=ID) shows its answers from verified experts, each
     with a badge (profession, "verified on <date>", their declared interests, at most one link: their approved
     directory listing) and the line "not a substitute for your vet".
   - Asking (view qaask) needs an account and "I am 18 or over", as for meet-ups. Before anything is sent the health
     screen (screen.js, the AI helper's own rules) runs: an emergency is never sent, the person is told to phone their
     vet now; a health question needs the "this is not a diagnosis" tick. Contact details, addresses and personal data
     are refused here (rules.js) and again in the database, with the rate limits.
   - Every question waits for a moderator (admin Q&A tab) before anyone else sees it. My questions (qamine) shows where
     each one is, and lets the person delete it.
   - Helpful votes (no downvotes) and Report on the question and on every answer, for signed-in people. Signed out,
     Report opens the support form. There are no private messages anywhere: nobody can contact anyone through the board.
   - Experts (qaexpert) declare their interests before a first answer; their answers publish at once.

   With the flag off this module is not fetched: no card, no screens, no #qa= route, nothing sent. */
import { addStrings } from "../../core/content.js";
import { formatDate, plainJson, t } from "../../core/i18n.js";
import { onAfterRender, onBoot, registerAction, registerLinkRoute, registerView } from "../../core/registry.js";
import { render, setHash } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, esc, focusView } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { cloudOn } from "../account.js";
import { AGE_BANDS, LIMITS, PROFESSIONS, REPORT_REASONS, TOPICS, questionProblem, safeListingUrl, textProblem } from "./rules.js";
import { healthScreen } from "./screen.js";

addStrings("qa");

export const signedIn = () => cloudOn() && !!(window.TRCloud && TRCloud.user());

/* Runtime state, not saved. board: qa_board's answer (null: not loaded, false: failed). */
export const QA = {
  topic: "", search: "", board: null, more: false, busy: false,
  id: "", q: null,                       // the open question (qa_question's answer, null: loading, false: not found)
  me: null,                              // qa_me's answer (null: not loaded, false: failed)
  mine: null,                            // qa_my_questions
  ask: null,                             // the question being written: { title, body, topic, age_band, screen, ack }
  report: null,                          // the report form open: { answer: "" | id }
  confirm: "",                           // a question id waiting for "Yes, delete it"
  msg: "", ok: ""
};

/* ---------- Talking to Supabase (REST, like features/referrals/index.js) ---------- */
const ERRORS = ["not_signed_in", "adult_required", "qa_suspended", "invalid_input", "contact_details", "personal_data", "self_promotion",
  "objectionable", "health_emergency", "health_ack_required", "too_many_pending", "too_many_questions", "too_many_votes", "too_many_reports",
  "too_many_answers", "question_not_found", "answer_not_found", "own_answer", "own_question", "already_answered", "under_review", "not_expert",
  "expert_lapsed", "conflicts_required", "session_expired", "offline", "network", "disabled", "unknown"];
export const errCode = (c) => (ERRORS.includes(c) ? c : "unknown");
const errText = (c) => t("qa.err." + errCode(c));
function base() {
  const c = window.TR_CONFIG || {}, url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "";
  return /^https?:\/\/[^\s/]+(:\d+)?$/.test(url) && c.supabaseAnonKey ? { url, key: c.supabaseAnonKey } : null;
}
/* A database function: { ok, data } or { ok: false, code }. Reading the board works signed out (the public key). */
export async function rpc(name, args, open = false) {
  const b = base();
  if (!b) return { ok: false, code: "disabled" };
  if (navigator.onLine === false) return { ok: false, code: "offline" };
  let tk = null;
  if (signedIn()) { try { tk = await TRCloud.accessToken(); } catch (e) { tk = null; } }
  if ((!tk || !tk.ok) && !open) return { ok: false, code: "not_signed_in" };
  let res;
  try {
    res = await fetch(b.url + "/rest/v1/rpc/" + name, { method: "POST", credentials: "omit", cache: "no-store",
      headers: { apikey: b.key, Authorization: "Bearer " + (tk && tk.ok ? tk.token : b.key), Accept: "application/json", "Content-Type": "application/json" },
      body: plainJson(args || {}) });
  } catch (e) { return { ok: false, code: "network" }; }
  let data = null;
  try { const text = await res.text(); data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (!res.ok) { const m = data && typeof data.message === "string" ? data.message.trim() : ""; return { ok: false, code: m || (res.status === 401 ? "session_expired" : "unknown") }; }
  return { ok: true, data };
}

/* ---------- Small pieces ---------- */
const topicName = (x) => t("qa.topic." + (TOPICS.includes(x) ? x : "other"));
const ageName = (x) => t("qa.age." + (AGE_BANDS.includes(x) ? x : "not_home"));
const profName = (x) => t("qa.profession." + (PROFESSIONS.includes(x) ? x : "vet"));
const day = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? formatDate(Date.UTC(+m[1], +m[2] - 1, +m[3]), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : ""; };
const paras = (s) => String(s || "").split(/\n{2,}/).map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");
const msgsHtml = () => `${QA.ok ? `<div class="ok" id="qa-ok" role="status"><p>${esc(QA.ok)}</p></div>` : ""}${QA.msg ? `<div class="alert" id="qa-msg" role="alert"><p>${esc(QA.msg)}</p></div>` : ""}`;
const back = (to, label) => `<button class="btn ghost" data-act="qago" data-to="${to}" style="align-self:flex-start">${label}</button>`;
const vetLine = () => `<p class="small qa-vet-line"><b>${t("qa.not_vet_substitute")}</b></p>`;
const supportReport = (what) => "support.html?category=content&about=" + encodeURIComponent(t("qa.report_about", { what }).slice(0, 200));
function focusMsg() { const f = $("#qa-ok") || $("#qa-msg"); if (f) { f.tabIndex = -1; f.focus(); } }
function show(view, hash) { S.view = view; save(); render(); const v = $("#view"); if (v) v.scrollTop = 0; setHash(hash || view); focusView(); }

/* ---------- Learn: the card ---------- */
function learnCardHtml() {
  return `<div class="card" id="qa-learn"><div class="row"><div class="grow"><h3>${t("qa.card_heading")}</h3><p class="small">${t("qa.card_body")}</p></div></div>
    <button class="btn ghost" data-act="qago" data-to="qa">${t("qa.card_button")}</button></div>`;
}
onAfterRender(() => {
  if (S.view !== "learn" || S.learn.open || $("#qa-learn")) return;
  const prac = $('#view [data-act="pracgo"]'), card = prac && prac.closest(".card"), v = $("#view");
  if (card) card.insertAdjacentHTML("afterend", learnCardHtml()); else if (v) v.insertAdjacentHTML("beforeend", learnCardHtml());
}, 20);

/* ---------- The board ---------- */
export async function loadBoard(more = false) {
  const before = more && QA.board && QA.board.length ? QA.board[QA.board.length - 1].published_at : null;
  const r = await rpc("qa_board", { p_topic: QA.topic || null, p_search: QA.search || null, p_before: before }, true);
  if (!r.ok || !r.data) { if (!more) QA.board = false; QA.msg = more ? errText(r.code) : ""; return; }
  const items = Array.isArray(r.data.items) ? r.data.items : [];
  QA.board = more && Array.isArray(QA.board) ? QA.board.concat(items) : items;
  QA.more = !!r.data.more;
}
function itemHtml(x) {
  const n = +x.answers || 0, profs = Array.isArray(x.professions) ? x.professions.filter((p) => PROFESSIONS.includes(p)) : [];
  return `<li class="card qa-item"><h2 class="h3"><button class="linkish" data-act="qaopen" data-id="${esc(x.id)}">${esc(x.title)}</button></h2>
    <p class="small">${esc(x.excerpt || "")}${String(x.excerpt || "").length >= 160 ? "…" : ""}</p>
    <p class="small"><span class="chip">${esc(topicName(x.topic))}</span> <span class="chip">${esc(ageName(x.age_band))}</span>
      ${x.health === "vet" ? `<span class="chip warn">${t("qa.health_chip")}</span>` : ""}</p>
    <p class="small">${n ? t("qa.answers_from", { count: n, who: profs.map(profName).join(", ") }) : t("qa.no_answers_yet")}</p></li>`;
}
function vBoard() {
  const head = `${back("learn", t("qa.back_learn"))}<h1>${t("qa.title")}</h1><p class="lede">${t("qa.lede")}</p>
    <div class="card" id="qa-safety"><p><b>${t("qa.emergency_short")}</b></p>${vetLine()}<p class="small">${t("qa.no_messages")}</p></div>
    <div class="row wrap">${cloudOn() ? `<button class="btn" data-act="qago" data-to="qaask">${t("qa.ask_button")}</button>` : ""}
      ${signedIn() ? `<button class="btn ghost" data-act="qago" data-to="qamine">${t("qa.mine_button")}</button>` : ""}
      ${QA.me && QA.me.expert ? `<button class="btn ghost" data-act="qago" data-to="qaexpert">${t("qa.expert_button")}</button>` : ""}</div>
    <div class="card stack" id="qa-filter" role="search">
      <label for="qa-topic">${t("qa.topic_label")}</label>
      <select class="sel" id="qa-topic"><option value="">${t("qa.all_topics")}</option>${TOPICS.map((x) => `<option value="${x}" ${QA.topic === x ? "selected" : ""}>${esc(topicName(x))}</option>`).join("")}</select>
      <label for="qa-search">${t("qa.search_label")}</label>
      <input type="text" id="qa-search" maxlength="${LIMITS.search[1]}" value="${esc(QA.search)}" autocomplete="off">
      <button class="btn ghost" data-act="qafilter">${t("qa.search_button")}</button></div>`;
  if (!base()) return `${head}<div class="card" id="qa-off"><p>${t("qa.accounts_off")}</p></div>`;
  if (QA.board === null) {
    Promise.resolve().then(() => loadBoard()).then(() => { if (S.view === "qa") render(); });
    return `${head}<p class="small" role="status">${t("qa.loading")}</p>`;
  }
  if (QA.board === false) return `${head}<div class="alert" role="alert" id="qa-error"><p>${t("qa.load_error")}</p></div><button class="btn ghost" data-act="qareload">${t("qa.try_again")}</button>`;
  const found = QA.board.length;
  return `${head}<p class="small" role="status" id="qa-count">${found ? t("qa.showing", { count: found }) : QA.topic || QA.search ? t("qa.none_found") : t("qa.none_yet")}</p>
    <ul class="stack qa-list" style="list-style:none;padding:0">${QA.board.map(itemHtml).join("")}</ul>
    ${QA.more ? `<button class="btn ghost" data-act="qamore">${t("qa.more")}</button>` : ""}${msgsHtml()}
    <p class="note">${t("qa.board_note")}</p>`;
}
registerAction("qafilter", () => {
  const topic = ($("#qa-topic") || {}).value || "", search = String(($("#qa-search") || {}).value || "").trim().replace(/\s+/g, " ");
  if (search && search.length < LIMITS.search[0]) { QA.msg = t("qa.search_short"); render(); focusMsg(); return; }
  QA.topic = TOPICS.includes(topic) ? topic : ""; QA.search = search.slice(0, LIMITS.search[1]); QA.board = null; QA.msg = ""; render();
  const c = $("#qa-search"); if (c) c.focus();
});
registerAction("qareload", () => { QA.board = null; QA.msg = ""; render(); });
registerAction("qamore", async () => { if (QA.busy) return; QA.busy = true; try { await loadBoard(true); } finally { QA.busy = false; } render(); });

/* ---------- Me (signed in): qa_me ---------- */
export async function loadMe() {
  if (!signedIn()) { QA.me = null; return; }
  const r = await rpc("qa_me");
  QA.me = r.ok && r.data ? r.data : false;
}

/* ---------- One question ---------- */
export function openQuestion(id) {
  const x = String(id || "").toLowerCase();
  if (!/^[0-9a-f-]{36}$/.test(x)) { QA.id = ""; S.view = "qa"; setHash("qa"); save(); return; }
  if (QA.id !== x) { QA.q = null; QA.report = null; QA.msg = ""; QA.ok = ""; }
  QA.id = x; S.view = "qaq"; setHash("qa=" + x); save();
}
async function loadQuestion() {
  const r = await rpc("qa_question", { p_id: QA.id }, true);
  QA.q = r.ok && r.data ? r.data : r.code === "question_not_found" ? false : "error";
}
function badgeHtml(e) {
  if (!e) return "";
  const listing = e.listing && safeListingUrl(e.listing.url);
  return `<div class="qa-badge"><p><b>${esc(e.name || "")}</b> <span class="chip good">${esc(profName(e.profession))}</span></p>
    <p class="small">${e.current ? t("qa.verified_on", { date: day(e.verified_on) }) : t("qa.verified_lapsed", { date: day(e.verified_on) })}${e.body ? " · " + t("qa.member_of", { body: esc(e.body) }) : ""}</p>
    <p class="small">${e.conflicts_none ? t("qa.conflicts_none") : t("qa.conflicts", { what: esc(e.conflicts || "") })}</p>
    ${listing ? `<p class="small">${t("qa.listing_intro")} <a href="${esc(listing)}" target="_blank" rel="noopener noreferrer nofollow">${esc(e.listing.name || listing)}</a></p>` : ""}</div>`;
}
function reportFormHtml(answer) {
  const R = QA.report;
  if (!R || R.answer !== answer) return "";
  return `<div class="stack sub" id="qa-report"><h3 class="h4">${answer ? t("qa.report_answer_heading") : t("qa.report_question_heading")}</h3>
    <label for="qa-report-reason">${t("qa.report_reason_label")}</label>
    <select class="sel" id="qa-report-reason">${REPORT_REASONS.map((x) => `<option value="${x}">${t("qa.reason." + x)}</option>`).join("")}</select>
    <label for="qa-report-note">${t("qa.report_note_label")}</label>
    <textarea id="qa-report-note" rows="3" maxlength="${LIMITS.note}"></textarea>
    <p class="small">${t("qa.report_note_help")}</p>
    <div class="row wrap"><button class="btn" data-act="qareportsend">${t("qa.report_send")}</button><button class="btn ghost" data-act="qareportclose">${t("qa.cancel")}</button></div></div>`;
}
function reportButton(answer, what) {
  if (!signedIn()) return `<a class="small" href="${esc(supportReport(what))}">${answer ? t("qa.report_answer") : t("qa.report_question")}</a>`;
  return `<button class="btn ghost small" data-act="qareport" data-answer="${esc(answer)}" aria-expanded="${QA.report && QA.report.answer === answer ? "true" : "false"}">${answer ? t("qa.report_answer") : t("qa.report_question")}</button>`;
}
function answerHtml(a, q) {
  const e = a.expert || {}, n = +a.helpful || 0;
  const vote = a.mine ? `<p class="small">${t("qa.helpful_count", { count: n })}</p>`
    : signedIn() ? `<button class="btn ghost small" data-act="qavote" data-id="${esc(a.id)}" aria-pressed="${a.voted ? "true" : "false"}">${t("qa.helpful_button", { count: n })}</button>`
    : `<p class="small">${t("qa.helpful_count", { count: n })} · ${t("qa.sign_in_to_vote")}</p>`;
  return `<li class="card qa-answer" id="qa-a-${esc(a.id)}"><h2 class="h3">${t("qa.answer_by", { name: esc(e.name || ""), profession: esc(profName(e.profession)) })}</h2>
    ${badgeHtml(e)}${paras(a.body)}${vetLine()}
    <div class="row wrap">${vote}${a.mine ? "" : reportButton(a.id, q.title + " / " + (e.name || ""))}</div>${reportFormHtml(a.id)}</li>`;
}
const STATUS = ["pending", "published", "rejected", "hidden"];
function statusHtml(q) {
  if (!q.mine) return "";
  const s = STATUS.includes(q.status) ? q.status : "pending";
  return `<div class="card" id="qa-status"><p><span class="chip ${s === "published" ? "good" : s === "pending" ? "" : "warn"}">${t("qa.status." + s)}</span> ${t("qa.status_note." + s)}</p>
    ${s === "rejected" && q.reject_category ? `<p class="small">${t("qa.reject." + q.reject_category)}</p>` : ""}</div>`;
}
function answerFormHtml(q) {
  const me = QA.me && QA.me.expert;
  if (!me || q.mine || q.answered_by_me || !q.published_at) return "";
  if (!me.can_answer) return `<div class="card" id="qa-answer-blocked"><p class="small">${me.status === "active" && me.current === false ? t("qa.expert_lapsed_note") : t("qa.expert_declare_first")}</p>
    <button class="btn ghost" data-act="qago" data-to="qaexpert">${t("qa.expert_button")}</button></div>`;
  return `<div class="card stack" id="qa-answer-form"><h2 class="h3">${t("qa.answer_heading")}</h2>
    <p class="small">${t("qa.answer_rules")}</p>
    <label for="qa-answer-body">${t("qa.answer_label")}</label>
    <textarea id="qa-answer-body" rows="8" maxlength="${LIMITS.answer[1]}"></textarea>
    <button class="btn" data-act="qaanswer">${t("qa.answer_send")}</button></div>`;
}
function vQuestion() {
  const head = back("qa", t("qa.back_board"));
  if (!QA.id) return `${head}<h1>${t("qa.title")}</h1><p>${t("qa.not_found")}</p>`;
  if (QA.q === null) {
    Promise.resolve().then(loadQuestion).then(() => { if (S.view === "qaq") render(); });
    return `${head}<h1>${t("qa.title")}</h1><p class="small" role="status">${t("qa.loading")}</p>`;
  }
  if (QA.q === false) return `${head}<h1>${t("qa.title")}</h1><div class="card" id="qa-gone"><p>${t("qa.not_found")}</p></div>`;
  if (QA.q === "error") return `${head}<h1>${t("qa.title")}</h1><div class="alert" role="alert" id="qa-error"><p>${t("qa.load_error")}</p></div><button class="btn ghost" data-act="qaretry">${t("qa.try_again")}</button>`;
  const q = QA.q, answers = Array.isArray(q.answers) ? q.answers : [];
  return `${head}<h1 class="h2">${esc(q.title)}</h1>
    <p class="small"><span class="chip">${esc(topicName(q.topic))}</span> <span class="chip">${esc(ageName(q.age_band))}</span>${q.published_at ? " " + t("qa.asked_on", { date: day(q.published_at) }) : ""}</p>
    ${statusHtml(q)}
    <div class="card" id="qa-question">${paras(q.body)}
      ${q.health === "vet" ? `<p class="small" id="qa-health-note"><b>${t("qa.health_chip")}:</b> ${t("qa.health_note")}</p>` : ""}
      <div class="row wrap">${q.mine ? "" : reportButton("", q.title)}</div>${reportFormHtml("")}</div>
    ${msgsHtml()}
    <h2 class="h3" id="qa-answers-heading">${answers.length ? t("qa.answers_heading", { count: answers.length }) : t("qa.no_answers_yet")}</h2>
    <ul class="stack" style="list-style:none;padding:0" aria-labelledby="qa-answers-heading">${answers.map((a) => answerHtml(a, q)).join("")}</ul>
    ${answerFormHtml(q)}
    <p class="note">${t("qa.answers_note")}</p>`;
}
registerAction("qaopen", (d) => { openQuestion(d.id); render(); const v = $("#view"); if (v) v.scrollTop = 0; focusView(); });
registerAction("qaretry", () => { QA.q = null; render(); });
registerAction("qavote", async (d, b) => {
  if (QA.busy || !QA.q || !Array.isArray(QA.q.answers)) return;
  const a = QA.q.answers.find((x) => x.id === d.id); if (!a) return;
  QA.busy = true; QA.msg = "";
  try {
    const r = await rpc("qa_vote", { p_answer: a.id, p_helpful: !a.voted });
    if (r.ok && r.data) { a.voted = !!r.data.voted; a.helpful = +r.data.helpful || 0; }
    else QA.msg = errText(r.code);
  } finally { QA.busy = false; }
  render();
  const again = document.querySelector(`[data-act="qavote"][data-id="${CSS.escape(a.id)}"]`); if (again) again.focus();
  if (QA.msg) focusMsg();
});
registerAction("qareport", (d) => {
  QA.report = QA.report && QA.report.answer === (d.answer || "") ? null : { answer: d.answer || "" }; QA.ok = ""; QA.msg = ""; render();
  const s = $("#qa-report-reason"); if (s) s.focus();
});
registerAction("qareportclose", () => {
  const answer = QA.report ? QA.report.answer : ""; QA.report = null; render();
  const b = document.querySelector(`[data-act="qareport"][data-answer="${CSS.escape(answer)}"]`); if (b) b.focus();
});
registerAction("qareportsend", async () => {
  if (QA.busy || !QA.report || !QA.q) return;
  const reason = ($("#qa-report-reason") || {}).value || "", note = String(($("#qa-report-note") || {}).value || "").trim().slice(0, LIMITS.note);
  if (!REPORT_REASONS.includes(reason)) return;
  QA.busy = true;
  try {
    const r = await rpc("qa_report", { p_question: QA.q.id, p_answer: QA.report.answer || null, p_reason: reason, p_note: note || null });
    if (r.ok) { QA.report = null; QA.ok = t("qa.report_thanks"); QA.msg = ""; track("report_sent", { kind: "qa" }); }
    else { QA.msg = errText(r.code); QA.ok = ""; }
  } finally { QA.busy = false; }
  render(); focusMsg();
});
registerAction("qaanswer", async () => {
  if (QA.busy || !QA.q) return;
  const body = String(($("#qa-answer-body") || {}).value || "").trim();
  const bad = body.length < LIMITS.answer[0] || body.length > LIMITS.answer[1] ? "invalid_input" : textProblem(body, true);
  if (bad) { QA.msg = t("qa.answer_err." + bad); QA.ok = ""; render(); const ta = $("#qa-answer-body"); if (ta) ta.value = body; focusMsg(); return; }
  QA.busy = true;
  let r;
  try { r = await rpc("qa_answer_post", { p_question: QA.q.id, p_body: body }); } finally { QA.busy = false; }
  if (r.ok) { QA.ok = t("qa.answer_posted"); QA.msg = ""; await loadQuestion(); }
  else { QA.msg = ["contact_details", "personal_data", "self_promotion", "invalid_input"].includes(r.code) ? t("qa.answer_err." + r.code) : errText(r.code); QA.ok = ""; }
  render();
  if (!r.ok) { const ta = $("#qa-answer-body"); if (ta) ta.value = body; }
  focusMsg();
});

/* ---------- Asking ---------- */
const blankAsk = () => ({ title: "", body: "", topic: "", age_band: "", screen: "", ack: false });
function readAsk() {
  const A = QA.ask || (QA.ask = blankAsk());
  const v = (id) => String(($(id) || {}).value || "");
  if ($("#qa-title")) { A.title = v("#qa-title"); A.body = v("#qa-body"); A.topic = v("#qa-ask-topic"); A.age_band = v("#qa-age"); A.ack = !!($("#qa-ack") || {}).checked; }
  return A;
}
function gateHtml() {
  if (!cloudOn()) return `<div class="card" id="qa-off"><p>${t("qa.accounts_off")}</p></div>`;
  if (!signedIn()) return `<div class="card" id="qa-signin"><h2 class="h3">${t("qa.sign_in_heading")}</h2><p>${t("qa.sign_in_body")}</p><button class="btn" data-go="me" data-me="acct">${t("qa.go_sign_in")}</button></div>`;
  if (QA.me === null) { Promise.resolve().then(loadMe).then(() => { if (["qaask", "qamine", "qaexpert"].includes(S.view)) render(); }); return `<p class="small" role="status">${t("qa.loading")}</p>`; }
  if (QA.me === false) return `<div class="alert" role="alert" id="qa-error"><p>${t("qa.load_error")}</p></div><button class="btn ghost" data-act="qamereload">${t("qa.try_again")}</button>`;
  return "";
}
function emergencyHtml() {
  return `<div class="alert" role="alert" id="qa-emergency"><h2 class="h3">${t("qa.emergency_heading")}</h2><p>${t("qa.emergency_body")}</p>
    <p>${t("qa.emergency_out_of_hours")}</p><p class="small">${t("qa.emergency_not_sent")}</p>
    <div class="row wrap"><button class="btn ghost" data-act="qaeditask">${t("qa.emergency_edit")}</button><button class="btn ghost" data-act="qago" data-to="qa">${t("qa.back_board")}</button></div></div>`;
}
function vAsk() {
  const head = `${back("qa", t("qa.back_board"))}<h1>${t("qa.ask_title")}</h1><p class="lede">${t("qa.ask_lede")}</p>`;
  const gate = gateHtml(); if (gate) return head + gate;
  const me = QA.me;
  if (me.suspended) return `${head}<div class="alert" role="alert" id="qa-suspended"><p>${t("qa.err.qa_suspended")}</p></div>`;
  if (!me.adult) return `${head}<div class="card stack" id="qa-gate"><h2 class="h3">${t("qa.adult_heading")}</h2><p class="small">${t("qa.adult_body")}</p>
    <label class="check"><input type="checkbox" id="qa-adult"> ${t("qa.adult_check")}</label>
    <button class="btn" data-act="qaadult">${t("qa.continue")}</button>${msgsHtml()}</div>`;
  const A = QA.ask || (QA.ask = blankAsk());
  if (A.screen === "emergency") return head + emergencyHtml();
  return `${head}
    <div class="card" id="qa-ask-rules"><p><b>${t("qa.emergency_short")}</b></p><ul class="small rules-list"><li>${t("qa.rule_review")}</li><li>${t("qa.rule_private")}</li><li>${t("qa.rule_no_photos")}</li><li>${t("qa.rule_limits", { day: +me.questions_per_day || 0, pending: +me.pending_max || 0 })}</li></ul></div>
    <div class="card stack" id="qa-ask">
      <label for="qa-title">${t("qa.field_title")}</label>
      <input type="text" id="qa-title" maxlength="${LIMITS.title[1]}" value="${esc(A.title)}" aria-describedby="qa-title-help" autocomplete="off">
      <p class="small" id="qa-title-help">${t("qa.field_title_help", { min: LIMITS.title[0], max: LIMITS.title[1] })}</p>
      <label for="qa-body">${t("qa.field_body")}</label>
      <textarea id="qa-body" rows="7" maxlength="${LIMITS.body[1]}" aria-describedby="qa-body-help">${esc(A.body)}</textarea>
      <p class="small" id="qa-body-help">${t("qa.field_body_help", { min: LIMITS.body[0], max: LIMITS.body[1] })}</p>
      <label for="qa-ask-topic">${t("qa.topic_label")}</label>
      <select class="sel" id="qa-ask-topic"><option value="">${t("qa.choose")}</option>${TOPICS.map((x) => `<option value="${x}" ${A.topic === x ? "selected" : ""}>${esc(topicName(x))}</option>`).join("")}</select>
      <label for="qa-age">${t("qa.field_age")}</label>
      <select class="sel" id="qa-age"><option value="">${t("qa.choose")}</option>${AGE_BANDS.map((x) => `<option value="${x}" ${A.age_band === x ? "selected" : ""}>${esc(ageName(x))}</option>`).join("")}</select>
      ${A.screen === "vet" ? `<div class="card sub" id="qa-health"><h2 class="h3">${t("qa.health_heading")}</h2><p>${t("qa.health_body")}</p>
        <label class="check"><input type="checkbox" id="qa-ack" ${A.ack ? "checked" : ""}> ${t("qa.health_ack")}</label></div>` : ""}
      <button class="btn" data-act="qasend" ${QA.busy ? "disabled" : ""}>${t("qa.send")}</button>
    </div>${msgsHtml()}`;
}
registerAction("qamereload", () => { QA.me = null; render(); });
registerAction("qaadult", async () => {
  if (QA.busy) return;
  if (!($("#qa-adult") || {}).checked) { QA.msg = t("qa.adult_needed"); render(); focusMsg(); return; }
  QA.busy = true;
  try { const r = await rpc("qa_confirm_adult"); if (r.ok) { QA.msg = ""; await loadMe(); } else QA.msg = errText(r.code); } finally { QA.busy = false; }
  render(); if (QA.msg) focusMsg(); else { const f = $("#qa-title"); if (f) f.focus(); }
});
registerAction("qaeditask", () => { const A = QA.ask || (QA.ask = blankAsk()); A.screen = ""; QA.msg = ""; render(); const f = $("#qa-body"); if (f) f.focus(); });
registerAction("qasend", async () => {
  if (QA.busy) return;
  const A = readAsk(); QA.ok = "";
  const bad = questionProblem(A);
  if (bad) { QA.msg = t("qa.ask_err." + bad); render(); focusMsg(); return; }
  /* The health screen, before anything is sent: the AI helper's own rules (screen.js). */
  const level = healthScreen(A.title + "\n" + A.body);
  if (level === "emergency") { A.screen = "emergency"; QA.msg = ""; track("qa_screen_shown", { level: "emergency" }); render(); const e = $("#qa-emergency"); if (e) { e.tabIndex = -1; e.focus(); } return; }
  if (level === "vet" && A.screen !== "vet") { A.screen = "vet"; A.ack = false; QA.msg = ""; track("qa_screen_shown", { level: "vet" }); render(); const c = $("#qa-health"); if (c) { c.tabIndex = -1; c.focus(); } return; }
  if (level !== "vet") A.screen = "";
  if (level === "vet" && !A.ack) { QA.msg = t("qa.err.health_ack_required"); render(); focusMsg(); return; }
  QA.busy = true; QA.msg = ""; render();
  let r;
  try { r = await rpc("qa_ask", { p_title: A.title.trim(), p_body: A.body.trim(), p_topic: A.topic, p_age_band: A.age_band, p_health_ack: level === "vet" && A.ack }); }
  finally { QA.busy = false; }
  if (r.ok) {
    track("qa_question_sent", { topic: A.topic, health: level === "vet" });
    QA.ask = null; QA.mine = null; QA.me = null; QA.ok = t("qa.sent"); show("qamine"); focusMsg(); return;
  }
  if (r.code === "health_emergency") { A.screen = "emergency"; render(); const e = $("#qa-emergency"); if (e) { e.tabIndex = -1; e.focus(); } return; }
  if (r.code === "health_ack_required") A.screen = "vet";
  QA.msg = errText(r.code); render(); focusMsg();
});

/* ---------- My questions ---------- */
async function loadMine() { const r = await rpc("qa_my_questions"); QA.mine = r.ok && Array.isArray(r.data) ? r.data : false; }
function mineItem(x) {
  const s = STATUS.includes(x.status) ? x.status : "pending", n = +x.answers || 0;
  return `<li class="card"><h2 class="h3">${s === "published" ? `<button class="linkish" data-act="qaopen" data-id="${esc(x.id)}">${esc(x.title)}</button>` : esc(x.title)}</h2>
    <p class="small"><span class="chip ${s === "published" ? "good" : s === "pending" ? "" : "warn"}">${t("qa.status." + s)}</span> ${esc(topicName(x.topic))}${s === "published" ? " · " + (n ? t("qa.answers_count", { count: n }) : t("qa.no_answers_yet")) : ""}</p>
    <p class="small">${t("qa.status_note." + s)}</p>
    ${s === "rejected" && x.reject_category ? `<p class="small">${t("qa.reject." + x.reject_category)}</p>` : ""}
    ${QA.confirm === x.id ? `<div class="row wrap" id="qa-confirm"><p class="small grow">${t("qa.delete_confirm")}</p><button class="btn" data-act="qadelete" data-id="${esc(x.id)}">${t("qa.delete_yes")}</button><button class="btn ghost" data-act="qadeletecancel">${t("qa.cancel")}</button></div>`
      : `<button class="btn ghost small" data-act="qadeleteask" data-id="${esc(x.id)}">${t("qa.delete")}</button>`}</li>`;
}
function vMine() {
  const head = `${back("qa", t("qa.back_board"))}<h1>${t("qa.mine_title")}</h1><p class="lede">${t("qa.mine_lede")}</p>`;
  const gate = gateHtml(); if (gate) return head + gate;
  if (QA.mine === null) { Promise.resolve().then(loadMine).then(() => { if (S.view === "qamine") render(); }); return `${head}${msgsHtml()}<p class="small" role="status">${t("qa.loading")}</p>`; }
  if (QA.mine === false) return `${head}<div class="alert" role="alert" id="qa-error"><p>${t("qa.load_error")}</p></div><button class="btn ghost" data-act="qaminereload">${t("qa.try_again")}</button>`;
  return `${head}${msgsHtml()}${QA.mine.length ? `<ul class="stack" style="list-style:none;padding:0">${QA.mine.map(mineItem).join("")}</ul>` : `<p>${t("qa.mine_none")}</p>`}
    <button class="btn" data-act="qago" data-to="qaask">${t("qa.ask_button")}</button><p class="note">${t("qa.mine_note")}</p>`;
}
registerAction("qaminereload", () => { QA.mine = null; render(); });
registerAction("qadeleteask", (d) => { QA.confirm = d.id; render(); const b = $('#qa-confirm [data-act="qadelete"]'); if (b) b.focus(); });
registerAction("qadeletecancel", () => { const id = QA.confirm; QA.confirm = ""; render(); const b = document.querySelector(`[data-act="qadeleteask"][data-id="${CSS.escape(id)}"]`); if (b) b.focus(); });
registerAction("qadelete", async (d) => {
  if (QA.busy) return;
  QA.busy = true;
  try {
    const r = await rpc("qa_withdraw", { p_id: d.id });
    if (r.ok) { QA.ok = t("qa.deleted"); QA.msg = ""; QA.board = null; await loadMine(); }
    else { QA.msg = errText(r.code); QA.ok = ""; }
  } finally { QA.busy = false; QA.confirm = ""; }
  render(); focusMsg();
});

/* ---------- Experts: the declaration ---------- */
function vExpert() {
  const head = `${back("qa", t("qa.back_board"))}<h1>${t("qa.expert_title")}</h1>`;
  const gate = gateHtml(); if (gate) return head + gate;
  const e = QA.me.expert;
  if (!e) return `${head}<div class="card" id="qa-not-expert"><p>${t("qa.expert_not")}</p></div>`;
  const has = e.conflicts_none === false;
  return `${head}<p class="lede">${t("qa.expert_lede")}</p>
    <div class="card" id="qa-expert-badge"><h2 class="h3">${t("qa.expert_badge_heading")}</h2>${badgeHtml(e)}
      <p class="small">${e.status === "suspended" ? t("qa.expert_suspended") : e.current ? t("qa.expert_recheck", { date: day(e.recheck_by) }) : t("qa.expert_lapsed_note")}</p>
      <p class="small">${t("qa.expert_link_rule")}</p></div>
    <div class="card stack" id="qa-declare"><h2 class="h3">${t("qa.declare_heading")}</h2><p class="small">${t("qa.declare_body")}</p>
      <fieldset><legend>${t("qa.declare_legend")}</legend>
        <label class="check"><input type="radio" name="qa-coi" value="none" ${e.conflicts_none === true ? "checked" : ""}> ${t("qa.declare_none")}</label>
        <label class="check"><input type="radio" name="qa-coi" value="some" ${has ? "checked" : ""}> ${t("qa.declare_some")}</label></fieldset>
      <label for="qa-coi-text">${t("qa.declare_text_label")}</label>
      <textarea id="qa-coi-text" rows="3" maxlength="300" aria-describedby="qa-coi-help">${esc(has ? e.conflicts || "" : "")}</textarea>
      <p class="small" id="qa-coi-help">${t("qa.declare_text_help")}</p>
      <button class="btn" data-act="qadeclare">${t("qa.declare_save")}</button></div>${msgsHtml()}
    <div class="card"><h2 class="h3">${t("qa.expert_rules_heading")}</h2><ul class="small rules-list"><li>${t("qa.expert_rule_general")}</li><li>${t("qa.expert_rule_vet")}</li><li>${t("qa.expert_rule_private")}</li><li>${t("qa.expert_rule_promo")}</li></ul></div>`;
}
registerAction("qadeclare", async () => {
  if (QA.busy) return;
  const pick = (document.querySelector('input[name="qa-coi"]:checked') || {}).value || "", text = String(($("#qa-coi-text") || {}).value || "").trim();
  let bad = "";
  if (pick !== "none" && pick !== "some") bad = "pick";
  else if (pick === "some" && (text.length < 3 || text.length > 300)) bad = "text";
  else if (pick === "some") bad = textProblem(text, true);
  if (bad) { QA.msg = t("qa.declare_err." + bad); QA.ok = ""; render(); if (pick === "some") { const ta = $("#qa-coi-text"); if (ta) ta.value = text; } focusMsg(); return; }
  QA.busy = true;
  try {
    const r = await rpc("qa_expert_declare", { p_none: pick === "none", p_conflicts: pick === "some" ? text : null });
    if (r.ok && r.data) { QA.me = r.data; QA.ok = t("qa.declare_saved"); QA.msg = ""; }
    else { QA.msg = errText(r.code); QA.ok = ""; }
  } finally { QA.busy = false; }
  render(); focusMsg();
});

/* ---------- Moving around ---------- */
const VIEWS_QA = ["qa", "qaask", "qamine", "qaexpert"];
registerAction("qago", (d) => {
  const to = d.to === "learn" ? "learn" : VIEWS_QA.includes(d.to) ? d.to : "qa";
  QA.msg = ""; if (to !== "qamine") QA.ok = ""; QA.report = null; QA.confirm = "";
  if (to === "qa" && signedIn() && QA.me === null) loadMe().then(() => { if (S.view === "qa") render(); });
  if (to === "learn") S.learn.open = null;
  show(to);
});
registerLinkRoute("qa", openQuestion);
registerView("qa", vBoard, { tab: "learn" });
registerView("qaq", vQuestion, { tab: "learn" });
registerView("qaask", vAsk, { tab: "learn" });
registerView("qamine", vMine, { tab: "learn" });
registerView("qaexpert", vExpert, { tab: "learn" });
onBoot(() => {
  /* A saved question screen with nothing to show (after a reload without #qa=) goes back to the board. */
  if (S.view === "qaq" && !QA.id) S.view = "qa";
  if (!cloudOn()) return;
  TRCloud.onChange(() => { QA.me = null; QA.mine = null; QA.q = QA.id ? null : QA.q; QA.ask = null; if (VIEWS_QA.concat("qaq").includes(S.view)) render(); });
  if (signedIn()) loadMe().then(() => { if (S.view === "qa") render(); });
});
