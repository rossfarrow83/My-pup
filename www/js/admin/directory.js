/* The admin console's Directory tab: the verified provider directory (docs/directory.md; supabase/migrations/0026_directory.sql;
   flags.directory). Wording is English only.

   - Moderators review: the queue (waiting, in review, due for re-verification, and the rest), each application's public
     details, evidence, declarations and contact details, the evidence checklist for its type (tick each check with what
     was checked), internal notes, moving an application to "in review" or back to "waiting", and the status history.
   - Admins also approve (every check ticked; re-verification date, 12 months by default), reject, suspend, re-verify or
     reinstate, set the paid partnership and referral labels, download a business's record (an access request) and
     remove a listing for good (typed confirmation: the reference). Admins edit the accepted membership bodies; it starts
     EMPTY, and which bodies to accept is for the owner and a lawyer to decide.

   Verification is manual: staff check public registers. Only registers whose addresses already appear in the repo are
   linked; for the rest the checklist says what to look for, with a placeholder. Every call asks for a reason, and the
   database checks the role and writes the audit log.

   createDirectory(deps) returns { tabs, views, load, reset, actions, forms, onChange, clear }, wired in js/admin/console.js. */
import { day, esc, html, when } from "./util.js";

const chip = (text, kind, extra) => `<span class="chip ${kind || ""}" ${extra || ""}>${esc(text)}</span>`;
const link = (href, label) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
const safeUrl = (u) => (/^https:\/\/[^\s"<>']+$/.test(u || "") ? u : "");
const NOT_RUN = "The directory functions are not in the database yet. Run supabase/migrations/0026_directory.sql (after 0025) on the project.";

export const DIR_TYPES = { vet: "Vet practice or vet", trainer: "Dog trainer", behaviourist: "Behaviourist", groomer: "Groomer",
  walker: "Dog walker or pet sitter", boarding: "Boarding or day care", rescue: "Rescue or rehoming charity" };
export const DIR_STATUSES = { pending: "Waiting", in_review: "In review", approved: "Approved (listed)", rejected: "Rejected", suspended: "Suspended", lapsed: "Lapsed (not listed)" };
const NATIONS = { eng: "England", sco: "Scotland", wal: "Wales", ni: "Northern Ireland" };
const REGULATORS = { ccew: "Charity Commission for England and Wales", oscr: "OSCR (Scotland)", ccni: "Charity Commission for Northern Ireland", other: "Other or not given" };
const QUEUES = [["open", "Waiting and in review"], ["due", "Due for re-verification"], ["approved", "Approved"], ["rejected", "Rejected"], ["suspended", "Suspended"], ["lapsed", "Lapsed"], ["all", "All"]];

/* Registers linked from the checklist: only addresses that already appear in the repo (www/data/local-links.json,
   docs). Anything else is a placeholder in [brackets] for the owner to fill in. */
const REG = {
  rcvsPractice: ["https://findavet.rcvs.org.uk/find-a-vet-practice/", "RCVS Find a Vet (practices)"],
  council: ["https://www.gov.uk/find-local-council", "GOV.UK: find your local council"],
  councilSco: ["https://www.mygov.scot/find-your-local-council", "mygov.scot: find your local council"],
  ccew: ["https://register-of-charities.charitycommission.gov.uk/", "Charity Commission register (England and Wales)"],
  oscr: ["https://www.oscr.org.uk/search-charity-register/", "OSCR Scottish Charity Register"],
  ccni: ["https://www.charitycommissionni.org.uk/charity-search/", "Charity Commission for Northern Ireland register"]
};
const reg = (k) => link(REG[k][0], REG[k][1]);

/* The checklist: what each check means and how to do it. Same names as directory_required_checks() in 0026. */
export const DIR_CHECKS = {
  rcvs: { label: "RCVS registration", how: (a) => `Find the ${a.evidence.rcvs_kind === "vet" ? "vet" : "practice"} on the RCVS register and check that the name, town and number match what they sent.
      ${reg("rcvsPractice")}. ${a.evidence.rcvs_kind === "vet" ? "For an individual vet: <i>[link to the RCVS register of veterinary surgeons, for the owner to add]</i>." : ""}` },
  body_accepted: { label: "Body on the accepted list", how: (a) => (a.body_accepted
    ? "The body they named is on the accepted list below."
    : "<b>The body they named is not on the accepted list</b>, so this cannot be ticked and the application cannot be approved. Bodies are added only after the owner and a lawyer decide (docs/directory.md).") },
  membership: { label: "Membership confirmed", how: (a) => `Check the membership number on the body's own public register, or with the body. ${safeUrl(a.body_register) ? link(a.body_register, "The body's register") : "<i>[the body's register: add its address to the accepted list]</i>"}.` },
  insurance: { label: "Insurance confirmed", how: () => "Ask for a copy of the current insurance certificate. Check the business name, the insurer and the dates, and that it covers the work they do. Note what you saw; do not keep the copy here." },
  licence: { label: "Council licence", how: (a) => `Check the licence with the council that issued it (its public register of licences, where it has one): the number, the business name and address, the activity and the expiry date.
      ${reg("council")} · ${reg("councilSco")}. ${a.type === "boarding" ? "Boarding and day care need a licence in England (legal check needed for the other nations: docs/directory.md)." : "Mark <b>not needed</b> only when they do not need one (legal check needed: docs/directory.md)."}` },
  charity: { label: "Charity registration", how: (a) => `Find the charity on its regulator's register and check the number, the name and that it is not removed. ${a.evidence.regulator === "oscr" ? reg("oscr") : a.evidence.regulator === "ccni" ? reg("ccni") : reg("ccew")}.` },
  identity: { label: "Business and contact are real", how: () => "Check the business exists at the town given (its website, Companies House or the charity register) and that the contact person is connected to it. Reply from the shared support inbox to the contact email and wait for an answer." },
  not_breeder: { label: "Not a breeder or seller", how: () => "Check the website, social media and adverts: no breeding, no selling or rehoming for a fee as a business, no stud services. Breeders and puppy or kitten sellers are never listed." },
  methods: { label: "Reward-based methods", how: () => "Check the website and materials: no aversive tools or methods (for example shock, prong or choke collars, or punishment-based training). If in doubt, ask them and note the answer." }
};

const EVIDENCE = { rcvs_kind: "RCVS registration for", rcvs_number: "RCVS number", body_name: "Membership body", membership_number: "Membership number",
  insurer: "Insurer", licence_needed: "Needs a council licence", licence_council: "Licensing council", licence_number: "Licence number", licence_expiry: "Licence expires",
  charity_number: "Charity number", regulator: "Charity regulator" };
const evValue = (k, v) => (k === "rcvs_kind" ? (v === "vet" ? "An individual vet" : "A practice") : k === "licence_needed" ? (v ? "Yes" : "No (they say)") : k === "regulator" ? REGULATORS[v] || v : k === "licence_expiry" ? day(v) : v);
const DECLS = { accurate: "The details are accurate", not_breeder: "Not a breeder or seller", methods: "Reward-based methods only", insurance: "Has suitable insurance",
  notice: "Read the data-use notice", terms: "Accepts the directory terms" };

const plusMonths = (n, from = new Date()) => { const d = new Date(from); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 10); };
const done = (a, c) => { const s = ((a.checks || {})[c] || {}).state; return s === "done" || s === "not_needed"; };
export const allChecked = (a) => (a.required || []).every((c) => done(a, c));

export function createDirectory({ api, render, flash, msg, ask, download, role }) {
  const isAdmin = () => role() === "admin";
  const D = { items: null, status: "open", bodies: null, bodiesOpen: false };
  const errText = (r) => {
    const c = r.error && r.error.code;
    if (c === "not_set_up") return NOT_RUN;
    if (c === "not_allowed") return "That status change is not allowed from where the application is now. Reload the queue.";
    if (c === "confirm_required") return "Type the reference exactly to confirm.";
    return r.error.message;
  };
  const find = (id) => (D.items || []).find((a) => a.id === id);

  function checkHtml(a, c) {
    const def = DIR_CHECKS[c] || { label: c, how: () => "" }, s = (a.checks || {})[c], id = esc(a.id);
    const state = s ? (s.state === "not_needed" ? chip("Not needed", "good") : chip("Checked", "good")) : chip("Not checked", "warn");
    const by = s ? `<p class="small">${esc(s.by_email || "Staff")}, ${esc(when(s.at))}${s.note ? ": " + esc(s.note) : ""}</p>` : "";
    const optOut = c === "licence" && (a.type === "groomer" || a.type === "walker");
    const can = !["approved", "rejected"].includes(a.status) || isAdmin();
    const btns = can ? (s ? `<button class="btn ghost" data-act="d-check" data-id="${id}" data-check="${c}" data-state="open">Untick…</button>`
      : `<button class="btn ghost" data-act="d-check" data-id="${id}" data-check="${c}" data-state="done" ${c === "body_accepted" && !a.body_accepted ? "disabled" : ""}>Mark checked…</button>${optOut ? `<button class="btn ghost" data-act="d-check" data-id="${id}" data-check="${c}" data-state="not_needed">Not needed…</button>` : ""}`) : "";
    return `<li class="dcheck" data-check="${c}"><div class="row wrap"><b class="grow">${esc(def.label)}</b>${state}</div><p class="small">${def.how(a)}</p>${by}<div class="acts">${btns}</div></li>`;
  }

  function appHtml(a) {
    const id = esc(a.id), P = a.public || {}, ev = a.evidence || {}, dc = a.declarations || {};
    const due = a.reverify_by ? (Date.parse(a.reverify_by) - Date.now()) / 864e5 : null;
    const btn = (act, label, extra = "") => `<button class="btn ghost" data-act="${act}" data-id="${id}" ${extra}>${label}</button>`;
    const st = a.status, moves = [];
    if (st === "pending") moves.push(btn("d-status", "Start review…", 'data-status="in_review"'));
    if (st === "in_review" || st === "rejected") moves.push(btn("d-status", "Back to waiting…", 'data-status="pending"'));
    if (isAdmin()) {
      if (["pending", "in_review"].includes(st)) moves.push(`<button class="btn" data-act="d-approve" data-id="${id}" ${allChecked(a) ? "" : "aria-describedby=\"dneed-" + id + "\""}>Approve…</button>`, btn("d-status", "Reject…", 'data-status="rejected"'));
      if (["approved", "lapsed", "suspended"].includes(st)) moves.push(`<button class="btn" data-act="d-approve" data-id="${id}">${st === "suspended" ? "Reinstate…" : "Re-verify…"}</button>`);
      if (["approved", "lapsed"].includes(st)) moves.push(btn("d-status", "Suspend…", 'data-status="suspended"'));
      moves.push(btn("d-labels", "Labels…"), btn("d-export", "Download their record…"), `<button class="btn ghost danger" data-act="d-remove" data-id="${id}" data-ref="${esc(a.reference)}">Remove for good…</button>`);
    }
    const evRows = Object.keys(EVIDENCE).filter((k) => ev[k] !== undefined && ev[k] !== null && ev[k] !== "").map((k) => `<tr><th scope="row">${EVIDENCE[k]}</th><td>${esc(evValue(k, ev[k]))}</td></tr>`).join("");
    return `<article class="acard ditem ${a.open_concerns ? "priority" : ""}" data-app="${id}" data-ref="${esc(a.reference)}" aria-labelledby="dh-${id}">
      <header class="row wrap"><h3 id="dh-${id}" class="grow">${esc(a.business_name)}</h3>${chip(DIR_TYPES[a.type] || a.type)}${chip(DIR_STATUSES[st] || st, st === "approved" ? "good" : st === "lapsed" || st === "suspended" ? "warn" : "", "data-status")}${chip("Ref " + a.reference)}
        ${a.open_concerns ? chip(a.open_concerns + (a.open_concerns === 1 ? " open report" : " open reports"), "late") : ""}${a.paid ? chip("Paid partnership", "warn") : ""}${a.referral ? chip("Referral link", "warn") : ""}</header>
      <p class="small">Applied ${esc(when(a.submitted_at))}${a.verified_at ? ` · verified ${esc(day(a.verified_at))}${a.verified_by_email ? " by " + esc(a.verified_by_email) : ""}` : ""}${a.reverify_by ? ` · re-verify by <b ${due !== null && due < 30 ? 'class="late"' : ""}>${esc(day(a.reverify_by))}</b>` : ""}</p>
      ${a.open_concerns ? `<p class="small">Reports that quote this reference are in the Concerns tab.</p>` : ""}
      <details class="guide"><summary>What the public would see</summary><ul class="alist">
        <li>${esc(P.name || a.business_name)}, ${esc(a.town)} (${esc(NATIONS[a.nation] || a.nation)})</li>${a.description ? `<li>${esc(a.description)}</li>` : ""}
        <li>Areas: ${esc((a.areas || []).join(", "))}</li>${a.website ? `<li>Website: ${esc(a.website)}</li>` : ""}${a.public_phone ? `<li>Phone: ${esc(a.public_phone)}</li>` : ""}${a.public_email ? `<li>Email: ${esc(a.public_email)}</li>` : ""}</ul>
        <p class="small">Shown only while approved and before the re-verification date, with the checks ticked and the date they were checked.</p></details>
      <section><h4>Evidence they gave</h4><table class="atable"><caption class="sr">Evidence</caption><tbody>${evRows || `<tr><td>None</td></tr>`}</tbody></table>
        <p class="small">Declarations: ${Object.keys(DECLS).filter((k) => dc[k] === true).map((k) => esc(DECLS[k])).join(" · ") || "none"}. Terms ${esc(a.terms_version)}.</p>
        <details class="guide"><summary>The wording they agreed to</summary><p class="anote small">${esc(a.consent_wording)}</p></details></section>
      <section><h4>Contact (staff only)</h4><p class="small">${esc(a.contact_name)} · <b>${esc(a.contact_email)}</b>${a.contact_phone ? " · " + esc(a.contact_phone) : ""}. Reply from the shared support inbox, never a personal address.</p></section>
      <section><h4>Checklist</h4>${allChecked(a) ? "" : `<p class="small" id="dneed-${id}">Every check must be ticked (or marked not needed) before an admin can approve.</p>`}
        <ul class="alist dchecks">${(a.required || []).map((c) => checkHtml(a, c)).join("")}</ul></section>
      <div class="acts">${moves.join("")}</div>
      <section class="notes"><h4>Internal notes</h4>${(a.notes || []).length ? `<ul class="alist">${a.notes.map((n) => `<li>${esc(n.note)} <span class="small">${esc(n.author || "")}, ${esc(when(n.created_at))}</span></li>`).join("")}</ul>` : `<p class="small">None yet.</p>`}
        <form class="noteform row wrap" data-form="d-note" data-id="${id}"><label class="sr" for="dnote-${id}">Add an internal note</label>
          <textarea id="dnote-${id}" rows="2" maxlength="2000" placeholder="Internal note (never shown to the business or the public)"></textarea><button class="btn ghost" type="submit">Add note</button></form></section>
      <details class="guide"><summary>Status history</summary><ol class="alist dhistory">${(a.history || []).map((h) => `<li>${esc(h.from ? (DIR_STATUSES[h.from] || h.from) + " → " : "")}${esc(DIR_STATUSES[h.to] || h.to)}, ${esc(when(h.created_at))}${h.actor ? " by " + esc(h.actor) : ""}${h.role ? " (" + esc(h.role) + ")" : ""}${h.reason ? ": " + esc(h.reason) : ""}</li>`).join("")}</ol>
        <p class="small">Every action is also in the Audit log${isAdmin() ? " (filter by the reference)" : ""}.</p></details></article>`;
  }

  function bodiesHtml() {
    const list = D.bodies;
    return `<details class="card guide" id="dbodies" ${(list && !list.length) || D.bodiesOpen ? "open" : ""}><summary>Accepted membership bodies (trainers and behaviourists)</summary>
      <p class="small">This list starts <b>empty</b> on purpose. Which bodies to accept is for the owner and a lawyer to decide (docs/directory.md, legal review P49); until a body is added and active, no trainer or behaviourist can be approved. Adding a body is not an endorsement of it in the app, but the body's name is shown on approved listings.</p>
      ${list === null ? `<p class="loading" role="status">Loading…</p>` : list.length ? `<table class="atable" id="dbody-list"><caption class="sr">Accepted bodies</caption><thead><tr><th scope="col">Name</th><th scope="col">For</th><th scope="col">Register</th><th scope="col">Status</th>${isAdmin() ? `<th scope="col"><span class="sr">Actions</span></th>` : ""}</tr></thead><tbody>
        ${list.map((b) => `<tr><th scope="row">${esc(b.name)}${b.note ? `<br><span class="small">${esc(b.note)}</span>` : ""}</th><td>${esc((b.types || []).map((t) => DIR_TYPES[t] || t).join(", "))}</td><td>${safeUrl(b.register_url) ? link(b.register_url, "Register") : "Not given"}</td><td>${b.active ? "Accepted" : "Switched off"}</td>
          ${isAdmin() ? `<td><button class="linkbtn" data-act="d-body" data-id="${esc(b.id)}">Change…</button></td>` : ""}</tr>`).join("")}</tbody></table>` : `<p id="dbody-none">No bodies accepted yet.</p>`}
      ${isAdmin() ? `<div class="acts"><button class="btn ghost" data-act="d-body" data-id="">Add a body…</button></div>` : `<p class="small">Only admins change this list.</p>`}</details>`;
  }

  function vDirectory() {
    const list = D.items;
    return `<div class="row wrap"><h2 class="grow">Verified directory</h2><label for="d-status">Show</label><select class="sel short" id="d-status">${QUEUES.map(([v, l]) => `<option value="${v}" ${D.status === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <p class="small">${isAdmin() ? "Check each application against public registers, tick each check with what you saw, then approve, reject or suspend." : "Review applications: check each one against public registers and tick each check with what you saw. An admin approves, rejects or suspends."}
        Nothing is approved by itself. Approved listings show in Near you until their re-verification date (12 months by default), then lapse. Opening this list is recorded in the audit log. See docs/directory.md.</p>${msg()}
      ${bodiesHtml()}
      ${list === null ? `<p class="loading" role="status">Loading…</p>` : list.length ? `<div class="stack" id="dir-queue">${list.map(appHtml).join("")}</div>` : `<div class="card" id="dir-empty"><p>Nothing here.</p></div>`}`;
  }

  async function loadQueue() {
    D.items = null; render();
    const [q, b] = await Promise.all([api.rpc("admin_directory_queue", { p_status: D.status }), api.rpc("admin_directory_bodies", {})]);
    D.items = q.ok && Array.isArray(q.data) ? q.data : [];
    D.bodies = b.ok && Array.isArray(b.data) ? b.data : [];
    if (!q.ok) flash(errText(q), "bad"); else render();
  }
  const after = async (r, okMsg) => { if (!r.ok) return flash(errText(r), "bad"); await loadQueue(); flash(okMsg, "good"); };

  const STATUS_WORDS = {
    in_review: ["Start review", "You are checking this application. Moderators and admins can both do this."],
    pending: ["Back to waiting", "Puts it back in the queue (for example while you wait for an answer from the business)."],
    rejected: ["Reject", "It will not be listed. Say why: it is kept in the history, and you tell the business from the support inbox."],
    suspended: ["Suspend", "The listing disappears from Near you at once (for example after a serious report). It can be reinstated later."]
  };
  const actions = {
    "d-check": async (b) => {
      const a = find(b.dataset.id); if (!a) return;
      const c = b.dataset.check, st = b.dataset.state, label = (DIR_CHECKS[c] || {}).label || c;
      const r0 = await ask({ title: st === "open" ? "Untick: " + label : st === "not_needed" ? "Not needed: " + label : "Checked: " + label,
        intro: st === "open" ? "The check goes back to not done." : st === "not_needed" ? "Say why they do not need a licence. The legal position is still to be checked (docs/directory.md)." : "Say what you checked and where (for example the register and the date). It is kept with the check and in the audit log.",
        okLabel: "Save", reasonLabel: st === "open" ? "Reason" : "What you checked", reasonHint: "Required, at least 3 characters." });
      if (!r0) return;
      await after(await api.rpc("admin_directory_check", { p_id: a.id, p_check: c, p_state: st, p_reason: r0.reason }), "Saved.");
    },
    "d-status": async (b) => {
      const a = find(b.dataset.id); if (!a) return;
      const st = b.dataset.status, w = STATUS_WORDS[st];
      const r0 = await ask({ title: w[0], intro: w[1], okLabel: w[0], danger: st === "rejected" || st === "suspended" });
      if (!r0) return;
      await after(await api.rpc("admin_directory_decide", { p_id: a.id, p_status: st, p_reason: r0.reason, p_reverify: null }), "Saved: " + DIR_STATUSES[st].toLowerCase() + ".");
    },
    "d-approve": async (b) => {
      const a = find(b.dataset.id); if (!a) return;
      if (!allChecked(a)) return flash("Every check on the list must be ticked (or marked not needed) before approving.", "bad");
      const today = new Date().toISOString().slice(0, 10);
      const r0 = await ask({ title: a.status === "suspended" ? "Reinstate" : a.status === "pending" || a.status === "in_review" ? "Approve" : "Re-verify",
        intro: html`<b>${a.business_name}</b> will show in Near you, marked as verified today with the checks ticked. Only approve when every check was done against a public register or a document you saw.`,
        okLabel: "Approve", fields: [{ id: "reverify", label: "Re-verify by", type: "date", value: plusMonths(12), min: today, max: plusMonths(24), hint: "12 months by default, at most 24. The listing lapses after this date until it is checked again." }] });
      if (!r0) return;
      await after(await api.rpc("admin_directory_decide", { p_id: a.id, p_status: "approved", p_reason: r0.reason, p_reverify: r0.values.reverify || null }), "Approved. It shows in Near you.");
    },
    "d-labels": async (b) => {
      const a = find(b.dataset.id); if (!a) return;
      const yn = [["false", "No"], ["true", "Yes"]];
      const r0 = await ask({ title: "Labels", intro: "Shown on the listing exactly like partners: a paid partnership (they pay us) or a referral link (we may earn). They never change the order or whether a business is listed.",
        okLabel: "Save", fields: [{ id: "paid", label: "Paid partnership", type: "select", value: String(!!a.paid), options: yn }, { id: "referral", label: "Referral link", type: "select", value: String(!!a.referral), options: yn }] });
      if (!r0) return;
      const r = await api.rpc("admin_directory_labels", { p_id: a.id, p_paid: r0.values.paid === "true", p_referral: r0.values.referral === "true", p_reason: r0.reason });
      await after(r, "Labels saved.");
    },
    "d-export": async (b) => {
      const a = find(b.dataset.id); if (!a) return;
      const r0 = await ask({ title: "Download their record", intro: "For an access request from the business: everything we hold about the application, its checks, history and notes. Recorded in the audit log.", okLabel: "Download" });
      if (!r0) return;
      const r = await api.rpc("admin_directory_export", { p_id: a.id, p_reason: r0.reason });
      if (!r.ok) return flash(errText(r), "bad");
      download("directory-" + a.reference + ".json", JSON.stringify(r.data, null, 2), "application/json");
      flash("Downloaded. Send it to the business from the support inbox, then delete your copy.", "good");
    },
    "d-remove": async (b) => {
      const a = find(b.dataset.id); if (!a) return;
      const r0 = await ask({ title: "Remove for good", intro: html`Deletes <b>${a.business_name}</b>'s application or listing, its checks, notes and history. It cannot be undone. The audit log keeps the reference only.`,
        okLabel: "Remove", danger: true, confirmWord: a.reference, confirmLabel: html`Type the reference <b>${a.reference}</b> to confirm`, confirmMatch: (v) => v.toUpperCase() === a.reference });
      if (!r0) return;
      await after(await api.rpc("admin_directory_remove", { p_id: a.id, p_reason: r0.reason, p_confirm: r0.confirm }), "Removed.");
    },
    "d-body": async (b) => {
      const cur = (D.bodies || []).find((x) => x.id === b.dataset.id) || null;
      D.bodiesOpen = true;   /* the list stays open after saving */
      const types = cur ? (cur.types || []).slice().sort().join(",") : "behaviourist,trainer";
      const r0 = await ask({ title: cur ? "Change a body" : "Add a body", intro: "Only add a body the owner and a lawyer have agreed to accept (docs/directory.md). Switch a body off rather than deleting it.",
        okLabel: "Save", fields: [{ id: "name", label: "Name, exactly as applicants write it", value: cur ? cur.name : "" },
          { id: "types", label: "Accepted for", type: "select", value: types, options: [["behaviourist,trainer", "Trainers and behaviourists"], ["trainer", "Trainers only"], ["behaviourist", "Behaviourists only"]] },
          { id: "url", label: "Its public register (https address, optional)", type: "url", value: cur ? cur.register_url || "" : "" },
          { id: "note", label: "Note (optional)", type: "textarea", value: cur ? cur.note || "" : "" },
          { id: "active", label: "Status", type: "select", value: String(cur ? cur.active : true), options: [["true", "Accepted"], ["false", "Switched off"]] }] });
      if (!r0) return;
      const v = r0.values;
      const r = await api.rpc("admin_directory_body_save", { p_id: cur ? cur.id : null, p_name: v.name, p_types: v.types.split(","), p_register_url: v.url || null, p_note: v.note || null, p_active: v.active === "true", p_reason: r0.reason });
      await after(r, "Saved.");
    }
  };
  const forms = {
    "d-note": async (f) => {
      const text = (f.querySelector("textarea") || {}).value || "";
      if (text.trim().length < 3) return flash("Write a note of at least 3 characters.", "bad");
      await after(await api.rpc("admin_directory_note", { p_id: f.dataset.id, p_note: text.trim() }), "Note added.");
    }
  };
  function onChange(el) {
    if (el.id === "d-status") { D.status = el.value; loadQueue(); return true; }
    return false;
  }
  const tabs = [["directory", "Directory", "moderator", "directory", "partners"]];
  const views = { directory: vDirectory };
  const load = () => loadQueue();
  function reset(tab) { if (tab === "directory") { D.items = null; D.bodies = null; } }
  /* On sign-out: nothing about any business stays in memory. */
  function clear() { D.items = null; D.bodies = null; }
  return { D, tabs, views, load, reset, actions, forms, onChange, clear };
}
