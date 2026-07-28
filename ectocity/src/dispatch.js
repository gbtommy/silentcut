import * as THREE from '../vendor/three.module.js';
import { ECONOMY, GHOST_TYPES, GHOST } from './config.js';
import { pickWeighted, randRange, clamp } from './util.js';

const ARRIVE_RADIUS = 22;

// Dispatch owns the job loop: a call comes in, you drive to the address, the
// entities materialise, you bag them, you get paid minus what you broke.
export class Dispatch {
  constructor(scene, world, ghosts, rng) {
    this.scene = scene;
    this.world = world;
    this.ghosts = ghosts;
    this.rng = rng;

    this.state = 'idle'; // idle | enroute | active | payout
    this.call = null;
    this.idleT = 0;
    this.cooldownT = 0;
    this.jobsDone = 0;
    this.rep = 0;
    this.propertyDamage = 0;
    this.onLog = () => {};
    this.onPayout = () => {};

    this._buildWaypoint();
  }

  _buildWaypoint() {
    this.waypoint = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.2, 200, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x4dffb0,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
      })
    );
    beam.position.y = 100;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(3.0, 3.9, 32),
      new THREE.MeshBasicMaterial({
        color: 0x4dffb0,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    this.waypointRing = ring;
    this.waypoint.add(beam, ring);
    this.waypoint.visible = false;
    this.scene.add(this.waypoint);
  }

  // Difficulty scales with completed jobs, capped so it stays playable.
  _rollCall(playerPos) {
    const spot = this.world.randomJobSpot(this.rng, playerPos);
    const tier = clamp(this.jobsDone / 6, 0, 3);
    const count = 1 + Math.floor(this.rng() * (1 + tier));

    const types = [];
    for (let i = 0; i < count; i++) {
      let key = pickWeighted(this.rng, GHOST_TYPES);
      // Early jobs stay off the nasty end of the table.
      if (this.jobsDone < 3 && (key === 'revenant' || key === 'poltergeist')) key = 'vapor';
      types.push(key);
    }

    let payout = 0;
    for (const k of types) payout += GHOST_TYPES[k].payout;
    payout = Math.round(payout * randRange(this.rng, 0.9, 1.25));

    const worst = types.reduce(
      (a, b) => (GHOST_TYPES[b].payout > GHOST_TYPES[a].payout ? b : a),
      types[0]
    );

    return {
      spot,
      types,
      payout,
      headline: GHOST_TYPES[worst].name,
      damage: 0,
      timer: 0,
    };
  }

  requestCall(playerPos, manual = false) {
    if (this.state !== 'idle') {
      if (manual) this.onLog('Dispatch: you are already on a job.', 'warn');
      return false;
    }
    if (this.cooldownT > 0 && !manual) return false;

    this.call = this._rollCall(playerPos);
    this.state = 'enroute';
    this.idleT = 0;
    this.waypoint.position.set(this.call.spot.x, 0, this.call.spot.z);
    this.waypoint.visible = true;

    this.onLog(
      `DISPATCH — ${this.call.headline} reported at ${this.call.spot.name}. ` +
      `Estimated fee ${'$' + this.call.payout.toLocaleString('en-US')}.`,
      'call'
    );
    return true;
  }

  abandon(reason) {
    if (!this.call) return;
    this.ghosts.clear();
    this.waypoint.visible = false;
    this.state = 'idle';
    this.cooldownT = ECONOMY.callCooldown;
    this.call = null;
    this.onLog(`Job lost — ${reason}`, 'bad');
  }

  addDamage(amount) {
    if (this.call) this.call.damage += amount;
    this.propertyDamage += amount;
  }

  get remaining() {
    return this.ghosts.list.length;
  }

  update(dt, player, t) {
    if (this.cooldownT > 0) this.cooldownT -= dt;

    if (this.state === 'idle') {
      this.idleT += dt;
      if (this.idleT > ECONOMY.autoCallEvery && this.cooldownT <= 0) {
        this.requestCall(player.pos);
      }
      return;
    }

    const c = this.call;
    const dist = Math.hypot(player.pos.x - c.spot.x, player.pos.z - c.spot.z);

    if (this.state === 'enroute') {
      this.waypointRing.scale.setScalar(1 + Math.sin(t * 3) * 0.08);
      if (dist < ARRIVE_RADIUS) {
        this.state = 'active';
        this.waypoint.visible = false;
        const spread = 9;
        c.types.forEach((key, i) => {
          const ang = (i / c.types.length) * Math.PI * 2 + this.rng();
          this.ghosts.spawn(key, {
            x: c.spot.x + Math.cos(ang) * spread,
            z: c.spot.z + Math.sin(ang) * spread,
          });
        });
        this.onLog(
          `On scene. ${c.types.length} ${c.types.length === 1 ? 'entity' : 'entities'} ` +
          `active. Light 'em up.`,
          'call'
        );
      }
      return;
    }

    if (this.state === 'active') {
      c.timer += dt;

      // Wander too far and the entities scatter into the city.
      if (dist > 140) {
        this.abandon('you left the scene.');
        return;
      }
      if (c.timer > GHOST.escapeAfter) {
        this.abandon('the entities dispersed.');
        return;
      }

      if (this.ghosts.list.length === 0) {
        const damage = Math.min(c.damage, c.payout * ECONOMY.damageCap);
        const net = Math.max(0, Math.round(c.payout - damage));
        this.jobsDone++;
        this.rep += ECONOMY.repPerJob;
        this.onPayout({
          gross: c.payout,
          damage: Math.round(damage),
          net,
          address: c.spot.name,
        });
        this.state = 'idle';
        this.cooldownT = ECONOMY.callCooldown;
        this.idleT = 0;
        this.call = null;
      }
    }
  }
}
