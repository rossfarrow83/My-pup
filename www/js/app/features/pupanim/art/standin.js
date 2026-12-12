/* Stand-in art for the animated puppy (animatedPuppy flag). Drawn in plain SVG shapes so the rig can be built and
   tested before an illustrator's final art arrives. docs/puppy-art-spec.md is the contract this file follows: the
   part names, pivots, viewBox, layer order and paint roles. To drop in new art, replace this file (or add a sibling and
   point ART in features/pupanim/art.js at it) with the same export shape; the rig (rig.js) and the poses and
   animations (style.js) do not change.

   The shapes here are generated from a few numbers per size so the three sizes stay consistent; final art can just
   as well be literal SVG strings. Every shape is ONE self-closing SVG element whose class is its paint role
   (pr-coat, pr-light, pr-mark, pr-shade, pr-inner, pr-ink, pr-inkline, pr-white, pr-pink, pr-mouth, pr-accent,
   pr-accentline, pr-gold, pr-shadowfill, pr-fxline, pr-zline). The rig paints each role from the chosen coat and
   adds the outline and the coat pattern on top of every pr-coat and pr-light shape. No colours live here except
   in the coat patterns' tiles, which use pr-patfill too. Facing right, standing on the ground line. */

export const ID = "standin";
export const VIEWBOX = "0 0 180 140";
export const GROUND = 130;

/* Proportions per size. Breed only changes size (and the energy of the animation, rig.js); nothing else. */
const DIMS = {
  S: { leg: 18, bx: 36, by: 17.5, hr: 20.5, w: 10, paw: 7, thigh: 10.5, tail: 10.5 },
  M: { leg: 26, bx: 39, by: 19, hr: 20, w: 10.5, paw: 7.6, thigh: 11.5, tail: 12 },
  L: { leg: 34, bx: 43, by: 21, hr: 21, w: 11.5, paw: 8.6, thigh: 13, tail: 13.5 }
};

const n = (x) => Math.round(x * 10) / 10;
const el = (tag, role, attrs) => `<${tag} class="pr-${role}" ${Object.entries(attrs).map(([k, v]) => `${k}="${typeof v === "number" ? n(v) : v}"`).join(" ")}/>`;
const E = (role, cx, cy, rx, ry, rot) => el("ellipse", role, Object.assign({ cx, cy, rx, ry }, rot ? { transform: `rotate(${n(rot)} ${n(cx)} ${n(cy)})` } : {}));
const C = (role, cx, cy, r) => el("circle", role, { cx, cy, r });
const R = (role, x, y, w, h, r) => el("rect", role, { x, y, width: w, height: h, rx: r });
const Pth = (role, d) => el("path", role, { d });

function build(size) {
  const D = DIMS[size], G = GROUND, cx = 80;
  const cy = G - D.leg - D.by * 0.55;           // body centre
  const hipX = cx - D.bx * 0.58, shX = cx + D.bx * 0.6;
  const legTop = cy + 2;
  const hx = shX + 18.5, hy = cy - D.by - 10;   // head centre
  const ex = hx + 7, ey = hy - 3;               // eye
  const mx = hx + 14, my = hy + 13;             // mouth corner
  const tx = cx - D.bx + 6, ty = cy - D.by * 0.45; // tail base

  const leg = (x, back) => [
    ...(back ? [E("coat", hipX + 1, cy + 3, D.thigh, D.thigh * 1.15)] : []),
    R("coat", x - D.w / 2, legTop, D.w, G - legTop - 2.5, D.w / 2),
    E("coat", x + 2.4, G - 3.2, D.paw, 3.9),
    E("mark", x + 2.6, G - 3.6, D.paw * 0.72, 2.8)
  ];
  const far = (shapes) => shapes.concat(shapes.filter((s) => /pr-coat/.test(s)).map((s) => s.replace('class="pr-coat"', 'class="pr-shade"')));

  const parts = {
    shadow: [E("shadowfill", cx + 6, G + 0.8, D.bx + 10, 4.2)],
    tail: [E("coat", tx - 6.5, ty - D.tail * 0.7, 4.8, D.tail, -38), E("mark", tx - 12.4, ty - D.tail * 1.42, 3.4, 3.8, -38)],
    legBackFar: far(leg(hipX - 6, true).slice(1)),
    legFrontFar: far(leg(shX - 8, false)),
    body: [
      E("coat", shX + 5, cy - D.by * 0.55, 12.5, 15.5, -28),
      E("coat", cx, cy, D.bx, D.by),
      E("mark", shX + 4, cy + 4, 9, 10.5, -12),
      E("light", cx + 4, cy + D.by * 0.62, D.bx * 0.62, D.by * 0.3)
    ],
    legBackNear: leg(hipX + 2, true),
    legFrontNear: leg(shX, false),
    earFar: {
      drop: [E("coat", hx + 3, hy - 3, 6, 11, -10), E("shade", hx + 3, hy - 3, 6, 11, -10)],
      rose: [Pth("coat", `M${n(hx - 1)} ${n(hy - 12)} Q${n(hx - 3)} ${n(hy - 27)} ${n(hx + 11)} ${n(hy - 20)} Z`), Pth("shade", `M${n(hx - 1)} ${n(hy - 12)} Q${n(hx - 3)} ${n(hy - 27)} ${n(hx + 11)} ${n(hy - 20)} Z`)],
      bat: [Pth("coat", `M${n(hx - 2)} ${n(hy - 11)} L${n(hx - 2)} ${n(hy - 37)} L${n(hx + 12)} ${n(hy - 17)} Z`), Pth("shade", `M${n(hx - 2)} ${n(hy - 11)} L${n(hx - 2)} ${n(hy - 37)} L${n(hx + 12)} ${n(hy - 17)} Z`)]
    },
    head: [
      E("coat", hx, hy, D.hr + 1, D.hr - 1),
      E("mark", hx + 5, hy - 7, 3.2, 10, 32),
      E("light", hx + 16, hy + 7, 12.5, 8.6),
      E("ink", hx + 27.5, hy + 2.8, 4.4, 3.6),
      C("white", hx + 28.6, hy + 1.7, 1.1)
    ],
    eyes: {
      soft: [C("ink", ex, ey, 3.4), C("white", ex + 1.2, ey - 1.2, 1.1)],
      wide: [E("white", ex, ey, 4.7, 4.4), C("ink", ex + 0.4, ey, 3.1), C("white", ex + 1.5, ey - 1.2, 1)],
      whale: [E("white", ex + 0.8, ey, 5.2, 4.4), C("ink", ex - 2.2, ey + 0.4, 2.8), C("white", ex - 1.3, ey - 0.8, 0.9)],
      closed: [Pth("inkline", `M${n(ex - 4)} ${n(ey)} Q${n(ex)} ${n(ey + 3.8)} ${n(ex + 4)} ${n(ey)}`)]
    },
    brow: [Pth("inkline", `M${n(ex - 5)} ${n(ey - 7.5)} L${n(ex + 4.5)} ${n(ey - 5.5)}`)],
    mouth: {
      closed: [Pth("inkline", `M${n(mx)} ${n(my)} L${n(mx + 11)} ${n(my - 1)}`)],
      relaxed: [Pth("inkline", `M${n(mx - 1)} ${n(my - 1)} Q${n(mx + 5)} ${n(my + 5)} ${n(mx + 12)} ${n(my - 1.5)}`)],
      open: [E("mouth", mx + 6, my + 2, 6.2, 4.4), E("pink", mx + 6, my + 4.8, 3.8, 2.4)],
      tight: [Pth("inkline", `M${n(mx + 2)} ${n(my - 0.5)} L${n(mx + 9)} ${n(my - 1)}`)],
      growl: [Pth("mouth", `M${n(mx - 2)} ${n(my - 3)} L${n(mx + 12)} ${n(my - 3.5)} L${n(mx + 10)} ${n(my + 2.5)} L${n(mx)} ${n(my + 2.5)} Z`), Pth("white", `M${n(mx - 1)} ${n(my - 3)} L${n(mx + 1.5)} ${n(my - 0.6)} L${n(mx + 4)} ${n(my - 3.2)} L${n(mx + 6.5)} ${n(my - 0.8)} L${n(mx + 9)} ${n(my - 3.4)} L${n(mx + 11)} ${n(my - 3.4)} Z`)]
    },
    tongue: [E("pink", hx + 26, hy + 9.5, 2.6, 4.6, -20)],
    earNear: {
      drop: [E("coat", hx - 7, hy + 3, 7.6, 15.5, 12), E("shade", hx - 7, hy + 3, 7.6, 15.5, 12)],
      rose: [Pth("coat", `M${n(hx - 13)} ${n(hy - 5)} Q${n(hx - 17)} ${n(hy - 24)} ${n(hx + 1)} ${n(hy - 17)} Q${n(hx - 4)} ${n(hy - 10)} ${n(hx - 13)} ${n(hy - 5)} Z`), Pth("shade", `M${n(hx - 11)} ${n(hy - 8)} Q${n(hx - 13)} ${n(hy - 19)} ${n(hx - 2)} ${n(hy - 15)} Z`)],
      bat: [Pth("coat", `M${n(hx - 13)} ${n(hy - 8)} L${n(hx - 14)} ${n(hy - 37)} L${n(hx + 3)} ${n(hy - 16)} Z`), Pth("inner", `M${n(hx - 10.5)} ${n(hy - 11.5)} L${n(hx - 11.5)} ${n(hy - 30)} L${n(hx - 0.5)} ${n(hy - 17)} Z`)]
    },
    collar: [Pth("accentline", `M${n(hx - 15)} ${n(hy + 11)} Q${n(hx - 6)} ${n(hy + 22)} ${n(hx + 6)} ${n(hy + 18)}`), C("gold", hx - 5, hy + 21, 2.6)],
    bandana: [Pth("accent", `M${n(hx - 15)} ${n(hy + 12)} L${n(hx + 6)} ${n(hy + 18)} L${n(hx - 7)} ${n(hy + 32)} Z`)],
    zzz: [Pth("zline", `M${n(hx + 6)} ${n(hy - D.hr - 12)}h7l-7 7h7M${n(hx + 17)} ${n(hy - D.hr - 20)}h6l-6 6h6`)],
    snap: [Pth("fxline", `M${n(hx + 34)} ${n(hy - 4)} l8 -5 M${n(hx + 35)} ${n(hy + 4)} l10 0 M${n(hx + 34)} ${n(hy + 12)} l8 5`)]
  };

  /* Pivots: the point each part turns around, in viewBox units. */
  const pivots = {
    all: [cx, G], turn: [cx + 8, G], lean: [hipX, cy + 2],
    tail: [tx, ty], body: [cx, cy + D.by],
    legBackFar: [hipX - 6, cy], legFrontFar: [shX - 8, cy], legBackNear: [hipX + 2, cy], legFrontNear: [shX, cy],
    head: [shX + 6, cy - D.by * 0.6], earFar: [hx + 2, hy - 13], earNear: [hx - 7, hy - 12],
    eyes: [ex, ey], mouth: [mx + 5, my], tongue: [hx + 24.5, hy + 11], zzz: [hx + 10, hy - D.hr - 12], snap: [hx + 34, hy + 4]
  };
  /* metrics: numbers the poses use (style.js reads them as CSS variables), so a pose fits any proportions. */
  return { metrics: { leg: D.leg, hip: n(G - cy), reach: n(shX - hipX) }, pivots, parts };
}

/* Coat pattern tiles (merle-ish patches, brindle-ish stripes, spots). The rig gives each its own id and lays it over
   every pr-coat shape; pr-patfill is painted with the pattern colour of the chosen coat. */
export const PATTERNS = {
  merle: { w: 34, h: 30, svg: `<path class="pr-patfill" d="M3 4c4-3 9-1 9 4s-6 6-9 3-3-5 0-7z"/><path class="pr-patfill" d="M20 14c5-2 10 2 8 6s-8 5-10 1 0-6 2-7z"/><path class="pr-patfill" d="M6 22c2-2 6-1 6 2s-4 4-6 2-1-3 0-4z"/><path class="pr-patfill" d="M27 2c2-1 4 1 3 3s-4 2-4 0 0-2 1-3z"/>` },
  brindle: { w: 8, h: 14, svg: `<path class="pr-patline" d="M2 0q3 3.5 0 7t0 7" fill="none"/>` },
  spots: { w: 24, h: 22, svg: `<circle class="pr-patfill" cx="5" cy="6" r="3.2"/><circle class="pr-patfill" cx="17" cy="15" r="3.8"/><circle class="pr-patfill" cx="19" cy="3" r="2.2"/>` }
};

export const SIZES = { S: build("S"), M: build("M"), L: build("L") };
export default { id: ID, viewBox: VIEWBOX, ground: GROUND, sizes: SIZES, patterns: PATTERNS };
