/* Seasons calendar (seasons flag; docs/seasons.md): which seasonal events are on for a date and a place, which weekly
   challenge a week has, and the challenge streak. Pure functions of a local date string ("YYYY-MM-DD"): no imports, no
   clock, no state, so tests/seasons.js runs them in Node as well as in the app, and every phone that shows the same date
   shows the same thing, offline.

   Windows (month, day), inclusive, on the learner's own local date:
     bonfire    fireworks  24 Oct - 15 Nov  UK only (Halloween, Diwali in most years, Bonfire Night, weekend displays);
                                            Northern Ireland from 15 Oct, because Halloween is its main fireworks night
     newyear    fireworks  28 Dec - 2 Jan   everywhere (New Year's Eve)
     christmas  christmas   1 Dec - 31 Dec  everywhere
     summer     summer      1 Jun - 31 Aug  everywhere in the northern hemisphere; 1 Dec - end of Feb in New Zealand
   "UK" means the place chosen in the course is England, Scotland, Wales or Northern Ireland and the language is not
   German: German-speaking markets (and every other place) get the universal events only. The dates are a draft for
   the team (docs/seasons.md). */

export const SEASON_EVENTS = ["fireworks", "christmas", "summer"];
export const UK_NATIONS = ["eng", "sco", "wal", "ni"];
const SOUTH = ["nz"];

/* Weekly challenges, in rotation order. Changing this order changes which week has which challenge for everyone. */
export const WEEKLY_CHALLENGES = ["food-perfect", "daily-three", "fireworks-calm", "advert-perfect", "try-three"];

const pad2 = (n) => String(n).padStart(2, "0");
export const ymdOf = (d) => d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
export const validYmd = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && ymdOf(new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))) === s;
const parts = (ymd) => ymd.split("-").map(Number);
/* Days since 1 January 1970 (the same count as core/util.js dnum), and Monday-based weeks (core/util.js weekOf). */
export const dayNo = (ymd) => { const [y, m, d] = parts(ymd); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
export const weekNo = (ymd) => Math.floor((dayNo(ymd) + 3) / 7);
export const ymdOfDay = (n) => { const d = new Date(n * 864e5); return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate()); };
/* The Monday a week starts on. */
export const weekStart = (week) => ymdOfDay(week * 7 - 3);

/* ISO 8601 week label, such as "2026-W50" (for people and the docs; the app keys weeks by weekNo). */
export function isoWeek(ymd) {
  const n = dayNo(ymd), dow = ((n + 3) % 7 + 7) % 7;     /* 0 Monday ... 6 Sunday */
  const thursday = n - dow + 3, y = +ymdOfDay(thursday).slice(0, 4);
  const w = Math.floor((thursday - dayNo(y + "-01-01")) / 7) + 1;
  return y + "-W" + pad2(w);
}

/* The challenge for a week: the same for everyone, from the week number alone. */
export const challengeFor = (week) => WEEKLY_CHALLENGES[((week % WEEKLY_CHALLENGES.length) + WEEKLY_CHALLENGES.length) % WEEKLY_CHALLENGES.length];

/* Is the person on the UK calendar? */
export const ukCalendar = (place) => UK_NATIONS.includes(place && place.nation) && !/^de\b/.test((place && place.locale) || "");

function windowsFor(place) {
  const uk = ukCalendar(place), south = SOUTH.includes(place && place.nation);
  const w = [];
  if (uk) w.push({ id: "bonfire", season: "fireworks", from: place.nation === "ni" ? [10, 15] : [10, 24], to: [11, 15] });
  w.push({ id: "christmas", season: "christmas", from: [12, 1], to: [12, 31] });
  w.push({ id: "newyear", season: "fireworks", from: [12, 28], to: [1, 2] });
  w.push(south ? { id: "summer", season: "summer", from: [12, 1], to: [2, 29] } : { id: "summer", season: "summer", from: [6, 1], to: [8, 31] });
  return w;
}
const md = (m, d) => m * 100 + d;
function inside(ymd, w) {
  const [, m, d] = parts(ymd), x = md(m, d), a = md(...w.from), b = md(...w.to);
  return a <= b ? x >= a && x <= b : x >= a || x <= b;
}
/* A window's key, for its sticker: its id and the year it started in ("newyear-2026" runs into January 2027). */
function windowKey(ymd, w) {
  const [y, m, d] = parts(ymd), wraps = md(...w.from) > md(...w.to);
  return w.id + "-" + (wraps && md(m, d) <= md(...w.to) ? y - 1 : y);
}

/* The seasonal windows open on a date, for a place ({ nation, locale }), keeping only the events switched on
   (the seasonEvents flag, which the remote switches can narrow). [{ id, season, key }] (season: the event it belongs to), in calendar order. */
export function activeWindows(ymd, place, events = SEASON_EVENTS) {
  if (!validYmd(ymd)) return [];
  return windowsFor(place || {}).filter((w) => events.includes(w.season) && inside(ymd, w)).map((w) => ({ id: w.id, season: w.season, key: windowKey(ymd, w) }));
}
/* The events on (each once, even when two of its windows meet). */
export function activeEvents(ymd, place, events) {
  const out = [];
  for (const w of activeWindows(ymd, place, events)) if (!out.some((x) => x.season === w.season)) out.push(w);
  return out;
}

/* The challenge streak: the number of weeks with a challenge done. It only ever grows. A missed week pauses it, and
   the next challenge done carries it on: nothing is ever lost.
   state: "none" (none done yet), "week" (this week's is done), "going" (last week's was done), "paused" (a gap). */
export function challengeStreak(doneWeeks, week) {
  const ws = [...new Set((doneWeeks || []).map(Number).filter((w) => Number.isInteger(w) && w <= week))].sort((a, b) => a - b);
  if (!ws.length) return { n: 0, state: "none" };
  const last = ws[ws.length - 1];
  return { n: ws.length, state: last === week ? "week" : last === week - 1 ? "going" : "paused" };
}
