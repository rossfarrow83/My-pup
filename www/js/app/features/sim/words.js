/* Wording for the engine's own lines (change lines, ledger labels, "What is it doing?"). The engine never
   holds English text: it returns L("sim.line.x", vars) descriptors and turns them into text with the words
   function it was given (the app passes core/i18n t(), so wording comes from content/<locale>/strings-sim.json).
   Without one, it uses the bundled English copy of strings-sim.json (defaults.generated.js), so Node tests
   and the playground read the same sentences. */
import { SIM_STRINGS } from "./defaults.generated.js";

/* A line descriptor. The key is looked up when the line is shown. */
export const L = (key, vars) => ({ key, vars: vars || {} });

export function fillWords(text, vars) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? vars[k] : m));
}

/* The default words function: the bundled English. */
export function englishWords(key, vars) {
  const text = SIM_STRINGS[key];
  return text == null ? key : fillWords(text, vars);
}
