// CoalHearth state-snapshot builder — reads the local workspace (task.md, AGENTS.md)
// plus what the PostToolUse hook itself observed to construct the HandoffJournal
// state, replacing the BLUEPRINT §4B stub helpers with real (best-effort) parsers.
// Zero-dep (fs/path built-ins only), fail-silent per hooks-safety.md: every reader
// degrades to an empty default rather than throwing — a missing task.md is normal,
// not an error. NO child processes (Phoenix #5 — the earlier best-effort
// `git status` spawn violated it AND cost a spawn per tool call on big repos;
// audit 2026-07-02 MED): modifiedFiles now accumulates from the file paths the
// hook SEES in tool calls — a more accurate "what changed this session" than
// git status (which also lists pre-session dirt), and free.
'use strict';

const path = require('node:path');
const { readRepoText, isContained, MAX_DOC_BYTES } = require('./repo-fs.js');
const { splitLines } = require('./read-text.cjs');

const CHECKLIST_RE = /^\s*[-*]\s+\[( |x|X)\]\s+(\S.*)$/; // the capture starts at a non-space: `\s` and `.` overlap on whitespace, so a failed match re-read the run

// task.md convention: first `# ` or `## Goal` heading = the goal; a checklist of
// `- [ ] task` / `- [x] task` lines = the checklist; unchecked items double as
// nextSteps (the plan not yet done).
// `why` is the reader's word for a file that is there and was not read, else null.
function parseTaskMd(dir) {
  // CWK-137 (R14): task.md is a file the CLONED REPO supplies, so it is read through lib/repo-fs.js's bounded reader,
  // contained in the workspace: a link that leaves it, a device, a FIFO, a directory or an over-bound file is skipped
  // (never opened, never truncated) exactly like a missing one. The tree it names is `dir` itself (root = dir).
  const { text, why } = readRepoText(path.join(dir, 'task.md'), dir, MAX_DOC_BYTES);
  if (text === null) return { goal: '', checklist: [], nextSteps: [], why }; // no task.md (or one we refuse to read) -> nothing to report, not an error

  const lines = splitLines(text); // CRLF, LF or a lone CR: a file saved with a bare CR is read line by line too
  let goal = '';
  const checklist = [];
  const nextSteps = [];
  for (const line of lines) {
    const box = line.match(CHECKLIST_RE);
    if (box) {
      const done = box[1].toLowerCase() === 'x';
      const task = box[2].trim();
      checklist.push({ task, status: done ? 'done' : 'todo' });
      if (!done) nextSteps.push(task);
      continue;
    }
    if (!goal) {
      const heading = line.match(/^#{1,2}\s+(\S.*)$/);
      if (heading) goal = heading[1].trim();
    }
  }
  return { goal, checklist, nextSteps, why };
}

// AGENTS.md convention: a "## Constraints" or "## Working Rules" section's bullet
// lines. Best-effort — absent section/file -> empty list, never a hard requirement. `why` as in parseTaskMd.
function parseConstraints(dir) {
  // CWK-137 (R14): AGENTS.md is repo-supplied -- same bounded, contained read as task.md above.
  const { text, why } = readRepoText(path.join(dir, 'AGENTS.md'), dir, MAX_DOC_BYTES);
  if (text === null) return { constraints: [], why };
  // Stop at the next `## ` heading OR true end-of-input. Use `(?![\s\S])` for
  // end-of-input, NOT `\Z` — JS regex has no `\Z` anchor, it matches a literal "Z",
  // so when Constraints is the LAST section the lazy body finds no stop point and
  // the whole match silently fails -> constraints dropped, resumed agent loses its
  // guardrails (audit 2026-07-02 HIGH).
  //
  // The heading line matches `(?=\s*(?:[^\w\s]|$)).*$` after the keyword, not `\s*$`
  // right after it (2026-07-31 audit, HIGH): a bare `\s*$` required the keyword to be
  // the ENTIRE heading, so any suffix -- "## Working Rules (every session)",
  // "## Constraints -- v2" -- broke the `$` anchor and silently dropped the whole
  // section.
  //
  // A plain `\b` (station-3 findings-back, M2, 2026-07-31) is not enough: `text.match`
  // is non-global, so the FIRST satisfying heading wins, and `\b` alone accepts a
  // decoy heading that just happens to start with the keyword and continue as an
  // ordinary phrase -- "## Constraints notes about foo" -- silently shadowing a real
  // "## Constraints" section further down (wrong content, no error; worse than the
  // suffix bug, which at least produced an empty, visibly-suspicious `[]`). The
  // lookahead requires whatever follows the keyword (after optional whitespace) to be
  // either end-of-line or a NON-word, NON-whitespace character -- punctuation like
  // `(`, `-`, `:`, an em dash -- so "(every session)" and "-- v2" still open a section
  // (their first non-space character is punctuation) while "notes about foo" does not
  // (its first non-space character is a letter, i.e. a genuine second word). This also
  // subsumes what a trailing `\b` would have guarded (M1): "## Constraintsy stuff"
  // fails the same lookahead, because the character right after "Constraints" is the
  // word character "y", neither end-of-line nor non-word/non-whitespace.
  //
  // Deliberately still NOT matched, so a suffix is "tolerated", not "any suffix
  // accepted" -- record kept honest rather than restated as fully solved. Two
  // families still silently drop: a suffix that continues directly as a WORD
  // CHARACTER with no separator ("## Constraints_v2", "## Working Rules2026") or a
  // double space the literal alternation doesn't special-case ("## Working  Rules");
  // and the whole "keyword + space + plain word" family the lookahead exists to
  // reject -- "## Constraints v2", "## Constraints 2026", "## Constraints and
  // Guardrails", "## Working Rules for contributors" all drop too, because a version
  // tag or topic phrase written as a separate word is, to this regex, indistinguishable
  // from the decoy shape it was built to refuse (station-3 M2). Pre-existing in the
  // first family, a deliberate trade in the second -- not a regression either way: the
  // accept-set here is a strict SUPERSET of what the pre-2026-07-31 `\s*$` anchor ever
  // matched (verified across 28 heading shapes), so every one of these was ALREADY
  // dropping before this fix; nothing that used to work now doesn't. And the failure
  // is paid in the SAFE direction -- `[]` (visibly empty, not silently wrong) -- which
  // is the whole point of narrowing the OPENER instead of ranking matches: an opener
  // that only widens the accept-set can misfire toward wrong content (M2's decoy);
  // narrowing it can only misfire toward empty.
  //
  // ASCII-only residual (non-blocking, watch on THIS project specifically -- its own
  // governance is bilingual TH/EN): `\w` has no `u` flag, so a non-ASCII second word
  // PASSES where an ASCII one drops -- "## Working Rules ทุกเซสชัน" matches, "##
  // Working Rules for agents" does not. Errs toward matching, so a non-ASCII decoy
  // heading could in principle still shadow a real section the way M2's ASCII decoy
  // did before this fix. Narrow enough not to fix here.
  //
  // ponytail: parseTaskMd (this file, :21-49) line-scans with no ^/$ semantics and
  // nothing to anchor wrong -- porting parseConstraints to that shape removes the
  // anchor-bug surface by construction. Next unit, not this one.
  const section = text.match(/^##\s*(Constraints|Working Rules)(?=\s*(?:[^\w\s]|$)).*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im);
  if (!section) return { constraints: [], why };
  const constraints = splitLines(section[2])
    .map((l) => l.match(/^\s*[-*]\s+(\S.*)$/))
    .filter(Boolean)
    .map((m) => m[1].trim());
  return { constraints, why };
}

// Accumulate "what changed this session" from what the hook observes: the prior
// journal's list + the file the current tool call touched. Pure lexical merge —
// no spawn, no git (Phoenix #5), no realpath on the hot path. Paths are stored
// relative to cwd when inside it (readable in the recovery block), absolute
// otherwise. Deduped, order-preserving. (A symlinked workspace where cwd and the
// payload path disagree on the /private prefix is a rare cosmetic case — the
// file is still captured, just absolute; not worth a hot-path realpath. The
// hermetic tests realpath their own tmpdir sandbox so the macOS /private-symlink
// artifact doesn't make an equality assertion flap.)
function mergeModifiedFiles(cwd, priorFiles, touchedFile) {
  const files = Array.isArray(priorFiles) ? priorFiles.filter((f) => typeof f === 'string' && f) : [];
  if (typeof touchedFile === 'string' && touchedFile) {
    const abs = path.resolve(cwd, touchedFile);
    const entry = isContained(abs, cwd) && path.relative(cwd, abs) ? path.relative(cwd, abs) : touchedFile;
    if (!files.includes(entry)) files.push(entry);
  }
  return files;
}

// Accumulate in-flight subagent spawns (Incident E, MEMORY.md Field Evidence): the
// PostToolUse hook sees every Agent/Task spawn call, so recording each lets a resume
// LIST which subs were running at interruption + where their residue lives. HONEST
// SCOPE: this does NOT recover a dead sub's WORK (that would need the sub itself to
// journal, which the parent can't force) — it RECORDS the sub existed, so main/human
// can re-spawn or reconstruct. Prior list + at most this call's one spawn, deduped
// on the full record (a re-run never re-adds the same spawn — the hook fires once
// per tool call — but the guard is cheap and defensive). Order-preserving.
function mergeInFlightAgents(priorAgents, spawn) {
  const agents = Array.isArray(priorAgents)
    ? priorAgents.filter((a) => a && typeof a === 'object' && !Array.isArray(a))
    : [];
  if (spawn && typeof spawn === 'object') {
    const dup = agents.some(
      (a) =>
        a.description === spawn.description &&
        a.subagentType === spawn.subagentType &&
        a.outputPath === spawn.outputPath &&
        a.spawnedAt === spawn.spawnedAt
    );
    if (!dup) agents.push(spawn);
  }
  return agents;
}

// A carried-forward drop count (lib/journal-cap.js): a positive whole number or nothing, so a hostile prior value (a string, a
// negative, NaN) can never become a field.
function droppedCount(key, prior) {
  return Number.isFinite(prior) && prior > 0 ? { [key]: Math.floor(prior) } : {};
}

// A file that is there and was not read, with the reader's reason (the recovery block says so, never "(none)"). An absent file is not
// unread. The value is the word of the read that made this snapshot, not the file's bytes.
function unreadFiles(whys) {
  const out = {};
  for (const [name, why] of Object.entries(whys)) if (why !== null && why !== 'absent') out[name] = why;
  return Object.keys(out).length ? { unreadFiles: out } : {};
}

/**
 * Builds the HandoffJournal state snapshot from the local workspace.
 * @param {string} [cwd] workspace root to read from (default process.cwd()).
 * @param {{sessionId?: string, transcriptPath?: string, priorModifiedFiles?: string[],
 *          touchedFile?: string, priorInFlightAgents?: Array, spawn?: Object,
 *          priorModifiedFilesDropped?: number, priorInFlightAgentsDropped?: number}} [opts]
 *   sessionId = the hook payload's session id — WHO owns this journal (H3 identity: the
 *     resume block prints it, recordStep matches it so a second session in the same
 *     workspace can't clobber this one, CoalWash's estate guard protects that session's
 *     transcript). Absent -> the field is omitted (JSON drops undefined), old behavior;
 *   transcriptPath = the hook payload's transcript_path — the aborted session's CC transcript,
 *     stat'd by the resume block to detect a GC'd transcript (a dead `--resume`). Omitted absent;
 *   priorModifiedFiles = the previous journal's accumulated list (same session);
 *   touchedFile = the file path the CURRENT tool call modified, if any;
 *   priorInFlightAgents = the previous journal's accumulated spawn records;
 *   spawn = an in-flight-subagent record if THIS tool call was an Agent/Task spawn;
 *   priorModifiedFilesDropped / priorInFlightAgentsDropped = how many oldest entries lib/journal-cap.js has already dropped
 *     from the prior journal (R14 FIXBACK): carried forward so the count is cumulative, emitted only when positive.
 * @returns {{sessionId?:string, transcriptPath?:string, status:string, checklist:Array,
 *            modifiedFiles:string[], inFlightAgents:Array, activePlan:Object}}
 */
function buildStateSnapshot(cwd = process.cwd(), opts = {}) {
  const { goal, checklist, nextSteps, why: taskWhy } = parseTaskMd(cwd);
  const { constraints, why: agentsWhy } = parseConstraints(cwd);
  return {
    sessionId: typeof opts.sessionId === 'string' && opts.sessionId ? opts.sessionId : undefined,
    // The aborted session's CC transcript path — stat'd by the resume block to catch a
    // transcript CC has since garbage-collected. Omitted when absent (JSON drops undefined),
    // exactly like sessionId; a rare payload without it just means no GC check that step.
    transcriptPath: typeof opts.transcriptPath === 'string' && opts.transcriptPath ? opts.transcriptPath : undefined,
    ...unreadFiles({ 'task.md': taskWhy, 'AGENTS.md': agentsWhy }),
    status: 'in_progress',
    checklist,
    modifiedFiles: mergeModifiedFiles(cwd, opts.priorModifiedFiles, opts.touchedFile),
    inFlightAgents: mergeInFlightAgents(opts.priorInFlightAgents, opts.spawn),
    ...droppedCount('modifiedFilesDropped', opts.priorModifiedFilesDropped),
    ...droppedCount('inFlightAgentsDropped', opts.priorInFlightAgentsDropped),
    activePlan: {
      goal,
      nextSteps,
      constraints,
    },
  };
}

module.exports = { buildStateSnapshot };
