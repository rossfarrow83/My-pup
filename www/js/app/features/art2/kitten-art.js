/* The redrawn kitten (art2 flag): one SVG made of named parts, posed and animated by CSS (features/art2/style.js
   KIT_CSS), in the same flat style as the redrawn puppy. It replaces features/cats/drawing.js kittenBody (the whole
   kitten, side on, facing right) and kittenFace (front on), with the same viewBoxes, pose and mood names and wording,
   so every caller is unchanged.

   The pose is data-pose on the <svg>; the face and tail are layers (data-ears, data-eyes, data-mouth, data-tail), each
   pose giving its own (POSES below). Body language the course teaches, all drawn as shapes (colour-blind safe):
     relaxed      stand, walk, tail up (the friendly question-mark tail), sitting with the tail wrapped round
     content      loaf (paws tucked under), half-closed eyes and a slow blink; curled up asleep
     play stalk   pounce: front low, rear up and wiggling, tail low and twitching, pupils wide
     scratching   up on the post, paws working; litter: squatting in the tray; eating at the bowl; grooming
     hiding       in a box, only the head showing, ears turned out, pupils wide
     stressed     crouch (low, ears flat, tail tucked, pupils wide), puffed (arched back, bushy tail, ears flat,
                  hissing), lash (tail swishing, ears turned out, narrow eyes)
   Paint is by class (k2-coat, k2-light, k2-ink...), coloured by the stylesheet from CSS variables set on the <svg>, so
   one drawing works for every coat; tabby stripes, tuxedo white and tortie patches show by the coat's class. */
import { esc } from "../../core/ui.js";
import { lum, mix } from "../pupanim/looks.js";

const G = 106;
let uid = 0;
const n = (x) => Math.round(x * 10) / 10;
const num = (d) => d.replace(/-?\d+(\.\d+)?/g, (m) => String(n(+m)));
const E = (c, cx, cy, rx, ry, rot) => `<ellipse class="${c}" cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}"${rot ? ` transform="rotate(${rot} ${n(cx)} ${n(cy)})"` : ""}/>`;
const P = (c, d) => `<path class="${c}" d="${num(d)}"/>`;
/* Joint: the part turns around its own pivot (as the puppy's rig: features/pupanim/rig.js). */
const J = (name, [x, y], inner) => `<g transform="translate(${x} ${y})"><g class="k2-j k2-${name}"><g class="k2-c k2-${name}-c"><g transform="translate(${-x} ${-y})">${inner}</g></g></g></g>`;
const V = (part, name, inner) => `<g class="k2-v k2-${part}-${name}">${inner}</g>`;

const PIV = {
  all: [74, G], lean: [56, 82], tail: [46, 76], body: [74, 90], legBackFar: [49, 82], legFrontFar: [89, 82], legBackNear: [56, 82], legFrontNear: [96, 82],
  head: [100, 70], earNear: [105, 42], earFar: [121, 39], eyes: [119, 51], mouth: [130, 64], whiskers: [130, 61], zzz: [128, 26]
};

/* A slim leg with a round paw; back legs have a thigh. Tuxedo kittens get white socks (k2-mark). */
const leg = (x, top, back) => (back ? P("k2-coat", `M${x - 9} ${top + 2} C${x - 10} ${top - 9} ${x + 8} ${top - 10} ${x + 9} ${top} C${x + 9} ${top + 8} ${x + 4} ${G - 13} ${x + 3.4} ${G - 3} L${x - 3.4} ${G - 3} C${x - 4} ${G - 10} ${x - 8} ${top + 9} ${x - 9} ${top + 2} Z`)
  : P("k2-coat", `M${x - 4.2} ${top} C${x - 4.4} ${top + 8} ${x - 3.6} ${G - 10} ${x - 3.6} ${G - 3} L${x + 3.8} ${G - 3} C${x + 3.8} ${G - 10} ${x + 4.4} ${top + 8} ${x + 4.2} ${top} Z`))
  + E("k2-coat", x + 1, G - 2.6, 5.2, 3) + E("k2-mark", x + 1, G - 2.8, 4.2, 2.3);

/* Far legs: a darker copy over each coat shape; no white socks. */
const far = (s) => s.replace(/<ellipse class="k2-mark"[^>]*>/g, "") + s.replace(/<ellipse class="k2-mark"[^>]*>/g, "").replace(/k2-coat/g, "k2-shade");

const TAILS = {
  up: "M46 76 C38 68 36 46 40 28 C42 20 49 18 51 25",
  neutral: "M46 78 C32 80 24 88 24 97 C24 101 28 103 31 100",
  tucked: "M48 84 C44 94 52 101 66 101",
  lash: "M46 76 C34 74 24 70 16 62",
  bushy: "M46 74 C38 64 36 46 40 30 C42 24 46 22 48 26",
  wrapped: "M46 88 C34 98 50 104 74 104 C92 104 104 102 108 97"
};
const tail = (k, d) => V("tail", k, `<path class="k2-tline" d="${d}"/><path class="k2-tail-fill" d="${d}"/><path class="k2-tail-ring" d="${d}"/>`);

const EYE = {
  open: (x, y, k) => E("k2-iris", x, y, 3.8 * k, 4.3 * k) + E("k2-ink", x + 0.3 * k, y, 1.3 * k, 3.4 * k) + E("k2-white", x + 1.3 * k, y - 1.6 * k, 1 * k, 1 * k),
  wide: (x, y, k) => E("k2-iris", x, y, 4.2 * k, 4.6 * k) + E("k2-ink", x + 0.2 * k, y + 0.2 * k, 3.2 * k, 3.6 * k) + E("k2-white", x + 1.4 * k, y - 1.6 * k, 1.1 * k, 1.1 * k),
  half: (x, y, k) => P("k2-iris", `M${x - 3.9 * k} ${y} Q${x} ${y - 1.2 * k} ${x + 3.9 * k} ${y} Q${x + 3.4 * k} ${y + 4 * k} ${x} ${y + 4.2 * k} Q${x - 3.4 * k} ${y + 4 * k} ${x - 3.9 * k} ${y} Z`) + E("k2-ink", x + 0.3 * k, y + 1.8 * k, 1.1 * k, 2 * k) + P("k2-inkline", `M${x - 4.4 * k} ${y + 0.2} Q${x} ${y - 1.6 * k} ${x + 4.4 * k} ${y + 0.2}`),
  closed: (x, y, k) => P("k2-inkline", `M${x - 3.8 * k} ${y} Q${x} ${y + 3.2 * k} ${x + 3.8 * k} ${y}`),
  narrow: (x, y, k) => E("k2-iris", x, y + 0.6 * k, 3.8 * k, 3 * k) + E("k2-ink", x + 0.3 * k, y + 0.6 * k, 0.7 * k, 2.6 * k) + P("k2-inkline", `M${x - 4.4 * k} ${y - 1.6 * k} L${x + 4.2 * k} ${y - 0.4 * k}`)
};

/* The kitten's whole body, side on: every part, every variant, every prop; CSS shows the ones the pose needs. */
function body() {
  const tabbyBody = P("k2-stripe", "M58 66 l2 9 M68 64 l1 10 M78 64 l0 10 M88 65 l-1 9") + P("k2-stripe", "M50 70 l4 7");
  const torBody = P("k2-patch", "M54 70 Q64 62 78 67 Q70 80 54 78 Z") + P("k2-patch2", "M84 78 Q94 72 100 80 Q94 88 84 86 Z");
  const shapes = {
    shadow: E("k2-shadow", 76, G + 0.6, 40, 4) + E("k2-shadowcore", 76, G + 0.3, 26, 2.4),
    tail: Object.entries(TAILS).map(([k, d]) => tail(k, d)).join(""),
    legBackFar: far(leg(49, 84, true)),
    legFrontFar: far(leg(89, 84, false)),
    body: V("body", "plain", P("k2-coat", "M44 78 C44 66 56 62 72 63 C86 64 98 60 105 68 C110 74 106 88 96 90 C84 92 64 92 54 90 C46 89 44 84 44 78 Z") + E("k2-light", 76, 88, 18, 3.4) + E("k2-mark", 100, 80, 7, 9, -12) + tabbyBody + torBody)
      + V("body", "arched", P("k2-coat", "M42 86 C40 60 58 44 74 44 C92 44 104 58 106 74 C108 84 102 90 96 90 C84 92 62 92 52 90 C44 89 42 88 42 86 Z") + P("k2-fluff", "M46 64 l-5 -4 M54 52 l-3 -6 M66 46 l0 -6 M80 45 l2 -6 M92 50 l4 -5 M101 60 l5 -3") + E("k2-mark", 100, 80, 7, 9, -12) + P("k2-stripe", "M60 50 l2 10 M72 46 l0 11 M84 47 l-1 10") + P("k2-patch", "M52 66 Q62 50 78 54 Q70 72 52 72 Z")),
    legBackNear: leg(56, 84, true),
    legFrontNear: leg(96, 84, false),
    earFar: P("k2-coat", "M114 40 L126 18 L132 43 Z") + P("k2-inner", "M120.5 38 L125.6 27 L128.4 39.4 Z"),
    head: P("k2-coat", "M100 54 C100 42 108 36 117 36 C128 36 135 44 135 53 C135 61 131 67 124 69 C116 71 106 70 102 64 C100 61 100 57 100 54 Z")
      + P("k2-stripe", "M112 38 l1.4 6 M117 37 l0 6 M122 38 l-1 6") + P("k2-patch", "M101 50 Q106 40 114 44 Q110 54 102 58 Z")
      + E("k2-light", 127, 62, 7.5, 5.4) + E("k2-mark", 126, 61, 8.4, 6.4) + P("k2-mark", "M117 38 Q120 37 122 39 L121 52 Q119 54 118 52 Z")
      + E("k2-blush", 113, 61, 3, 1.8) + P("k2-nose", "M128.4 57 L134 57 Q133 60.4 131.2 61 Q129.4 60.4 128.4 57 Z"),
    eyes: Object.entries(EYE).map(([k, f]) => V("eyes", k, f(115, 52, 1) + f(127.4, 51, 0.78))).join(""),
    mouth: V("mouth", "closed", P("k2-inkline", "M131.2 61 L131.2 63.2 M127.6 63 Q129.6 65.4 131.2 63.2 Q132.8 65.4 134.6 63")) + V("mouth", "open", P("k2-mouth", "M126.6 62.6 Q131 61.4 135 62.6 L133.6 68.6 Q130.6 70.4 127.8 68.6 Z") + P("k2-white", "M128 62.8 l1 2.6 l1 -2.6 Z M132 62.8 l1 2.6 l1 -2.6 Z"))
      + V("mouth", "lick", P("k2-inkline", "M131.2 61 L131.2 63.2 M127.6 63 Q129.6 65.4 131.2 63.2 Q132.8 65.4 134.6 63") + E("k2-pink", 132.6, 65.8, 2, 2.8, -15)),
    whiskers: P("k2-whisker", "M133 60.5 L148 56.5 M133.4 62 L149 61.6 M133 63.6 L147 67 M123 62 L110 60 M123 63.6 L111 66"),
    earNear: P("k2-coat", "M98 48 L101 22 L115 40 Z") + P("k2-inner", "M102.6 41.6 L103.6 30.5 L109.6 38.6 Z"),
    zzz: P("k2-zline", "M126 26h6l-6 6h6M136 18h4.4l-4.4 4.4h4.4")
  };
  const props = V("prop", "post", E("k2-shadow", 140, G + 0.6, 14, 3) + `<rect class="k2-wood" x="128" y="101" width="26" height="5" rx="1.5"/><rect class="k2-sisal" x="135" y="8" width="12" height="94" rx="2"/>` + P("k2-sisalline", "M135 16 h12 M135 26 h12 M135 36 h12 M135 46 h12 M135 56 h12 M135 66 h12 M135 76 h12 M135 86 h12 M135 96 h12"))
;
  /* in front of the kitten: the bowl (its face goes into it), the box it hides in, the tray it sits in */
  const front = V("prop", "bowl", E("k2-shadow", 140, G + 0.4, 13, 2.4) + P("k2-bowl", "M127 97 H153 L149.6 106 H130.4 Z") + E("k2-food", 140, 97.4, 12, 2.2))
    + V("prop", "box", `<rect class="k2-box" x="34" y="72" width="114" height="34" rx="2"/>` + P("k2-boxflap", "M34 72 L22 60 H50 L62 72 Z") + P("k2-boxline", "M34 82 H148 M91 72 V106"))
    + V("prop", "tray", P("k2-litter", "M26 90 Q70 82 116 90 L116 94 H26 Z") + `<rect class="k2-tray" x="22" y="90" width="98" height="16" rx="3"/>` + P("k2-trayline", "M28 96 H114"));
  const head = `<g transform="translate(100 70) scale(1.12) translate(-100 -70)">` + E("k2-neck", 101, 68, 8.5, 10.5, -20) + J("earFar", PIV.earFar, shapes.earFar) + shapes.head + J("eyes", PIV.eyes, shapes.eyes) + J("mouth", PIV.mouth, shapes.mouth) + J("whiskers", PIV.whiskers, shapes.whiskers) + J("earNear", PIV.earNear, shapes.earNear) + J("zzz", PIV.zzz, shapes.zzz) + "</g>";
  const kit = J("tail", PIV.tail, shapes.tail) + J("legBackFar", PIV.legBackFar, shapes.legBackFar) + J("legFrontFar", PIV.legFrontFar, shapes.legFrontFar)
    + J("body", PIV.body, shapes.body) + J("legBackNear", PIV.legBackNear, shapes.legBackNear) + J("legFrontNear", PIV.legFrontNear, shapes.legFrontNear) + J("head", PIV.head, head);
  return props + shapes.shadow + J("all", PIV.all, J("lean", PIV.lean, kit)) + front;
}
let BODY = "";

/* Each pose's face and tail (the layers). */
const L = (ears, eyes, mouth, tail) => ({ ears, eyes, mouth, tail });
export const POSES = {
  stand: L("forward", "open", "closed", "neutral"), walk: L("forward", "open", "closed", "up"), tailup: L("forward", "open", "closed", "up"),
  sit: L("forward", "open", "closed", "wrapped"), paw: L("forward", "open", "closed", "wrapped"), loaf: L("forward", "half", "closed", "wrapped"),
  lie: L("forward", "closed", "closed", "wrapped"), curl: L("forward", "closed", "closed", "wrapped"), sniff: L("forward", "open", "closed", "neutral"),
  eat: L("forward", "half", "closed", "neutral"), crouch: L("flat", "wide", "closed", "tucked"), pounce: L("forward", "wide", "closed", "neutral"),
  puffed: L("flat", "wide", "open", "bushy"), hide: L("sideways", "wide", "closed", "tucked"), groom: L("forward", "closed", "lick", "wrapped"),
  scratch: L("forward", "half", "closed", "up"), lash: L("sideways", "narrow", "closed", "lash"), litter: L("forward", "open", "closed", "neutral")
};
export const KIT_POSES = Object.keys(POSES);
/* The old drawing's other names for poses (features/cats/drawing.js), and the engine's (kitsim/bodylang.json). */
const ALIAS = { bow: "pounce", happy: "tailup", down: "loaf", toilet: "litter" };
export const kitPose = (p) => (POSES[ALIAS[p] || p] ? ALIAS[p] || p : "stand");

/* Colours for a kitten look: its coat, pattern (tabby, solid, tux, tortie) and eye colour. */
export function kitColours(b) {
  const coat = b.coat || "#9C7B5B", dark = lum(coat) < 0.12;
  /* dim: a very dark coat (black, tuxedo, tortoiseshell) draws its outlines a lighter shade of itself, dline (kitten-style.js) */
  return { coat, dim: lum(coat) < 0.05, light: mix(coat, "#FFFFFF", dark ? 0.3 : 0.5), eye: b.eye || "#7FA83A", stripe: mix(coat, "#000000", dark ? 0 : 0.34), dline: mix(coat, "#FFFFFF", 0.34) };
}

/* The kitten as an SVG string. b: the kitten (coat, pattern, eye); pose: one of POSES (or an alias); label: its
   accessible name ("" when the element around it is labelled). still: held still (a picture). */
export function kittenSvg(b, pose, label, opts = {}) {
  if (!BODY) BODY = body();
  const p = kitPose(pose), Lr = POSES[p], c = kitColours(b), pat = ["tabby", "solid", "tux", "tortie"].includes(b.pattern) ? b.pattern : "tabby";
  const vars = `--k2-coat:${c.coat};--k2-light:${c.light};--k2-eye:${c.eye};--k2-stripe:${c.stripe}${c.dim ? ";--k2-dline:" + c.dline : ""}`;
  const aria = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"';
  return `<svg class="k2 k2-pat-${pat}${c.dim ? " k2-dark" : ""}${opts.still ? " k2-still" : ""}${opts.reduced ? " k2-reduced" : ""}" viewBox="0 0 160 112" style="${vars}" data-k2="${++uid}" data-pose="${p}" data-ears="${Lr.ears}" data-eyes="${Lr.eyes}" data-mouth="${Lr.mouth}" data-tail="${Lr.tail}" ${aria} focusable="false">${BODY}</svg>`;
}

/* ---------- The face, front on (kittenFace) ---------- */
const INK = "#17201B", PINK = "#E8A0AE", CREAM = "#F6EFE6", ORANGE = "#D9873A", MOUTHC = "#5A1F2A";
const FACE = {
  happy: { ears: 0, eyes: "open", brows: 0, mouth: "w" }, content: { ears: 0, eyes: "half", mouth: "w" }, slowblink: { ears: 0, eyes: "half", mouth: "w" },
  needy: { ears: 1, eyes: "open", mouth: "meow", drop: true }, asleep: { ears: 0, eyes: "closed", mouth: "w", z: true }, away: { ears: 1, eyes: "side", mouth: "w", turn: true },
  lick: { ears: 1, eyes: "open", mouth: "lick", drop: true }, yawn: { ears: 0, eyes: "closed", mouth: "yawn" }, whale: { ears: 1, eyes: "whale", mouth: "w", drop: true },
  stiff: { ears: 1, eyes: "narrow", mouth: "flat" }, hyper: { ears: -1, eyes: "dilated", mouth: "meow" }, growl: { ears: 2, eyes: "narrow", mouth: "hiss" },
  earsflat: { ears: 2, eyes: "dilated", mouth: "flat", drop: true }, hiss: { ears: 2, eyes: "dilated", mouth: "hiss" }, dilated: { ears: 1, eyes: "dilated", mouth: "w" },
  sideways: { ears: 1, eyes: "open", mouth: "w" }
};
export const KIT_MOODS = Object.keys(FACE);
export function kittenFaceSvg(b, mood, label) {
  const M = FACE[mood] || FACE.happy, c = kitColours(b), pat = ["tabby", "solid", "tux", "tortie"].includes(b.pattern) ? b.pattern : "tabby";
  const line = `stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"`;
  /* ears: 0 up, 1 turned out, 2 flat, -1 pricked */
  const ang = [8, 0, -32, -64][M.ears + 1], drop = M.ears === 2 ? 8 : 0;
  const ear = `<g transform="translate(0 ${drop}) rotate(${ang} 40 40)"><path d="M26 46 L30 8 L56 30 Z" fill="${c.coat}" ${line}/><path d="M31 40 L33.5 17 L49 31 Z" fill="${PINK}" opacity=".85"/></g>`;
  const mirror = (s) => `<g transform="translate(120 0) scale(-1 1)">${s}</g>`;
  const head = `<path d="M60 24 C84 24 98 38 98 56 C98 72 88 86 60 88 C32 86 22 72 22 56 C22 38 36 24 60 24 Z" fill="${c.coat}" ${line}/>`;
  const marks = pat === "tabby" ? `<path d="M52 28 L54 40 M60 26 L60 40 M68 28 L66 40 M24 56 L34 58 M24 64 L33 64 M96 56 L86 58 M96 64 L87 64" stroke="${c.stripe}" stroke-width="3" stroke-linecap="round" opacity=".55"/>`
    : pat === "tortie" ? `<path d="M30 44 Q40 30 54 36 Q46 52 30 54 Z" fill="${ORANGE}"/><path d="M78 74 Q92 68 95 54 Q92 76 78 82 Z" fill="${ORANGE}"/>`
    : pat === "tux" ? `<path d="M60 40 Q46 58 42 80 Q60 92 78 80 Q74 58 60 40 Z" fill="${CREAM}"/>` : "";
  const muzzle = pat === "tux" ? "" : `<ellipse cx="53" cy="72" rx="8.5" ry="7" fill="${c.light}"/><ellipse cx="67" cy="72" rx="8.5" ry="7" fill="${c.light}"/>`;
  const eye = (x) => {
    const y = 56;
    if (M.eyes === "closed") return `<path d="M${x - 8} ${y} Q${x} ${y + 6} ${x + 8} ${y}" fill="none" stroke="${INK}" stroke-width="2.8" stroke-linecap="round"/>`;
    if (M.eyes === "half") return `<path d="M${x - 8.5} ${y} Q${x} ${y - 1} ${x + 8.5} ${y} Q${x + 7} ${y + 7.4} ${x} ${y + 7.6} Q${x - 7} ${y + 7.4} ${x - 8.5} ${y} Z" fill="${c.eye}"/><ellipse cx="${x}" cy="${y + 3.4}" rx="1.6" ry="3.4" fill="${INK}"/><path d="M${x - 9} ${y + 0.4} Q${x} ${y - 2} ${x + 9} ${y + 0.4}" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`;
    const pr = M.eyes === "dilated" ? [5.4, 6] : M.eyes === "narrow" ? [1.1, 5.2] : M.eyes === "whale" ? [3, 5] : [1.9, 5.6];
    const dx = M.eyes === "side" ? -2.6 : M.eyes === "whale" ? -3.4 : 0;
    const lid = M.eyes === "narrow" ? `<path d="M${x - 9} ${y - 5} L${x + 9} ${y - 2}" stroke="${c.coat}" stroke-width="5"/><path d="M${x - 9} ${y - 3.4} L${x + 8} ${y - 1}" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>` : "";
    const white = M.eyes === "whale" ? `<path d="M${x + 1} ${y - 6} Q${x + 9} ${y} ${x + 1} ${y + 6}" fill="none" stroke="#FFF" stroke-width="2.4"/>` : "";
    return `<ellipse cx="${x}" cy="${y}" rx="8.4" ry="7.4" fill="${c.eye}" stroke="${INK}" stroke-width="1.6"/><ellipse cx="${x + dx}" cy="${y}" rx="${pr[0]}" ry="${pr[1]}" fill="${INK}"/><circle cx="${x + dx + 2.4}" cy="${y - 2.6}" r="1.6" fill="#FFF"/>${white}${lid}`;
  };
  const nose = `<path d="M54.6 66 L65.4 66 Q63.6 70.6 60 71.4 Q56.4 70.6 54.6 66 Z" fill="${PINK}" stroke="${INK}" stroke-width="1.2"/>`;
  const ln = (d, w = 2.2) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const fangs = (y) => `<path d="M53 ${y} L55 ${y + 5} L57 ${y} Z M63 ${y} L65 ${y + 5} L67 ${y} Z" fill="#FFF"/>`;
  const mouth = { w: ln("M60 71.4 L60 74 M53 75 Q56.6 78.4 60 74 Q63.4 78.4 67 75"), meow: ln("M60 71.4 L60 73") + `<ellipse cx="60" cy="78" rx="5" ry="4.4" fill="${MOUTHC}"/>`,
    lick: ln("M53 75 Q56.6 78.4 60 74 Q63.4 78.4 67 75") + `<ellipse cx="64" cy="79" rx="3.6" ry="5" fill="${PINK}" transform="rotate(-15 64 79)"/>`,
    yawn: `<ellipse cx="60" cy="81" rx="9" ry="9" fill="${MOUTHC}"/><ellipse cx="60" cy="86" rx="5.5" ry="3" fill="${PINK}"/>${fangs(73)}`,
    flat: ln("M60 71.4 L60 74 M52 76 L68 76"), hiss: `<path d="M47 76 Q60 70 73 76 L69 87 Q60 91 51 87 Z" fill="${MOUTHC}"/>${fangs(75)}` + ln("M49 64 Q53 61 55 64 M71 64 Q67 61 65 64", 1.8) }[M.mouth];
  const wy = M.ears === 2 ? -6 : 0;
  const whiskers = `<g stroke="${INK}" stroke-width="1.3" stroke-linecap="round" opacity=".7"><path d="M44 72 L16 ${68 + wy}"/><path d="M44 75 L16 ${79 + wy}"/><path d="M76 72 L104 ${68 + wy}"/><path d="M76 75 L104 ${79 + wy}"/></g>`;
  const blush = `<ellipse cx="38" cy="70" rx="4.4" ry="2.6" fill="#E8798F" opacity=".35"/><ellipse cx="82" cy="70" rx="4.4" ry="2.6" fill="#E8798F" opacity=".35"/>`;
  const dropS = M.drop ? `<path d="M100 22 q-4 5.8 -4 8 a4 4 0 0 0 8 0 q0 -2.2 -4 -8 Z" fill="#BFE0F5" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>` : "";
  const z = M.z ? `<path d="M90 14 h7 l-7 7 h7 M101 6 h5 l-5 5 h5" fill="none" stroke="#2F6B4F" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` : "";
  const turn = M.turn ? ` transform="rotate(-12 60 60)"` : "";
  return `<svg viewBox="0 0 120 104" role="img" aria-label="${esc(label)}" data-mood="${FACE[mood] ? mood : "happy"}"><g${turn}>${ear}${mirror(ear)}${head}${marks}${muzzle}${blush}${eye(45)}${eye(75)}${nose}${mouth}${whiskers}</g>${dropS}${z}</svg>`;
}
