// Floor generation for gas: natural gas vents, and the Gas Chamber set piece (a cave pocket
// goblins sealed off, with treasure inside, a vent in the middle and a hidden drain grate).
// Settings: dungeon.features.gasVents and dungeon.gasChamber. Deterministic (floor RNG).

import { getCell, setCell, key, chebyshev, floodDistances } from './grid.js?v=0.20.19';
import { lootTable, pickLoot } from './loot.js?v=0.20.19';
import { goldLook } from './treasure.js?v=0.20.19';

const SIDES = [[0, -1], [0, 1], [-1, 0], [1, 0]];

// Carves the chamber if a spot works; returns null (grid untouched) otherwise.
// walkable(grid, x, y) tells whether a tile can be walked on.
export function buildChamber(data, rng, grid, start, stairs, walkable) {
  const s = data.dungeon.gasChamber;
  if (!s || data.floorNumber < s.minFloor || data.floorNumber >= data.totalFloors || !rng.chance(s.chance)) return null;
  const [w, h] = s.interior;

  for (let attempt = 0; attempt < 40; attempt++) {
    const x0 = rng.int(2, grid.width - w - 3);
    const y0 = rng.int(2, grid.height - h - 3);
    const room = { x0, y0, x1: x0 + w - 1, y1: y0 + h - 1 };
    const ring = { x0: x0 - 1, y0: y0 - 1, x1: room.x1 + 1, y1: room.y1 + 1 };
    const inside = (r, x, y) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
    if (inside(ring, stairs[0], stairs[1]) || chebyshev(start[0], start[1], (x0 + room.x1) >> 1, (y0 + room.y1) >> 1) < s.minDistanceFromStart) continue;
    if (inside({ x0: ring.x0 - 1, y0: ring.y0 - 1, x1: ring.x1 + 1, y1: ring.y1 + 1 }, start[0], start[1])) continue;

    const backup = grid.cells.slice();
    // Counting water and barricades as open here: deep water is made fordable later
    // (floor-water.js) and barricades can be broken, so ground behind them is part of the floor.
    const open = (x, y) => {
      const t = data.terrain[getCell(grid, x, y)];
      return walkable(grid, x, y) || t?.waterDepth !== undefined || !!t?.hp;
    };
    const before = floodDistances(grid, start[0], start[1], open);
    for (let y = ring.y0; y <= ring.y1; y++) {
      for (let x = ring.x0; x <= ring.x1; x++) setCell(grid, x, y, inside(room, x, y) ? 'floor' : 'wall');
    }
    // Dig a short tunnel from the middle of one side out to the existing cave.
    const [dx, dy] = rng.pick(SIDES);
    const midX = (room.x0 + room.x1) >> 1;
    const midY = (room.y0 + room.y1) >> 1;
    let ex = dx ? (dx < 0 ? ring.x0 : ring.x1) : midX;
    let ey = dy ? (dy < 0 ? ring.y0 : ring.y1) : midY;
    const entrance = [ex, ey];
    const tunnel = [[ex, ey]];
    let reached = false;
    for (let i = 0; i < 10; i++) {
      ex += dx;
      ey += dy;
      if (getCell(grid, ex, ey) === null || ex <= 0 || ey <= 0 || ex >= grid.width - 1 || ey >= grid.height - 1) break;
      if (walkable(grid, ex, ey)) { reached = true; break; }
      tunnel.push([ex, ey]);
    }
    if (!reached) { grid.cells = backup; continue; }
    tunnel.forEach(([tx, ty]) => setCell(grid, tx, ty, 'floor'));

    // The rest of the floor must still connect: the stairs, the chamber, and everything you could
    // reach before the chamber's walls went up (they used to wall off corners of the cave).
    const reach = floodDistances(grid, start[0], start[1], (x, y) => walkable(grid, x, y));
    const after = floodDistances(grid, start[0], start[1], open);
    const lost = [...before.keys()].some((k) => { const [x, y] = k.split(',').map(Number); return !inside(ring, x, y) && !after.has(k); });
    if (lost || !reach.has(key(stairs[0], stairs[1])) || !reach.has(key(midX, midY))) { grid.cells = backup; continue; }

    const vent = [midX, midY];
    setCell(grid, vent[0], vent[1], 'gas-vent');
    const tiles = [];
    for (let y = room.y0; y <= room.y1; y++) for (let x = room.x0; x <= room.x1; x++) if (x !== midX || y !== midY) tiles.push([x, y]);
    const take = () => tiles.splice(rng.int(0, tiles.length - 1), 1)[0];
    const grate = take();
    const loot = [];
    const [gx, gy] = take();
    const gold = rng.range(s.treasureGold);
    loot.push({ x: gx, y: gy, gold, look: goldLook(data, gold, data.floorNumber) });
    const table = lootTable(data, data.floorNumber);
    for (let i = 0; i < s.treasureItems && table.length; i++) {
      const [ix, iy] = take();
      loot.push({ x: ix, y: iy, itemId: pickLoot(rng, table, data.uniques) });
    }
    return { room, ring, entrance, vent, grate, loot };
  }
  return null;
}

// Natural gas vents on open floor away from the start.
export function placeGasVents(data, rng, grid, open, start) {
  const v = data.dungeon.features?.gasVents;
  if (!v || data.floorNumber < (v.minFloor ?? 1)) return [];
  const spots = open.filter(([x, y]) => getCell(grid, x, y) === 'floor' && chebyshev(x, y, start[0], start[1]) >= v.minDistanceFromStart);
  const vents = [];
  const count = rng.range(v.perFloor);
  for (let i = 0; i < count && spots.length; i++) {
    const [x, y] = spots.splice(rng.int(0, spots.length - 1), 1)[0];
    setCell(grid, x, y, 'gas-vent');
    vents.push([x, y]);
  }
  // Sewer gas: a floor whose water has gone bad (data.foulWater) gets v.foulExtra more, on walkways
  // beside the foul water.
  if (data.foulWater && v.foulExtra) {
    const foulBy = ([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => data.terrain[getCell(grid, x + dx, y + dy)]?.foul);
    const wet = spots.filter((s) => getCell(grid, s[0], s[1]) === 'floor' && foulBy(s));
    for (let i = 0; i < v.foulExtra && wet.length; i++) {
      const [x, y] = wet.splice(rng.int(0, wet.length - 1), 1)[0];
      setCell(grid, x, y, 'gas-vent');
      vents.push([x, y]);
    }
  }
  return vents;
}
