// Run: node --test lib/temp-name.test.js
// The temp-name class (r35a C3, T-35a-3, T-35a-4, T-29tl-4): a write that makes a temp file removes ONLY a temp it created.
// The old names were pid-based (and, for the self-ignore, pid plus a millisecond), so a file a clone or another process
// planted at that exact name was removed by a cleanup that never made it. Each test plants the name the OLD code would
// pick, so the assertion is red there and green once a temp name is random and a cleanup is keyed on its own create.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { HandoffJournal } = require('./handoff-journal.js');
const { containedOutputDir, DEFAULT_OUTPUT_DIR } = require('./contained-dir.js');
const { writeTempExclusive } = require('./repo-fs.js');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-tn-'));
}

test('a planted self-ignore temp name is never removed by containedOutputDir', () => {
  const root = tmpDir();
  const realNow = Date.now;
  const FIXED_MS = 1700000000000;
  try {
    const dir = path.join(root, DEFAULT_OUTPUT_DIR);
    fs.mkdirSync(dir, { recursive: true });
    // The name the old code builds: .gitignore.<pid>.<Date.now() base 36>.tmp. Date.now is held so that name is known.
    const planted = path.join(dir, `.gitignore.${process.pid}.${FIXED_MS.toString(36)}.tmp`);
    fs.writeFileSync(planted, 'planted by someone else');
    Date.now = () => FIXED_MS;
    let returned;
    try { returned = containedOutputDir(undefined, root); } finally { Date.now = realNow; }
    assert.strictEqual((fs.existsSync(planted) ? fs.readFileSync(planted, 'utf8') : null), 'planted by someone else',
      'a name this call did not create is never removed');
    // A folder the call accepts holds its own self-ignore: a verdict of success never rests on a missing file.
    if (returned) {
      const gi = path.join(returned, '.gitignore');
      assert.ok(fs.existsSync(gi) && fs.readFileSync(gi, 'utf8').length > 0,
        'an accepted folder has its own .gitignore, not nothing');
    }
  } finally {
    Date.now = realNow;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a planted journal save temp name is never removed by save()', () => {
  const dir = tmpDir();
  try {
    // The name the old save() built: session_handoff.json.<pid>.tmp.
    const planted = path.join(dir, `session_handoff.json.${process.pid}.tmp`);
    fs.writeFileSync(planted, 'planted by someone else');
    const journal = new HandoffJournal({ outputDirectory: dir }, dir);
    journal.save({ status: 'in_progress', checklist: [], modifiedFiles: [] });
    assert.strictEqual((fs.existsSync(planted) ? fs.readFileSync(planted, 'utf8') : null), 'planted by someone else',
      'a temp name save() did not create is never removed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a failed final rename leaves no temp of its own behind (save reports the failure)', () => {
  const dir = tmpDir();
  try {
    // A folder at the journal's name makes the final rename fail on every attempt; the temp written before it must go.
    fs.mkdirSync(path.join(dir, 'session_handoff.json'));
    const journal = new HandoffJournal({ outputDirectory: dir }, dir);
    assert.strictEqual(journal.save({ status: 'in_progress', checklist: [], modifiedFiles: [] }), false,
      'the failed rename is reported, never a success');
    const leftovers = fs.readdirSync(dir).filter((n) => /^session_handoff\.json\..+\.tmp$/.test(n));
    assert.deepStrictEqual(leftovers, [], 'no temp of its own is left, one per failed attempt');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writeTempExclusive names a fresh temp, writes it, and returns that name', () => {
  const dir = tmpDir();
  try {
    const target = path.join(dir, 'x.json');
    const a = writeTempExclusive(target, 'one');
    const b = writeTempExclusive(target, 'two');
    assert.strictEqual(typeof a, 'string', 'the caller is told the name it made');
    assert.notStrictEqual(a, b, 'two calls never pick the same name');
    assert.strictEqual(fs.readFileSync(a, 'utf8'), 'one');
    assert.strictEqual(fs.readFileSync(b, 'utf8'), 'two');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
