// Dev tool (never shipped): bots that play a whole run, floor 1 to the boss, sending the game's own
// commands. Three players (Eric 2026-12-23; the medium one is the 70-80% target, numbers Claude's):
//   poor    walks in and trades blows; drinks Healing below 35%, an Antidote when poisoned; picks up
//           everything, wears only what goes on by itself (plain gear), never reads, zaps or shoots.
//   medium  knows every trick below but remembers each one on a floor only half the time.
//   pro     never forgets.
// Packs (Eric 2026-12-23): it weighs what a fight with a monster's whole group would cost (health lost,
// killing the weakest first); groups costing more than 60% of its health now are left alone (and the
// items beside them), it walks round them, and it hunts the cheap fights first to level up. When only
// big packs are left, it takes the stairs. A big pack that has seen it (none next to it yet): it runs
// out of their sight, far enough that they give up and go home (Eric's seed 7; chase leash 12).
// Picking fights: on the boss floor it fights only what comes and goes for the boss; elsewhere, hurt
// (below 60%) with no Healing left, it stops hunting and takes the stairs (a new floor heals half of
// what's missing).
// Tricks: heal before a blow could kill; Regeneration early in a fight; wear the best weapon and armour,
// and unknown rings, amulets and magic gear (Eric: curses can be removed, so it's worth the risk); read
// Upgrade (on the weapon) and Identify; shoot a bow or sling at what's coming; zap wands and throw Flame
// at dangerous foes or groups; toss a rock at items and chests first (Mimics flinch); walk round webs,
// fire, gas, acid, slime trails, foul water and known traps, and step out of them to fight; search
// before opening a chest and now and then while exploring; fight a crowd from a corridor; kill
// shooters and casters first. Eric's own tricks: a rock at one monster of a group pulls it out alone
// (only the one it hits notices you); a rock landing between two monsters that hate each other draws
// both to it to fight; foes lured across oil or webs, then set alight. Back off and come back (Eric
// 2026-12-23, from his Kessik run): in a boss fight, below a third of its health with no Healing and
// the boss not next to it (or rooted, the Obelisk), it gets out of the boss's sight, works the rest of the floor (loot, the
// weaker monsters; bosses don't heal), and goes back at 60% health or when nothing is left to find.
// Scout (Eric 2026-12-24, seeds 3 and 26): on the boss floor it keeps out of the lair until the rest
// of the floor is done (loot, chests, the cheap fights outside), then drinks up to 70% and goes in.
// Seed 7 (Eric 2026-12-24): with a torch lit, any gas is a hazard (it ignites); cover: slingers and
// archers with a line on it and nothing next to it, it steps out of their line and lets the melee
// come round the corner; below half health with a foe awake within 7, it doesn't stop to loot. No stealth (Eric: a play style, not skill). The bot knows the floor's
// map, so it never explores blind; that makes it quicker than a person, not stronger in a fight.

import { loadModule } from './load.mjs';
import { spendPerks } from './perk-pick.mjs';


export const PLAYERS = { poor: 0, medium: 0.5, pro: 1 };
const TRICKS = ['packs', 'pickfights', 'pull', 'infight', 'firetrap', 'heal', 'regen', 'gear', 'jewelry', 'scrolls', 'shoot', 'zap', 'flame', 'rocks', 'hazards', 'search', 'corridor', 'priority', 'regroup', 'scout', 'cover', 'flee', 'chokeback'];
const DIRS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const GOOD_JEWELRY = ['ring-protection', 'ring-regeneration', 'amulet-life', 'amulet-warding'];
const avg = (d) => (d ? (d[0] + d[1]) / 2 : 0);
const cheb = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

export async function botTools(data) {
  const { createGame } = await loadModule(data, 'game/game.js');
  const { EventBus } = await loadModule(data, 'core/event-bus.js');
  const { canEnter } = await loadModule(data, 'game/movement.js');
  const { monsterAt, distanceTo, tilesOf } = await loadModule(data, 'game/creatures.js');
  const { pendingOffer, perkOffer } = await loadModule(data, 'game/progression.js');
  const { createRng, hashString } = await loadModule(data, 'core/rng.js');
  const { gasAt, gasLevel } = await loadModule(data, 'game/gas.js');
  const { slotsFor } = await loadModule(data, 'game/equipment.js');
  const vision = await loadModule(data, 'game/vision.js');
  const { stanceToward, isHostile } = await loadModule(data, 'game/behaviour.js');
  return { tilesOf, stanceToward, isHostile, createGame, EventBus, canEnter, monsterAt, distanceTo, pendingOffer, perkOffer, createRng, hashString, gasAt, gasLevel, slotsFor, vision };
}

// One run. Returns { seed, won, died (floor), by, boss, level, turns }.
// cls: the class to play (0.20.27+; default the first, the Warrior).
export function playRun(game, data, T, player, preset, seed, cls = undefined) {
  const skill = PLAYERS[player];
  game.start({ preset, mode: 'free', seed, cls });
  const s = game.getState();
  const p = s.player;
  const cat = game.catalog;
  const send = (cmd) => T.EventBus.emit('command', cmd);
  const rng = T.createRng(T.hashString(`bot:${player}:${seed}`));
  const stats = { infightRocks: 0, infightFought: 0, pulls: 0, pulledAlone: 0, ignites: 0, foesBurned: 0, regroups: 0, regroupBack: 0, scouted: 0, cover: 0, chokeBack: 0, fled: 0 };
  let arrival = null; // reaching the boss floor
  let tries = {}; // this floor: how often each thing was tried
  const bump = (k, n) => (tries[k] = (tries[k] ?? 0) + 1) > n;
  const refused = new Set(); // equips and reads the game refused (pack full, wrong slot)
  let knows = {}; // this floor: which tricks it remembers
  const off = (process.env.BOT_OFF ?? '').split(','), on = (process.env.BOT_ON ?? '').split(',');
  const rollFloor = () => { knows = Object.fromEntries(TRICKS.map((t) => [t, !off.includes(t) && (on.includes(t) || skill >= 1 || (skill > 0 && rng.chance(skill)))])); };
  const W = () => s.grid.width;
  const cell = (x, y) => s.grid.cells[y * W() + x];
  const terr = (x, y) => s.terrain[cell(x, y)];
  const def = (m) => data.monsters.find((d) => d.id === m.type) ?? {};
  const visible = (x, y) => !!s.visible?.has?.(`${x},${y}`);

  // Squares to keep off (hazards trick): webs, fire, toxic gas, acid, slime trails, foul water, known traps, oil near fire.
  const bad = (x, y) => {
    const c = cell(x, y);
    if (c === 'web' || c === 'net' || /^water-foul/.test(c) || c === 'water-chest' || c === 'sinkhole') return true;
    const k = `${x},${y}`;
    if (s.env.get(k)?.burning || ['toxic', 'thick'].includes(T.gasLevel(data, T.gasAt(s, x, y)))) return true; // thick gas: a torch sets it off
    if (s.acid?.has(k) || s.trails?.has(k)) return true;
    if (s.traps?.some((t) => t.known && t.x === x && t.y === y)) return true;
    if (p.light?.element === 'fire' && (T.gasAt(s, x, y) > 0 || c === 'gas-vent')) return true; // a torch sets any gas off
    if (c === 'oil' && DIRS.some(([dx, dy]) => s.env.get(`${x + dx},${y + dy}`)?.burning)) return true;
    return false;
  };
  const avoiding = () => knows.hazards;

  // First step toward (gx, gy) (or next to it when adj). through: may step into monsters and chests;
  // smash: through breakable terrain (barricades); safe: keeps off hazards.
  function stepTo(gx, gy, adj, opt = {}) {
    const { x, y } = p; const w = W();
    const prev = new Map([[y * w + x, -1]]); const q = [[x, y]];
    for (let h = 0; h < q.length && h < 6000; h++) {
      const [cx, cy] = q[h];
      if (adj ? cheb(cx, cy, gx, gy) === 1 || (adj === 'mon' && T.distanceTo(opt.mon, cx, cy) === 1) : cx === gx && cy === gy) {
        let k = cy * w + cx; while (prev.get(k) !== y * w + x && prev.get(k) !== -1) k = prev.get(k);
        return prev.get(k) === -1 ? [0, 0] : [k % w - x, Math.floor(k / w) - y];
      }
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx, ny = cy + dy, k = ny * w + nx;
        if (prev.has(k) || opt.avoid?.has(k)) continue;
        // A shut door (Keep, Mines, Sewers, Tombs since 2026-12-30): walking into it opens it, as a player does.
        if (!T.canEnter(s, nx, ny) && !(opt.smash && terr(nx, ny)?.hp) && !terr(nx, ny)?.opensTo) continue;
        if (!opt.through && (T.monsterAt(s, nx, ny) || s.chests?.some((c) => c.x === nx && c.y === ny))) continue;
        if (opt.safe && bad(nx, ny) && !(nx === gx && ny === gy)) continue;
        prev.set(k, cy * w + cx); q.push([nx, ny]);
      }
    }
    return null;
  }
  const route = (gx, gy, adj, opt = {}) => (avoiding() && stepTo(gx, gy, adj, { ...opt, safe: true })) || stepTo(gx, gy, adj, opt);

  // Gear (gear and jewelry tricks): wear the best thing in the pack.
  const wScore = (i) => (i ? avg(cat.get(i.id).def.damage) + (i.upgrade ?? 0) - (i.curse ? 3 : 0) : 0);
  const aScore = (i) => (i ? (cat.get(i.id).def.armor ?? 0) + (i.upgrade ?? 0) : 0);
  function gearCommand() {
    // A torch set down for the shield (game: drawMeleeWeapon) and picked up again: back in hand.
    if (!p.light) { const torch = p.pack.find((i) => cat.get(i.id)?.kind === 'light'); if (torch && !refused.has(torch.uid)) return { t: 'equip', uid: torch.uid, slot: 'light' }; }
    for (const i of p.pack) {
      const e = cat.get(i.id); if (!e || refused.has(i.uid)) continue;
      if (knows.gear && e.kind === 'weapon' && e.hands !== 2 && wScore(i) > wScore(p.equip.rightHand?.id && cat.get(p.equip.rightHand.id).kind === 'weapon' ? p.equip.rightHand : null) + 0.01
        && !(cat.get(p.equip.rightHand?.id)?.kind === 'ranged')) return { t: 'equip', uid: i.uid, slot: 'rightHand' };
      if (knows.gear && e.kind === 'armor' && aScore(i) > aScore(p.equip[e.slot])) return { t: 'equip', uid: i.uid, slot: e.slot };
      if (knows.gear && e.kind === 'shield' && !p.equip.leftHand && cat.get(p.equip.rightHand?.id)?.hands !== 2) return { t: 'equip', uid: i.uid, slot: 'leftHand' };
      if (knows.jewelry && e.kind === 'ring') {
        const slot = !p.equip.ring1 ? 'ring1' : !p.equip.ring2 ? 'ring2' : null;
        if (slot) return { t: 'equip', uid: i.uid, slot };
      }
      if (knows.jewelry && e.kind === 'amulet' && (!p.equip.amulet || GOOD_JEWELRY.indexOf(i.id) > GOOD_JEWELRY.indexOf(p.equip.amulet.id))) {
        if (!p.equip.amulet) return { t: 'equip', uid: i.uid, slot: 'amulet' };
      }
      if (knows.scrolls && i.id === 'scroll-upgrade' && p.equip.rightHand) return { t: 'read', uid: i.uid, target: p.equip.rightHand.uid };
      if (knows.scrolls && i.id === 'scroll-identify') {
        const unknown = [...p.pack, ...Object.values(p.equip)].find((o) => o && o !== i && (o.hidden || o.curseHidden || (s.appearances?.has(o.id) && !s.identified.has(o.id))));
        if (unknown) return { t: 'read', uid: i.uid, target: unknown.uid };
      }
    }
    return null;
  }

  const item = (test) => p.pack.find((i) => test(i.id, i));
  const foeDamage = (m) => (def(m).damage?.[1] ?? 3) + (m.promo ? 2 : 0);
  const isShooter = (m) => { const d = def(m); return !!(d.range || d.caster || d.shaman); };
  let V = null; // this floor's sight (vision.js createVision)
  const clear = (m) => V.clearLine(p.x, p.y, m.x, m.y);

  // Packs trick: a monster's group (others within 3 of it, chained, that don't fight each other) and
  // what fighting it all would cost: each one's turns to kill, weakest first, times what it hits for.
  const armorPer = data.config.combat?.armorPerPoint ?? 3;
  function groupOf(m) {
    const live = s.monsters.filter((o) => o.hp > 0 && !o.disguised);
    const group = [m];
    for (let i = 0; i < group.length; i++) {
      for (const o of live) if (!group.includes(o) && T.distanceTo(o, group[i].x, group[i].y) <= 3 && !T.isHostile(T.stanceToward(s, group[i], o))) group.push(o);
    }
    return group;
  }
  function fightCost(group) {
    const hit = Math.max(1, avg(p.stats.damage) + (p.stats.upgrade ?? 0));
    const cut = Math.floor((p.stats.armor ?? 0) / armorPer);
    const ms = group.map((o) => ({ turns: Math.ceil(o.hp / hit), dmg: Math.max(0, avg((o.def ?? def(o)).damage) - cut) })).sort((a, b) => a.turns - b.turns);
    let t = 0, cost = 0;
    for (const o of ms) { t += o.turns; cost += t * o.dmg; }
    return cost;
  }
  // This turn's packs to leave alone: the monsters in them, and the squares within 2 of them.
  function packZone() {
    const big = new Set(), zone = new Set(), cost = new Map(); const w = W();
    if (!knows.packs) return { big, zone, cost };
    for (const m of s.monsters) {
      if (m.hp <= 0 || m.disguised || m.boss || cost.has(m.id)) continue;
      const g = groupOf(m); const c = fightCost(g);
      for (const o of g) cost.set(o.id, c);
      if (c > 0.6 * p.hp) for (const o of g) { big.add(o.id); for (const [x, y] of T.tilesOf(o)) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) zone.add((y + dy) * w + x + dx); }
    }
    return { big, zone, cost };
  }

  // Below 35% (poor), or (heal trick) when the foes next to it could take what's left this turn.
  function healCommand(adjacent) {
    const heal = item((id) => id === 'potion-healing');
    const regen = item((id) => id === 'potion-regeneration');
    const threat = adjacent.reduce((n, m) => n + foeDamage(m), 0);
    if (heal && (p.hp < 0.35 * p.maxHp || (knows.heal && adjacent.length && p.hp <= threat + 1))) return { t: 'drink', uid: heal.uid };
    if (regen && !p.conditions?.regeneration && (knows.regen ? adjacent.length && p.hp < 0.7 * p.maxHp : !heal && p.hp < 0.6 * p.maxHp)) return { t: 'drink', uid: regen.uid };
    const anti = item((id) => id === 'potion-antidote');
    if (anti && p.conditions?.poison) return { t: 'drink', uid: anti.uid };
    return null;
  }

  // From a distance: zap or throw Flame at a dangerous foe or a group; shoot what's coming.
  function rangedCommand(foes) {
    const far = foes.filter((m) => { const d = T.distanceTo(m, p.x, p.y); return d >= 2 && d <= 6 && visible(m.x, m.y) && clear(m); })
      .sort((a, b) => T.distanceTo(a, p.x, p.y) - T.distanceTo(b, p.x, p.y));
    const gasNear = (x, y) => { for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (T.gasAt(s, x + dx, y + dy) > 0) return true; return false; };
    const fireOk = (m) => !gasNear(m.x, m.y) && !gasNear(p.x, p.y);
    // A wand or staff in hand (the Mage's kit, 0.20.27+): zap whatever is coming, nearest first, while it has charges.
    const held = knows.zap && [p.equip.rightHand, p.equip.leftHand].find((i) => i && /^(wand|staff)-/.test(i.id) && (i.charges ?? 1) > 0); // Magic Missile has no charges: it never runs out
    const near = foes.filter((m) => { const d = T.distanceTo(m, p.x, p.y); return d >= 1 && d <= 6 && visible(m.x, m.y) && clear(m); })
      .sort((a, b) => T.distanceTo(a, p.x, p.y) - T.distanceTo(b, p.x, p.y));
    const zapAt = held && near.find((m) => !/fire/.test(held.id) || (fireOk(m) && T.distanceTo(m, p.x, p.y) >= 2)); // a fire burst next to you burns you too
    if (zapAt) return { t: 'zap', uid: held.uid, x: zapAt.x, y: zapAt.y };
    if (!far.length) return null;
    const big = far.find((m) => m.promo || m.boss || def(m).hp >= 20) ?? (foes.length >= 2 ? far[0] : null);
    // Never fire near gas (it explodes): none within 3 of the target or of itself (fireOk above).
    if (big && knows.zap) {
      const wand = item((id, i) => /^(wand|staff)-/.test(id) && (i.charges ?? 1) > 0 && (!/fire/.test(id) || fireOk(big)));
      if (wand) return { t: 'zap', uid: wand.uid, x: big.x, y: big.y };
    }
    if (big && knows.flame && T.distanceTo(big, p.x, p.y) >= 3) {
      const flame = item((id) => id === 'potion-flame');
      if (flame && fireOk(big) && !cell(big.x, big.y).startsWith('water')) return { t: 'throw', uid: flame.uid, x: big.x, y: big.y };
    }
    if (knows.shoot && p.stats.ranged && (p.stats.ranged.ammo === 'unlimited' || (p.quiver[p.stats.ranged.ammo] ?? 0) > 0)) {
      const t = far.find((m) => T.distanceTo(m, p.x, p.y) <= (p.stats.ranged.range ?? 6));
      if (t) return { t: 'shoot', x: t.x, y: t.y };
    }
    return null;
  }
  // Shoot trick: carry the bow in hand when nobody is next to it (stepping into a monster draws the sword free).
  function bowInHand(adjacent) {
    if (!knows.shoot || adjacent.length || p.stats.ranged) return null;
    const bow = item((id) => cat.get(id)?.kind === 'ranged');
    const melee = p.equip.rightHand && cat.get(p.equip.rightHand.id)?.kind === 'weapon' && cat.get(p.equip.rightHand.id).hands !== 2;
    if (bow && melee && cat.get(bow.id).hands !== 2) return { t: 'equip', uid: bow.uid, slot: 'rightHand' };
    return null;
  }

  // Corridor trick (Eric: lure a group into a narrow hall, so only one or two reach you at a time): two or
  // more coming and none next to it yet: go to the nearest narrow square (at most 2 open sides) it can
  // reach before they do, within 10 steps, out of sight of any shooter or caster among them; there, wait.
  // back: already in a fight in the open; a corridor square within 3 steps with at most one of them beside it.
  function chokeCommand(coming, back = false) {
    const passable = (x, y) => { const t = terr(x, y); return !!t && !t.blocksMove; };
    const open = (x, y) => DIRS.filter(([dx, dy]) => passable(x + dx, y + dy)).length;
    const shooters = coming.filter(isShooter);
    const seen = (x, y) => shooters.some((m) => V.clearLine(m.x, m.y, x, y));
    if (open(p.x, p.y) <= 2 && !seen(p.x, p.y)) return back || bump('hold', 30) ? null : { t: 'wait' };
    const w = W(); const start = p.y * w + p.x;
    const prev = new Map([[start, -1]]); const q = [[p.x, p.y, 0]];
    for (let h = 0; h < q.length; h++) {
      const [cx, cy, d] = q[h];
      if (d > 0 && open(cx, cy) <= 2 && !seen(cx, cy) && !bad(cx, cy) && (back ? coming.filter((m) => T.distanceTo(m, cx, cy) <= 1).length <= 1 : Math.min(...coming.map((m) => T.distanceTo(m, cx, cy))) > d)) {
        let k = cy * w + cx; while (prev.get(k) !== start) k = prev.get(k);
        if (bump(back ? 'chokeBack' : 'choke', 60)) return null;
        return { t: 'move', dx: k % w - p.x, dy: Math.floor(k / w) - p.y };
      }
      if (d >= (back ? 3 : 10)) continue;
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx, ny = cy + dy, k = ny * w + nx;
        if (prev.has(k) || !T.canEnter(s, nx, ny) || T.monsterAt(s, nx, ny) || (avoiding() && bad(nx, ny))) continue;
        prev.set(k, cy * w + cx); q.push([nx, ny, d + 1]);
      }
    }
    return null;
  }

  const burnable = (x, y) => cell(x, y) === 'oil' || cell(x, y) === 'web';
  const hasTorch = () => p.light?.element === 'fire';
  const gasClose = (x, y, r = 3) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (T.gasAt(s, x + dx, y + dy) > 0) return true; return false; };
  const throwReach = () => data.config.throwRange ?? 6;
  const asleepOrUnaware = (m) => m.hp > 0 && !m.disguised && !m.aware && !m.boss && !m.leader;

  // Firetrap: a foe on oil or a web: light it (torch next to it, else Flame or a fire wand from afar).
  function fireCommand(foes) {
    if (!knows.firetrap || burnable(p.x, p.y)) return null;
    for (const m of foes) {
      const on = T.tilesOf(m).find(([x, y]) => burnable(x, y));
      if (!on || gasClose(on[0], on[1]) || gasClose(p.x, p.y)) continue;
      const d = cheb(on[0], on[1], p.x, p.y);
      if (d === 1 && hasTorch()) return { t: 'ignite', x: on[0], y: on[1] };
      // Next to it (on our side) a lit tile would burn us only if we stood on oil: we don't.
      const adjBurn = DIRS.map(([dx, dy]) => [p.x + dx, p.y + dy]).find(([x, y]) => burnable(x, y) && connected(x, y, on));
      if (adjBurn && hasTorch()) return { t: 'ignite', x: adjBurn[0], y: adjBurn[1] };
      if (d >= 2 && d <= throwReach() && visible(on[0], on[1])) {
        const flame = item((id) => id === 'potion-flame');
        if (flame) return { t: 'throw', uid: flame.uid, x: on[0], y: on[1] };
        const wand = item((id, i) => /^(wand|staff)-fire/.test(id) && (i.charges ?? 1) > 0);
        if (wand) return { t: 'zap', uid: wand.uid, x: on[0], y: on[1] };
      }
    }
    return null;
  }
  // Oil or web squares joined to `to` (fire spreads along them), within 6 steps.
  function connected(x, y, to) {
    const seen = new Set([`${x},${y}`]); const q = [[x, y]];
    while (q.length) { const [cx, cy] = q.shift(); if (cx === to[0] && cy === to[1]) return true; if (seen.size > 40) break;
      for (const [dx, dy] of DIRS) { const k = `${cx + dx},${cy + dy}`; if (!seen.has(k) && burnable(cx + dx, cy + dy)) { seen.add(k); q.push([cx + dx, cy + dy]); } } }
    return false;
  }
  // Firetrap lure: foes coming and a patch of oil or web near: stand just past it, so they cross it.
  function lureStep(coming) {
    if (!knows.firetrap || !hasTorch() && !item((id) => id === 'potion-flame')) return null;
    const m = coming[0]; if (!m || T.distanceTo(m, p.x, p.y) < 3) return null;
    let best = null;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const ox = p.x + dx, oy = p.y + dy;
      if (!burnable(ox, oy) || gasClose(ox, oy)) continue;
      for (const [ex, ey] of DIRS) {
        const sx = ox + ex, sy = oy + ey;
        if (!T.canEnter(s, sx, sy) || burnable(sx, sy) || T.monsterAt(s, sx, sy) || bad(sx, sy)) continue;
        if (T.distanceTo(m, ox, oy) >= T.distanceTo(m, sx, sy)) continue; // the oil must be on its side
        const cost = cheb(sx, sy, p.x, p.y);
        if (!best || cost < best[0]) best = [cost, sx, sy];
      }
    }
    if (!best) return null;
    if (best[0] === 0) return { t: 'wait' }; // in place: let it come across
    const st = stepTo(best[1], best[2], false, { safe: true });
    return st && (st[0] || st[1]) ? { t: 'move', dx: st[0], dy: st[1] } : null;
  }
  // Pull: a rock at one monster of a group that doesn't know you're here; only that one comes.
  function pullCommand(pulled) {
    if (!knows.pull) return null;
    const idle = s.monsters.filter((m) => asleepOrUnaware(m) && visible(m.x, m.y));
    const groups = idle.filter((m) => idle.some((o) => o !== m && T.distanceTo(o, m.x, m.y) <= 3 && !T.isHostile(T.stanceToward(s, m, o))));
    const pick = groups.filter((m) => { const d = T.distanceTo(m, p.x, p.y); return d >= 3 && d <= throwReach() && V.clearLine(p.x, p.y, m.x, m.y); })
      .sort((a, b) => T.distanceTo(a, p.x, p.y) - T.distanceTo(b, p.x, p.y))[0];
    if (!pick) {
      // A group in sight but out of rock range: edge closer (it hasn't seen you yet).
      const far = groups.filter((m) => !pulled.has(m.id) && T.distanceTo(m, p.x, p.y) > throwReach() && T.distanceTo(m, p.x, p.y) <= 10)
        .sort((a, b) => T.distanceTo(a, p.x, p.y) - T.distanceTo(b, p.x, p.y))[0];
      if (!far || bump(`edge${far.id}`, 8)) return null;
      const st = route(far.x, far.y, 'mon', { mon: far });
      return st && (st[0] || st[1]) ? { t: 'move', dx: st[0], dy: st[1], edge: true } : null;
    }
    if (pulled.has(pick.id)) return null;
    pulled.add(pick.id);
    return { t: 'rock', x: pick.x, y: pick.y };
  }
  // Infight: a rock landing where two monsters that hate each other both hear it (within 6 of each).
  function infightCommand(tried) {
    if (!knows.infight) return null;
    const idle = s.monsters.filter((m) => asleepOrUnaware(m) && T.distanceTo(m, p.x, p.y) <= 14);
    const R = data.config.throwRock?.noiseRadius ?? 6;
    for (const a of idle) for (const b of idle) {
      if (a.id >= b.id || tried.has(`${a.id}|${b.id}`) || T.distanceTo(a, b.x, b.y) > 2 * R) continue;
      const ab = T.stanceToward(s, a, b), ba = T.stanceToward(s, b, a);
      if ((ab !== 'hunts' && ba !== 'hunts') || ab === 'flees' || ba === 'flees') continue; // one goes after the other, neither runs
      const mx = Math.round((a.x + b.x) / 2), my = Math.round((a.y + b.y) / 2);
      // A floor square near the middle we can see and throw to, that both hear, away from us.
      for (const [dx, dy] of [[0, 0], ...DIRS]) {
        const x = mx + dx, y = my + dy;
        if (!T.canEnter(s, x, y) || T.monsterAt(s, x, y) || !visible(x, y)) continue;
        const d = cheb(x, y, p.x, p.y);
        if (d < 4 || d > throwReach() || cheb(x, y, a.x, a.y) > R || cheb(x, y, b.x, b.y) > R) continue;
        if (!V.clearLine(p.x, p.y, x, y)) continue;
        tried.add(`${a.id}|${b.id}`);
        return { t: 'rock', x, y, pair: [a.id, b.id] };
      }
    }
    return null;
  }

  // Regroup trick: the first step to the nearest square the boss can't see, at least 7 away from it.
  function hideStep(b) { return hideFrom([b], 7, 25); }
  // The first step to the nearest square none of `from` has a clear line to, at least minD from each.
  function hideFrom(from, minD, maxSteps) {
    const w = W(); const prev = new Map([[p.y * w + p.x, -1]]); const q = [[p.x, p.y, 0]];
    for (let h = 0; h < q.length; h++) {
      const [cx, cy, d] = q[h];
      if (h && from.every((b) => T.distanceTo(b, cx, cy) >= minD && !V.clearLine(b.x, b.y, cx, cy))) {
        let k = cy * w + cx; while (prev.get(k) !== p.y * w + p.x) k = prev.get(k);
        return [k % w - p.x, Math.floor(k / w) - p.y];
      }
      if (d >= maxSteps) continue;
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx, ny = cy + dy, k = ny * w + nx;
        if (prev.has(k) || !T.canEnter(s, nx, ny) || T.monsterAt(s, nx, ny)) continue;
        if (from.some((b) => T.distanceTo(b, nx, ny) <= 1) || (avoiding() && bad(nx, ny))) continue;
        prev.set(k, cy * w + cx); q.push([nx, ny, d + 1]);
      }
    }
    return null;
  }

  function playFloor() {
    rollFloor();
    V = T.vision.createVision(s.grid, s.terrain, s.env);
    if (s.run.floor === s.run.totalFloors) {
      const b = s.lairBoss ?? s.monsters.find((m) => m.boss);
      arrival = { hp: p.hp, maxHp: p.maxHp, healing: p.pack.filter((i) => i.id === 'potion-healing').length, boss: b?.name ?? b?.type, bossHp: b?.hp, court: s.monsters.filter((m) => m.hp > 0 && m.side && m.side === b?.side && m !== b).length };
    }
    const w = W();
    const final = s.run.floor === s.run.totalFloors;
    let stairs = null;
    for (let i = 0; i < s.grid.cells.length; i++) { const t = s.terrain[s.grid.cells[i]]; if (t?.action === 'descend' && !t.win) { stairs = [i % w, Math.floor(i / w)]; break; } }
    const floor = s.run.floor; const start = s.run.turn;
    const done = new Set(); tries = {}; const progress = {}; const pulled = new Set(); const pairs = new Set(); let truceUntil = -1; let feuding = []; let feudSeen = true; const rocked = new Set(); const searched = new Set();
    let stuck = 0; let steps = 0;
    let bossPhase = false; // scout trick: the rest of the floor is done
    let regroup = false; let regroupSpent = false; // backing off from the boss; it found nothing more to do
    while (!s.dead && !s.bossSlain && s.run.floor === floor && s.run.turn - start < 3000) {
      spendPerks(s, data.progression, T.EventBus, T.perkOffer); // the level-up card: a path, then a perk
      const before = s.run.turn;
      const feud = (m) => s.run.turn < truceUntil + 10 && feuding.includes(m.id) && T.distanceTo(m, p.x, p.y) > 1 && !(m.lastKnown && cheb(m.lastKnown[0], m.lastKnown[1], p.x, p.y) <= 1);
      const boss = final ? s.monsters.find((m) => m.boss && m.hp > 0) : null;
      if (regroup && boss && p.hp >= 0.6 * p.maxHp) { regroup = false; stats.regroupBack++; }
      if (!regroup && !regroupSpent && knows.regroup && boss && p.hp < p.maxHp / 3 && (T.distanceTo(boss, p.x, p.y) > 1 || def(boss).rooted)
        && !item((id) => id === 'potion-healing')) { regroup = true; stats.regroups++; }
      const L = s.lair; const inLair = (x, y, m = 3) => !!L && x >= L.x0 - m && x <= L.x1 + m && y >= L.y0 - m && y <= L.y1 + m;
      const scouting = final && knows.scout && boss && L && !bossPhase && !inLair(p.x, p.y, 0) && !boss.aware;
      const backingOff = regroup && boss && (T.distanceTo(boss, p.x, p.y) > 1 || def(boss).rooted); // a rooted boss (the Obelisk) can be walked away from
      const foes = s.monsters.filter((m) => m.hp > 0 && !m.disguised && (m.aware || m.boss && final && !scouting && T.distanceTo(m, p.x, p.y) <= 6) && !feud(m)
        && !(backingOff && m === boss));
      const adjacent = foes.filter((m) => T.distanceTo(m, p.x, p.y) <= 1);
      const coming = foes.filter((m) => T.distanceTo(m, p.x, p.y) <= 6 && visible(m.x, m.y) && !bump(`c${m.id}`, 60));
      let cmd = healCommand(adjacent);
      // Standing in something bad with a fight on: step out first.
      if (!cmd && avoiding() && bad(p.x, p.y) && (adjacent.length || coming.length)) {
        const out = DIRS.find(([dx, dy]) => T.canEnter(s, p.x + dx, p.y + dy) && !T.monsterAt(s, p.x + dx, p.y + dy) && !bad(p.x + dx, p.y + dy));
        if (out) cmd = { t: 'move', dx: out[0], dy: out[1] };
      }
      if (!cmd) cmd = fireCommand(foes.filter((m) => T.distanceTo(m, p.x, p.y) <= 6));
      // A wand that never runs out in hand (Magic Missile, the Mage's kit; 0.20.31): zap the nearest foe it can see, next to it or coming.
      if (!cmd) {
        const mm = [p.equip.rightHand, p.equip.leftHand].find((i) => i && data.magic.items.find((d) => d.id === i.id)?.endless);
        const t = mm && foes.filter((m) => T.distanceTo(m, p.x, p.y) <= 6 && visible(m.x, m.y) && (T.distanceTo(m, p.x, p.y) <= 1 || clear(m)))
          .sort((a, b) => T.distanceTo(a, p.x, p.y) - T.distanceTo(b, p.x, p.y))[0];
        if (t) cmd = { t: 'zap', uid: mm.uid, x: t.x, y: t.y };
      }
      // The Blob (priority trick): cut the shortest way in to its core; its cells grow back.
      const blob = final && knows.priority && s.monsters.find((m) => m.boss && m.hp > 0 && s.monsters.some((o) => o.hp > 0 && o.blobCore === m.id));
      if (!cmd && blob && T.distanceTo(blob, p.x, p.y) <= 8) {
        const st = T.distanceTo(blob, p.x, p.y) <= 1 ? [Math.sign(blob.x - p.x), Math.sign(blob.y - p.y)] : stepTo(blob.x, blob.y, 'mon', { mon: blob, through: true });
        if (st && (st[0] || st[1])) cmd = { t: 'move', dx: st[0], dy: st[1] };
      }
      // Swarmed (zap trick): two or more on it, three or more coming, or a champion or boss next to it:
      // zap the toughest one next to it (frost or lightning first; fire only away from oil, webs and gas).
      if (!cmd && knows.zap && adjacent.length && (adjacent.length >= 2 || coming.length >= 3 || adjacent.some((m) => m.promo || m.boss))) {
        const t = adjacent.slice().sort((a, b) => b.hp - a.hp)[0];
        const fireSafe = !gasClose(p.x, p.y) && !burnable(p.x, p.y) && !DIRS.some(([dx, dy]) => burnable(p.x + dx, p.y + dy));
        const wands = p.pack.filter((i) => /^(wand|staff)-/.test(i.id) && (i.charges ?? 1) > 0 && (!/fire/.test(i.id) || fireSafe));
        const wand = wands.find((i) => !/fire/.test(i.id)) ?? wands[0];
        if (wand) cmd = { t: 'zap', uid: wand.uid, x: t.x, y: t.y };
      }
      // Corridor trick, already caught in the open (Eric's seed 7): back into a corridor close by.
      if (!cmd && knows.chokeback && adjacent.length && (adjacent.length >= 2 || coming.length >= 4)) { cmd = chokeCommand(coming, true); if (cmd) stats.chokeBack++; }
      if (!cmd && adjacent.length) {
        const order = (a, b) => (knows.priority ? (a.boss ? -1 : 0) - (b.boss ? -1 : 0) || isShooter(b) - isShooter(a) : 0) || a.hp - b.hp;
        const t = adjacent.sort(order)[0];
        const tx = Math.max(t.x, Math.min(p.x, t.x + (t.size ?? 1) - 1)), ty = Math.max(t.y, Math.min(p.y, t.y + (t.size ?? 1) - 1));
        cmd = { t: 'move', dx: Math.sign(tx - p.x), dy: Math.sign(ty - p.y) };
      }
      if (!cmd && backingOff && T.distanceTo(boss, p.x, p.y) < 7 + 3 && V.clearLine(boss.x, boss.y, p.x, p.y)) {
        const st = hideStep(boss);
        if (st) cmd = { t: 'move', dx: st[0], dy: st[1] };
      }
      // Packs trick: a pack too big to fight has seen it and none is on it yet: run, out of sight.
      if (!cmd && knows.flee && !adjacent.length && coming.length >= 3 && !(final && bossPhase) && fightCost(coming.filter((m) => !m.boss)) > 0.8 * p.hp) {
        const st = hideFrom(coming, 8, 20);
        if (st && !bump(`flee${floor}`, 80)) { cmd = { t: 'move', dx: st[0], dy: st[1] }; stats.fled++; }
      }
      if (!cmd && coming.length) cmd = lureStep(coming.slice().sort((a, b) => T.distanceTo(a, p.x, p.y) - T.distanceTo(b, p.x, p.y)));
      // A pulled monster: let it come away from its group to us, don't walk into the group.
      if (!cmd && coming.length && coming.every((m) => pulled.has(m.id) && !def(m).range) && !bump(`pw${floor}`, 20)) // a shooter doesn't come: don't wait under its stones cmd = rangedCommand(coming) ?? { t: 'wait' };
      if (!cmd && coming.length) cmd = rangedCommand(coming);
      if (!cmd && knows.corridor && coming.length >= 2 && !adjacent.length) cmd = chokeCommand(coming);
      // Cover trick: shooters with a line on it, none next to it: out of their line, let the rest come.
      if (!cmd && knows.cover && !adjacent.length) {
        const shots = foes.filter((m) => def(m).range && T.distanceTo(m, p.x, p.y) >= 3 && T.distanceTo(m, p.x, p.y) <= (def(m).range ?? 6) + 1 && V.clearLine(m.x, m.y, p.x, p.y));
        if (shots.length && !bump(`cover${floor}`, 60)) { const st = hideFrom(shots, 2, 5); if (st) { cmd = { t: 'move', dx: st[0], dy: st[1] }; stats.cover++; } }
      }
      if (!cmd && coming.length) {
        const m = coming.sort((a, b) => T.distanceTo(a, p.x, p.y) - T.distanceTo(b, p.x, p.y))[0];
        const st = route(m.x, m.y, 'mon', { mon: m });
        if (st && (st[0] || st[1])) cmd = { t: 'move', dx: st[0], dy: st[1] };
      }
      if (!cmd) cmd = gearCommand() ?? bowInHand(adjacent);
      if (!cmd && !coming.length) {
        const inf = infightCommand(pairs);
        if (inf) { feuding = inf.pair; feudSeen = false; truceUntil = s.run.turn + 12; delete inf.pair; cmd = inf; stats.infightRocks++; }
        else { cmd = pullCommand(pulled); if (cmd?.t === 'rock') stats.pulls++; if (cmd?.edge) delete cmd.edge; }
      }
      if (!cmd) {
        // Loot and monsters on the floor (nearest first), then the stairs (or the boss).
        var danger = p.hp < 0.5 * p.maxHp && s.monsters.some((m) => m.hp > 0 && m.aware && !m.disguised && T.distanceTo(m, p.x, p.y) <= 7);
        const here = s.items.find((i) => i.x === p.x && i.y === p.y && (!danger || /^potion-(healing|regeneration)/.test(i.id))); // a potion is worth grabbing even mid-fight
        if (here && !done.has(`i${p.x},${p.y}`)) { done.add(`i${p.x},${p.y}`); if (here.gold || p.pack.length < (data.config.inventory?.backpackSize ?? 8)) cmd = { t: 'pickup' }; }
      }
      if (!cmd) {
        const packs = packZone(); const w0 = W();
        if (scouting) for (let y = L.y0 - 3; y <= L.y1 + 3; y++) for (let x = L.x0 - 3; x <= L.x1 + 3; x++) if (x >= 0 && y >= 0 && x < w0) packs.zone.add(y * w0 + x);
        if (backingOff) for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) { const x = boss.x + dx, y = boss.y + dy; if (x >= 0 && y >= 0 && x < w0) packs.zone.add(y * w0 + x); }
        const key = (g) => cheb(g.x, g.y, p.x, p.y) + (g.mon && knows.packs ? (packs.cost.get(g.mon.id) ?? 0) / 2 : 0); // cheap fights first
        const near = (x, y) => packs.zone.has(y * w0 + x);
        const goals = [
          ...s.items.filter((i) => (!danger || /^potion-(healing|regeneration)/.test(i.id)) && !done.has(`i${i.x},${i.y}`) && !near(i.x, i.y)).map((i) => ({ x: i.x, y: i.y, k: `i${i.x},${i.y}` })),
          ...(s.chests ?? []).filter((c) => !danger && !done.has(`c${c.x},${c.y}`) && !near(c.x, c.y)).map((c) => ({ x: c.x, y: c.y, adj: true, chest: true, k: `c${c.x},${c.y}` })),
          ...s.monsters.filter((m) => m.hp > 0 && !m.disguised && !done.has(`m${m.id}`) && (!m.boss || final) && !packs.big.has(m.id) && !((backingOff || scouting) && (m.boss || near(m.x, m.y)))
            && !(knows.pickfights && !m.boss && (final ? !backingOff && !scouting : p.hp < 0.6 * p.maxHp && !item((id) => id === 'potion-healing'))) && !(s.run.turn < truceUntil + 10 && feuding.includes(m.id))).map((m) => ({ x: m.x, y: m.y, adj: 'mon', mon: m, k: `m${m.id}` })),
        ].sort((a, b) => key(a) - key(b));
        let st = null;
        const around = (gx, gy, adj, opt = {}) => (packs.zone.size && route(gx, gy, adj, { ...opt, avoid: packs.zone })) || route(gx, gy, adj, opt);
        for (const g of goals) {
          // No closer in 20 turns (it keeps moving, or the way flips): give it up.
          const d = g.mon ? T.distanceTo(g.mon, p.x, p.y) : cheb(g.x, g.y, p.x, p.y);
          const pr = (progress[g.k] ??= { best: d, at: s.run.turn });
          if (d < pr.best) { pr.best = d; pr.at = s.run.turn; }
          if (!g.mon?.boss && (s.run.turn - pr.at > 20 || bump(g.k, 150))) { done.add(g.k); continue; }
          // Rocks trick: a rock at an item or chest before going to it (a Mimic flinches).
          if (knows.rocks && !g.mon && !rocked.has(g.k) && visible(g.x, g.y) && cheb(g.x, g.y, p.x, p.y) <= (data.config.throwRock?.range ?? data.config.throwRange ?? 6) && cheb(g.x, g.y, p.x, p.y) >= 2) {
            rocked.add(g.k); cmd = { t: 'rock', x: g.x, y: g.y }; break;
          }
          if (g.mon && T.distanceTo(g.mon, p.x, p.y) <= 1) { st = [Math.sign(g.x - p.x), Math.sign(g.y - p.y)]; break; }
          if (g.chest && cheb(g.x, g.y, p.x, p.y) === 1) {
            // Search trick: once before opening it.
            if (knows.search && !searched.has(g.k)) { searched.add(g.k); cmd = { t: 'wait' }; break; }
            if (bump(`o${g.k}`, 12)) { done.add(g.k); continue; }
            st = [g.x - p.x, g.y - p.y]; break;
          }
          st = around(g.x, g.y, g.adj, g.mon ? { mon: g.mon } : {});
          if (!st && g.mon?.boss) st = stepTo(g.x, g.y, 'mon', { mon: g.mon, through: true }) ?? stepTo(g.x, g.y, 'mon', { mon: g.mon, through: true, smash: true }) ?? [0, 0]; // the boss: keep at it (or wait for it)
          if (st) break;
          done.add(g.k);
        }
        if (!cmd && !st && scouting) { bossPhase = true; stats.scouted++; const h = item((id) => id === 'potion-healing'); if (h && p.hp < 0.7 * p.maxHp) cmd = { t: 'drink', uid: h.uid }; else st = [0, 0]; }
        if (!cmd && !st && backingOff) { regroup = false; regroupSpent = true; stats.regroupBack++; } // nothing left: go back
        if (!cmd && !st && stairs) {
          if (p.x === stairs[0] && p.y === stairs[1]) cmd = { t: 'descend' };
          else st = around(stairs[0], stairs[1], false) ?? stepTo(stairs[0], stairs[1], false, { through: true }) ?? stepTo(stairs[0], stairs[1], false, { through: true, smash: true }) ?? [0, 0];
        }
        // Search trick: now and then while walking about (every 15 steps).
        if (!cmd && knows.search && st && ++steps % 15 === 0) cmd = { t: 'wait' };
        if (!cmd) cmd = st && (st[0] || st[1]) ? { t: 'move', dx: st[0], dy: st[1] } : { t: 'wait' };
      }
      send(cmd);
      if (cmd.t === 'ignite') stats.ignites++;
      if (!feudSeen && s.run.turn < truceUntil + 10) {
        const [a, b] = feuding.map((id) => s.monsters.find((m) => m.id === id));
        if ((a && a.attackedBy === feuding[1]) || (b && b.attackedBy === feuding[0]) || (a?.foe === feuding[1]) || (b?.foe === feuding[0])) { feudSeen = true; stats.infightFought++; }
      }
      for (const m of foes) if (m.hp > 0 && T.tilesOf(m).some(([x, y]) => s.env.get(`${x},${y}`)?.burning) && !m._burnCounted) { m._burnCounted = true; stats.foesBurned++; }
      for (const m of adjacent) if (pulled.has(m.id) && !m._pullCounted) { m._pullCounted = true; if (foes.filter((o) => T.distanceTo(o, p.x, p.y) <= 3).length === 1) stats.pulledAlone++; }
      if (s.run.turn === before && s.run.floor === floor && !s.dead && !s.bossSlain) {
        if (cmd.t === 'move') send(cmd); // a known trap needs the same step twice
        if (s.run.turn === before) {
          if (cmd.t === 'equip' || cmd.t === 'read') refused.add(cmd.uid); // refused: don't loop on it
          send({ t: 'wait' });
        }
        if (++stuck > 80) break;
      }
    }
    return s.run.floor !== floor || s.bossSlain;
  }

  while (!s.dead && !s.bossSlain) {
    if (!playFloor()) break;
  }
  const won = !!s.bossSlain && !s.dead;
  const killer = s.killer?.name ?? s.killer ?? null;
  const bossFloor = s.run.floor === s.run.totalFloors;
  return { seed, won, ...(s.dead ? { died: s.run.floor, by: killer ?? '?', boss: bossFloor } : won ? {} : { stuckOn: s.run.floor }), level: p.level, turns: s.run.turn, stats, arrival, bossLeft: (() => { const b = s.lairBoss ?? s.monsters.find((m) => m.boss); return b ? Math.max(0, b.hp) : null; })() };
}
