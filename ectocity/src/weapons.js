import * as THREE from '../vendor/three.module.js';
import { PACK, TRAP } from './config.js';
import { clamp, damp } from './util.js';

// ---------------------------------------------------------------------------
// Camera-facing ribbon used for the proton stream. Vertices are rewritten in
// place every frame — no per-frame geometry allocation.
// ---------------------------------------------------------------------------
class Ribbon {
  constructor(segments, width, color, opacity) {
    this.segments = segments;
    this.width = width;
    const n = segments + 1;
    this.positions = new Float32Array(n * 2 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    const idx = [];
    for (let i = 0; i < segments; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(idx);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.geo = geo;
  }

  // `pts` is an array of Vector3 of length segments+1.
  write(pts, camPos, taper) {
    const p = this.positions;
    const dir = new THREE.Vector3();
    const toCam = new THREE.Vector3();
    const side = new THREE.Vector3();
    for (let i = 0; i <= this.segments; i++) {
      const cur = pts[i];
      const nxt = pts[Math.min(i + 1, this.segments)];
      const prv = pts[Math.max(i - 1, 0)];
      dir.subVectors(nxt, prv);
      if (dir.lengthSq() < 1e-8) dir.set(0, 0, 1);
      toCam.subVectors(camPos, cur);
      side.crossVectors(dir, toCam);
      // Looking straight down the barrel makes that cross product degenerate;
      // fall back to something stable rather than flapping a huge quad.
      if (side.lengthSq() < 1e-6) side.set(dir.z, 0, -dir.x);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      side.normalize();
      const t = i / this.segments;
      let w = this.width * (taper ? 0.35 + 0.9 * Math.sin(Math.PI * (0.15 + t * 0.85)) : 1);
      // Shrink the ribbon as it approaches the eye so the muzzle end never
      // smears across the whole screen.
      const dcam = Math.sqrt(toCam.lengthSq());
      w *= Math.min(1, Math.max(0.02, (dcam - 0.5) / 3.6));
      const o = i * 6;
      p[o] = cur.x - side.x * w;
      p[o + 1] = cur.y - side.y * w;
      p[o + 2] = cur.z - side.z * w;
      p[o + 3] = cur.x + side.x * w;
      p[o + 4] = cur.y + side.y * w;
      p[o + 5] = cur.z + side.z * w;
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Proton pack
// ---------------------------------------------------------------------------

const SEGMENTS = 18;

export class ProtonPack {
  constructor(scene, camera, world, ghosts) {
    this.scene = scene;
    this.camera = camera;
    this.world = world;
    this.ghosts = ghosts;

    this.heat = 0;
    this.venting = false;
    this.firing = false;
    this.damageMul = 1;
    this.heatMul = 1;
    this.coolMul = 1;
    this.wrangleMul = 1;
    this.rangeMul = 1;
    this.propertyDamage = 0;
    this.target = null;

    this.core = new Ribbon(SEGMENTS, 0.05, 0xffffff, 0.9);
    this.outer = new Ribbon(SEGMENTS, 0.15, 0xffb43a, 0.42);
    this.arc = new Ribbon(SEGMENTS, 0.028, 0x9ad2ff, 0.65);
    scene.add(this.core.mesh, this.outer.mesh, this.arc.mesh);

    this.muzzleLight = new THREE.PointLight(0xffc04a, 0, 16, 2);
    scene.add(this.muzzleLight);
    this.impactLight = new THREE.PointLight(0xffe08a, 0, 30, 2);
    scene.add(this.impactLight);

    this._buildViewmodel();

    this.pts = [];
    for (let i = 0; i <= SEGMENTS; i++) this.pts.push(new THREE.Vector3());
    this._o = new THREE.Vector3();
    this._d = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._tmp2 = new THREE.Vector3();
  }

  _buildViewmodel() {
    const vm = new THREE.Group();
    const metal = new THREE.MeshLambertMaterial({ color: 0x2c3038 });
    const grip = new THREE.MeshLambertMaterial({ color: 0x14171d });

    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.72), metal);
    barrel.position.set(0, 0, -0.3);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.34), grip);
    body.position.set(0, -0.04, 0.14);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.1), grip);
    handle.position.set(0, -0.2, 0.16);
    const tip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.07, 0.12, 10),
      new THREE.MeshBasicMaterial({ color: 0xff9c2a })
    );
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, 0, -0.68);
    this.tipMesh = tip;

    // Heat readout on the side of the wand.
    this.heatBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.02, 0.22),
      new THREE.MeshBasicMaterial({ color: 0x35ff9c })
    );
    this.heatBar.position.set(0.06, 0.09, 0.02);

    vm.add(barrel, body, handle, tip, this.heatBar);
    vm.position.set(0.32, -0.26, -0.55);
    vm.rotation.set(0.04, -0.06, 0);
    this.camera.add(vm);
    this.viewmodel = vm;

    this.muzzleLocal = new THREE.Object3D();
    this.muzzleLocal.position.set(0, 0, -0.76);
    vm.add(this.muzzleLocal);
  }

  get overheatFrac() {
    return clamp(this.heat / PACK.overheatAt, 0, 1);
  }

  // Closest ghost intersecting the aim ray.
  _pickGhost(origin, dir, range) {
    let best = null;
    let bestT = range;
    for (const g of this.ghosts.list) {
      this._tmp.subVectors(g.pos, origin);
      const t = this._tmp.dot(dir);
      if (t < 0.5 || t > range) continue;
      this._tmp2.copy(dir).multiplyScalar(t).add(origin);
      const d = this._tmp2.distanceTo(g.pos);
      if (d < PACK.beamRadius + g.radius && t < bestT) {
        bestT = t;
        best = g;
      }
    }
    return best;
  }

  // Marching raycast against the city. Returns distance to first solid hit.
  _wallDistance(origin, dir, range) {
    const step = 0.7;
    for (let d = step; d < range; d += step) {
      const x = origin.x + dir.x * d;
      const y = origin.y + dir.y * d;
      const z = origin.z + dir.z * d;
      if (y <= 0.02) return d;
      if (this.world.isSolid(x, y, z)) return d;
    }
    return range;
  }

  update(dt, player, input, canFire, t) {
    const wantFire = canFire && input.mouse.left && !this.venting && !player.inVan;
    this.firing = wantFire;
    this.target = null;
    let propertyHit = 0;

    if (this.venting) {
      this.heat -= PACK.ventCool * this.coolMul * dt;
      if (this.heat <= PACK.ventUntil) {
        this.heat = Math.max(0, this.heat);
        this.venting = false;
      }
    } else if (!wantFire) {
      this.heat = Math.max(0, this.heat - PACK.coolPerSec * this.coolMul * dt);
    }

    // Muzzle position in world space (viewmodel is parented to the camera).
    this.muzzleLocal.getWorldPosition(this._o);
    const origin = this._o;
    const dir = player.aim(this._d).normalize();
    const range = PACK.range * this.rangeMul;

    if (wantFire) {
      this.heat += PACK.heatPerSec * this.heatMul * dt;
      if (this.heat >= PACK.overheatAt) {
        this.heat = PACK.overheatAt;
        this.venting = true;
      }

      const ghost = this._pickGhost(origin, dir, range);
      let endPoint;

      if (ghost) {
        this.target = ghost;
        ghost.beamHeld = true;
        ghost.damage(PACK.dps * this.damageMul * dt);
        endPoint = this._tmp
          .copy(dir)
          .multiplyScalar(Math.max(0.6, origin.distanceTo(ghost.pos) - ghost.radius * 0.85))
          .add(origin);

        // Wrangle: haul the entity toward a hold point in front of you.
        if (input.mouse.right) {
          const hold = this._tmp2
            .copy(dir)
            .multiplyScalar(PACK.wrangleDist)
            .add(origin);
          const pull = PACK.wranglePull * this.wrangleMul;
          const massFactor = 1 / (0.6 + ghost.cfg.scale * 0.7);
          ghost.vel.x = damp(ghost.vel.x, (hold.x - ghost.pos.x) * pull * massFactor, 6, dt);
          ghost.vel.z = damp(ghost.vel.z, (hold.z - ghost.pos.z) * pull * massFactor, 6, dt);
          ghost.pos.y = damp(ghost.pos.y, hold.y, 3.5, dt);
        }
      } else {
        const wallD = this._wallDistance(origin, dir, range);
        endPoint = this._tmp.copy(dir).multiplyScalar(wallD).add(origin);
        if (wallD < range) propertyHit = PACK.damageToProperty * dt;
      }

      this._writeBeam(origin, endPoint, t);
      this.muzzleLight.position.copy(origin);
      this.muzzleLight.intensity = 13 + Math.sin(t * 40) * 4;
      this.impactLight.position.copy(endPoint);
      this.impactLight.intensity = 55 + Math.sin(t * 33) * 18;
    } else {
      this.core.mesh.visible = false;
      this.outer.mesh.visible = false;
      this.arc.mesh.visible = false;
      this.muzzleLight.intensity = damp(this.muzzleLight.intensity, 0, 12, dt);
      this.impactLight.intensity = damp(this.impactLight.intensity, 0, 12, dt);
    }

    this.viewmodel.visible = !player.inVan;

    // Viewmodel feedback: kick while firing, colour shift on heat.
    const kick = wantFire ? Math.sin(t * 46) * 0.012 : 0;
    this.viewmodel.position.z = damp(this.viewmodel.position.z, -0.55 + (wantFire ? 0.045 : 0), 14, dt) + kick;
    this.viewmodel.rotation.x = damp(this.viewmodel.rotation.x, wantFire ? -0.09 : 0.04, 12, dt);
    const hf = this.overheatFrac;
    this.heatBar.material.color.setRGB(clamp(hf * 1.6, 0, 1), clamp(1.4 - hf * 1.8, 0, 1), 0.35);
    this.heatBar.scale.z = 0.15 + hf * 0.95;
    this.tipMesh.material.color.setRGB(1, this.venting ? 0.1 : 0.6, this.venting ? 0.1 : 0.16);

    this.propertyDamage += propertyHit;
    return propertyHit;
  }

  _writeBeam(origin, end, t) {
    const pts = this.pts;
    const dx = end.x - origin.x;
    const dy = end.y - origin.y;
    const dz = end.z - origin.z;
    const len = Math.hypot(dx, dy, dz);

    for (let i = 0; i <= SEGMENTS; i++) {
      const f = i / SEGMENTS;
      // Jitter swells toward the middle of the stream and dies at both ends.
      const env = Math.sin(Math.PI * f) * clamp(len * 0.035, 0.1, 0.9);
      const j1 = Math.sin(t * 34 + f * 17) * env;
      const j2 = Math.cos(t * 27 + f * 23) * env;
      pts[i].set(
        origin.x + dx * f + j1 * 0.5,
        origin.y + dy * f + j2 * 0.5,
        origin.z + dz * f + j1 * 0.35
      );
    }
    const camPos = this.camera.position;
    this.core.write(pts, camPos, true);
    this.outer.write(pts, camPos, true);

    // Secondary arc dances around the main stream.
    for (let i = 0; i <= SEGMENTS; i++) {
      const f = i / SEGMENTS;
      const env = Math.sin(Math.PI * f) * clamp(len * 0.06, 0.15, 1.6);
      pts[i].set(
        origin.x + dx * f + Math.sin(t * 51 + f * 29) * env,
        origin.y + dy * f + Math.cos(t * 44 + f * 31) * env,
        origin.z + dz * f + Math.sin(t * 39 + f * 25) * env
      );
    }
    this.arc.write(pts, camPos, true);

    this.core.mesh.visible = true;
    this.outer.mesh.visible = true;
    this.arc.mesh.visible = true;
  }
}

// ---------------------------------------------------------------------------
// Trap
// ---------------------------------------------------------------------------

export class Trap {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.state = 'held'; // held | ground | open | cooldown
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.openT = 0;
    this.cooldownT = 0;
    this.radiusMul = 1;
    this.timeMul = 1;
    this.capturing = null;

    this.group = new THREE.Group();
    const shell = new THREE.MeshLambertMaterial({ color: 0x3a3f47 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.26, 0.56), shell);
    body.position.y = 0.13;
    this.group.add(body);

    const doorMat = new THREE.MeshLambertMaterial({ color: 0x22262d });
    this.doorA = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.56), doorMat);
    this.doorB = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.56), doorMat);
    this.doorA.position.set(-0.18, 0.29, 0);
    this.doorB.position.set(0.18, 0.29, 0);
    this.group.add(this.doorA, this.doorB);

    const led = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.06, 0.06),
      new THREE.MeshBasicMaterial({ color: 0xff2d3d })
    );
    led.position.set(0.3, 0.3, 0.2);
    this.led = led;
    this.group.add(led);

    // Capture cone.
    const coneGeo = new THREE.ConeGeometry(2.6, 7.5, 20, 1, true);
    coneGeo.translate(0, 3.75, 0);
    this.cone = new THREE.Mesh(
      coneGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfff3c4,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.BackSide,
        fog: false,
      })
    );
    this.group.add(this.cone);

    this.light = new THREE.PointLight(0xfff0b0, 0, 20, 2);
    this.light.position.y = 1.6;
    this.group.add(this.light);

    this.group.visible = false;
    scene.add(this.group);
  }

  get deployed() {
    return this.state !== 'held';
  }

  throwFrom(pos, dir) {
    if (this.state !== 'held') return false;
    this.pos.set(pos.x, 1.2, pos.z);
    this.vel.set(dir.x * TRAP.throwSpeed, 2.2, dir.z * TRAP.throwSpeed);
    this.state = 'ground';
    this.group.visible = true;
    return true;
  }

  open() {
    if (this.state !== 'ground') return false;
    this.state = 'open';
    this.openT = TRAP.openTime;
    return true;
  }

  recall() {
    this.state = 'held';
    this.group.visible = false;
    this.capturing = null;
  }

  // Returns a ghost when one is fully bagged.
  update(dt, ghosts, player, t) {
    if (this.state === 'held') return null;

    if (this.state === 'ground' || this.state === 'cooldown') {
      // Ballistic settle.
      if (this.pos.y > 0.001 || this.vel.lengthSq() > 0.001) {
        this.vel.y -= 20 * dt;
        this.pos.addScaledVector(this.vel, dt);
        this.world.resolveCircle(this.pos, 0.45);
        if (this.pos.y <= 0) {
          this.pos.y = 0;
          this.vel.set(0, 0, 0);
        } else {
          this.vel.x *= Math.exp(-2.5 * dt);
          this.vel.z *= Math.exp(-2.5 * dt);
        }
      }
    }

    if (this.state === 'cooldown') {
      this.cooldownT -= dt;
      if (this.cooldownT <= 0) this.state = 'ground';
    }

    let captured = null;

    if (this.state === 'open') {
      this.openT -= dt;

      const R = TRAP.captureRadius * this.radiusMul;
      let pulling = null;
      for (const g of ghosts.list) {
        if (!g.weakened) continue;
        const dx = g.pos.x - this.pos.x;
        const dz = g.pos.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > R) continue;
        // Suck it down and in.
        const k = (1 - d / R) * 16 * dt;
        g.pos.x -= dx * clamp(k, 0, 0.9);
        g.pos.z -= dz * clamp(k, 0, 0.9);
        g.pos.y = damp(g.pos.y, 0.4, 3.5, dt);
        g.vel.multiplyScalar(Math.exp(-6 * dt));
        if (!pulling || d < pulling.d) pulling = { g, d };
      }

      if (pulling) {
        this.capturing = pulling.g;
        pulling.g.captureProgress += dt / (TRAP.captureTime * this.timeMul);
        if (pulling.g.captureProgress >= 1) {
          captured = pulling.g;
          this.capturing = null;
          this.state = 'cooldown';
          this.cooldownT = TRAP.cooldown;
          this.openT = 0;
          this.flash = 1;
        }
      } else {
        this.capturing = null;
      }

      if (this.openT <= 0 && this.state === 'open') {
        this.state = 'cooldown';
        this.cooldownT = TRAP.cooldown;
      }
    }

    // Pick the trap back up by walking over it.
    if (
      (this.state === 'ground') &&
      Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z) < TRAP.pickupRange &&
      !player.inVan
    ) {
      this.canPickup = true;
    } else {
      this.canPickup = false;
    }

    this._render(dt, t);
    return captured;
  }

  _render(dt, t) {
    this.group.position.copy(this.pos);
    const open = this.state === 'open';
    const a = open ? 1 : 0;
    this.doorA.rotation.z = damp(this.doorA.rotation.z, a * -1.25, 12, dt);
    this.doorB.rotation.z = damp(this.doorB.rotation.z, a * 1.25, 12, dt);
    this.doorA.position.x = damp(this.doorA.position.x, -0.18 - a * 0.1, 12, dt);
    this.doorB.position.x = damp(this.doorB.position.x, 0.18 + a * 0.1, 12, dt);

    this.flash = Math.max(0, (this.flash || 0) - dt * 2.5);
    const beat = 0.5 + Math.abs(Math.sin(t * 12)) * 0.5;
    this.cone.material.opacity = damp(
      this.cone.material.opacity,
      open ? 0.075 * beat : 0,
      10,
      dt
    );
    this.cone.scale.setScalar(this.radiusMul);
    this.light.intensity = damp(this.light.intensity, open ? 9 * beat : 0, 10, dt) + this.flash * 26;
    this.led.material.color.setHex(
      this.state === 'cooldown' ? 0x5a1a1f : open ? 0x35ff9c : 0xff2d3d
    );
  }
}
