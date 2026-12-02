// Run: node --test scripts/lib/temp-name.test.mjs
// The temp-name class (r35a C3, T-35a-4) on the CLI side: writeRepoFile removes ONLY the temp it created. The old temp was
// `<target>.<pid>.tmp`; a file planted at that exact name (beside the user's own config) was removed by the finally.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeRepoFile } from './repo-fs.mjs';

test('writeRepoFile never removes a planted name beside the target that it did not create', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-tnm-'));
  try {
    const target = path.join(root, 'config.json');
    // The name the old code built: <target>.<pid>.tmp.
    const planted = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(planted, 'planted by someone else');
    writeRepoFile(target, 'new config', root);
    assert.equal(fs.readFileSync(target, 'utf8'), 'new config', 'the target holds the new bytes');
    assert.equal((fs.existsSync(planted) ? fs.readFileSync(planted, 'utf8') : null), 'planted by someone else', 'a name this call did not create is never removed');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
