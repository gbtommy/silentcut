// Central tuning table. Everything a designer would want to fiddle with lives here.

export const WORLD = {
  gridN: 8, // blocks per axis
  block: 64, // block footprint (metres)
  road: 16, // road width (metres)
  get cell() {
    return this.block + this.road;
  },
  get size() {
    return this.gridN * this.cell;
  },
  hqBlock: { i: 3, j: 3 },
};

// Block (i,j) centre in world space.
export function blockCentre(i, j) {
  const half = WORLD.size / 2;
  return {
    x: (i + 0.5) * WORLD.cell - half,
    z: (j + 0.5) * WORLD.cell - half,
  };
}

// Nearest block indices for a world position.
export function blockAt(x, z) {
  const half = WORLD.size / 2;
  return {
    i: Math.floor((x + half) / WORLD.cell),
    j: Math.floor((z + half) / WORLD.cell),
  };
}

export const PLAYER = {
  eye: 1.7,
  radius: 0.45,
  walk: 6.2,
  sprint: 10.4,
  accel: 60,
  friction: 12,
  airControl: 0.25,
  jump: 7.4,
  gravity: 22,
  maxHealth: 100,
  healRate: 1.6, // hp/sec out of combat
  healDelay: 6, // sec after damage before regen
  lookSens: 0.0022,
};

export const VAN = {
  accel: 26,
  brake: 34,
  reverse: 12,
  topSpeed: 30,
  drag: 0.7,
  steer: 1.9, // rad/sec at full lock
  steerFalloff: 0.55, // less steering at speed
  grip: 6.5,
  radius: 1.9,
  camBack: 7.4,
  camUp: 3.1,
  enterRange: 4.5,
};

export const PACK = {
  range: 34,
  beamRadius: 1.5, // forgiveness radius on the capture ray
  dps: 34,
  heatPerSec: 26,
  coolPerSec: 34,
  ventCool: 52, // cooling rate while forced-vented
  overheatAt: 100,
  ventUntil: 22, // must cool to this before firing again
  wrangleDist: 9, // distance the ghost is held in front of you
  wranglePull: 7.2, // how hard the beam drags it
  damageToProperty: 34, // $ per second of stream on architecture
};

export const TRAP = {
  throwSpeed: 11,
  openTime: 4.2, // how long the trap stays open per pop
  captureRadius: 7.5,
  captureCone: 0.62, // cos of half-angle above the trap
  captureTime: 1.35, // sec of sustained pull to bag a ghost
  cooldown: 2.5,
  pickupRange: 2.6,
};

export const GHOST_TYPES = {
  vapor: {
    name: 'Class II Vapor',
    hp: 90,
    speed: 5.2,
    aggro: 16,
    damage: 9,
    payout: 900,
    color: 0x7ef2c9,
    scale: 1.0,
    rarity: 0.42,
  },
  slob: {
    name: 'Class V Slob',
    hp: 190,
    speed: 4.1,
    aggro: 19,
    damage: 17,
    payout: 2100,
    color: 0xb6f24a,
    scale: 1.5,
    rarity: 0.24,
  },
  wisp: {
    name: 'Class I Wisp',
    hp: 55,
    speed: 8.4,
    aggro: 13,
    damage: 5,
    payout: 700,
    color: 0x9ad8ff,
    scale: 0.75,
    rarity: 0.22,
  },
  revenant: {
    name: 'Class VI Revenant',
    hp: 320,
    speed: 6.0,
    aggro: 26,
    damage: 26,
    payout: 4800,
    color: 0xff6b8a,
    scale: 1.35,
    rarity: 0.09,
  },
  poltergeist: {
    name: 'Class IV Poltergeist',
    hp: 240,
    speed: 7.1,
    aggro: 30,
    damage: 21,
    payout: 3600,
    color: 0xc79bff,
    scale: 1.15,
    rarity: 0.03,
  },
};

export const GHOST = {
  weakenedAt: 0.0, // hp fraction at which it can be trapped
  weakSpeed: 2.0,
  fleeSpeed: 1.35, // multiplier while being streamed
  hoverBase: 2.6,
  hoverAmp: 0.9,
  lungeCooldown: 3.4,
  lungeSpeed: 15,
  contactRange: 2.3,
  escapeAfter: 150, // sec before an ignored ghost drifts off (job fails)
};

// Upgrade tree. Each entry: cost per level, and the effect applied in shop.js.
export const UPGRADES = {
  stream: {
    name: 'Cyclotron Output',
    blurb: 'Raw proton throughput. Melts entity cohesion faster.',
    max: 5,
    cost: (l) => 1200 * Math.pow(1.85, l),
    effect: (l) => `+${l * 22}% stream damage`,
  },
  cooling: {
    name: 'Thermal Superconductor',
    blurb: 'Pack runs cooler. Longer trigger pulls before a forced vent.',
    max: 5,
    cost: (l) => 950 * Math.pow(1.8, l),
    effect: (l) => `-${l * 12}% heat, +${l * 15}% venting`,
  },
  trap: {
    name: 'Muon Trap Array',
    blurb: 'Wider capture cone and a faster bag.',
    max: 4,
    cost: (l) => 1500 * Math.pow(1.9, l),
    effect: (l) => `+${l * 18}% capture radius, -${l * 12}% bag time`,
  },
  wrangle: {
    name: 'Servo Grip Harness',
    blurb: 'Drag heavier entities without losing the stream.',
    max: 4,
    cost: (l) => 1100 * Math.pow(1.85, l),
    effect: (l) => `+${l * 25}% wrangle force`,
  },
  boots: {
    name: 'Kinetic Boot Liners',
    blurb: 'Move faster on foot. Ankles complain.',
    max: 3,
    cost: (l) => 800 * Math.pow(1.9, l),
    effect: (l) => `+${l * 12}% move speed`,
  },
  turbo: {
    name: 'Ecto-1 Turbocharger',
    blurb: 'The van was built in 1959. This helps.',
    max: 3,
    cost: (l) => 1400 * Math.pow(1.95, l),
    effect: (l) => `+${l * 15}% top speed`,
  },
  armor: {
    name: 'Nomex Underlayer',
    blurb: 'Slime-resistant. Mostly.',
    max: 4,
    cost: (l) => 1000 * Math.pow(1.85, l),
    effect: (l) => `-${l * 15}% damage taken`,
  },
  pke: {
    name: 'P.K.E. Meter Mk III',
    blurb: 'Longer detection range on the minimap.',
    max: 3,
    cost: (l) => 700 * Math.pow(1.8, l),
    effect: (l) => `+${l * 40}m ghost detection`,
  },
};

export const ECONOMY = {
  startCash: 500,
  hospitalFee: 0.15, // fraction of cash lost on wipeout
  damageCap: 0.6, // property damage can never eat more than this of a payout
  repPerJob: 12,
  callCooldown: 8, // sec before a new call can come in
  autoCallEvery: 26, // sec of idling before dispatch nags you
};

export const STREET_NAMES = [
  'Marrow', 'Vestry', 'Kearny', 'Halloway', 'Dunwich', 'Kittredge', 'Ossining',
  'Bleaker', 'Ferncliff', 'Wraithmoor', 'Canal', 'Sedgwick', 'Ashbury',
  'Blackfriar', 'Pellow', 'Grimsby',
];

export const VENUE_NAMES = [
  'Public Library', 'Grand Hotel', 'Deli', 'Subway Vent', 'Parking Structure',
  'Opera House', 'Laundromat', 'Steakhouse', 'Museum Annex', 'Tenement',
  'Ice Rink', 'Radio Station', 'Bank Lobby', 'Theatre', 'Fish Market',
  'Bowling Alley',
];
