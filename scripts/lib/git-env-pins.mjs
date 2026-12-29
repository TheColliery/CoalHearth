// git-env-pins.mjs -- this room's own PINS for the canon git-spawn census (scripts/lib/git-env-census.mjs, adopted by blob id in 09a), the walk that feeds it, and the check that no pin
// has gone stale. The canon ships no pin of its own; a room passes its rows to scanGitSpawns(files, pins) (git-env-census.mjs, the pins paragraph). A row is { rel, blob, why } and matches
// only while the file's git blob id (line endings normalised) equals `blob`, so any edit to the file spends the pin and the census reads the file again. Nothing here edits the canon.
//
// WHAT IS PINNED, and why each is a carrier we cannot route through the room's gitEnv() (derived in 09a from the canon census's own output over this tree, never from the old rows):
//   - scripts/lib/git-env.test.mjs: the hazard proof feeds a deliberately poisoned GIT_DIR into a sandbox to reproduce the incident (CWK-133), so its env is `env || gitEnv(root)` on purpose.
//   - scripts/secret-gate.mjs (.github blob b91dc4bcfcab, canon 84b6f393): a byte-equal org carrier whose own gitEnv keeps GIT_INDEX_FILE (a commit is made from that index), a GIT_ name the rule does not accept.
//   - scripts/lib/link-check.mjs (.github blob a60133da77e8, canon 84b6f393): a byte-equal org carrier that drops every GIT_ name from a copy of the environment by itself.
//   - (scripts/secret-gate.test.mjs had a row at .github blob 71452210, a carrier whose own gitEnv named GIT_CONFIG_GLOBAL; the canon rewrote it to named keys at 2f066650 and the room
//     adopted that blob in 09a, so the canon census reads it with no row.)
//   - (scripts/secret-scan.test.mjs, the scanner source named at the canon, .github 78c53e6, had a row at blob d0db994d: its own gitEnv filtered the GIT_ family out of a copy of the environment, which the census
//     does not read, and a ComSpec probe ran a computed command. That source rewrote its gitEnv() to a plain named-keys object at an earlier commit, the room adopted that blob (a0319dcd) in 09b, and the
//     canon census reads it with no row.) A pin hides a whole file, so a row is exactly as strong as the blob it names.
import fs from 'node:fs';
import path from 'node:path';
import { gitBlobId } from './git-env-census.mjs';

export const GIT_ENV_PINS = [
  { rel: 'scripts/lib/git-env.test.mjs', blob: '9fd6fa87ecd16e2b393953d6b038d46e3b8f678f', why: 'the hazard proof feeds a deliberately poisoned GIT_DIR into a sandbox to reproduce the incident' },
  { rel: 'scripts/secret-gate.mjs', blob: 'b91dc4bcfcaba12c9822b3bbe0e6aaf6d9ba24fb', why: 'a byte-equal org carrier whose own gitEnv keeps GIT_INDEX_FILE, the index a commit is made from' },
  { rel: 'scripts/lib/link-check.mjs', blob: 'a60133da77e88f755570459f714111c14f222bf7', why: 'a byte-equal org carrier that drops every GIT_ name from a copy of the environment by itself' },
];

const CODE_EXT = /\.(mjs|cjs|js)$/;

// Every .mjs/.cjs/.js file under the given roots of a repository, tests included (the fixtures are where a bare git spawn lives), as { rel, text } with forward-slash names.
export function collectCensusFiles(repo, roots) {
  const files = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (CODE_EXT.test(e.name)) files.push({ rel: path.relative(repo, p).split(path.sep).join('/'), text: fs.readFileSync(p, 'utf8') });
    }
  };
  for (const root of roots) walk(path.join(repo, root));
  return files;
}

// A pin that matches no file of the walk (the file changed, moved or is gone) holds nothing out, and says so: a pin must not outlive the bytes it names.
export function stalePins(files, pins = GIT_ENV_PINS) {
  return pins
    .filter((p) => !files.some((f) => f.rel === p.rel && gitBlobId(f.text) === p.blob))
    .map((p) => `the census pin for ${p.rel} (blob ${p.blob.slice(0, 8)}) matches no file of the walk: the file changed or is gone, so the pin holds nothing out -- re-derive it from the census's own output on the new bytes, or drop it`);
}
