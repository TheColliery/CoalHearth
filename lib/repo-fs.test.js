// Run: node --test lib/repo-fs.test.js
// CWK-137 (R14): the bounded-read primitive, in isolation. The integration cases (the loaders, the journal, the
// snapshot, the hooks) live in scripts/lib/cwk137.test.mjs. A case this volume cannot build (a FIFO, a device, a file
// symlink without privilege) is a capability-PROBED, VISIBLE skip, CI-measured on ubuntu/macOS -- never manufactured.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const R = require('./repo-fs.js');

function mk(t) {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ch-repofs-')));
  t.after(() => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      try { if (fs.lstatSync(p).isSymbolicLink()) { try { fs.unlinkSync(p); } catch { fs.rmdirSync(p); } } } catch { /* gone */ }
    }
    fs.rmSync(d, { recursive: true, force: true });
  });
  return d;
}
function link(target, p, dir) {
  try { fs.symlinkSync(target, p, dir ? (process.platform === 'win32' ? 'junction' : 'dir') : 'file'); return true; } catch { return false; }
}
function mkfifo(p) {
  if (process.platform === 'win32') return false;
  const r = spawnSync('mkfifo', [p]);
  try { return !r.error && r.status === 0 && fs.lstatSync(p).isFIFO(); } catch { return false; }
}
// Record every path opened, and REFUSE (throw) the denied ones so a device is never really read.
function spyOpens(deny) {
  const real = fs.openSync;
  const seen = [];
  fs.openSync = function (p, ...a) {
    if (typeof p === 'string') {
      seen.push(path.resolve(p));
      if (deny.some((d) => path.resolve(d) === path.resolve(p))) { const e = new Error('SPY: refused to open ' + p); e.code = 'ESPY'; throw e; }
    }
    return real.call(this, p, ...a);
  };
  return { seen, restore() { fs.openSync = real; } };
}

test('CWK-137: the bounds are 1 MiB (config), 4 MiB (journal and documents), 1 KiB (stamp) -- scripts/lib/cwk137.test.mjs restates them', () => {
  assert.strictEqual(R.MAX_CONFIG_BYTES, 1024 * 1024);
  assert.strictEqual(R.MAX_JOURNAL_BYTES, 4 * 1024 * 1024);
  assert.strictEqual(R.MAX_DOC_BYTES, 4 * 1024 * 1024);
  assert.strictEqual(R.MAX_STAMP_BYTES, 1024);
});

test('CWK-137: a regular file inside the bound is read; exactly at the bound is read; one byte over is SKIPPED with a reason', (t) => {
  const d = mk(t);
  const f = path.join(d, 'a.txt');
  fs.writeFileSync(f, 'hello');
  assert.deepStrictEqual(R.readRepoText(f, d, 100), { text: 'hello', why: null });
  assert.strictEqual(R.readRepoFileBounded(f, d, 5), 'hello', 'exactly at the bound');
  assert.deepStrictEqual(R.readRepoText(f, d, 4), { text: null, why: 'too-large' }, 'one byte over');
  assert.strictEqual(R.readRepoFileBounded(f, null, 4), null);
});

test('CWK-137: an absent path is "absent", a directory is "dir", an unresolvable root fails CLOSED ("refused")', (t) => {
  const d = mk(t);
  fs.mkdirSync(path.join(d, 'sub'));
  fs.writeFileSync(path.join(d, 'a.txt'), 'x');
  assert.strictEqual(R.readRepoText(path.join(d, 'nope'), d, 10).why, 'absent');
  assert.strictEqual(R.readRepoText(path.join(d, 'sub'), d, 10).why, 'dir');
  assert.strictEqual(R.readRepoText(path.join(d, 'a.txt'), path.join(d, 'no-such-root'), 10).why, 'refused', 'a root that does not resolve contains nothing');
});

test('CWK-137: a read DENIED at the open reports "denied" (EACCES and EPERM both); any other fs error reports "error"', (t) => {
  const d = mk(t);
  const f = path.join(d, 'a.txt');
  fs.writeFileSync(f, 'x');
  const real = fs.openSync;
  try {
    for (const [code, why] of [['EACCES', 'denied'], ['EPERM', 'denied'], ['EBUSY', 'error']]) {
      fs.openSync = function (p, ...a) {
        if (isEntryOf(f, p)) { const e = new Error(code); e.code = code; throw e; }
        return real.call(this, p, ...a);
      };
      assert.strictEqual(R.readRepoText(f, d, 10).why, why, code);
    }
  } finally { fs.openSync = real; }
});

test('CWK-137: the fd re-check -- a path the lstat gate called a regular file is REFUSED when the opened fd is not one', (t) => {
  const d = mk(t);
  const f = path.join(d, 'a.txt');
  fs.writeFileSync(f, 'x');
  const real = fs.fstatSync;
  fs.fstatSync = function (fd, ...a) { const st = real.call(this, fd, ...a); return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { isFile: () => false }); };
  try {
    assert.deepStrictEqual(R.readRepoText(f, d, 10), { text: null, why: 'refused' });
  } finally { fs.fstatSync = real; }
});

test('CWK-137: a directory link (junction) that ESCAPES the root is refused; one that stays inside is refused too since CWK2-037 (the folder pin); root null is not contained', (t) => {
  const d = mk(t);
  const out = mk(t);
  fs.writeFileSync(path.join(out, 'x.txt'), 'outside');
  fs.mkdirSync(path.join(d, 'real'));
  fs.writeFileSync(path.join(d, 'real', 'y.txt'), 'inside');
  if (!link(out, path.join(d, 'esc'), true) || !link(path.join(d, 'real'), path.join(d, 'ok'), true)) {
    t.skip('directory symlink/junction not permitted on this volume (' + process.platform + ')');
    return;
  }
  assert.strictEqual(R.readRepoText(path.join(d, 'esc', 'x.txt'), d, 100).why, 'refused', 'through an escaping link');
  // CWK2-037: this leg used to read 'inside' (a link whose target stays in the root was honoured). The folder pin refuses ANY link on the chain, wherever it points (lib/folder-pin.test.js).
  assert.deepStrictEqual(R.readRepoText(path.join(d, 'ok', 'y.txt'), d, 100), { text: null, why: 'refused' }, 'through a contained link: refused since CWK2-037');
  assert.strictEqual(R.readRepoFileBounded(path.join(d, 'esc', 'x.txt'), null, 100), 'outside', 'root null = no containment (a HOME file)');
});

test('CWK-137: a file symlink that escapes the root is refused', (t) => {
  const d = mk(t);
  const out = mk(t);
  fs.writeFileSync(path.join(out, 'x.txt'), 'outside');
  if (!link(path.join(out, 'x.txt'), path.join(d, 'l.txt'), false)) {
    t.skip('file symlink not permitted on this volume (' + process.platform + ') -- CI-measured on ubuntu/macOS');
    return;
  }
  assert.strictEqual(R.readRepoText(path.join(d, 'l.txt'), d, 100).why, 'refused');
  assert.strictEqual(R.readRepoFileBounded(path.join(d, 'l.txt'), null, 100), 'outside');
});

test('CWK-137: a FIFO is never OPENED (decided at the lstat gate)', (t) => {
  const d = mk(t);
  const p = path.join(d, 'pipe');
  if (!mkfifo(p)) { t.skip('mkfifo unavailable here (' + process.platform + ') -- CI-measured on ubuntu/macOS'); return; }
  const spy = spyOpens([p]);
  try { assert.deepStrictEqual(R.readRepoText(p, d, 100), { text: null, why: 'refused' }); } finally { spy.restore(); }
  assert.deepStrictEqual(spy.seen.filter((q) => q === path.resolve(p)), [], 'never opened');
});

test('CWK-137: /dev/zero (reached directly or through a link) is refused and never OPENED', (t) => {
  const d = mk(t);
  const l = path.join(d, 'z');
  if (!fs.existsSync('/dev/zero') || !link('/dev/zero', l, false)) { t.skip('no /dev/zero or no file symlink here (' + process.platform + ') -- CI-measured on ubuntu/macOS'); return; }
  const spy = spyOpens(['/dev/zero', l]);
  try {
    assert.strictEqual(R.readRepoText('/dev/zero', null, 100).why, 'refused');
    assert.strictEqual(R.readRepoText(l, null, 100).why, 'refused');
  } finally { spy.restore(); }
  assert.deepStrictEqual(spy.seen.filter((q) => q === path.resolve(l) || q === '/dev/zero'), [], 'never opened');
});

// The kind gate on EVERY OS: the stat is injected, so "a FIFO / a device / a link to a device" is decided here without a
// FIFO existing (a Windows box cannot make one). Each case also proves the entry was never OPENED.
function fakeStat(real, over) { return Object.assign(Object.create(Object.getPrototypeOf(real)), real, over); }
// The injected answers are keyed on the entry's GIVEN spelling and its RESOLVED one: the reader asks the resolved path after a realpath, and on a
// runner whose temp folder is an 8.3 short name (or behind a junction) the two spellings differ (r29nz-win). The real realpath is captured at
// load, before any test patches it, so this helper cannot recurse into a fake.
const REAL_REALPATH_NATIVE = fs.realpathSync.native;
function isEntryOf(f, p) {
  return typeof p === 'string' && (path.resolve(p) === path.resolve(f) || path.resolve(p) === REAL_REALPATH_NATIVE.call(fs, f));
}

test('CWK-137: an entry that is not a file, a directory or a link (what a FIFO, device or socket looks like to lstat) is refused and never OPENED', (t) => {
  const d = mk(t);
  const f = path.join(d, 'pipe');
  fs.writeFileSync(f, 'x');
  const realL = fs.lstatSync;
  fs.lstatSync = function (p, ...a) {
    const st = realL.call(this, p, ...a);
    return isEntryOf(f, p) ? fakeStat(st, { isFile: () => false, isDirectory: () => false, isSymbolicLink: () => false, isFIFO: () => true }) : st;
  };
  const spy = spyOpens([f]);
  try { assert.deepStrictEqual(R.readRepoText(f, d, 100), { text: null, why: 'refused' }); } finally { spy.restore(); fs.lstatSync = realL; }
  assert.deepStrictEqual(spy.seen.filter((q) => q === path.resolve(f)), [], 'never opened');
});

test('CWK-137: a link whose target is not a regular file (a link to /dev/zero) is refused and never OPENED', (t) => {
  const d = mk(t);
  const f = path.join(d, 'z');
  fs.writeFileSync(f, 'x');
  const realL = fs.lstatSync;
  const realS = fs.statSync;
  fs.lstatSync = function (p, ...a) {
    const st = realL.call(this, p, ...a);
    return isEntryOf(f, p) ? fakeStat(st, { isSymbolicLink: () => true, isFile: () => false }) : st;
  };
  fs.statSync = function (p, ...a) {
    const st = realS.call(this, p, ...a);
    return isEntryOf(f, p) ? fakeStat(st, { isFile: () => false, isDirectory: () => false }) : st;
  };
  const spy = spyOpens([f]);
  try { assert.deepStrictEqual(R.readRepoText(f, null, 100), { text: null, why: 'refused' }); } finally { spy.restore(); fs.lstatSync = realL; fs.statSync = realS; }
  assert.deepStrictEqual(spy.seen.filter((q) => q === path.resolve(f)), [], 'never opened');
});

// r29nz-win (the CI red, reproduced here): the entry is given THROUGH A JUNCTION, so its given spelling differs from its resolved one, as the 8.3
// short name does on the runner. The fake keyed on the given spelling alone misses the lstat the reader makes on the RESOLVED path.
test('CWK-137 (resolved form): a link to a device, the entry given through a junction, is refused and never OPENED', (t) => {
  const d = mk(t);
  const real = path.join(d, 'real');
  fs.mkdirSync(real);
  fs.writeFileSync(path.join(real, 'z'), 'x');
  const alias = path.join(d, 'alias');
  if (!link(real, alias, true)) return t.skip('a directory junction cannot be made here');
  const given = path.join(alias, 'z');
  const realL = fs.lstatSync;
  const realS = fs.statSync;
  fs.lstatSync = function (p, ...a) {
    const st = realL.call(this, p, ...a);
    return isEntryOf(given, p) ? fakeStat(st, { isSymbolicLink: () => true, isFile: () => false }) : st;
  };
  fs.statSync = function (p, ...a) {
    const st = realS.call(this, p, ...a);
    return isEntryOf(given, p) ? fakeStat(st, { isFile: () => false, isDirectory: () => false }) : st;
  };
  const spy = spyOpens([given]);
  try { assert.deepStrictEqual(R.readRepoText(given, null, 100), { text: null, why: 'refused' }); } finally { spy.restore(); fs.lstatSync = realL; fs.statSync = realS; }
  assert.deepStrictEqual(spy.seen.filter((q) => q === path.resolve(given)), [], 'never opened');
});

test('CWK-137: a dangling link is "absent", a link loop is "refused" (injected: neither can be built portably)', (t) => {
  const d = mk(t);
  const f = path.join(d, 'l');
  fs.writeFileSync(f, 'x');
  const realL = fs.lstatSync;
  const realN = fs.realpathSync.native;
  fs.lstatSync = function (p, ...a) {
    const st = realL.call(this, p, ...a);
    return isEntryOf(f, p) ? fakeStat(st, { isSymbolicLink: () => true, isFile: () => false }) : st;
  };
  try {
    for (const [code, why] of [['ENOENT', 'absent'], ['ELOOP', 'refused']]) {
      fs.realpathSync.native = function (p, ...a) {
        if (isEntryOf(f, p)) { const e = new Error(code); e.code = code; throw e; }
        return realN.call(this, p, ...a);
      };
      assert.strictEqual(R.readRepoText(f, d, 10).why, why, code);
    }
  } finally { fs.lstatSync = realL; fs.realpathSync.native = realN; }
});

// lib/repo-fs.js draws the temp name from crypto.randomBytes, through the module object. A test that holds the next
// names can therefore plant a link at the exact name the next call will pick. Restored by t.after.
function nextTempNames(t, hexes) {
  const crypto = require('node:crypto');
  const real = crypto.randomBytes;
  let i = 0;
  crypto.randomBytes = () => Buffer.from(hexes[Math.min(i++, hexes.length - 1)], 'hex');
  t.after(() => { crypto.randomBytes = real; });
}

test('writeTempExclusive makes a fresh random-named temp, writes it, and returns its name', (t) => {
  const d = mk(t);
  const target = path.join(d, 'x.json');
  const a = R.writeTempExclusive(target, 'one');
  assert.strictEqual(typeof a, 'string', 'the caller is told the temp it made');
  assert.strictEqual(fs.readFileSync(a, 'utf8'), 'one', 'created');
  assert.notStrictEqual(R.writeTempExclusive(target, 'two'), a, 'a second call makes a second name');
});

test('a hard link planted at the exact next random temp name is never written through: EEXIST is thrown, the victim is unchanged, the link is left', (t) => {
  const d = mk(t);
  const out = mk(t);
  const victim = path.join(out, 'victim.txt');
  fs.writeFileSync(victim, 'OUTSIDE');
  const target = path.join(d, 'x.json');
  const NEXT = '1111111111111111';
  nextTempNames(t, [NEXT]);
  const planted = `${target}.${NEXT}.tmp`;
  try { fs.linkSync(victim, planted); } catch { t.skip('hard links not permitted on this volume (' + process.platform + ')'); return; }
  assert.throws(() => R.writeTempExclusive(target, 'three'), (e) => e.code === 'EEXIST', 'a taken name is a failure, never written through');
  assert.equal(fs.readFileSync(victim, 'utf8'), 'OUTSIDE', 'the file the temp name was linked to is untouched');
  assert.ok(fs.existsSync(planted), 'a name this call did not create is left in place');
});

test('a symlink planted at the exact next random temp name is never followed: EEXIST is thrown, the victim is unchanged, the link is left', (t) => {
  const d = mk(t);
  const out = mk(t);
  const victim = path.join(out, 'victim.txt');
  fs.writeFileSync(victim, 'OUTSIDE');
  const target = path.join(d, 'x.json');
  const NEXT = '2222222222222222';
  nextTempNames(t, [NEXT]);
  const planted = `${target}.${NEXT}.tmp`;
  if (!link(victim, planted, false)) { t.skip('symlinks not permitted on this volume (' + process.platform + ')'); return; }
  assert.throws(() => R.writeTempExclusive(target, 'four'), (e) => e.code === 'EEXIST', 'a taken name is a failure, never followed');
  assert.equal(fs.readFileSync(victim, 'utf8'), 'OUTSIDE', 'a symlink is never followed');
  assert.ok(fs.lstatSync(planted).isSymbolicLink(), 'the planted symlink is left in place');
});

test('CWK-137: writeTempExclusive lets any error other than EEXIST propagate to the caller (a missing directory)', (t) => {
  const d = mk(t);
  assert.throws(() => R.writeTempExclusive(path.join(d, 'no-such-dir', 'x.tmp'), 'x'), (e) => e.code === 'ENOENT');
});

// R14 FIXBACK (INSPECT LOW-1, M2; reworked at R14 RED): O_NONBLOCK is the layer that keeps a FIFO swapped in between the lstat and the
// open from blocking the open. No deterministic FIFO is buildable here, so the layer is proven where it is DECIDED: the flags the module
// hands to openSync. The module computes its flags at load, so the test evaluates a FRESH copy of lib/repo-fs.js in which `node:fs` is a
// wrapper whose `constants` is FROZEN and carries a SENTINEL O_NONBLOCK (a bit no real open ever sees, because the wrapper's openSync
// refuses the open itself). Nothing global is written: fs.constants is frozen on POSIX, so a test that assigned to it threw on
// ubuntu/macOS (R14 RED), and the real constant is undefined on Windows, so a check against the real value alone would be a no-op there.
// The wrapper makes the test identical on every OS.
test('CWK-137: the read opens with O_NONBLOCK in its flags (a fresh copy under a frozen sentinel constant; the open itself is refused)', (t) => {
  const d = mk(t);
  const file = path.join(d, 'plain.txt');
  fs.writeFileSync(file, 'x');
  const SENTINEL = 0x40000000;
  const flagsSeen = [];
  const fakeFs = {
    ...fs,
    constants: Object.freeze({ ...fs.constants, O_NONBLOCK: SENTINEL }),
    openSync(p, flags) {
      flagsSeen.push(flags);
      const e = new Error('SPY: refused to open ' + p);
      e.code = 'ESPY';
      throw e;
    },
  };
  assert.strictEqual(Object.isFrozen(fakeFs.constants), true);
  const source = fs.readFileSync(require.resolve('./repo-fs.js'), 'utf8');
  const mod = { exports: {} };
  const fakeRequire = (name) => (name === 'node:fs' || name === 'fs' ? fakeFs : require(name));
  new Function('require', 'module', 'exports', source)(fakeRequire, mod, mod.exports);
  const fresh = mod.exports;
  assert.strictEqual(typeof fresh.readRepoBytes, 'function', 'the fresh copy loaded');
  const r = fresh.readRepoBytes(file, null, 1024);
  assert.strictEqual(flagsSeen.length, 1, 'the file was opened exactly once (and refused by the wrapper)');
  assert.strictEqual(r.why, 'error');
  assert.strictEqual(flagsSeen[0] & SENTINEL, SENTINEL, 'the open carried O_NONBLOCK');
  assert.strictEqual(fresh.REPO_READ_FLAGS & SENTINEL, SENTINEL, 'and so does the exported flag set');
  // And the REAL module, wherever the platform has the constant (POSIX): its flags carry the real O_NONBLOCK.
  if (fs.constants.O_NONBLOCK !== undefined) {
    assert.strictEqual(R.REPO_READ_FLAGS & fs.constants.O_NONBLOCK, fs.constants.O_NONBLOCK, 'the shipped flags carry the real O_NONBLOCK');
  }
});

// A name that starts with two dots is an ordinary child of its folder. Only a real step up (`..` as a path segment) leaves the folder.
test('isContained: a child whose name starts with two dots is inside, and a real step up is outside', () => {
  const root = path.join(os.tmpdir(), 'coalhearth-two-dots-root');
  assert.strictEqual(R.isContained(path.join(root, '..x'), root), true, 'a folder ..x is inside');
  assert.strictEqual(R.isContained(path.join(root, '..x.txt'), root), true, 'a file ..x.txt is inside');
  assert.strictEqual(R.isContained(root, root), true, 'the folder itself is inside');
  assert.strictEqual(R.isContained(path.join(root, '..'), root), false, 'a step up is outside');
  assert.strictEqual(R.isContained(path.join(root, '..', 'x'), root), false, 'a step up and back down is outside');
  assert.strictEqual(R.isContained(path.join(root, '..', '..x'), root), false, 'a sibling named ..x in the parent is outside');
  assert.strictEqual(R.isContained(path.join(os.tmpdir(), 'elsewhere'), root), false, 'another folder is outside');
});
