#!/usr/bin/env node
/* npm run connect:supabase: put a Supabase project's two PUBLIC values into www/config.js, for the launch by hand
   (docs/launch-by-hand.md), where the owner makes the project in the dashboard himself and hands over only:
     the Project URL      https://<ref>.supabase.co
     the public key       the "anon" key (a JWT whose role is anon) or the "publishable" key (sb_publishable_...)
   It checks their shape, refuses anything that looks like a secret (the service_role key, an sb_secret_ key, a
   database password or connection string, other services' secret keys), writes supabaseUrl and supabaseAnonKey into
   www/config.js (nothing else changes; no flag is switched on), and prints the clicks left in the Supabase dashboard
   for the site's domain: the Site URL and redirect addresses, email sign-in with "Confirm email", and the two sign-in
   emails' subjects and wording (from worker/email/auth-templates).
     npm run connect:supabase -- --url https://abcdefghijklmnopqrst.supabase.co --key <the anon or publishable key>
     npm run connect:supabase -- --url ... --key ... --domain <your domain>   (until www/brand.json has the domain)
     npm run connect:supabase -- --url ... --key ... --dry-run                    checks and prints, changes nothing
     npm run connect:supabase -- --local --url http://127.0.0.1:54321 --key ...   a local Supabase (supabase start),
                                          for rehearsing on this computer (tests/integration, IT_BYHAND=1); only a
                                          loopback address is taken, and only with --local
   It contacts nothing (no network at all), never prints the key in full, does not commit, and stops on main.
   The public key is made to ship to every browser: row-level security (supabase/migrations) protects the data. */
import fs from "fs";
import path from "path";
import { parseArgs } from "util";
import { pathToFileURL } from "url";
import { REPO, Stop, guardBranch, launchBrand, refFromUrl, GITHUB_PAGES_URL } from "../provision/lib.mjs";
import { redirects, authEmails } from "../provision/supabase.mjs";
import { CONFIG_REL, readConfig, setConfig, changedLines, secretKind, jwtPayload, mask, main } from "../golive/lib.mjs";

const ROTATE = " Do not paste a secret key anywhere else either. If you pasted it into a chat or an email, make a new one in the Supabase dashboard (Project Settings, API Keys) so the old one stops working.";

/* A local Supabase (the CLI's supabase start) on this computer: http, a loopback address and a port, nothing else. */
export const LOCAL_URL = /^http:\/\/(127\.0\.0\.1|localhost):([0-9]{2,5})$/;

/* The project's address, or a Stop that says what was wrong. Accepts a trailing slash and spaces. local: also a
   local Supabase's address (--local), which has no project ref. */
export function checkUrl(raw, { local = false } = {}) {
  const s = String(raw || "").trim().replace(/\/+$/, "");
  if (!s) throw new Stop("Give the Project URL: --url https://<your project>.supabase.co (Supabase dashboard: Project Settings, Data API or API).");
  if (LOCAL_URL.test(s)) {
    if (!local) throw new Stop("\"" + s + "\" is a Supabase on this computer, not the project online. For a local rehearsal add --local; for the site, give https://<ref>.supabase.co. Nothing was changed.");
    return { url: s, ref: "", local: true };
  }
  if (local) throw new Stop("--local takes only a Supabase on this computer: http://127.0.0.1:<port> or http://localhost:<port> (supabase status shows it). Nothing was changed.");
  const dash = /supabase\.com\/dashboard\/project\/([a-z0-9]{20})/.exec(s);
  if (dash) throw new Stop("That is the dashboard's address, not the Project URL. The Project URL for that project is https://" + dash[1] + ".supabase.co");
  if (/^postgres(ql)?:\/\//i.test(s)) throw new Stop("That is a database connection string, not the Project URL, and it may hold the database password: do not paste it anywhere. The Project URL looks like https://<ref>.supabase.co");
  const ref = refFromUrl(s);
  if (!ref) throw new Stop("\"" + s.slice(0, 80) + "\" is not a Supabase Project URL. It looks like https://abcdefghijklmnopqrst.supabase.co (20 letters and digits, then .supabase.co). Nothing was changed.");
  return { url: "https://" + ref + ".supabase.co", ref };
}

/* The public key, or a Stop. Refuses secrets first, then anything that is not a public Supabase key for this project. */
export function checkKey(raw, ref) {
  const key = String(raw || "").trim();
  if (!key) throw new Stop("Give the public key: --key <the anon or publishable key> (Supabase dashboard: Project Settings, API Keys).");
  const kind = secretKind(key);
  if (kind) throw new Stop("That key looks like " + kind + ", which is secret. It must never go into www/config.js, which every visitor's browser downloads. Nothing was changed. Use the public key instead: the \"anon\" key, or the \"publishable\" key that starts sb_publishable_." + ROTATE);
  if (/^sb_publishable_[A-Za-z0-9_-]{10,200}$/.test(key)) return { key, type: "publishable" };
  if (/^sb_/i.test(key)) throw new Stop("That key starts \"" + key.split("_").slice(0, 2).join("_") + "_\", which is not a publishable key. Use the anon key or the one that starts sb_publishable_. Nothing was changed.");
  const p = jwtPayload(key);
  if (p) {
    if (p.role !== "anon") throw new Stop("That key's role is \"" + String(p.role).slice(0, 30) + "\", not anon. Only the anon (public) key goes into www/config.js. Nothing was changed." + (p.role ? ROTATE : ""));
    if (p.ref && ref && p.ref !== ref) throw new Stop("That anon key is for another project (" + String(p.ref).slice(0, 20) + "), not " + ref + ". Copy the key from the same project as the URL. Nothing was changed.");
    if (p.exp && Number(p.exp) * 1000 < Date.now()) throw new Stop("That anon key has expired. Copy the current one from Project Settings, API Keys. Nothing was changed.");
    return { key, type: "anon" };
  }
  throw new Stop("That does not look like a Supabase public key: it is either a long text starting eyJ (the anon key) or one starting sb_publishable_. Nothing was changed.");
}

/* The clicks left in the dashboard, for the site's domain (or the GitHub Pages address while there is none). */
export function dashboardSteps(root, L) {
  const site = L ? L.site : GITHUB_PAGES_URL.replace(/\/$/, "");
  const list = L ? redirects(L) : [GITHUB_PAGES_URL + "**", "http://localhost:5173/**"];
  const mail = authEmails(root, false);
  return [
    "Left to do in the Supabase dashboard (menu names as at the time of writing; Supabase moves them now and then):",
    "  1. Authentication, URL Configuration: Site URL  " + site + (L ? "" : "   (the GitHub Pages address until the domain is live; change it then)"),
    "     Redirect URLs, add each of these (keep any already there):",
    ...list.map((r) => "       " + r),
    "  2. Authentication, Sign In / Providers, Email: email sign-in on, \"Confirm email\" on.",
    "  3. Authentication, Emails (templates):",
    "     Magic Link      subject \"" + mail.mailer_subjects_magic_link + "\", message body: the whole of worker/email/auth-templates/magic_link.html",
    "     Confirm signup  subject \"" + mail.mailer_subjects_confirmation + "\", message body: the whole of worker/email/auth-templates/confirm_signup.html",
    "  4. Sign-in emails: Supabase's built-in sender is for trying it yourselves only. It sends a few emails an hour and,",
    "     when this was written, only to your own Supabase organisation's members (check both in Authentication, Rate",
    "     Limits and Supabase's SMTP help page). Before inviting anyone else, set up Resend as the sender (Authentication,",
    "     Emails, SMTP Settings: docs/launch-by-hand.md, \"Sign-in emails for the pilot\"), then raise the email rate limit.",
    "  5. Sign in once on the site, then make yourself the first admin: supabase/README.md, section 10."
  ];
}

/* connectSupabase({ url, key, domain, dry }, { root, out }) -> { url, ref, type, changed } */
export function connectSupabase(opts = {}, deps = {}) {
  const root = deps.root || REPO;
  const out = deps.out || ((s) => console.log(s));
  const { url, ref, local } = checkUrl(opts.url, { local: !!opts.local });
  const { key, type } = checkKey(opts.key, ref);
  if (local) {
    /* A rehearsal copy (tests/integration/lib/byhand.mjs): the same checks and the same two lines written, no
       dashboard steps (the local stack's settings stand in for them). */
    out("Local Supabase at " + url + ": the " + type + " key (" + mask(key) + ") is a public value; the shapes are right." + (opts.dry ? " DRY RUN: nothing is changed." : ""));
    const file = path.join(root, CONFIG_REL);
    const { src } = readConfig(file);
    const next = setConfig(src, { values: { supabaseUrl: url, supabaseAnonKey: key } });
    if (next !== src && !opts.dry) { guardBranch(root); fs.writeFileSync(file, next); }
    for (const l of changedLines(src, next)) out("  " + (opts.dry ? "would  " : "changed") + " " + CONFIG_REL + ": " + l.trim().replace(key, mask(key)));
    return { url, ref: "", type, changed: next !== src && !opts.dry, local: true };
  }
  let L = null;
  try { L = launchBrand(root, { domain: opts.domain, dry: opts.dry }, deps); }
  catch (e) { if (!(e instanceof Stop)) throw e; if (opts.domain) throw e; }
  out("Supabase project " + ref + ": the URL and the " + type + " key (" + mask(key) + ") are public values; the shapes are right." + (opts.dry ? " DRY RUN: nothing is changed." : ""));
  const file = path.join(root, CONFIG_REL);
  const { src, cfg } = readConfig(file);
  const next = setConfig(src, { values: { supabaseUrl: url, supabaseAnonKey: key } });
  let changed = false;
  if (next === src) out("  ok      " + CONFIG_REL + " already has this project's address and key");
  else if (opts.dry) for (const l of changedLines(src, next)) out("  would   " + CONFIG_REL + ": " + l.trim().replace(key, mask(key)));
  else {
    guardBranch(root);
    fs.writeFileSync(file, next);
    changed = true;
    for (const l of changedLines(src, next)) out("  changed " + CONFIG_REL + ": " + l.trim().replace(key, mask(key)));
    out("          (public values, safe to commit; this does not commit. No flag was switched on.)");
  }
  if (cfg.supabaseUrl && cfg.supabaseUrl !== url) out("  note    " + CONFIG_REL + " pointed at another project before (" + cfg.supabaseUrl + "). Accounts made there do not move.");
  out("");
  for (const l of dashboardSteps(root, L)) out(l);
  if (!L) out("\nNo domain yet (www/brand.json still has the GitHub Pages address): run this again with --domain <your domain> for the domain's lines.");
  return { url, ref, type, changed };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(async () => {
    let v;
    try { v = parseArgs({ options: { url: { type: "string" }, key: { type: "string" }, domain: { type: "string" }, "dry-run": { type: "boolean" }, local: { type: "boolean" }, root: { type: "string" }, help: { type: "boolean", short: "h" } } }).values; }
    catch (e) { console.error(e.message + "\nSee: npm run connect:supabase -- --help"); return 2; }
    if (v.help) { console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\* ?/, "")); return 0; }
    connectSupabase({ url: v.url, key: v.key, domain: v.domain, dry: !!v["dry-run"], local: !!v.local }, { root: v.root ? path.resolve(v.root) : REPO });
    return 0;
  });
}
