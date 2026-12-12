/* Small helpers with no app state: dates, shuffling, base64, analytics events. */
import { formatDate, plainText, t } from "./i18n.js";
/* A usage event (js/telemetry.js keeps only catalogued names and values, and only with consent). Text values go without
   the word joiner (core/i18n.js plainText), so a value taken from wording still matches the catalogue. */
const plainProps = (p) => { if (!p || typeof p !== "object") return p; const o = {}; for (const k of Object.keys(p)) o[k] = typeof p[k] === "string" ? plainText(p[k]) : p[k]; return o; };
export const track = (name, props) => { try { window.TRTelemetry && TRTelemetry.track(name, plainProps(props)); } catch (e) { /* analytics must never break the app */ } };
export const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---------- Daily check-in ---------- */
export const pad2 = (n) => String(n).padStart(2, "0");
export const ymd = (d) => d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
export const today = () => ymd(new Date());
export const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return ymd(d); };
export function seeded(str) { let h = 2166136261; for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; }; }
export const b64u = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
export const unb64u = (str) => { const s = atob(str.replace(/-/g, "+").replace(/_/g, "/")); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
/* ---------- Live trial: the same puppy, on the real clock ----------
   The person picks 3 or 7 days. Moments (meals, toilet trips, training, a walk and one night trip) open at real times,
   each with a short window to respond. Nothing runs while the app is closed: when it opens, liveAdvance() replays
   every hour (with tick()) and every window that closed since the last update, in time order, and stops at the
   planned end, so a phone left for weeks catches up in one short loop. Routine and wording are a draft for vet review. */
export const MIN = 60000;
export const HOUR = 3600000;
export const hm = (ms) => { const d = new Date(ms); return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); };
export const longDate = (ms) => formatDate(ms, { weekday: "long", day: "numeric", month: "long" });
export const left = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), mi = Math.floor((s % 3600) / 60), se = s % 60; return h ? t("util.h_min", { h, mi: pad2(mi), count: mi }) : mi ? t("util.min_s", { mi, count: mi, se: pad2(se) }) : se + " s"; };
export const fmtDur = (s) => { s = Math.round(+s || 0); return Math.floor(s / 60) + ":" + pad2(s % 60); };
export const addDays = (ymdStr, n) => { const [y, m, d] = ymdStr.split("-").map(Number); return ymd(new Date(y, m - 1, d + n)); };

/* ---------- Streaks that pause instead of breaking ---------- */
export const dnum = (s) => { const [y, m, d] = s.split("-").map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
export const weekOf = (n) => Math.floor((n + 3) / 7);
