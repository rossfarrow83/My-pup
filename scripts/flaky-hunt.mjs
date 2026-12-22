#!/usr/bin/env node
/* Flaky-test hunt (docs/testing.md): runs browser suites several times each, one at a time, optionally under CPU load,
   and prints a table of passes, failures and the first failure line of each failed run.

     node scripts/flaky-hunt.mjs [options] <suite> [<suite> ...]

   A suite is a name (smoke), a file (tests/smoke.js) or "app" for every `node tests/X.js` step of the app job in
   .github/workflows/tests.yml, in its order.
     -n <runs>        runs per suite (default 3)
     --load <k>       k busy loops beside each run (stress-ng --cpu k when installed, else k node processes; default 0)
     --throttle <r>   slow every page's CPU r times (TR_CPU_THROTTLE=r, honoured by tests/lib/ready.js; default off)
     --shift-days <d> run each suite with its own (Node) clock d days ahead (negative: behind), pages untouched
                      (tests/lib/shift-date.js): finds steps that pass only until some real date
     --timeout <min>  kill a run after this many minutes and count it as failed (default 30)
     --logs <dir>     keep each run's output here (default: a new folder under the system temp folder)
     --json <file>    also write the results as JSON
     --stop           stop a suite at its first failure (to hunt one flake fast)
   A run that fails with EADDRINUSE (another suite on the same port) is not counted: it waits 30 s and tries again,
   up to 10 times. Exit code 1 when any counted run failed. */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = { n: 3, load: 0, throttle: 0, shift: 0, timeout: 30, logs: '', json: '', stop: false };
const suites = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-n') opt.n = +args[++i];
  else if (a === '--load') opt.load = +args[++i];
  else if (a === '--throttle') opt.throttle = +args[++i];
  else if (a === '--shift-days') opt.shift = +args[++i];
  else if (a === '--timeout') opt.timeout = +args[++i];
  else if (a === '--logs') opt.logs = args[++i];
  else if (a === '--json') opt.json = args[++i];
  else if (a === '--stop') opt.stop = true;
  else if (a === '-h' || a === '--help') { console.log(/\/\*([\s\S]*?)\*\//.exec(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8'))[1]); process.exit(0); }
  else if (a === 'app') suites.push(...appSuites());
  else suites.push(a);
}
if (!suites.length || !(opt.n > 0)) { console.error('usage: node scripts/flaky-hunt.mjs [-n runs] [--load k] [--throttle r] <suite|app> ...'); process.exit(2); }

function appSuites() {
  const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/tests.yml'), 'utf8');
  /* The app suites are split over the jobs app, app2, app3... (docs/ci.md); each step runs `bash scripts/ci-test.sh
     tests/<suite>.js` (all-flags in parts, run here once, whole). */
  const jobs = yml.split(/^  (?=[a-z0-9-]+:\s*$)/m).filter((j) => /^app\d*:/.test(j));
  return [...new Set(jobs.flatMap((job) => [...job.matchAll(/run: (?:node|bash scripts\/ci-test\.sh) (tests\/[a-z0-9-]+\.js)\b/g)].map((m) => m[1])))];
}
const file = (s) => (s.endsWith('.js') || s.endsWith('.mjs') ? s : `tests/${s}.js`);
const short = (s) => path.basename(s).replace(/\.m?js$/, '');

/* What to show for a failed run: the first line that names a failure, else the last line of output. */
const FAILURE = [/\bFAIL\b/, /^errors \[(?!\])/, /\b(Timeout|TimeoutError)\b.*exceeded/, /\b\w*Error\b:/, /^\s*at .*tests\//];
function firstFailure(out) {
  const lines = out.split('\n').map((l) => l.trim()).filter(Boolean);
  for (const re of FAILURE) { const l = lines.find((x) => re.test(x)); if (l) return l; }
  return lines[lines.length - 1] || '(no output)';
}

const logs = opt.logs || fs.mkdtempSync(path.join(os.tmpdir(), 'flaky-hunt-'));
fs.mkdirSync(logs, { recursive: true });
const env = Object.assign({}, process.env);
if (!env.NODE_PATH) { const g = spawnSync('npm', ['root', '-g'], { encoding: 'utf8' }).stdout.trim(); if (g) env.NODE_PATH = g; }
if (opt.throttle > 1) env.TR_CPU_THROTTLE = String(opt.throttle);
if (opt.shift) env.TR_SHIFT_DAYS = String(opt.shift);
const preload = opt.shift ? ['-r', path.join(ROOT, 'tests/lib/shift-date.js')] : [];

/* Background load for the whole hunt. */
const loaders = [];
const startLoad = () => {
  if (!(opt.load > 0)) return 'none';
  if (spawnSync('sh', ['-c', 'command -v stress-ng'], { stdio: 'ignore' }).status === 0) {
    loaders.push(spawn('stress-ng', ['--cpu', String(opt.load), '--quiet'], { stdio: 'ignore' }));
    return `stress-ng --cpu ${opt.load}`;
  }
  for (let i = 0; i < opt.load; i++) loaders.push(spawn(process.execPath, ['-e', 'for(;;){}'], { stdio: 'ignore' }));
  return `${opt.load} busy node loop${opt.load > 1 ? 's' : ''}`;
};
let current = null;   /* the suite running now (its own process group, with its browser) */
const stopLoad = () => {
  for (const c of loaders) try { c.kill('SIGKILL'); } catch (e) { /* gone */ }
  if (current) try { process.kill(-current.pid, 'SIGKILL'); } catch (e) { /* gone */ }
};
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stopLoad(); process.exit(130); });
process.on('exit', stopLoad);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function runOnce(f, log) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const c = current = spawn(process.execPath, [...preload, f], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let out = '';
    c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    const killer = setTimeout(() => { out += `\nFAIL flaky-hunt: killed after ${opt.timeout} min\n`; try { process.kill(-c.pid, 'SIGKILL'); } catch (e) { c.kill('SIGKILL'); } }, opt.timeout * 60000);
    c.on('close', (code) => {
      clearTimeout(killer); current = null;
      try { process.kill(-c.pid, 'SIGKILL'); } catch (e) { /* the group is gone */ }
      fs.writeFileSync(log, out);
      resolve({ code, out, secs: Math.round((Date.now() - t0) / 1000) });
    });
  });
}

const load = startLoad();
console.log(`flaky-hunt: ${suites.length} suite(s) x ${opt.n}, load: ${load}, page CPU throttle: ${opt.throttle > 1 ? opt.throttle + 'x' : 'off'}${opt.shift ? `, Node clock ${opt.shift > 0 ? '+' : ''}${opt.shift} days` : ''}, logs: ${logs}`);
const results = [];
for (const s of suites) {
  const f = file(s), name = short(s);
  if (!fs.existsSync(path.join(ROOT, f))) { console.log(`${name}: no such file ${f}`); results.push({ suite: name, runs: [], missing: true }); continue; }
  const row = { suite: name, runs: [] };
  results.push(row);
  for (let i = 1; i <= opt.n; i++) {
    let r, tries = 0;
    for (;;) {
      r = await runOnce(f, path.join(logs, `${name}.${i}.log`));
      if (r.code !== 0 && /EADDRINUSE/.test(r.out) && ++tries <= 10) { console.log(`  ${name} #${i}: port busy, waiting 30 s`); await sleep(30000); continue; }
      break;
    }
    const pass = r.code === 0;
    const first = pass ? '' : firstFailure(r.out).slice(0, 220);
    row.runs.push({ pass, secs: r.secs, first });
    console.log(`  ${name} #${i}: ${pass ? 'pass' : 'FAIL'} ${r.secs}s${pass ? '' : '  ' + first}`);
    if (!pass && opt.stop) break;
  }
}
stopLoad();

const pad = (x, n) => String(x).padEnd(n);
const w = Math.max(5, ...results.map((r) => r.suite.length));
console.log(`\n| ${pad('suite', w)} | pass | fail | secs (max) | first failure`);
console.log(`|${'-'.repeat(w + 2)}|------|------|------------|--------------`);
let failed = 0;
for (const r of results) {
  if (r.missing) { console.log(`| ${pad(r.suite, w)} |    - |    - |          - | missing file`); continue; }
  const p = r.runs.filter((x) => x.pass).length, fl = r.runs.length - p;
  failed += fl;
  const firsts = [...new Set(r.runs.filter((x) => !x.pass).map((x) => x.first))];
  console.log(`| ${pad(r.suite, w)} | ${pad(p, 4)} | ${pad(fl, 4)} | ${pad(Math.max(...r.runs.map((x) => x.secs)), 10)} | ${firsts.join(' / ')}`);
}
if (opt.json) fs.writeFileSync(opt.json, JSON.stringify({ load, throttle: opt.throttle, shiftDays: opt.shift, n: opt.n, results }, null, 2));
process.exit(failed ? 1 : 0);
