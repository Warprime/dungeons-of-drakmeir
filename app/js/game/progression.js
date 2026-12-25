// Experience, levels and perks (data/progression.json).
// XP comes from kills you cause and from first-time things (new floor, chest, disarmed trap, ...).
// Each level: more max HP, a full heal, then a path (Warrior, Rogue, Magic; Eric 2026-12-23) and one
// perk picked from that path's seeded offer of three (at most one General perk mixed in), so on a daily
// everyone who picks the same path at the same level sees the same choices.

import { createRng, hashString } from '../core/rng.js?v=0.19.99';
import { getCell, key } from './grid.js?v=0.19.99';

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
function perkTotal(player, prog, field) {
  let total = 0;
  for (const [id, rank] of Object.entries(player.perks ?? {})) {
    const v = prog.perks.list[id]?.[field] ?? 0;
    total += Array.isArray(v) ? v[Math.min(rank, v.length) - 1] ?? 0 : v * rank;
  }
  return total;
}

export function maxHpFor(player, prog, baseHealth) {
  return baseHealth + prog.levels.hpPerLevel * ((player.level ?? 1) - 1) + perkTotal(player, prog, 'maxHp') + (player.gearMaxHp ?? 0);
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
    'secondWind', 'fearsome', 'poisonHits', 'shadow', 'trapExpert', 'escapeArtist', 'wandDamage', 'maxCharges', 'wandRechargeTurns',
    'staffRechargeFaster', 'poisonResist', 'scrollKeep', 'perkGlow', 'stairsHeal', 'maceDaze', 'fireBrand', 'brandGlow', 'shadowWalker', 'waterWalker', 'darkBelow', 'spearmaster', 'arcane', 'treasureHunter', 'elementalist']) player[k] = total(k);
  player.dodge = (prog.perks.list.dodge?.dodgeNotIn ?? []).includes(player.equip?.body?.id) ? 0 : total('dodge'); // Dodge: not in heavy armor
  // Slayers: +damage against whole families (undead, beastkin, ...): family -> bonus.
  player.slayers = {};
  for (const [id, rank] of Object.entries(player.perks ?? {})) {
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

// The perks offered at `level` on `path` (same for everyone on the same seed): drawn from the path's
// perks and the General ones together, at most generalMax General (more only if the path has run out).
export function perkOffer(prog, seed, level, player, path) {
  const rng = createRng(hashString(`${seed}:perks:${level}:${path}`));
  const list = prog.perks.list;
  const open = Object.keys(list).filter((id) => rankOf(player, id) < list[id].maxRank);
  const own = (id) => (list[id].paths ?? []).includes(path);
  const pool = open.filter((id) => own(id) || (list[id].paths ?? []).includes('general'));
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

// The player picks a path on the level-up card (Warrior, Rogue, Magic). It holds until a perk is taken.
export function choosePath(state, prog, path) {
  const p = state.player;
  if (!p.pendingPerks || p.pendingPath || !openPaths(state, prog).includes(path)) return false;
  p.pendingPath = path;
  return true;
}

// The paths with something left to offer at the oldest unspent level.
function openPaths(state, prog) {
  const p = state.player;
  const level = p.level - p.pendingPerks + 1;
  return prog.perks.paths.filter((path) => perkOffer(prog, state.run.seed, level, p, path).length);
}

// The player picks a perk from the current offer (after picking a path).
export function takePerk(ctx, id) {
  const { state, prog } = ctx;
  const p = state.player;
  if (!p.pendingPerks || !p.pendingPath) return false;
  const level = p.level - p.pendingPerks + 1; // oldest unspent level first
  if (!perkOffer(prog, state.run.seed, level, p, p.pendingPath).includes(id)) return false;
  p.perks = { ...(p.perks ?? {}), [id]: rankOf(p, id) + 1 };
  p.pendingPerks -= 1;
  p.pendingPath = null;
  const before = p.maxHp;
  p.maxHp = maxHpFor(p, prog, ctx.baseHealth);
  p.hp += p.maxHp - before; // Tough adds the new health too
  const perk = prog.perks.list[id];
  ctx.log(ctx.text.log.perkTaken, { perk: perk.name, description: perk.description });
  return true;
}

// The offer to show now (oldest unspent level), or null: before a path is picked, the paths to choose
// from (perks empty); after, that path's perks.
export function pendingOffer(state, prog) {
  const p = state.player;
  if (!p.pendingPerks) return null;
  const level = p.level - p.pendingPerks + 1;
  if (!p.pendingPath) return { level, path: null, paths: openPaths(state, prog), perks: [] };
  return { level, path: p.pendingPath, paths: null, perks: perkOffer(prog, state.run.seed, level, p, p.pendingPath) };
}
