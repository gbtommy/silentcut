import * as THREE from '../vendor/three.module.js';
import { VAN } from './config.js';
import { clamp, damp, angleDelta } from './util.js';

// The Ecto van: arcade handling, chase camera, and a light bar that earns its
// keep on a dark street.
export class Vehicle {
  constructor(world, scene, spawn) {
    this.world = world;
    this.pos = new THREE.Vector3(spawn.x, 0, spawn.z);
    this.heading = 0;
    this.speed = 0;
    this.topSpeedMul = 1;
    this.camYaw = 0;
    this.camPitch = 0.12;
    this.sirenOn = false;
    this.sirenPhase = 0;
    this.group = new THREE.Group();
    this._build();
    scene.add(this.group);
    this._tmp = new THREE.Vector3();
  }

  _build() {
    const g = this.group;

    const shell = new THREE.MeshLambertMaterial({
      color: 0xe8eaee,
      emissive: 0x2a2f38,
    });
    const dark = new THREE.MeshLambertMaterial({ color: 0x1a1d24 });
    const glass = new THREE.MeshLambertMaterial({ color: 0x2b3a4d });

    const body = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.5, 5.6), shell);
    body.position.y = 1.15;
    g.add(body);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1.15, 2.9), shell);
    cabin.position.set(0, 2.35, -0.5);
    g.add(cabin);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.9, 0.2), glass);
    windshield.position.set(0, 2.35, -1.98);
    g.add(windshield);

    const sideGlassL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.8, 2.4), glass);
    sideGlassL.position.set(1.14, 2.35, -0.5);
    g.add(sideGlassL);
    const sideGlassR = sideGlassL.clone();
    sideGlassR.position.x = -1.14;
    g.add(sideGlassR);

    // Roof rack of nonsense equipment.
    const rack = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.3, 2.2), dark);
    rack.position.set(0, 3.05, 1.1);
    g.add(rack);
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.16, 12), dark);
    dish.rotation.z = Math.PI / 2.6;
    dish.position.set(0.4, 3.45, 1.4);
    g.add(dish);

    // Light bar.
    this.lightL = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.26, 0.4),
      new THREE.MeshBasicMaterial({ color: 0xff3355 })
    );
    this.lightL.position.set(-0.5, 3.06, -0.3);
    this.lightR = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.26, 0.4),
      new THREE.MeshBasicMaterial({ color: 0x3388ff })
    );
    this.lightR.position.set(0.5, 3.06, -0.3);
    g.add(this.lightL, this.lightR);

    this.beaconLight = new THREE.PointLight(0xff3355, 0, 32, 2);
    this.beaconLight.position.set(0, 3.5, -0.3);
    g.add(this.beaconLight);

    // Soft fill so the bodywork reads at night from the chase camera.
    const fill = new THREE.PointLight(0xbcd0ff, 14, 9, 2);
    fill.position.set(0, 4.4, 1.2);
    g.add(fill);

    // Wheels.
    const wheelGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.36, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshLambertMaterial({ color: 0x0f1116 });
    this.wheels = [];
    for (const [x, z] of [[1.15, -1.7], [-1.15, -1.7], [1.15, 1.75], [-1.15, 1.75]]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(x, 0.55, z);
      g.add(w);
      this.wheels.push(w);
    }

    // Headlights.
    const hlGeo = new THREE.BoxGeometry(0.5, 0.28, 0.16);
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff2cf });
    const h1 = new THREE.Mesh(hlGeo, hlMat);
    h1.position.set(0.78, 1.2, -2.82);
    const h2 = h1.clone();
    h2.position.x = -0.78;
    g.add(h1, h2);

    this.headlight = new THREE.SpotLight(0xfff0d0, 600, 70, 0.6, 0.5, 1.6);
    this.headlight.position.set(0, 1.4, -2.6);
    this.headlightTarget = new THREE.Object3D();
    this.headlightTarget.position.set(0, 0.2, -26);
    this.headlight.target = this.headlightTarget;
    g.add(this.headlight, this.headlightTarget);

    const tailMat = new THREE.MeshBasicMaterial({ color: 0x8a1220 });
    const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.24, 0.14), tailMat);
    t1.position.set(0.85, 1.25, 2.82);
    const t2 = t1.clone();
    t2.position.x = -0.85;
    g.add(t1, t2);
  }

  // Where a player standing next to the van ends up when they get out.
  exitPos(out = new THREE.Vector3()) {
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);
    return out.set(this.pos.x + rx * 2.6, 0, this.pos.z + rz * 2.6);
  }

  distanceTo(p) {
    return Math.hypot(this.pos.x - p.x, this.pos.z - p.z);
  }

  update(dt, input, driving) {
    if (driving) {
      const throttle = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
      const steerIn = (input.down('KeyA') ? 1 : 0) - (input.down('KeyD') ? 1 : 0);
      const handbrake = input.down('Space');

      const top = VAN.topSpeed * this.topSpeedMul;

      if (throttle > 0) {
        this.speed += VAN.accel * dt;
      } else if (throttle < 0) {
        this.speed -= (this.speed > 0 ? VAN.brake : VAN.accel * 0.6) * dt;
      } else {
        this.speed -= Math.sign(this.speed) * VAN.drag * 6 * dt;
        if (Math.abs(this.speed) < 0.25) this.speed = 0;
      }
      if (handbrake) this.speed -= Math.sign(this.speed) * VAN.brake * 1.5 * dt;

      this.speed = clamp(this.speed, -VAN.reverse, top);

      // Steering authority falls off with speed so it isn't twitchy flat out.
      const sp = Math.abs(this.speed);
      const authority = sp < 0.4 ? 0 : 1 - VAN.steerFalloff * (sp / top);
      this.heading += steerIn * VAN.steer * authority * dt * Math.sign(this.speed || 1);

      const fx = -Math.sin(this.heading);
      const fz = -Math.cos(this.heading);
      this.pos.x += fx * this.speed * dt;
      this.pos.z += fz * this.speed * dt;

      const hit = this.world.resolveCircle(this.pos, VAN.radius);
      if (hit) {
        const into = fx * hit.nx + fz * hit.nz;
        // Head-on impacts scrub most of the speed; glancing ones barely bite.
        const scrub = clamp(1 + into * 0.9, 0.15, 0.98);
        this.speed *= scrub;
        this.crashImpulse = Math.abs(into) * Math.abs(this.speed);
      } else {
        this.crashImpulse = 0;
      }

      for (const w of this.wheels) w.rotation.x -= (this.speed / 0.55) * dt;
    } else {
      this.speed = damp(this.speed, 0, 3, dt);
    }

    this.group.position.copy(this.pos);
    this.group.rotation.y = this.heading;

    // Siren strobe.
    if (this.sirenOn) {
      this.sirenPhase += dt * 6.5;
      const a = Math.sin(this.sirenPhase) > 0;
      this.lightL.material.color.setHex(a ? 0xff3355 : 0x3a0a12);
      this.lightR.material.color.setHex(a ? 0x121a33 : 0x3388ff);
      this.beaconLight.intensity = 55;
      this.beaconLight.color.setHex(a ? 0xff3355 : 0x3388ff);
    } else {
      this.lightL.material.color.setHex(0x561722);
      this.lightR.material.color.setHex(0x17325a);
      this.beaconLight.intensity = 0;
    }
  }

  look(dx, dy) {
    this.camYaw -= dx * 0.0024;
    this.camPitch = clamp(this.camPitch - dy * 0.0018, -0.35, 0.75);
  }

  applyCamera(camera, dt) {
    // Camera drifts back behind the van when you're moving forward.
    if (Math.abs(this.speed) > 3) {
      this.camYaw = damp(this.camYaw, 0, 1.6, dt);
    }
    const yaw = this.heading + this.camYaw;
    const back = VAN.camBack + Math.abs(this.speed) * 0.06;
    const cx = this.pos.x + Math.sin(yaw) * back;
    const cz = this.pos.z + Math.cos(yaw) * back;
    const cy = VAN.camUp + this.camPitch * 4;

    camera.position.lerp(this._tmp.set(cx, cy, cz), 1 - Math.exp(-11 * dt));
    camera.lookAt(this.pos.x, 1.8, this.pos.z);
  }
}
