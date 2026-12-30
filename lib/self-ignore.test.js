// Run: node --test lib/self-ignore.test.js
// The self-ignore file of the journal folder. A .gitignore the tool did not write is never moved, renamed, removed or
// written over; beside one that does not surely keep the folder out of git no journal is recorded, and the start says so.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { containedOutputDir, selfIgnoreWarning } = require('./contained-dir.js');
const { KEPT_NAMES } = require('./handoff-journal.js');

const BIN = path.join(__dirname, '..', 'bin');
const TIMEOUT_MS = 20000;
const WARNING = '[CoalHearth] No journal is recorded in this project: .claude/coalhearth/.gitignore is not a plain file that surely keeps that whole folder out of git. Make it a plain UTF-8 file of at most 4,096 bytes with * (a single star) as its last line, or remove it and the tool writes its own.';
const READ_ONLY = 'The journal was only read, not marked';
const BLOCK = 'Warm-Resume';

const mk = () => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-si-')));
const count = (text, part) => text.split(part).length - 1;

// A project with a .git marker and a home of its own, both removed when the test ends.
function project(t) {
  const root = mk();
  const home = mk();
  fs.mkdirSync(path.join(root, '.git'));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  });
  const dir = path.join(root, '.claude', 'coalhearth');
  return { root, home, dir, gi: path.join(dir, '.gitignore'), journal: path.join(dir, 'session_handoff.json') };
}

function folder(p) {
  fs.mkdirSync(p.dir, { recursive: true });
  return p;
}

const envFor = (home) => ({ ...process.env, USERPROFILE: home, HOME: home, TEMP: home, TMP: home, TMPDIR: home, CLAUDE_CONFIG_DIR: '' });

function stepInput(p, file) {
  return JSON.stringify({ session_id: 'S', tool_name: 'Write', tool_input: { file_path: path.join(p.root, file) } });
}

// One real tool-call hook.
function hook(p, file, flags = []) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [...flags, path.join(BIN, 'post-tool-use.js')], { cwd: p.root, env: envFor(p.home) });
    const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
    child.on('close', () => { clearTimeout(timer); resolve(); });
    child.stdin.end(stepInput(p, file));
  });
}

// One real session start: what it prints.
function start(p, bin = 'session-start.js') {
  const input = JSON.stringify({ session_id: 'N', conversationId: 'c-' + path.basename(p.root) + Math.random(), cwd: p.root });
  const out = spawnSync(process.execPath, [path.join(BIN, bin)], { cwd: p.root, env: envFor(p.home), input, encoding: 'utf8', timeout: TIMEOUT_MS });
  assert.strictEqual(out.status, 0, 'the hook exits 0');
  return out.stdout || '';
}

const steps = (p) => (fs.existsSync(p.journal) ? JSON.parse(fs.readFileSync(p.journal, 'utf8')).modifiedFiles.length : 0);
const listing = (p) => fs.readdirSync(p.dir).sort().join(',');
const ten = (p, flags) => Promise.all(Array.from({ length: 10 }, (_, i) => hook(p, `f${i}.js`, flags)));

// Ten hooks at once, each telling whether the folder was ready for it. On a busy machine the journal's lock may let a step
// go (it waits half a second), so the folder is what is counted here, not the steps.
async function tenAsked(p, more = '') {
  const log = path.join(p.home, 'asked.txt');
  const preload = path.join(p.home, 'asked.js');
  fs.writeFileSync(preload, `${more}const c = require(${JSON.stringify(path.join(__dirname, 'contained-dir.js'))});
const real = c.containedOutputDir;
c.containedOutputDir = (...args) => { const dir = real(...args); require('node:fs').appendFileSync(${JSON.stringify(log)}, dir ? 'y' : 'n'); return dir; };
`);
  await ten(p, ['--require', preload]);
  return fs.readFileSync(log, 'utf8');
}

// What stands at the name, as something to compare: its kind and its bytes.
function standing(gi) {
  const st = fs.lstatSync(gi);
  if (st.isDirectory()) return 'directory';
  if (st.isSymbolicLink()) return 'link:' + fs.readlinkSync(gi);
  return 'file:' + fs.readFileSync(gi).toString('hex');
}

const KINDS = {
  'a file that lets something in': (gi) => fs.writeFileSync(gi, '!*\n# mine'),
  'an empty file': (gi) => fs.writeFileSync(gi, ''),
  'a file over 4,096 bytes': (gi) => fs.writeFileSync(gi, '#'.repeat(4096) + '\n*\n'),
  'a directory': (gi) => fs.mkdirSync(gi),
  'a link': (gi) => {
    const target = path.join(path.dirname(gi), 'target.txt');
    fs.writeFileSync(target, '*\n');
    fs.symlinkSync(target, gi);
  },
  'a link to nothing': (gi) => fs.symlinkSync(path.join(path.dirname(gi), 'gone'), gi, 'junction'),
  'a FIFO': (gi) => {
    const made = spawnSync('mkfifo', [gi], { timeout: 5000 });
    if (made.status !== 0 || !fs.lstatSync(gi).isFIFO()) throw new Error('no FIFO here');
  },
};

const WAYS_OUT = {
  'a * last line': (gi) => { fs.rmSync(gi, { recursive: true, force: true }); fs.writeFileSync(gi, '!keep\n*\n'); },
  'removing the file': (gi) => fs.rmSync(gi, { recursive: true, force: true }),
};

for (const [kind, make] of Object.entries(KINDS)) {
  for (const [way, mend] of Object.entries(WAYS_OUT)) {
    test(`${kind} stays as it is, each start says so, and ${way} brings the journal back`, async (t) => {
      const p = folder(project(t));
      try {
        make(p.gi);
      } catch (_) {
        t.skip(`${kind} cannot be made on this box`);
        return;
      }
      const before = kind === 'a FIFO' ? 'fifo' : standing(p.gi);
      const names = listing(p);
      await hook(p, 'a.js');
      assert.strictEqual(count(start(p), WARNING), 1, 'the first start says it');
      assert.strictEqual(count(start(p), WARNING), 1, 'so does the next');
      assert.strictEqual(kind === 'a FIFO' ? 'fifo' : standing(p.gi), before, 'untouched');
      assert.strictEqual(listing(p), names, 'no file appears');
      mend(p.gi);
      await hook(p, 'b.js');
      assert.strictEqual(steps(p), 1, 'the step is recorded again');
      assert.strictEqual(count(start(p), WARNING), 0, 'the warning is gone');
    });
  }
}

test('ten hooks at once beside a file that lets something in: it stands, and no file appears', async (t) => {
  const p = folder(project(t));
  fs.writeFileSync(p.gi, '!*\n# mine');
  await ten(p);
  assert.strictEqual(fs.readFileSync(p.gi, 'utf8'), '!*\n# mine');
  assert.strictEqual(listing(p), '.gitignore');
});

test('ten hooks at once in a new project each find the folder ready', async (t) => {
  for (let round = 0; round < 3; round++) {
    const p = project(t);
    assert.match(await tenAsked(p), /^y{10,}$/, `round ${round}`);
    assert.ok(steps(p) > 0, 'control: the journal is written');
    assert.strictEqual(fs.readFileSync(p.gi, 'utf8'), '*\n');
  }
});

test('ten hooks at once in a new project, links refused, each find the folder ready', async (t) => {
  const p = project(t);
  assert.match(await tenAsked(p, 'require("node:fs").linkSync = () => { const e = new Error("no links"); e.code = "EPERM"; throw e; };\n'), /^y{10,}$/);
  assert.strictEqual(listing(p).includes('.tmp'), false, 'no temp is left');
});

test('a file that comes back between two hooks stands, no step follows it, and the next start says so', async (t) => {
  const p = project(t);
  await hook(p, 'a.js');
  fs.writeFileSync(p.gi, '!*\n');
  await hook(p, 'b.js');
  assert.strictEqual(steps(p), 1, 'no step after it');
  assert.strictEqual(fs.readFileSync(p.gi, 'utf8'), '!*\n');
  assert.strictEqual(count(start(p), WARNING), 1);
  fs.rmSync(p.gi);
  await hook(p, 'c.js');
  assert.strictEqual(steps(p), 2);
});

test('a journal from before is read at the start while the folder is refused, unchanged, then marked after the way out', async (t) => {
  const p = project(t);
  await hook(p, 'before.js');
  fs.writeFileSync(p.gi, '!*\n');
  const bytes = fs.readFileSync(p.journal, 'utf8');
  for (let i = 0; i < 2; i++) {
    const out = start(p);
    assert.strictEqual(count(out, WARNING), 1);
    assert.ok(out.includes(BLOCK) && out.includes('before.js'), 'the recovery block comes');
    assert.ok(out.indexOf(WARNING) < out.indexOf(BLOCK), 'the warning stands before it');
    assert.strictEqual(count(out, READ_ONLY), 1);
    assert.strictEqual(fs.readFileSync(p.journal, 'utf8'), bytes, 'not marked');
  }
  fs.writeFileSync(p.gi, '*\n');
  const out = start(p);
  assert.ok(out.includes(BLOCK), 'read once more');
  assert.strictEqual(count(out, WARNING) + count(out, READ_ONLY), 0);
  assert.strictEqual(JSON.parse(fs.readFileSync(p.journal, 'utf8')).status, 'resumed', 'and marked');
});

test('a journal that cannot be used is left alone and not spoken of while the folder is refused', (t) => {
  const p = folder(project(t));
  fs.writeFileSync(p.gi, '!*\n');
  fs.writeFileSync(p.journal, 'not json');
  const out = start(p);
  assert.strictEqual(count(out, WARNING), 1);
  assert.strictEqual(count(out, 'could not be used'), 0);
  assert.strictEqual(fs.readFileSync(p.journal, 'utf8'), 'not json');
  assert.strictEqual(listing(p), '.gitignore,session_handoff.json');
});

test('a start with the folder refused leaves every file of it, an orphan the registry names too', async (t) => {
  const p = project(t);
  await hook(p, 'a.js');
  const orphan = path.join(p.dir, 'scratch', 'probe_x.js');
  fs.mkdirSync(path.dirname(orphan), { recursive: true });
  fs.writeFileSync(orphan, '1');
  const registry = path.join(p.home, '.claude', 'coal', 'coalhearth', 'owned-artifacts.json');
  fs.mkdirSync(path.dirname(registry), { recursive: true });
  fs.writeFileSync(registry, JSON.stringify([orphan]));
  fs.writeFileSync(p.gi, '!*\n');
  const names = listing(p);
  const bytes = fs.readFileSync(p.journal, 'utf8');
  start(p);
  assert.strictEqual(listing(p), names);
  assert.strictEqual(fs.readFileSync(p.journal, 'utf8'), bytes);
  assert.ok(fs.existsSync(orphan), 'the orphan stays');
  fs.writeFileSync(p.gi, '*\n');
  start(p);
  assert.ok(!fs.existsSync(orphan), 'control: a start that can mark sweeps it');
});

test('the Antigravity start says the warning and the block in one output', async (t) => {
  const p = project(t);
  await hook(p, 'before.js');
  fs.writeFileSync(p.gi, '!*\n');
  const lines = start(p, 'ag-pre-invocation.js').trim().split('\n');
  assert.strictEqual(lines.length, 1, 'one object');
  const said = JSON.parse(lines[0]).injectSteps[0].ephemeralMessage;
  assert.ok(said.startsWith(WARNING), 'the warning first');
  assert.ok(said.includes(BLOCK) && said.includes(READ_ONLY), 'then the block');
});

test('a journal whose kept entry has a reason that is no string does not silence the session start', (t) => {
  const p = folder(project(t));
  const journal = { sessionId: 'old', status: 'in_progress', modifiedFiles: ['a.js'], keptAside: [{ file: KEPT_NAMES[0], why: { toString: 1, valueOf: 1 } }] };
  fs.writeFileSync(p.journal, JSON.stringify(journal));
  assert.ok(start(p).includes('a.js'), 'the recovery block is printed');
});

// The in-process cells: one function of a module is replaced until the test ends.
function swapFn(t, target, name, make) {
  const real = target[name];
  target[name] = make(real);
  t.after(() => { target[name] = real; });
}

const refuse = (code) => Object.assign(new Error(code), { code });
const noLinks = (t) => swapFn(t, fs, 'linkSync', () => () => { throw refuse('EPERM'); });

test('an absent name that gets the tool\'s own file from another step keeps the folder in use', (t) => {
  const p = folder(project(t));
  swapFn(t, fs, 'linkSync', (real) => function (from, to) {
    if (to === p.gi && !fs.existsSync(p.gi)) fs.writeFileSync(p.gi, '*\n');
    return real.call(this, from, to);
  });
  assert.strictEqual(containedOutputDir(undefined, p.root), p.dir);
});

test('a save that lands at the moment of placing stands', (t) => {
  const p = folder(project(t));
  let saved = false;
  for (const fn of ['linkSync', 'renameSync']) {
    swapFn(t, fs, fn, (real) => function (from, to) {
      if (!saved && to === p.gi) { saved = true; fs.writeFileSync(p.gi, '!*\n# saved\n'); }
      return real.call(this, from, to);
    });
  }
  assert.strictEqual(containedOutputDir(undefined, p.root), null);
  assert.ok(saved, 'the save landed');
  assert.strictEqual(fs.readFileSync(p.gi, 'utf8'), '!*\n# saved\n');
});

test('links refused: a save that lands at the moment of the create stands', (t) => {
  const p = folder(project(t));
  noLinks(t);
  let saved = false;
  swapFn(t, fs, 'openSync', (real) => function (file, flags, ...rest) {
    if (!saved && file === p.gi && typeof flags === 'string' && flags.startsWith('w')) { saved = true; fs.writeFileSync(p.gi, '!*\n# saved\n'); }
    return real.call(this, file, flags, ...rest);
  });
  assert.strictEqual(containedOutputDir(undefined, p.root), null);
  assert.ok(saved, 'the save landed');
  assert.strictEqual(fs.readFileSync(p.gi, 'utf8'), '!*\n# saved\n');
});

test('a write that fails after the exclusive create refuses the folder', (t) => {
  const p = folder(project(t));
  noLinks(t);
  swapFn(t, fs, 'writeFileSync', (real) => function (file, ...rest) {
    if (typeof file === 'number') throw refuse('ENOSPC');
    return real.call(this, file, ...rest);
  });
  assert.strictEqual(containedOutputDir(undefined, p.root), null);
  assert.strictEqual(selfIgnoreWarning(), WARNING);
  assert.strictEqual(fs.readFileSync(p.gi, 'utf8'), '');
});

test('where neither a link nor a create can be made and no file stands, the folder is used', (t) => {
  const p = folder(project(t));
  noLinks(t);
  swapFn(t, fs, 'openSync', (real) => function (file, flags, ...rest) {
    if (file === p.gi && flags === 'wx') throw refuse('EACCES');
    return real.call(this, file, flags, ...rest);
  });
  assert.strictEqual(containedOutputDir(undefined, p.root), p.dir);
  assert.ok(!fs.existsSync(p.gi));
});

test('where no temp can be written, nothing is made at the name and the folder is used', (t) => {
  const p = folder(project(t));
  swapFn(t, fs, 'writeFileSync', (real) => function (file, ...rest) {
    if (typeof file === 'number' || path.basename(String(file)).startsWith('.gitignore.')) throw refuse('ENOSPC');
    return real.call(this, file, ...rest);
  });
  assert.strictEqual(containedOutputDir(undefined, p.root), p.dir);
  assert.ok(!fs.existsSync(p.gi));
});

// A clock that jumps a second at each reading.
function jumpingClock(t) {
  let now = 0;
  swapFn(t, performance, 'now', () => () => (now += 1000));
}

test('the clock runs out over a standing file that is not good: the warning comes, after one look', (t) => {
  const p = folder(project(t));
  fs.writeFileSync(p.gi, '!*\n');
  jumpingClock(t);
  let looks = 0;
  swapFn(t, fs, 'openSync', (real) => function (file, ...rest) {
    if (file === p.gi) looks++;
    return real.call(this, file, ...rest);
  });
  assert.strictEqual(containedOutputDir(undefined, p.root), null);
  assert.strictEqual(looks, 1);
  assert.strictEqual(selfIgnoreWarning(), WARNING);
});

test('after a name that turned up one more look follows, whatever the clock says', (t) => {
  const p = folder(project(t));
  jumpingClock(t);
  let first = true;
  swapFn(t, fs, 'linkSync', (real) => function (from, to) {
    if (first) { first = false; throw refuse('EEXIST'); }
    return real.call(this, from, to);
  });
  assert.strictEqual(containedOutputDir(undefined, p.root), p.dir);
});

test('a loop that ends on a name reported taken says nothing of the file', (t) => {
  const p = folder(project(t));
  swapFn(t, fs, 'linkSync', () => () => { throw refuse('EEXIST'); });
  assert.strictEqual(containedOutputDir(undefined, p.root), null);
  assert.strictEqual(selfIgnoreWarning(), null);
});
