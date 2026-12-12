/* Referrals and gifting in the app (the referrals flag; supabase/migrations/0033_referrals.sql; docs/referrals.md).

   - Me gets a "Gifts and friends" card: Gift a pass (gifts.js), Your gifts, Invite a friend, Redeem a code (the
     backers module's redeem screen, which the referrals flag also switches on, for gift, partner and backer codes).
   - Invite a friend: a personal link, <site>#ref=CODE. The code is random (referral_my_link); the link carries nothing
     about the person. They see counts only (friends who joined, still to finish, thank-yous), never who.
   - #ref=CODE opens "A friend invited you". The code waits on this device (trialrun.referrals.v1) until the person is
     signed in and taps "Link the invite" (referral_accept). Nothing is linked without that tap.
   - Every rule (rate limits, no self-referral, the reward only after the qualifying step, caps, one per household) is
     enforced in the database. The reward rule comes from the database too, as data, and is shown as a placeholder
     until the owner decides (referral_rules.placeholder).
   - This install's random id (crypto.randomUUID) goes with the link and the accept, so the database can refuse the
     referrer's own device. It is stored there only as a hash.
   - Store builds: Invite a friend shows only when the rule says the apps may show it (store_ok); gift buying is hidden
     (gifts.js) and codes are redeemed on the website, as for backer codes (docs/store-review.md, item 10).

   With the flag off this module is not fetched: no card, no #ref= route, nothing stored or sent. */
import { addStrings } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { plainJson, plainText, t } from "../../core/i18n.js";
import { onAfterRender, onBoot, registerAction, registerBadge, registerLinkRoute, registerMeCard, registerView } from "../../core/registry.js";
import { render, setHash } from "../../core/router.js";
import { baseUrl } from "../../core/site.js";
import { S, save } from "../../core/state.js";
import { $, esc, meHead, toast } from "../../core/ui.js";
import { cloudOn } from "../account.js";
import { badgeCheck } from "../badges.js";
import * as store from "../payments/store.js";
registerMeCard("rf-me", "community");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

export const refOn = () => flag("referrals") === true;
export const storeBuild = () => !!store.storeBuild?.();
export const signedIn = () => cloudOn() && !!TRCloud.user();
const KEY = "trialrun.referrals.v1";

addStrings("referrals");

/* Runtime state (not in the saved progress). link: referral_my_link's answer, null (not loaded) or false (failed). */
export const RF = { link: null, busy: false, msg: "", ok: "", status: "", mine: null };

/* ---------- This device: a random install id and a pending invite code ---------- */
function readLocal() { try { const d = JSON.parse(localStorage.getItem(KEY) || "{}"); return d && typeof d === "object" ? d : {}; } catch (e) { return {}; } }
function writeLocal(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* private mode: kept for this page only */ } }
export function deviceId() {
  const d = readLocal();
  if (typeof d.device === "string" && /^[A-Za-z0-9-]{16,64}$/.test(d.device)) return d.device;
  let id = "";
  try { id = crypto.randomUUID(); } catch (e) { id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""); }
  d.device = id; writeLocal(d);
  return id;
}
const tidyRef = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
export const pendingRef = () => { const r = tidyRef(readLocal().ref); return r.length === 10 ? r : ""; };
function setPendingRef(code) { const d = readLocal(); if (code) d.ref = code; else delete d.ref; writeLocal(d); }

/* ---------- Talking to Supabase (REST; the same way as backers.js) ---------- */
const ERRORS = ["code_invalid", "self_referral", "same_device", "device_used", "device_required", "already_referred", "not_new", "same_household",
  "too_many_attempts", "not_signed_in", "session_expired", "offline", "network", "disabled", "unknown"];
export const errCode = (c) => (ERRORS.includes(c) ? c : "unknown");
function base() {
  const c = window.TR_CONFIG || {}, url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "";
  return /^https?:\/\/[^\s/]+(:\d+)?$/.test(url) && c.supabaseAnonKey ? { url, key: c.supabaseAnonKey } : null;
}
/* A database function as the signed-in person: { ok, data } or { ok: false, code }. */
export async function rpc(name, args) {
  const b = base();
  if (!b) return { ok: false, code: "disabled" };
  if (navigator.onLine === false) return { ok: false, code: "offline" };
  let tk = null; try { tk = await TRCloud.accessToken(); } catch (e) { tk = null; }
  if (!tk || !tk.ok) return { ok: false, code: "not_signed_in" };
  let res;
  try {
    res = await fetch(b.url + "/rest/v1/rpc/" + name, { method: "POST", credentials: "omit", cache: "no-store",
      headers: { apikey: b.key, Authorization: "Bearer " + tk.token, Accept: "application/json", "Content-Type": "application/json" }, body: plainJson(args || {}) });
  } catch (e) { return { ok: false, code: "network" }; }
  let data = null;
  try { const text = await res.text(); data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (!res.ok) { const m = data && typeof data.message === "string" ? data.message.trim() : ""; return { ok: false, code: m || (res.status === 401 ? "session_expired" : "unknown") }; }
  return { ok: true, data };
}

/* ---------- The rule, in words ---------- */
const STEPS = ["certificate_issued", "theory_passed", "pass_held"], REWARDS = ["badge", "lesson_pack", "discount"];
const stepText = (rule) => t("referrals.step." + (rule && STEPS.includes(rule.step) ? rule.step : "certificate_issued"));
function ruleHtml(rule) {
  if (!rule) return "";
  const reward = REWARDS.includes(rule.reward) ? rule.reward : "badge";
  return `<div class="card" id="rf-rule"><h2 class="h3">${t("referrals.how_heading")}</h2>
    <p>${t("referrals.reward_line." + reward, { step: stepText(rule) })}</p>
    <p class="small">${t("referrals.rules", { step: stepText(rule), month: +rule.monthly_cap || 0, total: +rule.total_cap || 0 })}</p>
    ${rule.placeholder ? `<p class="small"><span class="chip">${t("referrals.placeholder_chip")}</span> ${t("referrals.placeholder_note")}</p>` : ""}</div>`;
}

/* ---------- Invite a friend ---------- */
export async function loadLink() {
  if (!signedIn()) { RF.link = null; return; }
  const r = await rpc("referral_my_link", { p_device: deviceId() });
  RF.link = r.ok && r.data ? r.data : false;
  if (badgeCheck(false)) save();
}
export const inviteUrl = (code) => baseUrl().replace(/#.*$/, "") + "#ref=" + code;
const back = () => `<button class="btn ghost" data-go="me" data-me="rf-me" style="align-self:flex-start">${t("referrals.back")}</button>`;
function vInvite() {
  const head = `${back()}<h1>${t("referrals.invite_heading")}</h1><p class="lede">${t("referrals.invite_lede")}</p>`;
  if (!cloudOn()) return `${head}<div class="card" id="rf-off"><p>${t("referrals.accounts_off")}</p></div>`;
  if (!signedIn()) return `${head}<div class="card" id="rf-signin"><h2 class="h3">${t("referrals.sign_in_heading")}</h2><p>${t("referrals.sign_in_body")}</p><button class="btn" data-go="me" data-me="acct">${t("referrals.go_sign_in")}</button></div>`;
  if (RF.link === null) {
    Promise.resolve().then(loadLink).then(() => { if (S.view === "invite") render(); });
    return `${head}<p class="small" role="status">${t("referrals.loading")}</p>`;
  }
  if (RF.link === false) return `${head}<div class="alert" role="alert" id="rf-error"><p>${t("referrals.load_error")}</p></div><button class="btn ghost" data-act="rfreload">${t("referrals.try_again")}</button>`;
  const L = RF.link, rule = L.rule || null;
  if (storeBuild() && !(rule && rule.store_ok)) return `${head}<div class="card" id="rf-store"><p>${t("referrals.not_in_app")}</p></div>`;
  if (L.revoked || !L.code) return `${head}<div class="card" id="rf-revoked"><p>${t("referrals.revoked")}</p><p class="small"><a href="support.html">${t("referrals.support")}</a></p></div>`;
  const url = inviteUrl(L.code), capped = rule && +L.month_rewards >= +rule.monthly_cap;
  return `${head}
    <div class="card" id="rf-link"><h2 class="h3">${t("referrals.your_link")}</h2>
      <label for="rf-url">${t("referrals.link_label")}</label>
      <input type="text" id="rf-url" readonly value="${esc(url)}" spellcheck="false">
      <p class="small">${t("referrals.link_note")}</p>
      <div class="row wrap"><button class="btn" data-act="rfcopy">${t("referrals.copy")}</button>${navigator.share ? `<button class="btn ghost" data-act="rfshare">${t("referrals.share")}</button>` : ""}</div>
      <p class="small" id="rf-copy-msg" role="status" aria-live="polite">${esc(RF.status)}</p></div>
    <div class="card" id="rf-counts"><h2 class="h3">${t("referrals.counts_heading")}</h2>
      <p>${t("referrals.counts", { joined: +L.joined || 0, waiting: +L.waiting || 0, rewarded: +L.rewarded || 0 })}</p>
      ${capped ? `<p class="small" id="rf-capped">${t("referrals.capped")}</p>` : ""}
      <p class="small">${t("referrals.counts_note")}</p></div>
    ${ruleHtml(rule)}`;
}
registerAction("rfreload", () => { RF.link = null; render(); });
registerAction("rfcopy", () => {
  const url = RF.link && RF.link.code ? inviteUrl(RF.link.code) : "", st = $("#rf-copy-msg");
  const said = (m) => { RF.status = m; if (st) st.textContent = m; };
  try { navigator.clipboard.writeText(plainText(url)).then(() => said(t("referrals.copied")), () => said(t("referrals.copy_by_hand"))); } catch (e) { said(t("referrals.copy_by_hand")); }
  const el = $("#rf-url"); if (el) el.select();
});
registerAction("rfshare", async () => {
  if (!RF.link || !RF.link.code || !navigator.share) return;
  try { await navigator.share({ title: plainText(t("referrals.share_title")), text: plainText(t("referrals.share_text")), url: inviteUrl(RF.link.code) }); } catch (e) { /* closed the share sheet */ }
});

/* The thank-you badge: once a friend you invited has done the qualifying step, while the reward is the badge. */
registerBadge("goodneighbour", {
  ok: () => refOn() && !!(RF.link && +RF.link.rewarded > 0 && RF.link.rule && RF.link.rule.reward === "badge"),
  shown: () => refOn() && (!!S.badges.goodneighbour || !!(RF.link && +RF.link.rewarded > 0)),
  title: () => t("referrals.badge_title"),
  description: () => t("referrals.badge_description")
});

/* ---------- A friend invited you: #ref=CODE ---------- */
export function openInvited(code) {
  const c = tidyRef(decodeURIComponent(code || ""));
  if (c.length === 10) setPendingRef(c);
  RF.msg = ""; RF.ok = "";
  S.view = "invited";
  setHash("invited");
  save();
}
function invitedBody() {
  const rule = RF.mine && RF.mine.rule;
  if (!pendingRef()) return `<div class="card"><p>${t("referrals.invited_none")}</p><button class="btn" data-go="road">${t("referrals.start_course")}</button></div>`;
  const step = rule ? stepText(rule) : t("referrals.step.certificate_issued");
  return `<div class="card" id="rf-invited"><h2 class="h3">${t("referrals.invited_heading")}</h2>
      <p>${t("referrals.invited_body", { step })}</p><p class="small">${t("referrals.invited_privacy")}</p>
      ${!cloudOn() ? `<p class="small">${t("referrals.accounts_off")}</p>`
        : !signedIn() ? `<p class="small" id="rf-invited-signin">${t("referrals.invited_sign_in")}</p><button class="btn" data-go="me" data-me="acct">${t("referrals.go_sign_in")}</button>`
        : `<div class="row wrap"><button class="btn" data-act="rfaccept" ${RF.busy ? "disabled" : ""}>${t("referrals.link_invite")}</button><button class="btn ghost" data-act="rfdismiss">${t("referrals.no_thanks")}</button></div>`}
    </div>`;
}
const msgsHtml = () => `${RF.ok ? `<div class="ok" id="rf-ok" role="status"><p>${RF.ok}</p></div>` : ""}${RF.msg ? `<div class="alert" id="rf-msg" role="alert"><p>${RF.msg}</p></div>` : ""}`;
function vInvited() {
  return `<h1>${t("referrals.invited_title")}</h1><p class="lede">${t("referrals.invited_lede")}</p>${invitedBody()}${msgsHtml()}
    <p><button class="btn ghost" data-go="road">${t("referrals.start_course")}</button></p>`;
}
registerAction("rfaccept", async () => {
  const code = pendingRef();
  if (RF.busy || !code || !signedIn()) return;
  RF.busy = true; RF.msg = ""; RF.ok = ""; render();
  try {
    const r = await rpc("referral_accept", { p_code: code, p_device: deviceId() });
    const x = r.ok ? r.data || {} : { ok: false, error: r.code };
    if (x.ok) { setPendingRef(""); RF.ok = t("referrals.linked"); RF.mine = { referred: true, status: x.status || "pending", rule: x.rule || (RF.mine && RF.mine.rule) || null }; }
    else { RF.msg = t("referrals.accept_error." + errCode(x.error)); if (["code_invalid", "self_referral", "same_device", "device_used", "already_referred", "not_new", "same_household"].includes(x.error)) setPendingRef(""); }
  } finally { RF.busy = false; }
  render();
  const f = $("#rf-ok") || $("#rf-msg"); if (f) { f.tabIndex = -1; f.focus(); }
});
registerAction("rfdismiss", () => { setPendingRef(""); RF.ok = ""; RF.msg = ""; toast(t("referrals.dismissed")); render(); });

/* ---------- Me: the card ---------- */
const giftsSellable = () => !storeBuild() && flag("payments") === true && !!String((window.TR_CONFIG || {}).paymentsUrl || "").trim();
export function meCardHtml() {
  const gift = giftsSellable() && cloudOn();
  return `<div class="card" id="rf-me">${meHead(t("referrals.me_heading"))}<p class="small">${gift ? t("referrals.me_intro") : t("referrals.me_intro_no_gifts")}</p>
    ${pendingRef() ? `<p class="small" id="rf-me-invited"><b>${t("referrals.invited_heading")}</b> <button class="linkish" data-go="invited">${t("referrals.invited_open")}</button></p>` : ""}
    <div class="row wrap">
      ${gift ? `<button class="btn ghost" data-go="giftbuy">${t("referrals.gift_button")}</button>` : ""}
      ${gift && signedIn() ? `<button class="btn ghost" data-go="gifts">${t("referrals.your_gifts_button")}</button>` : ""}
      ${cloudOn() ? `<button class="btn ghost" data-go="invite">${t("referrals.invite_button")}</button>` : ""}
      <button class="btn ghost" data-go="redeem">${t("referrals.redeem_button")}</button>
    </div></div>`;
}
onAfterRender(() => {
  if (S.view !== "me" || $("#rf-me")) return;
  const after = $("#backer-me") || $("#badges"), v = $("#view");
  if (after) after.insertAdjacentHTML("afterend", meCardHtml()); else if (v) v.insertAdjacentHTML("beforeend", meCardHtml());
});

/* ---------- Start-up ---------- */
registerLinkRoute("ref", openInvited);
registerView("invite", vInvite, { tab: "me" });
registerView("invited", vInvited, { tab: "me" });
onBoot(() => {
  if (!cloudOn()) return;
  const fresh = () => { RF.link = null; RF.mine = null; RF.status = ""; };
  TRCloud.onChange(() => { fresh(); if (["invite", "invited"].includes(S.view)) render(); });
  if (TRCloud.user() && pendingRef()) rpc("referral_mine").then((r) => { if (r.ok && r.data) { RF.mine = r.data; if (r.data.referred) setPendingRef(""); if (S.view === "invited" || S.view === "me") render(); } });
});
