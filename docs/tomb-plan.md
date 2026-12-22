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
| Grave Crawler | undead_02_c_3/c_4/d_3/d_4 | 6 | 2-3 | fast (two steps a move) | 1, packs 2-4 |
| Ghost | undead_01_c_3/c_4/d_4 | 10 | 2-4 | through walls; ordinary weapons half (magic weapons, spells full); chill ignores armor; silent | 2 |
| Wraith | undead_01_d_3 | 7 | 3-5 | unseen below 0.9 light (a torch doesn't show it); ambush: x2 from unseen, then seen 2 turns; Life Drain 2; silent; drifts | 4 (no Draining before 4) |
| Vampire | undead_02_b_3/b_4 | 16 | 3-6 | fast; Life Drain 3; rare, 1 a floor at most | 4 |

Test with ?dungeon=tombs (cave layout as a stand-in; not in the daily pool).

## Layout (Claude's plan, Eric: "looks good")

Stone halls and burial chambers joined by narrow corridors; wall niches holding bodies that can
rise; sarcophagus rooms; more secret doors than elsewhere (the Ancient: revealed by bright light or
searching). The boss lair seals behind you (leash lockIn) until the boss dies.
