// CWK-133 -- unit tests for gitEnv() itself, plus a reproduction of the incident it exists to
// prevent. Shape ported from CoalFace 0a614ae (the four unit properties) and CoalTipple's
// git-env.test.mjs (the incident reproduction), re-derived for this room's variables:
// the REDIRECT is universal, the core.bare FLIP is platform-conditional (CoalTipple f0b95b9:
// only a native-backslash GIT_DIR under Git for Windows flips it), so the redirect and
// containment legs run everywhere and the flip leg is PROBED and skips visibly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gitEnv } from './git-env.mjs';

// Restores process.env exactly (keys added AND keys changed) after a test that plants ambient state.
function withEnv(planted, fn) {
  const saved = {};
  for (const k of Object.keys(planted)) saved[k] = process.env[k];
  try {
    Object.assign(process.env, planted);
    return fn();
  } finally {
    for (const k of Object.keys(planted)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

test('gitEnv: strips every GIT_-prefixed key, whatever the name', () => {
  withEnv({
    GIT_DIR: '/somewhere/.git',
    GIT_INDEX_FILE: '/somewhere/.git/index',
    GIT_WORK_TREE: '/somewhere',
    GIT_SOME_FUTURE_KEY_NOBODY_HAS_WRITTEN_YET: 'x',
  }, () => {
    const env = gitEnv('/ceiling');
    for (const key of Object.keys(env)) {
      assert.ok(!/^git_/i.test(key) || key === 'GIT_CEILING_DIRECTORIES',
        `${key} is a GIT_* key that survived the strip`);
    }
  });
});

test('gitEnv: a lowercase git_ key is stripped too (a Windows environment is case-insensitive)', () => {
  withEnv({ git_dir: '/somewhere/.git' }, () => {
    const env = gitEnv('/ceiling');
    assert.equal(Object.keys(env).some((k) => k.toLowerCase() === 'git_dir'), false);
  });
});

test('gitEnv: sets GIT_CEILING_DIRECTORIES to the given ceiling', () => {
  assert.equal(gitEnv('/tmp/some-parent').GIT_CEILING_DIRECTORIES, '/tmp/some-parent');
});

test('gitEnv: with NO ceiling given an ambient GIT_CEILING_DIRECTORIES survives; with none ambient there is none', () => {
  withEnv({ GIT_CEILING_DIRECTORIES: '/ambient' }, () => {
    assert.equal(gitEnv().GIT_CEILING_DIRECTORIES, '/ambient');
  });
  const saved = process.env.GIT_CEILING_DIRECTORIES;
  try {
    delete process.env.GIT_CEILING_DIRECTORIES;
    assert.equal('GIT_CEILING_DIRECTORIES' in gitEnv(), false);
  } finally {
    if (saved !== undefined) process.env.GIT_CEILING_DIRECTORIES = saved;
  }
});

test('gitEnv: an ambient GIT_CEILING_DIRECTORIES is replaced, not appended to', () => {
  withEnv({ GIT_CEILING_DIRECTORIES: '/ambient' }, () => {
    assert.equal(gitEnv('/ours').GIT_CEILING_DIRECTORIES, '/ours');
  });
});

test('gitEnv: non-GIT_ keys pass through unchanged (a plain copy, not a wipe)', () => {
  withEnv({ COALHEARTH_GITENV_TEST_PROBE: 'kept' }, () => {
    assert.equal(gitEnv('/ceiling').COALHEARTH_GITENV_TEST_PROBE, 'kept');
  });
});

test('gitEnv: mutating the returned object never touches process.env (a real copy)', () => {
  withEnv({ GIT_DIR: '/ambient/.git' }, () => {
    const env = gitEnv('/ceiling');
    env.GIT_DIR = '/poisoned';
    env.PATH = 'x';
    assert.equal(process.env.GIT_DIR, '/ambient/.git');
    assert.notEqual(process.env.PATH, 'x');
  });
});

// The incident against a THROWAWAY sandbox "enclosing repo" -- never the real one. poisonedRepo
// plays the part a linked worktree's hook plays in production (something upstream already exported
// an absolute GIT_DIR naming it); fixtureDir is the empty directory a test then tries to `git init`.
// EVERY spawn here, setup and check included, goes through gitEnv(), so this file is itself safe
// to run from a hook that already exports a poisoned GIT_DIR.
function mkIncident(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-gitenv-incident-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const poisonedRepo = path.join(root, 'poisoned-repo');
  const fixtureDir = path.join(root, 'fixture-target');
  fs.mkdirSync(poisonedRepo, { recursive: true });
  fs.mkdirSync(fixtureDir, { recursive: true });
  const git = (cwd, args, env) => spawnSync('git', args, { cwd, encoding: 'utf8', env: env || gitEnv(root) });
  const init = git(poisonedRepo, ['init', '-q', '.']);
  assert.equal(init.status, 0, `setup: poisonedRepo must init cleanly -- ${init.stderr}`);
  const bareOf = () => git(poisonedRepo, ['config', '--get', 'core.bare']).stdout.trim();
  assert.equal(bareOf(), 'false', 'setup: an ordinary git init starts non-bare');
  // gitEnv() plus the ONE planted GIT_DIR -- never a raw process.env spread, so an ambient GIT_*
  // leftover cannot compound with the deliberate poison.
  const poisonedEnv = { ...gitEnv(root), GIT_DIR: path.join(poisonedRepo, '.git') };
  return { root, poisonedRepo, fixtureDir, poisonedEnv, bareOf, git };
}

test('incident: an unguarded git init under an ambient absolute GIT_DIR is REDIRECTED away from its own directory (every platform)', (t) => {
  const { fixtureDir, poisonedEnv, git } = mkIncident(t);
  const badInit = git(fixtureDir, ['init', '-q', '.'], poisonedEnv);
  assert.equal(badInit.status, 0, `the poisoned init must itself succeed for this to be the real hazard -- ${badInit.stderr}`);
  assert.equal(fs.existsSync(path.join(fixtureDir, '.git')), false, 'the poisoned run never created the FIXTURE its caller asked for');
});

test('incident: the CoalFace signature -- a poisoned git init flips the unrelated repo to bare -- reproduces where this git/platform does it', (t) => {
  const { fixtureDir, poisonedEnv, bareOf, git } = mkIncident(t);
  git(fixtureDir, ['init', '-q', '.'], poisonedEnv);
  const bareAfterPoison = bareOf();
  if (bareAfterPoison !== 'true') {
    const ver = git(fixtureDir, ['--version']).stdout.trim();
    t.skip(`the bare-flip does not occur on ${process.platform} with ${ver} (GIT_DIR=${poisonedEnv.GIT_DIR}); it needs a native-backslash GIT_DIR under Git for Windows -- the redirect and containment legs still run`);
    return;
  }
  assert.equal(bareAfterPoison, 'true', 'confirms the incident: the unrelated repo was silently flipped to bare');
});

test('incident: with gitEnv() applied the SAME ambient poisoning is contained -- the fixture gets its .git, the other repo is untouched (every platform)', (t) => {
  const { poisonedRepo, fixtureDir, bareOf, git } = mkIncident(t);
  const configBefore = fs.readFileSync(path.join(poisonedRepo, '.git', 'config'));
  withEnv({ GIT_DIR: path.join(poisonedRepo, '.git') }, () => {
    const guarded = gitEnv(path.dirname(fixtureDir));
    assert.equal(guarded.GIT_DIR, undefined, 'gitEnv() must have stripped the planted GIT_DIR before this assertion even runs');
    const goodInit = git(fixtureDir, ['init', '-q', '.'], guarded);
    assert.equal(goodInit.status, 0, `the guarded init must succeed -- ${goodInit.stderr}`);
    assert.equal(fs.existsSync(path.join(fixtureDir, '.git')), true, 'the guarded run creates the FIXTURE its caller actually asked for');
    assert.equal(bareOf(), 'false', 'the poisoned repo is left non-bare');
    assert.ok(configBefore.equals(fs.readFileSync(path.join(poisonedRepo, '.git', 'config'))), 'the poisoned repo config is byte-unchanged');
  });
});

// A home that is not an absolute path is not handed to a child. The rows ask a real child what it got: Node on Windows fills some names in
// again when they are missing, so the object alone does not tell.
const HOME_KEYS = ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH'];
const NO_HOME = { HOME: '', USERPROFILE: '', XDG_CONFIG_HOME: '', APPDATA: '', HOMEDRIVE: '', HOMEPATH: '' };
const ABS_HOME = path.resolve(os.tmpdir());
// The child's script is a constant; the names it reports come in as arguments after it.
const CHILD_SEES_SCRIPT = 'const names = process.argv.slice(1); console.log(JSON.stringify(Object.fromEntries(Object.entries(process.env).filter(([k]) => names.includes(k.toUpperCase())))))';
function childSees(env) {
  const r = spawnSync(process.execPath, ['-e', CHILD_SEES_SCRIPT, ...HOME_KEYS], { encoding: 'utf8', timeout: 30000, env });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const valueOf = (seen, name) => Object.entries(seen).filter(([k, v]) => k.toUpperCase() === name && v).map(([, v]) => v);
// One name, in the given spelling, and no other home. Windows keeps the first spelling of a name, so the usual one is taken away first.
const seenWith = (name, spelled, value) => withEnv({ ...NO_HOME, [spelled]: '' }, () => {
  delete process.env[name];
  process.env[spelled] = value;
  return valueOf(childSees(gitEnv()), name);
});
const mixed = (name) => name[0] + name.slice(1).toLowerCase();

for (const name of ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'APPDATA']) {
  for (const spelled of [name, mixed(name)]) {
    test(`a home that is not an absolute path is not handed to a child: ${spelled}`, () => {
      for (const value of ['', 'relhome', '.', '~']) {
        assert.deepEqual(seenWith(name, spelled, value), [], `${spelled}=${JSON.stringify(value)}`);
      }
    });
    test(`an absolute home is handed to a child as it is: ${spelled}`, () => {
      assert.deepEqual(seenWith(name, spelled, ABS_HOME), [ABS_HOME]);
    });
  }
}

// A home drive and a home path count only together, as one absolute path. A drive letter makes one on Windows only.
for (const { label, drive, dir, kept } of [
  { label: 'the two make an absolute path', drive: 'C:', dir: '\\Users\\someone', kept: process.platform === 'win32' },
  { label: 'a drive alone', drive: 'C:', dir: '', kept: false },
  { label: 'a path alone', drive: '', dir: '\\Users\\someone', kept: false },
  { label: 'a drive and a relative path', drive: 'C:', dir: 'relhome', kept: false },
]) {
  test(`a home drive and a home path are handed on only as one absolute path: ${label}`, () => {
    const seen = withEnv({ ...NO_HOME, HOMEDRIVE: drive, HOMEPATH: dir }, () => childSees(gitEnv()));
    assert.deepEqual([...valueOf(seen, 'HOMEDRIVE'), ...valueOf(seen, 'HOMEPATH')], kept ? [drive, dir] : []);
  });
}

test('the environment of the process itself keeps its home names', () => {
  const odd = { ...NO_HOME, HOME: 'relhome', USERPROFILE: 'relhome', HOMEPATH: 'relhome' };
  withEnv(odd, () => {
    gitEnv();
    for (const [name, value] of Object.entries(odd)) assert.equal(process.env[name], value, name);
  });
});

// The same two answers from a real git.
// The environment as it is, without its empty names.
const asItIs = () => Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ''));
function readName(planted, cwd, env) {
  return withEnv({ ...NO_HOME, ...planted }, () => spawnSync('git', ['config', '--global', '--get', 'user.name'], { cwd, encoding: 'utf8', timeout: 30000, env: env() }));
}
for (const planted of [{ HOME: 'relhome' }, { USERPROFILE: 'relhome' }, { HOMEPATH: 'relhome' }, { HOME: 'relhome', USERPROFILE: 'relhome' }]) {
  test(`a home that is not an absolute path is not handed to a child: a real git answers without it (${Object.keys(planted).join(', ')})`, (t) => {
    const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'git-env-home-')));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.mkdirSync(path.join(root, 'relhome'));
    fs.writeFileSync(path.join(root, 'relhome', '.gitconfig'), '[user]\n\tname = FROMHOME\n');
    if (readName(planted, root, asItIs).stdout?.trim() !== 'FROMHOME') return t.skip('this git does not look there on this system');
    assert.notEqual(readName(planted, root, gitEnv).stdout.trim(), 'FROMHOME');
  });
}
test('an absolute home is handed to a child: git reads the settings in it', (t) => {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'git-env-abs-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(path.join(home, '.gitconfig'), '[user]\n\tname = FROMHOME\n');
  const r = readName({ HOME: home, USERPROFILE: home }, home, gitEnv);
  if (r.error) return t.skip('git is not available here');
  assert.equal(r.stdout.trim(), 'FROMHOME');
});
