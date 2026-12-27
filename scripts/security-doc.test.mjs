// Run: node --test scripts/security-doc.test.mjs
// Every write or remove window in shipped code that a clone or a second local process can reach is NAMED in SECURITY.md,
// as ONE list item that carries both its exact identifier and the act it performs. An identifier mentioned elsewhere in the
// file does not count: several of these functions are already named there for their scope, not for their window.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LINES = fs.readFileSync(path.join(ROOM, 'SECURITY.md'), 'utf8').split(/\r?\n/);
const ITEMS = LINES.filter((l) => l.startsWith('  - '));

// [window, exact identifiers the ONE item must carry, the act the same item must name]
const WINDOWS = [
  ['the journal save: the temp write, the pin, and the final rename (lib/handoff-journal.js)', ['HandoffJournal.save'], 'rename'],
  ['the atomic journal write used by markResumed and the quarantine (lib/handoff-journal.js)', ['atomicWriteJournal'], 'rename'],
  ['the resumed-mark write under the lock (lib/resume-engine.js)', ['markResumed'], 'written'],
  ['the journal lock: create, release and the stale steal by name (lib/handoff-journal.js)', ['_acquireLock'], 'steal'],
  ['the configure lock: create, release and the removal of one left behind, by name (scripts/lib/config-lock.mjs)', ['configure.mjs', '<file>.lock'], 'removal'],
  ['the ENOSPC prune: a stat, then an unlink by name (lib/handoff-journal.js)', ['_pruneOldLogs'], 'unlink'],
  ['the orphan sweep: its deletes, guarded by the registry trustedArtifacts reads (lib/resume-engine.js)', ['sweepOrphans', 'trustedArtifacts'], 'delete'],
  ['the construction mkdir of the journal folder and its re-check (lib/contained-dir.js)', ['containedOutputDir'], 'mkdir'],
  ['the self-ignore temp write, rename and unlink (lib/contained-dir.js)', ['ensureSelfIgnore'], 'unlink'],
  ['keeping a journal that cannot be used: the create, the move and the removals by name (lib/handoff-journal.js)', ['keepJournalAside'], 'move'],
  ['the update stamp: the temp create, the rename by name, and the old-stamp removal (bin/session-start.js)', ['update-check'], 'rename'],
  ['the Antigravity marker: mkdir, write and sweep unlink under os.tmpdir() (bin/ag-pre-invocation.js)', ['ag-pre-invocation'], 'unlink'],
  ['the configure writes: the config and its .bak through writeRepoFile, the legacy move to .bak, the global write (scripts/configure.mjs)', ['configure.mjs', 'writeRepoFile'], 'writes'],
];

for (const [window, idents, act] of WINDOWS) {
  test(`SECURITY.md names the window as one list item: ${window}`, () => {
    const hit = ITEMS.some((l) => idents.every((i) => l.includes(i)) && l.includes(act));
    assert.ok(hit, `no single list item of SECURITY.md carries ${JSON.stringify(idents)} and "${act}"`);
  });
}

// The "Temp files" bullet states what the temp code does. Only the claims that stay true are pinned here.
test('the "Temp files" bullet states a random name, an exclusive create, and a name something else holds left in place', () => {
  const bullet = LINES.find((l) => l.startsWith('- **Temp files.**'));
  assert.ok(bullet, 'the Temp files bullet exists');
  for (const claim of ['at random', 'created exclusively', 'left in place']) {
    assert.ok(bullet.includes(claim), `the Temp files bullet must state "${claim}"`);
  }
});
