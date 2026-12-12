// Builds one floor: cave layout, player start, stairs, monster placement.
// Deterministic: everything comes from the floor's seeded RNG stream.

import Cellular from '../../vendor/rot/map/cellular.js';
import RotRNG from '../../vendor/rot/rng.js';
import { createGrid, setCell, getCell, floodDistances, key, DIRS_8 } from './grid.js';
import { placeFeatures } from './floor-features.js';
import { placeLoot } from './loot.js';

const MAX_ATTEMPTS = 20;

function buildCave(width, height, gen) {
  const cave = new Cellular(width, height, { born: gen.born, survive: gen.survive });
  cave.randomize(gen.wallChance);
  for (let i = 0; i < gen.iterations; i++) cave.create();

  const grid = createGrid(width, height, 'wall');
  cave.connect((x, y, value) => {
    const edge = x === 0 || y === 0 || x === width - 1 || y === height - 1;
    setCell(grid, x, y, value === 0 && !edge ? 'floor' : 'wall');
  }, 0);
  return grid;
}

function floorCells(grid) {
  const cells = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      if (getCell(grid, x, y) === 'floor') cells.push([x, y]);
    }
  }
  return cells;
}

function placeMonsters(data, rng, open, start, distances) {
  const { config, monsters, roster } = data;
  const count = rng.range(config.floors.monstersPerFloor);
  const minDist = config.floors.minMonsterSpawnDistance;
  const candidates = open.filter(([x, y]) => (distances.get(key(x, y)) ?? 0) >= minDist);
  const placed = [];
  const used = new Set();

  for (let i = 0; i < count && candidates.length; i++) {
    const index = rng.int(0, candidates.length - 1);
    const [x, y] = candidates.splice(index, 1)[0];
    if (used.has(key(x, y))) continue;
    used.add(key(x, y));
    const chosen = rng.weighted(roster).id;
    const def = monsters.find((m) => m.id === chosen);
    placed.push({
      id: `m${i}`,
      type: def.id,
      x, y,
      hp: def.hp,
      maxHp: def.hp,
      aware: false,
      lastKnown: null,
      carries: def.carries ?? null,
    });
  }
  return placed;
}

// Clusters of glowing fungus on open floor (natural light sources).
function placeFungus(grid, rng, open, patches) {
  if (!patches) return;
  const count = rng.range(patches.perFloor);
  for (let i = 0; i < count; i++) {
    let [x, y] = rng.pick(open);
    const size = rng.range(patches.tilesPerPatch);
    for (let t = 0; t < size; t++) {
      if (getCell(grid, x, y) === 'floor') setCell(grid, x, y, 'glowing-fungus');
      const [dx, dy] = rng.pick(DIRS_8);
      if (getCell(grid, x + dx, y + dy) === 'floor') { x += dx; y += dy; }
    }
  }
}

// data: { config, dungeon, monsters, roster }
export function generateFloor(data, rng) {
  const { width, height } = data.config.floors;
  const gen = data.dungeon.generator;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    RotRNG.setSeed(rng.int(1, 2147483646));
    const grid = buildCave(width, height, gen);
    const open = floorCells(grid);
    if (open.length < gen.minFloorTiles) continue;

    const start = rng.pick(open);
    const passable = (x, y) => getCell(grid, x, y) !== 'wall' && getCell(grid, x, y) !== null;
    const distances = floodDistances(grid, start[0], start[1], passable);

    // Stairs go on the reachable tile farthest from the start.
    let stairs = start;
    let best = -1;
    for (const [x, y] of open) {
      const d = distances.get(key(x, y)) ?? -1;
      if (d > best) { best = d; stairs = [x, y]; }
    }
    setCell(grid, stairs[0], stairs[1], 'stairs-down');
    placeFungus(grid, rng, open.filter(([x, y]) => getCell(grid, x, y) === 'floor'), data.dungeon.fungusPatches);
    placeFeatures(grid, rng, data.dungeon.features, start, stairs, data.terrain);

    // Monsters go on walkable tiles, measured by walking distance after features are placed.
    const walkable = (x, y) => { const c = getCell(grid, x, y); return c !== null && !data.terrain[c].blocksMove; };
    const reach = floodDistances(grid, start[0], start[1], walkable);
    const spawnable = [...reach.keys()].map((k) => k.split(',').map(Number))
      .filter(([x, y]) => !(x === stairs[0] && y === stairs[1]) && getCell(grid, x, y) !== 'oil');
    const monsters = placeMonsters(data, rng, spawnable, start, reach);
    const reserved = new Set([key(start[0], start[1]), key(stairs[0], stairs[1])]);
    const loot = placeLoot(data, rng, spawnable, data.floorNumber ?? 1, reserved);
    return { grid, start, stairs, monsters, loot };
  }
  throw new Error('Floor generation failed: cave too small after max attempts');
}
