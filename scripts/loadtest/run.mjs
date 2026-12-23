#!/usr/bin/env node
/* Database load test for the launch (docs/loadtest.md). Builds a THROWAWAY local PostgreSQL database with every
   migration (as supabase/tests/run.sh does), fills it with made-up data at launch scale (seed.sql), then times the
   calls a busy launch day makes (bench.sql) with repeats, and keeps the query plans (EXPLAIN ANALYZE with BUFFERS,
   through auto_explain, nested statements included).

   Migrations from --split (default 0051, the latest of the load test's own fixes; 0050 was the first) on are
   applied only half way: the calls are
   timed BEFORE them and AFTER them on the same data, and the answers of the functions they rewrite are compared
   (compare.sql) in one transaction, so a rewrite that changed any answer stops the run. Then pgbench runs a
   launch-day mix with many clients at once, on the final schema.

     npm run loadtest                                  the full run (about 15 to 25 minutes)
     node scripts/loadtest/run.mjs --scale 0.2 --repeat 0.3 --seconds 5   a quick look
     node scripts/loadtest/run.mjs --only launch_status,admin_insights_30d --keep

   Needs psql and pgbench and a PostgreSQL 15+ you can reach as a superuser, like supabase/tests/run.sh, e.g.
     su postgres -c "cd $PWD && npm run loadtest"      or     PGHOST=localhost PGUSER=postgres npm run loadtest
   Never point it at a real project: it drops and creates the database it is given (default loadtest_scratch).
   Too slow for CI on purpose; docs/ci.md lists it as a manual step.

   Options: --db NAME, --scale N (1 = docs/loadtest.md), --events N (analytics events at scale 1), --repeat F
   (multiplies each case's repeats), --only a,b, --split NNNN, --clients N, --seconds N (pgbench), --no-pgbench,
   --no-plans, --out DIR (default: a new folder in the system's temp folder), --keep (do not drop the database). */
import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");

function args(argv) {
  const o = { db: process.env.TEST_DB || "loadtest_scratch", scale: 1, events: 3000000, repeat: 1, only: null, split: "0051",
    clients: 16, seconds: 20, pgbench: true, plans: true, out: null, keep: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => argv[++i];
    if (a === "--db") o.db = v();
    else if (a === "--scale") o.scale = Number(v());
    else if (a === "--events") o.events = Number(v());
    else if (a === "--repeat") o.repeat = Number(v());
    else if (a === "--only") o.only = v().split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--split") o.split = v();
    else if (a === "--clients") o.clients = Number(v());
    else if (a === "--seconds") o.seconds = Number(v());
    else if (a === "--no-pgbench") o.pgbench = false;
    else if (a === "--no-plans") o.plans = false;
    else if (a === "--out") o.out = v();
    else if (a === "--keep") o.keep = true;
    else if (a === "--help" || a === "-h") { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]); process.exit(0); }
    else throw new Error("unknown option " + a);
  }
  if (!/^[a-z_][a-z0-9_]*$/.test(o.db)) throw new Error("--db must be a plain lower-case name");
  if (!(o.scale > 0) || !(o.repeat > 0) || !(o.events > 0)) throw new Error("--scale, --repeat and --events must be positive");
  // A local server only: a socket folder, localhost, or 127.0.0.1 / ::1. Never a hosted project.
  const host = process.env.PGHOST || "";
  if (host && !host.startsWith("/") && !["localhost", "127.0.0.1", "::1"].includes(host)) throw new Error(`PGHOST=${host}: the load test runs only against a local PostgreSQL`);
  if (process.env.PGSERVICE || process.env.PGHOSTADDR) throw new Error("unset PGSERVICE and PGHOSTADDR: the load test runs only against a local PostgreSQL");
  return o;
}

const opt = args(process.argv.slice(2));
const OUT = opt.out || fs.mkdtempSync(path.join(os.tmpdir(), "loadtest-"));
fs.mkdirSync(OUT, { recursive: true });
const started = Date.now();
const log = (...a) => console.log(`[${((Date.now() - started) / 1000).toFixed(0).padStart(5)} s]`, ...a);

/* psql: SQL on stdin, ON_ERROR_STOP. Returns stdout; throws with stderr on failure. */
function psql(sql, { db = opt.db, vars = {}, tuples = false, allowFail = false } = {}) {
  const a = ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db];
  if (tuples) a.push("-At", "-F", "\t");
  for (const [k, v] of Object.entries(vars)) a.push("-v", `${k}=${v}`);
  const r = spawnSync("psql", a, { input: sql, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, cwd: ROOT });
  if (r.error) throw r.error;
  if (r.status !== 0 && !allowFail) throw new Error(`psql failed (${r.status}):\n${(r.stderr || "").slice(-4000)}`);
  return { out: r.stdout || "", err: r.stderr || "", status: r.status };
}
const rows = (sql, o) => psql(sql, { ...o, tuples: true }).out.split("\n").filter((l) => l.length).map((l) => l.split("\t"));
const file = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

/* ---------- 1. A fresh database, as supabase/tests/run.sh's `fresh defaults` makes it ---------- */
const migrations = fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();
const before = migrations.filter((f) => f < opt.split);
const after = migrations.filter((f) => f >= opt.split);
log(`database ${opt.db}, scale ${opt.scale}, ${migrations.length} migrations (${after.length} from ${opt.split} applied half way: ${after.join(", ") || "none"})`);
log(`output in ${OUT}`);
psql(`drop database if exists ${opt.db};\ncreate database ${opt.db};`, { db: "postgres" });
psql(file("supabase/tests/supabase-shim.sql"));
psql(file("supabase/tests/supabase-defaults.sql"));
for (const m of before) psql(file("supabase/migrations/" + m));
psql(file("supabase/word-filter.sql"));
psql(file("supabase/answer-key.sql"));

/* ---------- 2. The made-up data ---------- */
log("seeding (made-up data)...");
psql(file("scripts/loadtest/seed.sql"), { vars: { scale: opt.scale, events: opt.events } });
psql(file("scripts/loadtest/bench.sql"));
psql("vacuum analyze;");
const sizes = rows(`select c.relname, c.reltuples::bigint, pg_total_relation_size(c.oid)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'auth') and c.relkind = 'r' and c.reltuples > 0 order by 3 desc`)
  .map(([t, n, b]) => ({ table: t, rows: Number(n), bytes: Number(b) }));
const dbBytes = Number(rows("select pg_database_size(current_database())")[0][0]);
log(`seeded: ${sizes.slice(0, 6).map((s) => `${s.table} ${s.rows}`).join(", ")}; database ${(dbBytes / 1048576).toFixed(0)} MB`);
const bigTables = new Set(sizes.filter((s) => s.rows >= 10000).map((s) => s.table));

let cases = rows("select name, area, repeats, writes, coalesce(note, '') from loadtest.cases order by ord")
  .map(([name, area, repeats, writes, note]) => ({ name, area, repeats: Number(repeats), writes: writes === "t", note }));
if (opt.only) {
  const unknown = opt.only.filter((n) => !cases.some((c) => c.name === n));
  if (unknown.length) throw new Error("unknown case(s): " + unknown.join(", "));
  cases = cases.filter((c) => opt.only.includes(c.name));
}

/* ---------- 3. Timing and plans for one phase ---------- */
function timePhase(phase) {
  for (const c of cases) {
    const n = Math.max(3, Math.round(c.repeats * opt.repeat));
    const t0 = Date.now();
    const lines = [];
    for (let i = 0; i < 3; i++) lines.push(`select loadtest.run_once('${c.name}', 'warmup');`);
    for (let i = 0; i < n; i++) lines.push(`select loadtest.run_once('${c.name}', '${phase}');`);
    psql(lines.join("\n") + "\n");
    log(`  ${phase} ${c.name}: ${n} calls in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
  return rows(`select name, area, calls, errors, coalesce(p50::text, ''), coalesce(p95::text, ''), coalesce(max::text, ''),
      coalesce(mean::text, ''), coalesce(sample_error, '') from loadtest.summary('${phase}')`)
    .filter((r) => cases.some((c) => c.name === r[0]))
    .map(([name, area, calls, errors, p50, p95, max, mean, err]) => ({ name, area, calls: +calls, errors: +errors,
      p50: p50 === "" ? null : +p50, p95: p95 === "" ? null : +p95, max: max === "" ? null : +max, mean: mean === "" ? null : +mean, error: err }));
}

const AUTO_EXPLAIN = `load 'auto_explain';
set auto_explain.log_min_duration = 0;
set auto_explain.log_analyze = on;
set auto_explain.log_buffers = on;
set auto_explain.log_timing = on;
set auto_explain.log_nested_statements = on;
set client_min_messages = log;
`;
/* One call of each case under auto_explain. Keeps the plans of the call's own statements (not the harness's) and
   flags sequential scans of tables with 10,000 rows or more. */
function plansPhase(phase) {
  const dir = path.join(OUT, "plans-" + phase);
  fs.mkdirSync(dir, { recursive: true });
  const flags = {};
  for (const c of cases) {
    const r = psql(AUTO_EXPLAIN + `select loadtest.run_once('${c.name}', 'explain-${phase}');\n`, { allowFail: true });
    const plans = r.err.split(/^(?:psql:[^\n]*?)?LOG:\s+duration: /m).slice(1)
      .map((p) => "duration: " + p.trim())
      .filter((p) => !/loadtest\.|request\.jwt\.claim|md5\('lt-/.test(p));   // the harness's own statements
    fs.writeFileSync(path.join(dir, c.name + ".txt"), plans.join("\n\n") + "\n");
    const seq = new Map();
    for (const p of plans) {
      for (const m of p.matchAll(/Seq Scan on (?:(\w+)\.)?(\w+)[^\n]*actual time=[\d.]+\.\.([\d.]+) rows=(\d+) loops=(\d+)/g)) {
        const t = m[2];
        if (!bigTables.has(t)) continue;
        const ms = Number(m[3]) * Number(m[5]);
        seq.set(t, Math.max(seq.get(t) || 0, ms));
      }
    }
    flags[c.name] = [...seq.entries()].map(([t, ms]) => `${t} (${ms.toFixed(1)} ms)`);
  }
  return flags;
}

/* ---------- 4. pgbench: a launch-day mix, many clients at once ---------- */
function pgbenchRun() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loadtest-pgbench-"));
  const s = rows("select users, waitlist, households, trials_running, certificates from loadtest.sizes")[0].map(Number);
  const [users, , households, running, certs] = s;
  const state = rows("select state::text from public.progress where user_id = loadtest.uid(7)")[0][0].replace(/'/g, "''");
  const batch = rows("select batch::text from loadtest.sample_batch")[0][0].replace(/'/g, "''");
  const confirmed = Number(rows("select count(*) from loadtest.pool_confirmed")[0][0]);
  const as = (role, uidExpr) => uidExpr
    ? `select set_config('request.jwt.claim.sub', ${uidExpr}, false);\nset role ${role};\n`
    : `select set_config('request.jwt.claim.sub', '', false);\nset role ${role};\n`;
  const scripts = {
    progress_save: `\\set u random(1, ${users})\n${as("authenticated", "md5('lt-user-' || :u)::uuid::text")}insert into public.progress (user_id, state, client_version) values (md5('lt-user-' || :u)::uuid, '${state}'::jsonb, 3) on conflict (user_id) do update set state = excluded.state, client_version = excluded.client_version returning updated_at;\nreset role;\n`,
    progress_load: `\\set u random(1, ${users})\n${as("authenticated", "md5('lt-user-' || :u)::uuid::text")}select state, updated_at from public.progress where user_id = md5('lt-user-' || :u)::uuid;\nreset role;\n`,
    analytics_ingest: `${as("anon")}select loadtest.bench_reset();\nselect loadtest.bench_ingest(gen_random_uuid(), '${batch}'::jsonb);\nreset role;\n`,
    launch_join: `\\set n random(1, 2000000000)\n${as("anon")}select public.launch_join(jsonb_build_object('email', 'pgb' || :n || '-' || :client_id || '@example.test', 'first_name', 'New', 'marketing_consent', true, 'consent_wording', 'Load test wording'));\nreset role;\n`,
    launch_status: `\\set i random(1, ${confirmed})\n${as("anon")}select public.launch_status((select loadtest.wkey(p.i) from loadtest.pool_confirmed p where p.n = :i));\nreset role;\n`,
    launch_public_count: `${as("anon")}select public.launch_public_count();\nreset role;\n`,
    live_since: `\\set h random(1, ${running})\n${as("authenticated", "md5('lt-user-' || (3 * :h - 1))::uuid::text")}select public.live_since(md5('lt-trial-' || :h)::uuid, 0);\nreset role;\n`,
    household_pass_for_me: `\\set u random(1, ${3 * households})\n${as("authenticated", "md5('lt-user-' || :u)::uuid::text")}select public.household_pass_for_me();\nreset role;\n`,
    entitlements_load: `\\set u random(1, ${users})\n${as("authenticated", "md5('lt-user-' || :u)::uuid::text")}select pass, source, granted_at from public.entitlements where revoked_at is null;\nreset role;\n`,
    verify_certificate: `\\set c random(1, ${certs})\n${as("anon")}select * from public.verify_certificate(loadtest.code(:c, 12));\nreset role;\n`,
  };
  for (const [k, v] of Object.entries(scripts)) fs.writeFileSync(path.join(dir, k + ".sql"), v);
  // pgbench reads loadtest.* as anon (launch_status's key lookup); the throwaway database lets it.
  psql("grant usage on schema loadtest to anon, authenticated; grant select on loadtest.pool_confirmed to anon;");
  psql("update public.analytics_hourly set events = 0 where hour = date_trunc('hour', now());");
  psql("grant execute on all functions in schema loadtest to anon, authenticated;");
  // Assumed launch-day mix, per 100 database calls (docs/loadtest.md explains the weights).
  const mixes = {
    "launch-day mix": { progress_save: 30, progress_load: 8, analytics_ingest: 20, launch_join: 6, launch_status: 2, launch_public_count: 4,
      live_since: 12, household_pass_for_me: 6, entitlements_load: 8, verify_certificate: 4 },
    "launch-day mix without launch_status": { progress_save: 30, progress_load: 8, analytics_ingest: 20, launch_join: 6, launch_public_count: 4,
      live_since: 12, household_pass_for_me: 6, entitlements_load: 8, verify_certificate: 4 },
    "sign-ups only": { launch_join: 1 },
    "progress saves only": { progress_save: 1 },
    "launch_status only": { launch_status: 1 },
  };
  const results = [];
  for (const [label, mix] of Object.entries(mixes)) {
    const a = ["-n", "-c", String(opt.clients), "-j", String(Math.min(opt.clients, 4)), "-T", String(opt.seconds), "-r", "--no-vacuum"];
    for (const [k, w] of Object.entries(mix)) a.push("-f", `${path.join(dir, k + ".sql")}@${w}`);
    a.push(opt.db);
    const r = spawnSync("pgbench", a, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const txt = (r.stdout || "") + (r.stderr || "");
    fs.writeFileSync(path.join(OUT, `pgbench-${label.replace(/\W+/g, "-")}.txt`), txt);
    const tps = /tps = ([\d.]+) \(without initial connection time\)/.exec(txt);
    const lat = /latency average = ([\d.]+) ms/.exec(txt);
    const failed = /number of failed transactions: (\d+)/.exec(txt);
    const per = [];
    for (const m of txt.matchAll(/SQL script \d+: \S*?([\w-]+)\.sql\n - weight: \d+ \([^)]*\)\n - (\d+) transactions \(([\d.]+)% of total, tps = ([\d.]+)\)[\s\S]*?latency average = ([\d.]+) ms/g)) {
      per.push({ script: m[1], tps: +m[4], latency: +m[5] });
    }
    if (!per.length && Object.keys(mix).length === 1 && tps) per.push({ script: Object.keys(mix)[0], tps: +tps[1], latency: lat ? +lat[1] : null });
    results.push({ label, clients: opt.clients, seconds: opt.seconds, tps: tps ? +tps[1] : null, latency: lat ? +lat[1] : null,
      failed: failed ? +failed[1] : null, per, ok: r.status === 0 });
    log(`  pgbench ${label}: ${tps ? tps[1] : "?"} calls/s, average ${lat ? lat[1] : "?"} ms${r.status ? " (pgbench failed, see output)" : ""}`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  return results;
}

/* ---------- Run ---------- */
const report = { when: new Date().toISOString(), options: opt, migrations: { before: before.length, after }, sizes, dbBytes, phases: {} };
const host = rows(`select version(), current_setting('shared_buffers'), current_setting('work_mem'), current_setting('max_parallel_workers_per_gather')`)[0];
report.host = { postgres: host[0], shared_buffers: host[1], work_mem: host[2], parallel_workers: host[3], cpus: os.cpus().length,
  memory_gb: Math.round(os.totalmem() / 1073741824) };

log("timing BEFORE " + opt.split + "...");
report.phases.before = { timings: timePhase("before") };
if (opt.plans) report.phases.before.seqscans = plansPhase("before");

if (after.length) {
  log(`applying ${after.join(", ")} and comparing the answers of the rewritten functions (one transaction)...`);
  const sql = ["begin;", file("scripts/loadtest/compare.sql"), "select loadtest.capture('before');"]
    .concat(after.map((m) => file("supabase/migrations/" + m)))
    .concat(["analyze;", "select loadtest.capture('after');", "select loadtest.compare();", "commit;"]).join("\n");
  const r = psql(sql, { allowFail: true });
  if (r.status !== 0) {
    fs.writeFileSync(path.join(OUT, "compare-error.txt"), r.err);
    throw new Error("the answers before and after " + opt.split + " differ, or the migration failed:\n" + r.err.slice(-3000));
  }
  report.compare = rows("select name, same::text, coalesce(note, '') from loadtest.compared order by name").map(([name, same, note]) => ({ name, same: same === "true", note }));
  log(`  answers compared: ${report.compare.length} calls, all identical`);
  psql("vacuum analyze;");
  log("timing AFTER...");
  report.phases.after = { timings: timePhase("after") };
  if (opt.plans) report.phases.after.seqscans = plansPhase("after");
}

if (opt.pgbench) {
  log(`pgbench: ${opt.clients} clients, ${opt.seconds} s per mix...`);
  report.pgbench = pgbenchRun();
}

/* ---------- Report ---------- */
const f = (v) => (v === null || v === undefined ? "-" : v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.round(v).toLocaleString("en-GB"));
const md = [];
md.push(`# Load test results (${report.when})`, "",
  `Scale ${opt.scale} (${sizes.find((s) => s.table === "users")?.rows ?? "?"} accounts, ${sizes.find((s) => s.table === "waitlist")?.rows ?? "?"} waitlist rows, ` +
  `${sizes.find((s) => s.table === "analytics_events")?.rows ?? "?"} usage events); database ${(dbBytes / 1048576).toFixed(0)} MB. ` +
  `PostgreSQL ${report.host.postgres.split(" ")[1]}, ${report.host.cpus} CPUs, ${report.host.memory_gb} GB, shared_buffers ${report.host.shared_buffers}, ` +
  `work_mem ${report.host.work_mem}. Times in milliseconds, one call at a time, from inside the database (no network, no commit).`, "");
const B = report.phases.before.timings, A = report.phases.after?.timings;
md.push(A ? `| Call | Area | p50 before | p95 before | p50 after | p95 after | Faster (p50) | Errors |` : `| Call | Area | Calls | p50 | p95 | max | Errors |`);
md.push(A ? "|---|---|---:|---:|---:|---:|---:|---|" : "|---|---|---:|---:|---:|---:|---|");
for (const b of B) {
  const a = A && A.find((x) => x.name === b.name);
  const err = [b.errors ? `${b.errors} before: ${b.error}` : "", a && a.errors ? `${a.errors} after: ${a.error}` : ""].filter(Boolean).join("; ");
  if (A) md.push(`| ${b.name} | ${b.area} | ${f(b.p50)} | ${f(b.p95)} | ${f(a?.p50)} | ${f(a?.p95)} | ${b.p50 && a?.p50 ? (b.p50 / a.p50).toFixed(1) + "x" : "-"} | ${err} |`);
  else md.push(`| ${b.name} | ${b.area} | ${b.calls} | ${f(b.p50)} | ${f(b.p95)} | ${f(b.max)} | ${err} |`);
}
for (const ph of Object.keys(report.phases)) {
  const s = report.phases[ph].seqscans;
  if (!s) continue;
  const hit = Object.entries(s).filter(([, v]) => v.length);
  md.push("", `Sequential scans of tables with 10,000+ rows, ${ph}: ` + (hit.length ? "" : "none."));
  for (const [k, v] of hit) md.push(`- ${k}: ${v.join(", ")}`);
}
if (report.compare) md.push("", `Answers compared before and after ${opt.split} on the seeded data: ${report.compare.length} calls, all identical.`);
if (report.pgbench) {
  md.push("", `pgbench, ${opt.clients} clients at once, ${opt.seconds} s each (calls per second; average latency in ms):`, "", "| Mix | Calls/s | Avg ms | Failed | Per call |", "|---|---:|---:|---:|---|");
  for (const p of report.pgbench) md.push(`| ${p.label} | ${f(p.tps)} | ${f(p.latency)} | ${p.failed ?? "-"} | ${p.per.map((x) => `${x.script} ${f(x.tps)}/s ${f(x.latency)} ms`).join("; ")} |`);
}
md.push("", "Largest tables:", "", "| Table | Rows | Size |", "|---|---:|---:|");
for (const s of sizes.slice(0, 15)) md.push(`| ${s.table} | ${s.rows.toLocaleString("en-GB")} | ${(s.bytes / 1048576).toFixed(1)} MB |`);
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(report, null, 2));
fs.writeFileSync(path.join(OUT, "report.md"), md.join("\n") + "\n");
console.log("\n" + md.join("\n") + "\n");
log(`report: ${path.join(OUT, "report.md")}; plans: ${path.join(OUT, "plans-*")}`);

if (!opt.keep) { psql(`drop database if exists ${opt.db};`, { db: "postgres" }); log(`dropped ${opt.db}`); }
else log(`kept ${opt.db} (drop it with: psql -d postgres -c 'drop database ${opt.db}')`);
