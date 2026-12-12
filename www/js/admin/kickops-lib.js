/* Helpers for the console's Campaign tab (js/admin/kickops.js) that need no browser: the fulfilment checklist, the
   dashboard's figures, the CSV downloads, whether the email Worker may be used, and the campaign updates file
   (www/data/campaign-updates.json). Tested in tests/kickops.js. Nothing here talks to Kickstarter. */
import { toCsv } from "./util.js";

/* The fulfilment checklist (docs/kickstarter-operations.md has the why of each). Ids are stored with who ticked them
   and when (admin_kickops_checklist; ids must match ^[a-z0-9-]{2,40}$). */
export const CHECKLIST = [
  ["Before launch", [
    ["legal-review", "Privacy notice, email consent wording and retention periods checked by the lawyer (LEGAL items in docs/legal-review-list.md)"],
    ["vat-advice", "VAT and income treatment of pledges checked with an accountant"],
    ["tiers-final", "Tiers and prices in data/backers.json match the Kickstarter page"],
    ["email-ready", "Email Worker set up and tested with the log provider, then the real one (docs/emails.md)"],
    ["launch-email", "\"We are live\" email sent to the Tell me when it launches list"]]],
  ["After the campaign", [
    ["funds-in", "Funds received from Kickstarter; funded total entered here"],
    ["survey-sent", "Backer survey sent on Kickstarter (credit name, rescue to sponsor, household emails)"],
    ["report-imported", "Backer report exported from Kickstarter and imported in Backers (re-import after the survey closes)"],
    ["refunds-revoked", "Refunded or dropped pledges revoked in Backers"],
    ["codes-sent", "Every backer with an email has a code (emailed, or mail-merged from the CSV)"],
    ["bounces-checked", "Bounced and failed emails followed up (Kickstarter message, new code)"],
    ["names-approved", "Credit names approved or rejected in Backers"],
    ["licences-given", "Sponsored rescue licences given in Backers"],
    ["early-access", "Early access to test versions sent to founding backers"],
    ["emails-deleted", "Backer emails deleted once every code is sent (Backers, Delete all backer emails)"],
    ["files-deleted", "Downloaded CSV files deleted from laptops and mail tools"]]]
];
export const CHECK_IDS = CHECKLIST.flatMap(([, items]) => items.map(([id]) => id));

export const STAGES = [
  ["all", "Everyone"], ["imported", "Imported, no code yet"], ["issued", "Code issued, not emailed"], ["queued", "Email waiting to send"],
  ["emailed", "Emailed, not redeemed"], ["redeemed", "Redeemed"], ["revoked", "Revoked"], ["flagged", "Bounced, failed or suppressed"]
];
export const STAGE_LABEL = Object.fromEntries(STAGES);
export const WHY = { revoked: "revoked", redeemed: "already redeemed", no_email: "no email address", suppressed: "address on the suppression list (bounced, complained or asked not to be emailed)",
  already_queued: "an email is already waiting", not_confirmed: "email not confirmed", unsubscribed: "unsubscribed since signing up" };

const num = (v) => (typeof v === "number" ? v : Number(v || 0)) || 0;
export const gbp = (n) => "£" + num(n).toLocaleString("en-GB", { minimumFractionDigits: num(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });
const pct = (a, b) => (b > 0 ? Math.round((1000 * a) / b) / 10 : 0);

/* The dashboard's headline figures from admin_kickops_dashboard() and the goal in data/backers.json. */
export function figures(d, goal) {
  const c = (d && d.campaign) || {}, imp = (d && d.imported) || {}, tiers = (d && d.tiers) || [];
  const funded = c.funded_gbp == null ? null : num(c.funded_gbp);
  const backers = tiers.reduce((s, t) => s + num(t.backers), 0);
  const redeemed = tiers.reduce((s, t) => s + num(t.redeemed), 0);
  return {
    goal: num(goal), funded, fundedPct: funded == null || !goal ? null : pct(funded, goal), fundedBackers: c.funded_backers == null ? null : num(c.funded_backers),
    fundedSource: c.funded_source || null, fundedAt: c.funded_at || null,
    imported: num(imp.backers), importedGbp: num(imp.pledged_gbp), otherCurrency: num(imp.other_currency), noPledge: num(imp.no_pledge), late: num(imp.late),
    backers, redeemed, redemptionPct: pct(redeemed, backers)
  };
}

/* The outstanding items, as [count, text, where] for the ones that are not zero. */
export function outstanding(d) {
  const o = (d && d.outstanding) || {}, f = (d && d.flags) || {};
  return [
    [num(o.no_code), "backer(s) imported with no code yet", "Send the rewards: Imported, no code yet"],
    [num(o.not_emailed), "backer(s) with a code that was not emailed (fine if you mail-merged it)", "Send the rewards: Code issued"],
    [num(o.queued), "email(s) waiting for the email Worker", "They go at 10 a minute"],
    [num(f.bounced) + num(f.failed), "backer(s) whose email bounced or failed", "Send the rewards: Bounced, failed or suppressed"],
    [num(f.suppressed), "unredeemed backer(s) whose address is on the suppression list", "Message them on Kickstarter instead"],
    [num(o.no_email), "backer(s) with no email address", "Message them on Kickstarter, or re-import after the survey"],
    [num(o.credits_pending), "credit name(s) waiting for approval", "Backers tab"],
    [num(o.licences_to_give), "sponsored rescue licence(s) to give", "Backers tab"],
    [num(o.emails_held), "backer email address(es) still held", "Delete them in Backers once every code is sent"]
  ].filter(([n]) => n > 0);
}

/* Status CSV (no codes): one row per backer, for the owner's records and the mailing tool's suppression. */
export const STATUS_COLUMNS = ["backer", "tier", "email", "stage", "pledge", "currency", "source", "emailed", "redeemed", "flag"];
export function statusCsv(rows, tierName = (x) => x) {
  const out = (rows || []).map((r) => [r.ref, tierName(r.tier), r.email || "", r.stage, r.pledge == null ? "" : r.pledge, r.currency || "", r.source || "",
    r.emailed_at ? String(r.emailed_at).slice(0, 10) : "", r.redeemed_at ? String(r.redeemed_at).slice(0, 10) : "", r.flag || (r.suppressed ? "suppressed" : "")]);
  return { text: toCsv(STATUS_COLUMNS, out), rows: out.length };
}

/* The launch list CSV: only the people who may get the launch email (confirmed, not suppressed or unsubscribed). */
export const LAUNCH_COLUMNS = ["email", "first_name", "signed_up", "confirmed", "news_and_tips"];
export function launchCsv(rows) {
  const out = (rows || []).filter((r) => r.eligible === true).map((r) => [String(r.email || "").trim().toLowerCase(), r.first_name || "",
    String(r.created_at || "").slice(0, 10), String(r.confirmed_at || "").slice(0, 10), r.marketing_consent ? "yes" : "no"]);
  return { text: toCsv(LAUNCH_COLUMNS, out), rows: out.length };
}

/* Which backers an "Email codes" press includes: no code yet or a code that was not emailed, with an address that is
   not suppressed. At most 500 (the database's limit for one action). Someone already emailed gets a new code only one
   at a time (Resend). */
export function emailable(rows) {
  return (rows || []).filter((r) => ["imported", "issued"].includes(r.stage) && r.email && !r.suppressed).slice(0, 500);
}
/* Which backers "Download codes" includes. Showing everyone: only those with no code yet, so nobody's emailed or
   mail-merged code is replaced by accident. Showing one stage (a lost file, the bounced ones): everyone shown who has
   not redeemed and is not revoked. */
export const issuable = (rows, stage = "all") => (rows || []).filter((r) => (stage === "all" ? r.stage === "imported" : !["redeemed", "revoked"].includes(r.stage)));

/* May the console ask the email Worker to send? config.js must have emailUrl and the emails flag, and the Worker's
   /health must say sending is on. health: { ok, sending } from GET /health, or null before it is checked. */
export function emailGate(cfg, health) {
  const c = cfg || {};
  if (!c.emailUrl) return { ok: false, why: "The email Worker is not set up (emailUrl in config.js is empty). Use the CSV for a mail-merge instead." };
  if (!(c.flags && c.flags.emails === true)) return { ok: false, why: "Emails are switched off (flags.emails in config.js). Use the CSV for a mail-merge instead." };
  if (!health) return { ok: false, why: "Checking the email Worker…" };
  if (!health.ok) return { ok: false, why: "The email Worker did not answer its health check. See Service health." };
  if (health.sending !== true) return { ok: false, why: "The email Worker is not sending (SENDING is off in its settings). Nothing would go out." };
  return { ok: true, why: "" };
}

/* ---------- Campaign updates (www/data/campaign-updates.json) ---------- */
/* { version: 1, about, items: [{ id, date (YYYY-MM-DD), kind: "update" | "stretch", title, text, goal (stretch goals:
   whole pounds), reached (stretch goals) }] }, newest first. Shown on back.html and supporters.html only while the
   backers flag is on. */
export const UPDATE_KINDS = [["update", "Update"], ["stretch", "Stretch goal"]];
export function cleanUpdate(x, i = 0) {
  const s = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(x && x.date)) ? x.date : "";
  const kind = x && x.kind === "stretch" ? "stretch" : "update";
  const out = { id: s(x && x.id, 40).replace(/[^a-z0-9-]/gi, "").toLowerCase() || `u${i + 1}`, date, kind, title: s(x && x.title, 120), text: s(x && x.text, 1000) };
  if (kind === "stretch") { const g = Math.round(Number(x && x.goal)); out.goal = isFinite(g) && g > 0 && g < 10000000 ? g : null; out.reached = !!(x && x.reached); }
  return out;
}
/* Problems with one update, for the form: [] when it is fine. */
export function updateProblems(u) {
  const p = [];
  if (!u.title) p.push("Give it a title.");
  if (!u.date) p.push("Give a date (YYYY-MM-DD).");
  if (!u.text && u.kind === "update") p.push("Write the update.");
  if (u.kind === "stretch" && !u.goal) p.push("A stretch goal needs an amount in pounds.");
  return p;
}
export function updatesFile(items) {
  const list = (items || []).map(cleanUpdate).filter((u) => !updateProblems(u).length)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const ids = new Set();
  for (const u of list) { let id = u.id, n = 2; while (ids.has(id)) id = `${u.id}-${n++}`; u.id = id; ids.add(id); }
  return JSON.stringify({ version: 1, about: UPDATES_ABOUT, items: list }, null, 2) + "\n";
}
export const UPDATES_ABOUT = "Campaign updates and stretch goals for back.html and supporters.html, newest first. Shown only while the backers flag is on in config.js. Edit in the admin console (Campaign tab, Campaign updates), download, replace this file and deploy. English only, like the pages. kind: update or stretch; goal: whole pounds (stretch goals); reached: true once the funded total passes it. Never put backers' names, emails or amounts here.";
