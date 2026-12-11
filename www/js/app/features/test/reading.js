/* Test part 3: reading your dog. Tap at the first warning sign. */
import { pace } from "../../core/pace.js";
import { RENDER, onAfterRender, registerAction } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { $ } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { puppy } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";

export const CLIPS = [
  { title: "The hug", first: 2, after: "Calmly call the child away and give the puppy space. Teach children not to hug dogs.", frames: [
    { c: "The puppy is chewing a toy on the rug.", f: "happy" },
    { c: "A child comes in and sits down on the sofa.", f: "happy" },
    { c: "The child gets down and puts both arms around the puppy. It turns its head away.", f: "away", s: "Turning the head away" },
    { c: "The puppy licks its lips, then yawns.", f: "lick", s: "Lip licking and yawning" },
    { c: "It goes stiff. You can see the whites of its eyes.", f: "whale", s: "Stiff body, whites of the eyes showing" },
    { c: "It growls.", f: "growl", s: "Growling" },
    { c: "It snaps at the child’s arm.", f: "growl", s: "Snap" }] },
  { title: "The food bowl", first: 2, after: "Back away and let the puppy eat in peace. Do not take the bowl away to make a point. If the guarding continues, ask a qualified behaviourist.", frames: [
    { c: "The puppy is eating its dinner.", f: "happy" },
    { c: "You walk past on the far side of the room. It keeps eating at the same pace.", f: "happy" },
    { c: "You walk towards the bowl. The puppy starts eating faster.", f: "stiff", s: "Eating faster as you come closer" },
    { c: "It stops eating and freezes with its head over the bowl.", f: "stiff", s: "Freezing over the food" },
    { c: "It watches you from the corner of its eye.", f: "whale", s: "A hard sideways stare" },
    { c: "It growls.", f: "growl", s: "Growling" },
    { c: "You reach down and it snaps at your hand.", f: "growl", s: "Snap" }] },
  { title: "The game", first: 2, after: "End the game calmly before it boils over, then offer a chew or a nap. Overtired, overexcited puppies bite harder.", frames: [
    { c: "You are playing tug. The puppy’s body is loose and wiggly.", f: "happy" },
    { c: "It lets go, bows, and bounces back for more.", f: "happy" },
    { c: "The game speeds up. It starts grabbing your sleeve instead of the toy.", f: "hyper", s: "Grabbing clothes, not the toy" },
    { c: "It is jumping at you and the nips are getting harder.", f: "hyper", s: "Jumping up, harder nips" },
    { c: "It ignores the toy and cannot settle.", f: "hyper", s: "Too wound up to listen" },
    { c: "It bites down hard on your arm.", f: "growl", s: "Hard bite" }] }
];
export const RD_MAX = CLIPS.length * 5, RD_PASS = 10, RD_MS = 2600;
export let rdTimer = null;
export function rdEnd(pick) {
  const rd = S.test.rd, clip = CLIPS[rd.clip]; clearTimeout(rdTimer); rdTimer = null;
  const base = pick == null ? 0 : Math.max(1, 5 - (pick - clip.first));
  rd.picks[rd.clip] = pick; rd.scores[rd.clip] = Math.max(0, base - rd.early); rd.status = "review";
  save(); render(); $("#view").scrollTop = 0;
}
export function rdStep() {
  const rd = S.test.rd, clip = CLIPS[rd.clip];
  if (rd.status !== "run") return;
  if (rd.frame < clip.first) { rd.early++; const n = $("#rd-msg"); if (n) n.textContent = "Too early. Nothing has happened yet. That costs a point."; save(); return; }
  rdEnd(rd.frame);
}
export function rdTick() {
  const rd = S.test.rd, clip = CLIPS[rd.clip]; rd.frame++;
  if (rd.frame >= clip.frames.length - 1) return rdEnd(null);
  const fr = clip.frames[rd.frame], face = $("#rd-face"), cap = $("#rd-cap");
  if (face) face.innerHTML = puppy(pupDog(), fr.f);
  if (cap) cap.textContent = fr.c;
  save(); syncRd();
}
export function syncRd() {
  clearTimeout(rdTimer); rdTimer = null;
  if (S.view === "test" && S.test.rd.status === "run") rdTimer = setTimeout(rdTick, RD_MS * pace().m);
}
export function rdNext() {
  const rd = S.test.rd;
  if (rd.clip + 1 < CLIPS.length) { rd.clip++; rd.frame = 0; rd.early = 0; rd.status = "run"; return; }
  rd.score = rd.scores.reduce((s, n) => s + n, 0); const was = rd.passed; rd.passed = rd.score >= RD_PASS; rd.status = "done"; track("test_reading_done", { passed: !!rd.passed, score: rd.score });
  addXp(rd.score * 3 + (rd.passed && !was ? 50 : 0));
}
registerAction("rdstart", (d, b, e) => {
  S.test.rd = Object.assign(S.test.rd, { status: "run", clip: 0, frame: 0, early: 0, picks: [], scores: [] }); return RENDER;
}, { top: true });
registerAction("rdstep", (d, b, e) => {
  return rdStep();
});
registerAction("rdnext", (d, b, e) => {
  rdNext(); return RENDER;
}, { top: true });
onAfterRender(syncRd, 32);
