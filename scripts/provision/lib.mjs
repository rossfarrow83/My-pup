/* Shared code for the provisioning scripts (npm run provision:*, docs/provision.md): one HTTPS client per service, the
   list of secrets seen in this run (so they are never printed), a careful SQL splitter (for the migrations), a reader
   for the parts of a Worker's wrangler.toml we deploy, and the plain-English output. Plain Node 22, no packages.
   Nothing here writes a secret to a file or prints one. */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { BASE, TOKEN_ENV } from "./endpoints.mjs";
import { Stop, readToml, git } from "../golive/lib.mjs";
import { slugify } from "../rebrand.mjs";

export { Stop };
export const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/* What the launch uses that is not the product's name. The name, its slug and the domain come from www/brand.json
   (launchBrand below), so a rebrand (npm run rebrand, docs/rebrand.md) changes them in one place. */
export const GITHUB_USER = "rossfarrow83";
export const GITHUB_PAGES_URL = "https://" + GITHUB_USER + ".github.io/My-pup/";
export const REGION = "eu-west-2";

/* ---------- the brand and the domain: one place, www/brand.json ---------- */

const DOMAIN_RX = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
/* Names kept for examples and tests (RFC 2606 and 6761): never a real launch. */
const RESERVED_RX = /(^|\.)(example|test|invalid|localhost)$|(^|\.)example\.(com|net|org)$/;
const hostOf = (url) => { try { return new URL(String(url)).hostname.toLowerCase(); } catch (e) { return ""; } };
/* The domains that only redirect to the site: the same name under .co.uk and .uk (each used only if it is in the
   Cloudflare account). */
export function redirectDomains(domain) {
  const base = domain.replace(/\.(co|org|me|ltd|plc)\.uk$|\.[a-z]+$/, "");
  return [base + ".co.uk", base + ".uk"].filter((d) => d !== domain);
}
/* launchBrand(root, opts, deps) -> { name, slug, domain, site, redirectDomains, projectName }.
   name: brand.json name. slug: brand.json slug, or made from the name as npm run rebrand makes it. domain: --domain,
   or brand.json domain, or the host of brand.json siteUrl once that is the product's own domain (npm run rebrand
   -- --domain sets it); a GitHub Pages address is not one, so until then --domain is needed. Real runs refuse the
   example domains (the docs' placeholder) unless deps.allowReservedDomain (tests). */
export function launchBrand(root, opts = {}, deps = {}) {
  let brand;
  try { brand = JSON.parse(readText(root, "www/brand.json")); } catch (e) { if (e instanceof Stop) throw e; throw new Stop("www/brand.json is not valid JSON: " + e.message); }
  const name = String(brand.name || "").trim();
  if (!name) throw new Stop("www/brand.json has no name.");
  const slug = String(brand.slug || slugify(name));
  const site = hostOf(brand.siteUrl);
  const fromBrand = String(brand.domain || "").trim().toLowerCase() || (site && !/(^|\.)github\.io$/.test(site) ? site : "");
  const given = String(opts.domain || "").trim().toLowerCase();
  const domain = given || fromBrand;
  if (!domain) throw new Stop("Which domain? www/brand.json's site is still the GitHub Pages address (" + brand.siteUrl + "), so give the domain you bought: --domain <your domain> (no https://). Once npm run rebrand -- ... --domain <your domain> has put it in www/brand.json, it is not needed. Nothing was contacted or changed.");
  if (/^[a-z]+:\/\//.test(domain) || domain.includes("/") || !DOMAIN_RX.test(domain)) throw new Stop("--domain \"" + domain + "\" is not a domain name: give it like the one you bought, without https:// or a path. Nothing was contacted or changed.");
  if (/(^|\.)github\.io$/.test(domain)) throw new Stop("--domain: a github.io address is not the product's own domain. Nothing was contacted or changed.");
  if (given && fromBrand && given !== fromBrand) throw new Stop("--domain " + given + " is not the domain in www/brand.json (" + fromBrand + "). Use that one, or rebrand first (npm run rebrand -- ... --domain " + given + "). Nothing was contacted or changed.");
  if (!opts.dry && RESERVED_RX.test(domain) && !deps.allowReservedDomain) throw new Stop(domain + " is an example domain (the placeholder in the docs), not yours: give the domain you bought with --domain. Nothing was contacted or changed.");
  return { name, slug, domain, site: "https://" + domain, redirectDomains: redirectDomains(domain), projectName: slug };
}
/* A sender address given as just the part before the @ ("hello") is at the domain; "hello" as --email-from also
   gets the product's name in front ("Name <hello@domain>"). Full addresses are kept as given. */
export function senderAddress(v, L) { const s = String(v || "").trim(); return !s || s.includes("@") ? s : s + "@" + L.domain; }
export function senderFrom(v, L) { const s = String(v || "").trim(); return !s || /[@<]/.test(s) ? s : L.name + " <" + s + "@" + L.domain + ">"; }

/* ---------- secrets: remembered for this run only, so output can never show them ---------- */

const SECRET_PATTERNS = [/\bsk_(live|test)_[A-Za-z0-9]+/g, /\brk_(live|test)_[A-Za-z0-9]+/g, /\bwhsec_[A-Za-z0-9+/=]+/g, /\bre_[A-Za-z0-9_]{12,}/g,
  /\bsb_secret_[A-Za-z0-9_-]+/g, /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/g];
export class Secrets {
  constructor() { this.values = new Set(); }
  add(v) { const s = String(v || ""); if (s.length >= 6) this.values.add(s); return v; }
  redact(text) {
    let s = String(text);
    for (const v of this.values) s = s.split(v).join("[secret]");
    for (const re of SECRET_PATTERNS) s = s.replace(re, "[secret]");
    return s;
  }
}
/* A strong random value made here (a database password, the unsubscribe secret). */
export function randomSecret(bytes = 32) { return crypto.randomBytes(bytes).toString("base64url"); }

/* ---------- output ---------- */

/* say() prints one line with every known secret removed; tests pass their own to read the lines. */
export function makeOut(secrets, write = (s) => process.stdout.write(s + "\n")) {
  const out = (s = "") => write(secrets.redact(s));
  out.step = (s) => out("\n== " + s);
  out.ok = (s) => out("  ok      " + s);
  out.made = (s) => out("  made    " + s);
  out.change = (s) => out("  changed " + s);
  out.skip = (s) => out("  skip    " + s);
  out.warn = (s) => out("  WARNING " + s);
  out.todo = (s) => out("  YOU     " + s);
  out.plan = (s) => out("  would   " + s);
  return out;
}

/* ---------- the HTTPS client ---------- */

export class ApiError extends Error {
  constructor(service, method, p, status, detail) {
    super(service + " said no to " + method + " " + p + (status ? " (HTTP " + status + ")" : "") + ": " + detail);
    this.service = service; this.status = status; this.detail = detail;
  }
}
/* A short, safe description of an error body (never the whole body: it could echo something sensitive). */
function describe(data, text) {
  const msgs = [];
  if (data && typeof data === "object") {
    if (Array.isArray(data.errors)) for (const e of data.errors) msgs.push((e.code ? e.code + " " : "") + (e.message || ""));
    if (data.error && typeof data.error === "object") msgs.push(data.error.message || data.error.type || "");
    if (typeof data.error === "string") msgs.push(data.error);
    if (typeof data.message === "string") msgs.push(data.message);
    if (typeof data.msg === "string") msgs.push(data.msg);
  }
  const s = msgs.filter(Boolean).join("; ") || String(text || "").replace(/\s+/g, " ");
  return s.slice(0, 400) || "no details";
}
const formEncode = (obj, prefix = "", out = []) => {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? prefix + "[" + k + "]" : k;
    if (Array.isArray(v)) v.forEach((x, i) => typeof x === "object" ? formEncode(x, key + "[" + i + "]", out) : out.push(encodeURIComponent(key + "[" + i + "]") + "=" + encodeURIComponent(x)));
    else if (typeof v === "object") formEncode(v, key, out);
    else out.push(encodeURIComponent(key) + "=" + encodeURIComponent(v));
  }
  return out;
};
export const form = (obj) => formEncode(obj).join("&");

/* client("cloudflare", deps) -> { get, post, put, patch, del }. Each returns the parsed body (for Cloudflare its
   "result"). The Authorization header is "Bearer <token from the environment, or 'proxy'>": the network proxy puts
   the real key in. GET, PUT, PATCH and DELETE are tried again after 429 and 5xx answers; POST only after 429 or when
   it carries an idempotency key, so nothing is created twice. */
export function client(service, deps) {
  const { fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), env = process.env, secrets, timeoutMs = 90000 } = deps;
  if (typeof fetch !== "function") throw new Error("client(" + service + ") needs fetch: a dry run must never make one");
  const base = (deps.base && deps.base[service]) || BASE[service];
  const token = String(env[TOKEN_ENV[service]] || "").trim() || "proxy";
  if (secrets && token !== "proxy") secrets.add(token);
  async function request(method, p, { json, body, contentType, query, headers = {}, idempotencyKey, allow = [] } = {}) {
    let url = base + p;
    if (query) {
      const q = typeof query === "string" ? query : new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null)).toString();
      if (q) url += (url.includes("?") ? "&" : "?") + q;
    }
    const h = Object.assign({ Authorization: "Bearer " + token, Accept: "application/json", "User-Agent": "launch-provision-script" }, headers);
    let payload = body;
    if (json !== undefined) { payload = JSON.stringify(json); h["Content-Type"] = "application/json"; }
    else if (contentType) h["Content-Type"] = contentType;
    if (idempotencyKey) h["Idempotency-Key"] = idempotencyKey;
    const retryable = method !== "POST" || !!idempotencyKey;
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetch(url, { method, headers: h, body: payload, signal: AbortSignal.timeout(timeoutMs) });
      } catch (e) {
        if (retryable && attempt < 3) { await sleep(1000 * 2 ** attempt); continue; }
        throw new ApiError(service, method, p, 0, "could not connect (" + (e && e.message || e) + ")");
      }
      if ((res.status === 429 || (res.status >= 500 && retryable)) && attempt < 4) {
        const ra = Number(res.headers && res.headers.get && res.headers.get("retry-after"));
        await sleep(ra > 0 && ra < 120 ? ra * 1000 : 1000 * 2 ** attempt);
        continue;
      }
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
      if (!res.ok && !allow.includes(res.status)) throw new ApiError(service, method, p, res.status, secrets ? secrets.redact(describe(data, text)) : describe(data, text));
      if (!res.ok) return { status: res.status, data };
      if (service === "cloudflare" && data && typeof data === "object" && "success" in data) {
        if (!data.success) throw new ApiError(service, method, p, res.status, describe(data, text));
        return { status: res.status, data: data.result, info: data.result_info };
      }
      return { status: res.status, data };
    }
  }
  const verb = (m) => async (p, o) => (await request(m, p, o)).data;
  return { request, get: verb("GET"), post: verb("POST"), put: verb("PUT"), patch: verb("PATCH"), del: verb("DELETE"), service };
}

/* ---------- SQL: split at top-level semicolons, aware of quotes, comments and $tag$ bodies ---------- */

/* splitSql(text) -> the statements, each with its own trailing semicolon, so statements.join("") === text. */
export function splitSql(sql) {
  const out = [];
  let i = 0, start = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i], d = sql[i + 1];
    if (c === "-" && d === "-") { const e = sql.indexOf("\n", i); i = e < 0 ? n : e + 1; continue; }
    if (c === "/" && d === "*") {
      let depth = 1; i += 2;
      while (i < n && depth) { if (sql[i] === "/" && sql[i + 1] === "*") { depth++; i += 2; } else if (sql[i] === "*" && sql[i + 1] === "/") { depth--; i += 2; } else i++; }
      continue;
    }
    if (c === "'") {
      const escapes = /[eE]/.test(sql[i - 1] || "") && !/[\w$]/.test(sql[i - 2] || "");
      i++;
      while (i < n) {
        if (escapes && sql[i] === "\\") { i += 2; continue; }
        if (sql[i] === "'") { if (sql[i + 1] === "'") { i += 2; continue; } i++; break; }
        i++;
      }
      continue;
    }
    if (c === '"') { i++; while (i < n) { if (sql[i] === '"') { if (sql[i + 1] === '"') { i += 2; continue; } i++; break; } i++; } continue; }
    if (c === "$" && !/[\w$]/.test(sql[i - 1] || "")) {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 64));
      if (m) {
        const end = sql.indexOf(m[0], i + m[0].length);
        if (end < 0) throw new Stop("A $" + (m[1] || "") + "$ quoted body is never closed.");
        i = end + m[0].length; continue;
      }
    }
    if (c === ";") { out.push(sql.slice(start, i + 1)); start = i + 1; }
    i++;
  }
  if (start < n) out.push(sql.slice(start));
  return out;
}
/* The statement without its leading comments and spaces. */
export function bare(stmt) {
  let s = stmt;
  for (;;) {
    const t = s.replace(/^\s+/, "");
    if (t.startsWith("--")) { const e = t.indexOf("\n"); s = e < 0 ? "" : t.slice(e + 1); continue; }
    if (t.startsWith("/*")) { const e = t.indexOf("*/"); s = e < 0 ? "" : t.slice(e + 2); continue; }
    return t;
  }
}
const TX = /^(begin|commit|rollback|abort|end|start\s+transaction|savepoint|release|prepare\s+transaction)\b/i;
const NO_TX = /^(create\s+index\s+concurrently|drop\s+index\s+concurrently|reindex\s+.*concurrently|vacuum|create\s+database|drop\s+database|alter\s+system|create\s+tablespace)\b/i;
/* What in this SQL stops it running as one transaction through the query endpoint: [] when nothing. */
export function transactionProblems(sql) {
  const probs = [];
  for (const st of splitSql(sql)) {
    const b = bare(st).trim();
    if (!b || b === ";") continue;
    if (TX.test(b)) probs.push("its own transaction control (" + b.split(/\s+/)[0].replace(/;$/, "").toUpperCase() + ")");
    else if (NO_TX.test(b)) probs.push("a statement that cannot run inside a transaction (" + b.slice(0, 40).replace(/\s+/g, " ") + "...)");
  }
  return probs;
}
/* word-filter.sql and answer-key.sql wrap themselves in begin; ... commit;. The query endpoint already runs one call as
   one transaction, and an explicit BEGIN there could leave a failed transaction open on a pooled connection, so the
   outer pair is taken out (only that exact shape: the first statement BEGIN, the last COMMIT, none in between). */
export function withoutOuterTransaction(sql) {
  const parts = splitSql(sql);
  const real = parts.map((p, i) => [i, bare(p).trim()]).filter(([, b]) => b && b !== ";");
  const tx = real.filter(([, b]) => TX.test(b));
  if (!tx.length) return sql;
  const [fi, fb] = real[0], [li, lb] = real[real.length - 1];
  if (tx.length !== 2 || !/^begin\b/i.test(fb) || !/^commit\b/i.test(lb)) throw new Stop("This SQL has transaction control in a shape the provisioning script does not handle; run it in the SQL editor instead.");
  return parts.map((p, i) => (i === fi || i === li) ? p.replace(/\b(begin|commit)\s*;/i, "/* $1 taken out: the call is one transaction */") : p).join("");
}

/* ---------- a Worker's wrangler.toml: only the parts this deploys ---------- */

const unq = (s) => s.replace(/\\(["\\])/g, "$1");
export function readWorkerToml(src) {
  const { vars } = readToml(src);
  for (const k of Object.keys(vars)) vars[k] = unq(vars[k]);
  const w = { name: "", compatibilityDate: "", compatibilityFlags: [], main: "", crons: [], observability: false, ratelimits: [], vars, unknown: [] };
  let section = "";
  let rl = null;
  const known = new Set(["", "vars", "triggers", "observability", "ratelimits"]);
  for (const raw of src.split("\n")) {
    const t = raw.replace(/\s+#.*$/, "").trim();
    if (!t || t.startsWith("#")) continue;
    const sec = /^\[\[?([\w.]+)\]\]?$/.exec(t);
    if (sec) {
      section = sec[1];
      if (!known.has(section)) w.unknown.push(section);
      rl = null;
      if (section === "ratelimits") { rl = { name: "", namespace_id: "", simple: null }; w.ratelimits.push(rl); }
      continue;
    }
    const kv = /^([\w]+)\s*=\s*(.+)$/.exec(t);
    if (!kv) continue;
    const [, k, v] = kv;
    const str = (/^"((?:[^"\\]|\\.)*)"$/.exec(v) || [])[1];
    if (section === "") {
      if (k === "name") w.name = unq(str || "");
      else if (k === "main") w.main = unq(str || "");
      else if (k === "compatibility_date") w.compatibilityDate = unq(str || "");
      else if (k === "compatibility_flags") w.compatibilityFlags = JSON.parse(v);
      else w.unknown.push(k);
    } else if (section === "triggers" && k === "crons") w.crons = JSON.parse(v);
    else if (section === "observability" && k === "enabled") w.observability = v === "true";
    else if (section === "ratelimits" && rl) {
      if (k === "name") rl.name = unq(str || "");
      else if (k === "namespace_id") rl.namespace_id = unq(str || "");
      else if (k === "simple") {
        const lim = /limit\s*=\s*(\d+)/.exec(v), per = /period\s*=\s*(\d+)/.exec(v);
        rl.simple = { limit: Number(lim && lim[1]), period: Number(per && per[1]) };
      }
    }
  }
  return w;
}

/* ---------- small helpers ---------- */

/* The files these scripts change (www/config.js, wrangler.toml, deploy/stripe.json) are left for you to commit, and
   never on main: in a git checkout on main or master this stops before anything is contacted. */
export function guardBranch(root) {
  const r = git(root, ["symbolic-ref", "--short", "-q", "HEAD"]);
  if (r.code === 0 && /^(main|master)$/.test(r.out)) throw new Stop("This checkout is on " + r.out + ". The files this changes are committed on their own branch, never on main: git switch -c provision/launch   then run this again. Nothing was contacted or changed.");
}

export function readText(root, rel) {
  const f = path.join(root, rel);
  if (!fs.existsSync(f)) throw new Stop("Could not find " + rel + ".");
  return fs.readFileSync(f, "utf8");
}
/* The project ref from https://<ref>.supabase.co, or "". */
export function refFromUrl(url) { return (/^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(String(url || "").trim()) || [])[1] || ""; }
export const wait = (deps, ms) => (deps.sleep || ((t) => new Promise((r) => setTimeout(r, t))))(ms);
/* A real secret value from the environment, or "" (the stand-in "proxy" and empty values do not count). */
export function realEnv(env, name, pattern) {
  const v = String(env[name] || "").trim();
  if (!v || v === "proxy") return "";
  if (pattern && !pattern.test(v)) throw new Stop(name + " is set but does not look right (expected " + pattern.source.replace(/\\/g, "") + "). Nothing was changed.");
  return v;
}
/* The usual shared deps: real fetch, the environment, this repository. Tests pass their own. */
export function defaultDeps(over = {}) {
  const secrets = over.secrets || new Secrets();
  return Object.assign({ fetch: globalThis.fetch, env: process.env, root: REPO, secrets, out: makeOut(secrets) }, over, { secrets });
}
