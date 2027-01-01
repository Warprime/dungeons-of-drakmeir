// Player attacks with weapon-family traits (docs/balance.md §3):
//   sword: bleed (living targets) · spear: reach 2 · axe: cleave + ×2 vs wood/plant
//   dagger: sneak attack ×3 on unaware targets · blunt: tactical knockback + ×2 vs bone
// An off-hand weapon adds its family's trait, but damage and material bonus come from the main hand.
// Dual Wielding (perk) makes the off-hand weapon strike too: with its own damage, enchantment and
// ability, at a share of its damage (stats.offHandStrike); from rank 2 as a second attack you aim
// yourself (game.js). Every swing is a noise (weapons.json attackNoise).

import { getCell, key } from './grid.js?v=0.20.33';
import { rollDamage, applyArmor, throughIncorporeal, weakenedBlow, slayerBonus } from './combat.js?v=0.20.33';
import { canEnter } from './movement.js?v=0.20.33';
import { monsterAt, distanceTo, nearestTile, sizeOf } from './creatures.js?v=0.20.33';
import { sneakDamage, sneakHand } from './stealth.js?v=0.20.33';
import { breakLoot } from './camp-loot.js?v=0.20.33';
import { alert } from './traps.js?v=0.20.33';
import { isUndead } from './undead-profile.js?v=0.20.33';
import { poisonMonster } from './poison.js?v=0.20.33';
import { holdOn, clearHolds } from './holds.js?v=0.20.33';

const sign = (n) => Math.sign(n);
const AROUND = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

export function isLiving(def) {
  return def.material === 'flesh' && !isUndead(def); // the undead are dead flesh: no bleeding
}

function knockbackImmune(def) {
  return def.knockback === 'immune' || !!def.shield;
}

// mover: deep water is no harm to a creature that wades or swims it (it just stands there).
function isHarmful(state, config, x, y, mover = null) {
  const cell = getCell(state.grid, x, y);
  if (cell === null) return false;
  const kb = config.combat.knockback;
  const safeWater = cell === 'water-deep' && (state.env.get(key(x, y))?.frozen || mover?.wades || mover?.swims);
  if (kb.harmfulTerrain.includes(cell) && !safeWater) return true;
  const s = state.env.get(key(x, y));
  return !!s && kb.harmfulStates.some((name) => s[name]);
}

function creatureAt(state, x, y) {
  if (state.player.x === x && state.player.y === y) return 'you';
  return monsterAt(state, x, y);
}

// What a blunt hit would do to this monster from this direction.
// Returns { type: 'push', to: [x,y] } | { type: 'slam', obstacle } | null.
export function knockbackOutcome(state, data, monster, dx, dy, distance) {
  const def = monster.def ?? data.monsters.find((d) => d.id === monster.type);
  if (knockbackImmune(def) || sizeOf(monster) > 1) return null; // a 2×2 creature is too big to knock back
  const { config } = data;
  let x = monster.x;
  let y = monster.y;
  for (let step = 1; step <= distance; step++) {
    const nx = x + dx;
    const ny = y + dy;
    const blocker = creatureAt(state, nx, ny);
    const cell = getCell(state.grid, nx, ny);
    const harmful = isHarmful(state, config, nx, ny, monster);
    if (blocker || (!harmful && !canEnter(state, nx, ny, monster))) {
      if (step === 1) {
        const obstacle = blocker === 'you' ? null : blocker
          ? data.monsters.find((d) => d.id === blocker.type).name.toLowerCase()
          : state.terrain[cell]?.name.toLowerCase() ?? 'wall';
        return { type: 'slam', obstacle };
      }
      return null;
    }
    if (harmful) {
      const burning = state.env.get(key(nx, ny))?.burning;
      const terrain = burning ? data.text.log.intoFire : state.terrain[cell].name.toLowerCase();
      return { type: 'push', to: [nx, ny], terrain };
    }
    x = nx;
    y = ny;
  }
  return null; // only open, harmless floor behind: plain hit
}

// The abilities a swing carries: the main hand's carries every held weapon's; the off hand's its own.
function swingTraits(data, stats, hand) {
  return hand === 'off' ? new Set([data.weapons.families[stats.off.family]?.trait].filter(Boolean)) : stats.traits;
}

// ctx: { state, data, rng, log, text, killMonster }
// Perks that add to a melee hit (docs/perk-plan.md): Knife Fighter (a dagger, not on sneak hits),
// Berserker (below half health), and the Slayers (against a whole family).
function perkBonus(p, def, family, sneak, m) {
  return (family === 'dagger' && !sneak ? p.knifeDamage ?? 0 : 0) + (p.hp < p.maxHp / 2 ? p.berserkDamage ?? 0 : 0) + slayerBonus(p, m, def);
}
export { perkBonus };

// hand: which weapon swings ('main' or 'off'); share: the part of its damage it does (Dual Wielding).
function hitMonster(ctx, monster, raw, { primary, dx, dy, hand = 'main', share = 1 }) {
  const { state, data, log, text } = ctx;
  const def = monster.def ?? data.monsters.find((d) => d.id === monster.type);
  const stats = state.player.stats;
  const families = data.weapons.families;
  let amount = raw;
  const swung = hand; // the hand you attacked with (the log line), even when a dagger stabs for it

  const sneak = primary ? sneakDamage(state, data.weapons, monster, hand) : 0;
  if (sneak) {
    amount = sneak;
    hand = sneakHand(stats, data.weapons, hand); // an off-hand dagger makes the sneak stab
    log(text.log.sneak);
    ctx.sound?.('sneak');
  }
  const traits = swingTraits(data, stats, hand);
  if (share < 1) amount = Math.max(1, Math.floor(amount * share));
  const family = hand === 'off' ? stats.off.family : stats.mainFamily;
  const bonus = families[family]?.materialBonus?.[def.material];
  if (bonus) amount *= bonus;
  amount += perkBonus(state.player, def, family, !!sneak, monster);
  if (state.player.fireBrand) amount += Math.round((state.player.fireBrand + (state.player.elementalist ?? 0)) * (def.fireTaken ?? 1)); // Fire Brand: fire damage (none to the fire-proof), + Elementalist

  const weapon = hand === 'off' ? state.player.equip.leftHand : stats.main ? state.player.equip.rightHand : null; // a wand in hand isn't a weapon (an upgraded one doesn't hurt ghosts)
  const armor = Math.max(0, (def.armor ?? 0) - (state.player.meleePierce ?? 0)); // Piercing Blow
  let dealt = weakenedBlow(state.player, throughIncorporeal(def, applyArmor(amount, armor, data.config.combat, ctx.rng), (weapon?.upgrade ?? 0) > 0)); // a Ghost: half from ordinary weapons; Weakened: half again
  monster.struck = true; // only the first hit can be a sneak hit
  let outcome = null;
  if (primary && traits.has('knockback')) {
    outcome = knockbackOutcome(state, data, monster, dx, dy, stats.knockbackDistance);
    if (outcome?.type === 'slam') dealt += data.config.combat.knockback.slamBonus ?? 0;
  }

  monster.hp -= dealt;
  monster.aware = true;
  monster.lastKnown = [state.player.x, state.player.y];
  if (monster.hp <= 0) { ctx.killMonster(monster, text.log.playerKills); return; }

  log(swung === 'off' ? text.log.offhandHits : text.log.playerHits, { target: def.name, damage: dealt });
  if (state.player.fireBrand && ctx.env?.props(state, monster.x, monster.y).flammable) ctx.env.flame(state, monster.x, monster.y, { intensity: 1, turns: 2, byPlayer: true }); // Fire Brand lights its web or oil
  if (traits.has('bleed') && isLiving(def)) {
    const b = families.sword.bleed;
    monster.bleeding = { damagePerTurn: b.damagePerTurn + (state.player.bleedDamage ?? 0), turns: b.turns }; // Swordsman
    log(text.log.bleed, { monster: def.name });
  }
  // Poison Master: every melee hit poisons a living target (1 a turn for poisonHits turns).
  const hadPoison = !!monster.poison;
  if (state.player.poisonHits && poisonMonster(monster, def, { perTurn: 1, turns: state.player.poisonHits }) && !hadPoison) log(text.log.poisonHit, { monster: def.name });
  if (outcome?.type === 'push') {
    landPush(ctx, monster, def, outcome);
  } else if (outcome?.type === 'slam') {
    log(text.log.slam, { monster: def.name, obstacle: outcome.obstacle ?? 'wall', bonus: data.config.combat.knockback.slamBonus });
  }
  if (outcome && state.player.maceDaze && monster.hp > 0 && !monster.held) { // Maceman: knocked back, it loses its next turn
    monster.held = 1; monster.heldBy = 'dazed';
    log(text.log.dazed, { monster: def.name });
  }
}

// A creature knocked into a hazard square (knockbackOutcome 'push'): it lands there, and a web or net holds it.
function landPush(ctx, monster, def, outcome) {
  const { state, text, log } = ctx;
  monster.x = outcome.to[0];
  monster.y = outcome.to[1];
  const cell = getCell(state.grid, monster.x, monster.y);
  const hold = monster.ignoresWebs && cell === 'web' ? { turns: 0 } : holdOn(state, monster, state.terrain[cell].holdsTurns ?? 0);
  if (hold.clears) clearHolds(state, monster); // knocked into a web it can't be kept by (holds.js)
  monster.held = hold.turns;
  monster.heldBy = monster.held ? cell : null;
  log(text.log.knockback, { monster: def.name, terrain: outcome.terrain });
}

// Foci (foci.json) on a zap or shot that hit a creature still standing (magic.js zap and shoot). Snare Fetish: held 1 turn.
// Hex Doll: a living target bleeds like a sword's cut (Swordsman adds). Bone Talisman: it's knocked
// back a square away from you, into a hazard if there's one there, else onto open floor (a blunt hit
// only pushes into hazards; this one also makes room, so a caster can keep its distance).
export function focusHit(ctx, monster) {
  const { state, data, text, log } = ctx;
  const p = state.player;
  const gear = p.gear ?? {};
  if (monster.hp <= 0) return;
  const def = monster.def ?? data.monsters.find((d) => d.id === monster.type);
  if (gear.hexBleed > 0 && isLiving(def)) {
    const b = data.weapons.families.sword.bleed;
    monster.bleeding = { damagePerTurn: b.damagePerTurn + (p.bleedDamage ?? 0), turns: b.turns };
    log(text.log.bleed, { monster: def.name });
  }
  if (gear.snareHold > 0 && !(monster.held > 0)) { // Snare Fetish: held where it stands (bosses too, like a frost bolt)
    monster.held = gear.snareHold;
    monster.heldBy = 'snare';
    log(text.log.snared, { monster: def.name });
  }
  if (gear.talismanPush > 0 && !knockbackImmune(def) && sizeOf(monster) === 1 && !(monster.heldBy === 'snare' && gear.snareHold > 0)) {
    const dx = sign(monster.x - p.x);
    const dy = sign(monster.y - p.y);
    if (!dx && !dy) return;
    const outcome = knockbackOutcome(state, data, monster, dx, dy, 1);
    if (outcome?.type === 'push') landPush(ctx, monster, def, outcome);
    else if (!outcome && canEnter(state, monster.x + dx, monster.y + dy, monster) && !creatureAt(state, monster.x + dx, monster.y + dy)) {
      monster.x += dx;
      monster.y += dy;
      log(text.log.pushedBack, { monster: def.name });
    }
  }
}

// Player melee attack against the monster at (tx, ty). hand 'off': Dual Wielding's second attack.
// Returns true when the off hand is ready to strike on its own (Dual Wielding rank 2+).
export function playerAttack(ctx, target, hand = 'main') {
  const { state } = ctx;
  const stats = state.player.stats;
  if (hand === 'off') {
    swing(ctx, target, 'off', stats.offHandStrike);
    noise(ctx, stats.off.attackNoise);
    return false;
  }
  swing(ctx, target, 'main', 1);
  const off = stats.off && stats.offHandStrike > 0;
  // Rank 1: the off hand follows up on the same creature.
  if (off && !stats.offHandSeparate && target.hp > 0) swing(ctx, target, 'off', stats.offHandStrike);
  noise(ctx, Math.max(stats.attackNoise ?? 0, off && !stats.offHandSeparate ? stats.off.attackNoise : 0));
  return !!(off && stats.offHandSeparate);
}

// A swing is heard: creatures within that many squares wake and come to look (like a thrown rock).
function noise(ctx, radius) {
  if (radius > 0) alert(ctx.state, ctx.state.player.x, ctx.state.player.y, radius);
}

// Spearmaster: holding a spear, you strike the first enemy that steps next to you each turn, for free
// (monster-turns.js calls this when a monster ends its move beside you).
export function spearStrike(ctx, m) {
  const p = ctx.state.player;
  if (!p.spearmaster || p.stats.mainFamily !== 'spear' || p.spearTurn === ctx.state.run.turn || m.disguised || !m.aware) return;
  p.spearTurn = ctx.state.run.turn;
  ctx.log(ctx.text.log.spearMeets, { monster: ctx.monsterDef(m).name });
  swing(ctx, m, 'main', 1);
}

// One weapon's blow: the hit, then its cleave.
function swing(ctx, target, hand, share) {
  const { state, rng, data } = ctx;
  const { player } = state;
  const stats = player.stats;
  const [hx, hy] = nearestTile(target, player.x, player.y); // the square you strike (big creatures fill several)
  const dx = sign(hx - player.x);
  const dy = sign(hy - player.y);
  const raw = hand === 'off' ? rollDamage(rng, stats.off.damage, stats.off.upgrade) : rollDamage(rng, stats.damage, stats.upgrade);

  hitMonster(ctx, target, raw, { primary: true, dx, dy, hand, share });

  if (swingTraits(data, stats, hand).has('cleave') && distanceTo(target, player.x, player.y) === 1) {
    // The two tiles beside the target that are also next to the player.
    const sides = player.cleaveAll ? AROUND // Axeman rank 2: the cleave sweeps every square around you
      : dx !== 0 && dy !== 0 ? [[dx, 0], [0, dy]] : [[dx - dy, dy + dx], [dx + dy, dy - dx]].map(([a, b]) => [sign(a), sign(b)]);
    let extra = 0;
    const hit = new Set(); // each creature once, however many of its squares the cleave crosses
    for (const [sx, sy] of sides) {
      const m = monsterAt(state, player.x + sx, player.y + sy);
      if (m && m !== target && !hit.has(m)) {
        hit.add(m);
        hitMonster(ctx, m, raw + (player.cleaveDamage ?? 0), { primary: false, dx: sx, dy: sy, hand, share }); // Axeman: +cleaveDamage
        extra += 1;
      }
    }
    if (extra) ctx.log(ctx.text.log.cleave, { count: extra });
  }
}

// Can the player reach-attack (spear) the monster at distance 2 in a straight line?
export function canReach(state, target) {
  const { player } = state;
  const [tx, ty] = nearestTile(target, player.x, player.y);
  const ddx = tx - player.x;
  const ddy = ty - player.y;
  if (!player.stats.traits.has('reach')) return false;
  if (Math.max(Math.abs(ddx), Math.abs(ddy)) !== 2) return false;
  if (!(ddx === 0 || ddy === 0 || Math.abs(ddx) === Math.abs(ddy))) return false;
  const mx = player.x + sign(ddx);
  const my = player.y + sign(ddy);
  return canEnter(state, mx, my) && !creatureAt(state, mx, my);
}

// Chopping/smashing breakable terrain (barricades). Axes get their wood bonus.
export function hitTerrain(ctx, x, y) {
  const { state, data, rng, log, text } = ctx;
  const cell = getCell(state.grid, x, y);
  const t = state.terrain[cell];
  if (!t?.hp) return false;
  const stats = state.player.stats;
  const bonus = data.weapons.families[stats.mainFamily]?.materialBonus?.[t.material] ?? 1;
  const dmg = rollDamage(rng, stats.damage, stats.upgrade) * bonus;
  const k = key(x, y);
  // Smashing is loud (terrain smashNoise): every blow wakes and draws monsters around.
  if (t.smashNoise) {
    alert(state, x, y, t.smashNoise);
    if (!state.tileHp.has(k)) log(text.log.smashNoise);
  }
  const hp = (state.tileHp.get(k) ?? t.hp) - dmg;
  // Looks only (sprites.json fxCasts 'hit:<material>' / 'break:<material>', else 'hit' / 'break').
  const kind = hp <= 0 ? 'break' : 'hit';
  ctx.castFx?.({ id: `${kind}:${t.material}`, fallback: kind, x, y, from: [state.player.x, state.player.y] });
  if (hp <= 0) {
    state.tileHp.delete(k);
    state.grid.cells[y * state.grid.width + x] = t.brokenTo ?? 'floor';
    log(text.log[t.brokenLine] ?? text.log.barricadeBroken, { target: t.name.toLowerCase() });
    breakLoot(ctx, t, x, y); // a smashed crate or barrel may hold something (camp-loot.js)
    // A tomb's coffin: the body inside may get up next turn (undead.js riseBodies, as a woken niche body).
    if (t.riser && rng.chance(t.riser.chance)) {
      state.corpses ??= [];
      state.corpses.push({ x, y, type: rng.weighted(t.riser.types).id, wake: { radius: 0, chance: 1 }, wakeRolled: true, riseChecked: true, riseAt: state.run.turn + 1 });
      log(text.log.coffinStirs, { target: t.name.toLowerCase() });
    }
  } else {
    state.tileHp.set(k, hp);
    log(text.log.chop, { target: t.name.toLowerCase(), hp });
  }
  return true;
}
