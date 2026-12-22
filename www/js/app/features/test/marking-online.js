/* Server-side marking of the theory questions, online (serverMarking flag; main.js loads this module with the flag
   only; test/marking.js, which always loads, has the state and what the Test screen and the certificate draw): with
   accounts on and signed in, the server draws the 20 questions and marks the answers; offline or signed out, the
   questions are practice, marked on this phone. */
import { addStrings } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { t } from "../../core/i18n.js";
import { ACTIONS, onBoot, registerAction, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, focusQuestion } from "../../core/ui.js";
import { shuffle } from "../../core/util.js";
import { markingOn, mk } from "./marking.js";
import { bankQ, drawTest, gradeMc, keepBefore } from "./theory.js";

addStrings("marking");
const signedIn = () => !!(window.TRCloud && TRCloud.user());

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
  keepBefore(mc);   /* what "Leave the test" puts back (theory.js) */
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

const local = ACTIONS.mcstart.fn;   /* theory.js's own start, used as it is while accounts are off */
registerAction("mcstart", (d, b, e) => {
  if (!markingOn()) return local(d, b, e);
  startOnline();
}, { top: true });
/* Answers during an online attempt (before theory.js's own handler, which marks on this phone). */
registerClick((d) => d.tq != null && markingOn() && !!S.test.mc.att, (d) => {
  const mc = S.test.mc; if (mk.busy || mc.status !== "run") return;
  mc.ans[mc.i] = +d.tq; mc.i++;
  if (mc.i < mc.qs.length) { save(); render(); focusQuestion(); return; }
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
