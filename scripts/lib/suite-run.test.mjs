// suite-run.test.mjs -- 08e RUNNER BUILD: the suite is judged by the TAP, never by an exit code alone (testing.md; the 08d pending decision 1), and a hang before the first test is
// bounded by the whole-run deadline's tree kill (the R20 named gap). Hermetic: the fixtures are written into a scratch folder at run time; every child runs under a heap cap and
// a finite clock. RED before 08e: scripts/test.mjs judged one `node --test` child by its exit code (a planted file that called process.exit(0) before its tests read green;
// a planted file that hung at its top level ran to the outer kill; measured, scratchpad/r08e/coder/red-old.txt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { STATUS } from './wave-run.mjs';
import { expectProblems, judgeNames, applyFloor, testTotals, runSuite, runPinned, cli } from './suite-run.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-run-test-'));
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const LIMITS = { heapMb: 512, fileTimeoutMs: 20000, deadlineMs: 60000 };

const FIXTURES = {
  'three.fixture.mjs': "import { test } from 'node:test';\ntest('alpha', () => {});\ntest('beta', () => {});\ntest('gamma', () => {});\n",
  'four.fixture.mjs': "import { test } from 'node:test';\ntest('alpha', () => {});\ntest('beta', () => {});\ntest('gamma', () => {});\ntest('delta', () => {});\n",
  // the first test passes, the second ends the process with exit 0 from a timer: the TAP shows ONE test and "# pass 1", exit 0, and no VACUOUS tell (the named open of
  // wave-run.mjs, measured on Node 24.19; a plain process.exit(0) in the test body is VACUOUS instead, because the file-level line is then the only result)
  'exit-after-first.fixture.mjs': "import { test } from 'node:test';\ntest('alpha', async () => { await new Promise((r) => setTimeout(r, 50)); });\ntest('beta', async () => { await new Promise(() => setTimeout(() => process.exit(0), 300)); });\ntest('gamma', () => {});\n",
  'exit-before.fixture.mjs': "import { test } from 'node:test';\nprocess.exit(0);\ntest('alpha', () => {});\n",
  'fail.fixture.mjs': "import { test } from 'node:test'; import assert from 'node:assert/strict';\ntest('alpha', () => assert.equal(1, 2));\n",
  'slow.fixture.mjs': "import { test } from 'node:test';\ntest('alpha', async () => { await new Promise((r) => setTimeout(r, 2500)); });\n",
  'skip.fixture.mjs': "import { test } from 'node:test';\ntest('alpha', { skip: 'no link here' }, () => {});\n",
  'pass-and-skip.fixture.mjs': "import { test } from 'node:test';\ntest('runs', () => {});\ntest('platform leg', { skip: 'no link here' }, () => {});\n",
  'heap.fixture.mjs': "import { test } from 'node:test'; import fs from 'node:fs'; import v8 from 'node:v8';\ntest('alpha', () => { fs.writeFileSync(process.env.HEAP_FILE, String(v8.getHeapStatistics().heap_size_limit)); });\n",
  'marker.fixture.mjs': "import { test } from 'node:test'; import fs from 'node:fs';\ntest('alpha', () => { fs.writeFileSync(process.env.MARKER_FILE, 'ran'); });\n",
  // a hang BEFORE the first test: --test-timeout never applies; it starts a grandchild, records its pid, and keeps its own event loop alive for ever
  'top-hang.fixture.mjs': "import { spawn } from 'node:child_process'; import fs from 'node:fs';\nconst c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });\nfs.writeFileSync(process.env.GRANDCHILD_PID_FILE, String(c.pid));\nsetInterval(() => {}, 1000);\nawait new Promise(() => {});\n",
};
// A POSIX pipe, simulated (a Windows pipe is blocking, so the loss cannot happen there): the first 32 KiB a file process writes go through at once (the kernel buffer), the rest is queued and
// dies with process.exit() -- unless the stream was switched to blocking, which is what scripts/lib/stdout-sync.mjs does. Installed only in the test FILE's own process (the runner's child).
const SIM = [
  "if (process.env.NODE_TEST_CONTEXT === 'child-v8') {",
  '  const out = process.stdout;',
  '  let written = 0;',
  '  let blocking = false;',
  '  const h = out._handle;',
  "  if (h && typeof h.setBlocking === 'function') { const real = h.setBlocking.bind(h); h.setBlocking = (v) => { blocking = !!v; return real(v); }; }",
  '  const realWrite = out.write.bind(out);',
  '  out.write = function (chunk, enc, cb) {',
  "    const n = typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;",
  '    const direct = blocking || written + n <= 32768;',
  '    written += n;',
  '    if (direct) return realWrite(chunk, enc, cb);',
  '    setTimeout(() => realWrite(chunk, enc, cb), 400);',
  '    return true;',
  '  };',
  '}',
  '',
].join(String.fromCharCode(10));
fs.writeFileSync(path.join(SANDBOX, 'async-pipe.sim.mjs'), SIM);
const SIM_NODE_OPTIONS = '--import ' + pathToFileURL(path.join(SANDBOX, 'async-pipe.sim.mjs')).href;
const MANY = 300;
fs.writeFileSync(path.join(SANDBOX, 'many.fixture.mjs'), "import { test } from 'node:test';" + String.fromCharCode(10) + 'for (let i = 0; i < ' + MANY + "; i++) test('t' + i, () => {});" + String.fromCharCode(10));
for (const [name, text] of Object.entries(FIXTURES)) fs.writeFileSync(path.join(SANDBOX, name), text);
const fx = (...names) => names.map((n) => `${n}.fixture.mjs`);
const byName = (run, file) => run.results.find((r) => r.file === file);
// The children of this helper get the sandbox as their home and temp folders (the canon's sandboxEnv shape); a test that passes its own env keeps it.
const sandboxEnv = (extra = {}) => ({ ...process.env, HOME: SANDBOX, USERPROFILE: SANDBOX, TEMP: SANDBOX, TMP: SANDBOX, TMPDIR: SANDBOX, ...extra });
const run = (opts) => runSuite({ cwd: SANDBOX, env: sandboxEnv(), serial: true, ...LIMITS, ...opts });

// The child's check of its temp keys: each names the sandbox or a folder inside it, compared on real paths (never by a text prefix).
const INSIDE_SANDBOX_CHECK = "function insideSandbox(home) { for (const k of ['TEMP', 'TMP', 'TMPDIR']) { const rel = path.relative(fs.realpathSync.native(home), fs.realpathSync.native(process.env[k])); assert.ok(rel === '' || (rel.split(path.sep)[0] !== '..' && !path.isAbsolute(rel)), k + ' is ' + process.env[k]); } }";

// r29dt: a child the runner starts must see the sandbox as its home and temp folders, never the operator's. The fixture embeds the expected
// folders when it is written, so the child itself asserts them; a child that inherited the real environment fails the file.
test('runSuite: a child started with the default env sees the sandbox as HOME and USERPROFILE, and its temp folders inside it', async () => {
  const want = { HOME: SANDBOX, USERPROFILE: SANDBOX };
  fs.writeFileSync(path.join(SANDBOX, 'env-probe.fixture.mjs'),
    "import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';" + String.fromCharCode(10)
    + 'const want = ' + JSON.stringify(want) + ';' + String.fromCharCode(10)
    + INSIDE_SANDBOX_CHECK + String.fromCharCode(10)
    + "test('the child runs in the sandbox', () => { for (const k of Object.keys(want)) assert.equal(process.env[k], want[k], k); insideSandbox(want.HOME); });" + String.fromCharCode(10));
  const r = await run({ files: ['env-probe.fixture.mjs'], expect: { floors: { 'env-probe.fixture.mjs': 1 }, names: {} } });
  const probe = byName(r, 'env-probe.fixture.mjs');
  assert.equal(probe.status, STATUS.PASS, `the child saw the operator's folders: ${probe.reason}`);
});

// r29du: the names lane (runPinned) takes the env it is given; its child must see the sandbox as home and temp folders, like the runWaves lane.
test('runPinned: a names-lane child started with the sandboxed env sees the sandbox as HOME, USERPROFILE, TEMP, TMP and TMPDIR -- RED on env: process.env', async () => {
  const want = { HOME: SANDBOX, USERPROFILE: SANDBOX, TEMP: SANDBOX, TMP: SANDBOX, TMPDIR: SANDBOX };
  fs.writeFileSync(path.join(SANDBOX, 'pinned-env-probe.fixture.mjs'),
    "import { test } from 'node:test'; import assert from 'node:assert/strict';" + String.fromCharCode(10)
    + 'const want = ' + JSON.stringify(want) + ';' + String.fromCharCode(10)
    + "test('the pinned child runs in the sandbox', () => { for (const k of Object.keys(want)) assert.equal(process.env[k], want[k], k); });" + String.fromCharCode(10));
  const p = await runPinned({ file: 'pinned-env-probe.fixture.mjs', cwd: SANDBOX, env: sandboxEnv(), ...LIMITS, fileClockMs: 60000 });
  assert.equal(p.result.status, STATUS.PASS, `the pinned child saw the operator's folders: ${p.result.reason}`);
});

// The names lane starts its files itself, so it hands each child no GIT_ name, in any case, as wave-run does; an unrelated name is kept.
test('runPinned: a names-lane child is handed no GIT_ name, in any case, and another planted name still reaches it -- RED before the names lane drops them', async () => {
  const planted = { GIT_DIR: path.join(SANDBOX, 'elsewhere', '.git'), GIT_INDEX_FILE: path.join(SANDBOX, 'index'), git_prefix: 'x/', PINNED_PROBE: 'kept' };
  fs.writeFileSync(path.join(SANDBOX, 'pinned-git-names.fixture.mjs'), [
    "import { test } from 'node:test'; import assert from 'node:assert/strict';",
    "test('the pinned child sees no GIT_ name and keeps the probe', () => {",
    "  assert.deepEqual(Object.keys(process.env).filter((k) => /^GIT_/i.test(k)), []);",
    "  assert.equal(process.env.git_prefix, undefined);",
    "  assert.equal(process.env.PINNED_PROBE, 'kept');",
    '});',
    '',
  ].join(String.fromCharCode(10)));
  const p = await runPinned({ file: 'pinned-git-names.fixture.mjs', cwd: SANDBOX, env: sandboxEnv(planted), ...LIMITS, fileClockMs: 60000 });
  assert.equal(p.result.status, STATUS.PASS, `the pinned child saw a GIT_ name, or lost the probe: ${p.result.reason}`);
});

// ---- the pure parts -----------------------------------------------------------------------------------------------------------------------
test('expectProblems: a complete manifest has none; a file with no entry, in both tables, a stray entry, a bad floor and a bad names list are each named', () => {
  const files = ['a.test.mjs', 'b.test.mjs'];
  assert.deepEqual(expectProblems({ floors: { 'a.test.mjs': 3 }, names: { 'b.test.mjs': ['x'] } }, files), []);
  assert.match(expectProblems({ floors: { 'a.test.mjs': 3 }, names: {} }, files).join('|'), /b\.test\.mjs has no entry/);
  assert.match(expectProblems({ floors: { 'a.test.mjs': 3, 'b.test.mjs': 1 }, names: { 'b.test.mjs': ['x'] } }, files).join('|'), /b\.test\.mjs is listed in both/);
  assert.match(expectProblems({ floors: { 'a.test.mjs': 3, 'b.test.mjs': 1, 'c.test.mjs': 1 }, names: {} }, files).join('|'), /floors names c\.test\.mjs, which is not in the roster/);
  assert.match(expectProblems({ floors: { 'a.test.mjs': 1 }, names: { 'b.test.mjs': ['x'], 'z.test.mjs': ['y'] } }, files).join('|'), /names names z\.test\.mjs, which is not in the roster/);
  for (const bad of [0, -1, 1.5, '3', null]) assert.match(expectProblems({ floors: { 'a.test.mjs': bad, 'b.test.mjs': 1 }, names: {} }, files).join('|'), /floor of a\.test\.mjs must be a whole number/);
  for (const bad of [[], [''], [1], 'x', null]) assert.match(expectProblems({ floors: { 'a.test.mjs': 1 }, names: { 'b.test.mjs': bad } }, files).join('|'), /names of b\.test\.mjs must be a non-empty list/);
  assert.match(expectProblems(null, files).join('|'), /must hold a "floors" object and a "names" object/);
  assert.match(expectProblems({ floors: {} }, files).join('|'), /must hold a "floors" object and a "names" object/);
});

test('judgeNames: missing and extra names are told apart, and a name listed twice must be reported twice', () => {
  assert.deepEqual(judgeNames(['a', 'b'], ['b', 'a']), { missing: [], extra: [] });
  assert.deepEqual(judgeNames(['a', 'b', 'c'], ['a']), { missing: ['b', 'c'], extra: [] });
  assert.deepEqual(judgeNames(['a'], ['a', 'z', 'y']), { missing: [], extra: ['z', 'y'] });
  assert.deepEqual(judgeNames(['a', 'a'], ['a']), { missing: ['a'], extra: [] });
  assert.deepEqual(judgeNames(['a'], ['a', 'a']), { missing: [], extra: ['a'] });
});

test('applyFloor: below the floor turns a PASS or a SKIP into FAIL naming both numbers; at or above it, and any other status, are untouched', () => {
  const r = (status, tests) => ({ file: 'a.test.mjs', status, reason: '', counts: tests === null ? null : { tests } });
  assert.equal(applyFloor(r(STATUS.PASS, 3), 3).status, STATUS.PASS);
  assert.equal(applyFloor(r(STATUS.PASS, 9), 3).status, STATUS.PASS);
  const low = applyFloor(r(STATUS.PASS, 2), 3);
  assert.equal(low.status, STATUS.FAIL);
  assert.match(low.reason, /ran 2 test\(s\), below its floor of 3/);
  assert.equal(applyFloor(r(STATUS.SKIP, 1), 3).status, STATUS.FAIL);
  for (const s of [STATUS.FAIL, STATUS.VACUOUS, STATUS.NOT_RUN]) assert.equal(applyFloor(r(s, 0), 3).status, s);
  assert.equal(applyFloor(r(STATUS.PASS, null), 3).status, STATUS.FAIL, 'a pass with no counts has run no test');
});

test('testTotals: sums tests, passes and skipped TESTS over the files that reported a summary, and passes over a file with none', () => {
  const r = (counts) => ({ file: 'x', counts });
  assert.deepEqual(testTotals([]), { tests: 0, pass: 0, skipped: 0 });
  assert.deepEqual(testTotals([r({ tests: 5, pass: 4, skipped: 1 }), r({ tests: 3, pass: 3, skipped: 0 }), r(null), undefined, r({ tests: 2, pass: 0, skipped: 2 })]), { tests: 10, pass: 7, skipped: 3 });
});

// ---- the loss at the end of a file process on a POSIX pipe (08e RUNNER RED FIX) ------------------------------------------------------------------------------------------
test('the simulation bites: a plain node --test --test-force-exit child of 300 tests reports fewer than 300 when its stdout queues writes (no stdout-sync preload anywhere)', () => {
  const env = sandboxEnv({ NODE_OPTIONS: SIM_NODE_OPTIONS });
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-force-exit', 'many.fixture.mjs'], { cwd: SANDBOX, encoding: 'utf8', timeout: 60000, env });
  const m = /# tests (\d+)/.exec(r.stdout);
  assert.ok(!m || Number(m[1]) < MANY, 'the control must lose events, or the leg below proves nothing: ' + (m ? m[0] : 'no summary'));
});

test('the names lane, which runs outside wave-run, still puts the canon preload on its child: all 300 listed names are reported when stdout would queue writes (a POSIX pipe) -- RED before the RED FIX', async () => {
  const names = Array.from({ length: MANY }, (_, i) => 't' + i);
  const r = await run({ files: ['many.fixture.mjs'], env: sandboxEnv({ NODE_OPTIONS: SIM_NODE_OPTIONS }), expect: { floors: {}, names: { 'many.fixture.mjs': names } } });
  const res = byName(r, 'many.fixture.mjs');
  assert.equal(res.status, STATUS.PASS, res.reason);
  assert.equal(r.exitCode, 0);
});

// ---- the waved files: floors ----------------------------------------------------------------------------------------------------------------
test('a clean file at its floor is green; a file that exited 0 AFTER its first test passed (3 tests listed, 1 reported) is FAIL below its floor, which the TAP alone calls a pass -- RED before 08e', async () => {
  const ok = await run({ files: fx('three'), expect: { floors: { 'three.fixture.mjs': 3 }, names: {} } });
  assert.equal(ok.exitCode, 0);
  assert.equal(byName(ok, 'three.fixture.mjs').status, STATUS.PASS);
  const gone = await run({ files: fx('exit-after-first'), expect: { floors: { 'exit-after-first.fixture.mjs': 3 }, names: {} } });
  assert.equal(gone.exitCode, 1);
  const r = byName(gone, 'exit-after-first.fixture.mjs');
  assert.equal(r.status, STATUS.FAIL);
  assert.match(r.reason, /ran 1 test\(s\), below its floor of 3/);
  const unfloored = await run({ files: fx('exit-after-first'), expect: { floors: { 'exit-after-first.fixture.mjs': 1 }, names: {} } });
  assert.equal(unfloored.exitCode, 0, 'with the floor at what it reports, the vanished test is invisible: this is the case the floor exists for');
});

test('a file that exits 0 before any test registered is VACUOUS in the waves, and the run is red -- RED before 08e', async () => {
  const r = await run({ files: fx('exit-before', 'three'), expect: { floors: { 'exit-before.fixture.mjs': 1, 'three.fixture.mjs': 3 }, names: {} } });
  assert.equal(r.exitCode, 1);
  assert.equal(byName(r, 'exit-before.fixture.mjs').status, STATUS.VACUOUS);
  assert.equal(byName(r, 'three.fixture.mjs').status, STATUS.PASS);
  assert.match(r.summary.line, /vacuous 1/);
});

test('a failing file keeps its own status (the floor does not rewrite a FAIL), and the other files still ran', async () => {
  const r = await run({ files: fx('fail', 'three'), expect: { floors: { 'fail.fixture.mjs': 5, 'three.fixture.mjs': 3 }, names: {} } });
  assert.equal(r.exitCode, 1);
  assert.equal(byName(r, 'fail.fixture.mjs').status, STATUS.FAIL);
  assert.match(byName(r, 'fail.fixture.mjs').reason, /not ok: alpha/);
  assert.equal(byName(r, 'three.fixture.mjs').status, STATUS.PASS);
});

// ---- the files with a names manifest ---------------------------------------------------------------------------------------------------------
test('a names-manifest file passes when it reports every listed name, in any order, and an unlisted name is reported in extras without failing -- the control', async () => {
  const exact = await run({ files: fx('three'), expect: { floors: {}, names: { 'three.fixture.mjs': ['gamma', 'alpha', 'beta'] } } });
  assert.equal(exact.exitCode, 0);
  assert.deepEqual(exact.extras, {});
  const extra = await run({ files: fx('four'), expect: { floors: {}, names: { 'four.fixture.mjs': ['alpha', 'beta', 'gamma'] } } });
  assert.equal(extra.exitCode, 0);
  assert.deepEqual(extra.extras, { 'four.fixture.mjs': ['delta'] });
});

test('a names-manifest file that reports fewer names than listed is FAIL naming the missing ones, though its exit code is 0 and its TAP says "# pass 1" -- RED before 08e', async () => {
  const r = await run({ files: fx('exit-after-first'), expect: { floors: {}, names: { 'exit-after-first.fixture.mjs': ['alpha', 'beta', 'gamma'] } } });
  assert.equal(r.exitCode, 1);
  const res = byName(r, 'exit-after-first.fixture.mjs');
  assert.equal(res.status, STATUS.FAIL);
  assert.match(res.reason, /expected test name\(s\) missing: beta, gamma/);
});

test('a names-manifest file that exits 0 before its tests is VACUOUS (its own status), and a renamed test is a missing name, not a pass', async () => {
  const v = await run({ files: fx('exit-before'), expect: { floors: {}, names: { 'exit-before.fixture.mjs': ['alpha'] } } });
  assert.equal(v.exitCode, 1);
  assert.equal(byName(v, 'exit-before.fixture.mjs').status, STATUS.VACUOUS);
  const renamed = await run({ files: fx('three'), expect: { floors: {}, names: { 'three.fixture.mjs': ['alpha', 'beta', 'the old name'] } } });
  assert.equal(renamed.exitCode, 1);
  assert.match(byName(renamed, 'three.fixture.mjs').reason, /missing: the old name/);
  assert.deepEqual(renamed.extras, { 'three.fixture.mjs': ['gamma'] });
});

test('a failing names-manifest file keeps FAIL with the failing test named, and its diagnostics are kept', async () => {
  const r = await run({ files: fx('fail'), expect: { floors: {}, names: { 'fail.fixture.mjs': ['alpha'] } } });
  assert.equal(r.exitCode, 1);
  const res = byName(r, 'fail.fixture.mjs');
  assert.equal(res.status, STATUS.FAIL);
  assert.match(res.reason, /not ok: alpha/);
  assert.ok(res.stdout.includes('not ok'));
});

// ---- the manifest drifts loudly -------------------------------------------------------------------------------------------------------------
test('a manifest that does not match the roster runs NOTHING and is red with every problem named', async () => {
  const marker = path.join(SANDBOX, 'marker-ran.txt');
  const r = await run({ files: fx('marker'), env: sandboxEnv({ MARKER_FILE: marker }), expect: { floors: {}, names: {} } });
  assert.equal(r.exitCode, 1);
  assert.equal(r.summary, null);
  assert.match(r.problems.join('|'), /marker\.fixture\.mjs has no entry/);
  assert.equal(fs.readdirSync(SANDBOX).includes(path.basename(marker)), false, 'no child was started');
  const ran = await run({ files: fx('marker'), env: sandboxEnv({ MARKER_FILE: marker }), expect: { floors: { 'marker.fixture.mjs': 1 }, names: {} } });
  assert.equal(ran.exitCode, 0);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'ran', 'the control: with an entry the same file runs');
});

// ---- the hang before the first test: the whole-run deadline kills the TREE ----------------------------------------------------------------------
const gone = async (pid) => {
  for (let i = 0; i < 40; i++) {
    try { process.kill(pid, 0); } catch (e) { return e.code === 'ESRCH'; }
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};

test('a file that hangs before its first test is bounded by the whole-run deadline: FAIL, its grandchild killed with it, the next file NOT-RUN -- RED before 08e (the old runner ran to the outer kill)', async () => {
  const pidFile = path.join(SANDBOX, 'wave-grandchild.pid');
  const r = await run({ files: fx('top-hang', 'three'), env: sandboxEnv({ GRANDCHILD_PID_FILE: pidFile }), deadlineMs: 2500, expect: { floors: { 'top-hang.fixture.mjs': 1, 'three.fixture.mjs': 3 }, names: {} } });
  assert.equal(r.exitCode, 1);
  assert.equal(byName(r, 'top-hang.fixture.mjs').status, STATUS.FAIL);
  assert.match(byName(r, 'top-hang.fixture.mjs').reason, /killed at the whole-run deadline/);
  assert.equal(byName(r, 'three.fixture.mjs').status, STATUS.NOT_RUN);
  assert.equal(await gone(Number(fs.readFileSync(pidFile, 'utf8'))), true, 'the grandchild died with the tree');
});

test('the same for a names-manifest file (it runs in the pinned lane, not in wave-run): killed at the deadline with its tree, and the file after it is NOT-RUN with the remaining budget spent', async () => {
  const pidFile = path.join(SANDBOX, 'pinned-grandchild.pid');
  const r = await run({ files: fx('top-hang', 'three'), env: sandboxEnv({ GRANDCHILD_PID_FILE: pidFile }), deadlineMs: 2500, expect: { floors: {}, names: { 'top-hang.fixture.mjs': ['alpha'], 'three.fixture.mjs': ['alpha', 'beta', 'gamma'] } } });
  assert.equal(r.exitCode, 1);
  assert.match(byName(r, 'top-hang.fixture.mjs').reason, /killed at the whole-run deadline/);
  assert.equal(byName(r, 'three.fixture.mjs').status, STATUS.NOT_RUN);
  assert.equal(await gone(Number(fs.readFileSync(pidFile, 'utf8'))), true, 'the grandchild died with the tree');
});

test('the pinned lane is GIVEN only the budget the earlier files left: after a slow file the hang gets less than the whole deadline, and is killed at that budget', async () => {
  const pidFile = path.join(SANDBOX, 'budget-grandchild.pid');
  const given = [];
  const r = await run({
    files: fx('slow', 'top-hang'), env: sandboxEnv({ GRANDCHILD_PID_FILE: pidFile }), deadlineMs: 6000,
    onEvent: (e) => { if (e.type === 'pinned') given.push(e); },
    expect: { floors: {}, names: { 'slow.fixture.mjs': ['alpha'], 'top-hang.fixture.mjs': ['alpha'] } },
  });
  assert.equal(byName(r, 'slow.fixture.mjs').status, STATUS.PASS);
  assert.deepEqual(given.map((e) => e.file), ['slow.fixture.mjs', 'top-hang.fixture.mjs']);
  // 14a thread 4231557196: relations only, no wall-clock window. How long the first file waited to start is the host's business (a loaded box can take over a second), so the lower bound
  // `> 5000` is gone; what must hold at any speed is that the first budget never exceeds the deadline, and that the second is positive and strictly smaller than the first (the slow file's
  // own 2500 ms wait is the reason, and a box can only make it larger).
  assert.ok(given[0].deadlineMs <= 6000, 'the first pinned file is given at most what the run has: ' + given[0].deadlineMs);
  assert.ok(given[1].deadlineMs > 0 && given[1].deadlineMs < given[0].deadlineMs, 'the hang is given the remainder, not the whole deadline: ' + given[1].deadlineMs + ' vs ' + given[0].deadlineMs);
  assert.match(byName(r, 'top-hang.fixture.mjs').reason, /killed at the whole-run deadline/);
  assert.equal(await gone(Number(fs.readFileSync(pidFile, 'utf8'))), true);
});

test('the per-file clock (the canon --file-clock-ms) ends a file that hangs before its first test and the rest of the roster still runs: FAIL naming the clock, its grandchild dead, the next file PASS -- RED before 09a (the run waited for the whole-run deadline)', async () => {
  const pidFile = path.join(SANDBOX, 'clock-wave-grandchild.pid');
  const r = await run({ files: fx('top-hang', 'three'), env: sandboxEnv({ GRANDCHILD_PID_FILE: pidFile }), fileClockMs: 2000, expect: { floors: { 'top-hang.fixture.mjs': 1, 'three.fixture.mjs': 3 }, names: {} } });
  assert.equal(r.exitCode, 1);
  assert.equal(byName(r, 'top-hang.fixture.mjs').status, STATUS.FAIL);
  assert.match(byName(r, 'top-hang.fixture.mjs').reason, /killed at the file clock \(2000 ms\)/);
  assert.equal(byName(r, 'three.fixture.mjs').status, STATUS.PASS, 'the roster went on after the file that hung');
  assert.equal(await gone(Number(fs.readFileSync(pidFile, 'utf8'))), true, 'the grandchild died with the tree');
});

// 14a thread 4231557167: after the kill the result must not wait for ever for a `close` that never comes. The seam: `killer` replaces the real kill with one that does nothing, so the child
// lives on and its pipe stays open, which is what a POSIX grandchild in its own session does to the real kill. The fallback ends the file as FAIL, naming it.
// The fixtures keep the event loop alive with an interval: a test that awaits a never-settling promise on an EMPTY loop is cancelled by the Node 22 runner within ~140 ms (CI run 38611537566),
// so the child exits at once instead of hanging and the fallback is never reached.
fs.writeFileSync(path.join(SANDBOX, 'selfpid.fixture.mjs'), [
  "import { test } from 'node:test'; import fs from 'node:fs';",
  "test('alpha', async () => { fs.writeFileSync(process.env.SELF_PID_FILE, String(process.pid)); setInterval(() => {}, 1000); await new Promise(() => {}); });",
  '',
].join(String.fromCharCode(10)));
test('runPinned: a kill that leaves the child alive does not wait for ever -- FAIL "did not stop after the kill" after the grace, never a hang -- RED before 14a', async () => {
  const pidFile = path.join(SANDBOX, 'selfpid.pid');
  const t0 = Date.now();
  const got = await Promise.race([
    runPinned({ file: 'selfpid.fixture.mjs', cwd: SANDBOX, env: sandboxEnv({ SELF_PID_FILE: pidFile }), ...LIMITS, deadlineMs: 20000, fileClockMs: 1500, killGraceMs: 800, killer: () => {} }).then((x) => x.result),
    new Promise((r) => setTimeout(() => r('HUNG'), 12000).unref()),
  ]);
  try {
    assert.notEqual(got, 'HUNG', 'runPinned resolved');
    assert.equal(got.status, STATUS.FAIL);
    assert.equal(got.reason, 'did not stop after the kill');
    const took = Date.now() - t0;
    assert.ok(took < 10000, 'resolved within the grace, not at the outer watchdog');
    assert.ok(took >= 1500 + 800 - 200, 'it waited the grace after the kill (a lower bound on elapsed time, which a slow box can only widen): ' + took);
  } finally {
    try { process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 'SIGKILL'); } catch { /* gone */ }
  }
});

test('runPinned: the same fallback after the WHOLE-RUN deadline kill (no per-file clock set)', async () => {
  const pidFile = path.join(SANDBOX, 'selfpid-deadline.pid');
  const got = await Promise.race([
    runPinned({ file: 'selfpid.fixture.mjs', cwd: SANDBOX, env: sandboxEnv({ SELF_PID_FILE: pidFile }), ...LIMITS, deadlineMs: 1500, killGraceMs: 800, killer: () => {} }).then((x) => x.result),
    new Promise((r) => setTimeout(() => r('HUNG'), 12000).unref()),
  ]);
  try {
    assert.notEqual(got, 'HUNG', 'runPinned resolved');
    assert.equal(got.status, STATUS.FAIL);
    assert.equal(got.reason, 'did not stop after the kill');
  } finally {
    try { process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 'SIGKILL'); } catch { /* gone */ }
  }
});

test('runPinned: a hang whose detached grandchild holds the pipe after the real kill still resolves FAIL (POSIX: the process-group kill does not reach a grandchild in its own session)', async (t) => {
  if (process.platform === 'win32') { t.skip('taskkill /T takes the whole tree on Windows (measured 14a); the POSIX leg is read on CI'); return; }
  const pidFile = path.join(SANDBOX, 'detached-gc.pid');
  fs.writeFileSync(path.join(SANDBOX, 'detached-gc.fixture.mjs'), [
    "import { test } from 'node:test'; import { spawn } from 'node:child_process'; import fs from 'node:fs';",
    "test('alpha', async () => { const g = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 40000)'], { detached: true, stdio: 'inherit' }); fs.writeFileSync(process.env.GC_PID_FILE, String(g.pid)); setInterval(() => {}, 1000); await new Promise(() => {}); });",
    '',
  ].join(String.fromCharCode(10)));
  const got = await Promise.race([
    runPinned({ file: 'detached-gc.fixture.mjs', cwd: SANDBOX, env: sandboxEnv({ GC_PID_FILE: pidFile }), ...LIMITS, deadlineMs: 30000, fileClockMs: 1500, killGraceMs: 1500 }).then((x) => x.result),
    new Promise((r) => setTimeout(() => r('HUNG'), 15000).unref()),
  ]);
  try {
    assert.notEqual(got, 'HUNG');
    assert.equal(got.status, STATUS.FAIL);
  } finally {
    try { process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 'SIGKILL'); } catch { /* gone */ }
  }
});

test('the same clock in the names lane: the hang is killed at the file clock with its tree, and the next names file still runs and passes', async () => {
  const pidFile = path.join(SANDBOX, 'clock-pinned-grandchild.pid');
  const r = await run({ files: fx('top-hang', 'three'), env: sandboxEnv({ GRANDCHILD_PID_FILE: pidFile }), fileClockMs: 2000, expect: { floors: {}, names: { 'top-hang.fixture.mjs': ['alpha'], 'three.fixture.mjs': ['alpha', 'beta', 'gamma'] } } });
  assert.equal(r.exitCode, 1);
  assert.match(byName(r, 'top-hang.fixture.mjs').reason, /killed at the file clock \(2000 ms\)/);
  assert.equal(byName(r, 'three.fixture.mjs').status, STATUS.PASS);
  assert.equal(await gone(Number(fs.readFileSync(pidFile, 'utf8'))), true, 'the grandchild died with the tree');
});

test('a file that ends before its clock is untouched by it (the clock is cleared on exit, so it never holds the run open or kills a later file)', async () => {
  const r = await run({ files: fx('three'), fileClockMs: 60000, expect: { floors: { 'three.fixture.mjs': 3 }, names: {} } });
  assert.equal(r.exitCode, 0);
  const p = await runPinned({ file: fx('three')[0], cwd: SANDBOX, env: sandboxEnv(), ...LIMITS, fileClockMs: 60000 });
  assert.equal(p.result.status, STATUS.PASS);
});

test('runPinned: a file that cannot start is FAIL, never a throw; the pinned lane takes the room heap cap and drops a parent runner\'s NODE_TEST_CONTEXT', async () => {
  const none = await runPinned({ file: 'does-not-exist.fixture.mjs', cwd: SANDBOX, env: sandboxEnv(), ...LIMITS });
  assert.equal(none.result.status, STATUS.FAIL);
  const withCtx = await runPinned({ file: fx('three')[0], cwd: SANDBOX, env: sandboxEnv({ NODE_TEST_CONTEXT: 'child-v8' }), ...LIMITS });
  assert.equal(withCtx.result.status, STATUS.PASS, 'with the parent variable left in, the child would print a binary format and no TAP');
  assert.deepEqual(withCtx.names, ['alpha', 'beta', 'gamma']);
});

test('runPinned: the pinned lane runs under the room heap cap (NODE_OPTIONS), and a names-manifest file whose tests are all skipped is still judged by its names', async () => {
  const heapFile = path.join(SANDBOX, 'heap-limit.txt');
  const env = sandboxEnv({ HEAP_FILE: heapFile });
  delete env.NODE_OPTIONS; // this box may export its own cap, which would mask a missing one
  const r = await runPinned({ file: fx('heap')[0], cwd: SANDBOX, env, ...LIMITS, heapMb: 512 });
  assert.equal(r.result.status, STATUS.PASS);
  const limit = Number(fs.readFileSync(heapFile, 'utf8'));
  assert.ok(limit > 0 && limit < 1024 * 1024 * 1024, `the child saw a heap limit of ${limit} bytes under a 512 MB cap`);
  const skipped = await run({ files: fx('skip'), expect: { floors: {}, names: { 'skip.fixture.mjs': ['alpha', 'beta'] } } });
  assert.equal(skipped.exitCode, 1);
  assert.match(byName(skipped, 'skip.fixture.mjs').reason, /missing: beta/);
  const skippedOk = await run({ files: fx('skip'), expect: { floors: {}, names: { 'skip.fixture.mjs': ['alpha'] } } });
  assert.equal(byName(skippedOk, 'skip.fixture.mjs').status, STATUS.SKIP);
  assert.equal(skippedOk.exitCode, 0);
});

// ---- the command line, driven on a planted repository ---------------------------------------------------------------------------------------
let repoN = 0;
function plantRepo({ roster, expect, extraOnDisk = [] }) {
  const repo = path.join(SANDBOX, `repo-${++repoN}`);
  for (const d of ['scripts', 'scripts/lib', 'lib', 'bin']) fs.mkdirSync(path.join(repo, d), { recursive: true });
  for (const [rel, fixture] of Object.entries(roster)) fs.writeFileSync(path.join(repo, rel), FIXTURES[`${fixture}.fixture.mjs`]);
  for (const rel of extraOnDisk) fs.writeFileSync(path.join(repo, rel), FIXTURES['three.fixture.mjs']);
  if (expect !== null) fs.writeFileSync(path.join(repo, 'scripts', 'test-expect.json'), typeof expect === 'string' ? expect : JSON.stringify(expect));
  return repo;
}
// T-29du-1 (order r29ec): cli() takes no env, and runSuite reads process.env when none is given, so the children the
// command line starts would inherit the operator's folders. The sandbox keys are set on process.env for this one call
// and restored after it. (cli() taking an env parameter is the runner's own change, in scripts/lib/suite-run.mjs.)
const SANDBOX_KEYS = ['HOME', 'USERPROFILE', 'TEMP', 'TMP', 'TMPDIR'];
async function drive(repo, roster, argv = []) {
  const out = [];
  const err = [];
  const saved = Object.fromEntries(SANDBOX_KEYS.map((k) => [k, process.env[k]]));
  for (const k of SANDBOX_KEYS) process.env[k] = SANDBOX;
  try {
    const code = await cli({
      repo, tests: Object.keys(roster), dirs: ['scripts', 'scripts/lib', 'lib', 'bin'], expectFile: 'scripts/test-expect.json', argv,
      limits: { ...LIMITS, serial: true }, io: { out: (l) => out.push(l), err: (l) => err.push(l) },
    });
    return { code, out: out.join('\n'), err: err.join('\n') };
  } finally {
    for (const k of SANDBOX_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

// T-29du-1 (order r29ec): the children the command line starts must see the sandbox as their home and temp folders.
// The probe embeds the expected folders when it is written and asserts them in the child; RED before drive() sandboxes.
test('cli: a child the command line starts sees the sandbox as HOME and USERPROFILE, and its temp folders inside it', async () => {
  const roster = { 'scripts/env-probe.test.mjs': 'three' };
  const repo = plantRepo({ roster, expect: { floors: { 'scripts/env-probe.test.mjs': 1 }, names: {} } });
  const want = { HOME: SANDBOX, USERPROFILE: SANDBOX };
  fs.writeFileSync(path.join(repo, 'scripts', 'env-probe.test.mjs'),
    "import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';" + String.fromCharCode(10)
    + 'const want = ' + JSON.stringify(want) + ';' + String.fromCharCode(10)
    + INSIDE_SANDBOX_CHECK + String.fromCharCode(10)
    + "test('the CLI child runs in the sandbox', () => { for (const k of Object.keys(want)) assert.equal(process.env[k], want[k], k); insideSandbox(want.HOME); });" + String.fromCharCode(10));
  const r = await drive(repo, roster);
  assert.equal(r.code, 0, `the CLI child saw the operator's folders:\n${r.out}\n${r.err}`);
});

test('cli: a green run prints one summary line and returns 0; a name the manifest does not list is noted and does not fail', async () => {
  const roster = { 'scripts/a.test.mjs': 'three', 'lib/b.test.mjs': 'four', 'bin/c.test.js': 'skip' };
  const repo = plantRepo({ roster, expect: { floors: { 'scripts/a.test.mjs': 3, 'bin/c.test.js': 1 }, names: { 'lib/b.test.mjs': ['alpha', 'beta', 'gamma'] } } });
  const r = await drive(repo, roster);
  assert.equal(r.code, 0);
  assert.match(r.out, /wave-run: 3 files · pass 2 · fail 0 .* skipped 1/);
  assert.match(r.out, /^test runner: 8 test\(s\) · pass 7 · skipped 1 \(per test, summed/m, 'the skipped TESTS are counted, beside the files');
  assert.doesNotMatch(r.out, /^SKIP /m, 'a skipped file is counted, not printed as a problem');
  assert.match(r.out, /name\(s\) the manifest does not list .*lib\/b\.test\.mjs 1/);
  assert.equal(r.err, '');
});

// T-29cz (order 2026-11-07): the canon names every skipped test before the summary, so a skipped leg is never only counted. A line per skipped
// test, its name as a JSON string, and the summary line still follows them.
test('cli: a skipped test is named by a SKIPPED line before the summary line, its name as a JSON string -- RED before the runner calls skippedLines', async () => {
  const roster = { 'scripts/a.test.mjs': 'pass-and-skip' };
  const repo = plantRepo({ roster, expect: { floors: { 'scripts/a.test.mjs': 1 }, names: {} } });
  const r = await drive(repo, roster);
  assert.equal(r.code, 0, r.err);
  const lines = r.out.split('\n');
  const skipAt = lines.indexOf('SKIPPED scripts/a.test.mjs: "platform leg"');
  const summaryAt = lines.findIndex((l) => l.startsWith('wave-run: '));
  assert.ok(skipAt >= 0, `no SKIPPED line for the skipped leg:\n${r.out}`);
  assert.ok(summaryAt > skipAt, `the SKIPPED line must come before the summary line:\n${r.out}`);
});

// T-29kn-4 (order r29mi): the canon prints one `TIME <file>: <s> s` line per file (wave-run.mjs timeLines), and CI reads them to bound each file. The runner
// printed none. One line per file, in roster order, before the summary line, on a green run too. RED before the runner calls timeLines.
test('cli: a TIME line is printed per test file, in roster order, before the summary line, on a green run -- RED before the runner calls timeLines', async () => {
  const roster = { 'scripts/a.test.mjs': 'three', 'scripts/b.test.mjs': 'four' };
  const repo = plantRepo({ roster, expect: { floors: { 'scripts/a.test.mjs': 3, 'scripts/b.test.mjs': 4 }, names: {} } });
  const r = await drive(repo, roster);
  assert.equal(r.code, 0, r.err);
  const lines = r.out.split('\n');
  const timed = lines.filter((l) => /^TIME /.test(l)).map((l) => l.match(/^TIME (\S+): \d+\.\d s$/)?.[1]);
  assert.deepEqual(timed, ['scripts/a.test.mjs', 'scripts/b.test.mjs'], `no TIME line per file, in roster order:\n${r.out}`);
  const summaryAt = lines.findIndex((l) => l.startsWith('wave-run: '));
  assert.ok(lines.findIndex((l) => /^TIME /.test(l)) < summaryAt, `the TIME lines must come before the summary line:\n${r.out}`);
});

// r29mq T (the head's reading of suite-K.out: 44 TIME lines for 47 files): a PINNED file (a names list, run through runPinned) got no `ms`, so the canon's
// timeLines printed nothing for it, and the one file whose time sizes the clock had no line. One TIME line per file, pinned or waved, in roster order.
// RED before runSuite times the pinned run.
test('cli: a pinned test file gets its TIME line too, in roster order, beside a waved one -- RED before runSuite times the pinned run', async () => {
  const roster = { 'scripts/p.test.mjs': 'three', 'scripts/w.test.mjs': 'four' };
  const repo = plantRepo({ roster, expect: { floors: { 'scripts/w.test.mjs': 4 }, names: { 'scripts/p.test.mjs': ['alpha', 'beta', 'gamma'] } } });
  const r = await drive(repo, roster);
  assert.equal(r.code, 0, r.err + r.out);
  const timed = r.out.split('\n').filter((l) => /^TIME /.test(l)).map((l) => l.match(/^TIME (\S+): \d+\.\d s$/)?.[1]);
  assert.deepEqual(timed, ['scripts/p.test.mjs', 'scripts/w.test.mjs'], `a TIME line per file, pinned or waved, in roster order:\n${r.out}`);
});

test('cli: a vacuous file and a file below its floor make it return 1, each printed with its status and reason, the diagnostics of the vacuous one on stderr', async () => {
  const roster = { 'scripts/a.test.mjs': 'exit-before', 'scripts/b.test.mjs': 'exit-after-first', 'scripts/c.test.mjs': 'three' };
  const repo = plantRepo({ roster, expect: { floors: { 'scripts/a.test.mjs': 1, 'scripts/b.test.mjs': 3, 'scripts/c.test.mjs': 3 }, names: {} } });
  const r = await drive(repo, roster);
  assert.equal(r.code, 1);
  assert.match(r.out, /VACUOUS scripts\/a\.test\.mjs: /);
  assert.match(r.out, /FAIL scripts\/b\.test\.mjs: ran 1 test\(s\), below its floor of 3/);
  assert.match(r.out, /vacuous 1/);
  assert.match(r.err, /--- scripts\/a\.test\.mjs \(VACUOUS\) ---/);
});

test('cli: a listed file that is missing, a test file on disk that is not listed, an unreadable manifest and a manifest that does not match the roster each return 1 with a message and run nothing', async () => {
  const roster = { 'scripts/a.test.mjs': 'marker' };
  const marker = path.join(SANDBOX, 'cli-marker.txt');
  process.env.MARKER_FILE = marker; // the child inherits it; removed below
  try {
    const gone = plantRepo({ roster, expect: { floors: { 'scripts/a.test.mjs': 1 }, names: {} } });
    fs.rmSync(path.join(gone, 'scripts', 'a.test.mjs'));
    const m = await drive(gone, roster);
    assert.equal(m.code, 1);
    assert.match(m.err, /1 listed test file\(s\) MISSING — scripts\/a\.test\.mjs/);
    const orphan = plantRepo({ roster, expect: { floors: { 'scripts/a.test.mjs': 1 }, names: {} }, extraOnDisk: ['bin/x.test.js'] });
    const o = await drive(orphan, roster);
    assert.equal(o.code, 1);
    assert.match(o.err, /1 on-disk test\(s\) NOT in the suite — bin\/x\.test\.js/);
    for (const bad of [null, '{ not json']) {
      const b = await drive(plantRepo({ roster, expect: bad }), roster);
      assert.equal(b.code, 1);
      assert.match(b.err, /cannot read scripts\/test-expect\.json/);
    }
    const drift = await drive(plantRepo({ roster, expect: { floors: {}, names: {} } }), roster);
    assert.equal(drift.code, 1);
    assert.match(drift.err, /scripts\/test-expect\.json: scripts\/a\.test\.mjs has no entry/);
    assert.equal(fs.readdirSync(SANDBOX).includes(path.basename(marker)), false, 'nothing ran');
    const ok = await drive(plantRepo({ roster, expect: { floors: { 'scripts/a.test.mjs': 1 }, names: {} } }), roster);
    assert.equal(ok.code, 0);
    assert.equal(fs.readFileSync(marker, 'utf8'), 'ran', 'the control: with a matching manifest the file runs');
  } finally {
    delete process.env.MARKER_FILE;
  }
});

test('cli: --names prints the top-level names of one roster file as JSON and returns 0; a file outside the roster and an unknown argument return 64', async () => {
  const roster = { 'scripts/a.test.mjs': 'three' };
  const repo = plantRepo({ roster, expect: { floors: { 'scripts/a.test.mjs': 3 }, names: {} } });
  const ok = await drive(repo, roster, ['--names', 'scripts/a.test.mjs']);
  assert.equal(ok.code, 0);
  assert.deepEqual(JSON.parse(ok.out), ['alpha', 'beta', 'gamma']);
  assert.match(ok.err, /scripts\/a\.test\.mjs is PASS with 3 top-level name\(s\)/);
  assert.equal((await drive(repo, roster, ['--names', 'scripts/other.test.mjs'])).code, 64);
  assert.equal((await drive(repo, roster, ['--names'])).code, 64);
  const unknown = await drive(repo, roster, ['--wat']);
  assert.equal(unknown.code, 64);
  assert.match(unknown.err, /unknown argument --wat/);
});

// 14a E1 (CodeRabbit t90, the reviewer's W4): a list taken to refresh the manifest must never come back with exit 0 when it is partial. Two ways: the run is not PASS or SKIP (a failing
// file, a killed one), and the run is PASS yet short -- a file that exits 0 from a timer after its first test leaves a TAP that is complete in form (plan, "# tests 1", exit 0), so the
// TAP alone cannot tell; what can is the manifest the list is about to replace (the names recorded for the file, or its count floor).
test('cli: --names returns 1 when the run is not PASS or SKIP, whatever the list holds (a failing file), and says the list must not be used', async () => {
  const roster = { 'scripts/a.test.mjs': 'fail' };
  const r = await drive(plantRepo({ roster, expect: { floors: { 'scripts/a.test.mjs': 1 }, names: {} } }), roster, ['--names', 'scripts/a.test.mjs']);
  assert.equal(r.code, 1);
  assert.match(r.err, /scripts\/a\.test\.mjs is FAIL/);
  assert.match(r.err, /must not be used/);
});

test('cli: --names returns 1 on a PASS that is short of the recorded names (exit 0 from a timer after the first test), naming the missing ones', async () => {
  const roster = { 'scripts/a.test.mjs': 'exit-after-first' };
  const r = await drive(plantRepo({ roster, expect: { floors: {}, names: { 'scripts/a.test.mjs': ['alpha', 'beta', 'gamma'] } } }), roster, ['--names', 'scripts/a.test.mjs']);
  assert.equal(r.code, 1);
  assert.match(r.err, /beta, gamma/);
  assert.match(r.err, /edit scripts\/test-expect\.json by hand/);
});

test('cli: --names returns 1 on a PASS that is below the count floor of a floor file, saying how many ran', async () => {
  const roster = { 'scripts/a.test.mjs': 'exit-after-first' };
  const r = await drive(plantRepo({ roster, expect: { floors: { 'scripts/a.test.mjs': 3 }, names: {} } }), roster, ['--names', 'scripts/a.test.mjs']);
  assert.equal(r.code, 1);
  assert.match(r.err, /below its floor of 3/);
});

test('cli: --names (control) still returns 0 when the list is complete or longer than the recorded one', async () => {
  const roster = { 'scripts/a.test.mjs': 'four' };
  const longer = await drive(plantRepo({ roster, expect: { floors: {}, names: { 'scripts/a.test.mjs': ['alpha', 'beta', 'gamma'] } } }), roster, ['--names', 'scripts/a.test.mjs']);
  assert.equal(longer.code, 0, longer.err);
  assert.deepEqual(JSON.parse(longer.out), ['alpha', 'beta', 'gamma', 'delta']);
  const floored = await drive(plantRepo({ roster, expect: { floors: { 'scripts/a.test.mjs': 4 }, names: {} } }), roster, ['--names', 'scripts/a.test.mjs']);
  assert.equal(floored.code, 0, floored.err);
});

test('cli: --names (control) returns 0 for a file whose tests are all skipped (SKIP is a status the list may be taken from)', async () => {
  const roster = { 'scripts/a.test.mjs': 'skip' };
  const r = await drive(plantRepo({ roster, expect: { floors: { 'scripts/a.test.mjs': 1 }, names: {} } }), roster, ['--names', 'scripts/a.test.mjs']);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(JSON.parse(r.out), ['alpha']);
});

// 14a thread 4231557209: a spawned runner (and the test child it runs) gets a sandboxed HOME / USERPROFILE / TEMP / TMP / TMPDIR / CLAUDE_CONFIG_DIR, never the operator's real ones.
const SANDBOX_ENV = { ...process.env, HOME: SANDBOX, USERPROFILE: SANDBOX, TEMP: SANDBOX, TMP: SANDBOX, TMPDIR: SANDBOX, CLAUDE_CONFIG_DIR: path.join(SANDBOX, '.claude') };

test('scripts/test.mjs is wired to the judge: --names on a roster file prints JSON, an unknown argument exits 64', () => {
  const ok = spawnSync(process.execPath, ['scripts/test.mjs', '--names', 'scripts/lib/jsonc.test.mjs'], { cwd: REPO, encoding: 'utf8', timeout: 60000, env: SANDBOX_ENV });
  assert.equal(ok.status, 0);
  const names = JSON.parse(ok.stdout);
  assert.ok(Array.isArray(names) && names.length > 0 && names.every((n) => typeof n === 'string'));
  const unknown = spawnSync(process.execPath, ['scripts/test.mjs', '--wat'], { cwd: REPO, encoding: 'utf8', timeout: 60000, env: SANDBOX_ENV });
  assert.equal(unknown.status, 64);
});

test('scripts/test.mjs hands the judge a finite per-file clock that is under the whole-run deadline (09b: the canon --file-clock-ms is wired, not just available)', () => {
  const text = fs.readFileSync(path.join(REPO, 'scripts', 'test.mjs'), 'utf8');
  const num = (name) => Number((text.match(new RegExp('const ' + name + ' = (\\d+);')) || [])[1]);
  assert.ok(Number.isInteger(num('FILE_CLOCK_MS')) && num('FILE_CLOCK_MS') > 0, 'FILE_CLOCK_MS is a positive integer');
  assert.ok(num('FILE_CLOCK_MS') < num('DEADLINE_MS'), 'one hung file must not be allowed the whole run');
  assert.ok(/limits: \{[^}]*fileClockMs: FILE_CLOCK_MS[^}]*\}/.test(text), 'the clock reaches the limits the judge is given');
});

test('scripts/test.mjs without its judge is a clean message and a red exit, never a link-time stack', () => {
  const lone = path.join(SANDBOX, 'lone-repo');
  fs.mkdirSync(path.join(lone, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'scripts', 'test.mjs'), path.join(lone, 'scripts', 'test.mjs'));
  const r = spawnSync(process.execPath, ['scripts/test.mjs'], { cwd: lone, encoding: 'utf8', timeout: 60000, env: SANDBOX_ENV });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /test runner: cannot load scripts\/lib\/suite-run\.mjs \(ERR_MODULE_NOT_FOUND\)/);
  assert.doesNotMatch(r.stderr, /\n\s+at /, 'no stack frame');
});

// A pinned file's budget runs on the monotonic clock: a wall clock that steps while the run is going must not drop the next pinned file,
// nor give it more budget than it was given. The step happens when the first pinned file starts; the second is the one judged.
async function runWithWallClockStepMidRun(offsetMs) {
  const realNow = Date.now;
  const events = [];
  let stepped = false;
  try {
    const r = await run({
      files: ['three.fixture.mjs', 'four.fixture.mjs'], deadlineMs: 60000,
      onEvent: (e) => {
        events.push(e);
        if (!stepped && e.type === 'pinned') { stepped = true; Date.now = () => realNow() + offsetMs; }
      },
      expect: { floors: {}, names: { 'three.fixture.mjs': ['alpha', 'beta', 'gamma'], 'four.fixture.mjs': ['alpha', 'beta', 'gamma', 'delta'] } },
    });
    return { r, events };
  } finally {
    Date.now = realNow;
  }
}

test('runSuite: a pinned file still runs when the wall clock steps an hour ahead during the run', async () => {
  const { r } = await runWithWallClockStepMidRun(3600 * 1000);
  const four = byName(r, 'four.fixture.mjs');
  assert.equal(four.status, STATUS.PASS, `a clock step dropped the pinned file: ${four.reason}`);
});

test('runSuite: a pinned file under a wall clock stepped an hour back during the run gets no more budget than it was given', async () => {
  const { events } = await runWithWallClockStepMidRun(-3600 * 1000);
  const pinned = events.find((e) => e.type === 'pinned' && e.file === 'four.fixture.mjs');
  assert.ok(pinned, 'the pinned file reported its budget');
  assert.ok(pinned.deadlineMs <= 60000, `the budget grew to ${pinned.deadlineMs} ms under a clock step back`);
});
