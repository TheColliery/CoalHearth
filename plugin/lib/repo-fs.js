// CWK-137 (R14): the read and write primitives for every file a cloned repo can plant. The class, from
// CoalMine v3.20.2: an unbounded read (a FIFO hangs the hook, /dev/zero allocates until the process dies, a
// multi-gigabyte file does the same slowly) and a write that follows a link out of the project.
//
// READ -- readRepoBytes / readRepoText / readRepoFileBounded. The order is load-bearing:
//   1. lstat kind gate BEFORE any open. A regular file proceeds. Under a root, a symlink proceeds only when its
//      realpath.native lies inside the root's realpath.native, in the entry's OWN folder (CWK2-026, see repoEntryInfo),
//      AND it resolves to a regular file. A FIFO, device, socket, directory, or an escaping/other-folder/dangling/
//      looping link is decided without opening anything.
//   2. open(O_RDONLY | O_NONBLOCK) (0 where the flag does not exist: Windows), so a FIFO swapped in after the lstat
//      still cannot block.
//   3. fstat the OPENED fd: regular file again, then the size bound. Over the bound = SKIPPED, never truncated: a
//      truncated config would parse as malformed and a truncated journal would resume the wrong state.
//   4. read at most the fstat'd size.
// `root` null = no containment: the user's OWN home files (the global config, the update stamp) are legitimately
// symlinked by dotfile managers, but they still get the kind gate and the bound, because /dev/zero there is still
// a hang. RESIDUAL, named: a regular file swapped in between the lstat and the open may lie outside the root. The fd check
// compares the opened file's device and inode with the identity taken from the name AFTER the folder walk (T-76, T-82) and then
// reads a bounded regular file, so a file swapped in is REFUSED, never read. A FOLDER in the chain swapped out and back in with
// exact timing is not closed (T-82, stated at the open in readRepoBytes). O_NONBLOCK guards a FIFO swapped in that window (the
// kind gate masks it everywhere else), which no deterministic test reaches -- the one mutation row that survives by design.
// An inode of 0 on either side skips the inode compare (see sameEntry).
//
// WRITE -- writeTempExclusive, the journal temp file (see the function): a link planted at the pid-named temp used to be
// written THROUGH.
//
// The bounds, measured 2026-10-03 over every repo under source/repos (36,953 files): the largest real
// `.coalhearth.json` is 1,189 B (the shipped commented template), the largest journal 7,000 B, the largest
// AGENTS.md 183,871 B (the umbrella constitution), and no `task.md` exists. MAX_CONFIG_BYTES is ~880x the largest
// config; MAX_JOURNAL_BYTES ~600x the largest journal (modifiedFiles accumulates, so it needs the room: ~40,000
// distinct paths at ~100 B); MAX_DOC_BYTES ~23x the largest governance file. MAX_STAMP_BYTES holds a millisecond
// timestamp (13 digits) with ~75x room.
// Keep this file the ONE implementation: the ESM CLI side (scripts/lib/repo-fs.mjs) re-exports it, never copies it.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { decodeText } = require('./read-text.cjs');

const MAX_CONFIG_BYTES = 1024 * 1024;
const MAX_JOURNAL_BYTES = 4 * 1024 * 1024;
const MAX_DOC_BYTES = 4 * 1024 * 1024;
const MAX_STAMP_BYTES = 1024;
const REPO_READ_FLAGS = fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0);

function isContained(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

// CWK2-037 (15b5, the E2-4 class; hooks-safety.md section 6 row 10; node/runtime.md section 4: an allowlist pins the LITERAL expected location). A junction (Windows) or directory symlink (POSIX)
// planted at a PARENT folder of a project file (`.claude`, `.claude/coal`) leaves the file itself lstat-ing as a plain file, so the symlink test on the entry never ran and the read (or the write)
// followed the link to another folder INSIDE the project. FOLDER PIN, by lstat per component, never by comparing a realpath with a hand-joined string (case and 8.3 short names are VOLUME
// properties, so a string compare would refuse a legitimate `.Claude` or pass a wrong one): every component between `root` and the entry's own folder must be a real directory. A link at any
// of them is refused, wherever it points, a target inside the project included. `root` itself is NOT walked: a project opened through a linked path still reads its own files. Node reports a
// Windows junction as a symbolic link (measured 2026-10-15, CoalLedger 9f48634), so one lstat test covers both kinds. Returns { ok: true } for a plain chain, { ok: false, link } naming the
// first link, or { ok: false, why } for a path that is not lexically under the root or a component that cannot be lstat-ed (fail CLOSED, never a throw). A component that does not exist ends
// the walk as plain: nothing below a missing folder can redirect anything (the write guard asks this BEFORE it creates the folders). Residual, named: the check and the later open are two
// steps, so a link swapped in between is not caught here (the fd check in readRepoBytes also compares device and inode with the identity taken after this walk, T-76/T-82). ENTRY-LEVEL RULE (CWK2-026, 18h; it was the looser 'anywhere inside the root' rule until then, the exemplar's stricter one not adopted): under a root, a file symlink at the entry is honoured only when its
// target's realpath lies in the entry's OWN folder, path.dirname(realpath(entry)) === realpath(path.dirname(entry)), both sides through realpathSync.native. Every other link is refused, wherever it points,
// a file in another folder of the project included: a config name that quietly hands another folder's file to the reader is the entry-level twin of the folder-chain link above. The common same-folder link
// (AGENTS.md -> CLAUDE.md at the root) is kept. The write is unchanged: it replaces the link (temp + rename), never writes through it. root null (the user's own home files) follows links as before.
function folderChain(p, root) {
  const rel = path.relative(path.resolve(root), path.resolve(p));
  if (rel === '' || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return { ok: false, why: 'outside' };
  let cur = path.resolve(root);
  for (const part of rel.split(path.sep).slice(0, -1)) {
    cur = path.join(cur, part);
    let st;
    try { st = fs.lstatSync(cur); } catch (e) { return e && (e.code === 'ENOENT' || e.code === 'ENOTDIR') ? { ok: true } : { ok: false, why: 'error' }; }
    if (st.isSymbolicLink()) return { ok: false, link: cur };
  }
  return { ok: true };
}
// T-76 (r29ni T): the identity a reader compares. `opened` is the fstat of the handle, `checked` the stat taken by NAME before the open; both bigint.
// The device and the inode must both match. An inode of 0 on either side is a filesystem that does not report one: the inode compare is skipped
// there (the name check's old behaviour), and that is stated here, not claimed as closed. The device compare always applies.
function sameEntry(opened, checked) {
  if (opened.dev !== checked.dev) return false;
  if (opened.ino === 0n || checked.ino === 0n) return true;
  return opened.ino === checked.ino;
}
// What `p` is, decided WITHOUT opening it: { kind: 'file' | 'dir' | 'absent' | 'refused' | 'error', code? }. A 'file' carries `expected`, the bigint
// stat the reader checks the opened handle against (the file's own lstat, or the followed stat of a link it honours).
function repoEntryInfo(p, root) {
  let lst;
  try { lst = fs.lstatSync(p, { bigint: true }); } catch (e) {
    const code = e && e.code;
    return { kind: code === 'ENOENT' || code === 'ENOTDIR' ? 'absent' : 'error', code };
  }
  if (root != null && !folderChain(p, root).ok) return { kind: 'refused' }; // CWK2-037: a link on the folder chain, wherever it points
  let realRoot = null;
  if (root != null) {
    try { realRoot = fs.realpathSync.native(root); } catch { return { kind: 'refused' }; } // an unresolvable root fails CLOSED
  }
  try {
    // ONE resolution of the name (r29nz, T-29nw-1): a link is resolved here, once, and the path the containment check admits is the path the
    // identity is taken from. The second resolution of the NAME this replaced (a statSync(p) after the check) could follow a link that was
    // re-pointed in between. A resolved path is not a link, so its lstat is the file that was admitted. `root` null resolves the same way.
    const realP = lst.isSymbolicLink() || realRoot !== null ? fs.realpathSync.native(p) : null;
    if (realRoot !== null) {
      if (!isContained(realP, realRoot)) return { kind: 'refused' };
      // CWK2-026: a link is honoured only in the entry's own folder (a plain file always is: its realpath's folder is its folder's realpath)
      if (lst.isSymbolicLink() && path.dirname(realP) !== fs.realpathSync.native(path.dirname(p))) return { kind: 'refused' };
    }
    // T-82 (r29nz): a plain file's identity is taken HERE, after the folder walk and the realpath check, not at the first lstat above (a folder
    // swapped out for that lstat and back in for the walk would carry the outside file's identity into the open). A link's is the lstat of the path admitted.
    const st = lst.isSymbolicLink() ? fs.lstatSync(realP, { bigint: true }) : fs.lstatSync(p, { bigint: true });
    if (st.isFile()) return { kind: 'file', expected: st };
    if (st.isDirectory()) return { kind: 'dir' };
    return { kind: 'refused' }; // not a regular file or directory: a FIFO, device or socket (or a link to one), decided with no open
  } catch (e) {
    return { kind: e && e.code === 'ENOENT' ? 'absent' : 'refused', code: e && e.code }; // a dangling link is absent; a loop is refused
  }
}

// The bytes of a regular file inside `root`, or { bytes: null, why }. why: 'absent' | 'dir' | 'refused' |
// 'too-large' | 'denied' (EACCES/EPERM) | 'error' (any other fs error: a race, an exotic code).
function readRepoBytes(file, root, maxBytes) {
  const info = repoEntryInfo(file, root);
  if (info.kind === 'absent') return { bytes: null, why: 'absent' };
  if (info.kind === 'dir') return { bytes: null, why: 'dir' };
  if (info.kind === 'error') return { bytes: null, why: info.code === 'EACCES' || info.code === 'EPERM' ? 'denied' : 'error' };
  if (info.kind !== 'file') return { bytes: null, why: 'refused' };
  let fd;
  try {
    // T-82 (r29nz), the limit stated at the open: the name was checked (the folder walk, the realpath, the identity) BEFORE this open, and the
    // compare below catches a swapped FILE, not every folder swap. A folder in the chain swapped out and back in with exact timing between the
    // check and this open can still hand the reader another file. No Node call closes that on Windows or macOS (/proc/self/fd names the file on
    // Linux only; not built here, see the T-82 study).
    fd = fs.openSync(file, REPO_READ_FLAGS);
    const st = fs.fstatSync(fd, { bigint: true });
    if (!sameEntry(st, info.expected)) return { bytes: null, why: 'refused' }; // T-76: the opened file is the one checked by name, or it is refused
    if (!st.isFile()) return { bytes: null, why: 'refused' };
    const size = Number(st.size);
    if (size > maxBytes) return { bytes: null, why: 'too-large' };
    // A short read is read ONCE more; a second short read refuses with `changed`, so a cut file never reads as a smaller one.
    let buf = readWhole(fd, size);
    if (buf === null) buf = readWhole(fd, size);
    if (buf === null) return { bytes: null, why: 'changed' };
    return { bytes: buf, why: null };
  } catch (e) {
    const code = e && e.code;
    return { bytes: null, why: code === 'EACCES' || code === 'EPERM' ? 'denied' : code === 'ENOENT' ? 'absent' : 'error' };
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* best-effort */ } }
  }
}
// `size` bytes read from the start of an open descriptor, or null when the file gave fewer.
function readWhole(fd, size) {
  const buf = Buffer.alloc(size);
  let got = 0;
  while (got < size) {
    const n = fs.readSync(fd, buf, got, size - got, got);
    if (n === 0) break;
    got += n;
  }
  return got === size ? buf : null;
}
// The text of a file, through the one decoder (lib/read-text.cjs): a UTF-8 mark is taken off, and bytes that are not UTF-8 text
// refuse with `why` (utf-16, nul-byte, not-utf-8) instead of coming back as replacement characters.
function readRepoText(file, root, maxBytes) {
  const r = readRepoBytes(file, root, maxBytes);
  if (r.bytes === null) return { text: null, why: r.why };
  const d = decodeText(r.bytes);
  return { text: d.text, why: d.why };
}
// The common caller: the text, or null for anything that is not a readable, in-bound regular file of UTF-8 text.
function readRepoFileBounded(file, root, maxBytes) {
  return readRepoText(file, root, maxBytes).text;
}

// WRITE -- the temp is `<target>.<random>.tmp`, created exclusive (`wx`: it never opens an existing entry, a link included),
// so the bytes land in a fresh regular file and the rename the caller makes replaces the directory entry. A name taken by
// something else is a FAILURE, thrown to the caller's fail-silent path, never removed: a name this call did not make is not its to delete.
// The helper returns the temp it created, so the
// caller's cleanup runs only for a temp this call made. If the create succeeded and the write then failed, the partial
// file is this call's own and is removed here.
function writeTempExclusive(target, content) {
  // A NAMED DIVERGENCE from Phoenix #8 ("No random IDs"). The temp name is random because a predictable name is the
  // planted-name hazard this function closes. Phoenix #8's purpose holds: the name is transient and never output, so the
  // journal bytes and what the hooks print stay deterministic.
  const temp = `${target}.${crypto.randomBytes(8).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(temp, content, { encoding: 'utf8', flag: 'wx' });
  } catch (e) {
    if (!e || e.code !== 'EEXIST') { try { fs.rmSync(temp, { force: true }); } catch (_) { /* best-effort */ } }
    throw e;
  }
  return temp;
}

module.exports = {
  MAX_CONFIG_BYTES, MAX_JOURNAL_BYTES, MAX_DOC_BYTES, MAX_STAMP_BYTES, REPO_READ_FLAGS,
  isContained, folderChain, repoEntryInfo, sameEntry, readRepoBytes, readRepoText, readRepoFileBounded, writeTempExclusive,
};
