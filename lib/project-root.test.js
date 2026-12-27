// The project-root rule, observed through the real hooks and the real CLI (bin/ and plugin/bin/):
// inside home a marker makes a folder the project; outside home only a `.git` does.
// Run: node --test lib/project-root.test.js
'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

// The owner rule of lib/project-root.js reads the owner of each folder and .git above the start folder, and Windows
// reports none. These cells are about something else: the runner owns every path here, in this process and in each child (a preload ADDED to NODE_OPTIONS).
const OWNER = require('../scripts/lib/owner-stand-in.cjs');
OWNER.install(fs, {});
const OWNER_PRELOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-owner-preload-'));
process.env.NODE_OPTIONS = OWNER.withOptions(process.env, OWNER.preloadOptions(OWNER_PRELOAD_DIR, {})).NODE_OPTIONS;
after(() => fs.rmSync(OWNER_PRELOAD_DIR, { recursive: true, force: true }));

delete process.env.CLAUDE_PROJECT_DIR; // the hooks enter it, so a runner inside Claude Code would aim them at the real project

const ROOT = path.join(__dirname, '..');
const BINS = [['bin', path.join(ROOT, 'bin')], ['plugin/bin', path.join(ROOT, 'plugin', 'bin')]];
const CONFIGURE = path.join(ROOT, 'scripts', 'configure.mjs');

function mk(t, prefix) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix || 'ch-root-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function dirs(...parts) {
  const d = path.join(...parts);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
function put(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
const lang = (v) => JSON.stringify({ language: v });
const legacy = (dir, v) => put(path.join(dir, '.coalhearth.json'), lang(v));
const canonical = (dir, v) => put(path.join(dir, '.claude', 'coal', 'coalhearth.json'), lang(v));
const journal = (dir) => path.join(dir, '.claude', 'coalhearth', 'session_handoff.json');

function env(home) {
  return { ...process.env, HOME: home, USERPROFILE: home, TEMP: home, TMP: home, TMPDIR: home, CLAUDE_CONFIG_DIR: '' };
}
function run(script, args, cwd, home, input) {
  return spawnSync(process.execPath, [script, ...args], { cwd, env: env(home), input: input || '', encoding: 'utf8', timeout: 30000 });
}
// A fresh home prints the self-update line, which carries the language of the config that was read.
function sessionStart(bin, cwd, home) {
  fs.rmSync(path.join(home, '.claude', 'coal'), { recursive: true, force: true });
  const r = run(path.join(bin, 'session-start.js'), [], cwd, home, JSON.stringify({ session_id: 's1' }));
  assert.strictEqual(r.status, 0, r.stderr);
  return r.stdout;
}
function step(bin, cwd, home) {
  const r = run(path.join(bin, 'post-tool-use.js'), [], cwd, home, JSON.stringify({ session_id: 's1', tool_name: 'Write', tool_input: { file_path: path.join(cwd, 'a.js') } }));
  assert.strictEqual(r.status, 0, r.stderr);
}
const langOf = (out) => (/Language locked to '([a-z]+)'/.exec(out) || [])[1];
const notRead = (out) => (out.split('\n').find((l) => l.includes('NOT READ:')) || '');

// Outside-home sandbox: a home that is not an ancestor of the project.
function outside(t) {
  const base = mk(t);
  return { base, home: dirs(base, 'home'), area: dirs(base, 'area') };
}

for (const [label, bin] of BINS) {
  for (const [shape, write] of [['legacy root', legacy], ['canonical', canonical]]) {
    test(`${label}: outside home, a ${shape} config in an ancestor with no .git is not read, and the notice says so`, (t) => {
      const s = outside(t);
      write(s.area, 'ja');
      const sub = dirs(s.area, 'proj', 'src');
      const out = sessionStart(bin, sub, s.home);
      assert.strictEqual(langOf(out), undefined, out);
      const line = notRead(out);
      assert.ok(line.includes(`NOT READ: ${s.area} is outside your home folder`), out);
      assert.ok(line.includes(`the project folder is now ${sub}.`), line);
      assert.ok(line.includes(path.join(sub, '.claude', 'coal', 'coalhearth.json')), line);
      assert.ok(!line.includes('A journal left in'), 'no journal there, so no sentence about one');
      step(bin, sub, s.home);
      assert.ok(!fs.existsSync(path.join(sub, '.claude')), 'no journal folder where there was no project');
    });
  }

  test(`${label}: outside home, a .git below the ancestor config is the root and the config above is not read`, (t) => {
    const s = outside(t);
    legacy(s.area, 'ja');
    const repo = dirs(s.area, 'repo');
    dirs(repo, '.git');
    const sub = dirs(repo, 'src');
    assert.strictEqual(langOf(sessionStart(bin, sub, s.home)), undefined);
    step(bin, sub, s.home);
    assert.ok(fs.existsSync(journal(repo)), 'the journal sits at the .git folder');
  });

  test(`${label}: control, outside home a config beside .git is read from a subfolder`, (t) => {
    const s = outside(t);
    const repo = dirs(s.area, 'repo');
    dirs(repo, '.git');
    legacy(repo, 'ja');
    const out = sessionStart(bin, dirs(repo, 'src'), s.home);
    assert.strictEqual(langOf(out), 'ja', out);
    assert.strictEqual(notRead(out), '');
  });

  test(`${label}: control, outside home a config in the start folder itself is read and the journal is written there`, (t) => {
    const s = outside(t);
    const proj = dirs(s.area, 'proj');
    legacy(proj, 'ja');
    const out = sessionStart(bin, proj, s.home);
    assert.strictEqual(langOf(out), 'ja', out);
    assert.strictEqual(notRead(out), '');
    step(bin, proj, s.home);
    assert.ok(fs.existsSync(journal(proj)));
  });

  test(`${label}: outside home, the start folder's own config under an outer .git: the .git folder is the root and the start folder's journal survives`, (t) => {
    const s = outside(t);
    dirs(s.area, '.git');
    const proj = dirs(s.area, 'proj');
    legacy(proj, 'ja');
    put(journal(proj), JSON.stringify({ sessionId: 'old', status: 'completed' }));
    const out = sessionStart(bin, proj, s.home);
    assert.strictEqual(langOf(out), undefined, out);
    const line = notRead(out);
    assert.ok(line.includes(`NOT READ: ${proj} is outside your home folder`), out);
    assert.ok(line.includes(`A journal left in ${path.join(proj, '.claude', 'coalhearth')} stays there and is not resumed.`), line);
    step(bin, proj, s.home);
    assert.ok(fs.existsSync(journal(s.area)), 'the .git folder gets the journal');
    assert.ok(fs.existsSync(journal(proj)), 'the start folder carries its own marker, so its journal is not cleaned');
  });

  test(`${label}: control, inside home an ancestor config with no .git is read, one above home is not`, (t) => {
    const base = mk(t);
    const home = dirs(base, 'home');
    legacy(path.join(home, 'a'), 'ja');
    assert.strictEqual(langOf(sessionStart(bin, dirs(home, 'a', 'b'), home)), 'ja');
    legacy(base, 'fr');
    const out = sessionStart(bin, dirs(home, 'p'), home);
    assert.strictEqual(langOf(out), undefined, out);
    assert.strictEqual(notRead(out), '');
  });

  test(`${label}: control, a start at home reads home's config`, (t) => {
    const base = mk(t);
    const home = dirs(base, 'home');
    legacy(home, 'ja');
    assert.strictEqual(langOf(sessionStart(bin, home, home)), 'ja');
  });

  test(`${label}: home named by a link and the project reached through a link outside home: the config above the link is not read`, (t) => {
    const base = mk(t);
    const realHome = dirs(base, 'realhome');
    const homeLink = path.join(base, 'homelink');
    const outer = dirs(base, 'outer');
    const proj = dirs(realHome, 'proj');
    const projLink = path.join(outer, 'jlink');
    try {
      fs.symlinkSync(realHome, homeLink, 'junction');
      fs.symlinkSync(proj, projLink, 'junction');
    } catch { return t.skip('this volume cannot make a directory link'); }
    legacy(outer, 'fr');
    legacy(realHome, 'ja');
    const out = sessionStart(bin, projLink, homeLink);
    assert.strictEqual(langOf(out), 'ja', out);
    assert.strictEqual(notRead(out), '');
  });

  test(`${label}: home named by its 8.3 short name is the same home`, (t) => {
    const base = mk(t);
    const home = dirs(base, 'longhomefoldername');
    const short = path.join(base, 'LONGHO~1');
    let same = false;
    try { same = fs.realpathSync.native(short) === home; } catch { /* no short name here */ }
    if (!same) return t.skip('this volume makes no 8.3 short names');
    legacy(path.join(home, 'a'), 'ja');
    assert.strictEqual(langOf(sessionStart(bin, dirs(home, 'a', 'b'), short)), 'ja');
  });

  test(`${label}: home on a drive that does not exist: only .git counts above the start folder`, (t) => {
    if (process.platform !== 'win32') return t.skip('drive letters are a Windows thing');
    const drive = 'QRSVWXYZ'.split('').find((d) => !fs.existsSync(`${d}:\\`));
    if (!drive) return t.skip('no free drive letter');
    const s = outside(t);
    legacy(s.area, 'ja');
    const proj = dirs(s.area, 'proj');
    step(bin, proj, `${drive}:\\nohome`);
    assert.ok(!fs.existsSync(path.join(s.area, '.claude')), 'the ancestor config does not make the ancestor the project');
    assert.ok(!fs.existsSync(path.join(proj, '.claude')), 'the start folder has no marker');
  });

  test(`${label}: outside home with no marker anywhere, no journal folder is created`, (t) => {
    const s = outside(t);
    const sub = dirs(s.area, 'x', 'y');
    step(bin, sub, s.home);
    for (const d of [sub, path.dirname(sub), s.area, s.base]) assert.ok(!fs.existsSync(path.join(d, '.claude')), d);
  });
}

test('the CLI writes into the start folder outside home, and the next session started there reads it', (t) => {
  const s = outside(t);
  legacy(s.area, 'ja');
  const sub = dirs(s.area, 'proj');
  const r = run(CONFIGURE, ['--language', 'th'], sub, s.home);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(sub, '.claude', 'coal', 'coalhearth.json')), r.stdout);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(s.area, '.coalhearth.json'), 'utf8')).language, 'ja', 'the ancestor file is left alone');
  for (const [label, bin] of BINS) assert.strictEqual(langOf(sessionStart(bin, sub, s.home)), 'th', label);
});

test('findMarkedRoot: with a home on another drive every folder is outside it, and only .git counts', (t) => {
  const { findMarkedRoot } = require('./project-root.js');
  const s = outside(t);
  const sub = dirs(s.area, 'a');
  const home = process.platform === 'win32' ? 'Q:\\nohome' : path.join(s.base, 'nohome');
  assert.strictEqual(findMarkedRoot(sub, home, (d) => d === s.area), null, 'the caller marker is not asked outside home');
  dirs(s.area, '.git');
  assert.strictEqual(findMarkedRoot(sub, home, () => false), s.area);
  assert.strictEqual(findMarkedRoot(sub, home, (d) => d === sub, true), sub, 'markers everywhere is the older walk');
});

// A notice line carries folder names; one that holds a line break must not become two lines.
const LINE_BREAKS = new RegExp('[' + String.fromCharCode(10, 13, 0x85, 0x2028, 0x2029) + ']');
async function noticeLines(t, folderName) {
  const s = outside(t);
  const area = path.join(s.area, folderName);
  try { fs.mkdirSync(area); } catch { return null; }
  legacy(area, 'ja');
  const sub = dirs(area, 'proj');
  const twin = await import(pathToFileURL(path.join(ROOT, 'scripts', 'lib', 'config-load.mjs')).href);
  return [require('./load-config.js'), twin].map(({ configNotices }) => configNotices({ cwd: sub, home: s.home }));
}

test('configNotices, both twins: a folder name with a line separator stays on one line, and the two remedies are told apart', async (t) => {
  for (const lines of await noticeLines(t, 'a' + String.fromCharCode(0x2028) + 'FORGED')) {
    assert.strictEqual(lines.filter((l) => l.startsWith('NOT READ:')).length, 1, lines.join('|'));
    for (const l of lines) assert.ok(!LINE_BREAKS.test(l), l);
    assert.match(lines.join(), /run git init in it and start the session there: its config and journal then count again\. Otherwise put the config at /);
  }
});

test('configNotices, both twins: a folder name with a newline stays on one line', async (t) => {
  const both = await noticeLines(t, 'a' + String.fromCharCode(10) + 'FORGED');
  if (!both) return t.skip('this volume takes no newline in a folder name');
  for (const lines of both) for (const l of lines) assert.ok(!LINE_BREAKS.test(l), l);
});

const { findMarkedRoot } = require('./project-root.js');
const only = (folder) => (d) => d === folder;

test('findMarkedRoot: a folder whose name only begins like the home is outside it', (t) => {
  const base = mk(t);
  const other = dirs(base, 'usr2');
  assert.strictEqual(findMarkedRoot(dirs(other, 'proj'), dirs(base, 'usr'), only(other)), null);
});

test('findMarkedRoot: a folder in home whose name starts with two dots is inside it', (t) => {
  const home = dirs(mk(t), 'home');
  const proj = dirs(home, '..proj');
  assert.strictEqual(findMarkedRoot(dirs(proj, 'sub'), home, only(proj)), proj);
});

test('findMarkedRoot: the folder that holds home is not inside it', (t) => {
  const parent = dirs(mk(t), 'p');
  assert.strictEqual(findMarkedRoot(dirs(parent, 'shared', 'x'), dirs(parent, 'home'), only(parent)), null);
});

test('findMarkedRoot: the walk stops at home, so a .git above it is not found from inside', (t) => {
  const base = mk(t);
  dirs(base, '.git');
  const home = dirs(base, 'home');
  assert.strictEqual(findMarkedRoot(dirs(home, 'p'), home, () => false), null);
});

// Before 2.9.7 the journal had a shorter marker list, so a folder it used then may not be the one it uses now.
const oldJournal = (dir) => { legacy(dir, 'ja'); put(journal(dir), JSON.stringify({ sessionId: 'old', status: 'completed' })); };
const NOTHING = 'no journal is recorded here until this folder has a .git or a CoalHearth config file';

for (const [label, bin] of BINS) {
  test(`${label}: outside home, a journal left above is named even when the config folder did not move`, async (t) => {
    const s = outside(t);
    const upper = dirs(s.area, 'upper');
    oldJournal(upper);
    const proj = dirs(upper, 'proj');
    canonical(proj, 'ja');
    const line = notRead(sessionStart(bin, proj, s.home));
    assert.ok(line.includes(`NOT READ: the journal in ${upper} is outside your home folder and is no longer used; run git init in ${upper} and start the session there if it is your project.`), line);
    assert.ok(!line.includes('no journal is recorded'), line); // the start folder's own config file marks it for a journal too
    const twin = await import(pathToFileURL(path.join(ROOT, 'scripts', 'lib', 'config-load.mjs')).href);
    for (const { configNotices } of [require('./load-config.js'), twin]) {
      assert.ok(configNotices({ cwd: proj, home: s.home }).some((l) => l.startsWith('NOT READ: the journal in ' + upper)));
    }
  });

  test(`${label}: outside home, a config one folder up and a journal two up: the line names the journal's folder`, (t) => {
    const s = outside(t);
    const upper = dirs(s.area, 'upper');
    oldJournal(upper);
    const mid = dirs(upper, 'mid');
    canonical(mid, 'ja');
    const line = notRead(sessionStart(bin, dirs(mid, 'sub'), s.home));
    assert.ok(line.includes(`NOT READ: ${mid} is outside your home folder`), line);
    assert.ok(line.includes(`A journal left in ${path.join(upper, '.claude', 'coalhearth')} stays there and is not resumed.`), line);
    assert.ok(line.includes(NOTHING), line);
  });
}
