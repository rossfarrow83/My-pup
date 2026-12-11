/* Where you live: the 20 places, their rules and handover steps. */
import { RENDER, onChange, registerAction, registerClick } from "../core/registry.js";
import { render } from "../core/router.js";
import { S, save } from "../core/state.js";
import { $, esc } from "../core/ui.js";

/* Where you live. Rules come from the research notes: "checked" = found on an official or primary source; "to check" = secondary or not yet verified.
   Law questions are UK-based for now; non-UK users see that stated. Ids "eng" and "sco" are kept from earlier saved progress. */
export const JURIS = [
  { id: "eng", name: "England", region: "United Kingdom", uk: true, rules: [
    ["Puppies must be microchipped by eight weeks old.", 1],
    ["Cats must be microchipped by 20 weeks old, since 10 June 2024.", 1],
    ["Lucy’s Law, since 6 April 2020: no third-party sales of puppies or kittens under six months. Buy from the breeder or a rescue.", 1],
    ["In public, a dog must wear a collar and tag with the owner’s name and address, even if microchipped.", 1],
    ["Since 18 March 2026, the fine for a dog attacking or worrying livestock is unlimited (England and Wales).", 1],
    ["Since 1 May 2026, tenants can ask in writing to keep a pet, and a landlord cannot unreasonably refuse.", 1],
    ["XL Bully dogs are a banned type and need an exemption certificate.", 1]] },
  { id: "sco", name: "Scotland", region: "United Kingdom", uk: true, rules: [
    ["Since 18 March 2026, buyer and seller both sign a certificate under the code of practice for new owners whenever a dog changes hands.", 1],
    ["The code asks buyers to visit at least once with questions ready, and to see the dog where it lives.", 0],
    ["A puppy should not leave its mother before eight weeks old.", 1],
    ["XL Bully dogs: new exemptions only by court order; muzzle and lead in public.", 1]],
    steps: [["visit", "I have visited the seller at least once, with my questions ready"], ["home", "I saw the dog where it lives, and a puppy with its mother"], ["age", "The seller confirmed the puppy is at least eight weeks old and microchipped"], ["code", "I have read the code of practice for new owners"], ["sign", "The seller and I have both signed the certificate"]],
    stepsNote: "Since 18 March 2026, buyer and seller both sign a certificate under the code of practice for new owners. Placeholder checklist built from summaries of the code; the official wording has not been checked." },
  { id: "wal", name: "Wales", region: "United Kingdom", uk: true, rules: [
    ["Lucy’s Law, since 10 September 2021: no third-party sales of puppies or kittens. Buy from the breeder, with the mother present, or from a rescue.", 1],
    ["Dogs must be microchipped. Cat microchipping is not compulsory in Wales yet.", 1],
    ["The Welsh code of practice for the welfare of dogs has applied since 12 November 2018.", 1],
    ["Electric shock collars have been banned since 2010.", 1],
    ["Since 18 March 2026, the fine for a dog attacking or worrying livestock is unlimited (England and Wales).", 1]] },
  { id: "ni", name: "Northern Ireland", region: "United Kingdom", uk: true, rules: [
    ["Every dog needs a dog licence from the council, £12.50 a year. The council only issues one once the dog is microchipped.", 1],
    ["Lucy’s Law is not in force yet, so third-party sellers can still sell puppies. Ask where the puppy was bred and see it with its mother.", 1],
    ["XL Bully dogs need an exemption certificate and a dog licence.", 1],
    ["A 2026 consultation proposed banning some aversive training devices and raising the licence fee. The outcome has not been published.", 1]],
    steps: [["licence", "I know how to get a dog licence from my council, and the puppy is microchipped"]],
    stepsNote: "Placeholder checklist from desk research; the official wording has not been checked." },
  { id: "ie", name: "Republic of Ireland", region: "Europe", uk: false, rules: [
    ["Every dog owner needs a dog licence: €20 a year or €140 for the dog’s lifetime (fees as of 2022).", 1],
    ["Dogs must be microchipped.", 1],
    ["Since 1 February 2025, you need a certificate of exemption to own an XL Bully dog.", 1],
    ["There is no course or test for new owners. The Animal Welfare Strategy 2026–2030 makes responsible pet ownership a priority.", 0]],
    steps: [["licence", "I know how to get a dog licence"]],
    stepsNote: "Placeholder checklist from desk research; the official wording has not been checked." },
  { id: "fr", name: "France", region: "Europe", uk: false, rules: [
    ["Since 1 October 2022, anyone getting a dog or cat, bought or free, signs a certificate of commitment and knowledge first.", 1],
    ["The animal can be handed over no sooner than 7 days after you sign.", 0],
    ["The certificate is issued by a trained professional or a vet, and can be issued online.", 1]],
    steps: [["cert", "I have signed the certificate of commitment and knowledge"], ["wait", "At least 7 days have passed since I signed it"]],
    stepsNote: "Placeholder checklist from desk research; the official wording has not been checked." },
  { id: "nl", name: "Netherlands", region: "Europe", uk: false, rules: [
    ["There is no required course for dog owners yet.", 0],
    ["The government plans a free-choice online theory course for people getting a dog, expected in 2027.", 0],
    ["It also plans a required practical course for owners of dogs with a higher bite risk. Which dogs is still being decided.", 0]] },
  { id: "es", name: "Spain", region: "Europe", uk: false, rules: [
    ["The 2023 animal welfare law says dog keepers will need a free course certificate, from an official government online platform.", 1],
    ["It does not apply yet: the rules putting it into effect have not been approved, and the platform is not live.", 0],
    ["The official course will be free, so be wary of paid courses claiming to give the certificate.", 0]] },
  { id: "at", name: "Austria", region: "Europe", uk: false, rules: [
    ["Before getting a dog, you complete four hours of theory teaching.", 1],
    ["Within 12 months, you complete two hours of practical training with the dog.", 1]],
    steps: [["theory", "I have completed the four-hour theory course"]], stepsNote: "Placeholder step. Wording not checked." },
  { id: "de-ni", name: "Lower Saxony", region: "Germany", uk: false, rules: [
    ["Every dog owner must prove their knowledge in a competence test.", 0],
    ["Dog owners must also hold dog liability insurance.", 0]],
    steps: [["test", "I have booked the theory test with a recognised examiner"], ["ins", "I have arranged dog liability insurance"]],
    stepsNote: "Placeholder steps. The exact requirements and wording have not been checked." },
  { id: "de-hb", name: "Bremen", region: "Germany", uk: false, rules: [
    ["Since 1 July 2026, you must pass a theory test before getting a dog.", 1]],
    steps: [["test", "I have passed the theory test before getting the dog"]],
    stepsNote: "Placeholder step. The exact requirements and wording have not been checked." },
  { id: "de-be", name: "Berlin", region: "Germany", uk: false, rules: [
    ["A voluntary theory test lets your dog off the city’s general lead rule. The question bank is published.", 1]] },
  { id: "de-nw", name: "North Rhine-Westphalia", region: "Germany", uk: false, rules: [
    ["Owners of large dogs (at least 40 cm tall or 20 kg) and listed breeds must prove their competence.", 0],
    ["A duty for all dog owners is being debated, not yet law.", 0]] },
  { id: "ch-zh", name: "Canton Zurich", region: "Switzerland", uk: false, rules: [
    ["Since 1 June 2025, anyone keeping a dog for three months or more must attend training.", 1],
    ["People who have not kept a dog in the last ten years must also take a theory course.", 1],
    ["Only providers licensed by the cantonal veterinary office may run the courses.", 1]] },
  { id: "ch-fr", name: "Canton Fribourg", region: "Switzerland", uk: false, rules: [
    ["New dog keepers take a theory course of at least 5 hours before getting the dog, then a practical assessment with it.", 1],
    ["You are exempt if you have kept a dog in the past 10 years.", 1]],
    steps: [["theory", "I have completed the theory course of at least 5 hours"]],
    stepsNote: "Placeholder checklist from desk research; the official wording has not been checked." },
  { id: "ch-ne", name: "Canton Neuchâtel", region: "Switzerland", uk: false, rules: [
    ["New owners aged 18 and over take 2 hours of theory and 6 hours of practice, with a written check at the end.", 1],
    ["Instructors need authorisation from the canton.", 1]] },
  { id: "ch-bs", name: "Canton Basel-Stadt", region: "Switzerland", uk: false, rules: [
    ["Since 1 April 2025, first-time dog keepers attend a practical basic course of about 8 lessons.", 1]] },
  { id: "us", name: "United States", region: "North America", uk: false, rules: [
    ["Dog law is mostly set by states and cities, so it varies a lot.", 1],
    ["Rabies vaccination is required in most states.", 1],
    ["Most cities require a dog licence, usually linked to rabies vaccination.", 1]] },
  { id: "nz", name: "New Zealand", region: "Oceania", uk: false, rules: [
    ["Dogs must be registered with the local council.", 1],
    ["Many councils discount registration for approved responsible owners. Auckland’s free test has 20 questions with a pass mark of 18, after 12 months as a registered owner.", 1]] },
  { id: "other", name: "Somewhere else", region: "Other", uk: false, rules: [
    ["The rules where you live are not mapped yet. The lessons still apply; check your local council or government for licensing, microchipping and buying rules.", 0]] }
];
export const GEN_STEPS = [["see", "I saw the puppy with its mother, where it was bred"], ["age", "The puppy is at least eight weeks old and microchipped"], ["pay", "I did not pay anything before seeing the puppy"], ["papers", "I have the vet record and the microchip paperwork"], ["vet", "I have registered with a vet"]];
export const jur = () => JURIS.find((j) => j.id === S.nation) || JURIS[0];
export function placeHtml() {
  const J = jur();
  return `<div class="card"><label for="juris"><h3>Where do you live?</h3></label><select id="juris" class="sel">${[...new Set(JURIS.map((j) => j.region))].map((r) => `<optgroup label="${esc(r)}">${JURIS.filter((j) => j.region === r).map((j) => `<option value="${j.id}" ${j.id === S.nation ? "selected" : ""}>${esc(j.name)}</option>`).join("")}</optgroup>`).join("")}</select>
    <p class="small">The rules for ${esc(J.name)} are below and on the Learn tab${J.steps ? ", and its handover steps are on your record" : ""}. ${J.uk ? "" : "Law questions in the test are UK-based for now."}</p>
    ${S.road.place ? "" : `<button class="btn" data-act="place">This is where I live</button>`}
    <ul class="rules">${J.rules.map(([t, ok]) => `<li><span class="chip ${ok ? "good" : ""}">${ok ? "Checked" : "To check"}</span> ${esc(t)}</li>`).join("")}</ul></div>`;
}
registerClick((d) => d.nation, (d, b, e) => {
  if (S.nation !== d.nation) { S.nation = d.nation; if (S.test.mc.status === "run") S.test.mc.status = "idle"; S.prac.cur = null; } save(); return render();
}, 230);
registerAction("place", (d, b, e) => {
  S.road.place = true; return RENDER;
});
onChange("#juris", (tg) => {
  S.nation = tg.value; S.road.place = true; if (S.test.mc.status === "run") S.test.mc.status = "idle"; S.prac.cur = null;
  save(); render(); const el = $("#juris"); if (el) el.focus();
});
