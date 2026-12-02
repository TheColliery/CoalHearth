// Run: node --test scripts/lib/temp-name.test.mjs
// The temp-name class on the CLI side: writeRepoFile takes its temp name from crypto.randomBytes and removes ONLY the temp it
// created. A file planted at the exact name the next call will draw (beside the user's own config) is what these tests hold.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeRepoFile } from './repo-fs.mjs';

const PLANT = 'e5e5e5e5e5e5e5e5';

// Holds the names the next calls draw from crypto.randomBytes; restored by t.after.
function nextTempNames(t, hexes) {
  const real = crypto.randomBytes;
  let i = 0;
  crypto.randomBytes = () => Buffer.from(hexes[Math.min(i++, hexes.length - 1)], 'hex');
  t.after(() => { crypto.randomBytes = real; });
}

test('r35a M1: writeRepoFile refuses a name taken at the next temp name: it throws EEXIST, the target keeps its bytes, the name is left', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-tnm-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const target = path.join(root, 'config.json');
  fs.writeFileSync(target, 'old config');
  nextTempNames(t, [PLANT]);
  const planted = `${target}.${PLANT}.tmp`;
  fs.writeFileSync(planted, 'planted by someone else');
  assert.throws(() => writeRepoFile(target, 'new config', root), (e) => e.code === 'EEXIST', 'a taken name is a failure, never written through');
  assert.equal(fs.readFileSync(target, 'utf8'), 'old config', 'the target keeps its bytes');
  assert.equal(fs.readFileSync(planted, 'utf8'), 'planted by someone else', 'a name this call did not create is never removed');
});

test('writeRepoFile writes the target under a fresh name and leaves no temp of its own', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coalhearth-tnm-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const target = path.join(root, 'config.json');
  writeRepoFile(target, 'new config', root);
  assert.equal(fs.readFileSync(target, 'utf8'), 'new config', 'the target holds the new bytes');
  assert.deepEqual(fs.readdirSync(root).filter((n) => n.endsWith('.tmp')), [], 'no temp of its own is left');
});
