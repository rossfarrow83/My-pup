/* The game's bigger room on tablets and computers (bigRoom flag, with wideLayouts; docs/bigroom.md). main.js loads this
   after the first screen, only on a window 900 px wide or more (its later(...) line's media query), with
   css/bigroom.css; on a narrower window features/bigroom/watch.js brings both in once the window is that wide (a
   foldable opened, a window widened). With either flag off nothing here is fetched and the game is as before.

   Drawing only. The simulation, its rules, its commands and what a seed plays out to are untouched: this module never
   calls the simulation. It does three things:
   1. More of the house: beside your room, the room next door (rooms.json's doors: the living room or the garden from the
      kitchen, the kitchen or the hall from the living room...), the puppy's if it is in one of them. It is drawn from the
      same view and with the same drawing as your room (simui/play.js hands them over through the screen part
      "simHouse"); its things are pictures only, and its one control, "Go to the living room", is the rooms bar's own
      button (data-sim-room: the same command). When the puppy is in that room it is drawn there, the same puppy button
      as in your room. At night (the bedroom) and while you are out, your room alone, as before.
   2. The needs and actions beside the room, with larger targets (css/bigroom.css).
   3. The keys, shown as you point at or move to a control: a line under the rooms, "Key O: Take outside", from the
      controls' own aria-keyshortcuts (screen readers already announce those, so the line is hidden from them).
   Below 900 px (a window made narrower) the room next door and the line are hidden and the game is laid out as the
   layouts for every screen size draw it (css/devices.css); nothing is redrawn either way. */
import { addStrings } from "../../core/content.js";
import { midSentence, t } from "../../core/i18n.js";
import { onBoot, registerScreenPart, screenPart } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { esc } from "../../core/ui.js";

addStrings("bigroom");

export const BR_WIDE = "(min-width: 56.25em)";
const doc = typeof document !== "undefined" ? document : null;
if (doc) doc.documentElement.classList.add("br");

/* The rooms next to each (rooms.json doors: kitchen-living, living-hall, kitchen-garden), the usual one first. */
export const BR_NEXT = { kitchen: ["living", "garden"], living: ["kitchen", "hall"], hall: ["living"], garden: ["kitchen"] };
/* The room shown beside yours: the puppy's when it is next door, else the usual one; none at night (the bedroom) or
   while you are out. */
export function brNextRoom(v) {
  if (!v || v.clock.isNight || v.player.away) return null;
  const list = BR_NEXT[v.player.room];
  if (!list) return null;
  return list.includes(v.puppy.room) ? v.puppy.room : list[0];
}
const wide = () => !!doc && doc.documentElement.classList.contains("wl") && matchMedia(BR_WIDE).matches;

/* Its things as pictures: the room's buttons drawn as plain boxes, without their commands or names. */
export const brPictures = (html) => html.replace(/<button\b/g, "<span").replace(/<\/button>/g, "</span>").replace(/\s(?:data-sim-obj|aria-label|role)="[^"]*"/g, "");

/* ---------- 1. The room next door ---------- */
function house(v, room, H) {
  const stage = doc.getElementById("sim-stage"), sc = doc.getElementById("sim-scene");
  if (!stage || !sc) return "";
  const next = wide() ? brNextRoom(v) : null;
  stage.dataset.br = next ? "two" : "one";
  let pane = doc.getElementById("br-next");
  if (!pane) {
    pane = doc.createElement("div");
    pane.id = "br-next"; pane.className = "sim-scene br-pane"; pane.setAttribute("role", "group");
    pane.innerHTML = `<div class="br-art" aria-hidden="true"></div><button class="br-go"></button>`;
    sc.after(pane);
  }
  if (!doc.getElementById("br-keytip")) {
    const rooms = doc.getElementById("sim-rooms");
    if (rooms) rooms.insertAdjacentHTML("afterend", `<p class="br-keytip small" id="br-keytip" aria-hidden="true">${esc(t("bigroom.keytip_idle"))}</p>`);
  }
  pane.hidden = !next;
  if (!next) return "";
  const key = next + "#" + H.sceneKey(next, v);
  if (pane.__k !== key) {
    pane.__k = key;
    pane.dataset.room = next;
    pane.firstElementChild.innerHTML = H.roomBg(next, v) + H.weatherHtml(next, v) + `<div class="sim-objs">${brPictures(H.objectsHtml(next, v))}</div>`;
    const go = pane.querySelector(".br-go"), name = midSentence(H.roomName(next));
    go.dataset.simRoom = next;
    go.textContent = t("sim.ui.room_button", { room: name });
    pane.setAttribute("aria-label", t("bigroom.next_door", { room: H.roomName(next) }));
  }
  return v.puppy.room === next ? pane : "";
}

/* ---------- 3. The keys, as you point at or move to a control ---------- */
const keyName = (k) => k.split(" ")[0].replace(/^Space$/, t("bigroom.key.space")).replace(/^Escape$/, t("bigroom.key.escape")).replace(/^Control\+Z$/, t("bigroom.key.undo")).replace(/^Arrow(Up|Down)$/, t("bigroom.key.arrows"));
const lettersOn = () => { const k = S.sim && S.sim.settings && S.sim.settings.keys; return k !== "off"; };
const modifier = () => !!(S.sim && S.sim.settings && S.sim.settings.keys === "modifier");
/* What the line says for a control in the game, or "" if it has no key. */
export function brKeyTip(el) {
  if (!el || !el.closest || !el.closest("#sim-play")) return "";
  const c = el.closest("[aria-keyshortcuts], #sim-pup");
  if (!c) return "";
  if (c.id === "sim-pup") return lettersOn() ? t("bigroom.keytip", { key: modifier() ? "Alt+Shift+P" : "P", what: t("bigroom.pup") }) : "";
  const what = (c.getAttribute("aria-label") || c.textContent || "").replace(/\s+/g, " ").trim();
  return t("bigroom.keytip", { key: keyName(c.getAttribute("aria-keyshortcuts")), what });
}
function tip(el) {
  const n = doc.getElementById("br-keytip"); if (!n) return;
  const text = brKeyTip(el) || t("bigroom.keytip_idle");
  if (n.textContent !== text) n.textContent = text;
}
const focusVisible = (el) => { try { return el.matches(":focus-visible"); } catch (e) { return false; } };

registerScreenPart("simHouse", house);
onBoot(() => {
  doc.addEventListener("pointerover", (e) => { if (e.pointerType !== "touch") tip(e.target); });
  doc.addEventListener("focusin", (e) => { if (focusVisible(e.target)) tip(e.target); });
  /* across 900 px (a window resized, a foldable folded) the game is laid out again, not redrawn */
  matchMedia(BR_WIDE).addEventListener("change", () => screenPart("simRefresh", true));
  /* brought in while a game is on screen (watch.js): the room next door at once, even with the game paused */
  screenPart("simRefresh", true);
});
