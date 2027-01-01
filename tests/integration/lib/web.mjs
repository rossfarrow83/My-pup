/* The web app as people get it: a copy of www/ made by scripts/stage.mjs with tests/integration/overlay.json (the
   local Supabase and Workers filled in, no "Staging" label), served over HTTP on 127.0.0.1. */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..", "..");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".mp4": "video/mp4", ".webm": "video/webm", ".vtt": "text/vtt", ".txt": "text/plain", ".xml": "application/xml"
};

/* Builds the copy into out/ with these settings ({ siteUrl, supabaseUrl, ... } → $IT_* in the overlay). opts.from: another
   www/ to copy (the by-hand rehearsal's, lib/byhand.mjs); opts.overlay: another overlay file. */
export function stageApp(out, settings, opts = {}) {
  const env = { ...process.env };
  for (const [k, v] of Object.entries(settings)) env["IT_" + k.replace(/[A-Z]/g, (c) => "_" + c).toUpperCase()] = v;
  const args = [path.join(ROOT, "scripts", "stage.mjs"), "--out", out, "--overlay", opts.overlay || path.join(HERE, "..", "overlay.json"), "--label", "integration"];
  if (opts.from) args.push("--from", opts.from);
  execFileSync(process.execPath, args, { env, stdio: "inherit" });
  return out;
}

/* Serves dir on port, on both loopback addresses (localhost can be either), never on the network. */
export async function serve(dir, port, hostname = "127.0.0.1") {
  const root = path.resolve(dir);
  const handler = (req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch (e) { res.writeHead(400); return res.end(); }
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(root, p);
    if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("not found"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(f).pipe(res);
  };
  const listen = (host) => new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.once("error", reject);
    server.listen(port, host, () => resolve(server));
  });
  const servers = [await listen("127.0.0.1")];
  await listen("::1").then((s) => servers.push(s), () => { /* no IPv6 loopback here */ });
  return { url: `http://${hostname}:${port}/`, close: () => Promise.all(servers.map((s) => new Promise((r) => s.close(r)))) };
}
