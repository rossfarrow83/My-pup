/* Outcome check-ins (the checkins flag, off by default; docs/outcomes.md): with the person's consent, a few optional
   questions 1, 6 and 12 months after their puppy or kitten comes home (or after their certificate if they give no
   date). The consent is separate from usage statistics and marketing.

   - Asked: under the certificate once it is ready, on the Road when the companion says the puppy is home (its record's
     arrival date, model.js ciCompanionArrival, or the "tr:puppy-arrived" event, { detail: { date } }), and always
     from the Check-ins card in Me.
   - Due: a card on the Road and in Me from a wave's day until the next wave's (model.js ciOpenWave). "Not now" brings it
     back a week later; "Skip this check-in" records a skip. No push notifications. With the person's say-so (signed in),
     the email Worker sends one email per wave (template checkin_due), cancelled when they answer, turn emails off or stop.
   - Where answers go: signed in, to the server with their session (model.js ciSync), counted only in groups of 10 or
     more; otherwise they stay on this phone and are not sent anywhere, and the wording says which.
   - Stopping (Me): deletes the answers here and, if they were sent, on the server (checkin_withdraw). */
import { addStrings } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { LOCALE, formatDate, t } from "../../core/i18n.js";
import { RENDER, onAfterRender, onBoot, onChange, registerAction, registerMeCard, registerView, showMeCard } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc, meHead, toast } from "../../core/ui.js";
import { certReady } from "../certificate.js";
import { CI_BEHAVIOURS, CONSENT_VERSION, CI_REASONS, CI_SNOOZE_MS, CI_WAVES, ciAddMonths, ciAnchorOk, ciClean, ciEnrolArgs, ciLoad, ciMine, ciNextDue,
  ciCompanionArrival, ciOpenWave, ciPersist, ciRpc, ciServerReady, ciSpecies, ciSync, ciToday, ciValidYmd, ciYmdMs } from "./model.js";
registerMeCard("ci-me", "reminders");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

addStrings("checkins");

/* Support pages shown when someone no longer has their animal (docs/legal-review-list.md OC05: to be confirmed). */
const SUPPORT = {
  bereavement: "https://www.bluecross.org.uk/pet-bereavement-and-pet-loss",
  dog: "https://www.dogstrust.org.uk/",
  cat: "https://www.cats.org.uk/"
};

const longDate = (ymd) => formatDate(ciYmdMs(ymd), { day: "numeric", month: "long", year: "numeric" });
const certDate = () => (certReady() && S.passDate ? new Date(S.passDate) : null);
const certYmd = () => { const d = certDate(); return d ? d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0") : null; };
const sendsAnswers = () => { const c = ciMine().consent; return c ? !!c.server : ciServerReady(); };
const waveName = (w) => t("checkins.wave." + w);

let meMsg = "", stopAsk = false, formMsg = "", thanks = null;
const later = () => { ciSync(LOCALE.id); };

/* ---------- The companion: "my puppy is home" ---------- */
export function noteArrival(date) {
  if (!ciValidYmd(date)) return;
  const d = ciLoad(), st = ciMine();
  d.arrival = date;
  /* Already agreed, counting from the certificate, and nothing answered yet: count from the real day instead. */
  if (st.consent && st.anchor && st.anchor.kind === "certificate" && !Object.keys(st.answers).length && ciAnchorOk(date)) {
    st.anchor = { kind: "arrival", date };
    if (st.consent.server) st.consent.synced = false;
  }
  ciPersist(); ciSync(LOCALE.id, true);
}
document.addEventListener("tr:puppy-arrived", (e) => { noteArrival(e && e.detail && e.detail.date); if (S && (S.view === "road" || S.view === "me")) render(); });

/* ---------- Cards ---------- */
function offerCard() {
  const sp = ciSpecies();
  return `<div class="card ci-card" id="ci-offer" role="region" aria-labelledby="ci-offer-h"><h3 id="ci-offer-h">${t("checkins.offer_title")}</h3>
    <p>${t("checkins.offer_body." + sp)}</p><p class="small">${sendsAnswers() ? t("checkins.privacy_server") : t("checkins.privacy_device")}</p>
    <div class="row wrap"><button class="btn" data-act="ciopen">${t("checkins.offer_more")}</button><button class="btn ghost" data-act="cino">${t("checkins.offer_no")}</button></div></div>`;
}
function dueCard(w) {
  return `<div class="card ci-card ci-due" id="ci-due" role="region" aria-labelledby="ci-due-h"><h3 id="ci-due-h">${t("checkins.due_title", { wave: waveName(w) })}</h3>
    <p>${t("checkins.due_body." + ciSpecies())}</p>
    <div class="row wrap"><button class="btn" data-act="cianswer">${t("checkins.answer_now")}</button><button class="btn ghost" data-act="cilater">${t("checkins.not_now")}</button>
    <button class="btn ghost" data-act="ciskip" data-wave="${w}">${t("checkins.skip")}</button></div></div>`;
}
function meCard() {
  const st = ciMine(), sp = ciSpecies(), c = st.consent;
  let body;
  if (!c) body = `<p class="small">${t("checkins.me_off." + sp)}</p><button class="btn ghost" data-act="ciopen">${t("checkins.offer_more")}</button>`;
  else {
    const open = ciOpenWave(st, Date.now(), false), next = ciNextDue(st);
    const when = open ? `<p><b>${t("checkins.due_title", { wave: waveName(open) })}</b></p><button class="btn" data-act="cianswer">${t("checkins.answer_now")}</button>`
      : next ? `<p class="small">${t("checkins.me_next", { date: longDate(next.date) })}</p>` : `<p class="small">${t("checkins.me_all_done")}</p>`;
    const emails = c.server && flag("emails") ? `<label class="check"><input type="checkbox" id="ci-me-emails" ${c.emails ? "checked" : ""}> ${t("checkins.emails_label")}</label>` : "";
    const stop = stopAsk
      ? `<div class="ci-stop" role="group" aria-labelledby="ci-stop-q"><p id="ci-stop-q"><b>${t("checkins.stop_question")}</b></p><p class="small">${c.server ? t("checkins.stop_server") : t("checkins.stop_device")}</p>
        <div class="row wrap"><button class="btn" data-act="cistopyes">${t("checkins.stop_yes")}</button><button class="btn ghost" data-act="cistopno">${t("checkins.stop_keep")}</button></div></div>`
      : `<div class="row wrap"><button class="btn ghost" data-act="ciopen">${t("checkins.change")}</button><button class="btn ghost" data-act="cistop">${t("checkins.stop")}</button></div>`;
    body = `<p class="small">${c.server ? t("checkins.me_on_server", { date: longDate(todayFrom(c.at)) }) : t("checkins.me_on_device", { date: longDate(todayFrom(c.at)) })}</p>${when}${emails}${stop}`;
  }
  return `<div class="card ci-card" id="ci-me">${meHead(t("checkins.me_title." + sp))}${body}<p class="small" id="ci-me-msg" role="status" aria-live="polite">${meMsg}</p></div>`;
}
const todayFrom = (ms) => { const d = new Date(ms); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };

onAfterRender(() => {
  const view = $("#view"); if (!view) return;
  /* The companion's "My puppy has arrived" record, once it is saved or changed. */
  const home = ciCompanionArrival(); if (home && home !== ciLoad().arrival) noteArrival(home);
  const st = ciMine(), open = ciOpenWave(st);
  if (S.view === "road" && !$("#ci-due") && !$("#ci-offer")) {
    const card = open ? dueCard(open) : !st.consent && !st.declined && ciLoad().arrival ? offerCard() : "";
    if (card) { const head = view.querySelector(".road-head"); if (head) head.insertAdjacentHTML("afterend", card); else view.insertAdjacentHTML("afterbegin", card); }
  }
  if (S.view === "pass" && certReady() && !st.consent && !st.declined && !$("#ci-offer")) view.insertAdjacentHTML("beforeend", offerCard());
  if (S.view === "me" && !$("#ci-me")) {
    /* just before "Start over" (the last card, whatever other features add after it) */
    const cards = view.querySelectorAll(":scope > .card"), reset = view.querySelector(':scope > .card [data-act="reset"]'), last = (reset && reset.closest(".card")) || cards[cards.length - 1];
    if (last) last.insertAdjacentHTML("beforebegin", meCard()); else view.insertAdjacentHTML("beforeend", meCard());
  }
  if (S.view !== "me") { meMsg = ""; stopAsk = false; }
  if (S.view !== "checkin") thanks = null;
  if (S.view !== "checkins") formMsg = "";
  later();
}, 650);
onBoot(() => { setTimeout(later, 1500); });

/* ---------- Consent (view "checkins") ---------- */
function vConsent() {
  const st = ciMine(), sp = ciSpecies(), server = st.consent ? st.consent.server || ciServerReady() : ciServerReady(), cert = certYmd();
  const date = st.anchor && st.anchor.kind === "arrival" ? st.anchor.date : ciLoad().arrival || "";
  const emails = server && flag("emails") ? `<label class="check"><input type="checkbox" id="ci-emails" ${st.consent && st.consent.emails ? "checked" : ""}> ${t("checkins.emails_label")}</label>` : "";
  return `<button class="btn ghost" data-go="me" data-me="ci-me" style="align-self:flex-start">${t("checkins.back")}</button>
    <h1 class="h2">${t("checkins.consent_title." + sp)}</h1>
    <div class="card" id="ci-consent-text">
      <h3>${t("checkins.why_h")}</h3><p>${t("checkins.why." + sp)}</p>
      <h3>${t("checkins.what_h")}</h3><p>${t("checkins.what." + sp)}</p><p>${t("checkins.how_reminded")}</p>
      <h3>${t("checkins.who_h")}</h3>${server ? `<p>${t("checkins.who_server")}</p><p>${t("checkins.who_partner")}</p>` : `<p>${t("checkins.who_device")}</p>`}
      <h3>${t("checkins.stop_h")}</h3><p>${server ? t("checkins.stop_how_server") : t("checkins.stop_how_device")}</p>
      <p class="small">${t("checkins.separate")} <a href="privacy.html">${t("checkins.privacy_link")}</a></p>
    </div>
    <div class="card"><label for="ci-date">${t("checkins.date_label." + sp)}</label>
      <input type="date" id="ci-date" value="${esc(date)}" max="${ciToday()}" min="${ciAddMonths(ciToday(), -13)}" aria-describedby="ci-date-hint">
      <p class="small" id="ci-date-hint">${cert ? t("checkins.date_hint_cert", { date: longDate(cert) }) : t("checkins.date_hint_none." + sp)}</p>${emails}
      <div class="row wrap"><button class="btn" data-act="ciagree">${st.consent ? t("checkins.save_changes") : t("checkins.agree")}</button>${st.consent ? "" : `<button class="btn ghost" data-act="cino">${t("checkins.offer_no")}</button>`}</div>
      <p class="small" id="ci-form-msg" role="status" aria-live="polite">${formMsg}</p></div>`;
}
registerView("checkins", vConsent, { tab: "me" });

const wordingShown = () => { const n = $("#ci-consent-text"); return n ? n.textContent.replace(/\s+/g, " ").trim().slice(0, 4000) : ""; };
registerAction("ciopen", () => { stopAsk = false; formMsg = ""; go("checkins"); });
registerAction("cino", () => {
  const st = ciMine(); st.declined = Date.now(); ciPersist();
  if (S.view === "checkins") { go("me"); showMeCard("ci-me"); return; }
  return RENDER;
});
registerAction("ciagree", () => {
  const d = $("#ci-date"), raw = d ? d.value : "", cert = certYmd(), em = $("#ci-emails");
  let anchor;
  if (raw) { if (!ciAnchorOk(raw)) { formMsg = t("checkins.date_error"); return RENDER; } anchor = { kind: "arrival", date: raw }; }
  else if (cert) anchor = { kind: "certificate", date: cert };
  else { formMsg = t("checkins.date_needed." + ciSpecies()); return RENDER; }
  agree(anchor, !!(em && em.checked));
});
async function agree(anchor, emails) {
  const st = ciMine();
  const server = st.consent ? !!st.consent.server || ciServerReady() : ciServerReady();
  const changedAnchor = !st.anchor || st.anchor.date !== anchor.date;
  st.anchor = anchor; st.declined = 0;
  st.consent = { at: Date.now(), version: CONSENT_VERSION, emails, server, wording: wordingShown(), synced: false };
  if (changedAnchor) st.later = {};
  ciPersist();
  const next = ciNextDue(st);
  meMsg = next ? t("checkins.agreed", { date: longDate(next.date) }) : t("checkins.agreed_none");
  if (server) {
    const r = await ciRpc("checkin_enrol", ciEnrolArgs(st, ciSpecies(), LOCALE.id));
    if (r.ok) { st.consent.synced = true; ciPersist(); } else if (r.code === "invalid_input") { st.consent.synced = "refused"; ciPersist(); }
    else meMsg += " " + t("checkins.send_later");
  }
  go("me"); showMeCard("ci-me");
}

/* ---------- Due cards ---------- */
registerAction("cilater", () => { const st = ciMine(), w = ciOpenWave(st); if (w) { st.later[w] = Date.now() + CI_SNOOZE_MS; ciPersist(); toast(t("checkins.later_toast")); } return RENDER; });
registerAction("ciskip", (d) => {
  const st = ciMine(), w = Number(d.wave) || ciOpenWave(st, Date.now(), false);
  if (!w || !CI_WAVES.includes(w)) return RENDER;
  st.answers[w] = { skipped: true, at: Date.now(), synced: false }; ciPersist(); ciSync(LOCALE.id, true);
  if (S.view === "checkin") { thanks = { wave: w, skipped: true }; return RENDER; }
  toast(t("checkins.skipped_toast"));
  return RENDER;
});
registerAction("cianswer", () => { thanks = null; formMsg = ""; go("checkin"); });

/* ---------- The questions (view "checkin") ---------- */
const radios = (name, opts, legend, labels) => `<fieldset class="ci-q"><legend>${legend}</legend><div class="ci-opts">${opts.map((o) =>
  `<label class="check"><input type="radio" name="${name}" value="${o}"> ${labels(o)}</label>`).join("")}</div></fieldset>`;
const ans = (o) => t("checkins.ans." + o);
function supportLinks(sp) {
  return `<ul class="ci-support"><li><a href="${SUPPORT.bereavement}" target="_blank" rel="noopener">${t("checkins.support_bereavement")}</a></li>
    <li><a href="${SUPPORT[sp]}" target="_blank" rel="noopener">${t("checkins.support_rehoming." + sp)}</a></li></ul>`;
}
const helpLink = () => `<p class="small">${t("checkins.help_note")}</p><button class="btn ghost" data-go="local">${t("local.find_help_near_you")}</button>`;
function vCheckin() {
  const st = ciMine(), sp = ciSpecies(), back = `<button class="btn ghost" data-go="road" style="align-self:flex-start">${t("checkins.back")}</button>`;
  if (thanks) {
    const next = ciNextDue(st);
    const nextLine = thanks.wave === 12 ? t("checkins.thanks_last") : next ? t("checkins.thanks_next", { date: longDate(next.date) }) : t("checkins.thanks_last");
    return `${back}<h1 class="h2" id="ci-thanks">${thanks.skipped ? t("checkins.skipped_title") : t("checkins.thanks_title")}</h1>
      <div class="card" role="status"><p>${thanks.skipped ? t("checkins.skipped_body") : st.consent && st.consent.server ? t("checkins.saved_server") : t("checkins.saved_device")}</p><p>${nextLine}</p></div>
      ${thanks.gone ? `<div class="card"><p>${t("checkins.gone_note")}</p><p>${t("checkins.gone_support")}</p>${supportLinks(sp)}</div>` : ""}
      ${thanks.problems ? `<div class="card">${helpLink()}</div>` : ""}`;
  }
  const w = ciOpenWave(st, Date.now(), false);
  if (!st.consent) return `${back}<h1 class="h2">${t("checkins.none_title")}</h1><div class="card"><p>${t("checkins.none_off")}</p><button class="btn" data-act="ciopen">${t("checkins.offer_more")}</button></div>`;
  if (!w) { const next = ciNextDue(st); return `${back}<h1 class="h2">${t("checkins.none_title")}</h1><div class="card"><p>${next ? t("checkins.me_next", { date: longDate(next.date) }) : t("checkins.me_all_done")}</p></div>`; }
  const beh = CI_BEHAVIOURS[sp].map((b) => `<label class="check"><input type="checkbox" name="ci-beh" value="${b}"> ${t("checkins.beh." + sp + "." + b)}</label>`).join("");
  const scale = Array.from({ length: 11 }, (_, i) => `<label><input type="radio" name="ci-conf" value="${i}"><span>${i}</span></label>`).join("");
  return `${back}<h1 class="h2">${t("checkins.form_title", { wave: waveName(w) })}</h1>
    <p class="small">${t("checkins.form_intro")} ${st.consent.server ? t("checkins.privacy_server") : t("checkins.privacy_device")}</p>
    <form class="card ci-form" id="ci-form" data-wave="${w}" novalidate>
      ${radios("ci-still", ["yes", "no"], t("checkins.q_still." + sp), ans)}
      <div id="ci-gone" hidden>
        ${radios("ci-why", CI_REASONS, t("checkins.q_why"), (o) => t("checkins.reason." + o))}
        <p>${t("checkins.gone_note")}</p><p>${t("checkins.gone_support")}</p>${supportLinks(sp)}
      </div>
      <div id="ci-animal">
        ${radios("ci-vet", ["yes", "not_yet", "no"], t("checkins.q_vet." + sp), ans)}
        ${radios("ci-ins", ["yes", "no", "unsure"], t("checkins.q_insured." + sp), ans)}
        ${radios("ci-chip", ["yes", "no", "unsure"], t("checkins.q_chip." + sp), ans)}
        <fieldset class="ci-q"><legend>${t("checkins.q_behaviour." + sp)}</legend><div class="ci-opts">${beh}
          <label class="check"><input type="checkbox" name="ci-beh" value="none"> ${t("checkins.beh_none")}</label></div></fieldset>
        <div id="ci-help" hidden>${helpLink()}</div>
      </div>
      <fieldset class="ci-q"><legend>${t("checkins.q_confidence." + sp)}</legend><div class="ci-scale">${scale}</div>
        <p class="small ci-ends"><span>${t("checkins.conf_low")}</span><span>${t("checkins.conf_high")}</span></p></fieldset>
      <div class="row wrap"><button class="btn" type="button" data-act="cisend">${st.consent.server ? t("checkins.send") : t("checkins.save")}</button>
        <button class="btn ghost" type="button" data-act="ciskip" data-wave="${w}">${t("checkins.skip")}</button></div>
      <p class="small" role="status" aria-live="polite">${formMsg}</p>
    </form>`;
}
registerView("checkin", vCheckin, { tab: "road" });

function formState() {
  const f = $("#ci-form"); if (!f) return null;
  const val = (n) => { const x = f.querySelector(`input[name="${n}"]:checked`); return x ? x.value : null; };
  return { still_have: val("ci-still"), not_kept_reason: val("ci-why"), vet_registered: val("ci-vet"), insured: val("ci-ins"), microchip_ok: val("ci-chip"),
    behaviour: [...f.querySelectorAll('input[name="ci-beh"]:checked')].map((x) => x.value), confidence: val("ci-conf") };
}
function tidyForm(box) {
  const f = $("#ci-form"); if (!f) return;
  if (box && box.name === "ci-beh") {   // "None of these" stands alone
    const all = [...f.querySelectorAll('input[name="ci-beh"]')];
    if (box.value === "none" && box.checked) all.forEach((x) => { if (x !== box) x.checked = false; });
    if (box.value !== "none" && box.checked) all.forEach((x) => { if (x.value === "none") x.checked = false; });
  }
  const s = formState(), gone = s.still_have === "no";
  $("#ci-gone").hidden = !gone; $("#ci-animal").hidden = gone;
  $("#ci-help").hidden = !s.behaviour.some((b) => b !== "none");
}
onChange("#ci-form input", (el) => tidyForm(el));

registerAction("cisend", () => {
  const f = $("#ci-form"), st = ciMine(), sp = ciSpecies(); if (!f) return RENDER;
  const w = Number(f.dataset.wave), a = ciClean(formState(), sp);
  st.answers[w] = Object.assign({ skipped: false, at: Date.now(), synced: false }, a); ciPersist(); ciSync(LOCALE.id, true);
  thanks = { wave: w, gone: a.still_have === "no", problems: (a.behaviour || []).some((b) => b !== "none") };
  return RENDER;
}, { top: true });

/* ---------- Me: emails and stopping ---------- */
onChange("#ci-me-emails", async (el) => {
  const st = ciMine(), on = !!el.checked;
  if (!st.consent) return;
  st.consent.emails = on; ciPersist();
  const r = await ciRpc("checkin_set_emails", { p_species: ciSpecies(), p_emails: on });
  meMsg = r.ok ? (on ? t("checkins.emails_on") : t("checkins.emails_off")) : t("checkins.send_failed");
  if (!r.ok) { st.consent.emails = !on; ciPersist(); }
  render();
});
registerAction("cistop", () => { stopAsk = true; meMsg = ""; return RENDER; });
registerAction("cistopno", () => { stopAsk = false; return RENDER; });
registerAction("cistopyes", async () => {
  const st = ciMine(), server = st.consent && st.consent.server, q = $("#ci-stop-q"), words = q ? (q.textContent + " " + (q.nextElementSibling ? q.nextElementSibling.textContent : "")).replace(/\s+/g, " ").trim() : "";
  if (server) {
    const r = await ciRpc("checkin_withdraw", { p_species: ciSpecies(), p_wording: words });
    if (!r.ok) { meMsg = t("checkins.send_failed"); render(); return; }
  }
  const d = ciLoad(); d[ciSpecies()] = { consent: null, declined: Date.now(), anchor: null, answers: {}, later: {} }; ciPersist();
  stopAsk = false; meMsg = t("checkins.stopped");
  render();
});
