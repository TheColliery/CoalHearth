// One run of configure.mjs at a time on one config file. The lock is `<target>.lock`, created exclusive.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { readRepoBytesWithIdentity } from './repo-fs.mjs';
import { decodeText } from '../../lib/read-text.cjs';

const DEAD_MS = 60000; // longer than a run can hold it: the git probe alone may take 15 s
const WAIT_MS = 5000;
const POLL_MS = 25;
const TEXT_MAX_BYTES = 64;
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const nap = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, POLL_MS);

// A lock text this script writes: <pid>.<16 hex>. An empty file is ours too (a run that ended between the create and the write).
const OWN_LOCK_TEXT = /^\d+\.[0-9a-f]{16}$/;
function isOwnLockBytes(bytes) {
  if (bytes === null) return false;
  if (bytes.length === 0) return true;
  const d = decodeText(bytes, TEXT_MAX_BYTES);
  return d.why === null && OWN_LOCK_TEXT.test(d.text);
}

// { lock } when taken, or { why: 'held' } or { why: 'not ours' } or { why: <errno code> }. `lock.held()` and `lock.release()` go by the lock's own text.
export function takeConfigLock(target, { waitMs = WAIT_MS } = {}) {
  const file = target + '.lock';
  const token = `${process.pid}.${crypto.randomBytes(8).toString('hex')}`;
  const until = performance.now() + waitMs; // monotonic: a wall clock that steps never stretches the wait
  for (;;) {
    let fd = null;
    try {
      fd = fs.openSync(file, 'wx');
    } catch (e) {
      const code = (e && e.code) || 'error';
      if (code !== 'EEXIST' && code !== 'EPERM') return { why: code };
      let st = null;
      try { st = fs.lstatSync(file); } catch { /* it went away, or cannot be asked: the next turn decides */ }
      if (st && !st.isFile()) return { why: 'not a file' };
      if (st && st.isFile()) {
        // The text and the age come from ONE read of the file, so a lock another run takes between the look and this read cannot pass as dead.
        const got = readRepoBytesWithIdentity(file, null, TEXT_MAX_BYTES);
        if (got.why === 'absent') continue; // it went away between the look and the read: go round again
        if (got.why === 'too-large') return { why: 'not ours' }; // longer than any lock text this script writes
        if (got.identity && Math.abs(Date.now() - got.identity.mtimeMs) > DEAD_MS) {
          if (!isOwnLockBytes(got.bytes)) return { why: 'not ours' };
          // Two runs that find the same dead lock in the same instant can both take it; the look at the lock just before the write catches all but a moment of that.
          try { fs.rmSync(file, { force: true }); continue; } catch { /* wait it out */ }
        }
      }
      if (performance.now() >= until) return { why: st || code === 'EEXIST' ? 'held' : code };
      nap();
      continue;
    }
    try {
      for (let at = 0; at < token.length;) at += fs.writeSync(fd, token.slice(at)); // one call may write only a part
      fs.closeSync(fd); // some disks report a failed write only here
    } catch (e) {
      try { fs.closeSync(fd); } catch { /* closed already */ }
      try { if (fs.lstatSync(file).isFile()) fs.rmSync(file, { force: true }); } catch { /* nothing more to remove */ }
      return { why: (e && e.code) || 'error' };
    }
    break;
  }
  // The work under the lock is synchronous, so a handler never runs inside it: it only keeps a signal from ending the run with the lock left behind.
  const ignore = () => {};
  for (const s of SIGNALS) process.on(s, ignore);
  const held = () => {
    const got = readRepoBytesWithIdentity(file, null, TEXT_MAX_BYTES);
    return got.bytes !== null && decodeText(got.bytes, TEXT_MAX_BYTES).text === token;
  };
  return {
    lock: {
      file, held,
      release() {
        for (const s of SIGNALS) process.removeListener(s, ignore);
        try { if (held()) fs.rmSync(file, { force: true }); } catch { /* it counts as dead after DEAD_MS */ }
      },
    },
  };
}
