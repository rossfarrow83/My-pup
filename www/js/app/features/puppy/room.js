/* The puppy's room: the scene, the drag tray, the home room on the Puppy tab and its games list. */
import { onAfterRender, registerView } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { ICON_LOCK, esc } from "../../core/ui.js";
import { SNACKS } from "../games/food.js";
import { TR_REPS } from "../games/sit.js";
import { breed } from "../match.js";
import { absHour, act, isNapping, isNight } from "../trial/quick.js";
import { liveMood, vTrial } from "../trial/view.js";
import { ACC, accOn } from "./accessories.js";
import { bedSvg, dogBody } from "./drawing.js";
import { Pname, dogW, pupAgeChip, pupDog, pupWeeks } from "./growth.js";
import { TRICKS, trickNeed, trickOn } from "./tricks.js";

export const ICONS = {
  feed: `<svg viewBox="0 0 40 32"><path d="M4 14 H36 L32 28 H8 Z" fill="#C9772B"/><ellipse cx="20" cy="14" rx="16" ry="4" fill="#7A4A1E"/></svg>`,
  toilet: `<svg viewBox="0 0 40 32"><rect x="10" y="2" width="20" height="29" rx="2" fill="#8C6A4A"/><rect x="13" y="5" width="14" height="10" fill="#CFE3F2"/><circle cx="26" cy="20" r="1.8" fill="#F2C230"/></svg>`,
  play: `<svg viewBox="0 0 40 32"><circle cx="20" cy="16" r="12" fill="#D7E84B"/><path d="M9 11 Q20 18 31 11 M9 21 Q20 14 31 21" stroke="#fff" stroke-width="2" fill="none"/></svg>`,
  walk: `<svg viewBox="0 0 40 32"><path d="M6 26 Q14 4 26 12 T34 8" stroke="#C8202F" stroke-width="3.5" fill="none" stroke-linecap="round"/><circle cx="6" cy="26" r="4" fill="none" stroke="#C8202F" stroke-width="3"/></svg>`,
  train: `<svg viewBox="0 0 40 32"><rect x="10" y="12" width="20" height="8" rx="4" fill="#E8D3A8"/><circle cx="9" cy="12" r="4.5" fill="#E8D3A8"/><circle cx="9" cy="20" r="4.5" fill="#E8D3A8"/><circle cx="31" cy="12" r="4.5" fill="#E8D3A8"/><circle cx="31" cy="20" r="4.5" fill="#E8D3A8"/></svg>`,
  nap: `<svg viewBox="0 0 40 32"><ellipse cx="20" cy="22" rx="17" ry="8" fill="#6E8FB5"/><ellipse cx="20" cy="19" rx="11" ry="4.5" fill="#A9C1DB"/></svg>`
};
export const TRAY = [["feed", "Food bowl"], ["toilet", "Garden door"], ["play", "Ball"], ["walk", "Lead"], ["train", "Treat"], ["nap", "Blanket"]];
export let lastAct = null, dogX = 50;
export function dogPlace() {
  const t = S.trial, m = t.m, now = Date.now();
  if (lastAct && now < lastAct.until) return { feed: [27, "sit"], toilet: [84, "stand"], play: [52, "bow"], nap: [11, "lie"] }[lastAct.kind] || [dogX, "stand"];
  if (isNight(t) || isNapping(t)) return [11, "lie"];
  if (m.toilet < 30) return [84, "stand"];
  if (m.food < 30) return [27, "sit"];
  if (m.play < 30 || m.company < 30) return [45 + (t.hour % 3) * 8, "bow"];
  return [[40, 56, 66, 48][t.hour % 4], t.hour % 2 ? "sit" : "stand"];
}
export function sceneHtml() {
  const t = S.trial, b = breed(), [x, pose] = dogPlace(), mood = liveMood();
  const bubble = mood === "asleep" ? "z z" : t.m.toilet < 30 ? "Toilet!" : t.m.food < 30 ? "Hungry" : mood === "needy" ? "!" : "";
  const mess = t.mess && absHour(t) < t.mess.until ? `<span class="mess" style="left:${t.mess.kind === "puddle" ? 64 : 36}%">${t.mess.kind === "puddle" ? "Puddle" : "Chewed " + esc(t.mess.what)}</span>` : "";
  return `<span class="fix" style="left:3%">${ICONS.nap}Bed</span><span class="fix" style="left:21%">${ICONS.feed}Bowl</span><span class="fix" style="right:3%">${ICONS.toilet}Garden</span>${mess}
    <button class="dog ${pose === "bow" || mood === "happy" ? "wag" : ""} ${x < dogX ? "flip" : ""}" id="live-dog" data-do="pet" aria-label="Stroke the puppy" style="left:${x}%;width:${dogW()}px">${bubble ? `<span class="bubble">${bubble}</span>` : ""}${dogBody(pupDog(), pose)}</button>`;
}
export function trayHtml() { return `<div class="tray" id="tray">${TRAY.map(([k, l]) => `<button class="item" data-do="${k}" aria-label="${l}: ${{ feed: "feed", toilet: "toilet break", play: "play", walk: "go for a walk", train: "training", nap: "settle for a nap" }[k]}">${ICONS[k]}${l}</button>`).join("")}</div><p class="small">Drag an item onto the puppy, or tap it.</p>`; }
export let suppressClick = false;
export function trayDrag() {
  const tray = document.getElementById("tray"); if (!tray || tray.dataset.wired) return; tray.dataset.wired = "1";
  tray.addEventListener("pointerdown", (e) => {
    const it = e.target.closest(".item"); if (!it) return;
    const x0 = e.clientX, y0 = e.clientY; let ghost = null, moved = false;
    it.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return;
      if (!moved) { moved = true; ghost = it.cloneNode(true); ghost.className = "item ghost-item"; document.body.appendChild(ghost); }
      ghost.style.left = ev.clientX + "px"; ghost.style.top = ev.clientY + "px";
      const sc = document.getElementById("scene"); if (sc) { const r = sc.getBoundingClientRect(); sc.classList.toggle("drop", ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom); }
    };
    const up = (ev) => {
      it.removeEventListener("pointermove", move); it.removeEventListener("pointerup", up); it.removeEventListener("pointercancel", up);
      if (ghost) ghost.remove();
      const sc = document.getElementById("scene"); if (sc) sc.classList.remove("drop");
      if (!moved) return;
      suppressClick = true; setTimeout(() => { suppressClick = false; }, 0);
      if (ev.type === "pointerup" && sc) { const r = sc.getBoundingClientRect(); if (ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom) act(it.dataset.do); }
    };
    it.addEventListener("pointermove", move); it.addEventListener("pointerup", up); it.addEventListener("pointercancel", up);
  });
}
/* Younger puppies have zoomies; older ones stand, then sit calmly. */
export function homeDogCls() { const w = pupWeeks(); return w < 11 ? "wag zoomies" : w < 14 ? "wag zoomy-once" : ""; }
export function homePose() { const w = pupWeeks(); return w < 11 ? "bow" : w < 14 ? "stand" : "sit"; }
export function homeTapVerb() { return TRICKS.some(trickOn) ? "show a trick" : "say hello"; }
export function homeRoomBelow() {
  const on = TRICKS.filter(trickOn);
  return `<p class="small" id="trick-status" role="status" aria-live="polite">${on.length ? "Tap " + esc(Pname()) + " to see a trick, or pick one." : "Tricks unlock as your skills grow. Start with bronze in Play and training."}</p>
    <div class="tricks" role="group" aria-label="Tricks">${TRICKS.map((tk) => trickOn(tk) ? `<button class="btn ghost" data-trick="${tk.id}">${esc(tk.t)}</button>` : `<button class="btn ghost" disabled aria-label="${esc(tk.t)}: locked until ${esc(trickNeed(tk))}">${ICON_LOCK}${esc(tk.t)}</button>`).join("")}</div>
    <p class="small">${TRICKS.filter((tk) => !trickOn(tk)).map((tk) => esc(tk.t) + ": " + esc(trickNeed(tk))).join(" · ")}</p>`;
}

/* ---------- Puppy tab: the home room and games around the trial ---------- */
export function homeRoomHtml() {
  const pd = pupDog();
  return `<div class="card"><div class="row"><h3 class="grow">${esc(Pname())}</h3>${pupAgeChip()}</div>
    <div class="scene" id="home-scene"><span class="fix" style="left:3%">${S.pup.bed && accOn(ACC[4]) ? bedSvg() : ICONS.nap}Bed</span><span class="fix" style="left:24%">${ICONS.feed}Bowl</span><span class="fix" style="right:3%">${ICONS.toilet}Garden</span>
      <button class="dog ${homeDogCls()}" id="home-dog" data-act="homepet" style="left:52%;width:${dogW()}px" aria-label="${esc(Pname())}. Tap to ${homeTapVerb()}">${dogBody(pd, homePose())}</button></div>${homeRoomBelow()}</div>`;
}
export function gamesHtml() {
  const row = (t, d, attrs, chip) => `<li><span class="grow"><b>${t}</b><span class="small" style="display:block">${d}</span></span>${chip ? `<span class="chip good">${chip}</span>` : ""}<button class="btn ghost" ${attrs}>Play</button></li>`;
  return `<div class="card"><h3>Games</h3><ul class="items">
    ${row("Catch the sit", "Say “Yes!” the moment the puppy sits.", 'data-act="gamesit"', S.best.sit >= 0 ? "Best " + S.best.sit + " of " + TR_REPS : "")}
    ${row("A short walk", "Six moments on a walk. Make the right call.", 'data-act="gamewalk"', S.best.walk >= 0 ? "Best " + S.best.walk + " of 6" : "")}
    ${row("Safe to eat?", "Sort ten foods by tapping or swiping.", 'data-lesson="snack"', S.snack.done ? "Best " + S.snack.best + " of " + SNACKS.length : "")}
    ${row("Spot the dodgy advert", "Find the warning signs in a puppy advert.", 'data-lesson="ad"', S.ad.done ? "Done" : "")}</ul>
    <p class="small">During a trial, drag the treat or the lead onto the puppy to play the first two.</p></div>`;
}
export function vPuppy() {
  const t = S.trial;
  if (t.tr || t.walk || t.status === "running") return vTrial();
  if (t.status === "done") return homeRoomHtml() + vTrial() + gamesHtml();
  return homeRoomHtml() + vTrial() + gamesHtml();
}
export function homeWire() {}
registerView("trial", vPuppy, { tab: "trial" });
onAfterRender(() => { if (S.view === "trial") trayDrag(); }, 50);
onAfterRender(() => { if (S.view === "trial") homeWire(); }, 56);
/* Other modules cannot assign to an imported binding, so they call these. */
export function setLastAct(v) { lastAct = v; }
export function setDogX(v) { dogX = v; }
