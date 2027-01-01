// How monsters treat each other and the player: perception and stances (data/factions.json).
//
// A monster's stance toward something is decided in this order (docs/creatures.md §3c):
//   1. status effect (fear: flees everything)
//   2. its leader's orders (followers fight whatever the leader fights; handled in monster-ai)
//   3. morale (badly hurt: runs)
//   4. the monster's own exceptions (monsters.json "stances": by monster id, faction, or "*")
//   5. the faction grid (factions.json "grid")
//   6. size defaults: hunters only hunt things their size or smaller, and things flee bigger
//      hunters. Size rules never change how anything treats the player.
// state.rules = { factions, defs, woundedBelow, noticeTurns } is set by game.js at the start of a run.

import { distanceTo } from './creatures.js?v=0.20.34';

export const PLAYER = 'player';
const HOSTILE = new Set(['hunts', 'huntsWounded', 'attacksAdjacent', 'ambush']);
const CHASES = new Set(['hunts', 'huntsWounded']);

export function initRules(state, data) {
  state.rules = {
    factions: data.factions,
    defs: new Map(data.monsters.map((d) => [d.id, d])),
    woundedBelow: data.config.hunting.woundedBelow,
    noticeTurns: data.config.stealth.noticeTurns,
    undead: data.config.undead ?? {},
    unreachable: data.config.unreachable ?? { hideRadius: 10, searchSteps: 12 },
    holds: data.config.holds ?? {}, // webs, nets and snares on monsters (holds.js)
  };
}

const defOf = (state, m) => m.def ?? state.rules.defs.get(m.type);
const sizeRank = (state, cls) => state.rules.factions.sizeClasses.indexOf(cls ?? 'medium');

// Who something is, for stance lookups: { id, faction, size }.
export function who(state, target) {
  if (target === PLAYER || target === state.player) {
    const p = state.rules.factions.factions.player;
    return { id: PLAYER, faction: PLAYER, size: p.size };
  }
  const d = defOf(state, target);
  return { id: d.id, faction: d.faction, size: d.sizeClass };
}

// Steps 4 and 5: the monster's exceptions, then its faction's row. Returns [stance, fromException].
function baseStance(state, def, t) {
  const own = def.stances ?? {};
  const exception = own[t.id] ?? own[t.faction] ?? own['*'];
  if (exception) return [exception, true];
  return [state.rules.factions.grid[def.faction]?.[t.faction] ?? 'ignores', false];
}

export function isWounded(state, m) {
  return m.hp < m.maxHp * state.rules.woundedBelow;
}

// The stance monster m takes toward target (a monster, or PLAYER).
export function stanceToward(state, m, target) {
  if (m.status?.fear > 0) return 'flees';
  // Same side (one home: a camp, a nest): always allies, whatever their kinds (Eric).
  if (m.side && target !== PLAYER && target?.side === m.side) return 'defends';
  const def = defOf(state, m);
  const t = who(state, target);
  // Lone predators (monsters.json lonePredator: the Basilisk, Bears, Spiders...; Eric 2026-12-23): allied
  // with no one. Any other creature its size or smaller it hunts; a bigger one it fights if it comes close.
  // Its own kind it leaves alone (kin: the Giant Spider's spiderlings). Its own exceptions still count.
  if (def.lonePredator && t.id !== PLAYER) {
    if (t.id === def.id || def.kin?.includes(t.id)) return 'ignores';
    if (def.stances?.[t.id]) return def.stances[t.id];
    return sizeRank(state, t.size) > sizeRank(state, def.sizeClass) ? 'attacksAdjacent' : 'hunts';
  }
  let [stance, exception] = baseStance(state, def, t);
  if (stance === 'ambush' && m.disguised === false) stance = 'hunts'; // a sprung mimic comes after you (slowly)
  if (t.id === PLAYER) return stance;
  // The same kind never fights (Eric 2026-12-23: not even two goblin tribes); helping each other still counts.
  if (t.id === def.id && HOSTILE.has(stance)) return 'ignores';
  const rules = state.rules.factions.sizeRules;
  const bigger = sizeRank(state, t.size) > sizeRank(state, def.sizeClass);
  // sizeRules.skip: factions that go for another faction whatever its size (beastkin -> the undead).
  if (rules.skip?.[def.faction]?.includes(t.faction)) exception = true;
  if (bigger && !exception && rules.huntOnlySameSizeOrSmaller && (CHASES.has(stance) || stance === 'ambush')) stance = 'avoids';
  if (bigger && rules.fleeBiggerHunters && (stance === 'ignores' || stance === 'avoids')) {
    const theirs = stanceToward(state, target, m); // its full stance (a lone predator's own rule too); it is the bigger one, so this never loops
    if (CHASES.has(theirs)) stance = 'flees';
  }
  return stance;
}

export const isHostile = (stance) => HOSTILE.has(stance);
export const chases = (stance, wounded) => stance === 'hunts' || (stance === 'huntsWounded' && wounded);

// Monsters this one notices: in sight range and line of sight (monsters see each other
// without light), plus anything struggling in a web within its vibration sense.
export function perceive(state, m, def, vision) {
  const r = state.rules.factions.ranges;
  const sight = def.senses?.sight ?? r.sight;
  const feel = def.senses?.vibration ?? 0;
  const out = [];
  for (const o of state.monsters) {
    if (o === m || o.hp <= 0 || o.disguised) continue;
    const d = distanceTo(m, o.x, o.y);
    const inWeb = feel && o.held > 0 && o.heldBy === 'web' && d <= feel;
    if (inWeb || (d <= sight && vision.canSee(m.x, m.y, o.x, o.y, sight))) out.push({ c: o, d });
  }
  return out;
}

// Leaders pull in followers of the listed kinds nearby (monsters.json "group").
export function recruit(state, leader, def) {
  const g = def.group;
  for (const o of state.monsters) {
    if (o === leader || o.hp <= 0 || o.leader || !g.recruits.includes(o.type)) continue;
    if (distanceTo(leader, o.x, o.y) <= g.recruitRadius) o.leader = leader.id;
  }
}

export function leaderOf(state, m) {
  if (!m.leader) return null;
  // A dead leader isn't forgotten here: removeDead() sees who followed it and routs them.
  return state.monsters.find((o) => o.id === m.leader && o.hp > 0) ?? null;
}

export function tickStatus(m) {
  if (!m.status) return;
  for (const k of Object.keys(m.status)) if (m.status[k] > 0) m.status[k] -= 1;
}
