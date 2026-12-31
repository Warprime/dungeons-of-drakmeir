// The Ranger's shooting perks (Eric 2026-12-31; docs/class-plan.md, data/progression.json).
// Long Shot is in progression.js applyPerks (it lengthens stats.ranged.range). The rest are read here,
// from the player fields applyPerks fills in: pointBlank / pointBlankRange, fletcherEvery / fletcherCap,
// hitAndRun, ambush, steadyAim, pinShot.

import { offGuard } from './stealth.js?v=0.20.27';

// What a shot adds, and whether a sling's point-blank weakness still applies. dist: squares to the
// monster. Returns { bonus, weak, ambush } (ambush: the sneak damage that replaces the roll, or 0).
export function shotPerks(state, data, m, dist, ranged, weapon) {
  const p = state.player;
  // Point Blank: +1 / +2 close up (out to 3 at rank 3); any rank lets a sling hit full next to you.
  const close = (p.pointBlank ?? 0) > 0 && dist <= (p.pointBlankRange || 2);
  const weak = ranged.pointBlankDamage !== undefined && dist <= 1 && !close;
  let bonus = close ? p.pointBlank : 0;
  // Steady Aim: you didn't move last turn (a free step this turn counts as moving).
  if ((p.steadyAim ?? 0) > 0 && (p.movedTurn ?? -99) < state.run.turn - 1) bonus += p.steadyAim;
  // Ambush: the first hit on a monster that's off guard, like a sneak hit: the weapon's max damage, x rank.
  const ambush = (p.ambush ?? 0) > 0 && !m.struck && offGuard(state, m, data.weapons.sneakAttack)
    ? (ranged.damage[1] + (weapon?.upgrade ?? 0)) * p.ambush : 0;
  return { bonus, weak, ambush };
}

// Pinning Shot can't hold a boss or a unique, nor a monster already pinned or still shaking one off
// (Eric 2026-12-31: always hitting, it would let a bow keep anything away for good).
const PIN_SHAKE_OFF = 3; // turns after a pin before the same monster can be pinned again
const unpinnable = (m) => !!m.boss || ['boss', 'unique'].includes(m.promo?.tier);

// After a hit: Pinning Shot holds a survivor in place; Hit and Run readies a free step after a kill.
export function afterShotHit(state, m) {
  const p = state.player;
  m.struck = true; // only the first hit can be a sneak hit (melee or Ambush)
  if (m.hp > 0 && (p.pinShot ?? 0) > 0 && !unpinnable(m) && !(m.pinned > 0) && !(m.pinFree > 0)) m.pinned = p.pinShot;
  if (m.hp <= 0 && p.hitAndRun) p.hitRunReady = true;
}

// Once per monster turn (monster-ai.js): a pinned monster can't step (it can still attack); when the pin
// ends it has PIN_SHAKE_OFF turns before it can be pinned again.
export function pinTurn(m) {
  if (m.pinned > 0) {
    m.pinned -= 1;
    m.legsResting = true;
    if (m.pinned === 0) m.pinFree = PIN_SHAKE_OFF;
  } else if (m.pinFree > 0) m.pinFree -= 1;
}

// Once per player turn: Fletcher makes an arrow or bolt for the bow or crossbow in hand, up to its cap.
export function fletcherTurn(state) {
  const p = state.player;
  const r = p.stats?.ranged;
  if (!p.fletcherEvery || !r || r.ammo === 'unlimited') return;
  if ((p.quiver[r.ammo] ?? 0) >= p.fletcherCap) { p.fletchTick = 0; return; }
  p.fletchTick = (p.fletchTick ?? 0) + 1;
  if (p.fletchTick >= p.fletcherEvery) { p.quiver[r.ammo] = (p.quiver[r.ammo] ?? 0) + 1; p.fletchTick = 0; }
}
