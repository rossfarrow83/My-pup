/* The animated puppy's rig (animatedPuppy flag). One SVG built once from the art (art.js) and the learner's look
   (looks.js); after that, nothing is redrawn. The state is a handful of attributes on the <svg> (data-clip, data-ears,
   data-eyes, data-mouth, data-tail, data-wag, data-weight, data-sig, data-freeze, data-brow, data-dull) and CSS in
   style.js moves the parts with transforms and opacity only: transitions between poses, keyframes for cycles (legs,
   wag, breathing) and signals. So the browser does the animating, and the per-frame work here is a few comparisons.

   Each part sits in a joint: <g transform="translate(pivot)"><g class="pr-j pr-NAME"> (the pose: a transition)
   <g class="pr-c pr-NAME-c"> (the cycle: keyframes) <g transform="translate(-pivot)"> art </g></g></g></g>,
   so CSS turns every part around its own pivot without knowing where it is.

   PuppyRig has the same methods as the simulation's own rig (simui/rig.js Rig: update, play, frame, setReduced,
   activeIds, slow), so the simulation's room and practice room can use either. Reduced motion (the system setting, or
   the simulation's Motion setting) turns off every cycle and transition: poses change with a short crossfade and
   signals are held as still poses for longer. With No time limit, a signal stays as long as the puppy shows it. */
import { t } from "../../core/i18n.js";
import { S } from "../../core/state.js";
import { esc } from "../../core/ui.js";
import { ART } from "./art.js";
import { lum, mix, rigLook } from "./looks.js";
import { CLIPS, POSE_CLIP, SIGNAL_FX, clipFor, layersFor } from "./states.js";

let uid = 0;

/* Reduced motion outside the simulation's own screens: its Motion setting if there is one, else the system's. */
export function reducedNow() {
  const m = S.sim && S.sim.settings && S.sim.settings.motion;
  if (m === "on") return true;
  if (m === "off") return false;
  try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; }
}
const untimed = () => S.pace === "untimed";

/* The outline under every coat and light shape (and a light halo outside it, shown only in dark rooms), and the coat
   pattern over every coat shape (docs/puppy-art-spec.md). */
function paint(shapes, patId) {
  const list = Array.isArray(shapes) ? shapes : [];
  const edge = list.filter((s) => /class="pr-(coat|light)"/.test(s)), as = (c) => edge.map((s) => s.replace(/class="pr-(coat|light)"/, `class="${c}"`)).join("");
  const body = list.map((s) => (patId && /class="pr-coat"/.test(s) ? s + s.replace('class="pr-coat"', `class="pr-pat" fill="url(#${patId})"`) : s));
  return (edge.length ? `<g class="pr-halos">${as("pr-halo")}</g><g class="pr-ols">${as("pr-ol")}</g>` : "") + body.join("");
}
const num = (x) => Math.round(x * 10) / 10;
function joint(P, name, inner) {
  const [x, y] = P[name] || P.all || [0, 0];
  return `<g transform="translate(${num(x)} ${num(y)})"><g class="pr-j pr-${name}"><g class="pr-c pr-${name}-c"><g transform="translate(${num(-x)} ${num(-y)})">${inner}</g></g></g></g>`;
}
const attr = (k, v) => ` data-${k}="${v}"`;
function stateAttrs(clip, L, sig) {
  return attr("clip", clip) + attr("ears", L.ears) + attr("eyes", L.eyes) + attr("mouth", L.mouth) + attr("tail", L.tail) + attr("wag", L.wag) + attr("weight", L.weight)
    + attr("freeze", L.freeze ? 1 : 0) + attr("brow", L.brow ? 1 : 0) + attr("dull", L.dull ? 1 : 0) + attr("sig", sig || "");
}

/* The puppy as an SVG string. b: features/puppy/growth.js pupDog(); label: its accessible name, or "" when the element
   around it is labelled (the simulation's puppy is a button with its own label). opts: { pose, pattern, reduced, still }.
   Another dog drawn with the same rig (features/art2/adult.js, the adult dog) also passes art (its art, in place of
   ART) and sig (signals a still drawing shows, such as a lip lick); without them the drawing is exactly as before. */
export function puppySvg(b, label, opts = {}) {
  const look = rigLook(b, opts.pattern != null ? opts.pattern : S.pup && S.pup.coatPattern);
  const A = opts.art || ART, Z = A.sizes[look.size] || A.sizes.M, P = Z.pivots, parts = Z.parts, c = look.coat;
  const id = "pr" + ++uid, tile = A.patterns[c.pattern], patId = tile ? id + "p" : "";
  const defs = tile ? `<defs><pattern id="${patId}" patternUnits="userSpaceOnUse" width="${tile.w}" height="${tile.h}">${tile.svg}</pattern></defs>` : "";
  const part = (k) => paint(parts[k], patId);
  const ear = (k) => paint((parts[k] || {})[look.ear], patId);
  const variants = (k, names) => names.map((v) => `<g class="pr-v pr-${k}-${v}">${paint(parts[k][v], "")}</g>`).join("");
  /* Optional parts (docs/puppy-art-spec.md, "Optional parts"): drawn only when the art has them, so art without them
     (the stand-in) builds exactly the same SVG as before. brows and fx are variants shown by the art's own stylesheet. */
  const opt = (k) => (parts[k] && typeof parts[k] === "object" && !Array.isArray(parts[k]) ? Object.keys(parts[k]) : null);
  const brows = opt("brows"), fx = opt("fx"), fxBody = opt("fxBody");
  const head = joint(P, "earFar", ear("earFar")) + part("head")
    + joint(P, "eyes", variants("eyes", ["soft", "wide", "whale", "closed"]) + `<g class="pr-brow">${part("brow")}</g>`)
    + (brows ? joint(P, "brows", variants("brows", brows)) : "")
    + joint(P, "mouth", variants("mouth", ["closed", "relaxed", "open", "tight", "growl"]))
    + joint(P, "tongue", part("tongue"))
    + (look.bandana ? `<g class="pr-bandana">${part("bandana")}</g>` : "")
    + (look.collar ? `<g class="pr-collar">${part("collar")}</g>` : "")
    + joint(P, "earNear", ear("earNear")) + joint(P, "zzz", part("zzz")) + joint(P, "snap", part("snap"))
    + (fx ? variants("fx", fx) : "");
  const puppy = joint(P, "tail", part("tail")) + joint(P, "legBackFar", part("legBackFar")) + joint(P, "legFrontFar", part("legFrontFar"))
    + joint(P, "body", part("body")) + joint(P, "legBackNear", part("legBackNear")) + joint(P, "legFrontNear", part("legFrontNear"))
    + joint(P, "head", head);
  const tree = joint(P, "ground", part("shadow")) + joint(P, "turn", joint(P, "all", joint(P, "wt", joint(P, "sig", joint(P, "lean", (fxBody ? variants("fxBody", fxBody) : "") + puppy)))));
  const clip = POSE_CLIP[opts.pose] || (CLIPS.includes(opts.pose) ? opts.pose : "idle");
  const sig = Array.isArray(opts.sig) ? opts.sig.filter((x) => SIGNAL_FX[x]) : [];
  const L = layersFor({}, clip, sig);
  /* A very dark coat (black, charcoal): its own outlines would vanish into it in ink, so the art can draw them lighter
     (--pr-dline, with the pr-coat-dark class: features/art2/style.js). */
  const darkCoat = lum(c.coat) < 0.05;
  const vars = `${darkCoat ? `--pr-dline:${mix(c.coat, "#FFFFFF", 0.34)};` : ""}--pr-coat:${c.coat};--pr-light:${c.light};--pr-mark:${c.mark};--pr-pat:${c.pat || c.coat};--pr-collar:${look.collar || "transparent"};--pr-band:${look.bandana || "transparent"};--pr-leg:${Z.metrics.leg};--pr-hip:${Z.metrics.hip};--pr-reach:${Z.metrics.reach}`;
  const reduced = opts.reduced != null ? opts.reduced : reducedNow();
  const cls = `rig pr${A.cls ? " " + A.cls : ""} pr-size-${look.size} pr-coat-${c.pattern} pr-ear-${look.ear} pr-e-${look.energy}${c.marks ? " pr-marks" : ""}${darkCoat ? " pr-coat-dark" : ""}${reduced ? " pr-reduced" : ""}${opts.still ? " pr-still" : ""}`;
  const aria = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"';
  return `<svg class="${cls}" viewBox="${A.viewBox}" style="${vars}"${stateAttrs(clip, L, sig.join(" "))} ${aria} focusable="false">${defs}${tree}</svg>`;
}

/* The Puppy tab's puppy (features/puppy/drawing.js animatedBody): the same pose names and wording as dogBody. */
export function puppyBody(b, pose) {
  const label = { stand: "standing", walk: "walking", sit: "sitting", lie: "lying_down_asleep", bow: "in_a_play_bow", sniff: "sniffing_the_ground", happy: "standing_happy", down: "lying_down_watching", paw: "sitting_offering_a_paw" }[pose] || "standing";
  const name = b.label || t("puppy.drawing.puppy", { name: b.name });
  return puppySvg(b, name + ", " + t("puppy.drawing." + label), { pose });
}

/* ---------- Pausing: off screen, and while the page is hidden ---------- */
const watched = new Set();
let io = null;
export function watchVisible(el) {
  if (!el || typeof IntersectionObserver !== "function") return;
  for (const w of watched) if (!w.isConnected) { if (io) io.unobserve(w); watched.delete(w); }
  if (watched.has(el)) return;
  io = io || new IntersectionObserver((es) => { for (const e of es) e.target.classList.toggle("pr-offscreen", !e.isIntersecting); });
  io.observe(el); watched.add(el);
}
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => document.documentElement.classList.toggle("pr-hidden", document.hidden));

/* ---------- One puppy on screen, driven by the simulation's view ---------- */
export class PuppyRig {
  constructor(root, opts = {}) {
    this.root = root;
    this.svg = root.querySelector("svg.pr");
    this.reduced = !!opts.reduced;
    this.p = { pose: "stand", layers: {}, signals: [] };
    this.active = [];        /* signals playing now: { id, until } */
    this.lastPlayed = {};
    this.present = new Set();
    this.shown = {};
    this.replay = new Set();
    this._slow = 1;
    this.dirty = true;
    watchVisible(root);
  }
  get slow() { return this._slow; }
  set slow(v) { this._slow = v || 1; if (this.svg) this.svg.style.setProperty("--pr-slow", String(this._slow)); }
  setReduced(v) { v = !!v; if (v !== this.reduced) { this.reduced = v; this.dirty = true; } }
  /* From getView().puppy (or a pose the screen sets itself). repeatSec: how often a signal still showing plays again. */
  update(p, now, repeatSec = 4) {
    this.p = p || this.p;
    const sigs = (p && p.signals) || [];
    for (const sg of sigs) {
      const last = this.lastPlayed[sg.id];
      if (last == null || now - last > repeatSec * 1000) this.play(sg.id, sg.durationSec, now);
    }
    this.present = new Set(sigs.map((x) => x.id));
    for (const k of Object.keys(this.lastPlayed)) if (!this.present.has(k)) delete this.lastPlayed[k];
    this.dirty = true;
    this.apply(now);
  }
  /* Plays one signal now (also the practice room's signal gallery). Reduced motion holds it twice as long and at
     least 1.5 s, as a still pose; No time limit holds it at least 3 s, and for as long as the view still lists it. */
  play(id, durationSec, now) {
    if (!SIGNAL_FX[id]) return;
    let ms = Math.max(400, (durationSec || 1) * 1000 * (this.reduced ? 2 : 1) * this._slow);
    if (this.reduced) ms = Math.max(ms, 1500);
    if (untimed()) ms = Math.max(ms, 3000);
    if (this.active.some((a) => a.id === id)) this.replay.add(id);
    this.active = this.active.filter((a) => a.id !== id).concat({ id, until: now + ms });
    this.lastPlayed[id] = now;
    this.dirty = true;
  }
  activeIds(now) { return this.active.filter((a) => a.until > now).map((a) => a.id); }
  /* Called every animation frame: expires signals. Returns true while a signal is showing. */
  frame(now) {
    const hold = untimed(), n = this.active.length;
    this.active = this.active.filter((a) => a.until > now || (hold && this.present.has(a.id)));
    if (this.active.length !== n || this.dirty) this.apply(now);
    return this.active.length > 0;
  }
  put(node, k, v) {
    const key = (node === this.root ? "r|" : "s|") + k;
    if (this.shown[key] === v) return false;
    this.shown[key] = v; node.setAttribute(k, v);
    return true;
  }
  apply() {
    this.dirty = false;
    const svg = this.svg; if (!svg) return;
    const clip = clipFor(this.p), ids = this.active.map((a) => a.id), L = layersFor(this.p, clip, ids);
    const sig = ids.join(" ");
    /* A signal played again while it is still showing: take it off for one style pass so its keyframes start over. */
    if (this.replay.size && !this.reduced) {
      const without = ids.filter((x) => !this.replay.has(x)).join(" ");
      svg.setAttribute("data-sig", without); void svg.getBoundingClientRect(); this.shown["s|data-sig"] = without;
    }
    this.replay.clear();
    svg.classList.toggle("pr-reduced", this.reduced);
    const clipChanged = this.put(svg, "data-clip", clip);
    this.put(svg, "data-ears", L.ears); this.put(svg, "data-eyes", L.eyes); this.put(svg, "data-mouth", L.mouth);
    this.put(svg, "data-tail", L.tail); this.put(svg, "data-wag", L.wag); this.put(svg, "data-weight", L.weight);
    this.put(svg, "data-freeze", L.freeze ? "1" : "0"); this.put(svg, "data-brow", L.brow ? "1" : "0"); this.put(svg, "data-dull", L.dull ? "1" : "0");
    this.put(svg, "data-sig", sig);
    /* With reduced motion a new pose fades in instead of moving into place (opacity only, a quarter of a second). */
    if (clipChanged && this.reduced && this.shown.started && typeof svg.animate === "function") { const g = svg.querySelector(".pr-turn"); if (g) g.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 250, easing: "ease-out" }); }
    this.shown.started = true;
    /* What is showing, for tests and for "What is it doing?" checks (the same attributes as the simulation's rig). */
    this.put(this.root, "data-pose", String(this.p.pose || "stand"));
    this.put(this.root, "data-clip", clip);
    this.put(this.root, "data-signals", sig);
    this.root.classList.toggle("dull", L.dull);
  }
}
