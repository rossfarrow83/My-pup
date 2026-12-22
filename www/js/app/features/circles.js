/* Puppy prep circles (meet-ups). Only with the meetups flag on (www/config.js); finding and joining also need accounts.
   main.js loads it with later(on("meetups"), ..., { after: true }); what the modules that always load share with it
   (the flag, comm, the card's slot in Near you) is in circles-state.js. */
import { addStrings, onContent } from "../core/content.js";
import { formatDateTime, t } from "../core/i18n.js";
import { onAfterRender, registerClick } from "../core/registry.js";
import { render } from "../core/router.js";
import { S, save } from "../core/state.js";
import { $, esc } from "../core/ui.js";
import { track } from "../core/util.js";
import { cloudOn } from "./account.js";
import { circlesSlot, comm, meetupsOn } from "./circles-state.js";
import { CONTACT_MSG, areaKey, hasContact, val } from "./local.js";
export { comm, meetupsOn, val };

/* Puppy prep circles. The guidance always shows; finding and joining meet-ups needs accounts (TRCloud.enabled). */
export const CONDUCT_VERSION = "2026-12";
export const CONDUCT = [];
export const FORMATS = {};
export const REASONS = [];
/* Its wording (circles.*; features/meetups/index.js, which imports this, uses some too), not in strings.json. */
addStrings("circles");
onContent("local", (c) => {
  CONDUCT.push(...c.conduct.map((x) => x.text));
  for (const x of c.formats) FORMATS[x.id] = x.label;
  REASONS.push(...c.reasons.map((x) => [x.id, x.label]));
});
/* Meet-ups, second version (features/meetups/index.js, loaded only with the meetups flag; docs/meetups.md) fills these
   in: top (notices, my meet-ups), gate (the organiser step instead of the form), form (venue type, town), item and acts
   (one meet-up), createCheck, created, do (its own buttons), wire and loaded. Without it, everything is as before. */
export const circlesExt = {};
const ext = (name, ...a) => (typeof circlesExt[name] === "function" ? circlesExt[name](...a) : null);

export function circlesHtml() {
  if (!meetupsOn()) return "";
  return `<div class="card" id="circles"><h3>${t("circles.puppy_prep_circles")}</h3><p class="small">${t("circles.small_meet_ups_with_other")}</p>
    <div class="fmt" id="fmt-before"><h4>${FORMATS.before}</h4><p class="small">${t("circles.no_dogs_meet_in_a")}</p></div>
    <div class="fmt" id="fmt-walk"><h4>${FORMATS.walk}</h4><p class="small">${t("circles.only_for_puppies_whose_vet")}</p>
      <ul class="small rules-list"><li>${t("circles.lead_on_unless_you_are")}</li><li>${t("circles.read_the_dogs_lip_licking")}</li><li>${t("circles.ask_before_your_puppy_says")}</li><li>${t("circles.pick_up_after_your_dog")}</li><li>${t("circles.ask_before_giving_treats_to")}</li></ul></div>
    <details><summary>${t("circles.staying_safe")}</summary><ul class="small rules-list"><li>${t("circles.adults_only_18_or_over")}</li><li>${t("circles.public_places_only_never_meet")}</li><li>${t("circles.first_names_only_keep_phone")}</li><li>${t("circles.tell_someone_where_you_are")}</li><li>${t("circles.leave_if_you_feel_uneasy")}</li></ul></details>
    <p class="small" id="circles-support"><a class="linkrow" href="support.html">${t("circles.report_a_concern")}</a></p>
    ${cloudOn() ? meetupsHtml() : `<p class="note" id="circles-off">${t("circles.finding_and_joining_meet_ups")}</p>`}</div>`;
}
export const commMsg = () => `<p class="small" id="comm-msg" role="status" aria-live="polite">${esc(comm.msg)}</p>`;
export function meetupsHtml() {
  if (!TRCloud.user()) return `<p class="small">${t("circles.sign_in_to_see_meet")}</p><button class="btn ghost" data-go="me" data-me="acct">${t("circles.sign_in_on_the_me")}</button>`;
  const P = comm.profile;
  if (P === undefined) return `<p class="small">${t("circles.loading")}</p>${commMsg()}`;
  if (!P || !P.adult_confirmed || !P.first_name) return `<div id="comm-gate" class="stack"><h4>${t("circles.before_you_join")}</h4><p class="small">${t("circles.meet_ups_are_for_adults")}</p>
    <label for="comm-first">${t("circles.your_first_name")}</label><input type="text" id="comm-first" maxlength="30" autocomplete="given-name" value="${esc((P && P.first_name) || (S.name || "").trim().split(/\s+/)[0] || "")}">
    <label class="check"><input type="checkbox" id="comm-adult"> ${t("circles.i_am_18_or_over")}</label><button class="btn" data-mt="gate">${t("circles.continue")}</button>${commMsg()}</div>`;
  if (!S.local.area) return `<p class="small">${t("circles.add_your_area_above_to")}</p>`;
  const list = comm.list && comm.listArea === S.local.area ? comm.list : null;
  return `<div id="meetups" class="stack"><div class="row"><h4 class="grow">${t("circles.near", { area: esc(S.local.area) })}</h4><button class="btn ghost" data-mt="new" aria-expanded="${comm.create}">${t("circles.set_up_a_meet_up")}</button></div>
    ${ext("top") || ""}${comm.create ? ext("gate") || createHtml() : ""}${comm.report ? reportHtml() : ""}${commMsg()}
    ${list === null ? `<p class="small">${t("circles.loading_meet_ups")}</p>` : list.length ? `<ul class="meetups">${list.map(meetupHtml).join("")}</ul>` : `<p class="small" id="no-meetups">${t("circles.no_meet_ups_near_yet", { area: esc(S.local.area) })}</p>`}</div>`;
}
export const whenText = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : formatDateTime(d.getTime(), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
export function meetupHtml(m) {
  const off = m.status !== "open", full = m.going >= m.max_people;
  const people = m.joined && m.attendees ? `<ul class="people">${m.attendees.map((a) => `<li><span class="grow">${esc(a.first_name)}${a.organiser ? t("circles.organiser") : ""}${a.me ? t("circles.you") : ""}</span>${a.me ? "" : `<button class="linkbtn" data-mt="reportuser" data-id="${esc(m.id)}" data-att="${esc(a.id)}">${t("circles.report")}</button><button class="linkbtn" data-mt="block" data-id="${esc(m.id)}" data-att="${esc(a.id)}">${t("circles.block")}</button>`}</li>`).join("")}</ul>`
    : `<p class="small">${t("circles.going_youll_see_first_names", { going: m.going })}</p>`;
  const v2 = ext("acts", m);
  const acts = v2 != null ? v2 : off ? "" : m.mine ? `<button class="btn ghost" data-mt="cancel" data-id="${esc(m.id)}">${t("circles.cancel_meet_up")}</button>`
    : m.joined ? `<button class="btn ghost" data-mt="leave" data-id="${esc(m.id)}">${t("circles.leave")}</button>` : `<button class="btn" data-mt="join" data-id="${esc(m.id)}" ${full ? "disabled" : ""}>${full ? t("circles.full") : t("circles.join")}</button>`;
  return `<li class="meetup" data-meetup="${esc(m.id)}"><div class="row"><b class="grow">${esc(m.title)}</b><span class="chip ${off ? "warn" : ""}">${off ? t("circles.cancelled") : esc(FORMATS[m.format] || "")}</span></div>
    <p class="small">${t("circles.min_up_to_people", { v1: esc(whenText(m.starts_at)), count: m.duration_minutes, venue: esc(m.venue), area: esc(m.area), max_people: m.max_people })}</p>${ext("item", m) || ""}${people}
    <div class="acts">${acts}${m.mine ? "" : `<button class="linkbtn" data-mt="reportmeetup" data-id="${esc(m.id)}">${t("circles.report_meet_up")}</button>${m.joined ? "" : `<button class="linkbtn" data-mt="block" data-id="${esc(m.id)}">${t("circles.block_organiser")}</button>`}`}</div></li>`;
}
export function createHtml() {
  const min = new Date(Date.now() + 2 * 3600e3), pad = (n) => String(n).padStart(2, "0");
  const local = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":00";
  return `<div class="stack sub" id="comm-create"><h4>${t("circles.set_up_a_meet_up")}</h4>
    <label for="mu-title">${t("circles.title")}</label><input type="text" id="mu-title" maxlength="80" placeholder="${t("circles.before_your_puppy_checklists_and")}">
    <label for="mu-format">${t("circles.kind")}</label><select id="mu-format" class="sel"><option value="before">${t("circles.no_dogs", { before: FORMATS.before })}</option><option value="walk">${FORMATS.walk}</option></select>
    <label for="mu-when">${t("circles.date_and_time")}</label><input type="datetime-local" id="mu-when" value="${local(min)}">
    <label for="mu-mins">${t("circles.how_long")}</label><select id="mu-mins" class="sel">${[30, 45, 60, 90, 120].map((n) => `<option value="${n}" ${n === 60 ? "selected" : ""}>${t("circles.minutes", { count: n })}</option>`).join("")}</select>
    <label for="mu-venue">${t("circles.name_of_a_public_place")}</label><input type="text" id="mu-venue" maxlength="80" placeholder="${t("circles.for_example_leith_library_or")}">
    <p class="small"><b>${t("circles.never_a_home_address")}</b> ${t("circles.use_a_named_public_place")}</p>${ext("form") || ""}
    <label for="mu-area">${t("circles.area")}</label><input type="text" id="mu-area" maxlength="40" value="${esc(S.local.area)}">
    <label for="mu-max">${t("circles.most_people_including_you")}</label><select id="mu-max" class="sel">${Array.from({ length: 11 }, (x, i) => i + 2).map((n) => `<option value="${n}" ${n === 6 ? "selected" : ""}>${n}</option>`).join("")}</select>
    <details open><summary>${t("circles.organiser_code_of_conduct")}</summary><ul class="small rules-list">${CONDUCT.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></details>
    <label class="check"><input type="checkbox" id="mu-conduct"> ${t("circles.i_agree_to_the_organiser")}</label>
    <button class="btn" data-mt="create">${t("circles.create_meet_up")}</button><button class="btn ghost" data-mt="new">${t("circles.not_now")}</button></div>`;
}
export function reportHtml() {
  const R = comm.report;
  return `<div class="stack sub" id="comm-report"><h4>${R.att ? t("circles.report_a_person") : t("circles.report_this_meet_up")}</h4><p class="small">${t("circles.a_moderator_reads_every_report")}</p>
    <label for="rp-reason">${t("circles.what_is_wrong")}</label><select id="rp-reason" class="sel">${REASONS.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("")}</select>
    <label for="rp-note">${t("circles.anything_else_optional")}</label><textarea id="rp-note" maxlength="500" rows="3"></textarea>
    <button class="btn" data-mt="sendreport">${t("circles.send_report")}</button><button class="btn ghost" data-mt="closereport">${t("circles.cancel")}</button></div>`;
}
/* Loads the profile and the area's meet-ups when the Local view shows them. */
export function localWire() {
  if (!meetupsOn() || !cloudOn() || !TRCloud.user() || comm.loading) return;
  if (comm.profile === undefined) {
    comm.loading = true;
    TRCloud.getProfile().then((r) => { comm.loading = false; comm.profile = r.ok ? r.profile : null; if (!r.ok) comm.msg = r.error.message; if (S.view === "local") render(); });
    return;
  }
  if (comm.profile && comm.profile.adult_confirmed && comm.profile.first_name) ext("wire");
  if (comm.profile && comm.profile.adult_confirmed && comm.profile.first_name && S.local.area && comm.listArea !== S.local.area) loadMeetups();
}
export function loadMeetups() {
  const area = S.local.area; comm.loading = true; comm.listArea = area; comm.list = null;
  return TRCloud.listMeetups(area).then((r) => {
    comm.loading = false;
    if (area !== S.local.area) { if (S.view === "local") render(); return; }   /* the area changed meanwhile: load the new one */
    comm.list = r.ok ? r.meetups : []; if (!r.ok) comm.msg = r.error.message;
    ext("loaded");
    if (S.view === "local") { const y = $("#view").scrollTop; render(); $("#view").scrollTop = y; }
  });
}
export async function commDo(kind, id, att) {
  if (!cloudOn() || comm.busy) return;
  const say = (m) => { comm.msg = m; const el = $("#comm-msg"); if (el) el.textContent = m; };
  const keep = (sel) => { const y = $("#view").scrollTop; render(); $("#view").scrollTop = y; const f = sel && $(sel); if (f) f.focus(); };
  if (kind === "new") { comm.create = !comm.create; comm.report = null; comm.msg = ""; return keep(comm.create ? "#mu-title" : "[data-mt=new]"); }
  if (kind === "closereport") { comm.report = null; comm.msg = ""; return keep(); }
  if (circlesExt.do && await circlesExt.do(kind, id, att, { say, keep })) return;
  if (kind === "reportmeetup" || kind === "reportuser") { comm.report = { id, att: kind === "reportuser" ? att : null }; comm.create = false; comm.msg = ""; return keep("#rp-reason"); }
  let r = { ok: true }, reload = false;
  comm.busy = true;
  try {
    switch (kind) {
      case "gate": {
        const first = val("comm-first").split(/\s+/)[0] || "", adult = !!($("#comm-adult") || {}).checked;
        if (!adult) { say(t("circles.puppy_prep_circles_are_for")); return; }
        if (!/^[\p{L}'-]{1,30}$/u.test(first)) { say(t("circles.add_your_first_name_using")); return; }
        const P = comm.profile || {};
        say(t("circles.saving"));
        r = await TRCloud.saveProfile({ first_name: first, nation: P.nation || S.nation, plans_when: P.plans_when || null, adult_confirmed: true });
        if (r.ok) { comm.profile = Object.assign({}, P, { first_name: first, adult_confirmed: true }); comm.msg = ""; comm.listArea = ""; }
        break;
      }
      case "create": {
        const m = { title: val("mu-title"), format: val("mu-format"), starts_at: new Date(val("mu-when")), duration_minutes: +val("mu-mins"), venue: val("mu-venue"), area: areaKey(val("mu-area")), max_people: +val("mu-max") };
        if (!($("#mu-conduct") || {}).checked) { say(t("circles.please_read_and_accept_the")); return; }
        if (m.title.length < 3 || m.venue.length < 3) { say(t("circles.add_a_title_and_the")); return; }
        if (m.area.length < 2) { say(t("circles.add_the_area_a_postcode")); return; }
        if (hasContact(m.title) || hasContact(m.venue) || hasContact(m.area)) { say(CONTACT_MSG); return; }
        if (isNaN(m.starts_at) || m.starts_at < Date.now() + 3600e3) { say(t("circles.pick_a_time_at_least")); return; }
        const no = ext("createCheck", m); if (no) { say(no); return; }
        say(t("circles.creating"));
        r = await TRCloud.createMeetup(Object.assign(m, { conduct_version: CONDUCT_VERSION }));
        if (r.ok) { comm.create = false; comm.msg = ext("created", r) || t("circles.your_meet_up_is_listed"); S.local.conduct = CONDUCT_VERSION; reload = true; track("meetup_created", { format: m.format }); }
        break;
      }
      case "join": say(t("circles.joining")); r = await TRCloud.joinMeetup(id); if (r.ok) { comm.msg = t("circles.youve_joined_you_can_now"); S.local.circle = true; reload = true; track("meetup_joined"); } break;
      case "leave": say(t("circles.leaving")); r = await TRCloud.leaveMeetup(id); if (r.ok) { comm.msg = t("circles.youve_left_the_meet_up"); reload = true; } break;
      case "cancel": if (!window.confirm(t("circles.cancel_this_meet_up_people"))) return;
        say(t("circles.cancelling")); r = await TRCloud.cancelMeetup(id); if (r.ok) { comm.msg = t("circles.meet_up_cancelled"); reload = true; } break;
      case "block": if (!window.confirm(t("circles.block_this_person_you_will"))) return;
        say(t("circles.blocking")); r = await TRCloud.blockUser(id, att || null); if (r.ok) { comm.msg = t("circles.blocked_you_wont_see_each"); reload = true; } break;
      case "sendreport": {
        const R = comm.report; if (!R) return;
        const reason = val("rp-reason"), note = val("rp-note");
        say(t("circles.sending"));
        r = R.att ? await TRCloud.reportUser(R.id, R.att, reason, note) : await TRCloud.reportMeetup(R.id, reason, note);
        if (r.ok) { comm.report = null; comm.msg = t("circles.thank_you_a_moderator_will"); track("report_sent", { kind: R.att ? "person" : "meetup" }); }
        break;
      }
    }
  } finally { comm.busy = false; }
  if (r && !r.ok) { comm.msg = r.error.message; if (["adult_required", "name_required", "name_not_allowed"].includes(r.error.code)) comm.profile = null; }
  save();
  if (reload) { comm.listArea = ""; await loadMeetups(); }
  keep();
}
circlesSlot.html = circlesHtml;
registerClick((d) => d.mt, (d, b, e) => {
  return commDo(d.mt, d.id, d.att);
}, 10);
onAfterRender(() => { if (S.view === "local") localWire(); }, 57);
