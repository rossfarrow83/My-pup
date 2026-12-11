/* Offline support for the hosted web version. Network first, so a new deploy shows up on the next load;
   the cache is only used when the network is unavailable. SHELL and CACHE are kept up to date by scripts/sw-list.mjs
   (run it after adding, moving or removing a file; CI checks it with --check). */
const CACHE = "trialrun-shell-31";
const SHELL = ["./","index.html","manifest.webmanifest","icons/icon-192.png","icons/icon-512.png","icons/apple-touch-icon.png","fonts/bricolage-grotesque-400-800-latin.woff2","fonts/atkinson-hyperlegible-400-latin.woff2","fonts/atkinson-hyperlegible-700-latin.woff2","config.js","brand.json","js/telemetry.js","js/ask.js","pages.css","js/pages.js","join.html","verify.html","privacy.html","terms.html","support.html","js/support.js","delete-account.html","js/delete-account.js","vendor/qrcode-generator.js","js/qr.js","js/cloud.js","vendor/supabase.js","media/manifest.json","data/local-links.json","data/partners.json","css/base.css","css/brand.css","css/cats.css","css/engage.css","css/i18n.css","css/learn.css","css/listen.css","css/local.css","css/me.css","css/partners.css","css/payments.css","css/review.css","css/road.css","css/sim.css","css/store.css","css/trial.css","js/app/core/brand.js","js/app/core/content.js","js/app/core/debug.js","js/app/core/events.js","js/app/core/flags.js","js/app/core/format.js","js/app/core/i18n.js","js/app/core/mark.js","js/app/core/pace.js","js/app/core/registry.js","js/app/core/router.js","js/app/core/site.js","js/app/core/state.js","js/app/core/ui.js","js/app/core/untrusted.js","js/app/core/util.js","js/app/features/account.js","js/app/features/analytics/catalogue.js","js/app/features/analytics/index.js","js/app/features/badges.js","js/app/features/cats/cert.js","js/app/features/cats/drawing.js","js/app/features/cats/games.js","js/app/features/cats/reminders.js","js/app/features/cats/room.js","js/app/features/cats/species.js","js/app/features/cats/trial.js","js/app/features/certificate.js","js/app/features/circles.js","js/app/features/daily.js","js/app/features/emails.js","js/app/features/games/advert.js","js/app/features/games/food.js","js/app/features/games/sit.js","js/app/features/games/walk.js","js/app/features/handover.js","js/app/features/household.js","js/app/features/insurer.js","js/app/features/language.js","js/app/features/learn/cards.js","js/app/features/learn/lessons.js","js/app/features/learn/media.js","js/app/features/learn/practice.js","js/app/features/learn/review.js","js/app/features/learn/try.js","js/app/features/live/panel.js","js/app/features/live/push.js","js/app/features/live/sync.js","js/app/features/local.js","js/app/features/match.js","js/app/features/me.js","js/app/features/onboarding.js","js/app/features/partners/invite.js","js/app/features/partners/progress.js","js/app/features/payments/access.js","js/app/features/payments/entitlements.js","js/app/features/payments/paywall.js","js/app/features/payments/prices.js","js/app/features/payments/store.js","js/app/features/payments/web.js","js/app/features/places.js","js/app/features/progress.js","js/app/features/puppy/accessories.js","js/app/features/puppy/drawing.js","js/app/features/puppy/growth.js","js/app/features/puppy/room.js","js/app/features/puppy/tricks.js","js/app/features/review-mode.js","js/app/features/review-plan.js","js/app/features/road.js","js/app/features/share.js","js/app/features/sim/actions.js","js/app/features/sim/behaviour.js","js/app/features/sim/bodylang.js","js/app/features/sim/curves.js","js/app/features/sim/data.js","js/app/features/sim/defaults.generated.js","js/app/features/sim/engine.js","js/app/features/sim/events.js","js/app/features/sim/evidence.js","js/app/features/sim/index.js","js/app/features/sim/learning.js","js/app/features/sim/migrate.js","js/app/features/sim/needs.js","js/app/features/sim/rng.js","js/app/features/sim/schedule.js","js/app/features/sim/scoring.js","js/app/features/sim/state.js","js/app/features/sim/telemetry.js","js/app/features/sim/words.js","js/app/features/sim/world.js","js/app/features/simui/all.js","js/app/features/simui/controls.js","js/app/features/simui/debrief.js","js/app/features/simui/feedback.js","js/app/features/simui/hints.js","js/app/features/simui/load.js","js/app/features/simui/play.js","js/app/features/simui/practice.js","js/app/features/simui/reminders.js","js/app/features/simui/rig.js","js/app/features/simui/scene.js","js/app/features/simui/settings.js","js/app/features/simui/share.js","js/app/features/simui/skills.js","js/app/features/simui/store.js","js/app/features/simui/view.js","js/app/features/skills.js","js/app/features/store/ai.js","js/app/features/store/links.js","js/app/features/store/native.js","js/app/features/store/review.js","js/app/features/test/hazards.js","js/app/features/test/reading.js","js/app/features/test/theory.js","js/app/features/test/view.js","js/app/features/trial/events.js","js/app/features/trial/live-view.js","js/app/features/trial/live.js","js/app/features/trial/quick.js","js/app/features/trial/reminders.js","js/app/features/trial/view.js","js/app/main.js","content/cy/access.json","content/cy/badges.json","content/cy/breeds.json","content/cy/cat-badges.json","content/cy/cat-check-questions.json","content/cy/cat-game-advert.json","content/cy/cat-game-food.json","content/cy/cat-games.json","content/cy/cat-hazards.json","content/cy/cat-kitten.json","content/cy/cat-lesson-try.json","content/cy/cat-lessons.json","content/cy/cat-live-schedule.json","content/cy/cat-places.json","content/cy/cat-question-bank.json","content/cy/cat-reading-clips.json","content/cy/cat-road.json","content/cy/cat-skills.json","content/cy/cat-trial-events.json","content/cy/cat-types.json","content/cy/check-questions.json","content/cy/cohort.json","content/cy/emails/auth_confirm_signup.json","content/cy/emails/auth_magic_link.json","content/cy/emails/certificate.json","content/cy/emails/household_invite.json","content/cy/emails/layout.json","content/cy/emails/partner_invite.json","content/cy/emails/pass_receipt.json","content/cy/emails/reengage.json","content/cy/emails/stalled_1.json","content/cy/emails/stalled_2.json","content/cy/emails/stalled_3.json","content/cy/emails/waitlist_confirm.json","content/cy/emails/welcome.json","content/cy/game-advert.json","content/cy/game-food.json","content/cy/game-walk.json","content/cy/hazards.json","content/cy/insurer.json","content/cy/lesson-try.json","content/cy/lessons.json","content/cy/live-schedule.json","content/cy/local.json","content/cy/matcher.json","content/cy/meta.json","content/cy/places.json","content/cy/prices.json","content/cy/puppy.json","content/cy/question-bank.json","content/cy/reading-clips.json","content/cy/road.json","content/cy/skills.json","content/cy/strings-cats.json","content/cy/strings-emails.json","content/cy/strings-insurer.json","content/cy/strings-partners.json","content/cy/strings-payments.json","content/cy/strings-review.json","content/cy/strings.json","content/cy/trial-events.json","content/de/access.json","content/de/badges.json","content/de/breeds.json","content/de/check-questions.json","content/de/cohort.json","content/de/game-advert.json","content/de/game-food.json","content/de/game-walk.json","content/de/hazards.json","content/de/lesson-try.json","content/de/lessons.json","content/de/live-schedule.json","content/de/local.json","content/de/matcher.json","content/de/meta.json","content/de/places.json","content/de/prices.json","content/de/puppy.json","content/de/question-bank.json","content/de/reading-clips.json","content/de/road.json","content/de/skills.json","content/de/strings-emails.json","content/de/strings-partners.json","content/de/strings-payments.json","content/de/strings-review.json","content/de/strings.json","content/de/trial-events.json","content/en/access.json","content/en/badges.json","content/en/breeds.json","content/en/cat-badges.json","content/en/cat-check-questions.json","content/en/cat-game-advert.json","content/en/cat-game-food.json","content/en/cat-games.json","content/en/cat-hazards.json","content/en/cat-kitten.json","content/en/cat-lesson-try.json","content/en/cat-lessons.json","content/en/cat-live-schedule.json","content/en/cat-places.json","content/en/cat-question-bank.json","content/en/cat-reading-clips.json","content/en/cat-road.json","content/en/cat-skills.json","content/en/cat-trial-events.json","content/en/cat-types.json","content/en/check-questions.json","content/en/cohort.json","content/en/emails/auth_confirm_signup.json","content/en/emails/auth_magic_link.json","content/en/emails/certificate.json","content/en/emails/household_invite.json","content/en/emails/layout.json","content/en/emails/moderator_alert.json","content/en/emails/partner_invite.json","content/en/emails/pass_receipt.json","content/en/emails/reengage.json","content/en/emails/stalled_1.json","content/en/emails/stalled_2.json","content/en/emails/stalled_3.json","content/en/emails/waitlist_confirm.json","content/en/emails/welcome.json","content/en/game-advert.json","content/en/game-food.json","content/en/game-walk.json","content/en/hazards.json","content/en/insurer.json","content/en/lesson-try.json","content/en/lessons.json","content/en/live-schedule.json","content/en/local.json","content/en/matcher.json","content/en/meta.json","content/en/places.json","content/en/prices.json","content/en/puppy.json","content/en/question-bank.json","content/en/reading-clips.json","content/en/road.json","content/en/sim/ages.json","content/en/sim/behaviours.json","content/en/sim/bodylang.json","content/en/sim/breeds-traits.json","content/en/sim/difficulty.json","content/en/sim/events.json","content/en/sim/hazards.json","content/en/sim/learning.json","content/en/sim/needs.json","content/en/sim/rooms.json","content/en/sim/schedule.json","content/en/sim/scoring.json","content/en/sim/social.json","content/en/sim/sources.json","content/en/sim/traits.json","content/en/sim/tuning.json","content/en/sim/world.json","content/en/skills.json","content/en/strings-analytics.json","content/en/strings-cats.json","content/en/strings-emails.json","content/en/strings-insurer.json","content/en/strings-kitten-live.json","content/en/strings-live.json","content/en/strings-partners.json","content/en/strings-payments.json","content/en/strings-review.json","content/en/strings-sim.json","content/en/strings-store.json","content/en/strings.json","content/en/trial-events.json","content/review-log.json"];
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
  // The admin console (www/admin/, js/admin/) is never cached: it shows personal data and must always be current.
  if (/\/(js\/)?admin\//.test(url.pathname)) return;
  if (isMedia(url)) { e.respondWith(fetch(e.request).catch(() => fromMediaCache(e.request))); return; }
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || (e.request.mode === "navigate" ? caches.match("index.html") : Response.error())))
  );
});
/* Live household reminders (worker/push, liveHouseholds flag). The payload is { title, body, tag, url }; nothing is
   shown for anything else. Tapping a reminder opens (or focuses) the app on the Trial screen. */
self.addEventListener("push", (e) => {
  let d = null;
  try { d = e.data ? e.data.json() : null; } catch (err) { d = null; }
  if (!d || typeof d.title !== "string") return;
  e.waitUntil(self.registration.showNotification(d.title.slice(0, 120), { body: String(d.body || "").slice(0, 300), tag: String(d.tag || "trialrun-live").slice(0, 80), data: { url: typeof d.url === "string" ? d.url : "./#trial" }, icon: "icons/icon-192.png" }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./#trial", self.registration.scope);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if (c.url.startsWith(self.registration.scope) && "focus" in c) { c.navigate(url.href).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url.href);
  }));
});
