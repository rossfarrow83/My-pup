/* The learner model (adaptive flag; docs/adaptive-learning.md). Pure functions over a plain object, so they can be
   tested in Node (tests/adaptive.test.mjs) and saved with the rest of the progress (S.learner).

   Method: Bayesian Knowledge Tracing (BKT), kept per skill (toilet, feeding, sleep, play, health, law) and per lesson
   card (the card that explains an item). Each piece of evidence is one answer or call that was right or wrong, with
   the item's difficulty (level 1 to 3) and where it came from (a question, a game, the simulation). The estimate is
   "how likely is it that this person has got this", between 0 and 1. It only moves on evidence: never with time
   spent, streaks or points.

   Every number below is an assumption, chosen to be plausible and easy to explain, not fitted to data. They are
   listed (with what each means) in docs/adaptive-learning.md, and should be tuned once the pilot has real answers. */

export const PARAMS = Object.freeze({
  /* P(L0): how likely someone already knows a skill before we have seen any answers. */
  prior: 0.25,
  /* P(T): how likely one go at an item (right or wrong, with its explanation) teaches it. */
  learn: 0.1,
  /* P(G) by item level: a right answer by luck or by elimination. Easy items are easier to guess. */
  guess: { 1: 0.3, 2: 0.2, 3: 0.12 },
  /* P(S) by item level: a wrong answer from someone who does know it (a slip). Hard items are easier to slip on. */
  slip: { 1: 0.08, 2: 0.12, 3: 0.18 },
  /* How far one piece of evidence moves the estimate, by source (1 = a full BKT step). Games and the simulation mix
     timing and luck with knowledge, so they count for less. */
  weight: { question: 1, game: 0.6, sim: 0.5 },
  /* Bands for the words people see: below 0.4 "just starting", below 0.7 "getting there", below 0.9 "solid",
     then "strong". */
  bands: [0.4, 0.7, 0.9],
  /* Fewer answers than this for a skill: we say "not enough answers yet" rather than a band. */
  minEvidence: 3
});

export const SKILL_IDS = ["toilet", "feeding", "sleep", "play", "health", "law"];
export const BANDS = ["starting", "growing", "solid", "strong"];
const clamp = (x) => Math.max(0.001, Math.min(0.999, x));
const lv = (level) => (level === 1 || level === 2 || level === 3 ? level : 2);

export function emptyModel(day = "") {
  return { v: 1, since: day, sk: {}, cards: {}, items: {}, simSeen: [] };
}

/* One BKT step: the estimate p after seeing a right (or wrong) answer to an item of this level, before learning. */
export function posterior(p, right, level, P = PARAMS) {
  const g = P.guess[lv(level)], s = P.slip[lv(level)];
  return right ? (p * (1 - s)) / (p * (1 - s) + (1 - p) * g) : (p * s) / (p * s + (1 - p) * (1 - g));
}
/* The full update: evidence, then the chance of learning from it, scaled by the source's weight. */
export function step(p, right, level, src = "question", P = PARAMS) {
  const post = posterior(p, right, level, P), learned = post + (1 - post) * P.learn;
  const w = P.weight[src] != null ? P.weight[src] : 1;
  return clamp(p + w * (learned - p));
}

const unit = (P) => ({ p: P.prior, n: 0, r: 0, t: "" });
/* Adds one piece of evidence. ev: { ref, skill, card, level, src, right }. day: "YYYY-MM-DD". Returns the model. */
export function update(m, ev, day = "", P = PARAMS) {
  if (!m || !ev || !ev.ref) return m;
  const right = !!ev.right;
  const bump = (bag, key) => {
    if (!key) return null;
    const u = bag[key] || (bag[key] = unit(P));
    u.p = step(u.p, right, ev.level, ev.src, P); u.n++; if (right) u.r++; u.t = day;
    return u;
  };
  bump(m.sk, ev.skill);
  const c = bump(m.cards, ev.card);
  if (c && ev.skill && !c.s) c.s = ev.skill;   /* the skill a card's evidence counts towards, for "read again" */
  const it = m.items[ev.ref] || (m.items[ev.ref] = { n: 0, r: 0, t: "", last: null });
  it.n++; if (right) it.r++; it.t = day; it.last = right;
  return m;
}

/* What we say about a skill (or card): its estimate, how many answers it rests on, and its band. */
export function mastery(m, skill, P = PARAMS) {
  const u = (m && m.sk[skill]) || unit(P);
  return { p: u.p, n: u.n, right: u.r, band: u.n < P.minEvidence ? "unknown" : bandOf(u.p, P), level: targetLevel(u.p, P) };
}
export function cardMastery(m, card, P = PARAMS) { const u = (m && m.cards[card]) || unit(P); return { p: u.p, n: u.n, right: u.r }; }
/* The card to read again for a skill: the one with the lowest estimate among those with a wrong answer, or null. */
export function readAgain(m, skill) {
  const cs = Object.keys((m && m.cards) || {}).filter((c) => m.cards[c].s === skill && m.cards[c].n > m.cards[c].r);
  return cs.sort((a, b) => m.cards[a].p - m.cards[b].p)[0] || null;
}
export function bandOf(p, P = PARAMS) { const b = P.bands; return p < b[0] ? "starting" : p < b[1] ? "growing" : p < b[2] ? "solid" : "strong"; }
/* The item level that suits an estimate: easy items while starting, harder ones as it grows. */
export function targetLevel(p, P = PARAMS) { return p < P.bands[0] ? 1 : p < P.bands[1] ? 2 : 3; }

/* Skills from weakest to strongest. Skills with no evidence count at the prior, after those we know are weak. */
export function weakest(m, skills = SKILL_IDS, P = PARAMS) {
  return skills.map((id, i) => ({ id, i, m: mastery(m, id, P) }))
    .sort((a, b) => a.m.p - b.m.p || (a.m.n === 0) - (b.m.n === 0) || a.i - b.i).map((x) => x.id);
}

/* ---------- Choosing the next item ----------
   Each candidate { ref, skill, level, due, right } gets a score; the highest wins, ties broken by rnd().
     due     a Puppy remembers question due today:                 +3   (spaced review comes first)
     weak    how far the skill is from known (1 - p):               +2 x (1 - p)
     fit     how close the item's level is to the person's level:  +1 x (1 - |level - target| / 2)
     fresh   never answered right yet:                              +0.5
     today   already answered today:                                -2   (no repeats in a session)
   The weights are assumptions too (docs/adaptive-learning.md). */
export const PICK = Object.freeze({ due: 3, weak: 2, fit: 1, fresh: 0.5, today: -2 });
export function score(c, m, day = "", P = PARAMS) {
  const k = mastery(m, c.skill, P), it = m && m.items[c.ref];
  const fit = 1 - Math.abs(lv(c.level) - k.level) / 2;
  return (c.due ? PICK.due : 0) + PICK.weak * (1 - k.p) + PICK.fit * fit + (c.right ? 0 : PICK.fresh) + (it && it.t === day && day ? PICK.today : 0);
}
export function rank(cands, m, day = "", rnd = Math.random, P = PARAMS) {
  return cands.map((c) => ({ c, s: score(c, m, day, P), r: rnd() })).sort((a, b) => b.s - a.s || a.r - b.r).map((x) => x.c);
}
export function pick(cands, m, day = "", rnd = Math.random, P = PARAMS) { return cands.length ? rank(cands, m, day, rnd, P)[0] : null; }

/* ---------- The simulation's difficulty ----------
   A suggestion only; the person always chooses. From the skills the simulation tests (toilet, sleep, feeding, play):
   gentle while any of them is just starting (or we know little), realistic once they are getting there, and the
   real-life trial on the real clock once they are solid and a quick trial has been finished. */
export const SIM_SKILLS = ["toilet", "sleep", "feeding", "play"];
export function simSuggestion(m, { finishedQuick = false } = {}, P = PARAMS) {
  const ks = SIM_SKILLS.map((id) => mastery(m, id, P)), known = ks.filter((k) => k.n >= P.minEvidence);
  if (known.length < 2) return { id: "gentle", why: "little" };
  const low = Math.min(...known.map((k) => k.p)), avg = known.reduce((a, k) => a + k.p, 0) / known.length;
  if (low < P.bands[0]) return { id: "gentle", why: "weak" };
  if (avg >= P.bands[1] && finishedQuick) return { id: "live", why: "ready" };
  return { id: "realistic", why: avg >= P.bands[1] ? "quick_first" : "growing" };
}

/* ---------- Moving existing progress over ----------
   From the progress someone already has (questions answered right, Puppy remembers, games), in a fixed order:
   wrong answers first (they came first), then right ones. evidence: [{ ref, skill, card, level, src, right }].
   Running it twice gives the same model (it starts from empty each time). */
export function seed(evidence, day = "", P = PARAMS) {
  const m = emptyModel(day);
  for (const ev of evidence) update(m, ev, "", P);
  m.seeded = evidence.length;
  return m;
}

/* A saved model that can be read, or null. Anything odd in it is dropped rather than trusted. */
export function cleanModel(x) {
  if (!x || typeof x !== "object" || x.v !== 1) return null;
  const num = (v) => typeof v === "number" && isFinite(v);
  const bag = (b) => { const o = {}; if (b && typeof b === "object") for (const [k, u] of Object.entries(b)) if (u && num(u.p) && u.p > 0 && u.p < 1 && num(u.n) && num(u.r)) o[k] = Object.assign({ p: u.p, n: u.n, r: u.r, t: typeof u.t === "string" ? u.t : "" }, SKILL_IDS.includes(u.s) ? { s: u.s } : {}); return o; };
  const items = {}; if (x.items && typeof x.items === "object") for (const [k, u] of Object.entries(x.items)) if (u && num(u.n) && num(u.r)) items[k] = { n: u.n, r: u.r, t: typeof u.t === "string" ? u.t : "", last: typeof u.last === "boolean" ? u.last : null };
  return { v: 1, since: typeof x.since === "string" ? x.since : "", sk: bag(x.sk), cards: bag(x.cards), items, simSeen: Array.isArray(x.simSeen) ? x.simSeen.filter((s) => typeof s === "string").slice(-200) : [], seeded: num(x.seeded) ? x.seeded : 0 };
}
