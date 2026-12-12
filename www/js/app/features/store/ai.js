/* AI helper consent and "Report this answer" (aiConsent flag, off by default; docs/store-review.md).

   Apple 5.1.2(i): before the first question goes to Anthropic, an explicit consent screen that names Anthropic and
   says what is sent. The choice is kept on this device (trialrun.ai.v1: granted, version and time) and, when signed
   in, also in the consents table (kind ai_helper, with the exact wording). It can be withdrawn in Me. Changing
   CONSENT_VERSION asks everyone again.
   Google Play's AI-generated content policy: "Report this answer" under each answer, saved for the moderators in
   ai_answer_reports (supabase/migrations/0009_store.sql) and shown in the admin console (AI answers). Without
   Supabase it falls back to an email to the support address.

   Both use the question box's hooks (js/ask.js, TRAsk.setHooks). With the flag off this module registers nothing,
   stores nothing and the question box is exactly as before. */
import { addStrings } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { formatDate, plainJson, plainText, t } from "../../core/i18n.js";
import { RENDER, onAfterRender, onBoot, registerAction, registerMeCard } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { $, esc, meHead } from "../../core/ui.js";
import { track } from "../../core/util.js";
registerMeCard("ai-me", "account");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

export const ON = flag("aiConsent");
export const CONSENT_VERSION = "ai-helper-1";
export const AI_KEY = "trialrun.ai.v1";
const REASONS = ["harmful", "wrong", "offensive", "other"];
const reasonLabel = (r) => ({ harmful: t("store.reason_harmful"), wrong: t("store.reason_wrong"), offensive: t("store.reason_offensive"), other: t("store.reason_other") }[r]);

export function loadAi() { try { const v = JSON.parse(localStorage.getItem(AI_KEY) || "null"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } }
function saveAi(v) { try { localStorage.setItem(AI_KEY, JSON.stringify(v)); } catch (e) { /* kept in memory for this visit only */ } }
export const consented = () => { const c = loadAi().consent; return !!(c && c.granted === true && c.version === CONSENT_VERSION); };

let declined = false;   // "Not now", for this visit only: nothing is stored
let meMsg = "";
const node = (html) => { const d = document.createElement("div"); d.innerHTML = html.trim(); return d.firstElementChild; };
const signedIn = () => !!(window.TRCloud && TRCloud.enabled && typeof TRCloud.user === "function" && TRCloud.user());
const wording = () => "[" + CONSENT_VERSION + "] " + t("store.ai_wording");

/* ---------- Consent ---------- */
function gateNode() {
  if (consented()) return null;
  if (declined) return node(`<div class="card" id="ai-off"><h3>${t("store.ai_off_title")}</h3><p class="small">${t("store.ai_off")}</p><button class="btn ghost" data-act="aiagain">${t("store.ai_decide_again")}</button></div>`);
  return node(`<div class="card ai-consent" id="ai-consent" role="region" aria-labelledby="ai-consent-h"><h3 id="ai-consent-h" tabindex="-1">${t("store.ai_title")}</h3>
    <p>${t("store.ai_intro")}</p><ul><li>${t("store.ai_sent_question")}</li><li>${t("store.ai_sent_place")}</li><li>${t("store.ai_sent_history")}</li></ul>
    <p>${t("store.ai_not_sent")}</p><p class="small">${t("store.ai_log")} ${t("store.ai_more")}</p><p class="note">${t("store.ai_not_vet")}</p>
    <button class="btn" data-act="aiagree">${t("store.ai_agree")}</button><button class="btn ghost" data-act="ainotnow">${t("store.ai_not_now")}</button>
    <p class="small">${t("store.ai_change_later")}</p></div>`);
}

export function setConsent(granted) {
  const st = loadAi();
  st.consent = { granted, version: CONSENT_VERSION, at: Date.now() };
  saveAi(st);
  if (signedIn()) TRCloud.recordConsent("ai_helper", granted, wording()).catch(() => {});
  track("ai_consent", { granted, version: CONSENT_VERSION });
}

function refreshBox(focus) {
  if (window.TRAsk && typeof TRAsk.refresh === "function") TRAsk.refresh();
  const f = $(focus); if (f) f.focus({ preventScroll: false });
}

/* ---------- Me ---------- */
function meCardHtml() {
  const c = loadAi().consent; if (!c || !c.at) return "";
  const date = esc(formatDate(c.at, { day: "numeric", month: "long", year: "numeric" }));
  const on = c.granted === true && c.version === CONSENT_VERSION;
  return `<div class="card" id="ai-me">${meHead(t("store.me_title"))}<p class="small">${on ? t("store.me_on", { date }) : t("store.me_off", { date })}</p>
    ${on ? `<button class="btn ghost" data-act="aiwithdraw">${t("store.me_withdraw")}</button>` : ""}<p class="small" id="ai-me-msg" role="status" aria-live="polite">${meMsg}</p></div>`;
}

/* ---------- Report this answer ---------- */
const reportState = new WeakMap();   // answer (the question box's turn object) -> { open, reason, note, busy, ref, error }
function supabase() {
  const c = window.TR_CONFIG || {}, url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "", key = typeof c.supabaseAnonKey === "string" ? c.supabaseAnonKey.trim() : "";
  return /^https:\/\//.test(url) && key ? { url, key } : null;
}
const plainAnswer = (a) => String(a || "").replace(/\s?\[\d+\]/g, "").slice(0, 6000);

function mailtoHref(turn) {
  const c = window.TR_CONFIG || {}, to = typeof c.supportEmail === "string" ? c.supportEmail.trim() : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return "";
  const body = plainText(`${turn.question}\n\n${plainAnswer(turn.answer).slice(0, 1500)}${turn.id ? "\n\n" + turn.id : ""}`);
  return `mailto:${to}?subject=${encodeURIComponent(plainText(t("store.report_email_subject")))}&body=${encodeURIComponent(body)}`;
}

function drawReport(box, turn) {
  const st = reportState.get(turn) || {};
  if (st.ref) { box.innerHTML = `<p class="small ai-report-done" role="status">${t("store.report_sent", { ref: esc(st.ref) })}</p>`; return; }
  if (!supabase()) { const href = mailtoHref(turn); box.innerHTML = href ? `<a class="small" href="${esc(href)}">${t("store.report_by_email")}</a>` : ""; return; }
  if (!st.open) { box.innerHTML = `<button type="button" class="linkbtn ai-report-open" data-ai="open">${t("store.report")}</button>`; return; }
  const n = box.dataset.n;
  box.innerHTML = `<fieldset class="ai-report-form"><legend>${t("store.report_title")}</legend>
    ${REASONS.map((r) => `<label class="check"><input type="radio" name="ai-r-${n}" value="${r}" ${st.reason === r ? "checked" : ""}> ${reasonLabel(r)}</label>`).join("")}
    <label for="ai-note-${n}">${t("store.report_note")}</label><textarea id="ai-note-${n}" maxlength="500" rows="2">${esc(st.note || "")}</textarea>
    <p class="small">${t("store.report_privacy")}</p>
    <div class="row"><button type="button" class="btn" data-ai="send" ${st.busy ? "disabled" : ""}>${st.busy ? t("store.report_sending") : t("store.report_send")}</button><button type="button" class="btn ghost" data-ai="cancel">${t("store.report_cancel")}</button></div>
    <p class="small ai-report-msg" role="status" aria-live="polite">${st.error ? esc(st.error) : ""}</p></fieldset>`;
}

async function sendReport(box, turn, nation) {
  const st = reportState.get(turn), sb = supabase();
  if (!st || st.busy || !sb) return;
  if (!REASONS.includes(st.reason)) { st.error = t("store.report_pick"); drawReport(box, turn); const r = box.querySelector("input[type=radio]"); if (r) r.focus(); return; }
  st.busy = true; st.error = ""; drawReport(box, turn);
  let auth = sb.key;
  try { if (signedIn()) { const a = await TRCloud.accessToken(); if (a && a.ok && a.token) auth = a.token; } } catch (e) { /* send as not signed in */ }
  let ref = "";
  try {
    const res = await fetch(sb.url + "/rest/v1/rpc/report_ai_answer", {
      method: "POST", credentials: "omit",
      headers: { apikey: sb.key, Authorization: "Bearer " + auth, "Content-Type": "application/json" },
      body: plainJson({ p_reason: st.reason, p_question: String(turn.question || "").slice(0, 500), p_answer: plainAnswer(turn.answer), p_note: (st.note || "").trim().slice(0, 500) || null,
        p_answer_id: turn.id || null, p_safety: ["ok", "vet", "emergency"].includes(turn.safety) ? turn.safety : null, p_nation: nation || null })
    });
    const out = await res.json().catch(() => null);
    if (res.ok && typeof out === "string") ref = out;
  } catch (e) { ref = ""; }
  st.busy = false;
  if (ref) { st.ref = ref; st.open = false; track("ai_answer_reported", { reason: st.reason }); }
  else st.error = t("store.report_failed");
  if (box.isConnected) { drawReport(box, turn); const f = box.querySelector(ref ? ".ai-report-done" : "[data-ai=send]"); if (f && !ref) f.focus(); }
}

let reportCount = 0;
function reportNode(turn, nation) {
  const box = document.createElement("div");
  box.className = "ai-report"; box.dataset.n = String(++reportCount);
  drawReport(box, turn);
  box.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-ai]"); if (!b) return;
    const st = reportState.get(turn) || {}; reportState.set(turn, st);
    if (b.dataset.ai === "open") { st.open = true; drawReport(box, turn); const r = box.querySelector("input[type=radio]"); if (r) r.focus(); }
    else if (b.dataset.ai === "cancel") { st.open = false; st.error = ""; drawReport(box, turn); const o = box.querySelector("[data-ai=open]"); if (o) o.focus(); }
    else if (b.dataset.ai === "send") sendReport(box, turn, nation);
  });
  box.addEventListener("change", (e) => { const st = reportState.get(turn); if (st && e.target.type === "radio") { st.reason = e.target.value; st.error = ""; } });
  box.addEventListener("input", (e) => { const st = reportState.get(turn); if (st && e.target.tagName === "TEXTAREA") st.note = e.target.value.slice(0, 500); });
  return box;
}

if (ON) {
  addStrings("store");
  onBoot(() => { if (window.TRAsk && typeof TRAsk.setHooks === "function") TRAsk.setHooks({ gate: gateNode, answerFooter: reportNode }); });
  registerAction("aiagree", () => { declined = false; setConsent(true); refreshBox("#tr-ask-q"); });
  registerAction("ainotnow", () => { declined = true; track("ai_consent_later"); refreshBox("#ai-off button"); });
  registerAction("aiagain", () => { declined = false; refreshBox("#ai-consent h3"); });
  registerAction("aiwithdraw", () => { setConsent(false); declined = false; meMsg = t("store.me_withdrawn"); return RENDER; });
  onAfterRender(() => {
    if (S.view !== "me" || $("#ai-me")) return;
    const html = meCardHtml(); if (!html) return;
    const view = $("#view"), anchor = $("#acct") || $("#ins-me") || $("#me-local");
    if (anchor) anchor.insertAdjacentHTML("beforebegin", html); else if (view) view.insertAdjacentHTML("beforeend", html);
  });
}
