/* Offline support for the hosted web version. Network first, so a new deploy shows up on the next load;
   the cache is only used when the network is unavailable. Bump CACHE when the list of shell files changes. */
const CACHE = "trialrun-shell-4";
const SHELL = ["./", "index.html", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "fonts/bricolage-grotesque-400-800-latin.woff2", "fonts/atkinson-hyperlegible-400-latin.woff2", "fonts/atkinson-hyperlegible-700-latin.woff2", "config.js", "js/telemetry.js", "js/ask.js", "pages.css", "js/pages.js", "join.html", "verify.html", "privacy.html", "terms.html", "vendor/qrcode-generator.js", "js/qr.js", "js/cloud.js", "vendor/supabase.js"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  // Only this site's own files are cached. Requests to other services (accounts, the AI helper, analytics)
  // go straight to the network, so answers that hold personal data are never stored on the device.
  if (new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || (e.request.mode === "navigate" ? caches.match("index.html") : Response.error())))
  );
});
