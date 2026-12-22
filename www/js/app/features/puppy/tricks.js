/* Tricks the puppy learns as skills level up. Tap the puppy to see one. */
import { onContent } from "../../core/content.js";
import { midSentence, t } from "../../core/i18n.js";
import { registerAction, registerClick } from "../../core/registry.js";
import { $, fx } from "../../core/ui.js";
import { LEVELS, SK_NAMES, TRICKS_LOCKED, skillLevel } from "../skills.js";
import { animatedBody } from "./drawing.js";
import { Pname, pupDog } from "./growth.js";
import { homeDogCls, homePose } from "./room.js";

/* How each trick looks and when it unlocks (a skill level). Names and wording: content/en/puppy.json. */
const TRICK_RULES = { sit: { pose: "sit", sk: "play", lv: 1 }, down: { pose: "down", sk: "play", lv: 2 }, come: { pose: "stand", sk: "law", lv: 1 }, paw: { pose: "paw", sk: "play", lv: 3 }, settle: { pose: "lie", sk: "sleep", lv: 1 } };
export const TRICKS = [];
onContent("puppy", (c) => { for (const x of c.tricks) if (TRICK_RULES[x.id]) TRICKS.push(Object.assign({ id: x.id, t: x.name }, TRICK_RULES[x.id], { say: x.say })); });
export const trickOn = (tk) => skillLevel(tk.sk) >= tk.lv;
export const trickNeed = (tk) => t("puppy.tricks.in", { v1: midSentence(LEVELS[tk.lv]), v2: SK_NAMES[tk.sk] });
/* The tricks still locked and what unlocks each, for the Skill board (a kitten's: cats/room.js). */
TRICKS_LOCKED.list = () => TRICKS.filter((tk) => !trickOn(tk)).map((tk) => tk.t + ": " + trickNeed(tk));
export let trickT = null, trickI = 0;
export function doTrick(id) {
  const tk = TRICKS.find((x) => x.id === id), n = $("#home-dog"); if (!n || !tk || !trickOn(tk)) return;
  clearTimeout(trickT);
  n.className = "dog trick t-" + tk.id; void n.offsetWidth;
  n.innerHTML = animatedBody(pupDog(), tk.pose);
  const st = $("#trick-status"); if (st) st.textContent = Pname() + " " + tk.say + ".";
  fx("good");
  trickT = setTimeout(() => { const m = $("#home-dog"); if (!m) return; m.className = "dog " + homeDogCls().replace(/zoom\S*/g, ""); m.innerHTML = animatedBody(pupDog(), homePose()); }, 2200);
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
