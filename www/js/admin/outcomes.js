/* The admin console's Outcomes section, under Insights (admins only, the checkins flag): counts from the outcome
   check-ins at 1, 6 and 12 months (supabase/migrations/0024_checkins.sql, admin_checkin_outcomes; docs/outcomes.md).

   Only counts reach the page. The database shows no number for a group (a wave, or a wave and species) with fewer
   than min_group answers (10), and splits by species only when neither species' group could be worked out by
   subtraction; such groups arrive as { suppressed: true } and are shown as "fewer than 10 answers". Only people who
   agreed to check-ins and were signed in are counted, so the figures describe those who answer, not every owner:
   see docs/outcomes.md before quoting any of them. The CSV holds the same counts and nothing else; each download is
   recorded in the audit log (admin_checkin_export). Pure helpers are exported for tests/checkins.js. */
import { esc, toCsv } from "./util.js";

const SPECIES = { all: "Puppies and kittens", dog: "Puppies", cat: "Kittens" };
const MEASURES = [
  ["still_have", "Still have the animal", { yes: "Yes", no: "No", no_answer: "Not answered" }],
  ["not_kept", "If not, what happened", { rehomed: "Rehomed by the owner", returned: "Back to breeder or rescue", died: "Died", other: "Something else" }],
  ["vet_registered", "Registered with a vet", { yes: "Yes", not_yet: "Not yet", no: "No" }],
  ["insured", "Insured", { yes: "Yes", no: "No", unsure: "Not sure" }],
  ["microchip_ok", "Microchip details up to date", { yes: "Yes", no: "No", unsure: "Not sure" }]
];
const num = (v) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);
const pct = (n, d) => (d > 0 ? Math.round((100 * n) / d) + "%" : "–");
const groupName = (g) => `${g.wave} month${g.wave === 1 ? "" : "s"}, ${SPECIES[g.species] || g.species}`;

/* The CSV: section, measure, group, value. Counts only; a suppressed group is one row saying so. */
export const OUTCOME_COLUMNS = ["section", "measure", "group", "value"];
export function outcomeRows(d) {
  if (!d) return [];
  const out = [], add = (s, m, g, v) => out.push([s, m, g == null ? "" : g, v == null ? "" : v]);
  add("report", "min_group", "", d.min_group); add("report", "generated_at", "", d.generated_at);
  add("report", "enrolled", "", d.enrolled == null ? "fewer than " + num(d.min_group) : d.enrolled);
  for (const g of d.waves || []) {
    const grp = `wave_${g.wave}_${g.species}`;
    if (g.suppressed) { add(grp, "suppressed", "", "fewer than " + num(d.min_group) + " answers"); continue; }
    for (const k of ["due", "answered", "skipped", "behaviour_answered"]) add(grp, k, "", num(g[k]));
    for (const [m] of MEASURES) for (const [k, v] of Object.entries(g[m] || {})) add(grp, m, k, num(v));
    for (const [k, v] of Object.entries(g.behaviour || {})) add(grp, "behaviour", k, num(v));
    const c = g.confidence || {}; add(grp, "confidence_n", "", num(c.n)); add(grp, "confidence_median", "", c.median); add(grp, "confidence_mean", "", c.mean);
  }
  return out;
}
export const outcomesCsv = (d) => { const rows = outcomeRows(d); return { text: toCsv(OUTCOME_COLUMNS, rows), rows: rows.length }; };

/* deps: { api, render(), flash(msg, kind), download(name, text, type) } as for createInsights. */
export function createOutcomes({ api, render, flash, download }) {
  const OUT = { data: null, loading: false, error: "" };
  function group(g, min) {
    const id = `out-w${g.wave}-${g.species}`;
    if (g.suppressed) return `<div class="card out-group" id="${id}"><h4>${esc(groupName(g))}</h4><p class="small out-suppressed">Fewer than ${esc(min)} answers: no numbers are shown for this group.</p></div>`;
    const n = num(g.answered), still = g.still_have || {}, kept = num(still.yes) + num(still.no);
    const rows = MEASURES.map(([m, label, opts]) => {
      const base = m === "not_kept" ? num(still.no) : m === "still_have" ? n : kept || n;
      return Object.entries(opts).map(([k, l], i) => `<tr>${i ? "" : `<th scope="rowgroup" rowspan="${Object.keys(opts).length}">${esc(label)}</th>`}<td>${esc(l)}</td><td class="num">${esc(num((g[m] || {})[k]))}</td><td class="num">${pct(num((g[m] || {})[k]), base)}</td></tr>`).join("");
    }).join("");
    const beh = Object.entries(g.behaviour || {}).sort((a, b) => num(b[1]) - num(a[1]));
    const c = g.confidence || {};
    return `<div class="card out-group" id="${id}"><h4>${esc(groupName(g))}</h4>
      <p class="small">${esc(n)} answered, ${esc(num(g.skipped))} skipped, of ${esc(num(g.due))} taking part whose check-in has come.</p>
      <table class="atable"><caption class="sr">${esc(groupName(g))}: answers</caption><thead><tr><th scope="col">Question</th><th scope="col">Answer</th><th scope="col">Count</th><th scope="col">Share</th></tr></thead><tbody>${rows}</tbody></table>
      <table class="atable"><caption class="sr">${esc(groupName(g))}: behaviour</caption><thead><tr><th scope="col">Behaviour problem (any ticked)</th><th scope="col">Count</th><th scope="col">Share</th></tr></thead>
        <tbody>${beh.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td class="num">${esc(num(v))}</td><td class="num">${pct(num(v), num(g.behaviour_answered))}</td></tr>`).join("") || `<tr><td colspan="3">No answers to this question</td></tr>`}</tbody></table>
      <p class="small">Confidence (0 to 10): median ${esc(c.median == null ? "–" : c.median)}, mean ${esc(c.mean == null ? "–" : c.mean)}, from ${esc(num(c.n))} answer(s).</p></div>`;
  }
  function view() {
    const d = OUT.data;
    const head = `<section class="out" id="outcomes" aria-labelledby="out-h"><div class="row wrap"><h2 class="grow" id="out-h">Outcomes</h2>${d ? `<button class="btn ghost" data-act="out-csv" id="out-csv">Download CSV (counts only)</button>` : ""}</div>
      <p class="small">Check-ins 1, 6 and 12 months after the animal came home, from signed-in people who agreed to them. No number is shown for a group with fewer than ${esc(d ? d.min_group : 10)} answers, and species are split only when that gives nothing away. These are the people who chose to answer, not all owners: no causal claims (docs/outcomes.md).</p>
      ${OUT.error ? `<p class="alert" role="alert" id="out-error">${esc(OUT.error)}</p>` : ""}`;
    if (OUT.loading || !d) return head + (OUT.error ? "" : `<p class="loading" role="status">Loading outcomes…</p>`) + `</section>`;
    const waves = [1, 6, 12].map((w) => `<h3>${w} month${w === 1 ? "" : "s"}</h3><div class="agrid two">${(d.waves || []).filter((g) => g.wave === w).map((g) => group(g, d.min_group)).join("")}</div>`).join("");
    return head + `<p class="small" id="out-enrolled">${d.enrolled == null ? `Fewer than ${esc(d.min_group)} people are taking part.` : `${esc(d.enrolled)} people are taking part.`}</p>${waves}</section>`;
  }
  async function load() {
    OUT.loading = true; OUT.error = ""; render();
    const r = await api.rpc("admin_checkin_outcomes", {});
    OUT.loading = false;
    if (r.ok) OUT.data = r.data || null; else { OUT.data = null; OUT.error = r.error.message; }
    render();
  }
  const actions = {
    "out-csv": async () => {
      const out = outcomesCsv(OUT.data); if (!out.rows) return;
      const r = await api.rpc("admin_checkin_export", { p_rows: out.rows });
      if (!r.ok) return flash(r.error.message, "bad");
      download(`pawprentice-outcomes-${String(OUT.data.generated_at || "").slice(0, 10)}.csv`, out.text, "text/csv;charset=utf-8");
      flash(`Downloaded ${out.rows} row(s) of counts. The download is recorded in the audit log.`, "good");
    }
  };
  return { OUT, view, load, actions };
}
