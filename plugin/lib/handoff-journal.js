// CoalHearth HandoffJournal — the recovery core (COALHEARTH_BLUEPRINT.md §3B, DESIGN.md §5 FMEA).
// Zero-dep (fs/path only), fail-silent (per hooks-safety.md Phoenix-13): never throws.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { containedOutputDir, anchorRoot, isOwnedDefaultDir, makePinCheck } = require('./contained-dir.js');
const { readRepoBytes, readRepoFileBounded, writeTempExclusive, isContained, MAX_JOURNAL_BYTES } = require('./repo-fs.js');
const { decodeText } = require('./read-text.cjs');
const { fitJournal } = require('./journal-cap.js');
const { parseJournal } = require('./journal-depth.js');

const JOURNAL_NAME = 'session_handoff.json';
// Where a journal that cannot be used is kept, at most three. A kept copy is never written over.
const KEPT_NAMES = Object.freeze(['session_handoff.corrupt.json', 'session_handoff.corrupt.2.json', 'session_handoff.corrupt.3.json']);
const CORRUPT_NAME = KEPT_NAMES[0];
const LOCK_NAME = 'session_handoff.json.lock';
const RETRY_BASE_MS = 20; // ponytail: tiny sync backoff, not a real scheduler
const MAX_RETRIES = 5; // hard clamp: save() runs on the PostToolUse hot-path and
// _sleepSync is a SYNCHRONOUS busy-wait, so an untrusted `.coalhearth.json` with a
// huge atomicityRetries would spin the hook for seconds per tool call (audit
// 2026-07-02 MED: retries:50 → 25.5s). Total backoff is bounded by
// RETRY_BASE_MS × Σ(1..MAX_RETRIES-1) = 20×10 = 200ms worst-case.
// The RMW lock (updateUnderLock, H1 lost-update fix): a real load→merge→save critical
// section is a few small sync fs ops (~1-5ms). A lock whose age is more than LOCK_STALE_MS in either direction
// is taken for a CRASHED holder's → steal it (1s >> any real section; only a clock step of more than a second inside a live section
// makes a live holder's lock look stale, and then one update can be lost); a live waiter polls (Atomics.wait, no CPU burn) up to LOCK_WAIT_MS then proceeds
// LOCK-FREE best-effort. CORRECTED (board #142/U11-B1, 2026-08-31): this comment previously
// claimed "500ms comfortably serializes 10 agents ≈ 50ms with headroom" and put real loss
// only "beyond ~20 truly-simultaneous writers" — FALSE, contradicted by the room's own
// 2026-08-22 HIGH and reproduced again here (~12-18% loss AT N=10, IN ISOLATION). The actual
// mechanism was never LOCK_WAIT_MS sizing — it was a losing writer misclassifying a Windows
// EPERM lock-contention error as "unlockable" and skipping this whole wait/retry loop on
// its FIRST attempt (see _acquireLock's own comment for the full finding). Fixed there;
// LOCK_STALE_MS/LOCK_WAIT_MS below are correctly sized for what they actually bound (wait
// latency for a genuinely busy or crashed lock), not a data-safety guarantee.
const LOCK_STALE_MS = 1000;
const LOCK_WAIT_MS = 500;
const LOCK_POLL_MS = 4;
const LOCK_TEXT_MAX_BYTES = 64; // a process id, a dot and 16 hex digits
// CoalHearth-owned transient junk the ENOSPC prune may drop for headroom. Allow-list,
// NOT delete-all: excludes session_handoff.json (the journal), *.corrupt.json (the
// forensic quarantine) and *.lock (a live RMW lock) by construction. `.tmp` covers the
// random-named session_handoff.json.<random>.tmp write leftovers.
const PRUNABLE_RE = /^(?:error\.log|.*\.tmp)$/;

// Atomic single-file write: a temp under a random name, created exclusive, renamed over the target.
// Two PROCESSES are the only real concurrency
// (Node is single-threaded; one process's saves are sequential), and a random name per write means neither
// process ever truncates the other's temp (H6/H7). A name something else holds is refused, never written through.
// Fail-silent boolean. Shared by save() and ResumeEngine.markResumed so every
// journal write is atomic (a torn half-write is exactly the corruption H2 then has to clean).
function atomicWriteJournal(dir, name, content, pinned) {
  if (typeof pinned === 'function' && !pinned()) return false; // 08c unit 2 (LOW-A): the folder is no longer the one that was checked -> write nothing
  const target = path.join(dir, name);
  let temp = null; // set only once writeTempExclusive has made the temp: a name this call did not make is never removed
  try {
    temp = writeTempExclusive(target, content); // exclusive, under a random name
    // 08e FIXBACK 2: the rename is a second act under the pin asked above; it asks again. A refused rename leaves the temp where it was written (no delete through a swapped folder).
    if (typeof pinned === 'function' && !pinned()) return false;
    fs.renameSync(temp, target);
    temp = null;
    return true;
  } catch (_) {
    if (temp !== null) { try { fs.rmSync(temp, { force: true }); } catch (_) {} }
    return false;
  }
}

// The journal as BYTES, then as text. `why` 'absent' is the only answer that means there is no journal. Any other `why` is a journal
// that is there and was not read (not UTF-8, UTF-16, a NUL, a refused or changed read): its bytes are kept aside or nothing is written.
function readJournalBytes(dir) {
  const r = readRepoBytes(path.join(dir, JOURNAL_NAME), dir, MAX_JOURNAL_BYTES);
  if (r.bytes === null) return { bytes: null, text: null, why: r.why };
  const d = decodeText(r.bytes);
  return { bytes: r.bytes, text: d.text, why: d.why };
}

// Keeps a journal that cannot be used beside the journal, and answers the kept file's name, or null when nothing was kept.
// With its bytes: the name that already holds these very bytes, else a free name made here (exclusive create) and written through
// that descriptor. Without them, only a journal no later read will take either (over the size bound, a link or another non-file)
// is renamed, unopened, over a name made here. A read that may work the next time (denied, changed, another error) is left alone.
function keepJournalAside(dir, { bytes, why }, pinned) {
  if (!pinned()) return null;
  if (bytes !== null) {
    const held = KEPT_NAMES.find((name) => {
      try { if (!fs.lstatSync(path.join(dir, name)).isFile()) return false; } catch (_) { return false; }
      const r = readRepoBytes(path.join(dir, name), dir, MAX_JOURNAL_BYTES);
      return r.bytes !== null && r.bytes.equals(bytes);
    });
    if (held) return held;
  } else if (why !== 'too-large' && why !== 'refused') return null;
  for (const name of KEPT_NAMES) {
    const target = path.join(dir, name);
    let fd;
    try {
      if (!pinned()) return null;
      fd = fs.openSync(target, 'wx', 0o600);
    } catch (err) {
      if (err && err.code === 'EEXIST') continue;
      return null;
    }
    try {
      if (bytes !== null) {
        fs.writeFileSync(fd, bytes);
        fs.closeSync(fd);
        return name;
      }
      fs.closeSync(fd);
      const from = path.join(dir, JOURNAL_NAME);
      const st = fs.lstatSync(from); // looked at once more: another run may have put an ordinary journal there since the read
      if (!(st.isFile() && (why === 'refused' || st.size <= MAX_JOURNAL_BYTES)) && pinned()) {
        fs.renameSync(from, target);
        return name;
      }
    } catch (_) {
      try { fs.closeSync(fd); } catch (_) {}
    }
    // Nothing was kept under this name: the file this call made goes again.
    if (pinned()) { try { fs.rmSync(target, { force: true }); } catch (_) {} }
    return null;
  }
  return null;
}

// The record a new journal carries of what was kept aside, for the session start to say. Only the three names count.
function keptAsideList(prior, added) {
  const before = prior && Array.isArray(prior.keptAside) ? prior.keptAside : [];
  return [...before.filter((e) => e && KEPT_NAMES.includes(e.file) && typeof e.why === 'string'), ...(added ? [added] : [])].slice(-KEPT_NAMES.length);
}

class HandoffJournal {
  /**
   * @param {Object} config journal config ({ outputDirectory, atomicityRetries }).
   * @param {string} [root] workspace root the outputDirectory is realpath-contained
   *   under. OMITTED (what recordStep passes) -> auto-anchored to the resolved project
   *   root, never raw process.cwd() (hooks-safety.md §8). A configured outputDirectory (global-only since 2.7.0,
   *   so never a cloned repo's) escaping root clamps to the default owned dir; if even that
   *   fails containment, outputDir is null and save()/load()/prune no-op
   *   (fail-closed — audit 2026-07-02 MED, see lib/contained-dir.js).
   */
  constructor(config, root) {
    this.config = config || {};
    this.outputDir = containedOutputDir(this.config.outputDirectory, root);
    this.root = anchorRoot(root); // the project root this journal was built for: the prune's ownership check is anchored to it (05a FIXBACK 3)
    this._pinned = makePinCheck(this.outputDir, this.root); // 08c unit 2 (LOW-A): asked again at every write (save, the lock file, the quarantine copy)
    // Clamp to [1, MAX_RETRIES]: a non-positive/absent value -> 3 (default), an
    // over-large one -> MAX_RETRIES, so the synchronous busy-wait backoff stays bounded.
    const wanted = Number.isInteger(this.config.atomicityRetries) && this.config.atomicityRetries > 0
      ? this.config.atomicityRetries
      : 3;
    this.retries = Math.min(wanted, MAX_RETRIES);
  }

  /**
   * Best-effort read of the last saved journal. Returns the parsed object or
   * null on any failure (absent, corrupt, uncontained dir) — never throws.
   */
  load() {
    if (!this.outputDir) return null;
    // CWK-137 (R14): the journal sits in a directory a cloned repo can pre-populate, so it is read through
    // lib/repo-fs.js's bounded reader, contained in the output dir (a FIFO, a device, a link out of the dir, a
    // directory or an over-bound file is skipped without being opened or truncated).
    // 14a (the E2-4 class, READ side): the reader re-resolves realpath(root) at read time, so a folder swapped for a link aimed anywhere makes `root` itself the link's target and the read follows
    // it. The pin every write and delete asks (since 08c) is asked before this read too: a refused read returns nothing, and nothing is quarantined.
    if (!this._pinned()) return null;
    const raw = readRepoFileBounded(path.join(this.outputDir, JOURNAL_NAME), this.outputDir, MAX_JOURNAL_BYTES);
    if (raw === null) return null;
    try {
      const data = parseJournal(raw);
      return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
    } catch (_) {
      return null;
    }
  }

  /**
   * Atomically persist session state. Returns true on success, false on
   * failure — never throws (fail-silent).
   * @param {Object} state
   */
  save(state) {
    if (!this.outputDir) return false; // fail-closed: no contained dir -> never write
    const targetPath = path.join(this.outputDir, JOURNAL_NAME);

    let payload;
    try {
      // R14 FIXBACK (INSPECT MEDIUM-1): the writer must be unable to produce a journal its own reader refuses (an over-bound
      // journal reads as absent, and the next step then replaced it with an empty one). fitJournal keeps the serialised journal
      // under the reader's bound by dropping the OLDEST accumulated entries, counted; see lib/journal-cap.js for the
      // derivation. null = the fixed fields alone do not fit: write nothing, and the last good journal stays in place.
      payload = fitJournal(state);
      if (payload === null) return false;
    } catch (_) {
      return false; // unserializable state (circular refs etc.) — nothing to write
    }

    for (let attempt = 0; attempt < this.retries; attempt++) {
      if (!this._pinned()) return false; // 08c unit 2 (LOW-A): a link swapped in at the folder since it was checked -> refuse, write nothing
      let temp = null; // set only once this attempt has made its temp; a failed attempt removes only that temp
      try {
        temp = writeTempExclusive(targetPath, payload); // exclusive, under a random name (see lib/repo-fs.js)
        if (!this._pinned()) return false; // 08e FIXBACK 2: the rename asks the pin again (the check at the top of the attempt covered the temp write only)
        fs.renameSync(temp, targetPath);
        temp = null;
        return true;
      } catch (err) {
        if (temp !== null) { try { fs.rmSync(temp, { force: true }); } catch (_) {} } // a failed rename leaves its temp behind, so it is removed here
        if (err && err.code === 'ENOSPC') {
          this._pruneOldLogs();
          continue; // retry once space is freed; still bounded by `retries`
        }
        this._sleepSync(RETRY_BASE_MS * (attempt + 1)); // backoff on EBUSY/EACCES/etc.
      }
    }
    return false;
  }

  /**
   * Atomic read-modify-write of the journal under a per-dir lock (H1 lost-update fix).
   * Loads the current journal (quarantining a corrupt one — H2), hands it to mergeFn, and
   * saves the result — the whole load→merge→save inside ONE lock, so N concurrent
   * PostToolUse hooks can no longer clobber each other's accumulated modifiedFiles/
   * inFlightAgents (last-save-wins). Fail-silent: never throws.
   * @param {(prior: Object|null) => Object} mergeFn builds the new state from the prior.
   * @returns {boolean} save()'s result (false if no contained dir or the write failed).
   */
  updateUnderLock(mergeFn) {
    if (!this.outputDir) return false; // fail-closed: no contained dir -> nothing to write
    const release = this._acquireLock();
    try {
      let prior;
      let added = null;
      try {
        prior = this._loadOrQuarantine((entry) => { added = entry; });
      } catch (_) {
        return false; // a journal that is there but was not read, and could not be kept aside: nothing is written over it
      }
      let state;
      try {
        state = mergeFn(prior);
        const keptAside = keptAsideList(prior, added);
        if (keptAside.length) state = { ...state, keptAside };
      } catch (_) {
        return false; // a hostile prior shape must never crash the hook (fail-silent)
      }
      return this.save(state);
    } finally {
      release();
    }
  }

  /**
   * The re-check a SessionStart act on the journal needs (T-29jw-1, T-29jw-2): `act` runs under
   * THIS journal's own lock (the one every writer holds, updateUnderLock's), and only when `holds`
   * says the journal as it stands NOW is still the one the caller decided from. The re-read is the
   * same bounded, contained reader every writer uses (readRepoFileBounded: a FIFO, a device, a link
   * out of the folder or an over-bound file reads as absent), so `now` is null for a journal that is
   * absent or refused. A refused pin, a journal that changed, or an act that throws leaves the journal
   * as it is and answers false. Residue, named: _acquireLock degrades to lock-free after LOCK_WAIT_MS,
   * so a writer that holds the lock longer still leaves a window; the re-read narrows that window, it
   * does not close it.
   * @param {() => boolean} pinned the caller's pin check: asked before the re-read, the same way the detect read asks it.
   * @param {(now: Buffer|null) => boolean} holds true while the journal is still the one decided from; `now` is its bytes (null: absent or not read).
   * @param {() => boolean} act the write or delete; its own pin checks stay where they are.
   * @returns {boolean} whether act ran and answered true.
   */
  actIfJournalHolds(pinned, holds, act) {
    if (!this.outputDir) return false; // fail-closed: no contained dir -> nothing to act on
    if (typeof pinned === 'function' && !pinned()) return false; // the re-read is a read through the folder: the pin is asked first
    const release = this._acquireLock();
    try {
      const now = readJournalBytes(this.outputDir).bytes; // the bytes as they stand (null: absent, or not read); compared as bytes, never as text
      if (typeof pinned === 'function' && !pinned()) return false; // a folder swapped while the re-read ran: its bytes are not the ones decided from
      if (!holds(now)) return false;
      return act() === true;
    } catch (_) {
      return false; // fail-silent: a throwing act leaves the journal as it is
    } finally {
      release();
    }
  }

  /**
   * Like load(), but a journal that is there and cannot be used (not read, not JSON, not an object) is KEPT beside first
   * (keepJournalAside) and only then answered with null, so the caller starts a new one. When it cannot be kept this THROWS,
   * and the caller writes nothing over it. An absent journal -> null (a normal fresh start).
   * @param {(entry: {file: string, why: string}) => void} [onKept] told the name the journal was kept under.
   */
  _loadOrQuarantine(onKept) {
    if (!this.outputDir) return null;
    if (!this._pinned()) return null; // the pin is asked before the read, as in load(); a refused read is a fresh start that reads nothing and keeps nothing
    const j = readJournalBytes(this.outputDir); // bounded, contained read (see load())
    if (j.why === 'absent') return null;
    let why = j.why;
    if (j.text !== null) {
      try {
        const data = parseJournal(j.text);
        if (data && typeof data === 'object' && !Array.isArray(data)) return data;
        why = 'not-a-journal';
      } catch (_) {
        why = 'not-json';
      }
    }
    const file = keepJournalAside(this.outputDir, { bytes: j.bytes, why }, this._pinned);
    if (file === null) throw new Error('journal not kept aside');
    if (onKept) onKept({ file, why });
    return null;
  }

  /**
   * Best-effort exclusive lock for the load→merge→save critical section (H1). The O_EXCL
   * (`wx`) create IS the atomic latch. A STALE lock (its file time more than LOCK_STALE_MS from now,
   * before or after = a crashed holder; real sections are ~ms) is stolen; if the lock is still held after LOCK_WAIT_MS
   * the caller proceeds LOCK-FREE — journaling this step best-effort beats losing it, and
   * save() is atomic regardless, so the worst case is the rare lost-update this lock exists
   * to make rarer, never a torn file. The steal and the release each judge the lock and then remove it
   * by name, so a holder that comes in between the two can lose its lock; the cost is the same rare lost update. Returns a release() (a no-op when it went lock-free).
   * ponytail: file-lock + stale-break + bounded wait; enough for short-lived (<100ms) hooks.
   *
   * ROOT CAUSE OF U11-B1 (board #142, 2026-08-31): a losing `wx` create race was assumed to
   * always surface as EEXIST. On Windows it can instead surface as EPERM — libuv's O_EXCL
   * emulation there returns access-denied, not exists, when the create collides with another
   * process's fresh handle on the same name (confirmed live: instrumented all 10 concurrent
   * writers in the crash-test's fan-out, one lost race consistently logged
   * `unlockable code=EPERM` on its FIRST attempt). The old code treated ANY non-EEXIST error
   * as a genuine permissions failure and bailed LOCK-FREE immediately, on attempt #1, with
   * NONE of the wait/retry/steal logic below ever running for that writer — this, not the
   * LOCK_WAIT_MS bound, was the actual mechanism dropping ~12-18% of writes at a reachable
   * N=10 (reproduced IN ISOLATION, contradicting the room's own "never in isolation" test
   * comment). EPERM is now treated as the SAME signal as EEXIST — "someone else has it right
   * now" — except it skips the staleness steal (a stat racing the same contention can itself
   * misreport under this condition; polling is always safe, stealing a lock that is not
   * actually stale is not).
   */
  _acquireLock() {
    const noop = () => {};
    if (!this.outputDir) return noop;
    const lockPath = path.join(this.outputDir, LOCK_NAME);
    // The wait is measured on the monotonic clock: a wall clock that goes back would stretch it for as long as the step.
    const deadline = performance.now() + LOCK_WAIT_MS;
    // The lock's text is this call's own, so its release can tell its lock from one a later holder took after a steal.
    const token = `${process.pid}.${crypto.randomBytes(8).toString('hex')}`;
    let vanished = 0; // vanished-lock retries this acquire took (see the ENOENT branch below)
    for (;;) {
      // 08c unit 2 FIXBACK 1 (INSPECT LOW-1): the pin is asked at the top of EVERY iteration, not once before the loop -- the poll can run for LOCK_WAIT_MS, and a later create
      // would otherwise write the lock file through a folder swapped since. A refused pin returns lock-free; the save that follows refuses on the same pin.
      if (!this._pinned()) return noop;
      try {
        fs.writeFileSync(lockPath, token, { flag: 'wx' }); // atomic acquire
        // The release is a DELETE through lockPath, so it asks the pin too: after a swap made while the lock was held it would remove a file of the link's target (another project's live lock).
        // A refused release leaves our own lock in the folder that was moved aside, where it goes stale after LOCK_STALE_MS.
        return () => {
          if (!this._pinned()) return;
          try {
            // Another text is a later holder's lock, and a read that fails says nothing: both are left in place.
            if (readRepoFileBounded(lockPath, this.outputDir, LOCK_TEXT_MAX_BYTES) !== token) return;
            fs.rmSync(lockPath, { force: true });
          } catch (_) {}
        };
      } catch (err) {
        const contended = err && (err.code === 'EEXIST' || err.code === 'EPERM');
        // A genuinely non-contention error (a real perms/disk issue, NOT EPERM) still
        // bails lock-free immediately — unchanged. TRADE NAMED (INSPECT LOW #1, board
        // #142): treating EPERM as contention means a genuinely broken environment that
        // happens to surface AS EPERM (rather than some other errno) now pays up to the
        // full LOCK_WAIT_MS poll before falling back, instead of bailing on attempt #1.
        // Bounded (500ms) and off the happy path (a successful wx create is unaffected)
        // — accepted over the alternative, which is exactly the silent-loss bug this fix
        // exists to close.
        if (!contended) return noop; // genuinely unlockable (a real perms/disk issue, not EPERM) -> lock-free
        if (err.code === 'EEXIST') {
          try {
            // Age is read from file time (wall clock). A lock dated in the future is stale too: the clock went back after it was written, and it would otherwise look fresh until the clock caught up.
            if (Math.abs(Date.now() - fs.statSync(lockPath).mtimeMs) > LOCK_STALE_MS) {
              if (!this._pinned()) return noop; // 08c unit 2 FIXBACK 1: the steal is a delete through lockPath too
              fs.rmSync(lockPath, { force: true }); // crashed holder -> steal + retry
              continue;
            }
          } catch (statErr) {
            // CWK-120 #1: ONLY a vanished lock (ENOENT) earns an immediate retry of the create. Any OTHER
            // stat/steal failure (EPERM/EBUSY under contention on Windows) used to `continue` here with no
            // deadline check and no sleep -- an unbounded full-CPU spin in a synchronous hook. It now falls
            // through to the bounded poll below, like every other contention branch.
            // The first vanished-lock retry is immediate: the holder released between our create and our stat, so the lock is free now. A
            // repeat in the same acquire is a stand-in, a link at the lock name that points nowhere, so it pauses one poll, as the
            // contention path does: one stat per poll, not a spin. Past the deadline the bounded exit below takes it.
            if (statErr && statErr.code === 'ENOENT' && performance.now() < deadline) {
              if (vanished++ > 0) this._sleepSync(LOCK_POLL_MS);
              continue;
            }
          }
        }
        // EPERM, or a live (non-stale) EEXIST holder: someone else has it -> poll.
        if (performance.now() >= deadline) return noop; // bounded -> proceed lock-free (best-effort)
        this._sleepSync(LOCK_POLL_MS);
      }
    }
  }

  // Non-spinning synchronous sleep for backoff + lock polling — fine here: hooks are
  // short-lived CLI processes, not a server event loop. Atomics.wait (Node permits it on the
  // main thread, unlike a browser) blocks WITHOUT burning CPU — a busy-wait would saturate the
  // CPU under lock contention and slow every holder's critical section, making the lock LESS
  // effective. Zero-dep (JS built-in), deterministic. Falls back to a bounded busy-wait only
  // if SharedArrayBuffer is disabled in some sandbox. ponytail: no setTimeout/promise needed.
  _sleepSync(ms) {
    try {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, ms | 0));
    } catch (_) {
      const end = performance.now() + ms; // monotonic, as the lock's own deadline is
      while (performance.now() < end) { /* busy-wait, bounded by the caller */ }
    }
  }

  // FMEA "Disk Quota Exceeded": free space for the journal retry by deleting ONLY
  // CoalHearth-owned transient junk (error.log, *.tmp leftovers) — an ALLOW-LIST, not
  // a blind delete-all (audit 2026-07-02 HIGH). Two containment layers: the
  // constructor already realpath-contains outputDir under the WORKSPACE root (so a
  // `{journal:{outputDirectory:"../secrets"}}`, global-only since 2.7.0, never anchors the prune
  // outside it — audit 2026-07-02 MED, round 2), and every target here is
  // realpath-and-contained inside outputDir (same discipline as resume-engine.js
  // sweepOrphans) so a symlinked FILE inside the dir can't redirect an unlink out.
  // We deliberately KEEP the *.corrupt.json forensic quarantine and any unrecognized file.
  _pruneOldLogs() {
    if (!this.outputDir) return; // fail-closed: no contained dir -> nothing to prune
    // 05a FIXBACK 1 (HIGH-1), anchored to the project root in FIXBACK 3: delete only inside the LITERAL owned folder (<root>/.claude/coalhearth, realpath equal to that location under THIS root), whatever outputDir is. A custom
    // outputDirectory such as `src`, or a link at the default folder, is contained to the project root but is not the owned folder, and its *.tmp files may be the user's.
    if (!isOwnedDefaultDir(this.outputDir, this.root)) return;
    try {
      let root;
      try {
        // .native, not plain (node/runtime.md §4, superseding the older plain-variant
        // wording): plain leaves an 8.3 alias and a mis-cased spelling untouched, and
        // throws outright on a \\?\ device path. Root and candidate must go through the
        // SAME canonicalizer or one directory gets spelled two ways.
        root = fs.realpathSync.native(this.outputDir);
      } catch (_) {
        return; // unresolvable owned dir -> nothing safe to prune, fail-closed
      }
      // resolve-and-contain PHYSICALLY: realpath the candidate so a symlink escape
      // (a name symlinked outside root that still looks contained lexically) is caught.
      const containedInRoot = (p) => {
        let real;
        try {
          real = fs.realpathSync.native(p);
        } catch (_) {
          return false; // absent/broken link -> never touch it
        }
        return real !== root && isContained(real, root);
      };
      for (const name of fs.readdirSync(root)) {
        if (!PRUNABLE_RE.test(name)) continue; // allow-list: only owned transient junk
        const target = path.join(root, name);
        if (!containedInRoot(target)) continue; // fail-closed on any escape
        try {
          if (fs.statSync(target).isFile()) fs.unlinkSync(target);
        } catch (_) {}
      }
    } catch (_) {}
  }
}

module.exports = { HandoffJournal, atomicWriteJournal, readJournalBytes, keepJournalAside, JOURNAL_NAME, CORRUPT_NAME, KEPT_NAMES };
