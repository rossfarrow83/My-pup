/* The adult dog's stylesheet (art2 flag, rescue course; docs/adult-dog-art.md), added on top of the redrawn puppy's
   (art2/style.js, which applies to the adult too: it has the pr-art2 class) and scoped to .pr-adult. Transforms and
   opacity only, as there; nothing here touches the puppy.

   What it adds:
     grey      an older dog's grey muzzle and brows (paint role pr-grey), shown only with the pr-senior class: a style
               option of the drawing, not another animal
     poses     where an adult's longer legs and neck want other angles than the puppy's: sitting (and offering a paw,
               whining), lying, sniffing and eating (the nose reaches the floor), the play bow, cowering
     signals   the puppy's signal movements (pupanim/style.js) again after these, so, as there, a signal always wins over
               the pose: they are the body language the learner is reading
     via       the same in-between poses as the puppy's (art2/motion.js), with the adult's sitting and lying angles
   Reduced motion, pausing and still pictures are the puppy's own rules, which already apply. */
import { CSS as PR_CSS } from "../pupanim/style.js";

const A = ".pr.pr-art2.pr-adult";
/* pupanim's signal and "off colour" rules (one per line there), scoped to the adult so they come after its poses */
const SIGNALS = PR_CSS.split("\n").filter((l) => /^\.pr\[data-(sig~="\w+"|dull="1")\]/.test(l)).map((l) => l.replace(/(^|,)\.pr\[/g, `$1${A}[`)).join("\n");
const SIT = ['[data-clip="sit"]', '[data-clip="paw"]', '[data-clip="whine"]'], LIE = ['[data-clip="settle"]', '[data-clip="sleep"]', '[data-clip="chew"]'];
const on = (list, part) => list.map((x) => `${A}${x} ${part}`).join(",");

export const ADULT_CSS = `
${A} .pr-grey{fill:#D4D0C8;visibility:hidden}
${A}.pr-senior .pr-grey{visibility:visible;opacity:.88}
${A}.pr-senior.pr-coat-spots .pr-grey{fill:#B9B5AC;opacity:.55}
${A} .pr-toe{opacity:.4}

/* sitting: the rump down on the floor, the long back legs folded under it, the front legs straight */
${on(SIT, ".pr-all")}{transform:translateY(calc(var(--pr-hip) * .36px))}
${on(SIT, ".pr-lean")}{transform:rotate(-30deg)}
${on(SIT, ":is(.pr-legBackNear,.pr-legBackFar)")}{transform:rotate(-74deg) scale(.9,.5)}
${on(SIT.filter((x) => !/paw/.test(x)), ":is(.pr-legFrontNear,.pr-legFrontFar)")},${A}[data-clip="paw"] .pr-legFrontFar{transform:rotate(30deg) scale(1,.94)}
${A}[data-clip="paw"] .pr-legFrontNear{transform:rotate(-40deg) scale(1,.7)}
${on(['[data-clip="sit"]', '[data-clip="paw"]'], ".pr-head")}{transform:rotate(24deg)}
${A}[data-clip="whine"] .pr-head{transform:rotate(12deg) translate(-1px,-2px)}

/* lying: the body on the floor, the back legs tucked, the front legs out in front */
${on(LIE, ".pr-all")}{transform:translateY(calc(var(--pr-hip) * .7px))}
${on(LIE, ":is(.pr-legBackNear,.pr-legBackFar)")}{transform:rotate(-82deg) scale(.9,.42)}
${on(LIE, ":is(.pr-legFrontNear,.pr-legFrontFar)")}{transform:rotate(-86deg) scale(1,.62)}
${A}[data-clip="settle"] .pr-head{transform:translate(0,4px) rotate(10deg)}
${A}[data-clip="sleep"] .pr-head{transform:translate(-2px,calc(var(--pr-hip) * .2px)) rotate(30deg)}
${A}[data-clip="chew"] .pr-head{transform:translate(2px,5px) rotate(18deg)}

/* nose to the floor: a longer neck reaches further down */
${A}:is([data-clip="sniff"],[data-clip="eat"]) .pr-head{transform:translate(-2px,calc(var(--pr-hip) * .3px)) rotate(58deg)}
/* the play bow: chest down to the floor, elbows on it, rump up */
${A}[data-clip="bow"] .pr-lean{transform:rotate(18deg)}
${A}[data-clip="bow"] :is(.pr-legFrontNear,.pr-legFrontFar){transform:rotate(-84deg) scale(1,.7)}
${A}[data-clip="bow"] .pr-head{transform:rotate(-4deg) translate(-2px,2px)}
/* cowering: low, the head drawn in and down */
${A}[data-clip="cower"] .pr-all{transform:translateY(calc(var(--pr-hip) * .3px))}
${A}[data-clip="cower"] :is(.pr-legBackNear,.pr-legBackFar){transform:rotate(-30deg) scale(1,.6)}
${A}[data-clip="cower"] :is(.pr-legFrontNear,.pr-legFrontFar){transform:rotate(-22deg) scale(1,.66)}
${A}[data-clip="cower"] .pr-head{transform:translate(-3px,8px) rotate(22deg)}
${A}[data-clip="squat"] .pr-all{transform:translateY(calc(var(--pr-hip) * .16px))}
${A}[data-clip="squat"] :is(.pr-legBackNear,.pr-legBackFar){transform:rotate(-40deg) scale(1,.62)}
/* jumping up: reared up less far than the puppy, as its body is longer */
${A}[data-clip="jump"] .pr-lean{transform:rotate(-32deg)}

/* signals win over the pose (pupanim's own rules, after the adult's poses), with the adult's nose down and play bow */
${SIGNALS}
${A}[data-sig~="noseDown"] .pr-head{transform:translate(-2px,calc(var(--pr-hip) * .3px)) rotate(58deg)}
${A}[data-sig~="playBow"] .pr-lean{transform:rotate(18deg)}
${A}[data-sig~="playBow"] :is(.pr-legFrontNear,.pr-legFrontFar){transform:rotate(-84deg) scale(1,.7)}

/* via: the pose on the way (motion.js), over whatever the clip is */
${A}[data-via="sit"] .pr-all{transform:translateY(calc(var(--pr-hip) * .36px))}
${A}[data-via="sit"] .pr-lean{transform:rotate(-30deg)}
${A}[data-via="sit"] :is(.pr-legBackNear,.pr-legBackFar){transform:rotate(-74deg) scale(.9,.5)}
${A}[data-via="sit"] :is(.pr-legFrontNear,.pr-legFrontFar){transform:rotate(30deg) scale(1,.94)}
${A}[data-via="sit"] .pr-head{transform:rotate(24deg)}
${A}[data-via="settle"] .pr-all{transform:translateY(calc(var(--pr-hip) * .7px))}
${A}[data-via="settle"] :is(.pr-legBackNear,.pr-legBackFar){transform:rotate(-82deg) scale(.9,.42)}
${A}[data-via="settle"] :is(.pr-legFrontNear,.pr-legFrontFar){transform:rotate(-86deg) scale(1,.62)}
${A}[data-via="settle"] .pr-head{transform:translate(0,4px) rotate(10deg)}
`;
