/* Outcome check-ins (the checkins flag, off by default; docs/outcomes.md): what is kept, when a check-in is due, and
   the link to the server. features/checkins/index.js is the screens.

   Kept on this phone under its own key (trialrun.checkins.v1), never in the synced progress, per species:
     consent  { at, version, emails, server, wording, synced }   null until the person says yes
     declined ms                                                   "No thanks" (the offer is not shown again)
     anchor   { kind: "arrival" | "certificate", date: "YYYY-MM-DD" }   what the waves count from
     answers  { 1: { ...answers, skipped, at, synced }, 6: ..., 12: ... }
     later    { wave: ms }                                         "Not now": the card comes back after this
   and arrival: "YYYY-MM-DD" when the companion said the puppy is home ("tr:puppy-arrived").

   The server (signed in, and only when the person agreed with the wording that says answers are sent): the database
   functions of supabase/migrations/0024_checkins.sql with the person's own session. Without an account nothing is
   ever sent: consent.server is false and the wording shown said so. */
import { plainJson } from "../../core/i18n.js";
import { S } from "../../core/state.js";
import { ymd } from "../../core/util.js";
import { onOtherTab } from "../../core/tabs.js";

export const CHECKIN_KEY = "trialrun.checkins.v1";
export const CONSENT_VERSION = "2026-12";
export const CI_WAVES = [1, 6, 12];
/* A wave's card shows from its day until the next wave's day (the last one for 3 months). */
const ENDS = { 1: 6, 6: 12, 12: 15 };
export const CI_SNOOZE_MS = 7 * 864e5;
export const CI_BEHAVIOURS = {
  dog: ["toileting", "chewing", "alone", "lead", "jumping", "mouthing", "barking", "reactive", "guarding", "fear", "recall", "other"],
  cat: ["litter", "scratching", "biting", "fear", "night", "aggression", "spraying", "alone", "other"]
};
export const CI_REASONS = ["rehomed", "returned", "died", "other"];

export const ciSpecies = () => (S && S.species === "cat" ? "cat" : "dog");
export const ciToday = () => ymd(new Date(Date.now()));
/* The companion's record ("Puppy's here", features/companion/store.js, key trialrun.companion.v1), read only: the day
   this species came home, or null. Read from storage so this module does not need the companion's code. */
export function ciCompanionArrival() {
  try {
    const d = JSON.parse(localStorage.getItem("trialrun.companion.v1") || "null"), p = d && d.pet;
    if (!p || (p.species === "cat" ? "cat" : "dog") !== ciSpecies() || !ciValidYmd(p.arrived)) return null;
    return p.arrived;
  } catch (e) { return null; }
}

/* ---------- Dates: calendar months, as PostgreSQL adds them (31 January + 1 month = 28 or 29 February) ---------- */
export function ciAddMonths(date, n) {
  const [y, m, d] = String(date).split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1)), last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return first.getUTCFullYear() + "-" + String(first.getUTCMonth() + 1).padStart(2, "0") + "-" + String(Math.min(d, last)).padStart(2, "0");
}
export const ciValidYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
/* An anchor date the server takes too: not in the future, not more than 13 months ago. */
export const ciAnchorOk = (s) => ciValidYmd(s) && s <= ciToday() && s >= ciAddMonths(ciToday(), -13);
export const ciYmdMs = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d, 12).getTime(); };
export const ciDueOf = (st, wave) => (st && st.anchor ? ciAddMonths(st.anchor.date, wave) : null);

/* ---------- The store ---------- */
let mem = null;
const blank = () => ({ consent: null, declined: 0, anchor: null, answers: {}, later: {} });
export function ciLoad() {
  if (mem) return mem;
  let d = null;
  try { d = JSON.parse(localStorage.getItem(CHECKIN_KEY) || "null"); } catch (e) { d = null; }
  mem = d && typeof d === "object" && d.v === 1 ? d : { v: 1 };
  for (const sp of ["dog", "cat"]) mem[sp] = Object.assign(blank(), mem[sp] && typeof mem[sp] === "object" ? mem[sp] : {});
  return mem;
}
/* Another tab or window saved the check-ins (core/tabs.js): read them again. */
onOtherTab(CHECKIN_KEY, () => { mem = null; return true; });
export function ciPersist() { try { localStorage.setItem(CHECKIN_KEY, JSON.stringify(ciLoad())); } catch (e) { /* this visit only */ } }
export const ciMine = () => ciLoad()[ciSpecies()];
export const ciConsented = () => !!ciMine().consent;

/* The wave that is open today and not answered (or skipped), or null. Only the latest open wave counts: a missed one
   is not asked later. snoozed: also null while "Not now" holds. */
export function ciOpenWave(st = ciMine(), now = Date.now(), snoozed = true) {
  if (!st.consent || !st.anchor) return null;
  const today = ymd(new Date(now));
  for (const w of CI_WAVES.slice().reverse()) {
    if (today < ciAddMonths(st.anchor.date, w)) continue;
    if (today >= ciAddMonths(st.anchor.date, ENDS[w])) return null;
    if (st.answers[w]) return null;
    if (snoozed && st.later[w] && st.later[w] > now) return null;
    return w;
  }
  return null;
}
/* The next check-in's date: the open one (today) or the first one still to come; null when all are past. */
export function ciNextDue(st = ciMine(), now = Date.now()) {
  if (!st.consent || !st.anchor) return null;
  const today = ymd(new Date(now)), open = ciOpenWave(st, now, false);
  if (open) return { wave: open, date: today };
  const w = CI_WAVES.find((x) => ciAddMonths(st.anchor.date, x) > today);
  return w ? { wave: w, date: ciAddMonths(st.anchor.date, w) } : null;
}

/* Answers as the person gave them, cleaned to the known codes; "no" keeps only the reason and the score. */
export function ciClean(a, species) {
  const pick = (v, list) => (list.includes(v) ? v : null), out = {};
  out.still_have = pick(a.still_have, ["yes", "no"]);
  if (out.still_have === "no") out.not_kept_reason = pick(a.not_kept_reason, CI_REASONS);
  else {
    out.vet_registered = pick(a.vet_registered, ["yes", "not_yet", "no"]);
    out.insured = pick(a.insured, ["yes", "no", "unsure"]);
    out.microchip_ok = pick(a.microchip_ok, ["yes", "no", "unsure"]);
    const b = (Array.isArray(a.behaviour) ? a.behaviour : []).filter((x) => x === "none" || CI_BEHAVIOURS[species].includes(x));
    out.behaviour = b.includes("none") ? ["none"] : b.length ? [...new Set(b)].sort() : null;
  }
  const c = Number(a.confidence);
  out.confidence = a.confidence !== null && a.confidence !== undefined && a.confidence !== "" && Number.isInteger(c) && c >= 0 && c <= 10 ? c : null;
  for (const k of Object.keys(out)) if (out[k] === null || out[k] === undefined) delete out[k];
  return out;
}

/* ---------- The server ---------- */
const cloud = () => (window.TRCloud && TRCloud.enabled ? TRCloud : null);
function base() {
  const c = window.TR_CONFIG || {}, url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "";
  return /^https?:\/\/[^\s/]+(:\d+)?$/.test(url) && c.supabaseAnonKey ? { url, key: c.supabaseAnonKey } : null;
}
/* Signed in, with somewhere to send to: the consent wording then says answers are sent. */
export const ciServerReady = () => { const c = cloud(); return !!(c && base() && c.user && c.user()); };
export async function ciRpc(name, args) {
  const b = base(), c = cloud();
  if (!b || !c) return { ok: false, code: "disabled" };
  if (navigator.onLine === false) return { ok: false, code: "offline" };
  let tok = null; try { tok = await c.accessToken(); } catch (e) { tok = null; }
  if (!tok || !tok.ok) return { ok: false, code: "not_signed_in" };
  let res;
  try {
    res = await fetch(b.url + "/rest/v1/rpc/" + name, { method: "POST", credentials: "omit", cache: "no-store",
      headers: { apikey: b.key, Authorization: "Bearer " + tok.token, Accept: "application/json", "Content-Type": "application/json" }, body: plainJson(args || {}) });
  } catch (e) { return { ok: false, code: "network" }; }
  let data = null; try { const text = await res.text(); data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (!res.ok) return { ok: false, code: data && typeof data.message === "string" ? data.message : "http_" + res.status };
  return { ok: true, data };
}
const LOCALE_RX = /^[a-z]{2}(-[a-z]{2})?$/;
export function ciEnrolArgs(st, species, locale) {
  return { p_species: species, p_anchor_kind: st.anchor.kind, p_anchor_date: st.anchor.date, p_emails: !!st.consent.emails,
    p_wording: st.consent.wording, p_version: st.consent.version, p_locale: LOCALE_RX.test(locale || "") ? locale : "en" };
}
/* Sends what has not reached the server yet: the consent (enrolment), then each answer. Answers the server cannot
   take (not due by its clock, a date it refuses) stay on this phone. Runs after each change and now and then. */
let busy = false, lastTry = 0;
export async function ciSync(locale, force) {
  if (busy || !ciServerReady() || (!force && Date.now() - lastTry < 60000)) return false;
  const d = ciLoad(), jobs = ["dog", "cat"].filter((sp) => d[sp].consent && d[sp].consent.server && (!d[sp].consent.synced || CI_WAVES.some((w) => d[sp].answers[w] && !d[sp].answers[w].synced)));
  if (!jobs.length) return false;
  busy = true; lastTry = Date.now();
  try {
    for (const sp of jobs) {
      const st = d[sp];
      if (!st.consent.synced) {
        const r = await ciRpc("checkin_enrol", ciEnrolArgs(st, sp, locale));
        if (r.ok) st.consent.synced = true;
        else if (r.code === "invalid_input") st.consent.synced = "refused";
        else continue;
        ciPersist();
      }
      if (st.consent.synced !== true) continue;
      for (const w of CI_WAVES) {
        const a = st.answers[w];
        if (!a || a.synced) continue;
        const body = a.skipped ? { skipped: true } : ciClean(a, sp);
        const r = await ciRpc("checkin_submit", { p_species: sp, p_wave: w, p_answers: body });
        if (r.ok) a.synced = true;
        else if (["not_due", "invalid_input", "not_enrolled"].includes(r.code)) a.synced = "kept_here";
        else break;
        ciPersist();
      }
    }
  } finally { busy = false; }
  return true;
}
