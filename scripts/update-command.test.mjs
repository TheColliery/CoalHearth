// The update command's first step, as the two command files carry it. The wording is held
// here word for word, so a change to the step is a change to this file as well.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STEP_ONE = ["1. **Check.** Read the newest published version from the repository's GitHub releases page or API. If only git is at hand, change to your home folder first and, only if that worked, run `git ls-remote --refs --tags --sort=-v:refname https://github.com/TheColliery/CoalHearth.git` there, in the same shell call. Never run it from the folder of the project you are working in.","   Compare the newest `vX.Y.Z` with the `version` in the installed plugin's own `.claude-plugin/plugin.json` (the plugin's folder, never the project's)."].join('\n');
const FILES = ['commands/update.md', 'plugin/commands/update.md'];
const OPENING = "Kind-1 self-update — the **agent** verifies (online), the **hook** only schedules (it never networks). With no network, say so, name the update command for later, and leave out steps 1 and 2; step 3 needs no network. Never assume git or a network exists.";

// The step runs from its first line up to the line that opens step two.
function stepOne(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((line) => line.startsWith('1. **Check.** '));
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && !lines[end].startsWith('2. ')) end += 1;
  return lines.slice(start, end).join('\n').replace(/\n+$/, '');
}

for (const rel of FILES) {
  test(`the update command's first step reads as written here (${rel})`, () => {
    const text = fs.readFileSync(path.join(REPO, rel), 'utf8');
    assert.equal(stepOne(text), STEP_ONE);
  });

  test(`the update command's opening line reads as written here (${rel})`, () => {
    const text = fs.readFileSync(path.join(REPO, rel), 'utf8');
    assert.ok(text.replace(/\r\n/g, '\n').split('\n').includes(OPENING), 'opening line differs');
  });

  test(`the update command has no second check step (${rel})`, () => {
    const text = fs.readFileSync(path.join(REPO, rel), 'utf8');
    assert.equal(text.split('**Check.**').length - 1, 1);
  });
}
