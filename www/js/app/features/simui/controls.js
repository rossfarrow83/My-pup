/* Controls (spec 7): gestures on the puppy and the room, buttons, keys. Every route ends in the same command,
   so nothing depends on how the player plays.
     Puppy: tap to ask what it is doing, double tap to pat, hold and move slowly to stroke, long-press then drag
            to carry it (drop on a room, the garden door, its bed or the mat). Snaps to a target within 32 px.
     Ball:  flick to throw, drag back and forth to tug. Bar items (bowl, treat, chew, ball): drag onto the room.
     Treat: in training, drag it up over the nose to lure a sit, or down to the floor for a down.
     Keys:  P puppy, O out, S stroke, T throw, G tug, D drop it, L lure, R reward, Space Yes!, V vet, Esc pause,
            Ctrl+Z undo, F sniff, A turn away, arrows lure. Every gesture also has a button (WCAG 2.5.7). */
import { S } from "../../core/state.js";
import { t } from "../../core/i18n.js";
import { announce, haptic, reducedMotion } from "./feedback.js";
import { noteDrop, noteInput } from "./hints.js";
import { P, doAct, finishTraining, leadCall, lure, momentPress, refresh, rerender, setLine, startTraining, startWalk, tapWhat, yes } from "./play.js";
import { UI, keysMode, persist, rewind, sim, undo } from "./store.js";

/* ---------- Commands from buttons, keys and gestures ---------- */
export function command(name) {
  const m = sim(), v = P.v; if (!m || !v) return;
  const [k, arg] = name.split(":");
  noteInput();
  switch (k) {
    case "takeOut": return doAct({ type: "takeOut", together: true }, { label: t("sim.ui.act.out") });
    case "feed": return doAct({ type: "feed" }, { label: t("sim.ui.act.feed") });
    case "mark": return yes();
    case "reward": if (P.moment) return momentPress("reward"); return doAct({ type: "reward", kind: "treat" });
    case "stroke": return doAct({ type: "stroke" });
    case "pat": return doAct({ type: "pat" });
    case "play": return doAct({ type: "play", kind: arg || "ball" });
    case "endPlay": return doAct({ type: "endPlay" });
    case "train": return startTraining("sit");
    case "lure": return lure(arg || "sit");
    case "trainDone": return finishTraining();
    case "giveChew": return doAct({ type: "giveChew", room: v.puppy.room }, { label: t("sim.ui.act.chew") });
    case "interrupt": return doAct({ type: "interrupt" });
    case "tellOff": return doAct({ type: "tellOff" });
    case "ignore": case "redirect": case "giveSpace": case "stepIn": case "briefVisitor": case "endVisit": case "comfort": case "ignoreCry": case "playAtNight": case "comeBack": case "phoneVet": case "water": case "tidy": case "closeBin": case "putMat": case "pickUpMat": case "soundsPractice": case "carryOut":
      return doAct({ type: k }, { label: t("sim.ui.undo_label") });
    case "nightTrip": return doAct({ type: "nightTrip", calm: true });
    case "radio": return doAct({ type: "radio", on: !v.world.radioOn }, { label: t("sim.ui.undo_label") });
    case "crateClose": return doAct({ type: "crate", door: "closed", minutes: 20 }, { label: t("sim.ui.undo_label") });
    case "crateOpen": return doAct({ type: "crate", door: "open" }, { label: t("sim.ui.undo_label") });
    case "cleanEnzymatic": return doAct({ type: "clean", product: "enzymatic" });
    case "cleanOrdinary": return doAct({ type: "clean", product: "ordinary" });
    case "fix": return doAct({ type: "fixHazard", hazard: arg });
    case "walk": return startWalk();
    case "lead": return leadCall(arg);
    case "expose": return doAct({ type: "expose", category: arg, intensity: 1, canRetreat: true, paired: true });
    case "handle": return doAct({ type: "handle", area: arg, treats: true, stopIfWorried: true });
    case "leave": return doAct({ type: "leave", minutes: +arg || 5, chew: true, lowKey: true });
    case "bed": return doAct({ type: "bedPlace", place: arg }, { label: t("sim.ui.undo_label") });
    case "carry": return doAct({ type: "carry", to: arg }, { label: t("sim.ui.undo_label") });
    case "more": P.menu = !P.menu; return refresh(true);
    case "ff": P.ff = !P.ff; return refresh(true);
    case "undo": if (undo()) { setLine(t("sim.ui.undone")); rerender(); } return;
    case "rewind": if (rewind()) { setLine(t("sim.ui.rewound")); rerender(); } return;
    default: return;
  }
}

/* Taps on things in the room. */
export function objectTap(obj) {
  const v = P.v; if (!v) return;
  const [k, arg] = obj.split(":");
  const w = v.world;
  switch (k) {
    case "bowl": return command("feed");
    case "water": return command("water");
    case "bin": return w.binOpen ? command("closeBin") : setLine(t("sim.ui.bin_shut"));
    case "gardenDoor": return doAct({ type: w.doors.gardenDoor ? "closeDoor" : "openDoor", door: "gardenDoor" }, { label: t("sim.ui.undo_label") });
    case "stairsGate": return doAct({ type: w.doors.stairsGate ? "closeDoor" : "openDoor", door: "stairsGate" }, { label: t("sim.ui.undo_label") });
    case "backDoor": return doAct({ type: "goTo", room: "kitchen" });
    case "chew": return command("giveChew");
    case "mat": return command("pickUpMat");
    case "ball": return command("play:ball");
    case "radio": return command("radio");
    case "bed": return v.puppy.inCrate ? command("crateOpen") : command("carry:kitchen");
    case "hazard": return command("fix:" + arg);
    case "item": return doAct({ type: "tidy", item: arg }, { label: t("sim.ui.undo_label") });
    default: return;
  }
}
export function roomTap(room) {
  const v = P.v; if (!v) return;
  if (room === "garden" && v.puppy.room !== "garden" && v.player.room === v.puppy.room && v.indicators.bubbles.some((b) => b.id === "toilet")) return command("takeOut");
  return doAct({ type: "goTo", room });
}

/* ---------- Gestures ---------- */
let suppress = false;
export const suppressed = () => suppress;
function hush() { suppress = true; setTimeout(() => { suppress = false; }, 0); }

/* Drop targets under a point, with snapping (spec 7.5). */
function dropTarget(x, y) {
  const snap = UI().snapPx;
  const sels = ["[data-sim-room]", '[data-sim-obj="gardenDoor"]', '[data-sim-obj="bed"]', '[data-sim-obj="mat"]', '[data-sim-obj="backDoor"]'];
  let best = null, bd = Infinity;
  for (const n of document.querySelectorAll(sels.join(","))) {
    const r = n.getBoundingClientRect();
    const dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom), d = Math.hypot(dx, dy);
    if (d <= snap && d < bd) { bd = d; best = n; }
  }
  return best;
}
function carryTo(n) {
  const v = P.v;
  if (!n) return false;
  if (n.dataset.simRoom) { const r = n.dataset.simRoom; if (r === "garden") command("takeOut"); else command("carry:" + r); return true; }
  const o = n.dataset.simObj;
  if (o === "gardenDoor") { command("takeOut"); return true; }
  if (o === "bed") { command("carry:kitchen"); return true; }
  if (o === "mat") { command("carry:" + v.world.mat.room); return true; }
  if (o === "backDoor") { command("carry:kitchen"); return true; }
  return false;
}

function pupGestures(pup) {
  let st = null, lastTap = -Infinity;   /* not 0: performance.now() can itself be under 350 ms just after the page loads */
  pup.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || P.training || P.walk) return;
    const U = UI(), hold = Math.max(U.holdMs.min, Math.min(U.holdMs.max, (S.sim.settings.holdMs || U.holdMs.default)));
    st = { x0: e.clientX, y0: e.clientY, t0: performance.now(), mode: "press", lastX: e.clientX, lastY: e.clientY, lastT: performance.now(), stroke: 0 };
    try { pup.setPointerCapture(e.pointerId); } catch (err) { /* old browser */ }
    st.timer = setTimeout(() => { if (st && st.mode === "press") startCarry(); }, hold);
  });
  function startCarry() {
    const v = P.v;
    if (!v || v.player.away || (v.clock.isNight && !v.puppy.awakeAtNight)) { st.mode = "none"; return; }
    st.mode = "carry"; P.pick = { x: st.lastX, y: st.lastY };
    P.rigOverride = "carried"; refresh();
    haptic("pickUp");
    document.body.classList.add("sim-carrying");
    announce(t("sim.ui.picked_up"));
  }
  pup.addEventListener("pointermove", (e) => {
    if (!st) return;
    const now = performance.now(), d = Math.hypot(e.clientX - st.x0, e.clientY - st.y0);
    const speed = Math.hypot(e.clientX - st.lastX, e.clientY - st.lastY) / Math.max(1, now - st.lastT);
    st.lastX = e.clientX; st.lastY = e.clientY; st.lastT = now;
    if (st.mode === "press" && d > UI().dragThresholdPx) { clearTimeout(st.timer); st.mode = speed < 0.5 ? "stroke" : "none"; }
    if (st.mode === "stroke") {
      st.stroke += speed < 0.8 ? Math.min(50, now - (st.prev || now)) : 0; st.prev = now;
      if (st.stroke >= UI().strokeSeconds * 1000) { st.stroke = 0; command("stroke"); }
    }
    if (st.mode === "carry") {
      const sc = document.getElementById("sim-scene"), r = sc.getBoundingClientRect(), pw = pup.offsetWidth;
      pup.style.transform = `translate3d(${Math.round(e.clientX - r.left - pw / 2)}px,${Math.round(e.clientY - r.bottom + 40)}px,0)`; pup.__tf = "";
      document.querySelectorAll(".sim-drop").forEach((n) => n.classList.remove("sim-drop"));
      const tg = dropTarget(e.clientX, e.clientY); if (tg) tg.classList.add("sim-drop");
    }
  });
  const end = (e) => {
    if (!st) return;
    clearTimeout(st.timer);
    const mode = st.mode; st = null;
    document.body.classList.remove("sim-carrying");
    document.querySelectorAll(".sim-drop").forEach((n) => n.classList.remove("sim-drop"));
    if (mode === "carry") {
      P.pick = null; P.rigOverride = null; hush();
      const ok = e.type === "pointerup" && carryTo(dropTarget(e.clientX, e.clientY));
      noteDrop(!ok);
      if (!ok) { setLine(t("sim.ui.put_down")); refresh(true); }
      return;
    }
    if (mode === "press" && e.type === "pointerup") {
      hush();
      const now = performance.now();
      if (now - lastTap < 350) { lastTap = -Infinity; command("pat"); return; }
      lastTap = now;
      tapWhat();
    }
  };
  pup.addEventListener("pointerup", end);
  pup.addEventListener("pointercancel", end);
  pup.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); P.what = !P.what; refresh(true); announce(P.v ? P.v.puppy.describe : ""); } });
}

/* Ball: flick to throw, back and forth to tug. A plain tap falls through to the button's click. */
/* Each point is timed by when the hand moved (the event's own timeStamp), not by when the page got round to it, and
   moves the browser merged into one event while the page was busy (getCoalescedEvents) each count. Timing by
   performance.now() in the handler missed a real quick flick after a stall: the whole move arrived as one point at one
   moment, so the last 90 ms held no distance and the speed read as nought. */
const evPoints = (ev) => { const c = ev.getCoalescedEvents ? ev.getCoalescedEvents() : []; return (c && c.length ? c : [ev]).map((x) => ({ x: x.clientX, y: x.clientY, t: x.timeStamp })); };
function ballGestures(scene) {
  scene.addEventListener("pointerdown", (e) => {
    const ball = e.target.closest('[data-sim-obj="ball"]'); if (!ball) return;
    const pts = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
    let flips = 0, dir = 0;
    try { ball.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
    const move = (ev) => {
      for (const p of evPoints(ev)) {
        const q = pts[pts.length - 1], d = Math.sign(p.x - q.x);
        if (d && dir && d !== dir && Math.abs(p.x - pts[0].x) > 6) flips++;
        if (d) dir = d;
        pts.push(p); if (pts.length > 30) pts.shift();
      }
    };
    const up = (ev) => {
      ball.removeEventListener("pointermove", move); ball.removeEventListener("pointerup", up); ball.removeEventListener("pointercancel", up);
      if (ev.type !== "pointerup") return;
      const last = pts[pts.length - 1], back = pts.find((p) => last.t - p.t <= 90) || pts[0];
      const v = Math.hypot(last.x - back.x, last.y - back.y) / Math.max(1, last.t - back.t);
      if (flips >= 3) { hush(); command("play:tug"); }
      else if (v >= UI().flickPxPerMs) { hush(); throwBall(ball, last.x - back.x); command("play:ball"); }
    };
    ball.addEventListener("pointermove", move); ball.addEventListener("pointerup", up); ball.addEventListener("pointercancel", up);
  });
}
function throwBall(ball, dx) {
  if (reducedMotion()) return;
  ball.animate([{ transform: "translate(0,0)" }, { transform: `translate(${dx > 0 ? 120 : -120}px,-60px)` }, { transform: `translate(${dx > 0 ? 180 : -180}px,0)` }], { duration: 600, easing: "ease-out" });
}

/* Training: drag a lure on the scene (spec 7.4). Up over the nose is a sit, down to the floor a down. */
function lureGestures(scene) {
  scene.addEventListener("pointerdown", (e) => {
    if (!P.training || e.target.closest("button")) return;
    const p0 = { x: e.clientX, y: e.clientY, t: performance.now() };
    let top = p0.y, len = 0, last = p0;
    const move = (ev) => { len += Math.hypot(ev.clientX - last.x, ev.clientY - last.y); last = { x: ev.clientX, y: ev.clientY }; top = Math.min(top, ev.clientY); };
    const up = (ev) => {
      scene.removeEventListener("pointermove", move); scene.removeEventListener("pointerup", up);
      const U = UI().lure, dy = ev.clientY - p0.y, dt = performance.now() - p0.t;
      if (Math.abs(dy) < 20) return;
      const cue = dy < 0 ? "sit" : "down";
      const q = len / Math.max(1, dt) > U.tooFastPxPerMs ? "tooFast" : cue === "sit" && p0.y - top > U.tooHighPx ? "tooHigh" : "ok";
      lure(cue, q);
    };
    scene.addEventListener("pointermove", move); scene.addEventListener("pointerup", up);
  });
}

/* Bar items dragged onto the room (as the old tray): bowl, treat, chew, ball, lure. */
function barDrag(bar) {
  bar.addEventListener("pointerdown", (e) => {
    const it = e.target.closest("[data-drag]"); if (!it) return;
    const x0 = e.clientX, y0 = e.clientY; let ghost = null;
    try { it.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
    const move = (ev) => {
      if (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < UI().dragThresholdPx) return;
      if (!ghost) { ghost = it.cloneNode(true); ghost.className = "item ghost-item"; ghost.removeAttribute("data-sim-act"); document.body.appendChild(ghost); }
      ghost.style.left = ev.clientX + "px"; ghost.style.top = ev.clientY + "px";
    };
    const up = (ev) => {
      it.removeEventListener("pointermove", move); it.removeEventListener("pointerup", up); it.removeEventListener("pointercancel", up);
      if (!ghost) return;
      ghost.remove(); hush();
      if (ev.type !== "pointerup") return;
      const sc = document.getElementById("sim-scene"), r = sc && sc.getBoundingClientRect();
      const inScene = r && ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom;
      noteDrop(!inScene);
      if (!inScene) { setLine(t("sim.ui.drop_hint")); return; }
      const k = it.dataset.drag;
      if (k === "feed") command("feed");
      else if (k === "treat") command("reward");
      else if (k === "chew") command(P.v && (P.v.puppy.behaviour === "mouth" || P.v.puppy.behaviour === "chew") ? "redirect" : "giveChew");
      else if (k === "ball") command("play:ball");
      else if (k === "lure") { startTraining(ev.clientY < y0 ? "sit" : "down"); }
      haptic("drop");
    };
    it.addEventListener("pointermove", move); it.addEventListener("pointerup", up); it.addEventListener("pointercancel", up);
  });
}

/* Wires the gestures on a freshly drawn play screen. */
export function wireGestures() {
  const pup = document.getElementById("sim-pup"), sc = document.getElementById("sim-scene"), bar = document.getElementById("sim-bar");
  if (pup && !pup.__wired) { pup.__wired = 1; pupGestures(pup); }
  if (sc && !sc.__wired) { sc.__wired = 1; ballGestures(sc); lureGestures(sc); }
  if (bar && !bar.__wired) { bar.__wired = 1; barDrag(bar); }
}

/* ---------- Keys (spec 7.3) ----------
   Escape, the arrow keys and Ctrl+Z always work. The character keys (the letters, and Space for Yes!) follow the
   "Letter keys" setting (WCAG 2.1.4 Character key shortcuts): "single" (the default: O, S, T...), "modifier" (only with
   Alt+Shift, read from the key's position so Option on a Mac works too) or "off" (use the buttons). */
export function onKey(e, togglePause) {
  const tag = (e.target && e.target.tagName) || "";
  if (/INPUT|TEXTAREA|SELECT/.test(tag)) return false;
  const k = e.key, onButton = tag === "BUTTON" && !(e.target.dataset && e.target.dataset.yes);
  if ((e.ctrlKey || e.metaKey) && (k === "z" || k === "Z")) { e.preventDefault(); command("undo"); return true; }
  if (e.ctrlKey || e.metaKey) return false;
  const mode = keysMode(), withMod = e.altKey && e.shiftKey;
  if (!e.altKey) {
    if (k === "Escape") { if (P.menu) { P.menu = false; refresh(true); } else togglePause(); return true; }
    if (P.training && (k === "ArrowUp" || k === "ArrowDown")) { e.preventDefault(); lure(k === "ArrowUp" ? "sit" : "down"); return true; }
  }
  if (mode === "off" || withMod !== (mode === "modifier") || (e.altKey && !withMod)) return false;
  const ch = mode === "modifier" ? (e.code === "Space" ? " " : /^Key[A-Z]$/.test(e.code || "") ? e.code.slice(3) : "") : k;
  if (ch === " " || ch === "Spacebar") { if (onButton && mode !== "modifier") return false; e.preventDefault(); if (P.walk) command("lead:tree"); else command("mark"); return true; }
  const map = { p: "focusPup", o: P.v && P.v.clock.isNight ? "nightTrip" : "takeOut", s: "stroke", t: "play:ball", g: "play:tug", d: "endPlay", l: P.training ? "lure:sit" : "train", r: "reward", v: "phoneVet", f: "lead:sniff", a: "lead:away" };
  const c = map[ch.toLowerCase()];
  if (!c) return false;
  if ((c === "lead:sniff" || c === "lead:away") && !P.walk) return false;
  e.preventDefault();
  if (c === "focusPup") { const n = document.getElementById("sim-pup"); if (n) { n.focus(); announce(P.v ? P.v.puppy.describe : ""); } return true; }
  command(c);
  persist();
  return true;
}
