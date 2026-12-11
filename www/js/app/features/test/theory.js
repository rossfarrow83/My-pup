/* Test part 1: theory questions from the bank, by block. */
import { RENDER, registerAction, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { shuffle, track } from "../../core/util.js";
import { noteAnswer } from "../learn/review.js";

export const BLOCKS = ["The law", "Finding a seller", "Health and food", "Behaviour and safety"];
export const BANK = [
  { id: "l1", b: 0, q: "By what age must a puppy be microchipped in England?", opts: ["8 weeks", "12 weeks", "6 months", "Only if it travels abroad"], a: 0, why: "Eight weeks." },
  { id: "l2", b: 0, q: "In a public place, a dog’s collar tag must show:", opts: ["The dog’s name", "The owner’s name and address", "The microchip number", "The vet’s phone number"], a: 1, why: "The owner’s name and address, even if the dog is microchipped." },
  { id: "l3", b: 0, q: "The Animal Welfare Act 2006 sets out five welfare needs. Which of these is one of them?", opts: ["To be walked off the lead daily", "To be insured", "To be able to behave normally", "To attend training classes"], a: 2, why: "The five are: environment, diet, normal behaviour, company, and protection from pain and disease." },
  { id: "l4", b: 0, q: "In law, a dog can be ‘dangerously out of control’:", opts: ["Only in a public place", "Only if it bites someone", "Anywhere, including the owner’s home", "Only if it is a banned type"], a: 2, why: "The law applies everywhere, including private homes." },
  { id: "l5", b: 0, q: "Since March 2026, what is the maximum fine in England and Wales if your dog attacks or worries livestock?", opts: ["£100", "£1,000", "£5,000", "Unlimited"], a: 3, why: "The cap of £1,000 was removed in March 2026." },
  { id: "l6", b: 0, q: "Who must clean up when a dog fouls in a public place?", opts: ["The council", "The person in charge of the dog", "Nobody", "The landowner"], a: 1, why: "Councils can issue a fixed penalty, typically £100." },
  { id: "l7", b: 0, q: "Which of these is a banned type of dog in the UK?", opts: ["XL Bully", "Rottweiler", "German Shepherd", "Staffordshire Bull Terrier"], a: 0, why: "It is illegal to sell, give away, abandon or breed from an XL Bully. The detailed rules differ between nations." },
  { id: "l8", b: 0, q: "You rent your home in England and want a dog. Since May 2026:", opts: ["You need no permission", "You can ask in writing, and the landlord cannot unreasonably refuse", "The landlord must always say yes", "Pets are banned in rented homes"], a: 1, why: "The landlord has 28 days to reply." },
  { id: "l9", b: 0, n: "sco", q: "In Scotland, since March 2026, what happens when a dog changes hands?", opts: ["Nothing new", "Buyer and seller both sign a certificate", "The buyer sits a test", "The council inspects the buyer’s home"], a: 1, why: "Both sign a certificate under the code of practice for new owners." },
  { id: "s1", b: 1, q: "Under Lucy’s Law in England, where can you get a puppy under six months old?", opts: ["A pet shop", "Any online dealer", "Directly from the breeder, or from a rescue", "A licensed third-party seller"], a: 2, why: "Commercial third-party sales have been banned since April 2020." },
  { id: "s2", b: 1, q: "A seller asks for a deposit by bank transfer before you have seen the puppy. You should:", opts: ["Pay to secure the puppy", "Pay half now", "Not pay until you have seen the puppy with its mother", "Ask for more photos, then pay"], a: 2, why: "Action Fraud advises against paying before you have seen the animal." },
  { id: "s3", b: 1, q: "When you visit a breeder, what should you expect to see?", opts: ["The puppy alone in a spotless room", "The puppy with its mother, where it was bred", "Photos of the parents", "The puppy brought out to your car"], a: 1, why: "Seeing the mother and the home is the single best check." },
  { id: "s4", b: 1, q: "A seller offers to deliver the puppy so that you never need to visit. This is:", opts: ["Good service", "A warning sign", "Normal for pedigree puppies", "Required by law"], a: 1, why: "You should see the puppy with its mother, where it was bred." },
  { id: "s5", b: 1, q: "How old must a puppy be before it can leave its mother?", opts: ["6 weeks", "8 weeks", "10 weeks", "12 weeks"], a: 1, why: "At least eight weeks." },
  { id: "s6", b: 1, q: "One advert offers five different breeds of puppy. This suggests:", opts: ["An experienced breeder", "A possible dealer or puppy farm", "A rescue centre", "A breed club"], a: 1, why: "Responsible breeders rarely have many breeds available at once." },
  { id: "s7", b: 1, q: "What is The Puppy Contract?", opts: ["A licence to own a dog", "A free set of buyer questions and a sale contract", "An insurance policy", "A training course"], a: 1, why: "It gives buyers the questions to ask and a contract for the sale." },
  { id: "s8", b: 1, q: "According to published estimates, what share of UK puppies come from licensed breeders?", opts: ["Under a fifth", "About half", "About three-quarters", "Almost all"], a: 0, why: "Estimates run from under 12% to about 20%, so most sellers are never inspected." },
  { id: "s9", b: 1, q: "A responsible breeder is likely to:", opts: ["Ask you questions about your home and experience", "Refuse to let you see the mother", "Want payment before you visit", "Have puppies of several breeds all year"], a: 0, why: "Being asked questions is a good sign." },
  { id: "h1", b: 2, q: "Which of these is toxic to dogs?", opts: ["Carrot", "Plain cooked chicken", "Cucumber", "Grapes and raisins"], a: 3, why: "Grapes and raisins are toxic to dogs." },
  { id: "h2", b: 2, q: "Your puppy has just eaten chocolate. What do you do?", opts: ["Call your vet straight away", "Wait to see if it is sick", "Give it milk", "Take it for a long walk"], a: 0, why: "Do not wait for symptoms." },
  { id: "h3", b: 2, q: "Who may legally diagnose what is wrong with your pet?", opts: ["The breeder", "A groomer", "An app", "A vet"], a: 3, why: "Only a vet can diagnose and treat." },
  { id: "h4", b: 2, q: "Xylitol, which is toxic to dogs, is found in:", opts: ["Some sugar-free gum and some peanut butter", "Carrots", "Plain rice", "Tap water"], a: 0, why: "Check the label before sharing anything sugar-free." },
  { id: "h5", b: 2, q: "When do puppy vaccinations usually begin?", opts: ["At 8 to 9 weeks", "At 6 months", "At 1 year", "Only if the puppy is ill"], a: 0, why: "Then repeat doses until 16 weeks or older. Your vet sets the schedule." },
  { id: "h6", b: 2, q: "In a 2022 Royal Veterinary College study, French Bulldog life expectancy at birth was:", opts: ["4.5 years", "9 years", "11 years", "14 years"], a: 0, why: "4.5 years, against about 11.2 for dogs overall." },
  { id: "h7", b: 2, q: "What does research say about the best age to neuter?", opts: ["Six months for every dog", "It varies by breed and sex, so ask your vet", "Before 12 weeks", "Age never matters for any breed"], a: 1, why: "A 35-breed study found large differences between breeds." },
  { id: "h8", b: 2, q: "Which human painkiller is safe to give a dog without asking a vet?", opts: ["Ibuprofen", "Paracetamol", "Aspirin", "None of these"], a: 3, why: "Human painkillers can poison a dog." },
  { id: "b1", b: 3, q: "A dog goes stiff, licks its lips and turns away when a child hugs it. You should:", opts: ["Tell the dog to sit", "Calmly move the child away and give the dog space", "Let them carry on so the dog gets used to it", "Hold the dog still"], a: 1, why: "Those are early warning signs. Create space." },
  { id: "b2", b: 3, q: "Your puppy growls when you walk up to its food bowl. You should:", opts: ["Take the bowl away to show who is in charge", "Tell it off firmly", "Give it space, and ask a qualified behaviourist for help", "Hand-feed it by force"], a: 2, why: "Confrontation makes guarding worse." },
  { id: "b3", b: 3, q: "Which training approach do UK veterinary bodies recommend?", opts: ["Reward-based training", "Shock collars for stubborn dogs", "Shouting so the dog knows it was wrong", "Withholding food"], a: 0, why: "The British Veterinary Association recommends reward-based methods." },
  { id: "b4", b: 3, q: "Which of these is an early sign that a dog is uncomfortable?", opts: ["Licking its lips and yawning when it is not tired", "A loose, wiggly body", "A play bow", "Rolling on its back in the grass"], a: 0, why: "Lip licking and yawning are early signs of stress." },
  { id: "b5", b: 3, q: "Most dog bites to children come from:", opts: ["Stray dogs", "A dog the child knows", "Police dogs", "Dogs met in parks"], a: 1, why: "About 80% in one English emergency-department study." },
  { id: "b6", b: 3, q: "How much of the behaviour difference between individual dogs does breed explain?", opts: ["About 9%", "About 40%", "About 70%", "Nearly all of it"], a: 0, why: "About 9%, in a 2022 study published in Science." },
  { id: "b7", b: 3, q: "Why should you never punish a growl?", opts: ["Growling is harmless", "You may remove the warning without removing the fear", "It makes the dog bark instead", "Dogs cannot hear shouting"], a: 1, why: "A dog that has learned not to growl may bite without warning." },
  { id: "b8", b: 3, q: "A puppy’s main socialisation window is:", opts: ["The first three months of life", "Six to nine months", "The second year", "Any time, it makes no difference"], a: 0, why: "The first three months, according to the American Veterinary Society of Animal Behavior." }
];
export const PER_BLOCK = 5, MC_TOTAL = 20, MC_PASS = 17, MC_BLOCK_PASS = 3;
export const bankQ = (id) => BANK.find((q) => q.id === id);
export const pool = () => BANK.filter((q) => !q.n || q.n === S.nation);

/* ---------- Tests ---------- */
export function drawTest() {
  const qs = [];
  BLOCKS.forEach((name, b) => {
    const picked = shuffle(pool().filter((q) => q.b === b)).sort((x, y) => (y.n ? 1 : 0) - (x.n ? 1 : 0)).slice(0, PER_BLOCK);
    shuffle(picked).forEach((q) => qs.push({ id: q.id, o: shuffle(q.opts.map((o, i) => i)) }));
  });
  return qs;
}
export function gradeMc() {
  const mc = S.test.mc; mc.blocks = [0, 0, 0, 0]; mc.score = 0;
  mc.qs.forEach((it, i) => { const q = bankQ(it.id); if (q && mc.ans[i] === q.a) { mc.score++; mc.blocks[q.b]++; } if (q) noteAnswer(q.id, mc.ans[i] === q.a); });
  const was = mc.passed; mc.passed = mc.score >= MC_PASS && mc.blocks.every((n) => n >= MC_BLOCK_PASS); mc.status = "done"; mc.total = mc.qs.length; track("test_theory_done", { passed: !!mc.passed, score: mc.score });
  addXp(mc.score * 2 + (mc.passed && !was ? 50 : 0));
}
registerClick((d) => d.tq != null, (d, b, e) => {
  const mc = S.test.mc; mc.ans[mc.i] = +d.tq; mc.i++; if (mc.i >= mc.qs.length) gradeMc(); save(); return render();
}, 310);
registerAction("mcstart", (d, b, e) => {
  S.test.mc = Object.assign(S.test.mc, { status: "run", i: 0, ans: [], qs: drawTest() }); return RENDER;
}, { top: true });
