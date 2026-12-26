// Breath (monsters.json / bossBase breath: the Draken Warlord's fire, the Drakes' fire, frost, venom
// and acid; Eric 2026-12-21).
// Every few turns, when you're within reach and in its sight, it draws a deep breath: a turn's warning,
// with the cone it will breathe over shown on the floor (render/fx-auras.js). The cone is fixed then,
// aimed at where you stood, so you can step out of it. Next turn it breathes: everything in the cone
// is hurt (you, and its own side too) and the breath's element lands on every square (fire lights
// oil, webs, banners...).
//   breath: { name, element, damage: [min, max], length (squares, counted from its nearest square),
//             every (turns from one breath to the next), angle (the cone's full width in degrees, 90),
//             poison: { perTurn, turns } (what it does to anything living it hits; poison.js),
//             corrode: { perTurn, turns } (acid on anything it hits; acid.js),
//             gas: density (a cloud left over the cone; gas.js), pools: turns (acid left on dry squares) }
// No Math.cos or atan2 here: the cone is worked out with whole-number sums so replays agree everywhere.

import { getCell } from './grid.js?v=0.20.20';
import { sizeOf, occupies, distanceTo, monsterAt } from './creatures.js?v=0.20.20';
import { poisonPlayer, poisonMonster } from './poison.js?v=0.20.20';
import { puffGas } from './gas.js?v=0.20.20';
import { corrodePlayer, corrodeMonster, splashAcid } from './acid.js?v=0.20.20';

// The squares a breath covers: within length of the breather (from its nearest square), inside the
// cone round the line from its middle to (tx, ty), not rock, and with a clear line from its middle.
export function breathCone(state, m, b, tx, ty, vision) {
  const s = sizeOf(m);
  // Doubled coordinates: a 2×2 creature's middle falls between squares.
  const cx2 = 2 * m.x + (s - 1), cy2 = 2 * m.y + (s - 1);
  const ax = 2 * tx - cx2, ay = 2 * ty - cy2;
  const aim2 = ax * ax + ay * ay;
  if (!aim2) return [];
  // cos² of half the cone's width, as a fraction: 90° (the default) is cos²45° = 1/2.
  const [num, den] = HALF_COS2[b.angle ?? 90] ?? HALF_COS2[90];
  const squares = [];
  const reach = b.length + s;
  for (let y = m.y - reach; y <= m.y + reach; y++) {
    for (let x = m.x - reach; x <= m.x + reach; x++) {
      if (occupies(m, x, y)) continue;
      const d = distanceTo(m, x, y);
      if (d < 1 || d > b.length) continue;
      const cell = getCell(state.grid, x, y);
      if (cell === null || state.terrain[cell]?.blocksSight) continue; // over water, not through rock
      const vx = 2 * x - cx2, vy = 2 * y - cy2;
      const dot = vx * ax + vy * ay;
      if (dot <= 0 || dot * dot * den < num * (vx * vx + vy * vy) * aim2) continue;
      if (!vision.clearLine(cx2 / 2, cy2 / 2, x, y)) continue;
      squares.push([x, y]);
    }
  }
  return squares;
}

// [num, den]: cos²(angle / 2) for the widths the data may use.
const HALF_COS2 = { 60: [3, 4], 90: [1, 2], 120: [1, 4] };

// On the breather's turn, before anything else it does. Returns true if the breath took its turn.
export function breathTurn(state, m, def, vision, events) {
  const b = def.breath;
  if (!b) return false;
  if (m.breathTimer > 0) m.breathTimer -= 1;
  // The breath it drew last turn: out it comes, over the cone it showed you.
  if (m.breathCone) {
    events.push({ type: 'breath', monster: m, squares: m.breathCone });
    m.breathCone = null;
    m.breathTimer = b.every - 1;
    return true;
  }
  if (m.breathTimer > 0 || !m.aware || m.broken) return false;
  const { player } = state;
  if (distanceTo(m, player.x, player.y) > b.length) return false;
  const s = sizeOf(m);
  if (!vision.clearLine(m.x + (s - 1) / 2, m.y + (s - 1) / 2, player.x, player.y)) return false;
  const squares = breathCone(state, m, b, player.x, player.y, vision);
  if (!squares.some(([x, y]) => x === player.x && y === player.y)) return false;
  m.breathCone = squares;
  m.breathKind = b.element ?? 'fire'; // its colour on the floor (render/fx-auras.js)
  events.push({ type: 'breathDraw', monster: m });
  return true;
}

export const BREATH_EVENTS = new Set(['breathDraw', 'breath']);

// ctx: game.js castCtx (monster-casting.js resolveCast has the list).
export function resolveBreath(ctx, m, def, event) {
  const { state, text, log, show, sound } = ctx;
  const b = def.breath;
  const seen = ctx.isVisible(m);
  if (event.type === 'breathDraw') {
    log(seen ? text.log.breathDraw : text.log.breathDrawUnseen, { monster: def.name, breath: b.name });
    if (seen) show('fx:popup', { x: m.x, y: m.y, text: text.popups.channel, kind: 'status', id: m.id });
    show('fx:channel', { id: m.id, kind: b.element ?? 'fire' });
    sound('ambush');
    return;
  }
  const p = state.player;
  log(text.log.breath, { monster: def.name, breath: b.name });
  sound('trap');
  show('fx:area', { kind: `${b.element ?? 'fire'}-breath`, squares: event.squares, from: [m.x, m.y] });
  const hurt = new Set(); // a big creature is hit once, not once a square
  let youHit = false;
  for (const [x, y] of event.squares) {
    if (b.element) ctx.applyElement(b.element, x, y);
    if (b.gas) puffGas(state, ctx.data, x, y, b.gas, 0);
    if (b.pools) splashAcid(state, x, y, b.pools, b.corrode);
    const dmg = ctx.rollDamage(b.damage);
    if (p.x === x && p.y === y && !state.dead) {
      youHit = true;
      ctx.damagePlayer(ctx.armorStops(b) ? ctx.applyArmor(dmg) : dmg, def.name, b.element);
    }
    const other = monsterAt(state, x, y);
    if (other && other !== m && !hurt.has(other)) {
      hurt.add(other);
      if (b.poison) poisonMonster(other, other.def ?? state.rules.defs.get(other.type), b.poison);
      if (b.corrode) corrodeMonster(other, b.corrode);
      ctx.hurtMonster(other, dmg);
    }
  }
  if (youHit && !state.dead) {
    if (b.poison && poisonPlayer(state, b.poison) !== 'immune') log(text.log.breathPoisons);
    if (b.corrode) { corrodePlayer(state, b.corrode); log(text.log.breathCorrodes); }
  }
}
