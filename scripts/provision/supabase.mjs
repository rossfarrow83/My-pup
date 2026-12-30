#!/usr/bin/env node
/* npm run provision:supabase: make the Supabase project and set it up, over HTTPS only (docs/provision.md).
   1. Finds the project (named with the brand's slug from www/brand.json, or the one www/config.js already points
      at), or makes it in West EU (London, eu-west-2) in your organisation. The database
      password is made here, strong and random, and is never printed or saved: the app never needs it, and it can be
      reset in the dashboard (Project Settings, Database) if you ever do.
   2. Waits until the project is healthy.
   3. Adds the database tables: every supabase/migrations/*.sql in order, each in one call of the Management API's SQL
      endpoint, which runs it as one transaction (checked at the start of every run with a harmless test), and records
      each in supabase_migrations.schema_migrations exactly as npm run setup:supabase does, so running this again only
      adds new ones. Then the word filter and the answer key (safe to run again).
   4. Reads the public (anon) key and writes supabaseUrl and supabaseAnonKey into www/config.js (public values; the
      file is changed, not committed).
   5. Sign-in settings: Site URL https://<domain>, the redirect addresses (the domain, www, the GitHub Pages address,
      localhost), email sign-in on with "Confirm email", and the magic link and confirm sign-up emails
      (subjects and wording from worker/email/auth-templates). Custom SMTP through Resend is set by provision:resend.
     npm run provision:supabase -- --domain trialrun.example --dry-run      every step, contacting nothing
     npm run provision:supabase -- --domain trialrun.example
   --domain is the site's own domain (not needed once www/brand.json's siteUrl is on it: npm run rebrand -- --domain).
   Options: --ref REF (use this existing project), --org SLUG (when you have more than one organisation), --through 0042,
   --mark-applied-through 0042, --skip-migrations, --skip-auth, --no-templates, --wait-minutes 10, --root DIR.
   Token: SUPABASE_ACCESS_TOKEN (a personal access token), or none through the network proxy, which adds it. */
import fs from "fs";
import path from "path";
import { parseArgs } from "util";
import { pathToFileURL } from "url";
import { SUPABASE } from "./endpoints.mjs";
import { Stop, ApiError, client, defaultDeps, guardBranch, randomSecret, readText, refFromUrl, wait, transactionProblems, withoutOuterTransaction,
  launchBrand, GITHUB_PAGES_URL, REGION } from "./lib.mjs";
import { readConfig, setConfig, changedLines, secretKind, jwtPayload, mask, main, CONFIG_REL } from "../golive/lib.mjs";

const TRACK_SQL = "create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations (version text not null primary key, statements text[], name text);";
const sq = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const FILTERS = [["supabase/word-filter.sql", "0005"], ["supabase/answer-key.sql", "0017"]];
export const redirects = (L) => [L.site + "/**", "https://www." + L.domain + "/**", GITHUB_PAGES_URL + "**", "http://localhost:5173/**"];

export const NEEDS = {
  token: "SUPABASE_ACCESS_TOKEN (Supabase: Account, Access Tokens) - or nothing, through the network proxy",
  makes: ["the project (named with the brand's slug) in eu-west-2 (if missing)", "the database tables", "sign-in settings and the two sign-in emails", "www/config.js supabaseUrl + supabaseAnonKey"]
};

/* Migrations in order: [{ version: "0001", name: "init", rel }]. */
export function migrations(root) {
  const dir = path.join(root, "supabase", "migrations");
  return fs.readdirSync(dir).filter((f) => /^\d+_[\w-]+\.sql$/.test(f)).sort().map((f) => {
    const m = /^(\d+)_([\w-]+)\.sql$/.exec(f);
    return { version: m[1], name: m[2], rel: "supabase/migrations/" + f };
  });
}
/* The SQL sent for one migration: the file, then its line in the list, as one call (one transaction). */
export function migrationCall(sql, m) {
  return sql + "\n;\ninsert into supabase_migrations.schema_migrations (version, name) values (" + sq(m.version) + ", " + sq(m.name) + ");";
}
/* Subjects and wording of the two sign-in emails (worker/email/auth-templates, docs/emails.md). */
export function authEmails(root, withTemplates = true) {
  const subj = {};
  for (const line of readText(root, "worker/email/auth-templates/subjects.txt").split("\n")) {
    const m = /^(\w+):\s*(.+)$/.exec(line.trim());
    if (m) subj[m[1]] = m[2].trim();
  }
  if (!subj.magic_link || !subj.confirm_signup) throw new Stop("worker/email/auth-templates/subjects.txt should name magic_link and confirm_signup.");
  const out = { mailer_subjects_magic_link: subj.magic_link, mailer_subjects_confirmation: subj.confirm_signup };
  if (withTemplates) {
    out.mailer_templates_magic_link_content = readText(root, "worker/email/auth-templates/magic_link.html");
    out.mailer_templates_confirmation_content = readText(root, "worker/email/auth-templates/confirm_signup.html");
  }
  return out;
}
/* The sign-in settings we want, given what the project has now (redirect addresses are added to, never removed). */
export function wantedAuth(current, root, L, withTemplates = true) {
  const have = String(current.uri_allow_list || "").split(",").map((s) => s.trim()).filter(Boolean);
  const list = have.concat(redirects(L).filter((r) => !have.includes(r)));
  const want = Object.assign({ site_url: L.site, uri_allow_list: list.join(","), external_email_enabled: true, mailer_autoconfirm: false }, authEmails(root, withTemplates));
  const patch = {};
  for (const [k, v] of Object.entries(want)) if (current[k] !== v) patch[k] = v;
  return patch;
}

/* The public key: the legacy anon JWT when the project has one, else the publishable key. Never a secret one. */
export async function anonKey(sb, ref) {
  const keys = await sb.get(SUPABASE.apiKeys(ref), { query: { reveal: "false" } });
  const list = Array.isArray(keys) ? keys : [];
  const legacy = list.find((k) => k.name === "anon" && /^eyJ/.test(k.api_key || ""));
  const pub = list.find((k) => k.type === "publishable" && /^sb_publishable_/.test(k.api_key || ""));
  const key = (legacy || pub || {}).api_key || "";
  if (!key) throw new Stop("Supabase did not return a public (anon or publishable) key for " + ref + ".");
  const kind = secretKind(key);
  if (kind) throw new Stop("The key Supabase returned as public looks like " + kind + "; not writing it anywhere.");
  const p = jwtPayload(key);
  if (p && p.role !== "anon") throw new Stop("The public key's role is \"" + p.role + "\", not anon; not writing it anywhere.");
  return key;
}
/* The service role key, for the Workers only: kept in memory, handed straight to Cloudflare's secrets. */
export async function serviceRoleKey(sb, ref, secrets) {
  const keys = await sb.get(SUPABASE.apiKeys(ref), { query: { reveal: "true" } });
  const list = Array.isArray(keys) ? keys : [];
  const legacy = list.find((k) => k.name === "service_role" && /^eyJ/.test(k.api_key || ""));
  const sec = list.find((k) => k.type === "secret" && /^sb_secret_/.test(k.api_key || ""));
  const key = (legacy || sec || {}).api_key || "";
  if (key) secrets.add(key);
  return { key, legacy: !!legacy };
}

/* The project www/config.js points at (its supabaseUrl), or "". */
export function configRef(root) {
  try { return refFromUrl(readConfig(path.join(root, CONFIG_REL)).cfg.supabaseUrl); } catch (e) { return ""; }
}
/* The project ref for the other scripts: --supabase-ref, SUPABASE_URL, or www/config.js. */
export function knownRef(opts, deps) {
  if (opts.supabaseRef) return opts.supabaseRef;
  const fromEnv = refFromUrl(deps.env.SUPABASE_URL);
  if (fromEnv) return fromEnv;
  try { return refFromUrl(readConfig(path.join(deps.root, CONFIG_REL)).cfg.supabaseUrl); } catch (e) { return ""; }
}

export async function provisionSupabase(opts = {}, depsIn = {}) {
  const deps = defaultDeps(depsIn);
  const { out, root } = deps;
  const dry = !!opts.dry;
  const L = launchBrand(root, opts, deps);
  const PROJECT_NAME = L.projectName;
  /* The project www/config.js already uses, when there is one: a later rebrand changes the slug, not the project. */
  const ref0 = opts.ref || configRef(root);
  out(L.name + ": Supabase over its Management API" + (dry ? " - DRY RUN: nothing is contacted or changed" : ""));
  const all = migrations(root);
  const through = opts.through || all[all.length - 1].version;
  const wanted = all.filter((m) => m.version <= through);
  for (const m of wanted) {
    const probs = transactionProblems(readText(root, m.rel));
    if (probs.length) throw new Stop(m.rel + " has " + probs.join(", ") + ", so it cannot run as one call. Nothing was changed.");
  }
  if (dry) {
    out.step("1. The project");
    out.plan(ref0 ? "use the project " + ref0 + (opts.ref ? "" : " (the one in " + CONFIG_REL + ")") : "look for the project \"" + PROJECT_NAME + "\"; if missing, make it in " + REGION + " (London) in " + (opts.org ? "the organisation " + opts.org : "your only organisation") + " with a random database password that is not kept");
    out.plan("wait until it is healthy (up to " + (opts.waitMinutes || 10) + " minutes)");
    out.step("2. The tables (POST /v1/projects/{ref}/database/query, one call = one transaction)");
    out.plan("check that one call really is one transaction (a harmless test table that must vanish)");
    if (opts.skipMigrations) out.skip("migrations (--skip-migrations)");
    else {
      out.plan("run each migration not yet in supabase_migrations.schema_migrations, with its line in that list: " + wanted.map((m) => m.version).join(", "));
      out.plan("then supabase/word-filter.sql and supabase/answer-key.sql (their own begin/commit taken out; safe to run again)");
    }
    out.step("3. The public key");
    out.plan("read the anon (public) key and write supabaseUrl and supabaseAnonKey into " + CONFIG_REL);
    out.step("4. Sign-in settings (PATCH /v1/projects/{ref}/config/auth)");
    if (opts.skipAuth) out.skip("sign-in settings (--skip-auth)");
    else {
      out.plan("Site URL " + L.site + "; redirect addresses added: " + redirects(L).join(", "));
      out.plan("email sign-in on, \"Confirm email\" on; subjects: " + Object.values(authEmails(root, false)).map((s) => "\"" + s + "\"").join(", ") + (opts.noTemplates ? "" : "; wording from worker/email/auth-templates"));
    }
    out("\nNeeds: " + NEEDS.token);
    return { dry: true };
  }

  guardBranch(root);
  const sb = client("supabase", deps);
  /* 1. The project. */
  out.step("1. The project");
  let project;
  if (ref0) {
    project = await sb.get(SUPABASE.project(ref0));
    out.ok("using the project " + project.ref + " (" + project.name + ")" + (opts.ref ? "" : ", the one " + CONFIG_REL + " points at"));
  } else {
    const projects = (await sb.get(SUPABASE.projects())) || [];
    const mine = projects.filter((p) => p.name === PROJECT_NAME && (!opts.org || (p.organization_slug || p.organization_id) === opts.org) && p.status !== "REMOVED");
    if (mine.length > 1) throw new Stop("There are " + mine.length + " projects called \"" + PROJECT_NAME + "\" (" + mine.map((p) => p.ref + " in " + p.region).join(", ") + "). Choose one with --ref. Nothing was changed.");
    if (mine.length) {
      project = mine[0];
      out.ok("the project \"" + PROJECT_NAME + "\" is already there: " + project.ref);
    } else {
      const orgs = (await sb.get(SUPABASE.organizations())) || [];
      const slug = (o) => o.slug || o.id;
      let org = opts.org ? orgs.find((o) => slug(o) === opts.org) : null;
      if (opts.org && !org) throw new Stop("No organisation " + opts.org + ". Yours: " + orgs.map((o) => slug(o) + " (" + o.name + ")").join(", ") + ".");
      if (!org) {
        if (orgs.length !== 1) throw new Stop(orgs.length ? "You have " + orgs.length + " organisations: " + orgs.map((o) => slug(o) + " (" + o.name + ")").join(", ") + ". Choose one with --org SLUG." : "Your Supabase account has no organisation yet. Make one in the dashboard (free plan), then run this again.");
        org = orgs[0];
      }
      const password = deps.secrets.add(randomSecret(24));
      const body = { name: PROJECT_NAME, organization_slug: slug(org), db_pass: password, region_selection: { type: "specific", code: REGION } };
      try {
        project = await sb.post(SUPABASE.projects(), { json: body });
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 400 || !/region_selection|organization_slug/i.test(e.detail)) throw e;
        out.warn("Supabase did not take the newer fields (" + e.detail.slice(0, 120) + "); trying the older ones (region, organization_id).");
        project = await sb.post(SUPABASE.projects(), { json: { name: PROJECT_NAME, organization_id: slug(org), db_pass: password, region: REGION } });
      }
      out.made("the project \"" + PROJECT_NAME + "\" (" + project.ref + ") in " + (project.region || REGION) + " in the organisation " + org.name);
      out("          The database password was made here at random and not kept: the app never needs it. If you ever do,");
      out("          reset it in the dashboard: Project Settings, Database, Reset database password.");
      out("          The plan is your organisation's (new organisations are on the free plan); this does not change it.");
    }
  }
  const ref = project.ref || project.id;
  if (project.region && project.region !== REGION) throw new Stop("The project " + ref + " is in " + project.region + ", not " + REGION + " (London). The privacy notice and supabase/README.md assume London, and a project cannot move. Nothing more was changed.");
  if (!/^[a-z]{20}$/.test(ref)) throw new Stop("Supabase returned an unexpected project ref \"" + ref + "\".");
  const url = "https://" + ref + ".supabase.co";

  /* 2. Healthy? */
  const polls = Math.max(1, Math.round((Number(opts.waitMinutes) || 10) * 6));
  let healthy = false, last = "";
  for (let i = 0; i < polls; i++) {
    const p = await sb.get(SUPABASE.project(ref));
    last = p.status;
    if (/^(INACTIVE|PAUSED)$/.test(p.status)) throw new Stop("The project is paused. Restore it in the dashboard (it shows a Restore button), then run this again.");
    if (/^(INIT_FAILED|REMOVED|GOING_DOWN)$/.test(p.status)) throw new Stop("The project's status is " + p.status + ". Look at it in the dashboard; nothing more was changed.");
    if (p.status === "ACTIVE_HEALTHY") {
      let h = null;
      try { h = await sb.get(SUPABASE.health(ref), { query: { services: "auth,db,rest" } }); }
      catch (e) {
        if (!(e instanceof ApiError)) throw e;
        /* The project says ACTIVE_HEALTHY but the health endpoint refuses (not a 5xx): go by the project's status. */
        if (e.status >= 400 && e.status < 500) { out.warn("the health endpoint said " + e.status + "; going by the project's status (ACTIVE_HEALTHY)"); healthy = true; break; }
      }
      const bad = Array.isArray(h) ? h.filter((s) => !(s.status === "ACTIVE_HEALTHY" || s.healthy === true)) : [{ name: "health" }];
      if (!bad.length) { healthy = true; break; }
      last = "starting: " + bad.map((s) => s.name).join(", ");
    }
    if (i === 0) out("  waiting for the project to start (" + last + "), checking every 10 seconds...");
    await wait(deps, 10000);
  }
  if (!healthy) throw new Stop("The project is not healthy yet (" + last + "). Run this again in a few minutes: it carries on where it stopped.");
  out.ok("healthy: " + url);

  /* 3. Tables. */
  const q = (sql) => sb.post(SUPABASE.query(ref), { json: { query: sql } });
  const rows = (r) => Array.isArray(r) ? r : (r && Array.isArray(r.result) ? r.result : []);
  out.step("2. The tables");
  let ran = [];
  if (opts.skipMigrations) out.skip("migrations (--skip-migrations)");
  else {
    await q(TRACK_SQL);
    /* Does one call run as one transaction? A test table, then an error: the table must not be kept. */
    let failed = false;
    await q("drop table if exists supabase_migrations.provision_probe");
    try { await q("create table supabase_migrations.provision_probe (x int);\nselect 1/0;"); } catch (e) { if (!(e instanceof ApiError)) throw e; failed = true; }
    const kept = rows(await q("select to_regclass('supabase_migrations.provision_probe') is not null as kept"))[0];
    if (!failed || (kept && (kept.kept === true || kept.kept === "t"))) {
      await q("drop table if exists supabase_migrations.provision_probe");
      throw new Stop("The SQL endpoint did not run one call as one transaction (the test table survived an error), so a failing migration could be left half done. Nothing else was run. Use npm run setup:supabase with a database connection instead, or the SQL Editor.");
    }
    out.ok("one call is one transaction (checked)");
    const done = new Set(rows(await q("select version from supabase_migrations.schema_migrations order by version")).map((r) => String(r.version)));
    if (opts.markAppliedThrough) {
      const ms = wanted.filter((m) => m.version <= opts.markAppliedThrough && !done.has(m.version));
      for (const m of ms) { await q("insert into supabase_migrations.schema_migrations (version, name) values (" + sq(m.version) + ", " + sq(m.name) + ") on conflict do nothing"); done.add(m.version); }
      out.ok("recorded as already run, not run again: " + (ms.map((m) => m.version).join(", ") || "none"));
    }
    if (!done.size) {
      const t = rows(await q("select to_regclass('public.profiles') is not null as has"))[0];
      if (t && (t.has === true || t.has === "t")) throw new Stop("This database already has the app's tables but no record of which migrations made them (probably pasted into the SQL Editor). Run again with --mark-applied-through NNNN (the last one you ran). Nothing was changed.");
    }
    const todo = wanted.filter((m) => !done.has(m.version));
    out("  " + done.size + " already run, " + todo.length + " to run");
    for (const m of todo) {
      try {
        await q(migrationCall(readText(root, m.rel), m));
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        const still = rows(await q("select count(*)::int as n from supabase_migrations.schema_migrations where version = " + sq(m.version)).catch(() => []))[0];
        const rolled = still && Number(still.n) === 0;
        throw new Stop(path.basename(m.rel) + " failed" + (rolled ? " and was rolled back (nothing from it was kept)" : "") + ": " + e.detail + (ran.length ? "\nRun before it and kept: " + ran.join(", ") : "") + "\nwww/config.js was not changed. Fix the cause and run this again: it carries on from " + m.version + ".");
      }
      out.made(path.basename(m.rel));
      ran.push(m.version);
    }
    const after = new Set(rows(await q("select version from supabase_migrations.schema_migrations order by version")).map((r) => String(r.version)));
    const missing = wanted.filter((m) => !after.has(m.version)).map((m) => m.version);
    if (missing.length) throw new Stop("After running, these are still not recorded: " + missing.join(", ") + ". Look in the dashboard's SQL Editor; www/config.js was not changed.");
    for (const [rel, need] of FILTERS) {
      if (!after.has(need)) continue;
      try { await q(withoutOuterTransaction(readText(root, rel))); }
      catch (e) { if (e instanceof ApiError) throw new Stop(rel + " failed (rolled back): " + e.detail); throw e; }
      out.ok(rel + " (run again; it only adds and updates)");
    }
  }

  /* 4. The public key into config.js. */
  out.step("3. The public key");
  const key = await anonKey(sb, ref);
  const cfgFile = path.join(root, CONFIG_REL);
  const { src } = readConfig(cfgFile);
  const next = setConfig(src, { values: { supabaseUrl: url, supabaseAnonKey: key } });
  if (next === src) out.ok(CONFIG_REL + " already has this project's address and key");
  else {
    fs.writeFileSync(cfgFile, next);
    for (const l of changedLines(src, next)) out.change(CONFIG_REL + ": " + l.trim().replace(key, mask(key)));
    out("          (public values, safe to commit; this script does not commit)");
  }

  /* 5. Sign-in settings. */
  out.step("4. Sign-in settings");
  if (opts.skipAuth) out.skip("sign-in settings (--skip-auth)");
  else {
    const current = (await sb.get(SUPABASE.authConfig(ref))) || {};
    const patch = wantedAuth(current, root, L, !opts.noTemplates);
    if (!Object.keys(patch).length) out.ok("already as wanted");
    else {
      await sb.patch(SUPABASE.authConfig(ref), { json: patch });
      out.change(Object.keys(patch).join(", "));
    }
    if (!current.smtp_host) out("  Note: emails still go through Supabase's built-in sender (a few an hour) until npm run provision:resend sets SMTP.");
  }
  out("\nSupabase done: " + url + (ran.length ? " (migrations run now: " + ran.join(", ") + ")" : ""));
  out("Left for a person: sign in once on the site, then make yourself the first admin (supabase/README.md, section 10).");
  return { ref, url, anonKey: key, ran };
}

export const OPTIONS = {
  domain: { type: "string" }, ref: { type: "string" }, org: { type: "string" }, through: { type: "string" }, "mark-applied-through": { type: "string" },
  "skip-migrations": { type: "boolean" }, "skip-auth": { type: "boolean" }, "no-templates": { type: "boolean" }, "wait-minutes": { type: "string" },
  "dry-run": { type: "boolean" }, root: { type: "string" }, help: { type: "boolean", short: "h" }
};
export function optsFrom(v) {
  return { dry: !!v["dry-run"], domain: v.domain, ref: v.ref, org: v.org, through: v.through, markAppliedThrough: v["mark-applied-through"], skipMigrations: !!v["skip-migrations"],
    skipAuth: !!v["skip-auth"], noTemplates: !!v["no-templates"], waitMinutes: v["wait-minutes"] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(async () => {
    let v;
    try { v = parseArgs({ options: OPTIONS }).values; } catch (e) { console.error(e.message + "\nSee: npm run provision:supabase -- --help"); return 2; }
    if (v.help) { console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\* ?/, "")); return 0; }
    await provisionSupabase(optsFrom(v), v.root ? { root: path.resolve(v.root) } : {});
    return 0;
  });
}
