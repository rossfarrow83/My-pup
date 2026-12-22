/* The redrawn kitten's stylesheet (art2 flag): paint, the face and tail layers, every pose, and the cycles (breathing,
   blinking, the tail). Transforms and opacity only. With reduced motion (the system setting, or .k2-reduced) nothing
   moves and a pose change is instant; still pictures (.k2-still) and hidden pages pause. */
const K = ".k2";
const pose = (list, rules) => rules.map(([part, t]) => list.map((p) => `${K}[data-pose="${p}"] .k2-${part}`).join(",") + `{transform:${t}}`).join("\n");
const show = (attr, vals, part) => vals.map((v) => `${K}[data-${attr}="${v}"] .k2-${part}-${v}`).join(",") + "{opacity:1}";

export const KIT_CSS = `
${K}{overflow:visible;--k2-line:#17201B;--k2-slow:1}
/* a dark coat (black, tuxedo, tortoiseshell): outlines a lighter shade of the coat, or the legs and tail ran into the body */
${K}.k2-dark{--k2-line:var(--k2-dline)}
:root[data-theme="dark"] .scene ${K},.dark .scene ${K}{--k2-line:#F1E8DA}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) .scene ${K}{--k2-line:#F1E8DA}}
${K} .k2-j,${K} .k2-c{transform-box:view-box;transform-origin:0 0}
${K} .k2-j{transition:transform calc(.36s * var(--k2-slow)) ease-in-out,opacity calc(.2s * var(--k2-slow))}
${K} .k2-v{opacity:0;transition:opacity calc(.16s * var(--k2-slow)) ease-in-out}
${K} .k2-coat{fill:var(--k2-coat);stroke:var(--k2-line);stroke-width:2.2;stroke-linejoin:round}
${K} .k2-neck{fill:var(--k2-coat)}${K} .k2-shade{fill:rgba(0,0,0,.2)}${K} .k2-light{fill:var(--k2-light)}
${K} .k2-mark{fill:#F6EFE6;visibility:hidden}${K}.k2-pat-tux .k2-mark{visibility:visible}
${K} .k2-stripe{fill:none;stroke:var(--k2-stripe);stroke-width:2.6;stroke-linecap:round;opacity:.65;visibility:hidden}${K}.k2-pat-tabby .k2-stripe{visibility:visible}
${K} .k2-patch{fill:#D9873A;visibility:hidden}${K} .k2-patch2{fill:#F6EFE6;visibility:hidden}${K}.k2-pat-tortie :is(.k2-patch,.k2-patch2){visibility:visible}
${K} .k2-inner{fill:#E8A0AE}${K} .k2-iris{fill:var(--k2-eye);stroke:#17201B;stroke-width:.9}${K} .k2-ink{fill:#17201B}${K} .k2-white{fill:#FFF}
${K} .k2-inkline{fill:none;stroke:#17201B;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
${K} .k2-nose{fill:#E8A0AE;stroke:#17201B;stroke-width:.9;stroke-linejoin:round}${K} .k2-blush{fill:#E8798F;opacity:.35}
${K} .k2-mouth{fill:#5A1F2A}${K} .k2-pink{fill:#E8798F}
${K} .k2-whisker{fill:none;stroke:var(--k2-line);stroke-width:.9;stroke-linecap:round;opacity:.65}
${K} .k2-tline{fill:none;stroke:var(--k2-line);stroke-width:9.4;stroke-linecap:round}
${K} .k2-tail-fill{fill:none;stroke:var(--k2-coat);stroke-width:5.6;stroke-linecap:round}
${K} .k2-tail-ring{fill:none;stroke:var(--k2-stripe);stroke-width:5.6;stroke-dasharray:3 5;opacity:.65;visibility:hidden}${K}.k2-pat-tabby .k2-tail-ring{visibility:visible}
${K}.k2-pat-tux .k2-tail-up .k2-tail-ring{visibility:hidden}
${K} .k2-tail-bushy .k2-tline{stroke-width:16}${K} .k2-tail-bushy :is(.k2-tail-fill,.k2-tail-ring){stroke-width:12}
${K} .k2-fluff{fill:none;stroke:var(--k2-line);stroke-width:2;stroke-linecap:round}
${K} .k2-shadow{fill:rgba(23,32,27,.1)}${K} .k2-shadowcore{fill:rgba(23,32,27,.12)}
${K} .k2-zline{fill:none;stroke:#2F6B4F;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
${K} .k2-wood{fill:#8C6A4A;stroke:var(--k2-line);stroke-width:1.4}${K} .k2-sisal{fill:#D9BF8C;stroke:var(--k2-line);stroke-width:1.6}${K} .k2-sisalline{fill:none;stroke:#A47E58;stroke-width:1.4}
${K} .k2-bowl{fill:#C9772B;stroke:var(--k2-line);stroke-width:1.6;stroke-linejoin:round}${K} .k2-food{fill:#7A4A1E}
${K} .k2-box{fill:#C9A26B;stroke:var(--k2-line);stroke-width:2}${K} .k2-boxflap{fill:#B48B55;stroke:var(--k2-line);stroke-width:2;stroke-linejoin:round}${K} .k2-boxline{fill:none;stroke:#8C6A4A;stroke-width:1.4}
${K} .k2-tray{fill:#6E8FB5;stroke:var(--k2-line);stroke-width:2}${K} .k2-trayline{fill:none;stroke:#5A7AA0;stroke-width:1.4}${K} .k2-litter{fill:#E6D7B8}

/* layers */
${show("eyes", ["open", "wide", "half", "closed", "narrow"], "eyes")}
${show("mouth", ["closed", "open", "lick"], "mouth")}
${show("tail", ["up", "neutral", "tucked", "lash", "bushy", "wrapped"], "tail")}
${K} .k2-body-plain{opacity:1}${K}[data-pose="puffed"] .k2-body-plain{opacity:0}${K}[data-pose="puffed"] .k2-body-arched{opacity:1}
${K}[data-pose="scratch"] .k2-prop-post,${K}[data-pose="eat"] .k2-prop-bowl,${K}[data-pose="hide"] .k2-prop-box,${K}[data-pose="litter"] .k2-prop-tray{opacity:1}
${K} .k2-zzz-c{opacity:0}${K}:is([data-pose="lie"],[data-pose="curl"]) .k2-zzz-c{opacity:1}
${K}[data-ears="sideways"] .k2-earNear{transform:rotate(-34deg)}${K}[data-ears="sideways"] .k2-earFar{transform:rotate(22deg)}
${K}[data-ears="flat"] .k2-earNear{transform:translate(0,4px) rotate(-52deg) scale(1,.62)}${K}[data-ears="flat"] .k2-earFar{transform:translate(-2px,5px) rotate(-40deg) scale(1,.62)}

/* poses */
${pose(["sit", "paw", "groom"], [["all", "translateY(12px)"], ["lean", "rotate(-34deg)"], ["legFrontNear", "rotate(34deg) scale(1,1.42)"], ["legFrontFar", "rotate(34deg) scale(1,1.42)"], ["legBackNear", "rotate(-80deg) scale(.92,.56)"], ["legBackFar", "rotate(-80deg) scale(.92,.56)"], ["head", "rotate(32deg)"], ["tail", "translate(4px,-16px) rotate(34deg)"]])}
${K}[data-pose="paw"] .k2-legFrontNear{transform:rotate(-34deg) scale(1,.95)}
${K}[data-pose="groom"] .k2-legFrontNear{transform:rotate(-118deg) scale(1,.9)}${K}[data-pose="groom"] .k2-head{transform:translate(-2px,4px) rotate(50deg)}
${pose(["loaf", "lie", "curl"], [["tail", "translateY(-14px)"]])}
${pose(["loaf"], [["all", "translateY(15px)"], ["legFrontNear", "scale(1,.14)"], ["legFrontFar", "scale(1,.14)"], ["legBackNear", "scale(1,.3)"], ["legBackFar", "scale(1,.3)"], ["head", "translate(-2px,5px) rotate(4deg)"]])}
${pose(["lie", "curl"], [["all", "translateY(16px)"], ["lean", "rotate(3deg)"], ["legFrontNear", "scale(1,.14)"], ["legFrontFar", "scale(1,.14)"], ["legBackNear", "scale(1,.3)"], ["legBackFar", "scale(1,.3)"], ["head", "translate(-7px,15px) rotate(26deg)"]])}
${pose(["crouch"], [["all", "translateY(11px)"], ["lean", "rotate(2deg)"], ["legFrontNear", "scale(1,.45)"], ["legFrontFar", "scale(1,.45)"], ["legBackNear", "scale(1,.5)"], ["legBackFar", "scale(1,.5)"], ["head", "translate(-4px,9px) rotate(4deg)"]])}
${pose(["pounce"], [["all", "translateY(2px)"], ["lean", "rotate(17deg)"], ["legFrontNear", "rotate(-40deg) scale(1,.7)"], ["legFrontFar", "rotate(-40deg) scale(1,.7)"], ["legBackNear", "rotate(-16deg)"], ["legBackFar", "rotate(-16deg)"], ["head", "translate(1px,2px) rotate(-18deg)"], ["tail", "rotate(-14deg)"]])}
${pose(["puffed"], [["all", "translateY(-3px)"], ["legFrontNear", "scale(1,1.14)"], ["legFrontFar", "scale(1,1.14)"], ["legBackNear", "scale(1,1.14)"], ["legBackFar", "scale(1,1.14)"], ["head", "translate(0,-4px) rotate(-4deg)"]])}
${pose(["hide"], [["all", "translate(6px,15px)"], ["legFrontNear", "scale(1,.4)"], ["legFrontFar", "scale(1,.4)"], ["legBackNear", "scale(1,.5)"], ["legBackFar", "scale(1,.5)"], ["head", "translate(-2px,-2px) rotate(-4deg)"]])}
${pose(["scratch"], [["all", "translateX(30px)"], ["lean", "rotate(-48deg)"], ["legBackNear", "rotate(48deg)"], ["legBackFar", "rotate(48deg)"], ["legFrontNear", "rotate(-44deg)"], ["legFrontFar", "rotate(-36deg)"], ["head", "rotate(34deg)"]])}
${pose(["eat"], [["lean", "rotate(6deg)"], ["legFrontNear", "rotate(-6deg) scale(1,.92)"], ["legFrontFar", "rotate(-6deg) scale(1,.92)"], ["head", "translate(2px,2px) rotate(36deg)"]])}
${pose(["sniff"], [["lean", "rotate(4deg)"], ["legFrontNear", "rotate(-4deg)"], ["legFrontFar", "rotate(-4deg)"], ["head", "translate(2px,4px) rotate(38deg)"]])}
${pose(["litter"], [["all", "translateY(6px)"], ["lean", "rotate(-16deg)"], ["legBackNear", "rotate(-34deg) scale(1,.6)"], ["legBackFar", "rotate(-34deg) scale(1,.6)"], ["legFrontNear", "rotate(12deg) scale(1,1.08)"], ["legFrontFar", "rotate(12deg) scale(1,1.08)"], ["head", "rotate(10deg)"], ["tail", "rotate(60deg)"]])}
${K}[data-pose="hide"] :is(.k2-tail,.k2-legFrontNear,.k2-legFrontFar,.k2-legBackNear,.k2-legBackFar){opacity:0}
${pose(["lash"], [["head", "translate(1px,-1px) rotate(-6deg)"]])}

/* cycles */
${K} .k2-body-c{animation:k2-breathe calc(1.6s * var(--k2-slow)) ease-in-out infinite alternate}
${K}:is([data-pose="lie"],[data-pose="curl"],[data-pose="loaf"]) .k2-body-c{animation-duration:calc(2.6s * var(--k2-slow))}
${K}:not([data-eyes="closed"]) .k2-eyes-c{animation:k2-blink calc(5s * var(--k2-slow)) ease-in-out infinite}
${K}[data-eyes="half"] .k2-eyes-c{animation:k2-slowblink calc(4.2s * var(--k2-slow)) ease-in-out infinite}
${K} .k2-whiskers-c{animation:k2-twitch calc(3.7s * var(--k2-slow)) ease-in-out infinite}
${K}:is([data-pose="stand"],[data-pose="sit"],[data-pose="sniff"],[data-pose="litter"]) .k2-tail-c{animation:k2-sway calc(2.8s * var(--k2-slow)) ease-in-out infinite alternate}
${K}:is([data-pose="tailup"],[data-pose="walk"]) .k2-tail-c{animation:k2-quiver calc(.5s * var(--k2-slow)) ease-in-out infinite alternate}
${K}[data-pose="lash"] .k2-tail-c{animation:k2-lash calc(.46s * var(--k2-slow)) ease-in-out infinite alternate}
${K}[data-pose="pounce"] .k2-tail-c{animation:k2-twitchtail calc(.36s * var(--k2-slow)) ease-in-out infinite alternate}
${K}[data-pose="pounce"] .k2-lean-c{animation:k2-wiggle calc(.32s * var(--k2-slow)) ease-in-out infinite alternate}
${K}[data-pose="walk"] :is(.k2-legBackNear-c,.k2-legFrontFar-c){animation:k2-step calc(.36s * var(--k2-slow)) ease-in-out infinite alternate}
${K}[data-pose="walk"] :is(.k2-legBackFar-c,.k2-legFrontNear-c){animation:k2-step calc(.36s * var(--k2-slow)) ease-in-out calc(-.36s * var(--k2-slow)) infinite alternate}
${K}[data-pose="scratch"] .k2-legFrontNear-c{animation:k2-scratch calc(.3s * var(--k2-slow)) ease-in-out infinite alternate}
${K}[data-pose="scratch"] .k2-legFrontFar-c{animation:k2-scratch calc(.3s * var(--k2-slow)) ease-in-out calc(-.3s * var(--k2-slow)) infinite alternate}
${K}[data-pose="groom"] .k2-head-c{animation:k2-lick calc(.5s * var(--k2-slow)) ease-in-out infinite alternate}
${K}[data-pose="eat"] .k2-head-c{animation:k2-lick calc(.42s * var(--k2-slow)) ease-in-out infinite alternate}
${K}:is([data-pose="lie"],[data-pose="curl"]) .k2-zzz-c{animation:k2-zz calc(2.8s * var(--k2-slow)) ease-in-out infinite}
${K}[data-pose="hide"] .k2-head-c{animation:k2-peek calc(3.4s * var(--k2-slow)) ease-in-out infinite}

/* reduced motion, still pictures, hidden pages */
${K}.k2-reduced :is(.k2-j,.k2-c,.k2-v){transition:none !important;animation:none !important}
@media (prefers-reduced-motion:reduce){${K} :is(.k2-j,.k2-c,.k2-v){transition:none !important;animation:none !important}}
${K}.k2-still *,.k2-hidden ${K} *,${K}.k2-offscreen *{animation-play-state:paused !important}${K}.k2-still :is(.k2-j,.k2-v){transition:none}

@keyframes k2-breathe{from{transform:scale(1,1)}to{transform:scale(1,1.035)}}
@keyframes k2-blink{0%,93%,100%{transform:scale(1,1)}96%{transform:scale(1,.08)}}
@keyframes k2-slowblink{0%,60%,100%{transform:scale(1,1)}75%,82%{transform:scale(1,.08)}}
@keyframes k2-twitch{0%,88%,100%{transform:rotate(0)}92%{transform:rotate(-4deg)}96%{transform:rotate(2deg)}}
@keyframes k2-sway{from{transform:rotate(-5deg)}to{transform:rotate(6deg)}}
@keyframes k2-quiver{from{transform:rotate(-2deg)}to{transform:rotate(2deg)}}
@keyframes k2-lash{from{transform:rotate(-16deg)}to{transform:rotate(16deg)}}
@keyframes k2-twitchtail{from{transform:rotate(-3deg)}to{transform:rotate(5deg)}}
@keyframes k2-wiggle{from{transform:translateX(-1.2px)}to{transform:translateX(1.2px)}}
@keyframes k2-step{from{transform:rotate(-14deg)}to{transform:rotate(14deg)}}
@keyframes k2-scratch{from{transform:translateY(-2px)}to{transform:translateY(3px)}}
@keyframes k2-lick{from{transform:rotate(0)}to{transform:rotate(5deg)}}
@keyframes k2-zz{0%{opacity:0;transform:translate(0,4px)}30%,70%{opacity:1}100%{opacity:0;transform:translate(3px,-6px)}}
@keyframes k2-peek{0%,70%,100%{transform:translateY(0)}80%,90%{transform:translateY(-3px)}}
`;
