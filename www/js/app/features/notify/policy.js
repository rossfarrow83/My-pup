/* Notifications policy (nativePush flag; docs/notifications.md). Pure: no DOM, no storage, no clock of its own, so
   it can be checked on its own. features/notify/index.js applies it to every local reminder before it is scheduled.

   Categories (NOTIFY_CATS), each switched on or off in Me:
     moments    training moments of a live trial (the puppy's, the simulation's or the kitten's)
     nights     night wakings during a live trial: the only reminders that may come in quiet hours
     handovers  household hand-overs: a moment that is someone else's turn, and the household's server reminders
     checkins   a check-in the person agreed to is due (checkins flag)
     seasonal   seasonal tips (seasons flag); nothing schedules these on the phone yet
     dates      the care dates the person entered in the companion (companion flag)
     lifecycle  the countdown to puppy day the person asked for in Me, Messages (lifecycle flag; docs/lifecycle.md)
     meetups    the day before a meet-up the person is going to (meetups flag; docs/meetups.md)
   Quiet hours (default 22:00 to 07:00): a reminder that falls in them moves to when they end if its window is still
   open then, and is dropped otherwise. Night wakings the person opted into are not moved.
   Daily cap (default 16): at most that many reminders on any one day; the most important kinds win (NOTIFY_PRI), then the
   earliest. */
export const NOTIFY_CATS = ["moments", "nights", "handovers", "checkins", "seasonal", "dates", "lifecycle", "meetups"];
export const NOTIFY_PRI = { nights: 0, moments: 1, handovers: 2, dates: 3, meetups: 4, checkins: 5, seasonal: 6, lifecycle: 7 };
export const NOTIFY_CAPS = [6, 10, 16, 24];
export const notifyDefaults = () => ({ cats: { moments: true, nights: false, handovers: true, checkins: true, seasonal: false, dates: true, lifecycle: true, meetups: true }, quiet: { from: 22, to: 7 }, cap: 16 });

const ymdOf = (ms) => { const d = new Date(ms); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

/* Is this moment (ms, local time) in quiet hours { from, to } (whole hours)? from == to, or null, means none. */
export function notifyInQuiet(ms, q) {
  if (!q || q.from == null || q.to == null || q.from === q.to) return false;
  const h = new Date(ms).getHours();
  return q.from < q.to ? h >= q.from && h < q.to : h >= q.from || h < q.to;
}
/* When the quiet hours around ms end. */
export function notifyQuietEnd(ms, q) {
  const d = new Date(ms); d.setHours(q.to, 0, 0, 0);
  if (d.getTime() <= ms) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/* items: [{ id, at (ms), win (minutes the reminder is still useful; default 60), cat, ... }]
   prefs: { cats, quiet, cap }. Returns the reminders to schedule, in time order, as copies; a moved one has
   at changed and shifted: true. Nothing in the past (before now). */
export function notifyPlan(items, prefs, now) {
  const p = Object.assign(notifyDefaults(), prefs || {}), cats = Object.assign(notifyDefaults().cats, p.cats || {});
  const out = [];
  for (const it of items || []) {
    if (!it || !Number.isFinite(it.at)) continue;
    const cat = NOTIFY_CATS.includes(it.cat) ? it.cat : "moments";
    if (cats[cat] === false) continue;
    const x = Object.assign({}, it, { cat });
    if (cat !== "nights" && notifyInQuiet(x.at, p.quiet)) {
      const end = notifyQuietEnd(x.at, p.quiet), until = x.at + (Number.isFinite(x.win) ? x.win : 60) * 60000;
      if (end >= until) continue;
      x.at = end; x.shifted = true;
    }
    if (x.at <= now) continue;
    out.push(x);
  }
  const cap = Number.isFinite(p.cap) && p.cap > 0 ? p.cap : 16, byDay = new Map();
  for (const x of out) { const k = ymdOf(x.at); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(x); }
  const keep = [];
  for (const list of byDay.values()) keep.push(...list.sort((a, b) => NOTIFY_PRI[a.cat] - NOTIFY_PRI[b.cat] || a.at - b.at).slice(0, cap));
  return keep.sort((a, b) => a.at - b.at || a.id - b.id);
}

/* A notification shown now (browser notifications while a tab is open): allowed by category and quiet hours, and
   under the cap given how many were shown today already. */
export function notifyAllowNow(cat, prefs, now, shownToday) {
  const p = Object.assign(notifyDefaults(), prefs || {}), cats = Object.assign(notifyDefaults().cats, p.cats || {});
  const c = NOTIFY_CATS.includes(cat) ? cat : "moments";
  if (cats[c] === false) return false;
  if (c !== "nights" && notifyInQuiet(now, p.quiet)) return false;
  return (shownToday || 0) < (Number.isFinite(p.cap) && p.cap > 0 ? p.cap : 16);
}
