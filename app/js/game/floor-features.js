// Places environmental features on a generated cave: water pools (graded by depth),
// oil slicks, web patches, goblin barricades and broken wood. Settings: dungeon.features.

import { hypot } from '../core/exact-math.js?v=0.19.93';
import { getCell, setCell, key, DIRS_8, floodDistances } from './grid.js?v=0.19.93';
import { placeProps } from './floor-props.js?v=0.19.93';

const isFloor = (grid, x, y) => getCell(grid, x, y) === 'floor';

function openFloor(grid) {
  const cells = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) if (isFloor(grid, x, y)) cells.push([x, y]);
  }
  return cells;
}

// Random-walk blob of up to `size` floor tiles.
function blob(grid, rng, start, size) {
  const tiles = [];
  const seen = new Set();
  let [x, y] = start;
  for (let guard = 0; tiles.length < size && guard < size * 8; guard++) {
    const k = key(x, y);
    if (isFloor(grid, x, y) && !seen.has(k)) { seen.add(k); tiles.push([x, y]); }
    const [dx, dy] = rng.pick(DIRS_8);
    if (getCell(grid, x + dx, y + dy) !== 'wall') { x += dx; y += dy; }
  }
  return tiles;
}

function placePools(grid, rng, settings, reserved) {
  if (!settings) return; // dry runs have no pools
  const rings = settings.depthRings;
  const count = rng.range(settings.perFloor);
  for (let i = 0; i < count; i++) {
    const [cx, cy] = rng.pick(openFloor(grid));
    const radius = rng.range(settings.radius);
    const used = rings.slice(rings.length - (radius + 1)); // small pools are shallow
    for (let y = cy - radius; y <= cy + radius; y++) {
      for (let x = cx - radius; x <= cx + radius; x++) {
        if (!isFloor(grid, x, y) || reserved.has(key(x, y))) continue;
        const ring = Math.round(hypot(x - cx, y - cy));
        if (ring <= radius) setCell(grid, x, y, used[Math.min(ring, used.length - 1)]);
      }
    }
  }
}

function placeBlobs(grid, rng, settings, terrainId, reserved) {
  if (!settings) return;
  const count = rng.range(settings.perFloor);
  for (let i = 0; i < count; i++) {
    for (const [x, y] of blob(grid, rng, rng.pick(openFloor(grid)), rng.range(settings.tiles))) {
      if (!reserved.has(key(x, y))) setCell(grid, x, y, terrainId);
    }
  }
}

// Barricades span narrow passages (wall on both ends), and never cut the stairs off.
function placeBarricades(grid, rng, settings, start, stairs, terrain) {
  if (!settings) return;
  const want = rng.range(settings.perFloor);
  const passable = (x, y) => {
    const cell = getCell(grid, x, y);
    return cell !== null && !terrain[cell].blocksMove;
  };
  let placed = 0;
  for (let attempt = 0; placed < want && attempt < 200; attempt++) {
    const [x, y] = rng.pick(openFloor(grid));
    const horizontal = rng.chance(0.5);
    const [dx, dy] = horizontal ? [1, 0] : [0, 1];
    // Walk back to the wall, then measure the span to the opposite wall.
    let sx = x;
    let sy = y;
    while (isFloor(grid, sx - dx, sy - dy)) { sx -= dx; sy -= dy; }
    const span = [];
    let px = sx;
    let py = sy;
    while (isFloor(grid, px, py) && span.length <= settings.maxLength) { span.push([px, py]); px += dx; py += dy; }
    if (span.length > settings.maxLength || getCell(grid, px, py) !== 'wall') continue;
    if (span.some(([bx, by]) => (bx === start[0] && by === start[1]) || (bx === stairs[0] && by === stairs[1]))) continue;

    span.forEach(([bx, by]) => setCell(grid, bx, by, 'barricade'));
    const reach = floodDistances(grid, start[0], start[1], passable);
    if (!reach.has(key(stairs[0], stairs[1]))) {
      span.forEach(([bx, by]) => setCell(grid, bx, by, 'floor')); // would block the way down
      continue;
    }
    placed += 1;
  }
}

// Floors after the first: is there flat rock just north of (x, y) to set the stairs up into (inside the map edge)?
export function rockBehind(grid, x, y) {
  return y - 1 >= 1 && [-1, 0, 1].every((dx) => getCell(grid, x + dx, y - 1) === 'wall');
}

// The stairs you came down, set into the rock beside the start (settings: dungeon.arrival { terrain }):
// north first, then west, east, south; a square inside the map edge first (a mine's shaft head can
// only have the edge behind it). Blocks the way like the rock it replaces, so it cuts nothing off.
export function placeArrival(grid, settings, start) {
  if (!settings?.terrain) return null;
  const inside = ([x, y]) => x > 0 && y > 0 && x < grid.width - 1 && y < grid.height - 1;
  const rock = [[0, -1], [-1, 0], [1, 0], [0, 1]].map(([dx, dy]) => [start[0] + dx, start[1] + dy])
    .filter(([x, y]) => getCell(grid, x, y) === 'wall');
  const spot = rock.find(inside) ?? rock[0];
  if (!spot) return null;
  setCell(grid, spot[0], spot[1], settings.terrain);
  return spot;
}

// A light (a brazier) on one square beside the way down, where it cuts nothing off. settings: { terrain, searchSteps }.
export function placeStairsLight(grid, rng, settings, start, stairs, terrain) {
  if (!settings?.terrain || !terrain[settings.terrain]) return null;
  const ground = new Set(['floor', 'wet-floor', 'glowing-fungus', 'scorched-floor']);
  const tiles = DIRS_8.map(([dx, dy]) => [stairs[0] + dx, stairs[1] + dy])
    .filter(([x, y]) => ground.has(getCell(grid, x, y)) && !(x === start[0] && y === start[1]));
  // Every square beside it in a random order, until one cuts nothing off.
  while (tiles.length) {
    const tile = tiles.splice(rng.int(0, tiles.length - 1), 1);
    const used = placeProps({ terrain }, rng, grid, { count: [1, 1], types: [{ id: settings.terrain, weight: 1 }] }, tile, start);
    if (used.length) return used[0];
  }
  // No room beside them (the stairs at the end of a narrow passage; Eric): the nearest square by walking
  // that cuts nothing off, within searchSteps, squares against the rock first (out of the way).
  const walk = (x, y) => { const c = getCell(grid, x, y); return c !== null && !terrain[c]?.blocksMove; };
  const steps = floodDistances(grid, stairs[0], stairs[1], walk);
  const againstRock = (x, y) => DIRS_8.some(([dx, dy]) => getCell(grid, x + dx, y + dy) === 'wall');
  const near = [];
  for (const [k, d] of steps) {
    if (d < 2 || d > (settings.searchSteps ?? 0)) continue;
    const [x, y] = k.split(',').map(Number);
    if (!ground.has(getCell(grid, x, y)) || (x === start[0] && y === start[1])) continue;
    near.push({ x, y, order: d * 2 + (againstRock(x, y) ? 0 : 1), tie: rng.next() });
  }
  near.sort((a, b) => a.order - b.order || a.tie - b.tie);
  for (const { x, y } of near) {
    const used = placeProps({ terrain }, rng, grid, { count: [1, 1], types: [{ id: settings.terrain, weight: 1 }] }, [[x, y]], start);
    if (used.length) return used[0];
  }
  // Still none: a niche cut into the rock beside them, where
  // the brazier only touches open ground next to the stairs, so it opens no view into anywhere else.
  const open = (x, y) => { const c = getCell(grid, x, y); return c !== null && c !== 'wall' && !terrain[c]?.blocksSight; };
  const niches = DIRS_8.map(([dx, dy]) => [stairs[0] + dx, stairs[1] + dy]).filter(([x, y]) =>
    x > 0 && y > 0 && x < grid.width - 1 && y < grid.height - 1 && getCell(grid, x, y) === 'wall'
    && DIRS_8.every(([ex, ey]) => !open(x + ex, y + ey) || Math.max(Math.abs(x + ex - stairs[0]), Math.abs(y + ey - stairs[1])) <= 1));
  if (!niches.length) return null;
  const [nx, ny] = niches[rng.int(0, niches.length - 1)];
  setCell(grid, nx, ny, settings.terrain);
  return [nx, ny];
}

// The way to the exit never depends on a diagonal squeeze (Eric 2026-12-18: stairs beyond a diagonal gap
// were very hard to find). Diagonal gaps elsewhere stay. Run once everything that blocks the way is placed:
// while the goal can't be reached by straight steps, walk the shortest way there (diagonals allowed) and
// open each squeeze on it, picking one of the two squares beside it: rock first (not the map's edge or
// the boss lair's walls), then a blocking prop (the stairs brazier last), then deep water (made wadeable).
// keep(x, y): squares never to open. No dice: the same floor always gets the same fix.
export function openWayToExit(grid, terrain, start, goal, keep) {
  const walk = (x, y) => { const c = getCell(grid, x, y); return c !== null && !terrain[c]?.blocksMove; };
  const straight = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const reaches = () => {
    const seen = new Set([key(start[0], start[1])]);
    const queue = [start];
    while (queue.length) {
      const [x, y] = queue.shift();
      if (x === goal[0] && y === goal[1]) return true;
      for (const [dx, dy] of straight) {
        const nx = x + dx; const ny = y + dy;
        if (!seen.has(key(nx, ny)) && walk(nx, ny)) { seen.add(key(nx, ny)); queue.push([nx, ny]); }
      }
    }
    return false;
  };
  const edge = (x, y) => x <= 0 || y <= 0 || x >= grid.width - 1 || y >= grid.height - 1;
  const rank = (x, y) => {
    const c = getCell(grid, x, y);
    if (c === null || edge(x, y) || keep(x, y)) return null;
    if (c === 'wall' || c === 'pillar') return 0;
    if (c === 'water-deep') return 3;
    if (!terrain[c]?.blocksMove || c === 'stairs-up' || c === 'lair-seal' || c === 'waterfall' || c === 'sinkhole') return null;
    return c === 'brazier' ? 2 : 1;
  };
  const opened = (x, y) => (getCell(grid, x, y) === 'water-deep' ? 'water-chest' : 'floor');
  for (let round = 0; round < 40 && !reaches(); round++) {
    // The shortest way with diagonal steps (BFS, fixed direction order).
    const from = new Map([[key(start[0], start[1]), null]]);
    const queue = [start];
    while (queue.length && !from.has(key(goal[0], goal[1]))) {
      const [x, y] = queue.shift();
      for (const [dx, dy] of DIRS_8) {
        const nx = x + dx; const ny = y + dy;
        if (!from.has(key(nx, ny)) && walk(nx, ny)) { from.set(key(nx, ny), [x, y]); queue.push([nx, ny]); }
      }
    }
    if (!from.has(key(goal[0], goal[1]))) return; // not reachable at all: other safeties deal with that
    let changed = false;
    for (let at = goal, prev = from.get(key(goal[0], goal[1])); prev; at = prev, prev = from.get(key(prev[0], prev[1]))) {
      const dx = at[0] - prev[0]; const dy = at[1] - prev[1];
      if (!dx || !dy) continue;
      const a = [prev[0] + dx, prev[1]]; const b = [prev[0], prev[1] + dy];
      if (walk(a[0], a[1]) || walk(b[0], b[1])) continue; // a straight way round already
      const ra = rank(a[0], a[1]); const rb = rank(b[0], b[1]);
      const pick = ra === null ? (rb === null ? null : b) : rb === null || ra <= rb ? a : b;
      if (!pick) continue;
      setCell(grid, pick[0], pick[1], opened(pick[0], pick[1]));
      changed = true;
    }
    if (!changed) return;
  }
}

export function placeFeatures(grid, rng, features, start, stairs, terrain) {
  if (!features) return;
  const reserved = new Set([key(start[0], start[1]), key(stairs[0], stairs[1])]);
  // Keep the way in clear: no pools, oil or webs within 2 tiles of the start (the entrance on floor 1).
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) reserved.add(key(start[0] + dx, start[1] + dy));
  placePools(grid, rng, features.waterPools, reserved);
  placeBlobs(grid, rng, features.oilSlicks, 'oil', reserved);
  placeBlobs(grid, rng, features.webPatches, 'web', reserved);
  placeBarricades(grid, rng, features.barricades, start, stairs, terrain);
  // Broken wood (wreckage): small piles to walk over, then big heaps that never cut anything off.
  // Its own stream, so the rest of the floor builds as before.
  if (features.wreckage) {
    const wr = rng.fork('wreckage');
    for (const size of ['small', 'big']) {
      const tiles = openFloor(grid).filter(([x, y]) => !reserved.has(key(x, y)));
      placeProps({ terrain }, wr, grid, features.wreckage[size], tiles, start);
    }
  }

  // Safety: if deep water cut off the stairs, make it wadeable.
  const passable = (x, y) => {
    const cell = getCell(grid, x, y);
    return cell !== null && !terrain[cell].blocksMove;
  };
  if (!floodDistances(grid, start[0], start[1], passable).has(key(stairs[0], stairs[1]))) {
    grid.cells = grid.cells.map((c) => (c === 'water-deep' ? 'water-chest' : c));
  }
}
