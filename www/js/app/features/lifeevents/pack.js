/* The life events as a scenario pack for the puppy simulation (lifeEvents flag, docs/life-events.md). Pure: no DOM.
   The English is bundled (data.generated.js, from content/en/lifeevents/scenarios.json); a translation
   (content/<locale>/lifeevents/scenarios.json) holds only the text fields and is laid over it the way the simulation's own
   translations are (sim/data.js overlaySimText), so a translation can never change how the puppy behaves. */
import { addScenarioPack, overlaySimText } from "../sim/data.js";
import { LIFE_EVENTS } from "./data.generated.js";

/* The five life events' ids, in the order the setup screen lists them. */
export const LIFE_IDS = LIFE_EVENTS.items.map((x) => x.id);
/* Their cards (every beat), for the day's debrief. */
export const LIFE_CARDS = new Set(LIFE_EVENTS.items.flatMap((x) => x.beats.map((b) => b.id)));

/* The pack in a language: the English with a translation's text laid over it (none: English). */
export const lifePack = (text) => (text ? overlaySimText(LIFE_EVENTS, text, "") : LIFE_EVENTS);

/* raw (the simulation's raw data, translated or not) with the life events added: a new object; raw is not changed. */
export const withLifeEvents = (raw, text) => addScenarioPack(raw, lifePack(text));

export { LIFE_EVENTS };
