/* The first run, second version (onboarding2 flag, on as shipped since December 2026; docs/onboarding2.md). main.js loads this with
   later(...) before the first screen, only with the flag on, so with it off nothing here is fetched and the first run
   is exactly as before (features/onboarding.js).

   With the flag on, the first run is three short steps with a visible "Step n of 3 · under a minute":
     1. Meet ("hello"): the puppy (kitten, adult dog) is on screen at once and reacts to a tap or a stroke (a happy pose,
        a wag, hearts; its sound and a buzz only when the person has them on). The name (suggested) and the look are
        on the same screen, already filled in, so "Next" is the only decision needed.
     2. About you ("you"): who is getting ready (me / my household) and what they are most unsure about. Both
        optional; they only change what the Road suggests first (home.js), and can be changed in Me.
     3. First job: the first toilet trip, features/onboarding.js's own room and "Nice." card, unchanged.
   Every step can be skipped ("Skip the intro"). The person's progress keeps the answers in S.ob2 (codes only).
   The steps are measured with the existing events (features/analytics/catalogue.js), so no new event is needed:
   onboarding_start, onboarding_first_action and onboarding_done as before, and lifecycle_message with step
   "ob2_hello" / "ob2_you" / "ob2_room" and action "shown", "pet", "next" or "skip" (codes only, never the name). */
import { addStrings } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, onBeforeRender, onBoot, registerAction, registerClick, registerView, soundCue, wrapView } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, RM, esc, focusView, toast } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { catMode } from "../cats/species.js";
import { BREEDS } from "../match.js";
import { PUP_NAMES } from "../onboarding.js";
import { dogBody } from "../puppy/drawing.js";
import { LOOKS, pupDog } from "../puppy/growth.js";

addStrings("onboarding2");

/* ---------- Saved answers and one-time marks (S.ob2) ---------- */
export const WORRIES = ["toilet", "nights", "choosing", "time", "health", "training"];
export function ob2() {
  if (!S.ob2 || typeof S.ob2 !== "object" || Array.isArray(S.ob2)) S.ob2 = {};
  const o = S.ob2;
  if (!["", "me", "house"].includes(o.who)) o.who = "";
  if (!["", "none"].concat(WORRIES).includes(o.worry)) o.worry = "";
  for (const k of ["tips", "tabs", "cel"]) if (!o[k] || typeof o[k] !== "object" || Array.isArray(o[k])) o[k] = {};
  return o;
}
/* The course this page runs as: the puppy, the adult rescue dog (rescue flag) or the kitten (cats flag). */
export const course = () => (catMode ? "cat" : S.track === "rescue" ? "rescue" : "puppy");
export const worryLabel = (w) => (w === "none" ? t("onboarding2.worry.none") : t("onboarding2.worry." + course() + "_" + w));
/* Analytics: the existing lifecycle_message event, step and action codes only. */
export const step = (s, action) => track("lifecycle_message", { step: "ob2_" + s, action });

/* ---------- The progress line: three named steps ---------- */
const STEPS = ["meet", "you", "first"];
export function progHtml(n) {
  const li = (k, i) => {
    const label = t("onboarding2.prog." + k), st = i < n - 1 ? "done" : i === n - 1 ? "cur" : "todo";
    const sr = st === "done" ? t("onboarding2.prog.done_step", { label }) : st === "cur" ? t("onboarding2.prog.this_step", { label }) : label;
    return `<li class="ob2-s ${st}"${st === "cur" ? ' aria-current="step"' : ""}><span class="ob2-bar" aria-hidden="true"></span><span aria-hidden="true">${esc(label)}</span><span class="sr-only">${esc(sr)}</span></li>`;
  };
  return `<div class="ob2-prog"><p class="small ob2-count" id="ob2-count">${t("onboarding2.prog.step", { n })}</p><ol class="ob2-steps" aria-label="${t("onboarding2.prog.label")}">${STEPS.map(li).join("")}</ol></div>`;
}

/* ---------- Step 1: meet ---------- */
const lookOk = () => Number.isInteger(S.pup.look) && S.pup.look >= 0 && S.pup.look < LOOKS.length;
const nameNow = () => { const n = $("#ob2-name"); return ((n ? n.value : S.pup.name) || "").trim().slice(0, 20); };
const petLabel = (nm) => (nm ? t("onboarding2.hello.pet", { name: esc(nm) }) : t("onboarding2.hello.pet_unnamed"));
const lookPic = (lk, i) => dogBody(Object.assign({}, BREEDS[0], lk, { label: lk.name }), "sit");
function vHello() {
  const O = S.onboard, nm = S.pup.name || O.sug || "", lk = LOOKS[S.pup.look];
  const looks = LOOKS.map((l, i) => `<button type="button" class="ob2-look" data-ob2look="${i}" aria-pressed="${S.pup.look === i}" aria-label="${esc(l.name)}">${lookPic(l, i)}</button>`).join("");
  return `<div class="intro-wrap ob2">${progHtml(1)}
    <h1>${t("onboarding2.hello.title")}</h1><p class="lede">${t("onboarding2.hello.lede")}</p>
    <div class="scene ob2-hello" id="ob2-scene"><button type="button" class="dog ob2-pup" id="ob2-pup" aria-label="${petLabel(nm)}" aria-describedby="ob2-say">${dogBody(pupDog(), "sit")}</button><span class="ob2-hearts" id="ob2-hearts" aria-hidden="true"></span></div>
    <p class="ob2-say" id="ob2-say" role="status" aria-live="polite"></p>
    <div class="stack ob2-field"><label for="ob2-name">${t("onboarding2.hello.name")}</label>
      <div class="row ob2-namerow"><input type="text" id="ob2-name" value="${esc(nm)}" maxlength="20" autocomplete="off" autocapitalize="words" aria-describedby="ob2-name-hint"><button type="button" class="btn ghost" data-act="ob2another">${t("onboarding2.hello.another")}</button></div>
      <p class="small" id="ob2-name-hint">${t("onboarding2.hello.name_hint")}</p></div>
    <div class="stack ob2-field"><p class="ob2-label" id="ob2-look-h">${t("onboarding2.hello.look")}: <span id="ob2-look-name">${lk ? esc(lk.name) : ""}</span></p>
      <div class="ob2-looks" role="group" aria-labelledby="ob2-look-h">${looks}</div></div>
    <button class="btn" data-act="ob2next">${t("onboarding2.hello.next")}</button>
    <button class="btn ghost" data-act="obskip">${t("onboarding2.skip")}</button></div>`;
}

/* The puppy's answer to a tap or a stroke: a happy pose and a wag, hearts (not with reduced motion), a line saying what
   it did (role=status), its sound and a gentle buzz only if the person has them on (the sound module decides). */
let petN = 0, petT = 0;
export function pet(how) {
  const b = $("#ob2-pup"); if (!b) return;
  const nm = nameNow() || t("onboarding2.hello.your_puppy");
  petN++;
  const line = t("onboarding2.react." + (catMode ? "cat" : "dog") + (((petN - 1) % 3) + 1), { name: esc(nm) });
  b.innerHTML = dogBody(pupDog(), "happy"); b.classList.remove("wag"); void b.offsetWidth; b.classList.add("wag");
  const say = $("#ob2-say"); if (say) say.innerHTML = line;   /* the wording, with the name escaped */
  if (!RM()) hearts();
  soundCue("moment", catMode ? "purr" : "yip");
  soundCue("vibrate", "good");
  clearTimeout(petT);
  petT = setTimeout(() => { const d = $("#ob2-pup"); if (d) { d.classList.remove("wag"); d.innerHTML = dogBody(pupDog(), "sit"); } }, 1600);
  const o = ob2();
  if (!o.petted) { o.petted = Date.now(); save(); step("hello", "pet"); }
  return how;
}
function hearts() {
  const h = $("#ob2-hearts"); if (!h) return;
  h.innerHTML = "";
  for (let i = 0; i < 5; i++) { const n = document.createElement("i"); n.style.setProperty("--dx", (i - 2) * 18 + "px"); n.style.animationDelay = i * 70 + "ms"; h.appendChild(n); }
  setTimeout(() => { if (h) h.innerHTML = ""; }, 1300);
}
/* A stroke: the pointer drawn across the puppy (at least 24 px). A tap is the button's own click. */
let stroked = false;
function wireHello() {
  const b = $("#ob2-pup"); if (!b || b.dataset.wired) return; b.dataset.wired = "1";
  b.addEventListener("pointerdown", (e) => {
    const x0 = e.clientX, y0 = e.clientY; let done = false;
    const move = (ev) => { if (!done && Math.hypot(ev.clientX - x0, ev.clientY - y0) >= 24) { done = true; stroked = true; pet("stroke"); } };
    const up = () => { b.removeEventListener("pointermove", move); b.removeEventListener("pointerup", up); b.removeEventListener("pointercancel", up); if (done) setTimeout(() => { stroked = false; }, 0); };
    b.addEventListener("pointermove", move); b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up);
  });
  const n = $("#ob2-name");
  if (n) n.addEventListener("input", () => { const v = nameNow(); b.setAttribute("aria-label", petLabel(v)); });
}
registerClick((d, b) => b && b.id === "ob2-pup", () => { if (!stroked) pet("tap"); }, 5);
registerClick((d) => d.ob2look != null, (d) => {
  const i = +d.ob2look; if (!(i >= 0 && i < LOOKS.length)) return;
  S.pup.look = i; S.pup.name = nameNow(); save();
  for (const x of document.querySelectorAll("[data-ob2look]")) x.setAttribute("aria-pressed", String(+x.dataset.ob2look === i));
  const ln = $("#ob2-look-name"); if (ln) ln.textContent = LOOKS[i].name;
  pet("look");
}, 5);
registerAction("ob2another", () => {
  const n = $("#ob2-name"); if (!n || !PUP_NAMES.length) return;
  let v = n.value; for (let k = 0; k < 6 && v === n.value; k++) v = PUP_NAMES[Math.floor(Math.random() * PUP_NAMES.length)];
  n.value = v; S.onboard.sug = v; const b = $("#ob2-pup"); if (b) b.setAttribute("aria-label", petLabel(v));
});
registerAction("ob2next", () => {
  if (S.onboard.step === "hello") { S.pup.name = nameNow(); if (!lookOk()) S.pup.look = 0; S.onboard.step = "you"; step("hello", "next"); }
  else if (S.onboard.step === "you") { S.onboard.step = "room"; S.onboard.cue = false; step("you", "next"); }
  save(); render(); focusView();
});
registerAction("ob2youskip", () => { S.onboard.step = "room"; S.onboard.cue = false; step("you", "skip"); save(); render(); focusView(); });
/* "Skip the intro" is features/onboarding.js's own obskip (done, onboarding_done {skipped}, the Road), so anything
   that skips the first run by it works with the flag on too; this only notes which step was skipped first, and keeps
   the name in the box. */
document.addEventListener("click", (e) => {
  const b = e.target && e.target.closest && e.target.closest('[data-act="obskip"]');
  if (!b || !S.onboard || S.onboard.done) return;
  const at = S.onboard.step === "you" ? "you" : S.onboard.step === "hello" ? "hello" : S.onboard.step === "yay" ? "yay" : "room";
  if (at === "hello") S.pup.name = nameNow();
  step(at, "skip");
}, true);

/* ---------- Step 2: about you (also the "Change your answers" screen from Me) ---------- */
export function youHtml(standalone) {
  const o = ob2();
  const opt = (k, v, label) => `<button type="button" class="btn opt ${o[k] === v ? "sel" : ""}" data-ob2set="${k}:${v}" aria-pressed="${o[k] === v}">${esc(label)}</button>`;
  return `<fieldset class="ob2-group"><legend>${t("onboarding2.you.who")}</legend><div class="seg">${opt("who", "me", t("onboarding2.you.who_me"))}${opt("who", "house", t("onboarding2.you.who_house"))}</div></fieldset>
    <fieldset class="ob2-group"><legend>${t("onboarding2.you.worry")}</legend><div class="ob2-worries">${WORRIES.concat(["none"]).map((w) => opt("worry", w, worryLabel(w))).join("")}</div></fieldset>
    <p class="small">${t("onboarding2.you.privacy")}</p>
    ${standalone ? `<button class="btn" data-act="ob2yousave">${t("onboarding2.you.save")}</button><button class="btn ghost" data-go="me">${t("onboarding2.you.cancel")}</button>`
    : `<button class="btn" data-act="ob2next">${t("onboarding2.you.next")}</button><button class="btn ghost" data-act="ob2youskip">${t("onboarding2.you.skip")}</button>`}`;
}
function vYou() {
  return `<div class="intro-wrap ob2">${progHtml(2)}<h1>${t("onboarding2.you.title")}</h1><p class="lede">${t("onboarding2.you.lede")}</p>${youHtml(false)}
    <button class="btn ghost" data-act="obskip">${t("onboarding2.skip")}</button></div>`;
}
registerClick((d) => d.ob2set != null, (d, b) => {
  const [k, v] = String(d.ob2set).split(":"), o = ob2();
  if (k === "who" && ["me", "house"].includes(v)) o.who = o.who === v ? "" : v;
  else if (k === "worry" && (WORRIES.includes(v) || v === "none")) o.worry = o.worry === v ? "" : v;
  else return;
  save();
  /* in place, so focus stays on the button pressed */
  for (const x of document.querySelectorAll(`[data-ob2set^="${k}:"]`)) { const on = x.dataset.ob2set === k + ":" + o[k]; x.classList.toggle("sel", on); x.setAttribute("aria-pressed", String(on)); }
}, 5);
/* Me's "Change your answers": the same choices on their own screen */
let youBefore = null;
registerView("ob2you", () => `<h1 class="h2">${t("onboarding2.you.title")}</h1><div class="card ob2-youcard">${youHtml(true)}</div>`, { tab: "me" });
registerAction("ob2youchange", () => { const o = ob2(); youBefore = { who: o.who, worry: o.worry }; go("ob2you"); });
registerAction("ob2yousave", () => { youBefore = null; go("me"); toast(t("onboarding2.you.saved")); });
onBeforeRender(() => { if (S.view !== "ob2you" && youBefore) { const o = ob2(); o.who = youBefore.who; o.worry = youBefore.worry; youBefore = null; save(); } }, 4);

/* ---------- Step 3: the first job (features/onboarding.js's room), with the progress line ---------- */
const withProg = (html, n) => html.replace(/^(<div class="intro-wrap">)<p class="small">[^<]*<\/p>/, `<div class="intro-wrap ob2">${progHtml(n)}`);

/* ---------- Wiring ---------- */
/* New people start with Meet; a replay of the intro too. The steps after it are features/onboarding.js's. */
onBeforeRender(() => {
  if (S.view !== "intro" || S.onboard.done) return;
  if (S.onboard.step === "name" || S.onboard.step === "look") {
    S.onboard.step = "hello";
    if (!S.pup.name && !S.onboard.sug && PUP_NAMES.length) S.onboard.sug = PUP_NAMES[Math.floor(Math.random() * PUP_NAMES.length)];
    if (!lookOk() && LOOKS.length) S.pup.look = Math.floor(Math.random() * LOOKS.length);
  }
}, 6);
wrapView("intro", (orig) => () => {
  const st = S.onboard.step;
  if (st === "hello") return vHello();
  if (st === "you") return vYou();
  const html = orig();
  return st === "room" || st === "yay" ? withProg(html, 3) : html;
});
let shown = "";
onAfterRender(() => {
  if (S.view === "intro" && !S.onboard.done) {
    const st = S.onboard.step;
    if (st === "hello") {
      wireHello();
      /* features/onboarding.js starts the clock on its own steps; Meet comes first now */
      if (!S.onboard.t0) { S.onboard.t0 = Date.now(); if (!S.onboard.replay) track("onboarding_start"); save(); }
    }
    const k = st === "yay" ? "" : st === "hello" || st === "you" || st === "room" ? st : "";
    if (k && shown !== k) { shown = k; step(k, "shown"); }
  } else shown = "";
  /* the course choice (cats and rescue flags) comes first: say what follows it */
  if ((S.view === "species" || S.view === "track") && !S.onboard.done && !$("#ob2-then")) {
    const lede = document.querySelector("#view .intro-wrap .lede"); if (lede) lede.insertAdjacentHTML("afterend", `<p class="small ob2-then" id="ob2-then">${t("onboarding2.course_then")}</p>`);
  }
}, 56);
/* Enter in the name box is Next */
onBoot(() => {
  ob2();
  document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target && e.target.id === "ob2-name") { e.preventDefault(); const b = $('[data-act="ob2next"]'); if (b) b.click(); } });
});
