#!/usr/bin/env node
/* npm run supabase:bundle: the whole database as SQL to paste into the Supabase dashboard's SQL Editor, for the launch
   by hand (docs/launch-by-hand.md), where nobody hands an access token to a script.
     dist/supabase-all-in-one.sql      every supabase/migrations/*.sql in order, then supabase/word-filter.sql and
                                       supabase/answer-key.sql (their own begin/commit taken out, as provision does)
     dist/supabase-part-01-of-NN.sql   the same in parts of about 256 KB (whole migrations only), for when the editor
                                       will not take the one file; paste them in order
   Each migration is one DO block: if supabase_migrations.schema_migrations (the list the Supabase CLI,
   npm run setup:supabase and npm run provision:supabase use) already has its version, it is skipped; otherwise the
   migration runs and its line is added, in the same statement, so the two can never part. So pasting again is safe and
   only adds what is new, and a paste that stops half way leaves whole migrations behind, never half of one, whether
   the editor runs the paste as one transaction or statement by statement. The word filter and the answer key only add
   and update, so they run every time (each in one DO block, so their temporary tables work either way).
   The files are made from the repository and nothing else, so the same checkout always gives the same bytes (the
   fingerprint in their first lines). dist/ is not committed (.gitignore): run this again after a new migration.
     npm run supabase:bundle                         write the files
     npm run supabase:bundle -- --part-kb 128        smaller parts
     npm run supabase:bundle -- --out DIR            somewhere else than dist/
   Plain Node, no packages; it contacts nothing. */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { parseArgs } from "util";
import { pathToFileURL } from "url";
import { REPO, Stop, transactionProblems, withoutOuterTransaction, readText } from "../provision/lib.mjs";
import { migrations } from "../provision/supabase.mjs";
import { main } from "../golive/lib.mjs";

export const TRACK_SQL = "create schema if not exists supabase_migrations;\ncreate table if not exists supabase_migrations.schema_migrations (version text not null primary key, statements text[], name text);\n";
export const FILTERS = ["supabase/word-filter.sql", "supabase/answer-key.sql"];
export const ALL_NAME = "supabase-all-in-one.sql";
export const partName = (i, n) => "supabase-part-" + String(i).padStart(2, "0") + "-of-" + String(n).padStart(2, "0") + ".sql";
const sq = (s) => "'" + String(s).replace(/'/g, "''") + "'";

/* A dollar-quote tag that does not occur in the text (the migrations use $$ and a few named tags). */
export function tagFor(text, base) {
  for (let i = 0; ; i++) {
    const tag = "$" + base + (i ? "_" + i : "") + "$";
    if (!text.includes(tag)) return tag;
  }
}
/* One migration as one statement: skipped when recorded, otherwise run and recorded together. */
export function wrapMigration(sql, m) {
  const inner = tagFor(sql, "tr_sql_" + m.version), outer = tagFor(sql + inner, "tr_do_" + m.version);
  return "-- " + m.version + "_" + m.name + ".sql\n" +
    "do " + outer + "\nbegin\n" +
    "  if exists (select 1 from supabase_migrations.schema_migrations where version = " + sq(m.version) + ") then\n" +
    "    raise notice '" + m.version + " already recorded: skipped';\n    return;\n  end if;\n" +
    "  execute " + inner + "\n" + sql.replace(/\s+$/, "") + "\n" + inner + ";\n" +
    "  insert into supabase_migrations.schema_migrations (version, name) values (" + sq(m.version) + ", " + sq(m.name) + ");\n" +
    "  raise notice '" + m.version + " ran';\nend\n" + outer + ";\n";
}
/* The word filter or the answer key: without its own begin/commit, in one DO block (its temporary table is dropped at
   the end of the transaction, which is then at least this statement). */
export function wrapFilter(sql, rel) {
  const body = withoutOuterTransaction(sql);
  const inner = tagFor(body, "tr_sql_filter"), outer = tagFor(body + inner, "tr_do_filter");
  return "-- " + rel + " (adds and updates; runs every time)\n" +
    "do " + outer + "\nbegin\n  execute " + inner + "\n" + body.replace(/\s+$/, "") + "\n" + inner + ";\nend\n" + outer + ";\n";
}
/* At the start of the first part (and the one file): stop, changing nothing, if the app's tables are there but no
   migration is recorded (set up by hand earlier, outside this list): running 0001 again would fail half way through. */
const GUARD_FRESH = "do $tr_guard$\nbegin\n" +
  "  if not exists (select 1 from supabase_migrations.schema_migrations) and to_regclass('public.profiles') is not null then\n" +
  "    raise exception 'This database already has the app''s tables but no record of which migrations made them, so nothing was run. See docs/launch-by-hand.md, \"If the paste stops\".';\n" +
  "  end if;\nend\n$tr_guard$;\n";
/* At the start of a later part: the part before it must have run. */
const guardAfter = (version, prev) => "do $tr_guard$\nbegin\n" +
  "  if not exists (select 1 from supabase_migrations.schema_migrations where version = " + sq(version) + ") then\n" +
  "    raise exception 'Run part " + prev + " first: migration " + version + " is not in the database yet. Nothing in this part was run.';\n" +
  "  end if;\nend\n$tr_guard$;\n";

function header(lines) {
  return lines.map((l) => "-- " + l).join("\n").replace(/-- \n/g, "--\n") + "\n";
}

/* makeBundle(root, { partKb }) -> { fingerprint, all, parts: [{ name, sql, from, to }], migrations, bytes } */
export function makeBundle(root = REPO, { partKb = 256 } = {}) {
  const ms = migrations(root);
  if (!ms.length) throw new Stop("No migrations in supabase/migrations.");
  const seen = new Set();
  for (const m of ms) { if (seen.has(m.version)) throw new Stop("Two migrations are numbered " + m.version + "."); seen.add(m.version); }
  const brand = JSON.parse(readText(root, "www/brand.json"));
  const name = String(brand.name || "the app");
  const blocks = ms.map((m) => {
    const sql = readText(root, m.rel);
    const probs = transactionProblems(sql);
    if (probs.length) throw new Stop(m.rel + " has " + probs.join(", ") + ", so it cannot go in the bundle.");
    return { m, sql: wrapMigration(sql, m) };
  });
  const filters = FILTERS.map((rel) => wrapFilter(readText(root, rel), rel)).join("\n");
  const hash = crypto.createHash("sha256");
  for (const b of blocks) hash.update(b.sql);
  hash.update(filters);
  const fingerprint = hash.digest("hex").slice(0, 16);
  const first = ms[0].version, last = ms[ms.length - 1].version;
  const common = [
    "GENERATED by npm run supabase:bundle (scripts/byhand/bundle.mjs) from supabase/migrations (" + first + " to " + last + ", " + ms.length + " files),",
    "supabase/word-filter.sql and supabase/answer-key.sql. Do not edit: change those and run the command again.",
    "Fingerprint " + fingerprint + " (the same checkout always gives the same fingerprint).",
    "",
    "Safe to paste again: each migration is skipped if supabase_migrations.schema_migrations already lists it, and runs",
    "together with its line in that list otherwise. The word filter and the answer key only add and update, so they run",
    "every time. If the editor reports an error, nothing from the migration that failed is kept; paste the same file",
    "again once the cause is fixed and it carries on from there (docs/launch-by-hand.md, \"If the paste stops\")."
  ];
  const all = header([name + ": the whole database in one paste, for the Supabase dashboard's SQL Editor (docs/launch-by-hand.md).", ...common]) +
    "\n" + TRACK_SQL + GUARD_FRESH + "\n" + blocks.map((b) => b.sql).join("\n") + "\n" + filters;

  /* Parts: whole migrations, each part under partKb where it can be (a migration bigger than that is a part alone);
     the word filter and the answer key go with the last migrations. */
  const limit = Math.max(16, Number(partKb) || 256) * 1024;
  const groups = [];
  let cur = [], size = 0;
  for (const b of blocks) {
    const n = Buffer.byteLength(b.sql);
    if (cur.length && size + n > limit) { groups.push(cur); cur = []; size = 0; }
    cur.push(b); size += n;
  }
  if (cur.length) groups.push(cur);
  if (groups.length > 1 && size + Buffer.byteLength(filters) > limit) groups.push([]);
  const N = groups.length;
  const parts = groups.map((g, i) => {
    const prevV = i ? groups[i - 1][groups[i - 1].length - 1].m.version : "";
    const from = g.length ? g[0].m.version : "", to = g.length ? g[g.length - 1].m.version : "";
    const what = g.length ? "migrations " + from + " to " + to : "the word filter and the answer key";
    const sql = header([name + ": the database in " + N + " parts, part " + (i + 1) + " of " + N + " (" + what + (i === N - 1 && g.length ? ", then the word filter and the answer key" : "") + ").",
      "Paste the parts in order into the Supabase SQL Editor, one at a time, pressing Run after each. Use these only if",
      ALL_NAME + " is too big for the editor; they make exactly the same database.", ...common]) +
      "\n" + TRACK_SQL + (i === 0 ? GUARD_FRESH : guardAfter(prevV, i)) + "\n" + g.map((b) => b.sql).join("\n") + (i === N - 1 ? "\n" + filters : "");
    return { name: partName(i + 1, N), sql, from, to };
  });
  return { fingerprint, all, parts, migrations: ms, bytes: Buffer.byteLength(all) };
}

/* Writes the files (and removes parts left from an earlier run with a different count). */
export function writeBundle(root = REPO, { out, partKb } = {}) {
  const b = makeBundle(root, { partKb });
  const dir = path.resolve(root, out || "dist");
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (/^supabase-part-\d+-of-\d+\.sql$/.test(f)) fs.unlinkSync(path.join(dir, f));
  fs.writeFileSync(path.join(dir, ALL_NAME), b.all);
  for (const p of b.parts) fs.writeFileSync(path.join(dir, p.name), p.sql);
  return Object.assign(b, { dir });
}

const kb = (n) => (n / 1024).toFixed(0) + " KB";
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(async () => {
    let v;
    try { v = parseArgs({ options: { out: { type: "string" }, "part-kb": { type: "string" }, root: { type: "string" }, help: { type: "boolean", short: "h" } } }).values; }
    catch (e) { console.error(e.message + "\nSee: npm run supabase:bundle -- --help"); return 2; }
    if (v.help) { console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\* ?/, "")); return 0; }
    const root = v.root ? path.resolve(v.root) : REPO;
    const b = writeBundle(root, { out: v.out, partKb: v["part-kb"] });
    const rel = (f) => path.relative(process.cwd(), path.join(b.dir, f));
    console.log("The database for the SQL Editor (" + b.migrations.length + " migrations, " + b.migrations[0].version + " to " + b.migrations[b.migrations.length - 1].version + ", then the word filter and the answer key; fingerprint " + b.fingerprint + "):");
    console.log("  " + rel(ALL_NAME) + "  " + kb(b.bytes) + "  paste this one first");
    console.log("  or, if the editor will not take it, in " + b.parts.length + " parts, in order:");
    for (const p of b.parts) console.log("    " + rel(p.name) + "  " + kb(Buffer.byteLength(p.sql)) + "  " + (p.from ? p.from + " to " + p.to : "word filter and answer key"));
    console.log("Guide: docs/launch-by-hand.md, step 2.");
    return 0;
  });
}
