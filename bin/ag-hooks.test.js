// Hermetic spawn tests for the non-Claude-Code adapters (hooks-safety.md §7): spawn the
// REAL bin/ag-pre-invocation.js / bin/ag-post-tool-use.js as child processes with
// platform-shaped fixture stdin (both snake_case and camelCase variants), a sandboxed
// TEMP/HOME/TMPDIR + cwd so real state can never leak, and assert the three surfaces:
// exit 0 on every path; stdout silent EXCEPT the platform's sanctioned channel;
// the expected state effect (journal written / recovery emitted / once-per-session guard).
// The default argv here is 'PreInvocation' (the AG branch) — the original AG tests double
// as the regression suite proving the platform-mode dispatch left AG byte-identical; the
// v1.4.0 'SessionStart' (Gemini) + 'FileCopy' (Copilot CLI/Devin CLI/Kiro/Augment) modes
// have their own section at the end.
// Run: node --test bin/ag-hooks.test.js
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

delete process.env.CLAUDE_PROJECT_DIR; // the hooks enter it: a runner inside Claude Code would aim them at the real project

const PRE = path.join(__dirname, 'ag-pre-invocation.js');
const PTU = path.join(__dirname, 'ag-post-tool-use.js');
const JOURNAL_REL = path.join('.claude', 'coalhearth', 'session_handoff.json');

// realpath the tmpdir sandbox (macOS /var -> /private/var symlink) so a spawned hook's
// process.cwd() and the payload paths share one physical form (matches the CC tests).
function mk() {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ch-ag-')));
}

// A project cwd/workspace for containedOutputDir's auto-anchor walk (hooks-safety.md
// §8): every dir a test expects the journal to actually LAND at needs to resolve as a
// real project root now, or the hook fails closed (no journal at all) instead of
// defaulting to raw cwd. Plain mk() (used for `home`, and for a decoy `spawnDir` a
// test asserts stays UNTOUCHED) deliberately stays marker-free.
function mkProject() {
  const dir = mk();
  fs.mkdirSync(path.join(dir, '.git'));
  return dir;
}

// TMPDIR/TEMP/TMP -> the sandbox `home`, so the once-per-session marker os.tmpdir() writes
// lands in an isolated throwaway dir (never the real tmp, never a cross-test collision).
// `mode` (appended, optional) = the platform-dispatch argv; default 'PreInvocation' keeps
// every pre-existing call on the AG branch.
function run(script, cwd, home, stdin, extraEnv, mode) {
  return spawnSync(process.execPath, [script, mode || 'PreInvocation'], {
    cwd,
    env: {
      ...process.env,
      HOME: home, USERPROFILE: home,
      TEMP: home, TMP: home, TMPDIR: home,
      CLAUDE_CONFIG_DIR: '',
      ...(extraEnv || {}),
    },
    input: stdin || '',
    encoding: 'utf8',
    timeout: 20000,
  });
}

function writeJournal(cwd, state) {
  const p = path.join(cwd, JOURNAL_REL);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, typeof state === 'string' ? state : JSON.stringify(state), 'utf8');
  return p;
}
function readJournal(cwd) {
  return JSON.parse(fs.readFileSync(path.join(cwd, JOURNAL_REL), 'utf8'));
}
// Markers now live in a private per-tool subdir os.tmpdir()/coalhearth (created 0o700),
// each named ag-resume-<hash>.marker (CodeQL js/insecure-temporary-file fix 2026-07-14).
function markerCount(home) {
  try {
    return fs.readdirSync(path.join(home, 'coalhearth')).filter((n) => /^ag-resume-.*\.marker$/.test(n)).length;
  } catch {
    return 0; // subdir absent -> zero markers (e.g. the no-key path never creates it)
  }
}
// Replicate the adapter's djb2 so a test can pre-plant the EXACT marker path (EEXIST case).
function hashKey(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (((h << 5) + h + s.charCodeAt(i)) >>> 0);
  return h.toString(36);
}
// The sanctioned AG channel: stdout must be EMPTY or exactly one injectSteps JSON — the
// CURRENT PreInvocation output contract (re-derived 2026-07-23; the pilot-era
// additionalContext key is a dead letter in the engine and must NOT appear).
function parseInject(stdout) {
  if (stdout === '') return null;
  const obj = JSON.parse(stdout.trim()); // throws if stdout is not the sanctioned JSON -> test fails
  assert.deepStrictEqual(Object.keys(obj), ['injectSteps'], 'injectSteps is the ONLY key (current AG PreInvocation output contract)');
  assert.strictEqual(obj.injectSteps.length, 1, 'exactly one injected step');
  assert.deepStrictEqual(Object.keys(obj.injectSteps[0]), ['ephemeralMessage'], 'ephemeralMessage (transient system message) is the step type');
  return obj.injectSteps[0].ephemeralMessage;
}

const IN_PROGRESS = {
  sessionId: 's-fixture',
  timestamp: '2026-07-01T00:00:00.000Z',
  status: 'in_progress',
  checklist: [{ task: 'implement widget', status: 'doing' }],
  modifiedFiles: ['lib/widget.js'],
  activePlan: { goal: 'Ship the widget', nextSteps: ['write tests'], constraints: ['no network'] },
};
// No workspace field: the hooks honor payload workspacePaths[0]/cwd (chdir) when present,
// so the plain fixture leaves the spawn cwd in charge; the workspace-mismatch regression
// tests set it explicitly. conversationId = the CURRENT spec's session key (re-derived
// 2026-07-23); the legacy session_id/sessionId/transcript_path fallbacks keep their own
// coverage in the tests below.
const SID = JSON.stringify({ conversationId: 'ag-session-1' });

// =====================================================================================
// ag-pre-invocation.js — the SessionStart replacement (PreInvocation, once per session)
// =====================================================================================

test('pre: no journal + a session id -> exit 0, silent, but the once-per-session marker is written', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    const r = run(PRE, cwd, home, SID);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '', 'nothing to resume -> no additionalContext');
    assert.strictEqual(r.stderr, '');
    assert.strictEqual(markerCount(home), 1, 'the once-per-session marker is written even when nothing resumes');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('pre: in_progress journal -> emits the recovery block as additionalContext JSON, journal marked resumed', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    writeJournal(cwd, IN_PROGRESS);
    const r = run(PRE, cwd, home, SID);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    const ctx = parseInject(r.stdout);
    assert.match(ctx, /CoalHearth Warm-Resume Recovery/);
    assert.match(ctx, /Ship the widget/);
    // CC-adapter parity (rot-canary HIGH 2026-07-13): marking `resumed` is what keeps the
    // dead session's modifiedFiles/inFlightAgents from accumulating into THIS session's
    // journal (recordStep's sameSession check is status-based).
    assert.strictEqual(readJournal(cwd).status, 'resumed', 'journal marked resumed (contamination guard)');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('pre: once-per-session guard -> 1st PreInvocation emits, 2nd (same session) silent, 3rd (new session) re-emits', () => {
  const cwd = mkProject();
  const home = mk(); // shared TMPDIR across the three runs -> the marker persists between them
  try {
    writeJournal(cwd, IN_PROGRESS);
    const r1 = run(PRE, cwd, home, JSON.stringify({ session_id: 'sess-A' }));
    assert.strictEqual(r1.status, 0);
    assert.match(parseInject(r1.stdout), /Warm-Resume Recovery/, 'first PreInvocation of the session injects');

    const r2 = run(PRE, cwd, home, JSON.stringify({ session_id: 'sess-A' }));
    assert.strictEqual(r2.status, 0);
    assert.strictEqual(r2.stdout, '', 'same session, later PreInvocation -> guarded silent (no re-inject every turn)');

    // sess-A worked (PostToolUse re-dirtied the journal to in_progress) then died mid-task;
    // sess-B boots -> the crash chain re-injects for the NEW session.
    writeJournal(cwd, IN_PROGRESS);
    const r3 = run(PRE, cwd, home, JSON.stringify({ session_id: 'sess-B' }));
    assert.strictEqual(r3.status, 0);
    assert.match(parseInject(r3.stdout), /Warm-Resume Recovery/, 'a NEW session id re-injects (per-session, not per-tmp)');
    assert.strictEqual(markerCount(home), 2, 'one marker per distinct session');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('pre: accepts camelCase sessionId and the transcript_path fallback', () => {
  const cwd = mkProject();
  const home = mk();
  const cwd2 = mkProject();
  const home2 = mk();
  try {
    writeJournal(cwd, IN_PROGRESS);
    const camel = run(PRE, cwd, home, JSON.stringify({ sessionId: 'camel-1' }));
    assert.strictEqual(camel.status, 0);
    assert.match(parseInject(camel.stdout), /Warm-Resume Recovery/, 'camelCase sessionId is honored');

    // No session_id at all -> falls back to transcript_path as the per-session key.
    writeJournal(cwd2, IN_PROGRESS);
    const tp = run(PRE, cwd2, home2, JSON.stringify({ transcript_path: '/tmp/t/abc.jsonl' }));
    assert.strictEqual(tp.status, 0);
    assert.match(parseInject(tp.stdout), /Warm-Resume Recovery/, 'transcript_path is the fallback key');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(cwd2, { recursive: true, force: true });
    fs.rmSync(home2, { recursive: true, force: true });
  }
});

test('pre: NO per-session key -> skip silently (cannot dedupe once-per-session), exit 0, no marker', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    writeJournal(cwd, IN_PROGRESS); // resumable, but no key to guard on
    const r = run(PRE, cwd, home, JSON.stringify({ cwd: '/x', timestamp: 'now' }));
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '', 'no key -> no inject (avoid re-inject-every-turn)');
    assert.strictEqual(r.stderr, '');
    assert.strictEqual(markerCount(home), 0, 'no key -> no marker');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('pre: marker cannot persist (tmp is a FILE) -> still emits, block carries the honest "may repeat" note', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    writeJournal(cwd, IN_PROGRESS);
    // Point TMPDIR at a FILE (not a dir): os.tmpdir() returns it, so mkdirSync(<file>/coalhearth)
    // throws ENOTDIR. (A merely-nonexistent TMPDIR would no longer fail — the recursive mkdir
    // would just create it.) The non-EEXIST failure -> markerWritten=false -> emit anyway.
    const notADir = path.join(home, 'tmp-is-a-file');
    fs.writeFileSync(notADir, 'x', 'utf8');
    const r = run(PRE, cwd, home, SID, { TMPDIR: notADir, TEMP: notADir, TMP: notADir });
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    const ctx = parseInject(r.stdout);
    assert.match(ctx, /Warm-Resume Recovery/);
    assert.match(ctx.toLowerCase(), /may repeat/, 'honest note when the guard marker could not persist');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// Security (CodeQL js/insecure-temporary-file): the marker is created with the wx flag
// (O_CREAT|O_EXCL), so a PRE-EXISTING marker path (a prior turn, or an attacker's planted
// file/symlink) makes the create fail EEXIST -> the hook treats it as "already ran" and
// stays silent. Proves the atomic latch never writes through / past an existing path.
test('pre: a pre-existing marker path -> EEXIST silent skip (no re-inject even with a resumable journal)', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    writeJournal(cwd, IN_PROGRESS); // resumable: an un-guarded run WOULD emit
    const markerDir = path.join(home, 'coalhearth');
    fs.mkdirSync(markerDir, { recursive: true });
    fs.writeFileSync(path.join(markerDir, `ag-resume-${hashKey('ag-session-1')}.marker`), 'planted', 'utf8'); // SID's conversationId
    const r = run(PRE, cwd, home, SID);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '', 'pre-existing marker -> EEXIST -> no emit');
    assert.strictEqual(r.stderr, '');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// Security (dir-symlink residual): mkdirSync(recursive) FOLLOWS a pre-planted symlink at the
// marker subdir (silently succeeding, 0o700 unapplied), so the wx marker would write THROUGH it.
// CH's divergence (vs CF/CM's fail-closed skip): reject the symlink dir -> markerWritten=false ->
// STILL emit the recovery block (worth repeating) with the honest may-repeat note; the marker is
// NOT written into the attacker dir.
test('pre: a pre-planted SYMLINK at the marker subdir -> no marker in the target, block still emits with the may-repeat note (dir-symlink close)', (t) => {
  const cwd = mkProject();
  const home = mk();
  const target = mk(); // attacker-controlled dir the planted symlink points at
  try {
    writeJournal(cwd, IN_PROGRESS); // resumable: an un-guarded run WOULD emit AND drop a marker
    const markerDir = path.join(home, 'coalhearth'); // os.tmpdir()/coalhearth (TMPDIR -> home)
    try {
      fs.symlinkSync(target, markerDir, process.platform === 'win32' ? 'junction' : 'dir');
    } catch {
      t.skip('symlink/junction unavailable (needs privilege) — cannot exercise the dir-symlink guard');
      return; // t.skip does not stop the body; return so the case is skipped, never a vacuous pass
    }
    const r = run(PRE, cwd, home, SID);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    const ctx = parseInject(r.stdout);
    assert.match(ctx, /Warm-Resume Recovery/, 'CH still emits its recovery block (emit-with-note divergence)');
    assert.match(ctx.toLowerCase(), /may repeat/, 'honest note when the guard marker could not persist (symlink dir refused)');
    assert.strictEqual(fs.readdirSync(target).length, 0, 'no marker written THROUGH the symlink into the attacker dir');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(target, { recursive: true, force: true });
  }
});

// Security (shared /tmp): the marker folder os.tmpdir()/coalhearth is used only when it is this user's own
// and closed to others. A folder another local user created first (mode 0777, or owned by someone else)
// must not suppress the recovery block: the hook emits with the may-repeat note and writes no marker there.
test('pre: a marker folder another user left open (POSIX, mode 0777) does not suppress the block: emits with the may-repeat note', (t) => {
  if (typeof process.getuid !== 'function') { t.skip('owner and mode bits do not exist on this platform (Windows): the POSIX leg cannot run here'); return; }
  const cwd = mkProject();
  const home = mk();
  try {
    writeJournal(cwd, IN_PROGRESS);
    const markerDir = path.join(home, 'coalhearth');
    fs.mkdirSync(markerDir);
    fs.chmodSync(markerDir, 0o777); // chmod after mkdir: the umask would strip the mode at create time
    fs.writeFileSync(path.join(markerDir, `ag-resume-${hashKey('ag-session-1')}.marker`), 'planted', 'utf8');
    const r = run(PRE, cwd, home, SID);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    assert.notStrictEqual(r.stdout, '', 'a planted marker in a folder this user does not own must not read as "already ran"');
    const ctx = parseInject(r.stdout);
    assert.match(ctx, /Warm-Resume Recovery/, 'the recovery block is emitted');
    assert.match(ctx.toLowerCase(), /may repeat/, 'honest note: the marker could not be trusted, so it was not written');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// The marker is created owner-only: no group or other bit, so another local account cannot read it (CodeQL
// js/insecure-temporary-file, 2026-11-07). POSIX mode bits do not exist on Windows: visible skip there.
test('pre: the marker file the hook writes has no group or other permission bits (POSIX)', (t) => {
  if (typeof process.getuid !== 'function') { t.skip('mode bits do not exist on this platform (Windows): the POSIX leg cannot run here'); return; }
  const cwd = mkProject();
  const home = mk();
  try {
    writeJournal(cwd, IN_PROGRESS);
    const r = run(PRE, cwd, home, SID);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(markerCount(home), 1, 'the hook wrote its once-per-session marker');
    const markerDir = path.join(home, 'coalhearth');
    const name = fs.readdirSync(markerDir).find((n) => /^ag-resume-.*\.marker$/.test(n));
    const st = fs.lstatSync(path.join(markerDir, name));
    assert.strictEqual(st.mode & 0o077, 0, `marker mode ${(st.mode & 0o777).toString(8)} leaks to group or other`);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('pre: a marker folder owned by another uid (POSIX, root only) does not suppress the block: emits with the may-repeat note', (t) => {
  if (typeof process.getuid !== 'function') { t.skip('owner and mode bits do not exist on this platform (Windows): the POSIX leg cannot run here'); return; }
  if (process.getuid() !== 0) { t.skip('needs root to hand the marker folder to another uid (uid 65534)'); return; }
  const cwd = mkProject();
  const home = mk();
  try {
    writeJournal(cwd, IN_PROGRESS);
    const markerDir = path.join(home, 'coalhearth');
    fs.mkdirSync(markerDir);
    fs.chmodSync(markerDir, 0o700);
    fs.chownSync(markerDir, 65534, 65534);
    fs.writeFileSync(path.join(markerDir, `ag-resume-${hashKey('ag-session-1')}.marker`), 'planted', 'utf8');
    const r = run(PRE, cwd, home, SID);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    assert.notStrictEqual(r.stdout, '', 'a folder owned by another uid must not suppress the block');
    const ctx = parseInject(r.stdout);
    assert.match(ctx, /Warm-Resume Recovery/, 'the recovery block is emitted');
    assert.match(ctx.toLowerCase(), /may repeat/, 'honest note: the folder is not ours, so no marker was written');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// A FILE planted at the marker folder's name makes mkdirSync throw EEXIST. That is not "this session already
// ran": it is a refused folder, so the block must still emit, with the may-repeat note, and no marker is written.
test('pre: a FILE planted at the marker folder name does not read as "already ran": block emits with the may-repeat note (every platform)', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    writeJournal(cwd, IN_PROGRESS);
    fs.writeFileSync(path.join(home, 'coalhearth'), 'planted', 'utf8'); // a file where the marker folder must go
    const r = run(PRE, cwd, home, SID);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    assert.notStrictEqual(r.stdout, '', 'a planted file at the folder name must not suppress the recovery block');
    const ctx = parseInject(r.stdout);
    assert.match(ctx, /Warm-Resume Recovery/, 'the recovery block is emitted');
    assert.match(ctx.toLowerCase(), /may repeat/, 'honest note: the marker could not be written');
    assert.strictEqual(fs.readFileSync(path.join(home, 'coalhearth'), 'utf8'), 'planted', 'the planted file is left untouched');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// The marker folder vanishes between mkdirSync and the ownership check: lstatSync on it throws ENOENT. The check
// must fail closed (the folder is not trusted), so the block still emits with the may-repeat note, and no
// ENOENT escapes to the outer catch. A --require preload throws only for the marker folder path.
test('pre: the marker folder vanishes between mkdir and the check (lstat throws ENOENT): fails closed, block emits with the may-repeat note (every platform)', () => {
  const cwd = mkProject();
  const home = mk();
  const stubDir = mk();
  try {
    writeJournal(cwd, IN_PROGRESS);
    const stub = path.join(stubDir, 'lstat-enoent.cjs');
    fs.writeFileSync(stub, [
      "'use strict';",
      "const fs = require('node:fs');",
      "const path = require('node:path');",
      "const target = path.join(process.env.TMPDIR, 'coalhearth');",
      "const real = fs.lstatSync;",
      "fs.lstatSync = function (p, ...rest) {",
      "  if (path.resolve(String(p)) === path.resolve(target)) { const e = new Error('ENOENT: no such file or directory, lstat'); e.code = 'ENOENT'; throw e; }",
      "  return real.call(fs, p, ...rest);",
      "};",
      '',
    ].join('\n'), 'utf8');
    const r = run(PRE, cwd, home, SID, { NODE_OPTIONS: `--require=${stub}` });
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    assert.notStrictEqual(r.stdout, '', 'a folder that vanishes mid-check must not silence the block');
    const ctx = parseInject(r.stdout);
    assert.match(ctx, /Warm-Resume Recovery/, 'the recovery block is emitted');
    assert.match(ctx.toLowerCase(), /may repeat/, 'honest note: the marker folder was not trusted, so no marker was written');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(stubDir, { recursive: true, force: true });
  }
});

test('pre: the once-per-session latch still works on a folder the hook made itself (every platform)', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    writeJournal(cwd, IN_PROGRESS);
    const first = run(PRE, cwd, home, SID);
    assert.strictEqual(first.status, 0);
    assert.notStrictEqual(first.stdout, '', 'first run emits the recovery block');
    assert.strictEqual(markerCount(home), 1, 'first run wrote its marker into the folder it made');
    const second = run(PRE, cwd, home, SID);
    assert.strictEqual(second.status, 0);
    assert.strictEqual(second.stdout, '', 'second run in the same session is silent');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('pre: recovery.autoInjectPrompt:false -> detect+sweep silent, no additionalContext, still marks resumed', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude', '.coalhearth.json'), '{"recovery":{"autoInjectPrompt":false}}', 'utf8');
    writeJournal(cwd, IN_PROGRESS);
    const r = run(PRE, cwd, home, SID);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '', 'autoInjectPrompt:false suppresses the block');
    assert.strictEqual(r.stderr, '');
    // CC-adapter parity: the flag suppresses the INJECTION only; marking resumed must
    // still happen or the cross-session contamination returns for these users.
    assert.strictEqual(readJournal(cwd).status, 'resumed', 'still marked resumed (contamination guard is not flag-gated)');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// Regression (review-lane HIGH 2026-07-14, spawn cwd != workspace): AG's hook spawn cwd
// is NOT guaranteed to be the workspace — the locked spec provides payload.cwd for
// exactly this. Both adapters must anchor EVERY cwd-dependent path (config walk, journal
// root, resume read/mark, sweep) at payload.cwd, or CH silently journals/resumes in the
// wrong dir and the whole product no-ops on AG.
test('regression pre: spawn cwd != payload.cwd -> resume reads + marks the PAYLOAD workspace, spawn dir untouched', () => {
  const spawnDir = mk(); // where AG happens to spawn the hook (NOT the workspace)
  const workspace = mkProject(); // the real workspace the payload names
  const home = mk();
  try {
    writeJournal(workspace, IN_PROGRESS);
    const r = run(PRE, spawnDir, home, JSON.stringify({ session_id: 'sess-cwd', cwd: workspace }));
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    assert.match(parseInject(r.stdout), /Warm-Resume Recovery/, 'the workspace journal was found via payload.cwd');
    assert.strictEqual(readJournal(workspace).status, 'resumed', 'mark-resumed landed at the workspace');
    assert.strictEqual(fs.existsSync(path.join(spawnDir, '.claude')), false, 'nothing created at the spawn dir');
  } finally {
    fs.rmSync(spawnDir, { recursive: true, force: true });
    fs.rmSync(workspace, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('regression ptu: spawn cwd != payload.cwd -> journal lands at the PAYLOAD workspace, spawn dir untouched', () => {
  const spawnDir = mk();
  const workspace = mkProject();
  const home = mk();
  try {
    const r = run(PTU, spawnDir, home, JSON.stringify({
      tool_name: 'write_to_file',
      tool_input: { file_path: path.join(workspace, 'src', 'w.js') },
      cwd: workspace,
    }));
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    const j = readJournal(workspace); // throws if the journal is not at the workspace -> test fails
    assert.deepStrictEqual(j.modifiedFiles, [path.join('src', 'w.js')], 'path stored relative to the WORKSPACE');
    assert.strictEqual(fs.existsSync(path.join(spawnDir, '.claude')), false, 'nothing created at the spawn dir');
  } finally {
    fs.rmSync(spawnDir, { recursive: true, force: true });
    fs.rmSync(workspace, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// CURRENT AG spec (re-derived 2026-07-23): the payload carries conversationId +
// workspacePaths[] (no cwd, no session_id). Both adapters must run fully on that shape —
// workspacePaths[0] is the workspace, conversationId keys the once-per-session guard and
// stamps the journal owner.
test('current-spec pre: conversationId + workspacePaths -> resume at workspacePaths[0], conversationId keys the guard', () => {
  const spawnDir = mk(); // NOT the workspace — workspacePaths[0] must win
  const workspace = mkProject();
  const home = mk();
  try {
    writeJournal(workspace, IN_PROGRESS);
    const payload = JSON.stringify({ conversationId: 'conv-spec-1', workspacePaths: [workspace] });
    const r1 = run(PRE, spawnDir, home, payload);
    assert.strictEqual(r1.status, 0);
    assert.strictEqual(r1.stderr, '');
    assert.match(parseInject(r1.stdout), /Warm-Resume Recovery/, 'workspacePaths[0] drives the journal read (no cwd in the current spec)');
    assert.strictEqual(readJournal(workspace).status, 'resumed', 'mark-resumed landed at workspacePaths[0]');
    assert.strictEqual(fs.existsSync(path.join(spawnDir, '.claude')), false, 'nothing created at the spawn dir');

    const r2 = run(PRE, spawnDir, home, payload);
    assert.strictEqual(r2.status, 0);
    assert.strictEqual(r2.stdout, '', 'conversationId keys the once-per-session guard');
  } finally {
    fs.rmSync(spawnDir, { recursive: true, force: true });
    fs.rmSync(workspace, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('current-spec ptu: conversationId + workspacePaths -> journal at workspacePaths[0], owner stamped from conversationId', () => {
  const spawnDir = mk();
  const workspace = mkProject();
  const home = mk();
  try {
    const r = run(PTU, spawnDir, home, JSON.stringify({
      conversationId: 'conv-spec-2',
      workspacePaths: [workspace],
      tool_name: 'write_to_file',
      tool_input: { file_path: path.join(workspace, 'src', 'ws.js') },
    }));
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    const j = readJournal(workspace); // throws if the journal is not at the workspace -> test fails
    assert.deepStrictEqual(j.modifiedFiles, [path.join('src', 'ws.js')], 'path stored relative to workspacePaths[0]');
    assert.strictEqual(j.sessionId, 'conv-spec-2', 'conversationId stamps the journal owner (H3)');
    assert.strictEqual(fs.existsSync(path.join(spawnDir, '.claude')), false, 'nothing created at the spawn dir');
  } finally {
    fs.rmSync(spawnDir, { recursive: true, force: true });
    fs.rmSync(workspace, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// Regression (rot-canary HIGH 2026-07-13, AG cross-session journal contamination):
// recordStep's sameSession check is status-based (`prior.status === 'in_progress'`), so a
// dead session A's journal left UNMARKED would be treated as session B's own accumulator —
// B's first tool call would inherit A's modifiedFiles + inFlightAgents, growing unbounded
// across crash chains. The fix: ag-pre-invocation marks `resumed` (CC parity). This test
// drives the REAL two-hook sequence a new AG session runs: PreInvocation then PostToolUse.
test('regression: dead session A state is NOT inherited by session B first tool call (crash-chain contamination)', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    // Session A died mid-work: in_progress journal carrying A's accumulated state.
    writeJournal(cwd, {
      ...IN_PROGRESS,
      modifiedFiles: ['a-session-file.js'],
      inFlightAgents: [{ description: 'A dead sub', subagentType: 'scanner', spawnedAt: '2026-07-01T00:00:00.000Z' }],
    });
    // Session B boots: its first PreInvocation recovers A (emits the block, marks resumed).
    const pre = run(PRE, cwd, home, JSON.stringify({ session_id: 'sess-B' }));
    assert.strictEqual(pre.status, 0);
    const ctx = parseInject(pre.stdout);
    assert.match(ctx, /a-session-file\.js/, 'B is shown A\'s recovery state');
    assert.match(ctx, /A dead sub/, 'B is shown A\'s in-flight sub');
    // B's first tool call journals FRESH lists — A's state must NOT leak in.
    const ptu = run(PTU, cwd, home, JSON.stringify({
      tool_name: 'write_to_file',
      tool_input: { file_path: path.join(cwd, 'b-session-file.js') },
    }));
    assert.strictEqual(ptu.status, 0);
    const j = readJournal(cwd);
    assert.strictEqual(j.status, 'in_progress', 'B\'s own journal is live');
    assert.deepStrictEqual(j.modifiedFiles, ['b-session-file.js'], 'A\'s modifiedFiles NOT inherited');
    assert.deepStrictEqual(j.inFlightAgents, [], 'A\'s inFlightAgents NOT inherited');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('pre: garbage stdin is silent; a corrupt journal is quarantined and the place is said', () => {
  const garbageCwd = mk();
  const home = mk();
  const cwd = mkProject();
  const home2 = mk();
  try {
    const g = run(PRE, garbageCwd, home, 'not json at all \0\x01');
    assert.strictEqual(g.status, 0);
    assert.strictEqual(g.stdout, '', 'garbage stdin -> no key -> silent');
    assert.strictEqual(g.stderr, '');

    writeJournal(cwd, '{ this is : not valid json ]');
    const r = run(PRE, cwd, home2, SID);
    assert.strictEqual(r.status, 0);
    assert.ok(r.stdout.includes('The journal could not be used (not valid JSON). It is kept as '), r.stdout);
    assert.strictEqual(r.stderr, '');
    assert.strictEqual(fs.existsSync(path.join(cwd, JOURNAL_REL)), false, 'corrupt journal removed');
    assert.strictEqual(fs.existsSync(path.join(cwd, '.claude', 'coalhearth', 'session_handoff.corrupt.json')), true, 'quarantined aside');
  } finally {
    fs.rmSync(garbageCwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home2, { recursive: true, force: true });
  }
});

// =====================================================================================
// ag-post-tool-use.js — the handoff journal step (AG payload normalized to CC shape)
// =====================================================================================

test('ptu: AG write_to_file (snake_case) -> file recorded in modifiedFiles, journal written, exit 0 silent', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    const r = run(PTU, cwd, home, JSON.stringify({
      tool_name: 'write_to_file',
      tool_input: { file_path: path.join(cwd, 'src', 'a.js'), content: 'x' },
    }));
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '', 'happy path is silent (no low-headroom nudge)');
    assert.strictEqual(r.stderr, '');
    assert.deepStrictEqual(readJournal(cwd).modifiedFiles, [path.join('src', 'a.js')]);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('ptu: camelCase toolCall variant + alternate path arg (TargetFile) is normalized', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    const r = run(PTU, cwd, home, JSON.stringify({
      toolCall: { name: 'edit_file', args: { TargetFile: path.join(cwd, 'b.js') }, result: { ok: true } },
    }));
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    assert.deepStrictEqual(readJournal(cwd).modifiedFiles, ['b.js'], 'toolCall.args + TargetFile probed');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('ptu: unknown/non-file AG tool (run_command) -> journal still saved, modifiedFiles empty (no-op contribution)', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    const r = run(PTU, cwd, home, JSON.stringify({ tool_name: 'run_command', tool_input: { command: 'ls -la' } }));
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    const j = readJournal(cwd);
    assert.strictEqual(j.status, 'in_progress', 'session state still journaled');
    assert.deepStrictEqual(j.modifiedFiles, [], 'a non-file tool contributes no path');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('ptu: AG spawn candidate -> recorded in inFlightAgents (Incident E)', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    const r = run(PTU, cwd, home, JSON.stringify({
      tool_name: 'spawn_subagent',
      tool_input: { description: 'Scan module X', subagent_type: 'scanner' },
      tool_response: { output_file: '/tmp/tasks/x.out' },
    }));
    assert.strictEqual(r.status, 0);
    const agents = readJournal(cwd).inFlightAgents;
    assert.strictEqual(agents.length, 1, 'the spawn is recorded');
    assert.strictEqual(agents[0].description, 'Scan module X');
    assert.strictEqual(agents[0].subagentType, 'scanner');
    assert.strictEqual(agents[0].outputPath, '/tmp/tasks/x.out');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('ptu: CC-vocab payload passes through unchanged on the AG adapter (defensive)', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    const r = run(PTU, cwd, home, JSON.stringify({ tool_name: 'Write', tool_input: { file_path: path.join(cwd, 'cc.js') } }));
    assert.strictEqual(r.status, 0);
    assert.deepStrictEqual(readJournal(cwd).modifiedFiles, ['cc.js'], 'a CC-shaped payload still records');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// RETIRED (H7): the AG-side advisory nudge is gone (the guardrail was structurally
// unreachable). A leftover budgets config + a payload that WOULD have tripped it now produces
// NO additionalContext — the post hook is journal-only. AG-side "removed path is gone" proof.
test('ptu: retired budget nudge -> NO additionalContext even with a budgets config, journal still records', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    fs.writeFileSync(path.join(cwd, '.coalhearth.json'), JSON.stringify({ budgets: { maxTokens: 100, warningTokenPercentage: 0.15 } }));
    const r = run(PTU, cwd, home, JSON.stringify({ tool_name: 'run_command', tool_input: { command: 'x'.repeat(400) } }));
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    assert.strictEqual(r.stdout, '', 'no nudge — the guardrail is retired (the AG post hook emits nothing)');
    assert.strictEqual(readJournal(cwd).status, 'in_progress', 'the journal step still ran');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('ptu: garbage stdin -> exit 0 silent, journal still written with empty defaults', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    const r = run(PTU, cwd, home, 'not json \0\x01');
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '');
    assert.strictEqual(r.stderr, '');
    assert.deepStrictEqual(readJournal(cwd).modifiedFiles, []);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// =====================================================================================
// v1.4.0 config-only platform modes — argv 'SessionStart' (Gemini CLI: nested
// hookSpecificOutput emit, NO marker) and 'FileCopy' (Copilot CLI / Devin CLI / Kiro /
// Augment: plain CC stdout, NO marker). The AG tests above (argv 'PreInvocation') are
// the regression suite proving the dispatch left the default AG branch untouched.
// =====================================================================================

test('pre gemini: in_progress journal -> NESTED hookSpecificOutput emit, marked resumed, NO tmp marker', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    writeJournal(cwd, IN_PROGRESS);
    const r = run(PRE, cwd, home, SID, null, 'SessionStart');
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    const obj = JSON.parse(r.stdout.trim());
    assert.match(obj.hookSpecificOutput.additionalContext, /Warm-Resume Recovery/, 'the block rides Gemini\'s nested field');
    assert.strictEqual(Object.prototype.hasOwnProperty.call(obj, 'additionalContext'), false, 'no flat AG key — Gemini silently drops it');
    assert.strictEqual(readJournal(cwd).status, 'resumed', 'contamination guard holds on Gemini too');
    assert.strictEqual(markerCount(home), 0, 'a genuine per-session SessionStart needs no marker');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('pre gemini: NO session key -> still resumes (native one-shot event needs no dedupe key, unlike AG)', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    writeJournal(cwd, IN_PROGRESS);
    const r = run(PRE, cwd, home, JSON.stringify({ cwd }), null, 'SessionStart'); // no session_id/transcript_path
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    const obj = JSON.parse(r.stdout.trim());
    assert.match(obj.hookSpecificOutput.additionalContext, /Warm-Resume Recovery/, 'keyless payload must NOT block a named-mode resume');
    assert.strictEqual(markerCount(home), 0);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('pre gemini: nothing to resume -> exit 0 silent, no marker', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    const r = run(PRE, cwd, home, SID, null, 'SessionStart');
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '', 'no aborted journal -> nothing injected');
    assert.strictEqual(r.stderr, '');
    assert.strictEqual(markerCount(home), 0);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('pre filecopy: in_progress journal -> PLAIN stdout block (CC parity, not JSON), marked resumed, no marker', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    writeJournal(cwd, IN_PROGRESS);
    const r = run(PRE, cwd, home, SID, null, 'FileCopy');
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    assert.match(r.stdout, /Warm-Resume Recovery/, 'the block rides plain stdout (the CC-shaped platforms\' channel)');
    assert.ok(!r.stdout.trimStart().startsWith('{'), 'plain markdown, never a JSON wrapper');
    assert.strictEqual(readJournal(cwd).status, 'resumed');
    assert.strictEqual(markerCount(home), 0, 'a real session-start event needs no marker');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('ptu gemini (AfterTool): write_file + replace journaled via the shared normalizer, journal-only (no emit)', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    const r1 = run(PTU, cwd, home, JSON.stringify({
      conversationId: 'conv-1', // the AG identity the adapter keys on (ag-post-tool-use.js)
      tool_name: 'write_file', // Gemini's write tool
      tool_input: { file_path: path.join(cwd, 'src', 'g.js'), content: 'x'.repeat(400) },
    }), null, 'AfterTool');
    assert.strictEqual(r1.status, 0);
    assert.strictEqual(r1.stdout, '', 'the post hook is journal-only (the advisory nudge was retired)');
    assert.strictEqual(r1.stderr, '');
    assert.deepStrictEqual(readJournal(cwd).modifiedFiles, [path.join('src', 'g.js')], 'write_file mapped to a journal step');

    const r2 = run(PTU, cwd, home, JSON.stringify({
      conversationId: 'conv-1',
      tool_name: 'replace', // Gemini's edit tool
      tool_input: { file_path: path.join(cwd, 'h.js'), old_string: 'a', new_string: 'b'.repeat(400) },
    }), null, 'AfterTool');
    assert.strictEqual(r2.status, 0);
    assert.strictEqual(r2.stdout, '', 'journal-only on the edit-tool path too');
    assert.deepStrictEqual(readJournal(cwd).modifiedFiles, [path.join('src', 'g.js'), 'h.js'], 'replace accumulates onto the same session');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('ptu filecopy: camelCase toolName + toolInput (Copilot-CLI shape) -> recorded', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    const r = run(PTU, cwd, home, JSON.stringify({
      toolName: 'Write',
      toolInput: { file_path: path.join(cwd, 'c.js') },
    }), null, 'FileCopy');
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '', 'happy path silent');
    assert.strictEqual(r.stderr, '');
    assert.deepStrictEqual(readJournal(cwd).modifiedFiles, ['c.js'], 'the camelCase toolInput probe is live');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// =====================================================================================
// 08b (CWK-202 pilot): the Antigravity PLUGIN. A plugin folder holds plugin.json + hooks.json at its root
// (agy-customizations/docs/plugins.md); AG runs a hook command with the cwd set to the directory holding hooks.json
// (docs/hooks.md), so the shipped commands are RELATIVE to that directory. These tests read the SHIPPED files and run
// each command the way AG does -- through a shell, from that directory, with AG's full stdin shape (the common fields
// plus the event's own) -- never only the adapter script directly.
// =====================================================================================
const REPO = path.join(__dirname, '..');
const AG_EVENTS = ['PreToolUse', 'PostToolUse', 'PreInvocation', 'PostInvocation', 'Stop']; // docs/hooks.md "Supported Event Types"
const AG_TOOL_EVENTS = ['PreToolUse', 'PostToolUse']; // the grouped (matcher + hooks) shape; the other three are flat

function readAgPlugin() {
  return {
    manifest: JSON.parse(fs.readFileSync(path.join(REPO, 'plugin.json'), 'utf8')),
    hooks: JSON.parse(fs.readFileSync(path.join(REPO, 'hooks.json'), 'utf8')),
  };
}
// Every handler the shipped hooks.json declares for one event, flattened out of the grouped/flat shapes.
function agHandlers(hooks, event) {
  const out = [];
  for (const named of Object.values(hooks)) {
    for (const entry of (named && named[event]) || []) {
      if (AG_TOOL_EVENTS.includes(event)) out.push(...entry.hooks.map((h) => ({ ...h, matcher: entry.matcher })));
      else out.push(entry);
    }
  }
  return out;
}
// AG's common stdin fields (docs/hooks.md "Common Input Fields") + the event's own.
function agPayload(workspace, convId, extra) {
  return JSON.stringify({
    conversationId: convId,
    workspacePaths: [workspace],
    transcriptPath: path.join(workspace, '.gemini', 'antigravity-cli', 'transcript.jsonl'),
    artifactDirectoryPath: path.join(workspace, '.gemini', 'antigravity-cli', 'artifacts'),
    modelName: 'auto',
    ...extra,
  });
}
// The directory holding hooks.json is the REPO, not the workspace: the room's own journal there (a Claude Code session working in this repo writes it) must be untouched by a spawn.
const REPO_JOURNAL = path.join(REPO, JOURNAL_REL);
const repoJournalBytes = () => { try { return fs.readFileSync(REPO_JOURNAL, 'utf8'); } catch { return null; } };

// Run one shipped handler as AG does, minus the shell: AG runs the command string through `sh -c` / `cmd /c` with the cwd set to the directory holding hooks.json;
// every shipped command is `node <relative path> <mode>`, so the child is process.execPath with that argv and that cwd (the live proof in the 08b return covers the shell).
function runAgHandler(handler, home, stdin) {
  const [bin, ...argv] = handler.command.split(' ');
  assert.strictEqual(bin, 'node', 'every shipped command starts with node');
  return spawnSync(process.execPath, argv, {
    cwd: REPO,
    env: { ...process.env, HOME: home, USERPROFILE: home, TEMP: home, TMP: home, TMPDIR: home, CLAUDE_CONFIG_DIR: '' },
    input: stdin,
    encoding: 'utf8',
    timeout: (handler.timeout || 30) * 1000,
  });
}

test("08b AG plugin: plugin.json names the plugin and hooks.json follows the documented shape (events, handler fields, matcher, relative commands to files that exist)", () => {
  const { manifest, hooks } = readAgPlugin();
  // r29b: the AG manifest carries the marketplace fields (plugin.json, AG's validator reads them); the test pins the key set, not one exact object.
  const AG_MANIFEST_KEYS = ['name', 'displayName', 'description', 'version', 'logo', 'author'];
  assert.equal(manifest.name, 'coalhearth', 'plugin.json names the plugin');
  assert.deepStrictEqual(Object.keys(manifest).filter((k) => !AG_MANIFEST_KEYS.includes(k)), [], 'plugin.json carries a key AG does not read');
  assert.ok(Object.keys(hooks).length >= 1, 'at least one named hook');
  for (const [hookName, spec] of Object.entries(hooks)) {
    for (const [key, value] of Object.entries(spec)) {
      if (key === 'enabled') continue;
      assert.ok(AG_EVENTS.includes(key), hookName + ": " + key + " is not one of AG's five events");
      assert.ok(Array.isArray(value), hookName + '.' + key + ' is an array');
    }
  }
  for (const event of AG_EVENTS) {
    for (const h of agHandlers(hooks, event)) {
      assert.strictEqual(h.type, 'command', event + ': only type command exists on AG');
      assert.ok(Number.isInteger(h.timeout) && h.timeout > 0 && h.timeout <= 30, event + ": an explicit timeout within AG's 30 s default");
      const script = h.command.split(' ')[1];
      assert.ok(script && !path.isAbsolute(script), event + ': the command path is relative to the directory holding hooks.json');
      assert.ok(fs.existsSync(path.join(REPO, script)), event + ': ' + script + ' exists next to hooks.json');
    }
  }
  assert.strictEqual(agHandlers(hooks, 'PreInvocation').length, 1, 'the resume block rides PreInvocation');
  assert.strictEqual(agHandlers(hooks, 'PostToolUse').length, 1, 'the journal rides PostToolUse');
  assert.strictEqual(agHandlers(hooks, 'Stop').length, 0, 'this room has no Stop hook to adapt');
});

test("08b AG plugin: the shipped PreInvocation command, run from the hooks.json directory with AG's full stdin, injects the recovery block and marks the journal resumed", () => {
  const { hooks } = readAgPlugin();
  const [h] = agHandlers(hooks, 'PreInvocation');
  const workspace = mkProject();
  const home = mk();
  const repoBefore = repoJournalBytes();
  try {
    writeJournal(workspace, IN_PROGRESS);
    const r = runAgHandler(h, home, agPayload(workspace, 'plugin-conv-1', { invocationNum: 1, initialNumSteps: 0 }));
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    assert.match(parseInject(r.stdout), /Warm-Resume Recovery/, 'the AG output shape: injectSteps with one ephemeralMessage');
    assert.strictEqual(readJournal(workspace).status, 'resumed', 'positive state effect: the journal at workspacePaths[0] is marked resumed');
    assert.strictEqual(repoJournalBytes(), repoBefore, 'nothing was written at the hooks.json directory (it is not the workspace)');
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("08b AG plugin: the shipped PostToolUse command, run from the hooks.json directory with AG's full stdin, journals the tool step at the workspace", () => {
  const { hooks } = readAgPlugin();
  const [h] = agHandlers(hooks, 'PostToolUse');
  assert.ok(h.matcher === '*' || h.matcher === '' || new RegExp('^(' + h.matcher + ')$').test('write_to_file'), "the matcher admits AG's file-write tool (docs/hooks.md: '*' or an empty matcher matches all tools)");
  const workspace = mkProject();
  const home = mk();
  const repoBefore = repoJournalBytes();
  try {
    const r = runAgHandler(h, home, agPayload(workspace, 'plugin-conv-2', {
      stepIdx: 5,
      toolCall: { name: 'write_to_file', args: { TargetFile: path.join(workspace, 'src', 'plugin.js') } },
    }));
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    const j = readJournal(workspace);
    assert.deepStrictEqual(j.modifiedFiles, [path.join('src', 'plugin.js')], 'positive state effect: the file is journaled relative to workspacePaths[0]');
    assert.strictEqual(j.sessionId, 'plugin-conv-2');
    assert.strictEqual(repoJournalBytes(), repoBefore, 'nothing was journaled at the hooks.json directory');
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- 29el: the once-per-session marker is swept after seven days
// Before 29el nothing removed an ag-resume-<hash>.marker: one 0-byte file per Antigravity conversation accumulated in
// os.tmpdir()/coalhearth until the OS cleared its temp folder. The sweep runs where a NEW marker is written (the first
// PreInvocation of a conversation) and removes only this folder's own regular ag-resume-*.marker files older than seven
// days. Every absence below is asserted by LISTING the folder and reading its names, never by probing one path: a probe
// of a path is blind where the path's case is wrong, and the listing is not.
const SWEEP_DAY_MS = 24 * 60 * 60 * 1000;

// A hermetic child: the REAL adapter, TEMP/HOME at the sandbox, the CLAUDE_* keys the host exports removed, a heap cap.
// The cwd is a bare folder with no project, so the adapter stops after the marker step and writes nothing to stdout.
function runSwept(sandbox, convId) {
  const env = { ...process.env, HOME: sandbox, USERPROFILE: sandbox, TEMP: sandbox, TMP: sandbox, TMPDIR: sandbox, CLAUDE_CONFIG_DIR: '' };
  delete env.CLAUDE_PROJECT_DIR;
  delete env.CLAUDE_PLUGIN_ROOT;
  delete env.CLAUDE_PLUGIN_DATA;
  const cwd = mk();
  return spawnSync(process.execPath, ['--max-old-space-size=256', PRE, 'PreInvocation'], {
    cwd, env, input: JSON.stringify({ conversationId: convId, cwd }), encoding: 'utf8', timeout: 20000,
  });
}
function markerFolderOf(sandbox) { return path.join(sandbox, 'coalhearth'); }
function listNames(folder) { try { return fs.readdirSync(folder); } catch { return []; } }
function markerNameFor(convId) { return `ag-resume-${hashKey(convId)}.marker`; }
// A planted file or folder whose mtime is `ageMs` old (0 = now).
function plantAged(folder, name, ageMs, asDir = false) {
  fs.mkdirSync(folder, { recursive: true });
  const p = path.join(folder, name);
  if (asDir) fs.mkdirSync(p);
  else fs.writeFileSync(p, '');
  const t = (Date.now() - ageMs) / 1000;
  fs.utimesSync(p, t, t);
  return p;
}

test('29el (a): an aged own marker is gone after a new conversation first call -- RED before the sweep', (t) => {
  const sandbox = mk();
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));
  const folder = markerFolderOf(sandbox);
  const old = plantAged(folder, markerNameFor('conv-old'), 8 * SWEEP_DAY_MS);
  const r = runSwept(sandbox, 'conv-new');
  assert.equal(r.status, 0, `exit ${r.status}: ${r.stderr}`);
  assert.equal(r.stdout, '', 'a bare folder emits nothing');
  const names = listNames(folder);
  assert.ok(!names.includes(path.basename(old)), `the aged marker survived; the folder holds: ${names.join(', ')}`);
  assert.ok(names.includes(markerNameFor('conv-new')), `the new conversation's marker was not written; the folder holds: ${names.join(', ')}`);
});

test('29el (b): a fresh marker of another conversation stays', (t) => {
  const sandbox = mk();
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));
  const folder = markerFolderOf(sandbox);
  plantAged(folder, markerNameFor('conv-live'), 0);
  const r = runSwept(sandbox, 'conv-new');
  assert.equal(r.status, 0, `exit ${r.status}: ${r.stderr}`);
  const names = listNames(folder);
  assert.ok(names.includes(markerNameFor('conv-live')), `a fresh marker of a live conversation was swept; the folder holds: ${names.join(', ')}`);
});

test('29el (c): a foreign file, a decoy name and a folder named like a marker all stay, aged or not', (t) => {
  const sandbox = mk();
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));
  const folder = markerFolderOf(sandbox);
  const foreign = plantAged(folder, 'notes.txt', 30 * SWEEP_DAY_MS);
  const decoy = plantAged(folder, 'ag-resume-x.marker.bak', 30 * SWEEP_DAY_MS);
  const dirLike = plantAged(folder, markerNameFor('conv-dir'), 30 * SWEEP_DAY_MS, true);
  const r = runSwept(sandbox, 'conv-new');
  assert.equal(r.status, 0, `exit ${r.status}: ${r.stderr}`);
  const names = listNames(folder);
  for (const p of [foreign, decoy, dirLike]) {
    assert.ok(names.includes(path.basename(p)), `${path.basename(p)} was removed; the folder holds: ${names.join(', ')}`);
  }
  assert.ok(fs.lstatSync(dirLike).isDirectory(), 'the folder named like a marker was not kept as a folder');
});

test('29el (d): a link named like a marker stays, and its target is untouched (skipped visibly where links cannot be made)', (t) => {
  const sandbox = mk();
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));
  const folder = markerFolderOf(sandbox);
  fs.mkdirSync(folder, { recursive: true });
  const target = path.join(sandbox, 'target.txt');
  fs.writeFileSync(target, 'keep me');
  const t8 = (Date.now() - 8 * SWEEP_DAY_MS) / 1000;
  fs.utimesSync(target, t8, t8);
  const link = path.join(folder, markerNameFor('conv-link'));
  try {
    fs.symlinkSync(target, link, 'file');
  } catch (err) {
    t.skip(`links cannot be made on this account (${err && err.code}); skipped visibly`);
    return;
  }
  const r = runSwept(sandbox, 'conv-new');
  assert.equal(r.status, 0, `exit ${r.status}: ${r.stderr}`);
  const names = listNames(folder);
  assert.ok(names.includes(path.basename(link)), `the link named like a marker was removed; the folder holds: ${names.join(', ')}`);
  assert.ok(fs.lstatSync(link).isSymbolicLink(), 'the link was replaced by a regular entry');
  assert.equal(fs.readFileSync(target, 'utf8'), 'keep me', 'the link target changed');
});
