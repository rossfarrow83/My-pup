/* The checks a lesson clip must pass before it is uploaded (the admin console's Videos tab, js/admin/videos.js;
   docs/video.md). Pure functions, no DOM: tests/video-hub.js runs them directly. The database checks the same limits
   again when the files are attached (video_attach in supabase/migrations/0037_video.sql), and the bucket refuses files
   over 25 MB or of another type.

   The numbers below are OUR CONVENTIONS for short lesson clips, chosen for phones on mobile data and for readable
   captions. They are not a standard or a legal requirement. Change them here, in docs/video.md and in 0037 together. */

export const RULES = {
  minS: 20,                    // shorter is refused
  aimMaxS: 40,                 // 20 to 40 seconds is the aim
  maxS: 60,                    // 40 to 60 seconds is accepted with a warning; longer is refused
  maxBytes: 25 * 1024 * 1024,  // 25 MB, the bucket's limit too
  warnMbps: 4,                 // a higher average bitrate gets a warning (costly on mobile data)
  maxLong: 1920,               // longest side, pixels
  minShort: 360,               // shortest side, pixels
  types: { "video/mp4": "mp4", "video/webm": "webm" },
  maxCaptionsBytes: 64 * 1024,
  captions: {
    maxLineChars: 42,          // characters a caption line, at most
    maxLines: 2,               // lines a caption, at most
    maxCps: 17,                // reading speed: characters a second, at most (spaces counted, tags not)
    minCueS: 1,                // a caption shorter than a second gets a warning
    startWithin: 3,            // the first caption starts within 3 s of the start (a sound description counts)
    endWithin: 3,              // the last caption ends within 3 s of the end
    maxGapS: 8,                // no stretch longer than 8 s without a caption: describe the sounds ("[quiet]")
    overrunS: 0.5              // a caption may end at most half a second after the video does
  }
};

/* ---------- WebVTT ---------- */
const TIME = /^(?:(\d{1,3}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/;
export function vttTime(s) {
  const m = TIME.exec(String(s || "").trim());
  return m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000 : NaN;
}
/* The text a viewer reads: tags (<v Name>, <i>, <c.x>, timestamps) out, entities decoded. */
export function cueText(line) {
  return String(line).replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim();
}

/* Parses WebVTT text. Returns { ok, errors: [...], cues: [{ start, end, lines: [plain text], voice }] }. Only what a
   caption file needs: the header, optional NOTE, STYLE and REGION blocks, cues with optional ids and settings. */
export function parseVtt(text) {
  const errors = [], cues = [];
  const src = String(text == null ? "" : text).replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  if (!/^WEBVTT(?:[ \t].*)?(?:\n|$)/.test(src)) return { ok: false, errors: ["not_webvtt"], cues };
  const blocks = src.split(/\n{2,}/).slice(1);
  blocks.forEach((b, i) => {
    const lines = b.split("\n").filter((l, k, all) => !(k === all.length - 1 && l === ""));
    if (!lines.length || /^(NOTE|STYLE|REGION)(\s|$)/.test(lines[0])) return;
    const at = lines.findIndex((l) => l.includes("-->"));
    if (at < 0 || at > 1) { errors.push("bad_block:" + (i + 1)); return; }
    const [a, rest] = lines[at].split("-->");
    const start = vttTime(a), end = vttTime(String(rest || "").trim().split(/\s+/)[0]);
    if (isNaN(start) || isNaN(end)) { errors.push("bad_time:" + (i + 1)); return; }
    if (end <= start) { errors.push("end_before_start:" + (i + 1)); return; }
    const body = lines.slice(at + 1);
    const voice = (/<v(?:\.[^ >]*)?\s+([^>]+)>/.exec(body.join(" ")) || [])[1] || "";
    const plain = body.map(cueText).filter(Boolean);
    if (!plain.length) { errors.push("empty_cue:" + (i + 1)); return; }
    cues.push({ start, end, lines: plain, voice: voice.trim() });
  });
  if (!errors.length && !cues.length) errors.push("no_cues");
  return { ok: !errors.length, errors, cues };
}

const r1 = (n) => Math.round(n * 10) / 10;
/* Checks caption text against a clip's duration (seconds). Returns { ok, errors, warnings, summary } where errors and
   warnings are codes with details ("line_too_long:3:48" = cue 3 has a line of 48 characters). */
export function checkCaptions(text, duration, rules = RULES.captions) {
  const p = parseVtt(text), errors = p.errors.slice(), warnings = [];
  const cues = p.cues.slice().sort((x, y) => x.start - y.start);
  let longest = 0, maxCps = 0;
  cues.forEach((c, k) => {
    const n = k + 1, chars = c.lines.join(" ").length, cps = chars / (c.end - c.start);
    c.lines.forEach((l) => { longest = Math.max(longest, l.length); if (l.length > rules.maxLineChars) errors.push(`line_too_long:${n}:${l.length}`); });
    if (c.lines.length > rules.maxLines) errors.push(`too_many_lines:${n}:${c.lines.length}`);
    maxCps = Math.max(maxCps, cps);
    if (cps > rules.maxCps) errors.push(`too_fast:${n}:${r1(cps)}`);
    if (c.end - c.start < rules.minCueS) warnings.push(`short_cue:${n}:${r1(c.end - c.start)}`);
    if (k > 0 && c.start < cues[k - 1].end - 0.001) errors.push(`overlap:${n}`);
    if (k > 0 && c.start - cues[k - 1].end > rules.maxGapS) errors.push(`gap:${n}:${r1(c.start - cues[k - 1].end)}`);
  });
  if (cues.length && isFinite(duration) && duration > 0) {
    const first = cues[0], last = cues.reduce((m, c) => (c.end > m.end ? c : m), cues[0]);
    if (first.start > rules.startWithin) errors.push(`starts_late:${r1(first.start)}`);
    if (last.end < duration - rules.endWithin) errors.push(`ends_early:${r1(last.end)}:${r1(duration)}`);
    if (last.end > duration + rules.overrunS) errors.push(`runs_over:${r1(last.end)}:${r1(duration)}`);
  }
  return { ok: !errors.length, errors, warnings, cues,
    summary: { ok: !errors.length, cues: cues.length, longest_line: longest, max_cps: r1(maxCps), first: cues.length ? cues[0].start : null, last: cues.length ? Math.max(...cues.map((c) => c.end)) : null } };
}

/* The transcript, from the captions: each caption's text once, in order; a new paragraph when the speaker changes or a
   sound description ("[Door bell]") starts a caption. */
export function transcriptOf(cues) {
  const paras = []; let cur = [], who = null, last = "";
  for (const c of cues || []) {
    const text = c.lines.join(" ").replace(/\s+/g, " ").trim();
    if (!text || text === last) continue;
    last = text;
    const sound = /^\[/.test(text), speaker = c.voice || null;
    if (cur.length && (sound || /\]$/.test(cur[cur.length - 1]) || speaker !== who)) { paras.push(cur.join(" ")); cur = []; }
    cur.push(speaker && speaker !== who ? `${speaker}: ${text}` : text);
    who = speaker;
  }
  if (cur.length) paras.push(cur.join(" "));
  return paras.join("\n\n").slice(0, 5000);
}

/* ---------- The video file ---------- */
const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));
const find = (b, s, from = 0, to = b.length) => {
  const c = [...s].map((x) => x.charCodeAt(0));
  outer: for (let i = from; i <= to - c.length; i++) { for (let k = 0; k < c.length; k++) if (b[i + k] !== c[k]) continue outer; return i; }
  return -1;
};
/* What the file really is, from its bytes (not its name): { container: "mp4" | "webm" | null, video, audio, faststart }.
   MP4: the top-level boxes in order (moov before mdat is "fast start", so playback starts before the whole file has
   loaded) and the sample entries in moov (avc1/avc3 = H.264, hvc1/hev1 = HEVC, av01 = AV1; mp4a = AAC, Opus, ac-3).
   WebM: the EBML header with DocType "webm" and the codec ids (V_VP9, V_VP8, V_AV1; A_OPUS, A_VORBIS). */
export function sniffVideo(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const out = { container: null, video: null, audio: null, faststart: null };
  if (b.length >= 12 && ascii(b, 4, 4) === "ftyp") {
    out.container = "mp4";
    let i = 0, moov = null, mdat = -1;
    while (i + 8 <= b.length) {
      const dv = new DataView(b.buffer, b.byteOffset + i);
      let size = dv.getUint32(0); const type = ascii(b, i + 4, 4);
      if (size === 1 && i + 16 <= b.length) size = Number(dv.getBigUint64(8));
      else if (size === 0) size = b.length - i;
      if (size < 8) break;
      if (type === "moov" && !moov) moov = [i, Math.min(b.length, i + size)];
      if (type === "mdat" && mdat < 0) mdat = i;
      i += size;
    }
    if (moov) {
      out.faststart = mdat < 0 || moov[0] < mdat;
      const has = (s) => find(b, s, moov[0], moov[1]) >= 0;
      out.video = has("avc1") || has("avc3") ? "h264" : has("hvc1") || has("hev1") ? "hevc" : has("av01") ? "av1" : has("vp09") ? "vp9" : null;
      out.audio = has("mp4a") ? "aac" : has("Opus") ? "opus" : has("ac-3") || has("ec-3") ? "ac3" : null;
    }
    return out;
  }
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    const head = Math.min(b.length, 256 * 1024);
    if (find(b, "webm", 0, Math.min(b.length, 64)) < 0) return out;
    out.container = "webm";
    out.video = find(b, "V_VP9", 0, head) >= 0 ? "vp9" : find(b, "V_VP8", 0, head) >= 0 ? "vp8" : find(b, "V_AV1", 0, head) >= 0 ? "av1" : null;
    out.audio = find(b, "A_OPUS", 0, head) >= 0 ? "opus" : find(b, "A_VORBIS", 0, head) >= 0 ? "vorbis" : null;
    out.faststart = true;
  }
  return out;
}

/* Checks the clip: { type, name, size, sniff (from sniffVideo), duration, width, height, playable }. Returns
   { ok, errors, warnings, mime, codecs }. */
export function checkVideo(f, rules = RULES) {
  const errors = [], warnings = [];
  const ext = (/\.([a-z0-9]+)$/i.exec(f.name || "") || [])[1];
  const mime = rules.types[f.type] ? f.type : ext && /^mp4$/i.test(ext) ? "video/mp4" : ext && /^webm$/i.test(ext) ? "video/webm" : null;
  const s = f.sniff || {};
  if (!mime) errors.push("type");
  else if (s.container !== rules.types[mime]) errors.push("container:" + (s.container || "unknown"));
  else if (s.container === "mp4") {
    if (s.video !== "h264") errors.push("video_codec:" + (s.video || "unknown"));
    if (s.audio && s.audio !== "aac") errors.push("audio_codec:" + s.audio);
    if (s.faststart === false) errors.push("not_faststart");
  } else if (s.container === "webm") {
    if (s.video !== "vp9") errors.push("video_codec:" + (s.video || "unknown"));
    if (s.audio && s.audio !== "opus") errors.push("audio_codec:" + s.audio);
  }
  if (mime && !s.audio && s.container) warnings.push("no_audio");
  if (!(f.size > 0)) errors.push("empty");
  else if (f.size > rules.maxBytes) errors.push(`too_big:${r1(f.size / 1048576)}`);
  if (f.playable === false) errors.push("unplayable");
  else {
    const d = f.duration;
    if (!(d > 0) || !isFinite(d)) errors.push("no_duration");
    else if (d < rules.minS) errors.push(`too_short:${r1(d)}`);
    else if (d > rules.maxS) errors.push(`too_long:${r1(d)}`);
    else if (d > rules.aimMaxS) warnings.push(`long:${r1(d)}`);
    const w = f.width, h = f.height;
    if (!(w > 0 && h > 0)) errors.push("no_size");
    else {
      if (Math.max(w, h) > rules.maxLong) errors.push(`too_large:${w}x${h}`);
      if (Math.min(w, h) < rules.minShort) errors.push(`too_small:${w}x${h}`);
    }
    if (d > 0 && f.size > 0) { const mbps = (f.size * 8) / d / 1e6; if (mbps > rules.warnMbps) warnings.push(`bitrate:${r1(mbps)}`); }
  }
  const codecs = [s.video, s.audio].filter(Boolean).join(", ");
  return { ok: !errors.length, errors, warnings, mime, codecs };
}

/* Plain-English wording for each code (the console is English only). */
export function explain(code) {
  const [k, a = "", b = ""] = String(code).split(":");
  const W = {
    not_webvtt: "The captions file does not start with WEBVTT, so it is not a WebVTT file.",
    no_cues: "The captions file has no captions in it.",
    bad_block: `Caption block ${a} has no timing line ("00:00:01.000 --> 00:00:03.500").`,
    bad_time: `Caption block ${a} has a timing that cannot be read (use hh:mm:ss.mmm or mm:ss.mmm).`,
    end_before_start: `Caption block ${a} ends before it starts.`,
    empty_cue: `Caption block ${a} has no text.`,
    line_too_long: `Caption ${a} has a line of ${b} characters (at most ${RULES.captions.maxLineChars}).`,
    too_many_lines: `Caption ${a} has ${b} lines (at most ${RULES.captions.maxLines}).`,
    too_fast: `Caption ${a} needs reading at ${b} characters a second (at most ${RULES.captions.maxCps}): show it for longer or shorten it.`,
    short_cue: `Caption ${a} is on screen for only ${b} s.`,
    overlap: `Caption ${a} starts before the one before it has ended.`,
    gap: `There are ${b} s without a caption before caption ${a} (at most ${RULES.captions.maxGapS} s): describe the sound, for example "[quiet]".`,
    starts_late: `The first caption starts at ${a} s (within ${RULES.captions.startWithin} s of the start, please: a sound description counts).`,
    ends_early: `The last caption ends at ${a} s, but the clip runs to ${b} s (within ${RULES.captions.endWithin} s of the end, please).`,
    runs_over: `A caption runs to ${a} s, after the clip ends at ${b} s.`,
    type: "Only MP4 (H.264 video, AAC sound) or WebM (VP9 video, Opus sound) files. Convert others with the commands in docs/video.md.",
    container: `The file's contents do not match its type (found: ${a}). Convert it with the commands in docs/video.md.`,
    video_codec: `The video is ${a === "unknown" ? "in a codec we could not recognise" : a.toUpperCase()}, not ${"H.264 (MP4) or VP9 (WebM)"}. Convert it with the commands in docs/video.md.`,
    audio_codec: `The sound is ${a.toUpperCase()}, not AAC (MP4) or Opus (WebM).`,
    not_faststart: "The MP4 is not set up to start playing before it has fully loaded. Convert it with -movflags +faststart (docs/video.md).",
    no_audio: "The clip has no sound track. The captions must still describe what is happening (for example \"[no sound]\").",
    empty: "The file is empty.",
    too_big: `The file is ${a} MB (at most 25 MB). Convert it with the commands in docs/video.md.`,
    unplayable: "This browser cannot play the file, so its length and picture size cannot be checked. Try it in Chrome, Edge, Safari or Firefox, or convert it with the commands in docs/video.md.",
    no_duration: "The clip's length could not be read.",
    too_short: `The clip is ${a} s long (at least ${RULES.minS} s).`,
    too_long: `The clip is ${a} s long (at most ${RULES.maxS} s; aim for ${RULES.minS} to ${RULES.aimMaxS}).`,
    long: `The clip is ${a} s long: accepted, but aim for ${RULES.minS} to ${RULES.aimMaxS} s.`,
    no_size: "The clip's picture size could not be read.",
    too_large: `The picture is ${a} pixels (at most ${RULES.maxLong} on the longest side).`,
    too_small: `The picture is ${a} pixels (at least ${RULES.minShort} on the shortest side).`,
    bitrate: `The clip averages ${a} Mbit/s (aim for under ${RULES.warnMbps}): it will cost people more mobile data.`,
    captions_big: "The captions file is over 64 KB, which is far too big for a short clip.",
    captions_encoding: "The captions file is not plain UTF-8 text."
  };
  return W[k] || code;
}
