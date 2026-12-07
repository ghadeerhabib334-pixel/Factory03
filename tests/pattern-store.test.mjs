import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPattern, savePattern, DEFAULT_PATTERN, defaultPatternFor, presetsFor, isValidPattern, countColors } from '../js/pattern-store.js';

function mem() { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), m }; }

test('save/load roundtrip across 2x2, 3x3, and 5x5 box formats', () => {
  const s = mem();
  for (const g of [2, 3, 5]) {
    const p = defaultPatternFor(g);
    assert.equal(p.length, g);
    assert.equal(isValidPattern(p), true);
    savePattern(p, s);
    assert.deepEqual(loadPattern(s), p);
    const pr = presetsFor(g);
    assert.equal(pr['Checkerboard'].length, g);
  }
  // Unsupported grid size (e.g. 4x4) is rejected
  const bad4 = Array.from({ length: 4 }, () => Array(4).fill('red'));
  assert.equal(isValidPattern(bad4), false);
});

test('invalid data falls back to default', () => {
  const s = mem();
  s.setItem('chocoPattern', '{bad json');
  assert.deepEqual(loadPattern(s), DEFAULT_PATTERN);
  s.setItem('chocoPattern', JSON.stringify([['pink']]));
  assert.deepEqual(loadPattern(s), DEFAULT_PATTERN);
  assert.throws(() => savePattern([['x']], s));
  assert.equal(isValidPattern(DEFAULT_PATTERN), true);
});

test('countColors', () => {
  assert.deepEqual(countColors(DEFAULT_PATTERN), { red: 8, blue: 6, green: 6, purple: 5 });
});
