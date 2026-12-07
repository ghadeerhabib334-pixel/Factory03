import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOX, CONVEYOR, BOX_STORE, BOX_CLAMP, COLORS, TRAY_COUNT } from '../js/config.js';
import { fullSingleTray, fullTrays, buildCycle, canDisableRobot } from '../js/sequencer.js';
import { DEFAULT_PATTERN, PRESETS } from '../js/pattern-store.js';
import {
  computeBoxSwapState,
  conveyorSlotX,
  isConveyorFull,
  stepConveyorBoxes,
  TOP_BOX_REST_H,
  PLATE_BOTTOM_H,
} from '../js/box-handling-logic.js';

const halfBox = BOX.size / 2;

test('idle/filling state holds active 20x20 box with under-table Z barrier raised at (0, 0, 0)', () => {
  const sw = computeBoxSwapState(-1, { stock: 8, hasActiveBox: true });
  assert.equal(sw.phase, 'clamped');
  assert.equal(sw.boxVisible, true);
  assert.equal(sw.boxX, 0);
  assert.equal(sw.boxY, 0);
  assert.equal(sw.boxH, 0);
  assert.equal(sw.hideBoxPieces, false);
  assert.equal(sw.backJawY, halfBox);
  assert.equal(sw.barrierH, BOX_CLAMP.barrierClosedH);
  assert.ok(sw.barrierH > 0, 'raised Z barrier projects above tabletop');
  assert.equal(sw.clamped, true);
  assert.equal(sw.visibleStackCount, 8);
});

test('Phase 1 retracts under-table barrier down along Z before Phase 2 pushes box onto conveyor', () => {
  const endP1 = computeBoxSwapState(0.1199, { stock: 6, hasNextBox: true });
  assert.equal(endP1.phase, 'unclamp');
  assert.equal(endP1.boxY, 0);
  assert.ok(endP1.barrierH + BOX_CLAMP.barrierHeight / 2 < 0, `barrier top retracted below tabletop (0), got ${endP1.barrierH + BOX_CLAMP.barrierHeight / 2}`);

  for (let p = 0.12; p < 0.50; p += 0.03) {
    const sw = computeBoxSwapState(p, { stock: 6, hasNextBox: true });
    assert.equal(sw.phase, 'push');
    assert.equal(sw.barrierH, BOX_CLAMP.barrierOpenH, 'under-table Z barrier stays lowered during push');
    assert.ok(Math.abs(sw.backJawY - (sw.boxY + halfBox)) < 1e-6, 'back jaw stays flush against box back wall');
    assert.equal(sw.hideBoxPieces, false, 'chocolates travel with the pushed box');
  }

  const endP2 = computeBoxSwapState(0.4999, { stock: 6, hasNextBox: true });
  assert.ok(Math.abs(endP2.boxY - CONVEYOR.y) < 0.5, `box reached conveyor y=${CONVEYOR.y}, got ${endP2.boxY}`);
});

test('Phase 3 clears back pusher before Phase 4 lifts next empty box from under-table store', () => {
  const endP3 = computeBoxSwapState(0.6799, { stock: 6, hasNextBox: true });
  assert.equal(endP3.phase, 'retract');
  assert.ok(endP3.backJawY > BOX_STORE.aperture / 2 + 30, 'back jaw cleared aperture');
  assert.equal(endP3.boxVisible, false);

  const startP4 = computeBoxSwapState(0.68, { stock: 6, hasNextBox: true });
  assert.equal(startP4.phase, 'lift');
  assert.equal(startP4.boxVisible, true);
  assert.equal(startP4.hideBoxPieces, true);
  assert.equal(startP4.visibleStackCount, 5);
  assert.ok(Math.abs(startP4.boxH - TOP_BOX_REST_H) < 1e-6);

  const endP4 = computeBoxSwapState(0.8599, { stock: 6, hasNextBox: true });
  assert.ok(Math.abs(endP4.boxH) < 0.5, `next box lifted flush to h=0, got ${endP4.boxH}`);
  assert.equal(endP4.barrierH, BOX_CLAMP.barrierOpenH);
});

test('Phase 5 raises under-table Z barrier, locks back jaw onto new box, and lowers lifter', () => {
  const endP5 = computeBoxSwapState(1.0, { stock: 6, hasNextBox: true });
  assert.equal(endP5.phase, 'clamp');
  assert.equal(endP5.boxVisible, true);
  assert.equal(endP5.boxH, 0);
  assert.equal(endP5.backJawY, halfBox);
  assert.equal(endP5.barrierH, BOX_CLAMP.barrierClosedH);
  assert.equal(endP5.clamped, true);
  assert.equal(endP5.visibleStackCount, 5);
});

test('empty box store ejects filled box cleanly without lifting a phantom box', () => {
  const afterRetract = computeBoxSwapState(0.85, { stock: 0, hasNextBox: false });
  assert.equal(afterRetract.phase, 'empty');
  assert.equal(afterRetract.boxVisible, false);
  assert.equal(afterRetract.visibleStackCount, 0);
  assert.equal(afterRetract.plateH, PLATE_BOTTOM_H);
  assert.equal(afterRetract.barrierH, BOX_CLAMP.barrierOpenH);

  const idleEmpty = computeBoxSwapState(-1, { stock: 0, hasActiveBox: false });
  assert.equal(idleEmpty.phase, 'empty');
  assert.equal(idleEmpty.boxVisible, false);
  assert.equal(idleEmpty.clamped, false);
});

test('refillLift raises first box from freshly refilled store and raises Z barrier', () => {
  const start = computeBoxSwapState(0, { stock: 8, refillLift: true });
  assert.equal(start.phase, 'lift');
  assert.equal(start.boxVisible, true);
  assert.equal(start.boxH, TOP_BOX_REST_H);
  assert.equal(start.visibleStackCount, 7);

  const end = computeBoxSwapState(1, { stock: 8, refillLift: true });
  assert.equal(end.phase, 'clamp');
  assert.equal(end.boxH, 0);
  assert.equal(end.clamped, true);
  assert.equal(end.backJawY, halfBox);
  assert.equal(end.barrierH, BOX_CLAMP.barrierClosedH);
  assert.equal(end.visibleStackCount, 7);
});

test('conveyor auto-pause triggers strictly when > 3 boxes are on the belt', () => {
  assert.equal(isConveyorFull(0), false);
  assert.equal(isConveyorFull(1), false);
  assert.equal(isConveyorFull(2), false);
  assert.equal(isConveyorFull(3), false);
  assert.equal(isConveyorFull(4), true);
  assert.equal(isConveyorFull(5), true);
});

test('conveyor smoothly transports queued boxes and advances them after operator collection', () => {
  const boxes = [
    { num: 1, x: 0 },
    { num: 2, x: 0 },
  ];
  let res;
  for (let i = 0; i < 60; i++) res = stepConveyorBoxes(boxes, 0.1);
  assert.equal(res.moving, false);
  assert.equal(boxes[0].x, conveyorSlotX(0));
  assert.equal(boxes[1].x, conveyorSlotX(1));

  boxes.shift();
  const mid = stepConveyorBoxes(boxes, 0.1);
  assert.equal(mid.moving, true);
  for (let i = 0; i < 30; i++) stepConveyorBoxes(boxes, 0.1);
  assert.equal(boxes[0].x, conveyorSlotX(0));
  const settled = stepConveyorBoxes(boxes, 0.1);
  assert.equal(settled.moving, false);
});

test('fullSingleTray refills one 40x80 cm tray with valid chocolates', () => {
  let seed = 123;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const color of COLORS) {
    const list = fullSingleTray(color, rng);
    assert.ok(list.length >= TRAY_COUNT.min && list.length <= TRAY_COUNT.max);
    assert.ok(list.every(p => p.present && p.id.startsWith(`${color}-`)));
  }
});

test('canDisableRobot blocks disabling the sole wall-mounted arm when pattern needs chocolates', () => {
  assert.equal(canDisableRobot('R1', DEFAULT_PATTERN, new Set(['R1'])), false);
  assert.equal(canDisableRobot('R1', PRESETS['All empty'], new Set(['R1'])), true);
});

test('buildCycle with single wall-mounted arm fills all 25 slots in 5x5 box across all 4 colours', () => {
  let seed = 77;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const trays = fullTrays(rng);
  const cyc1 = buildCycle(DEFAULT_PATTERN, trays, { enabledRobots: ['R1'] });

  assert.equal(cyc1.missing.length, 0);
  assert.equal(cyc1.pieces.length, 25);
  assert.ok(cyc1.pieces.every(p => p.robot === 'R1'), 'wall-mounted arm R1 picks all pieces');
});

test('computeBoxSwapState clamps at exact physical half-size for 2x2 (11cm), 3x3 (14cm), and 5x5 (20cm)', () => {
  assert.equal(computeBoxSwapState(-1, { boxGrid: 2 }).backJawY, 55);
  assert.equal(computeBoxSwapState(-1, { boxGrid: 3 }).backJawY, 70);
  assert.equal(computeBoxSwapState(-1, { boxGrid: 5 }).backJawY, 100);
});

test('buildCycle with preFilled fills only the remaining missing slots after a tray refill', () => {
  let seed = 99;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const trays = fullTrays(rng);
  trays.red = []; // red tray starts empty
  const redSlots = DEFAULT_PATTERN.flat().filter(c => c === 'red').length;

  const partial = buildCycle(DEFAULT_PATTERN, trays);
  assert.equal(partial.pieces.length, 25 - redSlots);
  assert.equal(partial.missing.length, redSlots);
  assert.ok(partial.missing.every(m => m.color === 'red'));

  const traysAfterRefill = { ...partial.traysAfter, red: fullSingleTray('red', rng) };
  const preFilled = partial.pieces.map(p => ({ id: p.id, color: p.color, slot: { ...p.slot } }));
  const cont = buildCycle(DEFAULT_PATTERN, traysAfterRefill, { preFilled });
  assert.equal(cont.missing.length, 0);
  assert.equal(cont.pieces.length, redSlots, 'only the missing red slots are picked');
  assert.ok(cont.pieces.every(p => p.color === 'red'));
  assert.equal(cont.preFilled.length, 25 - redSlots, 'all previously placed chocolates remain in the box');
});
