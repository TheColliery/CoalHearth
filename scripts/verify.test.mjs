// Hermetic negative-path test for scripts/verify.mjs itself (scripts-quality.md §2:
// "the verify gate must have at least one automated negative-path test"). No prior
// test in this room spawned verify.mjs as a real subprocess -- every other check it
// performs is exercised indirectly (checkDist via build-plugin.test.mjs, the schema
// merge via config-schema.test.mjs, etc.), so this file's scope is narrow: prove the
// board #64 addition (plugin.json's OWN description vs DESC_CAP) actually gates, by
// running the real gate against a full tmp copy of the repo, exactly as a user's
// pre-commit hook would.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gitEnv } from './lib/git-env.mjs';
import { GIT_ENV_PINS } from './lib/git-env-pins.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function mkTmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-verify-test-'));
}

// Everything verify.mjs actually reads: the shipped dirs, scripts/ (its own lib
// imports + build-plugin.mjs's checkDist), plugin/ (the dist-parity check),
// .github/ISSUE_TEMPLATE (the version-pin check), and .githooks/ (a hash-comments
// pointer-drift surface -- r31 fixback, added so the git-fixture tests below exercise
// a genuinely non-empty hash-comments row rather than always reading 0 from an absent dir).
// r29b: assets/ holds the AG manifest's logo, a DIST_ITEM (build-plugin.mjs), so the pristine fixture carries it too.
// plugin-src/ holds the plugin README's source; the dist copies it, and the gate reads both.
const COPY_DIRS = ['bin', 'lib', 'config', 'hooks', 'commands', '.claude-plugin', 'platform-configs', 'scripts', 'plugin', 'plugin-src', '.github', '.githooks', 'assets'];
// Root DOCS the config-key gate (CWK-060) names as hand-picked surfaces. Added when that gate
// landed and this fixture went RED on its own incompleteness -- the sandbox copied directories
// only, so every root .md was absent and the gate correctly reported a wiring bug. That red is
// the fix working: an incomplete fixture used to look identical to a passing one.
// CHANGELOG.md added (r31 fixback) so the pointer-drift block's historyOnly row reads cleanly
// instead of a "could not read" SKIP -- harmless either way, but a clean read matches production.
// 08b: plugin.json + hooks.json are the Antigravity plugin's own root files, gated by verify.mjs.
// r29mq: icon.png is the plugin icon at the root (DIST_ITEMS names it); the gate's orphan check reads it from the source tree.
const COPY_FILES = ['README.md', 'SECURITY.md', 'PRIVACY.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'plugin.json', 'hooks.json', 'icon.png'];

function seed(tmp) {
  for (const d of COPY_DIRS) fs.cpSync(path.join(repo, d), path.join(tmp, d), { recursive: true });
  for (const f of COPY_FILES) fs.cpSync(path.join(repo, f), path.join(tmp, f));
}

// hooks-safety.md section 7: the spawned gate gets a throwaway HOME/USERPROFILE/TEMP/TMP/TMPDIR, never the operator's. One directory serves the whole file, removed by a
// teardown registered the line after it is made (scripts-quality.md section 2). Any key a caller passes in `env`, GIT_DIR included, is kept as given.
const SANDBOX_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-verify-home-'));
after(() => fs.rmSync(SANDBOX_HOME, { recursive: true, force: true }));
const SANDBOXED_KEYS = ['HOME', 'USERPROFILE', 'TEMP', 'TMP', 'TMPDIR'];
// R20 (thread 20): CLAUDE_CONFIG_DIR names the global config layer's directory and wins over the home directory (globalConfigPath), so it is dropped the same way and set
// to a folder INSIDE the sandbox (absent there, so the global layer reads as defaults).
const CONFIG_DIR_KEY = 'CLAUDE_CONFIG_DIR';
function sandboxedEnv(env) {
  const out = {};
  // Windows env names are case-insensitive: drop the parent's own spelling of each key before setting ours, so no process sees both.
  for (const [k, v] of Object.entries(env ?? process.env)) if (!SANDBOXED_KEYS.includes(k.toUpperCase()) && k.toUpperCase() !== CONFIG_DIR_KEY) out[k] = v;
  for (const k of SANDBOXED_KEYS) out[k] = SANDBOX_HOME;
  out[CONFIG_DIR_KEY] = path.join(SANDBOX_HOME, '.claude');
  return out;
}

function run(tmp, env) {
  return spawnSync(process.execPath, [path.join(tmp, 'scripts', 'verify.mjs')], { cwd: tmp, encoding: 'utf8', env: sandboxedEnv(env) });
}

test('verify.mjs negative path: an over-cap .claude-plugin/plugin.json description FAILs the gate', () => {
  const tmp = mkTmp();
  try {
    seed(tmp);

    const clean = run(tmp);
    assert.equal(clean.status, 0, `pristine copy must PASS, got:\n${clean.stdout}${clean.stderr}`);

    const pluginJsonPath = path.join(tmp, '.claude-plugin', 'plugin.json');
    const pj = JSON.parse(fs.readFileSync(pluginJsonPath, 'utf8'));
    pj.description = 'x'.repeat(1025);
    fs.writeFileSync(pluginJsonPath, JSON.stringify(pj, null, 2) + '\n', 'utf8');

    const over = run(tmp);
    assert.equal(over.status, 1, 'a plugin.json description over 1024 chars must FAIL with exit 1');
    assert.match(over.stdout, /\.claude-plugin\/plugin\.json: description 1025 chars exceeds the 1024-char cap/,
      'the FAIL line names the file, the exact length, and the cap');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('verify.mjs negative path: a truthy non-string plugin.json description FAILs loud, never silently 0 chars', () => {
  const tmp = mkTmp();
  try {
    seed(tmp);

    const pluginJsonPath = path.join(tmp, '.claude-plugin', 'plugin.json');
    const pj = JSON.parse(fs.readFileSync(pluginJsonPath, 'utf8'));
    pj.description = 123; // truthy, non-string -- the shape a CoalBoard sibling found slipping the exemplar's guard
    fs.writeFileSync(pluginJsonPath, JSON.stringify(pj, null, 2) + '\n', 'utf8');

    const r = run(tmp);
    assert.equal(r.status, 1, 'a non-string description must FAIL, not silently pass as 0 chars');
    assert.match(r.stdout, /\.claude-plugin\/plugin\.json: description is not a string \(got number\)/,
      'the FAIL line names the actual type found');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// r31 FINDINGS-BACK HIGH: no test above ever ran verify.mjs INSIDE A GIT REPO -- every prior
// test's fixture is a plain file/dir copy with no `.git`, so the pointer-drift block's own
// wiring (CWK-079's ignoredRoots probe, CWK-090's fail-open fix, fix 3's surface-plan adoption)
// took the NAMED SKIP every time and nothing exercised it. These two tests give it a real git
// fixture; INSPECT's own two mutations (fail: () => {} at the verify.mjs call site, and dropping
// the comments/hash-comments rows out of collectSurfaces) are the ones proven to redden them --
// see the coder's own return for the mutation log, not restated here.
function gitInit(tmp) {
  // CWK-133: the whole GIT_* family stripped and a ceiling at the sandbox's parent, so a hook
  // that exported an absolute GIT_DIR (a linked worktree's) can never redirect this fixture onto
  // the real enclosing repo.
  // One spawn site with an explicit env: (the census, CWK-136, reads it -- a shared `opts` object
  // would hide the env from it).
  const g = (args) => spawnSync('git', args, { cwd: tmp, encoding: 'utf8', env: gitEnv(path.dirname(tmp)) });
  g(['init', '-q', '.']);
  // Local, throwaway identity -- never touches the operator's own global git config.
  g(['config', 'user.email', 'ci@coalhearth.invalid']);
  g(['config', 'user.name', 'coalhearth-verify-test']);
  g(['add', '-A']);
  g(['commit', '-q', '-m', 'fixture']);
}

// INDEPENDENT of collectSurfaces() and of DEFAULT_SURFACE_PLAN's own code -- a mutation to
// EITHER (the plan's rows, or collectSurfaces' handling of a `kind`) must not also mutate what
// this function expects, or the comparison in the surface-count test below is vacuous by
// construction (the exact trap INSPECT's LOW named for fix 2's own test). This re-derives the
// plan's declared shape by hand, walking the SAME fixture tree with plain fs calls.
function expectedSurfaceCount(tmp) {
  const countRecursive = (dir, keep) => {
    if (!fs.existsSync(dir)) return 0;
    let n = 0;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) n += countRecursive(p, keep);
      else if (keep(e.name)) n += 1;
    }
    return n;
  };
  const NOT_TEST_MJS = (n) => n.endsWith('.mjs') && !n.endsWith('.test.mjs');
  const NOT_TEST_JS = (n) => n.endsWith('.js') && !n.endsWith('.test.js');
  const rawRows = 7; // README, SECURITY, PRIVACY, CONTRIBUTING, platform-configs/hooks/README.md,
                      // platform-configs/.coalhearth.json, CHANGELOG.md -- one surface EACH,
                      // even unreadable (collectSurfaces pushes unconditionally for a non-dir row).
  return rawRows
    + countRecursive(path.join(tmp, 'commands'), (n) => n.endsWith('.md'))
    + countRecursive(path.join(tmp, 'scripts'), NOT_TEST_MJS)
    + countRecursive(path.join(tmp, 'bin'), NOT_TEST_JS)
    + countRecursive(path.join(tmp, 'lib'), (n) => /\.c?js$/.test(n) && !n.endsWith('.test.js')) // the pointer-check lib row: .js and .cjs
    + countRecursive(path.join(tmp, '.githooks'), () => true);
}

test('verify.mjs pointer-drift block RUNS under a real git repo, and the walked-surface count matches the plan independently of collectSurfaces', () => {
  const tmp = mkTmp();
  try {
    seed(tmp);
    gitInit(tmp);

    const r = run(tmp);
    assert.equal(r.status, 0, `a pristine committed fixture must PASS, got:\n${r.stdout}${r.stderr}`);
    assert.doesNotMatch(r.stdout, /pointer drift NOT CHECKED/,
      'a real git repo must not take the no-.git NAMED SKIP');

    const m = r.stdout.match(/ok {3}every path this repo points at from (\d+) surface\(s\)/);
    assert.ok(m, `the pointer-drift ok line must print with a surface count, got:\n${r.stdout}`);
    assert.equal(Number(m[1]), expectedSurfaceCount(tmp),
      'the walked-surface count must equal the plan\'s own rows, independently counted -- a mutation dropping the comments/hash-comments rows out of collectSurfaces (or out of the plan) must show up as a SMALLER printed count than this fixed expectation, never a silent collapse nobody notices');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('verify.mjs pointer-drift block FAILs loud when git check-ignore cannot run, never silently reports a clean pass', () => {
  const tmp = mkTmp();
  try {
    seed(tmp);
    gitInit(tmp);

    // core.bare=true AFTER the commit: `git ls-files` keeps answering from the already-built
    // index (the tracked-file list stays correct, so this is not the untracked-noise shape),
    // while `git check-ignore --stdin` refuses outright -- "fatal: this operation must be run
    // in a work tree", exit 128. A REAL git behaviour, identical on every OS, needing no PATH
    // shim: measured on this box that a bare `spawnSync('git', …)` (no shell:true) silently
    // bypasses a PATH-prepended .cmd/shebang git shim and resolves straight to the real
    // binary regardless of PATH order (r31 BUILD1) -- core.bare sidesteps that dead end
    // entirely by making the REAL git binary itself the one that refuses.
    spawnSync('git', ['config', 'core.bare', 'true'], { cwd: tmp, encoding: 'utf8', env: gitEnv(path.dirname(tmp)) });

    const r = run(tmp);
    assert.equal(r.status, 1,
      `a check-ignore spawn that cannot run must FAIL the whole gate, got exit ${r.status}:\n${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /VERIFY: FAIL/);
    assert.doesNotMatch(r.stdout, /VERIFY: PASS/,
      'the gate must never report a clean pass when the check-ignore probe could not run at all');
    assert.match(r.stdout,
      /FAIL git check-ignore --stdin exited 128 -- fatal: this operation must be run in a work tree -- cannot tell which cited roots are gitignored/,
      'the classifier\'s own message must reach stdout, naming the exit status and the reason -- not a swallowed failure');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// CWK-133 -- the git fixtures and the gate's own git children must not follow an ambient
// absolute GIT_DIR. Inside a LINKED worktree a git hook exports one, and it overrides both cwd and
// GIT_CEILING_DIRECTORIES: a fixture's `git init` then re-initialises the REAL enclosing repo and
// its `git config` writes there (CoalFace measured core.bare=true on its own repo, 2026-09-23).
// The sandbox stands in for that enclosing repo. The redirect is universal; the core.bare FLIP is
// platform-conditional (CoalTipple f0b95b9), so this asserts the universal leg only and never
// depends on the flip.
// `bare` marks the enclosing repo core.bare=true AFTER its index is built: git ls-files still answers from
// the index, while git check-ignore refuses outright ("must be run in a work tree"), so a check-ignore
// spawn that follows the ambient GIT_DIR instead of THIS fixture fails loud -- the second git child the
// gate spawns is pinned by the same test as the first.
function mkSandboxRepo(t, { bare = false } = {}) {
  const sandbox = mkTmp();
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));
  const g = (args) => spawnSync('git', args, { cwd: sandbox, encoding: 'utf8', env: gitEnv(path.dirname(sandbox)) });
  assert.equal(g(['init', '-q', '.']).status, 0, 'setup: the sandbox repo must init cleanly');
  fs.writeFileSync(path.join(sandbox, 'unrelated.txt'), 'not ours\n');
  assert.equal(g(['add', 'unrelated.txt']).status, 0, 'setup: the sandbox repo tracks one unrelated file');
  if (bare) assert.equal(g(['config', 'core.bare', 'true']).status, 0, 'setup: the sandbox repo is marked bare');
  return { sandbox, gitDir: path.join(sandbox, '.git'), configOf: () => fs.readFileSync(path.join(sandbox, '.git', 'config')) };
}

function plantGitDir(t, gitDir) {
  const saved = process.env.GIT_DIR;
  t.after(() => { if (saved === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = saved; });
  process.env.GIT_DIR = gitDir;
}

test('CWK-133: the git fixture never touches another repo when an absolute GIT_DIR is ambient -- it gets its own .git, the other repo config is byte-unchanged', (t) => {
  const { gitDir, configOf } = mkSandboxRepo(t);
  const before = configOf();
  const fixture = mkTmp();
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }));
  plantGitDir(t, gitDir);

  gitInit(fixture);

  assert.ok(before.equals(configOf()), 'the enclosing repo config must be byte-unchanged (a redirected fixture writes user.email/user.name into it)');
  assert.ok(fs.existsSync(path.join(fixture, '.git')), 'the fixture must get the .git its caller asked for, not be redirected onto the enclosing repo');
});

test('CWK-133: verify.mjs asks git about ITS OWN repo when an absolute GIT_DIR is ambient -- the gate is a git-hook child and must not follow it (ls-files AND check-ignore)', (t) => {
  const { gitDir } = mkSandboxRepo(t, { bare: true });
  const tmp = mkTmp();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  seed(tmp);
  gitInit(tmp);

  const clean = run(tmp);
  assert.equal(clean.status, 0, `setup: a pristine committed fixture must PASS, got:\n${clean.stdout}${clean.stderr}`);

  const poisoned = run(tmp, { ...process.env, GIT_DIR: gitDir });
  assert.equal(poisoned.status, 0,
    `an ambient GIT_DIR must not change the verdict -- the tracked list must come from THIS fixture, not the enclosing repo:\n${poisoned.stdout}${poisoned.stderr}`);
  assert.doesNotMatch(poisoned.stdout, /UNTRACKED|NOT CHECKED/);
});

// CWK-136 -- the census in verify.mjs proves SAFETY, not presence. Presence alone passes
// `env: process.env`, which hands a linked-worktree hook's absolute GIT_DIR straight to the child.
// Each test plants a git spawn in a scratch copy of the tree and runs the REAL gate over it.
// The planted source is assembled from name parts so this file's own text never contains a literal
// spawn the census would read as real (verify.mjs walks scripts/**, tests included).
const PLANT_FN = 'spawn' + 'Sync';
function plantSpawn(tmp, envText) {
  const call = PLANT_FN + "('git', ['status'], { cwd: '.'" + (envText ? ', env: ' + envText : '') + ' });';
  // 08d: the NAME gitEnv is trusted only when the file imports it from the room's git-env.mjs (witness F42). The import goes AFTER the call so the call stays on line 3.
  const body = ['import { ' + PLANT_FN + " } from 'node:child_process';", '', call, "import { gitEnv } from './lib/git-env.mjs';", ''].join('\n');
  fs.writeFileSync(path.join(tmp, 'scripts', 'zz-planted.test.mjs'), body);
}

test('CWK-136: the pristine tree passes the git-spawn census, and the gate PRINTS what it walked', (t) => {
  const tmp = mkTmp();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  seed(tmp);
  const r = run(tmp);
  assert.equal(r.status, 0, `a pristine copy must PASS, got:\n${r.stdout}${r.stderr}`);
  const m = r.stdout.match(/ok {3}(\d+) git spawn\(s\) across (\d+) file\(s\)/);
  assert.ok(m, `the census must print its counts, got:\n${r.stdout}`);
  // 8 call SITES today (2 in verify.mjs, 1 in link-check.mjs, and the fixture helpers), down from the
  // 20 literal spawns CWK-133 found -- the fixtures were folded into one helper each. A floor, not an equality.
  assert.ok(Number(m[1]) >= 8, 'the census must see this room\'s git spawns, not walk an empty set');
  assert.ok(Number(m[2]) >= 20, 'the census must walk the scripts/, lib/ and bin/ trees');
});

test('CWK-136: a git spawn planted with env: process.env FAILs the gate, naming file:line', (t) => {
  const tmp = mkTmp();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  seed(tmp);
  plantSpawn(tmp, 'process.env');
  const r = run(tmp);
  assert.equal(r.status, 1, `presence of an env: key is not safety -- must FAIL, got:\n${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /VERIFY: FAIL/);
  assert.match(r.stdout, /FAIL scripts\/zz-planted\.test\.mjs:3 .*process\.env/);
});

test('CWK-136: a git spawn planted with NO env: key FAILs the gate, naming file:line', (t) => {
  const tmp = mkTmp();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  seed(tmp);
  plantSpawn(tmp, '');
  const r = run(tmp);
  assert.equal(r.status, 1, `a bare git spawn must FAIL, got:\n${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /FAIL scripts\/zz-planted\.test\.mjs:3 .*no 'env:'/);
});

test('CWK-136: a git spawn planted with env: gitEnv(...) passes the census', (t) => {
  const tmp = mkTmp();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  seed(tmp);
  plantSpawn(tmp, 'gitEnv(dir)');
  const r = run(tmp);
  assert.equal(r.status, 0, `the safe shape must PASS, got:\n${r.stdout}${r.stderr}`);
});

// CWK-120 finding #11 (CodeRabbit, Trivial), verified at the live tree: the required-files list named
// bin/session-start.js and bin/post-tool-use.js but not bin/user-prompt-submit.js, the third Claude Code hook entry.
// hooks.json is only checked for the path as TEXT, the libs check never imports a hook entry, and checkDist derives
// its parity from the files that EXIST -- so deleting the entry point from source AND plugin/ produced no finding
// while hooks.json kept pointing at it. (The two ag-*.js entries are held by the pointer gate, which the CodeRabbit
// note itself observed: platform-configs/hooks/README.md cites both paths.)
test('CWK-120 #11: deleting bin/user-prompt-submit.js from source AND plugin/ FAILs the gate by name', (t) => {
  const tmp = mkTmp();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  seed(tmp);
  assert.equal(run(tmp).status, 0, 'setup: a pristine copy passes');
  fs.rmSync(path.join(tmp, 'bin', 'user-prompt-submit.js'));
  fs.rmSync(path.join(tmp, 'plugin', 'bin', 'user-prompt-submit.js'));
  const r = run(tmp);
  assert.equal(r.status, 1, 'a missing hook entry point must FAIL, got:\n' + r.stdout + r.stderr);
  assert.match(r.stdout, /FAIL bin\/user-prompt-submit\.js missing/);
});

// R8 FIXBACK M1, kept for the canon census (09a): the gate's printed census line must not claim more than the instrument produced. The files a blob-pinned row holds out are
// counted, NAMED and printed, never folded into "every spawn takes env from gitEnv() alone".
test('M1: the census line counts the spawns it read safe and names every file a pinned blob held out, instead of claiming every spawn takes env from gitEnv() alone', (t) => {
  const tmp = mkTmp();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  seed(tmp);
  const r = run(tmp);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const m = r.stdout.match(/ok {3}(\d+) git spawn\(s\) across (\d+) file\(s\).*: (\d+) read safe[^,]*, (\d+) file\(s\) held out by a pinned blob \(([^)]*)\)/);
  assert.ok(m, 'the ok line must say how many were read safe and how many files a pin held out, got:\n' + r.stdout);
  assert.equal(m[3], m[1], 'every counted spawn is read safe, none is counted twice');
  assert.equal(Number(m[4]), GIT_ENV_PINS.length, 'each pin holds one file out');
  for (const pin of GIT_ENV_PINS) assert.ok(m[5].includes(pin.rel), pin.rel + ' is named on the line');
  assert.doesNotMatch(r.stdout, /every one takes env from gitEnv\(\) alone/, 'the old blanket claim is gone');
});

test('M1: a pin whose file no longer matches its blob FAILs the gate as stale (the pin must not outlive its bytes)', (t) => {
  const tmp = mkTmp();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  seed(tmp);
  const f = path.join(tmp, 'scripts', 'lib', 'git-env.test.mjs');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('env: env || gitEnv(root)', 'env: gitEnv(root)'));
  const r = run(tmp);
  assert.equal(r.status, 1, 'a stale pin must FAIL, got:\n' + r.stdout);
  assert.match(r.stdout, /FAIL the census pin for scripts\/lib\/git-env\.test\.mjs .*matches no file of the walk/);
});

// R8 FIXBACK 2 LOW-1, restated for the canon census: an edit to the pinned hazard fixture (here a second spawn with the same env expression) spends its pin, so the census reads the
// file again and refuses the expression it cannot prove -- the widening is a FAIL, not a quiet pass.
test('L1: a second spawn added to the pinned hazard fixture FAILs the gate (the edit spends the pin and the file is read again)', (t) => {
  const tmp = mkTmp();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  seed(tmp);
  const f = path.join(tmp, 'scripts', 'lib', 'git-env.test.mjs');
  const src = fs.readFileSync(f, 'utf8');
  const anchor = "  const git = (cwd, args, env) => " + PLANT_FN + "('git', args, { cwd, encoding: 'utf8', env: env || gitEnv(root) });";
  assert.ok(src.includes(anchor), 'setup: the pinned spawn is where the test expects it');
  const second = "\n  const git2 = (cwd, args, env) => " + PLANT_FN + "('git', ['init'], { cwd, env: env || gitEnv(root) });";
  fs.writeFileSync(f, src.replace(anchor, anchor + second));
  const r = run(tmp);
  assert.equal(r.status, 1, 'the widened fixture must FAIL, got:\n' + r.stdout);
  assert.match(r.stdout, /FAIL .*git-env\.test\.mjs:\d+ .*neither gitEnv\(\)/);
});

// R19 (CodeRabbit PR #19 thread 17): hooks-safety.md section 7 says a hermetic spawn test points TEMP/TMP/TMPDIR and USERPROFILE/HOME at a throwaway directory, so the real
// session state and the operator's real home can never reach the child. run() handed verify.mjs the parent's environment as it was. The stub below stands in for verify.mjs and
// reports what it was given, so the test needs no repo copy.
test('hermetic spawn: run() hands verify.mjs a throwaway HOME, USERPROFILE, TEMP, TMP and TMPDIR, and still passes a caller GIT_DIR through (hooks-safety.md section 7)', (t) => {
  const tmp = mkTmp();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  fs.mkdirSync(path.join(tmp, 'scripts'));
  fs.writeFileSync(path.join(tmp, 'scripts', 'verify.mjs'), [
    "import os from 'node:os';",
    "const e = process.env;",
    "console.log(JSON.stringify({ HOME: e.HOME, USERPROFILE: e.USERPROFILE, TEMP: e.TEMP, TMP: e.TMP, TMPDIR: e.TMPDIR, CLAUDE_CONFIG_DIR: e.CLAUDE_CONFIG_DIR, GIT_DIR: e.GIT_DIR, home: os.homedir(), tmp: os.tmpdir() }));",
    '',
  ].join('\n'));
  // R20 (CodeRabbit PR #19 thread 20): globalConfigPath() (lib/load-config.js:18, scripts/lib/config-load.mjs:17) reads CLAUDE_CONFIG_DIR BEFORE it falls back to the home
  // directory, so a parent that exports it would still point the spawned gate's global config layer at the operator's real directory, whatever HOME says.
  const operatorConfigDir = path.join(os.tmpdir(), 'an-operators-real-claude-config-dir');
  const r = run(tmp, { ...process.env, GIT_DIR: 'a-caller-git-dir', CLAUDE_CONFIG_DIR: operatorConfigDir });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const seen = JSON.parse(r.stdout);
  const sandbox = seen.USERPROFILE;
  for (const k of ['TMP', 'TMPDIR', 'TEMP', 'HOME', 'USERPROFILE']) assert.equal(seen[k], sandbox, k + ' must be the one throwaway directory');
  assert.ok(fs.existsSync(sandbox) && fs.statSync(sandbox).isDirectory(), 'the throwaway directory exists');
  assert.equal(path.resolve(seen.home), path.resolve(sandbox), 'os.homedir() in the child is the throwaway directory');
  assert.equal(path.resolve(seen.tmp), path.resolve(sandbox), 'os.tmpdir() in the child is the throwaway directory');
  assert.notEqual(path.resolve(sandbox), path.resolve(os.homedir()), 'and it is not the real home');
  assert.notEqual(path.resolve(sandbox), path.resolve(os.tmpdir()), 'nor the shared temp directory itself');
  assert.equal(seen.GIT_DIR, 'a-caller-git-dir', 'a GIT_DIR the caller passes on purpose is kept (the CWK-133 tests rely on it)');
  assert.notEqual(seen.CLAUDE_CONFIG_DIR, operatorConfigDir, "the operator's CLAUDE_CONFIG_DIR does not reach the child");
  assert.equal(path.resolve(seen.CLAUDE_CONFIG_DIR), path.join(path.resolve(sandbox), '.claude'), 'CLAUDE_CONFIG_DIR is set INSIDE the throwaway directory, so the global layer resolves there');
});

// 08b (CWK-202 pilot): the Antigravity plugin files are a gated surface. A hooks.json whose command names an adapter that does not exist
// (the plugin would load and every hook would fail on AG) FAILs the gate, by name, and a pristine copy passes.
test('08b verify.mjs negative path: an AG hooks.json command naming a missing adapter FAILs the gate by name', () => {
  const tmp = mkTmp();
  try {
    seed(tmp);
    const clean = run(tmp);
    assert.equal(clean.status, 0, 'pristine copy must PASS, got:\n' + clean.stdout + clean.stderr);
    assert.match(clean.stdout, /Antigravity plugin/);
    const hj = path.join(tmp, 'hooks.json');
    fs.writeFileSync(hj, fs.readFileSync(hj, 'utf8').replace('bin/ag-pre-invocation.js', 'bin/no-such-adapter.js'));
    const bad = run(tmp);
    assert.equal(bad.status, 1, 'a hooks.json naming a missing adapter must FAIL, got:\n' + bad.stdout + bad.stderr);
    assert.match(bad.stdout, /FAIL.*hooks\.json.*no-such-adapter/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('08b verify.mjs negative path: an AG plugin.json with the wrong name FAILs the gate', () => {
  const tmp = mkTmp();
  try {
    seed(tmp);
    fs.writeFileSync(path.join(tmp, 'plugin.json'), JSON.stringify({ name: 'not-coalhearth' }));
    const bad = run(tmp);
    assert.equal(bad.status, 1, 'got:\n' + bad.stdout + bad.stderr);
    assert.match(bad.stdout, /FAIL.*plugin\.json.*not-coalhearth/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// 08b AG FIXBACK 1 (INSPECT LOW-1 and LOW-2): the Antigravity block must refuse what AG would load and then fail on. Each case plants the SAME hooks.json at the root and in
// plugin/ (so dist parity stays clean and only the Antigravity block can speak) inside a room copy that sits in its own box, so a command can name a file ONE LEVEL ABOVE the
// plugin folder (outside.js, which exists) without touching the shared temp root.
const SHIPPED_AG = JSON.parse(fs.readFileSync(path.join(repo, 'hooks.json'), 'utf8')).coalhearth;
const AG_PRE = SHIPPED_AG.PreInvocation;
const AG_POST = SHIPPED_AG.PostToolUse;

function agBox() {
  const box = mkTmp();
  const room = path.join(box, 'room');
  fs.mkdirSync(room);
  seed(room);
  fs.writeFileSync(path.join(box, 'outside.js'), '// exists, but outside the plugin folder\n');
  return { box, room };
}
function plantHooks(room, obj) {
  const text = JSON.stringify(obj, null, 2) + '\n';
  fs.writeFileSync(path.join(room, 'hooks.json'), text);
  fs.writeFileSync(path.join(room, 'plugin', 'hooks.json'), text);
}
function agFailLines(r) {
  return r.stdout.split(/\r?\n/).filter((l) => l.includes('FAIL'));
}

const AG_FAIL_CASES = [
  ['FIXBACK 2 (RE-INSPECT LOW-3): ../room/bin/x, a `..` that leaves and comes back through the folder\'s OWN NAME, FAILs: that name differs on the dist and on every install', { coalhearth: { PreInvocation: [{ type: 'command', command: 'node ../room/bin/ag-pre-invocation.js PreInvocation', timeout: 10 }], PostToolUse: AG_POST } }, /FAIL hooks\.json PreInvocation: command path '\.\.\/room\/bin\/ag-pre-invocation\.js' has a '\.\.' segment or a backslash separator/],
  ['FIXBACK 2: bin/../bin/x, a `..` that comes back inside through a folder of the plugin, FAILs too: the segment is refused wherever it leads, so a path means one thing on the clone, the dist and an install', { coalhearth: { PreInvocation: [{ type: 'command', command: 'node bin/../bin/ag-pre-invocation.js PreInvocation', timeout: 10 }], PostToolUse: AG_POST } }, /FAIL hooks\.json PreInvocation: command path 'bin\/\.\.\/bin\/ag-pre-invocation\.js' has a '\.\.' segment or a backslash separator/],
  ['FIXBACK 2: a backslash separator FAILs: AG runs the command through sh -c on Unix, where bin\\ag-pre-invocation.js is not a path into bin', { coalhearth: { PreInvocation: [{ type: 'command', command: 'node bin\\ag-pre-invocation.js PreInvocation', timeout: 10 }], PostToolUse: AG_POST } }, /FAIL hooks\.json PreInvocation: command path 'bin\\ag-pre-invocation\.js' has a '\.\.' segment or a backslash separator/],
  ['LOW-1: a command naming a script OUTSIDE the plugin folder (it exists) FAILs by name', { coalhearth: { PreInvocation: [{ type: 'command', command: 'node ../outside.js PreInvocation', timeout: 10 }], PostToolUse: AG_POST } }, /FAIL hooks\.json PreInvocation: command path '\.\.\/outside\.js' has a '\.\.' segment or a backslash separator/],
  ['LOW-2: an event value that is not an array FAILs', { coalhearth: { PreInvocation: AG_PRE, PostToolUse: { matcher: '*', hooks: AG_POST[0].hooks } } }, /FAIL hooks\.json coalhearth\.PostToolUse: .*not an array/],
  ['LOW-2: a grouped event whose group has no hooks array FAILs', { coalhearth: { PreInvocation: AG_PRE, PostToolUse: [{ matcher: '*' }] } }, /FAIL hooks\.json coalhearth\.PostToolUse: .*hooks/],
  ['LOW-2: a grouped event whose group has no matcher FAILs', { coalhearth: { PreInvocation: AG_PRE, PostToolUse: [{ hooks: AG_POST[0].hooks }] } }, /FAIL hooks\.json coalhearth\.PostToolUse: .*matcher/],
  ['LOW-2: a flat event written in the grouped shape (a handler list that is not objects) FAILs', { coalhearth: { PreInvocation: ['node bin/ag-pre-invocation.js PreInvocation'], PostToolUse: AG_POST } }, /FAIL hooks\.json coalhearth\.PreInvocation: .*not a handler object/],
  ['LOW-2: a named hook with enabled:false FAILs (AG documents enabled:false as "disabled")', { coalhearth: { enabled: false, PreInvocation: AG_PRE, PostToolUse: AG_POST } }, [/FAIL hooks\.json coalhearth: .*disabled/, /FAIL hooks\.json: no PreInvocation handler/, /FAIL hooks\.json: no PostToolUse handler/]],
  ['an event name that is not one of AG\'s five FAILs', { coalhearth: { PreInvocation: AG_PRE, PostToolUse: AG_POST, SessionStart: AG_PRE } }, /FAIL hooks\.json coalhearth\.SessionStart is not one of AG's five events/],
  ['LOW-2: a named hook with a non-boolean enabled FAILs', { coalhearth: { enabled: 'no', PreInvocation: AG_PRE, PostToolUse: AG_POST } }, /FAIL hooks\.json coalhearth: .*enabled/],
  ['LOW-2: a missing PreInvocation FAILs (the product is the pair)', { coalhearth: { PostToolUse: AG_POST } }, /FAIL hooks\.json: no PreInvocation handler/],
  ['LOW-2: a missing PostToolUse FAILs (the product is the pair)', { coalhearth: { PreInvocation: AG_PRE } }, /FAIL hooks\.json: no PostToolUse handler/],
];
for (const [name, hooks, expected] of AG_FAIL_CASES) {
  test('08b AG FIXBACK 1, verify.mjs negative path: ' + name, () => {
    const { box, room } = agBox();
    try {
      plantHooks(room, hooks);
      const r = run(room);
      assert.equal(r.status, 1, 'must FAIL, got:\n' + r.stdout + r.stderr);
      for (const re of [].concat(expected)) assert.match(agFailLines(r).join('\n'), re, 'the FAIL lines name the item and the reason:\n' + r.stdout);
    } finally {
      fs.rmSync(box, { recursive: true, force: true });
    }
  });
}

// FIXBACK 1, the cases the mutation table asked for: a named hook that is not an object; a script reached THROUGH A LINK that leaves the folder (realpath containment; a directory
// junction needs no privilege on Windows, a capability probe skips visibly where a link cannot be made); and a script at the folder root whose name merely STARTS with two dots
// (it is inside, so the containment test must read path segments, not a string prefix).
test('08b AG FIXBACK 1, verify.mjs negative path: a named hook that is not an object FAILs', () => {
  const { box, room } = agBox();
  try {
    plantHooks(room, { coalhearth: 5 });
    const r = run(room);
    assert.equal(r.status, 1, 'got:\n' + r.stdout + r.stderr);
    assert.match(agFailLines(r).join('\n'), /FAIL hooks\.json coalhearth: not an object/);
  } finally {
    fs.rmSync(box, { recursive: true, force: true });
  }
});

test('08b AG FIXBACK 1, verify.mjs negative path: a script reached through a link that leaves the plugin folder FAILs (realpath containment)', (t) => {
  const { box, room } = agBox();
  try {
    const outDir = path.join(box, 'out-dir');
    fs.mkdirSync(outDir);
    fs.writeFileSync(path.join(outDir, 'x.js'), '// outside\n');
    try {
      fs.symlinkSync(outDir, path.join(room, 'bin', 'linkdir'), process.platform === 'win32' ? 'junction' : 'dir');
    } catch (e) {
      t.skip('this volume cannot make a directory link here: ' + (e && e.code));
      return;
    }
    plantHooks(room, { coalhearth: { PreInvocation: [{ type: 'command', command: 'node bin/linkdir/x.js PreInvocation', timeout: 10 }], PostToolUse: AG_POST } });
    const r = run(room);
    assert.equal(r.status, 1, 'got:\n' + r.stdout + r.stderr);
    assert.match(agFailLines(r).join('\n'), /FAIL hooks\.json PreInvocation: bin\/linkdir\/x\.js resolves through a link to outside the plugin folder/);
  } finally {
    try { fs.rmdirSync(path.join(room, 'bin', 'linkdir')); } catch { /* absent, or no link was made */ } // unlink the link itself; the recursive delete below never walks through it
    fs.rmSync(box, { recursive: true, force: true });
  }
});

test('08b AG FIXBACK 1, verify.mjs: a script at the folder root whose name starts with two dots is INSIDE the folder (no containment FAIL)', () => {
  const { box, room } = agBox();
  try {
    fs.copyFileSync(path.join(room, 'bin', 'ag-pre-invocation.js'), path.join(room, '..adapter.js'));
    plantHooks(room, { coalhearth: { PreInvocation: [{ type: 'command', command: 'node ..adapter.js PreInvocation', timeout: 10 }], PostToolUse: AG_POST } });
    const r = run(room);
    assert.match(r.stdout, /ok +hooks\.json PreInvocation -> \.\.adapter\.js/);
    assert.doesNotMatch(r.stdout, /outside the plugin folder/);
  } finally {
    fs.rmSync(box, { recursive: true, force: true });
  }
});

// CWK2-027: the gate reads the hook entries and FAILs a shell-string command (the PowerShell expansion class), naming the event.
test('CWK2-027 verify.mjs negative path: a shell-string SessionStart command in hooks/hooks.json FAILs the gate by event name', (t) => {
  const tmp = mkTmp();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  seed(tmp);
  const clean = run(tmp);
  assert.equal(clean.status, 0, 'setup: a pristine copy passes, got:\n' + clean.stdout + clean.stderr);
  assert.ok(clean.stdout.includes('wires SessionStart in exec form'), 'the pristine run names the exec-form check');
  const hj = path.join(tmp, 'hooks', 'hooks.json');
  const manifest = JSON.parse(fs.readFileSync(hj, 'utf8'));
  const h = manifest.hooks.SessionStart[0].hooks[0];
  h.command = 'node "' + h.args[0] + '"';
  delete h.args;
  fs.writeFileSync(hj, JSON.stringify(manifest, null, 2));
  const bad = run(tmp);
  assert.equal(bad.status, 1, 'a shell-string command must FAIL, got:\n' + bad.stdout + bad.stderr);
  assert.ok(bad.stdout.includes('does not wire SessionStart in exec form'), 'the FAIL names the event, got:\n' + bad.stdout);
});

// 15b E1 t105 (finding 1): a handler that keeps command "node" and the right args but loses or changes its `type` is not a Claude Code command hook. hooks-exec-form.test.mjs rejects
// it, so the gate must too, or verify.mjs run alone reports wiring the manifest test refuses.
for (const [label, mutate] of [['missing', (h) => { delete h.type; }], ['changed to "prompt"', (h) => { h.type = 'prompt'; }]]) {
  test(`15b t105 verify.mjs negative path: a hooks/hooks.json handler with its type ${label} FAILs the gate by event name`, (t) => {
    const tmp = mkTmp();
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    seed(tmp);
    assert.equal(run(tmp).status, 0, 'setup: a pristine copy passes');
    const hj = path.join(tmp, 'hooks', 'hooks.json');
    const manifest = JSON.parse(fs.readFileSync(hj, 'utf8'));
    mutate(manifest.hooks.PostToolUse[0].hooks[0]);
    fs.writeFileSync(hj, JSON.stringify(manifest, null, 2));
    const bad = run(tmp);
    assert.equal(bad.status, 1, 'a handler without type "command" must FAIL, got:\n' + bad.stdout + bad.stderr);
    assert.ok(bad.stdout.includes('does not wire PostToolUse in exec form'), 'the FAIL names the event, got:\n' + bad.stdout);
  });
}

// r29a LOW-1: the factory-config read goes through the bounded reader, and a refusal is a named FAIL. These legs hold that reason.
test('verify.mjs negative path: a factory config that is absent FAILs by its named reason', () => {
  const tmp = mkTmp();
  try {
    seed(tmp);
    fs.rmSync(path.join(tmp, 'platform-configs', '.coalhearth.json'));
    const r = run(tmp);
    assert.notStrictEqual(r.status, 0, 'an absent factory config must FAIL the gate, got:\n' + r.stdout + r.stderr);
    assert.match(r.stdout, /FAIL factory config: cannot be read safely \(absent\)/, 'the FAIL names the reason, got:\n' + r.stdout);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('verify.mjs negative path: a factory config over MAX_CONFIG_BYTES FAILs by its named reason', () => {
  const tmp = mkTmp();
  try {
    seed(tmp);
    fs.writeFileSync(path.join(tmp, 'platform-configs', '.coalhearth.json'), 'x'.repeat(1024 * 1024 + 1));
    const r = run(tmp);
    assert.notStrictEqual(r.status, 0, 'an over-bound factory config must FAIL the gate, got:\n' + r.stdout + r.stderr);
    assert.match(r.stdout, /FAIL factory config: cannot be read safely \(too-large\)/, 'the FAIL names the reason, got:\n' + r.stdout);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// a plugin README under the 40-word directory minimum FAILs by name. The source and the copy are the SAME short text, so the
// sync check passes and only the word count can fail it.
test('verify.mjs negative path: a plugin/README.md under 40 words FAILs by name, even when it matches its source', () => {
  const tmp = mkTmp();
  try {
    seed(tmp);
    const short = 'A short plugin README with only eight words.\n';
    fs.writeFileSync(path.join(tmp, 'plugin-src', 'README.md'), short);
    fs.writeFileSync(path.join(tmp, 'plugin', 'README.md'), short);
    const r = run(tmp);
    assert.notStrictEqual(r.status, 0, 'a README under 40 words must FAIL the gate, got:\n' + r.stdout + r.stderr);
    assert.match(r.stdout, /FAIL plugin\/README\.md is \d+ words \(the directory minimum is 40\)/, 'the FAIL names the count, got:\n' + r.stdout);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// The boundary: exactly 40 words passes, 39 fails. Source and copy are the same text, so only the count decides.
function readmeOfWords(n) {
  return Array.from({ length: n }, (_, i) => `word${i}`).join(' ') + '\n';
}

test('verify.mjs: a plugin/README.md of exactly 40 words passes the directory minimum', () => {
  const tmp = mkTmp();
  try {
    seed(tmp);
    fs.writeFileSync(path.join(tmp, 'plugin-src', 'README.md'), readmeOfWords(40));
    fs.writeFileSync(path.join(tmp, 'plugin', 'README.md'), readmeOfWords(40));
    const r = run(tmp);
    assert.strictEqual(r.status, 0, 'exactly 40 words must PASS, got:\n' + r.stdout + r.stderr);
    assert.match(r.stdout, /plugin\/README\.md: 40 words \(minimum 40\)/, 'the PASS line names the count, got:\n' + r.stdout);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('verify.mjs: a plugin/README.md of 39 words FAILs the directory minimum', () => {
  const tmp = mkTmp();
  try {
    seed(tmp);
    fs.writeFileSync(path.join(tmp, 'plugin-src', 'README.md'), readmeOfWords(39));
    fs.writeFileSync(path.join(tmp, 'plugin', 'README.md'), readmeOfWords(39));
    const r = run(tmp);
    assert.notStrictEqual(r.status, 0, '39 words must FAIL, got:\n' + r.stdout + r.stderr);
    assert.match(r.stdout, /FAIL plugin\/README\.md is 39 words \(the directory minimum is 40\)/, 'the FAIL names the count, got:\n' + r.stdout);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
