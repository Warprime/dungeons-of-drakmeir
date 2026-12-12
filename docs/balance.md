# Dungeons of Drakmeir — Balance v0.1 (starting values)

*2026-12-11. Claude picked these as a starting point at Eric's request. Everything here is meant to be tuned in playtests. In code, all of it lives in `/data/*.json`; nothing is hardcoded.*

---

## 1. Core formulas

| Formula | Rule |
|---|---|
| Damage dealt | Weapon roll (min–max) + weapon +N |
| Damage taken | Incoming damage − Armor, **minimum 1** |
| Hit chance | Always hits (no misses) |
| Critical hit | 10% base (dagger 25%); double damage + family effect (§3) |
| Light radius (tiles) | = total Glow, max 8 |
| Detection radius (tiles) | = total Glow × 2 + armor Noise, min 2 |
| With Glow 0 | You see adjacent tiles only, plus remembered map |

**Why detection is double light:** with a torch you see 4 tiles, but monsters notice you from 8. Carrying light means being seen first, and that's the trade-off the whole light system rests on.

**Viewport check:** the phone view is about 11 × 13 tiles, so roughly 5–6 tiles from the player to the edge. A torch (radius 4) lights most of the screen, and radius 8 lights all of it.

---

## 2. Player

| Value | Start |
|---|---|
| Health | 30 |
| Max Health potion | +5 max Health (rare) |
| Starting kit | Short Sword, Cloth Padding, Torch, 1 Healing potion |
| Natural regeneration | **None during a floor.** On taking the stairs down, recover 50% of missing Health (locked) |

**Why heal on the stairs:** with no hunger, regenerating over time would let players rest to full after every fight, so damage would never carry over. Healing only on the stairs keeps each floor tense, and recovery happens at a clear moment. It isn't a clock.

---

## 3. Weapons

### Critical hits (Eric, 2026-12-11)
- Base crit chance: **10%** (daggers: **25%**).
- A crit deals **double damage plus the weapon family's crit effect.**
- *Proposal:* **only the player crits.** Monster crits feel like the dice cheated. Bosses could be the exception.

### Weapon families
| Family | Crit effect | World interaction *(proposal)* |
|---|---|---|
| Sword | **Bleed:** 2 damage/turn for 3 turns | Bleed only works on flesh (not bone, metal, ooze, plant) |
| Dagger | **25% crit chance** | — |
| Axe | **Crit ignores Armor** | Double damage to wood and plants: chops doors, barricades, Treants |
| Spear | — | **Reach 2:** attacks 2 tiles away |
| Blunt (mace, hammer) | **Stun:** target skips its next turn | Double damage to bone: shatters skeletons |

### Melee weapons
| Weapon | Family | Hands | Damage |
|---|---|---|---|
| Dagger | Dagger | 1 | 2–4 |
| Short Sword | Sword | 1 | 3–5 |
| Longsword | Sword | 1 | 4–6 |
| Hand Axe | Axe | 1 | 3–6 |
| Battle Axe | Axe | 2 | 6–10 |
| Spear | Spear | 1 | 3–5 |
| Pike | Spear | 2 | 5–8 |
| Mace | Blunt | 1 | 4–6 |
| Warhammer | Blunt | 2 | 7–9 |
| Greatsword | Sword | 2 | 6–10 |

### Ranged weapons (all two-handed, so **no torch**)
| Weapon | Damage | Range | Rate | Special |
|---|---|---|---|---|
| Bow | 3–5 | 7 | Every turn | — |
| Crossbow | 6–9 | 8 | Fire, then **1 turn to reload** | **Piercing:** hits every target in a straight line |

A ranged character can't hold a light, so they depend on magic light, lit areas, or a partner light source. That's a built-in trade-off in dark dungeons.

Ammo: **TBD (Eric)**. See open questions.

**+N:** each upgrade adds +1 damage. Cap +3.

## 4. Armor and off-hand

| Item | Armor | Noise *(proposal)* |
|---|---|---|
| Cloth Padding | 1 | 0 |
| Leather | 2 | 0 |
| Chain | 3 | +1 |
| Breastplate | 4 | +1 |
| Half Plate | 5 | +2 |
| Full Plate | 6 | +3 |
| Shield (off-hand) | +1 | 0 |

- Small dungeons rarely drop anything above Chain or Breastplate.
- *Proposal:* **Noise adds to detection radius** (detection = Glow × 2 + Noise). Heavy armor protects you but gets you noticed, so there's a reason not to always wear the heaviest thing.

**+N:** each upgrade adds +1 Armor. Cap +3.

## 5. Light sources

| Source | Glow | Shape | Slot |
|---|---|---|---|
| Torch | 4 | Radial | Off-hand |
| Lantern | 5 | Cone (90°) | Off-hand |
| Magic item | +1 each | Radial | Any |
| Glow potion (drink) | Set to 8 | Radial | — (20 turns) |
| Glow potion (thrown) | 5 | Radial pool | — (30 turns) |
| Glowing Fungus | 2 | Radial | Terrain |
| Goblin Torchbearer | 4 | Radial | Carried; dropped on death and keeps burning |

## 6. Consumables

| Item | Drink | Throw |
|---|---|---|
| Healing | Heal 15 (always identified) | Heals target 15; **15 damage to undead** |
| Regeneration | +2 HP/turn for 10 turns | Same on the target; damage to undead |
| Glow | See §5 | See §5 |
| Upgrade scroll | +1 to one weapon or armor | — |

---

## 7. Monsters — The Black Warren

Damage below is before the player's Armor is subtracted.

| Monster | HP | Damage | Armor | Light | Behavior |
|---|---|---|---|---|---|
| Giant Rat | 4 | 1–3 | 0 | averse | Packs of 3–5 |
| Bat | 3 | 1–2 | 0 | averse | Erratic flight; flees bright light |
| Goblin | 8 | 2–4 | 0 | neutral | Basic melee (2 hits with the starting sword) |
| Goblin Torchbearer | 8 | 2–4 | 0 | carries-light | Torch drops and keeps burning (can ignite oil) |
| Goblin Slinger | 6 | 2–3 | 0 | neutral | Ranged, range 5 |
| Giant Spider | 10 | 3–5 | 1 | averse | Web shot: held 2 turns. Webs are flammable terrain |
| Bear | 20 | 6–9 | 1 | neutral | Starts asleep; wakes on noise or light. **Beats a starting player in a straight fight** (intended: avoid it, or use terrain) |

### Wandering monstrosity
**At most one per run**, chosen at random from this pool. Chance per floor: **25%** until one appears.

| Monster | HP | Damage | Armor | Special |
|---|---|---|---|---|
| Glass Ooze | 18 | 3–5 | 0 | Invisible in darkness; drops items it swallowed. Perfect for a darkness dungeon |
| Mimic | 16 | 4–7 | 2 | Disguised as a chest; a bite holds you for 1 turn |
| Gloomcrawler *(proposal: original name replacing the Carrion Crawler)* | 14 | 2–4 | 1 | Paralyzes for 2 turns |

### Boss — Troll (2×2, stays in its room)
| HP | Damage | Armor | Special |
|---|---|---|---|
| 36 | 5–9 | 1 | Regenerates 3 HP/turn. **Fire stops regeneration for 5 turns.** |

**Fight math** (player with Mace +1 and Chain armor, about 35 Health):
- **With fire:** 6 − 1 armor = 5 damage per turn, so about **7 turns**. The Troll deals about 7 − 3 = 4 per turn, about 28 total. That's tight, but survivable with a potion.
- **Without fire:** regeneration cuts the player's net damage to about 2 per turn, so about 18 turns and roughly 72 damage taken. **The player loses.** The fight is designed to teach fire.
- The boss room should contain fire sources: braziers, oil, torches.

**Bear math:** starting player (sword 4 − 1 = 3 per turn) needs about 7 turns and takes about 45 damage, which is more than 30 Health, so they lose. A mid-run player (Mace +1, Chain) needs 4 turns and takes about 18.

*Bear and Troll damage were raised by 1 when the armor tiers changed (Chain went from 2 to 3), to keep the fights where they were designed to be.* The bear goes from "avoid it" to "beatable" over the run.

---

## 8. Floors

| Value | Start |
|---|---|
| Floor size | 40 × 30 tiles |
| Monsters per floor | 6–10 (rises with depth) |
| Items per floor | 3–5 |
| Traps per floor | 2–4 |
| Set pieces (Flood Room / Gas Chamber) | 0–1 per floor; never on floor 1 |
