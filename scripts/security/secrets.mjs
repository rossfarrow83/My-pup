#!/usr/bin/env node
/* Secret scan: looks for keys and tokens committed to the repository, with high-signal patterns only (each one is a
   key format a provider documents, so a match is almost always real). Run by .github/workflows/security.yml.

     node scripts/security/secrets.mjs              every file git tracks, as it is now
     node scripts/security/secrets.mjs --history    also every line ever added in the history (needs a full clone)
     node scripts/security/secrets.mjs --dir www    the files in a folder, tracked or not (tests/security-smoke.js)

   Nothing found prints a count and exits 0. A match prints the file, line, kind of key and a fingerprint (the first
   12 hex characters of the SHA-256 of the match), never the value itself, and exits 1.

   If it finds a real key (docs/security-review.md, "If a secret is committed"): treat it as leaked even if the
   commit is not pushed or is deleted. Revoke and replace it with the provider first, then remove it from the code
   (a Worker secret or a GitHub Actions secret instead), then check the provider's logs for use. Rewriting history
   does not un-leak a key in a public repository.

   A false positive (a documented example, a test value built to look like a key) goes in
   security/secret-scan-allowlist.json as { "fingerprint": "...", "path": "...", "reason": "..." }. */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/* Key formats. The public keys the app is meant to ship (the Supabase anon key, PostHog's phc_ project key,
   RevenueCat's appl_/goog_ SDK keys, the Turnstile site key, the VAPID public key) are deliberately not here. */
export const PATTERNS = [
  /* The header with key material after it (a real line break, or "\n" inside a JSON or code string): code that only
     builds or strips the header around a key made at run time (worker/push tests) does not match. */
  ["private key", /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----(?:\s|\\n|\\r)*[A-Za-z0-9+/=]{40}/],
  ["AWS access key id", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/],
  ["Anthropic API key", /\bsk-ant-(?:api|admin)\d{2}-[A-Za-z0-9_-]{40,}/],
  ["OpenAI API key", /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}T3BlbkFJ[A-Za-z0-9_-]{20,}/],
  ["Stripe secret or restricted key", /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{24,}\b/],
  ["webhook signing secret (Stripe, Svix/Resend)", /\bwhsec_[A-Za-z0-9+/=]{24,}/],
  ["Supabase secret key", /\bsb_secret_[A-Za-z0-9_-]{20,}/],
  ["Resend API key", /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}\b/],
  ["Slack token", /\bxox[abposr]-[0-9A-Za-z-]{10,}/],
  ["Slack webhook", /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{20,}/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["npm token", /\bnpm_[A-Za-z0-9]{36}\b/],
  ["Sentry auth token", /\b(?:sntrys|sntryu)_[A-Za-z0-9+/=_-]{40,}/],
  ["PostHog personal API key", /\bphx_[A-Za-z0-9]{30,}\b/],
  ["Cloudflare API token in a header", /Authorization:\s*Bearer\s+[A-Za-z0-9_-]{40}\b/],
];

/* A Supabase (or any) JWT whose payload says role service_role: the key that bypasses row-level security. The anon
   key is the same shape with role anon, which is public by design. */
const JWT = /\beyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{20,}/g;
function serviceRoleJwt(text) {
  const out = [];
  for (const m of text.matchAll(JWT)) {
    try { const p = JSON.parse(Buffer.from(m[1], "base64url").toString("utf8")); if (p && p.role === "service_role") out.push(m[0]); } catch { /* not JSON */ }
  }
  return out;
}

/* Files that should never be committed, whatever is inside. */
export const FILE_NAMES = [
  ["environment file", /(^|\/)\.env(\.[A-Za-z0-9_-]+)?$/, /\.env\.(example|sample|template)$/],
  ["Apple key or certificate", /\.(p8|p12|pfx|mobileprovision|cer)$/i],
  ["Android keystore", /\.(jks|keystore)$/i],
  ["Wrangler secrets file", /(^|\/)\.dev\.vars$/],
];

export const fingerprint = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 12);

/* Findings in one text: [{ kind, line, fingerprint }]. */
export function scanText(text) {
  const found = [];
  const lineOf = (idx) => text.slice(0, idx).split("\n").length;
  for (const [kind, rx] of PATTERNS) {
    const g = new RegExp(rx.source, rx.flags.includes("g") ? rx.flags : rx.flags + "g");
    for (const m of text.matchAll(g)) found.push({ kind, line: lineOf(m.index), fingerprint: fingerprint(m[0]) });
  }
  for (const t of serviceRoleJwt(text)) found.push({ kind: "Supabase service role key (JWT)", line: lineOf(text.indexOf(t)), fingerprint: fingerprint(t) });
  return found;
}

export function scanName(file) {
  for (const [kind, rx, except] of FILE_NAMES) if (rx.test(file) && !(except && except.test(file))) return { kind, line: 0, fingerprint: "file" };
  return null;
}

const BINARY = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|mp3|mp4|m4a|webm|ogg|pdf|zip|gz|jar|aar)$/i;
export function scanFiles(files, read, allow) {
  const out = [];
  for (const f of files) {
    const byName = scanName(f);
    if (byName) out.push(Object.assign({ file: f }, byName));
    if (BINARY.test(f)) continue;
    let text; try { text = read(f); } catch { continue; }
    if (text == null || text.includes("\u0000")) continue;
    for (const x of scanText(text)) out.push(Object.assign({ file: f }, x));
  }
  return out.filter((x) => !isAllowed(x, allow));
}

export function isAllowed(x, allow) {
  return (allow || []).some((a) => a.fingerprint === x.fingerprint && (!a.path || a.path === x.file || (x.file || "").startsWith(a.path + "@")));
}

/* Every line added in the history, scanned once per commit and file ("file@commit"). */
function scanHistory(allow) {
  const log = execFileSync("git", ["log", "--all", "-p", "-U0", "--no-color", "--no-ext-diff", "--format=commit %H"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 });
  const out = [];
  let commit = "", file = "", added = [];
  const flush = () => { if (file && added.length) for (const x of scanText(added.join("\n"))) out.push(Object.assign({ file: file + "@" + commit.slice(0, 10) }, x, { line: 0 })); added = []; };
  for (const l of log.split("\n")) {
    if (l.startsWith("commit ")) { flush(); commit = l.slice(7); file = ""; }
    else if (l.startsWith("+++ ")) { flush(); file = l.startsWith("+++ b/") ? l.slice(6) : ""; if (file) { const n = scanName(file); if (n) out.push(Object.assign({ file: file + "@" + commit.slice(0, 10) }, n)); } }
    else if (l.startsWith("+") && file) added.push(l.slice(1));
  }
  flush();
  return out.filter((x) => !isAllowed(x, allow));
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(path.relative(ROOT, p).split(path.sep).join("/"));
  }
  return out;
}

export function loadAllow() {
  const f = path.join(ROOT, "security", "secret-scan-allowlist.json");
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).allow || [] : [];
}

function main() {
  const allow = loadAllow();
  const dirArg = process.argv.indexOf("--dir");
  const files = dirArg > 0 ? walk(path.resolve(ROOT, process.argv[dirArg + 1])) : execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
  const found = scanFiles(files, (f) => fs.readFileSync(path.join(ROOT, f), "utf8"), allow);
  let history = [];
  if (process.argv.includes("--history")) history = scanHistory(allow).filter((h) => !found.some((f) => f.fingerprint === h.fingerprint));
  const all = found.concat(history);
  for (const x of all) console.log(`FOUND ${x.kind} in ${x.file}${x.line ? ":" + x.line : ""} (fingerprint ${x.fingerprint})`);
  const where = dirArg > 0 ? `${files.length} files in ${process.argv[dirArg + 1]}` : `${files.length} tracked files${process.argv.includes("--history") ? " and every line added in the history" : ""}`;
  if (all.length) {
    console.log(`\n${all.length} possible secret(s) in ${where}. If real: revoke and replace the key with its provider first, then remove it ` +
      "(docs/security-review.md, \"If a secret is committed\"). If not: add its fingerprint to security/secret-scan-allowlist.json with a reason.");
    process.exit(1);
  }
  console.log(`Secret scan: nothing found in ${where}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
