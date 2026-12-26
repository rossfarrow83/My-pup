#!/usr/bin/env node
/* npm run switch-on -- <pilot|accounts|ai|payments>: prepare the www/config.js flag changes for one step of going live,
   on a new branch (switch-on/<preset>), check the services they need with golive:check, and print the exact tests to
   run (docs/switch-on.md). It never pushes, never merges and never deploys: nothing is live until you merge the branch.
     npm run switch-on -- pilot [--with cats,rescue] [--support-email support@your-domain] [--langs de,cy]
     npm run switch-on -- accounts [--with serverMarking,emails]
     npm run switch-on -- ai
     npm run switch-on -- payments [--with priceTest,referrals] [--revenuecat-ios appl_...] [--revenuecat-android goog_...]
     npm run switch-on -- pilot --dry-run      show the changes and the tests, change and contact nothing
   --langs (pilot only) lets participants choose those languages as well as English (flags.locales); the German and
   Welsh wording are drafts that need native review before real participants see them. Without it, English only.
   Options: --no-check (skip golive:check), --branch NAME, --root DIR, --timeout MS.
   Exit code 0 when the branch is ready and everything switched on is healthy. */
import fs from "fs";
import path from "path";
import { parseArgs } from "util";
import { REPO, CONFIG_REL, Stop, main, readConfig, parseConfig, setConfig, changedLines, checkBranch, makeBranch, commitFiles,
  SERVICES, checkAll, verdict, report } from "./golive/lib.mjs";

/* flags: switched on by the preset. extras: may be added with --with. keep: settings this preset must not change
   (pilot checklist C). needs: services that must be set up first, besides those the flags need (lib SERVICES). */
const PRESETS = {
  pilot: { about: "the closed pilot: Send feedback, pilot invite codes, usage statistics (with consent) (the pilot checklist, section C)",
    flags: { pilot: true, analytics: true }, extras: ["cats", "rescue"], needs: ["supabase"], keep: ["launchMode", "askUrl", "posthogKey"],
    tests: ["tests/pilot.js", "tests/analytics.js", "tests/account.js"], extraTests: { cats: "tests/cats.js", rescue: "tests/rescue.js" }, db: true, workers: [] },
  accounts: { about: "accounts: sign-in, progress sync, households and certificates (they switch on with the Supabase settings)",
    flags: {}, extras: ["serverMarking", "emails"], needs: ["supabase"], keep: [],
    tests: ["tests/account.js"], extraTests: { serverMarking: "tests/marking.js", emails: "tests/engage.js" }, unit: ["node --test tests/cloud.test.js"], db: true, workers: [] },
  ai: { about: "the AI helper (\"Ask about your puppy\") with the consent naming Anthropic before the first question",
    flags: { aiConsent: true }, extras: [], needs: ["ask"], keep: [],
    tests: ["tests/store.js"], extraTests: {}, db: false, workers: ["ask"] },
  payments: { about: "passes: the paywall and checkout (start with Stripe TEST keys in the Worker)",
    flags: { payments: true }, extras: ["priceTest", "referrals"], needs: ["supabase", "payments"], keep: [],
    tests: ["tests/payments.js"], extraTests: { referrals: "tests/referrals.js" }, db: true, workers: ["payments"] }
};
const LANG_NAMES = { de: "German", cy: "Welsh" };
const SETUP = Object.fromEntries(SERVICES.map((s) => [s.id, s]));
const configured = (id, cfg) => id === "supabase" ? !!(cfg.supabaseUrl && cfg.supabaseAnonKey) : !!String(cfg[SETUP[id].key] || "").trim();

main(async () => {
  let a, pos;
  try {
    const p = parseArgs({ allowPositionals: true, options: {
      with: { type: "string" }, langs: { type: "string" }, "support-email": { type: "string" }, "revenuecat-ios": { type: "string" }, "revenuecat-android": { type: "string" },
      "no-check": { type: "boolean" }, "dry-run": { type: "boolean" }, branch: { type: "string" }, root: { type: "string" }, timeout: { type: "string" },
      yes: { type: "boolean", short: "y" }, help: { type: "boolean", short: "h" } } });
    a = p.values; pos = p.positionals;
  } catch (e) { console.error(e.message + "\nUsage: npm run switch-on -- <" + Object.keys(PRESETS).join("|") + "> [--dry-run]"); return 2; }
  const name = pos[0];
  if (a.help || !name) { console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\* ?/, "")); return a.help ? 0 : 2; }
  const P = PRESETS[name];
  if (!P) { console.error("Unknown preset \"" + name + "\". Choose one of: " + Object.keys(PRESETS).join(", ") + "."); return 2; }
  const root = path.resolve(a.root || process.env.GOLIVE_ROOT || REPO);
  const dry = !!a["dry-run"], branch = a.branch || "switch-on/" + name;
  const say = (s = "") => console.log(s);
  const extras = String(a.with || "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const x of extras) if (!P.extras.includes(x)) throw new Stop("\"" + x + "\" cannot be added to the " + name + " preset" + (P.extras.length ? " (only: " + P.extras.join(", ") + ")" : "") + ".");
  say("Pawprentice: switch on " + name + " - " + P.about + (dry ? "\nDRY RUN: nothing will be changed or contacted" : "") + "\n");

  const cfgFile = path.join(root, CONFIG_REL);
  const { src, cfg } = readConfig(cfgFile);
  const want = Object.assign({}, P.flags, Object.fromEntries(extras.map((x) => [x, true])));
  /* --langs de,cy: the languages people may choose besides English (flags.locales), each with its www/content folder */
  let langs = null;
  if (a.langs !== undefined) {
    if (name !== "pilot") throw new Stop("--langs goes with the pilot preset.");
    const have = fs.existsSync(path.join(root, "www/content")) ? fs.readdirSync(path.join(root, "www/content")).filter((d) => d !== "en" && /^[a-z]{2}$/.test(d) && fs.statSync(path.join(root, "www/content", d)).isDirectory()) : [];
    langs = [...new Set(String(a.langs).split(",").map((x) => x.trim().toLowerCase()).filter(Boolean))].filter((x) => x !== "en");
    for (const x of langs) if (!have.includes(x)) throw new Stop("\"" + x + "\" is not a language the app has (www/content/" + x + "/ is missing; it has: " + (have.join(", ") || "none") + ").");
    want.locales = ["en"].concat(langs);
  }
  const flags = Object.fromEntries(Object.entries(want).filter(([k, v]) => JSON.stringify((cfg.flags || {})[k]) !== JSON.stringify(v)));
  const values = {};
  if (a["support-email"] !== undefined) {
    if (name !== "pilot") throw new Stop("--support-email goes with the pilot preset.");
    if (!/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(a["support-email"])) throw new Stop("\"" + a["support-email"] + "\" is not an email address.");
    values.supportEmail = a["support-email"];
  }
  for (const [opt, key, rx] of [["revenuecat-ios", "revenuecatIosKey", /^appl_/], ["revenuecat-android", "revenuecatAndroidKey", /^goog_/]]) {
    if (a[opt] === undefined) continue;
    if (name !== "payments") throw new Stop("--" + opt + " goes with the payments preset.");
    if (!rx.test(a[opt])) throw new Stop("--" + opt + " should be RevenueCat's PUBLIC app key (" + rx.source.slice(1) + "...). Secret keys (sk_...) never go into www/config.js.");
    values[key] = a[opt];
  }

  /* What has to be set up first. */
  const needed = new Set(P.needs);
  for (const f of Object.keys(want)) for (const s of SERVICES) if (s.needs.includes(f)) needed.add(s.id);
  const missing = [...needed].filter((id) => !configured(id, cfg));
  if (missing.length && dry) say("First set up: " + missing.map((id) => SETUP[id].name + " (" + SETUP[id].setup + ")").join("; ") + ". (A real run stops here until they are.)\n");
  else if (missing.length) throw new Stop("Set these up first: " + missing.map((id) => SETUP[id].name + " (" + SETUP[id].setup + ")").join("; ") +
    ". If you did that on its own branch, run this from that branch (git switch switch-on/" + missing[0] + ") or after it is merged. Nothing was changed.");

  const next = Object.keys(flags).length || Object.keys(values).length ? setConfig(src, { values, flags }) : src;
  const after = parseConfig(next);
  for (const k of P.keep) if (JSON.stringify(after[k]) !== JSON.stringify(cfg[k])) throw new Stop(k + " must stay as it is for " + name + "; nothing was changed.");
  if (next === src) say("www/config.js already has everything " + name + " needs; no change to make.");
  else { say("www/config.js changes:"); for (const l of changedLines(src, next)) say("  " + l); }
  if (name === "pilot" && /\.example$/i.test(after.supportEmail || "")) say("\nNote: supportEmail is still the placeholder (" + after.supportEmail + "). Add --support-email <the real support inbox> before the pilot.");
  if (extras.includes("rescue") || extras.includes("cats")) say("Note: " + extras.filter((x) => x === "rescue" || x === "cats").join(" and ") + " content is still a draft for vet and behaviourist review (docs/content-review.md).");
  if (langs && langs.length) say("Note: the " + langs.map((x) => LANG_NAMES[x] || x).join(" and ") + " wording is a draft that needs native-speaker review before real participants see it (docs/i18n/).");
  if (extras.includes("priceTest")) say("Note: priceTest also needs PRICE_TEST = \"on\" in worker/payments/wrangler.toml (docs/payments.md).");

  if (dry) say("\nDRY RUN: would create the branch " + branch + " and commit www/config.js there, then run golive:check. Nothing was changed.");
  else if (next !== src) {
    checkBranch(root, branch, [CONFIG_REL]);
    makeBranch(root, branch, [CONFIG_REL]);
    fs.writeFileSync(cfgFile, next);
    const id = commitFiles(root, [CONFIG_REL], "Switch on " + name + ": " + Object.keys(flags).concat(Object.keys(values)).join(", ") + " in www/config.js");
    say("\nSaved on the branch " + branch + (id ? " (commit " + id + ")" : "") + ". Not pushed, not live.");
  }

  let ok = true;
  if (!dry && !a["no-check"]) {
    const rows = await checkAll(after, { timeout: Number(a.timeout) || 4000 });
    ok = verdict(rows).ok;
    say("\n" + report(rows, { title: "golive:check with these changes:" }));
  }

  const node = "NODE_PATH=$(npm root -g) node ";
  const tests = ["tests/structure.js", "tests/smoke.js"].concat(P.tests, extras.map((x) => P.extraTests[x]).filter(Boolean),
    (langs || []).map((x) => "tests/" + x + ".js").filter((f) => fs.existsSync(path.join(root, f)) || fs.existsSync(path.join(REPO, f))));
  say("\nTests to run, one at a time (browser tests use a lot of memory):");
  for (const t of [...new Set(tests)]) say("  " + node + t);
  for (const u of ["node --test tests/remote-flags.test.js"].concat(P.unit || [])) say("  " + u);
  if (P.db) say("  PGHOST=localhost PGUSER=postgres bash supabase/tests/run.sh      (needs a local PostgreSQL; the database rules)");
  for (const w of P.workers) say("  (cd worker/" + w + " && npx tsc --noEmit && npx vitest run)");
  say("  npm run golive:check");
  say("\nWhen they pass: push the branch and open a pull request, or merge it into main; the site updates on the next deploy.");
  const onOff = Object.keys(want).filter((k) => k !== "locales");
  say("Undo: git switch main && git branch -D " + branch + "   (after merging: set the flag" + (onOff.length > 1 ? "s" : "") + " " + (onOff.join(", ") || "-") + " back to false" + (want.locales ? " and locales back to [\"en\"]" : "") + " in www/config.js; flags.json can also switch " + (Object.keys(want).length > 1 ? "them" : "it") + " off without a release, docs/release.md)");
  return ok ? 0 : 1;
});
