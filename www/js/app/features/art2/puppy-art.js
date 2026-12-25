/* The redrawn puppy (art2 flag): art for the animated puppy's rig (features/pupanim, docs/puppy-art-spec.md), in the
   brand's flat, friendly style. Same contract as pupanim/art/standin.js (viewBox, ground line, part names, pivots,
   metrics, paint roles, coat pattern tiles), plus the optional parts the rig draws when art has them:
     brows   variants neutral, raised, worried, tense, soft (which one shows: features/art2/style.js, from the rig's
             data-ears, data-eyes, data-tail, data-clip and data-sig, so the brows always agree with the rest of the body)
     fx      head effects drawn in the outline colour: worry (a sweat drop and two strain lines), scent (sniffing puffs)
     fxBody  body effects: speed (lines behind the rump, zoomies)
   Every shape is one self-closing element whose class is its paint role; no colours here except in the pattern tiles.
   The extra roles this art uses (pr-ring, pr-tint, pr-toe, pr-blush, pr-browhalo, pr-shadowcore, pr-drop, pr-puff,
   pr-hi) are painted by features/art2/style.js. Shapes are generated from a few numbers per size so the three sizes
   stay one family; an illustrator's art can replace this file with literal strings (docs/art2.md). */

export const ID = "art2";
export const VIEWBOX = "0 0 180 140";
export const GROUND = 130;

/* Per size: legs under the body (L), body length and height (BL, BH), head radius (HR), leg width (LW), paw (PAW),
   tail length (TAIL). Small breeds: shorter legs and a bigger head for the body; large: longer legs and body. */
const DIMS = {
  S: { L: 12, BL: 50, BH: 26, HR: 22.5, LW: 10, PAW: 6.8, TAIL: 10 },
  M: { L: 17, BL: 55, BH: 28, HR: 22.5, LW: 10.5, PAW: 7.4, TAIL: 12.5 },
  L: { L: 24, BL: 63, BH: 30, HR: 23.5, LW: 11.5, PAW: 8.3, TAIL: 15 }
};

export const n = (x) => Math.round(x * 10) / 10;
const el = (tag, role, attrs) => `<${tag} class="pr-${role}" ${Object.entries(attrs).map(([k, v]) => `${k}="${typeof v === "number" ? n(v) : v}"`).join(" ")}/>`;
export const E = (role, cx, cy, rx, ry, rot) => el("ellipse", role, Object.assign({ cx, cy, rx, ry }, rot ? { transform: `rotate(${n(rot)} ${n(cx)} ${n(cy)})` } : {}));
export const C = (role, cx, cy, r) => el("circle", role, { cx, cy, r });
/* Paths are written with numbers in a template; P() rounds every number in it. */
export const P = (role, d) => el("path", role, { d: d.replace(/-?\d+(\.\d+)?/g, (m) => String(n(+m))) });

/* The puppy's form. Another dog drawn in this style (art2/adult-art.js, the adult dog) gives its own: where the head
   sits on the body (hdx, hdy: in head radii from the front top of the body), the nose (nose, noseY) and eyes (e1,
   e2: offsets from the head's centre in head radii; eye: their size; ear: the ears' size), and optionally its own
   shapes for some parts (parts: its head, body, tail...) and a wrapper for the eyes, mouth and tongue (wrap). Left out, each is the puppy's, so the puppy is drawn exactly as
   before. */
export const PUPPY_FORM = { hdx: 0.5, hdy: 0.5, nose: 1.2, noseY: 0.12, e1: [0.16, -0.1], e2: [0.7, -0.17], eye: 1, ear: 1 };

export function build(D, F = PUPPY_FORM) {
  const G = GROUND, cx = 78;
  const bx0 = cx - D.BL / 2, bx1 = cx + D.BL / 2;
  const yb = G - D.L - 4, yt = yb - D.BH, cy = (yt + yb) / 2;
  const hipX = bx0 + 13, shX = bx1 - 13;
  const R = D.HR, hx = bx1 + R * F.hdx, hy = yt - R * F.hdy;
  const tx = bx0 + 4, ty = yt + 7;
  const Nx = hx + R * F.nose, Ny = hy + R * F.noseY;          // nose
  const E1 = [hx + R * F.e1[0], hy + R * F.e1[1]], E2 = [hx + R * F.e2[0], hy + R * F.e2[1]]; // near and far eye
  const wrap = F.wrap || ((part, shapes) => shapes);

  /* A front leg from its shoulder (x, top) to the ground, a paw and two toe lines. */
  const frontLeg = (x, top, far) => {
    const w1 = D.LW / 2 + 0.6, w2 = D.LW / 2 - 1.3, pw = D.PAW;
    return [
      P("coat", `M${x - w1} ${top + 4} C${x - w1} ${top - 4} ${x + w1} ${top - 4} ${x + w1} ${top + 4} C${x + w1 + 0.4} ${top + 13} ${x + w2 + 1.2} ${G - 12} ${x + w2 + 1.2} ${G - 4} L${x - w2} ${G - 4} C${x - w2} ${G - 12} ${x - w1 - 0.4} ${top + 13} ${x - w1} ${top + 4} Z`),
      E("coat", x + 1.6, G - pw * 0.5, pw, pw * 0.56),
      E("mark", x + 1.8, G - pw * 0.52, pw * 0.82, pw * 0.42),
      ...(far ? [] : [P("toe", `M${x + 2.4} ${G - pw * 0.9} l0.6 2.2 M${x + 5.2} ${G - pw * 0.8} l0.5 2`)])
    ];
  };
  /* A back leg: a thigh that tapers to the hock and down to the paw (the round rump is in the body). */
  const backLeg = (x, top, far) => {
    const t = D.BH * 0.4, w = D.LW / 2 - 0.8, w2 = D.LW / 2 - 1.2, pw = D.PAW;
    const Kx = x + t * 0.55, Ky = top + t * 1.25, Hx = x - 3.5, Hy = G - 11;
    return [
      P("coat", `M${x - t * 0.85} ${top + 2} C${x - t} ${top - t * 0.9} ${x + t} ${top - t} ${x + t} ${top + 1} C${x + t} ${top + t * 0.8} ${Kx + 2} ${Ky - 3} ${Kx} ${Ky} C${Kx - 1} ${Ky + 4} ${Hx + w} ${Hy - 5} ${Hx + w} ${Hy} L${x + w2 - 1.5} ${G - 4} L${x - w2 - 3} ${G - 4} C${x - w2 - 3} ${G - 8} ${Hx - w} ${Hy + 3} ${Hx - w} ${Hy} C${Hx - w} ${Hy - 6} ${x - t} ${top + t} ${x - t * 0.85} ${top + 2} Z`),
      E("coat", x - 1.8, G - pw * 0.5, pw, pw * 0.56),
      E("mark", x - 1.6, G - pw * 0.52, pw * 0.82, pw * 0.42),
      ...(far ? [] : [P("toe", `M${x - 0.8} ${G - pw * 0.9} l0.6 2.2 M${x + 2} ${G - pw * 0.8} l0.5 2`)])
    ];
  };
  /* Far legs: drawn darker (a tint over every coat shape). */
  const far = (shapes) => shapes.concat(shapes.filter((s) => /pr-coat/.test(s)).map((s) => s.replace('class="pr-coat"', 'class="pr-shade"')));

  const ex = (e, dx, dy) => [e[0] + dx, e[1] + dy];
  const eye = {
    soft: (e, k) => [E("ring", e[0], e[1], 4.4 * k, 5 * k), E("ink", e[0], e[1], 3.3 * k, 3.9 * k), C("white", e[0] + 1.2 * k, e[1] - 1.5 * k, 1.35 * k), C("white", e[0] - 1.1 * k, e[1] + 1.5 * k, 0.6 * k)],
    wide: (e, k) => [E("ring", e[0], e[1], 5.4 * k, 5.9 * k), E("white", e[0], e[1], 4.4 * k, 4.9 * k), E("ink", e[0] + 0.3 * k, e[1] + 0.2 * k, 3 * k, 3.4 * k), C("white", e[0] + 1.3 * k, e[1] - 1.2 * k, 1.1 * k)],
    whale: (e, k) => [E("ring", e[0], e[1], 5.4 * k, 5.4 * k), E("white", e[0], e[1], 4.6 * k, 4.4 * k), E("ink", e[0] - 2.2 * k, e[1] + 0.3 * k, 2.4 * k, 3.2 * k), C("white", e[0] - 1.6 * k, e[1] - 1 * k, 0.8 * k)],
    closed: (e, k) => [P("inkline", `M${e[0] - 3.8 * k} ${e[1] - 0.4} Q${e[0]} ${e[1] + 3.4 * k} ${e[0] + 3.8 * k} ${e[1] - 0.4}`)]
  };
  const ek = R / 21 * F.eye, eyes = (v) => wrap("eye", eye[v](E1, ek), E1).concat(wrap("eye", eye[v](E2, 0.8 * ek), E2));
  /* Brows: a short ink stroke over a light one, so they read on dark and light coats alike. */
  const brow = (a, b, c) => { const d = `M${a[0]} ${a[1]} Q${b[0]} ${b[1]} ${c[0]} ${c[1]}`; return [P("browhalo", d), P("inkline", d)]; };
  const brows = (dyIn, dyOut, arch) => brow(ex(E1, -3.6, -6.6 + dyOut), ex(E1, 0, -7.6 + (dyIn + dyOut) / 2 - arch), ex(E1, 3.4, -6.6 + dyIn))
    .concat(brow(ex(E2, -2.6, -6.4 + dyIn), ex(E2, 0.2, -7.2 + (dyIn + dyOut) / 2 - arch * 0.8), ex(E2, 2.8, -6.2 + dyOut)));

  const ear = {
    drop: (x, y, k, faces) => [
      P("coat", `M${x - 4 * k} ${y - 1} C${x + 5 * k} ${y - 4} ${x + 9 * k} ${y + 6} ${x + 7 * k} ${y + 17 * k} C${x + 6 * k} ${y + 24 * k} ${x - 3 * k} ${y + 26 * k} ${x - 6.5 * k} ${y + 20 * k} C${x - 9.5 * k} ${y + 13 * k} ${x - 9 * k} ${y + 3} ${x - 4 * k} ${y - 1} Z`),
      P(faces ? "tint" : "shade", `M${x - 4 * k} ${y - 1} C${x + 5 * k} ${y - 4} ${x + 9 * k} ${y + 6} ${x + 7 * k} ${y + 17 * k} C${x + 6 * k} ${y + 24 * k} ${x - 3 * k} ${y + 26 * k} ${x - 6.5 * k} ${y + 20 * k} C${x - 9.5 * k} ${y + 13 * k} ${x - 9 * k} ${y + 3} ${x - 4 * k} ${y - 1} Z`)
    ],
    rose: (x, y, k, faces) => [
      P("coat", `M${x - 6 * k} ${y + 3} C${x - 8 * k} ${y - 8 * k} ${x + 3 * k} ${y - 13 * k} ${x + 12 * k} ${y - 7 * k} C${x + 8 * k} ${y - 5 * k} ${x + 5 * k} ${y - 1} ${x + 4 * k} ${y + 5} Z`),
      P(faces ? "inner" : "shade", `M${x - 3.5 * k} ${y + 1} C${x - 4.5 * k} ${y - 6 * k} ${x + 2 * k} ${y - 9 * k} ${x + 8 * k} ${y - 6.5 * k} C${x + 4 * k} ${y - 4 * k} ${x + 2 * k} ${y - 1} ${x + 1 * k} ${y + 2} Z`)
    ],
    bat: (x, y, k, faces) => [
      P("coat", `M${x - 7 * k} ${y + 4} C${x - 9 * k} ${y - 9 * k} ${x - 6 * k} ${y - 21 * k} ${x - 1 * k} ${y - 27 * k} C${x + 5 * k} ${y - 20 * k} ${x + 10 * k} ${y - 9 * k} ${x + 9 * k} ${y + 3} Z`),
      P(faces ? "inner" : "shade", `M${x - 3.8 * k} ${y + 1} C${x - 5 * k} ${y - 8 * k} ${x - 3.4 * k} ${y - 16 * k} ${x - 0.8 * k} ${y - 20 * k} C${x + 3 * k} ${y - 14 * k} ${x + 5.6 * k} ${y - 7 * k} ${x + 5 * k} ${y + 1} Z`)
    ]
  };
  const nearEar = [hx - R * 0.5, hy - R * 0.66], farEar = [hx + R * 0.42, hy - R * 0.92], ek2 = F.ear;

  const mouth = {
    closed: [P("inkline", `M${Nx - 0.6} ${Ny + 3.2} L${Nx - 1} ${Ny + 6.2} M${Nx - 7.6} ${Ny + 5} Q${Nx - 4.4} ${Ny + 8.6} ${Nx - 1} ${Ny + 6.2} Q${Nx + 1.6} ${Ny + 8.2} ${Nx + 3.4} ${Ny + 5.6}`)],
    relaxed: [P("mouth", `M${Nx - 8.4} ${Ny + 5} Q${Nx - 3} ${Ny + 14.5} ${Nx + 3.4} ${Ny + 5.6} Q${Nx - 2.5} ${Ny + 7.4} ${Nx - 8.4} ${Ny + 5} Z`), E("pink", Nx - 2.8, Ny + 10, 2.6, 2.6), P("inkline", `M${Nx - 0.6} ${Ny + 3.2} L${Nx - 0.9} ${Ny + 6.4}`)],
    open: [P("mouth", `M${Nx - 9.4} ${Ny + 4.8} Q${Nx - 7} ${Ny + 15.5} ${Nx - 1.6} ${Ny + 15} Q${Nx + 3.6} ${Ny + 14} ${Nx + 3.6} ${Ny + 5.4} Q${Nx - 3} ${Ny + 7.4} ${Nx - 9.4} ${Ny + 4.8} Z`), P("pink", `M${Nx - 6.6} ${Ny + 12.6} Q${Nx - 3} ${Ny + 9} ${Nx + 0.8} ${Ny + 12.4} Q${Nx - 0.4} ${Ny + 16.4} ${Nx - 3.2} ${Ny + 16.2} Q${Nx - 5.8} ${Ny + 16} ${Nx - 6.6} ${Ny + 12.6} Z`), P("inkline", `M${Nx - 0.6} ${Ny + 3.2} L${Nx - 0.9} ${Ny + 5}`)],
    tight: [P("inkline", `M${Nx - 0.6} ${Ny + 3.2} L${Nx - 0.9} ${Ny + 6} M${Nx - 11} ${Ny + 6.6} L${Nx + 2} ${Ny + 6.2}`)],
    growl: [P("mouth", `M${Nx - 9} ${Ny + 4.5} L${Nx + 3.4} ${Ny + 4.4} L${Nx + 2} ${Ny + 10} L${Nx - 8} ${Ny + 9.6} Z`), P("white", `M${Nx - 8.2} ${Ny + 4.6} L${Nx - 6.6} ${Ny + 7.2} L${Nx - 5} ${Ny + 4.6} L${Nx - 3.2} ${Ny + 7.4} L${Nx - 1.4} ${Ny + 4.6} L${Nx + 0.4} ${Ny + 7.2} L${Nx + 2.4} ${Ny + 4.6} Z`), P("inkline", `M${Nx - 7} ${Ny - 3.2} q1.6 -1.6 3.2 0 M${Nx - 3.4} ${Ny - 4} q1.4 -1.4 2.8 0`)]
  };

  const parts = {
    shadow: [E("shadowfill", cx + 6, G + 0.6, D.BL * 0.66, 4.6), E("shadowcore", cx + 6, G + 0.3, D.BL * 0.44, 2.6)],
    tail: [
      P("coat", `M${tx + 4} ${ty + 4} C${tx - 6} ${ty + 2.5} ${tx - 13} ${ty - 5} ${tx - 14} ${ty - D.TAIL - 3} C${tx - 14.5} ${ty - D.TAIL - 8} ${tx - 8} ${ty - D.TAIL - 9} ${tx - 7.6} ${ty - D.TAIL - 3.5} C${tx - 7.2} ${ty - 8} ${tx - 2} ${ty - 5} ${tx + 4.5} ${ty - 4} Z`),
      E("mark", tx - 11, ty - D.TAIL - 5, 3, 3.6, -8)
    ],
    legBackFar: far(backLeg(hipX - 7, cy + 4, true)),
    legFrontFar: far(frontLeg(shX - 8, cy + 2, true)),
    body: [
      E("coat", bx1 - 1, yt + 6, 11.5, 14, -32),
      E("coat", hipX + 1, cy + 2, D.BH * 0.5, D.BH * 0.52, -6),
      P("coat", `M${bx0 + 1} ${cy} C${bx0 + 1} ${yt + 2} ${bx0 + 13} ${yt - 0.5} ${cx - 2} ${yt + 1} C${bx1 - 16} ${yt + 2.2} ${bx1 - 3} ${yt - 3} ${bx1 + 3.5} ${cy - 1} C${bx1 + 7} ${yb - 6} ${bx1 - 3} ${yb + 1.2} ${bx1 - 14} ${yb} C${cx} ${yb + 2.2} ${bx0 + 14} ${yb + 1.2} ${bx0 + 7} ${yb - 3} C${bx0 + 1.5} ${yb - 7} ${bx0 + 1} ${cy + 3} ${bx0 + 1} ${cy} Z`),
      E("light", cx + 3, yb - 3.4, D.BL * 0.3, 3.8),
      E("mark", bx1 - 1.5, cy + 2, 7.4, D.BH * 0.4, -14),
      E("mark", bx1 + 1, yt + 9, 6, 9, -28)
    ],
    legBackNear: backLeg(hipX, cy + 4, false),
    legFrontNear: frontLeg(shX, cy + 2, false),
    earFar: { drop: ear.drop(farEar[0] + 4, farEar[1] + 4, 0.62 * ek2, false), rose: ear.rose(farEar[0], farEar[1] + 2, 0.78 * ek2, false), bat: ear.bat(farEar[0] + 1, farEar[1] + 3, 0.86 * ek2, false) },
    head: [
      E("coat", hx, hy, R, R * 0.9),
      E("coat", hx + R * 0.34, hy + R * 0.36, R * 0.74, R * 0.54),
      E("light", hx + R * 0.78, hy + R * 0.34, R * 0.56, R * 0.42),
      E("mark", hx + R * 0.47, hy - R * 0.5, 2.8, 8.4, 28),
      E("mark", hx + R * 0.8, hy + R * 0.36, R * 0.5, R * 0.36),
      E("blush", hx + R * 0.36, hy + R * 0.42, 3.6, 2.1),
      P("ink", `M${Nx - 4.6} ${Ny - 1.4} Q${Nx - 0.4} ${Ny - 4.6} ${Nx + 3.6} ${Ny - 1.6} Q${Nx + 3.4} ${Ny + 2.8} ${Nx - 0.6} ${Ny + 3.4} Q${Nx - 4.6} ${Ny + 2.6} ${Nx - 4.6} ${Ny - 1.4} Z`),
      E("hi", Nx - 0.8, Ny - 1.8, 1.5, 0.8, -10)
    ],
    eyes: { soft: eyes("soft"), wide: eyes("wide"), whale: eyes("whale"), closed: eyes("closed") },
    brow: [],
    brows: { neutral: brows(0, 0, 0.6), raised: brows(-2.2, -1.6, 1.4), worried: brows(-2.6, 1.4, -0.2), tense: brows(2, -1.4, -0.4), soft: brows(0.8, 0.8, 0.2) },
    mouth: Object.fromEntries(Object.entries(mouth).map(([k, v]) => [k, wrap("mouth", v, [Nx, Ny])])),
    tongue: wrap("tongue", [E("pink", Nx + 1.2, Ny + 1.4, 2.4, 4.4, -28)], [Nx, Ny]),
    earNear: { drop: ear.drop(nearEar[0], nearEar[1], ek2, true), rose: ear.rose(nearEar[0], nearEar[1], ek2, true), bat: ear.bat(nearEar[0], nearEar[1], ek2, true) },
    collar: [P("accentline", `M${hx - R * 0.78} ${hy + R * 0.62} Q${hx - R * 0.2} ${hy + R * 1.18} ${hx + R * 0.36} ${hy + R * 0.92}`), C("gold", hx - R * 0.16, hy + R * 1.06, 2.7)],
    bandana: [P("accent", `M${hx - R * 0.8} ${hy + R * 0.62} L${hx + R * 0.36} ${hy + R * 0.92} L${hx - R * 0.36} ${hy + R * 1.62} Z`)],
    zzz: [P("zline", `M${hx + 4} ${hy - R - 9}h7l-7 7h7M${hx + 15} ${hy - R - 18}h5l-5 5h5`)],
    snap: [P("fxline", `M${Nx + 7} ${Ny - 6} l7 -5 M${Nx + 8} ${Ny + 2} l9 0 M${Nx + 7} ${Ny + 10} l7 5`)],
    fx: {
      worry: [P("drop", `M${hx - R * 0.95} ${hy - R * 0.98} q-3.2 4.6 -3.2 6.4 a3.2 3.2 0 0 0 6.4 0 q0 -1.8 -3.2 -6.4 Z`), P("fxline", `M${hx - R * 0.2} ${hy - R * 1.25} l-1.4 -4.2 M${hx + R * 0.18} ${hy - R * 1.3} l0.4 -4.4`)],
      scent: [C("puff", Nx + 6, Ny + 7, 1.6), C("puff", Nx + 10, Ny + 4, 1.3), C("puff", Nx + 9, Ny + 10.5, 1.1)]
    },
    fxBody: { speed: [P("fxline", `M${bx0 - 6} ${cy - 6} h-12 M${bx0 - 4} ${cy + 1} h-16 M${bx0 - 6} ${cy + 8} h-10`)] }
  };

  /* Another dog's own shapes for some parts (F.parts: its head, body, tail...), from the same measurements. */
  if (F.parts) Object.assign(parts, F.parts({ D, G, cx, bx0, bx1, yb, yt, cy, hipX, shX, R, hx, hy, tx, ty, Nx, Ny, E1, E2 }));

  /* Pivots: the point each part turns around, in viewBox units (docs/puppy-art-spec.md). */
  const pivots = {
    all: [cx, G], turn: [cx + 8, G], lean: [hipX, cy + 2],
    tail: [tx + 1, ty + 1], body: [cx, yb],
    legBackFar: [hipX - 7, cy + 2], legFrontFar: [shX - 8, cy], legBackNear: [hipX, cy + 2], legFrontNear: [shX, cy],
    head: [bx1 + 1, yt + 4], earFar: farEar, earNear: nearEar, brows: [(E1[0] + E2[0]) / 2, E1[1] - 6],
    eyes: [(E1[0] + E2[0]) / 2, (E1[1] + E2[1]) / 2], mouth: [Nx - 2, Ny + 6], tongue: [Nx - 1, Ny + 5], zzz: [hx + 8, hy - R - 9], snap: [Nx + 7, Ny + 2]
  };
  return { metrics: { leg: n(G - yb + 2), hip: n(G - cy), reach: n(shX - hipX) }, pivots, parts };
}

/* Coat pattern tiles: merle patches, brindle stripes, spots (pr-patfill and pr-patline take the coat's pattern colour). */
export const PATTERNS = {
  merle: { w: 40, h: 34, svg: `<path class="pr-patfill" d="M4 5c5-4 12-2 12 4 0 5-7 8-11 5-4-2-5-6-1-9z"/><path class="pr-patfill" d="M23 17c6-3 13 1 11 7-1 5-10 6-13 2-2-3-1-7 2-9z"/><path class="pr-patfill" d="M7 25c3-2 7-1 7 2 0 4-5 5-7 3-2-1-2-4 0-5z"/><path class="pr-patfill" d="M30 3c2-1 5 0 4 3-1 3-5 2-5 0 0-1 0-2 1-3z"/>` },
  brindle: { w: 9, h: 16, svg: `<path class="pr-patline" d="M2.5 0q3.5 4 0 8t0 8" fill="none"/>` },
  spots: { w: 26, h: 24, svg: `<ellipse class="pr-patfill" cx="6" cy="7" rx="3.6" ry="3.2"/><ellipse class="pr-patfill" cx="18" cy="16" rx="4.2" ry="3.6"/><circle class="pr-patfill" cx="21" cy="4" r="2.2"/>` }
};

export const SIZES = { S: build(DIMS.S), M: build(DIMS.M), L: build(DIMS.L) };
/* cls: a class the rig adds to every <svg> drawn with this art, so its stylesheet applies to it alone. */
export default { id: ID, cls: "pr-art2", viewBox: VIEWBOX, ground: GROUND, sizes: SIZES, patterns: PATTERNS };
