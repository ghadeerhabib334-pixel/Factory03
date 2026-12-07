import { COLORS, COLOR_HEX, TRAY_COUNT, BOX_FORMATS, VALID_BOX_GRIDS, boxSpec } from './config.js';
import {
  loadPattern, savePattern, clonePattern, countColors, defaultPatternFor, presetsFor, randomPattern,
} from './pattern-store.js';
import { bindThemeToggle } from './theme.js';

const $ = id => document.getElementById(id);
bindThemeToggle($('btnTheme'));
const colorCSS = c => '#' + COLOR_HEX[c].toString(16).padStart(6, '0');

let pattern = loadPattern();
let brush = 'red';

function renderSizeSelector() {
  const wrap = $('sizeSelector');
  if (!wrap) return;
  wrap.innerHTML = '';
  const curGrid = pattern.length;
  for (const g of VALID_BOX_GRIDS) {
    const spec = BOX_FORMATS[g];
    const b = document.createElement('button');
    b.className = 'pal-btn' + (curGrid === g ? ' on' : '');
    b.textContent = spec.label;
    b.addEventListener('click', () => {
      if (pattern.length === g) return;
      pattern = defaultPatternFor(g);
      $('saveMsg').textContent = '';
      renderSizeSelector();
      renderGrid();
      renderSummary();
      renderPresets();
    });
    wrap.appendChild(b);
  }
}

function renderPalette() {
  const wrap = $('palette');
  wrap.innerHTML = '';
  const items = [
    ...COLORS.map(c => ({ id: c, label: c[0].toUpperCase() + c.slice(1), color: colorCSS(c) })),
    { id: null, label: 'Empty slot', color: 'var(--empty-cell)' },
  ];
  for (const it of items) {
    const b = document.createElement('button');
    b.className = 'pal-btn' + (brush === it.id ? ' on' : '');
    b.innerHTML = `<i class="dot" style="background:${it.color};border:1px solid #475569"></i>${it.label}`;
    b.addEventListener('click', () => { brush = it.id; renderPalette(); });
    wrap.appendChild(b);
  }
}

function renderGrid() {
  const wrap = $('grid');
  wrap.innerHTML = '';
  const N = pattern.length;
  const spec = boxSpec(N);
  wrap.style.gridTemplateColumns = `repeat(${N}, 1fr)`;
  if ($('gridTitle')) $('gridTitle').textContent = `${N}×${N} (${spec.size / 10}×${spec.size / 10} cm)`;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const val = pattern[r][c];
    const cell = document.createElement('div');
    cell.className = 'box-cell';
    cell.innerHTML = val
      ? `<div class="choc-disc" style="background:${colorCSS(val)}"></div><div class="cell-coord">(${r + 1},${c + 1}) · ${val}</div>`
      : `<div class="dim" style="font-size:12px">empty</div><div class="cell-coord">(${r + 1},${c + 1})</div>`;
    cell.addEventListener('click', () => {
      pattern[r][c] = brush;
      $('saveMsg').textContent = '';
      renderGrid();
      renderSummary();
    });
    cell.addEventListener('contextmenu', e => {
      e.preventDefault();
      pattern[r][c] = null;
      $('saveMsg').textContent = '';
      renderGrid();
      renderSummary();
    });
    wrap.appendChild(cell);
  }
}

function renderSummary() {
  const N = pattern.length;
  const counts = countColors(pattern);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const sum = $('summary');
  sum.innerHTML = COLORS.map(c => `
    <span><i class="dot" style="background:${colorCSS(c)};margin-right:6px"></i>${c[0].toUpperCase() + c.slice(1)}</span>
    <span class="mono">${counts[c]} pcs <span class="dim">(tray ${TRAY_COUNT.min}–${TRAY_COUNT.max})</span></span>
  `).join('') + `<span><b>Total filled</b></span><span class="mono"><b>${total} / ${N * N}</b></span>`;

  $('warn').textContent = '';
}

function renderPresets() {
  const wrap = $('patternPresets');
  wrap.innerHTML = '';
  const N = pattern.length;
  for (const [name, p] of Object.entries(presetsFor(N))) {
    const b = document.createElement('button');
    b.textContent = name;
    b.addEventListener('click', () => {
      pattern = clonePattern(p);
      $('saveMsg').textContent = '';
      renderGrid();
      renderSummary();
    });
    wrap.appendChild(b);
  }
  const rnd = document.createElement('button');
  rnd.textContent = 'Random mix';
  rnd.addEventListener('click', () => {
    pattern = randomPattern(Math.random, N);
    $('saveMsg').textContent = '';
    renderGrid();
    renderSummary();
  });
  wrap.appendChild(rnd);
}

$('btnSave').addEventListener('click', () => {
  savePattern(pattern);
  const N = pattern.length;
  const spec = boxSpec(N);
  $('saveMsg').textContent = `Saved ${N}×${N} (${spec.size / 10}×${spec.size / 10} cm) pattern! Applied to the station.`;
});

renderSizeSelector();
renderPalette();
renderGrid();
renderSummary();
renderPresets();
