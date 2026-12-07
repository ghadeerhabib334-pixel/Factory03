// Industrial cell hardware for the 1-arm wall-mounted chocolate sorting cell:
// - Interactive 3D 15" touchscreen HMI terminal (live telemetry + clickable START/STOP/REPLACE/MODE buttons + hardwired E-STOP)
// - Live 3-colour Andon stack light tower (Green / Amber / Red)
// - Overhead machine-vision camera gantry (2 industrial cameras + LED ring lights)
// - Wall-mounted PLC electrical control cabinet with DIN rails, PLC CPU, 2 servo drives (M1A, M1B) & clickable hinged door
import * as THREE from 'three';
import { TABLE, SHELF, WALL_Y, COLORS, COLOR_HEX, CONVEYOR, BOX, boxSpec, BOX_STORE } from './config.js';
import { P } from './robot.js';

function tag(mesh, info, action = null) {
  mesh.userData.info = info;
  if (action) mesh.userData.action = action;
  return mesh;
}

const MAT = {
  alu: new THREE.MeshStandardMaterial({ color: 0x9aa4b2, metalness: 0.7, roughness: 0.35 }),
  darkSteel: new THREE.MeshStandardMaterial({ color: 0x262f3d, metalness: 0.5, roughness: 0.55 }),
  bezel: new THREE.MeshStandardMaterial({ color: 0x1e2530, metalness: 0.55, roughness: 0.35 }),
  cabBody: new THREE.MeshStandardMaterial({ color: 0x7b8794, metalness: 0.35, roughness: 0.55 }),
  cabDoor: new THREE.MeshStandardMaterial({ color: 0x8d99a6, metalness: 0.35, roughness: 0.5 }),
  backplate: new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.4, roughness: 0.6 }),
  dinRail: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.8, roughness: 0.3 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xdbe2ea, metalness: 0.9, roughness: 0.15 }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45 }),
  black: new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 0.6, metalness: 0.3 }),
  plc: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.25 }),
  drive: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.35 }),
  psu: new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.5 }),
  cam: new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.4, metalness: 0.5 }),
  ringLed: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdbeafe, emissiveIntensity: 0.9 }),
};

const HMI_CW = 1024;
const HMI_CH = 712;

export class IndustrialCell {
  constructor() {
    this.group = new THREE.Group();
    this._btnPress = { start: 0, stop: 0, reset: 0, mode: 0 };
    this._lastHmiDraw = -1;
    this._buildHmiTerminal();
    this._buildStackLight();
    this._buildVisionGantry();
    this._buildPlcCabinet();
  }

  _buildHmiTerminal() {
    const cg = new THREE.Group();
    // Place front-right of the output conveyor, facing the operator (+Z)
    cg.position.copy(P(720, SHELF.y - 30, 0));

    // Floor-mounted industrial steel pedestal column + base plate
    const colTopY = 235; // ~995 mm above floor
    const colH = TABLE.legHeight + colTopY;
    const col = new THREE.Mesh(new THREE.BoxGeometry(64, colH, 64), MAT.darkSteel);
    col.position.y = -TABLE.legHeight + colH / 2;
    const base = new THREE.Mesh(new THREE.BoxGeometry(200, 16, 200), MAT.darkSteel);
    base.position.y = -TABLE.legHeight + 8;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(28, 32, 48, 16), MAT.alu);
    neck.position.set(0, colTopY + 18, -10);
    cg.add(col, base, neck);

    // Tilted 15" Industrial Touchscreen HMI enclosure
    const head = new THREE.Group();
    head.position.set(0, colTopY + 115, 16);
    head.rotation.x = -0.32; // tilted slightly upward toward standing operator

    const W = 404, H = 296, D = 36;
    const SW = 364, SH = 252;

    const hmiInfo = {
      title: 'Operator HMI Touchscreen (15" Industrial Panel)',
      text: 'Interactive color touchscreen HMI replacing legacy push-button panels. Displays live R1 telemetry, tray stock, active pattern, and provides touch controls for START, STOP, REPLACE/RESET, and AUTO/MANUAL mode.',
    };

    const housing = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), MAT.bezel);
    tag(housing, hmiInfo);
    head.add(housing);

    // Metallic perimeter trim frame around the display
    const trimMat = MAT.alu;
    const frameT = 8;
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(W + 4, frameT, 10), trimMat);
    topBar.position.set(0, H / 2 - frameT / 2, D / 2);
    const botBar = new THREE.Mesh(new THREE.BoxGeometry(W + 4, frameT, 10), trimMat);
    botBar.position.set(0, -H / 2 + frameT / 2, D / 2);
    const leftBar = new THREE.Mesh(new THREE.BoxGeometry(frameT, H, 10), trimMat);
    leftBar.position.set(-W / 2 + frameT / 2, 0, D / 2);
    const rightBar = new THREE.Mesh(new THREE.BoxGeometry(frameT, H, 10), trimMat);
    rightBar.position.set(W / 2 - frameT / 2, 0, D / 2);
    head.add(topBar, botBar, leftBar, rightBar);

    // Top bezel status LED bar
    this.hmiLedMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 0.9, roughness: 0.25 });
    const statusBar = new THREE.Mesh(new THREE.BoxGeometry(120, 6, 6), this.hmiLedMat);
    statusBar.position.set(0, H / 2 - 4, D / 2 + 4);
    head.add(statusBar);

    // Live dynamic CanvasTexture for the HMI touchscreen
    this.hmiCanvas = document.createElement('canvas');
    this.hmiCanvas.width = HMI_CW;
    this.hmiCanvas.height = HMI_CH;
    this.hmiCtx = this.hmiCanvas.getContext('2d');
    this.hmiTex = new THREE.CanvasTexture(this.hmiCanvas);
    this.hmiTex.colorSpace = THREE.SRGBColorSpace;
    this.hmiTex.minFilter = THREE.LinearFilter;
    this.hmiTex.magFilter = THREE.LinearFilter;

    const screenMat = new THREE.MeshStandardMaterial({
      map: this.hmiTex,
      emissive: 0xffffff,
      emissiveMap: this.hmiTex,
      emissiveIntensity: 0.55,
      roughness: 0.18,
      metalness: 0.05,
    });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), screenMat);
    screen.position.set(0, 0, D / 2 + 1.2);
    tag(screen, hmiInfo);
    head.add(screen);

    // Pixel-exact invisible touch zones aligned with the 4 bottom HMI touchscreen buttons
    const addTouchZone = (px, py, pw, ph, info, action) => {
      const mw = (pw / HMI_CW) * SW;
      const mh = (ph / HMI_CH) * SH;
      const mx = ((px + pw / 2) / HMI_CW - 0.5) * SW;
      const my = (0.5 - (py + ph / 2) / HMI_CH) * SH;
      const hit = new THREE.Mesh(
        new THREE.PlaneGeometry(mw, mh),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
      );
      hit.position.set(mx, my, D / 2 + 2.6);
      tag(hit, info, action);
      head.add(hit);
    };

    addTouchZone(24, 548, 228, 136,
      { title: 'HMI Touch: START', text: 'Touchscreen START button. Click to start or resume the wall-mounted sorting arm.' }, 'start');
    addTouchZone(272, 548, 228, 136,
      { title: 'HMI Touch: STOP', text: 'Touchscreen STOP button. Click to pause the sorting cycle.' }, 'stop');
    addTouchZone(520, 548, 228, 136,
      { title: 'HMI Touch: REPLACE / RESET', text: 'Touchscreen REPLACE / RESET button. Click to push out a full box or reset an E-Stop.' }, 'reset');
    this.modeTouchInfo = {
      title: 'HMI Touch: AUTO / MANUAL Mode',
      text: 'Touchscreen mode toggle. Click to switch between AUTO and MANUAL box replacement.',
    };
    addTouchZone(768, 548, 232, 136, this.modeTouchInfo, 'mode');

    // Compact hardwired ISO 13850 E-STOP mushroom pod mounted directly below the HMI bezel
    const pod = new THREE.Group();
    pod.position.set(0, -H / 2 - 44, 6);
    const podBox = new THREE.Mesh(new THREE.BoxGeometry(112, 76, 44), MAT.darkSteel);
    const eBezel = new THREE.Mesh(new THREE.CylinderGeometry(24, 26, 6, 24), MAT.yellow);
    eBezel.rotation.x = Math.PI / 2;
    eBezel.position.set(0, 0, 24);
    const eStem = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 16, 16), MAT.black);
    eStem.rotation.x = Math.PI / 2;
    eStem.position.set(0, 0, 31);
    this.eStopMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0x000000, roughness: 0.3 });
    this.eStopCap = new THREE.Mesh(new THREE.CylinderGeometry(22, 18, 14, 24), this.eStopMat);
    this.eStopCap.rotation.x = Math.PI / 2;
    this.eStopCap.position.set(0, 0, 42);
    const eInfo = {
      title: 'Hardwired EMERGENCY STOP (ISO 13850)',
      text: 'Hardwired latching mushroom E-Stop mounted under the HMI bezel. Click to cut Safe Torque Off (STO) to servos M1A/M1B & vacuum pump VP1; click again to twist-release.',
    };
    tag(podBox, eInfo, 'estop'); tag(eBezel, eInfo, 'estop'); tag(eStem, eInfo, 'estop'); tag(this.eStopCap, eInfo, 'estop');
    pod.add(podBox, eBezel, eStem, this.eStopCap);
    head.add(pod);

    cg.add(head);
    this.group.add(cg);

    // Render initial HMI screen frame
    this._drawHmiScreen({});
  }

  _drawHmiScreen(state) {
    const g = this.hmiCtx;
    const W = HMI_CW, H = HMI_CH;
    const {
      mode = 'idle',
      playing = false,
      eStop = false,
      autoSwap = true,
      conveyorPaused = false,
      boxesDone = 0,
      coins = 0,
      conveyorCount = 0,
      boxStock = BOX_STORE.capacity,
      trayStock = { red: 35, blue: 35, green: 35, purple: 35 },
      trayCap = { red: 40, blue: 40, green: 40, purple: 40 },
      robotState = null,
      pattern = null,
      blinkFast = false,
      blinkSlow = false,
    } = state;

    // Background
    g.fillStyle = '#0b1220';
    g.fillRect(0, 0, W, H);

    // Header bar
    g.fillStyle = eStop ? (blinkFast ? '#991b1b' : '#7f1d1d') : '#111c33';
    g.fillRect(0, 0, W, 86);
    g.fillStyle = eStop ? '#ef4444' : '#38bdf8';
    g.fillRect(0, 84, W, 4);

    // Header title
    g.fillStyle = '#f8fafc';
    g.font = 'bold 30px system-ui, sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText('CHOCO-SORT HMI · R1 WALL CELL', 26, 44);

    // Status pill
    let statusText = 'IDLE', statusBg = '#334155', statusFg = '#e2e8f0';
    if (eStop) { statusText = 'E-STOP'; statusBg = '#dc2626'; statusFg = '#ffffff'; }
    else if (conveyorPaused) { statusText = 'CONV FULL'; statusBg = '#d97706'; statusFg = '#0f172a'; }
    else if (mode === 'swapping') { statusText = 'SWAPPING'; statusBg = '#0284c7'; statusFg = '#ffffff'; }
    else if (mode === 'boxFull') { statusText = 'BOX FULL'; statusBg = '#f59e0b'; statusFg = '#0f172a'; }
    else if (mode === 'storeEmpty') { statusText = 'STORE EMPTY'; statusBg = '#d97706'; statusFg = '#0f172a'; }
    else if (playing) { statusText = 'RUNNING'; statusBg = '#16a34a'; statusFg = '#ffffff'; }

    const drawPill = (x, y, w, h, bg, fg, txt) => {
      g.fillStyle = bg;
      g.beginPath(); g.roundRect(x, y, w, h, 10); g.fill();
      g.fillStyle = fg;
      g.font = 'bold 22px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(txt, x + w / 2, y + h / 2 + 1);
    };
    drawPill(648, 21, 184, 44, statusBg, statusFg, statusText);
    drawPill(846, 21, 152, 44, autoSwap ? '#0f766e' : '#b45309', '#ffffff', autoSwap ? 'AUTO' : 'MANUAL');

    // Helper for panel cards
    const drawCard = (x, y, w, h, title) => {
      g.fillStyle = '#131f36';
      g.strokeStyle = '#253552';
      g.lineWidth = 2;
      g.beginPath(); g.roundRect(x, y, w, h, 12); g.fill(); g.stroke();
      if (title) {
        g.fillStyle = '#94a3b8';
        g.font = 'bold 18px system-ui, sans-serif';
        g.textAlign = 'left';
        g.textBaseline = 'top';
        g.fillText(title, x + 16, y + 12);
      }
    };

    // Left-top: 4 KPI tiles (2x2)
    const kpis = [
      { label: 'BOXES DONE', val: String(boxesDone), col: '#38bdf8' },
      { label: 'COINS', val: String(coins), col: '#fbbf24' },
      { label: 'CONVEYOR', val: `${conveyorCount}/${CONVEYOR.maxBeforePause}`, col: conveyorCount > CONVEYOR.maxBeforePause ? '#f59e0b' : '#22c55e' },
      { label: 'BOX STORE', val: `${boxStock}/${BOX_STORE.capacity}`, col: boxStock === 0 ? '#ef4444' : '#e2e8f0' },
    ];
    kpis.forEach((k, idx) => {
      const kx = 24 + (idx % 2) * 246;
      const ky = 104 + Math.floor(idx / 2) * 104;
      drawCard(kx, ky, 232, 92, k.label);
      g.fillStyle = k.col;
      g.font = 'bold 38px monospace';
      g.textAlign = 'left';
      g.textBaseline = 'bottom';
      g.fillText(k.val, kx + 16, ky + 82);
    });

    // Left-bottom: R1 Wall-Mounted Arm Telemetry
    drawCard(24, 316, 478, 212, 'WALL ARM R1 TELEMETRY');
    const rs = robotState || { x: 0, y: 260, z: 79, x1: -830, x2: 830, step: 'Idle', Y1: false, Y2: false, Y3: false, B1: false };
    g.fillStyle = '#f8fafc';
    g.font = 'bold 21px system-ui, sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillText(String(rs.step || 'Idle').slice(0, 34), 40, 356);

    g.fillStyle = '#cbd5e1';
    g.font = '20px monospace';
    g.fillText(`TIP : X=${rs.x.toFixed(0).padStart(4)}  Y=${rs.y.toFixed(0).padStart(4)}  Z=${rs.z.toFixed(0).padStart(3)} mm`, 40, 392);
    const x1Str = Number.isFinite(rs.x1) ? rs.x1.toFixed(0).padStart(5) : '  ---';
    const x2Str = Number.isFinite(rs.x2) ? rs.x2.toFixed(0).padStart(5) : '  ---';
    g.fillText(`AXES: M1A=${x1Str}  M1B=${x2Str} mm`, 40, 424);

    // I/O status indicators
    const ios = [
      { name: 'Y1 Z-CYL', on: !!rs.Y1, col: '#22c55e' },
      { name: 'Y2 VAC', on: !!rs.Y2, col: '#38bdf8' },
      { name: 'Y3 BLOW', on: !!rs.Y3, col: '#f59e0b' },
      { name: 'B1 GRIP', on: !!rs.B1, col: '#06b6d4' },
    ];
    ios.forEach((io, i) => {
      const ix = 40 + i * 112;
      g.fillStyle = io.on && !eStop ? io.col : '#1e293b';
      g.beginPath(); g.roundRect(ix, 468, 102, 42, 8); g.fill();
      g.fillStyle = io.on && !eStop ? '#0b1220' : '#64748b';
      g.font = 'bold 17px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(io.name, ix + 51, 490);
    });

    // Right-top: Tray Stock Bars
    drawCard(520, 104, 480, 224, 'FEEDER TRAY STOCK');
    COLORS.forEach((c, i) => {
      const ty = 148 + i * 42;
      const cur = trayStock[c] ?? 0;
      const cap = Math.max(1, trayCap[c] ?? 40);
      const ratio = Math.max(0, Math.min(1, cur / cap));
      const hex = '#' + COLOR_HEX[c].toString(16).padStart(6, '0');

      g.fillStyle = hex;
      g.beginPath(); g.arc(548, ty + 12, 10, 0, Math.PI * 2); g.fill();

      g.fillStyle = '#e2e8f0';
      g.font = 'bold 18px system-ui, sans-serif';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(c.toUpperCase(), 568, ty + 12);

      // Bar track
      g.fillStyle = '#0f172a';
      g.beginPath(); g.roundRect(666, ty + 2, 232, 20, 6); g.fill();
      g.fillStyle = cur === 0 ? '#ef4444' : hex;
      if (ratio > 0) {
        g.beginPath(); g.roundRect(666, ty + 2, Math.max(8, 232 * ratio), 20, 6); g.fill();
      }

      g.fillStyle = cur === 0 ? '#f87171' : '#cbd5e1';
      g.font = 'bold 18px monospace';
      g.textAlign = 'right';
      g.fillText(`${cur}/${cap}`, 980, ty + 12);
    });

    // Right-bottom: Active Box Pattern (2x2 / 3x3 / 5x5)
    const N = pattern?.length || BOX.grid;
    const spec = boxSpec(N);
    drawCard(520, 342, 480, 186, `ACTIVE ${N}×${N} BOX PATTERN`);
    const gap = N === 5 ? 4 : 6;
    const cell = Math.floor((136 - (N - 1) * gap) / N);
    const gridX = 550, gridY = 378;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const colName = pattern?.[r]?.[c] || null;
        g.fillStyle = colName ? ('#' + COLOR_HEX[colName].toString(16).padStart(6, '0')) : '#1e293b';
        g.beginPath();
        g.roundRect(gridX + c * (cell + gap), gridY + r * (cell + gap), cell, cell, 6);
        g.fill();
      }
    }
    g.fillStyle = '#94a3b8';
    g.font = '18px system-ui, sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillText('Wall Axis : 1-Arm Biglide', 716, 392);
    g.fillText('Cameras   : Wall-Mounted', 716, 424);
    g.fillText(`Box Size  : ${spec.size / 10}×${spec.size / 10} cm (${N}×${N})`, 716, 456);
    g.fillText('Stop Cyl  : Under-Table Z', 716, 488);

    // Bottom Touch Buttons Dock
    const running = !eStop && !conveyorPaused && (playing || mode === 'swapping');
    const drawTouchBtn = (x, y, w, h, label, sub, bg, border, active, pressed) => {
      const yOff = pressed ? 4 : 0;
      g.fillStyle = active ? bg : '#172236';
      g.strokeStyle = active ? border : '#334155';
      g.lineWidth = active ? 4 : 2;
      g.beginPath(); g.roundRect(x, y + yOff, w, h - yOff, 14); g.fill(); g.stroke();
      g.fillStyle = active ? '#ffffff' : '#cbd5e1';
      g.font = 'bold 28px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, x + w / 2, y + yOff + h * 0.42);
      g.fillStyle = active ? 'rgba(255,255,255,0.85)' : '#94a3b8';
      g.font = '17px system-ui, sans-serif';
      g.fillText(sub, x + w / 2, y + yOff + h * 0.74);
    };

    drawTouchBtn(24, 548, 228, 136, 'START', running ? 'ACTIVE' : 'RUN CYCLE',
      '#15803d', '#4ade80', running || this._btnPress.start > 0, this._btnPress.start > 0);
    drawTouchBtn(272, 548, 228, 136, 'STOP', !running && !eStop ? 'PAUSED' : 'HALT',
      '#b91c1c', '#f87171', !running && !eStop, this._btnPress.stop > 0);
    drawTouchBtn(520, 548, 228, 136, eStop ? 'RESET' : 'REPLACE',
      eStop ? 'CLEAR E-STOP' : (mode === 'boxFull' ? 'PUSH BOX' : 'BOX SWAP'),
      '#b45309', '#fbbf24', ((mode === 'boxFull' || eStop) && blinkSlow) || this._btnPress.reset > 0, this._btnPress.reset > 0);
    drawTouchBtn(768, 548, 232, 136, autoSwap ? 'AUTO' : 'MANUAL',
      autoSwap ? 'AUTO SWAP ON' : 'TAP FOR AUTO',
      autoSwap ? '#0f766e' : '#9a3412', autoSwap ? '#2dd4bf' : '#fb923c', true, this._btnPress.mode > 0);

    // E-STOP Safety Banner Overlay across center when latched
    if (eStop) {
      g.fillStyle = 'rgba(127, 29, 29, 0.92)';
      g.strokeStyle = '#ef4444';
      g.lineWidth = 6;
      g.beginPath(); g.roundRect(80, 230, W - 160, 148, 16); g.fill(); g.stroke();
      g.fillStyle = '#ffffff';
      g.font = 'bold 42px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('⚠ EMERGENCY STOP ACTIVE', W / 2, 282);
      g.fillStyle = '#fecaca';
      g.font = '22px system-ui, sans-serif';
      g.fillText('STO CUT ON SERVOS M1A / M1B & PUMP VP1 · RELEASE E-STOP TO RESUME', W / 2, 336);
    }

    this.hmiTex.needsUpdate = true;
  }

  _buildStackLight() {
    const sg = new THREE.Group();
    sg.position.copy(P(950, 385, 0));

    const base = new THREE.Mesh(new THREE.CylinderGeometry(28, 34, 24, 18), MAT.darkSteel);
    base.position.y = 12;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 520, 14), MAT.chrome);
    pole.position.y = 280;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(26, 26, 14, 20), MAT.black);
    cap.position.y = 690;

    const mkSeg = (y, hex, name) => {
      const mat = new THREE.MeshStandardMaterial({ color: hex, emissive: 0x000000, transparent: true, opacity: 0.9, roughness: 0.25 });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(25, 25, 46, 20), mat);
      m.position.y = y;
      tag(m, { title: `Andon Stack Light (${name})`, text: '3-colour industrial status tower: Green = Running, Amber = Idle / Box full, Red flashing = E-Stop active.' });
      sg.add(m);
      return mat;
    };
    this.ledGreen = mkSeg(565, 0x166534, 'Green');
    this.ledAmber = mkSeg(614, 0x92400e, 'Amber');
    this.ledRed   = mkSeg(663, 0x991b1b, 'Red');

    sg.add(base, pole, cap);
    this.group.add(sg);
  }

  _buildVisionGantry() {
    // 2 industrial machine-vision cameras mounted on cantilevered arms bolted directly to the back wall
    const vg = new THREE.Group();
    const mountH = 740;
    const camY = 0; // centered over the 80 cm deep trays
    const armLen = WALL_Y - camY; // 495 mm cantilever from wall face to tray centerline

    for (const [cx, name, traysTxt] of [[-560, 'CAM-L', 'Red & Blue'], [560, 'CAM-R', 'Green & Purple']]) {
      const boomInfo = {
        title: `Wall Camera Bracket (${name})`,
        text: `Extruded aluminium cantilevered wall boom bolted directly to the factory wall, positioning ${name} above the ${traysTxt} trays without tabletop columns.`,
      };

      // Wall mounting plate with anchor bolts flush on the back wall (y = WALL_Y)
      const plate = new THREE.Mesh(new THREE.BoxGeometry(110, 170, 14), MAT.darkSteel);
      plate.position.copy(P(cx, WALL_Y - 7, mountH - 45));
      tag(plate, boomInfo);
      vg.add(plate);

      // Horizontal cantilevered boom extending forward from the wall to over the trays
      const boom = new THREE.Mesh(new THREE.BoxGeometry(40, 40, armLen + 20), MAT.alu);
      boom.position.copy(P(cx, WALL_Y - armLen / 2, mountH));
      tag(boom, boomInfo);
      vg.add(boom);

      // Diagonal wall brace gusset under the boom
      const brace = new THREE.Mesh(new THREE.BoxGeometry(24, 24, 240), MAT.darkSteel);
      brace.rotation.x = Math.PI / 4;
      brace.position.copy(P(cx, WALL_Y - 95, mountH - 85));
      tag(brace, boomInfo);
      vg.add(brace);

      // Industrial 5 MP camera + lens + LED ring light at tip of wall boom
      const cam = new THREE.Group();
      cam.position.copy(P(cx, camY, mountH - 44));
      const body = new THREE.Mesh(new THREE.BoxGeometry(48, 62, 48), MAT.cam);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(14, 16, 26, 16), MAT.black);
      lens.position.y = -42;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(28, 6, 10, 24), MAT.ringLed);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -46;
      const cInfo = {
        title: `Wall-Mounted Vision Camera ${name} (${traysTxt} trays)`,
        text: `5 MP industrial area-scan camera with white LED ring light mounted on the same wall as the robot arm. Detects the exact (x, y) coordinates of chocolates in the 40×80 cm ${traysTxt} trays.`,
      };
      tag(body, cInfo); tag(lens, cInfo); tag(ring, cInfo);
      cam.add(body, lens, ring);
      vg.add(cam);
    }

    this.group.add(vg);
  }

  _buildPlcCabinet() {
    const cab = new THREE.Group();
    const W = 540, H = 440, D = 260, t = 12;
    // Wall-mounted on the back wall to the right of the sorting cell, facing +Z toward the operator
    cab.position.set(2460, 180, -WALL_Y + D / 2 + 4);

    const back = new THREE.Mesh(new THREE.BoxGeometry(W, H, t), MAT.cabBody);
    back.position.z = -D / 2;
    const top = new THREE.Mesh(new THREE.BoxGeometry(W, t, D), MAT.cabBody);
    top.position.y = H / 2;
    const bot = new THREE.Mesh(new THREE.BoxGeometry(W, t, D), MAT.cabBody);
    bot.position.y = -H / 2;
    const left = new THREE.Mesh(new THREE.BoxGeometry(t, H, D), MAT.cabBody);
    left.position.x = -W / 2;
    const right = new THREE.Mesh(new THREE.BoxGeometry(t, H, D), MAT.cabBody);
    right.position.x = W / 2;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(W - 36, H - 36, 6), MAT.backplate);
    plate.position.z = -D / 2 + 12;

    const cabInfo = {
      title: 'Wall-Mounted PLC Control Cabinet',
      text: 'IP54 steel enclosure mounted on the factory wall housing the PLC CPU, 2 servo drives (M1A, M1B), 24 V DC PSU, and safety relay. Click the door to swing it open/closed.',
    };
    for (const m of [back, top, bot, left, right]) { tag(m, cabInfo); cab.add(m); }
    cab.add(plate);

    // 2 DIN rails
    for (const ry of [95, -80]) {
      const dr = new THREE.Mesh(new THREE.BoxGeometry(W - 60, 16, 10), MAT.dinRail);
      dr.position.set(0, ry, -D / 2 + 20);
      cab.add(dr);
    }

    // Top row: PLC CPU + 24 V PSU + Safety Relay
    const plc = new THREE.Mesh(new THREE.BoxGeometry(110, 110, 75), MAT.plc);
    plc.position.set(-165, 95, -D / 2 + 56);
    tag(plc, { title: 'Industrial PLC Controller', text: 'Main motion PLC controlling the wall-mounted biglide arm (R1), vacuum pump VP1, pneumatic box swapper, and HMI touchscreen.' });
    this.plcLedMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a });
    const plcLed = new THREE.Mesh(new THREE.BoxGeometry(14, 14, 6), this.plcLedMat);
    plcLed.position.set(-165, 130, -D / 2 + 96);

    const psu = new THREE.Mesh(new THREE.BoxGeometry(90, 110, 80), MAT.psu);
    psu.position.set(-40, 95, -D / 2 + 58);
    tag(psu, { title: '24 V DC Power Supply (20 A)', text: 'Regulated 24 V DC DIN-rail PSU powering the PLC, HMI touchscreen, dedicated vacuum pump (VP1), solenoid valves, and sensors.' });

    const safety = new THREE.Mesh(new THREE.BoxGeometry(52, 100, 72), MAT.yellow);
    safety.position.set(55, 95, -D / 2 + 54);
    tag(safety, { title: 'Safety Relay (ISO 13849 Cat. 4)', text: 'Dual-channel E-Stop safety relay that cuts Safe Torque Off (STO) to servo drives M1A & M1B and disables vacuum pump VP1 on E-Stop.' });

    cab.add(plc, plcLed, psu, safety);

    // Bottom row: 2 Servo Drives (M1A, M1B) for the single wall-mounted arm
    this.driveLeds = [];
    const driveNames = ['M1A', 'M1B'];
    driveNames.forEach((dn, i) => {
      const dx = -70 + i * 140;
      const drv = new THREE.Mesh(new THREE.BoxGeometry(72, 130, 88), MAT.drive);
      drv.position.set(dx, -80, -D / 2 + 62);
      tag(drv, { title: `Servo Drive ${dn}`, text: `EtherCAT closed-loop servo amplifier driving wall axis ${dn} with Safe Torque Off (STO).` });
      const ledMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a });
      const led = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 6), ledMat);
      led.position.set(dx, -30, -D / 2 + 108);
      this.driveLeds.push(ledMat);
      cab.add(drv, led);
    });

    // Hinged front door with handle, hinges & yellow high-voltage badge (click to open/close)
    this.doorOpen = false;
    this.doorAngle = 0;
    this.doorPivot = new THREE.Group();
    this.doorPivot.position.set(-W / 2 + 4, 0, D / 2);

    for (const hy of [-140, 140]) {
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 36, 12), MAT.black);
      hinge.position.set(0, hy, 4);
      this.doorPivot.add(hinge);
    }

    const doorInfo = {
      title: 'PLC Cabinet Door (3D interactive)',
      text: 'Click the cabinet door or handle to smoothly swing it open or closed and inspect the PLC CPU, 24 V PSU, safety relay, and 2 servo drives (M1A, M1B).',
    };
    const doorMesh = new THREE.Mesh(new THREE.BoxGeometry(W - 8, H - 8, 10), MAT.cabDoor);
    doorMesh.position.set((W - 8) / 2, 0, 0);
    tag(doorMesh, doorInfo, 'toggleCabinetDoor');

    const handle = new THREE.Mesh(new THREE.BoxGeometry(16, 76, 22), MAT.black);
    handle.position.set(W - 46, 0, 12);
    tag(handle, doorInfo, 'toggleCabinetDoor');

    const hvBadge = new THREE.Mesh(new THREE.CircleGeometry(34, 3), MAT.yellow);
    hvBadge.rotation.z = Math.PI / 6;
    hvBadge.position.set(W / 2 - 144, 80, 7);
    tag(hvBadge, doorInfo, 'toggleCabinetDoor');

    this.doorPivot.add(doorMesh, handle, hvBadge);
    cab.add(this.doorPivot);

    this.group.add(cab);
  }

  setCabinetDoorOpen(open) {
    this.doorOpen = !!open;
  }

  triggerButtonPress(name) {
    if (name in this._btnPress) {
      this._btnPress[name] = 0.18;
      this._lastHmiDraw = -1; // force immediate HMI redraw
    }
  }

  setCabinetDoorVisible(v) {
    this.doorOpen = !v;
    this.doorAngle = this.doorOpen ? -2.0 : 0;
    this.doorPivot.rotation.y = this.doorAngle;
  }

  update(opts) {
    const { mode, playing, eStop, timeSec, dt = 0, autoSwap = false, conveyorPaused = false } = opts;

    // Smoothly swing hinged PLC cabinet door open (-115°) or closed (0°)
    const targetAngle = this.doorOpen ? -2.0 : 0;
    if (Math.abs(this.doorAngle - targetAngle) > 1e-4) {
      const step = Math.max(dt, 0.016) * 6.5;
      const diff = targetAngle - this.doorAngle;
      this.doorAngle += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
      this.doorPivot.rotation.y = this.doorAngle;
    }

    const blinkFast = Math.floor(timeSec * 4) % 2 === 0;
    const blinkSlow = Math.floor(timeSec * 1.8) % 2 === 0;

    // Step touch button press animations
    for (const k of Object.keys(this._btnPress)) {
      if (this._btnPress[k] > 0) this._btnPress[k] = Math.max(0, this._btnPress[k] - Math.max(dt, 0.016));
    }

    this.modeTouchInfo.text = autoSwap
      ? 'HMI Mode set to AUTO — completed boxes are automatically pushed onto the conveyor and replaced from the box store. Click to switch to MANUAL.'
      : 'HMI Mode set to MANUAL — tap REPLACE on the HMI when a box is full. Click to switch to AUTO.';

    // Stack light & HMI bezel LED bar
    const gOn = !eStop && !conveyorPaused && (playing || mode === 'swapping');
    const aOn = !eStop && !gOn && ((mode === 'boxFull' || conveyorPaused) ? blinkSlow : true);
    const rOn = eStop && blinkFast;
    this.ledGreen.emissive.setHex(gOn ? 0x22c55e : 0x000000);
    this.ledAmber.emissive.setHex(aOn ? 0xf59e0b : 0x000000);
    this.ledRed.emissive.setHex(rOn ? 0xef4444 : 0x000000);

    const hmiHex = rOn ? 0xef4444 : (gOn ? 0x22c55e : (aOn ? 0xf59e0b : 0x475569));
    this.hmiLedMat.color.setHex(hmiHex);
    this.hmiLedMat.emissive.setHex(hmiHex);

    // Hardwired E-STOP mushroom below HMI bezel
    this.eStopCap.position.z = eStop ? 34 : 42;
    this.eStopMat.emissive.setHex(eStop && blinkFast ? 0xef4444 : 0x000000);

    // Cabinet PLC + 2 servo drive LEDs
    this.plcLedMat.color.setHex(eStop ? 0xef4444 : 0x22c55e);
    this.plcLedMat.emissive.setHex(eStop ? 0xdc2626 : 0x16a34a);
    for (const m of this.driveLeds) {
      m.color.setHex(eStop ? 0xef4444 : 0x22c55e);
      m.emissive.setHex(eStop ? 0xb91c1c : 0x16a34a);
    }

    // Redraw HMI CanvasTexture at ~12 Hz (or immediately on press)
    if (this._lastHmiDraw < 0 || Math.abs(timeSec - this._lastHmiDraw) >= 0.08) {
      this._lastHmiDraw = timeSec;
      this._drawHmiScreen({ ...opts, blinkFast, blinkSlow });
    }
  }
}
