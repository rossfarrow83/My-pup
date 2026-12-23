/* Offline-first households: the merge rules (offlineHouseholds flag; docs/offline-households.md).

   Pure: no DOM, no storage, no clock. tests/offline-households.test.mjs runs it in Node, and the browser test's
   stand-in server (tests/offline-households.js) uses serverStep() as its server. The real server is live_replay() in
   supabase/migrations/0032_offline_households.sql, which applies the same rules one action at a time.

   An action: { cid, actor, kind, moment, payload, at }. cid is the id the phone gave it (unique per trial, the
   idempotency key); at is when it happened, in milliseconds, on the server's clock (serverTime()).

   The rules (deterministic: the result depends on the set of actions, never on the order they reach the server)
   1. Order. Actions are compared by time, then by client action id (plain character order), so two actions are never
      "at the same time".
   2. A moment (a meal, a toilet trip...) answered on two phones: both are recorded; the earliest counts, once. The
      later one is kept in the log as "also done" (kind moment_also) and changes nothing else.
   3. A part of the day on the rota (who is on duty) changed on two phones: the changes are replayed in time order. A
      change stands if the person making it was allowed to at that point (the household owner or whoever started the
      trial, or the person holding that part just before it); the last change that stands decides who holds it. A change
      that does not stand is kept in the log as superseded (kind cover_superseded), and its phone is told plainly.
      An accepted swap request hands the part to the person who said yes, at the time they said it.
   4. Nothing is dropped silently: every action reaches the log once (a second copy is a duplicate and changes nothing),
      or is refused with a reason the phone shows (a moment answered outside its window, a trial that has ended). */

export const CLOCK_GRACE_MS = 5000;           // phone clocks within this of the server's are taken as they are
export const MAX_AGE_MS = 12 * 3600 * 1000;    // the server refuses actions older than this (bad_time)
export const MOMENT_GRACE_MS = 2 * 60 * 1000;  // either side of a moment's window, for phone clocks slightly out
export const GROUPS = ["morning", "day", "evening", "night"];
/* Server answers that mean "try again later": the action stays in the queue. */
export const RETRY_CODES = ["offline", "network", "server", "session_expired", "too_many_requests", "unknown", "signed_out", "library_missing"];

/* Rule 1: the total order. */
export const cmp = (a, b) => (a.at - b.at) || (a.cid < b.cid ? -1 : a.cid > b.cid ? 1 : 0);
export const sorted = (list) => list.slice().sort(cmp);

/* The phone's time for an action, moved onto the server's clock. sentAt is the phone's clock when it sent the action,
   now the server's clock when it arrived: the difference is how far the phone's clock is out (plus the trip, which the
   grace ignores). Never later than now. Whole milliseconds, as the server keeps them. */
export function serverTime(at, sentAt, now) {
  const skew = now - sentAt;
  const t = Math.abs(skew) > CLOCK_GRACE_MS ? at + skew : at;
  return Math.floor(Math.min(t, now));
}

/* Who a rota change gives the part to. Rows the server wrote keep the person asked for in `asked` (`to` is then who
   holds the part after it); the phone's own actions and older rows have `to` only. */
export const target = (a) => { const p = a.payload || {}; return p.asked || p.to || null; };
export const isMoment = (a) => a.kind === "moment" || a.kind === "moment_also";
export const isCoverIntent = (a) => !!(a.payload && GROUPS.includes(a.payload.grp)) &&
  (a.kind === "cover" || a.kind === "cover_superseded" || (a.kind === "swap_answer" && a.payload.accept === true));

/* ---------- Rule 2: moments ---------- */
export const inWindow = (def, at) => at >= def.at - MOMENT_GRACE_MS && at <= def.at + def.win * 60000 + MOMENT_GRACE_MS;

/* { [moment id]: { counted: action, also: [actions] } }, from every answer to each moment. */
export function foldMoments(actions) {
  const out = {};
  for (const a of sorted(actions.filter(isMoment))) {
    const m = out[a.moment] || (out[a.moment] = { counted: null, also: [] });
    if (!m.counted) m.counted = a; else m.also.push(a);
  }
  return out;
}

/* ---------- Rule 3: the rota ---------- */
/* start: who held each part when the trial started; isOwner(uid): the household owner or the trial's starter.
   Returns { holder: { group: uid }, stands: { cid: true | false } (rota changes only), by: { group: the action that
   decided it } }. */
export function foldCover(start, actions, isOwner) {
  const holder = Object.assign({}, start), stands = {}, by = {};
  for (const a of sorted(actions.filter(isCoverIntent))) {
    const g = a.payload.grp;
    if (a.kind === "swap_answer") { holder[g] = a.actor; by[g] = a; continue; }
    const to = target(a), ok = !!to && (!!isOwner(a.actor) || holder[g] === a.actor);
    stands[a.cid] = ok;
    if (ok) { holder[g] = to; by[g] = a; }
  }
  return { holder, stands, by };
}

/* Everything at once: the state the household ends in, whatever order the actions arrived in. */
export function merge(start, actions, isOwner) {
  const moments = foldMoments(actions), cover = foldCover(start, actions, isOwner);
  return { moments, cover: cover.holder, stands: cover.stands };
}

/* ---------- The server, one action at a time (live_replay in 0032) ---------- */
export function serverState(start) { return { start: Object.assign({}, start), cover: Object.assign({}, start), log: [], seen: {}, done: {} }; }

/* Applies one action as live_replay() does. ctx: { isOwner(uid), moments: { id: { at, win } }, members: [uid] }.
   Returns the server's answer: { status: applied | already_done | superseded | duplicate, ... } or { error: code }. */
export function serverStep(s, a, ctx) {
  const seen = s.seen[a.cid];
  if (seen) return { status: "duplicate", seq: seen.seq, kind: seen.kind, holder: seen.payload && seen.payload.grp ? s.cover[seen.payload.grp] : undefined };
  const row = (kind, payload) => {
    const r = { seq: s.log.length + 1, kind, actor: a.actor, cid: a.cid, at: a.at, moment: kind.startsWith("moment") ? a.moment : null, payload };
    s.log.push(r); s.seen[a.cid] = r; return r;
  };
  const p = a.payload || {};
  if (a.kind === "moment") {
    const def = ctx.moments && ctx.moments[a.moment];
    if (!def) return { error: "moment_not_found" };
    if (!inWindow(def, a.at)) return { error: "window_closed" };
    const cur = s.done[a.moment], opt = +p.opt || 0;
    if (!cur || cmp(a, cur) < 0) {
      const r = row("moment", { opt });
      s.done[a.moment] = r;
      return { status: "applied", seq: r.seq, took_over_from: cur ? cur.actor : null };
    }
    const r = row("moment_also", { opt, counted: cur.actor });
    return { status: "already_done", done_by: cur.actor, done_at: cur.at, seq: cur.seq, recorded: r.seq };
  }
  if (a.kind === "cover") {
    const g = p.grp, to = p.to;
    if (!GROUPS.includes(g) || !to || (ctx.members && !ctx.members.includes(to))) return { error: "invalid_input" };
    const cand = { kind: "cover", actor: a.actor, cid: a.cid, at: a.at, payload: { grp: g, asked: to } };
    const f = foldCover(s.start, s.log.concat([cand]), ctx.isOwner), fin = f.holder[g];
    if (f.stands[a.cid] && (fin !== s.cover[g] || fin === to)) {
      const r = row("cover", { grp: g, to: fin, asked: to });
      s.cover[g] = fin;
      return { status: "applied", seq: r.seq, holder: fin };
    }
    const r = row("cover_superseded", { grp: g, asked: to, holder: fin });
    s.cover[g] = fin;
    const w = f.by[g];
    return { status: "superseded", seq: r.seq, holder: fin, by: w ? w.actor : null, at: w ? w.at : null };
  }
  if (a.kind === "swap_answer" && p.accept === true && GROUPS.includes(p.grp)) {
    const r = row("swap_answer", { grp: p.grp, accept: true, swap: p.swap || null });
    s.cover = foldCover(s.start, s.log, ctx.isOwner).holder;
    return { status: "applied", seq: r.seq };
  }
  return { error: "invalid_input" };
}

/* ---------- On the phone ---------- */
/* What the phone makes of the server's answer to one queued action:
   retry (keep it queued), synced, also (a moment someone else did first: recorded, counted once, for them),
   superseded (a rota change that did not stand), refused (the server said no for good). */
export function outcome(r) {
  if (!r || !r.ok) {
    const code = (r && r.error && r.error.code) || "unknown";
    return RETRY_CODES.includes(code) ? { type: "retry", code } : { type: "refused", code };
  }
  const res = r.result || {};
  if (res.status === "already_done") return { type: "also", by: res.done_by || null, name: res.name || null, at: Date.parse(res.done_at) || +res.done_at || null };
  if (res.status === "superseded") return { type: "superseded", holder: res.holder || null, by: res.by || null, at: Date.parse(res.at) || +res.at || null };
  if (res.status === "duplicate") {
    if (res.kind === "moment_also") return { type: "also", by: null, name: null, at: null };
    if (res.kind === "cover_superseded") return { type: "superseded", holder: res.holder || null, by: null, at: null };
  }
  return { type: "synced", took_over_from: res.took_over_from || null };
}

/* A log row from someone else that undoes what this phone did earlier, now that both are known.
   mine: { kind, moment, grp, to, at } as this phone sent it (applied). */
export function undoes(mine, row, me) {
  if (!mine || !row || row.actor === me) return false;
  const at = Date.parse(row.occurred_at) || +row.at || 0;
  if (at >= mine.at) return false;                   // a later change is just the next change, not a conflict
  if (mine.kind === "moment") return row.kind === "moment" && (row.moment_id || row.moment) === mine.moment;
  if (mine.kind === "cover") { const p = row.payload || {}; return row.kind === "cover" && p.grp === mine.grp && p.to !== mine.to; }
  return false;
}

/* A batch of log rows (catching up): for each moment only the last "moment" row in the batch decides who it counts
   for; the earlier ones are skipped (their seq is returned), so the phone does not credit someone for a moment and
   then take it back a row later. */
export function skipInBatch(rows) {
  const last = {}, skip = new Set();
  for (const a of rows) if (a.kind === "moment") { const k = a.moment_id || a.moment; if (last[k] != null) skip.add(last[k]); last[k] = a.seq; }
  return skip;
}
