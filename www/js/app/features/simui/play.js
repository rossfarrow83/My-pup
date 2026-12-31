/* The play screen (spec 6, 7, 8.4, 8.6, 8.8): the room and the puppy, the change line, the action bar and the
   card in front, driven by a requestAnimationFrame loop. The simulation steps on its own fixed timestep (one
   simulated minute at a time, at the Pace setting); the drawing runs every frame and only moves transforms.
   Nothing runs while the screen is hidden, paused, or showing a card.

   Every input method ends in doAct(), which calls sim.act() with the same commands, so the score never depends
   on how the player played (spec 7.2). */
import { midSentence, t } from "../../core/i18n.js";
import { registerScreenPart, screenPart, soundCue, whyLink } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { esc, focusKey, restoreFocus } from "../../core/ui.js";
import { puppyRig } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { SIM_DATA, hhmm, snapshotLearning } from "../sim/index.js";
import { announce, haptic, reducedMotion, tel } from "./feedback.js";
import { coachDone, coachHtml, hintHtml, hintsTick, noteInput, noteMark } from "./hints.js";
import { MOMENT_KEYS } from "./reminders.js";
import { Rig, rigSvg } from "./rig.js";
import { noiseCaption, objectsHtml, pupWidth, pupX, roomBg, roomName, roomsBarHtml, sceneKey, weatherHtml } from "./scene.js";
import { UI, canRewind, dayEndT, keyHint, liveEndT, liveMoments, liveNowT, persist, sim, simS, snapForUndo, undoInfo } from "./store.js";

/* Module state for the screen on show. Nothing here needs saving: the sim and S.sim hold the game. */
export const P = { raf: 0, last: 0, acc: 0, v: null, rig: null, key: "", x: 50, flip: false, ff: false, moment: null, training: null, walk: null, pick: null, frames: [], work: [], line: null, chips: [], usedMs: 0, wantBreak: false, breakAt: 0, wasAwake: false, menu: false, log: false, what: false, announced: "", cardShown: 0, ready: false, onDayEnd: null, onLiveDay: null };

const lessonNo = (id) => (SIM_DATA.events.lessonMap || {})[id] || null;
export const lessonLink = (id, plain) => { const n = lessonNo(id); return n ? whyLink("sim:" + id, plain) || ` <button class="btn ghost small-btn" data-lesson="${n}">${t("sim.ui.lesson_link", { n })}</button>` : ""; };

/* ---------- Clock ---------- */
const indicatorLevel = () => { const s = simS().settings.indicators; return s === "auto" ? undefined : s; };
export function view() { const m = sim(); return m ? m.getView({ indicators: indicatorLevel() }) : null; }
function rate(v) {
  const st = S.sim, U = UI();
  if (st.mode === "live") return 0;
  if (v && v.player.away) return U.napFastMinutesPerRealSecond / 1000;
  if (v && v.clock.isNight && !v.puppy.awakeAtNight) return U.nightFastMinutesPerRealSecond / 1000;
  if (P.ff && v && v.puppy.asleep) return U.napFastMinutesPerRealSecond / 1000;
  const k = { slow: "slow", fast: "fast" }[S.pace] || "normal";
  return U.simMinutesPerRealSecond[k] / 1000;
}
export function running() { const st = S.sim; return !!(st && st.phase === "play" && !st.paused && !P.training && !P.walk && !P.moment && !(P.v && P.v.decision) && !P.pick && !needsSession()); }
export const needsSession = () => S.sim.mode !== "live" && !S.sim.session;

/* ---------- The screen ---------- */
export function playHtml() {
  const st = simS(), m = sim(), v = (P.v = view());
  if (!m || !v) return "";
  const live = st.mode === "live";
  const head = `<div class="sim-status" id="sim-status">${statusInner(v)}</div>`;
  const scene = `<div class="sim-stage ${st.settings.leftHanded ? "lefty" : ""}" id="sim-stage">
    <div class="sim-scene" id="sim-scene" data-room="${esc(v.player.room)}"><div id="sim-room">${roomInner(v)}</div>
      <div class="sim-pup" id="sim-pup" role="button" tabindex="0" aria-label="${esc(pupLabel(v))}" style="width:${pupWidth(v.puppy)}px">${(puppyRig() || { svg: rigSvg }).svg(pupDog(), "")}<span class="sim-bubble" id="sim-bubble" aria-hidden="true" hidden></span></div>
      <div class="sim-caption" id="sim-caption" aria-hidden="true"></div>
      <div class="sim-tapwhat" id="sim-tapwhat" aria-hidden="true" hidden></div>
      <div class="sim-noise" id="sim-noise">${esc(noiseCaption(v))}</div>
      <div class="sim-away" id="sim-away" hidden></div>
    </div>
    <div id="sim-rooms">${roomsBarHtml(v)}</div></div>`;
  const line = `<div class="sim-line" id="sim-line" aria-hidden="true">${lineInner()}</div>`;
  const meters = `<div id="sim-meters">${metersInner(v)}</div>`;
  const help = `<div id="sim-help">${coachHtml(v)}${hintHtml()}</div>`;
  const overlay = overlayHtml(v);
  return `${head}${scene}${line}${help}${overlay}${meters}<div id="sim-bar" class="sim-bar ${st.settings.leftHanded ? "lefty" : ""} ${st.settings.oneHanded ? "onehand" : ""}">${barInner(v)}</div>
    <div class="sr-only" id="sim-live" role="status" aria-live="polite"></div><div class="sr-only" id="sim-alert" role="alert" aria-live="assertive"></div>
    ${live ? "" : `<div class="row sim-foot"><button class="btn ghost" data-sim="endDay">${t("sim.ui.end_day_now")}</button></div>`}`;
}

/* The engine's description already names the signals showing (sim.describe.*Signals). */
function pupLabel(v) { return v.puppy.describe; }

function statusInner(v) {
  const st = S.sim, c = v.clock;
  const day = st.mode === "live" ? t("sim.ui.live_day", { n: c.day }) : t("sim.ui.key_day", { n: c.keyDay || 1 });
  const weather = c.weather && c.weather.kind ? t("sim.ui.weather." + (["dry", "rain", "storm", "hot", "cold", "showers"].includes(c.weather.kind) ? c.weather.kind : "dry")) : "";
  const paused = st.mode !== "live" && st.paused ? `<span class="chip">${t("sim.ui.paused")}</span>` : "";
  const state = v.player.away ? t("sim.ui.state_away", { min: v.player.awayFor }) : c.isNight && !v.puppy.awakeAtNight ? t("sim.ui.state_night") : v.activity ? t("sim.ui.activity." + (["trip", "play", "training", "walk", "outing", "vet"].includes(v.activity.kind) ? v.activity.kind : "other"), { min: v.activity.endsIn }) : "";
  return `<div class="row sim-statusrow"><div class="grow"><div class="clock" id="sim-clock">${esc(c.time)}</div><p class="small">${esc(day)} · ${t("sim.ui.weeks_old", { w: c.ageWeeks })}${weather ? " · " + esc(weather) : ""} ${paused}</p>${state ? `<p class="small" id="sim-state">${esc(state)}</p>` : ""}</div>
    <div class="sim-tools">${st.mode === "live" ? "" : `<button class="btn ghost sq" data-sim="pause" aria-label="${st.paused ? t("sim.ui.resume") : t("sim.ui.pause")}" aria-keyshortcuts="Escape">${st.paused ? "▶" : "❚❚"}</button>`}
    <button class="btn ghost sq" data-sim="what" aria-label="${t("sim.ui.what_doing")}" aria-expanded="${P.what}">?</button>
    <button class="btn ghost sq" data-sim="log" aria-label="${t("sim.ui.puppy_log")}" aria-expanded="${P.log}">${t("sim.ui.log_short")}</button>
    <button class="btn ghost sq" data-sim="settings" aria-label="${t("sim.ui.play_settings")}">⚙</button></div></div>
    ${P.what ? `<p class="sim-what" id="sim-what">${esc(pupLabel(v))}</p>` : ""}${P.log ? logHtml(v) : ""}`;
}
function logHtml(v) {
  const L = v.log, ago = (m) => (m == null ? t("sim.ui.log_none") : m < 60 ? t("sim.ui.log_min", { m }) : t("sim.ui.log_hm", { h: Math.floor(m / 60), m: m % 60 }));
  return `<table class="sim-log"><tr><td>${t("sim.ui.log_wee")}</td><td class="n">${ago(L.lastWee)}</td></tr><tr><td>${t("sim.ui.log_poo")}</td><td class="n">${ago(L.lastPoo)}</td></tr><tr><td>${t("sim.ui.log_meal")}</td><td class="n">${ago(L.lastMeal)}</td></tr><tr><td>${t("sim.ui.log_trip")}</td><td class="n">${ago(L.lastTrip)}</td></tr><tr><td>${v.puppy.asleep ? t("sim.ui.log_asleep") : t("sim.ui.log_awake")}</td><td class="n">${ago(v.puppy.asleep ? L.asleepFor : L.awakeFor)}</td></tr><tr><td>${t("sim.ui.log_alone")}</td><td class="n">${ago(L.aloneToday)}</td></tr><tr><td>${t("sim.ui.log_accidents")}</td><td class="n">${L.accidentsToday}</td></tr></table>`;
}
function roomInner(v) {
  const room = v.player.room;
  return `${roomBg(room, v)}${weatherHtml(room, v)}<div class="sim-objs">${objectsHtml(room, v)}</div>`;
}
function metersInner(v) {
  const I = v.indicators;
  if (!I.meters) return "";
  return `<div class="meters sim-meters">${I.meters.map((m) => `<div class="meter"><span>${esc(m.label)}</span><div class="bar"><i class="${m.band === "high" || m.band === "now" ? "low" : ""}" style="width:${{ low: 25, medium: 55, high: 85, calm: 15, unsettled: 55, worried: 85 }[m.band] || 50}%"></i></div><em>${esc(t("sim.ui.band." + (["low", "medium", "high", "calm", "unsettled", "worried", "now"].includes(m.band) ? m.band : "medium")))}</em></div>`).join("")}</div>`;
}
function lineInner() {
  if (!P.line) return `<span class="small">${t("sim.ui.line_empty")}</span>`;
  return `<span>${esc(P.line)}</span>${P.chips.map((c) => `<span class="chip ${c.up ? "good" : "warn"}">${esc(c.text)}</span>`).join(" ")}`;
}

/* ---------- The action bar: the main commands, "Phone the vet" always first (spec 5.4, 7.8) ---------- */
/* On a short screen (43.75 lines of the browser's default text tall or less: 700 px at the usual 16 px, so a small
   phone or a browser's bars taking the height; and with large text, 1050 px at a 24 px default, 1400 px at 32 px) the
   bar would cover most of the room, its buttons and the coach's tip. There it keeps "Phone the vet" and one row: the
   first three commands (Yes! always among them) and More, which then starts with the rest of them. Every command is
   still a button, in the bar or in More, with its letter key, so nothing is out of reach by keyboard or screen reader.
   In a media query an em is the browser's default font size, so at the usual 16 px this is exactly the old 700 px. */
const SHORT = "(max-height: 43.75em)";
export const shortScreen = () => { try { return !!(window.matchMedia && matchMedia(SHORT).matches); } catch (e) { return false; } };
try { matchMedia(SHORT).addEventListener("change", () => { if (document.getElementById("sim-bar")) refresh(true); }); } catch (e) { /* old browser: the full bar */ }
function foldBar(rows) {
  const more = rows.findIndex((r) => r.includes('data-sim-act="more"'));
  if (!shortScreen() || more < 0 || rows.length <= 4) return { rows, rest: [] };
  const others = rows.filter((r, i) => i !== more), yes = others.findIndex((r) => r.includes('data-sim-act="mark"'));
  if (yes > 2) others.splice(2, 0, others.splice(yes, 1)[0]);
  return { rows: others.slice(0, 3).concat(rows[more]), rest: others.slice(3) };
}
const B = (act, label, key, cls = "", extra = "") => { const ks = keyHint(key); return `<button class="btn ${cls}" data-sim-act="${act}" ${ks ? `aria-keyshortcuts="${ks}"` : ""} ${extra}>${label}</button>`; };
function barInner(v) {
  const st = S.sim, a = new Set(v.actions), undo = undoInfo();
  const vet = B("phoneVet", t("sim.ui.act.phone_vet"), "V", "vet");
  if (needsSession()) return "";
  if (P.training) return `<div class="sim-acts">${trainingBar()}</div>`;
  if (P.walk) return `<div class="sim-acts">${walkBar()}</div>`;
  if (P.moment) return `${vet}<div class="sim-acts">${B("mark", t("sim.ui.act.yes"), "Space", "big-yes", 'data-yes="1"')}${B("reward", t("sim.ui.act.reward"), "R", "")}</div>`;
  if (v.decision) return vet;
  const rows = [];
  if (v.player.away) rows.push(B("comeBack", t("sim.ui.act.come_back")), B("ff", P.ff ? t("sim.ui.act.ff_off") : t("sim.ui.act.ff_on"), "", "ghost"));
  else if (v.clock.isNight) {
    if (v.puppy.awakeAtNight) rows.push(B("nightTrip", t("sim.ui.act.night_trip"), "O"), B("comfort", t("sim.ui.act.comfort")), B("ignoreCry", t("sim.ui.act.ignore_cry"), "", "ghost"), B("playAtNight", t("sim.ui.act.play_night"), "", "ghost"));
    else rows.push(`<p class="small grow">${t("sim.ui.night_asleep")}</p>`);
  } else if (v.activity && v.activity.kind === "play") rows.push(B("endPlay", t("sim.ui.act.drop_it"), "D"), B("mark", t("sim.ui.act.yes"), "Space", "big-yes"));
  else if (v.activity && v.activity.kind !== "trip") rows.push(`<p class="small grow">${t("sim.ui.busy")}</p>`);
  else {
    rows.push(B("takeOut", t("sim.ui.act.out"), "O", "", 'data-drag-to="garden"'), B("feed", t("sim.ui.act.feed"), "", "", 'data-drag="feed"'), B("mark", t("sim.ui.act.yes"), "Space", "big-yes", 'data-yes="1"'), B("reward", t("sim.ui.act.reward"), "R", "", 'data-drag="treat"'),
      B("stroke", t("sim.ui.act.stroke"), "S"), B("play", t("sim.ui.act.play"), "T", "", 'data-drag="ball"'), B("train", t("sim.ui.act.train"), "L", "", 'data-drag="lure"'), B("giveChew", t("sim.ui.act.chew"), "", "", 'data-drag="chew"'));
    if (a.has("interrupt")) rows.unshift(B("interrupt", t("sim.ui.act.interrupt"), "", "warnish"));
    if (v.world.visitor) rows.push(B("briefVisitor", t("sim.ui.act.brief_visitor")), B("stepIn", t("sim.ui.act.step_in")), B("giveSpace", t("sim.ui.act.give_space")), B("endVisit", t("sim.ui.act.end_visit"), "", "ghost"));
  }
  if (!v.player.away && !(v.clock.isNight && !v.puppy.awakeAtNight)) rows.push(B("more", t("sim.ui.act.more"), "", "ghost", `aria-expanded="${P.menu}"`));
  if (v.puppy.asleep && !v.clock.isNight && st.mode !== "live" && !v.player.away) rows.push(B("ff", P.ff ? t("sim.ui.act.ff_off") : t("sim.ui.act.ff_on"), "", "ghost"));
  if (undo) rows.push(B("undo", t("sim.ui.act.undo", { what: undo.label }), "Control+Z", "ghost undo"));
  if (canRewind()) rows.push(B("rewind", t("sim.ui.act.rewind"), "", "ghost"));
  const fold = foldBar(rows);
  return `${vet}<div class="sim-acts${fold.rest.length ? " folded" : ""}">${fold.rows.join("")}</div>${P.menu ? moreMenu(v, fold.rest) : ""}`;
}
function moreMenu(v, main = []) {
  const m = sim(), w = v.world, here = v.player.room, a = new Set(v.actions);
  const g = (title, items) => items.length ? `<div class="sim-group" role="group" aria-label="${esc(title)}"><h4>${esc(title)}</h4><div class="sim-acts">${items.join("")}</div></div>` : "";
  const respond = [B("ignore", t("sim.ui.act.ignore"), "", "ghost"), B("redirect", t("sim.ui.act.redirect"), "", "ghost"), B("giveSpace", t("sim.ui.act.give_space"), "", "ghost"), B("pat", t("sim.ui.act.pat"), "", "ghost")];
  if (a.has("tellOff")) respond.push(B("tellOff", t("sim.ui.act.tell_off"), "", "ghost"));
  const care = [B("water", t("sim.ui.act.water"), "", "ghost"), w.mat.down ? B("pickUpMat", t("sim.ui.act.pick_up_mat"), "", "ghost") : B("putMat", t("sim.ui.act.put_mat"), "", "ghost"),
    v.puppy.inCrate ? B("crateOpen", t("sim.ui.act.crate_open"), "", "ghost") : B("crateClose", t("sim.ui.act.crate_close"), "", "ghost"),
    B("tidy", t("sim.ui.act.tidy"), "", "ghost"), w.binOpen ? B("closeBin", t("sim.ui.act.close_bin"), "", "ghost") : "", B("radio", w.radioOn ? t("sim.ui.act.radio_off") : t("sim.ui.act.radio_on"), "", "ghost")].filter(Boolean);
  if (w.scentLeft.length) care.push(B("cleanEnzymatic", t("sim.ui.act.clean_enzyme"), "", "ghost"), B("cleanOrdinary", t("sim.ui.act.clean_ordinary"), "", "ghost"));
  const hz = w.hazards.filter((h) => !h.fixed && h.room === here).map((h) => B("fix:" + h.id, t("sim.ui.act.fix", { fix: h.fix }), "", "ghost"));
  const out = [m.s.flags.walkOk ? B("walk", t("sim.ui.act.walk"), "", "ghost") : B("carryOut", t("sim.ui.act.carry_out"), "", "ghost"), B("soundsPractice", t("sim.ui.act.sounds"), "", "ghost")]
    .concat(["calmAdults", "novelObjects", "appliances", "surfaces"].map((c) => B("expose:" + c, t("sim.ui.act.expose", { what: (m.D.socialCats.find((x) => x.id === c) || {}).label || c }), "", "ghost")));
  const handle = ["ears", "paws", "mouth"].map((x) => B("handle:" + x, t("sim.ui.act.handle." + x), "", "ghost"));
  const alone = [5, 15, 30].map((n) => B("leave:" + n, t("sim.ui.act.leave", { n }), "", "ghost"));
  const night = ["bedroom", "landing", "hall", "kitchen"].map((p) => B("bed:" + p, t("sim.ui.act.bed." + p), "", m.s.bed.place === p ? "sel ghost" : "ghost", `aria-pressed="${m.s.bed.place === p}"`));
  const carry = (v.clock.isNight ? [] : ["kitchen", "living", "hall"]).filter((r) => r !== v.puppy.room).map((r) => B("carry:" + r, t("sim.ui.act.carry_to", { room: midSentence(roomName(r)) }), "", "ghost"));
  return `<div class="sim-menu" id="sim-menu">${g(t("sim.ui.menu.main"), main)}${g(t("sim.ui.menu.respond"), respond)}${g(t("sim.ui.menu.care"), care.concat(hz))}${g(t("sim.ui.menu.carry"), carry)}${g(t("sim.ui.menu.out"), out)}${g(t("sim.ui.menu.handling"), handle)}${g(t("sim.ui.menu.alone"), alone)}${g(t("sim.ui.menu.night"), night)}</div>`;
}

/* ---------- Things in front of the room: the session question, pause, a card, a moment, training, a walk ---------- */
function overlayHtml(v) {
  const st = S.sim;
  if (needsSession()) return sessionHtml();
  if (v.decision) return cardHtml(v.decision);
  if (P.moment) return `<div class="card sim-moment" id="sim-moment"><h3>${t("sim.ui.moment_title")}</h3><p>${t("sim.ui.moment_body")}</p></div>`;
  if (P.training) return trainingHtml();
  if (P.walk) return walkHtml();
  if (st.mode !== "live" && st.paused) return `<div class="card sim-paused" id="sim-pausedcard"><p>${st.session && st.session.ended ? t("sim.ui.good_place_to_stop") : t("sim.ui.paused_body")}</p><div class="row"><button class="btn" data-sim="pause">${t("sim.ui.carry_on")}</button>${st.session && st.session.ended ? `<button class="btn ghost" data-sim="newSession">${t("sim.ui.new_session")}</button>` : ""}</div>${st.saveFailed ? `<div class="alert"><p>${t("sim.ui.save_failed")}</p><button class="btn ghost" data-sim="retrySave">${t("sim.ui.try_again")}</button></div>` : ""}</div>`;
  return "";
}
function sessionHtml() {
  const mins = UI().sessionMinutes;
  return `<div class="card sim-session" id="sim-session"><h3>${t("sim.ui.how_long")}</h3><p class="small">${t("sim.ui.how_long_note")}</p><div class="seg" role="group" aria-label="${t("sim.ui.how_long")}">${mins.map((m) => `<button class="btn opt" data-sim-session="${m}">${m ? t("sim.ui.minutes", { m }) : t("sim.ui.no_limit")}</button>`).join("")}</div></div>`;
}
function cardHtml(c) {
  const chosen = P.cardChoice;
  return `<section class="card sim-card" id="sim-card" aria-labelledby="sim-card-h"><h3 id="sim-card-h" tabindex="-1">${esc(c.title)}</h3><p>${esc(c.body)}</p>
    <div class="stack">${c.options.map((o) => `<button class="btn opt ${chosen === o.id ? "sel" : ""} ${o.phoneVet ? "vetopt" : ""}" data-sim-opt="${esc(o.id)}" aria-pressed="${chosen === o.id}">${esc(o.label)}${costText(o.costs)}</button>`).join("")}</div>
    ${chosen ? `<button class="btn" data-sim="choose">${t("sim.ui.choose_this")}</button>` : `<p class="small">${t("sim.ui.choose_hint")}</p>`}</section>`;
}
const costText = (c) => { if (!c) return ""; const p = []; if (c.money) p.push(t("sim.ui.cost_money", { n: c.money })); if (c.timeMin) p.push(t("sim.ui.cost_time", { n: c.timeMin })); return p.length ? `<span class="why">${esc(p.join(" · "))}</span>` : ""; };

/* ---------- Training (spec 7.4): lure, watch, mark the moment ---------- */
function trainingHtml() {
  const T = P.training, done = T.reps.length, n = UI().lure.reps;
  const dots = Array.from({ length: n }, (x, i) => `<span class="chip ${T.reps[i] ? (T.reps[i].res === "hit" ? "good" : "warn") : ""}">${i + 1}</span>`).join(" ");
  return `<div class="card sim-train" id="sim-train"><h3>${T.cue === "down" ? t("sim.ui.train_down_title") : t("sim.ui.train_sit_title")}</h3><p class="small">${t("sim.ui.train_how")}</p><div>${dots}</div><p class="sim-fb" id="sim-train-fb" aria-live="assertive">${esc(T.fb || "")}</p><p class="small">${t("sim.ui.train_count", { done, n })}</p></div>`;
}
function trainingBar() {
  return `${B("lure:sit", t("sim.ui.act.lure_sit"), "ArrowUp")}${B("lure:down", t("sim.ui.act.lure_down"), "ArrowDown")}${B("mark", t("sim.ui.act.yes"), "Space", "big-yes", 'data-yes="1"')}${B("trainDone", t("sim.ui.act.train_done"), "", "ghost")}`;
}
export function startTraining(cue) {
  const m = sim(), v = P.v;
  if (!m || !v || v.puppy.asleep) { setLine(t("sim.ui.train_asleep")); return; }
  if (v.activity && v.activity.kind !== "trip") { setLine(t("sim.reason.busy")); return; }
  P.training = { cue: cue || "sit", reps: [], phase: "wait", t0: 0, fb: t("sim.ui.train_start") };
  P.menu = false;
  rerender();
}
/* A lure is given (by drag or button). quality: "ok" | "tooFast" | "tooHigh". */
export function lure(cue, quality = "ok") {
  const T = P.training; if (!T || T.phase === "rising" || T.phase === "held") return;
  T.cue = cue;
  if (quality !== "ok") { T.fb = quality === "tooHigh" ? t("sim.ui.lure_too_high") : t("sim.ui.lure_too_fast"); T.phase = "wait"; P.rigOverride = quality === "tooHigh" ? "jumpUp" : "stand"; refreshTraining(); setTimeout(() => { P.rigOverride = null; }, 800); return; }
  const U = UI().lure, mul = S.sim.settings.timingAssist ? UI().timingAssistWindowMul : 1;
  T.phase = "rising"; T.fb = t("sim.ui.lure_watch"); T.marked = false;
  P.rigOverride = "stand"; P.rigLayers = { weight: "back" };
  const now = performance.now();
  T.t0 = now + U.sitAfterLureMs * mul;
  T.holdUntil = T.t0 + U.holdMs * mul;
  clearTimeout(T.timer);
  T.timer = setTimeout(() => { if (P.training !== T) return; T.phase = "held"; P.rigOverride = cue === "down" ? "down" : "sit"; P.rigLayers = null; T.timer = setTimeout(() => { if (P.training !== T) return; P.rigOverride = "stand"; T.phase = "after"; T.timer = setTimeout(() => { if (P.training === T && !T.marked) repDone(null); }, 1500 * mul); }, U.holdMs * mul); }, U.sitAfterLureMs * mul);
  refreshTraining();
}
function repDone(delaySec, early) {
  const T = P.training, hold = UI().lure.holdMs / 1000;
  const res = delaySec == null ? "missed" : early ? "early" : delaySec <= hold ? "hit" : "late";
  T.reps.push({ res, delaySec: delaySec == null ? hold + 2 : early ? hold + 0.5 : delaySec });
  T.fb = { hit: t("sim.ui.mark_hit"), early: t("sim.ui.mark_early"), late: t("sim.ui.mark_late"), missed: t("sim.ui.mark_missed") }[res];
  noteMark(res);
  tel("sim_mark", { result: res, timingAssist: !!S.sim.settings.timingAssist });
  T.phase = "wait"; P.rigOverride = "stand";
  if (T.reps.length >= UI().lure.reps) return finishTraining();
  refreshTraining();
}
/* Yes! during training: lands on whatever the puppy is doing at that instant (spec 7.4). */
function markTraining() {
  const T = P.training, now = performance.now(), lat = Math.min(UI().latencyMaxMs, S.sim.settings.latencyMs || 0), mul = S.sim.settings.timingAssist ? UI().timingAssistWindowMul : 1;
  if (T.phase === "wait") { T.fb = t("sim.ui.mark_nothing"); return refreshTraining(); }
  if (T.marked) return;
  T.marked = true; clearTimeout(T.timer);
  const d = (now - lat - T.t0) / 1000 / mul;
  haptic("mark");
  repDone(Math.max(0, d), d < -0.05);
}
export function finishTraining() {
  const T = P.training; if (!T) return;
  clearTimeout(T.timer);
  P.training = null; P.rigOverride = null; P.rigLayers = null;
  if (!T.reps.length) { rerender(); return; }
  const ds = T.reps.map((r) => r.delaySec).sort((a, b) => a - b), med = ds[Math.floor(ds.length / 2)];
  doAct({ type: "train", cue: T.cue, method: "lure", reps: T.reps.length, markerDelaySec: Math.round(med * 100) / 100 }, { label: t("sim.ui.act.train") });
  rerender();
}
function refreshTraining() { const n = document.getElementById("sim-train"); if (n) n.outerHTML = trainingHtml(); }

/* ---------- Walks and the lead (spec 7.7): six moments, each with a best call ---------- */
const WALK_MOMENTS = ["pullAhead", "sniffSpot", "chickenBone", "calmDog", "stiffDog", "pullAhead2"];
const WALK_BEST = { pullAhead: "tree", pullAhead2: "tree", sniffSpot: "sniff", chickenBone: "away", calmDog: "on", stiffDog: "away" };
function walkHtml() {
  const W = P.walk, mo = WALK_MOMENTS[W.i];
  return `<div class="card sim-walk" id="sim-walk"><h3>${t("sim.ui.walk_title")}</h3><div class="street"><div class="pave"></div><svg class="lead ${W.tight ? "tight" : ""}" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M8 20 Q50 ${W.tight ? 20 : 70} 92 60" stroke="${W.tight ? "#8C3B2A" : "#C8202F"}" stroke-width="3" fill="none"/></svg></div>
    <p class="cap" id="sim-walk-cap">${mo ? esc(t("sim.ui.walk." + mo)) : ""}</p><p class="sr-only" id="sim-lead-state">${W.tight ? t("sim.ui.lead_tight") : t("sim.ui.lead_loose")}</p><p class="sim-fb" aria-live="assertive">${esc(W.fb || "")}</p>
    <p class="small">${t("sim.ui.walk_count", { done: W.res.length, n: WALK_MOMENTS.length })}</p></div>`;
}
function walkBar() { return `${B("lead:tree", t("sim.ui.act.lead_tree"), "Space")}${B("lead:sniff", t("sim.ui.act.lead_sniff"), "F")}${B("lead:away", t("sim.ui.act.lead_away"), "A")}${B("lead:on", t("sim.ui.act.lead_on"))}`; }
export function startWalk() { P.walk = { i: 0, res: [], fb: "", tight: true, sniffs: 0 }; P.menu = false; P.rigOverride = "walk"; rerender(); }
export function leadCall(call) {
  const W = P.walk; if (!W) return;
  const mo = WALK_MOMENTS[W.i], ok = WALK_BEST[mo] === call;
  W.res.push(ok); if (call === "sniff") W.sniffs++;
  W.tight = mo && mo.startsWith("pull") && call !== "tree";
  if (W.tight) haptic("lead");
  W.fb = ok ? t("sim.ui.walk_good." + mo) : t("sim.ui.walk_try." + mo);
  W.i++;
  if (W.i >= WALK_MOMENTS.length) {
    const good = W.res.filter(Boolean).length; P.walk = null; P.rigOverride = null;
    doAct({ type: "walk", sniff: W.sniffs >= 1, quiet: true }, { label: t("sim.ui.act.walk") });
    rerender();
    setLine(t("sim.ui.walk_done", { good, n: WALK_MOMENTS.length }) + " " + (P.line || ""));
    return;
  }
  const n = document.getElementById("sim-walk"); if (n) n.outerHTML = walkHtml();
}

/* ---------- Acting ---------- */
const UNDOABLE = new Set(["feed", "carry", "giveChew", "openDoor", "closeDoor", "putMat", "pickUpMat", "water", "tidy", "crate", "radio", "closeBin", "bedPlace"]);
/* Runs one command, shows what changed and why, and records what telemetry needs. */
/* Other modules follow the player's commands with onAct(fn): fn(action, result) after each one (share.js counts a
   care action in an open live moment as answering it). */
const ACT_HOOKS = [];
export function onAct(fn) { ACT_HOOKS.push(fn); }
export function doAct(action, opts = {}) {
  const m = sim(); if (!m) return null;
  if (UNDOABLE.has(action.type)) snapForUndo(opts.label || action.type);
  const before = chipBase(m), cardId = P.v && P.v.decision ? P.v.decision.id : "";
  const r = m.act(action);
  noteInput();
  if (r.ok) coachDone(action.type);
  P.cardChoice = null;
  let line = r.line || "";
  if (!r.ok) line = t("sim.reason." + (["asleep", "notHome", "night", "busy", "alreadyFed", "notYet", "noVisitor", "notAway", "notAwake", "away", "noRoom", "notPlaying"].includes(r.reason) ? r.reason : "other")) + (r.line ? " " + r.line : "");
  if (action.type === "decide" && r.ok) { tel("sim_decision", { id: cardId, seconds: Math.round((Date.now() - (P.cardShown || Date.now())) / 1000), grade: (m.s.decisions[m.s.decisions.length - 1] || {}).grade || "" }); P.lastLesson = r.lesson || null; P.lastGood = /^(best|good)$/.test((m.s.decisions[m.s.decisions.length - 1] || {}).grade || ""); }
  if (action.type === "phoneVet") { const vc = m.s.vetCalls[m.s.vetCalls.length - 1]; tel("sim_vet_call", { situation: (vc && vc.card) || "none", needed: !!(vc && vc.needed) }); }
  P.chips = r.ok ? chipsFrom(before, chipBase(m)) : [];
  setLine(line || t("sim.ui.done." + (r.ok ? "ok" : "no")));
  if (r.ok) haptic(action.type === "mark" ? "mark" : action.type === "carry" || action.type === "takeOut" ? "drop" : "pickUp");
  for (const f of ACT_HOOKS) { try { f(action, r, opts); } catch (e) { /* a follower must never break play */ } }
  persist();
  refresh(true);
  return r;
}
/* Small chips for what changed (spec 6.4), only with indicators on. */
function chipBase(m) { const L = snapshotLearning(m); return { garden: L.habits.garden, door: L.habits["goToDoor|bladder"], mat: L.habits["settle|mat"], sit: L.habits["sit|cue"], mouth: L.habits.mouth, jump: L.habits.jumpUp, trust: m.s.trust, alone: L.aloneT, social: L.socialConfidence }; }
function chipsFrom(a, b) {
  const v = P.v; if (!v || v.indicators.level === "off") return [];
  const out = [];
  const add = (k, up, eps, good) => { const d = b[k] - a[k]; if (Math.abs(d) >= eps) out.push({ text: t("sim.ui.chip." + k) + (d > 0 ? " ↑" : " ↓"), up: (d > 0) === good }); };
  add("garden", 1, 0.005, true); add("door", 1, 0.005, true); add("mat", 1, 0.005, true); add("sit", 1, 0.005, true); add("mouth", 1, 0.005, false); add("jump", 1, 0.005, false); add("trust", 1, 0.5, true); add("alone", 1, 0.2, true); add("social", 1, 0.005, true);
  return out.slice(0, 3);
}
export function setLine(text) {
  P.line = String(text || "").replace(/<[^>]*>/g, "");
  const n = document.getElementById("sim-line"); if (n) n.innerHTML = lineInner() + (P.lastLesson ? lessonLink(P.lastLesson, P.lastGood) : "");
  P.lastLesson = null;
  announce(P.line);
  /* after the action's own redraw (doAct redraws the bar after this), before the next paint */
  if (n && typeof requestAnimationFrame === "function") requestAnimationFrame(lineInView);
}
/* The action bar sticks to the bottom of the screen (sim.css .sim-bar). On a phone the room, the rooms and the bar leave
   room for about one line of message above it, so a longer message went on under the bar and only its first line could
   be read. When a new message is (partly) under the bar, or above the top of the screen, scroll just enough to show all
   of it, at once (no smooth scrolling): the bar itself stays where it is. Only when the message changes, never on the
   minute-by-minute redraw, so it never fights the player's own scrolling. */
export function lineInView() {
  const n = document.getElementById("sim-line"), bar = document.getElementById("sim-bar");
  if (!n || !n.isConnected) return;
  let box = n.parentElement;
  while (box && box !== document.body && !(/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement;
  const sc = box && box !== document.body ? box : document.scrollingElement;
  if (!sc) return;
  const top = sc === document.scrollingElement ? 0 : sc.getBoundingClientRect().top;
  const r = n.getBoundingClientRect(), gap = 6;
  const bottom = bar && getComputedStyle(bar).position === "sticky" ? Math.min(bar.getBoundingClientRect().top, innerHeight) : sc === document.scrollingElement ? innerHeight : sc.getBoundingClientRect().bottom;
  let by = 0;
  if (r.top < top) by = r.top - gap - top;
  else if (r.bottom + gap > bottom) by = Math.min(r.bottom + gap - bottom, r.top - gap - top);   /* taller than the space: its start stays in view */
  if (by >= 1 || by <= -1) sc.scrollTop += by;
}

/* A tap on the puppy: what it is doing, over the room for a few seconds (no layout shift, so a second tap
   still lands on the puppy), and read out. */
export function tapWhat() {
  const n = document.getElementById("sim-tapwhat"), v = P.v; if (!n || !v) return;
  n.textContent = pupLabel(v); n.hidden = false;
  clearTimeout(P.tapT); P.tapT = setTimeout(() => { n.hidden = true; }, 4000);
  announce(pupLabel(v));
}

/* ---------- Updating the page ---------- */
/* Redrawing part of the screen would drop keyboard focus to the top of the page (2.4.3): it goes back to the same
   control if it is still there, else to the first control on the action bar. Only keyboard focus (:focus-visible):
   after a tap or a drag nothing is focused, so Space still marks the moment. */
const kbFocus = (a) => { try { return !!a && a !== document.body && a.matches(":focus-visible"); } catch (e) { return false; } };
function keepFocus(fn) {
  const a = document.activeElement, k = kbFocus(a) ? focusKey() : null, inBar = !!(k && a.closest && a.closest("#sim-bar"));
  try { fn(); } finally {
    const now = document.activeElement;
    if (k && !(now && now !== document.body && document.contains(now))) {
      restoreFocus(k);
      const f = inBar && !(document.activeElement && document.activeElement.closest && document.activeElement.closest("#sim-bar")) && document.querySelector("#sim-bar button:not([disabled])");
      if (f) f.focus({ preventScroll: true });
    }
  }
}
export function rerender() {
  const host = document.getElementById("sim-play");
  if (!host) return;
  keepFocus(() => {
    host.innerHTML = playHtml();
    P.key = ""; P.rig = null;
    mountRig();
    refresh(true);
  });
  if (P.onRerender) P.onRerender(); /* the gestures are wired again on the new elements (view.js sets this) */
}
function mountRig() {
  const n = document.getElementById("sim-pup");
  if (!n) return;
  const ar = puppyRig();   /* the animated puppy (animatedPuppy flag), or this rig */
  P.rig = ar ? ar.create(n, { reduced: reducedMotion() }) : new Rig(n, { reduced: reducedMotion() });
  P.rig.slow = S.sim.settings.timingAssist ? UI().timingAssistWindowMul : 1;
}
/* After every simulated minute and every action: the parts of the page that follow the sim. */
export function refresh(force) { keepFocus(() => refreshNow(force)); }
/* More of the house beside your room (bigRoom flag, features/bigroom; docs/bigroom.md): that module registers the screen
   part "simHouse", is called on every refresh with the view and what the room is drawn with, and returns the element
   the puppy is drawn in when the puppy is in the room it shows (else ""). Drawing only: nothing reaches the simulation.
   "simRefresh" lets it ask for a refresh when the window changes size. With nothing registered, nothing changes. */
const HOUSE = { roomBg, objectsHtml, weatherHtml, sceneKey, roomName };
registerScreenPart("simRefresh", (force) => { if (document.getElementById("sim-play")) refresh(force); });
function refreshNow(force) {
  const m = sim(); if (!m) return;
  const v = (P.v = view()), st = S.sim;
  const room = v.player.room, key = sceneKey(room, v);
  const set = (id, html) => { const n = document.getElementById(id); if (n && n.__h !== html) { n.innerHTML = html; n.__h = html; } };
  if (key !== P.key) { P.key = key; set("sim-room", roomInner(v)); const sc = document.getElementById("sim-scene"); if (sc) { sc.dataset.room = room; sc.dataset.night = v.clock.isNight ? "1" : "0"; } }
  /* The rooms bar after every minute, not only when the room is redrawn: its paw follows the puppy when it walks to
     another room while you stay put (set() changes nothing while the bar is the same). */
  set("sim-rooms", roomsBarHtml(v));
  set("sim-status", statusInner(v));
  set("sim-meters", metersInner(v));
  set("sim-noise", esc(noiseCaption(v)));
  if (force || !P.v0 || P.v0.decision !== !!v.decision || barKey(v) !== P.barKey) { P.barKey = barKey(v); const bar = document.getElementById("sim-bar"); if (bar) patchBar(bar, barInner(v)); }
  P.v0 = { decision: !!v.decision };
  set("sim-help", coachHtml(v) + hintHtml());
  const pup = document.getElementById("sim-pup"), near = screenPart("simHouse", v, room, HOUSE) || null;
  if (pup) {
    const visible = v.puppy.room === room || v.clock.isNight || !!near;
    const box = near || document.getElementById("sim-scene");
    if (box && pup.parentElement !== box) box.insertBefore(pup, near ? null : document.getElementById("sim-room").nextSibling);
    pup.hidden = !visible;
    const bub = document.getElementById("sim-bubble"), b = v.indicators.bubbles[0];
    pup.setAttribute("aria-label", pupLabel(v) + (b ? " " + b.text : ""));
    if (bub) { bub.hidden = !b && !(v.puppy.asleep && v.indicators.level !== "off"); bub.dataset.say = b ? b.text : v.puppy.asleep ? "z z" : ""; }   /* drawn by CSS (css/a11y.css): the label says what the puppy needs */
    if (P.rig) P.rig.update(Object.assign({}, v.puppy, P.rigOverride ? { pose: P.rigOverride, signals: [] } : {}, P.rigLayers ? { layers: Object.assign({}, v.puppy.layers, P.rigLayers) } : {}), performance.now(), UI().signalRepeatSeconds);
    P.xTarget = visible ? pupX(near ? v.puppy.room : v.clock.isNight ? "bedroom" : room, v) : P.x;
  }
  const away = document.getElementById("sim-away");
  if (away) { away.hidden = !v.player.away; if (v.player.away) away.textContent = t("sim.ui.you_are_out", { min: v.player.awayFor }); }
  /* Captions for body language: with "Describe body language", captions on at Full, or in Gentle. */
  const cap = document.getElementById("sim-caption");
  if (cap) { const show = (st.settings.describe || v.indicators.captions) && v.puppy.signals.length; cap.textContent = show ? v.puppy.signals.map((s) => s.caption).join(" · ") : ""; }
  const sigText = v.puppy.signals.map((s) => s.id).join(",");
  if (sigText !== P.announced) { P.announced = sigText; if (v.puppy.ladderRung >= 3 || v.indicators.bubbles.some((b) => b.id === "toilet")) announce(pupLabel(v), v.puppy.ladderRung >= 5); }
  if (v.decision && !P.cardShown) { P.cardShown = Date.now(); haptic("decision"); announce(v.decision.title, true); }
  if (!v.decision) P.cardShown = 0;
  soundCue("sim", v); /* room and puppy sounds (soundEngine flag) */
}
/* The action bar is drawn again whenever what it offers might change, which happens often while the day runs (the puppy
   falls asleep, wakes, starts something new). Replacing every button each time could swallow a tap that landed just
   as the bar was drawn again (pressed on the old button, released on the new one). So buttons that come out the same
   are kept, the very same elements, and only what changed is replaced; rows of buttons are matched the same way.
   A button the coaching or a hint is glowing carries sim-glow (added to the live button by hints.js, not drawn here),
   and one that has glowed keeps a class attribute the browser has written out again ("btn" where "btn " was drawn).
   Neither makes it a different button, or the very button the person is asked to press would be the one replaced on
   every redraw: buttons are compared with their class names as a set, without sim-glow. */
function patchBar(bar, html) {
  const tpl = document.createElement("template"); tpl.innerHTML = html;
  morph(bar, tpl.content);
}
const sameAttrs = (a, b) => a.attributes.length === b.attributes.length && [...a.attributes].every((x) => b.getAttribute(x.name) === x.value);
const LIVE_CLASSES = ["sim-glow"];
function plain(node) {
  if (node.nodeType !== 1) return node;
  const c = node.cloneNode(true);
  for (const x of [c, ...c.querySelectorAll("[class]")]) if (x.hasAttribute("class")) x.setAttribute("class", [...x.classList].filter((y) => !LIVE_CLASSES.includes(y)).join(" "));
  return c;
}
function morph(cur, next) {
  const pool = [...cur.childNodes], used = new Set(), out = [], seen = new Map();
  const asDrawn = (o) => { if (!seen.has(o)) seen.set(o, plain(o)); return seen.get(o); };
  for (const n of [...next.childNodes]) {
    const pn = plain(n);
    let k = pool.find((o) => !used.has(o) && asDrawn(o).isEqualNode(pn));
    if (!k && n.nodeType === 1 && n.tagName === "DIV") { k = pool.find((o) => !used.has(o) && o.nodeType === 1 && o.tagName === "DIV" && sameAttrs(o, n)); if (k) morph(k, n); }
    if (k) used.add(k);
    out.push(k || n);
  }
  out.forEach((node, i) => { if (cur.childNodes[i] !== node) cur.insertBefore(node, cur.childNodes[i] || null); });
  while (cur.childNodes.length > out.length) cur.removeChild(cur.lastChild);
}
const barKey = (v) => [shortScreen(), v.actions.join(), v.player.away, v.clock.isNight, v.puppy.awakeAtNight, v.puppy.asleep, v.activity && v.activity.kind, !!v.world.visitor, !!undoInfo(), canRewind(), P.ff, P.menu, !!P.moment, !!P.training, !!P.walk, S.sim.paused].join("|");

/* ---------- The frame loop ---------- */
export function startLoop() {
  if (P.raf) return;
  P.last = performance.now();
  const frame = (now) => {
    P.raf = 0;
    const host = document.getElementById("sim-play");
    if (!host || document.hidden || !S.sim || S.sim.phase !== "play") return;
    const dt = Math.min(250, now - P.last); P.last = now;
    P.frames.push(dt); if (P.frames.length > 600) P.frames.shift();
    const w0 = performance.now();
    tickClock(dt);
    drawFrame(now, dt);
    P.work.push(performance.now() - w0); if (P.work.length > 600) P.work.shift();
    P.raf = requestAnimationFrame(frame);
  };
  P.raf = requestAnimationFrame(frame);
}
export function stopLoop() { if (P.raf) cancelAnimationFrame(P.raf); P.raf = 0; }

function tickClock(dt) {
  const st = S.sim, m = sim(); if (!m) return;
  if (st.mode === "live") {
    const target = Math.min(liveNowT(), liveEndT());
    if (target > m.s.t) { m.step(Math.min(5, target - m.s.t)); afterMinute(); }
    if (m.s.t >= liveEndT() && P.onLiveEnd) P.onLiveEnd();
    hintsTick(P.v, dt);
    return;
  }
  if (!running()) { hintsTick(P.v, 0); return; }
  st.session.usedMs = (st.session.usedMs || 0) + dt;
  P.acc += dt * rate(P.v);
  let steps = 0;
  while (P.acc >= 1 && steps < 60) {
    P.acc -= 1; steps++;
    const r = m.step(1);
    if (afterMinute() || r.stoppedBy) { P.acc = 0; break; }
  }
  if (P.acc > 1) P.acc = 0;
  hintsTick(P.v, dt);
}
/* Checks after each simulated minute. Returns true when the clock should stop for something. */
function afterMinute() {
  const m = sim(), st = S.sim, s = m.s;
  const wasAwake = P.v && P.v.puppy.awakeAtNight;
  refresh();
  const v = P.v;
  /* A card stops the clock: draw it in front of the room now (refresh() only redraws the parts behind it). */
  if (v.decision) { persist(true); if (!document.getElementById("sim-card")) rerender(); return true; }
  if (v.puppy.awakeAtNight && !wasAwake) { haptic("urgent"); announce(t("sim.ui.night_waking"), true); }
  if (!v.puppy.asleep && P.ff) P.ff = false;
  /* A wee or poo outside with you there: the clock waits a moment so it can be marked and rewarded. */
  const lm = s.lastMoment;
  if (st.mode !== "live" && lm && lm.kind === "toilet" && lm.t === s.t && (v.player.room === v.puppy.room || (v.activity && v.activity.kind === "trip"))) {
    openMoment(); return true;
  }
  if (st.mode !== "live" && s.t >= dayEndT()) { persist(true); if (P.onDayEnd) P.onDayEnd(); return true; }
  if (st.mode === "live" && s.days.length && s.days[s.days.length - 1].endT === s.t && P.onLiveDay) P.onLiveDay();
  /* Session length (spec 8.4): stop at a natural break once the time is up. */
  if (st.session && st.session.budgetMs && st.session.usedMs >= st.session.budgetMs && !st.session.ended) {
    const natural = v.puppy.asleep || !!v.decision;
    if (!P.breakAt) P.breakAt = Date.now();
    if (natural || Date.now() - P.breakAt > UI().naturalBreakGraceSeconds * 1000) { st.session.ended = true; st.paused = true; P.breakAt = 0; tel("sim_session_end", { simMinutes: s.t - st.dayStartT, realSeconds: Math.round(st.session.usedMs / 1000), reason: natural ? "naturalBreak" : "timeUp" }); persist(true); rerender(); return true; }
  }
  persist();
  return false;
}
function openMoment() {
  const U = UI(), mul = S.sim.settings.timingAssist ? U.timingAssistWindowMul : 1;
  P.moment = { t0: performance.now(), until: performance.now() + U.momentWindowSeconds * 1000 * mul };
  P.rigOverride = "squat";
  haptic("urgent");
  rerender();
  P.moment.timer = setTimeout(() => closeMoment(), U.momentWindowSeconds * 1000 * mul + 400);
}
function closeMoment() { if (!P.moment) return; clearTimeout(P.moment.timer); P.moment = null; P.rigOverride = null; rerender(); }
/* Yes! or Reward during a moment: the delay is measured from when the wee started on screen. */
export function momentPress(kind) {
  const M = P.moment; if (!M) return false;
  const lat = Math.min(UI().latencyMaxMs, S.sim.settings.latencyMs || 0), mul = S.sim.settings.timingAssist ? UI().timingAssistWindowMul : 1;
  const d = Math.max(0, (performance.now() - lat - M.t0) / 1000 / mul);
  if (kind === "mark") { if (M.marked) return true; M.marked = true; doAct({ type: "mark", delaySec: Math.round(d * 100) / 100 }); tel("sim_mark", { result: d <= 1 ? "hit" : "late", timingAssist: !!S.sim.settings.timingAssist }); noteMark(d <= 1 ? "hit" : "late"); return true; }
  doAct(M.marked ? { type: "reward", kind: "treat" } : { type: "reward", kind: "treat", delaySec: Math.round(d * 100) / 100, marker: false });
  closeMoment();
  return true;
}
export function yes() {
  if (P.training) return markTraining();
  if (P.moment) return momentPress("mark");
  doAct({ type: "mark" }); haptic("mark");
}

/* Every frame: the puppy's parts and where it stands. Transforms only. */
function drawFrame(now, dt) {
  const pup = document.getElementById("sim-pup"); if (!pup || pup.hidden) return;
  const sc = pup.parentElement; if (!sc) return;   /* the room it is in: #sim-scene, or the one beside it (bigRoom) */
  const R = reducedMotion();
  if (P.rig) { P.rig.setReduced(R); P.rig.frame(now, dt); }
  if (P.pick) return;
  const target = P.xTarget == null ? 50 : P.xTarget;
  const k = R ? 1 : Math.min(1, dt / 500);
  const nx = P.x + (target - P.x) * k;
  const moving = Math.abs(target - P.x) > 0.6;
  if (moving) P.flip = target < P.x;
  P.x = nx;
  const w = sc.clientWidth || 360, pw = pup.offsetWidth || 90;
  /* kept inside the room: by the bed or the door on a narrow room (a phone with large text) the middle of the puppy
     at 12 % would put its nose or tail past the edge */
  const px = Math.round(Math.min(Math.max(0, w - pw), Math.max(0, (P.x / 100) * w - pw / 2)));
  const tf = `translate3d(${px}px,0,0)${P.flip ? " scaleX(-1)" : ""}`;
  if (pup.__tf !== tf) { pup.style.transform = tf; pup.__tf = tf; pup.classList.toggle("flipped", P.flip); }
  pup.classList.toggle("moving", moving && !R);
}

/* Frame timing for the performance check (spec 8.10) and sim_perf. */
export function frameStats() {
  const f = P.frames.slice().sort((a, b) => a - b); if (!f.length) return null;
  const fps = (ms) => Math.round(1000 / Math.max(1, ms));
  const w = P.work.slice().sort((a, b) => a - b), r2 = (x) => Math.round((x || 0) * 100) / 100;
  /* Frame rate from the gaps between frames; work is the script time per frame (clock, engine minutes, drawing). */
  return { frames: f.length, medianFps: fps(f[Math.floor(f.length / 2)]), p5Fps: fps(f[Math.floor(f.length * 0.95)]), workMedianMs: r2(w[Math.floor(w.length / 2)]), workP95Ms: r2(w[Math.floor(w.length * 0.95)]), workMaxMs: r2(w[w.length - 1]), nodes: document.querySelectorAll("#sim-play svg *").length };
}

/* ---------- Live mode: today's planned moments (spec 3.12), each with its window ---------- */
export function liveMomentsHtml() {
  const m = sim(); if (!m || S.sim.mode !== "live") return "";
  const now = m.s.t, list = liveMoments().filter((x) => x.t + x.windowMinutes >= now - 60).slice(0, 8);
  const done = new Set((S.sim.live.answered || []).map((a) => a.k + "@" + Math.floor(a.t / 1440)));
  const clock = (tt) => hhmm(((m.s.startMinute + tt) % 1440 + 1440) % 1440);
  return `<div class="card sim-today"><h3>${t("sim.ui.today_plan")}</h3><ul class="items">${list.map((x) => {
    const open = now >= x.t && now <= x.t + x.windowMinutes, past = now > x.t + x.windowMinutes, did = done.has(x.k + "@" + Math.floor(x.t / 1440));
    return `<li><span class="grow"><b>${esc(clock(x.t))}</b> ${esc(t("sim.ui.moment." + (MOMENT_KEYS.includes(x.k) ? x.k : "other")))}</span>${did ? `<span class="chip good">${t("sim.ui.done")}</span>` : open ? `<button class="btn" data-sim-moment="${esc(x.k)}">${t("sim.ui.do_it_now")}</button>` : past ? `<span class="chip">${t("sim.ui.missed")}</span>` : ""}</li>`;
  }).join("")}</ul><p class="small">${t("sim.ui.live_moments_note")}</p></div>`;
}
