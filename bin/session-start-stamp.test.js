// Run: node --test bin/session-start-stamp.test.js
// The update stamp is replaced through a temp and a rename, never written in place. A hard link at the stamp's
// name is the observable: an in-place write changes the bytes of the file the link names, a rename replaces the entry and
// leaves that file alone. (An interrupted write is the same property: the old stamp is replaced whole or not at all.)
// Each test spawns the real hook with HOME sandboxed (hooks-safety.md section 7).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

delete process.env.CLAUDE_PROJECT_DIR; // the hooks enter it: a runner inside Claude Code would aim them at the real project

const HOOK = path.join(__dirname, 'session-start.js');

function mk(prefix) {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

test('the update stamp is replaced by rename: a hard link at its name leaves the file it names untouched', (t) => {
  const home = mk('coalhearth-ssst-home-');
  const outside = mk('coalhearth-ssst-out-');
  const cwd = mk('coalhearth-ssst-cwd-');
  try {
    fs.mkdirSync(path.join(cwd, '.git'));
    const victim = path.join(outside, 'victim.txt');
    fs.writeFileSync(victim, 'OUTSIDE');
    const stampDir = path.join(home, '.claude', 'coal', 'coalhearth');
    fs.mkdirSync(stampDir, { recursive: true });
    const stamp = path.join(stampDir, 'update-check');
    try { fs.linkSync(victim, stamp); } catch { t.skip('hard links not permitted on this volume (' + process.platform + ')'); return; }
    spawnSync(process.execPath, [HOOK], {
      cwd,
      env: { ...process.env, HOME: home, USERPROFILE: home, TEMP: home, TMP: home, TMPDIR: home, CLAUDE_CONFIG_DIR: '' },
      input: JSON.stringify({ cwd, session_id: 'ss-stamp' }),
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(fs.readFileSync(victim, 'utf8'), 'OUTSIDE', 'the file the stamp name was linked to is never written through');
    const entry = fs.readFileSync(stamp, 'utf8');
    assert.ok(Number(entry) > 0, 'the stamp itself holds this run\'s timestamp: ' + JSON.stringify(entry));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});
