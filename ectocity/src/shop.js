import { UPGRADES } from './config.js';

export function newLevels() {
  const l = {};
  for (const k of Object.keys(UPGRADES)) l[k] = 0;
  return l;
}

export function upgradeCost(key, level) {
  const u = UPGRADES[key];
  if (level >= u.max) return Infinity;
  return Math.round(u.cost(level) / 10) * 10;
}

// Pushes the current upgrade levels into every system that cares.
export function applyUpgrades(levels, { pack, trap, player, van }) {
  const L = levels;

  pack.damageMul = 1 + L.stream * 0.22;
  pack.heatMul = 1 - L.cooling * 0.12;
  pack.coolMul = 1 + L.cooling * 0.15;
  pack.wrangleMul = 1 + L.wrangle * 0.25;

  trap.radiusMul = 1 + L.trap * 0.18;
  trap.timeMul = 1 - L.trap * 0.12;

  player.speedMul = 1 + L.boots * 0.12;
  player.armor = Math.min(0.6, L.armor * 0.15);

  van.topSpeedMul = 1 + L.turbo * 0.15;

  return {
    pkeRange: 90 + L.pke * 40,
  };
}

export function buyUpgrade(state, key) {
  const u = UPGRADES[key];
  const lvl = state.levels[key];
  if (lvl >= u.max) return { ok: false, reason: 'Already maxed.' };
  const cost = upgradeCost(key, lvl);
  if (state.cash < cost) return { ok: false, reason: 'Not enough cash.' };
  state.cash -= cost;
  state.levels[key] = lvl + 1;
  return { ok: true, cost, level: lvl + 1, name: u.name };
}
