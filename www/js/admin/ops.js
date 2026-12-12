/* The admin console's operations tabs (docs/operations.md; supabase/migrations/0025_ops.sql). Wording is English only.

   - Support inbox (moderators and admins): pilot feedback (admins only) and concerns from support.html in the
     categories account, privacy, content and other, plus items logged by hand. Status (new, in progress, waiting,
     closed), assign to me, kind (data requests are admins only and are due one month after they arrive), internal
     notes, reply templates (DRAFTS, copied to the clipboard and sent by a person from the support inbox: nothing is
     ever sent from here) and, for admins, the person's record in People. Every change asks for a reason.
   - Purchases (admins): one person's passes, with the references to find them in Stripe or RevenueCat, where refunds
     are made (never from here), and their Kickstarter rewards. Grant and revoke passes (0005's functions, audited).
   - Feature switches (admins): the live remote switches file (www/flags.json as served) next to config.js and
     REMOTE_POLICY, and a proposed file checked against REMOTE_POLICY, shown as a diff and downloaded. It writes
     nothing anywhere: changing the switches stays a reviewed commit.
   - Service health (moderators and admins): each Worker's GET /health, the database, the deployed app version and the
     backlog. A service with no address in config.js shows "Not set up".
   - Content status (admins): review status per area and language, read from the content files the site serves.

   createOps(deps) returns { tabs, views, load, actions, forms, onChange, reset }, wired in js/admin/console.js. */
import { REMOTE_POLICY, applyRemote } from "../app/core/remote-flags.js";
import { DRAFT_MARK, KINDS, SERVICES, STATUSES, TEMPLATES, allowedFor, contentFiles, coverage, dashboardLink, diffLines, dueLabel, fillTemplate,
  healthUrl, isData, proposeFlags, repoDoc, versionFrom } from "./ops-lib.js";
import { day, esc, sla, slug, when } from "./util.js";

const chip = (text, kind, extra) => `<span class="chip ${kind || ""}" ${extra || ""}>${esc(text)}</span>`;
const num = (v) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);
const cfg = () => window.TR_CONFIG || {};
const siteRoot = () => new URL("../", location.href).href;
const SOURCES = { feedback: "Pilot feedback", concern: "Support page", manual: "Logged by hand" };
const PASSES = { learner: "Learner pass", household: "Household pass" };
const SOURCES_PAY = { stripe: "Stripe (web)", app_store: "App Store", play_store: "Google Play", partner: "Partner code", admin: "Granted by an admin", backer: "Kickstarter reward" };
/* An error from a database call; a missing function means 0025 has not been run on the project. */
const NOT_RUN = "The operations functions are not in the database yet. Run supabase/migrations/0025_ops.sql (after 0024) on the project.";
const errText = (r) => (r.error && r.error.code === "not_set_up" ? NOT_RUN : r.error.message);
const docLink = (file) => { const u = repoDoc(cfg().siteUrl, file); return u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer"><code>${esc(file)}</code></a>` : `<code>${esc(file)}</code>`; };

/* fetch with a time limit that never throws: { ok, status, text, headers, ms, error }. */
async function getText(url, { timeout = 8000, fetchFn = (...a) => window.fetch(...a) } = {}) {
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const t0 = performance.now(), timer = setTimeout(() => ctl && ctl.abort(), timeout);
  try {
    const res = await fetchFn(url, { cache: "no-store", credentials: "omit", mode: "cors", signal: ctl ? ctl.signal : undefined });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text, headers: res.headers, ms: Math.round(performance.now() - t0) };
  } catch (e) {
    return { ok: false, status: 0, text: "", headers: null, ms: Math.round(performance.now() - t0), error: e && e.name === "AbortError" ? "timeout" : "network" };
  } finally { clearTimeout(timer); }
}

export function createOps({ api, render, flash, msg, ask, download, role, openPerson }) {
  const isAdmin = () => role() === "admin";
  const O = {
    support: { items: null, status: "open", reply: {} },
    purchases: { person: null, email: "", reason: "" },
    switches: { live: null, liveText: "", liveError: "", wanted: null, expires: "", result: null },
    health: { services: null, db: null, app: null, backlog: null, at: null },
    content: { rows: null, error: "", launch: false }
  };

  /* ================= Support inbox ================= */
  function itemHtml(it) {
    const key = `${it.source}:${it.source_id}`, id = esc(it.source_id), due = it.due_at ? dueLabel(it.due_at) : null, closed = it.status === "closed";
    const age = !closed && !isData(it.kind) ? sla(it.received_at, Date.now(), 72) : null;
    const ctx = it.context || {}, det = ["screen", "app_version", "platform", "device", "browser", "locale"].filter((k) => ctx[k]).map((k) => `${k.replace("_", " ")}: ${esc(ctx[k])}`).join(" · ");
    const tpl = TEMPLATES.filter((t) => t.kinds.includes(it.kind) || (t.kinds.includes("general") && !isData(it.kind)));
    const reply = O.support.reply[key];
    const btn = (act, label, extra = "") => `<button class="btn ghost" data-act="${act}" data-source="${esc(it.source)}" data-id="${id}" ${extra}>${label}</button>`;
    return `<article class="acard sitem ${it.overdue ? "priority" : ""}" data-item="${esc(key)}" aria-labelledby="sh-${id}">
      <header class="row wrap"><h3 id="sh-${id}" class="grow">${esc(it.subject || SOURCES[it.source])}</h3>${chip(SOURCES[it.source] || it.source)}${chip(KINDS[it.kind] || it.kind, isData(it.kind) ? "warn" : "")}
        ${chip(STATUSES[it.status] || it.status, closed ? "good" : "", 'data-status')}${it.reference ? chip("Ref " + it.reference) : ""}
        ${due && !closed ? chip(due.label, due.overdue ? "late" : due.soon ? "warn" : "", "data-due") : age ? chip(age.overdue ? "Waiting over 3 days" : "Received " + when(it.received_at), age.overdue ? "warn" : "") : ""}
        <span class="small">${it.assignee ? (it.mine ? "Assigned to you" : "Assigned to " + esc(it.assignee)) : "Nobody assigned"}</span></header>
      <p class="small">Received ${esc(when(it.received_at))}${it.cohort ? " · " + esc(it.cohort) : ""}${it.rating ? " · rated " + esc(it.rating) + " / 5" : ""}${it.has_picture ? " · has a picture (Pilot tab)" : ""}</p>
      ${it.text ? `<blockquote class="anote">${esc(it.text)}</blockquote>` : `<p class="small">No text.</p>`}
      ${det ? `<p class="small">${det}</p>` : ""}
      ${it.contact_email ? `<p class="small">Reply to: <b>${esc(it.contact_email)}</b></p>` : it.source === "concern" ? `<p class="small">No email given, so no reply is possible.</p>` : ""}
      <div class="acts">
        ${it.mine ? btn("s-unassign", "Unassign") : btn("s-assign", "Assign to me")}
        ${!closed && it.status !== "in_progress" ? btn("s-status", "In progress", 'data-status="in_progress"') : ""}
        ${!closed && it.status !== "waiting" ? btn("s-status", "Waiting for them", 'data-status="waiting"') : ""}
        ${closed ? btn("s-status", "Reopen", 'data-status="in_progress"') : `<button class="btn" data-act="s-status" data-status="closed" data-source="${esc(it.source)}" data-id="${id}">Close</button>`}
        ${btn("s-kind", "Change kind…", `data-kind="${esc(it.kind)}"`)}
        ${isAdmin() && it.has_person ? btn("s-person", "Open their record…") : ""}</div>
      <div class="notes">${(it.notes || []).length ? `<ul class="alist">${it.notes.map((n) => `<li>${esc(n.note)} <span class="small">${esc(n.author || "")}, ${esc(when(n.created_at))}</span></li>`).join("")}</ul>` : ""}
        <form class="noteform row wrap" data-form="s-note" data-source="${esc(it.source)}" data-id="${id}"><label class="sr" for="snote-${id}">Add an internal note</label>
          <textarea id="snote-${id}" rows="2" maxlength="2000" placeholder="Internal note (never shown to them): what you checked, what you replied"></textarea><button class="btn ghost" type="submit">Add note</button></form></div>
      <details class="guide sreply" ${reply ? "open" : ""}><summary>Write a reply</summary>
        <p class="small"><b>${esc(DRAFT_MARK)}</b> Replies are never sent from here: copy the text into the support inbox's email and send it there.</p>
        <div class="row wrap"><label for="stpl-${id}">Template</label><select class="sel short" id="stpl-${id}" data-tpl="${esc(key)}"><option value="">Choose a template</option>
          ${tpl.map((t) => `<option value="${t.id}" ${reply && reply.tpl === t.id ? "selected" : ""}>${esc(t.title)} (draft)</option>`).join("")}</select></div>
        ${reply ? `<label for="stext-${id}">Reply (edit before copying)</label><textarea id="stext-${id}" rows="10">${esc(reply.text)}</textarea>
          <div class="acts"><button class="btn ghost" data-act="s-copy" data-key="${esc(key)}" data-target="stext-${id}">Copy to clipboard</button></div>` : ""}</details></article>`;
  }
  function vSupport() {
    const S = O.support, list = S.items;
    return `<div class="row wrap"><h2 class="grow">Support inbox</h2><label for="s-status">Show</label><select class="sel short" id="s-status">${[["open", "Open"], ["mine", "Assigned to me"], ["closed", "Closed"], ["all", "All"]].map(([v, l]) => `<option value="${v}" ${S.status === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        <button class="btn ghost" data-act="s-new">Log an item…</button></div>
      <p class="small">${isAdmin() ? "Pilot feedback, concerns from the support page that are not about safety or meet-ups (those stay in Concerns), and items logged by hand, such as a data request by email. Data requests are due one month after they arrive; overdue ones come first." : "Concerns from the support page that are not about safety or meet-ups (those stay in Concerns), and items logged by hand. Pilot feedback and data requests are for admins."} Opening this list is recorded in the audit log. See ${docLink("docs/operations.md")}.</p>${msg()}
      ${list === null ? `<p class="loading" role="status">Loading…</p>` : list.length ? `<div class="stack" id="support-list">${list.map(itemHtml).join("")}</div>` : `<div class="card" id="no-support"><p>Nothing here.</p></div>`}`;
  }
  async function loadSupport() {
    O.support.items = null; render();
    const r = await api.rpc("admin_support_inbox", { p_status: O.support.status });
    O.support.items = r.ok && Array.isArray(r.data) ? r.data : [];
    if (!r.ok) flash(errText(r), "bad"); else render();
  }
  async function supportUpdate(b, { status = null, assign = null, kind = null }, title, intro, okMsg) {
    const a = await ask({ title, intro, okLabel: title });
    if (!a) return;
    const r = await api.rpc("admin_support_update", { p_source: b.dataset.source, p_source_id: b.dataset.id, p_status: status, p_assign: assign, p_kind: kind, p_reason: a.reason });
    if (!r.ok) return flash(errText(r), "bad");
    flash(okMsg, "good"); await loadSupport();
  }

  /* ================= Purchases ================= */
  function vPurchases() {
    const P = O.purchases, u = P.person;
    const form = `<form class="card aform" data-form="pu-lookup" novalidate><h2>Purchases and rewards</h2><p class="small">Admins only. Every lookup is recorded with its reason (a support ticket or a refund request).</p>
      <div class="row wrap"><div class="field grow"><label for="pu-email">Email address</label><input type="email" id="pu-email" maxlength="254" autocomplete="off" value="${esc(P.email)}"></div>
      <div class="field grow"><label for="pu-reason">Reason</label><input type="text" id="pu-reason" maxlength="200" value="${esc(P.reason)}" placeholder="e.g. Support ticket 123"></div></div>
      <button class="btn" type="submit">Find</button>${msg()}</form>
      <div class="card"><h3>Refunds</h3><ul class="alist"><li>Web purchases: refund in the Stripe dashboard. After a full refund Stripe tells the payments Worker, which revokes the pass by itself; a partial refund leaves the pass.</li>
        <li>App Store and Google Play purchases: the person asks Apple or Google; RevenueCat tells the payments Worker, which revokes the pass.</li>
        <li>This console never refunds money. Revoking here only removes access (for example a pass granted by mistake).</li></ul></div>`;
    if (u === false) return form + `<div class="card" id="pu-none"><p>No account with that email.</p></div>`;
    if (!u) return form;
    const rows = (u.entitlements || []).map((e) => {
      const link = dashboardLink(e), status = e.revoked_at ? "Revoked " + day(e.revoked_at) + (e.revoke_reason ? " (" + e.revoke_reason + ")" : "") : "Active";
      return `<tr data-ent="${esc(e.id)}"><th scope="row">${esc(PASSES[e.pass] || e.pass)}</th><td>${esc(SOURCES_PAY[e.source] || e.source)}${e.sandbox ? " (test)" : ""}</td>
        <td><code class="small">${esc(e.payment_ref || e.source_ref || "")}</code></td><td>${esc(e.market || "")}${e.price_variant ? " · " + esc(e.price_variant) : ""}</td><td>${esc(day(e.granted_at))}</td><td>${esc(status)}</td>
        <td>${link ? `<a href="${esc(link.href)}" target="_blank" rel="noopener noreferrer">${esc(link.label)}</a>` : ""}${e.revoked_at ? "" : ` <button class="linkbtn" data-act="pu-revoke" data-id="${esc(e.id)}">Revoke…</button>`}</td></tr>`;
    }).join("");
    return form + `<article class="acard" id="pu-person" data-user="${esc(u.id)}"><header class="row wrap"><h3 class="grow">${esc(u.email)}</h3><span class="small">Account created ${esc(day(u.created_at))}</span></header>
      <div class="ascroll"><table class="atable" id="pu-passes"><caption class="sr">Passes</caption><thead><tr><th scope="col">Pass</th><th scope="col">From</th><th scope="col">Reference</th><th scope="col">Market</th><th scope="col">Granted</th><th scope="col">Status</th><th scope="col">Dashboard and actions</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="7">No passes</td></tr>`}</tbody></table></div>
      <div class="acts"><button class="btn ghost" data-act="pu-grant" data-pass="learner">Grant a Learner pass…</button><button class="btn ghost" data-act="pu-grant" data-pass="household">Grant a Household pass…</button></div>
      <h3>Kickstarter rewards</h3>${(u.backers || []).length ? `<ul class="alist" id="pu-backers">${u.backers.map((b) => `<li>Backer ${esc(b.backer_ref)}: ${esc(b.tier)}${b.founding ? " (founding)" : ""}${b.redeemed_at ? ", redeemed " + esc(day(b.redeemed_at)) : ""}${b.revoked_at ? " " + chip("revoked", "warn") : ""}${b.licence_org ? ", licence on " + esc(b.licence_org) : ""}</li>`).join("")}</ul>
        <p class="small">Reissue or revoke a reward in the Backers tab${(cfg().flags || {}).backers ? "" : " (with the backers flag on)"}.</p>` : `<p class="small">None</p>`}</article>`;
  }
  async function lookupPurchases() {
    const P = O.purchases;
    const r = await api.rpc("admin_purchases", { p_email: P.email, p_reason: P.reason });
    if (!r.ok) { P.person = null; return flash(errText(r), "bad"); }
    P.person = r.data || false; flash("", ""); render();
  }

  /* ================= Feature switches ================= */
  const baseFlags = () => Object.assign({}, cfg().flags || {});
  function liveUrl() {
    const u = typeof cfg().remoteFlagsUrl === "string" ? cfg().remoteFlagsUrl.trim() : "";
    if (!u) return "";
    try { return new URL(u, siteRoot()).href; } catch (e) { return ""; }
  }
  function show(v) { return v === undefined ? "–" : Array.isArray(v) ? v.join(", ") || "(none)" : v ? "on" : "off"; }
  function vSwitches() {
    const W = O.switches, base = baseFlags(), url = liveUrl();
    const live = W.live && W.live.flags && typeof W.live.flags === "object" ? W.live.flags : {};
    const now = applyRemote(base, live, cfg());
    const refused = Object.fromEntries(now.refused.map((r) => [r.flag, r.why]));
    const names = [...new Set(Object.keys(base).concat(Object.keys(REMOTE_POLICY), Object.keys(live)))].sort();
    const wanted = W.wanted || {};
    const row = (k) => {
      const al = allowedFor(k), w = wanted[k], id = "sw-" + slug(k);
      let control = "";
      if (al.narrow && Array.isArray(base[k])) {
        const sel = Array.isArray(w) ? w : base[k];
        control = `<fieldset class="swset"><legend class="sr">Proposed ${esc(k)}</legend>${base[k].map((x) => `<label class="choice"><input type="checkbox" data-sw-list="${esc(k)}" value="${esc(x)}" ${sel.includes(x) ? "checked" : ""} ${k === "locales" && x === "en" ? "disabled" : ""}> ${esc(x)}</label>`).join("")}</fieldset>`;
      } else if (al.listed && typeof base[k] === "boolean") {
        const opts = [["", "Leave out"]].concat(al.off ? [["off", "Switch off"]] : [], al.on ? [["on", "Switch on"]] : []);
        const cur = w === true ? "on" : w === false ? "off" : "";
        control = `<label class="sr" for="${id}">Proposed ${esc(k)}</label><select class="sel short" id="${id}" data-sw="${esc(k)}">${opts.map(([v, l]) => `<option value="${v}" ${cur === v ? "selected" : ""}>${l}</option>`).join("")}</select>`;
      } else control = `<span class="small">Release only</span>`;
      return `<tr data-flag="${esc(k)}"><th scope="row"><code>${esc(k)}</code></th><td>${esc(show(base[k]))}</td><td>${esc(show(live[k]))}${refused[k] ? ` ${chip("refused: " + refused[k], "warn")}` : ""}</td>
        <td>${esc(show(now.flags[k]))}</td><td class="small">${esc(al.text)}</td><td>${control}</td></tr>`;
    };
    const R = W.result;
    const diff = R ? diffLines(W.liveText || "", R.text) : [];
    return `<h2>Feature switches</h2>
      <p class="small">Admins only. Read-only: this screen never changes the switches. It shows the live remote switches file next to this deployment's <code>config.js</code> and the rules in <code>REMOTE_POLICY</code>, and makes a checked proposal to download. To change the switches, commit the file as <code>www/flags.json</code> in a pull request, get it reviewed and merge it (${docLink("docs/operations.md")}, "Changing a feature switch"; ${docLink("docs/release.md")}).</p>${msg()}
      <div class="card" id="sw-live"><h3>The live file</h3>${!url ? `<p>Remote switches are off: <code>remoteFlagsUrl</code> in config.js is empty, so the app reads no file.</p>`
        : W.live === null && !W.liveError ? `<p class="loading" role="status">Loading…</p>`
        : W.liveError ? `<p class="alert" role="alert" id="sw-live-error">${esc(W.liveError)}</p>`
        : `<p class="small">From <code>${esc(url)}</code>${W.live.expires ? `, expires ${esc(W.live.expires)}` : ""}. ${now.refused.length ? `${now.refused.length} entr${now.refused.length === 1 ? "y is" : "ies are"} refused by the app and do nothing.` : "Every entry is allowed."}</p>`}</div>
      <form class="card" data-form="sw-check" novalidate><h3>Flags</h3><div class="ascroll"><table class="atable" id="sw-table"><caption class="sr">Feature flags: this deployment, the live file, the effect and the rules</caption>
        <thead><tr><th scope="col">Flag</th><th scope="col">config.js</th><th scope="col">Live file</th><th scope="col">In effect now</th><th scope="col">Allowed remotely</th><th scope="col">Proposed</th></tr></thead>
        <tbody>${names.map(row).join("")}</tbody></table></div>
        <div class="row wrap"><div class="field"><label for="sw-expires">Expires (optional)</label><span class="hint">After this date the app ignores the whole file.</span><input type="date" id="sw-expires" value="${esc(W.expires)}"></div></div>
        <div class="acts"><button class="btn" type="submit">Check the proposal</button><button class="btn ghost" type="button" data-act="sw-reset">Start again from the live file</button></div></form>
      ${R ? `<section class="card" id="sw-result" aria-labelledby="sw-result-h"><h3 id="sw-result-h">${R.ok ? "The proposal follows the rules" : "The proposal breaks the rules"}</h3>
        ${R.errors.length ? `<div role="alert"><ul class="alist" id="sw-errors">${R.errors.map((e) => `<li><code>${esc(e.flag)}</code> ${esc(e.message)}</li>`).join("")}</ul></div>` : ""}
        ${R.notes.length ? `<ul class="alist small" id="sw-notes">${R.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
        ${R.ok ? `<h4>Changes from the live file</h4><pre class="swdiff" id="sw-diff">${diff.map((d) => `<span class="d${d.op === "+" ? "add" : d.op === "-" ? "del" : "same"}">${esc(d.op + " " + d.line)}</span>`).join("\n")}</pre>
          <div class="acts"><button class="btn" data-act="sw-download">Download flags.json</button><span class="small">Then commit it as www/flags.json in a pull request.</span></div>` : ""}</section>` : ""}`;
  }
  async function loadSwitches() {
    const W = O.switches, url = liveUrl();
    W.live = null; W.liveError = ""; W.liveText = ""; W.result = null; render();
    if (!url) { W.live = { flags: {} }; W.wanted = {}; return render(); }
    const r = await getText(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now());
    if (!r.ok) { W.liveError = r.status === 404 ? "There is no file at that address yet, so no remote switches apply." : "The live file could not be read (" + (r.error || "HTTP " + r.status) + ")."; W.live = { flags: {} }; }
    else {
      try { W.live = JSON.parse(r.text); W.liveText = r.text; if (!W.live || typeof W.live !== "object" || Array.isArray(W.live)) throw new Error("x"); }
      catch (e) { W.liveError = "The live file is not valid JSON, so the app ignores it."; W.live = { flags: {} }; W.liveText = r.text; }
    }
    resetWanted(); render();
  }
  function resetWanted() {
    const W = O.switches, live = (W.live && W.live.flags) || {}, base = baseFlags();
    W.wanted = {}; W.expires = W.live && typeof W.live.expires === "string" ? W.live.expires.slice(0, 10) : ""; W.result = null;
    for (const [k, v] of Object.entries(live)) {
      const al = allowedFor(k);
      if (al.narrow && Array.isArray(v)) W.wanted[k] = v.filter((x) => Array.isArray(base[k]) && base[k].includes(x));
      else if (typeof v === "boolean" && ((v && al.on) || (!v && al.off))) W.wanted[k] = v;
    }
  }
  function readWanted() {
    const W = O.switches, base = baseFlags(), out = {};
    document.querySelectorAll("[data-sw]").forEach((s) => { if (s.value) out[s.dataset.sw] = s.value === "on"; });
    const lists = {};
    document.querySelectorAll("[data-sw-list]").forEach((c) => { const k = c.dataset.swList; (lists[k] = lists[k] || []); if (c.checked || c.disabled) lists[k].push(c.value); });
    for (const [k, v] of Object.entries(lists)) if (v.join() !== (base[k] || []).join()) out[k] = v;
    W.wanted = out; W.expires = (document.getElementById("sw-expires") || {}).value || "";
  }
  function checkSwitches() {
    const W = O.switches;
    W.result = proposeFlags({ base: baseFlags(), wanted: W.wanted, cfg: cfg(), expires: W.expires, about: W.live && typeof W.live.about === "string" ? W.live.about : "", keep: W.live });
    render();
  }

  /* ================= Service health ================= */
  function vHealth() {
    const H = O.health, b = H.backlog;
    const state = (s) => s.state === "unset" ? chip("Not set up", "", "data-state=\"unset\"") : s.state === "ok" ? chip("Working", "good", "data-state=\"ok\"") : s.state === "checking" ? chip("Checking…", "", "data-state=\"checking\"") : chip("Problem", "late", "data-state=\"problem\"");
    const rows = (H.services || []).map((s) => `<tr data-service="${esc(s.id)}"><th scope="row">${esc(s.name)}</th><td>${state(s)}</td><td>${esc(s.detail || "")}</td><td class="num">${s.ms != null ? esc(s.ms) + " ms" : ""}</td></tr>`).join("");
    const tile = (id, n, label, warn) => `<div class="tile" id="${id}"><b class="${warn ? "late" : ""}">${n == null ? "–" : esc(n)}</b><span>${esc(label)}</span></div>`;
    const oldest = b && b.oldest_open_report ? sla(b.oldest_open_report) : null;
    return `<div class="row wrap"><h2 class="grow">Service health</h2><button class="btn ghost" data-act="h-reload">Check again</button></div>
      <p class="small">Each Worker's <code>/health</code> address, the database, the app as deployed and the queues. A service with no address in <code>config.js</code> is "Not set up", which is expected until it is switched on. ${H.at ? "Checked " + esc(when(H.at)) + "." : ""} What to do when something is wrong: ${docLink("docs/operations.md")}.</p>${msg()}
      <div class="card"><h3>Services</h3>${H.services === null ? `<p class="loading" role="status">Checking…</p>` : `<table class="atable" id="h-services"><caption class="sr">Services</caption><thead><tr><th scope="col">Service</th><th scope="col">State</th><th scope="col">Details</th><th scope="col">Time</th></tr></thead><tbody>${rows}</tbody></table>`}</div>
      <div class="card" id="h-app"><h3>The app</h3>${H.app ? `<dl class="adl"><dt>Version deployed</dt><dd id="h-version">${esc(H.app.version || "unknown")}</dd><dt>Last deploy</dt><dd id="h-deployed">${H.app.deployed ? esc(when(H.app.deployed)) + " (the date of the deployed version file)" : "Not available from this host"}</dd>
        <dt>Launch mode</dt><dd>${cfg().launchMode ? "On" : "Off"}</dd></dl>` : `<p class="loading" role="status">Checking…</p>`}</div>
      <h3>Queues</h3>${b ? `<section class="tiles" aria-label="Queues" id="h-backlog">
        ${tile("hb-reports", b.open_reports, "open reports" + (oldest ? " (oldest: " + oldest.label.toLowerCase() + ")" : ""), oldest && oldest.overdue)}${tile("hb-concerns", b.open_concerns, "open concerns")}
        ${tile("hb-ai", b.open_ai_reports, "open AI answer reports")}${tile("hb-filter", b.open_filter_reviews, "meet-ups to review")}
        ${tile("hb-support", b.support_open, "open support items")}${tile("hb-partners", b.pending_partners, "partners waiting for verification")}
        ${tile("hb-data", b.data_requests_open, "data requests open")}${tile("hb-overdue", b.data_requests_overdue, "data requests past their due date", num(b.data_requests_overdue) > 0)}</section>`
        : H.db && H.db.state !== "checking" ? `<p class="small" id="h-nobacklog">Not available: ${esc(H.db.detail || "")}</p>` : `<p class="loading" role="status">Loading…</p>`}`;
  }
  async function checkService(s) {
    const url = healthUrl(cfg()[s.key]);
    if (!String(cfg()[s.key] || "").trim()) return Object.assign(s, { state: "unset", detail: `No address in config.js (${s.key}).` });
    if (!url) return Object.assign(s, { state: "problem", detail: `The address in config.js (${s.key}) is not an https address.` });
    const r = await getText(url);
    s.ms = r.ms;
    if (!r.ok) return Object.assign(s, { state: "problem", detail: r.status ? `${url} answered HTTP ${r.status}.` : r.error === "timeout" ? `${url} did not answer within 8 seconds.` : `Could not reach ${url} (offline, a wrong address, or the Worker has no /health yet).` });
    let j = null; try { j = JSON.parse(r.text); } catch (e) { j = null; }
    if (!j || j.ok !== true) return Object.assign(s, { state: "problem", detail: `${url} did not say ok.` });
    const extra = Object.entries(j).filter(([k]) => !["ok", "version"].includes(k)).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(", ");
    return Object.assign(s, { state: "ok", detail: `Version ${j.version || "not given"}${extra ? "; " + extra : ""}` });
  }
  async function loadHealth() {
    const H = O.health;
    H.at = new Date().toISOString(); H.backlog = null; H.app = null;
    const db = { id: "supabase", name: "Database and accounts (Supabase)", state: "checking" }; H.db = db;
    H.services = [db].concat(SERVICES.map(([id, name, key]) => ({ id, name, key, state: "checking" })));
    render();
    const t0 = performance.now();
    const dbCall = api.rpc("admin_ops_backlog", {}).then((r) => {
      db.ms = Math.round(performance.now() - t0);
      if (r.ok) { H.backlog = r.data || {}; Object.assign(db, { state: "ok", detail: "The database answered." }); }
      else if (r.error.code === "not_set_up") Object.assign(db, { state: "ok", detail: "The database answered, but 0025_ops.sql has not been run, so there are no queue counts." });
      else Object.assign(db, { state: "problem", detail: errText(r) });
      H.db = db;
    });
    const app = getText(new URL("js/app/core/version.js", siteRoot()).href + "?t=" + Date.now()).then((r) => {
      const lm = r.headers && r.headers.get("Last-Modified");
      H.app = { version: r.ok ? versionFrom(r.text) : "", deployed: lm && !isNaN(Date.parse(lm)) ? new Date(lm).toISOString() : "" };
    });
    await Promise.all([dbCall, app].concat(H.services.slice(1).map(checkService)));
    render();
  }

  /* ================= Content status ================= */
  function vContent() {
    const C = O.content;
    const table = (loc, cov) => `<div class="card" data-locale="${esc(loc)}"><h3>${esc(loc === "en" ? "English (en)" : loc === "de" ? "German (de)" : loc === "cy" ? "Welsh (cy)" : loc)}</h3>
      <div class="ascroll"><table class="atable" id="ct-${esc(loc)}"><caption class="sr">Review status for ${esc(loc)}</caption><thead><tr><th scope="col">Area</th><th scope="col">Draft</th><th scope="col">In review</th><th scope="col">Approved</th><th scope="col">Total</th><th scope="col">Blocking launch, not approved</th></tr></thead>
      <tbody>${cov.rows.concat([cov.total]).map((r) => `<tr data-area="${esc(r.id)}"><th scope="row">${r.id === "all" ? "<b>All areas</b>" : esc(r.title)}</th><td class="num">${r.draft}</td><td class="num">${r.in_review}</td><td class="num">${r.approved}</td><td class="num">${r.total}</td>
        <td class="num ${r.blockingOpen ? "late" : ""}">${r.blockingOpen} of ${r.blocking}</td></tr>`).join("")}</tbody></table></div></div>`;
    return `<h2>Content status</h2><p class="small">Read-only: review status per area and language, from the content files this site serves (as <code>node scripts/content-review.mjs coverage</code> counts them). Statuses change only through the review workflow in ${docLink("docs/content-review.md")}. Items a vet, behaviourist or lawyer must approve block the public launch: with <code>launchMode</code> on (now ${C.launch ? "on" : "off"}), they show a "being checked" placeholder and CI fails until they are approved.</p>${msg()}
      ${C.error ? `<p class="alert" role="alert">${esc(C.error)}</p>` : ""}${C.rows === null ? `<p class="loading" role="status">Loading the content files…</p>` : C.rows.map(([loc, cov]) => table(loc, cov)).join("")}`;
  }
  async function loadContent() {
    const C = O.content; C.rows = null; C.error = ""; C.launch = cfg().launchMode === true; render();
    const sw = await getText(new URL("sw.js", siteRoot()).href);
    const files = sw.ok ? contentFiles(sw.text) : {};
    const locales = Object.keys(files).sort((a, b) => (a === "en" ? -1 : b === "en" ? 1 : a.localeCompare(b)));
    if (!locales.length) { C.error = "Could not read the list of content files (sw.js)."; C.rows = []; return render(); }
    const out = [];
    for (const loc of locales) {
      const content = {};
      await Promise.all(files[loc].map(async (name) => {
        const r = await getText(new URL(`content/${loc}/${name}.json`, siteRoot()).href);
        if (r.ok) { try { content[name] = JSON.parse(r.text); } catch (e) { /* skipped */ } }
      }));
      out.push([loc, coverage(content, loc)]);
    }
    C.rows = out; render();
  }

  /* ================= Wiring ================= */
  /* [id, label, minimum role, flag, the tab it goes before] */
  const tabs = [
    ["support", "Support inbox", "moderator", null, "ai"],
    ["purchases", "Purchases", "admin", null, "waitlist"],
    ["switches", "Feature switches", "admin", null, "audit"],
    ["health", "Service health", "moderator", null, "audit"],
    ["content", "Content status", "admin", null, "audit"]
  ];
  const views = { support: vSupport, purchases: vPurchases, switches: vSwitches, health: vHealth, content: vContent };
  function load(tab) {
    if (tab === "support") return loadSupport();
    if (tab === "switches") return loadSwitches();
    if (tab === "health") return loadHealth();
    if (tab === "content") return loadContent();
    render();
  }
  function reset(tab) {
    if (tab === "support") O.support.items = null;
    if (tab === "switches") { O.switches.live = null; O.switches.result = null; }
    if (tab === "health") O.health.services = null;
    if (tab === "content") O.content.rows = null;
  }
  const actions = {
    "s-assign": (b) => supportUpdate(b, { assign: "me" }, "Assign to me", "You become the person who replies and follows it up.", "Assigned to you."),
    "s-unassign": (b) => supportUpdate(b, { assign: "none" }, "Unassign", "Nobody is assigned until someone takes it.", "Unassigned."),
    "s-status": (b) => {
      const st = b.dataset.status;
      const words = { in_progress: ["Mark in progress", "Someone is working on it."], waiting: ["Mark waiting for them", "You replied and are waiting for an answer."], closed: ["Close", "Say what was done. Closing an item from the support page also closes the concern."] }[st];
      return supportUpdate(b, { status: st }, words[0], words[1], "Saved: " + STATUSES[st].toLowerCase() + ".");
    },
    "s-kind": async (b) => {
      const opts = Object.entries(KINDS).filter(([k]) => isAdmin() || !isData(k));
      const a = await ask({ title: "Change the kind", intro: isAdmin() ? "A data request (access, erasure, correction) is due one month after it arrived (UK GDPR article 12). Only admins see data requests." : "Data requests are for admins: ask one to take it.",
        okLabel: "Save", fields: [{ id: "kind", label: "Kind", type: "select", value: b.dataset.kind, options: opts }] });
      if (!a) return;
      const r = await api.rpc("admin_support_update", { p_source: b.dataset.source, p_source_id: b.dataset.id, p_status: null, p_assign: null, p_kind: a.values.kind, p_reason: a.reason });
      if (!r.ok) return flash(errText(r), "bad");
      flash("Kind saved.", "good"); await loadSupport();
    },
    "s-person": async (b) => {
      const a = await ask({ title: "Open their record", intro: "Finds the account behind this item and opens it in People. Feedback is otherwise shown without who sent it, so looking is recorded with your reason.", okLabel: "Open record", reasonHint: "Why you need their record (for example to fix a pass, or to answer a data request)." });
      if (!a) return;
      const r = await api.rpc("admin_support_person", { p_source: b.dataset.source, p_source_id: b.dataset.id, p_reason: a.reason });
      if (!r.ok) return flash(errText(r), "bad");
      if (!r.data) return flash("There is no account or email address for this item (not signed in, or the account was deleted).", "bad");
      await openPerson(r.data, a.reason);
    },
    "s-new": async () => {
      const kinds = Object.entries(KINDS).filter(([k]) => isAdmin() || !isData(k));
      const a = await ask({ title: "Log an item", intro: "For something that arrived another way: an email, a letter or a call. A data request is due one month after the day it arrived.", okLabel: "Log it",
        fields: [{ id: "kind", label: "Kind", type: "select", value: "general", options: kinds },
          { id: "subject", label: "Subject", value: "", hint: "Short, for the list. For example \"Erasure request by email\"." },
          { id: "details", label: "What they asked", type: "textarea", value: "" },
          { id: "email", label: "Their email (optional)", type: "email", value: "" },
          { id: "received", label: "Day it arrived", type: "date", value: new Date().toISOString().slice(0, 10) }] });
      if (!a) return;
      const v = a.values;
      const r = await api.rpc("admin_support_create", { p_kind: v.kind, p_subject: v.subject, p_details: v.details || null, p_contact_email: v.email || null, p_received: v.received || null, p_reason: a.reason });
      if (!r.ok) return flash(errText(r), "bad");
      flash("Logged.", "good"); await loadSupport();
    },
    "s-copy": async (b) => {
      const el = document.getElementById(b.dataset.target); if (!el) return;
      O.support.reply[b.dataset.key].text = el.value;
      try { await navigator.clipboard.writeText(el.value); flash("Copied. Paste it into the support inbox's email, check every [bracket], and send it from there.", "good"); }
      catch (e) { el.select(); flash("This browser did not let us copy. The text is selected: press Ctrl+C (or Cmd+C).", "bad"); }
    },
    "pu-grant": async (b) => {
      const u = O.purchases.person; if (!u) return;
      const a = await ask({ title: "Grant a " + b.dataset.pass + " pass", intro: "For support: a goodwill pass, or a purchase that did not arrive. Recorded as granted by an admin.", okLabel: "Grant" });
      if (!a) return;
      const r = await api.grantPass(u.id, b.dataset.pass, a.reason);
      if (!r.ok) return flash(errText(r), "bad");
      O.purchases.reason = O.purchases.reason || a.reason; await lookupPurchases(); flash("Pass granted. It is recorded in the audit log.", "good");
    },
    "pu-revoke": async (b) => {
      const a = await ask({ title: "Revoke this pass", intro: "They lose access at the next check. This does not refund money: refunds are made in Stripe, or by Apple or Google.", okLabel: "Revoke", danger: true, confirmWord: "REVOKE" });
      if (!a) return;
      const r = await api.revokePass(b.dataset.id, a.reason, a.confirm);
      if (!r.ok) return flash(errText(r), "bad");
      await lookupPurchases(); flash("Pass revoked. It is recorded in the audit log.", "good");
    },
    "sw-reset": () => { resetWanted(); render(); },
    "sw-download": () => {
      const R = O.switches.result; if (!R || !R.ok) return;
      download("flags.json", R.text, "application/json");
      flash("Downloaded flags.json. Nothing has changed yet: commit it as www/flags.json in a pull request.", "good");
    },
    "h-reload": () => loadHealth()
  };
  const forms = {
    "s-note": async (f) => {
      const text = (f.querySelector("textarea") || {}).value || "";
      if (text.trim().length < 3) return flash("Write a note of at least 3 characters.", "bad");
      const r = await api.rpc("admin_support_note", { p_source: f.dataset.source, p_source_id: f.dataset.id, p_note: text.trim() });
      if (!r.ok) return flash(errText(r), "bad");
      flash("Note added.", "good"); await loadSupport();
    },
    "pu-lookup": async () => {
      const P = O.purchases;
      P.email = ((document.getElementById("pu-email") || {}).value || "").trim(); P.reason = ((document.getElementById("pu-reason") || {}).value || "").trim();
      if (P.reason.length < 3) return flash("Please give a reason (at least 3 characters). It goes in the audit log.", "bad");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(P.email)) return flash("That email address does not look right.", "bad");
      await lookupPurchases();
    },
    "sw-check": () => { readWanted(); checkSwitches(); }
  };
  function onChange(el) {
    if (el.id === "s-status") { O.support.status = el.value; loadSupport(); return true; }
    if (el.dataset && el.dataset.tpl !== undefined) {
      const key = el.dataset.tpl, t = TEMPLATES.find((x) => x.id === el.value), it = (O.support.items || []).find((x) => `${x.source}:${x.source_id}` === key) || {};
      if (!t) { delete O.support.reply[key]; render(); return true; }
      O.support.reply[key] = { tpl: t.id, text: fillTemplate(t, { reference: it.reference, due: it.due_at ? day(it.due_at) : "", received: day(it.received_at) }) };
      render(); const ta = document.getElementById("stext-" + it.source_id); if (ta) ta.focus();
      return true;
    }
    return false;
  }
  /* On sign-out: nothing about anyone stays in memory. */
  function clear() { O.support.items = null; O.support.reply = {}; O.purchases.person = null; O.purchases.email = ""; O.purchases.reason = ""; O.health.backlog = null; }
  return { O, tabs, views, load, reset, actions, forms, onChange, clear };
}
