/* Moves this Node process's clock by TR_SHIFT_DAYS days (scripts/flaky-hunt.mjs --shift-days, docs/testing.md), to find
   steps that only pass before or after some real date. A suite that pins the page's clock (page.clock.install) and then
   compares what the page shows with this machine's time (Date.now() in the suite, not in the page) passes on the day it
   was written and fails for good once the real date moves past the page's: sim-ui's and live's reminder checks did
   (December 2026). Loaded with node -r; the page's own clock is not touched. */
const days = +process.env.TR_SHIFT_DAYS || 0;
if (days) {
  const shift = days * 864e5, RealDate = Date;
  class ShiftedDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + shift); }
    static now() { return RealDate.now() + shift; }
  }
  globalThis.Date = ShiftedDate;
}
