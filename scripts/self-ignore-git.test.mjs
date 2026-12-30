// Run: node --test scripts/self-ignore-git.test.mjs
// Rule 1 texts beside git's own answer: each text the tool reads as its own file keeps the folder out of git,
// is used by the tool, and is left as it is.
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { gitEnv } from './lib/git-env.mjs';

const require = createRequire(import.meta.url);
const { containedOutputDir } = require('../lib/contained-dir.js');

const TIMEOUT_MS = 20000;
const TEXTS = ['*\n', '*', '*\r\n', '* \n', '\ufeff*\n', '# mine\n*\n', '!keep\n*\n'];

function mk() {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-sig-')));
}

test('W8: each text the tool reads as its own file keeps the folder out of git, is used, and is left as it is', () => {
  const mismatches = [];
  for (const text of TEXTS) {
    const root = mk();
    try {
      const git = (args) => spawnSync('git', ['-c', 'gc.auto=0', '-c', 'maintenance.auto=false', ...args], { cwd: root, env: gitEnv(path.dirname(root)), encoding: 'utf8', timeout: TIMEOUT_MS });
      assert.strictEqual(git(['init', '-q']).status, 0, 'a fixture repository can be made');
      const dir = path.join(root, '.claude', 'coalhearth');
      fs.mkdirSync(dir, { recursive: true });
      const gi = path.join(dir, '.gitignore');
      fs.writeFileSync(gi, text);
      const ignored = git(['check-ignore', '-q', '.claude/coalhearth/session_handoff.json']).status === 0;
      const used = containedOutputDir(undefined, root) === dir;
      const left = fs.readFileSync(gi, 'utf8') === text;
      if (!ignored || !used || !left) {
        mismatches.push(`${JSON.stringify(text)}: git ignored=${ignored}, folder used=${used}, bytes left as they were=${left}`);
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
  assert.deepStrictEqual(mismatches, [], 'every text is kept as it is, used by the tool, and ignored by git');
});

// Texts the tool does not read as keeping the folder out. Git's own answer is kept beside each in the message.
const OTHER_TEXTS = ['*\t\n', '*\u00a0\n', '*\r\r\n', 'a\r*\rb\n', '*\n!*.json\n'];

test('W8b: a text with a tab, a no-break space, a second CR, lone CRs or a "!" line after the star refuses the folder and stays', () => {
  const wrong = [];
  for (const text of OTHER_TEXTS) {
    const root = mk();
    try {
      const git = (args) => spawnSync('git', ['-c', 'gc.auto=0', '-c', 'maintenance.auto=false', ...args], { cwd: root, env: gitEnv(path.dirname(root)), encoding: 'utf8', timeout: TIMEOUT_MS });
      assert.strictEqual(git(['init', '-q']).status, 0, 'a fixture repository can be made');
      const dir = path.join(root, '.claude', 'coalhearth');
      fs.mkdirSync(dir, { recursive: true });
      const gi = path.join(dir, '.gitignore');
      fs.writeFileSync(gi, text);
      const ignored = git(['check-ignore', '-q', '.claude/coalhearth/session_handoff.json']).status === 0;
      const refused = containedOutputDir(undefined, root) === null;
      if (!refused || fs.readFileSync(gi, 'utf8') !== text) wrong.push(`${JSON.stringify(text)}: refused=${refused}, git ignored=${ignored}`);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
  assert.deepStrictEqual(wrong, [], 'each is refused and left as it is');
});
