/* The content review tools (scripts/content-review.mjs, scripts/content-sources.mjs): export and import round trip,
   validation errors, the CI check (launch mode, approvals backed by the review log), refresh and the sources report.
   Every test works on a copy of www/content in a temporary folder.
   Run with: node --test tests/content-review.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const REPO = path.join(__dirname, '..');
const SCRIPT = path.join(REPO, 'scripts/content-review.mjs'), SOURCES = path.join(REPO, 'scripts/content-sources.mjs');
const load = () => Promise.all([import(SCRIPT), import(path.join(REPO, 'scripts/review/lib.mjs'))]);

function sandbox(launchMode = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-review-'));
  fs.cpSync(path.join(REPO, 'www/content'), path.join(dir, 'content'), { recursive: true });
  const config = path.join(dir, 'config.js');
  fs.writeFileSync(config, fs.readFileSync(path.join(REPO, 'www/config.js'), 'utf8').replace('launchMode: false', 'launchMode: ' + launchMode));
  return { dir, content: path.join(dir, 'content'), config, out: path.join(dir, 'packs') };
}
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const snapshot = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.json')).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
/* A filled-in copy of a sheet: fill(row) returns the changes for that row, or null to leave it blank. */
function fillSheet(L, src, dest, fill) {
  const { header, rows } = L.sheetObjects(fs.readFileSync(src, 'utf8'));
  const out = [header].concat(rows.map((r) => { const ch = fill(r) || {}; return header.map((h) => (h in ch ? ch[h] : r[h])); }));
  fs.writeFileSync(dest, L.toCsv(out));
  return rows;
}
const unitsOf = async (L, content) => (await L.collect(content)).units;

test('export: a pack and a sheet per area, every item once, with versions and reviewer tags', async () => {
  const [R, L] = await load(); const s = sandbox();
  const r = await R.exportPacks({ content: s.content, out: s.out, date: '2026-12-11' });
  const units = await unitsOf(L, s.content);
  assert.ok(r.packs.length >= 11, 'at least one pack per area');
  for (const f of ['index.html', 'summary.md', 'reviewer-guide.html', 'reviewer-guide.md', 'sources-report.html', 'sheets/for-vet.csv', 'sheets/for-legal.csv', 'briefs/brief-vet.md']) assert.ok(fs.existsSync(path.join(s.out, f)), f);
  const ids = [];
  for (const p of r.packs) {
    assert.ok(fs.existsSync(path.join(s.out, 'packs', p.file + '.html')));
    const { header, rows } = L.sheetObjects(fs.readFileSync(path.join(s.out, 'sheets', p.file + '.csv'), 'utf8'));
    assert.deepEqual(header, L.COLUMNS);
    ids.push(...rows.map((x) => x.id));
  }
  assert.equal(ids.length, units.length, 'every item is in exactly one pack');
  assert.equal(new Set(ids).size, ids.length);
  const lawPacks = r.packs.filter((p) => p.id.startsWith('law-'));
  assert.equal(lawPacks.length, readJson(path.join(s.content, 'en/places.json')).items.length, 'one law pack per place');
  const vet = L.sheetObjects(fs.readFileSync(path.join(s.out, 'sheets/for-vet.csv'), 'utf8')).rows;
  assert.ok(vet.length > 50 && vet.every((x) => x.reviewer_needed.split(' + ').includes('vet')));
  const q = vet.find((x) => x.id === 'question-bank/h1');
  assert.equal(q.correct_answer, 'Grapes and raisins');
  assert.match(q.text, /Which of these is toxic to dogs\?/);
  assert.match(q.version, /^v[0-9a-f]{8}$/);
  const html = fs.readFileSync(path.join(s.out, 'packs', r.packs.find((p) => p.id === 'test').file + '.html'), 'utf8');
  assert.match(html, /question-bank\/h1/);
  assert.match(html, /right answer/);
  assert.match(fs.readFileSync(path.join(s.out, 'briefs/brief-vet.md'), 'utf8'), /\d+ items\*\* tagged \*\*Vet/);
  assert.doesNotMatch(fs.readFileSync(path.join(s.out, 'briefs/brief-legal.md'), 'utf8'), /\{\{/);
  assert.match(r.summary, /Estimated review hours/);
});

test('import round trip: approvals set statuses, the log keeps initials and role only', async () => {
  const [R, L] = await load(); const s = sandbox();
  const r = await R.exportPacks({ content: s.content, out: s.out, date: '2026-12-11' });
  const before = snapshot(s.content);
  const health = r.packs.find((p) => p.id === 'health');
  const filled = path.join(s.dir, 'health-vet.csv');
  const rows = fillSheet(L, path.join(s.out, 'sheets', health.file + '.csv'), filled, (x) => {
    if (!x.reviewer_needed.split(' + ').includes('vet')) return null;
    if (x.id === 'lessons/lesson-7/cards/l7-c4') return { decision: 'change', comment: 'Say how many meals a day, by age.', suggested_source: 'https://example.org/feeding' };
    return { decision: 'Approve' };
  });
  const res = await R.importSheet(filled, { content: s.content, reviewer: 'Dr Jane Smith, BVSc MRCVS', role: 'vet', date: '2026-12-10' });
  assert.deepEqual(res.errors, []);
  const vetRows = rows.filter((x) => x.reviewer_needed.split(' + ').includes('vet'));
  assert.equal(res.entries.length, vetRows.length);
  const units = new Map((await unitsOf(L, s.content)).map((u) => [u.ref, u]));
  const only = units.get('lessons/lesson-7/cards/l7-c2');
  assert.equal(only.status, 'approved'); assert.equal(only.item.reviewer, 'JS (vet)'); assert.equal(only.item.reviewedAt, '2026-12-10');
  const both = units.get('lessons/lesson-7/cards/l7-c1');
  assert.deepEqual(both.roles, ['vet', 'legal']);
  assert.equal(both.status, 'in_review', 'an item that also needs another reviewer is in review, not approved');
  assert.equal(units.get('lessons/lesson-7/cards/l7-c4').status, 'draft', 'a change request sends the item back to draft');
  const log = readJson(path.join(s.content, 'review-log.json'));
  assert.equal(log.items.length, vetRows.length);
  assert.ok(log.items.every((e) => e.reviewer === 'JS (vet)' && e.role === 'vet' && /^v[0-9a-f]{8}$/.test(e.version) && ['draft', 'in_review', 'approved'].includes(e.status)));
  assert.equal(log.items.find((e) => e.decision === 'change').suggestedSource, 'https://example.org/feeding');
  const after = snapshot(s.content);
  assert.doesNotMatch(Object.values(after).join(''), /Jane|Smith|MRCVS/, 'the full name is not stored anywhere in content');
  // only review fields changed in the content files
  const strip = (o) => JSON.stringify(o, (k, v) => (['status', 'reviewer', 'reviewedAt'].includes(k) ? undefined : v));
  for (const f of Object.keys(before).filter((f) => !/review-log/.test(f))) assert.equal(strip(JSON.parse(after[f])), strip(JSON.parse(before[f])), f + ' only changed its review fields');
  const chk = await R.check({ content: s.content, config: s.config });
  assert.deepEqual(chk.errors, [], 'the check passes: every approval is backed by the log');
  assert.ok(chk.coverage.total.approved > 0);
});

test('the import command writes a summary of changes requested, and a dry run writes nothing', async () => {
  const [R, L] = await load(); const s = sandbox();
  const r = await R.exportPacks({ content: s.content, out: s.out, date: '2026-12-11' });
  const filled = path.join(s.dir, 'toilet.csv');
  fillSheet(L, path.join(s.out, 'sheets', r.packs.find((p) => p.id === 'toilet').file + '.csv'), filled, (x) => (x.id === 'lessons/lesson-5/cards/l5-c3' ? { decision: 'change', comment: 'Every hour is too often for an older puppy.', reviewer_name: 'Ann Other', reviewer_role: 'behaviourist', review_date: '09/12/2026' } : null));
  const before = snapshot(s.content);
  const dry = spawnSync(process.execPath, [SCRIPT, 'import', filled, '--content', s.content, '--dry-run', '--no-open'], { encoding: 'utf8' });
  assert.equal(dry.status, 0, dry.stderr);
  assert.deepEqual(snapshot(s.content), before, 'a dry run changes nothing');
  const run = spawnSync(process.execPath, [SCRIPT, 'import', filled, '--content', s.content, '--no-open'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /1 change/);
  const summary = fs.readFileSync(path.join(s.dir, 'toilet-summary.html'), 'utf8');
  assert.match(summary, /Changes requested and rejections \(1\)/);
  assert.match(summary, /Every hour is too often/);
  assert.match(summary, /AO \(behaviourist\)/);
  const e = readJson(path.join(s.content, 'review-log.json')).items[0];
  assert.equal(e.reviewedAt, '2026-12-09', 'a UK date (day first) is read correctly');
});

test('import refuses a sheet with errors and changes nothing', async () => {
  const [R, L] = await load(); const s = sandbox();
  const r = await R.exportPacks({ content: s.content, out: s.out, date: '2026-12-11' });
  const sheet = path.join(s.out, 'sheets', r.packs.find((p) => p.id === 'health').file + '.csv');
  const before = snapshot(s.content);
  const cases = [
    [(x, i) => (i === 0 ? { id: 'lessons/no-such-thing', decision: 'approve' } : null), /no content item has this id/],
    [(x, i) => (i === 0 ? { decision: 'maybe' } : null), /is not approve, change or reject/],
    [(x, i) => (i === 0 ? { decision: 'change', comment: '' } : null), /needs a comment/],
    [(x, i) => (i === 0 ? { decision: 'reject' } : null), /needs a comment/],
    [(x, i) => (i === 0 ? { decision: 'approve', review_date: '2099-01-01' } : null), /in the future/],
    [(x, i) => (i === 0 ? { decision: 'approve', review_date: '31/02/2026' } : null), /is not a date/],
    [(x, i) => (i === 0 ? { decision: 'approve', reviewer_role: 'astrologer' } : null), /is not vet, behaviourist, legal or native/],
    [(x, i) => (i === 0 ? { decision: 'approve', version: '' } : null), /version is empty/],
    [(x, i) => (i === 0 ? { decision: 'approve', suggested_source: 'my notes' } : null), /not a web address/]
  ];
  for (const [fill, rx] of cases) {
    let i = 0; const f = path.join(s.dir, 'bad.csv');
    fillSheet(L, sheet, f, (x) => fill(x, i++));
    const res = await R.importSheet(f, { content: s.content, reviewer: 'A Vet', role: 'vet' });
    assert.ok(res.errors.some((e) => rx.test(e)), rx + ' in ' + JSON.stringify(res.errors));
    assert.deepEqual(snapshot(s.content), before, 'nothing written for ' + rx);
  }
  // no reviewer name or role at all
  { let i = 0; const f = path.join(s.dir, 'anon.csv'); fillSheet(L, sheet, f, () => (i++ === 0 ? { decision: 'approve' } : null));
    const res = await R.importSheet(f, { content: s.content });
    assert.ok(res.errors.some((e) => /no reviewer name/.test(e)) && res.errors.some((e) => /no reviewer role/.test(e)), JSON.stringify(res.errors)); }
  // the same item twice for one role
  { const { header, rows } = L.sheetObjects(fs.readFileSync(sheet, 'utf8')); const row = header.map((h) => (h === 'decision' ? 'approve' : rows[0][h]));
    const f = path.join(s.dir, 'dup.csv'); fs.writeFileSync(f, L.toCsv([header, row, row]));
    const res = await R.importSheet(f, { content: s.content, reviewer: 'A Vet', role: 'vet' });
    assert.ok(res.errors.some((e) => /appears twice/.test(e)), JSON.stringify(res.errors)); }
  // a sheet without the version column
  { const f = path.join(s.dir, 'nover.csv'); fs.writeFileSync(f, 'id,decision\r\nlessons/lesson-7/cards/l7-c1,approve\r\n');
    const res = await R.importSheet(f, { content: s.content, reviewer: 'A Vet', role: 'vet' });
    assert.ok(res.errors.some((e) => /no "version" column/.test(e)), JSON.stringify(res.errors)); }
  // a cut-off file
  { const f = path.join(s.dir, 'cut.csv'); fs.writeFileSync(f, 'id,decision,version\r\n"lessons/lesson-7,approve');
    const res = await R.importSheet(f, { content: s.content, reviewer: 'A Vet', role: 'vet' });
    assert.ok(res.errors.some((e) => /quoted cell/.test(e)), JSON.stringify(res.errors)); }
  const cli = spawnSync(process.execPath, [SCRIPT, 'import', path.join(s.dir, 'anon.csv'), '--content', s.content, '--no-open'], { encoding: 'utf8' });
  assert.equal(cli.status, 1); assert.match(cli.stderr, /Not imported/);
  assert.deepEqual(snapshot(s.content), before);
});

test('rows for items changed since the sheet was made are skipped, and a decision outside the role only comments', async () => {
  const [R, L] = await load(); const s = sandbox();
  const r = await R.exportPacks({ content: s.content, out: s.out, date: '2026-12-11' });
  const lf = path.join(s.content, 'en/lessons.json'), lessons = readJson(lf);
  lessons.items.find((l) => l.n === 7).cards[1].text += ' Edited.';
  L.writeJson(lf, lessons);
  const f = path.join(s.dir, 'health.csv');
  fillSheet(L, path.join(s.out, 'sheets', r.packs.find((p) => p.id === 'health').file + '.csv'), f, (x) => (['lessons/lesson-7/cards/l7-c2', 'lessons/lesson-7/cards/l7-c3', 'lessons/lesson-9/cards/l9-c1'].includes(x.id) ? { decision: 'approve' } : null));
  const res = await R.importSheet(f, { content: s.content, reviewer: 'A Vet', role: 'vet', date: '2026-12-10' });
  assert.deepEqual(res.errors, []);
  assert.equal(res.skipped.length, 1); assert.equal(res.skipped[0].u.ref, 'lessons/lesson-7/cards/l7-c2');
  assert.ok(res.warnings.some((w) => /changed since this sheet was made/.test(w)));
  assert.ok(res.warnings.some((w) => /does not need a vet review/.test(w)), 'lesson 9 is for the behaviourist');
  const units = new Map((await unitsOf(L, s.content)).map((u) => [u.ref, u]));
  assert.equal(units.get('lessons/lesson-7/cards/l7-c2').status, 'draft');
  assert.equal(units.get('lessons/lesson-7/cards/l7-c3').status, 'approved');
  assert.equal(units.get('lessons/lesson-9/cards/l9-c1').status, 'draft');
  assert.equal(res.entries.find((e) => e.ref === 'lessons/lesson-9/cards/l9-c1').decision, 'comment');
});

test('CI check: launch mode fails until every blocking item is approved; approvals must be backed by the log', async () => {
  const [R, L] = await load(); const s = sandbox(true);
  let chk = await R.check({ content: s.content, config: s.config });
  assert.ok(chk.launch && chk.errors.some((e) => /launchMode is on, and \d+ items that block launch are not approved/.test(e)));
  const cli = spawnSync(process.execPath, [SCRIPT, 'check', '--content', s.content, '--config', s.config], { encoding: 'utf8' });
  assert.equal(cli.status, 1); assert.match(cli.stdout, /Content review coverage \(launch mode\)/); assert.match(cli.stderr, /launchMode is on/);
  // every reviewer approves everything for their role
  const r = await R.exportPacks({ content: s.content, out: s.out, date: '2026-12-11' });
  for (const role of Object.keys(r.hoursBy)) {
    const f = path.join(s.dir, role + '.csv');
    fillSheet(L, path.join(s.out, 'sheets', 'for-' + role + '.csv'), f, () => ({ decision: 'approve' }));
    const res = await R.importSheet(f, { content: s.content, reviewer: 'Rev ' + role, role, date: '2026-12-10' });
    assert.deepEqual(res.errors, [], role);
  }
  chk = await R.check({ content: s.content, config: s.config });
  assert.deepEqual(chk.errors, []);
  assert.equal(chk.coverage.total.approved, chk.coverage.total.total, 'everything is approved');
  const ok = spawnSync(process.execPath, [SCRIPT, 'check', '--content', s.content, '--config', s.config], { encoding: 'utf8', env: Object.assign({}, process.env, { GITHUB_STEP_SUMMARY: path.join(s.dir, 'summary.md') }) });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(fs.readFileSync(path.join(s.dir, 'summary.md'), 'utf8'), /\| \*\*All areas\*\* \| 0 \| 0 \| \d+ \| \d+ \| 0 of \d+ \|/);
  // editing approved text without a new review fails the check, refresh puts it back to draft
  const lf = path.join(s.content, 'en/lessons.json'), lessons = readJson(lf);
  lessons.items.find((l) => l.n === 6).cards[0].text = 'Chocolate is fine in small amounts.';
  L.writeJson(lf, lessons);
  chk = await R.check({ content: s.content, config: s.config });
  assert.ok(chk.errors.some((e) => /l6-c1: marked approved, but the review log has no approval of its current text/.test(e)), JSON.stringify(chk.errors.slice(0, 3)));
  const moved = await R.refresh({ content: s.content });
  assert.deepEqual(moved, ['lessons/lesson-6/cards/l6-c1: approved -> draft']);
  chk = await R.check({ content: s.content, config: s.config });
  assert.ok(chk.errors.length === 1 && /1 items that block launch/.test(chk.errors[0]), JSON.stringify(chk.errors));
});

test('CI check: hand-made approvals and full names are refused; coverage is printed with launch mode off', async () => {
  const [R, L] = await load(); const s = sandbox(false);
  const ok = spawnSync(process.execPath, [SCRIPT, 'check', '--content', s.content, '--config', s.config], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /Toilet training\s+\d+\s+0\s+0/);
  assert.match(ok.stdout, /launchMode is off/);
  const launch = spawnSync(process.execPath, [SCRIPT, 'check', '--launch', '--content', s.content, '--config', s.config], { encoding: 'utf8' });
  assert.equal(launch.status, 1, '--launch checks as if launch mode were on');
  const f = path.join(s.content, 'en/game-food.json'), d = readJson(f);
  Object.assign(d.items[0], { status: 'approved', reviewer: 'Jane Smith (vet)', reviewedAt: '2026-12-10' });
  L.writeJson(f, d);
  const chk = await R.check({ content: s.content, config: s.config });
  assert.ok(chk.errors.some((e) => /game-food\/chocolate: reviewer "Jane Smith \(vet\)" must be empty or initials and role/.test(e)));
  assert.ok(chk.errors.some((e) => /game-food\/chocolate: marked approved, but the review log has no approval/.test(e)));
});

test('mark-in-review marks the draft items of chosen packs or roles', async () => {
  const [R, L] = await load(); const s = sandbox();
  const m = await R.markInReview({ content: s.content, role: 'legal', pack: 'law-sco' });
  const units = await unitsOf(L, s.content);
  const sco = units.filter((u) => (u.ref === 'places/sco' || u.ref.startsWith('places/sco/')) && u.roles.includes('legal'));
  assert.equal(m.n, sco.length);
  assert.ok(sco.every((u) => u.status === 'in_review'));
  assert.ok(units.filter((u) => u.ref.startsWith('places/eng/')).every((u) => u.status === 'draft'));
  assert.deepEqual((await R.check({ content: s.content, config: s.config })).errors, []);
});

test('sources report: cited links, named sources without links, and unsourced claims', async () => {
  const [, L] = await load(); const s = sandbox();
  const f = path.join(s.content, 'en/lessons.json'), d = readJson(f);
  d.items[0].cards[1].sources = [{ title: 'PDSA Animal Wellbeing Report', url: 'https://www.pdsa.org.uk/paw' }];
  L.writeJson(f, d);
  const { P, units } = await L.collect(s.content);
  const rep = L.sourcesReport(P, units, []);
  assert.deepEqual(rep.urls.filter((x) => x.refs.some((r) => r.startsWith('lessons/'))).map((x) => [x.url, x.refs]), [['https://www.pdsa.org.uk/paw', ['lessons/lesson-1/cards/l1-c2']]]);
  assert.ok(rep.named.find((x) => x.name === 'Royal Veterinary College').refs.includes('lessons/lesson-2/cards/l2-c3'));
  assert.ok(rep.unsourced.some((x) => x.u.ref === 'places/eng/rules/eng-r1'), 'a rule with a date and no source is listed');
  assert.ok(!rep.unsourced.some((x) => x.u.roles.every((r) => r === 'native')), 'wording-only items are not claims');
  const cli = spawnSync(process.execPath, [SOURCES, '--content', s.content, '--out', path.join(s.dir, 'src')], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /https:\/\/www\.pdsa\.org\.uk\/paw/);
  assert.match(cli.stdout, /Factual claims with no source/);
  assert.ok(fs.existsSync(path.join(s.dir, 'src/sources-report.html')) && fs.existsSync(path.join(s.dir, 'src/sources-report.md')));
  const bad = readJson(f); bad.items[0].cards[1].sources = [{ url: 'http://insecure.example' }]; L.writeJson(f, bad);
  const [R] = await load();
  assert.ok((await R.check({ content: s.content, config: s.config })).errors.some((e) => /sources must be a list/.test(e)));
});

test('helpers: initials, CSV in Excel and European formats, dates', async () => {
  const [, L] = await load();
  assert.equal(L.initials('Dr Jane van der Berg, BVSc MRCVS'), 'JVDB');
  assert.equal(L.initials('JS'), 'JS');
  assert.equal(L.initials('j. smith'), 'JS');
  assert.equal(L.initials(''), '');
  const rows = [['id', 'text'], ['a', 'Comma, "quote" and\nnew line'], ['b', 'Neuchâtel ’ €']];
  assert.deepEqual(L.parseCsv(L.toCsv(rows)), rows);
  assert.deepEqual(L.parseCsv('﻿id;decision\r\nx;approve\r\n'), [['id', 'decision'], ['x', 'approve']], 'semicolons, as saved by Excel in many European languages');
  assert.equal(L.isoDate('2026-1-5'), '2026-01-05');
  assert.equal(L.isoDate('05/01/2026'), '2026-01-05');
  assert.equal(L.isoDate('2026-02-30'), null);
  assert.equal(L.roleOf('Solicitor'), 'legal'); assert.equal(L.roleOf('Behaviorist'), 'behaviourist'); assert.equal(L.roleOf('chef'), '');
  assert.equal(L.decisionOf('Approved'), 'approve'); assert.equal(L.decisionOf('changes requested'), 'change'); assert.equal(L.decisionOf('nope'), null);
});

test('the repository content passes the check; a content file the plan does not know blocks launch until it is mapped', async () => {
  const [R, L] = await load();
  const chk = await R.check({});
  assert.deepEqual(chk.errors, []);
  assert.equal(chk.launch, false, 'launchMode is off in www/config.js until the content is approved');
  const { units } = await L.collect();
  assert.ok(units.filter((u) => u.blocking).length > 250);
  const s = sandbox();
  L.writeJson(path.join(s.content, 'en/sim-new.json'), { type: 'sim-new', version: 1, about: 'test', items: [{ id: 'x1', text: 'Puppies sleep 18 hours a day.', status: 'draft', reviewer: '', reviewedAt: '' }] });
  const c2 = await R.check({ content: s.content, config: s.config });
  assert.ok(c2.warnings.some((w) => /not in the review plan: sim-new/.test(w)), JSON.stringify(c2.warnings));
  const u = (await L.collect(s.content)).units.find((x) => x.file === 'sim-new');
  assert.equal(u.area, 'other'); assert.ok(u.blocking); assert.deepEqual(u.roles, ['vet', 'behaviourist']);
});
