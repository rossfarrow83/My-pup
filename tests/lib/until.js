/* Waiting for an outcome instead of for a fixed time (docs/testing.md). A slow CI runner or a busy machine can take
   longer than any fixed pause, so a suite that clicks and then checks after waitForTimeout(150) fails now and then.

   until(p, fn, arg?, { timeout, every }) runs fn in the page (like page.evaluate) until it returns something truthy and
     returns that. If it never does in time, it returns the last value instead of throwing, so the suite's own check
     still judges it and says what was wrong: the assertion stays where it was, only the wait changes. A function that
     throws (an element redrawn away for a moment, a navigation) counts as "not yet".
       await p.click('button[data-act="paycode"]');
       await until(p, () => /Code applied/.test(document.getElementById('pay-msg')?.innerText || ''));
       check(/Code applied/.test(await p.locator('#pay-msg').innerText()), 'a pilot code is applied');
   { must: 'what' } makes it throw instead when time runs out ("until: timed out after 10 s: what"), for a wait that
     no check follows, where carrying on would only fail later and more confusingly.
   until.node(fn, { timeout, every }) is the same for a Node function (fn(attempt) may redo an action, such as a gesture
     that a slow machine stretched past the speed that counts, and returns truthy once it worked).
   pauseNow(p, ahead = 10) holds page time still (Playwright's clock, installed by the suite first) a few milliseconds
     from now. clock.pauseAt() refuses a time already passed ("Cannot fast-forward to the past"), and on a busy machine
     reading the page's time and pausing can be more than a few milliseconds apart, so it reads the time again and
     aims further ahead (4 times as far each try): calling it late is harmless.

   The default timeout is 10 s, times TR_CPU_THROTTLE when the pages are slowed (scripts/flaky-hunt.mjs --throttle). */
const SLOW = Math.max(1, +process.env.TR_CPU_THROTTLE || 1);
const TIMEOUT = 10000 * SLOW;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gone = (e) => /Target page, context or browser has been closed|Target closed|browser has disconnected/i.test(String(e && e.message));

async function poll(step, { timeout = TIMEOUT, every = 100, must } = {}, what) {
  const end = Date.now() + timeout;
  let v;
  for (let i = 0; ; i++) {
    v = await step(i);
    if (v) return v;
    if (Date.now() >= end) {
      if (must) throw new Error(`until: timed out after ${Math.round(timeout / 1000)} s: ${must === true ? String(what).slice(0, 200) : must}`);
      return v;
    }
    await sleep(every);
  }
}

function until(p, fn, arg, opts) {
  if (arg && typeof arg === 'object' && !Array.isArray(arg) && opts === undefined && ('timeout' in arg || 'every' in arg || 'must' in arg)) { opts = arg; arg = undefined; }
  return poll(async () => { try { return await p.evaluate(fn, arg); } catch (e) { if (gone(e)) throw e; return undefined; } }, opts, fn);
}
until.node = (fn, opts) => poll(async (i) => { try { return await fn(i); } catch (e) { if (gone(e)) throw e; return undefined; } }, opts, fn);

async function pauseNow(p, ahead = 10) {
  for (let a = ahead; ; a *= 4) {
    try { return await p.clock.pauseAt(await p.evaluate((x) => Date.now() + x, a)); }
    catch (e) { if (!/fast-forward to the past|in the past/i.test(String(e && e.message)) || a > 20000) throw e; }
  }
}

module.exports = { until, pauseNow, sleep, TIMEOUT, SLOW };
