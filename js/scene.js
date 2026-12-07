// 3D station scene: 1-arm wall-mounted sorting station with table underneath, large trays
// (30..45 random chocolates), central 3x3 box, output conveyor, interactive 3D HMI screen,
// wall-mounted PLC cabinet, camera presets, workspace overlay, and pneumatic box-swap animation.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  COLORS, COLOR_HEX, TABLE, CHOC, TRAY, TRAY_X, MAX_PIECES_PER_TRAY,
  BOX, boxSpec, BOX_ZONE_RADIUS, CONVEYOR, BOX_STORE, ROBOTS,
} from './config.js';
import { slotXY } from './sequencer.js';
import { ChocoRobot, P } from './robot.js';
import { IndustrialCell } from './industrial.js';
import { BoxHandlingSystem, computeBoxSwapState } from './box-handling.js';
import { FactoryEnvironment } from './factory-env.js';
import { HumanViewController } from './human-view.js';

export const CAMERA_PRESETS = {
  Iso:      { pos: [0, 1450, 2150], target: [0, 140, 80] },
  Top:      { pos: [0, 2750, 140],  target: [0, 0, 60] },
  Front:    { pos: [0, 560, 2250],  target: [0, 180, 60] },
  Box:      { pos: [280, 440, 460], target: [0, 40, 0] },
  BoxStore: { pos: [520, 260, 760], target: [0, -140, -60] },
  Conveyor: { pos: [-160, 560, 1280], target: [-160, 30, -CONVEYOR.y] },
  HMI:      { pos: [740, 470, 1250], target: [720, 340, -CONVEYOR.y + 30] },
  Cabinet:  { pos: [2280, 280, 500], target: [2460, 180, -370] },
};

function tag(mesh, info) { mesh.userData.info = info; return mesh; }

function isVisibleInHierarchy(obj) {
  let cur = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function makeSymbolTexture(symbol, bgHex, fgHex, subText = '') {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bgHex;
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = fgHex;
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.fillStyle = fgHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = subText ? 'bold 64px sans-serif' : 'bold 76px sans-serif';
  ctx.fillText(symbol, 64, subText ? 54 : 66);
  if (subText) {
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(subText, 64, 102);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function makeRecycleIconTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 190px sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(6, 78, 59, 0.85)';
  ctx.strokeText('♻', 128, 128);
  ctx.fillStyle = '#22c55e';
  ctx.fillText('♻', 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

const COIN_FACE_TEX = makeSymbolTexture('$', '#f59e0b', '#fef08a');
const RECYCLE_ICON_TEX = makeRecycleIconTexture();

function makeCoinMesh(boxNumber) {
  const g = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24, emissive: 0x78350f, emissiveIntensity: 0.35, metalness: 0.85, roughness: 0.22,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: COIN_FACE_TEX, emissive: 0x92400e, emissiveIntensity: 0.25, metalness: 0.55, roughness: 0.3,
  });

  const disc = new THREE.Mesh(new THREE.CylinderGeometry(28, 28, 8, 24), goldMat);
  disc.rotation.x = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(25, 3.2, 10, 24), goldMat);
  const f1 = new THREE.Mesh(new THREE.CircleGeometry(22, 24), faceMat);
  f1.position.z = 4.3;
  const f2 = new THREE.Mesh(new THREE.CircleGeometry(22, 24), faceMat);
  f2.rotation.y = Math.PI;
  f2.position.z = -4.3;

  const info = {
    title: `Collect Box #${boxNumber} (+1 Coin)`,
    text: 'Click this rotating golden coin to collect the completed box from the conveyor and earn +1 coin.',
  };
  for (const m of [disc, rim, f1, f2]) {
    m.userData.info = info;
    m.userData.action = 'collectBox';
    m.userData.boxNumber = boxNumber;
    g.add(m);
  }
  g.position.set(0, 82, 0);
  g.visible = false;
  return g;
}

function makeRecycleMarker(size, info, action, extraData = {}) {
  const mat = new THREE.MeshBasicMaterial({
    map: RECYCLE_ICON_TEX,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  m.rotation.x = -Math.PI / 2;
  m.userData.info = info;
  m.userData.action = action;
  Object.assign(m.userData, extraData);
  m.visible = false;
  return m;
}

function makeChocolate(color, idx) {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.55, metalness: 0.05 });
  const topMat = new THREE.MeshStandardMaterial({ color: COLOR_HEX[color], roughness: 0.3, metalness: 0.15 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(CHOC.diameter * 0.48, CHOC.diameter * 0.5, CHOC.height * 0.65, 16), baseMat);
  base.position.y = CHOC.height * 0.325;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(CHOC.diameter * 0.38, CHOC.diameter * 0.48, CHOC.height * 0.38, 16), topMat);
  cap.position.y = CHOC.height * 0.82;
  const info = { title: `${color} chocolate #${idx + 1}`, text: `Round praline (Ø ${CHOC.diameter} mm × ${CHOC.height} mm), pickable by the wall-mounted biglide arm.` };
  tag(base, info); tag(cap, info);
  g.add(base, cap);
  return g;
}

export function makeBoxGroup(customInfo = null, grid = BOX.grid) {
  const g = new THREE.Group();
  const spec = boxSpec(grid);
  const N = spec.grid, S = spec.size, W = spec.wall, F = spec.floor, t = 4;
  const outerMat = new THREE.MeshStandardMaterial({ color: 0x4b382a, roughness: 0.7 });
  const divMat = new THREE.MeshStandardMaterial({ color: 0xd4b483, roughness: 0.75 });
  const info = customInfo || { title: `${N}×${N} Chocolate Box (${S / 10}×${S / 10} cm)`, text: `Central sorting box (${S} × ${S} mm, ${N * N} slots at ${spec.pitch} mm pitch).` };

  const floor = new THREE.Mesh(new THREE.BoxGeometry(S, F, S), outerMat);
  floor.position.y = F / 2;
  tag(floor, info);
  g.add(floor);

  const walls = [
    [S, W, t, 0, W / 2, -S / 2 + t / 2],
    [S, W, t, 0, W / 2,  S / 2 - t / 2],
    [t, W, S, -S / 2 + t / 2, W / 2, 0],
    [t, W, S,  S / 2 - t / 2, W / 2, 0],
  ];
  for (const [w, h, d, x, y, z] of walls) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), outerMat);
    m.position.set(x, y, z);
    tag(m, info);
    g.add(m);
  }
  const mid = (N - 1) / 2;
  for (let i = 0; i < N - 1; i++) {
    const off = (i + 0.5 - mid) * spec.pitch;
    const dx = new THREE.Mesh(new THREE.BoxGeometry(2, W - 4, S - 2 * t), divMat);
    dx.position.set(off, (W - 4) / 2 + F, 0);
    tag(dx, info);
    const dz = new THREE.Mesh(new THREE.BoxGeometry(S - 2 * t, W - 4, 2), divMat);
    dz.position.set(0, (W - 4) / 2 + F, off);
    tag(dz, info);
    g.add(dx, dz);
  }
  return g;
}

export class StationScene {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x161d26);
    this.scene.fog = new THREE.FogExp2(0x161d26, 0.000048);

    this.camera = new THREE.PerspectiveCamera(46, 1, 10, 22000);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxDistance = 5800;
    this.controls.minDistance = 220;

    this.humanView = new HumanViewController(this.camera, canvas, locked => {
      opts.onPointerLockChange?.(locked);
    });

    this.hemiLight = new THREE.HemisphereLight(0xeef5ff, 0x384152, 0.92);
    this.scene.add(this.hemiLight);
    this.dirLight = new THREE.DirectionalLight(0xfff9f0, 1.18);
    this.dirLight.position.set(1400, 3200, 1900);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(2048, 2048);
    this.dirLight.shadow.camera.near = 500;
    this.dirLight.shadow.camera.far = 8500;
    const sc = 2600;
    this.dirLight.shadow.camera.left = -sc;
    this.dirLight.shadow.camera.right = sc;
    this.dirLight.shadow.camera.top = sc;
    this.dirLight.shadow.camera.bottom = -sc;
    this.dirLight.shadow.bias = -0.0005;
    this.scene.add(this.dirLight);

    this.fillLight = new THREE.DirectionalLight(0x9ec5fe, 0.42);
    this.fillLight.position.set(-1600, 1800, -1500);
    this.scene.add(this.fillLight);

    // Realistic industrial factory hall surrounding the sorting cell
    this.factoryEnv = new FactoryEnvironment();
    this.scene.add(this.factoryEnv.group);

    this._buildTable();
    this._buildTrays();
    this._buildConveyor();
    this._buildRecycleMarkers();

    // Industrial hardware: operator console, stack light, vision gantry, PLC cabinet
    this.industrial = new IndustrialCell();
    this.scene.add(this.industrial.group);

    // Under-table box store, push-up lifter & tabletop clamping/pusher cylinders
    this.boxHandling = new BoxHandlingSystem(makeBoxGroup);
    this.scene.add(this.boxHandling.group);

    // Central active box + group for chocolates already placed before a mid-box tray refill
    this.boxGrid = BOX.grid;
    this.boxGroup = makeBoxGroup(null, this.boxGrid);
    this.boxGroup.position.copy(P(BOX.center.x, BOX.center.y, 0));
    this.preFilledGroup = new THREE.Group();
    this._preFilledKey = '';
    this.boxGroup.add(this.preFilledGroup);
    this.scene.add(this.boxGroup);

    // 2 robots (R1 top, R2 bottom)
    this.robots = {};
    for (const def of ROBOTS) {
      const rb = new ChocoRobot(def);
      this.robots[def.id] = rb;
      this.scene.add(rb.group);
    }

    // Pool of chocolate meshes (up to MAX_PIECES_PER_TRAY = 45 per colour)
    this.chocs = {};
    this.chocGroup = new THREE.Group();
    this.scene.add(this.chocGroup);
    for (const color of COLORS) {
      for (let i = 0; i < MAX_PIECES_PER_TRAY; i++) {
        const id = `${color}-${i}`;
        const m = makeChocolate(color, i);
        m.visible = false;
        this.chocs[id] = m;
        this.chocGroup.add(m);
      }
    }

    this._buildWorkspaceOverlay();
    this._enableStationShadows();
    this.setCameraPreset('Iso');
    this.resize();
  }

  _enableStationShadows() {
    const groups = [this.traysGroup, this.conveyorGroup, this.industrial.group, this.boxHandling.group, this.boxGroup, this.chocGroup];
    for (const rb of Object.values(this.robots)) groups.push(rb.group);
    for (const grp of groups) {
      grp.traverse(obj => {
        if (obj.isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
    }
  }

  _buildTable() {
    const g = new THREE.Group();
    const topMat = new THREE.MeshStandardMaterial({ color: 0x232a36, roughness: 0.75, metalness: 0.15 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x323b49, roughness: 0.5, metalness: 0.5 });
    const tableInfo = { title: 'Workstation table', text: `Sorting table (${TABLE.length} × ${TABLE.width} mm) positioned directly under the wall-mounted robot arm, with central ${BOX_STORE.aperture}×${BOX_STORE.aperture} mm box-feed aperture.` };

    const T = TABLE.thickness;
    const halfL = TABLE.length / 2;
    const halfW = TABLE.width / 2;
    const apHalf = BOX_STORE.aperture / 2; // 72
    const slabs = [
      [halfL - apHalf, TABLE.width, -(halfL + apHalf) / 2, 0],
      [halfL - apHalf, TABLE.width,  (halfL + apHalf) / 2, 0],
      [BOX_STORE.aperture, halfW - apHalf, 0,  (halfW + apHalf) / 2],
      [BOX_STORE.aperture, halfW - apHalf, 0, -(halfW + apHalf) / 2],
    ];
    for (const [w, d, cx, cy] of slabs) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, T, d), topMat);
      m.position.copy(P(cx, cy, -T / 2));
      m.castShadow = true;
      m.receiveShadow = true;
      tag(m, tableInfo);
      g.add(m);
    }

    const rimT = 6;
    const ap = BOX_STORE.aperture;
    for (const [w, d, cx, cy] of [
      [ap + rimT * 2, rimT, 0,  apHalf + rimT / 2],
      [ap + rimT * 2, rimT, 0, -apHalf - rimT / 2],
      [rimT, ap, -apHalf - rimT / 2, 0],
      [rimT, ap,  apHalf + rimT / 2, 0],
    ]) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 4, d), frameMat);
      rim.position.copy(P(cx, cy, 0));
      tag(rim, tableInfo);
      g.add(rim);
    }

    this._tableTopMat = topMat;
    this._tableFrameMat = frameMat;
    this.apertureInsertGroup = new THREE.Group();
    g.add(this.apertureInsertGroup);

    for (const lx of [-920, 920]) for (const lz of [-350, 350]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(55, TABLE.legHeight - TABLE.thickness, 55), frameMat);
      leg.position.set(lx, -TABLE.thickness - (TABLE.legHeight - TABLE.thickness) / 2, lz);
      g.add(leg);
    }
    this.scene.add(g);
  }

  _rebuildApertureInsert(grid) {
    while (this.apertureInsertGroup.children.length) {
      this.apertureInsertGroup.remove(this.apertureInsertGroup.children[0]);
    }
    const spec = boxSpec(grid);
    const outerHalf = BOX_STORE.aperture / 2;
    const innerHalf = spec.aperture / 2;
    if (innerHalf >= outerHalf - 1) return;

    const T = TABLE.thickness;
    const strip = outerHalf - innerHalf;
    const info = {
      title: `Quick-Change Aperture Collar (${spec.grid}×${spec.grid})`,
      text: `Machined steel tabletop insert adapting the ${BOX_STORE.aperture}×${BOX_STORE.aperture} mm box opening to ${spec.aperture}×${spec.aperture} mm for ${spec.size / 10}×${spec.size / 10} cm boxes.`,
    };
    const pieces = [
      [strip, BOX_STORE.aperture, -(innerHalf + strip / 2), 0],
      [strip, BOX_STORE.aperture,  (innerHalf + strip / 2), 0],
      [spec.aperture, strip, 0,  (innerHalf + strip / 2)],
      [spec.aperture, strip, 0, -(innerHalf + strip / 2)],
    ];
    for (const [w, d, cx, cy] of pieces) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, T, d), this._tableFrameMat);
      m.position.copy(P(cx, cy, -T / 2));
      m.castShadow = true;
      m.receiveShadow = true;
      tag(m, info);
      this.apertureInsertGroup.add(m);
    }
  }

  setBoxGrid(grid) {
    const spec = boxSpec(grid);
    if (spec.grid === this.boxGrid) return;
    this.boxGrid = spec.grid;

    const prevPos = this.boxGroup.position.clone();
    const prevVis = this.boxGroup.visible;
    this.boxGroup.remove(this.preFilledGroup);
    this.scene.remove(this.boxGroup);

    this.boxGroup = makeBoxGroup(null, spec.grid);
    this.boxGroup.position.copy(prevPos);
    this.boxGroup.visible = prevVis;
    this.boxGroup.add(this.preFilledGroup);
    this.boxGroup.traverse(obj => {
      if (obj.isMesh) { obj.castShadow = true; obj.receiveShadow = true; }
    });
    this.scene.add(this.boxGroup);

    this._rebuildApertureInsert(spec.grid);
    this.boxHandling.setBoxGrid(spec.grid);
    this._preFilledKey = '';
  }

  _buildTrays() {
    this.traysGroup = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x8f97a3, roughness: 0.7, metalness: 0.1 });
    for (const color of COLORS) {
      const tg = new THREE.Group();
      const sx = TRAY.sizeX, sy = TRAY.sizeY, f = TRAY.floor;
      const info = { title: `${color.toUpperCase()} chocolate tray`, text: `Feeder tray (${sx / 10} × ${sy / 10} cm) holding randomly scattered ${color} chocolates.` };

      const floor = new THREE.Mesh(new THREE.BoxGeometry(sx, f, sy), bodyMat);
      floor.position.y = f / 2;
      tag(floor, info);
      tg.add(floor);

      tg.position.copy(P(TRAY_X[color], 0, 0));
      this.traysGroup.add(tg);
    }
    this.scene.add(this.traysGroup);
  }

  _buildConveyor() {
    this.conveyorGroup = new THREE.Group();
    this.conveyorMeshes = new Map();
    this.beltSlats = [];
    this.convRollers = [];
    this.beltOffset = 0;

    const len = CONVEYOR.xMax - CONVEYOR.xMin;
    const midX = (CONVEYOR.xMin + CONVEYOR.xMax) / 2;
    const W = CONVEYOR.width;
    const beltW = W - 26;
    const cy = CONVEYOR.y;

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x9aa4b2, roughness: 0.35, metalness: 0.7 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x323b49, roughness: 0.5, metalness: 0.5 });
    const beltMat = new THREE.MeshStandardMaterial({ color: 0x161c24, roughness: 0.88, metalness: 0.08 });
    const slatMat = new THREE.MeshStandardMaterial({ color: 0x2a3444, roughness: 0.75, metalness: 0.15 });
    const rollerMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.85 });
    const motorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.5 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45 });

    const convInfo = {
      title: 'Output Conveyor Belt',
      text: `Motorized belt conveyor carrying filled boxes to the operator collection end. Click any rotating coin on the belt to collect it. Machine auto-pauses if > ${CONVEYOR.maxBeforePause} boxes accumulate.`,
    };

    const bed = new THREE.Mesh(new THREE.BoxGeometry(len, 28, beltW), beltMat);
    bed.position.copy(P(midX, cy, -14));
    tag(bed, convInfo);
    this.conveyorGroup.add(bed);

    for (const sy of [-W / 2 + 6, W / 2 - 6]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len + 16, 42, 12), frameMat);
      rail.position.copy(P(midX, cy + sy, -17));
      tag(rail, convInfo);
      this.conveyorGroup.add(rail);
    }

    this.beltPitch = 48;
    const slatCount = Math.floor(len / this.beltPitch);
    for (let i = 0; i < slatCount; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(7, 2, beltW - 10), slatMat);
      slat.position.copy(P(CONVEYOR.xMin + i * this.beltPitch, cy, 0.5));
      this.beltSlats.push(slat);
      this.conveyorGroup.add(slat);
    }

    for (const rx of [CONVEYOR.xMin, CONVEYOR.xMax]) {
      const roller = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, beltW + 4, 16), rollerMat);
      roller.rotation.x = Math.PI / 2;
      roller.position.copy(P(rx, cy, -14));
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(30, beltW + 6, 4), motorMat);
      roller.add(spoke);
      this.convRollers.push(roller);
      this.conveyorGroup.add(roller);
    }

    const motor = new THREE.Mesh(new THREE.CylinderGeometry(24, 24, 72, 16), motorMat);
    motor.rotation.x = Math.PI / 2;
    motor.position.copy(P(CONVEYOR.xMin - 8, cy - W / 2 - 42, -16));
    tag(motor, { title: 'Conveyor Drive Motor', text: '24 V DC brushless gearmotor driving the output belt toward the operator collection end.' });
    this.conveyorGroup.add(motor);

    const bumper = new THREE.Mesh(new THREE.BoxGeometry(10, 26, beltW - 8), yellowMat);
    bumper.position.copy(P(CONVEYOR.xMin + 14, cy, 13));
    tag(bumper, convInfo);
    this.conveyorGroup.add(bumper);

    const legH = TABLE.legHeight - 36;
    for (const lx of [CONVEYOR.xMin + 55, CONVEYOR.xMax - 55]) {
      for (const sy of [-W / 2 + 16, W / 2 - 16]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(34, legH, 34), legMat);
        leg.position.copy(P(lx, cy + sy, -36 - legH / 2));
        this.conveyorGroup.add(leg);
      }
    }

    const bridge = new THREE.Mesh(new THREE.BoxGeometry(240, 12, 46), frameMat);
    bridge.position.copy(P(0, -(TABLE.width / 2) - 18, -6));
    tag(bridge, convInfo);
    this.conveyorGroup.add(bridge);

    const sensBody = new THREE.Mesh(new THREE.BoxGeometry(20, 22, 16), yellowMat);
    sensBody.position.copy(P(45, cy - W / 2 - 6, 14));
    tag(sensBody, {
      title: 'Conveyor Accumulation Sensor (B6)',
      text: `Photoelectric sensor monitoring conveyor occupancy. Automatically pauses the machine when > ${CONVEYOR.maxBeforePause} boxes are on the belt and resumes once count drops to ≤ ${CONVEYOR.maxBeforePause}.`,
    });
    this.convSensorLedMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a });
    const sensLed = new THREE.Mesh(new THREE.BoxGeometry(10, 8, 8), this.convSensorLedMat);
    sensLed.position.copy(P(45, cy - W / 2 - 6, 28));
    this.conveyorGroup.add(sensBody, sensLed);

    this.scene.add(this.conveyorGroup);
  }

  _buildRecycleMarkers() {
    this.recycleGroup = new THREE.Group();
    this.trayRecycleMarkers = {};
    for (const color of COLORS) {
      const m = makeRecycleMarker(
        150,
        {
          title: `Refill ${color.toUpperCase()} Tray (-1 🪙)`,
          text: `The ${color} chocolate tray is empty. Click this ♻ symbol on the tray to refill it with 30–45 chocolates (costs 1).`,
        },
        'refillTray',
        { trayColor: color }
      );
      m.position.copy(P(TRAY_X[color], 0, TRAY.floor + 2));
      this.trayRecycleMarkers[color] = m;
      this.recycleGroup.add(m);
    }

    this.storeRecycleMarker = makeRecycleMarker(
      120,
      {
        title: 'Refill Under-Table Box Store (-1 🪙)',
        text: 'The under-table empty box store is empty (0/8). Click this ♻ symbol to reload 8 empty boxes (costs 1).',
      },
      'refillStore'
    );
    this.storeRecycleMarker.position.copy(P(0, 0, 4));
    this.recycleGroup.add(this.storeRecycleMarker);

    this.scene.add(this.recycleGroup);
  }

  addConveyorBox(boxNumber, filledGrid, startX = 0) {
    const N = filledGrid.length;
    const spec = boxSpec(N);
    const counts = { red: 0, blue: 0, green: 0, purple: 0 };
    let total = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const col = filledGrid[r][c];
      if (col) { counts[col]++; total++; }
    }
    const summary = COLORS.filter(c => counts[c]).map(c => `${counts[c]} ${c}`).join(', ') || 'empty';
    const info = {
      title: `Completed ${N}×${N} Box #${boxNumber} (${spec.size / 10}×${spec.size / 10} cm)`,
      text: `Filled with ${total}/${N * N} chocolates (${summary}). Click the rotating golden coin above this box to collect it (+1 coin).`,
    };
    const g = makeBoxGroup(info, N);
    let idx = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const col = filledGrid[r][c];
      if (!col) continue;
      const m = makeChocolate(col, idx++);
      const xy = slotXY(r, c, N);
      m.position.set(xy.x, BOX.floor, -xy.y);
      g.add(m);
    }
    const coin = makeCoinMesh(boxNumber);
    g.add(coin);

    g.position.copy(P(startX, CONVEYOR.y, 0));
    this.conveyorGroup.add(g);
    this.conveyorMeshes.set(boxNumber, { group: g, coin });
  }

  removeConveyorBox(boxNumber) {
    const entry = this.conveyorMeshes.get(boxNumber);
    if (!entry) return;
    this.conveyorGroup.remove(entry.group);
    this.conveyorMeshes.delete(boxNumber);
  }

  updateConveyor(boxes, dt, { beltRunning = false, blocked = false, timeSec = 0 } = {}) {
    for (const b of boxes) {
      const entry = this.conveyorMeshes.get(b.num);
      if (!entry) continue;
      entry.group.position.copy(P(b.x, CONVEYOR.y, 0));
      const arrived = b.targetX !== undefined ? Math.abs(b.x - b.targetX) < 2 : true;
      entry.coin.visible = arrived;
      if (arrived) {
        entry.coin.rotation.y = timeSec * 2.8 + b.num * 0.9;
        entry.coin.position.y = 82 + Math.sin(timeSec * 3.8 + b.num) * 6;
      }
    }
    if (beltRunning && dt > 0) {
      this.beltOffset = (this.beltOffset + dt * CONVEYOR.beltSpeed) % this.beltPitch;
      const len = CONVEYOR.xMax - CONVEYOR.xMin;
      for (let i = 0; i < this.beltSlats.length; i++) {
        const sx = CONVEYOR.xMax - ((i * this.beltPitch + this.beltOffset) % len);
        this.beltSlats[i].position.x = sx;
      }
      const dAng = (dt * CONVEYOR.beltSpeed) / 16;
      for (const r of this.convRollers) r.rotation.y += dAng;
    }
    this.convSensorLedMat.color.setHex(blocked ? 0xef4444 : 0x22c55e);
    this.convSensorLedMat.emissive.setHex(blocked ? 0xdc2626 : 0x16a34a);
  }

  _buildWorkspaceOverlay() {
    this.overlay = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(BOX_ZONE_RADIUS - 4, BOX_ZONE_RADIUS + 4, 64),
      new THREE.MeshBasicMaterial({ color: 0xffaa22, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 6, 0);
    this.overlay.add(ring);

    // 2 full-width overlapping workspaces (green top, red bottom) matching 2.png
    ROBOTS.forEach((r, idx) => {
      const q = r.quadrant;
      const yLift = 8 + idx * 3;
      const w = q.xMax - q.xMin, h = q.yMax - q.yMin;
      const cx = (q.xMin + q.xMax) / 2, cy = (q.yMin + q.yMax) / 2;

      const fill = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: r.accent, side: THREE.DoubleSide, transparent: true, opacity: 0.08, depthWrite: false })
      );
      fill.rotation.x = -Math.PI / 2;
      fill.position.copy(P(cx, cy, yLift));
      this.overlay.add(fill);

      const borderPts = [
        P(q.xMin, q.yMin, yLift + 2), P(q.xMax, q.yMin, yLift + 2),
        P(q.xMax, q.yMax, yLift + 2), P(q.xMin, q.yMax, yLift + 2),
        P(q.xMin, q.yMin, yLift + 2),
      ];
      this.overlay.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(borderPts),
        new THREE.LineBasicMaterial({ color: r.accent })
      ));

      const dot = new THREE.Mesh(
        new THREE.CylinderGeometry(12, 12, 6, 16),
        new THREE.MeshBasicMaterial({ color: r.accent })
      );
      dot.position.copy(P(r.wait.x, r.wait.y, 6));
      this.overlay.add(dot);
    });
    this.overlay.visible = false;
    this.scene.add(this.overlay);
  }

  setWorkspaceVisible(v) { this.overlay.visible = v; }
  setCabinetDoorVisible(v) { this.industrial.setCabinetDoorVisible(v); }
  setCabinetDoorOpen(open) { this.industrial.setCabinetDoorOpen(open); }
  triggerConsoleButton(name) { this.industrial.triggerButtonPress(name); }
  setRobotVisible(robotId, v) {
    if (this.robots[robotId]) this.robots[robotId].group.visible = !!v;
  }

  setHumanView(enabled) {
    if (enabled) {
      this.controls.enabled = false;
      this.camera.fov = 60;
      this.camera.updateProjectionMatrix();
      this.humanView.enable(true);
    } else {
      this.humanView.disable();
      this.camera.fov = 46;
      this.camera.updateProjectionMatrix();
      this.controls.enabled = true;
      this.setCameraPreset('Iso');
    }
  }

  isHumanView() { return this.humanView.enabled; }
  isPointerLocked() { return this.humanView.isLocked; }
  requestPointerLock() { this.humanView.requestPointerLock(); }

  _syncPreFilled(preFilled, grid = this.boxGrid) {
    const list = preFilled || [];
    const key = `${grid}|` + list.map(p => `${p.slot.r},${p.slot.c}:${p.color}`).join('|');
    if (key === this._preFilledKey) return;
    this._preFilledKey = key;
    while (this.preFilledGroup.children.length) {
      this.preFilledGroup.remove(this.preFilledGroup.children[0]);
    }
    list.forEach((p, idx) => {
      const m = makeChocolate(p.color, idx);
      const xy = slotXY(p.slot.r, p.slot.c, grid);
      m.position.set(xy.x, BOX.floor, -xy.y);
      this.preFilledGroup.add(m);
    });
  }

  setExplode(amount) {
    for (const r of ROBOTS) {
      const factor = r.rail === 'outer' ? 220 : 110;
      this.robots[r.id].group.position.y = amount * factor;
    }
    this.traysGroup.position.y = amount * 35;
  }

  setCameraPreset(name) {
    if (this.humanView.enabled) {
      this.humanView.disable();
      this.camera.fov = 46;
      this.camera.updateProjectionMatrix();
      this.controls.enabled = true;
    }
    const p = CAMERA_PRESETS[name] || CAMERA_PRESETS.Iso;
    this.camera.position.set(...p.pos);
    this.controls.target.set(...p.target);
    this.controls.update();
  }

  applyState(cycle, st, opts = {}) {
    for (const def of ROBOTS) {
      this.robots[def.id].setState(st.robots[def.id], opts);
    }
    this.industrial.update({
      mode: opts.mode || 'idle',
      playing: !!opts.playing,
      eStop: !!opts.eStop,
      timeSec: opts.timeSec || 0,
      dt: opts.dt || 0,
      autoSwap: !!opts.autoSwap,
      conveyorPaused: !!opts.conveyorPaused,
      boxesDone: opts.boxesDone ?? 0,
      coins: opts.coins ?? 0,
      conveyorCount: opts.conveyorCount ?? 0,
      boxStock: opts.boxStock ?? BOX_STORE.capacity,
      trayStock: opts.trayStock,
      trayCap: opts.trayCap,
      robotState: st.robots[ROBOTS[0].id],
      pattern: cycle.pattern,
    });

    const activeGrid = cycle.grid || cycle.pattern?.length || this.boxGrid;
    if (activeGrid !== this.boxGrid) this.setBoxGrid(activeGrid);

    const sw = computeBoxSwapState(opts.swapProgress ?? -1, {
      stock: opts.boxStock ?? BOX_STORE.capacity,
      hasActiveBox: opts.hasActiveBox ?? true,
      hasNextBox: opts.hasNextBox ?? ((opts.boxStock ?? BOX_STORE.capacity) > 0),
      refillLift: !!opts.refillLift,
      boxGrid: activeGrid,
    });
    this.boxGroup.visible = sw.boxVisible;
    this.boxGroup.position.copy(P(sw.boxX, sw.boxY, sw.boxH));
    this.boxHandling.apply(sw, { air: opts.air !== false, stock: opts.boxStock ?? BOX_STORE.capacity });

    const emptyTrays = opts.emptyTrays || {};
    for (const color of COLORS) {
      this.trayRecycleMarkers[color].visible = !!emptyTrays[color];
    }
    const storeEmpty = (opts.boxStock ?? BOX_STORE.capacity) === 0;
    this.storeRecycleMarker.visible = storeEmpty;
    if (storeEmpty) {
      const hasBox = opts.hasActiveBox ?? true;
      this.storeRecycleMarker.position.copy(hasBox ? P(-145, 0, 4) : P(0, 0, 6));
    }

    const boxX = sw.boxX, boxY = sw.boxY, boxH = sw.boxH;
    const hideBoxPieces = sw.hideBoxPieces;
    this._syncPreFilled(cycle.preFilled, activeGrid);
    this.preFilledGroup.visible = !hideBoxPieces;

    const pieceById = new Map(st.pieces.map(p => [p.id, p]));
    for (const color of COLORS) {
      const trayList = cycle.traysBefore[color] || [];
      for (let i = 0; i < MAX_PIECES_PER_TRAY; i++) {
        const id = `${color}-${i}`;
        const mesh = this.chocs[id];
        const item = trayList[i];
        if (!item) { mesh.visible = false; continue; }
        const p = pieceById.get(id);
        if (p) {
          if (p.where === 'tray') {
            mesh.visible = true;
            mesh.position.copy(P(item.x, item.y, TRAY.floor));
          } else if (p.where === 'tool') {
            const rs = st.robots[p.robot];
            mesh.visible = true;
            mesh.position.copy(P(rs.x, rs.y, rs.z - CHOC.height));
          } else {
            const xy = slotXY(p.slot.r, p.slot.c, activeGrid);
            mesh.visible = !hideBoxPieces;
            mesh.position.copy(P(boxX + xy.x, boxY + xy.y, boxH + BOX.floor));
          }
        } else {
          mesh.visible = !!item.present;
          if (item.present) mesh.position.copy(P(item.x, item.y, TRAY.floor));
        }
      }
    }
  }

  _pickFromNDC(ndc, maxDistance = Infinity) {
    const rc = new THREE.Raycaster();
    rc.far = maxDistance;
    rc.setFromCamera(ndc, this.camera);
    const hits = rc.intersectObjects(this.scene.children, true);
    for (const h of hits) {
      if (!isVisibleInHierarchy(h.object)) continue;
      if (h.object.userData && h.object.userData.info) {
        let cur = h.object, robotId = null;
        while (cur) {
          if (this.robots[cur.name]) { robotId = cur.name; break; }
          cur = cur.parent;
        }
        return {
          info: h.object.userData.info,
          robotId,
          distance: h.distance,
          action: h.object.userData.action || null,
          boxNumber: h.object.userData.boxNumber ?? null,
          trayColor: h.object.userData.trayColor ?? null,
        };
      }
    }
    return null;
  }

  pick(clientX, clientY, maxDistance = Infinity) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    return this._pickFromNDC(ndc, maxDistance);
  }

  pickCenter(maxDistance = 2400) {
    return this._pickFromNDC(new THREE.Vector2(0, 0), maxDistance);
  }

  setTheme(theme) {
    const isLight = theme === 'light';
    const bgHex = isLight ? 0xcfd9e6 : 0x161d26;
    this.scene.background = new THREE.Color(bgHex);
    this.scene.fog = new THREE.FogExp2(bgHex, isLight ? 0.000032 : 0.000048);
    this.hemiLight.color.setHex(isLight ? 0xffffff : 0xeef5ff);
    this.hemiLight.groundColor.setHex(isLight ? 0x94a3b8 : 0x384152);
    this.hemiLight.intensity = isLight ? 1.15 : 0.92;
    this.dirLight.intensity = isLight ? 1.25 : 1.18;
    this.fillLight.color.setHex(isLight ? 0xe0f2fe : 0x9ec5fe);
    this.fillLight.intensity = isLight ? 0.5 : 0.42;
    this.factoryEnv.setTheme(theme);
  }

  resize() {
    const p = this.canvas.parentElement;
    if (!p) return;
    const w = Math.max(1, p.clientWidth), h = Math.max(1, p.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  render(dt = 0) {
    if (this.humanView.enabled) {
      this.humanView.update(dt);
    } else {
      this.controls.update();
    }
    this.renderer.render(this.scene, this.camera);
  }
}
