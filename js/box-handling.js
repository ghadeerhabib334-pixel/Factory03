// 3D mechanical box-handling system:
// - Under-table vertical box store (8 stacked empty 5x5 boxes) + push-up cylinder (CYL-3)
// - Back tabletop telescopic pneumatic pusher & clamp cylinder (CYL-1) with ] jaw
// - Under-table vertical Z-stroke pop-up barrier cylinder (CYL-2) mounted directly underneath the table
import * as THREE from 'three';
import { TABLE, BOX, boxSpec, BOX_STORE, BOX_CLAMP } from './config.js';
import { P } from './robot.js';
export { computeBoxSwapState, conveyorSlotX, isConveyorFull, stepConveyorBoxes } from './box-handling-logic.js';

function tag(mesh, info) {
  mesh.userData.info = info;
  return mesh;
}

const MAT = {
  alu: new THREE.MeshStandardMaterial({ color: 0xaab4c2, metalness: 0.72, roughness: 0.32 }),
  barrel: new THREE.MeshStandardMaterial({ color: 0xbcc6d4, metalness: 0.65, roughness: 0.28 }),
  darkSteel: new THREE.MeshStandardMaterial({ color: 0x283242, metalness: 0.55, roughness: 0.5 }),
  endCap: new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.5, roughness: 0.45 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xe6edf5, metalness: 0.92, roughness: 0.14 }),
  jaw: new THREE.MeshStandardMaterial({ color: 0xd0d8e4, metalness: 0.75, roughness: 0.28 }),
  pad: new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.9 }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45, metalness: 0.2 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xc89d3c, metalness: 0.75, roughness: 0.3 }),
  valve: new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.45, metalness: 0.2 }),
};

/**
 * Build a machined U-shaped ] clamping/pusher jaw for CYL-1.
 * Local origin is at the inner contact face center (x = 0, y = jaw mid-height, z = 0).
 */
function makeUJaw(dir, info, boxSize = BOX.size) {
  const g = new THREE.Group();
  const innerW = boxSize + 2; // 2 mm clearance around active box size
  const t = BOX_CLAMP.jawThick;
  const h = BOX_CLAMP.jawHeight;
  const arm = BOX_CLAMP.jawArmLen;
  const outerW = innerW + 2 * t;

  const zSign = -dir;

  const back = new THREE.Mesh(new THREE.BoxGeometry(outerW, h, t), MAT.jaw);
  back.position.set(0, 0, -zSign * (t / 2));
  tag(back, info);
  g.add(back);

  const pad = new THREE.Mesh(new THREE.BoxGeometry(innerW - 8, h - 4, 2.5), MAT.pad);
  pad.position.set(0, 0, zSign * 1.25);
  tag(pad, info);
  g.add(pad);

  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(t, h, arm), MAT.jaw);
    side.position.set(sx * (innerW / 2 + t / 2), 0, zSign * (arm / 2));
    tag(side, info);
    g.add(side);
  }

  return g;
}

export class BoxHandlingSystem {
  constructor(makeBoxGroup) {
    this.group = new THREE.Group();
    this._makeBoxGroup = makeBoxGroup;
    this._grid = BOX.grid;
    this._barrierY = BOX_CLAMP.barrierY;
    this._liveState = { phase: 'clamped', stock: BOX_STORE.capacity, clamped: true };

    this._buildMagazine(makeBoxGroup);
    this._buildBackPusher();
    this._buildBarrierCylinder(BOX.grid);
  }

  _buildMagazine(makeBoxGroup) {
    const mg = new THREE.Group();
    const ap = BOX_STORE.aperture;
    const topH = -TABLE.thickness;
    const botH = BOX_STORE.lifterBaseH;
    const frameH = topH - botH;

    const magInfo = {
      title: 'Under-Table Empty Box Store',
      text: `Vertical gravity-guided magazine under the central table aperture holding up to ${BOX_STORE.capacity} spare empty 5×5 boxes (20×20 cm).`,
      live: () => `Stock: ${this._liveState.stock} / ${BOX_STORE.capacity} empty boxes · Phase: ${this._liveState.phase}`,
    };

    const base = new THREE.Mesh(new THREE.BoxGeometry(260, 14, 260), MAT.darkSteel);
    base.position.set(0, botH + 7, 0);
    tag(base, magInfo);
    mg.add(base);

    const postOff = ap / 2 + 12;
    this.magazineGuides = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(20, frameH, 20), MAT.alu);
      post.position.set(sx * postOff, botH + frameH / 2, sz * postOff);
      tag(post, magInfo);
      mg.add(post);

      const guide = new THREE.Mesh(new THREE.BoxGeometry(10, 290, 10), MAT.yellow);
      guide.position.set(sx * (ap / 2 + 2), topH - 145, sz * (ap / 2 + 2));
      guide.userData.sx = sx;
      guide.userData.sz = sz;
      tag(guide, magInfo);
      this.magazineGuides.push(guide);
      mg.add(guide);
    }

    for (const ty of [topH - 14, -310]) {
      for (const sz of [-1, 1]) {
        const barX = new THREE.Mesh(new THREE.BoxGeometry(postOff * 2 + 20, 16, 14), MAT.darkSteel);
        barX.position.set(0, ty, sz * postOff);
        tag(barX, magInfo);
        mg.add(barX);
      }
      for (const sx of [-1, 1]) {
        const barZ = new THREE.Mesh(new THREE.BoxGeometry(14, 16, postOff * 2), MAT.darkSteel);
        barZ.position.set(sx * postOff, ty, 0);
        tag(barZ, magInfo);
        mg.add(barZ);
      }
    }

    const sens = new THREE.Mesh(new THREE.BoxGeometry(22, 16, 18), MAT.yellow);
    sens.position.set(postOff + 14, -100, 0);
    tag(sens, { title: 'Box Store Optical Sensor (B5)', text: 'Detects when empty boxes remain in the under-table magazine.' });
    mg.add(sens);

    const liftInfo = {
      title: 'Push-Up Lift Cylinder (CYL-3)',
      text: 'Vertical pneumatic elevator cylinder underneath the box store. Pushes the stack upward to feed the next empty 5×5 box flush onto the tabletop.',
      live: () => `Phase: ${this._liveState.phase} · Stock: ${this._liveState.stock}/${BOX_STORE.capacity}`,
    };
    const bodyH = BOX_STORE.lifterBodyH;
    const cylBody = new THREE.Mesh(new THREE.CylinderGeometry(24, 24, bodyH, 20), MAT.barrel);
    cylBody.position.set(0, botH + 14 + bodyH / 2, 0);
    tag(cylBody, liftInfo);
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(58, 18, 58), MAT.endCap);
    topCap.position.set(0, botH + 14 + bodyH, 0);
    tag(topCap, liftInfo);
    const botCap = new THREE.Mesh(new THREE.BoxGeometry(58, 18, 58), MAT.endCap);
    botCap.position.set(0, botH + 22, 0);
    tag(botCap, liftInfo);
    mg.add(cylBody, topCap, botCap);

    const liftValve = new THREE.Mesh(new THREE.BoxGeometry(22, 34, 20), MAT.valve);
    liftValve.position.set(-40, botH + bodyH - 20, 0);
    tag(liftValve, liftInfo);
    this.lifterLedMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x000000 });
    const liftLed = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), this.lifterLedMat);
    liftLed.position.set(-52, botH + bodyH - 12, 0);
    mg.add(liftValve, liftLed);

    this.lifterRodTopY = botH + 14 + bodyH;
    this.lifterRod = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 1, 16), MAT.chrome);
    tag(this.lifterRod, liftInfo);
    mg.add(this.lifterRod);

    this.lifterGuideRods = [];
    for (const gx of [-44, 44]) {
      const gr = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 1, 12), MAT.chrome);
      gr.position.x = gx;
      tag(gr, liftInfo);
      this.lifterGuideRods.push(gr);
      mg.add(gr);
    }

    this.elevatorPlate = new THREE.Group();
    this.elevatorPlateMesh = new THREE.Mesh(new THREE.BoxGeometry(BOX.size + 4, 10, BOX.size + 4), MAT.darkSteel);
    this.elevatorPlateMesh.position.y = -5;
    tag(this.elevatorPlateMesh, liftInfo);
    this.elevatorPlate.add(this.elevatorPlateMesh);
    mg.add(this.elevatorPlate);

    this.stackBoxes = [];
    this._rebuildStackBoxes(BOX.grid);

    this.group.add(mg);
  }

  _rebuildStackBoxes(grid) {
    const spec = boxSpec(grid);
    for (const b of this.stackBoxes) this.elevatorPlate.remove(b);
    this.stackBoxes = [];
    for (let i = 0; i < BOX_STORE.capacity; i++) {
      const b = this._makeBoxGroup({
        title: `Spare Empty Box #${i + 1}`,
        text: `Empty ${spec.grid}×${spec.grid} chocolate box (${spec.size / 10}×${spec.size / 10} cm) staged in the under-table store, waiting to be pushed up to the tabletop.`,
      }, spec.grid);
      b.position.set(0, i * BOX_STORE.stackPitch, 0);
      this.stackBoxes.push(b);
      this.elevatorPlate.add(b);
    }
  }

  _buildBackPusher() {
    const bg = new THREE.Group();
    const y0 = BOX_CLAMP.backBodyStartY;
    const y1 = BOX_CLAMP.backBodyEndY;
    const bodyLen = y1 - y0;
    const hMid = BOX_CLAMP.frontRaiseH;

    const info = {
      title: 'Back Clamping & Ejector Cylinder (CYL-1)',
      text: '2-stage telescopic pneumatic cylinder with ] U-jaw. Holds the box against the front straight barrier during filling, then extends forward to push the filled box onto the output conveyor belt.',
      live: () => `Phase: ${this._liveState.phase} · Clamped: ${this._liveState.clamped ? 'YES' : 'NO'}`,
    };

    const mount = new THREE.Mesh(new THREE.BoxGeometry(74, 8, bodyLen + 12), MAT.darkSteel);
    mount.position.copy(P(0, (y0 + y1) / 2, 4));
    tag(mount, info);
    bg.add(mount);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, bodyLen - 20, 20), MAT.barrel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.copy(P(0, (y0 + y1) / 2, hMid + 5));
    tag(barrel, info);
    bg.add(barrel);

    for (const cy of [y0 + 8, y1 - 8]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(44, 34, 16), MAT.endCap);
      cap.position.copy(P(0, cy, hMid + 5));
      tag(cap, info);
      const fit = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 12, 10), MAT.brass);
      fit.position.copy(P(16, cy, hMid + 24));
      bg.add(cap, fit);
    }

    const valve = new THREE.Mesh(new THREE.BoxGeometry(18, 22, 34), MAT.valve);
    valve.position.copy(P(-32, y0 + 55, hMid + 4));
    tag(valve, info);
    this.backLedMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x000000 });
    const led = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8), this.backLedMat);
    led.position.copy(P(-32, y0 + 55, hMid + 18));
    bg.add(valve, led);

    this.backStage2 = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 1, 16), MAT.alu);
    this.backStage2.rotation.x = Math.PI / 2;
    tag(this.backStage2, info);
    this.backRod = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 1, 16), MAT.chrome);
    this.backRod.rotation.x = Math.PI / 2;
    tag(this.backRod, info);
    bg.add(this.backStage2, this.backRod);

    this.backGroup = bg;
    this._backInfo = info;
    this.backJaw = makeUJaw(-1, info, BOX.size);
    bg.add(this.backJaw);

    this.group.add(bg);
  }

  _buildBarrierCylinder(grid = BOX.grid) {
    if (this.barrierGroup) this.group.remove(this.barrierGroup);
    const spec = boxSpec(grid);
    const fg = new THREE.Group();
    this.barrierGroup = fg;
    const by = spec.barrierY;
    this._barrierY = by;
    const barW = spec.barrierWidth;
    const barH = BOX_CLAMP.barrierHeight;
    const barT = BOX_CLAMP.barrierThick;
    const bodyLen = BOX_CLAMP.barrierBodyLen;
    const underH = -TABLE.thickness;

    const info = {
      title: 'Under-Table Vertical Stop Cylinder (CYL-2)',
      text: 'Pneumatic pop-up barrier cylinder mounted underneath the table. Moves vertically along Z to raise the horizontal stop bar above the tabletop during filling and retract it flush below the table before ejection.',
      live: () => `Phase: ${this._liveState.phase} · Z-Barrier: ${this._liveState.clamped ? 'UP (LOCKED)' : 'DOWN (OPEN)'}`,
    };

    // Under-table steel mounting flange bolted to underside of tabletop
    const mount = new THREE.Mesh(new THREE.BoxGeometry(barW + 24, 10, 56), MAT.darkSteel);
    mount.position.copy(P(0, by, underH - 5));
    tag(mount, info);
    fg.add(mount);

    // Vertical pneumatic cylinder barrel hanging under the table
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, bodyLen - 16, 20), MAT.barrel);
    barrel.position.copy(P(0, by, underH - 10 - bodyLen / 2));
    tag(barrel, info);
    fg.add(barrel);

    // Top & bottom end caps + brass fittings
    for (const ch of [underH - 16, underH - 10 - bodyLen + 6]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(40, 14, 40), MAT.endCap);
      cap.position.copy(P(0, by, ch));
      tag(cap, info);
      const fit = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 12, 10), MAT.brass);
      fit.rotation.z = Math.PI / 2;
      fit.position.copy(P(25, by, ch));
      fg.add(cap, fit);
    }

    // Solenoid valve & status LED mounted on side of under-table barrel
    const valve = new THREE.Mesh(new THREE.BoxGeometry(20, 32, 22), MAT.valve);
    valve.position.copy(P(-32, by, underH - 60));
    tag(valve, info);
    this.barrierLedMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x000000 });
    const led = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8), this.barrierLedMat);
    led.position.copy(P(-44, by, underH - 56));
    fg.add(valve, led);

    // Tabletop slot trim bezel around the pop-up barrier slot
    const slotRim = new THREE.Mesh(new THREE.BoxGeometry(barW + 14, 3, barT + 8), MAT.darkSteel);
    slotRim.position.copy(P(0, by, 0.5));
    tag(slotRim, info);
    fg.add(slotRim);

    // Vertical piston rod + twin guide rods extending along Z (height)
    this.barrierRodBaseH = underH - 12;
    this.barrierRod = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 1, 14), MAT.chrome);
    tag(this.barrierRod, info);
    fg.add(this.barrierRod);

    this.barrierGuideRods = [];
    for (const gx of [-barW * 0.36, barW * 0.36]) {
      const gr = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 1, 12), MAT.chrome);
      gr.position.copy(P(gx, by, underH));
      tag(gr, info);
      this.barrierGuideRods.push(gr);
      fg.add(gr);
    }

    // Moving horizontal straight stop bar (travels vertically along Z)
    this.barrierHead = new THREE.Group();
    const barMesh = new THREE.Mesh(new THREE.BoxGeometry(barW, barH, barT), MAT.jaw);
    tag(barMesh, info);
    const padMesh = new THREE.Mesh(new THREE.BoxGeometry(barW - 8, barH - 4, 2.5), MAT.pad);
    padMesh.position.z = -(barT / 2 + 1.25); // faces +planY (toward box front)
    tag(padMesh, info);
    const topStrip = new THREE.Mesh(new THREE.BoxGeometry(barW + 2, 3, barT + 1), MAT.yellow);
    topStrip.position.y = barH / 2 + 1.5;
    tag(topStrip, info);
    this.barrierHead.add(barMesh, padMesh, topStrip);
    fg.add(this.barrierHead);

    this.group.add(fg);
  }

  /** Reconfigure magazine guides, spare stack, CYL-1 U-jaw, and under-table Z barrier for 2x2 / 3x3 / 5x5 boxes. */
  setBoxGrid(grid) {
    const spec = boxSpec(grid);
    this._grid = spec.grid;

    // 1. Reposition yellow corner guides & resize elevator plate
    const gOff = spec.aperture / 2 + 2;
    for (const g of this.magazineGuides) {
      g.position.x = g.userData.sx * gOff;
      g.position.z = g.userData.sz * gOff;
    }
    const plateScale = (spec.size + 4) / (BOX.size + 4);
    this.elevatorPlateMesh.scale.set(plateScale, 1, plateScale);

    // 2. Rebuild stacked spare boxes at new physical size & grid
    this._rebuildStackBoxes(spec.grid);

    // 3. Swap CYL-1 ] U-jaw to match active box width
    const prevJawPos = this.backJaw.position.clone();
    this.backGroup.remove(this.backJaw);
    this.backJaw = makeUJaw(-1, this._backInfo, spec.size);
    this.backJaw.position.copy(prevJawPos);
    this.backGroup.add(this.backJaw);

    // 4. Reposition & resize under-table Z barrier cylinder (CYL-2)
    this._buildBarrierCylinder(spec.grid);
    this.group.traverse(obj => {
      if (obj.isMesh) { obj.castShadow = true; obj.receiveShadow = true; }
    });
  }

  /** Apply computed kinematic state to all 3D meshes. */
  apply(sw, { air = true, stock = BOX_STORE.capacity } = {}) {
    this._liveState = { phase: sw.phase, stock, clamped: sw.clamped };

    // 1. Under-table elevator plate, stacked empty boxes & CYL-3 rod
    this.elevatorPlate.position.set(0, sw.plateH, 0);
    for (let i = 0; i < this.stackBoxes.length; i++) {
      this.stackBoxes[i].visible = i < sw.visibleStackCount;
    }

    const rodLen = Math.max(4, sw.plateH - 8 - this.lifterRodTopY);
    const rodMidY = this.lifterRodTopY + rodLen / 2;
    this.lifterRod.scale.set(1, rodLen, 1);
    this.lifterRod.position.set(0, rodMidY, 0);
    for (const gr of this.lifterGuideRods) {
      gr.scale.set(1, rodLen, 1);
      gr.position.y = rodMidY;
    }

    // 2. Back telescopic pusher cylinder (CYL-1) & ] jaw
    const hMid = BOX_CLAMP.frontRaiseH;
    this.backJaw.position.copy(P(0, sw.backJawY, hMid));

    const barrelFrontY = BOX_CLAMP.backBodyStartY;
    const jawBackY = sw.backJawY + BOX_CLAMP.jawThick;
    const totalExt = Math.max(4, barrelFrontY - jawBackY);
    const stage2Ext = Math.min(totalExt * 0.55, 310);
    const stage2TipY = barrelFrontY - stage2Ext;

    this.backStage2.scale.set(1, Math.max(4, stage2Ext), 1);
    this.backStage2.position.copy(P(0, (barrelFrontY + stage2TipY) / 2, hMid + 2));

    const innerLen = Math.max(4, stage2TipY - jawBackY + 12);
    this.backRod.scale.set(1, innerLen, 1);
    this.backRod.position.copy(P(0, (stage2TipY + jawBackY) / 2, hMid + 2));

    // 3. Under-table vertical Z-stroke barrier cylinder (CYL-2)
    const by = this._barrierY;
    const bh = sw.barrierH;
    this.barrierHead.position.copy(P(0, by, bh));
    const barBottomH = bh - BOX_CLAMP.barrierHeight / 2;
    const zRodLen = Math.max(4, barBottomH - this.barrierRodBaseH);
    const zRodMidH = this.barrierRodBaseH + zRodLen / 2;
    this.barrierRod.scale.set(1, zRodLen, 1);
    this.barrierRod.position.copy(P(0, by, zRodMidH));
    for (const gr of this.barrierGuideRods) {
      gr.scale.set(1, zRodLen, 1);
      gr.position.y = zRodMidH;
    }

    // 4. Pneumatic solenoid LEDs
    const ledOn = air ? 0x00c8ff : 0x000000;
    const clampOn = air ? 0x22c55e : 0x000000;
    this.lifterLedMat.emissive.setHex(sw.lifterActive ? ledOn : 0x000000);
    this.backLedMat.emissive.setHex(sw.pusherActive ? ledOn : (sw.clamped ? clampOn : 0x000000));
    this.barrierLedMat.emissive.setHex(sw.barrierActive ? (sw.clamped ? clampOn : ledOn) : 0x000000);
  }
}
