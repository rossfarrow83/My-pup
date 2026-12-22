/* Draft lesson clips (lessonClips flag; docs/lesson-clips.md). Loaded only with the flag on, after the Road (main.js,
   later(..., { after: true })), so nothing here is fetched before the Road is on screen.

   One short narrated clip per lesson, as static files the owner copies in (www/video/lessons/, listed in its
   manifest.json), shown on the lesson's first card while it is still a DRAFT: a visible "Draft – not yet reviewed by a
   vet" badge sits next to it, and the clip itself carries the same label. Nothing loads until a lesson is opened: then
   the manifest (a few hundred bytes), and the poster for that card. The clip and its captions load only when the person
   presses "Watch"; they are never in the service worker's offline list (scripts/sw-list.mjs), and a copy is kept only
   after a play, in the size-limited media cache (www/sw.js), as for the other lesson videos.

   Which clip, if any:
   - the course (puppy or kitten) and the page's language must match: in German or Welsh nothing is shown unless the
     manifest lists a clip in that language (no English fallback for drafts);
   - only entries with status "draft" (anything else is ignored, so "withdrawn" takes one out at once);
   - never in launch mode (config.js launchMode): a draft is unreviewed content, as review-mode.js hides in that mode;
   - an approved clip from the micro-video hub (videoHub flag) or a media/manifest.json video for that card wins: the
     draft is then not drawn at all (features/learn/cards.js deck(): the draft is only offered for an empty first card).

   The player: never plays by itself. "Watch" puts a native player in place of the poster button and starts it, as the
   person asked; with reduced motion it shows the player and waits for them to press play. The player has preload="none",
   so no byte of the clip is fetched before a play (bandwidth: docs/launch-capacity.md). Captions are on unless the
   person switched that off for lesson videos (the micro-video hub's Me setting, trialrun.video.v1 on this device).
   The speed is the one chosen for Listen (S.media.rate). A transcript button shows the caption text. Arrow keys on the
   player stay with the player (they do not move to the next card).

   Usage statistics, only with consent (core/util.js track): lesson_clip_play and lesson_clip_complete, with the course
   and the lesson number. Nothing else about watching is kept or sent. */
import { addStrings } from "../../core/content.js";
import { FLAGS } from "../../core/flags.js";
import { LOCALE, t } from "../../core/i18n.js";
import { onAfterRender, registerAction } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { MEDIA_RATES, S } from "../../core/state.js";
import { RM, esc } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { catMode } from "../cats/species.js";
import { clipExt, mediaCache } from "../learn/media.js";
import { LESSONS, MODULES } from "../learn/lessons.js";
import { addStyle } from "./style.js";

addStrings("lessonclips");
addStyle();

export const MANIFEST = "video/lessons/manifest.json";
export const COURSES = ["puppy", "kitten"];
export const NEEDS = ["vet", "behaviourist", "both"];
const LANGS = ["en", "de", "cy"];
const LANG_NAMES = { en: "English", de: "Deutsch", cy: "Cymraeg" };
/* What the app holds: the cleaned manifest (null until fetched, false when it could not be), what is open, transcripts. */
export const LC = { clips: null, busy: false, open: {}, tx: {}, text: {}, played: {} };

/* ---------- The manifest ---------- */
/* Where a clip's three files are: video/lessons/<course>/<lesson id>/ for English, with a <lang>/ folder below that for
   another language. */
export const clipBase = (course, lesson, lang) => `video/lessons/${course}/${lesson}/` + (lang === "en" ? "" : lang + "/");
/* Only well-formed draft entries, with the fields we use. */
export function manifestClean(m) {
  const list = m && Array.isArray(m.clips) ? m.clips : [], out = [], seen = new Set();
  for (const x of list.slice(0, 200)) {
    if (!x || typeof x !== "object" || x.status !== "draft" || !COURSES.includes(x.course) || !NEEDS.includes(x.needs)) continue;
    const mm = /^lesson-([1-9]|1[0-2])$/.exec(typeof x.lesson === "string" ? x.lesson : ""); if (!mm) continue;
    const lang = typeof x.lang === "string" && x.lang ? x.lang : "en"; if (!LANGS.includes(lang)) continue;
    const duration = +x.duration; if (!(duration > 0 && duration <= 120)) continue;
    const key = `${x.course}.${x.lesson}.${lang}`; if (seen.has(key)) continue; seen.add(key);
    const base = clipBase(x.course, x.lesson, lang);
    out.push({ key, draft: true, course: x.course, lesson: x.lesson, n: +mm[1], lang, duration, needs: x.needs,
      src: base + "clip.mp4", captions: base + "captions.vtt", poster: base + "poster.jpg" });
  }
  return out;
}
const offline = () => window.claude || /claude/i.test(location.hostname) || (!/^https?:$/.test(location.protocol) && !window.Capacitor);
function load() {
  if (LC.busy || LC.clips !== null) return;
  if (offline()) { LC.clips = false; return; }
  LC.busy = true;
  fetch(MANIFEST, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((m) => manifestClean(m), () => null).then((clips) => {
    LC.busy = false; LC.clips = clips || false;
    if (clips && clips.length && S.view === "learn" && LESSONS[S.learn.open] && S.learn.card === 0) {
      const v = document.getElementById("view"), y = v ? v.scrollTop : 0; render(); const w = document.getElementById("view"); if (w) w.scrollTop = y;
    }
  });
}

/* ---------- Which clip goes on a lesson's first card ---------- */
export const courseNow = () => (catMode ? "kitten" : S.track === "rescue" ? "rescue" : "puppy");
const launchMode = () => !!(window.TR_CONFIG && window.TR_CONFIG.launchMode === true);
export function clipFor(n) {
  if (!LC.clips || launchMode()) return null;
  const course = courseNow(), lang = LOCALE.id;
  return LC.clips.find((c) => c.course === course && c.n === n && c.lang === lang) || null;
}
/* "about 30 seconds": to the nearest 5 seconds, at least 5 */
export const aboutSeconds = (d) => Math.max(5, Math.round(d / 5) * 5);
const reviewModeOn = () => { if (!FLAGS.reviewMode) return false; try { return sessionStorage.getItem("trialrun.review") === "1"; } catch (e) { return false; } };
const captionsWanted = () => { try { return (JSON.parse(localStorage.getItem("trialrun.video.v1") || "{}") || {}).captions !== false; } catch (e) { return true; } };
const ids = (c) => c.key.replace(/\./g, "-");
const titleOf = (c) => MODULES[c.n - 1] || "";

/* ---------- Drawing ---------- */
const PLAY_ICON = `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="11" fill="currentColor" opacity=".18"/><path d="M9.5 7.5 L17 12 L9.5 16.5 Z" fill="currentColor"/></svg>`;
function playerHtml(c, id) {
  const on = captionsWanted();
  return `<video class="lclip-video" controls playsinline preload="none" poster="${esc(c.poster)}" aria-label="${esc(t("lessonclips.video_label", { title: titleOf(c) }))}" aria-describedby="lc-badge-${id}">
      <source src="${esc(c.src)}" type="video/mp4">
      <track kind="captions" srclang="${esc(c.lang)}" label="${esc(LANG_NAMES[c.lang])}" src="${esc(c.captions)}" ${on ? "default" : ""}></video>
    <p class="small lclip-note" id="lc-note-${id}">${RM() ? esc(t("lessonclips.press_play")) + " " : ""}${on ? esc(t("lessonclips.captions_on")) : ""}</p>`;
}
export function clipHtml(c) {
  const id = ids(c), open = !!LC.open[c.key], tx = !!LC.tx[c.key];
  const badge = c.needs === "both" ? t("lessonclips.badge_both") : c.needs === "behaviourist" ? t("lessonclips.badge_behaviourist") : t("lessonclips.badge_vet");
  const text = LC.text[c.key];
  const txBody = text === undefined || text === null ? `<p>${esc(t("lessonclips.transcript_loading"))}</p>` : text === false ? `<p>${esc(t("lessonclips.transcript_failed"))}</p>` : text;
  return `<figure class="lclip" data-lclip="${esc(c.key)}">
    <p class="lclip-badge" id="lc-badge-${id}"><span>${esc(badge)}</span></p>
    ${reviewModeOn() ? `<p class="small lclip-review">${esc(t("lessonclips.review_note", { course: c.course, lesson: c.lesson, lang: c.lang }))}</p>` : ""}
    <div class="lclip-stage" id="lc-stage-${id}">${open ? playerHtml(c, id) : `<button type="button" class="lclip-play" data-act="lcplay" data-k="${esc(c.key)}" aria-describedby="lc-badge-${id}">
      <img src="${esc(c.poster)}" alt="" loading="lazy" decoding="async" width="640" height="360">
      <span class="lclip-label">${PLAY_ICON}<span>${esc(t("lessonclips.watch", { n: aboutSeconds(c.duration) }))}</span></span></button>`}</div>
    <p class="small lclip-err" id="lc-err-${id}" role="status"></p>
    <button type="button" class="btn ghost lclip-txbtn" data-act="lctx" data-k="${esc(c.key)}" aria-expanded="${tx}" aria-controls="lc-tx-${id}">${esc(tx ? t("lessonclips.hide_transcript") : t("lessonclips.show_transcript"))}</button>
    <div class="tx lclip-tx" id="lc-tx-${id}" role="region" tabindex="0" aria-label="${esc(t("lessonclips.transcript_of", { title: titleOf(c) }))}" lang="${esc(c.lang)}" ${tx ? "" : "hidden"}>${txBody}</div>
    <figcaption class="small lclip-credit">${esc(t("lessonclips.credit"))}</figcaption>
  </figure>`;
}

/* ---------- The transcript: the caption text, timings and markup taken out, speakers kept ---------- */
export function vttText(vtt) {
  if (typeof vtt !== "string" || !/^\uFEFF?WEBVTT/.test(vtt)) return null;
  const blocks = vtt.replace(/\r\n?/g, "\n").split(/\n{2,}/).slice(1);
  const lines = [];
  for (const b of blocks) {
    const rows = b.split("\n"), at = rows.findIndex((r) => /-->/.test(r));
    if (at < 0) continue;   /* NOTE, STYLE and REGION blocks */
    const said = rows.slice(at + 1).join(" ").replace(/<v(?:\.[\w.-]+)?\s+([^>]+)>/g, "$1: ").replace(/<[^>]*>/g, "")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    if (said) lines.push(said);
  }
  return lines;
}
function loadTranscript(c) {
  if (LC.text[c.key] !== undefined && LC.text[c.key] !== false) return;
  LC.text[c.key] = null;
  fetch(c.captions).then((r) => (r.ok ? r.text() : Promise.reject(new Error("captions")))).then((v) => {
    const lines = vttText(v); if (!lines) throw new Error("not WebVTT");
    LC.text[c.key] = lines.map((l) => `<p>${esc(l)}</p>`).join("");
  }).catch(() => { LC.text[c.key] = false; }).then(() => {
    const n = document.getElementById("lc-tx-" + ids(c)), txt = LC.text[c.key];
    if (n) n.innerHTML = txt === false ? `<p>${esc(t("lessonclips.transcript_failed"))}</p>` : txt;
  });
}

/* ---------- Wiring ---------- */
const byKey = (k) => (LC.clips || []).find((c) => c.key === k) || null;
function wireVideo(vd, c, start) {
  if (vd.dataset.wired) return; vd.dataset.wired = "1";
  vd.autoplay = false; vd.loop = false; vd.removeAttribute("autoplay");
  const rate = MEDIA_RATES.includes(S.media && S.media.rate) ? S.media.rate : 1;
  vd.defaultPlaybackRate = rate; vd.playbackRate = rate;
  const on = captionsWanted();
  const cap = () => { for (const tt of vd.textTracks || []) if (tt.kind === "captions" || tt.kind === "subtitles") tt.mode = on ? "showing" : "disabled"; };
  cap(); vd.addEventListener("loadedmetadata", () => { cap(); vd.playbackRate = rate; });
  /* the deck's arrow keys (features/learn/cards.js) must not take the player's own keys */
  vd.addEventListener("keydown", (e) => { if (/^Arrow/.test(e.key)) e.stopPropagation(); });
  const course = c.course, lesson = c.n;
  vd.addEventListener("play", () => {
    if (!LC.played[c.key]) { LC.played[c.key] = true; track("lesson_clip_play", { course, lesson }); mediaCache(c.src, [c.captions, c.poster]); }
  });
  vd.addEventListener("ended", () => { LC.played[c.key] = false; track("lesson_clip_complete", { course, lesson }); });
  vd.addEventListener("error", () => { const e = document.getElementById("lc-err-" + ids(c)); if (e) e.textContent = t("lessonclips.could_not_load"); }, true);
  if (start && !RM()) { const p = vd.play(); if (p && p.catch) p.catch(() => { /* the person can press play in the player */ }); }
}
export function clipWire() {
  document.querySelectorAll("#view figure.lclip").forEach((f) => {
    const c = byKey(f.dataset.lclip); if (!c) return;
    const img = f.querySelector(".lclip-play img");
    if (img && !img.dataset.wired) { img.dataset.wired = "1"; img.addEventListener("error", () => { img.hidden = true; f.classList.add("lclip-noposter"); }); if (img.complete && !img.naturalWidth && img.src) { img.hidden = true; f.classList.add("lclip-noposter"); } }
    const vd = f.querySelector("video"); if (vd) wireVideo(vd, c, false);
    if (LC.tx[c.key] && LC.text[c.key] === undefined) loadTranscript(c);
  });
}
registerAction("lcplay", (d) => {
  const c = byKey(d.k); if (!c) return;
  LC.open[c.key] = true;
  const id = ids(c), stage = document.getElementById("lc-stage-" + id); if (!stage) return;
  stage.innerHTML = playerHtml(c, id);
  const vd = stage.querySelector("video");
  wireVideo(vd, c, true);
  try { vd.focus({ preventScroll: true }); } catch (e) { vd.focus(); }
});
registerAction("lctx", (d) => {
  const c = byKey(d.k); if (!c) return;
  LC.tx[c.key] = !LC.tx[c.key];
  const id = ids(c), b = document.querySelector(`[data-act="lctx"][data-k="${CSS.escape(c.key)}"]`), n = document.getElementById("lc-tx-" + id);
  if (b) { b.setAttribute("aria-expanded", String(LC.tx[c.key])); b.textContent = LC.tx[c.key] ? t("lessonclips.hide_transcript") : t("lessonclips.show_transcript"); }
  if (n) n.hidden = !LC.tx[c.key];
  if (LC.tx[c.key]) loadTranscript(c);
});

clipExt.card = (n) => clipFor(n);
clipExt.html = clipHtml;
clipExt.wire = clipWire;
/* The manifest is asked for the first time a lesson is opened, never before. */
onAfterRender(() => { if (S.view === "learn" && LESSONS[S.learn.open]) load(); });
