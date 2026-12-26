/* The admin console's Pilot tab (admins only, with the pilot flag on): the weekly pilot report, invite codes and the
   latest feedback (supabase/migrations/0018_pilot.sql; docs/pilot.md).

   - Report (admin_pilot_report): per pilot group, how many joined, have progress saved to their account, started and
     finished a trial, finished a lesson and all lessons, passed the test and have an online certificate; where people
     stopped (the last Road stop finished, 0 to 10); feedback count and average rating; codes; the last 8 weeks. All
     counts, worked out by the database from what members' accounts already hold. Members who never signed in on
     another phone still count once their progress syncs (accounts save it automatically).
   - Invite codes (admin_pilot_create_codes, admin_pilot_codes, admin_pilot_revoke_code): made in batches for a group,
     with an optional limit on uses and a last day. Each is a link (#pilot=CODE) to send.
   - Feedback (admin_pilot_feedback, admin_pilot_feedback_picture): the latest texts, ratings and screen details,
     never who sent them. Opening the list is recorded in the audit log.
   - CSV: counts only (no feedback text, no codes), recorded in the audit log (admin_pilot_export).
   - Surveys (only with flags.pilotSurveys; js/admin/pilot-surveys.js, fetched only then): the entry and exit surveys'
     counts, confidence before and after, the price questions, and their own CSV and quotes. The report's CSV then also
     has each group's survey counts (admin_pilot_report's "surveys", 0043).
   - Trends (js/admin/pilot-trends.js, fetched only when the tab opens; 0046): the weekly snapshots, week by week per
     group, with charts, "Take snapshot now" and their own CSV. The report's CSV then also has this week against last
     week (vs_last_week, last_week and change_vs_last_week rows), when a snapshot from an earlier week exists. */
import { barsSvg } from "./insights.js";
import { day, esc, html, toCsv, when } from "./util.js";

const surveysOn = () => !!(window.TR_CONFIG && TR_CONFIG.flags && TR_CONFIG.flags.pilotSurveys === true);
const num = (v) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);
const pct = (n, d) => (d > 0 ? Math.round((100 * n) / d) + "%" : "–");
const rating = (v) => (v == null || v === "" ? "–" : Number(v).toFixed(1));
export const STOP_LABEL = (s) => (s === 0 ? "No stop yet" : "Stop " + s);
/* The columns of the per-group table: [key, heading]. */
export const MEASURES = [
  ["joined", "Joined"], ["with_progress", "Progress saved"], ["trial_started", "Started the trial"], ["trial_finished", "Finished the trial"],
  ["lesson_any", "Finished a lesson"], ["lessons_all", "Finished all lessons"], ["test_passed", "Passed the test"], ["certificate", "Got a certificate"]
];
const CONTEXT = [["screen", "Screen"], ["app_version", "Version"], ["platform", "System"], ["device", "Device"], ["browser", "Browser"], ["viewport", "Size"], ["locale", "Language"]];

/* The link a person opens to join: the app's address with #pilot=CODE. */
export function pilotLink(code, base) {
  const cfg = window.TR_CONFIG || {};
  const site = base || cfg.siteUrl || new URL("../", location.href).href;
  return String(site).replace(/#.*$/, "") + "#pilot=" + code;
}
const showCode = (c) => (c && c.length === 10 ? c.slice(0, 5) + "-" + c.slice(5) : c || "");

/* The CSV: section, measure, group, value. Counts only: no feedback text, no codes, no account ids. */
export const PILOT_CSV_COLUMNS = ["section", "measure", "group", "value"];
/* extra: more rows of the same four columns (the Trends section's this week against last week). */
export function pilotRows(d, extra) {
  if (!d) return [];
  const out = [], add = (s, m, g, v) => out.push([s, m, g == null ? "" : g, v == null ? "" : v]);
  add("report", "generated_at", "", d.generated_at);
  for (const c of d.cohorts || []) {
    for (const [k] of MEASURES) add("cohort", k, c.label, num(c[k]));
    add("cohort", "joined_7_days", c.label, num(c.joined_7_days));
    add("cohort", "feedback", c.label, num(c.feedback)); add("cohort", "feedback_7_days", c.label, num(c.feedback_7_days));
    add("cohort", "avg_rating", c.label, c.avg_rating == null ? "" : c.avg_rating); add("cohort", "rated", c.label, num(c.rated));
    add("cohort", "codes", c.label, num(c.codes)); add("cohort", "codes_open", c.label, num(c.codes_open));
    (c.last_stop || []).forEach((n, s) => add("last_stop", "stop_" + s, c.label, num(n)));
    for (const w of c.weeks || []) { const wk = String(w.week || "").slice(0, 10); add("week_joined", wk, c.label, num(w.joined)); add("week_feedback", wk, c.label, num(w.feedback)); add("week_avg_rating", wk, c.label, w.avg_rating == null ? "" : w.avg_rating); }
  }
  const nc = d.no_cohort_feedback || {};
  add("no_cohort", "feedback", "", num(nc.feedback)); add("no_cohort", "avg_rating", "", nc.avg_rating == null ? "" : nc.avg_rating);
  for (const [k, v] of Object.entries(d.usage_7_days || {})) add("usage_7_days", k, "", num(v));
  /* the surveys' counts (0043), only with the pilotSurveys flag on: entry, exit and both per group */
  if (surveysOn() && d.surveys) {
    for (const c of d.surveys.cohorts || []) for (const k of ["entry", "exit", "both", "entry_7_days", "exit_7_days"]) add("surveys", k, c.label, num(c[k]));
    const nc = d.surveys.no_cohort || {}; add("surveys_no_cohort", "entry", "", num(nc.entry)); add("surveys_no_cohort", "exit", "", num(nc.exit));
  }
  /* this week against last week (0046's snapshots), when there is an earlier week */
  for (const r of extra || []) add(r[0], r[1], r[2], r[3]);
  return out;
}
export const pilotCsv = (d, extra) => { const rows = pilotRows(d, extra); return { text: toCsv(PILOT_CSV_COLUMNS, rows), rows: rows.length }; };

/* The tab. deps: { api (js/admin/api.js instance), render(), flash(msg, kind), download(name, text, type), msg(),
   ask (the console's reason dialog) }. */
export function createPilot({ api, render, flash, download, msg, ask }) {
  const PI = { data: null, feedback: null, codes: null, made: null, loading: false, error: "", cohort: "", pics: {} };
  /* The Surveys section (js/admin/pilot-surveys.js), loaded only with flags.pilotSurveys on. */
  let SVY = null;
  /* The Trends section (js/admin/pilot-trends.js): the weekly snapshots (0046), loaded when the tab first opens. */
  let TRD = null;
  const tile = (id, n, label, extra) => `<div class="tile" id="${id}"><b>${n == null || n === "" ? "–" : esc(n)}</b><span>${esc(label)}</span>${extra ? `<span class="small">${extra}</span>` : ""}</div>`;
  const cohorts = () => (PI.data && PI.data.cohorts) || [];

  function cohortTable() {
    const rows = cohorts();
    return `<div class="card"><h3>By pilot group</h3><div class="ascroll"><table class="atable" id="pi-cohorts"><thead><tr><th scope="col">Group</th>
      ${MEASURES.map(([, h]) => `<th scope="col">${esc(h)}</th>`).join("")}<th scope="col">Feedback</th><th scope="col">Average rating</th><th scope="col">Codes open</th></tr></thead>
      <tbody>${rows.map((c) => `<tr><th scope="row">${esc(c.label)}</th>${MEASURES.map(([k]) => `<td class="num">${esc(num(c[k]))}${k === "joined" ? (num(c.joined_7_days) ? ` <span class="small">+${esc(num(c.joined_7_days))} this week</span>` : "") : ` <span class="small">${pct(num(c[k]), num(c.joined))}</span>`}</td>`).join("")}
        <td class="num">${esc(num(c.feedback))}${num(c.feedback_7_days) ? ` <span class="small">+${esc(num(c.feedback_7_days))} this week</span>` : ""}</td><td class="num">${esc(rating(c.avg_rating))}</td><td class="num">${esc(num(c.codes_open))} of ${esc(num(c.codes))}</td></tr>`).join("")
        || `<tr><td colspan="${MEASURES.length + 4}">No pilot groups yet. Make invite codes to start one.</td></tr>`}</tbody></table></div>
      <p class="small">Shares are of the people who joined. "Progress saved": their account holds their progress (it saves automatically once they sign in). "Finished all lessons": 12 or more.</p></div>`;
  }
  function stopsTable() {
    const rows = cohorts(); if (!rows.length) return "";
    const total = Array.from({ length: 11 }, (_, s) => rows.reduce((a, c) => a + num((c.last_stop || [])[s]), 0));
    const all = total.reduce((a, b) => a + b, 0);
    return `<div class="card"><h3>Where people stopped</h3><p class="small">The last Road stop each member finished (by their saved progress).</p>
      <div class="ascroll"><table class="atable" id="pi-stops"><thead><tr><th scope="col">Group</th>${total.map((_, s) => `<th scope="col">${esc(STOP_LABEL(s))}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((c) => `<tr><th scope="row">${esc(c.label)}</th>${total.map((_, s) => `<td class="num">${esc(num((c.last_stop || [])[s]))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
      ${barsSvg("pi-stops-chart", "All groups: last stop finished", total.map((n, s) => ({ label: STOP_LABEL(s), value: n, note: pct(n, all) })))}</div>`;
  }
  function weeksTable() {
    const rows = cohorts(); if (!rows.length) return "";
    const weeks = ((rows[0] || {}).weeks || []).map((w) => String(w.week || "").slice(0, 10));
    return `<div class="card"><h3>Week by week</h3><p class="small">Weeks start on Monday (UTC). Each cell: joined / feedback (average rating).</p>
      <div class="ascroll"><table class="atable" id="pi-weeks"><thead><tr><th scope="col">Group</th>${weeks.map((w) => `<th scope="col">${esc(day(w + "T12:00:00Z"))}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((c) => `<tr><th scope="row">${esc(c.label)}</th>${(c.weeks || []).map((w) => `<td class="num">${esc(num(w.joined))} / ${esc(num(w.feedback))}${w.avg_rating != null ? ` <span class="small">(${esc(rating(w.avg_rating))})</span>` : ""}</td>`).join("")}</tr>`).join("")}</tbody></table></div></div>`;
  }
  function feedbackList() {
    const items = PI.feedback;
    const filter = `<form class="row wrap" data-form="pi-filter" aria-label="Which group"><div class="field"><label for="pi-cohort">Group</label><select class="sel" id="pi-cohort">
        <option value="">All groups</option>${cohorts().map((c) => `<option value="${esc(c.id)}" ${PI.cohort === c.id ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</select></div>
        <button class="btn ghost" type="submit">Show</button></form>`;
    const body = items === null ? `<p class="loading" role="status">Loading…</p>` : !items.length ? `<p>No feedback yet.</p>`
      : `<ol class="pifb" id="pi-feedback-list">${items.map((f) => {
        const ctx = f.context || {}, det = CONTEXT.filter(([k]) => ctx[k] != null && ctx[k] !== "").map(([k, l]) => `${esc(l)}: ${esc(ctx[k])}`).join(" · ");
        return `<li class="pifb-item"><div class="row wrap"><b>${f.rating ? esc(f.rating) + " / 5" : "No rating"}</b><span class="small">${esc(when(f.created_at))} · ${esc(f.cohort || "Not in a group")}</span></div>
          ${f.what ? `<p class="pifb-text">${esc(f.what)}</p>` : `<p class="small">No text</p>`}
          ${det ? `<p class="small">${det}${Array.isArray(ctx.flags) && ctx.flags.length ? ` · Flags: ${esc(ctx.flags.join(", "))}` : ""}</p>` : ""}
          ${f.has_picture ? (PI.pics[f.id] ? `<img class="pifb-pic" src="${esc(PI.pics[f.id])}" alt="Picture sent with this feedback">` : `<button class="btn ghost" data-act="pi-pic" data-id="${esc(f.id)}">Show picture</button>`) : ""}</li>`;
      }).join("")}</ol>`;
    return `<div class="card" id="pi-feedback"><h3>Latest feedback</h3><p class="small">Admins only. Who sent it is never shown here. Opening this list is recorded in the audit log. Feedback is deleted after 12 months, pictures after 90 days.</p>${filter}${body}</div>`;
  }
  function codesTable() {
    const items = PI.codes;
    const status = (c) => (c.revoked_at ? "Cancelled" : c.expires_at && Date.parse(c.expires_at) <= Date.now() ? "Expired" : c.max_uses != null && num(c.uses) >= num(c.max_uses) ? "Used up" : "Open");
    return `<div class="card" id="pi-codes-card"><h3>Invite codes</h3>
      ${items === null ? `<p class="loading" role="status">Loading…</p>` : `<div class="ascroll"><table class="atable" id="pi-codes"><thead><tr><th scope="col">Code</th><th scope="col">Group</th><th scope="col">Used</th><th scope="col">Last day</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${items.map((c) => `<tr><th scope="row"><code>${esc(showCode(c.code))}</code></th><td>${esc(c.cohort)}</td><td class="num">${esc(num(c.uses))}${c.max_uses != null ? " of " + esc(c.max_uses) : ""}</td>
        <td>${c.expires_at ? esc(day(new Date(Date.parse(c.expires_at) - 1000).toISOString())) : "No end"}</td><td>${esc(status(c))}</td>
        <td>${status(c) === "Open" ? `<button class="btn ghost" data-act="pi-revoke" data-code="${esc(c.code)}">Cancel code</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="6">No codes yet</td></tr>`}</tbody></table></div>`}</div>`;
  }
  function madeCard() {
    const m = PI.made; if (!m) return "";
    const lines = m.codes.map((c) => showCode(c) + "  " + pilotLink(c)).join("\n");
    return `<div class="card ok" id="pi-made"><h3>${esc(m.codes.length)} new code(s) for ${esc(m.label)}</h3>
      <p class="small">Send each person their own link (or the code, which they type in Me). A person needs an account to join; with accounts off the code just waits on their phone.</p>
      <label for="pi-made-text">Codes and links</label><textarea id="pi-made-text" rows="${Math.min(10, m.codes.length + 1)}" readonly>${esc(lines)}</textarea>
      <div class="acts"><button class="btn ghost" data-act="pi-made-close">Done</button></div></div>`;
  }

  function view() {
    const d = PI.data;
    const head = `<div class="row wrap"><h2 class="grow">Pilot</h2><button class="btn" data-act="pi-make" id="pi-make">Make invite codes</button>${d ? `<button class="btn ghost" data-act="pi-csv" id="pi-csv">Download CSV (counts only)</button>` : ""}</div>
      <p class="small">The weekly pilot report, from what members' accounts already hold (saved progress, online certificates and the feedback they sent). Counts only; nobody is named.</p>
      ${msg ? msg() : ""}${PI.error ? `<p class="alert" role="alert" id="pi-error">${esc(PI.error)}</p>` : ""}${madeCard()}`;
    if (PI.loading && !d) return head + `<p class="loading" role="status">Loading…</p>`;
    if (!d) return head;
    const all = cohorts(), joined = all.reduce((a, c) => a + num(c.joined), 0), fb = all.reduce((a, c) => a + num(c.feedback), 0) + num((d.no_cohort_feedback || {}).feedback);
    const rated = all.reduce((a, c) => a + num(c.rated), 0), avg = rated ? all.reduce((a, c) => a + num(c.avg_rating) * num(c.rated), 0) / rated : null, u = d.usage_7_days || {};
    return head + `<p class="small" id="pi-when">Made ${esc(when(d.generated_at))}.</p>
      <section class="tiles" aria-label="Overview">
        ${tile("pi-groups", all.length, "pilot groups")}${tile("pi-joined", joined, "people joined")}
        ${tile("pi-fb", fb, "pieces of feedback", num((d.no_cohort_feedback || {}).feedback) ? `${esc(num(d.no_cohort_feedback.feedback))} from people not in a group` : "")}
        ${tile("pi-avg", avg == null ? "–" : avg.toFixed(1), "average rating (1 to 5)", rated ? `${esc(rated)} rated, in groups` : "")}</section>
      ${cohortTable()}${stopsTable()}${weeksTable()}${TRD ? TRD.view() : ""}${SVY ? SVY.view() : ""}
      <div class="card" id="pi-usage"><h3>Usage statistics, last 7 days (all groups)</h3><p class="small">From people who agreed to usage statistics; not linked to accounts, so not split by group.</p>
        <dl class="adl"><dt>Installs active</dt><dd>${esc(num(u.installs))}</dd><dt>Joined a pilot group</dt><dd>${esc(num(u.joined))}</dd><dt>Opened "Send feedback"</dt><dd>${esc(num(u.feedback_opened))}</dd><dt>Sent feedback</dt><dd>${esc(num(u.feedback_sent))}</dd></dl></div>
      ${feedbackList()}${codesTable()}`;
  }

  async function loadFeedback() {
    PI.feedback = null; render();
    const r = await api.rpc("admin_pilot_feedback", { p_cohort: PI.cohort || null, p_limit: 50 });
    PI.feedback = r.ok && Array.isArray(r.data) ? r.data : [];
    if (!r.ok) PI.error = r.error.message;
    render();
  }
  async function load() {
    PI.loading = true; PI.error = ""; render();
    const [rep, codes] = await Promise.all([api.rpc("admin_pilot_report", {}), api.rpc("admin_pilot_codes", { p_cohort: null })]);
    PI.loading = false;
    if (rep.ok) PI.data = rep.data || null; else { PI.data = null; PI.error = rep.error.message; }
    PI.codes = codes.ok && Array.isArray(codes.data) ? codes.data : [];
    if (!rep.ok) return render();
    if (!TRD) TRD = (await import("./pilot-trends.js")).createPilotTrends({ api, render, flash, download, ask });
    await TRD.load();
    if (surveysOn()) {
      if (!SVY) SVY = (await import("./pilot-surveys.js")).createPilotSurveys({ api, render, flash, download, ask, cohorts });
      await SVY.load();
    }
    await loadFeedback();
  }

  const actions = {
    "pi-tr-take": () => (TRD ? TRD.actions["pi-tr-take"]() : undefined),
    "pi-tr-csv": () => (TRD ? TRD.actions["pi-tr-csv"]() : undefined),
    "pi-make": async () => {
      const opts = [["", "A new group (name it below)"]].concat(cohorts().map((c) => [c.id, c.label]));
      const a = await ask({ title: "Make pilot invite codes", intro: "Each code is a link to send to one household. Codes cannot be listed by anyone but admins, and wrong guesses are limited.",
        okLabel: "Make codes", reasonHint: "Required. It goes in the audit log (the number of codes, never the codes).",
        fields: [{ id: "cohort", label: "Group", type: "select", options: opts, value: PI.cohort || "" },
          { id: "label", label: "New group's name", hint: "For a new group, for example \"Edinburgh rescue cohort\".", value: "" },
          { id: "count", label: "How many codes", type: "number", min: 1, max: 200, value: 10 },
          { id: "max", label: "Accounts per code", hint: "Usually 1. Leave empty for no limit (one code for a whole group).", type: "number", min: 1, max: 1000, value: 1 },
          { id: "expires", label: "Last day it works (optional)", type: "date", value: "" }] });
      if (!a) return;
      const v = a.values, count = Math.round(Number(v.count)), max = v.max === "" || v.max == null ? null : Math.round(Number(v.max));
      if (!v.cohort && String(v.label || "").trim().length < 2) return flash("Give the new group a name (at least 2 characters), or choose a group.", "bad");
      if (!(count >= 1 && count <= 200) || (max != null && !(max >= 1 && max <= 1000))) return flash("Choose 1 to 200 codes, and 1 to 1,000 accounts per code (or leave it empty).", "bad");
      const r = await api.rpc("admin_pilot_create_codes", { p_cohort: v.cohort || null, p_label: v.cohort ? null : String(v.label).trim(), p_count: count, p_max_uses: max,
        p_expires: /^\d{4}-\d{2}-\d{2}$/.test(v.expires || "") ? v.expires : null, p_reason: a.reason });
      if (!r.ok) return flash(r.error.message, "bad");
      PI.made = { label: r.data.label, codes: r.data.codes || [] };
      flash(`Made ${PI.made.codes.length} code(s) for ${PI.made.label}.`, "good");
      await load();
    },
    "pi-made-close": () => { PI.made = null; render(); },
    "pi-sv": (b) => (SVY ? SVY.act(b.dataset.sv) : undefined),
    "pi-revoke": async (b) => {
      const code = b.dataset.code;
      const a = await ask({ title: "Cancel this code?", intro: html`Nobody new can join with <code>${showCode(code)}</code>. People who already joined stay in the group.`, okLabel: "Cancel the code", danger: true });
      if (!a) return;
      const r = await api.rpc("admin_pilot_revoke_code", { p_code: code, p_reason: a.reason });
      if (!r.ok) return flash(r.error.message, "bad");
      flash("Code cancelled.", "good");
      const c = await api.rpc("admin_pilot_codes", { p_cohort: null }); if (c.ok) PI.codes = c.data || []; render();
    },
    "pi-pic": async (b) => {
      const r = await api.rpc("admin_pilot_feedback_picture", { p_id: b.dataset.id });
      if (!r.ok) return flash(r.error.message, "bad");
      if (typeof r.data === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(r.data)) { PI.pics[b.dataset.id] = r.data; render(); }
    },
    "pi-csv": async () => {
      const out = pilotCsv(PI.data, TRD ? TRD.deltaRows() : []); if (!out.rows) return;
      const r = await api.rpc("admin_pilot_export", { p_rows: out.rows });
      if (!r.ok) return flash(r.error.message, "bad");
      download(`pawprentice-pilot-report-${String(PI.data.generated_at || "").slice(0, 10)}.csv`, out.text, "text/csv;charset=utf-8");
      flash(`Downloaded ${out.rows} row(s) of counts. The download is recorded in the audit log.`, "good");
    }
  };
  const forms = {
    "pi-filter": (f) => { PI.cohort = (f.querySelector("#pi-cohort") || {}).value || ""; loadFeedback(); }
  };
  const reset = () => { PI.data = null; PI.feedback = null; PI.codes = null; PI.error = ""; PI.pics = {}; if (SVY) SVY.reset(); if (TRD) TRD.reset(); };
  return { PI, view, load, actions, forms, reset };
}
