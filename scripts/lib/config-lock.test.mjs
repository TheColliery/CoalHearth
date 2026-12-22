// The configure lock by itself: taken and released by name, held by another run, dead by age in both directions, taken over.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { takeConfigLock } from './config-lock.mjs';

function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-config-lock-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'coalhearth.json');
}

test('a lock is taken, and released by its own holder, leaving no file', (t) => {
  const target = sandbox(t);
  const taken = takeConfigLock(target);
  assert.ok(taken.lock, `taken, got ${taken.why}`);
  assert.ok(fs.existsSync(target + '.lock'));
  assert.equal(taken.lock.held(), true);
  taken.lock.release();
  assert.ok(!fs.existsSync(target + '.lock'));
});

test('a lock another run holds is not taken, with no wait', (t) => {
  const target = sandbox(t);
  fs.writeFileSync(target + '.lock', '999999.0123456789abcdef');
  const taken = takeConfigLock(target, { waitMs: 0 });
  assert.equal(taken.why, 'held');
  assert.equal(fs.readFileSync(target + '.lock', 'utf8'), '999999.0123456789abcdef', 'the other run\'s lock is untouched');
});

test('a lock 20 seconds old is not dead; a lock 120 seconds old is', (t) => {
  const target = sandbox(t);
  fs.writeFileSync(target + '.lock', '999999.0123456789abcdef');
  const young = new Date(Date.now() - 20000);
  fs.utimesSync(target + '.lock', young, young);
  assert.equal(takeConfigLock(target, { waitMs: 0 }).why, 'held');
  const old = new Date(Date.now() - 120000);
  fs.utimesSync(target + '.lock', old, old);
  assert.ok(takeConfigLock(target, { waitMs: 0 }).lock, 'taken once dead');
});

test('a lock taken over by another run is seen, and its release leaves the other text in place', (t) => {
  const target = sandbox(t);
  const taken = takeConfigLock(target);
  fs.writeFileSync(target + '.lock', 'another run took it over');
  assert.equal(taken.lock.held(), false);
  taken.lock.release();
  assert.equal(fs.readFileSync(target + '.lock', 'utf8'), 'another run took it over');
});

test('a folder at the lock name is refused at once: not a file', (t) => {
  const target = sandbox(t);
  fs.mkdirSync(target + '.lock');
  const taken = takeConfigLock(target, { waitMs: 0 });
  assert.equal(taken.why, 'not a file');
});

// A dead lock is removed only when this script wrote it: the text <pid>.<16 hex>, or empty (a run that ended between the create and the write).
test('a dead lock this script did not write is kept, and the take says why', (t) => {
  const target = sandbox(t);
  fs.writeFileSync(target + '.lock', 'written by something else\n');
  const old = new Date(Date.now() - 120000);
  fs.utimesSync(target + '.lock', old, old);
  const taken = takeConfigLock(target, { waitMs: 0 });
  assert.equal(taken.why, 'not ours');
  assert.ok(fs.existsSync(target + '.lock'), 'the file is left as it was');
});

test('a dead lock with this script text is taken over, as before', (t) => {
  const target = sandbox(t);
  fs.writeFileSync(target + '.lock', '999999.0123456789abcdef');
  const old = new Date(Date.now() - 120000);
  fs.utimesSync(target + '.lock', old, old);
  const taken = takeConfigLock(target, { waitMs: 0 });
  assert.ok(taken.lock, `taken, got ${taken.why}`);
  taken.lock.release();
});

test('an empty dead lock is taken over, as before', (t) => {
  const target = sandbox(t);
  fs.writeFileSync(target + '.lock', '');
  const old = new Date(Date.now() - 120000);
  fs.utimesSync(target + '.lock', old, old);
  const taken = takeConfigLock(target, { waitMs: 0 });
  assert.ok(taken.lock, `taken, got ${taken.why}`);
  taken.lock.release();
});

// A full disk while the lock's own text is written: the file this call made is removed before the error is returned.
test('a lock whose text cannot be written is removed, and no lock is left behind', (t) => {
  const target = sandbox(t);
  const realWrite = fs.writeSync;
  fs.writeSync = () => { const e = new Error('no space left on device'); e.code = 'ENOSPC'; throw e; };
  let taken;
  try {
    taken = takeConfigLock(target, { waitMs: 0 });
  } finally {
    fs.writeSync = realWrite;
  }
  assert.equal(taken.why, 'ENOSPC');
  assert.ok(!fs.existsSync(target + '.lock'), 'no lock file is left');
});

// The look and the read of a dead lock are two steps: a lock swapped for a fresh one between them must not be taken for dead.
test('a dead lock swapped for a fresh one between the look and the read is kept', (t) => {
  const target = sandbox(t);
  const file = target + '.lock';
  fs.writeFileSync(file, '999999.0123456789abcdef');
  const old = new Date(Date.now() - 120000);
  fs.utimesSync(file, old, old);
  const realLstat = fs.lstatSync;
  let swapped = false;
  fs.lstatSync = (p, ...rest) => {
    const st = realLstat(p, ...rest);
    if (!swapped && String(p) === file) {
      swapped = true;
      fs.rmSync(file, { force: true });
      fs.writeFileSync(file, '888888.fedcba9876543210');
    }
    return st;
  };
  let taken;
  try {
    taken = takeConfigLock(target, { waitMs: 0 });
  } finally {
    fs.lstatSync = realLstat;
  }
  assert.equal(taken.why, 'held');
  assert.equal(fs.readFileSync(file, 'utf8'), '888888.fedcba9876543210');
});
