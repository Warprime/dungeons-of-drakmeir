// Who can stand where. Shared by the player, monsters and path previews.

import { getCell, key } from './grid.js?v=0.14.1';

// Can a creature enter this tile at all? Frozen water can be walked on.
export function canEnter(state, x, y) {
  const cell = getCell(state.grid, x, y);
  if (cell === null) return false;
  const t = state.terrain[cell];
  if (!t.blocksMove) return true;
  return t.waterDepth !== undefined && !!state.env.get(key(x, y))?.frozen;
}

// Tiles a sensible creature avoids when it has a choice.
export function isDangerous(state, x, y) {
  return !!state.env.get(key(x, y))?.burning;
}
