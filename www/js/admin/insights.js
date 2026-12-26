/* The admin console's Insights tab (admins only): how the closed pilot is going, from the first-party usage statistics
   (supabase/migrations/0014_analytics.sql, admin_insights) and the service's own records.

   Everything here is a count: no install ids, names or emails reach the page. Only people who agreed to usage
   statistics are counted (an "install" is one phone or browser that agreed), so the funnel is a lower bound and its
   steps are not strictly nested (someone may agree after finishing the first stop). Groups of fewer than 3 installs
   by species, place or language are merged by the database into one row.

   Charts are plain SVG with a hover title on each bar, a text label for every value and a "Show as a table" view, in
   the page's own colours (light and dark). The CSV holds the same counts and nothing else; each download is recorded
   in the audit log. Pure helpers (CSV, rows, SVG) are exported for tests/analytics.js. */
import { esc, toCsv } from "./util.js";

export const STEPS = [
  ["onboarding", "Started the first run"], ["first_stop", "Started the course (stop 1, or its two lessons)"], ["lesson", "Finished a lesson"],
  ["test", "Passed the test (all three parts)"], ["trial", "Finished a trial"], ["certificate", "P-plate ready (certificate)"], ["purchase", "Bought a pass"]
];
const PARTS = { theory: "Theory", hazards: "Hazard spotting", reading: "Reading the puppy" };
const SPECIES = { dog: "Puppy", cat: "Kitten" };
const SMALL = "_small";

/* A share as a whole percentage, or "–" when there is nothing to divide by. */
export const pct = (n, d) => (d > 0 ? Math.round((100 * n) / d) + "%" : "–");
const num = (v) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);
export const isoDay = (d) => d.toISOString().slice(0, 10);
export function lastDays(n, now = new Date()) {
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const from = new Date(to.getTime() - (n - 1) * 864e5);
  return { from: isoDay(from), to: isoDay(to) };
}
const segLabel = (dim, k) => (k === SMALL ? "Groups of fewer than 3 (merged)" : k === "unknown" ? "Not known" : dim === "species" ? SPECIES[k] || k : k);

/* The funnel as rows: { id, label, value, share } where share is of the first step. */
export function funnelRows(d) {
  const by = Object.fromEntries(((d && d.funnel) || []).map((s) => [s.step, num(s.installs)]));
  const top = by.onboarding || 0;
  return STEPS.map(([id, label]) => ({ id, label, value: by[id] || 0, note: pct(by[id] || 0, top) }));
}

/* Horizontal bars, one series. rows: [{ label, value, note }]. Returns a figure with the SVG and a table view. */
export function barsSvg(id, title, rows, opts = {}) {
  const max = Math.max(1, opts.max || 0, ...rows.map((r) => num(r.value)));
  // Narrow charts (in half-width cards) get a narrower drawing, so their text stays readable when scaled to fit.
  const W = opts.width || 640, LAB = W < 500 ? 140 : 210, END = W < 500 ? 96 : 120, H = 30, top = 6, h = top * 2 + rows.length * H, plot = W - LAB - END;
  const bars = rows.map((r, i) => {
    const y = top + i * H, w = Math.max(num(r.value) > 0 ? 4 : 0, Math.round((plot * num(r.value)) / max));
    const tip = `${r.label}: ${num(r.value)}${r.note ? " (" + r.note + ")" : ""}`;
    return `<g class="ibar-row"><title>${esc(tip)}</title>
      <text x="${LAB - 10}" y="${y + 19}" text-anchor="end" class="ilab">${esc(r.label)}</text>
      <rect x="${LAB}" y="${y + 5}" width="${plot}" height="18" rx="4" class="itrack"/>
      ${w ? `<rect x="${LAB}" y="${y + 5}" width="${w}" height="18" rx="4" class="ibar"/>` : ""}
      <text x="${LAB + w + 8}" y="${y + 19}" class="ival">${esc(num(r.value))}${r.note ? ` <tspan class="inote">${esc(r.note)}</tspan>` : ""}</text></g>`;
  }).join("");
  return `<figure class="ichart" id="${id}"><figcaption id="${id}-t">${esc(title)}</figcaption>
    <svg viewBox="0 0 ${W} ${h}" style="max-width:${Math.round(W * 1.15)}px" role="img" aria-labelledby="${id}-t ${id}-d" preserveAspectRatio="xMinYMin meet"><desc id="${id}-d">${esc(rows.map((r) => `${r.label}: ${num(r.value)}${r.note ? " (" + r.note + ")" : ""}`).join("; "))}</desc>${bars}</svg>
    ${tableView(id, ["", "Count", opts.noteHead || "Share"], rows.map((r) => [r.label, num(r.value), r.note || ""]))}</figure>`;
}

/* Columns over days (installs that sent anything that day). */
export function columnsSvg(id, title, days) {
  const W = 640, H = 170, B = 26, L = 34, plot = W - L - 8, n = Math.max(1, days.length);
  const max = Math.max(1, ...days.map((d) => num(d.installs)));
  const cw = plot / n, bw = Math.max(2, cw - 2);
  const cols = days.map((d, i) => {
    const v = num(d.installs), bh = Math.round(((H - B - 14) * v) / max), x = L + i * cw;
    return `<g><title>${esc(d.day)}: ${v} install(s)</title><rect x="${x.toFixed(1)}" y="${H - B - bh}" width="${bw.toFixed(1)}" height="${Math.max(bh, v ? 2 : 0)}" rx="${bw > 8 ? 3 : 1}" class="ibar"/><rect x="${x.toFixed(1)}" y="8" width="${cw.toFixed(1)}" height="${H - B - 8}" fill="transparent"/></g>`;
  }).join("");
  const axis = `<line x1="${L}" x2="${W - 8}" y1="${H - B}" y2="${H - B}" class="iaxis"/><text x="${L - 6}" y="16" text-anchor="end" class="inote">${max}</text><text x="${L - 6}" y="${H - B}" text-anchor="end" class="inote">0</text>
    ${days.length ? `<text x="${L}" y="${H - 8}" class="inote">${esc(days[0].day)}</text><text x="${W - 8}" y="${H - 8}" text-anchor="end" class="inote">${esc(days[days.length - 1].day)}</text>` : ""}`;
  return `<figure class="ichart" id="${id}"><figcaption id="${id}-t">${esc(title)}</figcaption>
    <svg viewBox="0 0 ${W} ${H}" style="max-width:${Math.round(W * 1.4)}px" role="img" aria-labelledby="${id}-t" preserveAspectRatio="xMinYMin meet">${axis}${cols}</svg>
    ${days.length ? "" : `<p class="small">Nothing in this period.</p>`}${tableView(id, ["Day (UTC)", "Installs"], days.map((d) => [d.day, num(d.installs)]))}</figure>`;
}
function tableView(id, head, rows) {
  return `<details class="itable"><summary>Show as a table</summary><table class="atable" id="${id}-table"><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td class="num">${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join("")}</tr>`).join("")}</tbody></table></details>`;
}

/* The CSV: section, measure, group, value. Counts only. */
export const CSV_COLUMNS = ["section", "measure", "group", "value"];
export function insightsRows(d) {
  if (!d) return [];
  const out = [], add = (s, m, g, v) => out.push([s, m, g == null ? "" : g, v == null ? "" : v]);
  add("period", "from", "", d.from); add("period", "to", "", d.to);
  add("overview", "installs", "", d.installs); add("overview", "events", "", d.events);
  for (const r of funnelRows(d)) add("funnel", r.id, "", r.value);
  const fa = d.first_action || {}; add("first_action", "installs", "", fa.installs); add("first_action", "median_seconds", "", fa.median_seconds); add("first_action", "p75_seconds", "", fa.p75_seconds);
  for (const [k, v] of Object.entries(d.retention || {})) add("retention", k, "", v);
  for (const p of d.tests || []) { add("tests", "done", p.part, p.done); add("tests", "passed", p.part, p.passed); }
  for (const sec of ["paywall", "partners", "ai", "sim"]) for (const [k, v] of Object.entries(d[sec] || {})) add(sec, k, "", v);
  for (const g of d.sim_grades || []) add("sim_grades", "decisions", g.grade, g.n);
  for (const p of d.sim_perf || []) { add("sim_perf", "reports", p.device, p.n); add("sim_perf", "median_fps", p.device, p.median_fps); }
  for (const dim of ["species", "place", "locale"]) for (const s of (d.segments || {})[dim] || []) for (const [k, v] of Object.entries(s)) if (k !== "k") add("by_" + dim, k, s.k, v);
  for (const x of d.daily || []) add("daily", "installs", x.day, x.installs);
  const rec = d.records || {};
  for (const k of ["certificates_issued", "partner_invites_created", "partner_invites_accepted", "partner_joins"]) add("records", k, "", rec[k]);
  for (const p of rec.passes || []) add("records", "passes", p.channel, p.n);
  return out;
}
export const insightsCsv = (d) => { const rows = insightsRows(d); return { text: toCsv(CSV_COLUMNS, rows), rows: rows.length }; };

/* The tab. deps: { api (js/admin/api.js instance), render(), flash(msg, kind), download(name, text, type),
   msg() (the console's message line) }. */
export function createInsights({ api, render, flash, download, msg }) {
  const IN = Object.assign({ data: null, loading: false, error: "" }, lastDays(30));
  const tile = (id, n, label, extra) => `<div class="tile" id="${id}"><b>${n == null || n === "" ? "–" : esc(n)}</b><span>${esc(label)}</span>${extra ? `<span class="small">${extra}</span>` : ""}</div>`;
  const segTable = (dim, title, rows) => `<div class="card"><h3>${esc(title)}</h3><table class="atable" id="in-by-${dim}"><thead><tr><th scope="col">${dim === "species" ? "Species" : dim === "place" ? "Place" : "Language"}</th>
      ${["Installs", "Started", "First stop", "Lesson", "Test", "Trial", "Certificate", "Pass"].map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((s) => `<tr><th scope="row">${esc(segLabel(dim, s.k))}</th>${["installs", "onboarding", "first_stop", "lesson", "test", "trial", "certificate", "purchase"].map((k) => `<td class="num">${esc(num(s[k]))}${k !== "installs" && k !== "onboarding" ? ` <span class="small">${pct(num(s[k]), num(s.installs))}</span>` : ""}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="9">Nothing in this period</td></tr>`}</tbody></table></div>`;

  function view() {
    const d = IN.data;
    const filters = `<form class="row wrap ifilters" data-form="insights" aria-label="Date range" novalidate><div class="field"><label for="in-from">From</label><input type="date" id="in-from" value="${esc(IN.from)}" max="${esc(IN.to)}"></div>
      <div class="field"><label for="in-to">To</label><input type="date" id="in-to" value="${esc(IN.to)}" min="${esc(IN.from)}"></div>
      <button class="btn" type="submit">Show</button><span class="acts">${[7, 30, 90].map((n) => `<button class="btn ghost" type="button" data-act="in-preset" data-days="${n}">Last ${n} days</button>`).join("")}</span></form>`;
    const head = `<div class="row wrap"><h2 class="grow">Insights</h2>${d ? `<button class="btn ghost" data-act="in-csv" id="in-csv">Download CSV (counts only)</button>` : ""}</div>
      <p class="small">Counts from people who agreed to usage statistics, by install (one phone or browser), in UTC days. Steps are not strictly nested: someone may agree after a step. Groups of fewer than 3 installs are merged. "From the service's records" counts what the service keeps anyway (certificates, passes, partner invites), whatever people chose.</p>
      ${msg ? msg() : ""}${filters}${IN.error ? `<p class="alert" role="alert" id="in-error">${esc(IN.error)}</p>` : ""}`;
    if (IN.loading || !d) return head + (IN.error ? "" : `<p class="loading" role="status">Loading…</p>`);
    const fa = d.first_action || {}, ret = d.retention || {}, pw = d.paywall || {}, pa = d.partners || {}, ai = d.ai || {}, sim = d.sim || {}, rec = d.records || {};
    const seg = d.segments || {};
    return head + `<p class="small" id="in-range">${esc(d.from)} to ${esc(d.to)}: ${esc(num(d.installs))} install(s), ${esc(num(d.events))} event(s).</p>
      <section class="tiles" aria-label="Overview">
        ${tile("in-installs", num(d.installs), "installs that agreed and used the app")}
        ${tile("in-first", fa.median_seconds == null ? "–" : fa.median_seconds + " s", "median time to first action", fa.installs ? `75% within ${esc(fa.p75_seconds)} s; ${esc(fa.installs)} install(s)` : "")}
        ${tile("in-d1", pct(num(ret.d1), num(ret.d1_eligible)), "came back on day 1", `${esc(num(ret.d1))} of ${esc(num(ret.d1_eligible))}`)}
        ${tile("in-d7", pct(num(ret.d7), num(ret.d7_eligible)), "came back on day 7", `${esc(num(ret.d7))} of ${esc(num(ret.d7_eligible))}`)}
        ${tile("in-lessons", num(d.lessons_completed), "lessons finished")}
        ${tile("in-certs", num(d.certificate_issued), "installs with an online certificate")}</section>
      <div class="card">${barsSvg("in-funnel", "Funnel: installs reaching each step (share of those who started)", funnelRows(d))}</div>
      <div class="agrid two">
        <div class="card">${barsSvg("in-retention", "Return after the first day", [
          { label: "Started in period", value: num(ret.cohort), note: "" },
          { label: "Back on day 1", value: num(ret.d1), note: pct(num(ret.d1), num(ret.d1_eligible)) + " of " + num(ret.d1_eligible) },
          { label: "Back on day 7", value: num(ret.d7), note: pct(num(ret.d7), num(ret.d7_eligible)) + " of " + num(ret.d7_eligible) }]
          /* 0047: back on any day from 1 to 7 (the research plan says which of the two it reads; docs/analytics.md) */
          .concat(ret.d1_7 == null ? [] : [{ label: "Back on any day 1 to 7", value: num(ret.d1_7), note: pct(num(ret.d1_7), num(ret.d7_eligible)) + " of " + num(ret.d7_eligible) }]), { width: 380 })}
          <p class="small">Only people whose day 1 or day 7 has already come are counted for each. "Day 7" is exactly the seventh day after the first; "any day 1 to 7" is coming back at least once in that week.</p></div>
        <div class="card"><h3>Test pass rate</h3><table class="atable" id="in-tests"><thead><tr><th scope="col">Part</th><th scope="col">Attempts</th><th scope="col">Passed</th><th scope="col">Pass rate</th></tr></thead>
          <tbody>${(d.tests || []).map((p) => `<tr><th scope="row">${esc(PARTS[p.part] || p.part)}</th><td class="num">${esc(num(p.done))}</td><td class="num">${esc(num(p.passed))}</td><td class="num">${pct(num(p.passed), num(p.done))}</td></tr>`).join("")}</tbody></table>
          <p class="small">${esc(num((d.funnel || []).find((s) => s.step === "test")?.installs))} install(s) passed all three parts.</p></div></div>
      <div class="agrid two">
        <div class="card">${barsSvg("in-paywall", "Paywall views to purchases (installs)", [
          { label: "Saw the paywall", value: num(pw.shown_installs), note: num(pw.shown) + " views" },
          { label: "Started checkout", value: num(pw.started_installs), note: pct(num(pw.started_installs), num(pw.shown_installs)) },
          { label: "Bought a pass", value: num(pw.completed_installs), note: pct(num(pw.completed_installs), num(pw.shown_installs)) }], { width: 380 })}</div>
        <div class="card">${barsSvg("in-partners", "Partner invites (installs)", [
          { label: "Opened an invite", value: num(pa.opened), note: "" },
          { label: "Joined the group", value: num(pa.joined), note: pct(num(pa.joined), num(pa.opened)) },
          { label: "Shares progress", value: num(pa.sharing), note: pct(num(pa.sharing), num(pa.opened)) }], { width: 380 })}</div></div>
      <h3>AI helper</h3><section class="tiles" aria-label="AI helper" id="in-ai">
        ${tile("in-ai-q", num(ai.questions), "questions asked", `${esc(num(ai.installs))} install(s)`)}${tile("in-ai-ok", num(ai.answered), "answered", `${esc(num(ai.failed))} failed or timed out`)}
        ${tile("in-ai-vet", num(ai.vet_or_emergency), "answers flagged vet or emergency")}${tile("in-ai-consent", num(ai.consent_yes), "agreed to the AI helper", `${esc(num(ai.consent_no))} withdrew`)}
        ${tile("in-ai-rep", num(ai.reported), "answers reported")}</section>
      <h3>Simulation</h3><section class="tiles" aria-label="Simulation" id="in-sim">
        ${tile("in-sim-s", num(sim.sessions), "sessions started", `${esc(num(sim.installs))} install(s); ${esc(num(sim.session_ends))} ended`)}
        ${tile("in-sim-t", sim.median_real_seconds == null ? "–" : Math.round(num(sim.median_real_seconds) / 60) + " min", "median session length")}
        ${tile("in-sim-a", num(sim.accidents), "accidents", `${esc(num(sim.accidents_signalled))} signalled first; ${esc(num(sim.accidents_punished))} punished`)}
        ${tile("in-sim-m", pct(num(sim.marks_hit), num(sim.marks_hit) + num(sim.marks_late)), "marks on time", `${esc(num(sim.marks_hit))} on time, ${esc(num(sim.marks_late))} late`)}
        ${tile("in-sim-h", num(sim.hints), "hints shown", `${esc(num(sim.hints_resolved))} acted on`)}
        ${tile("in-sim-v", num(sim.vet_calls), "vet calls", `${esc(num(sim.vet_calls_needed))} needed`)}</section>
      <div class="agrid two"><div class="card">${barsSvg("in-grades", "Simulation decisions by grade", (d.sim_grades || []).map((g) => ({ label: g.grade, value: num(g.n), note: pct(num(g.n), num(sim.decisions)) })), { width: 380 })}</div>
        <div class="card"><h3>Simulation frame rate by device</h3><table class="atable" id="in-perf"><thead><tr><th scope="col">Device</th><th scope="col">Reports</th><th scope="col">Median frames a second</th></tr></thead>
          <tbody>${(d.sim_perf || []).map((p) => `<tr><th scope="row">${esc(p.device)}</th><td class="num">${esc(num(p.n))}</td><td class="num">${esc(p.median_fps)}</td></tr>`).join("") || `<tr><td colspan="3">None in this period</td></tr>`}</tbody></table></div></div>
      ${segTable("species", "By species", seg.species || [])}${segTable("place", "By place", seg.place || [])}${segTable("locale", "By language", seg.locale || [])}
      <div class="card">${columnsSvg("in-daily", "Installs active each day", d.daily || [])}</div>
      <div class="card" id="in-records"><h3>From the service's records</h3><p class="small">Not usage statistics: what the service keeps to work (no names here). Test purchases and admin grants are left out.</p>
        <dl class="adl"><dt>Certificates issued online</dt><dd>${esc(num(rec.certificates_issued))}</dd>
          <dt>Passes bought</dt><dd>${(rec.passes || []).map((p) => `${esc(p.channel)}: ${esc(num(p.n))}`).join(", ") || "0"}</dd>
          <dt>Partner invites made</dt><dd>${esc(num(rec.partner_invites_created))}</dd><dt>Partner invites accepted</dt><dd>${esc(num(rec.partner_invites_accepted))}</dd>
          <dt>Joined a partner group</dt><dd>${esc(num(rec.partner_joins))}</dd></dl></div>`;
  }

  async function load() {
    IN.loading = true; IN.error = ""; render();
    const r = await api.rpc("admin_insights", { p_from: IN.from, p_to: IN.to });
    IN.loading = false;
    if (r.ok) IN.data = r.data || null; else { IN.data = null; IN.error = r.error.message; }
    render();
  }
  const valid = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
  function setRange(from, to) {
    if (!valid(from) || !valid(to) || from > to) { IN.error = "Choose a start date on or before the end date."; render(); return false; }
    if ((Date.parse(to) - Date.parse(from)) / 864e5 > 400) { IN.error = "Choose at most 400 days."; render(); return false; }
    IN.from = from; IN.to = to; return true;
  }
  const actions = {
    "in-preset": (b) => { const r = lastDays(Number(b.dataset.days) || 30); if (setRange(r.from, r.to)) load(); },
    "in-csv": async () => {
      const out = insightsCsv(IN.data); if (!out.rows) return;
      const r = await api.rpc("admin_insights_export", { p_from: IN.data.from, p_to: IN.data.to, p_rows: out.rows });
      if (!r.ok) return flash(r.error.message, "bad");
      download(`pawprentice-insights-${IN.data.from}-to-${IN.data.to}.csv`, out.text, "text/csv;charset=utf-8");
      flash(`Downloaded ${out.rows} row(s) of counts. The download is recorded in the audit log.`, "good");
    }
  };
  const forms = {
    insights: (f) => { const from = (f.querySelector("#in-from") || {}).value, to = (f.querySelector("#in-to") || {}).value; if (setRange(from, to)) load(); }
  };
  const reset = () => { IN.data = null; IN.error = ""; };
  return { IN, view, load, actions, forms, reset };
}
