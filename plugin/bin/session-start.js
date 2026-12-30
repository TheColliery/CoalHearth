#!/usr/bin/env node
'use strict';
// CoalHearth SessionStart hook (Phoenix-13 hook: fail-silent, zero-dep, no network,
// no spawn, never process.exit — see hooks-safety.md). Detects a session the
// HandoffJournal marked in_progress and injects the ResumeEngine's
// recovery markdown on the sanctioned SessionStart channel (§13). NO-USER (a
// headless/cron invocation) is safe by construction: the hook only PRINTS —
// it never asks anything, so there's no consent step to skip.
const fs = require('node:fs');
const path = require('node:path');
const { ResumeEngine, READ_ONLY_NOTE } = require('../lib/resume-engine.js');
const { findWorkspaceRoot, selfIgnoreWarning } = require('../lib/contained-dir.js');
const { readRepoFileBounded, writeTempExclusive, MAX_STAMP_BYTES } = require('../lib/repo-fs.js');
const { userHome } = require('../lib/user-home.js');
// Shared with post-tool-use.js — both hooks MUST resolve the journal dir IDENTICALLY
// (this honors CLAUDE_CONFIG_DIR). The earlier inline copy hardcoded '.claude', so a
// custom config dir silently diverged the WRITE path (post-tool) from the READ path
// (session-start) and broke warm-resume — the whole value-prop (work-review MED #1).
const { loadConfig, configNotices } = require('../lib/load-config.js');

// Self-update is kind-1 (series-standard, mirrors the CoalBoard/CoalTipple conductor):
// the HOOK only SCHEDULES (a throttled, crash-safe stamp — written BEFORE the directive
// prints, so a crash never re-nags; no network ever, Phoenix #7); the AGENT verifies the
// newest release online (the /coalhearth:update procedure) and offers the update.
function updateDue(config) {
  try {
    const u = (config && config.update) || {};
    if (String(u.updateMode || 'ask').toLowerCase() === 'off') return false;
    // Clamp on read: an out-of-range updateCheckDays silently degrades to the default
    // (14), never misbehaves — updateCheckDays:0 must NOT mean "nag every session".
    const days = (Number.isInteger(u.updateCheckDays) && u.updateCheckDays >= 1 && u.updateCheckDays <= 365) ? u.updateCheckDays : 14;
    // Namespace campaign (#69+#39, owner-designated 2026-08-08): the machine-global
    // scratch half moves to ~/.claude/coal/coalhearth/ (CoalWash's shipped
    // updateStampPath/oldUpdateStampPath/readUpdateStamp/writeUpdateStamp shape is the
    // copy source — kept INLINE here, not extracted to lib/, per hooks-safety.md's
    // hook-logic-stays-inline discipline). Read-new-fallback-old; write-new-drop-old
    // (no-old-version-leftover).
    const home = userHome();
    if (!home) return false; // no home: no place for the stamp, and without one the check would be due at every start
    const stamp = path.join(home, '.claude', 'coal', 'coalhearth', 'update-check');
    const oldStamp = path.join(home, '.claude', '.coalhearth-update-check');
    let last = 0;
    // CWK-137 (R14): a HOME file (root null: a dotfile manager may link it) but still a bounded regular-file read --
    // a FIFO or /dev/zero there is a hang or an allocation. Over MAX_STAMP_BYTES = skipped, so the check reads as due.
    for (const p of [stamp, oldStamp]) {
      const text = readRepoFileBounded(p, null, MAX_STAMP_BYTES);
      if (text === null) continue;
      // A stamp that is not a finite number, or that lies later than now, counts as no stamp: the check is due.
      const stamped = Number(String(text).trim());
      last = Number.isFinite(stamped) && stamped <= Date.now() ? stamped : 0;
      if (last) break;
    }
    const now = Date.now();
    if (last && now - last < days * 86400000) return false; // inside the window: not due
    // The stamp goes through a temp and a rename, never an in-place write, so a link at the name is replaced, not written through.
    let temp = null;
    try {
      fs.mkdirSync(path.dirname(stamp), { recursive: true });
      temp = writeTempExclusive(stamp, String(now));
      fs.renameSync(temp, stamp);
      temp = null;
      try { fs.rmSync(oldStamp, { force: true }); } catch {} // best-effort, no-old-version-leftover
    } catch {} // schedule: stamp the check now
    finally { if (temp !== null) { try { fs.rmSync(temp, { force: true }); } catch {} } }
    return true; // due — first run (last === 0) or the window has elapsed
  } catch { return false; }
}

// AL-2 (owner-signed) — 5 Standard Systems #2: factory AUTO follows the conversation's
// language, EN fallback, no extra work; `language` LOCKS it. A lock translates PROSE
// only — commands, paths, identifiers and config keys stay VERBATIM. The recognized
// values mirror scripts/lib/config-schema.mjs's enum (ESM, scripts/-only) -- duplicated
// here rather than imported, the same shape this file's updateMode/updateCheckDays
// clamps already take (bin/ is CJS, scripts/lib/*.mjs is ESM, and Phoenix #4 forecloses
// bridging that with an async import on a fail-silent sync entrypoint). Fail-safe
// polarity, same as the rest of this hook: absent, 'auto', or anything unrecognized
// emits NOTHING.
const LANGUAGE_VALUES = ['auto', 'th', 'en', 'ja', 'zh', 'es'];
function languageDirective(config) {
  const raw = config && config.language;
  const v = typeof raw === 'string' ? raw.toLowerCase() : '';
  if (!v || v === 'auto' || LANGUAGE_VALUES.indexOf(v) === -1) return '';
  return ' [CoalHearth] Language locked to \'' + v + '\': reply in that language, prose only — every command, path, identifier and config key stays verbatim.';
}

function main() {
  // CLAUDE_PROJECT_DIR names the project for every hook; the session cwd may sit elsewhere.
  const projectDir = process.env.CLAUDE_PROJECT_DIR;
  if (projectDir) { try { process.chdir(projectDir); } catch { /* keep the spawn cwd */ } }
  const config = loadConfig();
  const recovery = config.recovery || {};

  // UMB-133 — REPORT a legacy config hit or a config at a NON-candidate path, never skip it.
  // SessionStart is the ONLY entry point that reports (post-tool-use, user-prompt-submit and
  // the two AG adapters read the same config and stay silent: PostToolUse printing anything
  // would breach Phoenix #13, and none of the other three has a line it already prints every
  // session to ride on). TWO PATHS, ONE notice source, never twice: when the hook is already
  // speaking, the lines are APPENDED to the first emission (a one-shot via tail(), so recovery
  // + self-update together do not repeat it); when it would otherwise say nothing, they go out
  // as one standalone line at the end of main() on the SAME sanctioned SessionStart channel
  // (head's fixback ruling: hole (1) says "never silently skipped", and a report that fires
  // only when something else happens to be speaking is not that; hooks-safety.md 13 already
  // sanctions this channel, so this changes WHEN it speaks, never WHERE). The trigger is
  // narrow by construction — configNotices() is empty for a clean canonical config or none at
  // all, and then nothing is printed. configNotices never throws; the catch is the second
  // belt (Phoenix #4 — a failed probe never costs the hook its real job).
  let pendingNotice = '';
  try {
    const lines = configNotices();
    if (lines.length) pendingNotice = '\n' + lines.map((l) => '[CoalHearth] ' + l).join('\n');
  } catch {
    // fail-silent: no notice, hook carries on
  }
  const tail = () => {
    const t = languageDirective(config) + pendingNotice;
    pendingNotice = '';
    return t;
  };
  const engine = new ResumeEngine(config.journal || {}, recovery);

  // H5: the journal dir could not be created (a FILE occupies .claude/coalhearth, or a perms
  // block) — save()/detectAbortedSession then silently no-op FOREVER while the user believes
  // they're protected. Say so ONCE on the sanctioned SessionStart channel (Phoenix #13 allows
  // the resume channel), where the recovery block would otherwise render. Gated on a REAL
  // project existing here (hooks-safety.md §8): a stray cwd with no project at all is silent
  // and expected (containedOutputDir's own auto-anchor already refused it) — only warn when
  // there IS a project and its journal dir is still blocked, the actionable case.
  if (!engine.outputDir && findWorkspaceRoot(process.cwd())) {
    console.log((selfIgnoreWarning() || '[CoalHearth] Cannot create the journal directory (.claude/coalhearth) — a file may be occupying that path. Warm-resume protection is OFF until it is cleared.') + tail());
  }

  const aborted = engine.detectAbortedSession();
  if (engine.asideNote) pendingNotice += '\n' + engine.asideNote; // said once: with whatever speaks first, or alone
  if (aborted) {
    // Scoped resume-time orphan sweep (MEMORY.md Incident B): a killed worker leaves
    // scratch/worktree artifacts it could not clean up itself. Only fires on a real
    // resume, only removes allow-listed patterns, contained under cwd. Counts feed the
    // recovery prompt (which flags the killed workers' partial work as unrecoverable).
    // No argument: the sweep anchors to the resolved project root, the same tree the
    // journal was read from (hooks-safety.md §8 — raw cwd would aim the delete path at
    // a drifted subdir while the journal came from the root).
    // No sweep in a folder that is only read: the start that can mark does it.
    if (engine.outputDir) try {
      aborted._orphanSweep = engine.sweepOrphans();
    } catch {
      // fail-silent: a failed sweep never blocks the resume
    }

    // recovery.autoInjectPrompt (default true) gates the INJECTION only; marking resumed is
    // NOT flag-gated (a never-marked in_progress journal bleeds into the next session).
    if (recovery.autoInjectPrompt === false) {
      engine.markResumed(aborted);
    } else {
      // BUILD the recovery block FIRST (H4): generateHandoffPrompt is now array-coercion-safe,
      // but ordering still matters — mark resumed only AFTER a successful build, so a build that
      // somehow yields nothing does NOT leave the journal already 'resumed' with no block shown
      // (the permanently-unrecoverable bug). Mark BEFORE printing (v1.2.1 ordering) via the
      // shared ATOMIC markResumed (temp+rename, H6/H7) so a read-only-fs failure is
      // detected and the honest "may repeat" note appended — never a silent re-inject loop.
      const prompt = engine.generateHandoffPrompt(aborted);
      const markedResumed = engine.markResumed(aborted);
      let out = prompt;
      if (out && !markedResumed) {
        out += engine.readDir ? READ_ONLY_NOTE : '\n> ⚠️ Could not mark this session resumed (the journal was not written: the write failed, possibly on a read-only filesystem, or the journal changed since it was read). This recovery block may repeat next session.\n';
      }
      if (out) console.log(out + tail()); // sanctioned SessionStart context-injection channel (Phoenix #13)
    }
  }

  // Orthogonal to the resume path (its own off-switch is update.updateMode) — rides the
  // same sanctioned SessionStart context-injection channel.
  if (updateDue(config)) {
    console.log("[CoalHearth] [self-update due] Offer the update check; on a yes, do steps 1 and 2 of the /coalhearth:update command (`commands/update.md` in the plugin's folder) as they are written there, and check in no other way. With no network, or no answer from step 1, say so and name the update of step 2 for later (the command, or on a file-copy install the copy), without asking for it now. The hook only scheduled this." + tail());
  }

  // Nothing above spoke (tail() would have consumed the notice) but a stranded or legacy config
  // exists on this user's disk: say so on its own, carrying the language lock like every other
  // emission. Never reached with an empty notice, so the quiet case stays byte-silent.
  if (pendingNotice) {
    const standalone = pendingNotice.slice(1) + languageDirective(config);
    pendingNotice = '';
    console.log(standalone); // sanctioned SessionStart context-injection channel (Phoenix #13)
  }
}

try {
  main();
} catch {
  // Phoenix #4: fail-silent, never throw, never crash the parent agent.
}
// No process.exit() — Phoenix #4 (would truncate the sanctioned stdout write above).
