// Monster behavior. Detection radius = player Glow × 2 + armor Noise (docs/balance.md §1);
// monsters need line of sight. Behaviors come from monsters.json:
//   sleeper (bear) · erratic + flees bright light (bat) · ranged (slinger) · webShot (spider)
//   disguised (mimic) · light-averse idling (rats, spiders) · roomBound bosses (troll, 2×2)
// Returns events for game.js to resolve: notice, attack, ranged, web, wake, reveal.

import { key, DIRS_8, getCell } from './grid.js?v=0.7.2';
import { findPath } from './pathing.js?v=0.7.2';
import { canEnter, isDangerous } from './movement.js?v=0.7.2';
import { distanceTo, occupies, sizeOf, monsterAt } from './creatures.js?v=0.7.2';
import { trapAt } from './traps.js?v=0.7.2';
import { findPrey, feed, findFood, livingNeighbour } from './hunting.js?v=0.7.2';

const isPassable = canEnter;

function playerOn(state, x, y) {
  return state.player.x === x && state.player.y === y;
}

function blockedFor(state, self, x, y) {
  if (playerOn(state, x, y)) return true;
  return state.monsters.some((m) => m !== self && m.hp > 0 && occupies(m, x, y));
}

function inRoom(room, x, y) {
  return x >= room.x0 && x <= room.x1 && y >= room.y0 && y <= room.y1;
}

// Can this creature stand with its top-left at (x, y)?
function fits(state, m, x, y) {
  const s = sizeOf(m);
  for (let dy = 0; dy < s; dy++) {
    for (let dx = 0; dx < s; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (!canEnter(state, tx, ty) || blockedFor(state, m, tx, ty)) return false;
      if (m.room && !inRoom(m.room, tx, ty)) return false;
    }
  }
  return true;
}

function moveTo(state, m, x, y) {
  m.x = x;
  m.y = y;
  const cell = state.grid.cells[y * state.grid.width + x];
  m.held = m.ignoresWebs && cell === 'web' ? 0 : state.terrain[cell].holdsTurns ?? 0;
  m.heldBy = m.held ? cell : null;
}

function stepToward(state, m, tx, ty) {
  if (sizeOf(m) > 1) { stepBig(state, m, tx, ty); return; }
  const isGoal = (x, y) => x === tx && y === ty;
  // Some creatures never leave their habitat, even on the hunt (spiders won't cross water).
  const home = (x, y) => !m.staysInHabitat || m.habitats.includes(state.terrain[getCell(state.grid, x, y)]?.habitat ?? 'land');
  const open = (x, y) => canEnter(state, x, y) && (isGoal(x, y) || fits(state, m, x, y)) && home(x, y);
  // Prefer a route around fire (and, for goblins, their own traps); walk through only if there is no other way.
  const avoid = (x, y) => isDangerous(state, x, y) || (m.knowsTraps && !!trapAt(state, x, y));
  let path = findPath(m.x, m.y, tx, ty, (x, y) => open(x, y) && !avoid(x, y));
  if (!path.length) path = findPath(m.x, m.y, tx, ty, open);
  if (!path.length && m.staysInHabitat) { // can't reach you: come as close as it can and wait at the edge
    const closer = DIRS_8.map(([dx, dy]) => [m.x + dx, m.y + dy])
      .filter(([x, y]) => open(x, y) && distanceTo({ ...m, x, y }, tx, ty) < distanceTo(m, tx, ty))
      .sort((a, b) => distanceTo({ ...m, x: a[0], y: a[1] }, tx, ty) - distanceTo({ ...m, x: b[0], y: b[1] }, tx, ty));
    if (closer.length) moveTo(state, m, closer[0][0], closer[0][1]);
    return;
  }
  if (!path.length) return;
  const [nx, ny] = path[0];
  if (fits(state, m, nx, ny)) moveTo(state, m, nx, ny);
}

// Big creatures take the single step that brings them closest to the target.
function stepBig(state, m, tx, ty) {
  let best = null;
  let bestDist = distanceTo(m, tx, ty);
  for (const [dx, dy] of DIRS_8) {
    if (!fits(state, m, m.x + dx, m.y + dy)) continue;
    const d = distanceTo({ ...m, x: m.x + dx, y: m.y + dy }, tx, ty);
    if (d < bestDist) { bestDist = d; best = [m.x + dx, m.y + dy]; }
  }
  if (best) moveTo(state, m, best[0], best[1]);
}

const brightnessAt = (state, x, y) => state.light?.get(key(x, y))?.brightness ?? 0;

function stepAwayFromLight(state, m, rng) {
  const here = brightnessAt(state, m.x, m.y);
  const options = DIRS_8.map(([dx, dy]) => [m.x + dx, m.y + dy])
    .filter(([x, y]) => fits(state, m, x, y) && brightnessAt(state, x, y) < here);
  if (options.length) { const [x, y] = rng.pick(options); moveTo(state, m, x, y); }
}

// Breaking free of a web tears it (each web catches one creature).
export function tearFree(state, x, y) {
  const cell = getCell(state.grid, x, y);
  if (state.terrain[cell]?.tearsWhenFree) state.grid.cells[y * state.grid.width + x] = state.terrain[cell].burnsTo ?? 'floor';
}

function randomStep(state, m, rng) {
  const options = DIRS_8.map(([dx, dy]) => [m.x + dx, m.y + dy])
    .filter(([x, y]) => fits(state, m, x, y) && !(m.knowsTraps && trapAt(state, x, y))
      && (!m.habitats || m.habitats.includes(state.terrain[getCell(state.grid, x, y)]?.habitat ?? 'land')));
  if (options.length) { const [x, y] = rng.pick(options); moveTo(state, m, x, y); }
}

function scavengerTurn(state, m, def, vision, rng, dist, events) {
  if (feed(m, def)) {
    if (dist === 1) events.push({ type: 'attack', monster: m });
    return events;
  }
  if (dist === 1) { events.push({ type: 'attack', monster: m }); return events; }
  const foe = m.foe ? state.monsters.find((o) => o.id === m.foe && o.hp > 0) : null;
  const neighbour = foe && distanceTo(m, foe.x, foe.y) === 1 ? foe : livingNeighbour(state, m);
  if (neighbour) { events.push({ type: 'maul', monster: m, target: neighbour }); return events; }
  if (foe && distanceTo(m, foe.x, foe.y) <= 6) { stepToward(state, m, foe.x, foe.y); return events; }
  const food = findFood(state, m, def, vision);
  if (food) {
    if (distanceTo(m, food.x, food.y) <= 1) events.push({ type: 'eat', monster: m, corpse: food });
    else stepToward(state, m, food.x, food.y);
    return events;
  }
  randomStep(state, m, rng); // wanders, sniffing
  return events;
}

export function runMonsterTurn(state, m, vision, def, rng) {
  const events = [];
  if (m.cooldown > 0) m.cooldown -= 1;
  if (m.held > 0) {
    m.held -= 1;
    if (m.held === 0) tearFree(state, m.x, m.y);
    return events;
  }
  const { player } = state;
  const dist = distanceTo(m, player.x, player.y);

  // Mimic: an item on the floor until you're next to it.
  if (m.disguised) {
    if (dist === 1) {
      m.disguised = false;
      m.aware = true;
      m.lastKnown = [player.x, player.y];
      events.push({ type: 'reveal', monster: m });
    }
    return events;
  }

  // Sleeping bear: wakes when your light reaches it or you get close.
  if (m.asleep) {
    const lit = state.visible?.has(key(m.x, m.y)) && brightnessAt(state, m.x, m.y) > 0;
    if (lit || dist <= (def.wakeNoiseRadius ?? 2) + (player.stats.noise ?? 0)) {
      m.asleep = false;
      m.aware = true;
      m.lastKnown = [player.x, player.y];
      events.push({ type: 'wake', monster: m });
    }
    return events;
  }

  // Scavengers (the Gloomcrawler) don't hunt: they bite what's right next to them, fight back,
  // and otherwise go for carrion. Hurting one (m.provoked) makes it hunt you like anything else.
  if (def.scavenger && !m.provoked) return scavengerTurn(state, m, def, vision, rng, dist, events);

  // Big creatures sense you anywhere in their lair.
  const sees = vision.canSee(m.x, m.y, player.x, player.y, player.detection)
    || (m.room && inRoom(m.room, player.x, player.y))
    || (m.darkVision && dist <= m.darkVision.radius && vision.canSee(m.x, m.y, player.x, player.y, m.darkVision.radius));
  if (sees) {
    if (!m.aware) events.push({ type: 'notice', monster: m });
    m.aware = true;
    m.lastKnown = [player.x, player.y];
  }

  // Feeding: stays put and eats, but still bites you if you're right there.
  if (feed(m, def)) {
    if (m.aware && dist === 1) events.push({ type: 'attack', monster: m });
    return events;
  }

  // Hunting other monsters: goes for its prey if that's nearer than you (or it hasn't noticed you).
  const prey = (def.hunts || def.huntsWhenWounded || m.foe) ? findPrey(state, m, def, vision) : null;
  if (prey && (!m.aware || distanceTo(m, prey.x, prey.y) < dist)) {
    if (distanceTo(m, prey.x, prey.y) === 1) events.push({ type: 'maul', monster: m, target: prey });
    else stepToward(state, m, prey.x, prey.y);
    return events;
  }

  // Wounded monsters go for a body they'd eat, if it's nearer than you.
  const food = findFood(state, m, def, vision);
  if (food && (!m.aware || distanceTo(m, food.x, food.y) < dist)) {
    if (distanceTo(m, food.x, food.y) <= 1) events.push({ type: 'eat', monster: m, corpse: food });
    else stepToward(state, m, food.x, food.y);
    return events;
  }

  if (!m.aware) {
    // Light-averse creatures drift out of the light while they're idle.
    if (def.light === 'averse' && brightnessAt(state, m.x, m.y) > 0.3) stepAwayFromLight(state, m, rng);
    return events;
  }

  if (dist === 1) { events.push({ type: 'attack', monster: m }); return events; }

  // Bats: flee bright light, and flutter about.
  if (def.fleesBrightLight && brightnessAt(state, m.x, m.y) >= def.fleeBrightness) {
    stepAwayFromLight(state, m, rng);
    return events;
  }
  if (def.erraticChance && rng.chance(def.erraticChance)) { randomStep(state, m, rng); return events; }

  // Ranged attackers and web-spitters act from a distance when they can see you.
  const reach = Math.max(def.range ?? 0, def.webShot?.range ?? 0);
  const inSight = reach > 0 && vision.canSee(m.x, m.y, player.x, player.y, reach);
  if (def.behavior === 'ranged' && inSight && dist <= def.range) {
    events.push({ type: 'ranged', monster: m });
    return events;
  }
  if (def.webShot && inSight && dist <= def.webShot.range && !m.cooldown && !player.held) {
    m.cooldown = def.webShot.cooldown;
    events.push({ type: 'web', monster: m });
    return events;
  }

  const [tx, ty] = m.lastKnown;
  if (occupies(m, tx, ty) && !sees) {
    m.aware = false; // lost the trail
    m.lastKnown = null;
    return events;
  }
  stepToward(state, m, tx, ty);
  return events;
}

export { isPassable, key, monsterAt };
