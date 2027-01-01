/* Two more life events (lifeEvents3 flag, with lifeEvents; docs/life-events.md): a holiday and a new baby arriving, in the
   same format and on the same engine as the others (load.js, pack.js; more.js, pack2.js).

   main.js loads this small module only with lifeEvents and lifeEvents3 on, after the first screen (later(..., { after: true }),
   listed after lifeEvents2's more.js, so with both on this pack is always laid on after the second and the seeded pool
   keeps one order). It does nothing unless the simulation will be used (simui/load.js SIM_WANTED). Then it registers one
   more scenario pack (SIM_PACKS): pack3.js and its data are fetched with the simulation, the wording in the current
   language (content/<locale>/lifeevents/scenarios3.json) with them. The two join the "lifeEvents" pool (one life event at
   most on a later key day), the set-up screen's list, the practice room and the day's debrief (ui.js). With the flag off
   none of this is fetched and the simulation is exactly as before. */
import { varyText } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { preloadModule } from "../../core/lazy.js";
import { SIM_PACK_FILES, SIM_PACKS, SIM_WANTED } from "../simui/load.js";

export const LIFE3_WANTED = SIM_WANTED && flag("lifeEvents") === true && flag("lifeEvents3") === true;

if (LIFE3_WANTED) {
  const files = ["./features/lifeevents/pack3.js", "./features/lifeevents/data3.generated.js"];
  SIM_PACK_FILES.push(...files);
  /* As more.js: the simulation may have started fetching its files already, so fetch these now too. */
  files.forEach(preloadModule);
  SIM_PACKS.push(async (raw, locale) => {
    const [pack, pack3, ui] = await Promise.all([import("./pack.js"), import("./pack3.js"), import("./ui.js")]);
    /* Only on top of the first five (their pool): without them these would never be picked, so nothing is added. */
    if (!pack3.hasLifePool(raw)) return raw;
    let text = null;
    if (locale && locale !== "en" && !window.TR_CONTENT) {
      text = await fetch(`content/${locale}/lifeevents/scenarios3.json`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (text) text = varyText("lifeevents/scenarios3", text);
    }
    pack.addLifeIds(pack3.LIFE3_IDS, pack3.LIFE3_CARDS);
    ui.lifeEventsReady();
    if (window.TR) window.TR.lifeEvents3Ready = true;
    return pack3.withLifeEvents3(raw, text);
  });
}
