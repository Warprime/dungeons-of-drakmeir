// Phase 1 monster behavior: idle until the player is detected, then chase and attack.
// Detection radius = player Glow × 2 + armor Noise (docs/balance.md §1). Monsters need line of sight.

import { chebyshev, getCell, key } from './grid.js';
import { findPath } from './pathing.js';

function isPassable(state, x, y) {
  const cell = getCell(state.grid, x, y);
  return cell !== null && !state.terrain[cell].blocksMove;
}

function occupied(state, x, y, self) {
  if (state.player.x === x && state.player.y === y) return true;
  return state.monsters.some((m) => m !== self && m.hp > 0 && m.x === x && m.y === y);
}

function stepToward(state, monster, tx, ty) {
  const path = findPath(monster.x, monster.y, tx, ty, (x, y) =>
    isPassable(state, x, y) && (!occupied(state, x, y, monster) || (x === tx && y === ty)));
  if (!path.length) return;
  const [nx, ny] = path[0];
  if (!occupied(state, nx, ny, monster)) {
    monster.x = nx;
    monster.y = ny;
  }
}

// Returns a list of events: { type: 'notice' | 'attack', monster }
export function runMonsterTurn(state, monster, vision) {
  const events = [];
  const { player } = state;
  const sees = vision.canSee(monster.x, monster.y, player.x, player.y, player.detection);

  if (sees) {
    if (!monster.aware) events.push({ type: 'notice', monster });
    monster.aware = true;
    monster.lastKnown = [player.x, player.y];
  }
  if (!monster.aware) return events;

  if (chebyshev(monster.x, monster.y, player.x, player.y) === 1) {
    events.push({ type: 'attack', monster });
    return events;
  }

  const [tx, ty] = monster.lastKnown;
  if (monster.x === tx && monster.y === ty) {
    monster.aware = false; // lost the trail
    monster.lastKnown = null;
    return events;
  }
  stepToward(state, monster, tx, ty);
  return events;
}

export function monsterAt(state, x, y) {
  return state.monsters.find((m) => m.hp > 0 && m.x === x && m.y === y) ?? null;
}

export { isPassable, key };
