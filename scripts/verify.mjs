#!/usr/bin/env node
// CoalHearth verify gate — fail LOUD if the factory config drifts from the
// schema, required files are missing/malformed, or a lib fails to import.
// Wrapped per-check so one bad input yields a clean FAIL line, not a stack trace.
// Run by the pre-commit / pre-push hooks (scripts-quality.md: CLI = fail loud).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateConfig } from './lib/config-schema.mjs';
import { stripJsonc } from './lib/jsonc.mjs';
import { MAX_CONFIG_BYTES, readRepoText } from './lib/repo-fs.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0;
const ok = (m) => console.log(`  ok   ${m}`);
const fail = (m) => { console.log(`  FAIL ${m}`); fails++; };

// THE SHIP-TEXT SURFACE SET, for the CONFIG-KEY gate below. CWK-090 fix 3: this used to be
// a SECOND hand-kept literal, independently agreeing with the pointer gate's own list until
// someone edited one — now it is a VIEW over pointer-check.mjs's own DEFAULT_SURFACE_PLAN
// (the plan's doc rows only: not `comments`/`hash-comments` kind, not `historyOnly`),
// projected into the path-list shape `checkConfigKeys()` expects (paths it reads itself,
// never pre-read text — a different consumption style from the pointer gate's own
// `collectSurfaces()`, so this stays a projection rather than a shared call). ONE declared
// source feeds both gates — the invariant INSPECT LOW-3 of CWK-075 first established for the
// shipText() name, now backed by an actual shared plan instead of two literals that happened
// to agree. `plan` is DEFAULT_SURFACE_PLAN, passed in by each caller after its own dynamic
// import (node/runtime.md §1: a scripts/lib import stays inside the check that needs it).
function shipText(plan) {
  const docRows = plan.filter((r) => r.kind !== 'comments' && r.kind !== 'hash-comments' && !r.historyOnly);
  const template = docRows.find((r) => r.root === path.join('platform-configs', '.coalhearth.json').split(path.sep).join('/')).root;
  const named = docRows.filter((r) => !r.dir && r.root !== template).map((r) => r.root);
  const cmdRow = docRows.find((r) => r.dir);
  const cmdDir = path.join(repo, cmdRow.root);
  const cmdMd = (fs.existsSync(cmdDir) ? fs.readdirSync(cmdDir) : [])
    .filter((f) => f.endsWith('.md')).map((f) => path.join(cmdRow.root, f));
  return { named, template, cmdMd, mdFiles: [...named, ...cmdMd] };
}

console.log('files:');
for (const [label, p] of [
  ['bin/session-start.js', path.join(repo, 'bin', 'session-start.js')],
  ['bin/post-tool-use.js', path.join(repo, 'bin', 'post-tool-use.js')],
  ['bin/user-prompt-submit.js', path.join(repo, 'bin', 'user-prompt-submit.js')], // CWK-120 #11: the third CC hook entry
  ['lib/handoff-journal.js', path.join(repo, 'lib', 'handoff-journal.js')],
  ['lib/resume-engine.js', path.join(repo, 'lib', 'resume-engine.js')],
  ['config/schema.json', path.join(repo, 'config', 'schema.json')],
  ['hooks/hooks.json', path.join(repo, 'hooks', 'hooks.json')],
  ['commands/update.md', path.join(repo, 'commands', 'update.md')],
  ['.claude-plugin/plugin.json', path.join(repo, '.claude-plugin', 'plugin.json')],
  ['.claude-plugin/marketplace.json', path.join(repo, '.claude-plugin', 'marketplace.json')],
  ['platform-configs/.coalhearth.json', path.join(repo, 'platform-configs', '.coalhearth.json')],
  ['plugin.json', path.join(repo, 'plugin.json')], // 08b: the Antigravity plugin manifest
  ['hooks.json', path.join(repo, 'hooks.json')], // 08b: the Antigravity hooks
]) { try { fs.existsSync(p) ? ok(label) : fail(`${label} missing`); } catch (e) { fail(`${label}: ${e.message}`); } }

console.log('plugin manifest:');
try {
  const pj = JSON.parse(fs.readFileSync(path.join(repo, '.claude-plugin', 'plugin.json'), 'utf8'));
  if (pj.name === 'coalhearth') ok("plugin.json name = 'coalhearth'"); else fail(`plugin.json name = '${pj.name}' (want 'coalhearth')`);
  if (/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(pj.version || '')) ok(`plugin.json version '${pj.version}' is semver`);
  else fail(`plugin.json version '${pj.version}' not semver`);
  // CWK2-027: the entries are read, not grepped: each event wires ONE handler in exec form (type 'command', command 'node' alone, the script in args), no shell string, no shell, no onFailure.
  const hj = JSON.parse(fs.readFileSync(path.join(repo, 'hooks', 'hooks.json'), 'utf8'));
  for (const [event, script] of [['SessionStart', 'session-start.js'], ['PostToolUse', 'post-tool-use.js'], ['UserPromptSubmit', 'user-prompt-submit.js']]) {
    const want = '${CLAUDE_PLUGIN_ROOT}/bin/' + script;
    const handlers = ((hj.hooks || {})[event] || []).flatMap((g) => (g && Array.isArray(g.hooks) ? g.hooks : []));
    const good = handlers.length === 1 && handlers[0].type === 'command' && handlers[0].command === 'node' && Array.isArray(handlers[0].args) && handlers[0].args.length === 1 && handlers[0].args[0] === want
      && !('shell' in handlers[0]) && !('onFailure' in handlers[0]);
    if (good) ok(`hooks.json wires ${event} in exec form (node + args ${want})`);
    else fail(`hooks.json does not wire ${event} in exec form: want type 'command', command 'node' with args [${want}], no shell or onFailure`);
  }
} catch (e) { fail(`plugin manifest: ${e.message}`); }

// 08b (CWK-202 pilot): the Antigravity plugin (agy-customizations/docs/plugins.md + hooks.md). plugin.json names the plugin; hooks.json uses only AG's five events, command
// handlers with a timeout inside AG's 30 s default, and commands RELATIVE to the directory holding hooks.json (AG runs a hook from there) naming a script that exists INSIDE
// that folder (resolve + relative, then realpath: a `..` that leaves it exists on this clone and not on an install, and every hook then fails on AG). A hooks.json naming a
// missing adapter would load on AG and fail on every model call, so it is gated here.
// FIXBACK 1 (INSPECT LOW-1, LOW-2): the block also refuses what AG would silently skip or switch off: an event that is not an array, a PreToolUse/PostToolUse group without its
// matcher string or hooks array, a handler that is not an object, a named hook with enabled:false (docs/hooks.md: "Set enabled to false to disable"), and a file with no
// PreInvocation or no PostToolUse handler on an enabled hook (the product is the pair: the resume block and the journal).
// FIXBACK 2 (RE-INSPECT LOW-3): a command path with a `..` SEGMENT is refused wherever it leads, and so is a backslash separator. A `..` that leaves the folder and comes back
// (../room/bin/x) resolves inside it only through the folder's own NAME, which differs on the clone, the dist and every install; bin/../bin/x resolves everywhere but means
// nothing a plain bin/x does not, so there is no reason to allow it. A backslash breaks under `sh -c` on Unix. The check is lexical and comes before the resolve; the
// containment and realpath checks after it stay (the realpath one is the only defence against a link).
console.log('Antigravity plugin (plugin.json + hooks.json):');
try {
  const AG_EVENTS = ['PreToolUse', 'PostToolUse', 'PreInvocation', 'PostInvocation', 'Stop'];
  const AG_GROUPED = ['PreToolUse', 'PostToolUse']; // matcher + hooks wrapper; the other three events take a flat handler list (docs/hooks.md)
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const leaves = (rel) => rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel);
  const am = JSON.parse(fs.readFileSync(path.join(repo, 'plugin.json'), 'utf8'));
  if (am.name === 'coalhearth') ok("plugin.json name = 'coalhearth'"); else fail(`plugin.json name = '${am.name}' (want 'coalhearth')`);
  const ah = JSON.parse(fs.readFileSync(path.join(repo, 'hooks.json'), 'utf8'));
  const realRepo = fs.realpathSync.native(repo);
  const live = { PreInvocation: 0, PostToolUse: 0 }; // handlers on ENABLED named hooks: the pair
  let handlers = 0;
  for (const [hookName, spec] of Object.entries(ah)) {
    if (!isObj(spec)) { fail(`hooks.json ${hookName}: not an object`); continue; }
    let enabled = true;
    if ('enabled' in spec) {
      if (typeof spec.enabled !== 'boolean') fail(`hooks.json ${hookName}: enabled is '${spec.enabled}' (want true or false)`);
      else if (spec.enabled === false) { fail(`hooks.json ${hookName}: the hook is disabled (enabled: false), so AG loads none of its handlers`); enabled = false; }
    }
    for (const [event, entries] of Object.entries(spec)) {
      if (event === 'enabled') continue;
      if (!AG_EVENTS.includes(event)) { fail(`hooks.json ${hookName}.${event} is not one of AG's five events`); continue; }
      const label = `${hookName}.${event}`;
      if (!Array.isArray(entries)) { fail(`hooks.json ${label}: not an array`); continue; }
      for (const entry of entries) {
        let hs = [entry];
        if (AG_GROUPED.includes(event)) {
          if (!isObj(entry) || typeof entry.matcher !== 'string') { fail(`hooks.json ${label}: a group needs a matcher string`); continue; }
          if (!Array.isArray(entry.hooks)) { fail(`hooks.json ${label}: a group needs a hooks array`); continue; }
          hs = entry.hooks;
        }
        for (const h of hs) {
          if (!isObj(h)) { fail(`hooks.json ${label}: an entry is not a handler object`); continue; }
          handlers++;
          const parts = String(h.command || '').split(' ');
          const script = parts[1];
          if (h.type !== 'command') fail(`hooks.json ${event}: handler type '${h.type}' (AG supports only command)`);
          else if (!(Number.isInteger(h.timeout) && h.timeout > 0 && h.timeout <= 30)) fail(`hooks.json ${event}: timeout '${h.timeout}' (want an integer 1-30, AG's default is 30)`);
          else if (parts[0] !== 'node' || !script || path.isAbsolute(script)) fail(`hooks.json ${event}: command '${h.command}' is not 'node <path relative to hooks.json>'`);
          else if (script.split('/').includes('..') || script.includes('\\')) fail(`hooks.json ${event}: command path '${script}' has a '..' segment or a backslash separator (AG runs the command through sh -c from the folder holding hooks.json; a path that goes up and back in names the folder, which differs on the clone, the dist and an install)`);
          else if (leaves(path.relative(repo, path.resolve(repo, script)))) fail(`hooks.json ${event}: ${script} is outside the plugin folder (AG runs the command from the folder holding hooks.json, and on an install that path does not exist)`);
          else if (!fs.existsSync(path.resolve(repo, script))) fail(`hooks.json ${event}: ${script} does not exist (the command names a missing adapter)`);
          else if (leaves(path.relative(realRepo, fs.realpathSync.native(path.resolve(repo, script))))) fail(`hooks.json ${event}: ${script} resolves through a link to outside the plugin folder`);
          else { ok(`hooks.json ${event} -> ${script}`); if (enabled && event in live) live[event]++; }
        }
      }
    }
  }
  for (const event of Object.keys(live)) if (!live[event]) fail(`hooks.json: no ${event} handler on an enabled hook (the product is the pair: the resume block and the journal)`);
  if (handlers === 0) fail('hooks.json declares no handler');
} catch (e) { fail(`Antigravity plugin: ${e.message}`); }

console.log('marketplace.json:');
try {
  const mj = JSON.parse(fs.readFileSync(path.join(repo, '.claude-plugin', 'marketplace.json'), 'utf8'));
  if (mj.plugins?.[0]?.source === './plugin') ok('marketplace.json points at ./plugin');
  else fail(`marketplace.json plugins[0].source = '${mj.plugins?.[0]?.source}' (want './plugin')`);
} catch (e) { fail(`marketplace.json: ${e.message}`); }

console.log('description length cap (skills + commands):');
// Skill-listing description cap: gate at 1024 = cross-platform-safe (agentskills.io / agnix);
// CC's own listing truncation is 1536 chars combined description+when_to_use
// (code.claude.com/docs/en/skills, verified 2026-07-16). USER standard 2026-07-16: never exceed.
const DESC_CAP = 1024;
function frontmatterField(text, key) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const lines = m[1].split(/\r?\n/);
  const i = lines.findIndex((l) => l.startsWith(key + ':'));
  if (i === -1) return null;
  let v = lines[i].slice(key.length + 1).trim();
  if (/^[>|][-+]?$/.test(v)) {
    const parts = [];
    for (let j = i + 1; j < lines.length && /^\s+\S/.test(lines[j]); j++) parts.push(lines[j].trim());
    return parts.join(' ');
  }
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  return v;
}
// Dynamic scan (skills/*/SKILL.md for any dir that has one, commands/*.md) so a
// new skill/command is covered without editing this gate. CoalHearth ships no
// skills/ today (commands/ only) — the skills half is a no-op until one exists.
const descTargets = [];
const skillsDir = path.join(repo, 'skills');
if (fs.existsSync(skillsDir)) {
  for (const d of fs.readdirSync(skillsDir, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const smd = path.join(skillsDir, d.name, 'SKILL.md');
    if (fs.existsSync(smd)) descTargets.push([`skills/${d.name}/SKILL.md`, smd, true]);
  }
}
const commandsDir = path.join(repo, 'commands');
if (fs.existsSync(commandsDir)) {
  for (const f of fs.readdirSync(commandsDir)) {
    if (f.endsWith('.md')) descTargets.push([`commands/${f}`, path.join(commandsDir, f), false]);
  }
}
for (const [label, p, isSkill] of descTargets) {
  try {
    const text = fs.readFileSync(p, 'utf8');
    const len = (frontmatterField(text, 'description') || '').length + (frontmatterField(text, 'when_to_use') || '').length;
    if (isSkill && len === 0) fail(`${label}: frontmatter description missing/unparsed`);
    else if (len > DESC_CAP) fail(`${label}: description+when_to_use ${len} chars exceeds the ${DESC_CAP}-char cap`);
    else ok(`${label}: ${len} chars (cap ${DESC_CAP})`);
  } catch (e) { fail(`${label} description check: ${e.message}`); }
}

console.log('plugin.json own description:');
// board #64: the description-cap gate above (skills/*/SKILL.md + commands/*.md
// frontmatter) never read .claude-plugin/plugin.json's OWN description field — the
// string a marketplace/plugin listing actually renders. CoalLedger shipped one at
// 1067 chars, over the 1024 cap, and only a human eye caught it. plugin.json is plain
// JSON, not YAML frontmatter, so this reads the field directly rather than through
// frontmatterField; DESC_CAP is the SAME constant declared above, never redefined.
// BOM-strip matches this file's OWN existing idiom (charCodeAt(0)===0xFEFF, used twice
// already at the config-schema and version-pin checks below) rather than introducing a
// second BOM-strip shape into one file -- a deliberate, named divergence from the
// exemplar's separate BOM_RE regex constant.
{
  const pluginJsonPath = path.join(repo, '.claude-plugin', 'plugin.json');
  try {
    let raw = fs.readFileSync(pluginJsonPath, 'utf8');
    if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1);
    const d = JSON.parse(raw).description;
    // A truthy NON-STRING description (123, {}, ['a']) must fail loud, not silently
    // read as 0 chars and pass -- the exact hole a CoalBoard sibling found in the
    // shipped exemplar's `typeof===string?len:0` shape (0 > DESC_CAP is always false).
    if (d === undefined || d === null || d === '') fail('.claude-plugin/plugin.json: description missing');
    else if (typeof d !== 'string') fail(`.claude-plugin/plugin.json: description is not a string (got ${typeof d})`);
    else if (d.length > DESC_CAP) fail(`.claude-plugin/plugin.json: description ${d.length} chars exceeds the ${DESC_CAP}-char cap`);
    else ok(`.claude-plugin/plugin.json: ${d.length} chars (cap ${DESC_CAP})`);
  } catch (e) { fail(`.claude-plugin/plugin.json description check: ${e.message}`); }
}

console.log('config (factory vs schema):');
try {
  // Read through the bounded reader: an over-sized or link-supplied factory config is a named FAIL, never an unbounded read.
  const got = readRepoText(path.join(repo, 'platform-configs', '.coalhearth.json'), repo, MAX_CONFIG_BYTES);
  if (got.text === null) throw new Error(`cannot be read safely (${got.why}); the bound is ${MAX_CONFIG_BYTES} bytes`);
  let c = got.text;
  if (c.charCodeAt(0) === 0xFEFF) c = c.slice(1);
  const cfg = JSON.parse(stripJsonc(c));
  const errors = validateConfig(cfg);
  if (!errors.length) ok('factory .coalhearth.json valid against schema');
  else errors.forEach(fail);
} catch (e) { fail(`factory config: ${e.message}`); }

// config-key drift (CWK-060): every config key NAMED on a user-facing surface must RESOLVE
// in config-schema.mjs, or be declared. Born from a flock class — four sibling rooms shipped
// ship-text naming a key their schema did not carry, invisible to every gate any of us had.
//
// SCOPE DERIVATION, stated rather than implied (AGENTS.md, THE MEASUREMENT'S OWN FOURTH
// TENSE). WALKED, so a new file is covered the day it lands: commands/*.md (readdir). CHOSEN
// by decision, so a new one is NOT covered until someone adds it here: the five root/shipped
// docs and the config template. What is deliberately NOT reached, and why, is enumerated in
// config-keys.mjs's own surface list with the measurement behind each exclusion. A clean run
// is coverage of THOSE surfaces only — never of every surface this room ships.
console.log('config keys:');
try {
  const { checkConfigKeys } = await import(pathToFileURL(path.join(repo, 'scripts', 'lib', 'config-keys.mjs')).href);
  const { CONFIG_SCHEMA } = await import(pathToFileURL(path.join(repo, 'scripts', 'lib', 'config-schema.mjs')).href);
  const { DEFAULT_SURFACE_PLAN } = await import(pathToFileURL(path.join(repo, 'scripts', 'lib', 'pointer-check.mjs')).href);
  // NAME the intended surfaces; let the checker report what it could not read. A caller that
  // existsSync-filters first hides its own scope gap — the silent narrowing this gate exists
  // to catch, committed by the gate's own wiring.
  const { named, template, mdFiles } = shipText(DEFAULT_SURFACE_PLAN);
  const { findings, coverage } = checkConfigKeys({
    schema: CONFIG_SCHEMA,
    mdFiles,
    // Hand-named surfaces FAIL when unreadable; `cmdMd` is readdir-derived and cannot go
    // stale, so it is deliberately absent from this list.
    namedSurfaces: [...named, template],
    templateFiles: [template],
    keyTables: [{ file: 'README.md', heading: 'Configure' }],
    read: (f) => fs.readFileSync(path.join(repo, f), 'utf8'),
  });
  // PER-LOCATOR COVERAGE EVERY RUN — a number a reader can sanity-check against the files is
  // the only defence against a locator that silently found nothing and reported clean.
  console.log('  --   coverage: ' + coverage);
  const hard = findings.filter((f) => f.level !== 'SKIP');
  for (const f of findings) {
    if (f.level === 'SKIP') console.log('  --   ' + f.msg);
    else fail(f.msg);
  }
  // The pass line is QUALIFIED when the gate has declared blind spots: an unqualified "every
  // config key resolves" would be false while a declared key is read and discarded.
  const blindSkips = findings.filter((f) => f.level === 'SKIP' && f.msg.startsWith('blind to'));
  const scope = blindSkips.length ? 'every REACHABLE config key' : 'every config key';
  if (hard.length === 0) ok(`${scope} named across ${mdFiles.length} doc + 1 template surface resolves in the schema`);
} catch (e) { fail(`config-key drift check crashed: ${e.message}`); }

// pointer drift (CWK-075): every PATH this repo's ship-text points at must resolve to a
// TRACKED file. Three states, not two — tracked is silent, GITIGNORED and existing-but-
// UNTRACKED both FAIL, because from any other machine "gitignored" and "does not exist" are
// indistinguishable and such a citation was never durable.
//
// SURFACE SET: pointer-check.mjs's own DEFAULT_SURFACE_PLAN — the SAME plan the config-key
// gate's shipText() projects a doc-only view of, ~15 lines up (CWK-090 fix 3). This gate
// additionally walks the plan's `comments`/`hash-comments` rows (scripts/bin/lib source
// comments, .githooks/) and its one `historyOnly` row (CHANGELOG.md) — a WIDER surface set
// than the config-key gate's by design, stated here rather than left to look like the
// drifted-list class CWK-075's own INSPECT LOW-3 was written against: config keys are not a
// question script comments or published history can meaningfully answer, so the two gates'
// sets diverging on THOSE rows is not the silent-drift failure that invariant guards against.
// The fs primitives below are shared by TWO gates -- the pointer-drift gate (next) and the git-spawn
// census (CWK-136, after it). They sit at module scope, plain fs/path with no scripts/lib import, so
// both walk the tree with the SAME code rather than the census growing a second, divergent walk.
// io PRIMITIVES for collectSurfaces() -- plain fs/path, no scripts/lib import, so these
// are safe as ordinary functions rather than needing the dynamic-import treatment
// node/runtime.md 1 reserves for local libs.
const walkMd = (dir, out = []) => {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkMd(p, out);
    else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
};
const walkSrc = (dir, keep, out = []) => {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkSrc(p, keep, out);
    else if (keep(e.name)) out.push(p);
  }
  return out;
};
const relToRepo = (p) => path.relative(repo, p).split(path.sep).join('/');
const commentLines = (src) => src.split('\n').filter((l) => /^\s*(\/\/|\*)/.test(l)).join('\n');
const hashComments = (src) => src.split('\n').filter((l) => /^\s*#/.test(l)).join('\n');
const readOrNull = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };

console.log('pointer drift:');
try {
  const { checkPointers, deriveCandidateRoots, applyCheckIgnoreProbe, collectSurfaces, DEFAULT_SURFACE_PLAN, isGitTimeout } = await import(pathToFileURL(path.join(repo, 'scripts', 'lib', 'pointer-check.mjs')).href);
  const { projectConfigCandidates } = await import(pathToFileURL(path.join(repo, 'scripts', 'lib', 'config-load.mjs')).href);
  const { execFileSync, spawnSync } = await import('node:child_process');
  const os = await import('node:os');
  // CWK-133: this gate runs under .githooks/pre-commit, i.e. as a git-hook child, where a linked
  // worktree exports an absolute GIT_DIR that overrides cwd. Both git spawns below take a CLEAN env
  // (whole GIT_* family stripped, ceiling at the repo's parent) -- never process.env.
  const { gitEnv } = await import('./lib/git-env.mjs'); // a plain literal beside this file: the canon census reads that spelling as the room helper, not a computed path
  const REPO_GIT_ENV = gitEnv(path.dirname(repo));

  // GIT IS AN OPTIONAL ENHANCEMENT, NEVER A RUNTIME REQUIREMENT (no-external-assumption).
  // This gate's whole question is "reachable from a CLONE", which only git can answer, so
  // without it the honest answer is a NAMED SKIP -- never a FAIL (that would redden a
  // non-git user's gate over a question nobody can ask there) and never a silent pass.
  // Surfaced by this room's own verify.test.mjs, whose sandbox is a plain directory copy
  // with no .git -- the same fixture that caught the config-key gate's scope gap.
  let trackedList = null;
  let gitWhy = '';
  let gitTimedOut = false; // r35a L6: a deadline is a FAILURE, named as a timeout, never "not a git repository"
  try {
    // stderr is SWALLOWED, not inherited: without this, `fatal: not a git repository` prints
    // above the gate's own line and reads as a crash rather than a degrade (INSPECT LOW-2).
    // r34-FIXBACK2 LOW-3, class-first (scripts/lib/link-check.mjs carried the same defect and
    // fixed it first, per the reviewer's own instruction to fix this room's twin the same
    // way): `-z` (NUL-separated, no C-quoting) -- plain `git ls-files` C-quotes a non-ASCII
    // path under the default-on `core.quotepath`, so a Thai-named tracked file would round-
    // trip here as the literal 8-character octal-escaped string, never matching its own real
    // path.
    trackedList = execFileSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: REPO_GIT_ENV, timeout: 120000 /* T-29tl-5 (r35a): a git child carries a deadline */ }).split('\0').filter(Boolean);
  } catch (e) {
    // NAME THE CAUSE THE PROBE ACTUALLY DETERMINED (INSPECT LOW-1). The first wording said
    // "git is unavailable" for both cases; measured in this room's own fixture -- a plain
    // directory copy with git ON PATH -- git was present and the truth was "not a git repo".
    // Keyed on e.code per node/runtime.md 7 (error.code is stable, error.message is not).
    gitTimedOut = isGitTimeout(e);
    gitWhy = gitTimedOut ? 'git ls-files did not finish within its deadline' : e && e.code === 'ENOENT'
      ? 'git is not installed here'
      : 'this directory is not a git repository';
    trackedList = null;
  }
  if (trackedList === null && gitTimedOut) {
    fail(`pointer drift NOT CHECKED: ${gitWhy} (120 s) -- the check did not run`);
  } else if (trackedList === null) {
    console.log(`  --   pointer drift NOT CHECKED: ${gitWhy}, and "reachable from a clone" is a question only git can answer`);
  } else {
  const tracked = new Set(trackedList);
  const trackedDirs = new Set();
  for (const f of tracked) { const p = f.split('/'); for (let i = 1; i < p.length; i++) trackedDirs.add(p.slice(0, i).join('/')); }

  // CONFIG HOMES, DERIVED from this room's own candidate order rather than enumerated, so
  // the set cannot rot the day that order changes. UNCHANGED by CWK-079 (already derived,
  // not disk-listed) -- the defect this port closes was ignoredRoots, not agentHomes.
  const agentHomes = new Set();
  for (const c of projectConfigCandidates(repo, os.homedir())) {
    const r = path.relative(repo, c).split(path.sep).join('/');
    if (!r || r.startsWith('..') || path.isAbsolute(r) || !r.includes('/')) continue;
    const first = r.split('/')[0];
    if (first.startsWith('.') && first.length > 1) agentHomes.add(first);
  }

  // ourRoots stays disk-derived — a DIFFERENT question ("which top-level names belong to
  // THIS repo, for scope purposes") than ignoredRoots' ("which cited roots does .gitignore
  // match"). CWK-079 closes the latter's existence-dependence; ourRoots' own disk read is not
  // the defect this ticket names.
  const topAll = fs.readdirSync(repo, { withFileTypes: true }).map((e) => e.name).filter((n) => n !== '.git');
  const ourRoots = new Set(topAll);
  for (const f of tracked) ourRoots.add(f.split('/')[0]);

  // CWK-090 fix 3: the surface list is now DATA (DEFAULT_SURFACE_PLAN, pointer-check.mjs),
  // collected here with THIS room's own fs IO -- adopted rather than narrowed (see the block
  // header above and the plan's own module comment for the measured residue that made
  // adoption safe: every "unresolved" comment citation is an agent or vendor home).
  const surfaces = collectSurfaces(repo, DEFAULT_SURFACE_PLAN, {
    join: path.join, walkMd, walkSrc, read: readOrNull, rel: relToRepo, commentLines, hashComments,
  });

  // CWK-079 — IGNORED ROOTS, PATTERN-BASED, EXISTENCE-INDEPENDENT. Replaces the disk-derived
  // shape (`fs.readdirSync(repo)` over what THIS machine happens to hold), which was DEAD CODE
  // on a clean clone: a clone carries no gitignored files by definition, so that branch ran at
  // ZERO for every user and every CI leg. Discovery lives in pointer-check.mjs's
  // deriveCandidateRoots; the check-ignore CALL and its fail-open-or-populate logic live in
  // applyCheckIgnoreProbe, DI'd with `runCheckIgnore` so a WIRING mutation here (not only a
  // classifier mutation inside pointer-check.mjs) has something to redden (CWK-090 fix 1).
  const { candidateRoots, toProbe, homesHeldOut } = deriveCandidateRoots({ surfaces, agentHomes });
  const ignoredRoots = new Set();
  // PROBE SUFFIX (CWK-090 fix 2, main's ruling): a path UNDER the root, never the bare
  // `root + '/'` -- see applyCheckIgnoreProbe's own comment (pointer-check.mjs) for the
  // CRLF-fixture false-match this replaces.
  const PROBE_SUFFIX = '/.pointer-check-probe';
  applyCheckIgnoreProbe({
    toProbe, PROBE_SUFFIX, ignoredRoots, fail,
    runCheckIgnore: (input) => spawnSync('git', ['check-ignore', '--stdin'], { cwd: repo, encoding: 'utf8', input, env: REPO_GIT_ENV, timeout: 120000 /* T-29tl-5 (r35a): a git child carries a deadline */ }),
  });

  // CHANGELOG.md NOW CARRIES `historyOnly: true` (DEFAULT_SURFACE_PLAN, CWK-090 fix 3) --
  // checkPointers binds it to the gitignored-root check only, never the ordinary resolve
  // check: published history is never fixed forward, but a gitignored citation was never
  // correct on any day, even the day the entry was written.
  const findings = checkPointers({
    surfaces,
    ourRoots,
    ignoredRoots,
    agentHomes,
    hasEntry: (relDir, name) => { try { return fs.existsSync(path.join(repo, relDir, name)); } catch { return false; } },
    resolve: (p) => (tracked.has(p) || trackedDirs.has(p) ? 'tracked'
      : fs.existsSync(path.join(repo, p)) ? 'untracked' : 'missing'),
  });

  // PRINT the derived enumeration, CITED and PROBED as separate numbers — each means exactly
  // one thing. CITED = distinct first segments that survived shape-discovery from ship-text.
  // PROBED = CITED minus agent homes, the ones actually put to git check-ignore.
  // INSPECT LOW-2: "N of M held out" read as if M-N were a LEAK. Reworded so the
  // denominator cannot be misread -- homesHeldOut is CITED-and-excluded, never a shortfall
  // against the known agent-home count (an agent home never cited owes nothing here).
  console.log(`  --   gitignored-root citations: ${candidateRoots.size} distinct shape-qualified first segment(s) cited, ${toProbe.length} probed through one git check-ignore call (${homesHeldOut} agent-home root(s) cited and held out, of ${agentHomes.size} known) — ${ignoredRoots.size} gitignored`);
  const hardP = findings.filter((f) => f.level !== 'SKIP');
  for (const f of findings) {
    if (f.level === 'SKIP') console.log('  --   ' + f.msg);
    else fail(f.msg);
  }
  if (!hardP.length) ok(`every path this repo points at from ${surfaces.length} surface(s) (${findings.checked} in-scope citations) resolves to a TRACKED file — sections and symbols are NOT checked, see scripts/lib/pointer-check.mjs`);
  }
} catch (e) { fail(`pointer drift check crashed: ${e.message}`); }

// git-spawn census (CWK-136; the CANON census since 09a): every git child this room ships or tests must take its environment from gitEnv() or from an allowlist of named keys,
// and from nothing else. Presence of an env: key is not safety -- env: process.env has one, and hands a linked-worktree hook's absolute GIT_DIR straight to the child (CWK-133).
// The rule is scripts/lib/git-env-census.mjs, adopted by blob id from the org canon; the room's pins (the byte-equal carriers it cannot route through gitEnv()) and the walk live in
// scripts/lib/git-env-pins.mjs, and a pin that no longer matches its file is a failure here (it must not outlive its bytes).
//
// ENUMERATION: the ROOTS are the pointer gate's own DEFAULT_SURFACE_PLAN `comments` rows (scripts, bin, lib -- so a code root added to that plan is censused the day it lands). Every
// .mjs/.cjs/.js under them is read, tests included: the census is about SPAWNS, and the fixtures are where the class lives.
console.log('git-spawn census:');
try {
  const { scanGitSpawns } = await import(pathToFileURL(path.join(repo, 'scripts', 'lib', 'git-env-census.mjs')).href);
  const { GIT_ENV_PINS, collectCensusFiles, stalePins } = await import(pathToFileURL(path.join(repo, 'scripts', 'lib', 'git-env-pins.mjs')).href);
  const { DEFAULT_SURFACE_PLAN } = await import(pathToFileURL(path.join(repo, 'scripts', 'lib', 'pointer-check.mjs')).href);
  const roots = DEFAULT_SURFACE_PLAN.filter((row) => row.kind === 'comments').map((row) => row.root);
  const files = collectCensusFiles(repo, roots);
  if (!roots.length || !files.length) fail(`census walked ${files.length} file(s) from ${roots.length} root(s) -- an empty walk proves nothing`);
  else {
    const r = scanGitSpawns(files, GIT_ENV_PINS);
    for (const msg of r.findings) fail(msg);
    const stale = stalePins(files, GIT_ENV_PINS);
    for (const msg of stale) fail(msg);
    if (!r.findings.length && !stale.length) {
      // The line states what the instrument PRODUCED: the spawns it counted and read safe, and the files a blob-pinned row holds out (named), never a blanket claim (R8 FIXBACK M1, the r29 class).
      const held = r.exempted ? `, ${r.exempted} file(s) held out by a pinned blob (${GIT_ENV_PINS.map((p) => p.rel).join(', ')})` : '';
      ok(`${r.calls} git spawn(s) across ${r.files} file(s) (roots: ${roots.join(', ')}): ${r.safe} read safe (gitEnv() or an allowlist of named keys)${held}`);
    }
  }
} catch (e) { fail(`git-spawn census crashed: ${e.message}`); }

console.log('libs (import check):');
for (const lib of ['config-schema.mjs', 'config-load.mjs', 'jsonc.mjs', 'git-env.mjs', 'git-env-census.mjs']) {
  try { await import(pathToFileURL(path.join(repo, 'scripts', 'lib', lib)).href); ok(`${lib} imports`); }
  catch (e) { fail(`${lib}: ${e.message}`); }
}

console.log('plugin/ dist (the clean CC plugin vs source SSoT):');
try {
  const { checkDist } = await import(pathToFileURL(path.join(repo, 'scripts', 'build-plugin.mjs')).href);
  const drift = checkDist();
  if (!drift.length) ok('plugin/ matches source (bin + lib + config + hooks + commands + manifest); nothing else leaked');
  else for (const d of drift) fail(d);
} catch (e) { fail(`plugin/ dist check: ${e.message}`); }

// the plugin folder's README (plugin/README.md, built from plugin-src/README.md) carries the directory minimum of 40 words.
// A missing copy is named by the dist check above, so this only counts a copy that exists.
try {
  const README_MIN_WORDS = 40;
  const readmeDist = path.join(repo, 'plugin', 'README.md');
  if (fs.existsSync(readmeDist)) {
    const words = fs.readFileSync(readmeDist, 'utf8').split(/\s+/).filter(Boolean).length;
    if (words < README_MIN_WORDS) fail(`plugin/README.md is ${words} words (the directory minimum is ${README_MIN_WORDS})`);
    else ok(`plugin/README.md: ${words} words (minimum ${README_MIN_WORDS})`);
  }
} catch (e) { fail(`plugin/README.md word count: ${e.message}`); }

console.log('version pins (.github/ISSUE_TEMPLATE):');
// Mirrors CoalMine's checkVersionPins (scripts-quality.md doc-transition gate): any
// issue-template line carrying a `version-pin:` marker must quote the CURRENT
// plugin.json version. The regex accepts a pre-release suffix — a strict x.y.z once
// rejected a beta tag at release time (SKILL-REPO-PATTERN Layer 4).
try {
  let pjRaw = fs.readFileSync(path.join(repo, '.claude-plugin', 'plugin.json'), 'utf8');
  if (pjRaw.charCodeAt(0) === 0xFEFF) pjRaw = pjRaw.slice(1);
  const version = JSON.parse(pjRaw).version;
  const tplDir = path.join(repo, '.github', 'ISSUE_TEMPLATE');
  let pins = 0;
  for (const name of fs.readdirSync(tplDir).filter((f) => /\.ya?ml$/.test(f))) {
    const lines = fs.readFileSync(path.join(tplDir, name), 'utf8').replace(/\r\n/g, '\n').split('\n');
    lines.forEach((line, i) => {
      if (!line.includes('version-pin:')) return;
      pins++;
      const m = line.match(/v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/);
      if (!m) fail(`${name}:${i + 1} is marked version-pin but has no vX.Y.Z to check`);
      else if (m[1] !== version) fail(`${name}:${i + 1} pins v${m[1]} but plugin.json is v${version} — bump the pin`);
      else ok(`${name}:${i + 1} pin matches v${version}`);
    });
  }
  if (!pins) fail('no version-pin marker found in .github/ISSUE_TEMPLATE (the bug-report placeholder must carry one)');
} catch (e) { fail(`version pins: ${e.message}`); }

console.log(fails ? `\nVERIFY: FAIL (${fails})` : '\nVERIFY: PASS');
// CWK-071: process.exit() forces the process to exit before pending stdout writes flush
// (node/runtime.md 7); process.exitCode + a natural exit gets the same fail-loud non-zero
// exit this gate has always needed, without that risk. No runtime truncation of this line
// was ever reproduced here -- the mechanism is real, applying it to this CLI gate is a
// reading, not a settled ruling (per the order's own framing).
process.exitCode = fails ? 1 : 0;
