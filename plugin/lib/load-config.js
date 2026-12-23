// CoalHearth config loader (CJS — for the bin/ hooks, which require() not import()).
// Mirrors scripts/lib/config-load.mjs 1:1 (same walk-stop-at-home + JSONC + merge
// logic); duplicated rather than shared because bin/ hooks are CJS and
// scripts/lib/*.mjs is ESM — no build step exists to bridge them (ponytail: two
// small sync file readers, not worth a shared-module refactor for this pair).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { readRepoText, MAX_CONFIG_BYTES } = require('./repo-fs.js');
const { physical, isInside, findMarkedRoot } = require('./project-root.js');
const { oneLine } = require('./one-line.js');
const { userHome, walkHome } = require('./user-home.js');
const { findWorkspaceRoot, isProjectMarked } = require('./contained-dir.js');

function stripJsonc(content) {
  return content.replace(/"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|\/\/.*|\/\*[\s\S]*?(\*\/|$)/g, (m, close) => (m[0] === '"' || (m[1] === '*' && close !== '*/') ? m : ''));
}

function claudeBaseDir(home) {
  const c = (process.env.CLAUDE_CONFIG_DIR || '').split(',')[0].trim();
  if (path.isAbsolute(c)) return c;
  const h = userHome(home);
  return h && path.join(h, '.claude');
}

function globalConfigPath(home) {
  const base = claudeBaseDir(home);
  return base && path.join(base, '.coalhearth.json');
}

// Root markers a project can be anchored by. `.git` + the legacy `.coalhearth.json`
// are the original two; the three `.<agent-dir>/coal/coalhearth.json` paths were added
// by the namespace campaign (#69+#39, owner-designated 2026-08-08) alongside them — a
// project configured ONLY through the new shape (no `.git`, and — since it migrated —
// no root `.coalhearth.json` either) would otherwise match NOTHING and fall through to
// the raw `startDir` fallback, the same per-subdir-scatter class CoalWash's own history
// already names for its legacy marker. ADDITIVE ONLY WITH RESPECT TO AN EXISTING MARKER
// MATCH: where the previous marker set already matched a directory, a new entry can only
// make the walk stop there or NEARER (never skip past it to a farther root) — verified with
// a real fixture (lib/load-config.test.js) that a subdir walk still stops at the nearer/narrower
// root. Where the previous set matched NOTHING, a new marker deliberately anchors HIGHER than
// the raw `startDir` fallback — that is the point of the entries above, not a violation, and
// a test for a further marker must not assert otherwise.
const ROOT_MARKERS = [
  '.git', '.coalhearth.json',
  path.join('.claude', 'coal', 'coalhearth.json'),
  path.join('.agents', 'coal', 'coalhearth.json'),
  path.join('.gemini', 'coal', 'coalhearth.json'),
];
// UMB-133 RULING — `.claude/.coalhearth.json` (the nested LEGACY shape) is deliberately NOT
// a root marker, though the root legacy `.coalhearth.json` is. Reason: at home that exact
// path IS the GLOBAL config (globalConfigPath). Marker checks run BEFORE the stop-at-home
// test, so with it listed every no-`.git` walk that reaches home would anchor AT home, and
// the project's "nested legacy" would be the global file read a second time. What it costs
// to leave it out: a no-`.git` project anchored ONLY by a nested-legacy file, run from a
// SUBDIR, resolves to that subdir and misses it (from the project root it is still found).
// That is a deprecated shape with no `.git` and no canonical file — accepted, and named in
// the UMB-133 return. Adding it and cutting it back at home would be a special case for a
// shape we are retiring. Pinned by lib/load-config.test.js's ROOT_MARKERS-ruling test.

// CWK-127 (INSPECT L2): a config path counts only if it is a FILE. The walk used to select on
// existsSync while the IGNORED probe (below) used isFile, so a DIRECTORY named like a config won
// the walk, read as {}, and shadowed the real config beneath it -- and the LEGACY notice then
// claimed the directory was "still read". Every site that asks "is there a config here" now asks
// isFile: the marker test in findProjectRoot and the selector in resolveProjectConfig. `.git` is
// the one exception on purpose -- a worktree's .git is a FILE and a normal repo's a directory,
// and either anchors the root. Exemplar for the class: CoalLedger 0998432.
function isMarker(dir, marker) {
  const p = path.join(dir, marker);
  return marker === '.git' ? fs.existsSync(p) : isFile(p);
}
const hasRootMarker = (dir) => ROOT_MARKERS.some((m) => isMarker(dir, m));
// The project root (lib/project-root.js: inside home any root marker, outside home only .git; stops at home and the
// volume root), or startDir as given when nothing marks one.
function findProjectRoot(startDir, home) {
  return findMarkedRoot(startDir, walkHome(home, startDir), hasRootMarker) || startDir;
}

// Outside home a config file no longer marks a project, so one in an ancestor (or in a start folder under an outer
// .git) is no longer read. Say so once: the root the same walk would pick with the markers counted everywhere,
// against the root picked now. SessionStart only.
function notReadLine(cwd, home, root, canonicalPath) {
  const known = userHome(home);
  home = walkHome(home, cwd);
  const dir = physical(cwd);
  if (isInside(dir, physical(home))) return null;
  const old = findMarkedRoot(cwd, home, hasRootMarker, true);
  const moved = old && physical(old) !== physical(root);
  // The journal has its own, shorter marker list (lib/contained-dir.js), so its folder can move when the config's does not.
  const wasAt = findMarkedRoot(cwd, home, isProjectMarked, true);
  const nowAt = findWorkspaceRoot(cwd, home);
  const left = wasAt && (!nowAt || physical(wasAt) !== physical(nowAt)) && fs.existsSync(path.join(wasAt, '.claude', 'coalhearth', 'session_handoff.json')) ? wasAt : null;
  if (!moved && !left) return null;
  // A folder with a .git that the runner does not own is passed over: the notice says so rather than asking for git init.
  const gitAt = (dir) => fs.existsSync(path.join(dir, '.git'));
  // A home that is the top folder of a disk is no home (lib/project-root.js isInside), so the outside wording says why.
  const outside = !known
    ? ' is not counted as inside your home folder, because no home folder is known'
    : path.dirname(physical(home)) === physical(home)
    ? ' is not counted as inside your home folder, which is the top folder of the disk'
    : ' is outside your home folder';
  const line = moved
    ? (gitAt(old)
      ? 'NOT READ: ' + old + ' has a .git but could not be confirmed as yours, so no config or journal is read from it; the project folder is now ' + root
        + '. If ' + old + ' is your project, start the session in it.'
      : 'NOT READ: ' + old + outside + ', so a config file there no longer marks the project; the project folder is now ' + root
        + '. If ' + old + ' is your project, run git init in it and start the session there: its config and journal then count again. Otherwise put the config at ' + canonicalPath + '.')
      + (left ? ' A journal left in ' + path.join(left, '.claude', 'coalhearth') + ' stays there and is not resumed.' : '')
    : (gitAt(left)
      ? 'NOT READ: the journal in ' + left + ' is not used, because its .git could not be confirmed as yours; if ' + left + ' is your project, start the session in it.'
      : 'NOT READ: the journal in ' + left + outside + ' and is no longer used; run git init in ' + left + ' and start the session there if it is your project.');
  return line + (nowAt ? '' : ' Also, no journal is recorded here until this folder has a .git or a .coalhearth.json.');
}

// Namespace campaign (#69+#39, owner-designated 2026-08-08). Per-project config lives
// under an agent dir, never bare at the project root any more. THE READ ORDER IS A
// RAIL — identical wording in every room's readCfg comment and README Configure
// section, one flock:
//   1. <project>/.<the running agent's OWN dir>/coal/coalhearth.json — the dir of the
//      agent actually executing.
//   2. Other known agent dirs, fixed order: `.claude` -> `.agents` -> `.gemini` (first
//      FOUND wins).
//   3. LEGACY, in this order (UMB-133 unified the list across the flock): first
//      <project>/.claude/.coalhearth.json (nested), then <project>/.coalhearth.json at
//      the project root — both read normally, no breakage for an existing user, both
//      DEPRECATED. A hit is named on the SessionStart channel ONLY (configNotices, below):
//      bin/session-start.js rides an emission the hook is already making, or prints the
//      notice standalone when the session would otherwise be silent — the same
//      sanctioned channel either way — never by any other hook (Phoenix #13).
// WRITE target = where the config was found; absent everywhere, the running agent's
// own dir. The HOOKS never write config and never perform the legacy -> canonical move on
// a READ (Phoenix #5, no side effects): nothing under bin/ or lib/ writes a
// `.coalhearth.json`, global or project, and there is no consent-persistence call. The one
// WRITER is scripts/configure.mjs, a USER-INVOKED CLI that no hook runs: it writes the
// project config where it was found (or the global one with --global), and it is what
// performs "move on write" — a config found at EITHER legacy path is written to the
// canonical own-dir file and the legacy one removed (UMB-133 added the nested legacy to
// that migration). It reads through this walk's ESM twin, scripts/lib/config-load.mjs. So
// this file is the READ side only; the write side lives in configure.mjs.
//
// NAMED DIVERGENCE from CoalWash's own version of this comment (which collapses "own
// dir" onto `.claude`, because CoalWash activates ONLY through Claude Code's hook
// system): CoalHearth does NOT collapse it. Unlike CoalWash, loadConfig() is called
// from MULTIPLE platform-specific entry points sharing this one codebase —
// bin/session-start.js (Claude Code) plus bin/ag-pre-invocation.js / bin/ag-post-tool-
// use.js, which the SAME argv-mode dispatch routes to Antigravity, Gemini CLI, or 4
// more file-copy platforms (see those files' own headers). Hardcoding `.claude` as
// "own dir" here would be wrong whenever the running agent is Gemini CLI (own dir
// `.gemini`) or Antigravity (own dir `.agents`, this flock's cross-agent-neutral
// convention — matches AG's own `<workspace>/.agents/hooks.json` wiring target) —
// exactly the multi-agent scenario the design doc names (a project holding BOTH
// `.claude/` and `.agents/`, e.g. this series' own umbrella repo). So `ownDir` is a
// PARAMETER, not a hardcoded constant: the CALLER states which agent is actually
// running. bin/session-start.js and the FileCopy-mode branch of the AG-dispatch entry
// points (4 platforms with no clean match in the .claude/.agents/.gemini set) omit it
// and get the `.claude`-first default — a no-op change from today's behavior, and a
// named, accepted gap: those platforms fall through to step 2's fixed order like
// everyone else. Gemini-mode and AG-mode pass their own dir explicitly — see
// bin/ag-pre-invocation.js / bin/ag-post-tool-use.js.
const AGENT_DIR_ORDER = ['.claude', '.agents', '.gemini'];
function projectConfigCandidates(cwd, home, ownDir) {
  const root = findProjectRoot(cwd, home);
  const order = ownDir && AGENT_DIR_ORDER.includes(ownDir)
    ? [ownDir, ...AGENT_DIR_ORDER.filter((d) => d !== ownDir)]
    : AGENT_DIR_ORDER;
  const candidates = order.map((d) => path.join(root, d, 'coal', 'coalhearth.json'));
  candidates.push(path.join(root, '.claude', '.coalhearth.json')); // LEGACY (nested) — UMB-133
  candidates.push(path.join(root, '.coalhearth.json')); // LEGACY (root), always last
  return candidates;
}
// `<home>/.claude/.coalhearth.json` IS the global config. A project rooted at home (cwd at
// home, or a walk that lands there) would see it as its own nested legacy — never let the
// global file pass for a project one (it would be merged with itself and reported as a
// legacy hit). Identity compare by realpath.native (node/runtime.md 4); unresolvable = no.
function isGlobalConfig(file, home) {
  try { return fs.realpathSync.native(file) === fs.realpathSync.native(globalConfigPath(home)); } catch { return false; }
}
// The file the walk reads (first existing candidate that is not the global config), or null.
function resolveProjectConfig(cwd, home, ownDir) {
  const candidates = projectConfigCandidates(cwd, home, ownDir);
  const found = candidates.find((c) => isFile(c) && !isGlobalConfig(c, home)) || null; // CWK-127: a file, never a directory
  return { candidates, found };
}
function projectConfigPath(cwd, home, ownDir) {
  const { candidates, found } = resolveProjectConfig(cwd, home, ownDir);
  return found || candidates[0]; // nothing found anywhere -- own-dir (or .claude) is the write target
}

// UMB-133 hole (1) + (2): REPORT, never skip. Lines for a SessionStart hook to emit —
// appended to an emission it is already making, or on their own when it would otherwise say
// nothing; this function itself prints nothing and never throws
// (Phoenix #4 — a probe that fails yields [], not a dead hook).
//   LEGACY  — the config actually read is one of the two deprecated shapes.
//   IGNORED — a file named like ours sits at a path that is NOT a candidate.
// THE PROBE IS A CLOSED SET, not a crawl: the cross product of {the project root, then
// .claude/.agents/.gemini beneath it} x {directly, or under coal/} x {coalhearth.json,
// .coalhearth.json} — 16 paths, all under the ONE root findProjectRoot resolved (the root
// the walk above already reads) — minus the candidates themselves (canonical x3, nested and
// root legacy). It is closed by construction: every shape a user could get wrong by
// recombining the parts of the canonical path, and nothing else. Not probed, deliberately:
// the global dir (one path, one shape, out of scope for this unit), any other directory, and
// a legacy file SHADOWED by a canonical one (it was migrated; a leftover copy is a cleanup,
// not a silently dead config).
// Wording: `IGNORED: <path> is not a config path; canonical = <own-dir>/coal/coalhearth.json`
// (the flock's shape, UMB-133); the canonical path is the running agent's own dir.
// UMB-174 (b) adds a THIRD line, UNREADABLE: a config that EXISTS where the walk reads but cannot be
// turned into a config (see readConfigFile for the four reasons) -- the class UMB-133 closed for a
// wrong PATH, closed for a wrong BODY. One line per path the walk STEPPED ON: the global config, each
// directory it stepped over before the winner, and the winner itself if it fails to read. Only paths the
// walk already stats -- never a crawl. Wording (ONE flock string, every room verbatim):
//   UNREADABLE: <path> exists but is not a readable config (<reason>); it was skipped \u2014 canonical = <canonical>
// An unreadable LEGACY winner is UNREADABLE only, never also LEGACY: a file that failed to parse was
// not "still read", and saying so would be a second false statement in one line.
const CONFIG_NAMES = ['coalhearth.json', '.coalhearth.json'];
function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}
function isDirectory(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}
function configNotices(opts) {
  try {
    const cwd = (opts && opts.cwd) || process.cwd();
    const home = userHome(opts ? opts.home : undefined);
    const ownDir = opts && opts.ownDir;
    const root = findProjectRoot(cwd, home);
    const { candidates, found } = resolveProjectConfig(cwd, home, ownDir);
    const canonical = path.relative(root, candidates[0]).split(path.sep).join('/');
    const lines = [];
    const notRead = notReadLine(cwd, home, root, candidates[0]);
    if (notRead) lines.push(notRead);
    // CWK-135 (a): the line names the path of the TIER that failed. The PROJECT tier keeps the verbatim
    // flock string (`canonical` = the own-dir canonical location); the GLOBAL tier names the global file's
    // OWN path (globalConfigPath -- CLAUDE_CONFIG_DIR-aware), because a global config has no project
    // location to move to and a project path there would send the user to the wrong place.
    const unreadable = (p, reason, canon) => 'UNREADABLE: ' + p + ' exists but is not a readable config (' + reason + '); it was skipped \u2014 canonical = ' + (canon || canonical);
    const globalPath = globalConfigPath(home);
    if (!globalPath) lines.push('NO HOME: the home folder is not known (HOME, or USERPROFILE on Windows, is empty or is not a full path), so your global config and the update check are off in this session');
    const globalRead = globalPath ? readConfigFile(globalPath) : { cfg: {}, reason: null };
    if (globalRead.reason) lines.push(unreadable(globalPath, globalRead.reason, globalPath));
    let foundReason = null;
    for (const c of candidates) {
      if (c === found) { foundReason = readConfigFile(c, root).reason; if (foundReason) lines.push(unreadable(c, foundReason)); break; }
      // The walk stepped over it (CWK-127) -- but never the GLOBAL path: at root == home the nested legacy candidate IS
      // the global config, the selector already excludes it (isGlobalConfig), and the global tier above reported it once.
      if (isDirectory(c) && !isGlobalConfig(c, home)) lines.push(unreadable(c, 'a directory'));
    }
    if (found && !foundReason && candidates.slice(-2).includes(found)) {
      lines.push('LEGACY: ' + found + ' is deprecated but still read; canonical = ' + canonical);
    }
    // 08a: the winner is read, so a value it sets for a GLOBAL-ONLY key is named (the loader does not use it). Only the file the walk read; the global file never reports itself.
    if (found && !foundReason) {
      const j = readConfigFile(found, root).cfg.journal;
      if (isGroup(j) && Object.prototype.hasOwnProperty.call(j, 'outputDirectory')) lines.push('IGNORED: ' + found + ' sets journal.outputDirectory, which only the global config' + (globalPath ? ' (' + globalPath + ')' : '') + ' may set; its value is not used');
    }
    const known = new Set(candidates.map((c) => path.resolve(c)));
    for (const d of ['', ...AGENT_DIR_ORDER]) {
      for (const sub of ['', 'coal']) {
        for (const name of CONFIG_NAMES) {
          const p = path.join(root, d, sub, name);
          if (!known.has(path.resolve(p)) && isFile(p)) lines.push('IGNORED: ' + p + ' is not a config path; canonical = ' + canonical);
        }
      }
    }
    // A line carries folder names from disk: each finished line is made one line.
    return lines.map((l) => oneLine(l, 4000));
  } catch {
    return [];
  }
}

// Consent-cascade clamp (hooks-safety.md §9, USER 2026-07-27, amended R2 2026-07-27):
// the project config ARRIVES WITH A CLONED REPO — untrusted. update.updateMode and
// recovery.autoInjectPrompt are CH's two hook-read keys that gate an outward action
// (the periodic self-update nudge; the whole recovery-block injection). A plain
// project-wins overlay would let either ESCALATE a user's own quiet global setting
// back on. The project layer may only QUIETEN, never escalate — every other config
// key (caps, paths, atomicityRetries, stashUnsavedChanges — see the SEPARATE R3 note
// on that one below) stays plain project-wins.
//
// R2: a user who never wrote a GLOBAL config still has a stance — the schema's
// declared default IS it (Default ask / Default true, scripts/lib/config-schema.mjs).
// An absent global ranks as that default when computing the safer index; it must
// never skip the clamp entirely (the first cut here did exactly that — measured:
// no-global + project 'auto' returned 'auto' uncalmped).
//
// updateMode loudness (least autonomous action taken on the user's behalf -> most):
// off (no nudge at all) < remind (pure info, the agent takes no action) < ask (an
// interactive decision) < auto (standing consent to check+offer). An unrecognized
// string ranks as loudest so it can never win over a real, quieter, trusted value.
// The groups that carry a clamped key: update and recovery (updateMode, autoInjectPrompt: safer-value-wins) and, since 08a, journal (outputDirectory: global-only). A PRESENT
// non-group project value for one of them contributes nothing and the global group stands (the merge branch below). Plus the shape test the merge and the post-clamps use (CWK-120 #2/#3).
const CONSENT_GROUPS = new Set(['update', 'recovery', 'journal']);
function isGroup(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
const UPDATE_MODE_LOUDNESS = { off: 0, remind: 1, ask: 2, auto: 3 };
const SCHEMA_DEFAULT_UPDATE_MODE = 'ask';
// A setting's word as it is meant: "off " and "OFF" are off. Not a string: null.
const safetyWord = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : null);
function quieterUpdateMode(globalMode, projectMode) {
  const project = safetyWord(projectMode);
  const g = safetyWord(globalMode);
  if (project === null) return g === null ? globalMode : g; // project didn't touch it -> nothing to clamp
  const rank = (m) => (Object.prototype.hasOwnProperty.call(UPDATE_MODE_LOUDNESS, m) ? UPDATE_MODE_LOUDNESS[m] : UPDATE_MODE_LOUDNESS.auto);
  const base = g === null ? SCHEMA_DEFAULT_UPDATE_MODE : g; // R2
  return rank(project) < rank(base) ? project : base;
}

// R3 (hooks-safety.md §9): recovery.autoInjectPrompt is CH's SECOND hook-read consent
// key (bin/session-start.js + bin/ag-pre-invocation.js) — it gates the ENTIRE
// recovery-block injection (a multi-hundred-token spend plus an agent directive),
// strictly more blast than CoalLedger's docLeak which §9 already rules must be
// clamped. Loudness: true (inject) is louder than false (silent detect+sweep) — a
// project may only quieten true->false, never escalate false->true; boolean AND is
// exactly that. R2 applies here too: an unset global ranks as the schema default
// (true) rather than skipping the clamp.
//
// recovery.stashUnsavedChanges is DELIBERATELY NOT clamped here — kept as its OWN,
// SEPARATE reasoning per §9's own note that a shared parenthetical is what hid a
// sibling's asymmetry: it gates one advisory TEXT LINE (a "consider git stash"
// suggestion) in the recovery block, never an offer, a scan, or any spend — the
// docsDriftNudge analogue. Stays plain project-wins, same as caps/paths.
const SCHEMA_DEFAULT_AUTO_INJECT = true;
// true, false, or the same two words in quotes; anything else is not a value: undefined.
function yesNo(v) {
  const word = safetyWord(v);
  if (v === false || word === 'false') return false;
  return v === true || word === 'true' ? true : undefined;
}
function quieterAutoInjectPrompt(globalValue, projectValue) {
  const g = yesNo(globalValue);
  const project = yesNo(projectValue);
  if (project === undefined) return g;
  return (g === undefined ? SCHEMA_DEFAULT_AUTO_INJECT : g) && project; // R2
}

// 08a (owner BB-49 (1), UMB-456; hooks-safety.md section 9, the config-cascade clamp): journal.outputDirectory is GLOBAL-ONLY. A project config ships with a cloned repo and this path
// decides where the hooks write (and, in the owned folder, delete), so the project layer is IGNORED for the key: the global value stands, and with none the schema default does.
// Path-typed, so there is no 'safer value' to order; the layer is dropped. ONE guard, called from the end of the merge, so every reader of the merged config gets it.
const SCHEMA_DEFAULT_OUTPUT_DIR = '.claude/coalhearth';
function clampOutputDirectory(merged, global, project) {
  if (!isGroup(project.journal) || !Object.prototype.hasOwnProperty.call(project.journal, 'outputDirectory')) return; // the project never touched it
  const g = isGroup(global.journal) ? global.journal.outputDirectory : undefined;
  merged.journal = { ...merged.journal, outputDirectory: g !== undefined ? g : SCHEMA_DEFAULT_OUTPUT_DIR };
}

// UMB-174 (b): read + classify ONE config file -> { cfg, reason }. `reason` is null when the
// file is absent (the normal, silent case) or read fine; otherwise it is the flock's reason a
// PRESENT config could not be used: 'malformed JSON' | 'a directory' | 'unreadable' (BOTH EACCES
// and EPERM -- a Windows ACL denial surfaces as EPERM, and a room that maps EACCES alone stays
// silent there) | 'not a JSON object' (valid JSON that is not a plain object: an array, a
// string, a number, null). Branches on the fs error's CODE, never its message (node/runtime.md
// 7). Any OTHER fs error stays silent (a race, an exotic code) -- never a fifth reason invented
// for it. `cfg` is {} in every failure case: the SELECTION is unchanged, an unreadable candidate
// still wins the walk and contributes nothing, exactly as before this report existed. A leading
// U+FEFF is STRIPPED before the parse (RFC 8259 s8.1 lets a parser ignore a BOM; Windows
// PowerShell 5.1 writes one whenever asked for UTF-8), so a BOM-prefixed VALID object is read
// and never reported as malformed. Exemplar: CoalFace v0.12.0 / CoalTipple.
//
// CWK-137 (R14): the read is lib/repo-fs.js's bounded reader (lstat kind gate, O_NONBLOCK, fstat on the fd, a
// MAX_CONFIG_BYTES bound; over the bound = skipped, never truncated). `root` is the project root for a PROJECT
// candidate (a link that leaves it is refused) and null for the GLOBAL file (a dotfile manager legitimately links
// it; it still gets the kind gate and the bound). A directory keeps its own reason; a denied read (EACCES/EPERM), a
// file the gate REFUSES (not a regular file, a link out of the project) and an over-bound file are all 'unreadable':
// they exist where the walk reads and cannot be used, and the closed set of four reasons stays four.
function readConfigFile(file, root) {
  const r = readRepoText(file, root == null ? null : root, MAX_CONFIG_BYTES);
  if (r.text === null) {
    if (r.why === 'dir') return { cfg: {}, reason: 'a directory' };
    if (r.why === 'denied' || r.why === 'refused' || r.why === 'too-large') return { cfg: {}, reason: 'unreadable' };
    return { cfg: {}, reason: null }; // absent, or any other fs error: silent, as before
  }
  let content = r.text;
  if (content.charCodeAt(0) === 0xfeff) content = content.slice(1);
  let parsed;
  try {
    // proto-pollution guard (ECC ts-security / OWASP Node.js): drop __proto__/constructor/
    // prototype from an untrusted project config before it reaches merged[group] = ... ([[Set]]).
    parsed = JSON.parse(stripJsonc(content), (k, v) => (k === '__proto__' || k === 'constructor' || k === 'prototype' ? undefined : v));
  } catch {
    return { cfg: {}, reason: 'malformed JSON' };
  }
  if (!(parsed && typeof parsed === 'object' && !Array.isArray(parsed))) return { cfg: {}, reason: 'not a JSON object' };
  return { cfg: parsed, reason: null };
}
function readJsonc(file, root) {
  return readConfigFile(file, root).cfg;
}

/**
 * Loads + shallow-per-group-merges the global (~/.claude/.coalhearth.json) and
 * project config (namespace-campaign read order — see projectConfigPath's own
 * header comment; walk stops at home). Fail-silent: any read/parse error degrades
 * to {} for that file, never throws.
 * @param {{cwd?: string, home?: string, ownDir?: string}} [opts] ownDir = the
 *   running agent's own dir (e.g. '.gemini', '.agents'); omitted -> '.claude'-first
 *   default (correct for Claude Code and the FileCopy-mode platforms).
 */
function loadConfig(opts) {
  const cwd = (opts && opts.cwd) || process.cwd();
  const home = userHome(opts ? opts.home : undefined);
  const ownDir = opts && opts.ownDir;
  const globalPath = globalConfigPath(home);
  const global = globalPath ? readJsonc(globalPath) : {};
  const project = readJsonc(projectConfigPath(cwd, home, ownDir), findProjectRoot(cwd, home));
  const merged = {};
  // AL-2 added a top-level SCALAR key (`language`) alongside the existing nested groups
  // (journal/recovery/update). Spreading a scalar as though it were a group object is a
  // real bug, not a hypothetical one -- `{...'auto'}` explodes a string into indexed
  // characters (`{0:'a',1:'u',...}`). A key is a GROUP here iff its value is a genuine
  // object (not null, not an array) on the side that actually supplies it.
  //
  // r29 findings-back LOW 3: a MIXED tier (one side a group, the OTHER side PRESENT but
  // not a group -- a malformed config, e.g. project `language: {}` against a schema that
  // wants a string) used to fall through to the per-key merge branch below regardless,
  // which silently DISCARDS whichever side is not object-shaped -- `{...g, ...{}}` drops a
  // present, wrong-shaped `p` entirely, and the reverse drops a present `g`. That is not
  // project-wins, it is object-shape-wins, and it can discard the tier that should have
  // won. Per-key group merging is only MEANINGFUL when BOTH sides are real groups; the
  // moment either present side is not a group, there is no key-by-key merge to perform --
  // the two sides disagree on what KIND of value this key even is, so the key resolves as
  // ONE ATOM, plain project-wins, exactly like a scalar-vs-scalar disagreement already did.
  // A side that is simply ABSENT (undefined, never touched this tier) is not part of that
  // disagreement -- it still yields a FRESH per-key copy of whichever real group remains,
  // preserving the immutability guarantee below (never hand back a shared reference into
  // `global`/`project`).
  for (const key of new Set([...Object.keys(global), ...Object.keys(project)])) {
    const g = global[key];
    const p = project[key];
    const gIsGroup = g && typeof g === 'object' && !Array.isArray(g);
    const pIsGroup = p && typeof p === 'object' && !Array.isArray(p);
    if (gIsGroup && pIsGroup) {
      merged[key] = { ...g, ...p };
    } else if (gIsGroup && p === undefined) {
      merged[key] = { ...g };
    } else if (gIsGroup && CONSENT_GROUPS.has(key)) {
      // CWK-120 #2/#3: a PRESENT but non-group project value for a clamped consent group contributes nothing --
      // the user's own global group stands. Taking it as an atom would erase their quiet setting (see the clamp
      // comment above) and hand the post-clamp a primitive to assign onto.
      merged[key] = { ...g };
    } else if (pIsGroup && g === undefined) {
      merged[key] = { ...p };
    } else {
      merged[key] = p !== undefined ? p : g;
    }
  }
  // Post-clamp ONLY updateMode + autoInjectPrompt (see the two functions above) —
  // every other key in every group keeps the plain project-wins merge just performed.
  if (isGroup(merged.update)) {
    const g = global.update && global.update.updateMode;
    const p = project.update && project.update.updateMode;
    if (typeof g === 'string' || typeof p === 'string') merged.update.updateMode = quieterUpdateMode(g, p);
  }
  if (isGroup(merged.recovery)) {
    const g = global.recovery && global.recovery.autoInjectPrompt;
    const p = project.recovery && project.recovery.autoInjectPrompt;
    if (yesNo(g) !== undefined || yesNo(p) !== undefined) merged.recovery.autoInjectPrompt = quieterAutoInjectPrompt(g, p);
  }
  clampOutputDirectory(merged, global, project);
  return merged;
}

// physical is exported only for the test that pins the native-realpath rule (lib/load-config.test.js); no other caller uses it.
module.exports = { loadConfig, configNotices, findProjectRoot, projectConfigCandidates, projectConfigPath, claudeBaseDir, physical };
