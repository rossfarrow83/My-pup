/* The admin console's Meet-ups tab (moderators; flags.meetups): meet-ups, second version (docs/meetups.md;
   supabase/migrations/0030_meetups2.sql). Wording is English only.

   - Queues: waiting for approval (a new organiser's first meet-up; oldest first, with the response target), reported
     (open reports, oldest report first, with the response target), recently cancelled (30 days) and upcoming.
   - Each meet-up: what, when, the kind of public place, the venue and town (with a map search link: words only, never a
     position), how many are going and waiting, open reports and their reasons, "Did everything go OK?" answers, word
     filter hits, and the organiser: first name, account age, the organiser step, sanctions. Never attendees' names.
   - Actions, each with a reason that goes in the audit log: approve, reject, cancel (everyone going is told in the app),
     hide or show again, and warn or suspend the organiser (0005's admin_sanction_user, as in Reports).

   createMeetups(deps) returns { tabs, views, load, reset, actions, forms, onChange, clear }, wired in js/admin/console.js. */
import { PRIORITY_REASONS, SLA_HOURS, esc, sla, when } from "./util.js";

const chip = (text, kind, extra) => `<span class="chip ${kind || ""}" ${extra || ""}>${esc(text)}</span>`;
const NOT_RUN = "The meet-up moderation functions are not in the database yet. Run supabase/migrations/0030_meetups2.sql on the project.";
const VIEWS = [["pending", "Waiting for approval"], ["reported", "Reported"], ["cancelled", "Recently cancelled"], ["upcoming", "Upcoming"]];
const VENUES = { cafe: "Café", community_hall: "Community hall", park_entrance: "Park entrance", library: "Library" };
const FORMATS = { before: "Before your puppy (no dogs)", walk: "Puppy walk and play" };
const REASONS = { unsafe: "Felt unsafe", home_address: "Home address", contact_details: "Contact details", under_18: "Someone under 18", harassment: "Harassment",
  dog_welfare: "Dog welfare", spam: "Selling or spam", other: "Something else" };
const mapLink = (m) => "https://www.openstreetmap.org/search?query=" + encodeURIComponent([m.venue, m.town || m.area].filter(Boolean).join(", "));

export function createMeetups({ api, render, flash, msg, ask }) {
  const M = { items: null, view: "pending" };
  const errText = (r) => {
    const c = r.error && r.error.code;
    if (c === "not_set_up") return NOT_RUN;
    if (c === "already_closed") return "That meet-up has already been dealt with (approved, rejected or cancelled). Reload the queue.";
    return r.error.message;
  };
  const find = (id) => (M.items || []).find((m) => m.id === id);
  async function loadQueue() {
    M.items = null; render();
    const r = await api.rpc("admin_meetup_queue", { p_view: M.view });
    M.items = r.ok && Array.isArray(r.data) ? r.data : [];
    if (!r.ok) flash(errText(r), "bad"); else render();
  }
  const after = async (r, okMsg) => { if (!r.ok) return flash(errText(r), "bad"); await loadQueue(); flash(okMsg, "good"); };

  function organiserHtml(o) {
    if (!o) return `<p class="small">Nobody (the account was deleted).</p>`;
    const s = (o.sanctions || []).map((x) => `<li>${chip(x.kind)} ${esc(x.reason)} <span class="small">${esc(when(x.starts_at))}${x.lifted_at ? " · lifted" : ""}</span></li>`).join("");
    return `<p><b class="pname">${esc(o.first_name || "(no first name)")}</b> ${o.deleted ? chip("account deleted", "warn") : ""}${o.suspended ? chip("suspended from meet-ups", "warn") : ""}</p>
      <ul class="alist small">
        <li>Account ${o.account_days == null ? "?" : esc(o.account_days)} day(s) old</li>
        <li>${o.verified_at ? `Organiser step done ${esc(when(o.verified_at))}, ${esc(o.road_stops == null ? "?" : o.road_stops)} Road stop(s) in a row (as the app counted)` : "Organiser step not done"}</li>
        <li>${o.first_approved_at ? `First approved ${esc(when(o.first_approved_at))}` : "No meet-up approved yet (a new organiser)"}</li>
        <li>${esc(o.meetups_organised || 0)} meet-up(s) set up, ${esc(o.cancelled_30_days || 0)} cancelled by them in 30 days</li>
        <li>${esc(o.reports_about || 0)} report(s) about them in all, ${esc(o.open_reports_about || 0)} open</li></ul>
      ${s ? `<ul class="alist">${s}</ul>` : ""}`;
  }
  const hits = (h) => { const b = [].concat((h && h.title && h.title.block) || [], (h && h.venue && h.venue.block) || []), r = [].concat((h && h.title && h.title.review) || [], (h && h.venue && h.venue.review) || []);
    return b.length || r.length ? `<p class="small">Word filter: ${b.map((x) => chip(x, "warn")).join(" ")} ${r.map((x) => chip(x)).join(" ")}</p>` : ""; };
  function itemHtml(m) {
    const open = m.status === "open", pending = m.approval === "pending" && open;
    const since = M.view === "reported" ? m.oldest_open_report_at : pending ? m.created_at : null, s = since ? sla(since) : null;
    const pri = (m.report_reasons || []).some((x) => PRIORITY_REASONS.includes(x));
    const o = m.organiser || {};
    return `<article class="acard meetup-mod ${pri ? "priority" : ""}" data-meetup="${esc(m.id)}" aria-labelledby="mh-${esc(m.id)}">
      <header class="row wrap"><h3 id="mh-${esc(m.id)}" class="grow">${esc(m.title)}</h3>
        ${pending ? chip("Waiting for approval", "warn") : m.approval === "rejected" ? chip("Rejected") : ""}${!open ? chip("Cancelled" + (m.cancelled_by ? " by " + m.cancelled_by : "")) : ""}${m.hidden ? chip("Hidden", "warn") : ""}
        ${pri ? chip("Priority", "warn") : ""}${s ? chip(s.label, s.overdue ? "late" : "", "data-sla") : ""}</header>
      <div class="agrid three">
        <section><h4>The meet-up</h4><p class="small">${esc(FORMATS[m.format] || m.format)} · ${esc(when(m.starts_at))} · ${esc(m.duration_minutes)} min</p>
          <p class="small">${esc(VENUES[m.venue_type] || "Venue type not given")}: <b>${esc(m.venue)}</b>${m.town ? ", " + esc(m.town) : ""} · ${esc(m.area)} · <a href="${esc(mapLink(m))}" target="_blank" rel="noopener noreferrer">Map search<span class="sr"> (opens a new tab)</span></a></p>
          <p class="small">${esc(m.going)} of ${esc(m.max_people)} going${m.waitlist ? ", " + esc(m.waitlist) + " waiting" : ""} · set up ${esc(when(m.created_at))}</p>${hits(m.filter)}
          ${m.cancel_note ? `<blockquote class="anote">${esc(m.cancel_note)}</blockquote>` : ""}${m.cancelled_at ? `<p class="small">Cancelled ${esc(when(m.cancelled_at))}</p>` : ""}</section>
        <section><h4>Reports and check-ins</h4><p class="small">${esc(m.open_reports || 0)} open report(s)${(m.report_reasons || []).length ? ": " + m.report_reasons.map((x) => esc(REASONS[x] || x)).join(", ") : ""}. Read them in Reports.</p>
          <p class="small">"Did everything go OK?": ${esc(m.checkins_ok || 0)} yes, ${esc(m.checkins_not_ok || 0)} no.</p></section>
        <section><h4>The organiser</h4>${organiserHtml(o)}</section>
      </div>
      <div class="acts">
        ${pending ? `<button class="btn" data-act="mu-approve" data-id="${esc(m.id)}">Approve</button><button class="btn ghost" data-act="mu-reject" data-id="${esc(m.id)}">Reject…</button>` : ""}
        ${open && !pending ? `<button class="btn ghost" data-act="mu-cancel" data-id="${esc(m.id)}">Cancel meet-up…</button>` : ""}
        ${open ? `<button class="btn ghost" data-act="mu-hide" data-id="${esc(m.id)}" data-hidden="${m.hidden ? "false" : "true"}">${m.hidden ? "Show again" : "Hide"}</button>` : ""}
        ${o.id && !o.deleted ? `<button class="btn ghost" data-act="mu-warn" data-id="${esc(m.id)}">Warn organiser</button><button class="btn ghost" data-act="mu-suspend" data-id="${esc(m.id)}">Suspend organiser…</button>` : ""}
      </div></article>`;
  }
  function vMeetups() {
    const list = M.items;
    return `<div class="row wrap"><h2 class="grow">Meet-ups</h2><label for="mu-view">Show</label><select class="sel short" id="mu-view">${VIEWS.map(([v, l]) => `<option value="${v}" ${M.view === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        <button class="btn ghost" data-act="mu-reload">Reload</button></div>
      <p class="small">Target: first meet-ups approved or rejected, and reported meet-ups acted on, within ${SLA_HOURS} hours, as for Reports. Approve only a public place
        (café, library, community hall, park entrance), in daylight, with a sensible title. Act on the reports themselves in Reports. Procedures: docs/meetups.md.</p>${msg()}
      ${list === null ? `<p class="loading" role="status">Loading…</p>` : list.length ? `<div class="stack" id="mu-list">${list.map(itemHtml).join("")}</div>`
        : `<div class="card" id="mu-none"><p>Nothing here${M.view === "pending" ? ": no meet-ups waiting for approval" : ""}.</p></div>`}`;
  }

  const decide = (d, title, intro, okLabel, okMsg, danger) => async (b) => {
    const m = find(b.dataset.id); if (!m) return;
    const r0 = await ask({ title, intro: intro(m), okLabel, danger });
    if (!r0) return;
    await after(await api.rpc("admin_meetup_decision", { p_meetup: m.id, p_decision: typeof d === "function" ? d(b) : d, p_reason: r0.reason }), okMsg);
  };
  const sanction = (kind) => async (b) => {
    const m = find(b.dataset.id); if (!m || !m.organiser) return;
    const susp = kind === "suspension", name = esc(m.organiser.first_name || "the organiser");
    const r0 = await ask({ title: susp ? "Suspend the organiser" : "Warn the organiser",
      intro: susp ? `${name} cannot use meet-ups for the days you choose. Their upcoming meet-ups are cancelled (everyone going is told in the app), and they leave the ones they joined.`
        : `Recorded against ${name} (they see it in their downloaded data). Write to them from Reports or People if they need to know now.`,
      okLabel: susp ? "Suspend" : "Warn", danger: susp,
      fields: susp ? [{ id: "days", label: "Days", type: "number", value: 30, min: 1, max: 365 }] : [] });
    if (!r0) return;
    await after(await api.sanction(m.organiser.id, kind, r0.reason, { days: susp ? r0.values.days : null }), susp ? "Suspended." : "Warning recorded.");
  };
  const actions = {
    "mu-reload": () => loadQueue(),
    "mu-approve": decide("approve", "Approve this meet-up", (m) => `<b>${esc(m.title)}</b> becomes visible to people in ${esc(m.area)}, and the organiser's next meet-ups go up without waiting.`, "Approve", "Approved. It is listed now."),
    "mu-reject": decide("reject", "Reject this meet-up", (m) => `<b>${esc(m.title)}</b> is cancelled and the organiser is told in the app that a moderator could not list it. Say why for the audit log.`, "Reject", "Rejected.", true),
    "mu-cancel": decide("cancel", "Cancel this meet-up", (m) => `Everyone going to <b>${esc(m.title)}</b> (${esc(m.going)}), and anyone waiting, is told in the app that a moderator cancelled it.`, "Cancel meet-up", "Cancelled. Everyone going has been told in the app.", true),
    "mu-hide": decide((b) => (b.dataset.hidden === "true" ? "hide" : "unhide"), "Hide or show again", (m) => (m.hidden ? `<b>${esc(m.title)}</b> shows in lists again.` : `<b>${esc(m.title)}</b> disappears from every list but the organiser's; nobody new can join, and the people going are told it was taken down.`), "Save", "Saved."),
    "mu-warn": sanction("warning"),
    "mu-suspend": sanction("suspension")
  };
  function onChange(el) {
    if (el.id === "mu-view") { M.view = el.value; loadQueue(); return true; }
    return false;
  }
  const tabs = [["meetups", "Meet-ups", "moderator", "meetups", "concerns"]];
  const views = { meetups: vMeetups };
  const load = () => loadQueue();
  function reset(tab) { if (tab === "meetups") M.items = null; }
  /* On sign-out: nothing about any meet-up or person stays in memory. */
  function clear() { M.items = null; }
  return { M, tabs, views, load, reset, actions, forms: {}, onChange, clear };
}
