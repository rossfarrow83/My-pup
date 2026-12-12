/* When the app may ask the store for its rating prompt (ratingPrompt flag; docs/store-polish.md). Pure: no imports, no
   browser globals, so the rules can be checked on their own.

   The app never draws a rating prompt of its own and never asks "Are you enjoying the app?" first: it only asks the
   operating system to show the store's own prompt (Apple SKStoreReviewController / RequestReviewAction, Google Play
   In-App Review), which may decide to show nothing. Store rules this follows (checked December 2026, see the doc):
   - Apple App Store Review Guideline 5.6.1: use the provided API; custom review prompts are not allowed. Apple also
     shows the prompt at most 3 times in 365 days per app, whatever the app asks.
   - Google Play In-App Review: no questions before or while the card shows ("Do you like the app?", "Would you rate this
     app 5 stars?"), no button that triggers the API, not too often; Play has its own quota.
   So there is no gate on whether someone seems happy: the moment is chosen by what just happened in the app (a
   certificate earned, the test passed, a good day in the simulation), the same for everyone.

   Our own limits, stricter than the stores': never on the first run (the second launch at the earliest, and never in
   the session the first run happened in), never in a session where something went wrong, never while a trial is under
   way, never offline, at most once in 120 days and at most 3 times in any 365 days. */

export const RATING_KEY = "trialrun.rating.v1";
export const RATING_GAP_DAYS = 120;
export const RATING_MAX_PER_YEAR = 3;
export const RATING_MOMENTS = ["certificate", "test", "goodDay"];
const DAY = 864e5;

/* The record kept on the phone: { v, launches, firstAt, asked: [ms...] }. Anything else is read as a fresh record. */
export function ratingRecord(raw, now = Date.now()) {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const asked = Array.isArray(r.asked) ? r.asked.filter((t) => Number.isFinite(t) && t > 0 && t <= now + DAY).slice(-10) : [];
  return {
    v: 1,
    launches: Number.isInteger(r.launches) && r.launches >= 0 ? r.launches : 0,
    firstAt: Number.isFinite(r.firstAt) && r.firstAt > 0 ? r.firstAt : now,
    asked
  };
}

/* May the prompt be asked for now? ctx: { moment, firstRunThisSession, errorThisSession, trialUnderWay, offline,
   available }. Returns { ok, why } (why names the first rule that said no). */
export function ratingAllowed(rec, ctx, now = Date.now()) {
  const c = ctx || {};
  if (!RATING_MOMENTS.includes(c.moment)) return { ok: false, why: "not_a_moment" };
  if (!c.available) return { ok: false, why: "no_store_prompt" };
  if (!rec || rec.launches < 2 || c.firstRunThisSession) return { ok: false, why: "first_run" };
  if (c.errorThisSession) return { ok: false, why: "error" };
  if (c.trialUnderWay) return { ok: false, why: "trial" };
  if (c.offline) return { ok: false, why: "offline" };
  const asked = rec.asked || [];
  const lastAt = asked.length ? Math.max(...asked) : 0;
  if (lastAt && now - lastAt < RATING_GAP_DAYS * DAY) return { ok: false, why: "too_soon" };
  if (asked.filter((t) => now - t < 365 * DAY).length >= RATING_MAX_PER_YEAR) return { ok: false, why: "year_limit" };
  return { ok: true, why: "" };
}

/* Which positive moment happened between two snapshots of progress ({ cert, test, goodDayAt }), or "". Only a change
   seen while the app is open counts, so a certificate earned before the flag was on never triggers it. */
export function ratingMomentOf(before, after) {
  if (!before || !after) return "";
  if (after.cert && !before.cert) return "certificate";
  if (after.test && !before.test) return "test";
  if (after.goodDayAt && after.goodDayAt !== before.goodDayAt) return "goodDay";
  return "";
}
