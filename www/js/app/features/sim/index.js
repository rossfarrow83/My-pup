/* The puppy simulation engine (spec docs/simulation-spec.md, docs/SIMULATION-ENGINE.md).
   Pure ES modules: no DOM, no timers, no Math.random. The UI imports from here only. */
export { createSim, deserialize, migrateSimState, replay, replayFrom, Sim, simDefaultData, useSimData } from "./engine.js";
export { L, englishWords, fillWords } from "./words.js";
export { loadSimData, prepareData, DATA_FILES, SIM_TEXT_FILES, SIM_TEXT_KEYS, localiseSimData, overlaySimText } from "./data.js";
export { SIM_DATA } from "./defaults.generated.js";
export { ACTIONS, availableActions } from "./actions.js";
export { observe, guidance, carerPolicy, planPolicy, neglectPolicy, runPolicy, finishDay, DEFAULT_PLAN, keyDays, timeSkip, startQuickTrial, nextKeyDay, enterKeyDay, recordShape, minutesToDayStart, momentsForDay, momentsBetween, forecastNightWakings, liveCatchUp, snapshotLearning } from "./schedule.js";
export { scoreTrial, carerBaseline, runQuickTrial, learningSnapshot, decisionsPart, playedDays, band } from "./scoring.js";
export { simEvidence, EVIDENCE } from "./evidence.js";
export { readyForTheWorld } from "./learning.js";
export { sceneSummary, accidentEvents, decisionEvents, vetCallEvents, sessionStart } from "./telemetry.js";
export { hhmm, ageDays, ageWeeks, dayIndex, minuteOfDay } from "./state.js";
export { scenarioDefs, startScenario, runScenario, scenarioFinished, scenarioCarer, scenarioMeasures, scenarioReport, carryShown, worstOption, asGoodAs } from "./scenarios.js";
