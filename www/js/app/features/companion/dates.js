/* "Puppy's here" companion: dates the person enters, and reminders for them (companion flag; docs/companion.md).

   Vaccinations, worming, flea treatment, vet appointments, microchip details registered, insurance renewal, or
   anything else: the person types the date their vet, breeder or insurer gave them. The app never suggests a date, a
   schedule or a dose.

   Reminders follow the live trial's (features/trial/reminders.js): in the iOS and Android apps, local notifications
   (at most MAX at a time, ids CID to CID + 99, refreshed whenever a date changes or the app comes back to the front;
   ordinary, inexact alarms on Android through features/store/native.js); in a browser, a notification while a tab is
   open, and a calendar file (.ics) with an alarm for each reminder, which is the dependable way on the web.
   Each date reminds "on the day" (08:00), "the day before and on the day", or not at all. */
import { BRAND } from "../../core/brand.js";
import { plainText, t } from "../../core/i18n.js";
import { onAfterRender, onBoot, registerAction, registerView } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { $, esc, toast } from "../../core/ui.js";
import { pad2 } from "../../core/util.js";
import { lnPlugin, notifyExt, webNote, webShowNote } from "../trial/reminders.js";
import { DATE_TYPES, D, LISTEN, REMIND, addEntry, entries, msOf, store, updateEntry } from "./store.js";
import { describeEntry, fmtDate, navHtml, nm, petName } from "./words.js";

export const CID = 43000;     // notification ids CID .. CID + 99 (the live trial uses 41000 .. 41999)
export const MAX = 20;        // iOS keeps 64 pending notifications in all; the live trial may use up to 60 while it runs
const REMIND_HOUR = 8;
const DAY = 864e5;

/* ---------- What to remind, and when ---------- */
const dateEntries = () => entries("date");
export const dateAt = (e) => msOf(e.data.on, e.data.time || "00:00");
/* Every reminder still to come: [{ id, at, title, body, entry }], in time order. */
export function reminders(now = Date.now()) {
  const out = [];
  for (const e of dateEntries()) {
    const r = e.data.remind; if (r === "none" || e.data.done) continue;
    const day = msOf(e.data.on, pad2(REMIND_HOUR) + ":00"), what = describeEntry(e);
    const when = e.data.time ? t("companion.rem.at_time", { time: e.data.time }) : "";
    out.push({ id: e.id + "-day", at: day, entry: e, title: t("companion.rem.today_title", { name: petName() }), body: t("companion.rem.today_body", { what, when }).trim() });
    if (r === "before") out.push({ id: e.id + "-before", at: day - DAY, entry: e, title: t("companion.rem.tomorrow_title", { name: petName() }), body: t("companion.rem.tomorrow_body", { what, when }).trim() });
  }
  return out.filter((x) => x.at > now).sort((a, b) => a.at - b.at);
}

/* ---------- Phone notifications (the iOS and Android apps) ---------- */
let chain = Promise.resolve();
const queue = (fn) => (chain = chain.then(fn).catch(() => { /* reminders are optional: never break the record */ }));
async function cancelOurs(ln) {
  let ids = [];
  if (typeof ln.getPending === "function") { try { const p = await ln.getPending(); ids = ((p && p.notifications) || []).map((n) => +n.id).filter((id) => id >= CID && id < CID + 100); } catch (e) { ids = []; } }
  else ids = Array.from({ length: MAX }, (x, i) => CID + i);
  if (ids.length && typeof ln.cancel === "function") await ln.cancel({ notifications: ids.map((id) => ({ id })) });
}
export function schedule() {
  return queue(async () => {
    const ln = lnPlugin(); if (!ln) return;
    /* With the notifications module (nativePush flag): handed to it, in the "dates" category. */
    if (notifyExt.submit) {
      const list = D.pet && D.rem.native === "on" ? reminders().slice(0, MAX) : [];
      const r = await notifyExt.submit("dates", list.map((x, i) => ({ id: CID + i, at: x.at, win: 12 * 60, title: x.title, body: x.body, cat: "dates", route: "companion-dates", extra: { companion: x.id } })));
      if (list.length) { D.rem.inexact = !!(r && r.warning); store(); }
      return;
    }
    await cancelOurs(ln);
    if (!D.pet || D.rem.native !== "on") return;
    const list = reminders().slice(0, MAX); if (!list.length) return;
    const r = await ln.schedule({ notifications: list.map((x, i) => ({ id: CID + i, title: x.title, body: x.body, schedule: { at: new Date(x.at), allowWhileIdle: true }, extra: { companion: x.id } })) });
    D.rem.inexact = !!(r && r.warning); store();
  });
}
async function remindOn() {
  const ln = lnPlugin(); if (!ln) return;
  if (notifyExt.ask) { const a = await notifyExt.ask("dates"); if (a === "later") { render(); return; } D.rem.native = a === "granted" ? "on" : "denied"; }
  else try { const p = await ln.requestPermissions(); D.rem.native = p && p.display === "granted" ? "on" : "denied"; } catch (e) { D.rem.native = "denied"; }
  store(); render();
  if (D.rem.native === "on") { await schedule(); render(); }
}
function remindOff() { D.rem.native = "off"; store(); schedule(); render(); }
async function remindWeb() {
  if (!webNote()) return;
  let p = "denied";
  if (notifyExt.ask) { p = await notifyExt.ask("dates"); if (p === "later") { render(); return; } }
  else try { p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission(); } catch (e) { p = "denied"; }
  D.rem.web = p === "granted" ? "on" : p === "denied" ? "denied" : "off"; store(); render();
}
/* A browser notification for a reminder that has just come due, while a tab is open. */
export function webBeat(now = Date.now()) {
  if (!D.pet || D.rem.web !== "on") return;
  for (const x of reminders(now - 10 * 60000)) {
    if (now < x.at || D.rem.seen.includes(x.id)) continue;
    D.rem.seen.push(x.id); store();
    webShowNote(D.rem, { title: x.title, body: x.body, cat: "dates" }, "trialrun-" + x.id);
  }
}
const remindersOf = (e) => reminders(0).filter((x) => x.entry.id === e.id);

/* ---------- The calendar file ---------- */
const utc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
const local = (ms) => { const d = new Date(ms); return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "T" + pad2(d.getHours()) + pad2(d.getMinutes()) + "00"; };
const tx = (s) => String(s).replace(/[\\;,]/g, (c) => "\\" + c).replace(/\r?\n/g, "\\n");
const fold = (l) => (l.length <= 70 ? l : l.match(/.{1,70}/g).join("\r\n "));
/* Every date from today on, with an alarm for each of its reminders. Dates with no time are all-day events. */
export function icsText(now = Date.now()) {
  const stamp = utc(now), ev = [], start = new Date(now); start.setHours(0, 0, 0, 0);
  for (const e of dateEntries()) {
    if (msOf(e.data.on) < start.getTime()) continue;
    const what = describeEntry(e), sum = t("companion.ics.summary", { name: petName(), what });
    ev.push("BEGIN:VEVENT", "UID:companion-" + e.id + "@trialrun", "DTSTAMP:" + stamp);
    if (e.data.time) ev.push("DTSTART:" + local(dateAt(e)), "DURATION:PT1H");
    else ev.push("DTSTART;VALUE=DATE:" + e.data.on.replace(/-/g, ""), "DURATION:P1D");
    ev.push("SUMMARY:" + tx(sum), "DESCRIPTION:" + tx((e.data.note ? e.data.note + " " : "") + t("companion.ics.description")));
    for (const x of remindersOf(e)) ev.push("BEGIN:VALARM", "TRIGGER;VALUE=DATE-TIME:" + utc(x.at), "ACTION:DISPLAY", "DESCRIPTION:" + tx(x.body), "END:VALARM");
    ev.push("END:VEVENT");
  }
  return { count: ev.filter((l) => l === "BEGIN:VEVENT").length,
    text: ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//" + BRAND.name + "//Companion//EN", "X-WR-CALNAME:" + tx(t("companion.ics.calendar_name", { name: petName() }))].concat(ev, ["END:VCALENDAR"]).map((l) => fold(plainText(l))).join("\r\n") };
}
function downloadIcs() {
  const { text, count } = icsText(), status = (m) => { const n = $("#cmp-ics-status"); if (n) n.textContent = m; };
  if (!count) return status(t("companion.ics.nothing"));
  const filename = "pawprentice-" + (D.pet.species === "cat" ? "kitten" : "puppy") + "-dates.ics";
  if (window.claude && typeof window.claude.use === "function") {
    window.claude.use("downloads").then((dl) => {
      if (!dl) return status(t("trial.reminders.saving_files_is_not_available"));
      return dl.save({ filename, data: text }).then(() => status(t("companion.ics.saved")), (e) => status(e && e.code === "declined" ? t("trial.reminders.no_file_saved") : t("trial.reminders.the_file_could_not_be")));
    });
    return;
  }
  try {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/calendar" })); a.download = filename; a.hidden = true;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    status(t("companion.ics.downloaded", { count }));
  } catch (e) { status(t("trial.reminders.this_browser_could_not_create")); }
}

/* ---------- The Dates screen ---------- */
export const DUI = { msg: "", editing: null };
function remindersCardHtml() {
  const ln = lnPlugin(), R = D.rem;
  let body = "";
  if (ln) {
    body = R.native === "on" ? `<p class="small">${t("companion.rem.phone_on")}${R.inexact ? " " + t("companion.rem.inexact") : ""}</p><button class="btn ghost" data-act="cmpremoff">${t("companion.rem.turn_off")}</button>`
      : R.native === "denied" ? `<p class="small">${t("companion.rem.phone_denied")}</p><button class="btn ghost" data-act="cmpremon">${t("companion.rem.try_again")}</button>`
      : `<p class="small">${t("companion.rem.phone_off")}</p><button class="btn" data-act="cmpremon">${t("companion.rem.turn_on")}</button>`;
  } else if (webNote()) {
    body = R.web === "on" ? `<p class="small">${t("companion.rem.web_on")}</p>` : R.web === "denied" ? `<p class="small">${t("companion.rem.web_denied")}</p>`
      : `<p class="small">${t("companion.rem.web_off")}</p><button class="btn ghost" data-act="cmpremweb">${t("companion.rem.web_button")}</button>`;
  }
  body += `<p class="small">${t("companion.ics.how")}</p><button class="btn ghost" data-act="cmpics">${t("companion.ics.button")}</button><p class="small" id="cmp-ics-status" role="status"></p>`;
  return `<div class="card" id="cmp-rem"><h2 class="h3">${t("companion.rem.title")}</h2>${body}</div>`;
}
function formHtml() {
  const e = DUI.editing ? dateEntries().find((x) => x.id === DUI.editing) : null, d = e ? e.data : { type: "vaccination", remind: "before" };
  return `<div class="card" id="cmp-date-form"><h2 class="h3">${e ? t("companion.dates.edit") : t("companion.dates.add")}</h2>
    <label for="cmp-dtype">${t("companion.dates.type")}</label><select id="cmp-dtype" class="sel">${DATE_TYPES.map((x) => `<option value="${x}"${d.type === x ? " selected" : ""}>${t("companion.dtype." + x)}</option>`).join("")}</select>
    <label for="cmp-dlabel">${t("companion.dates.label")}</label><input type="text" id="cmp-dlabel" maxlength="60" value="${esc(d.label || "")}" autocomplete="off">
    <div class="row cmp-extra"><div class="grow"><label for="cmp-don">${t("companion.dates.on")}</label><input type="date" id="cmp-don" class="cmp-input" value="${esc(d.on || "")}" required></div>
      <div class="grow"><label for="cmp-dtime">${t("companion.dates.time")}</label><input type="time" id="cmp-dtime" class="cmp-input" value="${esc(d.time || "")}"></div></div>
    <label for="cmp-dremind">${t("companion.dates.remind")}</label><select id="cmp-dremind" class="sel">${REMIND.map((x) => `<option value="${x}"${d.remind === x ? " selected" : ""}>${t("companion.dates.remind." + x)}</option>`).join("")}</select>
    <label for="cmp-dnote">${t("companion.dates.note")}</label><input type="text" id="cmp-dnote" maxlength="300" value="${esc(d.note || "")}" autocomplete="off">
    <button class="btn" data-act="cmpdatesave">${e ? t("companion.dates.save_changes") : t("companion.dates.save")}</button>${e ? `<button class="btn ghost" data-act="cmpdatecancel">${t("companion.dates.cancel")}</button>` : ""}
    <p class="small" id="cmp-date-msg" role="status">${esc(DUI.msg)}</p></div>`;
}
function dateRow(e) {
  const when = e.data.time ? t("companion.dates.when_time", { date: fmtDate(dateAt(e)), time: e.data.time }) : fmtDate(dateAt(e));
  const rem = e.data.remind === "none" ? t("companion.dates.no_reminder") : t("companion.dates.remind." + e.data.remind);
  return `<li class="cmp-entry"><span class="grow"><b>${esc(when)}</b><br>${esc(describeEntry(e))}${e.mine === false ? ` <span class="chip">${t("companion.by_household")}</span>` : ""}<br><span class="small">${esc(rem)}${e.data.note ? " · " + esc(e.data.note) : ""}</span></span>
    <span class="cmp-btns"><button class="btn ghost cmp-small" data-act="cmpdateedit" data-id="${e.id}" aria-label="${esc(t("companion.dates.edit_one", { what: describeEntry(e), date: when }))}">${t("companion.dates.change")}</button><button class="btn ghost cmp-small" data-act="cmpdel" data-id="${e.id}" aria-label="${esc(t("companion.remove_entry", { what: describeEntry(e), time: when }))}">${t("companion.remove")}</button></span></li>`;
}
export function upcomingHtml(n = 3) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const list = dateEntries().filter((e) => dateAt(e) >= today.getTime()).slice(0, n);
  return list.length ? `<ul class="cmp-list">${list.map(dateRow).join("")}</ul>` : `<p class="small">${t("companion.dates.none_coming")}</p>`;
}
function vDates() {
  if (!D.pet) return `<h1>${t("companion.logs.title_none")}</h1><button class="btn" data-go="companion">${t("companion.open")}</button>`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const all = dateEntries(), coming = all.filter((e) => dateAt(e) >= today.getTime()), past = all.filter((e) => dateAt(e) < today.getTime()).reverse();
  return `${navHtml()}<h1 class="h2">${t("companion.dates.title", { name: nm() })}</h1>
    <p class="note">${t("companion.dates.never")}</p>
    ${formHtml()}
    <div class="card"><h2 class="h3">${t("companion.dates.coming")}</h2>${coming.length ? `<ul class="cmp-list">${coming.map(dateRow).join("")}</ul>` : `<p class="small">${t("companion.dates.none_coming")}</p>`}</div>
    ${remindersCardHtml()}
    ${past.length ? `<div class="card"><h2 class="h3">${t("companion.dates.past")}</h2><ul class="cmp-list">${past.map(dateRow).join("")}</ul></div>` : ""}`;
}
registerView("companion-dates", vDates, { tab: "me" });
registerAction("cmpdatesave", () => {
  const v = (id) => (($(id) || {}).value || "").trim();
  const data = { type: v("#cmp-dtype"), label: v("#cmp-dlabel"), on: v("#cmp-don"), time: v("#cmp-dtime"), remind: v("#cmp-dremind"), note: v("#cmp-dnote") };
  const say = (m) => { DUI.msg = m; const el = $("#cmp-date-msg"); if (el) el.textContent = m; };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.on)) { say(t("companion.dates.need_date")); const i = $("#cmp-don"); if (i) i.focus(); return; }
  const at = msOf(data.on, data.time || "00:00");
  const e = DUI.editing ? updateEntry(DUI.editing, data, at) : addEntry("date", data, at);
  if (!e) { say(t("companion.dates.not_saved")); return; }
  DUI.editing = null; DUI.msg = ""; toast(t("companion.dates.saved", { what: describeEntry(e), date: fmtDate(dateAt(e)) }));
  render();
});
registerAction("cmpdateedit", (d) => { DUI.editing = d.id; DUI.msg = ""; render(); const f = $("#cmp-dtype"); if (f) f.focus(); });
registerAction("cmpdatecancel", () => { DUI.editing = null; DUI.msg = ""; render(); });
registerAction("cmpremon", () => { remindOn(); });
registerAction("cmpremoff", () => { remindOff(); });
registerAction("cmpremweb", () => { remindWeb(); });
registerAction("cmpics", () => { downloadIcs(); });

/* Keep the phone's reminders in step with the dates (on this phone, or from the household). */
let lastSig = "";
const sig = () => JSON.stringify([D.rem.native, reminders().slice(0, MAX).map((x) => [x.id, x.at, x.title, x.body])]);
function refresh() { const s = sig(); if (s !== lastSig) { lastSig = s; schedule(); } }
LISTEN.push(refresh);
onAfterRender(() => { if (D.pet) refresh(); });
onBoot(() => {
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { lastSig = ""; refresh(); } });
  setInterval(() => webBeat(), 30000);
});
