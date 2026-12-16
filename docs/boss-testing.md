# Boss testing (2026-12-15)

Eric's worry: a player might not be strong enough by the time they reach the boss, especially on a Short run (boss on
floor 3) compared with floor 7+. Bosses don't scale with depth: the same boss has the same stats on floor 3 and floor 8
(plus random promotion traits). What changes is the hero.

## Tools (dev only, never shipped)
- `node tools/check_power.mjs [--seeds 100] [--preset short] [--dungeon test-mine]`: phase 1. Builds every floor of many
  seeds with the game's code and makes a weak / typical / strong hero from what was there.
- `node tools/boss_fights.mjs [boss,boss] [--preset short] [--seeds 30] [--profiles typical] [--tactics potions] [--log 5] [--traits]`:
  phase 2. Puts that hero at the lair door (the rest of the floor cleared; the lair and its court stay) and plays the fight
  with a scripted fighter, using the game's own commands.
- Shared code in `tools/sim/` (`load.mjs`, `hero.mjs` for profiles and gear rules, `fighter.mjs` for the bot).

## How the hero is built (sim assumptions, not game balance)
| Profile | Share of each floor's kills, items and chests | Potions left at the boss |
|---|---|---|
| weak | 50% | 25% |
| typical | 75% | 50% |
| strong | 100% | 75% |

- **XP:** kills plus new floors and chests. Homes cleared and traps disarmed are left out, which undercounts a little.
- **Perks:** the game's own seeded offers, picked in the order Strong, Tough, Protection, Bloodthirsty, Alchemist.
- **Gear:** the best weapon (one-hander plus shield, or two-hander), the best armor in each slot, the upgrade scrolls on the weapon, and rings and amulets. Cursed items are left behind.
- **On arrival:** full health. No wandering monster follows the hero into the lair.

**Bot tactics:**
- **melee:** fights only and never drinks.
- **potions:** drinks Healing below 35% health.
- **items:** like potions, but first throws each Flame potion and zaps each wand once at the boss from 2–5 squares, while nothing is next to the hero.

**How the bot moves:** it fights whatever is next to it (the boss first), otherwise walks to the nearest aware court member within 6 squares, otherwise to the boss. If the boss can't be reached (a Crocodile in deep water), it waits at the closest dry square.

## Phase 1: hero on arriving at the boss (Black Warren, 100 seeds, median)
| Run | weak | typical | strong |
|---|---|---|---|
| Short (floor 3) | L4, 44 HP, 6 dmg, 3 armor, 0 potions | L5, 48 HP, 7 dmg, 4 armor, 1 potion | L5, 52 HP, 8 dmg, 5 armor, 2 potions |
| Standard (floor 5) | L5, 52 HP, 8.5 dmg, 5 armor, 1 | L6, 60 HP, 10 dmg, 6 armor, 1 | L7, 64 HP, 10 dmg, 7 armor, 3 |
| Long (floor 8) | L7, 60 HP, 10 dmg, 7 armor, 1 | L8, 70 HP, 11 dmg, 8 armor, 2 | L10, 78 HP, 12 dmg, 9 armor, 5 |

(dmg = average damage a hit.)

## Phase 2: win rates, typical hero with potions (30 seeds per cell; Black Warren / Test Mine)
| Boss | Short (floor 3) | Standard (floor 5) | Long (floor 8) |
|---|---|---|---|
| Troll | 100 / 90 | 100 / 100 | 100 / 100 |
| Ogre | 93 / 90 | 97 / 100 | 100 / 100 |
| Bear | 100 / 100 | 100 / 100 | 100 / 100 |
| Goblin Warlord | 63 / 37 | 93 / 97 | 100 / 100 |
| Brood Mother | 70 / 57 | 93 / 90 | 100 / 97 |
| Crocodile | 87 / 67 | 100 / 87 | 100 / 93 |
| Monstrous Gloomcrawler | 93 / 77 | 100 / 100 | 100 / 100 |

Weak hero on a Short run (with potions):

| Boss | Black Warren | Test Mine |
|---|---|---|
| Troll | 80% | 80% |
| Ogre | 87% | 73% |
| Bear | 97% | 93% |
| Goblin Warlord | 33% | 7% |
| Brood Mother | 40% | 30% |
| Crocodile | 50% | 43% |
| Gloomcrawler | 70% | 57% |

Full tables: run `boss_fights.mjs`, which takes about 10 minutes per dungeon at 30 seeds.

## What it says
1. **Short runs aren't too hard. The Goblin Warlord is the exception, and the Brood Mother is close.**
   - A typical hero beats the Troll, Ogre and Bear about 90–100% of the time on floor 3.
   - The Warlord's court (8–11 goblins) beats a weak hero most of the time. In the Test Mine a typical hero wins only 37%.
2. **Long runs are too easy.** From floor 5 on, almost every boss loses 90–100% of the time, and from floor 8 the hero rarely drops below 60–80% health. The bosses stay the same strength while the hero doubles in strength.
3. **Fire and wands barely matter.** The items tactic is within a few points of potions. A hero rarely carries much fire (median 0–1).
4. **Riskiest boss traits:**
   - Crocodile with Life Drain: about 40% of those fights lost.
   - Brood Mother with Armored, Sneaky or Regenerating.
   - The Warlord's Unyielding is fixed, so it shows up in every Warlord fight.

## Limits of the bot
It doesn't retreat to a corridor, use doors, kite, or sneak with a dagger. A careful player does better against
courts (Warlord, Brood Mother) than the bot. It also arrives at full health and never fights a wandering monster at the
lair. The profiles' shares are guesses: Eric's own runs (level and gear on reaching the boss) would calibrate them.

## Options (Eric's call; no numbers chosen)
- **Scale bosses by run length or boss floor:** HP and damage per floor, or a multiplier per run length in `bosses.json`.
  This is the direct fix for Long runs.
- **Short-run courts:** a smaller Warlord court on floor 3, or a court that grows with the floor.
- **Leave Short as it is:** most bosses there are a fair check, and the Warlord's court is the hardest.

## Phase 3 (Eric plays): arena setups for the hard cases
| Run | Boss | Hero | Check |
|---|---|---|---|
| Short | Goblin Warlord | level 4, Short Sword + Shield, cloth padding, 1 Healing Potion | Can you pull the court through a corridor? Does the drum feel fair? |
| Short | Brood Mother | level 5, Longsword, Leather, 1 Healing | Webs plus Giant Spiders |
| Short | Crocodile (try the Life Drain trait) | level 5, Mace + Shield, Leather | Does it come out to you? Does the drag feel fair? |
| Long | any boss | level 8, Battle Axe, Chain, Leather Cap, 2 Healing | Does it feel like a final boss, or a speed bump? |

## Changes made (Eric 2026-12-15)
- **Depth bonus** (`promotions.json` `depth`, `promotion.js` `depthBonus`): champions, uniques and bosses get +0.2 for each
  floor below floor 3, up to +1.0. The bonus is added to the tier's health and damage multipliers (a boss's ×1.8 becomes ×2.8 on
  floor 8), not multiplied on top of them, and it adds no traits.
- **Warlord court** (`bosses.json` court `sizeByFloor` [[3, 0.5], [5, 1]], `floor-court.js` `courtShare`): half the
  court on floor 3 (3–7 goblins instead of 8–11), all of it from floor 5. The Drummer always comes (`always`).
- **Draining** heals a set 2 HP for each hit that draws blood, never more than the hit did. It used to heal half the damage.
- Healing potions stay as they are: about 0.7 a floor (Eric: they'll get rarer as more potion types are added).

## After the changes (typical hero with potions; Black Warren / Test Mine)
| Boss | Short (floor 3) | Standard (floor 5) | Long (floor 8) |
|---|---|---|---|
| Troll | 100 / 90 | 100 / 90 | 97 / 87 |
| Ogre | 93 / 93 | 93 / 93 | 83 / 90 |
| Bear | 100 / 100 | 100 / 100 | 97 / 90 |
| Goblin Warlord | 90 / 87 | 87 / 77 | 90 / 87 |
| Brood Mother | 70 / 57 | 73 / 77 | 80 / 70 |
| Crocodile | 87 / 70 | 90 / 83 | 80 / 70 |
| Monstrous Gloomcrawler | 93 / 77 | 90 / 87 | 80 / 73 |

A weak hero now wins 27–87% on floor 8 (it was 87–100%). Every run length is now about as hard as a Short run. The Bear
is still the easiest boss, and the Brood Mother the hardest.

## The Blob (v0.19.1)
The sim hero fights whatever is next to it, so against the Blob it works from the edge. `SIM_BLOB_CUT=1 node tools/boss_fights.mjs blob` makes it cut straight in to the core instead (worse: typical 43-60% on 3-floor runs). Final numbers (cells 1-2, no new cell right next to you), 3-floor runs: weak 40-60%, typical 73-87%, strong 73-90%.
