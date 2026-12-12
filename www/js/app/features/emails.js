/* Emails in the app, behind the emails flag (off). The emails themselves are sent by worker/email from an outbox in
   Supabase (supabase/migrations/0006_email.sql); js/cloud.js queues the welcome, certificate and partner invite
   emails. This module adds two things to Me, both only when signed in and set up:

   - an "Emails" card: reminders on or off, and marketing on or off. Service emails (waitlist confirmation, welcome,
     certificate) are not optional and are not listed. Turning marketing on sends the exact sentence shown, which the
     Worker stores with the time as the consent record.
   - under a household invite link: "or email it to them", which queues one email with the invite code. The address
     is kept only until that email is sent.

   With the flag off this module registers nothing and loads nothing. */
import { addStrings } from "../core/content.js";
import { flag } from "../core/flags.js";
import { plainJson, t } from "../core/i18n.js";
import { onAfterRender, onChange, registerAction, registerMeCard } from "../core/registry.js";
import { S } from "../core/state.js";
import { $, esc, meHead } from "../core/ui.js";
registerMeCard("em-me", "reminders");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

const ON = flag("emails");
export const EM = { prefs: null, state: "idle", msg: "", busy: false };

const workerUrl = () => { const u = (window.TR_CONFIG || {}).emailUrl; return typeof u === "string" ? u.replace(/\/+$/, "") : ""; };
const signedIn = () => !!(window.TRCloud && TRCloud.enabled && TRCloud.user());

async function call(method, body) {
  const tok = await TRCloud.accessToken();
  if (!tok || !tok.ok) throw new Error("signed_out");
  const res = await fetch(workerUrl() + "/me/prefs", { method, headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok.token }, body: body ? plainJson(body) : undefined });
  const out = await res.json().catch(() => null);
  if (!res.ok || !out || typeof out.reminders !== "boolean") throw new Error((out && out.error) || "failed");
  return out;
}

function cardHtml() {
  const p = EM.prefs;
  const body = EM.state === "loading" ? `<p class="small">${t("emails.loading")}</p>`
    : !p ? `<p class="small">${t("emails.failed")}</p>`
    : `${p.never ? `<p class="small">${t("emails.never_note")}</p>` : ""}
      <label class="eng-tick"><input type="checkbox" id="em-reminders" ${p.reminders ? "checked" : ""}> <span>${t("emails.reminders")}</span></label>
      <label class="eng-tick"><input type="checkbox" id="em-marketing" ${p.marketing ? "checked" : ""}> <span>${esc(t("emails.marketing_wording"))}</span></label>`;
  return `<div class="card" id="em-me">${meHead(t("emails.me_title"))}<p class="small">${t("emails.me_lede")}</p>${body}<p class="small" id="em-msg" role="status" aria-live="polite">${esc(EM.msg)}</p></div>`;
}
function refreshCard() { const c = $("#em-me"); if (c) c.outerHTML = cardHtml(); }

function load() {
  EM.state = "loading"; EM.msg = "";
  call("GET").then((p) => { EM.prefs = p; }, () => { EM.prefs = null; }).then(() => { EM.state = "done"; refreshCard(); });
}

async function save(change, el) {
  if (EM.busy) return;
  EM.busy = true;
  const msg = $("#em-msg"); if (msg) msg.textContent = t("emails.saving");
  try { EM.prefs = await call("POST", change); EM.msg = t("emails.saved"); }
  catch (e) { EM.msg = t("emails.save_failed"); if (el) el.checked = !el.checked; }
  EM.busy = false;
  refreshCard();
}

/* The household invite code inside acct.invite's link ("...#invite=CODE"). */
function inviteCode() { const el = $("#acct-invite"); const m = el && /#invite=([A-Za-z0-9-]+)/.exec(el.value || ""); return m ? m[1] : ""; }
function inviteHtml() {
  return `<div id="em-invite" class="em-invite"><label for="em-invite-to">${t("emails.invite_label")}</label>
    <div class="pair"><input type="email" id="em-invite-to" maxlength="254" autocomplete="off" inputmode="email" spellcheck="false"><button class="btn ghost" data-act="eminvite">${t("emails.invite_button")}</button></div>
    <p class="small">${t("emails.invite_note")}</p><p class="small" id="em-invite-msg" role="status" aria-live="polite"></p></div>`;
}

if (ON) {
  addStrings("emails");
  /* Someone else signing in on this device must not see the last person's choices. */
  if (window.TRCloud && typeof TRCloud.onChange === "function") TRCloud.onChange(() => { EM.prefs = null; EM.state = "idle"; EM.msg = ""; });
  onChange("#em-reminders", (el) => save({ reminders: el.checked }, el));
  onChange("#em-marketing", (el) => save(el.checked ? { marketing: true, wording: t("emails.marketing_wording") } : { marketing: false }, el));
  registerAction("eminvite", async () => {
    const to = ($("#em-invite-to").value || "").trim(), code = inviteCode(), out = $("#em-invite-msg");
    if (!code || !out) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) { out.textContent = t("emails.invite_bad_email"); return; }
    out.textContent = t("emails.invite_sending");
    const r = await TRCloud.emailHouseholdInvite(code, to);
    out.textContent = r && r.ok ? t("emails.invite_sent") : (r && r.error && r.error.message) || t("emails.invite_failed");
    if (r && r.ok) $("#em-invite-to").value = "";
  });
  onAfterRender(() => {
    if (S.view !== "me" || !signedIn() || !workerUrl()) return;
    const view = $("#view"); if (!view) return;
    if (!$("#em-me")) {
      const anchor = $("#acct");
      if (anchor) anchor.insertAdjacentHTML("afterend", cardHtml()); else view.insertAdjacentHTML("beforeend", cardHtml());
      if (EM.state === "idle") load();
    }
    const link = $("#acct-invite");
    if (link && !$("#em-invite")) link.insertAdjacentHTML("afterend", inviteHtml());
  });
}
