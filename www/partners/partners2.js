/* The partner portal, second version (the partners2 flag; docs/partners2.md). Loaded by portal.js only with the flag
   on, and adds five tabs through portal.js's EXT:

   - Cohort:       counts for people who joined through this organisation's invites and chose to share their progress,
                   with every count from 1 to 4 shown as "fewer than 5", a 12-week trend, names only of people who
                   chose to show theirs, and a CSV by opaque member id. With the referrals flag on too, a card of the
                   partner codes Pawprentice issued to the organisation, with how often each was used (counts only, the
                   same "fewer than 5"; partners2_code_counts, 0039_followups.sql).
   - Bulk invites: up to 200 single-use codes at a time (shown once, kept only as a hash), or a CSV of email addresses
                   of people who agreed to get one email, sent as a service email by the email Worker's outbox.
   - Hand-over packs: notes and a checklist from a fixed list of choices (no free text, so no health records), which
                   people see in the app's companion once their dog is home.
   - Certificates: the organisation on the certificates of people who choose it, with a logo an admin approved.
   - Connections:  a signed webhook to the organisation's own systems (owners only), its secret shown once, and the
                   delivery log.

   Breeders: only licensed breeders, checked by a Pawprentice admin (the database refuses everything until then).
   Data: Supabase functions partners2_* (supabase/migrations/0034_partners2.sql), called with the signed-in session.
   Wording: content/en/strings-partners2.json, portal.p2.* (English only, like the rest of the portal); the pack's
   choices use the app's partners2.pack.* wording. */
import { flag } from "../js/app/core/flags.js";
import { t } from "../js/app/core/i18n.js";
import { EXT, PORTAL, ST } from "./portal.js";

const { $, esc, day, org, isOwner, say, flash, cell, saveFile, slug, render, loadTab, msgHtml } = PORTAL;
const TABS2 = ["cohort", "bulk", "packs", "certs", "connect"];
const FIELD_ORDER = ["meals", "food", "toilet", "alone", "crate", "lead", "animals", "children"];
const EVENTS = ["member.started", "member.test_passed", "member.certificate_issued", "member.sharing_stopped"];
const COUNTS = ["sharing", "started", "halfway", "all_stops", "test_passed", "certificate"];
const LOCALES = ["en", "de", "cy"];
/* The audit log's partners2 actions (portal.activity.*, in the Organisation tab). */
const ACTIVITY2 = ["p2_codes_created", "p2_emails_queued", "p2_batch_cancelled", "p2_pack_saved", "p2_pack_deleted", "p2_branding_on", "p2_branding_off",
  "p2_logo_uploaded", "p2_logo_withdrawn", "p2_logo_approved", "p2_logo_rejected", "p2_licence_checked", "p2_licence_cleared", "p2_webhook_created",
  "p2_webhook_changed", "p2_webhook_deleted", "p2_webhook_on", "p2_webhook_off", "p2_webhook_disabled", "p2_secret_rotated", "p2_csv_exported"];
const MAX_ROWS = 100, MAX_LOGO = 102400;
const ERRORS = ["not_signed_in", "not_partner_member", "not_partner_owner", "org_rejected", "licence_needed", "org_pending", "invalid_input",
  "contact_details", "too_many_batches", "plan_limit", "plan_lapsed", "email_consent", "too_many_emails", "too_many_packs", "not_found",
  "invalid_url", "too_many_requests", "logo_invalid", "too_many_uploads", "network", "offline"];

/* Runtime state for these tabs; nothing is saved in the browser. codes and secret are shown once and dropped when the
   person leaves the tab, signs out or picks another organisation. */
export const P = { ov: null, cohort: null, pcodes: null, codes: null, rows: null, rowsNote: "", emailResult: null, secret: null, deliveries: null, edit: null, busy: false };
const reset = () => Object.assign(P, { ov: null, cohort: null, pcodes: null, codes: null, rows: null, rowsNote: "", emailResult: null, secret: null, deliveries: null, edit: null, busy: false });

/* ---------- The server ---------- */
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
const errText = (code) => (ERRORS.includes(code) ? t("portal.p2.err." + code) : t("portal.p2.err.other"));
const fail = (r) => { P.busy = false; flash(errText(r.code), "bad"); };

async function loadOverview() {
  const o = org(); if (!o) return;
  const r = await rpc("partners2_overview", { p_org: o.id });
  if (r.ok) P.ov = r.data; else say(errText(r.code), "bad");
}
/* Partner codes (0033) are a referrals feature: their counts are asked for only with that flag on too. */
const pcodesOn = () => flag("referrals") === true;
async function loadCohort() {
  const [r, pc] = await Promise.all([rpc("partners2_cohort", { p_org: org().id }), pcodesOn() ? rpc("partners2_code_counts", { p_org: org().id }) : null]);
  P.cohort = r.ok ? r.data : null;
  P.pcodes = !pc ? null : pc.ok ? pc.data || [] : "error";
  if (!r.ok) say(errText(r.code), "bad");
}
async function loadDeliveries() {
  const r = await rpc("partners2_deliveries", { p_org: org().id });
  P.deliveries = r.ok ? r.data || [] : [];
}

/* ---------- Shared pieces ---------- */
const num = (n) => (n == null ? `<span title="${t("portal.p2.fewer_why")}">${t("portal.p2.fewer_than_5")}</span>` : esc(n));
const loading = () => `<p class="loading" role="status">${t("portal.loading")}</p>`;
/* Before anything else: the breeder licence check, and the organisation's own check. */
function gate(needLive) {
  const ov = P.ov;
  if (!ov) return loading();
  if (ov.licence_needed) return `<div class="card"><h2>${t("portal.p2.licence_title")}</h2><p>${t("portal.p2.licence_body")}</p><p class="small">${t("portal.p2.licence_why")}</p></div>`;
  if (needLive && !ov.live) return `<div class="card"><h2>${t("portal.p2.pending_title")}</h2><p>${t("portal.p2.pending_body")}</p></div>`;
  return "";
}
const ownerNote = () => (isOwner() ? "" : `<p class="small">${t("portal.p2.owners_only")}</p>`);
const packName = (id) => { const k = ((P.ov && P.ov.packs) || []).find((x) => x.id === id); return k ? k.label : ""; };
const packOptions = (sel, idAttr, label) => `<div class="field"><label for="${idAttr}">${label}</label><select class="sel" id="${idAttr}"><option value="">${t("portal.p2.pack_none")}</option>${((P.ov && P.ov.packs) || []).map((k) => `<option value="${esc(k.id)}" ${sel === k.id ? "selected" : ""}>${esc(k.label)}${k.is_default ? " " + t("portal.p2.pack_default_mark") : ""}</option>`).join("")}</select></div>`;
const today = () => new Date().toISOString().slice(0, 10);
const csv = (cols, rows) => [cols.join(",")].concat(rows.map((r) => cols.map((c) => cell(r[c])).join(","))).join("\r\n") + "\r\n";
const focusOn = (sel) => { const h = $(sel); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); } };

/* ---------- Cohort ---------- */
function vCohort() {
  const g = gate(true); if (g) return g;
  const c = P.cohort; if (!c) return loading();
  const weeks = c.weeks || [], named = c.named || [];
  return `<section class="tiles p2tiles" aria-label="${t("portal.totals")}">${COUNTS.map((k) => `<div class="tile"><b id="p2-n-${k}">${num(c[k])}</b><span>${t("portal.p2.count." + k)}</span></div>`).join("")}</section>
    <p class="small">${t("portal.p2.cohort_note")}</p>
    <div class="card"><h2>${t("portal.p2.trend_title")}</h2><p class="small">${t("portal.p2.trend_note")}</p>
      <table class="ptable" id="p2-weeks"><caption class="sr">${t("portal.p2.trend_title")}</caption><thead><tr><th scope="col">${t("portal.p2.col.week")}</th><th scope="col">${t("portal.p2.count.started")}</th><th scope="col">${t("portal.p2.count.test_passed")}</th><th scope="col">${t("portal.p2.count.certificate")}</th></tr></thead>
        <tbody>${weeks.map((w) => `<tr><th scope="row">${t("portal.p2.week_of", { date: day(w.from) })}</th><td data-label="${t("portal.p2.count.started")}">${num(w.started)}</td><td data-label="${t("portal.p2.count.test_passed")}">${num(w.test_passed)}</td><td data-label="${t("portal.p2.count.certificate")}">${num(w.certificate)}</td></tr>`).join("")}</tbody></table></div>
    <div class="card"><h2>${t("portal.p2.named_title")}</h2><p class="small">${t("portal.p2.named_note")}</p>
      ${named.length ? `<table class="ptable" id="p2-named"><caption class="sr">${t("portal.p2.named_title")}</caption><thead><tr><th scope="col">${t("portal.p2.col.name")}</th><th scope="col">${t("portal.col.road")}</th><th scope="col">${t("portal.col.test")}</th><th scope="col">${t("portal.col.certificate")}</th></tr></thead>
        <tbody>${named.map((p) => `<tr><th scope="row">${esc(p.name)}</th><td data-label="${t("portal.col.road")}">${t("portal.stops_of_10", { n: p.stops_done || 0 })}</td><td data-label="${t("portal.col.test")}">${p.test_passed ? t("portal.p2.yes") : t("portal.none_yet")}</td><td data-label="${t("portal.col.certificate")}">${p.certificate ? t("portal.p2.yes") : t("portal.none_yet")}</td></tr>`).join("")}</tbody></table>` : `<p>${t("portal.p2.named_none")}</p>`}</div>
    <div class="card"><div class="row wrap"><h2 class="grow">${t("portal.p2.export_title")}</h2><button class="btn ghost" data-act="p2csv">${t("portal.download_csv")}</button></div>
      <p class="small">${t("portal.p2.export_note")}</p>${msgHtml()}</div>${pcodesCard()}`;
}
/* Partner codes: counts only. uses is null for 1 to 4; the last day is the day before expires_at (midnight, UTC). */
const lastDay = (iso) => { const ms = Date.parse(iso); return Number.isFinite(ms) ? day(new Date(ms - 1).toISOString().slice(0, 10)) : ""; };
const pcodeState = (c) => (c.active ? `<span class="chip good">${t("portal.p2.pstate.active")}</span>` : `<span class="chip">${Date.parse(c.expires_at) <= Date.now() ? t("portal.p2.pstate.expired") : t("portal.p2.pstate.withdrawn")}</span>`);
function pcodesCard() {
  if (!pcodesOn() || P.pcodes == null) return "";
  const list = P.pcodes, col = (k) => t("portal.p2.pcol." + k);
  const body = list === "error" ? `<p role="status">${t("portal.p2.pcodes_error")}</p>`
    : !list.length ? `<p>${t("portal.p2.pcodes_none")}</p>`
    : `<table class="ptable" id="p2-pcodes-table"><caption class="sr">${t("portal.p2.pcodes_caption")}</caption><thead><tr><th scope="col">${col("label")}</th><th scope="col">${col("code")}</th><th scope="col">${col("pass")}</th><th scope="col">${col("used")}</th><th scope="col">${col("limit")}</th><th scope="col">${col("until")}</th><th scope="col">${col("status")}</th></tr></thead>
        <tbody>${list.map((c) => `<tr><th scope="row">${esc(c.label)}</th><td data-label="${col("code")}">${t("portal.p2.pcode_ending", { hint: esc(c.hint) })}</td><td data-label="${col("pass")}">${["learner", "household"].includes(c.pass) ? t("portal.p2.pass." + c.pass) : ""}</td><td data-label="${col("used")}" class="p2-used">${num(c.uses)}</td><td data-label="${col("limit")}">${esc(c.max_uses)}</td><td data-label="${col("until")}">${esc(lastDay(c.expires_at))}</td><td data-label="${col("status")}">${pcodeState(c)}</td></tr>`).join("")}</tbody></table>`;
  return `<div class="card" id="p2-pcodes"><h2 id="p2-pcodes-h">${t("portal.p2.pcodes_title")}</h2><p class="small">${t("portal.p2.pcodes_note")}</p>${body}</div>`;
}
const EXPORT_COLUMNS = ["member", "name", "sharing_since", "stops_done", "test_passed", "certificate_issued", "updated"];
async function exportCsv() {
  const r = await rpc("partners2_export", { p_org: org().id });
  if (!r.ok) return fail(r);
  const rows = (r.data || []).map((x) => Object.assign({}, x, { test_passed: x.test_passed ? "yes" : "no", certificate_issued: x.certificate_issued ? "yes" : "no" }));
  saveFile(slug(org().name) + "-cohort-" + today() + ".csv", csv(EXPORT_COLUMNS, rows));
  flash(t("portal.p2.export_done", { n: rows.length }), "good");
}

/* ---------- Bulk invites ---------- */
function codesCard() {
  const c = P.codes;
  return `<div class="card" id="p2-codes"><h2 id="p2-codes-h">${t("portal.p2.codes_ready", { n: c.rows.length, label: esc(c.label) })}</h2>
    <p class="alert" role="alert">${t("portal.p2.codes_once")}</p>
    <div class="acts"><button class="btn" data-act="p2codescsv">${t("portal.p2.codes_download")}</button><button class="btn ghost" data-act="p2codesdone">${t("portal.p2.codes_done")}</button></div>
    <table class="ptable"><caption class="sr">${t("portal.p2.codes_caption")}</caption><thead><tr><th scope="col">${t("portal.p2.col.n")}</th><th scope="col">${t("portal.p2.col.code")}</th><th scope="col">${t("portal.p2.col.link")}</th></tr></thead>
      <tbody>${c.rows.map((r) => `<tr><th scope="row">${r.n}</th><td data-label="${t("portal.p2.col.code")}"><code>${esc(r.code)}</code></td><td data-label="${t("portal.p2.col.link")}"><code>${esc(r.link)}</code></td></tr>`).join("")}</tbody></table>
    <p class="small">${t("portal.p2.codes_expire", { date: day(c.rows[0] && c.rows[0].expires_at) })}</p></div>`;
}
function vBulk() {
  const g = gate(false); if (g) return g;
  const ov = P.ov, live = ov.live, dis = live && !P.busy ? "" : "disabled";
  const res = P.emailResult;
  return `${P.codes ? codesCard() : ""}${live ? "" : `<div class="pbanner"><p>${t("portal.p2.bulk_pending")}</p></div>`}
    <div class="pgrid two">
    <form class="card pform" data-form="p2codes" novalidate><h2>${t("portal.p2.codes_title")}</h2><p class="small">${t("portal.p2.codes_intro")}</p>
      <div class="field"><label for="p2-label">${t("portal.p2.batch_label")}</label><span class="hint" id="p2-label-hint">${t("portal.p2.batch_label_hint")}</span><input type="text" id="p2-label" maxlength="40" aria-describedby="p2-label-hint" required></div>
      <div class="field"><label for="p2-count">${t("portal.p2.codes_count")}</label><span class="hint" id="p2-count-hint">${t("portal.p2.codes_count_hint")}</span><input type="number" id="p2-count" min="1" max="200" value="20" inputmode="numeric" aria-describedby="p2-count-hint"></div>
      ${packOptions("", "p2-pack", t("portal.p2.pack_for_these"))}
      <button class="btn" type="submit" ${dis}>${t("portal.p2.codes_make")}</button></form>
    <form class="card pform" data-form="p2emails" novalidate><h2>${t("portal.p2.emails_title")}</h2><p class="small">${t("portal.p2.emails_intro")}</p>
      <div class="field"><label for="p2-elabel">${t("portal.p2.batch_label")}</label><input type="text" id="p2-elabel" maxlength="40" required></div>
      <div class="field"><label for="p2-file">${t("portal.p2.emails_file")}</label><span class="hint" id="p2-file-hint">${t("portal.p2.emails_file_hint")}</span><input type="file" id="p2-file" data-change accept=".csv,text/csv,text/plain" aria-describedby="p2-file-hint p2-file-out"><p class="small" id="p2-file-out" role="status">${esc(P.rowsNote)}</p></div>
      <div class="field"><label for="p2-locale">${t("portal.p2.emails_language")}</label><select class="sel" id="p2-locale">${LOCALES.map((l) => `<option value="${l}">${t("portal.p2.locale." + l)}</option>`).join("")}</select></div>
      ${packOptions("", "p2-epack", t("portal.p2.pack_for_these"))}
      <label class="choice"><input type="checkbox" id="p2-consent"> ${t("portal.p2.emails_consent")}</label>
      <p class="small">${t("portal.p2.emails_what")}</p>
      <button class="btn" type="submit" ${dis}>${t("portal.p2.emails_send")}</button>
      ${res ? `<div class="ok" role="status" id="p2-email-out"><p>${t("portal.p2.emails_result", { created: res.created, invalid: res.invalid, duplicate: res.duplicate, suppressed: res.suppressed })}</p></div>` : ""}</form></div>
    ${msgHtml()}
    <div class="card"><h2>${t("portal.p2.batches_title")}</h2><p class="small">${t("portal.p2.limits")}</p>
      ${ov.batches.length ? `<table class="ptable" id="p2-batches"><caption class="sr">${t("portal.p2.batches_title")}</caption><thead><tr><th scope="col">${t("portal.p2.batch_label")}</th><th scope="col">${t("portal.p2.col.kind")}</th><th scope="col">${t("portal.p2.col.size")}</th><th scope="col">${t("portal.col.invited")}</th><th scope="col">${t("portal.p2.col.expires")}</th><th scope="col">${t("portal.p2.col.pack")}</th><th scope="col"><span class="sr">${t("portal.col.actions")}</span></th></tr></thead>
        <tbody>${ov.batches.map((b) => `<tr><th scope="row">${esc(b.label)}</th><td data-label="${t("portal.p2.col.kind")}">${t("portal.p2.kind." + (b.kind === "emails" ? "emails" : "codes"))}</td><td data-label="${t("portal.p2.col.size")}">${esc(b.size)}</td><td data-label="${t("portal.col.invited")}">${day(b.created_at)}</td>
          <td data-label="${t("portal.p2.col.expires")}">${b.cancelled ? t("portal.p2.cancelled") : day(b.expires_at)}</td><td data-label="${t("portal.p2.col.pack")}">${esc(packName(b.pack_id)) || t("portal.p2.pack_none")}</td>
          <td class="rowacts">${b.cancelled ? "" : `<button class="linkbtn" data-act="p2cancel" data-id="${esc(b.id)}">${t("portal.p2.cancel_batch")}</button>`}</td></tr>`).join("")}</tbody></table>` : `<p>${t("portal.p2.batches_none")}</p>`}</div>`;
}

/* A list of addresses: one per line, the email anywhere in the line, and an optional reference (the next cell without
   an @). A header line, blank lines and lines without an address are skipped. */
export function parseEmailCsv(text) {
  const rows = [], seen = new Set(); let skipped = 0;
  for (const line of String(text || "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = line.split(/[,;\t]/).map((x) => x.trim().replace(/^"(.*)"$/, "$1").trim());
    const email = cells.find((x) => x.includes("@"));
    if (!email) { skipped++; continue; }
    const key = email.toLowerCase();
    if (seen.has(key)) { skipped++; continue; }
    seen.add(key);
    const ref = cells.find((x) => x && !x.includes("@")) || "";
    rows.push(ref ? { email, reference: ref.slice(0, 60) } : { email });
  }
  return { rows, skipped };
}
async function readFile(input) {
  P.rows = null; P.rowsNote = "";
  const f = input.files && input.files[0];
  const out = $("#p2-file-out");
  if (!f) { if (out) out.textContent = ""; return; }
  if (f.size > 200 * 1024) P.rowsNote = t("portal.p2.emails_file_big");
  else {
    const { rows, skipped } = parseEmailCsv(await f.text());
    if (!rows.length) P.rowsNote = t("portal.p2.emails_file_none");
    else if (rows.length > MAX_ROWS) P.rowsNote = t("portal.p2.emails_file_many", { n: rows.length, max: MAX_ROWS });
    else { P.rows = rows; P.rowsNote = t("portal.p2.emails_file_read", { n: rows.length, skipped }); }
  }
  if (out) out.textContent = P.rowsNote;
}

/* ---------- Hand-over packs ---------- */
const fieldsOf = () => FIELD_ORDER.filter((f) => P.ov && P.ov.fields && Array.isArray(P.ov.fields[f]));
const fieldLabel = (f) => t("partners2.pack.f." + f), valueLabel = (f, v) => t("partners2.pack.v." + f + "." + v), tickLabel = (c) => t("partners2.pack.c." + c);
function packSummary(k) {
  const v = (k.fields && k.fields.values) || {}, ticks = (k.fields && k.fields.checklist) || [];
  const bits = fieldsOf().filter((f) => v[f]).map((f) => fieldLabel(f) + ": " + valueLabel(f, v[f]));
  return esc(bits.join(" · ")) + (ticks.length ? (bits.length ? " · " : "") + t("portal.p2.pack_ticks", { n: ticks.length }) : "");
}
function packForm() {
  const e = P.edit, v = e.values || {}, ticks = e.checklist || [];
  return `<form class="card pform" data-form="p2pack" novalidate id="p2-packform"><h2 id="p2-pack-h">${e.id ? t("portal.p2.pack_edit") : t("portal.p2.pack_new")}</h2>
    <div class="field"><label for="p2-plabel">${t("portal.p2.pack_label")}</label><span class="hint" id="p2-plabel-hint">${t("portal.p2.pack_label_hint")}</span><input type="text" id="p2-plabel" maxlength="40" value="${esc(e.label || "")}" aria-describedby="p2-plabel-hint" required></div>
    <fieldset class="field"><legend>${t("partners2.pack.notes")}</legend>
      ${fieldsOf().map((f) => `<div class="field"><label for="p2-f-${f}">${fieldLabel(f)}</label><select class="sel" id="p2-f-${f}"><option value="">${t("portal.p2.not_set")}</option>${P.ov.fields[f].map((x) => `<option value="${esc(x)}" ${v[f] === x ? "selected" : ""}>${esc(valueLabel(f, x))}</option>`).join("")}</select></div>`).join("")}</fieldset>
    <fieldset class="field"><legend>${t("partners2.pack.checklist")}</legend>
      ${(P.ov.fields.checklist || []).map((c) => `<label class="choice"><input type="checkbox" name="p2-c" value="${esc(c)}" ${ticks.includes(c) ? "checked" : ""}> ${esc(tickLabel(c))}</label>`).join("")}</fieldset>
    <label class="choice"><input type="checkbox" id="p2-pdefault" ${e.is_default ? "checked" : ""}> ${t("portal.p2.pack_default")}</label>
    <div class="acts"><button class="btn" type="submit" ${P.busy ? "disabled" : ""}>${t("portal.p2.pack_save")}</button><button class="btn ghost" type="button" data-act="p2packcancel">${t("portal.p2.cancel")}</button></div></form>`;
}
function vPacks() {
  const g = gate(false); if (g) return g;
  const packs = P.ov.packs || [];
  return `<div class="card"><h2>${t("portal.p2.packs_title")}</h2><p>${t("portal.p2.packs_intro")}</p><p class="small">${t("portal.p2.packs_no_free_text")}</p>
      ${packs.length ? `<ul class="plist small" id="p2-packs">${packs.map((k) => `<li><div class="grow"><b>${esc(k.label)}</b>${k.is_default ? ` <span class="chip good">${t("portal.p2.pack_default_chip")}</span>` : ""}<span class="small block">${packSummary(k)}</span></div>
        <button class="linkbtn" data-act="p2packedit" data-id="${esc(k.id)}">${t("portal.p2.edit")}</button><button class="linkbtn" data-act="p2packdel" data-id="${esc(k.id)}">${t("portal.p2.delete")}</button></li>`).join("")}</ul>` : `<p>${t("portal.p2.packs_none")}</p>`}
      ${P.edit ? "" : `<button class="btn ghost" data-act="p2packnew" ${packs.length >= 10 ? "disabled" : ""}>${t("portal.p2.pack_new")}</button>`}${msgHtml()}</div>
    ${P.edit ? packForm() : ""}`;
}

/* ---------- Certificates ---------- */
function vCerts() {
  const g = gate(false); if (g) return g;
  const ov = P.ov, own = isOwner(), lg = ov.logo, o = org();
  const logoState = t("portal.p2.logo_state." + (lg && ["pending", "approved", "rejected"].includes(lg.status) ? lg.status : "none"));
  const img = lg && lg.data && lg.status !== "rejected" ? `<img class="plogo" src="${esc(lg.data)}" alt="${t("portal.p2.logo_alt", { name: esc(o.name) })}" width="40" height="40">` : `<span class="plogo pinit" aria-hidden="true">${esc(String(o.name || "?").slice(0, 1).toUpperCase())}</span>`;
  return `<div class="card"><h2>${t("portal.p2.brand_title")}</h2><p>${t("portal.p2.brand_intro")}</p>
      <p><b>${ov.brand_certificates ? t("portal.p2.brand_on") : t("portal.p2.brand_off")}</b></p>
      ${ov.live ? "" : `<p class="small">${t("portal.p2.brand_pending")}</p>`}
      ${own ? `<button class="btn ${ov.brand_certificates ? "ghost" : ""}" data-act="p2brand" data-on="${ov.brand_certificates ? "0" : "1"}" ${!ov.live && !ov.brand_certificates ? "disabled" : ""}>${ov.brand_certificates ? t("portal.p2.brand_turn_off") : t("portal.p2.brand_turn_on")}</button>` : ownerNote()}
      <p class="small">${t("portal.p2.brand_people")}</p>
      <div class="pprev"><p class="small">${t("portal.p2.brand_preview")}</p><div class="pband" id="p2-brand-prev">${ov.logo_approved ? img : `<span class="plogo pinit" aria-hidden="true">${esc(String(o.name || "?").slice(0, 1).toUpperCase())}</span>`}<p><b>${t("portal.p2.issued_with", { name: esc(o.name) })}</b></p></div></div></div>
    <div class="card"><h2>${t("portal.p2.logo_title")}</h2><p class="small">${t("portal.p2.logo_intro")}</p>
      <div class="row wrap">${lg ? img : ""}<p id="p2-logo-state"><b>${logoState}</b>${lg && lg.status === "rejected" && lg.note ? `<span class="block">${t("portal.p2.logo_note", { note: esc(lg.note) })}</span>` : ""}</p></div>
      ${own ? `<form class="pform" data-form="p2logo" novalidate><div class="field"><label for="p2-logo-file">${t("portal.p2.logo_file")}</label><span class="hint" id="p2-logo-hint">${t("portal.p2.logo_hint")}</span><input type="file" id="p2-logo-file" accept="image/png,image/jpeg,image/webp" aria-describedby="p2-logo-hint"></div>
        <div class="acts"><button class="btn" type="submit" ${P.busy ? "disabled" : ""}>${t("portal.p2.logo_upload")}</button>${lg && ["pending", "approved"].includes(lg.status) ? `<button class="btn ghost" type="button" data-act="p2logowithdraw">${t("portal.p2.logo_withdraw")}</button>` : ""}</div></form>` : ownerNote()}
      ${msgHtml()}</div>`;
}
/* The logo is redrawn as a PNG here (no SVG, nothing from another site), at most 512 px, and must come out under
   100 KB; the server checks the PNG again and an admin approves it before it is used. */
async function logoPng(file) {
  if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) return null;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    if (img.naturalWidth < 32 || img.naturalHeight < 32) return null;
    for (const max of [512, 384, 256, 160]) {
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(32, Math.round(img.naturalWidth * s)), h = Math.max(32, Math.round(img.naturalHeight * s));
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
      cv.getContext("2d").drawImage(img, 0, 0, w, h);
      const b64 = cv.toDataURL("image/png").split(",")[1] || "";
      if (b64.length * 0.75 <= MAX_LOGO) return b64;
    }
    return null;
  } catch (e) { return null; } finally { URL.revokeObjectURL(url); }
}

/* ---------- Connections ---------- */
const evLabel = (e) => t("portal.p2.event." + e.replace(".", "_"));
function hookForm(w) {
  const evs = w ? w.events : EVENTS;
  return `<form class="pform" data-form="p2hook" novalidate>
    <div class="field"><label for="p2-url">${t("portal.p2.hook_url")}</label><span class="hint" id="p2-url-hint">${t("portal.p2.hook_url_hint")}</span><input type="url" id="p2-url" maxlength="300" value="${esc(w ? w.url : "")}" aria-describedby="p2-url-hint" autocomplete="off" required></div>
    <fieldset class="field"><legend>${t("portal.p2.hook_events")}</legend>${EVENTS.map((e) => `<label class="choice"><input type="checkbox" name="p2-ev" value="${e}" ${evs.includes(e) ? "checked" : ""}> ${evLabel(e)}</label>`).join("")}</fieldset>
    <button class="btn" type="submit" ${P.busy ? "disabled" : ""}>${w ? t("portal.p2.hook_save") : t("portal.p2.hook_create")}</button></form>`;
}
function vConnect() {
  const g = gate(false); if (g) return g;
  const ov = P.ov, w = ov.webhook, own = isOwner();
  const status = !w ? "" : w.active ? t("portal.p2.hook_on") : t("portal.p2.hook_off." + (w.disabled_reason || "by_owner"));
  const how = `<div class="card"><h2>${t("portal.p2.how_title")}</h2><p>${t("portal.p2.how_body")}</p>
      <pre class="p2code"><code>{"id":"…","type":"member.certificate_issued","created":"2026-12-01T10:00:00Z","member":"m_…"}</code></pre>
      <p>${t("portal.p2.how_sign")}</p><p class="small">${t("portal.p2.how_retry")}</p><p class="small">${t("portal.p2.how_privacy")}</p></div>`;
  if (!own) return `<div class="card"><h2>${t("portal.p2.hook_title")}</h2>${ownerNote()}${w ? `<p>${t("portal.p2.hook_status", { status: esc(status) })}</p>` : `<p>${t("portal.p2.hook_none")}</p>`}</div>${how}`;
  const secret = P.secret ? `<div class="card" id="p2-secret-card"><h2 id="p2-secret-h">${t("portal.p2.secret_title")}</h2><p class="alert" role="alert">${t("portal.p2.secret_once")}</p>
      <div class="field"><label for="p2-secret">${t("portal.p2.secret_label")}</label><input type="text" id="p2-secret" readonly value="${esc(P.secret)}" spellcheck="false"></div>
      <div class="acts"><button class="btn" data-act="p2secretcopy">${t("portal.copy_link")}</button><button class="btn ghost" data-act="p2secretdone">${t("portal.p2.secret_done")}</button></div></div>` : "";
  const list = P.deliveries || [];
  return `${secret}<div class="card"><h2>${t("portal.p2.hook_title")}</h2><p class="small">${t("portal.p2.hook_intro")}</p>
      ${ov.live ? "" : `<p class="small">${t("portal.p2.hook_pending")}</p>`}
      ${w ? `<dl class="p2dl"><dt>${t("portal.p2.hook_url")}</dt><dd><code>${esc(w.url)}</code></dd><dt>${t("portal.p2.hook_state")}</dt><dd id="p2-hook-state">${esc(status)}</dd>
        <dt>${t("portal.p2.hook_secret")}</dt><dd>${t("portal.p2.secret_hint", { hint: esc(w.secret_hint) })}${w.prev_until ? " " + t("portal.p2.secret_prev", { date: day(w.prev_until) }) : ""}</dd></dl>
        <div class="acts"><button class="btn ghost" data-act="p2rotate">${t("portal.p2.rotate")}</button><button class="btn ghost" data-act="p2test" ${w.active && ov.live ? "" : "disabled"}>${t("portal.p2.test")}</button>
          <button class="btn ghost" data-act="p2active" data-on="${w.active ? "0" : "1"}" ${!w.active && !ov.live ? "disabled" : ""}>${w.active ? t("portal.p2.turn_off") : t("portal.p2.turn_on")}</button><button class="btn ghost" data-act="p2hookdel">${t("portal.p2.delete")}</button></div>` : ""}
      ${ov.live ? hookForm(w) : ""}${msgHtml()}</div>
    ${w ? `<div class="card"><h2>${t("portal.p2.log_title")}</h2><p class="small">${t("portal.p2.log_note")}</p>
      ${list.length ? `<table class="ptable" id="p2-log"><caption class="sr">${t("portal.p2.log_title")}</caption><thead><tr><th scope="col">${t("portal.p2.col.when")}</th><th scope="col">${t("portal.p2.col.event")}</th><th scope="col">${t("portal.p2.col.member")}</th><th scope="col">${t("portal.col.status")}</th><th scope="col">${t("portal.p2.col.attempts")}</th></tr></thead>
        <tbody>${list.map((d) => `<tr><th scope="row">${day(d.created_at)}</th><td data-label="${t("portal.p2.col.event")}">${d.event === "ping" ? t("portal.p2.event.ping") : evLabel(d.event)}</td><td data-label="${t("portal.p2.col.member")}"><code>${esc(d.member_ref || "–")}</code></td>
          <td data-label="${t("portal.col.status")}">${t("portal.p2.dstatus." + d.status)}${d.last_code ? ` (${esc(d.last_code)})` : ""}</td><td data-label="${t("portal.p2.col.attempts")}">${esc(d.attempts)}</td></tr>`).join("")}</tbody></table>` : `<p>${t("portal.p2.log_none")}</p>`}</div>` : ""}
    ${how}`;
}

/* ---------- Actions and forms ---------- */
const val = (id) => (($("#" + id) || {}).value || "").trim();
const orgId = () => org().id;
async function after(msg, tab) { if (msg) say(msg, "good"); await loadOverview(); if (tab === "connect" && isOwner()) await loadDeliveries(); render(); }
const ACTIONS = {
  p2csv: () => exportCsv(),
  p2codescsv: () => {
    const c = P.codes; if (!c) return;
    saveFile(slug(org().name) + "-codes-" + slug(c.label) + "-" + today() + ".csv", csv(["n", "code", "link", "expires"], c.rows.map((r) => ({ n: r.n, code: r.code, link: r.link, expires: (r.expires_at || "").slice(0, 10) }))));
    c.saved = true;
  },
  p2codesdone: () => {
    if (P.codes && !P.codes.saved && typeof window.confirm === "function" && !window.confirm(t("portal.p2.codes_done_confirm"))) return;
    P.codes = null; render();
  },
  p2cancel: async (b) => {
    if (typeof window.confirm === "function" && !window.confirm(t("portal.p2.cancel_confirm"))) return;
    const r = await rpc("partners2_cancel_batch", { p_org: orgId(), p_batch: b.dataset.id });
    if (!r.ok) return fail(r);
    ST.dash = null; await after(t("portal.p2.cancelled_n", { n: r.data }));
  },
  p2packnew: () => { P.edit = { id: null, label: "", values: {}, checklist: [], is_default: !(P.ov.packs || []).length }; say(""); render(); focusOn("#p2-pack-h"); },
  p2packedit: (b) => {
    const k = (P.ov.packs || []).find((x) => x.id === b.dataset.id); if (!k) return;
    P.edit = { id: k.id, label: k.label, values: Object.assign({}, (k.fields || {}).values), checklist: ((k.fields || {}).checklist || []).slice(), is_default: k.is_default };
    say(""); render(); focusOn("#p2-pack-h");
  },
  p2packcancel: () => { P.edit = null; render(); },
  p2packdel: async (b) => {
    if (typeof window.confirm === "function" && !window.confirm(t("portal.p2.pack_delete_confirm"))) return;
    const r = await rpc("partners2_delete_pack", { p_org: orgId(), p_id: b.dataset.id });
    if (!r.ok) return fail(r);
    await after(t("portal.p2.pack_deleted"));
  },
  p2brand: async (b) => {
    const r = await rpc("partners2_set_branding", { p_org: orgId(), p_on: b.dataset.on === "1" });
    if (!r.ok) return fail(r);
    await after(b.dataset.on === "1" ? t("portal.p2.brand_on") : t("portal.p2.brand_off"));
  },
  p2logowithdraw: async () => {
    if (typeof window.confirm === "function" && !window.confirm(t("portal.p2.logo_withdraw_confirm"))) return;
    const r = await rpc("partners2_withdraw_logo", { p_org: orgId() });
    if (!r.ok) return fail(r);
    await after(t("portal.p2.logo_withdrawn"));
  },
  p2secretcopy: async () => { try { await navigator.clipboard.writeText(P.secret || ""); flash(t("portal.copied"), "good"); } catch (e) { const i = $("#p2-secret"); if (i) i.select(); flash(t("portal.copy_by_hand"), "info"); } },
  p2secretdone: () => { P.secret = null; render(); },
  p2rotate: async () => {
    if (typeof window.confirm === "function" && !window.confirm(t("portal.p2.rotate_confirm"))) return;
    const r = await rpc("partners2_rotate_secret", { p_org: orgId() });
    if (!r.ok) return fail(r);
    P.secret = r.data; await after(""); focusOn("#p2-secret-h");
  },
  p2test: async () => {
    const r = await rpc("partners2_test_webhook", { p_org: orgId() });
    if (!r.ok) return fail(r);
    await after(t("portal.p2.test_queued"), "connect");
  },
  p2active: async (b) => {
    const r = await rpc("partners2_webhook_active", { p_org: orgId(), p_on: b.dataset.on === "1" });
    if (!r.ok) return fail(r);
    await after(b.dataset.on === "1" ? t("portal.p2.hook_on") : t("portal.p2.hook_off.by_owner"), "connect");
  },
  p2hookdel: async () => {
    if (typeof window.confirm === "function" && !window.confirm(t("portal.p2.hook_delete_confirm"))) return;
    const r = await rpc("partners2_delete_webhook", { p_org: orgId() });
    if (!r.ok) return fail(r);
    P.deliveries = null; P.secret = null; await after(t("portal.p2.hook_deleted"));
  }
};
const FORMS = {
  p2codes: async () => {
    const label = val("p2-label"), count = parseInt(val("p2-count"), 10);
    if (!label || !(count >= 1 && count <= 200)) return flash(t("portal.p2.err.invalid_input"), "bad");
    P.busy = true; flash(t("portal.p2.working"), "info");
    const r = await rpc("partners2_create_codes", { p_org: orgId(), p_count: count, p_label: label, p_pack: val("p2-pack") || null });
    if (!r.ok) return fail(r);
    const site = new URL("../", location.href).href;
    P.codes = { label, rows: (r.data || []).map((x) => ({ n: x.n, code: x.code, expires_at: x.expires_at, link: site + "#partner=" + x.code })), saved: false };
    P.busy = false; ST.dash = null; await after(""); focusOn("#p2-codes-h");
  },
  p2emails: async () => {
    const label = val("p2-elabel");
    if (!P.rows || !P.rows.length) return flash(P.rowsNote || t("portal.p2.emails_file_none"), "bad");
    if (!($("#p2-consent") || {}).checked) return flash(t("portal.p2.err.email_consent"), "bad");
    if (!label) return flash(t("portal.p2.err.invalid_input"), "bad");
    P.busy = true; flash(t("portal.p2.working"), "info");
    const r = await rpc("partners2_email_invites", { p_org: orgId(), p_rows: P.rows, p_consent: true, p_label: label, p_pack: val("p2-epack") || null, p_locale: LOCALES.includes(val("p2-locale")) ? val("p2-locale") : "en" });
    if (!r.ok) return fail(r);
    P.busy = false; P.emailResult = r.data; P.rows = null; P.rowsNote = ""; ST.dash = null;
    await after(""); focusOn("#p2-email-out");
  },
  p2pack: async () => {
    const values = {}; for (const f of fieldsOf()) { const v = val("p2-f-" + f); if (v) values[f] = v; }
    const checklist = [...document.querySelectorAll('input[name="p2-c"]:checked')].map((x) => x.value);
    const fields = {}; if (Object.keys(values).length) fields.values = values; if (checklist.length) fields.checklist = checklist;
    if (!val("p2-plabel") || !Object.keys(fields).length) return flash(t("portal.p2.pack_empty"), "bad");
    P.busy = true;
    const r = await rpc("partners2_save_pack", { p_org: orgId(), p_id: P.edit && P.edit.id, p_label: val("p2-plabel"), p_fields: fields, p_default: !!($("#p2-pdefault") || {}).checked });
    if (!r.ok) return fail(r);
    P.busy = false; P.edit = null; await after(t("portal.p2.pack_saved"));
  },
  p2logo: async () => {
    const input = $("#p2-logo-file"), file = input && input.files && input.files[0];
    if (!file) return flash(t("portal.p2.logo_choose"), "bad");
    P.busy = true; flash(t("portal.p2.working"), "info");
    const b64 = await logoPng(file);
    if (!b64) return fail({ code: "logo_invalid" });
    const r = await rpc("partners2_upload_logo", { p_org: orgId(), p_png_base64: b64 });
    if (!r.ok) return fail(r);
    P.busy = false; await after(t("portal.p2.logo_sent"));
  },
  p2hook: async () => {
    const url = val("p2-url"), events = [...document.querySelectorAll('input[name="p2-ev"]:checked')].map((x) => x.value);
    if (!/^https:\/\//i.test(url)) return flash(t("portal.p2.err.invalid_url"), "bad");
    if (!events.length) return flash(t("portal.p2.hook_pick_event"), "bad");
    P.busy = true;
    const r = await rpc("partners2_set_webhook", { p_org: orgId(), p_url: url, p_events: events });
    if (!r.ok) return fail(r);
    P.busy = false;
    if (r.data) { P.secret = r.data; await after("", "connect"); focusOn("#p2-secret-h"); } else await after(t("portal.saved"), "connect");
  }
};

/* ---------- Hooking into the portal ---------- */
export function install() {
  EXT.tabs.push(...TABS2);
  Object.assign(EXT.views, { cohort: vCohort, bulk: vBulk, packs: vPacks, certs: vCerts, connect: vConnect });
  Object.assign(EXT.actions, ACTIONS);
  Object.assign(EXT.forms, FORMS);
  EXT.activity.push(...ACTIVITY2);
  EXT.noLink = (code) => !!(P.ov && Array.isArray(P.ov.bulk_codes) && P.ov.bulk_codes.includes(code));
  EXT.clear.push(reset);
  EXT.input.push((e) => { if (e.target.id === "p2-file" && e.type === "change") { readFile(e.target); return true; } return e.target.id === "p2-file"; });
  EXT.load.push(async (tab) => {
    if (tab !== "people" && !TABS2.includes(tab)) return;
    if (tab !== "bulk") P.codes = null;
    if (tab !== "connect") P.secret = null;
    if (tab !== "packs") P.edit = null;
    if (tab !== "bulk") P.emailResult = null;
    await loadOverview();
    if (!P.ov) return;
    if (tab === "cohort" && P.ov.live && !P.ov.licence_needed) await loadCohort();
    if (tab === "connect" && isOwner() && P.ov.webhook) await loadDeliveries();
  });
  if (TABS2.includes(ST.tab)) loadTab();
}
