// Creature footprint helpers. Most creatures fill one tile; bosses can be size 2 (2×2).
// Every "is there a monster here?" check goes through these so big creatures work everywhere.

import { key } from './grid.js?v=0.7.1';

export const sizeOf = (m) => m.size ?? 1;

export function occupies(m, x, y) {
  const s = sizeOf(m);
  return x >= m.x && x < m.x + s && y >= m.y && y < m.y + s;
}

export function tilesOf(m) {
  const s = sizeOf(m);
  const tiles = [];
  for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) tiles.push([m.x + dx, m.y + dy]);
  return tiles;
}

export function monsterAt(state, x, y) {
  return state.monsters.find((m) => m.hp > 0 && occupies(m, x, y)) ?? null;
}

// Chebyshev distance from the nearest tile of the creature to (x, y).
export function distanceTo(m, x, y) {
  const s = sizeOf(m);
  const dx = x < m.x ? m.x - x : x >= m.x + s ? x - (m.x + s - 1) : 0;
  const dy = y < m.y ? m.y - y : y >= m.y + s ? y - (m.y + s - 1) : 0;
  return Math.max(dx, dy);
}

export function isVisible(state, m) {
  return tilesOf(m).some(([x, y]) => state.visible?.has(key(x, y)));
}
