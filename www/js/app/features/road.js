/* The road to your P-plate: ten stops built from things that exist elsewhere in the app, and the Next step button. */
import { onContent } from "../core/content.js";
import { t } from "../core/i18n.js";
import { flipHtml } from "../core/mark.js";
import { ROAD_ITEMS, ROAD_STOPS, onAfterRender, onBoot, registerClick, registerView, screenPart } from "../core/registry.js";
import { go } from "../core/router.js";
import { S, save } from "../core/state.js";
import { $, ICON_TICK, RM, esc } from "../core/ui.js";
import { dailyHtml } from "./daily.js";
import { reviewCardHtml } from "./learn/review.js";
import { localRoadCard } from "./local.js";
import { placeHtml } from "./places.js";
import { dogBody } from "./puppy/drawing.js";
import { Pname, ageText, pupDog, pupWeeks } from "./puppy/growth.js";
import { certReady } from "./screens.js";
import { skillSumHtml } from "./skills.js";
import { simExpected, simPaused } from "./simui/load.js";
/* The live trial's card (features/trial/live-view.js liveHomeHtml): only while one runs, which loads the screens first. */
const liveHomeHtml = () => screenPart("liveHome");

/* The ten stops (content/en/road.json), plus any a feature adds with registerRoadStop. Each item on a stop is a
   road item that its feature registers with registerRoadItem(id, { done, attrs }); its title comes from road.json.
   A stop is done when all its items are. */
export const STOPS = [];
let ROAD_WORDS = { items: [], roadItems: [] };
onContent("road", (c) => { ROAD_WORDS = c; });
export const ITEMS = {};
onBoot(() => {
  const titles = {}; for (const x of ROAD_WORDS.roadItems) titles[x.id] = x.title;
  for (const [id, r] of Object.entries(ROAD_ITEMS)) ITEMS[id] = { t: r.title || titles[id] || id, done: r.done, attrs: r.attrs };
  const stops = ROAD_WORDS.items.map((s) => ({ id: s.n, t: s.title, d: s.description, items: s.items.slice() }));
  for (const s of ROAD_STOPS) stops.push({ id: s.n, t: s.title, d: s.description, items: s.items.slice() });
  STOPS.push(...stops.sort((a, b) => a.id - b.id));
}, 5);
export function stopInfo(st) {
  const its = st.items.map((k) => Object.assign({ k }, ITEMS[k], { ok: !!ITEMS[k].done() }));
  const n = its.filter((x) => x.ok).length;
  return { st, its, n, done: n === its.length || !!S.road.done[st.id] };
}
export function roadState() {
  const R = STOPS.map(stopInfo), next = R.findIndex((x) => !x.done);
  R.forEach((x, i) => {
    x.state = x.done ? "done" : i === next ? "next" : x.n ? "part" : "locked";
    x.sub = x.done ? t("road.done") : i === next ? (x.n ? t("road.of_done_next_step", { n: x.n, length: x.its.length }) : t("road.next_step")) : x.n ? t("road.of_done", { n: x.n, length: x.its.length }) : t("road.coming_up_tap_to_look");
  });
  return R;
}
export const stopsDone = () => STOPS.filter((st) => stopInfo(st).done).length;
/* A trial is under way: the hour-by-hour one, or the simulation's (sim2: S.sim between its set-up and its result).
   A simulation trial kept while the simulation is off (simui/load.js simPaused) is not: the quick trial is offered.
   While the simulation is still loading (after the first screen) its trial counts as under way. */
const trialUnderWay = () => S.trial.status === "running" || !!(simExpected() && S.sim && ["play", "debrief", "planner", "skip"].includes(S.sim.phase));
export const trialLabel = () => (trialUnderWay() ? t("road.carry_on") : simPaused() ? t("road.sim_paused_start") : t("road.start"));
/* Exactly the next thing to do: the first unfinished item of the first unfinished stop. */
export function nextStep() {
  const R = roadState(), x = R.find((y) => !y.done);
  if (!x) return { label: certReady() ? t("road.see_your_p_plate") : t("road.open_your_record"), attrs: 'data-go="pass"', stop: 10 };
  const it = x.its.find((y) => !y.ok) || x.its[0];
  let label = it.t;
  if (it.k === "trial" && trialUnderWay()) label = t("road.carry_on_with_the_trial");
  else if (it.k === "trial" && simPaused()) label = t("road.sim_paused_start");
  if (it.k === "cert") label = t("road.your_prepared_buyer_record");
  return { label, attrs: it.attrs, stop: x.st.id, item: it.k };
}
export const nextBtn = (cls) => { const n = nextStep(); return `<button class="btn ${cls || ""}" ${n.attrs} data-next="1">${t("road.next_step_2", { label: esc(n.label) })}</button>`; };

/* ---------- Road ---------- */
export function vRoad() {
  const R = roadState(), done = R.filter((x) => x.done).length, passed = certReady();
  const banner = !S.onboard.done ? `<div class="card"><h3>${t("road.meet_your_puppy")}</h3><p class="small">${t("road.name_it_pick_a_look")}</p><button class="btn" data-act="intro">${t("road.start")}</button></div>` : "";
  const row = (x, i) => {
    const end = x.st.id === 10, pin = end ? flipHtml(passed && S.road.flipSeen, "big", passed ? t("mark.p_plate_passed") : t("road.l_plate_still_to_pass")) : `<span class="pin" aria-hidden="true">${x.state === "done" ? ICON_TICK : x.st.id}</span>`;
    return `<li class="stop ${i % 2 ? "r" : ""} s-${x.state} ${end ? "end" : ""}"><button class="stop-btn" data-stop="${x.st.id}" aria-label="${t("road.stop", { id: x.st.id, t: esc(x.st.t), sub: esc(x.sub) })}">${pin} <span class="stop-lab"><b>${esc(x.st.t)}</b> <span>${esc(x.sub)}</span></span></button></li>`;
  };
  return `<div class="road-head"><div class="grow"><h1>${t("road.the_road_to_your_p")}</h1><p class="lede" id="road-sum">${roadLede(done)}</p></div><button class="road-pup" data-go="trial" aria-label="${t("road.go_to", { v1: esc(Pname()) })}">${dogBody(pupDog(), pupWeeks() >= 14 ? "sit" : "stand")}</button></div>
    ${banner}${liveHomeHtml()}${roadExtras()}
    <div class="road" id="road"><svg aria-hidden="true"></svg><ol class="items" style="gap:0">${R.map((x, i) => row(x, i) + (x.st.id === 2 ? `<li class="road-li">${localRoadCard()}</li>` : "")).join("")}</ol></div>
    ${roadBelow()}
    ${dailyHtml()}
    <p class="note">${t("road.prototype_lesson_and_test_content")}</p>
    <p class="small sitelinks"><a href="join.html">${t("road.join_the_waitlist")}</a> · <a href="verify.html">${t("road.check_a_certificate")}</a> · <a href="privacy.html">${t("road.privacy")}</a> · <a href="terms.html">${t("road.terms")}</a></p>
    <div class="nextbar">${nextBtn()}</div>`;
}
export function roadLede(done) { return t("road.is", { v1: done === 10 ? t("road.all_ten_stops_done") : t("road.of_10_stops_done", { done }), v2: esc(Pname()), v3: ageText(pupWeeks()) }); }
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
  const btn = (it) => it.k === "place" ? "" : `<button class="btn ${it.ok || locked ? "ghost" : ""}" ${it.attrs}>${it.ok ? t("road.review") : it.k === "trial" ? trialLabel() : t("road.start")}</button>`;
  const rows = x.its.map((it) => `<li><span class="pin" style="width:34px;height:34px;border-width:2px;font-size:0.875rem;${it.ok ? "" : "background:var(--surface)"}" aria-hidden="true">${it.ok ? ICON_TICK : ""}</span><span class="grow"><b>${esc(it.t)}</b><span class="small" style="display:block">${it.ok ? t("road.done") : t("road.not_done_yet")}</span></span>${btn(it)}</li>`).join("");
  const extra = st.id === 7 ? placeHtml() : st.id === 8 ? liveHomeHtml() : st.id === 10 ? `<div class="card stage">${flipHtml(certReady(), "big")}<p>${certReady() ? t("road.you_passed_your_l_plate") : t("road.finish_the_trial_and_pass")}</p></div>` : "";
  return `<button class="btn ghost" data-go="road" style="align-self:flex-start">${t("road.back_to_the_road")}</button>
    <div class="row"><span class="pin" aria-hidden="true" style="${x.state === "done" ? "" : ""}">${x.state === "done" ? ICON_TICK : st.id}</span><div class="grow"><p class="small">${t("road.stop_of_10", { id: st.id, v1: { done: t("road.done"), next: t("road.next_step"), part: t("road.in_progress"), locked: t("road.coming_up") }[x.state] })}</p><h1 class="h2">${esc(st.t)}</h1></div></div>
    <p class="lede">${esc(st.d)}</p>
    ${locked ? `<div class="alert info"><p><b>${t("road.do_the_next_step_first")}</b> ${t("road.this_stop_comes_later_on")}</p>${nextBtn()}</div>` : ""}
    <div class="card"><h3>${t("road.on_this_stop")}</h3><ul class="items">${rows}</ul></div>${extra}
    ${locked ? "" : `<div class="nextbar">${nextBtn()}</div>`}`;
}
registerClick((d) => d.stop, (d, b, e) => {
  S.stop = +d.stop; return go("stop");
}, 30);
registerView("road", vRoad);
registerView("home", vRoad);
registerView("stop", vStop);
onAfterRender(() => { if (S.view === "road" || S.view === "stop") drawRoad(); }, 54);
