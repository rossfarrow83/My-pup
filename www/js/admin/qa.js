/* The admin console's Q&A tab (moderators; flags.expertQA): the expert Q&A board (docs/expert-qa.md;
   supabase/migrations/0036_expert_qa.sql). Wording is English only.

   - Queues: waiting for a moderator (every question, oldest first, with the response target), reported (open reports
     on a question or its answers), on the board, hidden, rejected (30 days). Each question shows the health screen's
     result (the AI helper's rules), word filter hits, the asker's context (first name, account age, sanctions, how many
     questions and rejections in 30 days) and every answer with its expert, helpful votes and open reports.
   - Actions, each with a reason for the audit log: approve, reject (with a category the asker sees; the reason is
     staff only), hide or show again a question or an answer, warn or suspend the asker (0005's admin_sanction_user).
   - Admins also get Experts: grant the role after a manual check (evidence of what was checked, "verified on", the
     re-check date; trainers and behaviourists name an accepted body from the directory's list), re-check, suspend,
     reinstate, revoke (typed REVOKE), and the one directory listing link. And the Q&A audit log.
     Nothing here looks anything up on a register: the admin checks by hand and writes down what they checked.

   createQA(deps) returns { tabs, views, load, reset, actions, forms, onChange, clear }, wired in js/admin/console.js. */
import { PRIORITY_REASONS, SLA_HOURS, day, esc, sla, when } from "./util.js";

const chip = (text, kind, extra) => `<span class="chip ${kind || ""}" ${extra || ""}>${esc(text)}</span>`;
const NOT_RUN = "The Q&A functions are not in the database yet. Run supabase/migrations/0036_expert_qa.sql on the project.";
const QUEUES = [["pending", "Waiting for a moderator"], ["reported", "Reported"], ["published", "On the board"], ["hidden", "Hidden (30 days)"], ["rejected", "Rejected (30 days)"]];
const ADMIN_VIEWS = [["experts", "Experts"], ["audit", "Q&A audit log"]];
const TOPICS = { house_training: "Toilet training", sleep: "Sleep and nights", feeding: "Feeding", chewing_biting: "Chewing and biting", training: "Training",
  socialising: "Socialising", behaviour: "Behaviour", health_care: "Health and care", grooming: "Grooming", getting_ready: "Getting ready", other: "Something else" };
const AGES = { not_home: "Not home yet", under_12w: "Under 12 weeks", "3_6m": "3 to 6 months", "6_12m": "6 to 12 months", over_1y: "Over a year" };
const PROFESSIONS = { vet: "Vet", trainer: "Dog trainer", behaviourist: "Behaviourist" };
const CATEGORIES = [["personal_data", "Personal or contact details (they can ask again without them)"], ["urgent", "Urgent or needs a vet to examine (told to phone their vet)"],
  ["not_a_question", "Not a question about a puppy"], ["duplicate", "Already on the board, or asked twice"], ["unsuitable", "Breaks the board's rules"], ["other", "Something else"]];
const REASONS = { harmful_advice: "Advice could harm a puppy", unsafe: "Something unsafe", home_address: "Home address", contact_details: "Contact details",
  under_18: "Someone under 18", harassment: "Rude or abusive", dog_welfare: "Dog welfare", spam: "Advertising or spam", other: "Something else" };
const STATES = { active: ["Active", "good"], due: ["Re-check due within 30 days", "warn"], lapsed: ["Re-check overdue: cannot answer", "warn"], suspended: ["Suspended", "warn"], revoked: ["Revoked", ""] };
const SCREEN = { emergency: ["Screen: emergency words", "warn"], vet: ["Screen: health question", ""], ok: null };
const safeUrl = (u) => (/^https:\/\/[^\s"<>']+$/.test(u || "") ? u : "");

export function createQA({ api, render, flash, msg, ask, role }) {
  const Q = { items: null, view: "pending", experts: null, bodies: null, audit: null };
  const isAdmin = () => role() === "admin";
  const errText = (r) => {
    const c = r.error && r.error.code;
    if (c === "not_set_up") return NOT_RUN;
    if (c === "already_closed") return "That question has already been dealt with (approved, rejected, or it is not on the board). Reload the queue.";
    return r.error.message;
  };
  const find = (id) => (Q.items || []).find((q) => q.id === id);
  const findAnswer = (id) => { for (const q of Q.items || []) for (const a of q.answers || []) if (a.id === id) return { q, a }; return null; };
  const findExpert = (id) => (Q.experts || []).find((e) => e.id === id);

  async function loadQueue() {
    Q.items = null; render();
    const r = await api.rpc("admin_qa_queue", { p_view: Q.view });
    Q.items = r.ok && Array.isArray(r.data) ? r.data : [];
    if (!r.ok) flash(errText(r), "bad"); else render();
  }
  async function loadExperts() {
    Q.experts = null; render();
    const [r, b] = await Promise.all([api.rpc("admin_qa_experts", {}), api.rpc("admin_directory_bodies", {})]);
    Q.experts = r.ok && Array.isArray(r.data) ? r.data : [];
    Q.bodies = b.ok && Array.isArray(b.data) ? b.data : [];
    if (!r.ok) flash(errText(r), "bad"); else render();
  }
  async function loadAudit() {
    Q.audit = null; render();
    const r = await api.rpc("admin_qa_audit", { p_limit: 200 });
    Q.audit = r.ok && Array.isArray(r.data) ? r.data : [];
    if (!r.ok) flash(errText(r), "bad"); else render();
  }
  const loadView = () => (Q.view === "experts" ? loadExperts() : Q.view === "audit" ? loadAudit() : loadQueue());
  const after = async (r, okMsg) => { if (!r.ok) return flash(errText(r), "bad"); await loadView(); flash(okMsg, "good"); };
  const hits = (h) => { const b = [].concat((h && h.block) || []), rv = [].concat((h && h.review) || []);
    return b.length || rv.length ? `<p class="small">Word filter: ${b.map((x) => chip(x, "warn")).join(" ")} ${rv.map((x) => chip(x)).join(" ")}</p>` : ""; };

  /* ---------- Questions ---------- */
  function askerHtml(p) {
    if (!p || !p.id) return `<p class="small">Nobody (the account was deleted).</p>`;
    const s = (p.sanctions || []).map((x) => `<li>${chip(x.kind)} ${esc(x.reason)} <span class="small">${esc(day(x.starts_at))}${x.lifted_at ? " · lifted" : ""}</span></li>`).join("");
    return `<p><b class="pname">${esc(p.first_name || "(no first name)")}</b> ${p.deleted ? chip("account deleted", "warn") : ""}${p.suspended ? chip("suspended", "warn") : ""}</p>
      <ul class="alist small"><li>${esc(p.questions_30_days || 0)} question(s) in 30 days, ${esc(p.rejected_30_days || 0)} rejected</li>
        <li>${esc(p.reports_about || 0)} report(s) about them in all, ${esc(p.open_reports_about || 0)} open</li></ul>${s ? `<ul class="alist">${s}</ul>` : ""}
      <p class="small">Never shown on the board: askers are anonymous.</p>`;
  }
  function expertLine(e) {
    if (!e) return "";
    const st = e.status && e.status !== "active" ? chip(e.status, "warn") : "";
    return `<p class="small"><b>${esc(e.name || "")}</b> ${chip(PROFESSIONS[e.profession] || e.profession)} ${st} verified ${esc(day(e.verified_on))}${e.current ? "" : " (re-check overdue)"}
      · interests: ${e.conflicts_none ? "none" : e.conflicts ? esc(e.conflicts) : "not declared"}</p>`;
  }
  function answerHtml(a) {
    const pri = (a.report_reasons || []).some((x) => PRIORITY_REASONS.includes(x) || x === "harmful_advice");
    return `<li class="qa-mod-answer ${pri ? "priority" : ""}" data-answer="${esc(a.id)}">${expertLine(a.expert)}
      <blockquote class="anote">${esc(a.body)}</blockquote>${hits(a.filter)}
      <p class="small">${esc(a.helpful || 0)} helpful · ${esc(when(a.created_at))}${a.open_reports ? " · " + chip(a.open_reports + " open report(s): " + (a.report_reasons || []).map((x) => REASONS[x] || x).join(", "), "warn") : ""}
        ${a.hidden ? " · " + chip("Hidden", "warn") + (a.hidden_reason ? " " + esc(a.hidden_reason) : "") : ""}</p>
      <div class="acts"><button class="btn ghost" data-act="qa-answer-hide" data-id="${esc(a.id)}" data-hidden="${a.hidden ? "false" : "true"}">${a.hidden ? "Show answer again…" : "Hide answer…"}</button></div></li>`;
  }
  function itemHtml(q) {
    const pending = q.status === "pending", published = q.status === "published";
    const since = Q.view === "reported" ? q.oldest_open_report_at : pending ? q.created_at : null, s = since ? sla(since) : null;
    const reasons = [].concat(q.report_reasons || [], ...(q.answers || []).map((a) => a.report_reasons || []));
    const pri = q.screen === "emergency" || reasons.some((x) => PRIORITY_REASONS.includes(x) || x === "harmful_advice");
    const sc = SCREEN[q.screen];
    return `<article class="acard qa-mod ${pri ? "priority" : ""}" data-question="${esc(q.id)}" aria-labelledby="qh-${esc(q.id)}">
      <header class="row wrap"><h3 id="qh-${esc(q.id)}" class="grow">${esc(q.title)}</h3>
        ${pending ? chip("Waiting", "warn") : q.status === "rejected" ? chip("Rejected") : ""}${q.hidden ? chip("Hidden", "warn") : ""}${sc ? chip(sc[0], sc[1]) : ""}
        ${pri ? chip("Priority", "warn") : ""}${s ? chip(s.label, s.overdue ? "late" : "", "data-sla") : ""}</header>
      <div class="agrid three">
        <section><h4>The question</h4><p class="small">${esc(TOPICS[q.topic] || q.topic)} · ${esc(AGES[q.age_band] || q.age_band)} · asked ${esc(when(q.created_at))}${q.health === "vet" ? " · ticked \"not a diagnosis\"" : ""}</p>
          <blockquote class="anote">${esc(q.body)}</blockquote>${hits(q.filter && q.filter.title)}${hits(q.filter && q.filter.body)}
          ${q.review_reason ? `<p class="small">Last decision: ${esc(q.review_reason)}${q.reject_category ? " (" + esc(q.reject_category) + ")" : ""}, ${esc(when(q.reviewed_at))}</p>` : ""}</section>
        <section><h4>Reports</h4><p class="small">${esc(q.open_reports || 0)} open about the question${(q.report_reasons || []).length ? ": " + q.report_reasons.map((x) => esc(REASONS[x] || x)).join(", ") : ""}. Act on reports themselves in Reports.</p>
          ${q.screen === "emergency" ? `<p class="small">The screen found emergency words. The app does not send these, so this was probably reworded: if it still describes an emergency, reject as urgent.</p>` : ""}</section>
        <section><h4>Who asked</h4>${askerHtml(q.asker)}</section>
      </div>
      ${(q.answers || []).length ? `<h4>Answers (${q.answers.length})</h4><ul class="alist">${q.answers.map(answerHtml).join("")}</ul>` : ""}
      <div class="acts">
        ${pending ? `<button class="btn" data-act="qa-approve" data-id="${esc(q.id)}">Approve…</button><button class="btn ghost" data-act="qa-reject" data-id="${esc(q.id)}">Reject…</button>` : ""}
        ${published ? `<button class="btn ghost" data-act="qa-hide" data-id="${esc(q.id)}" data-hidden="${q.hidden ? "false" : "true"}">${q.hidden ? "Show again…" : "Hide question…"}</button>` : ""}
        ${q.asker && q.asker.id && !q.asker.deleted ? `<button class="btn ghost" data-act="qa-warn" data-id="${esc(q.id)}">Warn asker…</button><button class="btn ghost" data-act="qa-suspend" data-id="${esc(q.id)}">Suspend asker…</button>` : ""}
      </div></article>`;
  }

  /* ---------- Experts ---------- */
  function expertCard(e) {
    const st = STATES[e.state] || [e.state, ""], web = e.listing && safeUrl(e.listing.url);
    return `<article class="acard qa-expert" data-expert="${esc(e.id)}" aria-labelledby="qe-${esc(e.id)}"><header class="row wrap"><h3 id="qe-${esc(e.id)}" class="grow">${esc(e.name)}</h3>
        ${chip(PROFESSIONS[e.profession] || e.profession)}${chip(st[0], st[1])}${e.suspended ? chip("Community sanction", "warn") : ""}</header>
      <dl class="adl"><dt>Account</dt><dd>${esc(e.email || "(deleted)")}</dd>
        <dt>${e.profession === "vet" ? "Register number (RCVS, checked by hand)" : "Membership number"}</dt><dd><code>${esc(e.register_number)}</code></dd>
        ${e.profession === "vet" ? "" : `<dt>Accepted body</dt><dd>${esc(e.body || "?")}${e.body_active === false ? " " + chip("no longer accepted", "warn") : ""}</dd>`}
        <dt>Evidence recorded</dt><dd>${esc(e.evidence)}</dd>
        <dt>Verified on</dt><dd>${esc(day(e.verified_at))}</dd><dt>Re-check by</dt><dd>${esc(day(e.recheck_by))}</dd>
        <dt>Interests</dt><dd>${e.conflicts_none === null || e.conflicts_none === undefined ? "Not declared yet (cannot answer)" : e.conflicts_none ? "None declared" : esc(e.conflicts)}${e.conflicts_at ? ` <span class="small">${esc(when(e.conflicts_at))}</span>` : ""}</dd>
        <dt>Directory link</dt><dd>${e.directory_ref ? `<code>${esc(e.directory_ref)}</code> ${web ? `<a href="${esc(web)}" target="_blank" rel="noopener noreferrer">${esc(e.listing.name || web)}<span class="sr"> (opens a new tab)</span></a>` : chip("listing not approved or out of date: not shown", "warn")}` : "None"}</dd>
        <dt>Answers</dt><dd>${esc(e.answers || 0)} (${esc(e.answers_hidden || 0)} hidden), ${esc(e.open_reports || 0)} open report(s)</dd>
        ${e.status_reason ? `<dt>Status note</dt><dd>${esc(e.status_reason)}</dd>` : ""}</dl>
      ${e.status === "revoked" ? "" : `<div class="acts">${e.status === "active" ? `<button class="btn ghost" data-act="qa-recheck" data-id="${esc(e.id)}">Record a re-check…</button>
          <button class="btn ghost" data-act="qa-link" data-id="${esc(e.id)}">Directory link…</button><button class="btn ghost" data-act="qa-expert-status" data-id="${esc(e.id)}" data-status="suspended">Suspend…</button>`
        : `<button class="btn ghost" data-act="qa-expert-status" data-id="${esc(e.id)}" data-status="active">Reinstate…</button>`}
        <button class="btn ghost danger" data-act="qa-expert-status" data-id="${esc(e.id)}" data-status="revoked">Revoke…</button></div>`}</article>`;
  }
  function vExperts() {
    const list = Q.experts;
    return `<p class="small">Experts are granted by an admin after checking by hand: vets on the RCVS register, trainers and behaviourists with a body on the directory's accepted list
        (Directory tab). Write down exactly what you checked, where and when. Nothing is looked up automatically. Re-check at most every 24 months.</p>
      <div class="acts"><button class="btn" data-act="qa-grant">Add an expert…</button></div>
      ${list === null ? `<p class="loading" role="status">Loading…</p>` : list.length ? `<div class="stack" id="qa-experts">${list.map(expertCard).join("")}</div>` : `<div class="card" id="qa-no-experts"><p>No experts yet.</p></div>`}`;
  }
  function vAudit() {
    const items = Q.audit;
    return items === null ? `<p class="loading" role="status">Loading…</p>` : `<table class="atable" id="qa-audit"><caption class="sr">Q&amp;A audit log</caption><thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">On</th><th scope="col">Why</th></tr></thead>
      <tbody>${items.map((a) => `<tr><td>${esc(when(a.created_at))}</td><td>${esc(a.actor_email || "")} <span class="small">${esc(a.actor_role || "")}</span></td><td><code>${esc(a.action)}</code></td><td>${esc(a.target_type || "")} <code class="small">${esc(a.target_id || "")}</code></td><td>${esc(a.reason || "")}</td></tr>`).join("") || `<tr><td colspan="5">Nothing yet</td></tr>`}</tbody></table>`;
  }

  function vQA() {
    const views = QUEUES.concat(isAdmin() ? ADMIN_VIEWS : []), list = Q.items;
    const body = Q.view === "experts" ? vExperts() : Q.view === "audit" ? vAudit()
      : list === null ? `<p class="loading" role="status">Loading…</p>` : list.length ? `<div class="stack" id="qa-list">${list.map(itemHtml).join("")}</div>`
      : `<div class="card" id="qa-none"><p>Nothing here${Q.view === "pending" ? ": no questions waiting" : ""}.</p></div>`;
    return `<div class="row wrap"><h2 class="grow">Expert Q&amp;A</h2><label for="qa-view">Show</label><select class="sel short" id="qa-view">${views.map(([v, l]) => `<option value="${v}" ${Q.view === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        <button class="btn ghost" data-act="qa-reload">Reload</button></div>
      <p class="small">Target: every question approved or rejected, and reported items acted on, within ${SLA_HOURS} hours. Publish general puppy questions; reject anything urgent (the asker is told to phone their vet),
        anything with personal or contact details, and anything that is not a question. Experts' answers go up at once: hide one that is unsafe, advertises, or invites contact. Procedures: docs/expert-qa.md.</p>${msg()}${body}`;
  }

  /* ---------- Actions ---------- */
  const decide = (decision, title, intro, okLabel, okMsg, danger, fields) => async (b) => {
    const q = find(b.dataset.id); if (!q) return;
    const d = typeof decision === "function" ? decision(b) : decision;
    const r0 = await ask({ title, intro: intro(q), okLabel, danger, fields: fields || [], reasonHint: "Required, staff only (the asker never sees it). It goes in the audit log." });
    if (!r0) return;
    await after(await api.rpc("admin_qa_decision", { p_question: q.id, p_decision: d, p_reason: r0.reason, p_category: d === "reject" ? r0.values.category : null }), okMsg);
  };
  const sanction = (kind) => async (b) => {
    const q = find(b.dataset.id); if (!q || !q.asker || !q.asker.id) return;
    const susp = kind === "suspension", name = esc(q.asker.first_name || "the asker");
    const r0 = await ask({ title: susp ? "Suspend the asker" : "Warn the asker",
      intro: susp ? `${name} cannot ask, vote or use meet-ups for the days you choose (the same community suspension as Reports).` : `Recorded against ${name}. Write to them from Reports or People if they need to know now.`,
      okLabel: susp ? "Suspend" : "Warn", danger: susp, fields: susp ? [{ id: "days", label: "Days", type: "number", value: 30, min: 1, max: 365 }] : [] });
    if (!r0) return;
    await after(await api.sanction(q.asker.id, kind, r0.reason, { days: susp ? r0.values.days : null }), susp ? "Suspended." : "Warning recorded.");
  };
  const today = () => new Date().toISOString().slice(0, 10);
  const nul = (v) => { const s = String(v == null ? "" : v).trim(); return s ? s : null; };
  const actions = {
    "qa-reload": () => loadView(),
    "qa-approve": decide("approve", "Approve this question", (q) => `<b>${esc(q.title)}</b> goes on the board, without the asker's name, and experts can answer it.`, "Approve", "Approved. It is on the board."),
    "qa-reject": decide("reject", "Reject this question", (q) => `<b>${esc(q.title)}</b> is not published. The asker sees the category you choose in My questions, never your reason.`, "Reject", "Rejected.", true,
      [{ id: "category", label: "What the asker is told", type: "select", value: "unsuitable", options: CATEGORIES }]),
    "qa-hide": decide((b) => (b.dataset.hidden === "true" ? "hide" : "unhide"), "Hide or show again", (q) => (q.hidden ? `<b>${esc(q.title)}</b> goes back on the board.` : `<b>${esc(q.title)}</b> and its answers leave the board. The asker sees it was taken off.`), "Save", "Saved."),
    "qa-answer-hide": async (b) => {
      const x = findAnswer(b.dataset.id); if (!x) return;
      const hide = b.dataset.hidden === "true";
      const r0 = await ask({ title: hide ? "Hide this answer" : "Show this answer again", intro: hide ? `The answer by <b>${esc((x.a.expert || {}).name || "")}</b> leaves the board. The expert still sees their own answer count.` : "The answer goes back on the board.", okLabel: hide ? "Hide answer" : "Show again" });
      if (!r0) return;
      await after(await api.rpc("admin_qa_answer_hide", { p_answer: x.a.id, p_hidden: hide, p_reason: r0.reason }), hide ? "Answer hidden." : "Answer shown again.");
    },
    "qa-warn": sanction("warning"),
    "qa-suspend": sanction("suspension"),
    "qa-grant": async () => {
      const bodies = (Q.bodies || []).filter((x) => x.active && (x.types || []).some((t) => t === "trainer" || t === "behaviourist"));
      const r0 = await ask({ title: "Add an expert", okLabel: "Add expert",
        intro: "Only after you have checked their registration or membership yourself, on the register or with the body. They must already have an account. Their answers show their name, profession and \"verified on\" date.",
        fields: [
          { id: "email", label: "Their account email", type: "email" },
          { id: "profession", label: "Profession", type: "select", value: "vet", options: Object.entries(PROFESSIONS) },
          { id: "name", label: "Name shown with answers", hint: "As on the register, e.g. with their title." },
          { id: "number", label: "Register or membership number" },
          { id: "body", label: "Accepted body (trainers and behaviourists)", type: "select", value: "", options: [["", "None (vets)"]].concat(bodies.map((x) => [x.id, x.name])), hint: bodies.length ? "" : "The directory's accepted list is empty: add bodies in the Directory tab first." },
          { id: "evidence", label: "What you checked", type: "textarea", hint: "Where you looked, what matched (name, number, town), and when. At least 10 characters." },
          { id: "verified", label: "Verified on", type: "date", value: today() },
          { id: "recheck", label: "Re-check by (optional)", type: "date", hint: "Leave empty for the default (12 months). At most 24 months." },
          { id: "ref", label: "Directory listing reference (optional)", hint: "Their own approved listing, e.g. D1234567: shown as their one link." }
        ] });
      if (!r0) return;
      const v = r0.values;
      await after(await api.rpc("admin_qa_expert_grant", { p_email: nul(v.email), p_profession: v.profession, p_display_name: nul(v.name), p_register_number: nul(v.number),
        p_body: nul(v.body), p_evidence: nul(v.evidence), p_verified_on: nul(v.verified), p_recheck_by: nul(v.recheck), p_directory_ref: nul(v.ref), p_reason: r0.reason }), "Expert added. They declare their interests in the app before answering.");
    },
    "qa-recheck": async (b) => {
      const e = findExpert(b.dataset.id); if (!e) return;
      const r0 = await ask({ title: "Record a re-check", okLabel: "Save re-check", intro: `Check <b>${esc(e.name)}</b>'s registration or membership again by hand, then write down what you checked.`,
        fields: [{ id: "evidence", label: "What you checked", type: "textarea" }, { id: "verified", label: "Verified on", type: "date", value: today() },
          { id: "recheck", label: "Re-check by (optional)", type: "date", hint: "Empty: the default (12 months). At most 24 months." }] });
      if (!r0) return;
      await after(await api.rpc("admin_qa_expert_recheck", { p_user: e.id, p_evidence: nul(r0.values.evidence), p_verified_on: nul(r0.values.verified), p_recheck_by: nul(r0.values.recheck), p_reason: r0.reason }), "Re-check recorded.");
    },
    "qa-link": async (b) => {
      const e = findExpert(b.dataset.id); if (!e) return;
      const r0 = await ask({ title: "Directory link", okLabel: "Save", intro: "Their one link: their own approved, in-date directory listing. Leave empty to remove it.",
        fields: [{ id: "ref", label: "Listing reference", value: e.directory_ref || "" }] });
      if (!r0) return;
      await after(await api.rpc("admin_qa_expert_link", { p_user: e.id, p_directory_ref: nul(r0.values.ref), p_reason: r0.reason }), "Saved.");
    },
    "qa-expert-status": async (b) => {
      const e = findExpert(b.dataset.id), st = b.dataset.status; if (!e) return;
      const words = { suspended: ["Suspend this expert", "Their answers leave the board and they cannot answer until reinstated.", "Suspend"],
        active: ["Reinstate this expert", "Their answers go back on the board. Check their registration is still current first.", "Reinstate"],
        revoked: ["Revoke this expert", "Permanent: their answers leave the board for good. To bring them back, add them again with new evidence.", "Revoke"] }[st];
      if (!words) return;
      const r0 = await ask({ title: words[0], intro: `<b>${esc(e.name)}</b>: ${words[1]}`, okLabel: words[2], danger: st !== "active", confirmWord: st === "revoked" ? "REVOKE" : undefined });
      if (!r0) return;
      await after(await api.rpc("admin_qa_expert_status", { p_user: e.id, p_status: st, p_reason: r0.reason, p_confirm: r0.confirm || null }), "Saved.");
    }
  };
  function onChange(el) {
    if (el.id === "qa-view") { Q.view = el.value; loadView(); return true; }
    return false;
  }
  const tabs = [["qa", "Q&amp;A", "moderator", "expertQA", "concerns"]];
  const views = { qa: vQA };
  const load = () => loadView();
  function reset(tab) { if (tab === "qa") { Q.items = null; Q.experts = null; Q.audit = null; if (!isAdmin() && ADMIN_VIEWS.some(([v]) => v === Q.view)) Q.view = "pending"; } }
  /* On sign-out: no question, person or expert stays in memory. */
  function clear() { Object.assign(Q, { items: null, experts: null, bodies: null, audit: null, view: "pending" }); }
  return { Q, tabs, views, load, reset, actions, forms: {}, onChange, clear };
}
