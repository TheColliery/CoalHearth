// Hermetic spawn tests: where a project's journal is, and what is kept of a journal that cannot be used.
// Run: node --test bin/journal-keep.test.js
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const { hasRootMarker } = require('../lib/project-root.js');

const START = path.join(__dirname, 'session-start.js');
const STEP = path.join(__dirname, 'post-tool-use.js');
const AG = path.join(__dirname, 'ag-pre-invocation.js');
const PROMPT = path.join(__dirname, 'user-prompt-submit.js');

const NAMES = ['session_handoff.corrupt.json', 'session_handoff.corrupt.2.json', 'session_handoff.corrupt.3.json'];
const DUE = '[CoalHearth] [self-update due]';
const RECOVERY = 'CoalHearth Warm-Resume Recovery';
const THREE_TAKEN = ' Three earlier copies are already kept beside it: move or delete one.';
const keptLine = (dir, why, name) => `[CoalHearth] The journal could not be used (${why}). It is kept as ${path.join(dir, name)}, and a new journal is recorded.`;
const leftLine = (dir, why) => `[CoalHearth] The journal ${path.join(dir, 'session_handoff.json')} could not be used (${why}) and is left as it is. No journal is recorded until it can be read or is moved away.`;

// A sandbox home with a project inside it (`.git` unless `marker` is false); the update line is off unless `update`.
function sandbox(t, { marker = true, update = false } = {}) {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-jk-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  if (!update) put(path.join(home, '.claude', '.coalhearth.json'), '{"update":{"updateMode":"off"}}');
  const cwd = path.join(home, 'p');
  fs.mkdirSync(marker ? path.join(cwd, '.git') : cwd, { recursive: true });
  return { home, cwd, dir: path.join(cwd, '.claude', 'coalhearth'), journal: path.join(cwd, '.claude', 'coalhearth', 'session_handoff.json') };
}

function put(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function run(args, cwd, home, input) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, TEMP: home, TMP: home, TMPDIR: home, CLAUDE_CONFIG_DIR: '' };
  delete env.CLAUDE_PROJECT_DIR;
  const r = spawnSync(process.execPath, args, { cwd, env, input: input || '', encoding: 'utf8', timeout: 30000 });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stderr, '');
  return r.stdout;
}

const step = (s, file, pre = [], cwd = s.cwd) => run([...pre, STEP], cwd, s.home, JSON.stringify({ session_id: 's1', tool_name: 'Write', tool_input: { file_path: path.join(cwd, file) } }));
const start = (s, pre = []) => run([...pre, START], s.cwd, s.home);
const read = (s) => JSON.parse(fs.readFileSync(s.journal, 'utf8'));
const kept = (s) => NAMES.filter((n) => fs.existsSync(path.join(s.dir, n)));
const same = (file, bytes) => assert.ok(fs.readFileSync(file).equals(Buffer.from(bytes)), `${path.basename(file)} holds the bytes it held`);

// The first read of the journal in the child is refused by the system.
function refuseOneRead(s) {
  const pre = path.join(s.home, 'refuse-one-read.js');
  put(pre, "const fs = require('node:fs'); const path = require('node:path'); const open = fs.openSync; let left = 1;\n"
    + "fs.openSync = function (p, ...rest) { if (left && typeof p === 'string' && path.basename(p) === 'session_handoff.json') { left -= 1; throw Object.assign(new Error('refused'), { code: 'EACCES' }); } return open.call(this, p, ...rest); };\n");
  return ['--require', pre];
}

const UNUSABLE = [
  ['nested past the bound', '{"status":"in_progress","a":[[[[[[[[[[1]]]]]]]]]]}', 'not valid JSON'],
  ['not JSON', '{ not json', 'not valid JSON'],
  ['a list', '["in_progress"]', 'not a journal'],
];

for (const above of [true, false]) {
  test(`a project whose config moves to .claude/coal keeps its journal (${above ? 'a repository above' : 'no repository above'})`, (t) => {
    const s = sandbox(t, { marker: false });
    const cwd = above ? path.join(s.home, 'repo', 'p') : s.cwd;
    if (above) fs.mkdirSync(path.join(s.home, 'repo', '.git'), { recursive: true });
    const p = { ...s, cwd, dir: path.join(cwd, '.claude', 'coalhearth'), journal: path.join(cwd, '.claude', 'coalhearth', 'session_handoff.json') };
    put(path.join(cwd, '.coalhearth.json'), '{}');
    step(p, 'a.txt');
    put(path.join(cwd, '.claude', 'coal', 'coalhearth.json'), '{}');
    fs.rmSync(path.join(cwd, '.coalhearth.json'));
    const out = start(p);
    assert.ok(out.includes(RECOVERY) && out.includes('- a.txt'), out);
    step(p, 'b.txt');
    assert.deepStrictEqual(read(p).modifiedFiles, ['a.txt', 'b.txt']);
  });
}

test('a journal over 4 MiB is kept whole beside a new one at the next step', (t) => {
  const s = sandbox(t);
  const big = Buffer.alloc(4 * 1024 * 1024 + 1, 'x');
  put(s.journal, big);
  step(s, 'a.txt');
  assert.deepStrictEqual(kept(s), [NAMES[0]]);
  same(path.join(s.dir, NAMES[0]), big);
  assert.deepStrictEqual(read(s).modifiedFiles, ['a.txt']);
});

test('a journal the system refuses to read at that moment is still there afterwards, byte for byte', (t) => {
  const s = sandbox(t);
  const bytes = JSON.stringify({ status: 'in_progress', sessionId: 's1', modifiedFiles: ['old.txt'] });
  put(s.journal, bytes);
  step(s, 'a.txt', refuseOneRead(s));
  same(s.journal, bytes);
  assert.deepStrictEqual(kept(s), []);
});

for (const [label, bytes] of UNUSABLE) {
  test(`a journal that is ${label} stays as it is while no kept name is free`, (t) => {
    const s = sandbox(t);
    for (const n of NAMES) fs.mkdirSync(path.join(s.dir, n), { recursive: true });
    put(s.journal, bytes);
    const before = fs.readdirSync(s.dir).filter((n) => n !== '.gitignore').sort();
    step(s, 'a.txt');
    same(s.journal, bytes);
    assert.deepStrictEqual(fs.readdirSync(s.dir).filter((n) => n !== '.gitignore').sort(), before);
  });

  test(`a journal that is ${label} is kept beside a new one, at a step and at a session start`, (t) => {
    for (const act of [(s) => step(s, 'a.txt'), (s) => start(s)]) {
      const s = sandbox(t);
      put(s.journal, bytes);
      act(s);
      same(path.join(s.dir, NAMES[0]), bytes);
      if (fs.existsSync(s.journal)) assert.deepStrictEqual(read(s).modifiedFiles, ['a.txt']);
    }
  });
}

test('each kept copy stays, the same bytes take one name, and a fourth leaves the journal where it is', (t) => {
  const s = sandbox(t);
  const give = (bytes) => { put(s.journal, bytes); step(s, 'a.txt'); };
  give('one {');
  give('one {');
  assert.deepStrictEqual(kept(s), [NAMES[0]]);
  give('two {');
  give('three {');
  assert.deepStrictEqual(kept(s), NAMES);
  NAMES.forEach((n, i) => same(path.join(s.dir, n), ['one {', 'two {', 'three {'][i]));
  give('four {');
  same(s.journal, 'four {');
  NAMES.forEach((n, i) => same(path.join(s.dir, n), ['one {', 'two {', 'three {'][i]));
});

// The child's file system answers as if the first kept name were a link to the journal.
function answerAsLink(s) {
  const pre = path.join(s.home, 'answer-as-link.js');
  put(pre, "const fs = require('node:fs'); const linked = (p) => String(p).endsWith('session_handoff.corrupt.json'); const to = (p) => String(p).replace('corrupt.', '');\n"
    + "const lstat = fs.lstatSync; const open = fs.openSync; const real = fs.realpathSync.native;\n"
    + "fs.lstatSync = function (p, ...rest) { const st = lstat.call(this, p, ...rest); if (linked(p)) { st.isSymbolicLink = () => true; st.isFile = () => false; } return st; };\n"
    + "fs.realpathSync.native = (p, ...rest) => real(linked(p) ? to(p) : p, ...rest);\n"
    + "fs.openSync = function (p, flags, ...rest) { return open.call(this, linked(p) && typeof flags === 'number' ? to(p) : p, flags, ...rest); };\n");
  return ['--require', pre];
}

const ACTS = [['a step', (s, pre) => step(s, 'a.txt', pre)], ['a session start', (s, pre) => start(s, pre)]];
const LINKED = '{ not json';

for (const [label, act] of ACTS) {
  test(`a link at a kept name is not a kept copy, at ${label}`, (t) => {
    const s = sandbox(t);
    put(s.journal, LINKED);
    try {
      fs.symlinkSync('session_handoff.json', path.join(s.dir, NAMES[0]), 'file');
    } catch (err) {
      t.skip('file links are not permitted on this volume (' + err.code + ')');
      return;
    }
    act(s, []);
    same(path.join(s.dir, NAMES[1]), LINKED);
  });

  test(`a link at a kept name is not a kept copy, at ${label} (the file system answers as a link)`, (t) => {
    const s = sandbox(t);
    put(s.journal, LINKED);
    put(path.join(s.dir, NAMES[0]), 'held by the link');
    act(s, answerAsLink(s));
    same(path.join(s.dir, NAMES[1]), LINKED);
  });

  test(`with a hard link at a kept name, the journal's bytes stand under a name after ${label}`, (t) => {
    const s = sandbox(t);
    put(s.journal, LINKED);
    fs.linkSync(s.journal, path.join(s.dir, NAMES[0]));
    act(s, []);
    const holds = [s.journal, ...NAMES.map((n) => path.join(s.dir, n))].filter((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8') === LINKED);
    assert.ok(holds.length > 0, 'the bytes stand under a name');
  });
}

test('a prompt leaves a journal that cannot be used where it is, and the next session start says it', (t) => {
  const s = sandbox(t);
  put(s.journal, '{ not json');
  assert.strictEqual(run([PROMPT], s.cwd, s.home, JSON.stringify({ session_id: 's1', prompt: 'x', cwd: s.cwd })), '');
  same(s.journal, '{ not json');
  assert.deepStrictEqual(kept(s), []);
  assert.strictEqual(start(s).trim(), keptLine(s.dir, 'not valid JSON', NAMES[0]));
});

for (const [label, bytes, why] of UNUSABLE) {
  test(`the session start says once where a journal that is ${label} is kept`, (t) => {
    const s = sandbox(t);
    put(s.journal, bytes);
    assert.strictEqual(start(s).trim(), keptLine(s.dir, why, NAMES[0]));
    assert.strictEqual(start(s), '');
  });
}

test('the line rides with the recovery block after a step kept the journal, and only once', (t) => {
  const s = sandbox(t);
  put(s.journal, '{ not json');
  step(s, 'a.txt');
  step(s, 'b.txt');
  const out = start(s);
  assert.ok(out.includes(RECOVERY), out);
  assert.strictEqual(out.split(keptLine(s.dir, 'not valid JSON', NAMES[0])).length, 2, out);
  assert.ok(!start(s).includes('could not be used'));
});

test('the line also goes out when the recovery block is switched off', (t) => {
  const s = sandbox(t);
  put(path.join(s.home, '.claude', '.coalhearth.json'), '{"update":{"updateMode":"off"},"recovery":{"autoInjectPrompt":false}}');
  put(s.journal, '{ not json');
  step(s, 'a.txt');
  assert.strictEqual(start(s).trim(), keptLine(s.dir, 'not valid JSON', NAMES[0]));
  assert.strictEqual(start(s), '');
});

test('the line rides with the update line', (t) => {
  const s = sandbox(t, { update: true });
  put(s.journal, '{ not json');
  const out = start(s);
  assert.ok(out.startsWith(DUE) && out.includes(keptLine(s.dir, 'not valid JSON', NAMES[0])), out);
  assert.strictEqual(out.split('could not be used').length, 2, out);
});

test('the session start says that a journal it could not keep is left as it is', (t) => {
  const s = sandbox(t);
  put(s.journal, '{"status":"in_progress"}');
  assert.strictEqual(start(s, refuseOneRead(s)).trim(), leftLine(s.dir, 'permission denied'));
  same(s.journal, '{"status":"in_progress"}');
});

test('the session start says that all three kept names are taken', (t) => {
  const s = sandbox(t);
  for (const n of NAMES) fs.mkdirSync(path.join(s.dir, n), { recursive: true });
  put(s.journal, '["x"]');
  assert.strictEqual(start(s).trim(), leftLine(s.dir, 'not a journal') + THREE_TAKEN);
  same(s.journal, '["x"]');
});

test('the Antigravity adapter prints the same line', (t) => {
  const s = sandbox(t);
  put(s.journal, '{ not json');
  const out = run([AG, 'PreInvocation'], s.cwd, s.home, JSON.stringify({ conversationId: 'c1', workspacePaths: [s.cwd] }));
  assert.strictEqual(JSON.parse(out).injectSteps[0].ephemeralMessage, keptLine(s.dir, 'not valid JSON', NAMES[0]));
});

test('a journal folder in a subfolder of a project is left whole', (t) => {
  const s = sandbox(t);
  const sub = path.join(s.cwd, 'sub');
  const stray = path.join(sub, '.claude', 'coalhearth');
  put(path.join(stray, 'session_handoff.json'), '{"status":"completed"}');
  put(path.join(stray, '.gitignore'), '*\n');
  step(s, 'a.txt', [], sub);
  same(path.join(stray, 'session_handoff.json'), '{"status":"completed"}');
  same(path.join(stray, '.gitignore'), '*\n');
});

for (const agent of ['.claude', '.agents', '.gemini']) {
  test(`a folder with only ${agent}/coal/coalhearth.json is a project; a folder of that name is not`, (t) => {
    const s = sandbox(t, { marker: false });
    fs.mkdirSync(path.join(s.cwd, agent, 'coal', 'coalhearth.json'), { recursive: true });
    assert.strictEqual(hasRootMarker(s.cwd), false);
    fs.rmdirSync(path.join(s.cwd, agent, 'coal', 'coalhearth.json'));
    put(path.join(s.cwd, agent, 'coal', 'coalhearth.json'), '{}');
    assert.strictEqual(hasRootMarker(s.cwd), true);
  });
}
