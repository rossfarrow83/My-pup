/* Server-side marking of the theory questions (serverMarking flag; supabase/migrations/0017_server_marking.sql).
   With the flag off, or without accounts (config.js), nothing here runs and the test works exactly as before.
   With it on and signed in, the server draws the 20 questions and marks the answers, and only a pass it marked can get
   a checkable certificate. Offline or signed out, people can still take the questions as practice, marked on this
   phone; the certificate then says it needs to be confirmed online.
   Saved in S.test.mc: mk ("server" once the server has marked it, "practice" when this phone did), srvPass (the server
   has marked a pass before), att (the server's attempt id while one is running), exp (when it closes), pend
   ({ att, exp, answers } when the answers could not be sent), and status "marking" while the answers are with the server.
   This module always loads (the Test screen, the certificate and account.js use it): what it draws, empty with the flag
   off. Starting, sending and marking online are in marking-online.js, which main.js loads with the flag only. */
import { flag } from "../../core/flags.js";
import { t } from "../../core/i18n.js";
import { S } from "../../core/state.js";
import { esc } from "../../core/ui.js";

const FLAG = flag("serverMarking");
/* On: the flag, and accounts switched on in config.js (www/js/cloud.js). Read when used: TRCloud loads first. */
export const markingOn = () => FLAG && !!(window.TRCloud && TRCloud.enabled);
const signedIn = () => !!(window.TRCloud && TRCloud.user());
export const mk = { busy: "", msg: "" };

/* The theory part counts towards a checkable certificate only when the server marked a pass (this one, or an earlier one:
   the server issues on any passing attempt, so practising again afterwards does not undo it). */
export const serverPassed = () => S.test.mc.passed && (S.test.mc.mk === "server" || !!S.test.mc.srvPass);

/* A note under the theory questions on the Test screen. */
export function mcNote() {
  if (!markingOn()) return "";
  const mc = S.test.mc;
  let note;
  if (mk.busy === "start") note = t("marking.getting");
  else if (mk.busy === "submit") note = t("marking.marking");
  else if (mc.status === "done" && mc.mk === "server") note = t("marking.server_marked");
  else if (mc.status === "done") note = t("marking.practice_result");
  else note = signedIn() ? t("marking.online_note") : t("marking.signed_out_note");
  const again = mc.pend && mc.status === "done" && mc.mk !== "server" && signedIn() && !mk.busy ? `<button class="btn ghost" data-act="mcsend">${t("marking.send_again")}</button>` : "";
  return `<p class="small" id="mark-note">${note}</p>${again}<p class="small" id="mark-msg" role="status" aria-live="polite">${esc(mk.msg)}</p>`;
}

/* On the certificate itself: a line saying it is not confirmed yet. Empty when the flag is off or it is confirmed. */
export function certStamp(ready) {
  if (!ready || !markingOn() || serverPassed() || (S.certOnline && S.certOnline.code)) return "";
  return `<p class="small" id="cert-unconfirmed"><b>${t("marking.cert_stamp")}</b></p>`;
}

/* Instead of the "Get a code breeders can check" button while the theory pass is not server-marked (account.js
   certOnline). null: nothing to add, show the usual. */
export function markCert(ready) {
  if (!ready || !markingOn() || serverPassed() || (S.certOnline && S.certOnline.code)) return null;
  const how = signedIn() ? `<button class="btn ghost" data-go="test">${t("marking.cert_take_online")}</button>` : `<p class="small">${t("marking.cert_sign_in")}</p>`;
  return `<div class="card" id="mark-cert"><h3>${t("marking.cert_unconfirmed_title")}</h3><p class="small">${t("marking.cert_unconfirmed")}</p>${how}</div>`;
}
