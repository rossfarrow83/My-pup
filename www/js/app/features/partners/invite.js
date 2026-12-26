/* Partner invites in the app (the partnerPortal flag; staff use www/partners/).
   A rescue, breeder, breed club or council sends a link: #partner=CODE. The person sees who invited them
   ("Invited by Happy Paws Rescue", with the partner's colour, logo and welcome), joins that partner's group once
   signed in, and then chooses whether to share their progress. Sharing is off until they say yes, shows exactly
   what is shared, and can be stopped at any time from Me.

   What is shared (features/partners/progress.js): road stops done, test parts passed, certificate code. Never
   answers, the diary, household names or where the person lives.

   Store builds: nothing here sells or unlocks anything, and there is no box to type a code. Any access a partner
   pays for is redeemed on the website and reaches the app through the account (www/partners/billing.js,
   docs/partner-guide.md). Keep it that way: see the store launch plan, section 2.3.

   With the flag off, nothing here shows and #partner= links are ignored, except that someone who already joined a
   group (S.partner.joined) still sees the Me card, so they can always stop sharing. */
import { addStrings } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { formatDate, t } from "../../core/i18n.js";
import { onAfterRender, onBoot, registerAction, registerLinkRoute, registerMeCard, registerView } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, esc, meHead, toast } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { cloudOn } from "../account.js";
import { str } from "../local.js";
import { pushNow, resetSent } from "./progress.js";
registerMeCard("me-partners", "community");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

export const partnersOn = () => flag("partnerPortal") === true;
const signedIn = () => cloudOn() && !!TRCloud.user();
const PARTNER_TYPES = ["rescue", "breeder", "club", "council"];

/* Runtime state, not saved: the invite as the server describes it, and the groups this account has joined. */
export const PV = { info: undefined, infoBusy: false, msg: "", busy: false, cohorts: null, loading: false };
const afterChoice = () => go(S.onboard.done ? "road" : "intro");

addStrings("partners");

/* ---------- Branding ---------- */

/* Only a colour dark enough for white text (4.5:1); otherwise the brand green. */
export function brandColour(c) {
  return typeof c === "string" && window.TRCloud && TRCloud.partnerColourOk && TRCloud.partnerColourOk(c) ? c.toUpperCase() : "#1B7A4B";
}
/* A logo is shown only when Pawprentice hosts it (this site, or this project's Supabase storage). Loading it from the
   partner's own website would tell them, through their server's logs, when someone opened their link, which the
   dashboard deliberately does not show. Other logos fall back to the organisation's initials. */
export function trustedLogo(u) {
  if (typeof u !== "string" || u.length > 300) return false;
  try {
    const url = new URL(u, location.href), cfg = window.TR_CONFIG || {};
    if (url.origin === location.origin) return true;
    const store = cfg.supabaseUrl ? String(cfg.supabaseUrl).replace(/\/+$/, "") + "/storage/v1/object/public/" : "";
    return url.protocol === "https:" && !!store && url.href.startsWith(store);
  } catch (e) { return false; }
}
const initials = (name) => String(name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
export function cleanOrg(o) {
  if (!o || !o.name) return null;
  return { name: str(o.name, 80), type: PARTNER_TYPES.includes(o.type) ? o.type : "", logo_url: typeof o.logo_url === "string" ? o.logo_url : "", colour: o.colour || "", welcome: str(o.welcome || "", 280) };
}
/* The band shown on the welcome screen, the first run and in Me: "Invited by <name>". */
export function bandHtml(org, small) {
  const o = cleanOrg(org); if (!o) return "";
  const logo = trustedLogo(o.logo_url) ? `<img class="plogo" src="${esc(o.logo_url)}" alt="" width="44" height="44" referrerpolicy="no-referrer" loading="lazy">` : `<span class="plogo pinit" aria-hidden="true">${esc(initials(o.name))}</span>`;
  return `<div class="pband${small ? " small" : ""}" style="--pc:${brandColour(o.colour)}">${logo}<p><span>${t("partners.invited_by")}</span> <b>${esc(o.name)}</b></p></div>`;
}

/* ---------- The link: #partner=CODE ---------- */

const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32);
export function openInvite(code) {
  const c = normCode(code);
  const same = S.partner && S.partner.code === c;
  S.partner = Object.assign({}, same ? S.partner : {}, { code: c });
  if (!same) { S.partner.joined = false; S.partner.asked = false; S.partner.started = false; }
  PV.info = undefined; PV.msg = "";
  S.view = "partner";
  try { history.replaceState(null, "", "#partner"); } catch (e) { /* ignore */ }
  save();
  track("partner_invite_opened");
  loadInfo();
}
export async function loadInfo() {
  if (!S.partner || !S.partner.code) { PV.info = null; return; }
  if (!cloudOn()) { PV.info = { ok: true, valid: false, reason: "accounts_off", org: null }; if (S.view === "partner") render(); return; }
  PV.infoBusy = true;
  const r = await TRCloud.partnerInviteInfo(S.partner.code);
  PV.infoBusy = false;
  PV.info = r.ok ? r : { ok: true, valid: false, reason: ["offline", "network", "server"].includes(r.error.code) ? r.error.code : "invite_invalid", org: null };
  if (r.ok && r.valid && r.org) { S.partner.org = cleanOrg(r.org); save(); }
  if (S.view === "partner") render();
}
const reasonText = (reason) => (reason === "accounts_off" ? t("partners.accounts_off") : t("cloud.error." + reason));

export function vPartner() {
  const P = S.partner, info = PV.info;
  if (!P || !P.code) return `<h1>${t("partners.invite")}</h1><p class="lede">${t("partners.no_invite")}</p><button class="btn" data-go="road">${t("partners.go_to_the_road")}</button>`;
  if (info === undefined && !PV.infoBusy) Promise.resolve().then(loadInfo);   /* e.g. the app reopened on this screen */
  if (info === undefined) return `<h1>${t("partners.invite")}</h1><p class="lede" role="status">${t("partners.opening")}</p>`;
  if (!info || !info.valid) {
    return `<h1>${t("partners.invite")}</h1><div class="alert" role="alert">${esc(reasonText(info ? info.reason : "invite_invalid"))}</div>
      <p>${t("partners.you_can_still_do_the_course")}</p><button class="btn" data-act="pstart" data-solo="1">${t("partners.start_the_course")}</button>`;
  }
  const o = cleanOrg(info.org), breeder = o.type === "breeder" || o.type === "club";
  return `<h1>${t("partners.welcome")}</h1>${bandHtml(o)}
    ${o.welcome ? `<figure class="card pmsg"><figcaption class="small">${t("partners.a_message_from", { name: esc(o.name) })}</figcaption><blockquote>${esc(o.welcome)}</blockquote></figure>` : ""}
    <div class="card"><h3>${t("partners.what_this_means")}</h3>
      <p>${t("partners.separate_service", { name: esc(o.name) })}</p>
      <p>${t("partners.you_choose", { name: esc(o.name) })}</p>
      ${breeder ? `<p class="note">${t("partners.breeder_note")}</p>` : ""}
      ${cloudOn() && !TRCloud.user() ? `<p class="small">${t("partners.sign_in_later", { name: esc(o.name) })}</p>` : ""}</div>
    ${PV.msg ? `<p class="alert" role="alert">${esc(PV.msg)}</p>` : ""}
    <button class="btn" data-act="pstart" ${PV.busy ? "disabled" : ""}>${t("partners.start_the_course")}</button>`;
}

/* Joins the partner's group, once the person has pressed Start and is signed in. */
export async function joinPending() {
  const P = S.partner;
  if (!P || !P.code || P.joined || !P.started || !signedIn() || PV.busy) return null;
  PV.busy = true;
  try {
    const r = await TRCloud.joinPartnerCohort(P.code);
    if (!r.ok) { PV.msg = r.error.message; return r; }
    Object.assign(P, { joined: true, org_id: r.org_id, org: cleanOrg(r.org) || P.org });
    PV.msg = ""; save(); track("partner_joined");
    await loadCohorts();
    return r;
  } finally { PV.busy = false; }
}

registerAction("pstart", async (d) => {
  const P = S.partner;
  if (P && !d.solo) { P.started = true; save(); }
  if (P && !d.solo && signedIn()) {
    const r = await joinPending();
    if (r && r.ok) { go(r.sharing ? "road" : "partnershare"); return; }
    if (r && !r.ok) { render(); return; }
  }
  go(S.onboard.done ? "road" : "intro");
});

/* ---------- Choosing to share ---------- */

/* The sharing screen's wording, as HTML and as the plain text recorded with the person's choice. One source, so
   what is stored is exactly what was shown. */
export function shareWording(name) {
  const n = { name };
  const see = [t("partners.see_stops"), t("partners.see_test"), t("partners.see_certificate")];
  const never = [t("partners.never_answers"), t("partners.never_diary"), t("partners.never_household"), t("partners.never_location")];
  const parts = { title: t("partners.share_title", n), intro: t("partners.share_intro", n), seeLabel: t("partners.they_will_see", n), see, neverLabel: t("partners.they_will_never_see"), never, after: t("partners.share_after", n), totals: t("partners.share_totals", n) };
  const text = [parts.title, parts.intro, parts.seeLabel, ...see.map((x) => "- " + x), parts.neverLabel, ...never.map((x) => "- " + x), parts.after, parts.totals].join("\n");
  return { parts, text };
}
export function vPartnerShare() {
  const P = S.partner, o = P && (P.org || {}), name = (o && o.name) || "";
  if (!P || !P.joined || !P.org_id) return `<h1>${t("partners.invite")}</h1><p class="lede">${t("partners.no_invite")}</p><button class="btn" data-go="me" data-me="me-partners">${t("partners.go_to_me")}</button>`;
  const w = shareWording(name).parts, cur = currentCohort();
  return `${bandHtml(o, true)}<h1 id="pshare-h">${esc(w.title)}</h1><p class="lede">${esc(w.intro)}</p>
    <div class="card" id="pshare-what"><h3>${esc(w.seeLabel)}</h3><ul class="pdo">${w.see.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
      <h3>${esc(w.neverLabel)}</h3><ul class="pdont">${w.never.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
      <p>${esc(w.after)}</p><p class="small">${esc(w.totals)}</p></div>
    ${PV.msg ? `<p class="alert" role="alert">${esc(PV.msg)}</p>` : ""}
    ${cur && cur.sharing ? `<p class="ok">${t("partners.sharing_now", { name: esc(name) })}</p><button class="btn ghost" data-act="punshare" data-org="${esc(P.org_id)}">${t("partners.stop_sharing")}</button>`
      : `<button class="btn" data-act="pshare" ${PV.busy ? "disabled" : ""}>${t("partners.share_my_progress")}</button><button class="btn ghost" data-act="pnotnow">${t("partners.not_now")}</button>`}`;
}
const currentCohort = () => (PV.cohorts || []).find((c) => S.partner && c.org_id === S.partner.org_id) || null;

registerAction("pshare", async () => {
  const P = S.partner; if (!P || !P.org_id || PV.busy || !signedIn()) return;
  PV.busy = true; PV.msg = "";
  try {
    const r = await TRCloud.setPartnerSharing(P.org_id, true, shareWording((P.org || {}).name || "").text);
    if (!r.ok) { PV.msg = r.error.message; render(); return; }
    P.asked = true; save(); track("partner_sharing", { on: true });
    await loadCohorts(); resetSent(); await pushNow();
    toast(t("partners.sharing_started", { name: (P.org || {}).name || "" }));
    afterChoice();
  } finally { PV.busy = false; }
});
registerAction("pnotnow", () => { if (S.partner) { S.partner.asked = true; save(); } track("partner_sharing", { on: false }); afterChoice(); });

/* Stopping is one tap, from Me or the sharing screen. Anything shared is deleted by the database at once. */
registerAction("punshare", async (d) => {
  const c = (PV.cohorts || []).find((x) => x.org_id === d.org) || null, name = c ? c.org.name : ((S.partner && S.partner.org) || {}).name || "";
  if (!d.org || PV.busy || !signedIn()) return;
  PV.busy = true;
  try {
    const r = await TRCloud.setPartnerSharing(d.org, false, t("partners.stop_wording", { name }));
    PV.msg = r.ok ? "" : r.error.message;
    if (r.ok) { track("partner_sharing", { on: false }); await loadCohorts(); toast(t("partners.sharing_stopped", { name })); }
    render();
  } finally { PV.busy = false; }
});
registerAction("pleave", async (d) => {
  const c = (PV.cohorts || []).find((x) => x.org_id === d.org); if (!c || PV.busy || !signedIn()) return;
  if (typeof window.confirm === "function" && !window.confirm(t("partners.leave_confirm", { name: c.org.name }))) return;
  PV.busy = true;
  try {
    const r = await TRCloud.leavePartnerCohort(c.org_id, t("partners.leave_wording", { name: c.org.name }));
    PV.msg = r.ok ? "" : r.error.message;
    if (r.ok) { if (S.partner && S.partner.org_id === c.org_id) S.partner = null; save(); await loadCohorts(); }
    render();
  } finally { PV.busy = false; }
});
registerAction("pchoose", (d) => {
  const c = (PV.cohorts || []).find((x) => x.org_id === d.org); if (!c) return;
  S.partner = Object.assign({}, S.partner && S.partner.org_id === c.org_id ? S.partner : { code: "" }, { org_id: c.org_id, org: cleanOrg(c.org), joined: true, started: true });
  save(); go("partnershare");
});

/* ---------- Me: the groups you joined ---------- */

export async function loadCohorts() {
  if (!signedIn()) { PV.cohorts = null; return; }
  PV.loading = true;
  const r = await TRCloud.myPartnerCohorts();
  PV.loading = false;
  PV.cohorts = r.ok ? r.cohorts : PV.cohorts;
  if (!r.ok) PV.msg = r.error.message;
}
const meCardShown = () => partnersOn() ? !!(S.partner || (PV.cohorts && PV.cohorts.length)) : !!(S.partner && S.partner.joined);
export function partnerMeCard() {
  if (!meCardShown()) return "";
  const P = S.partner, list = PV.cohorts || [];
  let body = "";
  if (!cloudOn()) body = `<p class="small">${t("partners.accounts_off")}</p>`;
  else if (!TRCloud.user()) body = P && P.org ? `<p>${t("partners.sign_in_to_join", { name: esc(P.org.name) })}</p>` : `<p class="small">${t("partners.sign_in_to_see")}</p>`;
  else if (PV.cohorts === null) body = `<p class="small" role="status">${t("partners.loading")}</p>`;
  else if (!list.length) body = `<p class="small">${P && P.org && !P.joined ? t("partners.not_joined_yet", { name: esc(P.org.name) }) : t("partners.no_groups")}</p>${P && P.org && !P.joined && P.code ? `<button class="btn" data-act="pjoin">${t("partners.join_group", { name: esc(P.org.name) })}</button>` : ""}`;
  else body = `<ul class="pgroups">${list.map((c) => `<li>${bandHtml(c.org, true)}
      <p class="small">${c.sharing ? t("partners.sharing_since", { date: c.sharing_since ? formatDate(Date.parse(c.sharing_since), { day: "numeric", month: "long", year: "numeric" }) : "" }) : t("partners.not_sharing")}</p>
      <div class="acts">${c.sharing ? `<button class="btn ghost" data-act="punshare" data-org="${esc(c.org_id)}">${t("partners.stop_sharing")}</button>` : partnersOn() ? `<button class="btn ghost" data-act="pchoose" data-org="${esc(c.org_id)}">${t("partners.choose_what_to_share")}</button>` : ""}
      <button class="linkbtn" data-act="pleave" data-org="${esc(c.org_id)}">${t("partners.leave_group")}</button></div></li>`).join("")}</ul>`;
  return `<div class="card" id="me-partners">${meHead(t("partners.organisations"))}<p class="small">${t("partners.me_intro")}</p>${body}${PV.msg ? `<p class="small" role="status">${esc(PV.msg)}</p>` : ""}</div>`;
}
registerAction("pjoin", async () => {
  if (!S.partner) return; S.partner.started = true; save();
  const r = await joinPending();
  if (r && r.ok && !r.sharing) return go("partnershare");
  render();
});

/* The Me tab has no slot for other features' cards, so the card goes in after the Me view is drawn, just above the
   account card. The same for the "Invited by" band on the first run. */
onAfterRender(() => {
  if (S.view === "me") {
    const html = partnerMeCard(); if (!html) return;
    const v = $("#view"), before = $("#acct") || v.querySelector(".note");
    if (before) before.insertAdjacentHTML("beforebegin", html); else v.insertAdjacentHTML("beforeend", html);
  } else if (S.view === "intro" && partnersOn() && S.partner && S.partner.org) {
    const w = $("#view .intro-wrap"); if (w && !w.querySelector(".pband")) w.insertAdjacentHTML("afterbegin", bandHtml(S.partner.org, true));
  }
});

/* ---------- Start-up ---------- */
onBoot(() => {
  if (!cloudOn()) return;
  TRCloud.onChange((u) => {
    if (!u) { PV.cohorts = null; return; }
    if (!partnersOn() && !(S.partner && S.partner.joined)) return;   /* flag off: only for people who already joined a group */
    joinPending().then((r) => {
      /* Just joined after signing in: ask about sharing straight away (once). */
      if (r && r.ok && !r.sharing && partnersOn() && S.partner && !S.partner.asked) return go("partnershare");
      return loadCohorts().then(() => { if (["me", "partnershare", "partner"].includes(S.view)) render(); });
    });
  });
});

if (partnersOn()) {
  registerLinkRoute("partner", openInvite);
  registerView("partner", vPartner, { tab: "me" });
  registerView("partnershare", vPartnerShare, { tab: "me" });
}
