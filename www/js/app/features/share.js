/* Share your progress: a picture of the puppy, the road and the plate. */
import { BRAND } from "../core/brand.js";
import { plainText, t } from "../core/i18n.js";
import { platePath } from "../core/mark.js";
import { onChange, onInput, registerAction, registerMeCard } from "../core/registry.js";
import { render } from "../core/router.js";
import { HOSTED } from "../core/site.js";
import { S, save } from "../core/state.js";
import { $, esc, meHead } from "../core/ui.js";
import { track } from "../core/util.js";
import { certReady } from "./certificate.js";
import { cardBody } from "./puppy/drawing.js";
import { ageText, pupDog, pupWeeks } from "./puppy/growth.js";
import { stopsDone } from "./road.js";
import { SHARE_DRAW } from "./screens-ext.js";
export { SHARE_DRAW };
registerMeCard("share", "community");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

/* ---------- Share card ---------- */
export function shareText(withName) {
  const left = 10 - stopsDone(), pn = S.pup.name || t("share.my_puppy"), me = withName ? (S.share.me || "").trim().split(/\s+/)[0].slice(0, 20) : "";
  const who = me ? t("share.and", { me, v1: S.pup.name || t("share.their_puppy") }) : t("share.and_i", { pn });
  if (!left) return me ? t("share.they_have_earned_p_plate", { who }) : t("share.we_have_earned_p_plate", { who });
  return me ? t("share.they_are_from_p_plate", { who, count: left }) : t("share.we_are_from_p_plate", { who, count: left });
}
export function shareHtml() {
  const H = S.share;
  return `<div class="card" id="share">${meHead(t("share.share_your_progress"))}<p class="small">${t("share.makes_a_picture_of_your")}</p>
    <label class="check"><input type="checkbox" id="share-only" ${H.withName ? "" : "checked"}> ${t("share.use_puppys_name_only")}</label>
    ${H.withName ? `<label for="share-me">${t("share.your_first_name")}</label><input type="text" id="share-me" maxlength="20" autocomplete="given-name" value="${esc(H.me || "")}">` : ""}
    <p class="small" id="share-line">“${esc(shareText(H.withName))}”</p>
    <button class="btn" data-act="share">${t("share.make_the_picture")}</button><div id="share-out" aria-live="polite"></div></div>`;
}
/* Other features draw on the card last: SHARE_DRAW (features/screens-ext.js). */
/* The link the card carries: the site's address, unless a feature sets SHARE_LINK.url (features/launch: the person's
   waitlist invite link while the waitlist is open, launchKit flag). */
export const SHARE_LINK = { url: "" };
export const shareLink = () => SHARE_LINK.url || HOSTED;
export const svgUrl = (svg, w, h) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.replace("<svg ", `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" `));
export function loadImg(src) { return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; }); }
export async function shareCanvas(withName) {
  const W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
  const disp = "'Bricolage Grotesque', 'Atkinson Hyperlegible', system-ui, sans-serif", body = "'Atkinson Hyperlegible', system-ui, sans-serif";
  try { await Promise.all([document.fonts.load("800 60px 'Bricolage Grotesque'"), document.fonts.load("700 30px 'Atkinson Hyperlegible'")]); } catch (e) { /* system fonts */ }
  const C = BRAND.colours.light;   /* the brand's light palette (brand.json), whatever the app's theme */
  g.fillStyle = C.paper; g.fillRect(0, 0, W, H);
  g.fillStyle = C["green-soft"]; g.fillRect(0, 0, W, 520);
  /* the puppy */
  try { const im = await loadImg(svgUrl(cardBody(pupDog(), certReady() ? "sit" : "stand"), 560, 392)); g.drawImage(im, (W - 560) / 2 + 40, 112, 560, 392); } catch (e) { /* the card still works without the drawing */ }
  g.fillStyle = "#D9C7A8"; g.fillRect(0, 500, W, 20);
  /* the plate */
  const plate = (x, y, s, k) => { const M = BRAND.mark; g.save(); g.translate(x, y); g.scale(s, s); g.translate(-3, -5); g.fillStyle = M.plate; g.strokeStyle = M.outline; g.lineWidth = 4; const p = new Path2D(M.paths.box); g.fill(p); g.stroke(p); g.fillStyle = k === "P" ? M.passed : M.learner; g.fill(new Path2D(platePath(k))); g.restore(); };
  plate(70, 60, 2.2, certReady() ? "P" : "L"); g.fillStyle = C.ink; g.font = `700 44px ${disp}`; g.textBaseline = "middle"; g.fillText(t("share.brand_name"), 220, 126);
  /* the line */
  const words = shareText(withName).split(" "), lines = []; let ln = ""; g.font = `800 76px ${disp}`;
  words.forEach((w) => { const t = ln ? ln + " " + w : w; if (g.measureText(t).width > W - 160 && ln) { lines.push(ln); ln = w; } else ln = t; }); lines.push(ln);
  g.textBaseline = "alphabetic"; lines.slice(0, 4).forEach((l, i) => g.fillText(l, 80, 640 + i * 86));
  /* the road: ten stops */
  const y0 = 640 + Math.min(lines.length, 4) * 86 + 70, done = stopsDone();
  g.lineCap = "round"; g.lineWidth = 26; g.strokeStyle = C.line; g.beginPath(); g.moveTo(110, y0); g.lineTo(W - 250, y0); g.stroke();
  if (done) { g.strokeStyle = C.green; g.beginPath(); g.moveTo(110, y0); g.lineTo(110 + (done - 1) * ((W - 360) / 9), y0); g.stroke(); }
  for (let i = 0; i < 10; i++) { const x = 110 + i * ((W - 360) / 9); g.beginPath(); g.arc(x, y0, 20, 0, Math.PI * 2); g.fillStyle = i < done ? C.green : C.surface; g.fill(); g.lineWidth = 5; g.strokeStyle = i < done ? C.green : C.ink; g.stroke(); }
  plate(W - 210, y0 - 75, 2.3, certReady() ? "P" : "L");
  g.font = `400 34px ${body}`; g.fillStyle = C.muted; g.fillText(t("share.of_10_stops_on_the", { done, v1: ageText(pupWeeks()) }), 80, y0 + 110);
  g.font = `700 34px ${body}`; g.fillStyle = C.ink; g.fillText(t("share.learn_to_own_a_dog"), 80, H - 120);
  g.font = `400 30px ${body}`; g.fillStyle = C.muted; g.fillText(shareLink().replace(/^https:\/\//, "").replace(/\/$/, ""), 80, H - 70);
  for (const f of SHARE_DRAW) { try { f(g, W, H); } catch (e) { /* the card still works without it */ } }
  return c;
}
export async function makeShare() {
  const out = $("#share-out"); if (!out) return;
  out.innerHTML = `<p class="small">${t("share.making_the_picture")}</p>`;
  const withName = !!S.share.withName && !!(S.share.me || "").trim(), c = await shareCanvas(withName);
  let blob = null; try { blob = await new Promise((r) => c.toBlob(r, "image/png")); } catch (e) { blob = null; }
  const url = blob ? URL.createObjectURL(blob) : c.toDataURL("image/png");
  const file = blob && typeof File === "function" ? new File([blob], "pawprentice-progress.png", { type: "image/png" }) : null;
  const canFiles = !!(file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] }));
  out.innerHTML = `<img class="share-img" id="share-img" src="${url}" alt="${t("share.a_picture_of_the_puppy", { v1: esc(shareText(withName)) })}">
    ${canFiles ? `<button class="btn" id="share-go">${t("share.share")}</button>` : `<a class="btn" id="share-dl" href="${url}" download="pawprentice-progress.png">${t("share.download_the_picture")}</a><button class="btn ghost" id="share-copy">${t("share.copy_the_link_to_the")}</button>`}<p class="small" id="share-st"></p>`;
  const st = (m) => { const n = $("#share-st"); if (n) n.textContent = m; };
  const go = $("#share-go");
  if (go) go.addEventListener("click", async () => {
    try { await navigator.share({ files: [file], text: plainText(shareText(withName)), url: shareLink() }); st(t("share.shared")); track("share_card", { method: "share", stops: stopsDone(), name: withName }); }
    catch (e) { st(e && e.name === "AbortError" ? t("share.not_shared") : t("share.sharing_did_not_work_here")); }
  });
  const dl = $("#share-dl"); if (dl) dl.addEventListener("click", () => track("share_card", { method: "download", stops: stopsDone(), name: withName }));
  const cp = $("#share-copy"); if (cp) cp.addEventListener("click", async () => {
    const link = shareLink();
    try { await navigator.clipboard.writeText(plainText(link)); st(t("share.link_copied", { HOSTED: link })); } catch (e) { st(t("share.copy_this_link", { HOSTED: link })); }
    track("share_card", { method: "link", stops: stopsDone(), name: withName });
  });
}
registerAction("share", (d, b, e) => {
  return makeShare();
});
onInput("#share-me", (el) => { S.share.me = el.value.slice(0, 20); save(); const n = $("#share-line"); if (n) n.textContent = "“" + shareText(true) + "”"; });
onChange("#share-only", (tg) => { S.share.withName = !tg.checked; if (S.share.withName && !S.share.me) S.share.me = (S.name || "").trim().split(/\s+/)[0] || ""; save(); render(); const f = $(S.share.withName ? "#share-me" : "#share-only"); if (f) f.focus(); });
