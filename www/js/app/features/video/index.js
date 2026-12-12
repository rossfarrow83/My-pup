/* The micro-video hub in the app (videoHub flag; docs/video.md). Loaded only with the flag on (main.js, later(...)).

   Approved lesson clips (supabase/migrations/0037_video.sql): one call to video_published with the public key, never the
   person's session (which clips someone watches is nobody's business), then one call to the storage service to sign the
   clips' paths for an hour. The bucket is private: only an approved clip's files can be signed, so a draft or a withdrawn
   clip never reaches the app. A clip goes on its lesson card (features/learn/cards.js, through videoExt in
   features/learn/media.js), in this language where there is one, else in English with English captions.

   The player: never plays by itself (no autoplay, no loop, whatever the motion setting); captions on when it starts
   unless the person switched that off in Me; the transcript and what the clip shows, behind a button; with Save data
   (the browser's data saver, mobile data, or the Me setting) nothing loads until the person presses play, otherwise only
   its first bytes (preload="metadata"). Clips are not kept for offline use: the service worker never caches other
   sites (www/sw.js), and the app does not ask it to.

   Settings live on this device only (localStorage trialrun.video.v1: { captions, saveData }), never in the synced
   progress. Nothing is sent about what is watched. */
import { addStrings } from "../../core/content.js";
import { LOCALE, formatNumber, plainJson, t } from "../../core/i18n.js";
import { onAfterRender, onChange, registerAction, registerMeCard } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc, meHead } from "../../core/ui.js";
import { fmtDur } from "../../core/util.js";
import { catMode } from "../cats/species.js";
import { videoExt } from "../learn/media.js";
import { localPreview } from "../local.js";
registerMeCard("vh-me", "settings");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

addStrings("video");

export const BUCKET = "lesson-videos";
export const SIGN_SECONDS = 3600;
const KEY = "trialrun.video.v1";
/* What the app holds: clips by card id for this page's course and language; null until fetched, false when it failed. */
export const HUB = { clips: null, course: "", lang: "", signedAt: 0, busy: false, open: {} };

/* ---------- Settings on this device ---------- */
export function prefs() {
  let p = {};
  try { p = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { p = {}; }
  return { captions: p.captions !== false, saveData: p.saveData === true };
}
function setPref(k, v) {
  const p = prefs(); p[k] = v;
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* private mode: for this page only */ }
}
/* Save data: the Me setting, the browser's data saver, or mobile data (where the browser says so). */
export function saving() {
  const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  return prefs().saveData || !!(c && (c.saveData || c.type === "cellular" || /(^|-)2g$/.test(c.effectiveType || "")));
}

/* ---------- Fetching ---------- */
const config = () => {
  const c = window.TR_CONFIG || {}, url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "";
  const key = typeof c.supabaseAnonKey === "string" ? c.supabaseAnonKey.trim() : "";
  return url && key ? { url, key } : null;
};
export const hubOn = () => !!(config() && !localPreview());
export const courseNow = () => (catMode ? "kitten" : S.track === "rescue" ? "rescue" : "puppy");
const str = (x, n) => (typeof x === "string" ? x.trim().slice(0, n) : "");
const path = (x, id) => (typeof x === "string" && x.startsWith(id + "/") && /^[0-9a-f-]{36}\/(clip\.(mp4|webm)|captions\.vtt|poster\.jpg)$/.test(x) ? x : "");
/* Only the fields we use, checked. */
export function clipClean(x) {
  if (!x || typeof x !== "object" || !/^[0-9a-f-]{36}$/.test(x.id || "") || !/^l([1-9]|1[0-2])-(c[1-9]|eyes)$/.test(x.card_id || "")) return null;
  const c = { id: x.id, card: x.card_id, lang: ["en", "de", "cy"].includes(x.lang) ? x.lang : "en", title: str(x.title, 120), alt: str(x.alt_text, 500),
    transcript: str(x.transcript, 5000), duration: +x.duration_s || 0, bytes: +x.bytes || 0, mime: x.mime === "video/webm" ? "video/webm" : "video/mp4",
    video: path(x.video_path, x.id), captions: path(x.captions_path, x.id), poster: path(x.poster_path, x.id) };
  return c.title && c.alt && c.transcript && c.video && c.captions ? c : null;
}
async function post(url, key, body) {
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 15000) : 0;
  try {
    const res = await fetch(url, { method: "POST", headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: plainJson(body), credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal: ctl ? ctl.signal : undefined });
    return res.ok ? await res.json() : null;
  } catch (e) { return null; } finally { clearTimeout(timer); }
}
/* The approved clips, signed. Returns { cardId: clip } or null when it could not be fetched. */
export async function fetchClips(course, lang) {
  const c = config(); if (!c) return null;
  const list = await post(c.url + "/rest/v1/rpc/video_published", c.key, { p_course: course, p_lang: lang });
  if (!Array.isArray(list)) return null;
  const clips = list.map(clipClean).filter(Boolean);
  const byCard = {};
  for (const x of clips) if (!byCard[x.card] || (x.lang === lang && byCard[x.card].lang !== lang)) byCard[x.card] = x;
  const use = Object.values(byCard), paths = use.flatMap((x) => [x.video, x.captions, x.poster].filter(Boolean));
  if (!paths.length) return {};
  const signed = await post(c.url + "/storage/v1/object/sign/" + BUCKET, c.key, { expiresIn: SIGN_SECONDS, paths });
  if (!Array.isArray(signed)) return null;
  const url = (p) => { const s = signed.find((y) => y && y.path === p && typeof y.signedURL === "string" && !y.error); return s ? c.url + "/storage/v1" + s.signedURL : ""; };
  const out = {};
  for (const x of use) {
    const v = Object.assign({}, x, { hub: true, src: url(x.video), captionsUrl: url(x.captions), posterUrl: x.poster ? url(x.poster) : "" });
    if (v.src && v.captionsUrl) out[x.card] = v;
  }
  return out;
}
function load() {
  const course = courseNow(), lang = LOCALE.id;
  const fresh = HUB.clips && HUB.course === course && HUB.lang === lang && Date.now() - HUB.signedAt < (SIGN_SECONDS - 600) * 1000;
  if (HUB.busy || fresh || (HUB.clips === false && HUB.course === course)) return;
  HUB.busy = true; HUB.course = course; HUB.lang = lang;
  fetchClips(course, lang).then((clips) => {
    HUB.busy = false; HUB.clips = clips || false; HUB.signedAt = Date.now();
    if (clips && Object.keys(clips).length && S.view === "learn") { const v = $("#view"), y = v ? v.scrollTop : 0; render(); const w = $("#view"); if (w) w.scrollTop = y; }
    else if (clips && Object.keys(clips).length && S.view === "me") render();
  });
}

/* ---------- The player ---------- */
const LANG_NAMES = { en: "English", de: "Deutsch", cy: "Cymraeg" };
export function hubHtml(v) {
  const id = esc(v.id), save = saving(), on = prefs().captions;
  const size = t("video.size_mb", { n: formatNumber(Math.max(0.1, v.bytes / 1048576), { maximumFractionDigits: 1 }) });
  const open = !!HUB.open[v.id];
  return `<figure class="vid vhub" data-vhub="${id}">
    <video controls playsinline crossorigin="anonymous" preload="${save ? "none" : "metadata"}" ${v.posterUrl ? `poster="${esc(v.posterUrl)}"` : ""} data-vhsrc="${esc(v.src)}" aria-label="${esc(v.title)}" aria-describedby="vh-alt-${id}">
      <track kind="captions" srclang="${esc(v.lang)}" label="${esc(LANG_NAMES[v.lang])}" src="${esc(v.captionsUrl)}" ${on ? "default" : ""}></video>
    <span class="sr-only" id="vh-alt-${id}" lang="${esc(v.lang)}">${esc(v.alt)}</span>
    <figcaption class="small">${esc(v.title)} · ${fmtDur(v.duration)} · ${on ? t("video.captions_on") : t("video.captions_off")}${save ? ` · ${t("video.saving", { size })}` : ""}</figcaption>
    <p class="small vh-err" id="vh-err-${id}" role="status" hidden></p>
    <button class="btn ghost vh-txbtn" data-act="vhtx" data-id="${id}" aria-expanded="${open}" aria-controls="vh-tx-${id}">${open ? t("video.hide_transcript") : t("video.show_transcript")}</button>
    <div class="tx vh-tx" id="vh-tx-${id}" role="region" tabindex="0" aria-label="${esc(t("video.transcript_of", { title: v.title }))}" lang="${esc(v.lang)}" ${open ? "" : "hidden"}><p><b>${t("video.what_it_shows")}</b> ${esc(v.alt)}</p><p>${esc(v.transcript)}</p></div>
  </figure>`;
}
export function hubWire() {
  document.querySelectorAll("#view video[data-vhsrc]").forEach((vd) => {
    if (vd.dataset.wired) return; vd.dataset.wired = "1";
    vd.autoplay = false; vd.loop = false; vd.removeAttribute("autoplay");
    const on = prefs().captions;
    const cap = () => { for (const tt of vd.textTracks || []) if (tt.kind === "captions" || tt.kind === "subtitles") tt.mode = on ? "showing" : "disabled"; };
    cap(); vd.addEventListener("loadedmetadata", cap);
    vd.addEventListener("error", () => { const f = vd.closest("figure"), e = f && f.querySelector(".vh-err"); if (e) { e.hidden = false; e.textContent = t("video.could_not_load"); } });
    vd.src = vd.dataset.vhsrc;
  });
}
registerAction("vhtx", (d) => {
  const id = d.id; HUB.open[id] = !HUB.open[id];
  const b = document.querySelector(`[data-act="vhtx"][data-id="${CSS.escape(id)}"]`), n = document.getElementById("vh-tx-" + id);
  if (b) { b.setAttribute("aria-expanded", String(HUB.open[id])); b.textContent = HUB.open[id] ? t("video.hide_transcript") : t("video.show_transcript"); }
  if (n) n.hidden = !HUB.open[id];
});

/* ---------- Me: the settings, once there is a clip for this course ---------- */
export function meCardHtml() {
  const p = prefs();
  return `<div class="card" id="vh-me">${meHead(t("video.me_heading"))}<p class="small">${t("video.me_intro")}</p>
    <label class="check"><input type="checkbox" id="vh-me-captions" ${p.captions ? "checked" : ""}> ${t("video.me_captions")}</label>
    <label class="check"><input type="checkbox" id="vh-me-save" ${p.saveData ? "checked" : ""} aria-describedby="vh-me-save-note"> ${t("video.me_save")}</label>
    <p class="small" id="vh-me-save-note">${t("video.me_save_note")}</p>
    <p class="small">${t("video.me_offline")}</p></div>`;
}
onChange("#vh-me-captions", (el) => setPref("captions", !!el.checked));
onChange("#vh-me-save", (el) => setPref("saveData", !!el.checked));

/* ---------- Wiring ---------- */
videoExt.card = (id) => (HUB.clips && HUB.course === courseNow() && HUB.clips[id]) || null;
videoExt.html = hubHtml;
videoExt.wire = hubWire;
onAfterRender(() => {
  if (!hubOn()) return;
  load();
  if (S.view === "me" && HUB.clips && Object.keys(HUB.clips).length && !$("#vh-me")) {
    const after = $("#badges"), v = $("#view");
    if (after) after.insertAdjacentHTML("afterend", meCardHtml()); else if (v) v.insertAdjacentHTML("beforeend", meCardHtml());
  }
});
