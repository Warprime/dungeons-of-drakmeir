// The Blob (Boss Plan, Eric 2026-12-13/15): a core that never moves, inside a mass of ooze cells
// that fills most of its lair. Cells are monsters that never move either; they bite what's next to
// them. From the moment you enter the lair, the core grows a cell every few turns on the free square
// next to the Blob nearest you, up to a size cap. Cells cut off from the core (counting only
// straight-line neighbours, so a one-square channel cuts) shrivel; when the core dies, they all do.
// Loot the Blob swallowed lies under its cells. Settings: bosses.json blob (lair.blob, bossBase.blob).

import { hypot } from '../core/exact-math.js?v=0.19.44';
import { getCell, key, chebyshev } from './grid.js?v=0.19.44';
import { makeMonster } from './floor-monsters.js?v=0.19.44';
import { lootTable } from './loot.js?v=0.19.44';
import { rollContents } from './floor-chests.js?v=0.19.44';

const DIRS_4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// A cell of the Blob at (x, y), on the core's side.
export function makeCell(def, id, x, y, core, habitats) {
  const m = makeMonster(def, id, x, y, habitats);
  return Object.assign(m, { side: core.side, blobCore: core.id });
}

// Floor generation: the cells grow out from the core over the lair's open floor (lair.blob.cells),
// and the swallowed loot (lair.blob.loot items) lies under them. Returns { monsters, loot }.
export function placeBlob(data, rng, grid, lair) {
  const setup = data.dungeon.boss?.lair?.blob;
  const out = { monsters: [], loot: [] };
  if (!setup) return out;
  const { room, boss } = lair;
  const def = data.monsters.find((d) => d.id === setup.cell);
  boss.side = setup.side;
  const open = (x, y) => x >= room.x0 && x <= room.x1 && y >= room.y0 && y <= room.y1 && ['floor', 'oil'].includes(getCell(grid, x, y));
  const taken = new Set([key(boss.x, boss.y)]);
  const frontier = [];
  const addFrontier = (x, y) => {
    for (const [dx, dy] of DIRS_4) {
      const k = key(x + dx, y + dy);
      if (!taken.has(k) && open(x + dx, y + dy) && !frontier.some(([fx, fy]) => key(fx, fy) === k)) frontier.push([x + dx, y + dy]);
    }
  };
  addFrontier(boss.x, boss.y);
  for (let n = rng.range(setup.cells); n > 0 && frontier.length; n--) {
    const [x, y] = frontier.splice(rng.int(0, frontier.length - 1), 1)[0];
    taken.add(key(x, y));
    out.monsters.push(makeCell(def, `blob-${out.monsters.length}`, x, y, boss, data.config.monsterHabitats.default));
    addFrontier(x, y);
  }
  const floor = data.floorNumber ?? 1;
  const spots = out.monsters.map((m) => [m.x, m.y]);
  for (const thing of rollContents(rng, data, setup.loot, lootTable(data, floor), floor)) {
    if (!spots.length) break;
    const [x, y] = spots.splice(rng.int(0, spots.length - 1), 1)[0];
    out.loot.push({ x, y, ...thing });
  }
  return out;
}

// The core grows one cell: on the free square next to the Blob nearest you (not into fire, not past
// growth.reach squares outside its lair), while it has fewer than growth.cap cells. Returns the cell or null.
export function growBlob(state, core, growth, ctx) {
  const cells = state.monsters.filter((o) => o.hp > 0 && o.blobCore === core.id);
  if (cells.length >= growth.cap) return null;
  const r = state.lair;
  const reach = growth.reach ?? 0;
  const { player } = state;
  let best = null;
  for (const c of [core, ...cells]) {
    for (const [dx, dy] of DIRS_4) {
      const x = c.x + dx;
      const y = c.y + dy;
      if (r && (x < r.x0 - reach || x > r.x1 + reach || y < r.y0 - reach || y > r.y1 + reach)) continue;
      if (!ctx.canGrow(x, y)) continue;
      if (chebyshev(x, y, player.x, player.y) < (growth.keepOff ?? 0)) continue; // it reaches toward you, not round you
      const d = chebyshev(x, y, player.x, player.y) + hypot(x - player.x, y - player.y) / 100;
      if (!best || d < best.d || (d === best.d && (y < best.y || (y === best.y && x < best.x)))) best = { x, y, d };
    }
  }
  if (!best) return null;
  const cell = ctx.makeCell(best.x, best.y);
  state.monsters.push(cell);
  return cell;
}

// Cells whose core is dead, or that no longer touch it through other cells, shrivel. Returns them.
export function sweepBlob(state) {
  const fallen = [];
  const cores = new Map();
  for (const o of state.monsters) if (o.hp > 0 && o.blobCore) cores.set(o.blobCore, null);
  for (const id of cores.keys()) {
    const core = state.monsters.find((o) => o.id === id && o.hp > 0);
    const cells = state.monsters.filter((o) => o.hp > 0 && o.blobCore === id);
    const at = new Map(cells.map((c) => [key(c.x, c.y), c]));
    const joined = new Set();
    if (core) {
      const queue = [[core.x, core.y]];
      while (queue.length) {
        const [x, y] = queue.pop();
        for (const [dx, dy] of DIRS_4) {
          const c = at.get(key(x + dx, y + dy));
          if (c && !joined.has(c)) { joined.add(c); queue.push([c.x, c.y]); }
        }
      }
    }
    for (const c of cells) if (!joined.has(c)) { c.hp = 0; fallen.push(c); }
  }
  return fallen;
}
