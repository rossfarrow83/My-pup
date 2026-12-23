/* Research data (the research flag, off by default; docs/research-data.md): a separate, specific, opt-in consent to an
   anonymised copy of coarse answers being shared with a university research partner. There is no partner yet: the
   wording says so, and nothing is exported until the owner has a signed data-sharing agreement (supabase/migrations/
   0038_research.sql, admin_research_export, which refuses to run without its reference).

   - Where it is asked: the Research card in Me (always), and once, as a card at the end of the thank-you screen after
     a check-in (features/checkins) for people who are signed in. Never a pop-up, never in the way.
   - The consent screen (#research): what it is for, what would and would never be shared, how people are protected,
     who would receive it, how to stop and what stopping does. "I am 18 or over" must be ticked; the age band is
     optional. The exact wording shown and its version (RESEARCH_VERSION) go to research_consent.
   - Accounts only: the database is where it counts, so without an account the screen explains and offers nothing to
     tick. Kept on this phone (trialrun.research.v1): whether the offer was shown, a "No thanks", and a copy of the
     server's answer for the Me card.
   - Stopping (Me): research_withdraw. The person is left out of every export from then on; the wording says plainly
     that copies already shared cannot be called back, and how many there were. */
import { addStrings } from "../../core/content.js";
import { formatDate, plainJson, t } from "../../core/i18n.js";
import { RENDER, onAfterRender, registerAction, registerMeCard, registerView, showMeCard } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, meHead, toast } from "../../core/ui.js";
import { onOtherTab } from "../../core/tabs.js";
registerMeCard("rs-me", "account");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

addStrings("research");

export const RESEARCH_KEY = "trialrun.research.v1";
/* Change this whenever the consent wording changes in any language: people who agreed to an older version are asked
   to read the new one (docs/research-data.md, "Changing the wording"). */
export const RESEARCH_VERSION = "research-1";
export const AGE_BANDS = ["18-24", "25-34", "35-44", "45-54", "55-64", "65+"];

/* ---------- What is kept on this phone ---------- */
let mem = null;
export function rsLoad() {
  if (mem) return mem;
  let d = null;
  try { d = JSON.parse(localStorage.getItem(RESEARCH_KEY) || "null"); } catch (e) { d = null; }
  mem = Object.assign({ v: 1, consent: null, declined: 0, offered: 0 }, d && typeof d === "object" && d.v === 1 ? d : {});
  return mem;
}
/* Another tab or window saved it (core/tabs.js): read it again. */
onOtherTab(RESEARCH_KEY, () => { mem = null; return true; });
function rsPersist() { try { localStorage.setItem(RESEARCH_KEY, JSON.stringify(rsLoad())); } catch (e) { /* this visit only */ } }

/* ---------- The server: the 0038 functions with the person's own session ---------- */
const cloud = () => (window.TRCloud && TRCloud.enabled ? TRCloud : null);
function base() {
  const c = window.TR_CONFIG || {}, url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "";
  return /^https?:\/\/[^\s/]+(:\d+)?$/.test(url) && c.supabaseAnonKey ? { url, key: c.supabaseAnonKey } : null;
}
export const rsSignedIn = () => { const c = cloud(); return !!(c && base() && c.user && c.user()); };
export async function rsRpc(name, args) {
  const b = base(), c = cloud();
  if (!b || !c) return { ok: false, code: "disabled" };
  if (navigator.onLine === false) return { ok: false, code: "offline" };
  let tok = null; try { tok = await c.accessToken(); } catch (e) { tok = null; }
  if (!tok || !tok.ok) return { ok: false, code: "not_signed_in" };
  let res;
  try {
    res = await fetch(b.url + "/rest/v1/rpc/" + name, { method: "POST", credentials: "omit", cache: "no-store",
      headers: { apikey: b.key, Authorization: "Bearer " + tok.token, Accept: "application/json", "Content-Type": "application/json" }, body: plainJson(args || {}) });
  } catch (e) { return { ok: false, code: "network" }; }
  let data = null; try { const text = await res.text(); data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (!res.ok) return { ok: false, code: data && typeof data.message === "string" ? data.message : "http_" + res.status };
  return { ok: true, data };
}
/* The server's answer once per page load (and per account), so Me shows the truth from any phone. */
let fetchedFor = "";
async function refresh() {
  const c = cloud(), u = c && c.user && c.user(), id = u ? u.id || "user" : "";
  if (!rsSignedIn() || fetchedFor === id) return;
  fetchedFor = id;
  const r = await rsRpc("research_mine", {});
  if (!r.ok || !r.data) { fetchedFor = ""; return; }
  const e = r.data.enrolment, d = rsLoad();
  d.consent = e ? { at: Date.parse(e.consented_at) || Date.now(), version: e.version, ageBand: e.age_band || "" } : null;
  rsPersist();
  if (S.view === "me") render();
}

/* ---------- Cards ---------- */
let meMsg = "", stopAsk = false, formMsg = "";
const longDate = (ms) => formatDate(ms, { day: "numeric", month: "long", year: "numeric" });
function meCard() {
  const d = rsLoad(), c = d.consent;
  let body;
  if (!rsSignedIn()) body = `<p class="small">${t("research.me_off")}</p><p class="small">${t("research.needs_account")}</p>
    <button class="btn ghost" data-act="rsopen">${t("research.read_more")}</button>`;
  else if (!c) body = `<p class="small">${t("research.me_off")}</p><button class="btn ghost" data-act="rsopen">${t("research.read_more")}</button>`;
  else {
    const old = c.version !== RESEARCH_VERSION ? `<p class="small"><b>${t("research.me_old_version")}</b></p><button class="btn ghost" data-act="rsopen">${t("research.read_new")}</button>` : "";
    const stop = stopAsk
      ? `<div class="rs-stop" role="group" aria-labelledby="rs-stop-q"><p id="rs-stop-q"><b>${t("research.withdraw_q")}</b></p><p class="small" id="rs-stop-effect">${t("research.withdraw_effect")}</p>
        <div class="row wrap"><button class="btn" data-act="rsstopyes">${t("research.withdraw_yes")}</button><button class="btn ghost" data-act="rsstopno">${t("research.withdraw_keep")}</button></div></div>`
      : `<button class="btn ghost" data-act="rsstop">${t("research.withdraw")}</button>`;
    body = `<p class="small">${t("research.me_on", { date: longDate(c.at) })}</p>${old}${stop}`;
  }
  return `<div class="card" id="rs-me" role="region" aria-labelledby="rs-me-h">${meHead(t("research.title"), "", 'id="rs-me-h"')}${body}<p class="small" id="rs-me-msg" role="status" aria-live="polite">${meMsg}</p></div>`;
}
function offerCard() {
  return `<div class="card" id="rs-offer" role="region" aria-labelledby="rs-offer-h"><h3 id="rs-offer-h">${t("research.offer_title")}</h3>
    <p>${t("research.offer_body")}</p>
    <div class="row wrap"><button class="btn ghost" data-act="rsopen">${t("research.read_more")}</button><button class="btn ghost" data-act="rsno">${t("research.no_thanks")}</button></div></div>`;
}

/* The offer after a check-in: shown once, and kept on its screen while the person is still there. */
let offerHere = false;
onAfterRender(() => {
  const view = $("#view"); if (!view) return;
  const d = rsLoad();
  if (S.view === "me" && !$("#rs-me")) {
    const cards = view.querySelectorAll(":scope > .card"), last = cards[cards.length - 1];
    if (last) last.insertAdjacentHTML("beforebegin", meCard()); else view.insertAdjacentHTML("beforeend", meCard());
    refresh();
  }
  const thanks = S.view === "checkin" && $("#ci-thanks");
  if (!thanks) offerHere = false;
  else if (!$("#rs-offer") && !d.consent && (offerHere || (rsSignedIn() && !d.declined && !d.offered))) {
    view.insertAdjacentHTML("beforeend", offerCard());
    if (!offerHere) { d.offered = Date.now(); rsPersist(); offerHere = true; }
  }
  if (S.view !== "me") { meMsg = ""; stopAsk = false; }
  if (S.view !== "research") formMsg = "";
}, 660);

/* ---------- The consent screen (#research) ---------- */
function vConsent() {
  const d = rsLoad(), signed = rsSignedIn(), c = d.consent;
  const bands = `<option value="">${t("research.age_none")}</option>` + AGE_BANDS.map((b) => `<option value="${b}" ${c && c.ageBand === b ? "selected" : ""}>${t("research.age." + b)}</option>`).join("");
  const form = signed
    ? `<div class="card" id="rs-form">
        <label class="check"><input type="checkbox" id="rs-adult" aria-describedby="rs-adult-hint"> ${t("research.adult_label")}</label>
        <p class="small" id="rs-adult-hint">${t("research.adult_hint")}</p>
        <label for="rs-age">${t("research.age_label")}</label><select id="rs-age" class="sel" aria-describedby="rs-age-hint">${bands}</select>
        <p class="small" id="rs-age-hint">${t("research.age_hint")}</p>
        <div class="row wrap"><button class="btn" data-act="rsagree">${t("research.agree")}</button>${c ? "" : `<button class="btn ghost" data-act="rsno">${t("research.no_thanks")}</button>`}</div>
        <p class="small" id="rs-form-msg" role="status" aria-live="polite">${formMsg}</p></div>`
    : `<div class="card" id="rs-form"><p>${t("research.needs_account")}</p><button class="btn ghost" data-go="me" data-me="acct">${t("research.back")}</button></div>`;
  return `<button class="btn ghost" data-go="me" data-me="rs-me" style="align-self:flex-start">${t("research.back")}</button>
    <h1 class="h2">${t("research.title")}</h1>
    <div class="card" id="rs-consent-text">
      <p>${t("research.intro")}</p>
      <h3>${t("research.why_h")}</h3><p>${t("research.why")}</p><p>${t("research.no_partner")}</p>
      <h3>${t("research.what_h")}</h3><p>${t("research.what")}</p>
      <h3>${t("research.never_h")}</h3><p>${t("research.never")}</p>
      <h3>${t("research.how_h")}</h3><p>${t("research.how")}</p>
      <h3>${t("research.who_h")}</h3><p>${t("research.who")}</p>
      <h3>${t("research.stop_h")}</h3><p>${t("research.stop_how")}</p>
      <p class="small">${t("research.separate")} <a href="privacy.html">${t("research.privacy_link")}</a></p>
      <p class="small">${t("research.version", { version: RESEARCH_VERSION })}</p>
    </div>${form}`;
}
registerView("research", vConsent, { tab: "me" });

const wordingShown = () => { const n = $("#rs-consent-text"); return n ? n.textContent.replace(/\s+/g, " ").trim().slice(0, 4000) : ""; };
registerAction("rsopen", () => { stopAsk = false; formMsg = ""; go("research"); });
registerAction("rsno", () => {
  const d = rsLoad(); d.declined = Date.now(); rsPersist();
  offerHere = false;
  if (S.view === "checkin") {
    const card = $("#rs-offer"); if (card) card.remove();
    toast(t("research.declined"));
    const h = $("#ci-thanks"); if (h) { h.tabIndex = -1; h.focus(); }
    return;
  }
  meMsg = t("research.declined");
  if (S.view === "research") { go("me"); showMeCard("rs-me"); return; }
  return RENDER;
});
registerAction("rsagree", async () => {
  const adult = $("#rs-adult"), age = $("#rs-age");
  if (!adult || !adult.checked) { formMsg = t("research.adult_needed"); render(); const a = $("#rs-adult"); if (a) a.focus(); return; }
  const band = age && AGE_BANDS.includes(age.value) ? age.value : null;
  const r = await rsRpc("research_consent", { p_version: RESEARCH_VERSION, p_wording: wordingShown(), p_adult: true, p_age_band: band });
  if (!r.ok) { formMsg = t("research.failed"); render(); return; }
  const d = rsLoad();
  d.consent = { at: Date.now(), version: RESEARCH_VERSION, ageBand: band || "" }; d.declined = 0; rsPersist();
  meMsg = t("research.agreed");
  go("me"); showMeCard("rs-me");
});
registerAction("rsstop", () => { stopAsk = true; meMsg = ""; return RENDER; });
registerAction("rsstopno", () => { stopAsk = false; return RENDER; });
registerAction("rsstopyes", async () => {
  const q = $("#rs-stop-q"), e = $("#rs-stop-effect");
  const words = ((q ? q.textContent : "") + " " + (e ? e.textContent : "")).replace(/\s+/g, " ").trim();
  const r = await rsRpc("research_withdraw", { p_wording: words });
  if (!r.ok) { meMsg = t("research.failed"); render(); return; }
  const n = r.data && Number.isInteger(r.data.past_exports) ? r.data.past_exports : 0;
  const d = rsLoad(); d.consent = null; d.declined = Date.now(); rsPersist();
  stopAsk = false; meMsg = n > 0 ? t("research.stopped_past", { count: n }) : t("research.stopped");
  render();
  const h = $("#rs-me-h"); if (h) { h.tabIndex = -1; h.focus(); }
});
