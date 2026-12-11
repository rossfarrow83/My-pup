/* Native app touches for the store builds (docs/store-review.md). Nothing here runs on the website.

   1. Share sheet (nativeShare flag, off by default). In the iOS and Android apps the share card goes through
      @capacitor/share, the system share sheet: the picture is written to the app's cache folder with
      @capacitor/filesystem and shared with the line and the site link. If the picture cannot be written, the line
      and the link are shared on their own. On the web, or with the flag off, the "share" action is the usual one in
      features/share.js (Web Share with the picture where the browser allows it, otherwise download and copy link).

   2. Ordinary (inexact) reminders on Android, always on in the Android app. The app does not ask for exact alarms
      (android/app/src/main/AndroidManifest.xml removes SCHEDULE_EXACT_ALARM), so every reminder is scheduled with
      isExactNotification: false; Android may deliver it a few minutes late. Without this the plugin would open the
      "Alarms & reminders" settings screen. The reminders code (features/trial/reminders.js) is unchanged: it reads
      the plugin from window.Capacitor.Plugins, which is wrapped here. */
import { flag } from "../../core/flags.js";
import { t } from "../../core/i18n.js";
import { onBoot, registerAction } from "../../core/registry.js";
import { HOSTED } from "../../core/site.js";
import { S } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { stopsDone } from "../road.js";
import { makeShare, shareCanvas, shareText } from "../share.js";

export const ON = flag("nativeShare");

/* The Capacitor runtime, only inside the native app (not the website, not the Claude preview). */
export function nativeCap() {
  try { const C = window.Capacitor; if (window.claude || !C || typeof C.isNativePlatform !== "function" || !C.isNativePlatform()) return null; return C; } catch (e) { return null; }
}
export function plugin(name) {
  const C = nativeCap(); if (!C) return null;
  try { return (C.Plugins && C.Plugins[name]) || (typeof C.registerPlugin === "function" ? C.registerPlugin(name) : null); } catch (e) { return null; }
}
const platform = () => { const C = nativeCap(); try { return C && typeof C.getPlatform === "function" ? C.getPlatform() : ""; } catch (e) { return ""; } };

/* ---------- 1. Share sheet ---------- */
const FILE = "trial-run-progress.png";
async function writePicture(c) {
  const fs = plugin("Filesystem"); if (!fs || typeof fs.writeFile !== "function") return "";
  try {
    const data = c.toDataURL("image/png").split(",")[1] || "";
    const r = await fs.writeFile({ path: FILE, data, directory: "CACHE", recursive: true });
    return r && typeof r.uri === "string" ? r.uri : "";
  } catch (e) { return ""; }
}
export async function nativeShareCard() {
  const out = $("#share-out"), sh = plugin("Share"); if (!out) return;
  if (!sh || typeof sh.share !== "function") return makeShare();
  out.innerHTML = `<p class="small">${t("share.making_the_picture")}</p>`;
  const withName = !!S.share.withName && !!(S.share.me || "").trim(), line = shareText(withName), c = await shareCanvas(withName);
  const uri = await writePicture(c);
  out.innerHTML = `<img class="share-img" id="share-img" src="${c.toDataURL("image/png")}" alt="${t("share.a_picture_of_the_puppy", { v1: esc(line) })}">
    <button class="btn" id="share-native">${t("share.share")}</button><p class="small" id="share-st"></p>`;
  const st = (m) => { const n = $("#share-st"); if (n) n.textContent = m; };
  const go = $("#share-native");
  if (go) go.addEventListener("click", async () => {
    try {
      const opts = { text: line, url: HOSTED, dialogTitle: t("share.share") };
      if (uri) opts.files = [uri];
      await sh.share(opts);
      st(t("share.shared")); track("share_card", { method: "native", stops: stopsDone(), name: withName, picture: !!uri });
    } catch (e) {
      /* Both plugins report a closed share sheet as "Share canceled". */
      st(/cancel/i.test(String((e && e.message) || e)) ? t("share.not_shared") : t("share.sharing_did_not_work_here"));
    }
  });
}
export const useNativeShare = () => ON && !!plugin("Share");
if (ON) registerAction("share", () => (useNativeShare() ? nativeShareCard() : makeShare()));

/* ---------- 2. Ordinary reminders on Android ---------- */
const WRAPPED = new WeakSet();   // not a property check: a Capacitor plugin answers every property name with a method
export function inexact(ln) {
  if (!ln || WRAPPED.has(ln)) return ln;
  const schedule = (opts) => {
    const o = Object.assign({}, opts || {});
    if (Array.isArray(o.notifications)) o.notifications = o.notifications.map((n) => Object.assign({}, n, { isExactNotification: false }));
    return ln.schedule(o);
  };
  const p = new Proxy(ln, {
    get(target, prop) {
      if (prop === "schedule") return schedule;
      /* No exact alarms to ask for, so the trial never offers "Allow reminders on time". */
      if (prop === "changeExactNotificationSetting" || prop === "checkExactNotificationSetting") return undefined;
      const v = target[prop];
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  WRAPPED.add(p);
  return p;
}
export function wrapReminders() {
  const C = nativeCap(); if (!C || platform() !== "android" || !C.Plugins || !C.Plugins.LocalNotifications) return false;
  try { C.Plugins.LocalNotifications = inexact(C.Plugins.LocalNotifications); return true; } catch (e) { return false; }
}
wrapReminders();
onBoot(wrapReminders);
