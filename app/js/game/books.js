// Books (Eric 2026-12-31; docs/class-plan.md): a book teaches one rank of a perk from any class while
// you carry it. It takes a pack slot (that is its price); drop it and the rank goes. One rank on top
// of what you've learned, never past the perk's max; two copies don't add up. Level-up offers count
// only learned ranks (progression.js rankOf). Settings: progression.json perks.books.

import { createRng, hashString } from '../core/rng.js?v=0.20.35';

export const BOOK_PREFIX = 'book-';
export const bookId = (perkId) => `${BOOK_PREFIX}${perkId}`;

// Every perk a book can teach: class perks only (General ones are always on offer, one rank each: Eric
// 2026-12-31), not retired ones, nor books.exclude.
export function bookablePerks(prog) {
  const exclude = new Set(prog.perks.books?.exclude ?? []);
  const list = prog.perks.list;
  return Object.keys(list).filter((id) => !exclude.has(id) && !list[id].retired && !(list[id].paths ?? []).includes('general'));
}

// The run's books, from its seed (the same for every player on a daily): [{ floor, perk }].
// How many by run length (books.perRun), never on floor 1, at most one a floor, no perk twice.
export function planBooks(prog, seed, preset, totalFloors) {
  const b = prog.perks.books;
  if (!b) return [];
  const rng = createRng(hashString(`${seed}:books`));
  const floors = Array.from({ length: Math.max(0, totalFloors - 1) }, (_, i) => i + 2);
  const perks = bookablePerks(prog);
  const out = [];
  for (let n = rng.range(b.perRun[preset] ?? [0, 0]); n > 0 && floors.length && perks.length; n--) {
    const floor = floors.splice(rng.int(0, floors.length - 1), 1)[0];
    const perk = perks.splice(rng.int(0, perks.length - 1), 1)[0];
    out.push({ floor, perk });
  }
  return out.sort((x, y) => x.floor - y.floor);
}

// The perks the books in your pack teach (each once).
export function carriedBookPerks(player, catalog) {
  return [...new Set((player.pack ?? []).map((it) => catalog.get(it.id)?.perk).filter(Boolean))];
}

// Learned ranks plus one for each carried book, up to each perk's max.
export function ranksWithBooks(player, prog, bookPerks) {
  const ranks = { ...(player.perks ?? {}) };
  for (const id of bookPerks) {
    const max = prog.perks.list[id]?.maxRank ?? 1;
    ranks[id] = Math.min(max, (ranks[id] ?? 0) + 1);
  }
  return ranks;
}
