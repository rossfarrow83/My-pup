/* Sharing work between CI jobs by measured time (docs/ci.md). One rule for every place that splits a list: the
   accessibility shards (tests/a11y.js A11Y_SHARD), the all-flags combinations (tests/all-flags.js ALLFLAGS_SHARD) and
   the proposal for the app jobs (scripts/ci-balance.mjs).
   lpt(items, bins, { weight, preload }) - longest first, each to the least loaded bin (ties: the lower bin, then the
   name), so every job gets the same answer without talking to the others. A name with no measured weight gets the
   median of the known ones. Deterministic: same items and weights, same split.
   timings() - tests/ci-timings.json, written by `node scripts/ci-balance.mjs --write` from the last green runs; {} when
   the file is missing or unreadable (then every item weighs the same and the split is by count). */
const fs = require('fs'), path = require('path');

const FILE = path.join(__dirname, '..', 'ci-timings.json');

function timings(file = FILE) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return {}; }
}

const median = (xs) => { if (!xs.length) return 1; const s = xs.slice().sort((a, b) => a - b); return s[s.length >> 1]; };

/* items: names (strings). weight: { name: seconds } or a function name -> seconds | undefined.
   preload: array of starting loads per bin (for work a bin already has, e.g. accessibility sections 1 to 7 in part 1).
   Returns { bins: [[names]], loads: [seconds] } with names in each bin kept in their original list order. */
function lpt(items, nBins, { weight = {}, preload = [] } = {}) {
  const w = typeof weight === 'function' ? weight : (n) => weight[n];
  const known = items.map(w).filter((x) => typeof x === 'number' && x > 0);
  const fallback = median(known);
  const order = items.map((name, i) => ({ name, i, w: (typeof w(name) === 'number' && w(name) > 0) ? w(name) : fallback }))
    .sort((a, b) => b.w - a.w || a.name.localeCompare(b.name));
  const loads = Array.from({ length: nBins }, (_, k) => preload[k] || 0);
  const bins = Array.from({ length: nBins }, () => []);
  for (const it of order) {
    let k = 0;
    for (let j = 1; j < nBins; j++) if (loads[j] < loads[k] - 1e-9) k = j;
    bins[k].push(it); loads[k] += it.w;
  }
  return { bins: bins.map((b) => b.sort((x, y) => x.i - y.i).map((x) => x.name)), loads };
}

/* "k/n" -> [k, n] (1-based k), or null when unset or malformed. */
function parseShard(s) {
  const m = /^(\d+)\/(\d+)$/.exec(s || '');
  if (!m) return null;
  const k = +m[1], n = +m[2];
  return k >= 1 && k <= n ? [k, n] : null;
}

module.exports = { lpt, timings, parseShard, median, FILE };
