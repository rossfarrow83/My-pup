/* Three more life events (lifeEvents2 flag, with lifeEvents; docs/life-events.md): moving house, a toddler visiting and a
   first trip in the car, in the same format and on the same engine as the first five (load.js, pack.js).

   main.js loads this small module only with both flags on, after the first screen (later(..., { after: true })): the
   simulation applies its scenario packs only once those modules have run (simui/load.js loadSim waits for laterLoaded).
   It does nothing unless the simulation will be used (simui/load.js SIM_WANTED). Then it registers a second pack after
   the first (SIM_PACKS): pack2.js and its data are fetched with the simulation, the wording in the current language
   (content/<locale>/lifeevents/scenarios2.json) with them. The three join the "lifeEvents" pool the first pack defines (one
   life event at most on a later key day, picked by the seed from all eight), the set-up screen's list, the practice room
   and the day's debrief (ui.js). With the flag off none of this is fetched and the simulation is exactly as before. */
import { varyText } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { preloadModule } from "../../core/lazy.js";
import { SIM_PACK_FILES, SIM_PACKS, SIM_WANTED } from "../simui/load.js";

export const LIFE2_WANTED = SIM_WANTED && flag("lifeEvents") === true && flag("lifeEvents2") === true;

if (LIFE2_WANTED) {
  const files = ["./features/lifeevents/pack2.js", "./features/lifeevents/data2.generated.js"];
  SIM_PACK_FILES.push(...files);
  /* This module runs after the first screen, and the simulation may have started fetching its files already (loadSim
     preloads SIM_PACK_FILES once): fetch these now too, so the pack adds no wait of its own. */
  files.forEach(preloadModule);
  SIM_PACKS.push(async (raw, locale) => {
    const [pack, pack2, ui] = await Promise.all([import("./pack.js"), import("./pack2.js"), import("./ui.js")]);
    /* Only on top of the first five (their pool): without them these would never be picked, so nothing is added. */
    if (!pack2.hasLifePool(raw)) return raw;
    let text = null;
    if (locale && locale !== "en" && !window.TR_CONTENT) {
      text = await fetch(`content/${locale}/lifeevents/scenarios2.json`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (text) text = varyText("lifeevents/scenarios2", text);
    }
    pack.addLifeIds(pack2.LIFE2_IDS, pack2.LIFE2_CARDS);
    ui.lifeEventsReady();
    if (window.TR) window.TR.lifeEvents2Ready = true;
    return pack2.withMoreLifeEvents(raw, text);
  });
}
