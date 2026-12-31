/* Life events in the puppy simulation (lifeEvents flag; docs/life-events.md, notes: docs/code-notes.md). */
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
