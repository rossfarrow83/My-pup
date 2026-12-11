/* Decisions that come up during a trial: insurance, chocolate, the vet... */
import { money } from "../../core/format.js";
import { RENDER, registerAction, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { fx } from "../../core/ui.js";
import { breed } from "../match.js";
import { livePop } from "./live.js";
import { accident, chew, cost, credit } from "./quick.js";

export const EVENTS = [
  { id: "insure", day: 1, hour: 9, title: "Insurance", text: () => "A lifetime policy for this breed is quoted at " + money(20 + breed().health * 8) + " a month.", opts: [
    { label: "Take the cover", good: true, run: (t) => { t.insured = true; cost("Insurance, first month", 20 + breed().health * 8); }, res: "You are covered. Vet bills later in the trial will cost you the excess only." },
    { label: "Skip insurance for now", good: null, run: (t) => { t.insured = false; }, res: "No cover. You will pay any vet bill in full." }] },
  { id: "alone", day: 1, hour: 12, cond: () => (S.match.a.alone || 0) >= 2, title: "You have to go out", text: () => "On a normal weekday you are out for " + ["", "", "4 to 6", "more than 6"][S.match.a.alone] + " hours.", opts: [
    { label: "Book a dog walker (£15)", good: true, run: () => { cost("Dog walker", 15); S.trial.m.toilet = 90; S.trial.m.company = 70; }, res: "The walker breaks up the day. This cost repeats every working day." },
    { label: "Leave the puppy alone", good: false, run: (t) => { t.m.company = 5; accident("while you were out"); chew(); }, res: "Left that long, a puppy will toilet indoors and may chew out of distress." }] },
  { id: "choc", day: 1, hour: 15, title: "Chocolate on the coffee table", text: () => "Someone has left an open bar of chocolate within reach.", opts: [
    { label: "Move it out of reach now", good: true, run: () => {}, res: "Hazard removed. Chocolate is toxic to dogs." },
    { label: "Leave it, it is only a little", good: false, run: (t) => { cost("Emergency vet call after eating chocolate", t.insured ? 90 : 280); }, res: "The puppy ate it. The right response is to call your vet straight away, which is what just happened." }] },
  { id: "night1", day: 2, hour: 3, title: "3am: the puppy is crying", text: () => "It is the first night. The puppy has woken up and is whining.", opts: nightOpts() },
  { id: "vet", day: 2, hour: 11, title: "First vet visit", text: () => "Health check and vaccination are due. Ask your vet about the vaccine schedule, parasite control and neutering for this breed.", opts: [
    { label: "Go to the appointment (£75)", good: true, run: () => { cost("Vet check and vaccination", 75); }, res: "Done. The vet has the puppy on record, which matters when something goes wrong." }] },
  { id: "child", day: 2, hour: 17, title: "A child wants a hug", text: () => "A visiting child goes to hug the puppy while it is eating.", opts: [
    { label: "Step in and move the child away", good: true, run: () => {}, res: "Right call. Dogs need space when eating, and young children should never be left alone with any dog." },
    { label: "Let them, the puppy must get used to it", good: false, run: () => {}, res: "This is how bites happen. In one English study about 80% of child bite injuries came from a dog the child knew." }] },
  { id: "night2", day: 3, hour: 3, title: "3am again", text: () => "The puppy is awake and whining.", opts: nightOpts() },
  { id: "groom", day: 3, hour: 10, cond: () => breed().groom >= 4, title: "The coat is starting to mat", text: () => "This coat needs a professional groomer every six to eight weeks.", opts: [
    { label: "Book the groomer (£45)", good: true, run: () => { cost("Groomer", 45); }, res: "Booked. This cost repeats for the dog’s whole life." },
    { label: "Skip it this time", good: false, run: () => {}, res: "Matted coats pull on the skin and hurt. Grooming is not optional for this coat." }] },
  { id: "cable", day: 3, hour: 10, cond: () => breed().groom < 4, title: "Caught chewing a cable", text: () => "The puppy has found a phone charger cable.", opts: [
    { label: "Swap it for a chew toy and tidy the cables", good: true, run: () => {}, res: "Swap, then remove the temptation. That teaches what is allowed." },
    { label: "Tell the puppy off loudly", good: false, run: () => {}, res: "Telling off teaches fear, not what to chew instead. Swap and tidy." }] },
  { id: "stomach", day: 3, hour: 16, title: "Upset stomach", text: () => "The puppy has been sick twice. The vet wants to see it today.", opts: [
    { label: "Go to the vet", good: true, run: (t) => { cost("Vet visit for upset stomach", t.insured ? 90 : 220); }, res: "" }] }
];
export function nightOpts() {
  return [
    { label: "Take them out calmly for the toilet, then back to bed", good: true, run: (t) => { t.m.toilet = 100; t.st.nightOk++; }, res: "Calm and boring is the aim. Most puppies cannot last the night at first." },
    { label: "Ignore the crying", good: false, run: (t) => { t.st.nightBad++; accident("in the crate overnight"); }, res: "The puppy needed the toilet and had no choice." },
    { label: "Get up and play", good: false, run: (t) => { t.st.nightBad++; t.m.rest = Math.max(0, t.m.rest - 20); t.m.toilet = Math.max(5, t.m.toilet - 10); }, res: "Play teaches the puppy that waking you is fun. Expect more wakings." }
  ];
}
export function chooseEvent(i) {
  const t = S.trial, ev = EVENTS.find((e) => e.id === t.pending), o = ev.opts[i];
  o.run(t); credit(ev.id.startsWith("night") ? "nights" : "calls");
  if (o.good === true) { addXp(15); if (["choc", "child", "cable"].includes(ev.id)) t.st.hazOk++; }
  if (o.good === false && ["choc", "child", "cable"].includes(ev.id)) t.st.hazBad++;
  let res = o.res;
  if (ev.id === "stomach") res = t.insured ? "You paid the £90 excess. Without insurance the bill would have been £220." : "You paid the full £220. With insurance it would have been the £90 excess.";
  t.result = { good: o.good, text: res };
  if (o.good != null) fx(o.good ? "good" : "bad");
  save(); render();
}
registerClick((d) => d.ev != null, (d, b, e) => {
  return chooseEvent(+d.ev);
}, 200);
registerAction("evdone", (d, b, e) => {
  const t = S.trial;
  t.pending = null; t.result = null; livePop(); return RENDER;
});
