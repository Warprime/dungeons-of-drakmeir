// Builds one floor: cave layout, player start, stairs, monster placement.
// Deterministic: everything comes from the floor's seeded RNG stream.

import Cellular from '../../vendor/rot/map/cellular.js?v=0.20.35';
import RotRNG from '../../vendor/rot/rng.js?v=0.20.35';
import { createGrid, setCell, getCell, floodDistances, key, chebyshev, DIRS_8 } from './grid.js?v=0.20.35';
import { placeFeatures, placeStairsLight, placeArrival, rockBehind, openWayToExit } from './floor-features.js?v=0.20.35';
import { placeLoot } from './loot.js?v=0.20.35';
import { placeMonsters, buildLair, settleBig } from './floor-monsters.js?v=0.20.35';
import { placeTraps } from './floor-traps.js?v=0.20.35';
import { buildChamber, placeGasVents } from './floor-gas.js?v=0.20.35';
import { placeChests, placeBossChest } from './floor-chests.js?v=0.20.35';
import { buildMine, layTracks } from './floor-mine.js?v=0.20.35';
import { breakIntoCaves } from './floor-deep.js?v=0.20.35';
import { buildSewer } from './floor-sewer.js?v=0.20.35';
import { buildTomb } from './floor-tomb.js?v=0.20.35';
import { roomDoorways } from './floor-doors.js?v=0.20.35';
import { buildKeep } from './floor-keep.js?v=0.20.35';
import { makeElevation, applyWater, finishWater } from './floor-water.js?v=0.20.35';
import { styleConfig } from './water-plan.js?v=0.20.35';
import { planHomes, groupsReplaced, freeGroupsReplaced, placeHomes } from './floor-homes.js?v=0.20.35';
import { placeCourt } from './floor-court.js?v=0.20.35';
import { placeBlob } from './blob.js?v=0.20.35';
import { placeSecrets, placeShortcuts } from './floor-secrets.js?v=0.20.35';

const MAX_ATTEMPTS = 20;

function buildCave(width, height, gen, rng) {
  const cave = new Cellular(width, height, { born: gen.born, survive: gen.survive });
  cave.randomize(gen.wallChance);
  for (let i = 0; i < gen.iterations; i++) cave.create();

  const grid = createGrid(width, height, 'wall');
  cave.connect((x, y, value) => {
    const edge = x === 0 || y === 0 || x === width - 1 || y === height - 1;
    setCell(grid, x, y, value === 0 && !edge ? 'floor' : 'wall');
  }, 0);
  keepLargestArea(grid);
  if (gen.edgeBumps) bumpEdges(grid, gen.edgeBumps, rng);
  return grid;
}

// Long straight walls where the cave meets the map's edge get bumps of rock one square deep
// (dungeon generator.edgeBumps): bump, gap, bump... along each side. A square is filled only where
// cfg.clearance open squares stay behind it, so passages along the edge keep their width.
function bumpEdges(grid, cfg, rng) {
  const { width: W, height: H } = grid;
  const open = (x, y) => getCell(grid, x, y) === 'floor';
  const STRAIGHT = DIRS_8.filter(([dx, dy]) => dx === 0 || dy === 0);
  // Would rock here cut its open neighbours apart, leaving only a diagonal squeeze between them?
  const splits = (x, y) => {
    const next = STRAIGHT.map(([dx, dy]) => [x + dx, y + dy]).filter(([nx, ny]) => open(nx, ny));
    if (next.length < 2) return false;
    setCell(grid, x, y, 'wall');
    const reached = new Set([key(...next[0])]);
    const queue = [next[0]];
    while (queue.length) {
      const [qx, qy] = queue.pop();
      for (const [dx, dy] of STRAIGHT) {
        const k = key(qx + dx, qy + dy);
        if (!reached.has(k) && open(qx + dx, qy + dy)) { reached.add(k); queue.push([qx + dx, qy + dy]); }
      }
    }
    setCell(grid, x, y, 'floor');
    return next.some(([nx, ny]) => !reached.has(key(nx, ny)));
  };
  // Each side: the squares next to the edge, and the step inward from them.
  const sides = [
    { n: W - 2, at: (i) => [i + 1, 1], inward: [0, 1] },
    { n: W - 2, at: (i) => [i + 1, H - 2], inward: [0, -1] },
    { n: H - 2, at: (i) => [1, i + 1], inward: [1, 0] },
    { n: H - 2, at: (i) => [W - 2, i + 1], inward: [-1, 0] },
  ];
  for (const side of sides) {
    let i = rng.range(cfg.gap);
    while (i < side.n) {
      const len = rng.range(cfg.length);
      for (let j = i; j < Math.min(i + len, side.n); j++) {
        const [x, y] = side.at(j);
        const [dx, dy] = side.inward;
        let room = true;
        for (let k = 0; k <= cfg.clearance && room; k++) room = open(x + dx * k, y + dy * k);
        if (room && !splits(x, y)) setCell(grid, x, y, 'wall');
      }
      i += len + rng.range(cfg.gap);
    }
  }
  // A square left between a bump and the old wall with no open square beside it (only a diagonal
  // way in) becomes rock too: no one-square nooks.
  const nook = (x, y) => open(x, y) && !STRAIGHT.some(([dx, dy]) => open(x + dx, y + dy));
  for (let changed = true; changed;) {
    changed = false;
    for (const side of sides) for (let i = 0; i < side.n; i++) {
      const [x, y] = side.at(i);
      if (nook(x, y)) { setCell(grid, x, y, 'wall'); changed = true; }
    }
  }
}

// The cave generator can join areas through the outer edge, which then becomes wall,
// sealing some areas off (a 6-tile floor 1 was possible). Keep only the biggest connected area.
// isFloor: what counts as open (plain floor; sewers count their water and bridges too).
function keepLargestArea(grid, isFloor = (x, y) => getCell(grid, x, y) === 'floor') {
  const seen = new Set();
  let best = null;
  const areas = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      if (!isFloor(x, y) || seen.has(key(x, y))) continue;
      const area = floodDistances(grid, x, y, isFloor);
      for (const k of area.keys()) seen.add(k);
      areas.push(area);
      if (!best || area.size > best.size) best = area;
    }
  }
  for (const area of areas) {
    if (area === best) continue;
    for (const k of area.keys()) { const [x, y] = k.split(',').map(Number); setCell(grid, x, y, 'wall'); }
  }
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

const DEFAULT_ELEVATION = { cell: 8, tilt: 0.6 };

// The boss lair's spot: the highest ground in the far part of the floor (Eric: trolls live up high).
function highGround(open, distances, elev, width, farthest) {
  let best = null;
  for (const [x, y] of open) {
    if ((distances.get(key(x, y)) ?? -1) < farthest * 0.5) continue;
    if (!best || elev[y * width + x] > elev[best[1] * width + best[0]]) best = [x, y];
  }
  return best ?? open[0];
}

// Tiles water must leave dry: around the start, the stairs, and the whole boss lair plus a margin.
function dryTiles(data, start, stairs, isFinal, waterCfg) {
  const dry = new Set();
  const square = ([cx, cy], rx, ry) => { for (let y = cy - ry; y <= cy + ry; y++) for (let x = cx - rx; x <= cx + rx; x++) dry.add(key(x, y)); };
  square(start, 2, 2);
  square(stairs, 1, 1);
  if (isFinal) {
    const { width, height } = data.dungeon.boss.lair;
    const m = waterCfg.lairDry ?? 2;
    square(stairs, Math.ceil(width / 2) + m, Math.ceil(height / 2) + m);
  }
  return dry;
}

// data: { config, dungeon, monsters, roster, waterPlan (this floor's entry from water-plan.js) }
export function generateFloor(data, rng) {
  const { width, height } = data.config.floors;
  const gen = data.dungeon.generator;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let grid;
    let start;
    let niches = null; // tombs: wall niches for bodies (floor-tomb.js)
    let lines = null; // mines: straight stretches where track can go (layTracks, below)
    let keep = null; // the Keep: its own stairs, boss hall and courtyard daylight (floor-keep.js)
    let rooms = null; // square-cut rooms (mines, sewers, tombs), for room doors (floor-doors.js)
    if (gen.type === 'mine') {
      ({ grid, start, lines, rooms } = buildMine(width, height, gen, rng));
      keepLargestArea(grid);
    } else if (gen.type === 'broken') { // the Deep: a mine broken into caverns (floor-deep.js)
      ({ grid, start, lines, rooms } = buildMine(width, height, gen, rng));
      RotRNG.setSeed(rng.int(1, 2147483646));
      breakIntoCaves(grid, buildCave(width, height, gen.cave, rng.fork(`edges:${attempt}`)), gen.pockets, rng);
      keepLargestArea(grid);
    } else if (gen.type === 'sewer') {
      ({ grid, start, rooms } = buildSewer(width, height, gen, rng, data.floorNumber ?? 1, !!data.foulWater));
      keepLargestArea(grid, (x, y) => { const c = getCell(grid, x, y); return c !== null && !data.terrain[c].blocksMove; });
    } else if (gen.type === 'tomb') {
      ({ grid, start, niches, rooms } = buildTomb(width, height, gen, rng));
      keepLargestArea(grid, (x, y) => { const c = getCell(grid, x, y); return c !== null && !data.terrain[c].blocksMove; });
    } else if (gen.type === 'keep') {
      keep = buildKeep(width, height, gen, rng, { floor: data.floorNumber ?? 1, total: data.totalFloors ?? 1, lair: data.dungeon.boss?.lair, variant: data.variant, banner: data.dungeon.holderBanner, terrain: data.terrain });
      ({ grid, start } = keep);
      keepLargestArea(grid, (x, y) => { const c = getCell(grid, x, y); return c !== null && !data.terrain[c].blocksMove; });
    } else {
      RotRNG.setSeed(rng.int(1, 2147483646));
      grid = buildCave(width, height, gen, rng.fork(`edges:${attempt}`));
    }
    const open = floorCells(grid);
    if (open.length < gen.minFloorTiles) continue;
    // Floors after the first: arrive with rock behind you, for the stairs you came down (dungeon arrival).
    const arrival = data.floorNumber > 1 ? data.dungeon.arrival : null;
    if (!start) {
      const backed = arrival ? open.filter(([x, y]) => rockBehind(grid, x, y)) : [];
      start = rng.pick(backed.length ? backed : open);
    }
    if (arrival) placeArrival(grid, arrival, start);
    const passable = (x, y) => getCell(grid, x, y) !== 'wall' && getCell(grid, x, y) !== null;
    const distances = floodDistances(grid, start[0], start[1], passable);

    // Stairs go on the reachable tile farthest from the start.
    let stairs = start;
    let best = -1;
    for (const [x, y] of open) {
      const d = distances.get(key(x, y)) ?? -1;
      if (d > best) { best = d; stairs = [x, y]; }
    }
    const isFinal = data.floorNumber === data.totalFloors;
    if (keep?.exit && !isFinal) stairs = keep.exit; // the Keep: always in a tower
    // Height: own stream, so adding it changed nothing else. The boss lair sits on high ground.
    const plan = data.waterPlan;
    const waterCfg = styleConfig(data.dungeon.water, plan?.style);
    const elev = makeElevation(width, height, rng.fork('elevation'), waterCfg?.elevation ?? DEFAULT_ELEVATION);
    if (isFinal) stairs = keep?.lairAt ?? highGround(open, distances, elev, width, best);
    const water = waterCfg && plan?.flow
      ? applyWater(grid, data.terrain, elev, rng.fork('water'), waterCfg, plan, dryTiles(data, start, stairs, isFinal, waterCfg), start)
      : null;
    if (water) water.style = plan.style;
    if (!isFinal) setCell(grid, stairs[0], stairs[1], gen.exitTerrain ?? 'stairs-down'); // mines: a shaft
    placeFungus(grid, rng, open.filter(([x, y]) => getCell(grid, x, y) === 'floor'), data.dungeon.fungusPatches);
    // Runs whose water style has no pools (dry runs) skip the round pools.
    const features = plan && !plan.pools ? { ...data.dungeon.features, waterPools: null } : data.dungeon.features;
    placeFeatures(grid, rng, features, start, stairs, data.terrain);
    const walkableAt = (g, x, y) => { const c = getCell(g, x, y); return c !== null && !data.terrain[c].blocksMove; };
    const chamber = buildChamber(data, rng, grid, start, stairs, walkableAt);
    const inChamber = (x, y) => chamber && x >= chamber.ring.x0 && x <= chamber.ring.x1 && y >= chamber.ring.y0 && y <= chamber.ring.y1;
    const gasVents = placeGasVents(data, rng, grid, floorCells(grid).filter(([x, y]) => !inChamber(x, y)), start);

    // The last floor ends in the boss lair (carved over whatever was there) instead of stairs.
    const lair = isFinal ? buildLair(data, rng, grid, stairs[0], stairs[1]) : null;
    // A court boss (the Goblin Warlord) gets its camp and crowd, on its own stream.
    const bossChest = lair ? placeBossChest(data, rng.fork('boss-chest'), grid, lair) : null; // the Dragon Chest
    const court = lair ? placeCourt(data, rng.fork('court'), grid, lair) : null;
    const blob = lair ? placeBlob(data, rng.fork('blob'), grid, lair) : null; // the Blob's cells and the loot inside it
    // Goblin bridges, then fords wherever deep water would cut ground off.
    if (water) Object.assign(water, finishWater(grid, data.terrain, rng.fork('bridges'), waterCfg, start, data.roster));
    // A light beside the way down, so it can be found from afar (dungeon features.stairsLight). Own stream.
    if (!isFinal) placeStairsLight(grid, rng.fork('stairs-light'), data.dungeon.features?.stairsLight, start, stairs, data.terrain);
    const inLair = (x, y) => lair && x >= lair.room.x0 - 1 && x <= lair.room.x1 + 1 && y >= lair.room.y0 - 1 && y <= lair.room.y1 + 1;

    // Monsters go on walkable tiles, measured by walking distance after features are placed.
    const walkable = (x, y) => { const c = getCell(grid, x, y); return c !== null && !data.terrain[c].blocksMove; };
    const reach = floodDistances(grid, start[0], start[1], walkable);
    const spawnable = [...reach.keys()].map((k) => k.split(',').map(Number))
      .filter(([x, y]) => !(x === stairs[0] && y === stairs[1]) && getCell(grid, x, y) !== 'oil' && !inLair(x, y) && !inChamber(x, y));
    // Homes roll on their own stream (forking doesn't advance the floor's), so caves stay the same per seed.
    const homeRng = rng.fork('homes');
    const homePlan = planHomes(data, homeRng);
    const placed = placeMonsters({ ...data, homeGroups: groupsReplaced(data, homePlan), freeHomeGroups: freeGroupsReplaced(data, homePlan) }, rng, grid, spawnable, reach, new Set());
    const monsters = lair ? [...placed.monsters, lair.boss, ...court.monsters, ...blob.monsters] : placed.monsters;
    const reserved = new Set([key(start[0], start[1]), key(stairs[0], stairs[1])]);
    const loot = placeLoot(data, rng, spawnable.filter(([x, y]) => getCell(grid, x, y) === 'floor'), data.floorNumber ?? 1, reserved);
    if (blob) loot.push(...blob.loot);
    // Floor 1 always has a Healing Potion (Eric 2026-12-31: none in the starting kit), on bare floor you
    // can walk to, not next to the start. Own stream, so nothing else on the floor moves for it.
    const firstPotion = data.config.floors.firstFloorPotion;
    const openSpots = () => { // bare floor you can walk to from the start (not behind a secret door), not next to it
      const used = new Set([...reserved, ...loot.map((l) => key(l.x, l.y))]);
      const open = floodDistances(grid, start[0], start[1], (x, y) => walkable(x, y) && getCell(grid, x, y) !== 'secret-doorway');
      return spawnable.filter(([x, y]) => getCell(grid, x, y) === 'floor' && !used.has(key(x, y)) && (open.get(key(x, y)) ?? 0) > 3);
    };
    if (firstPotion && (data.floorNumber ?? 1) === 1) {
      const spots = openSpots();
      if (spots.length) { const [x, y] = rng.fork('first-potion').pick(spots); loot.push({ x, y, itemId: firstPotion, upgrade: 0, curse: null }); }
    }
    // This floor's book (books.js; the run plans which floors): in one of its chests, or on the floor.
    const bookRng = data.book ? rng.fork('book') : null;
    const bookItem = data.book ? { itemId: `book-${data.book}`, upgrade: 0, curse: null } : null;
    const bookInChest = bookRng ? bookRng.chance(data.progression?.perks.books?.inChestChance ?? 0) : false;
    if (bookItem && !bookInChest) {
      const spots = openSpots();
      if (spots.length) { const [x, y] = bookRng.pick(spots); loot.push({ x, y, ...bookItem }); }
    }
    // Traps last, so adding them doesn't change the rest of the layout for a seed.
    const taken = new Set([...monsters.map((m) => key(m.x, m.y)), ...loot.map((l) => key(l.x, l.y))]);
    const traps = data.traps ? placeTraps(data, rng, grid, spawnable.filter(([x, y]) => !taken.has(key(x, y))), start) : [];
    const trapTiles = new Set(traps.map((t) => key(t.x, t.y)));
    const placedChests = placeChests(data, rng, grid, spawnable.filter(([x, y]) => !taken.has(key(x, y)) && !trapTiles.has(key(x, y))), start);
    traps.push(...placedChests.traps);
    // Bodies already lying about: things happened here before you arrived.
    const c = data.dungeon.features?.corpses;
    const corpses = [];
    if (c) {
      const free = spawnable.filter(([x, y]) => !taken.has(key(x, y)) && getCell(grid, x, y) === 'floor');
      for (let i = rng.range(c.perFloor); i > 0 && free.length; i--) {
        const [x, y] = free.splice(rng.int(0, free.length - 1), 1)[0];
        corpses.push({ x, y, type: rng.weighted(c.types).id });
      }
    }
    // Homes last: camps, nests, roosts, lairs and dens on whatever ground is still free.
    const used = new Set([...taken, ...trapTiles, ...placedChests.chests.map((ch) => key(ch.x, ch.y)), ...corpses.map((b) => key(b.x, b.y))]);
    const homes = placeHomes(data, homeRng, grid, homePlan, spawnable.filter(([x, y]) => !used.has(key(x, y))), start);
    monsters.push(...homes.monsters);
    loot.push(...homes.loot);
    placedChests.chests.push(...homes.chests);
    corpses.push(...homes.corpses);
    if (lair) corpses.push(...lair.corpses);
    // Tombs: bodies laid in the wall niches, which may wake as you pass (undead.js wakeEntombed). Own stream.
    const nb = data.dungeon.features?.nicheBodies;
    if (niches && nb) {
      const nrng = rng.fork('niche-bodies');
      const busy = new Set([...used, ...homes.chests.map((ch) => key(ch.x, ch.y)), ...homes.corpses.map((b) => key(b.x, b.y))]);
      for (const [x, y] of niches) {
        if (!nrng.chance(nb.chance) || getCell(grid, x, y) !== 'floor' || inLair(x, y) || busy.has(key(x, y))) continue;
        if ((x === start[0] && y === start[1]) || (x === stairs[0] && y === stairs[1])) continue;
        corpses.push({ x, y, type: nrng.weighted(nb.types).id, wake: { radius: nb.wake.radius, chance: nb.wake.chance } });
      }
    }
    if (court) placedChests.chests.push(...court.chests);
    if (bossChest) placedChests.chests.push(bossChest);
    if (bookItem && bookInChest) { // an ordinary chest (not the boss's); none on this floor: on the floor after all
      const chests = placedChests.chests.filter((ch) => ch !== bossChest && Array.isArray(ch.contents));
      if (chests.length) bookRng.pick(chests).contents.push(bookItem);
      else {
        const busy = new Set([...traps, ...placedChests.chests, ...monsters, ...corpses].map((o) => key(o.x, o.y)));
        const spots = openSpots().filter(([x, y]) => !busy.has(key(x, y)));
        if (spots.length) { const [x, y] = bookRng.pick(spots); loot.push({ x, y, ...bookItem }); }
      }
    }
    if (chamber) {
      loot.push(...chamber.loot);
      traps.push({ id: 'drain-grate', x: chamber.grate[0], y: chamber.grate[1], known: false, disarm: 0 });
    }
    // The way to the stairs (or the boss) never needs a diagonal squeeze (Eric 2026-12-18), with
    // everything that blocks the way placed. Before the secret doors, which only add rooms off the side.
    // The last floor: the walkable square of the lair nearest the boss (the Crocodile waits in deep water).
    let goal = stairs;
    if (lair) {
      let best = Infinity;
      for (let y = lair.room.y0; y <= lair.room.y1; y++) for (let x = lair.room.x0; x <= lair.room.x1; x++) {
        const d = chebyshev(x, y, lair.boss.x, lair.boss.y);
        if (walkable(x, y) && d < best) { best = d; goal = [x, y]; }
      }
    }
    openWayToExit(grid, data.terrain, start, goal, (x, y) => inLair(x, y) && !(isFinal && x === goal[0] && y === goal[1]));
    // Secret doors and their stashes (dungeons that have them), last and on their own stream.
    const chestAt = new Set(placedChests.chests.map((ch) => key(ch.x, ch.y)));
    const secrets = placeSecrets(data, rng.fork('secrets'), grid, reach, (x, y) => inLair(x, y) || inChamber(x, y) || chestAt.has(key(x, y))
      || (x === start[0] && y === start[1]) || (x === stairs[0] && y === stairs[1]));
    placedChests.chests.push(...secrets.chests);
    // Secret shortcuts out of long dead ends (dungeons that have them), on their own stream.
    const walkTo = (x, y) => reach.has(key(x, y)) && walkable(x, y);
    secrets.doors.push(...placeShortcuts(data, rng.fork('shortcuts'), grid, walkTo, (x, y) => inLair(x, y) || inChamber(x, y) || chestAt.has(key(x, y))));
    // Big creatures (2×2, set in the Sprite Picker) only in open ground: moved there or left out.
    settleBig(data, grid, monsters, new Set([...placedChests.chests.map((ch) => key(ch.x, ch.y)), key(start[0], start[1]), key(stairs[0], stairs[1])]));
    // Mine track, last and on its own stream (generator.tracks): floor that stays floor to walk on.
    // Kept out of the boss lair and the chamber; carts never on anyone, anything lying there, or the start.
    if (lines && gen.tracks) {
      const busy = new Set([key(start[0], start[1]), ...loot.map((l) => key(l.x, l.y)), ...traps.map((t) => key(t.x, t.y)),
        ...corpses.map((b) => key(b.x, b.y))]);
      for (const m of monsters) for (let dy = 0; dy < (m.size ?? 1); dy++) for (let dx = 0; dx < (m.size ?? 1); dx++) busy.add(key(m.x + dx, m.y + dy));
      const rock = (c) => c == null || c === 'wall' || c === gen.pillar;
      layTracks(grid, rng.fork('tracks'), lines, gen.tracks, rock,
        (x, y) => busy.has(key(x, y)), (x, y) => inLair(x, y) || inChamber(x, y));
    }
    // Doors, last and on their own stream (generator.doors): the Keep's doorways (floor-keep.js), or
    // the one-square ways into rooms elsewhere (floor-doors.js; Eric 2026-12-30). Every doorway still
    // plain floor gets a door, closed (closedChance) or open (in the Keep always open with something in
    // it; a room doorway with something in it gets none).
    // -ew in a wall running east-west, -ns north-south.
    const doorways = gen.doors ? (keep?.doors ?? (rooms ? roomDoorways(grid, rooms) : null)) : null;
    if (doorways) {
      const drng = rng.fork('doors');
      const busy = new Set([key(start[0], start[1]), ...loot.map((l) => key(l.x, l.y)), ...traps.map((t) => key(t.x, t.y)),
        ...corpses.map((b) => key(b.x, b.y)), ...placedChests.chests.map((ch) => key(ch.x, ch.y))]);
      for (const m of monsters) for (let dy = 0; dy < (m.size ?? 1); dy++) for (let dx = 0; dx < (m.size ?? 1); dx++) busy.add(key(m.x + dx, m.y + dy));
      for (const [x, y] of doorways) {
        if (getCell(grid, x, y) !== 'floor' || inLair(x, y)) continue;
        if (!keep && busy.has(key(x, y))) continue; // a room doorway with something in it: no door, so closedChance holds
        const ew = getCell(grid, x - 1, y) === 'wall' && getCell(grid, x + 1, y) === 'wall';
        const closed = !busy.has(key(x, y)) && drng.chance(gen.doors.closedChance);
        setCell(grid, x, y, `door-${ew ? 'ew' : 'ns'}${closed ? '' : '-open'}`);
      }
    }
    return {
      grid, start, stairs: isFinal ? null : stairs, monsters, loot, traps, lair: lair?.room ?? null, wandering: placed.wandering,
      gasVents, chests: placedChests.chests, corpses, elev, water, secretDoors: secrets.doors, chamber: chamber && { room: chamber.room, entrance: chamber.entrance, vent: chamber.vent }, ...(keep ? { daylight: keep.daylight } : {}),
    };
  }
  throw new Error('Floor generation failed: floor too small after max attempts');
}
