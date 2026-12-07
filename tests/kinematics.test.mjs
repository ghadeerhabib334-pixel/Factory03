import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ik, fk } from '../js/kinematics.js';
import { ROBOTS, VALID_BOX_GRIDS } from '../js/config.js';
import { slotXY } from '../js/sequencer.js';

test('fk(ik(p)) == p for reachable points', () => {
  for (const r of ROBOTS) {
    for (let i = 0; i < 500; i++) {
      const p = { x: -700 + Math.random() * 1400, y: (Math.random() - 0.5) * 300 };
      const c = ik(p, r);
      if (!c) continue;
      const q = fk(c.x1, c.x2, r);
      assert.ok(Math.abs(q.x - p.x) < 1e-6 && Math.abs(q.y - p.y) < 1e-6, `${r.id} ${JSON.stringify(p)}`);
    }
  }
});

test('wall-mounted arm reaches all 4 trays (40x80 cm full depth) and all 25 central 5x5 box slots', () => {
  assert.equal(ROBOTS.length, 1);
  const r = ROBOTS[0];
  for (const x of [-944, -350, 0, 350, 944]) {
    for (const y of [-374, 0, 374]) {
      const c = ik({ x, y }, r);
      assert.ok(c !== null, `${r.id} cannot reach (${x}, ${y})`);
    }
  }
  for (const g of VALID_BOX_GRIDS) {
    for (let rIdx = 0; rIdx < g; rIdx++) {
      for (let cIdx = 0; cIdx < g; cIdx++) {
        const pt = slotXY(rIdx, cIdx, g);
        assert.ok(ik(pt, r) !== null, `${r.id} cannot reach ${g}x${g} box slot (${rIdx},${cIdx})`);
      }
    }
  }
});

test('unreachable points return null', () => {
  const r = ROBOTS[0];
  assert.equal(ik({ x: 0, y: r.railY - 950 }, r), null);  // beyond link length (890)
  assert.equal(ik({ x: 2000, y: 0 }, r), null);            // carriage limit (1880)
});
