#!/usr/bin/env node
/* npm run setup:worker -- <ask|email|payments|push|insurer|reports>: deploy one Cloudflare Worker and switch its
   address on in www/config.js, with one command (docs/switch-on.md). It wraps wrangler, Cloudflare's own tool:
   1. checks you are logged in to Cloudflare (offers wrangler login, which opens the browser);
   2. creates the KV namespaces named in the Worker's wrangler.toml if they are still "PASTE_..." and writes their ids
      in, and fills the settings it already knows (SUPABASE_URL from www/config.js, the site in ALLOWED_ORIGINS);
   3. deploys (the Worker answers "not set up" until its keys are in, and every kill switch - SENDING, PUSH_SENDING,
      INSURER_LEADS, REPORTS - stays as it is in wrangler.toml: this never switches sending on);
   4. asks for each missing secret through `wrangler secret put NAME`: you paste the key into wrangler itself, so it
      never passes through this script's arguments, output or logs;
   5. calls the Worker's /health;
   6. writes its address into www/config.js on a new branch, switch-on/<worker>, with a commit (with the wrangler.toml
      changes). Never on main, never pushed.
     npm run setup:worker -- ask
     npm run setup:worker -- email --provider resend --var EMAIL_FROM="Pawprentice <hello@mail.your-domain>"
     npm run setup:worker -- payments --dry-run      print every command, change and contact nothing
   Options: --url URL (the Worker's address, if it has its own domain; otherwise read from wrangler deploy),
   --var NAME=VALUE (a [vars] setting in wrangler.toml; repeatable; never a secret, never a kill switch),
   --provider resend|postmark (email only: which provider's keys to ask for; EMAIL_PROVIDER itself is left for you), --skip-deploy, --branch NAME, --root DIR, --yes (never ask).
   GOLIVE_WRANGLER: another wrangler command to run (the tests use a stand-in). */
import fs from "fs";
import path from "path";
import { parseArgs } from "util";
import { REPO, CONFIG_REL, Stop, main, readConfig, setConfig, changedLines, readToml, setTomlVar, setKvId, checkBranch,
  makeBranch, commitFiles, interactive, confirm, run, checkWorker, webUrl } from "./golive/lib.mjs";

/* Each Worker: the config.js key and what goes after the address, its secrets, the [vars] it needs filled, its kill
   switches (never changed here), and what runs before wrangler deploy (as its own npm run deploy does). */
const WORKERS = {
  ask: { key: "askUrl", suffix: "ask", supabase: false, kill: [],
    secrets: [["ANTHROPIC_API_KEY", true, "Anthropic Console, API keys (use a workspace with a monthly spend limit)"],
      ["RATE_LIMIT_SECRET", false, "any long random text, e.g. from: openssl rand -hex 32"],
      ["USAGE_TOKEN", false, "any long random text; lets you read the spend counters (docs/launch-capacity.md)"]],
    vars: [], predeploy: [["npm", ["run", "course"]]] },
  email: { key: "emailUrl", suffix: "", supabase: true, kill: ["SENDING", "EMAIL_PROVIDER", "LIFECYCLE_EMAILS", "LAUNCH_KIT", "REVIEW_DEMO", "REMINDERS_NEED_CONSENT", "PASS_RECEIPTS"],
    secrets: [["SUPABASE_SERVICE_ROLE_KEY", true, "Supabase: Project Settings, API, service_role (secret)"],
      ["UNSUBSCRIBE_SECRET", true, "a long random text, e.g. from: openssl rand -base64 48. Never change it afterwards"],
      ["TURNSTILE_SECRET", false, "Cloudflare dashboard, Turnstile, your widget's secret key"]],
    provider: { resend: [["RESEND_API_KEY", true, "Resend, API keys"], ["RESEND_WEBHOOK_SECRET", true, "Resend, Webhooks (whsec_...)"]],
      postmark: [["POSTMARK_SERVER_TOKEN", true, "Postmark, your server, API tokens"], ["POSTMARK_WEBHOOK_AUTH", true, "a user:password you also put in the Postmark webhook address"]] },
    vars: ["EMAIL_FROM", "COMPANY_NAME", "COMPANY_ADDRESS"], predeploy: [["node", ["scripts/build-templates.mjs", "--check"]]] },
  payments: { key: "paymentsUrl", suffix: "", supabase: true, kill: ["PRICE_TEST", "GIFTS", "PARTNER_CODES"],
    secrets: [["STRIPE_SECRET_KEY", true, "Stripe dashboard, Developers, API keys, Secret key (start with the TEST key)"],
      ["STRIPE_WEBHOOK_SECRET", true, "Stripe, Developers, Webhooks, your endpoint's signing secret (whsec_...)"],
      ["SUPABASE_SERVICE_ROLE_KEY", true, "Supabase: Project Settings, API, service_role (secret)"],
      ["REVENUECAT_WEBHOOK_AUTH", false, "a long random text you also paste into RevenueCat's webhook"]],
    vars: [], predeploy: [] },
  push: { key: "pushUrl", suffix: "", supabase: true, kill: ["PUSH_SENDING"],
    secrets: [["SUPABASE_SERVICE_ROLE_KEY", true, "Supabase: Project Settings, API, service_role (secret)"],
      ["VAPID_PRIVATE_KEY", true, "the private half of your VAPID key pair (worker/push/README.md)"],
      ["APNS_KEY", false, "the iPhone app's .p8 key from Apple, the whole text"],
      ["FCM_SERVICE_ACCOUNT", false, "the Android app's Firebase service account JSON, the whole file"]],
    vars: ["VAPID_PUBLIC_KEY", "VAPID_SUBJECT"], predeploy: [] },
  insurer: { key: "insurerUrl", suffix: "", supabase: true, kill: ["INSURER_LEADS"],
    secrets: [["SUPABASE_SERVICE_ROLE_KEY", true, "Supabase: Project Settings, API, service_role (secret)"],
      ["ADMIN_TOKEN", true, "a long random text, e.g. from: openssl rand -base64 32"],
      ["INSURER_KEYS", true, "JSON: {\"<insurer id>\": \"<API key the insurer gave you>\"}"],
      ["RESEND_API_KEY", false, "only for insurers that take leads by email"]],
    vars: [], predeploy: [] },
  reports: { key: "cspReportUrl", suffix: "csp", supabase: false, kill: ["REPORTS"], secrets: [], vars: [], predeploy: [] }
};

main(async () => {
  let a, pos;
  try {
    const p = parseArgs({ allowPositionals: true, options: {
      url: { type: "string" }, var: { type: "string", multiple: true }, provider: { type: "string" }, "skip-deploy": { type: "boolean" },
      "dry-run": { type: "boolean" }, yes: { type: "boolean", short: "y" }, branch: { type: "string" }, root: { type: "string" }, help: { type: "boolean", short: "h" } } });
    a = p.values; pos = p.positionals;
  } catch (e) { console.error(e.message + "\nUsage: npm run setup:worker -- <" + Object.keys(WORKERS).join("|") + "> [--dry-run]"); return 2; }
  const name = pos[0];
  if (a.help || !name) { console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\* ?/, "")); return a.help ? 0 : 2; }
  const W = WORKERS[name];
  if (!W) { console.error("Unknown Worker \"" + name + "\". Choose one of: " + Object.keys(WORKERS).join(", ") + "."); return 2; }
  const root = path.resolve(a.root || process.env.GOLIVE_ROOT || REPO);
  const dry = !!a["dry-run"], asking = interactive(a);
  const branch = a.branch || "switch-on/" + name;
  const dir = path.join(root, "worker", name);
  const tomlRel = "worker/" + name + "/wrangler.toml", tomlFile = path.join(root, tomlRel), cfgFile = path.join(root, CONFIG_REL);
  const files = [CONFIG_REL, tomlRel];
  const say = (s = "") => console.log(s);
  const wr = process.env.GOLIVE_WRANGLER ? [process.env.GOLIVE_WRANGLER] : ["npx", "wrangler"];
  const shown = (args) => "npx wrangler " + args.join(" ");
  const wrangler = (args, opts = {}) => run(wr[0], wr.slice(1).concat(args), Object.assign({ cwd: dir }, opts));
  say("Pawprentice: set up the " + name + " Worker (worker/" + name + ")" + (dry ? " - DRY RUN: nothing will be changed or contacted" : "") + "\n");
  if (!fs.existsSync(tomlFile)) throw new Stop("Could not find " + tomlRel + ".");

  if (dry) { if (/^(main|master)$/.test(branch)) throw new Stop("Refusing to use the branch \"" + branch + "\": changes go on their own branch, never on main."); }
  else checkBranch(root, branch, files);
  const { src: cfgSrc, cfg } = readConfig(cfgFile);
  let toml = fs.readFileSync(tomlFile, "utf8");
  const { vars, kv } = readToml(toml);

  /* Settings ([vars]) to fill: what we know, and what was given with --var. */
  const sets = {};
  const supa = String(cfg.supabaseUrl || "").trim();
  if (W.supabase) {
    if (!supa) throw new Stop("This Worker needs Supabase first: run npm run setup:supabase, then this again (on that branch, or after it is merged).");
    if (vars.SUPABASE_URL !== supa) sets.SUPABASE_URL = supa;
    if ("SUPABASE_ANON_KEY" in vars && cfg.supabaseAnonKey && vars.SUPABASE_ANON_KEY !== cfg.supabaseAnonKey) sets.SUPABASE_ANON_KEY = cfg.supabaseAnonKey;
  }
  const site = webUrl(cfg.siteUrl);
  if (site && "ALLOWED_ORIGINS" in vars && !vars.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).includes(site.origin))
    sets.ALLOWED_ORIGINS = vars.ALLOWED_ORIGINS ? vars.ALLOWED_ORIGINS + "," + site.origin : site.origin;
  if (site && "SITE_URL" in vars && !vars.SITE_URL) sets.SITE_URL = site.href;
  if (name === "push" && cfg.vapidPublicKey && !vars.VAPID_PUBLIC_KEY) sets.VAPID_PUBLIC_KEY = cfg.vapidPublicKey;
  let provider = "";
  if (a.provider) {
    if (name !== "email") throw new Stop("--provider is only for the email Worker.");
    if (!["log", "resend", "postmark"].includes(a.provider)) throw new Stop("--provider must be log, resend or postmark.");
    provider = a.provider;   // which keys to ask for; EMAIL_PROVIDER itself stays as it is (docs/emails.md: log first)
  } else if (name === "email") provider = vars.EMAIL_PROVIDER || "log";
  for (const kvp of a.var || []) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/s.exec(kvp);
    if (!m) throw new Stop("--var must look like NAME=value (got \"" + kvp.split("=")[0] + "=...\").");
    if (!(m[1] in vars)) throw new Stop(m[1] + " is not a setting in " + tomlRel + ".");
    if (W.kill.includes(m[1])) throw new Stop(m[1] + " is a switch for what the Worker sends or charges. This tool never changes it: change it yourself in " + tomlRel + " when you have decided to (see the Worker's README), then run wrangler deploy.");
    sets[m[1]] = m[2];
  }
  for (const [k, v] of Object.entries(sets)) toml = setTomlVar(toml, k, v);   // refuses secrets
  const missingVars = W.vars.filter((v) => !(sets[v] || vars[v]));
  const kvTodo = kv.filter((k) => !k.id || /PASTE/.test(k.id));
  const secrets = W.secrets.concat(provider && W.provider && W.provider[provider] ? W.provider[provider] : []);

  if (dry) {
    say("Would run, in worker/" + name + ":");
    if (!process.env.GOLIVE_WRANGLER && !fs.existsSync(path.join(dir, "node_modules"))) say("  npm ci                                   (installs wrangler for this Worker)");
    say("  " + shown(["whoami"]) + "                       (are you logged in to Cloudflare? if not: " + shown(["login"]) + ")");
    for (const k of kvTodo) say("  " + shown(["kv", "namespace", "create", k.binding]) + "   (then its id goes into wrangler.toml)");
    for (const [k, v] of Object.entries(sets)) say("  set " + k + " = \"" + v + "\" in wrangler.toml");
    if (missingVars.length) say("  still empty, to fill in wrangler.toml or with --var: " + missingVars.join(", "));
    for (const [c, args] of W.predeploy) say("  " + c + " " + args.join(" "));
    say("  " + shown(["deploy"]));
    if (name === "email" && !vars.WORKER_URL) say("  set WORKER_URL to the address it prints, and " + shown(["deploy"]) + " again");
    say("  " + shown(["secret", "list"]) + "                  (which keys are set already)");
    for (const [s, req, hint] of secrets) say("  " + shown(["secret", "put", s]) + (req ? "" : "   (optional)") + "   <- you paste: " + hint);
    say("  GET <address>/health");
    say("  then " + W.key + " = \"<address>" + (W.suffix ? "/" + W.suffix : "") + "\" in www/config.js, committed with wrangler.toml on the branch " + branch);
    if (W.kill.length) say("Never changed by this tool: " + W.kill.map((k) => k + "=" + JSON.stringify(vars[k])).join(", "));
    if (name === "ask") say("Spend caps (assumptions to check, docs/launch-capacity.md): DAILY_SPEND_CAP_USD=" + JSON.stringify(vars.DAILY_SPEND_CAP_USD) + ", MONTHLY_SPEND_CAP_USD=" + JSON.stringify(vars.MONTHLY_SPEND_CAP_USD) + "; change them with --var. Set the Anthropic Console workspace limit above them.");
    say("\nDRY RUN: nothing was changed.");
    return 0;
  }
  if (missingVars.length) throw new Stop("Fill these settings first, in " + tomlRel + " or with --var NAME=value: " + missingVars.join(", ") + " (see worker/" + name + "/README.md). Nothing was changed.");

  /* From here on, changes go on the new branch. */
  makeBranch(root, branch, files);
  say("Working on the branch " + branch + ".");
  if (!process.env.GOLIVE_WRANGLER && !fs.existsSync(path.join(dir, "node_modules"))) {
    say("Installing wrangler for this Worker (npm ci)...");
    if (run("npm", ["ci"], { cwd: dir, inherit: true }).code !== 0) throw new Stop("npm ci failed in worker/" + name + ".");
  }
  let who = wrangler(["whoami"]);
  if (who.code !== 0 || /not authenticated|not logged in|log in/i.test(who.out + who.err)) {
    if (!asking) throw new Stop("You are not logged in to Cloudflare. Run: cd worker/" + name + " && npx wrangler login   then run this again.");
    say("You are not logged in to Cloudflare. A browser window will open: approve access, then come back here.");
    if (wrangler(["login"], { inherit: true }).code !== 0) throw new Stop("wrangler login did not finish.");
    who = wrangler(["whoami"]);
  }
  say("Cloudflare: logged in.");
  for (const k of kvTodo) {
    say("Creating the KV namespace " + k.binding + "...");
    const r = wrangler(["kv", "namespace", "create", k.binding]);
    let id = (/\bid"?\s*[=:]\s*"([0-9a-f]{32})"/.exec(r.out + r.err) || [])[1];
    if (!id) {
      const l = wrangler(["kv", "namespace", "list"]);
      try { const hit = JSON.parse(l.out).find((n) => n.title === k.binding || String(n.title).endsWith("-" + k.binding)); id = hit && hit.id; } catch (e) { /* not JSON */ }
    }
    if (!id) throw new Stop("Could not create or find the KV namespace " + k.binding + ": " + (r.err || r.out).trim().slice(0, 300));
    toml = setKvId(toml, k.binding, id);
  }
  fs.writeFileSync(tomlFile, toml);
  for (const k of Object.keys(sets)) say("wrangler.toml: " + k + " set.");

  /* Deploy, then the keys, then health. */
  let url = a.url ? a.url.replace(/\/+$/, "") : "";
  const deploy = () => {
    for (const [c, args] of W.predeploy) if (run(c, args, { cwd: dir, inherit: true }).code !== 0) throw new Stop(c + " " + args.join(" ") + " failed in worker/" + name + ".");
    const r = wrangler(["deploy"]);
    process.stdout.write((r.out + r.err).split("\n").filter((l) => /workers\.dev|Deployed|Uploaded|error/i.test(l)).map((l) => "  " + l.trim()).join("\n") + "\n");
    if (r.code !== 0) throw new Stop("wrangler deploy failed: " + (r.err || r.out).trim().split("\n").slice(-3).join(" "));
    return (/https:\/\/[a-z0-9.-]+\.workers\.dev/i.exec(r.out + r.err) || [])[0] || "";
  };
  if (!a["skip-deploy"]) {
    say("Deploying...");
    const printed = deploy();
    url = url || printed;
    if (name === "email" && url && !readToml(toml).vars.WORKER_URL) {
      toml = setTomlVar(toml, "WORKER_URL", url); fs.writeFileSync(tomlFile, toml);
      say("wrangler.toml: WORKER_URL set; deploying again so unsubscribe links use it..."); deploy();
    }
  }
  if (!url) throw new Stop("Could not tell the Worker's address from wrangler's output. Run this again with --url https://<its address>.");
  if (!webUrl(url)) throw new Stop("\"" + url + "\" is not an https address.");

  let set = [];
  const l = wrangler(["secret", "list"]);
  try { set = JSON.parse(l.out).map((s) => s.name); } catch (e) { set = []; }
  const missing = [];
  for (const [s, req, hint] of secrets) {
    if (set.includes(s)) { say("Secret " + s + ": set."); continue; }
    if (asking && (req || await confirm("Set the optional secret " + s + " now?", a, false))) {
      say("\n" + s + ": " + hint + ".\nwrangler will ask you to paste it (what you paste is not shown, and this script never sees it).");
      if (wrangler(["secret", "put", s], { inherit: true }).code !== 0) { missing.push(s); continue; }
    } else if (req) missing.push(s);
  }
  if (missing.length) throw new Stop("Still to set (the Worker stays \"not set up\" until they are): \n" + missing.map((s) => "  cd worker/" + name + " && npx wrangler secret put " + s).join("\n") + "\nThen run this again: npm run setup:worker -- " + name + "   (you are on the branch " + branch + "; www/config.js was not changed.)");

  const h = await checkWorker(name, url, 8000);
  say("\nHealth: " + h.detail);
  if (h.state !== "healthy") throw new Stop("The Worker is not healthy yet, so www/config.js was not changed (you are on the branch " + branch + "). " + (h.state === "unreachable" ? "A new workers.dev address can take a minute to start answering: wait, then run this again." : ""));

  const value = url + (W.suffix ? "/" + W.suffix : "");
  const values = { [W.key]: value };
  if (name === "push" && !cfg.vapidPublicKey && readToml(toml).vars.VAPID_PUBLIC_KEY) values.vapidPublicKey = readToml(toml).vars.VAPID_PUBLIC_KEY;
  const next = setConfig(cfgSrc, { values });
  for (const x of changedLines(cfgSrc, next)) say("  " + x);
  fs.writeFileSync(cfgFile, next);
  const id = commitFiles(root, files, "Switch on the " + name + " Worker: its address in www/config.js, its settings in wrangler.toml");
  say("\nSaved on the branch " + branch + (id ? " (commit " + id + ")" : "") + ". Nothing in the app changes until it is merged into main.");
  if (W.kill.length) say("Still off, on purpose: " + W.kill.map((k) => k + "=" + JSON.stringify(readToml(toml).vars[k])).join(", ") + ". Switch those yourself when ready (worker/" + name + "/README.md).");
  say("Then: npm run golive:check" + (name === "ask" ? "   and   npm run switch-on -- ai" : name === "payments" ? "   and   npm run switch-on -- payments" : ""));
  say("Undo: git switch main && git branch -D " + branch + "   (to take the Worker down too: cd worker/" + name + " && npx wrangler delete)");
  return 0;
});
