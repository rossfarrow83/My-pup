/* The admin console's Partner tools tab (admins; flags.partners2): the partner portal, second version
   (docs/partners2.md; supabase/migrations/0034_partners2.sql). Wording is English only.

   - Logos waiting: each organisation's uploaded logo (a PNG the portal made, 32 to 1,024 px, up to 100 KB) with the
     organisation's name, type, check status and website, to approve or reject with a note the organisation sees. Nothing
     is shown on any certificate until a logo is approved.
   - Breeders: partners2 is open to licensed breeders only. Record that you checked the licence number against the
     council's public register (or clear it: their branding and webhook switch off at once).
   - Connections: each organisation's webhook host, whether it is on, failures in a row, deliveries waiting and failed
     in the last 7 days. Never the secret, never a delivery's body.

   Every decision needs a reason, which goes in the audit log. createPartners2(deps) returns
   { tabs, views, load, reset, actions, forms, onChange, clear }, wired in js/admin/console.js. */
import { esc, html, when } from "./util.js";

const NOT_RUN = "The partner tools functions are not in the database yet. Run supabase/migrations/0034_partners2.sql on the project.";
const TYPES = { rescue: "Rescue or rehoming centre", breeder: "Breeder", club: "Breed club", council: "Council" };
const OFF = { too_many_failures: "Off: too many failed deliveries", by_owner: "Off: turned off by the organisation", by_admin: "Off: turned off when the licence check was cleared" };
const chip = (text, kind) => `<span class="chip ${kind || ""}">${esc(text)}</span>`;
const safeUrl = (u) => (/^https:\/\/[^\s"<>']+$/.test(u || "") ? u : "");
const LOGO_RX = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

export function createPartners2({ api, render, flash, msg, ask }) {
  const M = { data: null };
  const errText = (r) => {
    const c = r.error && r.error.code;
    if (c === "not_set_up" || /function .* does not exist/.test((r.error && r.error.message) || "")) return NOT_RUN;
    if (c === "note_required") return "Write a note for the organisation (at least 3 characters): it tells them why the logo was not approved.";
    if (c === "not_found") return "That has already changed. Reload the tab.";
    return r.error.message;
  };
  async function loadAll() {
    M.data = null; render();
    const r = await api.rpc("admin_partners2_overview", {});
    M.data = r.ok && r.data ? r.data : { logos: [], breeders: [], webhooks: [] };
    if (!r.ok) flash(errText(r), "bad"); else render();
  }
  const after = async (r, okMsg) => { if (!r.ok) return flash(errText(r), "bad"); await loadAll(); flash(okMsg, "good"); };
  const org = (o) => `<b>${esc(o.org)}</b> ${chip(TYPES[o.type] || o.type || "")} ${o.verification ? chip(o.verification === "verified" ? "Verified" : o.verification, o.verification === "verified" ? "good" : "warn") : ""}`;

  function logoHtml(l) {
    const web = safeUrl(l.website);
    return `<article class="acard" data-logo="${esc(l.id)}" aria-labelledby="p2l-${esc(l.id)}"><div class="row wrap">
        ${LOGO_RX.test(l.data || "") ? `<img src="${esc(l.data)}" alt="Uploaded logo of ${esc(l.org)}" width="96" height="96" class="p2logo-big">` : ""}
        <div class="grow"><h3 id="p2l-${esc(l.id)}">${esc(l.org)}</h3><p>${org(l)}</p>
          <p class="small">${esc(l.width)} × ${esc(l.height)} px, ${esc(Math.round((l.bytes || 0) / 1024))} KB, sent ${esc(when(l.created_at))}${web ? ` · <a href="${esc(web)}" rel="noopener noreferrer" target="_blank">their website</a>` : ""}</p></div></div>
      <p class="small">Approve only a logo that plainly belongs to this organisation (compare it with their website), with nothing offensive, misleading or that looks like Pawprentice's own mark.</p>
      <div class="acts"><button class="btn" data-act="p2-approve" data-id="${esc(l.id)}">Approve</button><button class="btn ghost" data-act="p2-reject" data-id="${esc(l.id)}">Reject</button></div></article>`;
  }
  function view() {
    const d = M.data;
    if (!d) return `<h2>Partner tools</h2><p class="loading" role="status">Loading…</p>`;
    return `<div class="row wrap"><h2 class="grow">Partner tools</h2><button class="btn ghost" data-act="p2-reload">Reload</button></div>
      <p class="small">The partner portal's second version: logos on certificates, the breeder licence check, and organisations' connections to their own systems. Procedures: docs/partners2.md.</p>${msg()}
      <section aria-labelledby="p2-logos-h"><h3 id="p2-logos-h">Logos waiting (${d.logos.length})</h3>
        ${d.logos.length ? `<div class="stack" id="p2-logos">${d.logos.map(logoHtml).join("")}</div>` : `<p>No logos waiting.</p>`}</section>
      <section aria-labelledby="p2-breeders-h"><h3 id="p2-breeders-h">Breeders</h3>
        <p class="small">Partner tools are open to licensed breeders only. Before recording a check, look the licence number up on the issuing council's public register and make sure the name and address match. Pawprentice does not list, rate or recommend breeders; this check only opens the tools.</p>
        ${d.breeders.length ? `<table class="atable" id="p2-breeders"><thead><tr><th scope="col">Organisation</th><th scope="col">Area</th><th scope="col">Licence number given</th><th scope="col">Status</th><th scope="col">Licence check</th><th scope="col"><span class="sr">Actions</span></th></tr></thead>
          <tbody>${d.breeders.map((b) => `<tr><td><b>${esc(b.org)}</b>${safeUrl(b.website) ? ` <a class="small" href="${esc(safeUrl(b.website))}" rel="noopener noreferrer" target="_blank">website</a>` : ""}</td><td>${esc(b.area || "")}</td><td>${esc(b.reg_number || "None given")}</td><td>${esc(b.verification || "")}</td>
            <td>${b.licence_checked_at ? `Checked ${esc(when(b.licence_checked_at))}${b.licence_note ? `<span class="small block">${esc(b.licence_note)}</span>` : ""}` : chip("Not checked", "warn")}</td>
            <td>${b.licence_checked_at ? `<button class="btn ghost" data-act="p2-unlicence" data-id="${esc(b.org_id)}">Clear the check</button>` : `<button class="btn ghost" data-act="p2-licence" data-id="${esc(b.org_id)}">Record a licence check</button>`}</td></tr>`).join("")}</tbody></table>` : `<p>No breeders have signed up.</p>`}</section>
      <section aria-labelledby="p2-hooks-h"><h3 id="p2-hooks-h">Connections</h3>
        <p class="small">Each organisation's webhook. The sender (owner setup, docs/partners2.md) signs and sends these; 10 failed deliveries in a row turn one off.</p>
        ${d.webhooks.length ? `<table class="atable" id="p2-hooks"><thead><tr><th scope="col">Organisation</th><th scope="col">Host</th><th scope="col">Status</th><th scope="col">Failures in a row</th><th scope="col">Waiting</th><th scope="col">Failed (7 days)</th></tr></thead>
          <tbody>${d.webhooks.map((w) => `<tr><td>${esc(w.org)}</td><td><code>${esc(w.host || "")}</code></td><td>${w.active ? chip("On", "good") : chip(OFF[w.disabled_reason] || "Off", "warn")}</td><td>${esc(w.failures)}</td><td>${esc(w.pending)}</td><td>${esc(w.failed_7d)}</td></tr>`).join("")}</tbody></table>` : `<p>No connections set up.</p>`}</section>`;
  }
  const find = (list, key, id) => ((M.data && M.data[list]) || []).find((x) => x[key] === id);
  const actions = {
    "p2-reload": () => loadAll(),
    "p2-approve": async (b) => {
      const l = find("logos", "id", b.dataset.id); if (!l) return;
      const r0 = await ask({ title: "Approve this logo", intro: html`It replaces any logo <b>${l.org}</b> had, and shows next to their name on the certificates of people who chose to show them.`, okLabel: "Approve" });
      if (!r0) return;
      await after(await api.rpc("admin_partners2_logo", { p_logo: l.id, p_decision: "approve", p_reason: r0.reason, p_note: null }), "Approved. It is in use now.");
    },
    "p2-reject": async (b) => {
      const l = find("logos", "id", b.dataset.id); if (!l) return;
      const r0 = await ask({ title: "Reject this logo", intro: html`<b>${l.org}</b> sees your note in their portal. Their name still shows without a logo.`, okLabel: "Reject", danger: true,
        fields: [{ id: "note", label: "Note for the organisation", hint: "For example: please upload your logo on a plain background.", type: "textarea" }] });
      if (!r0) return;
      await after(await api.rpc("admin_partners2_logo", { p_logo: l.id, p_decision: "reject", p_reason: r0.reason, p_note: r0.values.note }), "Rejected. The organisation can see your note.");
    },
    "p2-licence": async (b) => {
      const o = find("breeders", "org_id", b.dataset.id); if (!o) return;
      const r0 = await ask({ title: "Record a licence check", intro: html`Opens the partner tools to <b>${o.org}</b>. Only record this after you have found their licence on the council's public register.`, okLabel: "Record the check",
        fields: [{ id: "note", label: "What you checked", hint: "The council and licence number, for example: York, LIC-2026-77. Kept with the check.", type: "text" }] });
      if (!r0) return;
      await after(await api.rpc("admin_partners2_licence", { p_org: o.org_id, p_checked: true, p_reason: r0.reason, p_note: r0.values.note || null }), "Licence check recorded.");
    },
    "p2-unlicence": async (b) => {
      const o = find("breeders", "org_id", b.dataset.id); if (!o) return;
      const r0 = await ask({ title: "Clear the licence check", intro: html`<b>${o.org}</b> loses the partner tools at once: their name comes off certificates and their connection is turned off.`, okLabel: "Clear the check", danger: true });
      if (!r0) return;
      await after(await api.rpc("admin_partners2_licence", { p_org: o.org_id, p_checked: false, p_reason: r0.reason, p_note: null }), "Licence check cleared.");
    }
  };
  const tabs = [["partners2", "Partner tools", "admin", "partners2", "people"]];
  const views = { partners2: view };
  const load = () => loadAll();
  function reset(tab) { if (tab === "partners2") M.data = null; }
  function clear() { M.data = null; }
  return { M, tabs, views, load, reset, actions, forms: {}, onChange: () => false, clear };
}
