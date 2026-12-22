# Tombs plan (started 2026-12-21)

The fourth dungeon: the tombs and catacombs under Drakmeir (docs/world.md). Joins the daily pool
(config.json daily.eras, a new era from the next day) once it's ready; that needs a server deploy too.

## Decisions (Eric, 2026-12-21)

- **Tiles:** Eric is drawing the tomb walls and floor. Until then the layout uses stand-in tiles.
- **Order:** layout first (with stand-in walls), then monsters, then bosses, then the daily pool.
- **Art not to use:** the mummies (undead_02_c / undead_04_a and the small mummies), the frost death
  knight (undead_boss_01_a: too close to a well-known character), the gargoyles and the werewolves
  in the undead sheets (not undead; the art tool lumped them in).
- **Undead beastmen** (undead_races: goblins, kobolds, ratmen...) are for the risen / undead looks
  of living monsters. They may be used here if needed, but not as monster types of their own.
- **Healing:** no blanket "undead regenerate" rule (the concept doc's Tomb of Bones rule is dropped).
  Ghouls heal by eating bodies; Life Drain (healing by the damage dealt) is the common way the
  undead heal. Some may regenerate.
- **Monsters:** reuse the skeletons, skeleton archers, zombies and ghouls; add the Ghost (drifts
  through walls, hard to hit) and the Vampire (Life Drain). No gargoyles, no mummies.
- **Bosses:** under discussion (Claude's list, 2026-12-21).

## Layout (Claude's plan, Eric: "looks good")

Stone halls and burial chambers joined by narrow corridors; wall niches holding bodies that can
rise; sarcophagus rooms; more secret doors than elsewhere (the Ancient: revealed by bright light or
searching). The boss lair seals behind you (leash lockIn) until the boss dies.
