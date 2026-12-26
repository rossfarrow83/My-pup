/* Podcasts and panels (podcasts flag, off by default; docs/podcasts.md).

   main.js loads this with later(...) only when the flag is on; with it off nothing here is fetched, podcasts.json and
   strings-podcasts.json are not loaded, and Learn is exactly as before (the old Listen card from media/manifest.json,
   features/learn/media.js, stays as it was).

   With the flag on:
   - Learn has a "Listen" card once at least one episode is approved and ready (model.js shown()); hidden otherwise,
     when the old Listen card (manifest episodes, if any) shows as before.
   - The Listen screen (#listen, or #episode=<id>): the episodes, newest first; the player (play and pause, back 15 s,
     forward 30 s, a position slider, speed 0.75 to 2x, a sleep timer, chapters, keyboard shortcuts, the Media Session
     API for the lock screen and headphone buttons); who is speaking with their role and declared interests; the
     lessons it goes with; and the transcript beside it, searchable, with follow-along when it is a WebVTT file.
   - The position in each episode, the speed and follow-along are kept on this phone only (STORE_KEY), never in the
     synced progress, and nothing about listening is sent anywhere.
   - The audio element lives outside the screen, so redrawing the screen does not stop it. Leaving the Listen screen
     pauses it (the position is kept). Nothing pauses it when the app goes to the background or the screen locks: it
     keeps playing wherever the browser or the app's web view allows (docs/podcasts.md, Background play). */
import { addStrings, onContent } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { LOCALE, formatDate, formatNumber, hasT, t } from "../../core/i18n.js";
import { onAfterRender, onChange, onInput, registerClick, registerLinkRoute, registerView } from "../../core/registry.js";
import { go, render, setHash } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, announce, esc } from "../../core/ui.js";
import { catMode } from "../cats/species.js";
import { listenExt, mediaCache } from "../learn/media.js";
import { MODULES } from "../learn/lessons.js";
import * as M from "./model.js";
import { addStyle } from "./style.js";
import { onOtherTab, parseRaw } from "../../core/tabs.js";

addStrings("podcasts");
addStyle();

/* ---------- Episodes ---------- */
let ITEMS = [];
onContent("podcasts", (c) => {
  ITEMS = Array.isArray(c && c.items) ? c.items : [];
  /* An approved episode that is not ready is a content mistake: say why in the console, and leave it out. */
  for (const x of ITEMS) if (x && x.status === "approved" && !M.ready(x)) console.warn(`Pawprentice: podcasts.json episode "${x.id}" is approved but not shown: ${M.problems(x).join("; ")}`);
});
const course = () => (catMode ? "kitten" : S.track === "rescue" ? "rescue" : "puppy");
/* Review mode (reviewMode flag and ?review=1, features/review-mode.js): episodes not yet approved show too, marked. */
const preview = () => { try { return flag("reviewMode") === true && sessionStorage.getItem("trialrun.review") === "1"; } catch (e) { return false; } };
export const podcastEpisodes = () => M.shown(ITEMS, { preview: preview(), course: course() });
const byId = (id) => podcastEpisodes().find((x) => x.id === id) || null;
const feedOn = () => !!(window.TR_CONFIG && window.TR_CONFIG.podcastFeed === true);

/* ---------- Kept on the phone ---------- */
let P = M.cleanStore(null);
try { P = M.cleanStore(JSON.parse(localStorage.getItem(M.STORE_KEY) || "null")); } catch (e) { /* private mode: nothing kept */ }
const keep = () => { try { localStorage.setItem(M.STORE_KEY, JSON.stringify(P)); } catch (e) { /* private mode */ } };
export const podcastStore = () => P;
/* Another tab or window saved where you are in each episode (core/tabs.js): take it over. */
onOtherTab(M.STORE_KEY, (raw) => { const d = parseRaw(raw); if (d === undefined) return false; P = M.cleanStore(d); return true; });

/* ---------- Wording helpers ---------- */
const mins = (s) => t("podcasts.minutes", { count: Math.max(1, Math.round(s / 60)) });
const dateOf = (x) => formatDate(Date.parse(x.published + "T12:00:00Z"), { day: "numeric", month: "long", year: "numeric" });
const rateLabel = (r) => t("podcasts.speed_x", { rate: formatNumber(r, { maximumFractionDigits: 2 }) });
/* The spoken language's name: from the wording for the course's own languages, else from the browser. */
const langName = (code) => { if (hasT("podcasts.lang." + code)) return t("podcasts.lang." + code); try { return new Intl.DisplayNames([LOCALE.intl], { type: "language" }).of(code); } catch (e) { return code; } };
const conflicts = (p) => (/^none$/i.test(String(p.conflicts).trim()) ? t("podcasts.no_conflicts") : esc(p.conflicts));
const statusChip = (x) => (x.status === "approved" ? "" : ` <span class="chip warn">${t("podcasts.status." + (x.status === "in_review" ? "in_review" : "draft"))}</span>`);
const posOf = (x) => (cur && cur.id === x.id && A && A.readyState ? A.currentTime : P.pos[x.id] || 0);
const rowButton = (x, hid) => {
  const pos = posOf(x), open = !!cur && cur.id === x.id, on = open && !!A && !A.paused;
  return `<button class="btn ${open ? "" : "ghost"}" data-pc-ep="${esc(x.id)}" aria-describedby="${hid}" ${open ? 'aria-current="true"' : ""}>${on ? t("podcasts.now") : pos > 5 ? t("podcasts.carry_on", { time: M.clock(pos) }) : t("podcasts.listen")}</button>`;
};
const metaLine = (x) => [t("podcasts.kind." + x.kind), dateOf(x), mins(x.duration)].join(" · ");

/* ---------- Learn: the Listen card (only with an approved, ready episode) ---------- */
listenExt.html = () => {
  const eps = podcastEpisodes(); if (!eps.length) return "";
  const row = (x) => `<li><span class="grow"><b id="pc-l-${esc(x.id)}">${esc(x.title)}</b>${statusChip(x)}<span class="small" style="display:block">${metaLine(x)}${P.done[x.id] ? " · " + t("podcasts.played") : ""}</span></span>${rowButton(x, "pc-l-" + esc(x.id))}</li>`;
  return `<div class="card" id="pc-listen"><h3>${t("podcasts.title")}</h3><p class="small">${t("podcasts.learn_text", { count: eps.length })}</p><ul class="pc-eps">${eps.slice(0, 3).map(row).join("")}</ul><button class="btn ghost" data-go="listen">${t("podcasts.all")}</button></div>`;
};

/* ---------- The audio element (outside #view, so a redraw does not stop it) ---------- */
let A = null, cur = null, pending = null, lastSave = 0, cached = {};
function audio() {
  if (A) return A;
  A = document.createElement("audio");
  A.id = "pc-audio"; A.preload = "none"; A.hidden = true;
  A.addEventListener("loadedmetadata", () => { if (pending != null) { A.currentTime = Math.min(pending, Math.max(0, (A.duration || pending + 1) - 1)); pending = null; } A.playbackRate = P.rate; posState(); });
  A.addEventListener("timeupdate", () => { if (cur && Math.abs(A.currentTime - lastSave) >= 5) { lastSave = A.currentTime; save(); } syncTime(); sleepCheck(Date.now()); });
  A.addEventListener("play", () => { if (cur && !cached[cur.id]) { cached[cur.id] = true; mediaCache(cur.audio.src, [cur.transcript]); } syncPlay(); msg(""); });
  A.addEventListener("pause", () => { save(); syncPlay(); });
  A.addEventListener("seeked", () => { save(); syncTime(); posState(); });
  A.addEventListener("ratechange", posState);
  A.addEventListener("ended", () => { if (cur) { P.pos[cur.id] = 0; P.done[cur.id] = true; keep(); } sleepOff(); syncPlay(); });
  A.addEventListener("error", () => { if (A.getAttribute("src")) { msg(t("podcasts.audio_failed")); syncPlay(); } });
  document.body.appendChild(A);
  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", () => { if (document.hidden) save(); });
  return A;
}
export const podcastAudio = () => A;
function save() { if (!cur || !A) return; const tt = A.readyState ? A.currentTime : pending; if (tt != null) P.pos[cur.id] = Math.floor(tt); keep(); }
const now = () => (A && A.readyState ? A.currentTime : pending != null ? pending : cur ? P.pos[cur.id] || 0 : 0);
function choose(id) {
  const x = byId(id); if (!x) return false;
  if (cur && cur.id === x.id) return true;
  if (A && !A.paused) A.pause();
  save(); sleepOff();
  cur = x; P.cur = x.id; keep();
  const a = audio();
  a.src = x.audio.src; pending = P.pos[x.id] || 0;
  a.playbackRate = a.defaultPlaybackRate = P.rate;
  tx = null; Q = ""; loadTranscript(x); session(x);
  return true;
}
export function seekTo(sec) {
  if (!cur) return;
  const d = A && isFinite(A.duration) && A.duration > 0 ? A.duration : cur.duration;
  const s = Math.max(0, Math.min(sec, Math.max(0, d - 0.5)));
  if (A && A.readyState) A.currentTime = s; else { pending = s; P.pos[cur.id] = Math.floor(s); keep(); }
  syncTime();
}
export function togglePlay() {
  if (!cur) return;
  const a = audio();
  if (a.paused) { const p = a.play(); if (p && p.catch) p.catch(() => { msg(t("podcasts.audio_failed")); syncPlay(); }); } else a.pause();
}
const skip = (n) => seekTo(now() + n);
function chapterStep(dir) {
  const ch = cur && cur.chapters || []; if (!ch.length) return;
  const i = M.indexAt(ch, now(), "t");
  /* back: to the start of this chapter, or the one before when within 3 s of its start */
  const j = dir > 0 ? i + 1 : now() - (+(ch[i] || { t: 0 }).t) > 3 ? i : i - 1;
  if (j >= 0 && j < ch.length) seekTo(+ch[j].t);
  else if (dir < 0) seekTo(0);
}
function setRate(r) {
  if (!M.SPEEDS.includes(r)) return;
  P.rate = r; keep();
  if (A) { A.playbackRate = r; A.defaultPlaybackRate = r; }
  const s = $("#pc-rate"); if (s && +s.value !== r) s.value = String(r);
}
const rateStep = (dir) => { const i = M.SPEEDS.indexOf(P.rate); setRate(M.SPEEDS[Math.max(0, Math.min(M.SPEEDS.length - 1, i + dir))]); };

/* ---------- Sleep timer ---------- */
let SL = null, slT = null; // { mode: "15".."60", until } or { mode: "chapter", ch }
function sleepOff() { SL = null; if (slT) { clearInterval(slT); slT = null; } syncSleep(); }
function sleepSet(mode) {
  if (slT) { clearInterval(slT); slT = null; }
  if (mode === "off" || !M.SLEEP.includes(mode)) { SL = null; syncSleep(); announce(t("podcasts.sleep_cleared")); return; }
  SL = mode === "chapter" ? { mode, ch: M.indexAt(cur && cur.chapters || [], now(), "t") } : { mode, until: Date.now() + (+mode) * 60e3 };
  slT = setInterval(() => sleepCheck(Date.now()), 1000);
  syncSleep(); announce(t("podcasts.sleep_set", { what: t("podcasts.sleep." + mode) }));
}
/* Called every second while a timer is set, and on every time update; exported so the tests can move the clock. */
export function sleepCheck(at) {
  if (!SL || !A) return false;
  const chapterOver = SL.mode === "chapter" && cur && cur.chapters && cur.chapters.length && M.indexAt(cur.chapters, A.currentTime, "t") !== SL.ch;
  if (!chapterOver && !(SL.until && at >= SL.until)) { syncSleepLeft(at); return false; }
  A.pause(); sleepOff(); save(); announce(t("podcasts.sleep_done"));
  return true;
}
export const podcastSleepCheck = sleepCheck;

/* ---------- Media Session: the lock screen, notification and headphone buttons ---------- */
function session(x) {
  const ms = navigator.mediaSession; if (!ms) return;
  try {
    ms.metadata = new window.MediaMetadata({ title: x.title, artist: x.guests.map((p) => p.name).join(", "), album: t("podcasts.show_title"), artwork: [{ src: new URL("icons/icon-512.png", location.href).href, sizes: "512x512", type: "image/png" }] });
    const on = (k, fn) => { try { ms.setActionHandler(k, fn); } catch (e) { /* not supported here */ } };
    on("play", () => { if (A && A.paused) togglePlay(); });
    on("pause", () => { if (A && !A.paused) A.pause(); });
    on("seekbackward", (d) => skip(-(d && d.seekOffset || M.SKIP_BACK)));
    on("seekforward", (d) => skip(d && d.seekOffset || M.SKIP_FWD));
    on("seekto", (d) => { if (d && isFinite(d.seekTime)) seekTo(d.seekTime); });
    on("previoustrack", () => chapterStep(-1));
    on("nexttrack", () => chapterStep(1));
  } catch (e) { /* no Media Session */ }
}
function posState() {
  const ms = navigator.mediaSession; if (!ms || !A || !ms.setPositionState || !(A.duration > 0) || !isFinite(A.duration)) return;
  try { ms.setPositionState({ duration: A.duration, playbackRate: A.playbackRate || 1, position: Math.min(A.currentTime, A.duration) }); } catch (e) { /* ignore */ }
}

/* ---------- Transcript ---------- */
let tx = null, Q = "", txCache = {}; // tx: { id, cues } | { id, failed } | { id, loading }
function loadTranscript(x) {
  if (txCache[x.id]) { tx = { id: x.id, cues: txCache[x.id] }; return; }
  tx = { id: x.id, loading: true };
  fetch(x.transcript).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status))))).then((src) => {
    txCache[x.id] = M.parseTranscript(src);
    if (cur && cur.id === x.id) { tx = { id: x.id, cues: txCache[x.id] }; drawCues(); }
  }).catch(() => { if (cur && cur.id === x.id) { tx = { id: x.id, failed: true }; drawCues(); } });
}
const timed = () => !!(tx && tx.cues && tx.cues.length && tx.cues[0].start != null);
function cueHtml(c, i, q) {
  const r = q ? M.marks(c.text, q) : [];
  let body = "", at = 0;
  for (const [a, b] of r) { body += esc(c.text.slice(at, a)) + "<mark>" + esc(c.text.slice(a, b)) + "</mark>"; at = b; }
  body += esc(c.text.slice(at));
  const time = c.start != null ? `<button class="pc-at" data-pc-at="${c.start}" aria-label="${esc(t("podcasts.jump", { time: M.clock(c.start) }))}">${M.clock(c.start)}</button> ` : "";
  return `<p class="pc-cue" data-cue="${i}">${time}${c.who ? `<span class="pc-who">${esc(c.who)}:</span> ` : ""}${body}</p>`;
}
function cuesHtml() {
  if (!tx || tx.loading) return `<p class="small">${t("podcasts.loading")}</p>`;
  if (tx.failed) return `<p class="small">${t("podcasts.tx_failed")} <a href="${esc(cur.transcript)}" target="_blank" rel="noopener">${t("podcasts.tx_open")}</a></p>`;
  const hits = Q ? M.search(tx.cues, Q) : null;
  return (hits ? hits.map((i) => cueHtml(tx.cues[i], i, Q)) : tx.cues.map((c, i) => cueHtml(c, i, ""))).join("");
}
function countText() { if (!Q || !tx || !tx.cues) return ""; const n = M.search(tx.cues, Q).length; return n ? t("podcasts.matches", { count: n }) : t("podcasts.no_matches"); }
function drawCues() {
  const box = $("#pc-cues"); if (!box || !cur) return;
  box.innerHTML = cuesHtml();
  const plainText = tx && tx.cues && !timed();
  if (plainText) { box.setAttribute("tabindex", "0"); box.setAttribute("role", "region"); box.setAttribute("aria-labelledby", "pc-tx-h"); }
  const n = $("#pc-q-n"); if (n) n.textContent = countText();
  const f = $("#pc-follow-row"); if (f) f.hidden = !timed();
  lastCue = -2; syncCue();
}
let lastCue = -2;
function syncCue() {
  const box = $("#pc-cues"); if (!box || !timed()) return;
  const i = M.indexAt(tx.cues, now());
  if (i === lastCue) return; lastCue = i;
  box.querySelectorAll(".pc-cue.pc-on").forEach((n) => { n.classList.remove("pc-on"); n.removeAttribute("aria-current"); });
  const el = box.querySelector(`.pc-cue[data-cue="${i}"]`); if (!el) return;
  el.classList.add("pc-on"); el.setAttribute("aria-current", "true");
  /* follow along: keep the line in view inside its own box, unless the person is searching or working in the box */
  if (!P.follow || Q || box.contains(document.activeElement) || !A || A.paused) return;
  const top = el.offsetTop - box.offsetTop, h = box.clientHeight;
  if (top < box.scrollTop || top > box.scrollTop + h - el.offsetHeight) box.scrollTop = Math.max(0, top - h / 3);
}

/* ---------- Keeping the screen in step without redrawing it ---------- */
const msg = (m) => { const n = $("#pc-msg"); if (n) n.textContent = m; };
function syncPlay() {
  const b = $("#pc-play"); if (!b) return;
  b.textContent = A && !A.paused ? t("podcasts.pause") : t("podcasts.play");
}
function syncTime() {
  if (!cur) return;
  const s = $("#pc-seek"), tt = now(), d = cur.duration;
  if (s && document.activeElement !== s) s.value = String(Math.floor(tt));
  if (s) s.setAttribute("aria-valuetext", t("podcasts.position_of", { time: M.clock(tt), total: M.clock(d) }));
  const tm = $("#pc-time"); if (tm) tm.textContent = `${M.clock(tt)} / ${M.clock(d)}`;
  const ch = cur.chapters || [], i = M.indexAt(ch, tt, "t");
  document.querySelectorAll("#pc-chaps .pc-ch").forEach((b, k) => { if (k === i) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
  syncCue();
}
function syncSleepLeft(at) {
  const n = $("#pc-sleep-left"); if (!n) return;
  n.textContent = !SL ? "" : SL.mode === "chapter" ? t("podcasts.sleep_chapter") : t("podcasts.sleep_left", { time: M.clock(Math.max(0, (SL.until - at) / 1000)) });
}
function syncSleep() { const s = $("#pc-sleep"); if (s) s.value = SL ? SL.mode : "off"; syncSleepLeft(Date.now()); }

/* ---------- The Listen screen ---------- */
function playerHtml(x) {
  const lessons = (x.topics || []).filter((tp) => (tp.course || "puppy") === course() && MODULES[tp.lesson - 1]);
  const spoken = (x.lang || "en") !== LOCALE.id ? `<p class="small">${t("podcasts.spoken_in", { language: esc(langName(x.lang || "en")) })}</p>` : "";
  const chapters = (x.chapters || []).length ? `<h3 id="pc-ch-h">${t("podcasts.chapters")}</h3><ol class="pc-chaps" id="pc-chaps" aria-labelledby="pc-ch-h">${x.chapters.map((c, i) => `<li><button class="pc-ch" data-pc-ch="${i}"><span class="pc-t">${M.clock(c.t)}</span> <span>${esc(c.title)}</span></button></li>`).join("")}</ol>` : "";
  const keys = [["K", "play"], ["J", "back"], ["L", "fwd"], ["P", "prev"], ["N", "next"], ["<", "slower"], [">", "faster"]];
  return `<section class="card pc-player" id="pc-player" aria-labelledby="pc-now-h">
    <h2 id="pc-now-h" tabindex="-1">${esc(x.title)}${statusChip(x)}</h2>
    <p class="small">${metaLine(x)}</p>${spoken}
    <p>${esc(x.summary)}</p>
    <div class="pc-ctl" role="group" aria-label="${t("podcasts.controls")}">
      <button class="btn pc-play" id="pc-play" data-pc="play">${A && !A.paused ? t("podcasts.pause") : t("podcasts.play")}</button>
      <button class="btn ghost" data-pc="back">${t("podcasts.back15")}</button>
      <button class="btn ghost" data-pc="fwd">${t("podcasts.fwd30")}</button>
    </div>
    <div class="pc-seek"><label for="pc-seek" class="small">${t("podcasts.position")}</label><input type="range" id="pc-seek" min="0" max="${Math.floor(x.duration)}" step="1" value="${Math.floor(now())}" aria-valuetext="${esc(t("podcasts.position_of", { time: M.clock(now()), total: M.clock(x.duration) }))}"><span class="small pc-time" id="pc-time">${M.clock(now())} / ${M.clock(x.duration)}</span></div>
    <p id="pc-msg" class="small" role="status"></p>
    <div class="pc-sets">
      <label>${t("podcasts.speed")}<select id="pc-rate" class="sel">${M.SPEEDS.map((r) => `<option value="${r}" ${r === P.rate ? "selected" : ""}>${rateLabel(r)}</option>`).join("")}</select></label>
      <label>${t("podcasts.sleep")}<select id="pc-sleep" class="sel">${M.SLEEP.filter((k) => k !== "chapter" || (x.chapters || []).length).map((k) => `<option value="${k}" ${(SL ? SL.mode : "off") === k ? "selected" : ""}>${t("podcasts.sleep." + k)}</option>`).join("")}</select></label>
    </div>
    <p class="small" id="pc-sleep-left"></p>
    <details class="pc-keys"><summary>${t("podcasts.keys")}</summary><p class="small">${t("podcasts.keys_note")}</p><ul>${keys.map(([k, w]) => `<li><kbd>${esc(k)}</kbd> ${t("podcasts.key." + w)}</li>`).join("")}</ul></details>
    ${chapters}
    <h3>${t("podcasts.guests")}</h3><ul class="pc-guests">${x.guests.map((p) => `<li><b>${esc(p.name)}</b>, ${esc(p.role)}. ${t("podcasts.declared", { conflicts: conflicts(p) })}</li>`).join("")}</ul>
    ${lessons.length ? `<h3>${t("podcasts.topics")}</h3><div class="pc-ctl">${lessons.map((tp) => `<button class="btn ghost" data-lesson="${tp.lesson}">${t("podcasts.lesson_n", { n: tp.lesson, title: esc(MODULES[tp.lesson - 1]) })}</button>`).join("")}</div>` : ""}
  </section>`;
}
function txHtml(x) {
  return `<section class="card pc-tx" aria-labelledby="pc-tx-h"><h2 id="pc-tx-h">${t("podcasts.transcript")}</h2>
    <label class="pc-q" for="pc-q">${t("podcasts.search")}<input type="search" id="pc-q" value="${esc(Q)}" autocomplete="off" spellcheck="false"></label>
    <p class="small" id="pc-q-n" role="status">${countText()}</p>
    <label class="pc-follow" id="pc-follow-row" ${timed() ? "" : "hidden"}><input type="checkbox" id="pc-follow" ${P.follow ? "checked" : ""}> ${t("podcasts.follow")}</label>
    <div class="pc-cues" id="pc-cues" lang="${esc(x.lang || "en")}">${cuesHtml()}</div>
  </section>`;
}
export function vListen() {
  const eps = podcastEpisodes();
  if (cur && !eps.some((x) => x.id === cur.id)) cur = null;
  if (!cur && P.cur && eps.some((x) => x.id === P.cur)) choose(P.cur);
  const head = `<h1 class="h2" id="pc-h" tabindex="-1">${t("podcasts.title")}</h1><p class="lede">${t("podcasts.show_description")}</p>`;
  const back = `<button class="btn ghost" data-go="learn">${t("podcasts.back")}</button>`;
  if (!eps.length) return `${head}<div class="card"><p>${t("podcasts.none")}</p></div>${back}`;
  const row = (x) => `<li><span class="grow"><b id="pc-e-${esc(x.id)}">${esc(x.title)}</b>${statusChip(x)}<span class="small" style="display:block">${metaLine(x)}${P.done[x.id] ? " · " + t("podcasts.played") : ""}</span><span class="small" style="display:block">${x.guests.map((p) => esc(p.name) + ", " + esc(p.role)).join("; ")}</span></span>${rowButton(x, "pc-e-" + esc(x.id))}</li>`;
  const list = `<section class="card" aria-labelledby="pc-eps-h"><h2 id="pc-eps-h">${t("podcasts.episodes")}</h2><ul class="pc-eps">${eps.map(row).join("")}</ul>${feedOn() ? `<p class="small"><a href="podcast/feed.xml" type="application/rss+xml">${t("podcasts.subscribe")}</a></p>` : ""}</section>`;
  return `${head}<div class="stack">${list}<div class="pc-wrap ${cur ? "pc-two" : ""}">${cur ? playerHtml(cur) + txHtml(cur) : ""}</div></div>${back}`;
}
registerView("listen", vListen, { tab: "learn" });
registerLinkRoute("episode", (v) => { S.view = "listen"; if (byId(v)) { choose(v); focusPlayer = true; } });

/* ---------- Clicks, inputs, keys ---------- */
let focusPlayer = false;
registerClick((d) => d.pcEp != null, (d) => {
  if (!choose(d.pcEp)) return;
  focusPlayer = true;
  if (S.view !== "listen") { go("listen"); return; }
  render();
}, 6);
registerClick((d) => d.pc != null, (d) => {
  if (d.pc === "play") togglePlay();
  else if (d.pc === "back") skip(-M.SKIP_BACK);
  else if (d.pc === "fwd") skip(M.SKIP_FWD);
}, 6);
registerClick((d) => d.pcCh != null, (d) => { const c = cur && cur.chapters[+d.pcCh]; if (c) { seekTo(+c.t); if (A && A.paused) togglePlay(); } }, 6);
registerClick((d) => d.pcAt != null, (d) => { if (cur) { seekTo(+d.pcAt); if (A && A.paused) togglePlay(); } }, 6);
onInput("#pc-seek", (el) => { seekTo(+el.value); });
onChange("#pc-seek", (el) => { seekTo(+el.value); });
onChange("#pc-rate", (el) => setRate(+el.value));
onChange("#pc-sleep", (el) => sleepSet(el.value));
onChange("#pc-follow", (el) => { P.follow = !!el.checked; keep(); lastCue = -2; syncCue(); });
onInput("#pc-q", (el) => {
  Q = el.value.slice(0, 80);
  const box = $("#pc-cues"); if (box) box.innerHTML = cuesHtml();
  const n = $("#pc-q-n"); if (n) n.textContent = countText();
  lastCue = -2; syncCue();
});
/* Single-key shortcuts work only while focus is inside the player, and never in a text box, list or slider
   (WCAG 2.1.4: active only on focus). */
document.addEventListener("keydown", (e) => {
  if (S.view !== "listen" || !cur || e.ctrlKey || e.metaKey || e.altKey) return;
  const tg = e.target;
  if (!tg || !tg.closest || !tg.closest("#pc-player") || tg.matches("input, select, textarea, [contenteditable]")) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const act = { k: togglePlay, j: () => skip(-M.SKIP_BACK), l: () => skip(M.SKIP_FWD), n: () => chapterStep(1), p: () => chapterStep(-1), "<": () => rateStep(-1), ",": () => rateStep(-1), ">": () => rateStep(1), ".": () => rateStep(1) }[k];
  if (!act) return;
  e.preventDefault(); act();
});

onAfterRender(() => {
  if (S.view !== "listen") {
    /* leaving Listen pauses (the position is kept); Carry on picks it up */
    if (A && !A.paused) A.pause();
    return;
  }
  setHash("listen");
  syncPlay(); syncTime(); syncSleep(); drawCues();
  /* after go()'s own focus on the screen's heading: the chosen episode's heading */
  if (focusPlayer) { focusPlayer = false; setTimeout(() => { const h = $("#pc-now-h"); if (h) try { h.focus(); h.scrollIntoView({ block: "start" }); } catch (e) { /* old browser */ } }, 0); }
}, 530);
