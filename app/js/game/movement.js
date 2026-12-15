// Who can stand where. Shared by the player, monsters and path previews.

import { getCell, key } from './grid.js?v=0.18.10';

// Can a creature enter this tile at all? Frozen water can be walked on; swimmers (mover.swims,
// the Crocodile) go through deep water too.
export function canEnter(state, x, y, mover = null) {
  const cell = getCell(state.grid, x, y);
  if (cell === null) return false;
  const t = state.terrain[cell];
  if (!t.blocksMove) return true;
  if (mover?.swims && t.habitat === 'water') return true;
  return t.waterDepth !== undefined && !!state.env.get(key(x, y))?.frozen;
}

// How deep the water is here (-1 on dry ground).
export function depthAt(state, x, y) {
  return state.terrain[getCell(state.grid, x, y)]?.waterDepth ?? -1;
}

// Tiles a sensible creature avoids when it has a choice.
export function isDangerous(state, x, y) {
  return !!state.env.get(key(x, y))?.burning;
}
