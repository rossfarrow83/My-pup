/* Tricks the puppy learns as skills level up. Tap the puppy to see one. */
import { registerAction, registerClick } from "../../core/registry.js";
import { $, fx } from "../../core/ui.js";
import { dogBody } from "./drawing.js";
import { Pname, pupDog } from "./growth.js";
import { homeDogCls, homePose } from "./room.js";
import { LEVELS, SK_NAMES, skillLevel } from "../skills.js";

export const TRICKS = [
  { id: "sit", t: "Sit", pose: "sit", sk: "play", lv: 1, say: "sits" },
  { id: "down", t: "Down", pose: "down", sk: "play", lv: 2, say: "lies down" },
  { id: "come", t: "Come", pose: "stand", sk: "law", lv: 1, say: "comes when called" },
  { id: "paw", t: "Paw", pose: "paw", sk: "play", lv: 3, say: "gives a paw" },
  { id: "settle", t: "Settle on a mat", pose: "lie", sk: "sleep", lv: 1, say: "settles on the mat" }
];
export const trickOn = (tk) => skillLevel(tk.sk) >= tk.lv;
export const trickNeed = (tk) => LEVELS[tk.lv].toLowerCase() + " in " + SK_NAMES[tk.sk];
export let trickT = null, trickI = 0;
export function doTrick(id) {
  const tk = TRICKS.find((x) => x.id === id), n = $("#home-dog"); if (!n || !tk || !trickOn(tk)) return;
  clearTimeout(trickT);
  n.className = "dog trick t-" + tk.id; void n.offsetWidth;
  n.innerHTML = dogBody(pupDog(), tk.pose);
  const st = $("#trick-status"); if (st) st.textContent = Pname() + " " + tk.say + ".";
  fx("good");
  trickT = setTimeout(() => { const m = $("#home-dog"); if (!m) return; m.className = "dog " + homeDogCls().replace(/zoom\S*/g, ""); m.innerHTML = dogBody(pupDog(), homePose()); }, 2200);
}
export function homeTap() {
  const on = TRICKS.filter(trickOn);
  if (on.length) { const tk = on[trickI++ % on.length]; return doTrick(tk.id); }
  const n = $("#home-dog"); if (!n) return; n.classList.remove("wiggle"); void n.offsetWidth; n.classList.add("wiggle"); fx("tap");
}
registerClick((d) => d.trick, (d, b, e) => {
  return doTrick(d.trick);
}, 40);
registerAction("homepet", (d, b, e) => {
  return homeTap();
});
