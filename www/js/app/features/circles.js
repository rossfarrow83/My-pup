/* Puppy prep circles (meet-ups). Hidden unless accounts are switched on. */
import { onAfterRender, registerClick } from "../core/registry.js";
import { render } from "../core/router.js";
import { S, save } from "../core/state.js";
import { $, esc } from "../core/ui.js";
import { track } from "../core/util.js";
import { cloudOn } from "./account.js";
import { CONTACT_MSG, areaKey, hasContact } from "./local.js";

/* Puppy prep circles. The guidance always shows; finding and joining meet-ups needs accounts (TRCloud.enabled). */
export const CONDUCT_VERSION = "2026-12";
export const CONDUCT = [
  "Meet only in a busy public place, such as a cafe, library, community hall or park. Never at a home.",
  "Everyone must be 18 or over.",
  "First names only. Do not ask for or share phone numbers, addresses or social media in the app.",
  "Nothing for sale. No selling puppies, dogs, products or services.",
  "For walks: only puppies whose vet says they are ready. Leads on unless the area is secure and everyone agrees. Pick up after the dogs.",
  "Keep it small and short. Cancel in the app if plans change.",
  "Be kind. Nobody has to share more than they want to. Report anything that worries you."
];
export const FORMATS = { before: "Before your puppy", walk: "Puppy walks and play" };
export const REASONS = [["unsafe", "Something felt unsafe"], ["home_address", "It is at a home, or asks for one"], ["contact_details", "Asks for or shares contact details"], ["under_18", "Someone may be under 18"], ["harassment", "Harassment or abuse"], ["dog_welfare", "Worried about a dog's welfare"], ["spam", "Selling, or spam"], ["other", "Something else"]];
export let comm = { profile: undefined, list: null, listArea: "", loading: false, busy: false, msg: "", create: false, report: null };

export function circlesHtml() {
  return `<div class="card" id="circles"><h3>Puppy prep circles</h3><p class="small">Small meet-ups with other people getting ready for a puppy. Two kinds:</p>
    <div class="fmt" id="fmt-before"><h4>${FORMATS.before}</h4><p class="small">No dogs. Meet in a cafe, library or community hall. Share checklists, compare notes on breeders and rescues, and try the app together. An hour is plenty.</p></div>
    <div class="fmt" id="fmt-walk"><h4>${FORMATS.walk}</h4><p class="small">Only for puppies whose vet says they are ready to go out and meet other dogs. Public open spaces, small groups, short sessions.</p>
      <ul class="small rules-list"><li>Lead on, unless you are in a secure, fenced area.</li><li>Read the dogs. Lip licking, yawning or turning away means "give me space". Take a break.</li><li>Ask before your puppy says hello to another dog. Give space to dogs and people who want it.</li><li>Pick up after your dog.</li><li>Ask before giving treats to someone else's dog.</li></ul></div>
    <details><summary>Staying safe</summary><ul class="small rules-list"><li>Adults only (18 or over).</li><li>Public places only. Never meet at someone's home, and never give out your address.</li><li>First names only. Keep phone numbers and addresses out of the app.</li><li>Tell someone where you are going.</li><li>Leave if you feel uneasy, and report it.</li></ul></details>
    ${cloudOn() ? meetupsHtml() : `<p class="note" id="circles-off">Finding and joining meet-ups in the app is not switched on yet.</p>`}</div>`;
}
export const commMsg = () => `<p class="small" id="comm-msg" role="status" aria-live="polite">${esc(comm.msg)}</p>`;
export function meetupsHtml() {
  if (!TRCloud.user()) return `<p class="small">Sign in to see meet-ups near you.</p><button class="btn ghost" data-go="me">Sign in on the Me tab</button>`;
  const P = comm.profile;
  if (P === undefined) return `<p class="small">Loading...</p>${commMsg()}`;
  if (!P || !P.adult_confirmed || !P.first_name) return `<div id="comm-gate" class="stack"><h4>Before you join</h4><p class="small">Meet-ups are for adults. Only your first name is shown, and only to people who join the same meet-up.</p>
    <label for="comm-first">Your first name</label><input type="text" id="comm-first" maxlength="30" autocomplete="given-name" value="${esc((P && P.first_name) || (S.name || "").trim().split(/\s+/)[0] || "")}">
    <label class="check"><input type="checkbox" id="comm-adult"> I am 18 or over</label><button class="btn" data-mt="gate">Continue</button>${commMsg()}</div>`;
  if (!S.local.area) return `<p class="small">Add your area above to see meet-ups near you.</p>`;
  const list = comm.list && comm.listArea === S.local.area ? comm.list : null;
  return `<div id="meetups" class="stack"><div class="row"><h4 class="grow">Near ${esc(S.local.area)}</h4><button class="btn ghost" data-mt="new" aria-expanded="${comm.create}">Set up a meet-up</button></div>
    ${comm.create ? createHtml() : ""}${comm.report ? reportHtml() : ""}${commMsg()}
    ${list === null ? `<p class="small">Loading meet-ups...</p>` : list.length ? `<ul class="meetups">${list.map(meetupHtml).join("")}</ul>` : `<p class="small" id="no-meetups">No meet-ups near ${esc(S.local.area)} yet. You could set one up.</p>`}</div>`;
}
export const whenText = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
export function meetupHtml(m) {
  const off = m.status !== "open", full = m.going >= m.max_people;
  const people = m.joined && m.attendees ? `<ul class="people">${m.attendees.map((a) => `<li><span class="grow">${esc(a.first_name)}${a.organiser ? " (organiser)" : ""}${a.me ? " (you)" : ""}</span>${a.me ? "" : `<button class="linkbtn" data-mt="reportuser" data-id="${esc(m.id)}" data-att="${esc(a.id)}">Report</button><button class="linkbtn" data-mt="block" data-id="${esc(m.id)}" data-att="${esc(a.id)}">Block</button>`}</li>`).join("")}</ul>`
    : `<p class="small">${m.going} going. You'll see first names once you join.</p>`;
  const acts = off ? "" : m.mine ? `<button class="btn ghost" data-mt="cancel" data-id="${esc(m.id)}">Cancel meet-up</button>`
    : m.joined ? `<button class="btn ghost" data-mt="leave" data-id="${esc(m.id)}">Leave</button>` : `<button class="btn" data-mt="join" data-id="${esc(m.id)}" ${full ? "disabled" : ""}>${full ? "Full" : "Join"}</button>`;
  return `<li class="meetup" data-meetup="${esc(m.id)}"><div class="row"><b class="grow">${esc(m.title)}</b><span class="chip ${off ? "warn" : ""}">${off ? "Cancelled" : esc(FORMATS[m.format] || "")}</span></div>
    <p class="small">${esc(whenText(m.starts_at))}, ${m.duration_minutes} min · ${esc(m.venue)}, ${esc(m.area)} · up to ${m.max_people} people</p>${people}
    <div class="acts">${acts}${m.mine ? "" : `<button class="linkbtn" data-mt="reportmeetup" data-id="${esc(m.id)}">Report meet-up</button>${m.joined ? "" : `<button class="linkbtn" data-mt="block" data-id="${esc(m.id)}">Block organiser</button>`}`}</div></li>`;
}
export function createHtml() {
  const min = new Date(Date.now() + 2 * 3600e3), pad = (n) => String(n).padStart(2, "0");
  const local = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":00";
  return `<div class="stack sub" id="comm-create"><h4>Set up a meet-up</h4>
    <label for="mu-title">Title</label><input type="text" id="mu-title" maxlength="80" placeholder="Before your puppy: checklists and coffee">
    <label for="mu-format">Kind</label><select id="mu-format" class="sel"><option value="before">${FORMATS.before} (no dogs)</option><option value="walk">${FORMATS.walk}</option></select>
    <label for="mu-when">Date and time</label><input type="datetime-local" id="mu-when" value="${local(min)}">
    <label for="mu-mins">How long</label><select id="mu-mins" class="sel">${[30, 45, 60, 90, 120].map((n) => `<option value="${n}" ${n === 60 ? "selected" : ""}>${n} minutes</option>`).join("")}</select>
    <label for="mu-venue">Name of a public place</label><input type="text" id="mu-venue" maxlength="80" placeholder="For example: Leith Library, or the park's main gate">
    <p class="small"><b>Never a home address.</b> Use a named public place. No house numbers, phone numbers or links.</p>
    <label for="mu-area">Area</label><input type="text" id="mu-area" maxlength="40" value="${esc(S.local.area)}">
    <label for="mu-max">Most people, including you</label><select id="mu-max" class="sel">${Array.from({ length: 11 }, (x, i) => i + 2).map((n) => `<option value="${n}" ${n === 6 ? "selected" : ""}>${n}</option>`).join("")}</select>
    <details open><summary>Organiser code of conduct</summary><ul class="small rules-list">${CONDUCT.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></details>
    <label class="check"><input type="checkbox" id="mu-conduct"> I agree to the organiser code of conduct</label>
    <button class="btn" data-mt="create">Create meet-up</button><button class="btn ghost" data-mt="new">Not now</button></div>`;
}
export function reportHtml() {
  const R = comm.report;
  return `<div class="stack sub" id="comm-report"><h4>${R.att ? "Report a person" : "Report this meet-up"}</h4><p class="small">A moderator reads every report. The person is not told who reported them.</p>
    <label for="rp-reason">What is wrong?</label><select id="rp-reason" class="sel">${REASONS.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("")}</select>
    <label for="rp-note">Anything else (optional)</label><textarea id="rp-note" maxlength="500" rows="3"></textarea>
    <button class="btn" data-mt="sendreport">Send report</button><button class="btn ghost" data-mt="closereport">Cancel</button></div>`;
}
/* Loads the profile and the area's meet-ups when the Local view shows them. */
export function localWire() {
  if (!cloudOn() || !TRCloud.user() || comm.loading) return;
  if (comm.profile === undefined) {
    comm.loading = true;
    TRCloud.getProfile().then((r) => { comm.loading = false; comm.profile = r.ok ? r.profile : null; if (!r.ok) comm.msg = r.error.message; if (S.view === "local") render(); });
    return;
  }
  if (comm.profile && comm.profile.adult_confirmed && comm.profile.first_name && S.local.area && comm.listArea !== S.local.area) loadMeetups();
}
export function loadMeetups() {
  const area = S.local.area; comm.loading = true; comm.listArea = area; comm.list = null;
  return TRCloud.listMeetups(area).then((r) => {
    comm.loading = false;
    if (area !== S.local.area) { if (S.view === "local") render(); return; }   /* the area changed meanwhile: load the new one */
    comm.list = r.ok ? r.meetups : []; if (!r.ok) comm.msg = r.error.message;
    if (S.view === "local") { const y = $("#view").scrollTop; render(); $("#view").scrollTop = y; }
  });
}
export const val = (id) => (($("#" + id) || {}).value || "").trim();
export async function commDo(kind, id, att) {
  if (!cloudOn() || comm.busy) return;
  const say = (m) => { comm.msg = m; const el = $("#comm-msg"); if (el) el.textContent = m; };
  const keep = (sel) => { const y = $("#view").scrollTop; render(); $("#view").scrollTop = y; const f = sel && $(sel); if (f) f.focus(); };
  if (kind === "new") { comm.create = !comm.create; comm.report = null; comm.msg = ""; return keep(comm.create ? "#mu-title" : "[data-mt=new]"); }
  if (kind === "closereport") { comm.report = null; comm.msg = ""; return keep(); }
  if (kind === "reportmeetup" || kind === "reportuser") { comm.report = { id, att: kind === "reportuser" ? att : null }; comm.create = false; comm.msg = ""; return keep("#rp-reason"); }
  let r = { ok: true }, reload = false;
  comm.busy = true;
  try {
    switch (kind) {
      case "gate": {
        const first = val("comm-first").split(/\s+/)[0] || "", adult = !!($("#comm-adult") || {}).checked;
        if (!adult) { say("Puppy prep circles are for adults only. Everything else in the app is open to you."); return; }
        if (!/^[\p{L}'-]{1,30}$/u.test(first)) { say("Add your first name, using letters only."); return; }
        const P = comm.profile || {};
        say("Saving...");
        r = await TRCloud.saveProfile({ first_name: first, nation: P.nation || S.nation, plans_when: P.plans_when || null, adult_confirmed: true });
        if (r.ok) { comm.profile = Object.assign({}, P, { first_name: first, adult_confirmed: true }); comm.msg = ""; comm.listArea = ""; }
        break;
      }
      case "create": {
        const m = { title: val("mu-title"), format: val("mu-format"), starts_at: new Date(val("mu-when")), duration_minutes: +val("mu-mins"), venue: val("mu-venue"), area: areaKey(val("mu-area")), max_people: +val("mu-max") };
        if (!($("#mu-conduct") || {}).checked) { say("Please read and accept the organiser code of conduct first."); return; }
        if (m.title.length < 3 || m.venue.length < 3) { say("Add a title and the name of a public place."); return; }
        if (m.area.length < 2) { say("Add the area: a postcode district or a town."); return; }
        if (hasContact(m.title) || hasContact(m.venue) || hasContact(m.area)) { say(CONTACT_MSG); return; }
        if (isNaN(m.starts_at) || m.starts_at < Date.now() + 3600e3) { say("Pick a time at least an hour from now."); return; }
        say("Creating...");
        r = await TRCloud.createMeetup(Object.assign(m, { conduct_version: CONDUCT_VERSION }));
        if (r.ok) { comm.create = false; comm.msg = "Your meet-up is listed. You can cancel it at any time."; S.local.conduct = CONDUCT_VERSION; reload = true; track("meetup_created", { format: m.format }); }
        break;
      }
      case "join": say("Joining..."); r = await TRCloud.joinMeetup(id); if (r.ok) { comm.msg = "You've joined. You can now see who is going."; S.local.circle = true; reload = true; track("meetup_joined"); } break;
      case "leave": say("Leaving..."); r = await TRCloud.leaveMeetup(id); if (r.ok) { comm.msg = "You've left the meet-up."; reload = true; } break;
      case "cancel": if (!window.confirm("Cancel this meet-up? People who joined will see it is cancelled.")) return;
        say("Cancelling..."); r = await TRCloud.cancelMeetup(id); if (r.ok) { comm.msg = "Meet-up cancelled."; reload = true; } break;
      case "block": if (!window.confirm("Block this person? You will stop seeing each other's meet-ups. They are not told.")) return;
        say("Blocking..."); r = await TRCloud.blockUser(id, att || null); if (r.ok) { comm.msg = "Blocked. You won't see each other's meet-ups."; reload = true; } break;
      case "sendreport": {
        const R = comm.report; if (!R) return;
        const reason = val("rp-reason"), note = val("rp-note");
        say("Sending...");
        r = R.att ? await TRCloud.reportUser(R.id, R.att, reason, note) : await TRCloud.reportMeetup(R.id, reason, note);
        if (r.ok) { comm.report = null; comm.msg = "Thank you. A moderator will look at your report."; track("report_sent", { kind: R.att ? "person" : "meetup" }); }
        break;
      }
    }
  } finally { comm.busy = false; }
  if (r && !r.ok) { comm.msg = r.error.message; if (r.error.code === "adult_required" || r.error.code === "name_required") comm.profile = null; }
  save();
  if (reload) { comm.listArea = ""; await loadMeetups(); }
  keep();
}
registerClick((d) => d.mt, (d, b, e) => {
  return commDo(d.mt, d.id, d.att);
}, 10);
onAfterRender(() => { if (S.view === "local") localWire(); }, 57);
