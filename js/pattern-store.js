// Shared by index.html and pattern.html.
// Supports selectable 2x2 (11x11 cm), 3x3 (14x14 cm), and 5x5 (20x20 cm) grids.
import { COLORS, BOX, VALID_BOX_GRIDS, STORAGE_KEY } from './config.js';

const mkGrid = (n, fn) => Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => fn(r, c)));

export function defaultPatternFor(grid = BOX.grid) {
  const n = VALID_BOX_GRIDS.includes(grid) ? grid : BOX.grid;
  if (n === 2) {
    return [
      ['red',   'blue'],
      ['green', 'purple'],
    ];
  }
  if (n === 3) {
    return [
      ['red',   'blue',   'red'],
      ['green', 'purple', 'green'],
      ['red',   'blue',   'red'],
    ];
  }
  return [
    ['red',   'blue',   'red',    'blue',   'red'],
    ['green', 'purple', 'green',  'purple', 'green'],
    ['red',   'blue',   'purple', 'blue',   'red'],
    ['green', 'purple', 'green',  'purple', 'green'],
    ['red',   'blue',   'red',    'blue',   'red'],
  ];
}

export const DEFAULT_PATTERN = defaultPatternFor(BOX.grid);

export function isValidPattern(p) {
  return Array.isArray(p) && VALID_BOX_GRIDS.includes(p.length) && p.every(row =>
    Array.isArray(row) && row.length === p.length && row.every(c => c === null || COLORS.includes(c)));
}

export function clonePattern(p) { return p.map(r => r.slice()); }

export function loadPattern(storage = globalThis.localStorage) {
  try {
    const raw = storage && storage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (isValidPattern(p)) return p;
    }
  } catch { /* fall through */ }
  return clonePattern(DEFAULT_PATTERN);
}

export function savePattern(p, storage = globalThis.localStorage) {
  if (!isValidPattern(p)) throw new Error('Invalid pattern');
  storage.setItem(STORAGE_KEY, JSON.stringify(p));
}

export function onPatternChange(cb) {
  addEventListener('storage', e => { if (e.key === STORAGE_KEY) cb(loadPattern()); });
}

export function countColors(p) {
  const n = { red: 0, blue: 0, green: 0, purple: 0 };
  for (const row of p) for (const c of row) if (c) n[c]++;
  return n;
}

export function presetsFor(grid = BOX.grid) {
  const n = VALID_BOX_GRIDS.includes(grid) ? grid : BOX.grid;
  return {
    'Checkerboard': mkGrid(n, (r, c) => (r + c) % 2 === 0 ? 'red' : 'blue'),
    'Four colours': defaultPatternFor(n),
    'Rows by colour': mkGrid(n, r => COLORS[r % COLORS.length]),
    'Columns': mkGrid(n, (_, c) => COLORS[c % COLORS.length]),
    'Diagonal': mkGrid(n, (r, c) => (r === c ? 'purple' : r < c ? 'red' : 'blue')),
    'All empty': mkGrid(n, () => null),
  };
}

export const PRESETS = presetsFor(BOX.grid);

export function randomPattern(rng = Math.random, grid = BOX.grid) {
  const n = VALID_BOX_GRIDS.includes(grid) ? grid : BOX.grid;
  return mkGrid(n, () => COLORS[Math.floor(rng() * 4)]);
}
