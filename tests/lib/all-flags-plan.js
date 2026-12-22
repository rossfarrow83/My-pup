/* What tests/all-flags.js walks in each combination, and how ALLFLAGS_SHARD=k/n shares the combinations between CI jobs
   (docs/ci.md). Kept here so scripts/ci-balance.mjs can estimate a part's time without running the suite.
   Weights: seconds per combination on a GitHub runner, December 2026 (the "walked in" lines of the suite's log): the
   puppy course alone about 43 s; the rescue and kitten courses add about 80 s (English, and German and Welsh at 390 px
   light); the US or Swiss German edition about 15 s; the admin console (English) a few seconds. Part 1 also runs the
   checks without a browser, the notification ids and the load measurement (EXTRA, about 35 s). */
const { lpt } = require('./ci-shard');

const EXTRA = 35;

function combos() {
  const out = [];
  for (const width of [390, 1280]) for (const scheme of ['light', 'dark']) for (const lang of ['en', 'de', 'cy']) out.push({ width, scheme, lang });
  return out;
}
const key = (o) => `${o.width}px ${o.scheme} ${o.lang}`;
/* The rescue dog and kitten courses: in English at both widths and in both schemes, and in German and Welsh at 390 px
   light (their tabs and entry points are mostly the puppy course's, already walked in every combination). */
const otherCourses = (o) => o.lang === 'en' || (o.width === 390 && o.scheme === 'light');
const regional = (o) => o.width === 390 && o.scheme === 'light' && o.lang !== 'cy';
const admin = (o) => o.lang === 'en';
const weight = (o) => 43 + (otherCourses(o) ? 80 : 0) + (regional(o) ? 15 : 0) + (admin(o) ? 3 : 0);

/* The combinations part k of n walks (all of them for k = n = 1), in the usual order. */
function shard(k, n) {
  const all = combos();
  if (n <= 1) return all;
  const w = Object.fromEntries(all.map((o) => [key(o), weight(o)]));
  const { bins } = lpt(all.map(key), n, { weight: w, preload: [EXTRA] });
  const mine = new Set(bins[k - 1]);
  return all.filter((o) => mine.has(key(o)));
}
/* The share of the whole run that part k of n takes (for estimates). */
function share(k, n) {
  const total = combos().reduce((s, o) => s + weight(o), 0) + EXTRA;
  return (shard(k, n).reduce((s, o) => s + weight(o), 0) + (k === 1 ? EXTRA : 0)) / total;
}

module.exports = { combos, key, otherCourses, regional, admin, weight, shard, share, EXTRA };
