// Run: node --test lib/handoff-lock.test.js
// The journal lock gives up at its deadline. A link at the lock name that points nowhere makes the create report an existing entry
// while the stat reports nothing there; the retry for that case used to run at once, with no deadline check, so the save spun
// until the host killed the hook. The save now returns within its bound, lock-free, and exits 0.
//
// Two legs. The link leg plants a real dangling link, and it runs only where the link gives the pair the retry spins on (a create
// that reports EEXIST and a stat that reports ENOENT); elsewhere it skips, visibly, with the codes it saw. The injected leg makes the
// same two calls report that pair inside the child, so the branch is exercised on every host, Windows included.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { HandoffJournal } = require('./handoff-journal.js');

const JOURNAL_MODULE = path.join(__dirname, 'handoff-journal.js');
const LOCK_NAME = 'session_handoff.json.lock';
const KILL_MS = 10000; // the child is killed past this: a spin would hit it

function tmpDir() {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-lock-')));
}

// A link at `at` that points at a folder which does not exist. A junction needs no privilege on Windows: make the target,
// link to it, then remove the target, which leaves a dangling junction. Returns false when no such link can be made here.
function danglingLinkAt(at, target) {
  try {
    if (process.platform === 'win32') {
      fs.mkdirSync(target);
      fs.symlinkSync(target, at, 'junction');
      fs.rmdirSync(target);
    } else {
      fs.symlinkSync(target, at);
    }
    return fs.lstatSync(at).isSymbolicLink();
  } catch (_) {
    return false;
  }
}

// What the lock's two calls report at `at`: the exclusive create (its code, or 'ok') and the stat (its code, or 'ok').
function codesAt(at) {
  let create = 'ok';
  try { fs.writeFileSync(at, 'probe', { flag: 'wx' }); } catch (e) { create = e.code; }
  let stat = 'ok';
  try { fs.statSync(at); } catch (e) { stat = e.code; }
  return { create, stat };
}

// Runs the journal save in a child with a kill timeout; returns the result and the elapsed time.
function saveInChild(dir, preload) {
  const child = `
    ${preload}
    const { HandoffJournal } = require(process.argv[1]);
    const dir = process.argv[2];
    new HandoffJournal({ outputDirectory: dir }, dir).updateUnderLock(() => ({ status: 'in_progress', checklist: [], modifiedFiles: [] }));
    process.exitCode = 0;
  `;
  const res = spawnSync(process.execPath, ['-e', child, JOURNAL_MODULE, dir], { encoding: 'utf8', timeout: KILL_MS });
  return { res };
}

// The kill is the bound: a spin or a stall hits KILL_MS. No wall-clock figure is asserted, since a loaded machine breaks one.
function assertReturnedWithinBound({ res }) {
  assert.ok(!res.error, `the child did not run: ${res.error && res.error.code}`);
  assert.strictEqual(res.signal, null, `the child was killed at ${KILL_MS} ms (the lock stalled or spun): signal ${res.signal}`);
  assert.strictEqual(res.status, 0, `the child exits 0, got ${res.status}: ${res.stderr}`);
}

test('a save with a dangling link at the lock name returns within its bound and exits 0', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const probe = path.join(dir, 'probe.lock');
  if (!danglingLinkAt(probe, path.join(dir, 'probe-target'))) {
    t.skip('this volume will not make a dangling link here (no junction or symlink)');
    return;
  }
  const seen = codesAt(probe);
  if (!(seen.create === 'EEXIST' && seen.stat === 'ENOENT')) {
    t.skip(`a dangling link here gives create ${seen.create} and stat ${seen.stat}, not the EEXIST and ENOENT pair the retry spins on`);
    return;
  }
  const lock = path.join(dir, LOCK_NAME);
  assert.ok(danglingLinkAt(lock, path.join(dir, 'gone-target')), 'the dangling link at the lock name is planted');
  assertReturnedWithinBound(saveInChild(dir, ''));
});

test('a save whose lock reports an existing entry that cannot be stat\'d returns within its bound and exits 0', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lock = path.join(dir, LOCK_NAME);
  // The same two answers a dangling link gives, injected for the lock path only in the child: the create reports EEXIST and the stat
  // reports ENOENT. Every other call goes to the real fs.
  const preload = `
    const fs = require('node:fs');
    const LOCK = process.argv[3];
    const realWrite = fs.writeFileSync, realStat = fs.statSync;
    fs.writeFileSync = function (p, ...rest) {
      if (String(p) === LOCK) { const e = new Error('EEXIST'); e.code = 'EEXIST'; throw e; }
      return realWrite.call(fs, p, ...rest);
    };
    fs.statSync = function (p, ...rest) {
      if (String(p) === LOCK) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }
      return realStat.call(fs, p, ...rest);
    };
  `;
  const child = saveInChild(dir, preload.replace('process.argv[3]', JSON.stringify(lock)));
  assertReturnedWithinBound(child);
});

// The lock's wait and poll constants (lib/handoff-journal.js: LOCK_WAIT_MS, LOCK_POLL_MS). Not exported, so they are restated here.
const LOCK_WAIT_MS = 500;
const LOCK_POLL_MS = 4;

test('a vanished-lock retry inside its deadline pauses between attempts: one acquire stats the lock about LOCK_WAIT_MS / LOCK_POLL_MS times, not in a spin', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lock = path.join(dir, LOCK_NAME);
  // Same injected answers as the leg above, plus a count of the lock's stat calls, printed to stderr when the child exits.
  const preload = `
    const fs = require('node:fs');
    const LOCK = process.argv[3];
    const realWrite = fs.writeFileSync, realStat = fs.statSync;
    let lockStats = 0;
    fs.writeFileSync = function (p, ...rest) {
      if (String(p) === LOCK) { const e = new Error('EEXIST'); e.code = 'EEXIST'; throw e; }
      return realWrite.call(fs, p, ...rest);
    };
    fs.statSync = function (p, ...rest) {
      if (String(p) === LOCK) { lockStats++; const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }
      return realStat.call(fs, p, ...rest);
    };
    process.on('exit', () => process.stderr.write('LOCK_STATS ' + lockStats + '\\n'));
  `;
  const child = saveInChild(dir, preload.replace('process.argv[3]', JSON.stringify(lock)));
  assertReturnedWithinBound(child);
  const m = /LOCK_STATS (\d+)/.exec(child.res.stderr);
  assert.ok(m, `the child reported its stat count: ${child.res.stderr}`);
  const bound = 2 * (LOCK_WAIT_MS / LOCK_POLL_MS); // 125 polls at 4 ms over 500 ms, with 2x slack
  assert.ok(Number(m[1]) <= bound, `the lock was stat'd ${m[1]} times in one acquire; bound ${bound} (2 x ${LOCK_WAIT_MS} / ${LOCK_POLL_MS})`);
});

// A wall clock that goes back a little at every read, so no compare against it ever comes true, and a held lock whose file time is read from
// that same clock, so its age stays about zero and it is never stale. Only a wait measured on another clock ends.
const CLOCK_STEP_PRELOAD = `
    const fs = require('node:fs');
    const LOCK = process.argv[3];
    const base = Date.now();
    let calls = 0;
    Date.now = () => base - calls++;
    const realStat = fs.statSync;
    fs.statSync = function (p, ...rest) {
      const st = realStat.call(fs, p, ...rest);
      if (String(p) === LOCK) st.mtimeMs = Date.now();
      return st;
    };
`;

test('a held lock under a wall clock that goes back is waited out on the monotonic clock and the save returns', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lock = path.join(dir, LOCK_NAME);
  fs.writeFileSync(lock, '1');
  assertReturnedWithinBound(saveInChild(dir, CLOCK_STEP_PRELOAD.replace('process.argv[3]', JSON.stringify(lock))));
  assert.strictEqual(fs.readFileSync(lock, 'utf8'), '1', 'the held lock was waited out, not stolen');
});

test('the same clock step with Atomics.wait throwing still returns within the bound', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lock = path.join(dir, LOCK_NAME);
  fs.writeFileSync(lock, '1');
  const preload = CLOCK_STEP_PRELOAD.replace('process.argv[3]', JSON.stringify(lock)) + `
    Atomics.wait = () => { throw new Error('no Atomics.wait here'); };
  `;
  assertReturnedWithinBound(saveInChild(dir, preload));
  assert.strictEqual(fs.readFileSync(lock, 'utf8'), '1', 'the held lock was waited out, not stolen');
});

test('a lock dated an hour ahead is stale and taken at once, with no wait', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const j = new HandoffJournal({ outputDirectory: dir }, dir);
  const lock = path.join(dir, LOCK_NAME);
  fs.writeFileSync(lock, '1');
  const ahead = new Date(Date.now() + 3600 * 1000);
  fs.utimesSync(lock, ahead, ahead);
  let sleeps = 0;
  j._sleepSync = () => { sleeps++; };
  const release = j._acquireLock();
  assert.strictEqual(sleeps, 0, 'a future-dated lock is stolen without a poll');
  release();
  assert.ok(!fs.existsSync(lock), 'the taken lock is released');
});

// Both clocks stand still but for the time slept, so a slow machine cannot age the lock. 400 ms and not 500: the wait adds 500, and a lock
// more than 1000 ms old is stale.
for (const [label, offset] of [['ahead', 500], ['back', -400]]) {
  test(`a lock dated ${Math.abs(offset)} ms ${label} is respected: it is polled for the whole wait, not stolen`, (t) => {
    const dir = tmpDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const j = new HandoffJournal({ outputDirectory: dir }, dir);
    const lock = path.join(dir, LOCK_NAME);
    fs.writeFileSync(lock, '1');
    const realNow = Date.now, realPerfNow = performance.now;
    const wall = realNow.call(Date), mono = realPerfNow.call(performance);
    const when = new Date(wall + offset);
    fs.utimesSync(lock, when, when);
    let slept = 0;
    j._sleepSync = (ms) => { slept += ms; };
    Date.now = () => wall + slept;
    performance.now = () => mono + slept;
    let release;
    try { release = j._acquireLock(); } finally { Date.now = realNow; performance.now = realPerfNow; }
    assert.ok(slept >= LOCK_WAIT_MS, `the lock was polled for the whole wait (slept ${slept} ms)`);
    assert.strictEqual(fs.readFileSync(lock, 'utf8'), '1', 'the held lock was not stolen');
    release();
    assert.strictEqual(fs.readFileSync(lock, 'utf8'), '1', 'a lock that was never ours is not removed on release');
  });
}

test('after a steal, the first holder\'s release leaves the second holder\'s lock in place', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const j = new HandoffJournal({ outputDirectory: dir }, dir);
  const lock = path.join(dir, LOCK_NAME);
  const releaseA = j._acquireLock();
  fs.rmSync(lock, { force: true }); // a steal: the first holder's lock is removed out from under it
  const releaseB = j._acquireLock();
  const holderB = fs.readFileSync(lock, 'utf8');
  releaseA();
  assert.strictEqual(fs.readFileSync(lock, 'utf8'), holderB, 'the second holder\'s lock survives the first release');
  releaseB();
  assert.ok(!fs.existsSync(lock), 'the second holder\'s own release removes its lock');
});

test('a normal release removes the lock it wrote', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const j = new HandoffJournal({ outputDirectory: dir }, dir);
  const lock = path.join(dir, LOCK_NAME);
  const release = j._acquireLock();
  assert.ok(fs.existsSync(lock), 'the lock is held');
  release();
  assert.ok(!fs.existsSync(lock), 'released');
});
