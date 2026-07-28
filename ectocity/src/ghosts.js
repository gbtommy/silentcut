import * as THREE from '../vendor/three.module.js';
import { GHOST, GHOST_TYPES } from './config.js';
import { clamp, damp, randRange } from './util.js';

let sharedGeo = null;
function geos() {
  if (!sharedGeo) {
    sharedGeo = {
      core: new THREE.IcosahedronGeometry(1, 3),
      halo: new THREE.IcosahedronGeometry(1.45, 2),
      tail: new THREE.ConeGeometry(0.75, 2.2, 10, 1, true),
      eye: new THREE.SphereGeometry(0.15, 8, 6),
    };
    sharedGeo.tail.translate(0, -1.5, 0);
  }
  return sharedGeo;
}

export class Ghost {
  constructor(typeKey, pos, scene, rng) {
    this.type = typeKey;
    this.cfg = GHOST_TYPES[typeKey];
    this.rng = rng;
    this.maxHp = this.cfg.hp;
    this.hp = this.cfg.hp;
    this.pos = new THREE.Vector3(pos.x, GHOST.hoverBase, pos.z);
    this.home = new THREE.Vector3(pos.x, 0, pos.z);
    this.vel = new THREE.Vector3();
    this.state = 'idle';
    this.phase = rng() * Math.PI * 2;
    this.lungeCd = randRange(rng, 1, GHOST.lungeCooldown);
    this.beamHeld = false;
    this.captureProgress = 0;
    this.age = 0;
    this.dead = false;
    this.wanderT = 0;
    this.wanderDir = new THREE.Vector3(rng() - 0.5, 0, rng() - 0.5).normalize();

    const g = geos();
    const col = new THREE.Color(this.cfg.color);
    this.group = new THREE.Group();

    this.core = new THREE.Mesh(
      g.core,
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.72 })
    );
    this.halo = new THREE.Mesh(
      g.halo,
      new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.tail = new THREE.Mesh(
      g.tail,
      new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );

    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x05070c });
    this.eyeL = new THREE.Mesh(g.eye, eyeMat);
    this.eyeR = new THREE.Mesh(g.eye, eyeMat);
    // Just proud of the core sphere, otherwise the body swallows them.
    this.eyeL.position.set(-0.36, 0.26, -0.98);
    this.eyeR.position.set(0.36, 0.26, -0.98);
    this.eyeL.scale.setScalar(1.35);
    this.eyeR.scale.setScalar(1.35);

    this.light = new THREE.PointLight(col, 22, 20, 2);

    this.group.add(this.core, this.halo, this.tail, this.eyeL, this.eyeR, this.light);
    this.group.scale.setScalar(this.cfg.scale);
    this.group.position.copy(this.pos);
    scene.add(this.group);
    this.scene = scene;
  }

  get weakened() {
    return this.state === 'weak';
  }

  get radius() {
    return 1.15 * this.cfg.scale;
  }

  damage(amount) {
    if (this.weakened) return;
    this.hp -= amount;
    if (this.hp <= 0) {
      this.hp = 0;
      this.state = 'weak';
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.core.material.dispose();
    this.halo.material.dispose();
    this.tail.material.dispose();
    this.dead = true;
  }

  update(dt, player, world, t) {
    this.age += dt;
    this.phase += dt * (this.weakened ? 1.2 : 3.4);
    this.lungeCd -= dt;

    const toP = new THREE.Vector3(
      player.pos.x - this.pos.x,
      0,
      player.pos.z - this.pos.z
    );
    const dist = toP.length();
    if (dist > 0.001) toP.multiplyScalar(1 / dist);

    let speed = this.cfg.speed;

    if (this.weakened) {
      // Sinking, sluggish, ready for the trap.
      speed = GHOST.weakSpeed;
      this.vel.x = damp(this.vel.x, toP.x * -speed * 0.3, 2, dt);
      this.vel.z = damp(this.vel.z, toP.z * -speed * 0.3, 2, dt);
    } else if (this.beamHeld) {
      // Fighting the stream: thrashes away from the player.
      this.state = 'streamed';
      speed *= GHOST.fleeSpeed;
      const jitter = Math.sin(t * 21 + this.phase);
      this.vel.x = damp(this.vel.x, -toP.x * speed + jitter * 2.4, 5, dt);
      this.vel.z = damp(this.vel.z, -toP.z * speed - jitter * 2.4, 5, dt);
    } else if (dist < this.cfg.aggro) {
      this.state = 'hunt';
      if (this.lungeCd <= 0 && dist < this.cfg.aggro * 0.55) {
        // Commit to a lunge.
        this.vel.x = toP.x * GHOST.lungeSpeed;
        this.vel.z = toP.z * GHOST.lungeSpeed;
        this.lungeCd = GHOST.lungeCooldown + this.rng() * 1.5;
      } else {
        // Circle-strafe at a menacing distance.
        const orbit = new THREE.Vector3(-toP.z, 0, toP.x);
        const approach = dist > 7 ? 1 : -0.55;
        this.vel.x = damp(this.vel.x, (toP.x * approach + orbit.x * 0.8) * speed, 3, dt);
        this.vel.z = damp(this.vel.z, (toP.z * approach + orbit.z * 0.8) * speed, 3, dt);
      }
    } else {
      this.state = 'idle';
      this.wanderT -= dt;
      if (this.wanderT <= 0) {
        this.wanderT = randRange(this.rng, 1.4, 3.6);
        this.wanderDir
          .set(this.rng() - 0.5, 0, this.rng() - 0.5)
          .normalize();
      }
      // Drift, but stay tethered to the address on the call sheet.
      const homeDx = this.home.x - this.pos.x;
      const homeDz = this.home.z - this.pos.z;
      const homeD = Math.hypot(homeDx, homeDz);
      const pullHome = homeD > 22 ? 1.6 : 0.15;
      this.vel.x = damp(this.vel.x, this.wanderDir.x * speed * 0.5 + (homeDx / (homeD || 1)) * speed * pullHome, 2, dt);
      this.vel.z = damp(this.vel.z, this.wanderDir.z * speed * 0.5 + (homeDz / (homeD || 1)) * speed * pullHome, 2, dt);
    }

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // Ghosts clip through walls in the movies. Here they don't, because you
    // could never hit them.
    world.resolveCircle(this.pos, this.radius);

    const hoverTarget = this.weakened
      ? 1.1
      : GHOST.hoverBase + Math.sin(this.phase * 0.8) * GHOST.hoverAmp;
    this.pos.y = damp(this.pos.y, hoverTarget, 3, dt);

    // Contact damage on a completed lunge.
    if (!this.weakened && dist < GHOST.contactRange + this.radius) {
      const speedNow = Math.hypot(this.vel.x, this.vel.z);
      if (speedNow > GHOST.lungeSpeed * 0.5) {
        player.hurt(this.cfg.damage);
        this.vel.x = -toP.x * 9;
        this.vel.z = -toP.z * 9;
        this.lungeCd = GHOST.lungeCooldown;
        return 'hit';
      }
    }
    return null;
  }

  // Visual refresh, split out so it can run after physics for everything.
  render(dt, camera) {
    this.group.position.copy(this.pos);
    // Always face the camera, so the eyes read.
    this.group.rotation.y = Math.atan2(
      camera.position.x - this.pos.x,
      camera.position.z - this.pos.z
    );

    const hpFrac = this.hp / this.maxHp;
    const wob = 1 + Math.sin(this.phase * 2) * 0.06;
    const s = this.cfg.scale * wob * (this.weakened ? 0.78 : 1);
    this.group.scale.setScalar(damp(this.group.scale.x, s, 9, dt));

    if (this.weakened) {
      this.core.material.color.setHex(0x9fd8ff);
      this.halo.material.color.setHex(0x9fd8ff);
      this.light.color.setHex(0x9fd8ff);
      this.core.material.opacity = 0.5 + Math.sin(this.phase * 4) * 0.1;
      this.light.intensity = 20;
    } else {
      const flash = this.beamHeld ? 0.3 + Math.abs(Math.sin(this.phase * 7)) * 0.4 : 0;
      this.core.material.opacity = clamp(0.42 + hpFrac * 0.3 + flash * 0.5, 0, 0.96);
      this.light.intensity = 26 + flash * 34;
      this.halo.material.opacity = 0.14 + flash * 0.18;
    }
    this.tail.material.opacity = this.weakened ? 0.12 : 0.26;
    this.beamHeld = false; // re-set by the stream each frame
  }
}

export class GhostManager {
  constructor(scene, world, rng) {
    this.scene = scene;
    this.world = world;
    this.rng = rng;
    this.list = [];
  }

  spawn(typeKey, pos) {
    const g = new Ghost(typeKey, pos, this.scene, this.rng);
    this.list.push(g);
    return g;
  }

  clear() {
    for (const g of this.list) g.dispose();
    this.list.length = 0;
  }

  remove(ghost) {
    const i = this.list.indexOf(ghost);
    if (i >= 0) this.list.splice(i, 1);
    ghost.dispose();
  }

  update(dt, player, t) {
    let hitPlayer = false;
    for (const g of this.list) {
      if (g.update(dt, player, this.world, t) === 'hit') hitPlayer = true;
    }
    return hitPlayer;
  }

  render(dt, camera) {
    for (const g of this.list) g.render(dt, camera);
  }

  nearest(pos, maxDist = Infinity, filter = null) {
    let best = null;
    let bestD = maxDist;
    for (const g of this.list) {
      if (filter && !filter(g)) continue;
      const d = Math.hypot(g.pos.x - pos.x, g.pos.z - pos.z);
      if (d < bestD) {
        bestD = d;
        best = g;
      }
    }
    return best;
  }
}
