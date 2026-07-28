import * as THREE from '../vendor/three.module.js';
import { PLAYER } from './config.js';
import { clamp, damp } from './util.js';

export class Player {
  constructor(world, spawn) {
    this.world = world;
    this.pos = new THREE.Vector3(spawn.x, 0, spawn.z);
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI;
    this.pitch = 0;
    this.onGround = true;
    this.health = PLAYER.maxHealth;
    this.lastHurt = -99;
    this.bob = 0;
    this.bobAmt = 0;
    this.inVan = false;
    this.speedMul = 1;
    this.armor = 0; // 0..1 damage reduction
    this.slime = 0; // screen-splatter intensity, decays
    this.dead = false;
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
  }

  look(dx, dy) {
    this.yaw -= dx * PLAYER.lookSens;
    this.pitch = clamp(this.pitch - dy * PLAYER.lookSens, -1.45, 1.45);
  }

  forward(out = this._fwd) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  right(out = this._right) {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  // Full look direction including pitch — the stream fires down this vector.
  aim(out = new THREE.Vector3()) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  eyePos(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.pos.y + PLAYER.eye + this.bobAmt, this.pos.z);
  }

  hurt(amount) {
    if (this.dead) return;
    const dmg = amount * (1 - this.armor);
    this.health -= dmg;
    this.lastHurt = 0;
    this.slime = Math.min(1, this.slime + dmg / 55);
    if (this.health <= 0) {
      this.health = 0;
      this.dead = true;
    }
  }

  respawn(spawn) {
    this.pos.set(spawn.x, 0, spawn.z);
    this.vel.set(0, 0, 0);
    this.health = PLAYER.maxHealth;
    this.dead = false;
    this.slime = 0;
    this.inVan = false;
  }

  update(dt, input, moveEnabled) {
    this.lastHurt += dt;
    this.slime = Math.max(0, this.slime - dt * 0.42);

    if (this.lastHurt > PLAYER.healDelay && !this.dead) {
      this.health = Math.min(PLAYER.maxHealth, this.health + PLAYER.healRate * dt);
    }

    if (this.inVan) {
      // Body rides along with the van; camera is driven by vehicle.js.
      this.vel.set(0, 0, 0);
      return;
    }

    let ix = 0;
    let iz = 0;
    if (moveEnabled) {
      if (input.down('KeyW') || input.down('ArrowUp')) iz += 1;
      if (input.down('KeyS') || input.down('ArrowDown')) iz -= 1;
      if (input.down('KeyD') || input.down('ArrowRight')) ix += 1;
      if (input.down('KeyA') || input.down('ArrowLeft')) ix -= 1;
    }
    const len = Math.hypot(ix, iz);
    if (len > 0) {
      ix /= len;
      iz /= len;
    }

    const sprinting = moveEnabled && input.down('ShiftLeft') && iz > 0;
    const target = (sprinting ? PLAYER.sprint : PLAYER.walk) * this.speedMul;

    const f = this.forward();
    const r = this.right();
    const wishX = f.x * iz + r.x * ix;
    const wishZ = f.z * iz + r.z * ix;

    const control = this.onGround ? 1 : PLAYER.airControl;
    this.vel.x += wishX * target * PLAYER.accel * control * dt;
    this.vel.z += wishZ * target * PLAYER.accel * control * dt;

    // Friction / speed cap on the horizontal plane.
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (hs > 0) {
      const drag = Math.exp(-(this.onGround ? PLAYER.friction : 1.2) * dt);
      let nx = this.vel.x * drag;
      let nz = this.vel.z * drag;
      const ns = Math.hypot(nx, nz);
      const cap = target * (sprinting ? 1.0 : 1.0);
      if (ns > cap && ns > 0) {
        const k = Math.max(cap, ns - target * 6 * dt) / ns;
        nx *= k;
        nz *= k;
      }
      this.vel.x = nx;
      this.vel.z = nz;
    }

    if (moveEnabled && this.onGround && input.down('Space')) {
      this.vel.y = PLAYER.jump;
      this.onGround = false;
    }

    this.vel.y -= PLAYER.gravity * dt;

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y += this.vel.y * dt;

    const hit = this.world.resolveCircle(this.pos, PLAYER.radius);
    if (hit) {
      // Kill the velocity component heading into the wall so we slide instead
      // of sticking.
      const into = this.vel.x * hit.nx + this.vel.z * hit.nz;
      if (into < 0) {
        this.vel.x -= into * hit.nx;
        this.vel.z -= into * hit.nz;
      }
    }

    if (this.pos.y <= 0) {
      this.pos.y = 0;
      this.vel.y = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }

    // Head bob keyed to actual ground speed.
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && speed > 0.6) {
      this.bob += dt * speed * 1.15;
      this.bobAmt = damp(this.bobAmt, Math.sin(this.bob * 2) * 0.055 * (speed / PLAYER.walk), 14, dt);
    } else {
      this.bobAmt = damp(this.bobAmt, 0, 10, dt);
    }
  }

  applyCamera(camera) {
    camera.position.copy(this.eyePos());
    camera.rotation.set(0, 0, 0);
    camera.rotateY(this.yaw);
    camera.rotateX(this.pitch);
  }
}
