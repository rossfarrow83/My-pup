#!/usr/bin/env node
/* npm run provision:cloudflare: DNS for the site's domain, the redirect from the same name's .co.uk and .uk domains,
   and the Workers the launch needs (payments and email), over Cloudflare's API only (docs/provision.md). The domain
   is --domain, or www/brand.json's once npm run rebrand -- --domain has put it there.
   1. DNS for GitHub Pages: the domain gets GitHub's four A and four AAAA records and www a CNAME to
      rossfarrow83.github.io, all "DNS only" (not proxied), so GitHub can issue the site's certificate. A record that
      would get in the way (another A, AAAA or CNAME there) stops the script unless you add --replace.
   2. The same name under .co.uk and .uk (each only if it is in the account): proxied placeholder records for the
      bare name and www (192.0.2.1 and 100::, which Cloudflare answers itself), and one Single Redirect rule sending
      every address to https://<domain> with the same path (301, query kept). Single Redirects, not Page Rules:
      Page Rules are being retired by Cloudflare, and the free plan includes Single Redirects.
   3. The Workers (worker/payments, worker/email; the AI helper stays off): bundled here with esbuild, uploaded with
      their [vars] and rate limits from wrangler.toml, cron triggers, on <name>.<subdomain>.workers.dev. Every kill
      switch (SENDING, EMAIL_PROVIDER, PRICE_TEST, GIFTS, ...) stays exactly as in wrangler.toml. Public settings that
      change (SUPABASE_URL, SITE_URL, ALLOWED_ORIGINS, WORKER_URL, EMAIL_FROM) are written back into wrangler.toml so
      a later wrangler deploy keeps them; the Worker addresses go into www/config.js (paymentsUrl, emailUrl; no flag
      changes). Files are changed, not committed.
   4. Worker secrets, only those not set yet, straight from memory to Cloudflare (never a file, never printed):
      SUPABASE_SERVICE_ROLE_KEY read from Supabase's API, UNSUBSCRIBE_SECRET made here at random, and any of
      STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, RESEND_API_KEY, RESEND_WEBHOOK_SECRET, REVENUECAT_WEBHOOK_AUTH,
      TURNSTILE_SECRET found in the environment. It lists the ones still missing and who sets them.
     npm run provision:cloudflare -- --domain trialrun.example --dry-run
     npm run provision:cloudflare -- --domain trialrun.example --email-from hello
   Options: --domain DOMAIN, --skip-dns, --skip-redirects, --skip-workers, --workers payments,email, --replace, --workers-subdomain NAME
   (only if the account has no workers.dev subdomain yet; default: the brand's slug), --site-url URL (default
   https://<domain>/), --email-from TEXT (an address, "Name <address>", or just the part before the @: "hello" is
   "<brand name> <hello@domain>"), --var NAME=VALUE (a [vars] setting; never a kill switch or a secret),
   --github-challenge VALUE (GitHub's domain verification TXT value), --reset-secret NAME, --supabase-ref REF, --root DIR.
   Token: CLOUDFLARE_API_TOKEN, or none through the network proxy. */
import fs from "fs";
import path from "path";
import { parseArgs } from "util";
import { spawnSync } from "child_process";
import { pathToFileURL } from "url";
import { CLOUDFLARE } from "./endpoints.mjs";
import { Stop, ApiError, client, defaultDeps, guardBranch, randomSecret, readText, readWorkerToml, realEnv, launchBrand, senderFrom, GITHUB_USER } from "./lib.mjs";
import { knownRef, serviceRoleKey } from "./supabase.mjs";
import { readConfig, setConfig, changedLines, setTomlVar, main, CONFIG_REL } from "../golive/lib.mjs";

export const GITHUB_A = ["185.199.108.153", "185.199.109.153", "185.199.110.153", "185.199.111.153"];
export const GITHUB_AAAA = ["2606:50c0:8000::153", "2606:50c0:8001::153", "2606:50c0:8002::153", "2606:50c0:8003::153"];
const PLACEHOLDER = [["A", "192.0.2.1"], ["AAAA", "100::"]];
/* On every DNS record made, so they can be found in the dashboard (Undo in docs/provision.md). Not the brand's name:
   it stays the same after a rebrand. */
const COMMENT = "made by npm run provision";

/* Each Worker: its config.js key, the switches never changed here, and its secrets with where each can come from. */
export const WORKERS = {
  payments: { key: "paymentsUrl", kill: ["PRICE_TEST", "GIFTS", "PARTNER_CODES", "STRIPE_AUTOMATIC_TAX", "STRIPE_TERMS_CONSENT"],
    secrets: [
      ["STRIPE_SECRET_KEY", true, /^(sk|rk)_(test|live)_/, "you: Stripe, Developers, API keys, Secret key (test first)"],
      ["STRIPE_WEBHOOK_SECRET", true, /^whsec_/, "npm run provision:stripe sets it when it makes the webhook"],
      ["SUPABASE_SERVICE_ROLE_KEY", true, /^(eyJ|sb_secret_)/, "read from Supabase's API by this script"],
      ["REVENUECAT_WEBHOOK_AUTH", false, /^.{16,}$/, "only for the iPhone and Android apps (docs/payments.md)"]] },
  email: { key: "emailUrl", kill: ["SENDING", "EMAIL_PROVIDER", "LIFECYCLE_EMAILS", "LAUNCH_KIT", "REVIEW_DEMO", "REMINDERS_NEED_CONSENT", "PASS_RECEIPTS"],
    secrets: [
      ["SUPABASE_SERVICE_ROLE_KEY", true, /^(eyJ|sb_secret_)/, "read from Supabase's API by this script"],
      ["UNSUBSCRIBE_SECRET", true, /^.{32,}$/, "made here at random, once (never change it afterwards)"],
      ["RESEND_API_KEY", true, null, "npm run provision:resend makes a sending-only key and sets it"],
      ["RESEND_WEBHOOK_SECRET", true, /^whsec_/, "npm run provision:resend sets it when it makes the webhook"],
      ["TURNSTILE_SECRET", false, /^.{16,}$/, "only with Turnstile on the forms (docs/store-review.md)"]] }
};

/* ---------- DNS ---------- */

const unquote = (s) => String(s || "").trim().replace(/^"|"$/g, "").replace(/"\s+"/g, "");
const same = (a, b) => a.type === b.type && (a.type === "TXT" ? unquote(a.content) === unquote(b.content) : String(a.content).toLowerCase().replace(/\.$/, "") === String(b.content).toLowerCase().replace(/\.$/, "")) && (a.type !== "MX" || Number(a.priority) === Number(b.priority));

export async function findZone(cf, name) {
  const zones = await cf.get(CLOUDFLARE.zones(), { query: { name } });
  return (zones || []).find((z) => z.name === name) || null;
}
export async function recordsAt(cf, zoneId, name) {
  return (await cf.get(CLOUDFLARE.dnsRecords(zoneId), { query: { name, per_page: "100" } })) || [];
}
/* Makes the records at one name match `wanted`. `inTheWay(existing)` says if an existing record that is not wanted
   would get in the way; those stop the script, or with replace are deleted (each one printed first). */
export async function ensureRecords(cf, zone, name, wanted, { inTheWay, replace, out }) {
  const have = await recordsAt(cf, zone.id, name);
  const blockers = have.filter((r) => !wanted.some((w) => same(r, w)) && inTheWay(r));
  if (blockers.length && !replace) throw new Stop("At " + name + " there " + (blockers.length === 1 ? "is a record" : "are records") + " in the way: " + blockers.map((r) => r.type + " " + r.content).join(", ") + ". Check them in the Cloudflare dashboard (DNS, Records); to have this script delete them, run again with --replace.");
  for (const r of blockers) { await cf.del(CLOUDFLARE.dnsRecord(zone.id, r.id)); out.change("deleted " + r.type + " " + name + " -> " + r.content + " (in the way; --replace)"); }
  for (const w of wanted) {
    const hit = have.find((r) => same(r, w));
    if (hit) {
      if (w.proxied !== undefined && !!hit.proxied !== !!w.proxied) { await cf.patch(CLOUDFLARE.dnsRecord(zone.id, hit.id), { json: { proxied: !!w.proxied } }); out.change(w.type + " " + name + " -> " + w.content + (w.proxied ? " now proxied" : " now DNS only")); }
      else out.ok(w.type + " " + name + " -> " + w.content);
      continue;
    }
    const body = { type: w.type, name, content: w.content, ttl: 1, comment: COMMENT };
    if (w.proxied !== undefined) body.proxied = !!w.proxied;
    if (w.priority !== undefined) body.priority = Number(w.priority);
    await cf.post(CLOUDFLARE.dnsRecords(zone.id), { json: body });
    out.made(w.type + " " + name + " -> " + w.content + (w.type === "A" || w.type === "AAAA" || w.type === "CNAME" ? (w.proxied ? " (proxied)" : " (DNS only)") : ""));
  }
}
export function githubPagesRecords() {
  return {
    apex: GITHUB_A.map((c) => ({ type: "A", content: c, proxied: false })).concat(GITHUB_AAAA.map((c) => ({ type: "AAAA", content: c, proxied: false }))),
    www: [{ type: "CNAME", content: GITHUB_USER + ".github.io", proxied: false }]
  };
}
const ADDRESS = (r) => ["A", "AAAA", "CNAME"].includes(r.type);

/* ---------- the redirect rule for .co.uk and .uk ---------- */

/* The rule is found again by its description: "<anything>: send <zone> to ..." (the part before the colon was the
   product's name in earlier runs), so a new site address or a rebrand updates the rule instead of adding another. */
const RULE_FOR = (zoneName) => new RegExp("^[^:]*: send " + zoneName.replace(/\./g, "\\.") + " to ");
export function redirectRule(zoneName, site) {
  return {
    description: "provision: send " + zoneName + " to " + site,
    expression: "(http.host in {\"" + zoneName + "\" \"www." + zoneName + "\"})",
    action: "redirect",
    action_parameters: { from_value: { status_code: 301, target_url: { expression: "concat(\"" + site + "\", http.request.uri.path)" }, preserve_query_string: true } },
    enabled: true
  };
}
export async function ensureRedirect(cf, zone, site, out) {
  const rule = redirectRule(zone.name, site);
  const r = await cf.request("GET", CLOUDFLARE.redirectEntrypoint(zone.id), { allow: [404] });
  if (r.status === 404 || !r.data) {
    await cf.put(CLOUDFLARE.redirectEntrypoint(zone.id), { json: { rules: [rule] } });
    out.made("redirect rule: " + zone.name + " and www." + zone.name + " -> " + site + "/<same path> (301)");
    return;
  }
  const rs = r.data;
  const hit = (rs.rules || []).find((x) => x.description === rule.description) || (rs.rules || []).find((x) => RULE_FOR(zone.name).test(x.description || ""));
  if (!hit) { await cf.post(CLOUDFLARE.rulesetRules(zone.id, rs.id), { json: rule }); out.made("redirect rule for " + zone.name + " (added to the zone's other redirect rules)"); return; }
  const fv = (hit.action_parameters && hit.action_parameters.from_value) || {}, want = rule.action_parameters.from_value;
  const fine = hit.description === rule.description && hit.expression === rule.expression && hit.enabled !== false && hit.action === "redirect" && fv.status_code === want.status_code &&
    (fv.target_url || {}).expression === want.target_url.expression && !!fv.preserve_query_string === want.preserve_query_string;
  if (fine) out.ok("redirect rule for " + zone.name);
  else { await cf.patch(CLOUDFLARE.rulesetRule(zone.id, rs.id, hit.id), { json: rule }); out.change("redirect rule for " + zone.name + " (put back as it should be)"); }
}

/* ---------- Workers ---------- */

/* The Worker's code as one ES module, the way wrangler builds it (esbuild, workerd conditions). */
export function bundleWorker(root, name) {
  if (name === "email") {
    const r = spawnSync(process.execPath, ["scripts/build-templates.mjs", "--check"], { cwd: path.join(root, "worker/email"), encoding: "utf8" });
    if (r.status !== 0) throw new Stop("worker/email's email templates are out of date: cd worker/email && npm run templates, commit, then run this again.\n" + (r.stdout + r.stderr).trim().slice(-400));
  }
  let esbuild;
  try { esbuild = spawnSync(process.execPath, ["-e", "require.resolve('esbuild')"], { cwd: root }).status === 0; } catch (e) { esbuild = false; }
  if (!esbuild) throw new Stop("esbuild is needed to build the Workers: run npm ci in the project folder first.");
  const code = "const r=require('esbuild').buildSync({entryPoints:[process.argv[1]],bundle:true,format:'esm',target:'es2022',platform:'neutral',conditions:['workerd','worker','browser'],mainFields:['browser','module','main'],external:['cloudflare:*','node:*'],write:false,logLevel:'error'});process.stdout.write(r.outputFiles[0].text)";
  const r = spawnSync(process.execPath, ["-e", code, path.join(root, "worker", name, "src/index.ts")], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0 || !r.stdout) throw new Stop("Could not build worker/" + name + ": " + (r.stderr || "").trim().slice(-400));
  return r.stdout;
}
export function workerMetadata(toml, vars) {
  const bindings = Object.entries(vars).map(([name, text]) => ({ type: "plain_text", name, text: String(text) }));
  for (const rl of toml.ratelimits) bindings.push({ type: "ratelimit", name: rl.name, namespace_id: rl.namespace_id, simple: rl.simple });
  const md = { main_module: "index.js", compatibility_date: toml.compatibilityDate, bindings, keep_bindings: ["secret_text", "secret_key"] };
  if (toml.compatibilityFlags.length) md.compatibility_flags = toml.compatibilityFlags;
  if (toml.observability) md.observability = { enabled: true };
  return md;
}
/* The account's workers.dev subdomain, or "" when it has none yet. */
export async function currentSubdomain(cf, acct) {
  try {
    const r = await cf.request("GET", CLOUDFLARE.workersSubdomain(acct), { allow: [400, 404] });
    return r.status === 200 && r.data && r.data.subdomain || "";
  } catch (e) { if (e instanceof ApiError && /10007|not found|no subdomain/i.test(e.detail)) return ""; throw e; }
}
export async function workersSubdomain(cf, acct, wanted, out) {
  const have = await currentSubdomain(cf, acct);
  if (have) return have;
  const sub = wanted;
  try { await cf.put(CLOUDFLARE.workersSubdomain(acct), { json: { subdomain: sub } }); }
  catch (e) { if (e instanceof ApiError) throw new Stop("Could not make the workers.dev subdomain \"" + sub + "\" (" + e.detail + "). It may be taken: run again with --workers-subdomain <another name>."); throw e; }
  out.made("the account's workers.dev subdomain: " + sub + ".workers.dev");
  return sub;
}
/* The names of a Worker's secrets; null when there is no such Worker. */
export async function secretNames(cf, acct, script) {
  const r = await cf.request("GET", CLOUDFLARE.scriptSecrets(acct, script), { allow: [404] });
  return r.status === 404 ? null : (r.data || []).map((s) => s.name);
}
/* One secret, from memory to the Worker. The value is never printed: only its name. */
export async function putSecret(cf, acct, script, name, value) {
  await cf.put(CLOUDFLARE.scriptSecrets(acct, script), { json: { name, text: value, type: "secret_text" } });
}
export const workerUrl = (script, sub) => "https://" + script + "." + sub + ".workers.dev";

/* The account, its workers.dev subdomain and a Worker's address, for provision:resend and provision:stripe. */
export async function workerTarget(cf, root, name, out, opts = {}) {
  const DOMAIN = opts.domain;
  const zone = await findZone(cf, DOMAIN);
  if (!zone) throw new Stop("The zone " + DOMAIN + " is not in this Cloudflare account (or the token cannot read it: it needs Zone Read).");
  const acct = zone.account && zone.account.id;
  const toml = readWorkerToml(readText(root, "worker/" + name + "/wrangler.toml"));
  const sub = await currentSubdomain(cf, acct);
  if (!sub) throw new Stop("This account has no workers.dev subdomain yet: run npm run provision:cloudflare first.");
  const have = await secretNames(cf, acct, toml.name);
  if (!have) throw new Stop("The Worker " + toml.name + " is not in the Cloudflare account yet: run npm run provision:cloudflare first.");
  return { zone, acct, script: toml.name, url: opts.url || workerUrl(toml.name, sub), secrets: have };
}

export const NEEDS = {
  token: "CLOUDFLARE_API_TOKEN (custom token: Zone Zone Read, Zone DNS Edit, Zone Single Redirect Edit, Account Workers Scripts Edit; zones: all in the account) - or nothing, through the network proxy",
  makes: ["DNS for GitHub Pages on the domain", "redirects from its .co.uk and .uk (if in the account)", "the payments and email Workers", "their secrets"]
};

export async function provisionCloudflare(opts = {}, depsIn = {}) {
  const deps = defaultDeps(depsIn);
  const { out, root, env, secrets } = deps;
  const dry = !!opts.dry;
  const L = launchBrand(root, opts, deps);
  const DOMAIN = L.domain, SITE = L.site, REDIRECT_DOMAINS = L.redirectDomains;
  const names = String(opts.workers || "payments,email").split(",").map((s) => s.trim()).filter(Boolean);
  for (const n of names) if (!WORKERS[n]) throw new Stop("--workers: \"" + n + "\" is not one this deploys (payments, email). The AI helper stays off; the others are set up with npm run setup:worker.");
  const siteUrl = (opts.siteUrl || SITE + "/").replace(/\/?$/, "/");
  if (!/^https:\/\/[a-z0-9.-]+\//.test(siteUrl)) throw new Stop("--site-url must be an https address.");
  const extra = {};
  for (const kv of opts.vars || []) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/s.exec(kv);
    if (!m) throw new Stop("--var must look like NAME=value.");
    if (names.some((n) => WORKERS[n].kill.includes(m[1]))) throw new Stop(m[1] + " is a switch for what a Worker sends or charges. This never changes it: change it yourself in wrangler.toml when you have decided to.");
    extra[m[1]] = m[2];
  }
  if (opts.emailFrom) extra.EMAIL_FROM = senderFrom(opts.emailFrom, L);
  const cfgFile = path.join(root, CONFIG_REL);
  const { cfg } = readConfig(cfgFile);
  const supaUrl = String(cfg.supabaseUrl || "").trim() || (env.SUPABASE_URL || "").trim();
  out(L.name + ": Cloudflare (DNS, redirects, Workers) for " + DOMAIN + (dry ? " - DRY RUN: nothing is contacted or changed" : ""));

  /* What each Worker gets: its toml, its settings after our changes, and the settings that change. */
  const plans = names.map((n) => {
    const tomlRel = "worker/" + n + "/wrangler.toml";
    const src = readText(root, tomlRel);
    const toml = readWorkerToml(src);
    if (toml.unknown.length) throw new Stop(tomlRel + " uses " + toml.unknown.join(", ") + ", which this script cannot deploy. Use npm run setup:worker -- " + n + " (wrangler) for this Worker.");
    const vars = Object.assign({}, toml.vars);
    const set = {};
    const put = (k, v) => { if (k in vars && vars[k] !== v) { set[k] = v; vars[k] = v; } };
    if (supaUrl) put("SUPABASE_URL", supaUrl);
    if ("SUPABASE_ANON_KEY" in vars && cfg.supabaseAnonKey) put("SUPABASE_ANON_KEY", cfg.supabaseAnonKey);
    put("SITE_URL", siteUrl);
    if ("ALLOWED_ORIGINS" in vars) {
      const list = vars.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);
      for (const o of [SITE, SITE.replace("https://", "https://www.")]) if (!list.includes(o)) list.push(o);
      put("ALLOWED_ORIGINS", list.join(","));
    }
    for (const [k, v] of Object.entries(extra)) if (k in vars) put(k, v);
    return { name: n, tomlRel, src, toml, vars, set, W: WORKERS[n] };
  });
  for (const k of Object.keys(extra)) if (!plans.some((p) => k in p.vars)) throw new Stop(k + " is not a setting of the " + names.join(" or ") + " Worker.");

  if (dry) {
    if (!opts.skipDns) {
      out.step("1. DNS for GitHub Pages (zone " + DOMAIN + ", all DNS only)");
      for (const c of GITHUB_A) out.plan("A     " + DOMAIN + " -> " + c);
      for (const c of GITHUB_AAAA) out.plan("AAAA  " + DOMAIN + " -> " + c);
      out.plan("CNAME www." + DOMAIN + " -> " + GITHUB_USER + ".github.io");
      if (opts.githubChallenge) out.plan("TXT   _github-pages-challenge-" + GITHUB_USER + "." + DOMAIN + " (GitHub's domain verification)");
      out.plan("stop if another A, AAAA or CNAME is in the way" + (opts.replace ? " (--replace: delete it instead)" : " (or delete it with --replace)") + "; warn about a CAA record that does not allow letsencrypt.org");
    }
    if (!opts.skipRedirects) {
      out.step("2. Redirects (each zone only if it is in the account)");
      for (const z of REDIRECT_DOMAINS) out.plan(z + " and www." + z + ": proxied A 192.0.2.1 and AAAA 100:: (if they have no address yet), then one Single Redirect rule -> " + SITE + "/<path> (301, query kept)");
    }
    if (!opts.skipWorkers) {
      out.step("3. Workers (built here with esbuild, uploaded to the account that owns " + DOMAIN + ")");
      out.plan("use the account's workers.dev subdomain (or make \"" + (opts.workersSubdomain || L.slug) + "\")");
      for (const p of plans) {
        out.plan(p.toml.name + " (worker/" + p.name + "): " + Object.keys(p.vars).length + " settings, " + p.toml.ratelimits.length + " rate limit, " + (p.toml.crons.length ? "crons " + p.toml.crons.join(" and ") : "no crons") + ", on <subdomain>.workers.dev; " + p.W.key + " into " + CONFIG_REL);
        for (const [k, v] of Object.entries(p.set)) out.plan("    " + k + " = " + JSON.stringify(v) + " (also into " + p.tomlRel + ")");
        if (p.name === "email") out.plan("    WORKER_URL = its own workers.dev address (also into " + p.tomlRel + ")");
        if (!supaUrl) out.warn("    SUPABASE_URL is not in www/config.js yet: provision:supabase (step 1) writes it; without it the Worker answers \"not set up\"");
        out.plan("    kept as they are: " + p.W.kill.map((k) => k + "=" + JSON.stringify(p.vars[k])).join(", "));
        for (const [s, req, , from] of p.W.secrets) out.plan("    secret " + s + (req ? "" : " (optional)") + ": if not set yet - " + from);
      }
    }
    out("\nNeeds: " + NEEDS.token);
    return { dry: true };
  }

  guardBranch(root);
  const cf = client("cloudflare", deps);
  const zone = await findZone(cf, DOMAIN);
  if (!zone) throw new Stop("The zone " + DOMAIN + " is not in this Cloudflare account, or the token cannot see it (it needs Zone Read on that zone). Add the domain in Cloudflare (Websites, Add a domain) first.");
  const acct = zone.account && zone.account.id;
  out.ok("zone " + DOMAIN + " (" + zone.status + ")" + (zone.status !== "active" ? " - not active yet: Cloudflare is waiting for the domain's nameservers to change. Records can be made now; they answer once it is active." : ""));

  /* 1. DNS for GitHub Pages. */
  if (!opts.skipDns) {
    out.step("1. DNS for GitHub Pages");
    const g = githubPagesRecords();
    await ensureRecords(cf, zone, DOMAIN, g.apex, { inTheWay: ADDRESS, replace: opts.replace, out });
    await ensureRecords(cf, zone, "www." + DOMAIN, g.www, { inTheWay: ADDRESS, replace: opts.replace, out });
    if (opts.githubChallenge) {
      const n = "_github-pages-challenge-" + GITHUB_USER + "." + DOMAIN;
      await ensureRecords(cf, zone, n, [{ type: "TXT", content: opts.githubChallenge }], { inTheWay: (r) => r.type === "TXT", replace: true, out });
    }
    const caa = (await recordsAt(cf, zone.id, DOMAIN)).filter((r) => r.type === "CAA");
    if (caa.length && !caa.some((r) => /letsencrypt\.org/.test(JSON.stringify(r.data || r.content)))) out.warn("there are CAA records on " + DOMAIN + " and none allows letsencrypt.org, so GitHub cannot issue the certificate. Add one in the dashboard (DNS, Records, CAA, issue, letsencrypt.org).");
  }

  /* 2. Redirect zones. */
  if (!opts.skipRedirects) {
    out.step("2. Redirects to " + SITE);
    for (const name of REDIRECT_DOMAINS) {
      const z = await findZone(cf, name);
      if (!z) { out.skip(name + " is not in this account (add it in Cloudflare first if you own it, then run this again)"); continue; }
      for (const host of [name, "www." + name]) {
        const have = (await recordsAt(cf, z.id, host)).filter(ADDRESS);
        if (!have.length) await ensureRecords(cf, z, host, PLACEHOLDER.map(([type, content]) => ({ type, content, proxied: true })), { inTheWay: () => false, replace: false, out });
        else if (have.some((r) => !r.proxied)) {
          if (!opts.replace) out.warn(host + " has DNS-only records (" + have.filter((r) => !r.proxied).map((r) => r.type + " " + r.content).join(", ") + "): the redirect only works through Cloudflare's proxy. Turn on the orange cloud for them, or run again with --replace.");
          else for (const r of have.filter((x) => !x.proxied)) { await cf.patch(CLOUDFLARE.dnsRecord(z.id, r.id), { json: { proxied: true } }); out.change(r.type + " " + host + " now proxied (--replace)"); }
        } else out.ok(host + " has proxied records");
      }
      await ensureRedirect(cf, z, SITE, out);
    }
  }

  /* 3 and 4. Workers and their secrets. */
  const result = { workers: {} };
  if (!opts.skipWorkers) {
    out.step("3. Workers");
    const sub = await workersSubdomain(cf, acct, opts.workersSubdomain || L.slug, out);
    let svc = null;
    const missingAll = [];
    for (const p of plans) {
      const url = workerUrl(p.toml.name, sub);
      if (p.name === "email" && "WORKER_URL" in p.vars && p.vars.WORKER_URL !== url) { p.set.WORKER_URL = url; p.vars.WORKER_URL = url; }
      if (!p.vars.SUPABASE_URL) out.warn(p.toml.name + ": SUPABASE_URL is empty (run provision:supabase first); the Worker will answer \"not set up\".");
      const code = deps.bundle ? await deps.bundle(root, p.name) : bundleWorker(root, p.name);
      const fd = new FormData();
      fd.append("metadata", new Blob([JSON.stringify(workerMetadata(p.toml, p.vars))], { type: "application/json" }));
      fd.append("index.js", new Blob([code], { type: "application/javascript+module" }), "index.js");
      await cf.put(CLOUDFLARE.script(acct, p.toml.name), { body: fd });
      out.made(p.toml.name + " uploaded (" + Math.round(code.length / 1024) + " KB)");
      if (p.toml.crons.length) { await cf.put(CLOUDFLARE.scriptSchedules(acct, p.toml.name), { json: p.toml.crons.map((cron) => ({ cron })) }); out.ok("crons: " + p.toml.crons.join(", ")); }
      await cf.post(CLOUDFLARE.scriptSubdomain(acct, p.toml.name), { json: { enabled: true, previews_enabled: false } });
      out.ok("address: " + url);
      out("          kept as they are: " + p.W.kill.map((k) => k + "=" + JSON.stringify(p.vars[k])).join(", "));
      /* wrangler.toml keeps the public settings, so a later wrangler deploy does not undo them. */
      if (Object.keys(p.set).length) {
        let src = p.src;
        for (const [k, v] of Object.entries(p.set)) src = setTomlVar(src, k, v);
        fs.writeFileSync(path.join(root, p.tomlRel), src);
        out.change(p.tomlRel + ": " + Object.keys(p.set).join(", "));
      }
      /* Secrets. */
      const have = (await secretNames(cf, acct, p.toml.name)) || [];
      const reset = new Set(opts.resetSecrets || []);
      const missing = [];
      for (const [s, req, pattern, from] of p.W.secrets) {
        if (have.includes(s) && !reset.has(s)) { out.ok("secret " + s + " is set"); continue; }
        /* No pattern: never taken from the environment (RESEND_API_KEY there is the full-access key the scripts use;
           the Worker gets its own sending-only key from provision:resend). */
        let value = pattern ? realEnv(env, s, pattern) : "";
        if (!value && s === "SUPABASE_SERVICE_ROLE_KEY") {
          const ref = knownRef(opts, deps);
          if (ref) {
            if (!svc) {
              try { svc = await serviceRoleKey(client("supabase", deps), ref, secrets); }
              catch (e) { if (!(e instanceof ApiError)) throw e; svc = { key: "", error: e.detail }; out.warn("could not read the service role key from Supabase: " + e.detail); }
            }
            value = svc.key;
            if (value && !svc.legacy) out.warn("this project has no legacy service_role key, so its secret key (sb_secret_...) is used. If the Workers' database calls fail, turn the legacy keys on (Supabase: Project Settings, API Keys) and run this again with --reset-secret SUPABASE_SERVICE_ROLE_KEY.");
          }
        }
        if (!value && s === "UNSUBSCRIBE_SECRET") value = secrets.add(randomSecret(48));
        if (!value) { if (req) missing.push([s, from]); else out.skip("secret " + s + " (optional, not set: " + from + ")"); continue; }
        secrets.add(value);
        await putSecret(cf, acct, p.toml.name, s, value);
        out.made("secret " + s + " set (the value was not shown or saved)");
      }
      for (const m of missing) missingAll.push([p.toml.name].concat(m));
      result.workers[p.name] = { script: p.toml.name, url, missing: missing.map((m) => m[0]) };
      /* Health: workers.dev may not be reachable from here (the network proxy), so this only warns. */
      try {
        const res = await deps.fetch(url + "/health", { signal: AbortSignal.timeout(8000) });
        const body = (await res.text()).replace(/\s+/g, " ").slice(0, 120);
        if (res.ok) out.ok("health: " + body);
        else out.warn("health: HTTP " + res.status + " from " + url + "/health (a new address can take a minute; the network may not allow workers.dev). Check it in a browser.");
      } catch (e) { out.warn("could not reach " + url + "/health from here (a new address can take a minute; the network may not allow workers.dev). Check it in a browser."); }
    }
    /* config.js: the addresses only, no flags. */
    const { src } = readConfig(cfgFile);
    const values = {};
    for (const p of plans) values[p.W.key] = result.workers[p.name].url;
    const next = setConfig(src, { values });
    if (next !== src) { fs.writeFileSync(cfgFile, next); for (const l of changedLines(src, next)) out.change(CONFIG_REL + ": " + l.trim()); out("          (no flags changed: payments and emails stay off until switched on)"); }
    else out.ok(CONFIG_REL + " already has the Worker addresses");
    if (missingAll.length) {
      out.step("Secrets still to set");
      for (const [script, s, from] of missingAll) out.todo(script + " " + s + ": " + from);
      out("  To set one by hand: Cloudflare dashboard, Workers & Pages, the Worker, Settings, Variables and Secrets, Add,");
      out("  type Secret, the name above, paste the value, Deploy. (Or: cd worker/<name> && npx wrangler secret put NAME.)");
    }
  }
  out("\nCloudflare done. Files changed (not committed): " + [CONFIG_REL].concat(plans.filter((p) => Object.keys(p.set).length).map((p) => p.tomlRel)).join(", "));
  out("Left for a person: GitHub, the repository's Settings, Pages, Custom domain: " + DOMAIN + ", Save; once the check passes, tick Enforce HTTPS.");
  return result;
}

export const OPTIONS = {
  domain: { type: "string" }, "skip-dns": { type: "boolean" }, "skip-redirects": { type: "boolean" }, "skip-workers": { type: "boolean" }, workers: { type: "string" }, replace: { type: "boolean" },
  "workers-subdomain": { type: "string" }, "site-url": { type: "string" }, "email-from": { type: "string" }, var: { type: "string", multiple: true },
  "github-challenge": { type: "string" }, "reset-secret": { type: "string", multiple: true }, "supabase-ref": { type: "string" },
  "dry-run": { type: "boolean" }, root: { type: "string" }, help: { type: "boolean", short: "h" }
};
export function optsFrom(v) {
  return { dry: !!v["dry-run"], domain: v.domain, skipDns: !!v["skip-dns"], skipRedirects: !!v["skip-redirects"], skipWorkers: !!v["skip-workers"], workers: v.workers, replace: !!v.replace,
    workersSubdomain: v["workers-subdomain"], siteUrl: v["site-url"], emailFrom: v["email-from"], vars: v.var, githubChallenge: v["github-challenge"],
    resetSecrets: v["reset-secret"], supabaseRef: v["supabase-ref"] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(async () => {
    let v;
    try { v = parseArgs({ options: OPTIONS }).values; } catch (e) { console.error(e.message + "\nSee: npm run provision:cloudflare -- --help"); return 2; }
    if (v.help) { console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\* ?/, "")); return 0; }
    await provisionCloudflare(optsFrom(v), v.root ? { root: path.resolve(v.root) } : {});
    return 0;
  });
}
