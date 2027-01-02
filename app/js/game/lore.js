// Dungeon stories: a seeded phrase grammar (data/lore.json), so every run gets a short tale
// (name, history, threat) and a daily seed gives everyone the same one. Nothing is AI-written:
// every phrase is hand-written data, combined by these rules.
//
// Text syntax in lore.json:
//   #symbol#      a random entry from that list (lists can contain more #symbols#)
//   #symbol.cap#  the same, with a capital first letter
//   {var}         a value fixed for the whole tale: {dungeon} {Dungeon} {camp} {Camp} {kingdom} {war} {boss} {bossTitle}
//                 {he} {him} {his} ({He} {Him} {His} to start a sentence) {wyrm} {wyrmTitle}
//   @name         a fresh fortune hunter's name (Eric's Human names);  @place  a fresh place name

import { createRng, hashString } from '../core/rng.js?v=0.20.38';
import { generateName } from './names.js?v=0.20.38';
import { promote } from './promotion.js?v=0.20.38';
import { waterStyle } from './water-plan.js?v=0.20.38';
import { runVariant } from './run-variant.js?v=0.20.38';

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function makeExpander(rng, lore, names, vars) {
  const human = { id: 'villager', faction: 'villagers' };
  const humanNames = { ...names, byMonster: { villager: 'human' } };
  const place = () => {
    const p = lore.places;
    return rng.pick(p.first) + rng.pick(p.second);
  };
  const expand = (text, depth = 0) => {
    if (depth > 12) return text;
    let out = text.replace(/#(\w+)(\.cap)?#/g, (_, sym, c) => {
      const list = lore.symbols[sym];
      if (!list?.length) return `[${sym}]`;
      const picked = expand(rng.pick(list), depth + 1);
      return c ? cap(picked) : picked;
    });
    out = out.replace(/\{(\w+)\}/g, (whole, v) => (v in vars ? vars[v] : whole));
    out = out.replace(/@name/g, () => generateName(rng, humanNames, human) ?? 'someone');
    out = out.replace(/@place/g, place);
    return out;
  };
  return { expand, place };
}

// The boss this seed will have (promotion.js rolls it on the last floor with this same stream).
function foretellBoss(ctx, dungeon, seed, totalFloors) {
  const setup = dungeon.boss;
  const own = ctx.monsters.find((m) => m.id === setup.monster);
  const def = setup.bossBase ? { ...own, ...setup.bossBase } : own; // boss-only stats (bosses.json)
  const dummy = { type: def.id, x: 0, y: 0, boss: true };
  promote(ctx, dummy, def, setup.tier ?? 'boss', createRng(hashString(`${seed}:promote:${totalFloors}`)), setup.bossTrait ?? null, totalFloors);
  // A boss that goes by its name alone (names.json titles.nameOnly) gets its lore epithet there instead.
  return { def, name: dummy.promo?.name ?? def.name, title: dummy.promo?.title || ctx.names?.titles?.nameOnly?.[def.id] || def.name };
}

// The story data for a dungeon: its kind (cavern, mine...), the words for this run's water style
// (flooded, streams, dry...) and any per-dungeon overrides on top.
function loreFor(lore, dungeon, seed) {
  const kind = lore.kinds[dungeon.kind] ?? lore.kinds.cavern;
  const wet = kind.water?.[waterStyle(dungeon.water, seed)] ?? {};
  const kv = kind.variants?.[runVariant(dungeon, seed)] ?? {}; // the Keep: garrisoned or collapsed
  const own = lore.dungeons?.[dungeon.id] ?? {};
  return {
    names: own.names ?? wet.names ?? kv.names ?? kind.names,
    history: own.history ?? kv.history ?? kind.history,
    waterHistory: own.history ? null : wet.history,
    waterHistoryChance: wet.historyChance ?? 0,
    symbols: { ...lore.symbols, ...(kind.symbols ?? {}), ...(kv.symbols ?? {}), ...(wet.symbols ?? {}), ...(own.symbols ?? {}) },
  };
}

// The dungeon's name for this seed: a fixed "name" in the dungeon file wins, otherwise it is
// rolled from the kind's name list (own stream, so the story can change without renaming it).
export function dungeonName(data, dungeon, seed) {
  if (dungeon.name) return dungeon.name;
  const d = loreFor(data.lore, dungeon, seed);
  const rng = createRng(hashString(`${seed}:name`));
  const ex = makeExpander(rng, { ...data.lore, symbols: d.symbols }, data.names, {});
  return ex.expand(rng.pick(d.names));
}

// "The Black Warren" reads "the Black Warren" mid-sentence; "Garric's Delve" stays as it is.
const midSentence = (name) => name.replace(/^The /, 'the ');

// data: { lore, names, monsters, promotions, factions }. Returns { name, history, threat }.
export function tellTale(data, dungeon, seed, totalFloors) {
  const lore = data.lore;
  const d = loreFor(lore, dungeon, seed);
  const name = dungeonName(data, dungeon, seed);
  const rng = createRng(hashString(`${seed}:lore`));
  const vars = { dungeon: midSentence(name), Dungeon: cap(name) };
  const ex = makeExpander(rng, { ...lore, symbols: d.symbols }, data.names, vars);
  // The rumours come from a fortune hunters' camp at one of the city's gates (docs/world.md).
  vars.camp = ex.expand(rng.pick(lore.world.camps));
  vars.Camp = cap(vars.camp);
  vars.wyrm = lore.world.wyrm.name;
  vars.wyrmTitle = lore.world.wyrm.title;
  vars.kingdom = ex.expand('#kingdomName#');
  vars.Kingdom = cap(vars.kingdom); // 'the Thrane Marches' starting a sentence
  vars.war = ex.expand('#war#');

  const boss = foretellBoss({ monsters: data.monsters, names: data.names, promotions: data.promotions, factions: data.factions }, dungeon, seed, totalFloors);
  const style = lore.bossStyle.byMonster?.[boss.def.id] ?? lore.bossStyle.byFaction?.[boss.def.faction] ?? lore.bossStyle.default;
  // bossTitle always carries its 'the' (names.json titles: some have it, 'the Stone-Eyed', most don't, 'Crypt Lord'),
  // so lore lines write '{boss}, {bossTitle}' and never 'the the'.
  const bossTitle = /^the /i.test(boss.title) ? boss.title : `the ${boss.title}`;
  // {boss} mid-sentence ('Kill the Quiet Dark'), {Boss} to start one ('The Quiet Dark sends...').
  Object.assign(vars, { boss: midSentence(boss.name), Boss: cap(boss.name), bossTitle }, lore.pronouns[boss.def.id] ?? lore.pronouns.default);
  Object.assign(vars, { He: cap(vars.he), Him: cap(vars.him), His: cap(vars.his) }); // a sentence that starts with one

  const histories = d.waterHistory && rng.chance(d.waterHistoryChance) ? d.waterHistory : d.history;
  const history = ex.expand(rng.pick(histories));

  // Clues: rumours about two or three of the dungeon's monsters, picked by how common they are.
  const pool = dungeon.activeRoster.filter((r) => lore.clues[r.id]).map((r) => ({ id: r.id, weight: r.weight }));
  const clues = [];
  const count = rng.range(lore.clueCount);
  while (clues.length < count && pool.length) {
    const pick = rng.weighted(pool);
    pool.splice(pool.indexOf(pick), 1);
    clues.push(ex.expand(rng.pick(lore.clues[pick.id])));
  }
  const bossLines = lore.bossLines[style];
  const hints = lore.bossHints[dungeon.boss?.id] ?? lore.bossHints[boss.def.id]; // by boss (goblin-necromancer), else by monster
  const hint = hints ? ` ${ex.expand(rng.pick(hints))}` : '';
  // Now and then, a sighting of the Wyrm at the heart of the city.
  const sighting = rng.chance(lore.world.sightingChance) ? [ex.expand(rng.pick(lore.world.sightings))] : [];
  const threat = [ex.expand(rng.pick(lore.threatOpen)), ...clues, ...sighting, ex.expand(rng.pick(bossLines)) + hint].join(' ');
  return { name, history, threat };
}
