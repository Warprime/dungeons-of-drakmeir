// Experience, levels and perks (data/progression.json).
// XP comes from kills you cause and from first-time things (new floor, chest, disarmed trap, ...).
// Each level: more max HP, a full heal, then one perk picked from a seeded offer of three from your
// class (picked when the run starts, Eric 2026-12-31; at most one General perk mixed in), so on a daily
// everyone of the same class sees the same choices. Gold buys a new offer (rerollPerks).

import { createRng, hashString } from '../core/rng.js?v=0.20.29';
import { getCell, key } from './grid.js?v=0.20.29';
import { pow } from '../core/exact-math.js?v=0.20.29';

// Fire Brand: a burning melee weapon lights your way like a torch (and counts as one: you can light
// things next to you). Called after the other light changes (game.js refreshStats).
export function brandLight(p, config, name) {
  if (!p.fireBrand || !p.stats.mainFamily || p.glow >= p.brandGlow && p.light?.element === 'fire') return;
  p.glow = Math.max(p.glow, p.brandGlow);
  p.lightRadius = Math.min(config.light.maxRadius, p.glow);
  p.light = p.light ? { ...p.light, glow: p.glow, element: 'fire' } : { id: 'fire-brand', name, glow: p.glow, color: '#ffb050', shape: 'radial', element: 'fire' };
}

// Shadow Walker / Water Walker: is this step free (nothing else moves)? Every second step in a row that
// ends in darkness (no light of your own, little on your square: darkBelow) or in water (ankle-deep or
// deeper). A step that doesn't qualify starts the count again. moved: you changed squares.
export function freeStep(state, moved) {
  const p = state.player;
  const t = state.terrain[getCell(state.grid, p.x, p.y)];
  const dark = p.shadowWalker && p.glow <= 0 && (state.light?.get(key(p.x, p.y))?.brightness ?? 0) < (p.darkBelow || 0.15);
  const wet = p.waterWalker && (t?.waterDepth ?? 0) >= 1;
  if (!moved || !(dark || wet)) { p.freeStepReady = false; return false; }
  p.freeStepReady = !p.freeStepReady;
  return !p.freeStepReady;
}

// Total XP needed to reach `level` (level 1 = 0).
export function xpToReach(prog, level) {
  const { firstStep, stepIncrease } = prog.levels;
  let total = 0;
  for (let l = 1; l < level; l++) total += firstStep + stepIncrease * (l - 1);
  return total;
}

export function levelFor(prog, xp) {
  let level = 1;
  while (level < prog.levels.maxLevel && xp >= xpToReach(prog, level + 1)) level++;
  return level;
}

export const rankOf = (player, id) => player.perks?.[id] ?? 0;

// Sum of one perk field over the player's ranks.
// A perk's value is per rank (x rank), or a list: the total at each rank (Dark Vision [2, 3, 4]).
// withBooks: counting the ranks carried books add (player.perkRanks, set by game.js refreshStats).
export function perkTotal(player, prog, field, withBooks = true) {
  let total = 0;
  for (const [id, rank] of Object.entries((withBooks && player.perkRanks) || player.perks || {})) {
    const v = prog.perks.list[id]?.[field] ?? 0;
    total += Array.isArray(v) ? v[Math.min(rank, v.length) - 1] ?? 0 : v * rank;
  }
  return total;
}

export function maxHpFor(player, prog, baseHealth) {
  return baseHealth + prog.levels.hpPerLevel * ((player.level ?? 1) - 1) + perkTotal(player, prog, 'maxHp', false) + (player.gearMaxHp ?? 0); // a book's Tough rides in gearMaxHp
}

// After equipment stats are worked out: add what perks give, plus gear (worn jewelry's effects,
// same words: jewelry.js). Max HP is handled in maxHpFor.
export function applyPerks(player, prog, gear = {}) {
  const s = player.stats;
  const total = (k) => perkTotal(player, prog, k) + (gear[k] ?? 0);
  const bare = !s.mainFamily && !s.off && !s.ranged; // no weapon, bow or sling in hand (a shield or torch is fine)
  const dmg = total('damage') + (bare ? total('unarmedDamage') : 0); // Brawler: fists only
  s.damage = s.damage.map((d) => d + dmg);
  if (s.off) s.off.damage = s.off.damage.map((d) => d + total('damage'));
  s.sneakBonus = total('sneakDamage'); // Sneak Attack perk: added to every sneak hit
  s.offHandStrike = total('offHandStrike'); // Dual Wielding: the off-hand hit's share of its damage (0: no off-hand hit)
  s.offHandSeparate = total('offHandSeparate') > 0; // ... aimed as a second attack of its own
  const quiet = total('noise'); // Silent (negative): your swings are quieter too
  s.attackNoise = Math.max(0, s.attackNoise + quiet);
  if (s.off) s.off.attackNoise = Math.max(0, s.off.attackNoise + quiet);
  s.armor = Math.max(0, s.armor + total('armor') + (s.shield ? total('shieldArmor') : 0) // Guardian: with a shield
    + (s.armorPieces ?? 0) * total('armorPerPiece')); // Armor Training: per piece worn
  s.noise += total('noise');
  player.packBonus = total('pack');
  player.perkDarkVision = total('darkVision');
  player.potionBonus = total('potionBonus');
  player.fireTaken = Math.max(0, 1 + total('fireTaken'));
  player.lightningTaken = Math.max(0, 1 + total('lightningTaken'));
  player.coldTaken = Math.max(0, 1 + total('coldTaken'));
  player.healOnKill = total('healOnKill');
  player.rockDamage = total('rockDamage') + total('rangedDamage'); // a thrown rock that hits hurts (Brawler's secret, Marksman)
  // Phase 3 perks (docs/perk-plan.md): read where each happens (combat-traits.js, magic.js, traps.js, ...).
  for (const k of ['meleePierce', 'shotPierce', 'berserkDamage', 'knifeDamage', 'rangedDamage', 'bleedDamage', 'cleaveDamage', 'cleaveAll',
    'secondWind', 'fearsome', 'poisonHits', 'shadow', 'trapExpert', 'escapeArtist', 'wandDamage', 'maxCharges', 'rechargePercent',
    'poisonResist', 'scrollKeep', 'perkGlow', 'stairsHeal', 'maceDaze', 'fireBrand', 'brandGlow', 'shadowWalker', 'waterWalker', 'darkBelow', 'spearmaster', 'arcane', 'treasureHunter', 'elementalist',
    'pointBlank', 'pointBlankRange', 'fletcherEvery', 'fletcherCap', 'hitAndRun', 'disengage', 'ambush', 'steadyAim', 'pinShot']) player[k] = total(k); // the Ranger's: ranger.js
  // Long Shot: farther shots (a copy: stats.ranged is the weapon's own data).
  if (s.ranged && total('rangedRange')) s.ranged = { ...s.ranged, range: s.ranged.range + total('rangedRange') };
  // Ring of Mana: 20% faster on top of Mana Charge (multiplied: 60 -> 48 alone, 38 with rank 1).
  if (gear.rechargeFaster) player.rechargePercent = (player.rechargePercent || 100) * (1 - gear.rechargeFaster);
  player.dodge = (prog.perks.list.dodge?.dodgeNotIn ?? []).includes(player.equip?.body?.id) ? 0 : total('dodge'); // Dodge: not in heavy armor
  // Slayers: +damage against whole families (undead, beastkin, ...): family -> bonus.
  player.slayers = {};
  for (const [id, rank] of Object.entries(player.perkRanks ?? player.perks ?? {})) {
    const perk = prog.perks.list[id];
    for (const f of perk?.slayerFamilies ?? []) player.slayers[f] = (player.slayers[f] ?? 0) + perk.slayerDamage * rank;
  }
  player.searchReach = total('searchReach'); // Detection: Search reaches farther (traps.js)
  player.spotBonus = total('spotBonus'); // Detection: every spotting roll x(1 + this)
}

export function killXp(prog, m) {
  // A risen body (a Necromancer's, or one that rose by itself): the body already gave its XP.
  // A slime's split-off half (slime-traits.js): the whole one gives the XP.
  // A Black Obelisk's summons give none; a creature its beam changed gives what it was before.
  if (m.risenBy || m.raisedBody || m.splitOff || m.summoned) return 0;
  const type = m.xpAs ?? m.type;
  const base = prog.xp.monsters[type] ?? prog.xp.defaultMonster;
  return Math.round(base * (prog.xp.tierMult[m.promo?.tier] ?? 1));
}

// The perks offered at `level` to a player of class `path` (same for everyone of that class on the same
// seed and with as many rerolls so far): drawn from the class's perks and the General ones together, at
// most generalMax General (more only if the class has run out). After a reroll, the perks of the offer
// before it are left out while there are enough others, so gold always buys something new.
export function perkOffer(prog, seed, level, player, path, rerolls = player.rerolls ?? 0) {
  const rng = createRng(hashString(`${seed}:perks:${level}:${path}${rerolls ? `:r${rerolls}` : ''}`));
  const list = prog.perks.list;
  const open = Object.keys(list).filter((id) => rankOf(player, id) < list[id].maxRank);
  const own = (id) => (list[id].paths ?? []).includes(path);
  let pool = open.filter((id) => own(id) || (list[id].paths ?? []).includes('general'));
  if (rerolls > 0) {
    const before = new Set(perkOffer(prog, seed, level, player, path, rerolls - 1));
    const fresh = pool.filter((id) => !before.has(id));
    if (fresh.length >= prog.perks.offered) pool = fresh;
  }
  const out = [];
  let general = 0;
  while (out.length < prog.perks.offered && pool.length) {
    const id = pool.splice(Math.floor(rng.next() * pool.length), 1)[0];
    if (!own(id) && general >= (prog.perks.generalMax ?? 1) && pool.some(own)) continue;
    if (!own(id)) general += 1;
    out.push(id);
  }
  return out;
}

// What the next reroll costs: 5 gold, doubling with each one, never cheaper again during the run (Eric).
export function rerollCost(prog, player) {
  const r = prog.perks.reroll;
  return r.cost * pow(r.factor, player.rerolls ?? 0);
}

// ctx: { state, prog, baseHealth, log, show, text, format }
export function grantXp(ctx, amount, reason) {
  const { state, prog } = ctx;
  const p = state.player;
  if (!amount || state.dead) return;
  p.xp = (p.xp ?? 0) + amount;
  ctx.show('xp:gain', { amount, reason });
  const level = levelFor(prog, p.xp);
  while ((p.level ?? 1) < level) {
    p.level = (p.level ?? 1) + 1;
    p.maxHp = maxHpFor(p, prog, ctx.baseHealth);
    if (prog.levels.fullHealOnLevel) p.hp = p.maxHp;
    p.pendingPerks = (p.pendingPerks ?? 0) + 1;
    ctx.log(ctx.text.log.levelUp, { level: p.level, hp: prog.levels.hpPerLevel });
  }
}

// First-time events: award once per key (e.g. 'chest:12,4').
export function firstTime(ctx, event, key, values) {
  const seen = (ctx.state.firstTimes ??= new Set());
  if (seen.has(key)) return;
  seen.add(key);
  grantXp(ctx, ctx.prog.xp.events[event] ?? 0, ctx.format(ctx.text.xpEvents[event] ?? event, values ?? {}));
}

// The player picks a perk from the current offer (their class's).
export function takePerk(ctx, id) {
  const { state, prog } = ctx;
  const p = state.player;
  const offer = pendingOffer(state, prog);
  if (!offer?.perks.includes(id)) return false;
  p.perks = { ...(p.perks ?? {}), [id]: rankOf(p, id) + 1 };
  p.pendingPerks -= 1;
  const before = p.maxHp;
  p.maxHp = maxHpFor(p, prog, ctx.baseHealth);
  p.hp += p.maxHp - before; // Tough adds the new health too
  const perk = prog.perks.list[id];
  ctx.log(ctx.text.log.perkTaken, { perk: perk.name, description: perk.description });
  return true;
}

// Three new perks for gold (Eric 2026-12-31). Takes no turn. False if there's no offer or not enough gold.
export function rerollPerks(ctx) {
  const { state, prog } = ctx;
  const p = state.player;
  if (!pendingOffer(state, prog)) return false;
  const cost = rerollCost(prog, p);
  if ((p.gold ?? 0) < cost) return false;
  p.gold -= cost;
  p.rerolls = (p.rerolls ?? 0) + 1;
  ctx.log(ctx.text.log.perkReroll, { cost });
  return true;
}

// The offer to show now (oldest unspent level), or null. A level with nothing left to offer (every
// perk of the class and the General ones at their max) is skipped.
export function pendingOffer(state, prog) {
  const p = state.player;
  while (p.pendingPerks > 0) {
    const level = p.level - p.pendingPerks + 1;
    const perks = perkOffer(prog, state.run.seed, level, p, p.cls);
    if (perks.length) return { level, path: p.cls, perks, rerollCost: rerollCost(prog, p) };
    p.pendingPerks -= 1;
  }
  return null;
}
