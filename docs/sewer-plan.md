# Sewer Plan

Agreed with Eric on 2026-12-19. The next dungeon kind after caverns and mines: the sewers that "run under everything" (docs/world.md). Built in small phases; each is testable on its own, test-only (like the test mine) until Eric says it's ready.

## Decisions (Eric)

- **Sewers first** (tombs/catacombs later: they need undead monsters first).
- **Walkways:** a mix: channels with walkways on both sides, on one side, or none.
- **Water is never deeper than chest-high** in the sewers.
- **Dirty water:** a chance of murky water instead of clean blue. It was poisonous if you entered it (v0.19.54-61); since v0.19.62 it only looks murky, and murky floors get more poison gas vents instead (Eric 2026-12-19: "Water remains murky, but not poison. Use poison gas instead").
- **Bridges:** stone bridges, with occasional primitive (plank) ones.
- **Difficulty:** the same as the caves and mines for now.
- **Creatures:** goblins can be down here but rare, and never the boss. Ratmen, alligator variants and some undead belong here. Kobolds become the mines' main people (goblins still there, and still able to give the mine's boss); kobold bosses are Draken and Drakes.

## Phases

1. **Floor plan** (test-only `test-sewer`, existing monsters). A sewer builder (`game/floor-sewer.js`, generator type `sewer`): straight brick trunk tunnels in a grid, each a channel with a mix of walkways; junctions where they cross; a pillared, flooded cistern; dry side passages ending in small rooms or dead ends; stone bridges across channels with an occasional plank one; a drain shaft as the way down. Judged in the floor preview (`floor-preview.bat`). Then **dirty water** (once Eric sets its chance and poison).
2. **Sewer life:** daylight shafts from street grates; sewer gas; sewer names and stories (lore.json kind `sewer`) (all three done in v0.19.56); flowing water that pushes you: later (Eric).
3. **Ratmen**, the sewers' own people: Ratman, Ratman Spearman, Ratman Skulker, Plague Ratman, White Rat Seer; a ratling camp home (Eric's banners) (done in v0.19.58). Four ratmen bosses (Eric), one at a time: the Rat Brute (v0.19.60), the Rat Lord (v0.19.63: a pack of ratmen and 3-4 champions, each different), the Fell Wizard (v0.19.64: teleports when you close in, less often each time; Spark shocks the water you stand in; a knee-deep channel across his chamber) and the Black Obelisk (v0.19.65: an object to destroy; summons rats every 4 turns, otherwise turns a rat into a giant rat or a giant rat into a ratman; broken, its creatures flee).
4. **Alligators** for the channels (Eric's sheets), built on the Crocodile's swimming and hiding; maybe an alligator boss. **Done in v0.19.78**: one Alligator whose kinds are variants (Swift, Protected, Tough, Strong), and a 2x2 alligator boss in place of the Crocodile.
5. **Undead in the sewers:** a few skeletons and zombies (the drowned dead), the first undead monsters; the tombs reuse them later. **Done in v0.19.79**: Drowned Zombie (Bloated / Protected / Strong variants), Skeleton (Protected / Strong), Skeleton Archer, and the Ghoul (rare); they fight the living. Ghosts, vampires and undead bosses wait for the tombs.
6. **Kobolds in the mines** (whenever Eric's mine sprites are ready): kobold types and camp, goblins rarer, Draken / Drake bosses. **Done in v0.19.69** (seven kobold types and the kobold camp; goblins halved in v0.19.66); the mines' boss became the Basilisk (v0.19.67); Draken / Drake bosses: the Draken Warlord (fire breath) in v0.19.80; the four Drakes (harnessed, with kobold keepers; breath by colour: red fire, blue frost, green venom, black acid) in v0.19.81.

## Open questions

- ~~Do Kobolds replace the Dauzger?~~ Yes (Eric 2026-12-19): no elves or dwarves in this world, so no Dauzger; Kobolds are the mines' people, goblins fewer there.
- ~~Ratmen numbers and roster.~~ v0.19.58 (Eric 2026-12-19): weaker than goblins and more numerous (a swarm); ratmen are the sewers' main beastkin; goblins lower. A Ratman boss: yes (next).
- The Crocodile's deep-pool lair in the sewers: not answered yet; it stays out of the sewer for now.
- The Crocodile's lair is a deep pool: allowed in the sewers as the one exception, or does its lair change?
- ~~Dirty water: how often and how strong the poison.~~ Done in v0.19.54 (Eric): per floor (v0.19.55: never on floor 1, 10% on floor 2 and 5% more each floor down, and once it turns it stays foul to the bottom); poisoned like a slime trail until v0.19.62, now off (config foulWater.poisons) with more gas instead (1 a turn for 3 turns, kept going while you stay in; an Antidote protects); you and living monsters, not slimes. Rats spared (Claude's pick).
- Numbers for each new creature, and roster and boss weights: Claude proposes, Eric approves.
