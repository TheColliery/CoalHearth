// Run: node --test lib/contained-dir.test.js
// Unit tests for containedOutputDir's self-ignore write (hooks-safety.md §9 note,
// USER 2026-07-27 — the CoalWash ensureSelfIgnore port) via the EXPLICIT-root call
// shape (every case here), so the guard is proven independent of the auto-anchor path.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { containedOutputDir } = require('./contained-dir.js');

function mk() {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-cd-')));
}

test('self-ignore: a fresh journal dir gets a local .gitignore containing "*"', () => {
  const root = mk();
  try {
    const dir = containedOutputDir(undefined, root);
    const gi = path.join(dir, '.gitignore');
    assert.ok(fs.existsSync(gi), 'a .gitignore is written inside the owned output dir');
    assert.strictEqual(fs.readFileSync(gi, 'utf8'), '*\n');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('self-ignore: a second resolve of the same dir does not throw (EEXIST swallowed)', () => {
  const root = mk();
  try {
    containedOutputDir(undefined, root);
    assert.doesNotThrow(() => containedOutputDir(undefined, root));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// CORRECTED 2026-07-27 (main's ruling, station-3 HIGH finding): this test used to
// assert the OPPOSITE — that a custom leaf gets self-ignored. It was wrong, not the
// code: a user-chosen outputDirectory is not a directory CoalHearth exclusively owns,
// so it must never get a blanket `*` either, even a perfectly benign one. The prior
// assertion is also what the guard's fix (allowlist the physically-resolved default,
// see ensureSelfIgnore's header comment) now correctly turns red against — fixing
// THIS test to match the ruling, not patching the code to keep the old test green.
test('self-ignore: a normal custom outputDirectory leaf is NOT self-ignored (main\'s ruling)', () => {
  const root = mk();
  try {
    const dir = containedOutputDir('.claude/custom-ch', root);
    assert.strictEqual(fs.existsSync(path.join(dir, '.gitignore')), false, 'a custom leaf is not CH-exclusively-owned, so it does not get a blanket ignore');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// NOT the CoalWash mistake (hooks-safety.md §9 note): CoalWash's ensureSelfIgnore
// writes directly into ~/.claude itself for its global scope — a dir it does not
// exclusively own. outputDirectory is untrusted (this file's own header); these two
// prove a pathological value can never make CH do the same thing to a dir it does not
// exclusively own. RED-PROOF: drop the guard in containedOutputDir and both go red
// (a `*` .gitignore would appear at the project root / the shared .claude dir).
test('self-ignore GUARD: outputDirectory:"." (== the project root) is never self-ignored', () => {
  const root = mk();
  try {
    const dir = containedOutputDir('.', root);
    assert.strictEqual(dir, root, 'sanity: "." really does resolve to the root itself');
    assert.strictEqual(fs.existsSync(path.join(root, '.gitignore')), false, 'the whole project must never get a blanket .gitignore');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('self-ignore GUARD: outputDirectory:".claude" (the dir other Coal* tools share) is never self-ignored', () => {
  const root = mk();
  try {
    const dir = containedOutputDir('.claude', root);
    assert.strictEqual(dir, path.join(root, '.claude'), 'sanity: ".claude" really does resolve to the shared dir');
    assert.strictEqual(fs.existsSync(path.join(dir, '.gitignore')), false, 'a dir shared with other tools must never get a blanket .gitignore');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// r29cw BUILD 2: beside a .gitignore in the default journal folder that does not keep the folder out of git (other
// bytes, a link, a directory at the name) no journal is written: the folder is refused (null) and the name is left alone.
// Every case here plants the file first, then runs the one call that builds the journal folder.
function journalFolder(root) {
  const dir = path.join(root, '.claude', 'coalhearth');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

test('self-ignore: a planted .gitignore holding "!*" refuses the default folder and is left as it is', () => {
  const root = mk();
  try {
    const dir = journalFolder(root);
    fs.writeFileSync(path.join(dir, '.gitignore'), '!*\n', 'utf8');
    assert.strictEqual(containedOutputDir(undefined, root), null);
    assert.strictEqual(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), '!*\n');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('self-ignore: a planted EMPTY .gitignore refuses the default folder and is left as it is', () => {
  const root = mk();
  try {
    const dir = journalFolder(root);
    fs.writeFileSync(path.join(dir, '.gitignore'), '', 'utf8');
    assert.strictEqual(containedOutputDir(undefined, root), null);
    assert.strictEqual(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), '');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('self-ignore: a LINK at .gitignore refuses the default folder; link and target are unchanged', (t) => {
  const root = mk();
  const outside = mk();
  try {
    const dir = journalFolder(root);
    const target = path.join(outside, 'target.txt');
    fs.writeFileSync(target, 'OUTSIDE-BYTES', 'utf8');
    const gi = path.join(dir, '.gitignore');
    try {
      fs.symlinkSync(target, gi, 'file');
    } catch {
      t.skip('a file symlink needs a privilege on this volume (probe: symlink refused) — the link leg cannot run here');
      return;
    }
    assert.strictEqual(containedOutputDir(undefined, root), null);
    assert.ok(fs.lstatSync(gi).isSymbolicLink(), 'the link is left in place');
    assert.strictEqual(fs.readFileSync(target, 'utf8'), 'OUTSIDE-BYTES', 'the link target is not written through');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('self-ignore: a DIRECTORY at .gitignore refuses the default folder (containedOutputDir returns null)', () => {
  const root = mk();
  try {
    const dir = journalFolder(root);
    fs.mkdirSync(path.join(dir, '.gitignore'));
    assert.strictEqual(containedOutputDir(undefined, root), null, 'a directory at the .gitignore name is not replaced: the journal is off');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// A FIFO at the name: an open for read WITHOUT O_NONBLOCK waits for a writer, so the hook would hang with no
// writer. The open must never wait, and the FIFO is left in place. The child runs with a timeout,
// so a hang fails this leg instead of the suite. Windows has no FIFO at a file name: visible skip there.
test('self-ignore: a FIFO at .gitignore never blocks the open, and refuses the default folder (POSIX)', (t) => {
  const root = mk();
  try {
    const dir = journalFolder(root);
    const gi = path.join(dir, '.gitignore');
    const made = spawnSync('mkfifo', [gi], { timeout: 5000 });
    let madeFifo = false;
    try { madeFifo = fs.lstatSync(gi).isFIFO(); } catch { /* no entry at the name: mkfifo made nothing here */ }
    if (made.error || made.status !== 0 || !madeFifo) {
      t.skip('no FIFO can be made here (mkfifo missing, or no FIFO at a file name on this platform): the FIFO leg cannot run');
      return;
    }
    const script = `const { containedOutputDir } = require(${JSON.stringify(path.join(__dirname, 'contained-dir.js'))});`
      + `const out = containedOutputDir(undefined, ${JSON.stringify(root)});`
      + `process.stdout.write(out === null ? 'NULL' : 'OK');`;
    const r = spawnSync(process.execPath, ['-e', script], { timeout: 5000, encoding: 'utf8' });
    assert.ifError(r.error, 'the child returned: a blocked open is killed at the timeout');
    assert.strictEqual(r.signal, null);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, 'NULL', 'the default folder is refused');
    assert.ok(fs.lstatSync(gi).isFIFO(), 'the FIFO is left in place');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// The tool cannot create its own .gitignore (a read-only folder): mocked on every platform, because a read-only
// directory does not block file creation on Windows. Only the tool's temp name fails; the planted names are written
// before the mock and are not affected.
function failSelfIgnoreCreate(t) {
  const realWrite = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (path.basename(String(file)).startsWith('.gitignore.')) {
      const err = new Error(`EACCES: permission denied, open '${file}'`);
      err.code = 'EACCES';
      throw err;
    }
    return realWrite(file, ...rest);
  });
}

test('self-ignore: an ABSENT .gitignore that cannot be created keeps the journal folder usable (best-effort)', (t) => {
  const root = mk();
  try {
    const dir = journalFolder(root);
    failSelfIgnoreCreate(t);
    const realOpen = fs.openSync; // nor by the exclusive create at the name
    t.mock.method(fs, 'openSync', (file, flags, ...rest) => {
      if (flags === 'wx' && path.basename(String(file)) === '.gitignore') throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
      return realOpen(file, flags, ...rest);
    });
    assert.strictEqual(containedOutputDir(undefined, root), dir, 'the default folder is still used');
    assert.ok(!fs.existsSync(path.join(dir, '.gitignore')), 'no .gitignore was planted and none was created');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('self-ignore: a planted .gitignore refuses the default folder where no temp can be written too (control)', (t) => {
  const root = mk();
  try {
    const dir = journalFolder(root);
    fs.writeFileSync(path.join(dir, '.gitignore'), '!*\n', 'utf8');
    failSelfIgnoreCreate(t);
    assert.strictEqual(containedOutputDir(undefined, root), null, 'a planted name that cannot be replaced: the journal is off');
    assert.strictEqual(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), '!*\n', 'the planted file is left as it was');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('self-ignore control: the tool\'s own "*" file is left alone (its mtime is unchanged on the next resolve)', () => {
  const root = mk();
  try {
    const dir = journalFolder(root);
    const gi = path.join(dir, '.gitignore');
    fs.writeFileSync(gi, '*\n', 'utf8');
    const past = new Date('2001-01-01T00:00:00Z');
    fs.utimesSync(gi, past, past);
    assert.strictEqual(containedOutputDir(undefined, root), dir);
    assert.strictEqual(fs.statSync(gi).mtimeMs, past.getTime(), 'a correct .gitignore is not rewritten');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// A name that starts with two dots is an ordinary name: only a real `..` step leaves the project.
function projectWithGit(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-dots-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.git'));
  return root;
}

test('a configured folder whose name starts with two dots is used', (t) => {
  const root = projectWithGit(t);
  const dir = containedOutputDir('..x', root);
  assert.notStrictEqual(dir, null, 'the folder is used');
  assert.strictEqual(path.basename(dir), '..x');
  assert.ok(fs.existsSync(path.join(root, '..x')), 'it is made inside the project');
});

test('a configured folder that steps out of the project is refused, with and without two dots in its name', (t) => {
  const root = projectWithGit(t);
  const fallback = path.join(root, '.claude', 'coalhearth'); // a refused folder falls back to the default one inside the project
  for (const bad of ['..', '../x', '../..x']) {
    assert.strictEqual(containedOutputDir(bad, root), fallback, `refused, the default is used instead: ${bad}`);
  }
  const outside = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-dots-out-')));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  assert.strictEqual(containedOutputDir(path.join(outside, 'x'), root), fallback, 'refused: an absolute folder outside, the default is used');
});
