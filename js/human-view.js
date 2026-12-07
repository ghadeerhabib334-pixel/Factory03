// First-person "Human View" operator controller:
// - Standing eye height 1650 mm above floor, crouch (C / Shift) to 680 mm above floor
// - WASD / Arrow movement with subtle head-bob & smooth AABB collision sliding
// - Pointer Lock mouse look (click canvas) + drag-to-look fallback when unlocked
import * as THREE from 'three';
import { FLOOR_Y, HALL_BOUNDS, FACTORY_COLLIDERS } from './factory-env.js';

const STAND_EYE_Y = FLOOR_Y + 1650; // +890 mm
const CROUCH_EYE_Y = FLOOR_Y + 680; // -80 mm (eye level with rear PLC cabinet & box store)
const WALK_SPEED = 1750;            // mm/s
const CROUCH_SPEED = 950;           // mm/s
const PLAYER_RADIUS = 280;          // mm

export class HumanViewController {
  constructor(camera, domElement, onLockChange = () => {}) {
    this.camera = camera;
    this.domElement = domElement;
    this.onLockChange = onLockChange;

    this.enabled = false;
    this.isLocked = false;
    this.crouching = false;

    this.pos = new THREE.Vector3(180, STAND_EYE_Y, 1520);
    this.yaw = 0.08;
    this.pitch = -0.34;
    this.eyeY = STAND_EYE_Y;
    this.bobPhase = 0;

    this.keys = new Set();
    this._dragging = false;
    this._lastXY = null;

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onMouseMove = this._onMouseMove.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onPointerLockChange = this._onPointerLockChange.bind(this);

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    domElement.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointerup', this._onPointerUp);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
  }

  enable(resetPose = true) {
    this.enabled = true;
    if (resetPose) {
      this.pos.set(180, STAND_EYE_Y, 1520);
      this.yaw = 0.08;
      this.pitch = -0.34;
      this.eyeY = STAND_EYE_Y;
      this.crouching = false;
      this.bobPhase = 0;
    }
    this._applyCamera();
  }

  disable() {
    this.enabled = false;
    this.keys.clear();
    this._dragging = false;
    if (document.pointerLockElement === this.domElement) {
      document.exitPointerLock?.();
    }
  }

  requestPointerLock() {
    if (!this.enabled) return;
    if (document.pointerLockElement !== this.domElement) {
      this.domElement.requestPointerLock?.();
    }
  }

  _onPointerLockChange() {
    this.isLocked = document.pointerLockElement === this.domElement;
    this.onLockChange(this.isLocked);
  }

  _onKeyDown(e) {
    if (!this.enabled) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
      this.keys.add(e.code);
    } else if (e.code === 'KeyC' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.crouching = true;
    }
  }

  _onKeyUp(e) {
    this.keys.delete(e.code);
    if (e.code === 'KeyC' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.crouching = false;
    }
  }

  _onPointerDown(e) {
    if (!this.enabled) return;
    if (e.button === 0 && !this.isLocked) {
      this._dragging = true;
      this._lastXY = [e.clientX, e.clientY];
    }
  }

  _onPointerUp() {
    this._dragging = false;
    this._lastXY = null;
  }

  _onMouseMove(e) {
    if (!this.enabled) return;
    const sens = 0.0022;
    if (this.isLocked) {
      this.yaw -= e.movementX * sens;
      this.pitch -= e.movementY * sens;
      this.pitch = Math.max(-1.25, Math.min(1.15, this.pitch));
    } else if (this._dragging && this._lastXY) {
      const dx = e.clientX - this._lastXY[0];
      const dy = e.clientY - this._lastXY[1];
      this._lastXY = [e.clientX, e.clientY];
      this.yaw -= dx * sens * 1.25;
      this.pitch -= dy * sens * 1.25;
      this.pitch = Math.max(-1.25, Math.min(1.15, this.pitch));
    }
  }

  _resolveCollisions(x, z) {
    const pad = PLAYER_RADIUS + 140;
    x = Math.max(HALL_BOUNDS.minX + pad, Math.min(HALL_BOUNDS.maxX - pad, x));
    z = Math.max(HALL_BOUNDS.minZ + pad, Math.min(HALL_BOUNDS.maxZ - pad, z));

    for (const b of FACTORY_COLLIDERS) {
      const cx = Math.max(b.minX, Math.min(x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
      const dx = x - cx, dz = z - cz;
      const dist2 = dx * dx + dz * dz;
      if (dist2 < PLAYER_RADIUS * PLAYER_RADIUS) {
        if (dist2 > 1e-6) {
          const dist = Math.sqrt(dist2);
          const push = PLAYER_RADIUS - dist;
          x += (dx / dist) * push;
          z += (dz / dist) * push;
        } else {
          // Inside box: push out along nearest edge
          const penL = Math.abs(x - b.minX), penR = Math.abs(b.maxX - x);
          const penT = Math.abs(z - b.minZ), penB = Math.abs(b.maxZ - z);
          const m = Math.min(penL, penR, penT, penB);
          if (m === penL) x = b.minX - PLAYER_RADIUS;
          else if (m === penR) x = b.maxX + PLAYER_RADIUS;
          else if (m === penT) z = b.minZ - PLAYER_RADIUS;
          else z = b.maxZ + PLAYER_RADIUS;
        }
      }
    }
    return { x, z };
  }

  update(dt) {
    if (!this.enabled) return;
    const fwd = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0)
              - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const strafe = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0)
                 - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    const moving = fwd !== 0 || strafe !== 0;
    if (moving) {
      const len = Math.hypot(fwd, strafe);
      const nf = fwd / len, ns = strafe / len;
      const spd = this.crouching ? CROUCH_SPEED : WALK_SPEED;
      const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
      const vx = (-sinY * nf + cosY * ns) * spd;
      const vz = (-cosY * nf - sinY * ns) * spd;
      const next = this._resolveCollisions(this.pos.x + vx * dt, this.pos.z + vz * dt);
      this.pos.x = next.x;
      this.pos.z = next.z;
      this.bobPhase += dt * (this.crouching ? 6.5 : 9.5);
    }

    const targetY = this.crouching ? CROUCH_EYE_Y : STAND_EYE_Y;
    this.eyeY += (targetY - this.eyeY) * Math.min(1, dt * 10);
    const bob = moving ? Math.sin(this.bobPhase) * (this.crouching ? 8 : 16) : 0;
    this.pos.y = this.eyeY + bob;

    this._applyCamera();
  }

  _applyCamera() {
    this.camera.position.copy(this.pos);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
  }
}
