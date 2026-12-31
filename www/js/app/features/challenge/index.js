/* The weekend challenge (weekendChallenge flag, off by default; docs/weekend-challenge.md): a weekend with a puppy that
   anyone can start from a link, #challenge=CODE. Everyone with the same code meets the same weekend (weekend.js: the same
   puppy, the same four situations on the same days); it ends in a result card with the game's own verdict words and a
   Share button that shares only the code and the verdict.

   main.js loads this module only with the flag on, after the first screen (nothing before the Road; a #challenge= link
   loads every module first, so the route is there in time). The simulation's engine is fetched only when the challenge
   screen opens (a dynamic import of weekend.js), from the offline cache like the rest of the app: no server is asked
   anything. Nothing is saved: the run lives in memory, like the practice room; the code stays in the address, so a
   reload starts that weekend again. No analytics event (the catalogue is mirrored in the database and none was
   assigned), no free text and nothing about the person in what is shared. */
import { addStrings } from "../../core/content.js";
import { exposeDebug } from "../../core/debug.js";
import { plainText, t } from "../../core/i18n.js";
import { onAfterRender, registerClick, registerLinkRoute, registerView } from "../../core/registry.js";
import { render, setHash } from "../../core/router.js";
import { baseUrl } from "../../core/site.js";
import { S } from "../../core/state.js";
import { $, announce, esc } from "../../core/ui.js";
import { readCode, showCode, newCode } from "./code.js";
import { CH_CSS } from "./style.js";

addStrings("challenge");

/* The screen's state: the code, the run (weekend.js), the choice picked on the open card, the last line, the result. */
export const CH = { code: "", run: null, choice: null, line: "", lesson: null, result: null, loading: false, failed: false, bad: false, shareMsg: "", shareLink: "" };
let W = null;   /* weekend.js and the simulation's data, once fetched */
/* For the browser tests (tests/weekend-challenge.js): TR.challengeState. */
exposeDebug({ challengeUi: { challengeState: CH } });

/* The simulation's raw data in the page's language: the simulation's own when it has loaded (it is translated, and a
   translation never changes how the puppy behaves), else the bundled English. Only the puppy's own scenarios are used. */
async function loadEngine() {
  if (W) return W;
  const [wk, eng, load] = await Promise.all([import("./weekend.js"), import("../sim/engine.js"), import("../simui/load.js")]);
  await load.simLoaded.catch(() => false);
  W = { wk, raw: eng.simDefaultData() };
  return W;
}

function startRun() {
  if (!W || !CH.code) return;
  CH.run = W.wk.startWeekend(CH.code, { data: W.raw, words: (k, v) => t(k, v) });
  CH.choice = null; CH.line = ""; CH.lesson = null; CH.result = null; CH.shareMsg = ""; CH.shareLink = "";
  advance();
}
/* Plays on (the careful carer's routine) to the next card, or to the end and the result. */
function advance() {
  const R = CH.run; if (!R) return;
  const r = W.wk.runWeekend(R, R.policy, { stopOnCard: true });
  if (r.stoppedBy !== "decision") CH.result = W.wk.weekendResult(R);
}

/* Opens the challenge screen for a code (from a link, the box, or a new one). */
export function openChallenge(code, { fresh = true } = {}) {
  const c = readCode(code);
  CH.bad = !!code && !c;
  if (c && (fresh || c !== CH.code)) { CH.code = c; CH.run = null; CH.result = null; CH.choice = null; CH.line = ""; CH.shareMsg = ""; CH.shareLink = ""; }
  S.view = "challenge";
  if (CH.code) setHash("challenge=" + CH.code); else setHash("challenge");
  ensureEngine();
}
/* Fetches the engine once (the screen asks for it as it is drawn); the screen is drawn again when it is there. */
function ensureEngine() {
  if (W || CH.loading || CH.failed) return;
  CH.loading = true;
  loadEngine().then(() => {
    CH.loading = false;
    if (S.view !== "challenge") return;
    const wasHere = !!document.activeElement && !!document.activeElement.closest && !!document.activeElement.closest("#view");
    render(); if (wasHere || document.activeElement === document.body) focusSel("#ch-h");
  }, (e) => {
    console.error("Pawprentice: the weekend challenge could not be loaded", e);
    CH.loading = false; CH.failed = true; if (S.view === "challenge") render();
  });
}

/* ---------- The screen ---------- */
const dayName = (d) => (d ? t("challenge.day_sun") : t("challenge.day_sat"));

function introHtml() {
  const code = CH.code;
  return `<div class="card ch-intro">
      ${code ? `<p class="ch-code" id="ch-code" tabindex="-1">${t("challenge.code_is", { code: `<span class="ch-code-v">${esc(showCode(code))}</span>` })}</p><p>${t("challenge.same_for_all")}</p>
      <button class="btn" data-ch="start" id="ch-start">${t("challenge.start")}</button>` : `<p>${t("challenge.no_code")}</p>`}
      <button class="btn ${code ? "ghost" : ""}" data-ch="new">${t("challenge.new")}</button>
    </div>
    <div class="card"><h2 class="h3" id="ch-enter-h">${t("challenge.enter_title")}</h2>
      <label for="ch-code-in">${t("challenge.enter_label")}</label>
      <input type="text" id="ch-code-in" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="9" aria-describedby="ch-code-hint${CH.bad ? " ch-code-bad" : ""}" ${CH.bad ? 'aria-invalid="true"' : ""}>
      <p class="small" id="ch-code-hint">${t("challenge.enter_hint")}</p>
      ${CH.bad ? `<p class="ch-bad" id="ch-code-bad" role="alert">${t("challenge.bad_code")}</p>` : ""}
      <button class="btn ghost" data-ch="open">${t("challenge.enter_go")}</button>
    </div>`;
}

function playHtml() {
  const R = CH.run, m = R.sim, v = m.getView(), def = W.wk.currentScenario(R), day = Math.min(1, W.wk.weekendDay(R));
  const step = `<p class="small" id="ch-status">${t("challenge.status", { day: dayName(day), time: esc(v.clock.time), n: R.step + 1, total: R.plan.steps.length })}</p>
    <h2 class="h3" id="ch-sit-h">${esc(def.title)}</h2><p>${esc(def.body)}</p>${def.gentle ? `<p class="small">${t("challenge.gentle")}</p>` : ""}`;
  const line = CH.line ? `<div class="card ch-line" id="ch-line" tabindex="-1"><p>${esc(CH.line)}</p>${lessonBtn(CH.lesson)}</div>` : "";
  const c = v.decision;
  const body = c
    ? `<section class="card" id="ch-card" aria-labelledby="ch-card-h"><h3 id="ch-card-h" tabindex="-1">${esc(c.title)}</h3><p>${esc(c.body)}</p>
        <div class="stack">${c.options.map((o) => `<button class="btn opt ${CH.choice === o.id ? "sel" : ""}" data-ch-opt="${esc(o.id)}" aria-pressed="${CH.choice === o.id}">${esc(o.label)}</button>`).join("")}</div>
        ${CH.choice ? `<button class="btn" data-ch="choose">${t("challenge.choose_this")}</button>` : `<p class="small">${t("challenge.choose_hint")}</p>`}</section>`
    : `<div class="card"><button class="btn" data-ch="go" id="ch-go">${t("challenge.carry_on")}</button></div>`;
  return `<div class="card">${step}<p class="small">${esc(v.puppy.describe)}</p></div>${line}${body}
    <div class="row wrap"><button class="btn ghost" data-ch="vet">${t("challenge.phone")}</button><button class="btn ghost" data-ch="leave">${t("challenge.leave")}</button></div>`;
}

const lessonBtn = (lesson) => {
  const n = lesson && W && W.raw.events && W.raw.events.lessonMap ? W.raw.events.lessonMap[lesson] : null;
  return n ? ` <button class="btn ghost small-btn" data-lesson="${n}">${t("challenge.lesson", { n })}</button>` : "";
};

function resultHtml() {
  const r = CH.result;
  const sits = r.situations.map((x) => `<li><strong>${esc(dayName(x.day))}: ${esc(x.title)}</strong>
      <ul>${x.choices.map((c) => `<li>${esc(c.title)}: ${esc(c.label)} <em>(${c.careful ? t("challenge.careful") : t("challenge.rethink")})</em>${c.careful ? "" : `<br><span class="small">${esc(c.why)}</span>`}</li>`).join("")}</ul>
      ${x.choices.every((c) => c.careful) ? "" : `<p class="small">${esc(x.text)}${lessonBtn(x.lesson)}</p>`}</li>`).join("");
  const later = r.carry.length ? `<ul>${r.carry.map((c) => `<li><strong>${esc(c.label)}:</strong> ${esc(c.debrief)}</li>`).join("")}</ul>` : `<p>${t("challenge.none_later")}</p>`;
  return `<section class="card ch-result" id="ch-result" aria-labelledby="ch-result-h">
      <h2 id="ch-result-h" tabindex="-1">${t("challenge.result_title")}</h2>
      <p class="ch-verdict" id="ch-verdict">${t("challenge.verdict", { verdict: esc(r.verdict.text) })}</p>
      <p class="small">${t("challenge.code_is", { code: `<span class="ch-code-v">${esc(showCode(r.code))}</span>` })}</p>
      <ul class="ch-lines">${r.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
      <button class="btn" data-ch="share" id="ch-share">${t("challenge.share")}</button>
      <p class="small">${t("challenge.share_note")}</p>
      <div id="ch-share-out" role="status">${CH.shareMsg ? `<p>${esc(CH.shareMsg)}</p>` : ""}${CH.shareLink ? `<p class="ch-link"><label for="ch-link">${t("challenge.link_label")}</label><input type="text" id="ch-link" readonly value="${esc(CH.shareLink)}"></p>` : ""}</div>
    </section>
    <div class="card"><h3>${t("challenge.what_happened")}</h3><ul class="ch-sits">${sits}</ul></div>
    <div class="card"><h3>${t("challenge.later_title")}</h3>${later}</div>
    <div class="row wrap"><button class="btn" data-ch="again">${t("challenge.again")}</button><button class="btn ghost" data-ch="new">${t("challenge.new")}</button><button class="btn ghost" data-go="trial">${t("challenge.back")}</button></div>`;
}

export function vChallenge() {
  const head = `<h1 class="h2" id="ch-h" tabindex="-1">${t("challenge.title")}</h1><p class="lede">${t("challenge.lede")}</p>`;
  const note = `<p class="small ch-note">${t("challenge.draft_note")}</p>`;
  if (CH.failed) return `${head}<div class="card" role="status"><p>${t("challenge.load_failed")}</p><button class="btn" data-ch="retry">${t("challenge.retry")}</button></div>`;
  if (!W) { ensureEngine(); return `${head}<div class="card" role="status" aria-busy="true"><p>${t("challenge.loading")}</p></div>`; }
  if (CH.result) return head + resultHtml() + note;
  if (CH.run) return head + playHtml() + note;
  return head + introHtml() + note;
}
registerView("challenge", vChallenge, { tab: "trial" });
registerLinkRoute("challenge", (v) => openChallenge(v));

/* ---------- Sharing: the code and the verdict, nothing else ---------- */
export const shareUrl = (code) => baseUrl().replace(/#.*$/, "") + "#challenge=" + code;
export const shareText = (r) => t("challenge.share_text", { brand: t("router.brand_name"), code: showCode(r.code), verdict: r.verdict.text });
async function share() {
  const r = CH.result; if (!r) return;
  const url = shareUrl(r.code), text = plainText(shareText(r));
  CH.shareMsg = ""; CH.shareLink = "";
  if (navigator.share) {
    try { await navigator.share({ title: plainText(t("challenge.title")), text, url }); CH.shareMsg = t("challenge.shared"); return; }
    catch (e) { if (e && e.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(text + " " + url); CH.shareMsg = t("challenge.copied"); }
  catch (e) { CH.shareMsg = t("challenge.copy_failed"); CH.shareLink = url; }
}

/* ---------- Clicks ---------- */
const focusSel = (sel) => { const n = document.querySelector(sel); if (n) n.focus(); };
const focusNext = () => focusSel(CH.result ? "#ch-result-h" : CH.run && CH.run.sim.s.events.pending ? "#ch-card-h" : CH.run ? "#ch-go" : "#ch-h");
registerClick((d) => d.chOpt != null, (d) => { if (!CH.run) return; CH.choice = CH.choice === d.chOpt ? null : d.chOpt; render(); focusSel(`[data-ch-opt="${d.chOpt}"]`); }, 5);
registerClick((d) => d.ch != null, (d) => {
  const a = d.ch;
  if (a === "new") { openChallenge(newCode()); render(); focusSel("#ch-code"); return; }
  if (a === "retry") { CH.failed = false; ensureEngine(); render(); return; }
  if (a === "open") { const n = $("#ch-code-in"); openChallenge(n ? n.value : ""); render(); focusSel(CH.bad ? "#ch-code-in" : "#ch-code"); return; }
  if (a === "leave") { CH.run = null; CH.result = null; render(); focusSel("#ch-h"); return; }
  if (!W) return;
  if (a === "start" || a === "again") { startRun(); render(); focusNext(); return; }
  if (a === "share") { share().then(() => { if (S.view === "challenge") { render(); announce(CH.shareMsg); focusSel(CH.shareLink ? "#ch-link" : "#ch-share"); } }); return; }
  const R = CH.run; if (!R) return;
  if (a === "choose" && CH.choice) {
    const card = R.sim.s.events.pending && R.sim.s.events.pending.card, opt = card && R.sim.D.cards[card].card.options.find((o) => o.id === CH.choice);
    const res = R.sim.act({ type: "decide", option: CH.choice });
    CH.choice = null; CH.line = (opt && opt.why) || (res && res.line) || ""; CH.lesson = opt ? opt.lesson : null;
    if (!R.sim.s.events.pending) advance();
    render(); focusSel(CH.result ? "#ch-result-h" : "#ch-line"); return;
  }
  if (a === "go") { CH.line = ""; CH.lesson = null; advance(); render(); focusNext(); return; }
  if (a === "vet") {
    const res = R.sim.act({ type: "phoneVet" });
    CH.line = (res && (res.text || res.line)) || ""; CH.lesson = null; CH.choice = null;
    if (!R.sim.s.events.pending && !CH.result) advance();
    render(); focusSel("#ch-line"); return;
  }
}, 5);
/* Enter in the code box opens that code. */
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !e.target || e.target.id !== "ch-code-in") return;
  e.preventDefault(); openChallenge(e.target.value); render(); focusSel(CH.bad ? "#ch-code-in" : "#ch-code");
});

/* ---------- Where to find it: a card on the Puppy tab's set-up screen (the simulation's, when it is there) ---------- */
export function entryHtml() {
  return `<div class="card" id="ch-entry"><h3>${t("challenge.title")}</h3><p class="small">${t("challenge.entry_lede")}</p>
    <button class="btn ghost" data-ch-entry="1">${t("challenge.entry_go")}</button></div>`;
}
registerClick((d) => d.chEntry != null, () => { openChallenge(CH.code || "", { fresh: false }); render(); focusSel("#ch-h"); }, 5);
onAfterRender(() => {
  if (!document.getElementById("ch-style")) { const st = document.createElement("style"); st.id = "ch-style"; st.textContent = CH_CSS; document.head.appendChild(st); }
  if (S.view !== "trial" || !S.sim || S.sim.phase !== "idle") return;
  const view = document.getElementById("view"); if (!view || view.querySelector("#ch-entry")) return;
  const practise = view.querySelector('[data-sim="practice"]'); if (!practise) return;
  practise.insertAdjacentHTML("beforebegin", entryHtml());
}, 76);
