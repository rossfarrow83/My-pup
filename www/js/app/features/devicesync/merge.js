/* Progress from two devices put together (deviceSync flag; docs/device-sync.md). Pure: no DOM, no storage, so
   tests/device-sync.test.mjs runs it in Node.

   mergeProgress(base, other) -> a new copy of base with everything finished in other added, so nothing finished on
   either device is lost. base wins every setting and everything in progress (the name, the puppy, the screen, a game
   under way, a lesson half done); other only adds what can only grow:
     lessons done (learn.done), the Road's stops done (road.done, the earlier time kept), the trial done
     (road.trialDone), badges, journey steps (steps, jsteps), questions answered (qr), cards due for review (review),
     the first run done (onboard.done), points (xp: the larger), skill levels and bests (the larger; accidents: the
     fewer), the daily question's best streak, a test part passed (its whole record, when base has not passed it) and
     a checkable certificate (certOnline, when base has none).
   Both copies are saved progress (the shape of core/state.js DEF()); fields either lacks are left as base has them. */

const obj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v) => typeof v === "number" && isFinite(v);
const clone = (v) => JSON.parse(JSON.stringify(v));

/* Keys of other's map that base lacks (or has falsy where other's is truthy) are copied; pick(a, b) settles a key both
   have. A question answered wrongly (qr: 0) is still an answer, so a key base lacks is copied whatever its value. */
function union(base, other, pick) {
  if (!obj(other)) return base;
  const out = obj(base) ? base : {};
  for (const k of Object.keys(other)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    if (other[k] == null) continue;
    if (!(k in out) || (!out[k] && other[k])) out[k] = clone(other[k]);
    else if (pick && out[k] && other[k]) out[k] = pick(out[k], other[k]);
  }
  return out;
}
const earlier = (a, b) => (num(a) && num(b) ? Math.min(a, b) : a);
const larger = (a, b) => (num(a) && num(b) ? Math.max(a, b) : a);

export function mergeProgress(baseIn, otherIn) {
  if (!obj(baseIn)) return obj(otherIn) ? clone(otherIn) : baseIn;
  const base = clone(baseIn);
  if (!obj(otherIn)) return base;
  const o = otherIn;
  if (num(o.xp)) base.xp = Math.max(num(base.xp) ? base.xp : 0, o.xp);
  if (obj(o.learn)) { base.learn = obj(base.learn) ? base.learn : {}; base.learn.done = union(base.learn.done, o.learn.done); }
  if (obj(o.road)) {
    base.road = obj(base.road) ? base.road : {};
    base.road.done = union(base.road.done, o.road.done, earlier);
    if (o.road.trialDone === true) base.road.trialDone = true;
  }
  if (obj(o.onboard) && o.onboard.done === true && obj(base.onboard) && !base.onboard.done) { base.onboard.done = true; base.onboard.step = "done"; }
  for (const k of ["badges", "steps", "jsteps", "qr", "review"]) if (obj(o[k])) base[k] = union(base[k], o[k]);
  if (obj(o.skillLv)) base.skillLv = union(base.skillLv, o.skillLv, larger);
  if (obj(o.best)) {
    base.best = obj(base.best) ? base.best : {};
    for (const k of Object.keys(o.best)) {
      const a = base.best[k], b = o.best[k];
      if (k === "acc") { if (num(b) && (!num(a) || b < a)) base.best.acc = b; }
      else if (typeof b === "boolean") { if (b) base.best[k] = true; }
      else if (num(b) && (!num(a) || b > a)) base.best[k] = b;
    }
  }
  if (obj(o.daily) && num(o.daily.best) && obj(base.daily)) base.daily.best = Math.max(num(base.daily.best) ? base.daily.best : 0, o.daily.best);
  if (obj(o.test) && obj(base.test)) {
    for (const part of ["mc", "hz", "rd"]) {
      const a = base.test[part], b = o.test[part];
      if (obj(b) && b.passed === true && !(obj(a) && a.passed === true) && !(obj(a) && a.status === "run")) base.test[part] = clone(b);
    }
  }
  if (obj(o.certOnline) && !obj(base.certOnline)) base.certOnline = clone(o.certOnline);
  return base;
}

/* What a person would call progress, to tell whether a merge added anything: the same fields, as a sorted string. */
export function progressKey(s) {
  if (!obj(s)) return "";
  const keys = (m) => (obj(m) ? Object.keys(m).filter((k) => m[k]).sort().join(",") : "");
  const t = obj(s.test) ? s.test : {};
  return [s.xp || 0, keys(s.learn && s.learn.done), keys(s.road && s.road.done), s.road && s.road.trialDone ? 1 : 0, keys(s.badges), keys(s.steps), keys(s.jsteps), keys(s.qr),
    ["mc", "hz", "rd"].map((p) => (obj(t[p]) && t[p].passed ? 1 : 0)).join(""), s.certOnline && s.certOnline.code ? s.certOnline.code : ""].join("|");
}
