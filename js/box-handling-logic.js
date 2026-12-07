// Pure kinematic state calculation for:
// - Under-table box store & vertical push-up cylinder (CYL-3)
// - Tabletop back pusher cylinder (CYL-1) & under-table vertical Z-stroke barrier cylinder (CYL-2)
// - Output conveyor belt queuing & >3-box auto-pause interlock
// Kept free of Three.js imports so it can be unit-tested directly in Node.
import { BOX, boxSpec, CONVEYOR, BOX_STORE, BOX_CLAMP } from './config.js';

const clamp01 = u => (u < 0 ? 0 : u > 1 ? 1 : u);
const smooth = u => {
  const c = clamp01(u);
  return c * c * (3 - 2 * c);
};
const lerp = (a, b, u) => a + (b - a) * u;

export const TOP_BOX_REST_H = BOX_STORE.stagingTopH - BOX.wall; // -69 mm
export const LIFT_TRAVEL = -TOP_BOX_REST_H;                      // +69 mm
export const PLATE_BOTTOM_H = TOP_BOX_REST_H - (BOX_STORE.capacity - 1) * BOX_STORE.stackPitch;

export function restPlateH(stock) {
  if (stock <= 0) return PLATE_BOTTOM_H;
  return TOP_BOX_REST_H - (stock - 1) * BOX_STORE.stackPitch;
}

/** Target X position for the i-th box queued on the output conveyor (0 = frontmost collection slot). */
export function conveyorSlotX(index) {
  return CONVEYOR.slot0X + index * CONVEYOR.pitchX;
}

/** Machine must auto-pause whenever more than 3 boxes are on the conveyor. */
export function isConveyorFull(count) {
  return count > CONVEYOR.maxBeforePause;
}

/**
 * Advance queued boxes smoothly along the moving conveyor belt toward their queue slots.
 * Mutates each box's `x` (and `targetX`) in place and returns `{ moving }`.
 */
export function stepConveyorBoxes(boxes, dt) {
  const step = Math.max(0, dt) * CONVEYOR.beltSpeed;
  let moving = false;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const target = conveyorSlotX(i);
    b.targetX = target;
    const dx = target - b.x;
    if (Math.abs(dx) <= step) {
      b.x = target;
    } else {
      b.x += Math.sign(dx) * step;
      moving = true;
    }
  }
  return { moving };
}

/**
 * Compute positions and active flags for the box and all 3 pneumatic cylinders.
 * @param {number} progress  < 0 when idle/filling; 0..1 during swap or refillLift.
 * @param {object} [opts]
 * @param {number} [opts.stock]         Spare empty boxes currently in the magazine (0..8)
 * @param {boolean} [opts.hasActiveBox] Whether a box is currently on the table (when progress < 0)
 * @param {boolean} [opts.hasNextBox]   Whether the magazine has a box to push up during swap
 * @param {boolean} [opts.refillLift]   True when lifting the first box after refilling an empty store
 */
export function computeBoxSwapState(progress, opts = {}) {
  const stock = Math.max(0, Math.min(BOX_STORE.capacity, opts.stock ?? BOX_STORE.capacity));
  const hasActiveBox = opts.hasActiveBox ?? true;
  const hasNextBox = opts.hasNextBox ?? (stock > 0);
  const refillLift = !!opts.refillLift;

  const spec = boxSpec(opts.boxGrid);
  const halfBox = spec.size / 2;
  const backClampY = BOX.center.y + halfBox;
  const pushEndBoxY = CONVEYOR.y;
  const backPushEndY = pushEndBoxY + halfBox;

  const { backHomeY, barrierClosedH, barrierOpenH } = BOX_CLAMP;

  // Idle / filling state (not swapping)
  if (progress < 0) {
    return {
      phase: hasActiveBox ? 'clamped' : 'empty',
      boxVisible: hasActiveBox,
      boxX: BOX.center.x,
      boxY: BOX.center.y,
      boxH: 0,
      hideBoxPieces: !hasActiveBox,
      backJawY: hasActiveBox ? backClampY : backHomeY,
      barrierH: hasActiveBox ? barrierClosedH : barrierOpenH,
      clamped: hasActiveBox,
      pusherActive: false,
      barrierActive: hasActiveBox,
      lifterActive: false,
      visibleStackCount: stock,
      plateH: restPlateH(stock),
    };
  }

  const p = clamp01(progress);

  // Refill-lift sub-sequence: push up top box from freshly refilled store, then raise Z barrier & clamp
  if (refillLift) {
    const rem = Math.max(0, stock - 1);
    const plateUp = restPlateH(stock) + LIFT_TRAVEL;
    const plateAfter = restPlateH(rem);

    if (p < 0.55) {
      const u = smooth(p / 0.55);
      const lift = u * LIFT_TRAVEL;
      return {
        phase: 'lift',
        boxVisible: true,
        boxX: BOX.center.x,
        boxY: BOX.center.y,
        boxH: TOP_BOX_REST_H + lift,
        hideBoxPieces: true,
        backJawY: backHomeY,
        barrierH: barrierOpenH,
        clamped: false,
        pusherActive: false,
        barrierActive: false,
        lifterActive: true,
        visibleStackCount: rem,
        plateH: restPlateH(stock) + lift,
      };
    }

    const u = smooth((p - 0.55) / 0.45);
    return {
      phase: 'clamp',
      boxVisible: true,
      boxX: BOX.center.x,
      boxY: BOX.center.y,
      boxH: 0,
      hideBoxPieces: true,
      backJawY: lerp(backHomeY, backClampY, u),
      barrierH: lerp(barrierOpenH, barrierClosedH, u),
      clamped: u > 0.92,
      pusherActive: u < 0.95,
      barrierActive: true,
      lifterActive: u < 0.85,
      visibleStackCount: rem,
      plateH: lerp(plateUp, plateAfter, u),
    };
  }

  // Full 5-phase pneumatic swap sequence
  // Phase 1 (0.00..0.12): Under-table barrier cylinder (CYL-2) retracts downward along Z below tabletop
  if (p < 0.12) {
    const u = smooth(p / 0.12);
    return {
      phase: 'unclamp',
      boxVisible: true,
      boxX: BOX.center.x,
      boxY: BOX.center.y,
      boxH: 0,
      hideBoxPieces: false,
      backJawY: backClampY,
      barrierH: lerp(barrierClosedH, barrierOpenH, u),
      clamped: false,
      pusherActive: false,
      barrierActive: true,
      lifterActive: false,
      visibleStackCount: stock,
      plateH: restPlateH(stock),
    };
  }

  // Phase 2 (0.12..0.50): Back cylinder extends forward, pushing filled box over lowered barrier onto conveyor
  if (p < 0.50) {
    const u = smooth((p - 0.12) / 0.38);
    const boxY = lerp(BOX.center.y, pushEndBoxY, u);
    return {
      phase: 'push',
      boxVisible: true,
      boxX: BOX.center.x,
      boxY,
      boxH: 0,
      hideBoxPieces: false,
      backJawY: boxY + halfBox,
      barrierH: barrierOpenH,
      clamped: false,
      pusherActive: true,
      barrierActive: false,
      lifterActive: false,
      visibleStackCount: stock,
      plateH: restPlateH(stock),
    };
  }

  // Phase 3 (0.50..0.68): Completed box transferred to conveyor; back cylinder retracts clear
  if (p < 0.68) {
    const u = smooth((p - 0.50) / 0.18);
    return {
      phase: 'retract',
      boxVisible: false,
      boxX: BOX.center.x,
      boxY: BOX.center.y,
      boxH: 0,
      hideBoxPieces: true,
      backJawY: lerp(backPushEndY, backHomeY, u),
      barrierH: barrierOpenH,
      clamped: false,
      pusherActive: true,
      barrierActive: false,
      lifterActive: false,
      visibleStackCount: stock,
      plateH: restPlateH(stock),
    };
  }

  // If magazine is empty, leave Z barrier lowered and table empty
  if (!hasNextBox) {
    return {
      phase: 'empty',
      boxVisible: false,
      boxX: BOX.center.x,
      boxY: BOX.center.y,
      boxH: 0,
      hideBoxPieces: true,
      backJawY: backHomeY,
      barrierH: barrierOpenH,
      clamped: false,
      pusherActive: false,
      barrierActive: false,
      lifterActive: false,
      visibleStackCount: 0,
      plateH: PLATE_BOTTOM_H,
    };
  }

  const rem = Math.max(0, stock - 1);
  const plateUp = restPlateH(stock) + LIFT_TRAVEL;
  const plateAfter = restPlateH(rem);

  // Phase 4 (0.68..0.86): Under-table push-up cylinder elevates the next empty box to h = 0
  if (p < 0.86) {
    const u = smooth((p - 0.68) / 0.18);
    const lift = u * LIFT_TRAVEL;
    return {
      phase: 'lift',
      boxVisible: true,
      boxX: BOX.center.x,
      boxY: BOX.center.y,
      boxH: TOP_BOX_REST_H + lift,
      hideBoxPieces: true,
      backJawY: backHomeY,
      barrierH: barrierOpenH,
      clamped: false,
      pusherActive: false,
      barrierActive: false,
      lifterActive: true,
      visibleStackCount: rem,
      plateH: restPlateH(stock) + lift,
    };
  }

  // Phase 5 (0.86..1.00): Under-table barrier rises along Z, back pusher clamps, lifter lowers
  const uClamp = smooth((p - 0.86) / 0.14);
  const uLower = smooth((p - 0.90) / 0.10);
  return {
    phase: 'clamp',
    boxVisible: true,
    boxX: BOX.center.x,
    boxY: BOX.center.y,
    boxH: 0,
    hideBoxPieces: true,
    backJawY: lerp(backHomeY, backClampY, uClamp),
    barrierH: lerp(barrierOpenH, barrierClosedH, uClamp),
    clamped: uClamp > 0.92,
    pusherActive: uClamp > 0.01 && uClamp < 0.95,
    barrierActive: true,
    lifterActive: uLower > 0.01 && uLower < 0.95,
    visibleStackCount: rem,
    plateH: lerp(plateUp, plateAfter, uLower),
  };
}
