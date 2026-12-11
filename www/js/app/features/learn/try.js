/* The thing to try on each lesson: sort, spot, order or feel. */
import { RENDER, registerAction, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { $, esc, fx } from "../../core/ui.js";
import { openLesson } from "./cards.js";
import { LESSONS } from "./lessons.js";
import { puppy } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";

/* Things to try. sort: put each item in one of two groups. spot: tap every item that is a problem (pic = laid out as a room).
   order: tap the steps in order (items are listed in the right order here and shuffled on screen). feel: say what the puppy is feeling. */
export const TRY = {
  1: { kind: "sort", q: "Ready for a dog now, or better to wait?", bins: ["Ready", "Better to wait"], items: [["Someone is home, or a walker is booked, on working days", 0], ["The dog would be alone all day, with nobody to visit", 1], ["Your tenancy or lease allows a dog", 0], ["Not everyone at home wants a dog", 1], ["The money for food, insurance and vet bills is there", 0]],
    why: "A dog needs time, money, a home that allows it and a household that wants it. If one of those is missing this year, waiting is the responsible choice." },
  2: { kind: "sort", q: "What can a breed tell you?", bins: ["Breed can tell you", "Meet the dog to find out"], items: [["Adult size", 0], ["How much grooming the coat needs", 0], ["Health problems the breed is prone to", 0], ["Personality", 1], ["How this puppy reacts to you", 1]],
    why: "Breed tells you about size, coat and health risks. It explains only about 9% of the behaviour differences between dogs, so judge the dog in front of you." },
  3: { kind: "spot", q: "You are buying a puppy. Tap every warning sign.", items: [["The seller suggests meeting in a car park", 1, "You need to see the puppy where it was bred."], ["You see the puppy with its mother, where it was bred", 0, "This is the single best check."], ["The puppy is six weeks old", 1, "A puppy must be at least eight weeks old before it leaves its mother."], ["The seller wants a deposit before you have seen the puppy", 1, "Action Fraud advises against paying before you have seen the animal."], ["The puppy is microchipped", 0, "A legal requirement by eight weeks old."], ["The seller gives you a contract to read", 0, "A contract, such as The Puppy Contract, is a good sign."]] },
  4: { kind: "sort", q: "Which of these does the law require?", bins: ["Required by law", "Not required"], items: [["A microchip by eight weeks old", 0], ["A collar and tag with your name and address, in public", 0], ["Keeping your dog under control, including at home", 0], ["Clearing up after your dog in public", 0], ["Walks off the lead every day", 1], ["Training classes", 1]],
    why: "The microchip, the tag, keeping your dog under control and clearing up after it are legal duties. Off-lead walks and classes can be good for a dog, but the law does not require them." },
  5: { kind: "order", q: "It is 3am and the puppy is crying. Put the night trip in order.", items: ["The puppy wakes and cries", "Take it outside, calmly and quietly", "Praise it for going in the right place", "Straight back to bed, with no play"],
    why: "Most young puppies cannot hold on all night. A calm, boring trip out, then straight back to bed, teaches that night time is for sleeping." },
  6: { kind: "spot", pic: true, q: "Tap everything in this kitchen that could hurt a puppy.", items: [["Chocolate bar", 1, "Chocolate is toxic to dogs.", 3, 6], ["Bowl of grapes", 1, "Grapes and raisins are toxic to dogs.", 35.5, 6], ["Carrot sticks", 0, "A safe snack, cut small.", 68, 6], ["Sugar-free gum", 1, "It may contain xylitol, which is toxic to dogs.", 3, 38], ["Ibuprofen on the table", 1, "Human painkillers can poison a dog.", 35.5, 38], ["Water bowl", 0, "Fresh water should always be down.", 68, 38], ["Onion on the board", 1, "Onions and garlic are toxic to dogs.", 3, 70], ["Chew toy", 0, "Something the puppy is allowed to chew.", 35.5, 70]] },
  7: { kind: "order", q: "Put the first vet steps in order.", items: ["Register with a vet, before the puppy comes home", "First vaccine, at eight to nine weeks", "Repeat doses, until 16 weeks or older", "Boosters, on the schedule your vet sets"],
    why: "Register first, then follow your vet’s vaccine schedule. Only a vet can set it." },
  8: { kind: "sort", q: "Reward-based, or not recommended?", bins: ["Reward-based", "Not recommended"], items: [["Say “Yes!” and give a treat the moment it sits", 0], ["A shock collar", 1], ["Shouting so it knows it was wrong", 1], ["Turn away from jumping up, and reward four paws on the floor", 0], ["Showing the dog who is boss", 1]],
    why: "The British Veterinary Association recommends reward-based training. Reward the behaviour you want. Prevent or ignore what you do not." },
  9: { kind: "feel", q: "What is the puppy feeling?", opts: ["Relaxed", "Uncomfortable: give it space"], items: [["happy", "Loose body, soft face, chewing a toy", 0], ["lick", "Licks its lips while it is being hugged", 1], ["away", "Turns its head away from a reaching hand", 1], ["whale", "Goes stiff, with the whites of its eyes showing", 1]],
    why: "Lip licking, turning away, going stiff and showing the whites of the eyes all mean: give me space." },
  10: { kind: "sort", q: "A wet day indoors. What tires a dog out in a good way?", bins: ["Helps", "Does not help"], items: [["A food puzzle", 0], ["A short training game", 0], ["A good sniff on a short walk", 0], ["Leaving the television on", 1], ["Skipping a meal", 1]],
    why: "Sniffing, food puzzles, chews and short training sessions are mental work, and mental work counts as exercise." },
  11: { kind: "spot", q: "Tap every sign that means: phone the vet now.", items: [["Struggling to breathe", 1, "Phone straight away, day or night."], ["Collapses", 1, "Phone straight away, day or night."], ["Retching with a swollen belly", 1, "This can be an emergency."], ["Has eaten chocolate", 1, "Call without waiting for symptoms."], ["Eating, drinking and sleeping as normal", 0, "Knowing your dog’s normal is how you spot a change."], ["Has a fit", 1, "Phone straight away, day or night."]] },
  12: { kind: "sort", q: "You can no longer keep your dog. Which routes are responsible?", bins: ["Responsible", "Not responsible"], items: [["Contact the breeder", 0], ["Contact a rescue", 0], ["Give it to the first person who answers an advert", 1], ["Leave it somewhere it will be found", 1]],
    why: "A breeder or rescue will check the next home. Never abandon a dog." }
};
export function tryDone(T, tr) {
  if (T.kind === "sort") return T.items.every((x, i) => tr.a[i] != null);
  if (T.kind === "feel") return T.items.every((x, i) => tr.a[i] != null);
  if (T.kind === "order") return tr.seq.length === T.items.length;
  return tr.sel.length > 0;
}
export function tryScore(T, tr) {
  if (T.kind === "sort") return T.items.filter((x, i) => tr.a[i] === x[1]).length;
  if (T.kind === "feel") return T.items.filter((x, i) => tr.a[i] === x[2]).length;
  if (T.kind === "order") return tr.seq.filter((x, i) => x === i).length;
  return T.items.filter((x, i) => !!x[1] === tr.sel.includes(i)).length;
}
export function tryHtml(n) {
  const T = TRY[n], tr = S.learn.tr, ck = tr.checked, total = T.items.length, sc = ck ? tryScore(T, tr) : 0;
  let body = "";
  if (T.kind === "sort") {
    body = `<p class="small">Tap a group for each one, or drag it onto a group.</p><div class="bins" aria-hidden="true">${T.bins.map((bn, k) => `<div class="bin" data-bin="${k}">${esc(bn)}<span>${T.items.filter((x, i) => tr.a[i] === k).length}</span></div>`).join("")}</div>
      <div class="stack">${T.items.map((x, i) => { const st = ck ? (tr.a[i] === x[1] ? "right" : "wrong") : ""; return `<div class="sortrow ${st}" data-row="${i}"><span class="chiptext" data-drag="${i}">${esc(x[0])}</span>
        <div class="seg" role="group" aria-label="${esc(x[0])}">${T.bins.map((bn, k) => `<button class="btn opt ${tr.a[i] === k ? "sel" : ""}" data-sort="${i}:${k}" aria-pressed="${tr.a[i] === k}" ${ck ? "disabled" : ""}>${esc(bn)}</button>`).join("")}</div>
        ${ck && tr.a[i] !== x[1] ? `<span class="why">Belongs in: ${esc(T.bins[x[1]])}</span>` : ""}</div>`; }).join("")}</div>`;
  } else if (T.kind === "spot") {
    const cell = (x, i) => { const on = tr.sel.includes(i), cls = ck ? (!!x[1] === on ? (on ? "right" : "") : "wrong") : on ? (T.pic ? "found" : "sel") : ""; return `<button class="${T.pic && !ck ? "obj" : "btn opt"} ${cls}" ${T.pic && !ck ? `style="left:${x[3]}%;top:${x[4]}%"` : ""} data-spot="${i}" aria-pressed="${on}" ${ck ? "disabled" : ""}>${esc(x[0])}${ck ? `<span class="why"><b>${x[1] ? (on ? "Spotted." : "Missed.") : on ? "Fine, in fact." : "Fine."}</b> ${esc(x[2])}</span>` : ""}</button>`; };
    body = T.pic && !ck ? `<div class="room kitchen">${T.items.map(cell).join("")}</div>` : `<div class="stack">${T.items.map(cell).join("")}</div>`;
  } else if (T.kind === "order") {
    const left = tr.ord.filter((i) => !tr.seq.includes(i));
    body = `<ol class="ordlist">${tr.seq.map((i, k) => `<li class="${ck ? (i === k ? "right" : "wrong") : ""}">${esc(T.items[i])}</li>`).join("")}</ol>
      ${ck ? "" : `<div class="stack">${left.map((i) => `<button class="btn opt" data-ord="${i}">${esc(T.items[i])}</button>`).join("")}</div>${tr.seq.length ? `<button class="btn ghost" data-act="tryagain">Start again</button>` : ""}`}
      ${ck && sc < total ? `<p class="small"><b>The right order:</b> ${T.items.map((x, k) => k + 1 + ". " + esc(x)).join(" ")}</p>` : ""}`;
  } else if (T.kind === "feel") {
    body = `<div class="stack">${T.items.map((x, i) => `<div class="feelrow ${ck ? (tr.a[i] === x[2] ? "right" : "wrong") : ""}"><div class="puppy">${puppy(pupDog(), x[0])}</div><div class="stack" style="gap:6px"><p class="small"><b>${esc(x[1])}</b></p>
      <div class="seg" role="group" aria-label="${esc(x[1])}">${T.opts.map((o, k) => `<button class="btn opt ${tr.a[i] === k ? "sel" : ""}" data-feel="${i}:${k}" aria-pressed="${tr.a[i] === k}" ${ck ? "disabled" : ""}>${esc(o)}</button>`).join("")}</div></div></div>`).join("")}</div>`;
  }
  const res = ck ? `<div class="${sc === total ? "ok" : "alert"}" role="status"><p><b>${sc === total ? "All right." : sc + " of " + total + " right."}</b> ${esc(T.why || "Each one is explained above.")}</p></div>${sc < total ? `<button class="btn ghost" data-act="tryagain">Try again</button>` : ""}`
    : T.kind === "order" ? "" : `<button class="btn" data-act="trycheck" ${tryDone(T, tr) ? "" : "disabled"}>Check</button>`;
  return `<p class="kicker">Try it</p><h2>${esc(T.q)}</h2>${body}${res}`;
}
export function tryAct(d) {
  const L = S.learn, T = TRY[L.open], tr = L.tr; if (!T || tr.checked) return false;
  if (d.sort) { const [i, k] = d.sort.split(":").map(Number); tr.a[i] = k; }
  else if (d.spot != null) { const i = +d.spot; tr.sel = tr.sel.includes(i) ? tr.sel.filter((x) => x !== i) : tr.sel.concat(i); }
  else if (d.ord != null) { const i = +d.ord; if (!tr.seq.includes(i)) tr.seq.push(i); if (tr.seq.length === T.items.length) tryCheck(); }
  else if (d.feel) { const [i, k] = d.feel.split(":").map(Number); tr.a[i] = k; }
  else return false;
  save(); render();
  const f = d.sort ? $(`[data-sort="${d.sort}"]`) : d.feel ? $(`[data-feel="${d.feel}"]`) : d.spot != null ? $(`[data-spot="${d.spot}"]`) : null; if (f) f.focus();
  return true;
}
export function tryCheck() {
  const L = S.learn, T = TRY[L.open], tr = L.tr; if (!T || tr.checked || !tryDone(T, tr)) return;
  tr.checked = true; const all = tryScore(T, tr) === T.items.length;
  if (all && !L.tryOk[L.open]) { L.tryOk[L.open] = true; addXp(3); }
  fx(all ? "good" : "bad");
}
registerClick((d) => d.sort || d.spot != null || d.ord != null || d.feel, (d, b, e) => {
  if (S.view === "learn" && LESSONS[S.learn.open]) tryAct(d); return;
}, 290);
registerAction("trycheck", (d, b, e) => {
  tryCheck(); save(); render(); { const f = $("#dcard [role=status]"); if (f) { f.setAttribute("tabindex", "-1"); f.focus(); } } return;
});
registerAction("tryagain", (d, b, e) => {
  openLesson(); return RENDER;
});
