/* The Trends section of the admin console's Pilot tab (admins only, with the pilot flag on;
   supabase/migrations/0046_pilot_trends.sql; docs/pilot-trends.md). English only, like the rest of the console.

   The database keeps one row of counts per pilot group per ISO week (Monday to Sunday, UTC): taken by the weekly
   pg_cron job on Sunday night, by a Worker's cron, or here with "Take snapshot now" (with a reason, in the audit log).
   Taking it again in the same week replaces that week's row. admin_pilot_snapshots() returns every snapshot, the
   same counts worked out now ("current", not saved) and whether the weekly job is scheduled.

   - Per group, and for all groups: a week-by-week table (joined, started and finished the trial, passed the test,
     feedback, entry and exit surveys), each cell with its change from the week before, then a "Now" row against
     last week; and a line chart of the first four. All groups adds the pilot-wide day-1 and day-7 return (usage
     statistics, as Insights counts them) and the feedback received each week as bars.
   - Charts follow the Insights tab's conventions (js/admin/insights.js): plain SVG in the page's colours, a title
     and description, a hover title on every point, a text label for every line; each line also has its own marker
     shape and dash pattern, so colour is never the only cue; the table is always shown with the chart.
   - CSV of the snapshots (week, group, measure, value): counts only, recorded in the audit log.
   - The weekly report's CSV (js/admin/pilot.js) gains this week against last week: weeklyDeltaRows below.
   The helpers are pure and exported for tests/pilot-trends.js. */
import { barsSvg } from "./insights.js";
import { day, esc, toCsv } from "./util.js";

const num = (v) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);
const pct = (n, d) => (d > 0 ? Math.round((100 * n) / d) + "%" : "–");
/* A change as text with its sign: "+2", "−1" or "0" (the sign carries the meaning, not a colour). */
export const signed = (v) => (v == null ? "" : v > 0 ? "+" + v : v < 0 ? "−" + Math.abs(v) : "0");
export const ALL = "all";
const keyOf = (cohortId) => (cohortId == null || cohortId === "" ? ALL : String(cohortId));

/* The table's columns: [key, heading]. The first four are drawn as lines. */
export const TREND_MEASURES = [
  ["joined", "Joined"], ["trial_started", "Started the trial"], ["trial_finished", "Finished the trial"], ["test_passed", "Passed the test"],
  ["feedback", "Feedback"], ["survey_entry", "Entry survey"], ["survey_exit", "Exit survey"]
];
const LINE_MEASURES = TREND_MEASURES.slice(0, 4);
/* Every measure a snapshot can hold (0046 pilot_snapshot_measures), in CSV order. */
export const ALL_MEASURES = ["joined", "with_progress", "trial_started", "trial_finished", "lesson_any", "lessons_all", "test_passed", "certificate",
  "feedback", "rated", "survey_entry", "survey_exit", "survey_both", "feedback_no_group",
  "installs_7_days", "return_cohort", "return_d1_eligible", "return_d1", "return_d7_eligible", "return_d7"];

/* ---------- Reading admin_pilot_snapshots() (pure) ---------- */
/* True when the answer is the function's (a stand-in or an older database may answer something else). */
export const isTrends = (d) => !!(d && typeof d === "object" && !Array.isArray(d) && Array.isArray(d.snapshots));
const weekOf = (s) => String((s && s.week) || "").slice(0, 10);
/* Group labels by key; "All groups" for the all-groups row. */
export function labels(d) {
  const out = new Map([[ALL, "All groups"]]);
  for (const c of (d && d.cohorts) || []) out.set(String(c.id), c.label);
  return out;
}
/* The keys in the order to show: each group (as the report orders them), then all groups. Groups with no snapshot and
   no current counts are left out. */
export function groupKeys(d) {
  if (!isTrends(d)) return [];
  const seen = new Set([...d.snapshots.map((s) => keyOf(s.cohort_id)), ...((d.current || []).map((c) => keyOf(c.cohort_id)))]);
  const order = ((d.cohorts || []).map((c) => String(c.id))).filter((k) => seen.has(k));
  for (const k of seen) if (k !== ALL && !order.includes(k)) order.push(k);
  if (seen.has(ALL)) order.push(ALL);
  return order;
}
/* One group's snapshots, oldest week first: [{ week, taken_on, via, counts }]. */
export function series(d, key) {
  if (!isTrends(d)) return [];
  return d.snapshots.filter((s) => keyOf(s.cohort_id) === key).map((s) => ({ week: weekOf(s), taken_on: s.taken_on, via: s.via, counts: s.counts || {} }))
    .sort((a, b) => a.week.localeCompare(b.week));
}
export function currentFor(d, key) {
  const c = ((d && d.current) || []).find((x) => keyOf(x.cohort_id) === key);
  return c ? c.counts || {} : null;
}
/* The latest week before this one that has snapshots (null if none): "last week" for the comparisons. */
export function lastWeek(d) {
  if (!isTrends(d)) return null;
  const now = String(d.week || "").slice(0, 10);
  const weeks = [...new Set(d.snapshots.map(weekOf))].filter((w) => !now || w < now).sort();
  return weeks.length ? weeks[weeks.length - 1] : null;
}
/* Feedback received in each snapshot's week: the change in the running total (the first week: its total). */
export function weeklyNew(rows, measure) {
  return rows.map((r, i) => ({ week: r.week, value: num(r.counts[measure]) - (i ? num(rows[i - 1].counts[measure]) : 0) }));
}

/* ---------- CSVs (pure) ---------- */
/* The snapshots: week, group, measure, value. Counts only: no feedback text, codes, accounts or emails. */
export const TRENDS_CSV_COLUMNS = ["week", "group", "measure", "value"];
export function trendsRows(d) {
  if (!isTrends(d)) return [];
  const lab = labels(d), out = [];
  for (const k of groupKeys(d)) for (const s of series(d, k)) for (const m of ALL_MEASURES) if (s.counts[m] != null) out.push([s.week, lab.get(k) || k, m, num(s.counts[m])]);
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}
export const trendsCsv = (d) => { const rows = trendsRows(d); return { text: toCsv(TRENDS_CSV_COLUMNS, rows), rows: rows.length }; };

/* For the weekly report's CSV (section, measure, group, value): last week's snapshot and this week's change against it,
   from the counts now. Nothing when there is no earlier week. */
export function weeklyDeltaRows(d) {
  const lw = lastWeek(d); if (!lw) return [];
  const lab = labels(d), out = [["vs_last_week", "last_week", "", lw]];
  for (const k of groupKeys(d)) {
    const before = (series(d, k).find((s) => s.week === lw) || {}).counts, now = currentFor(d, k);
    if (!before || !now) continue;
    for (const m of ALL_MEASURES) {
      if (now[m] == null && before[m] == null) continue;
      out.push(["last_week", m, lab.get(k) || k, num(before[m])]);
      out.push(["change_vs_last_week", m, lab.get(k) || k, num(now[m]) - num(before[m])]);
    }
  }
  return out;
}

/* ---------- A line chart (pure): weeks along, counts up ---------- */
/* Each line: its own class (colour), marker shape and dash, a label at its end, and a hover title on every point. */
const SHAPES = ["circle", "square", "triangle", "diamond"];
const DASH = ["", "7 4", "2 4", "10 4 2 4"];
function marker(shape, x, y, cls) {
  const r = 4.5, p = (pts) => `<polygon class="${cls}" points="${pts.map((v) => v.toFixed(1)).join(" ")}"/>`;
  if (shape === "square") return `<rect class="${cls}" x="${(x - r).toFixed(1)}" y="${(y - r).toFixed(1)}" width="${2 * r}" height="${2 * r}"/>`;
  if (shape === "triangle") return p([x, y - r - 1, x + r + 1, y + r, x - r - 1, y + r]);
  if (shape === "diamond") return p([x, y - r - 1.5, x + r + 1.5, y, x, y + r + 1.5, x - r - 1.5, y]);
  return `<circle class="${cls}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}"/>`;
}
/* A legend swatch: the line's dash and marker, drawn small (for the HTML legend beside the chart). */
export const swatch = (i) => `<svg class="pitr-sw" viewBox="0 0 34 14" width="34" height="14" aria-hidden="true" focusable="false"><line x1="1" x2="33" y1="7" y2="7" class="pitr-line pitr-s${i}"${DASH[i] ? ` stroke-dasharray="${DASH[i]}"` : ""}/>${marker(SHAPES[i], 17, 7, "pitr-pt pitr-s" + i)}</svg>`;
/* weeks: ["2027-01-11", ...]; lines: [{ label, values: [n, ...] }] (at most 4); opts: { percent, unit }. */
export function lineSvg(id, title, weeks, lines, opts = {}) {
  const W = 640, H = 220, L = 44, R = 150, T = 14, B = 34, pw = W - L - R, ph = H - T - B, n = weeks.length;
  const max = opts.percent ? 100 : Math.max(1, ...lines.flatMap((l) => l.values.map(num)));
  const x = (i) => L + (n <= 1 ? pw / 2 : (pw * i) / (n - 1)), y = (v) => T + ph - (ph * num(v)) / max;
  const fmt = (v) => (v == null ? "–" : opts.percent ? Math.round(num(v)) + "%" : String(num(v)));
  const grid = [0, 0.5, 1].map((f) => { const v = max * f, yy = y(v); return `<line x1="${L}" x2="${L + pw}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" class="${f ? "pitr-grid" : "iaxis"}"/><text x="${L - 6}" y="${(yy + 4).toFixed(1)}" text-anchor="end" class="inote">${esc(opts.percent ? Math.round(v) + "%" : Number.isInteger(v) ? v : v.toFixed(1))}</text>`; }).join("");
  const every = Math.max(1, Math.ceil(n / 6));
  const xl = weeks.map((w, i) => (i % every === 0 || i === n - 1 ? `<text x="${x(i).toFixed(1)}" y="${H - 12}" text-anchor="middle" class="inote">${esc(shortWeek(w))}</text>` : "")).join("");
  /* end labels, nudged apart so they never sit on top of each other */
  const ends = lines.map((l, i) => ({ i, y: y(l.values[l.values.length - 1] == null ? 0 : l.values[l.values.length - 1]) })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 15) ends[k].y = ends[k - 1].y + 15;
  const endY = Object.fromEntries(ends.map((e) => [e.i, e.y]));
  const body = lines.map((l, i) => {
    const pts = l.values.map((v, j) => [x(j), y(v), v, j]).filter((p) => p[2] != null);
    const path = pts.map((p, j) => `${j ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
    const last = l.values[l.values.length - 1];
    return `<g class="pitr-series">${pts.length > 1 ? `<path d="${path}" class="pitr-line pitr-s${i}"${DASH[i] ? ` stroke-dasharray="${DASH[i]}"` : ""}/>` : ""}
      ${pts.map((p) => `<g><title>${esc(`${l.label}, week of ${shortWeek(weeks[p[3]])}: ${fmt(p[2])}`)}</title>${marker(SHAPES[i], p[0], p[1], "pitr-pt pitr-s" + i)}</g>`).join("")}
      <text x="${L + pw + 10}" y="${(endY[i] + 4).toFixed(1)}" class="ilab pitr-end">${esc(l.label)} <tspan class="ival">${esc(fmt(last))}</tspan></text></g>`;
  }).join("");
  const desc = lines.map((l) => `${l.label}: ${l.values.map(fmt).join(", ")}`).join("; ") + (n ? ` (weeks of ${shortWeek(weeks[0])} to ${shortWeek(weeks[n - 1])})` : "");
  const legend = `<ul class="pitr-legend" aria-hidden="true">${lines.map((l, i) => `<li>${swatch(i)}<span>${esc(l.label)}</span></li>`).join("")}</ul>`;
  return `<figure class="ichart pitr-chart" id="${id}" tabindex="0" aria-labelledby="${id}-t"><figcaption id="${id}-t">${esc(title)}</figcaption>${legend}
    <svg viewBox="0 0 ${W} ${H}" style="max-width:${Math.round(W * 1.15)}px" role="img" aria-labelledby="${id}-t ${id}-d" preserveAspectRatio="xMinYMin meet"><desc id="${id}-d">${esc(desc)}</desc>${grid}${xl}${body}</svg>
    ${opts.note ? `<p class="small">${esc(opts.note)}</p>` : ""}</figure>`;
}
/* "11 Jan" for a week's Monday (UTC). */
export function shortWeek(w) {
  const d = new Date(String(w || "").slice(0, 10) + "T12:00:00Z");
  return isNaN(d) ? String(w || "") : d.toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
}

/* ---------- The section ---------- */
/* deps: { api, render, flash, download, ask }. */
export function createPilotTrends({ api, render, flash, download, ask }) {
  const TR = { data: null, loading: false, error: "" };

  function groupBlock(k, i, lab) {
    const rows = series(TR.data, k), now = currentFor(TR.data, k), lw = lastWeek(TR.data);
    const before = lw ? (rows.find((r) => r.week === lw) || {}).counts : null;
    const name = lab.get(k) || k, id = "pi-tr-" + i;
    const cell = (v, prev) => `<td class="num">${esc(num(v))}${prev != null ? ` <span class="small">${esc(signed(num(v) - num(prev)))}</span>` : ""}</td>`;
    const body = rows.map((r, j) => `<tr><th scope="row">${esc(day(r.week + "T12:00:00Z"))}</th>${TREND_MEASURES.map(([m]) => cell(r.counts[m], j ? rows[j - 1].counts[m] : null)).join("")}</tr>`).join("")
      + (now ? `<tr class="pitr-now"><th scope="row">Now <span class="small">(not saved)</span></th>${TREND_MEASURES.map(([m]) => cell(now[m], before ? before[m] : null)).join("")}</tr>` : "");
    const table = `<div class="ascroll"><table class="atable" id="${id}-table"><thead><tr><th scope="col">Week of</th>${TREND_MEASURES.map(([, h]) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead>
      <tbody>${body || `<tr><td colspan="${TREND_MEASURES.length + 1}">No snapshots yet.</td></tr>`}</tbody></table></div>`;
    const chart = rows.length ? lineSvg(id + "-chart", name + ": progress week by week", rows.map((r) => r.week), LINE_MEASURES.map(([m, h]) => ({ label: h, values: rows.map((r) => num(r.counts[m])) }))) : "";
    let extra = "";
    if (k === ALL && rows.length) {
      const rate = (r, a, b) => (num(r.counts[b]) > 0 ? (100 * num(r.counts[a])) / num(r.counts[b]) : null);
      const rcell = (c, a, b) => `<td class="num">${num(c[b]) ? `${esc(num(c[a]))} of ${esc(num(c[b]))} <span class="small">${esc(pct(num(c[a]), num(c[b])))}</span>` : "–"}</td>`;
      extra = `<h5 id="pi-tr-ret-h">Return after the first day (usage statistics, all groups)</h5>
        <p class="small">As the Insights tab counts them: installs that first opened the app since the first pilot group was made, and came back on day 1 or day 7, of those whose day 1 or day 7 has come. From people who agreed to usage statistics; never linked to accounts, so not split by group.</p>
        <div class="ascroll"><table class="atable" id="pi-tr-return"><thead><tr><th scope="col">Week of</th><th scope="col">Back on day 1</th><th scope="col">Back on day 7</th><th scope="col">Installs active, last 7 days</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><th scope="row">${esc(day(r.week + "T12:00:00Z"))}</th>${rcell(r.counts, "return_d1", "return_d1_eligible")}${rcell(r.counts, "return_d7", "return_d7_eligible")}<td class="num">${esc(num(r.counts.installs_7_days))}</td></tr>`).join("")}
          ${now ? `<tr class="pitr-now"><th scope="row">Now <span class="small">(not saved)</span></th>${rcell(now, "return_d1", "return_d1_eligible")}${rcell(now, "return_d7", "return_d7_eligible")}<td class="num">${esc(num(now.installs_7_days))}</td></tr>` : ""}</tbody></table></div>
        ${lineSvg("pi-tr-return-chart", "Return after the first day, week by week", rows.map((r) => r.week), [
          { label: "Day 1", values: rows.map((r) => rate(r, "return_d1", "return_d1_eligible")) }, { label: "Day 7", values: rows.map((r) => rate(r, "return_d7", "return_d7_eligible")) }], { percent: true, note: "A gap means no install had reached that day yet." })}
        ${barsSvg("pi-tr-fb-chart", "Feedback received each week (all groups, including people not in a group)", weeklyNew(rows.map((r) => ({ week: r.week, counts: { f: num(r.counts.feedback) + num(r.counts.feedback_no_group) } })), "f")
          .map((w) => ({ label: "Week of " + shortWeek(w.week), value: w.value })), { noteHead: "", width: 640 })}`;
    }
    return `<section class="pitr-group" aria-labelledby="${id}-h"><h4 id="${id}-h">${esc(name)}</h4>${table}${chart}${extra}</section>`;
  }

  function view() {
    const d = TR.data;
    const head = (buttons) => `<div class="row wrap"><h3 class="grow" id="pi-trends-h">Trends, week by week</h3>${buttons ? `<button class="btn ghost" data-act="pi-tr-take" id="pi-tr-take">Take snapshot now</button>${d && d.snapshots.length ? `<button class="btn ghost" data-act="pi-tr-csv" id="pi-tr-csv">Download trends CSV</button>` : ""}` : ""}</div>`;
    if (TR.loading && !d) return `<div class="card" id="pi-trends">${head(false)}<p class="loading" role="status">Loading…</p></div>`;
    if (!isTrends(d)) {
      return `<div class="card" id="pi-trends">${head(false)}<p class="small" id="pi-tr-missing">Weekly snapshots are not set up on the database yet${TR.error ? ` (${esc(TR.error)})` : ""}. Run migration 0046 (docs/pilot-trends.md); until then, download the CSV above on the same day each week.</p></div>`;
    }
    const lab = labels(d), keys = groupKeys(d), lw = lastWeek(d);
    const sched = d.scheduled ? "The weekly snapshot is scheduled for Sunday nights (21:47 UTC)." : d.pg_cron ? "pg_cron is installed but the weekly snapshot is not scheduled: run select public.pilot_snapshot_schedule(); in the SQL editor."
      : "Nothing takes a snapshot on its own (pg_cron is not installed): take one each week here, or see docs/pilot-trends.md.";
    return `<div class="card" id="pi-trends">${head(true)}
      <p class="small">One snapshot of the counts above per week (Monday to Sunday, UTC) for each group and for all groups. Taking one again in the same week replaces that week's. Counts only; nobody is named. <span id="pi-tr-sched">${esc(sched)}</span></p>
      ${d.snapshots.length ? `<p class="small" id="pi-tr-summary">${esc(new Set(d.snapshots.map(weekOf)).size)} week(s) saved, the latest taken on ${esc(day(String(d.snapshots.reduce((a, s) => (String(s.taken_on || "") > a ? String(s.taken_on) : a), "")).slice(0, 10) + "T12:00:00Z"))}.${lw ? ` "Now" is compared with the week of ${esc(day(lw + "T12:00:00Z"))}.` : ""} Each cell's small number is the change from the row above.</p>`
        : `<p id="pi-tr-none">No snapshots yet. The first is saved when the weekly job runs or when you take one now.</p>`}
      ${keys.map((k, i) => groupBlock(k, i, lab)).join("")}</div>`;
  }

  async function load() {
    TR.loading = true; TR.error = "";
    const r = await api.rpc("admin_pilot_snapshots", {});
    TR.loading = false;
    if (r.ok) TR.data = isTrends(r.data) ? r.data : null; else { TR.data = null; TR.error = r.error.message; }
  }

  const actions = {
    "pi-tr-take": async () => {
      const a = await ask({ title: "Take a snapshot now?", intro: "Saves this week's counts for every pilot group and for all groups (counts only). Taking it again this week replaces this week's snapshot; the weekly job does the same on Sunday night.",
        okLabel: "Take snapshot", reasonHint: "Required. It goes in the audit log with your name and the time." });
      if (!a) return;
      const r = await api.rpc("admin_take_pilot_snapshot", { p_reason: a.reason });
      if (!r.ok) return flash(r.error.message, "bad");
      if (r.data && r.data.skipped) flash("There are no pilot groups yet, so there is nothing to save.", "bad");
      else flash(`Saved this week's snapshot (${num(r.data && r.data.rows)} row(s)). Recorded in the audit log.`, "good");
      await load(); render();
    },
    "pi-tr-csv": async () => {
      const out = trendsCsv(TR.data); if (!out.rows) return;
      const r = await api.rpc("admin_pilot_snapshot_export", { p_rows: out.rows });
      if (!r.ok) return flash(r.error.message, "bad");
      download(`pawprentice-pilot-trends-${String(TR.data.generated_at || "").slice(0, 10)}.csv`, out.text, "text/csv;charset=utf-8");
      flash(`Downloaded ${out.rows} row(s) of weekly counts. The download is recorded in the audit log.`, "good");
    }
  };
  const reset = () => { TR.data = null; TR.error = ""; TR.loading = false; };
  return { TR, view, load, actions, reset, data: () => TR.data, deltaRows: () => weeklyDeltaRows(TR.data) };
}
