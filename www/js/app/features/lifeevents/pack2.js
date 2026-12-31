/* Three more life events as a scenario pack for the puppy simulation (lifeEvents2 flag, with lifeEvents; docs/life-events.md):
   moving house, a toddler visiting and a first trip in the car. Pure: no DOM. The same shape and rules as pack.js: the
   English is bundled (data2.generated.js, from content/en/lifeevents/scenarios2.json) and a translation
   (content/<locale>/lifeevents/scenarios2.json) holds only the text fields, laid over it, so it can never change how the
   puppy behaves. Their first cards are candidates in the "lifeEvents" pool, which the first pack defines: without it
   (lifeEvents off) nothing is added, so they never come up as ordinary milestones. */
import { addScenarioPack, overlaySimText } from "../sim/data.js";
import { LIFE_EVENTS_2 } from "./data2.generated.js";

/* Their ids, in the order the set-up screen lists them (after the first five). */
export const LIFE2_IDS = LIFE_EVENTS_2.items.map((x) => x.id);
/* Their cards (every beat). */
export const LIFE2_CARDS = new Set(LIFE_EVENTS_2.items.flatMap((x) => x.beats.map((b) => b.id)));

/* The pack in a language: the English with a translation's text laid over it (none: English). */
export const life2Pack = (text) => (text ? overlaySimText(LIFE_EVENTS_2, text, "") : LIFE_EVENTS_2);

/* true when raw (the simulation's raw data) has the life events' pool, that is, the first pack is laid on. */
export const hasLifePool = (raw) => !!(raw && raw.scenarios && (raw.scenarios.pools || []).some((p) => p.id === "lifeEvents"));

/* raw with the three added: a new object; raw is not changed. raw without the first pack is returned as it is. */
export const withMoreLifeEvents = (raw, text) => (hasLifePool(raw) ? addScenarioPack(raw, life2Pack(text)) : raw);

export { LIFE_EVENTS_2 };
