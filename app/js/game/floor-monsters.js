// Places a floor's monsters: weighted roster (with packs and minimum floors), spider webs,
// sleeping bears, the run's single wandering monstrosity, and on the last floor the boss lair.

import { hypot } from '../core/exact-math.js?v=0.20.32';
import { getCell, setCell, key, DIRS_8 } from './grid.js?v=0.20.32';
import { disguiseAsChest } from './treasure.js?v=0.20.32';
import { PLAYER } from './behaviour.js?v=0.20.32';
import { placeProps } from './floor-props.js?v=0.20.32';
import { isUndead, makeUndead } from './undead-profile.js?v=0.20.32';

export function makeMonster(def, id, x, y, habitats) {
  return {
    habitats: def.habitats ?? habitats,
    staysInHabitat: !!def.staysInHabitat,
    ignoresWebs: !!def.ignoresWebs,
    flies: (def.movement ?? []).includes('fly'), // flyers skip webs and floor traps
    phases: (def.movement ?? []).includes('phase'), // through walls (the Ghost)
    swims: (def.movement ?? []).includes('swim'), // swimmers cross deep water (the Crocodile)
    wades: (def.movement ?? []).includes('wade') || isUndead(def), // big creatures (and all undead) wade through deep water, slowly (wadeMoveEvery)
    leavesCorpse: def.death?.body !== false,
    group: def.group ?? null,
    tier: def.tier ?? null,
    id, type: def.id, x, y,
    hp: def.hp, maxHp: def.hp,
    aware: false, lastKnown: null,
    carries: def.carries ?? null,
    asleep: !!def.asleep && !isUndead(def), // the undead never sleep
    size: def.size ? def.size[0] : 1,
    moveEvery: def.moveEvery ?? 1, // 2 = moves every other turn (Mimic)
    opensDoors: !!def.opensDoors && !isUndead(def), // walks into a closed door to open it (the Keep); never the undead
  };
}

// A risen body's monster: the same creature at reduced health, named "Risen …" (text.json risenName).
// The Necromancer's risen (monster-casting.js makeRisen) and the shamblers on Necromancer runs.
// moveEvery (Eric 2027-01-01, config undeadRising.moveEvery): the risen shamble, moving every other turn
// like the Tombs' zombies, but attack every turn once beside you; never faster than the creature was.
export function risenDef(base, hpMult, nameFormat, moveEvery = 1) {
  const d = structuredClone(base);
  d.moveEvery = Math.max(base.moveEvery ?? 1, moveEvery);
  d.hp = Math.max(1, Math.round(base.hp * hpMult));
  d.name = nameFormat.replace('{monster}', base.name);
  d.baseName = base.name;
  makeUndead(d); // undead-profile.js: never bleeds, never flees, healing hurts it
  delete d.group;
  return d;
}

// Big creatures (size 2: 2×2, Eric 2026-12-20: "they only appear in large rooms") stand where their
// squares and a ring of one square all round are open ground, so never in a passage. Every monster on the
// floor is placed first (groups, homes, wanderers); then each big one not on such a spot moves to the
// nearest one (within 15 steps of open ground), or is left out. Bosses are left alone (their lair is
// made for them). No dice: the same floor always settles the same way. blocked: squares to keep clear.
export function settleBig(data, grid, monsters, blocked) {
  const t = (x, y) => data.terrain[getCell(grid, x, y)];
  const ground = (x, y) => !!t(x, y) && !t(x, y).blocksMove;
  for (const m of [...monsters]) {
    const s = m.size ?? 1;
    if (s < 2 || m.boss) continue;
    const others = new Set();
    for (const o of monsters) if (o !== m) for (let dy = 0; dy < (o.size ?? 1); dy++) for (let dx = 0; dx < (o.size ?? 1); dx++) others.add(key(o.x + dx, o.y + dy));
    const good = (ax, ay) => {
      for (let y = ay - 1; y <= ay + s; y++) for (let x = ax - 1; x <= ax + s; x++) if (!ground(x, y)) return false;
      for (let y = ay; y < ay + s; y++) {
        for (let x = ax; x < ax + s; x++) {
          if (others.has(key(x, y)) || blocked.has(key(x, y))) return false;
          if (!m.habitats.includes(t(x, y).habitat ?? 'land')) return false;
        }
      }
      return true;
    };
    if (good(m.x, m.y)) continue;
    let spot = null;
    const seen = new Set([key(m.x, m.y)]);
    let ring = [[m.x, m.y]];
    for (let step = 0; step < 15 && ring.length && !spot; step++) {
      const next = [];
      for (const [x, y] of ring) {
        for (const [dx, dy] of DIRS_8) {
          const nx = x + dx;
          const ny = y + dy;
          if (seen.has(key(nx, ny)) || !ground(nx, ny)) continue;
          seen.add(key(nx, ny));
          if (good(nx, ny)) { spot = [nx, ny]; break; }
          next.push([nx, ny]);
        }
        if (spot) break;
      }
      ring = next;
    }
    if (spot) [m.x, m.y] = spot;
    else monsters.splice(monsters.indexOf(m), 1);
  }
}

// data: { config, dungeon, monsters, roster, floorNumber, wanderingAllowed, totalFloors, risenName }
export function placeMonsters(data, rng, grid, open, distances, blocked) {
  const { config, monsters, dungeon } = data;
  const floor = data.floorNumber ?? 1;
  const count = new Map(); // per-floor limits (maxPerFloor), e.g. the rare Rat King
  const allowed = () => data.roster.filter((r) => (r.minFloor ?? 1) <= floor && (count.get(r.id) ?? 0) < (r.maxPerFloor ?? Infinity));
  const minDist = config.floors.minMonsterSpawnDistance;
  const candidates = open.filter(([x, y]) => (distances.get(key(x, y)) ?? 0) >= minDist && !blocked.has(key(x, y)));
  const used = new Set();
  const placed = [];
  let n = 0;
  const take = (x, y) => { used.add(key(x, y)); };
  const free = (x, y) => !used.has(key(x, y)) && candidates.some(([cx, cy]) => cx === x && cy === y);
  const defOf = (id) => monsters.find((m) => m.id === id);
  // Habitat: a land animal is never placed in water (and so on). spawnHabitats: where it starts,
  // if narrower than where it can go (Alligators start in the water).
  const habitatsOf = (def) => def.spawnHabitats ?? def.habitats ?? config.monsterHabitats.default;
  const fits = (def, x, y) => habitatsOf(def).includes(data.terrain[getCell(grid, x, y)]?.habitat ?? 'land');
  const make = (def, id, x, y) => makeMonster(def, id, x, y, config.monsterHabitats.default);

  // Homes (floor-homes.js) replace some random groups, so floors don't get more crowded.
  const groups = Math.max(1, rng.range(config.floors.monstersPerFloor) - (data.homeGroups ?? 0));
  // Free monsters (config floors.freeMonsters, Eric 2026-12-25: rats and bats): each group drawn as one,
  // and each group a rat nest or bat roost replaced, comes back below as one single monster.
  const freeIds = new Set(config.floors.freeMonsters ?? []);
  let singles = data.freeHomeGroups ?? 0;
  for (let i = 0; i < groups && candidates.length; i++) {
    let [x, y] = candidates.splice(rng.int(0, candidates.length - 1), 1)[0];
    if (used.has(key(x, y))) continue;
    const roster = allowed();
    if (!roster.length) break;
    const entry = rng.weighted(roster);
    count.set(entry.id, (count.get(entry.id) ?? 0) + 1);
    const def = defOf(entry.id);
    if (freeIds.has(entry.id)) singles += 1;
    if (!fits(def, x, y)) {
      const alt = candidates.findIndex(([cx, cy]) => !used.has(key(cx, cy)) && fits(def, cx, cy));
      if (alt < 0) continue;
      [x, y] = candidates.splice(alt, 1)[0];
    }
    take(x, y);
    placed.push(make(def, `m${n++}`, x, y));

    // Packs gather around the first one.
    const extra = entry.pack ? rng.range(entry.pack) - 1 : 0;
    for (let p = 0; p < extra; p++) {
      const spot = DIRS_8.map(([dx, dy]) => [x + dx, y + dy]).find(([px, py]) => free(px, py) && fits(def, px, py));
      if (!spot) break;
      take(spot[0], spot[1]);
      placed.push(make(def, `m${n++}`, spot[0], spot[1]));
    }

    // Leaders arrive with an escort (the Rat King's rats). escort.types: a mixed band, each one picked
    // by weight (the robber leaders).
    if (entry.escort) {
      const fixed = entry.escort.id ? defOf(entry.escort.id) : null;
      const head = placed.find((p) => p.x === x && p.y === y);
      const around = DIRS_8.map(([dx, dy]) => [x + dx, y + dy]).concat(DIRS_8.map(([dx, dy]) => [x + 2 * dx, y + 2 * dy]));
      let left = rng.range(entry.escort.count);
      for (const [ex, ey] of around) {
        if (!left) break;
        const escortDef = fixed ?? defOf(rng.weighted(entry.escort.types).id);
        if (!free(ex, ey) || !fits(escortDef, ex, ey)) continue;
        take(ex, ey);
        const f = make(escortDef, `m${n++}`, ex, ey);
        f.leader = head.id;
        placed.push(f);
        left -= 1;
      }
    }

    // Spiders spin webs around their lair.
    if (def.websAroundLair) {
      const webs = rng.range(def.websAroundLair);
      const around = DIRS_8.map(([dx, dy]) => [x + dx, y + dy]).filter(([wx, wy]) => getCell(grid, wx, wy) === 'floor');
      for (let w = 0; w < webs && around.length; w++) {
        const [wx, wy] = around.splice(rng.int(0, around.length - 1), 1)[0];
        setCell(grid, wx, wy, 'web');
      }
    }
  }

  // The singles: one monster each, never a pack, a leader with an escort, or a free one. Each goes on the
  // best of a few random spots: the one farthest from every monster placed so far, so they fill the
  // empty parts of the floor.
  for (let i = 0; i < singles; i++) {
    const pool = allowed().filter((r) => !freeIds.has(r.id) && !r.escort);
    if (!pool.length) break;
    const entry = rng.weighted(pool);
    const def = defOf(entry.id);
    const open = candidates.filter(([x, y]) => !used.has(key(x, y)) && fits(def, x, y));
    if (!open.length) continue;
    let best = null; let bestGap = -1;
    for (let t = 0; t < 4; t++) {
      const [x, y] = open[rng.int(0, open.length - 1)];
      let gap = Infinity;
      for (const m of placed) gap = Math.min(gap, Math.max(Math.abs(m.x - x), Math.abs(m.y - y)));
      if (gap > bestGap) { best = [x, y]; bestGap = gap; }
    }
    count.set(entry.id, (count.get(entry.id) ?? 0) + 1);
    take(best[0], best[1]);
    placed.push(make(def, `m${n++}`, best[0], best[1]));
  }

  // At most one wandering monstrosity per run.
  let wandering = null;
  if (data.wanderingAllowed && dungeon.wanderingMonstrosities?.length && rng.chance(dungeon.wanderingChancePerFloor)) {
    const def = defOf(rng.pick(dungeon.wanderingMonstrosities));
    const spot = candidates.find(([x, y]) => !used.has(key(x, y)) && fits(def, x, y));
    if (spot) {
      const m = make(def, `w${n++}`, spot[0], spot[1]);
      m.wandering = true; // the run's wandering monster (drops.js)
      if (def.disguise) disguiseAsChest(rng, data, m, data.floorNumber ?? 1); // Mimics look like a chest from this floor (Eric)
      placed.push(m);
      wandering = def.id;
    }
  }
  // Shamblers (Necromancer runs, bosses.json shape.shamblers): risen with no master, wandering the
  // floors above the lair. They hunt only you and leave no body.
  const sh = dungeon.boss?.shape?.shamblers;
  if (sh && data.risenName && floor >= (sh.minFloor ?? 1) && floor < (data.totalFloors ?? Infinity)) {
    for (let i = rng.range(sh.count); i > 0; i--) {
      const def = risenDef(defOf(rng.weighted(sh.types).id), sh.hpMult, data.risenName, data.risenMoveEvery);
      def.wanders = true; // drifts about when it hasn't found you (monster-ai.js)
      const spots = candidates.filter(([x, y]) => !used.has(key(x, y)) && fits(def, x, y));
      if (!spots.length) break;
      const [x, y] = spots[rng.int(0, spots.length - 1)];
      take(x, y);
      const m = make(def, `s${n++}`, x, y);
      Object.assign(m, { def, side: 'shamblers', foe: PLAYER, leavesCorpse: false, carries: null, risen: true });
      placed.push(m);
    }
  }
  return { monsters: placed, wandering };
}

// Carves the boss lair around (cx, cy): floor, braziers in the corners, oil patches, and the boss.
export function buildLair(data, rng, grid, cx, cy) {
  const setup = data.dungeon.boss; // which monster is the boss, and its lair (dungeon file)
  const boss = data.monsters.find((m) => m.id === setup.monster);
  const { width, height, braziers, oilPatches } = setup.lair;
  const x0 = Math.max(1, Math.min(grid.width - 1 - width, cx - Math.floor(width / 2)));
  const y0 = Math.max(1, Math.min(grid.height - 1 - height, cy - Math.floor(height / 2)));
  const room = { x0, y0, x1: x0 + width - 1, y1: y0 + height - 1 };
  for (let y = room.y0; y <= room.y1; y++) for (let x = room.x0; x <= room.x1; x++) setCell(grid, x, y, 'floor');

  const corners = [[room.x0 + 1, room.y0 + 1], [room.x1 - 1, room.y0 + 1], [room.x0 + 1, room.y1 - 1], [room.x1 - 1, room.y1 - 1]];
  corners.slice(0, braziers).forEach(([x, y]) => setCell(grid, x, y, 'brazier'));
  // Now and then one lies toppled, just embers (terrain.json brazier.lairToppled). Its own stream.
  const toppled = data.terrain?.brazier?.lairToppled;
  if (braziers > 0 && toppled) {
    const tr = rng.fork('toppled');
    if (tr.chance(toppled.chance)) setCell(grid, ...corners[tr.int(0, Math.min(braziers, corners.length) - 1)], toppled.into);
  }

  const bx = Math.floor((room.x0 + room.x1) / 2) - 1;
  const by = Math.floor((room.y0 + room.y1) / 2) - 1;
  const mx = (room.x0 + room.x1) / 2;
  const my = (room.y0 + room.y1) / 2;
  // A pool (the Crocodile): rings by distance from the centre, deepest in the middle. Braziers stay.
  if (setup.lair.pool) {
    const rings = setup.lair.pool.rings;
    for (let y = room.y0; y <= room.y1; y++) {
      for (let x = room.x0; x <= room.x1; x++) {
        const ring = Math.round(hypot((x - mx) / (width / 2), (y - my) / (height / 2)) * rings.length);
        if (ring < rings.length && getCell(grid, x, y) === 'floor') setCell(grid, x, y, rings[ring]);
      }
    }
  }
  // Channels (the Fell Wizard): stripes of water right across the room, lair.channels.rows squares above
  // and below the middle (Eric 2026-12-19: water and lightning should be dangerous). Braziers stay.
  for (const dy of setup.lair.channels?.rows ?? []) {
    const y = Math.round(my) + dy;
    for (let x = room.x0; x <= room.x1; x++) if (getCell(grid, x, y) === 'floor') setCell(grid, x, y, setup.lair.channels.terrain);
  }
  // Rock pillars (the Ogre): cover from its boulders, either side of the middle.
  const pillarSpots = [[-2, 0], [2, 0], [0, -2], [0, 2]];
  pillarSpots.slice(0, setup.lair.pillars ?? 0).forEach(([dx, dy]) => {
    const x = Math.round(mx) + dx;
    const y = Math.round(my) + dy;
    if (getCell(grid, x, y) === 'floor') setCell(grid, x, y, 'pillar');
  });
  for (let i = 0; i < oilPatches; i++) {
    let x = rng.int(room.x0 + 1, room.x1 - 1);
    let y = rng.int(room.y0 + 1, room.y1 - 1);
    for (let t = 0; t < 3; t++) {
      if (getCell(grid, x, y) === 'floor' && !(x >= bx && x <= bx + 1 && y >= by && y <= by + 1)) setCell(grid, x, y, 'oil');
      const [dx, dy] = rng.pick(DIRS_8);
      x = Math.max(room.x0, Math.min(room.x1, x + dx));
      y = Math.max(room.y0, Math.min(room.y1, y + dy));
    }
  }
  // Water bosses wait in the middle of their pool; the rest a step up and left of it.
  const [px, py] = setup.lair.pool ? [Math.round(mx), Math.round(my)] : [bx, by];
  const troll = makeMonster(boss, 'boss', px, py, data.config.monsterHabitats.default);
  if (boss.disguise === 'statue') Object.assign(troll, { disguised: true, disguisedAs: 'statue', statueLook: boss.statueLook }); // the Gargoyle Guardian: looks like its lair's statues
  // 'room' keeps it in its lair; 'chase' lets it hunt you anywhere; 'lockIn' seals the lair instead (game.js).
  if (setup.leash === 'room' || setup.roomBound) troll.room = room;
  troll.promoteTo = setup.tier ?? 'boss'; // promotion.js turns it into a named boss
  troll.boss = true;
  // A big boss (its size: the Sprite Picker's, else bosses.json size: [2, 2]) stands on (px, py) and the
  // squares right and below; keep them clear. A boss set to 1 square stays 1 even if its kind is bigger.
  if (setup.size) troll.size = setup.size[0];
  if (troll.size > 1) {
    for (let y = py; y < py + troll.size; y++) for (let x = px; x < px + troll.size; x++) if (getCell(grid, x, y) !== 'floor' && !setup.lair.pool) setCell(grid, x, y, 'floor');
  }
  troll.den = [px, py]; // where it goes back to when it loses you (monster-ai.js)
  if (setup.bossBase) troll.bossBase = setup.bossBase; // boss-only stats (promotion.js)
  if (setup.bossTrait) troll.bossTrait = setup.bossTrait; // a set trait instead of a rolled one (the Warlord: Unyielding)
  // Prey: bodies lying about the lair (the Bear's den, the Gloomcrawler's heap).
  const corpses = [];
  const prey = setup.lair.prey;
  if (prey) {
    const free = [];
    for (let y = room.y0; y <= room.y1; y++) {
      for (let x = room.x0; x <= room.x1; x++) if (getCell(grid, x, y) === 'floor' && Math.max(Math.abs(x - px), Math.abs(y - py)) > 1) free.push([x, y]);
    }
    for (let i = rng.range(prey.count); i > 0 && free.length; i--) {
      const [x, y] = free.splice(rng.int(0, free.length - 1), 1)[0];
      corpses.push({ x, y, type: rng.weighted(prey.types).id });
    }
  }
  // Clutter on the lair floor (lair.decor: the Necromancer's bone piles, the Brood Mother's cocoons), away
  // from where the boss waits. One that blocks the way is left out if it would cut anything off.
  // d.inner: only off the lair's edge squares (the Basilisk's statues stand out in the room, as cover).
  for (const d of setup.lair.decor ?? []) {
    const spots = [];
    const edge = (x, y) => d.inner && (x <= room.x0 + 1 || x >= room.x1 - 1 || y <= room.y0 + 1 || y >= room.y1 - 1);
    for (let y = room.y0; y <= room.y1; y++) {
      for (let x = room.x0; x <= room.x1; x++) if (getCell(grid, x, y) === 'floor' && !edge(x, y) && Math.max(Math.abs(x - px), Math.abs(y - py)) > 1) spots.push([x, y]);
    }
    placeProps(data, rng, grid, { count: d.count, types: [{ id: d.terrain, weight: 1 }] }, spots, [px, py]);
  }
  // lair.bossAmong (the Gargoyle Guardian, Eric 2026-12-22: a statue among statues): the boss stands
  // in place of one of that decor, picked at random, so where it waits gives nothing away.
  if (setup.lair.bossAmong) {
    const among = [];
    for (let y = room.y0; y <= room.y1; y++) for (let x = room.x0; x <= room.x1; x++) if (getCell(grid, x, y) === setup.lair.bossAmong) among.push([x, y]);
    if (among.length) {
      const [sx, sy] = rng.pick(among);
      setCell(grid, sx, sy, 'floor');
      Object.assign(troll, { x: sx, y: sy, den: [sx, sy] });
    }
  }
  return { room, boss: troll, corpses };
}
