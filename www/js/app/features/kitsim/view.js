/* The realistic kitten trial's screens (kitSim flag, docs/kitten-sim.md): set-up, a key day, the routine for the weeks
   between, "What happened" and the result. Every control is a button or a form field with its own words, so the whole
   trial can be played with a keyboard, a switch or a screen reader; time only moves when the person asks (no timers),
   so reduced motion and "No time limit" need nothing extra and nothing here can change the score. The kitten is drawn
   with the kitten course's own drawing (features/cats/drawing.js), never hurt; the drawing is hidden from screen
   readers because the sentence under it (#ks-say) says the same, with the signals.
   It takes the kitten course's trial screen through features/cats/room.js TRIAL_SLOT: with the flag off, or if this
   could not load, the hour-by-hour kitten trial is there as before. */
import { money } from "../../core/format.js";
import { t } from "../../core/i18n.js";
import { RENDER, onAfterRender, registerAction } from "../../core/registry.js";
import { S, save } from "../../core/state.js";
import { $, esc, focusView } from "../../core/ui.js";
import { pupDog } from "../puppy/growth.js";
import { CAT_ICONS, kittenBody, kittenFace } from "../cats/drawing.js";
import { TRIAL_SLOT } from "../cats/room.js";
import { catName } from "../cats/species.js";
import { catNewTrial, kW, vCatTrial } from "../cats/trial.js";
import { KITTEN_EVIDENCE } from "./evidence.js";
import { dayEndT, keyDayCount, keyDayIndex, kitD, ksAct, ksNextDay, ksReset, ksS, ksSkip, ksStart, ksWait, ksim } from "./store.js";

/* The kitten course's poses (cats/drawing.js) for the engine's poses (kitsim/bodylang.json). */
const POSE = { curl: "lie", toilet: "sit", carried: "sit" };
const pose = (p) => POSE[p] || p || "stand";
const hhmm = (m) => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
let lastResult = null; /* the last command's or card's words, shown once after the next render */

/* ---------- Set-up ---------- */
function setupHtml() {
  return `<div class="card" id="ks-setup"><div class="row"><div class="puppy">${kittenFace(pupDog(), "happy")}</div><h2 class="grow">${t("kitsim.setup.title")}</h2></div>
    <p>${t("kitsim.setup.intro")}</p>
    <ul class="ks-list"><li>${t("kitsim.setup.point_days")}</li><li>${t("kitsim.setup.point_skip")}</li><li>${t("kitsim.setup.point_carer")}</li><li>${t("kitsim.setup.point_vet")}</li></ul>
    <button class="btn" data-act="ksstart">${t("kitsim.setup.start")}</button>
    <p class="note">${t("kitsim.setup.draft")}</p>
    <div class="stack"><button class="btn ghost" data-mode="live">${t("kitsim.setup.live")}</button><button class="btn ghost" data-act="ksquick">${t("kitsim.setup.quick")}</button></div></div>`;
}
const quickBackHtml = () => `<div class="card" id="ks-back"><p class="small">${t("kitsim.setup.back_text")}</p><button class="btn ghost" data-act="ksreal">${t("kitsim.setup.back")}</button></div>`;

/* ---------- A key day ---------- */
/* A room's name shown on its own is a label: sentence case ("Kitchen"), like the puppy trial's room buttons. The rooms
   are written for use inside a sentence ("a post in the kitchen"), so only the first letter changes. */
const asLabel = (s) => String(s).charAt(0).toLocaleUpperCase() + String(s).slice(1);
function sceneHtml(v) {
  const sp = v.species || {}, room = v.puppy.room, D = kitD();
  const here = (list) => (list || []).filter((r) => r === room).length;
  const trays = (sp.trays || []).filter((x) => x.room === room);
  const fix = [];
  if (sp.bowls === room) fix.push(`<span class="ks-fx">${CAT_ICONS.food}${t("kitsim.scene.bowls")}${v.world.bowlFood ? " · " + t("kitsim.scene.food_down") : ""}</span>`);
  for (const tr of trays) fix.push(`<span class="ks-fx ${tr.state !== "clean" ? "warn" : ""}">${CAT_ICONS.litter}${t("kitsim.scene.tray." + tr.state)}${tr.nearFood ? " · " + t("kitsim.scene.by_food") : ""}</span>`);
  if (here(sp.posts)) fix.push(`<span class="ks-fx">${CAT_ICONS.post}${t("kitsim.scene.post")}</span>`);
  if (here(sp.hideys)) fix.push(`<span class="ks-fx">${CAT_ICONS.box}${t("kitsim.scene.hidey")}</span>`);
  if (here(sp.perches)) fix.push(`<span class="ks-fx">${t("kitsim.scene.perch")}</span>`);
  const asleep = v.puppy.asleep;
  return `<div class="ks-room"><p class="ks-roomname"><b>${esc(asLabel((D.rooms[room] || {}).label || room))}</b>${v.player.away ? " · " + t("kitsim.scene.you_out") : v.player.room === room && !v.player.asleep ? " · " + t("kitsim.scene.you_here") : ""}</p>
    <div class="ks-fix">${fix.join("")}</div>
    <div class="dog cat ks-kitten ${asleep ? "asleep" : ""}" style="width:${kW()}px" aria-hidden="true">${kittenBody(pupDog(), asleep ? "lie" : pose(v.puppy.pose), asleep ? "curl" : v.puppy.pose)}</div></div>`;
}
function metersHtml(v) {
  const m = v.indicators && v.indicators.meters;
  if (!m) return "";
  return `<ul class="ks-meters">${m.map((x) => `<li class="${x.band === "urgent" || x.band === "worried" ? "low" : ""}"><span>${esc(x.label)}</span><b>${t("kitsim.band." + x.band)}</b></li>`).join("")}</ul>`;
}
function cardHtml(c) {
  return `<section class="card ks-card" id="ks-card" aria-labelledby="ks-card-h"><div class="row"><div class="puppy" style="width:72px">${kittenFace(pupDog(), c.health ? "needy" : "happy")}</div><h2 class="grow" id="ks-card-h" tabindex="-1">${esc(c.title)}</h2></div>
    <p>${esc(c.body)}</p><div class="stack" role="group" aria-labelledby="ks-card-h">${c.options.map((o) => `<button class="btn opt" data-act="ksopt" data-opt="${esc(o.id)}">${esc(o.label)}</button>`).join("")}</div>
    ${c.options.some((o) => o.phoneVet) ? "" : `<button class="btn ghost" data-act="ksdo" data-ks="phoneVet">${t("kitsim.act.phoneVet")}</button>`}</section>`;
}
/* The commands on offer now, each with its own words. */
function actionsFor(v, sim) {
  const s = sim.s, sp = v.species || {}, A = new Set(v.actions), out = [];
  const add = (key, a, why) => { if (A.has(a.type)) out.push({ key, a, why }); };
  if (s.player.away) { add("comeBack", { type: "comeBack" }); add("phoneVet", { type: "phoneVet" }); return out; }
  if (s.night) {
    if (s.nightAwake) { add("comfort", { type: "comfort", brief: true }); add("ignoreCry", { type: "ignoreCry" }); add("playAtNight", { type: "playAtNight" }); }
    add("phoneVet", { type: "phoneVet" });
    return out;
  }
  if (s.activity) { if (s.activity.kind === "play") out.push({ key: "endPlay", a: { type: "endPlay" } }); add("phoneVet", { type: "phoneVet" }); return out; }
  const b = s.beh.id, justAcc = !!(s.lastMoment && s.lastMoment.kind === "accident" && s.t - s.lastMoment.t <= 5);
  if (justAcc) { add("clean", { type: "clean", product: "enzymatic" }); add("cleanOrdinary", { type: "clean", product: "ordinary" }); add("tellOff", { type: "tellOff" }); }
  if (b === "scratchFurniture") { add("redirectScratch", { type: "redirectScratch" }); add("spray", { type: "spray" }); }
  if (b === "mouth") { add("redirect", { type: "redirect" }); add("tellOff", { type: "tellOff" }); }
  if (b === "hide") { add("giveSpace", { type: "giveSpace" }); add("pullOut", { type: "pullOut" }); }
  if (!v.world.bowlFood) add("feed", { type: "feed" });
  if ((sp.trays || []).some((x) => x.state !== "clean")) add("scoopTray", { type: "scoopTray" });
  add("carryToTray", { type: "carryToTray" });
  add("playWand", { type: "play", kind: "wand" });
  add("playHands", { type: "play", kind: "hands" });
  if (!sp.safeRoomOpen) add("sitWith", { type: "sitWith" });
  if (b !== "hide") add("giveSpace", { type: "giveSpace" });
  add("stroke", { type: "stroke" });
  add("handle", { type: "handle", area: "paws", seconds: 4, treats: true, stopIfWorried: true });
  if (!sp.safeRoomOpen) add("openRoom", { type: "openDoor", door: "spareDoor" });
  if ((sp.trays || []).length < 2 && sp.safeRoomOpen) add("addTray", { type: "addTray", room: "living" });
  (sp.trays || []).forEach((x, i) => { if (x.nearFood) add("moveTray", { type: "moveTray", tray: i, room: x.room, nearFood: false }); });
  if (sp.safeRoomOpen && !(sp.posts || []).includes("living")) add("placePost", { type: "placePost", room: "living" });
  if (!(sp.hideys || []).includes(s.room)) add("addHidey", { type: "addHidey", room: s.room });
  if (!(sp.perches || []).length) add("addPerch", { type: "addPerch", room: sp.safeRoomOpen ? "living" : "spare" });
  add("leave", { type: "leave", minutes: 60 });
  add("phoneVet", { type: "phoneVet" });
  /* each once, in this order */
  const seen = new Set();
  return out.filter((x) => (seen.has(x.key) ? false : seen.add(x.key)));
}
const actBtn = (x) => `<button class="btn ${x.key === "phoneVet" ? "ghost ks-vet" : "opt"}" data-act="ksdo" data-ks="${x.key}">${t("kitsim.act." + x.key)}</button>`;
let ACTS = {};
function hazardsHtml(v) {
  const left = v.world.hazards.filter((h) => !h.fixed);
  if (!left.length) return "";
  return `<details class="card" id="ks-haz"><summary><b>${t("kitsim.hazards.title", { n: left.length })}</b></summary><p class="small">${t("kitsim.hazards.text")}</p><div class="stack">${left.map((h) => `<button class="btn opt" data-act="ksfix" data-hz="${esc(h.id)}"><b>${esc(h.fix || h.label)}</b><span class="why">${esc(h.why || "")}</span></button>`).join("")}</div></details>`;
}
function playHtml() {
  const sim = ksim(), st = S.cat.ksim;
  if (!sim) return "";
  const v = sim.getView({ indicators: st.meters ? "full" : "hints" }), c = v.clock, k = keyDayIndex(sim), n = keyDayCount();
  const acts = actionsFor(v, sim);
  ACTS = Object.fromEntries(acts.map((x) => [x.key, x.a]));
  const res = lastResult ? `<div class="${lastResult.bad ? "alert" : "ok"}" role="status" id="ks-res"><p>${esc(lastResult.text)}</p></div>` : "";
  lastResult = null;
  const left = Math.max(0, dayEndT(sim) - c.t);
  const signals = v.puppy.signals.filter((x) => x.caption).slice(0, 5);
  const top = `<div class="card ks-top"><div class="row"><h2 class="grow" id="ks-h" tabindex="-1">${t("kitsim.play.key_day", { k, n, weeks: c.ageWeeks })}</h2><span class="chip">${c.time}</span></div>
    <p class="small">${c.isNight ? t("kitsim.play.night") : t("kitsim.play.day_left", { h: Math.floor(left / 60), m: left % 60 })}</p></div>`;
  if (v.decision) return `<h1 class="sr-only">${t("kitsim.title")}</h1>${top}${res}${cardHtml(v.decision)}`;
  const time = s0(sim).night
    ? `<button class="btn" data-act="kswait" data-min="600" data-until="night">${t("kitsim.time.sleep")}</button>`
    : `<button class="btn" data-act="kswait" data-min="180" data-until="line">${t("kitsim.time.next")}</button><button class="btn ghost" data-act="kswait" data-min="15">${t("kitsim.time.wait15")}</button><button class="btn ghost" data-act="kswait" data-min="60">${t("kitsim.time.wait60")}</button>`;
  return `<h1 class="sr-only">${t("kitsim.title")}</h1>${top}${res}
    <div class="card"><div class="scene ks-scene" id="ks-scene">${sceneHtml(v)}</div>
      <p id="ks-say">${esc(v.puppy.describe)}</p>
      ${signals.length ? `<h3>${t("kitsim.play.you_see")}</h3><ul class="ks-signals">${signals.map((x) => `<li>${esc(x.caption)}</li>`).join("")}</ul>` : ""}
      ${v.indicators.bubbles.length ? `<p class="small">${v.indicators.bubbles.map((b) => esc(b.text)).join(" · ")}</p>` : ""}
      ${metersHtml(v)}<button class="btn ghost small" data-act="ksmeters" aria-pressed="${!!st.meters}">${t("kitsim.play.meters")}</button></div>
    <div class="card" id="ks-acts"><h3>${t("kitsim.play.what_now")}</h3><div class="ks-acts">${acts.map(actBtn).join("")}</div></div>
    <div class="card" id="ks-time"><h3>${t("kitsim.play.time")}</h3><div class="ks-acts">${time}</div></div>
    ${hazardsHtml(v)}
    <div class="card"><h3>${t("kitsim.play.happened")}</h3><div class="log" id="ks-log">${st.lines.length ? st.lines.map((l, i) => (i ? `<span>${esc(l)}</span>` : `<b>${esc(l)}</b>`)).join("") : `<span>${t("kitsim.play.nothing_yet")}</span>`}</div>
      <p class="small">${t("kitsim.play.spent", { spent: money(sim.s.ledger.reduce((a, l) => a + l.amount, 0)) })}</p></div>
    <button class="btn ghost" data-act="ksquit">${t("kitsim.play.quit")}</button>`;
}
const s0 = (sim) => sim.s;

/* ---------- The weeks between: the routine, then "What happened" ---------- */
function plannerHtml() {
  const sim = ksim(), st = S.cat.ksim, D = kitD(), P = D.schedule.planOptions;
  const k = keyDayIndex(sim), next = D.keyDays.find((x) => x.index === k + 1);
  const groups = ["litter", "play", "safeRoom", "newThings", "handling", "foodChange"].filter((g) => P[g]);
  return `<h1 class="h2" id="ks-h" tabindex="-1">${t("kitsim.plan.title", { k })}</h1>
    <div class="card"><p>${t("kitsim.plan.intro", { weeks: next ? Math.floor(next.ageDays / 7) : "" })}</p></div>
    <form id="ks-plan" class="card">${groups.map((g) => `<fieldset class="ks-group"><legend>${t("kitsim.plan.g." + g)}</legend>${P[g].map((o) => `<label class="ks-radio"><input type="radio" name="ks-${g}" value="${esc(o.id)}" ${st.plan[g] === o.id ? "checked" : ""}> ${esc(o.label)}</label>`).join("")}</fieldset>`).join("")}</form>
    <button class="btn" data-act="ksskip">${t("kitsim.plan.go", { weeks: next ? Math.floor(next.ageDays / 7) : "" })}</button>`;
}
const HABIT = { "pref:tray": "tray", "scratch|post": "post", "scratch|furniture": "sofa", mouth: "hands", seekAttention: "attention" };
function skipHtml() {
  const k = S.cat.ksim.skip;
  if (!k) return "";
  const causes = Object.entries(k.causes || {});
  return `<h1 class="h2" id="ks-h" tabindex="-1">${t("kitsim.skip.title", { days: k.days, weeks: k.ageWeeks })}</h1>
    <div class="card"><table>
      <tr><td>${t("kitsim.skip.tray")}</td><td class="n">${k.trayUses}</td></tr>
      <tr><td>${t("kitsim.skip.accidents")}</td><td class="n">${k.accidents}</td></tr>
      <tr><td>${t("kitsim.skip.post")}</td><td class="n">${k.scratchPost}</td></tr>
      <tr><td>${t("kitsim.skip.sofa")}</td><td class="n">${k.scratchFurniture}</td></tr>
      <tr><td>${t("kitsim.skip.hands")}</td><td class="n">${k.mouthMinutes}</td></tr>
      <tr><td>${t("kitsim.skip.nights")}</td><td class="n">${k.nightWakings}</td></tr></table>
      ${causes.length ? `<h3>${t("kitsim.skip.why_accidents")}</h3><ul>${causes.map(([c, n]) => `<li>${t("kitsim.cause." + c)} (${n})</li>`).join("")}</ul>` : ""}
      ${k.habits.length ? `<h3>${t("kitsim.skip.learned")}</h3><ul>${k.habits.map((h) => `<li>${t("kitsim.habit." + (HABIT[h.id] || "other"))}: ${h.from}% → ${h.to}%</li>`).join("")}</ul>` : ""}</div>
    <button class="btn" data-act="ksnext">${t("kitsim.skip.start", { k: k.keyDay, weeks: k.ageWeeks })}</button>`;
}

/* ---------- The result ---------- */
function resultHtml() {
  const r = S.cat.ksim.result;
  if (!r) return "";
  const evs = Object.values(KITTEN_EVIDENCE).flat();
  return `<h1 class="h2" id="ks-h" tabindex="-1">${t("kitsim.result.title")}</h1>
    <div class="card"><div class="row"><div class="puppy" style="width:84px">${kittenFace(pupDog(), "slowblink")}</div><p class="grow">${t("kitsim.result.intro", { name: esc(catName()) })}</p></div>
      <ul class="ks-list">${r.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
      ${r.days.length ? `<ul class="ks-days">${r.days.map((d) => `<li><b>${t("kitsim.result.day", { weeks: d.ageWeeks })}</b> ${t("kitsim.result.band." + d.band)} <span class="small">${t("kitsim.result.accidents", { n: d.accidents, c: d.carerAccidents })}</span></li>`).join("")}</ul>` : ""}
      <p class="small">${t("kitsim.result.carer_note")}</p></div>
    <div class="card"><h3>${t("kitsim.result.skills")}</h3><ul class="ks-ev">${evs.map((id) => `<li class="${r.ev.includes(id) ? "got" : ""}"><span class="sr-only">${r.ev.includes(id) ? t("kitsim.result.got") : t("kitsim.result.not_yet")}</span>${t("kitsim.ev." + id)}</li>`).join("")}</ul></div>
    <div class="card"><h3>${t("kitsim.result.cost")}</h3><p>${t("kitsim.result.spent", { spent: money(r.spent) })}</p><p class="small">${t("kitsim.result.illustrative")}</p></div>
    <button class="btn" data-go="learn">${t("kitsim.result.lessons")}</button><button class="btn ghost" data-act="ksagain">${t("kitsim.result.again")}</button>`;
}

/* ---------- The kitten course's trial screen ---------- */
export let ksReady = false;
export function setReady() { ksReady = true; }
function full() {
  if (!ksReady) return "";
  const st = ksS();
  if (st.phase === "idle") return "";
  if (st.phase !== "result" && !ksim()) return "";
  return `<div id="ks" class="ks">${st.phase === "play" ? playHtml() : st.phase === "planner" ? plannerHtml() : st.phase === "skip" ? skipHtml() : resultHtml()}</div>`;
}
function body() {
  if (!ksReady) return "";
  const st = ksS(), tt = S.cat.trial;
  if (st.phase !== "idle") return "";
  if (tt.status === "done") return ""; /* the hour-by-hour trial's result */
  if (S.liveSetup && S.liveSetup.mode === "live") return "";
  if (st.quick) return quickBackHtml() + vCatTrial();
  return setupHtml();
}
TRIAL_SLOT.full = full;
TRIAL_SLOT.body = body;

/* ---------- Commands ---------- */
const focusHeading = () => { const h = $("#ks-card-h") || $("#ks-h"); if (h) h.focus({ preventScroll: false }); else focusView(); };
let moveFocus = false;
registerAction("ksstart", () => { ksStart(); moveFocus = true; return RENDER; }, { top: true });
registerAction("ksquick", () => { ksS().quick = true; S.liveSetup.mode = "quick"; return RENDER; });
registerAction("ksreal", () => { ksS().quick = false; return RENDER; });
/* The needs meters: a help for anyone who wants it; they never change the score (spec: accessibility never changes the score). */
registerAction("ksmeters", () => { const st = ksS(); st.meters = !st.meters; return RENDER; });
registerAction("ksdo", (d) => {
  const a = ACTS[d.ks] || (d.ks === "phoneVet" ? { type: "phoneVet" } : null);
  if (!a) return RENDER;
  const r = ksAct(a);
  lastResult = r && (r.line || r.text) ? { text: r.line || r.text, bad: r.ok === false } : r && r.ok === false ? { text: t("kitsim.play.cannot"), bad: true } : null;
  if (S.cat.ksim.phase === "play" && ksim() && ksim().s.events.pending) moveFocus = true;
  return RENDER;
});
registerAction("ksfix", (d) => { const r = ksAct({ type: "fixHazard", hazard: d.hz }); lastResult = { text: r && r.line ? r.line : t("kitsim.hazards.fixed") }; return RENDER; });
registerAction("ksopt", (d) => {
  const r = ksAct({ type: "decide", option: d.opt });
  lastResult = r && r.ok ? { text: r.why || r.line || "" } : null;
  moveFocus = true;
  return RENDER;
});
registerAction("kswait", (d) => {
  const why = ksWait(+d.min || 15, d.until || "");
  if (why === "card" || why === "dayEnd") moveFocus = true;
  return RENDER;
});
registerAction("ksskip", () => {
  const P = kitD().schedule.planOptions, plan = {};
  for (const g of Object.keys(S.cat.ksim.plan)) { const el = document.querySelector(`input[name="ks-${g}"]:checked`); if (el && P[g] && P[g].some((o) => o.id === el.value)) plan[g] = el.value; }
  ksSkip(Object.assign({}, S.cat.ksim.plan, plan));
  moveFocus = true;
  return RENDER;
}, { top: true });
registerAction("ksnext", () => { ksNextDay(); moveFocus = true; return RENDER; }, { top: true });
registerAction("ksquit", () => {
  if (typeof window.confirm === "function" && !window.confirm(t("kitsim.play.quit_confirm"))) return;
  ksReset(); return RENDER;
}, { top: true });
registerAction("ksagain", () => { ksReset(); S.cat.trial = catNewTrial(); save(); return RENDER; }, { top: true });
onAfterRender(() => {
  if (S.view !== "trial" || !moveFocus) return;
  moveFocus = false;
  focusHeading();
}, 36);
