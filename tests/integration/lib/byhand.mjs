/* The launch by hand (docs/launch-by-hand.md), rehearsed against the local stack (IT_BYHAND=1, run.sh):
   1. the database comes from dist/supabase-all-in-one.sql (npm run supabase:bundle), run on a database that has none
      of the app's tables, the way the Supabase dashboard's SQL Editor runs a paste: the whole file as one query, as
      the postgres role (not a superuser, as on a hosted project). Then pasted a second time, which must change nothing.
   2. the integration test data (stack/seed.sql) goes in after it, as the Supabase CLI would seed it.
   3. the app is pointed at the stack by npm run connect:supabase (scripts/byhand/connect.mjs, with --local), run on a
      scratch copy of the repository's www/ in .stack/byhand/, never on the repository itself. That copy's www/ is
      what the journeys serve (stage.mjs --from), with overlay-byhand.json switching the accounts flags on in the
      staged copy only.
   Nothing here contacts anything but the local stack. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { writeBundle } from "../../../scripts/byhand/bundle.mjs";
import { connectSupabase } from "../../../scripts/byhand/connect.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..", "..");

/* The SQL Editor's way: one query with the whole text (the simple query protocol), notices collected. */
async function paste(dbUrl, sql) {
  const c = new pg.Client({ connectionString: dbUrl });
  const notices = [];
  c.on("notice", (n) => notices.push(n.message));
  await c.connect();
  try {
    const who = (await c.query("select current_user as u, (select rolsuper from pg_roles where rolname = current_user) as su")).rows[0];
    const t0 = Date.now();
    await c.query(sql);
    return { notices, ms: Date.now() - t0, role: who.u, superuser: who.su };
  } finally { await c.end(); }
}

/* Returns { www, bundle, first, second, connect } for the journeys to check and report. */
export async function byhandPrepare({ work, dbUrl, api, anonKey }) {
  const dir = path.join(work, "byhand");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  /* 1. The bundle, made from this checkout into the scratch folder (not dist/), and pasted twice. */
  const b = writeBundle(ROOT, { out: path.join(dir, "dist") });
  const fresh = await (async () => {
    const c = new pg.Client({ connectionString: dbUrl }); await c.connect();
    try { return (await c.query("select to_regclass('public.profiles') is null as fresh")).rows[0].fresh; } finally { await c.end(); }
  })();
  const first = await paste(dbUrl, b.all);
  const second = await paste(dbUrl, b.all);
  /* 2. The test data. */
  await paste(dbUrl, fs.readFileSync(path.join(HERE, "..", "stack", "seed.sql"), "utf8"));
  /* 3. A scratch copy of what connect:supabase reads and writes, outside this checkout: inside it, git finds the
     checkout's branch, and on main (as on GitHub) the branch rule refuses, as it should for a real launch. */
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "byhand-repo-"));
  fs.cpSync(path.join(ROOT, "www"), path.join(scratch, "www"), { recursive: true });
  fs.cpSync(path.join(ROOT, "worker", "email", "auth-templates"), path.join(scratch, "worker", "email", "auth-templates"), { recursive: true });
  const before = fs.readFileSync(path.join(scratch, "www", "config.js"), "utf8");
  const lines = [];
  const res = connectSupabase({ url: api, key: anonKey, local: true }, { root: scratch, out: (l) => lines.push(l) });
  const after = fs.readFileSync(path.join(scratch, "www", "config.js"), "utf8");
  return {
    www: path.join(scratch, "www"),
    bundle: { fingerprint: b.fingerprint, migrations: b.migrations.length, bytes: b.bytes, fresh },
    first, second,
    connect: { res, lines, before, after, keyShown: lines.some((l) => l.includes(anonKey)) }
  };
}
