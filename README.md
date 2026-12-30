<div align="center">

# 🔥 CoalHearth

> *A hearth keeps the home warm and banks the embers so the next day's fire lights fast.* This one banks a Claude Code session's state so an interrupted session resumes from a handoff instead of a manual rebuild.

**A session warm-resume engine.** A hook journals your session's state every step; if the next session finds the prior one was interrupted, it injects a markdown recovery block so you continue where you left off.

![version](https://img.shields.io/github/v/tag/TheColliery/CoalHearth?label=version&color=blue)
![license](https://img.shields.io/badge/license-Apache_2.0-blue)
![status](https://img.shields.io/badge/status-stable-brightgreen)
![CodeRabbit Pull Request Reviews](https://img.shields.io/coderabbit/prs/github/TheColliery/CoalHearth?utm_source=oss&utm_medium=github&utm_campaign=TheColliery%2FCoalHearth&labelColor=171717&color=FF570A&link=https%3A%2F%2Fcoderabbit.ai&label=CodeRabbit+Reviews)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/16192/badge)](https://www.bestpractices.dev/projects/16192)

![Claude Code: validated](https://img.shields.io/badge/Claude_Code-validated-brightgreen)
![Antigravity: validated (plugin, headless)](https://img.shields.io/badge/Antigravity-validated_(plugin%2C_headless)-brightgreen)
![Gemini CLI: works with](https://img.shields.io/badge/Gemini_CLI-works_with-blue)
![Copilot CLI: works with](https://img.shields.io/badge/Copilot_CLI-works_with-blue)
![Devin CLI: works with](https://img.shields.io/badge/Devin_CLI-works_with-blue)
![Kiro: works with](https://img.shields.io/badge/Kiro-works_with-blue)
![Augment: works with](https://img.shields.io/badge/Augment-works_with-blue)

[Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [Privacy](PRIVACY.md) · [Releases](https://github.com/TheColliery/CoalHearth/releases)

**Docs:** [docs.thecolliery.org/tools/coalhearth](https://docs.thecolliery.org/tools/coalhearth)

**Part of [TheColliery](https://github.com/TheColliery)**—siblings: **[CoalMine](https://github.com/TheColliery/CoalMine)** (quality canaries) · **[CoalTipple](https://github.com/TheColliery/CoalTipple)** (model/effort routing) · **[CoalBoard](https://github.com/TheColliery/CoalBoard)** (consensus board) · **[CoalFace](https://github.com/TheColliery/CoalFace)** (fan-out discipline) · **[CoalWash](https://github.com/TheColliery/CoalWash)** (memory defrag) · **[CoalLedger](https://github.com/TheColliery/CoalLedger)** (docs health) · **[CoalGob](https://github.com/TheColliery/CoalGob)** (OS-trash delete guard, PUBLIC BETA v0.1.0-beta.1).

</div>

---

## 🔥 What it is

A session limit-hit or a crash loses in-flight work—the plan, the checklist, the list of files you were mid-edit on. CoalHearth **reduces that loss**:

- **The recovery core.** A `PostToolUse` hook builds a best-effort snapshot of the session (goal + checklist from `task.md`, constraints from `AGENTS.md`, modified files accumulated from the file-editing tool calls the hook observes—no `git` spawn, no child processes) and journals it **atomically** every step to `session_handoff.json`.
- **The journal folder's `.gitignore`.** A project whose `.claude/coalhearth/.gitignore` does not surely keep that whole folder out of git has no journal until you make it a plain UTF-8 file with `*` as its last line, or remove it; each session start says so, also after a branch has brought such a file back.
- **Warm-resume on boot.** On the next session's `SessionStart`, if the prior session's journal is still marked `in_progress`, CoalHearth injects a markdown **recovery block**—the goal, the checklist, the files it was touching, the planned next steps—so you resume from context instead of reconstructing it by hand.
- **Subagent-death visibility.** A spawned subagent's tool call that succeeds is now captured with a status + a short outcome snippet from its own report—the "7 of 11 checks done" a revive-or-defer decision actually needs, not just a name. A call that fails leaves no record here: on Claude Code it fires `PostToolUseFailure`, which CoalHearth does not register. On Claude Code, an unsurfaced capture also nudges on your very next prompt—seconds to minutes away, not a session restart.

> [!IMPORTANT]
> The recovery block never asks you to blind-trust it—it always tells the agent to **verify against `git status` / `git diff`** first, because the journal may be stale or half-applied.

That recovery core is the value.

## 🛡️ What it does (and does NOT) guarantee

CoalHearth **reduces the damage** of a session interruption—it does **not** prevent one, and it guarantees nothing:

- The recovery journal is a **best-effort snapshot**, not a guarantee it's still accurate—code may have moved since the last save, which is exactly why the recovery block tells the agent to verify against git.
- Work done by **fanned-out workers** that die on a limit is still **unrecoverable in content**—a dead subagent journals nothing of its own. What changed (issue #13): if the subagent's tool call itself SUCCEEDED (even when its own report says failed), the parent's journal now records that outcome + a short self-reported snippet—enough to price a revive-or-defer decision. A subagent whose tool call never succeeds (a true mid-dispatch death, or a call that fails) leaves no record at all, and the next `SessionStart` does not show it either.
- Claude Code keeps its own session transcript only for a time: its `cleanupPeriodDays` setting governs that, and a transcript can be gone when you want it. CoalHearth's journal is a separate, local net that doesn't depend on it, and the recovery block flags a transcript that's already gone.
- The update check reads the newest release. For up to about an hour around a release the plugin manager may already offer the newer version.

Honest sell: **less lost work on an interruption**—not a limit-proof session.

## 🪝 The hooks

All are Phoenix-13 hooks—**fail-silent** (any error is swallowed, exit 0, never crashes the host), **zero-dependency** (Node builtins only; on Node 26, use 26.15.1 or later), **no network**, **no child processes**, and they emit only their one sanctioned channel.

- **`SessionStart` → resume** ([`bin/session-start.js`](bin/session-start.js)): reads the journal (bounded to 4 MiB; the journal this tool writes stays under that bound: past about 4 MiB the writer drops the oldest recorded paths, counts them, and the recovery block says how many earlier paths are not listed. A journal over the bound that this tool did not write, or one that is a link leaving the output directory (since v2.8.6, a link to a file outside the journal's own folder), is not read: it is kept under one of `session_handoff.corrupt.json`, `session_handoff.corrupt.2.json` or `session_handoff.corrupt.3.json`, unopened, and the next recorded step starts a fresh one; when all three names are taken, it stays where it is and nothing is recorded), and if the prior session was interrupted, builds the recovery block, marks the journal `resumed` so the block isn't shown at every start, and then prints the block on the sanctioned SessionStart context-injection channel. The mark is written only while the journal still holds the bytes that were read; if another session wrote it first, the mark is left out and the block may repeat. The journal lock waits up to 500 ms; past that the act runs without it, so the re-read narrows that window and does not close it. When a periodic self-update check is due (see `update.*`), it also prints a one-line `/coalhearth:update` nudge on the same channel—the hook only schedules via a local throttle stamp; the online check is the agent's, consent-gated. On Claude Code, outside your home folder (see Configure), the same channel prints one `NOT READ:` line when the nearest folder with a `.git` or a config file is not the project folder, or when the journal of the nearest folder with a `.git` or a `.coalhearth.json` is not used. It names that folder and says how to make it count; when the config moved, it names the project folder now used too. A journal left there stays where it is, is not resumed, and no new journal is recorded until the project folder has a `.git` or a CoalHearth config file. The other platforms print no such line. A headless/cron start is safe by construction—the hook only prints, it never asks anything.
- **`PostToolUse` → journal** ([`bin/post-tool-use.js`](bin/post-tool-use.js)): builds the state snapshot and saves it atomically under a per-project lock, so hooks of one session that run at the same time add to one journal. A project has one journal: when two sessions work in the same project, the journal holds the one that recorded last, and the lists of the other start again at its next step. Journal-only—it emits nothing.
- **`UserPromptSubmit` → subagent-death nudge** ([`bin/user-prompt-submit.js`](bin/user-prompt-submit.js), **Claude Code only**—issue #13): the common case is one cheap journal read and nothing else. When a spawned subagent's tool call has RESOLVED since the last time this fired, and its status/outcome hasn't been shown yet, it prints one nudge on the sanctioned UserPromptSubmit context-injection channel—description, status, and the self-reported outcome snippet—then marks it shown so the same resolution never repeats (if the journal cannot be written, the same nudge comes again). Only entries the journal recorded under this session's own id print; a journal or a payload with no session id prints nothing. Each field sits in a fenced block labelled as unverified journal data, is cut to 200 characters with line breaks made spaces, and at most 10 entries print at one prompt, oldest first. The rest print at the following prompts, and the line says how many are waiting. This surfaces on your very next prompt in the SAME session, instead of waiting for a `SessionStart` that may be hours away. Every status is stated with a caveat: it's self-reported by the subagent and has been observed wrong.

On every other platform the resume + journal jobs run through thin adapters—[`bin/ag-pre-invocation.js`](bin/ag-pre-invocation.js) (resume) and [`bin/ag-post-tool-use.js`](bin/ag-post-tool-use.js) (journal)—over one shared core ([`lib/journal-step.js`](lib/journal-step.js) for the journal, [`lib/resume-engine.js`](lib/resume-engine.js) for the recovery block); the Claude Code journal hook is itself a thin adapter over that core, behavior identical. A trailing argument in each platform's config picks the emit shape (Antigravity flat JSON · Gemini nested `hookSpecificOutput` · plain Claude-Code stdout for the CC-shaped file-copy platforms); the parsing/journal logic never forks. **The subagent status/outcome capture and the enriched resume-block rendering reach every platform** via those shared cores—only the mid-session `UserPromptSubmit` nudge itself is Claude-Code-specific this release (no other platform's config wires an equivalent per-prompt event to it; a decoupled `PreInvocation` variant for Antigravity is a named, unbuilt follow-up).

### What the snapshot reads and what the recovery block shows

The journal snapshot reads two files from the project root. Both are untrusted, so the parsers accept only the forms below.

- **`task.md`**: the goal is the text of the first `#` or `##` heading. The checklist is the `- [ ]` / `- [x]` lines (a `*` bullet also works). Unchecked items become the planned next steps.
- **`AGENTS.md`**: the constraints are the `-` or `*` bullets under a `## Constraints` or `## Working Rules` heading. The section runs to the next `## ` heading or to the end of the file. A heading may carry a suffix such as `(every session)`, but a suffix that continues as a plain word (`## Constraints notes`) does not open a section.

The recovery block prints these sections, in this order: the session ID, the last update time and the recorded transcript path; then the goal, the checklist, the modified files (marked "verify against git before trusting"), the in-flight subagents at interruption, the planned next steps and the constraints. Above the snapshot the block can add a warning when the transcript was garbage-collected, a count of killed-worker artifacts swept at resume and a `git stash` suggestion. Below it, when subagents were in flight, it adds a caution that their self-reported status is not reliable on its own.

## 🚀 Install

CoalHearth *is* two Phoenix-13 hooks (resume + journal), so it installs wherever a platform runs hooks **and** has both a session-start-class event and a per-tool event—the pair the product needs (journal without resume is write-only; resume without journal has nothing to read). All platforms run the same shared core through thin adapter entry points.

**Compat matrix** (tier honesty: **validated** = a real end-to-end run has been done on that platform · **works with** = built + hermetically tested against the platform's primary docs, 2026-07-15 fetch—not yet proven there; a claim only becomes **validated** after a real run):

| Platform | Tier | Events (resume + journal) | Wiring |
|---|---|---|---|
| Claude Code | **validated** | `SessionStart` + `PostToolUse` + `UserPromptSubmit` ² | plugin (automatic) |
| Antigravity 2.0 | **validated** (plugin path, headless `agy -p`: a folder copy and the GitHub-link install both fired on agy 1.4.10 and on agy 1.4.12; agy 1.4.11 was measured for install, list and validate only; a git clone of the repository at the user-wide folder fired both adapters and delivered the resume block on agy 1.5.9 (3 of 3 rounds); the global and project `hooks.json` paths stay unproven) | first `PreInvocation` (once-per-session marker) + `PostToolUse` | native plugin: [`plugin.json`](plugin.json) + [`hooks.json`](hooks.json) (or [`platform-configs/hooks.json`](platform-configs/hooks.json) for a global or project file) |
| Gemini CLI ¹ | **works with** | `SessionStart` + `AfterTool` | [`platform-configs/hooks/gemini-settings-hooks.json`](platform-configs/hooks/gemini-settings-hooks.json) |
| GitHub Copilot CLI | **works with** | `sessionStart` + `postToolUse` | [`platform-configs/hooks/copilot-cli-hooks.json`](platform-configs/hooks/copilot-cli-hooks.json) |
| Devin CLI | **works with** | `SessionStart` + `PostToolUse` | [`platform-configs/hooks/devin-cli-hooks.json`](platform-configs/hooks/devin-cli-hooks.json) |
| Kiro CLI (the Kiro IDE's `.kiro/hooks/*.json` form is not shipped) | **works with** | `agentSpawn` + `postToolUse` | [`platform-configs/hooks/kiro-agent-hooks.json`](platform-configs/hooks/kiro-agent-hooks.json) |
| Augment Code | **works with** | `SessionStart` + `PostToolUse` | [`platform-configs/hooks/augment-settings-hooks.json`](platform-configs/hooks/augment-settings-hooks.json) |
| Junie | not supported | `SessionStart` is its ONLY event — no per-tool event means no journal, so resume would have nothing to read | — |
| Devin Desktop (Cascade Hooks) | not supported | its snake_case vocabulary (`pre/post_write_code`, `post_cascade_response`, …) has no session-start-class event—no resume anchor; a separate surface from Devin CLI | — |

¹ Gemini CLI audience caveat: individual/AI-Pro/Ultra tiers were cut off 2026-06-18—it is a business-tier product (Standard/Enterprise) now.
² `UserPromptSubmit` (the subagent-death nudge, issue #13) is Claude-Code-only this release—see "The hooks" above.

### Claude Code — validated

One command (this also wires the hooks):

```bash
claude plugin marketplace add TheColliery/CoalHearth
claude plugin install coalhearth@coalhearth
```

That's it—the hooks activate on your next session. No API keys, no network, no configuration required to start, except the project-marker step below for a project without git. It needs Claude Code 2.1.139 or later, the release that added the hook `args` field.

The journal is written only in a project that has a `.git` folder or a CoalHearth config file at its root: `.coalhearth.json`, or `coal/coalhearth.json` under `.claude`, `.agents` or `.gemini` (`lib/project-root.js`, `hasRootMarker`). Inside your home folder the walk goes up from the folder the session started in to the nearest folder with one of them. If your home folder is the top folder of a disk (`/`, a drive root, or the top of a network share), every folder counts as outside it. Outside it, the nearest `.git` that counts marks the project: the start folder's own always counts, and one in a folder above counts only when you own both the folder and the `.git`. With no `.git` that counts, a config file counts only in the folder the session started in. On Windows Node reports no owner, so there no folder above counts: start the session in the project's top folder, the one with the `.git`. In a project without git, either run `git init` in its top folder and start the session there, or create `.claude/coal/coalhearth.json` containing `{}` in the folder the session starts in; that file is the project's config and also its marker. `scripts/configure.mjs` writes `.claude/coal/coalhearth.json`, so a project it configures is marked too.

**Other install routes, measured 2026-11-05 on Windows** (one run each; `skills` 1.7.6 from npm and `apm-cli` 0.35.0 from PyPI). Use the plugin install above.

- **`npx --yes skills@1.7.6 add TheColliery/CoalHearth/plugin --skill * --agent claude-code --copy -y`** (the bare repository form, `skills add TheColliery/CoalHearth`, gave the same result) installs nothing: it exits 1 with "No valid skills found", on this path and on the bare repository form. CoalHearth ships no `SKILL.md`.
- **`apm install TheColliery/CoalHearth/plugin --target claude`** exits 0 and lands 0 skills, 0 agents and 2 commands. It also writes one hook set with three entries into `.claude/settings.json`, leaving `${CLAUDE_PLUGIN_ROOT}` unexpanded, and APM warns that the dependency is unpinned. This run did not execute the hooks, so whether they work from those entries is not measured.

### Antigravity — validated on the plugin path, headless (`agy` 1.4.10, measured 2026-10-30, 1.4.12, measured 2026-11-01, and 1.5.9 (user-wide plugin folder), measured 2026-11-14); the global and project `hooks.json` paths stay unproven

**Observed 2026-10-30 (plugin path, `agy` 1.4.10, Windows, headless `agy -p`):** a copy of the plugin folder at `<project>/.agents/plugins/coalhearth` fired BOTH adapters (PreInvocation and PostToolUse), the journal was written, and a second conversation in the same workspace received the resume block. The GitHub-link install (`agy plugin install https://github.com/TheColliery/CoalHearth`, exit 0) was also fired in a sandbox project on agy 1.4.10, with both hooks firing. On agy 1.4.11 only the GitHub-link install, `agy plugin list` and `agy plugin validate` were re-run (on the 2.8.8 release); no hook was fired on 1.4.11. On agy 1.4.12 (headless `agy -p`, measured 2026-11-01) both routes fired both adapters: the folder copy of the plugin at commit `8d79660` (the marker and the journal written) and the GitHub-link install of the repository at commit `27b0778` (the marker and the journal written). The journal needs a project marker: a `.git` or a CoalHearth config file at the project root (`.coalhearth.json`, or `coal/coalhearth.json` under `.claude`, `.agents` or `.gemini`). With no marker no journal is written and no message is shown, on every route.

**Observed 2026-11-14 (user-wide plugin folder, `agy` 1.5.9, Windows, headless `agy -p`, 3 of 3 rounds):** the folder `~/.gemini/config/plugins/coalhearth`, a git clone of the repository, fired BOTH adapters on every round: the journal was written in the calling project, and a new conversation in that project received the resume block, quoting the first conversation's session id. agy's default model ran twice (it reports no model), and `gpt-oss-120b-medium` ran once. The folder is user-wide, not per project. These rounds did not run `agy plugin install`, so no install result is claimed.

**Earlier observation, 2026-10-08 (agy 1.3.1):** a copy of the plugin folder at `<workspace>/.agents/plugins/coalhearth` fired BOTH adapters: the journal was written under Antigravity's own conversation id, the resume block reached the model (it quoted the planted goal and next step), while a copy of the repository root and a `plugins.json` path entry were each shown to fire the journal (`PostToolUse`) leg only; resume delivery was observed in the workspace-folder copy. This is the first observed fire of this room's own hook pair, and it is what **validated** asks for, for THIS path only. Limits of the evidence: the interactive IDE was not exercised; a Windows junction to the folder was NOT discovered (copy it; a symbolic link was not tried); `agy plugin list` does not list a folder-discovered plugin; `ask_question` is auto-skipped under `-p`; `agy plugin install https://github.com/TheColliery/CoalHearth.git` was run once from a folder with no git (2026-10-08): exit 0, `agy plugin list` then listed `coalhearth` (components: commands and hooks), the whole repository was cloned to `~/.gemini/config/plugins/coalhearth/` and the two commands were imported as skills; whether the hooks fire from that installed folder was not measured on that date (measured 2026-10-30, above). The older tests below used a global or project `hooks.json`, never a plugin, and stay recorded as negative with their dates.

**Documented:** Antigravity 2.0 ships a real hook engine (`hooks.json`; antigravity.google/docs/hooks, corroborated against the docs 2026-07-13), which **reopens** CoalHearth to AG—the old "Claude Code only, because no other agent runs hooks" premise no longer holds. The port is **built and hermetically tested** against that documented spec.

**What "empirically confirmed 2026-07-12" actually established:** that date's pilot fired a live `Stop` hook on AG—proving the engine itself can fire—but in a sibling plugin (CoalMine), on a different event. CoalHearth's own `PreInvocation`/`PostToolUse` pair was never part of that fire; it was built and tested against the spec the pilot confirmed, never observed firing itself. This section previously implied otherwise by putting the date next to CoalHearth's own claim—corrected here.

**Tested 2026-08-04, observed:** both hook locations this doc names below (global `~/.gemini/config/hooks.json` and per-project `<workspace>/.agents/hooks.json`) were installed; a fresh AG session ran a real tool call (`list_dir`, confirmed in AG's own transcript log); a plain control command written the identical way FIRED (ruling out a broken command shape). Neither CoalHearth's `PreInvocation` hook nor its `PostToolUse` hook (tested with both a wildcard `*` matcher and the exact tool-name matcher) produced a single log line.

**Reproduced twice since, against the same underlying hook engine (2026-08-22 and 2026-08-23):** two further probes—run headless via `agy -p`, on two separate days, with two different tool-call shapes—fired zero hooks against a pre-existing, schema-valid `hooks.json` at the shared cross-tool location (`~/.gemini/config/hooks.json`), with real tool execution confirmed in each run. Those probes are not CoalHearth-specific; they exercise the same hook engine CoalHearth's `PreInvocation`/`PostToolUse` pair depends on. Across that probe series, every `hooks.json` location reachable from a headless CLI session has now been tried, and all were inert.

**Scope, stated precisely so this is not read as more disproven than it is:** what has been tested is **headless CLI hook firing**. The 2026-08-22/08-23 probes ran under `agy -p`; the 2026-08-04 test's execution channel was not recorded. **The interactive IDE (GUI-driven) path has never been exercised by any of these probes**—it is a genuinely different execution path, and nothing here says whether the same config fires there. Nor is any of this a claim that AG's hook engine is broken in general (a sibling plugin's `Stop` hook did fire on 2026-07-12, above). **works with** here means "built + tested against the documented spec"; it has never meant "confirmed to fire," and for the global and per-project `hooks.json` paths and the interactive IDE no **validated** claim follows until a fire is observed there; the plugin path was observed on 2026-10-08 (above).

Install as a native plugin, by one of three routes:

- **User-wide folder:** a git clone of the repository at `~/.gemini/config/plugins/coalhearth/` (measured on agy 1.5.9, 3 of 3 rounds: both hooks fired and a new conversation received the resume block; it applies to every project of that user). The clone follows the default branch, not a tag: a version bump there publishes that version (`plugin.json` on the default branch carries it), and the Release tag only announces it. To take a new version, run `git pull` in that folder; do not pin the clone to a tag.
- **GitHub link:** `agy plugin install https://github.com/TheColliery/CoalHearth` (exit 0 on agy 1.4.10, 1.4.11 and 1.4.12). It puts the plugin in `~/.gemini/config/plugins/coalhearth/`, where `agy plugin list` shows it enabled. On agy 1.4.10 both hooks fired in a sandbox project; on agy 1.4.11 the install, list and validate were measured and no hook was fired; on agy 1.4.12 both hooks fired in a sandbox project.
- **Folder copy:** copy the plugin folder to `<project>/.agents/plugins/coalhearth` (measured: both adapters fired and the resume block reached the model, on agy 1.4.10). A copy of the repository root and a `plugins.json` path entry were each measured to fire the journal leg (`PostToolUse`) only, so they are not a proven route for resume. Use a real directory: a Windows junction was not discovered (a symbolic link was not tried).

`plugin.json` and `hooks.json` at the plugin root wire the two adapters; nothing else to configure. Do not use `agy plugin import claude` for this plugin: the imported `hooks.json` carries a Claude Code-shaped top-level `hooks` key and the literal `${CLAUDE_PLUGIN_ROOT}`, and agy names the installed hook `hooks` rather than `coalhearth` (`import.out`: `hooks : 1 installed (hooks)`). Installing from a self-hosted marketplace has no working shape on agy 1.4.10 or 1.4.11; install by the GitHub link or a folder copy only. `agy plugin validate` prints two warnings on this plugin, both expected: `commands` (the install converts the two Claude Code commands to skills) and `hooks/hooks.json` (that file is Claude Code's; AG reads the root `hooks.json`). Not measured: the hooks of write and command tools (headless agy auto-denies them) and the interactive IDE. The older route, a `hooks.json` file copy, is below and is the one the negative tests used:

```powershell
git clone https://github.com/TheColliery/CoalHearth.git --depth 1
# global (all workspaces):
Copy-Item -Recurse CoalHearth "$env:USERPROFILE\.gemini\config\skills\coalhearth"
```

Then copy [`platform-configs/hooks.json`](platform-configs/hooks.json) into `<workspace>/.agents/hooks.json` (per project) **or** `~/.gemini/config/hooks.json` (global), and replace `__COALHEARTH_DIR__` with the copied directory. Event mapping (AG never fires `SessionStart`): warm-resume rides the **first `PreInvocation`** of a session—a per-session temp marker keeps it once-per-session, since PreInvocation fires per model call—and the journal rides `PostToolUse`.

Known limits on AG: **no fire was observed through a global or project `hooks.json`—three independent negative tests (2026-08-04, plus headless `agy -p` probes on 2026-08-22 and 2026-08-23 against the shared `~/.gemini/config/hooks.json`), with real tool execution confirmed in each**—see above for what was ruled out; the plugin path above is the one observed to fire. **No probe has reached the interactive IDE (GUI-driven) path**, so an IDE user's result is unknown rather than negative · the injected context (the `injectSteps`/`ephemeralMessage` JSON) was delivered on the plugin path (the model quoted it), on that one headless setup only · the `UserPromptSubmit` nudge and `commands/*.md` do not carry over · the AG tool-name map is best-effort beyond `write_to_file` (an unmapped tool is simply not journaled—never a wrong write) · the first call of a new conversation removes this folder's own `ag-resume-*.marker` files in the OS temporary folder that are older than seven days, never a link, a folder, a foreign file or the marker it just wrote (AG has no end-of-session event, so a machine where no new conversation starts keeps them) · the self-update nudge is deliberately not ported (its payload is a Claude-Code plugin command; on AG, a user-wide clone updates with `git pull` in its folder and a copied folder by copying it again; how the GitHub-link route updates is not measured).

### Gemini CLI · Copilot CLI · Devin CLI · Kiro CLI · Augment — works with (config-only ports)

Each of these ships a native session-start-class event, so none needs Antigravity's once-per-session marker workaround—the wiring is a config file pointing both events at the same two adapter entry points (`bin/ag-pre-invocation.js` + `bin/ag-post-tool-use.js`), switched by a trailing argument (`SessionStart` = Gemini's nested `hookSpecificOutput` emit · `FileCopy` = the plain Claude-Code shape the other four model). Clone the repo, copy the platform's template from [`platform-configs/hooks/`](platform-configs/hooks/) into place, and adjust the clone path—per-platform paths, verified-vs-best-guess notes, and the named divergences live in [that directory's README](platform-configs/hooks/README.md). Same honesty as Antigravity: **works with**, not validated—no live session on these platforms has run the wiring yet.

### Other agents — not supported

CoalHearth is hook-only, and it needs the session-start + per-tool event **pair**: a platform with no hook layer has nothing to run; a platform missing half the pair can't carry the product (Junie—session-start only; Devin Desktop's Cascade vocabulary—no session-start; see the matrix). Platforms whose hook surface is plugin CODE rather than a config file (OpenCode, Cline CLI) are a separate future lane. There is no read/analyze mode to load by hand (the way CoalMine or CoalLedger ship one).

## Commands

CoalHearth's core value is its two automatic hooks (above); the two commands below are the only invokable surface—self-update and a read-only stats report.

| Command | What it does |
|---|---|
| `/coalhearth:stats` | Journal activity and resume events for this session—read-only. |
| `/coalhearth:update` | Check for a newer CoalHearth version and offer to apply it, or set how updates are handled. |

## ⚙️ Configure

Everything is tunable in `coalhearth.json` (global `~/.claude/.coalhearth.json` overlaid by a project config—per-group for a nested key, whole-value for a top-level scalar like `language`; the project lookup walks up from the folder the session started in to the nearest folder with `.git` or a config file, and **stops at your home dir**. A home folder that is empty or not an absolute path is treated as no home by the hooks and scripts, which then read and write nothing global of their own, unless `CLAUDE_CONFIG_DIR` is an absolute path: the global config there is still used. On Claude Code the start folder stays the one the session started in, whatever folder the agent has moved to since. Outside your home folder only `.git` marks a project (if your home folder is `/`, a drive root or the top of a network share, every folder counts as outside it). The start folder's own `.git` always counts; a `.git` in a folder above counts only when you own both that folder and the `.git`, and on Windows, where Node reports no owner, it never counts. A config file in a folder above the project is not read, a config file in the folder you opened is not read either when a `.git` that counts sits above it, and with no `.git` that counts only the start folder is used. To use a project's config and journal, start the session in its top folder, the one with the `.git`; if it has none, run `git init` in it first. Moving the config to `.claude/coal/coalhearth.json` in the project folder brings back the config, and that file also marks the folder for the journal.) Most keys are project-wins, so you can **re-tune a globally-installed CoalHearth per project**—the closest per-project quiet switch is `recovery.autoInjectPrompt: false` (detect + sweep silently, no recovery block; the journal hook still runs—full off = uninstall). Every key is optional.

**Per-project config location—THE READ ORDER IS A RAIL, identical in every room of this series:**

1. `<project>/.<the running agent's OWN dir>/coal/coalhearth.json`—the dir of the agent actually executing (Claude Code = `.claude`, Antigravity = `.agents`, Gemini CLI = `.gemini`). **This is the canonical path—under Claude Code, exactly `.claude/coal/coalhearth.json`.**
2. Other known agent dirs, fixed order: `.claude` → `.agents` → `.gemini` (first **found** wins).
3. **DEPRECATED**—`<project>/.claude/.coalhearth.json` (the nested legacy shape). Still read, after every canonical path. Before this release the loader never read it at all.
4. **DEPRECATED**—`<project>/.coalhearth.json` at the project root (the pre-2026-08-08 shape). Still read, always last.

**Both legacy shapes are deprecated, and nothing breaks yet—but move your config.** Put the same content at `.claude/coal/coalhearth.json` (or the running agent's own dir), or set any value with `node scripts/configure.mjs` (below), which writes the canonical file and moves the legacy one aside to `<legacy path>.bak`, beside it. It removes nothing: if a `.bak` already exists, the run's Migrated line says it replaced an earlier backup; a git-tracked legacy file is moved too, and the script prints the `git add -A -- <path>` line that records its removal. The backup is yours to keep or delete, and nothing sweeps it. Deprecated at the 2.5.0 MINOR; removable no earlier than the next MAJOR. This room owns the migration. This README note and the CHANGELOG `### Deprecated` entry are the announcement—ship-text only, because a hook has no sanctioned channel of its own to announce on (Phoenix #13).

**What you see when a legacy path is actually hit.** That is a separate, smaller thing from the announcement: one line per finding on the SessionStart context-injection channel this room already holds sanctioned (the same one as the recovery block and the `language` directive), naming the path and the replacement—`[CoalHearth] LEGACY: <path> is deprecated but still read; canonical = .claude/coal/coalhearth.json`. A config-looking file at a path that is not in the read order above at all (say `.claude/coalhearth.json`, missing the `coal/`) gets `[CoalHearth] IGNORED: <path> is not a config path; canonical = .claude/coal/coalhearth.json`. A config that **is** at a path the walk reads but cannot be used gets `[CoalHearth] UNREADABLE: <path> exists but is not a readable config (<reason>); it was skipped — canonical = .claude/coal/coalhearth.json`, where `<reason>` is one of `malformed JSON`, `a directory`, `unreadable` (the OS refused the read, the file is over 1 MiB, it is not UTF-8 text, or it is not a regular file or is a link that leaves the project or, since v2.8.6, a link to a file outside its own folder) or `not a JSON object` (valid JSON that is an array, a string, a number or `null`). The global `~/.claude/.coalhearth.json` is checked too, and when it is the one that failed the line ends with the global file's own path instead (`canonical = <that path>`), because a global config has no project location to move to. An unreadable legacy file gets `UNREADABLE` only, never also `LEGACY`. "Skipped" means the file contributes no settings; it does not open the door to a lower-priority config, because the walk still stops at the first path that holds a file. The line is appended to whatever SessionStart is already saying, or printed on its own when the session would otherwise be silent. **It repeats every session for as long as the legacy file exists**—once per session, not once ever—so a nudge that keeps appearing is working, not stuck; migrating is what silences it. A readable canonical config on its own, or none at all, prints nothing.

**What it does not tell you: a config at a real path in the read order that simply loses is not announced.** Only the first config found is ever read, so a legacy file left beside a canonical one, a second agent dir's canonical file, or the root `.coalhearth.json` once the nested one exists is silently dead—an edit to it will not take. Migrate it or remove it. (A **directory** sitting at a path in the read order is different: it is passed over—the walk counts a path only if it is a file, and a directory named like a config no longer anchors the project root—and, unless it sits after the config that is read, it is reported as `UNREADABLE ... (a directory)` above; with no config read at all, every such directory is reported.)

**If you hold both legacy files, the nested one now wins.** Before this release only the root `.coalhearth.json` was read, so `.claude/.coalhearth.json` was dead; now it is read first. Your effective config can change without you editing anything—and the notice above names the file now being read, not the root file that just went dead, so check for both, keep the file you mean and migrate it.

Write target = wherever the config was found—except that a config found at **either** legacy path is migrated on write (`configure.mjs` writes the canonical file and moves the legacy one aside to `<legacy>.bak`, removing nothing; a hook never moves a file on a mere read); nothing found anywhere = the running agent's own dir. **`coalhearth.json` still has no HOOK writer**—the hooks that run every session never write config, only read it; that half of "always hand-edited" stays true. What changed: [`scripts/configure.mjs`](scripts/configure.mjs) is now a USER-INVOKED CLI that edits it for you—`node scripts/configure.mjs --language th`—so "never written by CoalHearth itself" no longer describes the whole picture. Nothing runs it on your behalf; you or your agent runs it explicitly, the same way you'd run any other script in this repo. It refuses (exit 1, nothing written) a config it cannot treat as an ordinary file: one over 1 MiB, one that is not a regular file, or one reached through a link that leaves the project or, since v2.8.6, a file link whose target is outside the file's own folder. It writes the config through an exclusive temp file renamed into place, so a link planted at the target is replaced, never written through. While it reads and writes the config, a run holds a lock file, `<file>.lock`, beside it (beside the resolved target with `--global`). A second run waits up to five seconds for it; if the lock is still held then, that run says so, writes nothing and exits 1. A lock file this command made, or an empty one, that is dated more than a minute before or after the present counts as left behind and is taken over. Any other file at that name is left as it is; the run names it, writes nothing and exits 1. Before its first write a run reads the config once more: when the file was changed, added or removed in the meantime, by an editor for example, the run writes nothing and exits 1. A folder at the config's name is refused too. A config that is not UTF-8 text, or that holds a NUL byte, is refused: exit 1, nothing written, no `.bak`, and the file is left as it is (a UTF-16 file among them). A malformed config that is not a legacy file is backed up to `<file>.bak` from the bytes it already read (with `--global`, beside the file a link leads to), and the line says so when that replaces an earlier backup that held other bytes; a legacy file is moved aside to `<legacy>.bak` by one rename, malformed or not, if it is UTF-8 text (a legacy file that is not is refused as above and stays where it is). `--global` still writes through a link at `~/.claude/.coalhearth.json`, because dotfile managers link that file; its read is bounded too. A config or backup the user made read-only is refused by name: `configure.mjs` prints a `FAIL` line naming the file, writes nothing, leaves the file as it was, and exits 1. The same holds for a read-only `<legacy>.bak` that the migration would replace, and for a target that cannot be inspected. A read-only legacy config is moved aside still read-only, and the Migrated line says `read-only as it was`. The refusal of an unreadable config (above) is unchanged.

The high-impact keys, and the exact CLI flag for each (`node scripts/configure.mjs <flag> <value>`; `--global` targets `~/.claude/.coalhearth.json` instead of the project config; `node scripts/configure.mjs --help` lists all seven):

| Key | Flag | Default | What it does |
|---|---|---|---|
| `language` | `--language` | `auto` | Lock the reply language: `auto` / `th` / `en` / `ja` / `zh` / `es`. **Top-level**—not inside a group, unlike every other row here (see below). |
| `recovery.autoInjectPrompt` | `--recovery.autoInjectPrompt` | `true` | Inject the recovery block on resume. `false` = detect + sweep silently, no injection. |
| `recovery.stashUnsavedChanges` | `--recovery.stashUnsavedChanges` | `true` | Add a "consider `git stash`" line to the recovery block. `false` drops it. |
| `update.updateMode` | `--update.updateMode` | `ask` | Self-update at session start: `off` schedules no check; `ask`, `auto` and `remind` all print the same consent-gated offer when a check is due (the hook does not tell the agent which one is set). |

Every flag is the dotted key **verbatim**—`--journal.outputDirectory` (global only: it needs `--global`), `--journal.atomicityRetries`, and `--update.updateCheckDays` follow the same rows below and aren't repeated here; a flat `--outputDirectory` would spell one key two ways, so there is no shorthand form.

`language` sits at the **top level** of `coalhearth.json`, not nested under a group—`{"language": "auto"}`, never `{"recovery": {"language": "auto"}}`. `auto` (the factory default) follows the conversation's own language with an English fallback, no extra config needed. A lock (`th`/`en`/`ja`/`zh`/`es`) translates **prose only** — commands, paths, identifiers, config keys and severity labels stay verbatim regardless of the lock. What actually honors it: the SessionStart hook's own emissions (the recovery block, the journal-dir warning, the self-update nudge) append one directive naming the locked language when it is set to anything other than `auto`; nothing else in this room reads the key today.

**Two exceptions to project-wins:** `update.updateMode` and `recovery.autoInjectPrompt` gate an outward action (a nudge; the whole recovery-block injection), so a project `.coalhearth.json`—untrusted, it arrives with whatever repo you clone—can only QUIETEN either one relative to your global config, never re-enable something you turned off globally. In both keys a word is read without the spaces around it and in any case, and in `recovery.autoInjectPrompt` `true` or `false` in quotes counts as the plain value. **One key is global-only:** `journal.outputDirectory` decides where the hooks write and delete, so a project value is ignored and the global value stands. When that folder cannot be used, the journal is kept in `.claude/coalhearth` in the project folder instead. Every other key (caps, `stashUnsavedChanges`) stays plain project-wins.

Full key reference: every key + default lives in [`scripts/lib/config-schema.mjs`](scripts/lib/config-schema.mjs) and the commented template [`platform-configs/.coalhearth.json`](platform-configs/.coalhearth.json).

## Permissions

CoalHearth requests the lightest profile in the series: it reads your project's planning files (`task.md`, `AGENTS.md`) and its own journal, and every write stays contained inside your workspace, except the update stamp under `~/.claude/coal/coalhearth/` and, on Antigravity, the once-per-session marker in the OS temporary folder. The exact destination is `journal.outputDirectory`, defaulting to its own namespaced `.claude/coalhearth/`; since 2.7.0 that key is read from your GLOBAL config (`~/.claude/.coalhearth.json`) only, because project config is untrusted (it ships with whatever repo you clone): a project `.coalhearth.json` that sets it is ignored everywhere, and on Claude Code reported once at session start. A value you set globally is contained to the workspace by `containedOutputDir` (`lib/contained-dir.js`) but not confined to CoalHearth's own state (the default folder itself is refused if a link is planted at it before a hook runs). No network, no exec, no subagent spawning, and no deletes beyond its own journal, temp, lock and scratch files and, on Antigravity, the once-per-session markers in the OS temporary folder that are older than seven days: the disk-full prune acts only inside the project root's own `.claude/coalhearth/` folder, and the resume-time sweep only in its `scratch` and `worktrees` directories. Hooks are its only lifecycle capability, capability-keyed to whatever hook engine the platform ships.

Full series matrix + the must-fail set: [Permission Matrix](https://github.com/TheColliery/.github/blob/main/PERMISSION-MATRIX.md)

## 📊 Benchmark

Interruption damage, measured (2026-07-03, v1.0.0): on a 10-file mid-refactor, warm resume and cold restart both finished correctly with a **<1% token delta**—at small scale a strong model rebuilds state from the tree, so CoalHearth's token saving is a **large-session** effect. Its irreducible value is state **fidelity**: the in-flight sub-agent record a cold restart cannot reconstruct. Full table + honest scope: [`TheColliery/.github/benchmarks/CoalHearth`](https://github.com/TheColliery/.github/tree/main/benchmarks/CoalHearth).

## 🧭 Part of TheColliery

CoalHearth is the **session-continuity** member of the mining series, alongside:

- [CoalMine](https://github.com/TheColliery/CoalMine)—quality canaries
- [CoalTipple](https://github.com/TheColliery/CoalTipple)—model/effort routing
- [CoalBoard](https://github.com/TheColliery/CoalBoard)—consensus & debate
- [CoalFace](https://github.com/TheColliery/CoalFace)—fan-out discipline
- [CoalWash](https://github.com/TheColliery/CoalWash)—memory defrag
- [CoalLedger](https://github.com/TheColliery/CoalLedger)—docs health
- [CoalGob](https://github.com/TheColliery/CoalGob)—OS-trash delete guard (PUBLIC BETA v0.1.0-beta.1; engine + tests ship, no skill/hook surface yet)

Install one, it stands alone; install all, they compose without conflict.

Shared doctrine: Phoenix-13 hooks (zero-dependency, no network, fail-silent, no child processes, deterministic), single-source-of-truth config schemas, and a strict no-overkill discipline. Series doctrine: [`TheColliery/.github`](https://github.com/TheColliery).

Zero-dependency, offline by default, no API keys—"by default" because the consent-gated self-update check (`/coalhearth:update`) goes online; the hooks never do.

---

## 📄 License

Apache License 2.0. See [LICENSE](LICENSE).
