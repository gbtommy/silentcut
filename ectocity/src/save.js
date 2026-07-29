import { ECONOMY } from './config.js';
import { newLevels } from './shop.js';

const KEY = 'ectocity.save.v1';

export function defaultState() {
  return {
    cash: ECONOMY.startCash,
    rep: 0,
    jobsDone: 0,
    bagged: 0,
    levels: newLevels(),
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    const base = defaultState();
    return {
      ...base,
      ...parsed,
      levels: { ...base.levels, ...(parsed.levels || {}) },
    };
  } catch {
    return defaultState();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* private browsing, quota, whatever — the game still runs */
  }
}

export function wipeState() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
