/* Remote switches: a small JSON file (www/flags.json, or the address in config.js remoteFlagsUrl) read once at start-up,
   which can switch some feature flags on or off without a release. docs/release.md says how to use it.

   Safe by design:
   - only the flags listed in REMOTE_POLICY can be switched, and only in the directions it allows. A flag that is not
     listed (a new flag included) is never switched remotely until someone adds it here on purpose;
   - a flag is switched on remotely only when its prerequisites are in place: the config.js settings it needs are filled
     in, and the flags it builds on end up on as well. Some flags can never be switched on remotely (they need a review
     first, or open a back door), and some can never be switched off (aiConsent: the consent before the first AI question);
   - locales can only be narrowed to languages config.js already offers (English always stays);
   - nothing else in config.js (addresses, keys, launchMode) can be changed remotely;
   - start-up never waits for the network: it applies the copy fetched last time (kept on the device for
     REMOTE_MAX_AGE_DAYS), then fetches a fresh one in the background for the next start. So a change takes effect on
     the next start after the app has seen it (on the web, usually the second page load). A file that cannot be fetched
     in time, is not JSON or is too large changes nothing: the last good copy stays, so a switch that turned something
     off stays off while offline. A file past its "expires" date clears it, and with no copy the built-in flags apply.

   This module has no side effects at load time, so the Node tests (tests/remote-flags.test.js) import it directly. */

export const REMOTE_CACHE_KEY = "trialrun.flags.remote.v1";
export const REMOTE_MAX_AGE_DAYS = 30;
export const REMOTE_TIMEOUT_MS = 1500;
export const REMOTE_MAX_BYTES = 16 * 1024;

const SUPABASE = ["supabaseUrl", "supabaseAnonKey"];

/* off: true when the flag may be switched off remotely (a kill switch).
   on: false when only a release can switch it on; otherwise { config: [settings that must be non-empty in config.js],
   flags: [flags that must also end up on] }. */
export const REMOTE_POLICY = {
  payments:       { off: true,  on: { config: ["paymentsUrl"].concat(SUPABASE) } },
  partnerPortal:  { off: true,  on: { config: SUPABASE } },
  reviewMode:     { off: true,  on: false },                      // a reviewers' tool: a release decides
  cats:           { off: true,  on: {} },
  realtime:       { off: true,  on: false },                      // superseded by liveHouseholds
  insurer:        { off: true,  on: false },                      // needs the legal review in docs/insurer-handoff.md
  priceTest:      { off: true,  on: { config: ["paymentsUrl"], flags: ["payments"] } },
  withdrawalButton: { off: true, on: false }, // legal review first (docs/withdrawal.md)
  meetups:        { off: true,  on: false },                      // needs the moderation readiness in docs/moderation-policy.md
  emails:         { off: true,  on: { config: ["emailUrl"].concat(SUPABASE) } },
  sim2:           { off: true,  on: {} },
  aiConsent:      { off: false, on: {} },                         // consent before AI answers: never switched off remotely
  nativeShare:    { off: true,  on: {} },
  appLinks:       { off: true,  on: {} },
  reviewerDemo:   { off: true,  on: false },                      // a fixed-code sign-in: only ever in a review build
  liveHouseholds: { off: true,  on: { config: SUPABASE } },
  analytics:      { off: true,  on: { config: SUPABASE } },       // still only with each person's consent
  serverMarking:  { off: true,  on: { config: SUPABASE } },       // the server still insists if marking_settings says so
  backers:        { off: true,  on: { config: SUPABASE } },
  pilot:          { off: true,  on: {} },
  adaptive:       { off: true,  on: {} },                         // practice and learning only; the theory test is the same for everyone
  companion:      { off: true,  on: false },                      // health records: needs the vet review in docs/companion.md
  animatedPuppy:  { off: true,  on: {} },                         // only how the puppy is drawn
  art2:           { off: true,  on: false },                      // the redrawn puppy and kitten: a release switches it on; remotely only off
  checkins:       { off: true,  on: false },                      // needs the legal review of the consent wording (docs/outcomes.md)
  seasons:        { off: true,  on: false },                      // draft seasonal health tips: needs the vet review in docs/seasons.md
  seasonEvents:   { narrow: true },                               // switch one seasonal event off (never add one)
  replay:         { off: true,  on: { flags: ["sim2"] } },         // a screen after the simulation's key days; needs the simulation
  games2:         { off: true,  on: false },                      // draft behaviour content: a release decides, after the behaviourist review (docs/games2-review.md)
  directory:      { off: true,  on: false },                      // verified provider directory: a release decides, after the legal review (docs/directory.md)
  rescue:         { off: true,  on: false },                      // the adult rescue dog course: draft content, a release decides after the vet, behaviourist and legal review (docs/rescue-track.md)
  kitSim:         { off: true,  on: false },                      // draft kitten content: a release decides, after the vet and behaviourist review (docs/kitten-sim.md)
  experiments:    { off: true,  on: false },                      // A/B tests: a release decides; the definitions are the file's "experiments" list (docs/experiments.md)
  locales:        { narrow: true },                               // only a subset of config.js's locales; English stays
  nativePush:     { off: true,  on: false },                      // notifications and remote push: a release decides (docs/notifications.md)
  offlineHouseholds: { off: true, on: false },                    // offline queue and merge rules for shared trials: needs 0032 first, so a release decides (docs/offline-households.md)
  referrals:      { off: true,  on: false },                      // referrals and gifting: a release decides (docs/referrals.md)
  lifecycle:      { off: true,  on: false },                      // messages and opt-in emails: a release decides, after the legal review (docs/lifecycle.md)
  soundEngine:    { off: true,  on: false },                      // sound and haptics: a release decides (docs/sound.md)
  partners2:      { off: true,  on: false },                      // partner portal v2: a release decides, after the legal review (docs/partners2.md)
  podcasts:       { off: true,  on: false },                      // Listen: reviewed episodes; a release decides (docs/podcasts.md). Off remotely hides Listen; the feed file goes only with a release
  expertQA:       { off: true,  on: false },                      // the expert Q&A board: needs 0036 and verified experts first, so a release decides (docs/expert-qa.md)
  ratingPrompt:   { off: true,  on: false },                      // the stores' rating prompt: a release decides (docs/store-polish.md)
  deepLinks:      { off: true,  on: false },                      // one router for links and notification taps: a release decides (docs/store-polish.md)
  videoHub:       { off: true,  on: false },                      // lesson clips: a release decides, after the legal review of releases and the first approved clips (docs/video.md)
  research:       { off: true,  on: false },                      // research consent and exports: a release decides, after the legal review and a signed data-sharing agreement (docs/research-data.md)
  usEdition:      { off: true,  on: false },                      // US edition: a release decides, after the US lawyer and a US English reader (docs/i18n/us-edition.md)
  regionalGerman: { off: true,  on: false },                      // Austrian and Swiss German: a release decides, after native speakers (docs/i18n/regional-german.md)
  widgets:        { off: true,  on: false },                      // home-screen widgets and the Live Activity: a release decides, with the native set-up (docs/widgets.md)
  councilPortal:  { off: true,  on: false },                      // council dashboards and examiner hand-offs: a release decides, after the legal review (docs/council-portal.md)
  meGroups:       { off: true,  on: false },                      // Me in sections: a release decides (docs/me-groups.md)
  lessonClips:    { off: true,  on: false },                      // draft lesson clips: the owner switches them on in config.js once the files are in; remotely only off (docs/lesson-clips.md)
  statusBanner:   { off: true,  on: false },                      // the service notice banner: a release switches it on with config.js statusText; remotely only off (docs/status.md)
  launchKit:      { off: true,  on: false },
  guideLinks:     { off: true,  on: false },                      // #lesson=N links from the topic guides: a release decides (the pages are built from config.js; switched off remotely, such a link opens the app as a plain visit) (docs/seo.md)
  onboarding2:    { off: true,  on: false },                      // the first run, second version: a release decides; remotely only off (docs/onboarding2.md)
  lifeEvents:     { off: true,  on: false },                      // draft life events in the simulation: a release decides, after the vet and behaviourist review (docs/life-events.md); remotely only off
  wideLayouts:    { off: true,  on: false },                      // layouts for every screen size: a release decides; remotely only off (docs/devices.md)
  lifeEvents2:    { off: true,  on: false },
  weekendChallenge: { off: true, on: false },
  paymentLinks:   { off: true,  on: false },                      // docs/launch-by-hand.md
  bigRoom:        { off: true,  on: false },                      // docs/bigroom.md
  pilotSurveys:   { off: true,  on: false },                      // pilot surveys: a release decides, after the legal review (docs/pilot-surveys.md); remotely only off                      // the launch kit: a release decides, after the legal review (docs/launch-kit.md); remotely only off
};

const filled = (cfg, k) => { const v = cfg && cfg[k]; return Array.isArray(v) ? v.length > 0 : typeof v === "string" ? v.trim() !== "" : !!v; };

/* Is a remote file usable? It must be a plain object, with an optional flags object and an optional expires date. */
export function validRemote(data, now = Date.now()) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  if (data.flags !== undefined && (!data.flags || typeof data.flags !== "object" || Array.isArray(data.flags))) return false;
  if (data.expires !== undefined) { const t = Date.parse(data.expires); if (isNaN(t) || t <= now) return false; }
  return true;
}

/* Applies a remote file's flags over base (the flags from config.js and the defaults). Returns
   { flags, applied: { name: value }, refused: [{ flag, why }] }. base is never changed. */
export function applyRemote(base, remoteFlags, cfg) {
  const flags = Object.assign({}, base), applied = {}, refused = [], wantOn = [];
  if (!remoteFlags || typeof remoteFlags !== "object" || Array.isArray(remoteFlags)) return { flags, applied, refused };
  for (const k of Object.keys(remoteFlags)) {
    const v = remoteFlags[k], p = Object.prototype.hasOwnProperty.call(REMOTE_POLICY, k) ? REMOTE_POLICY[k] : null;
    if (!p || !(k in base)) { refused.push({ flag: k, why: "not_switchable" }); continue; }
    if (p.narrow) {
      if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) { refused.push({ flag: k, why: "wrong_type" }); continue; }
      const extra = v.filter((x) => !base[k].includes(x));
      if (extra.length) { refused.push({ flag: k, why: "not_offered" }); continue; }
      const next = base[k].filter((x) => x === "en" || v.includes(x));
      if (next.join() !== base[k].join()) { flags[k] = next; applied[k] = next; }
      continue;
    }
    if (typeof v !== "boolean" || typeof base[k] !== "boolean") { refused.push({ flag: k, why: "wrong_type" }); continue; }
    if (v === base[k]) continue;
    if (!v) { if (p.off) { flags[k] = false; applied[k] = false; } else refused.push({ flag: k, why: "off_not_allowed" }); continue; }
    if (!p.on) { refused.push({ flag: k, why: "on_not_allowed" }); continue; }
    const missing = (p.on.config || []).filter((c) => !filled(cfg, c));
    if (missing.length) { refused.push({ flag: k, why: "needs_config", missing }); continue; }
    wantOn.push(k);
  }
  /* Flags switched on remotely that build on other flags: settle them together, so a flag the same file switched off
     (or refused) cannot leave a dependant on. Repeats until nothing changes. */
  wantOn.forEach((k) => { flags[k] = true; });
  let changed = true;
  while (changed) {
    changed = false;
    for (const k of wantOn) {
      if (!flags[k]) continue;
      const lack = (REMOTE_POLICY[k].on.flags || []).filter((f) => flags[f] !== true);
      if (lack.length) { flags[k] = base[k]; refused.push({ flag: k, why: "needs_flags", missing: lack }); changed = true; }
    }
  }
  wantOn.forEach((k) => { if (flags[k] === true) applied[k] = true; });
  return { flags, applied, refused };
}

/* The last good copy on the device, read at start-up without waiting: { source: "cache", data } or null. A copy older
   than REMOTE_MAX_AGE_DAYS, or one that has expired, is ignored. */
export function readRemoteCache(storage, now = Date.now()) {
  try {
    const c = storage && JSON.parse(storage.getItem(REMOTE_CACHE_KEY) || "null");
    if (c && typeof c.at === "number" && now - c.at <= REMOTE_MAX_AGE_DAYS * 864e5 && validRemote(c.data, now)) return { source: "cache", data: c.data };
  } catch (e) { /* unreadable: nothing */ }
  return null;
}

/* Fetches the remote file in the background, with a time limit and past every cache (a fresh query string and
   cache: "no-store"; the service worker leaves flags.json alone), and keeps it as the copy the next start-up uses.
   A file past its expires date clears that copy; anything else that goes wrong (offline, timeout, an error status,
   not JSON, too large) keeps the last good copy. Resolves, never rejects, to { ok, kept, why }.
   deps: { fetch, storage, now } for the tests; the app passes nothing. root: where a relative address starts from. */
export async function refreshRemoteFlags(cfg, root, deps = {}) {
  const url = cfg && typeof cfg.remoteFlagsUrl === "string" ? cfg.remoteFlagsUrl.trim() : "";
  if (!url) return { ok: false, why: "off" };
  const f = deps.fetch || (typeof fetch === "function" ? fetch : null);
  const storage = deps.storage !== undefined ? deps.storage : defaultStorage();
  const now = deps.now || (() => Date.now());
  const wait = Number(cfg.remoteFlagsTimeout) > 0 ? Math.min(Number(cfg.remoteFlagsTimeout), 30000) : REMOTE_TIMEOUT_MS;
  if (!f) return { ok: false, why: "no_fetch" };
  let href;
  try { const u = new URL(url, root || undefined); u.searchParams.set("t", String(now())); href = u.href; } catch (e) { return { ok: false, why: "bad_url" }; }
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  let timer = null;
  try {
    const res = await Promise.race([
      f(href, { cache: "no-store", credentials: "omit", signal: ctl ? ctl.signal : undefined }),
      new Promise((resolve, reject) => { timer = setTimeout(() => { reject(new Error("timeout")); if (ctl) ctl.abort(); }, wait); }),
    ]);
    if (!res || !res.ok) return { ok: false, why: "status" };
    const text = await res.text();
    if (text.length > REMOTE_MAX_BYTES) return { ok: false, why: "too_large" };
    const data = JSON.parse(text);
    if (data && typeof data === "object" && !Array.isArray(data) && data.expires !== undefined && !(Date.parse(data.expires) > now())) {
      /* Past its expires date: the switches are over, on the device too. */
      try { if (storage) storage.removeItem(REMOTE_CACHE_KEY); } catch (e) { /* nothing kept */ }
      return { ok: true, kept: false, why: "expired" };
    }
    if (!validRemote(data, now())) return { ok: false, why: "invalid" };
    try { if (storage) storage.setItem(REMOTE_CACHE_KEY, JSON.stringify({ at: now(), data })); } catch (e) { return { ok: false, why: "storage" }; }
    return { ok: true, kept: true };
  } catch (e) {
    return { ok: false, why: e && e.message === "timeout" ? "timeout" : e instanceof SyntaxError ? "invalid" : "network" };
  } finally {
    clearTimeout(timer);
  }
}

export function defaultStorage() { try { return globalThis.localStorage || null; } catch (e) { return null; } }
