/* The kitten, drawn in the same flat style as the puppy (features/puppy/drawing.js): a face for lessons, the
   test and the games, and a whole body for the room, the road and the share card. Behind the cats flag, and only
   when the person chose a kitten: species.js then hands these to the puppy drawing through setAltDrawing().
   main.js loads it with later(on("cats"), ...), before the first screen (the first run's species choice draws a kitten);
   it puts its drawings in species.js's catArt (end of this file), as species.js always loads and cannot import it.

   Face moods: the puppy's (happy, needy, asleep, away, lick, yawn, whale, stiff, hyper, growl) drawn the way a
   kitten shows them, plus cat signals (slowblink, earsflat, hiss, dilated, content, sideways).
   Body poses: the puppy's (stand, walk, sit, lie, bow, sniff, happy, down, paw) plus cat ones (tailup, crouch,
   pounce, puffed, hide, groom, scratch, loaf, lash, eat). */
import { t } from "../../core/i18n.js";
import { esc } from "../../core/ui.js";
import { catArt } from "./species.js";

/* Coat patterns come from the kitten looks (content/en/cat-kitten.json); a drawing passed only a coat colour finds
   its pattern there. */
export const KLOOKS = [];
const INK = "#1B1B1B", PINK = "#E8A0AE", CREAM = "#F6EFE6", ORANGE = "#D9873A";
const patternOf = (b) => b.pattern || (KLOOKS.find((l) => l.coat === b.coat) || {}).pattern || "tabby";
const eyeOf = (b) => b.eye || (KLOOKS.find((l) => l.coat === b.coat) || {}).eye || "#7FA83A";
const label = (b, what) => `${esc(b.label || t("cats.draw.kitten"))}, ${what}`;

/* The redrawn kitten (art2 flag, features/art2/kitten.js) registers itself here when it loads: { face(b, mood),
   body(b, pose, raw), card(b, pose) }. raw: the engine's own pose name when a caller has it (kitsim's "toilet" draws
   the kitten in its tray), ignored here. card is the body as a self-contained SVG for pictures (the share card). With
   nothing set, the drawings below stay as they are. */
let K2 = null;
export function setKittenArt(a) { K2 = a || null; }

/* ---------- Face ---------- */
export function kittenFace(b, mood) {
  if (K2 && K2.face) return K2.face(b, mood);
  const c = b.coat || "#9C7B5B", pat = patternOf(b), iris = eyeOf(b), dk = "rgba(0,0,0,0.28)";
  const flat = ["earsflat", "hiss", "growl"].includes(mood), side = ["stiff", "sideways", "away"].includes(mood);
  /* Ears: up and forward when relaxed, turned out to the side when uneasy, flat back when frightened or angry. */
  const ear = (sx) => {
    const tip = flat ? [60 + sx * 52, 40] : side ? [60 + sx * 46, 14] : [60 + sx * 36, 6];
    const a = [60 + sx * 34, 44], m = [60 + sx * 8, 26];
    const inner = `M${a[0] - sx * 3} ${a[1] - 4} L${(tip[0] + a[0]) / 2 + sx * 2} ${(tip[1] + a[1]) / 2 - 2} L${m[0] + sx * 6} ${m[1] + 4} Z`;
    return `<path d="M${a[0]} ${a[1]} L${tip[0]} ${tip[1]} L${m[0]} ${m[1]} Z" fill="${c}"/><path d="${inner}" fill="${PINK}" opacity="0.85"/>`;
  };
  const stripes = pat === "tabby" ? `<path d="M52 30 L54 40 M60 28 L60 40 M68 30 L66 40" stroke="${dk}" stroke-width="3" stroke-linecap="round"/><path d="M28 54 L36 56 M27 62 L35 62 M92 54 L84 56 M93 62 L85 62" stroke="${dk}" stroke-width="2.6" stroke-linecap="round"/>` : "";
  const patches = pat === "tortie" ? `<path d="M30 40 Q40 30 52 36 Q46 50 32 52 Z" fill="${ORANGE}"/><path d="M78 70 Q92 64 94 52 Q88 74 76 80 Z" fill="${ORANGE}"/>` : "";
  const muzzle = pat === "tux" ? `<path d="M60 44 Q48 60 44 80 Q60 92 76 80 Q72 60 60 44 Z" fill="${CREAM}"/>` : `<ellipse cx="60" cy="74" rx="15" ry="10" fill="${CREAM}" opacity="${pat === "solid" ? 0.18 : 0.75}"/>`;
  const open = (x) => {
    const wide = ["whale", "dilated", "hyper", "earsflat", "hiss"].includes(mood), narrow = ["stiff", "growl"].includes(mood);
    const pr = wide ? [5.2, 5.6] : narrow ? [1.2, 4.2] : [1.8, 5];
    return `<ellipse cx="${x}" cy="56" rx="8" ry="${narrow ? 4.6 : 6.6}" fill="${iris}"/><ellipse cx="${x}" cy="56" rx="${pr[0]}" ry="${pr[1]}" fill="${INK}"/><circle cx="${x + 2.2}" cy="53.4" r="1.4" fill="#fff"/>${mood === "whale" ? `<path d="M${x - 9} 56 Q${x} 46 ${x + 9} 56" stroke="#fff" stroke-width="2.2" fill="none"/>` : ""}`;
  };
  const shut = (x) => `<path d="M${x - 7} 56 Q${x} 61 ${x + 7} 56" stroke="${INK}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`;
  const half = (x) => `<path d="M${x - 8} 55 Q${x} 51 ${x + 8} 55 Q${x} 60 ${x - 8} 55 Z" fill="${iris}"/><path d="M${x - 8} 55 Q${x} 51 ${x + 8} 55" stroke="${INK}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
  const eyes = mood === "asleep" || mood === "yawn" ? shut(45) + shut(75)
    : mood === "slowblink" || mood === "content" ? half(45) + half(75)
    : mood === "away" ? open(42) + open(72) : open(45) + open(75);
  const nose = `<path d="M55 66 L65 66 L60 71 Z" fill="${PINK}"/>`;
  const line = (d, w) => `<path d="${d}" stroke="${INK}" stroke-width="${w || 2.2}" fill="none" stroke-linecap="round"/>`;
  const fangs = (y) => `<path d="M53 ${y} L55 ${y + 5} L57 ${y} Z M63 ${y} L65 ${y + 5} L67 ${y} Z" fill="#fff"/>`;
  const mouth = mood === "needy" ? `<ellipse cx="60" cy="78" rx="5" ry="4.5" fill="#5A1F2A"/>`
    : mood === "lick" ? line("M52 74 Q56 77 60 73 Q64 77 68 74") + `<ellipse cx="64" cy="78" rx="3.6" ry="5" fill="${PINK}" transform="rotate(-15 64 78)"/>`
    : mood === "yawn" || mood === "hyper" ? `<ellipse cx="60" cy="80" rx="9" ry="9" fill="#5A1F2A"/><ellipse cx="60" cy="85" rx="5.5" ry="3" fill="${PINK}"/>${fangs(72)}`
    : mood === "hiss" || mood === "growl" ? `<path d="M48 76 Q60 70 72 76 L68 86 Q60 90 52 86 Z" fill="#5A1F2A"/>${fangs(74)}` + line("M50 64 Q54 61 56 64", 1.8) + line("M70 64 Q66 61 64 64", 1.8)
    : mood === "asleep" ? line("M54 74 Q57 76 60 73 Q63 76 66 74", 1.8)
    : line("M52 73 Q56 77 60 72 Q64 77 68 73");
  const wh = mood === "hiss" || mood === "earsflat" ? -6 : 0;
  const whiskers = `<g stroke="${INK}" stroke-width="1.3" stroke-linecap="round" opacity="0.7"><path d="M44 72 L18 ${68 + wh}"/><path d="M44 75 L18 ${78 + wh}"/><path d="M76 72 L102 ${68 + wh}"/><path d="M76 75 L102 ${78 + wh}"/></g>`;
  const turn = mood === "away" ? ` transform="rotate(-12 60 60)"` : "";
  const what = t("cats.draw.mood." + (MOOD_WORDS.includes(mood) ? mood : "happy"));
  return `<svg viewBox="0 0 120 104" role="img" aria-label="${label(b, what)}"><g${turn}>${ear(-1)}${ear(1)}<ellipse cx="60" cy="60" rx="37" ry="32" fill="${c}"/>${patches}${stripes}${muzzle}${eyes}${nose}${mouth}${whiskers}</g></svg>`;
}
const MOOD_WORDS = ["happy", "needy", "asleep", "away", "lick", "yawn", "whale", "stiff", "hyper", "growl", "slowblink", "earsflat", "hiss", "dilated", "content", "sideways"];

/* ---------- Whole body, side on, facing right (like the puppy) ---------- */
const POSE_OF = { bow: "pounce", happy: "tailup", down: "loaf" };
export function kittenBody(b, pose, raw) {
  if (K2 && K2.body) return K2.body(b, pose, raw);
  const p = POSE_OF[pose] || pose || "stand";
  const c = b.coat || "#9C7B5B", pat = patternOf(b), iris = eyeOf(b), dk = "rgba(0,0,0,0.28)";
  const flatEars = ["crouch", "puffed", "hide"].includes(p), shut = p === "lie" || p === "groom";
  const head = (hx, hy, rot) => {
    const ears = flatEars
      ? `<path d="M100 36 L92 28 L110 30 Z" fill="${c}"/><path d="M116 30 L128 24 L126 38 Z" fill="${c}"/>`
      : `<path d="M100 36 L101 15 L114 30 Z" fill="${c}"/><path d="M103 31 L103 21 L110 29 Z" fill="${PINK}"/><path d="M113 30 L124 14 L127 35 Z" fill="${c}"/><path d="M117 30 L123 20 L124 32 Z" fill="${PINK}"/>`;
    const tabby = pat === "tabby" ? `<path d="M108 30 L109 37 M114 29 L114 36" stroke="${dk}" stroke-width="2.4" stroke-linecap="round"/>` : "";
    const tux = pat === "tux" ? `<ellipse cx="123" cy="54" rx="9" ry="8" fill="${CREAM}"/>` : "";
    const tort = pat === "tortie" ? `<path d="M100 42 Q106 34 114 40 Q108 50 100 48 Z" fill="${ORANGE}"/>` : "";
    const eye = shut ? `<path d="M115 45 Q119 48 123 45" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`
      : `<ellipse cx="119" cy="44" rx="4" ry="${p === "crouch" || p === "puffed" ? 4.4 : 3.6}" fill="${iris}"/><ellipse cx="119.6" cy="44" rx="${p === "crouch" || p === "puffed" || p === "pounce" ? 2.8 : 1.2}" ry="3.2" fill="${INK}"/>`;
    const mouth = p === "puffed" ? `<path d="M124 56 L132 54 L130 60 Z" fill="#5A1F2A"/>` : p === "eat" ? "" : `<path d="M126 55 Q128 57 131 55" stroke="${INK}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
    const tongue = p === "groom" ? `<ellipse cx="131" cy="58" rx="2.6" ry="3.6" fill="${PINK}"/>` : "";
    const whisk = `<g stroke="${INK}" stroke-width="1.1" opacity="0.6" stroke-linecap="round"><path d="M128 52 L144 49"/><path d="M128 54 L144 56"/></g>`;
    return `<g transform="translate(${hx} ${hy})${rot ? ` rotate(${rot} 114 46)` : ""}">${ears}<circle cx="114" cy="46" r="16" fill="${c}"/>${tort}${tabby}${tux}<ellipse cx="126" cy="52" rx="7" ry="5.5" fill="${pat === "solid" ? c : CREAM}" opacity="${pat === "solid" ? 1 : 0.8}"/><path d="M129 48 L133 49 L130 52 Z" fill="${PINK}"/>${eye}${mouth}${tongue}${whisk}</g>`;
  };
  const leg = (x, y, h, cls) => `<rect class="${cls || ""}" x="${x}" y="${y}" width="7.5" height="${h}" rx="3.7" fill="${c}"/>`;
  const sock = (x, y) => (pat === "tux" ? `<rect x="${x}" y="${y}" width="7.5" height="6" rx="3" fill="${CREAM}"/>` : "");
  const tail = (d, w, cls) => `<path class="ctail ${cls || ""}" d="${d}" stroke="${c}" stroke-width="${w || 6}" fill="none" stroke-linecap="round"/>${pat === "tabby" ? `<path d="${d}" stroke="${dk}" stroke-width="${w || 6}" stroke-dasharray="3 5" fill="none" stroke-linecap="round"/>` : ""}`;
  const stripes = (cx, cy) => (pat === "tabby" ? `<path d="M${cx - 18} ${cy - 13} l3 10 M${cx - 6} ${cy - 16} l2 11 M${cx + 6} ${cy - 16} l1 11 M${cx + 18} ${cy - 13} l-1 10" stroke="${dk}" stroke-width="3" stroke-linecap="round"/>` : pat === "tortie" ? `<path d="M${cx - 20} ${cy - 6} Q${cx - 8} ${cy - 18} ${cx + 4} ${cy - 10} Q${cx - 6} ${cy + 2} ${cx - 20} ${cy - 6} Z" fill="${ORANGE}"/>` : "");
  const chest = (x, y) => (pat === "tux" ? `<ellipse cx="${x}" cy="${y}" rx="8" ry="9" fill="${CREAM}"/>` : "");
  let body;
  if (p === "lie") body = `${tail("M44 98 Q30 108 60 106 Q92 106 104 98", 6)}<ellipse cx="74" cy="90" rx="34" ry="15" fill="${c}"/>${stripes(74, 92)}${head(-8, 44)}`;
  else if (p === "loaf") body = `${tail("M42 98 Q40 106 70 106", 6)}<ellipse cx="74" cy="88" rx="32" ry="17" fill="${c}"/>${stripes(72, 90)}${chest(100, 92)}${head(-6, 28)}`;
  else if (p === "sit" || p === "paw" || p === "groom") body = `${tail("M52 100 Q30 104 44 108 Q80 110 96 106", 6)}<ellipse cx="70" cy="88" rx="22" ry="18" fill="${c}"/><ellipse cx="86" cy="72" rx="15" ry="20" fill="${c}"/>${stripes(72, 92)}${chest(92, 74)}${leg(88, 80, 26)}${p === "paw" || p === "groom" ? `<rect x="96" y="${p === "groom" ? 52 : 70}" width="7.5" height="24" rx="3.7" fill="${c}" transform="rotate(${p === "groom" ? -150 : -60} 100 ${p === "groom" ? 64 : 74})"/>` : leg(96, 80, 26)}${sock(88, 100)}${sock(96, 100)}${head(-12, p === "groom" ? 8 : 4, p === "groom" ? 14 : 0)}`;
  else if (p === "crouch") body = `${tail("M42 96 Q26 104 16 102", 6)}<ellipse cx="74" cy="94" rx="36" ry="12" fill="${c}"/>${stripes(74, 96)}${leg(52, 98, 8)}${leg(92, 98, 8)}${head(-2, 46)}`;
  else if (p === "pounce") body = `${tail("M42 70 Q30 52 24 60", 6, "lash")}<ellipse cx="72" cy="80" rx="36" ry="15" fill="${c}" transform="rotate(16 72 80)"/>${stripes(70, 80)}${leg(44, 70, 36, "")}${leg(52, 72, 34, "")}<rect x="88" y="100" width="30" height="7.5" rx="3.7" fill="${c}"/>${head(0, 48)}`;
  else if (p === "puffed") body = `${tail("M40 64 Q34 40 40 26", 15, "puff")}<path d="M38 82 Q72 34 106 82 Z" fill="${c}"/><path d="M42 72 l-4 -4 M52 60 l-3 -5 M64 52 l0 -6 M76 52 l1 -6 M88 58 l3 -5 M100 70 l4 -4" stroke="${c}" stroke-width="4" stroke-linecap="round"/>${stripes(72, 70)}${leg(44, 78, 32)}${leg(54, 78, 32)}${leg(88, 78, 32)}${leg(98, 78, 32)}${sock(44, 104)}${sock(98, 104)}${head(2, 22)}`;
  else if (p === "hide") body = `<rect x="34" y="52" width="92" height="56" rx="3" fill="#C9A26B"/><path d="M34 52 L46 40 L138 40 L126 52 Z" fill="#B48B55"/><rect x="58" y="72" width="44" height="30" rx="4" fill="#5B4630"/><g clip-path="none">${head(-34, 44)}</g>`;
  else if (p === "scratch") body = `<rect x="128" y="6" width="16" height="104" rx="3" fill="#C9A26B"/><path d="M128 20 h16 M128 34 h16 M128 48 h16 M128 62 h16 M128 76 h16 M128 90 h16" stroke="#8C6A4A" stroke-width="2"/>${tail("M40 92 Q26 98 20 88", 6)}<ellipse cx="74" cy="74" rx="34" ry="14" fill="${c}" transform="rotate(-34 74 74)"/>${stripes(74, 74)}${leg(50, 82, 26)}${leg(60, 84, 24)}<rect x="96" y="30" width="7.5" height="30" rx="3.7" fill="${c}" transform="rotate(-50 100 45)"/><rect x="100" y="40" width="7.5" height="30" rx="3.7" fill="${c}" transform="rotate(-60 104 55)"/>${head(-6, -2, -20)}`;
  else if (p === "eat") body = `<path d="M112 104 H140 L136 112 H116 Z" fill="#C9772B"/>${tail("M40 74 Q22 78 18 62", 6)}<ellipse cx="72" cy="78" rx="32" ry="15" fill="${c}"/>${stripes(72, 76)}${leg(46, 84, 26)}${leg(56, 84, 26)}${leg(86, 84, 26)}${leg(95, 84, 26)}${head(4, 46, 20)}`;
  else {
    /* stand, walk, sniff, tailup, lash */
    const up = p === "tailup", lash = p === "lash";
    const tl = up ? "M40 70 Q26 40 34 18 Q38 10 46 16" : lash ? "M40 72 Q20 70 16 52" : "M40 72 Q20 80 18 58";
    body = `${tail(tl, 6, lash ? "lash" : up ? "up" : "")}<ellipse cx="72" cy="76" rx="34" ry="15" fill="${c}"/>${stripes(72, 76)}${chest(100, 82)}${leg(46, 82, 26, "leg-a")}${leg(56, 82, 26, "leg-b")}${leg(86, 82, 26, "leg-b")}${leg(95, 82, 26, "leg-a")}${sock(46, 102)}${sock(95, 102)}${head(0, p === "sniff" ? 40 : 10, p === "sniff" ? 20 : 0)}`;
  }
  const what = t("cats.draw.pose." + (POSE_WORDS.includes(p) ? p : "stand"));
  return `<svg viewBox="0 0 160 112" role="img" aria-label="${label(b, what)}">${body}</svg>`;
}
const POSE_WORDS = ["stand", "walk", "sit", "lie", "sniff", "paw", "tailup", "crouch", "pounce", "puffed", "hide", "groom", "scratch", "loaf", "lash", "eat"];

/* A cat bed: a round, raised cushion. */
export function kittenBed() { return `<svg viewBox="0 0 70 34" width="70" height="34" aria-hidden="true"><ellipse cx="35" cy="22" rx="33" ry="11" fill="#8C5E9E"/><ellipse cx="35" cy="19" rx="25" ry="7" fill="#E7DAEE"/></svg>`; }

/* Things in the kitten's room and on the care tray (40 x 32). */
export const CAT_ICONS = {
  food: `<svg viewBox="0 0 40 32" aria-hidden="true"><path d="M6 16 H34 L31 28 H9 Z" fill="#C9772B"/><ellipse cx="20" cy="16" rx="14" ry="3.6" fill="#7A4A1E"/></svg>`,
  water: `<svg viewBox="0 0 40 32" aria-hidden="true"><path d="M6 16 H34 L31 28 H9 Z" fill="#2D5DA8"/><ellipse cx="20" cy="16" rx="14" ry="3.6" fill="#9CC3EA"/></svg>`,
  litter: `<svg viewBox="0 0 40 32" aria-hidden="true"><path d="M3 14 H37 L34 29 H6 Z" fill="#6E8FB5"/><path d="M6 14 Q20 8 34 14 Z" fill="#E6D7B8"/><circle cx="14" cy="13" r="1.2" fill="#B9A27C"/><circle cx="25" cy="12" r="1.2" fill="#B9A27C"/></svg>`,
  post: `<svg viewBox="0 0 40 32" aria-hidden="true"><rect x="8" y="28" width="24" height="4" rx="1" fill="#8C6A4A"/><rect x="16" y="1" width="8" height="28" rx="2" fill="#C9A26B"/><path d="M16 6 h8 M16 11 h8 M16 16 h8 M16 21 h8" stroke="#8C6A4A" stroke-width="1.4"/></svg>`,
  wand: `<svg viewBox="0 0 40 32" aria-hidden="true"><path d="M4 30 L24 6" stroke="#8C6A4A" stroke-width="2.6" stroke-linecap="round"/><path d="M24 6 Q32 6 32 14" stroke="#555" stroke-width="1.2" fill="none"/><path d="M32 14 l-4 8 M32 14 l0 9 M32 14 l4 8" stroke="#C8202F" stroke-width="2.4" stroke-linecap="round"/></svg>`,
  box: `<svg viewBox="0 0 40 32" aria-hidden="true"><rect x="5" y="10" width="30" height="20" fill="#C9A26B"/><path d="M5 10 L10 4 H40 L35 10 Z" fill="#B48B55"/><rect x="13" y="17" width="14" height="13" rx="3" fill="#5B4630"/></svg>`,
  bed: `<svg viewBox="0 0 40 32" aria-hidden="true"><ellipse cx="20" cy="22" rx="17" ry="8" fill="#8C5E9E"/><ellipse cx="20" cy="19" rx="11" ry="4.5" fill="#E7DAEE"/></svg>`,
  window: `<svg viewBox="0 0 40 32" aria-hidden="true"><rect x="8" y="2" width="24" height="28" rx="2" fill="#8C6A4A"/><rect x="11" y="5" width="18" height="22" fill="#CFE3F2"/><path d="M20 5 V27 M11 16 H29" stroke="#8C6A4A" stroke-width="1.6"/></svg>`
};
export function kittenCard(b, pose) { return K2 && K2.card ? K2.card(b, pose) : kittenBody(b, pose); }
Object.assign(catArt, { KLOOKS, CAT_ICONS, kittenFace, kittenBody, kittenBed, kittenCard });
