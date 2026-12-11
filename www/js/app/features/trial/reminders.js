/* Live trial reminders: native notifications, browser notifications and a calendar file. */
import { BRAND } from "../../core/brand.js";
import { t } from "../../core/i18n.js";
import { registerAction } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $ } from "../../core/ui.js";
import { pad2 } from "../../core/util.js";
import { shared, who } from "../household.js";
import { NID, coverOf, lnListening, mdef, setLnListening, winEnd } from "./live.js";
import { isLive } from "./quick.js";

/* ---------- Live trial reminders ----------
   Native app: @capacitor/local-notifications, through window.Capacitor.Plugins (no bundler). Up to 60 upcoming moments
   are scheduled at a time (iOS keeps at most 64), refreshed whenever the app comes back to the front.
   Web: the Notification API, only while a tab is open, plus a calendar file. Skipped quietly in the Claude preview. */
export const lnPlugin = () => { try { const C = window.Capacitor; if (window.claude || !C || !C.Plugins || !C.Plugins.LocalNotifications) return null; if (typeof C.isNativePlatform === "function" && !C.isNativePlatform()) return null; return C.Plugins.LocalNotifications; } catch (e) { return null; } };
export const webNote = () => { try { return !window.claude && !lnPlugin() && typeof window.Notification === "function" && typeof Notification.requestPermission === "function"; } catch (e) { return false; } };
export let remChain = Promise.resolve();
export const remDo = (fn) => (remChain = remChain.then(fn).catch(() => { /* reminders are optional: never break the trial */ }));
export function noteText(x) {
  const d = mdef(x), i = coverOf(x), turn = shared() ? (who(i) === "You" ? t("trial.reminders.your_turn") : t("trial.reminders.s_turn", { i: who(i) })) : "";
  return { title: t("trial.reminders.text", { label: d.label }), body: t("trial.reminders.you_have_minutes", { v1: turn + (x.kind === "night" ? t("trial.reminders.the_puppy_is_awake_and") : ""), win: x.win }) };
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
    await lnCancelOurs(ln);
    if (!isLive(t) || t.status !== "running" || t.live.rem.native !== "on") return;
    const L = t.live, now = Date.now(), list = L.moments.filter((x) => x.st === "due" && x.at > now).slice(0, 60);
    if (!list.length) return;
    const r = await ln.schedule({ notifications: list.map((x) => Object.assign({ id: NID + L.moments.indexOf(x), schedule: { at: new Date(x.at), allowWhileIdle: true }, extra: { moment: x.id } }, noteText(x))) });
    L.rem.inexact = !!(r && r.warning);
  });
}
export function liveCancel() { return remDo(async () => { const ln = lnPlugin(); if (ln) await lnCancelOurs(ln); }); }
export function liveListen() {
  const ln = lnPlugin(); if (!ln || lnListening || typeof ln.addListener !== "function") return; setLnListening(true);
  try { const r = ln.addListener("localNotificationActionPerformed", () => { if (S.view !== "trial") go("trial"); }); if (r && typeof r.catch === "function") r.catch(() => {}); } catch (e) { /* no listener: the reminder still opens the app */ }
}
export async function remindOn() {
  const t = S.trial, ln = lnPlugin(); if (!isLive(t) || !ln) return;
  const L = t.live;
  try { const p = await ln.requestPermissions(); L.rem.native = p && p.display === "granted" ? "on" : "denied"; } catch (e) { L.rem.native = "denied"; }
  S.liveSetup.remNative = L.rem.native === "on" ? "on" : "off";
  save(); render();
  if (L.rem.native === "on") { await liveSchedule(); save(); if (S.view === "trial") render(); }
}
export function remindOff() { const t = S.trial; if (!isLive(t)) return; t.live.rem.native = "off"; S.liveSetup.remNative = "off"; liveCancel(); save(); render(); }
export async function remindExact() { const ln = lnPlugin(); if (ln && typeof ln.changeExactNotificationSetting === "function") { try { await ln.changeExactNotificationSetting(); } catch (e) { /* settings screen not available */ } liveSchedule(); } }
export async function remindWeb() {
  const t = S.trial; if (!isLive(t) || !webNote()) return;
  let p = "denied";
  try { p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission(); } catch (e) { p = "denied"; }
  t.live.rem.web = p === "granted" ? "on" : p === "denied" ? "denied" : "off"; S.liveSetup.remWeb = t.live.rem.web === "on" ? "on" : "off";
  save(); render();
}
export function webShow(x) {
  const t = S.trial; if (!isLive(t) || t.live.rem.web !== "on" || !webNote() || Notification.permission !== "granted") return;
  const n = noteText(x), opt = { body: n.body, tag: "trialrun-" + x.id };
  try { new Notification(n.title, opt); }
  catch (e) { try { if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then((r) => r.showNotification(n.title, opt)).catch(() => {}); } catch (e2) { /* no notifications here */ } }
}
/* Every moment still to come, as a calendar file with an alert at the start of each. Times are local ("floating"). */
export function liveIcs() {
  const tt = S.trial; if (!isLive(tt)) return;
  const L = tt.live, now = Date.now(), stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const loc = (ms) => { const d = new Date(ms); return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "T" + pad2(d.getHours()) + pad2(d.getMinutes()) + "00"; };
  const tx = (s) => String(s).replace(/[\\;,]/g, (c) => "\\" + c);
  const fold = (l) => (l.length <= 70 ? l : l.match(/.{1,70}/g).join("\r\n "));
  const ev = [], list = L.moments.filter((x) => x.st === "due" && winEnd(x) > now);
  list.forEach((x) => {
    const n = noteText(x), d = mdef(x);
    ev.push("BEGIN:VEVENT", "UID:trialrun-" + L.id + "-" + x.id + "@trialrun", "DTSTAMP:" + stamp, "DTSTART:" + loc(x.at), "DURATION:PT" + x.win + "M", "SUMMARY:" + tx(n.title), "DESCRIPTION:" + tx(n.body + " " + d.what), "BEGIN:VALARM", "TRIGGER:PT0M", "ACTION:DISPLAY", "DESCRIPTION:" + tx(d.label), "END:VALARM", "END:VEVENT");
  });
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//" + BRAND.name + "//Prototype//EN", "X-WR-CALNAME:" + t("trial.reminders.ics_calendar_name")].concat(ev, ["END:VCALENDAR"]).map(fold).join("\r\n");
  const status = (m) => { const n = $("#ics-status"); if (n) n.textContent = m; };
  if (window.claude && typeof window.claude.use === "function") {
    window.claude.use("downloads").then((dl) => {
      if (!dl) return status(t("trial.reminders.saving_files_is_not_available"));
      return dl.save({ filename: "trial-run-live-trial.ics", data: ics }).then(() => status(t("trial.reminders.calendar_file_saved_open_it")),
        (e) => status(e && e.code === "declined" ? t("trial.reminders.no_file_saved") : t("trial.reminders.the_file_could_not_be")));
    });
    return;
  }
  try {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" })); a.download = "trial-run-live-trial.ics";
    document.body.appendChild(a); a.click(); a.remove();
    status(t("trial.reminders.calendar_file_downloaded_open_it", { length: list.length }));
  } catch (e) { status(t("trial.reminders.this_browser_could_not_create")); }
}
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
