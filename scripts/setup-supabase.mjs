#!/usr/bin/env node
/* npm run setup:supabase: switch accounts on with one command, once the Supabase project exists (docs/switch-on.md).
   1. Takes the project address and the anon (public) key, and checks them: the address looks like a Supabase project,
      the key is the PUBLIC one (a service_role or sb_secret_ key is refused: it would be public in config.js).
   2. Adds the database tables: every file in supabase/migrations in order, then the word filter and the theory answer
      key. With a database connection string (SUPABASE_DB_URL, or typed when asked) it uses psql; otherwise the Supabase
      CLI if installed (supabase link + supabase db push); with neither it explains how to get one. Each migration runs
      in one transaction and is recorded in supabase_migrations.schema_migrations (the table the Supabase CLI uses),
      so running this again only adds what is new.
   3. Optionally runs the database rule checks (supabase/tests/run.sh) on a LOCAL PostgreSQL, never on the project.
   4. Checks the project answers, then writes supabaseUrl and supabaseAnonKey into www/config.js on a new branch,
      switch-on/supabase, with a commit. Never on main, never pushed, and no secret key is ever written to a file.
   5. Prints the steps left in the Supabase dashboard (sign-in addresses, email template) from supabase/README.md.

     npm run setup:supabase
     npm run setup:supabase -- --url https://abcdefghijklmnopqrst.supabase.co --anon-key eyJ... [--yes]
     npm run setup:supabase -- --dry-run          show every step, change and contact nothing
   Options: --through 0042 (stop after that migration), --mark-applied-through 0042 (record migrations you already ran
   by hand in the SQL editor, without running them again), --skip-migrations, --run-checks, --no-health,
   --custom-domain (allow an address that is not *.supabase.co), --branch NAME, --root DIR, --yes (never ask),
   --verify-ca FILE (check the database server's certificate against this CA certificate: sslmode=verify-full).
   The connection is encrypted (sslmode=require) unless the connection string says otherwise, but without --verify-ca
   (or sslmode=verify-full&sslrootcert=FILE in the connection string) the server's certificate is not checked, so on an
   untrusted network a machine in the middle could read the database password: it prints a one-line warning then.
   Supabase's CA certificate: dashboard, Project Settings, Database, SSL Configuration, Download certificate.
   Environment: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_DB_URL (the connection string, with the database password;
   safer here than on the command line, where it would be kept in your shell history). */
import fs from "fs";
import path from "path";
import { parseArgs } from "util";
import { REPO, CONFIG_REL, Stop, main, readConfig, setConfig, changedLines, secretKind, jwtPayload, mask, maskDbUrl,
  checkBranch, makeBranch, commitFiles, interactive, ask, confirm, run, hasCommand, checkSupabase, webUrl } from "./golive/lib.mjs";

const REGION = "eu-west-2";

/* The project ref (the 20 letters before .supabase.co), or "". */
function projectRef(url) {
  const m = /^https:\/\/([a-z0-9]{20})\.supabase\.co$/.exec(String(url || ""));
  return m ? m[1] : "";
}
function normaliseUrl(raw) {
  return String(raw || "").trim().replace(/\/+$/, "").replace(/\/(rest|auth)\/v1$/, "");
}
/* What a database connection string tells us: { env (PG* variables for psql), ref, region, shown, verified, local }.
   TLS: sslmode from the string, else "require" ("prefer" for localhost); sslrootcert from the string is passed on too
   (psql reads only the PG* variables here, not the string). verifyCa (--verify-ca FILE) sets verify-full with that CA,
   whatever the string said. verified: the server's certificate and name are checked (verify-full, or verify-ca). */
function parseDbUrl(raw, verifyCa) {
  let u;
  try { u = new URL(String(raw || "").trim()); } catch (e) { throw new Stop("The database connection string is not in the form postgresql://user:password@host:port/postgres."); }
  if (!/^postgres(ql)?:$/.test(u.protocol)) throw new Stop("The database connection string must start postgresql:// (Supabase: Connect, then Connection string).");
  const user = decodeURIComponent(u.username), host = u.hostname;
  const direct = /^db\.([a-z0-9]{20})\.supabase\.co$/.exec(host);
  const pooler = /^aws-\d+-([a-z]+-[a-z]+-\d)\.pooler\.supabase\.com$/.exec(host);
  const ref = direct ? direct[1] : (/^postgres\.([a-z0-9]{20})$/.exec(user) || [])[1] || "";
  const local = /^(localhost|127\.0\.0\.1)$/.test(host);
  const env = { PGHOST: host, PGPORT: u.port || "5432", PGUSER: user, PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: (u.pathname || "/postgres").slice(1) || "postgres",
    PGSSLMODE: u.searchParams.get("sslmode") || (local ? "prefer" : "require"), PGCONNECT_TIMEOUT: "10" };
  if (u.searchParams.get("sslrootcert")) env.PGSSLROOTCERT = u.searchParams.get("sslrootcert");
  if (verifyCa) { env.PGSSLMODE = "verify-full"; env.PGSSLROOTCERT = verifyCa; }
  return { env, ref, region: pooler ? pooler[1] : "", shown: maskDbUrl(raw), local, verified: /^verify-(full|ca)$/.test(env.PGSSLMODE) };
}
/* One line on how the database connection is protected; a warning when the server's certificate is not checked. */
function tlsLine(db) {
  if (db.verified) return "TLS: " + db.env.PGSSLMODE + (db.env.PGSSLROOTCERT ? " with " + db.env.PGSSLROOTCERT : "") + " (the server's certificate is checked).";
  if (db.local) return "TLS: " + db.env.PGSSLMODE + " (a database on this computer).";
  return "WARNING: TLS sslmode=" + db.env.PGSSLMODE + " encrypts but does not check the server's certificate; to check it, download Supabase's CA certificate (Project Settings, Database, SSL) and run again with --verify-ca <file> (or add ?sslmode=verify-full&sslrootcert=<file> to the connection string).";
}
/* Migrations in order: [{ version: "0001", name: "init", file }]. */
function migrations(root) {
  const dir = path.join(root, "supabase", "migrations");
  return fs.readdirSync(dir).filter((f) => /^\d+_[\w-]+\.sql$/.test(f)).sort().map((f) => {
    const m = /^(\d+)_([\w-]+)\.sql$/.exec(f);
    return { version: m[1], name: m[2], file: path.join(dir, f) };
  });
}

const TRACK_SQL = "create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations (version text not null primary key, statements text[], name text);";
const sq = (s) => "'" + String(s).replace(/'/g, "''") + "'";

function psql(db, args) {
  return run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1"].concat(args), { env: db.env });
}

main(async () => {
  let a;
  try {
    a = parseArgs({ options: {
      url: { type: "string" }, "anon-key": { type: "string" }, "db-url": { type: "string" }, through: { type: "string" },
      "mark-applied-through": { type: "string" }, "skip-migrations": { type: "boolean" }, "run-checks": { type: "boolean" },
      "no-health": { type: "boolean" }, "custom-domain": { type: "boolean" }, "dry-run": { type: "boolean" }, yes: { type: "boolean", short: "y" },
      branch: { type: "string" }, root: { type: "string" }, "verify-ca": { type: "string" }, help: { type: "boolean", short: "h" } } }).values;
  } catch (e) { console.error(e.message + "\nSee: npm run setup:supabase -- --help"); return 2; }
  if (a.help) { console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\* ?/, "")); return 0; }
  const root = path.resolve(a.root || process.env.GOLIVE_ROOT || REPO);
  const dry = !!a["dry-run"], asking = interactive(a);
  const branch = a.branch || "switch-on/supabase";
  let verifyCa = "";
  if (a["verify-ca"] !== undefined) {
    verifyCa = path.resolve(String(a["verify-ca"]));
    if (!a["verify-ca"] || !fs.existsSync(verifyCa) || !fs.statSync(verifyCa).isFile()) throw new Stop("--verify-ca needs the CA certificate file (Supabase: Project Settings, Database, SSL Configuration, Download certificate). Not found: " + (a["verify-ca"] || "(nothing given)") + ". Nothing was changed.");
    if (!/-----BEGIN CERTIFICATE-----/.test(fs.readFileSync(verifyCa, "utf8"))) throw new Stop("--verify-ca " + a["verify-ca"] + " is not a PEM certificate (it should start -----BEGIN CERTIFICATE-----). Nothing was changed.");
  }
  const say = (s = "") => console.log(s);
  say("Pawprentice: switch on Supabase (accounts)" + (dry ? " - DRY RUN: nothing will be changed or contacted" : "") + "\n");

  /* 0. The branch must be possible before anything else happens. */
  if (!dry) checkBranch(root, branch, [CONFIG_REL]);
  else if (/^(main|master)$/.test(branch)) throw new Stop("Refusing to use the branch \"" + branch + "\": changes go on their own branch, never on main.");

  /* 1. Address and public key. */
  let url = normaliseUrl(a.url || process.env.SUPABASE_URL || "");
  if (!url && asking) url = normaliseUrl(await ask("Project URL (Supabase: Project Settings, API; like https://abcdefghijklmnopqrst.supabase.co): "));
  if (!url) throw new Stop("No project address. Give it with --url https://<ref>.supabase.co (or SUPABASE_URL).");
  let ref = projectRef(url);
  if (!ref) {
    if (!webUrl(url)) throw new Stop("\"" + url + "\" is not a web address. It should look like https://abcdefghijklmnopqrst.supabase.co");
    if (!a["custom-domain"]) throw new Stop("\"" + url + "\" does not look like a Supabase project address (https://<20 letters>.supabase.co). If it really is your project's own custom domain, add --custom-domain.");
    say("Note: " + url + " is not a *.supabase.co address; using it because of --custom-domain.");
  }
  let key = String(a["anon-key"] || process.env.SUPABASE_ANON_KEY || "").trim();
  if (!key && asking) key = await ask("anon public key (Project Settings, API: \"anon public\" or \"publishable\"; NOT service_role): ");
  if (!key) throw new Stop("No anon key. Give it with --anon-key (or SUPABASE_ANON_KEY).");
  const kind = secretKind(key);
  if (kind) throw new Stop("That key is " + kind + ", not the public anon key. It must never go into www/config.js (everyone can read that file). Nothing was changed. Copy the \"anon public\" (or \"publishable\") key instead. If you pasted the secret key anywhere public, roll it in the Supabase dashboard.");
  const payload = jwtPayload(key);
  if (payload) {
    if (payload.role !== "anon") throw new Stop("That key's role is \"" + payload.role + "\", not \"anon\". Copy the anon public key.");
    if (ref && payload.ref && payload.ref !== ref) throw new Stop("That key belongs to another project (" + payload.ref + "), not " + ref + ". Copy the key from the same project as the address.");
  } else if (!/^sb_publishable_/.test(key)) say("Note: the key does not look like a Supabase anon key (eyJ...) or publishable key (sb_publishable_...). Check you copied the whole key.");
  const svc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (svc && svc.trim() === key) throw new Stop("The anon key is the same as SUPABASE_SERVICE_ROLE_KEY. Copy the anon public key instead.");
  say("Project address: " + url);
  say("Public key:      " + mask(key) + (payload ? " (anon)" : ""));
  if (svc) say("SUPABASE_SERVICE_ROLE_KEY is set in your environment: it is not needed here and is never written to a file. It goes into the Workers with npm run setup:worker (wrangler asks for it).");

  /* 2. The database tables. */
  const all = migrations(root);
  const through = a.through || all[all.length - 1].version;
  const wanted = all.filter((m) => m.version <= through);
  let dbUrl = a["db-url"] || process.env.SUPABASE_DB_URL || "";
  if (a["db-url"]) say("Note: a connection string on the command line stays in your shell history. Next time use SUPABASE_DB_URL, or let this ask for it.");
  say("\nRegion: Supabase cannot move a project to another region later. This app expects West EU (London), " + REGION + " (supabase/README.md, step 1).");
  let applied = [];
  if (a["skip-migrations"]) say("Migrations: skipped (--skip-migrations).");
  else {
    const havePsql = !!hasCommand("psql"), haveCli = !!hasCommand("supabase");
    if (!dbUrl && asking && havePsql && !dry) {
      say("\nTo add the tables, paste the database connection string (Supabase: Connect, \"Session pooler\" URI, with your database password in place of [YOUR-PASSWORD]). It is used once and never saved. Press Enter to skip" + (haveCli ? " and use the Supabase CLI instead" : "") + ".");
      dbUrl = await ask("Connection string: ", { hidden: true });
    }
    if (dbUrl) {
      const db = parseDbUrl(dbUrl, verifyCa);
      say("Database: " + db.shown + (db.region ? " (region " + db.region + ")" : ""));
      say(tlsLine(db));
      if (ref && db.ref && db.ref !== ref) throw new Stop("The connection string is for project " + db.ref + ", but the address is project " + ref + ". Nothing was changed.");
      if (db.region && db.region !== REGION) {
        say("WARNING: this project is in " + db.region + ", not " + REGION + " (London). The privacy notice and supabase/README.md assume London.");
        if (!(await confirm("Carry on with " + db.region + " anyway?", a, false))) throw new Stop("Region is " + db.region + ". Create a new project in West EU (London) and run this again, or run with --yes to accept " + db.region + ".");
      } else if (!db.region) say("Check the region yourself: Project Settings, General should say West EU (London).");
      if (!havePsql) throw new Stop(noTools());
      if (dry) {
        say("\nWould run with psql (password passed in PGPASSWORD, never on the command line):");
        say("  psql -c \"" + TRACK_SQL.slice(0, 60) + "...\"   (keeps the list of migrations already run)");
        say("  then, for each migration not yet run, in one transaction each:");
        for (const m of wanted) say("    psql -1 -f supabase/migrations/" + path.basename(m.file));
        say("  then psql -f supabase/word-filter.sql and psql -f supabase/answer-key.sql (both safe to run again)");
      } else applied = applyWithPsql(db, wanted, root, a, say);
    } else if (haveCli) {
      if (!ref) throw new Stop("The Supabase CLI needs a *.supabase.co address. With a custom domain, use a connection string (SUPABASE_DB_URL) instead.");
      if (a.through || a["mark-applied-through"]) throw new Stop("--through and --mark-applied-through work only with a connection string (SUPABASE_DB_URL).");
      say("\nUsing the Supabase CLI (it asks for the database password itself):");
      say("  supabase link --project-ref " + ref);
      say("  supabase db push");
      if (!dry) {
        if (run("supabase", ["link", "--project-ref", ref], { cwd: root, inherit: true }).code !== 0) throw new Stop("supabase link did not work. Check you are logged in (supabase login) and the address is right.");
        if (run("supabase", ["db", "push"], { cwd: root, inherit: true }).code !== 0) throw new Stop("supabase db push stopped. Nothing after the failing migration was run; the message above says why.");
        applied = wanted.map((m) => m.version);
      }
      say("Then, in the Supabase SQL Editor, run supabase/word-filter.sql and supabase/answer-key.sql (the CLI does not run them).");
    } else if (havePsql && dry) {
      say("\nWould ask for the database connection string (hidden as you type), then run each migration with psql:");
      for (const m of wanted) say("    psql -1 -f supabase/migrations/" + path.basename(m.file));
      say("  then supabase/word-filter.sql and supabase/answer-key.sql");
    } else if (havePsql) throw new Stop("No database connection string, so the tables cannot be added. Run this in Terminal without --yes to be asked for it, or set it for this one command: SUPABASE_DB_URL='postgresql://...' npm run setup:supabase (Supabase: Connect, Session pooler URI). Nothing was changed.");
    else throw new Stop(noTools());
  }

  /* 3. The database rule checks, on a local PostgreSQL only. */
  if (a["run-checks"]) {
    const host = process.env.PGHOST || "localhost";
    if (/supabase\.(co|com)$/i.test(host) || (dbUrl && host === parseDbUrl(dbUrl).env.PGHOST)) throw new Stop("The rule checks create and drop test databases, so they only run on a local PostgreSQL, never on the project. Unset PGHOST (or point it at localhost).");
    say("\nRule checks: bash supabase/tests/run.sh on " + host + " (database trialrun_golive_check, created and dropped)");
    if (!dry) {
      const env = { PGHOST: host, TEST_DB: "trialrun_golive_check" };
      if (run("bash", ["supabase/tests/run.sh"], { cwd: root, env, inherit: true }).code !== 0) throw new Stop("The rule checks failed (above). www/config.js was not changed.");
    }
  }

  /* 4. Does the project answer? Then config.js on its own branch. */
  if (!dry && !a["no-health"]) {
    const h = await checkSupabase(url, key, 8000);
    say("\nHealth: " + h.detail);
    if (h.state !== "healthy") throw new Stop("Supabase is not healthy yet, so www/config.js was not changed. " + (h.state === "unreachable" ? "Check the address and your connection." : /migrations/.test(h.detail) ? "Add the tables first (a connection string or the Supabase CLI)." : "") + " Or skip this check with --no-health.");
  }
  const cfgFile = path.join(root, CONFIG_REL);
  const { src } = readConfig(cfgFile);
  const next = setConfig(src, { values: { supabaseUrl: url, supabaseAnonKey: key } });
  say("\nwww/config.js changes:");
  for (const l of changedLines(src, next)) say("  " + l.replace(key, mask(key)));
  if (dry) {
    say("\nDRY RUN: would create the branch " + branch + " and commit www/config.js there. Nothing was changed.");
  } else if (next === src) {
    say("\nwww/config.js already has these values; nothing to commit.");
  } else {
    makeBranch(root, branch, [CONFIG_REL]);
    fs.writeFileSync(cfgFile, next);
    const id = commitFiles(root, [CONFIG_REL], "Switch on Supabase: project address and public key in www/config.js");
    say("\nSaved on the branch " + branch + (id ? " (commit " + id + ")" : "") + ". Nothing is live until that branch is merged into main.");
  }

  /* 5. What is left in the dashboard. */
  const { cfg } = readConfig(cfgFile);
  const site = String(cfg.siteUrl || "").replace(/\/?$/, "/");
  say("\nStill to do in the Supabase dashboard (supabase/README.md, section 3):");
  say("  1. Authentication, Sign In / Providers, Email: Email on, \"Confirm email\" on.");
  say("  2. Authentication, URL Configuration: Site URL " + site + " and Redirect URLs:");
  say("       " + site + "**");
  say("       http://localhost:5173/**");
  say("     (add your Cloudflare Pages and custom domain addresses too when you move: docs/hosting-cloudflare.md)");
  say("  3. Authentication, Emails, Magic Link: add the line  Or type this code in the app: {{ .Token }}");
  say("  4. Before launch: Authentication, Emails, SMTP Settings: your own sender (docs/emails.md).");
  say("  5. Add yourself as the first admin (supabase/README.md, section 10).");
  say("\nThen: npm run golive:check   and, for the pilot: npm run switch-on -- pilot");
  say("Undo: git switch main && git branch -D " + branch + "   (the database tables stay; they are unused while config.js is empty)");
  if (applied.length) say("Migrations run this time: " + applied.join(", "));
  return 0;
});

function noTools() {
  return "To add the tables this needs one of these on your Mac:\n" +
    "  - psql (easiest): brew install libpq && brew link --force libpq, then run this again and paste the connection string\n" +
    "    (Supabase dashboard: Connect, Session pooler URI).\n" +
    "  - or the Supabase CLI: brew install supabase/tap/supabase, then supabase login, then run this again.\n" +
    "  - or by hand: Supabase SQL Editor, paste each file in supabase/migrations in number order, then supabase/word-filter.sql\n" +
    "    and supabase/answer-key.sql; then run this again with --skip-migrations.\n" +
    "Nothing was changed.";
}

function applyWithPsql(db, wanted, root, a, say) {
  let r = psql(db, ["-c", TRACK_SQL]);
  if (r.code !== 0) throw new Stop("Could not connect to the database: " + oneLine(r.err) + "\nCheck the connection string and the password (Supabase: Connect, Session pooler URI).");
  r = psql(db, ["-t", "-A", "-c", "select version from supabase_migrations.schema_migrations order by version"]);
  if (r.code !== 0) throw new Stop("Could not read the list of migrations already run: " + oneLine(r.err));
  const done = new Set(r.out.split("\n").map((s) => s.trim()).filter(Boolean));
  const mark = a["mark-applied-through"];
  if (mark) {
    const ms = wanted.filter((m) => m.version <= mark && !done.has(m.version));
    for (const m of ms) {
      const q = psql(db, ["-c", "insert into supabase_migrations.schema_migrations (version, name) values (" + sq(m.version) + ", " + sq(m.name) + ") on conflict do nothing"]);
      if (q.code !== 0) throw new Stop("Could not record " + m.version + ": " + oneLine(q.err));
      done.add(m.version);
    }
    say("Recorded as already run (not run again): " + (ms.map((m) => m.version).join(", ") || "none"));
  }
  if (!done.size) {
    const t = psql(db, ["-t", "-A", "-c", "select to_regclass('public.profiles') is not null"]);
    if (t.code === 0 && t.out.trim() === "t") throw new Stop("This database already has the app's tables, but no record of which migrations made them (probably pasted into the SQL Editor by hand). Tell me the last one you ran, for example: npm run setup:supabase -- --mark-applied-through 0005. Nothing was changed.");
  }
  const todo = wanted.filter((m) => !done.has(m.version));
  say("\nMigrations: " + done.size + " already run, " + todo.length + " to run.");
  const ran = [];
  for (const m of todo) {
    process.stdout.write("  " + path.basename(m.file) + " ... ");
    const q = psql(db, ["-1", "-f", m.file, "-c", "insert into supabase_migrations.schema_migrations (version, name) values (" + sq(m.version) + ", " + sq(m.name) + ")"]);
    if (q.code !== 0) { console.log("FAILED"); throw new Stop(path.basename(m.file) + " failed and was rolled back (nothing from it was kept): " + oneLine(q.err) + (ran.length ? "\nThese ran before it and are kept: " + ran.join(", ") : "") + "\nwww/config.js was not changed."); }
    console.log("done"); ran.push(m.version);
  }
  const has = (v) => done.has(v) || ran.includes(v);
  for (const [f, need] of [["supabase/word-filter.sql", "0005"], ["supabase/answer-key.sql", "0017"]]) {
    if (!has(need)) continue;
    process.stdout.write("  " + f + " ... ");
    const q = psql(db, ["-f", path.join(root, f)]);
    if (q.code !== 0) { console.log("FAILED"); throw new Stop(f + " failed: " + oneLine(q.err)); }
    console.log("done");
  }
  return ran;
}
function oneLine(s) { return String(s || "").trim().split("\n").filter(Boolean).slice(-2).join(" ").slice(0, 400); }
