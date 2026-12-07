// 3D model of one 2-link linear-rail robot (biglide) with:
// - 2 rail-end servo motors (M*A, M*B) with rotating pulleys, timing belt & limit switches
// - 1 dedicated compact 24 V DC vacuum pump (VP1..VP4) per arm
// - Pneumatic Z cylinder, suction cup, valve block & vacuum switch B1
// Plan coordinates (x, y, h) map to three.js as (x, h, -y).
import * as THREE from 'three';
import { LINK_LENGTH, TOOL, RAIL_HALF_LENGTH, WALL_Y } from './config.js';
import { fk } from './kinematics.js';

export const P = (x, y, h) => new THREE.Vector3(x, h, -y);

const M = {
  rail: new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.7, roughness: 0.35 }),
  post: new THREE.MeshStandardMaterial({ color: 0x3b4450, metalness: 0.4, roughness: 0.6 }),
  link: new THREE.MeshStandardMaterial({ color: 0xc8ced6, metalness: 0.8, roughness: 0.3 }),
  cyl: new THREE.MeshStandardMaterial({ color: 0xb8c0c8, metalness: 0.6, roughness: 0.3 }),
  rod: new THREE.MeshStandardMaterial({ color: 0xeeeeee, metalness: 0.9, roughness: 0.15 }),
  cup: new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.9 }),
  pin: new THREE.MeshStandardMaterial({ color: 0x555b63, metalness: 0.8, roughness: 0.3 }),
  valve: new THREE.MeshStandardMaterial({ color: 0x2b6cb0, roughness: 0.5 }),
  motor: new THREE.MeshStandardMaterial({ color: 0x1c2129, metalness: 0.55, roughness: 0.45 }),
  encoder: new THREE.MeshStandardMaterial({ color: 0x2c3440, metalness: 0.4, roughness: 0.5 }),
  pulley: new THREE.MeshStandardMaterial({ color: 0xd0d7de, metalness: 0.85, roughness: 0.25 }),
  belt: new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.95 }),
  sensor: new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.5, roughness: 0.4 }),
  pumpHead: new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.4 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xc89d3c, metalness: 0.75, roughness: 0.3 }),
};

const LINK_W = 20, LINK_T = 12, LINK_DH = 8;

function tag(mesh, info) { mesh.userData.info = info; return mesh; }

export class ChocoRobot {
  constructor(def) {
    this.def = def;
    this.group = new THREE.Group();
    this.group.name = def.id;
    const accent = def.accent;
    this.accentMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.45, metalness: 0.2 });
    const h = def.h;
    const railTop = h - LINK_DH - LINK_T / 2 - 4 - 25;
    this.railTop = railTop;
    const id = def.id;
    const num = id.slice(1); // '1'..'4'

    // Rail beam + wall-mounted backplate & cantilevered brackets (no table posts)
    const rail = new THREE.Mesh(new THREE.BoxGeometry(RAIL_HALF_LENGTH * 2, 30, 30), M.rail);
    rail.position.copy(P(0, def.railY, railTop - 15));
    tag(rail, { title: `${id} wall-mounted linear rail`, text: `Profile rail of ${def.name}, rigidly bolted to the factory wall above the sorting table. Carriages slide along it driven by servo motors M${num}A & M${num}B.` });
    this.group.add(rail);

    const wallSpan = WALL_Y - def.railY; // distance from rail center to wall face (e.g. 90 mm)
    const wallPlate = new THREE.Mesh(new THREE.BoxGeometry(RAIL_HALF_LENGTH * 2 + 120, 120, 16), M.post);
    wallPlate.position.copy(P(0, WALL_Y - 8, railTop - 42));
    tag(wallPlate, { title: `${id} wall mounting channel`, text: 'Heavy-duty structural steel wall plate anchoring the linear rail axes directly to the factory wall above the table.' });
    this.group.add(wallPlate);

    for (const px of [-RAIL_HALF_LENGTH, -RAIL_HALF_LENGTH / 2, 0, RAIL_HALF_LENGTH / 2, RAIL_HALF_LENGTH]) {
      const bracketInfo = { title: `${id} wall support bracket`, text: 'Cantilevered steel bracket with gusset anchoring the linear rail to the wall.' };
      // Horizontal cantilever arm from wall to under rail
      const arm = new THREE.Mesh(new THREE.BoxGeometry(44, 24, wallSpan + 18), M.post);
      arm.position.copy(P(px, def.railY + wallSpan / 2 - 4, railTop - 42));
      tag(arm, bracketInfo);
      // Lower diagonal gusset bracing against the wall
      const gusset = new THREE.Mesh(new THREE.BoxGeometry(28, 72, Math.max(20, wallSpan - 12)), M.post);
      gusset.position.copy(P(px, WALL_Y - (wallSpan - 12) / 2 - 12, railTop - 88));
      tag(gusset, bracketInfo);
      // Wall anchor bolts
      for (const bh of [railTop - 6, railTop - 86]) {
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 10, 8), M.pin);
        bolt.rotation.x = Math.PI / 2;
        bolt.position.copy(P(px, WALL_Y - 18, bh));
        this.group.add(bolt);
      }
      this.group.add(arm, gusset);
    }

    // Timing belt along rail
    const belt = new THREE.Mesh(new THREE.BoxGeometry(RAIL_HALF_LENGTH * 2, 6, 12), M.belt);
    belt.position.copy(P(0, def.railY + (def.side === 'top' ? 18 : -18), railTop - 6));
    tag(belt, { title: `${id} GT3 timing belt`, text: 'Steel-reinforced timing belt coupling servo drive pulleys to the linear carriages.' });
    this.group.add(belt);

    // 2 Servo motors (M*A left, M*B right) mounted to the wall-rail ends + rotating pulleys + limit switches
    this.pulleys = [];
    this.motorLeds = [];
    const outDir = def.side === 'top' ? 1 : -1;
    for (let i = 0; i < 2; i++) {
      const sx = i === 0 ? -RAIL_HALF_LENGTH + 20 : RAIL_HALF_LENGTH - 20;
      const axisName = `M${num}${i === 0 ? 'A' : 'B'}`;
      const mg = new THREE.Group();
      mg.position.copy(P(sx, def.railY + outDir * 44, railTop - 14));

      const body = new THREE.Mesh(new THREE.BoxGeometry(56, 56, 54), M.motor);
      const enc = new THREE.Mesh(new THREE.BoxGeometry(50, 50, 18), M.encoder);
      enc.position.z = -outDir * 35;
      const ledMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a });
      const led = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 6), ledMat);
      led.position.set(0, 30, -outDir * 10);
      this.motorLeds.push(ledMat);

      const pulley = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 20, 12), M.pulley);
      pulley.rotation.x = Math.PI / 2;
      pulley.position.z = outDir * 30;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(28, 22, 4), M.motor);
      pulley.add(spoke);
      this.pulleys.push(pulley);

      const mInfo = {
        title: `Servo Motor ${axisName} (${id} wall axis ${i + 1})`,
        text: `Wall-mounted closed-loop 400 W AC servo motor with 20-bit encoder driving ${id} carriage ${i + 1} via steel-core timing belt.`,
        live: s => `pos x${i + 1} = ${(i ? s.x2 : s.x1).toFixed(1)} mm`,
      };
      tag(body, mInfo); tag(enc, mInfo); tag(pulley, mInfo);
      mg.add(body, enc, led, pulley);
      this.group.add(mg);

      // Inductive end-of-travel / home limit switch
      const sw = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 26, 10), M.sensor);
      sw.rotation.z = Math.PI / 2;
      sw.position.copy(P(sx + (i === 0 ? 55 : -55), def.railY, railTop + 8));
      tag(sw, { title: `${id} inductive limit switch ${i === 0 ? 'HOME' : 'MAX'}`, text: '24 V DC PNP proximity sensor for axis homing and over-travel protection.' });
      this.group.add(sw);
    }

    // Dedicated compact 24 V DC diaphragm vacuum pump (VP1) wall-mounted beside the left rail bracket
    const pumpX = def.homeX < 0 ? -RAIL_HALF_LENGTH + 220 : RAIL_HALF_LENGTH - 220;
    const pumpY = WALL_Y - 46;
    const pg = new THREE.Group();
    pg.position.copy(P(pumpX, pumpY, railTop - 145));
    const pBracket = new THREE.Mesh(new THREE.BoxGeometry(126, 92, 12), M.post);
    pBracket.position.set(8, 0, -40);
    const pMotor = new THREE.Mesh(new THREE.CylinderGeometry(30, 30, 72, 18), M.motor);
    pMotor.rotation.z = Math.PI / 2;
    pMotor.position.x = -12;
    const pHead = new THREE.Mesh(new THREE.BoxGeometry(42, 58, 52), M.pumpHead);
    pHead.position.set(34, 4, 0);
    const pFitting = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 18, 10), M.brass);
    pFitting.position.set(34, 40, 0);
    this.pumpLedMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x000000 });
    const pLed = new THREE.Mesh(new THREE.BoxGeometry(12, 8, 8), this.pumpLedMat);
    pLed.position.set(34, 34, 28);
    const pInfo = {
      title: `Vacuum Pump VP${num} (${id} wall-mounted)`,
      text: `Wall-mounted 24 V DC oil-free diaphragm vacuum pump dedicated exclusively to ${id}.`,
      live: s => `pump ${s.Y2 ? 'RUNNING (-0.75 bar)' : 'standby'} | B1 grip ${on(s.B1)}`,
    };
    tag(pMotor, pInfo); tag(pHead, pInfo); tag(pFitting, pInfo);
    pg.add(pBracket, pMotor, pHead, pFitting, pLed);
    this.group.add(pg);

    // Carriages and links
    this.car = []; this.links = []; this.pins = [];
    for (let i = 0; i < 2; i++) {
      const name = i === 0 ? 'left' : 'right';
      const c = new THREE.Mesh(new THREE.BoxGeometry(80, 25, 50), this.accentMat);
      tag(c, { title: `${id} carriage ${i + 1} (${name})`, text: `Linear bearing carriage driven by servo ${`M${num}${i === 0 ? 'A' : 'B'}`}.`, live: s => `x${i + 1} = ${(i ? s.x2 : s.x1).toFixed(1)} mm` });
      this.group.add(c); this.car.push(c);
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 24, 16), M.pin);
      this.group.add(pin); this.pins.push(pin);
      const lk = new THREE.Mesh(new THREE.BoxGeometry(LINK_LENGTH, LINK_T, LINK_W), M.link);
      tag(lk, { title: `${id} link ${i + 1}`, text: `Rigid aluminium link, ${LINK_LENGTH} mm between pin centres.` });
      this.group.add(lk); this.links.push(lk);
    }

    // Tool head: tip pin, Z cylinder, rod, suction cup, solenoid valve block
    this.tool = new THREE.Group();
    this.group.add(this.tool);
    const tipPin = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 2 * LINK_DH + LINK_T + 8, 20), M.pin);
    tipPin.position.y = h;
    tag(tipPin, { title: `${id} tip joint`, text: 'Pin joint where both links meet. The tool hangs from it.', live: s => `tip = (${s.x.toFixed(1)}, ${s.y.toFixed(1)}) mm` });
    this.tool.add(tipPin);
    const bodyLen = h - LINK_DH - LINK_T - TOOL.bodyBottom;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, bodyLen, 20), M.cyl);
    body.position.y = TOOL.bodyBottom + bodyLen / 2;
    tag(body, { title: `${id} Z actuator`, text: `Vertical Z-stroke actuator (${TOOL.stroke} mm stroke), driven by Y1 with S1 (up) and S2 (down) end-stop sensors.`, live: s => `Y1 ${on(s.Y1)} | S1 ${on(s.S1)} | S2 ${on(s.S2)} | Z ${s.z.toFixed(1)} mm` });
    this.tool.add(body);
    this.s1 = new THREE.Mesh(new THREE.BoxGeometry(6, 10, 6), new THREE.MeshStandardMaterial({ color: 0x333333 }));
    this.s2 = this.s1.clone(); this.s2.material = this.s1.material.clone();
    this.s1.position.set(17, TOOL.bodyBottom + bodyLen - 15, 0);
    this.s2.position.set(17, TOOL.bodyBottom + 15, 0);
    tag(this.s1, { title: `${id} S1 reed switch`, text: 'Z retracted (up) sensor.', live: s => `S1 ${on(s.S1)}` });
    tag(this.s2, { title: `${id} S2 reed switch`, text: 'Z extended (down) sensor.', live: s => `S2 ${on(s.S2)}` });
    this.tool.add(this.s1, this.s2);

    this.rod = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 1, 12), M.rod);
    this.tool.add(this.rod);
    this.cup = new THREE.Mesh(new THREE.CylinderGeometry(13, 9, 10, 20), M.cup);
    tag(this.cup, { title: `${id} vacuum suction cup`, text: `Food-grade silicone bellows suction cup fed by dedicated pump VP${num}, with vacuum switch B1 and release vent Y3.`, live: s => `VP${num}/Y2 ${on(s.Y2)} | B1 ${on(s.B1)} | Y3 vent ${on(s.Y3)}` });
    this.tool.add(this.cup);

    this.valve = new THREE.Mesh(new THREE.BoxGeometry(22, 34, 26), M.valve.clone());
    this.valve.position.set(-28, h - 40, 0);
    tag(this.valve, { title: `${id} vacuum valve & B1 switch`, text: `3/2 solenoid valve (Y2 vacuum / Y3 vent release) + digital vacuum switch B1 connected to dedicated pump VP${num}.`, live: s => `Y1 ${on(s.Y1)} | Y2 ${on(s.Y2)} | Y3 ${on(s.Y3)} | B1 ${on(s.B1)}` });
    this.tool.add(this.valve);

    this.hoseMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, emissive: 0x000000, roughness: 0.6 });
    this.hose = new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(), new THREE.Vector3(0, 1, 0)), 1, 3, 6), this.hoseMat);
    this.tool.add(this.hose);
    this.hoseKey = '';
  }

  setState(s, opts = {}) {
    const def = this.def, h = def.h;
    const eStop = !!opts.eStop;
    const tip = fk(s.x1, s.x2, def) || { x: s.x, y: s.y };
    for (let i = 0; i < 2; i++) {
      const cx = i ? s.x2 : s.x1;
      this.car[i].position.copy(P(cx, def.railY, this.railTop + 12.5));
      this.pulleys[i].rotation.y = cx / 16;
      this.motorLeds[i].color.setHex(eStop ? 0xef4444 : 0x22c55e);
      this.motorLeds[i].emissive.setHex(eStop ? 0xb91c1c : 0x16a34a);
      const lh = h + (i ? LINK_DH : -LINK_DH);
      this.pins[i].position.copy(P(cx, def.railY, this.railTop + 25 + 6));
      const a = P(cx, def.railY, lh), b = P(tip.x, tip.y, lh);
      const lk = this.links[i];
      lk.position.copy(a).add(b).multiplyScalar(0.5);
      lk.rotation.set(0, -Math.atan2(b.z - a.z, b.x - a.x), 0);
    }
    this.tool.position.set(tip.x, 0, -tip.y);
    const cupTop = s.z + 10;
    const rodLen = TOOL.bodyBottom - cupTop + 10;
    this.rod.scale.y = rodLen;
    this.rod.position.y = cupTop + rodLen / 2 - 5;
    this.cup.position.y = s.z + 5;
    this.s1.material.emissive.setHex(s.S1 ? 0x22cc44 : 0);
    this.s2.material.emissive.setHex(s.S2 ? 0x22cc44 : 0);
    this.valve.material.emissive.setHex(!eStop && (s.Y1 || s.Y2 || s.Y3) && opts.air ? 0x113366 : 0);

    // Dedicated vacuum pump indicator LED
    const pumpOn = !eStop && s.Y2;
    this.pumpLedMat.emissive.setHex(pumpOn ? 0x00c8ff : (eStop ? 0x991b1b : 0x000000));
    this.pumpLedMat.color.setHex(pumpOn ? 0x38bdf8 : (eStop ? 0xef4444 : 0x334155));

    const key = s.z.toFixed(0);
    if (key !== this.hoseKey) {
      this.hoseKey = key;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-28, h - 55, 0),
        new THREE.Vector3(-26, (TOOL.bodyBottom + s.z) / 2 + 10, 0),
        new THREE.Vector3(-14, s.z + 8, 0),
      ]);
      this.hose.geometry.dispose();
      this.hose.geometry = new THREE.TubeGeometry(curve, 12, 3, 6);
    }
    let glow = 0x000000;
    if (opts.air && !eStop) glow = s.Y3 ? 0xff8800 : (s.Y2 ? (s.B1 ? 0x00c8ff : 0x0066aa) : 0);
    this.hoseMat.emissive.setHex(glow);
    this.hoseMat.color.setHex(glow ? 0x334455 : 0x1a1a1a);
  }
}

function on(b) { return b ? 'ON' : 'off'; }

export function makeLabel(text, color = 0xffffff) {
  const c = document.createElement('canvas');
  c.width = text.length > 10 ? 384 : 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(15,18,24,0.82)';
  g.beginPath(); g.roundRect(2, 2, c.width - 4, 60, 14); g.fill();
  g.strokeStyle = '#' + color.toString(16).padStart(6, '0'); g.lineWidth = 4; g.stroke();
  g.fillStyle = '#fff'; g.font = 'bold 28px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sp.scale.set(160, 40, 1);
  sp.renderOrder = 10;
  return sp;
}
