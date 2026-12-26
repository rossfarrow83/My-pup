/* The admin and moderation console (www/admin/). Desktop first. Not in the service worker's offline list, never indexed.

   Who can use it: people listed in admin_users (supabase/migrations/0005_admin.sql), added only with SQL in the Supabase
   dashboard (supabase/README.md, "Admins"). Moderators get the dashboard, the report queue, concerns, reports about AI
   answers (with flags.aiConsent on), the word filter and the escalation guide; admins also get partners, people and
   data requests, the waitlist, Insights, the Pilot report (with flags.pilot on; js/admin/pilot.js) and the audit log.
   The database checks the role on every call; this page only decides what to draw. With flags.backers on, admins also
   get the Kickstarter backers tab (js/admin/backers.js).
   Operations (js/admin/ops.js, docs/operations.md): the Support inbox and Service health for both roles; Purchases,
   Feature switches (read-only) and Content status for admins. Retention (js/admin/retention.js, docs/retention.md), for
   admins: the nightly clean-up's switch (off until decision D10), what the last dry run would delete, dry runs.
   With flags.directory on, the Directory tab (js/admin/directory.js, docs/directory.md): moderators review, admins decide.
   With flags.backers on, admins also get the Campaign tab (js/admin/kickops.js, docs/kickstarter-operations.md).
   With flags.referrals on, admins also get the Codes and referrals tab (js/admin/referrals.js, docs/referrals.md).
   With flags.expertQA on, the Q&A tab (js/admin/qa.js, docs/expert-qa.md): moderators run the question queue and hide
   answers; admins also manage experts and read the Q&A audit log. Q&A reports arrive in Reports with the rest.
   With flags.videoHub on, admins and video staff (content editors, vets and behaviourists in video_staff, who may have no
   moderator role at all: they then see only this tab) get the Videos tab (js/admin/videos.js, docs/video.md).
   With flags.research on, admins also get the Research data tab (js/admin/research.js, docs/research-data.md).
   With flags.launchKit on, admins also get the Launch tab (js/admin/launch.js, docs/launch-kit.md), before Waitlist.

   Every action asks for a reason, which goes in the audit log with who did it and when. Destructive actions also need a
   typed confirmation: the person's email (delete), the certificate code (revoke), BAN or REVOKE.

   Wording is English only and lives here (an internal tool). Data: js/admin/api.js. Escalation guide: js/admin/guidance.js. */
import { pageApi } from "./api.js";
import { ESCALATION, REASON_HINTS } from "./guidance.js";
import { createBackers } from "./backers.js";
import { createInsights } from "./insights.js";
import { createOutcomes } from "./outcomes.js";
import { createPilot } from "./pilot.js";
import { createOps } from "./ops.js";
import { createRetention } from "./retention.js";
import { createDirectory } from "./directory.js";
import { createExperiments } from "./experiments.js";
import { createLifecycle } from "./lifecycle.js";
import { createKickops } from "./kickops.js";
import { createMeetups } from "./meetups.js";
import { createReferrals } from "./referrals.js";
import { createPartners2 } from "./partners2.js";
import { createQA } from "./qa.js";
import { createVideos } from "./videos.js";
import { createResearch } from "./research.js";
import { PRIORITY_REASONS, SLA_HOURS, day, esc, html, sla, slug, textOrHtml, waitlistCsv, when } from "./util.js";

const $ = (s, el) => (el || document).querySelector(s);
const API = pageApi();
const REASONS = { unsafe: "Something felt unsafe", home_address: "At a home, or asks for one", contact_details: "Asks for or shares contact details",
  under_18: "Someone may be under 18", harassment: "Harassment or abuse", dog_welfare: "Worried about a dog's welfare", spam: "Selling, or spam", other: "Something else",
  harmful_advice: "Advice that could harm a puppy (Q&A)" };
const FORMATS = { before: "Before your puppy (no dogs)", walk: "Puppy walk and play" };
const CATEGORIES = { meetup: "A meet-up", person: "A person", safeguarding: "Safeguarding (someone at risk)", animal_welfare: "A dog's welfare", account: "My account",
  privacy: "Privacy or my data", content: "Something in the app", other: "Something else" };
const RESOLUTIONS = { dismissed: "Dismissed", hidden: "Meet-up hidden", warned: "Warned", suspended: "Suspended", banned: "Banned" };
const TABS = [
  ["dashboard", "Dashboard", "moderator"], ["reports", "Reports", "moderator"], ["concerns", "Concerns", "moderator"], ["ai", "AI answers", "moderator", "aiConsent"], ["filter", "Word filter", "moderator"],
  ["partners", "Partners", "admin"], ["people", "People and data", "admin"], ["waitlist", "Waitlist", "admin"], ["insights", "Insights", "admin"], ["pilot", "Pilot", "admin", "pilot"], ["backers", "Backers", "admin", "backers"], ["audit", "Audit log", "admin"],
  ["guide", "Escalation guide", "moderator"]
];
/* Operations tabs (js/admin/ops.js), each placed before the tab it names. */
const addTabs = (list) => list.forEach(([id, label, min, f, before]) => { const i = TABS.findIndex(([x]) => x === before); TABS.splice(i < 0 ? TABS.length : i, 0, [id, label, min, f]); });

/* Everything on screen comes from this, and render() draws it. */
export const ST = {
  phase: "loading", user: null, role: null, tab: "dashboard", msg: "", msgKind: "info", email: "", sent: false,
  stats: null, reports: null, reportStatus: "open", concerns: null, concernStatus: "open", filterItems: null, filterTest: null, terms: null,
  orgs: null, orgStatus: "pending", plans: [], person: null, lookup: { email: "", reason: "" }, contact: {}, waitlist: null, consentOnly: true,
  audit: null, auditTarget: "", aiReports: null, aiStatus: "open"
};
window.TRAdmin = { ST, API };   /* for tests and the console */
/* The Insights tab (admins only): js/admin/insights.js. */
const INS = createInsights({ api: API, render: () => render(), flash: (m, k) => flash(m, k), download: (n, t, ty) => download(n, t, ty), msg: () => msgHtml() });
/* The Outcomes section under Insights (admins only, with flags.checkins): js/admin/outcomes.js. */
const OUT = createOutcomes({ api: API, render: () => render(), flash: (m, k) => flash(m, k), download: (n, t, ty) => download(n, t, ty) });
/* The Backers tab (admins only, with flags.backers): js/admin/backers.js. */
const BKS = createBackers({ api: API, render: () => render(), flash: (m, k) => flash(m, k), download: (n, t, ty) => download(n, t, ty), msg: () => msgHtml(), ask: (o) => ask(o) });
/* The Pilot tab (admins only, flags.pilot): js/admin/pilot.js. */
const PIL = createPilot({ api: API, render: () => render(), flash: (m, k) => flash(m, k), download: (n, t, ty) => download(n, t, ty), msg: () => msgHtml(), ask: (o) => ask(o) });
/* Operations: Support inbox, Purchases, Feature switches, Service health, Content status (js/admin/ops.js). */
const OPS = createOps({ api: API, render: () => render(), flash: (m, k) => flash(m, k), download: (n, t, ty) => download(n, t, ty), msg: () => msgHtml(), ask: (o) => ask(o),
  role: () => ST.role, openPerson: (email, reason) => openPerson(email, reason) });
addTabs(OPS.tabs); window.TRAdmin.OPS = OPS;
/* Retention, with the operations tabs (admins only): js/admin/retention.js. */
const RT = createRetention({ api: API, render: () => render(), flash: (m, k) => flash(m, k), msg: () => msgHtml(), ask: (o) => ask(o) });
addTabs(RT.tabs); window.TRAdmin.RT = RT;
/* The verified provider directory (js/admin/directory.js, flags.directory). */
const DIR = createDirectory({ api: API, render: () => render(), flash: (m, k) => flash(m, k), download: (n, t, ty) => download(n, t, ty), msg: () => msgHtml(), ask: (o) => ask(o), role: () => ST.role });
addTabs(DIR.tabs); window.TRAdmin.DIR = DIR;
/* Experiments, a section under Insights after its counts (admins only, flags.experiments): js/admin/experiments.js. */
const EXP = createExperiments({ api: API, render: () => render(), flash: (m, k) => flash(m, k), download: (n, t, ty) => download(n, t, ty) });
((view, load) => { INS.view = () => view() + (flagOn("experiments") ? EXP.view() : ""); INS.load = () => { if (flagOn("experiments")) EXP.load(); return load(); }; })(INS.view, INS.load);
window.TRAdmin.EXP = EXP;
/* Lifecycle messages, a read-only section under Insights (admins only, flags.lifecycle): js/admin/lifecycle.js. */
const LCA = createLifecycle({ api: API, render: () => render() });
((view, load) => { INS.view = () => view() + (flagOn("lifecycle") ? LCA.view() : ""); INS.load = () => { if (flagOn("lifecycle")) LCA.load(); return load(); }; })(INS.view, INS.load);
window.TRAdmin.LCA = LCA;
/* Kickstarter operations (js/admin/kickops.js, flags.backers): the Campaign tab. */
const KO = createKickops({ api: API, render: () => render(), flash: (m, k) => flash(m, k), download: (n, t, ty) => download(n, t, ty), msg: () => msgHtml(), ask: (o) => ask(o) });
addTabs(KO.tabs); window.TRAdmin.KO = KO;
/* Meet-ups, second version (js/admin/meetups.js, flags.meetups): approvals, reported and cancelled meet-ups. */
const MTS = createMeetups({ api: API, render: () => render(), flash: (m, k) => flash(m, k), msg: () => msgHtml(), ask: (o) => ask(o) });
addTabs(MTS.tabs); window.TRAdmin.MTS = MTS;
/* Gift codes, invite-a-friend and partner codes (js/admin/referrals.js, flags.referrals): the Codes and referrals tab. */
const RF = createReferrals({ api: API, render: () => render(), flash: (m, k) => flash(m, k), download: (n, t, ty) => download(n, t, ty), msg: () => msgHtml(), ask: (o) => ask(o) });
addTabs(RF.tabs); window.TRAdmin.RF = RF;
/* Partner tools (js/admin/partners2.js, flags.partners2): logo approvals, breeder licence checks, connections. */
const P2 = createPartners2({ api: API, render: () => render(), flash: (m, k) => flash(m, k), msg: () => msgHtml(), ask: (o) => ask(o) });
addTabs(P2.tabs); window.TRAdmin.P2 = P2;
/* The expert Q&A board (js/admin/qa.js, flags.expertQA): the question queue, answers, experts and the Q&A audit log. */
const QA = createQA({ api: API, render: () => render(), flash: (m, k) => flash(m, k), msg: () => msgHtml(), ask: (o) => ask(o), role: () => ST.role });
addTabs(QA.tabs); window.TRAdmin.QA = QA;
/* The micro-video hub (js/admin/videos.js, flags.videoHub): the Videos tab, for admins and video staff. */
const VID = createVideos({ api: API, render: () => render(), flash: (m, k) => flash(m, k), msg: () => msgHtml(), ask: (o) => ask(o) });
addTabs(VID.tabs); window.TRAdmin.VID = VID;
/* Research data (js/admin/research.js, flags.research): consenting people, de-identification settings, exports for a named data-sharing agreement. */
const RS = createResearch({ api: API, render: () => render(), flash: (m, k) => flash(m, k), download: (n, t, ty) => download(n, t, ty), flagOn: (f) => flagOn(f), msg: () => msgHtml() });
addTabs(RS.tabs); window.TRAdmin.RS = RS;
/* Councils & examiners (js/admin/council.js, flags.councilPortal): fetched only when the tab is opened with the flag
   on, so with the flag off nothing more loads. Its actions join ACTIONS once it has loaded. */
const CX = {
  M: null, tabs: [["council", "Councils & examiners", "admin", "councilPortal", "audit"]],
  views: { council: () => (CX.M ? CX.M.view() : `<h2>Councils &amp; examiners</h2><p class="loading" role="status">Loading…</p>`) },
  async load(tab) {
    if (!flagOn("councilPortal")) return;
    if (!CX.M) {
      CX.M = (await import("./council.js")).createCouncil({ api: API, render: () => render(), flash: (m, k) => flash(m, k), msg: () => msgHtml(), ask: (o) => ask(o) });
      Object.assign(ACTIONS, CX.M.actions); Object.assign(FORMS, CX.M.forms); window.TRAdmin.CXM = CX.M;
    }
    return CX.M.load(tab);
  },
  reset: (tab) => { if (CX.M) CX.M.reset(tab); },
  clear: () => { if (CX.M) CX.M.clear(); }
};
addTabs(CX.tabs); window.TRAdmin.CX = CX;
/* The launch kit (js/admin/launch.js, flags.launchKit): the Launch tab, admins only. Fetched only when the tab is opened
   with the flag on, like Councils & examiners. */
const LKA = {
  M: null, tabs: [["launch", "Launch", "admin", "launchKit", "waitlist"]],
  views: { launch: () => (LKA.M ? LKA.M.view() : `<h2>Launch</h2><p class="loading" role="status">Loading…</p>`) },
  async load(tab) {
    if (!flagOn("launchKit")) return;
    if (!LKA.M) {
      LKA.M = (await import("./launch.js")).createLaunch({ api: API, render: () => render(), flash: (m, k) => flash(m, k), msg: () => msgHtml(), ask: (o) => ask(o) });
      Object.assign(ACTIONS, LKA.M.actions); window.TRAdmin.LKM = LKA.M;
    }
    return LKA.M.load(tab);
  },
  reset: (tab) => { if (LKA.M) LKA.M.reset(tab); },
  clear: () => { if (LKA.M) LKA.M.clear(); }
};
addTabs(LKA.tabs); window.TRAdmin.LKA = LKA;

const allowed = (min) => ST.role === "admin" || (min === "moderator" && ST.role === "moderator") || (min === "video" && VID.staff());
/* A tab with a flag (the fourth item) shows only when that flag is on in config.js. */
const flagOn = (f) => !f || !!(window.TR_CONFIG && TR_CONFIG.flags && TR_CONFIG.flags[f] === true);
const tabOk = ([, , min, f]) => allowed(min) && flagOn(f);
const say = (msg, kind) => { ST.msg = msg || ""; ST.msgKind = kind || "info"; };
const msgHtml = () => `<p id="amsg" class="${ST.msgKind === "bad" ? "alert" : "ok"}" role="${ST.msgKind === "bad" ? "alert" : "status"}" ${ST.msg ? "" : "hidden"}>${esc(ST.msg)}</p>`;
function flash(msg, kind) { say(msg, kind); const el = $("#amsg"); if (!el) return render(); el.hidden = !msg; el.className = kind === "bad" ? "alert" : "ok"; el.setAttribute("role", kind === "bad" ? "alert" : "status"); el.textContent = msg || ""; }
const chip = (text, kind, extra) => `<span class="chip ${kind || ""}" ${extra || ""}>${esc(text)}</span>`;
const safeUrl = (u) => (/^https?:\/\/[^\s"<>']+$/.test(u || "") ? u : "");

/* ---------- The action dialog: a reason, optional fields, and a typed confirmation for destructive actions ---------- */
/* opts: { title, intro, okLabel, danger, confirmWord, confirmLabel, confirmMatch(typed), reasonLabel, reasonHint, fields: [{ id, label, type, value, min, max, options, hint }] }
   Every option is text, escaped here. intro and confirmLabel may instead be built with html`...` (util.js) for bold
   or code around values, which escapes each value. Resolves to { reason, confirm, values } or null when cancelled. */
export function ask(opts) {
  return new Promise((resolve) => {
    let dlg = $("#dlg");
    if (!dlg) { dlg = document.createElement("dialog"); dlg.id = "dlg"; dlg.className = "adlg"; document.body.appendChild(dlg); }
    const field = (f) => `<div class="field"><label for="dlg-${f.id}">${esc(f.label)}</label>${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ""}
      ${f.type === "select" ? `<select class="sel" id="dlg-${f.id}">${f.options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(f.value) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`
        : f.type === "textarea" ? `<textarea id="dlg-${f.id}" rows="3" maxlength="500">${esc(f.value || "")}</textarea>`
        : `<input id="dlg-${f.id}" type="${f.type || "text"}" value="${esc(f.value == null ? "" : f.value)}" ${f.min != null ? `min="${f.min}"` : ""} ${f.max != null ? `max="${f.max}"` : ""}>`}</div>`;
    const match = opts.confirmMatch || ((v) => v === opts.confirmWord);
    dlg.innerHTML = `<form method="dialog" class="stack" id="dlg-form"><h2 id="dlg-title">${esc(opts.title)}</h2>${opts.intro ? `<p id="dlg-intro">${textOrHtml(opts.intro)}</p>` : ""}
      ${(opts.fields || []).map(field).join("")}
      <div class="field"><label for="dlg-reason">${esc(opts.reasonLabel || "Reason")}</label><span class="hint">${esc(opts.reasonHint || "Required. It goes in the audit log with your name and the time.")}</span>
        <textarea id="dlg-reason" rows="3" maxlength="1000" required></textarea></div>
      ${opts.confirmWord ? `<div class="field confirmbox"><label for="dlg-confirm">${opts.confirmLabel ? textOrHtml(opts.confirmLabel) : `Type <b>${esc(opts.confirmWord)}</b> to confirm`}</label>
        <input id="dlg-confirm" type="text" autocomplete="off" spellcheck="false"></div>` : ""}
      <div class="acts"><button class="btn ${opts.danger ? "danger" : ""}" id="dlg-ok" value="ok" disabled>${esc(opts.okLabel || "Confirm")}</button><button class="btn ghost" id="dlg-cancel" value="cancel" type="button">Cancel</button></div></form>`;
    const ok = $("#dlg-ok", dlg), reason = $("#dlg-reason", dlg), confirm = $("#dlg-confirm", dlg);
    const check = () => { ok.disabled = !(reason.value.trim().length >= 3 && (!opts.confirmWord || match(confirm.value.trim()))); };
    dlg.oninput = check;
    const done = (v) => { dlg.onclose = null; if (dlg.open) dlg.close(); resolve(v); };
    $("#dlg-cancel", dlg).onclick = () => done(null);
    dlg.onclose = () => done(null);
    $("#dlg-form", dlg).onsubmit = (e) => {
      e.preventDefault(); check(); if (ok.disabled) return;
      const values = {}; for (const f of opts.fields || []) values[f.id] = ($("#dlg-" + f.id, dlg) || {}).value;
      done({ reason: reason.value.trim(), confirm: confirm ? confirm.value.trim() : null, values });
    };
    if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
    (opts.fields && opts.fields.length ? $("#dlg-" + opts.fields[0].id, dlg) : reason).focus();
  });
}

/* ---------- Drawing ---------- */
function who() {
  const el = $("#who"); if (!el) return;
  el.innerHTML = ST.user ? `<span class="small">${esc(ST.user.email || "")}</span>${ST.role ? chip(ST.role === "admin" ? "Admin" : ST.role === "video" ? "Video staff" : "Moderator", "good", 'id="role"') : ""}<button class="btn ghost" data-act="signout">Sign out</button>` : "";
}
const vNoAccounts = () => `<h1>Admin</h1><div class="card"><h2>Accounts are not switched on</h2><p>This console needs the Supabase address and public key in <code>config.js</code>, and <code>supabase/migrations/0005_admin.sql</code> run on the project.</p></div>`;
function vSignIn() {
  return `<h1>Admin and moderation</h1><p class="lede">For Pawprentice's moderators and admins. Sign in with your work email: we email you a link and a code.</p>
    <form class="card aform narrow" data-form="signin" novalidate><h2>Sign in</h2>
      ${ST.sent ? `<p>We emailed <b>${esc(ST.email)}</b>.</p><label for="a-code">Code from the email</label><input type="text" id="a-code" inputmode="numeric" autocomplete="one-time-code" maxlength="10">
        <button class="btn" type="submit">Sign in with the code</button><button class="btn ghost" type="button" data-act="again">Use a different email</button>`
      : `<label for="a-email">Work email</label><input type="email" id="a-email" autocomplete="email" maxlength="254" value="${esc(ST.email)}"><button class="btn" type="submit">Email me a link</button>`}
      ${msgHtml()}</form>`;
}
function vDenied() {
  return `<h1>No access</h1><div class="card" id="denied"><h2>This account is not an admin</h2><p>You are signed in as <b>${esc((ST.user || {}).email || "")}</b>, which does not have a moderator or admin role, so nothing is shown here.</p>
    <p class="small">Roles are added by an existing admin with SQL in the Supabase dashboard (see supabase/README.md). If you are a moderator, ask them to add you, then sign in again.</p>
    <button class="btn ghost" data-act="signout">Sign out</button>${msgHtml()}</div>`;
}
const tabsHtml = () => `<nav class="anav" aria-label="Sections">${TABS.filter(tabOk).map(([id, label]) => {
  const n = id === "reports" ? (ST.stats && ST.stats.moderation ? ST.stats.moderation.open_reports : null) : id === "concerns" ? (ST.stats && ST.stats.moderation ? ST.stats.moderation.open_concerns : null)
    : id === "filter" ? (ST.stats && ST.stats.moderation ? ST.stats.moderation.open_filter_reviews : null) : null;
  return `<button class="tab" data-tab="${id}" ${ST.tab === id ? 'aria-current="page"' : ""}>${label}${n ? ` <span class="count" aria-label="${n} open">${n}</span>` : ""}</button>`;
}).join("")}</nav>`;

function vDashboard() {
  const s = ST.stats; if (!s) return `<p class="loading" role="status">Loading…</p>`;
  const m = s.moderation || {}, l = s.learning || {}, c = s.certificates || {};
  const oldest = m.oldest_open_report ? sla(m.oldest_open_report) : null;
  const tile = (id, n, label, extra) => `<div class="tile" id="${id}"><b>${n == null ? "–" : esc(n)}</b><span>${label}</span>${extra || ""}</div>`;
  const weeks = s.signups_weekly || [];
  return `<h2>Moderation</h2><section class="tiles" aria-label="Moderation">
      ${tile("t-reports", m.open_reports, "open reports", oldest ? `<span class="small ${oldest.overdue ? "late" : ""}">Oldest: ${esc(oldest.label)}</span>` : "")}
      ${tile("t-concerns", m.open_concerns, "open concerns")}${tile("t-filter", m.open_filter_reviews, "meet-ups to review (word filter)")}
      ${tile("t-sanctions", m.active_sanctions, "active suspensions and bans")}${tile("t-upcoming", m.upcoming_meetups, "upcoming meet-ups")}</section>
    <h2>Learning</h2><section class="tiles" aria-label="Learning">
      ${tile("t-progress", l.accounts_with_progress, "accounts with saved progress")}${tile("t-starts", l.starts, "starts (first run done)")}${tile("t-completions", l.completions, "completions (all three test parts)")}
      ${tile("t-certs", c.issued, "certificates issued", `<span class="small">${esc(c.valid || 0)} valid, ${esc(c.revoked || 0)} revoked, ${esc(c.last_7_days || 0)} in the last 7 days</span>`)}</section>
    <div class="agrid two">
      <div class="card"><h3>Sign-ups per week</h3><table class="atable" id="signups"><thead><tr><th scope="col">Week starting</th><th scope="col">Sign-ups</th></tr></thead>
        <tbody>${weeks.map((w) => `<tr><td>${esc(day(w.week))}</td><td class="num">${esc(w.signups)}</td></tr>`).join("") || `<tr><td colspan="2">None in the last 26 weeks</td></tr>`}</tbody></table></div>
      <div class="stack"><div class="card"><h3>Passes by product and channel</h3><table class="atable" id="passes"><thead><tr><th scope="col">Pass</th><th scope="col">Channel</th><th scope="col">Active</th><th scope="col">Revoked</th></tr></thead>
        <tbody>${(s.passes || []).map((p) => `<tr><td>${esc(p.pass)}</td><td>${esc(p.channel)}</td><td class="num">${esc(p.active)}</td><td class="num">${esc(p.revoked)}</td></tr>`).join("") || `<tr><td colspan="4">No passes yet</td></tr>`}</tbody></table></div>
      <div class="card"><h3>Partner organisations</h3><table class="atable" id="partner-counts"><thead><tr><th scope="col">Status</th><th scope="col">Organisations</th></tr></thead>
        <tbody>${(s.partners || []).map((p) => `<tr><td>${esc(p.status)}</td><td class="num">${esc(p.orgs)}</td></tr>`).join("") || `<tr><td colspan="2">None yet</td></tr>`}</tbody></table></div></div></div>
    <p class="small">Counts only, from views that hold no names, emails or account ids. Test purchases (sandbox) are left out.</p>`;
}

function personHtml(p, { reportId } = {}) {
  if (!p) return `<p class="small">Nobody (the account was deleted).</p>`;
  const sanctions = (p.sanctions || []).map((s) => `<li>${chip(s.kind)} ${esc(s.reason)} <span class="small">${esc(day(s.starts_at))}${s.ends_at ? " to " + esc(day(s.ends_at)) : ""}${s.lifted_at ? " · lifted " + esc(day(s.lifted_at)) : ""}</span>
      ${!s.lifted_at && s.kind !== "warning" && (!s.ends_at || Date.parse(s.ends_at) > Date.now()) ? `<button class="linkbtn" data-act="lift" data-id="${esc(s.id)}">Lift</button>` : ""}</li>`).join("");
  const email = ST.contact[p.id];
  return `<p><b class="pname">${esc(p.first_name || "(no first name)")}</b> ${p.deleted ? chip("account deleted", "warn") : ""}${p.suspended ? chip("suspended from meet-ups", "warn") : ""}</p>
    <p class="small">${esc(p.reports_about || 0)} report(s) about them in all, ${esc(p.open_reports_about || 0)} open.</p>
    ${sanctions ? `<ul class="alist">${sanctions}</ul>` : ""}
    <h5>Recent meet-ups</h5>${(p.recent_meetups || []).length ? `<ul class="alist">${p.recent_meetups.map((m) => `<li>${esc(m.title)} <span class="small">${esc(m.area)} · ${esc(when(m.starts_at))}${m.organiser ? " · organiser" : ""}${m.hidden ? " · hidden" : ""}${m.status === "cancelled" ? " · cancelled" : ""}</span></li>`).join("")}</ul>` : `<p class="small">None</p>`}
    ${p.deleted ? "" : `<p class="small">${email ? `Email: <a href="mailto:${esc(email)}">${esc(email)}</a>` : `<button class="linkbtn" data-act="contact" data-user="${esc(p.id)}" ${reportId ? `data-report="${esc(reportId)}"` : ""}>Show their email to write to them</button>`}</p>`}`;
}
function guideHtml(open) {
  return `<details class="guide" ${open ? "open" : ""}><summary>Escalation guidance</summary>${ESCALATION.map((g) => `<div class="gitem" id="g-${g.id}"><h5>${esc(g.title)}</h5><ul>${g.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>`).join("")}</details>`;
}
function notesHtml(kind, id, notes) {
  return `<div class="notes">${(notes || []).length ? `<ul class="alist">${notes.map((n) => `<li>${n.kind === "escalation" ? chip("escalation", "warn") + " " : ""}${esc(n.note)} <span class="small">${esc(n.author || "")}, ${esc(when(n.created_at))}</span></li>`).join("")}</ul>` : ""}
    <form class="noteform row wrap" data-form="note" data-kind="${kind}" data-id="${esc(id)}"><label class="sr" for="note-${esc(id)}">Add a note</label><textarea id="note-${esc(id)}" rows="2" maxlength="2000" placeholder="Add a note (what you checked, who you contacted)"></textarea>
      <label class="sr" for="notekind-${esc(id)}">Kind of note</label><select class="sel short" id="notekind-${esc(id)}"><option value="note">Note</option><option value="escalation">Record an escalation</option></select><button class="btn ghost" type="submit">Add</button></form></div>`;
}
function hits(h) {
  if (!h) return "";
  const b = h.block || [], r = h.review || [];
  return b.length || r.length ? `<p class="small">Word filter: ${b.map((x) => chip(x, "warn")).join(" ")} ${r.map((x) => chip(x)).join(" ")}</p>` : "";
}
/* A Q&A report (kind "qa", 0036): the question, and the answer when the report is about one. */
function qaContextHtml(r) {
  const x = r.qa || {}, q = x.question, a = x.answer;
  if (!q) return `<section><h4>On the Q&amp;A board</h4><p class="small">The question has been deleted.</p></section>`;
  return `<section><h4>On the Q&amp;A board</h4><p><b class="mtitle">${esc(q.title)}</b> ${q.hidden ? chip("hidden", "warn") : ""}${q.status !== "published" ? chip(q.status) : ""}</p>
    ${a ? `<p class="small">Answer by <b>${esc((a.expert || {}).name || "?")}</b> (${esc((a.expert || {}).profession || "")})${a.hidden ? " " + chip("hidden", "warn") : ""}</p><blockquote class="anote">${esc(a.body)}</blockquote>`
      : `<blockquote class="anote">${esc(q.body)}</blockquote>`}
    <p class="small">More in the Q&amp;A tab (Reported).</p></section>`;
}
function reportHtml(r) {
  const s = sla(r.created_at), open = r.status === "open", m = r.meetup, pri = PRIORITY_REASONS.includes(r.reason) || r.reason === "harmful_advice", isQa = r.kind === "qa";
  const qaShown = isQa && r.qa && (r.qa.answer ? !r.qa.answer.hidden : r.qa.question && r.qa.question.status === "published" && !r.qa.question.hidden);
  return `<article class="acard report ${pri && open ? "priority" : ""}" data-report="${esc(r.id)}" aria-labelledby="rh-${esc(r.id)}">
    <header class="row wrap"><h3 id="rh-${esc(r.id)}" class="grow">${esc(REASONS[r.reason] || r.reason)}</h3>${chip(r.kind === "person" ? "Person" : isQa ? "Q&A" : "Meet-up")}${pri && open ? chip("Priority", "warn") : ""}
      ${open ? chip(s.label, s.overdue ? "late" : "", 'data-sla') : chip(RESOLUTIONS[r.resolution] || r.status, "good")}<span class="small">Reported ${esc(when(r.created_at))}</span></header>
    <div class="agrid three">
      ${isQa ? qaContextHtml(r) : `<section><h4>The meet-up</h4>${m ? `<p><b class="mtitle">${esc(m.title)}</b></p><p class="small">${esc(FORMATS[m.format] || m.format)} · ${esc(when(m.starts_at))} · ${esc(m.duration_minutes)} min</p>
        <p class="small">${esc(m.venue)}, ${esc(m.area)} · ${esc(m.going)} of ${esc(m.max_people)} going · organiser ${esc(m.organiser_first_name || "?")}</p>
        <p>${m.hidden ? chip("hidden", "warn") : ""}${m.status === "cancelled" ? chip("cancelled") : ""}${r.other_open_reports_same_meetup ? chip(r.other_open_reports_same_meetup + " other open report(s)", "warn") : ""}</p>` : `<p class="small">No meet-up (deleted after 90 days, or a person report).</p>`}</section>`}
      <section><h4>The report</h4><p>${esc(REASONS[r.reason] || r.reason)}</p>${r.note ? `<blockquote class="anote">${esc(r.note)}</blockquote>` : `<p class="small">No note.</p>`}${hits(r.note_filter)}
        <p class="small">From ${esc((r.reporter && r.reporter.first_name) || "someone whose account was deleted")}${r.reporter ? ", who sent " + esc(r.reporter.reports_sent_30_days) + " report(s) in 30 days" : ""}.</p></section>
      <section><h4>${r.kind === "person" ? "The person reported" : isQa ? (r.qa && r.qa.answer ? "The expert" : "Who asked") : "The organiser"}</h4>${personHtml(r.reported, { reportId: r.id })}</section>
    </div>
    ${open ? `<p class="hint">${esc(REASON_HINTS[r.reason] || "")}</p>` : ""}
    ${notesHtml("report", r.id, r.notes)}
    ${open ? `<div class="acts">${m && !m.hidden ? `<button class="btn" data-act="r-hide" data-id="${esc(r.id)}">Hide meet-up</button>` : ""}${qaShown ? `<button class="btn" data-act="r-hide-qa" data-id="${esc(r.id)}">Hide on the board</button>` : ""}
      ${r.reported && !r.reported.deleted ? `<button class="btn ghost" data-act="r-warn" data-id="${esc(r.id)}">Warn</button><button class="btn ghost" data-act="r-suspend" data-id="${esc(r.id)}">Suspend…</button><button class="btn ghost danger" data-act="r-ban" data-id="${esc(r.id)}">Ban…</button>` : ""}
      <button class="btn ghost" data-act="r-dismiss" data-id="${esc(r.id)}">Dismiss</button></div>` : ""}
    ${open ? guideHtml(pri) : ""}</article>`;
}
function vReports() {
  const list = ST.reports;
  return `<div class="row wrap"><h2 class="grow">Reports</h2><label for="r-status">Show</label><select class="sel short" id="r-status">${[["open", "Open"], ["closed", "Closed"], ["all", "All"]].map(([v, l]) => `<option value="${v}" ${ST.reportStatus === v ? "selected" : ""}>${l}</option>`).join("")}</select>
      <button class="btn ghost" data-act="reload">Reload</button></div>
    <p class="small">Oldest first. Target: every report read and acted on within ${SLA_HOURS} hours; priority reasons (unsafe, someone under 18, a home address) straight away.</p>${msgHtml()}
    ${list === null ? `<p class="loading" role="status">Loading…</p>` : list.length ? `<div class="stack" id="report-list">${list.map(reportHtml).join("")}</div>` : `<div class="card" id="no-reports"><p>No ${ST.reportStatus === "open" ? "open " : ""}reports. ${ST.reportStatus === "open" ? "Nothing waiting." : ""}</p></div>`}`;
}
function concernHtml(c) {
  const s = sla(c.created_at), open = c.status === "open";
  return `<article class="acard concern ${c.category === "safeguarding" && open ? "priority" : ""}" data-concern="${esc(c.id)}"><header class="row wrap"><h3 class="grow">${esc(CATEGORIES[c.category] || c.category)}</h3>
      ${chip("Ref " + c.reference)}${open ? chip(s.label, s.overdue ? "late" : "") : chip(c.status, "good")}<span class="small">${esc(when(c.created_at))}${c.signed_in ? " · signed in" : " · not signed in"}</span></header>
    ${c.about ? `<p><b>About:</b> ${esc(c.about)}</p>` : ""}<blockquote class="anote">${esc(c.details)}</blockquote>
    <p class="small">${c.contact_email ? `Reply to: <a href="mailto:${esc(c.contact_email)}?subject=${encodeURIComponent("Your report " + c.reference)}">${esc(c.contact_email)}</a>` : "No email given, so no reply is possible."}</p>
    ${notesHtml("concern", c.id, c.notes)}
    ${open ? `<div class="acts"><button class="btn" data-act="c-actioned" data-id="${esc(c.id)}">Close: action taken</button><button class="btn ghost" data-act="c-reviewed" data-id="${esc(c.id)}">Close: nothing to do</button></div>${guideHtml(c.category === "safeguarding")}` : ""}</article>`;
}
/* Reports about AI helper answers ("Report this answer", features/store/ai.js; migration 0009). */
const AI_REASONS = { harmful: "Could be harmful", wrong: "Wrong or out of date", offensive: "Offensive", other: "Something else" };
const AI_SAFETY = { ok: "", vet: "Answer pointed to a vet", emergency: "Answer flagged an emergency" };
function aiReportHtml(r) {
  const s = sla(r.created_at), open = r.status === "open";
  return `<article class="acard aireport ${r.reason === "harmful" && open ? "priority" : ""}" data-ai-report="${esc(r.id)}"><header class="row wrap"><h3 class="grow">${esc(AI_REASONS[r.reason] || r.reason)}</h3>
      ${chip("Ref " + r.reference)}${open ? chip(s.label, s.overdue ? "late" : "") : chip(r.status, "good")}<span class="small">${esc(when(r.created_at))}${r.signed_in ? " · signed in" : " · not signed in"}${r.nation ? " · " + esc(r.nation) : ""}${AI_SAFETY[r.safety] ? " · " + AI_SAFETY[r.safety] : ""}</span></header>
    <p><b>Question:</b> ${esc(r.question)}</p><blockquote class="anote">${esc(r.answer)}</blockquote>
    ${r.note ? `<p><b>Their note:</b> ${esc(r.note)}</p>` : ""}${r.answer_id ? `<p class="small">Answer id (in the ask Worker's log): <code>${esc(r.answer_id)}</code></p>` : ""}
    ${open ? `<div class="acts"><button class="btn" data-act="ai-actioned" data-id="${esc(r.id)}">Close: action taken</button><button class="btn ghost" data-act="ai-reviewed" data-id="${esc(r.id)}">Close: nothing to do</button></div>` : ""}</article>`;
}
function vAi() {
  const list = ST.aiReports;
  return `<div class="row wrap"><h2 class="grow">Reports about AI answers</h2><label for="ai-status">Show</label><select class="sel short" id="ai-status">${[["open", "Open"], ["closed", "Closed"], ["all", "All"]].map(([v, l]) => `<option value="${v}" ${ST.aiStatus === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <p class="small">From "Report this answer" under the AI helper's answers. Oldest first; the same ${SLA_HOURS}-hour target. Action might be a change to the helper's instructions or sources; say what in the reason.</p>${msgHtml()}
    ${list === null ? `<p class="loading" role="status">Loading…</p>` : list.length ? `<div class="stack" id="ai-list">${list.map(aiReportHtml).join("")}</div>` : `<div class="card" id="no-ai"><p>No reports here.</p></div>`}`;
}
function vConcerns() {
  const list = ST.concerns;
  return `<div class="row wrap"><h2 class="grow">Concerns from the support page</h2><label for="c-status">Show</label><select class="sel short" id="c-status">${[["open", "Open"], ["closed", "Closed"], ["all", "All"]].map(([v, l]) => `<option value="${v}" ${ST.concernStatus === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <p class="small">From the "Report a concern" form on support.html. Oldest first; the same ${SLA_HOURS}-hour target. Reply by email when there is one, quoting the reference.</p>${msgHtml()}
    ${list === null ? `<p class="loading" role="status">Loading…</p>` : list.length ? `<div class="stack" id="concern-list">${list.map(concernHtml).join("")}</div>` : `<div class="card"><p>No concerns here.</p></div>`}`;
}
function vFilter() {
  const q = ST.filterItems, tt = ST.filterTest, terms = ST.terms || [];
  const groups = {}; for (const x of terms) (groups[x.action + ": " + (x.category || "")] = groups[x.action + ": " + (x.category || "")] || []).push(x.term);
  return `<h2>Meet-ups to review</h2><p class="small">These meet-ups used a word on the review list. They are listed meanwhile; approve them, or hide them.</p>${msgHtml()}
    ${q === null ? `<p class="loading" role="status">Loading…</p>` : q.length ? `<div class="stack" id="filter-list">${q.map((f) => `<article class="acard" data-review="${esc(f.id)}"><header class="row wrap"><h3 class="grow">${esc(f.title)}</h3>${f.terms.map((x) => chip(x, "warn")).join(" ")}<span class="small">${esc(when(f.created_at))}</span></header>
        <p class="small">Place: ${esc(f.venue)}${f.meetup ? ` · ${esc(f.meetup.area)} · ${esc(when(f.meetup.starts_at))}${f.meetup.hidden ? " · hidden" : ""}` : ""}</p>
        ${f.meetup && f.meetup.organiser ? `<details><summary>Organiser</summary>${personHtml(f.meetup.organiser)}</details>` : ""}
        <div class="acts"><button class="btn ghost" data-act="f-approve" data-id="${esc(f.id)}">Approve</button><button class="btn" data-act="f-hide" data-id="${esc(f.id)}">Hide meet-up</button></div></article>`).join("")}</div>` : `<div class="card" id="no-filter"><p>Nothing to review.</p></div>`}
    <div class="agrid two"><form class="card aform" data-form="filtertest" novalidate><h3>Try the filter</h3><label for="ft-text">Text</label><textarea id="ft-text" rows="3" maxlength="2000">${esc((tt && tt.text) || "")}</textarea><button class="btn ghost" type="submit">Check</button>
        ${tt ? `<div id="ft-out" role="status">${tt.block.length ? `<p>Blocked: ${tt.block.map((x) => chip(x, "warn")).join(" ")}</p>` : ""}${tt.review.length ? `<p>For review: ${tt.review.map((x) => chip(x)).join(" ")}</p>` : ""}${!tt.block.length && !tt.review.length ? `<p>Nothing caught.</p>` : ""}<p class="small">As compared: <code>${esc(tt.normalised)}</code></p></div>` : ""}</form>
      <div class="card"><h3>The word list</h3><p class="small">${terms.length} terms. To change them, edit <code>supabase/word-filter.json</code>, run <code>node scripts/word-filter.mjs</code> and run <code>supabase/word-filter.sql</code> in the SQL editor.</p>
        ${Object.keys(groups).map((g) => `<details><summary>${esc(g)} (${groups[g].length})</summary><p class="small terms">${groups[g].map(esc).join(", ")}</p></details>`).join("")}</div></div>`;
}
const PLAN_IDS = () => (ST.plans.length ? ST.plans.map((p) => p.id) : ["pilot", "rescue", "breeder", "club", "council"]);
const REGISTERS = [["Charity Commission (England and Wales)", "https://register-of-charities.charitycommission.gov.uk/"], ["OSCR (Scotland)", "https://www.oscr.org.uk/search-charity-register/"], ["CCNI (Northern Ireland)", "https://www.charitycommissionni.org.uk/charity-search/"]];
function vPartners() {
  const list = ST.orgs;
  const org = (o) => {
    const web = safeUrl(o.website), plan = ST.plans.find((p) => p.id === o.plan);
    return `<article class="acard" data-org="${esc(o.id)}"><header class="row wrap"><h3 class="grow">${esc(o.name)}</h3>${chip(o.type)}${chip(o.verification, o.verification === "verified" ? "good" : o.verification === "rejected" ? "warn" : "")}<span class="small">Signed up ${esc(day(o.created_at))}</span></header>
      <dl class="adl"><dt>Area</dt><dd>${esc(o.area)}</dd><dt>Website</dt><dd>${web ? `<a href="${esc(web)}" target="_blank" rel="noopener noreferrer">${esc(web)}</a>` : "None given"}</dd>
        <dt>Charity or registration number</dt><dd>${o.reg_number ? `<code>${esc(o.reg_number)}</code>` : "None given"}</dd><dt>Owner</dt><dd>${esc(o.owner_first_name || "")} ${o.owner_email ? `<a href="mailto:${esc(o.owner_email)}">${esc(o.owner_email)}</a>` : ""}</dd>
        <dt>Staff, invites</dt><dd>${esc(o.staff)} staff, ${esc(o.invites)} invites</dd><dt>Plan</dt><dd>${esc(o.plan)}${o.plan_until ? " until " + esc(day(o.plan_until)) : ""} · seats ${esc(o.seats_override || (plan ? plan.seats : "?"))}${o.seats_override ? " (set by an admin)" : ""}</dd>
        ${o.verification_note ? `<dt>Note to them</dt><dd>${esc(o.verification_note)}</dd>` : ""}</dl>
      ${o.type === "rescue" || o.type === "club" ? `<p class="small">Check the number: ${REGISTERS.map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${esc(n)}</a>`).join(" · ")}</p>` : o.type === "breeder" ? `<p class="small">Breeders: check the council's dog breeding licence (the licence number and the council that issued it).</p>` : ""}
      <div class="acts">${o.verification !== "verified" ? `<button class="btn" data-act="p-verify" data-id="${esc(o.id)}">Verify</button>` : ""}${o.verification !== "rejected" ? `<button class="btn ghost" data-act="p-reject" data-id="${esc(o.id)}">Reject…</button>` : ""}
        ${o.verification !== "pending" ? `<button class="btn ghost" data-act="p-pending" data-id="${esc(o.id)}">Back to pending</button>` : ""}<button class="btn ghost" data-act="p-plan" data-id="${esc(o.id)}">Change plan or seats…</button></div></article>`;
  };
  return `<div class="row wrap"><h2 class="grow">Partner organisations</h2><label for="o-status">Show</label><select class="sel short" id="o-status">${[["pending", "Pending"], ["verified", "Verified"], ["rejected", "Rejected"], ["all", "All"]].map(([v, l]) => `<option value="${v}" ${ST.orgStatus === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <p class="small">Every organisation starts pending; its invite links open only once verified. Check the name, website and number against the register before verifying.</p>${msgHtml()}
    ${list === null ? `<p class="loading" role="status">Loading…</p>` : list.length ? `<div class="stack" id="org-list">${list.map(org).join("")}</div>` : `<div class="card"><p>No organisations here.</p></div>`}`;
}
function vPeople() {
  const u = ST.person;
  const lookup = `<form class="card aform" data-form="lookup" novalidate><h2>Find an account</h2><p class="small">Admins only. Every lookup is recorded with its reason: a support ticket, a data request reference or a report.</p>
      <div class="row wrap"><div class="field grow"><label for="u-email">Email address</label><input type="email" id="u-email" maxlength="254" autocomplete="off" value="${esc(ST.lookup.email)}"></div>
      <div class="field grow"><label for="u-reason">Reason</label><input type="text" id="u-reason" maxlength="200" value="${esc(ST.lookup.reason)}" placeholder="e.g. Support ticket 123"></div></div>
      <button class="btn" type="submit">Find</button>${msgHtml()}</form>`;
  if (u === false) return lookup + `<div class="card" id="u-none"><p>No account with that email.</p></div>`;
  if (!u) return lookup;
  const m = u.meetups || {}, p = u.profile || {};
  return lookup + `<article class="acard" id="person" data-user="${esc(u.id)}"><header class="row wrap"><h2 class="grow">${esc(u.email)}</h2>${u.is_admin ? chip("admin or moderator", "warn") : ""}${u.suspended ? chip("suspended from meet-ups", "warn") : ""}</header>
    <dl class="adl"><dt>Account</dt><dd>Created ${esc(when(u.created_at))}; last signed in ${esc(when(u.last_sign_in_at) || "never")}</dd>
      <dt>Profile</dt><dd>${esc(p.first_name || "No first name")} · ${esc(p.nation || "no place")} · ${p.adult_confirmed ? "confirmed 18 or over" : "has not confirmed 18 or over"}</dd>
      <dt>Progress</dt><dd>${u.progress_updated_at ? "Saved online, last " + esc(when(u.progress_updated_at)) : "Not saved online"}</dd><dt>Households</dt><dd>${esc(u.households)}</dd>
      <dt>Meet-ups</dt><dd id="u-meetups">${esc(m.organised)} organised, ${esc(m.joined)} joined, ${esc(m.reports_made)} reports made, ${esc(m.reports_about)} reports about them, ${esc(m.blocks_made)} people blocked, blocked by ${esc(m.blocked_by)}</dd></dl>
    <div class="agrid two"><section class="card"><h3>Passes</h3><table class="atable" id="u-passes"><thead><tr><th scope="col">Pass</th><th scope="col">From</th><th scope="col">Granted</th><th scope="col">Status</th><th scope="col"><span class="sr">Actions</span></th></tr></thead>
        <tbody>${(u.entitlements || []).map((e) => `<tr><td>${esc(e.pass)}</td><td>${esc(e.source)}${e.sandbox ? " (test)" : ""}</td><td>${esc(day(e.granted_at))}</td><td>${e.revoked_at ? "Revoked " + esc(day(e.revoked_at)) + " (" + esc(e.revoke_reason || "") + ")" : "Active"}</td>
          <td>${e.revoked_at ? "" : `<button class="linkbtn" data-act="u-revokepass" data-id="${esc(e.id)}">Revoke…</button>`}</td></tr>`).join("") || `<tr><td colspan="5">None</td></tr>`}</tbody></table>
        <p class="small">Revoking removes access only. Refund web purchases in Stripe (which then revokes automatically); store purchases are refunded by Apple or Google.</p>
        <div class="acts"><button class="btn ghost" data-act="u-grant" data-pass="learner">Grant a Learner pass…</button><button class="btn ghost" data-act="u-grant" data-pass="household">Grant a Household pass…</button></div></section>
      <section class="card"><h3>Certificates</h3><ul class="alist" id="u-certs">${(u.certificates || []).map((c) => `<li><code>${esc(c.code)}</code> ${esc(day(c.issued_at))} ${c.revoked ? chip("revoked", "warn") + (c.revoke_reason ? ` <span class="small">${esc(c.revoke_reason)}</span>` : "") : `<button class="linkbtn" data-act="u-revokecert" data-code="${esc(c.code)}">Revoke…</button>`}</li>`).join("") || "<li>None</li>"}</ul>
        <h3>Partners</h3><ul class="alist">${(u.partner_staff || []).map((x) => `<li>Staff (${esc(x.role)}) at ${esc(x.org)} ${chip(x.verification)}</li>`).join("")}${(u.partner_groups || []).map((x) => `<li>In ${esc(x.org)}'s group, ${x.sharing ? "sharing progress" : "not sharing"}</li>`).join("") || (u.partner_staff || []).length ? "" : "<li>None</li>"}</ul>
        <h3>Meet-up sanctions</h3>${(u.sanctions || []).length ? `<ul class="alist">${u.sanctions.map((s) => `<li>${chip(s.kind)} ${esc(s.reason)} <span class="small">${esc(day(s.starts_at))}${s.ends_at ? " to " + esc(day(s.ends_at)) : ""}${s.lifted_at ? " · lifted" : ""}</span>${!s.lifted_at && s.kind !== "warning" && (!s.ends_at || Date.parse(s.ends_at) > Date.now()) ? ` <button class="linkbtn" data-act="lift" data-id="${esc(s.id)}">Lift</button>` : ""}</li>`).join("")}</ul>` : "<p class=\"small\">None</p>"}</section></div>
    <section class="card"><h3>Data requests</h3><p class="small">Subject access: download everything stored about this person as JSON, to send to them. Erasure: deletes the account through the same path as "Delete my account" in the app.</p>
      <div class="acts"><button class="btn ghost" data-act="u-export">Export their data (JSON)…</button>${u.is_admin ? `<span class="small">Admins and moderators cannot be deleted here: remove their role in the dashboard first.</span>` : `<button class="btn danger" data-act="u-delete">Delete account…</button>`}</div></section></article>`;
}
function vWaitlist() {
  const rows = ST.waitlist;
  return `<div class="row wrap"><h2 class="grow">Waitlist</h2><label class="choice"><input type="checkbox" id="w-consent" ${ST.consentOnly ? "checked" : ""}> Only people who agreed to marketing emails</label></div>
    <p class="small">The CSV holds only people who agreed to marketing, one row per email address, and is safe to open in a spreadsheet. Each download is recorded with its purpose.</p>${msgHtml()}
    ${rows === null ? `<p class="loading" role="status">Loading…</p>` : `<div class="acts"><button class="btn" data-act="w-csv">Download CSV (agreed to marketing)…</button><span class="small" id="w-count">${rows.length} sign-up(s) shown</span></div>
      <table class="atable" id="w-table"><thead><tr><th scope="col">Email</th><th scope="col">First name</th><th scope="col">Place</th><th scope="col">Getting a dog</th><th scope="col">Marketing</th><th scope="col">Email confirmed</th><th scope="col">Signed up</th></tr></thead>
      <tbody>${rows.map((w) => `<tr><td>${esc(w.email)}</td><td>${esc(w.first_name || "")}</td><td>${esc(w.nation || "")}</td><td>${esc(w.plans_when || "")}</td><td>${w.marketing_consent ? "Yes" : "No"}</td><td>${w.confirmed_at ? esc(day(w.confirmed_at)) : "Not yet"}</td><td>${esc(day(w.created_at))}</td></tr>`).join("") || `<tr><td colspan="7">Nobody yet</td></tr>`}</tbody></table>`}`;
}
function vAudit() {
  const items = ST.audit;
  return `<div class="row wrap"><h2 class="grow">Audit log</h2><form class="row" data-form="audit"><label for="au-target">Filter by target id</label><input type="search" id="au-target" maxlength="100" value="${esc(ST.auditTarget)}"><button class="btn ghost" type="submit">Filter</button></form></div>
    <p class="small">Every admin action, newest first: who, what, on what, why and when. Nobody can change or delete these rows.</p>${msgHtml()}
    ${items === null ? `<p class="loading" role="status">Loading…</p>` : `<table class="atable" id="audit-table"><thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">On</th><th scope="col">Why</th></tr></thead>
      <tbody>${items.map((a) => `<tr><td>${esc(when(a.created_at))}</td><td>${esc(a.actor_email || "")} <span class="small">${esc(a.actor_role || "")}</span></td><td><code>${esc(a.action)}</code></td><td>${esc(a.target_type || "")} <code class="small">${esc(a.target_id || "")}</code></td><td>${esc(a.reason || "")}</td></tr>`).join("") || `<tr><td colspan="5">Nothing yet</td></tr>`}</tbody></table>`}`;
}
const vGuide = () => `<h2>Escalation guide</h2><p class="small">A draft for safeguarding and legal review (docs/moderation-policy.md). When in doubt, act to keep people safe first: hide and suspend, then look into it.</p>${guideHtml(true)}`;

function vMain() {
  const views = Object.assign({ dashboard: vDashboard, reports: vReports, concerns: vConcerns, ai: vAi, filter: vFilter, partners: vPartners, people: vPeople, waitlist: vWaitlist, insights: () => INS.view() + (flagOn("checkins") ? OUT.view() : ""), pilot: PIL.view, backers: BKS.view, audit: vAudit, guide: vGuide }, OPS.views, RT.views, DIR.views, KO.views, MTS.views, RF.views, P2.views, QA.views, VID.views, RS.views, CX.views, LKA.views);
  return `<h1 class="sr">Admin and moderation</h1><div class="alayout">${tabsHtml()}<section class="abody" id="tab-${ST.tab}" aria-live="polite">${views[ST.tab]()}</section></div>`;
}
export function render() {
  const m = $("#main"); if (!m) return;
  who();
  const views = { noaccounts: vNoAccounts, signin: vSignIn, denied: vDenied, main: vMain, loading: () => `<p class="loading" role="status">Loading…</p>` };
  m.innerHTML = views[ST.phase]();
}

/* ---------- Loading ---------- */
async function load(tab = ST.tab) {
  if (ST.phase !== "main") return;
  const set = (r, k, pick) => { if (r.ok) ST[k] = pick(r); else { ST[k] = ST[k] || (Array.isArray(ST[k]) ? [] : null); say(r.error.message, "bad"); } };
  if (ST.role !== "video" && (tab === "dashboard" || !ST.stats)) { const r = await API.dashboard(); if (r.ok) ST.stats = r.stats; else if (tab === "dashboard") say(r.error.message, "bad"); }
  if (tab === "reports") { const r = await API.reports(ST.reportStatus); set(r, "reports", (x) => x.reports); if (!r.ok) ST.reports = []; }
  if (tab === "concerns") { const r = await API.concerns(ST.concernStatus); set(r, "concerns", (x) => x.concerns); if (!r.ok) ST.concerns = []; }
  if (tab === "ai") { const r = await API.aiReports(ST.aiStatus); set(r, "aiReports", (x) => x.reports); if (!r.ok) ST.aiReports = []; }
  if (tab === "filter") { const [q, t] = await Promise.all([API.filterQueue(), API.filterTerms()]); ST.filterItems = q.ok ? q.items : []; ST.terms = t.ok ? t.terms : []; if (!q.ok) say(q.error.message, "bad"); }
  if (tab === "partners") { const r = await API.partnerOrgs(ST.orgStatus); ST.orgs = r.ok ? r.orgs : []; if (!r.ok) say(r.error.message, "bad"); }
  if (tab === "waitlist") { const r = await API.waitlist(ST.consentOnly); ST.waitlist = r.ok ? r.rows : []; if (!r.ok) say(r.error.message, "bad"); }
  if (tab === "audit") { const r = await API.audit(200, ST.auditTarget || null); ST.audit = r.ok ? r.items : []; if (!r.ok) say(r.error.message, "bad"); }
  if (tab === "insights") { if (flagOn("checkins")) OUT.load(); return INS.load(); }
  if (tab === "backers") return BKS.load();
  if (tab === "pilot") return PIL.load();
  if (OPS.views[tab]) return OPS.load(tab);
  if (RT.views[tab]) return RT.load(tab);
  if (DIR.views[tab]) return DIR.load(tab);
  if (KO.views[tab]) return KO.load(tab);
  if (MTS.views[tab]) return MTS.load(tab);
  if (RF.views[tab]) return RF.load(tab);
  if (P2.views[tab]) return P2.load(tab);
  if (QA.views[tab]) return QA.load(tab);
  if (VID.views[tab]) return VID.load(tab);
  if (RS.views[tab]) return RS.load(tab);
  if (CX.views[tab]) return CX.load(tab);
  if (LKA.views[tab]) return LKA.load(tab);
  render();
}
function go(tab) {
  if (!TABS.some((x) => x[0] === tab && tabOk(x))) tab = (TABS.find(tabOk) || ["dashboard"])[0];
  ST.tab = tab; say("");
  if (tab === "reports") ST.reports = null; if (tab === "concerns") ST.concerns = null; if (tab === "ai") ST.aiReports = null; if (tab === "filter") ST.filterItems = null;
  if (tab === "partners") ST.orgs = null; if (tab === "waitlist") ST.waitlist = null; if (tab === "audit") ST.audit = null; if (tab === "backers") BKS.reset();
  OPS.reset(tab); RT.reset(tab); DIR.reset(tab); KO.reset(tab); MTS.reset(tab); RF.reset(tab); P2.reset(tab); QA.reset(tab); VID.reset(tab); RS.reset(tab); CX.reset(tab); LKA.reset(tab);
  try { history.replaceState(null, "", "#" + tab); } catch (e) { /* file: */ }
  render(); return load(tab);
}
async function afterSignIn() {
  ST.phase = "loading"; render();
  const r = await API.role();
  if (!r.ok && r.error.code !== "not_admin") { ST.phase = "denied"; say(r.error.message, "bad"); return render(); }
  ST.role = r.ok ? r.role : null;
  /* Video staff (flags.videoHub) may have no admin role: they get the Videos tab only. */
  if (flagOn("videoHub") && (await VID.loadStaff()) && !ST.role) ST.role = "video";
  if (!ST.role) { ST.phase = "denied"; return render(); }
  ST.phase = "main";
  const want = (location.hash || "").slice(1);
  await go(TABS.some(([id]) => id === want) ? want : "dashboard");
}

/* ---------- Actions ---------- */
const val = (id) => (($("#" + id) || {}).value || "").trim();
const findReport = (id) => (ST.reports || []).find((r) => r.id === id);
async function done(r, okMsg, reload = true) {
  if (!r.ok) { flash(r.error.message, "bad"); return false; }
  say(okMsg, "good"); ST.stats = null;
  if (reload) await load(); else render();
  return true;
}
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.hidden = true;   /* never a nameless link in the tab order */
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
async function reloadPerson() {
  if (!ST.person) return;
  const r = await API.findUser(ST.person.email, ST.lookup.reason || "Refresh after an action");
  ST.person = r.ok ? r.user || false : ST.person; render();
}
const ACTIONS = {
  again: () => { ST.sent = false; say(""); render(); },
  signout: async () => { await TRCloud.signOut(); Object.assign(ST, { user: null, role: null, phase: "signin", stats: null, reports: null, person: null, waitlist: null, audit: null, contact: {} }); say(""); render(); },
  reload: () => go(ST.tab),
  "r-hide": async (b) => {
    const a = await ask({ title: "Hide this meet-up", intro: "It disappears from every list except the organiser's, and nobody new can join. You can show it again later.", okLabel: "Hide meet-up" });
    if (a) await done(await API.reportAction(b.dataset.id, "hide_meetup", a.reason), "Meet-up hidden. The report is closed.");
  },
  "r-hide-qa": async (b) => {
    const x = (findReport(b.dataset.id) || {}).qa || {};
    const a = await ask({ title: x.answer ? "Hide this answer" : "Hide this question", intro: x.answer ? "The answer leaves the Q&A board. You can show it again from the Q&A tab." : "The question and its answers leave the Q&A board. You can show it again from the Q&A tab.", okLabel: "Hide" });
    if (a) await done(await API.reportAction(b.dataset.id, "hide_qa", a.reason), "Hidden on the board. The report is closed.");
  },
  "r-warn": async (b) => {
    const a = await ask({ title: "Warn " + ((findReport(b.dataset.id) || {}).reported || {}).first_name, intro: "Recorded on their account. It does not stop them using meet-ups. Write to them by email to tell them why.", okLabel: "Record warning" });
    if (a) await done(await API.reportAction(b.dataset.id, "warn", a.reason), "Warning recorded. Remember to email them.");
  },
  "r-suspend": async (b) => {
    const a = await ask({ title: "Suspend from meet-ups", intro: "They cannot list, set up or join meet-ups until it ends. Their upcoming meet-ups are cancelled and they leave the ones they joined.", okLabel: "Suspend",
      fields: [{ id: "days", label: "Days", type: "number", value: 7, min: 1, max: 365 }] });
    if (a) await done(await API.reportAction(b.dataset.id, "suspend", a.reason, { days: Number(a.values.days) }), "Suspended for " + Number(a.values.days) + " day(s). The report is closed.");
  },
  "r-ban": async (b) => {
    const a = await ask({ title: "Ban from meet-ups", intro: "Permanent until lifted on appeal. It also applies if they delete the account and sign up again with the same email. Their upcoming meet-ups are cancelled.", okLabel: "Ban", danger: true, confirmWord: "BAN" });
    if (a) await done(await API.reportAction(b.dataset.id, "ban", a.reason, { confirm: a.confirm }), "Banned from meet-ups. The report is closed.");
  },
  "r-dismiss": async (b) => {
    const a = await ask({ title: "Dismiss this report", intro: "Nothing is done to anyone. Say why, for the record (and in case of an appeal).", okLabel: "Dismiss" });
    if (a) await done(await API.reportAction(b.dataset.id, "dismiss", a.reason), "Report dismissed.");
  },
  lift: async (b) => {
    const a = await ask({ title: "Lift this suspension or ban", intro: "For example after an appeal. They can use meet-ups again straight away.", okLabel: "Lift" });
    if (!a) return;
    const r = await API.liftSanction(b.dataset.id, a.reason);
    if (await done(r, "Lifted.", ST.tab !== "people") && ST.tab === "people") await reloadPerson();
  },
  contact: async (b) => {
    const a = await ask({ title: "Show their email address", intro: "Use it only to write to them about this report (a warning, an appeal). Viewing it is recorded.", okLabel: "Show email", reasonHint: "Why you need to write to them." });
    if (!a) return;
    const r = await API.contactEmail(b.dataset.user, a.reason);
    if (!r.ok) return flash(r.error.message, "bad");
    ST.contact[b.dataset.user] = r.email; render();
  },
  "c-actioned": async (b) => { const a = await ask({ title: "Close: action taken", intro: "Say what was done.", okLabel: "Close" }); if (a) await done(await API.concernAction(b.dataset.id, "actioned", a.reason), "Concern closed."); },
  "c-reviewed": async (b) => { const a = await ask({ title: "Close: nothing to do", intro: "Say why nothing needs doing.", okLabel: "Close" }); if (a) await done(await API.concernAction(b.dataset.id, "reviewed", a.reason), "Concern closed."); },
  "ai-actioned": async (b) => { const a = await ask({ title: "Close: action taken", intro: "Say what was changed.", okLabel: "Close" }); if (a) await done(await API.aiReportAction(b.dataset.id, "actioned", a.reason), "Report closed."); },
  "ai-reviewed": async (b) => { const a = await ask({ title: "Close: nothing to do", intro: "Say why nothing needs doing.", okLabel: "Close" }); if (a) await done(await API.aiReportAction(b.dataset.id, "reviewed", a.reason), "Report closed."); },
  "f-approve": async (b) => { const a = await ask({ title: "Approve this meet-up", intro: "It stays listed.", okLabel: "Approve" }); if (a) await done(await API.filterDecision(b.dataset.id, "approve", a.reason), "Approved."); },
  "f-hide": async (b) => { const a = await ask({ title: "Hide this meet-up", intro: "It disappears from every list except the organiser's.", okLabel: "Hide" }); if (a) await done(await API.filterDecision(b.dataset.id, "hide", a.reason), "Meet-up hidden."); },
  "p-verify": async (b) => {
    const a = await ask({ title: "Verify this organisation", intro: "Its invite links start working. Say what you checked (for example the register and number).", okLabel: "Verify" });
    if (a) await done(await API.verifyPartner(b.dataset.id, "verified", a.reason), "Verified.");
  },
  "p-reject": async (b) => {
    const a = await ask({ title: "Reject this organisation", intro: "It cannot invite people. The note is shown to the organisation in its portal.", okLabel: "Reject",
      fields: [{ id: "note", label: "Note for the organisation", type: "textarea", hint: "Shown to them. Be brief and say what they can do." }] });
    if (a) await done(await API.verifyPartner(b.dataset.id, "rejected", a.reason, a.values.note), "Rejected.");
  },
  "p-pending": async (b) => { const a = await ask({ title: "Set back to pending", okLabel: "Set to pending" }); if (a) await done(await API.verifyPartner(b.dataset.id, "pending", a.reason), "Set back to pending."); },
  "p-plan": async (b) => {
    const o = (ST.orgs || []).find((x) => x.id === b.dataset.id) || {};
    const a = await ask({ title: "Change plan or seats", okLabel: "Save", reasonHint: "For example the invoice number or the agreement.", fields: [
      { id: "plan", label: "Plan", type: "select", value: o.plan, options: PLAN_IDS().map((id) => { const p = ST.plans.find((x) => x.id === id); return [id, p ? `${id} (£${p.price_per_year} a year, ${p.seats} seats, ${p.invites_per_year} invites)` : id]; }) },
      { id: "until", label: "Paid until (leave empty for no end date)", type: "date", value: o.plan_until || "" },
      { id: "seats", label: "Staff seats (leave empty for the plan's)", type: "number", value: o.seats_override || "", min: 1, max: 1000 }] });
    if (a) await done(await API.partnerPlan(b.dataset.id, a.values.plan, a.values.until || null, a.values.seats, a.reason), "Plan saved.");
  },
  "u-grant": async (b) => {
    const a = await ask({ title: "Grant a " + b.dataset.pass + " pass", intro: "For support: a goodwill pass, or a purchase that did not arrive. Recorded as granted by an admin.", okLabel: "Grant" });
    if (!a) return; const r = await API.grantPass(ST.person.id, b.dataset.pass, a.reason);
    if (r.ok) { say("Pass granted.", "good"); await reloadPerson(); } else flash(r.error.message, "bad");
  },
  "u-revokepass": async (b) => {
    const a = await ask({ title: "Revoke this pass", intro: "They lose access to paid content at the next check. This does not refund money.", okLabel: "Revoke", danger: true, confirmWord: "REVOKE" });
    if (!a) return; const r = await API.revokePass(b.dataset.id, a.reason, a.confirm);
    if (r.ok) { say("Pass revoked.", "good"); await reloadPerson(); } else flash(r.error.message, "bad");
  },
  "u-revokecert": async (b) => {
    const code = b.dataset.code, norm = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const a = await ask({ title: "Revoke certificate " + code, intro: "Anyone checking it will see that it is not valid.", okLabel: "Revoke certificate", danger: true, confirmWord: code,
      confirmLabel: html`Type the certificate code <b>${code}</b> to confirm`, confirmMatch: (v) => norm(v) === norm(code) });
    if (!a) return; const r = await API.revokeCertificate(code, a.reason, a.confirm);
    if (r.ok) { say("Certificate revoked.", "good"); await reloadPerson(); } else flash(r.error.message, "bad");
  },
  "u-export": async () => {
    const u = ST.person;
    const a = await ask({ title: "Export their data", intro: "Downloads everything stored about them as JSON, for a subject access request. Send it to them securely and do not keep copies.", okLabel: "Download", reasonHint: "The request reference and how they asked." });
    if (!a) return; const r = await API.exportUser(u.id, a.reason);
    if (!r.ok) return flash(r.error.message, "bad");
    download(`pawprentice-data-${u.id.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(r.data, null, 2), "application/json");
    flash("Data exported. The download is recorded in the audit log.", "good");
  },
  "u-delete": async () => {
    const u = ST.person;
    const a = await ask({ title: "Delete this account", intro: html`Deletes <b>${u.email}</b> and everything about them, through the same path as "Delete my account" in the app. This cannot be undone.`, okLabel: "Delete account", danger: true,
      confirmWord: u.email, confirmLabel: html`Type their email address <b>${u.email}</b> to confirm`, confirmMatch: (v) => v.toLowerCase() === u.email.toLowerCase(), reasonHint: "The erasure request reference, or the report." });
    if (!a) return; const r = await API.deleteUser(u.id, a.reason, a.confirm, u.email);
    if (!r.ok) return flash(r.error.message, "bad");
    ST.person = null; ST.lookup.email = ""; say("Account deleted.", "good"); render();
  },
  "w-csv": async () => {
    const out = waitlistCsv(ST.waitlist || []);
    const a = await ask({ title: "Download the waitlist", intro: `${out.rows} people who agreed to marketing emails (duplicates removed). Keep the file safe and delete it after use.`, okLabel: "Download", reasonHint: "What it is for, e.g. \"Launch email\"." });
    if (!a) return;
    const r = await API.logExport("waitlist_csv", out.rows, a.reason);
    if (!r.ok) return flash(r.error.message, "bad");
    download("pawprentice-waitlist-marketing-" + new Date().toISOString().slice(0, 10) + ".csv", out.text, "text/csv;charset=utf-8");
    flash("Downloaded " + out.rows + " row(s). The download is recorded in the audit log.", "good");
  }
};
Object.assign(ACTIONS, INS.actions, PIL.actions, BKS.actions, OUT.actions);
Object.assign(ACTIONS, OPS.actions, { signout: ((out) => async (b) => { OPS.clear(); return out(b); })(ACTIONS.signout) });
Object.assign(ACTIONS, RT.actions, { signout: ((out) => async (b) => { RT.clear(); return out(b); })(ACTIONS.signout) });
Object.assign(ACTIONS, DIR.actions, { signout: ((out) => async (b) => { DIR.clear(); return out(b); })(ACTIONS.signout) });
Object.assign(ACTIONS, EXP.actions);
Object.assign(ACTIONS, KO.actions, { signout: ((out) => async (b) => { KO.clear(); return out(b); })(ACTIONS.signout) });
Object.assign(ACTIONS, MTS.actions, { signout: ((out) => async (b) => { MTS.clear(); return out(b); })(ACTIONS.signout) });
Object.assign(ACTIONS, RF.actions, { signout: ((out) => async (b) => { RF.clear(); return out(b); })(ACTIONS.signout) });
Object.assign(ACTIONS, P2.actions, { signout: ((out) => async (b) => { P2.clear(); return out(b); })(ACTIONS.signout) });
Object.assign(ACTIONS, QA.actions, { signout: ((out) => async (b) => { QA.clear(); return out(b); })(ACTIONS.signout) });
Object.assign(ACTIONS, VID.actions, { signout: ((out) => async (b) => { VID.clear(); return out(b); })(ACTIONS.signout) });
Object.assign(ACTIONS, RS.actions, { signout: ((out) => async (b) => { RS.clear(); return out(b); })(ACTIONS.signout) });
Object.assign(ACTIONS, { signout: ((out) => async (b) => { CX.clear(); return out(b); })(ACTIONS.signout) });
Object.assign(ACTIONS, { signout: ((out) => async (b) => { LKA.clear(); return out(b); })(ACTIONS.signout) });
const FORMS = {
  signin: async () => {
    if (!ST.sent) {
      ST.email = val("a-email"); flash("Sending…");
      const r = await TRCloud.signIn(ST.email);
      if (!r.ok) return flash(r.error.message, "bad");
      ST.sent = true; say(""); return render();
    }
    const r = await TRCloud.verifyCode(ST.email, val("a-code"));
    if (!r.ok) return flash(r.error.message, "bad");
    ST.sent = false; say(""); ST.user = r.user || TRCloud.user(); await afterSignIn();
  },
  note: async (f) => {
    const kind = f.dataset.kind, id = f.dataset.id, text = $("textarea", f).value.trim(), noteKind = $("select", f).value;
    const r = await API.addNote(kind, id, text, noteKind);
    await done(r, noteKind === "escalation" ? "Escalation recorded." : "Note added.");
  },
  filtertest: async () => { const text = val("ft-text"); const r = await API.testFilter(text); if (!r.ok) return flash(r.error.message, "bad"); ST.filterTest = Object.assign({ text }, r); render(); },
  lookup: async () => {
    ST.lookup = { email: val("u-email"), reason: val("u-reason") };
    const r = await API.findUser(ST.lookup.email, ST.lookup.reason);
    if (!r.ok) { ST.person = null; return flash(r.error.message, "bad"); }
    ST.person = r.user || false; say(""); render();
  },
  audit: async () => { ST.auditTarget = val("au-target"); ST.audit = null; render(); await load("audit"); }
};
Object.assign(FORMS, INS.forms, PIL.forms, BKS.forms);
Object.assign(FORMS, OPS.forms);
Object.assign(FORMS, DIR.forms);
Object.assign(FORMS, EXP.forms);
Object.assign(FORMS, KO.forms);
Object.assign(FORMS, RF.forms);
Object.assign(FORMS, VID.forms);
Object.assign(FORMS, RS.forms);
/* From the Support inbox: the person's record in People, looked up with the reason given there (recorded). */
async function openPerson(email, reason) {
  ST.lookup = { email, reason }; ST.person = null;
  await go("people");
  const r = await API.findUser(email, reason);
  if (!r.ok) return flash(r.error.message, "bad");
  ST.person = r.user || false; render();
}
function onChange(e) {
  const el = e.target;
  if (ST.tab === "backers" && BKS.onChange(el)) return;
  if (OPS.onChange(el)) return;
  if (DIR.onChange(el)) return;
  if (ST.tab === "insights" && EXP.onChange(el)) return;
  if (ST.tab === "campaign" && KO.onChange(el)) return;
  if (MTS.onChange(el)) return;
  if (ST.tab === "referrals" && RF.onChange(el)) return;
  if (ST.tab === "qa" && QA.onChange(el)) return;
  if (ST.tab === "videos" && VID.onChange(el)) return;
  if (ST.tab === "research" && RS.onChange(el)) return;
  if (el.id === "r-status") { ST.reportStatus = el.value; ST.reports = null; render(); load("reports"); }
  if (el.id === "c-status") { ST.concernStatus = el.value; ST.concerns = null; render(); load("concerns"); }
  if (el.id === "ai-status") { ST.aiStatus = el.value; ST.aiReports = null; render(); load("ai"); }
  if (el.id === "o-status") { ST.orgStatus = el.value; ST.orgs = null; render(); load("partners"); }
  if (el.id === "w-consent") { ST.consentOnly = el.checked; ST.waitlist = null; render(); load("waitlist"); }
}

/* ---------- Start-up ---------- */
/* Below 760 px a table scrolls sideways on its own (admin.css). One that scrolls can be reached and scrolled by
   keyboard (2.1.1; axe's scrollable-region-focusable): tabindex 0 while it scrolls, taken away when it fits. Run after
   every change to the page (each tab draws its own tables) and on resize. */
function scrollTables() {
  for (const t of document.querySelectorAll("#main .atable, #main .ascroll")) {
    const scrolls = t.scrollWidth > t.clientWidth + 1;
    if (scrolls && !t.hasAttribute("tabindex")) t.setAttribute("tabindex", "0");
    else if (!scrolls && t.getAttribute("tabindex") === "0") t.removeAttribute("tabindex");
  }
}
let scrollTablesQueued = false;
const queueScrollTables = () => { if (scrollTablesQueued) return; scrollTablesQueued = true; requestAnimationFrame(() => { scrollTablesQueued = false; scrollTables(); }); };
async function start() {
  const main = $("#main");
  /* Straight after each change (a MutationObserver callback runs before the next frame), so a table is never
     reachable-by-mouse-only for a frame: an accessibility check or a keyboard user can come in between. */
  if (main && window.MutationObserver) new MutationObserver(scrollTables).observe(main, { childList: true, subtree: true });
  window.addEventListener("resize", queueScrollTables);
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-act], [data-tab]"); if (!b || b.disabled) return;
    if (b.dataset.tab) { e.preventDefault(); return go(b.dataset.tab); }
    const fn = ACTIONS[b.dataset.act]; if (fn) { e.preventDefault(); fn(b); }
  });
  document.addEventListener("submit", (e) => { const f = e.target.closest("form[data-form]"); if (!f) return; e.preventDefault(); const fn = FORMS[f.dataset.form]; if (fn) fn(f); });
  document.addEventListener("change", onChange);
  if (!window.TRCloud || !TRCloud.enabled || !API.enabled) { ST.phase = "noaccounts"; return render(); }
  fetch("../data/partner-plans.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((j) => { ST.plans = (j && j.plans) || []; }).catch(() => {});
  render();
  TRCloud.onChange((u) => { ST.user = u; if (!u && ST.phase !== "signin") { ST.phase = "signin"; ST.role = null; render(); } });
  const r = await TRCloud.init();
  if (r.linkError) say(r.linkError.message, "bad");
  ST.user = r.ok ? r.user : null;
  if (!ST.user) { ST.phase = "signin"; return render(); }
  await afterSignIn();
}
start();
