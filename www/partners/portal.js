/* The partner portal: for rescues, rehoming centres, breeders, breed clubs and (later) councils.
   Desktop first, works on a phone. Behind the partnerPortal flag (www/config.js) and needs accounts (Supabase).

   What staff can do here
   - sign in with the same magic link as the app (TRCloud.signIn / verifyCode);
   - set up an organisation (pending until a Pawprentice admin verifies it in the Supabase dashboard), add branding,
     and invite colleagues (owner or staff);
   - invite people about to adopt or buy: a share link and QR code (the default, stores no email), or an email address
     if the person agreed to give it;
   - see who they invited, with progress only for people who chose to share it, download that as CSV, see totals,
     and check a certificate code;
   - see their plan and its limits (billing.js is a stub the payments branch fills in).

   Wording: content/en/strings-partners.json (portal.*), through the app's own i18n module. Data: www/js/cloud.js. */
import { BRAND, setBrand } from "../js/app/core/brand.js";
import { flag } from "../js/app/core/flags.js";
import { formatDate, setStrings, t } from "../js/app/core/i18n.js";
import { PLANS, billing, isStoreBuild, loadPlans, planById } from "./billing.js";

const $ = (s, el) => (el || document).querySelector(s);
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const JOIN_KEY = "trialrun.partners.join", ORG_KEY = "trialrun.partners.org";
const TYPES = ["rescue", "breeder", "club", "council"];
const TABS = ["people", "invite", "check", "org", "plan"];
const day = (iso) => (iso ? formatDate(Date.parse(iso), { day: "numeric", month: "short", year: "numeric" }) : "");
const store = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
const read = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };

/* Everything on screen comes from this, and render() draws it. */
export const ST = {
  phase: "loading", user: null, orgs: null, orgId: null, tab: "people", msg: "", msgKind: "", busy: false,
  email: "", sent: false, dash: null, members: null, activity: null, filter: { status: "all", q: "" }, open: null,
  invite: null, inviteMode: "link", staffLink: null, check: null, caps: null, plansLoaded: false
};
window.TRPortal = { ST };   /* for tests and the console */

/* Extensions: partners2.js (the partners2 flag, docs/partners2.md) adds tabs, their views, actions, forms, loaders and
   input handlers here. Empty with the flag off, so the portal is exactly as before. noLink(code): rows of the people
   table whose own link does not work (bulk codes). activity: more audit actions with labels (portal.activity.*). */
export const EXT = { tabs: [], views: {}, actions: {}, forms: {}, load: [], input: [], clear: [], noLink: () => false, activity: [], tabsFor: () => null, lockType: () => false };
/* council.js (the councilPortal flag, docs/council-portal.md): tabsFor(org) gives a council or examiner organisation its
   own list of tabs in place of the usual ones (null: the usual ones); lockType(org): its type cannot be changed here. */
const tabList = () => { const o = org(); return (o && EXT.tabsFor(o)) || TABS.concat(EXT.tabs); };
const fixTab = () => { const list = tabList(); if (!list.includes(ST.tab)) ST.tab = list[0]; };

const org = () => (ST.orgs || []).find((o) => o.id === ST.orgId) || null;
const isOwner = () => !!org() && org().my_role === "owner";
export const say = (msg, kind) => { ST.msg = msg || ""; ST.msgKind = kind || "info"; };
/* Shows a message without drawing the page again, so what someone typed in a form stays there. */
function flash(msg, kind) {
  say(msg, kind);
  const el = $("#pmsg"); if (!el) return render();
  el.hidden = !msg; el.className = kind === "bad" ? "alert" : "ok"; el.setAttribute("role", kind === "bad" ? "alert" : "status"); el.textContent = msg || "";
}

/* ---------- Status of an invited person ---------- */
/* Without sharing, the server says only "invited", "expired" or "revoked", whether or not the person opened the link. */
export function statusOf(p) {
  if (!p.shared) return p.status === "expired" || p.status === "revoked" ? p.status : "invited";
  if (p.certificate_code) return "certificate";
  if ((p.test_parts || []).length === 3) return "test_passed";
  if (p.stops_done > 0) return "stop";
  return "started";
}
const statusLabel = (p) => (statusOf(p) === "stop" ? t("portal.status.stop", { n: p.stops_done }) : t("portal.status." + statusOf(p)));
const partName = (x) => t("portal.part." + x);

/* ---------- CSV: only what people chose to share ---------- */
export const CSV_COLUMNS = ["reference", "sharing_since", "stops_done", "test_parts_passed", "certificate_code", "progress_updated"];
const cell = (v) => { let s = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
export function csvFor(people) {
  const rows = people.filter((p) => p.shared).map((p) => [p.reference, p.sharing_since || "", p.stops_done == null ? "" : p.stops_done, (p.test_parts || []).join(" "), p.certificate_code || "", p.progress_at || ""]);
  return { text: "﻿" + [CSV_COLUMNS].concat(rows).map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n", rows: rows.length };
}

/* ---------- Drawing ---------- */
function banner() {
  const o = org(); if (!o) return "";
  if (o.verification === "pending") return `<div class="pbanner" role="status" id="pending"><b>${t("portal.pending_title")}</b><p>${t("portal.pending_body", { name: esc(o.name) })}</p></div>`;
  if (o.verification === "rejected") return `<div class="pbanner bad" role="alert" id="rejected"><b>${t("portal.rejected_title")}</b><p>${t("portal.rejected_body")}</p>${o.verification_note ? `<p>${esc(o.verification_note)}</p>` : ""}</div>`;
  return "";
}
const msgHtml = () => (ST.msg ? `<p class="${ST.msgKind === "bad" ? "alert" : "ok"}" role="${ST.msgKind === "bad" ? "alert" : "status"}" id="pmsg">${esc(ST.msg)}</p>` : `<p id="pmsg" role="status" hidden></p>`);

function who() {
  const el = $("#who"); if (!el) return;
  if (!ST.user) { el.innerHTML = ""; return; }
  const many = (ST.orgs || []).length > 1;
  el.innerHTML = `${many ? `<label class="small" for="org-pick">${t("portal.organisation")}</label><select class="sel" id="org-pick">${ST.orgs.map((o) => `<option value="${esc(o.id)}" ${o.id === ST.orgId ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select>` : ""}
    <span class="small">${esc(ST.user.email || "")}</span><button class="btn ghost" data-act="signout">${t("portal.sign_out")}</button>`;
}

function vClosed() { return `<h1>${t("portal.title")}</h1><div class="card"><h2>${t("portal.closed_title")}</h2><p>${t("portal.closed_body")}</p></div>`; }
function vNoAccounts() { return `<h1>${t("portal.title")}</h1><div class="card"><h2>${t("portal.no_accounts_title")}</h2><p>${t("portal.no_accounts_body")}</p></div>`; }

function vSignIn() {
  const joining = !!read(JOIN_KEY);
  return `<h1>${t("portal.title")}</h1><p class="lede">${t("portal.intro")}</p>
    ${joining ? `<p class="ok">${t("portal.join_after_sign_in")}</p>` : ""}
    <div class="pgrid two"><form class="card" data-form="signin" novalidate><h2>${t("portal.sign_in")}</h2>
      ${ST.sent ? `<p>${t("portal.we_emailed", { email: `<b>${esc(ST.email)}</b>` })}</p>
        <label for="p-code">${t("portal.code_from_email")}</label><input type="text" id="p-code" inputmode="numeric" autocomplete="one-time-code" maxlength="10">
        <button class="btn" type="submit">${t("portal.sign_in_with_code")}</button><button class="btn ghost" type="button" data-act="again">${t("portal.different_email")}</button>`
      : `<label for="p-email">${t("portal.work_email")}</label><input type="email" id="p-email" autocomplete="email" maxlength="254" value="${esc(ST.email)}">
        <button class="btn" type="submit">${t("portal.email_me_a_link")}</button>`}
      ${msgHtml()}</form>
      <div class="card"><h2>${t("portal.what_you_can_do")}</h2><ul class="plist"><li>${t("portal.can_invite")}</li><li>${t("portal.can_track")}</li><li>${t("portal.can_check")}</li></ul>
        <p class="small">${t("portal.privacy_promise")}</p><p class="small"><a href="../privacy.html">${t("portal.privacy_link")}</a></p></div></div>`;
}

function vCreate() {
  return `<h1>${t("portal.set_up_title")}</h1><p class="lede">${t("portal.set_up_intro")}</p>
    <form class="card pform" data-form="create" novalidate>
      <div class="field"><label for="c-name">${t("portal.org_name")}</label><input type="text" id="c-name" maxlength="80" required></div>
      <div class="field"><label for="c-type">${t("portal.org_type")}</label><select class="sel" id="c-type">${TYPES.map((x) => `<option value="${x}">${t("portal.type." + x)}</option>`).join("")}</select></div>
      <div class="field"><label for="c-area">${t("portal.org_area")}</label><span class="hint">${t("portal.org_area_hint")}</span><input type="text" id="c-area" maxlength="60" required></div>
      <div class="field"><label for="c-web">${t("portal.org_website")}</label><input type="url" id="c-web" maxlength="200" placeholder="https://"></div>
      <div class="field"><label for="c-reg">${t("portal.org_reg")}</label><span class="hint">${t("portal.org_reg_hint")}</span><input type="text" id="c-reg" maxlength="40"></div>
      <div class="field"><label for="c-you">${t("portal.your_name")}</label><input type="text" id="c-you" maxlength="40" autocomplete="given-name"></div>
      <p class="small">${t("portal.set_up_checks")}</p>
      <button class="btn" type="submit" ${ST.busy ? "disabled" : ""}>${t("portal.create_org")}</button>${msgHtml()}</form>
    <p class="small">${t("portal.joining_colleague")}</p>`;
}

function tabsHtml() {
  return `<nav class="ptabs" aria-label="${t("portal.sections")}">${tabList().map((x) => `<button class="tab" data-tab="${x}" ${ST.tab === x ? 'aria-current="page"' : ""}>${t("portal.tab." + x)}</button>`).join("")}</nav>`;
}

function vPeople() {
  const d = ST.dash;
  if (!d) return `<p class="loading" role="status">${t("portal.loading")}</p>`;
  const c = d.counts, num = (n) => (n == null ? `<span title="${t("portal.fewer_than_5_why")}">${t("portal.fewer_than_5")}</span>` : n);
  const q = ST.filter.q.trim().toLowerCase(), f = ST.filter.status;
  const list = d.people.filter((p) => (f === "all" || (f === "shared" ? p.shared : statusOf(p) === f)) && (!q || String(p.reference).toLowerCase().includes(q)));
  const shared = d.people.filter((p) => p.shared).length;
  const row = (p) => {
    const s = statusOf(p), open = ST.open === p.code;
    const notShared = `<span class="muted" aria-label="${t("portal.not_shared")}">–</span>`;
    return `<tr class="${open ? "open" : ""}" data-code="${esc(p.code)}"><th scope="row">${esc(p.reference)}${p.email ? `<span class="small block">${esc(p.email)}</span>` : ""}</th>
      <td data-label="${t("portal.col.invited")}">${day(p.created_at)}</td>
      <td data-label="${t("portal.col.status")}"><span class="chip ${p.shared ? "good" : ""} st-${s}">${esc(statusLabel(p))}</span>${p.shared ? "" : `<span class="small block">${t("portal.progress_not_shared")}</span>`}</td>
      <td data-label="${t("portal.col.road")}">${p.shared ? t("portal.stops_of_10", { n: p.stops_done || 0 }) : notShared}</td>
      <td data-label="${t("portal.col.test")}">${p.shared ? ((p.test_parts || []).length ? p.test_parts.map(partName).join(", ") : t("portal.none_yet")) : notShared}</td>
      <td data-label="${t("portal.col.certificate")}">${p.shared && p.certificate_code ? `<code>${esc(p.certificate_code)}</code> <button class="linkbtn" data-act="checkcert" data-code="${esc(p.certificate_code)}">${t("portal.check")}</button>` : p.shared ? t("portal.none_yet") : notShared}</td>
      <td class="rowacts">${EXT.noLink(p.code) ? "" : `<button class="linkbtn" data-act="showlink" data-code="${esc(p.code)}" aria-expanded="${open}">${open ? t("portal.hide_link") : t("portal.show_link")}</button>`}${s === "invited" ? `<button class="linkbtn" data-act="revoke" data-code="${esc(p.code)}">${t("portal.cancel_link")}</button>` : ""}</td></tr>
      ${open ? `<tr class="detail"><td colspan="7">${linkCard(p.link, p.reference, p.expires_at)}</td></tr>` : ""}`;
  };
  return `<section class="tiles" aria-label="${t("portal.totals")}"><div class="tile"><b id="n-invites">${c.invites}</b><span>${t("portal.count_invites")}</span></div>
      <div class="tile"><b id="n-starts">${num(c.starts)}</b><span>${t("portal.count_starts")}</span></div><div class="tile"><b id="n-done">${num(c.completions)}</b><span>${t("portal.count_completions")}</span></div></section>
    <p class="small">${t("portal.totals_note")}</p>
    <div class="card"><div class="row wrap"><h2 class="grow">${t("portal.people")}</h2><button class="btn ghost" data-act="csv" ${shared ? "" : "disabled"}>${t("portal.download_csv")}</button></div>
      <p class="small">${t("portal.csv_note")}</p>
      <div class="filters"><label for="f-status">${t("portal.show")}</label><select class="sel" id="f-status">${["all", "shared", "invited", "started", "stop", "test_passed", "certificate", "expired", "revoked"].map((x) => `<option value="${x}" ${f === x ? "selected" : ""}>${t("portal.filter." + x)}</option>`).join("")}</select>
        <label for="f-q">${t("portal.search")}</label><input type="search" id="f-q" value="${esc(ST.filter.q)}" maxlength="60"></div>
      ${msgHtml()}
      ${d.people.length ? `<table class="ptable"><caption class="sr">${t("portal.people")}</caption><thead><tr><th scope="col">${t("portal.col.who")}</th><th scope="col">${t("portal.col.invited")}</th><th scope="col">${t("portal.col.status")}</th><th scope="col">${t("portal.col.road")}</th><th scope="col">${t("portal.col.test")}</th><th scope="col">${t("portal.col.certificate")}</th><th scope="col"><span class="sr">${t("portal.col.actions")}</span></th></tr></thead>
        <tbody id="people">${list.map(row).join("") || `<tr><td colspan="7">${t("portal.no_match")}</td></tr>`}</tbody></table>`
      : `<p>${t("portal.no_invites_yet")}</p><button class="btn" data-tab="invite">${t("portal.tab.invite")}</button>`}
      ${ST.check && ST.check.from === "people" ? checkResult() : ""}</div>`;
}

function linkCard(link, reference, expires) {
  let qr = ""; try { qr = window.TRQR ? TRQR.svg(link, 180) : ""; } catch (e) { qr = ""; }
  return `<div class="plink" id="plink"><div class="pqr" aria-label="${t("portal.qr_label", { name: esc(reference) })}" role="img">${qr}</div>
    <div class="grow stack"><label for="link-out">${t("portal.invite_link_for", { name: esc(reference) })}</label><input type="text" id="link-out" readonly value="${esc(link)}">
      <div class="acts"><button class="btn" data-act="copy" data-link="${esc(link)}">${t("portal.copy_link")}</button><button class="btn ghost" data-act="print">${t("portal.print_qr")}</button></div>
      <p class="small">${t("portal.link_expires", { date: day(expires) })}${org() && org().verification !== "verified" ? " " + t("portal.link_waits") : ""}</p></div></div>`;
}

function preview(o) {
  const ok = window.TRCloud.partnerColourOk(o.colour || ""), col = ok ? o.colour.toUpperCase() : "#1B7A4B";
  const initials = String(o.name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
  return `<div class="pprev" id="pprev"><p class="small">${t("portal.preview_label")}</p><div class="pband" style="--pc:${col}"><span class="plogo pinit" aria-hidden="true">${esc(initials)}</span><p><span>${t("portal.invited_by")}</span> <b>${esc(o.name)}</b></p></div>
    ${o.welcome ? `<blockquote class="pquote">${esc(o.welcome)}</blockquote>` : ""}</div>`;
}

function vInvite() {
  const o = org();
  if (ST.invite) return `<div class="card"><h2>${t("portal.invite_ready", { name: esc(ST.invite.reference) })}</h2>${linkCard(ST.invite.link, ST.invite.reference, ST.invite.expires_at)}
      <p class="small">${ST.invite.email ? t("portal.email_saved_note") : t("portal.no_email_note")}</p><button class="btn ghost" data-act="newinvite">${t("portal.make_another")}</button></div>`;
  const email = ST.inviteMode === "email";
  return `<div class="pgrid two"><form class="card pform" data-form="invite" novalidate><h2>${t("portal.invite_someone")}</h2><p class="small">${t("portal.invite_intro")}</p>
      <div class="field"><label for="i-ref">${t("portal.reference")}</label><span class="hint" id="i-ref-hint">${t("portal.reference_hint")}</span><input type="text" id="i-ref" maxlength="60" aria-describedby="i-ref-hint" required></div>
      <fieldset class="field"><legend>${t("portal.how_to_send")}</legend>
        <label class="choice"><input type="radio" name="i-mode" value="link" ${email ? "" : "checked"}> ${t("portal.send_link")}</label>
        <label class="choice"><input type="radio" name="i-mode" value="email" ${email ? "checked" : ""}> ${t("portal.send_email")}</label></fieldset>
      <div class="field" id="i-email-box" ${email ? "" : "hidden"}><label for="i-email">${t("portal.email")}</label><input type="email" id="i-email" maxlength="254" autocomplete="off">
        <label class="choice"><input type="checkbox" id="i-consent"> ${t("portal.email_consent")}</label><p class="small">${t("portal.email_use")}</p></div>
      <button class="btn" type="submit" ${ST.busy ? "disabled" : ""}>${t("portal.create_invite")}</button>${msgHtml()}</form>
    <div class="card"><h2>${t("portal.what_they_see")}</h2>${preview(o)}<p class="small">${t("portal.what_they_see_note")}</p></div></div>`;
}

function checkResult() {
  const c = ST.check; if (!c) return "";
  if (!c.ok) return `<p class="alert" role="alert" id="check-out">${esc(c.message)}</p>`;
  return c.valid ? `<div class="ok" role="status" id="check-out"><b>${t("portal.cert_valid", { code: esc(c.code) })}</b><p>${t("portal.cert_details", { initial: esc(c.first_initial || "?"), date: day(c.issued_at) })}</p></div>`
    : `<p class="alert" role="status" id="check-out">${t("portal.cert_invalid", { code: esc(c.code) })}</p>`;
}
function vCheck() {
  return `<form class="card pform narrow" data-form="check" novalidate><h2>${t("portal.check_title")}</h2><p class="small">${t("portal.check_intro")}</p>
      <div class="field"><label for="k-code">${t("portal.cert_code")}</label><input type="text" id="k-code" maxlength="64" autocapitalize="characters" spellcheck="false" value="${esc((ST.check && ST.check.code) || "")}"></div>
      <button class="btn" type="submit">${t("portal.check")}</button>${ST.check && ST.check.from === "check" ? checkResult() : ""}</form>
    <p class="small">${t("portal.check_note")}</p>`;
}

function vOrg() {
  const o = org(), own = isOwner(), dis = own ? "" : "disabled";
  const ratio = window.TRCloud.contrastWithWhite(o.colour || "");
  const members = ST.members || [], plan = planById(o.plan);
  return `<div class="pgrid two">
    <form class="card pform" data-form="details" novalidate><h2>${t("portal.details")}</h2>
      <p><span class="chip ${o.verification === "verified" ? "good" : o.verification === "rejected" ? "warn" : ""}" id="verif">${t("portal.verification." + o.verification)}</span></p>
      ${own ? "" : `<p class="small">${t("portal.owners_only")}</p>`}
      <div class="field"><label for="o-name">${t("portal.org_name")}</label><input type="text" id="o-name" maxlength="80" value="${esc(o.name)}" ${dis}></div>
      <div class="field"><label for="o-type">${t("portal.org_type")}</label><select class="sel" id="o-type" ${dis || (EXT.lockType(o) ? "disabled" : "")}>${TYPES.concat(TYPES.includes(o.type) ? [] : [o.type]).map((x) => `<option value="${x}" ${o.type === x ? "selected" : ""}>${t("portal.type." + x)}</option>`).join("")}</select></div>
      <div class="field"><label for="o-area">${t("portal.org_area")}</label><input type="text" id="o-area" maxlength="60" value="${esc(o.area)}" ${dis}></div>
      <div class="field"><label for="o-web">${t("portal.org_website")}</label><input type="url" id="o-web" maxlength="200" value="${esc(o.website || "")}" ${dis}></div>
      <div class="field"><label for="o-reg">${t("portal.org_reg")}</label><input type="text" id="o-reg" maxlength="40" value="${esc(o.reg_number || "")}" ${dis}></div>
      ${own ? `<p class="small">${t("portal.rename_note")}</p><button class="btn" type="submit">${t("portal.save")}</button>` : ""}</form>
    <form class="card pform" data-form="brand" novalidate><h2>${t("portal.branding")}</h2><p class="small">${t("portal.branding_intro")}</p>
      <div class="field"><label for="o-colour">${t("portal.colour")}</label><span class="hint">${t("portal.colour_hint")}</span>
        <div class="row"><input type="color" id="o-colour-pick" value="${esc(/^#[0-9a-f]{6}$/i.test(o.colour || "") ? o.colour : "#1B7A4B")}" aria-label="${t("portal.colour_picker")}" ${dis}><input type="text" id="o-colour" maxlength="7" value="${esc(o.colour || "")}" placeholder="#1B7A4B" ${dis}></div>
        <p class="small" id="contrast" aria-live="polite">${contrastText(ratio, o.colour)}</p></div>
      <div class="field"><label for="o-logo">${t("portal.logo")}</label><span class="hint">${t("portal.logo_hint")}</span><input type="url" id="o-logo" maxlength="300" value="${esc(o.logo_url || "")}" placeholder="https://" ${dis}></div>
      <div class="field"><label for="o-welcome">${t("portal.welcome")}</label><span class="hint">${t("portal.welcome_hint")}</span><textarea id="o-welcome" maxlength="280" rows="3" ${dis}>${esc(o.welcome || "")}</textarea></div>
      ${preview(o)}
      ${own ? `<button class="btn" type="submit">${t("portal.save_branding")}</button>` : ""}</form>
    </div>
    ${msgHtml()}
    <div class="card" id="colleagues"><div class="row wrap"><h2 class="grow">${t("portal.colleagues")}</h2>${plan ? `<span class="chip">${t("portal.seats_used", { n: members.length, max: plan.seats })}</span>` : ""}</div>
      <ul class="plist members">${members.map((m) => `<li><span class="grow">${esc(m.display_name || t("portal.no_name"))}${m.is_me ? " " + t("portal.you") : ""}</span><span class="chip">${t("portal.role." + m.role)}</span>
        ${m.is_me ? `<button class="linkbtn" data-act="leave" data-user="${esc(m.user_id)}">${t("portal.leave")}</button>` : own ? `<button class="linkbtn" data-act="remove" data-user="${esc(m.user_id)}">${t("portal.remove")}</button>` : ""}</li>`).join("")}</ul>
      ${own ? `<div class="row wrap"><label for="s-role">${t("portal.colleague_role")}</label><select class="sel short" id="s-role"><option value="staff">${t("portal.role.staff")}</option><option value="owner">${t("portal.role.owner")}</option></select><button class="btn ghost" data-act="staffinvite">${t("portal.invite_colleague")}</button></div>
        ${ST.staffLink ? `<label for="staff-link">${t("portal.colleague_link")}</label><input type="text" id="staff-link" readonly value="${esc(ST.staffLink.link)}"><p class="small">${t("portal.colleague_link_note", { date: day(ST.staffLink.expires_at) })}</p>` : ""}` : ""}</div>
    ${own && ST.activity ? `<div class="card"><h2>${t("portal.activity")}</h2><ul class="plist small">${ST.activity.slice(0, 20).map((a) => `<li><span class="grow">${esc(activityLabel(a))}</span><span>${day(a.created_at)}</span></li>`).join("") || `<li>${t("portal.none_yet")}</li>`}</ul></div>` : ""}`;
}
const ACTIVITY = ["org_created", "org_updated", "verification_changed", "plan_changed", "member_joined", "member_left", "owner_promoted", "colleague_link_created", "invite_created", "invite_revoked", "csv_exported"];
const activityLabel = (a) => (ACTIVITY.includes(a.action) || EXT.activity.includes(a.action) ? t("portal.activity." + a.action) : a.action);
function contrastText(ratio, colour) {
  if (!colour) return t("portal.contrast_default");
  if (!ratio) return t("portal.contrast_bad_format");
  return (ratio >= 4.5 ? t("portal.contrast_ok", { ratio: ratio.toFixed(1) }) : t("portal.contrast_low", { ratio: ratio.toFixed(1) }));
}

function vPlan() {
  const o = org(), plan = planById(o.plan), d = ST.dash, caps = ST.caps || {};
  const yearAgo = Date.now() - 365 * 864e5;
  const used = d ? d.people.filter((p) => Date.parse(p.created_at) > yearAgo).length : null;
  const money = (n) => (n ? new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(n) : t("portal.free"));
  return `<div class="card"><h2>${t("portal.your_plan")}</h2>
      ${plan ? `<p><b id="plan-name">${t("portal.plan_name." + plan.id)}</b> · ${money(plan.price_per_year)}${plan.price_per_year ? " " + t("portal.a_year") : ""}${o.plan_until ? " · " + t("portal.until", { date: day(o.plan_until) }) : ""}</p>
        <ul class="plist"><li>${t("portal.limit_seats", { n: (ST.members || []).length, max: plan.seats })}</li><li>${used == null ? t("portal.loading") : t("portal.limit_invites", { n: used, max: plan.invites_per_year })}</li></ul>` : `<p>${t("portal.plans_not_loaded")}</p>`}
      <p class="small">${t("portal.plan_changes")}</p></div>
    <div class="card"><h2>${t("portal.plans")}</h2><p class="small">${t("portal.plans_note")}</p>
      <table class="ptable plans"><thead><tr><th scope="col">${t("portal.col.plan")}</th><th scope="col">${t("portal.col.price")}</th><th scope="col">${t("portal.col.seats")}</th><th scope="col">${t("portal.col.invites")}</th></tr></thead>
      <tbody>${PLANS.map((p) => `<tr ${p.id === o.plan ? 'class="current"' : ""}><th scope="row">${t("portal.plan_name." + p.id)}<span class="small block">${t("portal.plan_about." + p.id)}</span></th><td data-label="${t("portal.col.price")}">${money(p.price_per_year)}</td><td data-label="${t("portal.col.seats")}">${p.seats}</td><td data-label="${t("portal.col.invites")}">${p.invites_per_year}</td></tr>`).join("")}</tbody></table>
      ${isOwner() && !isStoreBuild() ? `<div class="acts">${caps.checkout ? `<button class="btn" data-act="checkout">${t("portal.pay_by_card")}</button>` : ""}<button class="btn ghost" data-act="invoice">${t("portal.ask_for_invoice")}</button></div>` : ""}
      ${msgHtml()}</div>
    ${caps.pilotCodes ? `<div class="card"><h2>${t("portal.pilot_codes")}</h2><p class="small">${t("portal.pilot_codes_note")}</p></div>` : ""}`;
}

function vMain() {
  const o = org();
  fixTab();
  const body = Object.assign({ people: vPeople, invite: vInvite, check: vCheck, org: vOrg, plan: vPlan }, EXT.views)[ST.tab]();
  return `<div class="phead"><h1>${esc(o.name)}</h1><span class="chip">${t("portal.type." + o.type)} · ${esc(o.area)}</span></div>${banner()}${tabsHtml()}<section class="pbody" id="tab-${ST.tab}">${body}</section>`;
}

/* Keeping focus (WCAG 2.4.3): render() replaces #main, and a tab redraws again when its data arrives, so a keyboard
   user's focus fell to the page body after opening a tab or whenever an answer came back. Focus goes back to the same
   control (the same id or data- key, at the same place among those), with the caret in a text field; when that control
   is gone, or focus was outside #main, nothing changes. */
const KEYS = ["id", "data-tab", "data-act", "data-form", "name"];
function focusKey(m) {
  const a = document.activeElement;
  if (!a || a === document.body || a === m || !m.contains(a)) return null;
  for (const k of KEYS) {
    const v = a.getAttribute(k); if (!v) continue;
    const sel = k === "id" ? "#" + CSS.escape(v) : `[${k}="${CSS.escape(v)}"]`;
    let caret = null; try { if (/^(INPUT|TEXTAREA)$/.test(a.tagName) && a.selectionStart != null) caret = [a.selectionStart, a.selectionEnd]; } catch (e) { /* no caret on this input type */ }
    return { sel, i: Math.max(0, [...m.querySelectorAll(sel)].indexOf(a)), caret };
  }
  return null;
}
function restoreFocus(m, k) {
  if (!k) return;
  const a = document.activeElement; if (a && a !== document.body && document.contains(a)) return;
  const all = m.querySelectorAll(k.sel), n = all[Math.min(k.i, all.length - 1)];
  if (!n || n.disabled) return;
  try { n.focus({ preventScroll: true }); if (k.caret) n.setSelectionRange(k.caret[0], k.caret[1]); } catch (e) { /* not a text field */ }
}

/* Keeping what was typed: for the same reason, a field someone had filled in (text, a number, a choice, a ticked box,
   a chosen file) came back empty when the tab's data arrived after they had started: a slow answer wiped the form.
   A field the person changed keeps their value across a redraw when it is drawn again with the same id and the same
   starting value; a form they have sent is drawn as the app says (its handler decides what stays). */
const FIELDS = "input[id], select[id], textarea[id]";
function changed(el) {
  if (el.type === "file") return !!(el.files && el.files.length);
  if (el.type === "checkbox" || el.type === "radio") return el.checked !== el.defaultChecked;
  if (el.tagName === "SELECT") return el.multiple ? [...el.options].some((o) => o.selected !== o.defaultSelected) : el.selectedIndex !== Math.max(0, [...el.options].findIndex((o) => o.defaultSelected));
  return el.value !== el.defaultValue;
}
const start0 = (el) => (el.type === "checkbox" || el.type === "radio" ? el.defaultChecked : el.tagName === "SELECT" ? [...el.options].map((o) => o.defaultSelected).join() : el.type === "file" ? "" : el.defaultValue);
function typedFields(m) {
  return [...m.querySelectorAll(FIELDS)].filter((el) => !(el.form && el.form.__sent) && changed(el))
    .map((el) => ({ id: el.id, tag: el.tagName, type: el.type, start: start0(el), value: el.value, checked: el.checked, files: el.type === "file" ? el.files : null }));
}
function keepTyped(m, kept) {
  for (const k of kept) {
    const n = m.querySelector("#" + CSS.escape(k.id));
    if (!n || n.tagName !== k.tag || n.type !== k.type || start0(n) !== k.start || changed(n)) continue;
    if (k.files) { try { n.files = k.files; } catch (e) { /* an old browser: the file is chosen again */ } }
    else if (k.type === "checkbox" || k.type === "radio") n.checked = k.checked;
    else n.value = k.value;
  }
}
/* A form counts as sent from its submit until the person changes one of its fields again (start() below). */
const sent = (f, yes) => { if (f) f.__sent = !!yes; };

export function render() {
  const m = $("#main"); if (!m) return;
  who();
  const views = { closed: vClosed, noaccounts: vNoAccounts, signin: vSignIn, create: vCreate, main: vMain, loading: () => `<p class="loading" role="status">${t("portal.loading")}</p>` };
  const k = focusKey(m), typed = typedFields(m);
  m.innerHTML = views[ST.phase]();
  keepTyped(m, typed);
  restoreFocus(m, k);
}

/* ---------- Loading data ---------- */
async function loadOrgs() {
  const r = await TRCloud.partnerOrgs();
  if (!r.ok) { say(r.error.message, "bad"); ST.orgs = []; return; }
  ST.orgs = r.orgs;
  const saved = read(ORG_KEY);
  ST.orgId = (r.orgs.find((o) => o.id === saved) || r.orgs.find((o) => o.id === ST.orgId) || r.orgs[0] || {}).id || null;
  ST.phase = ST.orgId ? "main" : "create";
}
async function loadTab() {
  if (ST.phase !== "main") return;
  const o = org();
  fixTab();
  if (ST.tab === "people" || ST.tab === "plan") { const d = await TRCloud.partnerDashboard(o.id); if (d.ok) ST.dash = d; else say(d.error.message, "bad"); }
  if (ST.tab === "org" || ST.tab === "plan") { const m = await TRCloud.listPartnerMembers(o.id); ST.members = m.ok ? m.members : []; }
  if (ST.tab === "org" && isOwner()) { const a = await TRCloud.partnerActivity(o.id); ST.activity = a.ok ? a.items : null; }
  if (ST.tab === "plan" && !ST.caps) { const c = await billing.capabilities(); ST.caps = c.ok ? c : {}; }
  for (const f of EXT.load) await f(ST.tab, o);
  render();
}
async function afterSignIn() {
  const code = read(JOIN_KEY);
  if (code) {
    const j = await TRCloud.joinPartnerOrg(code, "");
    store(JOIN_KEY, null);
    if (j.ok) { say(t("portal.joined_org", { name: j.name }), "good"); ST.orgId = j.org_id; store(ORG_KEY, j.org_id); } else say(j.error.message, "bad");
  }
  await loadOrgs();
  render();
  await loadTab();
}
const go = (tab) => { ST.tab = tab; ST.open = null; ST.invite = tab === "invite" ? null : ST.invite; ST.staffLink = null; if (ST.check && ST.check.from !== tab) ST.check = null; say(""); render(); loadTab(); };

/* ---------- Actions ---------- */
const val = (id) => (($("#" + id) || {}).value || "").trim();
const ACTIONS = {
  again: () => { ST.sent = false; say(""); render(); },
  signout: async () => { await TRCloud.signOut(); EXT.clear.forEach((f) => f()); Object.assign(ST, { user: null, orgs: null, orgId: null, dash: null, members: null, activity: null, invite: null, phase: "signin" }); say(""); render(); },
  showlink: (b) => { ST.open = ST.open === b.dataset.code ? null : b.dataset.code; render(); },
  revoke: async (b) => {
    if (typeof window.confirm === "function" && !window.confirm(t("portal.cancel_confirm"))) return;
    const r = await TRCloud.revokePartnerInvite(b.dataset.code);
    say(r.ok ? t("portal.link_cancelled") : r.error.message, r.ok ? "good" : "bad"); await loadTab();
  },
  copy: async (b) => {
    const link = b.dataset.link;
    try { await navigator.clipboard.writeText(link); flash(t("portal.copied"), "good"); } catch (e) { const i = $("#link-out"); if (i) i.select(); flash(t("portal.copy_by_hand"), "info"); }
  },
  print: () => { document.body.classList.add("printing-qr"); try { window.print(); } finally { setTimeout(() => document.body.classList.remove("printing-qr"), 500); } },
  newinvite: () => { ST.invite = null; render(); const r = $("#i-ref"); if (r) r.focus(); },
  csv: async () => {
    const o = org(), out = csvFor(ST.dash.people);
    const a = document.createElement("a"), date = new Date().toISOString().slice(0, 10);
    a.href = URL.createObjectURL(new Blob([out.text], { type: "text/csv;charset=utf-8" }));
    a.download = (o.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "partner") + "-shared-progress-" + date + ".csv";
    a.hidden = true; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    await TRCloud.logPartnerExport(o.id, out.rows);
  },
  checkcert: async (b) => { await runCheck(b.dataset.code, "people"); },
  staffinvite: async () => {
    const r = await TRCloud.invitePartnerColleague(ST.orgId, val("s-role") || "staff");
    if (r.ok) { ST.staffLink = r; say(""); } else say(r.error.message, "bad");
    render();
  },
  remove: async (b) => {
    if (typeof window.confirm === "function" && !window.confirm(t("portal.remove_confirm"))) return;
    const r = await TRCloud.removePartnerMember(ST.orgId, b.dataset.user);
    say(r.ok ? "" : r.error.message, "bad"); await loadTab();
  },
  leave: async (b) => {
    if (typeof window.confirm === "function" && !window.confirm(t("portal.leave_confirm", { name: org().name }))) return;
    const r = await TRCloud.removePartnerMember(ST.orgId, b.dataset.user);
    if (!r.ok) { say(r.error.message, "bad"); render(); return; }
    store(ORG_KEY, null); ST.orgId = null; await loadOrgs(); render(); await loadTab();
  },
  invoice: async () => { const r = await billing.requestInvoice(org(), org().plan, {}); say(r.ok ? t("portal.invoice_requested") : r.error.message, r.ok ? "good" : "info"); render(); },
  checkout: async () => { const r = await billing.startCheckout(org(), org().plan); if (r.ok && r.url) location.href = r.url; else { say(r.error.message, "info"); render(); } }
};

async function runCheck(code, from) {
  const r = await TRCloud.verifyCertificate(code);
  ST.check = r.ok ? Object.assign({ from, code: String(code).toUpperCase() }, r) : { from, ok: false, code, message: r.error.message };
  render();
}

const FORMS = {
  signin: async () => {
    if (!ST.sent) {
      ST.email = val("p-email"); say(t("portal.sending")); render();
      const r = await TRCloud.signIn(ST.email);
      if (!r.ok) return flash(r.error.message, "bad");
      ST.sent = true; say(""); return render();
    }
    const r = await TRCloud.verifyCode(ST.email, val("p-code"));
    if (!r.ok) return flash(r.error.message, "bad");
    ST.sent = false; say(""); ST.user = r.user || TRCloud.user(); await afterSignIn();
  },
  create: async () => {
    ST.busy = true; flash("");
    const r = await TRCloud.createPartnerOrg({ name: val("c-name"), type: val("c-type"), area: val("c-area"), website: val("c-web") || null, reg_number: val("c-reg") || null }, val("c-you"));
    ST.busy = false;
    if (!r.ok) return flash(r.error.message, "bad");
    store(ORG_KEY, r.id); ST.orgId = r.id; ST.tab = "people"; say(t("portal.org_created"), "good");
    await loadOrgs(); render(); await loadTab();
  },
  details: async () => {
    const f = { name: val("o-name"), type: val("o-type"), area: val("o-area"), website: val("o-web") || null, reg_number: val("o-reg") || null };
    if (EXT.lockType(org())) delete f.type;
    const r = await TRCloud.updatePartnerOrg(ST.orgId, f);
    if (!r.ok) return flash(r.error.message, "bad");
    say(t("portal.saved"), "good"); await loadOrgs(); render();
  },
  brand: async () => {
    const r = await TRCloud.updatePartnerOrg(ST.orgId, { colour: val("o-colour") || null, logo_url: val("o-logo") || null, welcome: val("o-welcome") || null });
    if (!r.ok) return flash(r.error.message, "bad");
    say(t("portal.saved"), "good"); await loadOrgs(); render();
  },
  invite: async () => {
    const email = ST.inviteMode === "email" ? val("i-email") : "";
    const reference = val("i-ref");
    ST.busy = true;
    const r = await TRCloud.createPartnerInvite(ST.orgId, { reference, email: email || null, emailConsent: !!($("#i-consent") || {}).checked });
    ST.busy = false;
    if (!r.ok) return flash(r.error.message, "bad");
    ST.invite = { reference, link: r.link, code: r.code, expires_at: r.expires_at, email: !!email }; say(""); ST.dash = null;
    render(); const h = $("#tab-invite h2"); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); }
  },
  check: async () => { await runCheck(val("k-code"), "check"); }
};

/* Live form helpers: the email box, the colour contrast and the preview. */
function onInput(e) {
  const el = e.target;
  if (EXT.input.some((f) => f(e) === true)) return;
  if (el.name === "i-mode") { ST.inviteMode = el.value; const box = $("#i-email-box"); if (box) box.hidden = el.value !== "email"; return; }
  if (el.id === "f-q") { ST.filter.q = el.value; const pos = el.selectionStart; render(); const n = $("#f-q"); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (err) { /* type=search */ } } return; }
  if (el.id === "f-status") { ST.filter.status = el.value; render(); const n = $("#f-status"); if (n) n.focus(); return; }
  if (el.id === "org-pick") { EXT.clear.forEach((f) => f()); ST.orgId = el.value; store(ORG_KEY, el.value); ST.dash = null; ST.members = null; ST.activity = null; render(); loadTab(); return; }
  if (["o-colour", "o-colour-pick", "o-welcome", "o-name"].includes(el.id)) {
    if (el.id === "o-colour-pick") { const txt = $("#o-colour"); if (txt) txt.value = el.value.toUpperCase(); }
    if (el.id === "o-colour" && /^#[0-9a-f]{6}$/i.test(el.value)) { const pick = $("#o-colour-pick"); if (pick) pick.value = el.value; }
    const colour = val("o-colour"), c = $("#contrast");
    if (c) c.textContent = contrastText(window.TRCloud.contrastWithWhite(colour), colour).replace(/<[^>]+>/g, "");
    const p = $("#pprev"); if (p) p.outerHTML = preview({ name: val("o-name") || org().name, colour, welcome: val("o-welcome") });
  }
}

/* A file to download (CSV), made here in the browser. */
function saveFile(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  a.download = name; a.hidden = true; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const slug = (name) => String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "partner";
/* What partners2.js uses from here. */
export const PORTAL = { $, esc, day, org, isOwner, say, flash, cell, saveFile, slug, render: () => render(), loadTab: () => loadTab(), msgHtml: () => msgHtml() };

/* ---------- Start-up ---------- */
async function start() {
  const getJson = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [brand, s1, s2] = await Promise.all([getJson("../brand.json"), getJson("../content/en/strings.json"), getJson("../content/en/strings-partners.json")]);
  setBrand(brand || { name: "Pawprentice" });
  /* partners2 (its flag): its wording, then its tabs (partners2.js fills EXT) */
  const s3 = flag("partners2") === true ? await getJson("../content/en/strings-partners2.json") : null;
  /* council and examiner organisations (councilPortal flag): their wording, then their tabs (council.js fills EXT) */
  const s4 = flag("councilPortal") === true ? await getJson("../content/en/strings-council.json") : null;
  const all = Object.assign({}, s1 || {}, s2 || {}, s3 || {}, s4 || {});
  setStrings(all, all, { id: "en" });
  document.title = t("portal.page_title");
  $("#brand-name").textContent = BRAND.name; $("#brand-sub").textContent = t("portal.title");
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-act], [data-tab]"); if (!b || b.disabled) return;
    if (b.dataset.tab) { e.preventDefault(); return go(b.dataset.tab); }
    const fn = ACTIONS[b.dataset.act] || EXT.actions[b.dataset.act]; if (fn) { e.preventDefault(); fn(b); }
  });
  document.addEventListener("submit", (e) => { const f = e.target.closest("form[data-form]"); if (!f) return; e.preventDefault(); sent(f, true); const fn = FORMS[f.dataset.form] || EXT.forms[f.dataset.form]; if (fn) fn(f); });
  for (const type of ["input", "change"]) document.addEventListener(type, (e) => sent(e.target && e.target.form, false), true);
  document.addEventListener("input", onInput);
  document.addEventListener("change", (e) => { if (["f-status", "org-pick"].includes(e.target.id) || e.target.name === "i-mode" || e.target.dataset.change != null) onInput(e); });

  const join = /^#join=([A-Za-z0-9-]{6,40})$/.exec(location.hash);
  if (!flag("partnerPortal")) { ST.phase = "closed"; return render(); }
  if (!window.TRCloud || !TRCloud.enabled) { ST.phase = "noaccounts"; return render(); }
  if (s3) { try { (await import("./partners2.js")).install(); } catch (e) { console.error(e); } }
  if (s4) { try { (await import("./council.js")).install(); } catch (e) { console.error(e); } }
  if (join) { store(JOIN_KEY, join[1]); try { history.replaceState(null, "", location.pathname); } catch (e) { /* ignore */ } }
  await loadPlans("../");
  render();
  TRCloud.onChange((u) => { ST.user = u; if (!u) { ST.phase = "signin"; render(); } });
  const r = await TRCloud.init();
  if (r.linkError) say(r.linkError.message, "bad");
  ST.user = r.ok ? r.user : null;
  if (!ST.user) { ST.phase = "signin"; return render(); }
  await afterSignIn();
}
start();
