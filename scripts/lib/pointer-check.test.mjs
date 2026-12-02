// CWK-075 — pointer gate. Driven in memory; `resolve`/`hasEntry` are injected, so no
// fixture tree and no temp dirs.
//
// PLATFORM: every assertion about separators is made EXPLICITLY, never left to the local
// run. A sibling room turned all four of its Unix CI legs red because a test asserted a
// WINDOWS fact as universal — on POSIX a backslash is a legal FILENAME character, not a
// separator, so `..\..\escape.md` resolves INSIDE the repo there. The shipped module was
// never platform-conditional; the test was. Ours asserts the module's own rule (a citation
// is `/`-delimited, and a backslash is rejected outright) which holds identically on both.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { gitEnv } from './git-env.mjs';
import { pointerCandidates, checkPointers, looksPathShaped, deriveCandidateRoots, classifyCheckIgnoreResult, applyCheckIgnoreProbe, isGitTimeout } from './pointer-check.mjs';

// PROBE_SUFFIX, the SAME literal verify.mjs feeds — a shared helper so a test drives the
// exact discover-then-probe pipeline the gate runs, never a hand-simplified stand-in.
const PROBE_SUFFIX = '/.pointer-check-probe';
function runIgnorePipeline({ surfaces, agentHomes = new Set(), runCheckIgnore }) {
  const { candidateRoots, toProbe, homesHeldOut } = deriveCandidateRoots({ surfaces, agentHomes });
  const ignoredRoots = new Set();
  const failMsgs = [];
  applyCheckIgnoreProbe({ toProbe, PROBE_SUFFIX, ignoredRoots, fail: (m) => failMsgs.push(m), runCheckIgnore });
  return { candidateRoots, toProbe, homesHeldOut, ignoredRoots, failMsgs };
}

const OURS = new Set(['scripts', 'lib', 'bin', 'README.md', '.github', 'commands']);
const base = (over = {}) => ({
  ourRoots: OURS,
  ignoredRoots: new Set(),
  agentHomes: new Set(),
  vendorHomes: [],
  hasEntry: () => false,
  resolve: () => 'tracked',
  pending: [],
  ...over,
});
const fails = (f) => f.filter((x) => x.level === 'FAIL').map((x) => x.msg);

// ---------------------------------------------------------------- SHAPE
test('shape: a plain in-tree path is a candidate; the eight rejects are not', () => {
  const t = [
    '`lib/handoff-journal.js`',              // kept
    '`node scripts/verify.mjs`',             // whitespace: a command
    '`<project>/.coalhearth.json`',          // <placeholder>
    '`scripts/*.mjs`',                       // glob
    '`SKILL.md`',                            // no slash: the USER's repo
    '`/etc/passwd`', '`~/.claude/x`', '`https://example.com/a/b`', // outside
    '`../hooks.json`',                       // dot segment
    '`scripts\\lib\\x.mjs`',                 // backslash
  ].join(' ');
  assert.deepEqual(pointerCandidates(t), ['lib/handoff-journal.js']);
});

test('shape: an elided path (`dir/...`) names a set like a glob, not a file; a real name with dots in it is still a candidate', () => {
  assert.deepEqual(pointerCandidates('`scripts/lib/...` `scripts/...` `lib/v1.2.3/x.js` `lib/a...b.js`'), ['lib/v1.2.3/x.js', 'lib/a...b.js']);
});

test('shape: a fenced block is an EXAMPLE, not a claim about this tree', () => {
  const t = '```\n`lib/inside-fence.js`\n```\n`lib/outside.js`\n';
  assert.deepEqual(pointerCandidates(t), ['lib/outside.js']);
});

test('shape: a dot-DIR survives — `.github/workflows/ci.yml` is a real name, not navigation', () => {
  assert.deepEqual(pointerCandidates('`.github/workflows/ci.yml`'), ['.github/workflows/ci.yml']);
});

test('POSIX vs win32, asserted explicitly rather than inferred from the local run', () => {
  // The module rejects the backslash outright, so the token never reaches resolution on
  // EITHER platform. Both joins are computed here only to show the divergence the
  // rejection makes irrelevant: win32 escapes the repo, posix does not.
  assert.deepEqual(pointerCandidates('`scripts/..\\..\\escape.md`'), []);
  assert.ok(path.win32.resolve('C:/repo', 'scripts/..\\..\\escape.md').toLowerCase().indexOf('c:\\repo\\') !== 0,
    'win32 treats the backslash as a separator, so this escapes the repo');
  assert.ok(path.posix.resolve('/repo', 'scripts/..\\..\\escape.md').startsWith('/repo/'),
    'posix treats the backslash as a FILENAME character, so this stays inside');
});

// ---------------------------------------------------------------- THREE STATES
test('a MISSING path FAILs, naming the citer and the token', () => {
  const f = checkPointers(base({
    surfaces: [{ label: 'README.md', text: '`lib/gone.js`' }],
    resolve: () => 'missing',
  }));
  assert.equal(fails(f).length, 1);
  assert.match(fails(f)[0], /README\.md cites `lib\/gone\.js`, which does not resolve/);
});

test('an EXISTING but UNTRACKED path FAILs — "exists" is not "reachable"', () => {
  const f = checkPointers(base({
    surfaces: [{ label: 'README.md', text: '`lib/local-only.js`' }],
    resolve: () => 'untracked',
  }));
  assert.match(fails(f)[0], /exists here but is UNTRACKED — a clone does not have it/);
});

test('a TRACKED path is silent', () => {
  const f = checkPointers(base({ surfaces: [{ label: 'README.md', text: '`lib/real.js`' }] }));
  assert.deepEqual(fails(f), []);
});

// ---------------------------------------------------------------- GITIGNORED
test('a GITIGNORED root FAILs even though resolve() would call it tracked', () => {
  const f = checkPointers(base({
    surfaces: [{ label: 'README.md', text: '`MEMORY.md/notes`' }],
    ourRoots: new Set([...OURS, 'MEMORY.md']),
    ignoredRoots: new Set(['MEMORY.md']),
    resolve: () => 'tracked',
  }));
  assert.match(fails(f)[0], /lives under the gitignored `MEMORY\.md`/);
});

test('a declaration CANNOT launder a gitignored path — the check runs before `pending`', () => {
  const f = checkPointers(base({
    surfaces: [{ label: 'README.md', text: '`MEMORY.md/notes`' }],
    ourRoots: new Set([...OURS, 'MEMORY.md']),
    ignoredRoots: new Set(['MEMORY.md']),
    pending: [{ path: 'MEMORY.md/notes', reason: 'trying to excuse it' }],
  }));
  assert.ok(fails(f).some((m) => /gitignored/.test(m)), fails(f).join(' | '));
});

test('a historyOnly surface is still checked for the gitignored case, and nothing else', () => {
  const ignored = checkPointers(base({
    surfaces: [{ label: 'CHANGELOG.md', text: '`MEMORY.md/x`', historyOnly: true }],
    ourRoots: new Set([...OURS, 'MEMORY.md']),
    ignoredRoots: new Set(['MEMORY.md']),
  }));
  assert.ok(fails(ignored).some((m) => /gitignored/.test(m)));
  const renamed = checkPointers(base({
    surfaces: [{ label: 'CHANGELOG.md', text: '`lib/renamed-away.js`', historyOnly: true }],
    resolve: () => 'missing',
  }));
  assert.deepEqual(fails(renamed), []); // correct on the day it was written
});

// ---------------------------------------------------------------- SCOPE
test('citer-relative: a path resolving only against the citer own dir is IN scope', () => {
  const f = checkPointers(base({
    surfaces: [{ label: 'platform-configs/hooks/README.md', text: '`templates/x.json`' }],
    hasEntry: (dir, name) => dir === 'platform-configs/hooks' && name === 'templates',
    resolve: () => 'missing',
  }));
  assert.match(fails(f)[0], /does not resolve/);
});

test('a path into someone else own tree is OUT of scope, silently and correctly', () => {
  const f = checkPointers(base({
    surfaces: [{ label: 'README.md', text: '`node_modules/pkg/index.js`' }],
    resolve: () => 'missing',
  }));
  assert.deepEqual(fails(f), []);
});

test('an AGENT HOME is excluded even where the root is also ours', () => {
  const f = checkPointers(base({
    surfaces: [{ label: 'README.md', text: '`.claude/coalhearth/session_handoff.json`' }],
    ourRoots: new Set([...OURS, '.claude']),
    agentHomes: new Set(['.claude']),
    resolve: () => 'missing',
  }));
  assert.deepEqual(fails(f), []);
});

test('a VENDOR HOME colliding with a real root of ours is excluded', () => {
  const f = checkPointers(base({
    surfaces: [{ label: 'platform-configs/hooks/README.md', text: '`.github/hooks/coalhearth.json`' }],
    vendorHomes: [{ path: '.github/hooks', reason: 'Copilot CLI home in the USER tree' }],
    resolve: () => 'missing',
  }));
  assert.deepEqual(fails(f), []);
});

test('a VENDOR HOME that no longer collides FAILs as dead weight', () => {
  const f = checkPointers(base({
    surfaces: [],
    vendorHomes: [{ path: '.nowhere/hooks', reason: 'stale' }],
  }));
  assert.match(fails(f)[0], /is not a root of this repo — nothing collides/);
});

// ---------------------------------------------------------------- CIRCULARITY
test('CIRCULAR-COUNT: `checked` does NOT move with the verdict for one in-scope token', () => {
  const run = (state) => {
    const f = checkPointers(base({
      surfaces: [{ label: 'README.md', text: '`lib/x.js`' }],
      resolve: () => state,
    }));
    return [f.checked, fails(f).length];
  };
  assert.deepEqual(run('tracked'), [1, 0]);
  assert.deepEqual(run('untracked'), [1, 1]);
  assert.deepEqual(run('missing'), [1, 1]);
  // Out of scope is the ONE case where checked legitimately drops — the token was never a
  // claim about this tree, so it is not counted and not judged.
  const out = checkPointers(base({
    surfaces: [{ label: 'README.md', text: '`elsewhere/x.js`' }],
    resolve: () => 'missing',
  }));
  assert.deepEqual([out.checked, fails(out).length], [0, 0]);
});

// ---------------------------------------------------------------- HYGIENE
test('an unreadable surface is NAMED as a SKIP, never filtered away by the caller', () => {
  const f = checkPointers(base({ surfaces: [{ label: 'GONE.md', text: null }] }));
  assert.ok(f.some((x) => x.level === 'SKIP' && /could not read GONE\.md/.test(x.msg)));
});

test('no resolve() supplied is a FAIL, never a quiet pass', () => {
  const f = checkPointers({ surfaces: [{ label: 'README.md', text: '`lib/x.js`' }] });
  assert.match(fails(f)[0], /no resolve\(\) supplied/);
});

test('PENDING expiry: a declared path that now resolves FAILs', () => {
  const f = checkPointers(base({
    surfaces: [{ label: 'README.md', text: '`lib/x.js`' }],
    pending: [{ path: 'lib/x.js', reason: 'CWK-000' }],
    resolve: () => 'tracked',
  }));
  assert.match(fails(f)[0], /but it now resolves — delete the entry/);
});

test('PENDING expiry: a declaration no surface cites FAILs as dead weight', () => {
  const f = checkPointers(base({
    surfaces: [{ label: 'README.md', text: 'nothing here' }],
    pending: [{ path: 'lib/never.js', reason: 'CWK-000' }],
    resolve: () => 'missing',
  }));
  assert.match(fails(f)[0], /no in-scope surface cites it — delete the entry/);
});

test('PENDING hygiene: an entry with no reason is a bypass with no author', () => {
  const f = checkPointers(base({
    surfaces: [{ label: 'README.md', text: '`lib/x.js`' }],
    pending: [{ path: 'lib/x.js' }],
    resolve: () => 'missing',
  }));
  assert.ok(fails(f).some((m) => /with no reason/.test(m)), fails(f).join(' | '));
});

test('a repeated token is judged once per surface, not once per occurrence', () => {
  const f = checkPointers(base({
    surfaces: [{ label: 'README.md', text: '`lib/gone.js` and again `lib/gone.js`' }],
    resolve: () => 'missing',
  }));
  assert.equal(fails(f).length, 1);
  assert.equal(f.checked, 1);
});

// ---------------------------------------------------------------- CWK-079: looksPathShaped
test('looksPathShaped: a trailing slash is accepted with no check on what precedes it', () => {
  assert.equal(looksPathShaped('scripts/'), true);
  assert.equal(looksPathShaped('a/'), true);
});

test('looksPathShaped: a `.ext`-shaped last segment is accepted', () => {
  assert.equal(looksPathShaped('scripts/verify.mjs'), true);
  assert.equal(looksPathShaped('README.md'), true);
});

test('looksPathShaped: an extensionless last segment is rejected — the NAMED residue', () => {
  assert.equal(looksPathShaped('scripts/lib'), false);
  assert.equal(looksPathShaped('lib/gone'), false);
});

test('looksPathShaped: a trailing `:line` or `:line-line` suffix is stripped before the test', () => {
  assert.equal(looksPathShaped('scripts/verify.mjs:42'), true);
  assert.equal(looksPathShaped('scripts/verify.mjs:42-50'), true);
  assert.equal(looksPathShaped('scripts/lib:42'), false);
});

// ---------------------------------------------------------------- CWK-079: deriveCandidateRoots
test('deriveCandidateRoots: candidateRoots are shape-QUALIFIED first segments, existence-independent', () => {
  const { candidateRoots } = deriveCandidateRoots({
    surfaces: [{ label: 'README.md', text: '`lib/real.js` `commands/x.md` `scripts/lib`' }],
  });
  // `lib/real.js` and `commands/x.md` both shape-qualify (`.ext`-suffixed) -> `lib`, `commands`.
  // `scripts/lib` is extensionless -> shape-REJECTED at looksPathShaped, so `scripts` never
  // becomes a candidate from THIS token alone (its own non-locality residue, pinned below).
  assert.deepEqual([...candidateRoots].sort(), ['commands', 'lib']);
});

test('deriveCandidateRoots: agent homes are held out BEFORE the probe, never returned in toProbe', () => {
  const { toProbe, homesHeldOut } = deriveCandidateRoots({
    surfaces: [{ label: 'README.md', text: '`.claude/coalhearth/x.json` `lib/real.js`' }],
    agentHomes: new Set(['.claude']),
  });
  assert.deepEqual(toProbe.sort(), ['lib']);
  assert.equal(homesHeldOut, 1);
});

test('deriveCandidateRoots: no surfaces is empty and never crashes', () => {
  const a = deriveCandidateRoots({ surfaces: [] });
  assert.deepEqual([...a.candidateRoots], []);
  assert.deepEqual(a.toProbe, []);
  assert.equal(a.homesHeldOut, 0);
});

// ---------------------------------------------------------------- CWK-090 fix 1: classifyCheckIgnoreResult
test('classifyCheckIgnoreResult: exit 0 and exit 1 BOTH succeed -- 1 means "none ignored", not an error', () => {
  assert.deepEqual(classifyCheckIgnoreResult({ status: 0, stdout: 'lib/.pointer-check-probe\n' }), { ok: true, stdout: 'lib/.pointer-check-probe\n' });
  assert.deepEqual(classifyCheckIgnoreResult({ status: 1, stdout: '' }), { ok: true, stdout: '' });
});

test('classifyCheckIgnoreResult: a spawn error is NOT ok', () => {
  const v = classifyCheckIgnoreResult({ error: new Error('ENOENT') });
  assert.equal(v.ok, false);
  assert.match(v.message, /failed to spawn: ENOENT/);
});

test('classifyCheckIgnoreResult: FIX 1 -- status 128 (or any non-0/1) is NOT ok, and names the status + stderr', () => {
  const v = classifyCheckIgnoreResult({ status: 128, stdout: '', stderr: 'fatal: bad object HEAD\nmore\n' });
  assert.equal(v.ok, false);
  assert.match(v.message, /exited 128 -- fatal: bad object HEAD/);
});

// r23c (flake, EPIPE): when git exits BEFORE it reads stdin (a core.bare=true repo refuses at once), a spawnSync
// that is still writing `input` gets the pipe error AND the real status. That is the child's answer, not a spawn
// failure: the verdict must name the status and stderr. EPIPE (POSIX) and EOF (Windows, measured 2026-10-24 with
// core.bare=true and an input over the pipe buffer) are the two codes. Any other pairing stays fail-closed.
const PIPE_CLOSED = (code) => Object.assign(new Error(`spawnSync git ${code}`), { code });
const NO_WORK_TREE = 'fatal: this operation must be run in a work tree\n';

test('classifyCheckIgnoreResult: r23c -- EPIPE beside status 128 names the EXIT, not a spawn failure (POSIX pipe race)', () => {
  const v = classifyCheckIgnoreResult({ error: PIPE_CLOSED('EPIPE'), status: 128, stdout: '', stderr: NO_WORK_TREE });
  assert.equal(v.ok, false);
  assert.match(v.message, /exited 128 -- fatal: this operation must be run in a work tree/);
  assert.doesNotMatch(v.message, /failed to spawn/);
});

test('classifyCheckIgnoreResult: r23c -- EOF beside status 128 names the EXIT (Windows pipe race, measured)', () => {
  const v = classifyCheckIgnoreResult({ error: PIPE_CLOSED('EOF'), status: 128, stdout: '', stderr: NO_WORK_TREE });
  assert.equal(v.ok, false);
  assert.match(v.message, /exited 128 -- fatal: this operation must be run in a work tree/);
  assert.doesNotMatch(v.message, /failed to spawn/);
});

test('classifyCheckIgnoreResult: r23c -- a pipe error with no stderr still names the status, with no dangling separator', () => {
  const v = classifyCheckIgnoreResult({ error: PIPE_CLOSED('EPIPE'), status: 128, stdout: '', stderr: '' });
  assert.equal(v.message, 'git check-ignore --stdin exited 128 -- cannot tell which cited roots are gitignored');
});

test('classifyCheckIgnoreResult: r23c FAIL-CLOSED -- a pipe error beside status 0 is a PARTIAL answer (input may not have reached git), never clean', () => {
  const v = classifyCheckIgnoreResult({ error: PIPE_CLOSED('EPIPE'), status: 0, stdout: 'a/.probe\n', stderr: '' });
  assert.equal(v.ok, false);
  assert.match(v.message, /exited 0 but the stdin write failed \(spawnSync git EPIPE\) -- the answer may be partial/);
  assert.doesNotMatch(v.message, /failed to spawn/);
});

test('classifyCheckIgnoreResult: r23c FAIL-CLOSED -- a pipe error beside status 1 is a PARTIAL answer (git may have stopped reading), never clean', () => {
  const v = classifyCheckIgnoreResult({ error: PIPE_CLOSED('EOF'), status: 1, stdout: '', stderr: '' });
  assert.equal(v.ok, false);
  assert.match(v.message, /exited 1 but the stdin write failed \(spawnSync git EOF\) -- the answer may be partial/);
  assert.doesNotMatch(v.message, /failed to spawn/);
});

test('classifyCheckIgnoreResult: r23c FAIL-CLOSED -- a pipe error beside NO status stays "failed to spawn"', () => {
  const v = classifyCheckIgnoreResult({ error: PIPE_CLOSED('EPIPE'), status: null, stdout: '', stderr: '' });
  assert.equal(v.ok, false);
  assert.match(v.message, /failed to spawn: spawnSync git EPIPE/);
});

test('classifyCheckIgnoreResult: CW-018 -- a status 128 is git\'s answer whatever error rides with it (status first): names the exit, never "failed to spawn"', () => {
  const v = classifyCheckIgnoreResult({ error: PIPE_CLOSED('ENOENT'), status: 128, stdout: '', stderr: NO_WORK_TREE });
  assert.equal(v.ok, false);
  assert.match(v.message, /exited 128 -- fatal: this operation must be run in a work tree/);
  assert.doesNotMatch(v.message, /failed to spawn/);
});

// CW-018 (order r29ec): the STATUS is read first. A status 0 or 1 that arrives WITH an error is a PARTIAL answer:
// git answered, but the stdin write failed, so the answer may be incomplete. It fails with a message that says so,
// never "failed to spawn" and never clean. Red on the error-first code, which called this a spawn failure.
test('classifyCheckIgnoreResult: CW-018 -- status 0 WITH an error is a PARTIAL answer, not a spawn failure, and never clean', () => {
  const v = classifyCheckIgnoreResult({ error: Object.assign(new Error('write EPIPE'), { code: 'ENOENT' }), status: 0, stdout: 'a/.probe\n', stderr: '' });
  assert.equal(v.ok, false);
  assert.match(v.message, /exited 0 but the stdin write failed \(write EPIPE\) -- the answer may be partial/);
  assert.doesNotMatch(v.message, /failed to spawn/);
});

// r25a INSPECT LOW-1 (M13), re-keyed by CW-018: the status decides the verdict, so a pipe word in error.message must not
// move it. Both words, status 0 with a non-pipe code: the same PARTIAL answer, the word echoed only inside its message.
for (const word of ['EPIPE', 'EOF']) {
  test(`classifyCheckIgnoreResult: CWK2-061 -- a "${word}" word in error.message does not move the verdict: status 0 is a PARTIAL answer, keyed on the status (never the message)`, () => {
    const v = classifyCheckIgnoreResult({ error: Object.assign(new Error(`write ${word}`), { code: 'ENOENT' }), status: 0, stdout: '', stderr: '' });
    assert.equal(v.ok, false);
    assert.match(v.message, /exited 0 but the stdin write failed \(write /);
    assert.doesNotMatch(v.message, /failed to spawn/);
  });
}

// r23c REAL-GIT leg: no fake pipe error. A core.bare=true repo makes git refuse before it reads stdin (exit 128);
// an input past the 64 KB pipe buffer then makes the parent's write fail with the pipe code. Measured on this box
// 2026-10-24: EOF beside status 128 at 65,550 bytes and at 4 MB and 16 MB, status 128 with no error at 9 bytes.
test('r23c real path: a core.bare repo refusing check-ignore with input past the pipe buffer names the EXIT, never a spawn failure', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r23c-pipe-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = gitEnv(path.dirname(dir));
  const g = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', env, timeout: 30000 });
  assert.equal(g(['init', '-q']).status, 0, 'setup: git init');
  assert.equal(g(['config', 'core.bare', 'true']).status, 0, 'setup: core.bare=true');
  const input = ('a/.pointer-check-probe-' + 'x'.repeat(40) + '\n').repeat(2000);
  const ci = spawnSync('git', ['check-ignore', '--stdin'], { cwd: dir, encoding: 'utf8', env, input, maxBuffer: 1 << 26, timeout: 30000 });
  const v = classifyCheckIgnoreResult(ci);
  assert.equal(v.ok, false);
  assert.match(v.message, /exited 128 -- fatal: this operation must be run in a work tree/, `${v.message} (error ${ci.error ? ci.error.code : 'none'})`);
  assert.doesNotMatch(v.message, /failed to spawn/);
});

// ---------------------------------------------------------------- CWK-090 fix 1: applyCheckIgnoreProbe (the WIRING)
test('applyCheckIgnoreProbe: a healthy run populates ignoredRoots, never calls fail()', () => {
  const ignoredRoots = new Set();
  const failMsgs = [];
  applyCheckIgnoreProbe({
    toProbe: ['lib'], PROBE_SUFFIX, ignoredRoots, fail: (m) => failMsgs.push(m),
    runCheckIgnore: () => ({ status: 0, stdout: 'lib/.pointer-check-probe\n' }),
  });
  assert.deepEqual([...ignoredRoots], ['lib']);
  assert.deepEqual(failMsgs, []);
});

// FIX 1's own lesson, ported: CoalMine's INSPECT caught that a well-tested CLASSIFIER can sit
// entirely unwired to the GATE -- mutating the gate's own call site (`if (!verdict.ok)` ->
// `if (false)`) left its suite green. So this test targets the WIRING function itself, not
// the classifier: mutate what applyCheckIgnoreProbe DOES with a `{ ok: false }` verdict.
test('applyCheckIgnoreProbe: FIX 1 WIRING -- a non-ok verdict calls fail() and does NOT populate ignoredRoots', () => {
  const ignoredRoots = new Set();
  const failMsgs = [];
  applyCheckIgnoreProbe({
    toProbe: ['lib'], PROBE_SUFFIX, ignoredRoots, fail: (m) => failMsgs.push(m),
    runCheckIgnore: () => ({ status: 128, stdout: '', stderr: 'fatal: broken\n' }),
  });
  assert.deepEqual([...ignoredRoots], [], 'a FAILED probe must never silently read as zero ignored');
  assert.equal(failMsgs.length, 1);
  assert.match(failMsgs[0], /exited 128 -- fatal: broken/);
});

test('applyCheckIgnoreProbe: an empty toProbe never calls runCheckIgnore at all', () => {
  let called = false;
  applyCheckIgnoreProbe({ toProbe: [], PROBE_SUFFIX, ignoredRoots: new Set(), fail: () => {}, runCheckIgnore: () => { called = true; return { status: 0, stdout: '' }; } });
  assert.equal(called, false);
});

// ---------------------------------------------------------------- CWK-090 fix 2: PROBE_SUFFIX
test('the probe feed is a path UNDER the root, never the bare root', () => {
  let sentInput = null;
  runIgnorePipeline({
    surfaces: [{ label: 'README.md', text: '`lib/real.js`' }],
    runCheckIgnore: (input) => { sentInput = input; return { status: 1, stdout: '' }; },
  });
  assert.equal(sentInput, 'lib/.pointer-check-probe\n');
});

test('a returned probe line has the suffix stripped to recover the bare root', () => {
  const { ignoredRoots } = runIgnorePipeline({
    surfaces: [{ label: 'README.md', text: '`lib/real.js`' }],
    runCheckIgnore: () => ({ status: 0, stdout: 'lib/.pointer-check-probe\n' }),
  });
  assert.deepEqual([...ignoredRoots], ['lib']);
});

// ---------------------------------------------------------------- CWK-079: NON-LOCALITY
// A shape-rejected token is NOT exempt from the check. It is still probed and can still FAIL
// the moment ANY OTHER path-shaped citation shares its first segment — because ignoredRoots is
// a per-ROOT set, never a per-TOKEN one. Two plants, both drawn from this room's own tree
// shape (a real extensionless path, `lib`, beside a real `.mjs`-suffixed sibling):
test('NON-LOCALITY: an extensionless plant ALONE never contributes its root -> silent', () => {
  const surfaces = [{ label: 'README.md', text: '`lib/gone`' }];
  const { ignoredRoots } = runIgnorePipeline({ surfaces, runCheckIgnore: (input) => ({ status: 0, stdout: input }) });
  // `lib` never reached candidateRoots (shape-rejected), so the probe was never asked about
  // it and cannot have marked it ignored -- this is the residue named at deriveCandidateRoots.
  assert.deepEqual([...ignoredRoots], []);
  const findings = checkPointers(base({ surfaces, ignoredRoots, resolve: () => 'tracked' }));
  assert.deepEqual(fails(findings), []);
});

test('NON-LOCALITY: the SAME extensionless plant beside a path-shaped sibling under the same root -> BOTH FAIL', () => {
  const surfaces = [{ label: 'README.md', text: '`lib/gone` and `lib/real.js`' }];
  // the stub echoes back whatever it is asked about as ignored -- `lib` is asked about only
  // because `lib/real.js` (the sibling) shape-qualifies and exposes the root to the probe.
  const { candidateRoots, toProbe, ignoredRoots } = runIgnorePipeline({ surfaces, runCheckIgnore: (input) => ({ status: 0, stdout: input }) });
  assert.deepEqual([...candidateRoots], ['lib']);
  assert.deepEqual(toProbe, ['lib']);
  assert.deepEqual([...ignoredRoots], ['lib']);
  const findings = checkPointers(base({ surfaces, ignoredRoots, resolve: () => 'tracked' }));
  // BOTH tokens FAIL as gitignored -- the extensionless one (`lib/gone`, shape-rejected at
  // discovery) is judged identically to the shape-accepted one, because checkPointers never
  // consults looksPathShaped at all; it only reads the ignoredRoots SET the sibling exposed.
  assert.equal(fails(findings).length, 2);
  assert.ok(fails(findings).every((m) => /lives under the gitignored `lib`/.test(m)), fails(findings).join(' | '));
});

// CWK-120 finding #7 (CodeRabbit, Minor), verified at the live tree: pointerCandidates stripped fenced blocks with
// `/^```[\s\S]*?^```/gm` -- unindented BACKTICK fences only. CommonMark also allows TILDE fences, up to three
// spaces of indentation, a longer fence that CONTAINS a shorter fence line, and an unclosed fence that runs to the end
// of the document; a path inside any of those examples reached checkPointers and could fail the gate as a real citation.
// (link-check.mjs's own fence scanner already handles the character and length rules; this module imports nothing, so it
// carries its own small scanner rather than a shared one.)
test('fence: a TILDE fence is an example too (CWK-120 #7)', () => {
  assert.deepEqual(pointerCandidates('~~~\n`lib/inside-tilde.js`\n~~~\n`lib/outside.js`\n'), ['lib/outside.js']);
});

test('fence: a fence indented by up to three spaces is a fence; four spaces is NOT (an indented code block)', () => {
  assert.deepEqual(pointerCandidates('  ```\n`lib/inside.js`\n  ```\n`lib/outside.js`\n'), ['lib/outside.js']);
  assert.deepEqual(pointerCandidates('   ~~~\n`lib/inside.js`\n   ~~~\n'), []);
  assert.deepEqual(pointerCandidates('    ```\n`lib/kept.js`\n    ```\n'), ['lib/kept.js'], 'four spaces is not a fence opener -- unchanged from before, and named as a bound');
});

test('fence: a LONGER fence is not closed by a shorter fence line inside it', () => {
  const t = '````\n```\n`lib/inside.js`\n```\n````\n`lib/outside.js`\n';
  assert.deepEqual(pointerCandidates(t), ['lib/outside.js']);
});

test('fence: only a closer of the SAME character and at least the same length closes it', () => {
  const t = '```\n`lib/in-a.js`\n~~~\n`lib/in-b.js`\n```\n`lib/outside.js`\n';
  assert.deepEqual(pointerCandidates(t), ['lib/outside.js']);
});

test('fence: an UNCLOSED fence runs to the end of the document (CommonMark), and an info string does not stop it opening', () => {
  assert.deepEqual(pointerCandidates('`lib/before.js`\n```js\n`lib/inside.js`\n'), ['lib/before.js']);
});

test('fence: CRLF text is handled the same', () => {
  assert.deepEqual(pointerCandidates('```\r\n`lib/inside.js`\r\n```\r\n`lib/outside.js`\r\n'), ['lib/outside.js']);
});

// ---------------------------------------------------------------- r35a L6: a git child that hit its deadline is named as one
test('r35a L6: a check-ignore child that hit its deadline is NAMED as a timeout, never as a failed spawn', () => {
  const timedOut = Object.assign(new Error('spawnSync git ETIMEDOUT'), { code: 'ETIMEDOUT' });
  const v = classifyCheckIgnoreResult({ error: timedOut, status: null, signal: 'SIGTERM', stdout: '', stderr: '' });
  assert.equal(v.ok, false);
  assert.match(v.message, /timed out/);
  assert.doesNotMatch(v.message, /failed to spawn/);
});

test('r35a L6: isGitTimeout is true for a deadline (ETIMEDOUT) or a kill signal with no status; false for a missing git, a normal exit, and no error', () => {
  assert.equal(isGitTimeout({ code: 'ETIMEDOUT', status: null, signal: 'SIGTERM' }), true);
  assert.equal(isGitTimeout({ status: null, signal: 'SIGTERM' }), true);
  assert.equal(isGitTimeout({ code: 'ENOENT' }), false);
  assert.equal(isGitTimeout({ status: 128, signal: null }), false);
  assert.equal(isGitTimeout(undefined), false);
});
