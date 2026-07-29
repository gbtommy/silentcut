// Small shared helpers. No three.js dependency so this stays cheap to import.

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const TAU = Math.PI * 2;

// Deterministic PRNG so a given seed always builds the same city.
export function makeRng(seed = 1337) {
  let s = seed >>> 0;
  return function rng() {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

export function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

export function randRange(rng, lo, hi) {
  return lo + rng() * (hi - lo);
}

// Weighted pick over an object of { key: { rarity } }.
export function pickWeighted(rng, table) {
  const keys = Object.keys(table);
  let total = 0;
  for (const k of keys) total += table[k].rarity;
  let r = rng() * total;
  for (const k of keys) {
    r -= table[k].rarity;
    if (r <= 0) return k;
  }
  return keys[keys.length - 1];
}

export function money(n) {
  const v = Math.round(n);
  return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US');
}

// Shortest signed angle from a to b.
export function angleDelta(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}
