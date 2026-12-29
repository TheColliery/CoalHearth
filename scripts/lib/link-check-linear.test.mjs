// The link reader stays fast on hostile input: a test measures its time at a fixed size, against one named bound, and shows the
// same measurement goes red on a quadratic stand-in. The reader is the canon's links(); its own ordinary-link forms are the
// canon's link-check.test.mjs, so this file holds the cost only.
//
// The clock is read here on purpose. The bound is the margin the numbers below leave, not a timing claim about this box:
// the reader is far under it, and the stand-in is far over it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { links } from './link-check.mjs';

// Measured here on 2026-12-29 (Node 26.15.1, Windows, a busy box), in two runs: links() on all ten shapes at HOSTILE_CHARS took
// 0.49 to 0.51 s in total (the first test below). The quadratic stand-in took 2.8 to 3.7 s at STAND_IN_CHARS, which scales to
// about 45 to 60 s at HOSTILE_CHARS. BOUND_MS sits between the two: about ten times the whole reader run, about a ninth to a
// twelfth of the scaled stand-in.
const HOSTILE_CHARS = 160000;
const STAND_IN_CHARS = 40000;
const BOUND_MS = 5000;

// Every shape is exactly HOSTILE_CHARS characters long.
const fill = (unit) => unit.repeat(Math.ceil(HOSTILE_CHARS / unit.length)).slice(0, HOSTILE_CHARS);
const open = (prefix) => (prefix + 'x'.repeat(HOSTILE_CHARS)).slice(0, HOSTILE_CHARS);
const SHAPES = {
  'the unclosed "[" run': fill('['),
  'the "[](" run, with no ")" anywhere': fill('[]('),
  'the "[a](" run, with no ")" anywhere': fill('[a]('),
  'nested brackets that never close': fill('[[a]('),
  'many closed links': fill('[a](b) '),
  'a title that never closes': open('[](a "'),
  'a white space run after a target that does not close': open('[](a' + ' '.repeat(HOSTILE_CHARS)),
  'a title that closes without ")" after every start': fill('[](a "t"x'),
  'a single-quoted title that never closes': open("[](a '"),
  'an angle-bracket destination that never closes': open('[](<'),
};

const elapsedMs = (run) => { const t0 = performance.now(); run(); return performance.now() - t0; };

test(`links() finishes every hostile shape of ${HOSTILE_CHARS} characters inside ${BOUND_MS} ms`, () => {
  for (const [name, text] of Object.entries(SHAPES)) {
    assert.equal(text.length, HOSTILE_CHARS, name);
    const ms = elapsedMs(() => links(text));
    assert.ok(ms < BOUND_MS, `${name}: ${Math.round(ms)} ms for ${HOSTILE_CHARS} characters, bound ${BOUND_MS} ms`);
  }
});

// A quadratic stand-in, the shape the previous pattern had: every '[' rescans to the next ']' or line end. It is timed at the
// smaller STAND_IN_CHARS; its time, scaled by the square of the size ratio, must be over BOUND_MS at HOSTILE_CHARS. If it is not,
// the measurement cannot tell a quadratic reader from a linear one, and the test goes red.
function previousShape(text) {
  const n = text.length;
  let steps = 0;
  for (let p = 0; p < n; p++) {
    steps++;
    if (text[p] !== '[') continue;
    let j = p + 1;
    while (j < n && text[j] !== ']' && text[j] !== '\n') { steps++; j++; }
  }
  return steps;
}

test(`the timing bound goes red on a quadratic stand-in: ${STAND_IN_CHARS} characters, scaled to ${HOSTILE_CHARS}, is over ${BOUND_MS} ms`, () => {
  const ms = elapsedMs(() => previousShape('['.repeat(STAND_IN_CHARS)));
  const scaled = ms * (HOSTILE_CHARS / STAND_IN_CHARS) ** 2;
  assert.ok(scaled > BOUND_MS, `the stand-in scales to ${Math.round(scaled)} ms, which does not exceed the bound: the witness could not catch a quadratic reader`);
});

test('links() reads an ordinary link, a picture and a titled link, each once', () => {
  assert.deepEqual(links('see [docs](./a.md) and ![logo](./img/b.png) and [t](./c.md "a title")').map((l) => l.to), ['./a.md', './img/b.png', './c.md']);
});
