// Game state + command processing. Listens for 'command' and 'run:restart';
// emits 'state:changed', 'log', 'travel:interrupt', 'player:died'.
// Every accepted player command is recorded in state.run.commands (replays / leaderboard checks later).

import { EventBus } from '../core/event-bus.js?v=0.16.0';
import { createRng, hashString } from '../core/rng.js?v=0.16.0';
import { format } from '../util/format.js?v=0.16.0';
import { generateFloor } from './floor-gen.js?v=0.16.0';
import { createVision } from './vision.js?v=0.16.0';
import { rollDamage, applyArmor } from './combat.js?v=0.16.0';
import { runMonsterTurn, monsterAt, isPassable, tearFree } from './monster-ai.js?v=0.16.0';
import { tilesOf, isVisible, distanceTo, removeDead } from './creatures.js?v=0.16.0';
import { getCell, setCell, key } from './grid.js?v=0.16.0';
import { line } from './projectiles.js?v=0.16.0';
import { collectSources, computeLightMap, computeVisible, detectionRadius } from './lighting.js?v=0.16.0';
import { createEnvironment } from './environment.js?v=0.16.0';
import { chebyshev, DIRS_8 } from './grid.js?v=0.16.0';
import { buildCatalog, createItemFactory, newItem, itemName } from './items.js?v=0.16.0';
import { drink, throwItem, read, tickPlayerConditions, assignAppearances, throwPath } from './consumables.js?v=0.16.0';
import { zap, rechargeStaffs, shoot, fillQuiver, boltPath, boltArea, shotPath } from './magic.js?v=0.16.0';
import { emptyEquipment, slotsFor, equip, deriveStats } from './equipment.js?v=0.16.0';
import { playerAttack, canReach, hitTerrain, knockbackOutcome } from './combat-traits.js?v=0.16.0';
import { pickUp, drop, equipItem, unequipSlot } from './player-actions.js?v=0.16.0';
import { moveIntoChest, burnChests } from './chests.js?v=0.16.0';
import { snapshot, encode } from './save-code.js?v=0.16.0';
import { createBeats } from './turn-beats.js?v=0.16.0';
import { initRules } from './behaviour.js?v=0.16.0';
import { promoteFloor, fullName } from './promotion.js?v=0.16.0';
import { tellTale } from './lore.js?v=0.16.0';
import { planWater } from './water-plan.js?v=0.16.0';
import { jewelryEffects, jewelryTurn } from './jewelry.js?v=0.16.0';
import { CAST_EVENTS, resolveCast, sweepRisen, makeRisen, chantBonus } from './monster-casting.js?v=0.16.0';
import { applyPerks, grantXp, firstTime, killXp, takePerk, pendingOffer, levelFor, maxHpFor } from './progression.js?v=0.16.0';
import { tickGas, onPlayerMoved, drainChamber, toxicDamageAt, gasAt, gasRegion } from './gas.js?v=0.16.0';
import { revealByLight, search, trigger, triggerAt, trapAt, moveIntoKnownTrap, checkMonsterSteps, burnTraps, knowsTraps } from './traps.js?v=0.16.0';

export function createGame(data, dungeon) {
  let runSeed = 0;
  let mode = 'daily';
  const { config, text } = data;
  // Bosses are monsters too (same lookup everywhere).
  const catalog = buildCatalog(data);
  const factory = createItemFactory();
  // Pack size grows with the Pack Mule perk.
  const eqConfig = { offHandAllowed: data.weapons.offHandAllowed, get backpackSize() { return config.inventory.backpackSize + (state?.player?.packBonus ?? 0); } };

  const env = createEnvironment(data);
  let state;
  let vision;

  // Everything the player sees during a turn goes through beats, so it can play back in order.
  const beats = createBeats((event, payload) => EventBus.emit(event, payload), config.turnPlayback, text);
  const show = (event, payload) => beats.present(event, payload);
  const sound = (name) => show('sfx', { name });
  const logTail = []; // last lines, for the debug report
  const log = (template, values) => {
    const line = format(template, values);
    logTail.push(`${state?.run?.turn ?? 0}: ${line}`);
    if (logTail.length > 40) logTail.shift();
    show('log', line);
  };
  // Promoted monsters (champions, uniques, bosses) carry their own boosted copy in m.def.
  const monsterDef = (m) => m.def ?? data.monsters.find((d) => d.id === m.type);
  const promoCtx = { monsters: data.monsters, names: data.names, promotions: data.promotions, factions: data.factions };

  function refreshStats() {
    const p = state.player;
    deriveStats(p, catalog, data);
    // Rings and amulets (jewelry.js) add to the same stats perks do.
    const gear = jewelryEffects(p, catalog, data).effects;
    p.gear = gear;
    applyPerks(p, prog, gear);
    const gearHp = gear.maxHp ?? 0;
    if (gearHp !== (p.gearMaxHp ?? 0)) { // put on: the new health comes with it; taken off: it goes (never below 1)
      const d = gearHp - (p.gearMaxHp ?? 0);
      p.gearMaxHp = gearHp;
      p.maxHp += d;
      p.hp = Math.max(1, Math.min(p.maxHp, p.hp + d));
    }
    if (gear.glow) { // Ring of Light, Starlight, and the stealth items (negative)
      p.glow = Math.max(0, p.glow + gear.glow);
      p.lightRadius = Math.min(config.light.maxRadius, p.glow);
      if (p.light) p.light = { ...p.light, glow: p.glow };
      else if (p.glow > 0) p.light = { id: 'inner-glow', name: text.inspect.innerGlow, glow: p.glow, color: '#e6f2a0', shape: 'radial' };
    }
    if (p.conditions?.glow) { // Glow potion
      p.glow = Math.max(p.glow, p.conditions.glow.value);
      p.lightRadius = Math.min(config.light.maxRadius, p.glow);
      if (!p.light) p.light = { id: 'inner-glow', name: text.inspect.innerGlow, glow: p.glow, color: '#e6f2a0', shape: 'radial' };
      else p.light = { ...p.light, glow: p.glow, shape: 'radial' };
    }
  }

  // A found item: an enchantment it rolled stays hidden (blue, no +N) until identified or equipped.
  function lootItem(l) {
    const it = newItem(factory, catalog, l.itemId, l.upgrade ?? 0);
    if (it.upgrade) it.hidden = true;
    if (l.curse) { it.curse = l.curse; it.curseHidden = true; } // shows when worn or identified
    return it;
  }

  // What a disguised monster looks like: 'chest', or an item's name.
  const disguiseName = (m) => (m.disguisedAs ? text.disguises[m.disguisedAs] : catalog.get(m.disguiseItem)?.name);

  // Levelling (progression.js): XP, levels, perks.
  const prog = data.progression;
  const progCtx = () => ({ state, prog, baseHealth: config.player.health, log, show, text, format });
  const award = (event, id, values) => firstTime(progCtx(), event, `${event}:${state.run.floor}:${id}`, values);

  // Context handed to combat and inventory helpers.
  const ctx = () => ({
    award, sound, popup: (p) => show('fx:popup', p),
    state, data, catalog, eqConfig, text, log, refreshStats, killMonster, markBurned, rng: state.combatRng,
    env, applyElement, damagePlayer, monsterDef,
    fx: (effect) => { sound('shoot'); show('fx:shot', effect); }, // cosmetic projectile effects
    onPickup: () => refillQuiver(true),
    catalog, spawnLoot: (x, y, c) => state.items.push(c.gold ? { x, y, gold: c.gold } : { x, y, item: lootItem(c) }),
    dungeon, activateSwitch: (kind) => { if (kind === 'drain') drainChamber(state); },
    vision, dropToNextFloor, dropCarriedLight: (m) => dropCarriedLight(m, monsterDef(m)),
    landed: (x, y) => triggerAt(ctx(), x, y), // something thrown or shot came down here
  });

  function giveStartingKit(player) {
    for (const id of config.player.startingKit) {
      const item = newItem(factory, catalog, id);
      player.pack.push(item);
      const slots = slotsFor(catalog, eqConfig, item);
      if (slots.length) equip(player, catalog, eqConfig, item.uid, slots[0]);
    }
  }

  function updateKnockbackPreview() {
    const { player } = state;
    state.knockbackPreview = [];
    if (!player.stats.traits.has('knockback')) return;
    for (const m of state.monsters) {
      if (m.hp <= 0 || distanceTo(m, player.x, player.y) !== 1 || !isVisible(state, m) || m.disguised) continue;
      const outcome = knockbackOutcome(state, data, m, Math.sign(m.x - player.x), Math.sign(m.y - player.y), player.stats.knockbackDistance);
      if (outcome) state.knockbackPreview.push({ id: m.id, x: m.x, y: m.y, ...outcome });
    }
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
    // Glass Ooze: only seen in good light.
    for (const m of state.monsters) {
      const def = monsterDef(m);
      m.hidden = !!def.visibleBrightness && (state.light.get(key(m.x, m.y))?.brightness ?? 0) < def.visibleBrightness;
    }
    // Entering the lair.
    if (state.lair && !state.lairAnnounced) {
      const { x, y } = state.player;
      const r = state.lair;
      if (x >= r.x0 - 2 && x <= r.x1 + 2 && y >= r.y0 - 2 && y <= r.y1 + 2) {
        state.lairAnnounced = true;
        log(text.log.bossRoom);
        const boss = state.monsters.find((m) => m.boss && m.hp > 0 && m.promo?.name);
        if (boss) log(text.log.bossNamed, { name: fullName(boss, monsterDef(boss)) });
        if (boss && monsterDef(boss).regeneration) log(text.log.bossFireHint); // fire is the way to win (braziers, oil)
      }
    }
    // 'lockIn' lairs seal once you're all the way inside.
    if (state.lair && dungeon.boss?.leash === 'lockIn' && !state.lairSealed) {
      const { x, y } = state.player;
      const r = state.lair;
      if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) { state.lairSealed = true; sealLair(); }
    }
    updateKnockbackPreview();
    if (revealByLight(ctx())) EventBus.emit('travel:interrupt');
    const newlySeen = visibleMonsterIds().some((id) => !before.has(id));
    if (newlySeen) EventBus.emit('travel:interrupt');
  }

  function visibleMonsterIds() {
    if (!state.visible) return [];
    return state.monsters.filter((m) => m.hp > 0 && state.visible.has(key(m.x, m.y))).map((m) => m.id);
  }

  function enterFloor(number) {
    const floorRng = createRng(hashString(`${runSeed}:floor:${number}`));
    state.run.wanderingBeforeFloor = state.run.wanderingSpawned ?? null; // saved, so this floor rebuilds the same
    const floor = generateFloor({
      config, dungeon, monsters: data.monsters, roster: dungeon.activeRoster, terrain: data.terrain,
      waterPlan: planWater(dungeon.water, runSeed, state.run.totalFloors, config.floors.width, config.floors.height)[number - 1],
      floorNumber: number, totalFloors: state.run.totalFloors, wanderingAllowed: !state.run.wanderingSpawned, traps: data.traps, homes: data.homes, weapons: data.weapons, armor: data.armor, jewelry: data.jewelry,
    }, floorRng);
    if (floor.wandering) state.run.wanderingSpawned = floor.wandering;
    state.lair = floor.lair;
    state.lairAnnounced = false;
    state.lairSealed = false;
    state.lairSeal = [];
    state.run.floor = number;
    if (number > 1) award('newFloor', 'arrived'); // first visit only (stairs are two-way)
    state.grid = floor.grid;
    state.monsters = floor.monsters;
    promoteFloor(promoCtx, dungeon, state.monsters, createRng(hashString(`${runSeed}:promote:${number}`)), number);
    state.homeNames = new Map(state.monsters.filter((m) => m.home).map((m) => [m.side, m.home.name]));
    state.sideKills = new Set();
    for (const m of state.monsters) m.knowsTraps = knowsTraps(data, monsterDef(m));
    state.traps = floor.traps ?? [];
    state.gasVents = floor.gasVents ?? [];
    state.chests = floor.chests ?? [];
    state.corpses = floor.corpses ?? [];
    state.chamber = floor.chamber ? { ...floor.chamber, triggered: false, level: 0, turns: 0, drained: false } : null;
    state.items = floor.loot.map((l) => (l.gold ? { x: l.x, y: l.y, gold: l.gold } : { x: l.x, y: l.y, item: lootItem(l) }));
    state.tileHp = new Map();
    state.player.x = floor.start[0];
    state.player.y = floor.start[1];
    // Floor 1: you walk in from daylight. The start is the entrance, lit in a cone down the most open direction.
    state.fixedLights = [];
    if (number === 1 && dungeon.entrance) {
      const [sx, sy] = floor.start;
      const open = (x, y) => { const c = getCell(state.grid, x, y); return c !== null && !data.terrain[c].blocksMove; };
      const reach = ([dx, dy]) => { let n = 0; while (n < 8 && open(sx + dx * (n + 1), sy + dy * (n + 1))) n++; return n; };
      // Light comes in from the nearest rock behind you (the way in) and spreads away from it.
      const facing = DIRS_8.reduce((best, d) => {
        const score = (v) => (8 - reach([-v[0], -v[1]])) * 10 + reach(v);
        return score(d) > score(best) ? d : best;
      }, DIRS_8[0]);
      setCell(state.grid, sx, sy, 'entrance');
      state.fixedLights.push({ x: sx, y: sy, source: dungeon.entrance.light, facing });
    }
    state.run.floor = number;
    state.memory = new Set();
    state.visible = null;
    state.groundLights = [];
    state.env = new Map();
    state.envRng = createRng(hashString(`${runSeed}:env:${number}`));
    // Combat rolls restart per floor, so a run continued from a save code plays out the same.
    state.combatRng = createRng(hashString(`${runSeed}:combat:${number}`));
    vision = createVision(state.grid, state.terrain, state.env);
    updateVisibility();
    if (number === state.run.totalFloors) log(text.log.finalFloor);
  }

  let preset = 'standard';

  // restore: a decoded save-code snapshot (see save-code.js), or null for a fresh run.
  function newRun(restore = null) {
    EventBus.emit('run:starting'); // UI clears the old run before the new one logs anything
    state = {
      run: { seed: runSeed, floor: 1, commands: [], turn: 0, preset, mode, totalFloors: config.runPresets[preset], continued: !!restore },
      won: false,
      combatRng: createRng(hashString(`${runSeed}:combat`)),
      terrain: data.terrain,
      player: {
        hp: config.player.health,
        maxHp: config.player.health,
        xp: 0, level: 1, perks: {}, pendingPerks: 0,
        equip: emptyEquipment(),
        pack: [],
        gold: 0,
        facing: [0, 1],
        held: 0,
        conditions: {},
        quiver: {},
      },
      refilledFloors: new Set([1]),
      dead: false,
      killer: null,
    };
    factory.reset();
    initRules(state, data); // factions, stances and size classes for the monster AI
    assignAppearances(state, data, catalog, createRng(hashString(`${runSeed}:appearances`)), text, format);
    // The dungeon's story and name (same for everyone on a seed). Shown before floor 1 of a new run.
    state.tale = tellTale(data, dungeon, runSeed, state.run.totalFloors);
    if (restore) {
      applySnapshot(restore);
      refreshStats();
      log(text.log.continued, { floor: restore.f });
    } else {
      giveStartingKit(state.player);
      refreshStats();
      enterFloor(1);
      log(text.log.welcome, { dungeon: state.tale.name });
    }
    EventBus.emit('state:changed', state);
    if (!restore) EventBus.emit('lore:show', state.tale);
  }

  function applySnapshot(snap) {
    const p = state.player;
    const item = (it) => ({ ...it, uid: factory.make(it.id).uid });
    Object.assign(p, { hp: snap.hp, maxHp: snap.mh, gold: snap.g, facing: snap.fc, conditions: snap.c ?? {}, quiver: snap.q ?? {} });
    // Level from XP; perks not yet picked are offered again.
    p.xp = snap.x ?? 0;
    p.perks = snap.pk ?? {};
    p.level = levelFor(prog, p.xp);
    p.pendingPerks = Math.max(0, p.level - 1 - Object.values(p.perks).reduce((a, b) => a + b, 0));
    p.maxHp = maxHpFor(p, prog, config.player.health);
    state.firstTimes = new Set(Array.from({ length: snap.f }, (_, i) => `newFloor:${i + 1}:arrived`));
    for (const [slot, it] of Object.entries(snap.e ?? {})) p.equip[slot] = item(it);
    p.pack = (snap.k ?? []).map(item);
    state.identified = new Set(snap.id ?? []);
    state.run.turn = snap.t ?? 0;
    state.run.wanderingSpawned = snap.w ?? null;
    for (let f = 1; f <= snap.f; f++) state.refilledFloors.add(f);
    refreshStats();
    p.hp = Math.min(snap.hp, p.maxHp); // the saved health already counts worn jewelry
    enterFloor(snap.f);
  }

  // A save code for the floor you just reached (see save-code.js). Shown in the menu.
  async function makeSave() {
    const snap = snapshot(state, { dungeonId: dungeon.id, mode });
    const code = await encode(snap, config.save);
    EventBus.emit('run:saved', { code, dungeonId: dungeon.id, floor: snap.f });
  }

  // 'lockIn' bosses: the openings around the lair fill with rocks while the boss lives.
  function sealLair() {
    const r = state.lair;
    state.lairSeal = [];
    for (let y = r.y0 - 1; y <= r.y1 + 1; y++) {
      for (let x = r.x0 - 1; x <= r.x1 + 1; x++) {
        const ring = x === r.x0 - 1 || x === r.x1 + 1 || y === r.y0 - 1 || y === r.y1 + 1;
        const c = getCell(state.grid, x, y);
        if (!ring || c === null || data.terrain[c].blocksMove || monsterAt(state, x, y) || (state.player.x === x && state.player.y === y)) continue;
        state.lairSeal.push({ x, y, was: c });
        setCell(state.grid, x, y, 'lair-seal');
      }
    }
    if (state.lairSeal.length) { log(text.log.lairSealed); sound('trap'); }
  }

  function unsealLair() {
    if (!state.lairSeal?.length) return;
    for (const s of state.lairSeal) setCell(state.grid, s.x, s.y, s.was);
    state.lairSeal = [];
    log(text.log.lairOpens);
  }

  // First-time XP that isn't tied to one action: escaping the gas chamber, clearing a home.
  function checkFirstTimes() {
    const c = state.chamber;
    const p = state.player;
    if (c?.triggered && !(p.x >= c.room.x0 && p.x <= c.room.x1 && p.y >= c.room.y0 && p.y <= c.room.y1)) award('chamberEscape', 'out');
    for (const side of state.sideKills ?? []) {
      if (state.monsters.some((m) => m.hp > 0 && m.side === side)) continue;
      const home = state.homeNames?.get(side);
      award('homeCleared', side, { home: home ?? '' });
    }
  }

  EventBus.on('lore:request', () => { if (state?.tale) EventBus.emit('lore:show', state.tale); });

  // Pack: Sort groups the backpack by type (order: config.inventory.sortOrder), then by name. No turn.
  EventBus.on('pack:sort', () => {
    if (!state) return;
    const order = config.inventory.sortOrder;
    const group = (it) => { const e = catalog.get(it.id); const g = e.look === 'scroll' ? 'scroll' : e.kind === 'consumable' ? 'potion' : e.kind; return order.indexOf(g) === -1 ? order.length : order.indexOf(g); };
    const name = (it) => itemName(catalog, it, state);
    state.player.pack.sort((a, b) => group(a) - group(b) || name(a).localeCompare(name(b)));
    EventBus.emit('state:changed', state);
  });

  // Debug report (Copy report button): everything Claude needs to understand a run from one paste.
  EventBus.on('report:request', (reply) => {
    if (!state) return;
    const p = state.player;
    const r = state.run;
    const nm = (it) => (it ? itemName(catalog, it, state) + (it.hidden ? '(hidden+' + it.upgrade + ')' : '') : '-');
    const near = state.monsters.filter((m) => m.hp > 0 && chebyshev(m.x, m.y, p.x, p.y) <= 8)
      .map((m) => `${monsterDef(m).name}${m.boss ? '[boss]' : ''}${m.promo ? '[' + m.promo.tier + ']' : ''} ${m.hp}/${m.maxHp} @${m.x},${m.y}${m.aware ? ' aware' : ''}${m.broken ? ' broken' : ''}`);
    reply([
      `Drakmeir report · v${config.version} · ${state.tale?.name} · ${r.mode} · ${r.preset} · seed ${r.seed}`,
      `Result: ${state.dead ? `died on floor ${r.floor} (${state.killer})` : state.won ? `won on floor ${r.floor}` : `playing, floor ${r.floor}`} · turn ${r.turn}`,
      `Player: Lv ${p.level} (${p.xp} XP) · HP ${p.hp}/${p.maxHp} · DMG ${p.stats.damage.join('-')} · ARM ${p.stats.armor} · GLOW ${p.glow} · @${p.x},${p.y}`,
      `Perks: ${Object.entries(p.perks ?? {}).map(([k, v]) => `${k} ${v}`).join(', ') || '-'}`,
      `Equipped: ${Object.entries(p.equip).filter(([, it]) => it).map(([s, it]) => `${s}=${nm(it)}`).join(', ')}`,
      `Pack: ${p.pack.map(nm).join(', ') || '-'}`,
      `Nearby (8): ${near.join('; ') || '-'}`,
      'Log:', ...logTail,
    ].join('\n'));
  });

  // The player picks a perk on the level-up card.
  EventBus.on('perk:choose', (id) => {
    if (!state || !takePerk(progCtx(), id)) return;
    refreshStats();
    const next = pendingOffer(state, prog);
    if (next) EventBus.emit('levelup:offer', next);
    EventBus.emit('state:changed', state);
  });

  function killMonster(monster, template) {
    const def = monsterDef(monster);
    monster.hp = 0;
    log(template, { target: def.name, monster: def.name });
    // Kills you cause: XP, Bloodthirsty, and credit toward clearing its home.
    grantXp(progCtx(), killXp(prog, monster), def.name);
    const p = state.player;
    if (p.healOnKill && p.hp > 0 && p.hp < p.maxHp) {
      const amount = Math.min(p.healOnKill, p.maxHp - p.hp);
      p.hp += amount;
      log(text.log.bloodthirsty, { amount });
    }
    if (monster.side) (state.sideKills ??= new Set()).add(monster.side);
    dropCarriedLight(monster, def);
    if (monster.boss) { state.won = true; state.bossName = fullName(monster, def); unsealLair(); }
  }

  // Fire damage stops regeneration (the Troll) for a while.
  function markBurned(m) {
    const def = monsterDef(m);
    if (!def.regeneration) return;
    if (!m.burned && isVisible(state, m)) log(text.log.trollBurned, { monster: def.name });
    m.burned = data.elements.fire.suppressRegenTurns;
  }

  const player0 = () => state.player;

  function damagePlayer(amount, killerName, element = null) {
    // Fire-Hardened, Fire/Storm Ward, Embers, Kindling: player.fireTaken / lightningTaken (1 = full).
    if (element) amount = Math.round(amount * (state.player[`${element}Taken`] ?? 1));
    if (amount <= 0) return;
    state.player.hp -= amount;
    state.player.hurtTurn = state.run.turn; // Ring of Regeneration waits a turn after you're hurt
    sound('hurt');
    EventBus.emit('travel:interrupt');
    if (state.player.hp <= 0 && !state.dead) {
      state.dead = true;
      state.killer = killerName;
    }
  }

  // Amulet of Water Walking: deep water (not waterfalls or sinkholes) can be walked on.
  function waterWalkable(x, y) {
    const cell = getCell(state.grid, x, y);
    return !!state.player.gear?.waterWalking && !!cell?.startsWith('water-') && !monsterAt(state, x, y);
  }

  // Creatures standing in fire or electrified water take damage.
  function hurtCreaturesInHazards(electrified = []) {
    const shocked = new Set(electrified.map(([x, y]) => key(x, y)));
    const { player } = state;
    const fireHere = env.fireDamageAt(state, player.x, player.y);
    if (fireHere) {
      log(text.log.fireHitsYou, { damage: fireHere });
      damagePlayer(fireHere, text.death.fire, 'fire');
    }
    const toxic = toxicDamageAt(state, data, player.x, player.y);
    if (toxic) {
      log(text.log.gasToxicHurts, { damage: toxic });
      damagePlayer(toxic, text.death.toxicGas);
    }
    if (shocked.has(key(player.x, player.y)) && !player.gear?.waterWalking) { // Water Walking: you're on top of it
      log(text.log.shocked, { damage: env.lightningDamage });
      damagePlayer(env.lightningDamage, text.death.lightning, 'lightning');
    }
    for (const m of state.monsters) {
      if (m.hp <= 0) continue;
      let dmg = 0;
      const tiles = tilesOf(m);
      const fire = Math.max(0, ...tiles.map(([tx, ty]) => env.fireDamageAt(state, tx, ty)));
      if (fire) { dmg += fire; markBurned(m); }
      if (tiles.some(([tx, ty]) => shocked.has(key(tx, ty)))) dmg += env.lightningDamage;
      dmg += Math.max(0, ...tiles.map(([tx, ty]) => toxicDamageAt(state, data, tx, ty)));
      if (!dmg) continue;
      m.hp -= dmg;
      m.aware = true;
      const seen = isVisible(state, m);
      if (m.hp <= 0) { if (seen) killMonster(m, text.log.fireKillsMonster); else dropCarriedLight(m, monsterDef(m)); }
      else if (seen) log(text.log.fireHitsMonster, { monster: monsterDef(m).name, damage: dmg });
    }
    removeDead(state);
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

  // Lunge animation for attacks and blocked moves (cosmetic only).
  const bump = (id, fromX, fromY, toX, toY) => show('fx:bump', { id, dx: Math.sign(toX - fromX), dy: Math.sign(toY - fromY) });

  // Life Drain trait: heals part of the damage it deals.
  function drainLife(monster, def, dealt) {
    if (!def.lifeDrain || dealt <= 0 || monster.hp >= monster.maxHp) return;
    const amount = Math.min(monster.maxHp - monster.hp, Math.max(1, Math.round(dealt * def.lifeDrain)));
    monster.hp += amount;
    if (isVisible(state, monster)) log(text.log.lifeDrain, { monster: def.name, amount });
  }

  function monsterAttacks(monster, ranged = false) {
    const def = monsterDef(monster);
    if (!ranged) { bump(monster.id, monster.x, monster.y, state.player.x, state.player.y); sound('bite'); }
    const raw = rollDamage(state.combatRng, def.damage) + chantBonus(monster, data); // a Shaman's War Chant
    const taken = applyArmor(raw, state.player.stats.armor, config.combat.minDamageTaken);
    log(ranged ? text.log.slingHits : text.log.monsterHits, { attacker: def.name, monster: def.name, damage: taken });
    damagePlayer(taken, def.name);
    drainLife(monster, def, taken);
    if (ranged) return;
    // On-hit effects.
    if (def.venom && taken > 0) { // Venomous: a new bite restarts the poison
      if (!state.player.conditions.poison) log(text.log.poisoned, { monster: def.name });
      state.player.conditions.poison = { ...def.venom };
    }
    if (def.paralyzeTurns && !monster.cooldown) {
      state.player.held = def.paralyzeTurns;
      state.player.heldBy = 'paralysis';
      monster.cooldown = def.paralyzeCooldown ?? 0;
      log(text.log.paralyzed, { monster: def.name });
    }
    // Mimic: only the first bite clamps you; after that you can tear free and run (it's slow).
    if (def.biteHoldTurns && !(def.biteHoldFirstOnly && monster.clampedOnce)) {
      monster.clampedOnce = true;
      state.player.held = Math.max(state.player.held, def.biteHoldTurns);
      state.player.heldBy = 'bite';
      log(text.log.bitten, { monster: def.name });
    }
  }

  // Bleeding and drowning tick at the start of a monster's turn.
  function monsterConditions(m) {
    const def = monsterDef(m);
    const seen = state.visible?.has(key(m.x, m.y));
    let dmg = 0;
    if (m.bleeding) {
      dmg += m.bleeding.damagePerTurn;
      if (--m.bleeding.turns <= 0) delete m.bleeding;
    }
    if (m.darkVision && --m.darkVision.turns <= 0) delete m.darkVision;
    if (m.regen) {
      m.hp = Math.min(m.maxHp, m.hp + m.regen.perTurn);
      if (--m.regen.turns <= 0) delete m.regen;
    }
    // Natural regeneration (Troll), unless recently burned.
    if (def.regeneration && m.hp < m.maxHp) {
      const justHurt = def.regeneration.pausedWhenHurt && state.run.turn - (m.attackedTurn ?? -99) <= 1;
      if (m.burned > 0) m.burned -= 1;
      else if (!justHurt) {
        const amount = Math.min(def.regeneration.perTurn, m.maxHp - m.hp);
        m.hp += amount;
        if (!m.regenAnnounced && seen) { m.regenAnnounced = true; log(text.log.trollRegen, { monster: def.name, amount }); }
      }
    }
    const cell = getCell(state.grid, m.x, m.y);
    if (cell === 'water-deep' && !state.env.get(key(m.x, m.y))?.frozen) {
      dmg += data.elements.water.drownDamage;
      if (seen) log(text.log.drown, { monster: def.name, damage: data.elements.water.drownDamage });
    }
    if (!dmg) return;
    m.hp -= dmg;
    if (m.hp <= 0) { if (seen) killMonster(m, text.log.monsterDies); else dropCarriedLight(m, def); }
  }

  // Helpers for promotion-trait abilities (monster-casting.js).
  const castCtx = () => ({
    state, data, text, log, show, sound, line, damagePlayer, applyElement,
    rollDamage: (range) => rollDamage(state.combatRng, range),
    applyArmor: (raw) => applyArmor(raw, state.player.stats.armor, config.combat.minDamageTaken),
    isVisible: (m) => isVisible(state, m),
    nameOf: (m) => monsterDef(m).name,
    hurtMonster: (m, dmg) => { m.hp -= dmg; if (m.hp <= 0) killMonster(m, text.log.monsterDies); },
    makeRisen: (necro, corpse) => {
      const risen = makeRisen(data, necro, corpse);
      if (!risen) return null;
      state.corpses = state.corpses.filter((c) => c !== corpse);
      state.monsters.push(risen);
      return risen;
    },
  });

  function monstersAct() {
    // A Necromancer's risen fall when it dies; bodies in fire burn (can't be raised).
    for (const o of sweepRisen(state, state.env)) if (isVisible(state, o)) log(text.log.risenFall, { monster: monsterDef(o).name });
    for (const monster of state.monsters) {
      if (monster.hp <= 0 || state.dead) continue;
      beats.open(state);
      actMonster(monster);
      beats.close(state, monster);
    }
    removeDead(state);
  }

  function actMonster(monster) {
    {
      monsterConditions(monster);
      if (monster.hp <= 0) return;
      const def = monsterDef(monster);
      for (const event of runMonsterTurn(state, monster, vision, def, state.envRng)) {
        const name = def.name;
        if (event.type === 'notice' && !monster.hidden) log(text.log.monsterNotices, { monster: name });
        if (event.type === 'wake') log(text.log.wakes, { monster: name });
        // Seen where it broke (it has already started running).
        if (event.type === 'flee' && state.visible?.has(key(...event.from))) log(text.log.monsterFlees, { monster: name });
        if (event.type === 'rally' && isVisible(state, monster)) log(text.log.homeRally, { monster: name, home: monster.home.name });
        if (event.type === 'regroup' && isVisible(state, monster)) log(text.log.homeRegroup, { monster: name });
        if (event.type === 'reveal') sound('ambush');
        if (event.type === 'reveal') log(text.log.mimicReveal, { item: disguiseName(monster) ?? name });
        if (event.type === 'attack') monsterAttacks(monster);
        if (CAST_EVENTS.has(event.type)) resolveCast(castCtx(), monster, def, event);
        if (event.type === 'maul') monsterFights(monster, def, event.target);
        if (event.type === 'eat') monsterEats(monster, def, event.corpse);
        // Show the stone or web flying at you.
        if (event.type === 'ranged' || event.type === 'web' || event.type === 'hurl') {
          const p = state.player;
          show('fx:shot', {
            kind: event.type === 'web' ? 'web' : 'stone', from: [monster.x, monster.y],
            path: line(monster.x, monster.y, p.x, p.y).slice(1), end: [p.x, p.y], enemy: true,
          });
        }
        if (event.type === 'ranged') monsterAttacks(monster, true);
        if (event.type === 'hurl') {
          const taken = applyArmor(rollDamage(state.combatRng, def.hurl.damage), state.player.stats.armor, config.combat.minDamageTaken);
          log(text.log.monsterHurls, { monster: def.name, damage: taken });
          damagePlayer(taken, def.name);
        }
        if (event.type === 'web') {
          state.player.held = def.webShot.holdTurns;
          state.player.heldBy = 'web';
          log(text.log.webbed, { monster: name });
        }
        if (event.type !== 'attack') EventBus.emit('travel:interrupt');
      }
    }
  }

  // Throw Rock: a noise somewhere else. Monsters that aren't already after you come to look
  // (sleepers wake); a rock that hits a monster just makes it notice you. config.throwRock.
  function rockListeners(x, y) {
    return state.monsters.filter((m) => m.hp > 0 && !m.disguised && !m.boss && !(m.aware && m.lastKnown)
      && chebyshev(m.x, m.y, x, y) <= config.throwRock.noiseRadius);
  }
  function throwRock(x, y) {
    const shot = throwPath(state, data, x, y);
    if (!shot.impact) return false;
    log(text.log.rockThrow);
    ctx().fx({ kind: 'stone', path: shot.path, end: shot.impact });
    const [ix, iy] = shot.impact;
    const hit = monsterAt(state, ix, iy);
    // A rock at a suspicious item: a Mimic flinches and shows itself (Eric: a way to test for mimics).
    if (hit?.disguised) {
      hit.disguised = false;
      Object.assign(hit, { aware: true, lastKnown: [state.player.x, state.player.y] });
      log(text.log.mimicFlinches, { item: disguiseName(hit) ?? monsterDef(hit).name, monster: monsterDef(hit).name });
      return true;
    }
    if (hit) {
      hit.aware = true; hit.asleep = false; hit.lastKnown = [state.player.x, state.player.y];
      if (isVisible(state, hit)) log(text.log.rockHits, { monster: monsterDef(hit).name });
      return true;
    }
    triggerAt(ctx(), ix, iy);
    const heard = rockListeners(ix, iy);
    for (const m of heard) { m.asleep = false; m.aware = true; m.lastKnown = [ix, iy]; }
    if (heard.some((m) => isVisible(state, m))) log(text.log.rockHeard);
    return true;
  }

  // One monster attacks another (see hunting.js). You see it if either is in view; a kill
  // out of sight but close by is heard as a shriek.
  function monsterFights(attacker, def, target) {
    const tdef = monsterDef(target);
    const damage = Math.max(1, rollDamage(state.combatRng, def.damage) + chantBonus(attacker, data) - (tdef.armor ?? 0));
    target.hp -= damage;
    target.foe = attacker.id; // it fights back
    target.attackedBy = attacker.id; // its friends may join in (stance: defends)
    target.attackedTurn = state.run.turn;
    target.asleep = false;
    drainLife(attacker, def, damage);
    const seen = isVisible(state, attacker) || isVisible(state, target);
    if (seen) { bump(attacker.id, attacker.x, attacker.y, target.x, target.y); sound('bite'); }
    if (target.hp > 0) {
      if (seen) log(text.log.monsterBites, { attacker: def.name, target: tdef.name, damage });
      return;
    }
    if (seen) log(text.log.monsterKills, { attacker: def.name, target: tdef.name });
    else if (chebyshev(attacker.x, attacker.y, state.player.x, state.player.y) <= config.hunting.shriekRadius) {
      log(text.log.shriek);
      sound('shriek');
    }
    dropCarriedLight(target, tdef);
    if (attacker.foe === target.id) attacker.foe = null;
    // It eats its kill on the spot if that's its food (no body left); otherwise the body stays.
    if (def.feed && eatsType(def, target.type)) { attacker.feeding = def.feed.turns; target.eaten = true; }
  }

  const eatsType = (def, type) => def.diet === 'any' || (Array.isArray(def.diet) && def.diet.includes(type));

  // A monster eats a body (scavengers, and the wounded). The body is gone.
  function monsterEats(monster, def, corpse) {
    if (!state.corpses.includes(corpse)) return;
    state.corpses = state.corpses.filter((c) => c !== corpse);
    monster.feeding = def.feed?.turns ?? 2;
    if (isVisible(state, monster)) {
      log(text.log.monsterEats, { monster: def.name, corpse: monsterDef({ type: corpse.type }).name });
      sound('bite');
    }
  }

  function refillQuiver(onlyNew) {
    for (const ammo of fillQuiver(state, catalog, data, onlyNew)) {
      log(text.log.quiverRefill, { ammo: text.ammoNames[ammo] ?? ammo });
    }
  }

  function descend() {
    const next = state.run.floor + 1;
    enterFloor(next);
    sound('stairs');
    log(text.log.descend, { floor: next });
    if (config.stairs.refillOncePerFloor && !state.refilledFloors.has(next)) {
      state.refilledFloors.add(next);
      const missing = state.player.maxHp - state.player.hp;
      const amount = Math.round(missing * config.stairs.healFractionOfMissing);
      if (amount > 0) {
        state.player.hp += amount;
        log(text.log.recover, { amount });
      }
      if (config.quiver.refillOnStairs) refillQuiver(false);
    }
  }

  // Sinkhole: fall to the next floor and land somewhere away from monsters.
  function dropToNextFloor(damage, trapName) {
    log(text.log.trapFall, { damage });
    descend();
    const { grid, monsters, player } = state;
    const spots = [];
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        if (getCell(grid, x, y) !== 'floor' || trapAt(state, x, y)) continue;
        if (monsters.some((m) => chebyshev(m.x, m.y, x, y) <= 3)) continue;
        spots.push([x, y]);
      }
    }
    if (spots.length) [player.x, player.y] = state.combatRng.pick(spots);
    updateVisibility();
    damagePlayer(damage, trapName);
    return 'floor-changed';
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
    // Webbed, bitten or paralyzed: any action is spent struggling free. Trying to move
    // lunges that way and gets pulled back, so you can see you're stuck.
    // A bite (the Mimic) pins you in place but you can still fight back, drink or zap;
    // webs, traps and paralysis stop everything.
    const pinnedOnly = player.heldBy === 'bite';
    const fightingBack = cmd.t !== 'move' ? cmd.t !== 'descend' : !!monsterAt(state, player.x + cmd.dx, player.y + cmd.dy);
    if (player.held > 0 && pinnedOnly && fightingBack) player.held -= 1;
    else if (player.held > 0) {
      player.held -= 1;
      if (cmd.t === 'move') {
        bump('player', player.x, player.y, player.x + cmd.dx, player.y + cmd.dy);
        sound('stretch');
        show('fx:popup', { x: player.x, y: player.y, text: player.heldBy === 'web' ? text.popups.webbed : text.popups.stuck, kind: 'status', id: 'player' });
      }
      log(player.held > 0 ? text.log.struggle : text.log.stuck);
      if (player.held === 0 && player.heldBy === 'web') tearFree(state, player.x, player.y);
      return true;
    }
    const confirming = player.confirmTrap;
    player.confirmTrap = null; // stepping onto a known trap needs two moves in a row
    if (cmd.t === 'wait') { search(ctx()); return true; }
    if (cmd.t === 'pickup') return pickUp(ctx(), false);
    if (cmd.t === 'drink') return drink(ctx(), cmd.uid);
    if (cmd.t === 'throw') return throwItem(ctx(), cmd.uid, cmd.x, cmd.y);
    if (cmd.t === 'read') return read(ctx(), cmd.uid, cmd.target);
    if (cmd.t === 'zap') return zap(ctx(), cmd.uid, cmd.x, cmd.y);
    if (cmd.t === 'shoot') return shoot(ctx(), cmd.x, cmd.y);
    if (cmd.t === 'drop') return drop(ctx(), cmd.uid, cmd.slot);
    if (cmd.t === 'equip') return equipItem(ctx(), cmd.uid, cmd.slot);
    if (cmd.t === 'unequip') return unequipSlot(ctx(), cmd.slot);
    if (cmd.t === 'rock') return throwRock(cmd.x, cmd.y);
    if (cmd.t === 'attack') {
      const target = monsterAt(state, cmd.x, cmd.y);
      if (!target || !canReach(state, target)) return false;
      bump('player', player.x, player.y, target.x, target.y);
      sound('hit');
      playerAttack(ctx(), target);
      return true;
    }
    if (cmd.t === 'descend') {
      const cell = getCell(state.grid, player.x, player.y);
      if (state.terrain[cell].action !== 'descend') return false;
      descend();
      return 'floor-changed';
    }
    if (cmd.t === 'ignite') {
      if (player.light?.element !== 'fire' || chebyshev(player.x, player.y, cmd.x, cmd.y) !== 1) return false;
      let result = applyElement('fire', cmd.x, cmd.y);
      // Gas: a torch put to it lights it (it goes up at the end of the turn).
      if (!result && gasAt(state, cmd.x, cmd.y) > 0) result = env.flame(state, cmd.x, cmd.y, { intensity: 1, turns: 1 });
      if (!result) { log(text.log.nothingToBurn); return false; }
      log(text.log.ignite, { target: state.terrain[getCell(state.grid, cmd.x, cmd.y)].name.toLowerCase() });
      return true;
    }
    if (cmd.t === 'move') {
      const nx = player.x + cmd.dx;
      const ny = player.y + cmd.dy;
      const target = monsterAt(state, nx, ny);
      if (target) { bump('player', player.x, player.y, nx, ny); sound('hit'); playerAttack(ctx(), target); return true; }
      if (!isPassable(state, nx, ny) && !waterWalkable(nx, ny)) { bump('player', player.x, player.y, nx, ny); sound('bump'); return hitTerrain(ctx(), nx, ny); }
      const chest = moveIntoChest(ctx(), nx, ny);
      if (chest !== null) { bump('player', player.x, player.y, nx, ny); return chest; }
      player.confirmTrap = confirming;
      const known = moveIntoKnownTrap(ctx(), nx, ny);
      if (known !== null) { bump('player', player.x, player.y, nx, ny); return known; }
      player.confirmTrap = null;
      const fromCell = getCell(state.grid, player.x, player.y);
      const [fromX, fromY] = [player.x, player.y];
      player.x = nx;
      player.y = ny;
      player.facing = [cmd.dx, cmd.dy];
      sound('step');
      const toCell = getCell(state.grid, nx, ny);
      describeTerrainChange(fromCell, toCell);
      player.held = state.terrain[toCell].holdsTurns ?? 0;
      player.heldBy = player.held ? toCell : null; // 'web' draws a web over you
      if (config.inventory.autoPickup) pickUp(ctx(), true);
      const trap = trapAt(state, nx, ny);
      if (trap) { const fell = trigger(ctx(), trap, player); if (fell) return fell; }
      if (onPlayerMoved(ctx(), fromX, fromY)) EventBus.emit('travel:interrupt');
      return true;
    }
    return false;
  }

  EventBus.on('command', (cmd) => {
    if (!state || state.dead || state.won) return;
    // A level-up choice waits for you: nothing happens until you pick a perk.
    const offer = pendingOffer(state, prog);
    if (offer) { EventBus.emit('levelup:offer', offer); return; }
    const before = new Map(state.monsters.map((m) => [m, key(m.x, m.y)])); // to spot monsters stepping on traps
    beats.beginTurn();
    beats.open(state); // your action
    const hpBefore = new Map(state.monsters.map((m) => [m, m.hp]));
    const result = applyCommand(cmd);
    // Anything you hurt knows it was you (a scavenger stops scavenging and comes for you).
    for (const [m, hp] of hpBefore) {
      if (m.hp >= hp) continue;
      Object.assign(m, { foe: 'player', aware: true, lastKnown: [player0().x, player0().y], attackedBy: 'player', attackedTurn: state.run.turn });
    }
    if (!result) { beats.close(state, 'player'); beats.endTurn([]); EventBus.emit('travel:interrupt'); return; }
    state.run.commands.push(cmd);
    state.run.turn += 1;
    if (result === 'floor-changed' && !state.dead) { log(text.log.saved); makeSave(); }
    if (result !== 'floor-changed') {
      tickPlayerConditions(ctx());
      rechargeStaffs(state, catalog);
      jewelryTurn(ctx());
    }
    beats.close(state, 'player');
    if (result !== 'floor-changed') {
      updateLight(); // monsters react to where the player is now
      monstersAct(); // one beat each
      beats.open(state); // the world: traps, fire, gas, hazards
      checkMonsterSteps(ctx(), before);
      env.tick(state, state.envRng);
      if (tickGas({ ...ctx(), rng: state.envRng })) EventBus.emit('travel:interrupt');
      burnTraps(ctx());
      burnChests(ctx());
      hurtCreaturesInHazards();
      burnGroundLights();
      beats.close(state, null);
      updateVisibility();
    }
    checkFirstTimes();
    // A rider fell from its mount this turn.
    for (const sp of state.splits ?? []) {
      if (state.visible?.has(key(sp.x, sp.y))) log(text.log.riderFalls, { rider: monsterDef({ type: sp.fell }).name, mount: monsterDef({ type: sp.survivor }).name });
    }
    state.splits = [];
    // A leader died this turn: its followers scatter.
    for (const r of state.routs ?? []) log(text.log.followersRout, { leader: r.name ?? monsterDef({ type: r.type }).name });
    state.routs = [];
    beats.announceMoves();
    EventBus.emit('state:changed', state);
    const levelUp = pendingOffer(state, prog);
    if (levelUp) EventBus.emit('levelup:offer', levelUp);
    const finish = [];
    if (state.dead) finish.push(['player:died', { floor: state.run.floor, killer: state.killer, ...shareInfo() }]);
    else if (state.won && !state.wonAnnounced) {
      state.wonAnnounced = true;
      finish.push(['player:won', { floor: state.run.floor, boss: state.bossName, ...shareInfo() }]);
    }
    beats.endTurn(finish); // the end screen waits for the turn to finish playing
  });

  // Result line players can copy and share (works on daily seeds: same dungeon for everyone).
  function shareInfo() {
    const r = state.run;
    const values = {
      dungeon: state.tale?.name ?? '', length: text.runLength[r.preset], boss: state.bossName ?? '',
      floor: r.floor, gold: state.player.gold,
    };
    const tags = (r.mode === 'free' ? text.share.freeTag : '') + (r.continued ? text.share.continuedTag : '');
    return { gold: state.player.gold, share: format(state.won ? text.share.win : text.share.loss, values) + tags };
  }

  EventBus.on('run:restart', () => newRun());

  // Torch targeting preview: which tile catches, and the flammable region it could spread through.
  EventBus.on('torch:preview', ({ x, y }) => {
    if (!state) return;
    // Thick gas shows everything that would go up with it.
    const gas = gasAt(state, x, y) >= data.elements.gas.igniteDensity ? gasRegion(state, x, y) : [];
    EventBus.emit('torch:previewResult', { target: [x, y], region: gas.length ? gas : env.burnRegion(state, x, y) });
  });

  // Aim preview for throw / zap / shoot: the flight path, where it lands, and what else it affects.
  EventBus.on('aim:preview', ({ mode, uid, x, y }) => {
    if (!state) return;
    let shot;
    let affected = [];
    if (mode === 'rock') {
      // Show who will hear it land.
      shot = throwPath(state, data, x, y);
      if (shot.impact && !monsterAt(state, shot.impact[0], shot.impact[1])) {
        affected = rockListeners(shot.impact[0], shot.impact[1]).filter((m) => isVisible(state, m)).map((m) => [m.x, m.y]);
      }
    } else if (mode === 'throw') {
      shot = throwPath(state, data, x, y);
      const item = state.player.pack.find((i) => i.uid === uid);
      if (shot.impact && item && catalog.get(item.id).def.throw?.fireBurst && state.identified.has(item.id)) {
        affected = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]
          .map(([dx, dy]) => [shot.impact[0] + dx, shot.impact[1] + dy]);
      }
    } else if (mode === 'zap') {
      shot = boltPath(state, data, x, y);
      const item = state.player.pack.find((i) => i.uid === uid);
      // Unknown wands only show the bolt's path, not what it will do.
      const known = item && !(state.appearances.has(item.id) && !state.identified.has(item.id));
      if (known) affected = boltArea({ state, env }, catalog.get(item.id).def.element, shot.impact);
    } else {
      if (!state.player.stats.ranged) return;
      shot = shotPath(state, x, y);
    }
    const p = state.player;
    const danger = affected.some(([ax, ay]) => ax === p.x && ay === p.y);
    EventBus.emit('aim:previewResult', { mode, x, y, path: shot.path, impact: shot.impact, affected, danger });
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

  return {
    // options: { preset, seed, mode: 'daily' | 'free', restore: snapshot | null }
    start({ preset: chosenPreset = 'standard', seed, mode: chosenMode = 'daily', restore = null }) {
      runSeed = restore ? restore.s : seed;
      mode = restore ? restore.m : chosenMode;
      preset = restore ? restore.p : chosenPreset;
      newRun(restore);
    },
    dungeonId: dungeon.id,
    getState: () => state, dev, catalog, ctxForTests: () => ctx(),
  };
}
