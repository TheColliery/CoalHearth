// Run: node --test scripts/security-doc.test.mjs
// r35a T-35a-6 (the C4 class): every write or remove window in shipped code that a clone or a second local process can reach
// must be NAMED in SECURITY.md. Each row below is one window from the reviewer's C4 table (.claude/returns/r35a-read.md). A
// window's tokens must ALL appear in the doc: the function or file it is known by, and the operation that makes it a window
// (a name alone is not enough: several of these functions are already mentioned in the doc for their scope, not their window).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOC = fs.readFileSync(path.join(ROOM, 'SECURITY.md'), 'utf8');

// [window, tokens the doc must all carry]
const WINDOWS = [
  ['the journal save: the temp write, the pin, and the final rename (lib/handoff-journal.js)', ['HandoffJournal.save']],
  ['the atomic journal write used by markResumed and the quarantine (lib/handoff-journal.js)', ['atomicWriteJournal']],
  ['the resumed-mark write under the lock (lib/resume-engine.js)', ['markResumed']],
  ['the journal lock: create, release and the stale steal by name (lib/handoff-journal.js)', ['acquireLock']],
  ['the ENOSPC prune: a stat, then an unlink by name (lib/handoff-journal.js)', ['_pruneOldLogs', 'unlink']],
  ['the orphan sweep deletes, inert today (lib/resume-engine.js)', ['sweepOrphans', 'trustedArtifacts']],
  ['the construction mkdir of the journal folder and its re-check (lib/contained-dir.js)', ['containedOutputDir', 'mkdir']],
  ['the self-ignore temp write, rename and unlink (lib/contained-dir.js)', ['ensureSelfIgnore']],
  ['the legacy-phantom unlinks and rmdir (lib/contained-dir.js)', ['selfCleanLegacyPhantom']],
  ['the update stamp: the in-place write and the old-stamp removal (bin/session-start.js)', ['update-check', 'in place']],
  ['the Antigravity marker: mkdir, write and sweep unlink under os.tmpdir() (bin/ag-pre-invocation.js)', ['ag-pre-invocation', 'marker']],
  ['the configure writes: the config and its .bak through writeRepoFile, the legacy move to .bak, the global write (scripts/configure.mjs)', ['configure.mjs', 'writeRepoFile']],
];

for (const [window, tokens] of WINDOWS) {
  test(`SECURITY.md names the window: ${window}`, () => {
    const missing = tokens.filter((t) => !DOC.includes(t));
    assert.deepEqual(missing, [], `SECURITY.md does not name this window; missing ${JSON.stringify(missing)}`);
  });
}
