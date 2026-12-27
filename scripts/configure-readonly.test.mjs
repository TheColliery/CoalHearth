// configure-readonly.test.mjs -- the 0444 refusal (r29mq Z, T-29mi-D2): a config or backup file the user made read-only is refused BY NAME
// before anything is written to it, and is never replaced. These legs run the real configure.mjs in a temp project with a sandboxed home.
// A POSIX root process ignores the write bit, so the legs that need it skip visibly there. Windows reads the same bit as the read-only
// attribute, so these legs run on every platform.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.resolve(here, 'configure.mjs');
const TMP_ROOT = fs.realpathSync.native(os.tmpdir());
const LEGACY_TEXT = JSON.stringify({ language: 'auto' });
const ROOT_IGNORES_MODE = process.platform !== 'win32' && typeof process.getuid === 'function' && process.getuid() === 0;
const SANDBOXED_KEYS = ['HOME', 'USERPROFILE', 'TEMP', 'TMP', 'TMPDIR', 'CLAUDE_CONFIG_DIR'];
// the printed refusal, one line: FAIL <file>: read-only; nothing was written -- <fix>
const REFUSAL_TAIL = ': read-only; nothing was written -- make the file writable if you mean to change it';

// Makes every file under a folder writable again, so the teardown can remove it (Windows will not unlink a read-only file).
function makeWritable(p) {
  let st;
  try { st = fs.lstatSync(p); } catch { return; }
  if (st.isSymbolicLink()) return; // chmod follows a link: its target is made writable where it stands
  if (st.isDirectory()) for (const e of fs.readdirSync(p)) makeWritable(path.join(p, e));
  try { fs.chmodSync(p, st.isDirectory() ? 0o755 : 0o644); } catch { /* best-effort */ }
}

// A temp folder of the test's own making, removed by its teardown only after checking it resolves under the OS temp root.
function project(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(TMP_ROOT, 'r29mq-proj-')));
  t.after(() => {
    const real = fs.realpathSync.native(dir);
    if (path.dirname(real) === TMP_ROOT && path.basename(real).startsWith('r29mq-proj-')) {
      makeWritable(real);
      fs.rmSync(real, { recursive: true, force: true });
    }
  });
  return dir;
}

// Seeds a file the user made read-only: the bytes, then the write bit off.
function readOnly(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  fs.chmodSync(file, 0o444);
}

// Runs configure.mjs in `dir` with HOME, TEMP and CLAUDE_CONFIG_DIR inside `home` (no real config reaches the child).
function run(dir, home, args) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!SANDBOXED_KEYS.includes(k.toUpperCase()) && !/^GIT_/i.test(k)) env[k] = v;
  for (const k of SANDBOXED_KEYS) env[k] = k === 'CLAUDE_CONFIG_DIR' ? path.join(home, '.claude') : home;
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd: dir, encoding: 'utf8', timeout: 60000, killSignal: 'SIGKILL', env: { ...env, NODE_OPTIONS: '--max-old-space-size=2048' },
  });
  assert.equal(r.error, undefined, 'the child ran');
  assert.equal(r.signal, null, 'the child was not killed');
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

const refusalLines = (out, file) => out.split(/\r?\n/).filter((l) => l.startsWith('FAIL ') && l.includes(file) && l.includes(REFUSAL_TAIL));

test('a project config the user made read-only is refused by name, is not replaced, and keeps its mode', (t) => {
  if (ROOT_IGNORES_MODE) return t.skip('a root process on POSIX ignores the write bit, so the refusal cannot be exercised here');
  const dir = project(t);
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const file = path.join(dir, '.claude', 'coal', 'coalhearth.json');
  readOnly(file, '{"language":"th"}\n');
  const r = run(dir, home, ['--language', 'auto']);
  assert.equal(r.status, 1, r.out);
  assert.equal(refusalLines(r.out, file).length, 1, 'one FAIL line names the file and the fix:\n' + r.out);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"language":"th"}\n', 'the bytes are unchanged');
  assert.equal(fs.statSync(file).mode & 0o222, 0, 'the write bit is still off: the file was not replaced');
});

test('a global config the user made read-only is refused by name, is not replaced, and keeps its mode', (t) => {
  if (ROOT_IGNORES_MODE) return t.skip('a root process on POSIX ignores the write bit, so the refusal cannot be exercised here');
  const dir = project(t);
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const file = path.join(home, '.claude', '.coalhearth.json');
  readOnly(file, '{"language":"th"}\n');
  const r = run(dir, home, ['--global', '--language', 'auto']);
  assert.equal(r.status, 1, r.out);
  assert.equal(refusalLines(r.out, file).length, 1, 'one FAIL line names the global file and the fix:\n' + r.out);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"language":"th"}\n', 'the bytes are unchanged');
  assert.equal(fs.statSync(file).mode & 0o222, 0, 'the write bit is still off: the file was not replaced');
});

test('a read-only earlier backup refuses the migration before the new home is written, and the legacy file stays where it is', (t) => {
  if (ROOT_IGNORES_MODE) return t.skip('a root process on POSIX ignores the write bit, so the refusal cannot be exercised here');
  const dir = project(t);
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const legacy = path.join(dir, '.coalhearth.json');
  const bak = legacy + '.bak';
  const newHome = path.join(dir, '.claude', 'coal', 'coalhearth.json');
  fs.writeFileSync(legacy, LEGACY_TEXT);
  readOnly(bak, 'EARLIER BACKUP');
  const r = run(dir, home, ['--language', 'th']);
  assert.equal(r.status, 1, r.out);
  assert.equal(refusalLines(r.out, bak).length, 1, 'one FAIL line names the backup and the fix:\n' + r.out);
  assert.equal(fs.existsSync(newHome), false, 'the new home is NOT written: the refusal comes before any write');
  assert.equal(fs.readFileSync(legacy, 'utf8'), LEGACY_TEXT, 'the legacy file is still where it was, with its bytes');
  assert.equal(fs.readFileSync(bak, 'utf8'), 'EARLIER BACKUP', 'the read-only backup is untouched');
});

// r29mq F3 (the reviewer's bounce): a MALFORMED config the user made read-only. The malformed branch wrote its .bak first, then the config write was
// refused with "nothing was written", which was false. Every target is checked before the first write, so nothing is written at all.
test('a malformed config the user made read-only is refused before any backup is written: no .bak, bytes and mode unchanged, the sentence, exit 1', (t) => {
  if (ROOT_IGNORES_MODE) return t.skip('a root process on POSIX ignores the write bit, so the refusal cannot be exercised here');
  const dir = project(t);
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const file = path.join(dir, '.claude', 'coal', 'coalhearth.json');
  const malformed = '{ "language": "auto", ';
  readOnly(file, malformed);
  const r = run(dir, home, ['--language', 'th']);
  assert.equal(r.status, 1, r.out);
  assert.equal(fs.existsSync(file + '.bak'), false, 'no .bak is written before the refusal:\n' + r.out);
  assert.equal(refusalLines(r.out, file).length, 1, 'one FAIL line names the file and the fix:\n' + r.out);
  assert.equal(fs.readFileSync(file, 'utf8'), malformed, 'the bytes are unchanged');
  assert.equal(fs.statSync(file).mode & 0o222, 0, 'the write bit is still off: the file was not replaced');
});

test('a target that cannot be inspected is refused with advice about the file, never the folder', async () => {
  const mod = await import(pathToFileURL(path.resolve(here, 'lib', 'repo-fs.mjs')).href);
  assert.equal(typeof mod.refuseIfReadOnly, 'function', 'refuseIfReadOnly is exported');
  // the name is never created: a NUL in it makes lstat throw whether or not anything sits there. The folder name is "folders" so the path
  // holds that word on every box, as macOS's temp root does (/private/var/folders/...).
  const bad = path.join(TMP_ROOT, 'folders', 'r29mq-bad\u0000name.json');
  let caught = null;
  try { mod.refuseIfReadOnly(bad); } catch (e) { caught = e; }
  assert.ok(caught, 'the target is refused, not treated as absent');
  assert.match(caught.message, /: it could not be inspected \(/, caught.message);
  assert.match(caught.message, /nothing was written/, caught.message);
  assert.match(caught.message, /check that file by hand/, caught.message);
  // the path is the message's own subject and may hold "folders" (macOS's temp root does): the advice is what is checked, with the path taken out
  const advice = caught.message.split(bad).join('');
  assert.ok(advice.length < caught.message.length, 'the message carries the path it names');
  assert.doesNotMatch(advice, /folder|directory/i, 'the advice names the file, not a folder');
});

// A project config keeps the permission bits of the file it rewrites, and its backup keeps them too.
// Permission bits are not stored on Windows, so these legs skip by name there.
const MODE_SKIP = 'permission bits are not stored on Windows, so the mode is not exercised here';
const modeOf = (file) => fs.statSync(file).mode & 0o777;

test('a malformed project config at 0600 leaves its backup at 0600', (t) => {
  if (process.platform === 'win32') return t.skip(MODE_SKIP);
  const dir = project(t);
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const file = path.join(dir, '.claude', 'coal', 'coalhearth.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{"language": ');
  fs.chmodSync(file, 0o600);
  const r = run(dir, home, ['--language', 'auto']);
  assert.equal(r.status, 1, r.out); // a run that rebuilds a malformed config ends with 1
  assert.equal(modeOf(file + '.bak'), 0o600, 'the backup keeps 0600');
});

test('a good project config at 0600 is still 0600 after a run', (t) => {
  if (process.platform === 'win32') return t.skip(MODE_SKIP);
  const dir = project(t);
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const file = path.join(dir, '.claude', 'coal', 'coalhearth.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{"language":"th"}\n');
  fs.chmodSync(file, 0o600);
  const r = run(dir, home, ['--language', 'auto']);
  assert.equal(r.status, 0, r.out);
  assert.equal(modeOf(file), 0o600, 'the rewritten config keeps 0600');
});

test('an old config at 0600 moved to the new name is 0600 there', (t) => {
  if (process.platform === 'win32') return t.skip(MODE_SKIP);
  const dir = project(t);
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const legacy = path.join(dir, '.coalhearth.json');
  fs.writeFileSync(legacy, LEGACY_TEXT);
  fs.chmodSync(legacy, 0o600);
  const r = run(dir, home, ['--language', 'auto']);
  assert.equal(r.status, 0, r.out);
  assert.equal(modeOf(path.join(dir, '.claude', 'coal', 'coalhearth.json')), 0o600, 'the new config keeps 0600');
});

test('an old config at 0400 moved to the new name is one its owner can write', (t) => {
  if (process.platform === 'win32') return t.skip(MODE_SKIP);
  const dir = project(t);
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const legacy = path.join(dir, '.coalhearth.json');
  fs.writeFileSync(legacy, LEGACY_TEXT);
  fs.chmodSync(legacy, 0o400);
  const r = run(dir, home, ['--language', 'auto']);
  assert.equal(r.status, 0, r.out);
  const now = modeOf(path.join(dir, '.claude', 'coal', 'coalhearth.json'));
  assert.equal(now & 0o200, 0o200, 'the owner can write the new config (mode ' + now.toString(8) + ')');
});

// A stand-in for Windows, loaded before configure.mjs: the first rename is refused, and in that moment another process writes the config.
const BUSY_STAND_IN = [
  "const fs = require('node:fs');",
  "Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });",
  "const realRename = fs.renameSync; let calls = 0;",
  "fs.renameSync = function (from, to) {",
  "  calls += 1;",
  "  if (calls === 1) {",
  "    fs.writeFileSync(process.env.PC_TARGET, 'other');",
  "    const e = new Error('EPERM: busy'); e.code = 'EPERM'; throw e;",
  "  }",
  "  return realRename.call(fs, from, to);",
  "};",
].join('\n');

for (const [what, before, kept, words] of [
  ['a config', '{"language":"th"}\n', ['coalhearth.json'], /changed while this ran; re-run; nothing was written\./],
  ['a malformed config', '{"language": ', ['coalhearth.json', 'coalhearth.json.bak'], /changed while this ran; re-run; nothing was written but the backup\./],
]) test(`${what} another process writes in the moment a refused rename is tried again is not written over: the run says so, exits 1, and the other bytes stay`, (t) => {
  const dir = project(t);
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const file = path.join(dir, '.claude', 'coal', 'coalhearth.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, before);
  const preload = path.join(dir, 'busy-stand-in.cjs');
  fs.writeFileSync(preload, BUSY_STAND_IN);
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!SANDBOXED_KEYS.includes(k.toUpperCase()) && !/^GIT_/i.test(k)) env[k] = v;
  for (const k of SANDBOXED_KEYS) env[k] = k === 'CLAUDE_CONFIG_DIR' ? path.join(home, '.claude') : home;
  env.PC_TARGET = file;
  const r = spawnSync(process.execPath, ['--require', preload, script, '--language', 'auto'], {
    cwd: dir, encoding: 'utf8', timeout: 60000, killSignal: 'SIGKILL', env: { ...env, NODE_OPTIONS: '--max-old-space-size=2048' },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 1, out);
  assert.match(out, words, out);
  assert.equal(fs.readFileSync(file, 'utf8'), 'other', 'the other process bytes stay');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), kept, 'no temp is left');
});

// The same stand-in with one act: at rename PC_AT another program does PC_ACT, and that rename is refused once.
const MOMENT_STAND_IN = [
  "const fs = require('node:fs'), path = require('node:path');",
  "Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });",
  "const realRename = fs.renameSync, realOpen = fs.openSync, realClose = fs.closeSync; let calls = 0;",
  "const file = process.env.PC_TARGET, coal = path.dirname(file), away = process.env.PC_AWAY;",
  "let armed = false; const fds = new Set();",
  "const acts = {",
  "  backupGone: () => fs.unlinkSync(file + '.bak'),",
  "  backupOther: () => fs.writeFileSync(file + '.bak', 'theirs'),",
  "  lockTaken: () => fs.writeFileSync(file + '.lock', '1.0123456789abcdef'),",
  "  folderAway: () => { realRename.call(fs, coal, away); fs.symlinkSync(away, coal, 'junction'); },",
  "  seenOnce: () => { fs.writeFileSync(file, 'other'); armed = true; },",
  "};",
  // seenOnce: the new home appears, is read once, and is gone again before anything else looks
  "fs.openSync = function (p, ...rest) { const fd = realOpen.call(fs, p, ...rest); if (armed && path.resolve(String(p)) === path.resolve(file)) fds.add(fd); return fd; };",
  "fs.closeSync = function (fd) { realClose.call(fs, fd); if (fds.delete(fd)) { armed = false; fs.unlinkSync(file); } };",
  "fs.renameSync = function (from, to) {",
  "  calls += 1;",
  "  if (calls === Number(process.env.PC_AT)) { acts[process.env.PC_ACT](); const e = new Error('EPERM: busy'); e.code = 'EPERM'; throw e; }",
  "  return realRename.call(fs, from, to);",
  "};",
].join('\n');

// Runs configure in a project of its own; `config` or `legacy` is the text it starts with.
function moment(t, { config = null, legacy = null, act, at }) {
  const dir = project(t);
  const home = path.join(dir, 'home'), proj = path.join(dir, 'proj'), away = path.join(dir, 'away');
  const file = path.join(proj, '.claude', 'coal', 'coalhearth.json');
  fs.mkdirSync(home);
  fs.mkdirSync(path.join(proj, '.git'), { recursive: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (config !== null) fs.writeFileSync(file, config);
  if (legacy !== null) fs.writeFileSync(path.join(proj, '.coalhearth.json'), legacy);
  const preload = path.join(dir, 'moment-stand-in.cjs');
  fs.writeFileSync(preload, MOMENT_STAND_IN);
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!SANDBOXED_KEYS.includes(k.toUpperCase()) && !/^GIT_/i.test(k)) env[k] = v;
  for (const k of SANDBOXED_KEYS) env[k] = k === 'CLAUDE_CONFIG_DIR' ? path.join(home, '.claude') : home;
  Object.assign(env, { PC_TARGET: file, PC_AWAY: away, PC_ACT: act, PC_AT: String(at), NODE_OPTIONS: '--max-old-space-size=2048' });
  const r = spawnSync(process.execPath, ['--require', preload, script, '--language', 'auto'], { cwd: proj, env, encoding: 'utf8', timeout: 60000, killSignal: 'SIGKILL' });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), file, away, proj };
}
const text = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
const BROKEN = '{"language": ';

for (const [what, act] of [['removed', 'backupGone'], ['written by another program', 'backupOther']]) test(`a backup ${what} while the config write waits: the config keeps its bytes, the run names the backup and exits 1`, (t) => {
  const r = moment(t, { config: BROKEN, act, at: 2 });
  assert.equal(r.status, 1, r.out);
  assert.equal(text(r.file), BROKEN, r.out);
  assert.match(r.out, /coalhearth\.json\.bak changed while this ran; re-run; nothing was written\./, r.out);
});

test('another backup saved while the backup write waits is replaced, and the message says so', (t) => {
  const r = moment(t, { config: BROKEN, act: 'backupOther', at: 1 });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /\(replaced an earlier backup\)/, r.out);
  assert.equal(text(r.file + '.bak'), BROKEN, r.out);
});

for (const [what, config] of [['the config', '{"language":"th"}\n'], ['the backup', BROKEN]]) test(`another run's lock put there while the write of ${what} waits: nothing is written and the run exits 1`, (t) => {
  const r = moment(t, { config, act: 'lockTaken', at: 1 });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /lock on .* was taken over\. Nothing was written\./, r.out);
  assert.equal(text(r.file), config, r.out);
  assert.equal(text(r.file + '.bak'), null, r.out);
});

test('a config folder that leads elsewhere by the time of the new try gets no new config', (t) => {
  const r = moment(t, { act: 'folderAway', at: 1 });
  assert.equal(r.status, 1, r.out);
  assert.equal(text(path.join(r.away, 'coalhearth.json')), null, r.out);
});

test('a config folder that leads elsewhere by the time of the new try gets no backup', (t) => {
  const r = moment(t, { config: BROKEN, act: 'folderAway', at: 1 });
  assert.equal(r.status, 1, r.out);
  assert.equal(text(path.join(r.away, 'coalhearth.json.bak')), null, r.out);
  assert.equal(text(path.join(r.away, 'coalhearth.json')), BROKEN, r.out);
});

test('the refusal names the file the look found changed, not what a later read finds', (t) => {
  const r = moment(t, { legacy: LEGACY_TEXT, act: 'seenOnce', at: 1 });
  assert.equal(r.status, 1, r.out);
  assert.ok(r.out.includes(r.file + ' changed while this ran'), r.out);
});
