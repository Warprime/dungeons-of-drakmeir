// Player attacks with weapon-family traits (docs/balance.md §3):
//   sword: bleed (living targets) · spear: reach 2 · axe: cleave + ×2 vs wood/plant
//   dagger: sneak attack ×3 on unaware targets · blunt: tactical knockback + ×2 vs bone
// An off-hand weapon adds its family's trait, but damage and material bonus come from the main hand.

import { getCell, key } from './grid.js?v=0.19.0';
import { rollDamage, applyArmor } from './combat.js?v=0.19.0';
import { canEnter } from './movement.js?v=0.19.0';
import { monsterAt, distanceTo } from './creatures.js?v=0.19.0';
import { sneakMultiplier } from './stealth.js?v=0.19.0';
import { breakLoot } from './camp-loot.js?v=0.19.0';
import { alert } from './traps.js?v=0.19.0';

const sign = (n) => Math.sign(n);

export function isLiving(def) {
  return def.material === 'flesh';
}

function knockbackImmune(def) {
  return def.knockback === 'immune' || !!def.shield;
}

function isHarmful(state, config, x, y) {
  const cell = getCell(state.grid, x, y);
  if (cell === null) return false;
  const kb = config.combat.knockback;
  if (kb.harmfulTerrain.includes(cell) && !(cell === 'water-deep' && state.env.get(key(x, y))?.frozen)) return true;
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
  if (knockbackImmune(def)) return null;
  const { config } = data;
  let x = monster.x;
  let y = monster.y;
  for (let step = 1; step <= distance; step++) {
    const nx = x + dx;
    const ny = y + dy;
    const blocker = creatureAt(state, nx, ny);
    const cell = getCell(state.grid, nx, ny);
    const harmful = isHarmful(state, config, nx, ny);
    if (blocker || (!harmful && !canEnter(state, nx, ny))) {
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

// ctx: { state, data, rng, log, text, killMonster }
function hitMonster(ctx, monster, raw, { primary, dx, dy }) {
  const { state, data, log, text } = ctx;
  const def = monster.def ?? data.monsters.find((d) => d.id === monster.type);
  const stats = state.player.stats;
  const families = data.weapons.families;
  let amount = raw;

  const sneak = primary ? sneakMultiplier(state, data.weapons, monster) : 0;
  if (sneak) {
    amount *= sneak;
    log(text.log.sneak);
    ctx.sound?.('sneak');
  }
  const bonus = families[stats.mainFamily]?.materialBonus?.[def.material];
  if (bonus) amount *= bonus;

  let dealt = applyArmor(amount, def.armor, data.config.combat, ctx.rng);
  let outcome = null;
  if (primary && stats.traits.has('knockback')) {
    outcome = knockbackOutcome(state, data, monster, dx, dy, stats.knockbackDistance);
    if (outcome?.type === 'slam') dealt += data.config.combat.knockback.slamBonus ?? 0;
  }

  monster.hp -= dealt;
  monster.aware = true;
  monster.lastKnown = [state.player.x, state.player.y];
  if (monster.hp <= 0) { ctx.killMonster(monster, text.log.playerKills); return; }

  log(text.log.playerHits, { target: def.name, damage: dealt });
  if (stats.traits.has('bleed') && isLiving(def)) {
    const b = families.sword.bleed;
    monster.bleeding = { damagePerTurn: b.damagePerTurn, turns: b.turns };
    log(text.log.bleed, { monster: def.name });
  }
  if (outcome?.type === 'push') {
    monster.x = outcome.to[0];
    monster.y = outcome.to[1];
    const cell = getCell(state.grid, monster.x, monster.y);
    monster.held = monster.ignoresWebs && cell === 'web' ? 0 : state.terrain[cell].holdsTurns ?? 0;
    monster.heldBy = monster.held ? cell : null;
    log(text.log.knockback, { monster: def.name, terrain: outcome.terrain });
  } else if (outcome?.type === 'slam') {
    log(text.log.slam, { monster: def.name, obstacle: outcome.obstacle ?? 'wall', bonus: data.config.combat.knockback.slamBonus });
  }
}

// Player melee attack against the monster at (tx, ty).
export function playerAttack(ctx, target) {
  const { state, rng } = ctx;
  const { player } = state;
  const stats = player.stats;
  const dx = sign(target.x - player.x);
  const dy = sign(target.y - player.y);
  const raw = rollDamage(rng, stats.damage, stats.upgrade);

  hitMonster(ctx, target, raw, { primary: true, dx, dy });

  if (stats.traits.has('cleave') && distanceTo(target, player.x, player.y) === 1) {
    // The two tiles beside the target that are also next to the player.
    const sides = dx !== 0 && dy !== 0 ? [[dx, 0], [0, dy]] : [[dx - dy, dy + dx], [dx + dy, dy - dx]].map(([a, b]) => [sign(a), sign(b)]);
    let extra = 0;
    for (const [sx, sy] of sides) {
      const m = monsterAt(state, player.x + sx, player.y + sy);
      if (m) { hitMonster(ctx, m, raw, { primary: false, dx: sx, dy: sy }); extra += 1; }
    }
    if (extra) ctx.log(ctx.text.log.cleave, { count: extra });
  }
}

// Can the player reach-attack (spear) the monster at distance 2 in a straight line?
export function canReach(state, target) {
  const { player } = state;
  const ddx = target.x - player.x;
  const ddy = target.y - player.y;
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
  if (hp <= 0) {
    state.tileHp.delete(k);
    state.grid.cells[y * state.grid.width + x] = t.brokenTo ?? 'floor';
    log(text.log[t.brokenLine] ?? text.log.barricadeBroken, { target: t.name.toLowerCase() });
    breakLoot(ctx, t, x, y); // a smashed crate or barrel may hold something (camp-loot.js)
  } else {
    state.tileHp.set(k, hp);
    log(text.log.chop, { target: t.name.toLowerCase(), hp });
  }
  return true;
}
