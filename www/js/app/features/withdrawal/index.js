/* The EU withdrawal function (withdrawalButton flag, with payments; docs/withdrawal.md). DRAFT FOR LEGAL REVIEW (P173).

   Loaded only when both flags are on (main.js). It replaces the placeholder behind "Withdraw from contract here"
   (payments/paywall.js, the "withdraw" view) with the real thing, in two steps:
     1. "Withdraw from contract here" (the link on the paywall and the "Your plan" card in Me) opens a form: the person's
        name, the email address for the acknowledgement, and which plan. Nobody needs to be signed in. A subscription
        bought on this device (its Checkout session, kept on the device) and, signed in, the account's own plan are sent
        along, so the payments Worker can find it; an email address alone never ends a subscription.
     2. A summary with "Confirm withdrawal here". Only that sends the statement (POST /withdraw on the payments Worker,
        0056_withdrawal.sql), which records it with the time received, ends the subscription where it can, and queues
        the acknowledgement email (sent through the email Worker; nothing is sent while its SENDING is off).
   Then the screen says when it was received, the reference, what happened and that the acknowledgement is on its way.

   The link is also shown, with this flag, wherever someone in an EU market could need it during the withdrawal period:
   on the paywall (also with a plan already) and on the "Your plan" card in Me, website only (store purchases are
   withdrawn through the store). Nothing is stored on the device and nothing goes to analytics. */
import { addStrings } from "../../core/content.js";
import { LOCALE, formatDateTime, plainJson, t } from "../../core/i18n.js";
import { onAfterRender, onBeforeRender, onChange, onInput, registerAction, wrapView } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { payStore } from "../payments/entitlements.js";
import { PRICES, payMarket } from "../payments/prices.js";
import { storeBuild } from "../payments/store.js";
import { payUrl } from "../payments/web.js";

addStrings("withdrawal");

const PASSES = ["learner", "household"];
/* The same checks as the Worker (worker/payments/src/withdrawal.ts): letters and a little punctuation for the name. */
const NAME = /^[\p{L}\p{M}' .,-]{1,80}$/u;
const EMAIL = /^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/;

/* The checks' messages, by field. */
const ERR = { name: () => t("withdrawal.err.name"), email: () => t("withdrawal.err.email"), pass: () => t("withdrawal.err.pass") };
/* step: form, confirm or done. errors: field -> true when it has a problem. msg: the sending problem, worded. result: the Worker's answer once sent. */
export const WD = { step: "form", name: "", email: "", pass: "", errors: {}, msg: "", busy: false, result: null, requestId: "", focus: "", from: "me" };

const cloudOn = () => !!(window.TRCloud && TRCloud.enabled);
const signedIn = () => cloudOn() && !!TRCloud.user();
const canSend = () => !!payUrl() && /^https?:$/.test(location.protocol);
/* The subscription bought on this device: the newest Checkout session kept with its plan (ended ones too: the Worker
   then says it had already ended). */
const deviceSub = () => { const w = payStore().web.slice().sort((a, b) => (b.at || 0) - (a.at || 0)); return w.find((x) => !x.revoked) || w[0] || null; };
const euMarket = () => { const m = payMarket(); return !!m && m.withdrawal === "eu"; };
const euPass = () => payStore().web.some((w) => { const m = PRICES.markets.find((x) => x.id === w.market); return m && m.withdrawal === "eu"; });
const newId = () => { try { return crypto.randomUUID(); } catch (e) { return "wd-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10); } };
const passName = (p) => t("payments.pass." + p);

function field(id, key, label, value, extra, hint) {
  const err = WD.errors[key], ids = [hint ? id + "-hint" : "", err ? id + "-err" : ""].filter(Boolean).join(" ");
  return `<label for="${id}">${label}</label>${hint ? `<p class="small" id="${id}-hint">${hint}</p>` : ""}`
    + `<input type="text" id="${id}" value="${esc(value)}" ${extra}${ids ? ` aria-describedby="${ids}"` : ""}${err ? ' aria-invalid="true"' : ""}>`
    + (err ? `<p class="small wd-err" id="${id}-err">${ERR[key]()}</p>` : "");
}

function vForm() {
  const sub = deviceSub(), err = WD.errors.pass;
  const radios = PASSES.map((p) => `<label class="check"><input type="radio" name="wd-pass" value="${p}" ${WD.pass === p ? "checked" : ""}${err ? ' aria-describedby="wd-pass-err"' : ""}> ${passName(p)}</label>`).join("");
  const notes = [sub ? t("withdrawal.device_note") : "", signedIn() ? t("withdrawal.account_note") : "", !sub && !signedIn() ? t("withdrawal.other_note") : ""].filter(Boolean);
  return `<h1 class="h2" id="wd-h" tabindex="-1">${t("withdrawal.heading")}</h1>
    <p class="lede">${t("withdrawal.lede")}</p>
    ${storeBuild() ? `<div class="alert info"><p>${t("withdrawal.store_note")}</p></div>` : ""}
    <div class="card" id="wd-form">
      ${field("wd-name", "name", t("withdrawal.name_label"), WD.name, 'autocomplete="name" maxlength="80" spellcheck="false"')}
      ${field("wd-email", "email", t("withdrawal.email_label"), WD.email, 'inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="254"', t("withdrawal.email_hint"))}
      <fieldset class="wd-plans"${err ? ' aria-invalid="true"' : ""}><legend>${t("withdrawal.plan_legend")}</legend>${radios}${err ? `<p class="small wd-err" id="wd-pass-err">${ERR.pass()}</p>` : ""}</fieldset>
      ${notes.map((n) => `<p class="small">${n}</p>`).join("")}
      <button class="btn" data-act="wdnext">${t("withdrawal.continue")}</button>
    </div>
    <div class="card"><p class="small">${t("withdrawal.waiver_note")}</p><p class="small">${t("withdrawal.cancel_note")}</p></div>`;
}

function vConfirm() {
  const sub = deviceSub(), row = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
  return `<h1 class="h2" id="wd-h" tabindex="-1">${t("withdrawal.confirm_heading")}</h1>
    <p class="lede">${t("withdrawal.confirm_lede")}</p>
    <div class="card" id="wd-summary">
      <dl class="wd-sum">${row(t("withdrawal.sum_name"), esc(WD.name))}${row(t("withdrawal.sum_email"), esc(WD.email))}${row(t("withdrawal.sum_plan"), passName(WD.pass))}${sub ? row(t("withdrawal.sum_device"), t("withdrawal.included")) : ""}${signedIn() ? row(t("withdrawal.sum_account"), t("withdrawal.included")) : ""}</dl>
      <button class="btn" data-act="wdconfirm" ${WD.busy ? "disabled" : ""}>${WD.busy ? t("withdrawal.sending") : t("withdrawal.confirm")}</button>
      <button class="btn ghost" data-act="wdedit" ${WD.busy ? "disabled" : ""}>${t("withdrawal.edit")}</button>
    </div>
    ${WD.msg ? `<div class="alert" id="wd-msg" role="alert" tabindex="-1"><p>${WD.msg}</p></div>` : ""}`;
}

function vDone() {
  const r = WD.result || {}, ms = Date.parse(r.receivedAt || "");
  const when = Number.isFinite(ms) ? formatDateTime(ms, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" }) : "";
  const outcome = ["cancelled", "cancel_at_period_end", "already_ended", "not_found", "cancel_failed", "received"].includes(r.outcome) ? r.outcome : "received";
  const refund = ["review", "refunded", "refund_failed"].includes(r.refund) ? r.refund : "";
  return `<h1 class="h2" id="wd-h" tabindex="-1">${t("withdrawal.done_heading")}</h1>
    <div class="ok" id="wd-done" role="status"><p><b>${t("withdrawal.received", { when: esc(when) })}</b></p><p>${t("withdrawal.reference", { reference: esc(r.reference || "") })}</p></div>
    <div class="card"><p>${t("withdrawal.outcome." + outcome)}</p>${refund ? `<p>${t("withdrawal.refund." + refund)}</p>` : ""}<p class="small">${t("withdrawal.ack", { email: esc(WD.email) })}</p></div>`;
}

function vWithdrawal() {
  const back = `<button class="btn ghost" data-go="${esc(WD.from)}"${WD.from === "me" ? ' data-me="pay-me"' : ""} style="align-self:flex-start">${t("payments.back")}</button>`;
  if (!canSend()) return `${back}<h1 class="h2" id="wd-h" tabindex="-1">${t("withdrawal.heading")}</h1><div class="card" id="wd-off"><p>${t("withdrawal.not_set_up")}</p></div>`;
  return back + (WD.step === "done" ? vDone() : WD.step === "confirm" ? vConfirm() : vForm());
}
/* The placeholder view stays registered by paywall.js; with this flag the real function draws it. */
wrapView("withdraw", () => vWithdrawal);

/* ---------- Reading and checking the form ---------- */
function readForm() {
  const n = $("#wd-name"), e = $("#wd-email"), p = document.querySelector('input[name="wd-pass"]:checked');
  if (n) WD.name = n.value; if (e) WD.email = e.value;
  if (p && PASSES.includes(p.value)) WD.pass = p.value;
}
function check() {
  const errors = {}, name = WD.name.normalize("NFC").replace(/\s+/g, " ").trim(), email = WD.email.trim();
  if (!NAME.test(name) || !/\p{L}/u.test(name)) errors.name = true;
  if (email.length > 254 || !EMAIL.test(email)) errors.email = true;
  if (!PASSES.includes(WD.pass)) errors.pass = true;
  WD.name = name; WD.email = email; WD.errors = errors;
  return !Object.keys(errors).length;
}
const firstError = () => (WD.errors.name ? "#wd-name" : WD.errors.email ? "#wd-email" : WD.errors.pass ? 'input[name="wd-pass"]' : "");

onInput("#wd-name", (el) => { WD.name = el.value; });
onInput("#wd-email", (el) => { WD.email = el.value; });
onChange('input[name="wd-pass"]', (el) => { if (PASSES.includes(el.value)) WD.pass = el.value; });

registerAction("wdnext", () => {
  readForm();
  if (!check()) { WD.focus = firstError(); render(); return; }
  WD.step = "confirm"; WD.msg = ""; WD.requestId = newId(); WD.focus = "#wd-h"; render();
});
registerAction("wdedit", () => { if (WD.busy) return; WD.step = "form"; WD.msg = ""; WD.focus = "#wd-h"; render(); });
registerAction("wdconfirm", async () => {
  if (WD.busy || WD.step !== "confirm" || !check()) return;
  WD.busy = true; WD.msg = ""; render();
  const sub = deviceSub(), headers = { "Content-Type": "application/json" };
  try { if (signedIn()) { const tk = await TRCloud.accessToken(); if (tk && tk.ok && tk.token) headers.Authorization = "Bearer " + tk.token; } } catch (e) { /* sent signed out */ }
  let res = null, data = {};
  try {
    res = await fetch(payUrl() + "/withdraw", { method: "POST", cache: "no-store", headers,
      body: plainJson({ name: WD.name, email: WD.email, pass: WD.pass, ref: sub ? sub.ref : undefined, locale: String(LOCALE.id || "en").toLowerCase(), requestId: WD.requestId }) });
    data = await res.json().catch(() => ({}));
  } catch (e) { res = null; }
  WD.busy = false;
  if (res && res.ok && data.ok) { WD.result = data; WD.step = "done"; WD.focus = "#wd-h"; }
  else if (res && res.status === 400 && Array.isArray(data.fields) && data.fields.some((f) => ["name", "email", "pass"].includes(f))) {
    WD.errors = Object.fromEntries(data.fields.filter((f) => ["name", "email", "pass"].includes(f)).map((f) => [f, true]));
    WD.step = "form"; WD.focus = firstError();
  } else { WD.msg = res ? t("withdrawal.failed") : t("withdrawal.offline"); WD.focus = "#wd-msg"; }
  render();
});

/* ---------- Where "Back" goes, the link where it is needed, and focus ---------- */
let last = "me", here = false;
onBeforeRender(() => {
  if (S.view === "withdraw") { if (!here) { WD.from = ["paywall", "me"].includes(last) ? last : "me"; WD.focus = WD.focus || "#wd-h"; } here = true; return; }
  /* Leaving starts the next visit afresh (what was typed stays, until the page is closed). */
  if (here) Object.assign(WD, { step: "form", msg: "", errors: {}, result: null, busy: false });
  here = false; last = S.view;
});
onAfterRender(() => {
  const view = $("#view");
  if (!view || storeBuild()) { focus(); return; }
  if (S.view === "paywall" && euMarket() && !view.querySelector('[data-go="withdraw"]')) {
    const at = view.querySelector(".pay-once") || view.querySelector("#pay-msg");
    if (at) at.insertAdjacentHTML("afterend", `<p class="small" id="wd-paywall"><span>${t("withdrawal.paywall_note")}</span> <button class="linkish" data-go="withdraw">${t("payments.withdraw_link")}</button></p>`);
  }
  const card = view.querySelector("#pay-me");
  if (card && (euMarket() || euPass()) && !card.querySelector('[data-go="withdraw"]')) {
    const msg = card.querySelector("#pay-me-msg");
    (msg || card.lastElementChild).insertAdjacentHTML("afterend", `<p class="small" id="wd-me"><button class="linkish" data-go="withdraw">${t("payments.withdraw_link")}</button></p>`);
  }
  focus();
});
function focus() {
  if (!WD.focus || S.view !== "withdraw") return;
  const el = document.querySelector(WD.focus); WD.focus = "";
  if (el) el.focus();
}
