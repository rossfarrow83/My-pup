/* The animated puppy's poses and animations (animatedPuppy flag), as one stylesheet that index.js adds to the page
   when the flag is on, so nothing is fetched or applied with it off and the single-file build needs nothing extra.
   Transforms and opacity only. Every part turns around its own pivot (rig.js joints), so the numbers below are
   angles and small offsets; distances that depend on the art's proportions use the art's metrics (--pr-leg, --pr-hip:
   the hip's height above the ground, --pr-reach: hip to shoulder), so new art from an illustrator keeps working.

   .pr-j   a part's pose: set by data-clip (the clip), the layers (data-ears, -tail, -weight) and the signals
           (data-sig), with a transition between poses.
   .pr-c   a part's cycle: keyframes (legs, wag, breathing, bob, zzz) and signal movements.
   Rules come in this order, later ones winning: paint, layers, clips, cycles, signals, reduced motion, pausing.
   Signals and layers always win over the clip, because they are the body language the learner is reading. */
export const CSS = `
.pr{overflow:visible;--pr-slow:1;--pr-tempo:1;--pr-k:calc(var(--pr-slow) * var(--pr-tempo));--pr-line:#2A2018;--pr-p:.3s;--pr-a:0;--pr-bh:0}
.pr.pr-e-high{--pr-tempo:.85}.pr.pr-e-low{--pr-tempo:1.15}
.pr .pr-j,.pr .pr-c{transform-box:view-box;transform-origin:0 0}
.pr .pr-j{transition:transform calc(.34s * var(--pr-slow)) ease-in-out}
.pr .pr-v,.pr .pr-brow,.pr .pr-tongue-c,.pr .pr-zzz-c,.pr .pr-snap-c{transition:opacity calc(.16s * var(--pr-slow)) ease-in-out}

/* paint roles (docs/puppy-art-spec.md) */
.pr .pr-coat{fill:var(--pr-coat)}.pr .pr-light{fill:var(--pr-light)}.pr .pr-mark{fill:var(--pr-mark);visibility:hidden}.pr.pr-marks .pr-mark{visibility:visible}
.pr .pr-shade{fill:rgba(0,0,0,.2)}.pr .pr-inner{fill:#D98F96;opacity:.75}.pr .pr-ink{fill:#1B1B1B}.pr .pr-white{fill:#FFF}.pr .pr-pink{fill:#E8798F}.pr :not(g).pr-mouth{fill:#5A1F2A}
.pr .pr-inkline{fill:none;stroke:#1B1B1B;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.pr .pr-accent{fill:var(--pr-band);stroke:rgba(0,0,0,.25);stroke-width:1}.pr .pr-accentline{fill:none;stroke:var(--pr-collar);stroke-width:5;stroke-linecap:round}.pr .pr-gold{fill:#F2C230}
.pr .pr-shadowfill{fill:rgba(0,0,0,.14)}.pr .pr-ol{fill:none;stroke:var(--pr-line);stroke-width:3;stroke-linejoin:round}
.pr .pr-patfill{fill:var(--pr-pat)}.pr .pr-patline{stroke:var(--pr-pat);stroke-width:2.4;stroke-linecap:round}
.pr .pr-zline{fill:none;stroke:#4F6F96;stroke-width:2.2;stroke-linejoin:round;stroke-linecap:round}.pr .pr-fxline{stroke:var(--pr-line);stroke-width:3;stroke-linecap:round}
.pr .pr-halos{display:none}.pr .pr-halo{fill:none;stroke:#F1E8DA;stroke-width:6.5;stroke-linejoin:round}
/* the outline against the room: dark on light floors; light in the dark Puppy tab room; at night in the game room, where
   the floor is dimmed but the furniture can still be light, dark with a light halo outside it, so one of the two
   always stands out */
.sim-scene:has(.sim-dark) .pr .pr-halos,.sim-scene[data-night="1"][data-room="garden"] .pr .pr-halos{display:inline}
:root[data-theme="dark"] .scene .pr,.dark .scene .pr{--pr-line:#F1E8DA}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) .scene .pr{--pr-line:#F1E8DA}}
@media (forced-colors:active){.pr{forced-color-adjust:none}}

/* variants: eyes, mouth, brow, tongue, zzz, snap lines */
.pr .pr-v,.pr .pr-brow,.pr .pr-tongue-c,.pr .pr-zzz-c,.pr .pr-snap-c{opacity:0}
.pr[data-eyes="soft"] .pr-eyes-soft,.pr[data-eyes="wide"] .pr-eyes-wide,.pr[data-eyes="whale"] .pr-eyes-whale,.pr[data-eyes="closed"] .pr-eyes-closed{opacity:1}
.pr[data-mouth="closed"] .pr-mouth-closed,.pr[data-mouth="relaxed"] .pr-mouth-relaxed,.pr[data-mouth="open"] .pr-mouth-open,.pr[data-mouth="tight"] .pr-mouth-tight,.pr[data-mouth="growl"] .pr-mouth-growl{opacity:1}
.pr[data-brow="1"] .pr-brow{opacity:1}
.pr[data-clip="sleep"] .pr-zzz-c{opacity:1}

/* ---------- layers ---------- */
.pr[data-ears="forward"] .pr-earNear,.pr[data-ears="forward"] .pr-earFar{transform:rotate(-12deg)}
.pr[data-ears="back"] .pr-earNear,.pr[data-ears="back"] .pr-earFar{transform:rotate(20deg)}
.pr[data-ears="flat"] .pr-earNear,.pr[data-ears="flat"] .pr-earFar{transform:rotate(34deg) translate(1px,-1px)}
.pr.pr-ear-bat[data-ears="forward"] .pr-earNear,.pr.pr-ear-rose[data-ears="forward"] .pr-earNear,.pr.pr-ear-bat[data-ears="forward"] .pr-earFar,.pr.pr-ear-rose[data-ears="forward"] .pr-earFar{transform:rotate(8deg)}
.pr.pr-ear-bat[data-ears="back"] .pr-earNear,.pr.pr-ear-rose[data-ears="back"] .pr-earNear,.pr.pr-ear-bat[data-ears="back"] .pr-earFar,.pr.pr-ear-rose[data-ears="back"] .pr-earFar{transform:rotate(-26deg)}
.pr.pr-ear-bat[data-ears="flat"] .pr-earNear,.pr.pr-ear-rose[data-ears="flat"] .pr-earNear,.pr.pr-ear-bat[data-ears="flat"] .pr-earFar,.pr.pr-ear-rose[data-ears="flat"] .pr-earFar{transform:rotate(-58deg) translate(2px,4px)}
.pr[data-tail="high"] .pr-tail{transform:rotate(26deg)}
.pr[data-tail="low"] .pr-tail{transform:rotate(-58deg)}
.pr[data-tail="tucked"] .pr-tail{transform:rotate(-118deg) translate(2px,2px)}
.pr[data-weight="back"] .pr-wt{transform:translateX(-2px)}
.pr[data-weight="forward"] .pr-wt{transform:translateX(2px)}

/* ---------- clips: the pose of each ---------- */
.pr[data-clip="sit"] .pr-all,.pr[data-clip="paw"] .pr-all,.pr[data-clip="whine"] .pr-all{transform:translateY(calc(var(--pr-hip) * .4px))}
.pr[data-clip="sit"] .pr-lean,.pr[data-clip="paw"] .pr-lean,.pr[data-clip="whine"] .pr-lean{transform:rotate(-24deg)}
.pr[data-clip="sit"] .pr-legBackNear,.pr[data-clip="sit"] .pr-legBackFar,.pr[data-clip="paw"] .pr-legBackNear,.pr[data-clip="paw"] .pr-legBackFar,.pr[data-clip="whine"] .pr-legBackNear,.pr[data-clip="whine"] .pr-legBackFar{transform:rotate(-40deg) scale(1,.5)}
.pr[data-clip="sit"] .pr-legFrontNear,.pr[data-clip="sit"] .pr-legFrontFar,.pr[data-clip="paw"] .pr-legFrontFar,.pr[data-clip="whine"] .pr-legFrontNear,.pr[data-clip="whine"] .pr-legFrontFar{transform:rotate(24deg) scale(1,1.02)}
.pr[data-clip="paw"] .pr-legFrontNear{transform:rotate(-48deg) scale(1,.85)}
.pr[data-clip="sit"] .pr-head,.pr[data-clip="paw"] .pr-head{transform:rotate(18deg)}
.pr[data-clip="whine"] .pr-head{transform:rotate(4deg) translate(-1px,-2px)}
.pr[data-clip="settle"] .pr-all,.pr[data-clip="sleep"] .pr-all,.pr[data-clip="chew"] .pr-all{transform:translateY(calc(var(--pr-hip) * .66px))}
.pr[data-clip="settle"] .pr-legBackNear,.pr[data-clip="settle"] .pr-legBackFar,.pr[data-clip="sleep"] .pr-legBackNear,.pr[data-clip="sleep"] .pr-legBackFar,.pr[data-clip="chew"] .pr-legBackNear,.pr[data-clip="chew"] .pr-legBackFar{transform:rotate(-78deg) scale(1,.5)}
.pr[data-clip="settle"] .pr-legFrontNear,.pr[data-clip="settle"] .pr-legFrontFar,.pr[data-clip="sleep"] .pr-legFrontNear,.pr[data-clip="sleep"] .pr-legFrontFar,.pr[data-clip="chew"] .pr-legFrontNear,.pr[data-clip="chew"] .pr-legFrontFar{transform:rotate(-82deg) scale(1,.72)}
.pr[data-clip="settle"] .pr-head{transform:translate(0,3px) rotate(4deg)}
.pr[data-clip="sleep"] .pr-head{transform:translate(-1px,calc(var(--pr-hip) * .14px)) rotate(17deg)}
.pr[data-clip="chew"] .pr-head{transform:translate(2px,4px) rotate(10deg)}
.pr[data-clip="bow"] .pr-lean{transform:rotate(15deg)}
.pr[data-clip="bow"] .pr-legFrontNear,.pr[data-clip="bow"] .pr-legFrontFar{transform:rotate(-66deg) scale(1,.66)}
.pr[data-clip="bow"] .pr-legBackNear,.pr[data-clip="bow"] .pr-legBackFar{transform:rotate(-15deg)}
.pr[data-clip="bow"] .pr-head{transform:rotate(-14deg) translate(-2px,-1px)}
.pr[data-clip="squat"] .pr-all{transform:translateY(calc(var(--pr-hip) * .26px))}
.pr[data-clip="squat"] .pr-lean{transform:rotate(-12deg)}
.pr[data-clip="squat"] .pr-legBackNear,.pr[data-clip="squat"] .pr-legBackFar{transform:rotate(-30deg) scale(1,.66)}
.pr[data-clip="squat"] .pr-legFrontNear,.pr[data-clip="squat"] .pr-legFrontFar{transform:rotate(12deg)}
.pr[data-clip="cower"] .pr-all{transform:translateY(calc(var(--pr-hip) * .34px))}
.pr[data-clip="cower"] .pr-lean{transform:rotate(-3deg)}
.pr[data-clip="cower"] .pr-legBackNear,.pr[data-clip="cower"] .pr-legBackFar{transform:rotate(-26deg) scale(1,.66)}
.pr[data-clip="cower"] .pr-legFrontNear,.pr[data-clip="cower"] .pr-legFrontFar{transform:rotate(-18deg) scale(1,.72)}
.pr[data-clip="cower"] .pr-head{transform:translate(-4px,7px) rotate(12deg)}
.pr[data-clip="freeze"] .pr-lean{transform:rotate(-3deg)}
.pr[data-clip="freeze"] .pr-head{transform:translate(2px,-2px) rotate(-5deg)}
.pr[data-clip="sniff"] .pr-head,.pr[data-clip="eat"] .pr-head{transform:translate(-2px,calc(var(--pr-hip) * .5px)) rotate(36deg)}
.pr[data-clip="mouthy"] .pr-head{transform:translate(3px,3px) rotate(9deg)}
.pr[data-clip="play"] .pr-lean{transform:rotate(-4deg)}
.pr[data-clip="play"] .pr-head{transform:rotate(-6deg)}
.pr[data-clip="trot"] .pr-lean,.pr[data-clip="zoomies"] .pr-lean{transform:rotate(3deg)}
.pr[data-clip="zoomies"] .pr-head{transform:translate(2px,2px) rotate(6deg)}
.pr[data-clip="jump"] .pr-all{transform:translateY(-2px)}
.pr[data-clip="jump"] .pr-lean{transform:rotate(-40deg)}
.pr[data-clip="jump"] .pr-legFrontNear,.pr[data-clip="jump"] .pr-legFrontFar{transform:rotate(-34deg) scale(1,.92)}
.pr[data-clip="jump"] .pr-legBackNear,.pr[data-clip="jump"] .pr-legBackFar{transform:rotate(36deg)}
.pr[data-clip="jump"] .pr-head{transform:rotate(30deg)}
.pr[data-clip="carried"] .pr-all{transform:translateY(-14px)}
.pr[data-clip="carried"] .pr-legBackNear,.pr[data-clip="carried"] .pr-legBackFar,.pr[data-clip="carried"] .pr-legFrontNear,.pr[data-clip="carried"] .pr-legFrontFar{transform:rotate(8deg) scale(1,.9)}
.pr[data-clip="carried"] .pr-ground{opacity:.35;transform:scale(.7,1)}
.pr .pr-ground{transition:transform calc(.34s * var(--pr-slow)),opacity calc(.34s * var(--pr-slow))}

/* ---------- cycles ---------- */
.pr[data-clip="walk"]{--pr-legs:pr-swing;--pr-a:14;--pr-p:.32s;--pr-bob:pr-bob;--pr-bh:1.2}
.pr[data-clip="trot"]{--pr-legs:pr-swing;--pr-a:22;--pr-p:.2s;--pr-bob:pr-bob;--pr-bh:2}
.pr[data-clip="zoomies"]{--pr-legs:pr-swing;--pr-a:30;--pr-p:.14s;--pr-bob:pr-bob;--pr-bh:3}
.pr[data-clip="sniff"]{--pr-legs:pr-swing;--pr-a:6;--pr-p:.5s}
.pr[data-clip="play"]{--pr-legs:pr-swing;--pr-a:16;--pr-p:.22s;--pr-bob:pr-bob;--pr-bh:4}
.pr[data-clip="mouthy"]{--pr-legs:pr-swing;--pr-a:8;--pr-p:.25s}
.sim-pup.moving .pr[data-clip="idle"],.sim-pup.moving .pr[data-clip="wag"]{--pr-legs:pr-swing;--pr-a:13;--pr-p:.3s;--pr-bob:pr-bob;--pr-bh:1.2}
.pr .pr-legBackNear-c,.pr .pr-legFrontFar-c{animation:var(--pr-legs,none) calc(var(--pr-p) * var(--pr-k)) ease-in-out infinite alternate}
.pr .pr-legBackFar-c,.pr .pr-legFrontNear-c{animation:var(--pr-legs,none) calc(var(--pr-p) * var(--pr-k)) ease-in-out calc(var(--pr-p) * var(--pr-k) * -1) infinite alternate}
.pr .pr-all-c{animation:var(--pr-bob,none) calc(var(--pr-p) * var(--pr-k) / 2) ease-in-out infinite alternate}
.pr[data-clip="zoomies"] .pr-wt-c{animation:pr-dart calc(1.1s * var(--pr-k)) ease-in-out infinite alternate}
.pr .pr-body-c{animation:pr-breathe calc(1.4s * var(--pr-k)) ease-in-out infinite alternate}
.pr[data-clip="settle"] .pr-body-c,.pr[data-clip="chew"] .pr-body-c{animation-duration:calc(2s * var(--pr-k))}
.pr[data-clip="sleep"] .pr-body-c{animation:pr-breathe-deep calc(2.4s * var(--pr-k)) ease-in-out infinite alternate}
.pr[data-clip="sleep"] .pr-zzz-c{animation:pr-zz calc(2.8s * var(--pr-slow)) ease-in-out infinite}
.pr[data-wag="loose"] .pr-tail-c{animation:pr-wag calc(.3s * var(--pr-k)) ease-in-out infinite alternate;--pr-w:11}
.pr[data-wag="fast"] .pr-tail-c{animation:pr-wag calc(.16s * var(--pr-k)) ease-in-out infinite alternate;--pr-w:16}
.pr[data-clip="sniff"] .pr-head-c,.pr[data-clip="eat"] .pr-head-c{animation:pr-nod calc(.3s * var(--pr-k)) ease-in-out infinite alternate;--pr-n:3}
.pr[data-clip="chew"] .pr-head-c{animation:pr-nod calc(.5s * var(--pr-k)) ease-in-out infinite alternate;--pr-n:5}
.pr[data-clip="chew"] .pr-mouth-open{animation:pr-chomp calc(1s * var(--pr-k)) ease-in-out infinite}
.pr[data-clip="mouthy"] .pr-head-c{animation:pr-dart-head calc(.3s * var(--pr-k)) ease-in-out infinite alternate}
.pr[data-clip="play"] .pr-head-c{animation:pr-nod calc(.44s * var(--pr-k)) ease-in-out infinite alternate;--pr-n:-5}
.pr[data-clip="wag"] .pr-lean-c{animation:pr-wiggle calc(.3s * var(--pr-k)) ease-in-out infinite alternate}
.pr[data-clip="idle"] .pr-head-c{animation:pr-look calc(5s * var(--pr-k)) ease-in-out infinite}
.pr[data-freeze="1"] .pr-c{animation-play-state:paused}

/* ---------- signals (data-sig) ---------- */
.pr[data-sig~="yawnNotTired"] .pr-head-c,.pr[data-sig~="yawnTired"] .pr-head-c{animation:pr-yawn calc(1.2s * var(--pr-slow)) ease-in-out 1}
.pr[data-sig~="yawnNotTired"] .pr-j.pr-mouth,.pr[data-sig~="yawnTired"] .pr-j.pr-mouth{transform:scale(1.4)}
.pr[data-sig~="lipLick"] .pr-tongue-c{animation:pr-lick calc(.45s * var(--pr-slow)) ease-in-out 1}
.pr[data-sig~="blink"] .pr-eyes-c{animation:pr-blink calc(.4s * var(--pr-slow)) ease-in-out 2}
.pr[data-sig~="slowBlink"] .pr-eyes-c{animation:pr-blink calc(1s * var(--pr-slow)) ease-in-out 1}
.pr[data-sig~="headTurn"] .pr-head{transform:translate(-5px,-2px) rotate(-14deg)}
.pr[data-sig~="whaleEye"] .pr-head{transform:translate(-3px,0) rotate(-8deg)}
.pr[data-sig~="bodyTurn"] .pr-turn{transform:scale(-1,1)}
/* the flip itself is instant (a transition would pass through a sliver); the turn-away keyframes widen it from 58% */
.pr .pr-j.pr-turn{transition:none}
.pr[data-sig~="bodyTurn"]:not([data-sig~="circling"]) .pr-turn-c{animation:pr-turnaway calc(.3s * var(--pr-slow)) ease-out 1}
.pr[data-sig~="crouchEarsBack"] .pr-sig{transform:translateY(calc(var(--pr-hip) * .22px))}
.pr[data-sig~="crouchEarsBack"] .pr-legBackNear,.pr[data-sig~="crouchEarsBack"] .pr-legBackFar,.pr[data-sig~="crouchEarsBack"] .pr-legFrontNear,.pr[data-sig~="crouchEarsBack"] .pr-legFrontFar{transform:scale(1,.76)}
.pr[data-sig~="pawLift"] .pr-legFrontNear{transform:rotate(-52deg) scale(1,.8)}
.pr[data-sig~="stiffen"] .pr-sig,.pr[data-sig~="growl"] .pr-sig{transform:translateY(-1px)}
.pr[data-sig~="growl"] .pr-head{transform:translate(1px,2px) rotate(5deg)}
.pr[data-sig~="airSnap"] .pr-head-c{animation:pr-snap calc(.3s * var(--pr-slow)) ease-out 1}
.pr[data-sig~="airSnap"] .pr-snap-c{opacity:1}
.pr[data-sig~="noseDown"] .pr-head{transform:translate(-2px,calc(var(--pr-hip) * .5px)) rotate(36deg)}
.pr[data-sig~="restless"] .pr-wt-c{animation:pr-fidget calc(.7s * var(--pr-slow)) ease-in-out infinite alternate}
.pr[data-sig~="circling"] .pr-turn-c{animation:pr-circle calc(2s * var(--pr-slow)) ease-in-out infinite}
.pr[data-sig~="atDoor"] .pr-head{transform:translate(-1px,-2px) rotate(-12deg)}
.pr[data-sig~="whineSoft"] .pr-head,.pr[data-sig~="crying"] .pr-head{transform:translate(-1px,-3px) rotate(-16deg)}
.pr[data-sig~="looseWiggle"] .pr-lean-c{animation:pr-wiggle calc(.32s * var(--pr-slow)) ease-in-out infinite alternate}
.pr[data-sig~="playBow"] .pr-lean{transform:rotate(15deg)}
.pr[data-sig~="playBow"] .pr-legFrontNear,.pr[data-sig~="playBow"] .pr-legFrontFar{transform:rotate(-66deg) scale(1,.66)}
.pr[data-sig~="playBow"] .pr-legBackNear,.pr[data-sig~="playBow"] .pr-legBackFar{transform:rotate(-15deg)}
.pr[data-sig~="grabbing"] .pr-head-c{animation:pr-dart-head calc(.3s * var(--pr-slow)) ease-in-out infinite alternate}
.pr[data-sig~="jumpingUp"] .pr-lean{transform:rotate(-40deg)}
.pr[data-sig~="jumpingUp"] .pr-legFrontNear,.pr[data-sig~="jumpingUp"] .pr-legFrontFar{transform:rotate(-34deg) scale(1,.92)}
.pr[data-sig~="jumpingUp"] .pr-legBackNear,.pr[data-sig~="jumpingUp"] .pr-legBackFar{transform:rotate(36deg)}
.pr[data-dull="1"] .pr-head{transform:translate(-2px,4px) rotate(8deg)}
.pr[data-dull="1"] .pr-tail{transform:rotate(-58deg)}

/* ---------- reduced motion: no cycles, no moving into place; poses crossfade (rig.js) and signals hold still ---------- */
.pr.pr-reduced .pr-j,.pr.pr-reduced .pr-ground{transition:none}
.pr.pr-reduced .pr-c,.pr.pr-reduced .pr-v,.pr.pr-reduced .pr-mouth-open{animation:none !important}
.pr.pr-reduced[data-sig~="yawnNotTired"] .pr-head-c,.pr.pr-reduced[data-sig~="yawnTired"] .pr-head-c{transform:rotate(-12deg)}
.pr.pr-reduced[data-sig~="lipLick"] .pr-tongue-c{opacity:1}
.pr.pr-reduced[data-sig~="blink"] .pr-eyes-c,.pr.pr-reduced[data-sig~="slowBlink"] .pr-eyes-c{transform:scale(1,.12)}
.pr.pr-reduced[data-sig~="circling"] .pr-turn-c{transform:scale(-1,1)}
.pr.pr-reduced[data-sig~="looseWiggle"] .pr-lean-c{transform:rotate(3deg)}
.pr.pr-reduced[data-sig~="grabbing"] .pr-head-c,.pr.pr-reduced[data-sig~="airSnap"] .pr-head-c{transform:translateX(3px)}
.pr.pr-reduced[data-sig~="restless"] .pr-wt-c{transform:translateX(-2px)}
.pr.pr-reduced[data-clip="sleep"] .pr-zzz-c{opacity:1}

/* ---------- pausing: off screen, page hidden, or a still picture ---------- */
.pr-offscreen .pr *,.pr-hidden .pr *,.pr.pr-still *{animation-play-state:paused !important}
.pr.pr-still .pr-j{transition:none}

/* ---------- keyframes ---------- */
@keyframes pr-swing{from{transform:rotate(calc(var(--pr-a) * -1deg))}to{transform:rotate(calc(var(--pr-a) * 1deg))}}
@keyframes pr-bob{from{transform:translateY(0)}to{transform:translateY(calc(var(--pr-bh) * -1px))}}
@keyframes pr-dart{from{transform:translateX(-10px)}to{transform:translateX(10px)}}
@keyframes pr-breathe{from{transform:scale(1,1)}to{transform:scale(1,1.03)}}
@keyframes pr-breathe-deep{from{transform:scale(1,1)}to{transform:scale(1.01,1.06)}}
@keyframes pr-wag{from{transform:rotate(calc(var(--pr-w) * -1deg))}to{transform:rotate(calc(var(--pr-w) * 1deg))}}
@keyframes pr-nod{from{transform:rotate(0)}to{transform:rotate(calc(var(--pr-n) * 1deg))}}
@keyframes pr-chomp{0%,100%{opacity:0}50%{opacity:1}}
@keyframes pr-dart-head{from{transform:translate(0,0)}to{transform:translate(4px,1px)}}
@keyframes pr-wiggle{from{transform:rotate(-3.5deg)}to{transform:rotate(3.5deg)}}
@keyframes pr-look{0%,40%,100%{transform:rotate(0)}50%,80%{transform:rotate(-5deg)}}
@keyframes pr-zz{0%{opacity:0;transform:translate(0,4px)}30%,70%{opacity:1}100%{opacity:0;transform:translate(3px,-6px)}}
@keyframes pr-yawn{0%,100%{transform:rotate(0)}30%,70%{transform:rotate(-14deg)}}
@keyframes pr-lick{0%,100%{opacity:0;transform:scale(1,.2)}35%,65%{opacity:1;transform:scale(1,1)}}
@keyframes pr-blink{0%,100%{transform:scale(1,1)}45%,55%{transform:scale(1,.1)}}
@keyframes pr-snap{0%,100%{transform:translate(0,0)}40%{transform:translate(6px,-1px)}}
@keyframes pr-fidget{from{transform:translateX(-2px)}to{transform:translateX(2px)}}
/* circling: the puppy turns away and back. A side-on drawing flipped with scale(-1,1) passes through a sliver on the
   way (scale 0), so the turn narrows only to 58% (body end on, a little taller), flips in one step there, and widens
   again: it reads as a turn at every moment, never as a line. bodyTurn's turn away is the same, once. */
@keyframes pr-circle{0%,100%{transform:scale(1,1);animation-timing-function:ease-in}20%{transform:scale(.58,1.03);animation-timing-function:steps(1,end)}21%{transform:scale(-.58,1.03);animation-timing-function:ease-out}40%,60%{transform:scale(-1,1);animation-timing-function:ease-in}79%{transform:scale(-.58,1.03);animation-timing-function:steps(1,end)}80%{transform:scale(.58,1.03);animation-timing-function:ease-out}}
@keyframes pr-turnaway{from{transform:scale(.58,1.03)}to{transform:scale(1,1)}}
`;

/* Adds the stylesheet once. A <style> element (style-src allows inline styles), so it also works in the single file. */
export function addStyle() {
  if (typeof document === "undefined" || document.getElementById("pr-style")) return;
  const s = document.createElement("style");
  s.id = "pr-style"; s.textContent = CSS;
  document.head.appendChild(s);
}
