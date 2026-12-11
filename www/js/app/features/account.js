/* Accounts, sync, households and checkable certificates (www/js/cloud.js). Shown only when accounts are on. */
import { registerAction } from "../core/registry.js";
import { render } from "../core/router.js";
import { KEY, S, migrate, save, setS } from "../core/state.js";
import { $, esc } from "../core/ui.js";
import { track } from "../core/util.js";
import { comm } from "./circles.js";

/* Accounts, sync, households and checkable certificates. Shown only when accounts are switched on in config.js (TRCloud.enabled). */
export const cloudOn = () => !!(window.TRCloud && TRCloud.enabled);
export let acct = { email: "", sent: false, msg: "", busy: false, invite: "", house: null }, pendingInvite = "", cloudStarted = false;
export const acctMsg = () => `<p class="small" id="acct-msg" role="status" aria-live="polite">${esc(acct.msg)}</p>`;
export function acctCard() {
  if (!cloudOn()) return "";
  if (!TRCloud.user()) return `<div class="card" id="acct"><h3>Save your progress online</h3><p class="small">Optional. Sign in with your email to keep your progress if you change phone and to share a household. No password.</p>
    ${acct.sent ? `<p class="small">We've emailed a sign-in link to <b>${esc(acct.email)}</b>. Open it on this device, or type the code from the email.</p><label for="acct-code">Code from the email</label><input type="text" id="acct-code" inputmode="numeric" autocomplete="one-time-code" maxlength="10"><button class="btn" data-act="acode">Sign in with the code</button><button class="btn ghost" data-act="aagain">Use a different email</button>`
    : `<label for="acct-email">Email</label><input type="email" id="acct-email" autocomplete="email" value="${esc(acct.email)}" maxlength="120"><button class="btn" data-act="asend">Email me a sign-in link</button>`}
    ${pendingInvite ? `<p class="small"><b>Sign in to join the household you were invited to.</b></p>` : ""}<p class="small"><a href="privacy.html">How we use your email</a></p>${acctMsg()}</div>`;
  const h = acct.house;
  return `<div class="card" id="acct"><h3>Your account</h3><p class="small">Signed in. Your progress saves online by itself.</p>
    ${h ? `<p><b>${esc(h.name || "Your household")}:</b> ${h.members.map((m) => esc(m.display_name || "Someone") + (m.is_me ? " (you)" : "")).join(", ")}</p>${h.my_role === "owner" ? `<button class="btn ghost" data-act="ainvite">Invite someone to the household</button>` : ""}` : `<button class="btn ghost" data-act="ahouse">Set up a household</button>`}
    ${acct.invite ? `<label for="acct-invite">Send this link to them. It works once, for 7 days.</label><input type="text" readonly id="acct-invite" value="${esc(acct.invite)}">` : ""}
    <button class="btn ghost" data-act="aout">Sign out on this device</button><button class="btn ghost" data-act="adelete">Delete my account</button>${acctMsg()}</div>`;
}
export function certOnline(ready) {
  if (!ready || !cloudOn()) return "";
  const c = S.certOnline;
  if (c && c.link) { let qr = ""; try { qr = window.TRQR ? TRQR.svg(c.link, 160) : ""; } catch (e) { qr = ""; }
    return `<div class="card certqr">${qr}<div><h3>Check code: ${esc(c.code)}</h3><p class="small">A breeder or rescue can scan this, or enter the code at <a href="${esc(c.link)}">the certificate check page</a>. It shows your first initial, where you live and the date.</p></div></div>`; }
  if (!TRCloud.user()) return `<p class="small">Sign in on the Home tab to get a certificate code that breeders and rescues can check.</p>`;
  return `<button class="btn ghost" data-act="acert">Get a code breeders can check</button>${acctMsg()}`;
}
export async function loadHouse() { const r = await TRCloud.listHousehold(); acct.house = r.ok ? r.household : null; }
export async function joinInvite() {
  if (!pendingInvite || !TRCloud.user()) return;
  const a = await TRCloud.acceptInvite(pendingInvite, S.name || ""); pendingInvite = "";
  acct.msg = a.ok ? "You've joined " + (a.name || "the household") + "." : a.error.message;
}
export async function afterSignIn() {
  const r = await TRCloud.mergeOnFirstSignIn(S);
  if (r.ok && r.source === "server" && r.state) { const v = S.view; setS(migrate(r.state)); S.view = v; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* in memory only */ } }
  if (r.ok && r.backup) acct.msg = "Your progress is synced. We kept a copy of the older version on this device, just in case.";
  if (!r.ok) acct.msg = r.error.message;
  await joinInvite(); await loadHouse();
  track("signed_in");
}
export function cloudStart() {
  if (cloudStarted || !cloudOn()) return; cloudStarted = true;
  TRCloud.onChange((u, ev) => { if (!u) acct.house = null; Object.assign(comm, { profile: undefined, list: null, listArea: "", report: null, create: false }); if (["road", "me", "pass", "local"].includes(S.view)) render(); });
  TRCloud.init().then(async (r) => {
    if (r.linkError) acct.msg = r.linkError.message;
    if (r.ok && r.user) await afterSignIn();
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
      case "asend": acct.email = (($("#acct-email") || {}).value || "").trim(); say("Sending..."); r = await TRCloud.signIn(acct.email); if (r.ok) { acct.sent = true; acct.msg = ""; } break;
      case "acode": say("Checking..."); r = await TRCloud.verifyCode(acct.email, ($("#acct-code") || {}).value || ""); if (r.ok) { acct.sent = false; acct.msg = ""; await afterSignIn(); } break;
      case "aagain": acct.sent = false; acct.msg = ""; break;
      case "ahouse": say("Setting up..."); r = await TRCloud.createHousehold("Our household", S.name || S.house.people[0] || ""); if (r.ok) { acct.msg = ""; await loadHouse(); } break;
      case "ainvite": say("Making a link..."); r = await TRCloud.createInvite(); if (r.ok) { acct.invite = r.link; acct.msg = ""; } break;
      case "aout": r = await TRCloud.signOut(); if (r.ok) { acct.house = null; acct.invite = ""; acct.msg = "Signed out. Your progress is still on this device; use Start again from scratch to clear it."; } break;
      case "adelete": if (!window.confirm("Delete your account and everything saved online? Progress on this device stays.")) break;
        say("Deleting..."); r = await TRCloud.deleteAccount(); if (r.ok) { acct.house = null; acct.invite = ""; S.certOnline = null; save(); acct.msg = "Account deleted. Everything saved online has been removed."; } break;
      case "acert": { const mc = S.test.mc, hz = S.test.hz, rd = S.test.rd; say("Making your code...");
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
