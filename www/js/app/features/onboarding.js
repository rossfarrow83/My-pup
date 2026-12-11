/* First run: name, look, first wee. */
import { onContent } from "../core/content.js";
import { onAfterRender, onBeforeRender, onBoot, registerAction, registerRoadItem, registerView } from "../core/registry.js";
import { go, render } from "../core/router.js";
import { S, addXp, save } from "../core/state.js";
import { $, RM, esc, focusView, fx, toast } from "../core/ui.js";
import { track } from "../core/util.js";
import { cloudOn } from "./account.js";
import { BREEDS } from "./match.js";
import { dogBody } from "./puppy/drawing.js";
import { LOOKS, Pname, pname, pupDog } from "./puppy/growth.js";
import { ICONS } from "./puppy/room.js";

export const PUP_NAMES = [];
onContent("puppy", (c) => { PUP_NAMES.push(...c.names); });
export function celebrate(host) {
  try { if (navigator.vibrate) navigator.vibrate([30, 40, 70]); } catch (e) { /* no vibration */ }
  fx("good"); /* fx() is silent unless sound is on */
  if (RM() || !host) return;
  const b = document.createElement("div"); b.className = "burst"; b.setAttribute("aria-hidden", "true");
  const cols = ["#C8202F", "#2F6B4F", "#F2C230", "#17201B"];
  for (let i = 0; i < 18; i++) {
    const n = document.createElement("i"), a = (i / 18) * Math.PI * 2, r = 60 + Math.random() * 50;
    n.style.setProperty("--x", Math.round(Math.cos(a) * r) + "px"); n.style.setProperty("--y", Math.round(Math.sin(a) * r - 20) + "px");
    n.style.background = cols[i % 4]; if (i % 3 === 0) n.className = "paw"; b.appendChild(n);
  }
  /* centred on the puppy when there is one */
  const dog = host.querySelector(".dog");
  if (dog) { const h = host.getBoundingClientRect(), d = dog.getBoundingClientRect(); b.style.left = Math.round(d.left - h.left + d.width / 2) + "px"; b.style.top = Math.round(d.top - h.top + d.height / 3) + "px"; }
  host.appendChild(b); setTimeout(() => b.remove(), 1300);
}

/* ---------- First run: name, look, first wee ---------- */
export let obTimer = null, obSuppress = false;
export function vIntro() {
  const O = S.onboard, pd = pupDog(), skip = `<button class="btn ghost" data-act="obskip">Skip the intro</button>`;
  if (O.step === "look") return `<div class="intro-wrap"><p class="small">Step 2 of 3</p><h1>Pick a look</h1><p class="lede">Tap the puppy you would like to look after${S.pup.name ? ", " + esc(S.pup.name) : ""}.</p>
    <div class="looks" role="group" aria-label="Puppy looks">${LOOKS.map((lk, i) => `<button class="look" data-look="${i}" aria-pressed="${S.pup.look === i}">${dogBody(Object.assign({}, BREEDS[0], lk, { label: lk.name }), "sit")}<span>${esc(lk.name)}</span></button>`).join("")}</div>${skip}</div>`;
  if (O.step === "room" || O.step === "yay") {
    const yay = O.step === "yay";
    return `<div class="intro-wrap"><p class="small">Step 3 of 3</p><h1>${esc(Pname())} is home</h1><p class="lede">Eight weeks old, and everything is new.</p>
      <div class="scene ob" id="ob-scene"><span class="fix" style="left:3%">${ICONS.nap}Bed</span><span class="fix" style="left:25%">${ICONS.feed}Bowl</span>
        <button class="door ${yay ? "" : O.cue ? "hot" : ""}" id="ob-door" data-act="obdoor" aria-label="Garden door: take ${esc(pname())} out for a wee">${ICONS.toilet}Garden door</button>
        <button class="dog ${yay ? "wag" : O.cue ? "need" : "pop"}" id="ob-dog" data-act="obdog" style="left:${yay ? 60 : 42}%;width:110px" aria-label="${esc(Pname())}${yay ? ", happy" : ". Drag to the garden door"}">${O.cue && !yay ? `<span class="bubble">Wee!</span>` : ""}${dogBody(pd, yay ? "happy" : O.cue ? "sniff" : "sit")}</button></div>
      ${yay ? `<div class="card" id="ob-yay-card"><h2 id="ob-yay" tabindex="-1">Nice. That’s the first thing every new owner learns.</h2><p>Puppies need the toilet after waking, after eating, after play, and about every hour in between.</p>${O.xpNow ? `<p><span class="xpchip">+10 points</span></p>` : ""}
        <button class="btn" data-act="obsave">Save your puppy</button><button class="btn ghost" data-act="obdone">Not now</button></div>`
      : `<div class="coach" id="ob-coach" role="status" aria-live="polite" ${O.cue ? "" : "hidden"}>${O.cue ? coachText() : ""}</div>${skip}`}</div>`;
  }
  return `<div class="intro-wrap"><p class="small">Step 1 of 3</p><h1>Name your puppy</h1><p class="lede">You will look after it from eight weeks old, all the way to your P-plate. No sign-up, nothing to read first.</p>
    <div class="stack" style="gap:6px"><label for="ob-name">Puppy’s name</label><input type="text" id="ob-name" value="${esc(S.pup.name || O.sug)}" maxlength="20" autocomplete="off" autocapitalize="words"></div>
    <button class="btn" data-act="obname">Next</button><button class="btn ghost" data-act="obnameskip">No name for now</button>${skip}</div>`;
}
export const coachText = () => `${esc(Pname())} needs a wee. Drag the puppy to the garden door.<p class="small">Or tap the door.</p>`;
export function introCue() {
  const O = S.onboard; if (S.view !== "intro" || O.step !== "room" || O.cue) return;
  O.cue = true;
  const dog = $("#ob-dog"), door = $("#ob-door"), c = $("#ob-coach");
  if (dog) { dog.classList.remove("pop"); dog.classList.add("need"); dog.innerHTML = `<span class="bubble">Wee!</span>` + dogBody(pupDog(), "sniff"); }
  if (door) door.classList.add("hot");
  if (c) { c.hidden = false; c.innerHTML = coachText(); }
  fx("event");
}
export function introWire() {
  const O = S.onboard;
  if (!O.t0) { O.t0 = Date.now(); if (!O.replay) track("onboarding_start"); save(); }
  if (O.step === "name") { const n = $("#ob-name"); if (n && !O.sug && !S.pup.name) { O.sug = PUP_NAMES[Math.floor(Math.random() * PUP_NAMES.length)]; n.value = O.sug; } }
  if (O.step === "yay") { const sc = $("#ob-scene"); if (O.burst) { O.burst = false; celebrate(sc); } const h = $("#ob-yay"); if (h) h.focus({ preventScroll: false }); return; }
  if (O.step !== "room") return;
  clearTimeout(obTimer); if (!O.cue) obTimer = setTimeout(introCue, 3000);
  const sc = $("#ob-scene"), dog = $("#ob-dog"), door = $("#ob-door"); if (!sc || !dog || dog.dataset.wired) return; dog.dataset.wired = "1";
  dog.addEventListener("pointerdown", (e) => {
    const r = sc.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY; let moved = false;
    try { dog.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    const over = () => { const a = dog.getBoundingClientRect(), b = door.getBoundingClientRect(); return a.right > b.left + 6 && a.left < b.right - 6 && a.bottom > b.top + 6 && a.top < b.bottom - 6; };
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      moved = true; dog.classList.add("drag");
      dog.style.left = Math.max(8, Math.min(92, ((ev.clientX - r.left) / r.width) * 100)) + "%";
      dog.style.bottom = Math.max(8, Math.min(r.height - 70, r.bottom - ev.clientY - 30)) + "px";
      door.classList.toggle("hot", over() || O.cue);
    };
    const up = () => {
      dog.removeEventListener("pointermove", move); dog.removeEventListener("pointerup", up); dog.removeEventListener("pointercancel", up);
      dog.classList.remove("drag"); if (!moved) return;
      obSuppress = true; setTimeout(() => { obSuppress = false; }, 0);
      if (over()) weeDone(); else { dog.style.left = "42%"; dog.style.bottom = ""; }
    };
    dog.addEventListener("pointermove", move); dog.addEventListener("pointerup", up); dog.addEventListener("pointercancel", up);
  });
}
export function weeDone() {
  const O = S.onboard; if (O.step !== "room") return;
  clearTimeout(obTimer);
  if (!O.first && O.t0) { O.first = Date.now(); track("onboarding_first_action", { seconds: Math.round((O.first - O.t0) / 1000) }); }
  O.xpNow = !O.wee; if (!O.wee) { O.wee = true; addXp(10); }
  O.step = "yay"; O.cue = false; O.burst = true; save(); render();
}
export function finishIntro(wantsSave) {
  const O = S.onboard, replay = O.replay;
  O.done = true; O.step = "done"; O.replay = false; O.cue = false;
  track("onboarding_done", { replay: !!replay, saved: !!wantsSave });
  if (wantsSave && cloudOn() && !TRCloud.user()) { go("me"); const n = $("#acct-email"); if (n) n.focus(); return; }
  go("road");
  if (wantsSave) toast(cloudOn() ? "Saved. You are signed in." : "Saved on this phone. Next: choose your dog.");
}
registerAction("obname", (d, b, e) => {
  { const n = $("#ob-name"); S.pup.name = ((n && n.value) || "").trim().slice(0, 20); S.onboard.step = "look"; save(); render(); return focusView(); }
});
registerAction("obnameskip", (d, b, e) => {
  S.pup.name = ""; S.onboard.step = "look"; save(); render(); return focusView();
});
registerAction("obskip", (d, b, e) => {
  S.onboard.done = true; S.onboard.step = "done"; S.onboard.replay = false; track("onboarding_done", { skipped: true }); return go("road");
});
registerAction("obdoor", (d, b, e) => {
  return weeDone();
});
registerAction("obdog", (d, b, e) => {
  if (obSuppress) return; { const c = $("#ob-coach"); if (c) { c.hidden = false; c.innerHTML = `Drag ${esc(pname())} to the garden door.<p class="small">Or tap the door.</p>`; } } return;
});
registerAction("obsave", (d, b, e) => {
  return finishIntro(true);
});
registerAction("obdone", (d, b, e) => {
  return finishIntro(false);
});
registerAction("intro", (d, b, e) => {
  Object.assign(S.onboard, { step: "name", replay: S.onboard.done, done: false, cue: false, sug: S.onboard.sug || "" }); return go("intro");
});
registerView("intro", vIntro);
onBeforeRender(() => { if (S.view !== "intro") clearTimeout(obTimer); }, 10);
onAfterRender(() => { if (S.view === "intro") introWire(); }, 55);
/* Enter in the name field presses "Next". */
onBoot(() => document.addEventListener("keydown", (e) => {
  if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.key === "Enter" && e.target.id === "ob-name") { e.preventDefault(); const b = $('[data-act="obname"]'); if (b) b.click(); }
}));

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("wee", { done: () => !!S.onboard.wee || S.best.toilets > 0 || (S.trial.st && S.trial.st.toilets > 0), attrs: 'data-act="intro"' });
