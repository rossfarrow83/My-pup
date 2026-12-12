/* The admin console's Experiments section, under Insights (admins only, with flags.experiments; docs/experiments.md).

   - The definitions in the live remote switches file (flags.json as served, the same file the Feature switches tab
     reads), each checked with the app's own rules (js/app/features/experiments/model.js): its state today, the split,
     the dates, the primary metric, and why the app ignores it if it does.
   - Results for each experiment that has started: per variant, the installs exposed and how many then sent the
     primary metric (admin_experiment_results, supabase/migrations/0029_experiments.sql: counts from the usage
     statistics, so only people who agreed), the rate, and a two-proportion z-test of each variant against the
     control. With no exposures recorded (or no first-party store) it says so. A warning about small samples and
     peeking is always shown, and a stronger one next to any result below SMALL_SAMPLE.
   - A proposal builder: one experiment (new, or a copy of a live one to change or stop), checked against the same
     rules and merged into the live file, shown as a diff and downloaded as flags.json. It writes nothing anywhere:
     running an experiment stays a reviewed commit (docs/operations.md section 7).

   createExperiments(deps) returns { EX, view, load, actions, forms, onChange }, wired in js/admin/console.js. */
import { POINTS } from "../app/core/experiment-points.js";
import "../app/features/experiments/points.js";
import { ANALYTICS_EVENTS } from "../app/features/analytics/catalogue.js";
import { EXPERIMENT_COURSES, SMALL_SAMPLE, proposeExperiment, sampleSize, stateOf, twoProportion, validateExperiments, whyText } from "../app/features/experiments/model.js";
import { diffLines } from "./ops-lib.js";
import { esc, slug } from "./util.js";

const STATE_TEXT = { draft: "Draft (nobody sees it)", stopped: "Stopped (everyone sees the control)", scheduled: "Scheduled (not started)", running: "Running", ended: "Ended (everyone sees the control)" };
const COURSE_TEXT = { puppy: "Puppy", kitten: "Kitten", rescue: "Adult rescue dog" };
const cfg = () => window.TR_CONFIG || {};
const num = (v) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);
const pctText = (x) => (x === null || x === undefined ? "–" : (Math.round(x * 1000) / 10).toFixed(1) + "%");
const ppText = (x) => (x === null || x === undefined ? "–" : (x >= 0 ? "+" : "−") + Math.abs(Math.round(x * 1000) / 10).toFixed(1) + " points");
const pText = (p) => (p === null || p === undefined ? "–" : p < 0.001 ? "< 0.001" : p.toFixed(3));
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const METRICS = () => Object.keys(ANALYTICS_EVENTS).filter((e) => e !== "experiment_exposure").sort();
const LOCALES = () => [...new Set(["en", "de", "cy"].concat((cfg().flags && cfg().flags.locales) || []))].filter((l) => /^[a-z]{2}$/.test(l));

/* fetch with a time limit that never throws: { ok, status, text, error }. */
async function getText(url, timeout = 8000) {
  const ctl = typeof AbortController === "function" ? new AbortController() : null, timer = setTimeout(() => ctl && ctl.abort(), timeout);
  try { const r = await window.fetch(url, { cache: "no-store", credentials: "omit", signal: ctl ? ctl.signal : undefined }); return { ok: r.ok, status: r.status, text: await r.text() }; }
  catch (e) { return { ok: false, status: 0, text: "", error: e && e.name === "AbortError" ? "timeout" : "network" }; }
  finally { clearTimeout(timer); }
}

export function createExperiments({ api, render, flash, download }) {
  const blank = () => ({ id: "", point: Object.keys(POINTS)[0] || "", status: "draft", weights: {}, course: [], locale: [], newUsersOnly: false, start: addDays(today(), 7), end: addDays(today(), 34), metric: "onboarding_done" });
  const EX = { live: null, liveText: "", error: "", checked: null, results: {}, form: blank(), proposal: null };
  const liveUrl = () => {
    const u = typeof cfg().remoteFlagsUrl === "string" ? cfg().remoteFlagsUrl.trim() : "";
    if (!u) return "";
    try { return new URL(u, new URL("../", location.href)).href; } catch (e) { return ""; }
  };

  /* ---------- Loading ---------- */
  async function load() {
    EX.live = null; EX.error = ""; EX.checked = null; EX.results = {}; EX.proposal = null; render();
    const url = liveUrl();
    if (!url) { EX.live = {}; EX.error = "Remote switches are off (remoteFlagsUrl in config.js is empty), so the app reads no experiments."; }
    else {
      const r = await getText(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now());
      if (!r.ok) { EX.live = {}; EX.error = r.status === 404 ? "There is no flags.json at that address yet, so no experiments run." : "The live flags.json could not be read (" + (r.error || "HTTP " + r.status) + ")."; }
      else {
        try { const j = JSON.parse(r.text); if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error("x"); EX.live = j; EX.liveText = r.text; }
        catch (e) { EX.live = {}; EX.liveText = r.text; EX.error = "The live flags.json is not valid JSON, so the app ignores it (and every experiment in it)."; }
      }
    }
    EX.checked = validateExperiments(EX.live.experiments, { points: POINTS, events: ANALYTICS_EVENTS });
    render();
    await Promise.all(EX.checked.experiments.filter((e) => ["running", "ended", "stopped"].includes(stateOf(e))).map(loadResults));
  }
  async function loadResults(e) {
    const to = today() < e.end ? today() : e.end;
    if (to < e.start) return;
    EX.results[e.id] = { loading: true };
    const r = await api.rpc("admin_experiment_results", { p_experiment: e.id, p_metric: e.metric, p_from: e.start, p_to: to });
    const d = r.ok && r.data && typeof r.data === "object" && !Array.isArray(r.data) ? r.data : null;
    EX.results[e.id] = r.ok ? { data: d, from: e.start, to } : { error: r.error && r.error.message };
    if (document.getElementById("ex-build")) readForm();   // keep what was typed in the builder meanwhile
    render();
  }

  /* ---------- Drawing ---------- */
  function resultsHtml(e) {
    const R = EX.results[e.id], sid = "ex-r-" + slug(e.id);
    if (!R) return `<p class="small" id="${sid}">No results yet: it has not started.</p>`;
    if (R.loading) return `<p class="loading small" role="status" id="${sid}">Loading results…</p>`;
    if (R.error) return `<p class="small" id="${sid}">No results: ${esc(R.error)}</p>`;
    const rows = (R.data && Array.isArray(R.data.variants) ? R.data.variants : []).filter((v) => v && typeof v.variant === "string");
    if (!rows.some((v) => num(v.exposed) > 0)) return `<p class="small ex-nodata" id="${sid}">No data yet: nobody has been recorded seeing this experiment between ${esc(R.from)} and ${esc(R.to)}. Only people who agreed to usage statistics take part, and only the first-party store (flags.analytics) reports here.</p>`;
    const ctl = rows.find((v) => v.variant === "control") || { exposed: 0, converted: 0 };
    const small = rows.some((v) => num(v.exposed) < SMALL_SAMPLE.exposed || num(v.converted) < SMALL_SAMPLE.converted);
    const body = rows.map((v) => {
      const t = v.variant === "control" ? null : twoProportion({ n: num(ctl.exposed), x: num(ctl.converted) }, { n: num(v.exposed), x: num(v.converted) });
      const rate = num(v.exposed) ? num(v.converted) / num(v.exposed) : null;
      return `<tr data-variant="${esc(v.variant)}"><th scope="row">${esc(v.variant)}${v.variant === "control" ? " (as now)" : ""}</th><td class="num">${esc(num(v.exposed))}</td><td class="num">${esc(num(v.converted))}</td><td class="num">${pctText(rate)}</td>
        <td class="num">${t ? ppText(t.diff) : "–"}</td><td class="num">${t && t.low !== null ? ppText(t.low) + " to " + ppText(t.high) : "–"}</td><td class="num">${t && t.z !== null ? t.z.toFixed(2) : "–"}</td><td class="num" data-p>${t ? pText(t.p) : "–"}</td></tr>`;
    }).join("");
    return `<table class="atable" id="${sid}"><caption class="sr">${esc(e.id)}: results per variant</caption><thead><tr><th scope="col">Variant</th><th scope="col">Exposed (installs)</th><th scope="col">Then ${esc(e.metric)}</th><th scope="col">Rate</th>
      <th scope="col">Difference from control</th><th scope="col">95% interval</th><th scope="col">z</th><th scope="col">p (two-sided)</th></tr></thead><tbody>${body}</tbody></table>
      <p class="small">${esc(R.from)} to ${esc(R.to)}. A conversion is the metric event on or after the day the person first saw the experiment.${R.data && num(R.data.mixed) ? ` ${esc(num(R.data.mixed))} install(s) recorded in two variants are left out.` : ""}</p>
      ${small ? `<p class="alert small ex-small" role="note"><b>Too few to tell.</b> A variant has fewer than ${SMALL_SAMPLE.exposed} people or ${SMALL_SAMPLE.converted} conversions. Any difference here is very likely chance: do not act on it, and do not stop early because it looks good.</p>` : ""}`;
  }
  function defsHtml() {
    const C = EX.checked;
    if (!C) return `<p class="loading" role="status">Loading…</p>`;
    const list = Array.isArray(EX.live.experiments) ? EX.live.experiments : [];
    if (!list.length && !C.rejected.length) return `<p id="ex-none">No experiments in the live flags.json. Nothing is being tested: everyone sees every point's control.</p>`;
    const rows = C.experiments.map((e) => {
      const st = stateOf(e), t = e.targeting || {};
      const who = [t.course ? t.course.map((c) => COURSE_TEXT[c] || c).join(", ") : "Every course", t.locale ? t.locale.join(", ") : "every language", t.newUsersOnly ? "new people only" : ""].filter(Boolean).join("; ");
      return `<tr data-exp="${esc(e.id)}"><th scope="row"><code>${esc(e.id)}</code></th><td><code>${esc(e.point)}</code></td><td><span class="chip ${st === "running" ? "good" : ""}">${esc(STATE_TEXT[st] || st)}</span></td>
        <td>${e.variants.map((v) => `${esc(v.id)} ${esc(v.weight)}%`).join(", ")}</td><td>${esc(e.start)} to ${esc(e.end)}</td><td><code>${esc(e.metric)}</code></td><td class="small">${esc(who)}</td>
        <td><button class="btn ghost" type="button" data-act="ex-edit" data-id="${esc(e.id)}">Change or stop…</button></td></tr>`;
    }).join("");
    const bad = C.rejected.map((r) => `<li data-rejected="${esc(r.id)}"><code>${esc(r.id || "experiments")}</code> is ignored by the app: it ${esc(whyText(r.why))}.</li>`).join("");
    const results = C.experiments.filter((e) => e.status !== "draft").map((e) => `<section class="card ex-res" aria-labelledby="ex-rh-${esc(slug(e.id))}"><h4 id="ex-rh-${esc(slug(e.id))}">Results: <code>${esc(e.id)}</code></h4>${resultsHtml(e)}</section>`).join("");
    return `${rows ? `<div class="ascroll"><table class="atable" id="ex-table"><caption class="sr">Experiments in the live flags.json</caption><thead><tr><th scope="col">Experiment</th><th scope="col">Point</th><th scope="col">State today</th>
      <th scope="col">Split</th><th scope="col">Dates (UTC)</th><th scope="col">Primary metric</th><th scope="col">Who</th><th scope="col"><span class="sr">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>` : ""}
      ${bad ? `<div class="alert" role="alert"><p><b>Ignored by the app</b> (it breaks a rule; the others still count):</p><ul class="alist" id="ex-rejected">${bad}</ul></div>` : ""}${results}`;
  }
  function builderHtml() {
    const F = EX.form, P = POINTS[F.point];
    const weights = P ? P.variants.map((v) => `<div class="field"><label for="exb-w-${esc(v)}">Weight for ${esc(v)}${v === "control" ? " (as now)" : ""}</label><input type="number" id="exb-w-${esc(v)}" data-exw="${esc(v)}" min="0" max="99" step="1" inputmode="numeric" value="${esc(F.weights[v] !== undefined ? F.weights[v] : Math.floor(100 / P.variants.length) + (v === "control" ? 100 % P.variants.length : 0))}"></div>`).join("") : "";
    const box = (name, value, label, on) => `<label class="choice"><input type="checkbox" data-exb="${name}" value="${esc(value)}" ${on ? "checked" : ""}> ${esc(label)}</label>`;
    const R = EX.proposal, diff = R && R.ok ? diffLines(EX.liveText || "", R.text) : [];
    const p1 = sampleSize(0.4, 0.5), p2 = sampleSize(0.2, 0.25);
    return `<form class="card" data-form="ex-build" id="ex-build" novalidate aria-labelledby="ex-build-h"><h3 id="ex-build-h">Propose an experiment</h3>
      <p class="small">Builds a flags.json with this experiment added (or changed, if the id is already there), checked with the app's rules. It writes nothing: commit the file as <code>www/flags.json</code> in a pull request, as for a feature switch. Only points in <code>features/experiments/points.js</code> can be tested, and only with the variants shipped there.</p>
      <div class="row wrap"><div class="field"><label for="exb-id">Experiment id</label><span class="hint">3 to 40 lower-case letters, digits and dashes. Never reuse one.</span><input type="text" id="exb-id" maxlength="40" autocomplete="off" spellcheck="false" value="${esc(F.id)}"></div>
        <div class="field"><label for="exb-point">Point</label><select class="sel" id="exb-point" data-exb-point>${Object.values(POINTS).map((p) => `<option value="${esc(p.id)}" ${p.id === F.point ? "selected" : ""}>${esc(p.id)}: ${esc(p.about)}</option>`).join("")}</select></div>
        <div class="field"><label for="exb-status">Status</label><select class="sel short" id="exb-status">${["draft", "running", "stopped"].map((s) => `<option value="${s}" ${F.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></div></div>
      <fieldset><legend>Split (whole numbers that add up to 100)</legend><div class="row wrap">${weights}</div></fieldset>
      <fieldset><legend>Courses${P && P.courses ? ` (this point: ${esc(P.courses.join(", "))} only)` : " (none ticked: every course)"}</legend><div class="row wrap">${EXPERIMENT_COURSES.map((c) => box("course", c, COURSE_TEXT[c], F.course.includes(c))).join("")}</div></fieldset>
      <fieldset><legend>Languages (none ticked: every language)</legend><div class="row wrap">${LOCALES().map((l) => box("locale", l, l, F.locale.includes(l))).join("")}</div></fieldset>
      ${box("new", "1", "New people only (their first run started on or after the first day)", F.newUsersOnly)}
      <div class="row wrap"><div class="field"><label for="exb-start">First day (UTC)</label><input type="date" id="exb-start" value="${esc(F.start)}"></div>
        <div class="field"><label for="exb-end">Last day (UTC)</label><span class="hint">Decide it now and keep to it (docs/experiments.md, "Stopping rules").</span><input type="date" id="exb-end" value="${esc(F.end)}"></div>
        <div class="field"><label for="exb-metric">Primary metric (an analytics event)</label><select class="sel" id="exb-metric">${METRICS().map((m) => `<option value="${esc(m)}" ${F.metric === m ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></div></div>
      <p class="small">How many people each variant needs, for a two-sided 5% test with 80% power: about ${esc(p1)} to see 40% become 50%, about ${esc(p2)} to see 20% become 25%. Fewer than that and a real difference will usually be missed.</p>
      <div class="acts"><button class="btn" type="submit">Check the proposal</button><button class="btn ghost" type="button" data-act="ex-new">Start a new one</button></div></form>
      ${R ? `<section class="card" id="ex-proposal" aria-labelledby="ex-proposal-h"><h3 id="ex-proposal-h">${R.ok ? "The proposal follows the rules" : "The proposal breaks the rules"}</h3>
        ${R.errors.length ? `<div role="alert"><ul class="alist" id="ex-errors">${R.errors.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
        ${R.notes && R.notes.length ? `<ul class="alist small" id="ex-notes">${R.notes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
        ${R.ok ? `<h4>Changes from the live file</h4><pre class="swdiff" id="ex-diff" tabindex="0" aria-label="Changes from the live file">${diff.map((d) => `<span class="d${d.op === "+" ? "add" : d.op === "-" ? "del" : "same"}">${esc(d.op + " " + d.line)}</span>`).join("\n")}</pre>
          <div class="acts"><button class="btn" type="button" data-act="ex-download">Download flags.json</button><span class="small">Then commit it as www/flags.json in a pull request, reviewed against docs/experiments.md.</span></div>` : ""}</section>` : ""}`;
  }
  function view() {
    return `<section class="ex" id="ex-section" aria-labelledby="ex-h"><h2 id="ex-h">Experiments</h2>
      <p class="small">Admins only. Read-only: definitions come from the live flags.json${liveUrl() ? ` (<code>${esc(liveUrl())}</code>)` : ""} and are checked with the app's own rules. Only people who agreed to usage statistics take part; everyone else always sees the control. Rules and ethics: <code>docs/experiments.md</code>.</p>
      <div class="alert" id="ex-warn" role="note"><p><b>Before reading any result.</b> Small samples mislead: with a few dozen people per variant, differences of 10 points or more come from chance alone. Do not peek and stop: looking every day and stopping when p drops below 0.05 finds a "winner" far more often than 1 time in 20. Fix the end date and the primary metric before starting, read the result once, at the end, and treat other measures as ideas for the next test.</p></div>
      ${EX.error ? `<p class="alert" role="alert" id="ex-error">${esc(EX.error)}</p>` : ""}
      ${defsHtml()}${builderHtml()}</section>`;
  }

  /* ---------- The builder ---------- */
  function readForm() {
    const F = EX.form, v = (id) => ((document.getElementById(id) || {}).value || "").trim();
    F.id = v("exb-id"); F.point = v("exb-point") || F.point; F.status = v("exb-status") || "draft"; F.start = v("exb-start"); F.end = v("exb-end"); F.metric = v("exb-metric");
    F.weights = {};
    document.querySelectorAll("[data-exw]").forEach((el) => { F.weights[el.dataset.exw] = el.value; });
    const ticked = (n) => [...document.querySelectorAll(`[data-exb="${n}"]`)].filter((el) => el.checked).map((el) => el.value);
    F.course = ticked("course"); F.locale = ticked("locale"); F.newUsersOnly = ticked("new").length > 0;
  }
  function experimentFromForm() {
    const F = EX.form, P = POINTS[F.point];
    const e = { id: F.id, status: F.status, point: F.point, variants: (P ? P.variants : []).map((id) => ({ id, weight: /^\d+$/.test(String(F.weights[id])) ? Number(F.weights[id]) : F.weights[id] })).filter((x) => x.weight !== 0 && x.weight !== "0") };
    const t = {};
    if (F.course.length) t.course = F.course.slice();
    if (F.locale.length) t.locale = F.locale.slice();
    if (F.newUsersOnly) t.newUsersOnly = true;
    if (Object.keys(t).length) e.targeting = t;
    return Object.assign(e, { start: F.start, end: F.end, metric: F.metric });
  }
  function fill(e) {
    const t = e.targeting || {};
    EX.form = { id: e.id, point: e.point, status: e.status === "running" ? "stopped" : e.status, weights: Object.fromEntries(e.variants.map((v) => [v.id, v.weight])),
      course: (t.course || []).slice(), locale: (t.locale || []).slice(), newUsersOnly: !!t.newUsersOnly, start: e.start, end: e.end, metric: e.metric };
    EX.proposal = null;
  }
  const actions = {
    "ex-edit": (b) => {
      const e = ((EX.checked && EX.checked.experiments) || []).find((x) => x.id === b.dataset.id); if (!e) return;
      fill(e); render();
      const f = document.getElementById("exb-status"); if (f) f.focus();
      flash("Copied " + e.id + " into the builder" + (e.status === "running" ? ", with its status set to stopped. Change anything else, then check it." : ". Change it, then check it."), "info");
    },
    "ex-new": () => { EX.form = blank(); EX.proposal = null; render(); const f = document.getElementById("exb-id"); if (f) f.focus(); },
    "ex-download": () => {
      const R = EX.proposal; if (!R || !R.ok) return;
      download("flags.json", R.text, "application/json");
      flash("Downloaded flags.json. Nothing has changed yet: commit it as www/flags.json in a pull request.", "good");
    }
  };
  const forms = {
    "ex-build": () => {
      readForm();
      EX.proposal = proposeExperiment({ live: EX.live || {}, experiment: experimentFromForm(), points: POINTS, events: ANALYTICS_EVENTS });
      render();
      const h = document.getElementById("ex-proposal-h"); if (h) { h.tabIndex = -1; h.focus(); }
    }
  };
  /* Choosing another point redraws the weights for its variants (the rest of the form is kept). */
  function onChange(el) {
    if (!el || !el.matches || !el.matches("[data-exb-point]")) return false;
    readForm(); EX.form.weights = {}; EX.proposal = null; render();
    const s = document.getElementById("exb-point"); if (s) s.focus();
    return true;
  }
  return { EX, view, load, actions, forms, onChange };
}
