// Dev tool (never shipped): bots that play a whole run, floor 1 to the boss, sending the game's own
// commands. Three players (Eric 2026-12-23; the medium one is the 70-80% target, numbers Claude's):
//   poor    walks in and trades blows; drinks Healing below 35%, an Antidote when poisoned; picks up
//           everything, wears only what goes on by itself (plain gear), never reads, zaps or shoots.
//   medium  knows every trick below but remembers each one on a floor only half the time.
//   pro     never forgets.
// Tricks: heal before a blow could kill; Regeneration early in a fight; wear the best weapon and armour,
// and unknown rings, amulets and magic gear (Eric: curses can be removed, so it's worth the risk); read
// Upgrade (on the weapon) and Identify; shoot a bow or sling at what's coming; zap wands and throw Flame
// at dangerous foes or groups; toss a rock at items and chests first (Mimics flinch); walk round webs,
// fire, gas, acid, slime trails, foul water and known traps, and step out of them to fight; search
// before opening a chest and now and then while exploring; fight a crowd from a corridor; kill
// shooters and casters first. No stealth (Eric: a play style, not skill). The bot knows the floor's
// map, so it never explores blind; that makes it quicker than a person, not stronger in a fight.

import { loadModule } from './load.mjs';

export const PLAYERS = { poor: 0, medium: 0.5, pro: 1 };
const TRICKS = ['heal', 'regen', 'gear', 'jewelry', 'scrolls', 'shoot', 'zap', 'flame', 'rocks', 'hazards', 'search', 'corridor', 'priority'];
const DIRS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const PERK_ORDER = ['strong', 'tough', 'hardy', 'bloodthirsty', 'alchemist'];
const GOOD_JEWELRY = ['ring-protection', 'ring-regeneration', 'amulet-life', 'amulet-warding'];
const avg = (d) => (d ? (d[0] + d[1]) / 2 : 0);
const cheb = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

export async function botTools(data) {
  const { createGame } = await loadModule(data, 'game/game.js');
  const { EventBus } = await loadModule(data, 'core/event-bus.js');
  const { canEnter } = await loadModule(data, 'game/movement.js');
  const { monsterAt, distanceTo } = await loadModule(data, 'game/creatures.js');
  const { pendingOffer } = await loadModule(data, 'game/progression.js');
  const { createRng, hashString } = await loadModule(data, 'core/rng.js');
  const { gasAt, gasLevel } = await loadModule(data, 'game/gas.js');
  const { slotsFor } = await loadModule(data, 'game/equipment.js');
  const vision = await loadModule(data, 'game/vision.js');
  return { createGame, EventBus, canEnter, monsterAt, distanceTo, pendingOffer, createRng, hashString, gasAt, gasLevel, slotsFor, vision };
}

// One run. Returns { seed, won, died (floor), by, boss, level, turns }.
export function playRun(game, data, T, player, preset, seed) {
  const skill = PLAYERS[player];
  game.start({ preset, mode: 'free', seed });
  const s = game.getState();
  const p = s.player;
  const cat = game.catalog;
  const send = (cmd) => T.EventBus.emit('command', cmd);
  const rng = T.createRng(T.hashString(`bot:${player}:${seed}`));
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
        if (!T.canEnter(s, nx, ny) && !(opt.smash && terr(nx, ny)?.hp)) continue;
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
  const clear = (m) => T.vision.clearLine?.(p.x, p.y, m.x, m.y) ?? true;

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
    if (!far.length) return null;
    const big = far.find((m) => m.promo || m.boss || def(m).hp >= 20) ?? (foes.length >= 2 ? far[0] : null);
    // Never fire near gas (it explodes): none within 3 of the target or of itself.
    const gasNear = (x, y) => { for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (T.gasAt(s, x + dx, y + dy) > 0) return true; return false; };
    const fireOk = (m) => !gasNear(m.x, m.y) && !gasNear(p.x, p.y);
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

  // Corridor trick: two or more coming and none next to it: back into a square with few open sides.
  function corridorStep(coming) {
    const open = (x, y) => DIRS.filter(([dx, dy]) => T.canEnter(s, x + dx, y + dy) && !T.monsterAt(s, x + dx, y + dy)).length;
    if (open(p.x, p.y) <= 3) return null;
    const near = Math.min(...coming.map((m) => T.distanceTo(m, p.x, p.y)));
    let best = null;
    for (const [dx, dy] of DIRS) {
      const nx = p.x + dx, ny = p.y + dy;
      if (!T.canEnter(s, nx, ny) || T.monsterAt(s, nx, ny) || (avoiding() && bad(nx, ny))) continue;
      const d = Math.min(...coming.map((m) => T.distanceTo(m, nx, ny)));
      if (d < near) continue;
      const o = open(nx, ny);
      if (o < open(p.x, p.y) - 1 && (!best || o < best[0])) best = [o, dx, dy];
    }
    return best ? { t: 'move', dx: best[1], dy: best[2] } : null;
  }

  function playFloor() {
    rollFloor();
    const w = W();
    const final = s.run.floor === s.run.totalFloors;
    let stairs = null;
    for (let i = 0; i < s.grid.cells.length; i++) { const t = s.terrain[s.grid.cells[i]]; if (t?.action === 'descend' && !t.win) { stairs = [i % w, Math.floor(i / w)]; break; } }
    const floor = s.run.floor; const start = s.run.turn;
    const done = new Set(); const tries = {}; const progress = {}; const rocked = new Set(); const searched = new Set();
    let stuck = 0; let steps = 0;
    const bump = (k, n) => (tries[k] = (tries[k] ?? 0) + 1) > n;
    while (!s.dead && !s.bossSlain && s.run.floor === floor && s.run.turn - start < 3000) {
      while (p.pendingPerks) {
        const offer = T.pendingOffer(s, data.progression);
        if (!offer?.perks.length) { p.pendingPerks = 0; break; }
        T.EventBus.emit('perk:choose', PERK_ORDER.find((id) => offer.perks.includes(id)) ?? offer.perks[0]);
      }
      const before = s.run.turn;
      const foes = s.monsters.filter((m) => m.hp > 0 && !m.disguised && (m.aware || m.boss && final && T.distanceTo(m, p.x, p.y) <= 6));
      const adjacent = foes.filter((m) => T.distanceTo(m, p.x, p.y) <= 1);
      const coming = foes.filter((m) => T.distanceTo(m, p.x, p.y) <= 6 && visible(m.x, m.y) && !bump(`c${m.id}`, 60));
      let cmd = healCommand(adjacent);
      // Standing in something bad with a fight on: step out first.
      if (!cmd && avoiding() && bad(p.x, p.y) && (adjacent.length || coming.length)) {
        const out = DIRS.find(([dx, dy]) => T.canEnter(s, p.x + dx, p.y + dy) && !T.monsterAt(s, p.x + dx, p.y + dy) && !bad(p.x + dx, p.y + dy));
        if (out) cmd = { t: 'move', dx: out[0], dy: out[1] };
      }
      if (!cmd && adjacent.length) {
        const order = (a, b) => (knows.priority ? (a.boss ? -1 : 0) - (b.boss ? -1 : 0) || isShooter(b) - isShooter(a) : 0) || a.hp - b.hp;
        const t = adjacent.sort(order)[0];
        const tx = Math.max(t.x, Math.min(p.x, t.x + (t.size ?? 1) - 1)), ty = Math.max(t.y, Math.min(p.y, t.y + (t.size ?? 1) - 1));
        cmd = { t: 'move', dx: Math.sign(tx - p.x), dy: Math.sign(ty - p.y) };
      }
      if (!cmd && coming.length) cmd = rangedCommand(coming) ?? (knows.corridor && coming.length >= 2 && !coming.some(isShooter) ? corridorStep(coming) : null);
      if (!cmd && coming.length && knows.corridor && coming.length >= 2 && !coming.some(isShooter) && !bump(`hold${floor}`, 25)) {
        // In a good spot: let them come to it.
        const open = DIRS.filter(([dx, dy]) => T.canEnter(s, p.x + dx, p.y + dy)).length;
        if (open <= 3) cmd = { t: 'wait' };
      }
      if (!cmd && coming.length) {
        const m = coming.sort((a, b) => T.distanceTo(a, p.x, p.y) - T.distanceTo(b, p.x, p.y))[0];
        const st = route(m.x, m.y, 'mon', { mon: m });
        if (st && (st[0] || st[1])) cmd = { t: 'move', dx: st[0], dy: st[1] };
      }
      if (!cmd) cmd = gearCommand() ?? bowInHand(adjacent);
      if (!cmd) {
        // Loot and monsters on the floor (nearest first), then the stairs (or the boss).
        const here = s.items.find((i) => i.x === p.x && i.y === p.y);
        if (here && !done.has(`i${p.x},${p.y}`)) { done.add(`i${p.x},${p.y}`); if (here.gold || p.pack.length < (data.config.inventory?.backpackSize ?? 8)) cmd = { t: 'pickup' }; }
      }
      if (!cmd) {
        const goals = [
          ...s.items.filter((i) => !done.has(`i${i.x},${i.y}`)).map((i) => ({ x: i.x, y: i.y, k: `i${i.x},${i.y}` })),
          ...(s.chests ?? []).filter((c) => !done.has(`c${c.x},${c.y}`)).map((c) => ({ x: c.x, y: c.y, adj: true, chest: true, k: `c${c.x},${c.y}` })),
          ...s.monsters.filter((m) => m.hp > 0 && !m.disguised && !done.has(`m${m.id}`) && (!m.boss || final)).map((m) => ({ x: m.x, y: m.y, adj: 'mon', mon: m, k: `m${m.id}` })),
        ].sort((a, b) => cheb(a.x, a.y, p.x, p.y) - cheb(b.x, b.y, p.x, p.y));
        let st = null;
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
          st = route(g.x, g.y, g.adj, g.mon ? { mon: g.mon } : {});
          if (!st && g.mon?.boss) st = stepTo(g.x, g.y, 'mon', { mon: g.mon, through: true }) ?? stepTo(g.x, g.y, 'mon', { mon: g.mon, through: true, smash: true }) ?? [0, 0]; // the boss: keep at it (or wait for it)
          if (st) break;
          done.add(g.k);
        }
        if (!cmd && !st && stairs) {
          if (p.x === stairs[0] && p.y === stairs[1]) cmd = { t: 'descend' };
          else st = route(stairs[0], stairs[1], false) ?? stepTo(stairs[0], stairs[1], false, { through: true }) ?? stepTo(stairs[0], stairs[1], false, { through: true, smash: true }) ?? [0, 0];
        }
        // Search trick: now and then while walking about (every 15 steps).
        if (!cmd && knows.search && st && ++steps % 15 === 0) cmd = { t: 'wait' };
        if (!cmd) cmd = st && (st[0] || st[1]) ? { t: 'move', dx: st[0], dy: st[1] } : { t: 'wait' };
      }
      send(cmd);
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
  return { seed, won, ...(s.dead ? { died: s.run.floor, by: killer ?? '?', boss: bossFloor } : won ? {} : { stuckOn: s.run.floor }), level: p.level, turns: s.run.turn };
}
