/* The admin console's Campaign tab: running the Kickstarter campaign and fulfilling the rewards (admins only, with
   flags.backers; supabase/migrations/0028_kickops.sql; docs/kickstarter-operations.md). Wording is English only.

   1. Dashboard: the funded total against the goal in data/backers.json (typed in from Kickstarter's dashboard, or taken
      from the imported backer report: nothing is read from Kickstarter), backers per tier at each stage (imported, code
      issued, email waiting, emailed, redeemed, revoked), the redemption rate and what is still outstanding.
   2. The fulfilment checklist, ticked by admins (who and when are kept).
   3. Send the rewards: backers by stage; download codes for a mail-merge (new codes, shown once), email codes through
      the email Worker (only when it is set up and sending; typed confirmation with the number; at most 500 a press,
      2,000 a day, 10 a minute), resend one, flag a bounce or failure by hand, and a status CSV without codes.
   4. Add a backer by hand: a late pledge, or a reward given outside the backer report.
   5. Before launch: the "Tell me when it launches" list from back.html (counts, a CSV of the people who may be
      emailed, and the one-off "we are live" email with a typed confirmation).
   6. Campaign updates and stretch goals for back.html and supporters.html: edited here, downloaded as
      data/campaign-updates.json, then deployed with the site.
   The import of the backer report itself is in the Backers tab (js/admin/backers.js).

   createKickops(deps) returns { tabs, views, load, reset, actions, forms, onChange, clear }, wired in js/admin/console.js. */
import { day, esc, html, when } from "./util.js";
import { healthUrl } from "./ops-lib.js";
import { codesCsv } from "./backers.js";
import { CHECKLIST, STAGES, STAGE_LABEL, WHY, UPDATE_KINDS, cleanUpdate, emailGate, emailable, figures, gbp, issuable, launchCsv,
  outstanding, statusCsv, updateProblems, updatesFile } from "./kickops-lib.js";

const NOT_RUN = "The campaign functions are not in the database yet. Run supabase/migrations/0028_kickops.sql (after 0019 and 0020) on the project.";
const LANGS = [["en", "English"], ["cy", "Welsh (draft wording)"], ["de", "German (draft wording)"]];
const chip = (text, kind) => `<span class="chip ${kind || ""}">${esc(text)}</span>`;

export function createKickops({ api, render, flash, download, msg, ask }) {
  const K = { dash: null, tiers: [], goal: 0, stage: "all", search: "", rows: null, launch: null, health: null, updates: null, editing: null, busy: false };
  const cfg = () => window.TR_CONFIG || {};
  const tierName = (id) => (K.tiers.find((x) => x.id === id) || {}).name || id;
  const fail = (r) => { flash(r.error && r.error.code === "not_set_up" ? NOT_RUN : r.error.message, "bad"); return false; };

  /* ---------- Loading ---------- */
  async function loadTiers() {
    if (K.tiers.length) return;
    try { const r = await fetch("../data/backers.json", { cache: "no-cache" }); const j = r.ok ? await r.json() : null; K.tiers = ((j && j.items) || []).map((x) => ({ id: x.id, price: x.price, name: x.name })); K.goal = (j && j.goal) || 0; } catch (e) { /* the page shows ids */ }
  }
  async function loadHealth() {
    const url = healthUrl(cfg().emailUrl);
    if (!url || !(cfg().flags && cfg().flags.emails === true)) { K.health = { ok: false, sending: false, unset: true }; return; }
    const ctl = typeof AbortController === "function" ? new AbortController() : null, t = setTimeout(() => ctl && ctl.abort(), 8000);
    try { const r = await fetch(url, { cache: "no-store", credentials: "omit", signal: ctl ? ctl.signal : undefined }); const j = r.ok ? await r.json() : null; K.health = { ok: !!(j && j.ok), sending: !!(j && j.sending === true) }; }
    catch (e) { K.health = { ok: false, sending: false }; }
    finally { clearTimeout(t); }
  }
  async function loadUpdates() {
    try { const r = await fetch("../data/campaign-updates.json", { cache: "no-cache" }); const j = r.ok ? await r.json() : null; K.updates = ((j && j.items) || []).map(cleanUpdate); } catch (e) { K.updates = []; }
  }
  async function loadDash() { const r = await api.rpc("admin_kickops_dashboard", {}); K.dash = r.ok ? r.data : false; if (!r.ok) fail(r); }
  async function loadRows() { const r = await api.rpc("admin_kickops_backers", { p_stage: K.stage, p_search: K.search || null, p_limit: 2000 }); K.rows = r.ok ? r.data || [] : []; if (!r.ok) fail(r); }
  async function load() {
    await Promise.all([loadTiers(), loadHealth(), K.updates ? null : loadUpdates(), loadDash(), loadRows()]);
    render();
  }
  const refresh = async () => { await Promise.all([loadDash(), loadRows()]); render(); };

  /* ---------- Drawing ---------- */
  const gate = () => emailGate(cfg(), K.health);
  function dashHtml() {
    const d = K.dash;
    if (d === null) return `<p class="loading" role="status">Loading…</p>`;
    if (d === false) return `<div class="card"><p>${esc(NOT_RUN)}</p></div>`;
    const f = figures(d, K.goal), out = outstanding(d);
    const tile = (id, big, label, extra) => `<div class="tile" id="${id}"><b>${esc(big)}</b><span>${label}</span>${extra || ""}</div>`;
    return `<section class="card" id="ko-dash" aria-labelledby="ko-dash-h"><h3 id="ko-dash-h">Dashboard</h3>
      <div class="tiles">
        ${tile("ko-funded", f.funded == null ? "Not entered" : gbp(f.funded), `funded${f.goal ? " of " + esc(gbp(f.goal)) + " goal" : ""}`,
          f.funded == null ? `<span class="small">Type it in from Kickstarter's dashboard</span>` : `<span class="small">${esc(f.fundedPct)}% of the goal · ${f.fundedSource === "import" ? "from the import" : "typed in"} ${esc(day(f.fundedAt))}</span>`)}
        ${tile("ko-backers", f.fundedBackers == null ? f.imported : f.fundedBackers, f.fundedBackers == null ? "backers imported" : "backers on Kickstarter", `<span class="small">${esc(f.imported)} imported${f.late ? `, ${esc(f.late)} added by hand` : ""}</span>`)}
        ${tile("ko-redeemed", f.redeemed, "rewards redeemed", `<span class="small">${esc(f.redemptionPct)}% of ${esc(f.backers)} backers</span>`)}
        ${tile("ko-imported-gbp", gbp(f.importedGbp), "pledged in the imported report", `<span class="small">${f.otherCurrency ? esc(f.otherCurrency) + " pledge(s) in another currency not counted" : "pounds only"}${f.noPledge ? `, ${esc(f.noPledge)} with no amount` : ""}</span>`)}
      </div>
      ${f.goal && f.funded != null ? `<p><label for="ko-progress">Funded against the goal</label> <progress id="ko-progress" max="${esc(f.goal)}" value="${esc(Math.min(f.funded, f.goal))}">${esc(f.fundedPct)}%</progress> ${esc(f.fundedPct)}%</p>` : ""}
      <div class="acts"><button class="btn ghost" data-act="ko-funded">Set the funded total…</button>
        <button class="btn ghost" data-act="ko-funded-import" ${f.importedGbp > 0 ? "" : "disabled"}>Use the import's total (${esc(gbp(f.importedGbp))}, ${esc(f.imported)} backers)…</button></div>
      <p class="small">Kickstarter's own total is the one that counts: it includes pledges that later failed and is before Kickstarter's and the payment fees. Nothing here is read from Kickstarter.</p>
      <table class="atable" id="ko-tiers"><caption class="sr">Backers per tier at each stage</caption><thead><tr><th scope="col">Tier</th><th scope="col">Backers</th><th scope="col">No code yet</th><th scope="col">Code issued</th><th scope="col">Email waiting</th><th scope="col">Emailed</th><th scope="col">Redeemed</th><th scope="col">Revoked</th></tr></thead>
        <tbody>${(d.tiers || []).map((t) => `<tr><th scope="row">£${esc(t.pledge_gbp)} ${esc(tierName(t.tier))}</th>${["backers", "imported", "issued", "queued", "emailed", "redeemed", "revoked"].map((k) => `<td class="num">${esc(t[k] || 0)}</td>`).join("")}</tr>`).join("")}</tbody></table>
      <h4>Outstanding</h4>${out.length ? `<ul class="alist" id="ko-outstanding">${out.map(([n, text, where]) => `<li><b>${esc(n)}</b> ${esc(text)} <span class="small">(${esc(where)})</span></li>`).join("")}</ul>` : `<p id="ko-outstanding">Nothing outstanding.</p>`}
    </section>`;
  }
  function checklistHtml() {
    const done = (K.dash && K.dash.campaign && K.dash.campaign.checklist) || {};
    return `<section class="card" id="ko-check" aria-labelledby="ko-check-h"><h3 id="ko-check-h">Fulfilment checklist</h3>
      ${CHECKLIST.map(([phase, items]) => `<fieldset class="field"><legend>${esc(phase)}</legend>${items.map(([id, text]) => `<label class="choice"><input type="checkbox" data-check="${esc(id)}" ${done[id] ? "checked" : ""} ${K.dash ? "" : "disabled"}> ${esc(text)}${done[id] ? ` <span class="small">(${esc(done[id].by || "")}, ${esc(day(done[id].at))})</span>` : ""}</label>`).join("")}</fieldset>`).join("")}
    </section>`;
  }
  function fulfilHtml() {
    const rows = K.rows, g = gate(), canMail = emailable(rows), canIssue = issuable(rows, K.stage);
    return `<section class="card" id="ko-fulfil" aria-labelledby="ko-fulfil-h"><h3 id="ko-fulfil-h">Send the rewards</h3>
      <p class="small">Import the backer report in the Backers tab first. Then either download codes for a mail-merge from your own email tool, or email them from here. Each new code replaces the backer's earlier one. Backers redeem on the website after signing in (the link in the email or CSV).</p>
      <form class="row wrap" data-form="ko-find"><label for="ko-stage">Show</label><select class="sel short" id="ko-stage">${STAGES.map(([v, l]) => `<option value="${v}" ${K.stage === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
        <label for="ko-q">Backer number, email or last 4 of a code</label><input type="search" id="ko-q" maxlength="120" value="${esc(K.search)}"><button class="btn ghost" type="submit">Find</button></form>
      <p class="small" id="ko-gate" role="status">${g.ok ? "The email Worker is set up and sending." : esc(g.why)}</p>
      <div class="acts">
        <button class="btn ghost" data-act="ko-issue" ${canIssue.length && !K.busy ? "" : "disabled"}>Download codes for ${esc(canIssue.length)} backer(s)…</button>
        <button class="btn" data-act="ko-email" ${g.ok && canMail.length && !K.busy ? "" : "disabled"}>Email codes to ${esc(canMail.length)} backer(s)…</button>
        <button class="btn ghost" data-act="ko-status-csv" ${rows && rows.length ? "" : "disabled"}>Download status CSV (no codes)…</button></div>
      ${rows === null ? `<p class="loading" role="status">Loading…</p>` : `<table class="atable" id="ko-list"><caption class="sr">Backers: ${esc(STAGE_LABEL[K.stage])}</caption><thead><tr><th scope="col">Backer</th><th scope="col">Tier</th><th scope="col">Email</th><th scope="col">Stage</th><th scope="col">Pledge</th><th scope="col"><span class="sr">Actions</span></th></tr></thead>
        <tbody>${rows.slice(0, 500).map((x) => `<tr data-ko="${esc(x.id)}"><td>${esc(x.ref)}${x.source !== "import" ? ` <span class="small">(${esc(x.source === "late" ? "late pledge" : "added by hand")})</span>` : ""}</td><td>${esc(tierName(x.tier))}</td><td>${esc(x.email || "none")}</td>
          <td>${esc(STAGE_LABEL[x.stage] || x.stage)}${x.code_hint ? ` <span class="small">code …${esc(x.code_hint)}</span>` : ""}${x.emailed_at ? `<br><span class="small">Emailed ${esc(when(x.emailed_at))}</span>` : ""}${x.flag ? " " + chip(x.flag === "bounced" ? "Bounced" : "Failed", "warn") : ""}${x.suppressed ? " " + chip("Suppressed", "warn") : ""}</td>
          <td class="num">${x.pledge == null ? "" : esc((x.currency && x.currency !== "GBP" ? x.currency + " " : "£") + x.pledge)}</td>
          <td>${["redeemed", "revoked"].includes(x.stage) ? "" : `${g.ok && x.email && !x.suppressed && x.stage !== "queued" ? `<button class="linkbtn" data-act="ko-resend" data-id="${esc(x.id)}">${x.stage === "imported" ? "Email code…" : "Resend…"}</button>` : ""}
            ${x.flag ? `<button class="linkbtn" data-act="ko-unflag" data-id="${esc(x.id)}">Clear flag…</button>` : `<button class="linkbtn" data-act="ko-flag" data-id="${esc(x.id)}">Flag…</button>`}`}</td></tr>`).join("") || `<tr><td colspan="6">No backers here</td></tr>`}</tbody></table>
        ${rows.length > 500 ? `<p class="small">Showing the first 500 of ${esc(rows.length)}. The buttons above use all ${esc(rows.length)} (emails: 500 a press).</p>` : ""}`}
    </section>`;
  }
  function addHtml() {
    return `<form class="card aform" data-form="ko-add" id="ko-add" novalidate><h3>Add a backer by hand</h3>
      <p class="small">A late pledge, a pledge missing from the report, or a reward given outside Kickstarter. Re-importing the report never adds the same backer number twice.</p>
      <div class="field"><label for="ko-a-ref">Backer number or UID</label><input type="text" id="ko-a-ref" maxlength="80" autocomplete="off"></div>
      <div class="field"><label for="ko-a-tier">Tier</label><select class="sel" id="ko-a-tier">${K.tiers.map((t) => `<option value="${esc(t.id)}">£${esc(t.price)} ${esc(t.name)}</option>`).join("")}</select></div>
      <div class="field"><label for="ko-a-email">Email</label><input type="email" id="ko-a-email" maxlength="254" autocomplete="off"></div>
      <div class="field"><label for="ko-a-pledge">Pledge in pounds (optional)</label><input type="text" inputmode="decimal" id="ko-a-pledge" maxlength="10"></div>
      <div class="field"><label for="ko-a-source">Kind</label><select class="sel" id="ko-a-source"><option value="late">Late pledge</option><option value="manual">Other (added by hand)</option></select></div>
      <button class="btn ghost" type="submit">Add…</button></form>`;
  }
  function launchHtml() {
    const l = (K.dash && K.dash.launch) || {}, g = gate(), url = /^https:\/\/[^\s"<>]+$/.test(cfg().kickstarterUrl || "") ? cfg().kickstarterUrl : "";
    return `<section class="card" id="ko-launch" aria-labelledby="ko-launch-h"><h3 id="ko-launch-h">Before launch: "Tell me when it launches"</h3>
      <p class="small">People who signed up on back.html. Only those who confirmed their address (double opt-in), are not on the suppression list and have not unsubscribed may be emailed. One email per address, ever; it has a one-click unsubscribe.</p>
      <p id="ko-launch-counts"><b>${esc(l.people || 0)}</b> signed up, <b>${esc(l.confirmed || 0)}</b> confirmed, <b>${esc(l.eligible || 0)}</b> may be sent the launch email now, ${esc(l.queued || 0)} waiting to send, ${esc(l.sent || 0)} sent.</p>
      <div class="acts"><button class="btn ghost" data-act="ko-launch-show">${K.launch ? "Reload the list" : "Show the list"}</button>
        <button class="btn ghost" data-act="ko-launch-csv" ${K.launch && K.launch.some((x) => x.eligible) ? "" : "disabled"}>Download CSV (may be emailed)…</button>
        <button class="btn" data-act="ko-launch-send" ${g.ok && l.eligible ? "" : "disabled"}>Send the "we are live" email…</button></div>
      ${g.ok ? "" : `<p class="small">${esc(g.why)}</p>`}${url ? "" : `<p class="small">kickstarterUrl in config.js is empty: you will be asked for the campaign's address.</p>`}
      ${K.launch ? `<table class="atable" id="ko-launch-list"><caption class="sr">The launch list</caption><thead><tr><th scope="col">Email</th><th scope="col">First name</th><th scope="col">Signed up</th><th scope="col">May be emailed</th><th scope="col">Launch email</th></tr></thead>
        <tbody>${K.launch.map((x) => `<tr><td>${esc(x.email)}</td><td>${esc(x.first_name || "")}</td><td>${esc(day(x.created_at))}</td><td>${x.eligible ? "Yes" : "No: " + esc(WHY[x.why_not] || x.why_not)}</td><td>${esc(x.queued || "not sent")}</td></tr>`).join("") || `<tr><td colspan="5">Nobody yet</td></tr>`}</tbody></table>` : ""}
    </section>`;
  }
  function updatesHtml() {
    const u = K.updates, e = K.editing;
    return `<section class="card" id="ko-updates" aria-labelledby="ko-updates-h"><h3 id="ko-updates-h">Campaign updates and stretch goals</h3>
      <p class="small">Shown on back.html and supporters.html while the backers flag is on. They live in <code>www/data/campaign-updates.json</code>: change them here, download the file, replace it in the repository and deploy. Never put backers' names, emails or amounts in them.</p>
      ${u === null ? `<p class="loading" role="status">Loading…</p>` : `<ul class="alist" id="ko-update-list">${u.map((x, i) => `<li><b>${esc(x.title)}</b> <span class="small">${esc(x.date)} · ${x.kind === "stretch" ? `stretch goal ${esc(gbp(x.goal))}${x.reached ? ", reached" : ""}` : "update"}</span>
          <button class="linkbtn" data-act="ko-u-edit" data-i="${i}">Edit</button><button class="linkbtn" data-act="ko-u-del" data-i="${i}">Remove</button></li>`).join("") || "<li>None yet</li>"}</ul>
      <form class="aform" data-form="ko-update" novalidate><h4>${e != null ? "Edit the update" : "New update"}</h4>
        <div class="field"><label for="ko-u-kind">Kind</label><select class="sel" id="ko-u-kind">${UPDATE_KINDS.map(([v, l]) => `<option value="${v}" ${e != null && u[e].kind === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="field"><label for="ko-u-date">Date</label><input type="date" id="ko-u-date" value="${esc(e != null ? u[e].date : new Date().toISOString().slice(0, 10))}"></div>
        <div class="field"><label for="ko-u-title">Title</label><input type="text" id="ko-u-title" maxlength="120" value="${esc(e != null ? u[e].title : "")}"></div>
        <div class="field"><label for="ko-u-text">Text</label><textarea id="ko-u-text" rows="3" maxlength="1000">${esc(e != null ? u[e].text : "")}</textarea></div>
        <div class="field"><label for="ko-u-goal">Stretch goal in pounds (stretch goals only)</label><input type="text" inputmode="numeric" id="ko-u-goal" maxlength="9" value="${esc(e != null && u[e].goal ? u[e].goal : "")}"></div>
        <label class="choice"><input type="checkbox" id="ko-u-reached" ${e != null && u[e].reached ? "checked" : ""}> Reached (stretch goals only)</label>
        <div class="acts"><button class="btn ghost" type="submit">${e != null ? "Save" : "Add"}</button>${e != null ? `<button class="btn ghost" type="button" data-act="ko-u-cancel">Cancel</button>` : ""}</div></form>
      <button class="btn" data-act="ko-u-download">Download campaign-updates.json</button>`}
    </section>`;
  }
  const vCampaign = () => `<h2>Kickstarter campaign</h2><p class="small">Running the campaign and sending the rewards (docs/kickstarter-operations.md). Every action is recorded in the audit log with its reason. The backer report is imported in the Backers tab.</p>${msg()}
    ${dashHtml()}<div class="agrid two">${checklistHtml()}${launchHtml()}</div>${fulfilHtml()}<div class="agrid two">${addHtml()}${updatesHtml()}</div>`;

  /* ---------- Actions ---------- */
  const row = (id) => (K.rows || []).find((x) => x.id === id) || {};
  async function sendCodes(list, title) {
    const n = list.length, lang = { id: "lang", label: "Language of the email", type: "select", value: "en", options: LANGS };
    const a = await ask({ title, okLabel: "Send", danger: true, confirmWord: "SEND " + n,
      intro: html`Makes a <b>new code</b> for ${n === 1 ? "this backer" : html`each of these <b>${n}</b> backers`} (any code they had stops working) and emails it through the email Worker, 10 a minute. People on the suppression list, redeemed or revoked backers and anyone with an email already waiting are skipped.`,
      fields: [lang], reasonHint: "Required, e.g. Rewards for the Kickstarter campaign." });
    if (!a) return;
    K.busy = true; render();
    try {
      const r = await api.rpc("admin_kickops_email_codes", { p_backers: list.map((x) => x.id), p_locale: a.values.lang, p_reason: a.reason, p_confirm: a.confirm });
      if (!r.ok) return fail(r);
      const sk = r.data.skipped || [];
      flash(`${r.data.queued} email(s) queued.${sk.length ? ` ${sk.length} skipped: ${sk.slice(0, 5).map((x) => x.ref + " (" + (WHY[x.why] || x.why) + ")").join("; ")}${sk.length > 5 ? "; …" : ""}.` : ""}`, r.data.queued ? "good" : "bad");
    } finally { K.busy = false; }
    await refresh();
  }
  async function setFlag(b, flag) {
    const x = row(b.dataset.id);
    const a = await ask({ title: (flag ? "Flag " : "Clear the flag on ") + (x.ref || "this backer"), okLabel: flag ? "Flag" : "Clear",
      intro: flag ? "For a bounce or failure you saw in the email provider's dashboard, or a backer who says nothing arrived." : "Once the backer has been reached another way.",
      fields: flag ? [{ id: "flag", label: "What happened", type: "select", value: "bounced", options: [["bounced", "Bounced"], ["failed", "Failed or not received"]] }] : [] });
    if (!a) return;
    const r = await api.rpc("admin_kickops_flag", { p_backer: x.id, p_flag: flag ? a.values.flag : null, p_reason: a.reason });
    if (!r.ok) return fail(r);
    flash(flag ? "Flagged." : "Flag cleared.", "good"); await refresh();
  }
  const actions = {
    "ko-funded": async () => {
      const c = (K.dash && K.dash.campaign) || {};
      const a = await ask({ title: "Set the funded total", okLabel: "Save", intro: "From the campaign's Kickstarter dashboard. Nothing is read from Kickstarter.",
        fields: [{ id: "gbp", label: "Funded total in pounds", type: "number", value: c.funded_gbp == null ? "" : c.funded_gbp, min: 0 }, { id: "backers", label: "Number of backers (optional)", type: "number", value: c.funded_backers == null ? "" : c.funded_backers, min: 0 }],
        reasonHint: "Required, e.g. Kickstarter dashboard on the last day." });
      if (!a) return;
      const gbpN = Number(String(a.values.gbp).replace(/[£,\s]/g, "")), bN = a.values.backers === "" ? null : Math.round(Number(a.values.backers));
      if (!isFinite(gbpN) || gbpN < 0 || (bN !== null && !(bN >= 0))) return flash("Enter the total in pounds, and the number of backers as a whole number.", "bad");
      const r = await api.rpc("admin_kickops_set_funded", { p_gbp: gbpN, p_backers: bN, p_source: "manual", p_reason: a.reason });
      if (!r.ok) return fail(r);
      flash("Funded total saved.", "good"); await refresh();
    },
    "ko-funded-import": async () => {
      const f = figures(K.dash, K.goal);
      const a = await ask({ title: "Use the import's total", okLabel: "Use it", intro: `${gbp(f.importedGbp)} from ${f.imported} imported backer(s), pounds only. It leaves out pledges that were dropped or in another currency.` });
      if (!a) return;
      const r = await api.rpc("admin_kickops_set_funded", { p_gbp: f.importedGbp, p_backers: f.imported, p_source: "import", p_reason: a.reason });
      if (!r.ok) return fail(r);
      flash("Funded total saved from the import.", "good"); await refresh();
    },
    "ko-issue": async () => {
      const list = issuable(K.rows, K.stage), had = list.filter((x) => x.stage !== "imported").length;
      const a = await ask({ title: "Download codes for a mail-merge", okLabel: "Make codes and download", danger: had > 0,
        intro: html`Makes a new code for each of <b>${list.length}</b> backer(s) and downloads them as a CSV, once: the database keeps only a hash.${had ? html` <b>${had} already had a code: theirs stops working.</b>` : ""} Send them from your mailing tool, then delete the file.`,
        reasonHint: "Required, e.g. Mail-merge of reward codes." });
      if (!a) return;
      K.busy = true; render();
      try {
        const created = [];
        for (let i = 0; i < list.length; i += 5000) {
          const r = await api.rpc("admin_kickops_issue", { p_backers: list.slice(i, i + 5000).map((x) => x.id), p_reason: a.reason });
          if (!r.ok) { fail(r); break; }
          created.push(...(r.data || []));
        }
        if (!created.length) return;
        const out = codesCsv(created, {}, K.tiers, cfg().siteUrl);
        await api.rpc("admin_kickops_exported", { p_kind: "backer_codes_csv", p_rows: out.rows, p_reason: a.reason });
        download(`pawprentice-backer-codes-${new Date().toISOString().slice(0, 10)}.csv`, out.text, "text/csv;charset=utf-8");
        flash(`Downloaded ${out.rows} new code(s). Keep the file safe and delete it once the codes are sent.`, "good");
      } finally { K.busy = false; }
      await refresh();
    },
    "ko-email": async () => {
      if (!gate().ok) return flash(gate().why, "bad");
      const list = emailable(K.rows);
      if (list.length) await sendCodes(list, `Email codes to ${list.length} backer(s)`);
    },
    "ko-resend": async (b) => { if (!gate().ok) return flash(gate().why, "bad"); const x = row(b.dataset.id); await sendCodes([x], (x.stage === "imported" ? "Email a code to " : "Resend a code to ") + x.ref); },
    "ko-flag": (b) => setFlag(b, true),
    "ko-unflag": (b) => setFlag(b, false),
    "ko-status-csv": async () => {
      const out = statusCsv(K.rows, tierName);
      const a = await ask({ title: "Download the status CSV", okLabel: "Download", intro: `${out.rows} row(s): backer number, tier, email, stage, pledge and flags. No codes. Delete the file after use.`, reasonHint: "Required, e.g. Fulfilment records." });
      if (!a) return;
      const r = await api.rpc("admin_kickops_exported", { p_kind: "fulfilment_csv", p_rows: out.rows, p_reason: a.reason });
      if (!r.ok) return fail(r);
      download(`pawprentice-backer-status-${new Date().toISOString().slice(0, 10)}.csv`, out.text, "text/csv;charset=utf-8");
      flash(`Downloaded ${out.rows} row(s). The download is recorded in the audit log.`, "good");
    },
    "ko-launch-show": async () => {
      const r = await api.rpc("admin_kickops_launch_list", {});
      if (!r.ok) return fail(r);
      K.launch = r.data || []; render();
    },
    "ko-launch-csv": async () => {
      const out = launchCsv(K.launch);
      const a = await ask({ title: "Download the launch list", okLabel: "Download", intro: `${out.rows} people who confirmed their address and may be emailed about the launch. Use it only for the launch email, then delete it.`, reasonHint: "Required, e.g. Launch email from our own tool." });
      if (!a) return;
      const r = await api.rpc("admin_kickops_exported", { p_kind: "launch_list_csv", p_rows: out.rows, p_reason: a.reason });
      if (!r.ok) return fail(r);
      download(`pawprentice-launch-list-${new Date().toISOString().slice(0, 10)}.csv`, out.text, "text/csv;charset=utf-8");
      flash(`Downloaded ${out.rows} row(s). The download is recorded in the audit log.`, "good");
    },
    "ko-launch-send": async () => {
      if (!gate().ok) return flash(gate().why, "bad");
      const n = (K.dash && K.dash.launch && K.dash.launch.eligible) || 0, url = /^https:\/\/[^\s"<>]+$/.test(cfg().kickstarterUrl || "") ? cfg().kickstarterUrl : "";
      const a = await ask({ title: `Send the "we are live" email to ${n} people`, okLabel: "Send", danger: true, confirmWord: "SEND " + n,
        intro: "Once per address, ever: it cannot be sent again. Consent is checked again at the moment each one is sent.",
        fields: [{ id: "url", label: "The campaign's address on Kickstarter", type: "url", value: url }, { id: "lang", label: "Language of the email", type: "select", value: "en", options: LANGS }],
        reasonHint: "Required, e.g. Campaign launched today." });
      if (!a) return;
      if (!/^https:\/\/[^\s"<>]{4,300}$/.test(a.values.url || "")) return flash("Give the campaign's https address.", "bad");
      const r = await api.rpc("admin_kickops_launch_email", { p_url: a.values.url, p_locale: a.values.lang, p_reason: a.reason, p_confirm: a.confirm });
      if (!r.ok) return fail(r);
      flash(`${r.data.queued} launch email(s) queued. They go out at 20 a minute.`, "good"); K.launch = null; await refresh();
    },
    "ko-u-edit": (b) => { K.editing = Number(b.dataset.i); render(); },
    "ko-u-cancel": () => { K.editing = null; render(); },
    "ko-u-del": (b) => { K.updates.splice(Number(b.dataset.i), 1); K.editing = null; flash("Removed. Download the file to keep the change.", "good"); render(); },
    "ko-u-download": () => { download("campaign-updates.json", updatesFile(K.updates), "application/json"); flash("Downloaded. Replace www/data/campaign-updates.json with it and deploy.", "good"); }
  };
  const val = (f, id) => ((f.querySelector("#" + id) || {}).value || "").trim();
  const forms = {
    "ko-find": async (f) => { K.search = val(f, "ko-q"); K.rows = null; render(); await loadRows(); render(); },
    "ko-add": async (f) => {
      const ref = val(f, "ko-a-ref"), tier = val(f, "ko-a-tier"), email = val(f, "ko-a-email").toLowerCase(), pledge = val(f, "ko-a-pledge").replace(/[£,\s]/g, ""), source = val(f, "ko-a-source");
      const bad = [!ref && "a backer number or UID", email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && "an email in the right format", pledge && !/^\d{1,6}(\.\d{1,2})?$/.test(pledge) && "the pledge as a number of pounds"].filter(Boolean);
      if (bad.length) return flash("Give " + bad.join(", ") + ".", "bad");
      const a = await ask({ title: "Add backer " + ref, okLabel: "Add", intro: `${tierName(tier)}${email ? ", " + email : ""}. No code yet: send or download one in Send the rewards.` });
      if (!a) return;
      const r = await api.rpc("admin_kickops_import", { p_batch: source === "late" ? "Late pledges" : "Added by hand", p_rows: [{ ref, tier, email: email || null, pledge: pledge || null, currency: pledge ? "GBP" : null, source }], p_reason: a.reason, p_codes: false });
      if (!r.ok) return fail(r);
      const d = r.data;
      if (d.created && d.created.length) { flash(`Added ${ref}.`, "good"); f.reset(); }
      else if (d.invalid && d.invalid.length) flash("Not added: " + d.invalid[0].problem.replace(/_/g, " ") + ".", "bad");
      else if (d.conflicts && d.conflicts.length) flash(`${ref} is already imported with another tier (${tierName(d.conflicts[0].tier)}). Revoke it in Backers first if the tier really changed.`, "bad");
      else flash(`${ref} is already imported${d.updated && d.updated.length ? "; updated " + d.updated[0].fields.join(", ") : ""}.`, "good");
      await refresh();
    },
    "ko-update": (f) => {
      const u = cleanUpdate({ id: K.editing != null ? K.updates[K.editing].id : "", kind: val(f, "ko-u-kind"), date: val(f, "ko-u-date"), title: val(f, "ko-u-title"), text: val(f, "ko-u-text"),
        goal: val(f, "ko-u-goal").replace(/[£,\s]/g, ""), reached: !!(f.querySelector("#ko-u-reached") || {}).checked }, (K.updates || []).length);
      const p = updateProblems(u);
      if (p.length) return flash(p.join(" "), "bad");
      if (K.editing != null) K.updates[K.editing] = u; else K.updates.unshift(u);
      K.editing = null; flash("Saved here. Download the file to publish it.", "good"); render();
    }
  };
  function onChange(el) {
    if (el.id === "ko-stage") { K.stage = el.value; K.rows = null; render(); loadRows().then(render); return true; }
    if (el.dataset && el.dataset.check) {
      const id = el.dataset.check, on = el.checked;
      api.rpc("admin_kickops_checklist", { p_item: id, p_done: on, p_reason: "Fulfilment checklist: " + id }).then((r) => {
        if (!r.ok) { el.checked = !on; return fail(r); }
        if (K.dash && K.dash.campaign) K.dash.campaign.checklist = r.data || {};
        flash(on ? "Ticked." : "Unticked.", "good"); render();
      });
      return true;
    }
    return false;
  }
  const tabs = [["campaign", "Campaign", "admin", "backers", "audit"]];
  const views = { campaign: vCampaign };
  function reset(tab) { if (tab === "campaign") { K.dash = null; K.rows = null; K.launch = null; } }
  /* On sign-out: no backer or sign-up details stay in memory. */
  function clear() { K.dash = null; K.rows = null; K.launch = null; }
  return { K, tabs, views, load, reset, actions, forms, onChange, clear };
}
