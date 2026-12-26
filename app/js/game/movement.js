// Who can stand where. Shared by the player, monsters and path previews.

import { getCell, key } from './grid.js?v=0.20.16';

// Can a creature enter this tile at all? Frozen water can be walked on; swimmers (mover.swims,
// the Crocodile) and big waders (mover.wades: Troll, Ogre, Bear) go through deep water too.
export function canEnter(state, x, y, mover = null) {
  const cell = getCell(state.grid, x, y);
  if (cell === null) return false;
  const t = state.terrain[cell];
  if (!t.blocksMove) return true;
  if (mover?.opensDoors && t.opensTo) return true; // a closed door: it opens it on the way (monster-ai.js moveTo)
  if (mover?.phases) return true; // a Ghost drifts through rock and anything else (monsters.json movement 'phase')
  if ((mover?.swims || mover?.wades) && t.habitat === 'water') return true;
  return t.waterDepth !== undefined && !!state.env.get(key(x, y))?.frozen;
}

// Where you can walk: canEnter, plus deep water (not waterfalls or sinkholes) with an Amulet of
// Water Walking (Eric 2026-12-24: tap-to-walk has to know this too, not only a single step).
export function playerCanEnter(state, x, y) {
  return canEnter(state, x, y, state.player) || (!!state.player?.gear?.waterWalking && !!getCell(state.grid, x, y)?.startsWith('water-'))
    || !!state.terrain[getCell(state.grid, x, y)]?.opensTo // a closed door: walking into it opens it
    || !!state.secretDoors?.some((d) => d.found && !d.opened && d.x === x && d.y === y); // a found secret door: the same (a tap or click too)
}

// Water too deep to walk: only swimmers and waders go in.
export function isDeepWater(state, x, y) {
  const t = state.terrain[getCell(state.grid, x, y)];
  return !!t?.blocksMove && t.habitat === 'water' && !state.env.get(key(x, y))?.frozen;
}

// How deep the water is here (-1 on dry ground).
export function depthAt(state, x, y) {
  return state.terrain[getCell(state.grid, x, y)]?.waterDepth ?? -1;
}

// Tiles a sensible creature avoids when it has a choice.
export function isDangerous(state, x, y) {
  return !!state.env.get(key(x, y))?.burning;
}
