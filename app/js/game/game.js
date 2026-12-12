// Game state + command processing. Listens for 'command' and 'run:restart';
// emits 'state:changed', 'log', 'travel:interrupt', 'player:died'.
// Every accepted player command is recorded in state.run.commands (replays / leaderboard checks later).

import { EventBus } from '../core/event-bus.js';
import { createRng, hashString } from '../core/rng.js';
import { format } from '../util/format.js';
import { generateFloor } from './floor-gen.js';
import { createVision } from './vision.js';
import { rollDamage, applyArmor } from './combat.js';
import { runMonsterTurn, monsterAt, isPassable } from './monster-ai.js';
import { getCell, key } from './grid.js';

export function createGame(data, runSeed) {
  const { config, text } = data;
  const dungeon = data.dungeons.blackWarren;
  const kit = config.player.startingKit;
  const findIn = (list) => list.find((item) => kit.includes(item.id));

  let state;
  let vision;

  const log = (template, values) => EventBus.emit('log', format(template, values));
  const monsterDef = (m) => data.monsters.find((d) => d.id === m.type);

  function derivePlayerStats(player) {
    const glow = player.light ? player.light.glow : 0;
    player.glow = glow;
    player.lightRadius = Math.min(config.light.maxRadius, glow);
    player.detection = Math.max(config.light.minDetection,
      glow * config.light.detectionPerGlow + (player.armor.noise ?? 0));
  }

  function updateVisibility() {
    const before = new Set(visibleMonsterIds());
    state.visible = vision.visibleFrom(state.player.x, state.player.y, state.player.lightRadius);
    for (const k of state.visible.keys()) state.memory.add(k);
    const newlySeen = visibleMonsterIds().some((id) => !before.has(id));
    if (newlySeen) EventBus.emit('travel:interrupt');
  }

  function visibleMonsterIds() {
    if (!state.visible) return [];
    return state.monsters.filter((m) => m.hp > 0 && state.visible.has(key(m.x, m.y))).map((m) => m.id);
  }

  function enterFloor(number) {
    const floorRng = createRng(hashString(`${runSeed}:floor:${number}`));
    const floor = generateFloor({
      config, dungeon, monsters: data.monsters, roster: dungeon.phase1Roster,
    }, floorRng);
    state.grid = floor.grid;
    state.monsters = floor.monsters;
    state.player.x = floor.start[0];
    state.player.y = floor.start[1];
    state.run.floor = number;
    state.memory = new Set();
    state.visible = null;
    vision = createVision(state.grid, state.terrain);
    updateVisibility();
  }

  function newRun() {
    state = {
      run: { seed: runSeed, floor: 1, commands: [], turn: 0 },
      combatRng: createRng(hashString(`${runSeed}:combat`)),
      terrain: data.terrain,
      player: {
        hp: config.player.health,
        maxHp: config.player.health,
        weapon: findIn(data.weapons.melee),
        armor: findIn(data.armor.body),
        light: findIn(data.lightSources),
        upgrade: 0,
      },
      refilledFloors: new Set([1]),
      dead: false,
      killer: null,
    };
    derivePlayerStats(state.player);
    enterFloor(1);
    log(text.log.welcome);
    EventBus.emit('state:changed', state);
  }

  function attackMonster(monster) {
    const def = monsterDef(monster);
    const { player } = state;
    const raw = rollDamage(state.combatRng, player.weapon.damage, player.upgrade);
    const dealt = applyArmor(raw, def.armor, config.combat.minDamageTaken);
    monster.hp -= dealt;
    monster.aware = true;
    monster.lastKnown = [player.x, player.y];
    if (monster.hp <= 0) log(text.log.playerKills, { target: def.name });
    else log(text.log.playerHits, { target: def.name, damage: dealt });
  }

  function monsterAttacks(monster) {
    const def = monsterDef(monster);
    const raw = rollDamage(state.combatRng, def.damage);
    const taken = applyArmor(raw, state.player.armor.armor, config.combat.minDamageTaken);
    state.player.hp -= taken;
    log(text.log.monsterHits, { attacker: def.name, damage: taken });
    EventBus.emit('travel:interrupt');
    if (state.player.hp <= 0 && !state.dead) {
      state.dead = true;
      state.killer = def.name;
    }
  }

  function monstersAct() {
    for (const monster of state.monsters) {
      if (monster.hp <= 0 || state.dead) continue;
      for (const event of runMonsterTurn(state, monster, vision)) {
        if (event.type === 'notice') {
          log(text.log.monsterNotices, { monster: monsterDef(monster).name });
          EventBus.emit('travel:interrupt');
        }
        if (event.type === 'attack') monsterAttacks(monster);
      }
    }
    state.monsters = state.monsters.filter((m) => m.hp > 0);
  }

  function descend() {
    const next = state.run.floor + 1;
    enterFloor(next);
    log(text.log.descend, { floor: next });
    if (config.stairs.refillOncePerFloor && !state.refilledFloors.has(next)) {
      state.refilledFloors.add(next);
      const missing = state.player.maxHp - state.player.hp;
      const amount = Math.round(missing * config.stairs.healFractionOfMissing);
      if (amount > 0) {
        state.player.hp += amount;
        log(text.log.recover, { amount });
      }
    }
  }

  // Returns true if the command used the player's turn.
  function applyCommand(cmd) {
    const { player } = state;
    if (cmd.t === 'wait') return true;
    if (cmd.t === 'descend') {
      const cell = getCell(state.grid, player.x, player.y);
      if (state.terrain[cell].action !== 'descend') return false;
      descend();
      return 'floor-changed';
    }
    if (cmd.t === 'move') {
      const nx = player.x + cmd.dx;
      const ny = player.y + cmd.dy;
      const target = monsterAt(state, nx, ny);
      if (target) { attackMonster(target); return true; }
      if (!isPassable(state, nx, ny)) return false;
      player.x = nx;
      player.y = ny;
      return true;
    }
    return false;
  }

  EventBus.on('command', (cmd) => {
    if (!state || state.dead) return;
    const result = applyCommand(cmd);
    if (!result) { EventBus.emit('travel:interrupt'); return; }
    state.run.commands.push(cmd);
    state.run.turn += 1;
    if (result !== 'floor-changed') {
      monstersAct();
      updateVisibility();
    }
    EventBus.emit('state:changed', state);
    if (state.dead) EventBus.emit('player:died', { floor: state.run.floor, killer: state.killer });
  });

  EventBus.on('run:restart', newRun);

  return { start: newRun, getState: () => state };
}
