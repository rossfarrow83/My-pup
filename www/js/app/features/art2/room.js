/* The redrawn game room (art2 flag): the same rooms, objects and places as features/simui/scene.js, with walls,
   floors, light and a few props in the brand's flat style. Only the background changes (the "roomArt" screen part,
   core/registry.js, that simui/scene.js roomBg draws): every object, hazard and drop target is still scene.js's own
   button in its own place, so the game plays exactly the same.

   Kept calm on purpose: props sit high on the walls or at the edges, in soft colours, so the hazard markers (yellow
   triangles) and the puppy stay the strongest things in the room. Day and night: by day a pale sunbeam from the window;
   at night the window shows the moon, lamps glow warm, and scene.js's own dimming layer stays (the puppy's outline is
   measured against it). Soft shadows: flat, low-opacity ellipses under furniture, and under every object (CSS below).
   No gradients, filters or ids, so it costs nothing per frame and any number of rooms can be on a page. */
import { registerScreenPart } from "../../core/registry.js";

const r = (x, y, w, h, fill, rx = 0, extra = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}"${rx ? ` rx="${rx}"` : ""} fill="${fill}"${extra}/>`;
const e = (cx, cy, rx, ry, fill, extra = "") => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}"${extra}/>`;
const p = (d, fill, extra = "") => `<path d="${d}" fill="${fill}"${extra}/>`;
const line = (d, stroke, w = 2, extra = "") => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"${extra}/>`;
const SHADOW = "rgba(23,32,27,.12)";

const WALL = { kitchen: "#F3E9D8", living: "#E2E9E0", hall: "#EFE4EC", bedroom: "#DCDDEB" };
const LOWER = { kitchen: "#EADBC4", living: "#D5DFD3", hall: "#E4D5E0", bedroom: "#CFD0E2" };
const FLOOR = { kitchen: "#D9CBB4", living: "#B98F64", hall: "#A9A18F", bedroom: "#8E86A6" };
const SEAM = { kitchen: "#CCBBA0", living: "#A57D55", hall: "#9A927F", bedroom: "#827A99" };

function sky(night, rain, x, y, w, h) {
  const fill = night ? "#22304A" : rain ? "#9AA9B5" : "#BFE0F5";
  let out = r(x, y, w, h, fill);
  if (night) out += e(x + w * 0.72, y + h * 0.3, 9, 9, "#F3F5F0") + e(x + w * 0.72 + 4, y + h * 0.3 - 3, 8, 8, fill) + [[0.2, 0.25], [0.38, 0.6], [0.12, 0.7], [0.55, 0.2]].map(([a, b]) => e(x + w * a, y + h * b, 1.3, 1.3, "#F3F5F0", ' opacity=".8"')).join("");
  else if (rain) out += [0.15, 0.4, 0.65, 0.88].map((a) => line(`M${x + w * a} ${y + 6} l-5 12 M${x + w * a + 10} ${y + h * 0.5} l-5 12`, "#E2E9E0", 1.6, ' opacity=".8"')).join("");
  else out += e(x + w * 0.3, y + h * 0.35, 13, 6, "#FFF", ' opacity=".85"') + e(x + w * 0.38, y + h * 0.3, 9, 6, "#FFF", ' opacity=".85"') + e(x + w * 0.76, y + h * 0.62, 10, 4.5, "#FFF", ' opacity=".7"');
  return out;
}

function windowHtml(night, rain) {
  return r(142, 20, 116, 84, SHADOW, 6) + sky(night, rain, 150, 26, 100, 70)
    + r(150, 26, 100, 70, "none", 3, ' stroke="#FFFFFF" stroke-width="6"') + line("M200 26 V96 M150 61 H250", "#FFFFFF", 4)
    + p("M136 18 H154 Q150 60 158 104 H136 Z", "#C9D6C6") + p("M264 18 H246 Q250 60 242 104 H264 Z", "#C9D6C6")
    + r(132, 14, 136, 5, "#8C6A4A", 2) + r(144, 99, 112, 6, "#FFFFFF", 2) + r(146, 105, 108, 3, SHADOW);
}
const plant = (x, y, s = 1) => p(`M${x - 8 * s} ${y} h${16 * s} l-${2.5 * s} ${13 * s} h-${11 * s} Z`, "#C8763A")
  + e(x - 6 * s, y - 7 * s, 4 * s, 9 * s, "#5E9C4F", ` transform="rotate(-25 ${x - 6 * s} ${y - 7 * s})"`) + e(x + 6 * s, y - 7 * s, 4 * s, 9 * s, "#4E8A42", ` transform="rotate(25 ${x + 6 * s} ${y - 7 * s})"`) + e(x, y - 10 * s, 4 * s, 11 * s, "#5E9C4F");
const frame = (x, y, w, h) => r(x + 2, y + 3, w, h, SHADOW, 2) + r(x, y, w, h, "#8C6A4A", 2) + r(x + 4, y + 4, w - 8, h - 8, "#F3F5F0")
  + p(`M${x + 4} ${y + h - 4} Q${x + w * 0.35} ${y + h * 0.45} ${x + w * 0.6} ${y + h * 0.7} T${x + w - 4} ${y + h * 0.55} V${y + h - 4} Z`, "#9CC28E") + e(x + w * 0.72, y + h * 0.32, 3.5, 3.5, "#F2C230");
const lamp = (x, y, night) => (night ? `<circle cx="${x}" cy="${y + 4}" r="34" fill="#FBE38E" opacity=".22"/>` : "")
  + p(`M${x - 11} ${y + 10} L${x - 7} ${y - 4} H${x + 7} L${x + 11} ${y + 10} Z`, night ? "#FBE38E" : "#E9E2C9") + r(x - 1.5, y + 10, 3, 26, "#5B5B5B");

function floor(room) {
  const f = FLOOR[room], s = SEAM[room];
  let out = r(0, 180, 400, 40, f) + r(0, 176, 400, 5, "#FFFFFF", 0, ' opacity=".55"');
  if (room === "kitchen") out += [60, 140, 220, 300, 380].map((x) => line(`M${x} 181 L${x - 14} 220`, s, 1.2)).join("") + line("M0 198 H400", s, 1.2);
  else if (room === "living" || room === "hall") out += [192, 206].map((y) => line(`M0 ${y} H400`, s, 1.2)).join("") + [70, 190, 310].map((x) => line(`M${x} 181 V192 M${x + 50} 192 V206 M${x - 30} 206 V220`, s, 1.2)).join("");
  return out;
}

function props(room, night) {
  if (room === "kitchen") {
    return r(16, 52, 96, 5, "#8C6A4A", 2) + r(24, 36, 14, 16, "#E9EEE8", 3) + r(44, 40, 12, 12, "#C9D6C6", 3) + r(62, 34, 12, 18, "#F2DDB5", 3) + e(90, 46, 7, 6, "#2F6B4F")
      + `<circle cx="318" cy="52" r="14" fill="#FFFFFF" stroke="#8C6A4A" stroke-width="3"/>` + line("M318 52 V43 M318 52 L325 55", "#17201B", 2)
      + e(270, 182, 86, 6, SHADOW) + r(190, 110, 160, 70, "#E2D6C3") + r(186, 104, 168, 8, "#9C8A70", 2) + r(250, 120, 40, 50, "#D2C4AE", 3, ' stroke="#B5A68D"') + `<circle cx="284" cy="146" r="2" fill="#8C6A4A"/>`
      + r(198, 120, 40, 50, "#D2C4AE", 3, ' stroke="#B5A68D"') + r(302, 120, 40, 50, "#D2C4AE", 3, ' stroke="#B5A68D"');
  }
  if (room === "living") {
    return frame(66, 32, 62, 44) + e(136, 160, 112, 6, SHADOW)
      + r(32, 94, 206, 40, "#C96A58", 14) + r(40, 118, 190, 32, "#B65B4B", 8) + r(26, 112, 22, 40, "#C96A58", 10) + r(222, 112, 22, 40, "#C96A58", 10)
      + r(56, 104, 40, 22, "#E8C8A0", 8) + r(176, 104, 40, 22, "#E2E9E0", 8) + r(40, 150, 6, 10, "#5B3A29") + r(224, 150, 6, 10, "#5B3A29")
      + e(250, 200, 110, 14, "#C9B28E", ' opacity=".7"') + e(250, 200, 92, 10, "#D7C3A2", ' opacity=".6"')
      + e(310, 188, 34, 4, SHADOW) + r(280, 140, 60, 8, "#8C6A4A", 2) + r(286, 148, 4, 40, "#8C6A4A") + r(330, 148, 4, 40, "#8C6A4A") + lamp(310, 104, night)
      + plant(20, 168, 1.1);
  }
  if (room === "hall") {
    return e(358, 189, 34, 4, SHADOW) + line("M10 180 L60 180 L60 160 L80 160 L80 140 L100 140 L100 120 L120 120 L120 100", "#8C6A4A", 8) + line("M14 176 L120 96", "#5B3A29", 3)
      + r(330, 40, 56, 148, "#5B3A29", 3) + r(338, 50, 40, 50, "#6E4A35", 2) + r(338, 112, 40, 64, "#6E4A35", 2) + `<circle cx="340" cy="120" r="3" fill="#F2C230"/>` + r(346, 30, 24, 6, "#F2C230", 2, ' opacity=".7"')
      + r(196, 48, 70, 5, "#8C6A4A", 2) + [208, 230, 252].map((x) => `<circle cx="${x}" cy="58" r="3" fill="#5B5B5B"/>`).join("")
      + p("M222 58 Q214 64 214 96 H238 Q238 66 230 58 Z", "#4A6FA5") + p("M244 58 Q240 70 242 88 H258 Q258 68 252 58 Z", "#C8202F", ' opacity=".85"')
      + r(140, 196, 160, 18, "#C9A26B", 6, ' opacity=".55"') + line("M148 205 H292", "#8C6A4A", 1.4, ' stroke-dasharray="4 4" opacity=".6"');
  }
  /* bedroom: night only */
  return frame(40, 40, 50, 38) + e(294, 186, 96, 6, SHADOW)
    + r(210, 120, 170, 60, "#F6EFE6", 8) + r(200, 110, 40, 70, "#6E8FB5", 6) + r(244, 112, 40, 18, "#FFFFFF", 8) + p("M250 136 H380 V176 Q380 182 372 182 H250 Z", "#8C9EC8")
    + line("M262 150 H372 M262 164 H372", "#7A8CB8", 1.4) + e(172, 182, 22, 3, SHADOW) + r(156, 146, 32, 34, "#8C6A4A", 3) + lamp(172, 116, night);
}

export function art2RoomBg(room, v) {
  const w = v.clock.weather || {}, night = !!v.clock.isNight, rain = /rain|storm|shower/.test(w.kind || "");
  if (room === "garden") {
    const lawn = night ? "#2C4A33" : "#5E9C4F", stripe = night ? "#2F5036" : "#68A659";
    return `<svg class="sim-bg a2-bg" viewBox="0 0 400 220" preserveAspectRatio="none" aria-hidden="true">${sky(night, rain, 0, 0, 400, 130)}${night || rain ? "" : e(340, 40, 18, 18, "#FBE38E") + e(340, 40, 26, 26, "#FBE38E", ' opacity=".25"')}`
      + `${r(0, 96, 400, 34, "#8C6A4A")}${Array.from({ length: 20 }, (x, i) => r(i * 20 + 2, 90, 14, 40, "#A47E58", 2)).join("")}`
      + `${[30, 150, 230, 380].map((x, i) => e(x, 126, 26 + (i % 2) * 8, 14, night ? "#24402B" : "#4E8A42")).join("")}${night ? "" : [[150, 118, "#C8202F"], [238, 116, "#F2C230"], [226, 122, "#F3F5F0"], [388, 118, "#C8202F"]].map(([x, y, c]) => e(x, y, 2.6, 2.6, c)).join("")}`
      + `${r(0, 130, 400, 90, lawn)}${[150, 210, 270, 330, 390].map((x) => r(x, 130, 30, 90, stripe)).join("")}`
      + `${r(0, 130, 140, 90, night ? "#4A4A4A" : "#B8B1A5")}${[0, 46, 92].map((x) => line(`M${x + 46} 130 V220`, night ? "#3E3E3E" : "#A39C90", 1.4)).join("")}${line("M0 175 H140", night ? "#3E3E3E" : "#A39C90", 1.4)}${e(140, 132, 4, 60, SHADOW, ' opacity=".6"')}</svg>`;
  }
  const win = room === "hall" ? "" : windowHtml(night, rain);
  const beam = !night && !rain && room !== "hall" ? p("M158 181 H242 L290 220 H170 Z", "#FFFFFF", ' opacity=".22"') : "";
  const glow = night && room !== "bedroom" ? `<div class="sim-dark" aria-hidden="true"></div>` : "";
  return `<svg class="sim-bg a2-bg" viewBox="0 0 400 220" preserveAspectRatio="none" aria-hidden="true">${r(0, 0, 400, 188, WALL[room] || "#EEE")}${r(0, 140, 400, 40, LOWER[room] || "#E5E5E5")}${line("M0 140 H400", "#FFFFFF", 2, ' opacity=".7"')}${win}${props(room, night)}${floor(room)}${beam}</svg>${glow}`;
}

/* Soft shadows under every object in the room, and a little more air around the hazard markers so they stay clear. */
export const ROOM_CSS = `
.sim-scene:has(.a2-bg) .sim-obj::after{content:"";position:absolute;left:14%;right:14%;bottom:-3px;height:6px;border-radius:50%;background:rgba(23,32,27,.13);pointer-events:none}
.sim-scene:has(.a2-bg) .sim-obj.door::after,.sim-scene:has(.a2-bg) .sim-obj.hazard::after{display:none}
.sim-scene:has(.a2-bg) .sim-obj.hazard{background:rgba(242,194,48,.32);box-shadow:0 0 0 2px rgba(23,32,27,.55)}
`;

export function installRoom() { registerScreenPart("roomArt", art2RoomBg); }
