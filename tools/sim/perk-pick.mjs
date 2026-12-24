// Dev tool (never shipped): how the bots spend level-ups. The card asks for a path (Warrior, Rogue,
// Magic), then a perk from that path's offer; a bot looks at every path's offer and takes the path
// holding the perk it wants most (PERK_ORDER), else the first perk offered.

export const PERK_ORDER = ['tough', 'berserker', 'armor-training', 'dodge', 'second-wind', 'bloodthirsty', 'beastkin-bane', 'beast-slayer', 'undead-bane', 'bandit-bane',
  'giant-killer', 'piercing-blow', 'hardy', 'fire-hardened', 'alchemist', 'dual-wield', 'marksman', 'knife-fighter', 'poison-master', 'swordsman', 'axeman', 'fire-brand', 'maceman', 'spearmaster',
  'poison-resistance', 'trap-expert', 'survivor', 'fearsome', 'sneak-attack', 'detection', 'wand-mastery', 'attunement', 'mana-charge', 'shadow',
  'escape-artist', 'piercing-shot', 'keen-eyes', 'light-footed', 'scholar', 'lightbringer', 'pack-mule', 'strong',
  'elementalist', 'arcane-knowledge', 'treasure-hunter', 'shadow-walker', 'water-walker'];

// { path, id } for this level, or null when nothing is left to take.
export function pickPerk(prog, seed, level, player, perkOffer, order = PERK_ORDER) {
  let best = null;
  for (const path of prog.perks.paths) {
    for (const id of perkOffer(prog, seed, level, player, path)) {
      const want = order.includes(id) ? order.indexOf(id) : order.length;
      if (!best || want < best.want) best = { path, id, want };
    }
  }
  return best;
}

// A live game's level-up card: pick a path, then the perk, until no level-up is waiting.
export function spendPerks(state, prog, EventBus, perkOffer, order) {
  const p = state.player;
  while (p.pendingPerks) {
    const pick = pickPerk(prog, state.run.seed, p.level - p.pendingPerks + 1, p, perkOffer, order);
    const before = p.pendingPerks;
    if (pick) { EventBus.emit('perk:path', pick.path); EventBus.emit('perk:choose', pick.id); }
    if (!pick || p.pendingPerks === before) { p.pendingPerks = 0; p.pendingPath = null; break; } // nothing taken: give up
  }
}
