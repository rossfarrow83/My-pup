/* The closed pilot in the app (the pilot flag; docs/pilot.md): invite codes, the Me card and the Feedback button.

   - Invite codes: an admin makes codes for a pilot group in the console (Pilot tab). The person opens a link
     (#pilot=CODE) or types the code in Me, presses Join, and their account joins that group. Codes need an account:
     before signing in, the code is kept on this phone and used once they sign in (only if they pressed Join). With
     accounts off, nothing is sent and the code just waits. The server answers a wrong, expired or used-up code the
     same way, and stops answering after 10 wrong codes an hour (0018_pilot.sql). Joining on a phone that has not done
     the first run (an invite email opened on a new phone) goes straight on to the first run and its course choice.
   - Feedback: the button in the top bar on every screen (not on the first run), and in the Me card
     (features/pilot/feedback.js).
   With the flag off, none of this is loaded: no button, no card, #pilot= links are ignored and nothing is sent. */
import { addStrings } from "../../core/content.js";
import { formatDate, t } from "../../core/i18n.js";
import { onAfterRender, onBoot, registerAction, registerLinkRoute, registerMeCard, registerView, showMeCard } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc, meHead, toast } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { cloudOn } from "../account.js";
import { flushOutbox, outbox } from "./feedback.js";
import { dropFromOutbox, normCode, pilotOn, pilotStore, savePilot, showCode } from "./store.js";
registerMeCard("me-pilot", "community");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

const signedIn = () => cloudOn() && !!TRCloud.user();
/* Runtime state, not saved. */
export const PL = { busy: false, msg: "", loaded: false };

const ICON_FEEDBACK = `<svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20"><path d="M4 5.5 A2.5 2.5 0 0 1 6.5 3 H17.5 A2.5 2.5 0 0 1 20 5.5 V13.5 A2.5 2.5 0 0 1 17.5 16 H10 L6 20 V16 H6.5 A2.5 2.5 0 0 1 4 13.5 Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8 8 H16 M8 11.5 H13" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

/* ---------- Joining ---------- */
function remember(label, at) {
  const st = pilotStore();
  st.joined = label ? { label, at: at || new Date().toISOString() } : null;
  if (label) { st.code = ""; st.want = false; }
  savePilot();
}
/* Joins with a code (typed, or from a link). Returns the server's answer, or null when not signed in. */
export async function join(code, via) {
  const c = normCode(code);
  if (!c || !signedIn() || PL.busy) return null;
  PL.busy = true; PL.msg = "";
  try {
    const r = await TRCloud.pilotJoin(c);
    if (!r.ok) { PL.msg = r.error.message; if (r.error.code === "pilot_code_invalid") { const st = pilotStore(); st.code = ""; st.want = false; savePilot(); } return r; }
    remember(r.cohort, r.joined_at);
    if (!r.already) track("pilot_joined", { via });
    return r;
  } finally { PL.busy = false; }
}
/* What the server says about this account's group (after signing in, or when Me opens). */
export async function refresh() {
  if (!signedIn()) return;
  const r = await TRCloud.pilotMe();
  PL.loaded = true;
  if (r.ok) remember(r.cohort ? r.cohort.label : "", r.cohort ? r.cohort.joined_at : null);
}

/* Joined on a phone that has not done the first run yet (an invite link on a new phone): straight on to the first
   run, which starts with the course choice when there is one (cats or rescue flag), instead of Me. The group is kept
   on the account, and the code is no longer needed. */
export function startCourseAfterJoin(label) {
  if (S.onboard.done) return false;
  go("intro");
  toast(t("pilot.joined_start_course", { name: label || "" }));
  return true;
}

/* ---------- The link: #pilot=CODE ---------- */
export function openLink(code) {
  const st = pilotStore(), c = normCode(code);
  if (c) { if (st.code !== c) st.want = false; st.code = c; savePilot(); }
  PL.msg = "";
  S.view = "pilot";
  try { history.replaceState(null, "", "#pilot"); } catch (e) { /* ignore */ }
}

export function vPilot() {
  const st = pilotStore();
  if (st.joined) {
    return `<h1>${t("pilot.join_title")}</h1><p class="ok" role="status">${t("pilot.in_group", { name: esc(st.joined.label) })}</p>
      <p>${t("pilot.feedback_anywhere")}</p><button class="btn" data-go="road">${t("pilot.go_to_the_road")}</button>`;
  }
  if (!st.code) return `<h1>${t("pilot.join_title")}</h1><p class="lede">${t("pilot.no_code")}</p><button class="btn" data-go="me" data-me="me-pilot">${t("pilot.go_to_me")}</button>`;
  let act;
  if (!cloudOn()) act = `<p class="note">${t("pilot.accounts_off")}</p><button class="btn" data-go="${S.onboard.done ? "road" : "intro"}">${t("pilot.start_the_course")}</button>`;
  else if (!signedIn()) act = `<p class="note">${t("pilot.sign_in_first")}</p><button class="btn" data-act="pilotwant">${t("pilot.sign_in_to_join")}</button>`;
  else act = `<button class="btn" data-act="pilotjoin" data-via="link" ${PL.busy ? "disabled" : ""}>${t("pilot.join")}</button>`;
  return `<h1>${t("pilot.join_title")}</h1>
    <p class="lede">${t("pilot.you_have_a_code", { code: `<b class="pcode">${esc(showCode(st.code))}</b>` })}</p>
    <div class="card"><h3>${t("pilot.what_joining_means")}</h3>
      <p>${t("pilot.means_group")}</p><p>${t("pilot.means_totals")}</p><p>${t("pilot.means_feedback")}</p><p>${t("pilot.means_leave")}</p>
      <p class="small"><a href="privacy.html#c-pilot">${t("pilot.privacy_link")}</a></p></div>
    ${PL.msg ? `<p class="alert" role="alert">${esc(PL.msg)}</p>` : ""}
    ${act}
    <button class="btn ghost" data-act="pilotforget">${t("pilot.not_now")}</button>`;
}

registerAction("pilotjoin", async (d) => {
  const st = pilotStore(), typed = $("#pilot-code");
  const code = typed ? typed.value : st.code;
  if (!normCode(code)) { PL.msg = t("pilot.type_a_code"); return render(); }
  if (!signedIn()) { st.code = normCode(code); st.want = true; savePilot(); return render(); }
  const r = await join(code, d.via === "link" ? "link" : "code");
  if (r && r.ok && S.view === "pilot") { if (startCourseAfterJoin(r.cohort)) return; go("me"); showMeCard("me-pilot"); return; }
  render();
});
/* Not signed in yet: keep the code, join once they sign in, and take them to the sign-in card in Me. */
registerAction("pilotwant", () => { const st = pilotStore(); st.want = true; savePilot(); go("me"); showMeCard("me-pilot"); });
registerAction("pilotforget", () => { const st = pilotStore(); st.code = ""; st.want = false; savePilot(); PL.msg = ""; go(S.onboard.done ? "road" : "intro"); });
registerAction("pilotleave", async () => {
  const st = pilotStore(); if (!st.joined || PL.busy || !signedIn()) return;
  if (typeof window.confirm === "function" && !window.confirm(t("pilot.leave_confirm", { name: st.joined.label }))) return;
  PL.busy = true;
  try {
    const r = await TRCloud.pilotLeave();
    PL.msg = r.ok ? "" : r.error.message;
    if (r.ok) { remember(""); track("pilot_left"); }
  } finally { PL.busy = false; render(); }
});
registerAction("pfbflush", async () => {
  const r = await flushOutbox();
  PL.msg = r.error ? r.error.message : r.sent ? t("pilot.waiting_sent", { count: r.sent }) : "";
  render();
});
registerAction("pfbdrop", () => {
  if (typeof window.confirm === "function" && !window.confirm(t("pilot.waiting_delete_confirm"))) return;
  dropFromOutbox(outbox().map((x) => x.id)); savePilot(); PL.msg = ""; render();
});

/* ---------- Me: the pilot card ---------- */
export function pilotMeCard() {
  const st = pilotStore(), n = outbox().length;
  let group;
  if (st.joined) {
    group = `<p>${t("pilot.in_group", { name: esc(st.joined.label) })}</p>${st.joined.at ? `<p class="small">${t("pilot.joined_on", { date: formatDate(Date.parse(st.joined.at), { day: "numeric", month: "long", year: "numeric" }) })}</p>` : ""}
      ${signedIn() ? `<button class="linkbtn" data-act="pilotleave">${t("pilot.leave")}</button>` : ""}`;
  } else if (!cloudOn()) {
    group = `<p class="small">${t("pilot.accounts_off_me")}</p>${st.code ? `<p class="small">${t("pilot.code_kept", { code: esc(showCode(st.code)) })}</p>` : ""}`;
  } else if (!signedIn()) {
    group = `<p class="small">${st.code && st.want ? t("pilot.will_join_after_sign_in", { code: esc(showCode(st.code)) }) : t("pilot.sign_in_to_use_code")}</p>`;
  } else {
    group = `<label for="pilot-code">${t("pilot.have_a_code")}</label>
      <div class="pjoin"><input type="text" id="pilot-code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="16" value="${esc(st.code ? showCode(st.code) : "")}">
      <button class="btn" data-act="pilotjoin" data-via="code" ${PL.busy ? "disabled" : ""}>${t("pilot.join")}</button></div>`;
  }
  const waiting = n ? `<p class="small" id="pilot-waiting">${t("pilot.waiting", { count: n })}</p>
    <div class="acts">${signedIn() ? `<button class="btn ghost" data-act="pfbflush">${t("pilot.waiting_send_now")}</button>` : ""}<button class="linkbtn" data-act="pfbdrop">${t("pilot.waiting_delete")}</button></div>` : "";
  return `<div class="card" id="me-pilot">${meHead(t("pilot.card_title"))}${group}
    <button class="btn ghost" data-act="pfbopen" data-from="me">${t("pilot.send_feedback")}</button>${waiting}
    ${PL.msg ? `<p class="small" role="status">${esc(PL.msg)}</p>` : ""}</div>`;
}

/* After every render: the Feedback button in the top bar (redrawn on every render, so it goes back in each time; not
   on the first run, where the top bar is kept clear), and the pilot card in Me, above the account card. */
function afterRender() {
  const top = $("#top");
  if (top && S.view !== "intro" && !top.querySelector(".pfb-top")) {
    top.insertAdjacentHTML("beforeend", `<button class="pfb-top" data-act="pfbopen" data-from="top" aria-label="${esc(t("pilot.send_feedback"))}" title="${esc(t("pilot.send_feedback"))}">${ICON_FEEDBACK}<span>${t("pilot.feedback")}</span></button>`);
  }
  if (S.view === "me") {
    const v = $("#view"), before = $("#me-partners") || $("#acct") || v.querySelector(".note");
    if (before) before.insertAdjacentHTML("beforebegin", pilotMeCard()); else v.insertAdjacentHTML("beforeend", pilotMeCard());
    if (!PL.loaded && signedIn()) refresh().then(() => { if (S.view === "me") render(); });
  }
}

/* ---------- Start-up ---------- */
async function afterSignIn() {
  const st = pilotStore();
  if (st.code && st.want && !st.joined) {
    const r = await join(st.code, "link");
    /* "Sign in to join" from the invite page, on a new phone: on to the first run once in the group */
    if (r && r.ok && ["me", "pilot"].includes(S.view)) startCourseAfterJoin(r.cohort);
  }
  await refresh();
  await flushOutbox();
  if (["me", "pilot"].includes(S.view)) render();
}
function boot() {
  if (!cloudOn()) return;
  TRCloud.onChange((u) => {
    if (!u) { PL.loaded = false; const st = pilotStore(); if (st.joined) { st.joined = null; savePilot(); } return; }
    afterSignIn();
  });
  window.addEventListener("online", () => { if (signedIn() && outbox().length) flushOutbox().then((r) => { if (r.sent && S.view === "me") render(); }); });
  window.addEventListener("trialrun:pilot", () => { if (S.view === "me") render(); });
}

if (pilotOn()) {
  addStrings("pilot");
  onAfterRender(afterRender);
  onBoot(boot);
  registerLinkRoute("pilot", openLink);
  registerView("pilot", vPilot, { tab: "me" });
}
