// Promotion-trait abilities (promotions.json): Spellcasters (a weak bolt every turn, a big spell
// every few turns after a turn's warning), Necromancers (Death Bolt, Raise Dead), Shamans (Mend,
// War Chant). Choosing happens in monster-ai.js (chooseCast, supportActions); this file also
// resolves the events in game.js (resolveCast) and keeps the risen tied to their master (sweepRisen).

import { key, chebyshev } from './grid.js?v=0.20.38';
import { distanceTo, monsterAt } from './creatures.js?v=0.20.38';
import { canEnter, depthAt, isDangerous } from './movement.js?v=0.20.38';
import { makeMonster, risenDef } from './floor-monsters.js?v=0.20.38';
import { PLAYER } from './behaviour.js?v=0.20.38';
import { isUndead } from './undead-profile.js?v=0.20.38';
import { poisonPlayer, poisonMonster } from './poison.js?v=0.20.38';
import { puffGas } from './gas.js?v=0.20.38';
import { corrodePlayer, splashAcid } from './acid.js?v=0.20.38';

// What a caster does this turn, or null to fall back to its normal behaviour (melee, moving).
// stepAway(): tries to back off; returns true if it moved.
// The squares a big spell hits around (cx, cy): the square within big.radius, or big.shape 'plus'
// (a + : the middle and straight out) or 'x' (the middle and the diagonals). Eric 2026-12-22: the
// ordinary Bomber's bomb is a +, so one diagonal step clears it.
export function bigSquares(cx, cy, big) {
  const out = [];
  for (let dy = -big.radius; dy <= big.radius; dy++) {
    for (let dx = -big.radius; dx <= big.radius; dx++) {
      if (big.shape === 'plus' && dx && dy) continue;
      if (big.shape === 'x' && Math.abs(dx) !== Math.abs(dy)) continue;
      out.push([cx + dx, cy + dy]);
    }
  }
  return out;
}

export function chooseCast(state, m, def, vision, playerDist, stepAway) {
  const c = def.caster;
  if (!c) return null;
  const { player } = state;
  const r = def.raiseDead;
  const sees = (range) => vision.canSee(m.x, m.y, player.x, player.y, range);
  const range = c.bolt?.range ?? c.big.range; // a caster with no bolt (the Banshee) has only its big spell
  // A big spell is coming: it casts as soon as it sees you again. big.centre 'self' (the Banshee's
  // Wail): it goes off around the caster whether or not you're still near, so you can step out of it.
  // big.centre 'marked' (the Robber Bomber's Bomb): it lands where you stood when the fuse was lit
  // (m.bigAt, shown on the floor meanwhile), seen or not, so stepping away dodges it.
  if (m.channeling) {
    const self = c.big.centre === 'self';
    const marked = c.big.centre === 'marked' && m.bigAt;
    if (marked && m.fuseLeft > 0) { m.fuseLeft--; return { type: 'moved' }; } // big.fuse: more turns of warning (it waits)
    if (self || marked || sees(range)) {
      const at = self ? [m.x, m.y] : marked ? m.bigAt : [player.x, player.y];
      m.channeling = false; m.warnArea = null; m.bigAt = null; m.bigTimer = c.big.every;
      return { type: 'spell', at };
    }
    return null;
  }
  // Raise Dead: the nearest unburned body in reach.
  if (r && !(m.raiseTimer > 0)) {
    const body = (state.corpses ?? []).filter((b) => !b.burned && !b.raised && chebyshev(b.x, b.y, m.x, m.y) <= r.range && !monsterAt(state, b.x, b.y))
      .sort((a, b) => chebyshev(a.x, a.y, m.x, m.y) - chebyshev(b.x, b.y, m.x, m.y))[0];
    if (body) { m.raiseTimer = r.every; return { type: 'raise', corpse: body }; }
  }
  if (!sees(range) || playerDist > range) return null;
  if (c.keepAway && playerDist < c.keepAway[0] && playerDist > 1 && stepAway()) return { type: 'moved' };
  m.bigTimer ??= c.big?.every; // the first big spell comes a few turns into the fight
  if (c.big && !(m.bigTimer > 0)) {
    m.channeling = true;
    if (c.big.centre === 'self' || c.big.centre === 'marked') { // its squares are shown on the floor while it charges (render/fx-auras.js)
      const [ax, ay] = c.big.centre === 'self' ? [m.x, m.y] : [player.x, player.y];
      if (c.big.centre === 'marked') { m.bigAt = [ax, ay]; m.fuseLeft = c.big.fuse ?? 0; }
      m.warnArea = bigSquares(ax, ay, c.big);
    }
    return { type: 'channel' };
  }
  // A bolt (a firebomb, an acid flask, a spell) flies straight: it needs a clear line to you, like an
  // arrow (Eric 2026-12-23: cover behind a corner). Big spells are areas, and stay as they were.
  // bolt.every (the Imp): a bolt, then that many turns before the next (it moves meanwhile).
  const mid = ((m.size ?? 1) - 1) / 2;
  if (!c.bolt || m.boltTimer > 0 || !vision.clearLine(m.x + mid, m.y + mid, player.x, player.y)) return null;
  if (c.bolt.every) m.boltTimer = c.bolt.every;
  return { type: 'bolt' };
}

// Teleport (monsters.json / bossBase blink: the Fell Wizard; Eric 2026-12-19): when you get next to
// it, it vanishes and reappears at least blink.minDistance squares from you, in its lair if it's there,
// else within blink.range of where it stood; dry squares first. Then it can't again for blink.cooldown
// turns, one turn more for every time it has already done it, so it can't keep running for ever.
export function chooseBlink(state, m, def, playerDist, rng) {
  const b = def.blink;
  if (!b || playerDist > (b.when ?? 1) || m.blinkTimer > 0) return null;
  const { player } = state;
  const L = state.lair;
  const inLair = L && m.x >= L.x0 && m.x <= L.x1 && m.y >= L.y0 && m.y <= L.y1;
  const area = inLair ? L : { x0: m.x - b.range, x1: m.x + b.range, y0: m.y - b.range, y1: m.y + b.range };
  const spots = [];
  for (let y = area.y0; y <= area.y1; y++) {
    for (let x = area.x0; x <= area.x1; x++) {
      if (chebyshev(x, y, player.x, player.y) < b.minDistance || !canEnter(state, x, y, m) || monsterAt(state, x, y) || isDangerous(state, x, y)) continue;
      spots.push([x, y]);
    }
  }
  const dry = spots.filter(([x, y]) => depthAt(state, x, y) <= 0);
  const pool = dry.length ? dry : spots;
  if (!pool.length) return null;
  const to = rng.pick(pool);
  const from = [m.x, m.y];
  [m.x, m.y] = to;
  m.blinkTimer = b.cooldown + (m.blinkUses ?? 0);
  m.blinkUses = (m.blinkUses ?? 0) + 1;
  return { type: 'blink', from, to };
}

// Before a Shaman's turn: Mend (Eric 2027-01-01: mending takes its turn, monster-ai.js) and War Chant (free). Returns events.
export function supportActions(state, m, def, vision) {
  const s = def.shaman;
  if (!s || !m.aware) return [];
  const events = [];
  const allies = state.monsters.filter((o) => o.hp > 0 && (o === m || (o.side && o.side === m.side) || (!o.side && o.type === m.type))
    && distanceTo(m, o.x, o.y) <= s.range && (o === m || vision.canSee(m.x, m.y, o.x, o.y, s.range)));
  if (!(m.mendTimer > 0)) {
    // Never the undead: healing would hurt them.
    const hurt = allies.filter((o) => o.hp < o.maxHp && !isUndead(o.def ?? state.rules.defs.get(o.type))).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (hurt) { m.mendTimer = s.mendEvery; events.push({ type: 'mend', target: hurt, amount: Math.min(s.mend, hurt.maxHp - hurt.hp) }); }
  }
  if (!(m.chantTimer > 0)) {
    const near = allies.filter((o) => o !== m && distanceTo(m, o.x, o.y) <= s.chantRadius);
    if (near.length) { m.chantTimer = s.chantEvery; events.push({ type: 'chant', targets: [m, ...near], turns: s.chantTurns }); }
  }
  return events;
}

// Cooldowns, once per monster turn.
export function tickCasting(m) {
  for (const t of ['bigTimer', 'raiseTimer', 'mendTimer', 'chantTimer', 'blinkTimer', 'boltTimer']) if (m[t] > 0) m[t] -= 1;
}

export const CAST_EVENTS = new Set(['bolt', 'channel', 'spell', 'raise', 'mend', 'chant', 'blink']);

// ctx: game helpers (see game.js castCtx): state, data, text, log, show, sound, rng, damagePlayer,
// applyArmor, rollDamage, applyElement, hurtMonster, makeRisen, isVisible, line.
export function resolveCast(ctx, m, def, event) {
  const { state, text, log, show, sound } = ctx;
  const p = state.player;
  const seen = ctx.isVisible(m);
  const c = def.caster;
  if (event.type === 'bolt') {
    const b = c.bolt;
    show('fx:shot', { kind: b.element ?? 'death', from: [m.x, m.y], path: ctx.line(m.x, m.y, p.x, p.y).slice(1), end: [p.x, p.y], enemy: true });
    sound('shoot');
    const raw = ctx.rollDamage(b.damage);
    const taken = ctx.armorStops(b) ? ctx.applyArmor(raw) : raw; // magic goes through armor (combat.js armorStops)
    log(text.log[b.line] ?? text.log.casterBolt, { monster: def.name, spell: b.name, damage: taken }); // bolt.line: its own wording (a thrown flask)
    ctx.damagePlayer(taken, def.name, b.element);
    // bolt.applies (the Fell Wizard's Spark): the bolt's element lands on your square too, so lightning
    // runs through the water you stand in (and hurts everything else in it).
    if (b.applies && b.element && !state.dead) ctx.applyElement(b.element, p.x, p.y);
    // bolt.poison (the Plague Priest's Plague Bolt): poisons you as it hits.
    if (b.poison && !state.dead && poisonPlayer(state, b.poison) === 'new') log(text.log.spellPoisons);
    // bolt.corrode (the Alchemist's Acid Flask; acid.js): Corroded as it hits, and bolt.pools turns of
    // acid left on your square (water washes it off).
    if (b.corrode && !state.dead) {
      if (corrodePlayer(state, b.corrode) === 'new') log(text.log.breathCorrodes);
      if (b.pools) splashAcid(state, p.x, p.y, b.pools, b.corrode);
    }
  } else if (event.type === 'blink') {
    show('fx:teleport', { id: m.id }); // render: no slide across the room
    show('fx:cast', { id: 'blink', x: event.from[0], y: event.from[1] });
    show('fx:cast', { id: 'blink', x: m.x, y: m.y });
    sound('zap');
    if (seen || state.visible?.has(key(...event.from))) log(text.log.blink, { monster: def.name });
  } else if (event.type === 'channel') {
    // big.channelLine: its own warning (the Banshee's Wail: get away from her, not out of her sight).
    log(seen ? text.log[c.big.channelLine] ?? text.log.casterChannel : text.log[c.big.channelUnseenLine] ?? text.log.casterChannelUnseen, { monster: def.name, spell: c.big.name });
    show('fx:popup', { x: m.x, y: m.y, text: text.popups.channel, kind: 'status', id: m.id });
    show('fx:channel', { id: m.id, kind: c.big.fx ?? c.big.element ?? 'death' }); // the charging glow (render/fx-auras.js)
    sound('ambush');
  } else if (event.type === 'spell') {
    const big = c.big;
    const [cx, cy] = event.at;
    log(text.log[big.spellLine] ?? text.log.casterSpell, { monster: def.name, spell: big.name });
    sound('trap');
    const area = bigSquares(cx, cy, big);
    show('fx:area', big.shape ? { kind: big.fx ?? big.element ?? 'death', squares: area, from: [cx, cy] } : { kind: big.fx ?? big.element ?? 'death', at: [cx, cy], radius: big.radius });
    const hurt = new Set(); // a big creature is hit once, not once a square
    for (const [x, y] of area) {
      if (big.element) ctx.applyElement(big.element, x, y); // fire lights oil and webs, cold freezes water, lightning runs through it
      // big.gas (the Plague Cloud): a cloud of that density left over the area (gas.js).
      if (big.gas && ctx.data) puffGas(state, ctx.data, x, y, big.gas, 0);
      const dmg = ctx.rollDamage(big.damage);
      if (p.x === x && p.y === y) {
        ctx.damagePlayer(ctx.armorStops(big) ? ctx.applyArmor(dmg) : dmg, def.name, big.element);
        if (big.poison && !state.dead && poisonPlayer(state, big.poison) === 'new') log(text.log.spellPoisons);
        // big.weakens (the Banshee's Wail): Weakened for that many of your turns (combat.js weakenedBlow).
        if (big.weakens && !state.dead) {
          p.conditions.weakened = { turns: ctx.rollDamage(big.weakens.turns), mult: big.weakens.mult };
          log(text.log.weakened);
          show('fx:popup', { x: p.x, y: p.y, text: text.popups.weakened, kind: 'status', id: 'player' });
        }
      }
      const other = monsterAt(state, x, y);
      if (other && other !== m && !hurt.has(other)) {
        hurt.add(other); ctx.hurtMonster(other, dmg);
        if (big.poison && other.hp > 0) poisonMonster(other, other.def ?? state.rules.defs.get(other.type), big.poison);
      }
    }
  } else if (event.type === 'raise') {
    const risen = ctx.makeRisen(m, event.corpse);
    if (risen && (seen || ctx.isVisible(risen))) log(text.log.necroRaise, { monster: def.name, risen: risen.def.name });
    if (risen && ctx.isVisible(risen)) show('fx:cast', { id: 'raise', x: risen.x, y: risen.y, from: [m.x, m.y] });
  } else if (event.type === 'mend') {
    event.target.hp += event.amount;
    if (ctx.isVisible(event.target)) show('fx:cast', { id: 'mend', x: event.target.x, y: event.target.y, from: event.target === m ? null : [m.x, m.y] });
    if (seen) log(text.log.shamanMend, { monster: def.name, target: event.target === m ? text.log.itself : ctx.nameOf(event.target), amount: event.amount });
  } else if (event.type === 'chant') {
    for (const o of event.targets) o.status = { ...(o.status ?? {}), chant: event.turns };
    if (seen) log(text.log.shamanChant, { monster: def.name });
    if (seen) show('fx:cast', { id: 'chant', x: m.x, y: m.y });
    for (const o of event.targets) if (o !== m && ctx.isVisible(o)) show('fx:cast', { id: 'chanted', x: o.x, y: o.y });
    for (const o of event.targets) if (ctx.isVisible(o)) show('fx:popup', { x: o.x, y: o.y, text: text.popups.chant, kind: 'status', id: o.id });
  }
}

// Raise Dead: the body gets up as the same monster at reduced health, greyed and named "Risen …".
// It fights for its master, never flees, leaves no body and gives no XP.
export function makeRisen(data, necro, corpse) {
  const base = data.monsters.find((d) => d.id === corpse.type);
  if (!base) return null;
  const r = necro.def?.raiseDead ?? { hpMult: 0.5 };
  const d = risenDef(base, r.hpMult, data.text.risenName, data.config.undeadRising?.moveEvery);
  const m = makeMonster(d, `risen-${necro.id}-${corpse.x}-${corpse.y}`, corpse.x, corpse.y, data.config.monsterHabitats.default);
  necro.side ??= `risen:${necro.id}`; // master and risen are one side: they defend each other (behaviour.js)
  Object.assign(m, { carries: null, def: d, hp: d.hp, maxHp: d.hp, risenBy: necro.id, side: necro.side, foe: PLAYER, // the risen only ever hunt you
    leavesCorpse: false, aware: necro.aware, lastKnown: necro.lastKnown, risen: true });
  return m;
}

// The risen fall when their Necromancer dies. Bodies in fire burn (and can't be raised).
export function sweepRisen(state, env) {
  for (const b of state.corpses ?? []) if (env.get(key(b.x, b.y))?.burning) b.burned = true;
  const alive = new Set(state.monsters.filter((o) => o.hp > 0).map((o) => o.id));
  const fallen = [];
  for (const o of state.monsters) {
    if (o.hp > 0 && o.risenBy && !alive.has(o.risenBy)) { o.hp = 0; o.leavesCorpse = false; fallen.push(o); }
  }
  return fallen;
}

// War Chant: the extra damage a chanted monster deals.
export const chantBonus = (m, data) => (m.status?.chant > 0 ? data.promotions.traits.shaman.set.shaman.chantBonus : 0);
