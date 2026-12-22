#!/usr/bin/env node
/* Load sanity check for the launch (docs/launch-capacity.md): how many bytes one visitor costs the host, measured
   against a local static server. No outside calls: the server runs on 127.0.0.1 and serves www/.

     node scripts/load-check.mjs                     20 visitors at once, then the estimate for 10,000 users
     node scripts/load-check.mjs --visitors 50 --users 10000 --repeat 3 --clips 2
     node scripts/load-check.mjs --json              the figures as JSON

   The server behaves like the planned host (deploy/cloudflare/_headers): text files gzipped (Cloudflare also offers
   Brotli, which is smaller, so these figures are on the safe side), an ETag on every file, 304 Not Modified for a
   matching If-None-Match, and the Cache-Control of the _headers rules.

   Each simulated visitor makes:
   - a FIRST VISIT: the first-screen files (worked out from the code: index.html, what it links, main.js's static
     imports followed through, the wording and content files those modules ask for at start, config.js, brand.json),
     then the service worker's install, which downloads its whole offline list (www/sw.js SHELL), the files already
     fetched counted once. That is what the browser downloads on a first visit if it stays long enough for the service
     worker to install (it does on a normal visit; an assumption);
   - a REPEAT VISIT, with everything kept from the first: the service worker answers from the network first
     (www/sw.js), so the browser asks again for each first-screen file whose Cache-Control lets it, with
     If-None-Match, and gets a 304 with no body; files cached for longer (fonts, icons) are not asked for. Plus the
     browser's check of sw.js. A deploy that changes files makes the next visit fetch those files again: not counted.
   The visitors run at the same time (to see the server and the numbers hold under concurrency); the per-visit bytes
   are the average. The estimate multiplies by the users and the assumptions given (all printed).
   Lesson clips are counted separately: a play streams the clip, and the service worker then keeps a copy
   (features/learn/media.js mediaCache), which may fetch it a second time; counted twice, to be safe (to check). */
import crypto from "crypto";
import fs from "fs";
import http from "http";
import path from "path";
import zlib from "zlib";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(ROOT, "www");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".mp4": "video/mp4", ".vtt": "text/vtt", ".txt": "text/plain", ".mp3": "audio/mpeg" };
const COMPRESS = /^(text\/|application\/(json|manifest\+json)|image\/svg)/;

/* ---------- deploy/cloudflare/_headers ---------- */
/* Rules in file order: [{ pattern, headers: [[name, value]] }]. Comment lines start with #. */
export function parseHeaders(text) {
  const rules = [];
  for (const raw of String(text).split(/\r?\n/)) {
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    if (!/^\s/.test(raw)) { rules.push({ pattern: raw.trim(), headers: [] }); continue; }
    const m = /^\s+([!A-Za-z0-9-]+)\s*:\s*(.*)$/.exec(raw);
    if (!m || !rules.length) throw new Error("_headers: cannot read the line " + JSON.stringify(raw));
    rules[rules.length - 1].headers.push([m[1], m[2].trim()]);
  }
  return rules;
}
/* Does a rule's pattern match a path? "*" matches anything (slashes too), as Cloudflare Pages' splat; else exact. */
export function matches(pattern, p) {
  const rx = new RegExp("^" + pattern.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
  return rx.test(p);
}
/* The headers for a path: every matching rule, in order; the same header from two rules is joined with ", " (how
   Cloudflare Pages combines them, as we understand it: to check). Returns { name(lower): { value, rules: n } }. */
export function headersFor(rules, p) {
  const out = {};
  for (const r of rules) {
    if (!matches(r.pattern, p)) continue;
    for (const [n, v] of r.headers) {
      const k = n.toLowerCase();
      if (out[k]) { out[k].value += ", " + v; out[k].rules++; } else out[k] = { value: v, rules: 1 };
    }
  }
  return out;
}
export const maxAge = (cc) => { const m = /max-age=(\d+)/.exec(cc || ""); return m && !/no-cache|no-store/.test(cc) ? +m[1] : 0; };

/* ---------- Which files ---------- */
const exists = (f) => fs.existsSync(path.join(WWW, f)) && fs.statSync(path.join(WWW, f)).isFile();
export function shellList() {
  const m = /^const SHELL = (\[.*\]);$/m.exec(fs.readFileSync(path.join(WWW, "sw.js"), "utf8"));
  return JSON.parse(m[1]).map((f) => (f === "./" ? "index.html" : f));
}
/* The first screen, from the code (an estimate: tests/perf.js measures the real list in a browser). */
export function firstScreen() {
  const out = new Set(["index.html", "config.js", "brand.json", "manifest.webmanifest", "sw.js", "content/en/meta.json", "content/en/strings.json"]);
  const html = fs.readFileSync(path.join(WWW, "index.html"), "utf8");
  for (const m of html.matchAll(/<(?:link|script)\b[^>]*?(?:href|src)="([^"#?]+)"/g)) if (exists(m[1])) out.add(m[1]);
  /* the latin fonts the first screen draws with (css/base.css) */
  for (const f of fs.readdirSync(path.join(WWW, "fonts"))) if (/-latin\.woff2$/.test(f)) out.add("fonts/" + f);
  /* main.js's static imports, followed through (import() calls are left out: they load later, or with a flag) */
  const todo = ["js/app/main.js", "js/app/hints.js"], seen = new Set();
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f) || !exists(f)) continue; seen.add(f); out.add(f);
    const src = fs.readFileSync(path.join(WWW, f), "utf8");
    for (const m of src.matchAll(/^\s*(?:import|export)\s+(?:[^"'();]*?\sfrom\s+)?["'](\.{1,2}\/[^"']+)["']/gm)) todo.push(path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1])));
    for (const m of src.matchAll(/\baddStrings\("([\w-]+)"\)/g)) out.add(`content/en/strings-${m[1]}.json`);
    for (const m of src.matchAll(/\bonContent\("([\w/-]+)"/g)) out.add(`content/en/${m[1]}.json`);
  }
  return [...out].filter(exists);
}
export function clipStats() {
  const dir = path.join(WWW, "video", "lessons"); const clips = [];
  const walk = (d) => { for (const f of fs.existsSync(d) ? fs.readdirSync(d) : []) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f === "clip.mp4") clips.push(fs.statSync(p).size); } };
  walk(dir);
  return { count: clips.length, total: clips.reduce((s, n) => s + n, 0), average: clips.length ? clips.reduce((s, n) => s + n, 0) / clips.length : 0 };
}

/* ---------- The estimate ---------- */
/* bytes: { first, repeat, clip }; a: { users, repeat, clips, clipFactor } -> { perUser, total, parts } in bytes. */
export function estimate(bytes, a) {
  const parts = { first: bytes.first, repeat: bytes.repeat * a.repeat, clips: bytes.clip * a.clips * a.clipFactor };
  const perUser = parts.first + parts.repeat + parts.clips;
  return { perUser, total: perUser * a.users, parts };
}
const GB = (n) => (n / 1e9).toFixed(1) + " GB", KB = (n) => (n / 1024).toFixed(0) + " KB", MB = (n) => (n / 1e6).toFixed(2) + " MB";

/* ---------- The server ---------- */
function server(rules) {
  const cache = new Map();
  const file = (p) => {
    if (cache.has(p)) return cache.get(p);
    const raw = fs.readFileSync(path.join(WWW, p)), type = TYPES[path.extname(p)] || "application/octet-stream";
    const body = COMPRESS.test(type) ? zlib.gzipSync(raw, { level: 9 }) : raw;
    const x = { body, type, gz: COMPRESS.test(type), etag: '"' + crypto.createHash("sha1").update(raw).digest("hex").slice(0, 20) + '"' };
    cache.set(p, x); return x;
  };
  return http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
    const rel = p.replace(/^\/+/, "");
    if (!exists(rel) || !path.join(WWW, rel).startsWith(WWW)) { res.writeHead(404); return res.end(); }
    const f = file(rel), h = headersFor(rules, "/" + rel);
    const headers = { "Content-Type": f.type, ETag: f.etag };
    for (const [k, v] of Object.entries(h)) headers[k] = v.value;
    if (!headers["cache-control"]) headers["Cache-Control"] = "public, max-age=0, must-revalidate";   /* Cloudflare Pages' default (to check) */
    if (req.headers["if-none-match"] === f.etag) { res.writeHead(304, headers); return res.end(); }
    if (f.gz) headers["Content-Encoding"] = "gzip";
    headers["Content-Length"] = f.body.length;
    res.writeHead(200, headers); res.end(f.body);
  });
}
function get(port, p, etag) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: "127.0.0.1", port, path: "/" + p, agent: false, headers: Object.assign({ "Accept-Encoding": "gzip" }, etag ? { "If-None-Match": etag } : {}) }, (res) => {
      let n = 0; res.on("data", (c) => { n += c.length; });
      res.on("end", () => {
        const head = `HTTP/1.1 ${res.statusCode} ${res.statusMessage}\r\n`.length + res.rawHeaders.reduce((s, x, i) => s + x.length + (i % 2 ? 4 : 0), 0) + 2;
        resolve({ status: res.statusCode, body: n, head, etag: res.headers.etag, cc: res.headers["cache-control"] || "" });
      });
    });
    req.on("error", reject);
  });
}
async function pool(items, size, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: size }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; }

async function visitor(port, first, shell) {
  const seen = new Map(); let bytes = 0, requests = 0, errors = 0;
  const one = async (p) => { const r = await get(port, p); requests++; bytes += r.body + r.head; if (r.status !== 200) errors++; seen.set(p, r); };
  await pool(first, 6, one);
  await pool(shell.filter((p) => !seen.has(p)), 6, one);   /* the service worker's install: the rest of its list */
  const firstVisit = { bytes, requests, errors };
  bytes = 0; requests = 0; errors = 0;
  await pool(first, 6, async (p) => {
    const was = seen.get(p);
    if (p !== "sw.js" && maxAge(was.cc) > 0) return;   /* still fresh in the browser's cache: no request */
    const r = await get(port, p, was.etag); requests++; bytes += r.body + r.head; if (r.status !== 304) errors++;
  });
  return { first: firstVisit, repeat: { bytes, requests, errors } };
}

async function main() {
  const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? +args[i + 1] : d; };
  const A = { visitors: opt("--visitors", 20), users: opt("--users", 10000), repeat: opt("--repeat", 3), clips: opt("--clips", 2), clipFactor: 2 };
  const rules = parseHeaders(fs.readFileSync(path.join(ROOT, "deploy", "cloudflare", "_headers"), "utf8"));
  const first = firstScreen(), shell = shellList();
  const srv = server(rules); await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port, t0 = Date.now();
  const runs = await Promise.all(Array.from({ length: A.visitors }, () => visitor(port, first, shell)));
  const ms = Date.now() - t0; srv.close();
  const avg = (f) => runs.reduce((s, r) => s + f(r), 0) / runs.length;
  const firstScreenBytes = first.reduce((s, p) => { const raw = fs.readFileSync(path.join(WWW, p)); return s + (COMPRESS.test(TYPES[path.extname(p)] || "") ? zlib.gzipSync(raw, { level: 9 }).length : raw.length); }, 0);
  const clips = clipStats();
  const bytes = { first: avg((r) => r.first.bytes), repeat: avg((r) => r.repeat.bytes), clip: clips.average };
  const est = estimate(bytes, A);
  const out = {
    visitors: A.visitors, ms, errors: runs.reduce((s, r) => s + r.first.errors + r.repeat.errors, 0),
    firstScreen: { files: first.length, bytes: firstScreenBytes },
    firstVisit: { requests: avg((r) => r.first.requests), bytes: Math.round(bytes.first) },
    repeatVisit: { requests: avg((r) => r.repeat.requests), bytes: Math.round(bytes.repeat) },
    lessonClips: { count: clips.count, totalBytes: clips.total, averageBytes: Math.round(clips.average) },
    assumptions: { users: A.users, repeatVisitsPerUser: A.repeat, clipPlaysPerUser: A.clips, bytesPerClipPlay: "clip size x " + A.clipFactor + " (stream, then the service worker's copy; to check)" },
    estimate: { perUserBytes: Math.round(est.perUser), totalBytes: Math.round(est.total), parts: Object.fromEntries(Object.entries(est.parts).map(([k, v]) => [k, Math.round(v * A.users)])) }
  };
  if (args.includes("--json")) { console.log(JSON.stringify(out, null, 2)); return out; }
  console.log(`${A.visitors} visitors at once against a local server (gzip, ETags, deploy/cloudflare/_headers): ${ms} ms, ${out.errors} errors`);
  console.log(`First screen (from the code): ${first.length} files, ${KB(firstScreenBytes)} gzipped`);
  console.log(`First visit, with the service worker's offline copy: ${out.firstVisit.requests} requests, ${MB(out.firstVisit.bytes)}`);
  console.log(`Repeat visit (304s, the sw.js check): ${out.repeatVisit.requests} requests, ${KB(out.repeatVisit.bytes)}`);
  console.log(`Lesson clips: ${clips.count}, average ${MB(clips.average)}, ${MB(clips.total)} in all`);
  console.log(`Estimate for ${A.users.toLocaleString("en-GB")} users (ASSUMPTIONS: ${A.repeat} repeat visits and ${A.clips} clip plays each, a play counted as ${A.clipFactor} downloads):`);
  console.log(`  first visits ${GB(est.parts.first * A.users)} + repeat visits ${GB(est.parts.repeat * A.users)} + lesson clips ${GB(est.parts.clips * A.users)} = ${GB(est.total)} (${MB(est.perUser)} a user)`);
  if (out.errors) process.exitCode = 1;
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
