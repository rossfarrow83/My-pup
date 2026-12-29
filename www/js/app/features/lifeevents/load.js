/* Life events in the puppy simulation (lifeEvents flag, on as shipped since December 2026; docs/life-events.md): real-life disruptions a new owner
   meets (a morning at work, a family party, a thunderstorm at night, something it should not have eaten, a weekend away),
   built as life scenarios on the simulation's own cards, director and scoring.

   main.js loads this small module only with the flag on (later(...)). It does nothing unless the simulation will be used
   (simui/load.js SIM_WANTED: sim2 on, a puppy, not the rescue course). Then it asks for its wording file and registers a
   scenario pack (simui/load.js SIM_PACKS), which the simulation applies as it loads: the pack's data and the screens'
   part (pack.js, ui.js) are fetched only then, after the first screen, with the simulation. With the flag off none of
   this is fetched, the simulation's data is the bundled one and every seed plays exactly as before. */
import { addStrings, varyText } from "../../core/content.js";
import { SIM_PACK_FILES, SIM_PACKS, SIM_WANTED } from "../simui/load.js";

export const LIFE_WANTED = SIM_WANTED;

if (LIFE_WANTED) {
  addStrings("lifeevents");
  SIM_PACK_FILES.push("./features/lifeevents/pack.js", "./features/lifeevents/data.generated.js", "./features/lifeevents/ui.js");
  SIM_PACKS.push(async (raw, locale) => {
    const [pack, ui] = await Promise.all([import("./pack.js"), import("./ui.js")]);
    /* The wording in the current language (content/<locale>/lifeevents/); English if it cannot be fetched. */
    let text = null;
    if (locale && locale !== "en" && !window.TR_CONTENT) {
      text = await fetch(`content/${locale}/lifeevents/scenarios.json`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (text) text = varyText("lifeevents/scenarios", text);
    }
    ui.lifeEventsReady();
    return pack.withLifeEvents(raw, text);
  });
}
