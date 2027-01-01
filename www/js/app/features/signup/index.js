/* Invite-only sign-up (config.js signupMode: "invite"; docs/invite-signup.md). Loaded only in that mode and with
   accounts configured (main.js), after the first screen: with signupMode "open", as shipped, nothing here is fetched
   and signing in works exactly as before.

   In invite mode the account card (features/account.js) still asks for an email and sends a sign-in link to an
   existing account. js/cloud.js no longer creates an account on the way: for an email with no account it answers
   signup_invite_required, and this module then shows an "Invite code" field under the email. With a code, cloud.js asks
   for the account to be made, and the database (supabase/migrations/0054_signup_invite.sql) makes it only for a valid
   pilot invite code (0018), putting the account in that code's pilot group. Everything that works without an account
   (the free start, the game, the lessons, the waitlist) needs no code. The card says so, before and after a refusal. */
import { addStrings } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, registerAction } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { $, esc } from "../../core/ui.js";
import { acct, cloudOn } from "../account.js";
import { pilotStore, showCode } from "../pilot/store.js";

addStrings("signup");

/* need: the last email had no account, so the code field shows. code: what was typed, kept across redraws. focus: move
   to the code field once, when it first appears. */
export const invite = { need: false, code: "", focus: false };
export const inviteMode = () => !!window.TR_CONFIG && window.TR_CONFIG.signupMode === "invite";

/* The account card's "Email me a sign-in link" (asend) and this module's "Create my account" (asignup). */
export async function send(withCode) {
  if (!cloudOn() || acct.busy) return;
  const email = (($("#acct-email") || {}).value || acct.email || "").trim();
  if (withCode) invite.code = (($("#acct-invite-code") || {}).value || "").trim();
  acct.email = email;
  if (withCode && !invite.code) { acct.msg = t("signup.code_needed"); invite.focus = true; render(); return; }
  acct.busy = true;
  const say = $("#acct-msg"); if (say) say.textContent = withCode ? t("signup.checking") : t("account.sending");
  let r;
  try { r = await window.TRCloud.signIn(email, withCode ? invite.code : ""); } finally { acct.busy = false; }
  if (r.ok) { acct.sent = true; acct.msg = ""; invite.need = false; invite.code = ""; }
  else if (r.error.code === "signup_invite_required") { invite.need = true; invite.focus = true; acct.msg = t("cloud.error.signup_invite_required"); }
  else { acct.msg = r.error.code === "pilot_code_invalid" ? t("signup.code_invalid") : r.error.message; if (withCode) invite.focus = true; }
  render();
}

registerAction("asend", () => send(false));
registerAction("asignup", () => send(true));
/* "Use a different email" starts again without the code field. */
registerAction("aagain", () => { acct.sent = false; acct.msg = ""; invite.need = false; invite.code = ""; render(); });

/* The card is drawn by account.js; the note, and the code field when it is needed, go in above its message line. */
onAfterRender(() => {
  const card = document.getElementById("acct");
  if (!card || !cloudOn() || window.TRCloud.user() || acct.sent || card.querySelector(".signup-invite")) return;
  /* arrived from a pilot link (#pilot=CODE): the code is already known, so the field starts with it */
  if (invite.need && !invite.code) { const c = pilotStore().code; if (c) invite.code = showCode(c); }
  const box = document.createElement("div");
  box.className = "signup-invite";
  box.innerHTML = invite.need
    ? `<label for="acct-invite-code">${t("signup.code_label")}</label><p class="small" id="acct-invite-hint">${t("signup.code_hint")}</p>` +
      `<input type="text" id="acct-invite-code" aria-describedby="acct-invite-hint" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20" value="${esc(invite.code)}">` +
      `<button class="btn" data-act="asignup">${t("signup.create")}</button><p class="small">${t("signup.no_code", { waitlist: `<a href="join.html">${t("signup.waitlist")}</a>` })}</p>`
    : `<p class="small">${t("signup.note")}</p>`;
  card.insertBefore(box, card.querySelector("#acct-msg"));
  if (invite.need && invite.focus) { invite.focus = false; const f = $("#acct-invite-code"); if (f) f.focus(); }
});
