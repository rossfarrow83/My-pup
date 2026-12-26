/* Live trial reminders: native notifications, browser notifications and a calendar file. */
import { BRAND } from "../../core/brand.js";
import { plainText, t } from "../../core/i18n.js";
import { registerAction, registerScreenPart } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $ } from "../../core/ui.js";
import { pad2 } from "../../core/util.js";
import { isYou, shared, who } from "../household.js";
import { NID, coverOf, lnListening, mdef, setLnListening, winEnd } from "./live.js";
import { isLive } from "./quick.js";

/* ---------- Live trial reminders ----------
   Native app: @capacitor/local-notifications, through window.Capacitor.Plugins (no bundler). Up to 60 upcoming moments
   are scheduled at a time (iOS keeps at most 64), refreshed whenever the app comes back to the front.
   Web: the Notification API, only while a tab is open, plus a calendar file. Skipped quietly in the Claude preview. */
export const lnPlugin = () => { try { const C = window.Capacitor; if (window.claude || !C || !C.Plugins || !C.Plugins.LocalNotifications) return null; if (typeof C.isNativePlatform === "function" && !C.isNativePlatform()) return null; return C.Plugins.LocalNotifications; } catch (e) { return null; } };
export const webNote = () => { try { return !window.claude && !lnPlugin() && typeof window.Notification === "function" && typeof Notification.requestPermission === "function"; } catch (e) { return false; } };
/* Another live trial can take over these reminders: the simulation's (features/simui/reminders.js, sim2 flag) or the
   kitten's (features/cats/reminders.js). remExt.src() returns null while the hour-by-hour live trial (S.trial.live,
   below) is the one on this phone, and otherwise
     { id, rem, running, moments() }
   rem: that trial's own reminder settings { native, web, inexact }, kept in its own save; running: true while it
   runs; moments(): its moments still to come, [{ id, at (ms), win (minutes), title, body, what, label, forecast }],
   in time order. A forecast moment (a night waking the model expects) is reminded but left out of the calendar file.
   With no other trial (flags off), everything here is exactly as before. */
export const remExt = { src: null };
/* Notifications (nativePush flag, features/notify/): once that module has loaded it sets these, and every reminder
   goes through it (one permission flow, categories, quiet hours, a daily cap, deep links on tap). They stay null with
   the flag off, and everything here is exactly as before.
     submit(source, items)  schedules a source's reminders: [{ id, at, win, title, body, cat, route, extra }]
     ask(cat)               the explain-first card, then the system prompt: "granted" | "denied" | "later"
     tap                    set when it handles taps on a reminder itself
     web(n, tag)            false to hold back a browser notification (category off, quiet hours, the cap) */
export const notifyExt = { submit: null, ask: null, tap: null, web: null };
const other = () => { try { return remExt.src ? remExt.src() : null; } catch (e) { return null; } };
/* The reminder settings of the live trial on this phone, or null when there is none. */
export function remOf() { const o = other(); if (o) return o.running ? o.rem : null; const tt = S.trial; return isLive(tt) ? tt.live.rem : null; }
export let remChain = Promise.resolve();
export const remDo = (fn) => (remChain = remChain.then(fn).catch(() => { /* reminders are optional: never break the trial */ }));
export function noteText(x) {
  const d = mdef(x), i = coverOf(x), turn = shared() ? (isYou(i) ? t("trial.reminders.your_turn") : t("trial.reminders.s_turn", { i: who(i) })) : "";
  return { title: t("trial.reminders.text", { label: d.label }), body: t("trial.reminders.you_have_minutes", { v1: turn + (x.kind === "night" ? t("trial.reminders.the_puppy_is_awake_and") : ""), count: x.win }) };
}
export async function lnCancelOurs(ln) {
  let ids = [];
  if (typeof ln.getPending === "function") { try { const p = await ln.getPending(); ids = ((p && p.notifications) || []).map((n) => +n.id).filter((id) => id >= NID && id < NID + 1000); } catch (e) { ids = []; } }
  else ids = Array.from({ length: 200 }, (x, i) => NID + i);
  if (ids.length && typeof ln.cancel === "function") await ln.cancel({ notifications: ids.map((id) => ({ id })) });
}
export function liveSchedule() {
  return remDo(async () => {
    const ln = lnPlugin(), t = S.trial; if (!ln) return;
    if (notifyExt.submit) return notifyItems();
    await lnCancelOurs(ln);
    const o = other();
    if (o) {
      if (!o.running || o.rem.native !== "on") return;
      const now = Date.now(), list = o.moments().filter((x) => x.at > now).slice(0, 60);
      if (!list.length) return;
      const r = await ln.schedule({ notifications: list.map((x, i) => ({ id: NID + i, title: x.title, body: x.body, schedule: { at: new Date(x.at), allowWhileIdle: true }, extra: { moment: x.id } })) });
      o.rem.inexact = !!(r && r.warning);
      return;
    }
    if (!isLive(t) || t.status !== "running" || t.live.rem.native !== "on") return;
    const L = t.live, now = Date.now(), list = L.moments.filter((x) => x.st === "due" && x.at > now).slice(0, 60);
    if (!list.length) return;
    const r = await ln.schedule({ notifications: list.map((x) => Object.assign({ id: NID + L.moments.indexOf(x), schedule: { at: new Date(x.at), allowWhileIdle: true }, extra: { moment: x.id } }, noteText(x))) });
    L.rem.inexact = !!(r && r.warning);
  });
}
/* With the notifications module (nativePush flag): the same reminders, handed to it with their category. */
async function notifyItems() {
  const o = other(), t = S.trial;
  let items = [], R = null;
  if (o) {
    if (o.running && o.rem.native === "on") { R = o.rem; items = o.moments().filter((x) => x.at > Date.now()).slice(0, 60).map((x, i) => ({ id: NID + i, at: x.at, win: x.win, title: x.title, body: x.body, cat: x.kind === "night" ? "nights" : "moments", route: "trial", extra: { moment: x.id } })); }
  } else if (isLive(t) && t.status === "running" && t.live.rem.native === "on") {
    const L = t.live, now = Date.now(); R = L.rem;
    items = L.moments.filter((x) => x.st === "due" && x.at > now).slice(0, 60).map((x) => Object.assign({ id: NID + L.moments.indexOf(x), at: x.at, win: x.win, route: "trial", extra: { moment: x.id },
      cat: x.kind === "night" ? "nights" : shared() && !isYou(coverOf(x)) ? "handovers" : "moments" }, noteText(x)));
  }
  const r = await notifyExt.submit("live", items);
  if (R) R.inexact = !!(r && r.warning);
}
export function liveCancel() { return remDo(async () => { const ln = lnPlugin(); if (ln && notifyExt.submit) return notifyExt.submit("live", []); if (ln) await lnCancelOurs(ln); }); }
export function liveListen() {
  const ln = lnPlugin(); if (!ln || notifyExt.tap || lnListening || typeof ln.addListener !== "function") return; setLnListening(true);
  try { const r = ln.addListener("localNotificationActionPerformed", () => { if (S.view !== "trial") go("trial"); }); if (r && typeof r.catch === "function") r.catch(() => {}); } catch (e) { /* no listener: the reminder still opens the app */ }
}
export async function remindOn() {
  const R = remOf(), ln = lnPlugin(); if (!R || !ln) return;
  if (notifyExt.ask) { const a = await notifyExt.ask("moments"); if (a === "later") { render(); return; } R.native = a === "granted" ? "on" : "denied"; }
  else try { const p = await ln.requestPermissions(); R.native = p && p.display === "granted" ? "on" : "denied"; } catch (e) { R.native = "denied"; }
  S.liveSetup.remNative = R.native === "on" ? "on" : "off";
  save(); render();
  if (R.native === "on") { await liveSchedule(); save(); if (S.view === "trial") render(); }
}
export function remindOff() { const R = remOf(); if (!R) return; R.native = "off"; S.liveSetup.remNative = "off"; liveCancel(); save(); render(); }
export async function remindExact() { const ln = lnPlugin(); if (ln && typeof ln.changeExactNotificationSetting === "function") { try { await ln.changeExactNotificationSetting(); } catch (e) { /* settings screen not available */ } liveSchedule(); } }
export async function remindWeb() {
  const R = remOf(); if (!R || !webNote()) return;
  let p = "denied";
  if (notifyExt.ask) { p = await notifyExt.ask("moments"); if (p === "later") { render(); return; } }
  else try { p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission(); } catch (e) { p = "denied"; }
  R.web = p === "granted" ? "on" : p === "denied" ? "denied" : "off"; S.liveSetup.remWeb = R.web === "on" ? "on" : "off";
  save(); render();
}
export function webShow(x) {
  const t = S.trial; if (!isLive(t)) return;
  webShowNote(t.live.rem, noteText(x), "trialrun-" + x.id);
}
/* A browser notification now, if they are switched on for this trial (rem.web) and allowed. */
export function webShowNote(R, n, tag) {
  if (!R || R.web !== "on" || !webNote() || Notification.permission !== "granted") return;
  if (notifyExt.web && !notifyExt.web(n, tag)) return;
  const opt = { body: n.body, tag };
  try { new Notification(n.title, opt); }
  catch (e) { try { if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then((r) => r.showNotification(n.title, opt)).catch(() => {}); } catch (e2) { /* no notifications here */ } }
}
/* Every moment still to come, as a calendar file with an alert at the start of each. Times are local ("floating"). */
export function liveIcs() {
  const tt = S.trial, o = other(); if (!o && !isLive(tt)) return;
  if (o && !o.running) return;
  const L = o ? { id: o.id } : tt.live, now = Date.now(), stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const loc = (ms) => { const d = new Date(ms); return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "T" + pad2(d.getHours()) + pad2(d.getMinutes()) + "00"; };
  const tx = (s) => String(s).replace(/[\\;,]/g, (c) => "\\" + c);
  const fold = (l) => (l.length <= 70 ? l : l.match(/.{1,70}/g).join("\r\n "));
  const ev = [], list = o ? o.moments().filter((x) => !x.forecast && x.at + x.win * 60000 > now) : L.moments.filter((x) => x.st === "due" && winEnd(x) > now);
  list.forEach((x) => {
    const n = o ? x : noteText(x), d = o ? x : mdef(x);
    ev.push("BEGIN:VEVENT", "UID:trialrun-" + L.id + "-" + x.id + "@trialrun", "DTSTAMP:" + stamp, "DTSTART:" + loc(x.at), "DURATION:PT" + x.win + "M", "SUMMARY:" + tx(n.title), "DESCRIPTION:" + tx(n.body + " " + d.what), "BEGIN:VALARM", "TRIGGER:PT0M", "ACTION:DISPLAY", "DESCRIPTION:" + tx(d.label), "END:VALARM", "END:VEVENT");
  });
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//" + BRAND.name + "//Prototype//EN", "X-WR-CALNAME:" + t("trial.reminders.ics_calendar_name")].concat(ev, ["END:VCALENDAR"]).map((l) => fold(plainText(l))).join("\r\n");
  const status = (m) => { const n = $("#ics-status"); if (n) n.textContent = m; };
  if (window.claude && typeof window.claude.use === "function") {
    window.claude.use("downloads").then((dl) => {
      if (!dl) return status(t("trial.reminders.saving_files_is_not_available"));
      return dl.save({ filename: "pawprentice-live-trial.ics", data: ics }).then(() => status(t("trial.reminders.calendar_file_saved_open_it")),
        (e) => status(e && e.code === "declined" ? t("trial.reminders.no_file_saved") : t("trial.reminders.the_file_could_not_be")));
    });
    return;
  }
  try {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" })); a.download = "pawprentice-live-trial.ics"; a.hidden = true;
    document.body.appendChild(a); a.click(); a.remove();
    status(t("trial.reminders.calendar_file_downloaded_open_it", { count: list.length }));
  } catch (e) { status(t("trial.reminders.this_browser_could_not_create")); }
}
/* The Reminders card of a live trial: rem is its reminder settings. calendar: false leaves out the calendar file
   (the kitten trial has its own "Add to calendar" link). */
export function reminderCardHtml(R, { calendar = true } = {}) {
  const ln = lnPlugin();
  let body = "";
  if (ln) {
    body = R.native === "on" ? `<p class="small">${t("trial.live-view.on_your_phone_will_remind", { v1: R.inexact ? t("trial.live-view.your_phone_may_deliver_them") : "" })}</p>${R.inexact && typeof ln.changeExactNotificationSetting === "function" ? `<button class="btn ghost" data-act="remexact">${t("trial.live-view.allow_reminders_on_time")}</button>` : ""}<button class="btn ghost" data-act="remindoff">${t("trial.live-view.turn_off_reminders")}</button>`
      : R.native === "denied" ? `<p class="small">${t("trial.live-view.reminders_are_off_because_your")}</p><button class="btn ghost" data-act="remindon">${t("trial.live-view.try_again")}</button>`
      : `<p class="small">${t("trial.live-view.a_real_puppy_does_not")}</p><button class="btn" data-act="remindon">${t("trial.live-view.turn_on_reminders")}</button>`;
  } else {
    if (webNote()) body += R.web === "on" ? `<p class="small">${t("trial.live-view.browser_notifications_are_on_while")}</p>`
      : R.web === "denied" ? `<p class="small">${t("trial.live-view.your_browser_blocked_notifications_for")}</p>`
      : `<p class="small">${t("trial.live-view.your_browser_can_show_a")}</p><button class="btn ghost" data-act="remindweb">${t("trial.live-view.notify_me_while_this_page")}</button>`;
    if (calendar) body += `<p class="small">${t("trial.live-view.to_be_reminded_when_this")}</p><button class="btn ghost" data-act="ics">${t("trial.live-view.add_the_schedule_to_my")}</button><p class="small" id="ics-status" role="status"></p>`;
  }
  return `<div class="card" id="rem-card"><h3>${t("trial.live-view.reminders")}</h3>${body}</div>`;
}
/* the breed matcher and the kitten course's switch call it (core/registry.js screenPart) */
registerScreenPart("liveCancel", liveCancel);
registerAction("remindon", (d, b, e) => {
  remindOn(); return;
});
registerAction("remindoff", (d, b, e) => {
  remindOff(); return;
});
registerAction("remexact", (d, b, e) => {
  remindExact(); return;
});
registerAction("remindweb", (d, b, e) => {
  remindWeb(); return;
});
registerAction("ics", (d, b, e) => {
  return liveIcs();
});
