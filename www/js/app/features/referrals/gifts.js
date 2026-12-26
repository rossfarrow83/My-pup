/* Gift a pass (the referrals flag; docs/referrals.md). Website only: never in the iOS or Android apps, where a pass
   bought for someone else would have to go through the store's own in-app purchase (docs/store-review.md, item 10).

   1. "giftbuy": choose the pass (the normal price for this person's market, never a price test or a discount), an
      optional short message and an optional date to give it on, and tick the consent box (unticked to start).
      gift_create (the database) makes a pending gift; the payments Worker's /gift makes the Stripe Checkout page.
   2. Back from Checkout (?gift=<session>#gifts): the Stripe webhook marks the gift paid (gift_mark_paid).
   3. "gifts": the buyer's gifts. A paid gift's code is made and shown once (gift_reveal; only a hash is stored), with
      a #redeem= link for the recipient, who redeems it on the backers module's redeem screen. A lost code can be
      replaced (gift_new_code, at most three times: the old one stops working). An unpaid gift can be cancelled.
   We never send the code or the message for the buyer, and never ask who the recipient is.
   A refund before the code is used revokes it (gift_refunded, from the Worker's webhook). */
import { addStrings } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { formatDate, plainJson, plainText, t } from "../../core/i18n.js";
import { onAfterRender, onBoot, registerAction, registerView } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { baseUrl } from "../../core/site.js";
import { S } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { cloudOn } from "../account.js";
import * as prices from "../payments/prices.js";
import { rpc, signedIn, storeBuild } from "./index.js";

addStrings("referrals");

const PASSES = ["learner", "household"];
const STATUSES = ["pending", "paid", "redeemed", "refunded", "revoked"];
const BUY_ERRORS = ["invalid_input", "contact_details", "message_not_allowed", "too_many_gifts", "consent_required", "not_on_sale", "not_found", "signed_out",
  "too_many_requests", "not_signed_in", "session_expired", "offline", "network", "disabled", "not_set_up", "unknown"];
const CODE_ERRORS = ["not_found", "already_revealed", "too_many_codes", "not_signed_in", "session_expired", "offline", "network", "unknown"];
const pick = (list, c) => (list.includes(c) ? c : "unknown");

/* Runtime state. list: gift_mine's answer, null (not loaded) or false (failed). codes: codes shown this visit, by gift id. */
export const GF = { pass: "learner", message: "", sendOn: "", consent: false, busy: false, msg: "", ok: "", list: null, codes: {}, confirm: "", back: "" };

const payUrl = () => String((window.TR_CONFIG || {}).paymentsUrl || "").trim().replace(/\/+$/, "");
export const giftsOn = () => flag("referrals") === true && flag("payments") === true && !storeBuild() && !!payUrl() && cloudOn();
const market = () => { try { return prices.payMarket(); } catch (e) { return null; } };
/* With the monthly plan (December 2026) a gift is some months of the plan paid up front (prices.json gifts.months),
   and gifts are not on sale until that is decided and gift passes end after those months (docs/payments.md).
   The price: the normal monthly price times the months, no price test, no discount (the Worker charges the same). */
const giftMonths = () => { try { return prices.PRICES.gifts.onSale ? prices.PRICES.gifts.months : 0; } catch (e) { return 0; } };
const priceOf = (pass, m) => (m && giftMonths() && Number.isInteger(m[pass]) && m[pass] > 0 ? prices.fmtPrice({ amount: m[pass] * giftMonths(), currency: m.currency }) : "");
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const inDays = (n) => { const d = new Date(Date.now() + n * 86400000); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const dateText = (iso) => { const ms = Date.parse(String(iso || "") + (String(iso).length === 10 ? "T12:00:00" : "")); return Number.isFinite(ms) ? formatDate(ms, { day: "numeric", month: "long", year: "numeric" }) : ""; };
const back = () => `<button class="btn ghost" data-go="me" data-me="rf-me" style="align-self:flex-start">${t("referrals.back")}</button>`;
const msgs = () => `${GF.ok ? `<div class="ok" id="gf-ok" role="status"><p>${GF.ok}</p></div>` : ""}${GF.msg ? `<div class="alert" id="gf-msg" role="alert"><p>${GF.msg}</p></div>` : ""}`;
function focusMsg() { const f = $("#gf-ok") || $("#gf-msg"); if (f) { f.tabIndex = -1; f.focus(); } }

/* ---------- Buying a gift ---------- */
function vGiftBuy() {
  const head = `${back()}<h1>${t("referrals.gift_heading")}</h1><p class="lede">${t("referrals.gift_lede")}</p>`;
  if (storeBuild()) return `${head}<div class="card" id="gf-store"><p>${t("referrals.gift_not_in_app")}</p></div>`;
  if (!giftsOn()) return `${head}<div class="card" id="gf-off"><p>${t("referrals.gift_not_set_up")}</p></div>`;
  if (!signedIn()) return `${head}<div class="card" id="gf-signin"><p>${t("referrals.gift_sign_in")}</p><button class="btn" data-go="me" data-me="acct">${t("referrals.go_sign_in")}</button></div>`;
  const m = market();
  if (!m || !giftMonths()) return `${head}<div class="card" id="gf-nosale"><p>${m ? t("referrals.gift_paused") : t("referrals.gift_not_on_sale")}</p></div>`;
  const opts = PASSES.map((p) => `<label class="check"><input type="radio" name="gf-pass" value="${p}" ${GF.pass === p ? "checked" : ""}> ${t("referrals.gift_pass." + p, { price: priceOf(p, m), months: giftMonths() })}</label>`).join("");
  return `${head}${GF.back === "cancelled" ? `<div class="card" id="gf-cancelled" role="status"><p>${t("referrals.gift_cancelled")}</p></div>` : ""}
    <form class="card" id="gf-form" novalidate>
      <fieldset><legend>${t("referrals.gift_choose")}</legend>${opts}</fieldset>
      <p class="small">${t("referrals.gift_price_note", { months: giftMonths() })}</p>
      <label for="gf-message">${t("referrals.gift_message_label")}</label>
      <textarea id="gf-message" rows="3" maxlength="200" aria-describedby="gf-message-hint">${esc(GF.message)}</textarea>
      <p class="small" id="gf-message-hint">${t("referrals.gift_message_hint")}</p>
      <label for="gf-date">${t("referrals.gift_date_label")}</label>
      <input type="date" id="gf-date" min="${today()}" max="${inDays(365)}" value="${esc(GF.sendOn)}" aria-describedby="gf-date-hint">
      <p class="small" id="gf-date-hint">${t("referrals.gift_date_hint")}</p>
      <label class="check"><input type="checkbox" id="gf-consent" ${GF.consent ? "checked" : ""}> ${t("referrals.gift_consent")}</label>
      <button class="btn" type="button" data-act="gfpay" ${GF.busy ? "disabled" : ""}>${t("referrals.gift_pay")}</button>
    </form>${msgs()}
    <p><button class="btn ghost" data-go="gifts">${t("referrals.your_gifts_button")}</button></p>`;
}
function readForm() {
  const p = document.querySelector('input[name="gf-pass"]:checked'); if (p && PASSES.includes(p.value)) GF.pass = p.value;
  const m = $("#gf-message"); if (m) GF.message = m.value.slice(0, 200);
  const d = $("#gf-date"); if (d) GF.sendOn = /^\d{4}-\d{2}-\d{2}$/.test(d.value) ? d.value : "";
  const c = $("#gf-consent"); if (c) GF.consent = !!c.checked;
}
registerAction("gfpay", async () => {
  if (GF.busy || !giftsOn() || !signedIn()) return;
  readForm(); GF.msg = ""; GF.ok = ""; GF.back = "";
  if (!GF.consent) { GF.msg = t("referrals.gift_error.consent_required"); render(); focusMsg(); return; }
  const m = market(); if (!m) { GF.msg = t("referrals.gift_error.not_on_sale"); render(); focusMsg(); return; }
  GF.busy = true; render();
  let fail = "";
  try {
    const made = await rpc("gift_create", { p_pass: GF.pass, p_message: GF.message.trim() || null, p_send_on: GF.sendOn || null });
    if (!made.ok || !made.data || !made.data.id) { fail = made.code || "unknown"; return; }
    let tk = null; try { tk = await TRCloud.accessToken(); } catch (e) { tk = null; }
    if (!tk || !tk.ok) { fail = "not_signed_in"; return; }
    let rid = ""; try { rid = crypto.randomUUID(); } catch (e) { rid = made.data.id; }
    let res, data = {};
    try {
      res = await fetch(payUrl() + "/gift", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tk.token },
        body: plainJson({ gift: made.data.id, market: m.id, consent: true, requestId: rid }) });
      data = await res.json().catch(() => ({}));
    } catch (e) { fail = "offline"; return; }
    if (!res.ok || !data.url || !/^https:\/\//.test(data.url)) { fail = data.error || "unknown"; rpc("gift_cancel", { p_gift: made.data.id }); return; }
    GF.message = ""; GF.sendOn = ""; GF.consent = false;
    location.assign(data.url);
  } finally {
    GF.busy = false;
    if (fail) { GF.msg = t("referrals.gift_error." + pick(BUY_ERRORS, fail)); render(); focusMsg(); }
  }
});

/* ---------- Your gifts ---------- */
async function loadGifts() { const r = await rpc("gift_mine"); GF.list = r.ok && Array.isArray(r.data) ? r.data : false; }
const redeemLink = (code) => baseUrl().replace(/#.*$/, "") + "#redeem=" + encodeURIComponent(code);
function giftCard(g) {
  const status = STATUSES.includes(g.status) ? g.status : "pending", code = GF.codes[g.id];
  const lines = [`<p><span class="chip">${t("referrals.gift_status." + status)}</span> ${t("referrals.gift_pass_name." + (PASSES.includes(g.pass) ? g.pass : "learner"))}</p>`];
  if (g.send_on) lines.push(`<p class="small">${t("referrals.gift_send_on", { date: dateText(g.send_on) })}</p>`);
  if (g.message) lines.push(`<p class="small">${t("referrals.gift_message_shown")} ${esc(g.message)}</p>`);
  if (status === "pending") lines.push(`<p class="small">${t("referrals.gift_paid_wait")}</p><button class="btn ghost" data-act="gfcancel" data-id="${esc(g.id)}">${t("referrals.gift_cancel")}</button>`);
  if (status === "paid" && code) {
    lines.push(`<label for="gf-code-${esc(g.id)}">${t("referrals.gift_code_label")}</label><input type="text" readonly id="gf-code-${esc(g.id)}" value="${esc(code)}" spellcheck="false">
      <label for="gf-link-${esc(g.id)}">${t("referrals.gift_link_label")}</label><input type="text" readonly id="gf-link-${esc(g.id)}" value="${esc(redeemLink(code))}" spellcheck="false">
      <p class="small">${t("referrals.gift_code_once")}</p>
      <button class="btn ghost" data-act="gfcopy" data-id="${esc(g.id)}">${t("referrals.gift_copy_code")}</button>`);
  } else if (status === "paid" && !g.revealed) {
    lines.push(`<button class="btn" data-act="gfreveal" data-id="${esc(g.id)}">${t("referrals.gift_get_code")}</button>`);
  } else if (status === "paid") {
    lines.push(`<p class="small">${t("referrals.gift_hint", { hint: esc(g.hint || "") })}</p>`);
    if (+g.reissues_left > 0) {
      lines.push(GF.confirm === g.id
        ? `<p class="small" id="gf-confirm">${t("referrals.gift_new_code_note", { left: +g.reissues_left })}</p><div class="row wrap"><button class="btn" data-act="gfnew" data-id="${esc(g.id)}">${t("referrals.gift_new_code_yes")}</button><button class="btn ghost" data-act="gfnewno">${t("referrals.gift_new_code_no")}</button></div>`
        : `<button class="btn ghost" data-act="gfnewask" data-id="${esc(g.id)}">${t("referrals.gift_new_code")}</button>`);
    }
  }
  if (status === "redeemed" && g.redeemed_at) lines.push(`<p class="small">${t("referrals.gift_redeemed_on", { date: dateText(g.redeemed_at) })}</p>`);
  return `<li class="card" id="gf-${esc(g.id)}">${lines.join("")}</li>`;
}
function vGifts() {
  const head = `${back()}<h1>${t("referrals.gifts_heading")}</h1>`;
  if (storeBuild()) return `${head}<div class="card" id="gf-store"><p>${t("referrals.gift_not_in_app")}</p></div>`;
  if (!cloudOn() || !signedIn()) return `${head}<div class="card" id="gf-signin"><p>${t("referrals.gift_sign_in")}</p><button class="btn" data-go="me" data-me="acct">${t("referrals.go_sign_in")}</button></div>`;
  const ret = GF.back === "paid" ? `<div class="ok" id="gf-back" role="status"><p>${t("referrals.gift_thanks")}</p></div>` : "";
  if (GF.list === null) {
    Promise.resolve().then(loadGifts).then(() => { if (S.view === "gifts") render(); });
    return `${head}${ret}<p class="small" role="status">${t("referrals.loading")}</p>`;
  }
  if (GF.list === false) return `${head}${ret}<div class="alert" role="alert" id="gf-error"><p>${t("referrals.load_error")}</p></div><button class="btn ghost" data-act="gfreload">${t("referrals.try_again")}</button>`;
  return `${head}${ret}${msgs()}
    ${GF.list.length ? `<ul class="plain" id="gf-list">${GF.list.map(giftCard).join("")}</ul>` : `<div class="card" id="gf-none"><p>${t("referrals.gifts_none")}</p></div>`}
    <p class="small">${t("referrals.gift_how_redeem")}</p>
    ${giftsOn() ? `<p><button class="btn ghost" data-go="giftbuy">${t("referrals.gift_button")}</button></p>` : ""}`;
}
async function codeCall(name, id) {
  if (GF.busy) return;
  GF.busy = true; GF.msg = ""; GF.ok = "";
  try {
    const r = await rpc(name, { p_gift: id });
    if (r.ok && r.data && r.data.code) {
      GF.codes[id] = String(r.data.code); GF.confirm = "";
      if (Array.isArray(GF.list) && r.data.gift) GF.list = GF.list.map((g) => (g.id === id ? r.data.gift : g));
      GF.ok = t("referrals.gift_code_ready");
    } else { GF.msg = t("referrals.gift_code_error." + pick(CODE_ERRORS, r.code)); if (r.code === "already_revealed") GF.list = null; }
  } finally { GF.busy = false; }
  render();
  const f = $("#gf-code-" + id) || $("#gf-msg"); if (f) f.focus();
}
registerAction("gfreveal", (d) => codeCall("gift_reveal", d.id));
registerAction("gfnewask", (d) => { GF.confirm = d.id; render(); const b = document.querySelector('[data-act="gfnew"]'); if (b) b.focus(); });
registerAction("gfnewno", () => { GF.confirm = ""; render(); });
registerAction("gfnew", (d) => codeCall("gift_new_code", d.id));
registerAction("gfreload", () => { GF.list = null; render(); });
registerAction("gfcopy", (d) => {
  const code = GF.codes[d.id]; if (!code) return;
  const said = (m) => { GF.ok = m; GF.msg = ""; render(); focusMsg(); };
  try { navigator.clipboard.writeText(plainText(code)).then(() => said(t("referrals.copied")), () => said(t("referrals.copy_by_hand"))); } catch (e) { said(t("referrals.copy_by_hand")); }
});
registerAction("gfcancel", async (d) => {
  if (GF.busy) return;
  GF.busy = true;
  try { const r = await rpc("gift_cancel", { p_gift: d.id }); if (r.ok) { GF.ok = t("referrals.gift_cancelled_done"); GF.list = null; } else GF.msg = t("referrals.load_error"); } finally { GF.busy = false; }
  render(); focusMsg();
});

/* ---------- Start-up ---------- */
registerView("giftbuy", vGiftBuy, { tab: "me" });
registerView("gifts", vGifts, { tab: "me" });
onBoot(() => {
  /* Back from Stripe Checkout: ?gift=<session id>#gifts or ?gift=cancelled#giftbuy. The address is tidied either way. */
  try {
    const u = new URL(location.href), g = u.searchParams.get("gift");
    if (g) {
      GF.back = g === "cancelled" ? "cancelled" : /^cs_(test|live)_[A-Za-z0-9]{10,250}$/.test(g) ? "paid" : "";
      u.searchParams.delete("gift"); history.replaceState(null, "", u.pathname + (u.search || "") + u.hash);
    }
  } catch (e) { /* not a normal page address */ }
  if (cloudOn()) TRCloud.onChange(() => { GF.list = null; GF.codes = {}; if (["gifts", "giftbuy"].includes(S.view)) render(); });
});
/* Codes are only kept while the screen is open. */
onAfterRender(() => { if (!["gifts", "giftbuy"].includes(S.view)) { GF.codes = {}; GF.confirm = ""; if (GF.back === "paid") GF.back = ""; } });
