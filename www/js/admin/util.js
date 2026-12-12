/* Helpers for the admin console that need no browser: CSV (safe to open in a spreadsheet), the response-time target,
   dates and escaping. Tested in tests/admin-api.test.mjs. */

/* The moderation response target (hours). Same figure as docs/moderation-policy.md and www/support.html. */
export const SLA_HOURS = 24;
/* Report reasons read before anything else (they may mean someone is at risk). */
export const PRIORITY_REASONS = ["unsafe", "under_18", "home_address"];

export const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* Markup built on purpose. html`<b>${name}</b> loses access` escapes every value put in (a value that is itself
   html`...` goes in as it is; an array is joined), and marks the result as safe to insert. The console's dialog
   (ask(): intro and confirmLabel) inserts only such values as HTML: a plain string is shown as text. */
class SafeHtml { constructor(s) { this.html = s; } toString() { return this.html; } }
const part = (v) => (v instanceof SafeHtml ? v.html : Array.isArray(v) ? v.map(part).join("") : esc(v));
export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += part(vals[i]) + strings[i + 1];
  return new SafeHtml(out);
}
export const isHtml = (v) => v instanceof SafeHtml;
/* A dialog's text or html`...` value, ready to insert. */
export const textOrHtml = (v) => (v == null ? "" : part(v));

/* One CSV cell. A value starting with = + - @ tab or carriage return could run as a formula in Excel or Sheets, so it
   gets a leading apostrophe; every cell is quoted. */
export function csvCell(v) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
export function toCsv(columns, rows) {
  return "﻿" + [columns].concat(rows).map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/* The waitlist CSV for emailing: ONLY people who agreed to marketing, one row per email (the newest sign-up wins). */
export const WAITLIST_COLUMNS = ["email", "first_name", "nation", "plans_when", "signed_up"];
export function waitlistCsv(rows) {
  const seen = new Map();
  for (const r of rows || []) {
    if (r.marketing_consent !== true) continue;
    const k = String(r.email || "").trim().toLowerCase(); if (!k) continue;
    const prev = seen.get(k);
    if (!prev || String(r.created_at) > String(prev.created_at)) seen.set(k, r);
  }
  const out = [...seen.values()].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    .map((r) => [String(r.email).trim().toLowerCase(), r.first_name || "", r.nation || "", r.plans_when || "", r.created_at || ""]);
  return { text: toCsv(WAITLIST_COLUMNS, out), rows: out.length };
}

/* How a report stands against the response target: { hours (age), left (hours to the target, negative when late),
   overdue, label }. */
export function sla(createdAt, now = Date.now(), hours = SLA_HOURS) {
  const age = (now - Date.parse(createdAt)) / 3600e3;
  const left = hours - age;
  const fmt = (h) => (Math.abs(h) < 1 ? Math.max(1, Math.round(Math.abs(h) * 60)) + " min" : Math.round(Math.abs(h)) + " h");
  return { hours: age, left, overdue: left < 0, label: left < 0 ? "Overdue by " + fmt(left) : "Due in " + fmt(left) };
}

/* "11 Dec 2026, 14:05" in UK time. */
export function when(iso) {
  const d = new Date(iso);
  if (!iso || isNaN(d)) return "";
  return d.toLocaleString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
export function day(iso) {
  const d = new Date(iso);
  if (!iso || isNaN(d)) return "";
  return d.toLocaleDateString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" });
}

/* A file name part from free text. */
export const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "x";
