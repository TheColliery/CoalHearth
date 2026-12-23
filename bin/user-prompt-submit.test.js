// Hermetic spawn test for the UserPromptSubmit hook (hooks-safety.md §7, board #94).
// Spawns the real hook as a child process with a sandboxed TEMP/HOME + cwd so real
// session state and the real ~/.claude/.coalhearth.json can never affect the test.
// Run: node --test bin/user-prompt-submit.test.js
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

delete process.env.CLAUDE_PROJECT_DIR; // the hooks enter it: a runner inside Claude Code would aim them at the real project

const HOOK = path.join(__dirname, 'user-prompt-submit.js');

function mk() {
  // realpath the tmpdir sandbox (macOS os.tmpdir() is a /var -> /private/var
  // symlink) so the hook's cwd and this test's paths agree on the same physical form.
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-ups-')));
}

function mkProject() {
  const dir = mk();
  fs.mkdirSync(path.join(dir, '.git'));
  return dir;
}

const journalOf = (cwd) => path.join(cwd, '.claude', 'coalhearth', 'session_handoff.json');

function seedJournal(cwd, inFlightAgents) {
  const dir = path.dirname(journalOf(cwd));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(journalOf(cwd), JSON.stringify({
    sessionId: 's1',
    status: 'in_progress',
    checklist: [],
    modifiedFiles: [],
    inFlightAgents,
    activePlan: { goal: '', nextSteps: [], constraints: [] },
    timestamp: new Date().toISOString(),
  }), 'utf8');
}

function run(cwd, home, stdin) {
  // R20: the whole sandbox (hooks-safety.md section 7), not only HOME. CLAUDE_CONFIG_DIR is emptied because the config loader honors it before the home directory, so a
  // real machine value would hand the hook the operator's own global config; TEMP/TMP/TMPDIR keep any tmpdir write inside the throwaway home, on every platform.
  const env = { ...process.env, USERPROFILE: home, HOME: home, TEMP: home, TMP: home, TMPDIR: home, CLAUDE_CONFIG_DIR: '' };
  return spawnSync(process.execPath, [HOOK], {
    cwd,
    env,
    // A payload with no stdin carries the session id the seeded journals name ('s1'): real payloads always carry one (identity-matched nudge).
    input: stdin === undefined ? JSON.stringify({ session_id: 's1' }) : (stdin || ''),
    encoding: 'utf8',
    timeout: 20000,
  });
}

test('no journal at all -> exit 0, silent', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    const r = run(cwd, home);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '');
    assert.strictEqual(r.stderr, '');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('journal with no resolved (or already-surfaced) spawns -> exit 0, silent', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    seedJournal(cwd, [
      { description: 'still running', subagentType: 'x', status: 'unknown', spawnedAt: 't1' },
      { description: 'already shown', subagentType: 'x', status: 'failed', outcome: 'oops', spawnedAt: 't2', surfaced: true },
    ]);
    const r = run(cwd, home);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '', "'unknown' status and already-surfaced entries never nudge");
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// The core of board #94's "a nudge at subagent death, not only at next session start":
// an unsurfaced resolved (completed/failed) entry emits on the sanctioned UserPromptSubmit
// channel, and is marked surfaced so the SAME entry never nudges twice.
test('an unsurfaced resolved spawn nudges once, then goes silent on the next prompt', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    seedJournal(cwd, [
      { description: 'QC gate', subagentType: 'qa', status: 'failed', outcome: 'Agent terminated early', spawnedAt: 't1' },
    ]);
    const r1 = run(cwd, home);
    assert.strictEqual(r1.status, 0);
    assert.ok(r1.stdout.includes('QC gate'), 'the description appears in the nudge');
    assert.ok(r1.stdout.includes('failed'), 'the status appears in the nudge');
    assert.ok(r1.stdout.includes('Agent terminated early'), 'the outcome text appears in the nudge');
    assert.ok(/verify liveness/i.test(r1.stdout), 'the do-not-trust-status-blind guidance is present');

    const data = JSON.parse(fs.readFileSync(journalOf(cwd), 'utf8'));
    assert.strictEqual(data.inFlightAgents[0].surfaced, true, 'marked surfaced under the same lock as PostToolUse');

    const r2 = run(cwd, home); // a later prompt in the same session
    assert.strictEqual(r2.status, 0);
    assert.strictEqual(r2.stdout, '', 'the same resolution never nudges twice');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('a completed (not only failed) spawn also nudges', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    seedJournal(cwd, [
      { description: 'Lint pass', subagentType: 'linter', status: 'completed', outcome: '0 errors', spawnedAt: 't1' },
    ]);
    const r = run(cwd, home);
    assert.strictEqual(r.status, 0);
    assert.ok(r.stdout.includes('Lint pass'));
    assert.ok(r.stdout.includes('completed'));
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('multiple unsurfaced resolved spawns in one journal all nudge in one block', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    seedJournal(cwd, [
      { description: 'gate A', subagentType: 'qa', status: 'failed', outcome: 'e1', spawnedAt: 't1' },
      { description: 'gate B', subagentType: 'qa', status: 'completed', outcome: 'e2', spawnedAt: 't2' },
    ]);
    const r = run(cwd, home);
    assert.strictEqual(r.status, 0);
    assert.ok(r.stdout.includes('gate A') && r.stdout.includes('gate B'), 'both entries appear in one nudge');
    const data = JSON.parse(fs.readFileSync(journalOf(cwd), 'utf8'));
    assert.ok(data.inFlightAgents.every((a) => a.surfaced), 'both marked surfaced');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('garbage stdin -> exit 0, no crash (Phoenix fail-silent)', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    seedJournal(cwd, [{ description: 'gate', subagentType: 'qa', status: 'failed', spawnedAt: 't1' }]);
    const r = run(cwd, home, 'not json at all \0\x01');
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stderr, '');
    // Unparseable stdin carries no session id, so nothing is shown as this session's own (the identity rule, bin/user-prompt-submit-identity.test.js).
    assert.strictEqual(r.stdout, '', 'no nudge without an identity to match');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('corrupt journal -> exit 0 silent (quarantine path shared with ResumeEngine, no crash)', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    fs.mkdirSync(path.dirname(journalOf(cwd)), { recursive: true });
    fs.writeFileSync(journalOf(cwd), '{ not json', 'utf8');
    const r = run(cwd, home);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '');
    assert.strictEqual(r.stderr, '');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// Entry: the hook reads the project named by CLAUDE_PROJECT_DIR, not the folder the
// agent's `cd` left it in. The journal sits at the project root; from a subfolder the nudge must
// still come from it. Both bin/ and plugin/bin/ are run.
const PLUGIN_UPS_HOOK = path.join(__dirname, '..', 'plugin', 'bin', 'user-prompt-submit.js');
for (const [label, hook] of [['bin', HOOK], ['plugin/bin', PLUGIN_UPS_HOOK]]) {
  test(`${label}: started in another project with CLAUDE_PROJECT_DIR naming the project, the project's unsurfaced spawn still nudges`, () => {
    const root = mkProject();
    const home = mk();
    const elsewhere = mkProject();
    try {
      seedJournal(root, [
        { description: 'lint the tree', subagentType: 'x', status: 'completed', outcome: 'clean', spawnedAt: 't1' },
      ]);
      const env = { ...process.env, USERPROFILE: home, HOME: home, TEMP: home, TMP: home, TMPDIR: home, CLAUDE_CONFIG_DIR: '' };
      env.CLAUDE_PROJECT_DIR = root;
      const r = spawnSync(process.execPath, [hook], { cwd: elsewhere, env, input: JSON.stringify({ session_id: 's1' }), encoding: 'utf8', timeout: 20000 });
      assert.strictEqual(r.status, 0);
      assert.match(r.stdout, /lint the tree/, 'the nudge names the spawn from the project journal');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(elsewhere, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
}

for (const [label, hook] of [['bin', HOOK], ['plugin/bin', PLUGIN_UPS_HOOK]]) {
  const spawned = (description) => [{ description, status: 'completed', outcome: 'clean', spawnedAt: 't1' }];
  const prompt = (cwd, home, projectDir, payloadCwd) => {
    const env = { ...process.env, USERPROFILE: home, HOME: home, TEMP: home, TMP: home, TMPDIR: home, CLAUDE_CONFIG_DIR: '' };
    if (projectDir !== undefined) env.CLAUDE_PROJECT_DIR = projectDir;
    return spawnSync(process.execPath, [hook], { cwd, env, input: JSON.stringify({ session_id: 's1', cwd: payloadCwd }), encoding: 'utf8', timeout: 20000 });
  };

  test(`${label}: CLAUDE_PROJECT_DIR wins over the payload cwd`, (t) => {
    const [root, other, home] = [mkProject(), mkProject(), mk()];
    t.after(() => { for (const d of [root, other, home]) fs.rmSync(d, { recursive: true, force: true }); });
    seedJournal(root, spawned('lint the tree'));
    seedJournal(other, spawned('build the docs'));
    const r = prompt(other, home, root, other);
    assert.match(r.stdout, /lint the tree/);
    assert.doesNotMatch(r.stdout, /build the docs/);
  });

  test(`${label}: with CLAUDE_PROJECT_DIR missing or unusable, the payload cwd names the project`, (t) => {
    const [root, elsewhere, home] = [mkProject(), mkProject(), mk()];
    t.after(() => { for (const d of [root, elsewhere, home]) fs.rmSync(d, { recursive: true, force: true }); });
    for (const projectDir of [undefined, path.join(root, 'no-such-folder')]) {
      seedJournal(root, spawned('lint the tree'));
      assert.match(prompt(elsewhere, home, projectDir, root).stdout, /lint the tree/, String(projectDir));
    }
  });
}

// A fan-out can resolve more spawns at once than one prompt shows. Every entry that is named is marked,
// and only those: the rest wait for the next prompts, oldest first.
const numbered = (count, same) => Array.from({ length: count }, (_, i) => {
  const n = String(i + 1).padStart(2, '0');
  return same
    ? { description: 'same task', subagentType: 'x', status: 'completed', outcome: 'ok', spawnedAt: 't1' }
    : { description: `task-${n}`, subagentType: 'x', status: 'completed', outcome: 'ok', spawnedAt: `t${n}` };
});
const surfacedFlags = (cwd) => JSON.parse(fs.readFileSync(journalOf(cwd), 'utf8')).inFlightAgents.map((a) => a.surfaced === true);

test('twelve resolved spawns: the first prompt names 1 to 10 and says more come, the second names 11 and 12, the third is silent', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    seedJournal(cwd, numbered(12, false));
    const r1 = run(cwd, home);
    assert.strictEqual(r1.status, 0);
    for (let n = 1; n <= 10; n++) assert.ok(r1.stdout.includes(`task-${String(n).padStart(2, '0')}`), `task ${n} is named`);
    assert.ok(!r1.stdout.includes('task-11') && !r1.stdout.includes('task-12'), 'tasks 11 and 12 wait for the next prompt');
    assert.match(r1.stdout, /2 more, listed at the next prompts/, 'the line counts what is left, and says when it comes');
    assert.deepStrictEqual(surfacedFlags(cwd), [...Array(10).fill(true), false, false], 'exactly the ten named are marked');

    const r2 = run(cwd, home);
    assert.ok(r2.stdout.includes('task-11') && r2.stdout.includes('task-12'), 'the next prompt names the two left');
    for (let n = 1; n <= 10; n++) assert.ok(!r2.stdout.includes(`task-${String(n).padStart(2, '0')}`), `task ${n} is not named again`);
    assert.ok(surfacedFlags(cwd).every(Boolean), 'all twelve are marked after the second prompt');

    const r3 = run(cwd, home);
    assert.strictEqual(r3.stdout, '', 'the third prompt is silent');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('twelve resolved spawns with one description and one spawnedAt: the first prompt marks exactly ten, the second names two', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    seedJournal(cwd, numbered(12, true));
    const r1 = run(cwd, home);
    assert.strictEqual(r1.status, 0);
    assert.strictEqual((r1.stdout.match(/same task/g) || []).length, 10, 'ten lines name the task');
    assert.strictEqual(surfacedFlags(cwd).filter(Boolean).length, 10, 'the mark is made for ten, not for all twelve');
    const r2 = run(cwd, home);
    assert.strictEqual((r2.stdout.match(/same task/g) || []).length, 2, 'the next prompt names the two left');
    assert.strictEqual(surfacedFlags(cwd).filter(Boolean).length, 12);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('exactly ten resolved spawns: all named, no "more" line, the next prompt is silent', () => {
  const cwd = mkProject();
  const home = mk();
  try {
    seedJournal(cwd, numbered(10, false));
    const r1 = run(cwd, home);
    assert.strictEqual(r1.status, 0);
    assert.ok(r1.stdout.includes('task-10'), 'the tenth is named');
    assert.doesNotMatch(r1.stdout, /more/, 'no line says more come');
    assert.strictEqual(run(cwd, home).stdout, '', 'the next prompt is silent');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// The mark follows what was printed. A preload rewrites the journal right after the print, as a second prompt or a new step would.
test('the journal changes between the print and the mark: only the entries that were named are marked', () => {
  const cwd = mkProject();
  const home = mk();
  const before = process.env.NODE_OPTIONS;
  try {
    seedJournal(cwd, numbered(12, false));
    const preload = path.join(home, 'between.cjs');
    fs.writeFileSync(preload, `
      const fs = require('node:fs');
      const file = ${JSON.stringify(journalOf(cwd))};
      const log = console.log;
      console.log = (...a) => {
        log(...a);
        const j = JSON.parse(fs.readFileSync(file, 'utf8'));
        for (let i = 0; i < 5; i++) j.inFlightAgents[i].surfaced = true;
        fs.writeFileSync(file, JSON.stringify(j));
      };
    `);
    process.env.NODE_OPTIONS = `--require "${preload.split(path.sep).join('/')}"`;
    const r1 = run(cwd, home);
    assert.ok(r1.stdout.includes('task-10') && !r1.stdout.includes('task-11'), 'the first ten are named');
    assert.deepStrictEqual(surfacedFlags(cwd), [...Array(10).fill(true), false, false], 'the two that were not named are not marked');
  } finally {
    if (before === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = before;
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});
