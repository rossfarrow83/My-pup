/* The life events as a scenario pack for the puppy simulation (lifeEvents flag, docs/life-events.md). Pure: no DOM.
   The English is bundled (data.generated.js, from content/en/lifeevents/scenarios.json); a translation
   (content/<locale>/lifeevents/scenarios.json) holds only the text fields and is laid over it the way the simulation's own
   translations are (sim/data.js overlaySimText), so a translation can never change how the puppy behaves. */
import { addScenarioPack, overlaySimText } from "../sim/data.js";
import { LIFE_EVENTS } from "./data.generated.js";

/* The five life events' ids, in the order the setup screen lists them (and any added with addLifeIds after them). */
export const LIFE_IDS = LIFE_EVENTS.items.map((x) => x.id);
/* Their cards (every beat), for the day's debrief. */
export const LIFE_CARDS = new Set(LIFE_EVENTS.items.flatMap((x) => x.beats.map((b) => b.id)));
/* More life events laid on after these (lifeEvents2 flag, more.js and pack2.js): their ids and cards join the lists, after
   the five, so the set-up screen, the practice report and the day's debrief (ui.js) show them too. */
export function addLifeIds(ids, cards) {
  for (const id of ids) if (!LIFE_IDS.includes(id)) LIFE_IDS.push(id);
  for (const c of cards || []) LIFE_CARDS.add(c);
}

/* The pack in a language: the English with a translation's text laid over it (none: English). */
export const lifePack = (text) => (text ? overlaySimText(LIFE_EVENTS, text, "") : LIFE_EVENTS);

/* raw (the simulation's raw data, translated or not) with the life events added: a new object; raw is not changed. */
export const withLifeEvents = (raw, text) => addScenarioPack(raw, lifePack(text));

export { LIFE_EVENTS };
