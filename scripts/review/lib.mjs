/* Shared code for the content review tools (scripts/content-review.mjs, scripts/content-sources.mjs).
   The review plan itself (areas, reviewers, what blocks launch) lives in www/js/app/features/review-plan.js so the
   app and these tools always agree. See docs/content-review.md. */
import { execFileSync } from "child_process";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";

export const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const WWW = path.join(REPO, "www");
export const CONTENT_DIR = path.join(WWW, "content");
export const CONFIG = path.join(WWW, "config.js");
export const LOCAL_LINKS = path.join(WWW, "data/local-links.json");

/* The plan is a browser module in a package without "type": "module"; loading it from its source text avoids
   Node's module-type warning and keeps it a plain file the app can load as it is. */
let PLAN = null;
export async function loadPlan() {
  if (PLAN) return PLAN;
  const src = fs.readFileSync(path.join(WWW, "js/app/features/review-plan.js"), "utf8");
  PLAN = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  return PLAN;
}

/* ---------- Content and the review log ---------- */
export const CONTENT_FOLDERS = ["sim", "kitsim", "lifeevents"];   /* kitsim: the realistic kitten trial (kitSim flag); lifeevents: the life events (lifeEvents flag) */
export function readContent(contentDir = CONTENT_DIR, locale = "en") {
  const dir = path.join(contentDir, locale), content = {}, files = {};
  if (!fs.existsSync(dir)) throw new Error("No content folder " + dir);
  for (const f of fs.readdirSync(dir).sort()) {
    /* Folders whose files are reviewed like the top level (content/en/sim/ages.json is "sim/ages"). Other folders,
       such as emails/, are not part of the review plan. */
    if (fs.statSync(path.join(dir, f)).isDirectory()) {
      if (!CONTENT_FOLDERS.includes(f)) continue;
      for (const g of fs.readdirSync(path.join(dir, f)).sort()) {
        if (!g.endsWith(".json")) continue;
        const name = f + "/" + g.slice(0, -5);
        files[name] = path.join(dir, f, g);
        content[name] = JSON.parse(fs.readFileSync(files[name], "utf8"));
      }
      continue;
    }
    if (!f.endsWith(".json")) continue;
    const name = f.slice(0, -5);
    files[name] = path.join(dir, f);
    content[name] = JSON.parse(fs.readFileSync(files[name], "utf8"));
  }
  return { content, files, locale };
}
export const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");

export const LOG_ABOUT = "The content review log, newest last: one entry per reviewer decision or comment, written by scripts/content-review.mjs import. ref is the reviewed item, version the version of its text that was reviewed, status the item's status after the decision. Reviewers appear as initials and role only (this repository is public).";
export function logPath(contentDir = CONTENT_DIR) { return path.join(contentDir, "review-log.json"); }
export function readLog(contentDir = CONTENT_DIR) {
  const f = logPath(contentDir);
  if (!fs.existsSync(f)) return { type: "review-log", version: 1, about: LOG_ABOUT, items: [] };
  return JSON.parse(fs.readFileSync(f, "utf8"));
}

/* Every unit, classified, with its current version and status. */
export async function collect(contentDir = CONTENT_DIR, locale = "en") {
  const P = await loadPlan();
  const { content, files } = readContent(contentDir, locale);
  const list = P.plan(content, locale);
  for (const u of list) { u.version = versionOf(P, u.item); u.status = u.item.status; u.words = P.words(u.item); }
  return { P, content, files, units: list, locale };
}

/* The version of a unit: a short hash of the fields a reviewer approves. "v" keeps spreadsheets from reading it
   as a number. Any change to the text, the options or the right answer gives a new version. */
export function versionOf(P, item) { return "v" + crypto.createHash("sha1").update(P.stable(P.own(item))).digest("hex").slice(0, 8); }

/* ---------- Reviewers ---------- */
const TITLES = /^(dr|prof|professor|mr|mrs|ms|miss|mx|sir|dame)\.?$/i;
/* Initials only: "Dr Jane van der Berg, BVSc MRCVS" -> "JVDB". Given initials ("JS", "J.S.") are kept. */
export function initials(name) {
  const s = String(name || "").split(",")[0].trim();
  if (!s) return "";
  const parts = s.split(/[\s.]+/).filter((w) => w && !TITLES.test(w));
  if (parts.length === 1 && /^[A-Z]{1,5}$/.test(parts[0])) return parts[0];
  return parts.map((w) => w[0]).join("").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 5);
}
const ROLE_WORDS = { vet: ["vet", "veterinary surgeon", "veterinarian", "vet nurse"], behaviourist: ["behaviourist", "behaviorist", "clinical animal behaviourist", "trainer"], legal: ["legal", "lawyer", "solicitor", "barrister", "law"], native: ["native", "native speaker", "proofreader", "language"] };
export function roleOf(s) {
  const v = String(s || "").trim().toLowerCase();
  for (const [r, list] of Object.entries(ROLE_WORDS)) if (list.includes(v)) return r;
  return "";
}
export const reviewerLabel = (ini, role) => `${ini} (${role})`;
export const REVIEWER_RX = /^$|^[A-Z]{1,5} \((vet|behaviourist|legal|native)\)(, [A-Z]{1,5} \((vet|behaviourist|legal|native)\))*$/;

export function isoDate(s, today = new Date()) {
  const v = String(s || "").trim();
  let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v))) return fmt(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(v))) return fmt(+m[3], +m[2], +m[1]); // day first, as in the UK
  return v ? null : today.toISOString().slice(0, 10);
}
function fmt(y, mo, d) {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/* ---------- Status from the log ---------- */
export const DECISIONS = ["approve", "change", "reject"];
export function decisionOf(s) {
  const v = String(s || "").trim().toLowerCase();
  if (!v) return "";
  if (["approve", "approved", "ok"].includes(v)) return "approve";
  if (["change", "changes", "change requested", "changes requested", "needs changes"].includes(v)) return "change";
  if (["reject", "rejected", "remove"].includes(v)) return "reject";
  return null;
}

export function indexLog(log) {
  const by = new Map();
  for (const e of log.items || []) { if (!by.has(e.ref)) by.set(e.ref, []); by.get(e.ref).push(e); }
  return by;
}

/* The status a unit should have, from the log: each reviewer it needs must have approved this version, and any
   change or reject on this version sends it back to draft. Without decisions on this version it keeps its
   status, except that an approval cannot outlive a change to the text. */
export function statusFromLog(u, entries) {
  const latest = {};
  for (const e of entries || []) if (e.version === u.version && DECISIONS.includes(e.decision) && u.roles.includes(e.role)) latest[e.role] = e;
  const got = Object.values(latest);
  const reviewers = u.roles.filter((r) => latest[r]).map((r) => latest[r].reviewer);
  const at = got.map((e) => e.reviewedAt).sort().pop() || "";
  if (got.some((e) => e.decision !== "approve")) return { status: "draft", reviewer: reviewers.join(", "), reviewedAt: at };
  if (u.roles.every((r) => latest[r])) return { status: "approved", reviewer: reviewers.join(", "), reviewedAt: at };
  if (got.length) return { status: "in_review", reviewer: reviewers.join(", "), reviewedAt: at };
  if (u.item.status === "approved") return { status: "draft", reviewer: "", reviewedAt: "" };
  return null;
}

/* ---------- CSV ---------- */
export const COLUMNS = ["id", "pack", "context", "shows_as", "text", "correct_answer", "explanation", "reviewer_needed", "blocks_launch", "status", "version", "sources", "decision", "comment", "suggested_source", "reviewer_name", "reviewer_role", "review_date"];
const cell = (v) => { const s = v == null ? "" : String(v); return /[",\r\n;]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
/* UTF-8 with a byte order mark and CRLF, so Excel opens accents and line breaks correctly. */
export const toCsv = (rows) => "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

/* Reads CSV as saved by Excel, Numbers, LibreOffice or Google Sheets: with or without a byte order mark,
   comma or semicolon separated (Excel in many European languages uses semicolons), CRLF or LF. */
export function parseCsv(text) {
  let s = String(text).replace(/^﻿/, "");
  const first = s.split(/\r?\n/, 1)[0];
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ";" : (first.includes("\t") && !first.includes(",") ? "\t" : ",");
  const rows = []; let row = [], field = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"' && field === "") q = true;
    else if (c === sep) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(field); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (q) throw new Error("The sheet ends inside a quoted cell: it may be cut short or damaged");
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ""));
}
/* Rows as objects keyed by normalised header ("Reviewer name" -> reviewer_name). */
export function sheetObjects(text) {
  const rows = parseCsv(text);
  if (!rows.length) return { header: [], rows: [] };
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, "_"));
  return { header, rows: rows.slice(1).map((r, i) => { const o = { _line: i + 2 }; header.forEach((h, k) => { o[h] = (r[k] == null ? "" : String(r[k])).trim(); }); return o; }) };
}

/* ---------- Config ---------- */
/* launchMode from www/config.js (a classic script that sets window.TR_CONFIG). */
export function readConfig(file = CONFIG) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), ctx, { filename: file, timeout: 1000 });
  return ctx.window.TR_CONFIG || {};
}

/* ---------- Effort ---------- */
/* Minutes to review one item: a fixed part (reading it in context, deciding, writing a comment) plus reading and
   checking speed in words a minute. Legal checks are slowest (statutes and guidance per place). */
export const RATES = { vet: [2, 30], behaviourist: [2, 30], legal: [4, 25], native: [0.5, 120] };
export const OVERHEAD = { start: 30, perPack: 10 };
export const minutes = (u, role) => RATES[role][0] + u.words / RATES[role][1];
/* Hours, rounded up to the half hour. start: include the time to read the guide and brief (not for one pack). */
export function hours(list, role, packs, start = true) {
  const m = list.reduce((t, u) => t + minutes(u, role), 0) + (list.length ? (start ? OVERHEAD.start : 0) + OVERHEAD.perPack * packs : 0);
  return Math.ceil(m / 30) / 2;
}

/* ---------- Coverage ---------- */
export function coverage(P, list) {
  const rows = P.AREAS.map((a) => ({ id: a.id, title: a.title, draft: 0, in_review: 0, approved: 0, total: 0, blocking: 0, blockingOpen: 0 }));
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  for (const u of list) {
    const r = by[u.area]; r.total++; r[u.status] = (r[u.status] || 0) + 1;
    if (u.blocking) { r.blocking++; if (u.status !== "approved") r.blockingOpen++; }
  }
  const total = { id: "all", title: "All areas", draft: 0, in_review: 0, approved: 0, total: 0, blocking: 0, blockingOpen: 0 };
  for (const r of rows) for (const k of ["draft", "in_review", "approved", "total", "blocking", "blockingOpen"]) total[k] += r[k];
  return { rows: rows.filter((r) => r.total), total };
}
export function coverageText(cov) {
  const pad = (s, n) => String(s).padEnd(n), num = (s, n) => String(s).padStart(n);
  const lines = [pad("Area", 54) + num("draft", 7) + num("review", 8) + num("approved", 10) + num("total", 7) + num("blocking open", 15)];
  for (const r of cov.rows.concat([cov.total])) lines.push(pad(r.title, 54) + num(r.draft, 7) + num(r.in_review, 8) + num(r.approved, 10) + num(r.total, 7) + num(r.blockingOpen + " of " + r.blocking, 15));
  return lines.join("\n");
}
export function coverageMarkdown(cov) {
  const lines = ["| Area | Draft | In review | Approved | Total | Blocking, not approved |", "|---|---:|---:|---:|---:|---:|"];
  for (const r of cov.rows.concat([cov.total])) lines.push(`| ${r.id === "all" ? "**All areas**" : r.title} | ${r.draft} | ${r.in_review} | ${r.approved} | ${r.total} | ${r.blockingOpen} of ${r.blocking} |`);
  return lines.join("\n");
}

/* ---------- Sources ---------- */
/* An item may cite sources as "sources": [{ "title": "...", "url": "https://..." }]. These patterns find sources
   that are named in the text but not linked, and text that makes a factual claim (figures, dates, the law,
   studies, what is toxic) and so needs a source a reviewer can check. */
export const NAMED_SOURCES = [
  ["PDSA", /\bPDSA\b/], ["Battersea", /\bBattersea\b/], ["The Kennel Club", /Kennel Club/], ["Royal Veterinary College", /Royal Veterinary College|\bRVC\b/],
  ["British Veterinary Association", /British Veterinary Association|\bBVA\b/], ["American Veterinary Society of Animal Behavior", /American Veterinary Society of Animal Behavior|\bAVSAB\b/],
  ["Action Fraud", /Action Fraud/], ["Animal Behaviour and Training Council", /Animal Behaviour and Training Council|\bABTC\b/], ["RCVS", /\bRCVS\b|Royal College of Veterinary Surgeons/],
  ["Science (journal)", /\b(study in|published in) Science\b/], ["Animal Welfare Act 2006", /Animal Welfare Act/], ["Lucy’s Law", /Lucy[’']s Law/], ["The Puppy Contract", /Puppy Contract/],
  ["Dogs Trust", /Dogs Trust/], ["RSPCA", /\bRSPCA\b/], ["Blue Cross", /Blue Cross/], ["UK dog charities (unnamed)", /dog charities/i], ["UK veterinary bodies (unnamed)", /veterinary bodies/i],
  ["A study or survey (unnamed)", /\b(a|one|in one|in a)\s+(?:[\w’'-]+\s+){0,4}(study|survey)\b/i], ["Published estimates (unnamed)", /published estimates/i],
  ["A code of practice", /code of practice/i], ["An official course or certificate", /official (course|wording)/i]
];
export const FACT_RX = /(\d|£|€|%|\b(study|studies|survey|research|according|recommends?|advises?|estimates?|law|legal|legally|must|offen[cs]e|required|requirement|banned|ban|toxic|poison\w*|since|average|most|usually|fines|fined|licen[cs]e|vaccin\w*)\b)/i;

export function sourceInfo(P, u) {
  const text = P.texts(u.item).join(" ");
  const links = Array.isArray(u.item.sources) ? u.item.sources.filter((s) => s && typeof s.url === "string") : [];
  const named = NAMED_SOURCES.filter(([, rx]) => rx.test(text)).map(([n]) => n);
  const factual = !u.roles.every((r) => r === "native") && FACT_RX.test(text);
  return { links, named, factual, text };
}

export function localLinks(file = LOCAL_LINKS) {
  if (!fs.existsSync(file)) return [];
  const d = JSON.parse(fs.readFileSync(file, "utf8")), out = new Map();
  const add = (l, where) => { if (!l || !l.url) return; if (!out.has(l.url)) out.set(l.url, { url: l.url, name: l.name, by: l.by, type: l.type, used: [] }); out.get(l.url).used.push(where); };
  const setUsers = {};
  for (const [pid, p] of Object.entries(d.places || {})) { for (const s of p.sets || []) (setUsers[s] = setUsers[s] || []).push(pid); for (const l of p.links || []) add(l, "place " + pid); }
  for (const [sid, list] of Object.entries(d.sets || {})) for (const l of list) add(l, "set " + sid + (setUsers[sid] ? " (" + setUsers[sid].join(", ") + ")" : ""));
  return [...out.values()];
}

export function sourcesReport(P, list, links = localLinks()) {
  const urls = new Map(), named = new Map(), unsourced = [], namedOnly = [];
  let withLinks = 0, factual = 0;
  for (const u of list) {
    const s = sourceInfo(P, u);
    if (s.factual) factual++;
    if (s.links.length) withLinks++;
    for (const l of s.links) { if (!urls.has(l.url)) urls.set(l.url, { url: l.url, title: l.title || "", refs: [] }); urls.get(l.url).refs.push(u.ref); }
    for (const n of s.named) { if (!named.has(n)) named.set(n, []); named.get(n).push(u.ref); }
    if (!s.links.length && s.named.length) namedOnly.push({ u, named: s.named, text: s.text });
    else if (!s.links.length && s.factual) unsourced.push({ u, text: s.text });
  }
  return { urls: [...urls.values()], named: [...named.entries()].map(([name, refs]) => ({ name, refs })), namedOnly, unsourced, withLinks, factual, total: list.length, appLinks: links };
}

export function gitVersion() {
  try { return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: REPO, stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch (e) { return ""; }
}
