/* Reminders from the server for live households (worker/push): the Me card. liveHouseholds flag only.
   - Browsers: Web Push through the service worker (sw.js shows them), with the VAPID public key from config.js
     (vapidPublicKey). Works on the hosted site; not in the Claude preview or the single-file build.
   - Native apps: the @capacitor/push-notifications plugin, when it is installed (see docs/live-households.md). iOS gives
     an APNs device token, Android an FCM registration token.
   The person on duty is reminded first; the others only if it is still not done a little later (the Worker decides).
   Everyone sets their own quiet hours, kept with their account. */
import { t } from "../../core/i18n.js";
import { onChange, registerAction, registerMeCard } from "../../core/registry.js";
import { $, esc, meHead, meSubHead } from "../../core/ui.js";
import { pad2 } from "../../core/util.js";
import { notifyExt } from "../trial/reminders.js";
import { LH_ON } from "./sync.js";
registerMeCard("lh-push", "reminders");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

const KEY = "trialrun.push.v1";
const cfg = () => window.TR_CONFIG || {};
/* state: idle | on | off | denied | unsupported | busy */
export const PUSH = { loaded: false, state: "idle", prefs: null, msg: "" };
const mineSaved = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } };
const keepMine = (v) => { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch (e) { /* in memory only */ } };

export function nativePush() {
  try { const C = window.Capacitor; if (window.claude || !C || !C.Plugins || !C.Plugins.PushNotifications) return null; if (typeof C.isNativePlatform === "function" && !C.isNativePlatform()) return null; return C.Plugins.PushNotifications; } catch (e) { return null; }
}
export function webPushOk() {
  try { return !window.claude && !window.Capacitor && !!cfg().vapidPublicKey && "serviceWorker" in navigator && "PushManager" in window && typeof Notification === "function"; } catch (e) { return false; }
}
export const pushKind = () => (nativePush() ? "native" : webPushOk() ? "web" : null);
function keyBytes(b64) {
  const s = (b64 + "===".slice((b64.length + 3) % 4)).replace(/-/g, "+").replace(/_/g, "/"), raw = atob(s), out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
const within = (p, ms) => Promise.race([p, new Promise((res, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

async function subscribeWeb() {
  const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (perm !== "granted") return { denied: true };
  const reg = await within(navigator.serviceWorker.ready, 8000);
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(cfg().vapidPublicKey) }));
  const j = sub.toJSON();
  return { platform: "web", endpoint: j.endpoint, p256dh: j.keys && j.keys.p256dh, auth: j.keys && j.keys.auth };
}
async function subscribeNative(P) {
  const perm = await P.requestPermissions();
  if (!perm || perm.receive !== "granted") return { denied: true };
  const token = await within(new Promise((res, rej) => {
    P.addListener("registration", (tk) => res(tk && tk.value));
    P.addListener("registrationError", (e) => rej(e));
    P.register();
  }), 15000);
  const ios = window.Capacitor.getPlatform && window.Capacitor.getPlatform() === "ios";
  return { platform: ios ? "apns" : "fcm", endpoint: token };
}

export async function pushOn() {
  const kind = pushKind(); if (!kind) { PUSH.state = "unsupported"; return; }
  PUSH.state = "busy"; PUSH.msg = t("live.push.turning_on"); draw();
  try {
    const s = kind === "web" ? await subscribeWeb() : await subscribeNative(nativePush());
    if (s.denied) { PUSH.state = "denied"; PUSH.msg = ""; draw(); return; }
    const r = await TRCloud.pushSubscribe(s.platform, s.endpoint, s.p256dh, s.auth);
    if (!r.ok) { PUSH.state = "off"; PUSH.msg = r.error.message; draw(); return; }
    keepMine({ platform: s.platform, endpoint: s.endpoint });
    PUSH.state = "on"; PUSH.msg = t("live.push.on_now");
  } catch (e) { PUSH.state = "off"; PUSH.msg = t("live.push.could_not"); }
  draw();
}
export async function pushOff() {
  const m = mineSaved(); PUSH.state = "busy"; draw();
  try {
    if (m && m.platform === "web" && "serviceWorker" in navigator) { const reg = await within(navigator.serviceWorker.ready, 5000); const sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); }
  } catch (e) { /* the server copy is removed below either way */ }
  if (m) await TRCloud.pushUnsubscribe(m.endpoint);
  keepMine(null); PUSH.state = "off"; PUSH.msg = t("live.push.off_now"); draw();
}
async function loadPrefs() {
  PUSH.loaded = true;
  PUSH.state = pushKind() ? (mineSaved() ? "on" : "off") : "unsupported";
  const r = await TRCloud.pushPrefs();
  PUSH.prefs = r.ok && r.prefs ? r.prefs : { live_reminders: true, quiet_from: null, quiet_to: null, tz: zone() };
  draw();
}
const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/London"; } catch (e) { return "Europe/London"; } };
async function savePrefs(change) {
  PUSH.prefs = Object.assign({}, PUSH.prefs, change, { tz: zone() });
  const r = await TRCloud.pushSetPrefs(PUSH.prefs);
  PUSH.msg = r.ok ? t("live.push.saved") : r.error.message; draw();
}

const HOURS = Array.from({ length: 24 }, (x, h) => h);
export function pushHtml() {
  /* In the apps with the nativePush flag, the Notifications card in Me (features/notify/push.js) does this instead. */
  if (notifyExt.ownsPush) return "";
  if (!PUSH.loaded) { loadPrefs(); }
  const p = PUSH.prefs || { live_reminders: true, quiet_from: null, quiet_to: null };
  const opt = (v, cur) => `<option value="${v}" ${v === cur ? "selected" : ""}>${v === "" ? t("live.push.no_quiet") : pad2(v) + ":00"}</option>`;
  const device = PUSH.state === "on" ? `<p class="small">${t("live.push.device_on")}</p><button class="btn ghost" data-act="lhpushoff">${t("live.push.turn_off")}</button>`
    : PUSH.state === "denied" ? `<p class="small">${t("live.push.denied")}</p>`
    : PUSH.state === "unsupported" ? `<p class="small">${t("live.push.unsupported")}</p>`
    : PUSH.state === "busy" ? "" : `<button class="btn ghost" data-act="lhpushon">${t("live.push.turn_on")}</button>`;
  const q = p.quiet_from == null ? "" : p.quiet_from;
  return `<div class="card" id="lh-push">${meHead(t("live.push.title"))}<p class="small">${t("live.push.text")}</p>
    ${device}
    <label class="row"><input type="checkbox" id="lh-rem" ${p.live_reminders ? "checked" : ""}> <span class="grow">${t("live.push.for_live")}</span></label>
    ${meSubHead(t("live.push.quiet_title"))}<p class="small">${t("live.push.quiet_text")}</p>
    <div class="pair"><div><label for="lh-qf">${t("live.push.from")}</label><select id="lh-qf" class="sel">${opt("", q)}${HOURS.map((h) => opt(h, q)).join("")}</select></div>
    <div><label for="lh-qt">${t("live.push.to")}</label><select id="lh-qt" class="sel" ${q === "" ? "disabled" : ""}>${HOURS.map((h) => opt(h, p.quiet_to == null ? 7 : p.quiet_to)).join("")}</select></div></div>
    <p class="small" id="lh-push-msg" role="status" aria-live="polite">${esc(PUSH.msg)}</p></div>`;
}
function draw() { const n = $("#lh-push"); if (n) n.outerHTML = pushHtml(); }

if (LH_ON) {
  registerAction("lhpushon", () => { pushOn(); });
  registerAction("lhpushoff", () => { pushOff(); });
  onChange("#lh-rem", (el) => { savePrefs({ live_reminders: el.checked }); });
  onChange("#lh-qf, #lh-qt", () => {
    const f = $("#lh-qf").value, to = +$("#lh-qt").value;
    savePrefs(f === "" ? { quiet_from: null, quiet_to: null } : { quiet_from: +f, quiet_to: to });
  });
  if (window.TRCloud && typeof TRCloud.onChange === "function") TRCloud.onChange(() => { PUSH.loaded = false; PUSH.prefs = null; PUSH.msg = ""; });
}
