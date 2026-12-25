/* The adult dog (art2 flag, rescue course; docs/adult-dog-art.md): art for the animated puppy's rig in the redrawn
   puppy's style, for the adult rescue dog course. It is the puppy's art (art2/puppy-art.js build) with an adult's
   form, so the rig, every pose and signal (pupanim/states.js, pupanim/style.js), the brows and shape cues
   (art2/style.js), the poses on the way (art2/motion.js) and the coat patterns are the puppy's own:
     - longer legs and body, a smaller head carried higher on a neck, a longer muzzle with a stop, smaller almond eyes
       and no blush: an adult's proportions, without the puppy's roundness;
     - a deeper chest and a tuck-up at the waist, and a longer tail carried lower;
     - the same three sizes (S, M, L) and five coat patterns, and the same ears (drop, rose, bat).
   An older dog's grey muzzle is a style option, not another animal: the shapes are here (paint role pr-grey) and show
   only on an <svg> with the pr-senior class (art2/adult-style.js), which the SENIOR art below gives it.
   Every shape is one self-closing element whose class is its paint role, as in the puppy's art. */
import { build, C, E, P, PATTERNS, GROUND, VIEWBOX } from "./puppy-art.js";

export const ID = "art2-adult";

/* Per size, as the puppy's (puppy-art.js DIMS): legs, body length and height, head radius, leg width, paw, tail. */
export const ADULT_DIMS = {
  S: { L: 24, BL: 56, BH: 23, HR: 15.5, LW: 8.6, PAW: 5.8, TAIL: 15 },
  M: { L: 31, BL: 63, BH: 25, HR: 16.5, LW: 9.2, PAW: 6.2, TAIL: 18 },
  L: { L: 38, BL: 70, BH: 28, HR: 17.5, LW: 10, PAW: 6.7, TAIL: 21 }
};

/* Eyes a little wider than tall (almond, not the puppy's round ones); the mouth and tongue follow the longer muzzle. */
const squash = (x, y, sx, sy) => `translate(${x} ${y}) scale(${sx} ${sy}) translate(${-x} ${-y})`;
const g = (t, shapes) => [`<g transform="${t}">${shapes.join("")}</g>`];
function wrap(part, shapes, [x, y]) {
  if (part === "eye") return g(squash(x, y, 1.12, 0.78), shapes);
  return g(`translate(-3.2 -0.6) ${squash(x, y, 1.28, 1)}`, shapes);
}

/* The adult's own head (on a neck), body, tail and collar, from the same measurements as the puppy's. */
function parts(k) {
  const { D, G, cx, bx0, bx1, yb, yt, cy, hipX, R, hx, hy, tx, ty, Nx, Ny } = k;
  const tuck = D.BH * 0.28;
  /* The muzzle: from the stop above the eyes' line to the nose, round the chin and back under the jaw. */
  const sx = hx + R * 0.42, sy = hy - R * 0.5, mt = Ny - R * 0.3;
  const muzzle = `M${sx} ${sy} C${sx + R * 0.5} ${sy + R * 0.12} ${Nx - R * 0.5} ${mt - R * 0.04} ${Nx - 1} ${mt} C${Nx + 3} ${mt + 0.6} ${Nx + 4.2} ${Ny + 3} ${Nx + 1.4} ${Ny + R * 0.34} C${Nx - 2} ${Ny + R * 0.5} ${Nx - R * 0.6} ${Ny + R * 0.62} ${hx + R * 0.5} ${hy + R * 0.66} C${hx + R * 0.1} ${hy + R * 0.7} ${hx} ${hy + R * 0.2} ${sx} ${sy} Z`;
  const lower = `M${hx + R * 0.36} ${hy + R * 0.32} C${hx + R * 0.9} ${Ny + R * 0.08} ${Nx - R * 0.4} ${Ny + R * 0.12} ${Nx + 1} ${Ny + R * 0.3} C${Nx - 2} ${Ny + R * 0.52} ${Nx - R * 0.6} ${Ny + R * 0.62} ${hx + R * 0.5} ${hy + R * 0.66} C${hx + R * 0.24} ${hy + R * 0.64} ${hx + R * 0.24} ${hy + R * 0.42} ${hx + R * 0.36} ${hy + R * 0.32} Z`;
  /* The neck: from the withers and the chest up to the back of the skull and the throat. It is part of the head, so
     it turns with it around the head's pivot (the base of the neck), as a real neck does. */
  const neck = `M${bx1 - 17} ${yt + 3} C${bx1 - 12} ${yt - 4} ${hx - R * 1.05} ${hy + R * 0.2} ${hx - R * 0.55} ${hy - R * 0.3} L${hx + R * 0.3} ${hy + R * 0.55} C${hx + R * 0.3} ${hy + R * 1.2} ${bx1 + 6} ${yt + 6} ${bx1 + 4} ${yt + 14} C${bx1 - 2} ${yt + 16} ${bx1 - 14} ${yt + 12} ${bx1 - 17} ${yt + 3} Z`;
  return {
    head: [
      P("coat", neck),
      E("coat", hx, hy, R, R * 0.86, -6),
      P("coat", muzzle),
      P("light", lower),
      E("mark", hx + R * 0.32, hy - R * 0.62, 2.2, R * 0.42, 58),
      P("mark", lower),
      E("mark", bx1 + 1, yt + 7, 4.6, 7.6, -24),
      /* an older dog's grey: the muzzle, a brow spot over each eye and a little on the chin */
      P("grey", `M${hx + R * 0.6} ${hy + R * 0.02} C${hx + R} ${mt + 1} ${Nx - R * 0.6} ${mt + 0.6} ${Nx - 2.4} ${mt + 1.4} C${Nx - 1} ${Ny + 4} ${Nx - 2} ${Ny + R * 0.46} ${Nx - R * 0.4} ${Ny + R * 0.52} C${hx + R * 1.1} ${Ny + R * 0.6} ${hx + R * 0.56} ${hy + R * 0.6} ${hx + R * 0.44} ${hy + R * 0.34} C${hx + R * 0.4} ${hy + R * 0.2} ${hx + R * 0.48} ${hy + R * 0.06} ${hx + R * 0.6} ${hy + R * 0.02} Z`),
      E("grey", k.E1[0] - 0.6, k.E1[1] - 4.6, 3.4, 1.9, -10),
      E("grey", k.E2[0] - 0.4, k.E2[1] - 4.2, 2.6, 1.6, -10),
      P("ink", `M${Nx - 3.4} ${Ny - 1.8} Q${Nx} ${Ny - 4.6} ${Nx + 3.4} ${Ny - 1.6} Q${Nx + 3.4} ${Ny + 2.2} ${Nx} ${Ny + 2.8} Q${Nx - 3.4} ${Ny + 2.2} ${Nx - 3.4} ${Ny - 1.8} Z`),
      E("hi", Nx - 0.6, Ny - 2, 1.3, 0.7, -10),
      P("toe", `M${hx + R * 0.44} ${hy + R * 0.36} Q${hx + R * 0.9} ${Ny + R * 0.36} ${Nx - R * 0.5} ${Ny + R * 0.46}`)
    ],
    body: [
      E("coat", bx1 - 3, yt + 9, 11, D.BH * 0.62, -18),
      E("coat", hipX + 1, cy, D.BH * 0.48, D.BH * 0.46, -6),
      P("coat", `M${bx0 + 1} ${cy - 1} C${bx0 + 1} ${yt + 1} ${bx0 + 10} ${yt - 1} ${cx - 4} ${yt + 1} C${bx1 - 18} ${yt + 2} ${bx1 - 5} ${yt - 2} ${bx1 + 3} ${cy - 2} C${bx1 + 6} ${yb - 4} ${bx1 - 2} ${yb + 3} ${bx1 - 12} ${yb + 2.4} C${cx + 4} ${yb + 2} ${cx - 6} ${yb - tuck} ${bx0 + 14} ${yb - tuck} C${bx0 + 5} ${yb - tuck} ${bx0 + 1} ${cy + 4} ${bx0 + 1} ${cy - 1} Z`),
      E("light", bx1 - 9, yb - 2.4, D.BL * 0.16, 3.4, -6),
      E("mark", bx1 - 3, cy + 2, 6.4, D.BH * 0.42, -12),
      E("mark", cx + 2, yb - 1.6, D.BL * 0.12, 2.6, -4)
    ],
    /* longer and carried lower than the puppy's: a sweep back from the rump that lifts at the tip */
    tail: [
      P("coat", `M${tx + 4} ${ty + 3} C${tx - 6} ${ty + 4} ${tx - D.TAIL * 0.7} ${ty + 2} ${tx - D.TAIL - 2} ${ty - D.TAIL * 0.42} C${tx - D.TAIL - 4} ${ty - D.TAIL * 0.6} ${tx - D.TAIL + 1} ${ty - D.TAIL * 0.66} ${tx - D.TAIL + 2} ${ty - D.TAIL * 0.46} C${tx - D.TAIL * 0.6} ${ty - 3} ${tx - 4} ${ty - 4.4} ${tx + 4.5} ${ty - 4} Z`),
      E("mark", tx - D.TAIL - 1, ty - D.TAIL * 0.5, 2.4, 3.4, 30)
    ],
    collar: [P("accentline", `M${hx - R * 1.02} ${hy + R * 0.42} Q${hx - R * 0.5} ${hy + R * 1.3} ${hx + R * 0.32} ${hy + R * 0.98}`), C("gold", hx - R * 0.36, hy + R * 1.14, 2.4)],
    bandana: [P("accent", `M${hx - R * 1.04} ${hy + R * 0.42} L${hx + R * 0.32} ${hy + R * 0.98} L${hx - R * 0.5} ${hy + R * 1.8} Z`)],
    shadow: [E("shadowfill", cx + 8, G + 0.6, D.BL * 0.7, 4.4), E("shadowcore", cx + 8, G + 0.3, D.BL * 0.46, 2.4)]
  };
}

/* The adult's form (puppy-art.js PUPPY_FORM): head higher and further forward on its neck, a long nose, smaller eyes. */
export const ADULT_FORM = { hdx: 0.95, hdy: 1.1, nose: 1.72, noseY: 0.18, e1: [0.3, -0.24], e2: [0.78, -0.3], eye: 0.82, ear: 0.8, wrap, parts };

export const SIZES = { S: build(ADULT_DIMS.S, ADULT_FORM), M: build(ADULT_DIMS.M, ADULT_FORM), L: build(ADULT_DIMS.L, ADULT_FORM) };
/* cls: the puppy's art2 class (its whole stylesheet applies) and pr-adult (art2/adult-style.js: where an adult's
   proportions want other angles, and the grey muzzle). */
const ADULT = { id: ID, cls: "pr-art2 pr-adult", viewBox: VIEWBOX, ground: GROUND, sizes: SIZES, patterns: PATTERNS };
export default ADULT;
/* The same dog, older: the same shapes, with the grey muzzle showing. */
export const SENIOR = Object.assign({}, ADULT, { id: ID + "-senior", cls: ADULT.cls + " pr-senior" });
