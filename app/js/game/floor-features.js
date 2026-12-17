// Places environmental features on a generated cave: water pools (graded by depth),
// oil slicks, web patches, goblin barricades and broken wood. Settings: dungeon.features.

import { getCell, setCell, key, DIRS_8, floodDistances } from './grid.js?v=0.19.25';
import { placeProps } from './floor-props.js?v=0.19.25';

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
        const ring = Math.round(Math.hypot(x - cx, y - cy));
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
