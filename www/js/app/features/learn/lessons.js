/* The Learn tab and the twelve lessons. */
import { onAfterRender, registerClick, registerView } from "../../core/registry.js";
import { render, setHash } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, esc, focusView } from "../../core/ui.js";
import { vAd } from "../games/advert.js";
import { SNACKS, vSnack } from "../games/food.js";
import { deck, openLesson, vDeck } from "./cards.js";
import { listenHtml } from "./media.js";
import { reviewCardHtml, vReview } from "./review.js";
import { jur } from "../places.js";
import { LSK, SK_NAMES } from "../skills.js";
import { pool } from "../test/theory.js";

export const MODULES = [
  "Is now the right time?", "Choosing well", "Getting your pet safely and legally", "The law and your duty of care",
  "Home and first weeks", "Food and dangers", "Health basics", "How your pet learns",
  "Reading your pet", "Daily life", "When something is wrong", "The long view"
];
export const LESSONS = {
  1: {
    cards: [
      ["Time, every day", "A dog needs company, exercise and toilet breaks every day of its life, which averages about 11 years. Ask who will do that on a working day, in winter, and when you are ill."],
      ["Money", "PDSA puts the minimum lifetime cost of a dog at £6,200 to £18,800 depending on breed. Battersea estimates about £1,800 to £2,000 a year. In PDSA’s 2025 survey, more than two in five owners said a pet cost more than they expected."],
      ["Home and household", "Check your tenancy or lease first. In England, tenants have been able to ask in writing to keep a pet since May 2026, and a landlord cannot unreasonably refuse. Everyone in the household needs to want the dog."],
      ["Not yet is a good answer", "If the time or the money is not there this year, waiting is the responsible choice. This course counts that as a success."]
    ],
    quiz: [
      { q: "Which is the best reason to wait before getting a dog?", opts: ["The dog would be alone all day with nobody arranged to visit", "You have not chosen a name yet", "You have never owned a dog before"], a: 0, why: "First-time owners can do well. A dog left alone all day cannot." },
      { q: "PDSA’s minimum lifetime cost for a dog starts at about:", opts: ["£600", "£6,200", "£62,000"], a: 1, why: "At least £6,200, rising to at least £18,800 depending on breed." }
    ]
  },
  2: {
    cards: [
      ["What breed can tell you", "Adult size, coat and grooming load, typical lifespan, and the health problems a breed is prone to. These are well documented."],
      ["What breed cannot tell you", "Personality. A 2022 study in Science found that breed explains only about 9% of the behaviour differences between individual dogs. Judge the dog in front of you, and meet its parents if you can."],
      ["Health over looks", "Flat-faced breeds carry a high risk of breathing problems. A Royal Veterinary College study put French Bulldog life expectancy at birth at 4.5 years, against about 11.2 for dogs overall."],
      ["Crossbreeds are not a shortcut", "A Royal Veterinary College study of 9,402 dogs found cockapoos, labradoodles and cavapoos no healthier, and no less healthy, than their parent breeds. Ask what health tests both parents have had."]
    ],
    quiz: [
      { q: "How much of the behaviour difference between individual dogs does breed explain?", opts: ["About 9%", "About 50%", "About 90%"], a: 0, why: "About 9%, in a 2022 study published in Science." },
      { q: "Which question matters most for a puppy’s future health?", opts: ["What colour will it be?", "What health tests have both parents had?", "How popular is the breed?"], a: 1, why: "Parental health tests are the best evidence you can ask for." }
    ]
  },
  3: {
    cards: [
      ["See the puppy with its mother", "Visit the place where the puppy was bred and see it with its mother. In England, Lucy’s Law bans third-party sales of puppies under six months, so you buy from the breeder or adopt from a rescue."],
      ["Eight weeks and microchipped", "A puppy must be at least eight weeks old before it leaves its mother, and must be microchipped by that age."],
      ["Never pay before you have seen the puppy", "Action Fraud advises against paying a deposit before you have checked the animal is genuine. In a 2022 Kennel Club survey, 31% of puppy buyers paid before seeing their puppy."],
      ["Use a contract", "The Puppy Contract lists the questions a buyer should ask. In Scotland, buyer and seller have both signed a certificate on every dog transfer since March 2026."]
    ],
    quiz: [
      { q: "A seller offers to meet you halfway in a car park to hand over the puppy. What do you do?", opts: ["Agree, it saves a journey", "Decline and ask to visit where the puppy was bred", "Ask for a discount"], a: 1, why: "You need to see the puppy with its mother, where it was bred." },
      { q: "How old must a puppy be before it leaves its mother?", opts: ["At least 6 weeks", "At least 8 weeks", "At least 12 weeks"], a: 1, why: "Eight weeks is the legal minimum." }
    ]
  },
  4: {
    cards: [
      ["Five welfare needs", "Under the Animal Welfare Act 2006 you must meet your dog’s needs: a suitable place to live, a suitable diet, to be able to behave normally, appropriate company, and protection from pain, suffering, injury and disease."],
      ["Identification", "A puppy must be microchipped by eight weeks old. In public, a dog must also wear a collar with the owner’s name and address on a tag, even if it is microchipped."],
      ["Under control", "It is an offence for a dog to be dangerously out of control anywhere, including in your own home. If a dog injures someone, the owner can go to prison for up to five years."],
      ["Out and about", "Clean up after your dog: councils issue fixed penalties, typically £100. Keep your dog on a lead near farm animals. Since March 2026 the fine for a dog attacking or worrying livestock in England and Wales is unlimited."]
    ],
    quiz: [
      { q: "Your dog is microchipped. Does it still need a collar and tag in public?", opts: ["No, the chip is enough", "Yes, showing the owner’s name and address", "Only when it is off the lead"], a: 1, why: "The collar and tag rule applies to microchipped dogs too." },
      { q: "Where can a dog be ‘dangerously out of control’ in law?", opts: ["Only in public parks", "Only on the street", "Anywhere, including your own home"], a: 2, why: "The law applies everywhere, including private homes." }
    ]
  },
  5: {
    cards: [
      ["Before the puppy arrives", "Get down to puppy height and look around. Move medicines, cleaning products, cables and anything small enough to swallow. Set up a quiet bed or crate where nobody disturbs the puppy."],
      ["The first nights", "Expect broken sleep. Most young puppies cannot hold on all night, so take them out calmly, keep it boring, and go straight back to bed."],
      ["Toilet training", "Take the puppy out after waking, after eating, after play, and about every hour in between. Praise it for going in the right place. Never punish an accident: clean up and go out more often."],
      ["Alone time is taught", "Build up time alone in small steps from the first week, starting with a few minutes. A puppy that is never left does not learn that being alone is safe."]
    ],
    quiz: [
      { q: "Your puppy has an accident on the carpet. What do you do?", opts: ["Tell it off so it learns", "Clean up calmly and take it out more often", "Rub its nose in it"], a: 1, why: "Punishment teaches a puppy to hide when it needs to go. More trips outside is what works." },
      { q: "When is a puppy most likely to need the toilet?", opts: ["After waking, eating and playing", "Only first thing in the morning", "Only after a long walk"], a: 0, why: "Those three moments are the ones to plan around." }
    ]
  },
  6: {
    cards: [
      ["Foods that are toxic to dogs", "Chocolate, grapes and raisins, onions and garlic, macadamia nuts, and xylitol, a sweetener found in some sugar-free gum and peanut butter."],
      ["If your dog eats one of them", "Call your vet straight away. Do not wait for symptoms to appear."],
      ["Human medicines", "Painkillers such as ibuprofen and paracetamol can poison a dog. Keep every medicine shut away, well above nose height."],
      ["Meals and water", "Puppies need several small meals a day. Follow the feeding plan from your breeder or vet, and keep fresh water down at all times."]
    ],
    quiz: [
      { q: "Which of these is safe to share with a dog?", opts: ["A few raisins", "A piece of carrot", "Sugar-free chewing gum"], a: 1, why: "Raisins and xylitol are both toxic. Carrot is fine." },
      { q: "Your puppy has eaten chocolate and seems fine. What now?", opts: ["Wait and watch for a day", "Call your vet straight away", "Give it water and a walk"], a: 1, why: "Call the vet without waiting for symptoms." }
    ]
  },
  7: {
    cards: [
      ["Register with a vet first", "Register before the puppy comes home and book a health check for the first week. Only a vet can legally diagnose and treat your dog."],
      ["Vaccination", "Puppy vaccines usually start at eight to nine weeks, with repeat doses until 16 weeks or older. In the UK most core vaccines are then boosted at least every three years, and leptospirosis every year. Your vet sets the schedule."],
      ["Neutering: it depends", "A study of 35 breeds found that the effect of neutering age on joint problems and some cancers differs by breed and sex. For most breeds the age made no difference; for some it did. Ask your vet about your breed."],
      ["Paying for care", "There is no NHS for pets. You pay every vet bill yourself or through insurance. Decide before the puppy comes home, and check what a policy covers and for how long."]
    ],
    quiz: [
      { q: "Who sets your puppy’s vaccination schedule?", opts: ["The breeder", "Your vet", "An online forum"], a: 1, why: "Schedules depend on the puppy’s age, history and local disease risk." },
      { q: "What is the best age to neuter a dog?", opts: ["Six months for every dog", "It depends on breed and sex, so ask your vet", "It never matters"], a: 1, why: "Research on 35 breeds found the answer differs between them." }
    ]
  },
  8: {
    cards: [
      ["The early window", "The first three months of life are the main socialisation window. Calm, pleasant first meetings with people, sounds, surfaces and other animals in this period help shape the adult dog."],
      ["Before vaccines are finished", "The American Veterinary Society of Animal Behavior says puppy classes can start at seven to eight weeks, at least seven days after a first vaccine. Some vets are more cautious, so ask yours what is safe where you live."],
      ["Reward what you want", "The British Veterinary Association recommends reward-based training and wants electric shock collars banned. Reward the behaviour you want. Prevent or ignore what you do not."],
      ["Adolescence", "From around six months many dogs seem to forget their training for a while. It is a normal stage. Keep sessions short and keep rewarding."]
    ],
    quiz: [
      { q: "Which training method do UK veterinary bodies recommend?", opts: ["Reward-based training", "Shock collars", "Showing the dog who is boss"], a: 0, why: "The British Veterinary Association recommends positive, reward-based methods." },
      { q: "When is a puppy’s main socialisation window?", opts: ["The first three months of life", "Six to twelve months", "After its first birthday"], a: 0, why: "Much of it has passed by the time the puppy comes home, so the first weeks matter." }
    ]
  },
  9: {
    cards: [
      ["Look at the whole dog", "A wagging tail does not always mean a friendly dog. Read the whole body: ears, eyes, mouth, weight and tail together."],
      ["Early warning signs", "Lip licking, yawning, turning the head away, showing the whites of the eyes, and going stiff or still. Each one means: give me space."],
      ["Children and dogs", "Never leave a young child alone with any dog. In one English emergency-department study, about 80% of child bite injuries came from a dog the child knew."],
      ["Never punish a growl", "A growl is a warning. Punish it and you may lose the warning but keep the fear. Remove the cause and get qualified help."]
    ],
    quiz: [
      { q: "A dog yawns, licks its lips and turns its head away while being hugged. It is most likely:", opts: ["Tired", "Uncomfortable and asking for space", "Enjoying the hug"], a: 1, why: "These are early signs of stress." },
      { q: "Most bites to children come from:", opts: ["Stray dogs", "A dog the child knows", "Guard dogs"], a: 1, why: "About 80% in one English study came from familiar dogs." }
    ]
  },
  10: {
    cards: [
      ["Exercise fits the dog", "Needs vary with breed, age and health. A working breed may need two hours or more a day. A young puppy needs short outings, not long hikes. Ask your vet what suits your puppy’s age."],
      ["Brains need work too", "Sniffing on walks, food puzzles, chew toys and short training sessions tire a dog out in a good way. A bored dog finds its own entertainment."],
      ["Being left", "UK dog charities advise against routinely leaving a dog alone for more than about four hours. If your working day is longer, arrange a walker, day care or a neighbour before the dog arrives."],
      ["Travel", "In a car, restrain your dog with a harness, crate or guard. To take a dog from Great Britain to the EU you need an Animal Health Certificate for each trip, a microchip and a valid rabies vaccination."]
    ],
    quiz: [
      { q: "You work eight-hour days away from home. What needs to be in place?", opts: ["Nothing, dogs sleep all day", "A walker, day care or someone at home to break up the day", "A bigger crate"], a: 1, why: "About four hours is the most a dog should routinely be left." },
      { q: "A good way to tire out a clever dog on a wet day:", opts: ["Food puzzles and short training games", "Leaving the television on", "Skipping its dinner"], a: 0, why: "Mental work counts as exercise." }
    ]
  },
  11: {
    cards: [
      ["Know your dog’s normal", "Learn how your dog normally eats, drinks, moves, toilets and sleeps. A change in any of these is often the first sign of illness or pain."],
      ["Call the vet now", "Phone your vet straight away, day or night, if your dog is struggling to breathe, collapses, has a fit, retches with a swollen belly, is hit by a car, or eats something toxic. Save your practice’s out-of-hours number today."],
      ["An app cannot diagnose", "Only a vet can diagnose and treat. Symptom checkers, forums and this course cannot. If you are worried, phone the practice."],
      ["Behaviour problems", "A sudden change in behaviour can be a sign of pain, so start with the vet. For behaviour help, look for a professional registered with the Animal Behaviour and Training Council."]
    ],
    quiz: [
      { q: "Your dog is retching without bringing anything up, and its belly looks swollen. What do you do?", opts: ["Wait until morning", "Phone the vet immediately", "Offer it water"], a: 1, why: "This can be an emergency. Phone straight away." },
      { q: "Your normally friendly dog starts snapping when touched. What is the first step?", opts: ["Tell it off", "See the vet, because pain may be the cause", "Rehome it"], a: 1, why: "Rule out pain before treating it as a training problem." }
    ]
  },
  12: {
    cards: [
      ["A dog’s whole life", "Dogs live about 11 years on average, and many live longer. Plan house moves, new jobs, babies and holidays with the dog in the picture."],
      ["Old age", "Older dogs slow down and often need more vet care, softer beds, shorter walks and more patience. Costs usually rise in the later years."],
      ["Saying goodbye", "At the end of a dog’s life your vet will help you judge its quality of life and decide when it is time. Thinking about this in advance makes the day less hard."],
      ["If it does not work out", "If you can no longer keep your dog, go back to the breeder or contact a rescue. Never abandon a dog, and never pass it on through an advert to someone you have not checked."]
    ],
    quiz: [
      { q: "You can no longer keep your dog. What is the responsible route?", opts: ["Contact the breeder or a rescue", "Give it to the first person who answers an advert", "Leave it somewhere it will be found"], a: 0, why: "A breeder or rescue will check the next home." },
      { q: "What usually happens to a dog’s costs in old age?", opts: ["They fall", "They stay the same", "They often rise"], a: 2, why: "Older dogs tend to need more vet care." }
    ]
  }
};
export const lessonsDone = () => MODULES.filter((m, i) => S.learn.done[i + 1]).length;
export function vLearn() {
  const L = S.learn;
  if (L.open === "ad") return vAd();
  if (L.open === "snack") return vSnack();
  if (L.open === "review") return vReview();
  if (L.open && LESSONS[L.open]) { if (!L.tr || L.tr.n !== L.open) openLesson(); return vDeck(L.open); }
  const done = lessonsDone();
  const adCard = `<div class="card"><div class="row"><div class="step-n" style="font-size:20px">★</div><div class="grow"><h3>Exercise: spot the dodgy advert</h3><p class="small">Find the warning signs in a puppy advert.</p></div>${S.ad.done ? `<span class="chip good">Done</span>` : ""}</div><button class="btn ${S.ad.done ? "ghost" : ""}" data-lesson="ad">${S.ad.done ? "Review" : "Start"}</button></div>`;
  const snackCard = `<div class="card"><div class="row"><div class="step-n" style="font-size:20px">★</div><div class="grow"><h3>Game: safe to eat?</h3><p class="small">Sort ten foods, by tapping or swiping.${S.snack.best ? " Best: " + S.snack.best + " of " + SNACKS.length + "." : ""}</p></div>${S.snack.done ? `<span class="chip good">Done</span>` : ""}</div><button class="btn ${S.snack.done ? "ghost" : ""}" data-lesson="snack">${S.snack.done ? "Play again" : "Start"}</button></div>`;
  const J = jur(), rulesCard = `<div class="card"><div class="row"><h3 class="grow">Rules where you live: ${esc(J.name)}</h3><button class="btn ghost" data-stop="7">Change</button></div><ul class="rules">${J.rules.map(([t, ok]) => `<li><span class="chip ${ok ? "good" : ""}">${ok ? "Checked" : "To check"}</span> ${esc(t)}</li>`).join("")}</ul><p class="small">From the prototype research, December 2026. Laws change: the full version shows who checked each rule and when.</p></div>`;
  const pracCard = `<div class="card"><div class="row"><div class="grow"><h3>Practice questions</h3><p class="small">Every test question is public, with the answer explained. Practice does not count towards your result.</p></div><span class="chip ${pool().filter((x) => S.prac.right[x.id]).length ? "good" : ""}">${pool().filter((x) => S.prac.right[x.id]).length} of ${pool().length}</span></div><button class="btn ghost" data-act="pracgo">Practise</button></div>`;
  return `<h2>Learn</h2><p class="lede">Twelve short lessons of about 90 seconds each: a few cards, something to try, and one question.</p>${reviewCardHtml()}
    <div class="progress" role="img" aria-label="${done} of 12 lessons done"><i style="width:${Math.round(100 * done / 12)}%"></i></div>
    <div class="stack">${MODULES.map((m, i) => { const n = i + 1, d = S.learn.done[n]; return `<div class="card"><div class="row"><div class="step-n" style="font-size:20px">${n}</div><div class="grow"><h3>${esc(m)}</h3><p class="small">${esc(SK_NAMES[LSK[n]])} · ${deck(n).length} cards</p></div>${d ? `<span class="chip good">Done</span>` : ""}</div><button class="btn ${d ? "ghost" : ""}" data-lesson="${n}">${d ? "Review" : "Start"}</button></div>${n === 3 ? adCard : n === 6 ? snackCard : ""}`; }).join("")}</div>
    ${pracCard}${rulesCard}<div id="ask-box"></div>${listenHtml()}
    <p class="note">Draft content. A vet and a clinical animal behaviourist would review every card before launch.</p>`;
}
registerClick((d) => d.lesson, (d, b, e) => {
  if (d.lesson === "snack") S.snack.order = null; S.learn = Object.assign(S.learn, { open: d.lesson === "ad" || d.lesson === "snack" ? d.lesson : +d.lesson, card: 0, qi: 0, picked: null }); openLesson(); S.view = "learn"; S.prac.on = false; save(); render(); $("#view").scrollTop = 0; setHash("learn"); focusView(); return;
}, 270);
registerView("learn", vLearn, { tab: "learn" });
/* The AI question box (www/js/ask.js) mounts itself in the Learn view, or the box is removed. */
onAfterRender(() => { const askBox = $("#ask-box"); if (askBox && !(window.TRAsk && TRAsk.mount(askBox, { nation: S.nation }))) askBox.remove(); }, 10);
