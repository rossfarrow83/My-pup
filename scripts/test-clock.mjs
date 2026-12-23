#!/usr/bin/env node
/* Awkward-moment runs (docs/ci.md "Known timing flakes"): the database checks and the main browser suites with the
   wall clock moved to moments that have broken date logic before: just before and after midnight UTC, the end of an
   ISO week (Sunday night), a month and a year, both Europe/London clock changes and midnight in London in summer.
   Manual, Linux only (not in CI): it builds tests/lib/fake-clock.c with the C compiler and preloads it.

     npm run test:clock                      the database checks and the browser suites, at every moment
     npm run test:clock -- db                the database checks only (about 1.7 minutes a run, 10 runs)
     npm run test:clock -- app [suite ...]   the browser suites only (default: the main ones in APP_SUITES; about 11 minutes a moment)
   Options:
     --only <name,...>   only these moments (names from MOMENTS below), e.g. --only week-end,year-end
     --at <iso>          one moment of your own instead (an ISO time; the boundary the run is placed around)
     --lead <s,...>      seconds before the boundary each database check starts (default 2; a list runs each)
     --app-lead <s>      seconds before the boundary each browser suite starts (default: 30 the first time, then
                         half the suite's last run, so the boundary falls in its middle)
     --logs <dir>        keep each run's output here (default: a new folder under the system temp folder)
     --root <dir>        the database checks of another copy of the repository (an older commit, to see a flake)
     --stop              stop at the first failing run

   Database: a throwaway PostgreSQL cluster (initdb, a free port, a socket in the temp folder) runs with the clock
   preloaded and reading its offset from a file; supabase/tests/run.sh, given TR_CLOCK_FILE and TR_CLOCK_AT, sets
   the offset just before each check, so every check starts `lead` seconds before the boundary. Each check runs in
   one transaction (run.sh), so now() is the same for the whole check, as it is for a function within one call.
   Run as root, the cluster runs as the postgres user (initdb refuses root).
   Browser: each suite runs with Node, its static server and Chromium all on the moved clock (TR_FAKE_OFFSET_NS),
   started before the boundary (see --app-lead), so the boundary falls during the suite. A run that fails with
   EADDRINUSE or a detached frame is retried once, as in CI. Exit code 1 when any run failed. */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/* name, the boundary (UTC), what it is, and whether the database checks also run just after it (lead -1 s). */
export const MOMENTS = [
  ['midnight', '2027-01-14T00:00:00Z', 'midnight UTC, Wednesday into Thursday', false],
  ['week-end', '2027-01-18T00:00:00Z', 'Sunday into Monday: the end of an ISO week', true],
  ['month-end', '2027-04-01T00:00:00Z', '31 March into 1 April UTC (London is already in April)', true],
  ['london-midnight', '2027-06-30T23:00:00Z', 'midnight in London in summer (23:00 UTC), the end of June there', false],
  ['spring', '2027-03-28T01:00:00Z', 'London clocks go forward (01:00 UTC, last Sunday of March)', false],
  ['autumn', '2027-10-31T01:00:00Z', 'London clocks go back (01:00 UTC, last Sunday of October)', false],
  ['year-end', '2028-01-01T00:00:00Z', 'the year end, Friday into Saturday (ISO week 52 of 2027 goes on)', true],
];
export const APP_SUITES = ['smoke', 'structure', 'sim-ui', 'cy', 'de', 'pilot', 'pilot-trends', 'pilot-surveys', 'retention', 'launch-kit', 'admin', 'art2'];

const args = process.argv.slice(2);
const opt = { db: false, app: false, only: null, at: '', lead: [2], appLead: null, logs: '', root: ROOT, stop: false, suites: [] };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === 'db') opt.db = true;
  else if (a === 'app') opt.app = true;
  else if (a === '--only') opt.only = args[++i].split(',');
  else if (a === '--at') opt.at = args[++i];
  else if (a === '--lead') opt.lead = args[++i].split(',').map(Number);
  else if (a === '--app-lead') opt.appLead = +args[++i];
  else if (a === '--logs') opt.logs = args[++i];
  else if (a === '--root') opt.root = path.resolve(args[++i]);
  else if (a === '--stop') opt.stop = true;
  else if (a === '-h' || a === '--help') { console.log(/\/\*([\s\S]*?)\*\//.exec(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8'))[1]); process.exit(0); }
  else if (!a.startsWith('-')) opt.suites.push(a);
  else { console.error(`test-clock: unknown option ${a}`); process.exit(2); }
}
if (!opt.db && !opt.app) opt.db = opt.app = true;
if (opt.suites.length && !opt.app) { console.error('test-clock: suites are for "app"'); process.exit(2); }
if (process.platform !== 'linux') { console.error('test-clock: Linux only (it preloads tests/lib/fake-clock.c)'); process.exit(2); }

let moments = MOMENTS.map(([name, at, what, after]) => ({ name, at: Date.parse(at), what, after }));
if (opt.at) {
  const t = Date.parse(opt.at);
  if (!Number.isFinite(t)) { console.error(`test-clock: --at ${opt.at} is not a time`); process.exit(2); }
  moments = [{ name: 'at', at: t, what: opt.at, after: false }];
} else if (opt.only) {
  const bad = opt.only.filter((n) => !MOMENTS.some((m) => m[0] === n));
  if (bad.length) { console.error(`test-clock: no moment ${bad.join(', ')} (have: ${MOMENTS.map((m) => m[0]).join(', ')})`); process.exit(2); }
  moments = moments.filter((m) => opt.only.includes(m.name));
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-clock-'));
fs.chmodSync(work, 0o777);
const logs = opt.logs || path.join(work, 'logs');
fs.mkdirSync(logs, { recursive: true });
const so = path.join(work, 'fake-clock.so');
const cc = spawnSync('cc', ['-shared', '-fPIC', '-O2', '-o', so, path.join(ROOT, 'tests/lib/fake-clock.c')], { stdio: 'inherit' });
if (cc.status !== 0) { console.error('test-clock: could not build tests/lib/fake-clock.c (is a C compiler installed?)'); process.exit(2); }
fs.chmodSync(so, 0o755);

const iso = (t) => new Date(t).toISOString().replace('.000Z', 'Z');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const asRoot = process.getuid && process.getuid() === 0;
/* A shell command as the database user: postgres when this runs as root, else whoever runs it. */
const pgCmd = (cmd) => (asRoot ? ['su', ['postgres', '-s', '/bin/bash', '-c', cmd]] : ['bash', ['-c', cmd]]);

let child = null;
const cleanups = [];
const cleanup = () => { if (child) try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { /* gone */ } for (const f of cleanups.splice(0)) try { f(); } catch (e) { /* best effort */ } };
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cleanup(); process.exit(130); });

function run(cmd, argv, env, log, timeoutMin = 30) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const c = child = spawn(cmd, argv, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let out = '';
    c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    const killer = setTimeout(() => { out += `\nFAIL test-clock: killed after ${timeoutMin} min\n`; try { process.kill(-c.pid, 'SIGKILL'); } catch (e) { /* gone */ } }, timeoutMin * 60000);
    c.on('close', (code) => {
      clearTimeout(killer); child = null;
      try { process.kill(-c.pid, 'SIGKILL'); } catch (e) { /* the group is gone */ }
      fs.writeFileSync(log, out);
      resolve({ code, out, secs: Math.round((Date.now() - t0) / 1000) });
    });
  });
}
const FAILURE = [/\bFAIL\b/, /\bERROR:/, /\b(Timeout|TimeoutError)\b.*exceeded/, /\b\w*Error\b:/, /^\s*at .*tests\//];
function firstFailure(out) {
  const lines = out.split('\n').map((l) => l.trim()).filter(Boolean);
  for (const re of FAILURE) { const l = lines.find((x) => re.test(x)); if (l) return l; }
  return lines[lines.length - 1] || '(no output)';
}
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });

const results = [];
const report = (row) => { results.push(row); console.log(`  ${row.kind} ${row.label}: ${row.pass ? 'pass' : 'FAIL'} ${row.secs}s${row.pass ? '' : '  ' + row.first}`); return row.pass; };

async function dbRuns() {
  const bin = spawnSync('pg_config', ['--bindir'], { encoding: 'utf8' }).stdout.trim();
  if (!bin || !fs.existsSync(path.join(bin, 'initdb'))) { console.error('test-clock: PostgreSQL server binaries not found (pg_config --bindir)'); return false; }
  const data = path.join(work, 'pg'), clockFile = path.join(work, 'offset'), port = await freePort();
  fs.writeFileSync(clockFile, '0\n'); fs.chmodSync(clockFile, 0o666);
  const init = spawnSync(...pgCmd(`${sh(path.join(bin, 'initdb'))} -D ${sh(data)} -U postgres -A trust --no-sync >/dev/null`), { stdio: 'inherit' });
  if (init.status !== 0) { console.error('test-clock: initdb failed'); return false; }
  const start = spawnSync(...pgCmd(`TR_FAKE_CLOCK_FILE=${sh(clockFile)} LD_PRELOAD=${sh(so)} ${sh(path.join(bin, 'pg_ctl'))} -D ${sh(data)} -l ${sh(path.join(work, 'pg.log'))} -w ` +
    `-o ${sh(`-p ${port} -k ${work} -c listen_addresses= -c fsync=off -c TimeZone=UTC`)} start >/dev/null`), { stdio: 'inherit' });
  if (start.status !== 0) { console.error(`test-clock: the PostgreSQL server did not start (see ${path.join(work, 'pg.log')})`); return false; }
  cleanups.push(() => { spawnSync(...pgCmd(`${sh(path.join(bin, 'pg_ctl'))} -D ${sh(data)} -m immediate stop >/dev/null 2>&1`)); fs.rmSync(data, { recursive: true, force: true }); });
  console.log(`database: a throwaway server on port ${port} (socket in ${work}), each check starting ${opt.lead.join(' or ')} s before the boundary`);
  let ok = true;
  for (const m of moments) {
    for (const lead of m.after ? [...opt.lead, -1] : opt.lead) {
      const startAt = m.at - Math.round(lead * 1000);
      const label = `${m.name}${lead < 0 ? '+' : ''} (${iso(startAt)})`;
      const env = { PATH: process.env.PATH, PGHOST: work, PGPORT: String(port), PGUSER: 'postgres', TEST_DB: 'tr_clock', TR_CLOCK_FILE: clockFile, TR_CLOCK_AT: `${BigInt(startAt) * 1000000n}` };
      const envs = Object.entries(env).map(([k, v]) => `${k}=${sh(v)}`).join(' ');
      const r = await run(...pgCmd(`cd ${sh(opt.root)} && ${envs} bash supabase/tests/run.sh`), process.env, path.join(logs, `db.${m.name}.${lead < 0 ? 'after' : lead}.log`));
      const pass = r.code === 0 && !/\bFAIL\b/.test(r.out);
      if (!report({ kind: 'db', label, pass, secs: r.secs, first: pass ? '' : firstFailure(r.out).slice(0, 220) })) { ok = false; if (opt.stop) return ok; }
    }
  }
  return ok;
}

async function appRuns() {
  const suites = opt.suites.length ? opt.suites : APP_SUITES;
  const env = Object.assign({}, process.env, { LD_PRELOAD: so });
  if (!env.NODE_PATH) { const g = spawnSync('npm', ['root', '-g'], { encoding: 'utf8' }).stdout.trim(); if (g) env.NODE_PATH = g; }
  console.log(`browser: ${suites.length} suite(s), each starting ${opt.appLead != null ? opt.appLead + ' s' : 'half its last run (30 s the first time)'} before the boundary`);
  const lastSecs = {};
  let ok = true;
  for (const m of moments) {
    for (const s of suites) {
      const f = s.endsWith('.js') ? s : `tests/${s}.js`, name = path.basename(f, '.js');
      let r, tries = 0;
      for (;;) {
        const lead = opt.appLead != null ? opt.appLead : lastSecs[name] ? Math.max(1, lastSecs[name] / 2) : 30;
        const startAt = m.at - Math.round(lead * 1000);
        env.TR_FAKE_OFFSET_NS = String((BigInt(startAt) - BigInt(Date.now())) * 1000000n);
        r = await run(process.execPath, [f], env, path.join(logs, `app.${m.name}.${name}.log`));
        if (r.code !== 0 && /EADDRINUSE|detached|Target page, context or browser has been closed/.test(r.out) && !/\bFAIL\b|AssertionError/.test(r.out) && ++tries <= 1) { await sleep(5000); continue; }
        break;
      }
      lastSecs[name] = r.secs;
      const pass = r.code === 0;
      if (!report({ kind: 'app', label: `${m.name} ${name}`, pass, secs: r.secs, first: pass ? '' : firstFailure(r.out).slice(0, 220) })) { ok = false; if (opt.stop) return ok; }
    }
  }
  return ok;
}

console.log(`test-clock: ${moments.map((m) => `${m.name} (${iso(m.at)}: ${m.what})`).join('; ')}\nlogs: ${logs}`);
let ok = true;
try {
  if (opt.db) ok = (await dbRuns()) && ok;
  if (opt.app && (ok || !opt.stop)) ok = (await appRuns()) && ok;
} finally { cleanup(); }
const failed = results.filter((r) => !r.pass);
console.log(`\ntest-clock: ${results.length - failed.length} of ${results.length} runs passed${failed.length ? '; failed: ' + failed.map((r) => `${r.kind} ${r.label}`).join(', ') : ''}\nlogs: ${logs}`);
process.exit(ok && !failed.length ? 0 : 1);
