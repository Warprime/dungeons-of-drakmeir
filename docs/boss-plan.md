# Boss Plan (approved by Eric 2026-12-13)

Goal: daily caves end with different bosses, and the boss shapes the whole dungeon (roster weights, extra homes, story and floor hints), not just the last room. Progress: `docs/status.md`. As-built details: `docs/creatures.md` §7.

## Two kinds of boss
- **Brute:** one big monster and its lair. Small monsters get a boss-only base (`bossBase`) so they reach roughly Troll level.
- **Court:** a weaker leader protected by a crowd. Kill the leader and the crowd routs or dies (Rat King rule).

## Pools (weights)
| Run water style | Pool |
|---|---|
| Dry / pools / streams | Troll 4, Ogre 4, Bear 4, Goblin Warlord 4, Brood Mother 4, Goblin Necromancer 1 |
| Flooded | Crocodile 4, Monstrous Gloomcrawler 1, The Blob 1 |

## Bosses (starting numbers, all in data)
| Boss | Kind | Stats as boss | Lair / fight | Counter |
|---|---|---|---|---|
| Troll Chieftain | Brute | 36 HP, 5–9, armor 1, regen 3 | Braziers, oil. **No boulder throw** (moved to Ogre) | Fire |
| Ogre | Brute | base 24 HP, 4–7, armor 2, no regen → 43 HP, 5–9 | Throws boulders | Pillars / line of sight |
| Bear, Lord of the Den | Brute | 36 HP, 8–11, armor 1 | Asleep in a dark den with prey bodies; slow to wake | Sneak attack; noise or light wakes it |
| Goblin Warlord | Court | bossBase → 24 HP, armor 4, Unyielding | Big camp with a drummer; the drum calls other camps | Kill the drummer; Warlord dies → goblins rout |
| Goblin Necromancer (rare) | Court | bossBase 12 HP, armor 0 → 22 HP; Necromancer trait (Death Bolt 1–2 ignoring armor, raises a body every 4 turns) | Bone pit, 6–8 bodies of common monsters (no trolls/ogres); as you enter, the bodies nearest him rise: 2 / 3 / 4 on a 3 / 5 / 8-floor run (Eric) | Burn bodies or rush; risen fall with it |
| Brood Mother | Court | bossBase 20 HP, 3–5, armor 1 → 36 HP, 4–6; web shot | Webbed cavern, 4–6 egg sacs, hatch from when you enter, 1 per 4 turns → Spiderling (new: 3 HP, 1–2) | Fire burns webs and sacs; she dies → spiderlings scatter |
| Crocodile (flooded) | Brute | base 22 HP, 5–8, armor 2 → ~40 HP, 6–10 | Flooded lair; hidden in deep water until it strikes; a bite drags you 1 tile toward water; slow on land | Fight on fords and dry ground |
| Monstrous Gloomcrawler (rare, flooded) | Brute | bossBase 20 HP, 3–5 → 36 HP, 4–6; paralysing bite | Carcass heap; smells bodies floor-wide; each body eaten heals and +2 max HP | Leave fewer bodies |
| The Blob (rare, flooded) | Court | Core 32 HP, 4–6, never moves | ~60% of lair floor is ooze cells (~25; 4 HP, 1–2); core adds a cell nearest you (never right next to you) every 2 turns, up to 35 cells (Eric: a size cap instead of light-bound); cells cut off from the core (straight-line neighbours) die; core dies → all die; loot visible inside | Cut a channel; oil flasks + fire (no fire spread through cells) |

## Dungeon shaping
Each boss entry carries roster weights, extra homes, and story / floor-hint lines. Warlord: more goblin camps, wolf riders. Bear: more wolves and animals. Necromancer: extra bodies (3–5 a floor), 1–2 masterless risen ("shamblers") wandering floors 2+ above. Gloomcrawler: extra bodies, more Gloomcrawlers. Blob: Glass Oozes wander more (wandering chance 0.4, Glass Ooze weight 2 vs 1 each for Mimic and Gloomcrawler: about twice as many). Brood Mother: more spider lairs, spiderlings on floors 2–3. Troll / Ogre: current mix plus giant hints. Crocodile: boss and hints only (no water roster yet).

## New item: Oil flask
Thrown like a rock (range 6, a turn); a 5-tile plus splash of oil-soaked floor; doesn't ignite itself. About 1 in 8 item drops; goblin camp chests 1–2.

## Deferred
Lizardmen / Frogmen and the Crocodile as a regular monster → swamp / jungle dungeon. Mimic hoard boss. The Dauzger (after caves are done).

## Phases (test after each)
1. ✅ Boss pools + daily pick, dungeon shaping, Troll/Ogre split, Crocodile (v0.18.0).
2. ✅ Brute lairs: Bear, Gloomcrawler (v0.18.1–0.18.2).
3. Court lairs: ✅ Goblin Warlord (v0.18.13), ✅ Brood Mother + Spiderling (v0.18.17), ✅ Goblin Necromancer (v0.19.1).
4. ✅ Oil flasks, ✅ the Blob (v0.19.1).
