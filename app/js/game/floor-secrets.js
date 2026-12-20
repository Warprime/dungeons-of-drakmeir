// Secret doors (Eric 2026-12-18): a hidden stash, a small closet room dug into the rock off a passage,
// reachable only through a secret door. The door is a wall square until found (traps.js revealByLight:
// in light, by chance like a trap; Search and Detection help), then it opens into a doorway
// (terrain.json secret-doorway). Inside: one chest, rolled as if deeper. Monsters treat it as rock.
// Settings: a dungeon's own secretDoors (none in the Black Warren, Eric: the caves don't get them;
// the mines will). Runs last, on its own stream, so the rest of a floor is the same as without it.

import { getCell, setCell, key } from './grid.js?v=0.19.69';
import { makeChest } from './floor-chests.js?v=0.19.69';

const DIRS_4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// grid: the finished floor. reach: walking distances from the start (the passages a door may open
// onto). avoid(x, y): squares that must stay as they are (the lair, the start, the stairs, chests).
// Returns { doors: [{ x, y, found }], chests }.
export function placeSecrets(data, rng, grid, reach, avoid) {
  const cfg = data.dungeon.secretDoors;
  if (!cfg) return { doors: [], chests: [] };
  const inside = (x, y) => x >= 1 && y >= 1 && x <= grid.width - 2 && y <= grid.height - 2;
  const rock = (x, y) => inside(x, y) && getCell(grid, x, y) === 'wall';
  // Wall squares with plain passage floor on exactly one side: the door's way in and the way it digs.
  const spots = [];
  for (let y = 1; y < grid.height - 1; y++) {
    for (let x = 1; x < grid.width - 1; x++) {
      if (!rock(x, y)) continue;
      const open = DIRS_4.filter(([dx, dy]) => reach.has(key(x + dx, y + dy)) && getCell(grid, x + dx, y + dy) === 'floor' && !avoid(x + dx, y + dy));
      if (open.length !== 1) continue;
      spots.push([x, y, -open[0][0], -open[0][1]]);
    }
  }
  const doors = [];
  const chests = [];
  const floor = data.floorNumber ?? 1;
  for (let n = rng.range(cfg.perFloor); n > 0 && spots.length; ) {
    const [x, y, dx, dy] = spots.splice(rng.int(0, spots.length - 1), 1)[0];
    const w = rng.range(cfg.room);
    const h = rng.range(cfg.room);
    // The room beyond the door: along the dig direction its depth, across it its width, shifted a bit.
    const across = dx ? h : w;
    const depth = dx ? w : h;
    const shift = rng.int(0, across - 1);
    const cells = [];
    for (let d = 1; d <= depth; d++) {
      for (let a = 0; a < across; a++) {
        const off = a - shift;
        cells.push(dx ? [x + dx * d, y + off] : [x + off, y + dy * d]);
      }
    }
    // Solid rock all round it (a square ring of rock outside the room, the door aside), clear of everything.
    const xs = cells.map((c) => c[0]);
    const ys = cells.map((c) => c[1]);
    let fits = true;
    for (let cy = Math.min(...ys) - 1; cy <= Math.max(...ys) + 1 && fits; cy++) {
      for (let cx = Math.min(...xs) - 1; cx <= Math.max(...xs) + 1 && fits; cx++) {
        if (cx === x && cy === y) continue;
        if (!rock(cx, cy) || avoid(cx, cy)) fits = false;
      }
    }
    if (!fits) continue;
    for (const [cx, cy] of cells) setCell(grid, cx, cy, 'floor');
    const [chx, chy] = rng.pick(cells);
    setCell(grid, chx, chy, 'chest');
    chests.push(makeChest(rng, data, floor, chx, chy, cfg.chestBonus ?? 0));
    doors.push({ x, y, found: false });
    // No two stashes share rock: drop the spots that now touch this one.
    for (let i = spots.length - 1; i >= 0; i--) {
      const [sx, sy] = spots[i];
      if (sx >= Math.min(...xs) - 3 && sx <= Math.max(...xs) + 3 && sy >= Math.min(...ys) - 3 && sy <= Math.max(...ys) + 3) spots.splice(i, 1);
    }
    n--;
  }
  return { doors, chests };
}
