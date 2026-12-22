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

// { lock } when taken, or { why: 'held' } or { why: <errno code> }. `lock.held()` and `lock.release()` go by the lock's own text.
export function takeConfigLock(target, { waitMs = WAIT_MS } = {}) {
  const file = target + '.lock';
  const token = `${process.pid}.${crypto.randomBytes(8).toString('hex')}`;
  const until = performance.now() + waitMs; // monotonic: a wall clock that steps never stretches the wait
  for (;;) {
    try {
      fs.writeFileSync(file, token, { flag: 'wx' });
      break;
    } catch (e) {
      const code = (e && e.code) || 'error';
      if (code !== 'EEXIST' && code !== 'EPERM') return { why: code };
      let st = null;
      try { st = fs.lstatSync(file); } catch { /* it went away, or cannot be asked: the next turn decides */ }
      if (st && !st.isFile()) return { why: 'not a file' };
      if (st && st.isFile() && Math.abs(Date.now() - st.mtimeMs) > DEAD_MS) { try { fs.rmSync(file, { force: true }); continue; } catch { /* wait it out */ } }
      if (performance.now() >= until) return { why: st || code === 'EEXIST' ? 'held' : code };
      nap();
    }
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
