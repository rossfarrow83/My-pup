/* "Send feedback" for the closed pilot (the pilot flag; docs/pilot.md).

   A small Feedback button in the top bar on every screen (and a card in Me) opens a dialog over whatever is on
   screen, so a lesson, the test or a game is left exactly as it was. Three steps:
     1. the form: what happened (free text), how it felt (1 to 5), an optional picture the person picks (we shrink
        it on the phone, which also drops hidden details such as where it was taken), and a box for the details
        about this screen and device;
     2. the check: exactly what will be sent, every field, before anything leaves the phone;
     3. Send. Signed in: sent now (TRCloud.pilotSendFeedback, 0018_pilot.sql). Otherwise, or offline: kept on this
        phone (features/pilot/store.js) and sent once the person is signed in. "Copy" and "Email us" work either way.
   Nothing is sent without the person pressing Send. The text never goes to usage statistics: pilot_feedback_sent
   carries only the rating and two yes/no values. */
import { plainText, t } from "../../core/i18n.js";
import { onChange, registerAction } from "../../core/registry.js";
import { $, esc } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { cloudOn } from "../account.js";
import { CONTEXT_KEYS, IMAGE_MAX, OUTBOX_MAX, dropFromOutbox, feedbackContext, pilotStore, savePilot, uuid } from "./store.js";

const signedIn = () => cloudOn() && !!TRCloud.user();
/* The open dialog's state. Not saved: closing the dialog forgets an unsent draft. */
export const FB = { open: false, step: "form", what: "", rating: null, image: "", details: true, ctx: null, msg: "", note: "", busy: false, result: "" };
const reset = () => Object.assign(FB, { step: "form", what: "", rating: null, image: "", details: true, ctx: null, msg: "", note: "", busy: false, result: "" });

/* The item exactly as it will be sent (and as the check step shows it). */
export function draftItem() {
  const what = FB.what.trim().slice(0, 4000);
  return { id: FB.id, at: Date.now(), what, rating: FB.rating, image: FB.image || null, context: FB.details ? FB.ctx : {} };
}

/* ---------- The dialog ---------- */
function dialog() {
  let d = $("#pilot-fb");
  if (!d) {
    d = document.createElement("dialog");
    d.id = "pilot-fb"; d.className = "pfb";
    d.setAttribute("aria-labelledby", "pfb-h");
    d.addEventListener("close", () => { FB.open = false; });
    document.body.appendChild(d);
  }
  return d;
}
export function openFeedback(from) {
  reset(); FB.id = uuid(); FB.open = true; FB.ctx = feedbackContext();
  const d = dialog(); draw();
  if (typeof d.showModal === "function") { if (!d.open) d.showModal(); } else d.setAttribute("open", "");
  const f = $("#pfb-what"); if (f) f.focus();
  track("pilot_feedback_opened", { from });
}
export function closeFeedback() {
  const d = $("#pilot-fb"); FB.open = false;
  if (d) { if (typeof d.close === "function" && d.open) d.close(); else d.removeAttribute("open"); }
}
/* Keeps what was typed when the dialog is redrawn. */
function readForm() {
  const w = $("#pfb-what"); if (w) FB.what = w.value;
  const r = document.querySelector('input[name="pfb-rating"]:checked'); if (r) FB.rating = +r.value;
  const c = $("#pfb-details"); if (c) FB.details = c.checked;
}
function draw() {
  const d = dialog(), a = document.activeElement;
  const k = a && d.contains(a) && a !== d ? (a.id ? "#" + CSS.escape(a.id) : a.dataset.act ? `[data-act="${a.dataset.act}"]` : "") : "";
  d.innerHTML = FB.step === "review" ? reviewHtml() : FB.step === "done" ? doneHtml() : formHtml();
  /* Keep keyboard focus in the dialog when it is redrawn (2.4.3): the same control, else the heading. */
  if (k) { const n = d.querySelector(k) || d.querySelector("#pfb-h"); if (n) { if (n.id === "pfb-h") n.tabIndex = -1; n.focus({ preventScroll: true }); } }
}

const ratingHtml = () => `<fieldset class="pfb-rate"><legend>${t("pilot.fb_how_it_felt")}</legend>
  <div class="pfb-scale">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="pfb-rating" value="${n}" ${FB.rating === n ? "checked" : ""}><span>${n}</span></label>`).join("")}</div>
  <p class="small">${t("pilot.fb_scale")}</p></fieldset>`;

function formHtml() {
  return `<div class="pfb-body">
    <h2 id="pfb-h">${t("pilot.fb_title")}</h2>
    <p class="small">${t("pilot.fb_intro")}</p>
    <label for="pfb-what">${t("pilot.fb_what_happened")}</label>
    <textarea id="pfb-what" rows="5" maxlength="4000">${esc(FB.what)}</textarea>
    ${ratingHtml()}
    <div class="pfb-pic"><label for="pfb-file">${t("pilot.fb_picture")}</label>
      <p class="small" id="pfb-pic-help">${t("pilot.fb_picture_help")}</p>
      ${FB.image ? `<img src="${esc(FB.image)}" alt="${esc(t("pilot.fb_your_picture"))}" class="pfb-thumb"><button type="button" class="btn ghost" data-act="pfbnopic">${t("pilot.fb_remove_picture")}</button>`
        : `<input type="file" id="pfb-file" accept="image/png,image/jpeg,image/webp" aria-describedby="pfb-pic-help">`}</div>
    <label class="pfb-check"><input type="checkbox" id="pfb-details" ${FB.details ? "checked" : ""}> <span>${t("pilot.fb_add_details")}</span></label>
    ${FB.msg ? `<p class="alert" role="alert">${esc(FB.msg)}</p>` : ""}
    <div class="pfb-acts"><button type="button" class="btn" data-act="pfbreview">${t("pilot.fb_check")}</button>
      <button type="button" class="btn ghost" data-act="pfbclose">${t("pilot.fb_cancel")}</button></div></div>`;
}

/* The details, one line each, as shown and as copied or emailed. */
const ctxValue = (k, v) => (k === "installed" ? (v ? t("pilot.yes") : t("pilot.no")) : k === "flags" ? (v && v.length ? v.join(", ") : t("pilot.none")) : String(v == null || v === "" ? "-" : v));
const ctxLines = (ctx) => CONTEXT_KEYS.filter((k) => k in ctx).map((k) => [t("pilot.ctx." + k), ctxValue(k, ctx[k])]);

function whereItGoes() {
  if (signedIn()) return t("pilot.fb_goes_signed_in");
  if (cloudOn()) return t("pilot.fb_goes_sign_in_first");
  return t("pilot.fb_goes_accounts_off");
}
function reviewHtml() {
  const it = draftItem(), lines = ctxLines(it.context);
  const mail = (window.TR_CONFIG || {}).supportEmail || "";
  return `<div class="pfb-body">
    <h2 id="pfb-h">${t("pilot.fb_review_title")}</h2>
    <p class="small">${t("pilot.fb_review_intro")}</p>
    <dl class="pfb-sum" id="pfb-sum">
      <dt>${t("pilot.fb_what_happened")}</dt><dd class="pfb-text">${it.what ? esc(it.what) : `<i>${t("pilot.fb_nothing_written")}</i>`}</dd>
      <dt>${t("pilot.fb_how_it_felt")}</dt><dd>${it.rating ? t("pilot.fb_rating_of_5", { n: it.rating }) : `<i>${t("pilot.fb_not_chosen")}</i>`}</dd>
      <dt>${t("pilot.fb_picture_short")}</dt><dd>${it.image ? `<img src="${esc(it.image)}" alt="${esc(t("pilot.fb_your_picture"))}" class="pfb-thumb">` : `<i>${t("pilot.none")}</i>`}</dd>
      <dt>${t("pilot.fb_details")}</dt><dd>${lines.length ? `<dl class="pfb-ctx">${lines.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : `<i>${t("pilot.fb_details_not_added")}</i>`}</dd>
    </dl>
    <p class="note">${whereItGoes()}</p>
    ${FB.msg ? `<p class="alert" role="alert">${esc(FB.msg)}</p>` : ""}
    <div class="pfb-acts"><button type="button" class="btn" data-act="pfbsend" ${FB.busy ? "disabled" : ""}>${signedIn() ? t("pilot.fb_send") : t("pilot.fb_send_later")}</button>
      <button type="button" class="btn ghost" data-act="pfbback">${t("pilot.fb_change")}</button></div>
    <div class="pfb-other"><p class="small">${t("pilot.fb_or")}</p>
      <button type="button" class="btn ghost" data-act="pfbcopy">${t("pilot.fb_copy")}</button>
      ${mail ? `<a class="btn ghost" id="pfb-mail" href="${esc(mailto(mail, it))}">${t("pilot.fb_email_us")}</a>` : ""}
      ${mail && it.image ? `<p class="small">${t("pilot.fb_email_no_picture")}</p>` : ""}
      <p class="small" role="status" id="pfb-note">${esc(FB.note)}</p></div>
  </div>`;
}
function doneHtml() {
  return `<div class="pfb-body"><h2 id="pfb-h">${t("pilot.fb_thank_you")}</h2>
    <p role="status">${FB.result === "sent" ? t("pilot.fb_sent") : t("pilot.fb_kept")}</p>
    <div class="pfb-acts"><button type="button" class="btn" data-act="pfbclose">${t("pilot.fb_close")}</button></div></div>`;
}

/* Feedback as plain text, for "Copy" and "Email us". The same fields as the check step; the picture is left out. */
export function feedbackText(it) {
  const out = [t("pilot.fb_title"), "", t("pilot.fb_what_happened"), it.what || "-", "", t("pilot.fb_how_it_felt") + ": " + (it.rating ? t("pilot.fb_rating_of_5", { n: it.rating }) : "-")];
  const lines = ctxLines(it.context || {});
  if (lines.length) out.push("", t("pilot.fb_details") + ":", ...lines.map(([k, v]) => k + ": " + v));
  return out.join("\n");
}
function mailto(to, it) {
  let body = plainText(feedbackText(it));
  if (body.length > 1800) body = body.slice(0, 1800) + "…";
  return "mailto:" + encodeURIComponent(to).replace(/%40/g, "@") + "?subject=" + encodeURIComponent(plainText(t("pilot.fb_email_subject"))) + "&body=" + encodeURIComponent(body);
}

/* ---------- The picture ---------- */
/* Drawn again on a canvas at most 1,024 pixels across: smaller, and without the file's hidden details (camera,
   place, time). PNG, JPEG or WebP only; anything else is refused. */
export async function shrinkPicture(file) {
  if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 20e6) return null;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    for (const [side, q] of [[1024, 0.72], [800, 0.6], [600, 0.5]]) {
      const k = Math.min(1, side / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL("image/jpeg", q);
      if (data.length <= IMAGE_MAX && data.startsWith("data:image/jpeg;base64,")) return data;
    }
    return null;
  } catch (e) { return null; } finally { URL.revokeObjectURL(url); }
}
onChange("#pfb-file", async (el) => {
  readForm();
  const f = el.files && el.files[0]; if (!f) return;
  const data = await shrinkPicture(f);
  FB.image = data || ""; FB.msg = data ? "" : t("pilot.fb_picture_failed");
  draw();
});

/* ---------- Sending, and the queue on the phone ---------- */
export const outbox = () => pilotStore().outbox;
export function queue(it) {
  const st = pilotStore();
  if (st.outbox.some((x) => x.id === it.id)) return true;
  if (st.outbox.length >= OUTBOX_MAX) return false;
  st.outbox.push(it);
  if (savePilot()) return true;
  st.outbox.pop(); return false;
}
let flushing = null;
/* Sends what is waiting, oldest first. Stops at the first failure (offline, signed out...) and keeps the rest. */
export function flushOutbox() {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0, error = null;
    if (!signedIn()) return { sent, error };
    const st = pilotStore();
    while (st.outbox.length) {
      const it = st.outbox[0];
      const r = await TRCloud.pilotSendFeedback(it);
      if (!r.ok) { error = r.error; break; }
      dropFromOutbox([it.id]); savePilot(); sent++;
    }
    return { sent, error };
  })().finally(() => { flushing = null; });
  return flushing;
}

registerAction("pfbopen", (d) => { openFeedback(d.from === "me" ? "me" : "top"); });
registerAction("pfbclose", () => { closeFeedback(); });
registerAction("pfbnopic", () => { readForm(); FB.image = ""; draw(); const f = $("#pfb-file"); if (f) f.focus(); });
registerAction("pfbback", () => { FB.step = "form"; FB.msg = ""; FB.note = ""; draw(); const f = $("#pfb-what"); if (f) f.focus(); });
registerAction("pfbreview", () => {
  readForm();
  if (!FB.what.trim() && !FB.rating) { FB.msg = t("pilot.fb_need_something"); draw(); const f = $("#pfb-what"); if (f) f.focus(); return; }
  FB.msg = ""; FB.step = "review"; draw();
  const h = $("#pfb-h"); if (h) { h.tabIndex = -1; h.focus(); }
});
registerAction("pfbsend", async () => {
  if (FB.busy || FB.step !== "review") return;
  const it = draftItem();
  FB.busy = true; FB.msg = ""; draw();
  let result = "";
  if (signedIn()) {
    const r = await TRCloud.pilotSendFeedback(it);
    if (r.ok) result = "sent";
    else if (["offline", "network", "server", "signed_out", "session_expired"].includes(r.error.code)) result = queue(it) ? "kept" : "";
    else { FB.busy = false; FB.msg = r.error.message; draw(); return; }
  } else result = queue(it) ? "kept" : "";
  FB.busy = false;
  if (!result) { FB.msg = t("pilot.fb_queue_full"); draw(); return; }
  track("pilot_feedback_sent", Object.assign({ picture: !!it.image, queued: result === "kept" }, it.rating ? { rating: it.rating } : {}));
  FB.result = result; FB.step = "done"; draw();
  const h = $("#pfb-h"); if (h) { h.tabIndex = -1; h.focus(); }
  window.dispatchEvent(new CustomEvent("trialrun:pilot"));
});
registerAction("pfbcopy", async () => {
  const text = plainText(feedbackText(draftItem()));
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (e) { ok = false; }
  FB.note = ok ? t("pilot.fb_copied") : t("pilot.fb_copy_failed"); draw();
});
