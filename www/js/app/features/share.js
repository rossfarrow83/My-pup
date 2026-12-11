/* Share your progress: a picture of the puppy, the road and the plate. */
import { BRAND } from "../core/brand.js";
import { onChange, onInput, registerAction } from "../core/registry.js";
import { render } from "../core/router.js";
import { HOSTED } from "../core/site.js";
import { S, save } from "../core/state.js";
import { $, esc } from "../core/ui.js";
import { track } from "../core/util.js";
import { certReady } from "./certificate.js";
import { dogBody } from "./puppy/drawing.js";
import { ageText, pupDog, pupWeeks } from "./puppy/growth.js";
import { stopsDone } from "./road.js";

/* ---------- Share card ---------- */
export function shareText(withName) {
  const left = 10 - stopsDone(), pn = S.pup.name || "My puppy", me = withName ? (S.share.me || "").trim().split(/\s+/)[0].slice(0, 20) : "";
  const who = me ? me + " and " + (S.pup.name || "their puppy") : pn + " and I", our = me ? "their" : "our";
  if (!left) return who + " have earned " + our + " P-plate.";
  return who + " are " + left + (left === 1 ? " stop" : " stops") + " from " + our + " P-plate.";
}
export function shareHtml() {
  const H = S.share;
  return `<div class="card" id="share"><h3>Share your progress</h3><p class="small">Makes a picture of your puppy, your road and your plate. Nothing else about you goes on it.</p>
    <label class="check"><input type="checkbox" id="share-only" ${H.withName ? "" : "checked"}> Use puppy’s name only</label>
    ${H.withName ? `<label for="share-me">Your first name</label><input type="text" id="share-me" maxlength="20" autocomplete="given-name" value="${esc(H.me || "")}">` : ""}
    <p class="small" id="share-line">“${esc(shareText(H.withName))}”</p>
    <button class="btn" data-act="share">Make the picture</button><div id="share-out" aria-live="polite"></div></div>`;
}
export const svgUrl = (svg, w, h) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.replace("<svg ", `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" `));
export function loadImg(src) { return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; }); }
export async function shareCanvas(withName) {
  const W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
  const disp = "'Bricolage Grotesque', 'Atkinson Hyperlegible', system-ui, sans-serif", body = "'Atkinson Hyperlegible', system-ui, sans-serif";
  try { await Promise.all([document.fonts.load("800 60px 'Bricolage Grotesque'"), document.fonts.load("700 30px 'Atkinson Hyperlegible'")]); } catch (e) { /* system fonts */ }
  g.fillStyle = "#F3F5F0"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#E2E9E0"; g.fillRect(0, 0, W, 520);
  /* the puppy */
  try { const im = await loadImg(svgUrl(dogBody(pupDog(), certReady() ? "sit" : "stand"), 560, 392)); g.drawImage(im, (W - 560) / 2 + 40, 112, 560, 392); } catch (e) { /* the card still works without the drawing */ }
  g.fillStyle = "#D9C7A8"; g.fillRect(0, 500, W, 20);
  /* the plate */
  const plate = (x, y, s, k) => { const M = BRAND.mark; g.save(); g.translate(x, y); g.scale(s, s); g.translate(-3, -5); g.fillStyle = M.plate; g.strokeStyle = M.outline; g.lineWidth = 5; const p = new Path2D(M.paths.box); g.fill(p); g.stroke(p); g.fillStyle = k === "P" ? M.passed : M.learner; g.fill(new Path2D(k === "P" ? M.paths.passed : M.paths.learner)); g.restore(); };
  plate(70, 60, 2.2, certReady() ? "P" : "L"); g.fillStyle = "#17201B"; g.font = `700 44px ${disp}`; g.textBaseline = "middle"; g.fillText("Trial Run", 220, 126);
  /* the line */
  const words = shareText(withName).split(" "), lines = []; let ln = ""; g.font = `800 76px ${disp}`;
  words.forEach((w) => { const t = ln ? ln + " " + w : w; if (g.measureText(t).width > W - 160 && ln) { lines.push(ln); ln = w; } else ln = t; }); lines.push(ln);
  g.textBaseline = "alphabetic"; lines.slice(0, 4).forEach((l, i) => g.fillText(l, 80, 640 + i * 86));
  /* the road: ten stops */
  const y0 = 640 + Math.min(lines.length, 4) * 86 + 70, done = stopsDone();
  g.lineCap = "round"; g.lineWidth = 26; g.strokeStyle = "#D5DDD2"; g.beginPath(); g.moveTo(110, y0); g.lineTo(W - 250, y0); g.stroke();
  if (done) { g.strokeStyle = "#2F6B4F"; g.beginPath(); g.moveTo(110, y0); g.lineTo(110 + (done - 1) * ((W - 360) / 9), y0); g.stroke(); }
  for (let i = 0; i < 10; i++) { const x = 110 + i * ((W - 360) / 9); g.beginPath(); g.arc(x, y0, 20, 0, Math.PI * 2); g.fillStyle = i < done ? "#2F6B4F" : "#FFFFFF"; g.fill(); g.lineWidth = 5; g.strokeStyle = i < done ? "#2F6B4F" : "#17201B"; g.stroke(); }
  plate(W - 210, y0 - 75, 2.3, certReady() ? "P" : "L");
  g.font = `400 34px ${body}`; g.fillStyle = "#4A564F"; g.fillText(done + " of 10 stops on the road to a P-plate · " + ageText(pupWeeks()), 80, y0 + 110);
  g.font = `700 34px ${body}`; g.fillStyle = "#17201B"; g.fillText("Learn to own a dog before you get one.", 80, H - 120);
  g.font = `400 30px ${body}`; g.fillStyle = "#4A564F"; g.fillText(HOSTED.replace(/^https:\/\//, "").replace(/\/$/, ""), 80, H - 70);
  return c;
}
export async function makeShare() {
  const out = $("#share-out"); if (!out) return;
  out.innerHTML = `<p class="small">Making the picture…</p>`;
  const withName = !!S.share.withName && !!(S.share.me || "").trim(), c = await shareCanvas(withName);
  let blob = null; try { blob = await new Promise((r) => c.toBlob(r, "image/png")); } catch (e) { blob = null; }
  const url = blob ? URL.createObjectURL(blob) : c.toDataURL("image/png");
  const file = blob && typeof File === "function" ? new File([blob], "trial-run-progress.png", { type: "image/png" }) : null;
  const canFiles = !!(file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] }));
  out.innerHTML = `<img class="share-img" id="share-img" src="${url}" alt="${esc(shareText(withName))} A picture of the puppy, the road and the plate.">
    ${canFiles ? `<button class="btn" id="share-go">Share</button>` : `<a class="btn" id="share-dl" href="${url}" download="trial-run-progress.png">Download the picture</a><button class="btn ghost" id="share-copy">Copy the link to the site</button>`}<p class="small" id="share-st"></p>`;
  const st = (m) => { const n = $("#share-st"); if (n) n.textContent = m; };
  const go = $("#share-go");
  if (go) go.addEventListener("click", async () => {
    try { await navigator.share({ files: [file], text: shareText(withName), url: HOSTED }); st("Shared."); track("share_card", { method: "share", stops: stopsDone(), name: withName }); }
    catch (e) { st(e && e.name === "AbortError" ? "Not shared." : "Sharing did not work here. Press and hold the picture to save it."); }
  });
  const dl = $("#share-dl"); if (dl) dl.addEventListener("click", () => track("share_card", { method: "download", stops: stopsDone(), name: withName }));
  const cp = $("#share-copy"); if (cp) cp.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(HOSTED); st("Link copied: " + HOSTED); } catch (e) { st("Copy this link: " + HOSTED); }
    track("share_card", { method: "link", stops: stopsDone(), name: withName });
  });
}
registerAction("share", (d, b, e) => {
  return makeShare();
});
onInput("#share-me", (el) => { S.share.me = el.value.slice(0, 20); save(); const n = $("#share-line"); if (n) n.textContent = "“" + shareText(true) + "”"; });
onChange("#share-only", (tg) => { S.share.withName = !tg.checked; if (S.share.withName && !S.share.me) S.share.me = (S.name || "").trim().split(/\s+/)[0] || ""; save(); render(); const f = $(S.share.withName ? "#share-me" : "#share-only"); if (f) f.focus(); });
