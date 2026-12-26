// Secret doors (Eric 2026-12-18): a hidden stash, a small closet room dug into the rock off a passage,
// reachable only through a secret door. The door is a wall square until found (traps.js revealByLight:
// in light, by chance like a trap; Search and Detection help), then it opens into a doorway
// (terrain.json secret-doorway). Inside: one chest, rolled as if deeper. Monsters treat it as rock.
// Settings: a dungeon's own secretDoors (none in the Black Warren, Eric: the caves don't get them;
// the mines will). Runs last, on its own stream, so the rest of a floor is the same as without it.

import { getCell, setCell, key } from './grid.js?v=0.20.20';
import { makeChest } from './floor-chests.js?v=0.20.20';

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

// Secret shortcuts (Eric 2026-12-22: long dead ends are fine, but a secret door at the end means a
// player who searches needn't walk all the way back). A short straight passage through the rock
// between two open squares, wherever walking round between them is much longer: a secret door at
// each end (one, if the rock is a single square thick), the squares between hidden floor (rock on
// both sides, so nothing gives it away). Biggest saving first, up to cfg.perFloor; each must save at
// least cfg.minSaving steps. Settings: a dungeon's own secretShortcuts. Own stream, after the stashes.
// walkable(x, y): open ground you can walk to (not the stashes). Returns the doors made.
export function placeShortcuts(data, rng, grid, walkable, avoid) {
  const cfg = data.dungeon.secretShortcuts;
  if (!cfg) return [];
  const W = grid.width;
  const inside = (x, y) => x >= 1 && y >= 1 && x <= W - 2 && y <= grid.height - 2;
  const rock = (x, y) => inside(x, y) && getCell(grid, x, y) === 'wall';
  const open = (x, y) => inside(x, y) && walkable(x, y) && !avoid(x, y);
  const steps = (x, y) => { // walking distances from (x, y), 8-way
    const d = new Map([[key(x, y), 0]]);
    const q = [[x, y]];
    for (let i = 0; i < q.length; i++) {
      const [px, py] = q[i];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = px + dx;
        const ny = py + dy;
        if ((!dx && !dy) || !inside(nx, ny) || !walk(nx, ny) || d.has(key(nx, ny))) continue;
        d.set(key(nx, ny), d.get(key(px, py)) + 1);
        q.push([nx, ny]);
      }
    }
    return d;
  };
  const doors = [];
  const through = new Set(); // shortcut doors already made: walked through when measuring the next
  const walk = (x, y) => walkable(x, y) || through.has(key(x, y));
  for (let n = rng.range(cfg.perFloor); n > 0; n--) {
    let best = null;
    for (let y = 1; y < grid.height - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        if (!open(x, y)) continue;
        let dist = null;
        for (const [dx, dy] of DIRS_4) {
          const cells = [];
          let end = null;
          for (let i = 1; i <= cfg.maxLength + 1; i++) {
            const cx = x + dx * i;
            const cy = y + dy * i;
            if (open(cx, cy)) { end = [cx, cy]; break; }
            // Rock all the way, rock both sides of it (hidden), never where something must stay as it is.
            if (!rock(cx, cy) || avoid(cx, cy) || !rock(cx + dy, cy + dx) || !rock(cx - dy, cy - dx)) break;
            cells.push([cx, cy]);
          }
          if (!end || !cells.length) continue;
          dist ??= steps(x, y);
          const round = dist.get(key(...end)) ?? Infinity;
          const saving = round - (cells.length + 1);
          if (round === Infinity || saving < cfg.minSaving) continue;
          if (!best || saving > best.saving) best = { saving, cells };
        }
      }
    }
    if (!best) break;
    const { cells } = best;
    const ends = cells.length === 1 ? [cells[0]] : [cells[0], cells[cells.length - 1]];
    for (const [cx, cy] of cells.slice(1, -1)) { setCell(grid, cx, cy, 'floor'); through.add(key(cx, cy)); }
    for (const [cx, cy] of ends) { doors.push({ x: cx, y: cy, found: false }); through.add(key(cx, cy)); }
    const before = avoid; // no other shortcut through these squares
    const taken = new Set(cells.map(([cx, cy]) => key(cx, cy)));
    avoid = (x, y) => taken.has(key(x, y)) || before(x, y);
  }
  return doors;
}
