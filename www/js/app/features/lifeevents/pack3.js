/* Two more life events as a scenario pack for the puppy simulation (lifeEvents3 flag, with lifeEvents; docs/life-events.md):
   a holiday and a new baby arriving. Pure: no DOM. The same shape and rules as pack.js and pack2.js: the English is bundled
   (data3.generated.js, from content/en/lifeevents/scenarios3.json) and a translation
   (content/<locale>/lifeevents/scenarios3.json) holds only the text fields, laid over it, so it can never change how the
   puppy behaves. Their first cards are candidates in the "lifeEvents" pool, which the first pack defines: without it
   (lifeEvents off) nothing is added, so they never come up as ordinary milestones. They need only the first pack, not the
   second (lifeEvents2): with both, they are laid on after the second. */
import { addScenarioPack, overlaySimText } from "../sim/data.js";
import { LIFE_EVENTS_3 } from "./data3.generated.js";

/* Their ids, in the order the set-up screen lists them (after the others). */
export const LIFE3_IDS = LIFE_EVENTS_3.items.map((x) => x.id);
/* Their cards (every beat). */
export const LIFE3_CARDS = new Set(LIFE_EVENTS_3.items.flatMap((x) => x.beats.map((b) => b.id)));

/* The pack in a language: the English with a translation's text laid over it (none: English). */
export const life3Pack = (text) => (text ? overlaySimText(LIFE_EVENTS_3, text, "") : LIFE_EVENTS_3);

/* true when raw (the simulation's raw data) has the life events' pool, that is, the first pack is laid on. (Its own copy of
   pack2.js hasLifePool, so that nothing of the second pack is fetched when only this one is on.) */
export const hasLifePool = (raw) => !!(raw && raw.scenarios && (raw.scenarios.pools || []).some((p) => p.id === "lifeEvents"));

/* raw with the two added: a new object; raw is not changed. raw without the first pack is returned as it is. */
export const withLifeEvents3 = (raw, text) => (hasLifePool(raw) ? addScenarioPack(raw, life3Pack(text)) : raw);

export { LIFE_EVENTS_3 };
