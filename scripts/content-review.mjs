#!/usr/bin/env node
/* Content review: send content to reviewers and record what they decide. Git stays the source of truth: every
   status change is a change to www/content, made by this script and committed like any other change.
   See docs/content-review.md (the workflow) and docs/reviewer-guide.md (for reviewers).

     node scripts/content-review.mjs export [--out DIR]            review packs (HTML) and sheets (CSV) per area
     node scripts/content-review.mjs mark-in-review [--pack a,b] [--role vet]
                                                                    set draft items to in_review once they are sent
     node scripts/content-review.mjs import SHEET.csv [--reviewer "Name"] [--role vet] [--date 2026-12-20]
                                    [--dry-run] [--no-open] [--summary FILE]
                                                                    record a filled-in sheet: statuses, review log
     node scripts/content-review.mjs check [--launch]               CI: coverage, and fail if launch is blocked
     node scripts/content-review.mjs coverage                       counts per status per area
     node scripts/content-review.mjs refresh                        recompute every status from the review log

   Common options: --content DIR (default www/content), --locale en, --config FILE (default www/config.js). */
import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import * as L from "./review/lib.mjs";
import { context, esc, indexHtml, markdown, packHtml, packList, packOf, sourcesHtml, view, viewText } from "./review/render.mjs";

/* ---------- Arguments ---------- */
export function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { o._.push(a); continue; }
    const [k, v] = a.slice(2).split("=");
    if (v !== undefined) o[k] = v;
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--") && !["dry-run", "no-open", "launch", "mark-in-review"].includes(k)) o[k] = argv[++i];
    else o[k] = true;
  }
  return o;
}

const today = () => new Date().toISOString().slice(0, 10);

/* ---------- Export ---------- */
function rowFor(u, v, ctx, src, pack) {
  return { id: u.ref, pack: pack.file, context: ctx.title, shows_as: v.shows, text: viewText(v), correct_answer: v.answer || "", explanation: v.explain || "",
    reviewer_needed: u.roles.join(" + "), blocks_launch: u.blocking ? "yes" : "no", status: u.status, version: u.version,
    sources: src.links.map((l) => l.url).join(" ") || (src.named.length ? "named, no link: " + src.named.join(", ") : src.factual ? "none given" : ""),
    decision: "", comment: "", suggested_source: "", reviewer_name: "", reviewer_role: "", review_date: "" };
}

export async function exportPacks(opts = {}) {
  const { P, content, units } = await L.collect(opts.content, opts.locale);
  const out = path.resolve(opts.out || path.join(L.REPO, "review-packs"));
  const log = L.readLog(opts.content), byRef = L.indexLog(log);
  const generated = opts.date || today(), version = L.gitVersion();
  const packs = packList(P, content, units);
  for (const d of ["packs", "sheets", "briefs"]) fs.mkdirSync(path.join(out, d), { recursive: true });

  const rowsBy = {};
  for (const u of units) {
    const pack = packs.find((p) => p.id === packOf(u));
    const v = view(u, content), ctx = context(u, content), src = L.sourceInfo(P, u);
    (rowsBy[pack.id] = rowsBy[pack.id] || []).push({ u, v, ctx, src, prev: byRef.get(u.ref) || [], csv: rowFor(u, v, ctx, src, pack) });
  }
  const sortRows = (list) => list.sort((a, b) => a.ctx.rank - b.ctx.rank || a.ctx.order - b.ctx.order);
  const meta = { ROLES: P.ROLES, generated, version, packs: packs.length, columns: L.COLUMNS };
  for (const p of packs) {
    const rows = sortRows(rowsBy[p.id]);
    fs.writeFileSync(path.join(out, "packs", p.file + ".html"), packHtml(p, rows, meta));
    fs.writeFileSync(path.join(out, "sheets", p.file + ".csv"), L.toCsv([L.COLUMNS].concat(rows.map((r) => L.COLUMNS.map((c) => r.csv[c])))));
    p.count = rows.length; p.blocking = rows.filter((r) => r.u.blocking).length;
    p.roles = {}; for (const r of rows) for (const role of r.u.roles) p.roles[role] = (p.roles[role] || 0) + 1;
  }
  const all = packs.flatMap((p) => rowsBy[p.id]);
  const counts = { total: units.length, blocking: units.filter((u) => u.blocking).length, roles: {} };
  const hoursBy = {};
  for (const role of Object.keys(P.ROLES)) {
    const mine = all.filter((r) => r.u.roles.includes(role));
    counts.roles[role] = mine.length;
    if (!mine.length) continue;
    const packsFor = packs.filter((p) => p.roles[role]);
    hoursBy[role] = { packs: packsFor.length, hours: L.hours(mine.map((r) => r.u), role, packsFor.length), items: mine.length, byPack: packsFor.map((p) => ({ p, n: p.roles[role], hours: L.hours(rowsBy[p.id].filter((r) => r.u.roles.includes(role)).map((r) => r.u), role, 1, false) })) };
    fs.writeFileSync(path.join(out, "sheets", "for-" + role + ".csv"), L.toCsv([L.COLUMNS].concat(mine.map((r) => L.COLUMNS.map((c) => r.csv[c])))));
  }
  fs.writeFileSync(path.join(out, "index.html"), indexHtml({ ROLES: P.ROLES, packs, hoursBy, counts, generated, version }));
  const guide = fs.readFileSync(path.join(L.REPO, "docs/reviewer-guide.md"), "utf8");
  fs.writeFileSync(path.join(out, "reviewer-guide.md"), guide);
  fs.writeFileSync(path.join(out, "reviewer-guide.html"), markdown(guide, "Pawprentice: reviewer guide"));
  const rep = L.sourcesReport(P, units);
  fs.writeFileSync(path.join(out, "sources-report.html"), sourcesHtml(rep, generated));
  const template = fs.readFileSync(path.join(L.REPO, "docs/reviewer-brief-template.md"), "utf8");
  for (const [role, h] of Object.entries(hoursBy)) fs.writeFileSync(path.join(out, "briefs", "brief-" + role + ".md"), brief(template, P, role, h, { generated, version, counts }));
  const summary = summaryMd(P, packs, counts, hoursBy, rep, units, { generated, version });
  fs.writeFileSync(path.join(out, "summary.md"), summary);
  return { out, packs, counts, hoursBy, summary };
}

function brief(template, P, role, h, meta) {
  const table = ["| Pack | Items for you | Estimated hours |", "|---|---:|---:|"].concat(h.byPack.map((x) => `| ${x.p.n}. ${x.p.title} | ${x.n} | ${x.hours} |`)).join("\n");
  const vals = { role: P.ROLES[role], role_id: role, items: h.items, hours: h.hours, packs: h.packs, pack_table: table, generated: meta.generated, version: meta.version || "", rate: `${L.RATES[role][0]} minutes an item plus reading at ${L.RATES[role][1]} words a minute, ${L.OVERHEAD.start} minutes to start and ${L.OVERHEAD.perPack} minutes a pack` };
  return template.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vals ? String(vals[k]) : m));
}

function summaryMd(P, packs, counts, hoursBy, rep, units, meta) {
  const cov = L.coverage(P, units);
  const lines = [`# Pawprentice content review: first packs`, "", `Made ${meta.generated}${meta.version ? " from app version " + meta.version : ""}. ${counts.total} items in ${packs.length} packs; ${counts.blocking} must be approved before launch.`, "",
    "## Estimated review hours", "", "| Reviewer | Items | Packs | Estimated hours |", "|---|---:|---:|---:|"];
  for (const [r, h] of Object.entries(hoursBy)) lines.push(`| ${P.ROLES[r]} | ${h.items} | ${h.packs} | ${h.hours} |`);
  lines.push("", `Hours are estimates from item counts and word counts: per item, a fixed time plus reading at a set speed (vet and behaviourist ${L.RATES.vet[0]} min + ${L.RATES.vet[1]} words/min, legal ${L.RATES.legal[0]} min + ${L.RATES.legal[1]} words/min, native speaker ${L.RATES.native[0]} min + ${L.RATES.native[1]} words/min), plus ${L.OVERHEAD.start} minutes to start and ${L.OVERHEAD.perPack} minutes a pack. Items needing two reviewers count for both. Hours per pack below leave out the start time, so they add up to a little less.`, "",
    "## Packs", "", "| Pack | Items | " + Object.values(P.ROLES).join(" | ") + " | Blocks launch |", "|---|---:|" + Object.keys(P.ROLES).map(() => "---:|").join("") + "---:|");
  for (const p of packs) lines.push(`| ${p.n}. ${p.title} | ${p.count} | ${Object.keys(P.ROLES).map((r) => p.roles[r] || "").join(" | ")} | ${p.blocking} |`);
  if (hoursBy.legal) {
    lines.push("", "## Legal review by place", "", "The UK law (lessons 3 and 4, the law questions in the test, the handover checklist) can go to one UK lawyer. Each other place needs someone who knows its law, or a check against the official source.", "", "| Pack | Items | Estimated hours |", "|---|---:|---:|");
    for (const x of hoursBy.legal.byPack) lines.push(`| ${x.p.n}. ${x.p.title} | ${x.n} | ${x.hours} |`);
  }
  lines.push("", "## Status now", "", L.coverageMarkdown(cov), "", "## Sources", "",
    `${rep.withLinks} items cite a source link. ${rep.namedOnly.length} name a source in the text without a link. ${rep.unsourced.length} make a factual claim with no source at all. See sources-report.html.`, "");
  return lines.join("\n");
}

/* ---------- Mark as sent ---------- */
export async function markInReview(opts = {}) {
  const { content, files, units } = await L.collect(opts.content, opts.locale);
  const packs = opts.pack ? String(opts.pack).split(",") : null, role = opts.role ? L.roleOf(opts.role) : "";
  if (opts.role && !role) throw new Error("Unknown role " + opts.role);
  const changed = new Set(); let n = 0;
  for (const u of units) {
    if (u.status !== "draft") continue;
    if (packs && !packs.includes(packOf(u)) && !packs.includes(u.area)) continue;
    if (role && !u.roles.includes(role)) continue;
    u.item.status = "in_review"; changed.add(u.file); n++;
  }
  for (const f of changed) L.writeJson(files[f], content[f]);
  return { n, files: [...changed] };
}

/* ---------- Import ---------- */
/* Validates every row first. Any error stops the import and nothing is written. Rows for items whose text has
   changed since the sheet was made are skipped (with a warning): those need reviewing again. */
export async function importSheet(sheetFile, opts = {}) {
  const { P, content, files, units } = await L.collect(opts.content, opts.locale);
  const byRef = new Map(units.map((u) => [u.ref, u]));
  const text = fs.readFileSync(sheetFile, "utf8");
  const errors = [], warnings = [], skipped = [], take = [];
  let sheet;
  try { sheet = L.sheetObjects(text); } catch (e) { return { errors: [e.message], warnings, skipped, entries: [], changes: [] }; }
  for (const need of ["id", "decision", "version"]) if (!sheet.header.includes(need)) errors.push(`The sheet has no "${need}" column. Use the sheet that came with the pack, or the file the pack downloads.`);
  if (errors.length) return { errors, warnings, skipped, entries: [], changes: [] };
  const optRole = opts.role ? L.roleOf(opts.role) : "";
  if (opts.role && !optRole) errors.push(`--role ${opts.role} is not a reviewer role (vet, behaviourist, legal or native)`);
  const optDate = opts.date ? L.isoDate(opts.date) : null;
  if (opts.date && !optDate) errors.push(`--date ${opts.date} is not a date (use 2026-12-20)`);
  const seen = new Set(), now = today();
  for (const r of sheet.rows) {
    const at = `line ${r._line}`;
    const decision = L.decisionOf(r.decision), comment = r.comment || "", source = r.suggested_source || "";
    if (decision === "" && !comment && !source) continue;
    const where = `${at} (${r.id || "no id"})`;
    if (decision === null) { errors.push(`${where}: decision "${r.decision}" is not approve, change or reject`); continue; }
    const u = byRef.get(r.id);
    if (!u) { errors.push(`${where}: no content item has this id`); continue; }
    const name = r.reviewer_name || opts.reviewer || "", ini = L.initials(name);
    const role = r.reviewer_role ? L.roleOf(r.reviewer_role) : optRole;
    if (!ini) errors.push(`${where}: no reviewer name (fill in reviewer_name, or use --reviewer)`);
    if (!role) errors.push(`${where}: ${r.reviewer_role ? `role "${r.reviewer_role}" is not vet, behaviourist, legal or native` : "no reviewer role (fill in reviewer_role, or use --role)"}`);
    const date = r.review_date ? L.isoDate(r.review_date) : optDate || now;
    if (!date) errors.push(`${where}: review date "${r.review_date}" is not a date`);
    else if (date > now) errors.push(`${where}: review date ${date} is in the future`);
    if ((decision === "change" || decision === "reject") && !comment) errors.push(`${where}: "${decision}" needs a comment saying what is wrong`);
    if (source && !/^https?:\/\/\S+$/.test(source)) errors.push(`${where}: suggested source "${source}" is not a web address`);
    const key = r.id + "|" + role;
    if (seen.has(key)) errors.push(`${where}: this item appears twice for the same reviewer role`);
    seen.add(key);
    if (!r.version) { errors.push(`${where}: the version is empty`); continue; }
    if (r.version !== u.version) { skipped.push({ u, row: r, decision }); warnings.push(`${where}: the item has changed since this sheet was made (sheet ${r.version}, now ${u.version}); not recorded, send it again`); continue; }
    const why = decision === "approve" && P.notReady ? P.notReady(u) : "";
    if (why) { errors.push(`${where}: cannot be approved: ${why}`); continue; }
    if (role && decision && !u.roles.includes(role)) warnings.push(`${where}: this item does not need a ${role} review; the decision is logged as a comment and does not change its status`);
    take.push({ u, decision: decision || "comment", comment, source, role, ini, date });
  }
  if (errors.length) return { errors, warnings, skipped, entries: [], changes: [] };

  const log = L.readLog(opts.content);
  const ids = new Set((log.items || []).map((e) => e.id));
  const entries = take.map((t) => {
    const base = `${t.date}-${t.role}-${t.ini}-${t.u.ref}`;
    let id = base, n = 2; while (ids.has(id)) id = base + "~" + n++;
    ids.add(id);
    const e = { id, ref: t.u.ref, decision: t.role && !t.u.roles.includes(t.role) && t.decision !== "comment" ? "comment" : t.decision, comment: t.comment, version: t.u.version, role: t.role, status: "", reviewer: L.reviewerLabel(t.ini, t.role), reviewedAt: t.date };
    if (t.decision !== e.decision) e.said = t.decision;
    if (t.source) e.suggestedSource = t.source;
    return e;
  });
  log.items = (log.items || []).concat(entries);
  const idx = L.indexLog(log), changes = [], touched = new Set();
  for (const u of new Set(take.map((t) => t.u))) {
    const s = L.statusFromLog(u, idx.get(u.ref));
    const before = u.item.status;
    if (s) { u.item.status = s.status; u.item.reviewer = s.reviewer; u.item.reviewedAt = s.reviewedAt; touched.add(u.file); }
    changes.push({ u, before, after: u.item.status });
  }
  for (const e of entries) e.status = byRef.get(e.ref).item.status;
  if (!opts["dry-run"]) {
    for (const f of touched) L.writeJson(files[f], content[f]);
    L.writeJson(L.logPath(opts.content), Object.assign({ type: "review-log", version: 1, about: L.LOG_ABOUT }, log, { items: log.items }));
  }
  return { errors, warnings, skipped, entries, changes, content, P };
}

function importSummaryHtml(res, sheetFile) {
  const { entries, changes, skipped, warnings } = res;
  const byRef = new Map(changes.map((c) => [c.u.ref, c]));
  const asked = entries.filter((e) => e.decision === "change" || e.decision === "reject");
  const count = (d) => entries.filter((e) => e.decision === d).length;
  const row = (e) => { const c = byRef.get(e.ref); return `<tr><td><code>${esc(e.ref)}</code><br><small>${esc(c ? c.u.area : "")}</small></td><td>${esc(e.decision)}</td><td>${esc(e.reviewer)}</td><td>${esc(c ? res.P.texts(c.u.item).join(" / ") : "")}</td><td>${esc(e.comment)}${e.suggestedSource ? `<br>Source: <a href="${esc(e.suggestedSource)}">${esc(e.suggestedSource)}</a>` : ""}</td></tr>`; };
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Review import: changes requested</title><style>body{font:15px/1.5 system-ui,sans-serif;max-width:1100px;margin:24px auto;padding:0 16px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccd;padding:6px;vertical-align:top;text-align:left}code{font-size:12px}</style></head><body>
<h1>Review import${res.dryRun ? " (dry run: nothing written)" : ""}</h1><p>From <code>${esc(path.basename(sheetFile))}</code>: ${count("approve")} approved, ${count("change")} changes requested, ${count("reject")} rejected, ${count("comment")} comments. ${changes.filter((c) => c.after === "approved").length} items are now approved.${skipped.length ? ` ${skipped.length} rows skipped because the item changed since the sheet was made.` : ""}</p>
<h2>Changes requested and rejections (${asked.length})</h2>${asked.length ? `<table><tr><th>Item</th><th>Decision</th><th>Reviewer</th><th>Text now</th><th>Comment</th></tr>${asked.map(row).join("")}</table>` : "<p>None.</p>"}
<h2>Comments (${count("comment")})</h2>${count("comment") ? `<table><tr><th>Item</th><th>Decision</th><th>Reviewer</th><th>Text now</th><th>Comment</th></tr>${entries.filter((e) => e.decision === "comment").map(row).join("")}</table>` : "<p>None.</p>"}
${warnings.length ? `<h2>Warnings</h2><ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
<h2>Next</h2><ol><li>Check the changes: <code>git diff www/content</code></li><li>Commit them, for example: <code>git commit -am "Content review: ${esc(entries[0] ? entries[0].reviewer : "")} ${esc(entries[0] ? entries[0].reviewedAt : "")}"</code></li><li>Edit the items with changes requested, then send them for review again (their status is back to draft).</li></ol></body></html>`;
}

/* ---------- Check (CI) ---------- */
export async function check(opts = {}) {
  const { P, units } = await L.collect(opts.content, opts.locale);
  const log = L.readLog(opts.content), idx = L.indexLog(log);
  const errors = [], warnings = [];
  let launch = !!opts.launch;
  if (!launch) { try { launch = L.readConfig(opts.config || L.CONFIG).launchMode === true; } catch (e) { errors.push("Could not read " + (opts.config || "www/config.js") + ": " + e.message); } }
  for (const u of units) {
    if (!P.STATUSES.includes(u.status)) errors.push(`${u.ref}: status "${u.status}" is not draft, in_review or approved`);
    if (typeof u.item.reviewer !== "string" || !L.REVIEWER_RX.test(u.item.reviewer)) errors.push(`${u.ref}: reviewer "${u.item.reviewer}" must be empty or initials and role, like "AB (vet)" (this repository is public)`);
    if (typeof u.item.reviewedAt !== "string" || !/^$|^\d{4}-\d{2}-\d{2}$/.test(u.item.reviewedAt)) errors.push(`${u.ref}: reviewedAt "${u.item.reviewedAt}" must be empty or a date like 2026-12-20`);
    if (u.item.sources !== undefined && (!Array.isArray(u.item.sources) || !u.item.sources.every((s) => s && /^https:\/\//.test(s.url || "")))) errors.push(`${u.ref}: sources must be a list of { "title", "url" } with https addresses`);
    if (u.status === "approved") {
      const s = L.statusFromLog(u, idx.get(u.ref));
      if (!s || s.status !== "approved") errors.push(`${u.ref}: marked approved, but the review log has no approval of its current text by ${u.roles.join(" and ")} (changed since it was approved, or approved by hand). Run: node scripts/content-review.mjs refresh`);
      const why = P.notReady ? P.notReady(u) : "";
      if (why) errors.push(`${u.ref}: approved, but ${why}`);
    }
  }
  const unmapped = [...new Set(units.filter((u) => u.area === "other").map((u) => u.file))];
  if (unmapped.length) warnings.push(`content files not in the review plan: ${unmapped.join(", ")}. Their items block launch and go to a vet and a behaviourist until they are given an area in www/js/app/features/review-plan.js`);
  const refs = new Set(units.map((u) => u.ref));
  for (const e of log.items || []) {
    if (!L.REVIEWER_RX.test(e.reviewer || "") || !e.reviewer) errors.push(`review log ${e.id}: reviewer "${e.reviewer}" must be initials and role only`);
    if (!refs.has(e.ref)) warnings.push(`review log ${e.id}: no content item ${e.ref} any more`);
  }
  const blocked = units.filter((u) => u.blocking && u.status !== "approved");
  if (launch && blocked.length) {
    const by = {}; for (const u of blocked) by[u.area] = (by[u.area] || 0) + 1;
    errors.push(`launchMode is on, and ${blocked.length} items that block launch are not approved: ${Object.entries(by).map(([a, n]) => `${a} ${n}`).join(", ")}. First ones: ${blocked.slice(0, 10).map((u) => u.ref).join(", ")}`);
  }
  return { errors, warnings, coverage: L.coverage(P, units), launch, blocked: blocked.length };
}

/* ---------- Refresh ---------- */
export async function refresh(opts = {}) {
  const { content, files, units } = await L.collect(opts.content, opts.locale);
  const idx = L.indexLog(L.readLog(opts.content)), changed = new Set(), moved = [];
  for (const u of units) {
    const s = L.statusFromLog(u, idx.get(u.ref));
    if (!s || (s.status === u.item.status && s.reviewer === u.item.reviewer && s.reviewedAt === u.item.reviewedAt)) continue;
    moved.push(`${u.ref}: ${u.item.status} -> ${s.status}`);
    Object.assign(u.item, { status: s.status, reviewer: s.reviewer, reviewedAt: s.reviewedAt }); changed.add(u.file);
  }
  for (const f of changed) L.writeJson(files[f], content[f]);
  return moved;
}

function openFile(f) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", f] : [f];
  execFile(cmd, args, () => { /* no viewer: the path is printed anyway */ });
}

/* ---------- Command line ---------- */
async function main() {
  const o = parseArgs(process.argv.slice(2)), cmd = o._[0];
  const common = { content: o.content ? path.resolve(o.content) : undefined, locale: o.locale || "en", config: o.config ? path.resolve(o.config) : undefined };
  if (cmd === "export") {
    const r = await exportPacks(Object.assign({ out: o.out, date: o.date }, common));
    console.log(`Wrote ${r.packs.length} packs and sheets for ${r.counts.total} items to ${r.out}`);
    for (const [role, h] of Object.entries(r.hoursBy)) console.log(`  ${role.padEnd(13)} ${String(h.items).padStart(4)} items in ${String(h.packs).padStart(2)} packs, about ${h.hours} hours`);
    console.log("Open " + path.join(r.out, "index.html"));
    if (o["mark-in-review"]) { const m = await markInReview(common); console.log(`Marked ${m.n} draft items as in_review.`); }
    return 0;
  }
  if (cmd === "mark-in-review") {
    const m = await markInReview(Object.assign({ pack: o.pack, role: o.role }, common));
    console.log(`Marked ${m.n} draft items as in_review${m.files.length ? " in " + m.files.join(", ") : ""}. Commit the change.`);
    return 0;
  }
  if (cmd === "import") {
    const file = o._[1];
    if (!file || !fs.existsSync(file)) { console.error("Usage: node scripts/content-review.mjs import SHEET.csv [--reviewer \"Name\"] [--role vet] [--date YYYY-MM-DD] [--dry-run]"); return 2; }
    const r = await importSheet(file, Object.assign({ reviewer: o.reviewer, role: o.role, date: o.date, "dry-run": o["dry-run"] }, common));
    for (const w of r.warnings) console.warn("warning: " + w);
    if (r.errors.length) { console.error(`Not imported: ${r.errors.length} problem${r.errors.length > 1 ? "s" : ""} in ${file}. Nothing was changed.`); for (const e of r.errors) console.error("  " + e); return 1; }
    r.dryRun = !!o["dry-run"];
    const count = (d) => r.entries.filter((e) => e.decision === d).length;
    console.log(`${r.dryRun ? "Dry run: would record" : "Recorded"} ${r.entries.length} rows: ${count("approve")} approve, ${count("change")} change, ${count("reject")} reject, ${count("comment")} comment. ${r.changes.filter((c) => c.after === "approved").length} items now approved.`);
    const summary = path.resolve(o.summary || path.join(path.dirname(path.resolve(file)), path.basename(file, path.extname(file)) + "-summary.html"));
    fs.writeFileSync(summary, importSummaryHtml(r, file));
    console.log("Summary of changes requested: " + summary);
    if (!o["no-open"] && !process.env.CI && process.stdout.isTTY) openFile(summary);
    if (!r.dryRun) console.log('Next: check "git diff www/content", then commit.');
    return 0;
  }
  if (cmd === "check" || cmd === "coverage") {
    const r = await check(Object.assign({ launch: o.launch }, common));
    console.log("Content review coverage" + (r.launch ? " (launch mode)" : "") + "\n" + L.coverageText(r.coverage));
    console.log(`\nLaunch readiness: ${r.coverage.total.blocking - r.coverage.total.blockingOpen} of ${r.coverage.total.blocking} blocking items approved.${r.launch ? "" : " launchMode is off, so unapproved items do not fail this check."}`);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Content review coverage${r.launch ? " (launch mode)" : ""}\n\n${L.coverageMarkdown(r.coverage)}\n\n`);
    for (const w of r.warnings) console.warn("warning: " + w);
    if (cmd === "check" && r.errors.length) { console.error(`\nContent review check failed (${r.errors.length}):`); for (const e of r.errors) console.error("  " + e); return 1; }
    return 0;
  }
  if (cmd === "refresh") {
    const moved = await refresh(common);
    console.log(moved.length ? `Updated ${moved.length} statuses from the review log:\n  ` + moved.join("\n  ") : "Every status already matches the review log.");
    return 0;
  }
  console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\* ?/, ""));
  return cmd ? 2 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main().then((c) => process.exit(c), (e) => { console.error(e && e.stack || e); process.exit(1); });
