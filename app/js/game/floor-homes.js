// Monster homes on a generated floor: goblin camps, rat nests, bat roosts, spider lairs, bear dens.
// Settings: data/homes.json (types) and the dungeon file's 'homes' block (how many, which).
// Uses its own forked RNG stream, so adding homes never changes the cave layout for a seed.
// Each home's members share a side (behaviour.js): they defend each other, and flee home (monster-ai.js).

import { atan2 } from '../core/exact-math.js?v=0.20.33';
import { getCell, setCell, key, chebyshev, floodDistances, DIRS_8 } from './grid.js?v=0.20.33';
import { makeMonster } from './floor-monsters.js?v=0.20.33';
import { makeChest, addExtras } from './floor-chests.js?v=0.20.33';
import { goldLook } from './treasure.js?v=0.20.33';
import { placeProps } from './floor-props.js?v=0.20.33';

const isNook = (grid, x, y) => DIRS_8.filter(([dx, dy]) => getCell(grid, x + dx, y + dy) === 'wall').length >= 4;

// A camp in open ground walls itself in: a ring of barricades with a few gaps.
// Undone if it would cut off any tile that was reachable before.
function wallIn(data, rng, grid, b, cx, cy, isFree, take, start) {
  const d = b.ringDistance;
  const walkable = (x, y) => { const c = getCell(grid, x, y); return c !== null && !data.terrain[c].blocksMove; };
  let open = 0;
  let total = 0;
  for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) { total++; if (walkable(cx + dx, cy + dy)) open++; }
  if (open / total < b.openRatio) return;
  // Ring tiles in order around the camp, so the gaps can be spread out.
  const ring = [];
  for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) === d && isFree(cx + dx, cy + dy)) ring.push([cx + dx, cy + dy, atan2(dy, dx)]);
  }
  ring.sort((p, q) => p[2] - q[2]);
  const gaps = Math.min(ring.length, rng.range(b.openings));
  const offset = rng.int(0, ring.length - 1);
  const gapAt = new Set();
  for (let g = 0; g < gaps; g++) gapAt.add((offset + Math.floor((g * ring.length) / gaps)) % ring.length);
  const walls = ring.filter((_, i) => !gapAt.has(i));
  const before = floodDistances(grid, start[0], start[1], walkable);
  for (const [x, y] of walls) setCell(grid, x, y, 'barricade');
  const after = floodDistances(grid, start[0], start[1], walkable);
  const cutOff = [...before.keys()].some((k) => !after.has(k) && !walls.some(([x, y]) => key(x, y) === k));
  if (cutOff) { for (const [x, y] of walls) setCell(grid, x, y, 'floor'); return; }
  for (const [x, y] of walls) take(x, y);
}

// Which homes this floor gets. Rolled before monsters are placed, so they can make room.
export function planHomes(data, rng) {
  const h = data.dungeon.homes;
  const types = data.homes?.types;
  if (!h || !types) return [];
  const floor = data.floorNumber ?? 1;
  const pool = h.types.filter((t) => types[t.id] && (types[t.id].minFloor ?? 1) <= floor);
  const plan = [];
  for (let i = rng.range(h.perFloor); i > 0 && pool.length; i--) plan.push(rng.weighted(pool).id);
  // Some bosses bring extra homes to their floor (the Warlord: camps for his drum to call).
  // They go first, so a small floor fits them before the usual ones.
  if (floor === data.totalFloors) plan.unshift(...(data.dungeon.boss?.bossFloorHomes ?? []).filter((id) => types[id]));
  return plan;
}

export const groupsReplaced = (data, plan) => plan.reduce((n, id) => n + (data.homes.types[id].replacesGroups ?? 1), 0);
// Groups replaced by free homes (rat nests, bat roosts: homes.json free): they come back as singles.
export const freeGroupsReplaced = (data, plan) => plan.reduce((n, id) => n + (data.homes.types[id].free ? (data.homes.types[id].replacesGroups ?? 1) : 0), 0);

// free: [[x, y], ...] walkable floor tiles nobody is using. Returns { monsters, chests, loot, corpses }.
export function placeHomes(data, rng, grid, plan, free, start) {
  const out = { monsters: [], chests: [], loot: [], corpses: [] };
  if (!plan.length) return out;
  const h = data.dungeon.homes;
  const floor = data.floorNumber ?? 1;
  const freeSet = new Set(free.map(([x, y]) => key(x, y)));
  const isFree = (x, y) => freeSet.has(key(x, y)) && getCell(grid, x, y) === 'floor';
  const take = (x, y) => freeSet.delete(key(x, y));
  const lit = (x, y) => DIRS_8.some(([dx, dy]) => data.terrain[getCell(grid, x + dx * 2, y + dy * 2)]?.light);
  const centres = [];

  plan.forEach((typeId, i) => {
    const type = data.homes.types[typeId];
    const r = type.radius;
    const area = (x, y) => {
      const tiles = [];
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (isFree(x + dx, y + dy)) tiles.push([x + dx, y + dy]);
      return tiles;
    };
    let spots = free.filter(([x, y]) => isFree(x, y)
      && chebyshev(x, y, start[0], start[1]) >= h.minDistanceFromStart
      && centres.every(([cx, cy]) => chebyshev(x, y, cx, cy) >= h.spacing)
      && area(x, y).length >= type.minOpen
      && (!type.darkOnly || !lit(x, y))
      // A blocking centre (campfire) needs open ground all round, so it never cuts a passage.
      && (!data.terrain[type.centre]?.blocksMove || DIRS_8.every(([dx, dy]) => isFree(x + dx, y + dy))));
    if (type.prefersNook) {
      const nooks = spots.filter(([x, y]) => isNook(grid, x, y));
      if (nooks.length) spots = nooks;
    }
    if (!spots.length) return;
    const [cx, cy] = rng.pick(spots);
    centres.push([cx, cy]);
    const home = { id: typeId, name: type.name, x: cx, y: cy, radius: r, regroupTurns: type.regroupTurns };
    const side = `${typeId}#${i}`;

    if (type.centre) { setCell(grid, cx, cy, type.centre); take(cx, cy); }
    if (type.barricades) wallIn(data, rng, grid, type.barricades, cx, cy, isFree, take, start);
    const near = () => area(cx, cy).sort((a, b) => chebyshev(a[0], a[1], cx, cy) - chebyshev(b[0], b[1], cx, cy));
    if (type.spread) {
      const tiles = near().filter(([x, y]) => !(x === cx && y === cy));
      for (let n = rng.range(type.spread.tiles); n > 0 && tiles.length; n--) {
        const [x, y] = tiles.splice(rng.int(0, Math.min(tiles.length - 1, 5)), 1)[0];
        setCell(grid, x, y, type.spread.terrain);
      }
    }
    // Humanoid camps plant a banner next to the fire (Eric). banner: true (the goblins') or the tribe's own banner terrain.
    if (type.banner) {
      const spot = near().find(([x, y]) => chebyshev(x, y, cx, cy) === 1);
      if (spot) { setCell(grid, spot[0], spot[1], type.banner === true ? 'banner' : type.banner); take(...spot); }
    }
    if (type.gold && rng.chance(type.gold.chance)) {
      const spot = near()[0];
      if (spot) { const gold = rng.range(type.gold.amount); out.loot.push({ x: spot[0], y: spot[1], gold, look: goldLook(data, gold, floor) }); take(...spot); }
    }
    if (type.chest && data.dungeon.chests && rng.chance(type.chest.chance)) {
      const ring = near().filter(([x, y]) => chebyshev(x, y, cx, cy) >= 2);
      const spot = ring.length ? rng.pick(ring) : null;
      if (spot) {
        setCell(grid, spot[0], spot[1], 'chest');
        out.chests.push(addExtras(rng, makeChest(rng, data, floor, spot[0], spot[1], data.treasure.chests.campFloorBonus), type.chest.extras));
        take(...spot);
      }
    }
    // Camp clutter (crates, barrels, junk) away from the fire.
    if (type.props) {
      const tiles = near().filter(([x, y]) => chebyshev(x, y, cx, cy) >= 2);
      for (const [x, y] of placeProps(data, rng, grid, type.props, tiles, start)) take(x, y);
    }
    if (type.bodies) {
      for (let n = rng.range(type.bodies.count); n > 0; n--) {
        const spot = rng.pick(near());
        if (spot) out.corpses.push({ x: spot[0], y: spot[1], type: rng.pick(type.bodies.types) });
      }
    }
    let n = 0;
    // A boss can add members to a home type for its run (the Warlord: Wolf Riders on floor 1).
    for (const member of [...type.members, ...(data.dungeon.homeMembersAdd?.[typeId] ?? [])]) {
      if ((member.minFloor ?? 1) > floor || floor > (member.maxFloor ?? Infinity) || (member.chance != null && !rng.chance(member.chance))) continue;
      const def = data.monsters.find((d) => d.id === member.id);
      for (let k = rng.range(member.count); k > 0; k--) {
        const tiles = near().filter(([x, y]) => (def.habitats ?? data.config.monsterHabitats.default)
          .includes(data.terrain[getCell(grid, x, y)]?.habitat ?? 'land'));
        if (!tiles.length) break;
        const [x, y] = tiles[rng.int(0, Math.min(tiles.length - 1, 6))];
        take(x, y);
        const m = makeMonster(def, `home${i}-${n++}`, x, y, data.config.monsterHabitats.default);
        Object.assign(m, { home, side });
        if (member.asleep && !m.def?.undead) m.asleep = true;
        out.monsters.push(m);
      }
    }
    // Roles (camp Shamans): some ordinary members get a role's trait, at most `max` per home.
    for (const role of type.roles ?? []) {
      if ((role.minFloor ?? 1) > (data.floorNumber ?? 1)) continue; // Eric 2027-01-01: camp Shamans from floor 2
      let given = 0;
      for (const m of out.monsters) {
        if (given >= role.max || m.side !== side || !role.monsters.includes(m.type) || m.roleTrait) continue;
        if (rng.chance(role.chance)) { m.roleTrait = role.trait; given++; }
      }
    }
  });
  return out;
}
