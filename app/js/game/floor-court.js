// A court boss's camp (Boss Plan: the Goblin Warlord, the Brood Mother). Built inside the lair after
// buildLair(): a campfire in the middle, a banner, chests, clutter (egg sacs), the court itself, and
// a spread of terrain over what floor is left (the Brood Mother's webs). Court members
// share the boss's side (they defend each other) and call the lair home (broken ones run back
// there). The boss leads them: his 'group' (bosses.json bossBase) recruits them on his first turn.
// Settings: bosses.json lair.court.

import { getCell, setCell, chebyshev } from './grid.js?v=0.19.97';
import { makeMonster } from './floor-monsters.js?v=0.19.97';
import { makeChest, addExtras } from './floor-chests.js?v=0.19.97';
import { placeProps } from './floor-props.js?v=0.19.97';
import { traitAllowedOn } from './promotion.js?v=0.19.97';

// lair: { room, boss } from buildLair. Returns { monsters, chests }.
// How much of a court turns up on this floor (bosses.json court.sizeByFloor: [[floor, share], ...],
// straight lines between the points; before the first and after the last, their share).
// No list: the whole court.
function courtShare(points, floor) {
  if (!points?.length) return 1;
  if (floor <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [f1, s1] = points[i];
    const [f0, s0] = points[i - 1];
    if (floor <= f1) return s0 + ((s1 - s0) * (floor - f0)) / (f1 - f0);
  }
  return points[points.length - 1][1];
}

export function placeCourt(data, rng, grid, lair) {
  const court = data.dungeon.boss?.lair?.court;
  const out = { monsters: [], chests: [] };
  if (!court) return out;
  const { room, boss } = lair;
  const floor = data.floorNumber ?? 1;
  const cx = Math.round((room.x0 + room.x1) / 2);
  const cy = Math.round((room.y0 + room.y1) / 2);
  const used = new Set();
  for (let y = boss.y; y < boss.y + (boss.size ?? 1); y++) for (let x = boss.x; x < boss.x + (boss.size ?? 1); x++) used.add(`${x},${y}`); // a 2×2 boss's squares
  const free = () => {
    const tiles = [];
    for (let y = room.y0; y <= room.y1; y++) {
      for (let x = room.x0; x <= room.x1; x++) {
        if (getCell(grid, x, y) === 'floor' && !used.has(`${x},${y}`)) tiles.push([x, y]);
      }
    }
    return tiles.sort((a, b) => chebyshev(a[0], a[1], cx, cy) - chebyshev(b[0], b[1], cx, cy));
  };
  const put = (x, y, terrain) => { setCell(grid, x, y, terrain); used.add(`${x},${y}`); };

  if (court.centre) put(cx, cy, court.centre);
  if (court.banner) {
    const spot = free().find(([x, y]) => chebyshev(x, y, cx, cy) === 1);
    if (spot) put(...spot, court.banner === true ? 'banner' : court.banner); // a terrain id: the ratling banner
  }
  // Chests at the edge of the camp, away from the fire.
  const chests = data.dungeon.chests;
  for (let n = chests ? rng.range(court.chests ?? [0, 0]) : 0; n > 0; n--) {
    const ring = free().filter(([x, y]) => chebyshev(x, y, cx, cy) >= 3);
    if (!ring.length) break;
    const [x, y] = rng.pick(ring);
    put(x, y, 'chest');
    out.chests.push(addExtras(rng, makeChest(rng, data, floor, x, y, data.treasure.chests.campFloorBonus), court.chestExtras));
  }
  // Clutter (crates and barrels, egg sacs) away from the middle; never walls anything off.
  if (court.props) {
    const tiles = free().filter(([x, y]) => chebyshev(x, y, cx, cy) >= 2);
    for (const [x, y] of placeProps(data, rng, grid, court.props, tiles, [boss.x, boss.y])) used.add(`${x},${y}`);
  }

  const home = { id: 'court', name: court.name, x: cx, y: cy, radius: court.radius, regroupTurns: court.regroupTurns };
  boss.side = court.side;
  let n = 0;
  const share = courtShare(court.sizeByFloor, floor);
  for (const member of court.members) {
    if ((member.minFloor ?? 1) > floor || (member.chance != null && !rng.chance(member.chance))) continue;
    const def = data.monsters.find((d) => d.id === member.id);
    if (!def) continue;
    const rolled = rng.range(member.count);
    const count = member.always || share >= 1 ? rolled : Math.floor(rolled * share + rng.next()); // 2.5 -> 2 or 3
    for (let k = count; k > 0; k--) {
      // far: at the back of the camp (the Drummer), else near the fire.
      const tiles = member.far ? free().filter(([x, y]) => chebyshev(x, y, cx, cy) >= 3).reverse() : free();
      if (!tiles.length) break;
      const [x, y] = tiles[rng.int(0, Math.min(tiles.length - 1, 8))];
      used.add(`${x},${y}`);
      const m = makeMonster(def, `court-${n++}`, x, y, data.config.monsterHabitats.default);
      Object.assign(m, { home, side: court.side });
      out.monsters.push(m);
    }
  }
  // Champions (the Rat Lord's; Eric 2026-12-19: 3-4 champions, each different): extra members, each
  // made a champion with its own trait from court.champions.traits (promotion.js promoteFloor).
  const ch = court.champions;
  if (ch) {
    const traits = ch.traits.filter((id) => traitAllowedOn(data.promotions?.traits?.[id], floor)); // no Draining before floor 4
    for (let k = rng.range(ch.count); k > 0 && traits.length; k--) {
      const id = rng.pick(ch.monsters);
      const def = data.monsters.find((d) => d.id === id);
      const tiles = free();
      if (!def || !tiles.length) break;
      const [x, y] = tiles[rng.int(0, Math.min(tiles.length - 1, 8))];
      used.add(`${x},${y}`);
      const m = makeMonster(def, `court-${n++}`, x, y, data.config.monsterHabitats.default);
      Object.assign(m, { home, side: court.side, championTrait: traits.splice(rng.int(0, traits.length - 1), 1)[0] });
      out.monsters.push(m);
    }
    // Only his chosen champions: the floor's random champion rolls skip this court (each one different).
    for (const m of out.monsters) m.noRandomPromo = true;
  }
  // Roles (Shamans): some ordinary members get a role's trait, at most `max`.
  for (const role of court.roles ?? []) {
    let given = 0;
    for (const m of out.monsters) {
      if (given >= role.max || !role.monsters.includes(m.type) || m.roleTrait) continue;
      if (rng.chance(role.chance)) { m.roleTrait = role.trait; given++; }
    }
  }
  // Spread (webs): on open floor nobody stands on.
  if (court.spread && data.terrain[court.spread.terrain]) {
    for (const m of out.monsters) used.add(`${m.x},${m.y}`);
    const tiles = free();
    for (let k = rng.range(court.spread.tiles); k > 0 && tiles.length; k--) {
      const [x, y] = tiles.splice(rng.int(0, tiles.length - 1), 1)[0];
      setCell(grid, x, y, court.spread.terrain);
    }
  }
  return out;
}
