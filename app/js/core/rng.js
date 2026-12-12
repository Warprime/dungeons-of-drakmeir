// Seeded random numbers. ALL game randomness must come from here, never Math.random.
// Same seed = same dungeon, same loot, same results. Required for daily seeds,
// fair gold scoring, and server-side replay checks later.

// mulberry32: small, fast, good enough for games.
export function createRng(seed) {
  let state = seed >>> 0;

  const next = () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    int(min, max) { return min + Math.floor(next() * (max - min + 1)); },
    range([min, max]) { return this.int(min, max); },
    chance(p) { return next() < p; },
    pick(list) { return list[Math.floor(next() * list.length)]; },
    // list of { weight, ... } -> one entry, chosen proportionally to weight.
    weighted(list) {
      const total = list.reduce((sum, entry) => sum + entry.weight, 0);
      let roll = next() * total;
      for (const entry of list) {
        roll -= entry.weight;
        if (roll < 0) return entry;
      }
      return list[list.length - 1];
    },
    // Derive an independent stream (e.g. one per floor) so floors don't
    // depend on what happened on earlier floors.
    fork(label) { return createRng(hashString(`${state}:${label}`)); },
  };
}

// FNV-1a string hash -> 32-bit seed.
export function hashString(text) {
  let hash = 0x811C9DC5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// Daily seed: same for every player on the same UTC day, per dungeon.
export function dailySeed(dungeonId, date = new Date()) {
  const day = date.toISOString().slice(0, 10); // YYYY-MM-DD in UTC
  return hashString(`${dungeonId}:${day}`);
}
