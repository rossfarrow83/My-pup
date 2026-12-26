/* Replay and coaching (replay flag; docs/replay.md): the screens. Loaded by index.js only once the simulation has
   loaded (sim2 on, a puppy), so it can use the simulation's modules directly.

   - recordDay(): at the end of a key day (the debrief), both lanes are made from the day-start snapshot (record.js)
     and kept in S.sim.replays (the last KEEP_DAYS days), so they are saved and synced with the rest of the progress.
   - The replay screen (view "simReplay"): one h1; the biggest three moments (what to try next time); the two lanes on
     one time axis, which together are a single slider (arrow keys, Home, End, Page Up and Down; a tap picks the nearest
     moment); the chosen moment in words; the room at that moment, your puppy beside the careful carer's (the
     simulation's rig, or the animated puppy when its flag is on; stills with reduced motion); and every moment as a
     table, the screen-reader friendly way through the same thing. */
import { midSentence, t } from "../../core/i18n.js";
import { go } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { puppyRig } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { hhmm } from "../sim/index.js";
import { reducedMotion } from "../simui/feedback.js";
import { lessonLink } from "../simui/play.js";
import { Rig, rigSvg } from "../simui/rig.js";
import { roomBg } from "../simui/scene.js";
import { persist, sim, simData, simS } from "../simui/store.js";
import { KEEP_DAYS, WINDOW, bodyAt, biggest, buildDay, dayChars, difference, differs, keepDay, moments, readDay, sampleAt } from "./record.js";

/* Module state for the screen on show (nothing here needs saving but which day is open: S.sim.replayOpen). */
export const RP = { id: null, dd: null, ms: [], big: [], sel: 0, playing: false, timer: 0, raf: 0, rigs: [], from: "debrief", building: false };

/* ---------- Recording at the end of a key day ---------- */
const dayId = (st) => (st.seed >>> 0) + ":" + st.dayStartT;
export function kept() { const st = S.sim; return st && Array.isArray(st.replays) ? st.replays : []; }
export const hasDay = (id) => kept().some((d) => d && d.id === id);
/* The day that has just been played (debrief or planner of a quick trial), if it can be replayed. */
export function currentDayId() {
  const st = S.sim, m = sim();
  if (!st || !m || st.mode === "live" || !st.dayStart || !["debrief", "planner"].includes(st.phase)) return null;
  return dayId(st);
}
export function recordDay() {
  const st = S.sim, m = sim(), id = currentDayId();
  if (!id || hasDay(id)) return id;
  const r = buildDay({ dayStart: st.dayStart, inputs: m.s.inputs, untilT: m.s.t, planFromT: st.planFromT, keyDay: m.s.keyDay || 1, difficulty: st.difficulty, words: (k, v) => t(k, v) });
  st.replays = keepDay(st.replays, r.day, KEEP_DAYS);
  persist(true);
  return id;
}

/* ---------- Wording for what happened ---------- */
const D = () => simData();
const ACT_KEY = {
  takeOut: "sim.ui.act.out", carryOut: "sim.ui.act.carry_out", feed: "sim.ui.act.feed", water: "sim.ui.act.water", closeBin: "sim.ui.act.close_bin",
  mark: "sim.ui.act.yes", reward: "sim.ui.act.reward", ignore: "sim.ui.act.ignore", redirect: "sim.ui.act.redirect", giveChew: "sim.ui.act.chew",
  stroke: "sim.ui.act.stroke", pat: "sim.ui.act.pat", play: "sim.ui.act.play", endPlay: "sim.ui.act.drop_it", train: "sim.ui.act.train",
  putMat: "sim.ui.act.put_mat", pickUpMat: "sim.ui.act.pick_up_mat", comeBack: "sim.ui.act.come_back", interrupt: "sim.ui.act.interrupt",
  tellOff: "sim.ui.act.tell_off", tidy: "sim.ui.act.tidy", nightTrip: "sim.ui.act.night_trip", comfort: "sim.ui.act.comfort",
  ignoreCry: "sim.ui.act.ignore_cry", playAtNight: "sim.ui.act.play_night", soundsPractice: "sim.ui.act.sounds", walk: "sim.ui.act.walk",
  briefVisitor: "sim.ui.act.brief_visitor", stepIn: "sim.ui.act.step_in", giveSpace: "sim.ui.act.give_space", endVisit: "sim.ui.act.end_visit", phoneVet: "sim.ui.act.phone_vet"
};
const OWN = { carry: 1, goTo: 1, attend: 1, handle: 1, crate: 1, bedPlace: 1, pushAway: 1, fixHazard: 1, puppyProof: 1, radio: 1, wakePuppy: 1, expose: 1, childJob: 1, openBin: 1 };
function actText(d) {
  const [type, param] = d.split(":");
  if (type === "leave") return t("sim.ui.act.leave", { n: +param || 1 });
  if (type === "clean") return t(param === "enzymatic" ? "sim.ui.act.clean_enzyme" : "sim.ui.act.clean_ordinary");
  if (ACT_KEY[type]) return t(ACT_KEY[type]);
  if (type === "vaccinate" || type === "worm" || type === "fleaPlan") return t("replay.act.health");
  if (type === "openDoor" || type === "closeDoor") return t("replay.act.door");
  return t("replay.act." + (OWN[type] ? type : "other"));
}
function choice(d) {
  const [card, option, grade] = d.split("|"), def = D().cards[card], o = def && def.card.options.find((x) => x.id === option);
  return { card, option, grade, title: def ? def.card.title : card, label: o ? o.label : option, why: o ? o.why : "", lesson: o ? o.lesson : null, def };
}
const spot = (id) => { const sp = D().spots[id]; return sp ? sp.label : id; };
export function evText(e) {
  switch (e.k) {
    case "a": return actText(e.d);
    case "c": { const c = choice(e.d); return t("replay.ev.chose", { title: c.title, option: c.label }); }
    case "x": { const [where, hid] = e.d.split("|"); return hid ? t("sim.ui.tl.accident_hidden") : t("sim.ui.tl.accident", { spot: spot(where) }); }
    case "o": return t(e.d === "wp" ? "sim.ui.tl.both_out" : e.d === "p" ? "sim.ui.tl.poo_out" : "sim.ui.tl.wee_out");
    case "n": { const m = +e.d || 0; return t("sim.ui.tl.sleep", { h: Math.floor(m / 60), m: m % 60 }); }
    case "u": return t("replay.ev.unsettled", { m: +e.d || 0 });
    case "l": return e.d.endsWith("!") ? t("sim.ui.tl.alone_upset", { m: parseInt(e.d, 10) || 0 }) : t("sim.ui.tl.alone", { m: parseInt(e.d, 10) || 0 });
    case "s": return t("replay.ev.signs");
    case "v": return t("sim.ui.tl.visitor");
    default: return "";
  }
}
/* The careful carer's reason for a command, or the "why" of its choice on a card. */
const WHY = ["proof", "afterWake", "afterMeal", "afterPlay", "signal", "gap", "bedtime", "nightWake", "nightComfort", "meal", "reward", "rewardNight", "accident", "clean", "uneasy", "child", "visitor", "mouthing", "play", "train", "mat", "handle", "newThings", "alone", "comeBack", "walk", "bedMove", "other"];
function carerWhy(e) {
  if (e.k === "c") { const c = choice(e.d); return t("replay.why.decision", { option: c.label, why: c.why }); }
  if (e.k !== "a") return "";
  return t("replay.why." + (WHY.includes(e.w) ? e.w : "other"));
}
/* The lesson behind each reason (content/en/sim/events.json lessonMap tags); simui/play.js lessonLink turns a tag into
   the adaptive "Why?" card link when that flag is on, or the lesson button. */
const LESSON = {
  proof: "L3-puppy-proofing", afterWake: "L5-toilet", afterMeal: "L5-toilet", afterPlay: "L5-toilet", signal: "L5-toilet", gap: "L5-toilet", bedtime: "L5-toilet",
  accident: "L5-toilet", clean: "L5-toilet", reward: "L5-toilet", nightWake: "L4-sleep", nightComfort: "L4-sleep", rewardNight: "L4-sleep", bedMove: "L4-sleep",
  mat: "L4-sleep", meal: "L6-feeding", uneasy: "L9-reading", child: "L9-children", visitor: "L8-greeting", mouthing: "L9-mouthing", play: "L10-brains",
  train: "L8-rewards", handle: "L7-health", newThings: "L8-socialisation", alone: "L11-alone", comeBack: "L11-alone", walk: "L10-exercise", calm: "L8-rewards"
};
const AVOID = { tellOff: 1, pushAway: 1 };
const types = (evs) => evs.filter((e) => e.k === "a").map((e) => e.d.split(":")[0]);
/* What to try next time at a moment: a choice on a card that went another way, then telling off, then toilet signs that
   went unanswered, then the careful carer's main reason for what it did. Returns { key, vars, lesson }. */
export function tipFor(m) {
  const yc = m.you.find((e) => e.k === "c"), cc = m.carer.find((e) => e.k === "c");
  if (cc) { const a = choice(cc.d), b = yc ? choice(yc.d) : null; if (!b || (b.card === a.card && b.option !== a.option && b.grade !== "best")) return { key: "decision", vars: { option: a.label }, lesson: a.lesson }; }
  if (types(m.you).some((x) => AVOID[x])) return { key: "calm", vars: {}, lesson: LESSON.calm };
  const tripped = types(m.you).some((x) => x === "takeOut" || x === "carryOut" || x === "nightTrip");
  if (!tripped && m.you.some((e) => e.k === "s" || e.k === "x") && types(m.carer).includes("takeOut")) return { key: "signal", vars: {}, lesson: LESSON.signal };
  const order = (w) => (["signal", "afterWake", "afterMeal", "afterPlay", "gap", "bedtime", "nightWake"].includes(w) ? 0 : w === "reward" || w === "proof" ? 2 : 1);
  const ca = m.carer.filter((e) => e.k === "a" && !types(m.you).includes(e.d.split(":")[0])).sort((a, b) => order(a.w) - order(b.w))[0];
  if (ca) { const w = WHY.includes(ca.w) ? ca.w : "other"; return { key: w, vars: {}, lesson: LESSON[w] || null }; }
  if (!m.carer.some((e) => e.k === "a") && m.you.some((e) => e.k === "a")) return { key: "letBe", vars: {}, lesson: null };
  return { key: "other", vars: {}, lesson: null };
}
const tipText = (tp) => t("replay.tip." + tp.key, tp.vars);

/* ---------- The open day ---------- */
const clockAt = (dd, dt) => hhmm(((dd.sm + dt) % 1440 + 1440) % 1440);
function openDay(id) {
  const raw = kept().find((d) => d && d.id === id) || kept()[kept().length - 1];
  const dd = raw ? readDay(raw) : null;
  if (!dd) { RP.id = null; RP.dd = null; RP.ms = []; RP.big = []; return null; }
  if (RP.id !== dd.id || RP.dd === null) {
    RP.id = dd.id; RP.dd = dd; RP.ms = moments(dd); RP.big = biggest(dd, RP.ms);
    RP.sel = RP.big.length ? RP.big[0].m.i : 0;
  }
  RP.sel = Math.max(0, Math.min(RP.ms.length - 1, RP.sel));
  return dd;
}
const laneSummary = (evs) => (evs.length ? evs.map(evText).join("; ") : t("replay.nothing"));
function valueText(dd, m) { return t("replay.slider_value", { time: clockAt(dd, m.t), you: laneSummary(m.you), carer: laneSummary(m.carer) }); }

/* ---------- The lanes ---------- */
const KIND = (e) => {
  if (e.k === "a") { const ty = e.d.split(":")[0]; return ty === "feed" ? "meal" : ty === "takeOut" || ty === "carryOut" || ty === "nightTrip" ? "trip" : "act"; }
  return { c: "dec", x: "acc", o: "out", n: "nap", u: "uns", l: "alone", s: "sig", v: "act" }[e.k] || "act";
};
const RANGE = { nap: 1, uns: 1, alone: 1 };
const pct = (dd, x) => Math.max(0, Math.min(100, (x / dd.len) * 100)).toFixed(2);
function laneHtml(dd, lane) {
  const marks = dd[lane].ev.map((e) => {
    const k = KIND(e);
    if (RANGE[k]) { const len = k === "alone" ? parseInt(e.d, 10) || 1 : +e.d || 1; return `<span class="rp-r rp-${k}" style="left:${pct(dd, e.t)}%;width:${Math.max(0.4, (len / dd.len) * 100).toFixed(2)}%"></span>`; }
    return `<span class="rp-m rp-${k}" style="left:${pct(dd, e.t)}%"></span>`;
  }).join("");
  const plan = lane === "you" && dd.plan != null ? `<span class="rp-plan" style="left:${pct(dd, dd.plan)}%"><i>${esc(t("replay.on_plan_short"))}</i></span>` : "";
  const n = dd[lane].smp.length;
  const bar = (v) => [1, 2.6, 4.2][v] || 1;
  const strip = dd[lane].smp.map((s, i) => `<rect class="rp-need${s.need}" x="${i}" y="${(4.4 - bar(s.need)).toFixed(1)}" width="1" height="${bar(s.need)}"/><rect class="rp-calm${s.calm}" x="${i}" y="5.6" width="1" height="${bar(s.calm)}"/>`).join("");
  return `<div class="rp-lane rp-lane-${lane}"><p class="rp-name">${esc(t(lane === "you" ? "replay.lane_you" : "replay.lane_carer"))}</p><div class="rp-track">${plan}${marks}</div><svg class="rp-strip" viewBox="0 0 ${n} 10" preserveAspectRatio="none" focusable="false">${strip}</svg></div>`;
}
function axisHtml(dd) {
  const out = [];
  for (let h = 0; h <= dd.len; h += 360) out.push(`<span style="left:${pct(dd, h)}%">${clockAt(dd, h)}</span>`);
  return `<div class="rp-axis">${out.join("")}</div>`;
}
const LEGEND = ["act", "trip", "meal", "out", "dec", "acc", "sig", "nap", "uns", "alone"];
function legendHtml() {
  return `<details class="rp-legend"><summary>${t("replay.legend_title")}</summary><ul>${LEGEND.map((k) => `<li><span class="rp-key ${RANGE[k] ? "rp-r" : "rp-m"} rp-${k}" aria-hidden="true"></span>${t("replay.legend." + k)}</li>`).join("")}</ul><p class="small">${t("replay.legend.strip")}</p></details>`;
}

/* ---------- The chosen moment ---------- */
const POSES = ["lieAsleep", "down", "squat", "stand", "trot", "sniff", "eat", "lieChew", "playBite", "play", "bow", "walk", "paw", "jumpUp", "sitWhine", "run", "crouch", "stiff", "wiggle", "sit", "carried"];
const poseText = (p) => t("replay.pose." + (POSES.includes(p) ? p : "stand"));
const ROOMS = ["kitchen", "living", "hall", "garden", "bedroom"];
const roomText = (r) => t("sim.ui.room." + (ROOMS.includes(r) ? r : "kitchen"));
const sigText = (id) => { const sg = D().signals[id]; return sg ? sg.caption : ""; };
function bodyHtml(dd, m) {
  const b = bodyAt(dd, m); if (!b) return "";
  const sig = b.signals.map(sigText).filter(Boolean);
  const warn = b.rung >= 3 ? `<p>${t("replay.body.worried")}</p>` : b.rung >= 1 ? `<p>${t("replay.body.uneasy")}</p>` : "";
  return `<dl class="rp-body"><dt>${t("replay.body.where")}</dt><dd>${esc(roomText(b.room))}</dd><dt>${t("replay.body.doing")}</dt><dd>${esc(poseText(b.pose))}</dd><dt>${t("replay.body.signs")}</dt><dd>${sig.length ? esc(sig.join(", ")) : t("replay.body.no_signs")}</dd></dl>${warn}`;
}
function nearestCarer(dd, m) {
  let best = null;
  for (const e of dd.carer.ev) if (e.k === "a" && Math.abs(e.t - m.t) <= 30 && (!best || Math.abs(e.t - m.t) < Math.abs(best.t - m.t))) best = e;
  return best;
}
function detailHtml(dd) {
  const m = RP.ms[RP.sel]; if (!m) return "";
  const df = difference(dd, m), onPlan = dd.plan != null && m.t >= dd.plan;
  const you = m.you.length ? `<ul>${m.you.map((e) => `<li>${esc(clockAt(dd, e.t))} ${esc(evText(e))}</li>`).join("")}</ul>${onPlan ? `<p class="small">${t("replay.d.your_plan")}</p>` : ""}` : `<p>${t("replay.d.you_none")}</p>`;
  let carer;
  if (m.carer.length) carer = `<ul>${m.carer.map((e) => { const w = carerWhy(e); return `<li>${esc(clockAt(dd, e.t))} ${esc(evText(e))}${w ? `<br><span class="small">${esc(w)}</span>` : ""}</li>`; }).join("")}</ul>`;
  else { const n = nearestCarer(dd, m); carer = n ? `<p>${esc(t("replay.d.near", { time: clockAt(dd, n.t), what: evText(n) }))}<br><span class="small">${esc(carerWhy(n))}</span></p>` : `<p>${t("replay.d.carer_none")}</p>`; }
  const row = (k) => `<tr><th scope="row">${t("replay.out." + k)}</th><td class="n">${df.you[k]}</td><td class="n">${df.carer[k]}</td></tr>`;
  const verdict = df.diff >= 5 ? "better_carer" : df.diff <= -5 ? "better_you" : "same";
  const tp = df.diff >= 5 && differs(m) ? tipFor(m) : null;
  return `<h2 class="h3" id="rp-detail-h" tabindex="-1">${esc(t("replay.detail_title", { time: clockAt(dd, m.t) }))}</h2>
    <h3>${t("replay.d.you")}</h3>${you}
    <h3>${t("replay.d.puppy")}</h3>${bodyHtml(dd, m)}
    <h3>${t("replay.d.carer")}</h3>${carer}
    <h3>${t("replay.d.outcome")}</h3><table class="rp-outcome"><caption class="sr-only">${t("replay.out.what")}</caption><thead><tr><td></td><th scope="col">${t("replay.lane_you")}</th><th scope="col">${t("replay.lane_carer")}</th></tr></thead><tbody>${["acc", "out", "uns", "urgent"].map(row).join("")}</tbody></table><p>${t("replay.out." + verdict)}</p>
    ${tp ? `<div class="rp-try"><h3>${t("replay.d.try")}</h3><p>${esc(tipText(tp))}${tp.lesson ? lessonLink(tp.lesson) : ""}</p></div>` : ""}`;
}

/* ---------- The screen ---------- */
export function replayHtml() {
  const st = S.sim, dd = st ? openDay(st.replayOpen) : null;
  const back = `<button class="btn ghost" data-rp="back">${RP.from === "result" ? t("replay.back_result") : t("replay.back")}</button>`;
  if (!dd || !RP.ms.length) return `<h1 class="h2" tabindex="-1">${t("replay.none_title")}</h1><div class="card"><p>${t("replay.none_text")}</p></div>${back}`;
  const m = RP.ms[RP.sel], cur = pct(dd, m.t);
  const big = RP.big.length ? `<ol class="rp-big">${RP.big.map((b) => `<li><p><b>${esc(clockAt(dd, b.m.t))}</b> ${esc(tipText(tipFor(b.m)))}</p><button class="btn ghost small-btn" data-rp-sel="${b.m.i}">${t("replay.show")}<span class="sr-only"> ${esc(clockAt(dd, b.m.t))}</span></button></li>`).join("")}</ol>` : `<p>${t("replay.big_none")}</p>`;
  const rows = RP.ms.map((x) => `<tr${x.i === RP.sel ? ' aria-current="true"' : ""} data-rp-row="${x.i}"><th scope="row">${esc(clockAt(dd, x.t))}</th><td>${esc(laneSummary(x.you))}</td><td>${esc(laneSummary(x.carer))}</td><td><button class="btn ghost small-btn" data-rp-sel="${x.i}">${t("replay.show")}<span class="sr-only"> ${esc(clockAt(dd, x.t))}</span></button></td></tr>`).join("");
  const motionOk = !reducedMotion();
  return `<h1 class="h2" tabindex="-1">${esc(t("replay.title", { n: dd.keyDay || 1 }))}</h1><p class="lede">${t("replay.lede")}</p>
    <div class="card" id="rp-big"><h2 class="h3">${t("replay.big_title")}</h2>${RP.big.length ? `<p class="small">${t("replay.big_note")}</p>` : ""}${big}</div>
    <div class="card" id="rp-timeline"><h2 class="h3" id="rp-tl-h">${t("replay.timeline_title")}</h2><p class="small" id="rp-tl-help">${t("replay.timeline_help")}</p>
      <div class="rp-lanes" id="rp-lanes" role="slider" tabindex="0" aria-label="${esc(t("replay.slider_label"))}" aria-describedby="rp-tl-help" aria-orientation="horizontal" aria-valuemin="1" aria-valuemax="${RP.ms.length}" aria-valuenow="${RP.sel + 1}" aria-valuetext="${esc(valueText(dd, m))}">
        <div class="rp-vis" aria-hidden="true">${axisHtml(dd)}${laneHtml(dd, "you")}${laneHtml(dd, "carer")}<span class="rp-cursor" id="rp-cursor" style="left:${cur}%"></span></div>
      </div>
      ${dd.plan != null ? `<p class="small">${esc(t("replay.on_plan", { time: clockAt(dd, dd.plan) }))}</p>` : ""}${legendHtml()}</div>
    <div class="card" id="rp-detail">${detailHtml(dd)}</div>
    <div class="card" id="rp-room"><h2 class="h3">${t("replay.room_title")}</h2><p class="small">${t("replay.room_note")}</p><div class="rp-scenes">${sceneHtml("you")}${sceneHtml("carer")}</div>
      <div class="rp-steps"><button class="btn ghost" data-rp="prev">${t("replay.earlier")}</button>${motionOk ? `<button class="btn ghost" data-rp="play" id="rp-play" aria-pressed="${RP.playing}">${RP.playing ? t("replay.pause") : t("replay.play")}</button>` : ""}<button class="btn ghost" data-rp="next">${t("replay.later")}</button></div>
      ${motionOk ? "" : `<p class="small">${t("replay.reduced")}</p>`}</div>
    <div class="card" id="rp-list"><h2 class="h3" id="rp-list-h">${t("replay.list_title")}</h2><div class="rp-table"><table aria-labelledby="rp-list-h"><thead><tr><th scope="col">${t("replay.list_time")}</th><th scope="col">${t("replay.lane_you")}</th><th scope="col">${t("replay.lane_carer")}</th><td></td></tr></thead><tbody>${rows}</tbody></table></div></div>
    ${back}`;
}

/* ---------- The room at the chosen moment ---------- */
function scenePose(lane) {
  const dd = RP.dd, m = RP.ms[RP.sel]; if (!dd || !m) return null;
  if (lane === "you") return bodyAt(dd, m);
  const s = sampleAt(dd, "carer", m.t);
  return s ? { room: dd.rooms[s.r] || "kitchen", pose: dd.poses[s.p] || "stand", rung: 0, signals: [] } : null;
}
function isNight(min) { const N = D().N, off = N.lightsOutMinute, on = N.lightsOnMinute; return off > on ? min >= off || min < on : min >= off && min < on; }
const laneName = (lane) => (lane === "you" ? t("replay.room_you") : t("replay.room_carer"));
function sceneLabel(lane, b) { return t("replay.room_pup", { who: laneName(lane), pose: poseText(b.pose), room: midSentence(roomText(b.room)) }); }
function sceneHtml(lane) {
  const b = scenePose(lane) || { room: "kitchen", pose: "stand" }, m = RP.ms[RP.sel], night = m ? isNight((RP.dd.sm + m.t) % 1440) : false;
  const rig = (puppyRig() || { svg: rigSvg }).svg(pupDog(), "");
  return `<figure class="rp-scene-w"><div class="sim-scene rp-scene" id="rp-scene-${lane}" role="img" aria-label="${esc(sceneLabel(lane, b))}"><div class="rp-bg">${roomBg(ROOMS.includes(b.room) ? b.room : "kitchen", { clock: { weather: {}, isNight: night } })}</div><div class="sim-pup rp-pup" id="rp-pup-${lane}">${rig}</div></div><figcaption class="small">${laneName(lane)}</figcaption></figure>`;
}
const LAYERS = (rung) => (rung >= 6 ? { ears: "back", tail: "tucked", eyes: "whale" } : rung >= 5 ? { ears: "back", tail: "tucked" } : rung >= 4 ? { ears: "back", tail: "low", weight: "back" } : {});
function poseView(b) {
  const sig = (b.signals || []).map((id) => { const sg = D().signals[id]; return sg ? { id, caption: sg.caption, durationSec: sg.durationSec } : null; }).filter(Boolean);
  return { pose: b.pose, layers: LAYERS(b.rung || 0), signals: sig, asleep: b.pose === "lieAsleep", behaviour: b.pose === "lieAsleep" ? "sleep" : "" };
}
function updateRoom() {
  const now = performance.now(), red = reducedMotion(), m = RP.ms[RP.sel];
  for (const lane of ["you", "carer"]) {
    const b = scenePose(lane), host = document.getElementById("rp-scene-" + lane); if (!b || !host) continue;
    host.setAttribute("aria-label", sceneLabel(lane, b));
    const bg = host.querySelector(".rp-bg"), room = ROOMS.includes(b.room) ? b.room : "kitchen", night = m ? isNight((RP.dd.sm + m.t) % 1440) : false, key = room + night;
    if (bg && bg.dataset.k !== key) { bg.innerHTML = roomBg(room, { clock: { weather: {}, isNight: night } }); bg.dataset.k = key; }
    const rig = RP.rigs.find((r) => r.lane === lane);
    if (rig) { rig.r.setReduced(red); rig.r.update(poseView(b), now, 4); rig.r.frame(now, red ? 1000 : 16); }
  }
}
function mountRoom() {
  RP.rigs = [];
  const ar = puppyRig(), red = reducedMotion();
  for (const lane of ["you", "carer"]) {
    const n = document.getElementById("rp-pup-" + lane); if (!n) continue;
    RP.rigs.push({ lane, r: ar ? ar.create(n, { reduced: red }) : new Rig(n, { reduced: red }) });
  }
  updateRoom();
  if (RP.raf) cancelAnimationFrame(RP.raf);
  RP.raf = 0;
  if (red) return;
  let last = performance.now();
  const frame = (now) => {
    RP.raf = 0;
    if (!document.getElementById("rp-room") || document.hidden) return;
    const dt = Math.min(100, now - last); last = now;
    const R = reducedMotion();
    for (const x of RP.rigs) { x.r.setReduced(R); x.r.frame(now, dt); }
    if (!R) RP.raf = requestAnimationFrame(frame);
  };
  RP.raf = requestAnimationFrame(frame);
}

/* ---------- Choosing a moment (keeps focus where it is; only the parts that change are redrawn) ---------- */
export function select(i, { focus } = {}) {
  const dd = RP.dd; if (!dd || !RP.ms.length) return;
  RP.sel = Math.max(0, Math.min(RP.ms.length - 1, i));
  const m = RP.ms[RP.sel];
  const sl = document.getElementById("rp-lanes");
  if (sl) { sl.setAttribute("aria-valuenow", String(RP.sel + 1)); sl.setAttribute("aria-valuetext", valueText(dd, m)); }
  const c = document.getElementById("rp-cursor"); if (c) c.style.left = pct(dd, m.t) + "%";
  if (sl && c) showCursor(sl, c);
  const d = document.getElementById("rp-detail"); if (d) d.innerHTML = detailHtml(dd);
  for (const r of document.querySelectorAll("[data-rp-row]")) { if (+r.dataset.rpRow === RP.sel) r.setAttribute("aria-current", "true"); else r.removeAttribute("aria-current"); }
  updateRoom();
  if (focus === "detail") { const h = document.getElementById("rp-detail-h"); if (h) { h.focus({ preventScroll: true }); h.scrollIntoView({ block: "nearest" }); } }
}
/* On a narrow screen the day scrolls sideways inside the timeline: keep the chosen moment in view. */
function showCursor(sl, c) {
  const x = c.offsetLeft, w = sl.clientWidth;
  if (x < sl.scrollLeft + 24 || x > sl.scrollLeft + w - 24) sl.scrollLeft = Math.max(0, x - w / 2);
}
export function step(n) { stopPlay(); select(RP.sel + n); }
export function onKey(e) {
  const k = e.key, last = RP.ms.length - 1;
  const to = k === "ArrowRight" || k === "ArrowUp" ? RP.sel + 1 : k === "ArrowLeft" || k === "ArrowDown" ? RP.sel - 1 : k === "Home" ? 0 : k === "End" ? last : k === "PageUp" ? RP.sel + 5 : k === "PageDown" ? RP.sel - 5 : null;
  if (to == null) return false;
  e.preventDefault(); stopPlay(); select(to);
  return true;
}
/* A tap or click on the lanes picks the moment nearest that time. */
export function pickAt(clientX) {
  const vis = document.querySelector("#rp-lanes .rp-track"); if (!vis || !RP.dd) return;
  const r = vis.getBoundingClientRect(), x = Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * RP.dd.len;
  let best = 0;
  RP.ms.forEach((m, i) => { if (Math.abs(m.t - x) < Math.abs(RP.ms[best].t - x)) best = i; });
  stopPlay(); select(best);
}
/* Play through the day: a moment every 1.6 s, never with reduced motion (then the buttons step through stills). */
export function togglePlay() {
  if (RP.playing) return stopPlay();
  if (reducedMotion()) return;
  RP.playing = true; playButton();
  RP.timer = setInterval(() => {
    if (!document.getElementById("rp-room") || document.hidden) return stopPlay();
    if (RP.sel >= RP.ms.length - 1) return stopPlay();
    select(RP.sel + 1);
  }, 1600);
}
export function stopPlay() { if (RP.timer) clearInterval(RP.timer); RP.timer = 0; if (RP.playing) { RP.playing = false; playButton(); } }
function playButton() { const b = document.getElementById("rp-play"); if (b) { b.textContent = RP.playing ? t("replay.pause") : t("replay.play"); b.setAttribute("aria-pressed", String(RP.playing)); } }

export function mount() { if (!RP.dd) return; mountRoom(); const sl = document.getElementById("rp-lanes"), c = document.getElementById("rp-cursor"); if (sl && c) showCursor(sl, c); }
export function unmount() { stopPlay(); if (RP.raf) cancelAnimationFrame(RP.raf); RP.raf = 0; RP.rigs = []; }

/* ---------- Ways in: the debrief and the result ---------- */
export function open(id, from) {
  const st = simS(); st.replayOpen = id; RP.from = from || "debrief"; RP.dd = null; RP.id = null; stopPlay();
  persist(true);
  go("simReplay");
}
export function back() { unmount(); go("trial"); }
function dayButtons(ids, cls) { return ids.map((d) => `<button class="btn ${cls}" data-rp-open="${esc(d.id)}">${esc(t("replay.entry_btn", { n: d.keyDay || 1 }))}</button>`).join(""); }
/* The card on the end-of-day summary, under the timeline. */
export function debriefEntry() {
  if ($("#rp-entry")) return;
  const id = currentDayId(), at = document.querySelector("#view > .card"); if (!id || !at) return;
  const seed = String(S.sim.seed >>> 0) + ":";
  const draw = () => {
    const ok = (d) => d && typeof d.id === "string", now = kept().find((d) => ok(d) && d.id === id), earlier = kept().filter((d) => ok(d) && d.id !== id && d.id.startsWith(seed));
    const host = $("#rp-entry"); if (!host) return;
    host.innerHTML = `<h3>${t("replay.entry_title")}</h3><p class="small">${t("replay.entry_text")}</p>${now ? dayButtons([now], "") : `<p class="small" role="status">${t("replay.preparing")}</p>`}${earlier.length ? `<p class="small">${t("replay.entry_earlier")}</p><div class="stack">${dayButtons(earlier, "ghost")}</div>` : ""}`;
  };
  at.insertAdjacentHTML("afterend", `<div class="card" id="rp-entry"></div>`);
  draw();
  if (!hasDay(id) && !RP.building) {
    RP.building = true;
    setTimeout(() => { try { recordDay(); } catch (e) { console.warn("Pawprentice: the day could not be recorded for its replay", e); } RP.building = false; draw(); }, 0);
  }
}
/* On the result: every key day of this trial still kept. */
export function resultEntry() {
  if ($("#rp-entry")) return;
  const seed = String(S.sim.seed >>> 0) + ":", days = kept().filter((d) => d && typeof d.id === "string" && d.id.startsWith(seed));
  const at = document.querySelector("#view > .card"); if (!days.length || !at) return;
  at.insertAdjacentHTML("afterend", `<div class="card" id="rp-entry"><h3>${t("replay.entry_result_title")}</h3><p class="small">${t("replay.entry_text")}</p><div class="stack">${dayButtons(days, "ghost")}</div></div>`);
}
/* For the tests and the console. */
export const replayView = { RP, recordDay, kept, moments, biggest, readDay, dayChars, tipFor, evText };
