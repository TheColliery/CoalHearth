// The one cleaner for untrusted text a hook prints (CJS, builtins only): control characters and line
// separators become a space, so a value cannot start a line of its own, and the text is cut at a cap.
'use strict';

// Built from code points so no raw control byte ever sits in this file.
const C = String.fromCharCode;
const BREAKS = new RegExp('[' + C(0) + '-' + C(0x1f) + C(0x7f) + '-' + C(0x9f) + C(0x2028, 0x2029) + ']+', 'g');

// The first `max` UTF-16 units of `s`, never ending on the first half of a surrogate pair.
function clip(s, max) {
  if (s.length <= max) return s;
  const last = s.charCodeAt(max - 1);
  return s.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

// A value that cannot be made text (an object with a broken toString) reads as an empty one: it never throws.
function asText(value) {
  try { return value == null ? '' : String(value); } catch { return ''; }
}

function oneLine(value, max) {
  const flat = asText(value).replace(BREAKS, ' ').trim();
  return flat.length > max ? clip(flat, max) + C(0x2026) : flat;
}

module.exports = { oneLine, clip };
