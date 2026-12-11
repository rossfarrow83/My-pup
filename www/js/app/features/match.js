/* Choose your dog: the breed matcher, costs and the shortlist. */
import { money, pounds } from "../core/format.js";
import { RENDER, registerAction, registerClick, registerView } from "../core/registry.js";
import { go, render } from "../core/router.js";
import { S, addXp, newTrial, save } from "../core/state.js";
import { esc } from "../core/ui.js";
import { puppy } from "./puppy/drawing.js";
import { isLive } from "./trial/quick.js";
import { liveCancel } from "./trial/reminders.js";

/* ---------- Data (prototype content: draft, not yet vet-reviewed; costs illustrative) ---------- */
export const BREEDS = [
  { id: "lab", name: "Labrador Retriever", size: "L", ex: 4, groom: 2, health: 2, coat: "#E3C078", ear: "drop", note: "Large, strong and food-motivated. Needs around two hours of exercise a day as an adult and sheds heavily." },
  { id: "cockapoo", name: "Cockapoo", size: "M", ex: 3, groom: 5, health: 2, coat: "#C9905A", ear: "drop", note: "A crossbreed, so coat, size and energy vary between puppies. Most need professional grooming every six to eight weeks." },
  { id: "frenchie", name: "French Bulldog", size: "S", ex: 2, groom: 1, health: 5, coat: "#C8A27A", ear: "bat", note: "Flat-faced, with a high risk of breathing problems. Life expectancy at birth is 4.5 years, against 11.2 for all dogs (Royal Veterinary College, 2022)." },
  { id: "collie", name: "Border Collie", size: "M", ex: 5, groom: 3, health: 2, coat: "#3A3A3A", ear: "rose", note: "Bred to work all day. Needs two hours or more of exercise plus daily mental work." },
  { id: "greyhound", name: "Greyhound", size: "L", ex: 2, groom: 1, health: 2, coat: "#8E9AA6", ear: "rose", note: "Often available from rescues. Calm indoors and happy with two shorter walks, but has a strong instinct to chase." },
  { id: "cavalier", name: "Cavalier King Charles Spaniel", size: "S", ex: 2, groom: 3, health: 4, coat: "#A65A2E", ear: "drop", note: "Gentle and small. Heart disease is common in the breed, so ask about heart testing of both parents." },
  { id: "staffie", name: "Staffordshire Bull Terrier", size: "M", ex: 3, groom: 1, health: 2, coat: "#7A6857", ear: "rose", note: "Muscular and people-focused. Needs an hour or more a day and steady, reward-based training." },
  { id: "dachshund", name: "Miniature Dachshund", size: "S", ex: 2, groom: 1, health: 4, coat: "#8A4B2A", ear: "drop", note: "Small with a long back. Back problems are common in the breed, so stairs and jumping need managing." }
];
export const QUESTIONS = [
  { id: "alone", q: "On a typical weekday, how long would the dog be alone?", opts: ["Under 2 hours", "2 to 4 hours", "4 to 6 hours", "More than 6 hours"] },
  { id: "ex", q: "How much exercise can you honestly give every day?", opts: ["About 30 minutes", "About an hour", "About two hours", "More than two hours"] },
  { id: "home", q: "What is your home like?", opts: ["Flat, no garden", "Home with a small garden", "Home with a large garden"] },
  { id: "groom", q: "How do you feel about grooming?", opts: ["Happy to brush daily and pay a groomer", "A weekly brush is fine", "As little as possible"] },
  { id: "budget", q: "What can you spend on the dog each month?", opts: ["Under £80", "£80 to £150", "More than £150"] },
  { id: "exp", q: "Have you had a dog before?", opts: ["This would be my first", "Yes, I have"] },
  { id: "kids", q: "Are there children under 10 at home?", opts: ["Yes", "No"] }
];
export const breed = () => BREEDS.find((b) => b.id === S.breed) || null;

/* ---------- Costs and matching (illustrative model) ---------- */
export function monthly(b) {
  const food = { S: 25, M: 40, L: 60 }[b.size];
  const insurance = 20 + b.health * 8;
  const grooming = b.groom >= 4 ? 25 : 5;
  return { food, insurance, grooming, routine: 20, total: food + insurance + grooming + 20 };
}
export function matchBreed(b, a) {
  const reasons = []; let p = 0;
  const exCap = [2, 3, 4, 5][a.ex], groomCap = [5, 3, 1][a.groom], budgetCap = [80, 150, 9999][a.budget];
  if (b.ex > exCap) { p += (b.ex - exCap) * 2; reasons.push("Needs more exercise than you can give"); }
  if (b.groom > groomCap) { p += (b.groom - groomCap); reasons.push("Needs more grooming than you want"); }
  const cost = monthly(b).total;
  if (cost > budgetCap) { p += cost > budgetCap * 1.3 ? 3 : 1.5; reasons.push("Likely to cost more than your budget (about " + money(cost) + " a month)"); }
  if (b.size === "L" && a.home === 0) { p += 1.5; reasons.push("A large dog in a flat with no garden is hard work"); }
  if (a.exp === 0 && b.ex === 5) { p += 1; reasons.push("A demanding choice for a first dog"); }
  const tier = p <= 1 ? 0 : p <= 3 ? 1 : 2;
  return { b, p, tier, reasons, cost };
}
export const lifeYears = (b) => (b.id === "frenchie" ? 4.5 : 11.2);
export const lifetime = (b) => Math.round(monthly(b).total * 12 * lifeYears(b) / 100) * 100;
export function lifetimeHtml(b) {
  return `<p class="small"><b>Over a lifetime: about ${pounds(lifetime(b))}.</b> That is this monthly figure for ${b.id === "frenchie" ? "4.5 years, the breed’s life expectancy at birth in a 2022 Royal Veterinary College study" : "11.2 years, the average for dogs in a 2022 Royal Veterinary College study"}. PDSA puts the minimum lifetime cost at £6,200 to £18,800 depending on breed. Battersea’s figures of £1,800 to £2,000 a year come to about £23,000 to £26,000 over a typical 13-year life.</p>`;
}
export const TIERS = ["Good fit on needs", "Workable with effort", "Hard to meet its needs"];
export function vMatch() {
  const M = S.match;
  if (!M.done) {
    const q = QUESTIONS[M.step];
    return `<h2>Choose a breed</h2><div class="progress" aria-hidden="true"><i style="width:${Math.round(100 * M.step / QUESTIONS.length)}%"></i></div>
      <p class="small">Question ${M.step + 1} of ${QUESTIONS.length}</p><div class="card"><h3>${q.q}</h3><div class="stack">${q.opts.map((o, i) => `<button class="btn opt" data-ans="${i}">${o}</button>`).join("")}</div></div>
      ${M.step ? `<button class="btn ghost" data-act="mback">Back</button>` : ""}`;
  }
  const a = M.a, res = BREEDS.map((b) => matchBreed(b, a)).sort((x, y) => x.p - y.p);
  let notYet = "";
  if (a.alone >= 2) notYet = `<div class="alert"><h3>Not yet might be the right answer</h3><p>A dog should not routinely be left alone for more than about four hours. Line up a dog walker or day care before you choose a breed.</p></div>`;
  const kids = a.kids === 0 ? `<p class="note">With children under 10 at home: never leave a young child alone with any dog, whatever the breed.</p>` : "";
  return `<h2>Your shortlist</h2><p class="lede">Ranked by how well you can meet each breed’s needs.</p>${notYet}
    <p class="note">Breed tells you about size, coat, exercise and health risks. It explains only about 9% of the behaviour differences between individual dogs (Science, 2022).</p>${kids}
    <div class="stack">${res.map((r) => `<div class="card"><div class="row"><div class="puppy" style="width:64px">${puppy(r.b, "happy")}</div><div class="grow"><h3>${esc(r.b.name)}</h3><span class="chip ${r.tier === 0 ? "good" : r.tier === 2 ? "warn" : ""}">${TIERS[r.tier]}</span> ${r.b.health >= 4 ? `<span class="chip warn">Higher health risk</span>` : ""}</div></div>
      <p class="small">${esc(r.b.note)}</p>${r.reasons.length ? `<p class="small"><b>Watch out:</b> ${r.reasons.map(esc).join(". ")}.</p>` : ""}
      <p class="small">Illustrative running cost: about ${money(r.cost)} a month.</p>
      <button class="btn ${S.breed === r.b.id ? "ghost" : ""}" data-pick="${r.b.id}">${S.breed === r.b.id ? "Chosen" : "Try this breed"}</button></div>`).join("")}</div>
    <button class="btn ghost" data-act="mredo">Answer the questions again</button>`;
}
registerClick((d) => d.ans != null, (d, b, e) => {
  const M = S.match; M.a[QUESTIONS[M.step].id] = +d.ans; M.step++; if (M.step >= QUESTIONS.length) { if (!M.done) addXp(20); M.done = true; M.step = 0; } save(); return render();
}, 110);
registerClick((d) => d.pick, (d, b, e) => {
  const changed = S.breed !== d.pick; S.breed = d.pick; if (changed) { if (isLive(S.trial) && S.trial.status === "running") liveCancel(); S.trial = newTrial(); } save(); return go("trial");
}, 120);
registerAction("mback", (d, b, e) => {
  S.match.step = Math.max(0, S.match.step - 1); return RENDER;
});
registerAction("mredo", (d, b, e) => {
  S.match.done = false; S.match.step = 0; return RENDER;
});
registerView("match", vMatch);
