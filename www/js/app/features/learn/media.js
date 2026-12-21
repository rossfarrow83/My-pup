/* Micro videos on lesson cards and audio episodes under Listen (www/media/manifest.json). */
import { LOCALE, t } from "../../core/i18n.js";
import { onAfterRender, onChange, registerAction, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { MEDIA_RATES, S, save } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { fmtDur } from "../../core/util.js";
import { SK_NAMES } from "../skills.js";
import { CARD_MEDIA } from "./cards.js";
import { LESSONS } from "./lessons.js";
/* The captions' language: a manifest entry says captionsLang when its captions are not in English (only the current
   locale's own language is named, from its meta.json). */
const capLang = (v) => (v.captionsLang && v.captionsLang === LOCALE.id ? v.captionsLang : "en");

/* Captions and transcripts (WCAG 1.2.1, 1.2.2, 1.2.3): a video is shown only with a WebVTT captions track (a .vtt
   file) and a transcript (a text or .vtt file), and an audio episode only with a transcript. mediaClean() leaves out
   any manifest entry without them (and says which in the console); videoHtml() draws nothing for one either. */
const given = (u) => okSrc(u) && u.trim() !== "";
export const isVtt = (u) => given(u) && /\.vtt([?#].*)?$/i.test(u.trim());
export const videoReady = (v) => !!(v && given(v.src) && isVtt(v.captions) && given(v.transcript));
export const episodeReady = (x) => !!(x && given(x.src) && (given(x.transcript) || (typeof x.transcriptText === "string" && x.transcriptText.trim() !== "")));
/* Micro videos: nothing is shown until a card has a file. No autoplay; captions on by default; the file loads only when
   the card is shown; the transcript is linked under the player. */
/* Another source of clips (the micro-video hub, features/video/, videoHub flag) can give a card its own clip and player:
   card(id) returns a clip or null, html(clip) draws it, wire() runs after each render. All empty with the flag off. */
export const videoExt = { card: null, html: null, wire: null };
/* Draft lesson clips (features/lessonclips/, lessonClips flag): card(n, cardId) gives lesson n's first card a draft clip
   when nothing else has given it a video, html(clip) draws it, wire() runs after each render. All empty with the flag off. */
export const clipExt = { card: null, html: null, wire: null };
export function videoHtml(v) {
  if (v && v.hub && videoExt.html) return videoExt.html(v);
  if (v && v.draft && clipExt.html) return clipExt.html(v);
  if (!videoReady(v)) return "";
  const title = v.title || t("learn.media.short_video");
  return `<figure class="vid"><video controls playsinline preload="none" ${v.poster ? `poster="${esc(v.poster)}"` : ""} data-src="${esc(v.src)}" aria-label="${esc(title)}"><track kind="captions" srclang="${esc(capLang(v))}" label="${capLang(v) === "en" ? t("learn.media.english") : esc(LOCALE.name)}" src="${esc(v.captions)}" default></video><figcaption class="small">${v.duration ? `${esc(v.title || t("learn.media.video"))} · ${fmtDur(v.duration)}${t("learn.media.captions_on")} · ` : ""}<a href="${esc(v.transcript)}" target="_blank" rel="noopener" data-transcript>${t("a11y.video_transcript", { title: esc(title) })}</a></figcaption></figure>`;
}
export function videoWire() {
  if (videoExt.wire) videoExt.wire();
  if (clipExt.wire) clipExt.wire();
  document.querySelectorAll("#view video[data-src]").forEach((vd) => {
    if (vd.dataset.wired) return; vd.dataset.wired = "1";
    vd.autoplay = false; vd.src = vd.dataset.src;
    const cap = () => { for (const tt of vd.textTracks || []) if (tt.kind === "captions" || tt.kind === "subtitles") tt.mode = "showing"; };
    cap(); vd.addEventListener("loadedmetadata", cap);
    vd.addEventListener("play", () => mediaCache(vd.dataset.src, [vd.querySelector("track") && vd.querySelector("track").getAttribute("src")]), { once: true });
  });
}
/* ---------- Micro videos and the Listen section (www/media/manifest.json) ----------
   Nothing is shown until the manifest lists real files. Videos attach to lesson cards by card id; audio episodes
   appear under Listen in Learn. Media is never pre-cached: the service worker keeps a copy only after you press play. */
export let MEDIA = { videos: [], episodes: [] };
export const PLAY_SPEEDS = MEDIA_RATES;
export const okSrc = (u) => typeof u === "string" && u.length < 400 && !/^\s*(javascript|data):/i.test(u);
export function mediaClean(m) {
  const vid = (x) => x && okSrc(x.src) && { id: String(x.id || x.src).slice(0, 60), title: String(x.title || t("learn.media.short_video")).slice(0, 120), duration: +x.duration || 0, skill: SK_NAMES[x.skill] ? x.skill : "", lesson: +x.lesson || 0, card: typeof x.card === "string" ? x.card : "", src: x.src, poster: okSrc(x.poster) ? x.poster : "", captions: isVtt(x.captions) ? x.captions : "", transcript: okSrc(x.transcript) ? x.transcript : "" };
  const ep = (x) => x && okSrc(x.src) && { id: String(x.id || x.src).slice(0, 60), title: String(x.title || t("learn.media.episode")).slice(0, 120), duration: +x.duration || 0, skill: SK_NAMES[x.skill] ? x.skill : "", lessons: Array.isArray(x.lessons) ? x.lessons.map(Number).filter((n) => LESSONS[n]) : [], summary: String(x.summary || "").slice(0, 400), who: String(x.who || "").slice(0, 200), src: x.src, transcript: okSrc(x.transcript) ? x.transcript : "", transcriptText: typeof x.transcriptText === "string" ? x.transcriptText.slice(0, 20000) : "" };
  const keep = (ok, what) => (x) => { if (x && !ok(x)) { try { console.warn(`media/manifest.json: ${what} "${x.id}" is not shown: it needs ${what === "video" ? "a WebVTT captions file (.vtt) and a transcript" : "a transcript"}`); } catch (e) { /* no console */ } } return !!x && ok(x); };
  return { videos: (Array.isArray(m && m.videos) ? m.videos : []).map(vid).filter(keep(videoReady, "video")), episodes: (Array.isArray(m && m.episodes) ? m.episodes : []).map(ep).filter(keep(episodeReady, "episode")) };
}
export function loadMedia() {
  /* Not in the Claude preview (no external files there) or when opened as a file */
  if (window.claude || /claude/i.test(location.hostname) || !/^https?:$/.test(location.protocol) && !window.Capacitor) return;
  fetch("media/manifest.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((m) => {
    if (!m) return;
    MEDIA = mediaClean(m);
    for (const k in CARD_MEDIA) delete CARD_MEDIA[k];
    MEDIA.videos.forEach((v) => { if (v.card) CARD_MEDIA[v.card] = v; });
    if (S.view === "learn" && (MEDIA.videos.length || MEDIA.episodes.length)) { const y = $("#view").scrollTop; render(); $("#view").scrollTop = y; }
  }).catch(() => { /* no manifest: no media */ });
}
export function mediaCache(src, extra) {
  /* Ask the service worker to keep a copy of something you have just played, for offline use (it keeps only a few) */
  try {
    const sw = navigator.serviceWorker && navigator.serviceWorker.controller; if (!sw || !src) return;
    sw.postMessage({ type: "cache-media", urls: [src].concat(extra || []).filter(Boolean).map((u) => new URL(u, location.href).href) });
  } catch (e) { /* caching is optional */ }
}
/* A flag-gated module can take over the Listen card (podcasts flag: features/podcasts/index.js). html() returns the
   card, or "" to leave this one as it is. Empty unless that flag is on. */
export const listenExt = { html: null };
export function listenHtml() {
  if (listenExt.html) { const h = listenExt.html(); if (h) return h; }
  const eps = MEDIA.episodes; if (!eps.length) return "";
  const M = S.media, cur = eps.find((x) => x.id === M.cur);
  const row = (x) => { const pos = M.pos[x.id] || 0; return `<li><span class="grow"><b>${esc(x.title)}</b><span class="small" style="display:block">${[x.duration ? fmtDur(x.duration) : "", x.skill ? SK_NAMES[x.skill] : "", pos > 5 ? t("learn.media.stopped_at", { pos: fmtDur(pos) }) : ""].filter(Boolean).join(" · ")}</span></span><button class="btn ${cur === x ? "" : "ghost"}" data-ep="${esc(x.id)}" aria-pressed="${cur === x}">${cur === x ? t("learn.media.playing") : pos > 5 ? t("learn.media.carry_on") : t("learn.media.listen")}</button></li>`; };
  const player = cur ? `<div class="player" id="player" data-id="${esc(cur.id)}"><h4>${esc(cur.title)}</h4>${cur.who ? `<p class="small">${esc(cur.who)}</p>` : ""}${cur.summary ? `<p class="small">${esc(cur.summary)}</p>` : ""}
      <audio id="ep-audio" controls preload="metadata" src="${esc(cur.src)}"></audio>
      <div class="pctl"><button class="btn ghost" data-act="epback" aria-label="−15s, ${t("learn.media.back_15_seconds")}">−15s</button><button class="btn ghost" data-act="epfwd" aria-label="+15s, ${t("learn.media.forward_15_seconds")}">+15s</button>
      <label class="small" for="ep-rate">${t("learn.media.speed")}</label><select id="ep-rate" class="sel">${PLAY_SPEEDS.map((r) => `<option value="${r}" ${r === M.rate ? "selected" : ""}>${r}×</option>`).join("")}</select></div>
      ${cur.transcript || cur.transcriptText ? `<button class="btn ghost" data-act="eptx" aria-expanded="${!!M.tx}" aria-controls="ep-tx">${M.tx ? t("learn.media.hide_the_transcript") : t("learn.media.show_the_transcript")}</button><div class="tx" id="ep-tx" ${M.tx ? "" : "hidden"}>${cur.transcriptText ? esc(cur.transcriptText) : t("learn.media.loading")}</div>` : ""}</div>` : "";
  return `<div class="card" id="listen"><h3>${t("learn.media.listen")}</h3><p class="small">${t("learn.media.short_episodes_and_panel_discussions")}</p><ul class="items">${eps.map(row).join("")}</ul>${player}</div>`;
}
export let txCache = {};
export function playerWire() {
  const a = document.getElementById("ep-audio"); if (!a || a.dataset.wired) return; a.dataset.wired = "1";
  const id = $("#player").dataset.id, ep = MEDIA.episodes.find((x) => x.id === id), M = S.media;
  a.playbackRate = M.rate; a.defaultPlaybackRate = M.rate;
  a.addEventListener("loadedmetadata", () => { const p = M.pos[id] || 0; if (p > 0 && (!a.duration || p < a.duration - 2)) a.currentTime = p; a.playbackRate = M.rate; });
  let last = 0;
  const keep = () => { M.pos[id] = Math.floor(a.currentTime); save(); };
  a.addEventListener("timeupdate", () => { if (Math.abs(a.currentTime - last) >= 5) { last = a.currentTime; keep(); } });
  a.addEventListener("pause", keep); a.addEventListener("seeked", keep);
  a.addEventListener("ended", () => { M.pos[id] = 0; save(); });
  a.addEventListener("play", () => mediaCache(ep.src, [ep.transcript]), { once: true });
  if (M.tx && ep.transcript && !ep.transcriptText) txLoad(ep);
}
export function txLoad(ep) {
  const n = $("#ep-tx"); if (!n) return;
  if (txCache[ep.id] != null) { n.textContent = txCache[ep.id]; return; }
  fetch(ep.transcript).then((r) => (r.ok ? r.text() : Promise.reject())).then((t) => {
    /* plain text, or WebVTT with the timings taken out */
    txCache[ep.id] = /^WEBVTT/.test(t) ? t.replace(/^WEBVTT.*$/m, "").split(/\r?\n\r?\n/).map((b) => b.split(/\r?\n/).filter((l) => l && !/-->/.test(l) && !/^\d+$/.test(l)).join(" ")).filter(Boolean).join("\n") : t;
    const m = $("#ep-tx"); if (m) m.textContent = txCache[ep.id];
  }).catch(() => { const m = $("#ep-tx"); if (m) m.textContent = t("learn.media.the_transcript_could_not_be"); });
}
export function epAct(k) {
  const a = $("#ep-audio"), M = S.media;
  if (k === "epback" && a) a.currentTime = Math.max(0, a.currentTime - 15);
  if (k === "epfwd" && a) a.currentTime = Math.min(a.duration || a.currentTime + 15, a.currentTime + 15);
  if (k === "eptx") {
    M.tx = !M.tx; save();
    const b = $('[data-act="eptx"]'), n = $("#ep-tx"), ep = MEDIA.episodes.find((x) => x.id === M.cur);
    if (b) { b.setAttribute("aria-expanded", String(M.tx)); b.textContent = M.tx ? t("learn.media.hide_the_transcript") : t("learn.media.show_the_transcript"); }
    if (n) n.hidden = !M.tx;
    if (M.tx && ep && ep.transcript && !ep.transcriptText) txLoad(ep);
  }
}
registerClick((d) => d.ep, (d, b, e) => {
  const ep = MEDIA.episodes.find((x) => x.id === d.ep); if (!ep || S.media.cur === ep.id) return; S.media.cur = ep.id; save(); render(); const f = $("#ep-audio"); if (f) f.focus(); return;
}, 50);
registerAction(["epback", "epfwd", "eptx"], (d, b, e) => {
  return epAct(d.act);
});
onAfterRender(() => { if (S.view === "learn") playerWire(); }, 53);
onChange("#ep-rate", (tg) => { const r = +tg.value; if (PLAY_SPEEDS.includes(r)) { S.media.rate = r; save(); const a = $("#ep-audio"); if (a) { a.playbackRate = r; a.defaultPlaybackRate = r; } } });
