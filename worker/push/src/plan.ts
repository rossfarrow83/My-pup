/* Who is reminded about which open moment, and when. Pure: no network, no clock of its own.

   Input: the rows of public.live_push_due(now), one per (open moment, member of the trial), each with the member's
   first name, whether they are on duty for that part of the day, their reminder choices, the hour where they are,
   which reminder they have already had (pinged) and their devices (subs).

   Rules (docs/live-households.md, "Reminders"):
   - The person on duty is reminded as soon as the moment opens. Their quiet hours do not apply: they are on duty.
   - Everyone else is reminded only if it is still not done after ESCALATE_AFTER_MIN minutes (never later than half
     the moment's window), and not in their quiet hours.
   - If nobody on duty can be reached (nobody is on duty, they turned reminders off or have no device), everyone
     else is reminded at once, still outside their quiet hours.
   - Nobody who turned live reminders off, or has no device, is reminded. Nobody is reminded twice for one moment
     (live_pings, claimed in the database before anything is sent). */

export interface Sub { id: string; platform: "web" | "apns" | "fcm"; endpoint: string; p256dh?: string | null; auth?: string | null }

export interface DueRow {
  trial_id: string;
  moment_id: string;
  kind: string;
  grp: string;
  at: string;
  win_min: number;
  user_id: string;
  first_name: string | null;
  on_duty: boolean;
  local_hour: number;
  reminders: boolean;
  quiet_from: number | null;
  quiet_to: number | null;
  pinged: string | null;
  subs: Sub[];
}

export type Stage = "duty" | "escalate";

export interface Ping {
  trial_id: string;
  moment_id: string;
  user_id: string;
  stage: Stage;
  kind: string;
  /** Minutes left in the moment's window, rounded up (at least 1). */
  left: number;
  win: number;
  /** First name of the person on duty, for the others' reminder ("Sam's turn"); null if nobody is on duty. */
  duty_name: string | null;
  has_duty: boolean;
  subs: Sub[];
}

/** Is this hour (0-23, where the person is) inside their quiet hours? from == to, or either missing, means none. */
export function inQuiet(hour: number, from: number | null, to: number | null): boolean {
  if (from == null || to == null || from === to) return false;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

/** Minutes after a moment opens before the others are reminded. */
export function escalateAfter(win: number, setting: number): number {
  const n = Number.isFinite(setting) && setting >= 0 ? setting : 10;
  return Math.min(n, Math.floor(win / 2));
}

export function plan(rows: DueRow[], now: Date, escalateMin: number): Ping[] {
  const byMoment = new Map<string, DueRow[]>();
  for (const r of rows) {
    const k = r.trial_id + "|" + r.moment_id;
    const list = byMoment.get(k);
    if (list) list.push(r); else byMoment.set(k, [r]);
  }
  const out: Ping[] = [];
  for (const list of byMoment.values()) {
    const first = list[0];
    const opened = Date.parse(first.at);
    if (!Number.isFinite(opened)) continue;
    const ends = opened + first.win_min * 60_000, t = now.getTime();
    if (t < opened || t >= ends) continue;
    const left = Math.max(1, Math.ceil((ends - t) / 60_000));
    const duty = list.find((r) => r.on_duty) || null;
    const reachable = (r: DueRow) => r.reminders && Array.isArray(r.subs) && r.subs.length > 0;
    const dutyReachable = !!duty && reachable(duty);
    const escalateNow = !dutyReachable || t >= opened + escalateAfter(first.win_min, escalateMin) * 60_000;
    const base = { trial_id: first.trial_id, moment_id: first.moment_id, kind: first.kind, left, win: first.win_min, duty_name: duty ? duty.first_name : null, has_duty: !!duty };
    for (const r of list) {
      if (r.pinged || !reachable(r)) continue;
      if (r.on_duty) { out.push({ ...base, user_id: r.user_id, stage: "duty", subs: r.subs }); continue; }
      if (!escalateNow || inQuiet(r.local_hour, r.quiet_from, r.quiet_to)) continue;
      out.push({ ...base, user_id: r.user_id, stage: "escalate", subs: r.subs });
    }
  }
  /* The people on duty first, so a busy run never leaves them for the next minute. Array sort is stable. */
  return out.sort((a, b) => (a.stage === "duty" ? 0 : 1) - (b.stage === "duty" ? 0 : 1));
}

/** Takes pings in order until their devices would go over the limit of sends for this run (at least one ping). */
export function fit(pings: Ping[], maxSends: number): Ping[] {
  const out: Ping[] = [];
  let n = 0;
  for (const p of pings) {
    if (out.length && n + p.subs.length > maxSends) break;
    out.push(p); n += p.subs.length;
  }
  return out;
}
