// Realistic industrial factory hall surrounding the 1-arm wall-mounted chocolate sorting cell:
// - Back mounting wall sits directly behind the sorting table (z = -WALL_Y) supporting the robot rail
// - Procedural PBR epoxy concrete floor with expansion joints & hazard perimeter markings
// - Anti-fatigue rubber operator mat in front of conveyor & HMI terminal
// - Industrial hall walls (concrete wainscoting + insulated panels), I-beam columns, roof trusses
// - Overhead LED high-bay lights, wall safety signage, clerestory windows & roll-up bay door
// - Side safety bollards & polycarbonate guards, Euro-pallet with cartons, stainless packing cart
import * as THREE from 'three';
import { TABLE, WALL_Y } from './config.js';

export const FLOOR_Y = -TABLE.legHeight; // -760 mm
export const HALL = { width: 14000, depth: 8200, height: 4600 };
export const HALL_BOUNDS = {
  minX: -HALL.width / 2,
  maxX:  HALL.width / 2,
  minZ: -WALL_Y,
  maxZ: -WALL_Y + HALL.depth,
};

// Solid AABB colliders in Three.js world (x, z) for Human View walk-around collision
export const FACTORY_COLLIDERS = [
  // Compact sorting table + side safety guards against the back wall
  { minX: -2120, maxX: 2120, minZ: -WALL_Y, maxZ: 460 },
  // Output conveyor belt
  { minX: -760, maxX: 340, minZ: 440, maxZ: 720 },
  // Operator HMI pedestal
  { minX: 560, maxX: 880, minZ: 500, maxZ: 740 },
  // Wall-mounted PLC electrical cabinet (right of cell)
  { minX: 2170, maxX: 2770, minZ: -WALL_Y, maxZ: -WALL_Y + 320 },
  // Stainless-steel packing cart near conveyor discharge
  { minX: -2420, maxX: -1540, minZ: 820, maxZ: 1440 },
  // Stacked Euro-pallet with shipping cartons (left side of hall)
  { minX: -4350, maxX: -2850, minZ: 1650, maxZ: 3150 },
];

function makeEpoxyFloorTexture(isLight) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = isLight ? '#b8c1cc' : '#3a424d';
  g.fillRect(0, 0, 512, 512);

  // Subtle concrete/epoxy aggregate speckle
  for (let i = 0; i < 6000; i++) {
    const x = (i * 197) % 512;
    const y = (i * 353 + Math.floor(i / 512) * 31) % 512;
    const v = ((i * 73) % 24) - 12;
    g.fillStyle = v > 0
      ? `rgba(255,255,255,${isLight ? 0.06 : 0.035})`
      : `rgba(0,0,0,${isLight ? 0.05 : 0.06})`;
    g.fillRect(x, y, 2, 2);
  }

  // Floor expansion joints (2x2 tiles per repeat)
  g.strokeStyle = isLight ? 'rgba(60,72,88,0.22)' : 'rgba(10,14,20,0.45)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, 0); g.lineTo(512, 0);
  g.moveTo(0, 256); g.lineTo(512, 256);
  g.moveTo(0, 0); g.lineTo(0, 512);
  g.moveTo(256, 0); g.lineTo(256, 512);
  g.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 6);
  return tex;
}

function makeHazardStripeTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#eab308';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#181c22';
  for (let x = -64; x < 320; x += 64) {
    g.beginPath();
    g.moveTo(x, 0); g.lineTo(x + 32, 0);
    g.lineTo(x + 64, 64); g.lineTo(x + 32, 64);
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 1);
  return tex;
}

function makeSignTexture(title, subtitle, accentHex = '#eab308', bgHex = '#111827') {
  const c = document.createElement('canvas');
  c.width = 768; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = bgHex;
  g.fillRect(0, 0, 768, 256);
  g.strokeStyle = accentHex;
  g.lineWidth = 14;
  g.strokeRect(10, 10, 748, 236);
  g.fillStyle = accentHex;
  g.fillRect(10, 10, 748, 66);
  g.fillStyle = '#0f172a';
  g.font = 'bold 38px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(title, 384, 45);
  g.fillStyle = '#f8fafc';
  g.font = 'bold 34px system-ui, sans-serif';
  g.fillText(subtitle, 384, 160);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class FactoryEnvironment {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'FactoryEnvironment';

    this.floorTexDark = makeEpoxyFloorTexture(false);
    this.floorTexLight = makeEpoxyFloorTexture(true);
    this.hazardTex = makeHazardStripeTexture();

    this.mats = {
      floor: new THREE.MeshStandardMaterial({ map: this.floorTexDark, roughness: 0.42, metalness: 0.08 }),
      wallLower: new THREE.MeshStandardMaterial({ color: 0x3b4450, roughness: 0.85, metalness: 0.05 }),
      wallUpper: new THREE.MeshStandardMaterial({ color: 0x525d6b, roughness: 0.8, metalness: 0.05 }),
      ceiling: new THREE.MeshStandardMaterial({ color: 0x262e39, roughness: 0.9 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x2a3340, roughness: 0.55, metalness: 0.65 }),
      yellow: new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45, metalness: 0.15 }),
      walkway: new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.65, metalness: 0.05, transparent: true, opacity: 0.58 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.92, metalness: 0.05 }),
      polycarb: new THREE.MeshStandardMaterial({
        color: 0xbfe0ff, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false,
      }),
      lampGlow: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeef6ff, emissiveIntensity: 1.4 }),
      windowGlow: new THREE.MeshStandardMaterial({ color: 0x93c5fd, emissive: 0x3b82f6, emissiveIntensity: 0.25, roughness: 0.2 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x8b6b43, roughness: 0.88 }),
      cardboard: new THREE.MeshStandardMaterial({ color: 0xb08a5a, roughness: 0.85 }),
      stainless: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.28, metalness: 0.82 }),
      redMetal: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.4 }),
      shutter: new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.5, metalness: 0.55 }),
    };

    this._buildFloorAndMarkings();
    this._buildHallArchitecture();
    this._buildSafetyPerimeter();
    this._buildProps();
  }

  _buildFloorAndMarkings() {
    const zMid = (HALL_BOUNDS.minZ + HALL_BOUNDS.maxZ) / 2;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALL.width, HALL.depth), this.mats.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, FLOOR_Y, zMid);
    floor.receiveShadow = true;
    this.group.add(floor);

    // Hazard perimeter tape around the wall-mounted robot cell (x: ±2120, z: -535..+900)
    const hzMat = new THREE.MeshStandardMaterial({ map: this.hazardTex, roughness: 0.6 });
    const tapeW = 85;
    const x1 = -2120, x2 = 2120, z1 = -WALL_Y + 45, z2 = 900;
    const strips = [
      [x2 - x1 + tapeW, tapeW, (x1 + x2) / 2, z2],
      [tapeW, z2 - z1, x1, (z1 + z2) / 2],
      [tapeW, z2 - z1, x2, (z1 + z2) / 2],
    ];
    for (const [w, d, cx, cz] of strips) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), hzMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(cx, FLOOR_Y + 2, cz);
      m.receiveShadow = true;
      this.group.add(m);
    }

    // Green operator walkway lane in front of the sorting cell
    const lane = new THREE.Mesh(new THREE.PlaneGeometry(HALL.width - 1200, 1400), this.mats.walkway);
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(0, FLOOR_Y + 1.5, 1950);
    lane.receiveShadow = true;
    this.group.add(lane);

    // Anti-fatigue rubber operator mat in front of conveyor & HMI terminal
    const matBorder = new THREE.Mesh(new THREE.BoxGeometry(1560, 8, 720), this.mats.yellow);
    matBorder.position.set(160, FLOOR_Y + 4, 1280);
    matBorder.receiveShadow = true;
    const matCore = new THREE.Mesh(new THREE.BoxGeometry(1480, 10, 640), this.mats.rubber);
    matCore.position.set(160, FLOOR_Y + 5, 1280);
    matCore.receiveShadow = true;
    matCore.userData.info = {
      title: 'Operator Anti-Fatigue Floor Mat',
      text: 'Ergonomic non-slip industrial rubber mat marking the primary operator workstation in front of the output conveyor and HMI screen.',
    };
    this.group.add(matBorder, matCore);
  }

  _buildHallArchitecture() {
    const hw = HALL.width / 2, hh = HALL.height;
    const zBack = HALL_BOUNDS.minZ;
    const zFront = HALL_BOUNDS.maxZ;
    const zMid = (zBack + zFront) / 2;
    const wainH = 1400;
    const upperH = hh - wainH;

    // Helper for 2-tone wall (concrete wainscoting + painted upper panel + yellow kick-stripe)
    const addWall = (len, x, z, rotY) => {
      const wg = new THREE.Group();
      wg.position.set(x, FLOOR_Y, z);
      wg.rotation.y = rotY;

      const low = new THREE.Mesh(new THREE.PlaneGeometry(len, wainH), this.mats.wallLower);
      low.position.y = wainH / 2;
      low.receiveShadow = true;

      const up = new THREE.Mesh(new THREE.PlaneGeometry(len, upperH), this.mats.wallUpper);
      up.position.y = wainH + upperH / 2;
      up.receiveShadow = true;

      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(len, 90), this.mats.yellow);
      stripe.position.set(0, wainH, 4);

      wg.add(low, up, stripe);
      this.group.add(wg);
    };

    // Back (-Z, directly behind the table), Front (+Z), Left (-X), Right (+X) walls
    addWall(HALL.width, 0, zBack, 0);
    addWall(HALL.width, 0, zFront, Math.PI);
    addWall(HALL.depth, -hw, zMid, Math.PI / 2);
    addWall(HALL.depth,  hw, zMid, -Math.PI / 2);

    // Ceiling
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(HALL.width, HALL.depth), this.mats.ceiling);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, FLOOR_Y + hh, zMid);
    this.group.add(ceil);

    // Structural steel I-beam columns along back & front walls + roof trusses (clear of the 3.6m wall rail)
    for (const cx of [-4800, -2400, 2900, 5200]) {
      for (const cz of [zBack + 110, zFront - 110]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(220, hh, 220), this.mats.steel);
        col.position.set(cx, FLOOR_Y + hh / 2, cz);
        col.castShadow = true;
        col.receiveShadow = true;
        this.group.add(col);
      }
      // Roof truss beam spanning Z
      const truss = new THREE.Mesh(new THREE.BoxGeometry(160, 260, HALL.depth - 200), this.mats.steel);
      truss.position.set(cx, FLOOR_Y + hh - 160, zMid);
      this.group.add(truss);
    }

    // 6 Overhead LED high-bay fixtures
    for (const lx of [-3200, 0, 3200]) {
      for (const lz of [800, 4200]) {
        const housing = new THREE.Mesh(new THREE.BoxGeometry(1100, 70, 340), this.mats.steel);
        housing.position.set(lx, FLOOR_Y + hh - 320, lz);
        const lens = new THREE.Mesh(new THREE.BoxGeometry(1020, 16, 280), this.mats.lampGlow);
        lens.position.set(lx, FLOOR_Y + hh - 360, lz);
        this.group.add(housing, lens);
      }
    }

    // High clerestory factory window strip on back wall
    for (const wx of [-3200, 0, 3200]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(2400, 680), this.mats.windowGlow);
      win.position.set(wx, FLOOR_Y + 3350, zBack + 12);
      this.group.add(win);
    }

    // Industrial roll-up bay door on right wall (+X)
    const bay = new THREE.Mesh(new THREE.BoxGeometry(40, 3000, 3200), this.mats.shutter);
    bay.position.set(hw - 20, FLOOR_Y + 1500, 2200);
    this.group.add(bay);
    for (const sy of [-1650, 1650]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(90, 3100, 110), this.mats.yellow);
      jamb.position.set(hw - 45, FLOOR_Y + 1550, 2200 + sy);
      this.group.add(jamb);
    }

    // Wall-mounted industrial signage on the back wall above the robot cell
    const signs = [
      { x: 0,     y: 2250, t: 'LINE 02 · CHOCO-SORT CELL', s: '1-ARM WALL-MOUNTED BIGLIDE CELL', acc: '#38bdf8' },
      { x: -3500, y: 2250, t: 'CAUTION: ROBOTIC CELL',     s: 'KEEP HANDS CLEAR · OBSERVE E-STOP', acc: '#eab308' },
      { x: 4000,  y: 2250, t: 'FOOD-GRADE CLEAN ZONE',     s: 'HAIRNET & GLOVES REQUIRED',         acc: '#22c55e' },
    ];
    for (const sg of signs) {
      const tex = makeSignTexture(sg.t, sg.s, sg.acc);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1650, 550), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 }));
      board.position.set(sg.x, FLOOR_Y + sg.y, zBack + 16);
      this.group.add(board);
    }

    // Fire extinguisher mounted on back-right column
    const ext = new THREE.Group();
    ext.position.set(2900, FLOOR_Y + 1350, zBack + 240);
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(75, 75, 420, 16), this.mats.redMetal);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(18, 28, 80, 10), this.mats.rubber);
    nozzle.position.y = 240;
    ext.add(cyl, nozzle);
    this.group.add(ext);
  }

  _buildSafetyPerimeter() {
    // 4 steel safety bollards at outer rail ends + clear polycarbonate side guards
    const bollardH = 1180;
    for (const sx of [-2060, 2060]) {
      for (const sz of [-440, 480]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(42, 42, bollardH, 16), this.mats.yellow);
        post.position.set(sx, FLOOR_Y + bollardH / 2, sz);
        post.castShadow = true;
        const base = new THREE.Mesh(new THREE.CylinderGeometry(80, 86, 18, 16), this.mats.steel);
        base.position.set(sx, FLOOR_Y + 9, sz);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(44, 44, 24, 16), this.mats.rubber);
        cap.position.set(sx, FLOOR_Y + bollardH + 12, sz);
        post.userData.info = {
          title: 'Cell Safety Guard Post',
          text: 'Heavy-duty steel safety bollard protecting the wall-mounted linear rail servo drives and compact sorting table perimeter.',
        };
        this.group.add(post, base, cap);
      }
      // Clear polycarbonate side safety panel between the front & rear bollards
      const panel = new THREE.Mesh(new THREE.BoxGeometry(10, 960, 880), this.mats.polycarb);
      panel.position.set(sx, FLOOR_Y + 620, 20);
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(30, 30, 940), this.mats.steel);
      topBar.position.set(sx, FLOOR_Y + 1110, 20);
      this.group.add(panel, topBar);
    }
  }

  _buildProps() {
    // 1. Stainless-steel packing/staging cart near left discharge end of conveyor
    const cart = new THREE.Group();
    cart.position.set(-1980, FLOOR_Y, 1130);
    const cartInfo = {
      title: 'Operator Staging Cart',
      text: 'Food-grade stainless-steel rolling cart for staging collected chocolate boxes before case packing.',
    };
    for (const sy of [220, 820]) {
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(820, 26, 560), this.mats.stainless);
      shelf.position.y = sy;
      shelf.castShadow = true;
      shelf.receiveShadow = true;
      shelf.userData.info = cartInfo;
      cart.add(shelf);
    }
    for (const lx of [-380, 380]) for (const lz of [-250, 250]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 860, 10), this.mats.stainless);
      leg.position.set(lx, 460, lz);
      leg.castShadow = true;
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(44, 44, 28, 12), this.mats.rubber);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(lx, 44, lz);
      cart.add(leg, wheel);
    }
    this.group.add(cart);

    // 2. Wooden Euro-pallet with stacked cardboard shipping cartons on left side of hall
    const pal = new THREE.Group();
    pal.position.set(-3600, FLOOR_Y, 2400);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(1200, 140, 1000), this.mats.wood);
    deck.position.y = 70;
    deck.castShadow = true;
    deck.receiveShadow = true;
    pal.add(deck);

    const cartons = [
      [-280, 360, -220, 520, 440, 440],
      [ 280, 360, -220, 520, 440, 440],
      [-280, 360,  230, 520, 440, 420],
      [ 280, 360,  230, 520, 440, 420],
      [-260, 780, -180, 500, 400, 420],
      [ 260, 780,  180, 500, 400, 420],
    ];
    for (const [x, y, z, w, h, d] of cartons) {
      const bx = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mats.cardboard);
      bx.position.set(x, y, z);
      bx.castShadow = true;
      bx.receiveShadow = true;
      bx.userData.info = {
        title: 'Shipping Cartons on Euro-Pallet',
        text: 'Corrugated master cases staged for finished 3×3 chocolate box dispatch.',
      };
      pal.add(bx);
    }
    this.group.add(pal);
  }

  setTheme(theme) {
    const isLight = theme === 'light';
    this.mats.floor.map = isLight ? this.floorTexLight : this.floorTexDark;
    this.mats.floor.needsUpdate = true;
    this.mats.wallLower.color.setHex(isLight ? 0x94a3b8 : 0x3b4450);
    this.mats.wallUpper.color.setHex(isLight ? 0xe2e8f0 : 0x525d6b);
    this.mats.ceiling.color.setHex(isLight ? 0xcbd5e1 : 0x262e39);
    this.mats.windowGlow.emissive.setHex(isLight ? 0x93c5fd : 0x3b82f6);
    this.mats.windowGlow.emissiveIntensity = isLight ? 0.65 : 0.25;
  }
}
