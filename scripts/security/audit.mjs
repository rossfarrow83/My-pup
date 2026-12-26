#!/usr/bin/env node
/* Dependency audit: npm audit for every package in the repository, with a severity threshold and an allow-list of
   accepted advisories that expire. Run by .github/workflows/security.yml (push to main, pull requests, weekly).

     node scripts/security/audit.mjs                 audit every package (needs the npm registry)
     node scripts/security/audit.mjs --json          also print the evaluated result as JSON

   Packages: the app (the root package.json: the Capacitor plugins that ship in the iOS and Android apps, and the
   build tools), each Worker in worker/*, and tests/integration. Each is audited twice from its lockfile alone (no
   install needed): with --omit=dev (what ships or runs in production) and in full (build and test tools too).

   Threshold (docs/security-review.md, "Dependency scanning"):
     production dependencies   fail on high or critical; moderate and low are listed as warnings
     development-only          fail on critical; high, moderate and low are listed as warnings
   Development-only tools never ship to people's phones or to Cloudflare, but they do run in CI and on developers'
   machines with access to the repository, so a critical one still stops the build.

   Allow-list: security/audit-allowlist.json. An advisory that fails the threshold can be accepted for a while with
   { "id": "GHSA-....", "package": "name", "where": ["worker/ask"] (optional: every package if left out),
     "reason": "why it does not affect us", "expires": "YYYY-MM-DD" }.
   An entry must have a reason and an expiry no more than 180 days ahead. An expired entry fails the audit (look at
   the advisory again: fix it, or renew the entry with a fresh reason). Entries that no longer match anything are
   listed so they can be removed. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const RANK = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 };
export const THRESHOLD = { prod: "high", dev: "critical" };
export const MAX_ALLOW_DAYS = 180;

/* Every directory with a package-lock.json that the repository maintains. */
export function packageDirs(root = ROOT) {
  const dirs = ["."];
  const w = path.join(root, "worker");
  if (fs.existsSync(w)) for (const d of fs.readdirSync(w).sort()) if (fs.existsSync(path.join(w, d, "package-lock.json"))) dirs.push("worker/" + d);
  if (fs.existsSync(path.join(root, "tests/integration/package-lock.json"))) dirs.push("tests/integration");
  return dirs;
}

/* The advisories in one npm audit --json report (auditReportVersion 2): one entry per advisory, keyed by its GHSA id
   (or npm's numeric source id when there is no GHSA link). Entries in "via" that are plain strings only point at
   another package in the same report, whose own entry carries the advisory. */
export function advisoriesOf(report) {
  const out = new Map();
  for (const v of Object.values((report && report.vulnerabilities) || {})) {
    for (const via of v.via || []) {
      if (!via || typeof via !== "object") continue;
      const ghsa = /GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}/i.exec(via.url || "");
      const id = ghsa ? ghsa[0] : "npm-" + via.source;
      if (!out.has(id)) out.set(id, { id, package: via.name || v.name, severity: via.severity || v.severity || "info", title: via.title || "", url: via.url || "", range: via.range || "" });
    }
  }
  return [...out.values()];
}

const day = (d) => new Date(d + "T00:00:00Z");
export function checkAllowlist(list, today) {
  const errors = [];
  for (const [i, e] of (list.advisories || []).entries()) {
    const at = `security/audit-allowlist.json entry ${i + 1}${e && e.id ? " (" + e.id + ")" : ""}`;
    if (!e || typeof e.id !== "string" || !e.id) { errors.push(at + ": no id"); continue; }
    if (typeof e.reason !== "string" || e.reason.trim().length < 10) errors.push(at + ": give a reason (why it does not affect us)");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.expires || "") || isNaN(day(e.expires))) { errors.push(at + ": expires must be a date, YYYY-MM-DD"); continue; }
    const days = (day(e.expires) - day(today)) / 86400000;
    if (days < 0) errors.push(at + `: expired on ${e.expires}. Look at the advisory again: fix it, or renew the entry with a fresh reason`);
    else if (days > MAX_ALLOW_DAYS) errors.push(at + `: expires more than ${MAX_ALLOW_DAYS} days ahead (${e.expires})`);
    if (e.where !== undefined && !(Array.isArray(e.where) && e.where.every((w) => typeof w === "string"))) errors.push(at + ": where must be a list of package folders");
  }
  return errors;
}

/* reports: [{ dir, prod: <npm audit --omit=dev report>, all: <npm audit report> }]. Returns what fails, what is only a
   warning, what the allow-list accepted, and the allow-list's own problems. */
export function evaluate(reports, allowlist, today) {
  const list = allowlist || { advisories: [] };
  const result = { failures: [], warnings: [], accepted: [], unused: [], errors: checkAllowlist(list, today) };
  const used = new Set();
  const live = (list.advisories || []).filter((e) => e && e.id && /^\d{4}-\d{2}-\d{2}$/.test(e.expires || "") && day(e.expires) >= day(today));
  for (const r of reports) {
    const prod = advisoriesOf(r.prod), prodIds = new Set(prod.map((a) => a.id));
    const dev = advisoriesOf(r.all).filter((a) => !prodIds.has(a.id));
    for (const [scope, items] of [["prod", prod], ["dev", dev]]) {
      for (const a of items) {
        const item = Object.assign({ dir: r.dir, scope }, a);
        const failing = (RANK[a.severity] ?? 0) >= RANK[THRESHOLD[scope]];
        const allow = live.find((e) => e.id.toUpperCase() === a.id.toUpperCase() && (!e.package || e.package === a.package) && (!e.where || e.where.includes(r.dir)));
        if (failing && allow) { used.add(allow); result.accepted.push(Object.assign({ reason: allow.reason, expires: allow.expires }, item)); }
        else if (failing) result.failures.push(item);
        else result.warnings.push(item);
      }
    }
  }
  result.unused = (list.advisories || []).filter((e) => !used.has(e)).map((e) => e.id);
  return result;
}

function audit(dir, omitDev) {
  const args = ["audit", "--json", "--package-lock-only"].concat(omitDev ? ["--omit=dev"] : []);
  let out;
  try { out = execFileSync("npm", args, { cwd: path.join(ROOT, dir), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }); }
  catch (e) { out = e.stdout; }   // npm audit exits 1 when it finds anything; the JSON is still on stdout
  let report;
  try { report = JSON.parse(out); } catch { throw new Error(`npm audit gave no report for ${dir} (is the registry reachable?)`); }
  if (report.error) throw new Error(`npm audit failed for ${dir}: ${report.error.summary || report.error.code || JSON.stringify(report.error)}`);
  return report;
}

const line = (a) => `${a.severity.padEnd(8)} ${a.dir} (${a.scope === "prod" ? "production" : "development only"}) ${a.package} ${a.id}: ${a.title}${a.url ? " " + a.url : ""}`;

function main() {
  const today = new Date().toISOString().slice(0, 10);
  const listFile = path.join(ROOT, "security", "audit-allowlist.json");
  const allowlist = fs.existsSync(listFile) ? JSON.parse(fs.readFileSync(listFile, "utf8")) : { advisories: [] };
  const reports = packageDirs().map((dir) => ({ dir, prod: audit(dir, true), all: audit(dir, false) }));
  const r = evaluate(reports, allowlist, today);
  console.log(`npm audit: ${reports.length} packages (${reports.map((x) => x.dir).join(", ")}). Fails on: production ${THRESHOLD.prod} or worse, development-only ${THRESHOLD.dev}.`);
  for (const a of r.failures) console.log("FAIL     " + line(a));
  for (const a of r.accepted) console.log(`accepted ${line(a)} (until ${a.expires}: ${a.reason})`);
  for (const a of r.warnings) console.log("warning  " + line(a));
  for (const e of r.errors) console.log("FAIL     " + e);
  for (const id of r.unused) console.log(`note     allow-list entry ${id} matches nothing now: remove it`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = [...r.failures.map((a) => ["fails", a]), ...r.accepted.map((a) => ["accepted until " + a.expires, a]), ...r.warnings.map((a) => ["warning", a])];
    const md = ["## Dependency audit", "", `Packages: ${reports.map((x) => "`" + x.dir + "`").join(", ")}. Fails on production **${THRESHOLD.prod}** or worse, development-only **${THRESHOLD.dev}**.`, ""];
    if (rows.length) { md.push("| Result | Package folder | Scope | Package | Severity | Advisory |", "|---|---|---|---|---|---|"); for (const [k, a] of rows) md.push(`| ${k} | ${a.dir} | ${a.scope} | ${a.package} | ${a.severity} | [${a.id}](${a.url}) ${a.title.replace(/\|/g, "/")} |`); }
    else md.push("No known vulnerabilities.");
    for (const e of r.errors) md.push("", "- " + e);
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join("\n") + "\n");
  }
  if (process.argv.includes("--json")) console.log(JSON.stringify(r, null, 2));
  const bad = r.failures.length + r.errors.length;
  console.log(bad ? `\n${bad} problem(s). Update the package (npm audit fix, or a newer version), or, if it cannot affect Pawprentice, add it to security/audit-allowlist.json with a reason and an expiry.` : "\nNo advisory at or above the threshold.");
  process.exit(bad ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
