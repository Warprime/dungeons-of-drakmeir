// Monster behavior. Detection radius = player Glow × 2 + armor Noise (docs/balance.md §1);
// monsters need line of sight to see you. How they treat everything else comes from
// behaviour.js (stances, data/factions.json). Special behaviours from monsters.json:
//   sleeper (bear) · erratic + flees bright light (bat) · ranged (slinger) · webShot (spider)
//   disguised (mimic, ambush) · leaders (rat king) · morale (goblins) · scavengers (eatsCorpses)
// Returns events for game.js to resolve: notice, attack, ranged, web, wake, reveal, maul, eat, flee.

import { pinTurn } from './ranger.js?v=0.20.38';
import { key, DIRS_8, getCell } from './grid.js?v=0.20.38';
import { findPath } from './pathing.js?v=0.20.38';
import { canEnter, isDangerous, depthAt, isDeepWater } from './movement.js?v=0.20.38';
import { distanceTo, occupies, sizeOf, monsterAt, tilesOf, nearestTile } from './creatures.js?v=0.20.38';
import { hypot } from '../core/exact-math.js?v=0.20.38';
import { trapAt } from './traps.js?v=0.20.38';
import { isUndead } from './undead-profile.js?v=0.20.38';
import { leaveTrail } from './poison.js?v=0.20.38';
import { feed, findFood } from './hunting.js?v=0.20.38';
import { chooseCast, chooseBlink, supportActions, tickCasting } from './monster-casting.js?v=0.20.38';
import { breathTurn } from './breath.js?v=0.20.38';
import { PLAYER, stanceToward, isHostile, chases, isWounded, perceive, recruit, leaderOf, tickStatus } from './behaviour.js?v=0.20.38';
import { holdOn, clearHolds } from './holds.js?v=0.20.38';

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

// The squares taken by you and every other living monster, for a path search: the same answer as
// blockedFor, without going through every monster at every square the search looks at.
function takenFor(state, self) {
  const taken = new Set([key(state.player.x, state.player.y)]);
  for (const m of state.monsters) {
    if (m === self || m.hp <= 0) continue;
    const s = sizeOf(m);
    for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) taken.add(key(m.x + dx, m.y + dy));
  }
  return taken;
}

// Can this creature stand with its top-left at (x, y)? taken: takenFor, while nothing moves.
function fits(state, m, x, y, taken = null) {
  const s = sizeOf(m);
  for (let dy = 0; dy < s; dy++) {
    for (let dx = 0; dx < s; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (!canEnter(state, tx, ty, m) || (taken ? taken.has(key(tx, ty)) : blockedFor(state, m, tx, ty))) return false;
      if (m.room && !inRoom(m.room, tx, ty)) return false;
    }
  }
  return true;
}

// Flyers pass over open webs; a web strung against a wall reaches high enough to catch them.
function webHolds(state, m, x, y, cell) {
  const t = state.terrain[cell];
  if (!t?.holdsTurns) return false;
  if (cell === 'web' && m.ignoresWebs) return false;
  if (!m.flies) return true;
  return !!t.catchesFlyersNearWalls && [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .some(([dx, dy]) => state.terrain[getCell(state.grid, x + dx, y + dy)]?.blocksMove);
}

function moveTo(state, m, x, y) {
  if (m.legsResting) return; // slow monsters move every other turn (they still bite)
  // A closed door (the Keep): opening it is the turn; it stays where it is (as you do).
  const door = state.terrain[getCell(state.grid, x, y)];
  if (door?.opensTo) {
    if (x !== m.x) m.faceX = Math.sign(x - m.x);
    state.grid.cells[y * state.grid.width + x] = door.opensTo;
    (state.doorEvents ??= []).push([x, y]); // game.js tells you if you saw it
    return;
  }
  if (x !== m.x) m.faceX = Math.sign(x - m.x); // which way it faces (left/right): the way it last stepped
  leaveTrail(state, m.def ?? state.rules.defs.get(m.type), m.x, m.y); // a slime's poison trail (poison.js)
  m.x = x;
  m.y = y;
  // Caught by a web on any square it now covers (a 2×2 creature: the first one found).
  // Who can't be kept (ghosts, slimes, big creatures, the Fire Drake) goes through, or tears or burns it away (holds.js).
  const [wx, wy, cell] = tilesOf(m).map(([tx, ty]) => [tx, ty, state.grid.cells[ty * state.grid.width + tx]]).find(([tx, ty, c]) => webHolds(state, m, tx, ty, c)) ?? [x, y, null];
  const hold = cell ? holdOn(state, m, state.terrain[cell].holdsTurns ?? 0) : { turns: 0, clears: false };
  if (hold.clears) clearHolds(state, m);
  m.held = hold.turns;
  m.heldBy = m.held ? cell : null;
  if (m.held) m.heldAt = [wx, wy];
}

// keepDry: a wader with a throw (the Ogre) won't step from dry ground into deep water while you're in range.
// vision (only when it is hunting you): if it can't get to you at all, it hides from you (hideFrom).
function stepToward(state, m, tx, ty, keepDry = false, vision = null) {
  if (m.legsResting) return; // it couldn't take the step this turn anyway (moveTo): skip the path search
  if (sizeOf(m) > 1) { stepBig(state, m, tx, ty, vision); return; }
  const isGoal = (x, y) => x === tx && y === ty;
  // Some creatures never leave their habitat, even on the hunt (spiders won't cross water).
  const dryNow = keepDry && !inDeepWater(state, m);
  const home = (x, y) => (!m.staysInHabitat || m.habitats.includes(state.terrain[getCell(state.grid, x, y)]?.habitat ?? 'land'))
    && !(dryNow && isDeepWater(state, x, y));
  const taken = takenFor(state, m);
  const open = (x, y) => canEnter(state, x, y, m) && (isGoal(x, y) || fits(state, m, x, y, taken)) && home(x, y);
  // Prefer a route around fire (and, for goblins, their own traps); walk through only if there is no other way.
  // The undead, risen ones too, don't care (Eric 2026-12-24: dumb, no self-preservation): fire is just floor.
  const fearless = isUndead(m.def ?? state.rules.defs.get(m.type));
  const avoid = (x, y) => (!fearless && isDangerous(state, x, y)) || (m.knowsTraps && !!trapAt(state, x, y));
  let path = findPath(m.x, m.y, tx, ty, (x, y) => open(x, y) && !avoid(x, y));
  if (!path.length) path = findPath(m.x, m.y, tx, ty, open);
  // No way to you at all, even if nothing stood in the way (you're past water it won't cross): it hides.
  if (!path.length && vision && !dryNow && !findPath(m.x, m.y, tx, ty, (x, y) => canEnter(state, x, y, m) && (isGoal(x, y) || fits(state, m, x, y, NOBODY)) && home(x, y)).length) {
    hideFrom(state, m, vision);
    return;
  }
  if (!path.length && (m.staysInHabitat || dryNow)) { // can't reach you: come as close as it can and wait at the edge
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

// A creature that never leaves its habitat (spiders stay on dry ground): every square it would cover.
const inHabitat = (state, m, x, y) => !m.staysInHabitat
  || tilesOf({ ...m, x, y }).every(([tx, ty]) => m.habitats.includes(state.terrain[getCell(state.grid, tx, ty)]?.habitat ?? 'land'));
const NOBODY = new Set(); // a takenFor that ignores every creature: is there a way at all?
const BIG_SEARCH = 3000; // squares a big creature's path search looks at, at most

// Where a creature (anchored at its top-left) can get, breadth first: the first step of the shortest way
// to a spot where done(x, y), or null. taken: takenFor (or NOBODY: only the ground counts).
function firstStepTo(state, m, done, taken, maxSteps = Infinity) {
  const start = key(m.x, m.y);
  const from = new Map([[start, null]]);
  let ring = [[m.x, m.y]];
  for (let steps = 0; ring.length && steps < maxSteps && from.size < BIG_SEARCH; steps++) {
    const next = [];
    for (const [x, y] of ring) {
      for (const [dx, dy] of DIRS_8) {
        const nx = x + dx;
        const ny = y + dy;
        const k = key(nx, ny);
        if (from.has(k) || !fits(state, m, nx, ny, taken) || !inHabitat(state, m, nx, ny)) continue;
        from.set(k, key(x, y));
        if (done(nx, ny)) { // walk back to the first step
          let at = k;
          while (from.get(at) !== start) at = from.get(at);
          return at.split(',').map(Number);
        }
        next.push([nx, ny]);
      }
    }
    ring = next;
  }
  return null;
}

// Big creatures (2×2) search for a way that fits all of them: the shortest way to stand next to you or
// another creature, or onto an empty target square (its den). No way at all: it hides from you (vision).
function stepBig(state, m, tx, ty, vision = null) {
  const occupied = (tx === state.player.x && ty === state.player.y) || !!monsterAt(state, tx, ty);
  const want = occupied ? 1 : 0;
  if (distanceTo(m, tx, ty) <= want) return;
  const done = (x, y) => distanceTo({ ...m, x, y }, tx, ty) <= want;
  const step = firstStepTo(state, m, done, takenFor(state, m));
  if (step) { moveTo(state, m, step[0], step[1]); return; }
  if (vision && occupied && !firstStepTo(state, m, done, NOBODY)) hideFrom(state, m, vision);
}

// It can't get to you (Eric 2026-12-20): get out of your line of sight so you can't shoot it from there,
// and wait. Seen from your square within config.unreachable.hideRadius; the nearest hiding place within
// searchSteps. Already hidden: it stays put.
function hideFrom(state, m, vision) {
  const { hideRadius, searchSteps } = state.rules.unreachable;
  const { player } = state;
  const seenAt = (x, y) => tilesOf({ ...m, x, y }).some(([sx, sy]) => vision.canSee(player.x, player.y, sx, sy, hideRadius));
  if (!seenAt(m.x, m.y)) return;
  const step = firstStepTo(state, m, (x, y) => !seenAt(x, y), takenFor(state, m), searchSteps);
  if (step) moveTo(state, m, step[0], step[1]);
  else stepAwayFrom(state, m, player.x, player.y);
}

const brightnessAt = (state, x, y) => state.light?.get(key(x, y))?.brightness ?? 0;
// A creature's own light, depth and so on: over every square it covers (a 2×2 creature has four).
const brightnessOn = (state, m) => Math.max(...tilesOf(m).map(([x, y]) => brightnessAt(state, x, y)));
const onLand = (state, m) => tilesOf(m).every(([x, y]) => depthAt(state, x, y) < 0);
const inDeepWater = (state, m) => tilesOf(m).some(([x, y]) => isDeepWater(state, x, y));
// A wader's pace in deep water: its own, else the undead's (config.json undead.wadeMoveEvery).
const wadeEvery = (state, def) => def.wadeMoveEvery ?? (isUndead(def) ? state.rules.undead.wadeMoveEvery : null);

// The undead, with nothing to do: drift toward the dark. Out of the light if it's lit, else a
// wandering step that never goes somewhere brighter (it doesn't run from light while hunting).
function driftToDark(state, m, def, rng) {
  if (brightnessOn(state, m) > 0) { stepAwayFromLight(state, m, rng); return; }
  if (!def.wanders) return;
  const options = DIRS_8.map(([dx, dy]) => [m.x + dx, m.y + dy])
    .filter(([x, y]) => fits(state, m, x, y) && brightnessAt(state, x, y) <= 0 && !(m.knowsTraps && trapAt(state, x, y)));
  if (options.length) { const [x, y] = rng.pick(options); moveTo(state, m, x, y); }
}

function stepAwayFromLight(state, m, rng) {
  const here = brightnessOn(state, m);
  const options = DIRS_8.map(([dx, dy]) => [m.x + dx, m.y + dy])
    .filter(([x, y]) => fits(state, m, x, y) && brightnessOn(state, { ...m, x, y }) < here);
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

// Steps to the neighbouring tile farthest from (fx, fy). Returns false if cornered.
function stepAwayFrom(state, m, fx, fy) {
  const here = distanceTo(m, fx, fy);
  let best = null;
  let bestD = here;
  for (const [dx, dy] of DIRS_8) {
    const x = m.x + dx;
    const y = m.y + dy;
    if (!fits(state, m, x, y) || (isDangerous(state, x, y) && !isUndead(m.def ?? state.rules.defs.get(m.type)))) continue;
    const d = distanceTo({ ...m, x, y }, fx, fy);
    if (d > bestD) { best = [x, y]; bestD = d; }
  }
  if (!best) return false;
  moveTo(state, m, best[0], best[1]);
  return true;
}

const posOf = (state, t) => (t === PLAYER ? [state.player.x, state.player.y] : [t.x, t.y]);

// Attack (if next to it) or close in on a target: the player or another monster.
// Courage: counts its own kind nearby (itself included).
function braveEnough(state, m, c) {
  let n = 0;
  for (const o of state.monsters) if (o.hp > 0 && c.kinds.includes(o.type) && distanceTo(m, o.x, o.y) <= c.radius) n++;
  return n >= c.atLeast;
}

// Homes (floor-homes.js): a monster that runs goes home instead of just away.
const atHome = (m) => m.home && distanceTo(m, m.home.x, m.home.y) <= m.home.radius;

// Home ground (Eric 2026-12-23; factions.json ranges chaseLeash, huntLeash): where it gives up and goes
// back to. Its camp or nest, else where it first stood. None for roamers, a lair's boss or a follower.
function leashAnchor(m, def) {
  if (def.wanders || def.eatsCorpses === 'always' || m.wandering || m.den || m.boss || m.leader) return null;
  if (m.home) return [m.home.x, m.home.y];
  m.nest ??= [m.x, m.y];
  return m.nest;
}

// Holding its ground at home, or cornered, a runner fights what is next to it, or charges what hurt it
// since its last turn from out of its reach (a spear, a bow, a thrown rock): Eric 2026-12-18, a broken
// goblin stood in its camp while a spear poked it to death.
const turnsSinceHurtBy = (state, m, threat) => (m.attackedBy === (threat === PLAYER ? PLAYER : threat?.id) ? (state.run?.turn ?? 0) - (m.attackedTurn ?? -99) : Infinity);
const fightsBack = (state, m, threat, d, result) => result !== 'moved' && (d === 1 || turnsSinceHurtBy(state, m, threat) <= 1);

// Running from (fx, fy). Returns 'home' when it's already home: it holds its ground there.
function retreat(state, m, fx, fy, threat, events) {
  if (!m.home) return stepAwayFrom(state, m, fx, fy) ? 'moved' : 'stuck';
  if (!atHome(m)) {
    const before = [m.x, m.y];
    stepToward(state, m, m.home.x, m.home.y);
    if (m.x !== before[0] || m.y !== before[1]) return 'moved';
    return stepAwayFrom(state, m, fx, fy) ? 'moved' : 'stuck';
  }
  if (!m.regrouping) {
    m.regrouping = m.home.regroupTurns ?? 4;
    // Raises the alarm: everyone from its home goes after whatever chased it.
    let alerted = false;
    for (const o of state.monsters) {
      if (o === m || o.hp <= 0 || o.side !== m.side) continue;
      o.asleep = false;
      // Hunters come after you; timid ones (rats) just know you're there.
      if (threat === PLAYER) { o.aware = true; o.lastKnown = m.lastKnown ?? [state.player.x, state.player.y]; } // where it last saw you else if (threat?.id) o.foe = threat.id;
      alerted = true;
    }
    if (alerted) events.push({ type: 'rally', monster: m });
  }
  return 'home';
}

// A spear's thrust (monsters.json reach), as the player's (combat-traits.js canReach): you two squares
// away in a straight or diagonal line, with the square between open and empty.
function reachesYou(state, m) {
  const { player } = state;
  const dx = player.x - m.x, dy = player.y - m.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) !== 2 || !(dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy))) return false;
  const mx = m.x + Math.sign(dx), my = m.y + Math.sign(dy);
  return canEnter(state, mx, my) && !monsterAt(state, mx, my);
}

// Court leaders (bosses.json bossBase holdsBack) wait by their throne while at least untilCourtBelow
// followers stand, unless you come within radius + 1 of the throne.
function holdsBack(state, m, def) {
  const h = def.holdsBack;
  if (!h || !m.den) return false;
  const { player } = state;
  if (Math.max(Math.abs(player.x - m.den[0]), Math.abs(player.y - m.den[1])) <= h.radius + 1) return false;
  const court = state.monsters.filter((o) => o.leader === m.id && o.hp > 0).length;
  return court >= h.untilCourtBelow;
}

// Regrouping at home: after a few turns it gets its nerve back.
function regroup(m, events) {
  if (!m.regrouping || (m.home && !atHome(m))) return;
  m.regrouping -= 1;
  if (m.regrouping > 0) return;
  const shaken = m.broken || m.status?.fear > 0;
  m.broken = false;
  m.routed = false;
  if (m.status?.fear) m.status.fear = 0;
  if (shaken) events.push({ type: 'regroup', monster: m });
}

function engage(state, m, def, vision, rng, target, playerDist, sees, events) {
  if (target !== PLAYER) {
    if (distanceTo(m, target.x, target.y) === 1) events.push({ type: 'maul', monster: m, target });
    else stepToward(state, m, target.x, target.y);
    return events;
  }
  const { player } = state;
  // Teleport away when you close in (the Fell Wizard: monster-casting.js chooseBlink).
  const blink = chooseBlink(state, m, def, playerDist, rng);
  if (blink) { events.push({ ...blink, monster: m }); return events; }
  // A big spell around itself (the Banshee's Wail): it can come up close too, so it's chosen before biting.
  const selfCast = def.caster?.big?.centre === 'self';
  if (selfCast) {
    const cast = chooseCast(state, m, def, vision, playerDist, () => false);
    if (cast) { events.push({ ...cast, monster: m }); return events; }
  }
  if (playerDist === 1) { if (!m.noBite) events.push({ type: 'attack', monster: m }); return events; } // groggy: no bite this turn
  // Spears (monsters.json reach 2): it strikes from two squares away, in a straight line over an open, empty square.
  if (def.reach >= 2 && playerDist === 2 && reachesYou(state, m)) { if (!m.noBite) events.push({ type: 'attack', monster: m }); return events; }
  // Spellcasters and Necromancers (promotion traits): bolts, big spells, raising the dead.
  const cast = selfCast ? null : chooseCast(state, m, def, vision, playerDist, () => stepAwayFrom(state, m, player.x, player.y));
  if (cast) { if (cast.type !== 'moved') events.push({ ...cast, monster: m }); return events; }
  // Trappers (the Kobold Trapper): while it has traps left to set it hangs back, def.trapper.keepAway
  // squares off, so you follow it over the traps it sets (the trapper block in monsterTurn). Standing on
  // its own trap, it moves off to set the next. Cornered, or out of traps, it fights.
  const tp = def.trapper;
  if (tp && (m.trapsLaid ?? 0) < tp.max && playerDist > 1 && playerDist <= tp.keepAway) {
    if (playerDist === tp.keepAway && !trapAt(state, m.x, m.y)) return events; // waits for you
    if (stepAwayFrom(state, m, player.x, player.y)) return events;
  }
  // Bats: flee bright light, and flutter about.
  if (def.fleesBrightLight && brightnessOn(state, m) >= def.fleeBrightness) { stepAwayFromLight(state, m, rng); return events; }
  if (def.erraticChance && rng.chance(def.erraticChance)) { randomStep(state, m, rng); return events; }
  // Rock throwers (trolls): every few turns, a rock at you from a distance, so you can't shoot them from safety.
  const h = def.hurl;
  // A shot at you (arrow, stone, web, rock) needs a clear straight line, not just a glimpse of you
  // (Eric 2026-12-23: cover behind a wall corner must work); grazing a corner diagonally is fine.
  const mid = ((m.size ?? 1) - 1) / 2;
  const clearShot = () => vision.clearLine(m.x + mid, m.y + mid, player.x, player.y);
  if (h && !m.hurlCooldown && playerDist >= (h.minRange ?? 2) && playerDist <= h.range && vision.canSee(m.x, m.y, player.x, player.y, h.range) && clearShot()) {
    m.hurlCooldown = h.cooldown;
    events.push({ type: 'hurl', monster: m });
    return events;
  }
  // Ranged attackers and web-spitters act from a distance when they can see you.
  const reach = Math.max(def.range ?? 0, def.webShot?.range ?? 0);
  const inSight = reach > 0 && vision.canSee(m.x, m.y, player.x, player.y, reach);
  const canShoot = inSight && clearShot();
  if (def.behavior === 'ranged' && canShoot && playerDist <= def.range) { events.push({ type: 'ranged', monster: m }); return events; }
  if (def.webShot && canShoot && playerDist <= def.webShot.range && !m.cooldown && !player.held) {
    m.cooldown = def.webShot.cooldown;
    events.push({ type: 'web', monster: m });
    return events;
  }
  // Charge (monsters.json charge: the Stag Beetle): seeing you in a straight line (row, column or
  // diagonal) minRange..range squares off over open, empty ground (no web or door on the way), it rushes
  // up beside you and strikes in the same turn, knocking you back (monster-turns.js 'charge'). Then
  // cooldown turns before the next. Not while its legs rest (slow movers) or held.
  if (def.charge && sees && !m.chargeCooldown && !m.legsResting && sizeOf(m) === 1 && chargeFrom(state, m, def.charge, playerDist)) {
    const from = [m.x, m.y];
    const dir = [Math.sign(player.x - m.x), Math.sign(player.y - m.y)];
    m.chargeCooldown = def.charge.cooldown;
    moveTo(state, m, player.x - dir[0], player.y - dir[1]);
    events.push({ type: 'charge', monster: m, from, dir });
    return events;
  }
  const [tx, ty] = m.lastKnown ?? [player.x, player.y];
  if (occupies(m, tx, ty) && !sees) { m.aware = false; m.lastKnown = null; return events; } // lost the trail
  const throwRange = Math.max(def.hurl?.range ?? 0, reach);
  stepToward(state, m, tx, ty, m.wades && throwRange > 0 && playerDist <= throwRange, vision);
  return events;
}

// A charge's way to you: a straight line, every square on it (up to the one beside you) open to it,
// empty, and no web or door.
function chargeFrom(state, m, ch, dist) {
  const { player } = state;
  if (dist < (ch.minRange ?? 2) || dist > ch.range) return false;
  const dx = player.x - m.x, dy = player.y - m.y;
  if (dx !== 0 && dy !== 0 && Math.abs(dx) !== Math.abs(dy)) return false;
  const sx = Math.sign(dx), sy = Math.sign(dy);
  for (let i = 1; i < dist; i++) {
    const x = m.x + sx * i, y = m.y + sy * i;
    const t = state.terrain[getCell(state.grid, x, y)];
    if (!fits(state, m, x, y) || t?.holdsTurns || t?.opensTo) return false;
  }
  return true;
}

// Swift monsters (promotion trait) take a second step when they moved toward you and didn't attack.
// Frenzy (monsters.json frenzy, the Rat Brute): at or under frenzy.below of its health it moves like a
// Swift monster from then on.
export function runMonsterTurn(state, m, vision, def, rng) {
  const before = [m.x, m.y];
  const events = monsterTurn(state, m, vision, def, rng);
  if (def.frenzy && !m.frenzied && m.hp > 0 && m.hp <= m.maxHp * def.frenzy.below) { m.frenzied = true; events.push({ type: 'frenzy', monster: m }); }
  if ((def.swift || m.frenzied) && m.hp > 0 && m.aware && m.lastKnown && !m.legsResting && !(m.held > 0) && !m.broken && !m.fleeing && !(m.lurk > 0)
    && (m.x !== before[0] || m.y !== before[1]) && !events.some((e) => e.type !== 'notice')
    && distanceTo(m, state.player.x, state.player.y) > 1) stepToward(state, m, ...m.lastKnown);
  return events;
}

// Slow to wake (bears, monsters.json groggy): after waking it goes through each stage in turn
// ('ZZZ' then 'zz' over its head), moving and attacking only every few turns, then is fully awake.
function groggy(m, def) {
  const stages = def.groggy?.stages;
  if (!stages) return;
  if (m.asleep) { m.dozing = true; return; }
  if (m.dozing) startGroggy(m, def); // woken some other way (a rock, a noise, a hit)
  const g = m.groggy;
  if (!g) { m.noBite = false; return; }
  const stage = stages[g.stage];
  g.tick += 1;
  m.legsResting ||= g.tick % stage.moveEvery !== 0;
  m.noBite = g.tick % stage.attackEvery !== 0;
  g.mark = stage.mark;
  g.left -= 1;
  if (g.left <= 0) {
    if (g.stage + 1 < stages.length) m.groggy = { stage: g.stage + 1, left: stages[g.stage + 1].turns, tick: 0, mark: stages[g.stage + 1].mark };
    else { m.groggy = null; m.noBite = false; }
  }
}

function startGroggy(m, def) {
  const first = def.groggy.stages[0];
  m.dozing = false;
  m.groggy = { stage: 0, left: first.turns, tick: 0, mark: first.mark };
}

// Hit and run (monsters.json hitAndRun: the Bone Weaver, Eric 2026-12-22): it waits unseen on the
// ceiling (visibleBrightness above any light: hidden unless surfaced) and drops on you; its strike
// from hiding is an ambush (monster-turns.js). Each time it loses another 'every' share of its health
// it runs (shown for runTurns turns, never fighting unless cornered), climbs out of sight, and waits
// lurkTurns turns, or until you come within ambushRadius, before it hunts you again. It never heals.
// Returns true when that took its turn.
function hitAndRun(state, m, def) {
  const h = def.hitAndRun;
  const step = Math.max(1, Math.round(m.maxHp * h.every));
  m.runAt ??= m.maxHp - step;
  if (m.hp > 0 && m.hp <= m.runAt) {
    while (m.runAt >= m.hp) m.runAt -= step;
    m.fleeing = true;
    m.surfaced = h.runTurns;
  }
  const { player } = state;
  // Its silk runs all over its lair: while you're in there it always knows where you are.
  if (m.boss && state.lairAnnounced && state.lair && player.x >= state.lair.x0 && player.x <= state.lair.x1 && player.y >= state.lair.y0 && player.y <= state.lair.y1) {
    m.aware = true;
    m.lastKnown = [player.x, player.y];
  }
  if (m.fleeing) {
    if (m.surfaced > 0) return stepAwayFrom(state, m, player.x, player.y); // cornered: it fights
    m.fleeing = false;
    m.lurk = h.lurkTurns;
  }
  if (m.lurk > 0) {
    m.lurk -= 1;
    if (distanceTo(m, player.x, player.y) > h.ambushRadius) return true;
    m.lurk = 0;
  }
  return false;
}

function monsterTurn(state, m, vision, def, rng) {
  const events = [];
  tickCasting(m);
  if (m.cooldown > 0) m.cooldown -= 1;
  if (m.hurlCooldown > 0) m.hurlCooldown -= 1;
  if (m.chargeCooldown > 0) m.chargeCooldown -= 1;
  // Slow movers (Mimic: always; Crocodile: on dry ground, landMoveEvery; a wader in deep water,
  // wadeMoveEvery: Eric, +1 to cross) move every other turn.
  const every = def.landMoveEvery && onLand(state, m) ? def.landMoveEvery
    : m.wades && wadeEvery(state, def) && inDeepWater(state, m) ? wadeEvery(state, def) : m.moveEvery ?? 1;
  if (every > 1) { m.moveTick = ((m.moveTick ?? 0) + 1) % every; m.legsResting = m.moveTick !== 0; } else m.legsResting = false;
  if (def.rooted) m.legsResting = true; // the Blob and its cells never move (they still bite)
  pinTurn(m); // Pinning Shot (ranger.js): can't step, can still attack; then a few turns before another pin
  if (m.surfaced > 0) m.surfaced -= 1;
  groggy(m, def);
  tickStatus(m);
  regroup(m, events);
  if (m.held > 0) {
    m.held -= 1;
    if (m.held === 0) tearFree(state, ...(m.heldAt ?? [m.x, m.y]));
    return events;
  }
  // Breath (the Draken Warlord): a turn drawing breath, then out it comes (breath.js).
  if (breathTurn(state, m, def, vision, events)) return events;
  // Hit and run (the Bone Weaver): running away, or lying in wait up on the ceiling.
  if (def.hitAndRun && hitAndRun(state, m, def)) return events;
  const { player } = state;
  const dist = distanceTo(m, player.x, player.y);
  const ranges = state.rules.factions.ranges;

  // Mimic: an item on the floor until you (or something it ambushes) are next to it.
  if (m.disguised) {
    const prey = dist === 1 && stanceToward(state, m, PLAYER) === 'ambush' ? PLAYER
      : state.monsters.find((o) => o !== m && o.hp > 0 && distanceTo(m, o.x, o.y) === 1 && stanceToward(state, m, o) === 'ambush')
      ?? (m.hp < m.maxHp && m.disguisedAs === 'statue' ? PLAYER : null); // a statue that's been hurt (an arrow) gives up the pretence
    if (prey) {
      m.disguised = false;
      events.push({ type: 'reveal', monster: m });
      if (prey === PLAYER) { m.aware = true; m.lastKnown = [player.x, player.y]; } else events.push({ type: 'maul', monster: m, target: prey });
    }
    return events;
  }

  // Sleeping bear: wakes when your light reaches it, you get close, or something hostile is right next to it.
  if (m.asleep) {
    const lit = tilesOf(m).some(([x, y]) => state.visible?.has(key(x, y)) && brightnessAt(state, x, y) > 0);
    const nudged = state.monsters.some((o) => o !== m && o.hp > 0 && !o.disguised && distanceTo(m, o.x, o.y) <= 1
      && (isHostile(stanceToward(state, m, o)) || isHostile(stanceToward(state, o, m))));
    if (nudged) { m.asleep = false; events.push({ type: 'wake', monster: m }); return events; }
    if (lit || dist <= (def.wakeNoiseRadius ?? 2) + (player.stats.noise ?? 0)) {
      m.asleep = false;
      m.aware = true;
      m.lastKnown = [player.x, player.y];
      if (def.groggy) startGroggy(m, def); // show 'ZZZ' right away
      events.push({ type: 'wake', monster: m });
    }
    return events;
  }

  if (def.group?.role === 'leader') recruit(state, m, def);

  // Drummer (the Warlord's war camp): once its camp knows you're there, it drums every few turns
  // (the first beat at once). A free action: it still keeps away from you.
  if (def.drum && (m.aware || state.monsters.some((o) => o.side && o.side === m.side && o.hp > 0 && o.aware))) {
    if (m.drumCooldown > 0) m.drumCooldown -= 1;
    else { m.drumCooldown = def.drum.every - 1; events.push({ type: 'drum', monster: m }); }
  }

  // Rallying (the Robber Captain, def.rallies): any of his side within radius that broke and ran
  // turns and fights again. A free action.
  if (def.rallies && m.aware && !m.broken) {
    let rallied = 0;
    for (const o of state.monsters) {
      if (o === m || o.hp <= 0 || !o.broken || distanceTo(o, m.x, m.y) > def.rallies.radius) continue;
      if ((o.def ?? state.rules?.defs?.get(o.type))?.faction !== def.faction) continue;
      o.broken = false; o.routed = false; o.regrouping = 0; o.moraleHp = o.hp;
      rallied++;
    }
    if (rallied) events.push({ type: 'rallyCall', monster: m });
  }

  // Hatching (the Brood Mother): from the moment you enter her lair, an egg sac hatches every few
  // turns (the first at once). On her turn, so it stops when she dies.
  if (def.hatch && state.lairAnnounced) {
    if (m.hatchCooldown > 0) m.hatchCooldown -= 1;
    else { m.hatchCooldown = def.hatch.every - 1; events.push({ type: 'hatch', monster: m }); }
  }

  // Trapper (the Kobold Trapper): once it knows you're there, every few turns it sets a trap on the
  // square it stands on (a free action: it then moves on as usual), if you're not right next to it,
  // the square is bare floor and has no trap yet; at most def.trapper.max. monster-turns.js layTrap.
  if (def.trapper && m.aware && !m.broken) {
    const t = def.trapper;
    if (m.trapCooldown > 0) m.trapCooldown -= 1;
    else if ((m.trapsLaid ?? 0) < t.max && dist >= t.minDistance && getCell(state.grid, m.x, m.y) === 'floor' && !trapAt(state, m.x, m.y)) {
      m.trapCooldown = t.every - 1;
      m.trapsLaid = (m.trapsLaid ?? 0) + 1;
      events.push({ type: 'layTrap', monster: m, trap: rng.weighted(t.types).id, at: [m.x, m.y] }); // where it stands now, before it moves on
    }
  }

  // Stone Gaze (the Basilisk): only with a target (Eric): you, when it knows you're there and you're
  // within its sight, else a creature it is fighting (m.intent, last turn's). With one it charges, its
  // green glow brighter and wider each turn (def.gaze.lights: the warning), then stares: if the line
  // from its middle to the target is clear (vision.clearLine: a statue on it saves you) and within
  // gaze.range, the target is stone for gaze.stoneTurns (monster-turns.js stoneGaze). The stare takes
  // its turn. No target: the charge and the glow go out. While you're already stone it waits.
  if (def.gaze) {
    const g = def.gaze;
    const mid = (sizeOf(m) - 1) / 2;
    const reach = def.senses?.sight ?? g.range;
    const youKnown = (m.aware || (m.boss && state.lairAnnounced)) && distanceTo(m, player.x, player.y) <= reach;
    const foe = m.intent && m.intent !== PLAYER
      ? state.monsters.find((o) => o.id === m.intent && o.hp > 0 && !(o.held > 0 && o.heldBy === 'stone') && distanceTo(m, o.x, o.y) <= reach) : null;
    // The nearer of you and the creature it is fighting (Eric 2026-12-23: a pack lured in gets stared at).
    const target = youKnown && !(foe && distanceTo(m, foe.x, foe.y) < distanceTo(m, player.x, player.y)) ? PLAYER : foe;
    const youHeld = target === PLAYER && player.held > 0;
    if (!target) {
      if (m.gazeCharge) { m.gazeCharge = 0; m.carries = def.carries ?? null; }
    } else if (!youHeld) {
      // Where the stare goes: your square, or the creature's square nearest it.
      const [tx, ty] = target === PLAYER ? [player.x, player.y] : nearestTile(target, m.x + mid, m.y + mid);
      const [nx, ny] = nearestTile(m, tx, ty); // range counts from its nearest square, round like sight
      const inRange = hypot(tx - nx, ty - ny) <= g.range + 0.5;
      m.gazeCharge = (m.gazeCharge ?? 0) + 1;
      if (m.gazeCharge >= g.charge) {
        m.gazeCharge = 0;
        m.carries = def.carries ?? null;
        const hits = inRange && vision.clearLine(m.x + mid, m.y + mid, tx, ty);
        if (target === PLAYER) { m.aware = true; if (hits) m.lastKnown = [player.x, player.y]; }
        events.push({ type: 'gaze', monster: m, hits, target: target === PLAYER ? null : target });
        return events;
      }
      m.carries = g.lights[m.gazeCharge - 1] ?? g.lights[g.lights.length - 1];
      events.push({ type: 'gazeCharge', monster: m, level: m.gazeCharge });
      // You hide behind a statue (gaze.smashes) right next to it, within its stare's reach: it smashes
      // the statue to get at you (Eric). It never walks over to one: only one already beside it, in the way.
      if (g.smashes && target === PLAYER && inRange) {
        const block = vision.lineBlock(m.x + mid, m.y + mid, tx, ty);
        if (block && g.smashes.includes(getCell(state.grid, block[0], block[1])) && distanceTo(m, block[0], block[1]) === 1) {
          events.push({ type: 'smashStatue', monster: m, at: block });
          return events;
        }
      }
    }
  }

  // The Blob grows (blob.js): from the moment you enter its lair, a cell every few turns (the first at once).
  if (def.blob && state.lairAnnounced) {
    if (m.growCooldown > 0) m.growCooldown -= 1;
    else { m.growCooldown = def.blob.growEvery - 1; events.push({ type: 'grow', monster: m }); }
  }

  // The Black Obelisk (Eric 2026-12-19): a thing, not a creature. From the moment you enter its lair it
  // summons rats every few turns (the first at once); on the other turns it shoots a random rat or giant
  // rat in its lair that it can see and changes it (rat -> giant rat, giant rat -> ratman). It never
  // moves or attacks. monster-turns.js obeliskSummon / obeliskChange do the work.
  if (def.obelisk) {
    if (!state.lairAnnounced) return events;
    m.aware = true; // it knows you're in its lair, and so do the creatures it leads
    m.lastKnown = [state.player.x, state.player.y];
    m.intent = PLAYER; // its followers fight what it fights (step 2 of the turn below)
    const o = def.obelisk;
    if (m.summonCooldown > 0) m.summonCooldown -= 1;
    if (!(m.summonCooldown > 0)) { m.summonCooldown = o.summonEvery; events.push({ type: 'obeliskSummon', monster: m }); return events; }
    // changeEvery (default 1): its beam changes a creature on one turn in that many.
    m.changeTurn = ((m.changeTurn ?? 0) + 1) % (o.changeEvery ?? 1);
    if (m.changeTurn !== 0) return events;
    const L = state.lair;
    const targets = state.monsters.filter((t) => t.hp > 0 && t !== m && o.changes[t.type] && !t.promo
      && (!L || (t.x >= L.x0 && t.x <= L.x1 && t.y >= L.y0 && t.y <= L.y1))
      && vision.canSee(m.x, m.y, t.x, t.y, o.range));
    if (targets.length) events.push({ type: 'obeliskChange', monster: m, target: rng.pick(targets) });
    return events;
  }

  // Rifts (monsters.json rift: the Deep): a crack into the world below, a thing, not a creature. It
  // opens when you come within rift.wakeRadius (or it's hit); then every rift.every turns (the first
  // after rift.first) a rift.summon comes through beside it, while fewer than rift.max of them are
  // alive. It never moves or attacks: smash it to close it. monster-turns.js riftSummon does the work.
  if (def.rift) {
    const r = def.rift;
    // A boss's rift (its court: the Burning One's lair) closes when the boss is dead.
    if (m.side && state.lairBoss?.side === m.side && state.lairBoss.hp <= 0) {
      events.push({ type: 'riftCollapse', monster: m });
      return events;
    }
    if (!m.opened) {
      if (distanceTo(m, state.player.x, state.player.y) > r.wakeRadius && m.hp >= m.maxHp) return events;
      m.opened = true;
      m.summonCooldown = r.first ?? 0;
    }
    if (m.summonCooldown > 0) { m.summonCooldown -= 1; return events; }
    if (state.monsters.filter((o) => o.hp > 0 && o.riftOf === m.id).length >= r.max) return events;
    m.summonCooldown = r.every - 1;
    events.push({ type: 'riftSummon', monster: m });
    return events;
  }

  // Seeing you: your light, the lair (big bosses), or Dark Vision.
  const sees = vision.canSee(m.x, m.y, player.x, player.y, player.detection)
    || (m.room && inRoom(m.room, player.x, player.y))
    || (m.darkVision && dist <= m.darkVision.radius && vision.canSee(m.x, m.y, player.x, player.y, m.darkVision.radius));
  // Safety in numbers (rats): brave in a pack, timid alone, whatever happened before.
  const brave = def.courage ? braveEnough(state, m, def.courage) : null;
  const towardYou = brave !== null ? (brave ? 'hunts' : 'flees') : m.foe === PLAYER ? 'hunts' : stanceToward(state, m, PLAYER);
  // Noticing takes time in the dark (config.stealth.noticeTurns): first alerted ('!', still off
  // guard), then spotted. In light it's at once. Out of sight, an alerted monster calms a step.
  if (sees && isHostile(towardYou)) {
    if (!m.aware) {
      const need = brightnessAt(state, player.x, player.y) > 0 ? state.rules.noticeTurns.lit : state.rules.noticeTurns.dark;
      m.alerted = (m.alerted ?? 0) + 1;
      if (m.alerted < need) m.faceX = Math.sign(player.x - m.x) || m.faceX; // turns toward what it saw
      else {
        m.alerted = 0;
        if (towardYou !== 'attacksAdjacent') events.push({ type: 'notice', monster: m });
        m.aware = true;
      }
    }
    if (m.aware) m.lastKnown = [player.x, player.y];
  } else if (m.alerted > 0) m.alerted -= 1;
  const seen = perceive(state, m, def, vision);
  // An alerted monster hasn't made you out yet: it doesn't come for you (it still runs from you if it would).
  if (sees && (m.aware || !isHostile(towardYou))) seen.push({ c: PLAYER, d: dist });
  const support = supportActions(state, m, def, vision); // Shamans: Mend (Eric 2027-01-01: its turn) and War Chant (free)
  events.push(...support);
  if (support.some((e) => e.type === 'mend')) return events; // healing is the Shaman's whole turn

  // Feeding: stays put and eats, but still bites you (or anything hostile) right next to it.
  if (feed(m, def)) {
    const next = seen.find(({ c, d }) => d === 1 && isHostile(c === PLAYER ? towardYou : stanceToward(state, m, c)));
    if (next) return engage(state, m, def, vision, rng, next.c, dist, sees, events);
    return events;
  }

  // 1. Fear (a status, or a leader's death): run from the nearest thing it can see.
  if (m.status?.fear > 0) {
    const near = seen.filter(({ d }) => d <= ranges.fleeRadius).sort((a, b) => a.d - b.d)[0];
    if (near) {
      if (fightsBack(state, m, near.c, near.d, retreat(state, m, ...posOf(state, near.c), near.c, events))) return engage(state, m, def, vision, rng, near.c, dist, sees, events);
    } else if (m.home && !atHome(m)) stepToward(state, m, m.home.x, m.home.y);
    else if (!m.home) randomStep(state, m, rng);
    return events;
  }

  // 2. A leader's orders are absolute: fight what it fights, otherwise stay close.
  const leader = leaderOf(state, m);
  if (leader) {
    // A follower that knows where you are (saw you, or was hit) tells its leader, who then gives the order.
    if (m.aware && m.lastKnown && !leader.aware) { leader.aware = true; leader.lastKnown = m.lastKnown; }
    const order = leader.intent === PLAYER ? PLAYER : state.monsters.find((o) => o.id === leader.intent && o.hp > 0);
    if (order) {
      if (order === PLAYER) { m.aware = true; m.lastKnown = leader.lastKnown ?? [player.x, player.y]; }
      m.intent = order === PLAYER ? PLAYER : order.id;
      return engage(state, m, def, vision, rng, order, dist, sees || order === PLAYER, events);
    }
    const leash = leader.group?.leash ?? 3;
    if (distanceTo(m, leader.x, leader.y) > leash) stepToward(state, m, leader.x, leader.y);
    return events;
  }

  // 3. Morale: badly hurt, it breaks and runs from whatever threatens it.
  // Each time it has been hurt down to the line or below, it rolls (seeded) to break; once broken it stays broken.
  if (def.morale && !m.routed && m.hp < (m.moraleHp ?? m.maxHp) && m.hp <= m.maxHp * def.morale.breakAt * (1 + (state.player.fearsome ?? 0)) // Fearsome: breaks sooner
    && rng.chance(def.morale.breakChance)) m.broken = true;
  if (def.morale) m.moraleHp = m.hp;
  if (m.broken) {
    const threat = seen.filter(({ c }) => c === PLAYER || m.foe === c.id || isHostile(stanceToward(state, c, m)))
      .sort((a, b) => a.d - b.d)[0];
    if (threat) {
      if (!m.routed) { m.routed = true; events.push({ type: 'flee', monster: m, from: [m.x, m.y] }); }
      if (fightsBack(state, m, threat.c, threat.d, retreat(state, m, ...posOf(state, threat.c), threat.c, events))) return engage(state, m, def, vision, rng, threat.c, dist, sees, events);
      return events;
    }
    // Out of sight: it keeps going home and won't come back for more until it has regrouped.
    if (m.home && !atHome(m)) stepToward(state, m, m.home.x, m.home.y);
    else if (m.home) retreat(state, m, m.x, m.y, m.aware ? PLAYER : null, events);
    else m.regrouping ||= ranges.regroupTurns ?? 5; // homeless: lies low where it is
    return events;
  }

  // 4–6. Stances toward everything it notices.
  const stanceOf = (c) => (c === PLAYER ? towardYou : m.foe === c.id ? 'hunts' : stanceToward(state, m, c));
  const flee = seen.filter(({ c, d }) => stanceOf(c) === 'flees' && d <= ranges.fleeRadius).sort((a, b) => a.d - b.d)[0];
  if (flee) {
    // Too few rats: it runs, even away from its nest (Eric).
    if (flee.c === PLAYER && brave === false) { stepAwayFrom(state, m, ...posOf(state, flee.c)); return events; }
    // At home (a rat in its nest) or cornered, it bites back.
    if (fightsBack(state, m, flee.c, flee.d, retreat(state, m, ...posOf(state, flee.c), flee.c, events))) return engage(state, m, def, vision, rng, flee.c, dist, sees, events);
    return events;
  }
  const avoid = seen.filter(({ c, d }) => stanceOf(c) === 'avoids' && d <= ranges.avoidRadius).sort((a, b) => a.d - b.d)[0];
  if (avoid) { stepAwayFrom(state, m, ...posOf(state, avoid.c)); return events; }

  // Home ground: too far from home, it gives up and walks back, fighting only what's next to it.
  const anchor = leashAnchor(m, def);
  const fromHome = (x, y) => (anchor ? distanceTo({ x: anchor[0], y: anchor[1] }, x, y) : 0);
  if (anchor && !m.returning && fromHome(m.x, m.y) > ranges.chaseLeash) {
    m.returning = true; m.aware = false; m.lastKnown = null; m.foe = null; m.alerted = 0;
  }
  if (m.returning) {
    if (!anchor || fromHome(m.x, m.y) <= 1) m.returning = false;
    else {
      m.intent = null;
      const next = seen.find(({ c, d }) => d === 1 && isHostile(stanceOf(c)));
      if (next) return engage(state, m, def, vision, rng, next.c, dist, sees, events);
      stepToward(state, m, anchor[0], anchor[1]);
      return events;
    }
  }

  // Defends: an ally of its own kind under attack makes the attacker its foe.
  const turn = state.run?.turn ?? 0;
  for (const { c } of seen) {
    if (c === PLAYER || stanceOf(c) !== 'defends' || !c.attackedBy) continue;
    if (turn - (c.attackedTurn ?? -99) > ranges.attackedMemoryTurns) continue;
    m.foe = c.attackedBy;
    if (c.attackedBy === PLAYER) { m.aware = true; m.lastKnown = [player.x, player.y]; }
  }

  // Targets: its foe, what it hunts, and anything hostile right next to it.
  const wounded = isWounded(state, m);
  const targets = [];
  for (const { c, d } of seen) {
    const st = c === PLAYER ? towardYou : m.foe === c.id ? 'hunts' : stanceOf(c);
    // A lair's boss goes for whoever is nearest in its lair, you or anything you lured in (Eric
    // 2026-12-23); it doesn't leave the lair after other creatures, only fights them right next to it.
    const L = state.lair;
    const inLair = L && c.x >= L.x0 && c.x <= L.x1 && c.y >= L.y0 && c.y <= L.y1;
    if (m.boss && c !== PLAYER && d > 1 && m.foe !== c.id && !inLair) continue;
    if (anchor && c !== PLAYER && d > 1 && m.foe !== c.id && fromHome(c.x, c.y) > ranges.huntLeash) continue;
    if (chases(st, wounded) || (d === 1 && isHostile(st))) targets.push({ t: c, d });
  }
  if (m.foe === PLAYER || (m.aware && chases(towardYou, wounded))) {
    if (!targets.some((x) => x.t === PLAYER) && m.lastKnown) targets.push({ t: PLAYER, d: dist });
  } else if (m.foe && m.foe !== PLAYER) {
    const foe = state.monsters.find((o) => o.id === m.foe && o.hp > 0);
    if (foe && distanceTo(m, foe.x, foe.y) <= ranges.fightBackRadius && !targets.some((x) => x.t === foe)) targets.push({ t: foe, d: distanceTo(m, foe.x, foe.y) });
    if (!foe) m.foe = null;
  }
  const food = findFood(state, m, def, vision);
  const best = targets.sort((a, b) => a.d - b.d)[0];
  if (food && (!best || distanceTo(m, food.x, food.y) < best.d)) {
    m.intent = null;
    if (distanceTo(m, food.x, food.y) <= 1) events.push({ type: 'eat', monster: m, corpse: food });
    else stepToward(state, m, food.x, food.y);
    return events;
  }
  if (best) {
    m.intent = best.t === PLAYER ? PLAYER : best.t.id;
    // A court leader (the Goblin Warlord) sends his court in and keeps to his throne while enough of it stands.
    if (best.t === PLAYER && dist > 1 && holdsBack(state, m, def)) {
      if (m.den && distanceTo(m, m.den[0], m.den[1]) > 0) stepToward(state, m, m.den[0], m.den[1]);
      return events;
    }
    return engage(state, m, def, vision, rng, best.t, dist, sees, events);
  }
  m.intent = null;

  // Idle: homebodies drift back home; a predator back from a hunt returns to its nest; light-averse creatures drift out of the light; scavengers wander, sniffing.
  if (m.home && !atHome(m)) { stepToward(state, m, m.home.x, m.home.y); return events; }
  // A boss that lost you goes back to its lair.
  if (m.den && distanceTo(m, m.den[0], m.den[1]) > 1) { stepToward(state, m, m.den[0], m.den[1]); return events; }
  if (def.lonePredator && anchor && fromHome(m.x, m.y) > 2) { stepToward(state, m, anchor[0], anchor[1]); return events; }
  if (isUndead(def)) driftToDark(state, m, def, rng);
  else if (def.light === 'averse' && brightnessOn(state, m) > 0.3) stepAwayFromLight(state, m, rng);
  else if (def.eatsCorpses === 'always' || def.wanders) randomStep(state, m, rng); // shamblers drift too
  return events;
}

export { isPassable, key, monsterAt };
