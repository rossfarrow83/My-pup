/* Council links in the app (the councilPortal flag, off by default; docs/council-portal.md). Loaded only with the flag
   on. Councils (and other public bodies) give out links, #council=CODE. The person sees which council it is from and
   exactly what linking means, and chooses. Nothing is linked until they tick the box and press Link, signed in.

   A council only ever sees totals for its whole area by month (people who linked, finished the 10 stops, passed the test,
   got a certificate), every count under 5 shown as "fewer than 5" (the database returns null), and never a name, an
   email address, answers or anything about one person (0035_council.sql). Stopping, in Me, deletes the link at once.

   What is sent while linked: how many of the 10 stops are done and which test parts are passed; the certificate is
   checked by the database itself. Nothing here is sent to analytics. The link waiting to be chosen is kept on this
   device only (trialrun.council.v1), never in the saved progress. */
import { addStrings } from "../../core/content.js";
import { formatDate, plainJson, t } from "../../core/i18n.js";
import { onAfterRender, onBoot, registerAction, registerLinkRoute, registerMeCard, registerView, showMeCard } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc, meHead, toast } from "../../core/ui.js";
import { cloudOn } from "../account.js";
import { stopsDone } from "../road.js";
registerMeCard("me-council", "community");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

addStrings("council");

/* The consent wording's version: must match public.council_version() in 0035_council.sql. */
export const COUNCIL_VERSION = "2026-12-c1";
const KEY = "trialrun.council.v1";
const BAD = ["invite_invalid", "invite_expired", "invite_revoked", "accounts_off", "network", "offline"];
const ERRS = ["too_many_councils", "consent_required", "not_signed_in", "network", "offline"];

/* Runtime only. info: the link as the server describes it; links: the councils this account links to. */
export const CV = { info: undefined, infoBusy: false, links: null, loading: false, busy: false, msg: "", agreed: false };
export const signedIn = () => cloudOn() && !!(window.TRCloud && TRCloud.user && TRCloud.user());

/* ---------- The server (as features/partners2: the signed-in session, or the public key for the link's details) ---------- */
export async function cRpc(name, args, anon) {
  const c = window.TR_CONFIG || {}, url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "";
  if (!url || !c.supabaseAnonKey || !window.TRCloud) return { ok: false, code: "accounts_off" };
  if (navigator.onLine === false) return { ok: false, code: "offline" };
  let token = c.supabaseAnonKey;
  if (!anon) {
    let tok = null; try { tok = await TRCloud.accessToken(); } catch (e) { tok = null; }
    if (!tok || !tok.ok) return { ok: false, code: "not_signed_in" };
    token = tok.token;
  }
  let res;
  try {
    res = await fetch(url + "/rest/v1/rpc/" + name, { method: "POST", credentials: "omit", cache: "no-store",
      headers: { apikey: c.supabaseAnonKey, Authorization: "Bearer " + token, Accept: "application/json", "Content-Type": "application/json" }, body: plainJson(args || {}) });
  } catch (e) { return { ok: false, code: "network" }; }
  let data = null; try { const text = await res.text(); data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (!res.ok) return { ok: false, code: data && typeof data.message === "string" ? data.message : "http_" + res.status };
  return { ok: true, data };
}
const errText = (code) => t("council.error." + (ERRS.includes(code) ? code : "other"));

/* ---------- The waiting link, on this device only ---------- */
const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32);
export function pending() { try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); return v && typeof v.code === "string" && v.code ? v.code : ""; } catch (e) { return ""; } }
function setPending(code) { try { if (code) localStorage.setItem(KEY, JSON.stringify({ code })); else localStorage.removeItem(KEY); } catch (e) { /* private mode: this visit only */ } }

registerLinkRoute("council", (code) => {
  const c = normCode(code);
  if (c) setPending(c);
  CV.info = undefined; CV.msg = ""; CV.agreed = false;
  S.view = "council";
  try { history.replaceState(null, "", "#council"); } catch (e) { /* ignore */ }
  loadInfo();
});

export async function loadInfo() {
  const code = pending();
  if (!code) { CV.info = null; return; }
  if (!cloudOn()) { CV.info = { valid: false, reason: "accounts_off" }; if (S.view === "council") render(); return; }
  CV.infoBusy = true;
  const r = await cRpc("council_code_info", { p_code: code }, true);
  CV.infoBusy = false;
  const row = r.ok && Array.isArray(r.data) ? r.data[0] : null;
  CV.info = row ? row : { valid: false, reason: r.ok ? "invite_invalid" : (r.code === "offline" || r.code === "network" || r.code === "accounts_off" ? r.code : "invite_invalid") };
  if (S.view === "council") render();
}

/* ---------- The link screen ---------- */
const clip = (s, n) => String(s == null ? "" : s).slice(0, n);
const orgOf = (i) => ({ org: clip(i.org_name, 80), area: clip(i.area, 60) });
const LOGO_RX = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const colourOk = (c) => typeof c === "string" && !!window.TRCloud && typeof TRCloud.partnerColourOk === "function" && TRCloud.partnerColourOk(c);
export function bandHtml(i) {
  const { org } = orgOf(i);
  const logo = typeof i.logo === "string" && LOGO_RX.test(i.logo) ? `<img class="plogo" src="${esc(i.logo)}" alt="" width="44" height="44">`
    : `<span class="plogo pinit" aria-hidden="true">${esc(org.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?")}</span>`;
  return `<div class="pband" id="cx-band" style="--pc:${colourOk(i.colour) ? i.colour.toUpperCase() : "#1B7A4B"}">${logo}<p><span>${t("council.from")}</span> <b>${esc(org)}</b></p></div>`;
}
export const linkWording = (org) => t("council.wording", { org });
function vCouncil() {
  const code = pending(), i = CV.info;
  if (!code) return `<h1>${t("council.title")}</h1><p class="lede">${t("council.bad.invite_invalid")}</p><button class="btn" data-go="road">${t("council.to_course")}</button>`;
  if (i === undefined && !CV.infoBusy) Promise.resolve().then(loadInfo);
  if (!i) return `<h1>${t("council.title")}</h1><p class="lede" role="status">${t("council.opening")}</p>`;
  if (!i.valid) {
    return `<h1>${t("council.title")}</h1><div class="alert" role="alert" id="cx-bad">${t("council.bad." + (BAD.includes(i.reason) ? i.reason : "invite_invalid"))}</div>
      <p>${t("council.still_course")}</p><button class="btn" data-act="cxnotnow">${t("council.to_course")}</button>`;
  }
  const { org, area } = orgOf(i), e = { org: esc(org), area: esc(area) };
  const see = ["started", "finished", "passed", "certificates"].map((k) => `<li>${t("council.see." + k)}</li>`).join("");
  const never = ["name", "answers", "where", "you"].map((k) => `<li>${t("council.never." + k)}</li>`).join("");
  const signed = signedIn();
  return `<h1>${t("council.title")}</h1>${bandHtml(i)}
    <div class="card"><h2 class="h3">${t("council.what_title")}</h2><p>${t("council.what_intro", e)}</p>
      <p>${t("council.they_see", e)}</p><ul>${see}</ul><p class="small">${t("council.small")}</p>
      <h3 class="h4">${t("council.never_title")}</h3><ul>${never}</ul><p>${t("council.stop_any_time")}</p></div>
    ${signed ? `<div class="card" id="cx-consent"><p id="cx-wording">${esc(linkWording(org))}</p>
        <label class="row"><input type="checkbox" id="cx-agree" ${CV.agreed ? "checked" : ""} aria-describedby="cx-wording"> <span>${t("council.agree")}</span></label>
        <p class="small" id="cx-msg" role="status">${esc(CV.msg)}</p>
        <div class="acts"><button class="btn" data-act="cxlink" ${CV.busy ? "disabled" : ""}>${t("council.link")}</button><button class="btn ghost" data-act="cxnotnow">${t("council.not_now")}</button></div></div>`
      : `<div class="card" id="cx-consent"><p>${t("council.sign_in_first")}</p><div class="acts"><button class="btn" data-go="me" data-me="acct">${t("council.sign_in")}</button><button class="btn ghost" data-act="cxnotnow">${t("council.not_now")}</button></div></div>`}`;
}
registerView("council", vCouncil, { tab: "me" });

registerAction("cxnotnow", () => { setPending(""); CV.info = undefined; CV.msg = ""; go(S.onboard && S.onboard.done ? "road" : "intro"); });
registerAction("cxlink", async () => {
  const i = CV.info, box = $("#cx-agree");
  if (!i || !i.valid || CV.busy) return;
  CV.agreed = !!(box && box.checked);
  if (!CV.agreed) { CV.msg = t("council.agree_needed"); const m = $("#cx-msg"); if (m) m.textContent = CV.msg; if (box) box.focus(); return; }
  const { org } = orgOf(i);
  CV.busy = true; CV.msg = "";
  const r = await cRpc("council_link", { p_code: pending(), p_wording: linkWording(org), p_version: COUNCIL_VERSION });
  CV.busy = false;
  if (!r.ok) { CV.msg = errText(r.code); render(); return; }
  setPending(""); CV.info = undefined; CV.agreed = false; sent = "";
  await loadLinks();
  toast(t("council.linked", { org }));
  go("me"); showMeCard("me-council");
});

/* ---------- Me: the councils this account links to, and stopping ---------- */
export async function loadLinks() {
  if (!signedIn()) { CV.links = null; return; }
  if (CV.loading) return;
  CV.loading = true;
  const r = await cRpc("council_my_links", {});
  CV.loading = false;
  CV.links = r.ok && Array.isArray(r.data) ? r.data : [];
}
const day = (iso) => formatDate(Date.parse(iso), { day: "numeric", month: "long", year: "numeric" });
export function meCard() {
  if (!signedIn()) return pending() ? `<div class="card" id="me-council">${meHead(t("council.me.title"))}<p>${t("council.me.waiting")}</p><button class="btn ghost" data-go="council">${t("council.me.open")}</button></div>` : "";
  if (CV.links === null) return `<div class="card" id="me-council">${meHead(t("council.me.title"))}<p class="small" role="status">${t("council.me.loading")}</p></div>`;
  if (!CV.links.length && !pending()) return "";
  return `<div class="card" id="me-council">${meHead(t("council.me.title"))}<p class="small">${t("council.me.intro")}</p>
    ${CV.links.length ? `<ul class="pgroups">${CV.links.map((l) => `<li><p>${t("council.me.linked_since", { org: esc(clip(l.org_name, 80)), date: esc(day(l.linked_at)) })}</p>
      <button class="btn ghost" data-act="cxstop" data-org="${esc(l.org_id)}" ${CV.busy ? "disabled" : ""}>${t("council.me.stop", { org: esc(clip(l.org_name, 80)) })}</button></li>`).join("")}</ul>` : ""}
    ${pending() ? `<p>${t("council.me.waiting")}</p><button class="btn ghost" data-go="council">${t("council.me.open")}</button>` : ""}
    <p class="small" id="cx-me-msg" role="status">${esc(CV.msg)}</p></div>`;
}
registerAction("cxstop", async (d) => {
  const l = (CV.links || []).find((x) => x.org_id === d.org); if (!l || CV.busy) return;
  const org = clip(l.org_name, 80);
  CV.busy = true; CV.msg = "";
  const r = await cRpc("council_unlink", { p_org: l.org_id, p_wording: t("council.me.stop_wording", { org }) });
  CV.busy = false;
  if (!r.ok) { CV.msg = errText(r.code); render(); return; }
  await loadLinks();
  toast(t("council.me.stopped", { org }));
  render();
  const h = $("#me-council h3"); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); }
});

/* ---------- Progress, while linked: stops done and test parts passed (one call per change) ---------- */
let sent = "", timer = null;
export function summary() {
  const T = S.test;
  return { p_stops: Math.max(0, Math.min(10, stopsDone())), p_parts: [[T.mc.passed, "theory"], [T.hz.passed, "hazards"], [T.rd.passed, "reading"]].filter((x) => x[0]).map((x) => x[1]) };
}
export async function pushNow() {
  clearTimeout(timer); timer = null;
  if (!signedIn() || !CV.links || !CV.links.length) return;
  const sum = summary(), key = JSON.stringify(sum) + (S.certOnline && S.certOnline.code ? "c" : "");
  if (key === sent) return;
  const r = await cRpc("council_progress", sum);
  if (r.ok) sent = key;
}

/* ---------- Placing the Me card, and progress after each render ---------- */
onAfterRender(() => {
  if (CV.links && CV.links.length && signedIn()) {
    const key = JSON.stringify(summary()) + (S.certOnline && S.certOnline.code ? "c" : "");
    if (key !== sent) { clearTimeout(timer); timer = setTimeout(pushNow, 1500); }
  }
  if (S.view !== "me" || $("#me-council")) return;
  if (CV.links === null && signedIn() && !CV.loading) loadLinks().then(() => { if (S.view === "me") render(); });
  const html = meCard(); if (!html) return;
  const v = $("#view"); if (!v) return;
  const after = $("#me-p2") || $("#me-partners");
  if (after) after.insertAdjacentHTML("afterend", html);
  else { const before = $("#acct") || v.querySelector(".note"); if (before) before.insertAdjacentHTML("beforebegin", html); else v.insertAdjacentHTML("beforeend", html); }
}, 610);

onBoot(() => {
  if (!cloudOn() || !window.TRCloud || !TRCloud.onChange) return;
  TRCloud.onChange((u) => {
    CV.links = null; CV.msg = ""; sent = "";
    if (u) loadLinks().then(() => { if (S.view === "me" || S.view === "council") render(); pushNow(); });
  });
  /* This module loads after the first screen (main.js { after: true }), so the start-up sign-in may have been announced
     before it was listening. */
  if (signedIn()) loadLinks().then(() => { if (S.view === "me" || S.view === "council") render(); pushNow(); });
});
