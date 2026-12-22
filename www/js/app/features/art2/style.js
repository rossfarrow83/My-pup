/* The redrawn puppy's stylesheet (art2 flag), added on top of the animated puppy's own (features/pupanim/style.js) and
   scoped to .pr-art2, the class the rig puts on every puppy drawn with this art. Transforms and opacity only, as there.

   What it adds:
     paint     the brand's ink for outlines, eyes and lines; the extra paint roles the art uses
     brows     one of five brow shapes, chosen from what the rest of the body says (ears, eyes, tail, the clip and the
               signals), so the face always agrees with the body: worried (stress), tense (stiff, growl), raised
               (excited, alert, at the door), soft (resting) or neutral
     fx        cues that are shapes, not colours: a sweat drop and strain lines when stressed, scent puffs when sniffing
               or circling, speed lines in the zoomies (colour-blind safe: body language never relies on colour alone)
     life      idle blinking, an ear twitch, breathing (pupanim), and a tail wag whose speed and swing follow the mood:
               slow and low when unsure, a loose sweep when relaxed, quick when excited
     via       the in-between pose (features/art2/motion.js): sitting on the way down to lying or back up, lying awake
               on the way out of sleep, so pose changes read as one movement
     reduced   with reduced motion every one of these stops, and pose changes are instant (pupanim's own rules) */
const ART = ".pr.pr-art2";
const is = (list) => `${ART}:is(${list.join(",")})`;

/* What makes each brow shape and each effect show. Later groups win, so stress beats excitement. */
const RAISED = ['[data-eyes="wide"]', '[data-clip="play"]', '[data-clip="bow"]', '[data-clip="zoomies"]', '[data-clip="mouthy"]', '[data-clip="jump"]', '[data-clip="wag"]', '[data-sig~="atDoor"]', '[data-sig~="playBow"]', '[data-sig~="looseWiggle"]'];
const SOFT = ['[data-clip="settle"]', '[data-clip="sleep"]', '[data-clip="chew"]', '[data-eyes="closed"]', '[data-sig~="yawnTired"]', '[data-sig~="slowBlink"]'];
const WORRIED = ['[data-ears="back"]:not([data-clip="zoomies"]):not([data-clip="wag"])', '[data-ears="flat"]', '[data-tail="tucked"]', '[data-eyes="whale"]', '[data-clip="cower"]', '[data-clip="whine"]', '[data-sig~="lipLick"]', '[data-sig~="yawnNotTired"]', '[data-sig~="crouchEarsBack"]', '[data-sig~="whineSoft"]', '[data-sig~="crying"]', '[data-sig~="quietOffColour"]', '[data-dull="1"]'];
const TENSE = ['[data-brow="1"]', '[data-freeze="1"]', '[data-sig~="stiffen"]', '[data-sig~="growl"]', '[data-mouth="growl"]'];
const BROWS = ["neutral", "raised", "soft", "worried", "tense"];
const browRule = (sel, v) => `${is(sel)} .pr-brows-v,${BROWS.filter((x) => x !== v).map((x) => `${is(sel)} .pr-brows-${x}`).join(",")}{opacity:0}${is(sel)} .pr-brows-${v}{opacity:1}`;
const WORRY_FX = ['[data-ears="flat"]', '[data-tail="tucked"]', '[data-eyes="whale"]', '[data-clip="cower"]', '[data-sig~="lipLick"]', '[data-sig~="yawnNotTired"]', '[data-sig~="crouchEarsBack"]', '[data-sig~="whineSoft"]', '[data-sig~="crying"]'];
const SCENT_FX = ['[data-clip="sniff"]', '[data-sig~="noseDown"]', '[data-sig~="circling"]'];

/* Where the puppy stands on the dark page in dark mode, its outlines are drawn light, as the kitten's are: the Puppy tab's
   room (.scene), the Road's puppy and the puppy looks in Me. In ink they were lost against the dark page, and a dark
   coat with them. The game room (.sim-scene) keeps the ink: its dark-mode room is a mid grey, where ink reads best. */
const ON_DARK = [".scene", ".road-pup", ".look"];
const onDark = (pre) => ON_DARK.map((c) => `${pre} ${c} ${ART}`).join(",");

export const CSS = `
${ART}{--pr-line:#17201B}
/* a dark coat (black, charcoal): outlines a lighter shade of the coat, or the legs, ears and tail ran into the body */
${ART}.pr-coat-dark{--pr-line:var(--pr-dline)}
${onDark(':root[data-theme="dark"]')},${onDark(".dark")}{--pr-line:#F1E8DA}
@media (prefers-color-scheme:dark){${onDark(':root:not([data-theme="light"])')}{--pr-line:#F1E8DA}}
${ART} .pr-ol{stroke-width:2.6}
${ART} .pr-ink{fill:#17201B}${ART} .pr-inkline{stroke:#17201B;stroke-width:1.9}
${ART} .pr-ring{fill:var(--pr-light)}${ART} .pr-tint{fill:rgba(0,0,0,.1)}${ART} .pr-shade{fill:rgba(0,0,0,.22)}
${ART} .pr-toe{fill:none;stroke:#17201B;stroke-width:1.1;stroke-linecap:round;opacity:.5}
${ART} .pr-blush{fill:#E8798F;opacity:.4}${ART} .pr-hi{fill:#FFF;opacity:.85}
${ART} .pr-browhalo{fill:none;stroke:var(--pr-light);stroke-width:3.6;stroke-linecap:round}
${ART} .pr-shadowfill{fill:rgba(23,32,27,.1)}${ART} .pr-shadowcore{fill:rgba(23,32,27,.12)}
${ART} .pr-drop{fill:#BFE0F5;stroke:var(--pr-line);stroke-width:1.4;stroke-linejoin:round}
${ART} .pr-puff{fill:none;stroke:var(--pr-line);stroke-width:1.3;opacity:.8}
${ART} .pr-fxline{stroke-width:2.2}
${ART} .pr-inner{fill:#E39AA4;opacity:.85}
${ART} .pr-zline{stroke:#2F6B4F}

/* brows: neutral unless the body says otherwise */
${ART} .pr-brows-v{opacity:0;transition:opacity calc(.16s * var(--pr-slow)) ease-in-out}
${ART} .pr-brows-neutral{opacity:1}
${browRule(RAISED, "raised")}
${browRule(SOFT, "soft")}
${browRule(WORRIED, "worried")}
${browRule(TENSE, "tense")}

/* cues drawn as shapes */
${ART} .pr-fx-v,${ART} .pr-fxBody-v{transition:opacity calc(.2s * var(--pr-slow)) ease-in-out}
${is(WORRY_FX)} .pr-fx-worry{opacity:1}
${is(SCENT_FX)} .pr-fx-scent{opacity:1}
${ART}[data-clip="zoomies"] .pr-fxBody-speed{opacity:1}

/* life: idle blinks and ear twitches; the wag follows the mood */
${ART}:not([data-eyes="closed"]):not([data-clip="sleep"]):not([data-sig~="blink"]):not([data-sig~="slowBlink"]):not([data-freeze="1"]) .pr-eyes-c{animation:a2-blink calc(4.6s * var(--pr-k)) ease-in-out infinite}
${ART}:is([data-clip="idle"],[data-clip="sit"],[data-clip="settle"]):not([data-ears="flat"]) .pr-earNear-c{animation:a2-twitch calc(6.2s * var(--pr-k)) ease-in-out infinite}
${ART}[data-wag="loose"] .pr-tail-c{animation:pr-wag calc(.42s * var(--pr-k)) ease-in-out infinite alternate;--pr-w:14}
${ART}[data-wag="fast"] .pr-tail-c{animation:pr-wag calc(.18s * var(--pr-k)) ease-in-out infinite alternate;--pr-w:17}
${ART}[data-wag="loose"][data-tail="low"] .pr-tail-c{animation-duration:calc(.7s * var(--pr-k));--pr-w:8}
${ART}[data-wag="fast"][data-tail="high"]:not([data-clip="wag"]):not([data-clip="play"]):not([data-clip="bow"]) .pr-tail-c{animation-duration:calc(.14s * var(--pr-k));--pr-w:7}
${ART}[data-clip="sleep"] .pr-zzz-c{animation-name:a2-zz}

/* poses where this art's proportions want other angles than the stand-in's (pupanim/style.js) */
${ART}:is([data-clip="sit"],[data-clip="paw"],[data-clip="whine"]) :is(.pr-legBackNear,.pr-legBackFar){transform:rotate(-64deg) scale(.92,.62)}
${ART}[data-clip="bow"] :is(.pr-legFrontNear,.pr-legFrontFar),${ART}[data-sig~="playBow"] :is(.pr-legFrontNear,.pr-legFrontFar){transform:rotate(-76deg) scale(1,.78)}
${ART}[data-clip="sleep"] .pr-eyes-c .pr-v{opacity:0}${ART}[data-clip="sleep"] .pr-eyes-c .pr-eyes-closed{opacity:1}${ART}[data-clip="sleep"][data-mouth="relaxed"] .pr-mouth-relaxed{opacity:0}${ART}[data-clip="sleep"][data-mouth="relaxed"] .pr-mouth-closed{opacity:1}
/* via: the pose on the way (motion.js), over whatever the clip is */
${ART}[data-via="sit"] .pr-all{transform:translateY(calc(var(--pr-hip) * .4px))}
${ART}[data-via="sit"] .pr-lean{transform:rotate(-24deg)}
${ART}[data-via="sit"] .pr-legBackNear,${ART}[data-via="sit"] .pr-legBackFar{transform:rotate(-64deg) scale(.92,.62)}
${ART}[data-via="sit"] .pr-legFrontNear,${ART}[data-via="sit"] .pr-legFrontFar{transform:rotate(24deg) scale(1,1.02)}
${ART}[data-via="sit"] .pr-head{transform:rotate(18deg)}
${ART}[data-via="settle"] .pr-all{transform:translateY(calc(var(--pr-hip) * .66px))}
${ART}[data-via="settle"] .pr-legBackNear,${ART}[data-via="settle"] .pr-legBackFar{transform:rotate(-78deg) scale(1,.5)}
${ART}[data-via="settle"] .pr-legFrontNear,${ART}[data-via="settle"] .pr-legFrontFar{transform:rotate(-82deg) scale(1,.72)}
${ART}[data-via="settle"] .pr-head{transform:translate(0,3px) rotate(4deg)}

/* reduced motion, pausing and still pictures: nothing of ours moves either */
${ART}.pr-reduced .pr-v,${ART}.pr-reduced .pr-c{animation:none !important;transition:none !important}
${ART}.pr-still .pr-v{transition:none}

@keyframes a2-blink{0%,92%,100%{transform:scale(1,1)}95%{transform:scale(1,.08)}}
@keyframes a2-twitch{0%,86%,94%,100%{transform:rotate(0)}89%{transform:rotate(-9deg)}}
@keyframes a2-zz{0%{opacity:0;transform:translate(0,4px) scale(.8)}30%,70%{opacity:1}100%{opacity:0;transform:translate(4px,-7px) scale(1.05)}}
`;
