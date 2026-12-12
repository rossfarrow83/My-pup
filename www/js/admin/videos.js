/* The admin console's Videos tab: the micro-video hub (flags.videoHub; supabase/migrations/0037_video.sql;
   docs/video.md). Wording is English only, like the rest of the console.

   Who sees it: admins, and people in video_staff (content editors, vets and behaviourists), even without a moderator
   role (js/admin/console.js asks video_my_role() for them). The database checks the role on every call.
   - Editors (and admins) make a clip for a lesson card, check its files IN THE BROWSER before anything is uploaded
     (js/admin/videos-lib.js: type, codecs, fast start, size, length, picture size, and the WebVTT captions: they parse,
     cover the clip, no line too long, not too fast to read), make the poster from a frame, upload the three files to the
     private bucket, fill in the details (alt description, who appears and the release reference, the welfare check,
     which reviewers it needs), send it for review, withdraw it from lessons, reopen it, or delete it (its files first).
   - Vets and behaviourists watch it here (with captions, through short-lived signed links) and approve, ask for changes
     or reject, with a note. Only approved clips reach lessons.

   createVideos(deps) returns { tabs, views, load, reset, actions, forms, onChange, clear, loadStaff, staff, probe },
   wired in js/admin/console.js. probe can be replaced (tests: Chromium without an H.264 decoder). */
import { RULES, checkCaptions, checkVideo, explain, sniffVideo, transcriptOf } from "./videos-lib.js";
import { day, esc, when } from "./util.js";

const BUCKET = "lesson-videos";
const NOT_RUN = "The video functions are not in the database yet. Run supabase/migrations/0037_video.sql on the project.";
export const STATUSES = { draft: "Draft", in_review: "In review", approved: "Approved (in lessons)", rejected: "Rejected", withdrawn: "Withdrawn" };
const COURSES = { puppy: "Puppy course", kitten: "Kitten course", rescue: "Adult rescue dog course" };
const COURSE_FILES = { puppy: "lessons", kitten: "cat-lessons", rescue: "rescue-lessons" };
const LANGS = { en: "English", de: "German (Deutsch)", cy: "Welsh (Cymraeg)" };
const ROLES = { vet: "Vet", behaviourist: "Behaviourist" };
const chip = (text, kind, extra) => `<span class="chip ${kind || ""}" ${extra || ""}>${esc(text)}</span>`;
const mb = (n) => (n / 1048576).toFixed(1) + " MB";
const secs = (s) => (s == null ? "" : Number(s).toFixed(1) + " s");

/* Supabase Storage, with the signed-in person's own session (the bucket's policies decide). */
function storage() {
  const cfg = window.TR_CONFIG || {}, base = String(cfg.supabaseUrl || "").replace(/\/+$/, ""), key = cfg.supabaseAnonKey || "";
  const token = async () => { try { const r = await TRCloud.accessToken(); return r && r.ok ? r.token : null; } catch (e) { return null; } };
  const call = async (method, path, body, type, extra) => {
    const t = await token(); if (!t) return { ok: false, status: 401 };
    try {
      const res = await fetch(base + "/storage/v1/object/" + path, { method, credentials: "omit", cache: "no-store",
        headers: Object.assign({ apikey: key, Authorization: "Bearer " + t }, type ? { "Content-Type": type } : {}, extra || {}), body });
      let data = null; try { data = await res.json(); } catch (e) { data = null; }
      return { ok: res.ok, status: res.status, data };
    } catch (e) { return { ok: false, status: 0 }; }
  };
  return {
    base,
    upload: (path, blob, type) => call("POST", BUCKET + "/" + path, blob, type, { "x-upsert": "true", "cache-control": "3600" }),
    remove: (paths) => call("DELETE", BUCKET, JSON.stringify({ prefixes: paths }), "application/json"),
    sign: (paths, expiresIn = 600) => call("POST", "sign/" + BUCKET, JSON.stringify({ expiresIn, paths }), "application/json")
  };
}

/* Length, picture size and a poster from a frame, by letting the browser load the file (nothing leaves the computer). */
export function probeFile(file, at = 2) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file), v = document.createElement("video");
    let done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); resolve(r); };
    const timer = setTimeout(() => finish({ playable: false }), 20000);
    v.muted = true; v.playsInline = true; v.preload = "auto";
    v.addEventListener("error", () => finish({ playable: false }), { once: true });
    v.addEventListener("loadedmetadata", () => {
      const duration = v.duration, width = v.videoWidth, height = v.videoHeight;
      v.addEventListener("seeked", () => {
        try {
          const scale = Math.min(1, 1280 / Math.max(width, height)), c = document.createElement("canvas");
          c.width = Math.round(width * scale); c.height = Math.round(height * scale);
          c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
          c.toBlob((poster) => finish({ playable: true, duration, width, height, poster }), "image/jpeg", 0.82);
        } catch (e) { finish({ playable: true, duration, width, height, poster: null }); }
      }, { once: true });
      v.currentTime = Math.max(0, Math.min(at, duration - 0.2));
    }, { once: true });
    v.src = url;
  });
}

export function createVideos({ api, render, flash, msg, ask }) {
  const V = { me: null, list: null, status: "", open: null, lessons: {}, files: null, preview: null, busy: "" };
  const self = { probe: probeFile };
  const S3 = () => storage();
  const canEdit = () => !!(V.me && V.me.can_edit);
  const reviewRole = () => (V.me && V.me.review_role) || null;
  const fail = (r) => { flash(r.error && r.error.code === "not_set_up" ? NOT_RUN : r.error.message, "bad"); return false; };

  /* ---------- Loading ---------- */
  async function loadStaff() {
    const r = await api.rpc("video_my_role", {});
    V.me = r.ok && r.data ? r.data : null;
    return !!(V.me && (V.me.can_edit || V.me.review_role));
  }
  async function loadLessons(course) {
    if (V.lessons[course]) return;
    try {
      const res = await fetch("../content/en/" + COURSE_FILES[course] + ".json", { cache: "no-cache" });
      const j = await res.json();
      V.lessons[course] = (j.items || []).flatMap((l) => (l.cards || []).map((c, i) => [c.id || `l${l.n}-c${i + 1}`, `Lesson ${l.n}, card ${i + 1}: ${c.title}`])
        .concat(l.eyes ? [[`l${l.n}-eyes`, `Lesson ${l.n}: Through the animal's eyes`]] : []));
    } catch (e) { V.lessons[course] = []; }
  }
  async function loadList() {
    const r = await api.rpc("video_list", { p_status: V.status || null });
    V.list = r.ok ? r.data || [] : []; if (!r.ok) fail(r);
  }
  async function loadOpen(id) {
    const r = await api.rpc("video_get", { p_id: id });
    if (!r.ok) { V.open = null; fail(r); return; }
    V.open = r.data; V.preview = null;
    await loadLessons(V.open.course);
    if (V.open.files_at) {
      const s = await S3().sign([V.open.video_path, V.open.captions_path, V.open.poster_path].filter(Boolean));
      const url = (p) => { const x = (Array.isArray(s.data) ? s.data : []).find((y) => y.path === p); return x && x.signedURL ? S3().base + "/storage/v1" + x.signedURL : ""; };
      V.preview = s.ok ? { video: url(V.open.video_path), captions: url(V.open.captions_path), poster: url(V.open.poster_path) } : false;
    }
  }
  async function load() {
    if (!V.me) await loadStaff();
    await Promise.all([loadList(), loadLessons("puppy")]);
    if (V.open) await loadOpen(V.open.id);
    render();
  }

  /* ---------- Views ---------- */
  const optList = (pairs, v) => pairs.map(([x, l]) => `<option value="${esc(x)}" ${x === v ? "selected" : ""}>${esc(l)}</option>`).join("");
  const cardLabel = (c) => ((V.lessons[c.course] || []).find(([id]) => id === c.card_id) || [c.card_id, c.card_id])[1];
  function roleLine() {
    const m = V.me; if (!m) return "";
    const what = [m.can_edit ? (m.admin ? "an admin (you can upload, edit, send for review, withdraw and delete)" : "a content editor (you can upload, edit, send for review, withdraw and delete)") : "",
      m.review_role ? `a ${ROLES[m.review_role].toLowerCase()} reviewer${m.initials ? " (" + m.initials + ")" : ""} (you approve, ask for changes or reject)` : ""].filter(Boolean).join(" and ");
    return `<p class="small" id="vh-role">You are ${esc(what)}.</p>`;
  }
  function newHtml() {
    if (!canEdit()) return "";
    return `<details class="card guide" id="vh-new"><summary>Add a clip</summary>
      <form class="aform" data-form="vh-create" novalidate>
        <p class="small">First the clip's place, then its files and details. Nothing reaches lessons until every reviewer it needs has approved it.</p>
        <div class="field"><label for="vh-n-title">Title (shown to learners)</label><input type="text" id="vh-n-title" maxlength="120" required></div>
        <div class="field"><label for="vh-n-course">Course</label><select class="sel" id="vh-n-course">${optList(Object.entries(COURSES), "puppy")}</select></div>
        <div class="field"><label for="vh-n-card">Lesson card</label><select class="sel" id="vh-n-card">${optList(V.lessons.puppy || [], "")}</select></div>
        <div class="field"><label for="vh-n-lang">Language spoken and captioned</label><select class="sel" id="vh-n-lang">${optList(Object.entries(LANGS), "en")}</select></div>
        <fieldset class="field"><legend>Reviewers it needs</legend>
          <label class="choice"><input type="checkbox" id="vh-n-vet"> Vet (health, handling, anything medical)</label>
          <label class="choice"><input type="checkbox" id="vh-n-beh" checked> Behaviourist (behaviour and training)</label></fieldset>
        <div class="acts"><button class="btn" type="submit">Add the clip…</button></div></form></details>`;
  }
  function listHtml() {
    const rows = V.list;
    return `<section class="card" id="vh-list" aria-labelledby="vh-list-h"><h3 id="vh-list-h">Clips</h3>
      <div class="field"><label for="vh-status">Show</label><select class="sel" id="vh-status">${optList([["", "All"]].concat(Object.entries(STATUSES)), V.status)}</select></div>
      ${rows === null ? `<p class="loading" role="status">Loading…</p>` : rows.length ? `<table class="atable"><caption class="sr">Clips</caption><thead><tr><th scope="col">Title</th><th scope="col">Card</th><th scope="col">Language</th><th scope="col">Status</th><th scope="col">Reviews (this version)</th><th scope="col">Changed</th><th scope="col"><span class="sr">Actions</span></th></tr></thead>
        <tbody>${rows.map((c) => `<tr data-clip="${esc(c.id)}"><th scope="row">${esc(c.title)}</th><td>${esc(COURSES[c.course].split(" ")[0])}, ${esc(c.card_id)}</td><td>${esc(c.lang)}</td><td>${chip(STATUSES[c.status] || c.status, c.status === "approved" ? "good" : c.status === "rejected" ? "late" : c.status === "in_review" ? "warn" : "")}</td>
          <td>${esc(c.reviewers_needed.map((r) => ROLES[r] + ((c.approved_by || []).includes(r) ? ": approved" : "")).join(", "))}</td><td>${esc(day(c.updated_at))}</td>
          <td><button class="linkbtn" data-act="vh-open" data-id="${esc(c.id)}" aria-label="Open ${esc(c.title)}">Open</button></td></tr>`).join("")}</tbody></table>`
        : `<p id="vh-none">No clips yet. ${canEdit() ? "Add one above." : "An editor adds them."}</p>`}</section>`;
  }
  function checkHtml() {
    const f = V.files; if (!f) return "";
    const li = (codes, kind) => codes.map((c) => `<li class="${kind}">${esc(explain(c))}</li>`).join("");
    const all = f.video.errors.concat(f.captions.errors), warn = f.video.warnings.concat(f.captions.warnings);
    return `<div class="card" id="vh-check" role="status" aria-live="polite"><h5>${all.length ? "Not accepted yet" : "Ready to upload"}</h5>
      <ul class="alist">
        <li>Clip: ${esc(f.file.name)}, ${esc(mb(f.file.size))}, ${esc(f.video.mime || "unknown type")}${f.video.codecs ? " (" + esc(f.video.codecs) + ")" : ""}${f.probe.playable ? `, ${esc(secs(f.probe.duration))}, ${esc(f.probe.width)}×${esc(f.probe.height)}` : ""}</li>
        <li>Captions: ${esc(f.capFile.name)}, ${esc(f.captions.summary.cues)} caption(s), longest line ${esc(f.captions.summary.longest_line)} characters, fastest ${esc(f.captions.summary.max_cps)} characters a second</li></ul>
      ${all.length ? `<h6>Problems</h6><ul class="alist" id="vh-errors">${li(all, "bad")}</ul>` : ""}
      ${warn.length ? `<h6>Warnings</h6><ul class="alist" id="vh-warnings">${li(warn, "warn")}</ul>` : ""}
      ${f.posterUrl ? `<p><img id="vh-poster-preview" src="${esc(f.posterUrl)}" alt="The poster made from the clip at ${esc(f.at)} s" style="max-width:180px;border-radius:8px"></p>` : ""}
      ${f.transcript ? `<details class="guide"><summary>The transcript, from the captions</summary><p class="anote small" style="white-space:pre-wrap">${esc(f.transcript)}</p></details>` : ""}
      <div class="acts"><button class="btn" data-act="vh-upload" ${all.length || V.busy ? "disabled" : ""}>Upload and attach…</button></div></div>`;
  }
  function filesHtml(c) {
    if (!(canEdit() && c.status === "draft")) return "";
    return `<section aria-labelledby="vh-files-h"><h4 id="vh-files-h">Files</h4>
      <p class="small">Checked here before anything is uploaded. MP4 (H.264 and AAC, fast start) or WebM (VP9 and Opus); ${RULES.minS} to ${RULES.aimMaxS} seconds (up to ${RULES.maxS} with a warning); at most 25 MB; ${RULES.minShort} to ${RULES.maxLong} pixels; and a WebVTT captions file. How to make files that pass: docs/video.md.</p>
      <form class="aform" data-form="vh-check" novalidate>
        <div class="field"><label for="vh-f-video">The clip (.mp4 or .webm)</label><input type="file" id="vh-f-video" accept="video/mp4,video/webm,.mp4,.webm"></div>
        <div class="field"><label for="vh-f-vtt">Its captions (.vtt)</label><input type="file" id="vh-f-vtt" accept=".vtt,text/vtt"></div>
        <div class="field"><label for="vh-f-at">Poster: the frame at this many seconds</label><input type="number" id="vh-f-at" min="0" max="60" step="0.5" value="${esc(V.files ? V.files.at : 2)}"></div>
        <div class="acts"><button class="btn ghost" type="submit" ${V.busy ? "disabled" : ""}>Check the files</button></div></form>
      ${V.busy ? `<p class="loading" role="status" id="vh-busy">${esc(V.busy)}</p>` : ""}${checkHtml()}</section>`;
  }
  function detailsHtml(c) {
    const edit = canEdit() && c.status === "draft", dis = edit ? "" : "disabled";
    return `<section aria-labelledby="vh-det-h"><h4 id="vh-det-h">Details</h4>
      <form class="aform" data-form="vh-details" novalidate>
        <div class="field"><label for="vh-d-title">Title</label><input type="text" id="vh-d-title" maxlength="120" value="${esc(c.title)}" ${dis}></div>
        <div class="field"><label for="vh-d-course">Course</label><select class="sel" id="vh-d-course" ${dis}>${optList(Object.entries(COURSES), c.course)}</select></div>
        <div class="field"><label for="vh-d-card">Lesson card</label><select class="sel" id="vh-d-card" ${dis}>${optList((V.lessons[c.course] || []).length ? V.lessons[c.course] : [[c.card_id, c.card_id]], c.card_id)}</select></div>
        <div class="field"><label for="vh-d-lang">Language</label><select class="sel" id="vh-d-lang" ${dis}>${optList(Object.entries(LANGS), c.lang)}</select></div>
        <div class="field"><label for="vh-d-alt">Alt description: what the clip shows, for people who cannot see it (10 to 500 characters)</label><textarea id="vh-d-alt" rows="3" maxlength="500" ${dis}>${esc(c.alt_text || "")}</textarea></div>
        <fieldset class="field"><legend>People in the clip</legend>
          <label class="choice"><input type="checkbox" id="vh-d-people" ${c.people_appear ? "checked" : ""} ${dis}> People appear or can be heard (hands and voices count)</label>
          <div class="field"><label for="vh-d-who">Who appears: roles or initials only, never full names or contact details</label><input type="text" id="vh-d-who" maxlength="200" value="${esc(c.people_note || "")}" ${dis}></div>
          <label class="choice"><input type="checkbox" id="vh-d-consent" ${c.consent_on_file ? "checked" : ""} ${dis}> A signed release from everyone who appears is on file</label>
          <div class="field"><label for="vh-d-ref">Release reference (where it is filed, not the form itself)</label><input type="text" id="vh-d-ref" maxlength="40" spellcheck="false" value="${esc(c.consent_ref || "")}" ${dis}></div>
          <p class="small">${chip("For the lawyer", "warn")} The release form's wording, and how long it is kept, are legal review item P105 (docs/legal-review-list.md).</p></fieldset>
        <fieldset class="field"><legend>Animals in the clip</legend>
          <label class="choice"><input type="checkbox" id="vh-d-animals" ${c.animals_appear ? "checked" : ""} ${dis}> Animals appear</label>
          <label class="choice"><input type="checkbox" id="vh-d-welfare" ${c.welfare_confirmed ? "checked" : ""} ${dis}> No animal in the clip is distressed, in pain, frightened or put at risk, and none was for the filming</label>
          <div class="field"><label for="vh-d-wnote">Welfare note (who filmed, how the animal was looked after)</label><textarea id="vh-d-wnote" rows="2" maxlength="500" ${dis}>${esc(c.welfare_note || "")}</textarea></div></fieldset>
        <fieldset class="field"><legend>Reviewers it needs</legend>
          <label class="choice"><input type="checkbox" id="vh-d-vet" ${c.reviewers_needed.includes("vet") ? "checked" : ""} ${dis}> Vet</label>
          <label class="choice"><input type="checkbox" id="vh-d-beh" ${c.reviewers_needed.includes("behaviourist") ? "checked" : ""} ${dis}> Behaviourist</label></fieldset>
        ${edit ? `<div class="acts"><button class="btn ghost" type="submit">Save the details…</button></div>` : `<p class="small">${c.status === "draft" ? "Only editors change details." : "Details can change only in draft (reopen it first)."}</p>`}</form></section>`;
  }
  function previewHtml(c) {
    if (!c.files_at) return `<p class="small" id="vh-nofiles">No files yet.</p>`;
    const p = V.preview;
    if (p === false || !p) return `<p class="small">The files could not be fetched for watching (signed links). Reload to try again.</p>`;
    return `<figure class="vh-watch" id="vh-watch"><video controls playsinline preload="metadata" crossorigin="anonymous" ${p.poster ? `poster="${esc(p.poster)}"` : ""} src="${esc(p.video)}" aria-label="${esc(c.title)}" style="max-width:100%;max-height:420px;background:#000;border-radius:8px">
        <track kind="captions" srclang="${esc(c.lang)}" label="${esc(LANGS[c.lang])}" src="${esc(p.captions)}" default></video>
      <figcaption class="small">${esc(secs(c.duration_s))}, ${esc(c.width)}×${esc(c.height)}, ${esc(mb(c.bytes))}, ${esc(c.mime)}${c.codecs ? " (" + esc(c.codecs) + ")" : ""}. Captions: ${esc((c.captions_check || {}).cues)} caption(s), fastest ${esc((c.captions_check || {}).max_cps)} characters a second.</figcaption></figure>
      <details class="guide"><summary>Transcript (from the captions)</summary><p class="anote small" style="white-space:pre-wrap" id="vh-transcript">${esc(c.transcript || "")}</p></details>`;
  }
  function movesHtml(c) {
    const b = (act, label, kind = "ghost") => `<button class="btn ${kind}" data-act="${act}" data-id="${esc(c.id)}">${label}</button>`, out = [];
    if (canEdit()) {
      if (c.status === "draft") out.push(b("vh-submit", "Send for review…", ""));
      if (c.status === "approved") out.push(b("vh-withdraw", "Withdraw from lessons…", "danger"));
      if (["rejected", "withdrawn", "in_review"].includes(c.status)) out.push(b("vh-reopen", c.status === "in_review" ? "Back to draft…" : "Reopen as a draft…"));
      if (c.status !== "approved") out.push(b("vh-delete", "Delete the clip and its files…", "danger"));
    }
    const rr = reviewRole();
    if (rr && c.status === "in_review") {
      if (!c.reviewers_needed.includes(rr)) out.push(`<p class="small">This clip does not need a ${esc(ROLES[rr].toLowerCase())}'s review.</p>`);
      else if (c.mine) out.push(`<p class="small">You made this clip, so someone else reviews it.</p>`);
      else out.push(b("vh-approve", "Approve…", ""), b("vh-change", "Ask for changes…"), b("vh-reject", "Reject…", "danger"));
    }
    return out.length ? `<div class="acts" id="vh-moves">${out.join("")}</div>` : "";
  }
  function openHtml() {
    const c = V.open; if (!c) return "";
    const st = c.status;
    return `<article class="acard" id="vh-open" data-clip="${esc(c.id)}" aria-labelledby="vh-open-h">
      <header class="row wrap"><h3 id="vh-open-h" class="grow" tabindex="-1">${esc(c.title)}</h3>${chip(STATUSES[st] || st, st === "approved" ? "good" : st === "rejected" ? "late" : st === "in_review" ? "warn" : "", 'id="vh-status-chip"')}${chip("Version " + c.version)}
        <button class="btn ghost" data-act="vh-close">Back to the list</button></header>
      <p class="small">${esc(COURSES[c.course])} · ${esc(cardLabel(c))} · ${esc(LANGS[c.lang])} · needs ${esc(c.reviewers_needed.map((r) => ROLES[r].toLowerCase()).join(" and "))}${(c.approved_by || []).length ? " · approved by " + esc(c.approved_by.map((r) => ROLES[r].toLowerCase()).join(" and ")) + " (this version)" : ""}</p>
      ${c.note ? `<div class="anote" id="vh-note"><b>Latest note from a reviewer:</b> ${esc(c.note)}</div>` : ""}
      ${previewHtml(c)}
      ${movesHtml(c)}
      ${filesHtml(c)}
      ${detailsHtml(c)}
      <section aria-labelledby="vh-rev-h"><h4 id="vh-rev-h">Reviews</h4>${(c.reviews || []).length ? `<ul class="alist" id="vh-reviews">${c.reviews.map((r) => `<li>${esc(r.initials)} (${esc(ROLES[r.role].toLowerCase())}): <b>${esc({ approve: "approved", change: "asked for changes", reject: "rejected" }[r.decision])}</b> version ${esc(r.version)}${r.current ? "" : " (an earlier version)"}, ${esc(when(r.at))}${r.note ? ": " + esc(r.note) : ""}</li>`).join("")}</ul>` : `<p class="small">None yet.</p>`}</section>
      <details class="guide"><summary>History</summary><ol class="alist" id="vh-audit">${(c.audit || []).map((a) => `<li>${esc(when(a.at))}: ${esc(String(a.action).replace(/_/g, " "))}${a.actor ? " by " + esc(a.actor) : ""}${a.reason ? ": " + esc(a.reason) : ""}</li>`).join("")}</ol>
        <p class="small">Every action is also in the Audit log for admins.</p></details></article>`;
  }
  function view() {
    if (V.me === null && V.list === null) return `<h2>Videos</h2><p class="loading" role="status">Loading…</p>`;
    return `<h2>Videos</h2>${msg()}
      <p class="lede">Short clips (${RULES.minS} to ${RULES.aimMaxS} seconds) on lesson cards. A clip reaches lessons only once every reviewer it needs has approved it; withdrawing one takes it out at once. Rules and how to encode: docs/video.md.</p>
      ${roleLine()}${V.open ? openHtml() : newHtml() + listHtml()}`;
  }

  /* ---------- Checking and uploading files ---------- */
  async function checkFiles() {
    const vf = (document.getElementById("vh-f-video") || {}).files, cf = (document.getElementById("vh-f-vtt") || {}).files;
    const at = Math.max(0, Number((document.getElementById("vh-f-at") || {}).value) || 2);
    if (!vf || !vf[0] || !cf || !cf[0]) return flash("Choose the clip and its captions file first.", "bad");
    const file = vf[0], capFile = cf[0];
    V.busy = "Checking the files…"; if (V.files && V.files.posterUrl) URL.revokeObjectURL(V.files.posterUrl); V.files = null; render();
    try {
      const head = file.size <= RULES.maxBytes ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array(await file.slice(0, 1048576).arrayBuffer());
      const sniff = sniffVideo(head);
      const probe = await self.probe(file, at);
      const video = checkVideo({ type: file.type, name: file.name, size: file.size, sniff, duration: probe.duration, width: probe.width, height: probe.height, playable: probe.playable });
      let captions;
      if (capFile.size > RULES.maxCaptionsBytes) captions = { ok: false, errors: ["captions_big"], warnings: [], cues: [], summary: { cues: 0, longest_line: 0, max_cps: 0 } };
      else {
        let text = null;
        try { text = new TextDecoder("utf-8", { fatal: true }).decode(await capFile.arrayBuffer()); } catch (e) { text = null; }
        captions = text === null ? { ok: false, errors: ["captions_encoding"], warnings: [], cues: [], summary: { cues: 0, longest_line: 0, max_cps: 0 } } : checkCaptions(text, probe.duration);
        captions.text = text;
      }
      if (!probe.poster && probe.playable) video.errors.push("no_size");
      V.files = { file, capFile, at, video, captions, probe, transcript: captions.ok ? transcriptOf(captions.cues) : "", posterUrl: probe.poster ? URL.createObjectURL(probe.poster) : "" };
    } catch (e) { flash("The files could not be read.", "bad"); }
    V.busy = ""; render();
    const h = document.querySelector("#vh-check h5"); if (h) { h.tabIndex = -1; h.focus(); }
  }
  async function upload() {
    const f = V.files, c = V.open; if (!f || !c || f.video.errors.length || f.captions.errors.length) return;
    const a = await ask({ title: "Upload and attach these files", intro: `${esc(f.file.name)} (${esc(mb(f.file.size))}), its captions and the poster go to the private bucket. The clip stays a draft until you send it for review.`, okLabel: "Upload" });
    if (!a) return;
    const ext = f.video.mime === "video/webm" ? "webm" : "mp4", paths = { video: `${c.id}/clip.${ext}`, captions: `${c.id}/captions.vtt`, poster: `${c.id}/poster.jpg` };
    const s3 = S3(), steps = [["video", f.file, f.video.mime, "the clip"], ["captions", new Blob([f.captions.text], { type: "text/vtt" }), "text/vtt", "the captions"], ["poster", f.probe.poster, "image/jpeg", "the poster"]];
    for (const [k, blob, type, what] of steps) {
      V.busy = `Uploading ${what}…`; render();
      const r = await s3.upload(paths[k], blob, type);
      if (!r.ok) { V.busy = ""; render(); return flash(`Uploading ${what} did not work (${r.status === 413 ? "too big" : r.status === 403 || r.status === 401 ? "not allowed: is the clip still a draft, and are you an editor?" : "status " + r.status}). Nothing was attached; try again.`, "bad"); }
    }
    /* A WebM replacing an MP4 (or the other way round) leaves the old clip file: remove it. */
    await s3.remove([`${c.id}/clip.${ext === "mp4" ? "webm" : "mp4"}`]);
    V.busy = "Attaching…"; render();
    const r = await api.rpc("video_attach", { p_id: c.id, p: { video_path: paths.video, captions_path: paths.captions, poster_path: paths.poster, mime: f.video.mime, codecs: f.video.codecs,
      duration_s: Math.round(f.probe.duration * 100) / 100, bytes: f.file.size, width: f.probe.width, height: f.probe.height, transcript: f.transcript, captions_check: f.captions.summary }, p_reason: a.reason });
    V.busy = "";
    if (!r.ok) return fail(r);
    if (f.posterUrl) URL.revokeObjectURL(f.posterUrl);
    V.files = null; await loadOpen(c.id);
    flash("Files uploaded and attached. Fill in the details, then send it for review.", "good"); render();
  }

  /* ---------- Actions ---------- */
  const val = (id) => ((document.getElementById(id) || {}).value || "").trim();
  const on = (id) => !!(document.getElementById(id) || {}).checked;
  const after = async (r, ok) => { if (!r.ok) return fail(r); flash(ok, "good"); await Promise.all([loadList(), V.open ? loadOpen(V.open.id) : null]); render(); return true; };
  async function decide(id, decision) {
    const words = { approve: ["Approve this clip", "Approve", "Note: anything the editor should know (at least 3 characters; \"Fine\" will do)."], change: ["Ask for changes", "Send back", "What to change (required). It goes to the editor."], reject: ["Reject this clip", "Reject", "Why (required). It goes to the editor."] }[decision];
    const a = await ask({ title: words[0], intro: decision === "approve" ? "You approve this version, as a " + esc(ROLES[reviewRole()].toLowerCase()) + ". It reaches lessons once every reviewer it needs has approved it." : "", okLabel: words[1], danger: decision === "reject", reasonLabel: "Note", reasonHint: words[2] });
    if (!a) return;
    const r = await api.rpc("video_review", { p_id: id, p_decision: decision, p_note: a.reason });
    return after(r, decision === "approve" ? "Approved." : decision === "change" ? "Sent back to the editor." : "Rejected.");
  }
  const actions = {
    "vh-open": async (b) => { V.files = null; await loadOpen(b.dataset.id); render(); const h = document.getElementById("vh-open-h"); if (h) h.focus(); },
    "vh-close": () => { V.open = null; V.files = null; render(); const h = document.getElementById("vh-list-h"); if (h) { h.tabIndex = -1; h.focus(); } },
    "vh-upload": () => upload(),
    "vh-submit": async (b) => {
      const a = await ask({ title: "Send for review", intro: "The reviewers it needs can then watch it and decide. You cannot change it while it is in review.", okLabel: "Send" });
      if (a) await after(await api.rpc("video_submit", { p_id: b.dataset.id, p_reason: a.reason }), "Sent for review.");
    },
    "vh-withdraw": async (b) => {
      const a = await ask({ title: "Withdraw from lessons", intro: "It disappears from lesson cards at once (links already given out stop working within the hour).", okLabel: "Withdraw", danger: true });
      if (a) await after(await api.rpc("video_withdraw", { p_id: b.dataset.id, p_reason: a.reason }), "Withdrawn: it is no longer in lessons.");
    },
    "vh-reopen": async (b) => {
      const a = await ask({ title: "Back to draft", intro: "A new version: it needs every review again.", okLabel: "Reopen" });
      if (a) await after(await api.rpc("video_reopen", { p_id: b.dataset.id, p_reason: a.reason }), "Back to draft.");
    },
    "vh-delete": async (b) => {
      const id = b.dataset.id;
      const a = await ask({ title: "Delete the clip and its files", intro: "Its files are deleted from storage first, then the clip and its reviews. The history stays in the audit log. This cannot be undone.", okLabel: "Delete", danger: true, confirmWord: "DELETE" });
      if (!a) return;
      const s = await S3().remove(["clip.mp4", "clip.webm", "captions.vtt", "poster.jpg"].map((n) => `${id}/${n}`));
      if (!s.ok) return flash(`The files could not be deleted from storage (status ${s.status}). The clip was kept.`, "bad");
      const r = await api.rpc("video_delete", { p_id: id, p_reason: a.reason, p_confirm: a.confirm });
      if (!r.ok) return fail(r);
      V.open = null; flash("Deleted, with its files.", "good"); await loadList(); render();
    },
    "vh-approve": (b) => decide(b.dataset.id, "approve"),
    "vh-change": (b) => decide(b.dataset.id, "change"),
    "vh-reject": (b) => decide(b.dataset.id, "reject")
  };
  const reviewersFrom = (vet, beh) => [on(vet) ? "vet" : "", on(beh) ? "behaviourist" : ""].filter(Boolean);
  const forms = {
    "vh-create": async () => {
      const p = { title: val("vh-n-title"), course: val("vh-n-course"), card_id: val("vh-n-card"), lang: val("vh-n-lang"), reviewers_needed: reviewersFrom("vh-n-vet", "vh-n-beh") };
      if (p.title.length < 3) return flash("Give the clip a title (at least 3 characters).", "bad");
      if (!p.card_id) return flash("Choose the lesson card it goes on.", "bad");
      if (!p.reviewers_needed.length) return flash("Choose at least one reviewer.", "bad");
      const a = await ask({ title: "Add this clip", intro: `“${esc(p.title)}” for ${esc(p.card_id)}, as a draft.`, okLabel: "Add" });
      if (!a) return;
      const r = await api.rpc("video_create", { p, p_reason: a.reason });
      if (!r.ok) return fail(r);
      flash("Added as a draft. Now check and upload its files.", "good");
      await Promise.all([loadList(), loadOpen(r.data)]); render();
      const h = document.getElementById("vh-open-h"); if (h) h.focus();
    },
    "vh-check": () => checkFiles(),
    "vh-details": async () => {
      const c = V.open; if (!c) return;
      const p = { title: val("vh-d-title"), course: val("vh-d-course"), card_id: val("vh-d-card"), lang: val("vh-d-lang"), alt_text: val("vh-d-alt"),
        people_appear: on("vh-d-people"), people_note: val("vh-d-who"), consent_on_file: on("vh-d-consent"), consent_ref: val("vh-d-ref"),
        animals_appear: on("vh-d-animals"), welfare_confirmed: on("vh-d-welfare"), welfare_note: val("vh-d-wnote"), reviewers_needed: reviewersFrom("vh-d-vet", "vh-d-beh") };
      const problems = [];
      if (p.title.length < 3) problems.push("a title");
      if (p.alt_text.length && p.alt_text.length < 10) problems.push("a longer alt description (at least 10 characters)");
      if (p.consent_ref && !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$/.test(p.consent_ref)) problems.push("a release reference of letters, numbers and . _ / - only");
      if (/(@|https?:\/\/|www\.|[0-9]{6,})/i.test(p.people_note)) problems.push("a who-appears note without contact details or links");
      if (!p.reviewers_needed.length) problems.push("at least one reviewer");
      if (problems.length) return flash("Please give " + problems.join(", ") + ".", "bad");
      const a = await ask({ title: "Save the details", intro: "A new version: any approvals so far will need giving again.", okLabel: "Save" });
      if (a) await after(await api.rpc("video_update", { p_id: c.id, p, p_reason: a.reason }), "Details saved.");
    }
  };
  function onChange(el) {
    if (el.id === "vh-status") { V.status = el.value; V.list = null; render(); loadList().then(render); return true; }
    if (el.id === "vh-n-course" || el.id === "vh-d-course") {
      const course = el.value, sel = document.getElementById(el.id === "vh-n-course" ? "vh-n-card" : "vh-d-card");
      loadLessons(course).then(() => { if (sel) sel.innerHTML = optList(V.lessons[course] || [], ""); });
      return true;
    }
    return false;
  }
  return Object.assign(self, {
    tabs: [["videos", "Videos", "video", "videoHub", "audit"]],
    views: { videos: view },
    load,
    reset: (tab) => { if (tab !== "videos") return; V.list = null; },
    actions, forms, onChange,
    clear: () => { V.me = null; V.list = null; V.open = null; V.files = null; V.preview = null; },
    loadStaff,
    staff: () => !!(V.me && (V.me.can_edit || V.me.review_role)),
    state: V
  });
}
