/* Lifecycle messages: the plan (lifecycle flag; docs/lifecycle.md). Pure: no DOM, no storage, no clock of its own, so
   the tests can call it with any day.

   The plan is data (content/<locale>/lifecycle.json): steps with a kind (info, nudge, countdown, handoff), when they
   start (from: "start", a milestone such as "test_ready" or "certificate", or "arrival_date"), delayDays and showDays
   for the card, stopWhen (space-separated facts: once any is true the step stops for good) and a priority (lower
   first). One card shows at a time.

   Rules (the file's "rules"; the same numbers are in lifecycle_email_plan() in supabase/migrations/0031_lifecycle.sql
   for the emails):
     nudgeGapDays      a nudge card starts at most once in that many days (one nudge a week)
     ignoredAfterDays  a nudge shown that long without its button being used counts as ignored, and is put away
     stopAfterIgnored  after that many ignored (or dismissed) nudges in a row, no more nudges; turning messages back on
                       in Me starts again
   A dismissed info or hand-off card does not come back. The countdown comes back at its next stage (a week to go,
   tomorrow, today) so a dismissal on day 40 does not hide "tomorrow".

   facts: { start (ms), first_stop, test_ready, test_passed, certificate, arrival_set, arrived, companion (booleans),
            at: { test_ready, certificate } (ms first seen), arrival ("YYYY-MM-DD" or "") }
   st:    the stored state (index.js lcClean): { off, steps: { id: false }, dismissed: { id: key }, nudges: [...] } */

export const LC_DAY = 864e5;
export const LC_STEPS = ["welcome", "first_stop", "test_ready", "certificate", "countdown", "arrived"];
export const LC_FACTS = ["first_stop", "test_ready", "test_passed", "certificate", "arrival_set", "arrived", "companion"];
export const LC_RULES = { nudgeGapDays: 7, stopAfterIgnored: 3, ignoredAfterDays: 7, maxEmailsPerWeek: 2 };

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
/* Local midnight of a day ("YYYY-MM-DD" or ms). */
export function lcMidnight(v) {
  if (typeof v === "string") { const m = YMD.exec(v); if (!m) return NaN; return new Date(+m[1], +m[2] - 1, +m[3]).getTime(); }
  const d = new Date(v); d.setHours(0, 0, 0, 0); return d.getTime();
}
export const lcValidYmd = (v) => typeof v === "string" && YMD.test(v) && !isNaN(lcMidnight(v)) && lcYmd(lcMidnight(v)) === v;
export function lcYmd(ms) { const d = new Date(ms); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
/* Whole days from day a to day b (local calendar days, so a clock change does not shift them). */
export const lcDays = (a, b) => Math.round((lcMidnight(b) - lcMidnight(a)) / LC_DAY);

/* The rules, from the file, with the defaults for anything missing or odd. */
export function lcRules(plan) {
  const r = Object.assign({}, LC_RULES);
  const src = (plan && plan.rules) || {};
  for (const k of Object.keys(LC_RULES)) if (Number.isInteger(src[k]) && src[k] > 0 && src[k] < 400) r[k] = src[k];
  return r;
}
/* The steps of the plan that the app knows how to show. */
export function lcSteps(plan) {
  const items = (plan && Array.isArray(plan.items)) ? plan.items : [];
  return items.filter((s) => s && LC_STEPS.includes(s.id) && s.title && Number.isInteger(s.delayDays) && Number.isInteger(s.showDays) && s.showDays > 0);
}

/* The day a step counts from (ms, local midnight), or null when it has not started. */
export function lcAnchor(step, facts) {
  if (step.from === "start") return Number.isFinite(facts.start) && facts.start > 0 ? lcMidnight(facts.start) : null;
  if (step.from === "arrival_date") return lcValidYmd(facts.arrival) ? lcMidnight(facts.arrival) : null;
  const at = facts.at && facts.at[step.from];
  return Number.isFinite(at) && at > 0 ? lcMidnight(at) : null;
}
export const lcStopped = (step, facts) => String(step.stopWhen || "").split(/\s+/).filter(Boolean).some((f) => !!facts[f]);

/* The countdown's stage for a day: "far", "week" (2 to 7 days), "tomorrow", "today". */
export function lcStage(daysLeft) { return daysLeft <= 0 ? "today" : daysLeft === 1 ? "tomorrow" : daysLeft <= 7 ? "week" : "far"; }
/* What a dismissal of this step is remembered against: the countdown per arrival date and stage, others for good. */
export function lcDismissKey(step, facts, now) {
  if (step.kind !== "countdown") return "1";
  return facts.arrival + ":" + lcStage(lcDays(now, facts.arrival));
}

/* The nudge history: [{ id, at (ms first shown), acted (its button used), done (dismissed or ignored) }]. How many in a
   row (newest first) were ignored or dismissed, and when the newest started. */
export function lcNudgeState(nudges, rules, now) {
  const list = Array.isArray(nudges) ? nudges.slice().sort((a, b) => b.at - a.at) : [];
  let ignored = 0;
  for (const n of list) {
    if (n.acted) break;
    if (n.done || now - n.at >= rules.ignoredAfterDays * LC_DAY) ignored++;
  }
  return { ignored, last: list[0] || null };
}

/* Every step's state today: { step, due, why } where why says what keeps it back (off, not_started, not_yet, over,
   stopped, dismissed, gap, ignored, put_away). */
export function lcEvaluate(plan, facts, st, now) {
  const rules = lcRules(plan), out = [];
  const ns = lcNudgeState(st.nudges, rules, now);
  for (const step of lcSteps(plan)) {
    const r = { step, due: false, why: "" };
    out.push(r);
    if (st.off) { r.why = "off"; continue; }
    if (st.steps && st.steps[step.id] === false) { r.why = "step_off"; continue; }
    if (lcStopped(step, facts)) { r.why = "stopped"; continue; }
    const a = lcAnchor(step, facts);
    if (a == null) { r.why = "not_started"; continue; }
    const day = lcDays(a, now);
    if (day < step.delayDays) { r.why = "not_yet"; continue; }
    if (day >= step.delayDays + step.showDays) { r.why = "over"; continue; }
    if (st.dismissed && st.dismissed[step.id] === lcDismissKey(step, facts, now)) { r.why = "dismissed"; continue; }
    if (step.kind === "nudge") {
      const mine = (st.nudges || []).filter((n) => n.id === step.id).sort((x, y) => y.at - x.at)[0];
      const current = mine && !mine.done && !mine.acted && now - mine.at < rules.ignoredAfterDays * LC_DAY;
      if (!current) {
        if (ns.ignored >= rules.stopAfterIgnored) { r.why = "ignored"; continue; }
        if (ns.last && now - ns.last.at < rules.nudgeGapDays * LC_DAY) { r.why = mine && ns.last === mine ? "put_away" : "gap"; continue; }
      }
    }
    r.due = true;
  }
  return out;
}

/* The one card to show today (the due step with the lowest priority number), or null. */
export function lcPick(plan, facts, st, now) {
  const due = lcEvaluate(plan, facts, st, now).filter((x) => x.due).map((x) => x.step);
  due.sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
  return due[0] || null;
}

/* The phone reminders for the countdown (through features/notify, never a scheduler of its own): the step's device
   days ("7 1 0") at its hour, from now on. [{ days, at (ms) }]. */
export function lcDeviceTimes(plan, facts, st, now) {
  const step = lcSteps(plan).find((s) => s.kind === "countdown");
  if (!step || st.off || (st.steps && st.steps[step.id] === false) || !lcValidYmd(facts.arrival) || lcStopped(step, facts)) return [];
  const dev = step.device || {}, hour = Number.isInteger(dev.hour) && dev.hour >= 0 && dev.hour < 24 ? dev.hour : 9;
  const days = String(dev.days || "").split(/\s+/).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 60);
  const base = lcMidnight(facts.arrival), out = [];
  for (const d of [...new Set(days)].sort((a, b) => b - a)) {
    const day = new Date(base); day.setDate(day.getDate() - d); day.setHours(hour, 0, 0, 0);
    if (day.getTime() > now) out.push({ days: d, at: day.getTime() });
  }
  return out;
}
