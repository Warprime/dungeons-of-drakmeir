// Gas: a density per tile (state.env[k].gas, 0..maxDensity) that spreads, thins out, and
// explodes when an open flame touches thick gas. Also runs the Gas Chamber set piece.
// Numbers: data/elements.json "gas"; chamber settings: the dungeon's "gasChamber".
//
// Levels: thin (below igniteDensity) · thick (flame ignites it) · toxic (hurts each turn).
// state.chamber = { room, entrance, vent, triggered, level, turns, drained }
//
// ctx is game.js's context (state, data, text, log, rng, damagePlayer, killMonster, monsterDef, env).

import { key, getCell, setCell, DIRS_8, inBounds } from './grid.js?v=0.20.15';
import { rollDamage } from './combat.js?v=0.20.15';
import { tilesOf, isVisible, removeDead } from './creatures.js?v=0.20.15';
import { poisonPlayer, poisonMonster, canBePoisoned } from './poison.js?v=0.20.15';

const DIRS_4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export const gasAt = (state, x, y) => state.env.get(key(x, y))?.gas ?? 0;

export function gasLevel(data, density) {
  const g = data.elements.gas;
  if (density <= 0) return null;
  if (density >= g.toxicDensity) return 'toxic';
  return density >= g.igniteDensity ? 'thick' : 'thin';
}

// Adds gas to a square around (x, y) (chest gas puffs). Never thins existing gas.
// shape 'plus': only the squares in line with the middle (a + for radius 1), not the corners.
export function puffGas(state, data, x, y, density, radius, shape = null) {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (shape === 'plus' && dx && dy) continue;
      if (blocksGas(state, x + dx, y + dy)) continue;
      setGas(state, x + dx, y + dy, Math.min(data.elements.gas.maxDensity, Math.max(gasAt(state, x + dx, y + dy), density)));
    }
  }
}

function setGas(state, x, y, value) {
  const k = key(x, y);
  const s = state.env.get(k) ?? {};
  if (value > 0) { s.gas = value; state.env.set(k, s); return; }
  delete s.gas;
  if (Object.keys(s).length) state.env.set(k, s); else state.env.delete(k);
}

export const inRoom = (room, x, y) => !!room && x >= room.x0 && x <= room.x1 && y >= room.y0 && y <= room.y1;

function gasTiles(state) {
  const out = [];
  for (const [k, s] of state.env) if (s.gas) out.push([...k.split(',').map(Number), s.gas]);
  return out;
}

const blocksGas = (state, x, y) => {
  const cell = getCell(state.grid, x, y);
  return cell === null || !!state.terrain[cell].blocksGas;
};

// Gas flows from denser tiles to thinner neighbours, one unit at a time.
function diffuse(state) {
  const tiles = gasTiles(state);
  const flow = new Map();
  const add = (x, y, n) => flow.set(key(x, y), (flow.get(key(x, y)) ?? 0) + n);
  for (const [x, y, d] of tiles) {
    if (d < 2) continue;
    const lower = DIRS_4.map(([dx, dy]) => [x + dx, y + dy])
      .filter(([nx, ny]) => !blocksGas(state, nx, ny) && gasAt(state, nx, ny) <= d - 2)
      .sort((a, b) => gasAt(state, a[0], a[1]) - gasAt(state, b[0], b[1]));
    const give = Math.min(lower.length, Math.floor(d / 2));
    for (let i = 0; i < give; i++) { add(x, y, -1); add(lower[i][0], lower[i][1], 1); }
  }
  for (const [k, n] of flow) {
    const [x, y] = k.split(',').map(Number);
    setGas(state, x, y, gasAt(state, x, y) + n);
  }
}

// Is there an open flame on this tile? Fires, a carried or dropped torch, braziers.
function flameAt(state, data, x, y) {
  const fireLight = (id) => data.lightSources.find((l) => l.id === id)?.element === 'fire';
  if (state.env.get(key(x, y))?.burning) return true;
  const p = state.player;
  if (p.x === x && p.y === y && p.light?.element === 'fire') return true;
  if (state.monsters.some((m) => m.hp > 0 && m.carries && fireLight(m.carries) && tilesOf(m).some(([tx, ty]) => tx === x && ty === y))) return true;
  if (state.groundLights.some((g) => g.x === x && g.y === y && fireLight(g.source))) return true;
  const light = state.terrain[getCell(state.grid, x, y)]?.light;
  return !!light && fireLight(light);
}

function chamberSealed(state) {
  const c = state.chamber;
  return !!c?.triggered && !c.drained && getCell(state.grid, c.entrance[0], c.entrance[1]) === 'barricade';
}

// The chamber fills evenly, so its stages are readable: thin → thick → toxic.
function fillChamber(ctx) {
  const { state, data, text, log } = ctx;
  const c = state.chamber;
  if (!chamberSealed(state)) return;
  const g = data.elements.gas;
  c.turns += 1;
  if (c.turns % ctx.dungeon.gasChamber.fillEveryTurns === 0 && c.level < g.maxDensity) {
    const before = gasLevel(data, c.level);
    c.level += 1;
    const now = gasLevel(data, c.level);
    if (now !== before && now === 'thick') log(text.log.gasThick);
    if (now !== before && now === 'toxic') log(text.log.gasToxic);
  }
  for (let y = c.room.y0; y <= c.room.y1; y++) {
    for (let x = c.room.x0; x <= c.room.x1; x++) setGas(state, x, y, Math.max(gasAt(state, x, y), c.level));
  }
}

function emitVents(ctx) {
  const { state, data } = ctx;
  const v = data.elements.gas.vent;
  if (state.run.turn % v.everyTurns !== 0) return;
  for (const [x, y] of state.gasVents ?? []) {
    setGas(state, x, y, Math.min(data.elements.gas.maxDensity, gasAt(state, x, y) + v.amount));
  }
}

// Connected gas tiles from (x, y): what would go up together (for the Torch preview).
export function gasRegion(state, x, y) {
  if (!gasAt(state, x, y)) return [];
  const region = [];
  const seen = new Set([key(x, y)]);
  const queue = [[x, y]];
  while (queue.length) {
    const [cx, cy] = queue.shift();
    region.push([cx, cy]);
    for (const [dx, dy] of DIRS_8) {
      const k = key(cx + dx, cy + dy);
      if (!seen.has(k) && inBounds(state.grid, cx + dx, cy + dy) && gasAt(state, cx + dx, cy + dy) > 0) { seen.add(k); queue.push([cx + dx, cy + dy]); }
    }
  }
  return region;
}

// Every connected gas tile goes up at once. Returns the blast so game.js can redraw.
function explode(ctx, sx, sy) {
  const { state, data, text, log, rng } = ctx;
  const g = data.elements.gas;
  const region = gasRegion(state, sx, sy).map(([x, y]) => [x, y, gasAt(state, x, y)]);
  log(text.log.gasExplodes);
  const hitAt = new Map(region.map(([x, y, d]) => [key(x, y), d]));
  const damageFor = (x, y) => {
    const d = hitAt.get(key(x, y));
    if (!d) return 0;
    let dmg = rollDamage(rng, d >= g.igniteDensity ? g.explosion.thickDamage : g.explosion.thinDamage);
    const wet = state.env.get(key(x, y))?.wet || state.terrain[getCell(state.grid, x, y)].waterDepth !== undefined;
    if (wet && g.explosion.waterHalves) dmg = Math.ceil(dmg / 2);
    return dmg;
  };

  const p = state.player;
  const toPlayer = damageFor(p.x, p.y);
  if (toPlayer) { log(text.log.gasExplosionHits, { damage: toPlayer }); ctx.damagePlayer(toPlayer, text.death.gasExplosion, 'fire'); }
  for (const m of state.monsters) {
    if (m.hp <= 0) continue;
    const dmg = Math.max(0, ...tilesOf(m).map(([tx, ty]) => damageFor(tx, ty)));
    if (!dmg) continue;
    m.hp -= dmg;
    m.aware = true;
    const def = ctx.monsterDef(m);
    if (m.hp <= 0) { if (isVisible(state, m)) ctx.killMonster(m, text.log.gasExplosionKills); else ctx.dropCarriedLight?.(m); }
    else if (isVisible(state, m)) log(text.log.gasExplosionMonster, { monster: def.name, damage: dmg });
  }
  removeDead(state);

  // The gas burns off as a flash of fire; flammable tiles catch properly.
  for (const [x, y, d] of region) {
    setGas(state, x, y, 0);
    ctx.env.flame(state, x, y, { intensity: d >= g.igniteDensity ? 1 : 0.5, turns: 1 });
  }
  // Barricades next to the blast are blown apart.
  if (g.explosion.breaksBarricades) {
    let broke = false;
    for (const [x, y] of region) {
      for (const [dx, dy] of DIRS_8) {
        if (getCell(state.grid, x + dx, y + dy) !== 'barricade') continue;
        setCell(state.grid, x + dx, y + dy, 'floor');
        state.tileHp?.delete(key(x + dx, y + dy));
        broke = true;
      }
    }
    if (broke) log(text.log.gasBarricade);
  }
  return region;
}

// Thick gas touching an open flame explodes. A fire on the ground also sets off thick gas
// right next to it (so you can light a cloud from its thin edge); a carried flame needs thick
// gas on its own tile. Returns the blast region, or null.
function checkIgnition(ctx) {
  const { state, data } = ctx;
  const ignite = data.elements.gas.igniteDensity;
  const thick = (x, y) => gasAt(state, x, y) >= ignite;
  for (const [x, y] of gasTiles(state)) {
    if (thick(x, y) && flameAt(state, data, x, y)) return explode(ctx, x, y);
    if (state.env.get(key(x, y))?.burning && DIRS_8.some(([dx, dy]) => thick(x + dx, y + dy))) return explode(ctx, x, y);
  }
  return null;
}

// One gas turn. Called after the fire tick. Returns the blast region if something exploded.
export function tickGas(ctx) {
  const { state, data, rng } = ctx;
  const early = checkIgnition(ctx); // flames lit this turn meet the gas before it drifts
  if (early) return early;
  fillChamber(ctx);
  emitVents(ctx);
  diffuse(state);
  const sealed = chamberSealed(state);
  for (const [x, y, d] of gasTiles(state)) {
    if (sealed && inRoom(state.chamber.room, x, y)) continue;
    if (rng.chance(data.elements.gas.dissipateChance)) setGas(state, x, y, d - 1);
  }
  return checkIgnition(ctx);
}

// Flames lit by the player's own action (Torch on a tile, a flask) can set gas off immediately.
export const igniteNow = (ctx) => checkIgnition(ctx);

// Breathing gas (Eric 2026-12-17): each turn every living creature standing in any gas (you; monsters
// of flesh that aren't undead) may cough on it, which poisons it (elements.json gas.cough). Yours is
// the venomous bite's poison (a Healing Potion cures it); a monster's ticks with its bleeding
// (monster-turns.js). A fresh cough restarts the poison, never shortening one already running.
// Rolls: state.envRng.
export function coughInGas(ctx) {
  const { state, data, text, log, popup, monsterDef } = ctx;
  const c = data.elements.gas.cough;
  if (!c || state.dead) return;
  const p = state.player;
  if (gasAt(state, p.x, p.y) > 0 && state.envRng.chance(c.chance)) {
    popup?.({ x: p.x, y: p.y, text: text.popups.cough, kind: 'status', id: 'player' });
    log(text.log.gasCough);
    poisonPlayer(state, c.poison, 'longer'); // nothing while an Antidote lasts
  }
  for (const m of state.monsters) {
    if (m.hp <= 0 || !tilesOf(m).some(([x, y]) => gasAt(state, x, y) > 0)) continue;
    const def = monsterDef(m);
    if (!canBePoisoned(def) || !state.envRng.chance(c.chance)) continue; // living things breathe
    poisonMonster(m, def, c.poison);
    if (isVisible(state, m)) popup?.({ x: m.x, y: m.y, text: text.popups.cough, kind: 'status', id: m.id });
  }
}

// Toxic gas hurts everyone standing in it.
export function toxicDamageAt(state, data, x, y) {
  return gasLevel(data, gasAt(state, x, y)) === 'toxic' ? data.elements.gas.toxicDamage : 0;
}

// The player stepped somewhere: seal the chamber on first entry; warn about gas and open flames.
export function onPlayerMoved(ctx, fromX, fromY) {
  const { state, text, log } = ctx;
  const p = state.player;
  const c = state.chamber;
  if (c && !c.triggered && inRoom(c.room, p.x, p.y)) {
    c.triggered = true;
    setCell(state.grid, c.entrance[0], c.entrance[1], 'barricade');
    log(text.log.gasSealed);
    if (p.light?.element === 'fire') log(text.log.gasTorchWarning);
    return true;
  }
  if (gasAt(state, p.x, p.y) > 0 && gasAt(state, fromX, fromY) === 0) {
    log(text.log.gasEnter);
    if (p.light?.element === 'fire') log(text.log.gasTorchWarning);
    return true;
  }
  return false;
}

// Opening the chamber's drain grate clears the gas and stops the filling.
export function drainChamber(state) {
  const c = state.chamber;
  if (!c) return;
  c.drained = true;
  for (let y = c.room.y0; y <= c.room.y1; y++) for (let x = c.room.x0; x <= c.room.x1; x++) setGas(state, x, y, 0);
}
