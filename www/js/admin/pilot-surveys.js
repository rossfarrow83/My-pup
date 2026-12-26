/* The Surveys section of the admin console's Pilot tab (admins only, with flags.pilot and flags.pilotSurveys;
   supabase/migrations/0043_pilot_surveys.sql; docs/pilot-surveys.md). Fetched only when the Pilot tab opens with the
   flag on (js/admin/pilot.js). English only, like the rest of the console; the question and answer labels come from the
   app's own English wording (content/en/strings-pilotsurveys.json), so they match what people saw.

   - Counts: entry and exit surveys done, people who did both, exit surveys with E14 yes.
   - Completion by pilot group: entry and exit done out of the people who joined (from the weekly report).
   - Confidence before and after, per topic (S6 against E6): only people who answered that topic in both, paired by the
     respondent number admin_pilot_surveys() gives (the same person within one answer; never the account).
   - The price questions: E8 (the $6.99 a month plan), E9 (+$3 a month for a second person) and E10 (which they would
     pick), as counts. Until December 2026 E8 and E9 asked about one-off passes (£15, £25): answers from before then
     are about those, not the monthly plan.
   - Languages: how many surveys were answered in each language, per pilot group (counts only: since 0049 no single
     answer carries its language, and answers carry the day they were finished, never the time).
   - CSV of the choices only (no free text, no language), and, separately, quotes: free text only from exit surveys
     with E14 yes, each read with a reason (audit log). Both downloads are recorded in the audit log.
   The aggregates are pure functions (surveyStats, localeCounts, answersCsv, quotesCsv), tested with stand-in rows in
   tests/pilot-surveys.js. */
import { CONFIDENCE, LIKELY, SURVEYS, TOPICS } from "../app/features/pilotsurveys/questions.js";
import { esc, toCsv, when } from "./util.js";

const num = (v) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);
const pct = (n, d) => (d > 0 ? Math.round((100 * n) / d) + "%" : "–");
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const fix1 = (v) => (v == null ? "–" : v.toFixed(1));
const signed = (v) => (v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1));
const PRICE_Q = { E8: LIKELY, E9: LIKELY.concat(["only_one"]), E10: ["learner", "household", "neither"] };

/* ---------- The aggregates (pure) ---------- */
/* rows: admin_pilot_surveys().rows; cohorts: the weekly report's cohorts ({ id, label, joined }). */
export function surveyStats(rows, cohorts) {
  rows = Array.isArray(rows) ? rows : []; cohorts = Array.isArray(cohorts) ? cohorts : [];
  const by = new Map();
  for (const r of rows) { const k = String(r.respondent); if (!by.has(k)) by.set(k, {}); by.get(k)[r.survey] = r; }
  const people = [...by.values()];
  const entry = rows.filter((r) => r.survey === "entry"), exit = rows.filter((r) => r.survey === "exit");
  const both = people.filter((p) => p.entry && p.exit);
  const confidence = TOPICS.map((tp) => {
    const pairs = both.map((p) => [((p.entry.answers || {}).S6 || {})[tp], ((p.exit.answers || {}).E6 || {})[tp]])
      .filter(([a, b]) => CONFIDENCE.includes(a) && CONFIDENCE.includes(b));
    const before = avg(pairs.map((x) => x[0])), after = avg(pairs.map((x) => x[1]));
    return { topic: tp, n: pairs.length, before, after, change: before == null ? null : after - before, rose: pairs.filter(([a, b]) => b > a).length };
  });
  const dist = {};
  for (const [q, opts] of Object.entries(PRICE_Q)) {
    const counts = Object.fromEntries(opts.map((o) => [o, 0]));
    let skipped = 0;
    for (const r of exit) { const v = (r.answers || {})[q]; if (opts.includes(v)) counts[v]++; else skipped++; }
    dist[q] = { counts, answered: exit.length - skipped, skipped };
  }
  const groups = cohorts.map((c) => {
    const e = entry.filter((r) => r.cohort_id === c.id).length, x = exit.filter((r) => r.cohort_id === c.id).length;
    const b = both.filter((p) => p.entry.cohort_id === c.id || p.exit.cohort_id === c.id).length;
    return { id: c.id, label: c.label, joined: num(c.joined), entry: e, exit: x, both: b };
  });
  const joined = groups.reduce((a, g) => a + g.joined, 0);
  return {
    counts: { entry: entry.length, exit: exit.length, both: both.length, people: people.length, quoteYes: exit.filter((r) => r.quote_consent === "yes").length },
    completion: { groups, joined, entryRate: joined ? entry.length / joined : null, exitRate: joined ? exit.length / joined : null },
    confidence, dist
  };
}

/* locales: admin_pilot_surveys().locales ([{ cohort_id, cohort, locale, surveys }]). One row per pilot group:
   { label, counts: { en: n, de: n, ... }, total }, groups in the order given, languages as LANGS then any other. */
const LANGS = ["en", "de", "cy"];
export const LANG_NAMES = { en: "English", de: "German", cy: "Welsh" };
export function localeCounts(locales) {
  const groups = new Map(), langs = new Set();
  for (const x of Array.isArray(locales) ? locales : []) {
    const k = x.cohort_id == null ? "" : String(x.cohort_id), loc = String(x.locale || "");
    if (!/^[a-z]{2}$/.test(loc)) continue;
    if (!groups.has(k)) groups.set(k, { label: x.cohort || "Not in a group", counts: {}, total: 0 });
    const g = groups.get(k), n = num(x.surveys);
    g.counts[loc] = (g.counts[loc] || 0) + n; g.total += n; langs.add(loc);
  }
  const order = LANGS.filter((l) => langs.has(l)).concat([...langs].filter((l) => !LANGS.includes(l)).sort());
  return { langs: order, groups: [...groups.values()] };
}

/* The choices as a CSV: one row per survey, no free text (only whether some was written). */
export function answerColumns() {
  const cols = [];
  for (const s of Object.keys(SURVEYS)) for (const q of SURVEYS[s]) {
    if (q.kind === "text" || q.id === "E14") continue;
    if (q.kind === "grid") for (const r of q.rows) cols.push(q.id + "_" + r);
    else { cols.push(q.id); if (q.extra && q.extra.kind === "number") cols.push(q.extra.id); }
  }
  return cols;
}
export const ANSWER_CSV_COLUMNS = ["respondent", "group", "survey", "completed_on"].concat(answerColumns(), ["quote_consent", "wrote_text"]);
export function answersCsv(rows) {
  const cols = answerColumns();
  const out = (rows || []).map((r) => {
    const a = r.answers || {};
    const cells = cols.map((c) => {
      const m = /^([SE]\d+)_(.+)$/.exec(c);
      if (m && a[m[1]] && typeof a[m[1]] === "object") return a[m[1]][m[2]] == null ? "" : a[m[1]][m[2]];
      return a[c] == null || typeof a[c] === "object" ? "" : a[c];
    });
    return [r.respondent, r.cohort || "", r.survey, String(r.completed_on || "").slice(0, 10)].concat(cells, [r.quote_consent || "", r.has_free_text ? "yes" : "no"]);
  });
  return { text: toCsv(ANSWER_CSV_COLUMNS, out), rows: out.length };
}
/* Quotes: only what admin_pilot_survey_quotes() returns (exit surveys with E14 yes), never anything else. */
export const QUOTE_CSV_COLUMNS = ["group", "survey", "question", "text", "completed_on"];
export function quotesCsv(quotes) {
  const out = (quotes || []).map((q) => [q.cohort || "", q.survey, q.question, q.text, String(q.completed_at || "").slice(0, 10)]);
  return { text: toCsv(QUOTE_CSV_COLUMNS, out), rows: out.length };
}

/* ---------- The section ---------- */
/* deps: { api, render, flash, download, ask, cohorts: () => the weekly report's cohorts } */
export function createPilotSurveys({ api, render, flash, download, ask, cohorts }) {
  const SV = { rows: null, locales: [], error: "", quotes: null, words: {} };
  const L = (k, fb) => SV.words["pilotsurveys." + k] || fb || k;
  const label = (q, o) => L("opt." + q + "." + o, o);
  const NOT_RUN = "The surveys could not be read. Has supabase/migrations/0043_pilot_surveys.sql been run?";
  const errText = (r) => { const m = (r.error && (r.error.message || r.error.code)) || ""; return /does not exist/.test(m) ? NOT_RUN : m === "reason_required" ? "Give a reason (at least 3 characters)." : m || "That did not work."; };

  async function load() {
    SV.rows = null; SV.error = ""; render();
    if (!Object.keys(SV.words).length) {
      try { const r = await fetch("../content/en/strings-pilotsurveys.json", { cache: "no-store" }); if (r.ok) SV.words = await r.json(); } catch (e) { /* codes shown instead */ }
    }
    const r = await api.rpc("admin_pilot_surveys", { p_cohort: null });
    if (r.ok && r.data && Array.isArray(r.data.rows)) { SV.rows = r.data.rows; SV.locales = Array.isArray(r.data.locales) ? r.data.locales : []; }
    else { SV.rows = []; SV.locales = []; SV.error = errText(r); }
    render();
  }
  const table = (id, caption, head, rows, empty) => `<div class="ascroll"><table class="atable" id="${id}"><caption class="sr">${esc(caption)}</caption>
    <thead><tr>${head.map((h, i) => `<th scope="col"${i ? ' class="num"' : ""}>${esc(h)}</th>`).join("")}</tr></thead>
    <tbody>${rows.length ? rows.join("") : `<tr><td colspan="${head.length}">${esc(empty)}</td></tr>`}</tbody></table></div>`;
  const tile = (id, n, text) => `<div class="tile" id="${id}"><b>${esc(n)}</b><span>${esc(text)}</span></div>`;

  function distTable(q, d) {
    const opts = Object.keys(d.counts);
    return `<h4 id="pi-sv-${q}-h">${esc(q)}: ${L("q." + q, q).replace(/<[^>]+>/g, "").replace(/\{brand\}/g, "Pawprentice")}</h4>
      ${table("pi-sv-" + q, q + " answers", ["Answer", "People", "Share of those who answered"], opts.map((o) => `<tr><th scope="row">${esc(label(q === "E10" ? "pick" : "likely", o))}</th><td class="num">${esc(d.counts[o])}</td><td class="num">${esc(pct(d.counts[o], d.answered))}</td></tr>`), "No exit surveys yet")}
      <p class="small">${esc(d.answered)} answered, ${esc(d.skipped)} skipped.</p>`;
  }
  function quotesList() {
    const q = SV.quotes; if (!q) return "";
    return `<div id="pi-sv-quotes"><h4>Quotes (exit surveys with E14 yes)</h4>
      ${q.length ? `<ol class="pifb">${q.map((x) => `<li class="pifb-item"><p class="small">${esc(x.question)} · ${esc(x.cohort || "Not in a group")} · ${esc(when(x.completed_at))}</p><p class="pifb-text">${esc(x.text)}</p></li>`).join("")}</ol>
        <button class="btn ghost" data-act="pi-sv" data-sv="quotes-csv">Download quotes CSV</button>` : `<p>No quotes: nobody who wrote something said yes to E14 yet.</p>`}</div>`;
  }
  function view() {
    const head = `<div class="card" id="pi-surveys"><h3>Surveys</h3>
      <p class="small">The entry and exit surveys people answered in the app (pilot surveys flag). Choices only here; what people wrote is never counted or shown, except quotes from people who said yes to E14. Opening this section is recorded in the audit log.</p>`;
    if (SV.rows === null) return head + `<p class="loading" role="status">Loading…</p></div>`;
    if (SV.error) return head + `<p class="alert" role="alert" id="pi-sv-error">${esc(SV.error)}</p></div>`;
    const s = surveyStats(SV.rows, cohorts()), c = s.counts, cp = s.completion;
    const groups = table("pi-sv-groups", "Survey completion by pilot group", ["Group", "Joined", "Entry done", "Exit done", "Both"],
      cp.groups.map((g) => `<tr><th scope="row">${esc(g.label)}</th><td class="num">${esc(g.joined)}</td><td class="num">${esc(g.entry)} <span class="small">${pct(g.entry, g.joined)}</span></td>
        <td class="num">${esc(g.exit)} <span class="small">${pct(g.exit, g.joined)}</span></td><td class="num">${esc(g.both)}</td></tr>`), "No pilot groups yet");
    const conf = table("pi-sv-confidence", "Confidence before and after, by topic", ["Topic", "People (did both)", "Before (S6)", "After (E6)", "Change", "Rose"],
      s.confidence.map((x) => `<tr><th scope="row">${esc(L("row.topic." + x.topic, x.topic))}</th><td class="num">${esc(x.n)}</td><td class="num">${fix1(x.before)}</td><td class="num">${fix1(x.after)}</td><td class="num">${signed(x.change)}</td><td class="num">${esc(x.rose)}</td></tr>`), "Nobody has done both yet");
    const lc = localeCounts(SV.locales);
    const langs = table("pi-sv-langs", "Surveys by language and pilot group", ["Group"].concat(lc.langs.map((l) => LANG_NAMES[l] || l), ["Surveys"]),
      lc.groups.map((g) => `<tr><th scope="row">${esc(g.label)}</th>${lc.langs.map((l) => `<td class="num">${esc(g.counts[l] || 0)}</td>`).join("")}<td class="num">${esc(g.total)}</td></tr>`), "No surveys yet");
    return head + `<section class="tiles" aria-label="Survey counts">${tile("pi-sv-entry", c.entry, "entry surveys done")}${tile("pi-sv-exit", c.exit, "exit surveys done")}${tile("pi-sv-both", c.both, "people who did both")}${tile("pi-sv-quote", c.quoteYes, "said yes to quotes (E14)")}</section>
      <h4>Completion</h4><p class="small" id="pi-sv-rates">Of ${esc(cp.joined)} people who joined: entry ${cp.entryRate == null ? "–" : pct(c.entry, cp.joined)}, exit ${cp.exitRate == null ? "–" : pct(c.exit, cp.joined)}. People who answered with accounts switched off are not counted (their answers stay on their phones).</p>${groups}
      <h4>Languages</h4><p class="small">How many surveys were answered in each language, per pilot group. Counts only: no single answer shows its language.</p>${langs}
      <h4>Confidence before and after (1 to 5)</h4><p class="small">Only people who answered that topic in both surveys. "Rose": how many of them gave a higher number at the end.</p>${conf}
      <h4>Willingness to pay</h4><p class="small">Stated intent, from the exit survey. People say they would pay more often than they do.</p>
      ${Object.entries(s.dist).map(([q, d]) => distTable(q, d)).join("")}
      <div class="row wrap"><button class="btn ghost" data-act="pi-sv" data-sv="csv" id="pi-sv-csv">Download answers CSV (no free text)</button>
        <button class="btn ghost" data-act="pi-sv" data-sv="quotes" id="pi-sv-quotes-btn">Show quotes (only with consent)</button></div>
      ${quotesList()}</div>`;
  }

  async function act(which) {
    if (which === "csv") {
      const out = answersCsv(SV.rows); if (!out.rows) return flash("No survey answers yet.", "bad");
      const a = await ask({ title: "Download survey answers", intro: "The choices only, with the day each survey was finished: no free text, no language, no names, no accounts. The download is recorded in the audit log.", okLabel: "Download", reasonHint: "Required. It goes in the audit log." });
      if (!a) return;
      const r = await api.rpc("admin_pilot_survey_export", { p_kind: "answers", p_rows: out.rows, p_reason: a.reason });
      if (!r.ok) return flash(errText(r), "bad");
      download(`pawprentice-pilot-survey-answers-${new Date().toISOString().slice(0, 10)}.csv`, out.text, "text/csv;charset=utf-8");
      flash(`Downloaded ${out.rows} survey row(s), choices only. The download is recorded in the audit log.`, "good");
    } else if (which === "quotes") {
      const a = await ask({ title: "Show quotes", intro: "What people wrote in the exit survey, only where they said yes to E14 (quoting without their name). Reading them is recorded in the audit log.", okLabel: "Show quotes", reasonHint: "Required, for example the report you are writing." });
      if (!a) return;
      const r = await api.rpc("admin_pilot_survey_quotes", { p_reason: a.reason });
      if (!r.ok) return flash(errText(r), "bad");
      SV.quotes = Array.isArray(r.data) ? r.data : []; SV.reason = a.reason; render();
    } else if (which === "quotes-csv") {
      const out = quotesCsv(SV.quotes); if (!out.rows) return;
      const r = await api.rpc("admin_pilot_survey_export", { p_kind: "quotes", p_rows: out.rows, p_reason: SV.reason || "Quotes download" });
      if (!r.ok) return flash(errText(r), "bad");
      download(`pawprentice-pilot-survey-quotes-${new Date().toISOString().slice(0, 10)}.csv`, out.text, "text/csv;charset=utf-8");
      flash(`Downloaded ${out.rows} quote(s). The download is recorded in the audit log.`, "good");
    }
  }
  const reset = () => { SV.rows = null; SV.locales = []; SV.error = ""; SV.quotes = null; };
  return { SV, view, load, act, reset };
}
