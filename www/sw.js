/* Offline support for the hosted web version. Network first, so a new deploy shows up on the next load;
   the cache is only used when the network is unavailable. Bump CACHE when the list of shell files changes. */
const CACHE = "trialrun-shell-7";
const SHELL = ["./", "index.html", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "fonts/bricolage-grotesque-400-800-latin.woff2", "fonts/atkinson-hyperlegible-400-latin.woff2", "fonts/atkinson-hyperlegible-700-latin.woff2", "config.js", "js/telemetry.js", "js/ask.js", "pages.css", "js/pages.js", "join.html", "verify.html", "privacy.html", "terms.html", "vendor/qrcode-generator.js", "js/qr.js", "js/cloud.js", "vendor/supabase.js", "media/manifest.json", "data/local-links.json", "data/partners.json"];
/* Videos and audio episodes are never pre-cached and never go into the shell cache. A copy is kept only after
   someone presses play (the page asks for it), in a separate cache with a size limit, oldest out first. */
const MEDIA = "trialrun-media", MEDIA_MAX_FILES = 6, MEDIA_MAX_FILE = 30 * 1024 * 1024, MEDIA_MAX_TOTAL = 80 * 1024 * 1024;
const isMedia = (url) => url.origin === self.location.origin && /\/media\//.test(url.pathname) && !/\/media\/manifest\.json$/.test(url.pathname);
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== MEDIA).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
/* A saved media file answers range requests (how browsers load audio and video) when offline. */
async function fromMediaCache(req) {
  const hit = await (await caches.open(MEDIA)).match(req.url, { ignoreSearch: true });
  if (!hit) return Response.error();
  const range = req.headers.get("range"); if (!range) return hit;
  const buf = await hit.arrayBuffer(), m = /bytes=(\d*)-(\d*)/.exec(range) || [], size = buf.byteLength;
  const start = m[1] ? +m[1] : Math.max(0, size - (+m[2] || 0)), end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  return new Response(buf.slice(start, end + 1), { status: 206, headers: { "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1), "Content-Type": hit.headers.get("Content-Type") || "application/octet-stream", "Accept-Ranges": "bytes" } });
}
async function keepMedia(urls) {
  const c = await caches.open(MEDIA);
  for (const u of urls) {
    const url = new URL(u); if (!isMedia(url)) continue;
    if (await c.match(url.href)) continue;
    try {
      const res = await fetch(url.href); if (!res.ok) continue;
      const len = +res.headers.get("Content-Length") || 0; if (len > MEDIA_MAX_FILE) continue;
      const blob = await res.clone().blob(); if (blob.size > MEDIA_MAX_FILE) continue;
      await c.put(url.href, new Response(blob, { headers: { "Content-Type": res.headers.get("Content-Type") || "application/octet-stream", "X-Size": String(blob.size) } }));
    } catch (e) { /* offline or blocked: nothing kept */ }
  }
  /* oldest out first, until within the limits */
  const keys = await c.keys(); let total = 0; const sizes = [];
  for (const k of keys) { const r = await c.match(k); const n = +r.headers.get("X-Size") || 0; sizes.push([k, n]); total += n; }
  while (sizes.length > MEDIA_MAX_FILES || total > MEDIA_MAX_TOTAL) { const [k, n] = sizes.shift(); await c.delete(k); total -= n; }
}
self.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.type === "cache-media" && Array.isArray(d.urls)) e.waitUntil(keepMedia(d.urls.slice(0, 4)));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  // Only this site's own files are cached. Requests to other services (accounts, the AI helper, analytics)
  // go straight to the network, so answers that hold personal data are never stored on the device.
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (isMedia(url)) { e.respondWith(fetch(e.request).catch(() => fromMediaCache(e.request))); return; }
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || (e.request.mode === "navigate" ? caches.match("index.html") : Response.error())))
  );
});
