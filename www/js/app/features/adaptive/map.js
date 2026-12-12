/* Which lesson card explains each thing that is not a content item with its own card field (adaptive flag;
   docs/adaptive-learning.md). Questions, game items, hazards, reading clips and kitten game steps carry their card in
   the content itself (card and level fields). These are the rest: the simulation's lesson tags (content/en/sim/
   events.json uses them on every decision option and emergent event, and features/simui/debrief.js on the end-of-day
   lines), its coaching steps (features/simui/hints.js) and the Yes! timing game. Draft, for review with the content.

   card: the deck card id (features/learn/cards.js: l<n>-c<k> for an idea card, l<n>-eyes for "Through your puppy's
   eyes"). skill: the skill board skill the evidence counts towards. level: 1 to 3. tests/adaptive.test.mjs fails if a tag
   used in the simulation's content, or a coaching step, is missing here. Puppy course only: the simulation is not
   used for kittens. */
export const SIM_TAGS = Object.freeze({
  "L2-first-days": { card: "l5-c1", skill: "sleep", level: 1 },
  "L3-hazards": { card: "l11-c2", skill: "health", level: 2 },
  "L3-puppy-proofing": { card: "l5-c1", skill: "health", level: 1 },
  "L4-sleep": { card: "l5-c2", skill: "sleep", level: 1 },
  "L5-toilet": { card: "l5-c3", skill: "toilet", level: 1 },
  "L6-feeding": { card: "l6-c4", skill: "feeding", level: 1 },
  "L7-health": { card: "l11-c3", skill: "health", level: 2 },
  "L7-vaccines": { card: "l7-c2", skill: "health", level: 2 },
  "L8-greeting": { card: "l8-c3", skill: "play", level: 2 },
  "L8-rewards": { card: "l8-c3", skill: "play", level: 1 },
  "L8-socialisation": { card: "l8-c1", skill: "play", level: 2 },
  "L9-chewing": { card: "l10-eyes", skill: "play", level: 1 },
  "L9-children": { card: "l9-c3", skill: "health", level: 2 },
  "L9-mouthing": { card: "l9-eyes", skill: "play", level: 2 },
  "L9-reading": { card: "l9-c2", skill: "health", level: 2 },
  "L10-exercise": { card: "l10-c1", skill: "play", level: 2 },
  "L10-brains": { card: "l10-c2", skill: "play", level: 1 },
  "L10-travel": { card: "l10-c4", skill: "health", level: 2 },
  "L11-alone": { card: "l5-c4", skill: "sleep", level: 2 }
});

/* The simulation's coaching steps (hints.js COACH ids): the lesson tag that explains each. */
export const COACH_TAGS = Object.freeze({
  carry: "L5-toilet", feed: "L6-feeding", afterMeal: "L5-toilet", nap: "L9-mouthing", stroke: "L9-reading",
  swap: "L9-chewing", sit: "L8-rewards", alone: "L11-alone", vet: "L7-health"
});

/* Games without a content file of their own. */
export const GAME_CARDS = Object.freeze({
  sit: { card: "l8-c3", skill: "play", level: 2 }
});

/* A card id's lesson number, or 0. */
export const lessonOfCard = (card) => { const m = /^l(\d+)-(c\d+|eyes)$/.exec(card || ""); return m ? +m[1] : 0; };

/* The seasonal quick checks (seasons flag, features/seasons/; content/en/seasons.json): the card and level of each question
   in each course, the same as its card and level fields in seasons.json (tests/adaptive.test.mjs checks they match and
   that each card exists). Evidence comes in as noteLearning("season:<question id>"). */
export const SEASON_TAGS = Object.freeze({
  "fw-q1": { dog: { card: "l8-c1", level: 1 }, cat: { card: "l9-c2", level: 1 } },
  "fw-q2": { dog: { card: "l9-c2", level: 2 }, cat: { card: "l9-c4", level: 1 } },
  "fw-q3": { dog: { card: "l10-c1", level: 2 } },
  "fw-q3k": { cat: { card: "l10-c1", level: 1 } },
  "xm-q1": { dog: { card: "l6-c1", level: 1 } },
  "xm-q1k": { cat: { card: "l4-c4", level: 1 } },
  "xm-q2": { dog: { card: "l6-c2", level: 1 }, cat: { card: "l6-c4", level: 1 } },
  "xm-q3": { dog: { card: "l9-c3", level: 2 }, cat: { card: "l5-c1", level: 1 } },
  "su-q1": { dog: { card: "l10-c1", level: 1 } },
  "su-q1k": { cat: { card: "l6-c3", level: 1 } },
  "su-q2": { dog: { card: "l10-c4", level: 1 } },
  "su-q2k": { cat: { card: "l4-c4", level: 2 } },
  "su-q3": { dog: { card: "l11-c2", level: 2 }, cat: { card: "l11-c4", level: 2 } }
});
