import * as THREE from '../vendor/three.module.js';
import { WORLD, blockCentre, STREET_NAMES, VENUE_NAMES } from './config.js';
import { makeRng, randRange, pick, clamp } from './util.js';

// ---------------------------------------------------------------------------
// Procedural textures
// ---------------------------------------------------------------------------

const WINDOW_COLS = 4;
const WINDOW_ROWS = 4;
const METRES_PER_WINDOW = 4.0;
const METRES_PER_FLOOR = 3.4;

// Returns { map, emissiveMap } for one building style. The emissive canvas only
// contains the lit windows so they glow against the night without washing out
// the brick.
function makeFacadeTextures(rng, baseHex, litFraction) {
  const CELL = 32;
  const w = WINDOW_COLS * CELL;
  const h = WINDOW_ROWS * CELL;

  const base = document.createElement('canvas');
  base.width = w;
  base.height = h;
  const bc = base.getContext('2d');

  const glow = document.createElement('canvas');
  glow.width = w;
  glow.height = h;
  const gc = glow.getContext('2d');

  bc.fillStyle = baseHex;
  bc.fillRect(0, 0, w, h);
  gc.fillStyle = '#000000';
  gc.fillRect(0, 0, w, h);

  // Subtle masonry noise.
  for (let i = 0; i < 900; i++) {
    const a = 0.06 * rng();
    bc.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    bc.fillRect(rng() * w, rng() * h, 2 + rng() * 5, 1 + rng() * 3);
  }

  for (let cy = 0; cy < WINDOW_ROWS; cy++) {
    for (let cx = 0; cx < WINDOW_COLS; cx++) {
      const px = cx * CELL + 7;
      const py = cy * CELL + 6;
      const ww = CELL - 14;
      const hh = CELL - 13;

      // Dark recess for every window.
      bc.fillStyle = '#0a0d14';
      bc.fillRect(px, py, ww, hh);

      if (rng() < litFraction) {
        const warm = rng();
        const col = warm > 0.82
          ? `rgb(180,215,255)`
          : `rgb(255,${190 + Math.floor(rng() * 45)},${120 + Math.floor(rng() * 60)})`;
        bc.fillStyle = col;
        bc.fillRect(px, py, ww, hh);
        gc.fillStyle = col;
        gc.fillRect(px, py, ww, hh);
      }

      // Window frame.
      bc.strokeStyle = 'rgba(0,0,0,0.55)';
      bc.lineWidth = 2;
      bc.strokeRect(px, py, ww, hh);
      bc.beginPath();
      bc.moveTo(px + ww / 2, py);
      bc.lineTo(px + ww / 2, py + hh);
      bc.stroke();
    }
  }

  const mk = (canvas) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  return { map: mk(base), emissiveMap: mk(glow) };
}

// One big top-down painting of the street layout, stretched over the ground.
function makeGroundTexture(rng) {
  const S = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext('2d');
  const px = S / WORLD.size; // pixels per metre

  c.fillStyle = '#1b1d22'; // asphalt
  c.fillRect(0, 0, S, S);

  for (let i = 0; i < 4000; i++) {
    c.fillStyle = `rgba(255,255,255,${0.02 + rng() * 0.03})`;
    c.fillRect(rng() * S, rng() * S, 1 + rng() * 3, 1 + rng() * 3);
  }

  // Lane dashes down the centre of every road.
  c.strokeStyle = 'rgba(230,215,140,0.55)';
  c.lineWidth = Math.max(2, 0.35 * px);
  c.setLineDash([6 * px, 6 * px]);
  for (let i = 0; i <= WORLD.gridN; i++) {
    const p = i * WORLD.cell * px;
    c.beginPath();
    c.moveTo(p, 0);
    c.lineTo(p, S);
    c.stroke();
    c.beginPath();
    c.moveTo(0, p);
    c.lineTo(S, p);
    c.stroke();
  }
  c.setLineDash([]);

  // Sidewalk + lot for each block.
  for (let i = 0; i < WORLD.gridN; i++) {
    for (let j = 0; j < WORLD.gridN; j++) {
      const x0 = (i * WORLD.cell + WORLD.road / 2) * px;
      const y0 = (j * WORLD.cell + WORLD.road / 2) * px;
      const s = WORLD.block * px;

      c.fillStyle = '#3a3d44'; // kerb + sidewalk
      c.fillRect(x0, y0, s, s);
      c.fillStyle = '#2a2c31'; // interior lot
      c.fillRect(x0 + 3 * px, y0 + 3 * px, s - 6 * px, s - 6 * px);

      // Crosswalk stripes on the block's four faces.
      c.fillStyle = 'rgba(235,235,235,0.35)';
      for (let k = 0; k < 5; k++) {
        const o = (k * 1.9 + 1.2) * px;
        c.fillRect(x0 + o, y0 - WORLD.road * px * 0.42, 1.0 * px, WORLD.road * px * 0.36);
        c.fillRect(x0 + s - o, y0 + s + WORLD.road * px * 0.06, 1.0 * px, WORLD.road * px * 0.36);
        c.fillRect(x0 - WORLD.road * px * 0.42, y0 + s - o, WORLD.road * px * 0.36, 1.0 * px);
        c.fillRect(x0 + s + WORLD.road * px * 0.06, y0 + o, WORLD.road * px * 0.36, 1.0 * px);
      }
    }
  }

  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---------------------------------------------------------------------------
// Geometry assembly
// ---------------------------------------------------------------------------

// Appends the four side quads of a box, with UVs scaled so windows keep a
// constant real-world size regardless of how big the building is.
function pushFacades(buf, cx, cz, w, d, h, tint) {
  const hx = w / 2;
  const hz = d / 2;
  const uRep = Math.max(1, Math.round(w / (WINDOW_COLS * METRES_PER_WINDOW)));
  const vRep = Math.max(1, Math.round(h / (WINDOW_ROWS * METRES_PER_FLOOR)));
  const uRepZ = Math.max(1, Math.round(d / (WINDOW_COLS * METRES_PER_WINDOW)));

  const faces = [
    // [normal, corner order (x,y,z) ..., uMax]
    [[0, 0, 1], [[-hx, 0, hz], [hx, 0, hz], [hx, h, hz], [-hx, h, hz]], uRep],
    [[0, 0, -1], [[hx, 0, -hz], [-hx, 0, -hz], [-hx, h, -hz], [hx, h, -hz]], uRep],
    [[1, 0, 0], [[hx, 0, hz], [hx, 0, -hz], [hx, h, -hz], [hx, h, hz]], uRepZ],
    [[-1, 0, 0], [[-hx, 0, -hz], [-hx, 0, hz], [-hx, h, hz], [-hx, h, -hz]], uRepZ],
  ];

  for (const [n, corners, uMax] of faces) {
    const start = buf.pos.length / 3;
    const uvs = [[0, 0], [uMax, 0], [uMax, vRep], [0, vRep]];
    for (let k = 0; k < 4; k++) {
      const [x, y, z] = corners[k];
      buf.pos.push(cx + x, y, cz + z);
      buf.nrm.push(n[0], n[1], n[2]);
      buf.uv.push(uvs[k][0], uvs[k][1]);
      buf.col.push(tint.r, tint.g, tint.b);
    }
    buf.idx.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
}

function pushRoof(buf, cx, cz, w, d, h, tint) {
  const hx = w / 2;
  const hz = d / 2;
  const start = buf.pos.length / 3;
  const corners = [[-hx, hz], [hx, hz], [hx, -hz], [-hx, -hz]];
  const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let k = 0; k < 4; k++) {
    buf.pos.push(cx + corners[k][0], h, cz + corners[k][1]);
    buf.nrm.push(0, 1, 0);
    buf.uv.push(uvs[k][0], uvs[k][1]);
    buf.col.push(tint.r, tint.g, tint.b);
  }
  buf.idx.push(start, start + 2, start + 1, start, start + 3, start + 2);
}

function newBuf() {
  return { pos: [], nrm: [], uv: [], col: [], idx: [] };
}

function toGeometry(buf) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
  g.setIndex(buf.idx);
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------

const HASH_CELL = 20;

export class World {
  constructor(scene, seed = 20250728) {
    this.scene = scene;
    this.rng = makeRng(seed);
    this.colliders = []; // { minX, maxX, minZ, maxZ, top }
    this.hash = new Map();
    this.jobSpots = [];
    this.streetLights = [];

    this.hq = blockCentre(WORLD.hqBlock.i, WORLD.hqBlock.j);
    // Spawn / garage mouth sits on the road just south of the firehouse.
    this.hqDoor = { x: this.hq.x, z: this.hq.z + WORLD.block / 2 + 4 };

    this._buildSky();
    this._buildGround();
    this._buildCity();
    this._buildFirehouse();
    this._buildStreetFurniture();
    this._buildBounds();
    this._buildLampPool();
  }

  // A handful of real lights that chase the nearest lamp posts, so the streets
  // have pools of light without paying for 160 point lights.
  _buildLampPool() {
    this.lampPool = [];
    for (let i = 0; i < 5; i++) {
      const l = new THREE.PointLight(0xffd79a, 240, 34, 2);
      l.position.set(0, 7.1, 0);
      l.visible = false;
      this.scene.add(l);
      this.lampPool.push(l);
    }
    this._lampScratch = [];
  }

  // How many of the pooled lamp lights are allowed to be on (perf lever).
  setLampBudget(n) {
    this.lampBudget = n;
  }

  updateLampPool(x, z) {
    const budget = this.lampBudget ?? this.lampPool.length;
    const near = this._lampScratch;
    near.length = 0;
    for (const s of this.streetLights) {
      const d = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
      if (d < 3600) near.push({ s, d });
    }
    near.sort((a, b) => a.d - b.d);
    for (let i = 0; i < this.lampPool.length; i++) {
      const l = this.lampPool[i];
      if (i < near.length && i < budget) {
        l.visible = true;
        l.position.set(near[i].s.x, 7.1, near[i].s.z);
      } else {
        l.visible = false;
      }
    }
  }

  // -- construction --------------------------------------------------------

  _buildSky() {
    const scene = this.scene;
    scene.background = new THREE.Color(0x070912);
    scene.fog = new THREE.FogExp2(0x0a0e1c, 0.0062);

    const hemi = new THREE.HemisphereLight(0x2a3f6b, 0x0b0d12, 0.85);
    scene.add(hemi);

    const moon = new THREE.DirectionalLight(0x9fb6ff, 0.55);
    moon.position.set(-120, 180, 90);
    scene.add(moon);

    scene.add(new THREE.AmbientLight(0x121a2e, 1.0));

    // Stars.
    const N = 900;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const r = 900;
      const th = this.rng() * Math.PI * 2;
      const ph = Math.acos(this.rng() * 0.85 + 0.1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = r * Math.cos(ph);
      pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(
      sg,
      new THREE.PointsMaterial({ color: 0xbfd0ff, size: 2.6, sizeAttenuation: false, fog: false })
    );
    stars.frustumCulled = false;
    scene.add(stars);

    const moonDisc = new THREE.Mesh(
      new THREE.CircleGeometry(38, 32),
      new THREE.MeshBasicMaterial({ color: 0xdfe6ff, fog: false })
    );
    moonDisc.position.set(-420, 430, 480);
    moonDisc.lookAt(0, 0, 0);
    scene.add(moonDisc);
  }

  _buildGround() {
    const tex = makeGroundTexture(this.rng);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD.size, WORLD.size),
      new THREE.MeshLambertMaterial({ map: tex })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = false;
    this.scene.add(ground);

    const outskirts = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD.size * 8, WORLD.size * 8),
      new THREE.MeshLambertMaterial({ color: 0x0d1018 })
    );
    outskirts.rotation.x = -Math.PI / 2;
    outskirts.position.y = -0.05;
    this.scene.add(outskirts);
  }

  _buildCity() {
    const rng = this.rng;
    const styles = [
      makeFacadeTextures(makeRng(11), '#4a3f3a', 0.34), // brownstone
      makeFacadeTextures(makeRng(22), '#3b4450', 0.28), // bluestone
      makeFacadeTextures(makeRng(33), '#514a44', 0.4), // sandstone
    ];
    const bufs = [newBuf(), newBuf(), newBuf()];
    const roofBuf = newBuf();
    const roofTint = new THREE.Color(0x23262c);
    const centre = (WORLD.gridN - 1) / 2;

    for (let i = 0; i < WORLD.gridN; i++) {
      for (let j = 0; j < WORLD.gridN; j++) {
        if (i === WORLD.hqBlock.i && j === WORLD.hqBlock.j) continue;

        const bc = blockCentre(i, j);
        // Closer to downtown => taller.
        const distC = Math.hypot(i - centre, j - centre) / centre;
        const heightBias = clamp(1.25 - distC, 0.18, 1.0);

        // Split the block into 1, 2 or 4 lots.
        const splitX = rng() < 0.72 ? 2 : 1;
        const splitZ = rng() < 0.72 ? 2 : 1;
        const lotW = WORLD.block / splitX;
        const lotD = WORLD.block / splitZ;

        const venue = pick(rng, VENUE_NAMES);
        const street = pick(rng, STREET_NAMES);
        const number = 100 * (i + 1) + Math.floor(rng() * 90);

        let builtAny = false;
        for (let lx = 0; lx < splitX; lx++) {
          for (let lz = 0; lz < splitZ; lz++) {
            // Occasional empty lot: parking, park, construction gap.
            if (rng() < 0.13) continue;

            const margin = randRange(rng, 2.5, 5.0);
            const w = lotW - margin * 2;
            const d = lotD - margin * 2;
            const cx = bc.x - WORLD.block / 2 + lotW * (lx + 0.5);
            const cz = bc.z - WORLD.block / 2 + lotD * (lz + 0.5);

            const base = randRange(rng, 9, 24);
            const h = Math.round((base + heightBias * randRange(rng, 6, 46)) / METRES_PER_FLOOR)
              * METRES_PER_FLOOR;

            const s = Math.floor(rng() * 3);
            const tint = new THREE.Color().setHSL(
              0.06 + rng() * 0.1,
              0.08 + rng() * 0.12,
              0.42 + rng() * 0.22
            );
            pushFacades(bufs[s], cx, cz, w, d, h, tint);
            pushRoof(roofBuf, cx, cz, w, d, h, roofTint);
            this._addCollider(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, h);
            builtAny = true;

            // Rooftop water tower on tall buildings.
            if (h > 34 && rng() < 0.45) {
              const tw = randRange(rng, 3.5, 5.5);
              pushFacades(bufs[2], cx, cz, tw, tw, h + 5, new THREE.Color(0x30261f));
              pushRoof(roofBuf, cx, cz, tw, tw, h + 5, new THREE.Color(0x191512));
            }
          }
        }

        if (builtAny) {
          // A callable address on the sidewalk, facing the southern road.
          this.jobSpots.push({
            block: { i, j },
            name: `${number} ${street} St — ${venue}`,
            x: bc.x + randRange(rng, -WORLD.block * 0.3, WORLD.block * 0.3),
            z: bc.z + WORLD.block / 2 + WORLD.road * 0.28,
          });
        }
      }
    }

    for (let s = 0; s < 3; s++) {
      const mat = new THREE.MeshLambertMaterial({
        map: styles[s].map,
        emissiveMap: styles[s].emissiveMap,
        emissive: 0xffffff,
        emissiveIntensity: 0.9,
        vertexColors: true,
      });
      const mesh = new THREE.Mesh(toGeometry(bufs[s]), mat);
      mesh.matrixAutoUpdate = false;
      this.scene.add(mesh);
    }
    const roofMesh = new THREE.Mesh(
      toGeometry(roofBuf),
      new THREE.MeshLambertMaterial({ vertexColors: true })
    );
    roofMesh.matrixAutoUpdate = false;
    this.scene.add(roofMesh);
  }

  _buildFirehouse() {
    const { x, z } = this.hq;
    const W = 34;
    const D = 26;
    const H = 19;

    const brick = new THREE.MeshLambertMaterial({ color: 0x7a3a30 });
    const trim = new THREE.MeshLambertMaterial({ color: 0x2b2f36 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), brick);
    body.position.set(x, H / 2, z);
    this.scene.add(body);
    this._addCollider(x - W / 2, x + W / 2, z - D / 2, z + D / 2, H);

    const cornice = new THREE.Mesh(new THREE.BoxGeometry(W + 2.4, 1.8, D + 2.4), trim);
    cornice.position.set(x, H + 0.6, z);
    this.scene.add(cornice);

    // Stone plinth.
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(W + 1.6, 2.2, D + 1.6), trim);
    plinth.position.set(x, 1.1, z);
    this.scene.add(plinth);

    // Garage door on the south face: dark slats with the bay lit behind them.
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(13.4, 9.6, 0.5), trim);
    doorFrame.position.set(x, 4.9, z + D / 2 + 0.26);
    this.scene.add(doorFrame);

    const slatMat = new THREE.MeshLambertMaterial({
      color: 0x232830,
      emissive: 0xffb85c,
      emissiveIntensity: 0.16,
    });
    for (let s = 0; s < 7; s++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(12, 1.05, 0.34), slatMat);
      slat.position.set(x, 0.9 + s * 1.2, z + D / 2 + 0.5);
      this.scene.add(slat);
    }

    // Windows on the upper floors.
    const winMat = new THREE.MeshBasicMaterial({ color: 0xffd79a });
    const frameMat = new THREE.MeshLambertMaterial({ color: 0x1a1e25 });
    for (let row = 0; row < 2; row++) {
      for (let col = -1; col <= 1; col++) {
        const wy = 12.2 + row * 4.4;
        const wx = x + col * 9.2;
        const f = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.2, 0.34), frameMat);
        f.position.set(wx, wy, z + D / 2 + 0.3);
        const w = new THREE.Mesh(new THREE.BoxGeometry(3.5, 2.5, 0.32), winMat);
        w.position.set(wx, wy, z + D / 2 + 0.42);
        this.scene.add(f, w);
      }
    }

    // Lit sign over the door — painted on a canvas so it can actually read.
    const sc = document.createElement('canvas');
    sc.width = 1024;
    sc.height = 128;
    const sctx = sc.getContext('2d');
    sctx.fillStyle = '#120d06';
    sctx.fillRect(0, 0, 1024, 128);
    sctx.fillStyle = '#ffcf5c';
    sctx.font = 'bold 64px monospace';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.fillText('ECTOCITY PARANORMAL', 512, 44);
    sctx.font = 'bold 34px monospace';
    sctx.fillStyle = '#f2f6ff';
    sctx.fillText('CONTAINMENT SERVICES · EST. 1984', 512, 94);
    const signTex = new THREE.CanvasTexture(sc);
    signTex.colorSpace = THREE.SRGBColorSpace;

    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(19, 2.6, 0.5),
      [
        trim, trim, trim, trim,
        new THREE.MeshBasicMaterial({ map: signTex }),
        trim,
      ]
    );
    sign.position.set(x, 10.6, z + D / 2 + 0.45);
    this.scene.add(sign);

    // Wall sconces either side of the bay.
    for (const side of [-1, 1]) {
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.5, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xffd79a })
      );
      lamp.position.set(x + side * 8.4, 8.2, z + D / 2 + 0.9);
      this.scene.add(lamp);
      const l = new THREE.PointLight(0xffc65c, 34, 22, 2);
      l.position.set(x + side * 8.4, 8.0, z + D / 2 + 2.2);
      this.scene.add(l);
    }

    const glow = new THREE.PointLight(0xffc65c, 60, 30, 2);
    glow.position.set(x, 5.5, z + D / 2 + 5);
    this.scene.add(glow);

    // Beacon so you can find home from across town.
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 0.9, 260, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffc65c,
        transparent: true,
        opacity: 0.1,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
      })
    );
    beacon.position.set(x, 130, z);
    this.scene.add(beacon);

    this.shopSpot = { x, z: z + D / 2 + 3.4 };
  }

  _buildStreetFurniture() {
    const rng = this.rng;
    const half = WORLD.size / 2;

    // Lamp posts along every intersection corner.
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.18, 7, 6);
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x1c2027 });
    const lampGeo = new THREE.SphereGeometry(0.42, 8, 6);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffd79a, fog: true });

    const spots = [];
    for (let i = 0; i <= WORLD.gridN; i++) {
      for (let j = 0; j <= WORLD.gridN; j++) {
        const px = i * WORLD.cell - half;
        const pz = j * WORLD.cell - half;
        const o = WORLD.road / 2 + 1.1;
        spots.push([px + o, pz + o], [px - o, pz - o]);
      }
    }
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, spots.length);
    const lamps = new THREE.InstancedMesh(lampGeo, lampMat, spots.length);
    const m = new THREE.Matrix4();
    spots.forEach(([px, pz], k) => {
      m.makeTranslation(px, 3.5, pz);
      poles.setMatrixAt(k, m);
      m.makeTranslation(px, 7.1, pz);
      lamps.setMatrixAt(k, m);
      this.streetLights.push({ x: px, z: pz });
    });
    poles.instanceMatrix.needsUpdate = true;
    lamps.instanceMatrix.needsUpdate = true;
    this.scene.add(poles, lamps);

    // Parked cars hugging the kerbs.
    const carBody = [];
    for (let i = 0; i < WORLD.gridN; i++) {
      for (let j = 0; j < WORLD.gridN; j++) {
        const bc = blockCentre(i, j);
        const along = WORLD.block;
        for (let k = 0; k < 5; k++) {
          if (rng() < 0.42) continue;
          const t = (k / 4 - 0.5) * along * 0.86;
          const side = rng() < 0.5;
          const offs = WORLD.block / 2 + WORLD.road * 0.24;
          const horiz = rng() < 0.5;
          const px = horiz ? bc.x + t : bc.x + (side ? offs : -offs);
          const pz = horiz ? bc.z + (side ? offs : -offs) : bc.z + t;
          carBody.push({ x: px, z: pz, rot: horiz ? 0 : Math.PI / 2, hue: rng() });
        }
      }
    }

    const bodyGeo = new THREE.BoxGeometry(4.4, 1.15, 1.9);
    const cabGeo = new THREE.BoxGeometry(2.3, 0.85, 1.75);
    const carMat = new THREE.MeshLambertMaterial({ vertexColors: false, color: 0xffffff });
    const bodies = new THREE.InstancedMesh(bodyGeo, carMat, carBody.length);
    const cabs = new THREE.InstancedMesh(cabGeo, carMat.clone(), carBody.length);
    const col = new THREE.Color();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3(1, 1, 1);
    const v = new THREE.Vector3();
    carBody.forEach((c, k) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), c.rot);
      v.set(c.x, 0.72, c.z);
      m.compose(v, q, sc);
      bodies.setMatrixAt(k, m);
      v.set(c.x - Math.cos(c.rot) * 0.35, 1.72, c.z + Math.sin(c.rot) * 0.35);
      m.compose(v, q, sc);
      cabs.setMatrixAt(k, m);
      col.setHSL(c.hue, 0.35, 0.22 + c.hue * 0.2);
      bodies.setColorAt(k, col);
      cabs.setColorAt(k, col.clone().multiplyScalar(0.6));
      // Parked cars are solid.
      this._addCollider(c.x - 2.3, c.x + 2.3, c.z - 1.1, c.z + 1.1, 1.6);
    });
    bodies.instanceMatrix.needsUpdate = true;
    cabs.instanceMatrix.needsUpdate = true;
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    if (cabs.instanceColor) cabs.instanceColor.needsUpdate = true;
    this.scene.add(bodies, cabs);
  }

  _buildBounds() {
    const h = WORLD.size / 2 + 6;
    const t = 30;
    this._addCollider(-h - t, h + t, -h - t, -h, 60);
    this._addCollider(-h - t, h + t, h, h + t, 60);
    this._addCollider(-h - t, -h, -h - t, h + t, 60);
    this._addCollider(h, h + t, -h - t, h + t, 60);
  }

  // -- collision -----------------------------------------------------------

  _addCollider(minX, maxX, minZ, maxZ, top) {
    const box = { minX, maxX, minZ, maxZ, top };
    const idx = this.colliders.push(box) - 1;
    const i0 = Math.floor(minX / HASH_CELL);
    const i1 = Math.floor(maxX / HASH_CELL);
    const j0 = Math.floor(minZ / HASH_CELL);
    const j1 = Math.floor(maxZ / HASH_CELL);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const key = i + ',' + j;
        let list = this.hash.get(key);
        if (!list) this.hash.set(key, (list = []));
        list.push(idx);
      }
    }
    return box;
  }

  // All colliders whose cells overlap the query circle.
  near(x, z, r) {
    const out = [];
    const seen = new Set();
    const i0 = Math.floor((x - r) / HASH_CELL);
    const i1 = Math.floor((x + r) / HASH_CELL);
    const j0 = Math.floor((z - r) / HASH_CELL);
    const j1 = Math.floor((z + r) / HASH_CELL);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const list = this.hash.get(i + ',' + j);
        if (!list) continue;
        for (const idx of list) {
          if (seen.has(idx)) continue;
          seen.add(idx);
          out.push(this.colliders[idx]);
        }
      }
    }
    return out;
  }

  // Push a circle of radius r out of any box it overlaps. Mutates `p` (has x,z).
  resolveCircle(p, r) {
    let hit = null;
    const boxes = this.near(p.x, p.z, r + 2);
    for (const b of boxes) {
      const cx = clamp(p.x, b.minX, b.maxX);
      const cz = clamp(p.z, b.minZ, b.maxZ);
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;

      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        const push = r - d;
        p.x += (dx / d) * push;
        p.z += (dz / d) * push;
        hit = { nx: dx / d, nz: dz / d, box: b };
      } else {
        // Deep inside: eject along the shallowest axis.
        const toL = p.x - b.minX;
        const toR = b.maxX - p.x;
        const toB = p.z - b.minZ;
        const toT = b.maxZ - p.z;
        const mn = Math.min(toL, toR, toB, toT);
        if (mn === toL) { p.x = b.minX - r; hit = { nx: -1, nz: 0, box: b }; }
        else if (mn === toR) { p.x = b.maxX + r; hit = { nx: 1, nz: 0, box: b }; }
        else if (mn === toB) { p.z = b.minZ - r; hit = { nx: 0, nz: -1, box: b }; }
        else { p.z = b.maxZ + r; hit = { nx: 0, nz: 1, box: b }; }
      }
    }
    return hit;
  }

  // True if the point is inside any collider footprint below `y`.
  isSolid(x, y, z) {
    for (const b of this.near(x, z, 0.1)) {
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && y <= b.top) return true;
    }
    return false;
  }

  // Roads are the gaps between block footprints — used to keep the van sane
  // and to place traffic.
  isRoad(x, z) {
    const half = WORLD.size / 2;
    const u = ((x + half) % WORLD.cell + WORLD.cell) % WORLD.cell;
    const v = ((z + half) % WORLD.cell + WORLD.cell) % WORLD.cell;
    return u < WORLD.road || v < WORLD.road;
  }

  randomJobSpot(rng, avoid) {
    for (let tries = 0; tries < 40; tries++) {
      const s = this.jobSpots[Math.floor(rng() * this.jobSpots.length)];
      if (!s) break;
      if (avoid && Math.hypot(s.x - avoid.x, s.z - avoid.z) < 90) continue;
      return s;
    }
    return this.jobSpots[0];
  }
}
