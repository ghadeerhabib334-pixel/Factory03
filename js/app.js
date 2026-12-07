import { COLORS, COLOR_HEX, ROBOTS, CONVEYOR, BOX, boxSpec, BOX_STORE, BOX_CLAMP } from './config.js';
import { loadPattern, savePattern, onPatternChange, clonePattern, defaultPatternFor, presetsFor } from './pattern-store.js';
import { buildCycle, stateAt, fullTrays, fullSingleTray, cloneTrays, countTrayStock, canDisableRobot } from './sequencer.js';
import { conveyorSlotX, isConveyorFull, stepConveyorBoxes } from './box-handling-logic.js';
import { StationScene, CAMERA_PRESETS } from './scene.js';
import { bindThemeToggle, onThemeChange } from './theme.js';
import { audio } from './audio.js';

const $ = id => document.getElementById(id);

const canvas = $('c3d');
const scene = new StationScene(canvas, {
  onPointerLockChange: locked => {
    if (!locked && scene.isHumanView()) {
      setHumanView(false);
    } else {
      updateHumanViewUI(locked);
    }
  },
});
const initialTheme = bindThemeToggle($('btnTheme'));
scene.setTheme(initialTheme);
onThemeChange(theme => scene.setTheme(theme));

// State
let activePattern = loadPattern();
let pendingPattern = null;
let trays = fullTrays();
const robotEnabled = Object.fromEntries(ROBOTS.map(r => [r.id, true]));
const robotVisible = Object.fromEntries(ROBOTS.map(r => [r.id, true]));
let activeBoxPreFilled = [];
let activeBoxAccumTime = 0;
let cycle = buildCycle(activePattern, trays);
let t = 0;
let mode = 'idle'; // 'idle' | 'filling' | 'boxFull' | 'swapping' | 'storeEmpty'
let playing = false;
let resumeAfterSwap = false;
let speed = 1;
let boxesDone = 0;
let coins = 0;
let boxStock = BOX_STORE.capacity;
let activeBoxPresent = true;
let autoSwap = true;
let autoSwapTimer = -1;
let swapElapsed = 0;
let swapDuration = BOX_CLAMP.swapDuration;
let swapCommitted = false;
let swapHasNextBox = true;
let swapRefillLift = false;
let airView = true;
let showWorkspace = false;
let cabinetDoorVisible = true;
let cabinetDoorOpen = false;
let eStop = false;
let selectedPart = null;
let lastLoggedEventIdx = -1;
const runLog = [];
const completedHistory = [];
const conveyorBoxes = []; // { num, x, targetX, grid }
let conveyorPaused = false;
let resumePlayingAfterConveyor = false;

function colorCSS(c) {
  return c ? '#' + COLOR_HEX[c].toString(16).padStart(6, '0') : 'var(--empty-cell)';
}

function addLog(robot, text, warn = false, timeStr = null) {
  const ts = timeStr ?? `Box #${boxesDone + 1} · ${t.toFixed(2)}s`;
  runLog.push({ ts, robot, text, warn });
  if (runLog.length > 300) runLog.shift();
  renderLog();
}

function enabledRobotIds() {
  return ROBOTS.filter(r => robotEnabled[r.id]).map(r => r.id);
}

function ensureRobotsForPattern(pattern) {
  const needed = new Set(pattern.flat().filter(Boolean));
  for (const c of needed) {
    const hasOwner = ROBOTS.some(r => robotEnabled[r.id] && r.colors.includes(c));
    if (!hasOwner) {
      const first = ROBOTS.find(r => r.colors.includes(c));
      if (first) {
        robotEnabled[first.id] = true;
        addLog('-', `Auto-enabled ${first.id} because active pattern uses ${c} chocolates.`);
      }
    }
  }
}

function filledGridFromCycle(cyc) {
  const N = cyc.grid || cyc.pattern.length;
  const grid = Array.from({ length: N }, () => Array(N).fill(null));
  for (const p of (cyc.preFilled || [])) grid[p.slot.r][p.slot.c] = p.color;
  for (const p of cyc.pieces) grid[p.slot.r][p.slot.c] = p.color;
  return grid;
}

function recordCompletedBox(grid, cycleDuration, instantSlot = false) {
  boxesDone++;
  $('boxesDone').textContent = String(boxesDone);
  const startX = instantSlot ? conveyorSlotX(conveyorBoxes.length) : 0;
  conveyorBoxes.push({ num: boxesDone, x: startX, targetX: conveyorSlotX(conveyorBoxes.length), grid });
  scene.addConveyorBox(boxesDone, grid, startX);
  const count = grid.flat().filter(Boolean).length;
  const now = new Date();
  const timeStr = now.toTimeString().slice(0, 8);
  completedHistory.push({ num: boxesDone, grid, count, cycleDuration, timeStr });
  renderBoxesTab();
  updateStoreUI();
}

function renderMiniPattern() {
  const el = $('miniPattern');
  el.innerHTML = '';
  const N = activePattern.length;
  const px = N === 5 ? 11 : N === 3 ? 16 : 22;
  el.style.gridTemplateColumns = `repeat(${N}, ${px}px)`;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const d = document.createElement('div');
    d.className = 'mini-cell';
    d.style.background = colorCSS(activePattern[r][c]);
    el.appendChild(d);
  }
  if ($('boxGrid')) $('boxGrid').value = String((pendingPattern || activePattern).length);
}

function renderBoxesTab() {
  const el = $('tab-boxes');
  if (!completedHistory.length) {
    el.innerHTML = `<p class="dim">Completed boxes appear here and ride the 3D output conveyor belt. Machine pauses if > ${CONVEYOR.maxBeforePause} boxes accumulate.</p>`;
    return;
  }
  el.innerHTML = completedHistory.slice().reverse().map(b => {
    const N = b.grid.length;
    const spec = boxSpec(N);
    const px = N === 5 ? 11 : N === 3 ? 15 : 20;
    const cells = b.grid.flat().map(c => `<div class="mini-cell" style="background:${colorCSS(c)}"></div>`).join('');
    const counts = { red: 0, blue: 0, green: 0, purple: 0 };
    for (const c of b.grid.flat()) if (c) counts[c]++;
    const summary = COLORS.filter(c => counts[c]).map(c => `${counts[c]} ${c}`).join(' · ') || 'empty';
    return `
      <div class="box-hist-card">
        <div class="mini-grid" style="grid-template-columns:repeat(${N},${px}px)">${cells}</div>
        <div class="box-hist-meta">
          <b>Box #${b.num} <span class="dim" style="font-weight:400">${N}×${N} (${b.count}/${N * N} pcs · ${spec.size / 10}×${spec.size / 10} cm)</span></b>
          <div class="dim" style="font-size:11px">${summary}</div>
          <div class="dim mono" style="font-size:11px">${b.timeStr} · ${b.cycleDuration.toFixed(1)}s cycle</div>
        </div>
      </div>`;
  }).join('');
}

function renderSequence() {
  const el = $('tab-seq');
  el.innerHTML = cycle.events.map((ev, i) => `
    <div class="seq-item" data-i="${i}">
      <span class="mono dim">${ev.t.toFixed(2)}s</span>
      <span class="tag-r">${ev.robot}</span>
      <span>${ev.text}</span>
    </div>
  `).join('');
  el.querySelectorAll('.seq-item').forEach(node => {
    node.addEventListener('click', () => {
      if (mode === 'swapping') return;
      const ev = cycle.events[+node.dataset.i];
      seekTo(ev.t);
    });
  });
}

function highlightSequence() {
  let idx = 0;
  for (let i = 0; i < cycle.events.length; i++) {
    if (cycle.events[i].t <= t + 1e-4) idx = i;
  }
  const nodes = $('tab-seq').children;
  for (let i = 0; i < nodes.length; i++) nodes[i].classList.toggle('now', i === idx);
  const cur = cycle.events[idx];
  $('stepName').textContent = cur ? `${cur.robot !== '-' ? cur.robot + ': ' : ''}${cur.text}` : 'Ready';
}

function renderLog() {
  const el = $('tab-log');
  el.innerHTML = runLog.slice().reverse().map(e => `
    <div class="log-item${e.warn ? ' warn' : ''}">
      <span class="mono dim" style="white-space:nowrap">${e.ts}</span>
      <span class="tag-r">${e.robot}</span>
      <span>${e.text}</span>
    </div>
  `).join('');
}

function updateStoreUI() {
  if ($('coinsCount')) $('coinsCount').textContent = String(coins);
  if ($('boxStoreStock')) $('boxStoreStock').textContent = `${boxStock}/${BOX_STORE.capacity}`;
  if ($('conveyorCount')) {
    const n = conveyorBoxes.length;
    $('conveyorCount').textContent = `${n}/${CONVEYOR.maxBeforePause}`;
    $('conveyorCount').style.color = isConveyorFull(n) ? 'var(--warn)' : '';
  }
  if ($('btnMode')) {
    $('btnMode').textContent = autoSwap ? 'Mode: AUTO' : 'Mode: MANUAL';
    $('btnMode').classList.toggle('on', autoSwap);
  }
}

function updateBanner() {
  const pill = $('bannerPill');
  const txt = $('bannerText');
  const btnEst = $('btnEstop');
  btnEst.classList.toggle('latched', eStop);
  btnEst.textContent = eStop ? 'RELEASE E-STOP' : 'E-STOP';

  const N = activePattern.length;
  const spec = boxSpec(N);
  const boxLabel = `${N}×${N} (${spec.size / 10}×${spec.size / 10} cm)`;
  const pendingNote = pendingPattern ? ` (New ${pendingPattern.length}×${pendingPattern.length} pattern queued for next box.)` : '';
  if (eStop) {
    pill.className = 'pill err'; pill.textContent = 'E-STOP';
    txt.textContent = 'EMERGENCY STOP ACTIVE — Both servo drives (M1A, M1B) and vacuum pump VP1 cut. Click E-STOP (under 3D HMI or top-right) to release.';
  } else if (conveyorPaused) {
    pill.className = 'pill warn'; pill.textContent = 'Conveyor full';
    txt.textContent = `Auto-paused: ${conveyorBoxes.length} boxes on conveyor (> ${CONVEYOR.maxBeforePause}). Click rotating coins on the belt until ≤ ${CONVEYOR.maxBeforePause} to resume automatically.`;
  } else if (mode === 'swapping') {
    pill.className = 'pill run'; pill.textContent = 'Swapping';
    txt.textContent = swapRefillLift
      ? `Pushing up next empty ${boxLabel} box from the under-table store and raising under-table Z barrier...`
      : `Lowering under-table Z barrier, pushing filled ${boxLabel} box onto conveyor belt, and lifting next empty box...`;
  } else if (mode === 'storeEmpty') {
    pill.className = 'pill warn'; pill.textContent = 'Store empty';
    txt.textContent = 'Under-table box store is empty (0/8). Click the ♻ symbol on the empty box opening to reload 8 boxes (-1 🪙).';
  } else if (mode === 'boxFull') {
    pill.className = cycle.missing.length ? 'pill warn' : 'pill ok';
    pill.textContent = cycle.missing.length ? 'Tray low' : 'Box full';
    txt.textContent = (cycle.missing.length
      ? 'Box cycle finished with empty slots (a tray ran out). Click ♻ on empty trays (-1 🪙) and tap REPLACE on the 3D HMI screen.'
      : autoSwap
        ? `${boxLabel} box is complete! AUTO mode will push it onto the conveyor and lift the next box...`
        : `${boxLabel} box is complete! Tap REPLACE on the 3D HMI screen (or switch mode to AUTO) to push it onto the conveyor.`) + pendingNote;
  } else if (playing) {
    pill.className = 'pill run'; pill.textContent = 'Running';
    txt.textContent = `Wall-mounted arm R1 sorting chocolates directly into the ${boxLabel} box (${autoSwap ? 'AUTO' : 'MANUAL'} mode).` + pendingNote;
  } else {
    pill.className = 'pill'; pill.textContent = 'Idle';
    txt.textContent = (t > 0 ? 'Paused. Press Play or scrub the timeline.' : `Press Play to start filling the ${boxLabel} box.`) + pendingNote;
  }
}

function hexCSS(hex) {
  return '#' + hex.toString(16).padStart(6, '0');
}

let robotsControlsBuilt = false;

function initRobotsTabControls() {
  if (robotsControlsBuilt) return;
  const tab = $('tab-robots');
  if (!tab) return;
  robotsControlsBuilt = true;
  tab.innerHTML = `
    <div id="robotsControls" class="card" style="padding:8px 10px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:12px">
        <span>Active: <b id="activeRobotCount">${ROBOTS.length}/${ROBOTS.length}</b></span>
        <span>Box cycle: <b id="robotCycleTime" class="mono">0.00 s</b></span>
      </div>
      <div style="display:flex;flex-direction:column;gap:5px">
        ${ROBOTS.map(def => `
          <div style="display:flex;align-items:center;gap:6px;font-size:12px">
            <i class="dot" style="background:${hexCSS(def.accent)}"></i>
            <b style="min-width:24px">${def.id}</b>
            <span class="dim" style="font-size:11px;flex:1">${def.ySign === 0 ? 'wall-mounted (all 4 trays)' : (def.ySign > 0 ? 'top half (all 4 trays)' : 'bottom half (all 4 trays)')}</span>
            <button id="btnRobOn-${def.id}" style="padding:2px 8px;font-size:11px">ON</button>
            <button id="btnRobVis-${def.id}" style="padding:2px 8px;font-size:11px">Hide</button>
          </div>
        `).join('')}
      </div>
    </div>
    <div id="robotsLive"></div>`;

  for (const def of ROBOTS) {
    $(`btnRobOn-${def.id}`).addEventListener('click', () => toggleRobotEnabled(def.id));
    $(`btnRobVis-${def.id}`).addEventListener('click', () => toggleRobotVisible(def.id));
  }
}

function updateRobotControlsUI() {
  initRobotsTabControls();
  const enabledList = enabledRobotIds();
  const enabledSet = new Set(enabledList);
  if ($('activeRobotCount')) $('activeRobotCount').textContent = `${enabledList.length}/${ROBOTS.length}`;
  if ($('robotCycleTime')) {
    const totalDur = activeBoxAccumTime + cycle.duration;
    $('robotCycleTime').textContent = `${totalDur.toFixed(2)} s`;
  }
  for (const def of ROBOTS) {
    const onBtn = $(`btnRobOn-${def.id}`);
    const visBtn = $(`btnRobVis-${def.id}`);
    if (onBtn) {
      const isOn = robotEnabled[def.id];
      const canTurnOff = isOn ? canDisableRobot(def.id, activePattern, enabledSet) : true;
      onBtn.textContent = isOn ? 'ON' : 'OFF';
      onBtn.classList.toggle('on', isOn);
      onBtn.disabled = isOn && !canTurnOff;
      onBtn.title = isOn && !canTurnOff
        ? `Cannot disable ${def.id}: at least one arm is required for the active pattern`
        : (isOn ? `Disable ${def.id} to compare 1-arm vs 2-arm box time` : `Enable ${def.id}`);
    }
    if (visBtn) {
      const isVis = robotVisible[def.id];
      visBtn.textContent = isVis ? 'Hide' : 'Show';
      visBtn.classList.toggle('on', !isVis);
      visBtn.title = isVis ? `Hide ${def.id} in 3D view` : `Show ${def.id} in 3D view`;
    }
  }
}

function toggleRobotEnabled(id) {
  const enabledSet = new Set(enabledRobotIds());
  if (robotEnabled[id] && !canDisableRobot(id, activePattern, enabledSet)) {
    addLog('-', `Cannot disable ${id}: at least one arm is required for the active pattern.`, true);
    return;
  }
  robotEnabled[id] = !robotEnabled[id];
  addLog('-', `${id} turned ${robotEnabled[id] ? 'ON' : 'OFF'} (${enabledRobotIds().length}/${ROBOTS.length} active robots).`);
  if (mode !== 'swapping') {
    if (t > 0 && mode !== 'boxFull') {
      const placedNow = cycle.pieces
        .filter(p => p.placeT <= t + 1e-4)
        .map(p => ({ id: p.id, color: p.color, slot: { ...p.slot } }));
      activeBoxPreFilled = [...activeBoxPreFilled, ...placedNow];
      activeBoxAccumTime += t;
      const pickedIds = new Set(cycle.pieces.filter(p => p.pickT <= t + 1e-4).map(p => p.id));
      for (const c of COLORS) {
        trays[c] = (cycle.traysBefore[c] || []).map(p => ({ ...p, present: p.present && !pickedIds.has(p.id) }));
      }
      rebuildCycle(false, activeBoxPreFilled);
    } else if (mode === 'idle' && t === 0) {
      rebuildCycle(false, activeBoxPreFilled);
    }
  }
  updateRobotControlsUI();
}

function toggleRobotVisible(id) {
  robotVisible[id] = !robotVisible[id];
  scene.setRobotVisible(id, robotVisible[id]);
  updateRobotControlsUI();
}

function updateRobotsPanel(st) {
  const tab = $('tab-robots');
  if (!tab.classList.contains('on')) return;
  initRobotsTabControls();
  const liveEl = $('robotsLive');
  if (!liveEl) return;
  const stockNow = {}, trayCap = {};
  for (const c of COLORS) {
    const list = cycle.traysBefore[c] || [];
    trayCap[c] = list.length;
    let n = list.filter(p => p.present).length;
    for (const p of st.pieces) if (p.color === c && p.where !== 'tray') n--;
    stockNow[c] = n;
  }
  const trayStrip = `
    <div class="card" style="padding:7px 10px">
      <div class="dim" style="font-size:11px;margin-bottom:4px">Tray stock (wall-mounted arm workspace)</div>
      <div style="display:flex;justify-content:space-between;gap:6px;font-size:12px" class="mono">
        ${COLORS.map(c => `<span><i class="dot" style="background:${colorCSS(c)};margin-right:4px"></i>${stockNow[c]}/${trayCap[c]}</span>`).join('')}
      </div>
    </div>`;
  liveEl.innerHTML = trayStrip + ROBOTS.map(def => {
    const s = st.robots[def.id];
    const isOn = robotEnabled[def.id];
    const io = (name, on, cls = 'on') => `<span class="io${on ? ' ' + cls : ''}">${name}</span>`;
    const targetBadge = !isOn
      ? `<span class="dim" style="margin-left:auto;font-weight:400;font-size:12px">OFF</span>`
      : s.color
        ? `<span style="margin-left:auto;font-weight:400;display:inline-flex;align-items:center;gap:4px;font-size:12px"><i class="dot" style="background:${colorCSS(s.color)}"></i>${s.color}</span>`
        : `<span class="dim" style="margin-left:auto;font-weight:400;font-size:12px">idle</span>`;
    return `
      <div class="card" style="${isOn ? '' : 'opacity:0.55'}">
        <h3><i class="dot" style="background:${hexCSS(def.accent)}"></i>${def.id} <span class="dim" style="font-weight:400;font-size:11px">${def.side} rail</span>${targetBadge}</h3>
        <div class="kv">
          <span>Step</span><span>${s.step}</span>
          <span>Carriages</span><span class="mono">x1=${s.x1.toFixed(0)}  x2=${s.x2.toFixed(0)} mm</span>
          <span>Tool tip</span><span class="mono">(${s.x.toFixed(0)}, ${s.y.toFixed(0)})  Z=${s.z.toFixed(0)} mm</span>
        </div>
        <div class="io-row">
          ${io('Y1 Z-cyl', s.Y1)}
          ${io('Y2 Vac', s.Y2, 'air')}
          ${io('Y3 Blow', s.Y3, 'blow')}
          ${io('S1 Up', s.S1)}
          ${io('S2 Dn', s.S2)}
          ${io('B1 Grip', s.B1, 'air')}
        </div>
      </div>`;
  }).join('');
}

function updatePartPanel(st) {
  const tab = $('tab-part');
  if (!selectedPart) return;
  const { info, robotId } = selectedPart;
  const live = info.live ? (robotId ? info.live(st.robots[robotId]) : info.live()) : '';
  tab.innerHTML = `
    <div class="card">
      <h3>${info.title}</h3>
      <p style="margin:6px 0">${info.text}</p>
      ${live ? `<div class="mono" style="padding:6px 8px;background:#101620;border-radius:5px;border:1px solid #2a364a;margin-top:6px">${live}</div>` : ''}
    </div>`;
}

function seekTo(newT) {
  t = Math.min(Math.max(newT, 0), cycle.duration);
  if (t >= cycle.duration - 1e-4) {
    mode = 'boxFull';
    playing = false;
    $('play').textContent = 'Play';
  } else if (mode === 'boxFull') {
    mode = playing ? 'filling' : 'idle';
  }
  updateTimelineUI();
  updateBanner();
  highlightSequence();
}

function updateTimelineUI() {
  $('scrub').value = cycle.duration > 0 ? Math.round((t / cycle.duration) * 1000) : 0;
  $('time').textContent = `${t.toFixed(2)} / ${cycle.duration.toFixed(2)} s`;
}

function rebuildCycle(resetLog = false, preFilled = activeBoxPreFilled) {
  ensureRobotsForPattern(activePattern);
  scene.setBoxGrid(activePattern.length);
  cycle = buildCycle(activePattern, trays, { enabledRobots: enabledRobotIds(), preFilled });
  t = 0;
  lastLoggedEventIdx = -1;
  if (resetLog) runLog.length = 0;
  renderMiniPattern();
  renderSequence();
  updateTimelineUI();
  highlightSequence();
  updateRobotControlsUI();
  updateBanner();
}

// Camera preset buttons + Human View toggle
const presetWrap = $('presets');
const btnHuman = document.createElement('button');
btnHuman.id = 'btnHumanView';
btnHuman.textContent = '🚶 Human View';
btnHuman.title = 'Walk around the factory at human eye height (WASD + Mouse, C/Shift = crouch, V = toggle)';
btnHuman.addEventListener('click', () => setHumanView(!scene.isHumanView()));
presetWrap.appendChild(btnHuman);

for (const name of Object.keys(CAMERA_PRESETS)) {
  const b = document.createElement('button');
  b.textContent = name;
  b.addEventListener('click', () => {
    scene.setCameraPreset(name);
    updateHumanViewUI(false);
  });
  presetWrap.appendChild(b);
}

function updateHumanViewUI(locked = scene.isPointerLocked()) {
  const hv = scene.isHumanView();
  btnHuman.classList.toggle('on', hv);
  $('crosshair')?.classList.toggle('on', hv);
  if (!hv) {
    $('interactPrompt')?.classList.remove('on');
    $('crosshair')?.classList.remove('hit');
  }
  const hint = $('hint');
  if (hint) {
    hint.textContent = hv
      ? (locked
          ? 'WASD = walk · C/Shift = crouch · Mouse = look · Click/E = interact · Esc = exit Human View'
          : 'Human View: Click scene to lock mouse look (or drag) · WASD = walk · C/Shift = crouch · E = interact · Esc = exit Human View')
      : 'drag = rotate, right-drag = pan, wheel = zoom, click = part info, space = play/pause, V = Human View';
  }
}

function setHumanView(enabled) {
  scene.setHumanView(enabled);
  updateHumanViewUI(false);
  if (enabled) {
    addLog('-', 'Entered Human View (WASD to walk, C/Shift to crouch, Click or E to interact).');
  }
}

if ($('btnSound')) {
  $('btnSound').addEventListener('click', () => {
    audio.setEnabled(!audio.enabled);
    $('btnSound').classList.toggle('on', audio.enabled);
    $('btnSound').textContent = audio.enabled ? '🔊 Sound' : '🔇 Muted';
  });
}

// Tabs
document.querySelectorAll('#tabs button').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#tabs button').forEach(b => b.classList.remove('on'));
    document.querySelectorAll('.tab').forEach(tb => tb.classList.remove('on'));
    btn.classList.add('on');
    $('tab-' + btn.dataset.tab).classList.add('on');
  });
});

// Side panel collapse/expand toggle
function setSideOpen(open) {
  const side = $('side');
  const btn = $('btnSideToggle');
  if (!side || !btn) return;
  side.classList.toggle('collapsed', !open);
  btn.textContent = open ? '»' : '«';
  btn.title = open ? 'Hide side panel' : 'Show side panel';
  btn.setAttribute('aria-expanded', String(open));
  scene.resize();
}
if ($('btnSideToggle')) {
  $('btnSideToggle').addEventListener('click', () => {
    setSideOpen($('side').classList.contains('collapsed'));
  });
}

// Optional header controls
if ($('tAir')) {
  $('tAir').addEventListener('click', e => {
    airView = !airView;
    e.currentTarget.classList.toggle('on', airView);
  });
}
if ($('tWork')) {
  $('tWork').addEventListener('click', e => {
    showWorkspace = !showWorkspace;
    e.currentTarget.classList.toggle('on', showWorkspace);
    scene.setWorkspaceVisible(showWorkspace);
  });
}
if ($('tDoor')) {
  $('tDoor').addEventListener('click', e => {
    cabinetDoorVisible = !cabinetDoorVisible;
    e.currentTarget.classList.toggle('on', !cabinetDoorVisible);
    e.currentTarget.textContent = cabinetDoorVisible ? 'Hide cabinet door' : 'Show cabinet door';
    scene.setCabinetDoorVisible(cabinetDoorVisible);
  });
}
if ($('explode')) {
  $('explode').addEventListener('input', e => scene.setExplode(parseFloat(e.target.value)));
}

function toggleEstop(source = 'Header') {
  eStop = !eStop;
  audio.playEstop(eStop);
  if (eStop) {
    playing = false;
    $('play').textContent = 'Play';
    addLog('-', `${source}: E-STOP LATCHED! Safe Torque Off (STO) on servo drives M1A/M1B & vacuum pump VP1 cut.`, true);
  } else {
    addLog('-', `${source}: E-STOP released. Drives & pumps ready.`);
  }
  updateBanner();
}
$('btnEstop').addEventListener('click', () => toggleEstop('Header'));

$('btnPattern').addEventListener('click', () => {
  window.open('./pattern.html', '_blank', 'noopener');
});

if ($('boxGrid')) {
  $('boxGrid').addEventListener('change', e => {
    const grid = parseInt(e.target.value, 10);
    const spec = boxSpec(grid);
    const nextPat = defaultPatternFor(spec.grid);
    try { savePattern(nextPat); } catch { /* ignore storage errors */ }
    if (mode === 'idle' && t === 0) {
      activePattern = nextPat;
      pendingPattern = null;
      rebuildCycle();
      addLog('-', `Switched box format to ${spec.label} (applied now).`);
    } else {
      pendingPattern = nextPat;
      addLog('-', `Box format ${spec.label} queued (will apply on the next box).`);
      updateBanner();
    }
  });
}

function currentTrayRemaining(color) {
  const st = stateAt(cycle, t);
  const list = cycle.traysBefore[color] || [];
  let rem = list.filter(p => p.present).length;
  for (const p of st.pieces) if (p.color === color && p.where !== 'tray') rem--;
  return rem;
}

function refillSingleTrayWithCoin(color, source = '3D ♻') {
  if (currentTrayRemaining(color) > 0) {
    addLog('-', `${source}: Cannot refill ${color.toUpperCase()} tray — tray is not empty!`, true);
    return false;
  }
  if (coins < 1) {
    addLog('-', `${source}: Need 1 🪙 to refill ${color.toUpperCase()} tray (click a rotating coin on the conveyor first!).`, true);
    return false;
  }
  coins -= 1;
  const fresh = fullSingleTray(color);
  const needsInCurrentBox = cycle.missing.some(m => m.color === color);

  if (needsInCurrentBox && activeBoxPresent && mode !== 'swapping') {
    const placedNow = cycle.pieces
      .filter(p => p.placeT <= t + 1e-4)
      .map(p => ({ id: p.id, color: p.color, slot: { ...p.slot } }));
    activeBoxPreFilled = [...activeBoxPreFilled, ...placedNow];
    activeBoxAccumTime += t;
    trays = cloneTrays(cycle.traysAfter);
    trays[color] = fresh;
    rebuildCycle(false, activeBoxPreFilled);
    if (!eStop && !conveyorPaused) {
      mode = 'filling';
      playing = true;
      resumeAfterSwap = autoSwap;
      $('play').textContent = 'Pause';
    }
    addLog('-', `${source}: Refilled ${color.toUpperCase()} tray (-1 🪙 → ${coins}) — automatically filling remaining ${color} slots in current box.`);
  } else {
    trays[color] = fresh;
    if (mode === 'idle' && t === 0) {
      rebuildCycle();
    } else {
      cycle.traysAfter[color] = fresh.map(p => ({ ...p }));
      const usedIds = new Set(cycle.pieces.filter(p => p.color === color).map(p => p.id));
      cycle.traysBefore[color] = fresh.map(p => (usedIds.has(p.id) ? { ...p, present: false } : { ...p }));
    }
    addLog('-', `${source}: Refilled ${color.toUpperCase()} tray with ${fresh.length} chocolates (-1 🪙 → ${coins}).`);
  }
  updateStoreUI();
  updateBanner();
  return true;
}

function toggleAutoSwap(source = 'Header') {
  autoSwap = !autoSwap;
  addLog('-', `${source}: Selector switched to ${autoSwap ? 'AUTO' : 'MANUAL'} box-replacement mode.`);
  if (autoSwap && mode === 'boxFull' && !eStop && cycle.missing.length === 0) {
    resumeAfterSwap = true;
    autoSwapTimer = 0.25;
  } else if (!autoSwap) {
    autoSwapTimer = -1;
  }
  updateStoreUI();
  updateBanner();
}
if ($('btnMode')) $('btnMode').addEventListener('click', () => toggleAutoSwap('Header'));

function refillBoxStore(source = '3D ♻') {
  if (boxStock > 0) {
    addLog('-', `${source}: Cannot refill box store — store is not empty (${boxStock}/${BOX_STORE.capacity}).`, true);
    return;
  }
  if (coins < 1) {
    addLog('-', `${source}: Need 1 🪙 to refill the box store (click a rotating coin on the conveyor first!).`, true);
    return;
  }
  coins -= 1;
  boxStock = BOX_STORE.capacity;
  addLog('-', `${source}: Under-table box store refilled (${boxStock}/${BOX_STORE.capacity} empty boxes, -1 🪙 → ${coins}).`);
  if (!activeBoxPresent && mode !== 'swapping' && !eStop) {
    mode = 'swapping';
    swapRefillLift = true;
    swapDuration = BOX_CLAMP.refillLiftDuration;
    swapElapsed = 0;
    swapCommitted = true;
    swapHasNextBox = true;
    resumeAfterSwap = autoSwap;
  }
  updateStoreUI();
  updateBanner();
}

function checkConveyorPause(wasActive) {
  if (isConveyorFull(conveyorBoxes.length) && !conveyorPaused) {
    conveyorPaused = true;
    resumePlayingAfterConveyor = resumePlayingAfterConveyor || !!wasActive;
    playing = false;
    autoSwapTimer = -1;
    $('play').textContent = 'Play';
    addLog('-', `Conveyor full (${conveyorBoxes.length} > ${CONVEYOR.maxBeforePause} boxes) — machine auto-paused until operator collects boxes.`, true);
    updateStoreUI();
    updateBanner();
  }
}

function collectConveyorBox(boxNum = null, source = 'Operator') {
  if (!conveyorBoxes.length) return;
  const idx = boxNum == null ? 0 : conveyorBoxes.findIndex(b => b.num === boxNum);
  if (idx < 0) return;
  const [removed] = conveyorBoxes.splice(idx, 1);
  scene.removeConveyorBox(removed.num);
  coins += 1;
  audio.playCoin();
  addLog('-', `${source}: Collected Box #${removed.num} (+1 coin → ${coins} coins, ${conveyorBoxes.length}/${CONVEYOR.maxBeforePause} on belt).`);

  if (conveyorPaused && !isConveyorFull(conveyorBoxes.length)) {
    conveyorPaused = false;
    addLog('-', `Conveyor cleared (${conveyorBoxes.length} ≤ ${CONVEYOR.maxBeforePause}) — resuming operation automatically.`);
    if (!eStop && activeBoxPresent) {
      if (mode === 'boxFull' && autoSwap && cycle.missing.length === 0) {
        resumeAfterSwap = true;
        autoSwapTimer = 0.25;
      } else if (resumePlayingAfterConveyor && (mode === 'idle' || mode === 'filling')) {
        playing = true;
        mode = 'filling';
        $('play').textContent = 'Pause';
      }
    }
    resumePlayingAfterConveyor = false;
  }
  updateStoreUI();
  updateBanner();
}

function triggerReplaceBox(source = '3D HMI', autoResume = false) {
  if (mode !== 'boxFull' || eStop || conveyorPaused) return;
  mode = 'swapping';
  swapRefillLift = false;
  swapDuration = BOX_CLAMP.swapDuration;
  swapElapsed = 0;
  swapCommitted = false;
  swapHasNextBox = boxStock > 0;
  autoSwapTimer = -1;
  if (autoResume) resumeAfterSwap = true;
  audio.playPneumatic();
  addLog('-', `${source}: Pushing completed box #${boxesDone + 1} onto conveyor${swapHasNextBox ? ' & lifting next box' : ' (box store empty!)'}`);
  updateBanner();
}

// Timeline controls
function togglePlay() {
  if (mode === 'swapping' || mode === 'storeEmpty' || !activeBoxPresent || eStop || conveyorPaused) return;
  if (mode === 'boxFull') {
    t = 0;
    lastLoggedEventIdx = -1;
    mode = 'filling';
  }
  playing = !playing;
  resumeAfterSwap = playing;
  if (playing) mode = 'filling';
  else if (mode === 'filling') mode = 'idle';
  $('play').textContent = playing ? 'Pause' : 'Play';
  updateBanner();
}

$('play').addEventListener('click', togglePlay);
$('nextStep').addEventListener('click', () => {
  if (mode === 'swapping') return;
  const next = cycle.events.find(e => e.t > t + 0.01);
  if (next) seekTo(next.t);
});
$('speed').addEventListener('change', e => { speed = parseFloat(e.target.value); });
$('scrub').addEventListener('input', e => {
  if (mode === 'swapping') return;
  playing = false;
  $('play').textContent = 'Play';
  seekTo((parseFloat(e.target.value) / 1000) * cycle.duration);
});

window.addEventListener('keydown', e => {
  if (e.code === 'Escape' && scene.isHumanView()) {
    e.preventDefault();
    setHumanView(false);
    return;
  }
  if (['INPUT', 'SELECT', 'BUTTON'].includes(document.activeElement.tagName)) return;
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlay();
  } else if (e.code === 'KeyV') {
    e.preventDefault();
    setHumanView(!scene.isHumanView());
  } else if (e.code === 'KeyE' && scene.isHumanView()) {
    const hit = scene.pickCenter(2400);
    if (hit) handleSceneHit(hit);
  }
});

function promptLabelForHit(hit) {
  if (!hit || !hit.action) return '';
  switch (hit.action) {
    case 'start': return '[Click / E] HMI: Tap START';
    case 'stop': return '[Click / E] HMI: Tap STOP';
    case 'reset': return eStop ? '[Click / E] HMI: Tap RESET E-STOP' : '[Click / E] HMI: Tap REPLACE Box';
    case 'estop': return eStop ? '[Click / E] Release Hardwired E-STOP' : '[Click / E] Latch Hardwired E-STOP';
    case 'mode': return `[Click / E] HMI: Switch to ${autoSwap ? 'MANUAL' : 'AUTO'} Mode`;
    case 'collectBox': return `[Click / E] Collect Box #${hit.boxNumber} (+1 🪙)`;
    case 'refillTray': return `[Click / E] Refill ${hit.trayColor.toUpperCase()} Tray (-1 🪙)`;
    case 'refillStore': return '[Click / E] Refill Box Store (-1 🪙)';
    case 'toggleCabinetDoor': return `[Click / E] ${cabinetDoorOpen ? 'Close' : 'Open'} PLC Cabinet Door`;
    default: return '';
  }
}

function handleSceneHit(hit) {
  if (!hit) return;
  selectedPart = hit;
  if (hit.action === 'estop') {
    toggleEstop('3D HMI E-STOP');
  } else if (hit.action === 'start') {
    scene.triggerConsoleButton('start');
    audio.playButtonClick();
    if (!eStop && !playing && mode !== 'swapping') { togglePlay(); addLog('-', '3D HMI: START tapped'); }
  } else if (hit.action === 'stop') {
    scene.triggerConsoleButton('stop');
    audio.playButtonClick();
    if (playing) { togglePlay(); addLog('-', '3D HMI: STOP tapped'); }
  } else if (hit.action === 'reset') {
    scene.triggerConsoleButton('reset');
    audio.playButtonClick();
    if (eStop) toggleEstop('3D HMI RESET');
    else if (mode === 'boxFull') triggerReplaceBox('3D HMI');
  } else if (hit.action === 'mode') {
    scene.triggerConsoleButton('mode');
    audio.playButtonClick();
    toggleAutoSwap('3D HMI');
  } else if (hit.action === 'collectBox') {
    collectConveyorBox(hit.boxNumber, '3D Coin');
  } else if (hit.action === 'refillTray' && hit.trayColor) {
    audio.playButtonClick();
    refillSingleTrayWithCoin(hit.trayColor, '3D ♻');
  } else if (hit.action === 'refillStore') {
    audio.playButtonClick();
    refillBoxStore('3D ♻');
  } else if (hit.action === 'toggleCabinetDoor') {
    cabinetDoorOpen = !cabinetDoorOpen;
    cabinetDoorVisible = !cabinetDoorOpen;
    scene.setCabinetDoorOpen(cabinetDoorOpen);
    audio.playDoorLatch(cabinetDoorOpen);
    addLog('-', `3D Cabinet: PLC cabinet door ${cabinetDoorOpen ? 'opened' : 'closed'}.`);
  }
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === 'part'));
  document.querySelectorAll('.tab').forEach(tb => tb.classList.toggle('on', tb.id === 'tab-part'));
  updatePartPanel(stateAt(cycle, t));
}

// Click-to-inspect & Human View pointer-lock interaction
let downXY = null;
canvas.addEventListener('pointerdown', e => { downXY = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', e => {
  if (!downXY) return;
  if (Math.hypot(e.clientX - downXY[0], e.clientY - downXY[1]) > 5) return;
  if (scene.isHumanView()) {
    if (scene.isPointerLocked()) {
      const hit = scene.pickCenter(2400);
      if (hit) handleSceneHit(hit);
    } else {
      const hit = scene.pick(e.clientX, e.clientY, 2600);
      if (hit && hit.action) {
        handleSceneHit(hit);
      } else {
        scene.requestPointerLock();
      }
    }
    return;
  }
  const hit = scene.pick(e.clientX, e.clientY);
  if (hit) handleSceneHit(hit);
});

// Live updates when pattern.html saves a new pattern
onPatternChange(newP => {
  if (mode === 'idle' && t === 0) {
    activePattern = clonePattern(newP);
    pendingPattern = null;
    rebuildCycle();
    addLog('-', 'Box pattern updated from editor (applied now)');
  } else {
    pendingPattern = clonePattern(newP);
    addLog('-', 'New box pattern saved (will apply to the next box)');
    updateBanner();
  }
});

window.addEventListener('resize', () => scene.resize());

// Initial setup + optional URL params (?t=2.5&cam=Top&work=1&tab=boxes&demoBoxes=3&allBlue=1)
const qp = new URLSearchParams(location.search);
if (qp.get('allBlue') === '1') {
  activePattern = Array.from({ length: BOX.grid }, () => Array(BOX.grid).fill('blue'));
}
rebuildCycle(true);
renderBoxesTab();
const initCounts = COLORS.map(c => `${c}:${countTrayStock(trays, c)}`).join(', ');
addLog('-', `Wall-mounted 1-arm station ready. Trays loaded (${initCounts}).`);

if (qp.has('demoBoxes')) {
  const n = Math.min(5, Math.max(0, parseInt(qp.get('demoBoxes'), 10) || 0));
  const pSet = presetsFor(activePattern.length);
  const samples = [pSet['Four colours'], pSet['Checkerboard'], pSet['Diagonal'], pSet['Rows by colour'], pSet['Columns']];
  for (let i = 0; i < n; i++) recordCompletedBox(samples[i % samples.length], 17.5 + i * 1.1, true);
  checkConveyorPause(false);
}
if (qp.has('cam') && CAMERA_PRESETS[qp.get('cam')]) {
  scene.setCameraPreset(qp.get('cam'));
  updateHumanViewUI(false);
} else {
  setHumanView(true);
}
if (qp.get('work') === '1') { showWorkspace = true; $('tWork')?.classList.add('on'); scene.setWorkspaceVisible(true); }
if (qp.get('door') === '0') { cabinetDoorVisible = false; cabinetDoorOpen = true; if ($('tDoor')) { $('tDoor').classList.add('on'); $('tDoor').textContent = 'Show cabinet door'; } scene.setCabinetDoorVisible(false); }
if (qp.get('estop') === '1') { toggleEstop('Demo'); }
if (qp.get('auto') === '0') { autoSwap = false; }
else if (qp.get('auto') === '1') { autoSwap = true; }
if (qp.has('coins')) { coins = Math.max(0, parseInt(qp.get('coins'), 10) || 0); }
updateStoreUI();
updateBanner();
if (qp.has('tab')) {
  setSideOpen(true);
  const target = qp.get('tab');
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === target));
  document.querySelectorAll('.tab').forEach(tb => tb.classList.toggle('on', tb.id === 'tab-' + target));
}
if (qp.has('t')) {
  const v = qp.get('t') === 'end' ? cycle.duration : parseFloat(qp.get('t'));
  if (Number.isFinite(v)) seekTo(v);
}

// Main animation loop
let last = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  let swapProgress = -1;
  if (mode === 'swapping') {
    swapElapsed += dt;
    swapProgress = Math.min(swapElapsed / swapDuration, 1);
    if (!swapRefillLift && !swapCommitted && swapProgress >= 0.5) {
      swapCommitted = true;
      recordCompletedBox(filledGridFromCycle(cycle), activeBoxAccumTime + cycle.duration);
    }
    if (swapElapsed >= swapDuration) {
      activeBoxPreFilled = [];
      activeBoxAccumTime = 0;
      if (swapRefillLift) {
        boxStock = Math.max(0, boxStock - 1);
        activeBoxPresent = true;
        swapRefillLift = false;
        mode = resumeAfterSwap ? 'filling' : 'idle';
        playing = resumeAfterSwap && !eStop;
        $('play').textContent = playing ? 'Pause' : 'Play';
        rebuildCycle();
        addLog('-', `Empty box pushed up from store & clamped (${boxStock}/${BOX_STORE.capacity} left)`);
      } else {
        trays = cycle.traysAfter;
        if (pendingPattern) {
          activePattern = pendingPattern;
          pendingPattern = null;
        }
        if (swapHasNextBox) {
          boxStock = Math.max(0, boxStock - 1);
          activeBoxPresent = true;
          const wantResume = resumeAfterSwap && !eStop;
          if (isConveyorFull(conveyorBoxes.length)) {
            mode = 'idle';
            playing = false;
            $('play').textContent = 'Play';
            rebuildCycle();
            addLog('-', `Empty box #${boxesDone + 1} pushed up & barrier closed (${boxStock}/${BOX_STORE.capacity} left)`);
            checkConveyorPause(wantResume);
          } else {
            mode = wantResume ? 'filling' : 'idle';
            playing = wantResume;
            $('play').textContent = playing ? 'Pause' : 'Play';
            rebuildCycle();
            addLog('-', `Empty box #${boxesDone + 1} pushed up & barrier closed (${boxStock}/${BOX_STORE.capacity} left)`);
          }
        } else {
          activeBoxPresent = false;
          mode = 'storeEmpty';
          playing = false;
          $('play').textContent = 'Play';
          rebuildCycle();
          addLog('-', 'Under-table box store is empty! Click "Refill store" to reload 8 empty boxes.', true);
        }
      }
      swapProgress = -1;
      updateStoreUI();
      updateBanner();
    }
  } else if (mode === 'boxFull' && autoSwap && !eStop && !conveyorPaused && cycle.missing.length === 0 && autoSwapTimer >= 0) {
    autoSwapTimer -= dt;
    if (autoSwapTimer <= 0) {
      autoSwapTimer = -1;
      triggerReplaceBox('Auto', true);
    }
  } else if (playing && !conveyorPaused) {
    t += dt * speed;
    while (lastLoggedEventIdx + 1 < cycle.events.length && cycle.events[lastLoggedEventIdx + 1].t <= t) {
      lastLoggedEventIdx++;
      const ev = cycle.events[lastLoggedEventIdx];
      addLog(ev.robot, ev.text, ev.warn);
    }
    if (t >= cycle.duration) {
      t = cycle.duration;
      playing = false;
      mode = 'boxFull';
      $('play').textContent = 'Play';
      if (autoSwap && !eStop && cycle.missing.length === 0) {
        autoSwapTimer = 0.35;
        resumeAfterSwap = true;
      }
      updateBanner();
    }
    updateTimelineUI();
    highlightSequence();
  }

  const { moving: beltMoving } = stepConveyorBoxes(conveyorBoxes, eStop ? 0 : dt);
  scene.updateConveyor(conveyorBoxes, eStop ? 0 : dt, {
    beltRunning: !eStop && beltMoving,
    blocked: isConveyorFull(conveyorBoxes.length),
    timeSec: now / 1000,
  });

  const st = stateAt(cycle, t);
  const emptyTrays = {};
  const trayStock = {};
  const trayCap = {};
  for (const c of COLORS) {
    const list = cycle.traysBefore[c] || [];
    trayCap[c] = list.length;
    let rem = list.filter(p => p.present).length;
    for (const p of st.pieces) if (p.color === c && p.where !== 'tray') rem--;
    trayStock[c] = rem;
    emptyTrays[c] = rem === 0;
  }
  scene.applyState(cycle, st, {
    air: airView,
    swapProgress,
    mode,
    playing,
    eStop,
    timeSec: now / 1000,
    dt,
    autoSwap,
    conveyorPaused,
    boxesDone,
    coins,
    conveyorCount: conveyorBoxes.length,
    boxStock,
    trayStock,
    trayCap,
    emptyTrays,
    hasActiveBox: activeBoxPresent,
    hasNextBox: swapHasNextBox,
    refillLift: swapRefillLift,
  });
  if (scene.isHumanView()) {
    const aimHit = scene.pickCenter(2400);
    const label = promptLabelForHit(aimHit);
    const promptEl = $('interactPrompt');
    const crossEl = $('crosshair');
    if (promptEl) {
      promptEl.textContent = label;
      promptEl.classList.toggle('on', !!label);
    }
    crossEl?.classList.toggle('hit', !!label);
  }
  updateRobotsPanel(st);
  updatePartPanel(st);
  scene.render(dt);
}
requestAnimationFrame(tick);
