// The one walk that finds a project root (CJS, builtins only). The hooks' config loader, its ESM
// twin and the journal's anchor all ask it, so they cannot disagree about where a project starts.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

// The NATIVE realpath, which expands an 8.3 short name; plain realpathSync keeps one. The lexical fallback
// stays: node/runtime.md section 4's EXCEPTION (this compare only bounds where a read-only walk stops; both sides take it).
function physical(p) {
  try { return fs.realpathSync.native(p); } catch { return path.resolve(p); }
}

// Is `dir` home or below it? path.relative, never a text prefix (`/home/ab` is not inside `/home/a`).
// A home that is the top folder of a disk counts as no home: every folder would be inside it.
function isInside(dir, home) {
  if (path.dirname(home) === home) return false;
  const rel = path.relative(home, dir);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

// True only when the runner owns every path. Node reports no owner on Windows (no getuid), so nothing is owned
// there. A link is judged by its own owner (lstat), and any failure counts as not owned.
function ownedByRunner(...paths) {
  if (paths.length === 0 || typeof process.getuid !== 'function') return false;
  try {
    const uid = process.getuid();
    return paths.every((p) => fs.lstatSync(p).uid === uid);
  } catch {
    return false;
  }
}

// What marks a project, for the config walk and the journal alike. `.git` counts as a folder (a repository) or
// a file (a worktree); every other marker is a config and counts only as a FILE.
// `.claude/.coalhearth.json` (the old nested place) is deliberately NOT here, though `.coalhearth.json` at the
// root is: at home that exact path IS the global config, so listing it would make every walk that reaches home
// stop there. A project with no `.git` marked only by that file is found from its root, not from a subfolder.
const ROOT_MARKERS = [
  '.git', '.coalhearth.json',
  path.join('.claude', 'coal', 'coalhearth.json'),
  path.join('.agents', 'coal', 'coalhearth.json'),
  path.join('.gemini', 'coal', 'coalhearth.json'),
];
function isMarker(dir, marker) {
  const p = path.join(dir, marker);
  if (marker === '.git') return fs.existsSync(p);
  try { return fs.statSync(p).isFile(); } catch { return false; }
}
const hasRootMarker = (dir) => ROOT_MARKERS.some((m) => isMarker(dir, m));

// The two names that marked a journal's folder before 2.9.7. Only the notice about a journal that is no
// longer used asks this.
const hadJournalMarker = (dir) => fs.existsSync(path.join(dir, '.git')) || fs.existsSync(path.join(dir, '.coalhearth.json'));

/**
 * Walk up from physical(startDir) to the folder that marks a project. INSIDE home the caller's
 * `hasMarker` decides. OUTSIDE home only a `.git` does: in the start folder itself any `.git` counts,
 * and in a folder above it only when the runner owns both that folder and its `.git` (a `.git` that
 * belongs to another account does not mark the project). Stops at home and at the volume root. Returns
 * null when nothing matched.
 * @param {string} startDir
 * @param {string} home
 * @param {(dir: string) => boolean} hasMarker the caller's marker test, used inside home
 * @param {boolean} [markersEverywhere] apply `hasMarker` outside home too, with no owner check (only the
 *   notice that names a config no longer read asks for it)
 * @returns {string|null}
 */
function findMarkedRoot(startDir, home, hasMarker, markersEverywhere) {
  const startAbs = physical(startDir);
  let dir = startAbs;
  const homeAbs = physical(home);
  for (;;) {
    let marked;
    if (markersEverywhere || isInside(dir, homeAbs)) {
      marked = hasMarker(dir);
    } else {
      const gitPath = path.join(dir, '.git');
      marked = fs.existsSync(gitPath) && (dir === startAbs || ownedByRunner(dir, gitPath));
    }
    if (marked) return dir;
    if (dir === homeAbs) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

module.exports = { physical, isInside, findMarkedRoot, ownedByRunner, ROOT_MARKERS, hasRootMarker, hadJournalMarker };
