/* Plays the realistic simulation's quick trial (sim2, the default trial) from its set-up screen to the result, the
   way a person would: each key day starts with a short session, any card that comes up is answered, then the day is
   finished on the plan; between key days the planner's skip runs. at(label) is called on each screen on the way (for
   layout, wording or screenshots). Used by the suites whose main flow goes through the trial (smoke, de, cy).
   Returns what the app keeps afterwards for the Road and the certificate. */
module.exports = async function playSimQuickTrial(p, at = async () => {}) {
  await p.waitForSelector('[data-sim="start"]');
  if (await p.locator('[data-sim-mode="quick"][aria-pressed="false"]').count()) await p.click('[data-sim-mode="quick"]');
  await at('sim set-up');
  await p.click('[data-sim="start"]'); await p.waitForSelector('#sim-session');
  await at('sim session');
  for (let day = 1; day <= 3; day++) {
    if (day > 1) { await p.click('[data-sim="startDay"]'); await p.waitForSelector('#sim-session'); }
    await p.click('[data-sim-session="0"]'); await p.waitForSelector('#sim-bar [data-sim-act]');
    if (day === 1) await at('sim key day');
    for (let i = 0; i < 4 && await p.locator('#sim-card').count(); i++) {
      if (i === 0 && day === 1) await at('sim card');
      if (!(await p.locator('[data-sim="choose"]').count())) await p.locator('#sim-card [data-sim-opt]').first().click();
      await p.click('[data-sim="choose"]'); await p.waitForTimeout(150);
    }
    await p.click('[data-sim="endDay"]');
    await p.waitForSelector(day < 3 ? '[data-sim="toPlanner"]' : '[data-sim="toResult"]', { timeout: 20000 });
    if (day === 1) await at('sim debrief');
    if (day < 3) {
      await p.click('[data-sim="toPlanner"]'); if (day === 1) await at('sim planner');
      await p.click('[data-sim="runSkip"]'); await p.waitForSelector('[data-sim="startDay"]', { timeout: 20000 });
      if (day === 1) await at('sim skip summary');
    }
  }
  await p.click('[data-sim="toResult"]'); await p.waitForSelector('.sim-result', { timeout: 20000 });
  await at('sim result');
  return p.evaluate(() => ({ status: TR.S.trial.status, sim: TR.S.trial.sim === true, roadDone: TR.S.road.trialDone === true, phase: TR.S.sim && TR.S.sim.phase, evidence: (TR.S.sim && TR.S.sim.result && TR.S.sim.result.evidence) || [] }));
};
