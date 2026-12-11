/* The puppy as drawn: breed, chosen look, name, age (8 to 16 weeks) and size. */
import { registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, focusView } from "../../core/ui.js";
import { BREEDS, breed } from "../match.js";
import { ACC, accOn } from "./accessories.js";
import { stopsDone } from "../road.js";

/* ---------- The road to your P-plate: puppy looks, stops and marks ---------- */
export const LOOKS = [
  { id: "golden", name: "Golden, floppy ears", coat: "#E3C078", ear: "drop" },
  { id: "choc", name: "Chocolate, floppy ears", coat: "#8A4B2A", ear: "drop" },
  { id: "bw", name: "Black and white, folded ears", coat: "#3A3A3A", ear: "rose", patch: true },
  { id: "fawn", name: "Fawn, pointed ears", coat: "#C8A27A", ear: "bat" }
];
export const pname = () => S.pup.name || "your puppy";
export const Pname = () => S.pup.name || "Your puppy";
/* The puppy as drawn: the breed's body and needs, with the look chosen in the first run (if any). */
export function pupDog() {
  const b = breed() || BREEDS[0], lk = LOOKS[S.pup.look];
  return Object.assign({}, b, lk ? { coat: lk.coat, ear: lk.ear, patch: !!lk.patch } : {}, { label: S.pup.name || (breed() ? b.name + " puppy" : "Your puppy") }, pupExtras());
}
/* ---------- Growing up: age, tricks, accessories, badges ---------- */
/* The puppy is 8 weeks old at the start of the road and 16 weeks at the end: it grows a little and calms down as stops are done. */
export const pupWeeks = () => Math.min(16, 8 + Math.floor(stopsDone() * 0.8));
export const ageText = (w) => w + " weeks old";
export function pupExtras() {
  const P = S.pup, col = ACC.find((a) => a.kind === "collar" && a.id === P.collar && accOn(a)), band = ACC.find((a) => a.id === "bandana");
  return { collar: col ? col.c : "", bandana: P.bandana && accOn(band) ? band.c : "" };
}
export const dogW = () => 84 + (pupWeeks() - 8) * 5;
export function pupAgeChip() { return `<span class="chip" id="pup-age">${ageText(pupWeeks())}</span>`; }
registerClick((d) => d.look != null, (d, b, e) => {
  const i = +d.look; if (i >= -1 && i < LOOKS.length) S.pup.look = i; if (S.view === "intro" && S.onboard.step === "look" && i >= 0) { S.onboard.step = "room"; S.onboard.cue = false; save(); render(); return focusView(); } save(); render(); const f = $(`[data-look="${i}"]`); if (f) f.focus(); return;
}, 70);
