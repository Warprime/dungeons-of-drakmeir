// Dev tool (never shipped): a scripted hero that fights the boss, sending the game's own commands.
// Tactics:
//   melee    walk in and trade blows; never drinks
//   potions  melee, and drinks a Healing Potion below 35% health (Regeneration below 60% if no Healing),
//            and an Antidote when poisoned (potions are known from the start: config identification.potionsKnown)
//   items    potions, and opens with what it carries: each Flame potion thrown and each wand zapped once,
//            at the boss 2-5 squares away, while nothing is next to the hero
// It fights whatever is next to it (the boss first, then the weakest), otherwise walks to the nearest
// foe that knows it's there (within 6), else to the boss. A fight that runs out of turns is a stalemate.

import { loadModule } from './load.mjs';

const DIRS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const PERK_ORDER = ['strong', 'tough', 'hardy', 'bloodthirsty', 'alchemist'];

export async function fightTools(data) {
  const { EventBus } = await loadModule(data, 'core/event-bus.js');
  const { canEnter } = await loadModule(data, 'game/movement.js');
  const { monsterAt, distanceTo } = await loadModule(data, 'game/creatures.js');
  const { pendingOffer } = await loadModule(data, 'game/progression.js');
  return { EventBus, canEnter, monsterAt, distanceTo, pendingOffer };
}

// Next step from (x, y) toward any square next to `target` (breadth-first over enterable squares;
// other monsters block, but a monster on the first step is returned so the hero can cut through).
// If no square next to it can be reached (a Crocodile in deep water), heads for the reachable square
// closest to it, wading as little as possible, and returns [0, 0] once there (wait for it).
const WADE = { 'water-foot': 0, 'water-knee': 1, 'water-waist': 2, 'water-chest': 3 };
// through(m): monsters the path may go through anywhere (the Blob's cells: cut a way in).
function stepToward(state, ft, target, avoid, maxNodes = 3000, through = null) {
  const { x, y } = state.player;
  const W = state.grid.width;
  const seen = new Map([[y * W + x, null]]);
  const queue = [[x, y]];
  const firstStep = (k) => {
    let prev = seen.get(k);
    while (prev != null && prev !== y * W + x) { k = prev; prev = seen.get(k); }
    return [k % W - x, Math.floor(k / W) - y];
  };
  let best = null;
  for (let head = 0; head < queue.length && head < maxNodes; head++) {
    const [cx, cy] = queue[head];
    const d = ft.distanceTo(target, cx, cy);
    if (d === 1) return firstStep(cy * W + cx);
    const score = d + (WADE[state.grid.cells[cy * W + cx]] ?? 0);
    if (!best || score < best[0]) best = [score, cy * W + cx];
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      const k = ny * W + nx;
      if (seen.has(k) || avoid.has(k) || !ft.canEnter(state, nx, ny)) continue;
      const m = ft.monsterAt(state, nx, ny);
      if (m && m !== target && head > 0 && !through?.(m)) continue; // only the very first step may go through a monster (attack it)
      seen.set(k, cy * W + cx);
      queue.push([nx, ny]);
    }
  }
  if (!best || best[1] === y * W + x) return [0, 0];
  return firstStep(best[1]);
}

const near = (state, ft, m) => ft.distanceTo(m, state.player.x, state.player.y) <= 1;

// One fight from the lair door. Returns { win, turns, hpLeft (lowest health on the way), drank, threw, killer, bossHpLeft }.
export function fight(game, data, ft, tactic, maxTurns = 400) {
  const dev = game.dev;
  const door = dev.lairDoor();
  if (door) dev.teleport(...door);
  const state = game.getState();
  const p = state.player;
  const boss = state.lairBoss ?? state.monsters.find((m) => m.boss);
  let last = null;
  const send = (cmd) => { last = cmd; ft.EventBus.emit('command', cmd); };
  let drank = 0;
  let threw = 0;
  const start = state.run.turn;
  let stuck = 0;
  const avoid = new Set(); // squares the game wouldn't let the hero onto (a locked chest)
  const tried = new Set(); // items already thrown or zapped (each once)
  let low = p.hp / p.maxHp; // lowest health in the fight (a kill's level-up heals you in full)
  while (!state.dead && !state.bossSlain && boss.hp > 0 && state.run.turn - start < maxTurns) {
    // A level-up card holds every command: pick a perk first.
    while (p.pendingPerks) {
      const offer = ft.pendingOffer(state, data.progression);
      if (!offer?.perks.length) { p.pendingPerks = 0; break; }
      ft.EventBus.emit('perk:choose', PERK_ORDER.find((id) => offer.perks.includes(id)) ?? offer.perks[0]);
    }
    const before = state.run.turn;
    const item = (test) => p.pack.find((i) => test(i.id, i.uid));
    const heal = item((id) => id === 'potion-healing');
    const regen = item((id) => id === 'potion-regeneration');
    const antidote = item((id) => id === 'potion-antidote');
    if (tactic !== 'melee' && heal && p.hp < 0.35 * p.maxHp) { send({ t: 'drink', uid: heal.uid }); drank++; }
    else if (tactic !== 'melee' && !heal && regen && p.hp < 0.6 * p.maxHp) { send({ t: 'drink', uid: regen.uid }); drank++; }
    else if (tactic !== 'melee' && antidote && p.conditions.poison) { send({ t: 'drink', uid: antidote.uid }); drank++; }
    else if (tactic === 'items' && state.visible?.has?.(`${boss.x},${boss.y}`) && ft.distanceTo(boss, p.x, p.y) <= 5 && ft.distanceTo(boss, p.x, p.y) >= 2
      && !state.monsters.some((m) => m.hp > 0 && m.aware && near(state, ft, m))
      && item((id, uid) => (id === 'potion-flame' || /^(wand|staff)-/.test(id)) && !tried.has(uid))) {
      const flame = item((id, uid) => id === 'potion-flame' && !tried.has(uid));
      const wand = item((id, uid) => /^(wand|staff)-/.test(id) && !tried.has(uid));
      tried.add((flame ?? wand).uid);
      if (flame) send({ t: 'throw', uid: flame.uid, x: boss.x, y: boss.y });
      else send({ t: 'zap', uid: wand.uid, x: boss.x, y: boss.y });
      threw++;
    } else if (process.env.SIM_BLOB_CUT && boss.def?.blob && !near(state, ft, boss)) {
      // The Blob: cut the shortest way in to the core (a player wouldn't trade blows with cells that regrow).
      const step = stepToward(state, ft, boss, avoid, 3000, (m) => m.blobCore === boss.id);
      send(step && (step[0] || step[1]) ? { t: 'move', dx: step[0], dy: step[1] } : { t: 'wait' });
    } else {
      const foes = state.monsters.filter((m) => m.hp > 0 && (m === boss || m.aware) && near(state, ft, m));
      const target = foes.includes(boss) ? boss : foes.sort((a, b) => a.hp - b.hp)[0];
      if (target) {
        const tx = Math.max(target.x, Math.min(p.x, target.x + (target.size ?? 1) - 1));
        const ty = Math.max(target.y, Math.min(p.y, target.y + (target.size ?? 1) - 1));
        send({ t: 'move', dx: Math.sign(tx - p.x), dy: Math.sign(ty - p.y) });
      } else {
        // Walk to the nearest foe that knows you're here (the court first), else to the boss.
        const awake = state.monsters.filter((m) => m.hp > 0 && m !== boss && m.aware && (m.side ? m.side === boss.side : true)
          && ft.distanceTo(m, p.x, p.y) <= 6);
        const goal = awake.sort((a, b) => ft.distanceTo(a, p.x, p.y) - ft.distanceTo(b, p.x, p.y))[0] ?? boss;
        const step = stepToward(state, ft, goal, avoid);
        send(step && (step[0] || step[1]) ? { t: 'move', dx: step[0], dy: step[1] } : { t: 'wait' });
      }
    }
    if (!state.dead && !(boss.hp <= 0)) low = Math.min(low, p.hp / p.maxHp);
    if (state.run.turn === before) { // the command did nothing: a known trap needs the same step twice
      if (last?.t === 'move') send(last);
      if (state.run.turn === before) {
        if (last?.t === 'move') avoid.add((p.y + last.dy) * state.grid.width + p.x + last.dx);
        send({ t: 'wait' });
        if (++stuck > 40) break;
      }
    }
  }
  return {
    win: !state.dead && (state.bossSlain || boss.hp <= 0),
    stalemate: !state.dead && boss.hp > 0,
    turns: state.run.turn - start,
    hpLeft: state.dead ? 0 : low,
    drank, threw,
    killer: state.dead ? (state.killer?.name ?? state.killer ?? '?') : null,
    bossHpLeft: Math.max(0, boss.hp) / boss.maxHp,
    traits: boss.promo?.traits ?? [],
  };
}
