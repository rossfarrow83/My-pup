/* Shared helpers for the go-live tools (docs/switch-on.md):
     npm run golive:check          scripts/golive-check.mjs
     npm run setup:supabase        scripts/setup-supabase.mjs
     npm run setup:worker -- ask   scripts/setup-worker.mjs
     npm run switch-on -- pilot    scripts/switch-on.mjs
   Reading www/config.js, changing it safely (never a secret, never on main), masking keys, the git branch steps, the
   list of outside services with the flags that depend on each, and their health checks. Plain Node, no packages.
   Nothing here creates an account, spends money or pushes anything. */
import fs from "fs";
import path from "path";
import vm from "vm";
import readline from "readline";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";

export const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const CONFIG_REL = "www/config.js";

/* A problem the owner can act on: printed as "Stopped: <message>" without a stack trace. */
export class Stop extends Error {}

/* ---------- Reading and writing www/config.js ---------- */

/* window.TR_CONFIG from a config.js text, run in a fresh node:vm context with only a `window` object. node:vm is NOT a
   security sandbox (code in the file can reach Node), so only read config files from this repository: www/config.js or
   a copy of it (docs/switch-on.md, docs/security-review-2.md). Kept as it is by decision: the file is the owner's own. */
export function parseConfig(src) {
  const w = {};
  vm.runInNewContext(src, { window: w }, { timeout: 1000 });
  return w.TR_CONFIG || {};
}
export function readConfig(file) {
  if (!fs.existsSync(file)) throw new Stop("Could not find " + file + ".");
  const src = fs.readFileSync(file, "utf8");
  return { src, cfg: parseConfig(src) };
}

/* What a value is, if it is a secret that must never go into www/config.js (which ships to every browser), or "". */
export function secretKind(value) {
  const s = String(value == null ? "" : value).trim();
  if (!s) return "";
  if (/^sb_secret_/i.test(s)) return "a Supabase secret key";
  if (jwtRole(s) === "service_role") return "the Supabase service_role key";
  if (/^sk-ant-/i.test(s)) return "an Anthropic API key";
  if (/^[sr]k_(live|test)_/i.test(s)) return "a Stripe secret key";
  if (/^sk_[A-Za-z0-9]{8,}/.test(s)) return "a secret API key (sk_...)";
  if (/^whsec_/i.test(s)) return "a webhook signing secret";
  if (/^re_[A-Za-z0-9_]{12,}$/.test(s)) return "a Resend API key";
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(s)) return "a private key";
  if (/^postgres(ql)?:\/\/[^:/@\s]+:[^@\s]+@/i.test(s)) return "a database connection string with its password";
  return "";
}

/* The role inside a Supabase JWT key ("anon", "service_role"), or "" if it is not one. */
export function jwtRole(key) {
  const p = jwtPayload(key);
  return p && typeof p.role === "string" ? p.role : "";
}
export function jwtPayload(key) {
  const parts = String(key || "").trim().split(".");
  if (parts.length !== 3 || !/^eyJ/.test(parts[0])) return null;
  try { return JSON.parse(Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")); }
  catch (e) { return null; }
}

/* A key shown safely: the first and last four characters only. */
export function mask(value) {
  const s = String(value == null ? "" : value);
  if (!s) return "";
  if (s.length <= 12) return "****";
  return s.slice(0, 4) + "..." + s.slice(-4);
}
/* A database address with its password replaced: everything from after "user:" to the LAST "@" (a password typed with a
   raw "@", "/" or ":" in it is still a password), so it can only hide too much, never show part of a password. */
export function maskDbUrl(url) {
  return String(url || "").replace(/^(postgres(?:ql)?:\/\/[^:/@\s]+:)(\S*)(@)/i, (m, a) => a + "****@");
}

const STRING_KEY = (k) => new RegExp("^(  " + k + ":\\s*)\"(?:[^\"\\\\]|\\\\.)*\"", "m");
const FLAG_KEY = (k) => new RegExp("^(    " + k + ":\\s*)(true|false)\\b", "m");
/* A list setting under flags, such as locales: ["en"] (on one line). */
const LIST_FLAG_KEY = (k) => new RegExp("^(    " + k + ":\\s*)\\[[^\\]\\n]*\\]", "m");

/* config.js text with string settings and boolean flags changed, keeping every comment and every other line. Refuses
   a secret, a setting or flag that is not in the file, and anything that does not read back exactly. */
export function setConfig(src, { values = {}, flags = {} } = {}) {
  let out = src;
  for (const [k, v] of Object.entries(values)) {
    if (typeof v !== "string") throw new Stop("Setting " + k + " must be text.");
    const kind = secretKind(v);
    if (kind) throw new Stop("That value for " + k + " looks like " + kind + ". Secrets must never go into www/config.js: it is public. Nothing was changed.");
    if (!STRING_KEY(k).test(out)) throw new Stop("Could not find the setting " + k + " in www/config.js.");
    out = out.replace(STRING_KEY(k), (m, a) => a + JSON.stringify(v));
  }
  const at = out.indexOf("\n  flags: {");
  if (Object.keys(flags).length && at < 0) throw new Stop("Could not find the flags list in www/config.js.");
  for (const [k, v] of Object.entries(flags)) {
    const head = out.slice(0, at), tail = out.slice(at);
    if (Array.isArray(v)) {
      /* only a list of short codes (letters, digits, - and _), such as languages: never free text */
      if (!v.every((x) => typeof x === "string" && /^[A-Za-z0-9_-]{1,20}$/.test(x))) throw new Stop("Flag " + k + " must be a list of short codes.");
      if (!LIST_FLAG_KEY(k).test(tail)) throw new Stop("Could not find the list " + k + " in the flags of www/config.js.");
      out = head + tail.replace(LIST_FLAG_KEY(k), (m, a) => a + JSON.stringify(v).replace(/,/g, ", "));
      continue;
    }
    if (typeof v !== "boolean") throw new Stop("Flag " + k + " must be true or false.");
    if (!FLAG_KEY(k).test(tail)) throw new Stop("Could not find the flag " + k + " in www/config.js.");
    out = head + tail.replace(FLAG_KEY(k), (m, a) => a + v);
  }
  const before = parseConfig(src), after = parseConfig(out);
  for (const [k, v] of Object.entries(values)) if (after[k] !== v) throw new Stop("www/config.js did not read back " + k + " as expected; nothing was changed.");
  for (const [k, v] of Object.entries(flags)) if (JSON.stringify((after.flags || {})[k]) !== JSON.stringify(v)) throw new Stop("www/config.js did not read back flag " + k + "; nothing was changed.");
  for (const k of Object.keys(before)) if (k !== "flags" && !(k in values) && JSON.stringify(before[k]) !== JSON.stringify(after[k])) throw new Stop("Changing www/config.js would also change " + k + "; nothing was changed.");
  for (const k of Object.keys(before.flags || {})) if (!(k in flags) && JSON.stringify(before.flags[k]) !== JSON.stringify(after.flags[k])) throw new Stop("Changing www/config.js would also change flag " + k + "; nothing was changed.");
  return out;
}

/* The lines that differ between two texts, as "- old" / "+ new" pairs (config.js changes are one line each). */
export function changedLines(a, b) {
  const x = a.split("\n"), y = b.split("\n"), out = [];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) out.push("- " + (x[i] || "").trim(), "+ " + (y[i] || "").trim());
  return out;
}

/* ---------- Git: a new switch-on/... branch, never main ---------- */

const PROTECTED = /^(main|master)$/;
export function git(root, args) {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (r.error) throw new Stop("git is not installed (it comes with Xcode's command line tools: xcode-select --install).");
  return { code: r.status, out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
}
export function currentBranch(root) {
  const r = git(root, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (r.code !== 0) throw new Stop(root + " is not a git repository, so there is nowhere safe to save the change.");
  return r.out;
}
/* Checks, before anything is changed, that the change can go on its own new branch: not main, the files have no
   unsaved edits, and the branch does not exist yet (or is the one we are on, to carry on after a stop). */
export function checkBranch(root, branch, files) {
  if (!/^[\w./-]+$/.test(branch) || PROTECTED.test(branch)) throw new Stop("Refusing to use the branch \"" + branch + "\": changes go on their own branch (switch-on/...), never on main.");
  const cur = currentBranch(root);
  if (cur === branch) return { resume: true, from: cur };
  if (git(root, ["rev-parse", "--verify", "--quiet", "refs/heads/" + branch]).code === 0)
    throw new Stop("The branch " + branch + " already exists. If it is from an earlier try you no longer want, delete it with: git branch -D " + branch);
  const dirty = git(root, ["status", "--porcelain", "--", ...files]).out;
  if (dirty) throw new Stop("These files have changes that are not saved in git yet:\n" + dirty + "\nSave (commit) or undo them first, so this change stays separate.");
  return { resume: false, from: cur };
}
export function makeBranch(root, branch, files) {
  const c = checkBranch(root, branch, files);
  if (!c.resume) {
    const r = git(root, ["switch", "-c", branch]);
    if (r.code !== 0) throw new Stop("Could not create the branch " + branch + ": " + r.err);
  }
  return c;
}
/* Commits only the named files, and never on main or master. Returns the short commit id, or "" if nothing changed. */
export function commitFiles(root, files, message) {
  const cur = currentBranch(root);
  if (PROTECTED.test(cur)) throw new Stop("Refusing to commit on " + cur + ". Changes go on their own switch-on/... branch.");
  git(root, ["add", "--", ...files]);
  if (!git(root, ["diff", "--cached", "--name-only", "--", ...files]).out) return "";
  const r = git(root, ["commit", "-q", "-m", message, "--", ...files]);
  if (r.code !== 0) throw new Stop("git could not save the change: " + (r.err || r.out) + (/user\.(email|name)/.test(r.err) ? "\nTell git who you are first: git config --global user.name \"Your Name\" and git config --global user.email you@your-domain" : ""));
  return git(root, ["rev-parse", "--short", "HEAD"]).out;
}

/* ---------- Command-line helpers ---------- */

export function interactive(opts) {
  return !!(process.stdin.isTTY && process.stdout.isTTY && !opts.yes && !process.env.CI);
}
/* Asks one question on the terminal. hidden: typed characters show as * (for a database address with a password). */
export function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let muted = false;
    rl._writeToOutput = (s) => { rl.output.write(muted && !/^\r?\n$/.test(s) ? "*".repeat(s.length) : s); };
    rl.question(question, (a) => { rl.close(); resolve(String(a || "").trim()); });
    muted = hidden;
  });
}
export async function confirm(question, opts, dflt = false) {
  if (!interactive(opts)) return dflt;
  const a = (await ask(question + (dflt ? " [Y/n] " : " [y/N] "))).toLowerCase();
  return a ? a.startsWith("y") : dflt;
}
/* Runs a command and returns { code, out, err }. inherit: the owner types into it directly (wrangler login, secret
   put), and nothing it shows passes through this script. */
export function run(cmd, args, { cwd, env, inherit = false, timeout } = {}) {
  const r = spawnSync(cmd, args, { cwd, env: Object.assign({}, process.env, env || {}), encoding: "utf8", stdio: inherit ? "inherit" : "pipe", timeout });
  if (r.error && r.error.code === "ENOENT") return { code: 127, out: "", err: cmd + ": not found", missing: true };
  return { code: r.status == null ? 1 : r.status, out: r.stdout || "", err: r.stderr || "" };
}
export function hasCommand(cmd) {
  const r = run(cmd, ["--version"], { timeout: 5000 });
  return !r.missing && r.code === 0 ? (r.out || r.err).trim().split("\n")[0] : "";
}
/* Plain-English "Stopped" exit for scripts. */
export function main(fn) {
  fn().then((code) => process.exit(code || 0), (e) => {
    if (e instanceof Stop) { console.error("\nStopped: " + e.message); process.exit(1); }
    console.error(e && e.stack || e); process.exit(1);
  });
}

/* ---------- The outside services ---------- */

/* needs: flags that cannot work without the service (on with the service missing is a failure).
   uses: flags that use it when it is there. setup: the one command that sets it up. */
export const SERVICES = [
  { id: "supabase", name: "Supabase (accounts, database)", setup: "npm run setup:supabase",
    needs: ["payments", "partnerPortal", "meetups", "emails", "liveHouseholds", "analytics", "serverMarking", "backers", "pilot",
      "directory", "offlineHouseholds", "referrals", "partners2", "expertQA", "videoHub", "research", "councilPortal"], uses: ["launchKit", "companion", "checkins"] },
  { id: "ask", name: "AI helper Worker", key: "askUrl", setup: "npm run setup:worker -- ask", needs: [], uses: ["aiConsent"] },
  { id: "email", name: "Email Worker", key: "emailUrl", setup: "npm run setup:worker -- email", needs: ["emails", "reviewerDemo"], uses: ["lifecycle", "directory", "launchKit"] },
  { id: "payments", name: "Payments Worker", key: "paymentsUrl", setup: "npm run setup:worker -- payments", needs: ["payments", "priceTest"], uses: ["referrals"] },
  { id: "push", name: "Push Worker", key: "pushUrl", setup: "npm run setup:worker -- push", needs: [], uses: ["liveHouseholds", "nativePush"] },
  { id: "insurer", name: "Insurer Worker", key: "insurerUrl", setup: "npm run setup:worker -- insurer", needs: ["insurer"], uses: [] },
  { id: "reports", name: "CSP reports Worker", key: "cspReportUrl", setup: "npm run setup:worker -- reports", needs: ["cspReports"], uses: [] },
  { id: "pages", name: "Cloudflare Pages (website)", setup: "docs/hosting-cloudflare.md, steps 1 to 6", needs: [], uses: ["appLinks"] },
  { id: "posthog", name: "PostHog (analytics)", setup: "put the project key in www/config.js posthogKey (docs/analytics.md)", needs: [], uses: [] },
  { id: "sentry", name: "Sentry (error reports)", setup: "put the DSN in www/config.js sentryDsn", needs: [], uses: [] },
  { id: "turnstile", name: "Turnstile (spam check)", setup: "put the site key in www/config.js turnstileSiteKey and the secret in the email Worker (TURNSTILE_SECRET)", needs: [], uses: [] }
];
export const STATE_TEXT = { off: "Not set up", unreachable: "Set up, can't reach", problem: "Reachable, NOT healthy", healthy: "Healthy" };

const str = (v) => (typeof v === "string" ? v.trim() : "");
const isLocal = (u) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
export function webUrl(raw) {
  try { const u = new URL(str(raw)); return u.protocol === "https:" || (u.protocol === "http:" && isLocal(u)) ? u : null; } catch (e) { return null; }
}

/* GET or POST with a short timeout. { reached, status, json, headers, error } */
export async function request(url, { method = "GET", headers = {}, body, timeout = 4000 } = {}) {
  try {
    const r = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeout), redirect: "follow" });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
    return { reached: true, status: r.status, json, headers: r.headers };
  } catch (e) {
    return { reached: false, status: 0, json: null, error: e && e.name === "TimeoutError" ? "no answer within " + timeout + " ms" : (e && e.cause && e.cause.code) || (e && e.message) || "error" };
  }
}

/* The Supabase project's own health: the auth service answers, and the database has the app's tables (verify_certificate,
   from 0001, answers { valid: false } for a made-up code; it reads nothing and changes nothing). */
export async function checkSupabase(url, key, timeout = 4000) {
  const u = webUrl(url);
  if (!u) return { state: "problem", detail: "supabaseUrl is not a web address (it should look like https://abcdefghijklmnopqrst.supabase.co)." };
  const base = u.href.replace(/\/+$/, "");
  const headers = { apikey: key };
  if (/^eyJ/.test(key)) headers.Authorization = "Bearer " + key;
  const h = await request(base + "/auth/v1/health", { headers, timeout });
  if (!h.reached) return { state: "unreachable", detail: "No answer from " + base + " (" + h.error + ")." };
  if (h.status === 401 || h.status === 403) return { state: "problem", detail: "Supabase refused the key in supabaseAnonKey (HTTP " + h.status + "). Copy the anon / publishable key again." };
  if (h.status !== 200) return { state: "problem", detail: "Supabase's health check answered HTTP " + h.status + "." };
  const d = await request(base + "/rest/v1/rpc/verify_certificate", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, headers), body: JSON.stringify({ code: "GOLIVE-CHECK" }), timeout });
  if (!d.reached) return { state: "unreachable", detail: "The database did not answer (" + d.error + ")." };
  if (d.status === 404) return { state: "problem", detail: "Reachable, but the app's tables are missing: the migrations have not been run." };
  if (d.status !== 200) return { state: "problem", detail: "The database answered HTTP " + d.status + "." };
  return { state: "healthy", detail: "Sign-in service and database answer; the tables are there." };
}

/* The /health address for a Worker address from config.js (as the admin console's healthUrl in js/admin/ops-lib.js):
   askUrl may be the Worker's /ask route; the others are the Worker's base address. "" if not a web address. */
export function healthUrl(raw) {
  const u = webUrl(raw);
  if (!u) return "";
  u.pathname = u.pathname.replace(/\/ask\/?$/, "/").replace(/\/+$/, "") + "/health";
  u.search = ""; u.hash = "";
  return u.href;
}

/* A Worker's GET /health. */
export async function checkWorker(id, raw, timeout = 4000) {
  let addr = str(raw);
  if (id === "reports") addr = addr.replace(/\/csp\/?$/, "/");
  const h = healthUrl(addr);
  if (!h) return { state: "problem", detail: "The address is not a web address starting https://." };
  const r = await request(h, { timeout });
  if (!r.reached) return { state: "unreachable", detail: "No answer from " + h + " (" + r.error + ")." };
  if (r.status !== 200 || !r.json || r.json.ok !== true) return { state: "problem", detail: h + " answered HTTP " + r.status + (r.json ? "" : ", not the Worker's health answer") + "." };
  const j = r.json, notes = [];
  if (j.version) notes.push("version " + j.version);
  if ("sending" in j) notes.push("sending " + (j.sending === true ? "on" : j.sending === false ? "off" : j.sending));
  if (j.provider) notes.push("provider " + j.provider);
  if ("leads" in j) notes.push("leads " + (j.leads ? "on" : "off"));
  if ("reports" in j) notes.push("reports " + j.reports);
  if (j.helper) notes.push("helper " + j.helper + (j.today_pct != null ? ", " + j.today_pct + "% of today's cap" : ""));
  if (j.configured === false) return { state: "problem", detail: "Reachable, but its secret keys are not all set (configured: false). " + notes.join(", ") };
  return { state: "healthy", detail: "Answers /health" + (notes.length ? ": " + notes.join(", ") : "") + "." };
}

/* The email Worker's address: emailUrl, or the origin of one of its routes (waitlistUrl, reviewUrl, directoryApplyUrl). */
function emailAddress(cfg) {
  if (str(cfg.emailUrl)) return str(cfg.emailUrl);
  for (const k of ["waitlistUrl", "reviewUrl", "directoryApplyUrl"]) { const u = webUrl(cfg[k]); if (u) return u.origin + "/"; }
  return "";
}

/* One service's row: { id, name, state, configured, switchedOn, address, keyShown, flags: [{ name, on, needed }], detail, next } */
export async function checkService(s, cfg, { timeout = 4000 } = {}) {
  const flags = cfg.flags || {};
  const fl = s.needs.map((n) => ({ name: n, on: flags[n] === true, needed: true })).concat(s.uses.map((n) => ({ name: n, on: flags[n] === true, needed: false })));
  const row = { id: s.id, name: s.name, state: "off", configured: false, address: "", keyShown: "", flags: fl, detail: "", next: "" };
  const needOn = fl.filter((f) => f.needed && f.on).map((f) => f.name);
  if (s.id === "supabase") {
    const url = str(cfg.supabaseUrl), key = str(cfg.supabaseAnonKey);
    row.configured = !!(url || key); row.address = url; row.keyShown = key ? mask(key) : "";
    const kind = secretKind(key);
    if (kind) { row.state = "problem"; row.detail = "supabaseAnonKey holds " + kind + ". It is public in config.js: remove it, then roll (replace) that key in the Supabase dashboard now."; }
    else if (row.configured && !(url && key)) { row.state = "problem"; row.detail = "Only half set up: both supabaseUrl and supabaseAnonKey are needed."; }
    else if (row.configured) Object.assign(row, await checkSupabase(url, key, timeout));
  } else if (["ask", "email", "payments", "push", "insurer", "reports"].includes(s.id)) {
    const addr = s.id === "email" ? emailAddress(cfg) : str(cfg[s.key]);
    row.configured = !!addr; row.address = addr;
    if (addr) Object.assign(row, await checkWorker(s.id, addr, timeout));
    if (s.id === "push" && str(cfg.vapidPublicKey)) row.keyShown = "VAPID " + mask(cfg.vapidPublicKey);
    if (s.id === "payments") {
      const bad = ["revenuecatIosKey", "revenuecatAndroidKey"].map((k) => [k, secretKind(cfg[k])]).find((x) => x[1]);
      if (bad) { row.state = "problem"; row.detail = bad[0] + " holds " + bad[1] + ": only RevenueCat's public app keys (appl_... / goog_...) belong in config.js. Roll that key now."; }
    }
  } else if (s.id === "pages") {
    const u = webUrl(cfg.siteUrl);
    row.address = str(cfg.siteUrl);
    if (!u) { row.state = "problem"; row.configured = true; row.detail = "siteUrl is not a web address."; }
    else if (/\.github\.io$/i.test(u.hostname)) {
      row.detail = "The site is still on GitHub Pages" + (process.env.CLOUDFLARE_PAGES_PROJECT ? " (CLOUDFLARE_PAGES_PROJECT is set: move siteUrl once the new address works)" : "") + ".";
    } else {
      row.configured = true;
      const r = await request(new URL("config.js", u).href, { timeout });
      if (!r.reached) Object.assign(row, { state: "unreachable", detail: "No answer from " + u.href + " (" + r.error + ")." });
      else if (r.status !== 200) Object.assign(row, { state: "problem", detail: u.href + "config.js answered HTTP " + r.status + "." });
      /* GitHub Pages at the product's own domain (npm run launch, docs/launch.md): healthy, with its own caching. */
      else if (/^github\.com$/i.test(r.headers.get("server") || "")) Object.assign(row, { state: "healthy", detail: "The site answers from GitHub Pages at its own domain. GitHub caches files for up to 10 minutes, so a deploy can take that long to show; deploy/cloudflare/_headers applies only on Cloudflare Pages." });
      else if (!/no-cache/.test(r.headers.get("cache-control") || "")) Object.assign(row, { state: "problem", detail: "The site answers, but config.js is not sent with Cache-Control: no-cache, so deploy/cloudflare/_headers is not in use." });
      else Object.assign(row, { state: "healthy", detail: "The site answers, with the cache rules from deploy/cloudflare/_headers." });
    }
  } else if (s.id === "posthog") {
    const key = str(cfg.posthogKey), host = str(cfg.posthogHost);
    row.configured = !!key; row.keyShown = key ? mask(key) : ""; row.address = key ? host : "";
    if (key) {
      const u = webUrl(host);
      if (!/^phc_/.test(key)) Object.assign(row, { state: "problem", detail: "posthogKey should be the project key, starting phc_." });
      else if (!u) Object.assign(row, { state: "problem", detail: "posthogHost is not a web address." });
      else {
        const r = await request(u.href, { timeout });
        if (!r.reached) Object.assign(row, { state: "unreachable", detail: "No answer from " + u.href + " (" + r.error + ")." });
        else if (r.status >= 500) Object.assign(row, { state: "problem", detail: u.href + " answered HTTP " + r.status + "." });
        else Object.assign(row, { state: "healthy", detail: "Reachable" + (/eu\./.test(u.hostname) || isLocal(u) ? " (EU host)" : "; NOTE: not the EU host docs/analytics.md asks for") + ". Events go only from people who agreed." });
      }
    }
  } else if (s.id === "sentry") {
    const dsn = str(cfg.sentryDsn);
    row.configured = !!dsn;
    if (dsn) {
      const m = /^(https?):\/\/([^@/]+)@([^/]+)\/(\d+)$/.exec(dsn);
      row.keyShown = m ? mask(m[2]) : mask(dsn); row.address = m ? m[1] + "://" + m[3] + "/" : "";
      if (!m) Object.assign(row, { state: "problem", detail: "sentryDsn does not look like a Sentry DSN (https://<key>@<host>/<project number>)." });
      else {
        const u = webUrl(row.address);
        if (!u) Object.assign(row, { state: "problem", detail: "The DSN's host is not https." });
        else {
          const r = await request(u.href, { timeout });
          if (!r.reached) Object.assign(row, { state: "unreachable", detail: "No answer from " + u.href + " (" + r.error + ")." });
          else Object.assign(row, { state: r.status >= 500 ? "problem" : "healthy", detail: r.status >= 500 ? "Answered HTTP " + r.status + "." : "Reachable." });
        }
      }
    }
  } else if (s.id === "turnstile") {
    const key = str(cfg.turnstileSiteKey);
    row.configured = !!key; row.keyShown = key ? mask(key) : "";
    if (key) {
      const server = ["waitlistUrl", "concernUrl", "directoryApplyUrl"].filter((k) => str(cfg[k]));
      if (!/^[0-3]x[\w-]{10,}$/.test(key)) Object.assign(row, { state: "problem", detail: "turnstileSiteKey does not look like a Turnstile site key (0x...)." });
      else if (!server.length) Object.assign(row, { state: "problem", detail: "No server address checks the token (waitlistUrl, concernUrl or directoryApplyUrl), so Turnstile never shows." });
      else Object.assign(row, { state: "healthy", detail: "Site key set; checked by " + server.join(", ") + ". The secret half can only be proved by sending join.html's form once." });
    }
  }
  row.switchedOn = row.configured || needOn.length > 0;
  if (!row.configured && needOn.length) { row.state = "problem"; row.detail = "Not set up, but " + needOn.join(", ") + " " + (needOn.length > 1 ? "are" : "is") + " switched on and need" + (needOn.length > 1 ? "" : "s") + " it."; }
  row.next = nextStep(s, row, needOn);
  return row;
}

function nextStep(s, row, needOn) {
  if (row.state === "healthy") return "";
  if (row.state === "off") return "When you have the account: " + s.setup + " (docs/switch-on.md).";
  if (!row.configured && needOn.length) return "Either set it up (" + s.setup + ") or switch " + needOn.join(" and ") + " off again in www/config.js.";
  if (row.state === "unreachable") return "Check the address in www/config.js (" + (s.key || s.id) + ") and your internet connection; if it is right, the service may be down" + (s.key ? ": run " + s.setup + " again to redeploy." : ".");
  if (s.id === "supabase" && /migrations/.test(row.detail)) return "Run npm run setup:supabase to add the tables.";
  if (/configured: false/.test(row.detail)) return "Set its secret keys: " + s.setup + " (it asks for each one through wrangler).";
  return "Fix this: " + row.detail.split(". ")[0] + ". Then run npm run golive:check again.";
}

export async function checkAll(cfg, opts = {}) {
  return Promise.all(SERVICES.map((s) => checkService(s, cfg, opts)));
}

/* The overall result: ok only if everything switched on is healthy. */
export function verdict(rows) {
  const bad = rows.filter((r) => r.switchedOn && r.state !== "healthy");
  return { ok: bad.length === 0, bad };
}

const pad = (s, n) => (s.length >= n ? s : s + " ".repeat(n - s.length));
function flagText(r) {
  const on = r.flags.filter((f) => f.on).map((f) => f.name), off = r.flags.length - on.length;
  if (!r.flags.length) return "-";
  if (!on.length) return off === 1 ? r.flags[0].name + " (off)" : "all " + off + " off";
  return on.join(", ") + " ON" + (off ? "; " + off + " other" + (off > 1 ? "s" : "") + " off" : "");
}
/* The table and the Next step lines, as text. */
export function report(rows, { title = "" } = {}) {
  const lines = [];
  if (title) lines.push(title, "");
  const W = [32, 24];
  lines.push(pad("Service", W[0]) + pad("Status", W[1]) + "Flags that depend on it");
  lines.push(pad("-------", W[0]) + pad("------", W[1]) + "-----------------------");
  for (const r of rows) lines.push(pad(r.name, W[0]) + pad((r.switchedOn && r.state !== "healthy" ? "! " : "") + STATE_TEXT[r.state], W[1]) + flagText(r));
  lines.push("");
  for (const r of rows.filter((x) => x.configured || x.detail)) {
    lines.push(r.name + ": " + (r.detail || STATE_TEXT[r.state]));
    if (r.address) lines.push("    address: " + r.address);
    if (r.keyShown) lines.push("    key: " + r.keyShown);
  }
  const { ok, bad } = verdict(rows);
  lines.push("");
  for (const r of bad) lines.push("Next step: " + r.name + ": " + r.next);
  const later = rows.filter((r) => !r.switchedOn && r.state === "off");
  if (later.length) lines.push("Not set up yet (fine until you need them): " + later.map((r) => r.name).join(", ") + ". Guide: docs/switch-on.md.");
  lines.push("");
  lines.push(ok ? "PASS: everything that is switched on is healthy." : "FAIL: " + bad.length + " thing" + (bad.length > 1 ? "s" : "") + " switched on " + (bad.length > 1 ? "are" : "is") + " not healthy (see Next step above).");
  return lines.join("\n");
}

/* ---------- wrangler.toml ---------- */

/* [vars] NAME = "value" pairs, and [[kv_namespaces]] bindings with their ids. */
export function readToml(src) {
  const vars = {}, kv = [];
  let section = "";
  let cur = null;
  for (const line of src.split("\n")) {
    const t = line.trim();
    const sec = /^\[\[?([\w.]+)\]\]?$/.exec(t);
    if (sec) { section = sec[1]; cur = section === "kv_namespaces" ? {} : null; if (cur) kv.push(cur); continue; }
    const m = /^([A-Za-z_][\w]*)\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(t);
    if (!m) continue;
    if (section === "vars") vars[m[1]] = m[2];
    else if (cur) cur[m[1]] = m[2];
  }
  return { vars, kv };
}
/* wrangler.toml text with [vars] values (and kv ids) changed, comments kept. Refuses secrets: [vars] are not secret. */
export function setTomlVar(src, name, value) {
  const kind = secretKind(value);
  if (kind) throw new Stop(name + " looks like " + kind + ". wrangler.toml is not secret: secrets go in with wrangler secret put.");
  const rx = new RegExp("^(" + name + "\\s*=\\s*)\"(?:[^\"\\\\]|\\\\.)*\"", "m");
  if (!rx.test(src)) throw new Stop("Could not find " + name + " in wrangler.toml.");
  return src.replace(rx, (m, a) => a + JSON.stringify(value));
}
export function setKvId(src, binding, id) {
  const rx = new RegExp("(\\[\\[kv_namespaces\\]\\]\\s*\\nbinding\\s*=\\s*\"" + binding + "\"\\s*\\nid\\s*=\\s*)\"[^\"]*\"");
  if (!rx.test(src)) throw new Stop("Could not find the KV namespace " + binding + " in wrangler.toml.");
  return src.replace(rx, (m, a) => a + JSON.stringify(id));
}
