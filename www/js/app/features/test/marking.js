/* Server-side marking of the theory questions (serverMarking flag; supabase/migrations/0017_server_marking.sql).
   With the flag off, or without accounts (config.js), nothing here runs and the test works exactly as before.
   With it on and signed in, the server draws the 20 questions and marks the answers, and only a pass it marked can get
   a checkable certificate. Offline or signed out, people can still take the questions as practice, marked on this
   phone; the certificate then says it needs to be confirmed online.
   Saved in S.test.mc: mk ("server" once the server has marked it, "practice" when this phone did), srvPass (the server
   has marked a pass before), att (the server's attempt id while one is running), exp (when it closes), pend
   ({ att, exp, answers } when the answers could not be sent), and status "marking" while the answers are with the server. */
import { addStrings } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { t } from "../../core/i18n.js";
import { ACTIONS, onBoot, registerAction, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { shuffle } from "../../core/util.js";
import { bankQ, drawTest, gradeMc } from "./theory.js";

const FLAG = flag("serverMarking");
if (FLAG) addStrings("marking");
/* On: the flag, and accounts switched on in config.js (www/js/cloud.js). Read when used: TRCloud loads first. */
export const markingOn = () => FLAG && !!(window.TRCloud && TRCloud.enabled);
const signedIn = () => !!(window.TRCloud && TRCloud.user());
export const mk = { busy: "", msg: "" };

/* The theory part counts towards a checkable certificate only when the server marked a pass (this one, or an earlier one:
   the server issues on any passing attempt, so practising again afterwards does not undo it). */
export const serverPassed = () => S.test.mc.passed && (S.test.mc.mk === "server" || !!S.test.mc.srvPass);

function say(m) { mk.msg = m || ""; const el = $("#mark-msg"); if (el) el.textContent = mk.msg; }
function practise(mc, why) {
  if (mc.mk === "server" && mc.passed) mc.srvPass = true;
  Object.assign(mc, { status: "run", i: 0, ans: [], qs: drawTest(), att: null, exp: null, mk: "practice", pend: null });
  mk.msg = why || "";
}
function answersOf(mc) {
  const out = {};
  mc.qs.forEach((it, i) => { out[it.id] = Number.isInteger(mc.ans[i]) ? mc.ans[i] : null; });
  return out;
}

/* Start: ask the server for an attempt; offline, signed out or refused, practise on this phone instead. */
async function startOnline() {
  if (mk.busy) return;
  const mc = S.test.mc;
  if (!signedIn()) { practise(mc); save(); render(); $("#view").scrollTop = 0; return; }
  mk.busy = "start"; mk.msg = ""; render();
  let r;
  try { r = await TRCloud.startTestAttempt({ bank: flag("cats") && S.species === "cat" ? "cat" : "dog", nation: S.nation }); } finally { mk.busy = ""; }
  if (r && r.ok && r.question_ids.every((id) => bankQ(id))) {
    Object.assign(mc, { status: "run", i: 0, ans: [], att: r.attempt_id, exp: Date.parse(r.expires_at) || null, mk: null, pend: null,
      qs: r.question_ids.map((id) => ({ id, o: shuffle(bankQ(id).opts.map((o, i) => i)) })) });
    mk.msg = "";
  } else practise(mc, r && r.ok ? t("marking.app_out_of_date") : t("marking.not_started", { why: r && r.error ? r.error.message : "" }));
  save(); render(); $("#view").scrollTop = 0;
}

/* Finish: send the answers. If they cannot be marked online, show this phone's mark as practice and keep them to send again. */
async function submit(pend) {
  const mc = S.test.mc;
  mk.busy = "submit"; render();
  let r;
  try { r = await TRCloud.submitTestAttempt(pend.att, pend.answers); } finally { mk.busy = ""; }
  if (mc.qs && mc.status !== "done") gradeMc();
  if (r && r.ok) {
    Object.assign(mc, { score: r.score, blocks: r.blocks, passed: r.passed, total: r.total || mc.total, mk: "server", att: null, exp: null, pend: null,
      srvPass: !!(mc.srvPass || r.passed) });
    mk.msg = "";
  } else {
    const gone = r && r.error && ["attempt_expired", "attempt_closed", "attempt_not_found", "invalid_answers"].includes(r.error.code);
    Object.assign(mc, { mk: "practice", att: null, exp: null, pend: gone ? null : pend });
    mk.msg = t("marking.not_marked", { why: r && r.error ? r.error.message : "" });
  }
  save(); render();
}

if (FLAG) {
  const local = ACTIONS.mcstart.fn;   /* theory.js's own start, used as it is while accounts are off */
  registerAction("mcstart", (d, b, e) => {
    if (!markingOn()) return local(d, b, e);
    startOnline();
  }, { top: true });
  /* Answers during an online attempt (before theory.js's own handler, which marks on this phone). */
  registerClick((d) => d.tq != null && markingOn() && !!S.test.mc.att, (d) => {
    const mc = S.test.mc; if (mk.busy || mc.status !== "run") return;
    mc.ans[mc.i] = +d.tq; mc.i++;
    if (mc.i < mc.qs.length) { save(); return render(); }
    const pend = { att: mc.att, exp: mc.exp, answers: answersOf(mc) };
    mc.pend = pend; mc.status = "marking"; save();
    return submit(pend);
  }, 305);
  registerAction("mcsend", () => {
    const pend = S.test.mc.pend; if (!pend || mk.busy) return;
    if (pend.exp && pend.exp <= Date.now()) { S.test.mc.pend = null; say(t("cloud.error.attempt_expired")); save(); return render(); }
    submit(pend);
  });
  /* Closed mid-marking (the app was shut while sending): mark on this phone and keep the answers to send again. */
  onBoot(() => {
    const mc = S.test.mc;
    if (mc.status === "marking" && mc.qs) { gradeMc(); Object.assign(mc, { mk: "practice", att: null }); }
  });
}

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
