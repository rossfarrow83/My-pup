/* Drawing the puppy: the face used in the matcher and the tests, and the whole body used everywhere else. */
import { t } from "../../core/i18n.js";
import { esc } from "../../core/ui.js";

/* A sibling drawing module can take over for another species (features/cats/drawing.js draws the kitten when the
   cats flag is on and the person chose a kitten). It gives { face(b, mood), body(b, pose), bed() }; any it leaves
   out stays the puppy's. With no sibling set, nothing changes. */
let ALT = null;
export function setAltDrawing(d) { ALT = d || null; }
/* The animated puppy (animatedPuppy flag, features/pupanim/) registers itself here when it loads: { svg, body, create }.
   Only the live puppy uses it (the Puppy tab's home room, the simulation's room and practice room); everywhere else,
   and with the flag off, the drawings below stay as they are. Never for the kitten. */
let RIG = null;
export function setPuppyRig(r) { RIG = r || null; }
export const puppyRig = () => (ALT ? null : RIG);
export function animatedBody(b, pose) { const r = puppyRig(); return r ? r.body(b, pose) : dogBody(b, pose); }
/* The redrawn puppy (art2 flag, features/art2/) registers its still drawings here when it loads: { face(b, mood),
   body(b, pose), card(b, pose) }. card is the body as a self-contained SVG, for pictures made from it (the share card).
   With nothing set, and always for the kitten (ALT), the drawings below stay as they are. */
let ART2 = null;
export function setPuppyArt(a) { ART2 = a || null; }
/* The adult dog (art2 with the rescue flag, features/art2/adult.js) registers here: { body(b, pose), puppy(b, pose) }.
   Where a puppy and an adult dog are shown side by side (the "Which course?" choice, features/rescue/track.js),
   adultBody and pupBody draw each; with nothing set both are dogBody, exactly as before. */
let ADULT = null;
export function setAdultArt(a) { ADULT = a || null; }
export function adultBody(b, pose) { return ADULT && ADULT.body ? ADULT.body(b, pose) : dogBody(b, pose); }
export function pupBody(b, pose) { return ADULT && ADULT.puppy ? ADULT.puppy(b, pose) : dogBody(b, pose); }
export function cardBody(b, pose) { return !ALT && ART2 && ART2.card ? ART2.card(b, pose) : ALT && ALT.card ? ALT.card(b, pose) : dogBody(b, pose); }

/* ---------- Puppy drawing ---------- */
export function puppy(b, mood) {
  if (ALT && ALT.face) return ALT.face(b, mood);
  if (ART2 && ART2.face) return ART2.face(b, mood);
  const c = b.coat, ear = "rgba(0,0,0,0.22)";
  const ears = b.ear === "bat"
    ? `<path d="M30 36 L22 4 L52 22 Z" fill="${c}"/><path d="M90 36 L98 4 L68 22 Z" fill="${c}"/><path d="M31 30 L27 12 L44 23 Z" fill="${ear}"/><path d="M89 30 L93 12 L76 23 Z" fill="${ear}"/>`
    : b.ear === "rose"
      ? `<path d="M30 40 Q10 16 44 22 Z" fill="${c}"/><path d="M90 40 Q110 16 76 22 Z" fill="${c}"/><path d="M30 40 Q10 16 44 22 Z" fill="${ear}"/><path d="M90 40 Q110 16 76 22 Z" fill="${ear}"/>`
      : `<ellipse cx="24" cy="60" rx="12" ry="24" fill="${c}" transform="rotate(10 24 60)"/><ellipse cx="96" cy="60" rx="12" ry="24" fill="${c}" transform="rotate(-10 96 60)"/><ellipse cx="24" cy="60" rx="12" ry="24" fill="${ear}" transform="rotate(10 24 60)"/><ellipse cx="96" cy="60" rx="12" ry="24" fill="${ear}" transform="rotate(-10 96 60)"/>`;
  const dot = (x, dx) => `<circle cx="${x + dx}" cy="52" r="4.6" fill="#1B1B1B"/><circle cx="${x + dx + 1.5}" cy="50.5" r="1.4" fill="#FFFFFF"/>`;
  const white = (x) => `<ellipse cx="${x}" cy="52" rx="8" ry="6.5" fill="#FFFFFF"/>`;
  const shut = `<path d="M41 54 Q46 58 51 54" stroke="#1B1B1B" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M69 54 Q74 58 79 54" stroke="#1B1B1B" stroke-width="2.5" fill="none" stroke-linecap="round"/>`;
  const brows = `<path d="M38 41 L53 45" stroke="#1B1B1B" stroke-width="3" stroke-linecap="round"/><path d="M82 41 L67 45" stroke="#1B1B1B" stroke-width="3" stroke-linecap="round"/>`;
  const line = (d) => `<path d="${d}" stroke="#1B1B1B" stroke-width="2.5" fill="none" stroke-linecap="round"/>`;
  const open = `<ellipse cx="60" cy="80" rx="9" ry="8" fill="#5A1F2A"/><ellipse cx="60" cy="84" rx="5.5" ry="3.5" fill="#E8798F"/>`;
  const eyes = mood === "asleep" || mood === "yawn" ? shut
    : mood === "away" ? dot(46, -3) + dot(74, -3)
    : mood === "whale" ? white(46) + white(74) + dot(46, -3.2) + dot(74, -3.2)
    : mood === "hyper" ? white(46) + white(74) + dot(46, 0) + dot(74, 0)
    : mood === "growl" ? dot(46, 0) + dot(74, 0) + brows
    : dot(46, 0) + dot(74, 0);
  const mouth = mood === "happy" ? line("M52 75 Q60 83 68 75")
    : mood === "needy" ? line("M53 79 Q60 73 67 79")
    : mood === "lick" ? line("M53 78 L67 78") + `<ellipse cx="65" cy="71" rx="4.5" ry="7" fill="#E8798F" transform="rotate(-18 65 71)"/>`
    : mood === "yawn" || mood === "hyper" ? open
    : mood === "growl" ? `<path d="M48 74 L72 74 L69 82 L51 82 Z" fill="#5A1F2A"/><path d="M48 74 L52 78.5 L56 74 L60 78.5 L64 74 L68 78.5 L72 74 Z" fill="#FFFFFF"/>`
    : mood === "asleep" ? "" : line("M53 78 L67 78");
  const label = { happy: t("puppy.drawing.relaxed"), needy: t("puppy.drawing.needs_something"), asleep: t("puppy.drawing.asleep"), away: t("puppy.drawing.head_turned_away"), lick: t("puppy.drawing.licking_its_lips"), yawn: t("puppy.drawing.yawning"), whale: t("puppy.drawing.stiff_whites_of_the_eyes"), stiff: t("puppy.drawing.still_and_tense"), hyper: t("puppy.drawing.overexcited"), growl: t("puppy.drawing.growling_teeth_showing") }[mood];
  const turn = mood === "away" ? ` transform="rotate(-11 60 60)"` : "";
  return `<svg viewBox="0 0 120 104" role="img" aria-label="${esc(b.label || t("puppy.drawing.puppy", { name: b.name }))}, ${label}"><g${turn}>${ears}<ellipse cx="60" cy="56" rx="35" ry="33" fill="${c}"/>${b.patch ? `<path d="M55 24 Q60 20 65 24 L63 62 L57 62 Z" fill="#F6EFE6"/>` : ""}<ellipse cx="60" cy="70" rx="18" ry="14" fill="#F6EFE6" opacity="0.9"/><ellipse cx="60" cy="64" rx="5.5" ry="4" fill="#1B1B1B"/>${eyes}${mouth}</g></svg>`;
}

/* ---------- Whole-body dog, room scene and drag tray ---------- */
export function dogBody(b, pose) {
  if (ALT && ALT.body) return ALT.body(b, pose);
  if (ART2 && ART2.body) return ART2.body(b, pose);
  const c = b.coat, dk = "rgba(0,0,0,0.22)", eyeShut = pose === "lie", cream = "#F6EFE6";
  /* Optional extras from the chosen look and accessories: a white blaze and chest, a collar, a bandana. */
  const extras = (b.patch ? `<ellipse cx="113" cy="33" rx="4" ry="9" fill="${cream}"/><ellipse cx="104" cy="62" rx="9" ry="7" fill="${cream}"/>` : "")
    + (b.bandana ? `<path d="M95 55 L119 61 L104 77 Z" fill="${b.bandana}" stroke="rgba(0,0,0,.25)" stroke-width="1"/>` : "")
    + (b.collar ? `<path d="M95 54 Q105 64 120 60" stroke="${b.collar}" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="106" cy="63" r="2.6" fill="#F2C230"/>` : "");
  const ear = b.ear === "bat" ? `<path d="M104 34 L100 10 L118 28 Z" fill="${c}"/><path d="M106 30 L104 16 L114 27 Z" fill="${dk}"/>`
    : b.ear === "rose" ? `<path d="M102 36 Q96 22 114 28 Z" fill="${c}"/><path d="M102 36 Q96 22 114 28 Z" fill="${dk}"/>`
    : `<ellipse cx="104" cy="48" rx="7" ry="15" fill="${c}" transform="rotate(14 104 48)"/><ellipse cx="104" cy="48" rx="7" ry="15" fill="${dk}" transform="rotate(14 104 48)"/>`;
  const head = (hx, hy) => `<g transform="translate(${hx} ${hy})"><circle cx="112" cy="44" r="19" fill="${c}"/><ellipse cx="127" cy="52" rx="11" ry="8" fill="#F6EFE6"/><circle cx="136" cy="49" r="4" fill="#1B1B1B"/>${eyeShut ? `<path d="M113 41 Q117 45 121 41" stroke="#1B1B1B" stroke-width="2.4" fill="none" stroke-linecap="round"/>` : `<circle cx="118" cy="40" r="3.6" fill="#1B1B1B"/><circle cx="119.2" cy="38.8" r="1.1" fill="#fff"/>`}${pose === "happy" || pose === "bow" || pose === "paw" ? `<path d="M124 58 Q129 62 134 58" stroke="#1B1B1B" stroke-width="2" fill="none" stroke-linecap="round"/>` : ""}${ear}${extras}</g>`;
  const leg = (x, y, h, cls) => `<rect class="${cls || ""}" x="${x}" y="${y}" width="9" height="${h}" rx="4.5" fill="${c}"/>`;
  const tail = (x, y, up) => `<path class="tail" d="M${x} ${y} Q${x - 14} ${y - (up ? 22 : 4)} ${x - 18} ${y - (up ? 30 : -6)}" stroke="${c}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
  let body;
  if (pose === "lie") body = `${tail(40, 92, false)}<ellipse cx="74" cy="92" rx="38" ry="15" fill="${c}"/>${leg(96, 98, 10)}${leg(106, 99, 9)}${head(-4, 40)}`;
  else if (pose === "down") body = `${tail(40, 92, false)}<ellipse cx="74" cy="92" rx="38" ry="15" fill="${c}"/><rect x="96" y="98" width="24" height="9" rx="4.5" fill="${c}"/><rect x="100" y="101" width="24" height="8" rx="4" fill="${c}"/>${head(-6, 30)}`;
  else if (pose === "paw") body = `${tail(42, 96, false)}<ellipse cx="66" cy="86" rx="26" ry="20" fill="${c}"/><ellipse cx="84" cy="70" rx="20" ry="22" fill="${c}"/>${leg(88, 80, 30)}<rect x="100" y="70" width="9" height="28" rx="4.5" fill="${c}" transform="rotate(-62 104 74)"/><ellipse cx="56" cy="102" rx="16" ry="8" fill="${c}"/>${head(-10, 4)}`;
  else if (pose === "sit") body = `${tail(42, 96, false)}<ellipse cx="66" cy="86" rx="26" ry="20" fill="${c}"/><ellipse cx="84" cy="70" rx="20" ry="22" fill="${c}"/>${leg(88, 80, 30)}${leg(98, 80, 30)}<ellipse cx="56" cy="102" rx="16" ry="8" fill="${c}"/>${head(-10, 4)}`;
  else if (pose === "bow") body = `${tail(40, 58, true)}<ellipse cx="72" cy="74" rx="36" ry="18" fill="${c}" transform="rotate(14 72 74)"/>${leg(44, 70, 40)}${leg(54, 70, 38)}<rect x="88" y="100" width="34" height="9" rx="4.5" fill="${c}"/>${head(0, 42)}`;
  else body = `${tail(40, 64, true)}<ellipse cx="72" cy="72" rx="36" ry="19" fill="${c}"/>${leg(44, 80, 30, "leg-a")}${leg(55, 80, 30, "leg-b")}${leg(88, 80, 30, "leg-b")}${leg(99, 80, 30, "leg-a")}${head(0, pose === "sniff" ? 34 : 6)}`;
  const label = { stand: t("puppy.drawing.standing"), walk: t("puppy.drawing.walking"), sit: t("puppy.drawing.sitting"), lie: t("puppy.drawing.lying_down_asleep"), bow: t("puppy.drawing.in_a_play_bow"), sniff: t("puppy.drawing.sniffing_the_ground"), happy: t("puppy.drawing.standing_happy"), down: t("puppy.drawing.lying_down_watching"), paw: t("puppy.drawing.sitting_offering_a_paw") }[pose] || t("puppy.drawing.standing");
  return `<svg viewBox="0 0 160 112" role="img" aria-label="${esc(b.label || t("puppy.drawing.puppy", { name: b.name }))}, ${label}">${body}</svg>`;
}
export function bedSvg() { if (ALT && ALT.bed) return ALT.bed(); return `<svg viewBox="0 0 70 34" width="70" height="34" aria-hidden="true"><ellipse cx="35" cy="22" rx="33" ry="11" fill="#2F6B4F"/><ellipse cx="35" cy="19" rx="25" ry="7" fill="#E2E9E0"/></svg>`; }
/* The room's fixtures and the tray's items (features/puppy/room.js; the first run draws the bed, bowl and garden door
   too). The kitten course swaps three of them (features/cats/course.js). */
export const ICONS = {
  feed: `<svg viewBox="0 0 40 32"><path d="M4 14 H36 L32 28 H8 Z" fill="#C9772B"/><ellipse cx="20" cy="14" rx="16" ry="4" fill="#7A4A1E"/></svg>`,
  toilet: `<svg viewBox="0 0 40 32"><rect x="10" y="2" width="20" height="29" rx="2" fill="#8C6A4A"/><rect x="13" y="5" width="14" height="10" fill="#CFE3F2"/><circle cx="26" cy="20" r="1.8" fill="#F2C230"/></svg>`,
  play: `<svg viewBox="0 0 40 32"><circle cx="20" cy="16" r="12" fill="#D7E84B"/><path d="M9 11 Q20 18 31 11 M9 21 Q20 14 31 21" stroke="#fff" stroke-width="2" fill="none"/></svg>`,
  walk: `<svg viewBox="0 0 40 32"><path d="M6 26 Q14 4 26 12 T34 8" stroke="#C8202F" stroke-width="3.5" fill="none" stroke-linecap="round"/><circle cx="6" cy="26" r="4" fill="none" stroke="#C8202F" stroke-width="3"/></svg>`,
  train: `<svg viewBox="0 0 40 32"><rect x="10" y="12" width="20" height="8" rx="4" fill="#E8D3A8"/><circle cx="9" cy="12" r="4.5" fill="#E8D3A8"/><circle cx="9" cy="20" r="4.5" fill="#E8D3A8"/><circle cx="31" cy="12" r="4.5" fill="#E8D3A8"/><circle cx="31" cy="20" r="4.5" fill="#E8D3A8"/></svg>`,
  nap: `<svg viewBox="0 0 40 32"><ellipse cx="20" cy="22" rx="17" ry="8" fill="#6E8FB5"/><ellipse cx="20" cy="19" rx="11" ry="4.5" fill="#A9C1DB"/></svg>`
};
