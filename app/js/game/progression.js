// Experience, levels and perks (data/progression.json).
// XP comes from kills you cause and from first-time things (new floor, chest, disarmed trap, ...).
// Each level: more max HP, a full heal, and one perk picked from a seeded offer of three,
// so on a daily everyone sees the same choices at the same level.

import { createRng, hashString } from '../core/rng.js?v=0.19.92';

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
  const dmg = total('damage');
  s.damage = s.damage.map((d) => d + dmg);
  if (s.off) s.off.damage = s.off.damage.map((d) => d + dmg);
  s.sneakBonus = total('sneakDamage'); // Sneak Attack perk: added to every sneak hit
  s.offHandStrike = total('offHandStrike'); // Dual Wielding: the off-hand hit's share of its damage (0: no off-hand hit)
  s.offHandSeparate = total('offHandSeparate') > 0; // ... aimed as a second attack of its own
  const quiet = total('noise'); // Silent (negative): your swings are quieter too
  s.attackNoise = Math.max(0, s.attackNoise + quiet);
  if (s.off) s.off.attackNoise = Math.max(0, s.off.attackNoise + quiet);
  s.armor = Math.max(0, s.armor + total('armor'));
  s.noise += total('noise');
  player.packBonus = total('pack');
  player.perkDarkVision = total('darkVision');
  player.potionBonus = total('potionBonus');
  player.fireTaken = Math.max(0, 1 + total('fireTaken'));
  player.lightningTaken = Math.max(0, 1 + total('lightningTaken'));
  player.coldTaken = Math.max(0, 1 + total('coldTaken'));
  player.healOnKill = total('healOnKill');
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

// The three perks offered at `level` (same for everyone on the same seed).
export function perkOffer(prog, seed, level, player) {
  const rng = createRng(hashString(`${seed}:perks:${level}`));
  const pool = Object.keys(prog.perks.list).filter((id) => rankOf(player, id) < prog.perks.list[id].maxRank);
  const out = [];
  while (out.length < prog.perks.offered && pool.length) out.push(pool.splice(Math.floor(rng.next() * pool.length), 1)[0]);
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

// The player picks a perk from the current offer.
export function takePerk(ctx, id) {
  const { state, prog } = ctx;
  const p = state.player;
  if (!p.pendingPerks) return false;
  const level = p.level - p.pendingPerks + 1; // oldest unspent level first
  if (!perkOffer(prog, state.run.seed, level, p).includes(id)) return false;
  p.perks = { ...(p.perks ?? {}), [id]: rankOf(p, id) + 1 };
  p.pendingPerks -= 1;
  const before = p.maxHp;
  p.maxHp = maxHpFor(p, prog, ctx.baseHealth);
  p.hp += p.maxHp - before; // Tough adds the new health too
  const perk = prog.perks.list[id];
  ctx.log(ctx.text.log.perkTaken, { perk: perk.name, description: perk.description });
  return true;
}

// The offer to show now (oldest unspent level), or null.
export function pendingOffer(state, prog) {
  const p = state.player;
  if (!p.pendingPerks) return null;
  const level = p.level - p.pendingPerks + 1;
  return { level, perks: perkOffer(prog, state.run.seed, level, p) };
}
