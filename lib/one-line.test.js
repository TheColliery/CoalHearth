// The one cleaner for untrusted text that a hook prints, and the cut it shares with the journal.
// Run: node --test lib/one-line.test.js
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { oneLine, clip } = require('./one-line.js');
const { deriveOutcome } = require('./journal-step.js');

const lone = (s) => Array.from(s).some((c) => c.length === 1 && c.charCodeAt(0) >= 0xd800 && c.charCodeAt(0) <= 0xdfff);
const EMOJI = String.fromCodePoint(0x1f600);

test('every control character and line separator becomes one space', () => {
  const sep = String.fromCharCode(10, 13, 9, 0, 0x7f, 0x85, 0x2028, 0x2029);
  assert.strictEqual(oneLine(sep + 'a' + sep + 'b' + sep, 100), 'a b');
  assert.strictEqual(oneLine(undefined, 10), '');
  assert.strictEqual(oneLine(7, 10), '7');
});

test('a long value is cut at the cap and marked', () => {
  assert.strictEqual(oneLine('abcdef', 3), 'abc' + String.fromCharCode(0x2026));
  assert.strictEqual(oneLine('abc', 3), 'abc');
});

test('the cut never leaves half a surrogate pair', () => {
  assert.strictEqual(clip('ab' + EMOJI + 'c', 3), 'ab');
  assert.strictEqual(clip('ab' + EMOJI + 'c', 4), 'ab' + EMOJI);
  assert.ok(!lone(oneLine('a' + EMOJI, 2)));
});

test('an outcome cut at its cap holds no half character', () => {
  const out = deriveOutcome({ summary: 'a'.repeat(299) + EMOJI + 'tail' });
  assert.ok(!lone(out), JSON.stringify(out.slice(-4)));
});
