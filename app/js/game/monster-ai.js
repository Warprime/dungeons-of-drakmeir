// Phase 1 monster behavior: idle until the player is detected, then chase and attack.
// Detection radius = player Glow × 2 + armor Noise (docs/balance.md §1). Monsters need line of sight.

import { chebyshev, key } from './grid.js';
import { findPath } from './pathing.js';
import { canEnter, isDangerous } from './movement.js';

const isPassable = canEnter;

function occupied(state, x, y, self) {
  if (state.player.x === x && state.player.y === y) return true;
  return state.monsters.some((m) => m !== self && m.hp > 0 && m.x === x && m.y === y);
}

function stepToward(state, monster, tx, ty) {
  const isGoal = (x, y) => x === tx && y === ty;
  const open = (x, y) => canEnter(state, x, y) && (!occupied(state, x, y, monster) || isGoal(x, y));
  // Prefer a route around fire; walk through it only if there is no other way.
  let path = findPath(monster.x, monster.y, tx, ty, (x, y) => open(x, y) && !isDangerous(state, x, y));
  if (!path.length) path = findPath(monster.x, monster.y, tx, ty, open);
  if (!path.length) return;
  const [nx, ny] = path[0];
  if (!occupied(state, nx, ny, monster)) {
    monster.x = nx;
    monster.y = ny;
    monster.held = state.terrain[state.grid.cells[ny * state.grid.width + nx]].holdsTurns ?? 0;
  }
}

// Returns a list of events: { type: 'notice' | 'attack', monster }
export function runMonsterTurn(state, monster, vision) {
  const events = [];
  if (monster.held > 0) { monster.held -= 1; return events; }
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
