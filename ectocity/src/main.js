import * as THREE from '../vendor/three.module.js';
import { PACK, VAN, ECONOMY, UPGRADES, GHOST_TYPES } from './config.js';
import { makeRng, money, clamp } from './util.js';
import { Input } from './input.js';
import { World } from './world.js';
import { Player } from './player.js';
import { Vehicle } from './vehicle.js';
import { GhostManager } from './ghosts.js';
import { ProtonPack, Trap } from './weapons.js';
import { Dispatch } from './dispatch.js';
import { Hud } from './hud.js';
import { Audio } from './audio.js';
import { applyUpgrades, buyUpgrade } from './shop.js';
import { loadState, saveState, wipeState } from './save.js';

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(76, innerWidth / innerHeight, 0.1, 2200);
camera.rotation.order = 'YXZ';
scene.add(camera); // so the viewmodel parented to the camera actually draws

const rng = makeRng(0xec70c1);
const world = new World(scene, 20250728);
const ghosts = new GhostManager(scene, world, rng);
const player = new Player(world, { x: world.shopSpot.x + 6, z: world.shopSpot.z + 8 });
const van = new Vehicle(world, scene, { x: world.hqDoor.x - 9, z: world.hqDoor.z + 4 });
const pack = new ProtonPack(scene, camera, world, ghosts);
const trap = new Trap(scene, world);
const dispatch = new Dispatch(scene, world, ghosts, rng);
const audio = new Audio();
const hud = new Hud(document.getElementById('hud'));

const state = loadState();
dispatch.jobsDone = state.jobsDone;
dispatch.rep = state.rep;
let tuning = applyUpgrades(state.levels, { pack, trap, player, van });

let paused = true;
let shopOpen = false;
let time = 0;
let sirenOn = false;
let deathShown = false;

player.yaw = Math.PI;

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

dispatch.onLog = (msg, kind) => {
  hud.log(msg, kind);
  if (kind === 'call') audio.radio();
};

dispatch.onPayout = ({ gross, damage, net, address }) => {
  state.cash += net;
  state.jobsDone = dispatch.jobsDone;
  state.rep = dispatch.rep;
  saveState(state);
  audio.cash();
  hud.toast(
    `<b>JOB COMPLETE</b><span>${address}</span>` +
    `<span>Fee ${money(gross)} · damages <i class="bad">${money(-damage)}</i> · ` +
    `paid <i class="good">${money(net)}</i></span>`,
    'good'
  );
  hud.log(`Containment confirmed at ${address}. Paid ${money(net)}.`, 'good');
  if (trap.deployed) {
    trap.recall();
    hud.log('Trap retrieved.', 'info');
  }
};

Input.attach(canvas);
Input.onLockChange = (locked) => {
  if (!locked && !shopOpen && !player.dead) {
    paused = true;
    hud.showPause(true, 'Click to play');
  }
};

// Listen on the document so the pause / death overlays don't swallow the click
// that is supposed to start the game.
addEventListener('click', (e) => {
  if (shopOpen) return;
  if (e.target.closest?.('#shop')) return;
  if (player.dead) {
    respawn();
    return;
  }
  audio.init();
  Input.requestLock();
  paused = false;
  hud.showPause(false);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// Buying is keyboard-driven so it works without leaving pointer lock semantics.
addEventListener('keydown', (e) => {
  if (!shopOpen) return;
  const idx = parseInt(e.key, 10);
  if (!Number.isNaN(idx) && idx >= 1 && idx <= hud.shopKeys.length) {
    const key = hud.shopKeys[idx - 1];
    const res = buyUpgrade(state, key);
    if (res.ok) {
      tuning = applyUpgrades(state.levels, { pack, trap, player, van });
      saveState(state);
      audio.buy();
      hud.log(`Installed ${res.name} Mk${res.level} for ${money(res.cost)}.`, 'good');
    } else {
      audio.deny();
      hud.log(res.reason, 'warn');
    }
    hud.refreshShop(state);
  }
  if (e.code === 'Escape' || e.code === 'KeyE') closeShop();
});

function openShop() {
  shopOpen = true;
  paused = true;
  Input.exitLock();
  hud.showShop(true, state);
  hud.showPause(false);
}

function closeShop() {
  shopOpen = false;
  hud.showShop(false, state);
  hud.showPause(true, 'Click to play');
}

function respawn() {
  const fee = Math.round(state.cash * ECONOMY.hospitalFee);
  state.cash = Math.max(0, state.cash - fee);
  saveState(state);
  player.respawn({ x: world.shopSpot.x + 6, z: world.shopSpot.z + 8 });
  if (dispatch.state !== 'idle') dispatch.abandon('you were carried out on a stretcher.');
  if (trap.deployed) trap.recall();
  hud.showDead(false);
  deathShown = false;
  hud.log(`Medical bill: ${money(-fee)}. Try venting the pack next time.`, 'warn');
  Input.requestLock();
  paused = false;
}

// ---------------------------------------------------------------------------
// Interactions
// ---------------------------------------------------------------------------

const tmpDir = new THREE.Vector3();

function handleInteractions(dt) {
  const nearShop =
    !player.inVan &&
    Math.hypot(player.pos.x - world.shopSpot.x, player.pos.z - world.shopSpot.z) < 6.5;
  const nearVan = !player.inVan && van.distanceTo(player.pos) < VAN.enterRange;

  // Contextual prompt.
  let prompt = '';
  if (player.inVan) prompt = '<b>F</b> get out · <b>Q</b> siren';
  else if (nearShop) prompt = '<b>E</b> firehouse equipment';
  else if (nearVan) prompt = '<b>F</b> drive the Ecto-1';
  else if (trap.canPickup) prompt = '<b>H</b> pick the trap back up · <b>E</b> open it';
  else if (trap.state === 'ground') prompt = '<b>E</b> open the trap';
  hud.setPrompt(prompt);

  if (Input.pressed('KeyF')) {
    if (player.inVan) {
      player.inVan = false;
      van.exitPos(player.pos);
      world.resolveCircle(player.pos, 0.5);
      player.yaw = van.heading;
      player.pitch = 0;
      audio.blip(320, 0.1, 'square', 0.12);
    } else if (nearVan) {
      player.inVan = true;
      van.camYaw = 0;
      audio.blip(440, 0.1, 'square', 0.12);
    }
  }

  if (Input.pressed('KeyE')) {
    if (nearShop && !player.inVan) {
      openShop();
    } else if (
      !player.inVan &&
      trap.state === 'ground' &&
      Math.hypot(player.pos.x - trap.pos.x, player.pos.z - trap.pos.z) < 25
    ) {
      if (trap.open()) {
        audio.sweep(300, 1500, 0.4, 0.18);
        hud.log('Trap open. Do not look directly at it.', 'info');
      }
    }
  }

  if (Input.pressed('KeyG') && !player.inVan) {
    if (trap.state === 'held') {
      player.forward(tmpDir);
      trap.throwFrom(player.pos, tmpDir);
      audio.trapDrop();
    } else {
      hud.log('Trap already deployed. Press H near it to recall.', 'warn');
    }
  }

  if (Input.pressed('KeyH') && trap.canPickup) {
    trap.recall();
    audio.blip(520, 0.08, 'square', 0.12);
  }

  if (Input.pressed('KeyT')) {
    if (!dispatch.requestCall(player.pos, true) && dispatch.state === 'idle') {
      hud.log('Dispatch: stand by, nothing on the board.', 'info');
    }
  }

  if (Input.pressed('KeyQ') && player.inVan) {
    sirenOn = !sirenOn;
    van.sirenOn = sirenOn;
    audio.siren(sirenOn);
  }

  if (Input.pressed('KeyM')) {
    const m = audio.toggleMute();
    hud.log(m ? 'Audio muted.' : 'Audio on.', 'info');
  }

  // Hidden reset, mostly for testing.
  if (Input.down('ShiftLeft') && Input.down('ControlLeft') && Input.pressed('KeyR')) {
    wipeState();
    location.reload();
  }
}

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------

const clock = new THREE.Clock();

// Adaptive quality. Lighting is the expensive part of this scene, so a weak
// GPU sheds street lamps and resolution before it sheds frames.
const QUALITY = [
  { pixelRatio: 1.0, lamps: 1 },
  { pixelRatio: 1.35, lamps: 3 },
  { pixelRatio: 2.0, lamps: 5 },
];
let quality = 2;
let perfAccum = 0;
let perfFrames = 0;

function applyQuality() {
  const q = QUALITY[quality];
  renderer.setPixelRatio(Math.min(devicePixelRatio, q.pixelRatio));
  renderer.setSize(innerWidth, innerHeight);
  world.setLampBudget(q.lamps);
}
applyQuality();

function tunePerformance(raw) {
  perfAccum += raw;
  perfFrames++;
  if (perfAccum < 3) return;
  const avg = perfAccum / perfFrames;
  perfAccum = 0;
  perfFrames = 0;
  if (avg > 1 / 38 && quality > 0) {
    quality--;
    applyQuality();
  } else if (avg < 1 / 58 && quality < 2) {
    quality++;
    applyQuality();
  }
}

function frame() {
  requestAnimationFrame(frame);
  const raw = clock.getDelta();
  const dt = Math.min(0.05, raw);
  time += dt;
  tunePerformance(raw);

  const active = !paused && !shopOpen && !player.dead;

  if (active) {
    // Look.
    if (player.inVan) van.look(Input.mouse.dx, Input.mouse.dy);
    else player.look(Input.mouse.dx, Input.mouse.dy);

    handleInteractions(dt);

    player.update(dt, Input, !player.inVan);
    van.update(dt, Input, player.inVan);

    if (player.inVan) {
      player.pos.set(van.pos.x, 0, van.pos.z);
      van.applyCamera(camera, dt);
      audio.setEngine(true, clamp(Math.abs(van.speed) / VAN.topSpeed, 0, 1));
    } else {
      player.applyCamera(camera);
      audio.setEngine(false, 0);
    }
    camera.updateMatrixWorld();
    world.updateLampPool(player.pos.x, player.pos.z);

    // Combat.
    const damageThisFrame = pack.update(dt, player, Input, true, time);
    if (damageThisFrame > 0) dispatch.addDamage(damageThisFrame);
    audio.setStream(pack.firing, pack.target ? 1.4 : 0.9);
    if (pack.venting && !pack._ventedFlag) {
      pack._ventedFlag = true;
      audio.vent();
      hud.log('Pack overheated — venting.', 'warn');
    }
    if (!pack.venting) pack._ventedFlag = false;

    const wasHit = ghosts.update(dt, player, time);
    if (wasHit) audio.hurt();

    // Ghost weakening cues.
    for (const g of ghosts.list) {
      if (g.weakened && !g._weakNotified) {
        g._weakNotified = true;
        audio.weaken();
        hud.log(`${g.cfg.name} destabilised — trap it.`, 'good');
      }
    }

    const captured = trap.update(dt, ghosts, player, time);
    if (captured) {
      state.bagged++;
      ghosts.remove(captured);
      audio.capture();
      hud.toast(`<b>${captured.cfg.name} CONTAINED</b><span>Nice shooting.</span>`, 'good');
      saveState(state);
    }

    dispatch.update(dt, player, time);
  } else {
    audio.setStream(false);
    audio.setEngine(false, 0);
  }

  // Handled outside the active block so it fires no matter which frame the
  // killing blow landed on.
  if (player.dead && !deathShown) {
    deathShown = true;
    audio.setStream(false);
    audio.setEngine(false, 0);
    audio.siren(false);
    sirenOn = false;
    van.sirenOn = false;
    Input.exitLock();
    hud.showDead(
      true,
      `You went down with ${money(state.cash)} in the account. ` +
      `The city bills you ${Math.round(ECONOMY.hospitalFee * 100)}% for the clean-up.`
    );
  }

  ghosts.render(dt, camera);

  hud.update(dt, {
    state, player, pack, trap, dispatch, ghosts, world, van,
    pkeRange: tuning.pkeRange,
  });

  renderer.render(scene, camera);
  Input.endFrame();
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

hud.log('Welcome to Ectocity. Press <b>T</b> to radio dispatch for a call.', 'info');
hud.log('The Ecto-1 is parked outside the firehouse. <b>F</b> to drive.', 'info');
if (state.jobsDone > 0) {
  hud.log(`Shift resumed — ${state.jobsDone} jobs on the books, ${money(state.cash)} banked.`, 'info');
}
hud.showPause(true, 'Click to play');
document.getElementById('boot')?.remove();
frame();

// Save on the way out.
addEventListener('beforeunload', () => {
  state.jobsDone = dispatch.jobsDone;
  state.rep = dispatch.rep;
  saveState(state);
});

// Handy for tinkering from the console.
window.ECTO = { state, world, player, van, ghosts, dispatch, pack, trap, THREE, GHOST_TYPES, UPGRADES, PACK };
