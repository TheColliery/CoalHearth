#!/usr/bin/env node
// CoalHearth test runner -- the canonical gate suite. Enumerates EVERY test file explicitly and FAILS LOUD on drift in BOTH directions (listed-but-missing,
// on-disk-but-unlisted), and the same for scripts/test-expect.json against the roster. Mirrors CoalTipple's scripts/test.mjs. Run by pre-commit / pre-push alongside
// verify.mjs.
//
// 08e RUNNER BUILD: the suite is judged by what the TAP says, never by an exit code alone (testing.md: a gate judges a run by the TAP test names it expects).
//   - Each file runs as its own `node --test --test-reporter=tap --test-force-exit` child. The files with a count floor go through scripts/lib/wave-run.mjs (the canon, BB-87), the next
//     file admitted only while a fresh machine reading says BREATHE; a file that exits 0 before its tests registered is VACUOUS, not a pass. The files with a NAMES list (the census) are NOT in the waves: scripts/lib/suite-run.mjs runs them one at a time AFTER the waves (runPinned), keeping each one's TAP, with no machine reading before
//     them, under the same heap cap, per-file clock and whole-run deadline.
//   - scripts/test-expect.json holds a count FLOOR for every file, or, for the census, the NAMES the file must report (scripts/lib/suite-run.mjs).
//   - The whole run has a deadline that kills the process TREE of every running child, and (09b) each file has its own wall clock, --file-clock-ms: a file that hangs before its first
//     test is FAIL at its own clock and the rest of the roster still runs, where the deadline alone would end the whole run.
//   `node scripts/test.mjs --names <file>` prints the top-level test names of one file, to keep the manifest.
//
// CWK-199 (R20): a harness child carries a finite clock and a heap cap (testing.md Determinism: every test run has a finite clock, a MUST; AGENTS.md, the runaway test child).
// `--test-timeout` fails ONE test that runs past it (the default is Infinity). On its own it is not enough, measured: the test is marked failed at the limit but its file
// child stays alive while the test left a timer or a child running; `--test-force-exit` ends that file child once its tests are done.
// THE TRADE, chosen here: force-exit ends a child held open by a leaked handle, and it also lets a LATE async failure pass unreported. A test that returns, and then has an
// unawaited timer throw or a promise reject after it, is reported as a pass (the R20 INSPECT witness: the same file exits 1 without the flag and 0 with it). So a test must
// await everything it starts; a handle left running is a defect in the test, not something this flag makes safe.
// The heap cap rides NODE_OPTIONS, so every test file and every process a test starts inherits it (measured at R20: a planted test saw a 2240 MB limit under it).
// SUPERSEDED 2026-11-18 (29iw): the 120 s per-test clock below was sized on Node 24, where it is per test; Node 22 clocks the whole file, so see the 29iw note at the constants. Kept as history. SIZING (this room's own variables, never the canon's): one run of the whole suite (738 tests, 60 s serial; 155-173 s at 70-85% busy, 2026-10-04) had its slowest single test
// at 20 s (a git-fixture scan), the next at 8 s. 120 s per test is six times the slowest and the most a test child may run (the house cap). The whole-run deadline is
// ten minutes, about three and a half times the slowest measured serial run; a run that needs more is a defect to fix, not a number to raise.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TESTS = [
  'scripts/configure.test.mjs',
  'scripts/configure-migrate.test.mjs',
  'scripts/configure-readonly.test.mjs',
  'scripts/configure-global.test.mjs',
  'scripts/lib/config-schema.test.mjs',
  'scripts/lib/config-load.test.mjs',
  'scripts/lib/config-keys.test.mjs',
  'scripts/lib/link-check.test.mjs',
  'scripts/lib/link-check-linear.test.mjs',
  'scripts/lib/pointer-check.test.mjs',
  'scripts/lib/jsonc.test.mjs',
  'scripts/lib/jsonc-linear.test.mjs',
  'scripts/lib/read-text.test.mjs',
  'scripts/lib/config-lock.test.mjs',
  'scripts/lib/git-env.test.mjs',
  'scripts/lib/git-env-census.test.mjs',
  'scripts/git-env-pins.test.mjs',
  'scripts/secret-scan.test.mjs',
  'scripts/secret-scan-2.test.mjs',
  'scripts/secret-scan-3.test.mjs',
  'scripts/secret-gate.test.mjs',
  'scripts/secret-gate-2.test.mjs',
  'scripts/secret-gate-3.test.mjs',
  'scripts/secret-gate-4.test.mjs',
  'scripts/secret-gate-5.test.mjs',
  'scripts/release-notes.test.mjs',
  'scripts/verify-release-shape.test.mjs',
  'scripts/lib/release-shape.test.mjs',
  'scripts/lib/hooks.test.mjs',
  'scripts/lib/cwk137.test.mjs',
  'scripts/lib/temp-name.test.mjs',
  'scripts/security-doc.test.mjs',
  'scripts/lib/engine.test.mjs',
  'scripts/lib/wave-run.test.mjs',
  'scripts/lib/test-teardown.test.mjs',
  'scripts/lib/suite-run.test.mjs',
  'scripts/build-plugin.test.mjs',
  'scripts/hooks-exec-form.test.mjs',
  'scripts/folder-pin.test.mjs',
  'scripts/repo-fs.test.mjs',
  'scripts/update-command.test.mjs',
  'scripts/front-door-links.test.mjs',
  'scripts/verify.test.mjs',
  'scripts/temp-root-guard.test.mjs',
  'scripts/agy-validate.test.mjs',
  'lib/handoff-journal.test.js',
  'lib/state-snapshot.test.js',
  'lib/load-config.test.js',
  'lib/project-root.test.js',
  'lib/project-root-owner.test.js',
  'lib/one-line.test.js',
  'lib/contained-dir.test.js',
  'lib/self-ignore.test.js',
  'scripts/self-ignore-git.test.mjs',
  'lib/temp-name.test.js',
  'lib/repo-fs.test.js',
  'lib/readers.test.js',
  'lib/folder-pin.test.js',
  'lib/journal-cap.test.js',
  'lib/resume-engine.test.js',
  'lib/resume-engine-relock.test.js',
  'lib/journal-depth.test.js',
  'lib/handoff-lock.test.js',
  'lib/state-snapshot-linear.test.js',
  'lib/read-pin.test.js',
  'lib/repo-fs-toctou.test.js',
  'lib/repo-fs-linkretarget.test.js',
  'lib/repo-fs-t82.test.js',
  'bin/session-start.test.js',
  'bin/project-owner.test.js',
  'bin/session-start-stamp.test.js',
  'bin/post-tool-use.test.js',
  'bin/user-prompt-submit.test.js',
  'bin/user-prompt-submit-identity.test.js',
  'bin/ag-hooks.test.js',
  'bin/journal-keep.test.js',
];

const HEAP_CAP_MB = 2048;
// 29iw (2026-11-18): Node 22 clocks --test-timeout over the WHOLE FILE, not per test, so a canon test that grows outruns a clock sized on Node 24. The readings, GitHub Actions
// Node 22 runners, the same canon gate test blob 18842d601963: CoalBoard PR run 44311491675, Windows file 185.4 s (step 211 s), worst Node 22 file 224.9 s on macOS; CoalLedger
// 4f7459f, Windows 187.8 s (step 223 s), macOS 174.1 s, Ubuntu 152.0 s; this room's PR #30 (29iq) cut at 120 s with 44 of 56 tests done. 420000 is 1.87 x the worst reading.
// Sized from CI file times on every leg, never a local run (Node 26 here ran the same file in 80.9 s).
const TEST_TIMEOUT_MS = 420000;
const DEADLINE_MS = 600000;
// The per-file wall clock (--file-clock-ms), this room's own variable, sized from the 29iw readings above: 480000 is 2.13 x the worst Node 22 file (224.9 s) and stays under the
// whole-run deadline; it kills one hung file and lets the rest of the run go on. Superseded: the 240000 sized from the 09a box (58 s serial, 2026-10-09) that Node 22 outruns.
const FILE_CLOCK_MS = 480000;

// CWK-071: process.exit() forces the process to exit before pending stdout writes flush (node/runtime.md 7) -- set process.exitCode and let the process exit naturally.
// The judge is imported inside main (node/runtime.md 1): a missing scripts/lib/suite-run.mjs is a clean message and a red exit, never a link-time stack.
async function main() {
  let suite;
  try {
    const { underOuterClock, OUTER_MARGIN_MS } = await import(pathToFileURL(path.join(repo, 'scripts/lib/wave-run.mjs')).href);
    const outer = underOuterClock(import.meta.url, DEADLINE_MS + OUTER_MARGIN_MS);
    if (outer) { process.exitCode = await outer; return; }
    suite = await import(pathToFileURL(path.join(repo, 'scripts/lib/suite-run.mjs')).href);
  } catch (e) {
    console.error(`test runner: cannot load scripts/lib/suite-run.mjs (${e && e.code ? e.code : e.message}). Restore it from git; the suite is not run without its judge.`);
    process.exitCode = 1;
    return;
  }
  process.exitCode = await suite.cli({
    repo, tests: TESTS, dirs: ['scripts', 'scripts/lib', 'lib', 'bin'], expectFile: 'scripts/test-expect.json', argv: process.argv.slice(2),
    limits: { heapMb: HEAP_CAP_MB, fileTimeoutMs: TEST_TIMEOUT_MS, deadlineMs: DEADLINE_MS, fileClockMs: FILE_CLOCK_MS },
  });
}

main().catch((e) => {
  console.error(`test runner: crashed (${e && e.message ? e.message : 'error'})`);
  process.exitCode = 1;
});
