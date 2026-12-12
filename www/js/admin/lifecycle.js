/* The admin console's Lifecycle section, under Insights (admins only, flags.lifecycle; docs/lifecycle.md). Read-only.

   Counts from admin_lifecycle_stats (supabase/migrations/0031_lifecycle.sql): how many accounts have lifecycle emails
   on, how many kept a puppy day date with their account, which steps people turned off, and for each lifecycle email
   how many are waiting, sent, skipped, expired or cancelled, with the reasons; and the opt-outs (in the app, the
   email's own unsubscribe link, and unsubscribing from all emails). Only counts reach the page: never an address,
   a date or an account. The cards in the app are not counted here: they stay on the phone (usage statistics, with
   consent, count lifecycle_message by step in the Insights counts above).

   createLifecycle({ api, render }) returns { LC, view, load }, wired in js/admin/console.js. */
import { esc } from "./util.js";

const STEP_TEXT = { welcome: "Welcome", first_stop: "Stop 1 not finished", test_ready: "Test ready", certificate: "Certificate", countdown: "Puppy day countdown", arrived: "After puppy day" };
const num = (v) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);

export function createLifecycle({ api, render }) {
  const LC = { data: null, loading: false, error: "" };
  function view() {
    const d = LC.data;
    const head = `<section class="lc-admin" id="lifecycle" aria-labelledby="lc-admin-h"><h2 id="lc-admin-h">Lifecycle messages</h2>
      <p class="small">Read-only counts. Emails go only to signed-in people who turned them on in the app; the cards stay on people's phones and are not counted here. Outbox rows are kept 90 days, so the email counts cover about that long.</p>
      ${LC.error ? `<p class="alert" role="alert" id="lc-admin-error">${esc(LC.error)}</p>` : ""}`;
    if (LC.loading || !d) return head + (LC.error ? "" : `<p class="loading" role="status">Loading lifecycle counts…</p>`) + `</section>`;
    const p = d.people || {}, o = d.opt_outs || {};
    const off = Object.entries(p.steps_off || {}).map(([k, v]) => `<tr><th scope="row">${esc(STEP_TEXT[k] || k)}</th><td class="num">${esc(num(v))}</td></tr>`).join("");
    const rows = (d.emails || []).map((e) => {
      const why = Object.entries(e.reasons || {}).sort((a, b) => num(b[1]) - num(a[1])).map(([k, v]) => `${esc(k)}: ${esc(num(v))}`).join(", ") || "–";
      return `<tr><th scope="row">${esc(e.template)}<br><span class="small">${esc(STEP_TEXT[e.step] || e.step)}, ${esc(e.type)}</span></th>${["pending", "sent", "skipped", "expired", "cancelled", "failed"].map((k) => `<td class="num">${esc(num(e[k]))}</td>`).join("")}<td class="small">${why}</td></tr>`;
    }).join("");
    return head + `<div class="agrid two">
        <div class="card"><h3>People</h3><table class="atable" id="lc-admin-people"><caption class="sr">Lifecycle emails: people</caption><tbody>
          <tr><th scope="row">Emails on</th><td class="num">${esc(num(p.emails_on))}</td></tr>
          <tr><th scope="row">Puppy day date kept with the account</th><td class="num">${esc(num(p.arrival_synced))}</td></tr></tbody></table>
          <table class="atable"><caption class="sr">Steps turned off</caption><thead><tr><th scope="col">Step turned off (emails on)</th><th scope="col">People</th></tr></thead><tbody>${off}</tbody></table></div>
        <div class="card"><h3>Opt-outs</h3><table class="atable" id="lc-admin-optouts"><caption class="sr">Lifecycle emails: opt-outs</caption><tbody>
          <tr><th scope="row">Turned off in the app</th><td class="num">${esc(num(o.in_app))}</td></tr>
          <tr><th scope="row">"Stop these emails" link</th><td class="num">${esc(num(o.email_link))}</td></tr>
          <tr><th scope="row">Unsubscribed from all emails</th><td class="num">${esc(num(o.all_emails))}</td></tr></tbody></table></div></div>
      <div class="card"><h3>Emails per step</h3><table class="atable" id="lc-admin-emails"><caption class="sr">Lifecycle emails per step</caption>
        <thead><tr><th scope="col">Email</th><th scope="col">Waiting</th><th scope="col">Sent</th><th scope="col">Skipped</th><th scope="col">Expired</th><th scope="col">Cancelled</th><th scope="col">Failed</th><th scope="col">Why skipped or cancelled</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="8">No lifecycle emails yet</td></tr>`}</tbody></table></div></section>`;
  }
  async function load() {
    LC.loading = true; LC.error = ""; render();
    const r = await api.rpc("admin_lifecycle_stats", {});
    LC.loading = false;
    if (r.ok) LC.data = r.data || null; else { LC.data = null; LC.error = r.error.message; }
    render();
  }
  return { LC, view, load };
}
