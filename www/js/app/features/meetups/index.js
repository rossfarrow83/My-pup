/* Meet-ups, second version (meetups flag, off; docs/meetups.md). Loaded by main.js only with the flag on. It adds to
   the puppy prep circles card (circles.js, through circlesExt):
   - the organiser step before a first meet-up (account age, the first Road stops, the code of conduct; no ID documents)
   - a venue type from a short list of public places, the town, a map search link (never coordinates), daylight hours
   - waitlists, cancelling with a note, in-app notices (cancelled, a place came up, approved, rejected, taken down)
   - "Your meet-ups", with "Did everything go OK?" afterwards (a quick safety report), a calendar file with an alarm the
     day before, and phone reminders the day before where this phone already allows notifications (through
     features/notify, in its "meetups" category, when the nativePush flag is on).
   The database (0030_meetups2.sql) checks every rule again. With a cloud.js that has no second-version calls (an older
   copy), nothing here runs and the card is as before. */
import { addStrings } from "../../core/content.js";
import { formatDateTime, plainText, t } from "../../core/i18n.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { BRAND } from "../../core/brand.js";
import { CONDUCT, REASONS, circlesExt, comm, loadMeetups, val, whenText } from "../circles.js";
import { CONTACT_MSG, hasContact } from "../local.js";
import { STOPS, stopInfo } from "../road.js";
import { lnPlugin, notifyExt } from "../trial/reminders.js";
import { REMINDER_ID, REMINDER_MAX, VENUE_TYPES, icsFor, inDaylight, mapLink, reminderList, stopsInARow } from "./rules.js";

addStrings("meetups");

const v2 = () => typeof TRCloud !== "undefined" && TRCloud.enabled && typeof TRCloud.meetupRules === "function";
const X = { uid: null, rules: null, status: null, mine: null, notices: [], loading: false, cancel: null, checkin: null, cal: "" };
const reset = (uid) => Object.assign(X, { uid, rules: null, status: null, mine: null, notices: [], loading: false, cancel: null, checkin: null, cal: "" });
const venueLabel = (v) => (VENUE_TYPES.includes(v) ? t("meetups.venue." + v) : "");
const keepScroll = () => { if (S.view !== "local") return; const v = $("#view"), y = v ? v.scrollTop : 0; render(); if (v) v.scrollTop = y; };

/* ---------- Loading ---------- */
async function loadAll() {
  if (!v2() || X.loading) return;
  X.loading = true;
  try {
    const [rules, status, mine, notes] = await Promise.all([X.rules ? { ok: true, rules: X.rules } : TRCloud.meetupRules(), TRCloud.organiserStatus(), TRCloud.myMeetups(), TRCloud.meetupNotices()]);
    if (rules.ok) X.rules = rules.rules;
    if (status.ok) X.status = status.status;
    if (mine.ok) X.mine = mine.meetups;
    if (notes.ok) X.notices = notes.notices;
    if (!X.rules) X.rules = {};
  } finally { X.loading = false; }
  scheduleReminders();
  keepScroll();
}
circlesExt.wire = () => {
  if (!v2()) return;
  const u = TRCloud.user(), uid = u && u.id;
  if (uid !== X.uid) reset(uid);
  if (!X.rules && !X.loading) loadAll();
};
circlesExt.loaded = () => { if (v2() && X.rules) loadAll(); };

/* ---------- Phone reminders the day before ----------
   Only where this phone already allows notifications (the trial's or the companion's reminders asked); never asked for
   here. With the nativePush flag on, features/notify schedules them with every other reminder (notifyExt.submit): the
   "meetups" category, which the person can switch off in Me, quiet hours and the daily cap; a tap opens Near you.
   Without it, they are scheduled here as before. A cancelled meet-up drops out of the list (goingSoon), so its
   reminder is cancelled at the next load; the cancellation itself is an in-app notice (0030), never a push. */
let chain = Promise.resolve();
const reminderWords = { title: () => t("meetups.reminder.title"), body: (m) => t("meetups.reminder.body", { title: m.title, when: whenText(m.starts_at), venue: m.venue }) };
function scheduleReminders() {
  if (typeof notifyExt.submit === "function") {
    if (!X.mine) return;
    chain = chain.then(() => notifyExt.submit("meetups", reminderList(X.mine, reminderWords).map((x) => ({ id: x.id, at: x.at, win: 12 * 60, cat: "meetups", route: "local",
      title: x.title, body: x.body, extra: { meetup: x.meetup } })))).catch(() => { /* reminders are optional: never break meet-ups */ });
    return;
  }
  chain = chain.then(async () => {
    const ln = lnPlugin(); if (!ln || !X.mine) return;
    if (typeof ln.checkPermissions === "function") { const p = await ln.checkPermissions(); if (!p || p.display !== "granted") return; }
    let ids = [];
    if (typeof ln.getPending === "function") { const p = await ln.getPending(); ids = ((p && p.notifications) || []).map((n) => +n.id).filter((id) => id >= REMINDER_ID && id < REMINDER_ID + REMINDER_MAX); }
    if (ids.length && typeof ln.cancel === "function") await ln.cancel({ notifications: ids.map((id) => ({ id })) });
    const list = reminderList(X.mine, reminderWords);
    if (list.length) await ln.schedule({ notifications: list.map((x) => ({ id: x.id, title: x.title, body: x.body, schedule: { at: new Date(x.at), allowWhileIdle: true }, extra: { meetup: x.meetup } })) });
  }).catch(() => { /* reminders are optional: never break meet-ups */ });
}

/* ---------- Notices and "Your meet-ups" ---------- */
function noticeText(n) {
  const m = n.meetup || {}, title = esc(m.title || "");
  if (n.kind === "cancelled") return (n.by === "moderator" ? t("meetups.notice.cancelled_moderator", { title }) : t("meetups.notice.cancelled_organiser", { title }))
    + (m.cancel_note ? " " + t("meetups.notice.note", { note: esc(m.cancel_note) }) : "");
  if (n.kind === "promoted") return t("meetups.notice.promoted", { title, when: esc(whenText(m.starts_at)) });
  if (["approved", "rejected", "hidden"].includes(n.kind)) return t("meetups.notice." + n.kind, { title });
  return "";
}
function stateText(m) {
  if (m.status !== "open") return t("meetups.state.cancelled");
  if (m.approval === "pending") return t("meetups.state.pending");
  if (m.ended) return t("meetups.state.ended");
  if (m.on_waitlist) return t("meetups.state.waitlist", { position: m.waitlist_position || 1 });
  return m.mine ? t("meetups.state.organiser") : t("meetups.state.going");
}
function checkinHtml(m) {
  if (m.checkin) return `<p class="small">${m.checkin === "ok" ? t("meetups.checkin.thanks") : t("meetups.checkin.reported")}</p>`;
  if (!m.checkin_open) return "";
  if (X.checkin === m.id) return `<div class="stack sub" id="mu-ck"><h4>${t("meetups.checkin.what_happened")}</h4><p class="small">${t("meetups.checkin.report_intro")}</p>
    <label for="mu-ck-reason">${t("circles.what_is_wrong")}</label><select id="mu-ck-reason" class="sel">${REASONS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select>
    <label for="mu-ck-note">${t("circles.anything_else_optional")}</label><textarea id="mu-ck-note" maxlength="500" rows="3"></textarea>
    <p class="small">${t("meetups.checkin.danger")}</p>
    <div class="acts"><button class="btn" data-mt="checkinsend" data-id="${esc(m.id)}">${t("circles.send_report")}</button><button class="btn ghost" data-mt="checkinclose">${t("circles.cancel")}</button></div></div>`;
  return `<div class="mu-checkin" role="group" aria-label="${esc(t("meetups.checkin.question_plain", { title: m.title }))}"><p class="small"><b>${t("meetups.checkin.question", { title: esc(m.title) })}</b></p>
    <div class="acts"><button class="btn" data-mt="checkinok" data-id="${esc(m.id)}">${t("meetups.checkin.yes")}</button><button class="btn ghost" data-mt="checkinno" data-id="${esc(m.id)}">${t("meetups.checkin.no")}</button></div></div>`;
}
function mineHtml(m) {
  const going = m.joined && m.status === "open" && m.approval === "approved" && !m.ended;
  return `<li class="mu-mine-item" data-mine="${esc(m.id)}"><div class="row"><b class="grow">${esc(m.title)}</b><span class="chip ${m.status !== "open" ? "warn" : m.approval === "pending" || m.on_waitlist ? "" : "good"}">${stateText(m)}</span></div>
    <p class="small">${esc(whenText(m.starts_at))} · ${esc(m.venue)}${m.town ? ", " + esc(m.town) : ""}</p>${checkinHtml(m)}
    ${going ? `<div class="acts"><button class="linkbtn" data-mt="ics" data-id="${esc(m.id)}">${t("meetups.calendar.add")}</button></div>` : ""}</li>`;
}
circlesExt.top = () => {
  if (!v2()) return null;
  const unread = X.notices.filter((n) => !n.read);
  const notes = unread.length ? `<div class="sub stack" id="mu-notices" role="region" aria-labelledby="mu-notices-h"><h4 id="mu-notices-h">${t("meetups.notice.heading")}</h4>
    <ul class="mu-notes">${unread.map((n) => `<li data-kind="${esc(n.kind)}">${noticeText(n)}</li>`).join("")}</ul>
    <button class="btn ghost" data-mt="noticesseen">${t("meetups.notice.seen")}</button></div>` : "";
  const mine = (X.mine || []).filter((m) => m.status === "open" || m.joined || m.on_waitlist);
  const list = mine.length ? `<div class="sub stack" id="mu-mine" role="region" aria-labelledby="mu-mine-h"><h4 id="mu-mine-h">${t("meetups.mine.heading")}</h4>
    <ul class="mu-mine">${mine.map(mineHtml).join("")}</ul><p class="small" id="mu-cal-status" role="status" aria-live="polite">${esc(X.cal)}</p></div>` : "";
  return notes + list;
};

/* ---------- The organiser step and the form ---------- */
circlesExt.gate = () => {
  if (!v2() || !X.rules || !X.status) return null;
  const s = X.status;
  if (!X.rules.require_verification || s.verified) return null;
  const stops = stopsInARow(STOPS, (st) => stopInfo(st).done), need = X.rules.min_road_stops || 0;
  const tick = (ok) => `<span class="chip ${ok ? "good" : ""}">${ok ? t("meetups.verify.done_chip") : t("meetups.verify.not_yet")}</span>`;
  return `<div class="stack sub" id="mu-verify"><h4>${t("meetups.verify.heading")}</h4><p class="small">${t("meetups.verify.intro")}</p>
    <ul class="small mu-checks">
      <li><span class="grow">${t("meetups.verify.account", { count: X.rules.min_account_days || 0 })}</span>${tick(s.account_ok)}</li>
      <li><span class="grow">${t("meetups.verify.road", { count: need, done: stops })}</span>${tick(stops >= need)}</li></ul>
    <details open><summary>${t("circles.organiser_code_of_conduct")}</summary><ul class="small rules-list">${CONDUCT.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></details>
    <label class="check"><input type="checkbox" id="mu-v-conduct"> ${t("circles.i_agree_to_the_organiser")}</label>
    ${X.rules.new_organiser_approval ? `<p class="note">${t("meetups.verify.first_checked")}</p>` : ""}
    <div class="acts"><button class="btn" data-mt="verify">${t("meetups.verify.confirm")}</button><button class="btn ghost" data-mt="new">${t("circles.not_now")}</button></div></div>`;
};
circlesExt.form = () => {
  if (!v2() || !X.rules) return null;
  const R = X.rules, w = R.winter, s = R.summer;
  const hours = w && s ? t("meetups.form.hours", { winter_from: w.from, winter_to: w.to, summer_from: s.from, summer_to: s.to }) : "";
  return `<label for="mu-vtype">${t("meetups.form.venue_type")}</label><select id="mu-vtype" class="sel"><option value="">${t("meetups.form.choose")}</option>${VENUE_TYPES.map((v) => `<option value="${v}">${venueLabel(v)}</option>`).join("")}</select>
    <label for="mu-town">${t("meetups.form.town")}</label><input type="text" id="mu-town" maxlength="40" autocomplete="off" aria-describedby="mu-town-help"><p class="small" id="mu-town-help">${t("meetups.form.town_help")}</p>
    <p class="small" id="mu-hours">${hours} ${t("meetups.form.longest", { count: R.max_duration_minutes || 120 })}</p>
    ${X.status && X.status.needs_approval ? `<p class="note" id="mu-held">${t("meetups.form.first_checked")}</p>` : ""}`;
};
circlesExt.createCheck = (m) => {
  if (!v2() || !X.rules) return null;
  const vt = val("mu-vtype"), town = val("mu-town");
  if (vt) m.venue_type = vt;
  if (town) m.town = town;
  if (X.rules.require_venue_type && !vt) return t("cloud.error.venue_type_required");
  if (X.rules.require_venue_type && !town) return t("cloud.error.town_required");
  if (town && hasContact(town)) return CONTACT_MSG;
  if (TRCloud.looksLikeAddress(m.venue) || TRCloud.looksLikeAddress(town)) return t("cloud.error.venue_address");
  if (X.rules.max_duration_minutes && m.duration_minutes > X.rules.max_duration_minutes) return t("cloud.error.too_long");
  if (!inDaylight(X.rules, m.starts_at, m.duration_minutes)) return t("cloud.error.outside_daylight");
  return null;
};
circlesExt.created = () => (v2() && X.status && X.status.needs_approval ? t("meetups.created_pending") : null);

/* ---------- One meet-up in the list ---------- */
circlesExt.item = (m) => {
  if (!v2()) return null;
  let h = "";
  if (m.venue_type || m.town) h += `<p class="small mu-where">${[venueLabel(m.venue_type), esc(m.town || "")].filter(Boolean).join(" · ")} · <a href="${esc(mapLink(m.venue, m.town || m.area))}" target="_blank" rel="noopener noreferrer">${t("meetups.map")}<span class="sr"> ${t("meetups.new_tab")}</span></a></p>`;
  if (m.approval === "pending") h += `<p class="note mu-pending">${t("meetups.pending")}</p>`;
  if (m.status !== "open") h += m.cancelled_by === "moderator" ? `<p class="note">${t("meetups.cancelled_moderator")}</p>`
    : m.cancel_note ? `<p class="note">${t("meetups.cancelled_note", { note: esc(m.cancel_note) })}</p>` : "";
  else if (m.on_waitlist) h += `<p class="small mu-wait">${t("meetups.waitlist.you", { position: m.waitlist_position || 1 })}</p>`;
  else if (m.waitlist) h += `<p class="small mu-wait">${t("meetups.waitlist.count", { count: m.waitlist })}</p>`;
  if (X.cancel === m.id) h += `<div class="stack sub" id="mu-cancel"><h4>${t("meetups.cancel.heading")}</h4><label for="mu-cancel-note">${t("meetups.cancel.note")}</label><textarea id="mu-cancel-note" maxlength="200" rows="2" aria-describedby="mu-cancel-help"></textarea>
    <p class="small" id="mu-cancel-help">${t("meetups.cancel.help")}</p>
    <div class="acts"><button class="btn" data-mt="cancelgo" data-id="${esc(m.id)}">${t("circles.cancel_meet_up")}</button><button class="btn ghost" data-mt="cancelkeep">${t("meetups.cancel.keep")}</button></div></div>`;
  return h;
};
circlesExt.acts = (m) => {
  if (!v2() || m.status !== "open" || m.mine || m.joined) return null;
  if (m.on_waitlist) return `<button class="btn ghost" data-mt="leave" data-id="${esc(m.id)}">${t("meetups.waitlist.leave")}</button>`;
  if (m.going >= m.max_people) return `<button class="btn" data-mt="waitlist" data-id="${esc(m.id)}">${t("meetups.waitlist.join")}</button>`;
  return null;
};

/* ---------- Buttons ---------- */
function downloadIcs(m) {
  const text = plainText(icsFor(m, { description: t("meetups.calendar.description"), alarm: t("meetups.reminder.body", { title: m.title, when: whenText(m.starts_at), venue: m.venue }) }, BRAND.name || "Pawprentice"));
  const say = (msg) => { X.cal = msg; const n = $("#mu-cal-status"); if (n) n.textContent = msg; };
  if (window.claude && typeof window.claude.use === "function") {
    window.claude.use("downloads").then((dl) => (dl ? dl.save({ filename: "meetup.ics", data: text }).then(() => say(t("meetups.calendar.saved")), () => say(t("meetups.calendar.failed"))) : say(t("meetups.calendar.failed"))));
    return;
  }
  try {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/calendar" })); a.download = "meetup.ics"; a.hidden = true;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    say(t("meetups.calendar.saved"));
  } catch (e) { say(t("meetups.calendar.failed")); }
}
const find = (id) => (X.mine || []).concat(comm.list || []).find((m) => m.id === id);
async function reload() { comm.listArea = ""; await loadMeetups(); }

circlesExt.do = async (kind, id, att, { say, keep }) => {
  if (!v2()) return false;
  const busy = async (fn) => { comm.busy = true; try { return await fn(); } finally { comm.busy = false; } };
  const failed = (r) => { comm.msg = r.error.message; if (r.error.code === "organiser_not_verified") { X.status = null; loadAll(); } keep(); };
  switch (kind) {
    case "cancel": X.cancel = id; comm.msg = ""; keep("#mu-cancel-note"); return true;
    case "cancelkeep": X.cancel = null; keep("[data-mt=cancel]"); return true;
    case "cancelgo": {
      const note = val("mu-cancel-note");
      if (note && hasContact(note)) { say(CONTACT_MSG); return true; }
      say(t("meetups.working"));
      const r = await busy(() => TRCloud.cancelMeetup(id, note));
      if (!r.ok) { failed(r); return true; }
      X.cancel = null; comm.msg = t("circles.meet_up_cancelled"); await reload(); keep(); return true;
    }
    case "waitlist": {
      say(t("meetups.working"));
      const r = await busy(() => TRCloud.joinMeetupWaitlist(id));
      if (!r.ok) { failed(r); return true; }
      comm.msg = r.state === "going" ? t("circles.youve_joined_you_can_now") : t("meetups.waitlist.joined");
      if (r.state === "going") S.local.circle = true;
      await reload(); keep(); return true;
    }
    case "verify": {
      if (!($("#mu-v-conduct") || {}).checked) { say(t("circles.please_read_and_accept_the")); return true; }
      say(t("meetups.working"));
      const r = await busy(() => TRCloud.organiserVerify(stopsInARow(STOPS, (st) => stopInfo(st).done)));
      if (!r.ok) { comm.msg = r.error.message; keep("#mu-v-conduct"); return true; }
      X.status = r.status; comm.msg = t("meetups.verify.ok"); keep("#mu-title"); return true;
    }
    case "noticesseen": {
      const r = await busy(() => TRCloud.meetupNoticesSeen());
      if (!r.ok) { failed(r); return true; }
      for (const n of X.notices) n.read = true;
      comm.msg = ""; keep("[data-mt=new]"); return true;
    }
    case "checkinok": case "checkinsend": {
      const no = kind === "checkinsend", reason = no ? val("mu-ck-reason") : null, note = no ? val("mu-ck-note") : null;
      say(t("meetups.working"));
      const r = await busy(() => TRCloud.meetupCheckin(id, no ? "not_ok" : "ok", reason, note));
      if (!r.ok) { failed(r); return true; }
      const m = find(id); if (m) m.checkin = no ? "not_ok" : "ok";
      X.checkin = null; comm.msg = no ? t("meetups.checkin.reported") : t("meetups.checkin.thanks"); keep(); return true;
    }
    case "checkinno": X.checkin = id; comm.msg = ""; keep("#mu-ck-reason"); return true;
    case "checkinclose": X.checkin = null; keep(); return true;
    case "ics": { const m = find(id); if (m) downloadIcs(m); return true; }
  }
  return false;
};
