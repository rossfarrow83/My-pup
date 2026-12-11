/* The pilot kit's own storage on the phone, and the details attached to feedback (the pilot flag; docs/pilot.md).

   Kept apart from the app's saved progress (S), so none of it is synced to the account with the progress:
     trialrun.pilot.v1 = { outbox: [feedback waiting to be sent], code: "pilot code from a link", want: true once the
                          person pressed Join before signing in, joined: { label, at } once in a pilot group }
   Feedback waits in the outbox only after the person pressed Send (with accounts off, or before signing in). It is
   deleted from the phone as soon as the server has it, or when the person deletes it in Me. */
import { FLAGS, flag } from "../../core/flags.js";
import { LOCALE } from "../../core/i18n.js";
import { S } from "../../core/state.js";

export const pilotOn = () => flag("pilot") === true;
/* The app's version, as in package.json (core/version.js, kept in step by scripts/version.mjs). */
export { APP_VERSION } from "../../core/version.js";
export const PILOT_KEY = "trialrun.pilot.v1";
export const OUTBOX_MAX = 10;
export const IMAGE_MAX = 400000;   /* characters of the picture's data: URL; the database refuses more */

const blank = () => ({ outbox: [], code: "", want: false, joined: null });
let cache = null;
export function pilotStore() {
  if (cache) return cache;
  cache = blank();
  try {
    const d = JSON.parse(localStorage.getItem(PILOT_KEY) || "null");
    if (d && typeof d === "object") {
      cache.outbox = Array.isArray(d.outbox) ? d.outbox.filter((x) => x && typeof x.id === "string").slice(-OUTBOX_MAX) : [];
      cache.code = typeof d.code === "string" ? d.code.slice(0, 32) : "";
      cache.want = d.want === true;
      cache.joined = d.joined && typeof d.joined.label === "string" ? { label: d.joined.label.slice(0, 80), at: d.joined.at || null } : null;
    }
  } catch (e) { /* nothing saved, or storage unavailable */ }
  return cache;
}
/* Saves the store. False when the phone's storage is full or unavailable (the caller says so). */
export function savePilot() {
  try { localStorage.setItem(PILOT_KEY, JSON.stringify(pilotStore())); return true; } catch (e) { return false; }
}

export const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32);
/* Shown as XXXXX-XXXXX, as the console prints them. */
export const showCode = (c) => (c.length === 10 ? c.slice(0, 5) + "-" + c.slice(5) : c);

export function uuid() {
  if (window.crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = new Uint8Array(16); crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
}

/* ---------- The details attached to feedback ---------- */
/* Coarse on purpose: the browser's name and main version, the kind of device and the screen size in CSS pixels.
   Never the full user-agent string, the account, the place or anything typed. The database keeps only these keys
   (pilot_clean_context in 0018_pilot.sql). */
export function browserName(ua) {
  const m = (rx) => { const x = rx.exec(ua); return x ? x[1] : ""; };
  if (/Edg\//.test(ua)) return "Edge " + m(/Edg\/(\d+)/);
  if (/SamsungBrowser\//.test(ua)) return "Samsung Internet " + m(/SamsungBrowser\/(\d+)/);
  if (/Firefox\/|FxiOS\//.test(ua)) return "Firefox " + m(/(?:Firefox|FxiOS)\/(\d+)/);
  if (/CriOS\//.test(ua)) return "Chrome " + m(/CriOS\/(\d+)/);
  if (/Chrome\//.test(ua)) return "Chrome " + m(/Chrome\/(\d+)/);
  if (/Safari\//.test(ua)) return "Safari " + m(/Version\/(\d+)/);
  return "Other";
}
export function deviceKind(ua) {
  if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) return "tablet";
  if (/Mobi|iPhone|Android/.test(ua)) return "phone";
  return "computer";
}
export function platformName(ua) {
  try { if (window.Capacitor && typeof Capacitor.getPlatform === "function" && Capacitor.getPlatform() !== "web") return Capacitor.getPlatform() + " app"; } catch (e) { /* not the app */ }
  if (/iPhone|iPad|iPod/.test(ua)) return "iOS";
  if (/Android/.test(ua)) return "Android";
  if (/Windows/.test(ua)) return "Windows";
  if (/Mac OS X/.test(ua)) return "macOS";
  if (/Linux/.test(ua)) return "Linux";
  return "Other";
}
const installed = () => { try { return !!(window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true; } catch (e) { return false; } };
/* The switched-on flags, by name only (the language list is left out). */
export const flagsOn = () => Object.keys(FLAGS).filter((k) => FLAGS[k] === true).sort();

export function feedbackContext() {
  const ua = String(navigator.userAgent || "");
  return {
    screen: String((S && S.view) || ""),
    app_version: APP_VERSION,
    platform: platformName(ua),
    device: deviceKind(ua),
    browser: browserName(ua),
    viewport: Math.round(window.innerWidth || 0) + "x" + Math.round(window.innerHeight || 0),
    locale: LOCALE.id,
    installed: installed(),
    flags: flagsOn()
  };
}
/* The order the details are shown in, on the check screen and in copied or emailed feedback. */
export const CONTEXT_KEYS = ["screen", "app_version", "platform", "device", "browser", "viewport", "locale", "installed", "flags"];
