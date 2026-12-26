/* The rooms (spec 4.1): kitchen, living room, hall and garden by day, your bedroom at night. One room is drawn
   at a time, the one you are in; the rooms bar shows where the puppy is and doubles as a drop target for carrying.
   Objects, items left about and hazards are real buttons (a tap or Enter acts on them), so the scene works with a
   keyboard, a switch and a screen reader as well as by touch (spec 7.8). Weather shows through the window and in
   the garden; visitors and noises are drawn and captioned. Everything here is built from getView(). */
import { midSentence, t } from "../../core/i18n.js";
import { screenPart } from "../../core/registry.js";
import { esc } from "../../core/ui.js";

export const ROOMS = ["kitchen", "living", "hall", "garden"];

/* Where things stand in each room, as a percentage of the width. */
const SPOTS = {
  kitchen: { bed: 12, crate: 12, bowl: 31, water: 41, bin: 56, door: 90, mat: 72, hazard: [66, 22, 80], item: [48, 60] },
  living: { sofa: 34, door: 6, radio: 88, mat: 62, chew: 52, hazard: [74, 16, 84], item: [28, 46, 58] },
  hall: { front: 88, stairs: 10, door: 4, mat: 50, hazard: [64, 74, 30], item: [40, 54] },
  garden: { door: 8, spot: 62, patio: 24, hazard: [80], item: [44] },
  bedroom: { bed: 70, puppyBed: 26 }
};

const ICON = {
  bowl: (full) => `<svg viewBox="0 0 40 24" aria-hidden="true"><path d="M3 9 H37 L33 22 H7 Z" fill="#C9772B"/><ellipse cx="20" cy="9" rx="17" ry="4" fill="${full ? "#7A4A1E" : "#E2C9A6"}"/></svg>`,
  water: (down) => `<svg viewBox="0 0 40 24" aria-hidden="true"><path d="M5 10 H35 L32 22 H8 Z" fill="#6E8FB5"/><ellipse cx="20" cy="10" rx="15" ry="3.6" fill="${down ? "#CFE3F2" : "#E9EEE8"}"/></svg>`,
  bed: `<svg viewBox="0 0 70 30" aria-hidden="true"><ellipse cx="35" cy="20" rx="33" ry="10" fill="#2F6B4F"/><ellipse cx="35" cy="17" rx="25" ry="6.5" fill="#E2E9E0"/></svg>`,
  crate: (closed) => `<svg viewBox="0 0 70 50" aria-hidden="true"><rect x="3" y="4" width="64" height="44" rx="4" fill="none" stroke="#5B5B5B" stroke-width="3"/>${[15, 27, 39, 51].map((x) => `<path d="M${x} 6 V46" stroke="#5B5B5B" stroke-width="2"/>`).join("")}<rect x="58" y="8" width="8" height="36" fill="${closed ? "#5B5B5B" : "none"}" opacity=".5"/></svg>`,
  bin: (open) => `<svg viewBox="0 0 30 40" aria-hidden="true"><rect x="5" y="10" width="20" height="28" rx="3" fill="#8A8F87"/><rect x="${open ? 6 : 3}" y="${open ? 0 : 6}" width="24" height="5" rx="2" fill="#5B605A" transform="rotate(${open ? -28 : 0} 6 6)"/></svg>`,
  door: (open) => `<svg viewBox="0 0 34 70" aria-hidden="true"><rect x="2" y="2" width="30" height="66" fill="#E9EEE8" stroke="#8C6A4A" stroke-width="3"/>${open ? `<path d="M2 2 L18 10 L18 76 L2 68 Z" fill="#8C6A4A"/>` : `<rect x="5" y="5" width="24" height="60" fill="#8C6A4A"/><circle cx="25" cy="38" r="2" fill="#F2C230"/>`}</svg>`,
  mat: `<svg viewBox="0 0 60 16" aria-hidden="true"><rect x="2" y="4" width="56" height="10" rx="5" fill="#C9A26B"/><path d="M8 9 H52" stroke="#8C6A4A" stroke-width="1.5" stroke-dasharray="3 3"/></svg>`,
  chew: `<svg viewBox="0 0 36 16" aria-hidden="true"><rect x="7" y="5" width="22" height="6" rx="3" fill="#E8D3A8"/><circle cx="7" cy="5" r="4" fill="#E8D3A8"/><circle cx="7" cy="11" r="4" fill="#E8D3A8"/><circle cx="29" cy="5" r="4" fill="#E8D3A8"/><circle cx="29" cy="11" r="4" fill="#E8D3A8"/></svg>`,
  ball: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#D7E84B"/><path d="M3 9 Q12 14 21 9 M3 15 Q12 10 21 15" stroke="#fff" stroke-width="1.6" fill="none"/></svg>`,
  hazard: `<svg viewBox="0 0 28 26" aria-hidden="true"><path d="M14 2 L27 24 H1 Z" fill="#F2C230" stroke="#17201B" stroke-width="1.6"/><path d="M14 9 V16" stroke="#17201B" stroke-width="2.4" stroke-linecap="round"/><circle cx="14" cy="20" r="1.5" fill="#17201B"/></svg>`,
  item: (chewed) => `<svg viewBox="0 0 30 18" aria-hidden="true"><path d="M3 14 Q4 4 14 5 L26 7 Q29 12 24 15 Z" fill="${chewed ? "#B9A48A" : "#6B4F8C"}"/>${chewed ? `<path d="M8 6 l2 3 l2 -3 l2 3" stroke="#fff" stroke-width="1.4" fill="none"/>` : ""}</svg>`,
  person: (child) => `<svg viewBox="0 0 40 ${child ? 60 : 90}" aria-hidden="true"><circle cx="20" cy="${child ? 10 : 12}" r="${child ? 8 : 10}" fill="#E0B48C"/><rect x="${child ? 10 : 8}" y="${child ? 19 : 24}" width="${child ? 20 : 24}" height="${child ? 26 : 38}" rx="8" fill="${child ? "#E7A33E" : "#4A6FA5"}"/><rect x="${child ? 12 : 10}" y="${child ? 43 : 60}" width="6" height="${child ? 16 : 28}" rx="3" fill="#2F3B48"/><rect x="${child ? 22 : 24}" y="${child ? 43 : 60}" width="6" height="${child ? 16 : 28}" rx="3" fill="#2F3B48"/></svg>`,
  radio: (on) => `<svg viewBox="0 0 34 24" aria-hidden="true"><rect x="2" y="6" width="30" height="16" rx="3" fill="#8C6A4A"/><circle cx="11" cy="14" r="5" fill="#3A3A3A"/><path d="M8 6 L22 0" stroke="#3A3A3A" stroke-width="2"/>${on ? `<path d="M26 10 q3 4 0 8" stroke="#F2C230" stroke-width="2" fill="none"/>` : ""}</svg>`
};

/* Another drawing of the room can take over (the art2 flag's redrawn room, features/art2/room.js): it registers the
   screen part "roomArt" (core/registry.js), and roomBg then returns what that draws for (room, v). Through the registry,
   not an import of this module, so the redrawn art loads nothing of the simulation when sim2 is off. The objects,
   hazards and their places (SPOTS) stay these, so nothing else changes. With nothing registered the room is drawn as
   below. */

/* The room behind everything: wall, floor and a window that shows the weather (spec 4.8). */
export function roomBg(room, v) {
  const art = screenPart("roomArt", room, v);
  if (art) return art;
  const w = v.clock.weather || {}, night = v.clock.isNight, rain = /rain|storm|shower/.test(w.kind || ""), sky = night ? "#22304A" : rain ? "#9AA9B5" : "#BFE0F5";
  if (room === "garden") {
    return `<svg class="sim-bg" viewBox="0 0 400 220" preserveAspectRatio="none" aria-hidden="true"><rect width="400" height="220" fill="${sky}"/>${night ? "" : `<circle cx="340" cy="40" r="18" fill="${rain ? "#C9D2D9" : "#FBE38E"}"/>`}<rect y="96" width="400" height="34" fill="#8C6A4A"/>${Array.from({ length: 20 }, (x, i) => `<rect x="${i * 20 + 2}" y="90" width="14" height="40" fill="#A47E58"/>`).join("")}<rect y="130" width="400" height="90" fill="${night ? "#2C4A33" : "#5E9C4F"}"/><rect x="0" y="130" width="140" height="90" fill="${night ? "#4A4A4A" : "#B8B1A5"}"/></svg>`;
  }
  const wall = { kitchen: "#F3E9D8", living: "#E6EEF0", hall: "#EFE4EC", bedroom: "#DCDDEB" }[room] || "#EEE", floor = { kitchen: "#D9CBB4", living: "#B98F64", hall: "#A9A18F", bedroom: "#8E86A6" }[room] || "#CCC";
  const win = room === "hall" ? "" : `<rect x="150" y="26" width="100" height="70" rx="4" fill="${sky}" stroke="#FFFFFF" stroke-width="6"/><path d="M200 26 V96 M150 61 H250" stroke="#FFFFFF" stroke-width="4"/>`;
  const extra = room === "living" ? `<rect x="40" y="118" width="190" height="30" rx="6" fill="#B65B4B"/><rect x="34" y="96" width="202" height="34" rx="10" fill="#C96A58"/><ellipse cx="250" cy="200" rx="110" ry="14" fill="#C9B28E" opacity=".7"/><rect x="280" y="140" width="60" height="8" fill="#8C6A4A"/><rect x="286" y="148" width="4" height="40" fill="#8C6A4A"/><rect x="330" y="148" width="4" height="40" fill="#8C6A4A"/>`
    : room === "kitchen" ? `<rect x="190" y="110" width="160" height="70" fill="#E2D6C3"/><rect x="190" y="104" width="160" height="8" fill="#9C8A70"/><rect x="250" y="120" width="40" height="50" fill="#D2C4AE" stroke="#B5A68D"/>`
    : room === "hall" ? `<path d="M10 180 L60 180 L60 160 L80 160 L80 140 L100 140 L100 120 L120 120 L120 100" stroke="#8C6A4A" stroke-width="8" fill="none"/><rect x="330" y="40" width="56" height="148" fill="#5B3A29"/><circle cx="340" cy="120" r="3" fill="#F2C230"/>`
    : `<rect x="210" y="120" width="170" height="60" rx="8" fill="#F6EFE6"/><rect x="200" y="110" width="40" height="70" rx="6" fill="#6E8FB5"/>`;
  return `<svg class="sim-bg" viewBox="0 0 400 220" preserveAspectRatio="none" aria-hidden="true"><rect width="400" height="188" fill="${wall}"/>${win}${extra}<rect y="180" width="400" height="40" fill="${floor}"/></svg>${night && room !== "bedroom" ? `<div class="sim-dark" aria-hidden="true"></div>` : ""}`;
}

const btn = (obj, x, label, icon, cls = "", bottom = 10) => `<button class="sim-obj ${cls}" data-sim-obj="${obj}" style="left:${x}%;bottom:${bottom}px" aria-label="${esc(label)}">${icon}</button>`;

/* Objects you can act on in this room. Each label says what a tap does. */
export function objectsHtml(room, v) {
  const w = v.world, S = SPOTS[room] || {}, out = [];
  const hz = w.hazards.filter((h) => h.room === room && !h.fixed), it = w.items.filter((i) => i.room === room);
  if (room === "kitchen") {
    out.push(btn("bed", S.bed, t("sim.ui.obj.bed"), v.puppy.inCrate ? ICON.crate(true) : ICON.bed, "wide"));
    out.push(btn("bowl", S.bowl, w.bowlFood ? t("sim.ui.obj.bowl_full") : t("sim.ui.obj.bowl_empty"), ICON.bowl(w.bowlFood)));
    out.push(btn("water", S.water, t("sim.ui.obj.water"), ICON.water(w.waterDown)));
    out.push(btn("bin", S.bin, w.binOpen ? t("sim.ui.obj.bin_open") : t("sim.ui.obj.bin_closed"), ICON.bin(w.binOpen)));
    out.push(btn("gardenDoor", S.door, w.doors.gardenDoor ? t("sim.ui.obj.garden_door_open") : t("sim.ui.obj.garden_door_closed"), ICON.door(w.doors.gardenDoor), "door drop-garden", 20));
  } else if (room === "living") {
    out.push(btn("radio", S.radio, w.radioOn ? t("sim.ui.obj.radio_on") : t("sim.ui.obj.radio_off"), ICON.radio(w.radioOn), "", 60));
  } else if (room === "hall") {
    out.push(btn("stairsGate", S.stairs, w.doors.stairsGate ? t("sim.ui.obj.gate_open") : t("sim.ui.obj.gate_closed"), ICON.door(w.doors.stairsGate), "door", 20));
  } else if (room === "garden") {
    out.push(btn("backDoor", S.door, t("sim.ui.obj.back_inside"), ICON.door(true), "door", 20));
  }
  if (w.chewToys.includes(room)) out.push(btn("chew", S.chew || 50, t("sim.ui.obj.chew"), ICON.chew, "small"));
  if (w.mat.down && w.mat.room === room) out.push(btn("mat", S.mat || 60, t("sim.ui.obj.mat"), ICON.mat, "wide"));
  if (room !== "garden" && room !== "bedroom") out.push(btn("ball", room === "living" ? 70 : 76, t("sim.ui.obj.ball"), ICON.ball, "small toy", 6));
  hz.forEach((h, i) => out.push(btn("hazard:" + h.id, (S.hazard || [50])[i % (S.hazard || [50]).length] + Math.floor(i / 3) * 4, t("sim.ui.obj.hazard", { what: h.label, fix: h.fix }), ICON.hazard, "hazard", 40 + (i % 2) * 34)));
  it.forEach((x, i) => out.push(btn("item:" + x.id, (S.item || [50])[i % (S.item || [50]).length], x.chewed ? t("sim.ui.obj.item_chewed", { what: itemLabel(x.id) }) : t("sim.ui.obj.item", { what: itemLabel(x.id) }), ICON.item(x.chewed), "small")));
  if (w.visitor && room === v.player.room) out.push(`<div class="sim-visitor ${w.visitor.child ? "child" : ""}" style="left:80%" role="img" aria-label="${esc(w.visitor.child ? t("sim.ui.visitor_child") : t("sim.ui.visitor_adult"))}">${ICON.person(w.visitor.child)}</div>`);
  return out.join("");
}
const ITEMS = ["shoes", "cushion", "remote"];
export const itemLabel = (id) => (ITEMS.includes(id) ? t("sim.ui.item." + id) : id);

/* Rain or a storm in the garden; a caption for any noise (spec 6.5: every meaningful sound is captioned). */
export function weatherHtml(room, v) {
  const w = v.clock.weather || {}, rain = /rain|storm|shower/.test(w.kind || "");
  return rain && room === "garden" ? `<div class="sim-rain" aria-hidden="true"></div>` : "";
}
export function noiseCaption(v) {
  const n = v.world.noise;
  if (!n) return "";
  return t("sim.ui.noise", { what: t("sim.ui.noise." + (["traffic", "hoover", "washingMachine", "doorbell", "fireworks", "thunder"].includes(n) ? n : "other")) });
}

/* A key that changes whenever the drawn room must change (so frames never rebuild it). */
export function sceneKey(room, v) {
  const w = v.world;
  return [room, v.clock.isNight ? 1 : 0, (v.clock.weather || {}).kind, JSON.stringify(w.doors), w.bowlFood, w.waterDown, w.binOpen, w.radioOn, w.chewToys.join(), w.mat.down && w.mat.room,
    w.items.map((i) => i.id + i.room + i.chewed).join(), w.hazards.filter((h) => !h.fixed).map((h) => h.id + h.room).join(), w.visitor ? w.visitor.category + w.visitor.child : "", v.puppy.inCrate ? 1 : 0].join("|");
}

/* Where the puppy stands, from what it is doing (percent of the width). Wandering spots come from the
   simulated minute, so the same moment always looks the same. */
export function pupX(room, v) {
  const p = v.puppy, S = SPOTS[room] || {}, b = p.behaviour, w = v.world;
  if (room === "bedroom") return S.puppyBed;
  if (p.asleep) { if (w.mat.down && w.mat.room === room) return S.mat; return room === "kitchen" ? S.bed : room === "living" ? S.sofa + 10 : 30; }
  if (b === "eat" || b === "seekFood") return room === "kitchen" ? S.bowl + 3 : 40;
  if (b === "drink") return room === "kitchen" ? S.water + 3 : 40;
  if (b === "goToDoor" || b === "goOut") return room === "kitchen" ? S.door - 8 : room === "garden" ? S.door + 8 : 12;
  if (b === "toilet") return room === "garden" ? S.spot : 50 + ((v.clock.t * 37) % 30) - 15;
  if (b === "settle" && w.mat.down && w.mat.room === room) return S.mat;
  if (b === "chew" && w.chewToys.includes(room)) return (S.chew || 50) + 4;
  if (b === "follow" || b === "greet" || b === "seekAttention" || b === "playWithYou" || b === "training") return 58;
  if (b === "zoomies") return 20 + ((v.clock.t * 53) % 60);
  if (b === "hide") return room === "living" ? S.sofa - 14 : 8;
  return 22 + ((Math.floor(v.clock.t / 3) * 41 + (p.since || 0) * 13) % 56);
}

export function pupWidth(p) { return Math.round((86 + Math.max(0, (p.ageWeeks || 8) - 8) * 6) * ({ S: 0.86, M: 1, L: 1.1, XL: 1.18 }[p.size] || 1)); }

/* The rooms bar: one button per room. It shows where the puppy is, which doors are shut, and takes drops. */
export function roomsBarHtml(v) {
  const here = v.player.room, pup = v.puppy.room, night = v.clock.isNight;
  const rooms = night ? ["bedroom"] : ROOMS;
  return `<div class="sim-rooms" role="group" aria-label="${t("sim.ui.rooms")}">${rooms.map((r) => `<button class="sim-room ${r === here ? "here" : ""}" data-sim-room="${r}" aria-pressed="${r === here}" aria-label="${esc(t("sim.ui.room_button", { room: midSentence(roomName(r)) }) + (r === pup ? " " + t("sim.ui.puppy_here") : ""))}"><span>${esc(roomName(r))}</span>${r === pup ? `<i class="paw" aria-hidden="true"></i>` : ""}</button>`).join("")}</div>`;
}
/* A room's label, in sentence case ("Living room", docs/content-consistency.md); midSentence() lowers it inside a sentence. */
export const roomName = (r) => t("sim.ui.room." + r);
