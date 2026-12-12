/* Play settings (spec 8.7, 9.4): one sheet, reachable from the trial (the gear button, which pauses) and from Me.
   Accessibility settings never reach scoring.js and are never shown on the certificate. Difficulty applies to the
   next trial, because the careful carer plays the same world the trial started in. */
import { t } from "../../core/i18n.js";
import { paceHtml } from "../../core/pace.js";
import { soundCue, soundHtml } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { esc, meHead, meSubHead } from "../../core/ui.js";
import { tel } from "./feedback.js";
import { UI, persist, simS } from "./store.js";

const CHOICES = {
  difficulty: ["gentle", "realistic"],
  indicators: ["auto", "full", "hints", "off"],
  hints: ["off", "some", "lots"],
  motion: ["system", "on", "off"],
  /* Letter keys (WCAG 2.1.4 Character key shortcuts): single keys, only with Alt+Shift, or off. Wording in strings-a11y.json. */
  keys: ["single", "modifier", "off"]
};
const TOGGLES = ["timingAssist", "describe", "captions", "haptics", "leftHanded", "oneHanded", "autoPause", "simple"];

export function settingsHtml(where) {
  const st = simS(), s = st.settings;
  const seg = (key, val, list) => `<div class="seg" role="group" aria-labelledby="set-${key}-${where}">${list.map((v) => `<button class="btn opt ${val === v ? "sel" : ""}" data-sim-set="${key}:${v}" aria-pressed="${val === v}">${esc(t("sim.ui.set." + key + "." + v))}</button>`).join("")}</div>`;
  const tog = (key) => `<button class="btn opt ${s[key] ? "sel" : ""}" role="switch" aria-checked="${!!s[key]}" data-sim-set="${key}:${s[key] ? "off" : "on"}">${esc(t("sim.ui.set." + key))}<span class="why">${esc(t("sim.ui.set." + key + "_note"))}</span></button>`;
  const U = UI().holdMs;
  const running = st.save && st.phase !== "result";
  /* On Me the headings follow Me's (core/ui.js meHead); in the game's own sheet they stay h3 and h4. */
  const me = where === "me", h4 = (html, id) => (me ? meSubHead(html, "", id ? `id="${id}"` : "") : `<h4${id ? ` id="${id}"` : ""}>${html}</h4>`);
  return `<div class="card sim-settings" id="sim-settings-${where}">${me ? meHead(t("sim.ui.play_settings")) : `<h3>${t("sim.ui.play_settings")}</h3>`}
    ${h4(t("sim.ui.set.difficulty"), `set-difficulty-${where}`)}${seg("difficulty", st.nextDifficulty || st.difficulty || "realistic", CHOICES.difficulty)}${running ? `<p class="small">${t("sim.ui.set.difficulty_next")}</p>` : ""}
    ${h4(t("sim.ui.set.indicators"), `set-indicators-${where}`)}${seg("indicators", s.indicators, CHOICES.indicators)}
    ${h4(t("sim.ui.set.hints"), `set-hints-${where}`)}${seg("hints", s.hints, CHOICES.hints)}
    ${h4(t("sim.ui.set.speed"))}${paceHtml("")}
    ${h4(t("sim.ui.set.motion"), `set-motion-${where}`)}${seg("motion", s.motion, CHOICES.motion)}
    <label for="sim-hold-${where}">${t("sim.ui.set.hold", { ms: s.holdMs })}</label><input type="range" class="sim-hold" id="sim-hold-${where}" min="${U.min}" max="${U.max}" step="100" value="${s.holdMs}">
    ${h4(t("sim.ui.set.keys"), `set-keys-${where}`)}${seg("keys", s.keys, CHOICES.keys)}<p class="small">${t("sim.ui.set.keys_note")}</p>
    <div class="stack">${TOGGLES.filter((k) => !soundCue("owns", k)).map(tog).join("")}</div>${soundHtml("sim-" + where)}
    <p class="small">${t("sim.ui.set.never_scored")}</p></div>`;
}

export function applySetting(spec) {
  const st = simS(), [key, val] = spec.split(":");
  if (key === "difficulty") { if (st.save && st.phase !== "result") st.nextDifficulty = val; else { st.difficulty = val; st.nextDifficulty = null; } }
  else if (CHOICES[key]) st.settings[key] = val;
  else if (TOGGLES.includes(key)) st.settings[key] = val === "on";
  tel("sim_setting", { name: key, value: val });
  persist(true);
}
export function setHold(ms) {
  const st = simS(), U = UI().holdMs;
  st.settings.holdMs = Math.max(U.min, Math.min(U.max, Math.round(+ms / 100) * 100));
  persist(true);
}
export const settingsShown = () => !!(S.sim && S.sim.showSettings);
