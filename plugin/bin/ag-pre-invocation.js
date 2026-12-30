#!/usr/bin/env node
// CoalHearth resume shim — the ONE session-start entry for every non-Claude-Code hook
// platform, discriminated by an argv mode (the CoalMine v3.11 pattern: named modes are
// exact-matched BEFORE the generic-truthy AG branch, so a named mode never falls through
// into the AG shape). Claude Code keeps its own bin/session-start.js.
//
//   'SessionStart' -> Gemini CLI: a GENUINE per-session SessionStart (fires startup/
//                     resume/clear), so no marker workaround is needed — fire as-is.
//                     Emit = Gemini's NESTED {"hookSpecificOutput":{"additionalContext"}}
//                     (geminicli.com/docs/hooks/reference, verified 2026-07-15 — the flat
//                     AG shape is silently DROPPED by Gemini's SessionStart).
//   'FileCopy'     -> the CC-shaped file-copy platforms (Copilot CLI sessionStart /
//                     Devin CLI SessionStart / Kiro agentSpawn / Augment SessionStart):
//                     each has a real session-start-class event (no marker), and their
//                     hook protocols model Claude Code's — emit = the plain CC stdout
//                     block (Augment's stdout inject is doc-verified; the rest are
//                     best-guess, named in each config's $comment).
//   anything else  -> Antigravity (the shipped template passes 'PreInvocation'): the
//                     original adapter below — AG has NO one-shot session-start event
//                     (SessionStart is a valid name but never fires in the AG CLI/IDE —
//                     pilot 2026-07-12), so warm-resume rides the FIRST `PreInvocation`
//                     of a session, guarded so it runs EXACTLY ONCE per session.
//
// Why AG needs a guard (and the journal-status transition is not enough): PreInvocation
// fires per model call (many times/session), and ag-post-tool-use.js re-writes the
// journal to `in_progress` after each tool call — so a status check alone would re-inject
// the recovery block every turn. The guard is a per-session marker file in os.tmpdir()
// (Phoenix #6 — session state in tmp, scoped by session id): first PreInvocation writes
// it and runs the resume check; every later PreInvocation of the same session sees it and
// returns immediately (the ~5ms happy path). The named modes skip the guard AND the
// session-key requirement entirely — their events already fire once per session.
//
// v1.2.1 write-ordering lesson (bin/session-start.js) is PRESERVED: the guard marker is
// written BEFORE the recovery block is emitted; if that write fails (e.g. a read-only
// tmp), the block still emits but carries an honest "may repeat" note — never a silent
// re-inject-every-turn loop. Phoenix-13 throughout: fail-silent, zero-dep, no network, no
// child process, no process.exit(); the ONLY emit is each platform's one sanctioned
// stdout channel (AG = the injectSteps JSON below).
//
// NOT validated live on ANY of these platforms (tier: works with): the emit shapes follow each
// platform's primary docs, but no live session has proven delivery of the injected context
// into the agent. Nothing here claims validated-on-<platform>.
//
// Deliberately NOT ported to any mode: the self-update nudge that session-start.js
// schedules. Its payload ("run claude plugin update coalhearth@coalhearth") is
// Claude-Code-plugin-specific; every platform this file serves installs by file-copy,
// so a CC plugin command would be a wrong instruction there.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ResumeEngine, READ_ONLY_NOTE } = require('../lib/resume-engine.js');
const { findWorkspaceRoot, selfIgnoreWarning } = require('../lib/contained-dir.js');
const { loadConfig } = require('../lib/load-config.js');
const { firstString } = require('../lib/journal-step.js');

// The argv mode table lives in the file header. Exact-match-first (CoalMine's ordering
// rule): 'SessionStart'/'FileCopy' are claimed here; ANY other value — the shipped AG
// template's 'PreInvocation', or none — is the Antigravity branch.
const MODE = process.argv[2] || '';
const GEMINI = MODE === 'SessionStart';
const FILE_COPY = MODE === 'FileCopy';

// Deterministic djb2 (Phoenix #8: same input -> same marker name, no random/time). Turns
// an arbitrary session key (UUID or a transcript path) into a filesystem-safe token, so
// the marker name is stable across a session's turns and collision-safe between sessions.
function hashKey(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (((h << 5) + h + s.charCodeAt(i)) >>> 0);
  return h.toString(36);
}

// The once-per-session marker folder is used only when it is this user's own and closed to others: a real
// directory (not a link), and on POSIX owned by our uid with no group/other write bit. Windows has no owner or
// mode bits to compare, so only the link and directory checks apply there.
// Fails closed: any throw (the folder vanished between mkdir and this check, or lstat is refused) is "not trusted".
function markerDirIsOwnPrivate(dir) {
  try {
    const st = fs.lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) return false;
    if (typeof process.getuid === 'function') {
      if (st.uid !== process.getuid()) return false;
      if ((st.mode & 0o022) !== 0) return false;
    }
    return true;
  } catch {
    return false;
  }
}

// 29el: the once-per-session marker is swept after seven days. One marker is written per Antigravity conversation and
// nothing else removes it, so the sweep runs where a NEW marker is written (the first PreInvocation of a conversation,
// never every turn). It removes only this folder's own regular ag-resume-<hash>.marker files older than
// MARKER_MAX_AGE_MS: never a link, never a folder, never a foreign file, never the marker just written. The folder is
// pinned to its literal realpath first, and each candidate's parent must resolve to that same folder. Age is the one
// time-based branch here, named as such. Fail-silent: any throw ends the sweep, and the hook still exits 0.
const MARKER_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MARKER_NAME = /^ag-resume-[0-9a-z]+\.marker$/;
// Open first, then judge the descriptor (a FIFO or a folder under the name is refused without a block: O_NONBLOCK),
// then re-check the name: it must not be a link and must still be the same file (dev and ino). Never a check by name
// alone followed by a use by name (node/runtime.md §5, the store's class 5).
function sweepOneMarker(p, real, now) {
  let fd;
  try { fd = fs.openSync(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0)); } catch { return; }
  let id;
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile() || now - st.mtimeMs <= MARKER_MAX_AGE_MS) return;
    id = { dev: st.dev, ino: st.ino };
  } finally {
    fs.closeSync(fd);
  }
  const link = fs.lstatSync(p);
  if (link.isSymbolicLink() || link.dev !== id.dev || link.ino !== id.ino) return;
  if (fs.realpathSync.native(path.dirname(p)) !== real) return;
  fs.unlinkSync(p);
}
function sweepStaleMarkers(dir, keepName, now) {
  try {
    const real = fs.realpathSync.native(dir);
    for (const name of fs.readdirSync(real)) {
      if (name === keepName || !MARKER_NAME.test(name)) continue;
      try {
        sweepOneMarker(path.join(real, name), real, now);
      } catch {
        // one entry that fails never stops the rest of the sweep
      }
    }
  } catch {
    // fail-silent: a folder that cannot be listed is simply not swept
  }
}

function main() {
  let raw = '';
  try { raw = fs.readFileSync(0, 'utf8'); } catch { /* no stdin -> no session key -> skip below */ }
  let payload = {};
  try { payload = JSON.parse(raw); } catch { /* garbage stdin -> {} -> skip below */ }

  // The payload names the AUTHORITATIVE workspace — AG's hook spawn cwd is NOT the
  // workspace (documented: hook cwd = the directory containing hooks.json); a mismatch
  // would silently aim the journal read/mark-resumed + sweep at the wrong dir.
  // `workspacePaths[0]` = the CURRENT AG spec's field (re-derived 2026-07-23); `cwd` is
  // kept as the legacy-AG + named-mode (Gemini/FileCopy) fallback. Mechanism = one-flock
  // with CoalFace's AG adapter: chdir ONCE at entry — safe here because CommonJS requires
  // are __dirname-anchored (cwd-independent) and every later path (config walk,
  // ResumeEngine root, sweep) is MEANT to be workspace-relative.
  // chdir-fail (absent dir) -> keep the spawn cwd, best-effort (Phoenix #12).
  const wsPaths = payload.workspacePaths;
  const wsCwd = (Array.isArray(wsPaths) && typeof wsPaths[0] === 'string' && wsPaths[0])
    ? wsPaths[0] : firstString(payload, ['cwd', 'Cwd']);
  if (wsCwd) { try { process.chdir(wsCwd); } catch { /* keep spawn cwd */ } }

  let markerWritten = true;
  if (!GEMINI && !FILE_COPY) {
    // AG only. The named modes ride a genuine once-per-session event, so they need
    // neither the key nor the marker below — a missing key must not block THEIR resume.

    // A per-session key is REQUIRED to guarantee once-per-session. `conversationId` =
    // the CURRENT spec's documented common field (re-derived 2026-07-23); the rest stay
    // defensive fallbacks (transcriptPath is also documented + per-conversation).
    // Absent -> we cannot dedupe across turns, so skip silently (Phoenix #12) rather
    // than risk re-injecting on every PreInvocation.
    const key = firstString(payload, ['conversationId', 'session_id', 'sessionId', 'transcript_path', 'transcriptPath']);
    if (!key) return;

    // The once-per-session guard is an ATOMIC create-exclusive latch (CodeQL js/insecure-
    // temporary-file, one-flock fix 2026-07-14). The marker lives in a private per-tool
    // subdir (mode 0o700 — closes the shared-/tmp exposure on Unix, a no-op on Windows), and
    // is created with the `wx` flag (O_CREAT|O_EXCL): the write atomically FAILS with EEXIST
    // if the path already exists in ANY form (a prior turn's marker, or an attacker's planted
    // file/symlink) — that EEXIST IS the "already ran this session" signal, so it kills the
    // old check-then-write TOCTOU race AND refuses to write through a symlink target in one
    // syscall.
    // The wx flag guards the marker FILE; the subdir needs its own guard: mkdirSync(recursive)
    // SILENTLY succeeds on a PRE-PLANTED symlink at markerDir (following it, the 0o700 mode NOT
    // applied), so the wx marker would then write THROUGH it into an attacker's dir. markerDirIsOwnPrivate
    // (lstat, does NOT follow the link) rejects a symlink, a non-directory, a folder another uid owns, and a
    // folder another user can write to — routed to the SAME branch as a marker-write failure (CH emits with the note).
    // AG's Stop is per-RESPONSE (many/session), so there is no per-session "completion" hook to
    // delete the marker on. The seven-day sweep below removes it instead (29el).
    const markerDir = path.join(os.tmpdir(), 'coalhearth');
    const marker = path.join(markerDir, `ag-resume-${hashKey(key)}.marker`);
    // Write the guard BEFORE emitting (v1.2.1 ordering). Only the wx MARKER write's EEXIST means
    // "this session already ran" -> silent return. Setup failures (mkdirSync throws, e.g. EEXIST
    // because a FILE sits at the folder name; or the folder is refused by markerDirIsOwnPrivate)
    // are not that signal: markerWritten=false, and the block still emits (CH's recovery payload
    // is worth repeating) with an honest "may repeat" note appended below.
    try {
      fs.mkdirSync(markerDir, { recursive: true, mode: 0o700 });
    } catch {
      markerWritten = false; // the folder could not be created (a file sits at its name, or tmp is read-only)
    }
    if (markerWritten) {
      if (!markerDirIsOwnPrivate(markerDir)) {
        markerWritten = false; // not ours, open to others, or not a folder: never read or write a marker there
      } else {
        try {
          // Owner-only (0600): the marker is this user's, never readable by another account on a shared tmp.
          fs.writeFileSync(marker, '', { flag: 'wx', mode: 0o600 });
        } catch (err) {
          if (err && err.code === 'EEXIST') return; // this session already did its resume check
          markerWritten = false; // the temp write failed (read-only / unwritable)
        }
        if (markerWritten) sweepStaleMarkers(markerDir, path.basename(marker), Date.now());
      }
    }
  }

  // ownDir (namespace campaign #69+#39): this file's own mode booleans ARE the running
  // agent's identity, so they feed the SAME identity into the project-config read order
  // (lib/load-config.js's own header explains why `.claude` cannot be hardcoded here).
  // FileCopy covers 4 platforms with no clean match in the .claude/.agents/.gemini set
  // -> omit ownDir, same `.claude`-first default as today.
  const ownDir = GEMINI ? '.gemini' : (FILE_COPY ? undefined : '.agents');
  const config = loadConfig({ ownDir });
  const recovery = config.recovery || {};
  const engine = new ResumeEngine(config.journal || {}, recovery);

  // One sanctioned emit per platform (Phoenix #13), shared by the H5 note AND the recovery
  // block so both ride the right channel: Gemini's SessionStart injects ONLY via the nested
  // hookSpecificOutput field (geminicli.com/docs/hooks/reference, verified 2026-07-15 — the
  // flat AG shape is dropped there); the CC-shaped file-copy platforms take the plain stdout
  // block (bin/session-start.js's channel); AG takes the CURRENT PreInvocation output
  // contract {"injectSteps":[{"ephemeralMessage":...}]} (camelCase protojson, re-derived
  // 2026-07-23 from the installed engine's own docs — the pilot-era `additionalContext`
  // key is a DEAD LETTER there, 0 hits in the engine; no dual-emit, protojson may reject
  // an unknown field and drop the whole payload). ephemeralMessage = a transient system
  // message — the right class for a recovery block (userMessage would fabricate a user turn).
  const emit = (text) => {
    if (GEMINI) console.log(JSON.stringify({ hookSpecificOutput: { additionalContext: text } }));
    else if (FILE_COPY) console.log(text);
    else console.log(JSON.stringify({ injectSteps: [{ ephemeralMessage: text }] }));
  };

  // H5: the journal dir could not be created (a FILE occupies .claude/coalhearth, or perms) —
  // warm-resume then silently no-ops FOREVER. Signal it once (AG is once-per-session-guarded
  // above; the named modes fire once natively) and stop — there is nothing to resume. Gated on
  // a REAL project existing here (hooks-safety.md §8): a stray/no-project cwd is silent and
  // expected (containedOutputDir's own auto-anchor already refused it, same as the CC hook) —
  // only warn when there IS a project and its journal dir is still blocked.
  // The warning and a block read from a folder that is only read leave in ONE emit: two objects are not an answer.
  const blocked = !engine.outputDir && findWorkspaceRoot(process.cwd());
  const warning = blocked ? (selfIgnoreWarning() || '[CoalHearth] Cannot create the journal directory (.claude/coalhearth) — a file may be occupying that path. Warm-resume protection is OFF until it is cleared.') : '';
  if (blocked && !engine.readDir) { emit(warning); return; }
  if (!engine.outputDir && !engine.readDir) return; // no real project here -> nothing to resume, stay silent

  const aborted = engine.detectAbortedSession();
  const aside = engine.asideNote; // a journal that could not be used: said with the recovery block, or alone
  const say = (...parts) => { const text = parts.filter(Boolean).join('\n'); if (text) emit(text); };
  const sayAside = () => say(warning, aside);
  if (!aborted) { sayAside(); return; } // nothing to resume (the once-per-session check still ran)

  // Scoped resume-time orphan sweep (MEMORY.md Incident B) — same as the CC adapter:
  // no argument, so the delete path anchors to the resolved project root rather than a
  // drifted cwd (hooks-safety.md §8). The entry chdir already put us in the workspace.
  // No sweep in a folder that is only read: the start that can mark does it.
  if (engine.outputDir) try {
    aborted._orphanSweep = engine.sweepOrphans();
  } catch {
    // fail-silent: a failed sweep never blocks the resume
  }

  // recovery.autoInjectPrompt gates the INJECTION only; marking resumed is NOT flag-gated —
  // a dead session A left unmarked would (via the status proxy) leak its modifiedFiles/
  // inFlightAgents into session B's first journal save (rot-canary HIGH 2026-07-13). The
  // id-keyed sameSession (recordStep) is now the primary guard, but marking still stops a
  // later boot from re-detecting. CC-adapter parity.
  if (recovery.autoInjectPrompt === false) {
    engine.markResumed(aborted);
    sayAside();
    return;
  }

  // BUILD first (H4): generateHandoffPrompt is array-coercion-safe, but mark resumed only
  // AFTER a successful build so a nothing-built path never leaves the journal 'resumed' with
  // no block. Mark BEFORE emitting (v1.2.1 ordering) via the shared ATOMIC markResumed (temp+rename
  // temp+rename, H6/H7) so a read-only-fs failure is reported, never a silent re-inject loop.
  let prompt = engine.generateHandoffPrompt(aborted);
  if (!prompt) { sayAside(); return; }
  const markedResumed = engine.markResumed(aborted);
  if (!markerWritten) {
    prompt += '\n> ⚠️ Could not persist the once-per-session marker (the temp write failed, or the marker folder was refused: not this user\'s own, open to others, or not a folder). This recovery block may repeat on the next model call.\n';
  }
  if (!markedResumed) {
    prompt += engine.readDir ? READ_ONLY_NOTE : '\n> ⚠️ Could not mark this session resumed (the journal was not written: the write failed, possibly on a read-only filesystem, or the journal changed since it was read). This recovery block may repeat next session, and the interrupted session\'s file list may bleed into this session\'s journal.\n';
  }
  say(warning, prompt, aside);
}

try {
  main();
} catch {
  // Phoenix #4: fail-silent, never throw, never crash the parent agent.
}
// No process.exit() — Phoenix #4 (would truncate the sanctioned stdout write above).
