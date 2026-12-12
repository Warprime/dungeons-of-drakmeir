# Dungeons of Drakmeir — Creature, Hazard and Trap Catalog

*Version 0.1 · 2026-12-11*
*This is a catalog, not a launch roster. No stats here; all balance values are **TBD (Eric)**. Items marked **(proposal)** are Claude's suggestions for Eric to accept or cut.*

---

## 1. Threat Tiers

| Tier | Moves? | Acts? | Examples |
|---|---|---|---|
| **Monster** | Yes | Yes | Goblin, Skeleton, Wolf |
| **Hazard** | No | Yes | Dart Flower, Death Vine, Spore Cap |
| **Trap** | No | When triggered | Fire vent, pit, gas vent |
| **Terrain** | No | No (passive) | Rotting Blight, Glowing Fungus |
| **Boss** | Room only | Yes | Bone Dragon, Hydra |

Monsters and the player share one data structure, so a monster can later be made playable for drinkable Polymorph (deferred).

---

## 2. Tags (every creature)

| Tag | Values | What it plugs into |
|---|---|---|
| `family` | see §3 | Default tags |
| `material` | flesh, bone, plant, metal, stone, ooze | Interaction table |
| `light` | neutral, averse, seeking, light-bound, light-killer, carries-light | Light system |
| `element` | none, fire, cold, lightning, water | Resistances, immunities |
| `polymorphable` | yes / no | Polymorph potion |
| `healing` | normal / harmed | Healing and Regeneration potions |
| `size` | 1×1 (all non-bosses) · 2×2 / 3×3 (bosses only) | Renderer, boss rooms |
| `tier` | monster, hazard, boss | §1 |
| `disguised` | yes / no | Mimics, doppelgangers |

---

## 3. Families

Defaults can be overridden per creature.

| Family | Material | Light (default) | Polymorph | Healing | Systemic hook |
|---|---|---|---|---|---|
| **Animals** | flesh | varies | yes | normal | Bats are light-averse; wolves track you in darkness |
| **Insects** | flesh | seeking | yes | normal | Swarm toward light: torches attract them |
| **Beastkin** | flesh | carries-light | yes | normal | Goblins carry torches, which reveal them *and* light the room around you |
| **Undead** | bone / flesh | averse | **no** | **harmed** | Fire stops regeneration (Tomb rule); healing hurts them |
| **Giants** | flesh | neutral | yes | normal | Trolls regenerate unless burned (proposal) |
| **Drakes** | flesh | neutral | yes | normal | Element affinity per type; most are bosses |
| **Horrors** | varies | varies | yes | normal | **Gaze attacks need light:** douse your torch against a Basilisk or Medusa (proposal) |
| **Constructs** | metal / stone | neutral | **no** | n/a | Lightning arcs through metal; Animated Armor conducts |
| **Slimes** | ooze | varies | **no** | normal | Fire burns them; cold freezes them solid (a temporary block or bridge) (proposal) |
| **Infernals** | flesh | carries-light (they glow) | yes | normal | Fire-immune; water hurts them (proposal) |
| **Plants** | plant | varies | no | normal | Flammable; many are hazards |

### Family rosters (Eric's list, names fixed)

**Animals:** Bat, Rat, Wolf, Snake, Bear, Crocodile, Boar, Tiger
**Insects:** Spider, Scorpion, Centipede, Wasp, Grub
**Beastkin:** Goblin, Hobgoblin, Ratman, Gnoll, Lizardman, Dragonkin, Wolfkin, Goatman
**Undead:** Skeleton, Zombie, Ghoul, Wight, Wraith, Abomination, Lich
**Giants:** Ogre, Troll, Cyclops, Ettin, Giant · *bosses:* Titan, Colossus, Juggernaut
**Drakes:** Drake, Wyvern · *bosses:* Dragon, Hydra, Sea Serpent
**Horrors:** Manticore, Chimera, Basilisk, Medusa, Gazer, Deep One · *bosses:* Kraken, Leviathan
**Constructs:** Golem, Elemental, Animated Armor, Flying Weapon
**Slimes:** Slime, Ooze, Mimic, Doppelganger, + one original cube-style ooze (§6)
**Infernals:** Imp, Devil, Demon, Abyssal, Soul Eater, Incubus, Succubus
**Plants (monsters):** Treant, Fungalman, Dryad, Bramble Horror

### Name fixes
| Original | Use | Reason |
|---|---|---|
| Gollum | **Golem** | Gollum is Tolkien's character |
| Ent | **Treant** (or original) | Tolkien estate; D&D switched to Treant for this reason |
| Carrion Crawler | **Rename** (original needed) | Kept out of WotC's open license |
| Beholder | **Gazer** ✔ | Already handled |
| Gelatinous Cube | **Original replacement** (§6) | Eric's call: make our own |
| Whight / Baskalisk | Wight / Basilisk | Spelling |
| Kelpie | Move to Horrors / water | Folklore water-horse, not a plant |

*Not legal advice. When in doubt, use an original name.*

---

## 4. Hazards and Terrain

| Name | Tier | Material | Behavior |
|---|---|---|---|
| Dart Flower | Hazard | plant | Shoots at targets in line of sight |
| Death Vine | Hazard | plant | Grabs and holds adjacent targets |
| Spore Cap | Hazard | plant | Bursts when stepped on or burned (gas cloud) |
| Corpse Eater Plant | Hazard | plant | Devours corpses nearby; *proposal: stops Necromancer revives* |
| Glowing Fungus | Terrain | plant | **Natural light source**; light-seeking monsters gather around it |
| Rotting Blight | Terrain | plant | Passive (effect TBD). Must not spread on its own (no clocks) |

All plants are flammable, so fire clears them.

---

## 5. Traps (proposal)

### Trap rules (proposal)
- Traps are **hidden in darkness** and **revealed by bright light** (high glow). This ties traps to the light system.
- Traps affect **monsters too**. Luring a monster onto a trap is a valid strategy.
- Every trap uses the interaction table where it can.

| Trap | Trigger | Effect | Systemic hook |
|---|---|---|---|
| Fire Vent | Pressure plate | Burst of fire | Ignites grass, doors, gas |
| Gas Vent | Pressure plate | Cloud of flammable gas | **Explodes on contact with fire** |
| Flood Gate | Lever / plate | Releases water into the room | Puts out fires; sets up lightning |
| Frost Rune | Step | Freezes the area | Freezes water; brittle tiles |
| Shock Rune | Step | Lightning burst | Chains through water and metal |
| Darkness Rune | Step | Snuffs all light in a radius | Light-bound monsters vanish |
| Pit | Step | Fall damage, stuck for a few turns | — |
| Collapsing Floor | Step | Drop to the next floor | Skips a floor (and its loot) |
| Spike Floor | Step | Damage | — |
| Dart Trap | Pressure plate | Ranged damage | — |
| Net | Step | Held for a few turns | Fire burns the net (and you) |
| Rockfall | Step / tripwire | Damage + leaves rubble | Rubble blocks paths |
| Alarm Gong | Step / noise | Wakes monsters in range | — |
| Summoning Circle | Step | Summons the dungeon's minions | — |

---

## 6. Originals (proposal)

Original creatures make Drakmeir its own. These are starting points only.

| Name | Family | Idea |
|---|---|---|
| **Glass Ooze** | Slimes | Our cube replacement. Fully transparent: you can see the items it has swallowed inside it. **Invisible in darkness, visible in light** (light-bound). Kill it and it drops everything it ate. |
| **Lantern Eater** | Horrors | Light-killer that targets your light source specifically: it steals your torch rather than hurting you. |
| **Wick** | Constructs | Living candle. Lights the room when it's alive; when killed, the area goes dark. |
| *(Eric's originals)* | | |

---

## 7. Bosses

### Boss rules
- Bosses are the **final creature of a dungeon** (the Act 3 finale).
- **Multi-tile** (2×2 or 3×3) and **bound to their room.** They never leave it, so no large-creature pathing is needed.
- Each boss room is a set piece built around the dungeon's rule and the interaction table (braziers, water pools, bridges, pillars).

### Undead bosses
| Boss | Notes |
|---|---|
| Tomb Lord | (Eric) |
| Corpse Golem | (Eric) |
| Bone Hydra | (Eric) |
| Bone Dragon | (Eric) |
| Zagon (zombie dragon) | (Eric) |
| Avatar of Death | (Eric) |
| Lich | Moved up from regular undead (proposal) |

### Other element bosses (proposal)
| Element | Boss candidates |
|---|---|
| Fire | Dragon, Fire Elemental Lord, Demon |
| Ice | Frost Giant, Ice Wyrm |
| Water | Hydra, Kraken (body off-screen; tentacles as separate tiles in the room), Sea Serpent |
| Nature | Elder Treant, Bramble Horror (boss scale) |

---

## 8. Deferred
- Drinkable Polymorph (needs every creature to be playable).
- Multi-tile non-boss creatures.
- Families beyond the launch elements: Madness, Abyssal, Nightmare, Void.
