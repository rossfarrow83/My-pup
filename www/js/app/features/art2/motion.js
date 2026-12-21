/* How the redrawn puppy and kitten move from one pose to the next (art2 flag). A small state machine, no drawing.

   Poses sit on three levels: standing (and everything done on four feet), sitting, and lying. A change that skips a
   level goes through the one between, as a real puppy does: it sits on the way down to lying and on the way back up,
   and lifts its head (lies awake) before it gets up from sleep. route(from, to) gives the poses on the way; each is
   shown for one transition (about a third of a second, slowed with the simulation's speed) as data-via on the <svg>,
   which features/art2/style.js draws over the clip. The clip itself (data-clip) is set at once, so everything that
   reads it (the room, the tests, "What is it doing?") sees the new pose straight away.

   With reduced motion there are no poses on the way: the new pose is simply there (pupanim's own short fade).

   Drawings that are rebuilt rather than updated (the Puppy tab's puppy after a trick) move the same way through
   morph.js, with onMove below. */
import { PuppyRig } from "../pupanim/rig.js";

/* 2 lying, 1 sitting, 0 standing; carried and anything unknown: no steps. */
const LEVEL = { settle: 2, sleep: 2, chew: 2, sit: 1, paw: 1, whine: 1 };
const STEP_MS = 320;

export function route(from, to) {
  if (!from || !to || from === to || from === "carried" || to === "carried") return [];
  const a = LEVEL[from] || 0, b = LEVEL[to] || 0, out = [];
  if (from === "sleep") out.push("settle");
  if (a === 2 && b === 0) out.push("sit");
  if (a === 0 && b === 2) { out.push("sit"); if (to === "sleep") out.push("settle"); }
  if (a === 1 && to === "sleep") out.push("settle");
  return out.filter((x, i) => x !== to && out.indexOf(x) === i);
}

/* Plays the steps as data-via, one after another; clears it at the end. Returns a function that cancels. */
export function playSteps(svg, steps, slow = 1) {
  let timer = 0, i = 0;
  const next = () => {
    if (i < steps.length) { svg.setAttribute("data-via", steps[i++]); timer = setTimeout(next, STEP_MS * slow); }
    else svg.removeAttribute("data-via");
  };
  if (steps.length) next(); else svg.removeAttribute("data-via");
  return () => { clearTimeout(timer); svg.removeAttribute("data-via"); };
}

/* The simulation's puppy: the animated rig, plus the poses on the way. */
export class Art2Rig extends PuppyRig {
  apply(now) {
    const before = this.shown["s|data-clip"];
    super.apply(now);
    const clip = this.shown["s|data-clip"], svg = this.svg;
    if (!svg || before == null || clip === before) return;
    if (this.cancelSteps) this.cancelSteps();
    this.cancelSteps = this.reduced ? null : playSteps(svg, route(before, clip), this._slow);
  }
}

/* For rebuilt drawings (morph.js): play the poses on the way too. */
export const onMove = (svg, from, to) => playSteps(svg, route(from, to));
