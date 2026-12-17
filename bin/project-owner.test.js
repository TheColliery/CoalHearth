// The owner rule of the project walk, through the real hooks and the CLI: bin/ and plugin/bin/ session-start and
// post-tool-use, scripts/configure.mjs, and the ESM twin of the notice (scripts/lib/config-load.mjs). Each child loads a
// preload from scripts/lib/owner-stand-in.cjs that gives the runner every path except a .git another account owns.
// lib/project-root-owner.test.js holds the unit cells of the walk and the real-owner cells.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const owner = require('../scripts/lib/owner-stand-in.cjs');

const REPO = path.join(__dirname, '..');
const SINGLE_BINS = ['bin', 'plugin/bin'];

// One fixture per cell: base/home is the sandbox home; base/outer holds the config (language ja); base/outer/start is
// the start folder, outside home. `outerGit` adds a .git to outer. The config is the visible setting: a session that
// reads it prints "Language locked to 'ja'".
function layout(t, { outerGit = false } = {}) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-owner-hook-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const home = path.join(base, 'home');
  const outer = path.join(base, 'outer');
  const start = path.join(outer, 'start');
  fs.mkdirSync(home);
  fs.mkdirSync(start, { recursive: true });
  fs.mkdirSync(path.join(outer, '.claude', 'coal'), { recursive: true });
  fs.writeFileSync(path.join(outer, '.claude', 'coal', 'coalhearth.json'), '{"language":"ja"}\n');
  if (outerGit) fs.mkdirSync(path.join(outer, '.git'));
  return { base, home, outer, start, configFile: path.join(outer, '.claude', 'coal', 'coalhearth.json') };
}

// The preload for one child: the runner owns every path, except `theirs` (forward-slash paths owned by uid 2000).
// `spec` may instead drop getuid altogether (hasGetuid: false): no owner can be read.
function preload(t, spec) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-owner-preload-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return owner.preloadOptions(dir, spec);
}

function childEnv(home, ...fragments) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, TEMP: home, TMP: home, TMPDIR: home, CLAUDE_CONFIG_DIR: '' };
  delete env.CLAUDE_PROJECT_DIR;
  return owner.withOptions(env, '--max-old-space-size=2048', ...fragments);
}

function theirsSpec(outer) {
  return { runner: 1000, uids: { [path.join(outer, '.git').split(path.sep).join('/')]: 2000 } };
}

function sessionStart(bin, cwd, env) {
  return spawnSync(process.execPath, [path.join(REPO, bin, 'session-start.js')], { cwd, env, input: '', encoding: 'utf8', timeout: 20000 });
}

function postToolUse(bin, cwd, env, file) {
  const payload = JSON.stringify({ session_id: 'owner-s1', cwd, tool_name: 'Write', tool_input: { file_path: file } });
  return spawnSync(process.execPath, [path.join(REPO, bin, 'post-tool-use.js')], { cwd, env, input: payload, encoding: 'utf8', timeout: 20000 });
}

// The config loader the hooks use, in process, with no owner readable. A session with no output of its own to append
// the language line to prints nothing, so the config is read through the loader here.
function loadedLanguage(cwd, home) {
  const lc = require(path.join(REPO, 'lib', 'load-config.js'));
  const restore = owner.install(fs, { hasGetuid: false });
  try {
    return lc.loadConfig({ cwd, home }).language;
  } finally {
    restore();
  }
}

for (const bin of SINGLE_BINS) {
  test(`${bin}: below a .git another account owns, the config above is not read and the notice names that folder`, (t) => {
    const { home, outer, start } = layout(t, { outerGit: true });
    const env = childEnv(home, preload(t, theirsSpec(outer)));
    const r = sessionStart(bin, start, env);
    assert.strictEqual(r.status, 0);
    assert.match(r.stdout, /NOT READ: .* has a \.git but could not be confirmed as yours, so no config or journal is read from it/);
    assert.ok(r.stdout.includes(outer + ' has a .git'), 'the notice names the folder whose .git was not confirmed');
    assert.doesNotMatch(r.stdout, /Language locked/, 'the config above is not read');
  });

  test(`${bin}: started in the folder above the other account's .git, the config and the notice are the folder's own`, (t) => {
    const { home, outer } = layout(t, { outerGit: true });
    const env = childEnv(home, preload(t, theirsSpec(outer)));
    const r = sessionStart(bin, outer, env);
    assert.strictEqual(r.status, 0);
    assert.match(r.stdout, /Language locked to 'ja'/, 'the start folder\'s own .git counts, so its config is read');
    assert.doesNotMatch(r.stdout, /NOT READ/);
  });

  test(`${bin}: a write below the other account's .git records no journal above; the same write from the folder records one`, (t) => {
    const { home, outer, start } = layout(t, { outerGit: true });
    const env = childEnv(home, preload(t, theirsSpec(outer)));
    const below = postToolUse(bin, start, env, path.join(start, 'a.txt'));
    assert.strictEqual(below.status, 0);
    assert.strictEqual(fs.existsSync(path.join(outer, '.claude', 'coalhearth')), false, 'no journal above');
    const there = postToolUse(bin, outer, env, path.join(outer, 'a.txt'));
    assert.strictEqual(there.status, 0);
    assert.strictEqual(fs.existsSync(path.join(outer, '.claude', 'coalhearth', 'session_handoff.json')), true, 'the journal is written from the folder');
  });

  test(`${bin}: no owner readable, a folder with no .git: the config line says to git init and start there, and doing so reads the config`, (t) => {
    const { home, outer, start } = layout(t);
    const env = childEnv(home, preload(t, { hasGetuid: false }));
    const before = sessionStart(bin, start, env);
    assert.strictEqual(before.status, 0);
    assert.match(before.stdout, /run git init in it and start the session there: its config and journal then count again/);
    assert.ok(before.stdout.includes(outer + ' is outside your home folder'), 'the config line names the folder');
    assert.notStrictEqual(loadedLanguage(start, home), 'ja', 'the config above is not read from below');
    fs.mkdirSync(path.join(outer, '.git'));
    assert.strictEqual(loadedLanguage(outer, home), 'ja', 'the config is read once the folder has its own .git');
    assert.strictEqual(postToolUse(bin, outer, env, path.join(outer, 'a.txt')).status, 0);
    assert.strictEqual(fs.existsSync(path.join(outer, '.claude', 'coalhearth', 'session_handoff.json')), true, 'the journal is written after git init');
  });
}

test('Windows only, no preload: a .git above the start folder is not counted, so the notice appears', { skip: typeof process.getuid === 'function' ? 'this platform reports a file owner' : false }, (t) => {
  const { home, outer, start } = layout(t, { outerGit: true });
  const r = sessionStart('bin', start, childEnv(home));
  assert.strictEqual(r.status, 0);
  assert.match(r.stdout, /has a \.git but could not be confirmed as yours/);
  assert.ok(r.stdout.includes(outer + ' has a .git'), 'the notice names the folder whose .git was not confirmed');
});

test('scripts/configure.mjs below the other account\'s .git writes in the start folder, not above', (t) => {
  const { home, outer, start, configFile } = layout(t, { outerGit: true });
  const before = fs.readFileSync(configFile, 'utf8');
  const env = childEnv(home, preload(t, theirsSpec(outer)));
  const r = spawnSync(process.execPath, [path.join(REPO, 'scripts', 'configure.mjs'), '--language', 'th'], { cwd: start, env, encoding: 'utf8', timeout: 60000 });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.strictEqual(fs.readFileSync(configFile, 'utf8'), before, 'the config above is not changed');
  assert.strictEqual(fs.existsSync(path.join(start, '.claude')), true, 'the config is written in the start folder');
});

// The ESM twin of the notice (scripts/lib/config-load.mjs), in process. Its lines are the ones the hooks print.
async function twinNotices(t, { cwd, home, uids, hasGetuid }) {
  const restore = owner.install(fs, { uids, hasGetuid });
  t.after(restore);
  const twin = await import(pathToFileURL(path.join(REPO, 'scripts', 'lib', 'config-load.mjs')).href);
  return twin.configNotices({ cwd, home });
}

test('the ESM twin: a folder with no .git and no owner readable gets the line that says to git init and start there', async (t) => {
  const { home, outer, start } = layout(t);
  const lines = await twinNotices(t, { cwd: start, home, hasGetuid: false });
  assert.ok(lines.some((l) => /run git init in it and start the session there: its config and journal then count again/.test(l)), lines.join(' | '));
  assert.ok(lines.some((l) => l.includes(outer + ' is outside your home folder')), lines.join(' | '));
});

test('the ESM twin: a .git another account owns gets the line that says no config or journal is read from it', async (t) => {
  const { home, outer, start } = layout(t, { outerGit: true });
  const lines = await twinNotices(t, { cwd: start, home, uids: { [path.join(outer, '.git').split(path.sep).join('/')]: 2000 } });
  assert.ok(lines.some((l) => /has a \.git but could not be confirmed as yours, so no config or journal is read from it; the project folder is now/.test(l)), lines.join(' | '));
  assert.ok(lines.some((l) => l.includes(outer + ' has a .git')), lines.join(' | '));
});

// The journal-only line that names a .git. The start folder has its own canonical config (not a legacy marker), so it
// is the root; the folder above holds a .git and a journal, and no owner can be read, so the journal's .git is not confirmed.
for (const bin of SINGLE_BINS) {
  test(`${bin}: a journal above a .git no owner can be read for is named, with that .git`, (t) => {
    const { home, outer, start } = layout(t, { outerGit: true });
    fs.mkdirSync(path.join(outer, '.claude', 'coalhearth'), { recursive: true });
    fs.writeFileSync(path.join(outer, '.claude', 'coalhearth', 'session_handoff.json'), '{}\n');
    fs.mkdirSync(path.join(start, '.claude', 'coal'), { recursive: true });
    fs.writeFileSync(path.join(start, '.claude', 'coal', 'coalhearth.json'), '{"language":"ja"}\n');
    const env = childEnv(home, preload(t, { hasGetuid: false }));
    const r = sessionStart(bin, start, env);
    assert.strictEqual(r.status, 0);
    assert.match(r.stdout, /NOT READ: the journal in .* is not used, because its \.git could not be confirmed as yours/);
    assert.ok(r.stdout.includes('the journal in ' + outer + ' is not used'), 'the journal line names the folder');
  });
}

// ---- a home at the top of a disk, in process: nothing above the start folder with no .git is read, and the notice says why ----
// The config loader and the journal's root walk are asked directly, with the global config folder pointed at the sandbox.
function atVolumeRoot(t, { outerGit = false } = {}) {
  const made = layout(t, { outerGit });
  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-owner-cfgdir-'));
  t.after(() => fs.rmSync(cfgDir, { recursive: true, force: true }));
  const saved = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = cfgDir;
  t.after(() => {
    if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = saved;
  });
  return { ...made, root: path.parse(made.base).root };
}

for (const lib of ['lib', 'plugin/lib']) {
  test(`${lib}: at a home that is the top of a disk, a config above the start folder with no .git is not read`, (t) => {
    const { start, root } = atVolumeRoot(t);
    const restore = owner.install(fs, { hasGetuid: false });
    t.after(restore);
    const lc = require(path.join(REPO, lib, 'load-config.js'));
    assert.notStrictEqual(lc.loadConfig({ cwd: start, home: root }).language, 'ja');
  });

  test(`${lib}: at a home that is the top of a disk, a config above the start folder under the runner's own .git is read`, (t) => {
    const { start, root } = atVolumeRoot(t, { outerGit: true });
    const restore = owner.install(fs, {});
    t.after(restore);
    const lc = require(path.join(REPO, lib, 'load-config.js'));
    assert.strictEqual(lc.loadConfig({ cwd: start, home: root }).language, 'ja');
  });
}

test('lib/contained-dir.js: at a home that is the top of a disk, a .coalhearth.json above the start folder with no .git marks nothing', (t) => {
  const { outer, start, root } = atVolumeRoot(t);
  fs.writeFileSync(path.join(outer, '.coalhearth.json'), '{}\n');
  const restore = owner.install(fs, { hasGetuid: false });
  t.after(restore);
  const cd = require(path.join(REPO, 'lib', 'contained-dir.js'));
  assert.strictEqual(cd.findWorkspaceRoot(start, root), null);
});

test('lib/contained-dir.js: at a home that is the top of a disk, a .git the runner owns above the start folder marks the folder', (t) => {
  const { outer, start, root } = atVolumeRoot(t, { outerGit: true });
  const restore = owner.install(fs, {});
  t.after(restore);
  const cd = require(path.join(REPO, 'lib', 'contained-dir.js'));
  assert.strictEqual(cd.findWorkspaceRoot(start, root), outer);
});

for (const lib of ['lib', 'plugin/lib']) {
  test(`${lib}: the notice at a home that is the top of a disk says it is not counted as inside home, and not "outside your home folder"`, (t) => {
    const { outer, start, root } = atVolumeRoot(t);
    const restore = owner.install(fs, { hasGetuid: false });
    t.after(restore);
    const lc = require(path.join(REPO, lib, 'load-config.js'));
    const lines = lc.configNotices({ cwd: start, home: root });
    const hit = lines.find((l) => l.includes(outer));
    assert.ok(hit, lines.join(' | '));
    assert.ok(hit.includes(outer + ' is not counted as inside your home folder, which is the top folder of the disk'), hit);
    assert.ok(!hit.includes('outside your home folder'), hit);
  });
}

test('the ESM twin: at a home that is the top of a disk, the notice says it is not counted as inside home', async (t) => {
  const { outer, start, root } = atVolumeRoot(t);
  const lines = await twinNotices(t, { cwd: start, home: root, hasGetuid: false });
  const hit = lines.find((l) => l.includes(outer));
  assert.ok(hit, lines.join(' | '));
  assert.ok(hit.includes(outer + ' is not counted as inside your home folder, which is the top folder of the disk'), hit);
  assert.ok(!hit.includes('outside your home folder'), hit);
});
