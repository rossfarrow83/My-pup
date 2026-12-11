/* The daily planner: which reminder or re-engagement emails to queue, from the facts email_reminder_candidates()
   returns (supabase/migrations/0006_email.sql). Runs once a day from the cron; the outbox's unique dedupe keys
   make a repeated run harmless.

   "Started but stalled": progress last saved N days ago and not passed.
     stalled_1   2 to 4 days idle
     stalled_2   5 to 11 days idle, only after stalled_1
     stalled_3   12 to 18 days idle, only after stalled_2
   Each goes at most once per person, ever. Coming back and stalling again carries on with the next one; nobody
   gets more than three. Windows (rather than "at least N days") mean someone who has been away for months is not
   suddenly sent the whole series, and a missed day or two of the cron is caught up.
   "Your puppy misses you" (reengage): marketing consent only, 21 to 365 days idle, after the reminders are over
   (or were never wanted), at most once every 90 days. */

export interface Candidate {
  user_id: string;
  last_active: string;
  passed: boolean;
  reminders: boolean;
  marketing: boolean;
  suppressed: boolean;
  sent: string[];
  last_reengage: string | null;
  locale: string;
}

export interface PlannedSend { template: string; user_id: string; locale: string; dedupe_key: string; due_at: string; expires_at: string }

const DAY = 86400000;
export const STEPS = [
  { template: "stalled_1", from: 2, to: 4, after: null },
  { template: "stalled_2", from: 5, to: 11, after: "stalled_1" },
  { template: "stalled_3", from: 12, to: 18, after: "stalled_2" }
] as const;
export const REENGAGE = { from: 21, to: 365, gapDays: 90 };

export function planReminders(cands: Candidate[], now: Date, opts: { remindersNeedConsent?: boolean } = {}): PlannedSend[] {
  const out: PlannedSend[] = [];
  const due = now.toISOString(), expires = new Date(now.getTime() + 2 * DAY).toISOString();
  for (const c of cands) {
    if (!c || c.passed || c.suppressed) continue;
    const last = Date.parse(c.last_active);
    if (!Number.isFinite(last)) continue;
    const idle = Math.floor((now.getTime() - last) / DAY);
    const sent = new Set(c.sent || []);
    const locale = /^[a-z]{2}(-[a-z]{2})?$/.test(c.locale || "") ? c.locale : "en";
    const reminders = c.reminders && (!opts.remindersNeedConsent || c.marketing);
    let planned = false;
    if (reminders) {
      for (const s of STEPS) {
        if (sent.has(s.template) || idle < s.from || idle > s.to || (s.after && !sent.has(s.after))) continue;
        out.push({ template: s.template, user_id: c.user_id, locale, dedupe_key: `${s.template}:${c.user_id}`, due_at: due, expires_at: expires });
        planned = true;
        break;
      }
    }
    if (planned || !c.marketing) continue;
    const remindersOver = !reminders || sent.has("stalled_3") || idle > STEPS[2].to;
    const lastRe = c.last_reengage ? Date.parse(c.last_reengage) : NaN;
    const gapOk = !Number.isFinite(lastRe) || now.getTime() - lastRe >= REENGAGE.gapDays * DAY;
    if (remindersOver && gapOk && idle >= REENGAGE.from && idle <= REENGAGE.to) {
      out.push({ template: "reengage", user_id: c.user_id, locale, dedupe_key: `reengage:${c.user_id}:${due.slice(0, 10)}`, due_at: due, expires_at: expires });
    }
  }
  return out;
}
