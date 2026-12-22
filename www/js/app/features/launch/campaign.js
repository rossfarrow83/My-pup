/* The launch kit's shared helpers (launchKit flag; docs/launch-kit.md), used by the app (features/launch/index.js) and by
   join.html (js/launch/join.js). No imports and no side effects: nothing here runs until one of them calls it.

   What is kept on this device, in trialrun.launch.v1, and why:
   - invite: a friend's invite code from a link (join.html?invite=CODE), so joining counts for them. Needed for what
     the person asked to do (join through that link), disclosed on the form, removable there ("Join without the
     invite"), dropped after 30 days or once used.
   - own: { code, key } after joining: the person's own invite code and the status key that shows their place. The key
     is a secret: only its hash is in the database.
   - tags: the campaign tags (utm_source, utm_medium, utm_campaign, utm_content) of the link they arrived by, ONLY when
     they agreed to usage statistics (trialrun.analytics.v1, js/telemetry.js). Without that, the tags stay in memory
     for this page load only and are never written to the device; join.html then offers its own unticked box.
     Dropped after 30 days. */
export const STORE_KEY = "trialrun.launch.v1";
export const ANALYTICS_KEY = "trialrun.analytics.v1";
export const ANALYTICS_VERSION = "analytics-1";   // js/telemetry.js VERSION
export const INVITE_RX = /^[A-HJ-NP-Z2-9]{10}$/;
export const KEY_RX = /^[A-Za-z0-9_-]{40,64}$/;
export const TAG_KEYS = ["source", "medium", "campaign", "content"];
const KEEP_DAYS = 30, DAY = 864e5;

/* A campaign tag as the database and the analytics catalogue take it: lower case, letters, digits and _ . : - only,
   at most 40 characters (the same cleaning as launch_tag() in 0042 and campaignTag() in the email Worker). */
export const cleanTag = (v) => (typeof v === "string" ? v.trim().toLowerCase().replace(/[^a-z0-9_.:-]+/g, "_").replace(/^[^a-z0-9]+/, "").slice(0, 40) : "");
export const cleanInvite = (v) => { const c = typeof v === "string" ? v.trim().toUpperCase() : ""; return INVITE_RX.test(c) ? c : ""; };

/* A tag that carries an email address (some mailing tools put the subscriber's address in utm_content or utm_term):
   cleaning would only turn the "@" into "_", so it is dropped instead. Never kept, sent or counted
   (docs/security-review-2.md #34). */
export const personalTag = (v) => typeof v === "string" && /@|%40|\uFF20/i.test(v);

/* What an address brings: { invite, tags } (tags null when there are none). */
export function readArrival(search) {
  let q; try { q = new URLSearchParams(search || ""); } catch (e) { return { invite: "", tags: null }; }
  const tags = {};
  for (const k of TAG_KEYS) { const raw = q.get("utm_" + k) || "", v = personalTag(raw) ? "" : cleanTag(raw); if (v) tags[k] = v; }
  return { invite: cleanInvite(q.get("invite") || ""), tags: Object.keys(tags).length ? tags : null };
}
/* The address without the invite code and campaign tags, for the address bar (they are read once, on arrival). */
export function strippedUrl(href) {
  try {
    const u = new URL(href), had = [...u.searchParams.keys()].some((k) => k === "invite" || /^utm_/.test(k));
    if (!had) return "";
    for (const k of [...u.searchParams.keys()]) if (k === "invite" || /^utm_/.test(k)) u.searchParams.delete(k);
    return u.pathname + (u.searchParams.toString() ? "?" + u.searchParams.toString() : "") + u.hash;
  } catch (e) { return ""; }
}

/* The app's usage statistics consent, as js/telemetry.js keeps it: true only when agreed with the current wording. */
export function analyticsConsent(storage) {
  try { const r = JSON.parse(storage.getItem(ANALYTICS_KEY) || "null"); return !!(r && r.version === ANALYTICS_VERSION && r.granted === true && r.id); } catch (e) { return false; }
}

const fresh = (at, now) => typeof at === "number" && now - at < KEEP_DAYS * DAY && at <= now + DAY;
/* The stored record, cleaned: anything malformed or older than 30 days is left out. */
export function readStore(storage, now = Date.now()) {
  let r = null; try { r = JSON.parse(storage.getItem(STORE_KEY) || "null"); } catch (e) { r = null; }
  const out = {};
  if (!r || typeof r !== "object") return out;
  if (cleanInvite(r.invite) && fresh(r.inviteAt, now)) { out.invite = cleanInvite(r.invite); out.inviteAt = r.inviteAt; }
  if (r.own && cleanInvite(r.own.code) && KEY_RX.test(r.own.key || "")) out.own = { code: cleanInvite(r.own.code), key: r.own.key, at: r.own.at };
  if (r.tags && typeof r.tags === "object" && fresh(r.tagsAt, now)) {
    const t = {}; for (const k of TAG_KEYS) { const v = cleanTag(r.tags[k]); if (v) t[k] = v; }
    if (Object.keys(t).length) { out.tags = t; out.tagsAt = r.tagsAt; }
  }
  return out;
}
export function writeStore(storage, rec) {
  try { if (Object.keys(rec).length) storage.setItem(STORE_KEY, JSON.stringify(rec)); else storage.removeItem(STORE_KEY); } catch (e) { /* kept for this visit only */ }
}

/* On arrival: the invite is kept (it is what the person came to do); the tags only with usage statistics consent.
   Returns { rec, tags }: the stored record and the tags for this page load (in memory whatever the consent). */
export function capture(storage, search, consent, now = Date.now()) {
  const a = readArrival(search), rec = readStore(storage, now);
  if (a.invite && (!rec.own || rec.own.code !== a.invite)) { rec.invite = a.invite; rec.inviteAt = now; }
  if (a.tags && consent) { rec.tags = a.tags; rec.tagsAt = now; }
  if (!consent) { delete rec.tags; delete rec.tagsAt; }   // agreed once, withdrawn since: the stored tags go too
  writeStore(storage, rec);
  return { rec, tags: a.tags || rec.tags || null, invite: a.invite };
}

/* The launch moment from config.js launchAt: { at, phase } with phase "none" (not set or not a date), "before" or "open". */
export function launchPhase(cfg, now = Date.now()) {
  const raw = cfg && typeof cfg.launchAt === "string" ? cfg.launchAt.trim() : "";
  const at = raw ? Date.parse(raw) : NaN;
  if (!isFinite(at)) return { at: null, phase: "none" };
  return { at, phase: now >= at ? "open" : "before" };
}
/* Days, hours and minutes left (rounded up to the minute). */
export function timeLeft(ms) {
  const m = Math.max(0, Math.ceil(ms / 60000));
  return { days: Math.floor(m / 1440), hours: Math.floor((m % 1440) / 60), minutes: m % 60 };
}
/* The invite link for a code: join.html?invite=CODE next to the site's address. */
export function inviteUrl(base, code) {
  try { const u = new URL("join.html", base); u.searchParams.set("invite", code); return u.href; } catch (e) { return ""; }
}
