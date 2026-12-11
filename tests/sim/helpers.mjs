/* Shared helpers for the simulation tests (node --test, no dependencies). */
import { createSim, deserialize, replay } from "../../www/js/app/features/sim/engine.js";
import { runPolicy, carerPolicy, planPolicy, neglectPolicy, observe } from "../../www/js/app/features/sim/schedule.js";

export { createSim, deserialize, replay, runPolicy, carerPolicy, planPolicy, neglectPolicy, observe };

/* Property tests run over this many seeds (spec 11.3: 200). SIM_SEEDS=20 for a quick local run. */
export const SEEDS = Number(process.env.SIM_SEEDS || 200);
export const seeds = (n = SEEDS, from = 1) => Array.from({ length: n }, (_, i) => from + i);

export const mean = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
export const share = (xs, f) => xs.filter(f).length / (xs.length || 1);

/* Runs a policy for some days from a fresh puppy. */
export function run(opts, policy, days, hooks) {
  const sim = createSim(opts);
  runPolicy(sim, policy, Math.round(days * 1440), hooks);
  return sim;
}

/* A policy wrapper: on an indoor accident do X (scold, or nothing), otherwise follow the base policy. */
export function onAccident(base, actions) {
  return { id: base.id + "+accident", decide: base.decide, tick(sim, o) { return o.justHadAccident ? actions.slice() : base.tick(sim, o); } };
}

/* Wraps a policy and adds extra actions at given minutes of the day. */
export function withExtra(base, extra) {
  return { id: base.id + "+extra", decide: base.decide, tick(sim, o) { const e = extra(sim, o) || []; return e.concat(base.tick(sim, o)); } };
}

/* Collects every view's pose, behaviour and signals over a run (for the kindness checks). */
export function report(name, obj) { console.log("# " + name + " " + JSON.stringify(obj)); }
