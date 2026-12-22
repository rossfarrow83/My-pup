/* Accounts, sync, households and checkable certificates (www/js/cloud.js). Shown only when accounts are on. */
import { t } from "../core/i18n.js";
import { registerAction, registerMeCard } from "../core/registry.js";
import { render } from "../core/router.js";
import { KEY, S, migrate, save, setS } from "../core/state.js";
import { $, esc, meHead } from "../core/ui.js";
import { track } from "../core/util.js";
import { comm } from "./circles-state.js";
import { markCert } from "./test/marking.js";
registerMeCard("acct", "account");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

/* Accounts, sync, households and checkable certificates. Shown only when accounts are switched on in config.js (TRCloud.enabled). */
export const cloudOn = () => !!(window.TRCloud && TRCloud.enabled);
export let acct = { email: "", sent: false, msg: "", busy: false, invite: "", house: null }, pendingInvite = "", cloudStarted = false;
export const acctMsg = () => `<p class="small" id="acct-msg" role="status" aria-live="polite">${esc(acct.msg)}</p>`;
export function acctCard() {
  if (!cloudOn()) return "";
  if (!TRCloud.user()) return `<div class="card" id="acct">${meHead(t("account.save_your_progress_online"))}<p class="small">${t("account.optional_sign_in_with_your")}</p>
    ${acct.sent ? `<p class="small">${t("account.emailed_sign_in_link", { email: esc(acct.email) })}</p><label for="acct-code">${t("account.code_from_the_email")}</label><input type="text" id="acct-code" inputmode="numeric" autocomplete="one-time-code" maxlength="10"><button class="btn" data-act="acode">${t("account.sign_in_with_the_code")}</button><button class="btn ghost" data-act="aagain">${t("account.use_a_different_email")}</button>`
    : `<label for="acct-email">${t("account.email")}</label><input type="email" id="acct-email" autocomplete="email" value="${esc(acct.email)}" maxlength="120"><button class="btn" data-act="asend">${t("account.email_me_a_sign_in")}</button>`}
    ${pendingInvite ? `<p class="small"><b>${t("account.sign_in_to_join_the")}</b></p>` : ""}<p class="small"><a href="privacy.html">${t("account.how_we_use_your_email")}</a></p>${acctMsg()}</div>`;
  const h = acct.house;
  return `<div class="card" id="acct">${meHead(t("account.your_account"))}<p class="small">${t("account.signed_in_your_progress_saves")}</p>
    ${h ? `<p><b>${esc(h.name || t("account.your_household"))}:</b> ${h.members.map((m) => esc(m.display_name || t("account.someone")) + (m.is_me ? t("account.you") : "")).join(", ")}</p>${h.my_role === "owner" ? `<button class="btn ghost" data-act="ainvite">${t("account.invite_someone_to_the_household")}</button>` : ""}` : `<button class="btn ghost" data-act="ahouse">${t("account.set_up_a_household")}</button>`}
    ${acct.invite ? `<label for="acct-invite">${t("account.send_this_link_to_them")}</label><input type="text" readonly id="acct-invite" value="${esc(acct.invite)}">` : ""}
    ${TRCloud.exportMyData ? `<button class="btn ghost" data-act="aexport">${t("privacy.download_my_data")}</button>` : ""}<button class="btn ghost" data-act="aout">${t("account.sign_out_on_this_device")}</button><button class="btn ghost" data-act="adelete">${t("account.delete_my_account")}</button>${acctMsg()}</div>`;
}
/* The QR code scripts (vendor/qrcode-generator.js and js/qr.js, about 59 KB) draw only a certificate's check code,
   which needs accounts: fetched when that card is first drawn (and at start-up when a code is already saved), not
   with every page. They then run as before, in order, setting window.TRQR. */
let qrLoad = null;
export function loadQr() {
  if (window.TRQR) return Promise.resolve(true);
  const add = (src) => new Promise((ok, no) => { const n = document.createElement("script"); n.src = src; n.onload = ok; n.onerror = no; document.head.appendChild(n); });
  return qrLoad || (qrLoad = add("vendor/qrcode-generator.js").then(() => add("js/qr.js")).then(() => !!window.TRQR, () => { qrLoad = null; return false; }));
}
export function certOnline(ready) {
  if (!ready || !cloudOn()) return "";
  const m = markCert(ready); if (m != null) return m;   /* serverMarking: the theory pass must be confirmed online first */
  const c = S.certOnline;
  if (c && c.link) { let qr = ""; try { qr = window.TRQR ? TRQR.svg(c.link, 160) : ""; } catch (e) { qr = ""; }
    if (!window.TRQR) loadQr().then((ok) => { const box = document.querySelector(".certqr"); if (ok && box && !box.querySelector("svg") && S.certOnline === c) try { box.insertAdjacentHTML("afterbegin", TRQR.svg(c.link, 160)); } catch (e) { /* no code */ } });
    return `<div class="card certqr">${qr}<div><h3>${t("account.check_code", { code: esc(c.code) })}</h3><p class="small">${t("account.breeder_can_check", { page: `<a href="${esc(c.link)}">${t("account.the_certificate_check_page")}</a>` })}</p></div></div>`; }
  if (!TRCloud.user()) return `<p class="small">${t("account.sign_in_on_the_home")}</p>`;
  return `<button class="btn ghost" data-act="acert">${t("account.get_a_code_breeders_can")}</button>${acctMsg()}`;
}
export async function loadHouse() { const r = await TRCloud.listHousehold(); acct.house = r.ok ? r.household : null; }
export async function joinInvite() {
  if (!pendingInvite || !TRCloud.user()) return;
  const a = await TRCloud.acceptInvite(pendingInvite, S.name || ""); pendingInvite = "";
  acct.msg = a.ok ? (a.name ? t("account.youve_joined", { v1: a.name }) : t("account.youve_joined_the_household")) : a.error.message;
}
/* After a sign-in, and at start-up when the phone is already signed in. fresh: someone has just signed in (the
   emailed code, or the page opened from the sign-in link), the only time signed_in is sent (docs/analytics.md);
   a sign-in kept from an earlier visit sends nothing. */
export async function afterSignIn(fresh = false) {
  const r = await TRCloud.mergeOnFirstSignIn(S);
  if (r.ok && r.source === "server" && r.state) { const v = S.view, area = S.local && S.local.area; setS(migrate(r.state));
    /* a first run started on this phone (the pilot sends a new phone there after joining) gives way to the course saved online */
    S.view = ["intro", "track", "species"].includes(v) && S.onboard && S.onboard.done ? "road" : v; if (area && S.local) S.local.area = area; /* the area never leaves this phone */ try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* in memory only */ } }
  if (r.ok && r.backup) acct.msg = t("account.your_progress_is_synced_we");
  if (!r.ok) acct.msg = r.error.message;
  await joinInvite(); await loadHouse();
  if (fresh) track("signed_in");
}
export function cloudStart() {
  if (cloudStarted || !cloudOn()) return; cloudStarted = true;
  TRCloud.onChange((u, ev) => { if (!u) acct.house = null; Object.assign(comm, { profile: undefined, list: null, listArea: "", report: null, create: false }); if (["road", "me", "pass", "local"].includes(S.view)) render(); });
  if (S.certOnline && S.certOnline.link) loadQr();
  TRCloud.init().then(async (r) => {
    if (r.linkError) acct.msg = r.linkError.message;
    if (r.ok && r.user) await afterSignIn(!!r.signedInFromLink);
    if (["road", "me", "pass", "local"].includes(S.view)) render();
  });
}
export async function acctDo(kind) {
  if (!cloudOn() || acct.busy) return;
  const say = (m) => { acct.msg = m; const el = $("#acct-msg"); if (el) el.textContent = m; };
  let r = { ok: true };
  acct.busy = true;
  try {
    switch (kind) {
      case "asend": acct.email = (($("#acct-email") || {}).value || "").trim(); say(t("account.sending")); r = await TRCloud.signIn(acct.email); if (r.ok) { acct.sent = true; acct.msg = ""; } break;
      case "acode": say(t("account.checking")); r = await TRCloud.verifyCode(acct.email, ($("#acct-code") || {}).value || ""); if (r.ok) { acct.sent = false; acct.msg = ""; await afterSignIn(true); } break;
      case "aagain": acct.sent = false; acct.msg = ""; break;
      case "ahouse": say(t("account.setting_up")); r = await TRCloud.createHousehold(t("account.our_household"), S.name || S.house.people[0] || ""); if (r.ok) { acct.msg = ""; await loadHouse(); } break;
      case "ainvite": say(t("account.making_a_link")); r = await TRCloud.createInvite(); if (r.ok) { acct.invite = r.link; acct.msg = ""; } break;
      case "aout": r = await TRCloud.signOut(); if (r.ok) { acct.house = null; acct.invite = ""; acct.msg = t("account.signed_out_your_progress_is"); } break;
      case "adelete": if (!window.confirm(t("account.delete_your_account_and_everything"))) break;
        say(t("account.deleting")); r = await TRCloud.deleteAccount(); if (r.ok) { acct.house = null; acct.invite = ""; S.certOnline = null; save(); acct.msg = t("account.account_deleted_everything_saved_online"); } break;
      case "acert": { const mc = S.test.mc, hz = S.test.hz, rd = S.test.rd; say(t("account.making_your_code"));
        r = await TRCloud.issueCertificate({ first_name: (S.name || "").trim().split(/\s+/)[0], nation: S.nation, parts: { mc: mc.score, hz: hz.found.length, rd: rd.score } });
        if (r.ok) { S.certOnline = { code: r.code, link: r.link }; acct.msg = ""; save(); track("certificate_issued"); } break; }
    }
  } finally { acct.busy = false; }
  if (r && !r.ok) acct.msg = r.error.message;
  render();
}
registerAction(["asend", "acode", "aagain", "ahouse", "ainvite", "aout", "adelete", "acert"], (d, b, e) => {
  return acctDo(d.act);
});
/* Other modules cannot assign to an imported binding, so they call these. */
export function setPendingInvite(v) { pendingInvite = v; }
