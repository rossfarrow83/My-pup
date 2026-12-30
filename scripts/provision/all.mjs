#!/usr/bin/env node
/* npm run provision:all: every provisioning step in order (docs/provision.md).
     npm run provision:all -- --dry-run     the whole order, what each step makes and needs; contacts nothing
     npm run provision:all -- --email-from "Pawprentice <hello@pawprentice.com>" --smtp-from hello@pawprentice.com
   Order: 1 supabase (project, tables, sign-in settings) -> 2 cloudflare (DNS, redirects, Workers and their secrets)
   -> 3 resend (domain, DNS, verify, the email Worker's keys, Supabase SMTP) -> 4 stripe (prices, webhook).
   Each step can be run again on its own (npm run provision:<step>): they are all safe to repeat. This stops at the
   first step that stops, and says which; run it again (or that step) once the cause is fixed.
   Options: --only supabase,cloudflare,resend,stripe, --org SLUG, --email-from TEXT, --smtp-from ADDRESS, --live,
   --workers-subdomain NAME, --root DIR. For anything finer, run the step itself (each has --help). */
import fs from "fs";
import path from "path";
import { parseArgs } from "util";
import { pathToFileURL } from "url";
import { Stop, defaultDeps, DOMAIN, SITE } from "./lib.mjs";
import { ENDPOINT_LIST } from "./endpoints.mjs";
import * as supabase from "./supabase.mjs";
import * as cloudflare from "./cloudflare.mjs";
import * as resend from "./resend.mjs";
import * as stripe from "./stripe.mjs";
import { main } from "../golive/lib.mjs";

export const STEPS = [
  ["supabase", supabase.provisionSupabase, supabase.NEEDS],
  ["cloudflare", cloudflare.provisionCloudflare, cloudflare.NEEDS],
  ["resend", resend.provisionResend, resend.NEEDS],
  ["stripe", stripe.provisionStripe, stripe.NEEDS]
];

/* What only a person can do, before and after. */
export const BEFORE = [
  "Supabase: an account and an organisation (free plan); a personal access token (Account, Access Tokens).",
  "Cloudflare: " + DOMAIN + " (and .co.uk / .uk if owned) added to the account and their nameservers pointed at Cloudflare; a custom API token with Zone Zone Read, Zone DNS Edit, Zone Single Redirect Edit, Account Workers Scripts Edit (all zones in the account).",
  "Resend: an account; an API key with Full access.",
  "Stripe: an account; the TEST secret key (live later, with --live)."
];
export const AFTER = [
  "Cloudflare: the payments Worker's STRIPE_SECRET_KEY (Stripe secret key, same mode), unless STRIPE_SECRET_KEY was in the environment.",
  "GitHub: repository Settings, Pages, Custom domain " + DOMAIN + ", Save; then Enforce HTTPS once offered.",
  "Stripe: Settings, Billing, Customer portal (docs/payments.md).",
  "Supabase: sign in once on " + SITE + ", then make yourself the first admin (supabase/README.md, section 10).",
  "git: commit the files the steps changed (www/config.js, worker/*/wrangler.toml, deploy/stripe.json) on a branch, test, merge."
];

export async function provisionAll(opts = {}, depsIn = {}) {
  const deps = defaultDeps(depsIn);
  const { out } = deps;
  const only = opts.only ? String(opts.only).split(",").map((s) => s.trim()).filter(Boolean) : STEPS.map((s) => s[0]);
  for (const o of only) if (!STEPS.some((s) => s[0] === o)) throw new Stop("--only: \"" + o + "\" is not a step (supabase, cloudflare, resend, stripe).");
  const steps = STEPS.filter((s) => only.includes(s[0]));
  out("Pawprentice: provision everything" + (opts.dry ? " - DRY RUN: nothing is contacted or changed" : ""));
  out("Order: " + steps.map((s, i) => (i + 1) + " " + s[0]).join(" -> "));
  if (opts.dry) {
    out("\nBefore (a person, once):");
    for (const b of BEFORE) out("  - " + b);
  }
  const results = {};
  for (const [i, [name, fn, needs]] of steps.entries()) {
    out("\n#################### " + (i + 1) + ". " + name + " ####################");
    if (opts.dry) out("Makes: " + needs.makes.join("; "));
    const o = { dry: opts.dry, org: opts.org, emailFrom: opts.emailFrom, smtpFrom: opts.smtpFrom, live: opts.live, workersSubdomain: opts.workersSubdomain };
    try { results[name] = await fn(o, deps); }
    catch (e) {
      if (e instanceof Stop) throw new Stop("Step " + (i + 1) + " (" + name + ") stopped: " + e.message + "\nThe steps before it are done. Fix this, then: npm run provision:" + name + (steps.slice(i + 1).length ? " and the rest after it (or npm run provision:all again: finished steps only check)." : "."));
      throw e;
    }
  }
  out("\n#################### after ####################");
  out("Left for a person:");
  for (const a of AFTER) out("  - " + a);
  out("Then: npm run golive:check");
  if (opts.dry) {
    out("\nEndpoints used (how sure: checked = read in the service's own API description or SDK; known = long-stable docs):");
    for (const [svc, ep, conf] of ENDPOINT_LIST) out("  " + svc.padEnd(10) + " " + ep + "  [" + conf + "]");
  }
  return results;
}

export const OPTIONS = {
  only: { type: "string" }, org: { type: "string" }, "email-from": { type: "string" }, "smtp-from": { type: "string" }, live: { type: "boolean" },
  "workers-subdomain": { type: "string" }, "dry-run": { type: "boolean" }, root: { type: "string" }, help: { type: "boolean", short: "h" }
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(async () => {
    let v;
    try { v = parseArgs({ options: OPTIONS }).values; } catch (e) { console.error(e.message + "\nSee: npm run provision:all -- --help"); return 2; }
    if (v.help) { console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\* ?/, "")); return 0; }
    await provisionAll({ dry: !!v["dry-run"], only: v.only, org: v.org, emailFrom: v["email-from"], smtpFrom: v["smtp-from"], live: !!v.live, workersSubdomain: v["workers-subdomain"] },
      v.root ? { root: path.resolve(v.root) } : {});
    return 0;
  });
}
