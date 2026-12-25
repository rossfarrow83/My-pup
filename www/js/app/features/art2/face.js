/* The redrawn puppy's face (art2 flag): the front-on face used in lessons, the reading test, the games and the
   practice cards (features/puppy/drawing.js puppy(b, mood)), in the same style as the redrawn body. Same moods,
   viewBox and wording as the old face, so every caller is unchanged.

   Every mood is told by shapes as well as colour (colour-blind safe): the brows' angle, the ears' angle, the eyes'
   shape and where they look, the mouth's shape, and a sweat drop for the worried ones. A self-contained SVG with its
   colours inline, so it also works as a picture. */
import { t } from "../../core/i18n.js";
import { esc } from "../../core/ui.js";
import { lum, mix } from "../pupanim/looks.js";

const INK = "#17201B", CREAM = "#F6EFE6", PINK = "#E8798F", MOUTH = "#5A1F2A", LINE = `stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"`;


/* What each mood looks like: eyes, brows, ears, mouth, a sweat drop, the head turned. */
const MOODS = {
  happy: { eyes: "soft", brows: "neutral", ears: 0, mouth: "smile" },
  needy: { eyes: "soft", brows: "worried", ears: 1, mouth: "small", drop: true },
  asleep: { eyes: "closed", brows: "soft", ears: 0, mouth: "rest", z: true },
  away: { eyes: "side", brows: "neutral", ears: 1, mouth: "rest", turn: true },
  lick: { eyes: "soft", brows: "worried", ears: 1, mouth: "lick", drop: true },
  yawn: { eyes: "closed", brows: "worried", ears: 1, mouth: "yawn" },
  whale: { eyes: "whale", brows: "worried", ears: 2, mouth: "tight", drop: true },
  stiff: { eyes: "hard", brows: "tense", ears: -1, mouth: "tight" },
  hyper: { eyes: "wide", brows: "raised", ears: -1, mouth: "open" },
  growl: { eyes: "hard", brows: "tense", ears: 2, mouth: "growl" }
};
const LABEL = { happy: "relaxed", needy: "needs_something", asleep: "asleep", away: "head_turned_away", lick: "licking_its_lips", yawn: "yawning", whale: "stiff_whites_of_the_eyes", stiff: "still_and_tense", hyper: "overexcited", growl: "growling_teeth_showing" };

/* One ear, the left; the right is its mirror. back: 0 neutral, 1 back, 2 pinned back, -1 pricked forward. */
function ear(kind, c, back) {
  const tint = `fill="rgba(0,0,0,.12)"`;
  if (kind === "bat") {
    const a = [-6, 0, 24, 40][back + 1];
    return `<g transform="rotate(${-a} 40 36)"><path d="M28 46 C22 30 24 12 31 4 C42 10 50 22 53 33 Z" fill="${c}" ${LINE}/><path d="M32 40 C28 27 29 17 33 11 C40 17 45 25 47 32 Z" fill="${PINK}" opacity=".75"/></g>`;
  }
  if (kind === "rose") {
    const a = [-10, 0, 16, 30][back + 1];
    return `<g transform="rotate(${-a} 42 34)"><path d="M33 40 C22 28 26 13 44 16 C41 22 40 28 42 36 Z" fill="${c}" ${LINE}/><path d="M35 34 C29 26 31 19 40 19 C38 24 38 28 39 33 Z" fill="${PINK}" opacity=".55"/></g>`;
  }
  const a = [-8, 0, 9, 15][back + 1], up = back > 0 ? -2 * back : 0;
  return `<g transform="translate(${back > 0 ? 2 * back : 0} ${up}) rotate(${a} 38 28)"><path d="M38 26 C24 22 12 34 13 54 C14 70 20 80 29 79 C38 78 41 62 43 44 Z" fill="${c}" ${LINE}/><path d="M38 26 C24 22 12 34 13 54 C14 70 20 80 29 79 C38 78 41 62 43 44 Z" ${tint}/></g>`;
}
const mirror = (svg) => `<g transform="translate(120 0) scale(-1 1)">${svg}</g>`;

function eyes(kind, light) {
  const one = (x, look) => {
    const y = 52;
    if (kind === "closed") return `<path d="M${x - 7} ${y} Q${x} ${y + 6} ${x + 7} ${y}" fill="none" stroke="${INK}" stroke-width="2.8" stroke-linecap="round"/>`;
    if (kind === "whale") return `<ellipse cx="${x}" cy="${y}" rx="8.2" ry="7.6" fill="${light}"/><ellipse cx="${x}" cy="${y}" rx="7" ry="6.6" fill="#FFF"/><ellipse cx="${x - 3.4}" cy="${y + 0.6}" rx="3.6" ry="4.6" fill="${INK}"/><circle cx="${x - 2.4}" cy="${y - 1}" r="1.2" fill="#FFF"/>`;
    if (kind === "wide") return `<ellipse cx="${x}" cy="${y}" rx="8.2" ry="8.8" fill="${light}"/><ellipse cx="${x}" cy="${y}" rx="7" ry="7.6" fill="#FFF"/><circle cx="${x}" cy="${y + 0.4}" r="4.6" fill="${INK}"/><circle cx="${x + 1.8}" cy="${y - 1.6}" r="1.7" fill="#FFF"/>`;
    const dx = look || 0, small = kind === "hard";
    return `<ellipse cx="${x}" cy="${y}" rx="7" ry="7.8" fill="${light}"/><ellipse cx="${x + dx}" cy="${y}" rx="${small ? 4.4 : 5.3}" ry="${small ? 5 : 6.1}" fill="${INK}"/><circle cx="${x + dx + 1.9}" cy="${y - 2.3}" r="${small ? 1.4 : 2}" fill="#FFF"/>${small ? "" : `<circle cx="${x + dx - 1.7}" cy="${y + 2.4}" r=".9" fill="#FFF"/>`}`;
  };
  const look = kind === "side" ? -2.4 : 0;
  return one(44, look) + one(76, look);
}

function brows(kind, light) {
  const L = { neutral: "M37 42 Q44 38.5 51 41.5", raised: "M37 38.5 Q44 33 51 37", worried: "M37 43 Q44 41 51 36.5", tense: "M37 37 Q44 39 51 43.5", soft: "M37.5 44 Q44 42.4 50.5 44" }[kind];
  const one = `<path d="${L}" fill="none" stroke="${light}" stroke-width="5.4" stroke-linecap="round"/><path d="${L}" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
  return one + mirror(one);
}

function mouth(kind) {
  const line = (d, w = 2.6) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const philtrum = line("M60 68 L60 72.5");
  switch (kind) {
    case "smile": return `<path d="M48 72 Q60 92 72 72 Q60 77 48 72 Z" fill="${MOUTH}"/><path d="M53.5 81 Q60 76 66.5 81 Q66 87 60 87.5 Q54 87 53.5 81 Z" fill="${PINK}"/>` + philtrum;
    case "small": return philtrum + line("M52 77.5 Q56 73.5 60 72.5 Q64 73.5 68 77.5");
    case "rest": return philtrum + line("M51 74 Q55.5 78.5 60 72.5 Q64.5 78.5 69 74");
    case "lick": return philtrum + line("M50 75 Q60 73.5 70 75") + `<ellipse cx="66.5" cy="70.5" rx="4.6" ry="6.6" fill="${PINK}" transform="rotate(-20 66.5 70.5)"/>`;
    case "yawn": return `<ellipse cx="60" cy="81" rx="10.5" ry="11.5" fill="${MOUTH}"/><ellipse cx="60" cy="87" rx="6.4" ry="4" fill="${PINK}"/><path d="M52 72 l1.6 4 l1.6 -4 Z M65 72 l1.6 4 l1.6 -4 Z" fill="#FFF"/>`;
    case "tight": return philtrum + line("M46 75.5 L74 75.5");
    case "open": return `<path d="M46 71.5 Q60 97 74 71.5 Q60 76.5 46 71.5 Z" fill="${MOUTH}"/><path d="M52.5 83 Q60 77 67.5 83 Q67 90.5 60 91 Q53 90.5 52.5 83 Z" fill="${PINK}"/>` + philtrum;
    case "growl": return `<path d="M45 72 L75 72 L72 83 L48 83 Z" fill="${MOUTH}"/><path d="M46 72 L49 77 L52 72 L55 77 L58 72 L61 77 L64 72 L67 77 L70 72 L73 77 L74.5 72 Z" fill="#FFF"/>` + line("M51 57 q3 -3 6 0 M63 57 q3 -3 6 0", 2);
    default: return philtrum;
  }
}

export function face(b, mood) {
  const m = MOODS[mood] ? mood : "happy", M = MOODS[m];
  const c = b.coat || "#C9A26B", dark = lum(c) < 0.12, light = mix(c, "#FFFFFF", dark ? 0.32 : 0.55);
  const earKind = ["drop", "rose", "bat"].includes(b.ear) ? b.ear : "drop";
  const ears = ear(earKind, c, M.ears) + mirror(ear(earKind, c, M.ears));
  const head = `<path d="M60 22 C82 22 96 36 96 54 C96 66 92 74 86 80 C80 87 70 90 60 90 C50 90 40 87 34 80 C28 74 24 66 24 54 C24 36 38 22 60 22 Z" fill="${c}" ${LINE}/>`;
  const patch = b.patch ? `<path d="M55.5 23 Q60 21 64.5 23 L63 58 Q60 61 57 58 Z" fill="${CREAM}"/>` : "";
  const muzzle = `<ellipse cx="60" cy="71" rx="19" ry="13.5" fill="${b.patch ? CREAM : light}"/>`;
  const blush = `<ellipse cx="35" cy="67" rx="5" ry="3" fill="${PINK}" opacity=".4"/><ellipse cx="85" cy="67" rx="5" ry="3" fill="${PINK}" opacity=".4"/>`;
  const nose = `<path d="M51.5 61 Q60 55.5 68.5 61 Q67.5 68.5 60 69.2 Q52.5 68.5 51.5 61 Z" fill="${INK}"/><ellipse cx="57" cy="59.8" rx="2.8" ry="1.3" fill="#FFF" opacity=".85"/>`;
  const drop = M.drop ? `<path d="M95 24 q-4.2 6 -4.2 8.4 a4.2 4.2 0 0 0 8.4 0 q0 -2.4 -4.2 -8.4 Z" fill="#BFE0F5" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>` : "";
  const z = M.z ? `<path d="M88 14 h7 l-7 7 h7 M99 6 h5 l-5 5 h5" fill="none" stroke="#2F6B4F" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` : "";
  const turn = M.turn ? ` transform="rotate(-11 60 60)"` : "";
  const label = esc(b.label || t("puppy.drawing.puppy", { name: b.name })) + ", " + t("puppy.drawing." + LABEL[m]);
  return `<svg viewBox="0 0 120 104" role="img" aria-label="${label}" data-mood="${m}"><g${turn}>${ears}${head}${patch}${muzzle}${blush}${eyes(M.eyes, light)}${brows(M.brows, light)}${nose}${mouth(M.mouth)}</g>${drop}${z}</svg>`;
}
export const FACE_MOODS = Object.keys(MOODS);
/* Each mood's wording key (puppy.drawing.<key>), for the adult dog's face (adult.js). */
export const FACE_LABEL = LABEL;

/* The adult dog's face (art2/adult.js, the adult rescue dog course): the same moods, ears, eyes, brows and mouths as
   the puppy's, on an adult's head: longer, with a longer muzzle (the nose and mouth lower), smaller eyes set higher,
   and no blush. senior: an older dog's grey muzzle and brows (a style option). label: its accessible name. */
const at = (x, y, sx, sy, tx, ty) => `translate(${tx} ${ty}) scale(${sx} ${sy}) translate(${-x} ${-y})`;
export function adultFace(b, mood, label, senior) {
  const m = MOODS[mood] ? mood : "happy", M = MOODS[m];
  const c = b.coat || "#C9A26B", dark = lum(c) < 0.12, light = mix(c, "#FFFFFF", dark ? 0.32 : 0.55);
  const earKind = ["drop", "rose", "bat"].includes(b.ear) ? b.ear : "drop";
  const ears = `<g transform="translate(0 -5)">${ear(earKind, c, M.ears) + mirror(ear(earKind, c, M.ears))}</g>`;
  const head = `<path d="M60 15 C79 15 91 28 91 45 C91 56 88 64 85 72 C80 86 71 97 60 97 C49 97 40 86 35 72 C32 64 29 56 29 45 C29 28 41 15 60 15 Z" fill="${c}" ${LINE}/>`;
  const patch = b.patch ? `<path d="M56 16 Q60 14 64 16 L63.5 56 Q60 59 56.5 56 Z" fill="${CREAM}"/>` : "";
  const muzzle = `<path d="M60 52 C73 52 79 62 78 76 C77 88 69 95 60 95 C51 95 43 88 42 76 C41 62 47 52 60 52 Z" fill="${b.patch ? CREAM : light}"/>`;
  const grey = senior ? `<g fill="#D4D0C8" opacity=".88"><path d="M60 58 C70 58 75 66 74.5 77 C74 87 68 92 60 92 C52 92 46 87 45.5 77 C45 66 50 58 60 58 Z"/><ellipse cx="47" cy="38" rx="5" ry="2.4"/><ellipse cx="73" cy="38" rx="5" ry="2.4"/></g>` : "";
  const nose = `<path d="M52.5 66 Q60 61.5 67.5 66 Q66.6 72.6 60 73.2 Q53.4 72.6 52.5 66 Z" fill="${INK}"/><ellipse cx="57.4" cy="65" rx="2.4" ry="1.1" fill="#FFF" opacity=".85"/>`;
  const drop = M.drop ? `<path d="M95 24 q-4.2 6 -4.2 8.4 a4.2 4.2 0 0 0 8.4 0 q0 -2.4 -4.2 -8.4 Z" fill="#BFE0F5" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>` : "";
  const z = M.z ? `<path d="M88 14 h7 l-7 7 h7 M99 6 h5 l-5 5 h5" fill="none" stroke="#2F6B4F" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` : "";
  const turn = M.turn ? ` transform="rotate(-11 60 60)"` : "";
  const eyesG = `<g transform="${at(60, 52, 0.84, 0.74, 60, 45)}">${eyes(M.eyes, light)}</g>`;
  const browsG = `<g transform="${at(60, 41, 0.86, 0.86, 60, 35)}">${brows(M.brows, light)}</g>`;
  const mouthG = `<g transform="${at(60, 72, 0.92, 0.9, 60, 77)}">${mouth(M.mouth)}</g>`;
  return `<svg viewBox="0 0 120 104" role="img" aria-label="${esc(label)}" data-mood="${m}" class="a2-adult-face${senior ? " a2-senior" : ""}"><g${turn}>${ears}${head}${patch}${muzzle}${grey}${eyesG}${browsG}${nose}${mouthG}</g>${drop}${z}</svg>`;
}
