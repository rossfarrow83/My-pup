/* Remote push for the iOS and Android apps (nativePush flag; docs/notifications.md). The server (worker/push) can
   remind this phone during a live trial shared by the household: the person on duty when a moment opens, the others
   when it is still not done (household hand-overs). Nothing here runs on the website, where live households keep
   Web Push (features/live/push.js).

   The phone registers with Apple (APNs) or Google (FCM) only when all of these hold:
   - the flag is on (this module is not even fetched otherwise) and the app's set-up is done (config.js
     nativePushReady: on Android, registering without the Firebase file would stop the app);
   - the person is signed in;
   - they switched on a category the server sends (NT_REMOTE_CATS) and pressed "Turn on for this phone", after the
     explain-first card if notifications were not allowed yet.
   The device token is saved with push_subscribe (0011), the categories with push_set_categories (0027) and the quiet
   hours with push_set_prefs, so the server follows the same choices as the phone. Signing out, deleting the account or
   turning this off removes the token from the server and unregisters the phone. Tapping a remote notification opens
   the screen it names (data.route, or the #view in data.url). */
import { flag } from "../../core/flags.js";
import { plainJson, t } from "../../core/i18n.js";
import { onBoot, registerAction } from "../../core/registry.js";
import { esc } from "../../core/ui.js";
import { notifyExt } from "../screens-ext.js";
import { NT, ntAsk, ntKeep, ntPrefs, ntRedrawMe, ntWhenViews } from "./index.js";

const cfg = () => window.TR_CONFIG || {};
/* The categories the server may send: a shared live trial's moments and night wakings, and the household's hand-overs. */
export const NT_REMOTE_CATS = ["moments", "nights", "handovers"];
/* The same key as features/live/push.js, so both know this device is registered. */
export const NT_PUSH_KEY = "trialrun.push.v1";

export function ntPushPlugin() {
  try { const C = window.Capacitor; if (window.claude || !C || !C.Plugins || !C.Plugins.PushNotifications) return null; if (typeof C.isNativePlatform !== "function" || !C.isNativePlatform()) return null; return C.Plugins.PushNotifications; } catch (e) { return null; }
}
const platform = () => { try { return window.Capacitor.getPlatform() === "ios" ? "apns" : "fcm"; } catch (e) { return "fcm"; } };
export const ntPushReady = () => !!ntPushPlugin() && cfg().nativePushReady === true;
/* The server only sends reminders for live trials shared by a household (liveHouseholds flag). */
export const ntPushWanted = () => !!ntPushPlugin() && flag("liveHouseholds");
const cloud = () => (window.TRCloud && TRCloud.enabled ? TRCloud : null);
export const ntSignedIn = () => { const c = cloud(); try { return !!(c && c.user && c.user()); } catch (e) { return false; } };
export const ntRemoteCats = () => NT_REMOTE_CATS.filter((c) => ntPrefs().cats[c]);
export const ntConsented = () => !!ntPrefs().cats.handovers;
export const ntSaved = () => { try { const v = JSON.parse(localStorage.getItem(NT_PUSH_KEY) || "null"); return v && (v.platform === "apns" || v.platform === "fcm") ? v : null; } catch (e) { return null; } };
const keepSaved = (v) => { try { if (v) localStorage.setItem(NT_PUSH_KEY, JSON.stringify(v)); else localStorage.removeItem(NT_PUSH_KEY); } catch (e) { /* in memory only */ } };

/* state: off | on | busy */
export const NT_PS = { state: "off", msg: "" };
const within = (p, ms) => Promise.race([p, new Promise((res, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

/* ---------- The server ---------- */
function base() {
  const c = cfg(), url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "";
  return /^https?:\/\/[^\s/]+(:\d+)?$/.test(url) && c.supabaseAnonKey ? { url, key: c.supabaseAnonKey } : null;
}
async function bearer() { const c = cloud(); if (!c || typeof c.accessToken !== "function") return null; try { const r = await c.accessToken(); return r && r.ok ? r.token : null; } catch (e) { return null; } }
export async function ntRpc(name, args) {
  const b = base(), tok = await bearer();
  if (!b || !tok) return { ok: false, code: "not_signed_in" };
  try {
    const res = await fetch(b.url + "/rest/v1/rpc/" + name, { method: "POST", credentials: "omit", cache: "no-store",
      headers: { apikey: b.key, Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: plainJson(args || {}) });
    return res.ok ? { ok: true } : { ok: false, code: "http_" + res.status };
  } catch (e) { return { ok: false, code: "network" }; }
}
const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/London"; } catch (e) { return "Europe/London"; } };
/* The phone's choices, on the server: which categories it may send, and the quiet hours. */
export async function ntSyncPrefs() {
  const p = ntPrefs(), q = p.quiet, none = q.from == null || q.from === q.to, c = cloud();
  await ntRpc("push_set_categories", { p_categories: ntRemoteCats() });
  if (c && typeof c.pushSetPrefs === "function") await c.pushSetPrefs({ live_reminders: ntRemoteCats().length > 0, quiet_from: none ? null : q.from, quiet_to: none ? null : q.to, tz: zone() });
}

/* ---------- Registering ---------- */
let listening = false, waiting = null;
function listen(P) {
  if (listening || typeof P.addListener !== "function") return;
  listening = true;
  const on = (name, fn) => { try { const r = P.addListener(name, fn); if (r && typeof r.catch === "function") r.catch(() => {}); } catch (e) { /* not available */ } };
  on("registration", (tk) => { const w = waiting; waiting = null; if (w) w.res(tk && tk.value); else if (tk && tk.value) refreshed(tk.value); });
  on("registrationError", (e) => { const w = waiting; waiting = null; if (w) w.rej(e); });
  on("pushNotificationActionPerformed", (a) => { const n = a && a.notification; ntWhenViews(() => notifyExt.routeTo(notifyExt.routeOf(n && n.data) || "trial")); });
}
function tokenNow(P) {
  listen(P);
  return within(new Promise((res, rej) => { waiting = { res, rej }; P.register(); }), 15000);
}
/* A token that changed (the systems rotate them): swap the server's copy. */
async function refreshed(value) {
  const old = ntSaved(), c = cloud();
  if (!old || old.endpoint === value || !ntSignedIn() || !c) return;
  const r = await c.pushSubscribe(old.platform, value);
  if (r && r.ok) { await c.pushUnsubscribe(old.endpoint); keepSaved({ platform: old.platform, endpoint: value }); }
}
export async function ntPushOn() {
  const P = ntPushPlugin(), c = cloud();
  if (!ntPushWanted() || !ntPushReady() || !ntSignedIn() || !c) return;
  if (!ntConsented()) { ntPrefs().cats.handovers = true; ntKeep(); }
  if (NT.perm !== "granted") { const a = await ntAsk("handovers"); if (a !== "granted") { NT_PS.msg = a === "denied" ? t("notify.push.denied") : ""; ntRedrawMe(); return; } }
  NT_PS.state = "busy"; NT_PS.msg = t("notify.push.turning_on"); ntRedrawMe();
  try {
    const value = await tokenNow(P);
    if (!value) throw new Error("no token");
    const r = await c.pushSubscribe(platform(), value);
    if (!r || !r.ok) throw new Error("not saved");
    keepSaved({ platform: platform(), endpoint: value });
    await ntSyncPrefs();
    NT_PS.state = "on"; NT_PS.msg = t("notify.push.on_now");
  } catch (e) { NT_PS.state = "off"; NT_PS.msg = t("notify.push.failed"); }
  ntRedrawMe();
}
/* Removes this phone's token from the server and unregisters it. quiet: no message (signing out). */
export async function ntPushOff(quiet) {
  const m = ntSaved(), P = ntPushPlugin(), c = cloud();
  if (!quiet) { NT_PS.state = "busy"; ntRedrawMe(); }
  if (m && c && ntSignedIn()) { try { await c.pushUnsubscribe(m.endpoint); } catch (e) { /* the server drops it once it fails */ } }
  /* Only a phone that registered: on Android without Firebase, unregister() would stop the app as register() would. */
  if (m && ntPushReady() && P && typeof P.unregister === "function") { try { await P.unregister(); } catch (e) { /* not registered */ } }
  keepSaved(null); NT_PS.state = "off";
  if (!quiet) { NT_PS.msg = t("notify.push.off_now"); ntRedrawMe(); }
}

/* Sign-out and account deletion take the token off the server first, while the session still works. */
function wrapCloud() {
  const c = cloud(); if (!c || c.__ntWrapped) return;
  for (const name of ["signOut", "deleteAccount"]) {
    const orig = c[name]; if (typeof orig !== "function") continue;
    c[name] = async function () { if (ntSaved()) { try { await ntPushOff(true); } catch (e) { /* carry on signing out */ } } return orig.apply(this, arguments); };
  }
  c.__ntWrapped = true;
}

/* ---------- A test notification (config.js pushUrl; the push Worker's POST /native/test) ---------- */
async function sendTest() {
  const url = String(cfg().pushUrl || "").replace(/\/+$/, ""), tok = await bearer();
  if (!url || !tok) return;
  NT_PS.msg = t("notify.push.test_sending"); ntRedrawMe();
  let code = "failed";
  try {
    const res = await fetch(url + "/native/test", { method: "POST", credentials: "omit", cache: "no-store", headers: { Authorization: "Bearer " + tok } });
    const j = await res.json().catch(() => ({}));
    code = res.ok ? "sent" : j && j.error === "not_configured" ? "not_configured" : j && j.error === "no_devices" ? "no_devices" : "failed";
  } catch (e) { code = "failed"; }
  NT_PS.msg = { sent: t("notify.push.test_sent"), not_configured: t("notify.push.test_not_configured"), no_devices: t("notify.push.test_no_devices") }[code] || t("notify.push.test_failed");
  ntRedrawMe();
}

/* ---------- Me: a section of the Notifications card ---------- */
export function ntPushHtml() {
  if (!ntPushWanted()) return "";
  let body;
  if (!ntPushReady()) body = `<p class="small">${t("notify.push.not_ready")}</p>`;
  else if (!ntSignedIn()) body = `<p class="small">${t("notify.push.sign_in")}</p>`;
  else if (NT_PS.state === "busy") body = "";
  else if (ntSaved()) body = `<p class="small">${t("notify.push.on")}</p><button class="btn ghost" data-act="ntpushoff">${t("notify.push.turn_off")}</button>${cfg().pushUrl ? `<button class="btn ghost" data-act="ntpushtest">${t("notify.push.test")}</button>` : ""}`;
  else body = `<button class="btn ghost" data-act="ntpushon">${t("notify.push.turn_on")}</button>`;
  return `<h3>${t("notify.push.title")}</h3><p class="small">${t("notify.push.text")}</p>${body}${NT_PS.msg ? `<p class="small" role="status">${esc(NT_PS.msg)}</p>` : ""}`;
}
registerAction("ntpushon", () => { ntPushOn(); });
registerAction("ntpushoff", () => { ntPushOff(); });
registerAction("ntpushtest", () => { sendTest(); });

notifyExt.pushHtml = ntPushHtml;
/* Choices changed in Me: the server follows them, and with no category left that it sends, the phone leaves. */
notifyExt.prefsChanged = () => { if (!ntSaved() || !ntSignedIn()) return; if (!ntRemoteCats().length || !ntConsented()) ntPushOff(); else ntSyncPrefs(); };
/* In the apps, this card replaces the live households' own reminders card (features/live/push.js). */
notifyExt.ownsPush = ntPushWanted();
wrapCloud();
onBoot(() => {
  wrapCloud();
  const P = ntPushPlugin(); if (!P || !ntPushWanted()) return;
  listen(P);
  if (ntSaved()) NT_PS.state = "on";
  /* Registered before: register again so a rotated token reaches the server (only while still signed in and allowed). */
  if (ntSaved() && ntPushReady() && ntSignedIn() && ntConsented()) { try { P.register(); } catch (e) { /* tried again next start */ } }
  if (window.TRCloud && typeof TRCloud.onChange === "function") TRCloud.onChange((u) => { if (!u && ntSaved()) keepSaved(null); NT_PS.msg = ""; });
});
