/* The puppy rig (spec 6.1, 6.2): one SVG puppy made of parts, drawn once and then moved by transforms only, so
   the browser can composite. getView() gives a pose and layers (ears, eyes, mouth, tail, wag, weight) and short
   signals (a lip lick, a yawn, whale eye...). The rig blends towards the pose, adds breathing, wagging and leg
   swing, and plays each signal for its own length. With reduced motion it jumps straight to each pose, holds
   signals still, and never oscillates: information is kept, movement is not.

   It grows from features/puppy/drawing.js: the same coat, ear type (drop, rose, bat), white patch and collar. */
import { esc } from "../../core/ui.js";

/* Pose keyframes. body: [dx, dy, rotate]; head: [dx, dy, rotate]; legs: back-near, back-far, front-near,
   front-far rotation (degrees, + swings forward); fold: back legs folded (sit) 0..1; low: lying 0..1;
   swing: leg swing amplitude; bob: body bob; tail: base angle (negative is up). */
const P = (o) => Object.assign({ body: [0, 0, 0], head: [0, 0, 0], legs: [0, 0, 0, 0], fold: 0, low: 0, swing: 0, bob: 0, tail: -18, lift: 0, chew: 0 }, o);
export const POSES = {
  stand: P({}),
  walk: P({ swing: 16, bob: 1.2 }),
  trot: P({ swing: 24, bob: 2 }),
  run: P({ swing: 34, bob: 3.4, body: [0, -2, 0], head: [2, 2, 6] }),
  sit: P({ body: [-4, 8, -26], head: [-8, -2, 0], fold: 1, legs: [0, 0, 26, 26], tail: 30 }),
  sitWhine: P({ body: [-4, 8, -26], head: [-8, -4, -14], fold: 1, legs: [0, 0, 26, 26], tail: 30 }),
  paw: P({ body: [-4, 8, -26], head: [-8, -2, 0], fold: 1, legs: [0, 0, 26, -72], tail: 30 }),
  down: P({ body: [0, 22, 0], head: [-2, 18, 0], low: 1, tail: 40 }),
  lieAsleep: P({ body: [0, 24, 0], head: [-4, 30, 14], low: 1, tail: 50 }),
  lieChew: P({ body: [0, 22, 0], head: [-2, 22, 18], low: 1, tail: 40, chew: 1 }),
  squat: P({ body: [-2, 10, 12], head: [0, 2, -4], fold: 0.6, tail: -50 }),
  sniff: P({ head: [4, 30, 32], swing: 6, tail: -10 }),
  eat: P({ head: [4, 30, 30], tail: -10, chew: 1 }),
  play: P({ body: [0, 2, 8], head: [2, 8, 6], swing: 22, bob: 3, tail: -40 }),
  playBite: P({ body: [0, 2, 10], head: [4, 10, 12], swing: 10, bob: 2, tail: -36, chew: 1 }),
  bow: P({ body: [0, 8, 18], head: [4, 26, 0], legs: [0, 0, -70, -70], tail: -48, bob: 1.6 }),
  jumpUp: P({ body: [-6, -8, -44], head: [-10, -6, -8], legs: [10, 10, -60, -40], tail: -30 }),
  crouch: P({ body: [-3, 14, 4], head: [-6, 14, 6], fold: 0.3, tail: 64 }),
  stiff: P({ head: [3, -2, -4], tail: -6 }),
  wiggle: P({ swing: 6, bob: 1, tail: -28 }),
  carried: P({ body: [0, -30, -6], head: [0, -2, -6], legs: [18, 22, 14, 20], tail: 50, lift: 1 })
};
const EARS = { neutral: 0, forward: -16, back: 34, flat: 58 };
const TAILS = { high: -46, neutral: -18, low: 22, tucked: 62 };
const WEIGHT = { centred: [0, 0], back: [-4, -3], forward: [4, 3] };

const lerp = (a, b, k) => a + (b - a) * k;
const num = (x) => Math.round(x * 100) / 100;

/* The SVG. Every moving part is a group with its own class; nothing is redrawn once it is on the page. */
export function rigSvg(b, label) {
  const c = b.coat || "#C9A26B", dk = "rgba(0,0,0,0.22)", cream = "#F6EFE6", ink = "#1B1B1B";
  const leg = (cls, x) => `<g class="r-${cls}" data-x="${x}"><rect x="${x - 4.5}" y="78" width="9" height="30" rx="4.5" fill="${c}"/><ellipse cx="${x}" cy="107" rx="6" ry="3.4" fill="${c}"/></g>`;
  const ear = b.ear === "bat" ? `<path d="M104 34 L100 10 L118 28 Z" fill="${c}"/><path d="M106 30 L104 16 L114 27 Z" fill="${dk}"/>`
    : b.ear === "rose" ? `<path d="M102 36 Q96 22 114 28 Z" fill="${c}"/><path d="M102 36 Q96 22 114 28 Z" fill="${dk}"/>`
    : `<ellipse cx="104" cy="48" rx="7" ry="15" fill="${c}" transform="rotate(14 104 48)"/><ellipse cx="104" cy="48" rx="7" ry="15" fill="${dk}" transform="rotate(14 104 48)"/>`;
  return `<svg class="rig" viewBox="-6 -40 176 158" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}>
<ellipse class="r-shadow" cx="76" cy="110" rx="46" ry="5" fill="rgba(0,0,0,.13)"/>
<g class="r-all"><g class="r-lean">
 <g class="r-tail"><path d="M40 66 Q26 60 22 46" stroke="${c}" stroke-width="7" fill="none" stroke-linecap="round"/></g>
 ${leg("lb2", 50)}${leg("lf2", 93)}
 <g class="r-body"><ellipse cx="72" cy="72" rx="36" ry="19" fill="${c}"/>${b.patch ? `<ellipse cx="102" cy="72" rx="9" ry="8" fill="${cream}"/>` : ""}</g>
 ${leg("lb1", 44)}${leg("lf1", 99)}
 <g class="r-head">
  <circle cx="112" cy="44" r="19" fill="${c}"/>${b.patch ? `<ellipse cx="113" cy="33" rx="4" ry="9" fill="${cream}"/>` : ""}
  <ellipse cx="127" cy="52" rx="11" ry="8" fill="${cream}"/><circle cx="136" cy="49" r="4" fill="${ink}"/>
  <g class="r-eye-open"><ellipse class="r-white" cx="118" cy="40" rx="5.6" ry="4.6" fill="#fff" opacity="0"/><circle class="r-pupil" cx="118" cy="40" r="3.6" fill="${ink}"/><circle class="r-glint" cx="119.2" cy="38.8" r="1.1" fill="#fff"/><path class="r-brow" d="M113 34 L122 35" stroke="${ink}" stroke-width="2" stroke-linecap="round" opacity="0"/></g>
  <path class="r-eye-shut" d="M113 41 Q117 45 121 41" stroke="${ink}" stroke-width="2.4" fill="none" stroke-linecap="round" opacity="0"/>
  <path class="r-m-closed" d="M124 58 L133 58" stroke="${ink}" stroke-width="2" fill="none" stroke-linecap="round"/>
  <path class="r-m-relaxed" d="M124 57 Q129 62 134 58" stroke="${ink}" stroke-width="2" fill="none" stroke-linecap="round" opacity="0"/>
  <g class="r-m-open" opacity="0"><ellipse cx="128" cy="60" rx="6" ry="4.4" fill="#5A1F2A"/><ellipse cx="128" cy="63" rx="3.6" ry="2.4" fill="#E8798F"/></g>
  <path class="r-m-tight" d="M125 57 L131 57" stroke="${ink}" stroke-width="2.6" fill="none" stroke-linecap="round" opacity="0"/>
  <g class="r-m-growl" opacity="0"><path d="M121 55 L135 55 L133 61 L123 61 Z" fill="#5A1F2A"/><path d="M121 55 L124 58 L127 55 L130 58 L133 55 L135 55 Z" fill="#fff"/></g>
  <ellipse class="r-tongue" cx="135" cy="55" rx="2.6" ry="4.6" fill="#E8798F" transform="rotate(-24 135 55)" opacity="0"/>
  ${b.collar ? `<path d="M95 54 Q103 64 117 61" stroke="${b.collar}" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="105" cy="62" r="2.6" fill="#F2C230"/>` : ""}
  ${b.bandana ? `<path d="M95 55 L117 61 L104 75 Z" fill="${b.bandana}" stroke="rgba(0,0,0,.25)" stroke-width="1"/>` : ""}
  <g class="r-ear">${ear}</g>
 </g>
</g></g>
<g class="r-fx" aria-hidden="true"><path class="r-z" d="M128 2h8l-8 8h8M141 2h8l-8 8h8" fill="none" stroke="#6E8FB5" stroke-width="2.4" stroke-linejoin="round" opacity="0"/><path class="r-snap" d="M140 30 l10 -6 M141 40 l12 0 M140 50 l10 6" stroke="#C8202F" stroke-width="3" stroke-linecap="round" opacity="0"/></g>
</svg>`;
}

/* Which signals change which parts, and how (spec 6.2). */
const SIG = {
  yawnNotTired: { mouth: "open", eyes: "closed" }, yawnTired: { mouth: "open", eyes: "closed" },
  lipLick: { tongue: 1 }, blink: { eyes: "closed", blink: 1 }, slowBlink: { eyes: "closed", blink: 1 },
  headTurn: { headTurn: 1 }, bodyTurn: { bodyTurn: 1 }, crouchEarsBack: { crouch: 1, ears: "back" },
  pawLift: { paw: 1 }, tailTucked: { tail: "tucked" }, whaleEye: { eyes: "whale", headTurn: 0.6 }, stiffen: { freeze: 1 },
  growl: { mouth: "growl", freeze: 1 }, airSnap: { snap: 1, mouth: "open" }, noseDown: { nose: 1 }, restless: { fidget: 1 },
  circling: { circle: 1 }, atDoor: {}, whineSoft: { mouth: "tight" }, crying: { mouth: "open" }, looseWiggle: { wiggle: 1 },
  playBow: { bow: 1 }, grabbing: { mouth: "open" }, jumpingUp: {}, quietOffColour: { dull: 1 }
};

/* One rig on the page. update(view, now) sets the targets; frame(now) moves the parts; both are cheap. */
export class Rig {
  constructor(root, opts = {}) {
    this.root = root;
    this.q = (c) => root.querySelector(".r-" + c);
    this.parts = {};
    for (const k of ["all", "lean", "tail", "body", "head", "ear", "lb1", "lb2", "lf1", "lf2", "shadow", "eye-open", "eye-shut", "white", "pupil", "brow", "m-closed", "m-relaxed", "m-open", "m-tight", "m-growl", "tongue", "z", "snap"]) this.parts[k] = this.q(k);
    this.reduced = !!opts.reduced;
    this.cur = Object.assign({}, POSES.stand, { body: [0, 0, 0], head: [0, 0, 0], legs: [0, 0, 0, 0], ear: 0, tailA: -18, wx: 0, wr: 0 });
    this.target = POSES.stand; this.layers = {}; this.pose = "stand";
    this.active = [];   /* signals playing now: { id, until, fx } */
    this.lastPlayed = {};
    this.shown = {};    /* last attribute set on each part, so unchanged parts are not touched */
    this.t0 = 0; this.moving = false; this.asleep = false; this.slow = 1;
  }
  setReduced(v) { this.reduced = !!v; }
  /* From getView().puppy. repeatSec: how often a signal that is still present plays again. */
  update(p, now, repeatSec = 4) {
    this.pose = POSES[p.pose] ? p.pose : "stand";
    this.target = POSES[this.pose];
    this.layers = p.layers || {};
    this.asleep = !!p.asleep;
    for (const sg of p.signals || []) {
      const last = this.lastPlayed[sg.id];
      if (last == null || now - last > repeatSec * 1000) this.play(sg.id, sg.durationSec, now);
    }
    const present = new Set((p.signals || []).map((x) => x.id));
    for (const k of Object.keys(this.lastPlayed)) if (!present.has(k)) delete this.lastPlayed[k];
  }
  /* Plays one signal now (also used by the practice room's signal gallery). Reduced motion holds it twice as long. */
  play(id, durationSec, now) {
    const fx = SIG[id]; if (!fx) return;
    const ms = Math.max(400, (durationSec || 1) * 1000 * (this.reduced ? 2 : 1) * this.slow);
    this.active = this.active.filter((a) => a.id !== id);
    this.active.push({ id, from: now, until: now + ms, fx });
    this.lastPlayed[id] = now;
  }
  activeIds(now) { return this.active.filter((a) => a.until > now).map((a) => a.id); }
  set(part, attr, v) {
    const key = part + "|" + attr;
    if (this.shown[key] === v) return;
    this.shown[key] = v;
    const n = this.parts[part]; if (n) n.setAttribute(attr, v);
  }
  /* Moves the parts. Returns true while anything is still changing (the loop can idle when nothing is). */
  frame(now, dt) {
    const R = this.reduced, cur = this.cur, tg = this.target, L = this.layers;
    this.active = this.active.filter((a) => a.until > now);
    const fx = {};
    for (const a of this.active) Object.assign(fx, a.fx);
    const freeze = !!fx.freeze || this.pose === "stiff";
    const k = R ? 1 : Math.min(1, dt / 160);
    /* Blend towards the pose. */
    for (let i = 0; i < 3; i++) { cur.body[i] = lerp(cur.body[i], tg.body[i] + (fx.crouch ? [0, 10, 4][i] : 0), k); cur.head[i] = lerp(cur.head[i], tg.head[i] + (fx.nose ? [4, 26, 28][i] : 0) + (fx.headTurn ? [-4, 0, -22 * fx.headTurn][i] : 0), k); }
    for (let i = 0; i < 4; i++) cur.legs[i] = lerp(cur.legs[i], tg.legs[i] + (fx.paw && i === 2 ? -64 : 0), k);
    cur.fold = lerp(cur.fold, tg.fold, k); cur.low = lerp(cur.low, tg.low, k); cur.lift = lerp(cur.lift, tg.lift, k);
    const earT = EARS[fx.ears || L.ears] != null ? EARS[fx.ears || L.ears] : 0;
    cur.ear = lerp(cur.ear, earT, k);
    const tailT = fx.tail ? TAILS[fx.tail] : TAILS[L.tail] != null ? (TAILS[L.tail] + tg.tail) / 2 : tg.tail;
    cur.tailA = lerp(cur.tailA, tailT, k);
    const w = WEIGHT[L.weight] || WEIGHT.centred;
    cur.wx = lerp(cur.wx, w[0], k); cur.wr = lerp(cur.wr, w[1], k);
    /* Cycles: breathing, wag, legs, bob. None with reduced motion or a freeze. */
    const sec = now / 1000, osc = !R && !freeze;
    const breathe = osc ? Math.sin(sec * (this.asleep ? 1.6 : 2.6)) * (this.asleep ? 0.035 : 0.02) : 0;
    const wag = L.tailWag === "fast" ? [14, 15] : L.tailWag === "loose" ? [9, 7] : [0, 0];
    const wagA = osc && !fx.tail && L.tail !== "tucked" ? Math.sin(sec * wag[1]) * wag[0] * (fx.wiggle ? 1.6 : 1) : 0;
    const swing = osc ? Math.sin(sec * 9) * (tg.swing + (fx.fidget ? 6 : 0)) : 0;
    const bob = osc ? Math.abs(Math.sin(sec * 9)) * tg.bob : 0;
    const wig = osc && fx.wiggle ? Math.sin(sec * 11) * 3 : 0;
    const chew = osc && tg.chew ? Math.abs(Math.sin(sec * 7)) : 0;
    /* Apply. */
    const turn = fx.bodyTurn ? -1 : 1;
    this.set("all", "transform", `translate(${num(cur.body[0] + cur.wx)} ${num(cur.body[1] - bob)})${turn < 0 ? " translate(152 0) scale(-1 1)" : ""}`);
    this.set("lean", "transform", `rotate(${num(cur.body[2] + cur.wr + wig + (fx.bow ? 16 : 0))} 72 80)`);
    this.set("body", "transform", `translate(0 ${num(72 * -breathe)}) scale(1 ${num(1 + breathe)})`);
    this.set("head", "transform", `translate(${num(cur.head[0])} ${num(cur.head[1] + chew * 1.5)}) rotate(${num(cur.head[2])} 100 56)`);
    this.set("ear", "transform", `rotate(${num(cur.ear)} 104 34)`);
    this.set("tail", "transform", `rotate(${num(cur.tailA + wagA)} 40 66)`);
    const fold = cur.fold, low = cur.low;
    const legT = (i, x, base) => `rotate(${num(base + (i < 2 ? -1 : 1) * swing * (i % 2 ? -1 : 1))} ${x} 80)${low > 0.02 ? ` translate(0 ${num(-low * 12)}) scale(1 ${num(1 - low * 0.65)})` : ""}${i < 2 && fold > 0.02 ? ` scale(1 ${num(1 - fold * 0.55)})` : ""}`;
    this.set("lb1", "transform", legT(0, 44, cur.legs[0] + fold * 58));
    this.set("lb2", "transform", legT(1, 50, cur.legs[1] + fold * 58));
    this.set("lf1", "transform", legT(2, 99, cur.legs[2] + low * 64));
    this.set("lf2", "transform", legT(3, 93, cur.legs[3] + low * 64));
    this.set("shadow", "opacity", cur.lift > 0.5 ? "0.35" : "1");
    /* Eyes and mouth swap shapes (opacity only). */
    const eyes = fx.eyes || (this.asleep ? "closed" : L.eyes === "whale" ? "whale" : L.eyes || "soft");
    this.set("eye-open", "opacity", eyes === "closed" ? "0" : "1");
    this.set("eye-shut", "opacity", eyes === "closed" ? "1" : "0");
    this.set("white", "opacity", eyes === "whale" || eyes === "wide" ? "1" : "0");
    this.set("pupil", "transform", eyes === "whale" ? "translate(-2.4 0.6)" : "translate(0 0)");
    this.set("brow", "opacity", L.mouth === "growl" || fx.mouth === "growl" ? "1" : "0");
    const mouth = fx.mouth || (L.mouth === "relaxedOpen" ? "open" : L.mouth === "growl" ? "growl" : L.mouth === "tight" ? "tight" : L.mouth === "relaxed" ? "relaxed" : chew > 0.5 ? "open" : "closed");
    for (const m of ["closed", "relaxed", "open", "tight", "growl"]) this.set("m-" + m, "opacity", mouth === m ? "1" : "0");
    this.set("tongue", "opacity", fx.tongue ? "1" : "0");
    this.set("z", "opacity", this.asleep && this.pose === "lieAsleep" ? "1" : "0");
    this.set("snap", "opacity", fx.snap ? "1" : "0");
    this.root.classList.toggle("dull", !!fx.dull);
    /* What is showing, for tests and for "What is it doing?" checks: the pose and the signals playing now. */
    const ids = this.active.map((a) => a.id).join(" ");
    if (this.shownSig !== ids) { this.shownSig = ids; this.root.setAttribute("data-signals", ids); }
    if (this.shownPose !== this.pose) { this.shownPose = this.pose; this.root.setAttribute("data-pose", this.pose); }
    const settling = Math.abs(cur.body[1] - tg.body[1]) + Math.abs(cur.head[2] - tg.head[2]) + Math.abs(cur.ear - earT) > 0.3;
    return osc || settling || this.active.length > 0;
  }
}
