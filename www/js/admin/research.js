/* The admin console's "Research data" tab (admins only, with flags.research; supabase/migrations/0038_research.sql;
   docs/research-data.md). Wording is English only, like the rest of the console.

   THERE IS NO RESEARCH PARTNER YET. The tab exists so the owner can check the machinery, and later make exports for a
   partner once a data-sharing agreement is signed, the DPIA is done and the partner's ethics approval is in place.

   1. Who is taking part: people with research consent (no number below k), by consent wording version.
   2. Settings: k (10 to 100, never lower) and the largest share of people an export may leave out (0 to 20%).
   3. Make an export: the data-sharing agreement reference is required (free text; the button stays disabled until it is
      given, and while flags.research is off), optional noise on aggregate counts. The database builds the four files
      (research-data.csv, aggregates.csv, data-dictionary.md, manifest.json with hashes), records the export with the
      agreement reference in the audit log, and the page downloads them. The report says what was generalised and how
      many people were left out.
   4. Past exports: date, who, agreement, rows, suppressed, hashes.

   createResearch(deps) returns { tabs, views, load, reset, actions, forms, onChange, clear }, wired in js/admin/console.js.
   Pure helpers (exportReady, FILES) are exported for tests/research.js. */
import { esc, when } from "./util.js";

export const FILES = ["research-data.csv", "aggregates.csv", "data-dictionary.md", "manifest.json"];
const TYPES = { "research-data.csv": "text/csv;charset=utf-8", "aggregates.csv": "text/csv;charset=utf-8", "data-dictionary.md": "text/markdown;charset=utf-8", "manifest.json": "application/json" };
/* The export button: only with flags.research on and an agreement reference of at least 3 characters. */
export const exportReady = (ref, flagOn) => !!flagOn && String(ref || "").trim().length >= 3 && String(ref || "").trim().length <= 200;

export function createResearch({ api, render, flash, download, flagOn, msg }) {
  const R = { sum: null, ref: "", noise: false, last: null, busy: false };
  const fail = (r) => { flash(r.error.message, "bad"); return false; };
  async function load() { R.sum = null; render(); const r = await api.rpc("admin_research_summary", {}); R.sum = r.ok ? r.data : false; if (!r.ok) fail(r); render(); }
  const on = () => flagOn("research");
  const fewer = (k) => `fewer than ${esc(k)}`;

  function summaryHtml() {
    const s = R.sum;
    if (s === null) return `<p class="loading" role="status">Loading…</p>`;
    if (s === false) return `<div class="card"><p>The research functions could not be read. Has supabase/migrations/0038_research.sql been run?</p></div>`;
    return `<section class="card" id="rs-sum" aria-labelledby="rs-sum-h"><h3 id="rs-sum-h">Who is taking part</h3>
      <p id="rs-consenting">${s.consenting == null ? `People with research consent: ${fewer(s.k)}.` : `People with research consent: <b>${esc(s.consenting)}</b>.`}
        <span class="small">Signed-in people who agreed, are 18 or over by their own say-so, and have not withdrawn. Staff accounts are never included.</span></p>
      <table class="atable" id="rs-versions"><caption class="sr">Consent wording versions</caption><thead><tr><th scope="col">Consent wording version</th><th scope="col">People</th></tr></thead>
        <tbody>${(s.versions || []).map((v) => `<tr><td><code>${esc(v.version)}</code></td><td class="num">${v.people == null ? fewer(s.k) : esc(v.people)}</td></tr>`).join("") || `<tr><td colspan="2">Nobody yet</td></tr>`}</tbody></table></section>`;
  }
  function settingsHtml() {
    const s = R.sum; if (!s) return "";
    return `<section class="card" id="rs-settings" aria-labelledby="rs-settings-h"><h3 id="rs-settings-h">De-identification settings</h3>
      <p class="small">k is the smallest group anyone in an export can be in (by course, place, age band and start month). It cannot go below 10. People who would still be in a smaller group after generalising are left out, up to the share below; past that, the quasi-identifiers are generalised further. Last changed ${esc(when(s.updated_at))}.</p>
      <form class="aform" data-form="rs-settings" novalidate>
        <div class="field"><label for="rs-k">k (10 to 100)</label><input type="number" id="rs-k" min="10" max="100" value="${esc(s.k)}"></div>
        <div class="field"><label for="rs-pct">Most people an export may leave out, per cent (0 to 20)</label><input type="number" id="rs-pct" min="0" max="20" step="0.5" value="${esc(s.max_suppress_pct)}"></div>
        <div class="field"><label for="rs-why">Reason (goes in the audit log)</label><input type="text" id="rs-why" maxlength="200"></div>
        <div class="acts"><button class="btn ghost" type="submit">Save settings</button></div></form></section>`;
  }
  function exportHtml() {
    const ready = exportReady(R.ref, on());
    return `<section class="card" id="rs-export" aria-labelledby="rs-export-h"><h3 id="rs-export-h">Make an export</h3>
      <p class="small">Only for a research partner named in a signed data-sharing agreement, after the DPIA, with the partner's ethics approval in place and the lawyer's sign-off (docs/research-data.md). Every export is recorded in the audit log with the reference below, and cannot be recalled once handed over.</p>
      ${on() ? "" : `<p class="alert" id="rs-flag-off">Research data is switched off (flags.research). Exports are disabled.</p>`}
      <form class="aform" data-form="rs-export" novalidate>
        <div class="field"><label for="rs-ref">Data-sharing agreement reference (required)</label><span class="hint" id="rs-ref-hint">As written on the signed agreement, e.g. its title, date and version. Free text, 3 to 200 characters.</span>
          <input type="text" id="rs-ref" maxlength="200" autocomplete="off" aria-describedby="rs-ref-hint" value="${esc(R.ref)}"></div>
        <label class="choice"><input type="checkbox" id="rs-noise" style="width:24px;height:24px" ${R.noise ? "checked" : ""}> Add small random noise (−2 to +2) to the counts in aggregates.csv. Row-level data never gets noise.</label>
        <div class="acts"><button class="btn" type="submit" id="rs-go" ${ready && !R.busy ? "" : "disabled"} aria-describedby="rs-go-hint">${R.busy ? "Making the export…" : "Make export and download"}</button></div>
        <p class="small" id="rs-go-hint">${on() ? "The button works once an agreement reference is entered." : "Switch on flags.research first."}</p></form>
      ${R.last ? lastHtml() : ""}</section>`;
  }
  function lastHtml() {
    const x = R.last, rep = x.report || {}, g = rep.generalisation || {};
    return `<div class="card" id="rs-report" role="status" aria-labelledby="rs-report-h"><h4 id="rs-report-h">Export ${esc(String(x.export_id).slice(0, 8))}: what was done</h4>
      <ul class="alist">
        <li>Rows in the file: <b>${esc(rep.rows)}</b> of ${esc(rep.people)} consenting people. Left out (in a group smaller than k = ${esc(rep.k)}): <b>${esc(rep.suppressed)}</b>.</li>
        <li>Generalised: course as ${esc(g.course)}; place as ${esc(g.place)}; age band as ${esc(g.age_band)}; start month as ${esc(g.start_month)}.</li>
        <li>Groups: ${esc(rep.equivalence_classes)}, the smallest with ${esc(rep.smallest_class)} people.</li>
        <li>Consent versions: ${Object.entries(rep.consent_versions || {}).map(([v, n]) => `${esc(v)}: ${esc(n)}`).join(", ") || "none"}.</li>
        <li>Noise on aggregate counts: ${rep.aggregate_noise ? "yes" : "no"}. Row-level data: never.</li></ul>
      <p class="small">The hashes of every file are in manifest.json. Download them again:</p>
      <div class="row wrap">${FILES.map((f) => `<button class="btn ghost" data-act="rs-file" data-file="${esc(f)}">${esc(f)}</button>`).join("")}</div></div>`;
  }
  function pastHtml() {
    const list = (R.sum && R.sum.exports) || [];
    return `<section class="card" id="rs-past" aria-labelledby="rs-past-h"><h3 id="rs-past-h">Past exports</h3>
      <table class="atable"><caption class="sr">Past research exports</caption><thead><tr><th scope="col">When</th><th scope="col">By</th><th scope="col">Data-sharing agreement</th><th scope="col">Rows</th><th scope="col">Left out</th><th scope="col">k</th><th scope="col">Noise</th><th scope="col">Manifest SHA-256</th></tr></thead>
        <tbody>${list.map((x) => `<tr><td>${esc(when(x.created_at))}</td><td>${esc(x.actor_email || "")}</td><td>${esc(x.agreement_ref)}</td><td class="num">${esc(x.rows_out)}</td><td class="num">${esc(x.suppressed)}</td><td class="num">${esc(x.k)}</td><td>${x.aggregate_noise ? "Aggregates" : "No"}</td><td><code class="small">${esc(String(x.manifest_sha256 || "").slice(0, 16))}…</code></td></tr>`).join("") || `<tr><td colspan="8">No exports yet</td></tr>`}</tbody></table></section>`;
  }
  const vResearch = () => `<h2>Research data</h2>${msg()}
    <p class="small" id="rs-intro">An anonymised outcomes dataset for a university research partner. <b>There is no partner yet.</b> Nothing leaves this console unless an admin makes an export here. Only people who gave the separate research consent are included; see docs/research-data.md for the method and the owner's steps.</p>
    ${summaryHtml()}${settingsHtml()}${R.sum ? exportHtml() : ""}${R.sum ? pastHtml() : ""}`;

  function syncButton() {
    const b = document.getElementById("rs-go"); if (!b) return;
    b.disabled = R.busy || !exportReady(R.ref, on());
  }
  /* The button follows the reference as it is typed (the console's own listeners handle click, submit and change). */
  document.addEventListener("input", (e) => { if (e.target && e.target.id === "rs-ref") { R.ref = e.target.value; syncButton(); } });
  function onChange(el) {
    if (el.id === "rs-noise") { R.noise = !!el.checked; return true; }
    if (el.id === "rs-ref") { R.ref = el.value; syncButton(); return true; }
    return false;
  }
  const val = (f, id) => ((f.querySelector("#" + id) || {}).value || "").trim();
  const forms = {
    "rs-settings": async (f) => {
      const k = Number(val(f, "rs-k")), pct = Number(val(f, "rs-pct")), why = val(f, "rs-why");
      if (!(Number.isInteger(k) && k >= 10 && k <= 100)) return flash("k must be a whole number from 10 to 100.", "bad");
      if (!(pct >= 0 && pct <= 20)) return flash("The share left out must be from 0 to 20 per cent.", "bad");
      if (why.length < 3) return flash("Give a reason (at least 3 characters). It goes in the audit log.", "bad");
      const r = await api.rpc("admin_research_settings_set", { p_k: k, p_max_suppress_pct: pct, p_reason: why });
      if (!r.ok) return fail(r);
      flash("Settings saved.", "good"); await load();
    },
    "rs-export": async (f) => {
      R.ref = val(f, "rs-ref"); R.noise = !!(f.querySelector("#rs-noise") || {}).checked;
      if (!exportReady(R.ref, on()) || R.busy) return syncButton();
      R.busy = true; syncButton();
      const r = await api.rpc("admin_research_export", { p_agreement_ref: R.ref, p_aggregate_noise: R.noise });
      R.busy = false;
      if (!r.ok) { syncButton(); return fail(r); }
      R.last = r.data;
      for (const name of FILES) download(name, r.data.files[name], TYPES[name]);
      flash(`Export made: ${r.data.report.rows} row(s), ${r.data.report.suppressed} left out. Four files downloaded; the export is recorded in the audit log.`, "good");
      await load();
      const rep = document.getElementById("rs-report-h"); if (rep) { rep.tabIndex = -1; rep.focus(); }
    }
  };
  const actions = {
    "rs-file": (b) => { const name = b.dataset.file; if (!R.last || !FILES.includes(name)) return; download(name, R.last.files[name], TYPES[name]); }
  };
  const tabs = [["research", "Research data", "admin", "research", "audit"]];
  const views = { research: vResearch };
  function reset(tab) { if (tab !== "research") { R.last = null; R.ref = ""; R.noise = false; } }
  /* On sign-out: no files or references stay in memory. */
  function clear() { R.sum = null; R.last = null; R.ref = ""; R.noise = false; }
  return { R, tabs, views, load, reset, actions, forms, onChange, clear };
}
