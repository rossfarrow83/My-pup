/* The admin console's Retention tab, with the operations tabs (docs/retention.md; supabase/migrations/0045_retention_schedule.sql).
   Admins only. Wording is English only, like the rest of the console.

   - Whether scheduled deletion is on (retention_control.retention_enabled, OFF until the owner agrees the periods:
     decision D10), who changed it, when and why; whether pg_cron runs the nightly job; the last run.
   - What the last dry run would delete: per item (with its period, whether the period is an assumption, and where it
     comes from) and per table. Periods "to be confirmed" show as off: nothing is deleted for them.
   - Run a dry run now (counts only), turn scheduled deletion on (the typed word ENABLE and a reason, for the record of
     the D10 decision) or off (a reason). Each goes in the audit log. Nothing here deletes anything by itself: a real run
     only happens on the schedule (or the owner's SQL) once it is on.

   createRetention(deps) returns { tabs, views, load, reset, actions, clear }, wired in js/admin/console.js. */
import { esc, when } from "./util.js";

const NOT_RUN = "The retention functions are not in the database yet. Run supabase/migrations/0045_retention_schedule.sql on the project.";
const VIA = { database: "the nightly schedule or the SQL editor", service: "a Worker (service role)", admin: "the admin console" };
const errText = (r) => (r.error && r.error.code === "not_set_up" ? NOT_RUN : r.error.message);
const chip = (text, kind, extra) => `<span class="chip ${kind || ""}" ${extra || ""}>${esc(text)}</span>`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/* A period from the database's months and days: "12 months", "90 days", "1 day"; null when it is to be confirmed. */
export function periodText(months, days) {
  if (months == null && days == null) return null;
  const parts = [];
  if (months) parts.push(plural(months, "month", "months"));
  if (days || !parts.length) parts.push(plural(days || 0, "day", "days"));
  return parts.join(" and ");
}
/* Rows of a run ([{ item, table, action, rows }]) added up per table: [[table, deleted, cleared]], largest first. */
export function perTable(rows) {
  const m = new Map();
  for (const r of rows || []) {
    const t = m.get(r.table) || [r.table, 0, 0];
    if (r.action === "clear") t[2] += Number(r.rows) || 0; else t[1] += Number(r.rows) || 0;
    m.set(r.table, t);
  }
  return [...m.values()].sort((a, b) => (b[1] + b[2]) - (a[1] + a[2]) || a[0].localeCompare(b[0]));
}

export function createRetention({ api, render, flash, msg, ask }) {
  const R = { status: null, error: "" };

  function vSwitch(s) {
    const on = !!s.enabled, last = s.last_run;
    const sched = s.scheduled ? "Every night at 03:23 UTC (pg_cron job trialrun-retention)."
      : s.pg_cron ? "pg_cron is installed but the job is not scheduled: run select public.retention_schedule(); in the SQL editor."
      : "pg_cron is not installed here: switch it on (Database, Extensions) and run select public.retention_schedule();, or call run_retention from a Worker's daily cron.";
    return `<article class="acard" id="rt-switch" aria-labelledby="rt-switch-h"><header class="row wrap"><h3 id="rt-switch-h" class="grow">Scheduled deletion</h3>
        ${chip(on ? "On: deleting" : "Off: counting only", on ? "warn" : "good", 'id="rt-state"')}</header>
      <p>${on ? "Each night, rows past their period are deleted for good, and fields past theirs are cleared."
        : "Each night the clean-up only counts what it would delete (a dry run) and deletes nothing. It stays off until the owner agrees the periods (decision D10)."}</p>
      <dl class="adl">
        <dt>Last changed</dt><dd>${s.changed_at ? `${esc(when(s.changed_at))} by ${esc(s.changed_by || "")}${s.reason ? `: “${esc(s.reason)}”` : ""}` : "Never (off since the start)"}</dd>
        <dt>Schedule</dt><dd id="rt-schedule">${esc(sched)}</dd>
        <dt>Last run</dt><dd id="rt-last">${last ? `${esc(when(last.ran_at))}, ${last.dry_run ? "a dry run" : "a real run"} from ${esc(VIA[last.via] || "the database")}: ${esc(plural(Number(last.total) || 0, "row", "rows"))} ${last.dry_run ? "would go" : "deleted or cleared"}` : "None yet"}</dd>
      </dl>
      <div class="acts"><button class="btn ghost" data-act="rt-dry">Run a dry run now…</button>
        ${on ? `<button class="btn" data-act="rt-off">Turn off…</button>` : `<button class="btn danger" data-act="rt-on">Turn on…</button>`}</div></article>`;
  }
  function vItems(s) {
    const counts = (s.last_dry_run && s.last_dry_run.items) || {};
    const rows = (s.items || []).map((i) => {
      const p = periodText(i.months, i.days), n = counts[i.item];
      return `<tr data-item="${esc(i.item)}"><th scope="row"><code>${esc(i.item)}</code><span class="small rt-what">${esc(i.what || "")}</span></th>
        <td>${p ? esc(p) : "To be confirmed (off)"}${i.assumption ? " " + chip("Assumption", "warn") : ""}</td>
        <td>${(i.tables || []).map((t) => `<code>${esc(t)}</code>`).join(" ")}</td>
        <td class="num">${p && typeof n === "number" ? esc(n) : "–"}</td>
        <td class="small">${esc(i.source || "")}</td></tr>`;
    }).join("");
    return `<h3>Each item</h3><p class="small">${s.last_dry_run ? `From the last dry run, ${esc(when(s.last_dry_run.ran_at))}.` : "No dry run yet: run one to see the counts."} Periods marked as an assumption are not stated in the privacy notice, or a document calls them a placeholder.</p>
      <div class="ascroll"><table class="atable" id="rt-items"><caption class="sr">Retention items, their periods and the last dry run's counts</caption>
        <thead><tr><th scope="col">Item</th><th scope="col">Period</th><th scope="col">Tables</th><th scope="col">Would go</th><th scope="col">Where the period comes from</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="5">No items</td></tr>`}</tbody></table></div>`;
  }
  function vTables(s) {
    const t = perTable(s.last_dry_run && s.last_dry_run.rows);
    return `<h3>Each table</h3>${t.length ? `<div class="ascroll"><table class="atable" id="rt-tables"><caption class="sr">Rows the last dry run would delete or clear, per table</caption>
        <thead><tr><th scope="col">Table</th><th scope="col">Rows deleted</th><th scope="col">Rows with a field cleared</th></tr></thead>
        <tbody>${t.map(([name, del, clr]) => `<tr data-table="${esc(name)}"><th scope="row"><code>${esc(name)}</code></th><td class="num">${esc(del)}</td><td class="num">${esc(clr)}</td></tr>`).join("")}</tbody></table></div>`
      : `<p class="small">No dry run yet.</p>`}`;
  }
  function vRuns(s) {
    const runs = s.runs || [];
    return `<h3>Recent runs</h3>${runs.length ? `<ul class="alist" id="rt-runs">${runs.map((r) => `<li>${esc(when(r.ran_at))}: ${r.dry_run ? "dry run" : "real run"} from ${esc(VIA[r.via] || "the database")}, ${esc(plural(Number(r.total) || 0, "row", "rows"))}</li>`).join("")}</ul>` : `<p class="small">None yet.</p>`}`;
  }
  function vRetention() {
    const s = R.status;
    const head = `<div class="row wrap"><h2 class="grow">Retention</h2><button class="btn ghost" data-act="rt-reload">Reload</button></div>
      <p class="small">How long personal data is kept, and the nightly clean-up that deletes it. The periods and where each comes from: <code>docs/retention.md</code>. Admins only; counts only, never anyone's data.</p>${msg()}`;
    if (s === null) return head + (R.error ? `<div class="card"><p>${esc(R.error)}</p></div>` : `<p class="loading" role="status">Loading…</p>`);
    return head + vSwitch(s) + vItems(s) + vTables(s) + vRuns(s);
  }

  async function load() {
    R.status = null; R.error = ""; render();
    const r = await api.rpc("admin_retention_status", {});
    if (!r.ok) { R.error = errText(r); render(); return; }
    R.status = r.data || null; render();
  }

  const actions = {
    "rt-reload": () => load(),
    "rt-dry": async () => {
      const a = await ask({ title: "Run a dry run now", intro: "Counts what the clean-up would delete today, item by item and table by table. Nothing is deleted.", okLabel: "Run the dry run",
        reasonHint: "Required. It goes in the audit log with your name and the time (for example: figures for the D10 meeting)." });
      if (!a) return;
      const r = await api.rpc("admin_retention_dry_run", { p_reason: a.reason });
      if (!r.ok) return flash(errText(r), "bad");
      await load(); flash("Dry run done: nothing was deleted. The counts are below.", "good");
    },
    "rt-on": async () => {
      const a = await ask({ title: "Turn on scheduled deletion",
        intro: "From the next nightly run, every row past its period is deleted for good, and fields past theirs are cleared. Only do this once the owner has agreed the periods (decision D10), and the privacy notice says the same.",
        okLabel: "Turn on", danger: true, confirmWord: "ENABLE",
        reasonHint: "Required. Record the D10 decision: who agreed the periods, and when. It goes in the audit log with the periods in force." });
      if (!a) return;
      const r = await api.rpc("admin_retention_switch", { p_on: true, p_reason: a.reason, p_confirm: a.confirm });
      if (!r.ok) return flash(errText(r), "bad");
      await load(); flash("Scheduled deletion is on. The next nightly run deletes what is past its period.", "good");
    },
    "rt-off": async () => {
      const a = await ask({ title: "Turn off scheduled deletion", intro: "The nightly run goes back to counting only. Nothing already deleted comes back.", okLabel: "Turn off" });
      if (!a) return;
      const r = await api.rpc("admin_retention_switch", { p_on: false, p_reason: a.reason, p_confirm: null });
      if (!r.ok) return flash(errText(r), "bad");
      await load(); flash("Scheduled deletion is off: the nightly run only counts.", "good");
    }
  };

  /* [id, label, minimum role, flag, the tab it goes before]: after Content status, with the other operations tabs. */
  const tabs = [["retention", "Retention", "admin", null, "audit"]];
  const views = { retention: vRetention };
  const reset = (tab) => { if (tab === "retention") { R.status = null; R.error = ""; } };
  const clear = () => { R.status = null; R.error = ""; };
  return { R, tabs, views, load, reset, actions, clear };
}
