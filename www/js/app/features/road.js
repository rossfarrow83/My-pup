/* The road to your P-plate: ten stops built from things that exist elsewhere in the app, and the Next step button. */
import { flipHtml } from "../core/mark.js";
import { onAfterRender, onBoot, registerClick, registerView } from "../core/registry.js";
import { go } from "../core/router.js";
import { S, save } from "../core/state.js";
import { $, ICON_TICK, RM, esc } from "../core/ui.js";
import { certReady } from "./certificate.js";
import { dailyHtml } from "./daily.js";
import { MODULES } from "./learn/lessons.js";
import { reviewCardHtml } from "./learn/review.js";
import { localRoadCard } from "./local.js";
import { placeHtml } from "./places.js";
import { dogBody } from "./puppy/drawing.js";
import { Pname, ageText, pupDog, pupWeeks } from "./puppy/growth.js";
import { skillSumHtml } from "./skills.js";
import { liveHomeHtml } from "./trial/live-view.js";

/* Ten stops. Each item is something that already exists in the app; a stop is done when all its items are. */
export const STOPS = [
  { id: 1, t: "Choose your dog", d: "Seven questions about your life, then a shortlist of breeds whose needs you can meet. Two short lessons on timing and choosing well.", items: ["match", "l1", "l2"] },
  { id: 2, t: "Bringing them home", d: "Where to get a puppy safely and legally, and the warning signs in an advert.", items: ["l3", "ad"] },
  { id: 3, t: "Feeding and toilet", d: "What a puppy can and cannot eat, and the first toilet trip.", items: ["wee", "l6", "snack"] },
  { id: 4, t: "Sleep and the first night", d: "The first nights, toilet training and teaching a puppy that being alone is safe.", items: ["l5"] },
  { id: 5, t: "Play, training and walks", d: "How puppies learn, what a day needs, and two games: catch the sit and a short walk.", items: ["l8", "l10", "sit", "walk"] },
  { id: 6, t: "Health and safety", d: "Vets and vaccines, reading your dog, when to phone the vet, and the long view.", items: ["l7", "l9", "l11", "l12"] },
  { id: 7, t: "The law where you live", d: "Your legal duties as an owner, and the rules for where you live.", items: ["place", "l4"] },
  { id: 8, t: "The trial", d: "Look after a simulated puppy: three fast days, or a live trial on the real clock.", items: ["trial"] },
  { id: 9, t: "The test", d: "Three parts, modelled on the driving theory test: theory questions, spot the hazards, and reading your dog.", items: ["mc", "hz", "rd"] },
  { id: 10, t: "Your P-plate", d: "Your prepared buyer record, to show a breeder or rescue.", items: ["cert"] }
];
export const ITEMS = {
  match: { t: "Breed matcher", done: () => S.match.done && !!S.breed, attrs: 'data-go="match"' },
  wee: { t: "First toilet trip", done: () => !!S.onboard.wee || S.best.toilets > 0 || (S.trial.st && S.trial.st.toilets > 0), attrs: 'data-act="intro"' },
  ad: { t: "Spot the dodgy advert", done: () => !!S.ad.done, attrs: 'data-lesson="ad"' },
  snack: { t: "Game: Safe to eat?", done: () => !!S.snack.done, attrs: 'data-lesson="snack"' },
  sit: { t: "Game: Catch the sit", done: () => S.best.sit >= 0, attrs: 'data-act="gamesit"' },
  walk: { t: "Game: A short walk", done: () => S.best.walk >= 0, attrs: 'data-act="gamewalk"' },
  place: { t: "Where you live", done: () => !!S.road.place, attrs: 'data-stop="7"' },
  trial: { t: "Quick or live trial", done: () => !!S.road.trialDone, attrs: 'data-go="trial"' },
  mc: { t: "Test part 1: Theory questions", done: () => !!S.test.mc.passed, attrs: 'data-go="test"' },
  hz: { t: "Test part 2: Spot the hazards", done: () => !!S.test.hz.passed, attrs: 'data-go="test"' },
  rd: { t: "Test part 3: Reading your dog", done: () => !!S.test.rd.passed, attrs: 'data-go="test"' },
  cert: { t: "Your prepared buyer record", done: () => certReady(), attrs: 'data-go="pass"' }
};
onBoot(() => MODULES.forEach((m, i) => { ITEMS["l" + (i + 1)] = { t: "Lesson: " + m, done: () => !!S.learn.done[i + 1], attrs: `data-lesson="${i + 1}"` }; }), 10);
export function stopInfo(st) {
  const its = st.items.map((k) => Object.assign({ k }, ITEMS[k], { ok: !!ITEMS[k].done() }));
  const n = its.filter((x) => x.ok).length;
  return { st, its, n, done: n === its.length || !!S.road.done[st.id] };
}
export function roadState() {
  const R = STOPS.map(stopInfo), next = R.findIndex((x) => !x.done);
  R.forEach((x, i) => {
    x.state = x.done ? "done" : i === next ? "next" : x.n ? "part" : "locked";
    x.sub = x.done ? "Done" : i === next ? (x.n ? x.n + " of " + x.its.length + " done · next step" : "Next step") : x.n ? x.n + " of " + x.its.length + " done" : "Coming up · tap to look";
  });
  return R;
}
export const stopsDone = () => STOPS.filter((st) => stopInfo(st).done).length;
/* Exactly the next thing to do: the first unfinished item of the first unfinished stop. */
export function nextStep() {
  const R = roadState(), x = R.find((y) => !y.done);
  if (!x) return { label: certReady() ? "See your P-plate" : "Open your record", attrs: 'data-go="pass"', stop: 10 };
  const it = x.its.find((y) => !y.ok) || x.its[0];
  let label = it.t;
  if (it.k === "trial" && S.trial.status === "running") label = "Carry on with the trial";
  if (it.k === "cert") label = "Your prepared buyer record";
  return { label, attrs: it.attrs, stop: x.st.id, item: it.k };
}
export const nextBtn = (cls) => { const n = nextStep(); return `<button class="btn ${cls || ""}" ${n.attrs} data-next="1">Next step: ${esc(n.label)}</button>`; };

/* ---------- Road ---------- */
export function vRoad() {
  const R = roadState(), done = R.filter((x) => x.done).length, passed = certReady();
  const banner = !S.onboard.done ? `<div class="card"><h3>Meet your puppy</h3><p class="small">Name it, pick a look and take it out for its first wee. About 20 seconds.</p><button class="btn" data-act="intro">Start</button></div>` : "";
  const row = (x, i) => {
    const end = x.st.id === 10, pin = end ? flipHtml(passed && S.road.flipSeen, "big", passed ? "P-plate: passed" : "L-plate, still to pass") : `<span class="pin" aria-hidden="true">${x.state === "done" ? ICON_TICK : x.st.id}</span>`;
    return `<li class="stop ${i % 2 ? "r" : ""} s-${x.state} ${end ? "end" : ""}"><button class="stop-btn" data-stop="${x.st.id}" aria-label="Stop ${x.st.id}, ${esc(x.st.t)}: ${esc(x.sub)}">${pin}<span class="stop-lab"><b>${esc(x.st.t)}</b><span>${esc(x.sub)}</span></span></button></li>`;
  };
  return `<div class="road-head"><div class="grow"><h1>The road to your P-plate</h1><p class="lede" id="road-sum">${roadLede(done)}</p></div><button class="road-pup" data-go="trial" aria-label="Go to ${esc(Pname())}">${dogBody(pupDog(), pupWeeks() >= 14 ? "sit" : "stand")}</button></div>
    ${banner}${liveHomeHtml()}${roadExtras()}
    <div class="road" id="road"><svg aria-hidden="true"></svg><ol class="items" style="gap:0">${R.map((x, i) => row(x, i) + (x.st.id === 2 ? `<li class="road-li">${localRoadCard()}</li>` : "")).join("")}</ol></div>
    ${roadBelow()}
    ${dailyHtml()}
    <p class="note">Prototype. Lesson and test content is a draft and has not been reviewed by a vet. Costs are illustrative.</p>
    <p class="small sitelinks"><a href="join.html">Join the waitlist</a> · <a href="verify.html">Check a certificate</a> · <a href="privacy.html">Privacy</a> · <a href="terms.html">Terms</a></p>
    <div class="nextbar">${nextBtn()}</div>`;
}
export function roadLede(done) { return (done === 10 ? "All ten stops done." : done + " of 10 stops done.") + " " + esc(Pname()) + " is " + ageText(pupWeeks()) + "."; }
export function roadExtras() { return reviewCardHtml(); }
export function roadBelow() { return skillSumHtml(); }
export function drawRoad() {
  const box = $("#road"); if (!box) return;
  const svg = box.querySelector("svg"), r = box.getBoundingClientRect(); if (!r.width) return;
  const pts = [...box.querySelectorAll(".pin, .flip")].map((n) => { const b = n.getBoundingClientRect(); return [Math.round(b.left - r.left + b.width / 2), Math.round(b.top - r.top + b.height / 2)]; });
  if (pts.length < 2) return;
  const path = (k) => { let d = "M" + pts[0][0] + " " + pts[0][1]; for (let i = 1; i <= k; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], m = (y1 - y0) / 2; d += ` C${x0} ${y0 + m} ${x1} ${y1 - m} ${x1} ${y1}`; } return d; };
  const R = roadState(); let k = -1; while (k + 1 < R.length && R[k + 1].done) k++;
  svg.setAttribute("viewBox", `0 0 ${Math.round(r.width)} ${Math.round(r.height)}`);
  svg.innerHTML = `<path class="road-bed" d="${path(pts.length - 1)}"/>${k > 0 ? `<path class="road-done" d="${path(k)}"/>` : ""}<path class="road-line" d="${path(pts.length - 1)}"/>`;
  const end = box.querySelector(".stop.end .flip");
  if (end && certReady() && !S.road.flipSeen) { S.road.flipSeen = true; save(); setTimeout(() => end.classList.add("on"), RM() ? 0 : 450); }
}
onBoot(() => window.addEventListener("resize", () => { if (S.view === "road") drawRoad(); }));
export function vStop() {
  const st = STOPS.find((x) => x.id === S.stop); if (!st) { S.view = "road"; return vRoad(); }
  const R = roadState(), x = R[st.id - 1], nx = nextStep();
  const locked = x.state === "locked";
  const btn = (it) => it.k === "place" ? "" : `<button class="btn ${it.ok || locked ? "ghost" : ""}" ${it.attrs}>${it.ok ? "Review" : it.k === "trial" && S.trial.status === "running" ? "Carry on" : "Start"}</button>`;
  const rows = x.its.map((it) => `<li><span class="pin" style="width:34px;height:34px;border-width:2px;font-size:14px;${it.ok ? "" : "background:var(--surface)"}" aria-hidden="true">${it.ok ? ICON_TICK : ""}</span><span class="grow"><b>${esc(it.t)}</b><span class="small" style="display:block">${it.ok ? "Done" : "Not done yet"}</span></span>${btn(it)}</li>`).join("");
  const extra = st.id === 7 ? placeHtml() : st.id === 8 ? liveHomeHtml() : st.id === 10 ? `<div class="card stage">${flipHtml(certReady(), "big")}<p>${certReady() ? "You passed. Your L-plate is now a P-plate." : "Finish the trial and pass all three parts of the test to turn the L-plate over."}</p></div>` : "";
  return `<button class="btn ghost" data-go="road" style="align-self:flex-start">Back to the road</button>
    <div class="row"><span class="pin" aria-hidden="true" style="${x.state === "done" ? "" : ""}">${x.state === "done" ? ICON_TICK : st.id}</span><div class="grow"><p class="small">Stop ${st.id} of 10 · ${{ done: "Done", next: "Next step", part: "In progress", locked: "Coming up" }[x.state]}</p><h2>${esc(st.t)}</h2></div></div>
    <p class="lede">${esc(st.d)}</p>
    ${locked ? `<div class="alert"><p><b>Do the next step first.</b> This stop comes later on the road. You can still look around and start anything here.</p>${nextBtn()}</div>` : ""}
    <div class="card"><h3>On this stop</h3><ul class="items">${rows}</ul></div>${extra}
    ${locked ? "" : `<div class="nextbar">${nextBtn()}</div>`}`;
}
registerClick((d) => d.stop, (d, b, e) => {
  S.stop = +d.stop; return go("stop");
}, 30);
registerView("road", vRoad);
registerView("home", vRoad);
registerView("stop", vStop);
onAfterRender(() => { if (S.view === "road" || S.view === "stop") drawRoad(); }, 54);
