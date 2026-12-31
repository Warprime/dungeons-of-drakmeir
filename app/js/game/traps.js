// Trap runtime: revealing (light and Search), triggering (player, monsters, or from a distance),
// disarming, and burning. Trap types and numbers: data/traps.json.
// state.traps = [{ id, x, y, known, disarm, dir? }]
//
// ctx is game.js's context: { state, data, text, log, rng, damagePlayer, killMonster,
//   monsterDef, dropToNextFloor, vision }

import { key, setCell, chebyshev, DIRS_8 } from './grid.js?v=0.20.28';
import { canEnter } from './movement.js?v=0.20.28';
import { tilesOf, isVisible, occupies, removeDead } from './creatures.js?v=0.20.28';
import { rollDamage } from './combat.js?v=0.20.28';
import { puffGas } from './gas.js?v=0.20.28';
import { holdOn, clearHolds } from './holds.js?v=0.20.28';

export const trapAt = (state, x, y) => state.traps?.find((t) => t.x === x && t.y === y) ?? null;
export const isKnownTrap = (state, x, y) => !!trapAt(state, x, y)?.known;
const defOf = (data, trap) => data.traps.types.find((t) => t.id === trap.id);
const lower = (def) => def.name.toLowerCase();

function removeTrap(state, trap) {
  state.traps = state.traps.filter((t) => t !== trap);
}

function reveal(ctx, trap, template) {
  if (trap.known) return false;
  trap.known = true;
  const def = defOf(ctx.data, trap);
  if (def.origin === 'chest') template = ctx.text.log.chestTrapSpotted;
  if (template) ctx.log(template, { trap: lower(def) });
  return true;
}

// Spotting, at the end of every turn (Eric 2026-12-17): each unknown trap you can see on a lit square
// is found with chance brightness x reveal.spotChance (full light 30%); dark squares and grey Dark Vision
// squares never show one. The turn you Wait (search), traps on the squares round you (reveal.searchRadius)
// get x reveal.searchMultiplier. Detection (an ability): Search reaches player.searchReach farther and every
// roll is x(1 + player.spotBonus).
// Rolls come from the floor's own stream (state.spotRng). Returns true if any were found.
export function revealByLight(ctx) {
  const { state, data, text } = ctx;
  const r = data.traps.reveal;
  const searchedHeap = state.searching === 'heap'; // a heap was rummaged through this turn (game.js)
  const searching = !!state.searching;
  state.searching = false;
  let found = false;
  for (const trap of state.traps ?? []) {
    if (trap.known) continue;
    const k = key(trap.x, trap.y);
    if (!state.visible?.has(k) || state.darkSeen?.has(k)) continue;
    const brightness = state.light?.get(k)?.brightness ?? 0;
    if (brightness <= 0) continue;
    if (chebyshev(trap.x, trap.y, state.player.x, state.player.y) > spotReach(state, data)) continue;
    const searched = searching && chebyshev(trap.x, trap.y, state.player.x, state.player.y) <= searchReach(state, data); // Eric 2026-12-29: Search is the 3x3 round you (+ Detection), not spotRange
    const chance = Math.min(1, brightness * r.spotChance * (1 + (state.player.spotBonus ?? 0)) * (searched ? r.searchMultiplier : 1));
    if (state.spotRng.next() < chance) found = reveal(ctx, trap, searched ? text.log.searchFound : text.log.trapSpotted) || found;
  }
  // Secret doors (floor-secrets.js): a wall square you can see in light, found at the same odds as a
  // trap. Found, it stays a wall with the secret door mark (map-layer.js) until you walk into it,
  // which opens it into a doorway (game.js; state.secretOpened: it looks again).
  for (const d of state.secretDoors ?? []) {
    if (d.found) continue;
    const k = key(d.x, d.y);
    if (!state.visible?.has(k) || state.darkSeen?.has(k)) continue;
    const brightness = state.light?.get(k)?.brightness ?? 0;
    if (brightness <= 0) continue;
    if (chebyshev(d.x, d.y, state.player.x, state.player.y) > spotReach(state, data)) continue;
    const searched = searching && chebyshev(d.x, d.y, state.player.x, state.player.y) <= searchReach(state, data); // Eric 2026-12-29: Search is the 3x3 round you (+ Detection), not spotRange
    const chance = Math.min(1, brightness * r.spotChance * (1 + (state.player.spotBonus ?? 0)) * (searched ? r.searchMultiplier : 1));
    if (state.spotRng.next() >= chance) continue;
    d.found = true; // Eric 2026-12-23: it stays a wall, marked, until you open it (walk into it: game.js)
    ctx.log(text.log.secretDoorFound);
    found = true;
  }
  // Detection (Eric 2026-12-18): a disguised Mimic within Search reach can be seen through, at the same
  // odds as a trap. It stays disguised and waiting (m.seenThrough: marked, and inspect names it).
  if ((state.player.spotBonus ?? 0) > 0) {
    for (const m of state.monsters) {
      if (!m.disguised || m.seenThrough || m.hp <= 0) continue;
      const k = key(m.x, m.y);
      if (!state.visible?.has(k) || state.darkSeen?.has(k) || chebyshev(m.x, m.y, state.player.x, state.player.y) > searchReach(state, data)) continue;
      const brightness = state.light?.get(k)?.brightness ?? 0;
      if (brightness <= 0) continue;
      const chance = Math.min(1, brightness * r.spotChance * (1 + state.player.spotBonus) * (searching ? r.searchMultiplier : 1));
      if (state.spotRng.next() >= chance) continue;
      m.seenThrough = true;
      ctx.log(text.log.mimicSeenThrough, { item: ctx.disguiseName?.(m) ?? text.disguises.chest, monster: (m.def ?? data.monsters.find((d) => d.id === m.type))?.name });
      found = true;
    }
  }
  // Eric 2026-12-29: a Search that turns up nothing says so (players couldn't tell it had worked).
  if (searching && !found && !searchedHeap) ctx.log(text.log.searchNothing);
  return found;
}

// How far Search reaches: everyone's reveal.searchRadius, + Detection.
export const searchReach = (state, data) => data.traps.reveal.searchRadius + (state.player.searchReach ?? 0);
// How far away anything can be spotted at all (Eric 2026-12-23: 2; Detection reaches farther).
export const spotReach = (state, data) => Math.max(data.traps.reveal.spotRange ?? 99, 0) + (state.player.searchReach ?? 0);

// Search (the Wait action): better odds on this turn's spotting roll next to you (revealByLight).
export function search(ctx) {
  ctx.state.searching = true;
}

// Wakes and alerts monsters near a spot; they come to look at (x, y). Also noise (smashing things).
export function alert(state, x, y, radius) {
  for (const m of state.monsters) {
    if (m.hp <= 0 || m.disguised || chebyshev(m.x, m.y, x, y) > radius) continue;
    m.asleep = false;
    if (!m.aware) m.heardAt = [x, y]; // checking out a sound, not after you yet (the '?' mark)
    m.aware = true;
    m.lastKnown = [x, y];
  }
}

// Moves a creature up to `steps` tiles; returns the slam damage if something stopped it early.
function push(ctx, who, dx, dy, steps) {
  const { state, data } = ctx;
  const isPlayer = who === state.player;
  for (let i = 0; i < steps; i++) {
    const nx = who.x + dx;
    const ny = who.y + dy;
    const blocked = !canEnter(state, nx, ny)
      || state.monsters.some((m) => m !== who && m.hp > 0 && occupies(m, nx, ny))
      || (!isPlayer && state.player.x === nx && state.player.y === ny);
    if (blocked) return data.config.combat.knockback.slamBonus;
    who.x = nx;
    who.y = ny;
  }
  return 0;
}

function hurtMonster(ctx, m, amount, def) {
  m.hp -= amount;
  m.aware = true;
  if (m.hp > 0) {
    if (isVisible(ctx.state, m)) ctx.log(ctx.text.log.trapDamageMonster, { monster: ctx.monsterDef(m).name, damage: amount });
    return;
  }
  if (isVisible(ctx.state, m)) ctx.killMonster(m, ctx.text.log.trapKillsMonster.replace('{trap}', lower(def)));
  else ctx.dropCarriedLight?.(m);
}

// Sets off a trap. victim: the player, a monster, or null (set off from a distance).
// Returns 'floor-changed' if the player fell through a sinkhole.
export function trigger(ctx, trap, victim) {
  const { state, data, text, log, rng } = ctx;
  const def = defOf(data, trap);
  const e = def.effect;
  const isPlayer = victim === state.player;
  const seen = state.visible?.has(key(trap.x, trap.y));
  const name = lower(def);
  // A trap going off: snap sound and a red *TRAP* over whoever set it off (if you can see it).
  if (!def.switch && (isPlayer || seen)) {
    ctx.sound?.('trap');
    ctx.popup?.({ x: trap.x, y: trap.y, text: text.popups.trap, kind: 'trap', id: isPlayer ? 'player' : victim?.id });
    // What it looks like going off (Sprites mode); who it caught, for the blood its damage sprays.
    ctx.trapFx?.({ id: trap.id, x: trap.x, y: trap.y, dir: trap.dir ?? null, victim: isPlayer ? 'player' : victim?.id ?? null });
  }

  if (def.switch) { // a drain grate: stepping on it finds it, and you open it
    if (!isPlayer) return null;
    log(text.log.grateUnderfoot);
    removeTrap(state, trap);
    ctx.activateSwitch(def.switch);
    return null;
  }
  if (isPlayer) log(def.origin === 'chest' ? text.log.chestTrapYou : text.log.trapYou, { trap: name });
  else if (victim && seen) log(text.log.trapMonster, { monster: ctx.monsterDef(victim).name, trap: name });
  else if (!victim && seen) log(text.log.trapRemote, { trap: name });
  if (seen || isPlayer) trap.known = true;

  if (e.alarmRadius) {
    alert(state, trap.x, trap.y, e.alarmRadius);
    log(text.log[def.alarmLine] ?? text.log.trapAlarm); // you hear it even out of sight
  }
  if (e.gas) puffGas(state, data, trap.x, trap.y, e.gas.density, e.gas.radius);
  if (e.flame) {
    ctx.env.flame(state, trap.x, trap.y, { intensity: e.flame.centerIntensity, turns: e.flame.turns });
    for (const [dx, dy] of DIRS_8) ctx.env.flame(state, trap.x + dx, trap.y + dy, { intensity: e.flame.ringIntensity, turns: e.flame.turns });
  }
  if (def.becomes) {
    setCell(state.grid, trap.x, trap.y, def.becomes);
    if (seen || isPlayer) log(text.log.trapRubble);
  }
  // A net drops (the goblin net): it lies there and holds like webs (terrain.json net).
  if (e.drops) setCell(state.grid, trap.x, trap.y, e.drops);
  if (def.consumed) {
    removeTrap(state, trap);
    // What's left of it lies there (looks only; traps.json leavesSpent, sprites.json spentTraps).
    if (def.leavesSpent) (state.spentTraps ??= []).push({ x: trap.x, y: trap.y, id: trap.id });
  }
  if (!victim) return null;

  // Sinkhole: the player drops a floor; a monster is gone.
  if (e.drop) {
    const damage = rollDamage(rng, e.damage);
    if (isPlayer) return ctx.dropToNextFloor(damage, name);
    if (seen) log(text.log.trapMonsterFalls, { monster: ctx.monsterDef(victim).name });
    victim.hp = 0;
    victim.fell = true; // no body: it's on the floor below
    return null;
  }

  if (def.origin === 'chest' && !isPlayer) return null; // a chest trap only hurts whoever opens it
  let damage = e.damage ? rollDamage(rng, e.damage) : 0;
  if (e.push && trap.dir) {
    const slam = push(ctx, victim, trap.dir[0], trap.dir[1], e.push);
    if (isPlayer) log(text.log.trapPushed);
    if (slam) { damage += slam; if (isPlayer) log(text.log.trapSlam, { damage: slam }); }
  }
  if (isPlayer) {
    const expert = state.player.trapExpert ?? 0; // Trap Expert: half damage; rank 2 holds half as long too
    if (damage && expert) damage = Math.max(1, Math.floor(damage / 2));
    const hold = e.hold && expert >= 2 ? Math.ceil(e.hold / 2) : e.hold;
    if (damage) { log(text.log.trapDamage, { damage }); ctx.damagePlayer(damage, name); }
    if (hold) { state.player.held = Math.max(state.player.held, hold); state.player.heldBy = e.drops ?? e.heldAs ?? 'trap'; log(text.log.trapHeld); }
  } else {
    // A snare or net can't keep everyone (holds.js): ghosts and slimes slip it, big creatures tear it, fire burns it.
    const hold = e.hold ? holdOn(state, victim, e.hold) : { turns: 0 };
    if (hold.clears) clearHolds(state, victim);
    if (hold.turns) { victim.held = Math.max(victim.held ?? 0, hold.turns); victim.heldBy = e.drops ?? e.heldAs ?? 'trap'; }
    if (damage) hurtMonster(ctx, victim, damage, def);
  }
  return null;
}

// Something landed on a tile (thrown flask, sling stone, arrow): set off a trap there.
export function triggerAt(ctx, x, y) {
  const trap = trapAt(ctx.state, x, y);
  if (!trap) return null;
  const victim = ctx.state.monsters.find((m) => m.hp > 0 && occupies(m, x, y)) ?? null;
  return trigger(ctx, trap, victim);
}

// The player moves toward a known trap. Made traps: work on disarming it (one turn per bump).
// Natural traps: the first bump warns, a second bump steps on it.
// Returns null to let the move go ahead, or true/false (turn used or not).
export function moveIntoKnownTrap(ctx, x, y) {
  const { state, data, text, log } = ctx;
  const trap = trapAt(state, x, y);
  const { player } = state;
  if (!trap?.known) return null;
  const def = defOf(data, trap);
  const k = key(x, y);
  if (def.switch) {
    removeTrap(state, trap);
    log(text.log.gasDrained);
    ctx.activateSwitch(def.switch);
    return true;
  }
  if (def.disarmable) {
    player.confirmTrap = null;
    const d = data.traps.disarm;
    trap.disarm += 1;
    alert(state, player.x, player.y, d.noiseRadius);
    if (trap.disarm >= d.turns) {
      removeTrap(state, trap);
      log(text.log.disarmDone, { trap: lower(def) });
      ctx.award?.('disarm', `${trap.x},${trap.y}`);
    } else log(text.log.disarmWork, { trap: lower(def), done: trap.disarm, total: d.turns });
    return true;
  }
  if (player.confirmTrap === k) return null;
  player.confirmTrap = k;
  log(text.log.trapConfirm, { trap: def.name, description: def.description });
  return false;
}

// Monsters that moved onto a trap this turn set it off. before: Map of monster -> 'x,y'.
export function checkMonsterSteps(ctx, before) {
  for (const m of ctx.state.monsters) {
    if (m.hp <= 0 || m.flies || before.get(m) === key(m.x, m.y)) continue; // flyers pass over floor traps
    for (const [tx, ty] of tilesOf(m)) {
      const trap = trapAt(ctx.state, tx, ty);
      if (trap && !defOf(ctx.data, trap).onOpen) { trigger(ctx, trap, m); break; }
    }
  }
  removeDead(ctx.state);
}

// Rope traps burn away in fire.
export function burnTraps(ctx) {
  const { state, data, text, log } = ctx;
  for (const trap of [...(state.traps ?? [])]) {
    const def = defOf(data, trap);
    if (!def.burnable || !state.env.get(key(trap.x, trap.y))?.burning) continue;
    removeTrap(state, trap);
    if (trap.known && state.visible?.has(key(trap.x, trap.y))) log(text.log.trapBurns, { trap: lower(def) });
  }
}

// Monsters in these families know the traps and walk around them.
export function knowsTraps(data, monsterDef) {
  return (data.traps?.knownByFamilies ?? []).includes(monsterDef.family);
}

