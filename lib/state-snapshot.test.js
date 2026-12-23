// Run: node --test lib/state-snapshot.test.js
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildStateSnapshot } = require('./state-snapshot');

function tmpDir() {
  // realpath the sandbox: on macOS os.tmpdir() (/var) is a symlink to /private/var,
  // and buildStateSnapshot's lexical path.relative needs cwd and the touched path
  // in the SAME physical form for the relativized assertions to hold. (Windows/
  // Linux tmp has no such symlink, so realpath is a no-op there.)
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-snap-')));
}

test('no task.md / AGENTS.md / git -> all empty defaults, never throws', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.doesNotThrow(() => {
    const snap = buildStateSnapshot(dir);
    assert.strictEqual(snap.status, 'in_progress');
    assert.deepStrictEqual(snap.checklist, []);
    assert.deepStrictEqual(snap.modifiedFiles, []);
    assert.strictEqual(snap.activePlan.goal, '');
    assert.deepStrictEqual(snap.activePlan.nextSteps, []);
    assert.deepStrictEqual(snap.activePlan.constraints, []);
  });
});

test('parses goal + checklist + nextSteps from task.md', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(dir, 'task.md'),
    '## Build the thing\n\n- [x] step one\n- [ ] step two\n* [ ] step three\n'
  );
  const snap = buildStateSnapshot(dir);
  assert.strictEqual(snap.activePlan.goal, 'Build the thing');
  assert.strictEqual(snap.checklist.length, 3);
  assert.strictEqual(snap.checklist[0].status, 'done');
  assert.strictEqual(snap.checklist[1].status, 'todo');
  assert.deepStrictEqual(snap.activePlan.nextSteps, ['step two', 'step three']);
});

test('parses constraints from an AGENTS.md Constraints section', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(dir, 'AGENTS.md'),
    '# Project\n\n## Constraints\n- never touch prod\n- fail-silent hooks\n\n## Other\n- ignored\n'
  );
  const snap = buildStateSnapshot(dir);
  assert.deepStrictEqual(snap.activePlan.constraints, ['never touch prod', 'fail-silent hooks']);
});

// Regression (audit 2026-07-02 HIGH): `\Z` is a literal Z in JS regex, not an
// end-of-input anchor. When Constraints/Working Rules is the LAST section of
// AGENTS.md (a common shape) and no literal "Z" follows, the old lazy body found no
// stop point and the WHOLE match silently failed -> constraints dropped -> the
// resumed agent lost its guardrails. This fixture has NO trailing `##` and NO "Z";
// it FAILS (constraints [] ) on literal-Z and PASSES with the `(?![\s\S])` anchor.
test('parses constraints when the Constraints section is LAST (no trailing ## / no literal Z)', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(dir, 'AGENTS.md'),
    '# Project\n\n## Constraints\n- never touch prod\n- fail-silent hooks\n'
  );
  const snap = buildStateSnapshot(dir);
  assert.deepStrictEqual(snap.activePlan.constraints, ['never touch prod', 'fail-silent hooks']);
});

// Regression (2026-07-31 umbrella governance audit, finding C2): the heading match
// required `\s*$` right after the keyword, so ANY suffix on the heading line (a
// parenthetical, a dash-note, a version tag) breaks the `$` anchor and the whole
// section silently fails to match -> constraints dropped. TheColliery's own
// AGENTS.md heads this section `## Working Rules (every session)` and lost every
// bullet to this exact defect. Fixture mirrors that literal heading.
test('parses constraints when the heading carries a suffix, e.g. "## Working Rules (every session)"', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(dir, 'AGENTS.md'),
    '# Project\n\n## Working Rules (every session)\n- never touch prod\n- fail-silent hooks\n\n## Other\n- ignored\n'
  );
  const snap = buildStateSnapshot(dir);
  assert.deepStrictEqual(snap.activePlan.constraints, ['never touch prod', 'fail-silent hooks']);
});

// Companion negative case for the widened match: a heading where the keyword is not
// the leading phrase (references it, isn't it) must still NOT match — proves the
// widen didn't turn into "contains the word anywhere".
test('does not match a heading that merely mentions Constraints/Working Rules, not IS one', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(dir, 'AGENTS.md'),
    '# Project\n\n## See Working Rules below\n- not real bullets\n'
  );
  const snap = buildStateSnapshot(dir);
  assert.deepStrictEqual(snap.activePlan.constraints, []);
});

// M1 (station-3 findings-back, 2026-07-31): a word-continuation suffix must still
// NOT match — "## Constraintsy stuff" is a heading about something else that merely
// starts with the same letters, not a Constraints section with a suffix. Guards the
// boundary the heading-match's non-word-separator lookahead exists to draw; a
// mutation that deletes the lookahead's guarantee turns this red (verified below).
test('does not match a word-continuation heading, e.g. "## Constraintsy stuff"', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Project\n\n## Constraintsy stuff\n- not real bullets\n');
  const snap = buildStateSnapshot(dir);
  assert.deepStrictEqual(snap.activePlan.constraints, []);
});

// M2 (station-3 findings-back, 2026-07-31, PRIORITY — a regression the suffix widen
// introduced): text.match is non-global, so the FIRST heading satisfying the pattern
// wins. Before requiring a non-word separator after the keyword, "## Constraints
// notes about foo" (an unrelated heading that merely starts with the keyword) was
// itself a match and silently beat the real "## Constraints" section further down —
// the resume block got the DECOY's bullets, no error, no signal. A real heading
// (bare, or keyword directly followed by whitespace+punctuation like "(every
// session)") is required to win over a heading that continues as an ordinary phrase.
test('a decoy heading that merely starts with the keyword does not shadow the real section further down', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(dir, 'AGENTS.md'),
    '# Project\n\n## Constraints notes about foo\n- decoy\n\n## Constraints\n- real\n'
  );
  const snap = buildStateSnapshot(dir);
  assert.deepStrictEqual(snap.activePlan.constraints, ['real']);
});

// modifiedFiles is now accumulated from what the hook OBSERVES (prior journal list
// + the current tool call's file path) — pure fs, NO git spawn (Phoenix #5,
// audit 2026-07-02 MED). These cover the merge: accumulate, dedupe, relativize.
test('modifiedFiles accumulates prior + touched file, relativized under cwd', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const snap = buildStateSnapshot(dir, {
    priorModifiedFiles: ['lib/a.js'],
    touchedFile: path.join(dir, 'src', 'b.js'), // absolute, inside cwd -> relative
  });
  assert.deepStrictEqual(snap.modifiedFiles, ['lib/a.js', path.join('src', 'b.js')]);
});

test('modifiedFiles dedupes a re-touched file and keeps an outside-cwd path absolute', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const again = buildStateSnapshot(dir, {
    priorModifiedFiles: [path.join('src', 'b.js')],
    touchedFile: path.join(dir, 'src', 'b.js'), // same file re-touched -> no dup
  });
  assert.deepStrictEqual(again.modifiedFiles, [path.join('src', 'b.js')]);

  const outside = path.join(os.tmpdir(), 'elsewhere', 'c.js'); // outside cwd -> kept absolute
  const snap = buildStateSnapshot(dir, { priorModifiedFiles: [], touchedFile: outside });
  assert.deepStrictEqual(snap.modifiedFiles, [outside]);
});

test('modifiedFiles shows a file whose name starts with two dots by its path inside the project', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const snap = buildStateSnapshot(dir, { priorModifiedFiles: [], touchedFile: path.join(dir, '..notes.md') });
  assert.deepStrictEqual(snap.modifiedFiles, ['..notes.md']);
});

test('modifiedFiles degrades safely: no opts / junk prior -> empty or filtered, never throws', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.deepStrictEqual(buildStateSnapshot(dir).modifiedFiles, []);
  const snap = buildStateSnapshot(dir, { priorModifiedFiles: ['ok.js', 42, null, ''], touchedFile: undefined });
  assert.deepStrictEqual(snap.modifiedFiles, ['ok.js'], 'non-string prior entries filtered');
});

// Incident E: inFlightAgents accumulates spawn records (prior + this call's spawn),
// dedupes an identical record, and filters junk prior entries. No spawn -> [].
test('inFlightAgents accumulates a spawn onto the prior list, dedupes, filters junk', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.deepStrictEqual(buildStateSnapshot(dir).inFlightAgents, [], 'no spawn / no prior -> empty');

  const s1 = { description: 'A', subagentType: 'x', outputPath: undefined, spawnedAt: '2026-07-02T00:00:00.000Z' };
  const withOne = buildStateSnapshot(dir, { priorInFlightAgents: [], spawn: s1 });
  assert.deepStrictEqual(withOne.inFlightAgents, [s1], 'a spawn is appended');

  const s2 = { description: 'B', subagentType: undefined, outputPath: '/tmp/b', spawnedAt: '2026-07-02T00:01:00.000Z' };
  const withTwo = buildStateSnapshot(dir, { priorInFlightAgents: [s1], spawn: s2 });
  assert.deepStrictEqual(withTwo.inFlightAgents, [s1, s2], 'accumulates onto prior');

  const dupd = buildStateSnapshot(dir, { priorInFlightAgents: [s1], spawn: { ...s1 } });
  assert.deepStrictEqual(dupd.inFlightAgents, [s1], 'an identical record is deduped');

  const filtered = buildStateSnapshot(dir, { priorInFlightAgents: [s1, null, 42, 'x'], spawn: undefined });
  assert.deepStrictEqual(filtered.inFlightAgents, [s1], 'non-object prior entries filtered, no spawn -> just prior');
});

// transcriptPath (resume-GC detection): recorded from the hook payload so the resume block
// can stat it and flag a transcript CC has since garbage-collected. Stored when a non-empty
// string, omitted otherwise so the journal JSON drops it (JSON drops undefined) — the same
// set-or-omit shape as sessionId.
test('transcriptPath is stored when given and omitted from the journal when absent/blank', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const tp = path.join(dir, 'proj', 'x.jsonl');
  assert.strictEqual(buildStateSnapshot(dir, { transcriptPath: tp }).transcriptPath, tp, 'stored when a non-empty string');
  // Absent -> the field must not survive serialization into the journal file.
  assert.strictEqual('transcriptPath' in JSON.parse(JSON.stringify(buildStateSnapshot(dir))), false, 'absent -> dropped from the journal JSON');
  assert.strictEqual(buildStateSnapshot(dir, { transcriptPath: '' }).transcriptPath, undefined, 'blank -> undefined');
});
