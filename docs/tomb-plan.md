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
  Still to decide: which picture the Crypt Lord is, which ghoul the Ghoul King, the Banshee common or
  rare, any non-undead (Gargoyle Guardian, Carrion Beetle Queen, Grave Worm, Tomb Robber Captain,
  Sarcophagus Mimic). Until then the test dungeon uses the Goblin Necromancer and the Gloomcrawler.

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
