/* The skills evidence the simulation can earn, by skill (spec 9.2; what each id means: evidence.js). On its own, with no
   imports, so the app can register the evidence and its badges on the skills board before the first screen
   (features/simui/skills.js) without fetching the engine, which loads after it (features/simui/load.js). */
export const EVIDENCE = {
  toilet: ["toilet-outdoor", "toilet-kind"],
  feeding: ["food-gradual", "meals-on-time"],
  sleep: ["first-night", "sleep-need"],
  play: ["lure-faded", "mouth-redirect"],
  health: ["puppy-proof", "health-cards", "phone-vet"]
};
