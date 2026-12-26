#!/usr/bin/env node
/* npm run golive:check: is everything that is switched on actually working? (docs/switch-on.md)
   Reads www/config.js and, for each outside service (Supabase, the AI helper, email, payments, push, insurer and CSP
   reports Workers, Cloudflare Pages, PostHog, Sentry, Turnstile), says: Not set up / Set up, can't reach / Reachable,
   NOT healthy / Healthy, with the flags that depend on it and whether they are on. Then "Next step:" lines in plain
   English. It only reads: each Worker's GET /health, Supabase's auth health and a made-up certificate check, the
   website's config.js. Keys are shown masked (first and last four characters).
     npm run golive:check                     the table
     npm run golive:check -- --json           the same as JSON
     npm run golive:check -- --config FILE    another config.js (tests, a staging copy). The file is run as code (node:vm,
                                              not a sandbox): only one from this repository, never one from elsewhere
     npm run golive:check -- --timeout 4000   milliseconds to wait for each service (default 4000)
   Exit code 0 only if everything switched on is healthy; 1 otherwise; 2 for a mistake in the command. */
import path from "path";
import { parseArgs } from "util";
import { REPO, CONFIG_REL, readConfig, checkAll, verdict, report, hasCommand, main, maskDbUrl } from "./golive/lib.mjs";

main(async () => {
  let a;
  try {
    a = parseArgs({ options: { json: { type: "boolean" }, config: { type: "string" }, root: { type: "string" }, timeout: { type: "string" }, help: { type: "boolean", short: "h" } } }).values;
  } catch (e) { console.error(e.message + "\nUsage: npm run golive:check [-- --json] [--config FILE] [--timeout MS]"); return 2; }
  if (a.help) { console.log("Usage: npm run golive:check [-- --json] [--config FILE] [--timeout MS]\nGuide: docs/switch-on.md"); return 0; }
  const root = path.resolve(a.root || process.env.GOLIVE_ROOT || REPO);
  const file = path.resolve(a.config || path.join(root, CONFIG_REL));
  const timeout = Math.max(500, Math.min(30000, Number(a.timeout || process.env.GOLIVE_TIMEOUT_MS) || 4000));
  const { cfg } = readConfig(file);
  const rows = await checkAll(cfg, { timeout });
  const v = verdict(rows);
  const env = {
    SUPABASE_DB_URL: process.env.SUPABASE_DB_URL ? maskDbUrl(process.env.SUPABASE_DB_URL) : "",
    CLOUDFLARE_PAGES_PROJECT: process.env.CLOUDFLARE_PAGES_PROJECT || ""
  };
  if (a.json) {
    console.log(JSON.stringify({ ok: v.ok, config: file, checkedAt: new Date().toISOString(), services: rows, environment: env }, null, 2));
    return v.ok ? 0 : 1;
  }
  console.log(report(rows, { title: "Pawprentice go-live check (" + path.relative(process.cwd(), file) + ", " + new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC)" }));
  const tools = [["git", hasCommand("git")], ["psql (for setup:supabase)", hasCommand("psql")], ["Supabase CLI", hasCommand("supabase")]];
  console.log("\nOn this computer: " + tools.map(([n, v2]) => n + (v2 ? " yes" : " no")).join(", ") + (env.SUPABASE_DB_URL ? "; SUPABASE_DB_URL is set (" + env.SUPABASE_DB_URL + ")" : "") + ".");
  return v.ok ? 0 : 1;
});
