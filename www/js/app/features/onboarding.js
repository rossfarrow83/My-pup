/* First run: name, look, first wee. */
import { onContent } from "../core/content.js";
import { t } from "../core/i18n.js";
import { onAfterRender, onBeforeRender, onBoot, registerAction, registerRoadItem, registerView, showMeCard, soundCue, soundHtml } from "../core/registry.js";
import { go, render } from "../core/router.js";
import { S, addXp, save } from "../core/state.js";
import { $, RM, esc, focusView, fx, toast } from "../core/ui.js";
import { track } from "../core/util.js";
import { cloudOn } from "./account.js";
import { INTRO_POINT } from "./experiments/points.js";
import { BREEDS } from "./match.js";
import { ICONS, dogBody } from "./puppy/drawing.js";
import { LOOKS, Pname, pname, pupDog } from "./puppy/growth.js";
import { nextStep } from "./road.js";

export const PUP_NAMES = [];
onContent("puppy", (c) => { PUP_NAMES.push(...c.names); });
export function celebrate(host) {
  if (!soundCue("vibrate", "celebrate")) try { if (navigator.vibrate) navigator.vibrate([30, 40, 70]); } catch (e) { /* no vibration */ }
  fx("good"); /* fx() is silent unless sound is on */
  if (RM() || !host) return;
  const b = document.createElement("div"); b.className = "burst"; b.setAttribute("aria-hidden", "true");
  const cols = ["var(--red)", "var(--green)", "var(--sun)", "var(--ink)"];   /* the brand's colours (css/brand.css) */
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
/* Where the puppy waits in the first-run room (% of the room's width): clear of the Bowl label (16%, long in Welsh)
   on the left and of the garden door on the right, from 320 px wide up. */
const OB_DOG_AT = 46;
export function vIntro() {
  const O = S.onboard, pd = pupDog(), skip = `<button class="btn ghost" data-act="obskip">${t("onboarding.skip_the_intro")}</button>`;
  if (O.step === "look") return `<div class="intro-wrap"><p class="small">${t("onboarding.step_2_of_3")}</p><h1>${t("onboarding.pick_a_look")}</h1><p class="lede">${t("onboarding.tap_the_puppy_you_would", { v1: S.pup.name ? ", " + esc(S.pup.name) : "" })}</p>
    <div class="looks" role="group" aria-label="${t("onboarding.puppy_looks")}">${LOOKS.map((lk, i) => `<button class="look" data-look="${i}" aria-pressed="${S.pup.look === i}">${dogBody(Object.assign({}, BREEDS[0], lk, { label: lk.name }), "sit")}<span>${esc(lk.name)}</span></button>`).join("")}</div>${skip}</div>`;
  if (O.step === "room" || O.step === "yay") {
    const yay = O.step === "yay";
    return `<div class="intro-wrap"><p class="small">${t("onboarding.step_3_of_3")}</p><h1>${t("onboarding.is_home", { v1: esc(Pname()) })}</h1><p class="lede">${t("onboarding.eight_weeks_old_and_everything")}</p>
      <div class="scene ob" id="ob-scene"><span class="fix" style="left:3%">${t("onboarding.bed", { nap: ICONS.nap })}</span><span class="fix" style="left:16%">${t("onboarding.bowl", { feed: ICONS.feed })}</span>
        <button class="door ${yay ? "" : O.cue ? "hot" : ""}" id="ob-door" data-act="obdoor" aria-label="${t("onboarding.garden_door_take_out_for", { v1: esc(pname()) })}">${t("onboarding.garden_door", { toilet: ICONS.toilet })}</button>
        <button class="dog ${yay ? "wag" : O.cue ? "need" : "pop"}" id="ob-dog" data-act="obdog" style="left:${yay ? 60 : OB_DOG_AT}%" aria-label="${yay ? t("onboarding.dog_happy", { name: esc(Pname()) }) : t("onboarding.dog_drag_to_the_garden_door", { name: esc(Pname()) })}">${O.cue && !yay ? `<span class="bubble" aria-hidden="true" data-say="${t("onboarding.wee")}"></span>` : ""}${dogBody(pd, yay ? "happy" : O.cue ? "sniff" : "sit")}</button></div>
      ${yay ? `<div class="card" id="ob-yay-card"><h2 id="ob-yay" tabindex="-1">${t("onboarding.nice_thats_the_first_thing")}</h2><p>${t("onboarding.puppies_need_the_toilet_after")}</p>${O.xpNow ? `<p><span class="xpchip">${t("onboarding.10_points")}</span></p>` : ""}${soundHtml("onboard") /* "Turn on sounds?", once (soundEngine flag) */}
        <button class="btn" data-act="obsave">${t("onboarding.save_your_puppy")}</button><button class="btn ghost" data-act="obdone">${t("onboarding.not_now")}</button></div>`
      : `<div class="coach" id="ob-coach" role="status" aria-live="polite" ${O.cue ? "" : "hidden"}>${O.cue ? coachText() : ""}</div>${skip}`}</div>`;
  }
  const xv = INTRO_POINT.value();   /* "" (the control) unless an experiment says otherwise: features/experiments/points.js */
  return `<div class="intro-wrap"><p class="small">${t("onboarding.step_1_of_3")}</p><h1>${xv ? t("experiments." + xv + "_title") : t("onboarding.name_your_puppy")}</h1><p class="lede">${xv ? t("experiments." + xv + "_lede") : t("onboarding.you_will_look_after_it")}</p>
    <div class="stack" style="gap:6px"><label for="ob-name">${t("onboarding.puppys_name")}</label><input type="text" id="ob-name" value="${esc(S.pup.name || O.sug)}" maxlength="20" autocomplete="off" autocapitalize="words"></div>
    <button class="btn" data-act="obname">${t("onboarding.next")}</button><button class="btn ghost" data-act="obnameskip">${t("onboarding.no_name_for_now")}</button>${skip}</div>`;
}
export const coachText = () => `${t("onboarding.needs_a_wee_drag_the", { v1: esc(Pname()) })}<p class="small">${t("onboarding.or_tap_the_door")}</p>`;
export function introCue() {
  const O = S.onboard; if (S.view !== "intro" || O.step !== "room" || O.cue) return;
  O.cue = true;
  const dog = $("#ob-dog"), door = $("#ob-door"), c = $("#ob-coach");
  if (dog) { dog.classList.remove("pop"); dog.classList.add("need"); dog.innerHTML = `<span class="bubble" aria-hidden="true" data-say="${t("onboarding.wee")}"></span>` + dogBody(pupDog(), "sniff"); }
  if (door) door.classList.add("hot");
  if (c) { c.hidden = false; c.innerHTML = coachText(); }
  fx("event");
}
export function introWire() {
  const O = S.onboard;
  if (!O.t0) { O.t0 = Date.now(); if (!O.replay) track("onboarding_start"); save(); }
  if (O.step === "name") { const n = $("#ob-name"); if (n && !O.sug && !S.pup.name) { O.sug = PUP_NAMES[Math.floor(Math.random() * PUP_NAMES.length)]; n.value = O.sug; } }
  if (O.step === "yay") { const sc = $("#ob-scene"); if (O.burst) { O.burst = false; celebrate(sc); } const h = $("#ob-yay"); if (h) h.focus({ preventScroll: true });
    /* Bring the whole card into view, so "Save your puppy" is not left below the fold (phones, and 800 px tall laptops). */
    const c = $("#ob-yay-card"); if (c && c.scrollIntoView) c.scrollIntoView({ block: "nearest", behavior: RM() ? "auto" : "smooth" }); return; }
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
      if (over()) weeDone(); else { dog.style.left = OB_DOG_AT + "%"; dog.style.bottom = ""; }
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
  if (wantsSave && cloudOn() && !TRCloud.user()) { go("me"); showMeCard("acct"); const n = $("#acct-email"); if (n) n.focus(); return; }
  go("road");
  /* in the Road's own words for its Next step (docs/ux-ideas.md idea 6) */
  if (wantsSave) toast(cloudOn() ? t("onboarding.saved_you_are_signed_in") : t("onboarding.saved_next_step", { label: nextStep().label }));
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
  if (obSuppress) return; { const c = $("#ob-coach"); if (c) { c.hidden = false; c.innerHTML = `${t("onboarding.drag_to_the_garden_door_2", { v1: esc(pname()) })}<p class="small">${t("onboarding.or_tap_the_door")}</p>`; } } return;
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
