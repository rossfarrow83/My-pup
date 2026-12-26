#!/usr/bin/env node
/* Serves the Pawprentice demo on this computer, with nothing but Node (docs/demo.md). In the unzipped pawprentice-demo
   folder:   node serve.mjs            then open http://localhost:8080/
             node serve.mjs 8090       another port
   It serves the site/ folder next to this file, to this computer only (127.0.0.1). The demo makes no other requests. */
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "site");
const PORT = Number(process.argv[2] || process.env.PORT || 8080);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".vtt": "text/vtt; charset=utf-8", ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".webm": "video/webm", ".mp4": "video/mp4", ".m4a": "audio/mp4", ".ico": "image/x-icon" };
if (!fs.existsSync(path.join(ROOT, "index.html"))) { console.error("serve: no site/index.html next to this file"); process.exit(1); }

http.createServer((req, res) => {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch (e) { res.writeHead(400); return res.end(); }
  let file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!fs.existsSync(file)) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("Not found"); }
  const head = { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes" };
  /* Byte ranges, which Safari needs to play the lesson clips (video/lessons/). */
  const size = fs.statSync(file).size, range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  if (range && (range[1] || range[2])) {
    let a = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2])), b = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (a >= size || a > b) { res.writeHead(416, { "Content-Range": `bytes */${size}` }); return res.end(); }
    res.writeHead(206, Object.assign(head, { "Content-Range": `bytes ${a}-${b}/${size}`, "Content-Length": b - a + 1 }));
    return fs.createReadStream(file, { start: a, end: b }).pipe(res);
  }
  res.writeHead(200, Object.assign(head, { "Content-Length": size }));
  fs.createReadStream(file).pipe(res);
}).listen(PORT, "127.0.0.1", () => console.log(`The Pawprentice demo is at http://localhost:${PORT}/  (Ctrl+C to stop)`))
  .on("error", (e) => { console.error(e.code === "EADDRINUSE" ? `serve: port ${PORT} is in use; try: node serve.mjs ${PORT + 1}` : e.message); process.exit(1); });
