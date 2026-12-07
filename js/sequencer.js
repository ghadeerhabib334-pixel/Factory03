// Builds a deterministic, precomputed timeline for filling ONE box.
// Universal colour-independent scheduler: all 4 robots can pick from any tray.
// Trays hold 30..45 randomly scattered non-overlapping chocolates reachable by all 4 robots.
import {
  COLORS, ROBOTS, MOTION, TOOL, BOX, boxSpec, BOX_ZONE_RADIUS, TRAY, TRAY_X, TRAY_COUNT,
} from './config.js';
import { ik } from './kinematics.js';
import { pairGap, segDist, CLEARANCE } from './collision.js';

export function slotXY(r, c, grid = BOX.grid) {
  const spec = boxSpec(grid);
  const mid = (spec.grid - 1) / 2;
  return { x: BOX.center.x + (c - mid) * spec.pitch, y: BOX.center.y + (mid - r) * spec.pitch };
}

export function parkXY(robot) {
  return { ...robot.park };
}

export function pieceBelongsToRobot(def, color, p) {
  if (!def.colors.includes(color)) return false;
  if (!def.ySign) return true;
  return def.ySign > 0 ? p.y >= 0 : p.y < 0;
}

/**
 * Returns true if `robotId` can be disabled without leaving any color used in `pattern`
 * without an enabled robot (preserving strict quadrant/color assignments).
 */
export function canDisableRobot(robotId, pattern, enabledIds, robotDefs = ROBOTS) {
  const enabledSet = enabledIds instanceof Set ? enabledIds : new Set(enabledIds);
  const target = robotDefs.find(r => r.id === robotId);
  if (!target) return false;
  const neededColors = new Set(pattern.flat().filter(Boolean));
  const relevant = target.colors.filter(c => neededColors.has(c));
  if (!relevant.length) return true;
  const remaining = robotDefs.filter(r => r.id !== robotId && enabledSet.has(r.id));
  return relevant.every(c => remaining.some(r => r.colors.includes(c)));
}

/** Generate 30..45 random non-overlapping chocolates for one tray, reachable by its quadrant robots. */
export function fullSingleTray(color, rng = Math.random, robotDefs = ROBOTS) {
  const halfX = TRAY.sizeX / 2 - TRAY.margin;
  const halfY = TRAY.sizeY / 2 - TRAY.margin;
  const minGap2 = TRAY.minGap * TRAY.minGap;
  const target = TRAY_COUNT.min + Math.floor(rng() * (TRAY_COUNT.max - TRAY_COUNT.min + 1));
  const list = [];
  const cx = TRAY_X[color];
  const topRb = robotDefs.find(r => r.colors.includes(color) && r.ySign >= 0);
  const botRb = robotDefs.find(r => r.colors.includes(color) && r.ySign <= 0);
  let tries = 0;
  while (list.length < target && tries < 10000) {
    tries++;
    const x = cx + (rng() * 2 - 1) * halfX;
    // Guarantee balanced scatter across top & bottom halves (at least 12 each)
    let y;
    if (list.length < 12) y = rng() * halfY;
    else if (list.length < 24) y = -rng() * halfY;
    else y = (rng() * 2 - 1) * halfY;
    const owner = y >= 0 ? topRb : botRb;
    if (!ik({ x, y }, owner)) continue;
    let ok = true;
    for (const p of list) {
      const dx = p.x - x, dy = p.y - y;
      if (dx * dx + dy * dy < minGap2) { ok = false; break; }
    }
    if (ok) list.push({ id: `${color}-${list.length}`, x, y, present: true });
  }
  return list;
}

/** Generate 30..45 random non-overlapping chocolates per tray, reachable by their quadrant robot. */
export function fullTrays(rng = Math.random, robotDefs = ROBOTS) {
  const trays = {};
  for (const color of COLORS) trays[color] = fullSingleTray(color, rng, robotDefs);
  return trays;
}

export function cloneTrays(trays) {
  const out = {};
  for (const k of Object.keys(trays)) out[k] = trays[k].map(p => ({ ...p }));
  return out;
}

export function countTrayStock(trays, color) {
  return (trays[color] || []).filter(p => p.present).length;
}

// Trapezoidal velocity profile
export function moveDuration(dist) {
  const { vmax: v, accel: a } = MOTION;
  if (dist <= 1e-9) return 0;
  return dist >= v * v / a ? dist / v + v / a : 2 * Math.sqrt(dist / a);
}

export function profile(dist, T, t) {
  if (T <= 0) return dist;
  const { vmax: v, accel: a } = MOTION;
  t = Math.min(Math.max(t, 0), T);
  if (dist >= v * v / a) {
    const ta = v / a;
    if (t < ta) return 0.5 * a * t * t;
    if (t < T - ta) return 0.5 * a * ta * ta + v * (t - ta);
    const td = T - t;
    return dist - 0.5 * a * td * td;
  }
  const th = T / 2;
  if (t < th) return 0.5 * a * t * t;
  const td = T - t;
  return dist - 0.5 * a * td * td;
}

function findSeg(segs, t) {
  let lo = 0, hi = segs.length - 1;
  if (t <= segs[0].t0) return segs[0];
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (segs[mid].t0 <= t) lo = mid; else hi = mid - 1;
  }
  return segs[lo];
}

function poseOnSegs(def, segs, fallbackPos, t) {
  let x = fallbackPos.x, y = fallbackPos.y;
  if (segs.length) {
    const last = segs[segs.length - 1];
    if (t <= last.t1) {
      const s = findSeg(segs, t);
      if (s.kind === 'move') {
        const T = s.t1 - s.t0;
        const lt = Math.min(Math.max(t - s.t0, 0), T);
        const k = s.dist > 0 ? profile(s.dist, T, lt) / s.dist : 1;
        x = s.from.x + (s.to.x - s.from.x) * k;
        y = s.from.y + (s.to.y - s.from.y) * k;
      } else {
        x = s.to.x; y = s.to.y;
      }
    } else {
      x = last.to.x; y = last.to.y;
    }
  }
  const car = ik({ x, y }, def);
  return { x, y, x1: car ? car.x1 : NaN, x2: car ? car.x2 : NaN };
}

/**
 * @param pattern 3x3 colours or null
 * @param trays   output of fullTrays() (not mutated)
 * @param opts    optional { robots?: Array, enabledRobots?: Iterable<string>, preFilled?: Array<{id,color,slot}> }
 */
export function buildCycle(pattern, trays = fullTrays(), opts = {}) {
  const robotDefs = opts.robots || ROBOTS;
  const stock = cloneTrays(trays);
  const enabledSet = opts.enabledRobots
    ? new Set(opts.enabledRobots)
    : new Set(robotDefs.map(r => r.id));
  const enabledDefs = robotDefs.filter(r => enabledSet.has(r.id));
  const singleArm = enabledDefs.length === 1;
  const grid = pattern.length;
  const preFilled = (opts.preFilled || []).map(p => ({ ...p, slot: { ...p.slot } }));
  const preFilledKeys = new Set(preFilled.map(p => `${p.slot.r},${p.slot.c}`));

  const robots = robotDefs.map(r => ({
    def: r, enabled: enabledSet.has(r.id), t: 0, pos: { ...parkXY(r) }, segs: [],
    phase: enabledSet.has(r.id) ? 'pick' : 'done', job: null,
  }));
  const pieces = [];
  const events = [];
  const missing = [];
  const pending = []; // unassigned { color, slot: { r, c } }

  // Validate stock availability reachable by currently enabled robots
  const reachableCount = color =>
    (stock[color] || []).filter(p => p.present && enabledDefs.some(def => pieceBelongsToRobot(def, color, p))).length;
  const neededByColor = { red: 0, blue: 0, green: 0, purple: 0 };
  for (let r = 0; r < grid; r++) for (let c = 0; c < grid; c++) {
    const color = pattern[r][c];
    if (!color || preFilledKeys.has(`${r},${c}`)) continue;
    if (neededByColor[color] < reachableCount(color)) {
      neededByColor[color]++;
      pending.push({ color, slot: { r, c } });
    } else {
      missing.push({ r, c, color });
    }
  }
  for (const m of missing) {
    events.push({ t: 0, robot: '-', text: `Tray ${m.color} is empty: slot ${m.r + 1},${m.c + 1} skipped`, warn: true });
  }

  const U = TOOL.cupUp, D = TOOL.cupDown;
  const SAFE_GAP = CLEARANCE + 4;
  const WAIT_STEP = 0.06;

  function makeSegs(startPos, startT, steps) {
    const out = [];
    let curT = startT, curPos = { ...startPos };
    for (const st of steps) {
      if (st.moveTo) {
        const dist = Math.hypot(st.moveTo.x - curPos.x, st.moveTo.y - curPos.y);
        const dur = moveDuration(dist);
        if (dur > 0) {
          out.push({
            kind: 'move', t0: curT, t1: curT + dur,
            from: { ...curPos }, to: { ...st.moveTo }, dist,
            z0: U, z1: U, Y1: false, Y2: !!st.piece, Y3: false,
            piece: st.piece || null, color: st.color || null, label: st.label,
            mark: st.mark || null,
          });
          curT += dur;
          curPos = { ...st.moveTo };
        }
      } else {
        out.push({
          kind: st.kind, t0: curT, t1: curT + st.dur,
          from: { ...curPos }, to: { ...curPos },
          z0: st.z0 ?? U, z1: st.z1 ?? U,
          Y1: !!st.Y1, Y2: !!st.Y2, Y3: !!st.Y3,
          piece: st.piece || null, color: st.color || null, label: st.label,
          mark: st.mark || null,
        });
        curT += st.dur;
      }
    }
    return { segs: out, endT: curT, endPos: curPos };
  }

  function hasConflict(rb, candSegs) {
    if (!candSegs.length) return false;
    const t0 = candSegs[0].t0;
    const t1 = Math.max(candSegs[candSegs.length - 1].t1, ...robots.map(r => r.t));
    for (let ts = t0; ts <= t1 + 1e-6; ts += 0.01) {
      const a = poseOnSegs(rb.def, candSegs, rb.pos, ts);
      if (!Number.isFinite(a.x1)) return true;
      for (const other of robots) {
        if (other === rb || !other.enabled) continue;
        const b = poseOnSegs(other.def, other.segs, other.pos, ts);
        if (pairGap(rb.def, a, other.def, b) < SAFE_GAP) return true;
      }
    }
    return false;
  }

  function addWait(rb, dur, label, piece = null, color = null) {
    rb.segs.push({
      kind: 'wait', t0: rb.t, t1: rb.t + dur,
      from: { ...rb.pos }, to: { ...rb.pos }, z0: U, z1: U,
      Y1: false, Y2: !!piece, Y3: false, piece, color, label,
    });
    rb.t += dur;
  }

  function commit(rb, built) {
    for (const s of built.segs) rb.segs.push(s);
    rb.t = built.endT;
    rb.pos = built.endPos;
  }

  function log(rb, text, t = rb.t) { events.push({ t, robot: rb.def.id, text }); }

  // Pick best available chocolate in `color` tray inside `rb`'s quadrant
  function chooseTrayItem(rb, color) {
    const avail = stock[color].filter(p => p.present && pieceBelongsToRobot(rb.def, color, p));
    if (!avail.length) return null;
    avail.sort((a, b) =>
      Math.hypot(a.x - rb.pos.x, a.y - rb.pos.y) -
      Math.hypot(b.x - rb.pos.x, b.y - rb.pos.y)
    );
    return avail[0];
  }

  // Order pending jobs that `rb` can serve inside its own quadrant
  function rankedJobsFor(rb) {
    const busyColors = new Set(robots.filter(o => o !== rb && o.job && o.phase === 'box').map(o => o.job.color));
    return pending
      .map((j, idx) => ({
        j, idx,
        ok: rb.def.colors.includes(j.color) && stock[j.color].some(p => p.present && pieceBelongsToRobot(rb.def, j.color, p)),
        score: Math.abs(TRAY_X[j.color] - rb.pos.x) + (busyColors.has(j.color) ? 200 : 0),
      }))
      .filter(c => c.ok)
      .sort((a, b) => a.score - b.score);
  }

  // If a transit move crosses the central box zone, detour above (top robots) or below (bottom robots)
  function transitSteps(from, to, def, extra) {
    if (segDist(BOX.center, from, to) < BOX_ZONE_RADIUS + 25) {
      const wp = { x: 0, y: def.side === 'top' ? BOX_ZONE_RADIUS + 65 : -(BOX_ZONE_RADIUS + 65) };
      return [{ moveTo: wp, ...extra }, { moveTo: to, ...extra }];
    }
    return [{ moveTo: to, ...extra }];
  }

  let boxFreeAt = 0;
  if (!pending.length) {
    for (const rb of robots) rb.phase = 'done';
  }

  let guard = 0;
  while (guard++ < 5000) {
    const active = robots.filter(r => r.phase !== 'done');
    if (!active.length) break;
    active.sort((a, b) => a.t - b.t || a.def.id.localeCompare(b.def.id));
    const rb = active[0];

    if (rb.phase === 'pick') {
      const ranked = rankedJobsFor(rb);
      if (!ranked.length) {
        rb.phase = 'done';
        continue;
      }
      let chosen = null;
      const triedColors = new Set();
      for (const cand of ranked) {
        if (triedColors.has(cand.j.color)) continue;
        triedColors.add(cand.j.color);
        const item = chooseTrayItem(rb, cand.j.color);
        if (!item) continue;
        const p = { x: item.x, y: item.y };
        const moveToTray = singleArm
          ? [{ moveTo: p, color: cand.j.color, label: `Move to ${cand.j.color} tray` }]
          : transitSteps(rb.pos, p, rb.def, { color: cand.j.color, label: `Move to ${cand.j.color} tray` });
        const afterPick = singleArm
          ? []
          : transitSteps(p, rb.def.wait, rb.def, { piece: item.id, color: cand.j.color, label: 'Move to box wait point' });
        const steps = [
          ...moveToTray,
          { kind: 'settle', dur: MOTION.settle, color: cand.j.color, label: 'Settle' },
          { kind: 'zdown', dur: MOTION.zTime, z0: U, z1: D, Y1: true, color: cand.j.color, label: 'Z down (Y1)' },
          { kind: 'vac', dur: MOTION.vacTime, z0: D, z1: D, Y1: true, Y2: true, color: cand.j.color, label: 'Vacuum on (Y2), wait B1', mark: 'pick' },
          { kind: 'zup', dur: MOTION.zTime, z0: D, z1: U, Y2: true, piece: item.id, color: cand.j.color, label: 'Z up with piece' },
          ...afterPick,
        ];
        const built = makeSegs(rb.pos, rb.t, steps);
        if (!hasConflict(rb, built.segs)) {
          chosen = { cand, item, built };
          break;
        }
      }
      if (!chosen) {
        addWait(rb, WAIT_STEP, 'Waiting for path clearance');
        continue;
      }
      // Claim job and reserve chocolate
      const { cand, item, built } = chosen;
      pending.splice(cand.idx, 1);
      item.present = false;
      const piece = {
        id: item.id, color: cand.j.color, trayX: item.x, trayY: item.y,
        slot: cand.j.slot, robot: rb.def.id, pickT: Infinity, placeT: Infinity,
      };
      pieces.push(piece);
      rb.job = piece;
      log(rb, `Claimed ${piece.color} -> slot ${piece.slot.r + 1},${piece.slot.c + 1}`);
      commit(rb, built);
      const pickSeg = built.segs.find(s => s.mark === 'pick');
      piece.pickT = pickSeg ? pickSeg.t1 : rb.t;
      log(rb, `Gripped ${piece.color} piece (B1 vacuum OK)`, piece.pickT);
      rb.phase = 'box';
    } else if (rb.phase === 'box') {
      const job = rb.job;
      if (rb.t + 1e-9 < boxFreeAt) {
        if (!rb.loggedBoxWait) { log(rb, 'Waiting for box (zone busy)'); rb.loggedBoxWait = true; }
        addWait(rb, boxFreeAt - rb.t, 'Waiting for box zone', job.id, job.color);
        continue;
      }
      const s = slotXY(job.slot.r, job.slot.c, grid);
      const isLastPiece = pending.length === 0;
      const postPlace = singleArm
        ? (isLastPiece ? [{ moveTo: parkXY(rb.def), label: 'Return to safe park', mark: 'leaveBox' }] : [])
        : [
            { moveTo: rb.def.wait, label: 'Leave box zone', mark: 'leaveBox' },
            { moveTo: parkXY(rb.def), label: 'Return to safe park' },
          ];
      const steps = [
        { moveTo: s, piece: job.id, color: job.color, label: `Move to slot ${job.slot.r + 1},${job.slot.c + 1}` },
        { kind: 'settle', dur: MOTION.settle, Y2: true, piece: job.id, color: job.color, label: 'Settle' },
        { kind: 'zdown', dur: MOTION.zTime, z0: U, z1: D, Y1: true, Y2: true, piece: job.id, color: job.color, label: 'Z down (Y1) with piece' },
        { kind: 'blow', dur: MOTION.blowTime, z0: D, z1: D, Y1: true, Y3: true, color: job.color, label: 'Vacuum off, blow-off (Y3)', mark: 'place' },
        { kind: 'zup', dur: MOTION.zTime, z0: D, z1: U, label: 'Z up', mark: singleArm && !isLastPiece ? 'leaveBox' : null },
        ...postPlace,
      ];
      const built = makeSegs(rb.pos, rb.t, steps);
      if (hasConflict(rb, built.segs)) {
        addWait(rb, WAIT_STEP, 'Waiting for box clearance', job.id, job.color);
        continue;
      }
      rb.loggedBoxWait = false;
      const enterT = rb.t;
      log(rb, `Enter box zone -> slot ${job.slot.r + 1},${job.slot.c + 1}`);
      commit(rb, built);
      const placeSeg = built.segs.find(s => s.mark === 'place');
      const leaveSeg = built.segs.find(s => s.mark === 'leaveBox');
      job.placeT = placeSeg ? placeSeg.t1 : rb.t;
      log(rb, `Placed ${job.color} in slot ${job.slot.r + 1},${job.slot.c + 1}`, job.placeT);
      boxFreeAt = leaveSeg ? leaveSeg.t1 : rb.t;
      rb.boxIntervals = rb.boxIntervals || [];
      rb.boxIntervals.push([enterT, boxFreeAt]);
      rb.job = null;
      if (pending.length) rb.phase = 'pick';
      else { log(rb, 'Finished, parked'); rb.phase = 'done'; }
    }
  }

  const duration = Math.max(0.5, ...robots.map(r => r.t));
  const segments = {};
  for (const rb of robots) {
    const idleLabel = rb.enabled ? 'Idle' : 'OFF (disabled)';
    if (rb.t < duration) {
      rb.segs.push({
        kind: 'idle', t0: rb.t, t1: duration,
        from: { ...rb.pos }, to: { ...rb.pos }, z0: U, z1: U,
        Y1: false, Y2: false, Y3: false, piece: null, color: null, label: idleLabel,
      });
    }
    if (!rb.segs.length) {
      rb.segs.push({
        kind: 'idle', t0: 0, t1: duration,
        from: { ...rb.pos }, to: { ...rb.pos }, z0: U, z1: U,
        Y1: false, Y2: false, Y3: false, piece: null, color: null, label: idleLabel,
      });
    }
    segments[rb.def.id] = rb.segs;
  }
  events.sort((a, b) => a.t - b.t);
  events.push({ t: duration, robot: '-', text: missing.length ? 'Box cycle done (some slots empty: refill trays)' : 'Box full' });

  return {
    pattern: pattern.map(r => r.slice()), grid, robotDefs, segments, pieces, preFilled, events, duration, missing,
    enabledRobots: [...enabledSet],
    traysBefore: cloneTrays(trays), traysAfter: stock,
    boxIntervals: Object.fromEntries(robots.map(r => [r.def.id, r.boxIntervals || []])),
  };
}

// State of every robot and piece at time t
export function stateAt(cycle, t) {
  const robotDefs = cycle.robotDefs || ROBOTS;
  const robots = {};
  for (const def of robotDefs) {
    const segs = cycle.segments[def.id];
    const s = findSeg(segs, t);
    const lt = Math.min(Math.max(t - s.t0, 0), s.t1 - s.t0);
    let x = s.to.x, y = s.to.y;
    if (s.kind === 'move') {
      const T = s.t1 - s.t0;
      const k = s.dist > 0 ? profile(s.dist, T, lt) / s.dist : 1;
      x = s.from.x + (s.to.x - s.from.x) * k;
      y = s.from.y + (s.to.y - s.from.y) * k;
    }
    const T = s.t1 - s.t0;
    const z = T > 0 ? s.z0 + (s.z1 - s.z0) * smooth(lt / T) : s.z1;
    const car = ik({ x, y }, def);
    const atUp = Math.abs(z - TOOL.cupUp) < 0.5, atDown = Math.abs(z - TOOL.cupDown) < 0.5;
    robots[def.id] = {
      x, y, z, x1: car ? car.x1 : NaN, x2: car ? car.x2 : NaN,
      Y1: s.Y1, Y2: s.Y2, Y3: s.Y3, S1: atUp, S2: atDown,
      B1: s.Y2 && (s.kind !== 'vac' || lt >= T - 1e-6) && (s.kind !== 'zdown' || !!s.piece),
      piece: s.piece, color: s.color || null, step: s.label, kind: s.kind,
    };
  }
  const pieces = cycle.pieces.map(p => ({
    ...p, where: t < p.pickT ? 'tray' : t < p.placeT ? 'tool' : 'slot',
  }));
  return { t, robots, pieces };
}

function smooth(u) { u = Math.min(Math.max(u, 0), 1); return u * u * (3 - 2 * u); }
