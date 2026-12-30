// CoalHearth journal-dir containment — the ONE resolver every outputDirectory
// consumer routes through (HandoffJournal writes/prunes, ResumeEngine reads/
// quarantine/mark-resumed). `journal.outputDirectory` was merged from the UNTRUSTED
// project `.coalhearth.json` until 2.7.0 (it is global-only now, load-config.js), so a cloned repo shipping
// {"journal":{"outputDirectory":"../../victim"}} must never aim CoalHearth's
// writes or prunes outside the workspace (kept as defence in depth: a global value is contained too) (audit 2026-07-02 MED — reproduced:
// save() wrote and _pruneOldLogs deleted in an arbitrary outside dir).
//
// Discipline: realpath-and-contain BOTH sides (node/runtime.md §4 — realpathSync
// .native, not plain, and FAIL CLOSED on an unresolvable path, never a lexical
// fallback). An escaping or unresolvable configured dir CLAMPS to the default owned
// dir; if even that cannot be physically contained, returns null and callers no-op
// (fail-closed, fail-silent — never a throw, per Phoenix-13).
//
// Phantom-slug law (hooks-safety.md §8, USER 2026-07-25): a caller that omits `root`
// must NEVER get raw process.cwd() as the anchor — a subagent whose cwd sits in a
// project SUBDIR (CoalWash/scripts/lib, .claude/rules/ecc/common, ...) would then
// plant its own `.claude/coalhearth/`, one per visited subdir (26 phantoms measured
// live 2026-07-25, 25 sharing one sessionId, none at a real project root). So the
// DEFAULT itself walks up to the nearest real project marker (lib/project-root.js, the one
// list the config loaders take too) and, finding none by the time it reaches home, returns null: no directory
// is ever manufactured to prove a project that isn't there. A caller that passes an
// EXPLICIT root (every current test) is untouched — the auto-anchor only fires when
// root is omitted.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
// The house read flags for a repository-named path (O_NONBLOCK: a FIFO at the name cannot block the open).
const { REPO_READ_FLAGS, writeTempExclusive, isContained } = require('./repo-fs.js');
const { findMarkedRoot, hasRootMarker } = require('./project-root.js');
const { walkHome } = require('./user-home.js');

// The default folder is the AMENDED PHOENIX #10 EXCEPTION, not a divergence (hooks-safety.md §6, row 10, amended 2026-10-04, UMB-427 ruling 1; an earlier note here called it a
// divergence, before the amendment). The row lets a hook write under os.tmpdir() and os.homedir()/.claude/, and names a third place: a tool's own project-scoped state folder,
// `<project root>/.<agent-dir>/<tool>/`, written only through a realpath-containment helper that resolves both sides with fs.realpathSync.native, refuses a candidate whose realpath is
// not inside that folder ITSELF (never merely inside the project root), fails closed, and is named in the room's shipped text. `<project root>/.claude/coalhearth/` is that folder, and
// containedOutputDir meets the row for it: when the candidate is the default folder and its realpath is not path.join(realRoot, DEFAULT_OUTPUT_DIR) (a link planted at it, or at
// `.claude` above it), the candidate is refused before anything is created, so the journal has no directory this session. hooks-safety.md §8 calls this folder "the correct location"
// (state is anchored at the project root, never at a subdirectory) and AGENTS.md, "Well-behaved OS citizen", scope note (2), keeps it at the workspace.
// Two code paths touch it, each bounded on its own. The journal's writes and prunes (and the resume engine's reads, quarantine and mark-resumed) go through containedOutputDir, and the
// ENOSPC prune (HandoffJournal._pruneOldLogs) deletes only inside a folder isOwnedDefaultDir accepts. The orphan sweep, ResumeEngine.sweepOrphans, deletes under the `scratch` and
// `worktrees` directories there (and their `.agents` twins) through its own check: it pins each owned directory to its literal location and sweeps nothing in one it refuses.
// OUTSIDE the exception: a custom `journal.outputDirectory`. Since 2.7.0 (owner BB-49 (1)) it comes from the user's GLOBAL config only; the loaders ignore a project value, so a cloned repo can no
// longer choose it. It is still contained to the PROJECT ROOT only, not pinned to the folder above, and not self-ignored; the journal writes where the user's own global config points it.
const DEFAULT_OUTPUT_DIR = path.join('.claude', 'coalhearth');

// realpath to the PHYSICAL path via the expanding, 8.3/case-correct variant
// (node/runtime.md §4). Fails CLOSED (null) on an unresolvable path — never a lexical
// path.resolve fallback (unlike load-config.js's `physical()`, whose fail-OPEN-to-cwd
// contract is correct for a config READ but wrong for this fail-closed anchor).
function physicalOrNull(p) {
  try {
    return fs.realpathSync.native(p);
  } catch (_) {
    return null;
  }
}

// The project root above `startDir` (lib/project-root.js: inside home any of ROOT_MARKERS marks it,
// outside home only .git; never past home or the volume root). The start folder's own marker is not an
// ancestor's, so it still counts when the walk found nothing. Returns the physical root, or null when
// nothing marks one or either endpoint is unresolvable — an unanchored cwd resolves to "no project".
//
// DECIDED 2026-07-26: the marker check comes BEFORE the home stop, deliberately: a `.git`-marked $HOME
// (dotfiles-as-a-repo) anchors to home and the journal lands at $HOME/.claude/coalhearth, a sanctioned
// write root and one deterministic location. The stop is "never walk ABOVE home".
function findWorkspaceRoot(startDir, home) {
  const dir = physicalOrNull(startDir);
  if (!dir) return null;
  return findMarkedRoot(dir, walkHome(home, dir), hasRootMarker) || (hasRootMarker(dir) ? dir : null);
}

// Self-ignore: the journal folder keeps a .gitignore of the tool's own (`*`), so the journal's paths and goal text never
// reach a commit. THE RULE: the tool never moves, renames, removes or writes over a .gitignore it did not write. Beside one
// that does not surely keep the whole folder out of git, the folder is not written into, and every session start says so.
// One loop:
//  A. Open once (no follow, no wait): a regular file of at most SELF_IGNORE_READ_MAX bytes, and no link at the name. If its
//     bytes keep the whole folder out of git, the folder is used and the file is left alone.
//  B. No entry at the name (the open's ENOENT alone): the tool's file goes to a temp and a hard link gives it the name, an
//     exclusive create; with no link, an exclusive create at the name. With no temp nothing is made. A name that turns
//     up is looked at again. Where nothing can be made, the folder is used. A write that fails at the name is looked at again.
//  C. Anything else: look again.
// The loop ends after SELF_IGNORE_LOOKS looks or SELF_IGNORE_LOOKS_MS, and the folder is then refused. The warning is said
// only where the last look found something at the name. The folder pin is asked before each create, link and remove.
// Only the default folder gets a self-ignore file: a folder of the user's own choosing, or a link that leads to the project
// root, would get a `*` that hides the project's own new files from git.
const SELF_IGNORE = '*\n';
const SELF_IGNORE_READ_MAX = 4096;
const SELF_IGNORE_LOOKS = 10;
const SELF_IGNORE_LOOK_GAP_MS = 2;
const SELF_IGNORE_LOOKS_MS = 250;
const SELF_IGNORE_WARNING = '[CoalHearth] No journal is recorded in this project: .claude/coalhearth/.gitignore is not a plain file that surely keeps that whole folder out of git. Make it a plain UTF-8 file of at most 4,096 bytes with * (a single star) as its last line, or remove it and the tool writes its own.';

function pause(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch (_) { /* no wait here: the next look comes at once */ }
}

// Whether git reads these bytes as keeping the whole folder out: a UTF-8 mark at the start is dropped, each line ends at LF
// and loses one CR there, trailing spaces (0x20) are dropped, one line is exactly `*`, and no line after it begins with `!`.
function isKeptAsIs(bytes) {
  const body = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
  let star = false;
  for (let line of body.toString('utf8').split('\n')) {
    if (line.endsWith('\r')) line = line.slice(0, -1);
    line = line.replace(/ +$/, '');
    if (line === '*') star = true;
    else if (line.startsWith('!')) star = false;
  }
  return star;
}

// One look at the name: 'good', 'absent', or 'other' (anything that stands there and is not good, or cannot be read).
function lookAt(gi) {
  let fd;
  try {
    fd = fs.openSync(gi, REPO_READ_FLAGS | (fs.constants.O_NOFOLLOW || 0));
  } catch (err) {
    if (!err || err.code !== 'ENOENT') return 'other';
    // On Windows the open says ENOENT of a link whose target is gone; such a link stands at the name.
    try { return fs.lstatSync(gi).isSymbolicLink() ? 'other' : 'absent'; } catch (_) { return 'absent'; }
  }
  try {
    const fst = fs.fstatSync(fd);
    if (!fst.isFile() || fst.size > SELF_IGNORE_READ_MAX) return 'other';
    const buf = Buffer.alloc(fst.size);
    const n = fs.readSync(fd, buf, 0, fst.size, 0);
    if (fs.lstatSync(gi).isSymbolicLink()) return 'other'; // Windows cannot refuse a link at the open
    return isKeptAsIs(buf.subarray(0, n)) ? 'good' : 'other';
  } catch (_) {
    return 'other';
  } finally {
    try { fs.closeSync(fd); } catch (_) { /* already closed */ }
  }
}

// The exclusive create at the name, for where no link can be made. Returns as placeOwn does.
function createAt(gi, stillPinned) {
  if (!stillPinned()) return 'unpinned';
  let fd;
  try {
    fd = fs.openSync(gi, 'wx');
  } catch (err) {
    return err && err.code === 'EEXIST' ? 'taken' : 'none';
  }
  try {
    fs.writeFileSync(fd, SELF_IGNORE);
    return 'placed';
  } catch (_) {
    return 'half';
  } finally {
    try { fs.closeSync(fd); } catch (_) { /* already closed */ }
  }
}

// Rule B. Returns 'placed', 'none' (nothing can be made there), 'taken' (the name turned up), 'half' (the write at the
// name failed) or 'unpinned'.
function placeOwn(gi, stillPinned) {
  if (!stillPinned()) return 'unpinned';
  let tmp = null;
  try {
    tmp = writeTempExclusive(gi, SELF_IGNORE);
    if (!stillPinned()) return 'unpinned';
    fs.linkSync(tmp, gi);
    return 'placed';
  } catch (err) {
    if (tmp === null) return 'none'; // no room or no right to write here: nothing is made at the name either
    if (err && err.code === 'EEXIST') return 'taken';
    return createAt(gi, stillPinned);
  } finally {
    if (tmp !== null && stillPinned()) {
      try { fs.unlinkSync(tmp); } catch (_) { /* already gone */ }
    }
  }
}

// Returns 'used', 'stands' (refused, and something stands at the name that is not good) or 'refused' (refused, and nothing
// is to be said of the file). The clock is asked only before a pause; after a name turned up or a write failed, one more
// look follows whatever the clock says, within the count.
function ensureSelfIgnore(dir, stillPinned) {
  const gi = path.join(dir, '.gitignore');
  const end = performance.now() + SELF_IGNORE_LOOKS_MS;
  let seen = null;
  let again = false;
  for (let look = 0; look < SELF_IGNORE_LOOKS; look++) {
    if (look > 0) {
      if (!again && performance.now() >= end) break;
      pause(SELF_IGNORE_LOOK_GAP_MS);
    }
    again = false;
    seen = lookAt(gi);
    if (seen === 'good') return 'used';
    if (seen !== 'absent') continue;
    const made = placeOwn(gi, stillPinned);
    if (made === 'placed' || made === 'none') return 'used';
    if (made === 'unpinned') return 'refused';
    again = true;
  }
  return seen === 'other' ? 'stands' : 'refused';
}

/**
 * Resolve a (possibly untrusted) configured output directory, contained under root.
 * @param {string} [configured] the config-supplied journal.outputDirectory
 * @param {string} [root] the workspace root to contain under. Omitted (the default) ->
 *   auto-anchored to the resolved project root (hooks-safety.md §8), never raw cwd.
 * @returns {string|null} an absolute dir physically inside root, or null (fail-closed:
 *   an escaping/unresolvable configured dir, OR no real project root found)
 */
function containedOutputDir(configured, root) {
  refusal = null;
  const autoAnchored = root === undefined;
  if (autoAnchored) {
    // Resolve the cwd ONCE, physically, and reuse that value everywhere below. Never
    // read process.cwd() a second time on one side of a comparison whose other side
    // has been through realpathSync.native — that asymmetry is the false-drift bug.
    const cwdAbs = physicalOrNull(process.cwd());
    root = findWorkspaceRoot(cwdAbs);
    if (!root) return null; // no real project boundary (or no resolvable cwd) -> fail-closed
  }
  const rootAbs = path.resolve(root);
  const wanted = typeof configured === 'string' && configured ? [configured, DEFAULT_OUTPUT_DIR] : [DEFAULT_OUTPUT_DIR];
  for (const dir of wanted) {
    const candidate = path.resolve(rootAbs, dir);
    // Lexical pre-check: reject `..` / absolute escapes BEFORE creating anything.
    if (!isContained(candidate, rootAbs)) continue;
    // Physical check BEFORE mkdir (audit 2026-07-02 L3): a lexically-inside dir
    // symlinked outside still LOOKS contained. Verify the RESOLVED path is inside
    // root *before* creating anything, so an escaping candidate never leaks an
    // empty dir outside root (the old order mkdir'd first, then returned null —
    // fail-closed on the return but the incidental dir already existed outside).
    // The candidate itself may not exist yet (a legit first-run dir), so resolve
    // the nearest EXISTING ancestor's realpath and re-append the un-created tail;
    // any symlink in the existing part is thereby followed, an unresolvable root
    // fails closed.
    let realCandidate;
    try {
      realCandidate = resolveThroughExisting(candidate);
    } catch (_) {
      continue; // unresolvable -> fail-closed, fall through to the default / null
    }
    let realRoot;
    try {
      realRoot = fs.realpathSync.native(rootAbs);
    } catch (_) {
      continue; // root has no physical path -> fail-closed
    }
    if (!isContained(realCandidate, realRoot)) continue; // escapes -> skip
    // 05a FIXBACK 1 (HIGH-1): the amended row 10 asks for a candidate that is the owned folder ITSELF, not merely one inside the project root. The default folder is pinned to its
    // literal location the way ResumeEngine.sweepOrphans pins scratch and worktrees: a link planted at it (or at `.claude` above it) and aimed at another directory of the project
    // resolves elsewhere, so it is refused here, before mkdir, and the loop falls through to null. Only the candidate is canonicalised, never the expectation; a differently cased
    // existing spelling never matches, which is the safe direction (no journal).
    if (candidate === path.join(rootAbs, DEFAULT_OUTPUT_DIR) && realCandidate !== path.join(realRoot, DEFAULT_OUTPUT_DIR)) continue;
    try {
      fs.mkdirSync(candidate, { recursive: true });
    } catch (_) {
      continue; // blocked by a file / perms -> fall through to default / null
    }
    // 08e FIXBACK 2: the check above covered the mkdir; the self-ignore write below is a second act, so the candidate is resolved again and must still be the very path that was
    // checked. A link swapped in between the two makes this candidate refuse (fail closed, the loop falls through to the default or to null) and no file is written through it.
    let afterMkdir;
    try {
      afterMkdir = resolveThroughExisting(candidate);
    } catch (_) {
      continue;
    }
    if (afterMkdir !== realCandidate) continue;
    // Self-ignore ONLY when the PHYSICALLY-RESOLVED candidate is exactly the default
    // owned dir (main's ruling, 2026-07-27) — realCandidate/realRoot are the SAME
    // values the containment check just trusted a few lines up; reusing them means
    // self-ignore can never be fooled by anything that already fooled containment
    // wouldn't also be. See the Self-ignore header for why only the default folder.
    if (realCandidate === path.join(realRoot, DEFAULT_OUTPUT_DIR)) {
      const stillPinned = () => { try { return resolveThroughExisting(candidate) === realCandidate; } catch (_) { return false; } };
      const state = ensureSelfIgnore(candidate, stillPinned);
      if (state !== 'used') { refusal = { dir: candidate, stands: state === 'stands' }; return null; }
    }
    return candidate;
  }
  return null;
}

// Realpath the deepest ANCESTOR of `p` that exists on disk, then re-join the
// not-yet-created tail — so a symlink anywhere in the existing prefix is resolved
// (catching a symlink escape) while a brand-new leaf dir still resolves. Throws
// only if not even the filesystem root resolves (fail-closed at the call site).
function resolveThroughExisting(p) {
  const parts = [];
  let cur = path.resolve(p);
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(cur), ...parts.reverse());
    } catch (_) {
      const parent = path.dirname(cur);
      if (parent === cur) throw new Error('unresolvable'); // hit the root, none existed
      parts.push(path.basename(cur));
      cur = parent;
    }
  }
}

// The project root the way containedOutputDir anchors it: an explicit `root` as given, resolved; with none, the nearest project marker above the physical cwd (findWorkspaceRoot), or null
// when there is none. HandoffJournal keeps this value from construction so its prune can name the root it was built for, rather than guessing one from the directory it prunes.
function anchorRoot(root) {
  if (root !== undefined) return path.resolve(root);
  const cwdAbs = physicalOrNull(process.cwd());
  const found = cwdAbs ? findWorkspaceRoot(cwdAbs) : null;
  return found ? path.resolve(found) : null;
}

// Is `dir` the OWNED default folder of the project root `root`? Two checks, both against the ROOT the caller passes and never against anything derived from `dir`: (1) `dir` is spelled
// exactly <root>/.claude/coalhearth (so an alias such as .claude/alias, a nested look-alike such as sub/.claude/coalhearth, or any custom outputDirectory is not it, even when it
// resolves into the owned folder); (2) its realpath, through realpath.native on both sides, equals path.join(realpath(root), DEFAULT_OUTPUT_DIR) (so a link at the folder, or at `.claude`
// above it, is not it). A missing argument or any error is false. The ENOSPC prune (HandoffJournal._pruneOldLogs) deletes only where this says yes.
function isOwnedDefaultDir(dir, root) {
  try {
    if (typeof dir !== 'string' || typeof root !== 'string' || !dir || !root) return false;
    if (path.resolve(dir) !== path.join(path.resolve(root), DEFAULT_OUTPUT_DIR)) return false;
    return fs.realpathSync.native(dir) === path.join(fs.realpathSync.native(root), DEFAULT_OUTPUT_DIR);
  } catch (_) {
    return false;
  }
}

// 08c unit 2 (LOW-A): containedOutputDir checks the folder ONCE, when the journal is built; a hook run is not instantaneous, and a link swapped in at the folder between that check
// and a write (SECURITY.md class 6, CHANGELOG [2.6.3] "Not covered") redirected that one run's write. makePinCheck returns the guard every write routes through: it is asked again
// at each write and answers whether the folder is STILL the one that was checked. The default folder is pinned to its literal location (isOwnedDefaultDir: two realpath.native
// calls, inside Phoenix #3's budget); a custom folder (global config) cannot be pinned to a literal, so it is pinned to the physical path it had when it was built. Any error or a
// missing folder is false (fail closed). The window between this check and the write is microseconds and is not closed; it is named in SECURITY.md.
function makePinCheck(outputDir, root) {
  if (typeof outputDir !== 'string' || !outputDir) return () => false;
  if (typeof root === 'string' && root && path.resolve(outputDir) === path.join(path.resolve(root), DEFAULT_OUTPUT_DIR)) return () => isOwnedDefaultDir(outputDir, root);
  const built = physicalOrNull(outputDir);
  return () => built !== null && physicalOrNull(outputDir) === built;
}

// Exported so a caller that wants to WARN on a blocked/escaping outputDir can first
// check whether a real project exists at all — "no project here" (a stray cwd, or a
// tool call that drifted into a subdir with nothing above it) is silent-and-expected,
// never the same "may repeat" class of problem as "a real project's journal dir is
// blocked by a file". See bin/session-start.js and bin/ag-pre-invocation.js.
// What the last containedOutputDir call refused at the self-ignore step: the folder (which may still be read), and the
// warning, which is said only where something stands at the name.
let refusal = null;
const selfIgnoreRefused = () => (refusal === null ? null : refusal.dir);
const selfIgnoreWarning = () => (refusal !== null && refusal.stands ? SELF_IGNORE_WARNING : null);

module.exports = { containedOutputDir, findWorkspaceRoot, anchorRoot, isOwnedDefaultDir, makePinCheck, selfIgnoreRefused, selfIgnoreWarning, DEFAULT_OUTPUT_DIR };
