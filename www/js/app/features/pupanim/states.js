/* What the animated puppy shows for each state the simulation can be in (docs/puppy-art-spec.md, "States").
   Pure data and two small functions, no DOM: the engine's getView().puppy goes in (pose, behaviour, layers, signals,
   asleep) and the rig's clip and layers come out. The poses themselves are drawn by CSS in style.js, keyed on the
   clip name, the layers and the signals.

   Clips (one base animation at a time):
     idle, walk, trot, zoomies, sniff, eat, chew, mouthy, play, bow, sit, paw, whine, settle, sleep, squat, cower,
     freeze, wag (happy, wiggly greeting), jump, carried.
   Layers (each one independent): ears, eyes, mouth, tail, wag (tail wag speed), weight, plus brow, dull, freeze.
   Signals (short-lived, on top): every body-language signal in content/en/sim/bodylang.json. */

export const CLIPS = ["idle", "walk", "trot", "zoomies", "sniff", "eat", "chew", "mouthy", "play", "bow", "sit", "paw", "whine", "settle", "sleep", "squat", "cower", "freeze", "wag", "jump", "carried"];

/* The engine's poses (bodylang.json items, behaviours.json "pose"), and the older drawings' pose names used on the
   Puppy tab (features/puppy/drawing.js dogBody: lie, happy, ...). */
export const POSE_CLIP = {
  stand: "idle", walk: "walk", trot: "trot", run: "zoomies", sniff: "sniff", eat: "eat", lieChew: "chew", playBite: "mouthy",
  play: "play", bow: "bow", sit: "sit", paw: "paw", sitWhine: "whine", down: "settle", lieAsleep: "sleep", squat: "squat",
  crouch: "cower", stiff: "freeze", wiggle: "wag", jumpUp: "jump", carried: "carried",
  lie: "settle", happy: "wag"
};

/* Each behaviour the engine picks (behaviours.json) and its clip. The pose decides (POSE_CLIP); this table is used
   only when a view carries a pose the rig does not know, and documents the mapping. */
export const BEHAVIOUR_CLIP = {
  sleep: "sleep", settle: "settle", toilet: "squat", goToDoor: "idle", goOut: "trot", circle: "sniff", eat: "eat", drink: "eat",
  seekFood: "sniff", chew: "chew", mouth: "mouthy", explore: "sniff", playAlone: "play", invitePlay: "bow", follow: "walk",
  seekAttention: "paw", cry: "whine", zoomies: "zoomies", hide: "cower", freeze: "freeze", greet: "wag", playWithYou: "play",
  training: "sit", carried: "carried", onWalk: "walk", away: "carried"
};

/* What each clip looks like when the view gives no layers (the Puppy tab, the practice room). */
const L = (ears, eyes, mouth, tail, wag = "none") => ({ ears, eyes, mouth, tail, wag, weight: "centred" });
export const CLIP_LAYERS = {
  idle: L("neutral", "soft", "relaxed", "neutral", "loose"), walk: L("neutral", "soft", "relaxed", "neutral", "loose"),
  trot: L("forward", "soft", "open", "neutral", "loose"), zoomies: L("back", "wide", "open", "high", "fast"),
  sniff: L("neutral", "soft", "closed", "neutral"), eat: L("neutral", "soft", "closed", "neutral"), chew: L("neutral", "soft", "closed", "neutral"),
  mouthy: L("forward", "wide", "open", "high", "fast"), play: L("forward", "soft", "open", "high", "fast"), bow: L("forward", "soft", "open", "high", "fast"),
  sit: L("forward", "soft", "relaxed", "neutral", "loose"), paw: L("forward", "soft", "open", "neutral", "loose"), whine: L("back", "wide", "closed", "low"),
  settle: L("neutral", "soft", "relaxed", "neutral"), sleep: L("neutral", "closed", "relaxed", "neutral"), squat: L("neutral", "soft", "closed", "neutral"),
  cower: L("flat", "wide", "tight", "tucked"), freeze: L("forward", "wide", "closed", "high"), wag: L("back", "soft", "open", "neutral", "fast"),
  jump: L("forward", "wide", "open", "high", "fast"), carried: L("neutral", "soft", "relaxed", "neutral")
};

/* Signals (bodylang.json "signals"): which layers each one changes while it shows. Its movement is in style.js
   ([data-sig~="id"] rules); SIGNAL_SHOWS says in words what changes, for the docs and the practice room. */
export const SIGNAL_FX = {
  yawnNotTired: { mouth: "open", eyes: "closed" }, yawnTired: { mouth: "open", eyes: "closed" },
  lipLick: {}, blink: {}, slowBlink: {}, headTurn: {}, bodyTurn: {}, crouchEarsBack: { ears: "back" }, pawLift: {},
  tailTucked: { tail: "tucked", wag: "none" }, whaleEye: { eyes: "whale" }, stiffen: { freeze: true },
  growl: { mouth: "growl", brow: true, freeze: true }, airSnap: { mouth: "open" }, noseDown: {}, restless: {}, circling: {},
  atDoor: { ears: "forward" }, whineSoft: { mouth: "tight" }, crying: { mouth: "open" }, looseWiggle: { wag: "fast" },
  playBow: { tail: "high", wag: "fast" }, grabbing: { mouth: "open", eyes: "wide" }, jumpingUp: {}, quietOffColour: { dull: true, wag: "none" }
};
export const SIGNAL_SHOWS = {
  yawnNotTired: "mouth opens wide, eyes close, head tips up", yawnTired: "a slower, bigger yawn",
  lipLick: "tongue flicks over the nose", blink: "quick blinks", slowBlink: "slow, heavy blinks", headTurn: "head turns away, eyes look back",
  bodyTurn: "whole body turns away", crouchEarsBack: "body lowers, ears back", pawLift: "front paw lifts", tailTucked: "tail tucks under",
  whaleEye: "whites of the eye show, head half turned", stiffen: "goes still: every movement stops", growl: "lip lifts, brow tightens, still",
  airSnap: "a quick snap at the air, away from anyone", noseDown: "nose to the floor", restless: "shifts from paw to paw",
  circling: "turns round and round", atDoor: "looks up at the door, ears forward", whineSoft: "nose up, mouth tight",
  crying: "nose up, mouth open", looseWiggle: "loose wiggle of the whole body", playBow: "front end down, back end up",
  grabbing: "wide eyes, mouth open, head darting", jumpingUp: "rears up on its back legs", quietOffColour: "quiet: head and tail low, a little faded"
};

const MOUTH = { relaxedOpen: "open", open: "open", closed: "closed", relaxed: "relaxed", tight: "tight", growl: "growl" };
const pick = (v, ok, d) => (ok.includes(v) ? v : d);

/* The clip for a view's puppy: its pose, else its behaviour, else idle. */
export const clipFor = (p) => POSE_CLIP[p && p.pose] || BEHAVIOUR_CLIP[p && p.behaviour] || "idle";

/* The layers to draw: the clip's own, the view's over them, then the signals playing now. */
export function layersFor(p, clip, active) {
  const base = CLIP_LAYERS[clip] || CLIP_LAYERS.idle, v = (p && p.layers) || {};
  const out = {
    ears: pick(v.ears, ["neutral", "forward", "back", "flat"], base.ears),
    eyes: pick(v.eyes, ["soft", "wide", "whale", "closed"], base.eyes),
    mouth: MOUTH[v.mouth] || base.mouth,
    tail: pick(v.tail, ["high", "neutral", "low", "tucked"], base.tail),
    wag: pick(v.tailWag, ["none", "loose", "fast"], base.wag),
    weight: pick(v.weight, ["centred", "back", "forward"], base.weight),
    brow: false, dull: false, freeze: clip === "freeze"
  };
  if (p && p.asleep) { out.eyes = "closed"; out.wag = "none"; }
  for (const id of active || []) Object.assign(out, SIGNAL_FX[id] || {});
  if (out.tail === "tucked") out.wag = "none";
  return out;
}
