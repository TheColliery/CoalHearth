// CWK2-069: the leftover-temp and failed-write paths of writeRepoFile (scripts/lib/repo-fs.mjs), the class CoalMine 02dff20 repaired
// (a raw EEXIST on a leftover `<target>.<pid>.tmp`, a temp left when the write threw). This room's writeTempExclusive replaces the leftover
// instead of refusing it (CWK-137 R14); these legs pin the behaviour so a later edit cannot drop either cure silently.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { writeRepoFile } from './lib/repo-fs.mjs';

function sandbox(t) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ch-repofs-')));
  assert.ok(base.startsWith(fs.realpathSync.native(os.tmpdir()) + path.sep), 'the sandbox must sit under the temp folder');
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  return base;
}

test('CWK2-069 (a): a file at another temp-shaped name beside the target is left exactly as it was; the write succeeds under its own temp name and leaves none of its own', (t) => {
  const dir = sandbox(t);
  const target = path.join(dir, 'config.json');
  // The name the next call does NOT draw (the draw is held at FRESH below), so this file is never a candidate for this call.
  const leftover = `${target}.e5e5e5e5e5e5e5e5.tmp`;
  const real = crypto.randomBytes;
  crypto.randomBytes = () => Buffer.from('d4d4d4d4d4d4d4d4', 'hex');
  t.after(() => { crypto.randomBytes = real; });
  fs.writeFileSync(leftover, 'leftover from an earlier writer');
  writeRepoFile(target, '{"language":"th-TH"}\n', dir);
  assert.equal(fs.readFileSync(target, 'utf8'), '{"language":"th-TH"}\n');
  assert.equal(fs.readFileSync(leftover, 'utf8'), 'leftover from an earlier writer', 'a name this call did not make is never removed');
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.endsWith('.tmp') && n !== path.basename(leftover)), [], 'no temp of its own left behind');
});

test('CWK2-069 (b): a write that throws after its temp exists rethrows the original error, keeps the old target, and leaves no temp', (t) => {
  const dir = sandbox(t);
  const target = path.join(dir, 'config.json');
  fs.writeFileSync(target, 'old\n');
  t.mock.method(fs, 'renameSync', () => {
    const e = new Error('EIO: simulated rename failure');
    e.code = 'EIO';
    throw e;
  });
  assert.throws(() => writeRepoFile(target, 'new\n', dir), (e) => e.code === 'EIO');
  assert.equal(fs.readFileSync(target, 'utf8'), 'old\n', 'the old target must survive a failed rename');
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.endsWith('.tmp')), [], 'no <target>.*.tmp may be left behind');
});

// A stand-in for another platform: the platform name is read at each call, and each rename call is refused by codes(n), where n counts the calls.
function asPlatform(t, platform, codes) {
  const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
  const realRename = fs.renameSync;
  let calls = 0;
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  fs.renameSync = (from, to) => {
    calls += 1;
    const code = codes(calls);
    if (code) {
      const e = new Error(code + ': refused by the stand-in');
      e.code = code;
      throw e;
    }
    return realRename(from, to);
  };
  t.after(() => {
    fs.renameSync = realRename;
    Object.defineProperty(process, 'platform', realPlatform);
  });
  return { count: () => calls };
}

test('on Windows a rename refused twice with EPERM is tried again, and the write lands', (t) => {
  const dir = sandbox(t);
  const target = path.join(dir, 'config.json');
  fs.writeFileSync(target, 'old\n');
  const win = asPlatform(t, 'win32', (n) => (n <= 2 ? 'EPERM' : null));
  assert.equal(writeRepoFile(target, 'new\n', dir), true);
  assert.equal(fs.readFileSync(target, 'utf8'), 'new\n');
  assert.equal(win.count(), 3, 'the rename was called three times');
});

test('on Windows a rename refused for good gives up within about half a second, with the error as before, and leaves the file as it was', (t) => {
  const dir = sandbox(t);
  const target = path.join(dir, 'config.json');
  fs.writeFileSync(target, 'old\n');
  // A clock that only the waits move, so a slow computer changes nothing. Past call 100 the stand-in ends an unbounded loop with another code.
  const win = asPlatform(t, 'win32', (n) => (n > 100 ? 'ENOSPC' : 'EPERM'));
  const realNow = performance.now;
  const realWait = Atomics.wait;
  let clock = 0;
  performance.now = () => clock;
  Atomics.wait = (cell, at, value, ms) => { clock += ms; return 'timed-out'; };
  try {
    assert.throws(() => writeRepoFile(target, 'new\n', dir), (e) => e.code === 'EPERM');
  } finally {
    performance.now = realNow;
    Atomics.wait = realWait;
  }
  assert.equal(clock, 500, 'the waits add up to half a second');
  assert.equal(win.count(), 26, 'one try, and one after each wait');
  assert.equal(fs.readFileSync(target, 'utf8'), 'old\n');
  assert.deepEqual(fs.readdirSync(dir), ['config.json'], 'no temp is left');
});

test('on Windows a rename refused once, while the file changes in that moment, is not written: the check says so and the other bytes stay', (t) => {
  const dir = sandbox(t);
  const target = path.join(dir, 'config.json');
  fs.writeFileSync(target, 'old\n');
  asPlatform(t, 'win32', (n) => (n === 1 ? 'EPERM' : null));
  let asked = 0;
  const stillSame = () => {
    asked += 1;
    fs.writeFileSync(target, 'other\n');
    return false;
  };
  assert.equal(writeRepoFile(target, 'new\n', dir, undefined, stillSame), false);
  assert.equal(asked, 1, 'the check runs before the retry');
  assert.equal(fs.readFileSync(target, 'utf8'), 'other\n', 'the other bytes stay');
  assert.deepEqual(fs.readdirSync(dir), ['config.json'], 'no temp is left');
});

test('on Windows a refusal that is not a busy file is not tried again', (t) => {
  const dir = sandbox(t);
  const target = path.join(dir, 'config.json');
  fs.writeFileSync(target, 'old\n');
  const win = asPlatform(t, 'win32', () => 'ENOSPC');
  assert.throws(() => writeRepoFile(target, 'new\n', dir), (e) => e.code === 'ENOSPC');
  assert.equal(win.count(), 1);
});

test('off Windows a refused rename is not tried again, whatever the code', (t) => {
  const dir = sandbox(t);
  const target = path.join(dir, 'config.json');
  fs.writeFileSync(target, 'old\n');
  const other = asPlatform(t, 'linux', () => 'EPERM');
  assert.throws(() => writeRepoFile(target, 'new\n', dir), (e) => e.code === 'EPERM');
  assert.equal(other.count(), 1);
});

test('on Windows a target made read-only in the refused moment is refused by name before the new try', (t) => {
  const dir = sandbox(t);
  const target = path.join(dir, 'config.json');
  fs.writeFileSync(target, 'old\n');
  t.after(() => { try { fs.chmodSync(target, 0o644); } catch { /* gone */ } });
  asPlatform(t, 'win32', (n) => { if (n !== 1) return null; fs.chmodSync(target, 0o444); return 'EPERM'; });
  assert.throws(() => writeRepoFile(target, 'new\n', dir), /read-only/);
  assert.equal(fs.readFileSync(target, 'utf8'), 'old\n');
});
