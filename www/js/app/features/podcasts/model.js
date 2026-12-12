/* Podcasts and panels (podcasts flag; docs/podcasts.md): the rules for an episode, shared by the app
   (features/podcasts/index.js), the feed script (scripts/podcast-feed.mjs) and the Node tests. Pure: imports nothing
   and uses no browser globals, so the scripts load it from its source text, as they do the review plan.

   An episode (content/<locale>/podcasts.json, items):
     id          lowercase letters, digits and dashes; stable for ever (it is the feed's guid and the resume key)
     status, reviewer, reviewedAt   the content review gate (docs/content-review.md): shown and published only when approved
     title, summary
     kind        "panel" or "episode"
     number      the episode number (whole number, optional)
     published   the date it goes out, as 2027-01-31
     lang        the language spoken (default "en"); a translation keeps English audio unless it gives its own
     audio       { src: "media/podcasts/<id>.mp3" or an https address, type: "audio/mpeg", bytes: the file's size }
     duration    seconds
     transcript  a WebVTT (.vtt, with timings: captions, and follow-along) or plain text (.txt) file. Required: an
                 episode without one is never shown, never published, and cannot be approved (review-plan.js notReady)
     chapters    [{ t: seconds from the start, title }], the first at 0, in order, inside the duration (optional)
     guests      [{ name, role, kind, conflicts }], everyone who speaks, the host included. kind is one of PERSON_KINDS;
                 conflicts is what they declared (paid work, sponsors, products, the rescue they work for), or "none"
                 when they declared none. Required for every guest: never leave it empty
     courses     the courses it is shown in: any of "puppy", "kitten", "rescue" (default ["puppy"])
     topics      [{ course: "puppy", lesson: 1 to 12 }], the lessons it goes with, linked from the episode (optional) */

export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
export const SKIP_BACK = 15, SKIP_FWD = 30;
export const SLEEP = ["off", "15", "30", "45", "60", "chapter"];
export const KINDS = ["panel", "episode"];
export const PERSON_KINDS = ["host", "vet", "behaviourist", "rescue", "owner", "other"];
export const COURSES = ["puppy", "kitten", "rescue"];
export const coursesOf = (x) => (Array.isArray(x && x.courses) && x.courses.length ? x.courses : ["puppy"]);
export const AUDIO_TYPES = ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/ogg", "audio/wav"];
export const STORE_KEY = "trialrun.podcasts.v1";

const str = (v) => (typeof v === "string" ? v.trim() : "");
export const okSrc = (u) => typeof u === "string" && u.trim() !== "" && u.length < 400 && !/^\s*(javascript|data|vbscript):/i.test(u) && (/^https:\/\//i.test(u.trim()) || !/^[a-z][a-z0-9+.-]*:/i.test(u.trim())) && !/(^|\/)\.\.(\/|$)/.test(u);
export const isVtt = (u) => okSrc(u) && /\.vtt([?#].*)?$/i.test(u.trim());
export const isTxt = (u) => okSrc(u) && /\.txt([?#].*)?$/i.test(u.trim());
const isoDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + "T00:00:00Z"));

/* Why an episode cannot be shown or published: a list of short reasons (English, for the console, CI and reviewers),
   empty when it is ready. Its review status is not looked at here. */
export function problems(x) {
  const out = [];
  if (!x || typeof x !== "object") return ["not an object"];
  if (!/^[a-z0-9][a-z0-9-]{0,58}$/.test(String(x.id || ""))) out.push("id must be lowercase letters, digits and dashes");
  if (!str(x.title)) out.push("no title");
  if (!str(x.summary)) out.push("no summary");
  if (!KINDS.includes(x.kind)) out.push(`kind must be ${KINDS.join(" or ")}`);
  if (x.number != null && !(Number.isInteger(x.number) && x.number > 0)) out.push("number must be a whole number above 0");
  if (!isoDate(x.published)) out.push("published must be a date such as 2027-01-31");
  const a = x.audio || {};
  if (!okSrc(a.src)) out.push("no audio file (audio.src)");
  if (!AUDIO_TYPES.includes(a.type)) out.push(`audio.type must be one of ${AUDIO_TYPES.join(", ")}`);
  if (a.bytes != null && !(Number.isInteger(a.bytes) && a.bytes > 0)) out.push("audio.bytes must be the file's size in bytes");
  const d = +x.duration;
  if (!(d > 0 && isFinite(d))) out.push("no duration (seconds)");
  if (!isVtt(x.transcript) && !isTxt(x.transcript)) out.push("no transcript: a .vtt (captions) or .txt file is required");
  const ch = x.chapters == null ? [] : x.chapters;
  if (!Array.isArray(ch)) out.push("chapters must be a list");
  else ch.forEach((c, i) => {
    if (!c || !(+c.t >= 0) || !str(c.title)) out.push(`chapter ${i + 1} needs a time (t, seconds) and a title`);
    else if (i === 0 && +c.t !== 0) out.push("the first chapter starts at 0");
    else if (i > 0 && !(+c.t > +ch[i - 1].t)) out.push(`chapter ${i + 1} starts before the one above it`);
    else if (d > 0 && +c.t >= d) out.push(`chapter ${i + 1} starts after the end`);
  });
  const g = x.guests;
  if (!Array.isArray(g) || !g.length) out.push("no guests: list everyone who speaks, the host included");
  else g.forEach((p, i) => {
    if (!p || !str(p.name)) out.push(`guest ${i + 1} has no name`);
    if (!p || !str(p.role)) out.push(`guest ${i + 1} has no role`);
    if (!p || !PERSON_KINDS.includes(p.kind)) out.push(`guest ${i + 1}: kind must be one of ${PERSON_KINDS.join(", ")}`);
    if (!p || !str(p.conflicts)) out.push(`guest ${i + 1} has no declared conflicts of interest (write "none" if they declared none)`);
  });
  if (x.courses != null && (!Array.isArray(x.courses) || !x.courses.length || x.courses.some((c) => !COURSES.includes(c)))) out.push(`courses must list some of ${COURSES.join(", ")}`);
  const tp = x.topics == null ? [] : x.topics;
  if (!Array.isArray(tp)) out.push("topics must be a list");
  else tp.forEach((tt, i) => {
    if (!tt || !Number.isInteger(tt.lesson) || tt.lesson < 1 || tt.lesson > 12) out.push(`topic ${i + 1} must name a lesson (1 to 12)`);
    else if (tt.course != null && !COURSES.includes(tt.course)) out.push(`topic ${i + 1}: course must be one of ${COURSES.join(", ")}`);
  });
  return out;
}
export const ready = (x) => problems(x).length === 0;

/* The episodes that can be shown: ready, for this course, and approved (or any status while previewing in review
   mode), newest first. */
export function shown(items, { preview = false, course = "puppy" } = {}) {
  return (Array.isArray(items) ? items : []).filter((x) => x && (x.status === "approved" || preview) && ready(x) && coursesOf(x).includes(course))
    .slice().sort((a, b) => (a.published < b.published ? 1 : a.published > b.published ? -1 : 0));
}

/* ---------- Transcripts ---------- */
/* "01:02:03.500", "02:03.5" or "2:03" -> seconds, or NaN */
export function parseTime(s) {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/.exec(String(s).trim());
  if (!m) return NaN;
  return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (m[4] ? +("0." + m[4].padEnd(3, "0")) : 0);
}
/* WebVTT -> [{ start, end, text, who }]. Voice tags (<v Name>) give who; other tags are dropped; NOTE, STYLE and REGION
   blocks are skipped. Plain text (no WEBVTT header) -> one cue per paragraph, without times. */
export function parseTranscript(src) {
  const text = String(src || "").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  if (!/^WEBVTT/.test(text)) return text.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean).map((p) => ({ start: null, end: null, text: p, who: "" }));
  const cues = [];
  for (const block of text.split(/\n\s*\n/).slice(1)) {
    const lines = block.split("\n").filter((l) => l.trim() !== "");
    if (!lines.length || /^(NOTE|STYLE|REGION)\b/.test(lines[0])) continue;
    const at = lines.findIndex((l) => l.includes("-->"));
    if (at < 0) continue;
    const [a, b] = lines[at].split("-->");
    const start = parseTime(a), end = parseTime(String(b).trim().split(/\s+/)[0]);
    if (isNaN(start)) continue;
    let who = "";
    const body = lines.slice(at + 1).join(" ").replace(/<v(?:\.[\w.-]+)?\s+([^>]+)>/g, (m, n) => { if (!who) who = n.trim(); return ""; })
      .replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    if (body) cues.push({ start, end: isNaN(end) ? start : end, text: body, who });
  }
  return cues;
}
/* The index of the cue (or chapter) playing at time t: the last one that started at or before t; -1 before the first. */
export function indexAt(list, t, key = "start") {
  let k = -1;
  for (let i = 0; i < list.length; i++) { const s = +list[i][key]; if (s <= t + 0.05) k = i; else break; }
  return k;
}
/* Case- and accent-insensitive search: the indexes of the cues whose text (or speaker) has every word of q. */
const fold = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export function search(cues, q) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out = [];
  cues.forEach((c, i) => { const h = fold(c.text + " " + (c.who || "")); if (words.every((w) => h.includes(w))) out.push(i); });
  return out;
}
/* The ranges of text to mark for q, as [start, end) pairs, folded the same way (same length for Latin text). */
export function marks(text, q) {
  const words = fold(q).split(/\s+/).filter(Boolean), h = fold(text);
  if (h.length !== text.length) return [];
  const out = [];
  for (const w of words) { let i = h.indexOf(w); while (i >= 0) { out.push([i, i + w.length]); i = h.indexOf(w, i + w.length); } }
  out.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of out) { const l = merged[merged.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else merged.push(r.slice()); }
  return merged;
}

/* 75 -> "1:15", 3725 -> "1:02:05" */
export function clock(s) {
  s = Math.max(0, Math.floor(+s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`;
}

/* ---------- What is kept on the phone (never in the synced progress) ---------- */
export function cleanStore(o) {
  const d = { cur: "", pos: {}, done: {}, rate: 1, follow: true };
  if (!o || typeof o !== "object") return d;
  if (typeof o.cur === "string" && o.cur.length < 60) d.cur = o.cur;
  if (o.pos && typeof o.pos === "object") for (const [k, v] of Object.entries(o.pos).slice(0, 200)) if (k.length < 60 && +v >= 0 && isFinite(+v)) d.pos[k] = Math.floor(+v);
  if (o.done && typeof o.done === "object") for (const [k, v] of Object.entries(o.done).slice(0, 200)) if (k.length < 60 && v === true) d.done[k] = true;
  if (SPEEDS.includes(o.rate)) d.rate = o.rate;
  if (typeof o.follow === "boolean") d.follow = o.follow;
  return d;
}
