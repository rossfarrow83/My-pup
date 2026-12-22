#!/usr/bin/env node
/* CI timings and the split of the test jobs (docs/ci.md). Reads the last green runs of the "Tests" workflow from the
   public GitHub API, prints where the time goes, and proposes how to share the suites between the jobs so that they
   finish together.

     node scripts/ci-balance.mjs [options]

     --runs <n>        green runs to read (default 20); job and step times come from all of them
     --log-runs <n>    of those, how many to read the accessibility logs of for per-suite times (default 5; each run
                       costs one request per accessibility part)
     --cache <dir>     keep every API answer here and read it back on the next run (offline re-runs, tests)
     --app-jobs <n>    how many app jobs to propose (default: as many as tests.yml has)
     --a11y <n>        how many accessibility parts to propose (default: as many as tests.yml has)
     --no-pin          let the last step of each app job move too (by default it stays, so a step another branch
                       appends at the end of a job still lands where it meant to)
     --write           write the accessibility weights to tests/ci-timings.json (read by tests/a11y.js)
     --markdown        print the tables as Markdown (for docs/ci.md)
     --json <file>     also write the proposal as JSON: { app: { <job id>: [step keys in order] }, a11y: [[suites]] }
     --repo <o/r>      the repository (default rossfarrow83/My-pup)

   GITHUB_TOKEN or GH_TOKEN, when set, is sent with the requests (more requests an hour; not needed for a public
   repository). Nothing is changed on GitHub. The proposal moves as few steps as it can: it starts from the jobs as
   they are in .github/workflows/tests.yml and moves (or swaps) single steps from the slowest job to the fastest while
   that shortens the slowest. Apply it by moving those steps in tests.yml by hand. */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const SHARD = require('../tests/lib/ci-shard.js');
const PLAN = require('../tests/lib/all-flags-plan.js');
const WORKFLOW = path.join(ROOT, '.github/workflows/tests.yml');

/* ---------- the workflow file ---------- */
/* A small reader for tests.yml's own layout (two-space indents, one step per "      - "): jobs with their id, name,
   needs/if lines and steps with name, run and env. Enough for this file; not a general YAML parser. */
export function parseWorkflow(text) {
  const lines = text.split('\n');
  const jobs = [];
  let inJobs = false, job = null, step = null, block = null;
  const flush = () => { if (step && job) job.steps.push(step); step = null; block = null; };
  for (const line of lines) {
    if (/^jobs:\s*$/.test(line)) { inJobs = true; continue; }
    if (!inJobs) continue;
    let m;
    if ((m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line))) { flush(); job = { id: m[1], name: '', steps: [] }; jobs.push(job); continue; }
    if (!job) continue;
    if ((m = /^ {4}name:\s*(.+)$/.exec(line))) { job.name = unquote(m[1]); continue; }
    if (/^ {4}\S/.test(line)) { flush(); continue; }
    if ((m = /^ {6}- (.*)$/.exec(line))) { flush(); step = { name: '', run: '', env: {}, uses: '' }; field(m[1]); continue; }
    if (!step) continue;
    if ((m = /^ {8}(\S.*)$/.exec(line))) { block = null; field(m[1]); continue; }
    if (block === 'run' && /^ {10}/.test(line)) { step.run += (step.run ? '\n' : '') + line.slice(10); continue; }
    if (block === 'env' && (m = /^ {10}([A-Za-z0-9_]+):\s*(.*)$/.exec(line))) { step.env[m[1]] = unquote(m[2].replace(/\s+#.*$/, '')); continue; }
  }
  flush();
  return jobs;
  function field(s) {
    const m = /^([a-z-]+):\s*(.*)$/.exec(s);
    if (!m) return;
    const [, k, v] = m;
    if (k === 'name') step.name = unquote(v);
    else if (k === 'uses') step.uses = v.replace(/\s+#.*$/, '');
    else if (k === 'run') { if (v === '|' || v === '>') { step.run = ''; block = 'run'; } else step.run = v.replace(/\s+#.*$/, ''); }
    else if (k === 'env') block = 'env';
    else block = null;
  }
}
const unquote = (s) => s.trim().replace(/^(['"])(.*)\1$/, '$2');

/* A step's key: the suite it runs (with its shard), or its name. */
export function stepKey(step) {
  const m = /scripts\/ci-test\.sh\s+(tests\/[\w./-]+)/.exec(step.run || '');
  if (!m) return step.name || step.uses;
  const env = Object.entries(step.env || {}).filter(([k]) => /SHARD/.test(k)).map(([k, v]) => `${k}=${v}`).join(' ');
  return m[1] + (env ? ' ' + env : '');
}
export const isBrowserStep = (step) => /scripts\/ci-test\.sh\s+tests\//.test(step.run || '');
/* A step that tests something (a browser suite or a unit test), not the set-up. */
export const isTestStep = (step) => !step.uses && !/^Install /.test(step.name || '') && !!step.run;

/* ---------- GitHub ---------- */
const opt = { json: '', runs: 20, logRuns: 5, cache: '', appJobs: 0, a11y: 0, pin: true, write: false, markdown: false, repo: 'rossfarrow83/My-pup' };

async function get(url, { text = false } = {}) {
  const file = opt.cache && path.join(opt.cache, url.replace(/^https:\/\/api\.github\.com\//, '').replace(/[^\w.-]+/g, '_') + (text ? '.txt' : '.json'));
  if (file && fs.existsSync(file)) { const s = fs.readFileSync(file, 'utf8'); return text ? s : JSON.parse(s); }
  const headers = { 'Accept': 'application/vnd.github+json', 'User-Agent': 'ci-balance-script' };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(url, { headers, redirect: 'follow' });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText} for ${url}`);
  const body = text ? await r.text() : await r.json();
  if (file) { fs.mkdirSync(opt.cache, { recursive: true }); fs.writeFileSync(file, text ? body : JSON.stringify(body)); }
  return body;
}

async function fetchRuns() {
  const api = `https://api.github.com/repos/${opt.repo}`;
  const list = await get(`${api}/actions/workflows/tests.yml/runs?status=success&per_page=${Math.min(100, opt.runs)}`);
  const runs = list.workflow_runs.slice(0, opt.runs);
  const out = [];
  for (const [i, r] of runs.entries()) {
    const { jobs } = await get(`${api}/actions/runs/${r.id}/jobs?per_page=100`);
    const run = { id: r.id, at: r.created_at, wall: secs(r.run_started_at || r.created_at, r.updated_at), jobs, logs: {} };
    if (i < opt.logRuns) {
      for (const j of jobs.filter((j) => /^Accessibility/.test(j.name))) {
        try { run.logs[j.id] = await get(`${api}/actions/jobs/${j.id}/logs`, { text: true }); }
        catch (e) { if (!fetchRuns.warned) { console.error(`(accessibility logs not readable: ${e.message}; per-suite times from earlier timings only)`); fetchRuns.warned = true; } }
      }
    }
    out.push(run);
  }
  return out;
}
const secs = (a, b) => (Date.parse(b) - Date.parse(a)) / 1000;

/* ---------- timings ---------- */
export function stepTimes(runs) {
  const jobs = {}, steps = {};
  for (const run of runs) for (const j of run.jobs) {
    if (j.conclusion !== 'success' || !j.started_at || !j.completed_at) continue;
    const name = j.name;
    (jobs[name] = jobs[name] || []).push(secs(j.started_at, j.completed_at));
    for (const s of j.steps || []) {
      if (!s.started_at || !s.completed_at || s.conclusion === 'skipped') continue;
      const k = name + '\u0000' + s.name;
      (steps[k] = steps[k] || []).push(secs(s.started_at, s.completed_at));
    }
  }
  return { jobs, steps };
}
const med = (xs) => SHARD.median(xs);

/* Per-suite times inside each accessibility part, from its log: the time between one "<suite>: checked" line and the
   one before (the first from the start of the step, or from the "part k of n: section 8 suites" line, which comes
   after sections 1 to 7). Sections 1 to 7: part 1's step until that line, or its whole step in the older layout. */
export function a11yTimes(runs) {
  const suites = {}, sections = [];
  const ts = (l) => Date.parse(l.slice(0, 28).trim().replace(/(\.\d{3})\d*Z$/, '$1Z'));
  for (const run of runs) for (const [jobId, log] of Object.entries(run.logs || {})) {
    const job = run.jobs.find((j) => String(j.id) === String(jobId));
    if (!job || job.conclusion !== 'success') continue;
    const part = +((/part (\d+) of/.exec(job.name) || [])[1] || 0);
    const lines = log.split('\n');
    const start = lines.find((l) => /##\[group\]Run bash scripts\/ci-test\.sh tests\/a11y\.js/.test(l));
    if (!start) continue;
    let prev = ts(start), sawMarker = false;
    for (const l of lines) {
      const t = ts(l);
      if (!(t >= prev)) continue;
      let m;
      if (/ part \d+ of \d+: section 8 suites/.test(l)) { if (part === 1) sections.push((t - prev) / 1000); prev = t; sawMarker = true; continue; }
      if ((m = /Z (\S+): checked, \d+ violation results/.exec(l))) { (suites[m[1]] = suites[m[1]] || []).push((t - prev) / 1000); prev = t; }
      if (/ \d+ distinct axe violations/.test(l) && part === 1 && !sawMarker) { sections.push((t - ts(start)) / 1000); break; }
    }
  }
  return { suites: Object.fromEntries(Object.entries(suites).map(([k, v]) => [k, +med(v).toFixed(0)])), sections: sections.length ? +med(sections).toFixed(0) : undefined };
}

/* ---------- the proposal ---------- */
/* Start from the current jobs; while it shortens the slowest job, move one step from it to another job, or swap one
   of its steps with a shorter one from another job. Pinned steps never move. */
export function rebalance(bins, weight, { pinned = new Set(), overhead = 0, labels = [] } = {}) {
  const label = (i) => labels[i] || `job ${i + 1}`;
  const b = bins.map((x) => x.slice());
  const load = (x) => x.reduce((s, k) => s + weight(k), 0) + overhead;
  const moves = [];
  for (let guard = 0; guard < 500; guard++) {
    const loads = b.map(load);
    const hi = loads.indexOf(Math.max(...loads));
    let best = null;
    for (let to = 0; to < b.length; to++) {
      if (to === hi) continue;
      for (const k of b[hi]) {
        if (pinned.has(k)) continue;
        const w = weight(k);
        const after = Math.max(loads[hi] - w, loads[to] + w);
        if (after < loads[hi] - 1e-9 && (!best || after < best.after)) best = { after, k, to };
        for (const k2 of b[to]) {
          if (pinned.has(k2)) continue;
          const w2 = weight(k2);
          if (w2 >= w) continue;
          const after2 = Math.max(loads[hi] - w + w2, loads[to] + w - w2);
          if (after2 < loads[hi] - 1e-9 && (!best || after2 < best.after)) best = { after: after2, k, to, k2 };
        }
      }
    }
    if (!best) break;
    /* the new maximum over all jobs must also go down (another job may already be close to it) */
    const nb = b.map((x) => x.slice());
    nb[hi] = nb[hi].filter((k) => k !== best.k); nb[best.to].push(best.k);
    if (best.k2) { nb[best.to] = nb[best.to].filter((k) => k !== best.k2); nb[hi].push(best.k2); }
    if (Math.max(...nb.map(load)) >= Math.max(...loads) - 1e-9) break;
    for (let i = 0; i < b.length; i++) b[i] = nb[i];
    moves.push(best.k2 ? `swap "${best.k}" (${label(hi)}) with "${best.k2}" (${label(best.to)})` : `move "${best.k}" from ${label(hi)} to ${label(best.to)}`);
  }
  /* the net effect: where each moved step ends up (a step can move more than once on the way) */
  const from = new Map(); bins.forEach((x, i) => x.forEach((k) => from.set(k, i)));
  const net = [];
  b.forEach((x, i) => x.forEach((k) => { if (from.get(k) !== i) net.push(`${k}: ${label(from.get(k))} -> ${label(i)}`); }));
  return { bins: b, loads: b.map(load), moves, net };
}

/* Longest first from scratch, each job keeping its pinned steps: each step goes to the least loaded job, or stays in
   its own job when that is within `slack` seconds of the least loaded (fewer moves for almost the same balance).
   Used when moving single steps gets stuck well above an even split. */
export function lptPinned(bins, weight, { pinned = new Set(), overhead = 0, labels = [], slack = 45 } = {}) {
  const n = bins.length;
  const home = new Map(); bins.forEach((x, i) => x.forEach((k) => home.set(k, i)));
  const res = bins.map((x) => x.filter((k) => pinned.has(k)));
  const loads = res.map((x) => x.reduce((s, k) => s + weight(k), 0));
  const free = bins.flat().filter((k) => !pinned.has(k)).sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));
  for (const k of free) {
    const min = Math.min(...loads);
    const h = home.get(k);
    const to = loads[h] <= min + slack ? h : loads.indexOf(min);
    res[to].push(k); loads[to] += weight(k);
  }
  /* keep each job's steps in their old order, pinned (last) steps last */
  const pos = new Map(); bins.flat().forEach((k, i) => pos.set(k, i));
  for (const x of res) x.sort((a, b) => (pinned.has(a) - pinned.has(b)) || pos.get(a) - pos.get(b));
  const load = (x) => x.reduce((s, k) => s + weight(k), 0) + overhead;
  const label = (i) => labels[i] || `job ${i + 1}`;
  const net = [];
  res.forEach((x, i) => x.forEach((k) => { if (home.get(k) !== i) net.push(`${k}: ${label(home.get(k))} -> ${label(i)}`); }));
  return { bins: res, loads: res.map(load), moves: net, net };
}

/* ---------- report ---------- */
const fmt = (s) => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${Math.round(s)} s`);

async function main() {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--runs') opt.runs = +args[++i];
    else if (a === '--log-runs') opt.logRuns = +args[++i];
    else if (a === '--cache') opt.cache = path.resolve(args[++i]);
    else if (a === '--app-jobs') opt.appJobs = +args[++i];
    else if (a === '--a11y') opt.a11y = +args[++i];
    else if (a === '--no-pin') opt.pin = false;
    else if (a === '--write') opt.write = true;
    else if (a === '--markdown') opt.markdown = true;
    else if (a === '--json') opt.json = path.resolve(args[++i]);
    else if (a === '--repo') opt.repo = args[++i];
    else if (a === '-h' || a === '--help') { console.log(/\/\*([\s\S]*?)\*\//.exec(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8'))[1]); return; }
    else { console.error(`unknown option ${a} (--help)`); process.exit(2); }
  }
  const wf = parseWorkflow(fs.readFileSync(WORKFLOW, 'utf8'));
  const runs = await fetchRuns();
  if (!runs.length) { console.error('no green runs found'); process.exit(1); }
  const { jobs, steps } = stepTimes(runs);
  const out = [];
  const row = (...c) => out.push(opt.markdown ? `| ${c.join(' | ')} |` : c.map((x, i) => (i === 0 ? String(x).padEnd(64) : String(x).padStart(8))).join(' '));
  const head = (t) => out.push('', opt.markdown ? `### ${t}` : `== ${t} ==`, '');
  const sep = (n) => { if (opt.markdown) out.push('|' + ' --- |'.repeat(n)); };

  /* the whole run, start to finish, over the runs with the latest run's jobs (older layouts had other jobs) */
  const layout = (r) => r.jobs.map((j) => j.name).sort().join('|');
  const same = runs.filter((r) => layout(r) === layout(runs[0]));
  head(`Jobs (${runs.length} green runs, ${runs[runs.length - 1].at.slice(0, 10)} to ${runs[0].at.slice(0, 10)}; whole run, first job to last, median ${fmt(med(same.map((r) => r.wall)))} over the ${same.length} with today's jobs)`);
  row('job', 'median', 'min', 'max', 'runs'); sep(5);
  /* the jobs of the latest run (older layouts had other jobs) */
  const latest = new Set(runs[0].jobs.map((j) => j.name));
  const current = Object.entries(jobs).filter(([name]) => latest.has(name));
  for (const [name, v] of current.sort((a, b) => med(b[1]) - med(a[1]))) row(name, fmt(med(v)), fmt(Math.min(...v)), fmt(Math.max(...v)), v.length);

  /* where the time goes: set-up (everything before the first test step) and the suites */
  head('Where the time goes (median seconds per job)');
  row('job', 'set-up', 'of which install', 'tests', 'total'); sep(5);
  for (const [name] of current.sort((a, b) => a[0].localeCompare(b[0]))) {
    const keys = Object.keys(steps).filter((k) => k.startsWith(name + '\u0000'));
    const of = (re) => keys.filter((k) => re.test(k.split('\u0000')[1])).reduce((s, k) => s + med(steps[k]), 0);
    const setup = of(/^(Set up job|Initialize containers|Run actions\/(checkout|setup-node)|Install|Complete job|Post |Stop containers)/);
    const browser = of(/^Install .*(browser|Chromium)/);
    const all = keys.reduce((s, k) => s + med(steps[k]), 0);
    row(name, fmt(setup), fmt(browser), fmt(all - setup), fmt(all));
  }

  /* the browser suites of the app jobs, by the current tests.yml */
  const appJobs = wf.filter((j) => /^app\d*$/.test(j.id));
  const byName = {};
  for (const [k, v] of Object.entries(steps)) { const n = k.split('\u0000')[1]; (byName[n] = byName[n] || []).push(...v); }
  const allFlagsFull = med(byName[Object.keys(byName).find((n) => /^Everything switched on together/.test(n) && !/ - part \d+ of \d+$/.test(n))] || [1084]);
  const w = {};
  /* a renamed step keeps the history of the old name it starts (a step split in two: the first part) */
  const history = (n) => byName[n] || byName[Object.keys(byName).find((o) => n.length > 30 && o.startsWith(n.replace(/\)$/, '')))];
  for (const j of appJobs) for (const s of j.steps.filter(isTestStep)) {
    const k = stepKey(s);
    const sh = SHARD.parseShard(s.env.ALLFLAGS_SHARD);
    w[k] = sh ? Math.round(allFlagsFull * PLAN.share(sh[0], sh[1])) : history(s.name) ? med(history(s.name)) : undefined;
  }
  const known = Object.values(w).filter((x) => x !== undefined);
  const weight = (k) => (w[k] !== undefined ? w[k] : med(known));
  const setup = med(Object.keys(steps).filter((k) => /\u0000Install build tools/.test(k)).map((k) => med(steps[k]))) + 10;
  head('App job steps (median seconds; ? = no history yet: the median step, or the all-flags share)');
  row('suite', 'seconds', 'job'); sep(3);
  for (const j of appJobs) for (const s of j.steps.filter(isTestStep)) row(stepKey(s), Math.round(weight(stepKey(s))) + (w[stepKey(s)] === undefined ? '?' : ''), j.id);

  const n = opt.appJobs || appJobs.length;
  const cur = appJobs.map((j) => j.steps.filter(isTestStep).map(stepKey));
  while (cur.length < n) cur.push([]);
  const pinned = new Set(opt.pin ? appJobs.map((j) => j.steps.filter(isTestStep).map(stepKey).pop()).filter(Boolean) : []);
  const labels = cur.map((_, i) => (appJobs[i] ? appJobs[i].id : `app${i + 1} (new)`));
  const local = rebalance(cur, weight, { pinned, overhead: setup, labels });
  const fresh = lptPinned(cur, weight, { pinned, overhead: setup, labels });
  /* fewer moves when that is nearly as even; else the even split */
  const prop = Math.max(...local.loads) <= Math.max(...fresh.loads) * 1.03 ? local : fresh;
  head(`App jobs: now and proposed (${n} jobs, set-up ${fmt(setup)} each${opt.pin ? ', last step of each job pinned' : ''})`);
  row('job', 'now', 'proposed'); sep(3);
  for (let i = 0; i < n; i++) row(labels[i], fmt(cur[i].reduce((s, k) => s + weight(k), 0) + setup), fmt(prop.loads[i]));
  out.push('', prop.net.length ? 'move these steps in tests.yml:' : 'no moves: the jobs are as even as single moves can make them');
  for (const m of prop.net) out.push('  ' + m);

  /* accessibility parts */
  const prev = SHARD.timings().a11y || {};
  const at = a11yTimes(runs);
  const suitesW = Object.assign({}, prev.suites || {}, at.suites);
  const sections = at.sections || prev['sections-1-7'];
  const a11ySrc = fs.readFileSync(path.join(ROOT, 'tests/a11y.js'), 'utf8');
  const SUITES = JSON.parse(/const SUITES = (\[[^\]]*\])/.exec(a11ySrc)[1].replace(/'/g, '"'));
  const a11yJob = wf.find((j) => j.id === 'a11y');
  const parts = opt.a11y || +((/shard: \[([\d, ]+)\]/.exec(fs.readFileSync(WORKFLOW, 'utf8')) || [, '1,2,3,4,5,6'])[1].split(',').length);
  head(`Accessibility parts (${Object.keys(at.suites).length} suites timed from the logs of ${runs.reduce((s, r) => s + Object.keys(r.logs || {}).length, 0)} jobs; sections 1 to 7: ${sections ? fmt(sections) : 'unknown'})`);
  row('parts', 'slowest', 'fastest', 'total'); sep(4);
  for (const k of [...new Set([parts - 1, parts, parts + 1, parts + 2])].filter((x) => x >= 2)) {
    const r = SHARD.lpt(SUITES, k, { weight: suitesW, preload: [sections || Infinity] });
    const loads = r.loads.map((x) => x + setup);
    row(`${k}${k === parts ? ' (now)' : ''}`, fmt(Math.max(...loads)), fmt(Math.min(...loads)), fmt(loads.reduce((s, x) => s + x, 0)));
  }
  const r = SHARD.lpt(SUITES, parts, { weight: suitesW, preload: [sections || Infinity] });
  out.push('');
  r.bins.forEach((b, i) => out.push(`part ${i + 1} (${fmt(r.loads[i] + setup)}): ${i === 0 ? 'sections 1-7' + (b.length ? ', ' : '') : ''}${b.join(', ')}`));
  if (a11yJob && !opt.markdown) out.push('', `(the a11y job: "${a11yJob.name}")`);

  console.log(out.join('\n'));
  if (opt.json) fs.writeFileSync(opt.json, JSON.stringify({ app: Object.fromEntries(prop.bins.map((b, i) => [labels[i], b])), appLoads: prop.loads, a11y: r.bins, a11yLoads: r.loads.map((x) => x + setup) }, null, 2) + '\n');
  if (opt.write) {
    const file = SHARD.FILE;
    const data = { about: 'Measured seconds per suite on GitHub (scripts/ci-balance.mjs --write; docs/ci.md). tests/a11y.js shares its section 8 suites between the parts by these.', generated: new Date().toISOString().slice(0, 10), runs: runs.length, a11y: { 'sections-1-7': sections, suites: Object.fromEntries(Object.entries(suitesW).sort()) } };
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
    console.log(`\nwrote ${path.relative(ROOT, file)}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
