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
import { collectSources, computeLightMap, computeVisible, detectionRadius } from './lighting.js';
import { createEnvironment } from './environment.js';
import { chebyshev } from './grid.js';

export function createGame(data, runSeed) {
  const { config, text } = data;
  const dungeon = data.dungeons.blackWarren;
  const kit = config.player.startingKit;
  const findIn = (list) => list.find((item) => kit.includes(item.id));

  const env = createEnvironment(data);
  let state;
  let vision;

  const log = (template, values) => EventBus.emit('log', format(template, values));
  const monsterDef = (m) => data.monsters.find((d) => d.id === m.type);

  function derivePlayerStats(player) {
    const glow = player.light ? player.light.glow : 0;
    player.glow = glow;
    player.lightRadius = Math.min(config.light.maxRadius, glow);
  }

  function updateLight() {
    const fires = env.fireLights(state).map((f) => ({
      owner: 'fire', x: f.x, y: f.y,
      def: { id: 'fire', name: text.inspect.fireName, glow: f.glow, intensity: f.intensity, color: env.fireColor, shape: 'radial' },
    }));
    const sources = collectSources(state, data.lightSources, fires);
    state.light = computeLightMap(sources, vision, config);
    state.player.detection = detectionRadius(state, state.light, config);
  }

  function updateVisibility() {
    const before = new Set(visibleMonsterIds());
    updateLight();
    state.visible = computeVisible(state, vision, state.light, config);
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
      config, dungeon, monsters: data.monsters, roster: dungeon.activeRoster, terrain: data.terrain,
    }, floorRng);
    state.grid = floor.grid;
    state.monsters = floor.monsters;
    state.player.x = floor.start[0];
    state.player.y = floor.start[1];
    state.run.floor = number;
    state.memory = new Set();
    state.visible = null;
    state.groundLights = [];
    state.env = new Map();
    state.envRng = createRng(hashString(`${runSeed}:env:${number}`));
    vision = createVision(state.grid, state.terrain, state.env);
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
        facing: [0, 1],
        held: 0,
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
    if (monster.hp <= 0) killMonster(monster, text.log.playerKills);
    else log(text.log.playerHits, { target: def.name, damage: dealt });
  }

  function killMonster(monster, template) {
    const def = monsterDef(monster);
    monster.hp = 0;
    log(template, { target: def.name, monster: def.name });
    dropCarriedLight(monster, def);
  }

  function damagePlayer(amount, killerName) {
    state.player.hp -= amount;
    EventBus.emit('travel:interrupt');
    if (state.player.hp <= 0 && !state.dead) {
      state.dead = true;
      state.killer = killerName;
    }
  }

  // Creatures standing in fire or electrified water take damage.
  function hurtCreaturesInHazards(electrified = []) {
    const shocked = new Set(electrified.map(([x, y]) => key(x, y)));
    const { player } = state;
    if (env.isBurning(state, player.x, player.y)) {
      log(text.log.fireHitsYou, { damage: env.fireDamage });
      damagePlayer(env.fireDamage, text.death.fire);
    }
    if (shocked.has(key(player.x, player.y))) {
      log(text.log.shocked, { damage: env.lightningDamage });
      damagePlayer(env.lightningDamage, text.death.lightning);
    }
    for (const m of state.monsters) {
      if (m.hp <= 0) continue;
      let dmg = 0;
      if (env.isBurning(state, m.x, m.y)) dmg += env.fireDamage;
      if (shocked.has(key(m.x, m.y))) dmg += env.lightningDamage;
      if (!dmg) continue;
      m.hp -= dmg;
      m.aware = true;
      const seen = state.visible?.has(key(m.x, m.y));
      if (m.hp <= 0) { if (seen) killMonster(m, text.log.fireKillsMonster); else dropCarriedLight(m, monsterDef(m)); }
      else if (seen) log(text.log.fireHitsMonster, { monster: monsterDef(m).name, damage: dmg });
    }
    state.monsters = state.monsters.filter((m) => m.hp > 0);
  }

  // Applies an element to a tile (torch, and later spells, potions, traps).
  function applyElement(element, x, y) {
    const result = env.applyElement(state, element, x, y);
    if (result?.electrified) hurtCreaturesInHazards(result.electrified);
    return result;
  }

  function dropCarriedLight(monster, def) {
    if (!monster.carries) return;
    const lightDef = data.lightSources.find((l) => l.id === monster.carries);
    if (!lightDef?.droppedBurnTurns) return;
    state.groundLights.push({
      x: monster.x, y: monster.y, source: lightDef.id,
      turnsLeft: lightDef.droppedBurnTurns, total: lightDef.droppedBurnTurns,
    });
    log(text.log.torchDropped, { monster: def.name });
  }

  function burnGroundLights() {
    for (const g of state.groundLights) g.turnsLeft -= 1;
    const burnedOut = state.groundLights.filter((g) => g.turnsLeft <= 0);
    state.groundLights = state.groundLights.filter((g) => g.turnsLeft > 0);
    // Only mention it if the player can see it happen.
    if (burnedOut.some((g) => state.visible?.has(key(g.x, g.y)))) log(text.log.torchOut);
  }

  function monsterAttacks(monster) {
    const def = monsterDef(monster);
    const raw = rollDamage(state.combatRng, def.damage);
    const taken = applyArmor(raw, state.player.armor.armor, config.combat.minDamageTaken);
    log(text.log.monsterHits, { attacker: def.name, damage: taken });
    damagePlayer(taken, def.name);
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

  // Announce notable terrain when the player steps onto it (not on every step within it).
  function describeTerrainChange(fromCell, toCell) {
    if (fromCell === toCell) return;
    const line = text.terrainEnter?.[toCell];
    if (line) log(line);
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
    if (cmd.t === 'ignite') {
      if (player.light?.element !== 'fire' || chebyshev(player.x, player.y, cmd.x, cmd.y) !== 1) return false;
      const result = applyElement('fire', cmd.x, cmd.y);
      if (!result) { log(text.log.nothingToBurn); return false; }
      log(text.log.ignite, { target: state.terrain[getCell(state.grid, cmd.x, cmd.y)].name.toLowerCase() });
      return true;
    }
    if (cmd.t === 'move') {
      if (player.held > 0) { player.held -= 1; log(text.log.stuck); return true; }
      const nx = player.x + cmd.dx;
      const ny = player.y + cmd.dy;
      const target = monsterAt(state, nx, ny);
      if (target) { attackMonster(target); return true; }
      if (!isPassable(state, nx, ny)) return false;
      const fromCell = getCell(state.grid, player.x, player.y);
      player.x = nx;
      player.y = ny;
      player.facing = [cmd.dx, cmd.dy];
      const toCell = getCell(state.grid, nx, ny);
      describeTerrainChange(fromCell, toCell);
      player.held = state.terrain[toCell].holdsTurns ?? 0;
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
      updateLight(); // monsters react to where the player is now
      monstersAct();
      env.tick(state, state.envRng);
      hurtCreaturesInHazards();
      burnGroundLights();
      updateVisibility();
    }
    EventBus.emit('state:changed', state);
    if (state.dead) EventBus.emit('player:died', { floor: state.run.floor, killer: state.killer });
  });

  EventBus.on('run:restart', newRun);

  // Torch targeting preview: which tile catches, and the flammable region it could spread through.
  EventBus.on('torch:preview', ({ x, y }) => {
    if (!state) return;
    EventBus.emit('torch:previewResult', { target: [x, y], region: env.burnRegion(state, x, y) });
  });

  // Developer hook for testing elements that have no player source yet (cold, lightning, water).
  const dev = {
    apply(element, x, y) {
      const result = applyElement(element, x, y);
      updateVisibility();
      EventBus.emit('state:changed', state);
      return result;
    },
  };

  return { start: newRun, getState: () => state, dev };
}
