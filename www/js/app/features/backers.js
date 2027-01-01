/* Kickstarter backer rewards in the app (the backers flag; supabase/migrations/0019_backers.sql, docs/backers.md).

   A backer gets a single-use code by email after the campaign. They redeem it here, signed in: "Redeem a backer code"
   in Me and on the paywall, or a link #redeem=CODE (the code is filled in; they press Redeem). The database checks the
   code and grants the reward (backer_redeem, security definer): a Learner or Household pass through the usual
   entitlements, or a year's partner licence on a rescue or breeder they own. Nothing is granted here.

   Founding tiers (Founding household, the founding licence, Sponsor a rescue) also get:
     - the founding-backer badge (on the badge shelf, in Me and on the share card);
     - a name in the credits (Credits screen, and supporters.html): optional, and shown only after an admin approves it;
     - a vote on what we build next (admins set the options; one vote per founding backer code).

   Signed out, or with accounts off, the screens say that codes work once accounts are on and you are signed in.
   Store builds: no box to type a code (the same rule as partner codes, invite.js): backers redeem on the website and
   the pass reaches the app through their account.

   With the flag off, nothing here shows, #redeem= links are ignored, and nothing is fetched.

   The referrals flag (features/referrals/, 0033_referrals.sql, docs/referrals.md) reuses the redeem screen for gift codes
   and partner codes: with it on, this module loads even with the backers flag off, but then registers only the redeem
   screen and the #redeem= route (no badge, credits, vote or backer card), titled "Redeem a code". The database tells the
   kinds apart (backer_redeem, wrapped in 0033): { ok, kind: "gift" | "partner", pass, message? }. */
import { BRAND } from "../core/brand.js";
import { addStrings } from "../core/content.js";
import { flag } from "../core/flags.js";
import { formatDate, plainJson, t } from "../core/i18n.js";
import { onAfterRender, onBoot, onInput, registerAction, registerBadge, registerLinkRoute, registerMeCard, registerView } from "../core/registry.js";
import { render, setHash } from "../core/router.js";
import { S, save } from "../core/state.js";
import { $, esc, meHead, toast } from "../core/ui.js";
import { track } from "../core/util.js";
import { cloudOn } from "./account.js";
import { badgeCheck } from "./badges.js";
/* Namespace imports, so the app still loads when the payments code is taken out (tests/payments.js). */
import * as paywall from "./payments/paywall.js";
import * as store from "./payments/store.js";
const storeBuild = () => !!store.storeBuild?.();
import { SHARE_DRAW } from "./screens-ext.js";
registerMeCard("backer-me", "community");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

export const backersOn = () => flag("backers") === true;
/* Gift and partner codes (referrals flag): the redeem screen is for any code. */
const anyCodes = () => flag("referrals") === true;
const redeemOn = () => backersOn() || anyCodes();
const signedIn = () => cloudOn() && !!TRCloud.user();

/* The tiers, by the ids in www/data/backers.json and backer_tiers (0019). The words are in strings-backers.json. */
export const BACKER_TIERS = ["thank-you", "early-learner", "learner", "early-household", "household", "founding-household", "founding-licence", "sponsor-rescue"];
const tierName = (id) => (BACKER_TIERS.includes(id) ? t("backers.tier." + id) : "");

/* Runtime state, not saved. status: null (not loaded) or { founding, backers: [...] } from backer_status. */
export const BK = { code: "", msg: "", ok: "", busy: false, orgs: null, status: null, polls: null, credits: undefined, creditsMsg: "", choice: {} };
const STASH = "trialrun.backer.code";   // the code from a #redeem= link, kept for this tab while someone signs in

addStrings("backers");

/* ---------- Talking to Supabase (REST, like the admin console: www/js/admin/api.js) ---------- */
const ERRORS = ["code_invalid", "code_used", "too_many_attempts", "needs_org", "org_not_allowed", "not_signed_in", "session_expired", "contact_details",
  "invalid_input", "not_found", "not_allowed", "not_backer", "poll_closed", "already_voted", "offline", "network", "disabled", "unknown",
  "own_gift", "code_expired", "code_used_up"];
const errText = (code) => t("backers.error." + (ERRORS.includes(code) ? code : "unknown"));
function base() {
  const c = window.TR_CONFIG || {}, url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "";
  return /^https?:\/\/[^\s/]+(:\d+)?$/.test(url) && c.supabaseAnonKey ? { url, key: c.supabaseAnonKey } : null;
}
/* path: "/rest/v1/...". body: undefined for GET. auth: send the signed-in person's token (otherwise the public key). */
export async function bkFetch(path, body, auth = true) {
  const b = base();
  if (!b) return { ok: false, code: "disabled" };
  if (navigator.onLine === false) return { ok: false, code: "offline" };
  const headers = { apikey: b.key, Accept: "application/json", Authorization: "Bearer " + b.key };
  if (auth) {
    let r = null; try { r = await TRCloud.accessToken(); } catch (e) { r = null; }
    if (!r || !r.ok) return { ok: false, code: "not_signed_in" };
    headers.Authorization = "Bearer " + r.token;
  }
  const opts = { headers, credentials: "omit", cache: "no-store" };
  if (body !== undefined) Object.assign(opts, { method: "POST", body: plainJson(body) }, { headers: Object.assign(headers, { "Content-Type": "application/json" }) });
  let res;
  try { res = await fetch(b.url + path, opts); } catch (e) { return { ok: false, code: "network" }; }
  let data = null;
  try { const text = await res.text(); data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (!res.ok) {
    const m = data && typeof data.message === "string" ? data.message.trim() : "";
    return { ok: false, code: ERRORS.includes(m) ? m : res.status === 401 ? "session_expired" : "unknown" };
  }
  return { ok: true, data };
}
const rpc = (name, args) => bkFetch("/rest/v1/rpc/" + name, args || {});

/* ---------- Status: which codes this account redeemed ---------- */
export const founding = () => !!(BK.status && BK.status.founding);
export async function loadStatus() {
  if (!backersOn() || !signedIn()) { BK.status = null; return; }
  const r = await rpc("backer_status");
  if (!r.ok) return;
  BK.status = { founding: !!(r.data && r.data.founding), backers: (r.data && Array.isArray(r.data.backers) ? r.data.backers : []) };
  if (badgeCheck(false)) save();
}

/* ---------- The founding-backer badge ---------- */
registerBadge("founder", {
  ok: () => backersOn() && founding(),
  shown: () => backersOn() && (founding() || !!S.badges.founder),
  title: () => t("backers.badge_title"),
  description: () => t("backers.badge_description")
});
export function rosetteSvg(size = 40) {
  return `<svg class="bk-rosette" viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true"><path d="M14 30 L8 46 L16 42 L20 48 L24 34 Z M34 30 L40 46 L32 42 L28 48 L24 34 Z" fill="#B8901C"/><circle cx="24" cy="20" r="17" fill="#F5DC7A" stroke="#B8901C" stroke-width="3"/><path d="M24 9 L27 17 L35 17 L28.5 22 L31 30 L24 25 L17 30 L19.5 22 L13 17 L21 17 Z" fill="#5C4600"/></svg>`;
}
/* The share card (features/share.js): a rosette in the top right corner for founding backers. */
SHARE_DRAW.push((g, W) => {
  if (!backersOn() || !S.badges.founder) return;
  const x = W - 150, y = 120;
  g.save();
  g.fillStyle = "#B8901C";
  g.beginPath(); g.moveTo(x - 34, y + 40); g.lineTo(x - 58, y + 110); g.lineTo(x - 26, y + 96); g.lineTo(x - 10, y + 122); g.lineTo(x, y + 60); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(x + 34, y + 40); g.lineTo(x + 58, y + 110); g.lineTo(x + 26, y + 96); g.lineTo(x + 10, y + 122); g.lineTo(x, y + 60); g.closePath(); g.fill();
  g.beginPath(); g.arc(x, y, 66, 0, Math.PI * 2); g.fillStyle = "#F5DC7A"; g.fill(); g.lineWidth = 8; g.strokeStyle = "#B8901C"; g.stroke();
  g.fillStyle = "#5C4600"; g.beginPath();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 18 : 42, a = -Math.PI / 2 + (i * Math.PI) / 5; g.lineTo(x + r * Math.cos(a), y + r * Math.sin(a)); }
  g.closePath(); g.fill();
  g.font = "700 28px 'Atkinson Hyperlegible', system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "alphabetic"; g.fillStyle = BRAND.colours.light.ink;
  g.fillText(t("backers.founding_backer"), x - 10, y + 160);
  g.restore();
});

/* ---------- Redeem ---------- */
const tidy = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);
const grouped = (c) => tidy(c).replace(/(.{4})(?!$)/g, "$1-");
function stash(c) { try { if (c) sessionStorage.setItem(STASH, c); else sessionStorage.removeItem(STASH); } catch (e) { /* private mode */ } }
function stashed() { try { return sessionStorage.getItem(STASH) || ""; } catch (e) { return ""; } }

export function openRedeem(code) {
  BK.code = grouped(code); BK.msg = ""; BK.ok = ""; BK.orgs = null;
  stash(BK.code);
  S.view = "redeem";
  setHash("redeem");
  save();
}
function rewardLines(b) {
  const lines = [t("backers.gives." + b.tier)];
  if (b.org && b.org.name) lines.push(t("backers.licence_on", { name: esc(b.org.name) }));
  return lines;
}
function myRewardsHtml() {
  const list = (BK.status && BK.status.backers) || [];
  if (!list.length) return "";
  return `<div class="card" id="bk-mine"><h3>${t("backers.your_rewards")}</h3>${list.map((b) => {
    const named = !!b.group;
    const st = b.credit_status || "none";
    return `<div class="bk-reward"><p><b>${esc(tierName(b.tier))}</b></p><ul class="small">${rewardLines(b).map((l) => `<li>${l}</li>`).join("")}</ul>
      ${named ? `<p class="small">${t("backers.name_intro")}</p>
        <label for="bk-name-${esc(b.id)}">${t("backers.name_label")}</label><input type="text" id="bk-name-${esc(b.id)}" maxlength="60" autocomplete="off" value="${esc(b.credit_name || "")}">
        ${b.takes_rescue ? `<label for="bk-rescue-${esc(b.id)}">${t("backers.rescue_label")}</label><input type="text" id="bk-rescue-${esc(b.id)}" maxlength="80" autocomplete="off" value="${esc(b.rescue_name || "")}">` : ""}
        <p class="small"><span class="chip ${st === "approved" ? "good" : st === "rejected" ? "warn" : ""}">${t("backers.name_status." + st)}</span></p>
        <button class="btn ghost" data-act="bkcredit" data-id="${esc(b.id)}" ${BK.busy ? "disabled" : ""}>${t("backers.save_name")}</button>` : ""}</div>`;
  }).join("")}<p class="small" role="status" aria-live="polite" id="bk-credit-msg">${esc(BK.creditsMsg)}</p></div>`;
}
export function vRedeem() {
  const back = `<button class="btn ghost" data-go="me" data-me="backer-me" style="align-self:flex-start">${t("backers.back")}</button>`;
  const head = anyCodes() ? `${back}<h1>${t("backers.redeem_any_heading")}</h1><p class="lede">${t("backers.redeem_any_lede")}</p>`
    : `${back}<h1>${t("backers.redeem_heading")}</h1><p class="lede">${t("backers.redeem_lede")}</p>`;
  if (storeBuild()) return `${head}<div class="card"><p>${anyCodes() ? t("backers.store_build_any") : t("backers.store_build")}</p></div>`;
  if (!cloudOn()) return `${head}<div class="card" id="bk-off"><h3>${t("backers.accounts_off_heading")}</h3><p>${t("backers.accounts_off")}</p>${BK.code ? `<p class="small">${t("backers.keep_your_code", { code: esc(BK.code) })}</p>` : ""}</div>`;
  if (!TRCloud.user()) return `${head}<div class="card" id="bk-signin"><h3>${t("backers.sign_in_heading")}</h3><p>${t("backers.sign_in_first")}</p>${BK.code ? `<p class="small">${t("backers.code_kept", { code: esc(BK.code) })}</p>` : ""}<button class="btn" data-go="me">${t("backers.go_sign_in")}</button></div>`;
  const orgs = BK.orgs ? `<fieldset class="card" id="bk-orgs"><legend>${t("backers.choose_org")}</legend>${BK.orgs.map((o) => `<button class="btn ghost" data-act="bkredeem" data-org="${esc(o.id)}">${esc(o.name)}</button>`).join("")}</fieldset>` : "";
  return `${head}
    <div class="card" id="bk-form"><label for="bk-code">${anyCodes() ? t("backers.code_any_label") : t("backers.code_label")}</label>
      <input type="text" id="bk-code" value="${esc(BK.code)}" maxlength="24" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX">
      <button class="btn" data-act="bkredeem" ${BK.busy ? "disabled" : ""}>${t("backers.redeem")}</button>
      <p class="small">${t("backers.code_where")}</p></div>
    ${orgs}
    ${BK.ok ? `<div class="ok" id="bk-ok" role="status"><p>${BK.ok}</p></div>` : ""}
    ${BK.msg ? `<div class="alert" id="bk-msg" role="alert"><p>${BK.msg}</p></div>` : ""}
    ${backersOn() ? myRewardsHtml() : ""}
    ${founding() ? `<div class="card"><button class="btn ghost" data-go="backervote">${t("backers.vote_link")}</button><button class="btn ghost" data-go="credits">${t("backers.credits_link")}</button></div>` : ""}`;
}
registerAction("bkredeem", async (d) => {
  if (BK.busy || !signedIn() || storeBuild()) return;
  const el = $("#bk-code"); if (el) BK.code = el.value;
  const code = tidy(BK.code);
  BK.msg = ""; BK.ok = "";
  if (code.length !== 16) { BK.msg = errText("code_invalid"); render(); return; }
  BK.busy = true; render();
  try {
    const r = await rpc("backer_redeem", { p_code: code, p_org: d.org || null });
    const x = r.ok ? r.data || {} : { ok: false, error: r.code };
    if (x.ok && (x.kind === "gift" || x.kind === "partner")) {
      /* A gift or partner code (0033): a pass on the account, and a gift's message from the buyer. */
      const pass = x.pass === "household" || x.pass === "learner" ? t("backers.pass." + x.pass) : "";
      BK.orgs = null; BK.code = ""; stash("");
      BK.ok = (x.already ? t("backers.already_yours") : (x.kind === "gift" ? t("backers.redeemed_gift", { pass: esc(pass) }) : t("backers.redeemed_partner", { pass: esc(pass) })))
        + (x.kind === "gift" && typeof x.message === "string" && x.message ? " " + t("backers.gift_message", { message: esc(x.message) }) : "");
      if (paywall.payOn?.()) await paywall.syncAccount?.();
    } else if (x.ok) {
      const b = x.backer || {};
      BK.orgs = null; BK.code = ""; stash("");
      BK.ok = (x.already ? t("backers.already_yours") : t("backers.redeemed", { tier: esc(tierName(b.tier)) })) + " " + rewardLines(b).join(" ");
      if (!x.already) track("backer_code_redeemed", { tier: BACKER_TIERS.includes(b.tier) ? b.tier : "" });
      await loadStatus();
      if (paywall.payOn?.() && b.pass) await paywall.syncAccount?.();
    } else if (x.error === "choose_org") {
      BK.orgs = Array.isArray(x.orgs) ? x.orgs.filter((o) => o && o.id && o.name) : [];
    } else if (x.error === "gift_not_yet") {
      BK.orgs = null;
      const d = Date.parse(x.opens_on || "");
      BK.msg = t("backers.gift_opens", { date: esc(isNaN(d) ? "" : formatDate(d, { day: "numeric", month: "long", year: "numeric" })) });
    } else {
      BK.orgs = null;
      BK.msg = errText(x.error) + (x.error === "needs_org" ? ` <a href="partners/">${t("backers.partner_portal")}</a>` : "");
    }
  } finally { BK.busy = false; }
  render();
  const f = $("#bk-ok") || $("#bk-msg") || $("#bk-orgs"); if (f) { f.tabIndex = -1; f.focus(); }
});
onInput("#bk-code", (el) => { BK.code = el.value.slice(0, 24); });
registerAction("bkcredit", async (d) => {
  if (BK.busy || !signedIn()) return;
  const n = $("#bk-name-" + d.id), r = $("#bk-rescue-" + d.id);
  BK.busy = true; BK.creditsMsg = "";
  try {
    const x = await rpc("backer_set_credit", { p_backer: d.id, p_name: n ? n.value.slice(0, 60) : "", p_rescue: r ? r.value.slice(0, 80) : null });
    BK.creditsMsg = x.ok ? (x.data === "none" ? t("backers.name_removed") : x.data === "approved" ? t("backers.name_status.approved") : t("backers.name_sent")) : errText(x.code);
    if (x.ok) await loadStatus();
  } finally { BK.busy = false; }
  render();
});

/* ---------- Credits: founding backers' names, once approved ---------- */
export async function loadCredits() {
  if (!base()) { BK.credits = null; return; }
  const r = await bkFetch("/rest/v1/backer_supporters?select=grp,name,rescue&grp=in.(founding,sponsor)&order=name.asc", undefined, false);
  BK.credits = r.ok && Array.isArray(r.data) ? r.data.filter((x) => x && typeof x.name === "string") : [];
  if (!r.ok) BK.creditsMsg = errText(r.code);
}
export function vCredits() {
  const back = `<button class="btn ghost" data-go="me" data-me="backer-me" style="align-self:flex-start">${t("backers.back")}</button>`;
  if (BK.credits === undefined) { Promise.resolve().then(loadCredits).then(() => { if (S.view === "credits") render(); }); }
  const list = BK.credits || [];
  const body = !base() || (BK.credits && !list.length) ? `<p id="bk-credits-none">${t("backers.credits_after")}</p>`
    : BK.credits === undefined ? `<p class="small" role="status">${t("backers.loading")}</p>`
    : `<ul class="bk-credits" id="bk-credits">${list.map((x) => `<li><b>${esc(x.name)}</b>${x.rescue ? ` <span class="small">${t("backers.sponsored", { rescue: esc(x.rescue) })}</span>` : ""}</li>`).join("")}</ul>`;
  return `${back}<h1>${t("backers.credits_heading")}</h1><p class="lede">${t("backers.credits_lede")}</p><div class="card">${body}</div>
    <p class="small"><a class="linkrow" href="supporters.html">${t("backers.supporters_page")}</a></p>`;
}

/* ---------- The founding backers' vote ---------- */
export async function loadPolls() {
  if (!signedIn()) { BK.polls = null; return; }
  const r = await rpc("backer_polls_for_me");
  BK.polls = r.ok && Array.isArray(r.data) ? r.data : [];
}
const pollResults = (p) => `<ul class="bk-results">${(p.results || []).map((o) => `<li${o.id === p.voted ? ' class="mine"' : ""}><span class="grow">${esc(o.label)}${o.id === p.voted ? ` <span class="small">${t("backers.your_vote")}</span>` : ""}</span><span class="bk-bar" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, +o.pct || 0))}%"></i></span><b>${t("backers.pct", { pct: Math.round(+o.pct || 0) })}</b></li>`).join("")}</ul>`;
export function vVote() {
  const back = `<button class="btn ghost" data-go="me" data-me="backer-me" style="align-self:flex-start">${t("backers.back")}</button>`;
  const head = `${back}<h1>${t("backers.vote_heading")}</h1><p class="lede">${t("backers.vote_lede")}</p>`;
  if (!signedIn()) return `${head}<div class="card"><p>${cloudOn() ? t("backers.sign_in_first") : t("backers.accounts_off")}</p></div>`;
  if (BK.polls === null) { Promise.resolve().then(loadPolls).then(() => { if (S.view === "backervote") render(); }); return `${head}<p class="small" role="status">${t("backers.loading")}</p>`; }
  if (!founding()) return `${head}<div class="card" id="bk-novote"><p>${t("backers.vote_founding_only")}</p></div>`;
  if (!BK.polls.length) return `${head}<div class="card" id="bk-nopoll"><p>${t("backers.no_polls")}</p></div>`;
  return head + BK.polls.map((p) => {
    const open = p.status === "open" && !p.voted;
    return `<div class="card bk-poll" data-poll="${esc(p.id)}"><h3>${esc(p.question)}</h3>
      ${open ? `<fieldset><legend class="sr">${esc(p.question)}</legend>${(p.options || []).map((o) => `<label class="check"><input type="radio" name="bk-poll-${esc(p.id)}" value="${esc(o.id)}" ${BK.choice[p.id] === o.id ? "checked" : ""}> ${esc(o.label)}</label>`).join("")}</fieldset>
        <button class="btn" data-act="bkvote" data-poll="${esc(p.id)}" ${BK.busy ? "disabled" : ""}>${t("backers.cast_vote")}</button>`
        : p.voted ? `<p class="small">${t("backers.thanks_for_voting")}</p>${pollResults(p)}` : `<p class="small">${t("backers.poll_closed")}</p>`}</div>`;
  }).join("") + `${BK.msg ? `<div class="alert" role="alert"><p>${BK.msg}</p></div>` : ""}`;
}
registerAction("bkvote", async (d) => {
  if (BK.busy || !signedIn()) return;
  const pick = document.querySelector(`input[name="bk-poll-${CSS.escape(d.poll)}"]:checked`);
  BK.msg = "";
  if (!pick) { BK.msg = t("backers.choose_option"); render(); return; }
  BK.choice[d.poll] = pick.value; BK.busy = true;
  try {
    const r = await rpc("backer_vote", { p_poll: d.poll, p_option: pick.value });
    if (r.ok) { track("backer_vote_cast"); toast(t("backers.thanks_for_voting")); } else BK.msg = errText(r.code);
    await loadPolls();
  } finally { BK.busy = false; }
  render();
});

/* ---------- Me: the backer card, under the badge shelf; and a link on the paywall ---------- */
export function backerMeCard() {
  const f = founding() || !!S.badges.founder;
  return `<div class="card" id="backer-me"><div class="row">${f ? rosetteSvg(40) : ""}<div class="grow">${meHead(t("backers.me_heading"))}
      <p class="small">${f ? t("backers.me_founding") : t("backers.me_intro")}</p></div></div>
    <button class="btn ghost" data-go="redeem">${t("backers.redeem_heading")}</button>
    <button class="btn ghost" data-go="credits">${t("backers.credits_link")}</button>
    ${founding() ? `<button class="btn ghost" data-go="backervote">${t("backers.vote_link")}</button>` : ""}</div>`;
}
onAfterRender(() => {
  if (!backersOn()) return;
  if (S.view === "me" && !$("#backer-me")) {
    const after = $("#badges"), v = $("#view");
    if (after) after.insertAdjacentHTML("afterend", backerMeCard()); else if (v) v.insertAdjacentHTML("beforeend", backerMeCard());
  }
  if (S.view === "paywall" && !storeBuild() && !$("#bk-pay")) {
    const m = $("#pay-msg");
    if (m) m.insertAdjacentHTML("afterend", `<p class="small" id="bk-pay">${t("backers.paywall_note")} <button class="linkish" data-go="redeem">${t("backers.redeem_heading")}</button></p>`);
  }
});

/* ---------- Start-up ---------- */
if (redeemOn()) {
  registerLinkRoute("redeem", openRedeem);
  registerView("redeem", vRedeem, { tab: "me" });
  onBoot(() => { if (!BK.code) BK.code = stashed(); });
}
if (backersOn()) {
  registerView("credits", vCredits, { tab: "me" });
  registerView("backervote", vVote, { tab: "me" });
  onBoot(() => {
    if (!cloudOn()) return;
    TRCloud.onChange((u) => {
      if (!u) { BK.status = null; BK.polls = null; return; }
      loadStatus().then(() => { if (["me", "redeem", "backervote"].includes(S.view)) render(); });
    });
    if (TRCloud.user()) loadStatus().then(() => { if (["me", "redeem", "backervote"].includes(S.view)) render(); });
  });
}
