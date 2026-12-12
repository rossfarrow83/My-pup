/* The admin console's Councils & examiners tab (admins; flags.councilPortal): the council and examiner portal
   (docs/council-portal.md; supabase/migrations/0035_council.sql). Fetched only with the flag on (js/admin/console.js).
   Wording is English only.

   - Organisations: councils (and other public bodies) and examiner organisations. Set one up (it starts pending, with
     a one-time owner link for the person the organisation named), make a new owner link, and verify, reject or put
     one back to pending. Verifying a council that signed up itself in the partner portal moves it to the council
     portal (aggregate totals only); the database refuses that if it already invited people one by one.
   - Examiner list: which verified examiner organisations learners can choose, per place whose rules mention an
     official test. Empty until an admin lists one; list only organisations you have checked are recognised for that
     test (docs/council-portal.md, owner steps).
   - Audit log: admin decisions and the organisations' own actions (links made, totals downloaded, hand-offs received,
     their status, withdrawals). Never a learner's name or email address.

   Every change needs a reason, which goes in the audit log. createCouncil(deps) returns
   { M, view, load, reset, actions, forms, onChange, clear }. */
import { esc, when } from "./util.js";

const NOT_RUN = "The council and examiner functions are not in the database yet. Run supabase/migrations/0035_council.sql on the project.";
const KINDS = { council: "Council or public body", examiner: "Examiner organisation" };
const PLACE_NAMES = { "de-ni": "Lower Saxony", "de-hb": "Bremen", "de-nw": "North Rhine-Westphalia", "de-be": "Berlin" };
const VERIF = { pending: ["Pending", "warn"], verified: ["Verified", "good"], rejected: ["Rejected", "warn"] };
const chip = (text, kind) => `<span class="chip ${kind || ""}">${esc(text)}</span>`;
const safeUrl = (u) => (/^https:\/\/[^\s"<>']+$/.test(u || "") ? u : "");
const shown = (n) => (n == null ? "fewer than 5" : String(n));

export function createCouncil({ api, render, flash, msg, ask }) {
  const M = { data: null, made: null };
  const errText = (r) => {
    const c = r.error && r.error.code, m = (r.error && r.error.message) || "";
    if (c === "not_set_up" || /function .* does not exist/.test(m)) return NOT_RUN;
    const known = {
      note_required: "Write a note for the organisation (at least 3 characters): it tells them why it was not verified.",
      has_individual_invites: "This council has invited people one by one in the partner portal, so it cannot move to the council portal (aggregate totals only). Leave it where it is, or set up a new council organisation.",
      invalid_input: "Check what you typed: a name and an area of 2 characters or more, a website starting with https://.",
      not_found: "That has already changed. Reload the tab."
    };
    return known[c] || m || "That did not work.";
  };
  async function loadAll() {
    M.data = null; render();
    const r = await api.rpc("admin_council_overview", {});
    M.data = r.ok && r.data ? r.data : { places: [], retention_days: null, orgs: [], audit: [] };
    if (!r.ok) flash(errText(r), "bad"); else render();
  }
  const after = async (r, okMsg) => { if (!r.ok) { flash(errText(r), "bad"); return false; } await loadAll(); flash(okMsg, "good"); return true; };
  const ownerLink = (code) => new URL("../partners/", location.href).href + "#join=" + encodeURIComponent(code);
  const orgById = (id) => ((M.data && M.data.orgs) || []).find((o) => o.org_id === id);
  const orgName = (id) => { const o = orgById(id); return o ? o.name : "(deleted organisation)"; };

  function orgRow(o) {
    const v = VERIF[o.verification] || [o.verification, ""];
    const web = safeUrl(o.website);
    const what = o.type === "examiner" ? `Listed for: ${o.places.length ? o.places.map((p) => esc(PLACE_NAMES[p] || p)).join(", ") : "none"}<span class="small block">Hand-offs now: ${esc(shown(o.handoffs))}</span>`
      : o.enabled ? `Linked people: ${esc(shown(o.links))}` : `Not in the council portal${o.invites ? `<span class="small block">Has ${esc(o.invites)} one-by-one invites</span>` : ""}`;
    return `<tr data-org="${esc(o.org_id)}"><th scope="row">${esc(o.name)}${web ? ` <a class="small" href="${esc(web)}" rel="noopener noreferrer" target="_blank">website</a>` : ""}<span class="small block">${esc(o.area || "")}</span></th>
      <td>${esc(KINDS[o.type] || o.type)}</td><td>${chip(v[0], v[1])}${o.verification_note ? `<span class="small block">${esc(o.verification_note)}</span>` : ""}</td>
      <td>${esc(o.staff)}</td><td>${what}</td>
      <td><div class="acts">${o.verification !== "verified" ? `<button class="btn ghost" data-act="cx-verify" data-id="${esc(o.org_id)}">Verify</button>` : ""}
        ${o.verification !== "rejected" ? `<button class="btn ghost" data-act="cx-reject" data-id="${esc(o.org_id)}">Reject</button>` : ""}
        ${o.verification !== "pending" ? `<button class="btn ghost" data-act="cx-pending" data-id="${esc(o.org_id)}">Back to pending</button>` : ""}
        <button class="btn ghost" data-act="cx-owner" data-id="${esc(o.org_id)}">New owner link</button></div></td></tr>`;
  }
  function placeHtml(place) {
    const d = M.data, ex = d.orgs.filter((o) => o.type === "examiner"), listed = ex.filter((o) => o.places.includes(place));
    const can = ex.filter((o) => o.verification === "verified" && !o.places.includes(place));
    return `<div class="acard" id="cx-place-${esc(place)}"><h4>${esc(PLACE_NAMES[place] || place)}</h4>
      ${listed.length ? `<ul class="plain">${listed.map((o) => `<li class="row wrap"><span class="grow">${esc(o.name)}</span><button class="btn ghost" data-act="cx-unlist" data-id="${esc(o.org_id)}" data-place="${esc(place)}">Remove from ${esc(PLACE_NAMES[place] || place)}</button></li>`).join("")}</ul>` : `<p class="small">No examiner organisations listed. Learners there see that none is listed yet.</p>`}
      ${can.length ? `<div class="row wrap"><label for="cx-add-${esc(place)}">Add a verified examiner organisation</label><select class="sel" id="cx-add-${esc(place)}">${can.map((o) => `<option value="${esc(o.org_id)}">${esc(o.name)}</option>`).join("")}</select>
        <button class="btn ghost" data-act="cx-list" data-place="${esc(place)}">Add to the list</button></div>` : ""}</div>`;
  }
  function auditRow(a) {
    const action = String(a.action || "").replace(/_/g, " ");
    const detail = a.detail && typeof a.detail === "object" ? Object.entries(a.detail).filter(([k]) => ["place", "fields", "status", "decision", "kind", "listed", "rows"].includes(k)).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`).join("; ") : "";
    return `<tr><td>${esc(when(a.at))}</td><td>${esc(orgName(a.org_id))}</td><td>${esc(action)}${detail ? `<span class="small block">${esc(detail)}</span>` : ""}</td>
      <td>${a.source === "admin" ? esc(a.who || "admin") : "The organisation"}</td><td>${esc(a.reason || "")}</td></tr>`;
  }
  function view() {
    const d = M.data;
    if (!d) return `<h2>Councils &amp; examiners</h2><p class="loading" role="status">Loading…</p>`;
    const made = M.made;
    return `<div class="row wrap"><h2 class="grow">Councils &amp; examiners</h2><button class="btn" data-act="cx-create">Set up an organisation</button><button class="btn ghost" data-act="cx-reload">Reload</button></div>
      <p class="small">Councils see only area totals of people who chose to link to them, with every count under 5 shown as "fewer than 5". Examiner organisations see only the hand-offs addressed to them, with the fields each person chose, until the person withdraws or the hand-off expires after ${esc(d.retention_days == null ? "?" : d.retention_days)} days (a placeholder until the legal review, P126). Procedures: docs/council-portal.md.</p>
      ${msg()}
      ${made ? `<div class="card" id="cx-made" role="status"><h3>Owner link for ${esc(made.name)}</h3><p>Send this link only to the person the organisation named as its owner, through a contact you have checked. It works once, for 7 days, and nobody can see it again here.</p>
        <label for="cx-made-link">Owner link</label><input type="text" id="cx-made-link" readonly value="${esc(made.link)}"><div class="acts"><button class="btn ghost" data-act="cx-made-done">Done</button></div></div>` : ""}
      <section aria-labelledby="cx-orgs-h"><h3 id="cx-orgs-h">Organisations (${d.orgs.length})</h3>
        ${d.orgs.length ? `<table class="atable" id="cx-orgs"><thead><tr><th scope="col">Organisation</th><th scope="col">Kind</th><th scope="col">Check</th><th scope="col">Staff</th><th scope="col">Use</th><th scope="col"><span class="sr">Actions</span></th></tr></thead>
          <tbody>${d.orgs.map(orgRow).join("")}</tbody></table>` : `<p>No council or examiner organisations yet.</p>`}</section>
      <section aria-labelledby="cx-ex-h"><h3 id="cx-ex-h">Examiner list by place</h3>
        <p class="small">The places whose rules in Where you live mention an official knowledge test. List an examiner organisation only after you have checked with the responsible authority that it is recognised to hold that test there. Trial Run does not rate or recommend examiners.</p>
        <div class="stack" id="cx-places">${d.places.map(placeHtml).join("")}</div></section>
      <section aria-labelledby="cx-audit-h"><h3 id="cx-audit-h">Audit log</h3>
        ${d.audit.length ? `<table class="atable" id="cx-audit"><thead><tr><th scope="col">When</th><th scope="col">Organisation</th><th scope="col">What</th><th scope="col">Who</th><th scope="col">Reason</th></tr></thead>
          <tbody>${d.audit.slice(0, 100).map(auditRow).join("")}</tbody></table>` : `<p>Nothing yet.</p>`}</section>`;
  }

  const decide = (decision) => async (b) => {
    const o = orgById(b.dataset.id); if (!o) return;
    const texts = {
      verified: ["Verify this organisation", `Opens the ${o.type === "examiner" ? "examiner" : "council"} tools to <b>${esc(o.name)}</b>. Verify only after checking it is who it says it is (for a council, a contact on its official website; for an examiner, the authority that recognises it).`, "Verify"],
      rejected: ["Reject this organisation", `<b>${esc(o.name)}</b> sees your note in its portal, and its tools stay closed.`, "Reject"],
      pending: ["Back to pending", `Closes the tools to <b>${esc(o.name)}</b> until it is verified again.`, "Back to pending"]
    }[decision];
    const r0 = await ask({ title: texts[0], intro: texts[1], okLabel: texts[2], danger: decision !== "verified",
      fields: decision === "rejected" ? [{ id: "note", label: "Note for the organisation", hint: "Why it was not verified. The organisation sees this.", type: "textarea" }] : [] });
    if (!r0) return;
    await after(await api.rpc("admin_council_verify", { p_org: o.org_id, p_decision: decision, p_reason: r0.reason, p_note: (r0.values && r0.values.note) || null }), "Saved.");
  };
  const actions = {
    "cx-reload": () => loadAll(),
    "cx-made-done": () => { M.made = null; render(); },
    "cx-create": async () => {
      const r0 = await ask({ title: "Set up an organisation", intro: "It starts pending. You get a one-time owner link to send to the person the organisation named.", okLabel: "Set up",
        fields: [{ id: "kind", label: "Kind", type: "select", value: "council", options: Object.entries(KINDS) },
          { id: "name", label: "Name", hint: "Its official name, as on its own website.", type: "text" },
          { id: "area", label: "Area", hint: "For a council, the area it covers; for an examiner, where it works.", type: "text" },
          { id: "website", label: "Website (optional)", hint: "Starting with https://", type: "url" }] });
      if (!r0) return;
      const v = r0.values;
      const r = await api.rpc("admin_council_create_org", { p_kind: v.kind, p_name: (v.name || "").trim(), p_area: (v.area || "").trim(), p_website: (v.website || "").trim() || null, p_reason: r0.reason });
      if (!r.ok) return flash(errText(r), "bad");
      M.made = { name: (v.name || "").trim(), link: ownerLink(r.data.owner_code) };
      await loadAll();
      const i = document.getElementById("cx-made-link"); if (i) i.focus();
    },
    "cx-owner": async (b) => {
      const o = orgById(b.dataset.id); if (!o) return;
      const r0 = await ask({ title: "New owner link", intro: `A one-time link that makes its holder an owner of <b>${esc(o.name)}</b>. Send it only to someone the organisation named, through a contact you have checked.`, okLabel: "Make the link" });
      if (!r0) return;
      const r = await api.rpc("admin_council_owner_link", { p_org: o.org_id, p_reason: r0.reason });
      if (!r.ok) return flash(errText(r), "bad");
      M.made = { name: o.name, link: ownerLink(r.data) };
      render(); const i = document.getElementById("cx-made-link"); if (i) i.focus();
    },
    "cx-verify": decide("verified"),
    "cx-reject": decide("rejected"),
    "cx-pending": decide("pending"),
    "cx-list": async (b) => {
      const place = b.dataset.place, sel = document.getElementById("cx-add-" + place), o = sel && orgById(sel.value); if (!o) return;
      const r0 = await ask({ title: "Add to the examiner list", intro: `Learners who pass in ${esc(PLACE_NAMES[place] || place)} can then choose <b>${esc(o.name)}</b> and send it the details they pick. Add it only if you have checked it is recognised for the official test there.`, okLabel: "Add" });
      if (!r0) return;
      await after(await api.rpc("admin_examiner_listing", { p_org: o.org_id, p_place: place, p_listed: true, p_reason: r0.reason }), "Added to the list.");
    },
    "cx-unlist": async (b) => {
      const o = orgById(b.dataset.id), place = b.dataset.place; if (!o) return;
      const r0 = await ask({ title: "Remove from the examiner list", intro: `Learners can no longer choose <b>${esc(o.name)}</b> in ${esc(PLACE_NAMES[place] || place)}. Hand-offs already sent stay until they expire or the person withdraws.`, okLabel: "Remove", danger: true });
      if (!r0) return;
      await after(await api.rpc("admin_examiner_listing", { p_org: o.org_id, p_place: place, p_listed: false, p_reason: r0.reason }), "Removed from the list.");
    }
  };
  const load = () => loadAll();
  function reset(tab) { if (tab === "council") { M.data = null; M.made = null; } }
  function clear() { M.data = null; M.made = null; }
  return { M, view, load, reset, actions, forms: {}, onChange: () => false, clear };
}
