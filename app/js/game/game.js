// Game state + command processing. Listens for 'command' and 'run:restart';
// emits 'state:changed', 'log', 'travel:interrupt', 'player:died'.
// Every accepted player command is recorded in state.run.commands (replays / leaderboard checks later).

import { floorDungeon, floorWalls } from './floor-stages.js?v=0.20.37';
import { EventBus } from '../core/event-bus.js?v=0.20.37';
import { createRng, hashString } from '../core/rng.js?v=0.20.37';
import { format } from '../util/format.js?v=0.20.37';
import { generateFloor } from './floor-gen.js?v=0.20.37';
import { foulFrom } from './floor-sewer.js?v=0.20.37';
import { createVision } from './vision.js?v=0.20.37';
import { rollDamage, applyArmor, slayerBonus } from './combat.js?v=0.20.37';
import { runMonsterTurn, monsterAt, isPassable, tearFree } from './monster-ai.js?v=0.20.37';
import { isVisible, distanceTo, removeDead, tilesOf } from './creatures.js?v=0.20.37';
import { getCell, setCell, key } from './grid.js?v=0.20.37';
import { runVariant } from './run-variant.js?v=0.20.37';
import { line } from './projectiles.js?v=0.20.37';
import { collectSources, computeLightMap, computeVisible, detectionRadius } from './lighting.js?v=0.20.37';
import { createEnvironment } from './environment.js?v=0.20.37';
import { chebyshev, DIRS_8 } from './grid.js?v=0.20.37';
import { buildCatalog, createItemFactory, newItem, itemName, isMagical, maxCharges } from './items.js?v=0.20.37';
import { drink, throwItem, read, tickPlayerConditions, assignAppearances, throwPath, arcanePickup } from './consumables.js?v=0.20.37';
import { throwTorch } from './throw-weapon.js?v=0.20.37';
import { zap, rechargeStaffs, attuneWands, shoot, fillQuiver, boltPath, boltArea, boltRange, shotPath, heldWands, wandByUid } from './magic.js?v=0.20.37';
import { emptyEquipment, slotsFor, equip, deriveStats } from './equipment.js?v=0.20.37';
import { playerAttack, canReach, hitTerrain, knockbackOutcome, isLiving, spearStrike } from './combat-traits.js?v=0.20.37';
import { pickUp, drop, equipItem, unequipSlot, drawMeleeWeapon } from './player-actions.js?v=0.20.37';
import { moveIntoChest, burnChests } from './chests.js?v=0.20.37';
import { snapshot, encode } from './save-code.js?v=0.20.37';
import { createBeats } from './turn-beats.js?v=0.20.37';
import { heardSteps } from './hearing.js?v=0.20.37';
import { initRules } from './behaviour.js?v=0.20.37';
import { promoteFloor, fullName } from './promotion.js?v=0.20.37';
import { tellTale } from './lore.js?v=0.20.37';
import { planWater } from './water-plan.js?v=0.20.37';
import { applySpans, runDungeon } from './boss-plan.js?v=0.20.37';
import { jewelryEffects, jewelryTurn } from './jewelry.js?v=0.20.37';
import { fletcherTurn, disengageThreats, disengageStep } from './ranger.js?v=0.20.37';
import { createMonsterTurns } from './monster-turns.js?v=0.20.37';
import { createHazards } from './hazards.js?v=0.20.37';
import { packReplay } from './replay-code.js?v=0.20.37';
import { runReport } from './report.js?v=0.20.37';

const ESCAPES = ['web', 'net', 'bear-trap', 'trap', 'snare']; // what Escape Artist breaks out of twice as fast (not a bite, paralysis or stone)
import { createDevTools } from './dev-tools.js?v=0.20.37';
import { BUILD, isStale } from '../core/build.js?v=0.20.37';
import { applyPerks, brandLight, freeStep, grantXp, firstTime, killXp, takePerk, rerollPerks, pendingOffer, levelFor, maxHpFor, perkTotal } from './progression.js?v=0.20.37';
import { planBooks, carriedBookPerks, ranksWithBooks } from './books.js?v=0.20.37';
import { tickGas, onPlayerMoved, drainChamber, gasAt, gasRegion, coughInGas } from './gas.js?v=0.20.37';
import { revealByLight, search, trigger, triggerAt, trapAt, moveIntoKnownTrap, checkMonsterSteps, burnTraps, knowsTraps, searchReach } from './traps.js?v=0.20.37';
import { chestType } from './treasure.js?v=0.20.37';
import { rummage, markTreasure, rollCampLoot } from './camp-loot.js?v=0.20.37';
import { placeKeys, dropKeys as dropKeysOnly } from './keys.js?v=0.20.37';
import { assignDrops } from './drops.js?v=0.20.37';
import { uniqueIds, noteGiven } from './loot.js?v=0.20.37';
import { tickTrails, tickFoulWater } from './poison.js?v=0.20.37';
import { tickAcid } from './acid.js?v=0.20.37';
import { splitSlimes, burstSlimes } from './slime-traits.js?v=0.20.37';

export function createGame(data, baseDungeon) {
  applySpans(data);
  let runSeed = 0;
  // The dungeon as this run plays it: the seed picks the boss, which reshapes the roster (boss-plan.js).
  let dungeon = baseDungeon;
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

  // The books in the pack changed since the last refresh (picked up, dropped, burnt...)? Refresh then.
  function refreshIfBooksChanged() {
    const now = carriedBookPerks(state.player, catalog).sort().join(',');
    if (now !== (state.player.bookSig ?? '')) refreshStats();
  }

  function refreshStats() {
    const p = state.player;
    deriveStats(p, catalog, data);
    // Rings and amulets (jewelry.js) add to the same stats perks do.
    const gear = jewelryEffects(p, catalog, data).effects;
    p.gear = gear;
    // Books in the pack (books.js): +1 rank each while carried. Their Tough comes and goes like a ring's.
    const bookPerks = carriedBookPerks(p, catalog);
    p.bookSig = [...bookPerks].sort().join(',');
    p.perkRanks = ranksWithBooks(p, prog, bookPerks);
    applyPerks(p, prog, gear);
    const gearHp = (gear.maxHp ?? 0) + perkTotal(p, prog, 'maxHp') - perkTotal(p, prog, 'maxHp', false);
    if (gearHp !== (p.gearMaxHp ?? 0)) { // put on: the new health comes with it; taken off: it goes (never below 1)
      const d = gearHp - (p.gearMaxHp ?? 0);
      p.gearMaxHp = gearHp;
      p.maxHp += d;
      p.hp = Math.max(1, Math.min(p.maxHp, p.hp + d));
    }
    const wandGlow = heldWands(p, catalog).reduce((a, it) => a + (catalog.get(it.id).def.heldGlow ?? 0), 0); // a wand or staff in hand glows (charging)
    const extraGlow = (gear.glow ?? 0) + (p.glow > 0 ? p.perkGlow ?? 0 : 0) + wandGlow; // Lightbringer: only a light you carry
    if (extraGlow) { // Ring of Light, Starlight, and the stealth items (negative)
      p.glow = Math.max(0, p.glow + extraGlow);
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
    brandLight(p, config, text.inspect.fireBrand); // Fire Brand: a burning weapon is a torch
    // Arcane Knowledge (Eric 2027-01-01): what you already carry is sensed or known at once, the moment the
    // perk (or a book of it) gives the rank, not only what you pick up afterwards. Each item once (arcanePickup).
    if (p.arcane > 0 && state.appearances) for (const it of [...p.pack, ...Object.values(p.equip).filter(Boolean)]) arcanePickup(ctx(), it);
  }

  // Keys (keys.js): put one on the floor; a key's name.
  const spawnKey = (x, y, id) => state.items.push({ x, y, item: lootItem({ itemId: id }) });
  // Keys, and what monsters that died carried (drops.js), go on the floor where they fell.
  function dropKeys(...args) {
    dropKeysOnly(...args);
    for (const d of state.lootDrops ?? []) {
      // Something that died inside rock (a Ghost) drops it on the nearest open square.
      const open = (x, y) => getCell(state.grid, x, y) !== null && !data.terrain[getCell(state.grid, x, y)].blocksMove;
      if (!open(d.x, d.y)) {
        const near = DIRS_8.map(([dx, dy]) => [d.x + dx, d.y + dy]).find(([x, y]) => open(x, y));
        if (near) [d.x, d.y] = near;
      }
      state.items.push(d.drop.gold ? { x: d.x, y: d.y, gold: d.drop.gold, look: d.drop.look } : { x: d.x, y: d.y, item: lootItem(d.drop) });
      if (state.visible?.has(key(d.x, d.y))) log(text.log.monsterDrops, { monster: d.monster });
    }
    state.lootDrops = [];
  }
  const keyName = (id) => catalog.get(id)?.name ?? id;

  // A found item: an enchantment it rolled stays hidden (blue, no +N) until identified or equipped.
  function lootItem(l) {
    const it = newItem(factory, catalog, l.itemId, l.upgrade ?? 0);
    if (it.upgrade) it.hidden = true;
    if (l.curse) { it.curse = l.curse; it.curseHidden = true; } // shows when worn or identified
    return it;
  }

  // What a disguised monster looks like: a chest from its floor, by name (treasure.json; Eric).
  const disguiseName = (m) => (m?.disguisedAs === 'statue' ? data.terrain[m.statueLook]?.name?.toLowerCase() : null)
    || (m?.chestLook && chestType(data, m.chestLook)?.name) || text.disguises.chest;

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
    areaFx: (effect) => show('fx:area', effect), // cosmetic: a burst over squares (a fire wand's)
    trapFx: (effect) => show('fx:trap', effect), // cosmetic: a trap going off (render/fx-traps.js)
    castFx: (effect) => show('fx:cast', effect), // cosmetic: drinking a potion (sprites.json fxCasts 'drink:<id>')
    onPickup: (item) => { refillQuiver(true); arcanePickup(ctx(), item); },
    catalog, spawnLoot: (x, y, c) => state.items.push(c.gold ? { x, y, gold: c.gold, look: c.look } : { x, y, item: lootItem(c) }),
    dungeon, activateSwitch: (kind) => { if (kind === 'drain') drainChamber(state); },
    vision, dropToNextFloor, dropCarriedLight: (m) => dropCarriedLight(m, monsterDef(m)),
    landed: (x, y) => triggerAt(ctx(), x, y), // something thrown or shot came down here
    gasAt, // a thrown torch lights gas (throw-weapon.js)
  });

  // The class's kit (config.player.kits; Eric 2026-12-31): known from the start, never cursed, and a
  // ring or amulet in it counts as given, so the run doesn't hand out a second (two cancel out).
  function giveStartingKit(player) {
    for (const entry of config.player.kits[player.cls] ?? config.player.kits[config.player.classes[0]]) {
      const [id, plus] = entry.split('+'); // 'sling+1': an upgraded item (a wand's upgrades are charges)
      const item = newItem(factory, catalog, id, Number(plus ?? 0));
      if (catalog.get(id)?.kind === 'wand' && !catalog.get(id).def.endless) item.charges = maxCharges(catalog.get(id), item);
      state.identified.add(id);
      noteGiven(id, state.run.uniques);
      player.pack.push(item);
      const slots = slotsFor(catalog, eqConfig, item, player);
      const free = slots.find((s) => !player.equip[s]); // a second weapon goes to the empty off hand (the Rogue's dagger)
      if (slots.length) equip(player, catalog, eqConfig, item.uid, free ?? slots[0]);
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
    state.fireLights = fires; // for the wall shadows too (render/light-layer.js collectLights)
    const sources = collectSources(state, data.lightSources, fires, (item) => isMagical(catalog, item));
    state.light = computeLightMap(sources, vision, config);
    state.player.detection = detectionRadius(state, state.light, config);
  }

  function updateVisibility() {
    const before = new Set(visibleMonsterIds());
    updateLight();
    state.visible = computeVisible(state, vision, state.light, config);
    for (const k of state.visible.keys()) state.memory.add(k);
    markTreasure(state, data, dungeon);
    // A Mimic you have seen in disguise is remembered like the chest it pretends to be: it stays on
    // the map when its square goes dark, instead of vanishing and giving itself away.
    for (const m of state.monsters) if (m.disguised && isVisible(state, m)) m.disguiseSeen = true;
    updateAmbience();
    // Glass Ooze: only seen in good light. Crocodile: unseen under deep water until it strikes.
    for (const m of state.monsters) {
      const def = monsterDef(m);
      // A big creature (2×2): seen if any of its squares is lit enough; under water only if all of it is.
      const tiles = tilesOf(m);
      m.hidden = (!!def.visibleBrightness && !(m.surfaced > 0) && Math.max(...tiles.map(([x, y]) => state.light.get(key(x, y))?.brightness ?? 0)) < def.visibleBrightness)
        || (!!def.submerge && !(m.surfaced > 0) && Math.min(...tiles.map(([x, y]) => data.terrain[getCell(state.grid, x, y)]?.waterDepth ?? -1)) >= def.submerge.minDepth);
    }
    // Scrying Orb (foci.json senseRadius): creatures near you that you can't see are sensed: drawn faintly
    // where they are (renderer.js) and named on hover. Ids, not a Set, so a save holds it as it is.
    const sense = state.player.gear?.senseRadius ?? 0;
    state.sensed = !sense ? [] : state.monsters.filter((m) => m.hp > 0 && (m.hidden || !isVisible(state, m))
      && tilesOf(m).some(([x, y]) => chebyshev(x, y, state.player.x, state.player.y) <= sense)).map((m) => m.id);
    // Entering the lair.
    if (state.lair && !state.lairAnnounced) {
      const { x, y } = state.player;
      const r = state.lair;
      if (x >= r.x0 - 2 && x <= r.x1 + 2 && y >= r.y0 - 2 && y <= r.y1 + 2) {
        state.lairAnnounced = true;
        log(dungeon.boss?.lairText ?? text.log.bossRoom);
        const boss = state.monsters.find((m) => m.boss && m.hp > 0 && m.promo?.name);
        if (boss) log(text.log.bossNamed, { name: fullName(boss, monsterDef(boss)) });
        if (boss && monsterDef(boss).regeneration) log(text.log.bossFireHint); // fire is the way to win (braziers, oil)
        const pit = boss && risenAtStart(dungeon.boss?.lair?.startRisen, state.run.totalFloors);
        if (pit) { for (const o of monsterTurns.raisePit(boss, pit)) { o.aware = true; show('fx:cast', { id: 'raise', x: o.x, y: o.y }); } boss.aware = true; log(text.log.pitRises); }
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
    // A secret door just opened: look again, through it (traps.js).
    if (state.secretOpened) { state.secretOpened = false; updateLight(); state.visible = computeVisible(state, vision, state.light, config); for (const k of state.visible.keys()) state.memory.add(k); }
    const newlySeen = visibleMonsterIds().find((id) => !before.has(id));
    if (newlySeen) { const m = state.monsters.find((o) => o.id === newlySeen); EventBus.emit('travel:interrupt', { why: 'seen', monster: monsterDef(m).name }); }
  }

  // The waterfall's rumble: louder the closer you are (core/ambience.js; sounds.json ambient).
  function updateAmbience() {
    const amb = data.sounds?.ambient?.waterfall;
    if (!amb) return;
    const p = state.player;
    const d = Math.min(Infinity, ...(state.waterfalls ?? []).map(([x, y]) => chebyshev(x, y, p.x, p.y)));
    EventBus.emit('ambient', { name: 'waterfall', level: Math.max(0, 1 - d / amb.radius) });
  }

  // For stopping travel when a monster comes into view: not those that never move (the Blob's
  // cells come and go from view at every step along it).
  function visibleMonsterIds() {
    if (!state.visible) return [];
    // Not a Mimic still posing as a chest, a Gargoyle as a statue, or a Glass Ooze hidden in poor light:
    // they stopped your walk with nothing to see, and gave themselves away (Eric 2026-12-29).
    return state.monsters.filter((m) => m.hp > 0 && isVisible(state, m) && !monsterDef(m).rooted && !m.disguised && !m.hidden).map((m) => m.id);
  }

  function enterFloor(number) {
    const floorRng = createRng(hashString(`${runSeed}:floor:${number}`));
    state.run.wanderingBeforeFloor = state.run.wanderingSpawned ?? null; // saved, so this floor rebuilds the same
    state.run.uniquesBeforeFloor = [...state.run.uniques.taken]; // the same (save-code.js u)
    const here = floorDungeon(dungeon, number, state.run.totalFloors); // the Deep: this depth's layout and monsters (floor-stages.js)
    const floor = generateFloor({ risenName: text.risenName, risenMoveEvery: config.undeadRising?.moveEvery, uniques: state.run.uniques,
      config, dungeon: here, monsters: data.monsters, roster: here.activeRoster, terrain: data.terrain,
      waterPlan: planWater(dungeon.water, runSeed, state.run.totalFloors, config.floors.width, config.floors.height)[number - 1],
      foulWater: number >= foulFrom(dungeon.generator?.foulWater, createRng(hashString(`${runSeed}:foul`)), state.run.totalFloors), // sewers: gone bad from this floor down
      variant: runVariant(dungeon, runSeed), // the Keep: garrisoned or collapsed (run-variant.js)
      book: state.run.books.find((b) => b.floor === number)?.perk ?? null, progression: data.progression, // a book lies on this floor (books.js)
      floorNumber: number, totalFloors: state.run.totalFloors, wanderingAllowed: !state.run.wanderingSpawned, traps: data.traps, homes: data.homes, weapons: data.weapons, armor: data.armor, jewelry: data.jewelry, foci: data.foci, treasure: data.treasure, promotions: data.promotions,
    }, floorRng);
    if (floor.wandering) state.run.wanderingSpawned = floor.wandering;
    state.lair = floor.lair;
    state.lairAnnounced = false;
    state.lairSealed = false;
    state.lairSeal = [];
    state.run.floor = number;
    state.wallStyle = floorWalls(dungeon, number, state.run.totalFloors); // drawn in another dungeon's walls (null: its own)
    if (number > 1) award('newFloor', 'arrived'); // first visit only (stairs are two-way)
    state.grid = floor.grid;
    state.monsters = floor.monsters;
    promoteFloor(promoCtx, dungeon, state.monsters, createRng(hashString(`${runSeed}:promote:${number}`)), number);
    state.homeNames = new Map(state.monsters.filter((m) => m.home).map((m) => [m.side, m.home.name]));
    state.sideKills = new Set();
    for (const m of state.monsters) m.knowsTraps = knowsTraps(data, monsterDef(m));
    state.traps = floor.traps ?? [];
    state.searched = new Set(); state.treasureMarks = new Set(); // heaps already gone through; Treasure Hunter's marks (camp-loot.js)
    state.gasVents = floor.gasVents ?? [];
    state.chests = floor.chests ?? [];
    state.secretDoors = floor.secretDoors ?? []; // found by spotting, like traps (traps.js; floor-secrets.js)
    state.openChests = [];
    state.spentTraps = []; // traps that went off and left something behind (looks only)
    state.trails = new Map(); // slime trails (poison.js)
    state.acid = new Map(); // acid pools (acid.js)
    state.bursts = []; // Bursting slimes' gas, waiting for the end of the turn (slime-traits.js)
    state.corpses = (floor.corpses ?? []).map((c) => ({ ...c, riseChecked: true })); // bodies already here stay dead (undead.js)
    state.waterfalls = floor.water?.waterfalls ?? [];
    state.chamber = floor.chamber ? { ...floor.chamber, triggered: false, level: 0, turns: 0, drained: false } : null;
    state.items = floor.loot.map((l) => (l.gold ? { x: l.x, y: l.y, gold: l.gold, look: l.look } : { x: l.x, y: l.y, item: lootItem(l) }));
    // Keys to this floor's locked chests: carried by a Unique or Champion, or hidden (keys.js).
    state.keyDrops = [];
    state.lairBoss = state.monsters.find((m) => m.boss) ?? null;
    state.bossSlain = false;
    placeKeys({ state, data: { ...data, dungeon }, promoCtx, monsterDef }, createRng(hashString(`${runSeed}:keys:${number}`)), number);
    state.lootDrops = [];
    assignDrops(state.monsters, { ...data, dungeon, uniques: state.run.uniques }, createRng(hashString(`${runSeed}:drops:${number}`)), number); // after the keys: a key carrier made a Champion counts
    dropKeys(state, spawnKey, log, text, keyName);
    state.tileHp = new Map();
    state.player.x = floor.start[0];
    state.player.y = floor.start[1];
    // Floor 1: you walk in from daylight. The start is the entrance, lit by its light (facing: for a cone light).
    state.fixedLights = [];
    if (number === 1 && dungeon.entrance) {
      const [sx, sy] = floor.start;
      const open = (x, y) => { const c = getCell(state.grid, x, y); return c !== null && !data.terrain[c].blocksMove; };
      const reach = ([dx, dy]) => { let n = 0; while (n < 8 && open(sx + dx * (n + 1), sy + dy * (n + 1))) n++; return n; };
      // A cone light comes in from the nearest rock behind you (the way in) and spreads away from it.
      const facing = DIRS_8.reduce((best, d) => {
        const score = (v) => (8 - reach([-v[0], -v[1]])) * 10 + reach(v);
        return score(d) > score(best) ? d : best;
      }, DIRS_8[0]);
      setCell(state.grid, sx, sy, 'entrance');
      state.fixedLights.push({ x: sx, y: sy, source: dungeon.entrance.light, facing });
    }
    // Open sky (the Keep's courtyard): daylight spots that light it all (floor-keep.js).
    for (const d of floor.daylight ?? []) state.fixedLights.push({ x: d.x, y: d.y, source: d.source });
    state.run.floor = number;
    rollCampLoot(state, data, dungeon); // what every crate, barrel and heap holds, rolled now (camp-loot.js)
    state.memory = new Set();
    state.visible = null;
    state.groundLights = [];
    state.env = new Map();
    state.envRng = createRng(hashString(`${runSeed}:env:${number}`));
    // Combat rolls restart per floor, so a run continued from a save code plays out the same.
    state.combatRng = createRng(hashString(`${runSeed}:combat:${number}`));
    state.spotRng = createRng(hashString(`${runSeed}:spot:${number}`)); // spotting traps (traps.js revealByLight)
    state.undeadRng = createRng(hashString(`${runSeed}:undead:${number}`)); // bodies rising (undead.js)
    state.undeadRising = { ...config.undeadRising, ...dungeon.undeadRising };
    state.searching = false;
    vision = createVision(state.grid, state.terrain, state.env);
    updateVisibility();
    if (number === state.run.totalFloors) log(text.log.finalFloor);
    else if (number > 1) omen(number);
    if (state.grid.cells.some((c) => data.terrain[c]?.foul)) log(text.log.foulFloor); // the water here has gone bad
  }

  // Middle floors: a sign of what waits at the bottom (bosses.json omens), once per floor.
  function omen(number) {
    const lines = dungeon.boss?.omens;
    state.run.omens ??= [];
    if (!lines?.length || state.run.omens.includes(number)) return;
    state.run.omens.push(number);
    // A seeded shuffle, read in floor order, so no line repeats until all have been seen.
    const rng = createRng(hashString(`${runSeed}:omens`));
    const order = lines.map((line) => ({ line, r: rng.next() })).sort((a, b) => a.r - b.r);
    log(order[(number - 2) % order.length].line);
  }

  let preset = 'standard';
  let cls = null; // the starting class (config.player.classes), picked before the run

  // restore: a decoded save-code snapshot (see save-code.js), or null for a fresh run.
  function newRun(restore = null) {
    EventBus.emit('run:starting'); // UI clears the old run before the new one logs anything
    state = {
      run: { seed: runSeed, dungeon: baseDungeon.id, floor: 1, commands: [], turn: 0, preset, mode, totalFloors: config.runPresets[preset], continued: !!restore, from: restore ?? null,
        uniques: { ids: uniqueIds(data), taken: new Set() }, // rings, amulets, staffs: one of each a run (loot.js)
        books: planBooks(prog, runSeed, preset, config.runPresets[preset]) }, // which floors have a book, teaching what (books.js)
      won: false,
      combatRng: createRng(hashString(`${runSeed}:combat`)),
      terrain: data.terrain,
      player: {
        hp: config.player.health,
        maxHp: config.player.health,
        cls: cls ?? config.player.classes[0], rerolls: 0, // the class and the perk rerolls bought so far (never reset)
        xp: 0, level: 1, perks: {}, pendingPerks: 0,
        equip: emptyEquipment(),
        pack: [],
        keys: [], // keys to locked chests: a ring of their own, not pack slots (Eric)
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
      // One of the kind's welcome lines (text.log.welcomeByKind), on its own stream.
      const welcomes = text.log.welcomeByKind?.[dungeon.kind];
      log(welcomes?.length ? createRng(hashString(`${runSeed}:welcome`)).pick(welcomes) : text.log.welcome, { dungeon: state.tale.name });
    }
    EventBus.emit('state:changed', state);
    if (!restore) EventBus.emit('lore:show', state.tale);
  }

  function applySnapshot(snap) {
    const p = state.player;
    const item = (it) => ({ ...it, uid: factory.make(it.id).uid });
    Object.assign(p, { hp: snap.hp, maxHp: snap.mh, gold: snap.g, facing: snap.fc, conditions: snap.c ?? {}, quiver: snap.q ?? {}, rerolls: snap.rr ?? 0 });
    // Level from XP; perks not yet picked are offered again.
    p.xp = snap.x ?? 0;
    p.perks = snap.pk ?? {};
    p.level = levelFor(prog, p.xp);
    p.pendingPerks = Math.max(0, p.level - 1 - Object.values(p.perks).reduce((a, b) => a + b, 0));
    p.maxHp = maxHpFor(p, prog, config.player.health);
    state.firstTimes = new Set(Array.from({ length: snap.f }, (_, i) => `newFloor:${i + 1}:arrived`));
    for (const [slot, it] of Object.entries(snap.e ?? {})) p.equip[slot] = item(it);
    p.pack = (snap.k ?? []).map(item);
    // Keys ride on their own ring; a save from before that kept them in the pack: moved over.
    p.keys = [...(snap.ky ?? []).map(item), ...p.pack.filter((it) => catalog.get(it.id)?.kind === 'key')];
    p.pack = p.pack.filter((it) => catalog.get(it.id)?.kind !== 'key');
    state.identified = new Set([...state.identified, ...(snap.id ?? [])]); // plus what's known from the start (potions)
    state.run.turn = snap.t ?? 0;
    state.run.wanderingSpawned = snap.w ?? null;
    state.run.uniques.taken = new Set(snap.u ?? []);
    for (let f = 1; f <= snap.f; f++) state.refilledFloors.add(f);
    refreshStats();
    p.hp = Math.min(snap.hp, p.maxHp); // the saved health already counts worn jewelry
    enterFloor(snap.f);
  }

  // The Necromancer's pit (bosses.json lair.startRisen): [[totalFloors, risen], ...], the last row
  // the run reaches. Eric: 2 for a 3-floor run, 3 for 5, 4 for 8.
  function risenAtStart(table, floors) {
    if (!table?.length) return 0;
    return [...table].reverse().find(([f]) => floors >= f)?.[1] ?? table[0][1];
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
    if (state.lairSeal.length) { log(text.log[dungeon.lairSealLine] ?? text.log.lairSealed); sound('trap'); } // the Tombs: an iron gate, not rocks
  }

  // The boss is dead (Eric): the lair opens and a way out appears where it fell. You win when you
  // take it, so there's time to loot the lair (the Dragon Chest, with the Gold Key it dropped).
  function bossSlain(boss) {
    if (state.bossSlain) return;
    state.bossSlain = true;
    state.bossName = fullName(boss, monsterDef(boss));
    unsealLair();
    const spot = nearestOpen(boss.x, boss.y);
    if (spot) setCell(state.grid, spot[0], spot[1], 'exit');
    log(text.log.wayOut, { boss: state.bossName });
  }

  // The nearest plain floor square to (x, y), searching outward ring by ring.
  function nearestOpen(x, y) {
    for (let r = 0; r < 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const cx = x + dx; const cy = y + dy;
          if (getCell(state.grid, cx, cy) === 'floor' && !state.chests?.some((c) => c.x === cx && c.y === cy)) return [cx, cy];
        }
      }
    }
    return null;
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
    // Not localeCompare: its order depends on the player's language, and replays must sort the same everywhere.
    const byName = (x, y) => { const [p, q] = [x.toLowerCase(), y.toLowerCase()]; return p < q ? -1 : p > q ? 1 : x < y ? -1 : x > y ? 1 : 0; };
    state.player.pack.sort((a, b) => group(a) - group(b) || byName(name(a), name(b)));
    state.run.commands.push({ t: 'sort' }); // replays redo it (pack order)
    EventBus.emit('state:changed', state);
  });

  // Debug report (Copy report button): report.js.
  EventBus.on('report:request', (reply) => { if (state) reply(runReport({ state, catalog, config, monsterDef, logTail, dungeon })); });

  // The level-up card: three perks from your class, or gold for three new ones.
  EventBus.on('perk:choose', (id) => {
    if (!state || state.dead || state.won || !takePerk(progCtx(), id)) return;
    state.run.commands.push({ t: 'perk', id }); // picked on a card, not by a command: recorded for replays (tools/replay.mjs)
    refreshStats();
    attuneWands(state, catalog); // Attunement: the new charges show at once, not after your next turn
    updateLight(); // Lightbringer: the bigger light shows at once (recomputed before monsters act anyway; no visibility side effects)
    const next = pendingOffer(state, prog);
    if (next) EventBus.emit('levelup:offer', next);
    EventBus.emit('state:changed', state);
  });

  EventBus.on('perk:reroll', () => {
    if (!state || state.dead || state.won || !rerollPerks(progCtx())) return;
    state.run.commands.push({ t: 'reroll' }); // replays redo it
    EventBus.emit('levelup:offer', pendingOffer(state, prog));
    EventBus.emit('state:changed', state);
  });

  function killMonster(monster, template) {
    const def = monsterDef(monster);
    monster.hp = 0;
    // A thing rather than a creature has its own line for your kill (monsters.json killLine: a rift).
    const line = template === text.log.playerKills && def.killLine ? text.log[def.killLine] ?? template : template;
    log(line, { target: def.name, monster: def.name });
    sound(data.sounds.killByFaction?.[def.faction] ?? 'kill'); // people-like creatures die differently (sounds.json)
    // Kills you cause: XP, Bloodthirsty, and credit toward clearing its home.
    grantXp(progCtx(), killXp(prog, monster), def.name);
    const p = state.player;
    if (p.healOnKill && p.hp > 0 && p.hp < p.maxHp && isLiving(def)) { // Bloodthirsty: living creatures only
      const amount = Math.min(p.healOnKill, p.maxHp - p.hp);
      p.hp += amount;
      log(text.log.bloodthirsty, { amount });
    }
    if (monster.side) (state.sideKills ??= new Set()).add(monster.side);
    dropCarriedLight(monster, def);
    if (monster.boss) bossSlain(monster);
  }

  const player0 = () => state.player;

  // Amulet of Water Walking: deep water (not waterfalls or sinkholes) can be walked on.
  function waterWalkable(x, y) {
    const cell = getCell(state.grid, x, y);
    return !!state.player.gear?.waterWalking && !!cell?.startsWith('water-') && !monsterAt(state, x, y);
  }

  // Fire, gas and shock damage, burns, dropped torches, and damage to you (hazards.js).
  const { markBurned, damagePlayer, hurtCreaturesInHazards, applyElement, dropCarriedLight, burnGroundLights } = createHazards({
    data, env, log, sound, monsterDef, killMonster, getState: () => state,
  });

  // Lunge animation for attacks and blocked moves (cosmetic only).
  const bump = (id, fromX, fromY, toX, toY) => show('fx:bump', { id, dx: Math.sign(toX - fromX), dy: Math.sign(toY - fromY) });

  // Something moves you a tile (a Crocodile's drag): the same as stepping there, without the step sound.
  function shovePlayer(nx, ny) {
    const { player } = state;
    const [fromX, fromY] = [player.x, player.y];
    const fromCell = getCell(state.grid, fromX, fromY);
    show('fx:bump', { id: 'player', dx: Math.sign(nx - fromX), dy: Math.sign(ny - fromY) });
    player.x = nx;
    player.y = ny;
    describeTerrainChange(fromCell, getCell(state.grid, nx, ny));
    const trap = trapAt(state, nx, ny);
    if (trap) trigger(ctx(), trap, player);
    onPlayerMoved(ctx(), fromX, fromY);
    EventBus.emit('travel:interrupt');
  }

  // The monsters' turn (monster-turns.js).
  const monsterTurns = createMonsterTurns({
    data, beats, log, show, sound, bump, monsterDef, damagePlayer, killMonster, applyElement, dropCarriedLight, disguiseName, shovePlayer,
    spearStrike: (m) => spearStrike(ctx(), m), getState: () => state, getVision: () => vision,
  });

  // Throw Rock: a noise somewhere else. Monsters that aren't already after you come to look
  // (sleepers wake); a rock that hits a monster just makes it notice you. config.throwRock.
  function rockListeners(x, y) {
    return state.monsters.filter((m) => m.hp > 0 && !m.disguised && !m.boss && !(m.aware && m.lastKnown)
      && chebyshev(m.x, m.y, x, y) <= config.throwRock.noiseRadius);
  }
  // Close an open door next to you (the Keep; Eric 2026-12-25): a turn. Not with anything in the doorway.
  function closeDoor(x, y) {
    const { player } = state;
    const t = state.terrain[getCell(state.grid, x, y)];
    if (!t?.closesTo || chebyshev(player.x, player.y, x, y) !== 1) return false;
    if (monsterAt(state, x, y) || state.items.some((i) => i.x === x && i.y === y) || (state.corpses ?? []).some((c) => c.x === x && c.y === y) || trapAt(state, x, y)) {
      log(text.log.doorBlocked);
      return false;
    }
    setCell(state.grid, x, y, t.closesTo);
    log(text.log.doorClose); sound('thud');
    return true;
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
      const rp = state.player; const hd = monsterDef(hit); // a rock hurts with Brawler (secret) or Marksman; Slayers add, Piercing Shot gets past armor
      const hurt = rp.rockDamage ? applyArmor(rp.rockDamage + slayerBonus(rp, hit, hd), Math.max(0, (hd.armor ?? 0) - (rp.shotPierce ?? 0)), config.combat, state.combatRng) : 0;
      if (hurt) { hit.hp -= hurt; log(text.log.rockHurts, { monster: monsterDef(hit).name, damage: hurt }); if (hit.hp <= 0) killMonster(hit, text.log.playerKills); }
      else if (isVisible(state, hit)) log(text.log.rockHits, { monster: monsterDef(hit).name });
      sound('thud');
      return true;
    }
    triggerAt(ctx(), ix, iy);
    const heard = rockListeners(ix, iy);
    for (const m of heard) { m.asleep = false; m.aware = true; m.lastKnown = [ix, iy]; m.heardAt = [ix, iy]; } // heardAt: checking out a sound, not after you yet (the '?' mark)
    if (heard.some((m) => isVisible(state, m))) log(text.log.rockHeard);
    return true;
  }

  function refillQuiver(onlyNew) {
    for (const ammo of fillQuiver(state, catalog, data, onlyNew)) {
      log(text.log.quiverRefill, { ammo: text.ammoNames[ammo] ?? ammo });
    }
  }

  function descend() {
    const next = state.run.floor + 1;
    const word = state.terrain[getCell(state.grid, state.player.x, state.player.y)]?.actionText; // the Keep: Climb
    enterFloor(next);
    sound('stairs');
    log(text.log[word] ?? text.log.descend, { floor: next });
    if (config.stairs.refillOncePerFloor && !state.refilledFloors.has(next)) {
      state.refilledFloors.add(next);
      const missing = state.player.maxHp - state.player.hp;
      const amount = Math.round(missing * Math.max(config.stairs.healFractionOfMissing, state.player.stairsHeal ?? 0)); // Survivor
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
    // A bite (the Mimic) or a web (Eric 2026-12-28) pins you in place but you can still fight back, drink,
    // throw, zap or search, and each of those works you a little looser too; traps, nets, stone and
    // paralysis stop everything.
    const pinnedOnly = player.heldBy === 'bite' || player.heldBy === 'web';
    const fightingBack = cmd.t !== 'move' ? cmd.t !== 'descend' : !!monsterAt(state, player.x + cmd.dx, player.y + cmd.dy);
    if (player.held > 0 && pinnedOnly && fightingBack) {
      if (player.heldBy === 'bite') player.held -= 1;
      else {
        player.held = Math.max(0, player.held - (player.escapeArtist ? 2 : 1));
        if (player.held === 0) {
          log(text.log.stuck);
          tearFree(state, player.x, player.y); // the web under you goes (a no-op on other ground)
        }
      }
    } else if (player.held > 0) {
      player.held = Math.max(0, player.held - (player.escapeArtist && ESCAPES.includes(player.heldBy) ? 2 : 1)); // Escape Artist: twice as fast
      if (cmd.t === 'move') {
        bump('player', player.x, player.y, player.x + cmd.dx, player.y + cmd.dy);
        sound('stretch');
        show('fx:popup', { x: player.x, y: player.y, text: player.heldBy === 'web' ? text.popups.webbed : player.heldBy === 'stone' ? text.popups.stone : text.popups.stuck, kind: 'status', id: 'player' });
      }
      const net = player.heldBy === 'net';
      const stone = player.heldBy === 'stone'; // the Basilisk's gaze
      const jaws = player.heldBy === 'bear-trap'; // a Kobold Trapper's bear trap
      log(player.held > 0 ? (stone ? text.log.struggleStone : jaws ? text.log.struggleBearTrap : net ? text.log.struggleNet : text.log.struggle)
        : (stone ? text.log.stuckStone : jaws ? text.log.stuckBearTrap : net ? text.log.stuckNet : text.log.stuck));
      if (player.held === 0 && state.terrain[player.heldBy]?.tearsWhenFree) tearFree(state, player.x, player.y); // webs, a net
      return true;
    }
    const confirming = player.confirmTrap;
    player.confirmTrap = null; // stepping onto a known trap needs two moves in a row
    if (cmd.t === 'wait') { search(ctx()); show('fx:search', { x: player.x, y: player.y, reach: searchReach(state, data) }); if (rummage(ctx())) state.searching = 'heap'; return true; } // 'heap': it turned something up, so no 'nothing here' (traps.js)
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
    if (cmd.t === 'torch-throw') return throwTorch(ctx(), cmd.x, cmd.y); // throw-weapon.js
    if (cmd.t === 'close') return closeDoor(cmd.x, cmd.y);
    // Dual Wielding's second attack (rank 2+): the off hand strikes a creature next to you.
    const offTarget = state.offhand ? offhandTarget(cmd) : null;
    if (offTarget) {
      state.offhand = null;
      if (offTarget.x !== player.x) player.faceX = Math.sign(offTarget.x - player.x);
      bump('player', player.x, player.y, offTarget.x, offTarget.y);
      sound('hit');
      playerAttack(ctx(), offTarget, 'off');
      return true;
    }
    if (cmd.t === 'attack') {
      const target = monsterAt(state, cmd.x, cmd.y);
      if (!target || !canReach(state, target)) return false;
      if (shootsInstead()) return shoot(ctx(), cmd.x, cmd.y);
      drawMeleeWeapon(ctx()); // a bow in hand: the sword comes out as you strike, no turn lost
      bump('player', player.x, player.y, target.x, target.y);
      sound('hit');
      return afterMainAttack(playerAttack(ctx(), target));
    }
    if (cmd.t === 'descend') {
      // Eric: once the boss is dead you can leave from anywhere (the Exit Dungeon button), no hunting for the way out.
      if (state.bossSlain) { state.won = true; return 'left'; }
      const cell = getCell(state.grid, player.x, player.y);
      if (state.terrain[cell].action !== 'descend') return false;
      if (state.terrain[cell].win) { state.won = true; return 'left'; } // the way out of the boss's lair: nothing else moves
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
      if (target && shootsInstead()) { if (cmd.dx) player.faceX = Math.sign(cmd.dx); return shoot(ctx(), nx, ny); }
      if (target) { drawMeleeWeapon(ctx()); if (cmd.dx) player.faceX = Math.sign(cmd.dx); bump('player', player.x, player.y, nx, ny); sound('hit'); return afterMainAttack(playerAttack(ctx(), target)); }
      // A secret door you've found: walking into it opens it (Eric 2026-12-23; until then it's a marked wall).
      const secret = state.secretDoors?.find((d) => d.found && !d.opened && d.x === nx && d.y === ny);
      if (secret) {
        secret.opened = state.secretOpened = true;
        setCell(state.grid, nx, ny, 'secret-doorway');
        log(text.log.secretDoorOpened); sound('thud');
        return true;
      }
      // A closed door (the Keep; Eric): walking into it opens it. That's your turn; you stay where you are.
      const door = state.terrain[getCell(state.grid, nx, ny)];
      if (door?.opensTo) {
        if (cmd.dx) player.faceX = Math.sign(cmd.dx);
        bump('player', player.x, player.y, nx, ny);
        setCell(state.grid, nx, ny, door.opensTo);
        log(text.log.doorOpen); sound('thud');
        return true;
      }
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
      if (cmd.dx) player.faceX = Math.sign(cmd.dx); // the hero's picture faces the way it last stepped
      sound('step');
      show('fx:step', { x: nx, y: ny, noise: player.stats.noise ?? 0 }); // a faint ring as far as your steps carry (visuals stepRing)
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

  // The creature an off-hand strike would hit: one next to you that this command attacks.
  function offhandTarget(cmd) {
    const { player } = state;
    const [x, y] = cmd.t === 'move' ? [player.x + cmd.dx, player.y + cmd.dy] : cmd.t === 'attack' ? [cmd.x, cmd.y] : [null, null];
    if (x === null || chebyshev(player.x, player.y, x, y) !== 1) return null;
    const m = monsterAt(state, x, y);
    return m && !m.disguised && m.hp > 0 ? m : null;
  }

  // After a main-hand attack: with Dual Wielding rank 2+ the off hand gets its own attack before
  // anything else moves, if there's a creature next to you to swing at.
  function afterMainAttack(offReady) {
    const { player } = state;
    const near = offReady && state.monsters.some((m) => m.hp > 0 && !m.disguised && distanceTo(m, player.x, player.y) === 1);
    return near ? 'offhand' : true;
  }

  EventBus.on('command', (cmd) => {
    if (!state || state.dead || state.won) return;
    // A level-up choice waits for you: nothing happens until you pick a perk.
    const offer = pendingOffer(state, prog);
    if (offer) { EventBus.emit('levelup:offer', offer); return; }
    // The off hand was ready but you did something else: it lets the chance go, and the world takes
    // the turn your attack began before your new action.
    if (state.offhand && !offhandTarget(cmd)) {
      const { before } = state.offhand;
      state.offhand = null;
      playTurn(null, before);
      if (state.dead || state.won) return;
    }
    playTurn(cmd, state.offhand?.before);
  });

  // Walking into a monster with a sling, bow or crossbow in hand and no melee weapon in the pack to draw
  // (player-actions.js drawMeleeWeapon): you shoot it, not punch it (Eric 2026-12-31: a Ranger's last ten
  // blows were fists for 1-2 with a sling doing 2-3 in hand). Needs ammo (a sling has plenty).
  function shootsInstead() {
    const p = state.player;
    const r = p.stats.ranged;
    if (!r || p.pack.some((i) => catalog.get(i.id)?.kind === 'weapon')) return false;
    return r.ammo === 'unlimited' || (p.quiver[r.ammo] ?? 0) > 0;
  }

  // One turn: your action (cmd; null finishes a turn an attack began), then the world's.
  function playTurn(cmd, pendingBefore = null) {
    const before = pendingBefore ?? new Map(state.monsters.map((m) => [m, key(m.x, m.y)])); // to spot monsters stepping on traps
    beats.beginTurn();
    beats.open(state); // your action
    const hpBefore = new Map(state.monsters.map((m) => [m, m.hp]));
    const [fromX, fromY] = [player0().x, player0().y];
    const hitRun = state.player.hitRunReady; // Hit and Run: the last thing you did was a killing shot
    const threats = cmd?.t === 'move' ? disengageThreats(state) : []; // Disengage: who is next to you before the step
    state.player.hitRunReady = false;
    const result = cmd ? applyCommand(cmd) : true;
    refreshIfBooksChanged(); // picked up or dropped a book: its rank comes or goes at once
    const moved = player0().x !== fromX || player0().y !== fromY;
    if (!result) state.player.hitRunReady = hitRun; // nothing happened: still ready
    if (result && moved) state.player.movedTurn = state.run.turn; // Steady Aim (ranger.js)
    const free = result === true && cmd?.t === 'move' && (freeStep(state, moved) || (hitRun && moved) || disengageStep(state, threats, moved)); // Shadow/Water Walker, Hit and Run, Disengage
    // Anything you hurt knows it was you (a scavenger stops scavenging and comes for you).
    for (const [m, hp] of hpBefore) {
      if (m.hp >= hp) continue;
      Object.assign(m, { foe: 'player', aware: true, lastKnown: [player0().x, player0().y], attackedBy: 'player', attackedTurn: state.run.turn });
    }
    if (!result) { beats.close(state, 'player'); beats.endTurn([]); EventBus.emit('travel:interrupt'); return; }
    if (cmd) state.run.commands.push(cmd);
    if (result === 'offhand' || free) { // Dual Wielding: nothing moves until your off hand strikes (or you let it go); a free step
      if (!free) state.offhand = { before };
      removeDead(state); // what your first blow killed falls now
      dropKeys(state, spawnKey, log, text, keyName);
      if (!free) log(text.log.offhandReady); else updateVisibility(); // a free step: look from the new square
      if (free && moved) rechargeStaffs(state, catalog, true); // a free step is still a step (Mana Charge)
      beats.close(state, 'player');
      checkFirstTimes();
      EventBus.emit('state:changed', state);
      const levelUp = pendingOffer(state, prog);
      if (levelUp) EventBus.emit('levelup:offer', levelUp);
      beats.endTurn([]);
      EventBus.emit('travel:interrupt');
      return;
    }
    state.run.turn += 1;
    if (result === 'floor-changed' && !state.dead) { log(text.log.saved); makeSave(); }
    if (result !== 'floor-changed' && result !== 'left') {
      tickPlayerConditions(ctx());
      rechargeStaffs(state, catalog, moved && cmd?.t === 'move'); // Mana Charge: per step walked
      jewelryTurn(ctx());
      fletcherTurn(state); // the Ranger's Fletcher
    }
    beats.close(state, 'player');
    if (result !== 'floor-changed' && result !== 'left') {
      updateLight(); // monsters react to where the player is now
      monsterTurns.monstersAct(); // one beat each
      beats.open(state); // the world: traps, fire, gas, hazards
      checkMonsterSteps(ctx(), before);
      env.tick(state, state.envRng);
      if (tickGas({ ...ctx(), rng: state.envRng })) EventBus.emit('travel:interrupt');
      burnTraps(ctx());
      burnChests(ctx());
      hurtCreaturesInHazards();
      coughInGas(ctx()); // any gas: a chance to cough and be poisoned
      tickTrails(ctx()); // slime trails poison whatever stands on them, then fade
      tickAcid(ctx()); // acid pools corrode whatever stands in them, then dry up
      tickFoulWater(ctx()); // foul sewer water poisons whatever living stands in it
      refreshIfBooksChanged(); // something took a book (a thief, fire)
      splitSlimes(ctx()); // Splitting slimes below half health
      burstSlimes(ctx()); // Bursting slimes that died this turn
      burnGroundLights();
      beats.close(state, null);
      updateVisibility();
      // A monster opened a door where you could see it (monster-ai.js moveTo).
      if ((state.doorEvents ?? []).some(([x, y]) => state.visible?.has(key(x, y)))) log(text.log.doorOpenSeen);
      state.doorEvents = [];
      const steps = heardSteps(state, data, before, monsterDef);
      if (steps.length) EventBus.emit('fx:heard', { steps });
    }
    checkFirstTimes();
    // A rider fell from its mount this turn.
    for (const sp of state.splits ?? []) {
      if (state.visible?.has(key(sp.x, sp.y))) log(text.log.riderFalls, { rider: monsterDef({ type: sp.fell }).name, mount: monsterDef({ type: sp.survivor }).name });
    }
    state.splits = [];
    // A leader died this turn: its followers scatter.
    // A boss can have its own line (the Warlord's goblins scatter).
    for (const r of state.routs ?? []) log((r.boss && dungeon.boss?.deathText) || text.log.followersRout, { leader: r.name ?? monsterDef({ type: r.type }).name });
    state.routs = [];
    dropKeys(state, spawnKey, log, text, keyName); // carriers that died this turn
    if (state.lairBoss && !state.bossSlain && state.lairBoss.hp <= 0) bossSlain(state.lairBoss); // died some other way
    beats.announceMoves();
    EventBus.emit('state:changed', state);
    const levelUp = pendingOffer(state, prog);
    if (levelUp && !state.won && !state.dead) EventBus.emit('levelup:offer', levelUp); // no perk card over the end screen
    const finish = [];
    if (state.dead) finish.push(['player:died', { floor: state.run.floor, killer: state.killer, ...shareInfo() }]);
    else if (state.won && !state.wonAnnounced) {
      state.wonAnnounced = true;
      finish.push(['player:won', { floor: state.run.floor, boss: state.bossName, ...shareInfo() }]);
    }
    beats.endTurn(finish); // the end screen waits for the turn to finish playing
  }

  // Result line players can copy and share (works on daily seeds: same dungeon for everyone).
  function shareInfo() {
    const r = state.run;
    const values = {
      dungeon: state.tale?.name ?? '', length: text.runLength[r.preset], boss: state.bossName ?? '', cls: text.levelUp.paths[state.player.cls]?.name ?? '',
      floor: r.floor, gold: state.player.gold,
    };
    const tags = (r.mode === 'free' ? text.share.freeTag : '') + (r.continued ? text.share.continuedTag : '');
    // For the leaderboard (ui/leaderboard-panel.js): the result and the replay code that proves the run's day.
    const run = { dungeon: baseDungeon.id, mode: r.mode, preset: r.preset, continued: r.continued, won: !!state.won, floor: r.floor, gold: state.player.gold, turns: r.turn, cls: state.player.cls,
      replay: packReplay(state, { version: BUILD, dungeonId: dungeon.id }) };
    return { gold: state.player.gold, share: format(state.won ? text.share.win : text.share.loss, values) + tags, run };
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
  // It traces only what the player knows (seenOnly), so aiming into the dark reveals nothing.
  EventBus.on('aim:preview', ({ mode, uid, x, y }) => {
    if (!state) return;
    let shot;
    let affected = [];
    let effect = null; // the colour of what it covers (visuals aim.effects)
    if (mode === 'rock') {
      effect = 'sound';
      // Show who will hear it land.
      shot = throwPath(state, data, x, y, true);
      if (shot.impact && !monsterAt(state, shot.impact[0], shot.impact[1])) {
        affected = rockListeners(shot.impact[0], shot.impact[1]).filter((m) => isVisible(state, m)).map((m) => [m.x, m.y]);
      }
    } else if (mode === 'throw') {
      shot = throwPath(state, data, x, y, true);
      const item = state.player.pack.find((i) => i.uid === uid);
      const oil = item && catalog.get(item.id).def.throw?.oilSplash;
      if (shot.impact && oil) { affected = oil.map(([dx, dy]) => [shot.impact[0] + dx, shot.impact[1] + dy]); effect = 'oil'; }
      else if (shot.impact && item && catalog.get(item.id).def.throw?.fireBurst && state.identified.has(item.id)) {
        effect = 'fire';
        affected = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]
          .map(([dx, dy]) => [shot.impact[0] + dx, shot.impact[1] + dy]);
      }
    } else if (mode === 'torch-throw') {
      shot = throwPath(state, data, x, y, true); // where it lands (and lights what burns there)
      if (shot.impact) affected = [shot.impact];
      effect = 'fire';
    } else if (mode === 'zap') {
      const item = wandByUid(state.player, catalog, uid);
      shot = boltPath(state, data, x, y, true, boltRange(data, item && catalog.get(item.id).def));
      // Unknown wands only show the bolt's path, not what it will do.
      const known = item && !(state.appearances.has(item.id) && !state.identified.has(item.id));
      if (known) { affected = boltArea({ state, env }, catalog.get(item.id).def, shot.impact); effect = catalog.get(item.id).def.element; }
    } else {
      if (!state.player.stats.ranged) return;
      shot = shotPath(state, x, y, true);
    }
    const p = state.player;
    const danger = affected.some(([ax, ay]) => ax === p.x && ay === p.y);
    EventBus.emit('aim:previewResult', { mode, x, y, path: shot.path, impact: shot.impact, affected, danger, effect });
  });

  // Developer hook for testing elements that have no player source yet (cold, lightning, water).
  const dev = {
    apply(element, x, y) {
      const result = applyElement(element, x, y);
      updateVisibility();
      EventBus.emit('state:changed', state);
      return result;
    },
    // Test Arena and headless checks (dev-tools.js).
    ...createDevTools({
      data, get baseDungeon() { return baseDungeon; }, catalog, factory, eqConfig, promoCtx, monsterDef, refreshStats, enterFloor,
      getState: () => state, updateVisibility: () => updateVisibility(), fillQuiver: () => refillQuiver(true), ctx: () => ctx(),
    }),
  };

  return {
    // options: { preset, seed, mode: 'daily' | 'free', restore: snapshot | null, dungeon, cls (the class) }
    // dungeon: the dungeon file this run plays (the daily pool picks it, main.js); default: the one
    // the game was made with. A restored run must be given its own save's dungeon.
    start({ preset: chosenPreset = 'standard', seed, mode: chosenMode = 'daily', restore = null, dungeon: chosenDungeon = null, cls: chosenClass = null }) {
      if (chosenDungeon) baseDungeon = chosenDungeon;
      runSeed = restore ? restore.s : seed;
      dungeon = runDungeon(data, baseDungeon, runSeed);
      mode = restore ? restore.m : chosenMode;
      preset = restore ? restore.p : chosenPreset;
      cls = (restore ? restore.cl : chosenClass) ?? config.player.classes[0];
      newRun(restore);
    },
    get dungeonId() { return baseDungeon.id; },
    getState: () => state, dev, catalog, ctxForTests: () => ctx(),
  };
}
