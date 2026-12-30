# Changelog

All notable changes to CoalHearth are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow SemVer (the canonical version lives in `.claude-plugin/plugin.json`).

## [2.9.9] - 2026-12-30

Your own `.gitignore` in the journal folder is left as it is. Update now with `claude plugin update coalhearth@coalhearth`.

A project whose `.claude/coalhearth/.gitignore` does not surely keep that whole folder out of git has no journal until its owner acts; 2.9.8 wrote over that file. Each session start says so and names two ways out.

The plugin dist changes in `lib/contained-dir.js`, `lib/resume-engine.js`, `bin/session-start.js`, `bin/ag-pre-invocation.js`, and in the plugin's README and manifests (`.claude-plugin/plugin.json`, `plugin.json`). There is no `### Added` entry, so this is a PATCH release.

### Changed
- **The tool never writes over, moves or removes a `.gitignore` it finds there.** One that keeps the whole folder out of git is used as it is. Beside any other, no step is recorded until you make it a plain UTF-8 file of at most 4,096 bytes with `*` as its last line, or remove it so that the tool writes its own. — test: `lib/self-ignore.test.js`, `scripts/self-ignore-git.test.mjs`
- **A journal that already stands in that folder is still read at the session start**, and it is left unchanged until the folder can be used. — test: `lib/self-ignore.test.js`

### Fixed
- **When several hooks start together in a new project, the journal folder is ready for each of them.** — test: `lib/self-ignore.test.js`

## [2.9.8] - 2026-12-29

The update check runs no git. Update now with `claude plugin update coalhearth@coalhearth`.

The plugin dist changes in `bin/session-start.js` and `commands/update.md`, and in the plugin's README and manifests (`.claude-plugin/plugin.json`, `plugin.json`). There is no `### Added` entry, so this is a PATCH release.

### Changed
- **The update check reads the releases address and runs no git.** — test: `scripts/update-command.test.mjs`
- **The update check reads the installed version from the copy of the plugin that runs.** — test: `scripts/update-command.test.mjs`
- **The README's transcript sentence names Claude Code's own `cleanupPeriodDays` setting.**

## [2.9.7] - 2026-12-27

A journal that cannot be used is kept beside the new one, and a folder marked by its config file gets a journal

The plugin dist changes in `bin/ag-pre-invocation.js`, `bin/session-start.js`, `bin/user-prompt-submit.js`, `commands/update.md`, `lib/contained-dir.js`, `lib/handoff-journal.js`, `lib/load-config.js`, `lib/one-line.js`, `lib/project-root.js`, `lib/repo-fs.js`, `lib/resume-engine.js` and `lib/state-snapshot.js`, and in the plugin's README and manifests (`.claude-plugin/plugin.json`, `plugin.json`). There is no `### Added` entry, so this is a PATCH release.

### Security
- **This is a security fix.** Update now with `claude plugin update coalhearth@coalhearth`.
- **Before a journal is written over or removed, its content is read or a copy is kept beside it.** — test: `bin/journal-keep.test.js`, `lib/readers.test.js`
- **The update command is worded more exactly.** — test: `scripts/update-command.test.mjs`

### Fixed
- **A folder with only `.claude/coal/coalhearth.json` (or the same file under `.agents` or `.gemini`) gets a journal of its own.** — test: `bin/journal-keep.test.js`
- **A `.claude/coalhearth` folder in a subfolder of the project stays until you delete it by hand.** — test: `bin/journal-keep.test.js`, `bin/post-tool-use.test.js`
- **A journal that cannot be used is kept beside the new one under one of `session_handoff.corrupt.json`, `session_handoff.corrupt.2.json` or `session_handoff.corrupt.3.json`.** A copy already kept is never replaced; when all three names hold other content, nothing is written. A journal that is not a JSON object is kept the same way. — test: `bin/journal-keep.test.js`
- **The next session start says in one line which file was kept and why, or that recording has stopped.** — test: `bin/journal-keep.test.js`
- **A journal, task file or config with a UTF-8 byte order mark is read as its text.** — test: `lib/readers.test.js`
- **The recovery block says when `task.md` or `AGENTS.md` is there and was not read.** — test: `lib/readers.test.js`
- **An update stamp that is not a number, or is later than now, counts as no stamp, so the check is due.** — test: `lib/readers.test.js`

## [2.9.6] - 2026-12-27

The update command is worded more exactly, and configure waits for a busy config on Windows

The plugin dist changes in `commands/update.md`, and in the plugin's README and manifests (`.claude-plugin/plugin.json`, `plugin.json`). There is no `### Added` entry, so this is a PATCH release.

### Fixed
- **With no network, `/coalhearth:update` still reaches how updates are handled.** With none, the command leaves out the check and the offer and goes on to its third step. — test: `scripts/update-command.test.mjs`
- **On Windows, `configure.mjs` waits out a moment in which another program holds the config.** A write that is refused for that reason is tried again for up to half a second, then gives up with the error as before. If the config changed during that wait, the run says so, writes nothing new and exits 1; when it had just backed up a malformed config, it says the backup was kept. Before each new try it also checks the run's own backup, its lock, and that the config's folder is still inside the project; if one of them is no longer as the run left it, the run says so, writes nothing more and exits 1. A backup that another program saved during that wait is named as replaced. — test: `scripts/repo-fs.test.mjs`, `scripts/configure-readonly.test.mjs`

### Security
- **The update command is worded more exactly.** This is a security fix: update now with `claude plugin update coalhearth@coalhearth`. — test: `scripts/update-command.test.mjs`

## [2.9.5] - 2026-12-23

Every resolved subagent is named, and configure runs take turns

The plugin dist changes in `bin/session-start.js`, `bin/user-prompt-submit.js`, `lib/contained-dir.js`, `lib/handoff-journal.js`, `lib/journal-step.js`, `lib/load-config.js`, `lib/read-text.cjs` (new), `lib/resume-engine.js`, `lib/state-snapshot.js` and `lib/user-home.js` (new), and in the plugin's README and manifests (`.claude-plugin/plugin.json`, `plugin.json`). There is no `### Added` entry, so this is a PATCH release.

### Fixed
- **The subagent nudge names every resolved subagent, ten at a prompt.** A prompt names up to ten, oldest first, and says how many are waiting. The rest are named at the following prompts, and each one is marked as shown when it is named. — test: `bin/user-prompt-submit.test.js`
- **Two `configure.mjs` runs at the same time keep both settings.** A run reads and writes the config while it holds a lock file beside it. A second run waits up to five seconds; if the lock is still held, it says so, writes nothing and exits 1. A file at the lock's name that this command did not make is left as it is, and the run names it. — test: `scripts/configure.test.mjs`, `scripts/lib/config-lock.test.mjs`
- **`configure.mjs` reads the config once more just before it writes.** If another program saved, removed or added the file in the meantime, the run says so, writes nothing and exits 1. — test: `scripts/configure.test.mjs`
- **`configure.mjs` refuses a config that is not UTF-8 text, or that holds a NUL byte, and leaves it exactly as it is.** It names what it found, writes nothing, makes no backup and exits 1. Save the file as UTF-8 and run the command again. A UTF-8 file that starts with a byte-order mark is accepted. — test: `scripts/configure.test.mjs`
- **`configure.mjs` checks every option before it reads or writes a file, and says more about what it did.** A folder at the config's name is refused by its path. The warning about a malformed config says when the new backup replaced an earlier one. With `--global`, a link in the folders above the config is followed to where it leads, and the backup stands beside the config itself. When a run writes the config and still ends with exit code 1, the line that names the written file says that something above it needs your attention. — test: `scripts/configure.test.mjs`, `scripts/configure-global.test.mjs`
- **`configure.mjs` keeps the permissions of the config it rewrites, and gives its backup the same.** On Linux and macOS a config that only you can read stays that way. — test: `scripts/configure-readonly.test.mjs`
- **In `update.updateMode` and `recovery.autoInjectPrompt`, a word is read without the spaces around it and in any case.** In `recovery.autoInjectPrompt`, `true` or `false` in quotes counts as the plain value. — test: `scripts/lib/config-load.test.mjs`, `bin/session-start.test.js`
- **A file or folder whose name starts with two dots is treated like any other.** `journal.outputDirectory` accepts such a name, and the list of modified files shows such a file by its path inside the project. — test: `lib/contained-dir.test.js`, `lib/handoff-journal.test.js`, `lib/state-snapshot.test.js`
- **The wait for the journal lock ends after half a second, whatever the computer's clock does.** A lock file dated more than a second from now, in either direction, counts as left behind. A step removes the lock only while the lock is still its own. — test: `lib/handoff-lock.test.js`
- **The README says what happens when two sessions share one project.** A project has one journal: it holds the session that recorded last, and the other session's lists start again at its next step. — test: none (a README sentence)

### Security
- **A home folder that is empty or not an absolute path is treated as no home by the hooks and scripts, which then read and write nothing global of their own, unless `CLAUDE_CONFIG_DIR` is an absolute path: the global config there is still used.** — test: `lib/load-config.test.js`, `scripts/lib/config-load.test.mjs`, `bin/session-start.test.js`, `scripts/configure-global.test.mjs`

## [2.9.4] - 2026-12-17

Only .git marks a project when home is the top of a disk

Nothing changes unless your home folder is the top folder of a disk (`/`, a drive root such as `C:\`, or the top of a network share). The plugin dist changes in `lib/load-config.js` and `lib/project-root.js`, and in the plugin's manifests (`.claude-plugin/plugin.json`, `plugin.json`). There is no `### Added` entry, so this is a PATCH release.

### Security
- If your home folder is the top folder of a disk, every folder now counts as outside it: a config file alone no longer marks a project in a folder above the one the session started in, and such a folder no longer decides the project folder, its settings or its journal unless it can be confirmed as yours. Affected: from 0.1.0-beta.1 through 2.9.3; fixed in 2.9.4.
  - Above the start folder only a `.git` counts, and only when you own both the folder and the `.git`. On Windows no owner can be read, so none counts there.
  - A config file in a folder above the project is no longer read. One in the folder you opened is not read either when a `.git` that counts sits above it.
  - No journal is kept unless the folder you opened has a `.git` or a `.coalhearth.json`, or a `.git` that counts sits above it. A journal left in another folder stays where it is and is not resumed.
  - To get them back, start the session in the folder that holds the `.git`. If there is none, run `git init` in the project folder and start the session there.
  - On Claude Code the session start names the folder on a `NOT READ:` line, except when the start folder has a config of its own and the folder above holds no journal.

## [2.9.3] - 2026-12-17

A .git above the session folder counts only when it is yours

The plugin dist changes in `lib/load-config.js` and `lib/project-root.js`, and in the plugin's manifests and README (`.claude-plugin/plugin.json`, `plugin.json`, `README.md`). There is no `### Added` entry, so this is a PATCH release.

### Security
- Outside your home folder, a folder above the one the session started in no longer decides the project folder, its settings or its journal unless it can be confirmed as yours. Affected: from 0.1.0-beta.1 through 2.9.2; fixed in 2.9.3.
  - A `.git` above the start folder counts only when you own both the folder and the `.git`. On Windows no owner can be read, so none counts there: a session started below a repository's top folder no longer uses that repository's config and journal, and records no journal unless the start folder has a `.git` or a `.coalhearth.json` of its own.
  - To use them, start the session in the repository's top folder, the one with the `.git`. On macOS and Linux a repository you own still counts from its subfolders.
  - For a folder with no `.git` yet, run `git init` in it and start the session there. On Windows `git init` alone is not enough.
  - On Claude Code the session start names the folder on a `NOT READ:` line, except when the start folder has a config of its own and the folder above holds no journal. Inside your home folder nothing changes.

## [2.9.2] - 2026-12-17

Outside your home folder only .git marks the project root

The plugin dist changes in `bin/post-tool-use.js`, `bin/session-start.js`, `bin/user-prompt-submit.js`, `lib/contained-dir.js`, `lib/journal-step.js`, `lib/load-config.js` and `lib/resume-engine.js`, and the new `lib/one-line.js` and `lib/project-root.js`. There is no `### Added` entry, so this is a PATCH release.

### Security
- A config file in a folder outside both the project and your home folder no longer decides the project folder or its settings. Affected: from 0.1.0-beta.1 through 2.9.1; fixed in 2.9.2.
  - Outside your home folder a config file in a folder above the project is no longer read. A config file in the folder you opened is no longer read either when a `.git` sits above it. With no `.git`, and the only marker in a folder above, no journal is recorded any more; the old journal stays where it is and is not resumed.
  - To get them back: `git init` in the folder that is your project brings back its config and its journal. Moving the config to `.claude/coal/coalhearth.json` in the project folder brings back the config only.
  - On Claude Code the session start names what it no longer reads, on a `NOT READ:` line. Inside your home folder the walk is the same as before.

### Fixed
- The goal, checklist and constraints of the journal are kept after the agent changes directory. The hooks read the project Claude Code names, and the snapshot reads from the project root. A session opened in a package of a larger repository now reads the repository's `task.md` and `AGENTS.md`, not the package's. Two sessions with the same project folder, for example one folder with work in several worktrees, share its journal.
- A subagent's outcome is taken from its reply: a string reply, or the text of its content blocks. Its output file is recorded too. A subagent's status is read as a whole word, so `incomplete` no longer reads as `completed`, and a status that is neither a completed nor a failed word is recorded as unknown.
- In the recovery block and the notices, each subagent entry and each notice is one line. A line break in a value read from the journal, or in a folder name, no longer starts a new line.

## [2.9.1] - 2026-12-02

Temp files are removed only by the call that made them

The plugin dist changes in `lib/repo-fs.js`, `lib/handoff-journal.js`, `lib/contained-dir.js`, `lib/load-config.js` and `bin/session-start.js`. There is no `### Added` entry, so this is a PATCH release.

### Security
- **A journal save whose final rename fails no longer leaves its temp behind.** A cloned repository that tracks a folder at `.claude/coalhearth/session_handoff.json` triggers it, and in every version the journal is not written while that folder is there. Through 1.4.0 the temp had a fixed name, so one temp was left in all; from 2.0.0 the temp is per process, so one is left for each hook run, without bound. Affected: from 0.1.0-beta.1 through 2.9.0 (the unbounded growth from 2.0.0); fixed in 2.9.1.
- **A temp file is named at random, created exclusively, and removed only by the call that made it.** A call could remove a file it had not made: a file planted at `<target>.<pid>.tmp` beside a config, or in the journal folder, was removed whenever a call met it, the write succeeding or not, and a planted name in the journal folder kept the self-ignore file from being written, so the journal could be committed. This corrects the [2.8.2] entry, which says those removals never touch a name the call did not create; that was false before this release. `SECURITY.md` now names the windows that remain.

### Fixed
- The update stamp is written through a temp file and renamed into place. It was written in place, so an interrupted write could leave it torn.
- `physical()` names a path by its native realpath, so an 8.3 spelling of the home or working folder no longer escapes the config walk's bound.
- *Maintainers only:* the release gate's two git calls in `scripts/verify.mjs` carry a 120-second deadline. A call that hits it fails the gate by name: the tracked-file listing prints a FAIL saying the pointer check did not run, and the gitignore check prints a FAIL saying it timed out before it answered.

## [2.9.0] - 2026-12-01

Prompt hook prints only this session's entries, fenced and capped

The plugin dist changes in `bin/user-prompt-submit.js`, `lib/journal-step.js` and `lib/resume-engine.js`. The release carries an `### Added` item (the Kiro V3 hooks snippet), so it is a MINOR release, 2.9.0. The global config write is in `scripts/configure.mjs`, outside the dist; the Kiro snippet, the tests and the docs are repository files, also outside the dist.

### Added
- A Kiro V3 hooks snippet, `platform-configs/hooks/kiro-v3-agent-hooks.json`, in the array form the CLI documents for V3. No live Kiro session has run it yet.

### Changed
- A tool-use payload that carries no session id no longer carries earlier journal entries forward; on that route the journal keeps only the latest step. This binds every platform whose payload carries no id the adapter reads. Antigravity's hook payload carries a `conversationId`, which the adapter reads as the session id.

### Fixed
- **The global config is written through a temp file and renamed into place.** It was rewritten in place, so a process killed mid-write left a torn file. A link to the global config is still followed, and the read-only check now runs on the file the link points to. The rewritten file keeps the permission bits of the one it replaces, and a hard link to the old file keeps its old bytes.

### Security
- The prompt hook prints only this session's own resolved subagent entries. It checks the journal's session id against the session's id, and prints each field inside a fenced block labelled as unverified data, with line breaks made spaces, each field cut to 200 characters and at most 10 entries. A journal written under no session id is no longer carried into a live session's entries.

## [2.8.21] - 2026-11-27

The journal is acted on only while it still holds the bytes read.

The journal lock waits up to 500 ms; past that the act runs without it, so the re-read narrows that window and does not close it.

The plugin dist changes in `bin/ag-pre-invocation.js`, `bin/session-start.js`, `lib/handoff-journal.js` and `lib/resume-engine.js`, so this is a PATCH release. The re-copied link checker, the tests and the documentation are repository files, outside the dist.

### Fixed
- **The corrupt-journal quarantine and the resume mark act only while the journal still holds the bytes SessionStart read.** Before, both were decided from a read taken outside the lock the journal's writers hold, so a journal another session wrote in between could be deleted, or overwritten with a stale copy. Now both run under the journal's own lock and are refused when the journal has changed. The lock gives up after 500 ms and the act then runs lock-free, so the re-read narrows that window without closing it. — test: `lib/resume-engine-relock.test.js`

### Changed
- The front-door link checker is re-copied from the org canon. A github.com repository, account or file link that stays 5xx is now asked of the REST API with the workflow's read-only token; only a 2xx or a 404 there replaces the result.
- The docs say what the reader, the checker and the journal lock do now, and name Kiro as the CLI wherever the hook wiring is meant.
- The SessionStart note for a resume mark that could not be written now names both causes: the write failed, or the journal changed since it was read.

## [2.8.20] - 2026-11-22

Link identity taken from the checked path; the inode-0 limit is stated.

The plugin dist changes in `lib/repo-fs.js` only, so this is a PATCH release. `scripts/` and the tests are repository scripts, outside the dist.

### Fixed
- **A link's identity is taken from the path the check admitted, never from a second stat.** Before, a link could be re-pointed between the containment check and the identity read, so the reader could read a file the check had not admitted. The path is now resolved once, and the identity is taken from that resolved path. — test: `lib/repo-fs-linkretarget.test.js`
- **A plain file's identity is taken after the folder walk, and the folder-swap limit is stated.** The identity is taken after the folder walk and the realpath check, not at the first lstat, which narrows the window for a folder swapped out and back in. A folder swapped with exact timing between the check and the open can still hand the reader another file; no Node call closes that on Windows or macOS. — test: `lib/repo-fs-t82.test.js`

### Changed
- SECURITY.md states the inode-0 limit: where a filesystem reports inode 0, the reader's inode compare is skipped and only the device compare applies, so a same-device swap is not caught there.

## [2.8.19] - 2026-11-22

Reader checks the opened file; read-only legacy config stays read-only.

The plugin dist changes in `lib/repo-fs.js` only, so this is a PATCH release. `scripts/configure.mjs` and its test are repository scripts, outside the dist.

### Fixed
- **The reader compares the opened file's device and inode with the ones it checked.** Before, the read did not check that the file it opened was the file it had checked, so a file swapped in between could be read in its place. The reader now refuses a swapped file. — test: `lib/repo-fs-toctou.test.js`

### Changed
- The migration keeps a read-only legacy config read-only when it moves the file aside, and its Migrated line says `read-only as it was`.

## [2.8.18] - 2026-11-22

Read-only config refused by name; icon moved to plugin root.

The plugin dist changes in `icon.png` (moved from `.claude-plugin/icon.png` to the plugin root) and in `.claude-plugin/plugin.json` (the `icon` key now reads `./icon.png`), so this is a PATCH release. `scripts/configure.mjs` and the test runner are repository scripts, outside the dist.

### Fixed
- **`scripts/configure.mjs` refuses a read-only config or backup by name.** Before, a read-only config or `<legacy>.bak` was not refused up front by name. Now a read-only config, a read-only `<legacy>.bak` the migration would replace, and a target that cannot be inspected are refused before anything is written: a `FAIL` line names the file, the file is left as it was, and the run exits 1. — test: `scripts/configure-readonly.test.mjs`

### Changed
- The plugin icon moves to the plugin root, `icon.png`, where the vendor's plugin reference places the listing image; the `icon` key follows. The `.claude-plugin/icon.png` of 2.8.17 is gone from the dist.
- The test runner prints a `TIME <file>: <s> s` line for the pinned test files too, not only for the rest.
- The secret scanner and its gate are re-copied from the org canon (`scripts/lib/secret-scan.mjs`, `scripts/secret-gate.mjs` and its test).

## [2.8.17] - 2026-11-21

Legacy config kept as a backup, not deleted; plugin icon added.

The plugin dist changes in `.claude-plugin/plugin.json` (a new `icon` key), `.claude-plugin/icon.png` (new) and `assets/logo.svg` (replaced), so this is a PATCH release. `scripts/configure.mjs` and the test runner are repository scripts, outside the dist.

### Fixed
- **The config migration no longer deletes the legacy config.** Severity HIGH: before, `scripts/configure.mjs` read the legacy project config, wrote the new one, then deleted the legacy file on the strength of that earlier read, so an edit made in between was in neither file and the run reported success. Now the legacy file is moved aside with one rename to `<legacy path>.bak`, and nothing is removed. An earlier `.bak` is replaced and the run says so. A git-tracked legacy file is moved too; the run prints the `git add -A -- <path>` line that records its removal. The backup is yours to keep or delete. — test: `scripts/configure-migrate.test.mjs`

### Changed
- **A plugin icon.** `.claude-plugin/plugin.json` names `./.claude-plugin/icon.png` as its icon. Claude Code does not read that key; the listing in Anthropic's plugin directory does. The Antigravity manifest's `logo` still names `assets/logo.svg`, which is the replaced file.
- The test runner prints one `TIME <file>: <s> s` line per test file before its summary, so CI can bound each file.
- The secret scanner and its gate are re-copied from the org canon (`scripts/lib/secret-scan.mjs`, `scripts/secret-gate.mjs` and its test).

## [2.8.16] - 2026-11-14

The update command no longer names an agent configuration path.

The plugin dist changes in `commands/update.md` only, so this is a PATCH release. No code or setting changes.

### Fixed
- **The update command's Antigravity note names the user-wide plugins folder by description, not by its path.** A SkillSpector finding read the literal agent configuration path in that command file, which an agent follows as an instruction. The measured facts are unchanged, and the README's Antigravity section still gives the exact path.

## [2.8.15] - 2026-11-14

The Antigravity marker sweep and the measured hook fires are now stated correctly in the docs.

The plugin dist changes in `commands/update.md` only, so this is a PATCH release. The root README also changes, outside the plugin. No code or setting changes.

### Fixed
- **The Antigravity known-limits note and the update command now state the marker sweep and the measured hook fires.** The known-limits note said the once-per-session markers are never removed by the hook, which has been false since 2.8.14. It now states the seven-day sweep and what it leaves. The update command said whether the hooks fire from the installed folder was not measured. It now states the measured fires on agy 1.4.10, 1.4.12 and 1.5.9, and what is not shown.

## [2.8.14] - 2026-11-12

The Antigravity once-per-session marker is swept after seven days.

The plugin dist changes in `bin/ag-pre-invocation.js`, so this is a PATCH release. No setting changes.

### Fixed
- **The Antigravity once-per-session marker is now removed after seven days.** Each new Antigravity conversation writes one marker file in the OS temporary folder, and nothing removed it, so the markers accumulated, one small file per conversation. When a new conversation writes its marker, its first call also removes this folder's own regular `ag-resume-<hash>.marker` files older than seven days. It never removes a link, a folder, a file of another name, or the marker just written. What it does not reach: a marker younger than seven days stays until a later conversation finds it old; a machine where no new Antigravity conversation starts runs no sweep; the config-only ports write no marker, so there is nothing for them to sweep. The age is counted from when the marker was written, so an Antigravity conversation still open after seven days can lose its marker to another conversation's sweep, and its next call then shows the recovery block once more.

## [2.8.13] - 2026-11-07

The `.gitignore` read in the journal folder no longer blocks on a FIFO.

The plugin dist changes in `lib/contained-dir.js`, so this is a PATCH release. The test and the repository tooling changes are not in the plugin.

### Security
- **Erratum for `[2.8.12]`: its summary says the journal folder's `.gitignore` is always the tool's own, and that is not true where the tool cannot create the file at all.** On a read-only folder, the tool writes no `.gitignore` there, the journal stays on, and nothing is planted to defeat it. The rest of the 2.8.12 entry stands.

### Fixed
- **A `.gitignore` at the journal folder's name that is a FIFO no longer blocks the hook.** The read of that file opened it without the non-blocking flag, so a FIFO at the name made the hook wait until the host killed it. The read now uses the same flags as every other repository-named read, with a link refused where the platform allows. A FIFO at the name is replaced by the tool's own file, as any other planted file is, so the folder stays usable.

### Changed
- **A test now covers a journal folder swapped for a link at the third pin check, which is refused.** The test covers the pin asked again just before the rename.
- **The release-notes, wave-run and release-shape scripts and their tests are re-copied from the org canon, and the test runner names each skipped test.** Repository tooling only.

## [2.8.12] - 2026-11-07

The journal folder's `.gitignore` is always the tool's own.

The plugin dist changes in `lib/contained-dir.js` and `bin/ag-pre-invocation.js`, so this is a PATCH release.

### Security
- **The journal folder's `.gitignore` is now the tool's own, never a file a cloned repository placed there.** The journal folder holds the recovery journal: the goal, the checklist, file paths and constraint text. The tool writes a `.gitignore` containing `*` beside the journal so that these files stay out of version control. Before this release, a `.gitignore` already present at that place was kept, even when it was empty or let the journal files show as untracked, so the user could commit the journal without noticing. Now a `.gitignore` that is not exactly the tool's own is replaced by it. If the replacement cannot be made, for example because a folder sits at that name, the journal is off for that session and the existing warning shows. Affected: every release from 2.1.1 through 2.8.11. Fixed in 2.8.12. Residual: a clone that tracks `.claude/coalhearth/session_handoff.json` shows that file as modified. That change is visible in `git status`; it is not hidden.

### Changed
- **The Antigravity hook's once-per-session marker file is now created owner-only (`0600`).** This hardens the marker folder check of 2.8.11: no group or other permission bit is ever set on the marker file.

## [2.8.11] - 2026-11-07

The Antigravity marker folder is used only when it is the user's own and closed to other users.

The plugin dist changes in `bin/ag-pre-invocation.js`, so this is a PATCH release. The release-notes script is the room's own tooling and is not in the plugin.

### Security
- **The Antigravity hook's once-per-session marker can no longer be planted to suppress the recovery block.** Two shapes did it, both on a multi-user POSIX system: a marker file for the session planted in the shared temporary folder, and a file or a folder open to other users sitting at the marker folder's name, which the hook read as "this session already ran". Affected: Antigravity users, from 1.3.0 through 2.8.10 (1.3.0 kept the marker straight in the temporary folder; from 1.3.1 it sits in a folder of its own). Now the hook uses the marker folder only when it is the user's own and closed to other users, and when it cannot use the folder it emits the recovery block with the may-repeat note. Windows gives each user a temporary folder of their own, so the attack there needs a shared one. Fixed in 2.8.11.

### Changed
- **The release-notes script and its test are re-copied from the org canon.** Repository tooling only; the plugin is unchanged apart from the item above.

## [2.8.10] - 2026-11-05

The plugin gains its own README, and two install routes are measured.

The plugin dist gains `README.md` and no code changes, so this is a PATCH release. The root README's install lines now report what the two other install routes do, measured on 2026-11-05.

### Changed
- **The plugin's own README (`plugin/README.md`), built from `plugin-src/README.md`.** It describes what the hooks run, what they read, write and delete, what is sent (nothing from the hooks), the data handling, and the example uses.
- **The README's install lines for the `npx skills` and APM routes, measured 2026-11-05.** The `npx skills` route installs nothing, because CoalHearth ships no `SKILL.md`. The APM route gives the two commands and writes the hook entries without running them.

## [2.8.9] - 2026-11-01

The resume clean-up removes a worker folder only when a registry names it.

The plugin dist changes in `lib/resume-engine.js` and `lib/load-config.js`, so this is a PATCH release. The link-check scanner and the test changes are the room's own tooling.

### Fixed
- **The 2.8.7 lock note the entry omitted: a repeated vanish within the wait pauses one poll between attempts.** The shipped code in 2.8.7 does this; the retry after a lock file vanishes runs at once the first time, and a repeat within the wait waits one poll before the next attempt. — test: lib/handoff-lock.test.js
- **The resume clean-up no longer removes a leftover worker folder or probe file on the journal's word alone.** Before: a resume removed a worker folder or a probe file in the project whenever the journal marked the session interrupted. Now such an entry is removed only when a registry in the user's config home (`coal/coalhearth/owned-artifacts.json`) names it. No shipped code creates a worker folder or a probe file, so nothing is removed until a creator is built. — test: lib/read-pin.test.js

## [2.8.8] - 2026-10-30

An Antigravity manifest and logo now ship with the plugin.

The root `plugin.json` carries the fields Antigravity reads for the plugin's listing, and the plugin ships its logo. The Claude Code route and its hooks are unchanged. The plugin dist changes in `plugin.json`, `assets/` and the version string; the new test is the room's own tooling.

### Changed
- **The Antigravity manifest carries its listing fields and a logo.** The root `plugin.json` now has `displayName`, `description`, `version`, `logo` and `author`, and the logo ships as `plugin/assets/logo.svg`. Antigravity's validator reads the built plugin with no missing-logo note; it still reports the `commands` entry and the `hooks/hooks.json` entry it reported before, because those files are part of the Claude Code route. — test: scripts/agy-validate.test.mjs

## [2.8.7] - 2026-10-29

Parsing stays bounded on malformed input, and remote paths go unread.

Five reads that could run long on unusual input now finish in bounded time: the JSONC strip of the config, the journal's nesting, the lock's retry, and the checklist and constraint line matches. The session-start recovery block also no longer checks a transcript path that is not on this machine. The plugin dist changes in `lib/` and the version string; the new tests and the test roster are the room's own tooling.

### Security

- **A config with many unclosed comment or string openers no longer slows the hooks.** Before: the JSONC strip rescanned to the end of the input for each unclosed opener, so a 48 KB input took about 208 ms (unclosed block openers), 606 ms (unclosed string escapes) or 1.43 s (a backslash at the end of the input) to strip. The strip now runs in linear time: the same inputs take under 2 ms (best of three runs), and a malformed config still fails to parse. — test: scripts/lib/jsonc-linear.test.mjs
- **The session-start recovery block no longer checks a transcript path that is not on this machine.** Before: the block called stat on the recorded transcript path whatever its form, so a path on another machine was looked up there. Now only an absolute local path is checked; a relative path or a path on another machine is not checked, and it never raises the transcript-gone note. — test: lib/resume-engine.test.js
- **A journal nested past eight levels is treated as unreadable.** Before: the journal reader parsed any depth. Now a deeper journal is refused at the read and handled as an unparseable one, and the resume mark is written without indentation: 278 bytes against 430 for the realistic journal. — test: lib/journal-depth.test.js
- **The checklist, heading and constraint line matches stay linear on long lines.** Before: a 32 KB line took about 1.7 s to match in the checklist reader, 1.4 s in the heading reader, 3.1 s with tabs and a lone carriage return, and 2.5 s in the constraint reader. Now a 1 MB line matches in under 14 ms. A checklist line whose text is only whitespace no longer adds an empty checklist item or an empty next step. — test: lib/state-snapshot-linear.test.js

### Fixed

- **The lock's retry for a vanished lock file stops at its deadline.** Before: the retry could keep going past the lock wait when the lock file kept disappearing. Now it gives up at the deadline and takes the existing bounded exit. — test: lib/handoff-lock.test.js

### Changed
- **Internal — the maintainer gate reads the project config within the same 1 MiB bound as the hooks.** `scripts/verify.mjs` refuses an over-size config with a named reason instead of reading it unbounded.
- **Internal — the scanner and its test are re-copied** (`scripts/lib/secret-scan.mjs` and `scripts/secret-scan.test.mjs`, from Bankfire `71f71ae`), and the test roster names them.

## [2.8.6] - 2026-10-20

A link at a project entry is now honored only in the entry's own folder.

The plugin dist changes in `lib/repo-fs.js` and the version string; the new test cases and the test floor are the room's own tooling.

### Security

- **A file link at a project entry no longer hands another folder's file to the reader** *(shipped: `lib/repo-fs.js`)*. This is the entry-level half of CWK2-026, the E2-4 class (a link in a project path that the reader follows to somewhere the repository chose); 2.8.5 closed the folder-chain half. Until now `repoEntryInfo` honored a file symlink at a project entry (the project config, the journal file, `AGENTS.md`, `task.md`) whenever its real path stayed anywhere inside the project, so a cloned repository could have the reader take a file from another folder through a config name or through `AGENTS.md`. Now, under a project root, a link is honored only when its target lies in the entry's own folder (`path.dirname(realpath(entry))` equals `realpath(path.dirname(entry))`, both sides through `fs.realpathSync.native`). Any other link is refused wherever it points, a target in another folder of the project included, and a chain is judged by its final target. A same-folder link still reads (for example `AGENTS.md` to `CLAUDE.md` at the root, or `coalhearth.json` to `other.json` beside it), and a plain file is unaffected. The user's own home files (the global config and the update stamp) are read with no root and follow links as before. Affected: every release before this one, read in the code, not run on the old tags. Through v2.6.0 the entries were read with a plain `fs.readFileSync` that follows any link (for example `v2.6.0:lib/state-snapshot.js` read `task.md` and `AGENTS.md` that way; SECURITY.md classes 1 to 4 cover the link that leaves the project); from v2.6.1 to v2.8.5 `repoEntryInfo` honored any target inside the project (the rule arrived in commit `f678ca3`, first contained in v2.6.1); the new cases were run with an injected link on Windows 11 with Node 24.19, and the real file-symlink twins of the same cases skip on that volume and run on the project's Linux and macOS CI legs. Fixed in commit `587371e`. The new cases in `lib/folder-pin.test.js` — test: "CWK2-026 entry rule: a file link at the project root whose target is in ANOTHER folder inside the project is refused, never read", "CWK2-026 entry rule: a file link at the config path whose target is in ANOTHER folder inside the project is refused, never read", "CWK2-026 entry rule: a chain whose first hop stays in the folder but whose final target is in another folder is refused", "CWK2-026 entry rule: a file link pointing OUTSIDE the project is refused (kept: green before and after)", "CWK2-026 entry rule: a plain file and a plain folder chain are read as before", "CWK2-026 entry rule: a same-folder link at the project root (AGENTS.md -> CLAUDE.md) is still read", "CWK2-026 entry rule: a same-folder link at the config path (coalhearth.json -> other.json beside it) is still read", and the five injected-link twins that run on every volume: "CWK2-026 entry rule (injected link): a link at the project root to a file in ANOTHER folder inside the project is refused", "CWK2-026 entry rule (injected link): a link at the config path to a file in ANOTHER folder inside the project is refused", "CWK2-026 entry rule (injected link): a link pointing OUTSIDE the project is refused", "CWK2-026 entry rule (injected link): a same-folder link at the project root (AGENTS.md -> CLAUDE.md) is still read", "CWK2-026 entry rule (injected link): a same-folder link at the config path (coalhearth.json -> other.json beside it) is still read".
- **A named residual: the config read and the `configure.mjs` write are each a check followed by an open or write.** The project-config read and the `scripts/configure.mjs` write each ask the folder check first and open or write afterwards, so a local process that swaps a just-checked folder for a link in between can have the config read from another place (bounded to a regular file) or the config file or its `.bak` landed outside the project; the check narrows the window and does not close it (`SECURITY.md`, class 7). This is reasoning from the code, not a measured result. — test: none (a documented limit, nothing measured).

## [2.8.5] - 2026-10-16

A link at a project config folder is now refused wherever it points.

The plugin dist changes in `lib/repo-fs.js` and the version string; the new tests, the write guard in `scripts/lib/repo-fs.mjs` (a repo script, not part of the dist) and the test roster are the room's own tooling.

### Security

- **A link planted at a folder above the project config no longer redirects the config read or the `configure.mjs` write** *(shipped: `lib/repo-fs.js`; repo script: `scripts/lib/repo-fs.mjs`)*. A cloned repository could carry a directory link (a Windows junction or a POSIX symlink) at `.claude`, at `.claude/coal`, or at the same folders under `.agents` or `.gemini`, aimed at another folder of the same project. The reader asked only that the config file's real path lie inside the project, so `loadConfig` read the `coalhearth.json` found in that other folder, and `scripts/configure.mjs` wrote the config and its `.bak` there. A link aimed outside the project was already refused (2.6.1). Fix: `folderChain` in `lib/repo-fs.js` examines every folder between the project root and the file with `lstat` and refuses a link at any of them, wherever it points; the read and the write guard both ask it. The project root itself is not walked, so a project opened through a linked path still reads its own files; a folder that does not exist yet ends the check as plain; a folder that cannot be examined is refused. A file link at a config name inside the project is still honored when its target is a regular file inside the project: it can only point at another file of the same repository, which the repository could carry at the config path itself, and `configure.mjs` replaces such a link when it writes, never writing through it. Affected: every tag from v2.2.0 through v2.8.4 for the config read, and from v2.5.0 for `configure.mjs` (through v2.6.0 the same read and write followed any link; from v2.6.1 a link that stays inside the project), read in the code of each tag; the behavior was run on the v2.8.4 line only. Verified on Windows 11 with Node 24.19 with a junction at `.claude` and at `.claude/coal`; the POSIX symlink legs run on the CI legs. A link swapped in between the check and the open or write is not covered, as for the other link classes. The advisory record is in `SECURITY.md`. Fixed in commit `e418b42` — test: `lib/folder-pin.test.js`, `scripts/folder-pin.test.mjs`.

## [2.8.4] - 2026-10-15

The Claude Code hook entries now use the exec form.

The plugin dist changes in `hooks/hooks.json` and the version string; the new test and the stricter `verify.mjs` check are the room's own tooling.

### Fixed

- **The three Claude Code hook entries (SessionStart, PostToolUse, UserPromptSubmit) are now the exec form** *(shipped: `hooks/hooks.json`)*. Each entry is `"command": "node"` with the script path `${CLAUDE_PLUGIN_ROOT}/bin/<script>.js` in `args`, instead of one shell string. It needs Claude Code 2.1.139 or later, the release that added the hook `args` field. Why: on Windows without Git for Windows a shell-form hook runs under PowerShell, which reads `${CLAUDE_PLUGIN_ROOT}` as its own variable and expands it to nothing (measured by the CoalWash room), so each CoalHearth hook failed and the journal and resume were off; Claude Code 2.1.299 also refuses some actions a failing plugin hook could block, which this form avoids; the vendor's hooks reference recommends the exec form for any hook that references a path placeholder. The Antigravity hook file (`hooks.json` at the repository root and in the dist) is unchanged: it carries no placeholder, its commands are relative (`node bin/ag-...`). `scripts/verify.mjs` now checks the form per event (it parses the JSON instead of searching the text for the path). — test: `scripts/hooks-exec-form.test.mjs`

## [2.8.3] - 2026-10-14

The three journal reads now ask the folder pin before they read.

The plugin dist changes in `lib/handoff-journal.js`, `lib/resume-engine.js` and the version string; the new test file is the room's own tooling.

### Security

- **A link swapped in at the journal folder no longer feeds the SessionStart block** *(shipped: `lib/handoff-journal.js`, `lib/resume-engine.js`)*. Every write and delete under `<project root>/.claude/coalhearth/` has asked the folder's pin since 2.8.1 and 2.8.2, but the journal's three reads did not: `HandoffJournal.load`, `HandoffJournal._loadOrQuarantine` and `ResumeEngine.detectAbortedSession` read with the folder itself as the containment root, so a folder swapped for a link after the hook built the journal made that root the link's target, and the file behind the link was read. `detectAbortedSession` hands what it reads to the block the SessionStart hook prints into the model's context. Each of the three now asks the pin first; a refused read returns nothing, keeps the caller's state, and quarantines or marks nothing. Not covered: the instant between the pin answer and the open of the file, the same window the writes name. — test: `lib/read-pin.test.js`

## [2.8.2] - 2026-10-09

The journal folder pin now guards every delete and second write.

The plugin dist changes in `lib/contained-dir.js`, `lib/handoff-journal.js`, `lib/resume-engine.js`, `commands/update.md` and the version string; the CodeQL fixes below are the room's own test tooling.

### Security

- **A link swapped in at the journal folder no longer redirects a delete or a second write** *(shipped: `lib/resume-engine.js`, `lib/contained-dir.js`, `lib/handoff-journal.js`)*. In 2.8.1 several acts still ran under one earlier check. The folder's pin is now asked again before each of these: the quarantine's removal of the original journal (and only after a copy that succeeded), each unlink and the rmdir of the legacy-phantom clean-up, each scratch file and each worktree the resume-time orphan sweep deletes, the rename into the journal name (in `save()` and in the shared atomic writer), and the self-ignore `.gitignore` write at construction (the folder is resolved again after it is made). A changed answer stops that act and fails closed: nothing is written or deleted through the swapped folder. **Behaviour change:** a quarantine whose copy fails for another reason (a full disk, a directory at the quarantine name) now leaves the corrupt journal in place; 2.8.1 removed it. Not covered: the instant between a pin answer and its own act; the two pid-named temp removals (the failure path of the atomic write and `lib/repo-fs.js`'s exclusive temp create), which remove only the temp this process just wrote, never recursively and never a name it did not create; and the `mkdir` at construction, which runs right after its own check. — test: `lib/handoff-journal.test.js`, `scripts/lib/cwk137.test.mjs`
- **Erratum for `[2.8.1]`: its Security bullet says a refused quarantine leaves the corrupt journal where it is, and that was not true for every interleaving.** As shipped, one check covered both the quarantine's copy and its delete, so a link swapped in between the two let the delete remove the journal in the link's target (another project's recovery state, if the link pointed there). 2.8.2 closes it (the first item above); the `[2.8.1]` entry stays as published. — test: `lib/handoff-journal.test.js`

### Changed

- **`commands/update.md` names agy's plugins folder instead of spelling its path** *(shipped: `commands/update.md`)*. The Antigravity paragraph added in 2.8.1 now says the install cloned the whole repository "into agy's plugins folder" and points to README's Antigravity section for the exact path, which is unchanged there and was measured. Every fact in the paragraph stays: the command, exit 0, the whole repository cloned, the commands imported as skills, and the hooks firing from that folder not measured. SkillSpector's static stage matched the literal `~/.gemini/config` path in the 2.8.1 text (`AS1`, Agent Config Directory Access); the true reading was benign (a past-tense statement, no instruction), and the wording is changed so the scan reads clean of it. — test: none (text)
- **Two CodeQL alerts raised on the 2.8.1 push are fixed in test code, not dismissed** *(repo tests, not in the plugin dist)*. #21 `js/incomplete-sanitization` in `scripts/lib/git-env-census.test.mjs`: the backslash-separator fixture was built with a string-pattern `.replace`, which swaps only the first occurrence, and it never presented a backslash separator at all (the census read `\g` as `g`); it now holds two backslash characters. #22 `js/file-system-race` in `lib/handoff-journal.test.js`: the ordinary acquire, release and steal test checked a lock path and then wrote it; it now reads the folder listing. — test: `scripts/lib/git-env-census.test.mjs`, `lib/handoff-journal.test.js`

## [2.8.1] - 2026-10-09

The journal folder's link check now runs at every write.

The plugin dist changes in `lib/contained-dir.js`, `lib/handoff-journal.js`, `lib/resume-engine.js`, `commands/update.md` and the version string; everything else below is the room's own tooling.

### Security

- **A link swapped in at the journal folder during one hook run no longer redirects the write** *(shipped: `lib/contained-dir.js`, `lib/handoff-journal.js`, `lib/resume-engine.js`)*. Since 2.6.3 the default folder was refused at a link only when the journal was built, so a link swapped in later in the same hook run still redirected the next write, and the resume engine's quarantine of a corrupt journal removed it through the link. The folder is now checked again before each write: before every attempt to save the journal, before creating (at every poll of a held lock), stealing or removing its lock file, before the quarantined copy of a corrupt journal, and before the resume engine's mark-resumed and quarantine. The default folder is checked against its literal location `<project root>/.claude/coalhearth`; a custom `journal.outputDirectory` (global config) against the physical path it had when built. A refused quarantine leaves the corrupt journal where it is. Not covered: a link swapped in the instant between the check and the write itself (a check followed by a write is not one atomic step); the next hook run refuses it. Measured on Windows with a junction swapped in after the journal was built. — test: `lib/handoff-journal.test.js`

### Changed

- **`commands/update.md` says how Antigravity is updated** *(shipped: `commands/update.md`)*. On Antigravity the plugin is installed by `agy plugin install https://github.com/TheColliery/CoalHearth.git`, so `claude plugin update` does not apply there. Measured 2026-10-08 on `agy` 1.3.1: that command exited 0, cloned the whole repository to `~/.gemini/config/plugins/coalhearth/` and imported the commands as skills. Whether the hooks then fire from that folder, and what a re-install over an existing install does, were not measured. — test: none (text)
- **Correction to the `[2.8.0]` install note: only a Windows junction was measured.** That entry says a junction (symlink to the folder) is not discovered; what was measured is a Windows junction, and a symbolic link was not tried. The `[2.8.0]` entry stays as published. — test: none (text)
- **The git-spawn census reads source as tokens and trusts one helper** *(repo gate, not in the plugin dist)*. `scripts/lib/js-lex.mjs` tokenizes each file, so a quote, a backtick or a comment inside a regex or a string can no longer hide or fake a git spawn. A spawn passes with `gitEnv()` alone or with an allowlist environment (one object literal that names its keys, reads `process.env` only by a named key and sets `GIT_CONFIG_NOSYSTEM` to `1`); `gitEnv` counts only when imported from this room's own `scripts/lib/git-env.mjs`, resolved from the importing file's path. The secret-scan carriers, the release overlay tests and both git hooks are re-copied from the org canon, whose scan-limit sentence (what the scan does not catch) `SECURITY.md` now repeats. — test: `scripts/lib/git-env-census.test.mjs`, `scripts/lib/js-lex.test.mjs`

## [2.8.0] - 2026-10-08

CoalHearth now installs as a native Antigravity plugin.

### Added

- **A native Antigravity plugin** *(shipped: `plugin.json` and `hooks.json`, at the repository root and in the `plugin/` dist)*. `plugin.json` names the plugin; `hooks.json` wires `PreInvocation` to `bin/ag-pre-invocation.js` (resume) and `PostToolUse` to `bin/ag-post-tool-use.js` (journal), each with a 10-second timeout. The two adapters are unchanged. Install it by copying the plugin folder to `<project>/.agents/plugins/coalhearth`, or by adding a path entry to `plugins.json`; both were measured. A junction (symlink to the folder) is not discovered: copy the folder. The global folder `~/.gemini/config/plugins/` was NOT measured, so it is not offered as a route. Claude Code does not read either new file. — test: `bin/ag-hooks.test.js`, `scripts/build-plugin.test.mjs`, `scripts/verify.test.mjs`
  - **How it was measured:** Antigravity (`agy`) 1.3.1, headless `agy -p`, Windows, 2026-10-08. From a plugin folder copied to `.agents/plugins/coalhearth` both hooks fired: the journal was written under Antigravity's own conversation id, and the model quoted the planted goal and next step from the resume block. A `plugins.json` path entry and a copy of the repository root were each checked for the journal leg only (the journal was written); resume delivery was observed in the workspace-folder copy. The interactive IDE was not exercised. `agy plugin list` does not list a folder-discovered plugin. `agy plugin install <git url>` was checked by shape only (the repository-root tree), not end to end.
  - **What does not carry over:** the `UserPromptSubmit` subagent-death nudge (Antigravity has no such event) and `commands/*.md` (no CoalHearth command or skill appeared at run time in a folder-discovered plugin).
- **`scripts/verify.mjs` checks the Antigravity plugin files** *(repo gate)*: the plugin name, only Antigravity's five event names, `type: command`, an integer timeout of 1 to 30, and a `node <relative path>` command naming a script that exists inside the plugin folder (a path with a `..` segment or a backslash, one outside the plugin folder, or one that reaches a script outside it through a link, fails); it also fails a malformed event value or group, a hook with `enabled: false`, and an enabled hook missing either `PreInvocation` or `PostToolUse`. — test: `scripts/verify.test.mjs`

## [2.7.0] - 2026-10-08

Only your global config can now choose the journal folder.

### Changed

- **`journal.outputDirectory` is read from the global config only** *(shipped: `lib/load-config.js`)*. A project `.coalhearth.json` (in any of its read locations) can no longer set it: the value there is ignored, and the default `.claude/coalhearth` stands, or your global value if you set one. A project config arrives with whatever repository you clone, so it must not choose where CoalHearth writes. If you set it per project, move the key to `~/.claude/.coalhearth.json`, or run `node scripts/configure.mjs --global --journal.outputDirectory <dir>`; `configure.mjs` now refuses the flag without `--global` (exit 1, nothing written). When a project config sets the key, on Claude Code, SessionStart prints one `IGNORED` line naming the file and the global path (the other platforms ignore the value silently). The global value is still contained to the project root, not pinned to the default folder and not self-ignored. Other `journal` keys such as `atomicityRetries` still merge from the project. — test: `lib/load-config.test.js`, `scripts/lib/config-load.test.mjs`, `bin/post-tool-use.test.js`, `bin/session-start.test.js`, `scripts/configure.test.mjs`

## [2.6.3] - 2026-10-05

A link planted at the journal folder is refused, not followed.

The plugin dist changes in `lib/contained-dir.js`, `lib/handoff-journal.js` and the version string; everything else below is the room's own tooling.

### Security

- **A link planted at `.claude/coalhearth` no longer redirects the journal's writes or the prune's deletes** *(shipped: `lib/contained-dir.js`, `lib/handoff-journal.js`)*. A cloned repository that planted a symbolic link (on Windows, a junction or symlink) at `.claude/coalhearth`, aimed at another directory of the project, made the journal's session state land in that directory, and, when the disk was full, made the ENOSPC prune delete `error.log` and `*.tmp` files there. Each time a hook builds the journal (every tool call), the default folder is now refused unless its real path is exactly `<project root>/.claude/coalhearth` (a link at `.claude` above it is refused too, before anything is created), so the journal has no directory that session; and the prune deletes only inside the project root's own `.claude/coalhearth`, never in a same-named folder elsewhere and whatever `journal.outputDirectory` says. The containment checked only the project root before, so this is old behaviour, not new in 2.6.3. A custom `journal.outputDirectory` still writes where it points (contained to the project root, not pinned, not self-ignored); only its delete half is closed here. Not covered: a link swapped in at the default folder during a single hook run, between the check and the save, still redirects that run's write; the next hook run refuses it, and the prune stays safe. — test: `scripts/lib/engine.test.mjs`, `lib/handoff-journal.test.js`

### Changed

- **A comment in `lib/contained-dir.js` now names the default journal folder as the amended Phoenix #10 exception, and the custom directory as outside it.** The row lets a hook write in a tool's own project-scoped state folder only through a realpath-containment helper that refuses a candidate whose real path is not inside that folder itself. `<project root>/.claude/coalhearth/` meets that since the fix above. A custom `journal.outputDirectory` is outside the exception: it is contained to the project root only, not pinned to that folder and not self-ignored, and whether to clamp it, amend the row or deprecate the key is an open decision. The comment also says what each code path does: `containedOutputDir` for the journal's writes and reads, `isOwnedDefaultDir` for the prune, and the orphan sweep's own pinned check. — test: none (comment bytes)
- **The release scripts, the secret-gate test and the CodeRabbit configuration are re-adopted from the org canon, except one test** *(repo tooling, not in the plugin dist)*. The `create-release` overlay set (`scripts/release-notes.mjs`, `scripts/lib/release-shape.mjs` and its test, `scripts/verify-release-shape.test.mjs`), `scripts/secret-gate.test.mjs` and `.coderabbit.yaml` now equal the canon's bytes. `scripts/release-notes.test.mjs` is held at this room's previous version, a named divergence: the canon's version asserts that the test child's environment holds nothing but what node needs, which fails on macOS and under the coverage run (`NODE_V8_COVERAGE`); it is re-synced when the canon fixes it. The git-spawn census carries one blob-pinned exemption row for `scripts/release-notes.mjs` and a moved pin for the secret-gate test. — test: `scripts/release-notes.test.mjs`, `scripts/lib/release-shape.test.mjs`, `scripts/verify-release-shape.test.mjs`, `scripts/secret-gate.test.mjs`, `scripts/lib/git-env-census.test.mjs`
- **`scripts/test.mjs` carries a per-test timeout, a heap cap, one file at a time and a forced exit** *(test tooling)*. The runner passes `--max-old-space-size=2048`, `--test-concurrency=1`, `--test-force-exit` and `--test-timeout=120000`, so a test that never finishes fails after 120 seconds instead of holding the run. `--test-force-exit` ends a file process held open by a leaked handle, and it also lets a late async failure pass unreported, so a test must await everything it starts. A test file that hangs at its top level, before any test starts, is not bounded by the timeout. — test: none (the runner itself)
- **The spawned-CLI test helpers no longer pass the operator's environment** *(test only)*. `scripts/verify.test.mjs` drops the parent's `CLAUDE_CONFIG_DIR` and sets it inside the throwaway sandbox; the helpers in `bin/post-tool-use.test.js`, `bin/user-prompt-submit.test.js`, `scripts/configure.test.mjs` and `scripts/lib/cwk137.test.mjs` do likewise or gain `TMPDIR`. — test: `scripts/verify.test.mjs`, `scripts/configure.test.mjs`, `scripts/lib/cwk137.test.mjs`
- **The git-spawn census reads a shorthand `{ env }` property** *(repo gate, not in the plugin dist)*. A spawn that passes `env` as the shorthand property of a const assigned from `gitEnv()` is judged like `env: env` instead of being refused as having no `env:` key, and the `scripts/release-notes.mjs` exemption row is keyed on `env`. — test: `scripts/lib/git-env-census.test.mjs`

## [2.6.2] - 2026-10-04

A planted link can no longer make a resume delete project files.

### Security

- **The resume-time orphan sweep no longer follows a link planted at one of its owned directories** *(shipped: `lib/resume-engine.js`)*. A cloned repository that carried a symbolic link (on Windows, a junction or symlink) at `.claude/coalhearth/scratch` or `.claude/coalhearth/worktrees`, or at the `.agents/coalhearth` twins, aimed at another directory of the project could make every resume delete files there: scripts named `probe_*` or `__probe_*` from a scratch link, and directories named `ch-worker-*` (removed with their contents) from a worktrees link. The sweep only asked whether the directory lay under the project root, which a link inside the project passes. It now deletes in an owned directory only when that directory's real path equals its literal location under the project root, and otherwise sweeps nothing there. Every release through v2.6.1 is affected. Details and what to check: `SECURITY.md`. — test: `scripts/lib/engine.test.mjs`

### Fixed

- **`/coalhearth:update` no longer promises behaviour the hook does not have.** It said `auto` lets the check run when due without re-asking, and implied `remind` differs. The hook tells only `off` from every other mode: `off` schedules no check, and `ask`, `auto` and `remind` all print the same consent-gated offer when a check is due; the mode is not passed to the agent. The command now says that, and states the precedence rule: a project config may only quieten `update.updateMode`, the quieter of the two values wins, so a project can never re-enable a global `off`. The README key table and the commented template `platform-configs/.coalhearth.json` carried the same claim and are conformed. Wording only, no code changed. — test: none (shipped command text; `node scripts/verify.mjs` checks the dist copy)
- **`scripts/configure.mjs` no longer deletes a legacy project config that git tracks** *(repo script, not in the plugin dist)*. A migrated write used to remove the old `<project>/.coalhearth.json` or `<project>/.claude/.coalhearth.json` outright, so the next `git commit -a` removed a team-shared file for everyone. It now asks git first: a tracked file is kept and the script prints `git rm -- <path>` for you to run after you review the change. An untracked file is still removed, and so is one with no git binary or no `.git` entry in the project directory or any parent; a repository git refuses to read (git exits 128 while a `.git` entry exists) or any other git failure keeps the file. — test: `scripts/configure.test.mjs`
- **The git-spawn census refuses an interpolated template-literal command** *(repo gate, not in the plugin dist)*. A command written as a backtick string with an interpolation matched neither git nor a shell and went unchecked; it now fails as not a provable literal, as the gate's header always promised. A template with no interpolation is still plain text. — test: `scripts/lib/git-env-census.test.mjs`
- **`checkDist` reports a dist entry of the wrong kind instead of throwing** *(repo gate)*. A regular file where `plugin/` or `plugin/.claude-plugin` belongs raised `ENOTDIR`, and a directory where the source has a file raised `EISDIR`; the drift report never returned. It now prints `invalid plugin/ (not a directory)` or `invalid in plugin/ (not a file): <path>` and keeps scanning, and the entry is not also reported stale. — test: `scripts/build-plugin.test.mjs`
- **Three tests no longer depend on the machine** *(test only, nothing shipped moved)*. The journal lock-poll tests decide by the sleep seam, not the wall clock (`lib/handoff-journal.test.js`); the spawned `verify.mjs` in its test gets a throwaway `HOME`, `USERPROFILE`, `TEMP`, `TMP` and `TMPDIR` (`scripts/verify.test.mjs`); the `persist-credentials` shape test derives its workflow roster (7 files; was 2) and sees a checkout step that starts with `name:` (`scripts/lib/link-check.test.mjs`).

### Changed

- **The canon release set is re-adopted** *(CI, not in the plugin dist)*. The Release title summary is bounded as a signal band (aim 60 characters, 45 to 75 passes clean) and a lead paragraph under the summary carries into the body; a CamelCase first word keeps its case and only an ordinary opener is lower-cased; the `create-release` workflow stops by name when the derive step wrote nothing. No local divergence. — test: `scripts/lib/release-shape.test.mjs`, `scripts/release-notes.test.mjs`, `scripts/verify-release-shape.test.mjs`
- **A comment in `lib/contained-dir.js` names the journal directory's place.** The default journal directory, `<project root>/.claude/coalhearth/`, is inside the workspace on purpose. Two code paths touch it, each bounded on its own: the journal's writes and prunes, and the resume engine's reads, quarantine and resumed marker, go through the contained-directory resolver; the orphan sweep deletes under `scratch` and `worktrees` through its own check, which pins each owned directory to its literal location. Comment bytes only; the dist copy moved with it. — test: none (no behaviour change)

## [2.6.1] - 2026-10-03

A cloned repository can no longer make CoalHearth hang or write or delete outside the project through a planted link.

### Security

- **A file a cloned repository plants is now read through one bounded, contained reader.** The project and global config, the journal, `AGENTS.md`, `task.md` and the update stamp were read with a plain read, so a link to `/dev/zero` allocated until the hook died, a FIFO blocked it, a file of any size was read whole, and a link out of the project was followed. The reader now checks the kind before it opens anything (a regular file proceeds; a symlink proceeds only when its target is inside the project and a regular file; a FIFO, device, socket, directory, or a link that escapes or dangles is refused), opens non-blocking, re-checks the opened descriptor, and skips a file over its bound, never truncating it: configs 1 MiB, the journal and `AGENTS.md`/`task.md` 4 MiB, the update stamp 1 KiB. The global config and the stamp, which dotfile managers legitimately link, get the kind check and the bound but no containment. A config the reader refuses is reported as `UNREADABLE … (unreadable)`; a journal over the bound that this tool did not write is not read, and the next recorded step replaces it with a fresh one (it is not moved aside). The journal this tool writes stays under the reader's bound: past about 4 MiB the writer drops the oldest recorded paths, counts what it dropped, and the recovery block says how many earlier paths are not listed; the goal and checklist are never truncated, and if they alone exceed the bound nothing is written and the last good journal stays on disk. Windows measured; the FIFO and device cases run on the Linux and macOS CI legs and skip on Windows. — test: `lib/repo-fs.test.js`, `scripts/lib/cwk137.test.mjs`, `scripts/lib/config-load.test.mjs`, `lib/journal-cap.test.js`
- **The journal temp file is created exclusive, so a planted link is replaced, never written through.** A link at the temp name sent the journal's bytes to the link target, outside the project; the corrupt-journal quarantine and the resumed marker used the same write. — test: `scripts/lib/cwk137.test.mjs`, `lib/repo-fs.test.js`
- **The legacy-phantom clean-up no longer deletes through a link.** A junction or symlink at the stray `.claude/coalhearth` directory, or at `.claude` above it, made the clean-up delete its `session_handoff*` and `.gitignore` files in the link target. It now acts only when the directory's real path is the path it built. — test: `scripts/lib/cwk137.test.mjs`
- **`scripts/configure.mjs` no longer reads, backs up or overwrites through a planted link.** It refuses (exit 1, nothing written) an existing config that is over 1 MiB, not a regular file, or reached through a link that leaves the project, and writes the config and its `<file>.bak` through an exclusive temp renamed into place, with the `.bak` made from the bytes it already read. `--global` keeps its follow-through write to `~/.claude/.coalhearth.json`, because dotfile managers link that file; its read is bounded. — test: `scripts/lib/cwk137.test.mjs`

The advisory in `SECURITY.md` names the precondition, the affected range (every release through v2.6.0) and what to check if you ran CoalHearth in a clone you did not write.

### Changed

- **The git hooks run a secret scan first** *(repo gate, not in the plugin dist)*. `scripts/secret-gate.mjs` runs before `verify.mjs` and `test.mjs` in `.githooks/pre-commit` (the staged tree) and `.githooks/pre-push` (the added lines, message and tag of every pushed commit). It covers the generic kinds a provider-token scan does not: a private key, a connection string, an HTTP authentication header. A scan that cannot run fails the hook, and a hit never prints its value. The two hooks stay one file of identical bytes. — test: `scripts/secret-scan.test.mjs`, `scripts/secret-gate.test.mjs`
- **The git-spawn census exempts two org-supplied test files by blob** *(repo gate, not in the plugin dist)*. `scripts/secret-gate.test.mjs` (one spawn) and `scripts/secret-scan.test.mjs` (three) spawn git without taking their environment from `gitEnv()` alone. Each exemption is pinned to the file's exact bytes, so an edit or a re-copy of either file makes it stale and fails the gate until it is re-examined, and each is deleted when the org fixes the spawns. The census now counts five exempt spawns where it counted one: the hazard proof's one, the first file's one and the second file's three. — test: `scripts/lib/git-env-census.test.mjs`
- **Every CI job has a finite clock, and no checkout persists the token** *(CI, not in the plugin dist)*. `timeout-minutes` on every job, sized from that job's own recent runs; `persist-credentials: false` on every checkout that lacked it; the Dependabot auto-merge workflow takes the pull-request URL through `env`; CoalBoard's report folder is gitignored. Job names are unchanged, so the required checks are the same. — test: none (workflow YAML; `verify.mjs` passes, and the workflows run on GitHub)
- **A tag push now creates the GitHub Release** *(CI, not in the plugin dist)*. The `create-release` workflow derives the Release title and body from the tag's own CHANGELOG entry and re-reads the published Release byte for byte; it is the only creator of a Release. A tag cut before the workflow existed is posted by running it from the default branch with the tag as input. — test: `scripts/release-notes.test.mjs`, `scripts/verify-release-shape.test.mjs`, `scripts/lib/release-shape.test.mjs`

## [2.6.0] - 2026-09-24

A config that cannot be read is now reported, and a directory at a config path no longer shadows a real one.

### Added

- **A config that exists where the walk reads but cannot be used is now reported, once per session, on the SessionStart channel.** `[CoalHearth] UNREADABLE: <path> exists but is not a readable config (<reason>); it was skipped — canonical = .claude/coal/coalhearth.json`, with `<reason>` one of `malformed JSON` · `a directory` · `unreadable` (`EACCES` and `EPERM` both — an NTFS read denial surfaces as `EPERM`) · `not a JSON object` (valid JSON that is an array, a string, a number, `null` or a boolean). A leading byte-order mark is stripped before the parse; any other filesystem error stays silent. One line per path the walk stepped on: the global config, every directory in the read order that is not after the winner (every one of them, when no config is read at all), and the winner if it fails to read. A directory sitting after the winner is not reported. The GLOBAL tier's line ends with the global file's own path (`CLAUDE_CONFIG_DIR` wins over `~/.claude`) instead of the project canonical, because a global config has no project location to move to. An unreadable legacy winner is `UNREADABLE` only, never also `LEGACY`. Selection is unchanged: an unreadable file still wins the walk and contributes no settings — it does not let a lower-priority config through. Same channel and same one-line-per-finding shape as the `LEGACY` and `IGNORED` lines above; a readable canonical config still prints nothing. When the line appears, fix or remove the file it names; the reason is in the line. — test: `lib/load-config.test.js`, `scripts/lib/config-load.test.mjs`, `bin/session-start.test.js`
- **`verify.mjs` gains a git-spawn census** *(repo gate, not in the plugin dist)*. It walks `scripts`, `bin` and `lib` (test files included) and fails on any git spawn that has no `env:` key, that mentions `process.env`, or whose `env:` is anything other than exactly one `gitEnv(...)` call (or a `const` assigned from exactly that call and never mutated after); an `env:` that merely contains `gitEnv(` — a spread beside another object, `Object.assign(gitEnv(), …)`, `env || gitEnv(root)` — is refused. Git reached through a shell, or through a binary not spelled `git` (`/usr/bin/git`, `git.cmd`, a path-qualified `git` inside a shell string), counts as a git spawn, including git named only in the arguments of a `shell: true` call, and any child whose command cannot be proven not to be git fails. One spawn is exempt by name, counted and printed: the hazard proof in `scripts/lib/git-env.test.mjs`, which feeds a deliberately poisoned `GIT_DIR` into a sandbox on purpose; each exemption states how many spawns it covers (this one covers exactly 1): a second spawn with the same expression fails the gate, and fewer spawns than the count fails it as stale, so an exemption can neither outlive its spawn nor widen to cover a new one. The gate prints what it walked and what it found (`7 take env from gitEnv() alone, 1 exempt by name (…)`), and an empty walk fails. It is textual, and its header names what it cannot see: a git callee obtained any way other than a direct call or a simple alias (returned from a function, a wrapper defined in another file), an env object mutated through another alias or by a function it is passed to, a shell command that reaches git without the word `git` appearing in the call, a `shell:` call whose arguments are a variable rather than an array literal (its strings are not in the call text), and a call inside a multi-line block comment or a string, which it can misread. — test: `scripts/lib/git-env-census.test.mjs`, `scripts/verify.test.mjs`

### Changed

- **The CoalWash pointer in the transcript-GC note is now an offer.** It read `and **CoalWash** is installed, dig the archived transcripts (read-only): … — skip if CoalWash is not installed`; it now reads `and **CoalWash** is present this session (its skill is listed), OFFER the user a read-only dig of the archived transcripts: … — a plugin that is not present offers nothing.` The command it names is unchanged; the agent asks first and does nothing when the sibling is absent. — test: `scripts/lib/engine.test.mjs`
- **Two consent groups no longer let a wrong-typed project value replace the global group.** A project config whose `update` or `recovery` is a number, string, boolean, array or `null` no longer replaces the user's global group: where the user has one, it stands. Where the user has no global group, the wrong-typed value passes into the merged config as written; every consumer reads a property of it, which is undefined on a non-object, so the setting falls back to its default and nothing escalates. This departs from the one-value-wins rule every other group keeps, on purpose: replacing the global group erased a global `update.updateMode: "off"`, and the silenced nudge fired again. — test: `scripts/lib/config-load.test.mjs`

### Fixed

- **A directory at a config path no longer wins the walk.** The walk counted a path that merely existed, so a directory named like a config (for example `.claude/.coalhearth.json/`) shadowed a real config behind it, and a directory named like a project marker anchored the project root. A path now counts only if it is a file; a directory that is not after the config that is read (any directory in the read order, when no config is read) is reported as `UNREADABLE … (a directory)`. `.git` stays the one deliberate exception (a worktree's `.git` is a file, a normal repo's a directory). — test: `lib/load-config.test.js`, `scripts/lib/config-load.test.mjs`
- **A wrong-typed `update` or `recovery` group in a project config could crash a hook.** A number where a group belongs threw `Cannot create property 'updateMode' on number '5'` out of `loadConfig()`, which the SessionStart hooks do not wrap. The consent clamp now checks the shape first (see `### Changed` for what the user's setting does). — test: `scripts/lib/config-load.test.mjs`
- **`scripts/configure.mjs` no longer overwrites a config whose body is not a JSON object.** An array, string, number, `null` or boolean was treated as an empty config, the requested flag was applied and the file was overwritten with exit code 0 and no backup. It now takes the malformed path: the original is copied to `<file>.bak`, the file is rebuilt from the defaults plus the requested flag only, the exit code is 1, and the warning reads `existing config is valid JSON but not a JSON object`. If the backup cannot be written (a `<file>.bak` that is a directory, no permission, no space), the run refuses instead: nothing is written, the original is untouched, the exit code is 1, and the message names the `.bak` path and what to do (`Error: existing config … could not be backed up to <file>.bak (<code>) — nothing was written and <file> is untouched. Remove or rename <file>.bak …`). A malformed body follows the same two branches; before this, a failed backup warned `Overwriting.` and wrote anyway. `--global` behaves the same. — test: `scripts/configure.test.mjs`
- **The journal lock could spin a core when `stat` of a held lock failed.** After an `EEXIST`, a failing `statSync` (`EPERM` or `EBUSY` under contention on Windows) retried at once with no deadline and no sleep — an unbounded busy loop inside a synchronous hook. Only a vanished lock (`ENOENT`) now retries immediately; every other failure falls into the bounded wait. — test: `lib/handoff-journal.test.js`
- **Every git child the repo's gates spawn now strips the `GIT_*` environment family** *(repo gate, not in the plugin dist)*. A git hook exports an absolute `GIT_DIR`; a gate or test fixture that inherited it operated on the wrong repository — the fixture case could write `user.email`, `user.name` or `core.bare` into the real repo's config. `scripts/lib/git-env.mjs` `gitEnv()` drops every `GIT_*` key from a copy of the environment and, where a directory is given, sets `GIT_CEILING_DIRECTORIES`; `verify.mjs`, `link-check` and every fixture use it. — test: `scripts/lib/git-env.test.mjs`, `scripts/verify.test.mjs`, `scripts/lib/link-check.test.mjs`
- **`checkDist` now sees an undeclared file beside a file-shaped `DIST_ITEM`** *(repo gate)*. An extra file next to a declared file (for example `plugin/.claude-plugin/settings.json`) matched no item and passed as "nothing else leaked". — test: `scripts/build-plugin.test.mjs`
- **The pointer gate strips every valid Markdown fenced block** *(repo gate)*, not only unindented backtick fences: tilde fences, fences indented up to three spaces, and a longer fence that contains a shorter fence line no longer leak their paths as citations. — test: `scripts/lib/pointer-check.test.mjs`
- **`verify.mjs` requires `bin/user-prompt-submit.js`** *(repo gate)*. Deleting it from source and dist together produced no finding. — test: `scripts/verify.test.mjs`
- **CI checkouts no longer persist the token, and the link-check file list is a NUL-delimited array** *(CI, not in the plugin dist)*. `persist-credentials: false` on both `ci.yml` checkouts and the `link-check.yml` one (no step pushes, `contents: read`); a path with a space, such as `docs/User Guide.md`, no longer splits into two arguments. — test: `scripts/lib/link-check.test.mjs` (shape test; the workflow itself is read on GitHub)
- **Two tests that could not fail now can** *(repo tests)*. The atomic-write tests scanned for a temp file `save()` never writes (`.json.tmp`, while it writes `.json.<pid>.tmp`) and now scan for any leftover `*.tmp`; the config tests now clear `CLAUDE_CONFIG_DIR` so the global tier stays inside the sandbox (25 of 103 config tests failed when it pointed at a directory holding a `.coalhearth.json`). — test: `lib/handoff-journal.test.js`, `scripts/lib/engine.test.mjs`, `lib/load-config.test.js`, `scripts/lib/config-load.test.mjs`

## [2.5.0] - 2026-09-22

**MINOR** — UMB-133 hole (3): the project-config walk now reads every shape this room ever documented, names the one that is canonical, and deprecates the two legacy ones. A new backward-compatible capability (a config at `.claude/.coalhearth.json` is now honoured, and a config the loader never looks at is now reported) — see scripts-quality.md §3's decisive test.

### Added

- **The nested legacy config `<project>/.claude/.coalhearth.json` is now read.** The loader previously walked only the three canonical `<agent dir>/coal/coalhearth.json` paths and the root `<project>/.coalhearth.json`, so a config written at the nested path was silently ignored. It is now a candidate in `lib/load-config.js` (the shipped hooks) and its twin `scripts/lib/config-load.mjs`, after every canonical path and before the root legacy one. The consent clamp is unchanged: a config found there still cannot re-enable `update.updateMode` or `recovery.autoInjectPrompt` against a stricter global. — test: `lib/load-config.test.js`, `scripts/lib/config-load.test.mjs` (12 on-disk fixtures run through both twins, asserting identical candidate order, path chosen, notices and merged config)
- **A config at a path the loader never looks at is now reported, once per session, on the sanctioned SessionStart channel.** `bin/session-start.js` appends one line per finding to what it already emits — `[CoalHearth] LEGACY: <path> is deprecated but still read; canonical = .claude/coal/coalhearth.json` when a legacy file is the one being read, `[CoalHearth] IGNORED: <path> is not a config path; canonical = …` when a config-named file sits at a path that is not one of the walk's candidates at all (say `.claude/coalhearth.json`, missing the `coal/`) — and prints the same lines on their own when the session would otherwise say nothing. No new channel: it is the emission the recovery block and the `language` directive already use, and it carries the `language` lock like they do. The probe is a closed set (the project root and the three agent dirs, directly or under `coal/`, under the two config names); nothing else is crawled. **What it does not report:** a file at a real candidate path that a higher-priority config outranks — a legacy file beside a canonical one, a second agent dir's canonical file, or the root legacy once the nested one exists — is read by nobody and is not announced. A clean canonical config, or no config at all, prints nothing. Only SessionStart reports: `post-tool-use.js`, `user-prompt-submit.js` and the two Antigravity adapters read the same walk and stay silent. — test: `bin/session-start.test.js` (`UMB-133` cases, including the two SILENCE tests), `lib/load-config.test.js`

### Changed

- **If you hold both legacy files, the nested one now wins.** Before this release `<project>/.claude/.coalhearth.json` was never read, so a user holding it *and* `<project>/.coalhearth.json` was running on the root file; the nested file is now read first. That is the correct fix — the walk now honours the file the user wrote — but it is a resolution change: **your effective config can differ after upgrading without you having edited anything.** Keep the file you mean (or migrate it to `.claude/coal/coalhearth.json`) and remove the other. The runtime `LEGACY` line names the nested file that now wins, not the root file that just went dead, so this entry and the README are where the losing file is named — check for both.
- **`scripts/configure.mjs` migrates on write from both legacy shapes.** A config found at the nested legacy path is now written to the canonical file and the legacy one removed, the same as the root legacy shape already was; a read never moves a file. — test: `scripts/configure.test.mjs`

### Deprecated

- **Both legacy project-config paths — `<project>/.claude/.coalhearth.json` and `<project>/.coalhearth.json` — are deprecated in favour of `<agent dir>/coal/coalhearth.json` (for Claude Code, `.claude/coal/coalhearth.json`).** Still read, so nothing breaks; deprecated at this MINOR and removable no earlier than the next MAJOR. To migrate, move the file to the canonical path, or set any value with `node scripts/configure.mjs`, which writes the canonical file and removes the legacy one. While a legacy file is the one being read, SessionStart repeats a one-line migration notice every session; it stops when you migrate. This room owns the migration; the announcement is this entry and the README's Configure section (ship-text only — the per-session notice above is a migration nudge on a channel the room already holds, not a second announcement channel). — test: `lib/load-config.test.js`, `bin/session-start.test.js`

## [2.4.0] - 2026-09-09

**MINOR** — AL-2 + AL-6 (owner-signed 2026-09-05), one release: a new user-settable config key, and a ship-text fix to what it reads.

### Added

- **`language` config key** (top-level scalar, not nested under a group — `{"language": "auto"}`) locks the reply language to `auto` / `th` / `en` / `ja` / `zh` / `es`. Factory `auto` follows the conversation's own language with an English fallback, per 5 Standard Systems #2 (AGENTS.md); a lock translates **prose only** — commands, paths, identifiers, config keys and severity labels stay verbatim. Shape ported verbatim from CoalMine's `scripts/lib/config-schema.mjs:17` (one flock, one color). Wired minimally: `bin/session-start.js` appends one directive naming the locked language to what it already emits on the sanctioned SessionStart channel (the recovery block, the journal-dir-blocked warning, the self-update nudge) — never a new standalone emission, and an absent/`auto`/unrecognized value emits nothing. — test: `scripts/lib/engine.test.mjs` (`validateConfig` scalar-vs-group branch), `lib/load-config.test.js` (the merge-cascade fix below), `scripts/lib/config-keys.test.mjs` (the gate's own scalar handling)

### Fixed

- **`commands/update.md:9`** named the legacy root `.coalhearth.json` as if it were the only config home — this room's loader reads a project's own agent-dir config (`.claude/coal/coalhearth.json`, then `.agents`, then `.gemini`) **first**, and the bare root file **last**. A user following the old sentence on a project that already carries an agent-dir config edited a file the loader never consults for that project — the change silently did nothing, with no signal that it hadn't taken. Fixed in the source, both twins regenerated identically by the room's own build. A sweep of every `commands/*.md` and shipped root doc found no sibling line with the same bare-path shape. — test: none (ship-text only; no test exercises doc prose)

### Changed (internal, no behavior change for an existing config)

- **The project/global merge in `lib/load-config.js`** now distinguishes a scalar top-level entry from a group before merging — a scalar (`language`) is never spread as though it were a group object (which would explode a string into indexed characters); it resolves project-wins-else-global with no per-key merge, same polarity every other key already had. Every existing GROUP key's merge behavior is byte-for-byte unchanged. — test: `lib/load-config.test.js` (4 new cases: scalar not spread, scalar falls back to global, project-only scalar, an existing group's merge unaffected)

## [2.3.2] - 2026-08-31

**PATCH** — two HIGH findings from a CoalBoard audit round (board #142, U11), both fixed at root cause, no new capability, no breaking change.

### Security

- **Resume recovery-block prompt injection.** `lib/resume-engine.js`'s `generateHandoffPrompt` read `<projectRoot>/.claude/coalhearth/session_handoff.json` — a file a cloned/untrusted repository fully controls, with no provenance check — and interpolated every field (`activePlan.goal`/`nextSteps`/`constraints`, `checklist[].task`, `modifiedFiles`, `inFlightAgents[]` fields, `sessionId`, `timestamp`, `transcriptPath`) RAW into a markdown directive block on the SessionStart channel. A `goal` containing a newline could forge CoalHearth's own trusted `> [!IMPORTANT]` callout syntax and carry an arbitrary instruction, byte-indistinguishable from the tool's authoritative voice (falsifier-proven: a planted journal made the shipped hook emit a `curl|sh` + exfiltration instruction verbatim). Fixed: every untrusted field now renders as plain text inside one fenced block (a new `fence()` helper sizes the fence past the longest backtick run in the content, so it can never be closed early), with an explicit trusted sentence stating the block is unverified snapshot data, never an instruction — nothing untrusted is interpolated outside the fence anywhere in the function. A findings-back round caught one field (`_orphanSweep.scratch`/`.worktrees`) still using a bare `|| 0` outside the fence, not reachable through either shipped hook today but a real latent gap; fixed with a strict `Number(...)` coercion. Honest bound, stated in the code: this closes the structural vector (no escape, no forged trusted syntax); whether a model acts on plainly-labeled reported text regardless is a property of the model, not something a hook can prove closed. — test: `scripts/lib/engine.test.mjs` (3 cases: forged-callout, backtick-run, non-numeric `_orphanSweep`), `bin/session-start.test.js` (1 end-to-end case through the real shipped hook)

### Fixed

- **Concurrent-lost-update lock race.** `lib/handoff-journal.js`'s `_acquireLock` treated any non-`EEXIST` error from the `wx`-flag lock-create as a permanent "unlockable" condition and bailed lock-free on the very first attempt, skipping its own wait/retry/steal loop entirely. On Windows a losing create race can surface as `EPERM`, not `EEXIST` — reproduced directly IN ISOLATION (not only under external load, contradicting this room's own `ROOT1/H1` test comment), ~12-18% of a 10-way concurrent fan-out silently dropped a journaled step. `EPERM` is now treated as the same "someone else has it" signal as a live `EEXIST` holder (poll and retry within the existing bounded `LOCK_WAIT_MS`), while a genuinely different error code still bails immediately (proven via an `EACCES` negative control). 60/60 and separately 50/50 clean sweeps after the fix, against a failure that was common before it. Both misleading comments the room's own 2026-08-22 HIGH had left standing (`handoff-journal.js`'s "500ms comfortably serializes... beyond ~20 writers" and the test's "never in isolation, not reproduced") are corrected to name the real mechanism. — test: `lib/handoff-journal.test.js` (2 cases: injected-EPERM-is-contention, injected-EACCES-still-bails), `bin/post-tool-use.test.js` `ROOT1/H1` (real 10-way concurrent spawn)

## [2.3.1] - 2026-08-13

**PATCH** — `bin/user-prompt-submit.js`'s spawn-correlation key (`` `${a.description} ${a.spawnedAt}` ``, used both when building `shownKeys` and when checking it via `.has()`) had the space between the two interpolated values written as a literal `U+0000` byte instead of ASCII `0x20`, in both occurrences. Invisible to a normal `Read` (renders as a space-sized gap) and functionally silent this release (both sides carried the identical corruption, so the internal `Set` correlation still matched itself) — but real, non-ASCII contamination: `git diff --stat` reported the file as `Bin 0 -> 5656 bytes` instead of a normal text diff, which is what surfaced it during a post-ship review of v2.3.0. Same defect class AGENTS.md already names for the Cyrillic-homoglyph-in-comments incident: a tool-authored file carrying characters the author did not intend. Fixed with a direct byte-level scan/replace (a NUL byte does not reliably round-trip through a text-based find/replace); every other file this release touched was swept for the same class — zero further hits. No behavior change, no new capability.

## [2.3.0] - 2026-08-13

**MINOR** — board #94, upstream issue #13: subagent-death visibility. New backward-compatible capability (a new `UserPromptSubmit` hook + two enriched fields on an existing journal record) — see scripts-quality.md §3's decisive test.

### Added
- **`inFlightAgents` records `status` + `outcome` at resolution**, not just a name. `PostToolUse` fires exactly once per `Agent`/`Task`/`Workflow` spawn call, AT resolution (success or failure) — `lib/journal-step.js`'s `deriveStatus`/`deriveOutcome` now read `tool_response` instead of discarding it: `status` is `'completed'` / `'failed'` / `'unknown'` (a small vocabulary match against `resp.status`, never assumed from absence — an unrecognized or missing status reads `'unknown'`, not `'completed'`, because the reported incident's own second subagent said `status: failed` while having actually finished); `outcome` is a best-effort, 300-char-capped snippet probed from `resp.error`/`summary`/`message`/`result`/`output`/`text` — the "7 of 11 checks done" line a revive-or-defer decision actually needs. Reaches every platform this room ships (Claude Code + Antigravity + the 5 config-only ports) — the capture lives in the ONE shared `extractSpawn`, not a per-platform fork.
- **New `UserPromptSubmit` hook** ([`bin/user-prompt-submit.js`](bin/user-prompt-submit.js), **Claude Code only**): surfaces an unsurfaced RESOLVED subagent (`status` completed/failed) on the sanctioned UserPromptSubmit context-injection channel (hooks-safety.md Phoenix #13) — the user's very next prompt in the SAME session, not a session restart. Marks each surfaced entry `surfaced: true` under the same lock `PostToolUse` uses (H1), so the same resolution never nudges twice. The nudge text always states the caveat: a reported `status` is self-reported and has been observed wrong.
- **`ResumeEngine.generateHandoffPrompt`** renders `status`/`outcome` per subagent in the "In-flight subagents" section, plus a caveat line (present only when there is a subagent to caveat about): verify liveness before deciding to re-dispatch or discard; resuming is cheap (issue #13's own incident: 2 tool calls) — try it before waiting on a stated reset time.

### Honest scope, unchanged
- This does **not** detect a subagent whose tool call has never resolved at all (a true mid-dispatch death, or the harness itself dying before the call could resolve) — Claude Code's `PostToolUse` only fires AT resolution, and this room does not track a PENDING/dispatch-time record (no `PreToolUse` wiring). That class is still invisible until the next `SessionStart`. Named as a follow-up, not built here — a `PreToolUse`-based pending-tracker was scoped out: the operator's own issue ranked per-subagent progress capture (shipped above) as "likely sufficient by itself," and a pending-tracker needs an unverified tool-call correlation key (`tool_use_id`-family), doubling the hook surface for a case outside the reported incident.
- Cross-agent reach for the nudge specifically: **Claude Code only, this release.** Antigravity's `PreInvocation` fires per model call, not per tool call, so it cannot detect "a spawn just resolved" the way Claude Code's `UserPromptSubmit` can without restructuring the existing once-per-session guard — a decoupled AG variant is a named, unbuilt follow-up.

### Tests
- 1 new hermetic test in `bin/post-tool-use.test.js` exercising 4 status/outcome scenarios (failed/completed/unknown vocabulary, outcome capping).
- 7 new hermetic cases in the new `bin/user-prompt-submit.test.js` (silent-when-nothing-to-show, nudge-once-then-silent, multi-entry nudge, garbage stdin, corrupt journal).
- 1 new direct-call case in `scripts/lib/engine.test.mjs` (status/outcome rendering + the conditional caveat line).
- `t.after()`-registered cleanup throughout the new/touched test files (scripts-quality.md §2, board #107's own shape).

## [2.2.0] - 2026-08-08

**MINOR** — namespace campaign (#69+#39, owner-designated 2026-08-08): per-project `coalhearth.json` now lives under an agent dir, never bare at the project root. New backward-compatible capability (the legacy shape is still read; nothing is removed) — see scripts-quality.md §3's decisive test.

### Added
- **Per-project config read order**, identical wording in every room of this series: (1) `<project>/.<the running agent's OWN dir>/coal/coalhearth.json`; (2) other known agent dirs, fixed order `.claude` → `.agents` → `.gemini` (first found wins); (3) LEGACY `<project>/.coalhearth.json` at the project root — still read normally, no breakage for an existing config. `lib/load-config.js` and `scripts/lib/config-load.mjs` both gained `projectConfigCandidates`/a rewritten `projectConfigPath` (mirrored, same as always). `findProjectRoot`'s root-marker detection widened alongside it (`.git` / the legacy dotfile / all three new per-agent-dir shapes) — additive only, verified with a real fixture that the walk can only stop nearer, never wider, than before.
- **Named divergence from the campaign's own default framing** (CoalWash's shipped exemplar, `f9aff3b`, collapses "own dir" onto `.claude` because it activates only through Claude Code): CoalHearth does NOT collapse it. Unlike CoalWash, `loadConfig()` is called from multiple platform-specific entry points sharing this one codebase — `bin/session-start.js` (Claude Code) plus `bin/ag-pre-invocation.js` / `bin/ag-post-tool-use.js` (Antigravity, Gemini CLI, and 4 file-copy platforms, dispatched by the same argv mode). Hardcoding `.claude` would be wrong whenever the running agent is Gemini CLI or Antigravity — exactly the multi-agent scenario the design doc names (a project holding both `.claude/` and `.agents/`, e.g. this series' own umbrella repo). `ownDir` is now a caller-supplied parameter on `loadConfig`/`loadMergedConfig`; the AG-dispatch entry points pass it from their own mode detection, `bin/session-start.js` keeps the correct `.claude`-first default unchanged.
- **Update-check stamp relocated** (the #39 machine-global half) to `~/.claude/coal/coalhearth/update-check` (was `~/.claude/.coalhearth-update-check`), kept inline in `bin/session-start.js`'s `updateDue()` per hooks-safety.md's hook-logic-stays-inline discipline (not extracted to a lib) — CoalWash's shipped `updateStampPath`/`oldUpdateStampPath`/`readUpdateStamp`/`writeUpdateStamp` shape is the copy source. Read-new-fallback-old; write-new-drop-old (no-old-version-leftover).
- The GLOBAL config path (`~/.claude/.coalhearth.json`) is unchanged — only the per-project address and the update-check stamp move this round, matching CoalWash's own scope for this same campaign.

### Fixed
- 20 new tests: 3 read-order precedence cases × 2 mirrored files, a root-marker-widening regression × 2, a clamp-unchanged regression × 2 (the consent-cascade clamp on `update.updateMode`/`recovery.autoInjectPrompt` is unchanged regardless of which candidate address supplied the project value — only the file's ADDRESS moved), plus a stamp-relocation test in `scripts/lib/hooks.test.mjs` and two existing self-update hermetic cases updated to the new stamp path.

## [2.1.2] - 2026-07-31

### Fixed
- **`parseConstraints` (`lib/state-snapshot.js`) silently dropped the ENTIRE Constraints/Working Rules section whenever the heading carried a punctuated suffix** — a parenthetical or a dash-note. The matching regex required the keyword to be the whole heading line (`\s*$` right after it); anything past that broke the anchor and the section matched nothing, so the resume snapshot's `activePlan.constraints` came back `[]` with no error. This is silent, not cosmetic: a heading like `## Working Rules (every session)` — TheColliery's own umbrella `AGENTS.md` uses exactly this shape — lost every rule bullet, and a resumed session had no way to tell "no constraints exist" from "constraints failed to parse." Any user whose `AGENTS.md`/project rules file uses a suffixed heading hit the same silent loss. This is a SECOND, always-present latent defect in the same regular expression, not a reintroduction of the beta.4 `\Z`-as-literal-Z regression (`lib/state-snapshot.js`'s own code comment) — `git log -S'Working Rules' -- lib/state-snapshot.js` returns exactly one commit, so the `\s*$` anchor was never removed and never came back; it simply went live the first time a heading gained a suffix. Widened to require, after the keyword, either end-of-line or a non-word/non-whitespace character (a lookahead, not a trailing `\b`) so a punctuated suffix — `"(every session)"`, `"— v2"` — is tolerated while a heading that only *mentions* the keyword ("## See Working Rules below") still correctly does not match.

  An earlier draft of this fix used a bare `\b` after the keyword, which under-covered: `text.match` is non-global, so a decoy heading that merely starts with the keyword and continues as an ordinary phrase ("## Constraints notes about foo") would win the first match and silently shadow a real "## Constraints" section further down — wrong content, no error, worse than the suffix bug it replaced. The lookahead closes that by requiring the character after the keyword (skipping whitespace) to be punctuation or end-of-line, not a second plain word.

  **Not fully general, and the residual is wider than "a suffix" implies — say so precisely rather than by example:** any heading of the shape *keyword + space + plain word*, with no punctuation separating them, still drops — `"## Constraints v2"`, `"## Constraints 2026"`, `"## Constraints and Guardrails"`, `"## Working Rules for contributors"` all silently return `[]`. A version tag or topic phrase written as a bare second word is, to this regex, indistinguishable from the decoy shape the lookahead exists to refuse. Two narrower residuals from before this fix are unchanged: a suffix with no separator at all (`"## Constraints_v2"`, `"## Working Rules2026"`) and a doubled space (`"## Working  Rules"`). None of these are regressions — the new accept-set is a strict superset of what the pre-fix `\s*$` anchor ever matched (verified across 28 heading shapes), so nothing that used to work now doesn't — and the failure is paid in the safe direction (an empty, visibly-suspicious `[]`, never wrong content), which is the point of narrowing the opener rather than ranking matches. One further residual, ASCII-only and left unfixed here: `\w` carries no `u` flag, so a non-ASCII second word passes where an ASCII one drops (`"## Working Rules ทุกเซสชัน"` matches, `"## Working Rules for agents"` does not) — a non-ASCII decoy could in principle still shadow a real section.

  Regression tests cover the suffixed-heading recovery case, the still-must-not-match mention case, a word-continuation heading, and a decoy-heading-before-the-real-section case.

## [2.1.1] - 2026-07-27

**PATCH** — the journal directory is no longer planted wherever a tool call's cwd happens to sit. Two commits on one branch: the root-anchor fix, then a station-3 review pass that found the anchor itself had a containment bug and one path it didn't yet cover.

### Security
- **The journal (`lib/contained-dir.js` `containedOutputDir`) no longer plants `.claude/coalhearth/` in whatever directory a hook's cwd happens to be.** The prior default (`root = process.cwd()`) treated ANY directory as a project — a tool call whose cwd sat in a project subdirectory (any `cd`, any subagent working deeper than the project root) got its own copy of the journal, right there. Live evidence: 26 such directories measured across one machine's working tree, 25 sharing a single session id, none at a real project root. The default now walks up from cwd to the nearest ancestor carrying a `.git` or the user's own `.coalhearth.json` (never past `$HOME`) and uses that as the anchor; finding neither by the time it reaches home, it returns `null` — no directory is created to stand in for a project that isn't there. A caller passing an explicit root (every existing test, and every legitimate advanced use) is unaffected. A `.git`-marked `$HOME` (dotfiles-as-a-repo) is a considered exception, not a miss: it anchors to home, which is already a Phoenix #10 sanctioned write root and one deterministic location rather than a proliferation of them.
- **The self-clean step that mops up a legacy phantom directory had its own containment bug: it could delete the journal directory it had just created.** Its "did drift happen" check compared a freshly-read `process.cwd()` against a value that had gone through `fs.realpathSync.native` — on any volume where a directory has more than one valid spelling (case-insensitive filesystems, an 8.3 short-name alias on Windows), those two disagree even when no drift occurred, so the mop-up fired on the ordinary case and unlinked the directory `containedOutputDir` had just created — measured, not theoretical: a mis-cased cwd left the hook writing no journal at all, and a legitimate pre-existing journal in that directory was deleted. Fixed by resolving `process.cwd()` once and reusing that single value on both sides of the comparison — a rule now stated in the code: both sides of a path equality must come from one resolution, never a fresh read compared against a realpath'd one.
- **The orphan sweep (`sweepOrphans`, the delete-capable cleanup a killed worker's leftovers route through) now anchors to the same project root as the journal write, not to raw `process.cwd()`.** The root-anchor fix above covered the write path but left the sweep on the old default in both the Claude Code and Antigravity hooks; after a cwd drift the two disagreed — the journal read from the correct project root while the sweep still looked in the subdirectory, so a killed worker's scratch files under the real project went uncollected. `sweepOrphans` now defaults to the same anchor-walk as the journal.
- **The journal directory now self-ignores: a local `.gitignore` (just `*`) is written inside `.claude/coalhearth/` so its contents never end up in your project's version control, even if your own `.gitignore` doesn't cover `.claude/`.** Ported from CoalWash's `ensureSelfIgnore` (its per-project write path only — CoalWash's own global-scope call, which writes directly into the shared `~/.claude`, was deliberately NOT ported). Self-ignore fires **only** for the default owned directory: a project-configured `journal.outputDirectory` never gets one, even a benign custom path, because that directory is not one CoalHearth exclusively owns. That scoping is an allowlist of one physically-resolved location, not a list of paths to avoid — a first cut here used a two-value lexical denylist and was reachable through a junction/symlink (a config value aliasing back to the project root would have planted a blanket `*` at the actual project root); fixed before release by comparing the same physically-resolved values the containment check already trusts.
- **Two config keys that gate an outward action can now only be QUIETENED by a project config, never escalated:** `update.updateMode` (the periodic self-update nudge) and `recovery.autoInjectPrompt` (the entire recovery-block injection — a multi-hundred-token spend plus an agent directive). A project `.coalhearth.json` arrives with whatever repo you clone and is untrusted; previously it could silently re-enable either one even after your global config turned it off. A user who has never written a global config is now treated as standing on the schema's own declared default (`ask` / `true`) when the clamp computes which side is quieter, rather than skipping the clamp entirely. `recovery.stashUnsavedChanges` (one advisory text line, no spend) stays plain project-wins, correctly out of scope. **Honest scope today: the self-update hook (`bin/session-start.js`) only branches on `updateMode === 'off'` — `ask`/`auto`/`remind` are byte-identical downstream — so this closes a conformance gap, not a currently-live escalation; it becomes a live protection the moment that hook starts distinguishing the three.**

### Changed
- Config merge semantics: `.coalhearth.json` is documented as "project wins" throughout, and still is for every key **except** the two named above.

### Fixed
- **6 remaining `fs.realpathSync` containment/prune calls (`lib/contained-dir.js`, `lib/handoff-journal.js`, `lib/resume-engine.js`) upgraded to `.realpathSync.native`**, conforming to `node/runtime.md` §4 (the plain variant does not expand a Windows 8.3 short name). Verified, not assumed, to be non-exploitable as shipped: every affected compare had BOTH sides on the plain variant, so a spelling mismatch there always over-refused (skip) rather than over-permitted. The upgrade also removes a `\\?\`-device-path degradation that could silently disable the orphan sweep.
- Doc comments left stale by the root-anchor change corrected: the `HandoffJournal`/`ResumeEngine` constructor `@param` notes no longer claim a `process.cwd()` default, and `journal-step.js`'s `cwd` parameter is now labelled as the state-snapshot read base, not the journal root.
- The legacy-phantom mop-up (`selfCleanLegacyPhantom`) now also removes the `.gitignore` self-ignore leaves behind, alongside the `session_handoff*` files it already cleaned — without it, a stray `.gitignore` from a past run left the directory permanently non-empty and the mop-up silently gave up every time.

## [2.1.0] - 2026-07-24

**MINOR** — two batches: transcript-GC recovery honesty (2026-07-22) and an Antigravity contract re-derivation (2026-07-23), plus close-out wording fixes left over from the v2.0.0 budget-guardrail removal.

### Added
- **Transcript-GC recovery honesty.** The journal now records the session's Claude Code transcript path (`bin/post-tool-use.js` / `bin/ag-post-tool-use.js` → `lib/journal-step.js` → `lib/state-snapshot.js`, set-or-omit exactly like `sessionId`), and `ResumeEngine.generateHandoffPrompt` (`lib/resume-engine.js`) `fs.statSync`s it on resume: a transcript CC has since garbage-collected (retention is version-dependent, not the guaranteed 30 days its docs imply — field-confirmed 2026-07-22, a ~4-day-old session was already gone) now flags "`claude --resume` is dead for this session" and, if CoalWash is installed, routes deeper recovery to its read-only `estate-search`/`estate-restore` (the CH×CW seam) — degrade-safe when CoalWash is absent, ENOENT-only so a stat glitch never false-cries GC'd. The preventive counterpart (archive the transcript into CoalWash's estate before CC's startup GC) was evaluated and **cut as over-engineering** (board 2026-07-22): CH recovers work-state from its own journal, and a lost transcript is re-derivable conversation history, not load-bearing work-state. +2 hermetic tests (`lib/state-snapshot.test.js`, `scripts/lib/engine.test.mjs`).

### Fixed
- **Antigravity adapters re-derived against the current PreInvocation/PostToolUse contract** (`bin/ag-pre-invocation.js`, `bin/ag-post-tool-use.js`; re-derived 2026-07-23 from the installed engine's own docs). Workspace resolution now reads `workspacePaths[0]` (the current spec's field) before the `cwd`/`Cwd` fallback; the once-per-session key and journal-owner stamp read `conversationId` before `session_id`/`sessionId`. Emit moves to the current output contract, `{"injectSteps":[{"ephemeralMessage":...}]}` — the pilot-era `{"additionalContext":...}` key is a **dead letter** in the shipped engine (0 hits) and is no longer emitted (no dual-emit: an unrecognized field can drop the whole protojson payload). `ephemeralMessage` (a transient system message) is the right step type for a recovery block. The shared assertion helper + session fixture in `bin/ag-hooks.test.js` now check the current shape; +2 new regression tests pin the full current-spec payload (`workspacePaths[]`/`conversationId`, no `cwd`/`session_id`) end to end → 133 total. Tier stays **wired** (hermetically tested against the spec; no live AG session has run either shape).
- **`plugin.json` (×2) + `marketplace.json` description/keywords still said "budget-guardrail"** — the guardrail was removed at v2.0.0. Wording corrected to "handover journal"; the `budget-guardrail` keyword replaced with `handoff-journal`.

### Changed
- README: the retention line drops the stale "early low-headroom nudge" mention (that nudge died with the budget guardrail at v2.0.0) and states the version-dependent-retention baseline plainly; the combined platform badge splits into one badge per platform (Gemini CLI / Copilot CLI / Devin CLI / Kiro / Augment); the AG "known limits" line now names `injectSteps`/`ephemeralMessage` instead of `additionalContext`.
- SECURITY.md's Antigravity emit-shape line, `platform-configs/hooks.json`, `platform-configs/hooks/README.md`, and `gemini-settings-hooks.json`'s comments all updated to reflect the `injectSteps` contract (Gemini's own nested `hookSpecificOutput.additionalContext` shape is untouched — that key belongs to Gemini's SessionStart, not AG's PreInvocation, and is still current).

## [2.0.2] - 2026-07-17

**PATCH** — CI-green fix-forward for v2.0.1 (macOS). Test-only; no shipped-code change.

### Fixed
- **The `sandbox()` test helper now realpath's its tmpdir dirs — fixes ROOT2/H3 on macOS.** On macOS `os.tmpdir()` is `/var` → `/private/var` (a symlink); a spawned hook's `process.cwd()` returns the resolved `/private/var` form, so the test's lexical `/var/...` file paths and the hook's physical cwd disagreed in `path.relative` (`mergeModifiedFiles`) → the journal stored absolute paths while ROOT2/H3 asserted relative. `sandbox()` now `fs.realpathSync`-resolves `home`/`cwd` at creation (no-op off macOS), matching the other six sandbox helpers in the repo (one-flock). The production hot-path stays lexical (realpath there breaks on not-yet-written files, per the series rule). Together with v2.0.1's read-only-fs fix, CI is green on all platforms.

## [2.0.1] - 2026-07-17

**PATCH** — CI-green fix-forward for v2.0.0. Test-only; no shipped-code change.

### Fixed
- **The read-only-journal regression test now simulates a true read-only fs on every platform.** v2.0.0 routed `markResumed` through the atomic writer (per-pid temp + rename); the test chmod-ed only the journal FILE `0o444`, which on POSIX `rename(2)` replaces needing only DIRECTORY write — so the temp renamed over the read-only file, the write succeeded, the "may repeat" honesty note never fired. The test was green on Windows (MoveFileEx refuses a read-only destination) but red on macOS/Linux. The test now also chmods the containing DIR `0o555` (fails the atomic temp-create on POSIX) and restores perms in `finally` — the honesty path is exercised on every platform, no skip. The v2.0.0 atomic `markResumed` is unchanged and correct: it legitimately succeeds when only the file, not the dir, is read-only.

## [2.0.0] - 2026-07-17

> **BREAKING (MAJOR): the `budgets` config group is removed.** A `.coalhearth.json` still carrying a `budgets` block is now ignored at runtime and flagged as an unknown group (non-crashing). Two batches from a blind adversarial crash-test (nasa-L3 audit follow-up): the dead budget guardrail retired, and five journal data-loss holes root-fixed.

### Removed
- **The advisory budget guardrail — removed rather than faked.** `BudgetTracker`, the `budgets.maxTokens` / `budgets.warningTokenPercentage` config group, the PostToolUse "prefer inline" nudge, and the documented-but-never-written `limit_reached` status are all gone. It never fired under any realistic config: the hook built a FRESH `BudgetTracker` per PostToolUse and fed it a SINGLE payload, so nothing accumulated across a session — `shouldBlockSpawning` needed one **> 6.8 MB** tool payload to trip at the 2 M default (structurally unreachable, reproduced), and `limit_reached` had no writer at all. Same structural flaw as the beta.6 `maxTurns`/`warningTurnThreshold` tombstone; the token half now matches. A gauge that only sees the hook's payload char-slice cannot be a budget safety device (per-turn token use is unknowable from it), and a config knob that does nothing is a false promise. **The recovery core (journal + warm-resume) is untouched.** A `.coalhearth.json` still carrying a `budgets` block is now ignored at runtime and flagged as an unknown group by `configure`/`verify`.

### Fixed
- **Concurrency — N concurrent PostToolUse hooks no longer lose each other's journal.** The load→merge→save is serialized under a per-workspace `O_EXCL` lock (`lib/handoff-journal.js` `updateUnderLock`: stale-break + bounded wait → best-effort lock-free fallback; a non-spinning `Atomics.wait` keeps the ≤100 ms Phoenix budget). Lossless to 30 simultaneous writers (a 30-way race dropped all 30 before).
- **A transient-corrupt journal is quarantined, not overwritten.** `recordStep` moves an unparseable `session_handoff.json` to `session_handoff.corrupt.json` (bytes preserved) before starting fresh — it used to silently overwrite it, losing the bytes and the accumulated state.
- **A second session in the same workspace no longer discards the first's journal.** The journal now carries the hook payload's `session_id`, and `recordStep` keys "same session" on it — so a second session booting (which flips the shared journal to `resumed`) no longer makes the first session's next step rebuild from empty. Also completes CoalWash's estate `sessionId` guard.
- **A wrong-typed journal field no longer eats the recovery block.** `generateHandoffPrompt` array-coerces every field before mapping, and mark-resumed moved to AFTER a successful prompt build — a corrupt/foreign shape can no longer throw (fail-silent) and leave the journal `resumed` with no block shown (permanently unrecoverable).
- **A file blocking `.claude/coalhearth` now signals** on SessionStart's sanctioned channel instead of leaving warm-resume silently off while the user believes they're protected.

### Changed
- **All journal writes are atomic (per-pid temp + rename)** — `save()`, mark-resumed, and the corrupt-quarantine share one atomic writer, so a crash mid-write can't leave a torn journal.

## [1.4.0] - 2026-07-16

**MINOR** — CoalHearth ports to the config-only hook platforms: **Gemini CLI, GitHub Copilot CLI, Devin CLI, Kiro, and Augment Code** — five wiring templates over the SAME two adapter entry points (no new hook files). Every one ships a native session-start-class event, so none needs Antigravity's once-per-session marker workaround. Tier for all five: **wired** — built + hermetically tested against each platform's primary docs (2026-07-15 fetch), NOT validated: no live session on any of them has run the wiring yet; a real run per platform flips it.

### Added
- **Platform-mode dispatch** in the two non-Claude-Code entry points (the CoalMine v3.11 argv pattern: named modes exact-matched BEFORE the generic-truthy Antigravity branch). [`bin/ag-pre-invocation.js`](bin/ag-pre-invocation.js) gains `SessionStart` (Gemini CLI: genuine per-session event — no marker, no session-key requirement; emits Gemini's NESTED `{"hookSpecificOutput":{"additionalContext"}}`, the only inject shape its SessionStart accepts — the flat AG shape is silently dropped there) and `FileCopy` (Copilot CLI / Devin CLI / Kiro / Augment: native session-start events — no marker; emits the plain Claude-Code stdout block their CC-shaped protocols model). [`bin/ag-post-tool-use.js`](bin/ag-post-tool-use.js) gains `AfterTool` (Gemini) and `FileCopy`. No argv — or the shipped `PreInvocation`/`PostToolUse` — keeps the Antigravity behavior unchanged (the pre-existing AG test suite passes untouched as the regression proof).
- **[`platform-configs/hooks/`](platform-configs/hooks/)** — the five wiring templates + a README (wiring table, verified-vs-best-guess notes per platform): `gemini-settings-hooks.json` (merge into `.gemini/settings.json`; audience caveat: Gemini CLI individual tiers were cut off 2026-06-18 — business Standard/Enterprise only) · `copilot-cli-hooks.json` (`.github/hooks/coalhearth.json` repo or `~/.copilot/hooks/coalhearth.json` user; camelCase events, bash+powershell command pairs) · `devin-cli-hooks.json` (`.devin/hooks.v1.json`; PascalCase, an explicit CC-schema clone) · `kiro-agent-hooks.json` (merge snippet into `.kiro/agents/<name>.json`; `agentSpawn` is the session-start-class event) · `augment-settings-hooks.json` (merge snippet into `.augment/settings.json`; its SessionStart stdout inject is the one doc-verified file-copy channel). The Antigravity template deliberately stays at its existing `platform-configs/hooks.json` path — the installed tooling reads it in place; a move would break it (named divergence).
- **Journal normalizer** learns Gemini CLI's two file tools (`write_file`, `replace`) and the camelCase `toolInput`/`toolResponse` payload probe (the Copilot-CLI shape) — degrade-safe as before: an unmapped tool is a no-op contribution, never a wrong write.
- **7 hermetic platform-mode tests** ([`bin/ag-hooks.test.js`](bin/ag-hooks.test.js), spawning the real hook files sandboxed: nested-emit shape, keyless named-mode resume, plain-stdout parity, Gemini nudge suppression, camelCase probe) → 124 total.
- **Not wired, by design:** **Junie** (`SessionStart` is its ONLY hook event — no per-tool event means no journal, so resume would have nothing to read) and **Devin Desktop "Cascade Hooks"** (its snake_case vocabulary — `pre/post_write_code`, `post_cascade_response` — carries no session-start-class event, so there is no resume anchor; a separate surface one adapter can never share with Devin CLI). One line each in the README compat matrix.

### Changed
- **Named divergence — the advisory budget nudge is SUPPRESSED on Gemini:** the only Gemini inject channel verified against the primary docs is SessionStart's nested `hookSpecificOutput` field; `AfterTool` documents none, and the nudge is secondary-advisory — Phoenix #13 zero-noise beats a best-guess emit Gemini's parser might surface as garbage. The journal itself (the core value) records every step there regardless.
- README: compat matrix (validated / wired / not-supported per platform, with the event pair and wiring file per row) replaces the old two-platform install story; SECURITY.md's hook-surface note now names the per-platform emit shapes.

## [1.3.2] - 2026-07-15

**PATCH** — security hardening follow-up to v1.3.1.

### Security
- **Marker subdir hardened against a pre-planted symlink** (`bin/ag-pre-invocation.js`): an `lstatSync` no-follow check rejects a symlink at the marker subdir (which `mkdirSync(recursive)` would otherwise follow, bypassing the `0o700` mode), then routes to the existing recovery path — the resume block still emits with the honest "may repeat" note (named divergence kept). One-flock with CoalMine v3.11.1 / CoalFace v0.3.2. Completes the CodeQL `js/insecure-temporary-file` mitigation. Tests 20/20.

## [1.3.1] - 2026-07-15

**PATCH** — closes a CodeQL HIGH (`js/insecure-temporary-file`) on the Antigravity resume shim's once-per-session marker; a hermetic-test sandbox leak fix rides along.

### Security
- **AG once-per-session marker hardened against a TOCTOU race** (`bin/ag-pre-invocation.js`): replaced the old check-then-write (`existsSync` then `writeFileSync`) with an atomic create-exclusive latch — `fs.writeFileSync(marker, '', { flag: 'wx' })` inside a private `0o700` `os.tmpdir()/coalhearth/` subdir. The `wx` flag makes the create itself fail `EEXIST` if the marker path already exists in ANY form (a prior turn's marker, or a planted file/symlink), closing CodeQL `js/insecure-temporary-file` (HIGH) and refusing a symlink target in the same syscall. Named divergence kept: a non-`EEXIST` create failure (e.g. a read-only temp dir) still emits the recovery block, now carrying an honest "may repeat" note — a recovery payload is worth repeating, unlike an advisory directive.

### Fixed
- **Hermetic-test sandbox leak**: two sandbox directories leaked per run in `bin/ag-hooks.test.js` — the inline `mk()` results are now bound to a variable and cleaned up in a `finally` block (`bin/ag-hooks.test.js`, 19/19).

## [1.3.0] - 2026-07-14

**MINOR** — CoalHearth runs on Antigravity. AG 2.0 shipped a real hook engine (`hooks.json`; empirical pilot 2026-07-12, corroborated against the official docs 2026-07-13), retiring the "Claude Code only — no other agent platform runs hooks" premise. The port is built + hermetically tested against that verified spec; live AG validation is still pending (tier: **wired**, not validated — delivery of the injected context into the agent is emitted per spec, unproven end-to-end; one real AG session run flips it).

### Added
- **Antigravity adapters.** [`bin/ag-pre-invocation.js`](bin/ag-pre-invocation.js) — warm-resume rides the FIRST `PreInvocation` of a session (AG never fires `SessionStart`); a per-session tmp marker keeps it once-per-session (PreInvocation fires per MODEL call), written BEFORE the emit per the v1.2.1 write-ordering lesson, with an honest "may repeat" note on write-fail. [`bin/ag-post-tool-use.js`](bin/ag-post-tool-use.js) — the journal step per tool call, with a defensive payload normalize (AG core fields are snake_case, camelCase accepted; an unmapped tool name is a no-op, never a wrong write). Emit = one `{"additionalContext"}` JSON line, AG's sanctioned injection channel.
- **`platform-configs/hooks.json`** — the AG wiring template (named-group wrapper, external-script commands; copy to `<workspace>/.agents/hooks.json` or `~/.gemini/config/hooks.json`, replace `__COALHEARTH_DIR__`).
- **`lib/journal-step.js`** — the journal core both platforms share; `bin/post-tool-use.js` (Claude Code) is now a thin adapter over it, behavior identical.
- **16 hermetic AG-hook tests** (`bin/ag-hooks.test.js`, spawning the real hook files sandboxed) → 113 total.
- Deliberately NOT ported: the self-update nudge — its payload (`claude plugin update coalhearth@coalhearth`) is Claude-Code-plugin-specific; AG installs by file-copy, so that instruction would be wrong there.

### Fixed
- **Cross-session journal contamination on the new AG path** (rot-canary HIGH, 2026-07-13 — caught and fixed pre-release): `lib/journal-step.js` treats a prior `in_progress` journal as the CURRENT session's accumulator, so a dead session left unmarked would leak its `modifiedFiles`/`inFlightAgents` into the next session's first save, growing unbounded across crash chains. The AG resume shim now marks the journal `resumed` BEFORE emitting (the Claude Code path already did), restoring the status-proxy invariant; regression test included. Tradeoff accepted, same as Claude Code's: a session that dies before its first tool call won't re-offer that recovery.

## [1.2.1] - 2026-07-09

**PATCH** — two LOW fixes from the CoalBoard nasa full-mirror audit (2026-07-09, finding L6). No new capability.

### Fixed
- **CHANGELOG double-MINOR**: the v1.2.0 release commit renamed the existing `## [1.1.0]` heading in place instead of inserting a new heading above it, so this file stacked two unrelated MINOR change-sets (the 1.1.0 `/coalhearth:stats` + self-update conform, and the 1.2.0 Workflow-tracking work) under one `## [1.2.0]` heading with two `**MINOR**` labels. Both versions were already tagged correctly (`v1.1.0` @ 2026-07-08, `v1.2.0` @ 2026-07-09) — only this file's bookkeeping was wrong. Split back into their own headings below; no version was renumbered, no tag touched.
- **Read-only-fs resume re-inject** (`bin/session-start.js`): the mark-resumed write ran *after* the recovery block was already printed, and any failure (e.g. a read-only journal directory) was swallowed silently — so a filesystem that can never persist "resumed" re-injected the identical recovery block on every subsequent boot, forever, with no indication why. The mark-resumed write now runs first; on failure the recovery block itself gains a one-line honest note ("could not mark this session resumed … this recovery block may repeat next session"). Still Phoenix-13 fail-silent (exit 0, no new writes, no retry outside the sandbox root) — a genuinely read-only fs cannot be fixed by more code, so the fix is honesty, not persistence. Hermetic regression test: a read-only journal file still exits 0 and now says "may repeat".

## [1.2.0] - 2026-07-09

**MINOR** — the in-flight tracker learns the third spawn shape. Field-driven: a 52-agent `Workflow` run hit a session limit (8 workers dead) and the outer session had ZERO record the run existed — `Workflow` was not in the spawn-tool set, so the recovery block could not point the next session at the run's own `journal.jsonl`.

### Added
- **`Workflow` runs are journaled into `inFlightAgents`** (`bin/post-tool-use.js`): the spawn-tool set gains `Workflow`; the record uses the workflow's `name`/`scriptPath` as its description, tags `subagentType: 'workflow'`, and probes `transcriptDir`/`scriptPath` as the residue path (the run's own `journal.jsonl` lives there — CoalHearth records that the run EXISTED and where its journal is; the per-agent truth stays in that journal, honest-scope unchanged). Hermetic test extended (a Workflow spawn accumulates with name/tag/residue asserted).

## [1.1.0] - 2026-07-08

**MINOR** — the measurement standard-system lands.

### Added
- **`/coalhearth:stats`** (`commands/stats.md`) — the standardized measurement command (series standard-system #5): the current session's journal state (last update, modified files, in-flight subagents), resume events (did this session warm-resume, and did the snapshot match reality), and the advisory budget estimate when surfaced (labeled approximate). Read-only; honest empty state.

### Changed
- **Self-update wording aligned to the series gold phrasing** (one-flock conform): the SessionStart nudge and `commands/update.md` now say *web-check the latest tag vs the installed `plugin.json` version … if git/network is unavailable, say so and suggest updating manually later (never assume)* — the `git ls-remote` hard-coupling is gone (git remains a usable means, not an assumed one).
- Relicensed from MIT to Apache-2.0. `LICENSE` is now the Apache License 2.0 (verbatim); a new `NOTICE` carries the attribution; the `plugin.json` `license` field is `Apache-2.0`. No code or behavior change.

## [1.0.0] - 2026-07-02

**First stable release.** CoalHearth graduates from beta. The recovery core (atomic per-step journal + warm-resume recovery block, two Phoenix-13 hooks) proved itself on a **live interrupted session** this cycle — not just the hermetic fake-cases — and the beta→1.0 graduation gate, **Incident E sub-flight tracking** (beta.10), closed the one honest gap the fan-out case exposed. Same code as `0.1.0-beta.10`; this promotes it to stable. Platform: Claude Code only (it *is* two hooks; no other agent platform runs them — stated in the install docs). The full hardening trail — macOS-CI symlink iteration, journal-dir containment, spawn-free snapshot (Phoenix #5), the `\Z`-anchor and realpath fixes — is in the beta entries below.

## [0.1.0-beta.10] — 2026-07-02

**The beta→1.0 graduation-gate item — sub-flight tracking (Incident E) — plus two board LOW fixes.**

### Added
- **Sub-flight tracking: the PostToolUse hook now journals every fanned-out subagent spawn (Incident E, MEMORY.md Field Evidence).** When a board/swarm's workers die on a session limit or user-stop, their in-flight work is lost AND main had no record of what was running — proven live twice (Incidents A + E). The hook already parses each tool-call payload; on an `Agent` (or legacy `Task`) spawn it now records `{description, subagentType?, outputPath?, spawnedAt}` into a new `inFlightAgents` journal array, accumulated across hook runs like `modifiedFiles`. The recovery block gains an **"In-flight subagents at interruption (verify/re-spawn as needed)"** section listing each, so a resumed session knows which subs were running and where their residue lives — turning what main did BY HAND this session into data. **Honest scope (stated in code + PRIVACY):** this does NOT recover a dead sub's *work* (that would need the sub itself to journal, which the parent can't force) — it RECORDS that the sub existed + where residue may live, so main/human can reconstruct or re-spawn. `description`/`subagent_type` come from the documented Agent-tool arg schema; the residue path is a best-effort probe of `tool_response` (its exact shape is undocumented/version-dependent, so a missing path is normal).

### Fixed
- **LOW — `lib/contained-dir.js` created the output dir BEFORE the physical containment check**, so a lexically-inside path that symlink-escapes root leaked an incidental empty dir OUTSIDE root before the function correctly returned null (fail-closed on the return, but the outside dir already existed). The physical check now runs BEFORE `mkdirSync`: the candidate's nearest existing ancestor is realpath-resolved (following any symlink in the existing prefix) and re-joined with the not-yet-created tail, contained under the realpath'd root; only a contained candidate is created. A `root/.claude`-junctioned-to-victim + `outputDirectory:".claude/coalhearth"` now creates nothing outside root. Happy path (a legit in-workspace dir) intact.
- **LOW — `PRIVACY.md` doc-stale**: the journal's modified-file names were described as read "from `task.md` / `git status`", but beta.6 made the hook spawn-free (no `git`). Now matches README/SECURITY: the names come from the `Write`/`Edit`/etc. tool-call payloads the hook observes.

## [0.1.0-beta.9] — 2026-07-02

### Fixed
- **Completes the beta.8 macOS test-sandbox fix — a third hermetic sandbox needed the same realpath.** beta.8 realpath-resolved the `hooks.test.mjs` and `state-snapshot.test.js` tmpdir sandboxes, but the `bin/post-tool-use.test.js` `mk()` helper (`coalhearth-ptu-`) was still raw, so its "modifiedFiles accumulates from Write/Edit payloads across hook runs" case stored the file absolute (`/var/folders/.../src/a.js`) instead of relative (`src/a.js`) on `macos-latest` — the one remaining CI failure. Now realpath'd like the other two; no-op off macOS.

## [0.1.0-beta.8] — 2026-07-02

### Fixed
- **The macOS `modifiedFiles` CI failure is a test-sandbox artifact, not a production bug — corrects beta.7's approach.** beta.7 added a hot-path `realpath` to `mergeModifiedFiles`, which was itself CI-red: `realpath` needs the target on disk, but a not-yet-written file left the root resolved (`/private/var`) and the file lexical (`/var`) — a NEW asymmetry that broke two unit tests too (fail 2 → 3 on macOS). Root cause: `os.tmpdir()` on macOS is `/var` symlinked to `/private/var`, so a spawned hook's `process.cwd()` resolves to `/private/var` while the test's payload path stays `/var` — a hermetic-isolation quirk, not something a real (non-symlinked) workspace hits. Reverted the hot-path realpath (production code is lexical again; a symlinked-workspace user at worst gets an absolute path in the advisory journal — cosmetic) and instead **realpath the tmpdir sandboxes in the hermetic tests** (`hooks.test.mjs` `sandbox()`, `state-snapshot.test.js` `tmpDir()`) so the paths asserted against match the physical form the hook sees. Same "realpath the sandbox in tests" lesson as the beta.5 stop-at-home CI catch.

## [0.1.0-beta.7] — 2026-07-02

### Fixed
- **`mergeModifiedFiles` (state-snapshot) attempted to realpath-resolve BOTH the workspace root and the touched file before relativizing** (superseded by beta.8 — this hot-path realpath was CI-red on the file-not-yet-on-disk asymmetry; the fix belongs in the test sandbox, not production). On macOS `process.cwd()` returns the physical `/private/var/...` path while a tool payload's `file_path` is often the raw `/var/...` symlink, so the lexical `path.relative` spuriously started with `..` and stored the file as an absolute path instead of the clean relative one — beta.6's payload-derived `modifiedFiles` test failed on `macos-latest` (both Node lanes) for exactly this. realpath falls back through the file's existing parent dir (a half-applied edit may not be on disk yet), then the lexical path; never throws (Phoenix #4). Same realpath-both-sides class as the beta.5 stop-at-home fix — caught by the first CI run on macOS.

## [0.1.0-beta.6] — 2026-07-02

**Three MED fixes from the round-2 CoalBoard audit (both boards)** — the PostToolUse hook is now truly spawn-free (Phoenix #5), the dead turn-budget path is gone, and the journal directory can no longer be aimed outside the workspace by an untrusted config.

### Fixed
- **MED — Phoenix #5 violation: the PostToolUse hook spawned `git status` on EVERY tool call** (`lib/state-snapshot.js`). "Never spawn child processes" is absolute for Phoenix-13 hooks; the spawn also cost per-call latency on big repos and parsed `--porcelain` without `-z`. Removed entirely — `modifiedFiles` now **accumulates from the file paths the hook itself observes** in `Write`/`Edit`/`MultiEdit`/`NotebookEdit` tool payloads (prior journal list + the current call's file, deduped, relativized under the workspace), which is a *more* accurate "what changed this session" than `git status` (that also lists pre-session dirt) and needs no child process at all. `HandoffJournal` gained a fail-silent `load()` for the accumulation read-back. Both hooks are now spawn-free; README/SECURITY updated to say so without the old `git status` carve-out.
- **MED — the turn-budget path was structurally dead** (`lib/budget-tracker.js`). The hook constructs a fresh `BudgetTracker` each PostToolUse (Phoenix #6, stateless — nothing persists a turn count), so `currentTurns` never exceeded 1 and the turn nudge could not fire unless `maxTurns <= warningTurnThreshold + 1`. YAGNI-removed: the tracker is **token-only** (the token branch CAN fire, on a large single payload); `maxTurns` + `warningTurnThreshold` are removed from `scripts/lib/config-schema.mjs` (tombstoned — do not re-add without a persistence design), `config/schema.json`, the factory config, and the README table.
- **MED — `journal.outputDirectory` escaped the workspace (REPRODUCED)** (`lib/handoff-journal.js`, `lib/resume-engine.js`, new `lib/contained-dir.js`). The constructors anchored to the raw config value, so an untrusted project `.coalhearth.json` `{"journal":{"outputDirectory":"../../victim"}}` made `save()` WRITE and the ENOSPC prune DELETE in an arbitrary directory outside the workspace — the beta.4 prune containment only contained *within* that attacker-supplied dir. The output dir is now **realpath-contained under the workspace root at construction** (shared `containedOutputDir`, realpath BOTH sides, fail-closed on unresolvable): an escaping path clamps to the default owned dir; if even the default cannot be contained, the journal/resume no-op. Covers every write path through it — the journal save, the ENOSPC prune, the corrupt-quarantine, and the mark-resumed write. Regression tests: an escaping `outputDirectory` writes nothing and prunes nothing outside; both classes clamp.

Gate: build + verify + 91/91 tests PASS (84 + 7 new regression tests; the case-9 hermetic hook test converted from git-derived to payload-derived).

## [0.1.0-beta.5] — 2026-07-02

**The stop-at-home config walk is now symlink-correct (realpath both sides)** — the series one-flock sweep; same class as CoalFace v0.1.0-beta.2, which proved the bug live on macOS CI.

### Fixed
- **`findProjectRoot` compared lexical paths, so the stop-at-home guard never fired under a symlinked home** (`lib/load-config.js`, `scripts/lib/config-load.mjs`). On macOS, `process.cwd()` returns the physical `/private/var/...` path while `os.homedir()` returns the raw `/var/...` symlink — the lexical `dir === homeAbs` NEVER matched, the walk escaped above home, and a `.coalhearth.json` above home could be read as project config. Both sides now resolve through `realpathSync` (fail-open to a lexical resolve when the path has no realpath) before comparing — the same realpath-and-contain discipline `sweepOrphans` (beta.3) and `_pruneOldLogs` (beta.4) already use, now applied to the config walk. Stop-at-home is unweakened; the walk stays lexical after the physical anchor. Test sandbox dirs are now realpath'd at creation so the suite asserts physical paths on every OS (CoalHearth's tests previously passed on macOS only by assertion luck — they never routed through `process.cwd()`).

Gate: build + verify + 84/84 tests PASS.

## [0.1.0-beta.4] — 2026-07-02

**Two HIGH fixes + a hot-path MED + config de-rot** — surfaced by two independent CoalBoard nasa audits (fable/nasa + haiku/nasa mirrors) running the code, not asserting. No change to the recovery core's happy path.

### Fixed
- **HIGH — `\Z` silently dropped constraints on resume** (`lib/state-snapshot.js`). `parseConstraints` used `(?=^##\s|\Z)`; JS regex has no `\Z` anchor — it matched a literal "Z". When `## Constraints` / `## Working Rules` was the LAST section of `AGENTS.md` (the common layout) with no literal "Z" after it, the lazy body found no stop point and the whole match failed → constraints silently `[]`, so the resumed agent lost its standing rules. Replaced with `(?![\s\S])` (true end-of-input; flag-independent). Regression test: an `AGENTS.md` that ENDS on the Constraints list.
- **HIGH — `_pruneOldLogs` could blind-delete an untrusted-config-aimed dir** (`lib/handoff-journal.js`). The ENOSPC prune did `readdirSync` + `unlinkSync` on every entry except the journal — a blind delete-all with no path containment, and `outputDirectory` is merged from the untrusted project `.coalhearth.json`, so a poisoned `{"journal":{"outputDirectory":"../secrets"}}` + a disk-full save could delete every file in an attacker-chosen directory (and it nuked the `*.corrupt.json` forensic quarantine even in-bounds). Now an **allow-list** (`error.log`, `*.tmp` only) with the same **realpath-and-contain** discipline `resume-engine.js` `sweepOrphans` uses (physical realpath of root + every candidate, fail-closed on unresolvable). The journal AND the corrupt-quarantine are kept. Regression tests: the quarantine + unrecognized files survive; a dir outside the owned journal dir is never touched.
- **MED — `atomicityRetries` unclamped × synchronous busy-wait → PostToolUse stall** (`lib/handoff-journal.js`, `config/schema.json`). `save()` runs on the PostToolUse hot-path and its retry backoff is a synchronous spin, so a hostile `atomicityRetries: 50` spun the hook ~25.5s per tool call. Now clamped to **[1, 5]** at load (worst-case backoff ≈ 200ms) and bounded in the JSON schema (`maximum: 5`). Regression test: a huge configured retry count returns in < 1s.

### Changed
- **`recovery.autoInjectPrompt` + `recovery.stashUnsavedChanges` are now wired** (were inert config keys — audit L7). `autoInjectPrompt:false` suppresses the recovery-block injection (still detects + sweeps + marks resumed); `stashUnsavedChanges:false` drops the "consider `git stash`" advisory line from the recovery block (the hook still never stashes for you — Phoenix #5).

### Removed
- **`journal.historyLimit`** — assigned but never read (no journal-history rotation exists; the prune is need-driven, not count-driven). Dropped from the schema, factory config, and README (audit L8).

Gate: build + verify + 84/84 tests PASS (77 + 7 new regression tests).

## [0.1.0-beta.3] — 2026-07-02

**Security fix — the orphan sweep's containment is now PHYSICAL (realpath), not lexical.** Caught by the new CI's very first run (all 6 matrix cells red): `sweepOrphans`'s `contained()` used `path.resolve` + `path.relative` — lexical resolution that never dereferences symlinks — so a scratch dir **symlinked outside the workspace passed the guard** and the sweep could delete through the symlink into foreign territory.

### Fixed
- **`ResumeEngine.sweepOrphans` realpath-and-contain** — both the workspace root and every sweep candidate are `fs.realpathSync`-resolved before the containment check (root too, or macOS's `/private`-symlinked tmpdir would no-op legit sweeps); an unresolvable candidate (absent/broken link) is never touched (fail-closed). Fail-silent per Phoenix-13.
- **The symlink-escape test now actually runs everywhere** — the previous test created the symlink with type `'dir'` (EPERM on unprivileged Windows) and skipped via a bare `return` = a silent vacuous pass that hid the bug on the dev box; it now uses `'junction'` (unprivileged on Windows, ignored on POSIX) and skips **visibly** via `t.skip(...)` where a filesystem truly cannot link. Also removes the vestigial always-true `if (linked)` conditional CodeQL flagged.

Gate: build + verify + 77/77 tests PASS (the symlink test now executes for real locally).

## [0.1.0-beta.2] — 2026-07-02

**Skill-repo pattern conformance** — community docs, CI, self-update, zero-manifest. No change to the recovery core or the budget guardrail.

### Added
- **Self-update (kind-1, series-standard)** — the `SessionStart` hook now *schedules* a periodic check via a crash-safe throttle stamp (`~/.claude/.coalhearth-update-check`; no network, Phoenix #7); the *agent* verifies the latest tag and offers `claude plugin update coalhearth@coalhearth`, consent-gated. New config group `update`: `updateMode` (`ask`/`auto`/`remind`/`off`, default `ask`) + `updateCheckDays` (1-365, default 14, clamped on read). New `/coalhearth:update` command; `commands/` now ships in the plugin dist. Three new hermetic hook cases (stamp-throttle · `off` silent · `updateCheckDays:0` clamp).
- **`.github/`** — 4 SHA-pinned workflows (CI gate on 3 OS × Node 22/24 · CodeQL · markdownlint · Scorecard), `dependabot.yml`, and issue templates whose version placeholder carries a `version-pin:` marker gated by a new `verify.mjs` check (pre-release-aware).
- **Community docs** — `CONTRIBUTING.md`, `PRIVACY.md`, `.markdownlint.json` (per the series doc pattern).

### Removed
- **`package.json`** — zero-dependency needs no manifest (siblings ship none); the gates run directly: `node scripts/build-plugin.mjs` · `node scripts/verify.mjs` · `node scripts/test.mjs`.

Gate: build + verify + 77 tests PASS.

## [0.1.0-beta.1] — 2026-07-01

**Initial beta release.** A session warm-resume + advisory budget-guardrail engine for Claude Code — it reduces the work lost when a session hits a limit; it does not prevent the limit.

### Added
- **Recovery core** — `HandoffJournal` (atomic per-step journaling) + `ResumeEngine` (on boot, detect an interrupted session → inject a markdown recovery block that always tells the agent to verify against git, never blind-trust) + two Phoenix-13 hooks: `SessionStart` (resume) and `PostToolUse` (journal).
- **Budget guardrail (advisory)** — `BudgetTracker`, a best-effort char-heuristic turn/token estimate that emits one near-limit fan-out nudge. Explicitly advisory — a nudge, not a precise or guaranteed limit read.
- **Config** — `.coalhearth.json` (`budgets` / `journal` / `recovery`), schema-validated; the parse drops `__proto__` / `constructor` / `prototype` keys so an untrusted project config cannot pollute `Object.prototype` through the merge.
- **Safety** — zero-dependency (Node builtins only), no network, fail-silent hooks; the resume-time orphan sweep is path-contained and removes only CoalHearth-owned scratch artifacts (never the user's files, never a blind delete).
- **Tests** — 74 zero-dependency `node:test` cases, including hermetic simulations of all 11 limit-hit failure modes (main / worker death · locked / corrupt / disk-full journal · orphan sweep · stale journal · /compact · half-applied edits · no-user · orphan worktree).

Gate: build + verify + 74 tests PASS.
