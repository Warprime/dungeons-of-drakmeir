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
| `knockback` | pushable / immune | Blunt weapons. Immune by default: plants, giants, elementals, ghosts, slimes, Large/boss, shield carriers |
| `habitats` | land (default), water, … | **Placement rule (Eric, 2026-12-12): never place a monster somewhere it wouldn't naturally be found.** Monsters only spawn, and only wander idly, on terrain matching a habitat. Water tiles (including wet floor) are `water`. Bats fly, so they have land + water. Future aquatic monsters get `water` only; lava, ice, etc. become new habitats. A hunting monster can still chase you through water, unless it has `staysInHabitat` (Giant Spider: won't follow you into water, so a pool is an escape, though it can still web you from the shore) |
| `tier` (display) | tough · boss | **Readability rule (Eric, 2026-12-12):** tough monsters (Bear, Glass Ooze, Mimic, Gloomcrawler) and bosses get a pale gold outline around their letter (bosses: orange-gold), so they differ from common monsters by shape, not just colour. Big dangerous things use capital letters (Bear `B` vs bat `b`; a future Red Dragon is a capital `D`) |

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

## 3b. Monsters vs monsters (built 2026-12-13)
Data in `monsters.json` (see `app/js/game/hunting.js`). Starting values:
- **Giant Spider** hunts rats, bats and goblins within 5 tiles in line of sight, in any light (it senses vibration). Anything caught in a web within 10 tiles calls it.
- **Goblins** hunt rats and bats only when below 60% health, to eat and heal (Eric).
- **Bear** (awake) mauls whatever is next to it.
- **Everything fights back** against a monster that hurt it (chases it up to 6 tiles).
- **Feeding:** after a kill, the killer eats for 3 turns (spider heals 1/turn, goblins 2/turn). It won't chase you while eating, but still bites if you're next to it.
- You see a fight if either side is in view. A kill out of sight within 8 tiles: "Something shrieks in the dark."
- Kills by monsters give you nothing; carried torches drop.
- Hunting goes for the nearer target: prey or you.
- Chain reactions are possible: a spider attacks goblins, the goblins kill it, then a wounded goblin eats a rat to heal.

**Webs (2026-12-13):** a web holds whoever walks into it for 3 turns (monsters and you alike), then tears when they break free, so each web catches one creature. Giant Spiders walk through webs. Giant Spider is now 8 HP, armour 0 (Eric: the webs already make it scary).

**Throw Rock (2026-12-13):** always available (fourth button; it becomes Descend on the stairs). Costs a turn. Monsters within 6 tiles of where it lands that aren't already after you come to look, and sleepers wake (the Bear too). A rock that hits a monster only makes it notice you. The aim preview highlights visible monsters that will hear it. Rocks also set off traps they land on.

**Bodies and scavenging (2026-12-13):**
- Dead things leave a body where they fell: the creature's letter lying on its side, in bone grey. No body for slimes (Glass Ooze, Mimic), things that fell through a sinkhole, or kills eaten on the spot.
- Each floor starts with 2–4 bodies already lying about (rat, bat, goblin, spider), so the place feels lived in, and the Gloomcrawler has something to find.
- **Diet** (`monsters.json` "diet") decides what a monster eats, alive or dead. **eatsCorpses**: "wounded" means it goes for a body it can see only below 60% health; "always" means a scavenger.
- **Gloomcrawler = scavenger, not a predator.** It smells bodies up to 12 tiles away, through walls, walks to them and eats for 4 turns (+2 HP/turn). It attacks only something living right next to it (you included), or whatever attacked it. Hurt it and it hunts you like anything else.
- A predator that kills its food eats it on the spot (no body). Otherwise the body stays for others.
- Behaviour tracking sheet: "Drakmeir — Monster Behaviour" in Eric's Google Drive folder "Dungeon Game", generated from the JSON with `tools/export_behaviour.py`.

## 3c. Behaviour system v2 (built 2026-12-13)
Data: `app/data/factions.json` (stances, size classes, faction grid, ranges) and per-monster fields in `monsters.json`. Code: `app/js/game/behaviour.js` (stances, perception, leaders) and `monster-ai.js` (decisions).

**Stances (fixed list):** Hunts · Hunts when wounded · Attacks if next to it · Ambush · Ignores · Avoids · Flees · Defends. Everything also fights back.

**Decision order (highest first):** status effect (fear) > leader's orders > morale > the monster's own exceptions > faction grid > size default.
- **Size defaults:** hunters only hunt things their size or smaller; things flee bigger hunters. Never affects how anything treats the player. Size classes: tiny, small, medium, large, huge, gargantuan. Footprint is separate: everything is 1×1 except Giants (2×2) and Dragons (3×3) when they arrive.
- **Factions:** Vermin, Beastkin, Insects, Beasts, Slimes, Horrors, Giants, and the Player. Grid in factions.json; monster exceptions by monster id, faction, or "*" (everything else).

**Per-monster fields:** faction, sizeClass, size (footprint), movement (walk/fly; swim/burrow/phase later), habitats, senses (sight, smell, vibration; hearing via noise), stances (exceptions), group (leader: recruits, recruitRadius, leash, onDeath rout + routTurns), morale (breakAt, breakChance), diet, eatsCorpses, feed, death (body; rises/splits/bursts later).

**Leaders (Eric):** orders are absolute; only fear (magic, abilities) breaks them. Followers fight what the leader fights, otherwise stay within its leash. When the leader dies its followers rout (fear) for routTurns.

**Rats:** Rat (1 HP, flees everything, nibbles bodies), Giant Rat, and the rare **Rat King** (14 HP, `R`, tough): never on floor 1, at most one per floor, arrives with 4–6 rats, and recruits any rat or giant rat within 8.

**Goblins:** each hit that leaves them at half health or less gives a 50% chance to break and run (Eric, v0.8.2); defend each other.

**Troll:** a normal 1-tile monster (large, regenerates). The Black Warren's boss setup (monster, lair, room-bound, promoted to boss, §3d) lives in the dungeon file's `boss` block, so other dungeons can use Trolls as ordinary monsters.

**Combined creatures (planned, Eric):** rider and mount share health; at a threshold the weaker dies and drops a body, and the survivor continues alone.

**Flyers** pass over floor traps and webs in the open; a web next to a wall catches them (v0.8.1).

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

## 5. Traps

### Built in Phase 5b-1 (Black Warren)
Snare, Spiked pit, Tripwire, Swinging log (Made); Loose ceiling (rockfall), Sinkhole (Natural). Numbers: `docs/balance.md` §9.
- **Hidden until revealed.** Bright light reveals made traps (a lantern next to it, not a torch); natural traps show their tell (cracks, sagging floor) in any light. Grey Dark Vision never reveals traps.
- **Search** (the Wait button) reveals all traps within a light-based radius.
- **Goblins know their traps** and walk around them; animals and everything else don't, so they can be lured on.
- **Disarm:** move into a known made trap, one turn of work per move (3 total); each turn makes noise.
- **Natural traps** can't be disarmed: the first move warns you, a second move steps on. A known **sinkhole** is a deliberate shortcut down a floor (never into the boss floor).
- **From a distance:** a thrown flask, sling stone or arrow landing on a trap sets it off. A tripwire set off this way lures monsters to *that spot*.
- Fire burns snares and tripwires away.

### Trap rules (proposal)
- Traps affect **monsters too**. Luring a monster onto a trap is a valid strategy.
- Every trap uses the interaction table where it can.
- Any trap with a multi-turn effect shows its warning and path before it hits (readability pillar).

### Trap origins (Eric, 2026-12-11)
Origin decides where a trap appears, what it looks like, and how readable it is.

| Origin | Built by | Found in | Readability (proposal) |
|---|---|---|---|
| **Made** | Beastkin | Caves, warrens, camps | Crude and often visible in light; can be dismantled |
| **Ancient** | Old structures | Tombs, temples, prisons | Hidden; revealed by bright light (high glow) or by searching |
| **Natural** | The world | Caves, volcanic, flooded areas | Signposted by the environment: hissing, cracks, damp walls |

### Made traps (Beastkin)
| Trap | Effect | Systemic hook |
|---|---|---|
| Snare / Net | Held for a few turns | Fire burns it (and you) |
| Spiked Pit | Damage, stuck for a few turns | — |
| Tripwire Alarm | Bones and junk rattle; wakes nearby beastkin | — |
| Swinging Log | Knockback along a line | Can knock you into water or fire |
| Oil-soaked Floor | Slippery | **Flammable**: becomes a fire trap with any flame |

### Ancient traps (structures)
| Trap | Effect | Systemic hook |
|---|---|---|
| Dart Wall | Ranged damage along a line | — |
| **Rolling Boulder** | Rumbles for one turn (path highlighted), then rolls several tiles per turn | Crushes monsters too; ends as a blocking boulder |
| **Pit (drop)** | Drop to the next floor | Never drops into the boss floor (proposal) |
| Fire Rune | Burst of fire | Ignites grass, doors, gas |
| Frost Rune | Freezes the area | Freezes water |
| Shock Rune | Lightning burst | Chains through water and metal |
| Darkness Rune | Snuffs all light in a radius | Light-bound monsters vanish |
| Summoning Circle | Summons the dungeon's minions | — |
| **Flood Room** | Set piece, see below | — |

### Natural hazards
| Hazard | Effect | Systemic hook |
|---|---|---|
| Gas Vent | Cloud of flammable gas | **Explodes on contact with fire** (built 5b-2: vents puff gas every few turns, from floor 2) |
| Steam Vent | Periodic scalding burst | Fire + water result |
| Rockfall / Unstable Ceiling | Damage + rubble | Rubble blocks paths |
| Sinkhole | Drop to the next floor | Same rule as Pit |
| Mud | Slows movement | Fire dries it; cold freezes it |

### Flood Room (set piece)
*Deferred to the Flooded Prison (Eric, 2026-12-12): it's an Ancient trap, and the Black Warren uses Made and Natural traps only. It will reuse the Gas Chamber's sealing and stages code.*

The doors lock and the room starts filling with water.

**Water stages** (number of turns per stage **TBD (Eric)**):
1. **Shallow:** slows you; the room is now wet (lightning hazard).
2. **Deep:** **puts out held torches**, and only Glow or magic light keeps working.
3. **Submerged:** drowning damage each turn.

**Ways out (any one works):**
- **Break the door:** attack it over several turns. Wooden doors can be burned, but only before the water gets deep.
- **Find the secret switch:** hidden until revealed by bright light or by searching.
- **Freeze the water:** cold turns it to ice, which stops the rise and gives you a platform to reach a high exit.
- **Break the drain grate:** a hidden floor grate drains the room.

**Proposal for monsters:** the flood can release water creatures (eels) or trap a monster in with you.

### Gas Chamber (set piece, Eric 2026-12-11)
**Built in Phase 5b-2 (Black Warren version):** a natural cave pocket goblins walled off, with treasure inside (gold + an item), a gas vent in the middle, and a hidden drain grate. Stepping inside snaps a rope: logs crash across the entrance and the room fills by stages (thin → thick → toxic), shown as a haze plus 1/2/3 dots per tile. Ways out: break the barricade, find and open the grate (bright light or Search; or just step on it), or blow the gas up (the blast blows the barricade apart and hurts everyone inside). A carried torch sets it off on its own once the gas is thick; a lantern is the safe light. Numbers: `docs/balance.md` §10.

Works like the Flood Room: the exits seal and gas fills the room. It can be Ancient (sealed chamber) or Natural (a cave pocket with a gas vent that goblins sealed).

**Gas stages** (number of turns per stage **TBD (Eric)**):
1. **Thin:** visible haze; no damage yet.
2. **Thick:** **any open flame ignites it**, including the torch in your hand. You must put out your torch (or not be holding one) before this stage. In The Black Warren, that means total darkness.
3. **Toxic:** poison damage each turn.

**Ways out (any one works):**
- **Break the door** (no fire allowed once the gas is thick).
- **Find the secret switch or vent:** revealed by bright light, so magic light is the safe kind here.
- **Blow it up deliberately:** ignite the gas from the safest spot you can find. The explosion opens the exit and hurts everything in the room, you included. Fire resistance or standing in water reduces the damage (proposal).
- **Break the drain grate:** the gas vents out.

The Gas Chamber and the Flood Room are mirror images. One puts your torch out for you; the other forces you to put it out yourself.

**On the no-clocks pillar:** this is a short, local, clearly readable puzzle with several solutions. It is not a timer running across the whole run. The pillar is about not draining the player constantly; a set piece with a visible countdown and a clear way out is a different thing.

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
- ~~Multi-tile and bound to their room~~ (superseded: cave bosses are promoted 1-tile monsters that 'chase'; see the Boss Plan below).
- Each boss room is a set piece built around the dungeon's rule and the interaction table (braziers, water pools, bridges, pillars).

### Boss Plan: a different boss per day (v0.18.0, Eric 2026-12-13)
Each run picks its boss from the seed, by the run's water style (dungeon file `bossPools`; bosses in `app/data/bosses.json`, code `app/js/game/boss-plan.js`). The boss also **shapes the dungeon above it** (`shape`: roster and home weights, bodies, wandering monstrosities) and leaves **omens**: one line on arriving at each middle floor. Its lair has its own entry line (`lairText`).

Two kinds: **brute** (one big monster and its lair; small monsters get boss-only base stats) and **court** (a weaker leader in a crowd; kill it and the crowd routs).

| Run water style | Pool (weights) |
|---|---|
| Dry / pools / streams | Troll 4, Ogre 4, Bear 4, Goblin Warlord 4, Brood Mother 4, Goblin Necromancer 1\* |
| Flooded | Crocodile 4, Monstrous Gloomcrawler 1\*, The Blob 1\* |

\* rare. Full plan with numbers: the Project doc "Dungeons of Drakmeir: Boss Plan".

**Built in v0.18.0 (phase 1):**
- **Troll Chieftain:** unchanged, but **no boulder throw** any more (Eric: the Troll heals, the Ogre throws).
- **Ogre** (new, giants): 24 HP, 4–7, armor 2, no regeneration; **throws boulders** (2–6 tiles, every 4 turns, 3–6). As boss: 43 HP, 5–9, armor 2, title Ogre Tyrant. Lair: braziers, oil, and **2 rock pillars** for cover.
- **Crocodile** (new, beasts, glyph `C`): 22 HP, 5–8, armor 2. As boss: ~40 HP, 6–10, title Terror of the Black Water, reptile names ("Old Snap", "Mud Drowner"). Flooded runs only.
  - **Swims** through deep water (you can't), and doesn't drown in it.
  - **Unseen in chest-high or deeper water** until it strikes; a bite shows it for 2 turns. Never rolls Sneaky.
  - **Drag:** a bite that hurts pulls you one tile into deeper water (the deepest free tile next to you; ties go nearest it). Not while you're held.
  - **Slow on land:** moves every other turn on dry ground.
  - Lair: 11×9, a pool deep in the middle and shallow at the edges, 4 braziers, no oil.
  - Counter: fight it on dry ground; don't wade in.

**Built in v0.18.13 (phase 3): Goblin Warlord** (court boss, dry/pools/streams weight 4, about 19% of seeds):
- Boss: a goblin with `bossBase` 13 HP, armor 4 → 23 HP, 3–5, armor 4; always **Unyielding** (`bossTrait`). Title Goblin Warlord. Leads every goblin near him (`group`, recruit radius 6), including any that answer the drum.
- **Holds back** (`holdsBack`): sends his court and stays by his throne while 3+ followers stand, unless you come within 3 of the throne.
- **War camp** (`lair.court`, `app/js/game/floor-court.js`): 11×9, campfire, banner, 2 braziers, 1–2 chests; court 4–6 Goblins (up to 2 Shamans), 1–2 Torchbearers, 1–2 Slingers, 1 Wolf Rider, 1 **Goblin Drummer**. `props` takes camp clutter (Eric's camp items).
- **Goblin Drummer** (new, 8 HP, 1–2): keeps away from you (bites back if cornered at home). Once its camp knows you're there it drums at once and every 3 turns (`drum`): every goblin on the floor wakes and comes for you. Kill it to stop the reinforcements. The boss floor gets 2 extra goblin camps (`bossFloorHomes`).
- Followers now tell their leader when they know where you are (they used to stand idle until the leader saw you; also changes the Rat King's pack).
- His death: "With the Warlord dead, his goblins scatter!" (`deathText`). Dungeon above: goblin camps 3 → 5, no bear dens, Wolf Riders in floor-1 camps (30%, `homeMembersAdd`).

**Goblin camp items (v0.18.18):** camps and the Warlord's camp get clutter from Eric's art (`props`, placed by `floor-props.js`): crates and barrels (block movement not sight, 6 HP to smash, nothing inside, burn), junk piles, plunder heaps, hide lean-tos (walkable, burn), a wooden cage (blocks movement, see-through, empty). 2–4 per goblin camp, 5–8 in the war camp. A blocking prop is only kept if it cuts nothing off. Barricades, campfires and braziers got pictures too.

**Built in v0.18.17 (phase 3): Brood Mother** (court boss, dry/pools/streams weight 4; with five bosses at weight 4, about 20% of those seeds). Numbers are Claude's starting values (Eric: "use your suggestions"):
- Boss: a Giant Spider with `bossBase` 20 HP, 3–5, armor 1 → 36 HP, 4–6 (plus her rolled boss trait). Keeps the web shot. Title Brood Mother. Leads the Giant Spiders and Spiderlings near her; **holds back** like the Warlord (while 3+ of her brood stand).
- **Brood cavern** (`lair.court`): 11×9, dark (no braziers), 2–3 prey bodies, 14–20 webs, 4–6 **egg sacs**, 2–3 Giant Spiders.
- **Egg sac** (new terrain, glyph `0`): blocks movement, 4 HP (hit it to break it; it leaves a web), burns (web material, so fire runs along the webs and takes sacs with it). A broken or burnt sac never hatches.
- **Hatching** (`bossBase.hatch`): from the moment you reach her lair, the sac nearest you hatches at once and then one every 4 turns, into a **Spiderling** on her side that knows where you are. It happens on her turn, so it stops when she dies.
- **Spiderling** (new, 3 HP, 1–2, 1 XP, small `s`): a Giant Spider without the web shot.
- Her death: "With the Brood Mother dead, her spawn scatter!" Dungeon above: spider lairs weight 2 → 5, goblin camps 3 → 2, Spiderlings (2–3) in spider lairs on floors 2–3; her floor gets 2 extra spider lairs.
- Breakable terrain can now set what it leaves (`brokenTo`) and its own log line (`brokenLine`).

**Built in v0.18.1 (phase 2):**
- Boss-only stats: `bossBase` in bosses.json replaces fields of the monster's data for the boss only (promotion and the story card both use it).
- Lair `prey`: bodies lying in the lair.
- **Bear, Lord of the Den** (dry/pools/streams, weight 4): 36 HP, 8–11, armor 1. Dark den (no braziers), 3–4 prey bodies. Asleep: your light reaching it wakes it, and so does being **right next to it** (regular bears wake at 2). Set your torch down and creep in for the first hit; once awake it **hunts you** (regular bears only bite what's next to them). Dungeon above: goblins 4→2, slingers 2→1, bears 1→2, **wild wolf packs** (2–3, weight 2, Bear days only), bear dens 1→3, goblin camps 3→2.
- **Monstrous Gloomcrawler** (flooded, weight 1, rare): base 20 HP, 3–5 → boss 36 HP, 4–6, paralysing bite. Dark carcass heap with 5–7 bodies. Smells bodies anywhere on the floor and goes to eat them; **every body eaten heals it and adds +2 max HP** (no cap; tested: 36 → 52 in 60 turns of leaving it alone). Dungeon above: 4–6 bodies per floor (was 2–4), wandering monstrosity chance 60% (was 25%), mostly Gloomcrawlers (3 : 1 Glass Ooze : 1 Mimic).
- **v0.18.2 (Eric 2026-12-14): bears are slow to wake** (all bears, `monsters.json` bear `groggy`). After waking: 4 turns of **'ZZZ'** (moves or attacks only every other turn), then 4 turns of **'zz'** (moves every turn, attacks every other), then full speed. The mark shows over its head. Tested: about 8 turns of grace before full-speed bites.
- Sprites (v0.18.2): Bear `monsters-08.png`, Gloomcrawler `monsters-02.png`, Crocodile (white) `monsters-06.png`, Ogre `giants-ogres-01.png` (all 128px cells).
- Measured odds (20,000 seeds): Troll, Ogre, Bear about 25% each; Crocodile about 20%; Monstrous Gloomcrawler about 5%.

**Built in v0.19.1 (phases 3–4), Eric 2026-12-15:**
- **Goblin Necromancer** (court, dry/pools/streams weight 1, rare): a goblin with `bossBase` 12 HP, armor 0 → 22 HP; always the Necromancer trait (Death Bolt 1–2 through armor, keeps 3–6 away, raises the nearest body every 4 turns); title Goblin Necromancer (`bossBase.title`, read by names.js before the title lists). Lair: an 11×9 bone pit, 2 braziers, 2 oil patches, 6–8 bodies of common monsters (goblins, rats, giant rats, wolves, giant spiders; no trolls or ogres). As you enter, the bodies nearest him rise at once: `lair.startRisen` [[3, 2], [5, 3], [8, 4]] (run length → risen). Above: 3–5 bodies a floor, and 1–2 **shamblers** a floor from floor 2 (`shape.shamblers`: risen with no master, half health, wander when they haven't found you, hunt only you, no body). Promotions never pick a risen.
- **Oil Flask** (`consumables.json`): thrown (throwRange 6, a turn), always known; a plus of 5 squares of plain or scorched floor become oil (`throw.oilSplash`, `onto`). It doesn't light itself. Loot weight 22 (about 1 in 8 items); goblin camp chests (`homes.json` chest.extras) and the Warlord's war camp chests (`court.chestExtras`) hold 1–2.
- **The Blob** (court, flooded weight 1, rare; `js/game/blob.js`): the core (`blob`, base 18 HP, 3–5 → boss 32 HP, 4–6, never moves: `rooted`; slimes title Hunger Below) inside 24–26 **Ooze** cells (`ooze-cell`: 4 HP, 1–2, never move, no XP) grown out from it over a 9×7 lair with 4 braziers and 2 oil patches; 2–3 swallowed items lie under the cells (drawn as a green wash so they show). From when you enter, it grows a cell every 2 turns on the free square next to it nearest you, but never right next to you (`keepOff` 2: it reaches toward you, it can't wrap round you; Eric) (not into fire, at most 2 squares outside the lair), up to 35 cells. Cells joined to the core only through straight-line neighbours count: cut a one-square channel and the far side shrivels; when the core dies every cell does. Fire hurts cells standing in it but doesn't spread through them. Above: wandering chance 0.4, Glass Ooze weight 2 (Mimic 1, Gloomcrawler 1).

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

### v0.8.1 changes
- **Webs vs flyers:** flyers still pass over webs in open floor, but a web next to a wall (orthogonally) is strung high enough to catch them (`terrain.web.catchesFlyersNearWalls`). Bats still skip floor traps.
- **Troll:** `troll` is a regular monster (20 HP, 4–7 dmg, regen 2/turn) usable in any dungeon. (v0.9.0 replaced the separate Troll Chieftain with promotion, §3d.)

## 3d. Promoted monsters: champions, uniques, bosses (v0.9.0)

Eric (2026-12-13): no hand-crafting hundreds of bosses. Any monster can be **promoted**. Data: `app/data/promotions.json` (tiers, traits), `app/data/names.json` (names, titles), the dungeon file's `promotions` block (how often) and `bossPools` (which boss, §7 Boss Plan).

**Tiers** (Claude's starting numbers):
| Tier | Stats | Traits | Name | Look |
|---|---|---|---|---|
| Champion | ×1.4 HP, ×1.2 damage | 1 | "{Trait} {Monster}" (Brutal Goblin) | tough outline |
| Unique | ×1.8 HP, ×1.25 damage, +1 armor | 2 | generated (Old Gnasher) | boss outline |
| Boss | ×1.8 HP, ×1.25 damage, ×1.5 regeneration | 1 (never Hulking) | generated + title (Vorrak Bone-Cracker, Troll Chieftain) | boss outline |

A Troll boss works out to the old boss: 36 HP, 5–9, regen 3.

**How often (Black Warren):** each monster 6% to be a champion (floor 1+); each floor 35% for one unique (floor 2+). Never tiny monsters (rats, bats) or mimics. Tested over 60 seeds: about half a champion per floor, a unique on about a third of floors from floor 2.

**Traits (first set, Eric approved):** Brutal (+2 damage), Armored (+2 armor), Hulking (×1.5 HP), Regenerating (1/turn, fire stops it), Packmaster (leads its own faction, its size or smaller; they rout when it dies), Keen-Sensed (+3 sight), Unyielding (never breaks; only monsters with morale), Life Drain (heals half the damage it deals), Sneaky (unseen in poor light, like the Glass Ooze). Later (need new systems): Shaman, Spellcaster, Necromancer, Swift, Venomous.

**Names:** one naming *style* per faction, shared by its monsters (`names.json byFaction`), with `byMonster` overrides and `monsterWords` for a few extra words where one monster needs flavour (bats).
- Goblins (beastkin): Eric's Impossible Codex Goblin race, with its silliness epithets ("Zik Beet-Cracker").
- Trolls (giants): Impossible Codex Ogre race with deeds ("Murbuk Marrow-Smasher"). Eric approved.
- Beasts: two words, Eric's pattern (Old/Grey/Black/Great + Claw/Gnasher/Fang/Scar).
- Vermin: Eric's words (Skitter, Rot, Plague, Tail), joined ("Plaguetail") or "Old Skitter".
- Insects: "Silk Weaver", "Many-Eyed Mother".
- Slimes and horrors: "The Quiet Hunger", "The Weeping Mouth" (proper names: logs drop "the" in front of them).
- Race data is imported by `tools/import_names.py` from the impossiblecodex repo; the port of the generator (`app/js/game/names.js`) rolls on the seeded RNG, so a daily seed gives everyone the same boss. Three-in-a-row letters are tidied ("Broggga" → "Brogga"; the Codex generator can still produce these).

**Titles** (bosses only): byMonster (Troll Chieftain, Goblin Warlord, Brood Mother, Lord of Rats, Lord of the Den), byFaction (Hunger Below, Thing in the Dark), default "{monster} Lord". Entering the lair: "This is the lair of {name}, {title}." The share line names it.

**Code:** `promotion.js` builds a boosted copy of the monster's data in `m.def`; `monsterDef(m)` in game.js returns it, so logs, attacks and behaviour all use it. Rolls use their own stream (`${seed}:promote:${floor}`), so floor layouts don't change.

## 3e. Homes and sides (v0.10.0)

Eric (2026-12-13): factions should override flee and hunt (a goblin camp can include a troll; riders don't eat their mounts), and group monsters have a home they run to.

**Sides.** Every monster from one home shares a side. Same side = always allies, whatever their kinds: they defend each other and never hunt, flee from or eat each other (bodies remember their side). Only fear and magic come before this. Riders (Goblin Wolf Rider, rare Goblin Spider Rider) will use sides next.

**Homes** (`app/data/homes.json`; how many per floor in the dungeon file's `homes` block, Black Warren 1–2):
| Home | Members | Features |
|---|---|---|
| Goblin camp | 2–3 goblins, 0–1 torchbearer, 0–1 slinger (floor 2+) | Campfire `&` in the middle (lights the camp), chest 60% |
| Rat nest | 3–5 rats, 1–2 giant rats | Nest piles `;` (burn), gold 50%; tucked in a nook |
| Bat roost | 3–5 bats | Only in dark spots |
| Spider lair | 1 spider (+1 from floor 3) | Webs around it, 1–2 bodies of prey |
| Bear den (floor 2+) | 1 sleeping bear | Bodies of prey; tucked in a nook |
Loners have no home: Gloomcrawler, Glass Ooze, Mimic.

**Behaviour:**
- A monster that breaks, is afraid or routed, or flees runs **home**, not just away. At home it holds its ground and bites back if cornered (a rat in its nest fights).
- Arriving home it **raises the alarm**: homemates wake, and hunters go after you, to where it last saw you. Timid ones (rats) just know you're there. Log: "The Goblin reaches its goblin camp and raises the alarm!"
- After `regroupTurns` at home it gets its nerve back and can fight again. A broken monster with no home lies low for 5 turns out of sight (factions.json ranges.regroupTurns), instead of coming straight back.
- Idle members drift back within the home's radius.
- Each home replaces 1–2 of the floor's random monster groups, so floors aren't more crowded (tested: about the same count, 16–19 per floor).
- Homes roll on their own forked dice stream and are placed last, so cave layouts don't change.

**Fixed in v0.10.0: floors weren't repeatable since v0.7.1.** The version stamper missed the cave generator's subfolder (`vendor/rot/map/`), which then loaded its own unseeded copy of the dice, so every cave was random: daily seeds differed between players and save codes couldn't rebuild a floor. The stamper now covers every vendor subfolder, and the floor test checks the same seed gives the same cave.

### v0.11.0: banners, walled camps, riders, camp trolls
- **Banner** (Eric): goblin camps plant one next to the fire. ASCII `¶` (a flag on a pole), terrain `banner`, burns. Sprite variants from Eric's `monster_camp_01/02` sheets (goblin face, crossed knives, crossed axes, skull and axe, red axe); other tribes' banners are noted in sprites.json for when gnolls, ratmen and lizardfolk arrive. Campfire is now `Ж` (crossed logs), because chests use `&`.
- **Walled camps** (Eric): a camp in open ground (at least 80% open within 4 tiles) builds a ring of barricades 4 tiles out with 2–3 gaps. The ring is undone if it would cut off any part of the floor. Tested over 320 floors: about a quarter of camps get walls; the stairs are always reachable. Barricades can be broken or burned as usual.
- **Riders** (Eric): rider and mount share one health pool. At half health the weaker part dies and drops its body; the survivor carries on with the health left, on the same side. Killed outright, both bodies drop.
  - **Goblin Wolf Rider** `G`: 18 HP, 3–5. Goblin camps from floor 2 (40%). Splits into a Wolf (`w`, 10 HP, 2–4; new monster, mount only for now).
  - **Goblin Spider Rider** `Ĝ` (rare, shaman-tamed): 16 HP, 3–5, spits webs and walks through them. Camps from floor 3 (15%). Splits into a Giant Spider.
- **Camp trolls** (Eric): from floor 3 a camp keeps a Troll 20% of the time. Same side, so nobody eats anybody.
- Camp members can now have a `chance` (homes.json).

## Parked ideas (Eric 2026-12-13): not built yet

- ~~**Dauzger (mines).** A fell-dwarven race, twisted by some horror found in the deeps.~~ Dropped (Eric 2026-12-19: no elves or dwarves in this world). Kobolds are the mines' own people instead (docs/sewer-plan.md phase 6).
- **Another tribe, if we want one:** Gnolls or Ratmen (Eric's picks).
- **Water rosters, held back for now.** Eric: goblins stay; first test what we have before adding more monster types. Ideas for later:
  - Fresh water: Lizard Men, Giant Toads (tongue pull), Death-Spore Mushrooms (a visible spore hazard), Glass Ooze as a water-only monster (near-invisible in water until it moves).
  - Salt water, for a coastal dungeon kind of its own (sea caves, a drowned temple): Giant Crabs, Spine Spitters (urchins), Deep Dwellers (fish men).
- A dungeon "variants" system (swap monsters, traps and homes when a condition holds, such as water style or dungeon kind) is the planned way to do these swaps. It isn't built yet.

## 3f. New promotion traits (v0.16.0, Eric 2026-12-13)

| Trait | Who can roll it | What it does |
|---|---|---|
| Swift | any promoted monster, not the boss, not sleepers or mimics | Two steps when it moves toward you; still one attack a turn |
| Venomous | any promoted monster | Its melee hits poison you: 1 damage a turn for 4 turns (a new bite restarts it). A Healing Potion cures it |
| Spellcaster | champions and uniques, beastkin only (goblins), never trolls or slingers | Keeps 3–6 tiles away. Every turn it sees you (range 6): a weak bolt, 1–3 (armor applies, can't set things alight). Every 5 turns: a turn of warning ("begins to chant", or "something begins to chant" if you can't see it), then the big spell on a 3×3 around you, ignoring armor. One of: **Firecaller** (Fire Bolt / Fireball 4–7, lights oil and webs), **Stormcaller** (Spark / Chain Lightning 4–7, runs through water), **Frostcaller** (Ice Shard / Ice Storm 3–5, freezes water). Break line of sight during the warning to dodge it |
| Necromancer | champions and uniques, beastkin only, never trolls | Death Bolt every turn it sees you (range 5): 1–2 damage, **ignores armor**. Every 4 turns raises the nearest unburned body within 5 tiles: same monster, half health, grey, "Risen Goblin". No limit (Eric). The risen hunt only you, share their master's side, leave no body and give no XP; they all fall when the Necromancer dies. Bodies in fire burn and can't be raised |
| Shaman | a camp role: ordinary camp goblins (35% each, at most 2 per camp; Eric), never trolls | Free actions each turn it's fighting: Mend (every 2 turns, 2 HP to the most wounded ally in sight within 5, or itself) and War Chant (every 6 turns, allies within 4 hit 1 harder for 3 turns). Fights normally otherwise. Named "Goblin Shaman" |

All cast times and numbers are in `promotions.json` (Eric expects them to come down after testing). Spellcasters and Necromancers are rare: each champion rolls 1 trait out of about 14, so about one per 20 floors. A camp has a Shaman about two times in three.

Trolls (the boss and camp trolls) can roll Venomous, but never Swift (boss), Shaman, Spellcaster or Necromancer. Cold damage now exists, so the Ring of Frost Ward is back (jewelry.json).

## 3g. Mimic variants by depth (v0.17.3, Eric 2026-12-13)

Floor 1–2 mimics are plain, and beatable under the random armor rule (Eric: leave them beatable). From floor 3 every mimic is one of these four (monsters.json `depthMods`, promotions.json `mimic-*`), equally likely. Each still looks like a chest until it springs, and a thrown rock still makes it flinch:
- **Armored Mimic:** iron-banded lid, +3 armor (5 total).
- **Spider Mimic:** sprouts legs; moves every turn (not every other) and takes two steps when it moves. You can't outrun it.
- **Venomous Mimic:** its bite poisons (1 a turn for 4 turns; a Healing Potion cures it).
- **Hungry Mimic:** heals half the damage it deals.

Decisions the same evening: Half Plate and Full Plate stay out of the loot until bigger threats (dragons) arrive. Trolls may roll Venomous (Eric: "Poison Trolls are good").
