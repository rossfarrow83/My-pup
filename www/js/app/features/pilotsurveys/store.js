/* The pilot surveys' own storage on the phone, who takes part, when the exit survey opens, and sending to the server
   (pilotSurveys flag; docs/pilot-surveys.md).

   trialrun.pilotsurveys.v1 = {
     since:  when this phone first saw a pilot code with accounts off (the start of the pilot without an account),
     entry / exit: { a: { answers as typed, by question id }, at: the question showing, started, done (ms),
                     dismissed: true once "Not now" was pressed on its offer, shown: true once its offer was shown,
                     synced: false (waiting), true (the server has it), "refused" (the server would not take it: kept here) }
   }
   Kept apart from the app's saved progress, so none of it is synced with the progress. Answers leave the phone only
   to the pilot_survey_responses table (0043), when accounts are configured and the person is signed in, once they
   press Finish; or in the file "Export my answers" makes. Never in usage statistics. */
import { cloudOn } from "../account.js";
import { pilotStore } from "../pilot/store.js";
import { certReady } from "../screens.js";
import { plainJson } from "../../core/i18n.js";
import { SURVEY_IDS, cleanAnswers, questionCount } from "./questions.js";
import { onOtherTab } from "../../core/tabs.js";

export const SURVEYS_KEY = "trialrun.pilotsurveys.v1";
export const DAY_MS = 86400000;

const blankSurvey = () => ({ a: {}, at: 0, started: 0, done: 0, dismissed: false, shown: false, synced: false });
let cache = null;
export function svStore() {
  if (cache) return cache;
  cache = { since: null };
  for (const s of SURVEY_IDS) cache[s] = blankSurvey();
  try {
    const d = JSON.parse(localStorage.getItem(SURVEYS_KEY) || "null");
    if (d && typeof d === "object") {
      cache.since = typeof d.since === "string" && !isNaN(Date.parse(d.since)) ? d.since : null;
      for (const s of SURVEY_IDS) {
        const x = d[s] && typeof d[s] === "object" ? d[s] : {};
        Object.assign(cache[s], {
          a: x.a && typeof x.a === "object" ? x.a : {},
          at: Number.isInteger(x.at) ? Math.max(0, Math.min(x.at, questionCount(s) - 1)) : 0,
          started: Number(x.started) || 0, done: Number(x.done) || 0,
          dismissed: x.dismissed === true, shown: x.shown === true,
          synced: x.synced === true || x.synced === "refused" ? x.synced : false
        });
      }
    }
  } catch (e) { /* nothing saved, or storage unavailable */ }
  return cache;
}
/* Another tab or window saved the answers (core/tabs.js): read them again. */
onOtherTab(SURVEYS_KEY, () => { cache = null; return true; });
export function svSave() {
  try { localStorage.setItem(SURVEYS_KEY, JSON.stringify(svStore())); return true; } catch (e) { return false; }
}
/* Deletes every answer on this phone (Me, "Delete my answers"). The offers stay dismissed. */
export function svForget() {
  const st = svStore();
  for (const s of SURVEY_IDS) st[s] = Object.assign(blankSurvey(), { dismissed: true, shown: st[s].shown });
  svSave();
}
export const hasAnswers = () => SURVEY_IDS.some((s) => { const x = svStore()[s]; return x.done || x.started || Object.keys(x.a).length; });

/* ---------- Who takes part ---------- */
/* A pilot participant: their account joined a pilot group with an invite code, or, with accounts switched off, a pilot
   code from a link waits on this phone (it cannot be used without an account, but the person was invited). */
export function isParticipant() {
  const p = pilotStore();
  if (p.joined) return true;
  return !cloudOn() && !!p.code;
}
/* The pilot's day 1 for this person: when their account joined (the server's time), or when this phone first saw the
   code with accounts off. Null when not taking part. */
export function pilotStart() {
  const p = pilotStore(), st = svStore();
  if (p.joined && p.joined.at && !isNaN(Date.parse(p.joined.at))) return Date.parse(p.joined.at);
  if (!isParticipant()) return null;
  if (!st.since) { st.since = new Date().toISOString(); svSave(); }
  return Date.parse(st.since);
}
/* config.js pilotExitDay: the pilot day the exit survey opens on (26 unless set; a whole number from 1 to 365). */
export function exitDay() {
  const v = Number((window.TR_CONFIG || {}).pilotExitDay);
  return Number.isInteger(v) && v >= 1 && v <= 365 ? v : 26;
}
/* The pilot day number today (day 1 is the day they joined). */
export function pilotDay(now = Date.now()) {
  const s = pilotStart(); if (s == null) return 0;
  const d0 = new Date(s); d0.setHours(0, 0, 0, 0);
  const d1 = new Date(now); d1.setHours(0, 0, 0, 0);
  return Math.round((d1 - d0) / DAY_MS) + 1;
}
/* The date the exit survey opens (ms), from the start and exitDay(). */
export function exitOpensAt() {
  const s = pilotStart(); if (s == null) return null;
  const d = new Date(s); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + exitDay() - 1);
  return d.getTime();
}
/* The exit survey opens on exitDay() or once the course is finished (the P-plate), whichever comes first. */
export const exitOpen = (now = Date.now()) => isParticipant() && (pilotDay(now) >= exitDay() || certReady());

/* ---------- The server ---------- */
const cloud = () => (window.TRCloud && TRCloud.enabled ? TRCloud : null);
function base() {
  const c = window.TR_CONFIG || {}, url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "";
  return /^https?:\/\/[^\s/]+(:\d+)?$/.test(url) && c.supabaseAnonKey ? { url, key: c.supabaseAnonKey } : null;
}
/* Accounts configured: answers go to the server once signed in. Without, they stay here (and Export my answers). */
export const serverConfigured = () => !!(cloud() && base());
export const signedIn = () => { const c = cloud(); return !!(c && c.user && c.user()); };

async function rest(method, path, body) {
  const b = base(), c = cloud();
  if (!b || !c) return { ok: false, code: "disabled" };
  if (navigator.onLine === false) return { ok: false, code: "offline" };
  let tok = null; try { tok = await c.accessToken(); } catch (e) { tok = null; }
  if (!tok || !tok.ok) return { ok: false, code: "not_signed_in" };
  let res;
  try {
    res = await fetch(b.url + "/rest/v1/" + path, { method, credentials: "omit", cache: "no-store",
      headers: { apikey: b.key, Authorization: "Bearer " + tok.token, Accept: "application/json", "Content-Type": "application/json", Prefer: "return=minimal" },
      body: body === undefined ? undefined : plainJson(body) });
  } catch (e) { return { ok: false, code: "network" }; }
  return { ok: res.ok, status: res.status, code: res.ok ? "" : "http_" + res.status };
}
/* The row as sent: choices, free text and the quote answer apart; no account id (the database sets it). */
export function svRow(survey, x, locale) {
  const c = cleanAnswers(survey, x.a);
  return { survey, answers: c.answers, free_text: c.free, quote_consent: survey === "exit" ? c.quote : null,
    locale: /^[a-z]{2}$/.test(locale || "") ? locale : "en",
    started_at: new Date(x.started || x.done).toISOString(), completed_at: new Date(x.done).toISOString() };
}
let busy = false;
/* Sends finished surveys the server does not have yet. A duplicate (already there) counts as sent; a refusal (not in a
   pilot group, or answers it will not take) keeps them here only. */
export async function svFlush(locale) {
  if (busy || !serverConfigured() || !signedIn()) return 0;
  busy = true;
  let sent = 0;
  try {
    for (const s of SURVEY_IDS) {
      const x = svStore()[s];
      if (!x.done || x.synced) continue;
      const r = await rest("POST", "pilot_survey_responses", svRow(s, x, locale));
      if (r.ok || r.status === 409) { x.synced = true; sent++; }
      else if (r.status === 400 || r.status === 401 || r.status === 403) x.synced = "refused";
      else break;
      svSave();
    }
  } finally { busy = false; }
  return sent;
}
/* Deletes this account's answers on the server (row-level security: only its own rows). */
export async function svDeleteServer() {
  if (!serverConfigured() || !signedIn()) return { ok: true, skipped: true };
  const r = await rest("DELETE", "pilot_survey_responses?survey=in.(entry,exit)");
  return { ok: r.ok };
}

/* ---------- Export my answers ---------- */
export function svExport(locale) {
  const st = svStore(), out = { exported_at: new Date().toISOString(), surveys: {} };
  for (const s of SURVEY_IDS) {
    const x = st[s]; if (!x.done && !x.started && !Object.keys(x.a).length) continue;
    const c = cleanAnswers(s, x.a);
    out.surveys[s] = { finished: !!x.done, started_at: x.started ? new Date(x.started).toISOString() : null, completed_at: x.done ? new Date(x.done).toISOString() : null,
      answers: c.answers, free_text: c.free, quote_consent: s === "exit" ? c.quote : null, sent_to_server: x.synced === true, locale: locale || "en" };
  }
  return out;
}
