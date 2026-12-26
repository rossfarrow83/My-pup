/* Council and examiner organisations in the partner portal (the councilPortal flag; docs/council-portal.md). Loaded by
   portal.js only with the flag on. A Pawprentice admin sets these organisations up and checks them (admin console,
   Councils & examiners); until then the tabs say so and the database refuses everything.

   A council (or other public body) gets, in place of the per-person tabs:
   - Area dashboard: totals for the people who chose to link to it (linked, finished the 10 stops, passed the test,
     certificates), overall and by month for 12 months, every count under 5 (zero too) shown as "fewer than 5", and a
     CSV of exactly those totals. Never a name, an email address or a row about one person: the database has no
     function that returns one (0035_council.sql).
   - Invite links: council-branded links (#council=CODE) for posters and leaflets, with how many linked through each
     (suppressed the same way), and a way to stop one.
   An examiner organisation gets Hand-offs: only the hand-offs addressed to it, each with only the fields that person
   chose, until it expires or the person withdraws; it can mark each one booked, attended or withdrawn.

   Data: Supabase functions council_* and examiner_* (called with the signed-in session). Wording:
   content/en/strings-council.json, portal.council.* (English only, like the rest of the portal). */
import { t } from "../js/app/core/i18n.js";
import { EXT, PORTAL, ST } from "./portal.js";

const { $, esc, day, org, flash, say, cell, saveFile, slug, render, loadTab, msgHtml } = PORTAL;
const COUNTS = ["started", "finished", "passed", "certificates"];
const PLACES = ["de-ni", "de-hb", "de-nw", "de-be"];
const STATUSES = ["sent", "booked", "attended", "withdrawn"];
const FIELDS = ["first_name", "email", "completed_on", "scores"];
const ACTIVITY = ["council_org_created", "council_code_created", "council_code_revoked", "council_csv_exported", "examiner_listed", "examiner_unlisted",
  "handoff_received", "handoff_status", "handoff_withdrawn"];
const ERRORS = ["not_partner_member", "council_not_enabled", "org_pending", "org_rejected", "invalid_input", "contact_details", "too_many_codes", "not_found", "network", "offline"];

/* Runtime only; nothing is kept in the browser. ov: council_overview per organisation id. */
export const C = { ov: {}, dash: null, codes: null, handoffs: null, busy: false };
const reset = () => Object.assign(C, { ov: {}, dash: null, codes: null, handoffs: null, busy: false });

/* ---------- The server (as partners2.js) ---------- */
export async function rpc(name, args) {
  const c = window.TR_CONFIG || {}, url = String(c.supabaseUrl || "").trim().replace(/\/+$/, ""), key = c.supabaseAnonKey;
  if (!url || !key || !window.TRCloud) return { ok: false, code: "not_signed_in" };
  if (navigator.onLine === false) return { ok: false, code: "offline" };
  let tok = null; try { tok = await TRCloud.accessToken(); } catch (e) { tok = null; }
  if (!tok || !tok.ok) return { ok: false, code: "not_signed_in" };
  let res;
  try {
    res = await fetch(url + "/rest/v1/rpc/" + name, { method: "POST", credentials: "omit", cache: "no-store",
      headers: { apikey: key, Authorization: "Bearer " + tok.token, Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(args || {}) });
  } catch (e) { return { ok: false, code: "network" }; }
  let data = null; try { const text = await res.text(); data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (!res.ok) return { ok: false, code: data && typeof data.message === "string" ? data.message : "http_" + res.status };
  return { ok: true, data };
}
const errText = (code) => (ERRORS.includes(code) ? t("portal.council.err." + code) : t("portal.council.err.other"));
const fail = (r) => { C.busy = false; flash(errText(r.code), "bad"); };

/* ---------- Which tabs an organisation gets ---------- */
const ovOf = (o) => (o ? C.ov[o.id] : null);
export function tabsFor(o) {
  if (!o) return null;
  if (o.type === "examiner") return ["handoffs", "org"];
  const ov = ovOf(o);
  return o.type === "council" && ov && ov.enabled && ov.kind === "council" ? ["area", "links", "org"] : null;
}
/* The type of an examiner organisation, or of a council in this portal, is fixed (the database refuses a change). */
const lockType = (o) => !!o && (o.type === "examiner" || !!(ovOf(o) && ovOf(o).enabled));

/* ---------- Shared pieces ---------- */
const num = (n) => (n == null ? `<span title="${t("portal.council.fewer_why")}">${t("portal.council.fewer_than_5")}</span>` : esc(n));
const loading = () => `<p class="loading" role="status">${t("portal.loading")}</p>`;
function gate() {
  const ov = ovOf(org());
  if (ov === undefined) return loading();
  if (!ov) return `<p class="alert" role="alert">${t("portal.council.err.other")}</p>`;
  if (!ov.live) return `<div class="card" id="cx-pending"><h2>${t("portal.council.pending_title")}</h2><p>${t("portal.council.pending_body")}</p></div>`;
  return "";
}
const monthName = (m) => new Date(Date.parse(m + "-15T12:00:00Z")).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const today = () => new Date().toISOString().slice(0, 10);
const placeName = (p) => (PLACES.includes(p) ? t("portal.council.place." + p) : esc(p));
const linkFor = (code) => new URL("../", location.href).href + "#council=" + encodeURIComponent(code);
const focusOn = (sel) => { const h = $(sel); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); } };

/* ---------- Area dashboard ---------- */
function vArea() {
  const g = gate(); if (g) return g;
  const d = C.dash; if (!d) return loading();
  const months = (d.months || []).slice().reverse();
  return `<section class="tiles" aria-label="${t("portal.totals")}">${COUNTS.map((k) => `<div class="tile"><b id="cx-n-${k}">${num(d.totals[k])}</b><span>${t("portal.council.count." + k)}</span></div>`).join("")}</section>
    <p class="small">${t("portal.council.totals_note")}</p><p class="small">${t("portal.council.fewer_why")}</p>
    <div class="card"><h2>${t("portal.council.months_title")}</h2><p class="small">${t("portal.council.months_note")}</p>
      <table class="ptable" id="cx-months"><caption class="sr">${t("portal.council.months_title")}</caption><thead><tr><th scope="col">${t("portal.council.col.month")}</th>${COUNTS.map((k) => `<th scope="col">${t("portal.council.count." + k)}</th>`).join("")}</tr></thead>
        <tbody>${months.map((m) => `<tr><th scope="row">${esc(monthName(m.month))}</th>${COUNTS.map((k) => `<td data-label="${t("portal.council.count." + k)}">${num(m[k])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <div class="card"><div class="row wrap"><h2 class="grow">${t("portal.council.csv_title")}</h2><button class="btn ghost" data-act="cxcsv" ${C.busy ? "disabled" : ""}>${t("portal.download_csv")}</button></div>
      <p class="small">${t("portal.council.csv_note")}</p>${msgHtml()}</div>`;
}
const CSV_COLUMNS = ["period", "started", "finished", "passed", "certificates"];
async function exportCsv() {
  C.busy = true;
  const r = await rpc("council_export", { p_org: org().id });
  C.busy = false;
  if (!r.ok) return fail(r);
  const shown = (v) => (v == null ? t("portal.council.fewer_than_5") : v);
  const rows = (r.data || []).map((x) => [x.period === "total" ? t("portal.council.total") : x.period].concat(COUNTS.map((k) => shown(x[k]))));
  saveFile(slug(org().name) + "-area-totals-" + today() + ".csv", "﻿" + [CSV_COLUMNS].concat(rows).map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n");
  flash(t("portal.council.csv_done"), "good");
}

/* ---------- Invite links ---------- */
function vLinks() {
  const ov = ovOf(org()), g = gate();
  if (!ov) return g;
  const codes = C.codes, dis = ov.live && !C.busy ? "" : "disabled";
  const row = (k) => {
    const stopped = !!k.revoked_at || Date.parse(k.expires_at) <= Date.now(), link = linkFor(k.code);
    return `<tr><th scope="row">${esc(k.label)}</th>
      <td data-label="${t("portal.council.col.link")}">${stopped ? `<code>${esc(k.code)}</code>` : `<code>${esc(link)}</code> <button class="linkbtn" data-act="cxcopy" data-link="${esc(link)}">${t("portal.council.copy")}</button>`}</td>
      <td data-label="${t("portal.council.col.linked")}">${num(k.linked)}</td>
      <td data-label="${t("portal.council.col.expires")}">${k.revoked_at ? t("portal.council.stopped") : day(k.expires_at)}</td>
      <td class="rowacts">${stopped ? "" : `<button class="linkbtn" data-act="cxrevoke" data-code="${esc(k.code)}">${t("portal.council.stop")}</button>`}</td></tr>`;
  };
  return `${g}<form class="card pform narrow" data-form="cxcode" novalidate><h2>${t("portal.council.make")}</h2><p class="small">${t("portal.council.links_intro")}</p>
      <div class="field"><label for="cx-label">${t("portal.council.label")}</label><span class="hint" id="cx-label-hint">${t("portal.council.label_hint")}</span><input type="text" id="cx-label" maxlength="40" aria-describedby="cx-label-hint" required></div>
      <button class="btn" type="submit" ${dis}>${t("portal.council.make")}</button></form>
    ${msgHtml()}
    <div class="card"><h2 id="cx-links-h">${t("portal.council.your_links")}</h2>
      ${codes === null ? loading() : codes.length ? `<table class="ptable" id="cx-links"><caption class="sr">${t("portal.council.your_links")}</caption><thead><tr><th scope="col">${t("portal.council.col.label")}</th><th scope="col">${t("portal.council.col.link")}</th><th scope="col">${t("portal.council.col.linked")}</th><th scope="col">${t("portal.council.col.expires")}</th><th scope="col"><span class="sr">${t("portal.col.actions")}</span></th></tr></thead>
        <tbody>${codes.map(row).join("")}</tbody></table>` : `<p>${t("portal.council.no_links")}</p>`}</div>`;
}

/* ---------- Examiner hand-offs ---------- */
function vHandoffs() {
  const g = gate(); if (g) return g;
  const ov = ovOf(org()), list = C.handoffs;
  if (!list) return loading();
  const places = (ov.places || []).filter((p) => PLACES.includes(p));
  const shown = (h, f) => {
    if (!(h.fields || []).includes(f)) return `<span class="muted">${t("portal.council.not_shared")}</span>`;
    if (f === "completed_on") return esc(day(h.completed_on));
    if (f === "scores") { const s = h.scores || {}, n = (x) => (typeof x === "number" ? x : "–"); return esc(t("portal.council.scores", { theory: s.theory_total ? n(s.theory) + "/" + n(s.theory_total) : n(s.theory), hazards: n(s.hazards), reading: n(s.reading) })); }
    return esc(h[f]);
  };
  const row = (h) => `<tr><th scope="row">${day(h.created_at)}</th><td data-label="${t("portal.council.col.place")}">${placeName(h.place)}</td>
      ${FIELDS.map((f) => `<td data-label="${t("portal.council.col." + f)}">${shown(h, f)}</td>`).join("")}
      <td data-label="${t("portal.council.col.status")}"><span class="chip ${h.status === "attended" ? "good" : ""}">${t("portal.council.status." + (STATUSES.includes(h.status) ? h.status : "sent"))}</span>
        <div class="row wrap"><label class="sr" for="cx-st-${esc(h.id)}">${t("portal.council.mark")}</label><select class="sel short" id="cx-st-${esc(h.id)}">${STATUSES.slice(1).map((s) => `<option value="${s}" ${h.status === s ? "selected" : ""}>${t("portal.council.status." + s)}</option>`).join("")}</select>
        <button class="linkbtn" data-act="cxmark" data-id="${esc(h.id)}" ${C.busy ? "disabled" : ""}>${t("portal.council.mark_btn")}</button></div></td>
      <td data-label="${t("portal.council.col.expires")}">${day(h.expires_at)}</td></tr>`;
  return `<div class="card"><h2>${t("portal.tab.handoffs")}</h2><p>${t("portal.council.handoffs_intro")}</p><p class="small">${t("portal.council.handoffs_use")}</p>
      <p class="small" id="cx-listed">${places.length ? t("portal.council.listed_for", { places: places.map(placeName).join(", ") }) : t("portal.council.not_listed")}</p>
      ${msgHtml()}
      ${list.length ? `<table class="ptable" id="cx-handoffs"><caption class="sr">${t("portal.tab.handoffs")}</caption><thead><tr><th scope="col">${t("portal.council.col.received")}</th><th scope="col">${t("portal.council.col.place")}</th>${FIELDS.map((f) => `<th scope="col">${t("portal.council.col." + f)}</th>`).join("")}<th scope="col">${t("portal.council.col.status")}</th><th scope="col">${t("portal.council.col.expires")}</th></tr></thead>
        <tbody>${list.map(row).join("")}</tbody></table>` : `<p id="cx-none">${t("portal.council.handoffs_none")}</p>`}</div>`;
}

/* ---------- Actions and forms ---------- */
const ACTIONS = {
  cxcsv: () => exportCsv(),
  cxcopy: async (b) => {
    try { await navigator.clipboard.writeText(b.dataset.link); flash(t("portal.council.copied"), "good"); } catch (e) { flash(b.dataset.link, "info"); }
  },
  cxrevoke: async (b) => {
    if (typeof window.confirm === "function" && !window.confirm(t("portal.council.stop_confirm"))) return;
    C.busy = true;
    const r = await rpc("council_revoke_code", { p_org: org().id, p_code: b.dataset.code });
    C.busy = false;
    if (!r.ok) return fail(r);
    say(t("portal.council.link_stopped"), "good"); C.codes = null; await loadTab(); focusOn("#cx-links-h");
  },
  cxmark: async (b) => {
    const id = b.dataset.id, sel = $("#cx-st-" + id); if (!sel) return;
    C.busy = true;
    const r = await rpc("examiner_set_status", { p_org: org().id, p_id: id, p_status: sel.value });
    C.busy = false;
    if (!r.ok) return fail(r);
    say(t("portal.council.marked"), "good"); await loadTab(); focusOn("#cx-st-" + id);
  }
};
const FORMS = {
  cxcode: async () => {
    const label = (($("#cx-label") || {}).value || "").trim();
    if (label.length < 1 || label.length > 40) return flash(t("portal.council.err.invalid_input"), "bad");
    C.busy = true;
    const r = await rpc("council_create_code", { p_org: org().id, p_label: label });
    C.busy = false;
    if (!r.ok) return fail(r);
    say(t("portal.council.made"), "good"); C.codes = null; await loadTab(); focusOn("#cx-links-h");
  }
};

/* ---------- Loading ---------- */
async function loadFor(tab, o) {
  if (tab === "area") { const r = await rpc("council_dashboard", { p_org: o.id }); C.dash = r.ok ? r.data : null; if (!r.ok) say(errText(r.code), "bad"); }
  if (tab === "links") { const r = await rpc("council_codes", { p_org: o.id }); C.codes = r.ok && Array.isArray(r.data) ? r.data : []; if (!r.ok) say(errText(r.code), "bad"); }
  if (tab === "handoffs") { const r = await rpc("examiner_handoffs", { p_org: o.id }); C.handoffs = r.ok && Array.isArray(r.data) ? r.data : []; if (!r.ok) say(errText(r.code), "bad"); }
}

export function install() {
  EXT.tabsFor = tabsFor;
  EXT.lockType = lockType;
  Object.assign(EXT.views, { area: vArea, links: vLinks, handoffs: vHandoffs });
  Object.assign(EXT.actions, ACTIONS);
  Object.assign(EXT.forms, FORMS);
  EXT.activity.push(...ACTIVITY);
  EXT.clear.push(reset);
  EXT.load.push(async (tab, o) => {
    if (!o || (o.type !== "council" && o.type !== "examiner")) return;
    if (C.ov[o.id] === undefined) {
      const r = await rpc("council_overview", { p_org: o.id });
      C.ov[o.id] = r.ok && r.data ? r.data : null;
    }
    const list = tabsFor(o);
    if (!list) return;
    if (!list.includes(ST.tab)) { ST.tab = list[0]; tab = ST.tab; }
    const ov = C.ov[o.id];
    if (ov && (ov.live || tab === "links")) await loadFor(tab, o);
  });
}
