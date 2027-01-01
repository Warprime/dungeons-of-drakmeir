// Dev tool (never shipped): how the bots spend a level-up, as a player would (perk plan phase 5).
// The card shows only the three paths first, so a bot picks the path it expects the most from (its
// best perks there that fit what it carries), without peeking at what each would offer; then it takes
// the best of the 3 perks that path offers. A perk's worth: its place in PERK_ORDER, zero when it
// can't help this bot (a sword perk with an axe in hand, Guardian with no shield, Dodge in plate,
// stealth perks for a bot that never sneaks). Claude's ordering, a starting point.

export const PERK_ORDER = ['tough', 'berserker', 'armor-training', 'dodge', 'second-wind', 'bloodthirsty', 'beastkin-bane', 'beast-slayer', 'undead-bane', 'bandit-bane',
  'giant-killer', 'piercing-blow', 'hardy', 'fire-hardened', 'alchemist', 'dual-wield', 'marksman', 'knife-fighter', 'poison-master', 'swordsman', 'axeman', 'fire-brand', 'maceman', 'spearmaster',
  'poison-resistance', 'trap-expert', 'survivor', 'fearsome', 'sneak-attack', 'detection', 'wand-mastery', 'attunement', 'mana-charge', 'shadow',
  'escape-artist', 'piercing-shot', 'keen-eyes', 'light-footed', 'scholar', 'lightbringer', 'pack-mule', 'strong',
  'elementalist', 'arcane-knowledge', 'treasure-hunter', 'shadow-walker', 'water-walker'];

const WEAPON_PERKS = { 'knife-fighter': 'dagger', swordsman: 'sword', axeman: 'axe', maceman: 'blunt', spearmaster: 'spear' };
const STEALTH = new Set(['sneak-attack', 'light-footed', 'shadow', 'shadow-walker']); // the bots don't sneak (Eric: a play style)
const RANGED = new Set(['sling', 'bow', 'crossbow']);

function carried(player) {
  return [...(player.pack ?? []), ...Object.values(player.equip ?? {}).filter(Boolean)].map((i) => i.id);
}

// What this perk is worth to this player now (0: no use).
export function perkWorth(id, player, order = PERK_ORDER) {
  const base = order.includes(id) ? order.length - order.indexOf(id) : 1;
  const s = player.stats ?? {};
  const ids = carried(player);
  if (WEAPON_PERKS[id]) return s.mainFamily === WEAPON_PERKS[id] || s.off?.family === WEAPON_PERKS[id] ? base + order.length : 0; // a fit: worth a lot
  if (STEALTH.has(id)) return 0;
  if (id === 'strong') return s.main ? 0 : base;
  if (id === 'hardy') return s.shield ? base : 0;
  if (id === 'dual-wield') return s.off ? base : 0;
  if (id === 'dodge') return ['half-plate', 'full-plate'].includes(player.equip?.body?.id) ? 0 : base;
  if (['marksman', 'piercing-shot'].includes(id)) return ids.some((i) => RANGED.has(i)) ? base : 0;
  if (['wand-mastery', 'attunement', 'mana-charge'].includes(id)) return ids.some((i) => /^(wand|staff)-/.test(i)) ? base : 0;
  return base;
}

// The path a player would pick: the most it can expect from that path's own perks (the best three
// still open, as an offer is three; perks at full rank are out).
// From 0.20.27 the path is the player's class, picked when the run starts (bots play a Warrior).
export function choosePathFor(prog, player, order = PERK_ORDER) {
  if (player.cls) return player.cls;
  let best = null;
  for (const path of prog.perks.paths) {
    const worths = Object.entries(prog.perks.list)
      .filter(([id, perk]) => perk.paths?.includes(path) && (player.perks?.[id] ?? 0) < perk.maxRank)
      .map(([id]) => perkWorth(id, player, order)).sort((a, b) => b - a).slice(0, 3);
    const expect = worths.reduce((a, b) => a + b, 0) / 3;
    if (!best || expect > best.expect) best = { path, expect };
  }
  return best?.path ?? null;
}

// { path, id } for this level, or null when nothing is left to take.
export function pickPerk(prog, seed, level, player, perkOffer, order = PERK_ORDER) {
  const path = choosePathFor(prog, player, order);
  if (!path) return null;
  let best = null;
  // From 0.20.30 every General perk not yet taken is on offer beside the class cards (one rank each).
  const generals = Object.entries(prog.perks.list).filter(([id, perk]) => perk.paths?.includes('general') && (player.perks?.[id] ?? 0) < perk.maxRank).map(([id]) => id);
  for (const id of [...perkOffer(prog, seed, level, player, path), ...generals]) {
    const want = perkWorth(id, player, order);
    if (!best || want > best.want) best = { path, id, want };
  }
  return best;
}

// A live game's level-up card: pick a path, then the perk, until no level-up is waiting.
export function spendPerks(state, prog, EventBus, perkOffer, order) {
  const p = state.player;
  while (p.pendingPerks) {
    const pick = pickPerk(prog, state.run.seed, p.level - p.pendingPerks + 1, p, perkOffer, order);
    const before = p.pendingPerks;
    if (pick) EventBus.emit('perk:choose', pick.id);
    if (!pick || p.pendingPerks === before) { p.pendingPerks = 0; break; } // nothing taken: give up
  }
}
