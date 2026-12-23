# Tombs plan (started 2026-12-21)

The fourth dungeon: the tombs and catacombs under Drakmeir (docs/world.md). Joins the daily pool
(config.json daily.eras, a new era from the next day) once it's ready; that needs a server deploy too.

## Decisions (Eric, 2026-12-21)

- **Tiles:** Eric is drawing the tomb walls and floor. Until then the layout uses stand-in tiles.
- **Order:** layout first (with stand-in walls), then monsters, then bosses, then the daily pool.
  Changed (Eric, 2026-12-21): monsters first while Eric draws the tiles and new boss art.
- **Art not to use:** the mummies (undead_boss_02_c, undead_boss_04_a; undead_02_c/02_d are the gargoyles and the crawlers, not mummies), the frost death
  knight (undead_boss_01_a: too close to a well-known character), the gargoyles and the werewolves
  in the undead sheets (not undead; the art tool lumped them in).
- **Undead beastmen** (undead_races: goblins, kobolds, ratmen...) are for the risen / undead looks
  of living monsters. They may be used here if needed, but not as monster types of their own.
- **Healing:** no blanket "undead regenerate" rule (the concept doc's Tomb of Bones rule is dropped).
  Ghouls heal by eating bodies; Life Drain (healing by the damage dealt) is the common way the
  undead heal. Some may regenerate.
- **Monsters:** reuse the skeletons, skeleton archers, zombies and ghouls; add the Ghost (drifts
  through walls, hard to hit) and the Vampire (Life Drain). No gargoyles, no mummies.
- **Bosses:** Eric likes the Ghoul King, Banshee, Crypt Lord and Lich (he is redoing the boss art);
  a Vampire boss doesn't fit a tomb (they prefer nicer rooms): the Vampire Lord waits for a later
  dungeon. Boss_04 sheet: dungeon rares, not bosses. undead_necromancer_01: art style doesn't fit.
  2026-12-22: plus the Bone Weaver, Gargoyle Guardian and Plague Priest from his new sheets (the rest
  of undead_boss_05-08 may go to other dungeons). "Get these working first and see where the gaps
  are" before picking normal monsters from the leftovers. No boss Draining. All seven seal you in
  (leash lockIn). The Tomb Robber (art coming) can join later.

## Bosses (v0.19.85; Eric's picks and rules, numbers Claude's)

Boss stats are the base below x1.8 health, x1.25 damage (the boss tier), plus floor depth.

| Boss | Picture | Base HP / damage / armor | How it fights | Weight |
|---|---|---|---|---|
| Lich | undead_boss_06_b | 14 / 2-3 / 1 | keeps back; Grave Bolt every turn (2-3, through armor); Death Wave every 5 turns (3x3, 3-6, a turn's warning); raises a body every 3 turns; bone pit with bodies, 2-4 rise as you enter; a few skeletons | 4 |
| Crypt Lord | undead_boss_08_c | 22 / 3-6 / 3 | heavy fighter; holds back while 3+ of his zombies and skeletons stand; statues stand in for the sarcophagi to come | 4 |
| Ghoul King | undead_boss_03_c | 20 / 3-5 / 1 | leads 4-6 ghouls; heals 3 a turn for 2 turns by eating a body (the pit is full of them: burn them with the oil) | 4 |
| Plague Priest | undead_boss_08_d | 18 / 2-4 / 1 | keeps back; Plague Bolt every turn (2-3, poisons); Plague Cloud every 5 turns (3x3, 3-5, poisons, leaves thin gas); 4-5 zombies, up to 2 Bloated | 4 |
| Bone Weaver | undead_boss_08_a | 22 / 4-6 / 1 | (Eric) a fast ambusher, not a swarm: unseen on the ceiling, knows where you are in its lair; a strike from hiding does double; runs each time it loses a quarter of its health (3 turns), hides, waits 4 turns (or till you're within 2), ambushes again; never heals | 4 |
| Gargoyle Guardian | undead_boss_05_d | 22 / 3-6 / 2 | (Eric) a statue among 6-7 gargoyle statues, in place of one picked at random; wakes when you step next to it, hit it, or Search sees through it; ordinary weapons do half (magic weapons and spells full) | 4 |
| Banshee | undead_boss_01_b | 20 / 2-4 / 0 | a Ghost's rules (through walls, half from ordinary weapons, her touch ignores armor); Wail every 3 turns when you're within 3: a turn's warning (the ring shown on the floor), then 4-6 through armor to everything within 2 and you're Weakened (Eric) for 1-2 turns: your blows and shots do half | 2 (Eric: medium rare) |

Fights (tools/boss_fights.mjs, typical hero, 20 seeds, win %, short/standard/long): Lich 95/85/90,
Crypt Lord 75/75/80, Ghoul King 90/85/90, Plague Priest 90/90/100, Bone Weaver 80/95/70, Gargoyle
Guardian 80/90/75, Banshee 95/90/100. The caves' bosses for comparison: 50-100.

## Monsters (v0.19.84; Eric's rules, numbers Claude's)

| Monster | Pictures | HP | Damage | Rules | From floor |
|---|---|---|---|---|---|
| Zombie | the Drowned Zombie's | 12 | 2-4 | moves every other turn; 1 in 3 Bloated / Protected / Strong | 1, packs 2-3 |
| Ghoul | the Sewer Ghoul's | 9 | 2-4 | eats bodies to heal; a staple: weight 4, groups of 1-3 | 1 |
| Grave Crawler | undead_02_c_3 | 6 | 2-3 | fast (two steps a move) | 1, packs 2-4 |
| Ghost | undead_01_c_3 | 10 | 2-4 | through walls; ordinary weapons half (magic weapons, spells full); chill ignores armor; silent | 2 |
| Wraith | undead_01_d_3 | 7 | 3-5 | unseen below 0.9 light (a torch doesn't show it); ambush: x2 from unseen, then seen 2 turns; Life Drain 2; silent; drifts | 4 (no Draining before 4) |
| Vampire | undead_02_b_3 | 16 | 3-6 | fast; Life Drain 3; rare, 1 a floor at most | 4 |

Test with ?dungeon=tombs (cave layout as a stand-in; not in the daily pool).

## Decisions (Eric, 2026-12-22)

- **Coffins:** smash for loot (like crates), and sometimes the body inside rises. Eric is drawing the art.
- **Tomb Robbers:** hostile to you, and the undead fight them too (let the two sides wear each other
  down); they carry what they've stolen.
- **The 8 big robber figures:** one or two become a Robber Chief boss in the Tombs pool; the rest rare
  named robber leaders on normal floors. Later: the Chief is the one boss; no hammer brute (a failed
  picture) and no Crossbow Captain (Eric: the Ballista Crew covers it). Leaders: Powder Master (the 3x3
  bomb), Ballista Crew, Lantern Scout, Captain, Torch Bomber.
- **Order:** layout first, then coffins, story text, robbers, normal monsters, the daily pool.

## Layout (v0.19.88; Claude's plan, Eric: "looks good"; numbers Claude's)

floor-tomb.js (generator type "tomb"): square-cut rooms in solid rock, 2 squares of rock apart, joined
by corridors 1 wide (sometimes 2): a spanning tree so nothing is cut off, plus 1-3 loops. Per floor:
1-2 pillared halls (9-13 by 5-7), 1-2 sarcophagus rooms (5-7 by 5, a row of sarcophagi and coffins down
the middle), 4-6 burial chambers (5-8 by 4-6, 2-4 body niches in their walls, up to 1 coffin), 2-4
crypts (3 by 3-4, 1-2 niches, half with a sarcophagus in the middle). 2-3 secret doors a floor.
- **Secret shortcuts** (Eric 2026-12-22): long dead ends are fine, but a secret door at the end means
  searching saves the walk back. 2-3 a floor: a hidden passage through up to 5 squares of rock, a secret
  door at each end, wherever it saves 20+ steps of walking round.
- **Water** (Eric 2026-12-22): some tombs flooded, rarely (20-30%): dry 3, flooded 1.
- **Niche bodies:** 3 in 4 niches hold a skeleton or zombie (2:1). The first time you come within 2
  squares it rolls once: 30% it gets up next turn, the plain monster at full health. Burn it first and
  it stays down.
- **Coffin** (wood, 6 HP, burns): smashed, 30% gold (half a pile), 8% an item a floor better, 25% the
  body rises (skeleton or zombie 2:1). **Sarcophagus** (stone, 14 HP): 50% gold (a pile), 20% an item,
  35% a riser (1:1). Both leave bones. Stand-in pictures until Eric's.
- Story text: lore.json kinds.tomb (Claude's draft for Eric to rewrite).

## Tomb Robbers (v0.19.89; Eric's rules, numbers Claude's)

Faction robbers: hunt you and the undead; the undead hunt them; they keep clear of giants, beasts,
slimes and horrors. Morale breaks at 40%. Each carries stolen gold: 35% half a pile (Bruiser 60%, a pile).

| Robber | Picture | HP | Damage | Armour | Rules | From floor |
|---|---|---|---|---|---|---|
| Grave Robber | 01_a_1 | 9 | 2-4 | 0 | carries a torch (its light shows it coming) | 1, packs 1-3 |
| Cutthroat | 01_b_2 | 7 | 2-4 | 0 | fast | 2, packs 1-2 |
| Robber Archer | 01_c_3 | 6 | 2-3 | 0 | arrows from 6 (Eric: archers and crossbowmen are the same thing, one type) | 1, packs 1-2 |
| Robber Bomber | 01_a_3 | 8 | 1-3 | 0 | keeps back; Bomb every 3 turns (a +, 3-5, fire; Eric: 3x3 only for a bomber leader or boss): lands where you stood when the fuse was lit, marked for a turn, so one diagonal step dodges it | 3, 1 a floor |
| Robber Alchemist | 01_b_4 | 7 | 1-3 | 0 | (Eric: not poison, useless against the undead; acid) keeps back; Acid Flask 1-3, Corroded 1 a turn for 3, acid left on your square 3 turns | 2 |
| Robber Bruiser | 01_b_3 | 18 | 3-6 | 2 | slow (every other turn), torch, can't be knocked back | 3, 1 a floor |

One picture per monster (Eric 2026-12-22: tell a monster at a glance; spare pictures go to other types). Spare robber figures: 01_a_2, a_4, b_1, c_1, c_2, c_4, d_1, d_2, d_3, d_4.

Eric 2026-12-22: keep the Chief as the one boss; the hammer brute (boss_01_b) was a failed picture, not used; no Crossbow Captain.

## Robber leaders and the Robber Chief (v0.19.90; Eric's picks, numbers Claude's)

Leaders: rare (each weight 0.25 in the roster, from floor 3, at most 1 a floor), each with a band of 2-3
(Grave Robbers, Cutthroats, Archers) that follows it and breaks and runs when it dies (routs 10 turns).
Each carries a full pile of gold and a half (stolen 100%, x1.5). Pictures are the big figures (tomb_robber_boss).

| Leader | Picture | HP | Damage | Armour | Rules |
|---|---|---|---|---|---|
| Powder Master | 01_c | 16 | 2-4 | 1 | Powder Keg every 4 turns: a 3x3, 4-7 fire, two turns' warning (marked, fuse 1) |
| Ballista Crew | 01_d | 18 | 2-4 | 2 | stays put (rooted), bolts from 8 for 4-7 |
| Lantern Scout | 02_a | 12 | 2-4 | 0 | lantern (sight 9); whistles every 4 turns once it sees you: robbers on the floor come running |
| Robber Captain | 02_b | 18 | 3-5 | 2 | rallies: robbers within 4 that broke turn and fight again (a roar you hear from 10 even unseen) |
| Torch Bomber | 02_c | 14 | 3-5 | 1 | small torch; keeps 2-4 back, Firebomb 2-4 fire from 5, sets you alight |

**Robber Chief** (boss, picture 01_a; 48 HP at boss tier, 5-10, armour 2, can't be knocked back): the robbers'
camp, 11x9 round a fire, braziers, 2-3 chests of their takings, heaped with plunder piles, crates, barrels,
junk and coffins they dragged in. His band: Grave Robbers 1-2, a Cutthroat, an Archer, an Alchemist (0-1) and
always the Bruiser; half of it on floor 3, all from floor 5. He holds back by his fire while 3 of them stand.
When he dies the band scatters (routs 20 turns). Chief days bring more robbers on the floors.

Unused: 01_b (the hammer brute) and 02_d.

Measured (typical hero, boss_fights, 20 seeds): the Chief 80-85% on floor 3, 65-85% on floor 5, 45-65% on
floor 8 (first try with a band of 8-10: 20-60%, too hard). The leaders alone 95-100% (their bands are the danger).

## Layout (first plan, Claude's, Eric: "looks good")

Stone halls and burial chambers joined by narrow corridors; wall niches holding bodies that can
rise; sarcophagus rooms; more secret doors than elsewhere (the Ancient: revealed by bright light or
searching). The boss lair seals behind you (leash lockIn) until the boss dies.
