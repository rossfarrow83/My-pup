/* The first run up to its room (the first job: the first toilet trip), whichever version is showing.
   - As shipped (onboarding2 on since December 2026; docs/onboarding2.md): Meet (the name and the look on one screen),
     About you (both questions optional), then the room.
   - Switched off (config.js onboarding2: false): "Name your puppy", then the look, then the room.
   name: typed into the name box (left as suggested when not given); look: the look's index (the earlier first run
   needs one: 0 when not given; Meet keeps its suggested look when not given).
   Returns 'ob2' or 'old', the first run that was walked. */
module.exports = async function toRoom(p, { name, look } = {}) {
  const first = await p.waitForSelector('#ob2-pup, #ob-name', { timeout: 20000 });
  if (await first.evaluate((x) => x.id === 'ob2-pup')) {
    if (name != null) await p.fill('#ob2-name', name);
    if (look != null) await p.click(`button[data-ob2look="${look}"]`);
    await p.click('button[data-act="ob2next"]');
    await p.waitForSelector('[data-act="ob2youskip"]');
    await p.click('button[data-act="ob2next"]');
    await p.waitForSelector('#ob-door');
    return 'ob2';
  }
  if (name != null) await p.fill('#ob-name', name);
  await p.click('button[data-act="obname"]');
  await p.click(`button[data-look="${look == null ? 0 : look}"]`);
  return 'old';
};
