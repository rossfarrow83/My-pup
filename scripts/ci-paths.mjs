#!/usr/bin/env node
/* Which test jobs a change can affect (docs/ci.md). The "changes" job of .github/workflows/tests.yml runs this with the
   files a push or pull request changed; the other jobs run or skip on its answers. When in doubt, everything runs.

     node scripts/ci-paths.mjs [--files <file>] [--github-output]

   Reads the changed paths (one per line) from --files or standard input. "*" alone (or no list at all, an unknown
   event, a first push) means "everything". Prints the answers as name=true|false lines, and with --github-output
   also appends them to $GITHUB_OUTPUT.

   The answers:
     browser      the app and accessibility jobs (the browser suites, and the unit tests in the app jobs). Off only
                  when every changed file is one nothing they run can read: docs/** and Markdown outside www/ and tests/, other workflows than
                  tests.yml, supabase/tests/**, tests/integration/** and worker/** (the Worker jobs and the
                  integration job test those); except files a browser suite (or a script one runs) names in its
                  code, which keep them on - for example docs/analytics.md, docs/legal-review-list.md,
                  supabase/migrations/, deploy/app-links.json, and all of worker/ (tests/pages.js checks that the
                  privacy page names every outside service the Workers' code uses).
     integration  the integration job: as browser, or anything under supabase/, worker/ or tests/integration/.
     database     the database rules job: anything under supabase/, or scripts/loadtest/ (supabase/tests/
                  launch_scale_check.sql seeds with scripts/loadtest/seed.sql), or scripts/byhand/bundle.mjs and the
                  provisioning helpers it uses (supabase/tests/bundle.sh builds the SQL Editor bundle with them).
     worker_<w>   each Worker job: anything under worker/<w>/ or worker/shared/, or any file its code imports or reads
                  outside its folder (found by following its relative paths, e.g. www/brand.json, www/content/en/
                  prices.json, www/js/app/features/qa/screen.js and what that imports).
   The lint and structure job ("checks") always runs, so a docs-only push still checks the wording, the
   content lint and the generated files. A change to the test set-up itself (tests.yml, scripts/ci-*.mjs,
   scripts/ci-test.sh, tests/ci-timings.json, tests/lib/ci-shard.js, the root package files) runs everything. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WORKERS = ['ask', 'payments', 'email', 'insurer', 'push'];

/* Files whose change runs everything. */
const CI_FILES = [/^\.github\/workflows\/tests\.yml$/, /^scripts\/ci-[\w-]+\.(mjs|sh)$/, /^tests\/ci-timings\.json$/, /^tests\/lib\/(ci-shard|all-flags-plan)\.js$/, /^package(-lock)?\.json$/];

/* Candidates that no browser suite reads - unless a suite names them (see referencedPaths). */
const BROWSER_INERT = [/^docs\//, /^(?!www\/|tests\/)(.*\/)?[^/]+\.md$/i, /^\.github\/(?!workflows\/tests\.yml$)/, /^supabase\/tests\//, /^worker\//, /^tests\/integration\//];

/* ---------- what the code names ---------- */
const TOP = ['docs', 'supabase', 'worker', 'deploy', 'android', 'ios', 'fastlane', 'security', 'tools', '.github'];
const topRe = TOP.map((d) => d.replace('.', '\\.')).join('|');
/* Quoted paths under the folders above ('docs/analytics.md', "supabase/migrations/0014_x.sql", `worker/${w}` -> worker/),
   path.join pieces ('supabase', 'migrations' -> supabase/migrations; 'docs' alone -> docs/), and quoted root Markdown
   files ("CHANGELOG.md"). */
export function referencedPaths(source) {
  const out = new Set();
  let m;
  const lit = new RegExp(`['"\`]((?:${topRe})\\/[^'"\`$\\s]*)`, 'g');
  while ((m = lit.exec(source))) out.add(m[1]);
  const join = new RegExp(`['"\`](${topRe})['"\`]((?:\\s*,\\s*['"\`][^'"\`$\\s]+['"\`])+)`, 'g');
  while ((m = join.exec(source))) out.add([m[1], ...[...m[2].matchAll(/['"`]([^'"`]+)['"`]/g)].map((x) => x[1])].join('/'));
  /* a folder as a path.join piece followed by a variable or nothing: the whole folder (path.join(REPO, 'worker', w)) */
  const bare = new RegExp(`join\\([^;()]*?['"\`](${topRe})['"\`]\\s*(\\)|,(?!\\s*['"\`]))`, 'g');
  while ((m = bare.exec(source))) out.add(`${m[1]}/`);
  const md = /['"`]([\w.-]+\.md)['"`]/g;
  while ((m = md.exec(source))) out.add(m[1]);
  return out;
}

/* A changed file matches a referenced path when it is that file or lies under it. */
export const covers = (ref, file) => file === ref || file.startsWith(ref.endsWith('/') ? ref : ref + '/');

const walk = (dir, re) => {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(f, re)); else if (re.test(e.name)) out.push(f);
  }
  return out;
};

/* What the app and accessibility jobs run and what that uses: every tests/ file their steps name in
   .github/workflows/tests.yml (globs such as tests/sim/*.test.mjs included), the suites tests/a11y.js runs (its
   SUITES), tests/lib/**, and the scripts those name (scripts/x.mjs, directly or through npm run, followed through the
   scripts they name in turn). The checks job's own tests (content lint, the CI tools) do not count: it always runs. */
export function appJobFiles(root = ROOT) {
  const yml = fs.readFileSync(path.join(root, '.github/workflows/tests.yml'), 'utf8');
  const jobs = yml.split(/^ {2}(?=[a-z0-9_-]+:\s*$)/m).filter((j) => /^(app\d*|a11y):/.test(j));
  const out = new Set();
  for (const job of jobs) for (const m of job.matchAll(/\btests\/[\w./*-]+\.m?js\b/g)) {
    const t = m[0];
    if (!t.includes('*')) { out.add(t); continue; }
    const dir = path.dirname(t), re = new RegExp('^' + path.basename(t).replace(/\./g, '\\.').replace(/\*/g, '.*') + '$');
    for (const f of fs.existsSync(path.join(root, dir)) ? fs.readdirSync(path.join(root, dir)) : []) if (re.test(f)) out.add(`${dir}/${f}`);
  }
  const a11y = fs.readFileSync(path.join(root, 'tests/a11y.js'), 'utf8');
  const suites = /const SUITES = (\[[^\]]*\])/.exec(a11y);
  if (suites) for (const n of JSON.parse(suites[1].replace(/'/g, '"'))) out.add(`tests/${n}.js`);
  return [...out].filter((f) => fs.existsSync(path.join(root, f)));
}
export function browserRefs(root = ROOT) {
  const files = [
    ...appJobFiles(root).map((f) => path.join(root, f)),
    ...walk(path.join(root, 'tests', 'lib'), /\.(m?js|cjs)$/),
    ...walk(path.join(root, 'tests', 'sim'), /^helpers\.mjs$/)
  ];
  const refs = new Set(), seen = new Set();
  const npmScripts = (() => { try { return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts || {}; } catch (e) { return {}; } })();
  while (files.length) {
    const f = files.shift();
    if (seen.has(f)) continue;
    seen.add(f);
    const src = fs.readFileSync(f, 'utf8');
    for (const r of referencedPaths(src)) refs.add(r);
    /* npm run <name> (package.json scripts) counts as the script it runs */
    const viaNpm = [...src.matchAll(/npm run (?:-s )?([\w:-]+)|['"`]run['"`]\s*,\s*(?:['"`]-s['"`]\s*,\s*)?['"`]([\w:-]+)['"`]/g)].map((m) => npmScripts[m[1] || m[2]] || '').join('\n');
    for (const m of (src + '\n' + viaNpm).matchAll(/scripts\/([\w-]+\.(?:mjs|js|sh))\b|['"`]scripts['"`]\s*,\s*['"`]([\w-]+\.(?:mjs|js|sh))['"`]/g)) {
      const s = path.join(root, 'scripts', m[1] || m[2]);
      if (fs.existsSync(s) && !/^ci-/.test(path.basename(s))) files.push(s);
    }
  }
  return refs;
}

/* Every repository file a Worker's code reaches outside its own folder: relative paths in worker/<w>/ (src, test,
   scripts, config files), resolved, and followed through the JavaScript and TypeScript files they lead to. */
export function workerDeps(w, root = ROOT) {
  const base = path.join(root, 'worker', w);
  const deps = new Set();
  const seen = new Set();
  const queue = walk(base, /\.(m?[jt]s|json|toml)$/).filter((f) => !/package-lock\.json$/.test(f));
  const resolve = (from, spec) => {
    const p = path.resolve(path.dirname(from), spec);
    for (const c of [p, p + '.ts', p + '.js', p + '.mjs', p + '.json', path.join(p, 'index.ts'), path.join(p, 'index.js')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    return fs.existsSync(p) ? p + '/' : p;
  };
  while (queue.length) {
    const f = queue.shift();
    if (seen.has(f)) continue;
    seen.add(f);
    const src = fs.readFileSync(f, 'utf8');
    const specs = [...src.matchAll(/['"`](\.\.?\/[^'"`$\s]+)['"`]/g)].map((m) => m[1]);
    /* path.join(__dirname or HERE, "..", "..", "www") and the like: the pieces from the file's own folder */
    for (const m of src.matchAll(/join\(\s*(?:__dirname|HERE|DIR|here|dir)\s*((?:,\s*['"`][^'"`$]+['"`]\s*)+)\)/g)) {
      const pieces = [...m[1].matchAll(/['"`]([^'"`$]+)['"`]/g)].map((x) => x[1]);
      if (pieces[0] === '..') specs.push(pieces.join('/'));
    }
    for (const spec of specs) {
      const r = resolve(f, spec);
      const rel = path.relative(root, r.replace(/\/$/, '')) + (r.endsWith('/') ? '/' : '');
      if (rel.startsWith('..')) continue;
      if (!rel.startsWith(`worker/${w}/`)) deps.add(rel);
      if (/\.(m?[jt]s)$/.test(r) && fs.existsSync(r) && !r.includes('node_modules')) queue.push(r);
    }
  }
  return deps;
}

export function context(root = ROOT) {
  return { browserRefs: browserRefs(root), workerDeps: Object.fromEntries(WORKERS.map((w) => [w, workerDeps(w, root)])) };
}

/* ---------- the answers ---------- */
export function classify(files, ctx) {
  const list = (files || []).map((f) => f.trim().replace(/^\.\//, '')).filter(Boolean);
  const all = { browser: true, integration: true, database: true, ...Object.fromEntries(WORKERS.map((w) => [`worker_${w}`, true])) };
  if (!list.length || list.includes('*')) return { ...all, reason: 'no list of changed files: everything runs' };
  const ci = list.find((f) => CI_FILES.some((re) => re.test(f)));
  if (ci) return { ...all, reason: `the test set-up changed (${ci}): everything runs` };
  const refs = [...ctx.browserRefs];
  const named = (f) => refs.some((r) => covers(r, f));
  const browserFile = list.find((f) => !BROWSER_INERT.some((re) => re.test(f)) || named(f));
  const out = {
    browser: !!browserFile,
    database: list.some((f) => f.startsWith('supabase/') || f.startsWith('scripts/loadtest/') || /^scripts\/(byhand\/bundle|provision\/(lib|supabase))\.mjs$/.test(f)),
  };
  out.integration = out.browser || list.some((f) => /^(supabase|worker|tests\/integration)\//.test(f));
  for (const w of WORKERS) {
    const deps = [...(ctx.workerDeps[w] || [])];
    out[`worker_${w}`] = list.some((f) => f.startsWith(`worker/${w}/`) || f.startsWith('worker/shared/') || deps.some((d) => covers(d, f)));
  }
  const on = Object.keys(out).filter((k) => out[k]);
  out.reason = browserFile ? `browser suites: ${browserFile}${list.length > 1 ? ` and ${list.length - 1} more` : ''}` : `no browser suite reads the ${list.length} changed file(s); running: ${on.join(', ') || 'checks only'}`;
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const fi = args.indexOf('--files');
  const text = fi >= 0 ? fs.readFileSync(args[fi + 1], 'utf8') : (process.stdin.isTTY ? '' : fs.readFileSync(0, 'utf8'));
  const res = classify(text.split('\n'), context());
  const lines = Object.entries(res).filter(([k]) => k !== 'reason').map(([k, v]) => `${k}=${v}`);
  console.log(lines.join('\n') + `\nreason: ${res.reason}`);
  if (args.includes('--github-output') && process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, lines.join('\n') + '\n');
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Changed files\n\n${res.reason}\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
