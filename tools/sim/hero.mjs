// Dev tool (never shipped): what a hero could have when they reach the boss.
// survey() builds every floor of a run with the game's own code and lists what is there (monsters
// for XP, floor items, chest contents). buildHero() then makes a hero from a profile: it got a share
// of the kills, items and chests, kept a share of its potions (the rest drunk on the way down), took
// perks from the game's own seeded offers, and wears the best gear it found.

import { loadModule } from './load.mjs';
import { pickPerk } from './perk-pick.mjs';

// Sim profiles (not game balance): how much of each floor the hero got, how many potions are left.
export const PROFILES = {
  weak: { clear: 0.5, keep: 0.25 },
  typical: { clear: 0.75, keep: 0.5 },
  strong: { clear: 1, keep: 0.75 },
};

// Perk priority for a melee hero (first one offered wins).
// Pack priority: what a hero going into a boss fight keeps.
const PACK_ORDER = ['potion-healing', 'potion-regeneration', 'potion-antidote', 'potion-flame', 'wand-fire', 'staff-fire', 'wand-frost', 'staff-frost', 'wand-lightning', 'staff-lightning'];
const GOOD_JEWELRY = ['ring-protection', 'ring-regeneration', 'amulet-life', 'amulet-warding'];

export async function simTools(data) {
  const { createGame } = await loadModule(data, 'game/game.js');
  const { killXp, perkOffer, levelFor } = await loadModule(data, 'game/progression.js');
  const { createRng, hashString } = await loadModule(data, 'core/rng.js');
  return { createGame, killXp, perkOffer, levelFor, createRng, hashString };
}

const inRoom = (L, x, y) => L && x >= L.x0 && x <= L.x1 && y >= L.y0 && y <= L.y1;

// Every floor of one run: [{ floor, monsters: [{type, xp}], items: [{id, upgrade, curse}], chests: [[items]] }].
// On the boss floor, the lair (its monsters and the Dragon Chest) is left out: that's the fight.
export function survey(game, data, tools, preset, seed) {
  game.start({ preset, mode: 'free', seed });
  const total = game.getState().run.totalFloors;
  const floors = [];
  for (let f = 1; f <= total; f++) {
    if (f > 1) game.dev.goToFloor(f);
    const s = game.getState();
    const L = f === total ? s.lair : null;
    const notLair = (o) => !inRoom(L, o.x, o.y);
    floors.push({
      floor: f,
      monsters: s.monsters.filter((m) => !m.boss && notLair(m)).map((m) => ({ type: m.type, xp: tools.killXp(data.progression, m) })),
      items: s.items.filter((i) => i.item && notLair(i)).map((i) => ({ id: i.item.id, upgrade: i.item.upgrade ?? 0, curse: i.item.curse ?? null })),
      chests: s.chests.filter(notLair).map((c) => c.contents.filter((x) => x.itemId).map((x) => ({ id: x.itemId, upgrade: x.upgrade ?? 0, curse: x.curse ?? null }))),
    });
  }
  return { preset, seed, total, floors };
}

// What a profile collected from a survey. rng decides which kills/items/chests it got.
export function collect(data, tools, run, profile, rng) {
  const xpEv = data.progression.xp.events;
  let xp = 0;
  const items = [];
  for (const fl of run.floors) {
    if (fl.floor > 1) xp += xpEv.newFloor ?? 0;
    for (const m of fl.monsters) if (rng.chance(profile.clear)) xp += m.xp;
    for (const it of fl.items) if (rng.chance(profile.clear)) items.push(it);
    for (const c of fl.chests) if (rng.chance(profile.clear)) { xp += xpEv.chest ?? 0; items.push(...c); }
  }
  return { xp, items: items.filter((i) => !i.curse) }; // cursed things: assume the hero spotted and left them
}

const avg = (d) => (d[0] + d[1]) / 2;

// Best gear from what was collected plus the starting kit.
function chooseGear(catalog, items, startIds) {
  const all = [...startIds.map((id) => ({ id, upgrade: 0 })), ...items];
  const of = (kind, slot) => all.filter((i) => { const e = catalog.get(i.id); return e?.kind === kind && (!slot || e.slot === slot); });
  const best = (list, score) => list.reduce((b, i) => (!b || score(i) > score(b) ? i : b), null);
  const scrolls = items.filter((i) => i.id === 'scroll-upgrade').length;
  const armorScore = (i) => (catalog.get(i.id).def.armor ?? 0) + i.upgrade;
  const weaponScore = (i) => avg(catalog.get(i.id).def.damage) + i.upgrade;
  const shield = best(of('shield'), armorScore);
  const oneH = best(of('weapon').filter((i) => catalog.get(i.id).hands !== 2), weaponScore);
  const twoH = best(of('weapon').filter((i) => catalog.get(i.id).hands === 2), weaponScore);
  // A shield counts at 0.75 a point of armor against a point of average damage.
  const oneScore = (oneH ? weaponScore(oneH) : 0) + (shield ? 0.75 * armorScore(shield) : 0);
  const useTwo = twoH && weaponScore(twoH) > oneScore;
  const weapon = useTwo ? twoH : oneH;
  const left = useTwo ? null : shield; // the light has its own slot (0.20.30)
  const light = best(of('light'), (i) => catalog.get(i.id).def.glow ?? 0);
  const rings = all.filter((i) => catalog.get(i.id)?.kind === 'ring').sort((a, b) => GOOD_JEWELRY.indexOf(b.id) - GOOD_JEWELRY.indexOf(a.id)).slice(0, 2);
  const amulet = all.filter((i) => catalog.get(i.id)?.kind === 'amulet').sort((a, b) => GOOD_JEWELRY.indexOf(b.id) - GOOD_JEWELRY.indexOf(a.id))[0] ?? null;
  return {
    weapon: weapon && { ...weapon, upgrade: weapon.upgrade + scrolls },
    left, light,
    body: best(of('armor', 'body'), armorScore),
    helmet: best(of('armor', 'helmet'), armorScore),
    boots: best(of('armor', 'boots'), armorScore),
    rings, amulet,
  };
}

// Sets the game's player up as this hero, on the boss floor. Returns a summary.
export function buildHero(game, data, tools, run, profileName, rng) {
  const profile = PROFILES[profileName];
  const { xp, items } = collect(data, tools, run, profile, rng);
  game.start({ preset: run.preset, mode: 'free', seed: run.seed });
  const dev = game.dev;
  const prog = data.progression;
  const p0 = game.getState().player;
  const startIds = [...Object.values(p0.equip).filter(Boolean).map((i) => i.id), ...p0.pack.map((i) => i.id)];
  const startPack = p0.pack.map((i) => i.id);
  dev.goToFloor(run.total);
  const state = game.getState();
  const p = state.player;
  // Level and perks: the game's own offers at each level (a path, then a perk: perk-pick.mjs).
  const level = tools.levelFor(prog, xp);
  p.perks = {};
  for (let l = 2; l <= level; l++) {
    const pick = pickPerk(prog, run.seed, l, p, tools.perkOffer);
    if (pick) p.perks[pick.id] = (p.perks[pick.id] ?? 0) + 1;
  }
  // Gear: empty everything, then wear the best.
  for (const slot of Object.keys(p.equip)) p.equip[slot] = null;
  p.pack = [];
  const gear = chooseGear(game.catalog, items, startIds);
  const wear = (i) => i && dev.give(i.id, { upgrade: i.upgrade ?? 0, wear: true });
  wear(gear.weapon); wear(gear.left); wear(gear.light); wear(gear.body); wear(gear.helmet); wear(gear.boots); wear(gear.amulet);
  for (const r of gear.rings) wear(r);
  // Pack: potions and wands kept (profile.keep of those found), plus the starting kit's.
  const found = [...startPack, ...items.map((i) => i.id)].filter((id) => PACK_ORDER.includes(id));
  const kept = found.filter(() => rng.chance(profile.keep)).sort((a, b) => PACK_ORDER.indexOf(a) - PACK_ORDER.indexOf(b));
  const room = data.config.inventory.backpackSize ?? 6;
  for (const id of kept.slice(0, room)) dev.give(id, { wear: false });
  dev.setLevel(level); // max HP with perks, full health, stats refreshed
  const st = p.stats;
  return {
    level, xp,
    perks: { ...p.perks },
    hp: p.maxHp,
    damage: `${st.damage[0] + st.upgrade}-${st.damage[1] + st.upgrade}`,
    avgDamage: avg(st.damage) + st.upgrade,
    armor: st.armor,
    weapon: gear.weapon?.id ?? 'none',
    left: gear.left?.id ?? '-',
    pack: p.pack.map((i) => i.id),
    healing: p.pack.filter((i) => i.id === 'potion-healing').length,
    fire: p.pack.filter((i) => /flame|fire/.test(i.id)).length,
  };
}
