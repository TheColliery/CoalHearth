// Run: node --test lib/temp-name.test.js
// The temp-name class: a write that makes a temp file removes ONLY a temp it created. A temp name is random (lib/repo-fs.js),
// so a file planted at the name a call is ABOUT to pick is what these tests hold: each one takes the next name from
// crypto.randomBytes, plants a file there, and asserts the call neither removes nor writes through it.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { HandoffJournal } = require('./handoff-journal.js');
const { containedOutputDir, DEFAULT_OUTPUT_DIR } = require('./contained-dir.js');
const { writeTempExclusive } = require('./repo-fs.js');

const PLANT = 'c3c3c3c3c3c3c3c3';
const FRESH = 'd4d4d4d4d4d4d4d4';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-tn-'));
}

// Holds the names the next calls draw from crypto.randomBytes (lib/repo-fs.js calls it through the module object).
function nextTempNames(t, hexes) {
  const crypto = require('node:crypto');
  const real = crypto.randomBytes;
  let i = 0;
  crypto.randomBytes = () => Buffer.from(hexes[Math.min(i++, hexes.length - 1)], 'hex');
  t.after(() => { crypto.randomBytes = real; });
}

test('a planted self-ignore temp name is never removed by containedOutputDir', (t) => {
  const root = tmpDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, DEFAULT_OUTPUT_DIR);
  fs.mkdirSync(dir, { recursive: true });
  nextTempNames(t, [PLANT]);
  // The self-ignore temp is `.gitignore.<random>.tmp`: the name the next call draws is known, so a file can sit on it.
  const planted = path.join(dir, `.gitignore.${PLANT}.tmp`);
  fs.writeFileSync(planted, 'planted by someone else');
  containedOutputDir(undefined, root);
  assert.strictEqual((fs.existsSync(planted) ? fs.readFileSync(planted, 'utf8') : null), 'planted by someone else',
    'a name this call did not create is never removed');
});

test('a planted journal save temp name is never removed by save(), and save retries under a fresh name', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  nextTempNames(t, [PLANT, FRESH]);
  const planted = path.join(dir, `session_handoff.json.${PLANT}.tmp`);
  fs.writeFileSync(planted, 'planted by someone else');
  const journal = new HandoffJournal({ outputDirectory: dir }, dir);
  assert.strictEqual(journal.save({ status: 'in_progress', checklist: [], modifiedFiles: [] }), true, 'the retry under a fresh name succeeds');
  assert.strictEqual((fs.existsSync(planted) ? fs.readFileSync(planted, 'utf8') : null), 'planted by someone else',
    'a temp name save() did not create is never removed');
});

test('a failed final rename leaves no temp of its own behind (save reports the failure)', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // A folder at the journal's name makes the final rename fail on every attempt; the temp written before it must go.
  fs.mkdirSync(path.join(dir, 'session_handoff.json'));
  const journal = new HandoffJournal({ outputDirectory: dir }, dir);
  assert.strictEqual(journal.save({ status: 'in_progress', checklist: [], modifiedFiles: [] }), false,
    'the failed rename is reported, never a success');
  const leftovers = fs.readdirSync(dir).filter((n) => /^session_handoff\.json\..+\.tmp$/.test(n));
  assert.deepStrictEqual(leftovers, [], 'no temp of its own is left, one per failed attempt');
});

test('writeTempExclusive names a fresh temp, writes it, and returns that name', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const target = path.join(dir, 'x.json');
  const a = writeTempExclusive(target, 'one');
  const b = writeTempExclusive(target, 'two');
  assert.strictEqual(typeof a, 'string', 'the caller is told the name it made');
  assert.notStrictEqual(a, b, 'two calls never pick the same name');
  assert.strictEqual(fs.readFileSync(a, 'utf8'), 'one');
  assert.strictEqual(fs.readFileSync(b, 'utf8'), 'two');
});
