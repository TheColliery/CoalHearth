// Run: node --test lib/readers.test.js
// A file that is there but holds bytes the readers will not take is never read as absent, and the bytes of a
// UTF-8 file with a mark are read as the same text a file without one is.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { HandoffJournal, CORRUPT_NAME, KEPT_NAMES, JOURNAL_NAME } = require('./handoff-journal.js');
const { buildStateSnapshot } = require('./state-snapshot.js');
const { readRepoText, readRepoBytes, MAX_JOURNAL_BYTES } = require('./repo-fs.js');
const { ResumeEngine } = require('./resume-engine.js');
const { loadConfig, configNotices } = require('./load-config.js');

const HOOK = path.join(__dirname, '..', 'bin', 'session-start.js');
delete process.env.CLAUDE_PROJECT_DIR; // the hook enters it: a runner inside Claude Code would aim it at the real project
// A stamp test runs the real hook with HOME sandboxed, as bin/session-start-stamp.test.js does.
function runHook(home, cwd) {
  spawnSync(process.execPath, [HOOK], {
    cwd,
    env: { ...process.env, HOME: home, USERPROFILE: home, TEMP: home, TMP: home, TMPDIR: home, CLAUDE_CONFIG_DIR: '' },
    input: JSON.stringify({ cwd, session_id: 'readers-stamp' }),
    encoding: 'utf8',
    timeout: 20000,
  });
}

// A made-up project in one mkdtemp folder, removed by the test that made it.
function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chreaders-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const JOURNAL_DIR = (root) => path.join(root, '.claude', 'coalhearth');

test('a UTF-16 journal is kept aside byte for byte and is not written over as absent', (t) => {
  const root = project(t);
  fs.mkdirSync(JOURNAL_DIR(root), { recursive: true });
  const bytes = Buffer.from('\uFEFF{"status":"in_progress"}', 'utf16le');
  fs.writeFileSync(path.join(JOURNAL_DIR(root), JOURNAL_NAME), bytes);
  const j = new HandoffJournal({ outputDirectory: '.claude/coalhearth' }, root);
  j.updateUnderLock(() => ({ status: 'in_progress', modifiedFiles: ['a.js'] }));
  const kept = fs.readFileSync(path.join(JOURNAL_DIR(root), CORRUPT_NAME));
  assert.ok(kept.equals(bytes), 'the journal bytes are the corrupt copy, whole and unchanged');
});

test('a journal with a NUL byte is kept aside whole, byte for byte', (t) => {
  const root = project(t);
  fs.mkdirSync(JOURNAL_DIR(root), { recursive: true });
  const first = Buffer.from('{"a":"x\u0000"}', 'utf8');
  fs.writeFileSync(path.join(JOURNAL_DIR(root), JOURNAL_NAME), first);
  const j = new HandoffJournal({ outputDirectory: '.claude/coalhearth' }, root);
  j.updateUnderLock(() => ({ status: 'in_progress' }));
  assert.ok(fs.readFileSync(path.join(JOURNAL_DIR(root), CORRUPT_NAME)).equals(first));
});

test('a journal saved with a UTF-8 mark reads as the same journal', (t) => {
  const root = project(t);
  const text = '{"status":"in_progress","modifiedFiles":["a.js"]}';
  fs.mkdirSync(JOURNAL_DIR(root), { recursive: true });
  const file = path.join(JOURNAL_DIR(root), JOURNAL_NAME);
  fs.writeFileSync(file, text);
  const j = new HandoffJournal({ outputDirectory: '.claude/coalhearth' }, root);
  assert.deepStrictEqual(j.load().modifiedFiles, ['a.js'], 'no mark: read');
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')]));
  assert.deepStrictEqual(j.load().modifiedFiles, ['a.js'], 'with a mark: read as the same journal');
});

test('a journal saved again with only a mark added counts as changed: the mark of a resumed session is not written', (t) => {
  const root = project(t);
  const text = Buffer.from('{"status":"in_progress","modifiedFiles":["a.js"]}');
  fs.mkdirSync(JOURNAL_DIR(root), { recursive: true });
  const file = path.join(JOURNAL_DIR(root), JOURNAL_NAME);
  fs.writeFileSync(file, text);
  const engine = new ResumeEngine({}, {}, root);
  const data = engine.detectAbortedSession();
  const marked = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), text]);
  fs.writeFileSync(file, marked);
  assert.strictEqual(engine.markResumed(data), false);
  assert.ok(fs.readFileSync(file).equals(marked), 'the saved file stays as it is');
});

for (const [name, bytes] of [
  ['UTF-16 text', Buffer.from('\uFEFF{"status":"in_progress"}', 'utf16le')],
  ['a byte that is not UTF-8', Buffer.from('{"status":"in_progress","x":"caf\xE9"}', 'latin1')],
]) {
  test(`the session start sets a journal with ${name} aside, byte for byte`, (t) => {
    const root = project(t);
    fs.mkdirSync(JOURNAL_DIR(root), { recursive: true });
    fs.writeFileSync(path.join(JOURNAL_DIR(root), JOURNAL_NAME), bytes);
    assert.strictEqual(new ResumeEngine({}, {}, root).detectAbortedSession(), null, 'nothing to resume from it');
    assert.ok(fs.readFileSync(path.join(JOURNAL_DIR(root), CORRUPT_NAME)).equals(bytes));
    assert.strictEqual(fs.existsSync(path.join(JOURNAL_DIR(root), JOURNAL_NAME)), false);
  });
}

test('a journal that is not text and cannot be set aside stays as it is, and the step writes nothing', (t) => {
  const root = project(t);
  const bytes = Buffer.from('\uFEFF{"status":"in_progress"}', 'utf16le');
  for (const name of KEPT_NAMES) fs.mkdirSync(path.join(JOURNAL_DIR(root), name), { recursive: true }); // no kept name is free
  fs.writeFileSync(path.join(JOURNAL_DIR(root), JOURNAL_NAME), bytes);
  assert.strictEqual(new HandoffJournal({}, root).updateUnderLock(() => ({ status: 'in_progress' })), false);
  assert.ok(fs.readFileSync(path.join(JOURNAL_DIR(root), JOURNAL_NAME)).equals(bytes));
});

test('a journal whose read is refused by the system stays as it is, and the step writes nothing', (t) => {
  const root = project(t);
  const text = '{"status":"in_progress"}';
  fs.mkdirSync(JOURNAL_DIR(root), { recursive: true });
  const file = path.join(JOURNAL_DIR(root), JOURNAL_NAME);
  fs.writeFileSync(file, text);
  const realOpenSync = fs.openSync;
  fs.openSync = (p, ...rest) => {
    if (path.basename(String(p)) === JOURNAL_NAME) throw Object.assign(new Error('stand-in'), { code: 'EACCES' });
    return realOpenSync(p, ...rest);
  };
  try {
    assert.strictEqual(new HandoffJournal({}, root).updateUnderLock(() => ({ status: 'in_progress', modifiedFiles: ['b.js'] })), false);
  } finally {
    fs.openSync = realOpenSync;
  }
  assert.strictEqual(fs.readFileSync(file, 'utf8'), text);
});

for (const [name, bytes] of [
  ['over the size bound', Buffer.from(JSON.stringify({ status: 'in_progress', note: 'x'.repeat(MAX_JOURNAL_BYTES) }))],
  ['that is a JSON list', Buffer.from('["one"]')],
]) {
  test(`a journal ${name} is set aside whole, and the step starts a new journal`, (t) => {
    const root = project(t);
    fs.mkdirSync(JOURNAL_DIR(root), { recursive: true });
    fs.writeFileSync(path.join(JOURNAL_DIR(root), JOURNAL_NAME), bytes);
    const j = new HandoffJournal({}, root);
    assert.strictEqual(j.updateUnderLock(() => ({ status: 'in_progress', modifiedFiles: ['b.js'] })), true);
    assert.ok(fs.readFileSync(path.join(JOURNAL_DIR(root), CORRUPT_NAME)).equals(bytes));
    assert.deepStrictEqual(j.load().modifiedFiles, ['b.js']);
  });
}

test('a task.md saved with a mark keeps its goal, and one saved with a lone CR keeps its goal and checklist', (t) => {
  const withMark = project(t);
  fs.writeFileSync(path.join(withMark, 'task.md'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('# Goal one\n- [ ] step\n', 'utf8')]));
  assert.strictEqual(buildStateSnapshot(withMark).activePlan.goal, 'Goal one');
  const lone = project(t);
  fs.writeFileSync(path.join(lone, 'task.md'), '# Goal two\r- [ ] step two\r');
  const snap = buildStateSnapshot(lone);
  assert.strictEqual(snap.activePlan.goal, 'Goal two');
  assert.strictEqual(snap.checklist.length, 1, 'the lone CR splits the checklist line too');
});

test('an AGENTS.md saved with a mark, whose heading is its first line, keeps its constraints', (t) => {
  const root = project(t);
  fs.writeFileSync(path.join(root, 'AGENTS.md'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('## Constraints\n- never x\n', 'utf8')]));
  assert.ok(JSON.stringify(buildStateSnapshot(root)).includes('never x'), 'the constraint survives the mark');
});

test('readRepoText names a file that is not UTF-8 text, and never returns replacement characters for it', (t) => {
  const root = project(t);
  const file = path.join(root, 'caf.json');
  fs.writeFileSync(file, Buffer.from([0x63, 0x61, 0x66, 0xe9]));
  assert.deepStrictEqual(readRepoText(file, root, 100), { text: null, why: 'not-utf-8' });
});

test('a task.md that is there and was not read is named in the recovery block, never as none', (t) => {
  const root = project(t);
  fs.writeFileSync(path.join(root, 'task.md'), Buffer.from([0x23, 0x20, 0xe9, 0x0a])); // "# " then a byte that is not UTF-8
  const out = new ResumeEngine({}, {}, root).generateHandoffPrompt(buildStateSnapshot(root));
  assert.ok(out.includes('NOT READ: task.md is there and was not read (not UTF-8 text)'), out);
  assert.strictEqual(out.split('NOT READ: task.md').length - 1, 3, 'the goal, the checklist and the next steps come from task.md: each says so');
  fs.writeFileSync(path.join(root, 'task.md'), '');
  assert.ok(!new ResumeEngine({}, {}, root).generateHandoffPrompt(buildStateSnapshot(root)).includes('NOT READ'), 'an empty file has nothing in it, and was read');
});

test('a journal with an object where a text or a number belongs still gives a recovery block, and that value is left empty', (t) => {
  const root = project(t);
  const odd = { toString: 1, valueOf: 1 };
  const plan = { goal: 'G', nextSteps: ['n'], constraints: ['c'] };
  const state = {
    sessionId: 's', timestamp: 't', transcriptPath: 'p', status: 'in_progress', checklist: [{ task: 'x', status: 'todo' }], modifiedFiles: ['a.js'], modifiedFilesDropped: 1,
    inFlightAgents: [{ description: 'd', subagentType: 'y', status: 'z', outcome: 'o', outputPath: 'q', spawnedAt: 'w' }], inFlightAgentsDropped: 1, unreadFiles: { 'task.md': 'denied' }, activePlan: plan,
  };
  const engine = new ResumeEngine({}, {}, root);
  const planted = [
    ...Object.keys(state).flatMap((k) => [{ ...state, [k]: odd }, { ...state, [k]: [odd] }]),
    ...Object.keys(plan).flatMap((k) => [{ ...state, activePlan: { ...plan, [k]: odd } }, { ...state, activePlan: { ...plan, [k]: [odd] } }]),
    ...Object.keys(state.inFlightAgents[0]).map((k) => ({ ...state, inFlightAgents: [{ ...state.inFlightAgents[0], [k]: odd }] })),
    { ...state, checklist: [{ task: odd, status: odd }] },
    { ...state, activePlan: {}, checklist: [], unreadFiles: { 'task.md': odd, 'AGENTS.md': [odd] } },
    { ...state, _orphanSweep: { scratch: odd, worktrees: odd } },
  ];
  for (const s of planted) assert.ok(engine.generateHandoffPrompt(s).includes('Warm-Resume'), JSON.stringify(s));
});

for (const [name, seen] of [['too large', { size: BigInt(MAX_JOURNAL_BYTES) + 1n }], ['another file', { ino: 1n, dev: 1n }]]) {
  test(`a journal that was ${name} when it was opened and is an ordinary one a moment later stays where it is`, (t) => {
    const root = project(t);
    const text = '{"status":"in_progress"}';
    fs.mkdirSync(JOURNAL_DIR(root), { recursive: true });
    const file = path.join(JOURNAL_DIR(root), JOURNAL_NAME);
    fs.writeFileSync(file, text);
    const journal = new HandoffJournal({}, root);
    const realFstat = fs.fstatSync;
    fs.fstatSync = (...args) => Object.assign(realFstat(...args), seen); // the opened file answers as another one would
    try {
      assert.strictEqual(journal.updateUnderLock(() => ({ status: 'in_progress', modifiedFiles: ['b.js'] })), false);
    } finally {
      fs.fstatSync = realFstat;
    }
    assert.strictEqual(fs.readFileSync(file, 'utf8'), text);
    assert.strictEqual(fs.existsSync(path.join(JOURNAL_DIR(root), CORRUPT_NAME)), false);
  });
}

test('a short read twice is refused as changed, never read as a smaller file', (t) => {
  const root = project(t);
  const file = path.join(root, 'a.txt');
  fs.writeFileSync(file, 'hello');
  const realReadSync = fs.readSync;
  fs.readSync = () => 0; // every read gives nothing: the file is cut short each time
  try {
    assert.strictEqual(readRepoBytes(file, root, 100).why, 'changed');
  } finally {
    fs.readSync = realReadSync;
  }
});

test('a read that comes back short once is read again, and the whole file is kept', (t) => {
  const root = project(t);
  const file = path.join(root, 'b.txt');
  fs.writeFileSync(file, 'hello');
  const realReadSync = fs.readSync;
  let calls = 0;
  fs.readSync = (...args) => (calls++ === 0 ? 0 : realReadSync(...args)); // only the first read gives nothing
  try {
    const r = readRepoBytes(file, root, 100);
    assert.strictEqual(r.why, null);
    assert.strictEqual(r.bytes.toString('utf8'), 'hello', 'the second read returns the whole file');
  } finally {
    fs.readSync = realReadSync;
  }
});

test('a config with a byte that is not UTF-8 is UNREADABLE for the hooks and the scripts alike, and its keys do not apply', async (t) => {
  const twin = await import('../scripts/lib/config-load.mjs');
  const proj = project(t);
  const home = project(t);
  const file = path.join(proj, '.claude', 'coal', 'coalhearth.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from('{"language":"th","note":"caf\xE9"}', 'latin1'));
  const lines = configNotices({ cwd: proj, home });
  assert.ok(lines.some((l) => l.startsWith('UNREADABLE: ') && l.includes('(unreadable)')), JSON.stringify(lines));
  assert.deepStrictEqual(twin.configNotices({ cwd: proj, home }), lines, 'the same lines from both');
  assert.strictEqual(loadConfig({ cwd: proj, home }).language, undefined, 'the keys of a file that is not read do not apply');
  assert.strictEqual(twin.loadMergedConfig({ cwd: proj, home }).language, undefined);
});

for (const [name, value] of [['is dated later than now', String(Date.now() + 10 * 365 * 86400000)], ['is not a finite number', 'Infinity']]) {
  test(`an update stamp that ${name} counts as no stamp, so the check is due and the stamp is written again`, (t) => {
    const home = project(t);
    const cwd = project(t);
    fs.mkdirSync(path.join(cwd, '.git'));
    const stampDir = path.join(home, '.claude', 'coal', 'coalhearth');
    fs.mkdirSync(stampDir, { recursive: true });
    const stamp = path.join(stampDir, 'update-check');
    fs.writeFileSync(stamp, value);
    runHook(home, cwd);
    const entry = Number(fs.readFileSync(stamp, 'utf8'));
    assert.ok(Number.isFinite(entry) && Math.abs(entry - Date.now()) < 60000, 'the stamp is now, got ' + fs.readFileSync(stamp, 'utf8'));
  });
}
