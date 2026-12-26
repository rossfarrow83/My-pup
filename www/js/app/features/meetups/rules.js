/* Meet-ups, second version: the pure rules the screens use (docs/meetups.md). No page, no network: the database
   (0030_meetups2.sql) checks all of this again, so these only give people a clear message before anything is sent. */

/* The kinds of public place a meet-up can be at (meetups.venue_type). */
export const VENUE_TYPES = ["cafe", "community_hall", "park_entrance", "library"];

/* Phone reminders the day before use notification ids REMINDER_ID .. REMINDER_ID + REMINDER_MAX - 1
   (the live trial uses 41000-41999, the companion 43000-43099). */
export const REMINDER_ID = 45000;
export const REMINDER_MAX = 50;

/* A map search for the venue's name and town. Never coordinates, never anyone's location: the map site searches for
   the words, as if the person had typed them. */
export const mapLink = (venue, town) => "https://www.openstreetmap.org/search?query=" + encodeURIComponent([venue, town].filter(Boolean).join(", "));

/* The local date and time of a moment in a time zone (default the UK's): { month 1-12, minutes since midnight, day }. */
export function localParts(date, timeZone = "Europe/London") {
  const parts = {};
  try {
    for (const p of new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date)) parts[p.type] = p.value;
  } catch (e) { return null; }
  return { month: +parts.month, minutes: (+parts.hour % 24) * 60 + +parts.minute, day: parts.year + "-" + parts.month + "-" + parts.day };
}
const toMinutes = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "")); return m ? +m[1] * 60 + +m[2] : null; };

/* The daylight window for a date under meetup_rules(): { from: "09:00", to: "16:00" } or null (no limit). Winter is
   October to March, summer April to September, as in create_meetup. */
export function daylightWindow(rules, date) {
  if (!rules) return null;
  const p = localParts(date, rules.time_zone || "Europe/London"); if (!p) return null;
  const w = p.month >= 4 && p.month <= 9 ? rules.summer : rules.winter;
  return w && w.from && w.to ? w : null;
}

/* True when a meet-up starting at `start` and lasting `mins` minutes is inside the daylight window (or there is none). */
export function inDaylight(rules, start, mins) {
  const w = daylightWindow(rules, start); if (!w) return true;
  const tz = rules.time_zone || "Europe/London", a = localParts(start, tz), b = localParts(new Date(start.getTime() + mins * 60000), tz);
  if (!a || !b) return true;
  return a.day === b.day && a.minutes >= toMinutes(w.from) && b.minutes <= toMinutes(w.to);
}

/* How many Road stops are done in a row from the first (the organiser step asks for the first N). */
export function stopsInARow(stops, isDone) {
  let n = 0;
  for (const st of stops) { if (!isDone(st)) break; n++; }
  return n;
}

/* Upcoming meet-ups someone is going to, for reminders and the calendar file. */
export const goingSoon = (list, now = Date.now()) => (list || []).filter((m) => m.joined && m.status === "open" && m.approval === "approved" && new Date(m.starts_at).getTime() > now);

/* The phone reminders: one a day before each meet-up you are going to (only those still a day or more away). */
export function reminderList(list, words, now = Date.now()) {
  return goingSoon(list, now).map((m) => ({ m, at: new Date(m.starts_at).getTime() - 864e5 }))
    .filter((x) => x.at > now).sort((a, b) => a.at - b.at).slice(0, REMINDER_MAX)
    .map((x, i) => ({ id: REMINDER_ID + i, title: words.title(x.m), body: words.body(x.m), at: x.at, meetup: x.m.id }));
}

/* A calendar file (.ics) for one meet-up, with an alarm the day before. */
const utc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
const tx = (s) => String(s).replace(/[\\;,]/g, (c) => "\\" + c).replace(/\r?\n/g, "\\n");
const fold = (l) => (l.length <= 70 ? l : l.match(/.{1,70}/g).join("\r\n "));
export function icsFor(m, words, brand = "Pawprentice", now = Date.now()) {
  const start = new Date(m.starts_at).getTime();
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//" + brand + "//Meet-ups//EN", "BEGIN:VEVENT",
    "UID:meetup-" + m.id + "@trialrun", "DTSTAMP:" + utc(now), "DTSTART:" + utc(start), "DTEND:" + utc(start + m.duration_minutes * 60000),
    "SUMMARY:" + tx(m.title), "LOCATION:" + tx([m.venue, m.town].filter(Boolean).join(", ")), "DESCRIPTION:" + tx(words.description),
    "BEGIN:VALARM", "TRIGGER:-P1D", "ACTION:DISPLAY", "DESCRIPTION:" + tx(words.alarm), "END:VALARM",
    "END:VEVENT", "END:VCALENDAR"].map(fold).join("\r\n");
}
