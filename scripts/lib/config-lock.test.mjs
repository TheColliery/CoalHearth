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
  fs.writeFileSync(target + '.lock', 'x');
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
