// Developer tools for the Test Arena (tools/arena.html) and the headless checks
// (tools/check_bosses.mjs). Reached only through window.__drakmeirGame.dev: nothing in the game
// calls these, so players never see them. They change the run freely (a run touched by them
// can't be replayed from its commands).

import { hypot } from '../core/exact-math.js?v=0.19.75';
import { EventBus } from '../core/event-bus.js?v=0.19.75';
import { createRng, hashString } from '../core/rng.js?v=0.19.75';
import { getCell, key } from './grid.js?v=0.19.75';
import { makeMonster } from './floor-monsters.js?v=0.19.75';
import { promote } from './promotion.js?v=0.19.75';
import { pickBoss } from './boss-plan.js?v=0.19.75';
import { newItem } from './items.js?v=0.19.75';
import { slotsFor } from './equipment.js?v=0.19.75';
import { equipItem } from './player-actions.js?v=0.19.75';
import { xpToReach, maxHpFor } from './progression.js?v=0.19.75';
import { knowsTraps } from './traps.js?v=0.19.75';
import { monsterAt } from './creatures.js?v=0.19.75';
import { disguiseAsChest } from './treasure.js?v=0.19.75';
import { placeSecrets } from './floor-secrets.js?v=0.19.75';

// g: { data, baseDungeon, catalog, factory, eqConfig, promoCtx, getState, enterFloor, refreshStats,
//      updateVisibility, monsterDef, fillQuiver, ctx }
export function createDevTools(g) {
  const { data, catalog } = g;
  let spawned = 0;
  const changed = () => { g.updateVisibility(); EventBus.emit('state:changed', g.getState()); };
  const walkable = (state, x, y) => { const c = getCell(state.grid, x, y); return c !== null && !data.terrain[c].blocksMove; };

  return {
    // The first seed (from `from`) whose run ends with this boss. null if no pool has it.
    seedFor(bossId, from = 1) {
      for (let seed = from; seed < from + 200000; seed++) if (pickBoss(data, g.baseDungeon, seed) === bossId) return seed;
      return null;
    },
    // Which boss a seed picks (null: the dungeon's own boss block).
    bossFor: (seed) => pickBoss(data, g.baseDungeon, seed),
    bossIds: () => [...new Set((g.baseDungeon.bossPools ?? []).flatMap((p) => p.bosses.filter((b) => b.weight > 0).map((b) => b.id)))],

    // Straight to a floor (the last one: the boss lair). Pending level-up cards are dropped.
    goToFloor(number) {
      const state = g.getState();
      const n = Math.max(1, Math.min(state.run.totalFloors, number ?? state.run.totalFloors));
      g.enterFloor(n);
      state.refilledFloors?.add(n);
      state.player.pendingPerks = 0;
      changed();
      return n;
    },

    // Hero level (no perk cards), full health.
    setLevel(level) {
      const p = g.getState().player;
      p.level = Math.max(1, Math.min(data.progression.levels.maxLevel, level));
      p.xp = xpToReach(data.progression, p.level);
      p.pendingPerks = 0;
      p.maxHp = maxHpFor(p, data.progression, data.config.player.health);
      p.hp = p.maxHp;
      g.refreshStats();
      changed();
    },

    // God mode: nothing can bring you down (health is topped up every time anything changes).
    setGod(on) {
      const state = g.getState();
      state.player.devGod = !!on;
      if (on) state.player.hp = state.player.maxHp;
      changed();
    },
    healFull() { const p = g.getState().player; p.hp = p.maxHp; changed(); },

    // Gives an item; equips it (the game's own way: a bow sets your torch down) when it can be
    // worn or held. Returns its name, or null.
    give(id, { upgrade = 0, wear = true } = {}) {
      const state = g.getState();
      if (!catalog.get(id)) return null;
      const item = newItem(g.factory, catalog, id, upgrade);
      state.player.pack.push(item);
      const slots = slotsFor(catalog, g.eqConfig, item, state.player);
      if (wear && slots.length) equipItem(g.ctx(), item.uid, slots[0]);
      g.fillQuiver?.();
      g.refreshStats();
      changed();
      return catalog.get(id).name;
    },
    // Every item the game knows, for pickers: [{ id, name, kind }].
    items: () => [...catalog.entries()].map(([id, e]) => ({ id, name: e.name, kind: e.kind, slot: e.slot ?? null })),

    // Puts a monster at (x, y), or on the nearest free square around you.
    // opts: { tier: 'champion'|'unique'|'boss', trait, x, y, asleep }
    spawn(type, opts = {}) {
      const state = g.getState();
      const def = data.monsters.find((d) => d.id === type);
      if (!def) return null;
      // A big creature (2×2) needs all its squares free (they run right and down from its spot).
      const span = def.size?.[0] ?? 1;
      const roomFor = (sx, sy) => {
        for (let dy = 0; dy < span; dy++) {
          for (let dx = 0; dx < span; dx++) {
            const [x, y] = [sx + dx, sy + dy];
            if (!walkable(state, x, y) || monsterAt(state, x, y) || (x === state.player.x && y === state.player.y)) return false;
          }
        }
        return true;
      };
      let spot = opts.x != null ? [opts.x, opts.y] : null;
      if (spot && span > 1 && !roomFor(...spot)) return null;
      if (!spot) {
        const { x, y } = state.player;
        for (let r = 2; r < 8 && !spot; r++) {
          for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r && !spot; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) === r && roomFor(x + dx, y + dy)) spot = [x + dx, y + dy];
          }
        }
      }
      if (!spot) return null;
      const m = makeMonster(def, `dev-${++spawned}`, spot[0], spot[1], data.config.monsterHabitats.default);
      const tier = opts.tier || (opts.trait ? 'champion' : null);
      if (tier) promote(g.promoCtx, m, def, tier, createRng(hashString(`dev:${spawned}:${type}`)), opts.trait || null, state.run.floor);
      if (opts.asleep) m.asleep = true;
      if (def.disguise) disguiseAsChest(createRng(hashString(`dev:${spawned}:chest`)), data, m, g.getState().run.floor); // as in the game: a chest from this floor
      m.knowsTraps = knowsTraps(data, g.monsterDef(m));
      state.monsters.push(m);
      changed();
      return { id: m.id, name: g.monsterDef(m).name, x: m.x, y: m.y };
    },
    monsters: () => data.monsters.map((d) => ({ id: d.id, name: d.name, faction: d.faction, family: d.family })),
    tiers: () => Object.keys(data.promotions.tiers).filter((t) => !['role', 'mod'].includes(t)),
    traits: () => Object.entries(data.promotions.traits).filter(([id]) => !id.startsWith('_')).map(([id, t]) => ({ id, name: t.name ?? id })),

    // Removes every monster but the boss (or all of them).
    clearMonsters(keepBoss = true) {
      const state = g.getState();
      state.monsters = state.monsters.filter((m) => keepBoss && m.boss);
      changed();
    },
    // Puts every square on the map into memory (seen once).
    revealMap() {
      const state = g.getState();
      for (let y = 0; y < state.grid.height; y++) for (let x = 0; x < state.grid.width; x++) state.memory.add(key(x, y));
      changed();
    },
    // Sets the squares within radius of (x, y) burning (or smouldering: embers) for the effects tester.
    // opts: { turns, intensity (below 1: a half fire), embers: true }
    setFire(x, y, radius = 1, opts = {}) {
      const state = g.getState();
      const turns = opts.turns ?? 8;
      for (let yy = y - radius; yy <= y + radius; yy++) {
        for (let xx = x - radius; xx <= x + radius; xx++) {
          if (!walkable(state, xx, yy)) continue;
          const s = state.env.get(key(xx, yy)) ?? {};
          if (opts.embers) { delete s.burning; s.embers = turns; } else s.burning = { turnsLeft: turns, total: turns, glow: 3, age: 1, intensity: opts.intensity ?? 1 };
          state.env.set(key(xx, yy), s);
        }
      }
      changed();
    },
    // Sets the squares within radius of (x, y) frozen, electrified or steaming (what: 'frozen' |
    // 'electrified' | 'steam'), for the effects tester. turns: how long sparks and steam last.
    setSquares(x, y, radius, what, turns = 4) {
      const state = g.getState();
      for (let yy = y - radius; yy <= y + radius; yy++) {
        for (let xx = x - radius; xx <= x + radius; xx++) {
          if (getCell(state.grid, xx, yy) === null) continue;
          const s = state.env.get(key(xx, yy)) ?? {};
          s[what] = what === 'frozen' ? true : turns;
          state.env.set(key(xx, yy), s);
        }
      }
      changed();
    },
    // Digs a secret stash (a hidden room with a chest, behind a secret door) into the rock off a passage
    // within `radius` squares of you, as the mines will have (floor-secrets.js). The door is hidden: find
    // it in light (Search and Detection help). Returns the door's square, or null if no rock fits one.
    placeSecretDoor(radius = 6) {
      const state = g.getState();
      const p = state.player;
      const reach = new Map();
      for (let y = p.y - radius; y <= p.y + radius; y++) for (let x = p.x - radius; x <= p.x + radius; x++) if (walkable(state, x, y)) reach.set(key(x, y), 0);
      const cfg = { perFloor: [1, 1], room: [3, 4], chestBonus: 1 };
      const out = placeSecrets({ ...data, dungeon: { ...data.dungeon, secretDoors: cfg }, floorNumber: state.run.floor },
        createRng(hashString(`dev:stash:${state.run.turn}:${p.x},${p.y}`)), state.grid, reach, (x, y) => x === p.x && y === p.y);
      if (!out.doors.length) return null;
      (state.secretDoors ??= []).push(...out.doors);
      state.chests.push(...out.chests);
      changed();
      return [out.doors[0].x, out.doors[0].y];
    },
    // Puts a hidden trap on (x, y) (replacing any there), for walking onto it. dir: which way a
    // swinging log pushes. Floor traps only (chest traps go off from a chest). The screen isn't
    // updated here, or your light would spot it before you step on it.
    placeTrap(id, x, y, dir = [1, 0]) {
      const state = g.getState();
      const def = data.traps.types.find((t) => t.id === id);
      if (!def || !walkable(state, x, y)) return false;
      state.traps = (state.traps ?? []).filter((t) => t.x !== x || t.y !== y);
      const trap = { id, x, y, known: false, disarm: 0 };
      if (def.effect.push) trap.dir = dir;
      state.traps.push(trap);
      return true;
    },
    teleport(x, y) {
      const state = g.getState();
      if (!walkable(state, x, y) || monsterAt(state, x, y)) return false;
      state.player.x = x;
      state.player.y = y;
      changed();
      return true;
    },
    // The caster on (x, y) starts charging its big spell (it casts as soon as it sees you). Returns
    // the spell's kind for its glow, or null if nothing there has a big spell (Spellcaster trait).
    startChanneling(x, y) {
      const m = g.getState().monsters.find((o) => o.hp > 0 && o.x === x && o.y === y);
      const big = m && g.monsterDef(m).caster?.big;
      if (!big) return null;
      m.channeling = true;
      changed();
      return big.element ?? 'death';
    },
    // Just outside the boss's lair, facing its middle (or null).
    lairDoor() {
      const state = g.getState();
      const L = state.lair;
      if (!L) return null;
      const cx = (L.x0 + L.x1) / 2;
      const cy = (L.y0 + L.y1) / 2;
      let best = null;
      for (let y = L.y0 - 4; y <= L.y1 + 4; y++) {
        for (let x = L.x0 - 4; x <= L.x1 + 4; x++) {
          if (x >= L.x0 - 1 && x <= L.x1 + 1 && y >= L.y0 - 1 && y <= L.y1 + 1) continue;
          if (!walkable(state, x, y) || monsterAt(state, x, y)) continue;
          const d = hypot(x - cx, y - cy); // straight-line: the middle of a side beats a corner
          if (!best || d < best[2]) best = [x, y, d];
        }
      }
      return best && [best[0], best[1]];
    },
  };
}
